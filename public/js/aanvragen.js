// Verkoop → Aanvragen: kaartjes met zoeken en filters, detailpagina en het formulier op het hele scherm.
// Overgenomen uit de Recruitment Hub; de gegevens staan nu in onze eigen database (api/requests.js).
// Een aanvraag hoort bij een klant (clientId = id uit /api/clients). De Supersearch-knop uit de hub zit er bewust niet in.
import { setupPage } from './layout.js';
import { esc, opts, $, fmtDay, fmtStamp, row, fade, store, picker, ICON_EDIT, RQ_STATUS, RQ_DISC, rqCls, rqTotal, rqTags } from './werving.js';

await setupPage();

const main = $('main');
const overlays = $('overlays');
const requests = store('/api/requests');
const clients = store('/api/clients');

let rqDocs = null; // alle aanvragen (null = nog aan het laden)
let clDocs = []; // klanten, voor de namen en de keuzelijst
let loadError = '';
let rqDetail = null; // id van de aanvraag die open staat
let rqScroll = 0;
let rqConfirm = null;
let rqEdit = null;
let rqFilters = { q: '', status: '', disc: '' };
const rqPickDisc = picker('rp-disc', 'Disciplines en aantal personen *', RQ_DISC, { withCount: true, onChange: rqUpdTotal });

const rqCur = (id) => (rqDocs || []).find((x) => x.id === id) || null;
const clCur = (id) => clDocs.find((x) => x.id === id) || null;
function put(rec) {
  const i = rqDocs.findIndex((x) => x.id === rec.id);
  if (i >= 0) rqDocs[i] = rec; else rqDocs.unshift(rec);
}
function refresh() { if (rqDetail) rqRenderDetail(); else rqRenderList(); }

function clInit(n) {
  const w = String(n || '').trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : (w[0] || '').slice(0, 2)).toUpperCase() || '?';
}
function rateNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = String(v == null ? '' : v).replace(',', '.').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}
function rqClient(d) { const c = d.clientId ? clCur(d.clientId) : null; return c ? c.name || 'Naamloos' : (d.clientName || ''); }
function rqName(d) {
  if (d.disc && d.disc.length) return d.disc.map((x) => { const n = (d.discCounts && parseInt(d.discCounts[x], 10)) || 1; return n > 1 ? `${x} ×${n}` : x; }).join(', ');
  return d.title || 'Zonder discipline';
}
const rqKind = (d) => d.kind || (d.rate != null && d.rate !== '' ? 'zzp' : '');
const rqEuro = (n) => `€ ${Number(n).toLocaleString('nl-NL', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;
function rqPay(d) {
  if (rqKind(d) === 'loondienst') {
    const m = d.salary;
    const has = m != null && m !== '';
    return { label: 'Maandsalaris', short: has ? rqEuro(m) : '', full: has ? `${rqEuro(m)} per maand` : '' };
  }
  const r = rateNum(d.rate);
  return { label: 'Uurtarief', short: r != null ? rqEuro(r) : '', full: r != null ? `${rqEuro(r)} per uur` : '' };
}

/* -- lijst, zoeken en filters -- */
function rqRenderShell() {
  main.innerHTML = '<div class="titlebar"><h1>Aanvragen</h1><div class="tools">' +
    '<button type="button" class="plus" id="rq-add" aria-label="Aanvraag toevoegen" title="Aanvraag toevoegen">+</button></div></div>' +
    '<p class="lead fg">Al je aanvragen zo op een rijtje <span class="count" id="rq-count"></span></p>' +
    '<div class="toolbar"><input type="search" id="rf-q" class="searchbox" placeholder="Zoek op functie, klant of plaats…" aria-label="Zoeken" autocomplete="off">' +
      `<div class="filters"><select id="rf-status" aria-label="Status">${opts(RQ_STATUS, 'Alle statussen')}</select>` +
      `<select id="rf-disc" aria-label="Discipline">${opts(RQ_DISC, 'Alle disciplines')}</select>` +
      '<button type="button" class="btn small" id="rf-clear" disabled>Verwijder filters</button></div></div>' +
    '<div id="rq-list"></div>';
  $('rq-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-ropen]'); if (b) rqOpen(b.dataset.ropen); });
  $('rf-q').value = rqFilters.q;
  $('rf-q').addEventListener('input', function onInput() { rqFilters.q = this.value; rqRenderList(); });
  for (const k of ['status', 'disc']) {
    const el = $(`rf-${k}`);
    el.value = rqFilters[k];
    el.classList.toggle('on', !!rqFilters[k]);
    el.addEventListener('change', function onChange() { rqFilters[k] = this.value; this.classList.toggle('on', !!this.value); rqRenderList(); });
  }
  $('rf-clear').addEventListener('click', () => {
    rqFilters = { q: '', status: '', disc: '' };
    $('rf-q').value = '';
    for (const k of ['status', 'disc']) { const el = $(`rf-${k}`); el.value = ''; el.classList.remove('on'); }
    rqRenderList();
  });
  $('rq-add').addEventListener('click', () => rqOpenForm(null));
}
function rqMatches(d) {
  const terms = rqFilters.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const hay = [d.title, rqClient(d), d.city, d.status, (d.disc || []).join(' '), d.about].join(' ').toLowerCase();
    if (!terms.every((t) => hay.includes(t))) return false;
  }
  if (rqFilters.status && (d.status || 'Nieuw') !== rqFilters.status) return false;
  if (rqFilters.disc && !(d.disc && d.disc.includes(rqFilters.disc))) return false;
  return true;
}
function rqCardHtml(d) {
  const f = (k, v) => `<div><div class="k">${k}</div><div class="v${v ? '' : ' dash'}">${v ? esc(v) : '–'}</div></div>`;
  const cl = rqClient(d);
  const n = rqTotal(d);
  const kind = rqKind(d);
  const pay = rqPay(d);
  return `<article class="kcard rq" data-id="${esc(d.id)}">` +
    `<div class="khead"><div class="avatar sm" aria-hidden="true">${esc(clInit((d.disc && d.disc[0]) || d.title))}</div>` +
      `<div class="kw"><button type="button" class="open" data-ropen="${esc(d.id)}"><span class="nm rqnm">${esc(cl || rqName(d))}</span></button>` +
      `<div class="ktitle">${esc(n ? `${n}${n === 1 ? ' persoon' : ' personen'}` : 'Aantal onbekend')}</div></div></div>` +
    `<div class="krow"><span class="pill ${rqCls(d.status)}">${esc(d.status || 'Nieuw')}</span>` +
      `${kind ? `<span class="tag">${kind === 'zzp' ? 'ZZP' : 'Loondienst'}</span>` : ''}${rqTags(d.disc, 3, d.discCounts)}</div>` +
    `<div class="kfacts">${f('Plaats', d.city || '')}${f('Aantal', n ? String(n) : '')}${f(pay.label, pay.short)}</div>` +
  '</article>';
}
function rqRenderList() {
  const el = $('rq-list');
  const cnt = $('rq-count');
  if (!el) return;
  if (loadError) { el.innerHTML = `<div class="notice">De aanvragen kunnen nu niet worden geladen. ${esc(loadError)}</div>`; return; }
  if (rqDocs === null) { el.innerHTML = '<div class="empty">Aanvragen laden…</div>'; return; }
  const shown = rqDocs.filter(rqMatches);
  const active = !!(rqFilters.q.trim() || rqFilters.status || rqFilters.disc);
  cnt.textContent = `· ${active ? `${shown.length} van ${rqDocs.length} aanvragen` : `${rqDocs.length}${rqDocs.length === 1 ? ' aanvraag' : ' aanvragen'}`}`;
  $('rf-clear').disabled = !active;
  if (!rqDocs.length) { el.innerHTML = '<div class="empty">Nog geen aanvragen. Voeg de eerste toe met de + rechtsboven.</div>'; return; }
  if (!shown.length) { el.innerHTML = '<div class="empty">Geen aanvragen gevonden. Pas de zoekopdracht of het filter aan.</div>'; return; }
  el.innerHTML = `<div class="kgrid">${shown.map(rqCardHtml).join('')}</div>`;
}

/* -- detailpagina -- */
function rqOpen(id) { fade(() => { rqScroll = window.scrollY; rqDetail = id; rqConfirm = null; rqRenderDetail(); window.scrollTo(0, 0); }); }
function rqClose() { fade(() => { rqDetail = null; rqConfirm = null; rqRenderShell(); rqRenderList(); window.scrollTo(0, rqScroll); }); }
function rqRenderDetail() {
  const d = rqCur(rqDetail);
  const back = '<button type="button" class="back" id="rd-back">← Aanvragen</button>';
  if (!d) { main.innerHTML = `${back}<p class="lead">Deze aanvraag bestaat niet meer.</p>`; $('rd-back').addEventListener('click', rqClose); return; }
  const by = d.byName || 'een collega';
  const cl = rqClient(d);
  const c = d.clientId ? clCur(d.clientId) : null;
  const kind = rqKind(d);
  const pay = rqPay(d);
  const n = rqTotal(d);
  const edit = `<button type="button" class="editbtn" id="rd-edit" aria-label="Aanvraag bewerken" title="Bewerken">${ICON_EDIT}</button>`;
  const del = rqConfirm === d.id
    ? '<span class="dconf">Weet je het zeker? <button type="button" class="btn small danger" id="rd-yes">Ja, verwijder</button> <button type="button" class="btn small" id="rd-no">Nee</button></span>'
    : '<button type="button" class="btn small" id="rd-del">Verwijder aanvraag</button>';
  // De klant is een link naar de klantpagina (als hij nog bestaat).
  const clientHtml = c ? `<a href="werving-klanten.html#klant=${encodeURIComponent(c.id)}">${esc(cl)}</a>` : esc(cl);
  main.innerHTML = `<div class="profile">${back}` +
    `<div class="phead"><div class="avatar" aria-hidden="true">${esc(clInit((d.disc && d.disc[0]) || d.title))}</div>` +
      `<div class="who"><h1><span class="nm">${esc(cl || rqName(d))}</span>${edit}</h1><div class="sub">${esc(rqName(d))}</div></div>` +
      `<span class="pill ${rqCls(d.status)}">${esc(d.status || 'Nieuw')}</span></div>` +
    '<div class="cols"><div class="stack">' +
      `<section class="pcard"><h2>Aanvraag</h2>${row('Klant', clientHtml)}${row('Status', `<span class="pill inrow ${rqCls(d.status)}">${esc(d.status || 'Nieuw')}</span>`)}` +
        `${row('Disciplines', rqTags(d.disc, 0, d.discCounts))}${row('Aantal personen', n ? esc(n) : '')}${row('Plaats', esc(d.city))}</section>` +
    '</div><div class="stack">' +
      `<section class="pcard"><h2>Voorwaarden</h2>${row('Type', kind ? (kind === 'zzp' ? 'ZZP' : 'Loondienst') : '')}${row(pay.label, esc(pay.full))}` +
        `${row('Startdatum', d.start ? esc(fmtDay(d.start)) : '')}${kind === 'zzp' ? row('Verwachte einddatum', d.end ? esc(fmtDay(d.end)) : '') : ''}</section>` +
    '</div></div>' +
    `<section class="pcard full"><h2>Omschrijving en eisen</h2><div class="ktext">${d.about ? esc(d.about) : '<span class="dash">–</span>'}</div></section>` +
    `<div class="dfoot"><span>Toegevoegd door ${esc(by)}${d.at ? ` op ${esc(fmtStamp(d.at))}` : ''}</span>${del}</div></div>`;
  $('rd-back').addEventListener('click', rqClose);
  $('rd-edit').addEventListener('click', () => rqOpenForm(d));
  const bd = $('rd-del');
  if (bd) bd.addEventListener('click', () => { rqConfirm = d.id; rqRenderDetail(); });
  const bn = $('rd-no');
  if (bn) bn.addEventListener('click', () => { rqConfirm = null; rqRenderDetail(); });
  const yes = $('rd-yes');
  if (yes) {
    yes.addEventListener('click', async () => {
      yes.disabled = true;
      try {
        await requests.remove(d.id);
        rqDocs = rqDocs.filter((x) => x.id !== d.id);
        rqConfirm = null;
        rqClose();
      } catch (err) {
        yes.disabled = false;
        yes.closest('.dconf').insertAdjacentHTML('beforeend', `<span class="msg bad">${esc(err.message)}</span>`);
      }
    });
  }
}

/* -- formulier, op het hele scherm -- */
function rqMountForm() {
  overlays.insertAdjacentHTML('beforeend', '<div class="overlay" id="rov" hidden><form class="modal" id="rform" role="dialog" aria-modal="true" aria-labelledby="r-title" novalidate>' +
    '<div class="mhead"><h2 id="r-title">Aanvraag toevoegen</h2><button type="button" class="btn small" id="r-close" aria-label="Sluiten">×</button></div>' +
    '<div class="sec">Aanvraag</div><div class="fields">' +
      rqPickDisc.html() +
      '<div class="langbox"><label for="r-client-q">Klant *</label><input id="r-client-q" type="search" placeholder="Zoek een klant…" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="r-client-list"><input id="r-client" type="hidden"><div class="langlist" id="r-client-list" hidden></div></div>' +
      `<div><label for="r-status">Status</label><select id="r-status">${opts(RQ_STATUS)}</select></div>` +
      '<div id="r-countwrap"><label for="r-count">Aantal personen</label><input id="r-count" type="number" min="1" step="1" inputmode="numeric" value="1"></div>' +
      '<div id="r-totalwrap" hidden><span class="lbl">Totaal aantal personen</span><div class="v rqtotal" id="r-total">0</div></div>' +
      '<div><label for="r-city">Plaats *</label><input id="r-city" type="text" autocomplete="off"></div>' +
      '<div><label for="r-kind">Type *</label><select id="r-kind"><option value="">Kies ZZP of loondienst…</option><option value="zzp">ZZP</option><option value="loondienst">Loondienst</option></select></div>' +
      '<div id="r-paywrap" hidden><label for="r-rate" id="r-paylab">Uurtarief</label><div class="unit"><span>€</span><input id="r-rate" type="number" min="0" step="0.5" inputmode="decimal" placeholder="45"><span id="r-payunit">per uur</span></div></div>' +
      '<div><label for="r-start">Startdatum *</label><input id="r-start" type="date"></div>' +
      '<div id="r-endwrap" hidden><label for="r-end">Verwachte einddatum</label><input id="r-end" type="date"></div>' +
    '</div>' +
    '<div class="sec">Omschrijving en eisen</div><textarea id="r-about" rows="4" aria-label="Omschrijving en eisen"></textarea>' +
    '<div class="footer"><button class="btn primary" type="submit" id="r-save">Opslaan</button><button class="btn" type="button" id="r-cancel">Annuleer</button><span class="msg" id="r-msg" role="status"></span></div>' +
  '</form></div>');
  $('r-close').addEventListener('click', rqCloseForm);
  $('r-cancel').addEventListener('click', rqCloseForm);
  $('rform').addEventListener('submit', rqSave);
  rqPickDisc.wire();
  $('r-kind').addEventListener('change', rqPayUi);
  rqWireClient();
}
// Met disciplines telt het formulier zelf het totaal; zonder disciplines vul je het aantal in.
function rqUpdTotal() {
  const wrap = $('r-countwrap');
  if (!wrap) return;
  const c = rqPickDisc.counts();
  const k = Object.keys(c);
  wrap.hidden = k.length > 0;
  $('r-totalwrap').hidden = !k.length;
  $('r-total').textContent = String(k.reduce((n, x) => n + c[x], 0));
}

// Klant zoeken (typ een deel van de naam of de plaats) en kiezen uit de lijst.
function rqSetClient(id, fallbackName) {
  const c = id ? clCur(id) : null;
  $('r-client').value = id || '';
  $('r-client-q').value = c ? c.name || 'Naamloos' : (id ? `${fallbackName || ''}${fallbackName ? ' (niet meer in de lijst)' : ''}` : '');
}
function rqClientMatches() {
  const terms = $('r-client-q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return clDocs.filter((c) => {
    const hay = `${String(c.name || '')} ${String(c.bCity || c.sCity || '')}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'nl', { sensitivity: 'base' }));
}
function rqWireClient() {
  const inp = $('r-client-q');
  const box = $('r-client-list');
  let active = -1;
  const show = () => {
    const m = rqClientMatches();
    const part = m.slice(0, 60);
    box.innerHTML = part.length
      ? part.map((c, i) => `<button type="button" data-cid="${esc(c.id)}"${i === 0 ? ' class="on"' : ''}>${esc(c.name || 'Naamloos')}` +
        `${c.bCity || c.sCity ? ` <span class="cplace">· ${esc(c.bCity || c.sCity)}</span>` : ''}</button>`).join('') +
        (m.length > 60 ? `<div class="none">Nog ${m.length - 60} meer. Typ verder om te verfijnen.</div>` : '')
      : `<div class="none">${clDocs.length ? 'Geen klant gevonden' : 'Nog geen klanten. Voeg ze eerst toe bij Werving → Klanten.'}</div>`;
    box.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
    active = part.length ? 0 : -1;
  };
  const hide = () => { box.hidden = true; inp.setAttribute('aria-expanded', 'false'); };
  const pick = (id) => { rqSetClient(id); hide(); };
  inp.addEventListener('focus', show);
  inp.addEventListener('click', show);
  inp.addEventListener('input', () => { $('r-client').value = ''; show(); });
  inp.addEventListener('blur', () => { if (!$('r-client').value) inp.value = ''; hide(); });
  inp.addEventListener('keydown', (e) => {
    const items = box.querySelectorAll('button[data-cid]');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (box.hidden) show();
      else if (items.length) {
        if (items[active]) items[active].classList.remove('on');
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[active].classList.add('on');
        items[active].scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[active]) pick(items[active].dataset.cid);
    } else if (e.key === 'Escape' && !box.hidden) { e.stopPropagation(); hide(); }
  });
  box.addEventListener('mousedown', (e) => {
    e.preventDefault(); // houdt de focus in het zoekveld
    const b = e.target.closest('button[data-cid]');
    if (b) pick(b.dataset.cid);
  });
}
function rqPayUi() {
  const k = $('r-kind').value;
  $('r-paywrap').hidden = !k;
  $('r-paylab').textContent = `${k === 'loondienst' ? 'Maandsalaris' : 'Uurtarief'} *`;
  $('r-endwrap').hidden = k !== 'zzp';
  $('r-payunit').textContent = k === 'loondienst' ? 'per maand' : 'per uur';
  $('r-rate').placeholder = k === 'loondienst' ? '3500' : '45';
  $('r-rate').step = k === 'loondienst' ? '50' : '0.5';
}
function rqOpenForm(d) {
  const o = $('rov');
  fade(() => {
    $('rform').reset();
    rqEdit = d && d.id ? d.id : null;
    $('r-title').textContent = rqEdit ? 'Aanvraag bewerken' : 'Aanvraag toevoegen';
    $('r-save').textContent = rqEdit ? 'Wijzigingen opslaan' : 'Opslaan';
    $('r-msg').textContent = '';
    rqSetClient(d && d.clientId ? d.clientId : '', (d && d.clientName) || '');
    $('r-count').value = '1';
    $('r-status').value = 'Nieuw';
    rqPickDisc.set(d && d.disc, d && d.discCounts);
    $('r-kind').value = '';
    if (d) {
      const set = (id, v) => { $(id).value = v == null ? '' : v; };
      const kind = rqKind(d);
      set('r-status', d.status || 'Nieuw'); set('r-count', d.count || 1); set('r-city', d.city); set('r-kind', kind);
      set('r-rate', kind === 'loondienst' ? d.salary : rateNum(d.rate)); set('r-start', d.start); set('r-end', d.end); set('r-about', d.about);
    }
    rqPayUi();
    rqUpdTotal();
    o.hidden = false;
    o.scrollTop = 0;
    $('rp-disc-in').focus();
    $('rp-disc-list').hidden = true;
    $('rp-disc-in').setAttribute('aria-expanded', 'false');
  });
}
function rqCloseForm() { const o = $('rov'); if (o && !o.hidden) fade(() => { o.hidden = true; }); }
async function rqSave(e) {
  e.preventDefault();
  const msg = $('r-msg');
  const btn = $('r-save');
  const v = (id) => $(id).value.trim();
  const bad = (text, id) => { msg.className = 'msg bad'; msg.textContent = text; $(id === 'r-client' ? 'r-client-q' : id).focus(); };
  const disc = rqPickDisc.get();
  if (!disc.length) return bad('Kies minstens één discipline.', 'rp-disc-in');
  const cnt = parseInt(v('r-count'), 10);
  if (v('r-count') && !(cnt >= 1)) return bad('Het aantal personen moet minstens 1 zijn.', 'r-count');
  const cid = v('r-client');
  const cc = cid ? clCur(cid) : null;
  if (!cid) return bad('Kies een klant.', 'r-client');
  if (!v('r-city')) return bad('Vul een plaats in.', 'r-city');
  const kind = v('r-kind');
  if (!kind) return bad('Kies eerst ZZP of loondienst.', 'r-kind');
  const amount = v('r-rate') === '' ? '' : Number(v('r-rate'));
  if (amount === '' || !(amount >= 0)) return bad(kind === 'zzp' ? 'Vul een uurtarief in.' : 'Vul een maandsalaris in.', 'r-rate');
  if (!v('r-start')) return bad('Vul een startdatum in.', 'r-start');
  if (kind === 'zzp' && v('r-end') && v('r-end') < v('r-start')) return bad('De verwachte einddatum ligt vóór de startdatum.', 'r-end');
  const old = rqEdit ? rqCur(rqEdit) : null;
  const counts = rqPickDisc.counts();
  const rec = {
    title: disc.join(', '), clientId: cid, clientName: cc ? cc.name || '' : (old && old.clientId === cid ? old.clientName || '' : ''),
    status: v('r-status') || 'Nieuw', disc, discCounts: counts, count: Object.values(counts).reduce((a, b) => a + b, 0),
    city: v('r-city'), kind, rate: kind === 'zzp' ? amount : '', salary: kind === 'loondienst' ? amount : '',
    start: v('r-start'), end: kind === 'zzp' ? v('r-end') : '', about: v('r-about'),
  };
  btn.disabled = true;
  msg.className = 'msg';
  msg.textContent = 'Bezig met opslaan…';
  try {
    put(rqEdit ? await requests.update(rqEdit, rec) : await requests.add(rec));
    rqCloseForm();
    refresh();
  } catch (err) {
    msg.className = 'msg bad';
    msg.textContent = err.message || 'Opslaan niet gelukt. Probeer het opnieuw.';
  } finally {
    btn.disabled = false;
  }
}

// Escape sluit het open formulier.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') rqCloseForm(); });

/* -- start -- */
rqMountForm();
rqRenderShell();
rqRenderList();
const [rq, cl] = await Promise.allSettled([requests.list(), clients.list()]);
if (rq.status === 'fulfilled') rqDocs = rq.value; else loadError = rq.reason.message;
if (cl.status === 'fulfilled') clDocs = cl.value;
rqRenderList();

// Link vanaf de klantpagina: meteen de aanvraag openen.
const jump = new URLSearchParams(location.hash.slice(1)).get('aanvraag');
if (jump && rqCur(jump)) {
  history.replaceState(null, '', location.pathname);
  rqScroll = 0; rqDetail = jump; rqConfirm = null; rqRenderDetail();
}
