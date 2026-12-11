// Iron Tools → Prijstool. Verkoopprijzen berekenen uit inkoopprijs + minimale marge, en vergelijken met andere bedrijven.
// Bovenaan "Snel rekenen" (niets opgeslagen). Daaronder de opgeslagen producten; tik op een product voor de prijskaart:
// minimumprijs, goedkoopste concurrent, adviesprijs, je eigen verkoopprijs en de prijzen van andere bedrijven
// (met link: de prijs wordt van hun pagina opgehaald, en kan later met één tik worden ververst).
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

/* ---------- lijst ---------- */
let items = [];
async function load() {
  const { ok, data } = await api('/api/prices').catch(() => ({ ok: false, data: {} }));
  if (!ok) { $('pz-list').innerHTML = `<p class="placeholder">${esc(data.error || 'De prijstool kan nu niet worden geladen.')}</p>`; return; }
  items = data.items || [];
  render();
}

function render() {
  const q = $('pz-q').value.trim().toLowerCase();
  const list = q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;
  $('pz-count').textContent = `${items.length} ${items.length === 1 ? 'product' : 'producten'}`;
  $('pz-list').innerHTML = list.length
    ? '<div class="vr-row pz-row vr-headrow" aria-hidden="true"><span>Product</span><span>Inkoop</span><span>Minimum</span><span>Goedkoopste</span><span>Jouw prijs</span></div>' +
      list.map((i) => {
        const a = analyse(i, i.competitors);
        return `<button type="button" class="vr-row pz-row" data-id="${i.id}"><span class="pz-name"><b>${esc(i.name)}</b>${pill(a.status)}</span>` +
          `<span class="pz-c" data-l="Inkoop">${euro(i.purchase)}</span>` +
          `<span class="pz-c" data-l="Minimum">${euro(a.min?.inc)}</span>` +
          `<span class="pz-c" data-l="Goedkoopste">${a.low !== null ? euro(a.low) : '<span class="pz-muted">—</span>'}</span>` +
          `<span class="pz-c pz-own" data-l="Jouw prijs">${a.own !== null ? euro(a.own) : '<span class="pz-muted">—</span>'}</span></button>`;
      }).join('')
    : `<p class="placeholder">${q ? 'Niets gevonden.' : 'Nog geen producten. Kies "Product toevoegen" om prijzen te berekenen en te vergelijken.'}</p>`;
}

function show(html) {
  dlg.innerHTML = html;
  if (!dlg.open) dlg.showModal();
}

/* ---------- prijskaart ---------- */
let item = null; // het open product
let editComp = null; // concurrent die wordt gewijzigd (id) of null = nieuwe

function setItem(it) {
  item = it;
  const k = items.findIndex((x) => x.id === it.id);
  if (k >= 0) items[k] = it; else items.push(it);
  items.sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  render();
}

function openCard(id, note = '') {
  const it = items.find((x) => x.id === id);
  if (!it) return;
  item = it;
  editComp = null;
  renderCard(note);
}

function renderCard(note = '', keep = {}) {
  const i = item;
  const a = analyse(i, i.competitors);
  const compRow = (c) => {
    const m = marginAt(c.price, i);
    const ok = a.min && c.price >= a.min.inc;
    const name = c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.company)}</a>` : esc(c.company);
    return `<li class="${c.price === a.low ? 'low' : ''}"><div class="pz-comp-main"><b class="pz-comp-name">${name}</b>` +
      `<span class="pz-comp-when">${esc(when(c.checkedAt))}${c.checkedBy ? ` · ${esc(c.checkedBy)}` : ''}</span></div>` +
      `<div class="pz-comp-price"><b>${euro(c.price)}</b><span class="pz-m ${ok ? 'ok' : 'bad'}">${pct(m)} marge</span></div>` +
      '<div class="pz-comp-acts">' +
        (c.url ? `<button type="button" class="btn small" data-act="refresh" data-id="${c.id}" title="Prijs opnieuw ophalen" aria-label="Prijs van ${esc(c.company)} opnieuw ophalen">↻</button>` : '') +
        `<button type="button" class="btn small" data-act="comp-edit" data-id="${c.id}" aria-label="Prijs van ${esc(c.company)} wijzigen">Wijzig</button>` +
        `<button type="button" class="btn small" data-act="comp-del" data-id="${c.id}" aria-label="Prijs van ${esc(c.company)} verwijderen">×</button>` +
      '</div></li>';
  };
  const ec = editComp ? i.competitors.find((c) => c.id === editComp) : null;
  show('<div class="vr-card pz-card">' + head(esc(i.name)) +
    (note ? `<p class="vr-ok" role="status">${esc(note)}</p>` : '') +
    '<div class="pz-tiles">' +
      `<div class="pz-tile main"><span>Minimumprijs</span><b>${euro(a.min.inc)}</b><small>${euro(a.min.ex)} excl. btw · ${pct(i.margin)} marge</small></div>` +
      `<div class="pz-tile"><span>Goedkoopste concurrent</span>${a.low !== null
        ? `<b>${euro(a.low)}</b><small>${esc(i.competitors.find((c) => c.price === a.low)?.company || '')} · ${pct(marginAt(a.low, i))} marge</small>`
        : '<b class="pz-muted">—</b><small>nog geen prijzen</small>'}</div>` +
      `<div class="pz-tile advice"><span>Adviesprijs</span><b>${euro(a.advice)}</b><small>${pct(a.adviceMargin)} marge. ${esc(a.adviceWhy)}</small>` +
        (a.advice !== a.own ? `<button type="button" class="btn small" data-act="use-advice">Als mijn prijs instellen</button>` : '') + '</div>' +
    '</div>' +
    `<div class="vr-stockline pz-ownline"><span>Jouw verkoopprijs</span><b>${a.own !== null ? euro(a.own) : '—'}</b>` +
      (a.own !== null ? `<span class="pz-muted">${pct(a.ownMargin)} marge</span>${pill(a.status)}` : '<span class="pz-muted">nog niet ingesteld</span>') + '</div>' +
    '<dl class="vr-facts">' +
      `<dt>Inkoopprijs</dt><dd>${euro(i.purchase)} excl. btw</dd>` +
      `<dt>Minimale marge</dt><dd>${pct(i.margin)}</dd>` +
      `<dt>Btw</dt><dd>${i.vat}%</dd>` +
      `<dt>Afronden</dt><dd>${ROUNDINGS[i.rounding] || ''}</dd>` +
      (a.count > 1 ? `<dt>Concurrenten</dt><dd>${euro(a.low)} tot ${euro(a.high)}</dd>` : '') +
      `<dt>Laatst gewijzigd</dt><dd>${esc(when(i.updatedAt))}${i.updatedBy ? ` · ${esc(i.updatedBy)}` : ''}</dd>` +
    '</dl>' +
    `<h3>Andere bedrijven${a.count ? ` (${a.count})` : ''}</h3>` +
    (a.count ? `<ul class="pz-comps">${i.competitors.map(compRow).join('')}</ul>` : '<p class="pz-muted pz-none">Nog geen prijzen van andere bedrijven.</p>') +
    `<form class="pz-compform vr-form" id="pz-compform" novalidate><h4>${ec ? `Prijs van ${esc(ec.company)} wijzigen` : 'Prijs van een ander bedrijf toevoegen'}</h4>` +
      `<label><span>Link naar het product <span class="vr-opt">(optioneel, dan wordt de prijs opgehaald)</span></span><div class="pz-urlrow">` +
        `<input id="pf-url" type="url" inputmode="url" maxlength="1000" autocomplete="off" placeholder="https://www.voorbeeld.nl/product" value="${esc(keep.url ?? ec?.url ?? '')}">` +
        '<button type="button" class="btn" data-act="fetch">Prijs ophalen</button></div></label>' +
      '<div class="pz-two">' +
        `<label>Bedrijf<input id="pf-company" type="text" maxlength="80" autocomplete="off" placeholder="Bijv. Toolstation" value="${esc(keep.company ?? ec?.company ?? '')}"></label>` +
        `<label><span>Prijs <span class="vr-opt">incl. btw</span></span><input id="pf-price" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(keep.price ?? moneyInput(ec?.price))}"></label>` +
      '</div>' +
      `<p class="pz-fetchnote" id="pf-note" role="status">${esc(keep.fetchNote || '')}</p>` +
      `<p class="msg bad" id="pf-err" role="alert">${esc(keep.error || '')}</p>` +
      `<div class="vr-card-acts">${ec ? '<button type="button" class="btn" data-act="comp-cancel">Annuleren</button>' : ''}<button type="submit" class="btn primary">${ec ? 'Opslaan' : 'Toevoegen'}</button></div>` +
    '</form>' +
    '<div class="vr-card-acts pz-foot">' +
      (i.competitors.some((c) => c.url) ? '<button type="button" class="btn" data-act="refresh-all">Alle prijzen verversen</button>' : '') +
      '<button type="button" class="btn" data-act="edit">Product wijzigen</button>' +
      '<button type="button" class="btn danger" data-act="delete">Verwijderen</button>' +
      '<button type="button" class="btn" data-act="close">Sluiten</button></div>' +
    '</div>');
  if (ec) $('pf-price').focus();
}

/* ---------- product toevoegen of wijzigen ---------- */
function itemForm(it = null, error = '') {
  const v = it || { name: '', purchase: null, margin: defMargin(), vat: defVat(), rounding: defRound(), ownPrice: null };
  show(`<form class="vr-card vr-form pz-itemform" id="pz-item" novalidate>${head(it ? 'Product wijzigen' : 'Product toevoegen')}` +
    `<label>Naam van het product<input id="pi-name" type="text" maxlength="120" autocomplete="off" placeholder="Bijv. Accuboormachine 18V" value="${esc(v.name)}"></label>` +
    '<div class="pz-two">' +
      `<label><span>Inkoopprijs <span class="vr-opt">excl. btw</span></span><input id="pi-buy" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(moneyInput(v.purchase))}"></label>` +
      `<label><span>Minimale marge <span class="vr-opt">%</span></span><input id="pi-margin" type="text" inputmode="decimal" autocomplete="off" value="${esc(String(v.margin).replace('.', ','))}"></label>` +
      `<label>Btw<select id="pi-vat">${vatOptions(v.vat)}</select></label>` +
      `<label>Afronden<select id="pi-round">${roundOptions(v.rounding)}</select></label>` +
    '</div>' +
    '<p class="pz-preview" id="pi-preview" aria-live="polite"></p>' +
    `<label><span>Jouw verkoopprijs <span class="vr-opt">incl. btw, optioneel (kan ook later, of neem het advies)</span></span><input id="pi-own" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(moneyInput(v.ownPrice))}"></label>` +
    `<p class="msg bad" id="pi-err" role="alert">${esc(error)}</p>` +
    `<div class="vr-card-acts"><button type="button" class="btn" data-act="${it ? 'back' : 'close'}">${it ? 'Terug' : 'Annuleren'}</button><button type="submit" class="btn primary">${it ? 'Opslaan' : 'Toevoegen'}</button></div></form>`);
  preview();
  $('pi-name').focus();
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
  if (f.ownRaw && f.ownPrice !== null) t += ` · jouw prijs geeft ${pct(marginAt(f.ownPrice, f))} marge${f.ownPrice < min.inc ? ', onder je minimum' : ''}`;
  el.textContent = `${t}.`;
}

async function saveItem() {
  const f = readItemForm();
  const err = (t, id) => { $('pi-err').textContent = t; $(id)?.focus(); };
  if (!f.name) return err('Geef het product een naam.', 'pi-name');
  if (f.purchase === null) return err('Vul de inkoopprijs in als bedrag, bijv. 12,50.', 'pi-buy');
  if (f.margin === null || f.margin > 95) return err('Vul een marge tussen 0 en 95% in.', 'pi-margin');
  if (f.ownRaw && f.ownPrice === null) return err('Vul je verkoopprijs in als bedrag, of laat hem leeg.', 'pi-own');
  busy($('pz-item'), true);
  const editing = item && dlg.querySelector('[data-act=back]');
  const body = { action: 'save', name: f.name, purchase: f.purchase, margin: f.margin, vat: f.vat, rounding: f.rounding, ownPrice: f.ownRaw ? f.ownPrice : null };
  if (editing) body.id = item.id;
  const { ok, data } = await api('/api/prices', body).catch(() => ({ ok: false, data: {} }));
  if (!ok) { busy($('pz-item'), false); return err(data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'); }
  savePrefs({ margin: f.margin, vat: f.vat, rounding: f.rounding });
  setItem(data.item);
  editComp = null;
  renderCard(editing ? 'Opgeslagen.' : 'Toegevoegd. Zet er nu de prijzen van andere bedrijven bij.');
  if (!editing) $('pf-url').focus();
}

/* ---------- concurrenten ---------- */
const compKeep = (extra = {}) => ({ url: $('pf-url').value, company: $('pf-company').value, price: $('pf-price').value, ...extra });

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
  if (!ok) { $('pf-err').textContent = data.error || 'Ophalen lukt nu niet. Vul de prijs zelf in.'; $('pf-price').focus(); return; }
  $('pf-price').value = moneyInput(data.price);
  $('pf-note').textContent = `Gevonden: ${euro(data.price)}${data.title ? ` voor “${data.title}”` : ''}. Klopt het product en is het de prijs incl. btw? Kies dan ${editComp ? 'Opslaan' : 'Toevoegen'}.`;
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
  busy($('pz-compform'), true);
  const body = { action: 'comp-save', itemId: item.id, company, price, url };
  if (editComp) body.id = editComp;
  const { ok, data } = await api('/api/prices', body).catch(() => ({ ok: false, data: {} }));
  if (!ok) { busy($('pz-compform'), false); return err(data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'); }
  const was = editComp;
  editComp = null;
  setItem(data.item);
  renderCard(was ? 'Prijs bijgewerkt.' : `Prijs van ${company} toegevoegd.`);
}

async function refresh(ids) {
  const btns = dlg.querySelectorAll('[data-act=refresh], [data-act=refresh-all]');
  for (const b of btns) b.disabled = true;
  const changes = [];
  const fails = [];
  for (const id of ids) {
    const c = item.competitors.find((x) => x.id === id);
    const { ok, data } = await api('/api/prices', { action: 'refresh', id }).catch(() => ({ ok: false, data: {} }));
    if (ok) {
      setItem(data.item);
      if (data.before !== data.price) changes.push(`${c.company}: ${euro(data.before)} → ${euro(data.price)}`);
    } else fails.push(`${c?.company || 'Onbekend'}: ${data.error || 'niet gelukt'}`);
  }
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

/* ---------- klikken en versturen ---------- */
let delComp = null;
$('pz-add').addEventListener('click', () => { item = null; itemForm(); });
$('pz-q').addEventListener('input', render);
$('pz-list').addEventListener('click', (e) => { const b = e.target.closest('.pz-row[data-id]'); if (b) openCard(Number(b.dataset.id)); });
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
  else if (act === 'refresh-all') refresh(item.competitors.filter((c) => c.url).map((c) => c.id));
  else if (act === 'no') dlg.querySelector('.pz-confirm')?.remove();
  else if (act === 'comp-del') {
    delComp = id;
    const c = item.competitors.find((x) => x.id === id);
    confirmView(`De prijs van <b>${esc(c?.company || '')}</b> verwijderen?`, 'comp-del-yes');
  } else if (act === 'comp-del-yes') {
    const { ok, data } = await api('/api/prices', { action: 'comp-delete', id: delComp }).catch(() => ({ ok: false, data: {} }));
    if (ok) { if (editComp === delComp) editComp = null; setItem(data.item); renderCard('Prijs verwijderd.'); }
    else renderCard('', { error: data.error || 'Verwijderen lukt nu niet.' });
  } else if (act === 'delete') {
    confirmView(`<b>${esc(item.name)}</b> en alle prijzen van andere bedrijven uit de prijstool verwijderen?`, 'delete-yes');
  } else if (act === 'delete-yes') {
    const { ok, data } = await api('/api/prices', { action: 'delete', id: item.id }).catch(() => ({ ok: false, data: {} }));
    if (!ok) { renderCard('', { error: data.error || 'Verwijderen lukt nu niet.' }); return; }
    items = items.filter((x) => x.id !== item.id);
    render();
    dlg.close();
  } else if (act === 'use-advice') {
    const a = analyse(item, item.competitors);
    const { ok, data } = await api('/api/prices', { action: 'save', id: item.id, name: item.name, purchase: item.purchase, margin: item.margin, vat: item.vat, rounding: item.rounding, ownPrice: a.advice }).catch(() => ({ ok: false, data: {} }));
    if (ok) { setItem(data.item); renderCard(`Jouw verkoopprijs is nu ${euro(a.advice)}.`); }
    else renderCard('', { error: data.error || 'Opslaan lukt nu niet.' });
  }
});
dlg.addEventListener('input', (e) => { if (e.target.id?.startsWith('pi-')) preview(); });
dlg.addEventListener('change', (e) => { if (e.target.id?.startsWith('pi-')) preview(); });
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
