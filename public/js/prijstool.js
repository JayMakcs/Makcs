// Iron Tools → Prijstool. Verkoopprijzen berekenen uit inkoopprijs + minimale marge, en vergelijken met andere bedrijven.
// Bovenaan "Snel rekenen" (niets opgeslagen). Daaronder de artikelen in mappen: soort (bijv. Tangen) › familie (bijv. Punttangen),
// per familie een tabel per uitvoering (bijv. CrV · spiegelgepolijst). Tik op een artikel voor de productkaart: verkoopprijs,
// marktprijs, advies, maten en details, prijsopbouw en de vergelijkingen (zelfde maat eerst; andere maten omgerekend).
// Vergelijkingen met een link kunnen met één tik worden ververst. Met de hand toegevoegde producten staan in "Eigen producten".
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';
import { VATS, ROUNDINGS, parseMoney, parsePct, euro, moneyInput, pct, minimum, marginAt, analyse, STATUS } from './pricing.js';

await setupPage();
const $ = (id) => document.getElementById(id);
const dlg = $('pz-dlg');
const when = (t) => (t ? new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const busy = (el, on) => { for (const x of el.querySelectorAll('button, input, select')) x.disabled = on; };
const head = (title) => `<div class="vr-card-head"><h2>${title}</h2><button type="button" class="vr-x" data-act="close" aria-label="Sluiten">×</button></div>`;
const pill = (status) => (STATUS[status].text ? `<span class="pz-pill ${STATUS[status].cls}">${STATUS[status].text}</span>` : '');

// Laatst gebruikte marge/btw/afronding onthouden (alleen op dit apparaat), als begin voor een nieuw product.
const PREF = 'makcs.prijstool';
const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } })();
const savePrefs = (p) => { Object.assign(prefs, p); try { localStorage.setItem(PREF, JSON.stringify(prefs)); } catch { /* geen opslag: niet erg */ } };
const defMargin = () => (prefs.margin ?? 30);
const defVat = () => (VATS.includes(prefs.vat) ? prefs.vat : 21);
const defRound = () => (ROUNDINGS[prefs.rounding] ? prefs.rounding : 'cent');

const vatOptions = (v) => VATS.map((x) => `<option value="${x}"${x === v ? ' selected' : ''}>${x}%</option>`).join('');
const roundOptions = (r) => Object.entries(ROUNDINGS).map(([k, t]) => `<option value="${k}"${k === r ? ' selected' : ''}>${t}</option>`).join('');

/* ---------- snel rekenen ---------- */
$('pc-vat').innerHTML = vatOptions(defVat());
$('pc-round').innerHTML = roundOptions(defRound());
$('pc-margin').value = String(defMargin()).replace('.', ',');

function calc() {
  const purchase = parseMoney($('pc-buy').value);
  const margin = parsePct($('pc-margin').value);
  const item = { purchase, margin, vat: Number($('pc-vat').value), rounding: $('pc-round').value };
  const out = $('pc-out');
  if ($('pc-buy').value.trim() === '') { out.innerHTML = '<p class="pz-muted">Vul een inkoopprijs in om de minimale verkoopprijs te zien.</p>'; return; }
  if (purchase === null) { out.innerHTML = '<p class="msg bad">Vul de inkoopprijs in als bedrag, bijv. 12,50.</p>'; return; }
  if (margin === null || margin > 95) { out.innerHTML = '<p class="msg bad">Vul een marge tussen 0 en 95% in.</p>'; return; }
  const min = minimum(item);
  const markup = purchase ? ((min.ex - purchase) / purchase) * 100 : null;
  let html = `<div class="pz-tile main"><span>Minimale verkoopprijs</span><b>${euro(min.inc)}</b><small>${euro(min.ex)} excl. btw · winst ${euro(min.ex - purchase)} · marge ${pct(marginAt(min.inc, item))}${markup !== null ? ` · opslag ${pct(markup)}` : ''}</small></div>`;
  const compRaw = $('pc-comp').value.trim();
  if (compRaw) {
    const comp = parseMoney(compRaw);
    if (comp === null) html += '<p class="msg bad">Vul de prijs van de concurrent in als bedrag.</p>';
    else {
      const m = marginAt(comp, item);
      const ok = comp >= min.inc;
      html += `<div class="pz-tile ${ok ? 'ok' : 'bad'}"><span>Als je verkoopt voor ${euro(comp)}</span><b>${pct(m)} marge</b><small>${ok
        ? `${euro(comp - min.inc)} boven je minimum: je kunt deze prijs volgen.`
        : `${euro(min.inc - comp)} onder je minimum: zo goedkoop kun je niet met ${pct(margin)} marge.`}</small></div>`;
    }
  }
  out.innerHTML = html;
}
$('pz-calc').addEventListener('input', calc);
$('pz-calc').addEventListener('change', () => {
  calc();
  const margin = parsePct($('pc-margin').value);
  savePrefs({ vat: Number($('pc-vat').value), rounding: $('pc-round').value, ...(margin !== null && margin <= 95 ? { margin } : {}) });
});
$('pz-calc').addEventListener('submit', (e) => e.preventDefault());
calc();

/* ---------- gegevens ---------- */
let items = [];
let refs = new Map(); // familyKey → vergelijkingen die voor de hele familie gelden
const OWN = 'Eigen producten'; // map voor producten die met de hand zijn toegevoegd (zonder soort)
const catOf = (i) => i.category || OWN;
const famItems = (i) => (i.familyKey ? items.filter((x) => x.familyKey === i.familyKey) : []);
const compsOf = (i) => [...(i.competitors || []), ...(refs.get(i.familyKey) || [])];
const info = (i) => analyse(i, compsOf(i), famItems(i));
const artNo = (n) => (/^\d{8}$/.test(n) ? `${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}` : n);
const sortItems = (a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name, 'nl');

async function load() {
  const { ok, data } = await api('/api/prices').catch(() => ({ ok: false, data: {} }));
  if (!ok) { $('pz-list').innerHTML = `<p class="placeholder">${esc(data.error || 'De prijstool kan nu niet worden geladen.')}</p>`; return; }
  items = data.items || [];
  refs = new Map();
  for (const r of data.refs || []) { if (!refs.has(r.familyKey)) refs.set(r.familyKey, []); refs.get(r.familyKey).push(r); }
  render();
}

/* ---------- mappen (adres: #map=<soort>&fam=<familie>) ---------- */
function route() {
  const p = new URLSearchParams(location.hash.slice(1));
  return { cat: p.get('map') || '', fam: p.get('fam') || '' };
}
const link = (cat, fam) => `#${new URLSearchParams({ ...(cat ? { map: cat } : {}), ...(fam ? { fam } : {}) })}`;
addEventListener('hashchange', () => render());

function crumbs(cat, fam) {
  const parts = [`<a href="#">Alle mappen</a>`];
  if (cat) parts.push(fam ? `<a href="${esc(link(cat))}">${esc(cat)}</a>` : `<b>${esc(cat)}</b>`);
  if (fam) parts.push(`<b>${esc(fam)}</b>`);
  return `<nav class="pz-crumbs" aria-label="Map">${parts.join('<span aria-hidden="true">›</span>')}</nav>`;
}

const sizeRange = (list) => {
  const s = list.map((i) => i.size).filter(Boolean);
  if (!s.length) return '';
  return s.length === 1 ? s[0] : `${s[0]} t/m ${s[s.length - 1]}`;
};

function folderTile(href, title, sub, stats) {
  return `<a class="pz-folder" href="${esc(href)}"><span class="pz-ficon" aria-hidden="true"></span><span class="pz-ftext"><b>${esc(title)}</b>` +
    `<small>${esc(sub)}</small>${stats ? `<small class="pz-fstats">${stats}</small>` : ''}</span><span class="pz-chev" aria-hidden="true">›</span></a>`;
}

function stats(list) {
  const priced = list.filter((i) => i.ownPrice !== null).length;
  const fams = new Set(list.map((i) => i.familyKey).filter(Boolean));
  const withRefs = list.filter((i) => compsOf(i).length).length;
  return `${priced} met verkoopprijs · ${withRefs === list.length ? 'alle' : withRefs} met vergelijking${fams.size ? '' : ''}`;
}

function render() {
  const q = $('pz-q').value.trim().toLowerCase();
  const { cat, fam } = route();
  $('pz-count').textContent = `${items.length} ${items.length === 1 ? 'product' : 'producten'}`;
  const list = $('pz-list');
  if (q) {
    const words = q.split(/\s+/);
    const hits = items.filter((i) => {
      const hay = `${i.name} ${i.articleNo} ${artNo(i.articleNo)} ${i.catalogNo} ${i.family} ${i.size}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 200);
    list.innerHTML = hits.length ? `<p class="pz-sub">${hits.length === 200 ? 'De eerste 200 resultaten' : `${hits.length} gevonden`}</p>${table(hits, true)}` : '<p class="placeholder">Niets gevonden.</p>';
    return;
  }
  if (!items.length) { list.innerHTML = '<p class="placeholder">Nog geen producten. Kies "Product toevoegen" om prijzen te berekenen en te vergelijken.</p>'; return; }
  if (!cat) {
    const cats = [...new Set(items.map(catOf))].sort((a, b) => (a === OWN) - (b === OWN) || a.localeCompare(b, 'nl'));
    list.innerHTML = `<div class="pz-folders">${cats.map((c) => {
      const inC = items.filter((i) => catOf(i) === c);
      const fams = new Set(inC.map((i) => i.family).filter(Boolean)).size;
      return folderTile(link(c), c, `${inC.length} ${inC.length === 1 ? 'artikel' : 'artikelen'}${fams ? ` · ${fams} ${fams === 1 ? 'map' : 'mappen'}` : ''}`, stats(inC));
    }).join('')}</div>`;
    return;
  }
  const inCat = items.filter((i) => catOf(i) === cat);
  if (!inCat.length) { location.hash = ''; return; }
  const fams = [...new Set(inCat.map((i) => i.family))];
  if (!fam && (fams.length > 1 || fams[0])) {
    list.innerHTML = crumbs(cat) + `<div class="pz-folders">${fams.sort((a, b) => a.localeCompare(b, 'nl')).map((f) => {
      const inF = inCat.filter((i) => i.family === f).sort(sortItems);
      return folderTile(link(cat, f), f || 'Overig', `${inF.length} ${inF.length === 1 ? 'artikel' : 'artikelen'}${sizeRange(inF) ? ` · ${sizeRange(inF)}` : ''}`, stats(inF));
    }).join('')}</div>`;
    return;
  }
  const inF = inCat.filter((i) => i.family === (fam || fams[0])).sort(sortItems);
  const lines = [...new Set(inF.map((i) => i.line || ''))];
  const changes = inF.map((i) => ({ i, a: info(i) })).filter(({ i, a }) => a.advice !== null && a.advice !== i.ownPrice);
  const famKeys = [...new Set(inF.map((i) => i.familyKey).filter(Boolean))];
  const nRefs = famKeys.reduce((n, k) => n + (refs.get(k) || []).length, 0);
  list.innerHTML = crumbs(cat, fam) +
    `<div class="pz-fambar"><span class="pz-sub">${inF.length} ${inF.length === 1 ? 'artikel' : 'artikelen'}${nRefs ? ` · ${nRefs} vergelijkingen in deze map` : ''}</span>` +
    (changes.length ? `<button type="button" class="btn small" id="pz-takeall" data-n="${changes.length}">Advies overnemen (${changes.length})</button>` : '') + '</div>' +
    lines.map((l) => `${lines.length > 1 || l ? `<h3 class="pz-line">${esc(l || 'Overig')}</h3>` : ''}${table(inF.filter((i) => (i.line || '') === l), false)}`).join('');
}

function table(list, withPath) {
  return '<div class="vr-list pz-table">' +
    '<div class="vr-row pz-row vr-headrow" aria-hidden="true"><span>Product</span><span>Inkoop</span><span>Marktprijs</span><span>Verkoopprijs</span><span>Marge</span></div>' +
    list.map((i) => {
      const a = info(i);
      return `<button type="button" class="vr-row pz-row" data-id="${i.id}"><span class="pz-name">` +
        (i.articleNo ? `<span class="pz-art">${esc(artNo(i.articleNo))}</span>` : '') +
        `<b>${esc(withPath || !i.size ? i.name : i.size)}</b>` +
        (withPath && i.family ? `<small class="pz-path">${esc(catOf(i))} › ${esc(i.family)}</small>` : '') +
        (!withPath && i.size && i.name ? `<small class="pz-path">${esc(i.name)}</small>` : '') + pill(a.status) + '</span>' +
        `<span class="pz-c" data-l="Inkoop">${euro(i.purchase)}</span>` +
        `<span class="pz-c" data-l="Marktprijs">${a.market.value !== null ? `${a.market.basis === 'scaled' ? '<span class="pz-approx" title="Geschat uit andere maten">≈</span>' : ''}${euro(a.market.value)}` : '<span class="pz-muted">—</span>'}</span>` +
        `<span class="pz-c pz-own" data-l="Verkoopprijs">${a.own !== null ? euro(a.own) : '<span class="pz-muted">—</span>'}</span>` +
        `<span class="pz-c" data-l="Marge">${a.own !== null ? pct(a.ownMargin) : '<span class="pz-muted">—</span>'}</span></button>`;
    }).join('') + '</div>';
}

function show(html) {
  dlg.innerHTML = html;
  if (!dlg.open) dlg.showModal();
}

/* ---------- productkaart ---------- */
let item = null; // het open product
let editComp = null; // vergelijking die wordt gewijzigd (id) of null = nieuwe

function setItem(it) {
  item = it;
  const k = items.findIndex((x) => x.id === it.id);
  if (k >= 0) items[k] = it; else items.push(it);
  render();
}
function setRefs(familyKey, list) {
  refs.set(familyKey, list);
  render();
}

function openCard(id, note = '') {
  const it = items.find((x) => x.id === id);
  if (!it) return;
  item = it;
  editComp = null;
  renderCard(note);
}

const tierLabel = { premium: 'A-merk' };

function compRow(c, a) {
  const where = c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.company)}</a>` : esc(c.company);
  const what = [c.brand, c.title].filter(Boolean).join(' · ');
  const sizeNote = c.kind === 'same' ? '<span class="pz-tag same">zelfde maat</span>'
    : c.kind === 'scaled' ? `<span class="pz-tag">maat ${esc(c.size || c.sizeKey)}</span>`
    : `<span class="pz-tag off">${c.size || c.sizeKey ? `maat ${esc(c.size || c.sizeKey)}, ` : ''}niet om te rekenen</span>`;
  const m = c.est !== null ? marginAt(c.est, item) : null;
  const ok = a.min && c.est !== null && c.est >= a.min.inc;
  return `<li class="${c.kind === 'same' ? 'same' : ''}${c.counts ? '' : ' faded'}"><div class="pz-comp-main"><b class="pz-comp-name">${where}` +
    `${tierLabel[c.tier] ? ` <span class="pz-tag tier">${tierLabel[c.tier]}</span>` : ''}</b>` +
    (what ? `<span class="pz-comp-title">${esc(what)}</span>` : '') +
    `<span class="pz-comp-when">${sizeNote}${c.pieces > 1 ? ` <span class="pz-tag">${c.pieces} stuks</span>` : ''} · ${esc(when(c.checkedAt))}</span></div>` +
    `<div class="pz-comp-price"><b>${euro(c.price)}</b>` +
    (c.kind === 'scaled' || (c.pieces > 1 && c.est !== null) ? `<span class="pz-est">≈ ${euro(c.est)} voor deze maat</span>` : '') +
    (m !== null ? `<span class="pz-m ${ok ? 'ok' : 'bad'}">${pct(m)} marge</span>` : '') + '</div>' +
    '<div class="pz-comp-acts">' +
      (c.url ? `<button type="button" class="btn small" data-act="refresh" data-id="${c.id}" title="Prijs opnieuw ophalen" aria-label="Prijs van ${esc(c.company)} opnieuw ophalen">↻</button>` : '') +
      `<button type="button" class="btn small" data-act="comp-edit" data-id="${c.id}" aria-label="Vergelijking ${esc(c.company)} wijzigen">Wijzig</button>` +
      `<button type="button" class="btn small" data-act="comp-del" data-id="${c.id}" aria-label="Vergelijking ${esc(c.company)} verwijderen">×</button>` +
    '</div></li>';
}

function renderCard(note = '', keep = {}) {
  const i = item;
  const a = info(i);
  const all = compsOf(i);
  const ec = editComp ? all.find((c) => c.id === editComp) : null;
  const same = a.rows.filter((r) => r.kind === 'same');
  const other = a.rows.filter((r) => r.kind !== 'same');
  const mk = a.market;
  const specs = i.specs || [];
  const famLabel = i.family ? `${catOf(i)} › ${i.family}` : '';
  show('<div class="vr-card pz-card">' + head(esc(i.name)) +
    ((i.articleNo || famLabel) ? `<p class="pz-ids">${i.articleNo ? `Art.nr. <b>${esc(artNo(i.articleNo))}</b>` : ''}${i.catalogNo ? ` · catalogus ${esc(i.catalogNo)}` : ''}${famLabel ? `<br><span class="pz-muted">${esc(famLabel)}</span>` : ''}</p>` : '') +
    (note ? `<p class="vr-ok" role="status">${esc(note)}</p>` : '') +
    (keep.error && !keep.inForm ? `<p class="msg bad" role="alert">${esc(keep.error)}</p>` : '') +
    '<div class="pz-tiles">' +
      `<div class="pz-tile main"><span>Verkoopprijs</span><b>${a.own !== null ? euro(a.own) : '—'}</b><small>${a.own !== null ? `${pct(a.ownMargin)} marge · ${euro(Math.round(a.own / (1 + i.vat / 100)))} excl. btw` : 'nog niet ingesteld'}</small>${pill(a.status)}</div>` +
      `<div class="pz-tile"><span>Marktprijs</span><b>${mk.value !== null ? `${mk.basis === 'scaled' ? '≈ ' : ''}${euro(mk.value)}` : '—'}</b><small>${mk.value !== null
        ? `midden van ${mk.n} ${mk.n === 1 ? 'vergelijking' : 'vergelijkingen'}${mk.basis === 'scaled' ? ', geschat uit andere maten' : ' met dezelfde maat'}`
        : 'nog geen vergelijking'}</small></div>` +
      `<div class="pz-tile advice"><span>Advies</span><b>${a.advice !== null ? euro(a.advice) : '—'}</b><small>${a.advice !== null ? `${pct(a.adviceMargin)} marge. ` : ''}${esc(a.adviceWhy)}</small>` +
        (a.advice !== null && a.advice !== a.own ? '<button type="button" class="btn small" data-act="use-advice">Als verkoopprijs instellen</button>' : '') + '</div>' +
    '</div>' +
    (specs.length ? `<h3>Maten en details</h3><dl class="vr-facts pz-specs">${specs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '') +
    '<h3>Prijsopbouw</h3><dl class="vr-facts">' +
      `<dt>Inkoopprijs</dt><dd>${euro(i.purchase)} excl. btw</dd>` +
      `<dt>Minimale marge</dt><dd>${pct(i.margin)} → minimumprijs ${euro(a.min.inc)}</dd>` +
      `<dt>Btw · afronden</dt><dd>${i.vat}% · ${esc(ROUNDINGS[i.rounding] || '')}</dd>` +
      `<dt>Laatst gewijzigd</dt><dd>${esc(when(i.updatedAt))}${i.updatedBy ? ` · ${esc(i.updatedBy)}` : ''}</dd>` +
    '</dl>' +
    `<h3>Vergelijking${all.length ? ` (${all.length})` : ''}</h3>` +
    (all.length
      ? (same.length ? `<ul class="pz-comps">${same.map((c) => compRow(c, a)).join('')}</ul>` : '<p class="pz-muted pz-none">Nog geen vergelijking met precies deze maat.</p>') +
        (other.length ? `<details class="pz-more"${same.length ? '' : ' open'}><summary>Andere maten in deze familie (${other.length})</summary><ul class="pz-comps">${other.map((c) => compRow(c, a)).join('')}</ul></details>` : '')
      : '<p class="pz-muted pz-none">Nog geen prijzen van andere bedrijven.</p>') +
    compForm(i, ec, keep) +
    '<div class="vr-card-acts pz-foot">' +
      (all.some((c) => c.url) ? '<button type="button" class="btn" data-act="refresh-all">Prijzen verversen</button>' : '') +
      '<button type="button" class="btn" data-act="edit">Prijs wijzigen</button>' +
      '<button type="button" class="btn danger" data-act="delete">Verwijderen</button>' +
      '<button type="button" class="btn" data-act="close">Sluiten</button></div>' +
    '</div>');
  if (ec || keep.inForm) $('pf-price').focus();
}

function compForm(i, ec, keep) {
  const fam = Boolean(i.familyKey);
  const sameSize = keep.same ?? (ec ? ec.sizeKey === i.sizeKey : true);
  return `<details class="pz-addbox"${ec || keep.inForm ? ' open' : ''}><summary>${ec ? `Vergelijking ${esc(ec.company)} wijzigen` : 'Vergelijking toevoegen'}</summary>` +
    '<form class="pz-compform vr-form" id="pz-compform" novalidate>' +
      `<label><span>Link naar het product <span class="vr-opt">(optioneel, dan wordt de prijs opgehaald)</span></span><div class="pz-urlrow">` +
        `<input id="pf-url" type="url" inputmode="url" maxlength="1000" autocomplete="off" placeholder="https://www.voorbeeld.nl/product" value="${esc(keep.url ?? ec?.url ?? '')}">` +
        '<button type="button" class="btn" data-act="fetch">Prijs ophalen</button></div></label>' +
      '<div class="pz-two">' +
        `<label>Bedrijf<input id="pf-company" type="text" maxlength="80" autocomplete="off" placeholder="Bijv. Toolstation" value="${esc(keep.company ?? ec?.company ?? '')}"></label>` +
        `<label><span>Prijs <span class="vr-opt">incl. btw</span></span><input id="pf-price" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(keep.price ?? moneyInput(ec?.price))}"></label>` +
        `<label><span>Merk en product <span class="vr-opt">(optioneel)</span></span><input id="pf-title" type="text" maxlength="200" autocomplete="off" value="${esc(keep.title ?? [ec?.brand, ec?.title].filter(Boolean).join(' · '))}"></label>` +
        (fam ? `<label><span>Maat</span><input id="pf-size" type="text" maxlength="60" autocomplete="off" placeholder="Bijv. 250 mm, 10x11" value="${esc(keep.size ?? (sameSize ? i.size : ec?.size || ''))}"${sameSize ? ' disabled' : ''}></label>` : '') +
      '</div>' +
      (fam ? `<label class="vr-radio pz-check"><input type="checkbox" id="pf-same"${sameSize ? ' checked' : ''}><span>Zelfde maat als dit product${i.size ? ` (${esc(i.size)})` : ''}. De vergelijking telt ook mee voor de andere maten in deze familie.</span></label>` : '') +
      `<p class="pz-fetchnote" id="pf-note" role="status">${esc(keep.fetchNote || '')}</p>` +
      `<p class="msg bad" id="pf-err" role="alert">${esc(keep.inForm ? keep.error || '' : '')}</p>` +
      `<div class="vr-card-acts">${ec ? '<button type="button" class="btn" data-act="comp-cancel">Annuleren</button>' : ''}<button type="submit" class="btn primary">${ec ? 'Opslaan' : 'Toevoegen'}</button></div>` +
    '</form></details>';
}

/* ---------- product toevoegen of wijzigen ---------- */
function itemForm(it = null, error = '') {
  const v = it || { name: '', purchase: null, margin: defMargin(), vat: defVat(), rounding: defRound(), ownPrice: null };
  show(`<form class="vr-card vr-form pz-itemform" id="pz-item" novalidate>${head(it ? 'Prijs wijzigen' : 'Product toevoegen')}` +
    `<label>Naam van het product<input id="pi-name" type="text" maxlength="120" autocomplete="off" placeholder="Bijv. Accuboormachine 18V" value="${esc(v.name)}"></label>` +
    '<div class="pz-two">' +
      `<label><span>Inkoopprijs <span class="vr-opt">excl. btw</span></span><input id="pi-buy" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(moneyInput(v.purchase))}"></label>` +
      `<label><span>Minimale marge <span class="vr-opt">%</span></span><input id="pi-margin" type="text" inputmode="decimal" autocomplete="off" value="${esc(String(v.margin).replace('.', ','))}"></label>` +
      `<label>Btw<select id="pi-vat">${vatOptions(v.vat)}</select></label>` +
      `<label>Afronden<select id="pi-round">${roundOptions(v.rounding)}</select></label>` +
    '</div>' +
    '<p class="pz-preview" id="pi-preview" aria-live="polite"></p>' +
    `<label><span>Verkoopprijs <span class="vr-opt">incl. btw, optioneel</span></span><input id="pi-own" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(moneyInput(v.ownPrice))}"></label>` +
    `<p class="msg bad" id="pi-err" role="alert">${esc(error)}</p>` +
    `<div class="vr-card-acts"><button type="button" class="btn" data-act="${it ? 'back' : 'close'}">${it ? 'Terug' : 'Annuleren'}</button><button type="submit" class="btn primary">${it ? 'Opslaan' : 'Toevoegen'}</button></div></form>`);
  preview();
  (it ? $('pi-own') : $('pi-name')).focus();
}

function readItemForm() {
  return {
    name: $('pi-name').value.trim(), purchase: parseMoney($('pi-buy').value), margin: parsePct($('pi-margin').value),
    vat: Number($('pi-vat').value), rounding: $('pi-round').value, ownRaw: $('pi-own').value.trim(), ownPrice: parseMoney($('pi-own').value),
  };
}

function preview() {
  const f = readItemForm();
  const el = $('pi-preview');
  if (f.purchase === null || f.margin === null || f.margin > 95) { el.textContent = ''; return; }
  const min = minimum(f);
  let t = `Minimumprijs: ${euro(min.inc)} incl. btw (${euro(min.ex)} excl.)`;
  if (f.ownRaw && f.ownPrice !== null) t += ` · verkoopprijs geeft ${pct(marginAt(f.ownPrice, f))} marge${f.ownPrice < min.inc ? ', onder je minimum' : ''}`;
  el.textContent = `${t}.`;
}

async function saveItem() {
  const f = readItemForm();
  const err = (t, id) => { $('pi-err').textContent = t; $(id)?.focus(); };
  if (!f.name) return err('Geef het product een naam.', 'pi-name');
  if (f.purchase === null) return err('Vul de inkoopprijs in als bedrag, bijv. 12,50.', 'pi-buy');
  if (f.margin === null || f.margin > 95) return err('Vul een marge tussen 0 en 95% in.', 'pi-margin');
  if (f.ownRaw && f.ownPrice === null) return err('Vul de verkoopprijs in als bedrag, of laat hem leeg.', 'pi-own');
  busy($('pz-item'), true);
  const editing = item && dlg.querySelector('[data-act=back]');
  const body = { action: 'save', name: f.name, purchase: f.purchase, margin: f.margin, vat: f.vat, rounding: f.rounding, ownPrice: f.ownRaw ? f.ownPrice : null };
  if (editing) body.id = item.id;
  const { ok, data } = await api('/api/prices', body).catch(() => ({ ok: false, data: {} }));
  if (!ok) { busy($('pz-item'), false); return err(data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'); }
  if (!editing) savePrefs({ margin: f.margin, vat: f.vat, rounding: f.rounding });
  setItem(data.item);
  editComp = null;
  renderCard(editing ? 'Opgeslagen.' : 'Toegevoegd. Zet er nu de prijzen van andere bedrijven bij.');
  if (!editing) { dlg.querySelector('.pz-addbox').open = true; $('pf-url').focus(); }
}

/* ---------- vergelijkingen ---------- */
const sizeKeyOf = (s) => {
  const t = String(s || '').toLowerCase().replace(',', '.');
  const pair = t.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/);
  if (pair) { const [x, y] = [Number(pair[1]), Number(pair[2])].sort((p, q) => p - q); return `${x}x${y}`; }
  const set = t.match(/(\d+)\s*-?\s*(delig|dlg|pcs|stuks?)/);
  if (set) return `set:${set[1]}`;
  const n = t.match(/(\d+(?:\.\d+)?)/);
  return n ? String(Number(n[1])) : '';
};
async function fetchFromUrl() {
  const url = $('pf-url').value.trim();
  $('pf-err').textContent = '';
  if (!url) { $('pf-err').textContent = 'Plak eerst de link naar het product op de site van het andere bedrijf.'; $('pf-url').focus(); return; }
  const btn = dlg.querySelector('[data-act=fetch]');
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Ophalen…';
  $('pf-note').textContent = '';
  const { ok, data } = await api('/api/prices', { action: 'fetch', url: /^https?:\/\//i.test(url) ? url : `https://${url}` }).catch(() => ({ ok: false, data: {} }));
  btn.disabled = false; btn.textContent = label;
  if (data.url) $('pf-url').value = data.url;
  if (data.company && !$('pf-company').value.trim()) $('pf-company').value = data.company;
  if (data.title && !$('pf-title').value.trim()) $('pf-title').value = data.title;
  if (!ok) { $('pf-err').textContent = data.error || 'Ophalen lukt nu niet. Vul de prijs zelf in.'; $('pf-price').focus(); return; }
  $('pf-price').value = moneyInput(data.price);
  $('pf-note').textContent = `Gevonden: ${euro(data.price)}${data.title ? ` voor “${data.title}”` : ''}. Klopt het product, de maat en is het de prijs incl. btw? Kies dan ${editComp ? 'Opslaan' : 'Toevoegen'}.`;
  $('pf-company').focus();
}

async function saveComp() {
  const company = $('pf-company').value.trim();
  const price = parseMoney($('pf-price').value);
  let url = $('pf-url').value.trim();
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  const err = (t, id) => { $('pf-err').textContent = t; $(id)?.focus(); };
  if (!company) return err('Vul de naam van het bedrijf in.', 'pf-company');
  if (price === null || price === 0) return err('Vul de prijs in als bedrag, bijv. 24,95.', 'pf-price');
  const fam = Boolean(item.familyKey);
  const same = fam ? $('pf-same').checked : true;
  const size = fam ? (same ? item.size : $('pf-size').value.trim()) : '';
  if (fam && !same && !size) return err('Vul de maat van het vergeleken product in.', 'pf-size');
  const ec = editComp ? compsOf(item).find((c) => c.id === editComp) : null;
  const body = {
    action: 'comp-save', company, price, url, title: $('pf-title').value.trim(), brand: '', pieces: ec?.pieces || 1, tier: ec?.tier || '',
    size, sizeKey: fam ? (same ? item.sizeKey : sizeKeyOf(size)) : '',
  };
  if (ec) { body.id = ec.id; if (ec.brand && body.title.startsWith(`${ec.brand} · `)) { body.brand = ec.brand; body.title = body.title.slice(ec.brand.length + 3); } }
  if (fam && (!ec || ec.familyKey)) body.familyKey = item.familyKey; else body.itemId = item.id;
  busy($('pz-compform'), true);
  const { ok, data } = await api('/api/prices', body).catch(() => ({ ok: false, data: {} }));
  if (!ok) { busy($('pz-compform'), false); return err(data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'); }
  const was = editComp;
  editComp = null;
  if (data.refs) setRefs(data.familyKey, data.refs); else setItem(data.item);
  renderCard(was ? 'Vergelijking bijgewerkt.' : `Vergelijking met ${company} toegevoegd.`);
}

async function refresh(ids) {
  for (const b of dlg.querySelectorAll('[data-act=refresh], [data-act=refresh-all]')) b.disabled = true;
  const changes = [];
  const fails = [];
  for (const id of ids) {
    const c = compsOf(item).find((x) => x.id === id);
    const { ok, data } = await api('/api/prices', { action: 'refresh', id }).catch(() => ({ ok: false, data: {} }));
    if (ok) {
      if (data.refs) refs.set(data.familyKey, data.refs); else { const k = items.findIndex((x) => x.id === data.item.id); items[k] = data.item; item = data.item; }
      if (data.before !== data.price) changes.push(`${c.company}: ${euro(data.before)} → ${euro(data.price)}`);
    } else fails.push(`${c?.company || 'Onbekend'}: ${data.error || 'niet gelukt'}`);
  }
  render();
  const done = ids.length - fails.length;
  let note = done ? (changes.length ? `Ververst. Gewijzigd: ${changes.join(', ')}.` : `Ververst: ${done === 1 ? 'de prijs is' : 'alle prijzen zijn'} gelijk gebleven.`) : '';
  if (fails.length) note += `${note ? ' ' : ''}Niet gelukt: ${fails.join('; ')}`;
  renderCard(note);
}

function confirmView(text, act) {
  const box = document.createElement('div');
  box.className = 'vr-match pz-confirm';
  box.innerHTML = `<p>${text}</p><div class="vr-match-acts"><button type="button" class="btn danger" data-act="${act}">Ja, verwijderen</button><button type="button" class="btn" data-act="no">Nee</button></div>`;
  dlg.querySelector('.pz-confirm')?.remove();
  dlg.querySelector('.pz-foot').before(box);
  box.querySelector('.btn.danger').focus();
}

async function takeAll(btn) {
  const { cat, fam } = route();
  const inF = items.filter((i) => catOf(i) === cat && i.family === fam);
  const prices = inF.map((i) => ({ i, a: info(i) })).filter(({ i, a }) => a.advice !== null && a.advice !== i.ownPrice).map(({ i, a }) => ({ id: i.id, ownPrice: a.advice }));
  if (!prices.length) return;
  if (!btn.dataset.sure) { btn.dataset.sure = '1'; btn.textContent = `Zeker? ${prices.length} verkoopprijzen worden het advies`; return; }
  btn.disabled = true;
  const { ok, data } = await api('/api/prices', { action: 'set-prices', prices }).catch(() => ({ ok: false, data: {} }));
  if (!ok) { btn.disabled = false; btn.textContent = data.error || 'Opslaan lukt nu niet.'; return; }
  for (const p of prices) { const it = items.find((x) => x.id === p.id); if (it) it.ownPrice = p.ownPrice; }
  render();
}

/* ---------- klikken en versturen ---------- */
let delComp = null;
$('pz-add').addEventListener('click', () => { item = null; itemForm(); });
$('pz-q').addEventListener('input', render);
$('pz-list').addEventListener('click', (e) => {
  const b = e.target.closest('.pz-row[data-id]');
  if (b) { openCard(Number(b.dataset.id)); return; }
  if (e.target.id === 'pz-takeall') takeAll(e.target);
});
dlg.addEventListener('click', async (e) => {
  if (e.target === dlg) { dlg.close(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  const id = Number(b.dataset.id);
  if (act === 'close') dlg.close();
  else if (act === 'edit') itemForm(item);
  else if (act === 'back') renderCard();
  else if (act === 'fetch') fetchFromUrl();
  else if (act === 'comp-edit') { editComp = id; renderCard(); }
  else if (act === 'comp-cancel') { editComp = null; renderCard(); }
  else if (act === 'refresh') refresh([id]);
  else if (act === 'refresh-all') refresh(compsOf(item).filter((c) => c.url).map((c) => c.id));
  else if (act === 'no') dlg.querySelector('.pz-confirm')?.remove();
  else if (act === 'comp-del') {
    delComp = id;
    const c = compsOf(item).find((x) => x.id === id);
    confirmView(`De vergelijking met <b>${esc(c?.company || '')}</b> verwijderen?${c?.familyKey ? ' Hij verdwijnt dan bij alle maten in deze familie.' : ''}`, 'comp-del-yes');
  } else if (act === 'comp-del-yes') {
    const { ok, data } = await api('/api/prices', { action: 'comp-delete', id: delComp }).catch(() => ({ ok: false, data: {} }));
    if (!ok) { renderCard('', { error: data.error || 'Verwijderen lukt nu niet.' }); return; }
    if (editComp === delComp) editComp = null;
    if (data.refs) setRefs(data.familyKey, data.refs); else setItem(data.item);
    renderCard('Vergelijking verwijderd.');
  } else if (act === 'delete') {
    confirmView(`<b>${esc(item.name)}</b> uit de prijstool verwijderen?`, 'delete-yes');
  } else if (act === 'delete-yes') {
    const { ok, data } = await api('/api/prices', { action: 'delete', id: item.id }).catch(() => ({ ok: false, data: {} }));
    if (!ok) { renderCard('', { error: data.error || 'Verwijderen lukt nu niet.' }); return; }
    items = items.filter((x) => x.id !== item.id);
    render();
    dlg.close();
  } else if (act === 'use-advice') {
    const a = info(item);
    const { ok, data } = await api('/api/prices', { action: 'set-prices', prices: [{ id: item.id, ownPrice: a.advice }] }).catch(() => ({ ok: false, data: {} }));
    if (!ok) { renderCard('', { error: data.error || 'Opslaan lukt nu niet.' }); return; }
    item.ownPrice = a.advice;
    render();
    renderCard(`De verkoopprijs is nu ${euro(a.advice)}.`);
  }
});
dlg.addEventListener('input', (e) => { if (e.target.id?.startsWith('pi-')) preview(); });
dlg.addEventListener('change', (e) => {
  if (e.target.id?.startsWith('pi-')) preview();
  if (e.target.id === 'pf-same') {
    $('pf-size').disabled = e.target.checked;
    $('pf-size').value = e.target.checked ? item.size : '';
    if (!e.target.checked) $('pf-size').focus();
  }
});
dlg.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'pf-url') { e.preventDefault(); fetchFromUrl(); }
});
dlg.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'pz-item') saveItem();
  else if (e.target.id === 'pz-compform') saveComp();
});
dlg.addEventListener('close', () => { editComp = null; delComp = null; });
load();
