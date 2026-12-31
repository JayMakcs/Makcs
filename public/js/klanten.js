// Werving → Klanten: lijst met zoeken, filters en pagina's, klantpagina, contactpersonen en het formulier op het hele scherm.
// Overgenomen uit de Recruitment Hub; de gegevens staan nu in onze eigen database (api/clients.js).
import { setupPage } from './layout.js';
import { api } from './api.js';
import { cleanSummary } from './plaudtext.js';
import { callLink, OUTCOMES } from './bellen.js';
import { esc, opts, $, fmtStamp, fmtPhone, row, recruitCard, datalists, fade, store, picker, ICON_EDIT, rqSection } from './werving.js';

const me = await setupPage();

const CL_TYPES = ['Klant', 'Prospect warm', 'Prospect lauw', 'Prospect koud', 'Nieuwe prospect', 'Prospect mailing', 'Prospect geen interesse', 'Zwarte lijst'];
const CL_TYPE_ALIAS = { 'Warme prospect': 'Prospect warm', 'Lauwe prospect': 'Prospect lauw', 'Koude prospect': 'Prospect koud', 'Mailing prospect': 'Prospect mailing', 'Vaste leveranciers prospect': 'Prospect geen interesse' };
const CL_MAIN = ['Bouw', 'Techniek', 'Industrie', 'Infra', 'Productie', 'Metaal'];
const CL_SUB = ['Algemene bouw', 'Mutatie', 'Afbouw', 'Betonbouw', 'Nieuwbouw', 'Schilder', 'Tegelzetter', 'Metselbedrijf', 'Montage', 'Installatie', 'Elektrotechniek', 'Beveiligingstechniek', 'Dakwerken', 'Infra', 'Sloopwerken', 'Schoonmaak', 'Koerier', 'Productiewerk', 'Machine-operator', 'CNC Draaier', 'Lasser', 'Bankwerker'];
const CL_ADDR = ['Street', 'Zip', 'City', 'Prov', 'Country'];
const CL_PER = 25; // klanten per pagina
const CC_MAX = 8; // maximaal 8 contactpersonen per klant (zoals in Zoho Recruit)
const CC_DAYS = ['Maandag', 'Dinsdag', 'Woensdag', 'Donderdag', 'Vrijdag'];
const CC_SAL = [['', '-'], ['Dhr.', 'Dhr.'], ['Mevrouw.', 'Mevrouw'], ['Mw.', 'Mw.']];
const CC_NOTIFY = ['Kandidatenlijst mailen', 'Appen', 'Bellen', "CV's mailen"];
const CC_ICON = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.200 3.600-7 8-7s8 2.800 8 7"/></svg>';
const AZ_ICON = '<svg viewBox="0 0 28 24" width="26" height="22" aria-hidden="true"><text x="1" y="10" font-size="10" font-weight="800" fill="currentColor">A</text><text x="1" y="22" font-size="10" font-weight="800" fill="currentColor">Z</text><path d="M20 4v16M15.5 15.5 20 20l4.500-4.500" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const EMAIL_RE = /^\S+@\S+\.\S+$/;

const main = $('main');
const overlays = $('overlays');
const clients = store('/api/clients');
const requests = store('/api/requests');

let clDocs = null; // alle klanten (null = nog aan het laden)
let loadError = '';
let rqDocs = null; // alle aanvragen (voor de kolom "Aanvr." en het blok op de klantpagina)
let rqError = '';
let clDetail = null; // id van de klant die open staat
let clScroll = 0;
let clConfirm = null;
let clEdit = null;
let clFilters = { q: '', type: '', main: '', prov: '' };
let clAZ = false;
let clPage = 1;
const clPickMain = picker('kp-main', 'Hoofdbranche', CL_MAIN);
const clPickSub = picker('kp-sub', 'Sub-branche', CL_SUB);

function norm(o) {
  if (CL_TYPE_ALIAS[o.type]) o.type = CL_TYPE_ALIAS[o.type];
  return o;
}
const clCur = (id) => (clDocs || []).find((x) => x.id === id) || null;
function put(rec) {
  rec = norm(rec);
  const i = clDocs.findIndex((x) => x.id === rec.id);
  if (i >= 0) clDocs[i] = rec; else clDocs.unshift(rec);
}
function refresh() { if (clDetail) clRenderDetail(); else clRenderList(); }
const rqFor = (c) => (rqDocs || []).filter((r) => r.clientId === c.id);

const clTypeCls = (t) => (t === 'Klant' ? 'kk' : t === 'Zwarte lijst' ? 'kb' : (t === 'Prospect warm' || t === 'Prospect lauw') ? 'kp' : 'kn');
function clInit(n) {
  const w = String(n || '').trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : (w[0] || '').slice(0, 2)).toUpperCase() || '?';
}
// Een website is alleen een link als hij met http(s) begint.
function clWeb(u) {
  u = String(u || '').trim();
  if (!u) return '';
  return /^https?:\/\//i.test(u)
    ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))}</a>`
    : esc(u);
}

/* -- lijst, zoeken en filters -- */
function clRenderShell() {
  main.innerHTML = '<div class="titlebar"><h1>Klanten</h1><div class="tools">' +
    '<button type="button" class="plus" id="cl-add" aria-label="Klant toevoegen" title="Klant toevoegen">+</button></div></div>' +
    '<p class="lead"><span class="count" id="cl-count"></span></p>' +
    '<div class="toolbar"><input type="search" id="cf-q" class="searchbox" placeholder="Zoek op naam, plaats, branche of contact…" aria-label="Zoeken" autocomplete="off">' +
      `<div class="filters"><select id="cf-type" aria-label="Klanttype">${opts(CL_TYPES, 'Alle klanttypes')}</select>` +
      `<select id="cf-main" aria-label="Hoofdbranche">${opts(CL_MAIN, 'Alle branches')}</select>` +
      '<select id="cf-prov" aria-label="Provincie"></select>' +
      `<button type="button" class="btn small azbtn" id="cf-az" aria-pressed="false" title="Zet alle klanten op alfabetische volgorde, van A tot Z" aria-label="Alfabetisch sorteren, A tot Z">${AZ_ICON}</button>` +
      '<button type="button" class="btn small" id="cf-clear" disabled>Verwijder filters</button></div></div>' +
    '<div id="cl-list"></div>';
  $('cl-list').addEventListener('click', (e) => {
    const m = e.target.closest('button[data-pg]');
    if (m) {
      if (!m.disabled) { clPage = parseInt(m.dataset.pg, 10); clRenderList(); $('cl-list').scrollIntoView({ block: 'start' }); }
      return;
    }
    const b = e.target.closest('button[data-copen]');
    if (b) clOpen(b.dataset.copen);
  });
  $('cf-q').value = clFilters.q;
  for (const k of ['type', 'main']) { const el = $(`cf-${k}`); el.value = clFilters[k]; el.classList.toggle('on', !!clFilters[k]); }
  $('cf-q').addEventListener('input', function onInput() { clFilters.q = this.value; clPage = 1; clRenderList(); });
  for (const k of ['type', 'main', 'prov']) {
    $(`cf-${k}`).addEventListener('change', function onChange() { clFilters[k] = this.value; clPage = 1; this.classList.toggle('on', !!this.value); clRenderList(); });
  }
  $('cf-az').addEventListener('click', () => { clAZ = !clAZ; clPage = 1; clRenderList(); });
  $('cf-clear').addEventListener('click', () => {
    clFilters = { q: '', type: '', main: '', prov: '' };
    clPage = 1;
    $('cf-q').value = '';
    for (const k of ['type', 'main']) { const el = $(`cf-${k}`); el.value = ''; el.classList.remove('on'); }
    clRenderList();
  });
  $('cl-add').addEventListener('click', () => clOpenForm(null));
}
const clActive = () => !!(clFilters.q.trim() || clFilters.type || clFilters.main || clFilters.prov);
function clMatches(d) {
  const terms = clFilters.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const hay = [(d.contacts || []).map((c) => `${c.first || ''} ${c.last || ''}`).join(' '), d.name, d.parent, d.manager, d.website, d.email, d.phone,
      d.bCity, d.bProv, d.sCity, d.sProv, d.type, (d.main || []).join(' '), (d.sub || []).join(' '), d.about].join(' ').toLowerCase();
    if (!terms.every((t) => hay.includes(t))) return false;
  }
  if (clFilters.type && d.type !== clFilters.type) return false;
  if (clFilters.main && !(d.main && d.main.includes(clFilters.main))) return false;
  if (clFilters.prov && d.bProv !== clFilters.prov && d.sProv !== clFilters.prov) return false;
  return true;
}
function clRenderList() {
  const el = $('cl-list');
  const cnt = $('cl-count');
  if (!el) return;
  if (loadError) { el.innerHTML = `<div class="notice">De klanten kunnen nu niet worden geladen. ${esc(loadError)}</div>`; return; }
  if (clDocs === null) { el.innerHTML = '<div class="empty">Klanten laden…</div>'; return; }
  const provs = {};
  for (const d of clDocs) { if (d.bProv) provs[d.bProv] = 1; if (d.sProv) provs[d.sProv] = 1; }
  const pv = $('cf-prov');
  const vals = Object.keys(provs).sort();
  if (clFilters.prov && !vals.includes(clFilters.prov)) vals.push(clFilters.prov);
  const sig = `p|${vals.join('|')}`;
  if (pv.dataset.sig !== sig) {
    pv.innerHTML = `<option value="">Alle provincies</option>${vals.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}`;
    pv.dataset.sig = sig;
  }
  pv.value = clFilters.prov;
  pv.classList.toggle('on', !!clFilters.prov);
  const shown = clDocs.filter(clMatches);
  const active = clActive();
  if (clAZ) shown.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'nl', { sensitivity: 'base' }));
  const azb = $('cf-az');
  azb.classList.toggle('glow', clAZ);
  azb.setAttribute('aria-pressed', clAZ ? 'true' : 'false');
  cnt.textContent = active ? `${shown.length} van ${clDocs.length} klanten` : `${clDocs.length}${clDocs.length === 1 ? ' klant' : ' klanten'}`;
  $('cf-clear').disabled = !active;
  if (!clDocs.length) { el.innerHTML = '<div class="empty">Nog geen klanten. Voeg de eerste toe met de + rechtsboven.</div>'; return; }
  if (!shown.length) { el.innerHTML = '<div class="empty">Geen klanten gevonden. Pas de zoekopdracht of de filters aan.</div>'; return; }
  const pages = Math.max(1, Math.ceil(shown.length / CL_PER));
  if (clPage > pages) clPage = pages;
  if (clPage < 1) clPage = 1;
  const part = shown.slice((clPage - 1) * CL_PER, clPage * CL_PER);
  el.innerHTML = '<div class="ctable"><div class="chead"><span>Klant</span><span class="cx">Branche</span><span>Plaats</span><span>Klanttype</span><span class="cx">Manager</span><span class="cn">Aanvr.</span></div>' +
    `${part.map(clRowHtml).join('')}</div>${clPager(shown.length, pages)}`;
}
function clPager(total, pages) {
  if (total <= CL_PER) return `<div class="pager"><span class="pinfo">${total}${total === 1 ? ' klant' : ' klanten'}</span></div>`;
  const from = (clPage - 1) * CL_PER + 1;
  const to = Math.min(total, clPage * CL_PER);
  const nums = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - clPage) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return `<div class="pager"><span class="pinfo">${from}–${to} van ${total}</span><div class="pbtns">` +
    `<button type="button" class="pbtn" data-pg="${clPage - 1}"${clPage === 1 ? ' disabled' : ''} aria-label="Vorige pagina">‹</button>` +
    nums.map((n) => (n === '…' ? '<span class="pdots">…</span>'
      : `<button type="button" class="pbtn${n === clPage ? ' on' : ''}" data-pg="${n}"${n === clPage ? ' aria-current="page"' : ''}>${n}</button>`)).join('') +
    `<button type="button" class="pbtn" data-pg="${clPage + 1}"${clPage === pages ? ' disabled' : ''} aria-label="Volgende pagina">›</button></div></div>`;
}
function clRowHtml(d) {
  const n = rqFor(d).length;
  const name = d.name || 'Naamloos';
  return `<button type="button" class="crow" data-copen="${esc(d.id)}"><span class="cname"><span class="avatar sm" aria-hidden="true">${esc(clInit(name))}</span><span class="nm">${esc(name)}</span></span>` +
    `<span class="cx">${esc((d.main || []).join(', '))}</span><span>${esc(d.bCity || d.sCity || '')}</span>` +
    `<span>${d.type ? `<span class="pill ${clTypeCls(d.type)}">${esc(d.type)}</span>` : ''}</span><span class="cx">${esc(d.manager || '')}</span><span class="cn">${n ? `<b class="cnt">${n}</b>` : ''}</span></button>`;
}

/* -- contactpersonen (zoals in Zoho Recruit, maximaal 8 per klant) -- */
let ccCur = null;
let ccIdx = -1;
let ccConfirm = false;
function clContactsHtml(d) {
  const list = d.contacts || [];
  let tiles = list.map((c, i) => {
    const nm = c.first || c.last || 'Contact';
    const full = [c.first, c.last].filter(Boolean).join(' ') + (c.title ? ` · ${c.title}` : '');
    return `<button type="button" class="cperson${c.primary ? ' main' : ''}" data-cc="${i}" title="${esc(full)}">${CC_ICON}<span>${esc(nm)}</span></button>`;
  }).join('');
  if (list.length < CC_MAX) tiles += '<button type="button" class="cperson add" data-ccadd aria-label="Contactpersoon toevoegen"><b>+</b><span>Toevoegen</span></button>';
  // Bellen: per contactpersoon met een nummer de belknoppen (mobiel en werk).
  const calls = list.filter((c) => c.mobile || c.phone).map((c) => {
    const nm = [c.first, c.last].filter(Boolean).join(' ') || 'Contact';
    return `<div class="bl-crow"><span class="bl-cname"><b>${esc(nm)}</b>${c.title ? `<small>${esc(c.title)}</small>` : ''}</span><span class="bl-cbtns">` +
      `${c.mobile ? callLink(c.mobile, d.id, c.id) : ''}${c.phone && c.phone !== c.mobile ? callLink(c.phone, d.id, c.id) : ''}</span></div>`;
  }).join('');
  return `<section class="pcard full"><h2>Contactpersonen (${list.length}/${CC_MAX})</h2>` +
    `${list.length ? '' : '<div class="ktext">Nog geen contactpersonen.</div>'}<div class="cgrid">${tiles}</div>` +
    `${calls ? `<div class="bl-calls">${calls}</div>` : ''}</section>`;
}
function ccMount() {
  overlays.insertAdjacentHTML('beforeend', '<div class="overlay" id="ccov" hidden><form class="modal" id="ccform" role="dialog" aria-modal="true" aria-labelledby="cc-title" novalidate>' +
    '<div class="mhead"><h2 id="cc-title">Contactpersoon toevoegen</h2><button type="button" class="btn small" id="cc-close" aria-label="Sluiten">×</button></div>' +
    '<div class="sec">Persoon</div><div class="fields">' +
      `<div><label for="cc-sal">Aanhef</label><select id="cc-sal">${CC_SAL.map((x) => `<option value="${esc(x[0])}">${esc(x[1])}</option>`).join('')}</select></div>` +
      '<div><label for="cc-first">Voornaam</label><input id="cc-first" type="text" autocomplete="off"></div>' +
      '<div><label for="cc-last">Achternaam *</label><input id="cc-last" type="text" autocomplete="off"></div>' +
      '<div><label for="cc-title-in">Functie</label><input id="cc-title-in" type="text" autocomplete="off"></div>' +
      '<div><label for="cc-dept">Afdeling</label><input id="cc-dept" type="text" autocomplete="off"></div>' +
      '<div><label for="cc-linkedin">LinkedIn</label><input id="cc-linkedin" type="text" autocomplete="off" placeholder="https://"></div>' +
    '</div>' +
    '<div class="sec">Contact</div><div class="fields">' +
      '<div><label for="cc-email">E-mail</label><input id="cc-email" type="email" autocomplete="off"></div>' +
      '<div><label for="cc-email2">Secundair e-mailadres</label><input id="cc-email2" type="email" autocomplete="off"></div>' +
      '<div><label for="cc-mobile">Mobiel</label><input id="cc-mobile" type="tel" autocomplete="off"></div>' +
      '<div><label for="cc-phone">Telefoon werk</label><input id="cc-phone" type="tel" autocomplete="off"></div>' +
      `<div class="wide"><label for="cc-notify">Hoe wenst u op de hoogte gehouden te worden?</label><select id="cc-notify"><option value="">-</option>${CC_NOTIFY.map((x) => `<option>${esc(x)}</option>`).join('')}</select></div>` +
    '</div>' +
    `<div class="sec">Afwezig</div><div class="crow2" id="cc-days">${CC_DAYS.map((x) => `<label class="check"><input type="checkbox" value="${x}"> ${x}</label>`).join('')}</div>` +
    '<div class="sec">Instellingen</div><div class="crow2"><label class="check"><input type="checkbox" id="cc-primary"> Is primair contactpersoon</label><label class="check"><input type="checkbox" id="cc-optout"> E-mail opgezegd</label></div>' +
    '<div class="pcard full" id="cc-recruit" hidden></div>' +
    '<div class="footer"><button class="btn primary" type="submit" id="cc-save">Opslaan</button><button class="btn" type="button" id="cc-cancel">Annuleer</button><span id="cc-delbox"></span><span class="msg" id="cc-msg" role="status"></span></div>' +
  '</form></div>');
  $('cc-close').addEventListener('click', ccClose);
  $('cc-cancel').addEventListener('click', ccClose);
  $('ccform').addEventListener('submit', ccSave);
}
function ccDelUi() {
  const b = $('cc-delbox');
  if (ccIdx < 0) { b.innerHTML = ''; return; }
  b.innerHTML = ccConfirm
    ? '<span class="dconf">Weet je het zeker? <button type="button" class="btn small danger" id="cc-yes">Ja, verwijder</button> <button type="button" class="btn small" id="cc-no">Nee</button></span>'
    : '<button type="button" class="btn small" id="cc-del">Verwijder</button>';
  const d1 = $('cc-del');
  const y = $('cc-yes');
  const n = $('cc-no');
  if (d1) d1.addEventListener('click', () => { ccConfirm = true; ccDelUi(); });
  if (n) n.addEventListener('click', () => { ccConfirm = false; ccDelUi(); });
  if (y) y.addEventListener('click', ccDelete);
}
function ccOpen(d, idx) {
  const o = $('ccov');
  ccCur = d.id;
  ccIdx = idx;
  ccConfirm = false;
  const c = idx >= 0 ? (d.contacts || [])[idx] : null;
  fade(() => {
    $('ccform').reset();
    $('cc-msg').textContent = '';
    $('cc-title').textContent = c ? 'Contactpersoon bewerken' : 'Contactpersoon toevoegen';
    const set = (id, v) => { $(id).value = v == null ? '' : v; };
    if (c) {
      set('cc-sal', c.sal); set('cc-first', c.first); set('cc-last', c.last); set('cc-title-in', c.title); set('cc-dept', c.dept); set('cc-linkedin', c.linkedin);
      set('cc-email', c.email); set('cc-email2', c.email2); set('cc-mobile', fmtPhone(c.mobile)); set('cc-phone', fmtPhone(c.phone)); set('cc-notify', c.notify);
      $('cc-primary').checked = !!c.primary;
      $('cc-optout').checked = !!c.optout;
      for (const i of $('cc-days').querySelectorAll('input')) i.checked = (c.away || []).includes(i.value);
    } else if (!(d.contacts || []).length) $('cc-primary').checked = true;
    // Gegevens uit Recruit zonder eigen veld (zoals het postadres) alleen tonen, niet bewerken.
    const extra = c && c.recruit && typeof c.recruit === 'object' ? Object.entries(c.recruit) : [];
    $('cc-recruit').hidden = !extra.length;
    $('cc-recruit').innerHTML = extra.length ? `<h2>Overige gegevens uit Recruit</h2>${extra.map(([k, v]) => row(esc(k), esc(v))).join('')}` : '';
    ccDelUi();
    o.hidden = false;
    o.scrollTop = 0;
    $('cc-first').focus();
  });
}
function ccClose() { const o = $('ccov'); if (o && !o.hidden) fade(() => { o.hidden = true; }); }
async function ccSave(e) {
  e.preventDefault();
  const msg = $('cc-msg');
  const btn = $('cc-save');
  const v = (id) => $(id).value.trim();
  const d = clCur(ccCur);
  if (!d) { ccClose(); return; }
  const bad = (text, id) => { msg.className = 'msg bad'; msg.textContent = text; if (id) $(id).focus(); };
  if (!v('cc-last')) return bad('Vul een achternaam in.', 'cc-last');
  if (v('cc-email') && !EMAIL_RE.test(v('cc-email'))) return bad('Dit e-mailadres klopt niet.', 'cc-email');
  if (v('cc-email2') && !EMAIL_RE.test(v('cc-email2'))) return bad('Het secundaire e-mailadres klopt niet.', 'cc-email2');
  const list = (d.contacts || []).map((x) => ({ ...x }));
  if (ccIdx < 0 && list.length >= CC_MAX) return bad(`Een klant kan maximaal ${CC_MAX} contactpersonen hebben.`);
  const c = {
    ...(ccIdx >= 0 && list[ccIdx] ? list[ccIdx] : {}),
    id: ccIdx >= 0 && list[ccIdx] ? list[ccIdx].id : `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    sal: v('cc-sal'), first: v('cc-first'), last: v('cc-last'), title: v('cc-title-in'), dept: v('cc-dept'), linkedin: v('cc-linkedin'),
    email: v('cc-email'), email2: v('cc-email2'), mobile: fmtPhone(v('cc-mobile')), phone: fmtPhone(v('cc-phone')), notify: v('cc-notify'),
    away: [...$('cc-days').querySelectorAll('input')].filter((i) => i.checked).map((i) => i.value),
    primary: $('cc-primary').checked, optout: $('cc-optout').checked,
  };
  if (c.primary) for (const x of list) x.primary = false;
  if (ccIdx >= 0) list[ccIdx] = c; else list.push(c);
  btn.disabled = true;
  msg.className = 'msg';
  msg.textContent = 'Bezig met opslaan…';
  try {
    put(await clients.update(d.id, { contacts: list }));
    ccClose();
    refresh();
  } catch (err) {
    bad(err.message || 'Opslaan niet gelukt. Probeer het opnieuw.');
  } finally {
    btn.disabled = false;
  }
}
async function ccDelete() {
  const d = clCur(ccCur);
  if (!d || ccIdx < 0) return;
  const list = (d.contacts || []).filter((x, i) => i !== ccIdx).map((x) => ({ ...x }));
  try {
    put(await clients.update(d.id, { contacts: list }));
    ccConfirm = false;
    ccClose();
    refresh();
  } catch (err) {
    const m = $('cc-msg');
    m.className = 'msg bad';
    m.textContent = err.message || 'Verwijderen niet gelukt. Probeer het opnieuw.';
  }
}

/* -- gesprekken (uit de Callendar) die aan deze klant gekoppeld zijn; alleen voor beheerders -- */
const plainMd = cleanSummary;
async function callsFor(d) {
  const { ok, data } = await api(`/api/plaud-calls?client=${encodeURIComponent(d.id)}`).catch(() => ({ ok: false, data: {} }));
  const box = $('cd-calls');
  if (!box || clDetail !== d.id) return;
  const items = ok ? data.items : null;
  const body = !items ? '<div class="ktext"><span class="dash">De gesprekken kunnen nu niet worden geladen.</span></div>'
    : !items.length ? '<div class="ktext"><span class="dash">Nog geen gesprekken gekoppeld. Koppel ze in de Callendar.</span></div>'
    : items.map((c) => {
      const p = c.contact && (d.contacts || []).find((x) => x.id === c.contact);
      const who = p ? [p.first, p.last].filter(Boolean).join(' ') : '';
      const day = new Date(`${c.day}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      const head = `<span class="kcall-when">${esc(day)}${c.time ? ` · ${esc(c.time)}` : ''}</span>${who ? `<b>${esc(who)}</b>` : ''}` +
        `${c.minutes != null ? `<span class="kcall-min">${c.minutes} min</span>` : ''}`;
      const text = c.summary ? (c.plaud ? plainMd(c.summary) : c.summary) : '';
      return text ? `<details class="kcall"><summary>${head}</summary><p>${esc(text)}</p></details>` : `<div class="kcall"><div class="kcall-head">${head}</div></div>`;
    }).join('');
  box.innerHTML = `<h2>Gesprekken${items && items.length ? ` (${items.length})` : ''}</h2>${body}`;
}

/* -- belgeschiedenis via de belknop (medewerkers zien hun eigen gesprekken, beheerders alle) -- */
const outCls = (o) => (OUTCOMES.find((x) => x[0] === o) || ['', 's5'])[1];
async function belHistory(d) {
  const { ok, data } = await api(`/api/calls?client=${encodeURIComponent(d.id)}`).catch(() => ({ ok: false, data: {} }));
  const box = $('cd-belhist');
  if (!box || clDetail !== d.id) return;
  const items = ok ? data.items : null;
  const body = !items ? '<div class="ktext"><span class="dash">De belgeschiedenis kan nu niet worden geladen.</span></div>'
    : !items.length ? '<div class="ktext"><span class="dash">Nog niet gebeld via Makcs. Tik op een telefoonnummer om te bellen.</span></div>'
    : items.map((c) => {
      const when = new Date(c.at).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const head = `<span class="kcall-when">${esc(when)}</span><span class="bl-pill ${outCls(c.outcome)}">${esc(c.outcome)}</span>` +
        `<b>${esc(c.userName)}</b>${c.contactName ? `<span class="kcall-min">met ${esc(c.contactName)}</span>` : ''}` +
        `${c.outcome === 'Terugbellen' && c.callback ? `<span class="kcall-min">terugbellen ${esc(new Date(`${c.callback}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }))}${c.callbackDone ? ' (gedaan)' : ''}</span>` : ''}`;
      return c.note ? `<details class="kcall"><summary>${head}</summary><p>${esc(c.note)}</p></details>` : `<div class="kcall"><div class="kcall-head">${head}</div></div>`;
    }).join('');
  box.innerHTML = `<h2>Belgeschiedenis${items && items.length ? ` (${items.length})` : ''}</h2>${body}`;
}
document.addEventListener('makcs:call-saved', () => { const d = clDetail && clCur(clDetail); if (d) belHistory(d); });

/* -- klantpagina -- */
function clOpen(id) { fade(() => { clScroll = window.scrollY; clDetail = id; clConfirm = null; clRenderDetail(); window.scrollTo(0, 0); }); }
function clClose() { fade(() => { clDetail = null; clConfirm = null; clRenderShell(); clRenderList(); window.scrollTo(0, clScroll); }); }
function clRenderDetail() {
  const d = clCur(clDetail);
  const back = '<button type="button" class="back" id="cd-back">← Klanten</button>';
  if (!d) { main.innerHTML = `${back}<p class="lead">Deze klant bestaat niet meer.</p>`; $('cd-back').addEventListener('click', clClose); return; }
  const name = d.name || 'Naamloos';
  const sub = (d.main || []).join(', ');
  const by = d.byName || 'een collega';
  const tags = (a) => (a && a.length ? a.map((x) => `<span class="tag">${esc(x)}</span>`).join('') : '');
  const addr = (p) => row('Straat', esc(d[`${p}Street`])) + row('Postcode', esc(d[`${p}Zip`])) + row('Plaats', esc(d[`${p}City`])) + row('Provincie', esc(d[`${p}Prov`])) + row('Land', esc(d[`${p}Country`]));
  const edit = `<button type="button" class="editbtn" id="cd-edit" aria-label="Klant bewerken" title="Bewerken">${ICON_EDIT}</button>`;
  const del = clConfirm === d.id
    ? '<span class="dconf">Weet je het zeker? <button type="button" class="btn small danger" id="cd-yes">Ja, verwijder</button> <button type="button" class="btn small" id="cd-no">Nee</button></span>'
    : '<button type="button" class="btn small" id="cd-del">Verwijder klant</button>';
  main.innerHTML = `<div class="profile">${back}` +
    `<div class="phead"><div class="avatar" aria-hidden="true">${esc(clInit(name))}</div><div class="who"><h1><span class="nm">${esc(name)}</span>${edit}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>` +
      `${d.type ? `<span class="pill ${clTypeCls(d.type)}">${esc(d.type)}</span>` : ''}</div>` +
    '<div class="cols"><div class="stack">' +
      `<section class="pcard"><h2>Bedrijf</h2>${row('Klanttype', d.type ? `<span class="pill inrow ${clTypeCls(d.type)}">${esc(d.type)}</span>` : '')}${row('Accountmanager', esc(d.manager))}${row('Website', clWeb(d.website))}</section>` +
      `<section class="pcard"><h2>Branche</h2>${row('Hoofdbranche', tags(d.main))}${row('Sub-branche', tags(d.sub))}</section>` +
      `<section class="pcard"><h2>Info</h2>${row('KVK-nummer', esc(d.kvk))}${row('BTW-id nummer', esc(d.btw))}</section>` +
      `<section class="pcard"><h2>Contact</h2>${row('Algemene e-mail', esc(d.email))}${row('Telefoon', callLink(d.phone, d.id))}</section>` +
    '</div><div class="stack">' +
      `<section class="pcard"><h2>Factuuradres</h2>${addr('b')}</section>` +
      `<section class="pcard"><h2>Afleveradres</h2>${addr('s')}</section>` +
    '</div></div>' +
    clContactsHtml(d) +
    '<section class="pcard full" id="cd-belhist"><h2>Belgeschiedenis</h2><div class="ktext"><span class="dash">Laden…</span></div></section>' +
    rqSection(rqDocs === null ? null : rqFor(d), rqError) +
    (me.role === 'beheerder' ? '<section class="pcard full" id="cd-calls"><h2>Gesprekken</h2><div class="ktext"><span class="dash">Laden…</span></div></section>' : '') +
    `<section class="pcard full"><h2>Omschrijving</h2><div class="ktext">${d.about ? esc(d.about) : '<span class="dash">–</span>'}</div></section>` +
    recruitCard(d) +
    `<div class="dfoot"><span>Toegevoegd door ${esc(by)}${d.at ? ` op ${esc(fmtStamp(d.at))}` : ''}</span>${del}</div></div>`;
  $('cd-back').addEventListener('click', clClose);
  if ($('cd-calls')) callsFor(d);
  belHistory(d);
  for (const b of main.querySelectorAll('button[data-cc]')) b.addEventListener('click', () => ccOpen(d, parseInt(b.dataset.cc, 10)));
  const ca = main.querySelector('button[data-ccadd]');
  if (ca) ca.addEventListener('click', () => ccOpen(d, -1));
  $('cd-edit').addEventListener('click', () => clOpenForm(d));
  const bd = $('cd-del');
  if (bd) bd.addEventListener('click', () => { clConfirm = d.id; clRenderDetail(); });
  const bn = $('cd-no');
  if (bn) bn.addEventListener('click', () => { clConfirm = null; clRenderDetail(); });
  const yes = $('cd-yes');
  if (yes) {
    yes.addEventListener('click', async () => {
      yes.disabled = true;
      try {
        await clients.remove(d.id);
        clDocs = clDocs.filter((x) => x.id !== d.id);
        clConfirm = null;
        clClose();
      } catch (err) {
        yes.disabled = false;
        yes.closest('.dconf').insertAdjacentHTML('beforeend', `<span class="msg bad">${esc(err.message)}</span>`);
      }
    });
  }
}

/* -- formulier, op het hele scherm -- */
function clAddrFields(pre) {
  return `<div class="wide"><label for="${pre}-street">Straat en huisnummer</label><input id="${pre}-street" type="text" autocomplete="off"></div>` +
    `<div><label for="${pre}-zip">Postcode</label><input id="${pre}-zip" type="text" autocomplete="off"></div>` +
    `<div><label for="${pre}-city">Plaats</label><input id="${pre}-city" type="text" autocomplete="off"></div>` +
    `<div><label for="${pre}-prov">Provincie</label><input id="${pre}-prov" type="text" list="dl-prov" autocomplete="off"></div>` +
    `<div><label for="${pre}-country">Land</label><input id="${pre}-country" type="text" list="dl-country" autocomplete="off" value="Nederland"></div>`;
}
function clMountForm() {
  overlays.insertAdjacentHTML('beforeend', '<div class="overlay" id="kov" hidden><form class="modal" id="kform" role="dialog" aria-modal="true" aria-labelledby="k-title" novalidate>' +
    '<div class="mhead"><h2 id="k-title">Klant toevoegen</h2><button type="button" class="btn small" id="k-close" aria-label="Sluiten">×</button></div>' +
    '<div class="sec">Klant</div><div class="fields">' +
      '<div class="wide"><label for="k-name">Klantnaam *</label><input id="k-name" type="text" autocomplete="off"></div>' +
      `<div><label for="k-type">Klanttype</label><select id="k-type">${opts(CL_TYPES, 'Kies…')}</select></div>` +
      '<div><label for="k-manager">Accountmanager</label><input id="k-manager" type="text" autocomplete="off"></div>' +
      '<div><label for="k-web">Website</label><input id="k-web" type="text" autocomplete="off" placeholder="https://"></div>' +
    '</div>' +
    '<div class="sec">Info</div><div class="fields">' +
      '<div><label for="k-kvk">KVK-nummer</label><input id="k-kvk" type="text" inputmode="numeric" maxlength="8" autocomplete="off"></div>' +
      '<div><label for="k-btw">BTW-id nummer</label><input id="k-btw" type="text" autocomplete="off" placeholder="bijv. NL123456789B01"></div>' +
    '</div>' +
    '<div class="sec">Contact</div><div class="fields">' +
      '<div><label for="k-email">Algemene e-mail</label><input id="k-email" type="email" autocomplete="off"></div>' +
      '<div><label for="k-phone">Telefoon</label><input id="k-phone" type="tel" autocomplete="off"></div>' +
    '</div>' +
    `<div class="sec">Branche</div><div class="fields">${clPickMain.html()}${clPickSub.html()}</div>` +
    `<div class="sec">Factuuradres</div><div class="fields">${clAddrFields('kb')}</div>` +
    `<div class="sec">Afleveradres</div><label class="check block"><input type="checkbox" id="k-same"> Zelfde als factuuradres</label><div class="fields">${clAddrFields('ks')}</div>` +
    datalists() +
    '<div class="sec">Omschrijving</div><textarea id="k-about" rows="3" aria-label="Omschrijving"></textarea>' +
    '<div class="footer"><button class="btn primary" type="submit" id="k-save">Opslaan</button><button class="btn" type="button" id="k-cancel">Annuleer</button><span class="msg" id="k-msg" role="status"></span></div>' +
  '</form></div>');
  $('k-close').addEventListener('click', clCloseForm);
  $('k-cancel').addEventListener('click', clCloseForm);
  $('kform').addEventListener('submit', clSave);
  clPickMain.wire();
  clPickSub.wire();
  $('k-same').addEventListener('change', clSyncSame);
  for (const k of CL_ADDR) $(`kb-${k.toLowerCase()}`).addEventListener('input', clSyncSame);
}
function clSyncSame() {
  const on = $('k-same').checked;
  for (const k of CL_ADDR) {
    const b = $(`kb-${k.toLowerCase()}`);
    const s = $(`ks-${k.toLowerCase()}`);
    if (on) s.value = b.value;
    s.disabled = on;
  }
}
function clOpenForm(d) {
  const o = $('kov');
  fade(() => {
    $('kform').reset();
    clEdit = d && d.id ? d.id : null;
    $('k-title').textContent = clEdit ? 'Klant bewerken' : 'Klant toevoegen';
    $('k-save').textContent = clEdit ? 'Wijzigingen opslaan' : 'Opslaan';
    $('k-msg').textContent = '';
    $('kb-country').value = 'Nederland';
    $('ks-country').value = 'Nederland';
    clPickMain.set(d && d.main);
    clPickSub.set(d && d.sub);
    if (d) {
      const set = (id, v) => { $(id).value = v == null ? '' : v; };
      set('k-name', d.name); set('k-type', d.type); set('k-kvk', d.kvk); set('k-btw', d.btw); set('k-manager', d.manager); set('k-web', d.website);
      set('k-email', d.email); set('k-phone', fmtPhone(d.phone)); set('k-about', d.about);
      for (const k of CL_ADDR) { set(`kb-${k.toLowerCase()}`, d[`b${k}`]); set(`ks-${k.toLowerCase()}`, d[`s${k}`]); }
      const same = CL_ADDR.every((k) => (d[`b${k}`] || '') === (d[`s${k}`] || '')) && CL_ADDR.some((k) => !!d[`b${k}`] && k !== 'Country');
      $('k-same').checked = same;
    }
    clSyncSame();
    o.hidden = false;
    o.scrollTop = 0;
    $('k-name').focus();
  });
}
function clCloseForm() { const o = $('kov'); if (o && !o.hidden) fade(() => { o.hidden = true; }); }
async function clSave(e) {
  e.preventDefault();
  const msg = $('k-msg');
  const btn = $('k-save');
  const v = (id) => $(id).value.trim();
  const bad = (text, id) => { msg.className = 'msg bad'; msg.textContent = text; $(id).focus(); };
  if (!v('k-name')) return bad('Vul een klantnaam in.', 'k-name');
  if (v('k-email') && !EMAIL_RE.test(v('k-email'))) return bad('Dit e-mailadres klopt niet.', 'k-email');
  if (v('k-kvk') && !/^\d{8}$/.test(v('k-kvk'))) return bad('Een KVK-nummer heeft 8 cijfers.', 'k-kvk');
  clSyncSame();
  const rec = {
    name: v('k-name'), type: v('k-type'), kvk: v('k-kvk'), btw: v('k-btw').replace(/\s+/g, '').toUpperCase(), manager: v('k-manager'), website: v('k-web'),
    email: v('k-email'), phone: fmtPhone(v('k-phone')), about: v('k-about'), main: clPickMain.get(), sub: clPickSub.get(),
  };
  for (const k of CL_ADDR) { rec[`b${k}`] = v(`kb-${k.toLowerCase()}`); rec[`s${k}`] = v(`ks-${k.toLowerCase()}`); }
  btn.disabled = true;
  msg.className = 'msg';
  msg.textContent = 'Bezig met opslaan…';
  try {
    put(clEdit ? await clients.update(clEdit, rec) : await clients.add(rec));
    clCloseForm();
    refresh();
  } catch (err) {
    msg.className = 'msg bad';
    msg.textContent = err.message || 'Opslaan niet gelukt. Probeer het opnieuw.';
  } finally {
    btn.disabled = false;
  }
}

// Escape sluit het open formulier.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const cc = $('ccov');
  if (cc && !cc.hidden) ccClose(); else clCloseForm();
});

/* -- start -- */
clMountForm();
ccMount();
clRenderShell();
clRenderList();
// Aanvragen tegelijk laden; zodra ze er zijn verschijnen de aantallen en het blok op de klantpagina.
const rqLoading = requests.list().then((list) => { rqDocs = list; }, (err) => { rqError = err.message || 'fout'; rqDocs = []; });
try {
  clDocs = (await clients.list()).map(norm);
} catch (err) {
  loadError = err.message;
}
clRenderList();
rqLoading.then(() => { if (clDocs) refresh(); });

// Link vanaf de pagina Contactpersonen: klant openen en eventueel meteen de contactpersoon.
const jump = new URLSearchParams(location.hash.slice(1));
const jumpClient = jump.get('klant') && clCur(jump.get('klant'));
if (jumpClient) {
  history.replaceState(null, '', location.pathname);
  clScroll = 0; clDetail = jumpClient.id; clConfirm = null; clRenderDetail();
  const idx = (jumpClient.contacts || []).findIndex((x) => x.id === jump.get('contact'));
  if (idx >= 0) ccOpen(jumpClient, idx);
}
