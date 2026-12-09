// Werving → Kandidaten: lijst met kaartjes, zoeken en filteren, formulier op het hele scherm,
// profiel met voortgang, en de documentenkaart met bestanden (foto's en pdf's).
// Overgenomen uit de Recruitment Hub; de gegevens staan nu in onze eigen database (api/candidates.js, api/files.js).
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, opts, $, fmtDay, fmtShort, fmtStamp, fmtPhone, row, recruitCard, datalists, fade, store, picker, ICON_EDIT } from './werving.js';
import { el, whenText, actions, saveLink, planBox } from './zoomui.js';

await setupPage();

const EMPLOYMENT = ['ZZP', 'Vast', 'Tijdelijk detachering', 'Tijdelijk uitzenden'];
const NOTICE = [0, 7, 14, 21, 30, 60];
// Uitkomsten van het nabellen (Werving → Beschikbaarheid).
const CALL_TEXT = { beschikbaar: 'nu beschikbaar', later: 'later beschikbaar', bezet: 'heeft werk', 'geen-interesse': 'geen interesse', 'geen-gehoor': 'niet opgenomen', voicemail: 'voicemail ingesproken', terugbellen: 'terugbellen', 'onjuist-nummer': 'nummer klopt niet', 'niet-bereikt': 'niet bereikt', bijgewerkt: 'bijgewerkt' }; // 0 = geen opzegtermijn
const TRANSPORT = ['Auto', 'Bus', 'OV'];
const LANGS = ['Nederlands', 'Engels', 'Duits', 'Frans', 'Spaans', 'Italiaans', 'Portugees', 'Pools', 'Roemeens', 'Bulgaars', 'Hongaars', 'Tsjechisch', 'Slowaaks', 'Kroatisch', 'Servisch', 'Grieks', 'Turks', 'Arabisch', 'Marokkaans', 'Russisch', 'Oekraïens', 'Litouws', 'Lets', 'Chinees', 'Hindi', 'Urdu', 'Papiaments', 'Tigrinya', 'Farsi', 'Albanees', 'Deens', 'Zweeds', 'Noors', 'Fins'];

// Welke documenten nodig zijn hangt af van de soort kandidaat. exp: true = een datum is verplicht zodra het document is ontvangen.
// made: true = die datum is de vervaardigingsdatum (KVK-uittreksel) en geen vervaldatum.
const DOC_SETS = {
  'nl-zzp': { label: 'Nederlandse ZZP', items: [
    { name: 'KVK-uittreksel', exp: true, made: true }, { name: 'BTW-id nummer', exp: false }, { name: 'AVB', exp: true }, { name: 'VCA', exp: true },
    { name: 'Kopie bankpas', exp: true }, { name: 'Kopie ID (VZ + AZ)', exp: true }, { name: 'Ondernemerscheck', exp: false }] },
  'foreign-zzp': { label: 'Buitenlandse ZZP', items: [
    { name: 'KVK-uittreksel', exp: true, made: true }, { name: 'BTW-nummer', exp: false }, { name: 'AVB', exp: true }, { name: 'VCA', exp: true },
    { name: 'Kopie bankpas', exp: true }, { name: 'Kopie ID (VZ + AZ)', exp: true },
    { name: 'Inschrijving posted workers', exp: true }, { name: 'Ondernemerscheck', exp: false }] },
  employee: { label: 'Werknemer (vast)', items: [
    { name: 'CV', exp: false }, { name: 'Bankpas', exp: true }, { name: 'ID', exp: true }, { name: 'NAW-gegevens', exp: false }] },
};
const ZZP_SETS = { 'nl-zzp': 1, 'foreign-zzp': 1 }; // bij deze soorten horen bedrijfsgegevens
const DOC_ALIAS = { 'VCA VOL': 'VCA' }; // eerder opgeslagen documenten met de oude naam tellen gewoon mee onder de nieuwe naam
const MAX_FILE = 4 * 1024 * 1024; // zelfde grens als de server (api/files.js)

function docItem(name) {
  for (const k of Object.keys(DOC_SETS)) {
    const it = DOC_SETS[k].items.find((x) => x.name === name);
    if (it) return it;
  }
  return null;
}
const dateLabel = (it) => (it && it.made ? 'Vervaardigingsdatum' : 'Vervaldatum');
const shortLabel = (it) => (it && it.made ? 'Vervaardigd' : 'Vervaldatum'); // korter, zodat naam en datum op één regel passen
const isZzp = (d) => !!ZZP_SETS[d.docSet] || (!d.docSet && d.employment === 'ZZP');
const docItems = (key) => (DOC_SETS[key] ? DOC_SETS[key].items : []);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Alle tarieven zijn in euro per uur. Oudere kandidaten kunnen er nog als tekst in staan.
function rateNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = String(v == null ? '' : v).replace(',', '.').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}
function fmtRate(v, short) {
  const n = rateNum(v);
  if (n == null) return v ? String(v) : '';
  return `€ ${n.toLocaleString('nl-NL', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}${short ? '/uur' : ' per uur'}`;
}
function ageOf(b) {
  if (!b) return null;
  const p = b.split('-');
  if (p.length !== 3) return null;
  const t = new Date();
  let a = t.getFullYear() - (+p[0]);
  if (t.getMonth() + 1 < (+p[1]) || (t.getMonth() + 1 === (+p[1]) && t.getDate() < (+p[2]))) a--;
  return a >= 0 && a < 120 ? a : null;
}

const main = $('main');
const overlays = $('overlays');
const cands = store('/api/candidates');

let docs = null; // alle kandidaten (null = nog aan het laden)
let loadError = '';
let detailId = null; // id van de kandidaat die op zijn eigen pagina open staat
let confirmDel = null;
let filters = { q: '', emp: '', prog: '', lic: '', lang: '', prov: '' };
let listScroll = 0;
const langPick = picker('c-lang', 'Talen', LANGS, { placeholder: 'Zoek een taal…', none: 'Geen taal gevonden', keepUnknown: true });

function norm(o) {
  if (o.notice === 13) o.notice = 14; // 13 dagen bestaat niet meer: dat is 14 dagen
  if (Array.isArray(o.documents)) o.documents = o.documents.map((x) => (x && DOC_ALIAS[x.type] ? { ...x, type: DOC_ALIAS[x.type] } : x));
  return o;
}
const curCand = (id) => (docs || []).find((x) => x.id === id) || null;
function put(rec) {
  rec = norm(rec);
  const i = docs.findIndex((x) => x.id === rec.id);
  if (i >= 0) docs[i] = rec; else docs.unshift(rec);
  return rec;
}
// Velden van één kandidaat bijwerken en het scherm opnieuw tekenen.
async function save(id, patch) {
  const rec = put(await cands.update(id, patch));
  refresh();
  return rec;
}
function refresh() { if (detailId) renderDetail(); else renderList(); }

/* ---- formulier ---- */
function formHtml() {
  return '<div class="overlay" id="overlay" hidden><form class="modal" id="cform" role="dialog" aria-modal="true" aria-labelledby="c-title" novalidate>' +
    '<div class="mhead"><h2 id="c-title">Kandidaat toevoegen</h2><button type="button" class="btn small" id="c-close" aria-label="Sluiten">×</button></div>' +

    '<div class="sec">Persoon</div><div class="fields">' +
      '<div><label for="c-first">Voornaam</label><input id="c-first" type="text" autocomplete="off"></div>' +
      '<div><label for="c-last">Achternaam *</label><input id="c-last" type="text" autocomplete="off"></div>' +
      '<div><label for="c-mobile">Mobiel</label><input id="c-mobile" type="tel" autocomplete="off"></div>' +
      '<div><label for="c-mail">E-mail</label><input id="c-mail" type="email" autocomplete="off"></div>' +
      '<div><label for="c-birth">Geboortedatum</label><input id="c-birth" type="date"></div>' +
    '</div>' +

    '<div class="sec">Werk</div><div class="fields">' +
      '<div><label for="c-title2">Functietitel</label><input id="c-title2" type="text" autocomplete="off"></div>' +
      '<div><label for="c-years">Ervaring in jaren</label><input id="c-years" type="number" min="0" max="60" step="1" inputmode="numeric"></div>' +
      `<div><label for="c-employment">Gewenst dienstverband</label><select id="c-employment">${opts(EMPLOYMENT, 'Kies…')}</select></div>` +
      '<div><label for="c-rate">Verwacht tarief</label><div class="unit"><span>€</span><input id="c-rate" type="number" min="0" step="0.5" inputmode="decimal" placeholder="45"><span>per uur</span></div></div>' +
      `<div><label for="c-notice">Opzegtermijn</label><select id="c-notice"><option value="">Kies…</option>${NOTICE.map((n) => `<option value="${n}">${n === 0 ? 'Geen' : `${n} dagen`}</option>`).join('')}</select></div>` +
      '<div><label for="c-avail">Beschikbaar per</label><input id="c-avail" type="date"></div>' +
    '</div>' +

    '<div class="sec">Adres</div><div class="fields">' +
      '<div class="wide"><label for="c-street">Straat en huisnummer</label><input id="c-street" type="text" autocomplete="off" placeholder="bijv. Stationsstraat 12"></div>' +
      '<div><label for="c-zip">Postcode</label><input id="c-zip" type="text" autocomplete="off"></div>' +
      '<div><label for="c-city">Plaats</label><input id="c-city" type="text" autocomplete="off"></div>' +
      '<div><label for="c-prov">Provincie</label><input id="c-prov" type="text" list="dl-prov" autocomplete="off"></div>' +
      '<div><label for="c-country">Land</label><input id="c-country" type="text" list="dl-country" autocomplete="off" value="Nederland"></div>' +
      datalists() +
    '</div>' +

    '<div id="co-sec" hidden><div class="sec">Bedrijf</div><div class="fields">' +
      '<div><label for="c-kvk">KVK-nummer</label><input id="c-kvk" type="text" inputmode="numeric" maxlength="14" autocomplete="off"></div>' +
      '<div><label for="c-coname">Bedrijfsnaam</label><input id="c-coname" type="text" autocomplete="off"></div>' +
    '</div></div>' +
    '<div class="sec">Mobiliteit en talen</div><div class="fields">' +
      '<div><span class="lbl">Rijbewijs</span><div class="choices">' +
        '<label><input type="radio" name="license" value="ja"> Ja</label>' +
        '<label><input type="radio" name="license" value="nee"> Nee</label></div></div>' +
      `<div><span class="lbl">Vervoer</span><div class="choices">${TRANSPORT.map((t) => `<label><input type="checkbox" name="transport" value="${t}"> ${t}</label>`).join('')}</div></div>` +
      langPick.html() +
      '<div class="wide"><span class="dlbl">Documenten</span>' +
        `<div class="docset"><label for="c-docset">Soort kandidaat</label><select id="c-docset"><option value="">Kies…</option>${
          Object.keys(DOC_SETS).map((k) => `<option value="${k}">${esc(DOC_SETS[k].label)}</option>`).join('')}</select></div>` +
        '<div class="docs" id="doc-rows"></div>' +
        '<div class="dochint"><span class="req">*</span> Vink een document aan zodra het is ontvangen. Bij een document met een datum is die verplicht.</div></div>' +
    '</div>' +

    '<div class="footer"><button class="btn primary" type="submit" id="c-save">Opslaan</button>' +
      '<button class="btn" type="button" id="c-cancel">Annuleer</button><span class="msg" id="c-msg" role="status"></span></div>' +
  '</form></div>';
}

function mountForm() {
  overlays.insertAdjacentHTML('beforeend', formHtml());
  $('c-close').addEventListener('click', closeForm);
  $('c-cancel').addEventListener('click', closeForm);
  $('cform').addEventListener('submit', saveCandidate);
  $('cform').addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'c-docset') { captureDocs(); docSetTouched = true; renderDocRows(); return; }
    if (t.id === 'c-employment') { suggestDocSet(); return; }
    const c = t.closest && t.closest('input[data-doc]');
    if (c) {
      const dt = c.closest('.docrow').querySelector('input[type=date]');
      if (dt) { dt.disabled = !c.checked; dt.required = c.checked; if (!c.checked) { dt.value = ''; dt.classList.remove('bad'); } }
    }
  });
  $('cform').addEventListener('input', (e) => { if (e.target.type === 'date') e.target.classList.remove('bad'); });
  langPick.wire();
}

let docVals = {}; // naam van het document -> datum ("" als nog leeg); aanwezig = ontvangen
let docSetTouched = false; // true zodra iemand de soort zelf kiest; dan stellen we niets meer voor
let editId = null; // id van de kandidaat die wordt bewerkt (null = nieuwe kandidaat)

function captureDocs() {
  for (const r of document.querySelectorAll('#doc-rows .docrow')) {
    const name = r.dataset.name;
    const chk = r.querySelector('input[type=checkbox]');
    const dt = r.querySelector('input[type=date]');
    if (chk.checked) docVals[name] = dt ? dt.value : ''; else delete docVals[name];
  }
}
function renderDocRows() {
  $('co-sec').hidden = !ZZP_SETS[$('c-docset').value]; // bedrijfsvelden alleen bij een ZZP'er
  const box = $('doc-rows');
  const items = docItems($('c-docset').value);
  if (!items.length) { box.innerHTML = '<div class="dochint">Kies eerst de soort kandidaat. Dan zie je welke documenten nodig zijn.</div>'; return; }
  box.innerHTML = items.map((it, i) => {
    const on = has(docVals, it.name);
    return `<div class="docrow" data-name="${esc(it.name)}"><label class="chk2"><input type="checkbox" data-doc="${i}"${on ? ' checked' : ''}> ${esc(it.name)}</label>` +
      (it.exp
        ? `<label class="dl2">${shortLabel(it)} <span class="req" aria-hidden="true">*</span><input type="date" aria-label="${dateLabel(it)} ${esc(it.name)} (verplicht)"${on ? ` required value="${esc(docVals[it.name] || '')}"` : ' disabled'}></label>`
        : '') +
      '</div>';
  }).join('');
}
function suggestDocSet() {
  if (docSetTouched) return;
  const emp = $('c-employment').value;
  const key = emp === 'ZZP' ? 'nl-zzp' : emp ? 'employee' : '';
  if (key && $('c-docset').value !== key) { captureDocs(); $('c-docset').value = key; renderDocRows(); }
}
function resetForm() {
  $('cform').reset();
  docVals = {};
  docSetTouched = false;
  renderDocRows();
  $('c-country').value = 'Nederland';
  langPick.set([]);
  $('c-msg').textContent = '';
}
function fillForm(d) {
  const set = (id, v) => { $(id).value = v == null ? '' : v; };
  set('c-first', d.first); set('c-last', d.last); set('c-mobile', fmtPhone(d.mobile || d.phone)); set('c-mail', d.email);
  set('c-birth', d.birth); set('c-title2', d.title); set('c-years', d.years);
  set('c-employment', d.employment); set('c-rate', rateNum(d.rate)); set('c-notice', d.notice); set('c-avail', d.available);
  set('c-street', d.street); set('c-zip', d.zip); set('c-city', d.city); set('c-prov', d.province); set('c-country', d.country);
  for (const i of document.querySelectorAll('input[name="license"]')) i.checked = i.value === d.license;
  for (const i of document.querySelectorAll('input[name="transport"]')) i.checked = !!(d.transport && d.transport.includes(i.value));
  langPick.set(d.langs || []);
  docVals = {};
  for (const x of Array.isArray(d.documents) ? d.documents : []) if (x && x.type) docVals[x.type] = x.expires || '';
  const co = d.company || {};
  set('c-kvk', co.kvk); set('c-coname', co.name);
  if (d.docSet) { $('c-docset').value = d.docSet; docSetTouched = true; }
  else { const em = d.employment; $('c-docset').value = em === 'ZZP' ? 'nl-zzp' : em ? 'employee' : ''; docSetTouched = false; }
  renderDocRows();
}
function openForm(d) {
  const o = $('overlay');
  fade(() => {
    resetForm();
    editId = d && d.id ? d.id : null;
    $('c-title').textContent = editId ? 'Kandidaat bewerken' : 'Kandidaat toevoegen';
    $('c-save').textContent = editId ? 'Wijzigingen opslaan' : 'Opslaan';
    if (editId) fillForm(d);
    o.hidden = false;
    o.scrollTop = 0;
    $('c-first').focus();
  });
}
function closeForm() { const o = $('overlay'); if (o && !o.hidden) fade(() => { o.hidden = true; }); }

const val = (id) => $(id).value.trim();
async function saveCandidate(e) {
  e.preventDefault();
  const msg = $('c-msg');
  const btn = $('c-save');
  const last = val('c-last');
  if (!last) { msg.className = 'msg bad'; msg.textContent = 'Vul een achternaam in.'; $('c-last').focus(); return; }
  captureDocs();
  const expNames = {};
  for (const k of Object.keys(DOC_SETS)) for (const it of DOC_SETS[k].items) if (it.exp) expNames[it.name] = 1;
  const missing = [];
  let firstBad = null;
  for (const dt of document.querySelectorAll('#doc-rows input[type=date]')) dt.classList.remove('bad');
  for (const n of Object.keys(docVals)) {
    if (!expNames[n] || docVals[n]) continue;
    missing.push(n);
    const r = [...document.querySelectorAll('#doc-rows .docrow')].find((x) => x.dataset.name === n);
    const dt = r && r.querySelector('input[type=date]');
    if (dt) { dt.classList.add('bad'); if (!firstBad) firstBad = dt; }
  }
  if (missing.length) {
    msg.className = 'msg bad';
    msg.textContent = `Vul de datum in bij: ${missing.map((n) => { const it = docItem(n); return it && it.made ? `${n} (vervaardigingsdatum)` : n; }).join(', ')}.${firstBad ? '' : ' Deze staan bij een andere soort kandidaat.'}`;
    if (firstBad) firstBad.focus();
    return;
  }
  // Bestanden van bestaande documenten blijven behouden.
  const oldCand = editId ? curCand(editId) || {} : {};
  const oldDocs = Array.isArray(oldCand.documents) ? oldCand.documents : [];
  const oldMap = {};
  for (const x of oldDocs) if (x && x.type) oldMap[x.type] = x;
  const docList = Object.keys(docVals).map((n) => {
    const o = { ...(oldMap[n] || {}), type: n };
    if (docVals[n]) o.expires = docVals[n]; else delete o.expires;
    return o;
  });
  // Haal je een document weg, dan gaan de bestanden niet verloren: ze komen bij 'Overige bestanden'.
  const inboxNew = Array.isArray(oldCand.inbox) ? oldCand.inbox.slice() : [];
  for (const x of oldDocs) {
    if (x && !has(docVals, x.type) && Array.isArray(x.files)) for (const f of x.files) inboxNew.push({ ...f, note: `Losgekoppeld van ${x.type}` });
  }
  const lic = document.querySelector('input[name="license"]:checked');
  const tr = [...document.querySelectorAll('input[name="transport"]:checked')].map((i) => i.value);
  const yrs = val('c-years');
  const rec = {
    first: val('c-first'), last,
    mobile: fmtPhone(val('c-mobile')), email: val('c-mail'), birth: val('c-birth'),
    title: val('c-title2'), years: yrs === '' ? null : Number(yrs),
    employment: val('c-employment'), rate: val('c-rate') === '' ? '' : Number(val('c-rate')),
    notice: val('c-notice') !== '' ? Number(val('c-notice')) : null,
    available: val('c-avail'),
    street: val('c-street'), zip: val('c-zip'), city: val('c-city'), province: val('c-prov'), country: val('c-country'),
    license: lic ? lic.value : '', transport: tr, langs: langPick.get(),
    documents: docList, docSet: $('c-docset').value,
  };
  if (ZZP_SETS[$('c-docset').value]) {
    const kv = val('c-kvk').replace(/\s/g, '');
    if (kv && !/^\d{8}$/.test(kv)) { msg.className = 'msg bad'; msg.textContent = 'Een KVK-nummer heeft 8 cijfers.'; $('c-kvk').focus(); return; }
    rec.company = { kvk: kv, name: val('c-coname') };
  }
  btn.disabled = true;
  msg.className = 'msg';
  msg.textContent = 'Bezig met opslaan…';
  try {
    if (editId) {
      rec.inbox = inboxNew;
      if (!docStatus(rec).complete) rec.docsOk = false; // niet meer compleet: het vinkje 'alle documenten ontvangen' vervalt
      put(await cands.update(editId, rec));
    } else {
      put(await cands.add(rec));
    }
    closeForm();
    refresh();
  } catch (err) {
    msg.className = 'msg bad';
    msg.textContent = err.message || 'Opslaan niet gelukt. Probeer het opnieuw.';
  } finally {
    btn.disabled = false;
  }
}

/* ---- lijst ---- */
function renderShell() {
  main.innerHTML = '<div class="titlebar"><h1>Kandidaten</h1><div class="tools">' +
    '<button type="button" class="plus" id="c-add" aria-label="Kandidaat toevoegen" title="Kandidaat toevoegen">+</button></div></div>' +
    '<p class="lead"><span class="count" id="c-count"></span></p>' +
    '<div class="toolbar"><input type="search" id="f-q" class="searchbox" placeholder="Zoek op naam, functie, plaats of taal…" aria-label="Zoeken" autocomplete="off">' +
      '<div class="filters">' +
        `<select id="f-emp" aria-label="Dienstverband">${opts(EMPLOYMENT, 'Alle dienstverbanden')}</select>` +
        '<select id="f-prog" aria-label="Voortgang"><option value="">Alle voortgang</option><option value="0">Nog niets klaar</option><option value="1">1 van 3 klaar</option><option value="2">2 van 3 klaar</option><option value="3">Alles klaar</option></select>' +
        '<select id="f-lic" aria-label="Rijbewijs"><option value="">Rijbewijs: alle</option><option value="ja">Rijbewijs: ja</option><option value="nee">Rijbewijs: nee</option></select>' +
        '<select id="f-lang" aria-label="Taal"></select>' +
        '<select id="f-prov" aria-label="Provincie"></select>' +
        '<button type="button" class="btn small" id="f-clear" disabled>Verwijder filters</button>' +
      '</div></div>' +
    '<div id="c-list"></div>';
  $('c-list').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act=open]');
    if (b) openDetail(b.dataset.id);
  });
  wireFilters();
  $('c-add').addEventListener('click', () => openForm(null));
}
function renderList() {
  const el = $('c-list');
  const cnt = $('c-count');
  if (!el) return;
  if (loadError) { el.innerHTML = `<div class="notice">De kandidaten kunnen nu niet worden geladen. ${esc(loadError)}</div>`; return; }
  if (docs === null) { el.innerHTML = '<div class="empty">Kandidaten laden…</div>'; return; }
  refreshFilterOptions();
  const shown = docs.filter(matches);
  const active = activeFilters();
  cnt.textContent = active ? `${shown.length} van ${docs.length} kandidaten` : `${docs.length}${docs.length === 1 ? ' kandidaat' : ' kandidaten'}`;
  $('f-clear').disabled = !active;
  if (!docs.length) { el.innerHTML = '<div class="empty">Nog geen kandidaten. Voeg de eerste toe met de + rechtsboven.</div>'; return; }
  if (!shown.length) { el.innerHTML = '<div class="empty">Geen kandidaten gevonden. Pas de zoekopdracht of de filters aan.</div>'; return; }
  el.innerHTML = `<div class="kgrid">${shown.map(cardHtml).join('')}</div>`;
}
const activeFilters = () => !!(filters.q.trim() || filters.emp || filters.prog !== '' || filters.lic || filters.lang || filters.prov);
function matches(d) {
  const terms = filters.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const hay = [d.first, d.last, d.mobile || d.phone, d.email, d.title, d.street, d.zip, d.city, d.province, d.country, d.employment, (d.langs || []).join(' ')].join(' ').toLowerCase();
    if (!terms.every((t) => hay.includes(t))) return false;
  }
  if (filters.emp && d.employment !== filters.emp) return false;
  if (filters.prog !== '' && String(progressOf(d).n) !== filters.prog) return false;
  if (filters.lic && d.license !== filters.lic) return false;
  if (filters.lang && !(d.langs && d.langs.includes(filters.lang))) return false;
  if (filters.prov && d.province !== filters.prov) return false;
  return true;
}
function fillSel(id, first, vals, cur) {
  const el = $(id);
  if (!el) return;
  vals = vals.slice();
  if (cur && !vals.includes(cur)) vals.push(cur);
  const sig = `${first}|${vals.join('|')}`;
  if (el.dataset.sig !== sig) {
    el.innerHTML = `<option value="">${esc(first)}</option>${vals.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}`;
    el.dataset.sig = sig;
  }
  el.value = cur || '';
  el.classList.toggle('on', !!cur);
}
function refreshFilterOptions() {
  const ls = {};
  const ps = {};
  for (const d of docs || []) { for (const l of d.langs || []) ls[l] = 1; if (d.province) ps[d.province] = 1; }
  fillSel('f-lang', 'Alle talen', Object.keys(ls).sort(), filters.lang);
  fillSel('f-prov', 'Alle provincies', Object.keys(ps).sort(), filters.prov);
}
function syncFilterControls() {
  $('f-q').value = filters.q;
  for (const k of ['emp', 'prog', 'lic']) { const el = $(`f-${k}`); el.value = filters[k]; el.classList.toggle('on', !!filters[k]); }
}
function wireFilters() {
  syncFilterControls();
  $('f-q').addEventListener('input', function onInput() { filters.q = this.value; renderList(); });
  for (const k of ['emp', 'prog', 'lic', 'lang', 'prov']) {
    $(`f-${k}`).addEventListener('change', function onChange() { filters[k] = this.value; this.classList.toggle('on', !!this.value); renderList(); });
  }
  $('f-clear').addEventListener('click', () => {
    filters = { q: '', emp: '', prog: '', lic: '', lang: '', prov: '' };
    syncFilterControls();
    renderList();
  });
}

// Zijn alle documenten van de gekozen soort ontvangen? Bij documenten met een datum telt het pas als die is ingevuld.
function docStatus(d) {
  const set = DOC_SETS[d.docSet];
  if (!set) return { complete: false, got: 0, total: 0, hint: 'Soort kandidaat niet gekozen' };
  const map = {};
  for (const x of Array.isArray(d.documents) ? d.documents : []) if (x && x.type) map[x.type] = x;
  const got = set.items.filter((it) => { const x = map[it.name]; return x && (!it.exp || x.expires); }).length;
  const total = set.items.length;
  const complete = got === total;
  return { complete, got, total, hint: complete ? '' : `${got} van ${total} ontvangen` };
}
function completeness(d) {
  const checks = [d.first, d.last, d.mobile || d.phone, d.email, d.birth, d.title,
    d.years != null && d.years !== '', d.employment, d.rate, d.notice != null && d.notice !== '', d.available,
    d.street, d.zip, d.city, d.province, d.country, d.license,
    d.transport && d.transport.length, d.langs && d.langs.length];
  return Math.round(checks.filter(Boolean).length / checks.length * 100);
}
function progressOf(d) {
  // Drie stappen, elk klaar of niet klaar, geen tussenstanden. Alleen als alle drie klaar zijn is de balk vol (groen).
  const prof = completeness(d);
  const ds = docStatus(d);
  const steps = { profile: prof === 100, docs: !!d.docsOk && ds.complete, flex: !!d.caflexOk }; // het documentenvinkje telt alleen als alles echt is ontvangen
  const n = (steps.profile ? 1 : 0) + (steps.docs ? 1 : 0) + (steps.flex ? 1 : 0);
  return { pct: Math.round(n * 100 / 3), n, prof, ...steps, docsReady: ds.complete, docsHint: ds.hint };
}
function barHtml(pg) {
  const t = `${pg.n} van 3 stappen klaar · profiel ${pg.profile ? 'compleet' : `${pg.prof}% ingevuld`}` +
    ` · documenten ${pg.docs ? 'ontvangen' : 'nog niet ontvangen'}` +
    ` · CA Flex ${pg.flex ? 'aangemeld' : 'nog niet aangemeld'}`;
  return `<div class="pbar" role="img" aria-label="${esc(t)}" title="${esc(t)}"><div class="lay n${pg.n}"><i></i><i></i><i></i></div></div>`;
}
// Documenten die aandacht vragen: een document dat over datum is, of een KVK-uittreksel dat ouder is dan 3 maanden.
function docAlerts(d) {
  const out = [];
  for (const x of Array.isArray(d.documents) ? d.documents : []) {
    if (!x || !x.type || !x.expires) continue;
    const it = docItem(x.type);
    if (it && it.made) { const a = kvkAge(x.expires); if (a.cls === 'oranje' || a.cls === 'bad') out.push(`${x.type} ouder dan 3 maanden`); }
    else if (docState(x.expires).cls === 'bad') out.push(`${x.type} verlopen`);
  }
  return out;
}
function cardHtml(d) {
  const name = [d.first, d.last].filter(Boolean).join(' ') || 'Naamloos';
  const initials = ((d.first || '').charAt(0) + (d.last || '').charAt(0)).toUpperCase() || '?';
  const age = ageOf(d.birth);
  const loc = d.city || d.province || '';
  const pg = progressOf(d);
  const f = (k, v) => `<div><div class="k">${k}</div><div class="v${v ? '' : ' dash'}">${v ? esc(v) : '–'}</div></div>`;
  const al = docAlerts(d);
  return `<article class="kcard${al.length ? ' alert' : ''}" data-id="${esc(d.id)}"${al.length ? ` title="${esc(al.join(' · '))}"` : ''}>` +
    (al.length ? `<span class="ribbon" aria-hidden="true">Documenten</span><span class="sr">Let op: ${esc(al.join(', '))}</span>` : '') +
    `<div class="khead"><div class="avatar sm" aria-hidden="true">${esc(initials)}</div>` +
      `<div class="kw"><button type="button" class="open" data-act="open" data-id="${esc(d.id)}"><span class="nm">${esc(name)}</span></button>` +
      `<div class="ktitle">${esc(d.title || 'Geen functietitel')}</div></div></div>` +
    `<div class="krow">${d.employment ? `<span class="pill">${esc(d.employment)}</span>` : ''}${barHtml(pg)}</div>` +
    `<div class="kfacts">${f('Leeftijd', age != null ? `${age} jaar` : '')}${f('Tarief', fmtRate(d.rate, true))}${f('Locatie', loc)}</div>` +
  '</article>';
}

/* ---- kandidaat bekijken ---- */
// Hoe oud is een KVK-uittreksel? Tot en met 3 maanden groen, langer dan 3 tot en met 6 maanden oranje, langer dan 6 maanden rood.
function addMonths(d, n) {
  const y = d.getFullYear();
  const mo = d.getMonth() + n;
  const last = new Date(y, mo + 1, 0).getDate();
  return new Date(y, mo, Math.min(d.getDate(), last));
}
function kvkAge(date) {
  const p = date.split('-');
  const c = new Date(+p[0], +p[1] - 1, +p[2]);
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  if (c > t) return { cls: 'warn', txt: 'Datum ligt in de toekomst' };
  let m = (t.getFullYear() - c.getFullYear()) * 12 + (t.getMonth() - c.getMonth());
  while (m > 0 && addMonths(c, m) > t) m--;
  while (addMonths(c, m + 1) <= t) m++;
  const extra = Math.round((t - addMonths(c, m)) / 86400000);
  const rounded = m + (extra > 0 ? 1 : 0); // 3 maanden en 1 dag telt als "meer dan 3 maanden"
  const cls = rounded <= 3 ? 'ok' : rounded <= 6 ? 'oranje' : 'bad';
  let txt;
  if (m === 0) txt = extra === 0 ? 'Vandaag gemaakt' : `${extra}${extra === 1 ? ' dag oud' : ' dagen oud'}`;
  else txt = `${m}${m === 1 ? ' maand' : ' maanden'}${extra > 0 ? ` en ${extra}${extra === 1 ? ' dag' : ' dagen'}` : ''} oud`;
  return { cls, txt };
}
function docState(exp) {
  if (!exp) return { cls: '', txt: '' };
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  const p = exp.split('-');
  const d = new Date(+p[0], +p[1] - 1, +p[2]);
  const days = Math.round((d - t) / 86400000);
  if (days < 0) return { cls: 'bad', txt: 'Verlopen' };
  if (days <= 30) return { cls: 'warn', txt: `Nog ${days}${days === 1 ? ' dag' : ' dagen'}` };
  return { cls: 'ok', txt: 'Geldig' };
}
// Bedrijfsgegevens van een ZZP'er (zelf ingevuld via het potlood).
function companyCard(d) {
  if (!isZzp(d)) return '';
  const c = d.company || {};
  const owner = [d.first, d.last].filter(Boolean).join(' '); // de eigenaar is de kandidaat zelf
  return `<section class="pcard" id="co-card"><h2>Bedrijfsgegevens</h2>${row('KVK-nummer', esc(c.kvk))}${row('Bedrijfsnaam', esc(c.name))}${row('Eigenaar', esc(owner))}</section>`;
}

/* ---- documentenkaart: foto of pdf neerzetten, opslaan en aan het juiste document koppelen ---- */
let dropJobs = [];
const dropQueue = [];
let dropBusy = false;
// Het bestandstype volgt uit het type van het bestand, en anders uit de extensie. Zo werken ook jpg's zonder type, .JPEG, .PNG en pdf's zonder type.
function mimeOf(f) {
  const t = String(f.type || '').toLowerCase();
  const n = String(f.name || '').toLowerCase();
  const ext = (n.match(/\.([a-z0-9]+)$/) || [])[1] || '';
  if (t === 'application/pdf' || ext === 'pdf') return 'application/pdf';
  if (/^image\/(jpeg|jpg|pjpeg)$/.test(t) || ['jpg', 'jpeg', 'jfif', 'jpe'].includes(ext)) return 'image/jpeg';
  if (t === 'image/png' || ext === 'png') return 'image/png';
  if (t === 'image/webp' || ext === 'webp') return 'image/webp';
  if (t === 'image/gif' || ext === 'gif') return 'image/gif';
  return '';
}
const fileUrl = (id, download) => `/api/files?id=${encodeURIComponent(id)}${download ? '&download=1' : ''}`;
function fileChip(f, type) {
  const pv = ` data-pv="1" data-pvt="${type !== null ? esc(type) : ''}" data-pvid="${esc(f.id)}"`;
  const mainBtn = f.kind === 'pdf'
    ? `<button type="button" class="fb fpdf"${pv} title="Voorbeeld: ${esc(f.name || 'pdf')}">PDF</button>`
    : `<button type="button" class="fb"${pv} title="Voorbeeld: ${esc(f.name || 'foto')}"><img src="${esc(fileUrl(f.id))}" alt="Foto van document" loading="lazy"></button>`;
  const del = `<button type="button" class="x" ${type !== null ? `data-fdel="${esc(type)}" data-fid="${esc(f.id)}"` : `data-fdel-in="${esc(f.id)}"`} aria-label="Verwijder bestand">×</button>`;
  return `<span class="fchip">${mainBtn}${del}</span>`;
}
function dropHtml(d) {
  if (!DOC_SETS[d.docSet]) return '<div class="ddrop off">Kies eerst de soort kandidaat via het potlood.</div>';
  return '<div class="ddrop" id="dd-drop" tabindex="0" role="button" aria-label="Documenten toevoegen"><input type="file" id="dd-file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,.jpg,.jpeg,.jfif,.png,.webp,.gif,.pdf" multiple hidden>' +
    '<strong>Sleep foto’s, screenshots of pdf’s hierheen</strong>, klik om te kiezen of plak met Ctrl+V (maximaal 4 MB per bestand)</div>';
}
function jobsHtml() {
  if (!dropJobs.length) return '';
  return `<div class="djobs" role="status">${dropJobs.slice(-8).map((j) => `<div class="djob ${j.state}"><span class="jn">${esc(j.name)}</span><span class="jt">${esc(j.text)}</span></div>`).join('')}</div>`;
}
// Overige bestanden: hier kies je zelf bij welk document een bestand hoort (en de datum), en klik je op Koppel.
function inboxHtml(d) {
  const inbox = Array.isArray(d.inbox) ? d.inbox : [];
  if (!inbox.length) return '';
  const set = DOC_SETS[d.docSet];
  return `<div class="dtitle">Overige bestanden</div><div class="dgrid">${inbox.map((f, i) => {
    const options = set ? set.items.map((it) => `<option value="${esc(it.name)}"${f.guess === it.name ? ' selected' : ''}>${esc(it.name)}</option>`).join('') : '';
    return `<div class="dtile inb"${f.note ? ` title="${esc(f.note)}"` : ''}>${fileChip(f, null)}` +
      (set
        ? `<select id="in-t-${i}" aria-label="Koppel aan document"><option value="">Koppel aan…</option>${options}</select><input type="date" id="in-d-${i}" aria-label="Datum">` +
          `<button type="button" class="btn small" data-link="${i}">Koppel</button>`
        : `<span class="fnote">${esc(f.name || '')}</span>`) +
      '</div>';
  }).join('')}</div>`;
}
function docsCard(d) {
  const list = Array.isArray(d.documents) ? d.documents : [];
  const map = {};
  for (const x of list) if (x && x.type) map[x.type] = x;
  const set = DOC_SETS[d.docSet];
  const tile = (name, inner, title) => `<div class="dtile"${title ? ` title="${esc(title)}"` : ''}><span class="dname">${esc(name)}</span>${inner}</div>`;
  function recv(x, exp) {
    const it = docItem(x.type);
    const made = !!(it && it.made);
    const files = Array.isArray(x.files) ? x.files : [];
    const parts = [];
    if (!exp) parts.push('<span class="dstat ok">Ontvangen</span>');
    else if (x.expires) {
      if (made) { const a = kvkAge(x.expires); parts.push(`<span class="ddate" title="Vervaardigd op ${esc(fmtDay(x.expires))}">${esc(fmtShort(x.expires))}</span><span class="dstat ${a.cls}">${esc(a.txt)}</span>`); }
      else { const st = docState(x.expires); parts.push(`<span class="ddate">${esc(fmtShort(x.expires))}</span>${st.txt ? `<span class="dstat ${st.cls}">${esc(st.txt)}</span>` : ''}`); }
    } else parts.push(`<span class="dstat bad">${made ? 'Vervaardigingsdatum' : 'Vervaldatum'} ontbreekt</span>`);
    if (x.auto && (x.auto.zeker !== 'hoog' || (exp && !x.expires))) parts.push('<span class="dstat warn">Controleer</span>');
    if (files.length) parts.push(`<span class="dfiles">${files.map((f) => fileChip(f, x.type)).join('')}</span>`);
    return parts.join('');
  }
  const auto = (x) => (x.auto ? `Automatisch gekoppeld${x.auto.opmerking ? `: ${x.auto.opmerking}` : ''}` : '');
  let head = '';
  let body = '';
  if (set) {
    let n = 0;
    const names = {};
    body = `<div class="dgrid">${set.items.map((it) => {
      names[it.name] = 1;
      const x = map[it.name];
      if (!x) return tile(it.name, '<span class="dstat bad">Ontbreekt</span>');
      if (!it.exp || x.expires) n++;
      return tile(it.name, recv(x, it.exp), auto(x));
    }).join('')}</div>`;
    head = `<div class="dhead"><b>${esc(set.label)}</b><span class="dpill">${n} van ${set.items.length} ontvangen</span></div>`;
    const extra = list.filter((x) => x && !names[x.type]);
    if (extra.length) body += `<div class="dtitle">Overige documenten</div><div class="dgrid">${extra.map((x) => tile(x.type, recv(x, !!x.expires), auto(x))).join('')}</div>`;
  } else {
    if (list.length) body = `<div class="dgrid">${list.map((x) => tile(x.type, recv(x, !!x.expires), auto(x))).join('')}</div>`;
    head = '<div class="dnote">Soort kandidaat nog niet gekozen. Kies hem via het potlood.</div>';
  }
  return `<section class="pcard full" id="docs-card"><h2>Documenten</h2>${head}${dropHtml(d)}${jobsHtml()}${body}${inboxHtml(d)}</section>`;
}

const cloneDocs = (c) => (Array.isArray(c.documents) ? c.documents : []).map((x) => ({ ...x, files: (Array.isArray(x.files) ? x.files : []).slice() }));

// Een bestand met 'vies check' in de naam (de EU-controle van een BTW-nummer) telt direct als het BTW-document.
const viesName = (name) => /vies[\s_.-]*check/i.test(name || '');
const btwItem = (set) => set.items.find((x) => /^BTW/i.test(x.name)) || null;
// Verraadt de bestandsnaam het document (bijvoorbeeld 'Bankpas Jansen.pdf')? Dan stellen we dat document voor.
const NAME_RULES = [
  [/bank\s*pas|betaalpas|debetkaart|debitcard/i, ['Kopie bankpas', 'Bankpas']],
  [/kvk|handelsregister/i, ['KVK-uittreksel']],
  [/\bavb\b|aansprakelijk/i, ['AVB']],
  [/\bvca\b/i, ['VCA']],
  [/ondernemers?\s*(check|scan)|ondernemerscheck/i, ['Ondernemerscheck']],
  [/\bbtw\b/i, ['BTW']],
  [/paspoort|identiteit|\bid\b|id[-_ ]?(kaart|vz|az)/i, ['Kopie ID (VZ + AZ)', 'ID']],
  [/\bcv\b|curriculum/i, ['CV']],
  [/\bnaw\b/i, ['NAW-gegevens']],
  [/posted/i, ['Inschrijving posted workers']],
];
function guessByName(name, set) {
  const n = String(name || '');
  for (const [re, want] of NAME_RULES) {
    if (!re.test(n)) continue;
    const item = want[0] === 'BTW' ? btwItem(set) : set.items.find((x) => want.includes(x.name));
    if (item) return item;
  }
  return null;
}

// Uploaden naar de server; het bestand gaat als ruwe body mee (geen base64, dat past niet binnen de limiet van Vercel).
async function uploadFile(candId, f, mime) {
  const q = new URLSearchParams({ owner: 'candidates', id: candId, name: f.name || '' });
  const res = await fetch(`/api/files?${q}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': mime }, body: f });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Uploaden niet gelukt (${res.status}).`);
  return { id: data.file.id, name: data.file.name, kind: data.file.kind, at: data.file.at };
}
async function deleteFile(fid) {
  await api('/api/files', { id: fid }, 'DELETE').catch(() => {});
}

// Bestaat het document nog niet, dan komt het erbij; anders komt het bestand bij de bestaande bestanden.
async function attachToDoc(id, type, ref, expires, auto) {
  const c = curCand(id);
  if (!c) throw new Error('Deze kandidaat bestaat niet meer.');
  const list = cloneDocs(c);
  let e = list.find((x) => x.type === type);
  if (!e) { e = { type, files: [] }; list.push(e); }
  if (expires && (!e.expires || expires > e.expires)) e.expires = expires;
  if (auto && !e.auto && !e.files.length) e.auto = auto;
  e.files.push(ref);
  await save(id, { documents: list });
}
async function toInbox(id, ref, note, guess) {
  const c = curCand(id);
  if (!c) throw new Error('Deze kandidaat bestaat niet meer.');
  const item = { ...ref, note };
  if (guess) item.guess = guess;
  await save(id, { inbox: (Array.isArray(c.inbox) ? c.inbox : []).concat([item]) });
}
async function processDoc(it) {
  const { job } = it;
  const c = curCand(it.id);
  const set = c && DOC_SETS[c.docSet];
  if (!set) { job.state = 'fout'; job.text = 'Kies eerst de soort kandidaat.'; return; }
  job.state = 'bezig';
  job.text = 'Uploaden…';
  rerender(it.id);
  const ref = await uploadFile(it.id, it.f, it.mime);
  const btw = viesName(it.f.name) ? btwItem(set) : null;
  if (btw) {
    await attachToDoc(it.id, btw.name, ref, '', { zeker: 'hoog', opmerking: 'Bestandsnaam bevat vies check' });
    job.state = 'ok';
    job.text = `Gekoppeld aan ${btw.name} (VIES-controle, op de bestandsnaam)`;
    return;
  }
  const g = guessByName(it.f.name, set);
  if (g && !g.exp) {
    await attachToDoc(it.id, g.name, ref, '', { zeker: 'laag', opmerking: 'Op de bestandsnaam gekoppeld' });
    job.state = 'warn';
    job.text = `Op de bestandsnaam gekoppeld aan ${g.name}. Controleer dit even.`;
    return;
  }
  await toInbox(it.id, ref, 'Nog niet gekoppeld', g ? g.name : '');
  job.state = 'warn';
  job.text = g
    ? `Opgeslagen. Kies bij Overige bestanden de ${dateLabel(g).toLowerCase()} en klik op Koppel (voorgesteld: ${g.name}).`
    : 'Opgeslagen. Kies bij Overige bestanden welk document het is (en de datum) en klik op Koppel.';
}
async function runDropQueue() {
  if (dropBusy) return;
  dropBusy = true;
  while (dropQueue.length) {
    const it = dropQueue.shift();
    try { await processDoc(it); } catch (e) { it.job.state = 'fout'; it.job.text = e.message || 'Mislukt.'; }
    rerender(it.id);
  }
  dropBusy = false;
}
function handleDropFiles(list) {
  const d = curCand(detailId);
  if (!d || !list) return;
  for (const f of list) {
    const mime = mimeOf(f);
    const name = f.name || 'bestand';
    if (!mime) { dropJobs.push({ name, state: 'fout', text: 'Alleen jpg, png, webp, gif en pdf zijn toegestaan.' }); continue; }
    if (f.size > MAX_FILE) { dropJobs.push({ name, state: 'fout', text: 'Dit bestand is te groot. Het maximum is 4 MB. Verklein de foto of pdf en probeer het opnieuw.' }); continue; }
    const job = { name, state: 'wacht', text: 'Wacht…' };
    dropJobs.push(job);
    dropQueue.push({ f, mime, job, id: d.id });
  }
  renderDetail();
  runDropQueue();
}
async function removeFile(id, type, fid) {
  const c = curCand(id);
  if (!c) return;
  let list = cloneDocs(c);
  const e = list.find((x) => x.type === type);
  if (!e) return;
  e.files = e.files.filter((f) => f.id !== fid);
  if (!e.files.length && e.auto) list = list.filter((x) => x !== e); // het document bestond alleen door deze upload
  await save(id, { documents: list });
  await deleteFile(fid);
}
async function removeInbox(id, fid) {
  const c = curCand(id);
  if (!c) return;
  await save(id, { inbox: (Array.isArray(c.inbox) ? c.inbox : []).filter((f) => f.id !== fid) });
  await deleteFile(fid);
}
async function linkInbox(id, i) {
  const c = curCand(id);
  const set = c && DOC_SETS[c.docSet];
  if (!set) return;
  const f = (c.inbox || [])[i];
  if (!f) return;
  const type = $(`in-t-${i}`).value;
  const date = $(`in-d-${i}`).value;
  const item = set.items.find((x) => x.name === type);
  if (!item) { $(`in-t-${i}`).focus(); return; }
  if (item.exp && !date) { $(`in-d-${i}`).classList.add('bad'); $(`in-d-${i}`).focus(); return; }
  const ref = { id: f.id, name: f.name || '', kind: f.kind, at: f.at || Date.now() };
  const list = cloneDocs(c);
  let e = list.find((x) => x.type === type);
  if (!e) { e = { type, files: [] }; list.push(e); }
  e.files.push(ref);
  if (item.exp && date) e.expires = date;
  await save(id, { documents: list, inbox: c.inbox.filter((_, k) => k !== i) });
}
function wireDocDrop() {
  const drop = $('dd-drop');
  const file = $('dd-file');
  if (drop) {
    drop.addEventListener('click', (e) => { if (e.target !== file) file.click(); });
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    file.addEventListener('change', () => { handleDropFiles([...file.files]); file.value = ''; });
    for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handleDropFiles(e.dataTransfer && [...e.dataTransfer.files]); });
  }
  const card = $('docs-card');
  if (!card) return;
  card.addEventListener('change', (e) => { if (e.target.type === 'date') e.target.classList.remove('bad'); });
  card.addEventListener('click', async (e) => {
    const pv = e.target.closest('[data-pv]');
    if (pv) { openPreview(detailId, pv.dataset.pvt || null, pv.dataset.pvid); return; }
    const act = e.target.closest('[data-fdel],[data-fdel-in],[data-link]');
    if (!act) return;
    act.disabled = true;
    try {
      if (act.dataset.fdel) await removeFile(detailId, act.dataset.fdel, act.dataset.fid);
      else if (act.dataset.fdelIn) await removeInbox(detailId, act.dataset.fdelIn);
      else await linkInbox(detailId, +act.dataset.link);
    } catch (err) {
      dropJobs.push({ name: 'Documenten', state: 'fout', text: err.message || 'Mislukt.' });
      renderDetail();
    } finally {
      act.disabled = false; // bijv. nog geen datum gekozen: de knop blijft bruikbaar
    }
  });
}
// Een screenshot plakken (Ctrl+V) werkt ook: handig na Win+Shift+S of een schermafbeelding van een telefoon.
document.addEventListener('paste', (e) => {
  if (!detailId || !$('dd-drop') || !e.clipboardData || !e.clipboardData.files || !e.clipboardData.files.length) return;
  const ov = $('overlay');
  const t = e.target;
  if ((ov && !ov.hidden) || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) return;
  e.preventDefault();
  handleDropFiles([...e.clipboardData.files]);
});
// Een los neergezette foto opent niet in het venster.
for (const ev of ['dragover', 'drop']) document.addEventListener(ev, (e) => e.preventDefault());

/* ---- voorbeeld van een bestand (foto of pdf), en downloaden ---- */
let pvList = [];
let pvIdx = 0;
let pvToken = 0;
let pvPdf = null;
let pdfjs = null;
function pvEl() {
  let o = $('pv');
  if (o) return o;
  o = document.createElement('div');
  o.id = 'pv';
  o.className = 'pv';
  o.hidden = true;
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.setAttribute('aria-label', 'Voorbeeld van het bestand');
  o.innerHTML = '<div class="pvbar"><div class="pvtitle"><b id="pv-t"></b><span id="pv-n"></span></div>' +
    '<div class="pvact"><button type="button" class="pvbtn" id="pv-prev" aria-label="Vorig bestand">‹</button><span class="pvc" id="pv-c"></span><button type="button" class="pvbtn" id="pv-next" aria-label="Volgend bestand">›</button>' +
    '<a class="pvbtn pvdl" id="pv-dl" href="#" download>Download</a>' +
    '<button type="button" class="pvbtn" id="pv-x" aria-label="Sluiten">×</button></div></div>' +
    '<div class="pvmsg" id="pv-m" role="status"></div><div class="pvbody" id="pv-b"></div>';
  overlays.append(o);
  $('pv-x').addEventListener('click', closePreview);
  $('pv-prev').addEventListener('click', () => stepPreview(-1));
  $('pv-next').addEventListener('click', () => stepPreview(1));
  return o;
}
function openPreview(candId, type, fid) {
  const c = curCand(candId);
  if (!c) return;
  const files = type ? ((c.documents || []).find((x) => x.type === type) || {}).files || [] : c.inbox || [];
  pvList = files.map((f) => ({ id: f.id, kind: f.kind, name: f.name || '', label: type || 'Overig bestand' }));
  if (!pvList.length) return;
  pvIdx = Math.max(0, pvList.findIndex((f) => f.id === fid));
  showPv();
  $('pv-x').focus();
}
function closePreview() {
  const o = $('pv');
  if (!o || o.hidden) return;
  pvToken++;
  o.hidden = true;
  $('pv-b').innerHTML = '';
  $('pv-m').textContent = '';
  if (pvPdf) { pvPdf.destroy().catch(() => {}); pvPdf = null; }
}
function stepPreview(d) { if (pvList.length < 2) return; pvIdx = (pvIdx + d + pvList.length) % pvList.length; showPv(); }
// pdf.js staat lokaal in /vendor/pdfjs (de CSP staat geen scripts van andere sites toe).
async function loadPdfJs() {
  if (pdfjs) return pdfjs;
  const lib = await import('/vendor/pdfjs/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  pdfjs = lib;
  return lib;
}
async function showPv() {
  const f = pvList[pvIdx];
  const tok = ++pvToken;
  const o = pvEl();
  const body = $('pv-b');
  const msg = $('pv-m');
  o.hidden = false;
  $('pv-t').textContent = f.label;
  $('pv-n').textContent = f.name ? ` · ${f.name}` : '';
  $('pv-c').textContent = pvList.length > 1 ? `${pvIdx + 1} van ${pvList.length}` : '';
  $('pv-prev').hidden = $('pv-next').hidden = pvList.length < 2;
  $('pv-dl').href = fileUrl(f.id, true);
  msg.textContent = '';
  body.innerHTML = '';
  body.scrollTop = 0;
  if (pvPdf) { pvPdf.destroy().catch(() => {}); pvPdf = null; }
  if (f.kind !== 'pdf') {
    msg.textContent = 'Laden…';
    const img = new Image();
    img.alt = `Voorbeeld van ${f.label}`;
    img.onload = () => { if (tok === pvToken) msg.textContent = ''; };
    img.onerror = () => { if (tok === pvToken) msg.textContent = 'Dit bestand kan niet worden getoond. Probeer Download.'; };
    img.src = fileUrl(f.id);
    body.append(img);
    return;
  }
  msg.textContent = 'Pdf laden…';
  try {
    const r = await fetch(fileUrl(f.id), { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`http_${r.status}`);
    const buf = await r.arrayBuffer();
    if (tok !== pvToken) return;
    const lib = await loadPdfJs();
    if (tok !== pvToken) return;
    const pdf = await lib.getDocument({ data: buf, isEvalSupported: false }).promise;
    if (tok !== pvToken) { pdf.destroy(); return; }
    pvPdf = pdf;
    const n = Math.min(pdf.numPages, 15);
    const width = Math.max(240, Math.min(900, (body.clientWidth || 932) - 56));
    const dpr = window.devicePixelRatio || 1;
    for (let i = 1; i <= n; i++) {
      const page = await pdf.getPage(i);
      if (tok !== pvToken) return;
      const v0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: width / v0.width * dpr });
      const cv = document.createElement('canvas');
      cv.className = 'pvpage';
      cv.width = Math.ceil(vp.width);
      cv.height = Math.ceil(vp.height);
      cv.style.width = `${Math.round(vp.width / dpr)}px`;
      cv.style.height = `${Math.round(vp.height / dpr)}px`;
      body.append(cv);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      if (tok === pvToken && i === 1) msg.textContent = '';
    }
    if (tok === pvToken) msg.textContent = pdf.numPages > n ? `Eerste ${n} van ${pdf.numPages} pagina’s. Download voor het hele bestand.` : '';
  } catch (e) {
    if (tok === pvToken) msg.textContent = 'Dit bestand kan niet worden getoond. Probeer Download.';
  }
}

/* ---- profiel van een kandidaat ---- */
function rerender(id) { if (detailId === id) renderDetail(); }
function gotoDetail(id) { listScroll = window.scrollY; if (detailId !== id) dropJobs = []; detailId = id; renderDetail(); window.scrollTo(0, 0); }
function openDetail(id) { fade(() => gotoDetail(id)); }
function closeDetail() {
  fade(() => { detailId = null; confirmDel = null; renderShell(); renderList(); window.scrollTo(0, listScroll); });
}
// Intake: Zoom-meetings die aan deze kandidaat gekoppeld zijn (koppelen gebeurt op Kanalen → Zoom).
let intakeMsg = null; // { id, text, bad } na het plannen van een videocall
async function loadIntake(id) {
  const { ok, data } = await api(`/api/zoom?candidate=${encodeURIComponent(id)}`).catch(() => ({ ok: false, data: {} }));
  const card = $('intake-card');
  if (!card || detailId !== id) return;
  const items = ok ? data.items || [] : [];
  const kids = [el('h2', {}, 'Intake')];
  // Videocall plannen: e-mail van de kandidaat staat al ingevuld; de call komt meteen hieronder.
  const d = curCand(id);
  if (ok && !data.connected) {
    const p = el('p', { className: 'muted zm-intake-msg' }, 'Zoom is nog niet gekoppeld, dus videocalls plannen kan nog niet. ');
    if (data.canManage) p.append(el('a', { href: 'kanalen-zoom.html' }, 'Zoom koppelen'));
    else p.append(document.createTextNode('Vraag een beheerder om Zoom te koppelen.'));
    kids.push(p);
  } else if (d && ok) {
    const plan = el('div', { className: 'zm-plan-in' });
    plan.append(el('h3', { className: 'zm-plan-h' }, 'Videocall plannen'), planBox(d, (text, bad) => { intakeMsg = { id, text, bad }; loadIntake(id); }));
    if (intakeMsg && intakeMsg.id === id) plan.append(el('p', { className: `rp-msg${intakeMsg.bad ? ' bad' : ' good'}` }, intakeMsg.text));
    kids.push(plan);
  }
  if (!ok) kids.push(el('p', { className: 'muted zm-intake-msg' }, data.error || 'De intake kan nu niet worden geladen.'));
  else if (!items.length) {
    if (data.connected) kids.push(el('p', { className: 'muted zm-intake-msg' }, 'Nog geen videocall. Plan er hierboven een; na afloop komen opname en transcript hier vanzelf bij.'));
  } else {
    const ul = el('ul', { className: 'zm-list zm-intake' });
    for (const m of items) {
      const li = el('li', { className: 'zm-item' });
      const top = el('div', { className: 'zm-top' });
      top.append(el('span', { className: 'zm-when' }, whenText(m)),
        el('span', { className: `pill zm-kind ${m.kind}` }, m.kind === 'gepland' ? 'Gepland' : m.kind === 'opname' ? 'Opname' : 'Geweest'));
      li.append(top, el('strong', { className: 'zm-topic' }, m.topic || 'Zoom-meeting'));
      const sub = [m.host && `Host: ${m.host}`, m.minutes ? `${m.minutes} min` : ''].filter(Boolean).join(' · ');
      if (sub) li.append(el('p', { className: 'zm-sub' }, sub));
      if (m.transcript) {
        const lines = m.transcript.split('\n').filter(Boolean);
        const prev = lines.slice(0, 3).map((l) => l.replace(/^\[\d{1,4}:\d{2}\]\s*/, '')).join(' ');
        li.append(el('p', { className: 'zm-preview' }, prev));
      }
      const acts = actions(m);
      const off = el('button', { type: 'button', className: 'link' }, 'Ontkoppelen');
      off.addEventListener('click', async () => { off.disabled = true; try { await saveLink(m, ''); loadIntake(id); } catch (e) { off.textContent = e.message; } });
      acts.append(off);
      li.append(acts);
      ul.append(li);
    }
    kids.push(ul);
  }
  card.replaceChildren(...kids);
}

function renderDetail() {
  const d = curCand(detailId);
  const back = '<button type="button" class="back" id="d-back">← Kandidaten</button>';
  if (!d) {
    main.innerHTML = `${back}<p class="lead">Deze kandidaat bestaat niet meer.</p>`;
    $('d-back').addEventListener('click', closeDetail);
    return;
  }
  const name = [d.first, d.last].filter(Boolean).join(' ') || 'Naamloos';
  const initials = ((d.first || '').charAt(0) + (d.last || '').charAt(0)).toUpperCase() || '?';
  const sub = [d.title, d.city].filter(Boolean).join(' · ');
  const hasYears = d.years != null && d.years !== '';
  const pg = progressOf(d);
  const by = d.byName || 'een collega';
  const tags = d.langs && d.langs.length ? d.langs.map((l) => `<span class="tag">${esc(l)}</span>`).join('') : '';
  const editBtn = `<button type="button" class="editbtn" id="d-edit" aria-label="Kandidaat bewerken" title="Bewerken">${ICON_EDIT}</button>`;
  const delHtml = confirmDel === d.id
    ? '<span class="dconf">Weet je het zeker? <button type="button" class="btn small danger" id="d-yes">Ja, verwijder</button> <button type="button" class="btn small" id="d-no">Nee</button></span>'
    : '<button type="button" class="btn small" id="d-del">Verwijder kandidaat</button>';
  const zz = isZzp(d);
  const mobRows = row('Rijbewijs', d.license === 'ja' ? 'Ja' : d.license === 'nee' ? 'Nee' : '') +
    row('Vervoer', d.transport && d.transport.length ? esc(d.transport.join(', ')) : '') +
    row('Talen', tags);
  main.innerHTML = `<div class="profile">${back}` +
    `<div class="phead"><div class="avatar" aria-hidden="true">${esc(initials)}</div>` +
      `<div class="who"><h1><span class="nm">${esc(name)}</span>${editBtn}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>` +
      `${d.employment ? `<span class="pill">${esc(d.employment)}</span>` : ''}</div>` +
    '<section class="pcard prog"><h2>Voortgang</h2>' +
      `<div class="pbarrow">${barHtml(pg)}<strong>${pg.pct}%</strong></div>` +
      `<label class="chk static"><input type="checkbox" disabled${pg.profile ? ' checked' : ''}> Profiel volledig ingevuld<span class="hint">${pg.prof}%</span></label>` +
      `<label class="chk" title="Kan pas worden aangevinkt als alle documenten zijn ontvangen"><input type="checkbox" id="d-docs"${pg.docs ? ' checked' : ''}${!pg.docsReady ? ' disabled' : ''}> Alle documenten ontvangen<span class="hint">${esc(pg.docsHint)}</span></label>` +
      `<label class="chk"><input type="checkbox" id="d-flex"${pg.flex ? ' checked' : ''}> Aangemeld bij CA Flex</label>` +
    '</section>' +
    '<div class="cols">' +
      '<div class="stack"><section class="pcard"><h2>Werk</h2>' +
        row('Functietitel', esc(d.title)) + row('Ervaring', hasYears ? esc(`${d.years} jaar`) : '') +
        row('Dienstverband', esc(d.employment)) + row('Verwacht tarief', esc(fmtRate(d.rate))) +
        row('Opzegtermijn', d.notice != null && d.notice !== '' ? esc(d.notice === 0 ? 'Geen' : `${d.notice} dagen`) : '') + row('Beschikbaar per', esc(fmtDay(d.available))) +
        (d.availCheck && d.availCheck.at ? row('Nagebeld', esc(`${fmtStamp(d.availCheck.at)}${d.availCheck.by ? ` door ${d.availCheck.by}` : ''}: ${CALL_TEXT[d.availCheck.result] || d.availCheck.result}`)) : '') +
        (d.callbackAt ? row('Terugbellen', esc(fmtStamp(d.callbackAt))) : '') +
      `</section>${zz ? companyCard(d) : `<section class="pcard"><h2>Mobiliteit en talen</h2>${mobRows}</section>`}</div>` +
      '<div class="stack">' +
        '<section class="pcard"><h2>Contact</h2>' +
          row('Mobiel', esc(fmtPhone(d.mobile || d.phone))) + row('E-mail', esc(d.email)) +
          row('Geboortedatum', d.birth ? esc(fmtDay(d.birth)) + (ageOf(d.birth) != null ? ` (${ageOf(d.birth)} jaar)` : '') : '') + '</section>' +
        '<section class="pcard"><h2>Adres</h2>' +
          row('Straat', esc(d.street)) + row('Postcode', esc(d.zip)) + row('Plaats', esc(d.city)) +
          row('Provincie', esc(d.province)) + row('Land', esc(d.country)) + '</section>' +
      '</div>' +
    '</div>' +
    (zz ? `<section class="pcard full"><h2>Mobiliteit en talen</h2><div class="trio">${mobRows}</div></section>` : '') +
    '<section class="pcard full" id="intake-card"><h2>Intake</h2><p class="muted zm-intake-msg">Laden…</p></section>' +
    docsCard(d) +
    (d.note ? `<section class="pcard full"><h2>Notitie</h2><div class="ktext">${esc(d.note)}</div></section>` : '') +
    recruitCard(d) +
    `<div class="dfoot"><span>Toegevoegd door ${esc(by)}${d.at ? ` op ${esc(fmtStamp(d.at))}` : ''}</span>${delHtml}</div></div>`;
  $('d-back').addEventListener('click', closeDetail);
  loadIntake(d.id);
  wireDocDrop();
  $('d-edit').addEventListener('click', () => openForm(d));
  const wireCheck = (id, field) => {
    const c = $(id);
    c.addEventListener('change', async () => {
      c.disabled = true;
      try { await save(d.id, { [field]: c.checked }); } catch { c.checked = !c.checked; c.disabled = false; }
    });
  };
  wireCheck('d-docs', 'docsOk');
  wireCheck('d-flex', 'caflexOk');
  const bd = $('d-del');
  if (bd) bd.addEventListener('click', () => { confirmDel = d.id; renderDetail(); });
  const bn = $('d-no');
  if (bn) bn.addEventListener('click', () => { confirmDel = null; renderDetail(); });
  const yes = $('d-yes');
  if (yes) {
    yes.addEventListener('click', async () => {
      yes.disabled = true;
      try {
        await cands.remove(d.id);
        docs = docs.filter((x) => x.id !== d.id);
        closeDetail();
      } catch (err) {
        yes.disabled = false;
        yes.closest('.dconf').insertAdjacentHTML('beforeend', `<span class="msg bad">${esc(err.message)}</span>`);
      }
    });
  }
}

document.addEventListener('keydown', (e) => {
  const pv = $('pv');
  if (pv && !pv.hidden) {
    if (e.key === 'Escape') closePreview();
    else if (e.key === 'ArrowLeft') stepPreview(-1);
    else if (e.key === 'ArrowRight') stepPreview(1);
    return;
  }
  if (e.key === 'Escape') closeForm();
});

/* ---- start ---- */
mountForm();
renderShell();
renderList();
try {
  docs = (await cands.list()).map(norm);
} catch (err) {
  loadError = err.message;
}
renderList();
// Link vanuit het klantportaal (Inzicht → Meeste interesse): meteen die kandidaat openen.
const jumpId = new URLSearchParams(location.hash.slice(1)).get('kandidaat');
if (jumpId && curCand(jumpId)) { history.replaceState(null, '', location.pathname); openDetail(jumpId); }
