// Callendar: per Plaud (Casper of JayJay) een maandkalender met gesprekken. Alleen voor beheerders.
import { setupPage } from './layout.js';
import { api } from './api.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, text) => Object.assign(document.createElement(tag), props, text === undefined ? {} : { textContent: text });
const show = (id, text) => { $(id).textContent = text || ''; $(id).hidden = !text; };
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const NAMES = { casper: 'Casper', jayjay: 'JayJay' };

const me = await setupPage();

const params = new URLSearchParams(location.search);
const state = {
  // Via het menu (zonder ?plaud=) opent je eigen Plaud.
  owner: NAMES[params.get('plaud')] ? params.get('plaud') : (NAMES[me.username] ? me.username : 'jayjay'),
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  day: iso(new Date()),
  items: [],
};

function setOwner(owner) {
  state.owner = owner;
  document.querySelectorAll('.cal-owner button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.owner === owner)));
  document.title = `Callendar · Plaud ${NAMES[owner]}`;
  history.replaceState(null, '', `?plaud=${owner}`);
  load();
}

async function load() {
  const m = `${state.month.getFullYear()}-${pad(state.month.getMonth() + 1)}`;
  const { ok, data } = await api(`/api/plaud-calls?owner=${state.owner}&month=${m}`).catch(() => ({ ok: false, data: {} }));
  state.items = ok ? data.items : [];
  state.error = ok ? '' : (data.error || 'De gesprekken kunnen nu niet worden geladen.');
  render();
}

const callsOn = (day) => state.items.filter((c) => c.day === day);

function render() {
  $('cal-title').textContent = cap(state.month.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' }));
  const grid = $('cal-grid');
  const cells = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map((d) => el('div', { className: 'cal-wd', role: 'columnheader' }, d));
  const first = state.month;
  const offset = (first.getDay() + 6) % 7; // maandag eerst
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const today = iso(new Date());
  for (let i = 0; i < offset; i++) cells.push(el('div', { className: 'cal-cell empty' }));
  for (let d = 1; d <= days; d++) {
    const key = iso(new Date(first.getFullYear(), first.getMonth(), d));
    const n = callsOn(key).length;
    const b = el('button', { type: 'button', className: 'cal-cell' });
    b.classList.toggle('today', key === today);
    b.classList.toggle('sel', key === state.day);
    b.classList.toggle('has', n > 0);
    b.setAttribute('aria-label', `${d} ${state.month.toLocaleDateString('nl-NL', { month: 'long' })}${n ? `, ${n} gesprek${n === 1 ? '' : 'ken'}` : ''}`);
    b.append(el('span', { className: 'cal-num' }, String(d)));
    if (n) b.append(el('span', { className: 'cal-count' }, String(n)));
    b.addEventListener('click', () => { state.day = key; render(); });
    cells.push(b);
  }
  grid.replaceChildren(...cells);
  const total = state.items.length;
  const mins = state.items.reduce((s, c) => s + (c.minutes || 0), 0);
  show('cal-sum', state.error || (total ? `${total} gesprek${total === 1 ? '' : 'ken'} deze maand${mins ? ` · ${mins} minuten` : ''}` : 'Nog geen gesprekken deze maand.'));
  renderDay();
}

function renderDay() {
  const d = new Date(`${state.day}T12:00:00`);
  $('day-title').textContent = cap(d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }));
  const list = callsOn(state.day);
  $('day-list').replaceChildren(...(list.length ? list.map(callItem) : [el('li', { className: 'cal-none' }, 'Geen gesprekken op deze dag.')]));
}

function callItem(c) {
  const li = el('li', { className: 'cal-call' });
  const top = el('div', { className: 'cal-call-top' });
  top.append(el('span', { className: 'cal-time' }, c.time || '—'), el('strong', {}, c.who));
  if (c.minutes != null) top.append(el('span', { className: 'cal-min' }, `${c.minutes} min`));
  li.append(top);
  if (c.title) li.append(el('p', { className: 'cal-subject' }, c.title));
  if (c.summary) li.append(el('p', { className: 'cal-summary' }, c.summary));
  const del = el('button', { type: 'button', className: 'danger-link' }, 'Verwijderen');
  del.addEventListener('click', async () => {
    if (!del.classList.contains('sure')) { del.classList.add('sure'); del.textContent = 'Zeker weten?'; return; }
    const { ok, data } = await api('/api/plaud-calls', { id: c.id, confirm: true }, 'DELETE').catch(() => ({ ok: false, data: {} }));
    if (ok) load(); else { del.textContent = data.error || 'Lukt nu niet'; }
  });
  li.append(del);
  return li;
}

/* ---------- formulier ---------- */
const openForm = (open) => { $('call-form').hidden = !open; $('call-new').hidden = open; show('call-error'); if (open) $('call-who').focus(); };
$('call-new').addEventListener('click', () => openForm(true));
$('call-cancel').addEventListener('click', () => { $('call-form').reset(); openForm(false); });
$('call-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const who = $('call-who').value.trim();
  if (!who) return show('call-error', 'Met wie was het gesprek?');
  $('call-save').disabled = true;
  const { ok, data } = await api('/api/plaud-calls', {
    owner: state.owner, day: state.day, time: $('call-time').value, who,
    title: $('call-title').value, minutes: $('call-min').value, summary: $('call-sum').value,
  }).catch(() => ({ ok: false, data: {} }));
  $('call-save').disabled = false;
  if (!ok) return show('call-error', data.error || 'Opslaan lukt nu niet.');
  $('call-form').reset();
  openForm(false);
  load();
});

/* ---------- navigatie ---------- */
const shift = (n) => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + n, 1); state.day = iso(state.month); load(); };
$('cal-prev').addEventListener('click', () => shift(-1));
$('cal-next').addEventListener('click', () => shift(1));
$('cal-today').addEventListener('click', () => { const t = new Date(); state.month = new Date(t.getFullYear(), t.getMonth(), 1); state.day = iso(t); load(); });
document.querySelectorAll('.cal-owner button').forEach((b) => b.addEventListener('click', () => setOwner(b.dataset.owner)));
setOwner(state.owner);
