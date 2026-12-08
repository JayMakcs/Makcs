// Kanalen → Zoom: geplande meetings, opnames en transcripten uit het Zoom-account.
// Een meeting kan aan een kandidaat worden gekoppeld; die staat dan bij de kandidaat onder "Intake".
// De server (lib/api/zoom.js) praat met Zoom; de sleutels blijven daar. Koppelen met Zoom kan alleen een beheerder.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, $, fmtStamp } from './werving.js';
import { el, whenText, linkBox, actions, loadCandidates, candName } from './zoomui.js';

await setupPage();

const main = $('main');
let cands = [];
const plan = { email: '', start: '', minutes: 30, busy: false, msg: '', bad: false, link: '' };
const st = { connected: null, canManage: false, items: [], syncedAt: null, error: '', busy: false, tab: 'opnames', q: '', only: false, note: '', noteBad: false };
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const noteHtml = () => (st.note ? `<p class="rp-msg${st.noteBad ? ' bad' : ' good'}">${esc(st.note)}</p>` : '');
const head = (btns = '') => `<p class="crumb">Kanalen</p><div class="titlebar"><h1>Zoom</h1>${btns}</div>`;

function render() {
  if (st.connected === null) { main.innerHTML = `${head()}<p class="lead">Laden…</p>`; return; }
  if (!st.connected) { renderConnect(); return; }
  const stamp = st.syncedAt ? `Bijgewerkt ${fmtStamp(st.syncedAt)}` : '';
  const past = st.items.filter((m) => m.kind !== 'gepland');
  const planned = st.items.filter((m) => m.kind === 'gepland');
  const linked = st.items.filter((m) => m.candidate).length;
  main.innerHTML = head(`<div class="rpbtns"><span class="rp-stamp">${esc(stamp)}</span>` +
      `<button type="button" class="btn" id="zm-refresh" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Laden…' : 'Verversen'}</button></div>`) +
    '<p class="lead">Meetings, opnames en transcripten uit Zoom. Koppel een meeting aan een kandidaat: dan staat hij bij die kandidaat onder <b>Intake</b>.</p>' +
    (st.error ? `<p class="rp-msg bad">${esc(st.error)}</p>` : '') + noteHtml() +
    planHtml() +
    '<div class="zm-bar">' +
      `<div class="rpseg" role="group" aria-label="Weergave"><button type="button" data-tab="opnames" aria-pressed="${st.tab === 'opnames'}">Opnames en meetings <span class="zm-n">${past.length}</span></button>` +
      `<button type="button" data-tab="gepland" aria-pressed="${st.tab === 'gepland'}">Gepland <span class="zm-n">${planned.length}</span></button></div>` +
      `<input type="search" id="zm-q" placeholder="Zoek op onderwerp of host…" value="${esc(st.q)}" aria-label="Zoek meeting">` +
      `<label class="chk zm-only"><input type="checkbox" id="zm-only"${st.only ? ' checked' : ''}> Alleen niet gekoppeld</label>` +
    '</div>' +
    '<ul class="zm-list" id="zm-list"></ul>' +
    `<p class="rp-foot">${linked} van ${st.items.length} meetings gekoppeld aan een kandidaat.` +
      (st.canManage ? ' · <button type="button" class="link" id="zm-off">Koppeling met Zoom verwijderen</button>' : '') + '</p>';
  drawList();
  wirePlan();
  $('zm-refresh').addEventListener('click', () => load(true));
  main.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; render(); }));
  $('zm-q').addEventListener('input', (e) => { st.q = e.target.value; drawList(); });
  $('zm-only').addEventListener('change', (e) => { st.only = e.target.checked; drawList(); });
  const off = $('zm-off');
  if (off) off.addEventListener('click', disconnect);
}

function drawList() {
  const words = norm(st.q).split(/\s+/).filter(Boolean);
  let list = st.items.filter((m) => (st.tab === 'gepland' ? m.kind === 'gepland' : m.kind !== 'gepland'))
    .filter((m) => !st.only || !m.candidate)
    .filter((m) => words.every((w) => norm(`${m.topic} ${m.host}`).includes(w)));
  if (st.tab === 'gepland') list = list.slice().sort((a, b) => a.start.localeCompare(b.start));
  const ul = $('zm-list');
  if (!list.length) {
    const empty = st.items.length ? 'Geen meetings gevonden.' : st.tab === 'gepland' ? 'Er staan geen meetings gepland.' : 'Nog geen opnames of meetings.';
    ul.replaceChildren(el('li', { className: 'zm-empty' }, empty));
    return;
  }
  ul.replaceChildren(...list.map(item));
}

function item(m) {
  const li = el('li', { className: 'zm-item' });
  const top = el('div', { className: 'zm-top' });
  top.append(el('span', { className: 'zm-when' }, whenText(m)));
  const badge = m.kind === 'gepland' ? 'Gepland' : m.kind === 'opname' ? 'Opname' : 'Geweest';
  top.append(el('span', { className: `pill zm-kind ${m.kind}` }, badge));
  if (m.hasTranscript) top.append(el('span', { className: 'pill zm-kind tx' }, 'Transcript'));
  li.append(top, el('strong', { className: 'zm-topic' }, m.topic || 'Zoom-meeting'));
  const sub = [m.host && `Host: ${m.host}`, m.minutes ? `${m.minutes} min` : ''].filter(Boolean).join(' · ');
  if (sub) li.append(el('p', { className: 'zm-sub' }, sub));
  const acts = actions(m);
  if (acts.childNodes.length) li.append(acts);
  li.append(linkBox(m, () => { if (st.only) drawList(); render(); }));
  return li;
}


/* ---------- videocall plannen: alleen e-mail en tijd ---------- */
const pad = (n) => String(n).padStart(2, '0');
const localIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
function nextSlot() { const d = new Date(Date.now() + 60 * 60_000); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0); return localIso(d); }
const candByEmail = (e) => cands.find((c) => String(c.email || '').trim().toLowerCase() === String(e || '').trim().toLowerCase());

function planHtml() {
  if (!plan.start) plan.start = nextSlot();
  const emails = cands.filter((c) => c.email).map((c) => `<option value="${esc(String(c.email).trim())}">${esc(candName(c))}</option>`).join('');
  return '<section class="pcard zm-plan"><h2>Videocall plannen</h2>' +
    '<form id="zm-plan" class="zm-plan-form" autocomplete="off">' +
      `<div class="zm-f-mail"><label for="zm-mail">E-mailadres</label><input type="email" id="zm-mail" list="zm-mails" required placeholder="naam@voorbeeld.nl" value="${esc(plan.email)}"><datalist id="zm-mails">${emails}</datalist></div>` +
      `<div><label for="zm-when">Datum en tijd</label><input type="datetime-local" id="zm-when" required step="300" value="${esc(plan.start)}"></div>` +
      `<div><label for="zm-dur">Duur</label><select id="zm-dur">${[15, 30, 45, 60, 90].map((m) => `<option value="${m}"${m === plan.minutes ? ' selected' : ''}>${m} min</option>`).join('')}</select></div>` +
      `<div class="zm-f-go"><button type="submit" class="btn primary" id="zm-go"${plan.busy ? ' disabled' : ''}>${plan.busy ? 'Plannen…' : 'Plannen en uitnodigen'}</button></div>` +
    '</form>' +
    `<p class="zm-who" id="zm-who"></p>` +
    (plan.msg ? `<p class="rp-msg${plan.bad ? ' bad' : ' good'}">${esc(plan.msg)}${plan.link ? ` <a href="${esc(plan.link)}">Naar de kandidaat</a>` : ''}</p>` : '') +
    '</section>';
}
function showWho() {
  const w = $('zm-who'); if (!w) return;
  const e = $('zm-mail').value.trim();
  const c = e ? candByEmail(e) : null;
  w.className = `zm-who${c ? ' hit' : ''}`;
  w.textContent = !e ? 'De uitnodiging gaat naar dit e-mailadres; de call komt meteen bij de kandidaat met dit adres onder Intake.'
    : c ? `Kandidaat: ${candName(c)}${c.title ? ` · ${c.title}` : ''} — de call komt bij deze kandidaat onder Intake.`
      : 'Geen kandidaat met dit e-mailadres: de uitnodiging gaat wel de deur uit, maar de call wordt nergens gekoppeld.';
}
function wirePlan() {
  const f = $('zm-plan'); if (!f) return;
  $('zm-mail').addEventListener('input', (e) => { plan.email = e.target.value; showWho(); });
  $('zm-when').addEventListener('input', (e) => { plan.start = e.target.value; });
  $('zm-dur').addEventListener('change', (e) => { plan.minutes = Number(e.target.value); });
  showWho();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    Object.assign(plan, { email: $('zm-mail').value.trim(), start: $('zm-when').value, minutes: Number($('zm-dur').value), busy: true, msg: '', link: '' });
    render();
    const { ok, data } = await api('/api/zoom', { action: 'schedule', email: plan.email, start: plan.start, minutes: plan.minutes }).catch(() => ({ ok: false, data: {} }));
    plan.busy = false;
    if (!ok) { Object.assign(plan, { msg: data.error || 'Plannen lukt nu niet.', bad: true }); render(); return; }
    const when = whenText(data.item);
    const who = data.candidate ? ` met ${data.candidate.name}` : '';
    const mail = data.mailed ? ` De uitnodiging is gemaild naar ${plan.email}.`
      : ` Let op: de uitnodiging is niet gemaild (${data.mailError}). Stuur de link zelf: ${data.item.join}`;
    const linked = data.candidate ? ' Staat bij de kandidaat onder Intake.' : '';
    Object.assign(plan, { msg: `Videocall gepland${who}: ${when}.${mail}${linked}`, bad: !data.mailed,
      link: data.candidate ? `werving-kandidaten.html#kandidaat=${encodeURIComponent(data.candidate.id)}` : '', email: '', start: nextSlot() });
    st.items = [data.item, ...st.items.filter((m) => m.id !== data.item.id)];
    st.tab = 'gepland';
    render();
  });
}

function renderConnect() {
  if (!st.canManage) {
    main.innerHTML = `${head()}<p class="lead">Zoom is nog niet gekoppeld. Een beheerder kan dat hier doen; daarna zie je de meetings, opnames en transcripten.</p>`;
    return;
  }
  main.innerHTML = `${head()}<p class="lead">Koppel het Zoom-account eenmalig. Daarna haalt de app zelf de meetings, opnames en transcripten op.</p>` +
    '<section class="pcard rp-connect"><h2>Zoom koppelen</h2>' +
    '<ol class="rp-steps">' +
      '<li>Ga naar <b>marketplace.zoom.us</b>, log in met het Zoom-account van Makcs en kies <b>Develop → Build App</b>.</li>' +
      '<li>Kies <b>Server-to-Server OAuth App</b> (gratis) en geef hem een naam, bijv. <code>Makcs app</code>.</li>' +
      '<li>Bij <b>Scopes</b>: voeg toe <code>user:read:list_users:admin</code>, <code>meeting:read:list_meetings:admin</code>, <code>cloud_recording:read:list_user_recordings:admin</code>, <code>cloud_recording:read:list_recording_files:admin</code> en (om calls te plannen) <code>meeting:write:meeting:admin</code>.</li>' +
      '<li>Vul de verplichte gegevens in en klik op <b>Activate your app</b>.</li>' +
      '<li>Kopieer bij <b>App Credentials</b> de drie gegevens hieronder.</li>' +
    '</ol>' +
    '<form id="zm-form" class="rp-form" autocomplete="off">' +
      '<div><label for="zm-acc">Account ID</label><input type="text" id="zm-acc" spellcheck="false" required></div>' +
      '<div><label for="zm-id">Client ID</label><input type="text" id="zm-id" spellcheck="false" required></div>' +
      '<div><label for="zm-secret">Client Secret</label><input type="password" id="zm-secret" spellcheck="false" required></div>' +
      '<div class="rp-go"><button type="submit" class="btn primary" id="zm-connect">Koppelen</button></div>' +
    `</form>${noteHtml()}<p class="rp-foot">Het secret en de toegangssleutels blijven op de server; niemand ziet ze terug in de browser. ` +
    'Opnames en transcripten zijn er alleen bij cloud-opnames (betaald Zoom-abonnement, met “Audio transcript” aan).</p></section>';
  $('zm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('zm-connect'); b.disabled = true; b.textContent = 'Koppelen…';
    const { ok, data } = await api('/api/zoom', { action: 'connect', accountId: $('zm-acc').value, clientId: $('zm-id').value, clientSecret: $('zm-secret').value })
      .catch(() => ({ ok: false, data: {} }));
    if (!ok) { st.note = data.error || 'Koppelen lukt nu niet.'; st.noteBad = true; renderConnect(); return; }
    Object.assign(st, { note: data.error ? '' : 'Zoom is gekoppeld.', noteBad: false });
    await load(false);
  });
}

async function disconnect() {
  const b = $('zm-off');
  if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Zeker weten? Klik nog een keer'; return; }
  const { ok } = await api('/api/zoom', { action: 'disconnect' }).catch(() => ({ ok: false }));
  if (ok) { Object.assign(st, { connected: false, items: [], syncedAt: null, error: '', note: '' }); render(); }
}

async function load(force) {
  st.busy = true; if (st.connected) render();
  const { ok, data } = await api(`/api/zoom${force ? '?refresh=1' : ''}`).catch(() => ({ ok: false, data: {} }));
  st.busy = false;
  if (ok) Object.assign(st, { connected: data.connected, canManage: data.canManage, items: data.items || [], syncedAt: data.syncedAt, error: data.error || '' });
  else Object.assign(st, { connected: st.connected ?? true, error: data.error || 'Zoom kan nu niet worden geladen.' });
  render();
}

render();
loadCandidates().then((l) => { cands = l; if (st.connected) render(); }, () => {});
await load(false);
