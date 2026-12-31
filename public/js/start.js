// Startpagina.
// - Iedereen: notities (beheerders kunnen ze plaatsen en weghalen).
// - Beheerders en medewerkers: twee blokjes, "Wachtwoord wijzigen" en een mini-agenda met de 3 belangrijkste afspraken
//   van vandaag uit de gedeelde Makcs Agenda. De rest staat in de bovenbalk.
// - Klanten: tegels naar hun onderdelen, gegroepeerd zoals in het menu.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { menuFor, pageFor, HOME } from './roles.js';
import { playIntroIfQueued } from './intro.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, text) => Object.assign(document.createElement(tag), props, text === undefined ? {} : { textContent: text });
const show = (id, text) => { $(id).textContent = text || ''; $(id).hidden = !text; };

playIntroIfQueued(); // net ingelogd? dan eerst de logo-intro over de pagina heen
const me = await setupPage();
const isAdmin = me.role === 'beheerder';
const isStaff = isAdmin || me.role === 'medewerker';
const hour = new Date().getHours();
$('greeting').textContent = `${hour < 12 ? 'Goedemorgen' : hour < 18 ? 'Goedemiddag' : 'Goedenavond'}, ${me.name}`;
const todayText = new Date().toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
$('today').textContent = todayText.charAt(0).toUpperCase() + todayText.slice(1);
if (isStaff) {
  $('home-grid').classList.add('two');
  document.body.classList.add('fit'); // op de computer past de startpagina precies in beeld (geen scrollen)
}
$('lead').textContent = !isStaff
  ? 'Fijn dat je er bent. Hieronder vind je alles wat voor jou klaarstaat.'
  : 'Fijn dat je er bent. Dit staat er vandaag voor je klaar.';
if (isAdmin && me.encryption === 'uit') {
  $('lead').textContent += ' Let op: de versleuteling van persoonsgegevens staat nog uit. Deze versie van Makcs ziet geen DATA_KEY: zet hem in Vercel bij Production én Preview en deploy opnieuw.';
} else if (isAdmin && me.encryption === 'ongeldig') {
  $('lead').textContent += ' Let op: DATA_KEY in Vercel is ongeldig (moet 32 bytes base64 zijn, 44 tekens eindigend op =). Maak een nieuwe sleutel en deploy opnieuw.';
}
// Korte samenvatting van de dag in de banner.
const chips = { notes: null, agenda: null };
function renderChips() {
  const list = [];
  if (chips.agenda !== null) list.push(chips.agenda === 0 ? 'Geen afspraken vandaag' : `${chips.agenda} afspra${chips.agenda === 1 ? 'ak' : 'ken'} vandaag`);
  if (chips.notes !== null) list.push(chips.notes === 0 ? 'Geen nieuwe notities' : `${chips.notes} notitie${chips.notes === 1 ? '' : 's'}`);
  $('chips').replaceChildren(...list.map((t) => el('li', {}, t)));
}

// Vriendelijke melding voor een leeg vak, met eventueel een knop.
function emptyState(icon, title, text, action) {
  const li = el('li', { className: 'empty-state' });
  li.append(el('span', { className: 'es-icon', 'aria-hidden': 'true' }, icon), el('strong', {}, title), el('span', {}, text));
  if (action) {
    const b = el('button', { type: 'button', className: 'solid-btn' }, action.label);
    b.addEventListener('click', action.onClick);
    li.append(b);
  }
  return li;
}

/* ---------- notities ---------- */
const when = (t) => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });

function noteItem(n) {
  const li = el('li', { className: 'note' });
  const initials = n.author.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const body = el('div', { className: 'note-body' });
  const meta = el('div', { className: 'note-meta' });
  meta.append(el('span', {}, `${n.author} · ${when(n.at)}`));
  body.append(el('p', { className: 'note-text' }, n.text), meta);
  li.append(el('span', { className: 'note-avatar', 'aria-hidden': 'true' }, initials || '•'), body);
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
  chips.notes = list.length;
  renderChips();
  $('note-list').replaceChildren(...(list.length ? list.map(noteItem) : [isAdmin
    ? emptyState('💬', 'Nog geen notities', 'Zet hier een bericht klaar voor het hele team.', { label: 'Schrijf de eerste notitie', onClick: () => $('note-new').click() })
    : emptyState('💬', 'Geen nieuwe notities', 'Zodra er nieuws is, lees je het hier.')]));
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

/* ---------- beheerders en medewerkers: wachtwoord + mini-agenda (Makcs Agenda) ---------- */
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
  }) : [ok
    ? emptyState('☀️', 'Geen afspraken vandaag', 'Een rustige dag. Iets inplannen?', { label: 'Afspraak toevoegen', onClick: () => $('ag-add-btn').click() })
    : el('li', { className: 'empty-line' }, 'De agenda kan nu niet worden geladen.')]));
  chips.agenda = ok ? data.total : null;
  renderChips();
  const more = ok ? data.total - items.length : 0;
  show('ag-more', more > 0 ? `en nog ${more} andere afspra${more === 1 ? 'ak' : 'ken'}` : '');
}

if (isStaff) {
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
  /* ---------- klanten: tegels ---------- */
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
