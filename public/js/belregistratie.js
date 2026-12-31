// Werving → Belregistratie: wie belde welke klant via de belknop in Makcs, met de uitkomst.
// Medewerkers zien hun eigen week en terugbelacties; beheerders zien iedereen, per medewerker,
// en welke belangrijke klanten al lang niet gebeld zijn. Zie lib/api/calls.js.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, $, store } from './werving.js';
import { callLink, OUTCOMES } from './bellen.js';

const me = await setupPage();
const admin = me.role === 'beheerder';
const main = $('main');
const DAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
const STALE_DAYS = 30;
const STALE_TYPES = ['Klant', 'Prospect warm', 'Prospect lauw'];

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mondayOf = (d) => { const m = new Date(d); m.setHours(12, 0, 0, 0); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m; };
function weekNo(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}

const st = { monday: mondayOf(new Date()), user: '', data: null, error: '', clients: null };
const outCls = (o) => (OUTCOMES.find((x) => x[0] === o) || ['', 's5'])[1];
const klantUrl = (id) => `/werving-klanten.html#klant=${encodeURIComponent(id)}`;
const fmtWhen = (t) => new Date(t).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtDay = (s) => new Date(`${s}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });

async function load() {
  st.error = '';
  const q = `week=${iso(st.monday)}${admin && st.user ? `&user=${encodeURIComponent(st.user)}` : ''}`;
  const { ok, data } = await api(`/api/calls?${q}`).catch(() => ({ ok: false, data: {} }));
  if (ok) st.data = data; else st.error = data.error || 'De belregistratie kan nu niet worden geladen.';
  render();
}

function callbacksHtml(list) {
  const today = iso(new Date());
  const rows = list.map((c) => {
    const late = c.callback && c.callback < today;
    const when = !c.callback ? '' : c.callback === today ? 'Vandaag' : fmtDay(c.callback);
    return `<li class="bl-cb${late ? ' late' : ''}"><div class="bl-cbmain">` +
      `<span class="bl-cbwhen">${esc(when)}${late ? ' · te laat' : ''}</span>` +
      `<a href="${klantUrl(c.client)}"><b>${esc(c.clientName || 'Klant')}</b></a>${c.contactName ? ` <span class="rd-sub">met ${esc(c.contactName)}</span>` : ''}` +
      `${admin ? ` <span class="rd-sub">· ${esc(c.userName)}</span>` : ''}` +
      `${c.note ? `<p>${esc(c.note)}</p>` : ''}</div>` +
      `<div class="bl-cbact">${callLink(c.phone, c.client, c.contact)}<button type="button" class="btn small" data-done="${c.id}">Afgehandeld</button></div></li>`;
  }).join('');
  return `<section class="rd-card rd-wide"><h3>Terugbellen${list.length ? ` (${list.length})` : ''}</h3>` +
    (rows ? `<ul class="bl-cbs">${rows}</ul>` : '<div class="rd-empty">Geen open terugbelacties.</div>') + '</section>';
}

function tilesHtml(items) {
  const n = items.length;
  const t = [['Belpogingen', n, '']].concat(OUTCOMES.slice(0, 4).map(([o, s]) => [o, items.filter((c) => c.outcome === o).length, s]));
  return `<div class="bl-tiles">${t.map(([l, v, s]) => `<div class="rd-tile${s ? ` bl-t ${s}` : ''}"><div class="tv">${v}${s && n ? `<small>${Math.round((100 * v) / n)}%</small>` : ''}</div><div class="tl">${esc(l)}</div></div>`).join('')}</div>`;
}

function perPersonHtml(items) {
  const people = new Map();
  for (const c of items) {
    if (!people.has(c.user)) people.set(c.user, { name: c.userName, days: Array(7).fill(0), ok: 0, n: 0 });
    const p = people.get(c.user);
    p.days[(new Date(c.at).getDay() + 6) % 7] += 1;
    p.n += 1;
    if (c.outcome === 'Succesvol') p.ok += 1;
  }
  if (!people.size) return '';
  const rows = [...people.values()].sort((a, b) => b.n - a.n).map((p) =>
    `<tr><th scope="row">${esc(p.name)}</th>${p.days.map((v) => `<td>${v || '<span class="dash">–</span>'}</td>`).join('')}<td><b>${p.n}</b></td><td>${p.ok}</td></tr>`).join('');
  return `<section class="rd-card rd-wide"><h3>Belpogingen per dag</h3><div class="bl-scroll"><table class="bl-table"><thead><tr><th scope="col">Medewerker</th>` +
    `${DAYS.map((d) => `<th scope="col">${d}</th>`).join('')}<th scope="col">Totaal</th><th scope="col">Succesvol</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function listHtml(items) {
  if (!items.length) return '<section class="rd-card rd-wide"><h3>Gesprekken</h3><div class="rd-empty">Nog geen gesprekken in deze week.</div></section>';
  const rows = items.map((c) => {
    const head = `<span class="kcall-when">${esc(fmtWhen(c.at))}</span><span class="bl-pill ${outCls(c.outcome)}">${esc(c.outcome)}</span>` +
      `<a href="${klantUrl(c.client)}"><b>${esc(c.clientName || 'Klant')}</b></a>${c.contactName ? `<span class="kcall-min">met ${esc(c.contactName)}</span>` : ''}` +
      `${admin ? `<span class="kcall-min">· ${esc(c.userName)}</span>` : ''}`;
    return c.note ? `<details class="kcall"><summary>${head}</summary><p>${esc(c.note)}</p></details>` : `<div class="kcall"><div class="kcall-head">${head}</div></div>`;
  }).join('');
  return `<section class="rd-card rd-wide"><h3>Gesprekken (${items.length})</h3>${rows}</section>`;
}

function staleHtml() {
  if (!admin || !st.clients || !st.data.last) return '';
  const limit = Date.now() - STALE_DAYS * 864e5;
  const list = st.clients.filter((k) => STALE_TYPES.includes(k.type) && !((st.data.last[k.id] || 0) > limit))
    .sort((a, b) => (st.data.last[a.id] || 0) - (st.data.last[b.id] || 0) || String(a.name).localeCompare(String(b.name), 'nl'));
  const rows = list.slice(0, 25).map((k) => {
    const last = st.data.last[k.id];
    const phone = k.phone || ((k.contacts || []).find((c) => c.primary && (c.mobile || c.phone)) || {}).mobile || '';
    return `<li><span><a href="${klantUrl(k.id)}"><b>${esc(k.name || 'Naamloos')}</b></a> <span class="rd-sub">${esc(k.type)} · ${last ? `laatst ${esc(new Date(last).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }))}` : 'nog nooit via Makcs'}</span></span>` +
      `${phone ? callLink(phone, k.id) : ''}</li>`;
  }).join('');
  return `<section class="rd-card rd-wide"><h3>Langer dan ${STALE_DAYS} dagen niet gebeld (${list.length})</h3>` +
    '<p class="rd-sub bl-hint">Klanten en warme of lauwe prospects. De langst niet gebelde staan bovenaan.</p>' +
    (rows ? `<ul class="rd-list bl-stale">${rows}</ul>` : '<div class="rd-empty">Alle klanten en warme prospects zijn de afgelopen maand gebeld.</div>') + '</section>';
}

function render() {
  const sunday = new Date(st.monday); sunday.setDate(sunday.getDate() + 6);
  const thisWeek = iso(st.monday) === iso(mondayOf(new Date()));
  const range = `${st.monday.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })} – ${sunday.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}`;
  const who = admin && st.data && st.data.people
    ? `<select id="bl-user" aria-label="Medewerker"><option value="">Iedereen</option>${st.data.people.map((p) => `<option value="${esc(p.username)}"${p.username === st.user ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : '';
  const nav = '<div class="bl-nav"><button type="button" class="pbtn" id="bl-prev" aria-label="Vorige week">‹</button>' +
    `<span class="bl-week"><b>Week ${weekNo(st.monday)}</b><small>${esc(range)}</small></span>` +
    `<button type="button" class="pbtn" id="bl-next" aria-label="Volgende week"${thisWeek ? ' disabled' : ''}>›</button>${who}</div>`;
  let body;
  if (st.error) body = `<p class="rp-msg bad">${esc(st.error)}</p>`;
  else if (!st.data) body = '<p class="lead">Laden…</p>';
  else {
    const items = st.data.items;
    body = callbacksHtml(st.data.callbacks) + tilesHtml(items) + perPersonHtml(items) + listHtml(items) + staleHtml();
  }
  main.innerHTML = `<div class="bl rpwide"><div class="titlebar"><h1>Belregistratie</h1>${nav}</div>` +
    `<p class="lead fg bl-intro">Bel klanten via de telefoonnummers in Makcs (bij een klant of contactpersoon). Na het gesprek vul je de uitkomst in; die komt hier te staan.${admin ? '' : ' Je ziet hier alleen je eigen gesprekken.'}</p>` +
    `${body}</div>`;
  $('bl-prev').addEventListener('click', () => { st.monday.setDate(st.monday.getDate() - 7); st.data = null; render(); load(); });
  $('bl-next').addEventListener('click', () => { st.monday.setDate(st.monday.getDate() + 7); st.data = null; render(); load(); });
  if ($('bl-user')) $('bl-user').addEventListener('change', (e) => { st.user = e.target.value; load(); });
  for (const b of main.querySelectorAll('button[data-done]')) {
    b.addEventListener('click', async () => {
      b.disabled = true;
      const { ok } = await api('/api/calls', { id: Number(b.dataset.done), callbackDone: true }, 'PUT').catch(() => ({ ok: false }));
      if (ok) load(); else b.disabled = false;
    });
  }
}

document.addEventListener('makcs:call-saved', load);
render();
load();
if (admin) store('/api/clients').list().then((list) => { st.clients = list; render(); }).catch(() => {});
