// Planning → Calendly: weekoverzicht van de via Calendly geboekte afspraken (ma t/m zo, met tijdlijn).
// De afspraken staan ook in de Makcs Agenda. Koppelen (alleen beheerders) met een persoonlijke toegangssleutel van Calendly;
// die sleutel blijft op de server.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';

await setupPage();
document.body.classList.add('ag-fit');
const main = document.getElementById('main');
const $ = (id) => document.getElementById(id);

const HOUR_PX = 52; // standaard (telefoon / smalle schermen); op de computer rekt de tijdlijn mee met het scherm
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const mondayOf = (s) => { const d = parse(s); return addDays(s, -((d.getDay() + 6) % 7)); };
const mins = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + m; };
const today = () => iso(new Date());
const weekNo = (s) => { const d = parse(s); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); const w1 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - w1) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7); };
const fmt = (s, o) => parse(s).toLocaleDateString('nl-NL', o);
const linkify = (t) => esc(t).replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);

let week = mondayOf(today());
let state = null; // { status, canManage, items }
let busy = false;

function shell() {
  main.innerHTML = '<div class="titlebar"><h1>Calendly</h1><div class="cl-status" id="cl-status"></div></div>' +
    '<div id="cl-connect"></div>' +
    '<div class="ag-bar"><div class="ag-nav"><button type="button" class="btn ag-arrow" data-act="prev" aria-label="Vorige week">‹</button>' +
    '<h2 id="cl-week"></h2><button type="button" class="btn ag-arrow" data-act="next" aria-label="Volgende week">›</button>' +
    '<button type="button" class="btn small" data-act="today">Deze week</button></div><span class="count" id="cl-count"></span></div>' +
    '<div id="cl-body"></div><dialog class="ag-dialog" id="cl-dlg"></dialog>';
  main.addEventListener('click', onClick);
}

async function load(refresh = false) {
  const { ok, data } = await api(`/api/calendly?from=${week}&to=${addDays(week, 6)}${refresh ? '&refresh=1' : ''}`).catch(() => ({ ok: false, data: {} }));
  state = ok ? data : { status: { connected: false }, items: [], error: data.error || 'De afspraken kunnen nu niet worden geladen.' };
  render();
}

function when(isoTs) {
  if (!isoTs) return 'nog niet';
  const d = new Date(isoTs);
  return d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
}

function render() {
  const st = state.status || {};
  const end = addDays(week, 6);
  $('cl-week').textContent = `Week ${weekNo(week)} · ${fmt(week, { day: 'numeric', month: parse(week).getMonth() === parse(end).getMonth() ? undefined : 'short' })} – ${fmt(end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  $('cl-status').innerHTML = st.connected
    ? `<span>Gekoppeld met <b>Makcs Agenda</b> · opgehaald ${esc(when(st.syncedAt))}</span>` +
      `<button type="button" class="btn small" data-act="refresh"${busy ? ' disabled' : ''}>${busy ? 'Ophalen…' : 'Vernieuwen'}</button>` +
      (state.canManage ? '<button type="button" class="link small" data-act="disconnect">Ontkoppelen</button>' : '')
    : '';
  $('cl-connect').innerHTML = !st.connected ? connectHtml()
    : (st.error ? `<p class="notice">Ophalen bij Calendly lukte niet: ${esc(st.error)}</p>` : '') +
      (st.scope === 'user' ? `<p class="cl-hint">Je ziet alleen de afspraken van ${esc(st.name)}: deze sleutel is niet van een beheerder van de Calendly-organisatie.</p>` : '');
  if (state.error) $('cl-connect').insertAdjacentHTML('beforeend', `<p class="notice">${esc(state.error)}</p>`);
  const items = state.items || [];
  $('cl-count').textContent = `${items.length} ${items.length === 1 ? 'afspraak' : 'afspraken'} deze week`;
  $('cl-body').innerHTML = weekGrid(items) + weekList(items);
  layout();
}

// Posities via de stijl-API zetten: inline style-attributen worden door de beveiliging (CSP) geblokkeerd.
// data-pos = "minuten vanaf begin tijdlijn|duur in minuten"; de hoogte van een uur volgt uit de beschikbare ruimte.
function layout() {
  const wk = main.querySelector('.cl-week');
  if (!wk || !wk.offsetParent) return;
  const hours = Number(wk.dataset.hours);
  wk.style.setProperty('--hours', hours);
  let hpx = HOUR_PX;
  if (document.body.classList.contains('ag-fit') && matchMedia('(min-width: 761px)').matches) {
    const col = wk.querySelector('.cl-col');
    hpx = Math.max(16, (col ? col.clientHeight : hours * HOUR_PX) / hours);
  }
  wk.style.setProperty('--hpx', `${hpx}px`);
  for (const el of wk.querySelectorAll('.cl-ev[data-pos]')) {
    const [start, dur] = el.dataset.pos.split('|').map(Number);
    const h = Math.max((dur / 60) * hpx - 2, 20);
    el.style.top = `${(start / 60) * hpx}px`; el.style.height = `${h}px`;
    el.classList.toggle('short', h < 40);
  }
  for (const el of wk.querySelectorAll('.cl-now[data-top]')) el.style.top = `${(Number(el.dataset.top) / 60) * hpx}px`;
}
let layoutTimer = 0;
addEventListener('resize', () => { clearTimeout(layoutTimer); layoutTimer = setTimeout(layout, 80); });

function connectHtml() {
  if (!state.canManage) return '<div class="notice">Calendly is nog niet gekoppeld. Vraag een beheerder om de koppeling te maken.</div>';
  return '<section class="cl-connect"><h2>Calendly koppelen</h2>' +
    '<ol><li>Log in op <b>calendly.com</b> (het liefst met het account dat beheerder is van jullie Calendly-organisatie; dan zie je de afspraken van iedereen).</li>' +
    '<li>Ga naar <b>Integrations → API &amp; Webhooks</b> en klik op <b>Generate new token</b> bij <i>Personal access tokens</i>.</li>' +
    '<li>Plak de sleutel hieronder. Hij blijft op de server en is daarna nergens meer te zien.</li></ol>' +
    '<form id="cl-form" class="cl-form"><input type="password" id="cl-token" autocomplete="off" placeholder="Persoonlijke toegangssleutel" aria-label="Persoonlijke toegangssleutel">' +
    '<button type="submit" class="btn primary">Koppelen</button></form><p class="msg bad" id="cl-msg" role="alert"></p></section>';
}

function weekGrid(items) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  // Tijdlijn van 08:00 tot 18:00, of ruimer als er afspraken buiten vallen.
  let from = 8 * 60; let to = 18 * 60;
  for (const e of items) { if (!e.time) continue; from = Math.min(from, Math.floor(mins(e.time) / 60) * 60); to = Math.max(to, Math.ceil(mins(e.end || e.time) / 60) * 60 + (e.end ? 0 : 60)); }
  const hours = Array.from({ length: (to - from) / 60 }, (_, i) => from / 60 + i);
  const t = today();
  const now = new Date(); const nowMin = now.getHours() * 60 + now.getMinutes();
  return `<div class="cl-week" data-hours="${hours.length}"><div class="cl-corner"></div>` +
    days.map((d) => `<div class="cl-dhead${d === t ? ' today' : ''}"><span>${fmt(d, { weekday: 'short' })}</span><b>${parse(d).getDate()}</b></div>`).join('') +
    `<div class="cl-times">${hours.map((h) => `<span>${pad(h)}:00</span>`).join('')}</div>` +
    days.map((d) => {
      const list = items.filter((e) => e.day === d);
      const allDay = list.filter((e) => !e.time);
      return `<div class="cl-col${d === t ? ' today' : ''}">${allDay.map((e) => evHtml(e, 'cl-allday')).join('')}` +
        list.filter((e) => e.time).map((e) => {
          const dur = (e.end ? mins(e.end) : mins(e.time) + 30) - mins(e.time);
          return evHtml(e, '', `${mins(e.time) - from}|${dur}`);
        }).join('') +
        (d === t && nowMin >= from && nowMin <= to ? `<i class="cl-now" data-top="${nowMin - from}"></i>` : '') + '</div>';
    }).join('') + '</div>';
}
function evHtml(e, cls, style = '') {
  return `<button type="button" class="cl-ev k-${esc(e.kind)} ${cls}" data-act="open" data-id="${e.id}"${style ? ` data-pos="${style}"` : ''}>` +
    `<b>${esc(e.time ? `${e.time}${e.end ? `–${e.end}` : ''}` : 'Hele dag')}</b><span>${esc(e.title)}</span>${e.ownerName ? `<small>${esc(e.ownerName)}</small>` : ''}</button>`;
}
// Op een telefoon: dezelfde week als lijst per dag.
function weekList(items) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  return `<div class="cl-list">${days.map((d) => {
    const list = items.filter((e) => e.day === d);
    return `<section class="${d === today() ? 'today' : ''}"><h3>${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>` +
      (list.length ? list.map((e) => evHtml(e, 'cl-row')).join('') : '<p class="ag-empty">Geen afspraken.</p>') + '</section>';
  }).join('')}</div>`;
}

function openEvent(e) {
  const dlg = $('cl-dlg');
  dlg.innerHTML = '<div class="ag-form">' +
    `<div class="ag-form-head"><h2>${esc(e.title)}</h2><button type="button" class="link" data-act="close" aria-label="Sluiten">✕</button></div>` +
    `<dl class="ag-dl"><dt>Wanneer</dt><dd>${esc(fmt(e.day, { weekday: 'long', day: 'numeric', month: 'long' }))}, ${esc(e.time ? `${e.time}${e.end ? `–${e.end}` : ''}` : 'hele dag')}</dd>` +
    (e.ownerName ? `<dt>Bij</dt><dd>${esc(e.ownerName)}</dd>` : '') +
    (e.note ? `<dt>Details</dt><dd>${linkify(e.note)}</dd>` : '') + '</dl>' +
    '<p class="ag-hint">Geboekt via Calendly. Verzetten of annuleren doe je in Calendly; de wijziging komt hier vanzelf mee.</p>' +
    `<div class="ag-acts"><span></span>${e.candidateId ? `<a class="btn" href="/werving-kandidaten.html#kandidaat=${encodeURIComponent(e.candidateId)}">Naar ${esc(e.candidateName || 'de kandidaat')}</a>` : ''}` +
    '<a class="btn" href="/planning-agenda.html">Makcs Agenda</a><button type="button" class="btn primary" data-act="close">Sluiten</button></div></div>';
  dlg.onclick = (ev) => { if (ev.target === dlg || ev.target.closest('[data-act=close]')) dlg.close(); };
  dlg.showModal();
}

async function onClick(ev) {
  const b = ev.target.closest('[data-act]');
  if (!b || b.closest('#cl-dlg')) return;
  const act = b.dataset.act;
  if (act === 'prev' || act === 'next') { week = addDays(week, act === 'prev' ? -7 : 7); load(); }
  else if (act === 'today') { week = mondayOf(today()); load(); }
  else if (act === 'open') { const e = (state.items || []).find((x) => String(x.id) === b.dataset.id); if (e) openEvent(e); }
  else if (act === 'refresh') { busy = true; render(); await load(true); busy = false; render(); }
  else if (act === 'disconnect') {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Zeker weten? Klik nog eens'; return; }
    await api('/api/calendly', { action: 'disconnect' }).catch(() => {});
    load();
  }
}
main.addEventListener('submit', async (ev) => {
  if (ev.target.id !== 'cl-form') return;
  ev.preventDefault();
  const btn = ev.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Koppelen…';
  const { ok, data } = await api('/api/calendly', { action: 'connect', token: $('cl-token').value }).catch(() => ({ ok: false, data: {} }));
  btn.disabled = false; btn.textContent = 'Koppelen';
  if (!ok) { $('cl-msg').textContent = data.error || 'Koppelen lukt nu niet.'; return; }
  load();
});

shell();
load();
