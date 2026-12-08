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
  'geen-gehoor': 'Geen gehoor', voicemail: 'Voicemail ingesproken', terugbellen: 'Terugbellen', 'onjuist-nummer': 'Nummer klopt niet',
  'niet-bereikt': 'Geen gehoor', bijgewerkt: 'Bijgewerkt',
};
// De knoppen in de belmodus (sneltoets = cijfer).
const OUTCOMES = [
  { key: '1', result: 'beschikbaar', label: 'Nu beschikbaar', group: 'ok' },
  { key: '2', result: 'later', label: 'Beschikbaar vanaf…', group: 'ok', panel: true },
  { key: '3', result: 'bezet', label: 'Heeft werk', group: 'ok', panel: true },
  { key: '4', result: 'geen-interesse', label: 'Geen interesse meer', group: 'ok' },
  { key: '5', result: 'geen-gehoor', label: 'Geen gehoor', group: 'miss' },
  { key: '6', result: 'voicemail', label: 'Voicemail ingesproken', group: 'miss' },
  { key: '7', result: 'terugbellen', label: 'Terugbellen op…', group: 'miss', panel: true },
  { key: '8', result: 'onjuist-nummer', label: 'Nummer klopt niet', group: 'miss' },
];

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
  let calls = 0; let reached = 0; let mine = 0;
  for (const d of items || []) {
    for (const c of d.calls || []) {
      if (dayOf(c.at) !== t) continue;
      calls++;
      if (REACHED.includes(c.result)) reached++;
      if (c.mine) mine++;
    }
  }
  return { calls, reached, missed: calls - reached, mine, todo: queue().length, nu: (items || []).filter((d) => status(d).key === 'nu').length };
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
  $('bs-stats').innerHTML = box(s.todo, 'nog te bellen', 'hi') + box(s.calls, 'vandaag gebeld') + box(s.reached, 'gesproken', 'ok') + box(s.missed, 'niet bereikt') +
    box(s.mine, 'door jou') + box(s.nu, 'nu beschikbaar', 'ok');
}

function render() {
  for (const b of main.querySelectorAll('.bs-tabs button')) b.setAttribute('aria-selected', String(b.dataset.view === view));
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
  const tel = phone.replace(/\s/g, '');
  const rest = queue().filter((x) => x.d.id !== id).length;
  const hist = (d.calls || []).slice(0, 3).map((c) => `<li><span>${esc(when(c.at))}</span><b>${esc(resultText(c))}</b><span>${esc(c.by || '')}</span>${c.note ? `<em>${esc(c.note)}</em>` : ''}</li>`).join('');
  const btn = (o) => `<button type="button" class="bs-out ${o.group}${panel && panel.result === o.result ? ' on' : ''}" data-act="out" data-result="${o.result}">` +
    `${fine ? `<kbd>${o.key}</kbd>` : ''}<span>${o.label}</span></button>`;
  body.innerHTML = '<section class="bs-call">' +
    `<div class="bs-meta"><span>${forcedId ? 'Gekozen uit het overzicht' : esc(q ? q.why : '')}</span><span>${rest ? `daarna nog ${rest}` : 'de laatste in de rij'}</span></div>` +
    (d.callbackAt ? `<div class="bs-banner">Terugbelafspraak: ${esc(when(d.callbackAt))}</div>` : '') +
    (d.claim && !d.claim.mine ? `<div class="bs-banner warn">${esc(d.claim.by)} belt deze kandidaat op dit moment.</div>` : '') +
    `<div class="bs-who"><div class="avatar" aria-hidden="true">${esc(initials(d))}</div><div class="bs-who-t"><h2>${esc(nameOf(d))}</h2>` +
      `<div class="bs-now"><span class="pill ${st.cls}">${esc(st.text)}</span>${d.notice != null ? `<span>Opzegtermijn ${esc(noticeText(d.notice))}</span>` : ''}</div></div></div>` +
    (phone
      ? `<div class="bs-phone"><a class="bs-dial" href="tel:${esc(tel)}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>` +
        `<span>${esc(phone)}</span></a><button type="button" class="btn" data-act="copy" data-tel="${esc(phone)}">Kopieer</button></div>`
      : '<div class="bs-banner warn">Geen telefoonnummer bekend.</div>') +
    (hist ? `<ul class="bs-hist">${hist}</ul>` : '') +
    `<div class="bs-q">Gesproken</div><div class="bs-outs">${OUTCOMES.filter((o) => o.group === 'ok').map(btn).join('')}</div>` +
    `<div class="bs-q">Niet gesproken</div><div class="bs-outs">${OUTCOMES.filter((o) => o.group === 'miss').map(btn).join('')}</div>` +
    (panel ? panelHtml(d) : '') +
    `<label class="bs-note"><span>Notitie (mag leeg)</span><input type="text" id="bs-note" maxlength="300" autocomplete="off" placeholder="Bijvoorbeeld: liever na 17:00 bellen" value="${esc(note)}"></label>` +
    '<div class="bs-msg msg bad" id="bs-msg" role="alert"></div>' +
    `<div class="bs-foot">${forcedId ? '<button type="button" class="link" data-act="unforce">Terug naar de belrij</button>' : `<button type="button" class="link" data-act="skip">Overslaan${fine ? ' <kbd>S</kbd>' : ''}</button>`}</div>` +
  '</section>';
}

function chips(name, list, cur) {
  return `<div class="bs-chips">${list.map(([v, label]) => `<button type="button" class="bs-chip${String(cur) === String(v) ? ' on' : ''}" data-act="chip" data-name="${name}" data-val="${esc(v)}">${esc(label)}</button>`).join('')}</div>`;
}
function panelHtml() {
  const p = panel;
  let inner = '';
  if (p.result === 'later' || p.result === 'bezet') {
    const days = [[nextMonday(1), `Volgende week (${dayLabel(nextMonday(1))})`], [nextMonday(2), `Over 2 weken (${dayLabel(nextMonday(2))})`], [addMonth(), `Over een maand (${dayLabel(addMonth())})`]];
    if (p.result === 'bezet') days.push(['', 'Weet niet']);
    inner = `<div class="bs-pq">${p.result === 'later' ? 'Vanaf wanneer kan de kandidaat beginnen?' : 'Tot wanneer heeft de kandidaat werk?'}</div>` +
      chips('available', days, p.available) +
      `<label class="bs-pick"><span>Of kies een datum</span><input type="date" id="bs-date" min="${today()}" value="${esc(p.available || '')}"></label>` +
      '<div class="bs-pq">Opzegtermijn (mag leeg)</div>' + chips('notice', NOTICE, p.notice);
  } else if (p.result === 'terugbellen') {
    const h = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: TZ }));
    const opts = [[new Date(Date.now() + 3600000).toISOString(), 'Over 1 uur']];
    if (h < 15) opts.push([atClock(0, 16), 'Vandaag 16:00']);
    opts.push([atClock(1, 10), 'Morgen 10:00'], [atClock(1, 18), 'Morgen 18:00']);
    inner = '<div class="bs-pq">Wanneer bel je terug?</div>' + chips('callbackAt', opts, p.callbackAt) +
      `<label class="bs-pick"><span>Of kies dag en tijd</span><input type="datetime-local" id="bs-dt" value="${p.callbackAt ? esc(localInput(p.callbackAt)) : ''}"></label>`;
  }
  return `<div class="bs-panel">${inner}<div class="bs-acts"><button type="button" class="btn primary" data-act="save">Opslaan en volgende</button><button type="button" class="btn" data-act="close">Annuleer</button></div></div>`;
}
const resultText = (c) => (c.result === 'later' && c.available ? `Vanaf ${fmtShort(c.available)}` : c.result === 'bezet' && c.available ? `Heeft werk tot ${fmtShort(c.available)}` : c.result === 'terugbellen' && c.callbackAt ? `Terugbellen ${when(c.callbackAt)}` : RESULT_TEXT[c.result] || c.result);

/* ---------- overzicht ---------- */
const FILTERS = [['todo', 'In de belrij'], ['callback', 'Terugbelafspraak'], ['today', 'Vandaag gebeld'], ['nu', 'Nu beschikbaar'], ['later', 'Later beschikbaar'],
  ['bezet', 'Heeft werk'], ['onbekend', 'Beschikbaarheid onbekend'], ['geen-interesse', 'Geen interesse'], ['nonr', 'Geen of verkeerd nummer'], ['', 'Iedereen']];
function listMatch(d) {
  const terms = filter.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${nameOf(d)} ${d.mobile} ${String(d.mobile).replace(/\D/g, '')}`.toLowerCase();
  if (!terms.every((t) => hay.includes(t))) return false;
  switch (filter.f) {
    case 'todo': return Boolean(queueInfo(d));
    case 'callback': return Boolean(d.callbackAt);
    case 'today': return (d.calls || []).some((c) => dayOf(c.at) === today());
    case 'nonr': return !d.mobile || d.badPhone;
    case '': return true;
    default: return status(d).key === filter.f;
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
  else if (filter.f === 'callback') rows.sort((a, b) => a.callbackAt.localeCompare(b.callbackAt));
  else rows.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'nl'));
  $('bs-count').textContent = `${rows.length} ${rows.length === 1 ? 'kandidaat' : 'kandidaten'}`;
  const shown = rows.slice(0, 300);
  $('bs-rows').innerHTML = rows.length
    ? `<div class="bs-rows">${shown.map(rowHtml).join('')}</div>${rows.length > shown.length ? `<p class="empty">En nog ${rows.length - shown.length}. Zoek op naam om iemand te vinden.</p>` : ''}`
    : '<div class="empty">Niemand gevonden.</div>';
}
function rowHtml(d) {
  const st = status(d);
  const l = lastCall(d);
  const phone = fmtPhone(d.mobile);
  const sub = d.callbackAt ? `Terugbellen ${when(d.callbackAt)}` : l ? `${resultText(l)} · ${when(l.at)}${l.by ? ` · ${l.by}` : ''}` : 'Nog nooit nagebeld';
  return `<div class="bs-row"><div class="avatar sm" aria-hidden="true">${esc(initials(d))}</div>` +
    `<div class="bs-row-t"><b>${esc(nameOf(d))}</b><span>${phone ? esc(phone) : '<i>Geen nummer</i>'}${d.badPhone ? ' · <i>klopt niet</i>' : ''}</span><span class="sub">${esc(sub)}</span></div>` +
    `<span class="pill ${st.cls}">${esc(st.text)}</span>` +
    `<button type="button" class="btn small" data-act="callnow" data-id="${esc(d.id)}">Bellen</button></div>`;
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
  if (act === 'callnow') { forcedId = b.dataset.id; currentId = null; setView('call'); window.scrollTo(0, 0); return; }
  if (act === 'copy') {
    try { await navigator.clipboard.writeText(b.dataset.tel); b.textContent = 'Gekopieerd'; } catch { b.textContent = b.dataset.tel; }
    setTimeout(() => { b.textContent = 'Kopieer'; }, 1500);
  }
}

function choose(result) {
  const o = OUTCOMES.find((x) => x.result === result);
  if (!o || busy) return;
  if (!o.panel) { panel = { result }; save(); return; }
  const d = items.find((x) => x.id === currentId);
  panel = { result, available: result === 'later' && d.available > today() ? d.available : '', notice: d.notice ?? null, callbackAt: '' };
  renderCall();
  main.querySelector('.bs-panel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

async function save() {
  if (busy || !panel || !currentId) return;
  const msg = $('bs-msg');
  if (panel.result === 'later' && !panel.available) { msg.textContent = 'Kies vanaf wanneer de kandidaat kan beginnen.'; return; }
  if (panel.result === 'terugbellen' && !panel.callbackAt) { msg.textContent = 'Kies wanneer je terugbelt.'; return; }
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
  panel = null; note = ''; forcedId = null; currentId = null; skipped.delete(id);
  showToast(label, id);
  render();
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
  if (e.key === 'Enter' && panel && document.activeElement?.id !== 'bs-note') { e.preventDefault(); save(); return; }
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
