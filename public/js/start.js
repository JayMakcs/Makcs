// Startpagina.
// - Iedereen: notities (beheerders kunnen ze plaatsen en weghalen).
// - Beheerders: twee blokjes, "Wachtwoord wijzigen" en een mini-agenda met de 3 belangrijkste afspraken van vandaag.
// - Medewerkers en klanten: tegels naar hun onderdelen, gegroepeerd zoals in het menu.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { menuFor, pageFor, HOME } from './roles.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, text) => Object.assign(document.createElement(tag), props, text === undefined ? {} : { textContent: text });
const show = (id, text) => { $(id).textContent = text || ''; $(id).hidden = !text; };

const me = await setupPage();
const isAdmin = me.role === 'beheerder';
const hour = new Date().getHours();
$('greeting').textContent = `${hour < 12 ? 'Goedemorgen' : hour < 18 ? 'Goedemiddag' : 'Goedenavond'}, ${me.name}`;
const todayText = new Date().toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
$('today').textContent = todayText.charAt(0).toUpperCase() + todayText.slice(1);
if (me.role === 'beheerder') $('home-grid').classList.add('two');

/* ---------- notities ---------- */
const when = (t) => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });

function noteItem(n) {
  const li = el('li', { className: 'note' });
  const meta = el('div', { className: 'note-meta' });
  meta.append(el('span', {}, `${n.author} · ${when(n.at)}`));
  li.append(el('p', { className: 'note-text' }, n.text), meta);
  if (isAdmin) {
    // Weghalen in twee stappen.
    const del = el('button', { type: 'button', className: 'link note-del' }, 'Weghalen');
    del.addEventListener('click', async () => {
      if (!del.classList.contains('sure')) { del.classList.add('sure'); del.textContent = 'Zeker weten?'; return; }
      const { ok, data } = await api('/api/notes', { id: n.id, confirm: true }, 'DELETE');
      if (ok) loadNotes(); else show('note-error', data.error || 'Weghalen lukt nu niet.');
    });
    meta.append(del);
  }
  return li;
}

async function loadNotes() {
  const { ok, data } = await api('/api/notes').catch(() => ({ ok: false, data: {} }));
  const list = ok ? data.notes : [];
  $('note-list').replaceChildren(...(list.length ? list.map(noteItem) : [el('li', { className: 'empty-line' }, 'Er zijn nog geen notities.')]));
}

if (isAdmin) {
  const compose = (open) => { $('note-form').hidden = !open; $('note-new').hidden = open; show('note-error'); if (open) $('note-text').focus(); };
  $('note-new').hidden = false;
  $('note-new').addEventListener('click', () => compose(true));
  $('note-cancel').addEventListener('click', () => { $('note-text').value = ''; $('note-count').textContent = '0 / 1000'; compose(false); });
  $('note-text').addEventListener('input', () => { $('note-count').textContent = `${$('note-text').value.length} / 1000`; });
  $('note-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    show('note-error');
    const text = $('note-text').value.trim();
    if (!text) return show('note-error', 'Schrijf eerst een notitie.');
    $('note-save').disabled = true;
    const { ok, data } = await api('/api/notes', { text }).catch(() => ({ ok: false, data: {} }));
    $('note-save').disabled = false;
    if (!ok) return show('note-error', data.error || 'Plaatsen lukt nu niet.');
    $('note-text').value = '';
    $('note-count').textContent = '0 / 1000';
    compose(false);
    loadNotes();
  });
}
loadNotes();

/* ---------- beheerders: wachtwoord + mini-agenda ---------- */
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

async function loadAgenda() {
  const { ok, data } = await api(`/api/agenda?day=${today}&top=3`).catch(() => ({ ok: false, data: {} }));
  // De 3 belangrijkste (server kiest: belangrijk eerst), getoond op tijd; zonder tijd (hele dag) bovenaan.
  const items = (ok ? data.items : []).slice().sort((x, y) => (x.time || '').localeCompare(y.time || ''));
  $('ag-list').replaceChildren(...(items.length ? items.map((a) => {
    const li = el('li', { className: `ag-item${a.important ? ' imp' : ''}` });
    li.append(el('span', { className: 'ag-time' }, a.time || 'Hele dag'), el('span', { className: 'ag-what' }, a.title));
    li.append(el('span', { className: 'ag-flag' }, a.important ? 'Belangrijk' : ''));
    return li;
  }) : [el('li', { className: 'empty-line' }, ok ? 'Geen afspraken vandaag.' : 'De agenda kan nu niet worden geladen.')]));
  const more = ok ? data.total - items.length : 0;
  show('ag-more', more > 0 ? `en nog ${more} andere afspra${more === 1 ? 'ak' : 'ken'}` : '');
}

if (isAdmin) {
  $('blocks').hidden = false;
  const toggle = (open) => { $('ag-form').hidden = !open; $('ag-add-btn').hidden = open; show('ag-error'); if (open) $('ag-title-in').focus(); };
  $('ag-add-btn').addEventListener('click', () => toggle(true));
  $('ag-cancel').addEventListener('click', () => { $('ag-form').reset(); toggle(false); });
  $('ag-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('ag-title-in').value.trim();
    if (!title) return show('ag-error', 'Geef de afspraak een omschrijving.');
    $('ag-save').disabled = true;
    const { ok, data } = await api('/api/agenda', { day: today, time: $('ag-time').value, title, important: $('ag-imp').checked })
      .catch(() => ({ ok: false, data: {} }));
    $('ag-save').disabled = false;
    if (!ok) return show('ag-error', data.error || 'Opslaan lukt nu niet.');
    $('ag-form').reset();
    toggle(false);
    loadAgenda();
  });
  loadAgenda();
} else {
  /* ---------- medewerkers en klanten: tegels ---------- */
  const tile = (p) => {
    const a = el('a', { className: 'tile', href: p.path });
    a.append(el('strong', {}, p.title), el('span', {}, p.text ?? ''));
    return a;
  };
  const group = (title, pages) => {
    const section = el('section', { className: 'tile-group' });
    const grid = el('div', { className: 'tiles' });
    grid.append(...pages.map(tile));
    section.append(el('h2', {}, title), grid);
    return section;
  };
  const menu = menuFor(me.role);
  const groups = menu.filter((e) => e.items).map((e) => group(e.title, e.items));
  groups.push(group('Overig', [...menu.filter((e) => !e.items && e.path !== HOME), pageFor('/wachtwoord.html')]));
  $('tiles').replaceChildren(...groups);
}
