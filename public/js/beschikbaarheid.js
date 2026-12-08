// Werving → Beschikbaarheid: kandidaten nabellen over wanneer ze kunnen beginnen.
// Voor de rol Zaterdag (en beheerders/medewerkers). De server (/api/beschikbaarheid) geeft alleen naam, telefoon en
// beschikbaarheid door; de rest van het kandidaatprofiel komt hier nooit in de browser.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, fmtPhone, fmtShort } from './werving.js';

await setupPage();
const main = document.getElementById('main');
const $ = (id) => document.getElementById(id);
const NOTICE = [0, 7, 14, 21, 30, 60];
const noticeText = (n) => (n === 0 ? 'Geen' : n === 7 ? '1 week' : n === 14 ? '2 weken' : n === 21 ? '3 weken' : n === 30 ? '1 maand' : n === 60 ? '2 maanden' : '');

let items = null;
let loadError = '';
let filter = { q: '', f: '' };
let editing = null; // id van de kandidaat die open staat om bij te werken

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' }); // JJJJ-MM-DD
const dayOf = (iso) => (iso ? new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' }) : '');
const nameOf = (d) => [d.first, d.last].filter(Boolean).join(' ') || 'Naamloos';

// De huidige beschikbaarheid: nu, vanaf een datum, of onbekend.
function status(d) {
  if (!d.available) return { key: 'onbekend', cls: 'kn', text: 'Onbekend' };
  if (d.available <= today()) return { key: 'nu', cls: 'kk', text: 'Nu beschikbaar' };
  return { key: 'later', cls: 'kp', text: `Vanaf ${fmtShort(d.available)}` };
}
const checkedToday = (d) => d.availCheck && dayOf(d.availCheck.at) === today();
function checkText(c) {
  if (!c || !c.at) return 'Nog niet nagebeld';
  const t = new Date(c.at);
  const when = dayOf(c.at) === today() ? `vandaag ${t.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })}`
    : t.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Amsterdam' });
  return `${c.result === 'niet-bereikt' ? 'Niet bereikt' : 'Nagebeld'} ${when}${c.by ? ` door ${c.by}` : ''}`;
}

function shell() {
  main.innerHTML = '<div class="titlebar"><h1>Beschikbaarheid</h1></div>' +
    '<p class="lead">Bel de kandidaten na over wanneer ze kunnen beginnen. <span class="count" id="b-count"></span></p>' +
    '<div class="toolbar"><input type="search" id="b-q" class="searchbox" placeholder="Zoek op naam of telefoonnummer…" aria-label="Zoeken" autocomplete="off">' +
      '<div class="filters"><select id="b-f" aria-label="Toon">' +
        '<option value="">Iedereen</option><option value="todo">Vandaag nog niet gebeld</option><option value="nu">Nu beschikbaar</option>' +
        '<option value="later">Later beschikbaar</option><option value="onbekend">Beschikbaarheid onbekend</option></select></div></div>' +
    '<div id="b-list"></div>';
  $('b-q').addEventListener('input', (e) => { filter.q = e.target.value; render(); });
  $('b-f').addEventListener('change', (e) => { filter.f = e.target.value; e.target.classList.toggle('on', !!filter.f); render(); });
  $('b-list').addEventListener('click', onClick);
  $('b-list').addEventListener('submit', onSubmit);
}

function matches(d) {
  const terms = filter.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${nameOf(d)} ${d.mobile} ${d.mobile.replace(/\D/g, '')}`.toLowerCase();
  if (!terms.every((t) => hay.includes(t))) return false;
  if (filter.f === 'todo') return !checkedToday(d);
  if (filter.f) return status(d).key === filter.f;
  return true;
}
// Wie het langst niet is nagebeld staat bovenaan.
const order = (a, b) => (a.availCheck?.at || '').localeCompare(b.availCheck?.at || '') || nameOf(a).localeCompare(nameOf(b), 'nl');

function card(d) {
  const st = status(d);
  const phone = fmtPhone(d.mobile);
  const initials = ((d.first || '').charAt(0) + (d.last || '').charAt(0)).toUpperCase() || '?';
  const tel = phone ? `<a class="bs-tel" href="tel:${esc(phone.replace(/\s/g, ''))}">${esc(phone)}</a>` : '<span class="bs-tel none">Geen telefoonnummer</span>';
  const done = checkedToday(d);
  const form = editing === d.id
    ? `<form class="bs-form" data-id="${esc(d.id)}">` +
        `<div><label for="bs-a-${esc(d.id)}">Beschikbaar vanaf</label><input type="date" id="bs-a-${esc(d.id)}" name="available" value="${esc(d.available)}" required></div>` +
        `<div><label for="bs-n-${esc(d.id)}">Opzegtermijn</label><select id="bs-n-${esc(d.id)}" name="notice"><option value="">Onbekend</option>${NOTICE.map((n) => `<option value="${n}"${d.notice === n ? ' selected' : ''}>${noticeText(n)}</option>`).join('')}</select></div>` +
        '<div class="bs-acts"><button class="btn primary" type="submit">Opslaan</button><button class="btn" type="button" data-act="cancel">Annuleer</button></div>' +
      '</form>'
    : `<div class="bs-acts"><button class="btn primary" type="button" data-act="edit" data-id="${esc(d.id)}">Bijwerken</button>` +
      `<button class="btn" type="button" data-act="miss" data-id="${esc(d.id)}">Niet bereikt</button></div>`;
  return `<article class="kcard bs-card${done ? ' bs-done' : ''}">` +
    `<div class="khead"><div class="avatar sm" aria-hidden="true">${esc(initials)}</div>` +
      `<div class="kw"><div class="bs-name">${esc(nameOf(d))}</div>${tel}</div></div>` +
    `<div class="krow"><span class="pill ${st.cls}">${esc(st.text)}</span>${d.notice != null ? `<span class="bs-notice">Opzegtermijn: ${esc(noticeText(d.notice))}</span>` : ''}</div>` +
    `<div class="bs-check${done ? ' ok' : ''}">${esc(checkText(d.availCheck))}</div>` +
    form + '<div class="msg bs-msg" role="status"></div>' +
  '</article>';
}

function render() {
  const list = $('b-list');
  if (loadError) { list.innerHTML = `<div class="notice">De kandidaten kunnen nu niet worden geladen. ${esc(loadError)}</div>`; return; }
  if (items === null) { list.innerHTML = '<div class="empty">Kandidaten laden…</div>'; return; }
  const shown = items.filter(matches).sort(order);
  const todo = items.filter((d) => !checkedToday(d)).length;
  $('b-count').textContent = items.length ? `${todo} van ${items.length} vandaag nog te bellen.` : '';
  if (!items.length) { list.innerHTML = '<div class="empty">Er zijn nog geen kandidaten.</div>'; return; }
  if (!shown.length) { list.innerHTML = '<div class="empty">Geen kandidaten gevonden.</div>'; return; }
  list.innerHTML = `<div class="kgrid bs-grid">${shown.map(card).join('')}</div>`;
  if (editing) list.querySelector('.bs-form input')?.focus();
}

async function send(body, msgEl) {
  const { ok, data } = await api('/api/beschikbaarheid', body, 'PUT').catch(() => ({ ok: false, data: {} }));
  if (!ok) { msgEl.classList.add('bad'); msgEl.textContent = data.error || 'Opslaan lukt nu niet.'; return false; }
  const i = items.findIndex((x) => x.id === data.item.id);
  if (i >= 0) items[i] = data.item;
  return true;
}

async function onClick(e) {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  if (b.dataset.act === 'edit') { editing = b.dataset.id; render(); }
  else if (b.dataset.act === 'cancel') { editing = null; render(); }
  else if (b.dataset.act === 'miss') {
    b.disabled = true;
    if (await send({ id: b.dataset.id, result: 'niet-bereikt' }, b.closest('.bs-card').querySelector('.bs-msg'))) render(); else b.disabled = false;
  }
}

async function onSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('button[type=submit]');
  btn.disabled = true;
  const ok = await send({ id: f.dataset.id, result: 'bijgewerkt', available: f.available.value, notice: f.notice.value === '' ? null : Number(f.notice.value) }, f.closest('.bs-card').querySelector('.bs-msg'));
  btn.disabled = false;
  if (ok) { editing = null; render(); }
}

shell();
render();
const { ok, data } = await api('/api/beschikbaarheid').catch(() => ({ ok: false, data: {} }));
if (ok) items = data.items || []; else loadError = data.error || '';
render();
