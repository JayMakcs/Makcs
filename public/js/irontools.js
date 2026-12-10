// Iron Tools → Start: begroeting en taken.
// Beheerders en mensen met de rol Iron Tools geven elkaar (of zichzelf) taken, met een optionele uiterste datum.
// Links "Voor mij" (afvinken), rechts "Door mij gegeven" (zien wie wat al heeft afgerond; weghalen kan wie de taak gaf).
// Op de computer past alles op één scherm: de lijsten scrollen binnen hun eigen vak, de pagina zelf niet.
import { setupPage } from './layout.js';
import { api } from './api.js';

const me = await setupPage();
document.body.classList.add('mod-fit');
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, text) => Object.assign(document.createElement(tag), props, text === undefined ? {} : { textContent: text });

const hour = new Date().getHours();
$('mod-hello').textContent = `${hour < 12 ? 'Goedemorgen' : hour < 18 ? 'Goedemiddag' : 'Goedenavond'}, ${String(me.name || '').split(/\s+/)[0]}.`;

const pad = (n) => String(n).padStart(2, '0');
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
const fmtDay = (d) => new Date(`${d}T12:00`).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
const dueText = (d) => (!d ? '' : d < today ? `te laat (${fmtDay(d)})` : d === today ? 'vandaag' : `uiterlijk ${fmtDay(d)}`);

let data = { mine: [], given: [], people: [] };

function empty(title, text) {
  const li = el('li', { className: 'tk-empty' });
  li.append(el('strong', {}, title), el('span', {}, text));
  return li;
}

function item(t, list) {
  const late = !t.done && t.due && t.due < today;
  const li = el('li', { className: `tk-item${t.done ? ' done' : ''}${late ? ' late' : ''}` });
  const box = el('input', { type: 'checkbox', checked: t.done, className: 'tk-check' });
  box.setAttribute('aria-label', `${t.done ? 'Terugzetten' : 'Afvinken'}: ${t.title}`);
  box.addEventListener('change', async () => {
    box.disabled = true;
    const { ok } = await api('/api/tasks', { id: t.id, done: box.checked }, 'PUT').catch(() => ({ ok: false }));
    if (ok) { t.done = box.checked; render(); } else { box.checked = !box.checked; box.disabled = false; }
  });
  const body = el('div', { className: 'tk-body' });
  const meta = el('div', { className: 'tk-meta' });
  meta.append(el('span', {}, list === 'mine' ? (t.by === me.username ? 'van jezelf' : `van ${t.byName}`) : `voor ${t.assigneeName}`));
  const due = t.done ? 'afgerond' : dueText(t.due);
  if (due) meta.append(el('span', { className: `tk-due${late ? ' late' : ''}${t.done ? ' ok' : ''}` }, due));
  body.append(el('span', { className: 'tk-title' }, t.title), meta);
  li.append(box, body);
  if (t.by === me.username || me.role === 'beheerder') {
    const del = el('button', { type: 'button', className: 'tk-del', title: 'Taak weghalen' }, '✕');
    del.setAttribute('aria-label', `Taak weghalen: ${t.title}`);
    del.addEventListener('click', async () => {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Weghalen?'; del.classList.add('sure'); return; }
      const { ok } = await api('/api/tasks', { id: t.id, confirm: true }, 'DELETE').catch(() => ({ ok: false }));
      if (ok) load();
    });
    li.append(del);
  }
  return li;
}

function render() {
  const open = (l) => l.filter((t) => !t.done).length;
  $('tk-n-mine').textContent = open(data.mine) || '';
  $('tk-n-given').textContent = open(data.given) || '';
  $('tk-mine').replaceChildren(...(data.mine.length ? data.mine.map((t) => item(t, 'mine'))
    : [empty('Geen taken voor jou', 'Een collega kan je hier een taak geven.')]));
  // Een taak voor jezelf staat al links; rechts alleen wat je aan anderen gaf.
  $('tk-given').replaceChildren(...(data.given.length ? data.given.map((t) => item(t, 'given'))
    : [empty('Nog niets gegeven', 'Geef een collega een taak met "+ Taak geven".')]));
}

async function load() {
  const { ok, data: d } = await api('/api/tasks').catch(() => ({ ok: false, data: {} }));
  if (!ok) { $('tk-mine').replaceChildren(empty('De taken kunnen nu niet worden geladen.', 'Probeer het zo opnieuw.')); return; }
  data = d;
  const sel = $('tk-who');
  const keep = sel.value;
  sel.replaceChildren(el('option', { value: me.username }, 'Mijzelf'),
    ...d.people.filter((p) => p.username !== me.username).map((p) => el('option', { value: p.username }, p.name)));
  if (keep) sel.value = keep;
  render();
}

function openForm(open = true) {
  $('tk-form').hidden = !open;
  $('tk-new').hidden = open;
  $('tk-error').textContent = '';
  if (open) $('tk-text').focus(); else $('tk-form').reset();
}
$('tk-new').addEventListener('click', () => openForm());
$('tk-cancel').addEventListener('click', () => openForm(false));
$('tk-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('tk-text').value.trim();
  if (!title) { $('tk-error').textContent = 'Schrijf eerst wat er moet gebeuren.'; return; }
  $('tk-save').disabled = true;
  const { ok, data: d } = await api('/api/tasks', { title, assignee: $('tk-who').value, due: $('tk-due').value }).catch(() => ({ ok: false, data: {} }));
  $('tk-save').disabled = false;
  if (!ok) { $('tk-error').textContent = d.error || 'Opslaan lukt nu niet.'; return; }
  openForm(false);
  load();
});

load();
// Nieuwe taken van collega's verschijnen vanzelf (elke minuut, als het tabblad zichtbaar is en je niet aan het typen bent).
setInterval(() => { if (!document.hidden && $('tk-form').hidden) load(); }, 60000);
