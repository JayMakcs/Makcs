// Werving → Beschikbaarheid: kandidaten nabellen over wanneer ze kunnen beginnen (rol Zaterdag, en beheerders/medewerkers).
// De server (/api/beschikbaarheid) geeft alleen naam, telefoon, beschikbaarheid en belgeschiedenis door;
// de rest van het kandidaatprofiel komt hier nooit in de browser.
//
// Twee weergaven:
//   Bellen    : één kandidaat tegelijk uit de belrij, met grote knoppen voor de uitkomst; daarna vanzelf de volgende.
//   Overzicht : iedereen in een lijst, met zoeken en filters; vanuit de lijst kun je iemand meteen bellen.
// Belrij: eerst terugbelafspraken die aan de beurt zijn, dan wie nog nooit is gebeld, dan wie het langst geleden is gebeld.
// Niet in de rij: wie de laatste 7 dagen is gesproken, wie vandaag al 2 uur niet opnam (komt later terug),
// geen interesse, een nummer dat niet klopt, of iemand die op dit moment door een andere beller wordt gebeld.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, fmtPhone, fmtShort } from './werving.js';

const me0 = await setupPage();
const main = document.getElementById('main');
const $ = (id) => document.getElementById(id);
const TZ = 'Europe/Amsterdam';
const RECENT_DAYS = 7; // zo lang na een gesprek staat iemand niet opnieuw in de rij
const RETRY_HOURS = 2; // zo lang na "geen gehoor" of "voicemail" komt iemand vandaag opnieuw aan de beurt
const REACHED = ['beschikbaar', 'later', 'bezet', 'geen-interesse', 'bijgewerkt'];
const fine = window.matchMedia('(pointer: fine)').matches;

const NOTICE = [[0, 'Geen'], [7, '1 week'], [14, '2 weken'], [30, '1 maand'], [60, '2 maanden']];
const noticeText = (n) => ({ 0: 'Geen', 7: '1 week', 14: '2 weken', 21: '3 weken', 30: '1 maand', 60: '2 maanden' })[n] ?? '';
const RESULT_TEXT = {
  beschikbaar: 'Nu beschikbaar', later: 'Beschikbaar vanaf', bezet: 'Heeft werk', 'geen-interesse': 'Geen interesse',
  'geen-gehoor': 'Niet opgenomen', voicemail: 'Voicemail ingesproken', terugbellen: 'Terugbellen', 'onjuist-nummer': 'Nummer klopt niet',
  'niet-bereikt': 'Geen gehoor', bijgewerkt: 'Bijgewerkt',
};
// De knoppen in de belmodus (sneltoets = cijfer).
const OUTCOMES = [
  { key: '1', result: 'beschikbaar', label: 'Nu beschikbaar', group: 'ok' },
  { key: '2', result: 'later', label: 'Beschikbaar vanaf…', group: 'ok', panel: true },
  { key: '3', result: 'bezet', label: 'Heeft werk', group: 'ok', panel: true },
  { key: '4', result: 'geen-interesse', label: 'Geen interesse meer', group: 'ok' },
  { key: '5', result: 'geen-gehoor', label: 'Niet opgenomen', group: 'miss' },
  { key: '6', result: 'voicemail', label: 'Voicemail ingesproken', group: 'miss' },
  { key: '7', result: 'terugbellen', label: 'Terugbellen op…', group: 'miss', panel: true },
  { key: '8', result: 'onjuist-nummer', label: 'Nummer klopt niet', group: 'miss' },
];

// De mappen waar een afgeronde belpoging in "vliegt" (één per uitkomst), met het aantal van vandaag.
// Waar een afgeronde belpoging in "vliegt": een van de cijfertegels bovenaan.
const REACHED_OUT = ['beschikbaar', 'later', 'bezet', 'geen-interesse', 'bijgewerkt'];
const folderOf = (result) => (REACHED_OUT.includes(result) ? 'reached' : 'missed');
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let bump = null;
let panelEnter = false; // alleen het eerste openen van de keuze krijgt een animatie // map die net een vliegtuigje heeft gekregen

let items = null;
let me = { name: me0.name, username: me0.username };
let loadError = '';
let view = location.hash === '#overzicht' ? 'list' : 'call';
let filter = { q: '', f: 'todo' };
let currentId = null; // wie staat er nu in de belmodus
let forcedId = null; // gekozen vanuit het overzicht (ook als hij niet in de rij staat)
let panel = null; // open keuze: { result, available, notice, callbackAt }
let note = '';
let busy = false;
const skipped = new Set();
let toast = null; // { text, id, timer }

/* ---------- tijd ---------- */
const dayOf = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: TZ });
// Terugbelafspraak die vandaag (of eerder) valt: de map "vandaag terugbellen".
const dueToday = (d) => Boolean(d.callbackAt) && dayOf(d.callbackAt) <= today();
const today = () => dayOf(new Date());
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dayOf(d); };
const nextMonday = (weeks = 1) => { const d = new Date(); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() + (7 - wd) + (weeks - 1) * 7); return dayOf(d); };
const addMonth = () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return dayOf(d); };
const clock = (iso) => new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
function when(iso) {
  const d = dayOf(iso);
  if (d === today()) return `vandaag ${clock(iso)}`;
  if (d === addDays(-1)) return `gisteren ${clock(iso)}`;
  if (d === addDays(1)) return `morgen ${clock(iso)}`;
  return `${new Date(iso).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ })} ${clock(iso)}`;
}
const dayLabel = (s) => new Date(`${s}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
// Een tijdstip vandaag/morgen in Nederlandse tijd, als ISO.
function atClock(dayOffset, h, m = 0) {
  const day = addDays(dayOffset);
  const guess = new Date(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
  const local = new Date(guess.toLocaleString('en-US', { timeZone: TZ }));
  const utc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() - (local - utc)).toISOString();
}
const localInput = (iso) => { const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

/* ---------- kandidaat ---------- */
const nameOf = (d) => [d.first, d.last].filter(Boolean).join(' ') || 'Naamloos';
const initials = (d) => ((d.first || '').charAt(0) + (d.last || '').charAt(0)).toUpperCase() || '?';
const lastReached = (d) => (d.calls || []).find((c) => REACHED.includes(c.result));
const lastCall = (d) => (d.calls || [])[0] || (d.availCheck && d.availCheck.at ? d.availCheck : null);

function status(d) {
  if (d.availStatus === 'geen-interesse') return { key: 'geen-interesse', cls: 'kb', text: 'Geen interesse' };
  if (d.available && d.available <= today()) return { key: 'nu', cls: 'kk', text: 'Nu beschikbaar' };
  if (d.availStatus === 'bezet') return { key: 'bezet', cls: 'kp', text: d.available ? `Heeft werk tot ${fmtShort(d.available)}` : 'Heeft werk' };
  if (d.available) return { key: 'later', cls: '', text: `Vanaf ${fmtShort(d.available)}` };
  return { key: 'onbekend', cls: 'kn', text: 'Onbekend' };
}

// Waarom staat iemand (niet) in de belrij? Geeft { prio, why } of null.
function queueInfo(d) {
  const now = Date.now();
  if (d.availStatus === 'geen-interesse') return null;
  if (!d.mobile || d.badPhone) return null;
  if (d.claim && !d.claim.mine) return null;
  if (d.callbackAt) {
    const t = Date.parse(d.callbackAt);
    return t <= now + 5 * 60000 ? { prio: 0, sort: t, why: `Terugbelafspraak ${when(d.callbackAt)}` } : null;
  }
  const r = lastReached(d);
  if (r && now - Date.parse(r.at) < RECENT_DAYS * 86400000) return null;
  const l = lastCall(d);
  if (l && !REACHED.includes(l.result) && now - Date.parse(l.at) < RETRY_HOURS * 3600000) return null;
  if (!l) return { prio: 1, sort: 0, why: 'Nog nooit nagebeld' };
  return { prio: 2, sort: Date.parse(l.at), why: `Laatst gebeld ${when(l.at)}` };
}
function queue() {
  const list = [];
  for (const d of items || []) { const q = queueInfo(d); if (q) list.push({ d, ...q }); }
  list.sort((a, b) => (skipped.has(a.d.id) - skipped.has(b.d.id)) || a.prio - b.prio || a.sort - b.sort || nameOf(a.d).localeCompare(nameOf(b.d), 'nl'));
  return list;
}

function stats() {
  const t = today();
  let calls = 0; let reached = 0; let mine = 0; let cb = 0;
  for (const d of items || []) {
    for (const c of d.calls || []) {
      if (dayOf(c.at) !== t) continue;
      calls++;
      if (REACHED.includes(c.result)) reached++;
      if (c.mine) mine++;
    }
  }
  for (const d of items || []) if (dueToday(d)) cb++;
  return { cb, calls, reached, missed: calls - reached, mine, todo: queue().length, nu: (items || []).filter((d) => status(d).key === 'nu').length };
}

/* ---------- opbouw ---------- */
function shell() {
  main.innerHTML = '<div class="titlebar"><h1>Beschikbaarheid</h1>' +
      '<div class="bs-tabs" role="tablist"><button type="button" role="tab" data-view="call">Bellen</button><button type="button" role="tab" data-view="list">Overzicht</button></div></div>' +
    '<div class="bs-stats" id="bs-stats"></div>' +
    '<div id="bs-body"></div>' +
    '<div class="bs-toast" id="bs-toast" role="status" hidden></div>';
  main.querySelector('.bs-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-view]');
    if (b) setView(b.dataset.view);
  });
  $('bs-body').addEventListener('click', onClick);
  $('bs-stats').addEventListener('click', onClick);
  $('bs-body').addEventListener('input', onInput);
  $('bs-body').addEventListener('change', onInput);
  $('bs-toast').addEventListener('click', (e) => { if (e.target.closest('[data-act=undo]')) undo(); });
  document.addEventListener('keydown', onKey);
}

function setView(v) {
  view = v;
  history.replaceState(null, '', v === 'list' ? '#overzicht' : location.pathname);
  if (v === 'list') { release(); currentId = null; forcedId = null; panel = null; }
  render();
}

function renderStats() {
  const s = stats();
  const box = (n, label, cls = '') => `<div class="bs-stat ${cls}"><b>${n}</b><span>${label}</span></div>`;
  // De drie "mappen": hier vliegt een afgeronde belpoging in. Aanklikken = die kandidaten in het overzicht.
  const icon = '<svg viewBox="0 0 48 40" aria-hidden="true"><path class="back" d="M4 6a3 3 0 0 1 3-3h11l4 5h19a3 3 0 0 1 3 3v24a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Z"/><path class="paper" d="M10 9h26v14H10z"/><path class="front" d="M2 16a3 3 0 0 1 3-3h38a3 3 0 0 1 3 3l-2 19a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Z"/></svg>';
  const folder = (key, n, label, cls, title = 'Bekijk wie hier vandaag in zit') => `<button type="button" class="bs-stat bs-map ${cls}${bump === key ? ' got' : ''}" data-act="folder" data-folder="${key}" title="${title}">` +
    `<b>${n}</b><span>${label}</span>${icon}</button>`;
  const link = (key, n, label, cls) => `<button type="button" class="bs-stat bs-link ${cls}" data-act="folder" data-folder="${key}" title="Bekijk wie nu beschikbaar is"><b>${n}</b><span>${label}</span></button>`;
  $('bs-stats').innerHTML = box(s.todo, 'nog te bellen', 'hi') + box(s.calls, 'vandaag gebeld') + folder('reached', s.reached, 'gesproken', 'ok') + folder('missed', s.missed, 'niet bereikt', 'miss') +
    folder('callback', s.cb, 'vandaag terugbellen', 'cb', 'Bekijk wie je vandaag moet terugbellen') + link('nu', s.nu, 'nu beschikbaar', 'ok');
  bump = null;
}

function render() {
  for (const b of main.querySelectorAll('.bs-tabs button')) b.setAttribute('aria-selected', String(b.dataset.view === view));
  // Belmodus: precies één scherm hoog, de pagina scrolt niet. Het overzicht (lange lijst) scrolt gewoon.
  document.body.classList.toggle('bs-fit', view === 'call');
  const body = $('bs-body');
  if (loadError) { body.innerHTML = `<div class="notice">De kandidaten kunnen nu niet worden geladen. ${esc(loadError)}</div>`; return; }
  if (items === null) { body.innerHTML = '<div class="empty">Kandidaten laden…</div>'; return; }
  renderStats();
  if (view === 'list') renderList(); else renderCall();
}

/* ---------- belmodus ---------- */
function pickCurrent() {
  if (forcedId && items.some((d) => d.id === forcedId)) return forcedId;
  const q = queue();
  if (currentId && q.some((x) => x.d.id === currentId && !skipped.has(currentId))) return currentId;
  const next = q.find((x) => !skipped.has(x.d.id)) || q[0];
  return next ? next.d.id : null;
}

async function claim(id) {
  const { ok, status: st, data } = await api('/api/beschikbaarheid', { action: 'claim', id }).catch(() => ({ ok: false, data: {} }));
  if (ok || st !== 409 || forcedId === id) return true;
  const d = items.find((x) => x.id === id);
  if (d) d.claim = { by: data.by, mine: false };
  return false;
}
function release(id = currentId) {
  if (id) api('/api/beschikbaarheid', { action: 'release', id }).catch(() => {});
}

async function renderCall() {
  const id = pickCurrent();
  const body = $('bs-body');
  if (!id) {
    currentId = null;
    body.innerHTML = '<div class="bs-empty"><div class="bs-empty-icon" aria-hidden="true">✓</div><h2>Iedereen is gebeld</h2>' +
      `<p>Er staat niemand meer in de belrij. Wie vandaag niet opnam komt na ${RETRY_HOURS} uur vanzelf terug; wie gesproken is pas na ${RECENT_DAYS} dagen.</p>` +
      '<button class="btn" type="button" data-act="view-list">Naar het overzicht</button></div>';
    return;
  }
  if (id !== currentId) {
    if (currentId) release(currentId);
    currentId = id; panel = null; note = '';
    if (!(await claim(id))) { renderCall(); return; }
  }
  const d = items.find((x) => x.id === id);
  const q = queueInfo(d);
  const st = status(d);
  const phone = fmtPhone(d.mobile);
  const rest = queue().filter((x) => x.d.id !== id).length;
  const hist = (d.calls || []).slice(0, 3).map((c) => `<li><span>${esc(when(c.at))}</span><b>${esc(resultText(c))}</b><span>${esc(c.by || '')}</span>${c.note ? `<em>${esc(c.note)}</em>` : ''}</li>`).join('');
  const btn = (o) => `<button type="button" class="bs-out ${o.group}${panel && panel.result === o.result ? ' on' : ''}" data-act="out" data-result="${o.result}">` +
    `${fine ? `<kbd>${o.key}</kbd>` : ''}<span>${o.label}${o.sub ? `<small>${o.sub}</small>` : ''}</span></button>`;
  // Links de kandidaat, rechts de uitkomsten met een vaste werkruimte eronder: zo verspringt er niets en past alles op één scherm.
  body.innerHTML = `<section class="bs-call${panel ? ' has-panel' : ''}" id="bs-card"><div class="bs-left">` +
    `<div class="bs-meta"><span>${forcedId ? 'Gekozen uit het overzicht' : esc(q ? q.why : '')}</span><span>${rest ? `daarna nog ${rest}` : 'de laatste in de rij'}</span></div>` +
    (d.callbackAt ? `<div class="bs-banner">Terugbelafspraak: ${esc(when(d.callbackAt))}</div>` : '') +
    (d.claim && !d.claim.mine ? `<div class="bs-banner warn">${esc(d.claim.by)} belt deze kandidaat op dit moment.</div>` : '') +
    `<div class="bs-who"><div class="avatar" aria-hidden="true">${esc(initials(d))}</div><div class="bs-who-t"><h2>${esc(nameOf(d))}</h2>` +
      `<div class="bs-now"><span class="pill ${st.cls}">${esc(st.text)}</span>${d.notice != null ? `<span>Opzegtermijn ${esc(noticeText(d.notice))}</span>` : ''}</div></div></div>` +
    (phone
      ? `<div class="bs-phone"><span class="bs-label">Telefoonnummer</span><span class="bs-nr">${esc(phone)}</span></div>`
      : '<div class="bs-banner warn">Geen telefoonnummer bekend.</div>') +
    `<div class="bs-histbox">${hist ? `<div class="bs-q">Eerder gebeld</div><ul class="bs-hist">${hist}</ul>` : ''}</div>` +
    `<div class="bs-foot">${forcedId ? '<button type="button" class="link" data-act="unforce">Terug naar de belrij</button>' : `<button type="button" class="link" data-act="skip">Overslaan${fine ? ' <kbd>S</kbd>' : ''}</button>`}</div>` +
  '</div><div class="bs-right"><div class="bs-choose">' +
    `<div class="bs-q">Gesproken</div><div class="bs-outs">${OUTCOMES.filter((o) => o.group === 'ok').map(btn).join('')}</div>` +
    `<div class="bs-q">Niet gesproken</div><div class="bs-outs">${OUTCOMES.filter((o) => o.group === 'miss').map(btn).join('')}</div>` +
  `</div><div class="bs-work">${panel ? panelHtml(d) : '<p class="bs-pick-hint">Kies de uitkomst van het gesprek. Daarna schrijf je er een notitie bij en klik je op Voltooien.</p>'}</div>` +
  '</div></section>';
}

function chips(name, list, cur, extra = '') {
  return `<div class="bs-chips">${list.map(([v, label]) => `<button type="button" class="bs-chip${String(cur) === String(v) ? ' on' : ''}" data-act="chip" data-name="${name}" data-val="${esc(v)}">${esc(label)}</button>`).join('')}${extra}</div>`;
}
function panelHtml() {
  const p = panel;
  let inner = '';
  if (p.result === 'later' || p.result === 'bezet') {
    const days = [[nextMonday(1), `Volgende week (${dayLabel(nextMonday(1))})`], [nextMonday(2), `Over 2 weken (${dayLabel(nextMonday(2))})`], [addMonth(), `Over een maand (${dayLabel(addMonth())})`]];
    if (p.result === 'bezet') days.push(['', 'Weet niet']);
    inner = `<div class="bs-row2"><span class="bs-pq">${p.result === 'later' ? 'Beschikbaar vanaf' : 'Heeft werk tot'}</span>` +
      chips('available', days, p.available, `<input type="date" id="bs-date" class="bs-chipdate" aria-label="Andere datum" min="${today()}" value="${esc(p.available || '')}">`) + '</div>' +
      `<div class="bs-row2"><span class="bs-pq">Opzegtermijn</span>${chips('notice', NOTICE, p.notice)}</div>`;
  } else if (p.result === 'geen-gehoor') {
    inner = `<p class="bs-info">Komt <b>${esc(dayLabel(addDays(7)))}</b> vanzelf terug in de map <b>vandaag terugbellen</b>.</p>`;
  } else if (p.result === 'terugbellen') {
    const h = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: TZ }));
    const opts = [[new Date(Date.now() + 3600000).toISOString(), 'Over 1 uur']];
    if (h < 15) opts.push([atClock(0, 16), 'Vandaag 16:00']);
    opts.push([atClock(1, 10), 'Morgen 10:00'], [atClock(1, 18), 'Morgen 18:00']);
    inner = `<div class="bs-row2"><span class="bs-pq">Terugbellen</span>${chips('callbackAt', opts, p.callbackAt, `<input type="datetime-local" id="bs-dt" class="bs-chipdate" aria-label="Andere dag en tijd" value="${p.callbackAt ? esc(localInput(p.callbackAt)) : ''}">`)}</div>`;
  }
  const o = OUTCOMES.find((x) => x.result === p.result);
  const enter = panelEnter ? ' enter' : '';
  panelEnter = false;
  return `<div class="bs-panel ${o.group}${enter}"><div class="bs-chosen"><span>Uitkomst: <b>${esc(o.label.replace('…', ''))}</b></span><button type="button" class="link bs-change" data-act="close">Andere uitkomst</button></div>${inner}` +
    '<label class="bs-note"><span class="bs-pq">Notitie <i>(verplicht)</i></span>' +
    `<textarea id="bs-note" maxlength="300" placeholder="Wat is er besproken? Bijvoorbeeld: werkt nog tot maart, liever na 17:00 bellen.">${esc(note)}</textarea></label>` +
    '<div class="bs-acts"><span class="bs-msg msg bad" id="bs-msg" role="alert"></span>' +
    `<button type="button" class="btn" data-act="close">Annuleer</button><button type="button" class="btn primary bs-done" data-act="save">Voltooien${fine ? ' <kbd>↵</kbd>' : ''}</button></div></div>`;
}

const resultText = (c) => (c.result === 'later' && c.available ? `Vanaf ${fmtShort(c.available)}` : c.result === 'bezet' && c.available ? `Heeft werk tot ${fmtShort(c.available)}` : c.result === 'terugbellen' && c.callbackAt ? `Terugbellen ${when(c.callbackAt)}` : RESULT_TEXT[c.result] || c.result);

/* ---------- overzicht ---------- */
const FILTERS = [['todo', 'In de belrij'], ['callback', 'Terugbelplanning (per dag)'], ['today', 'Vandaag gebeld'], ['nu', 'Nu beschikbaar'], ['later', 'Later beschikbaar'],
  ['bezet', 'Heeft werk'], ['onbekend', 'Beschikbaarheid onbekend'], ['geen-interesse', 'Geen interesse'], ['nonr', 'Geen of verkeerd nummer'], ['', 'Iedereen'],
  ['r:reached', 'Vandaag gesproken'], ['r:missed', 'Vandaag niet bereikt'], ['cb:today', 'Vandaag terugbellen']];
function listMatch(d) {
  const terms = filter.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${nameOf(d)} ${d.mobile} ${String(d.mobile).replace(/\D/g, '')}`.toLowerCase();
  if (!terms.every((t) => hay.includes(t))) return false;
  switch (filter.f) {
    case 'todo': return Boolean(queueInfo(d));
    case 'callback': return Boolean(d.callbackAt);
    case 'cb:today': return dueToday(d);
    case 'today': return (d.calls || []).some((c) => dayOf(c.at) === today());
    case 'nonr': return !d.mobile || d.badPhone;
    case '': return true;
    default:
      if (filter.f.startsWith('r:')) return (d.calls || []).some((c) => dayOf(c.at) === today() && folderOf(c.result) === filter.f.slice(2));
      return status(d).key === filter.f;
  }
}
function renderList() {
  const body = $('bs-body');
  if (!$('bs-q')) {
    body.innerHTML = '<div class="toolbar"><input type="search" id="bs-q" class="searchbox" placeholder="Zoek op naam of telefoonnummer…" aria-label="Zoeken" autocomplete="off">' +
      `<div class="filters"><select id="bs-f" aria-label="Toon">${FILTERS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><span class="count" id="bs-count"></span></div></div><div id="bs-rows"></div>`;
    $('bs-q').value = filter.q; $('bs-f').value = filter.f;
  }
  const rows = items.filter(listMatch);
  if (filter.f === 'todo') { const order = new Map(queue().map((x, i) => [x.d.id, i])); rows.sort((a, b) => order.get(a.id) - order.get(b.id)); }
  else if (filter.f === 'callback' || filter.f === 'cb:today') rows.sort((a, b) => a.callbackAt.localeCompare(b.callbackAt));
  else rows.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'nl'));
  $('bs-count').textContent = `${rows.length} ${rows.length === 1 ? 'kandidaat' : 'kandidaten'}`;
  const shown = rows.slice(0, 300);
  $('bs-rows').innerHTML = rows.length
    ? `<div class="bs-rows">${filter.f === 'callback' ? byDay(shown, rows) : shown.map(rowHtml).join('')}</div>${rows.length > shown.length ? `<p class="empty">En nog ${rows.length - shown.length}. Zoek op naam om iemand te vinden.</p>` : ''}`
    : '<div class="empty">Niemand gevonden.</div>';
}
// Terugbelplanning: per dag een kopje met het aantal, zodat je ziet wie er bijvoorbeeld volgende zaterdag aan de beurt is.
function byDay(shown, all) {
  const t = today();
  const keyOf = (d) => (dayOf(d.callbackAt) < t ? 'late' : dayOf(d.callbackAt));
  const counts = new Map();
  for (const d of all) counts.set(keyOf(d), (counts.get(keyOf(d)) || 0) + 1);
  const title = (k) => (k === 'late' ? 'Nog niet teruggebeld (datum is voorbij)' : k === t ? 'Vandaag' : k === addDays(1) ? 'Morgen'
    : new Date(`${k}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }));
  let html = ''; let last = null;
  for (const d of shown) {
    const k = keyOf(d);
    if (k !== last) { const n = counts.get(k); html += `<div class="bs-day${k === 'late' ? ' late' : ''}"><b>${esc(title(k))}</b><span>${n} ${n === 1 ? 'kandidaat' : 'kandidaten'}</span></div>`; last = k; }
    html += rowHtml(d);
  }
  return html;
}
function rowHtml(d) {
  const st = status(d);
  const l = lastCall(d);
  const phone = fmtPhone(d.mobile);
  const sub = d.callbackAt ? `Terugbellen ${when(d.callbackAt)}` : l ? `${resultText(l)} · ${when(l.at)}${l.by ? ` · ${l.by}` : ''}` : 'Nog nooit nagebeld';
  return `<div class="bs-row"><div class="avatar sm" aria-hidden="true">${esc(initials(d))}</div>` +
    `<div class="bs-row-t"><b>${esc(nameOf(d))}</b><span>${phone ? esc(phone) : '<i>Geen nummer</i>'}${d.badPhone ? ' · <i>klopt niet</i>' : ''}</span><span class="sub">${esc(sub)}</span></div>` +
    `<span class="pill ${st.cls}">${esc(st.text)}</span>` +
    `<button type="button" class="btn small" data-act="callnow" data-id="${esc(d.id)}">Openen</button></div>`;
}

/* ---------- acties ---------- */
function onInput(e) {
  const t = e.target;
  if (t.id === 'bs-q') { if (e.type === 'input' && filter.q !== t.value) { filter.q = t.value; renderList(); } }
  else if (t.id === 'bs-f') { if (filter.f !== t.value) { filter.f = t.value; renderList(); } }
  else if (t.id === 'bs-note') note = t.value;
  else if (t.id === 'bs-date' && panel) { panel.available = t.value; markChips('available', t.value); }
  else if (t.id === 'bs-dt' && panel) { panel.callbackAt = t.value ? new Date(t.value).toISOString() : ''; markChips('callbackAt', panel.callbackAt); }
}
function markChips(name, val) {
  for (const c of main.querySelectorAll(`.bs-chip[data-name="${name}"]`)) c.classList.toggle('on', c.dataset.val === String(val));
}

async function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'out') return choose(b.dataset.result);
  if (act === 'chip' && panel) {
    const v = b.dataset.val;
    if (b.dataset.name === 'notice') panel.notice = panel.notice === Number(v) ? null : Number(v);
    else panel[b.dataset.name] = v;
    if (b.dataset.name === 'available' && $('bs-date')) $('bs-date').value = v;
    if (b.dataset.name === 'callbackAt' && $('bs-dt')) $('bs-dt').value = localInput(v);
    markChips(b.dataset.name, b.dataset.name === 'notice' ? (panel.notice ?? '') : v);
    return;
  }
  if (act === 'save') return save();
  if (act === 'close') { panel = null; renderCall(); return; }
  if (act === 'skip') { skipped.add(currentId); release(); renderCall(); return; }
  if (act === 'unforce') { release(); forcedId = null; currentId = null; renderCall(); return; }
  if (act === 'view-list') { setView('list'); return; }
  if (act === 'folder') { const k = b.dataset.folder; filter = { q: '', f: k === 'nu' ? 'nu' : k === 'callback' ? 'cb:today' : `r:${k}` }; setView('list'); if ($('bs-f')) $('bs-f').value = filter.f; renderList(); return; }
  if (act === 'callnow') { forcedId = b.dataset.id; currentId = null; setView('call'); window.scrollTo(0, 0); return; }

}

function choose(result) {
  const o = OUTCOMES.find((x) => x.result === result);
  if (!o || busy) return;
  const d = items.find((x) => x.id === currentId);
  const keep = panel && panel.result === result ? panel : null;
  panelEnter = !panel;
  panel = keep || { result, available: result === 'later' && d.available > today() ? d.available : '', notice: d.notice ?? null, callbackAt: '' };
  renderCall();
  if (!o.panel) $('bs-note')?.focus({ preventScroll: true });
}

async function save() {
  if (busy || !panel || !currentId) return;
  const msg = $('bs-msg');
  if (panel.result === 'later' && !panel.available) { msg.textContent = 'Kies vanaf wanneer de kandidaat kan beginnen.'; return; }
  if (panel.result === 'terugbellen' && !panel.callbackAt) { msg.textContent = 'Kies wanneer je terugbelt.'; return; }
  if (note.trim().length < 2) { msg.textContent = 'Schrijf er eerst een korte notitie bij.'; $('bs-note').focus(); return; }
  busy = true;
  for (const x of main.querySelectorAll('.bs-call button')) x.disabled = true;
  const id = currentId;
  const body = { id, result: panel.result, note, available: panel.available || '', callbackAt: panel.callbackAt || '' };
  if (panel.notice != null) body.notice = panel.notice;
  const { ok, data } = await api('/api/beschikbaarheid', body, 'PUT').catch(() => ({ ok: false, data: {} }));
  busy = false;
  if (!ok) {
    for (const x of main.querySelectorAll('.bs-call button')) x.disabled = false;
    $('bs-msg').textContent = data.error || 'Opslaan lukt nu niet. Probeer het nog eens.';
    return;
  }
  replace(data.item);
  const label = `${nameOf(data.item)}: ${resultText(data.item.calls[0])}`;
  const result = folderOf(panel.result);
  panel = null; note = ''; forcedId = null; currentId = null; skipped.delete(id);
  busy = true;
  await flyAway(result).catch(() => {});
  busy = false;
  bump = result;
  showToast(label, id);
  render();
}

/* ---------- de kaart vouwt zich tot een papieren vliegtuigje en vliegt in de map ---------- */
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function flyAway(result) {
  const card = $('bs-card');
  const folder = main.querySelector(`.bs-stat[data-folder="${result}"]`);
  if (!card || !folder || calm || !Element.prototype.animate) return;
  const r = card.getBoundingClientRect();
  const W = 150; const H = 96;
  const vis = { top: Math.max(r.top, 8), bottom: Math.min(r.bottom, innerHeight - 8) };
  const cx = r.left + r.width / 2; const cy = (vis.top + vis.bottom) / 2;
  const plane = document.createElement('div');
  plane.className = `bs-plane ${result === 'missed' ? 'miss' : 'ok'}`;
  plane.innerHTML = '<div class="bs-sheet"></div>';
  Object.assign(plane.style, { left: `${r.left}px`, top: `${vis.top}px`, width: `${r.width}px`, height: `${vis.bottom - vis.top}px` });
  document.body.append(plane);
  card.style.visibility = 'hidden';
  // 1. Opvouwen: eerst dubbel (naar je toe kantelen), dan de punten naar binnen tot een vliegtuigje.
  const rect = 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 50%)';
  const half = 'polygon(0% 0%, 100% 20%, 100% 80%, 0% 100%, 0% 50%)';
  const shape = 'polygon(0% 0%, 100% 50%, 100% 50%, 0% 100%, 26% 50%)';
  const fold = [
    plane.animate([
      { left: `${r.left}px`, top: `${vis.top}px`, width: `${r.width}px`, height: `${vis.bottom - vis.top}px`, transform: 'perspective(900px) rotateX(0deg)' },
      { offset: 0.4, left: `${r.left + r.width * 0.1}px`, top: `${cy - 90}px`, width: `${r.width * 0.8}px`, height: '180px', transform: 'perspective(900px) rotateX(38deg)' },
      { left: `${cx - W / 2}px`, top: `${cy - H / 2}px`, width: `${W}px`, height: `${H}px`, transform: 'perspective(900px) rotateX(0deg) rotate(-6deg)' },
    ], { duration: 620, easing: 'cubic-bezier(.6, 0, .3, 1)', fill: 'forwards' }),
    plane.firstChild.animate([{ clipPath: rect }, { offset: 0.4, clipPath: half }, { clipPath: shape }], { duration: 620, easing: 'cubic-bezier(.6, 0, .3, 1)', fill: 'forwards' }),
  ];
  // Staat de map buiten beeld? Dan rustig terug naar boven terwijl er gevouwen wordt.
  const fr0 = folder.getBoundingClientRect();
  if (fr0.top < 0 || fr0.bottom > innerHeight) window.scrollBy({ top: fr0.top - 90, behavior: 'smooth' });
  await Promise.all(fold.map((a) => a.finished));
  fold[0].commitStyles(); fold[0].cancel();
  await wait(60);
  // 2. Vliegen: in een boog naar de map, die even opengaat.
  const f = folder.getBoundingClientRect();
  folder.classList.add('open');
  const dx = f.left + f.width / 2 - cx; const dy = f.top + f.height * 0.45 - cy;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const lift = Math.min(160, 60 + Math.abs(dx) * 0.15);
  const fly = plane.animate([
    { transform: 'translate(0, 0) rotate(-6deg) scale(1)', opacity: 1 },
    { offset: 0.15, transform: `translate(${-dx * 0.04}px, ${-dy * 0.04 + 8}px) rotate(${ang * 0.2 - 10}deg) scale(1)` },
    { offset: 0.55, transform: `translate(${dx * 0.5}px, ${dy * 0.5 - lift}px) rotate(${ang * 0.7}deg) scale(.7)`, opacity: 1 },
    { offset: 0.9, transform: `translate(${dx * 0.97}px, ${dy * 0.97}px) rotate(${ang}deg) scale(.32)`, opacity: 1 },
    { transform: `translate(${dx}px, ${dy + 10}px) rotate(${ang}deg) scale(.15)`, opacity: 0 },
  ], { duration: 900, easing: 'cubic-bezier(.4, 0, .25, 1)', fill: 'forwards' });
  await fly.finished;
  plane.remove();
  folder.classList.remove('open');
}

async function undo() {
  if (!toast) return;
  const id = toast.id;
  hideToast();
  const { ok, data } = await api('/api/beschikbaarheid', { action: 'undo', id }).catch(() => ({ ok: false, data: {} }));
  if (!ok) { showToast(data.error || 'Ongedaan maken lukt niet.', null); return; }
  replace(data.item);
  if (view === 'call') { release(); forcedId = id; currentId = null; }
  render();
}

function replace(item) {
  const i = items.findIndex((x) => x.id === item.id);
  if (i >= 0) items[i] = item;
}
function showToast(text, id) {
  hideToast();
  const el = $('bs-toast');
  el.innerHTML = `<span>${esc(text)}</span>${id ? '<button type="button" class="link" data-act="undo">Ongedaan maken</button>' : ''}`;
  el.hidden = false;
  toast = { id, timer: setTimeout(hideToast, 12000) };
}
function hideToast() {
  if (toast) clearTimeout(toast.timer);
  toast = null;
  $('bs-toast').hidden = true;
}

function onKey(e) {
  if (view !== 'call' || e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (e.key === 'Escape' && panel) { panel = null; renderCall(); return; }
  if (e.key === 'Enter' && panel && !e.shiftKey && !/^(BUTTON|A)$/.test(document.activeElement?.tagName)) { e.preventDefault(); save(); return; }
  if (typing) return;
  const o = OUTCOMES.find((x) => x.key === e.key);
  if (o && currentId) { e.preventDefault(); choose(o.result); return; }
  if ((e.key === 's' || e.key === 'S') && currentId && !forcedId) { skipped.add(currentId); release(); renderCall(); }
}

/* ---------- laden (en elke 45 seconden bijwerken, voor wat andere bellers doen) ---------- */
async function load() {
  const { ok, data } = await api('/api/beschikbaarheid').catch(() => ({ ok: false, data: {} }));
  if (!ok) { if (items === null) loadError = data.error || ''; return; }
  items = data.items || [];
  if (data.me) me = data.me;
}

shell();
render();
await load();
render();
setInterval(async () => {
  if (busy || panel || document.hidden) return;
  await load();
  if (view === 'list') renderList(); else if (!panel) renderStats();
}, 45000);
