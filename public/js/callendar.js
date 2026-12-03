// Callendar: per Plaud (Casper of JayJay) een maandkalender met gesprekken. Alleen voor beheerders.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { cleanSummary } from './plaudtext.js';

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

/* ---------- koppeling met Plaud ---------- */
const accounts = {};
let devices = []; // Plauds (serienummers) in de gedeelde teamruimte
// Tijd van de laatste keer ophalen (vandaag alleen de tijd, anders met datum ervoor).
const stamp = (t) => {
  if (!t) return '—';
  const d = new Date(t);
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })} ${time}`;
};
let syncing = false;

async function loadAccounts() {
  const { ok, data } = await api('/api/plaud').catch(() => ({ ok: false, data: {} }));
  if (ok) { for (const a of data.accounts) accounts[a.owner] = a; devices = data.devices || []; }
}

function renderConn(note = '', bad = false) {
  const a = accounts[state.owner] || { connected: false };
  const box = $('conn');
  const name = `Plaud ${NAMES[state.owner]}`;
  const parts = [];
  if (a.connected || a.viaOther) {
    box.className = 'plaud-conn on';
    // Verwijderen: eigen koppeling weg, of (via de koppeling van de ander) alleen de gekozen Plaud.
    const off = el('button', { type: 'button', className: 'danger-link' }, 'Verwijderen');
    off.addEventListener('click', async () => {
      if (!off.classList.contains('sure')) { off.classList.add('sure'); off.textContent = 'Zeker weten?'; return; }
      const body = a.connected ? { action: 'disconnect', owner: state.owner } : { action: 'device', owner: state.owner, serial: '' };
      const { ok, data } = await api('/api/plaud', body).catch(() => ({ ok: false, data: {} }));
      if (data.account) accounts[state.owner] = data.account;
      renderConn(ok ? '' : data.error || 'Verwijderen lukt nu niet.', !ok);
      if (ok) load();
    });
    if (a.device) {
      // Alleen naam + tijd van de laatste keer ophalen, en rechts Verwijderen.
      const line = el('p', { className: 'pc-line' });
      line.append(el('span', { className: 'pc-dot', 'aria-hidden': 'true' }), el('strong', {}, `${name} is gekoppeld`), el('span', { className: 'muted' }, ` · ${syncing ? 'bezig…' : stamp(a.lastSync)}`));
      parts.push(line, off);
    } else {
      // Gedeelde teamruimte: kies welke Plaud bij deze CALLendar hoort.
      const q = el('p', { className: 'pc-line' });
      q.append(el('strong', {}, `Welke Plaud is van ${NAMES[state.owner]}?`));
      if (!devices.length) q.append(el('span', { className: 'muted' }, syncing ? ' · opnames worden opgehaald…' : ' · nog geen opnames gevonden'));
      parts.push(q);
      if (a.connected) parts.push(off);
      const takenBy = (serial) => Object.values(accounts).find((x) => x.device === serial && x.owner !== state.owner);
      const list = el('div', { className: 'pc-devices' });
      for (const d of devices) {
        const b = el('button', { type: 'button', className: 'pc-device' });
        const day = d.latestDay ? new Date(`${d.latestDay}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : '';
        const other = takenBy(d.serial);
        b.append(
          el('strong', {}, `Plaud ···${d.serial.slice(-4)}`),
          el('span', {}, `${d.count} opname${d.count === 1 ? '' : 's'}${other ? ` · nu bij ${NAMES[other.owner]}` : ''}`),
          el('span', { className: 'muted' }, `Laatste: ${d.latestTitle}${day ? ` (${day})` : ''}`),
        );
        b.addEventListener('click', async () => {
          const { ok, data } = await api('/api/plaud', { action: 'device', owner: state.owner, serial: d.serial }).catch(() => ({ ok: false, data: {} }));
          if (data.account) accounts[state.owner] = data.account;
          renderConn(ok ? '' : data.error || 'Kiezen lukt nu niet.', !ok);
          if (ok) load();
        });
        list.append(b);
      }
      if (devices.length) parts.push(list);
    }
  } else {
    box.className = 'plaud-conn';
    const intro = el('p', { className: 'pc-line' });
    intro.append(el('strong', {}, `Koppel ${name}`), el('span', { className: 'muted' }, ' · dan komen de opnames vanzelf in de CALLendar, met samenvatting.'));
    const form = el('form', { className: 'pc-form' });
    if (!a.waitingForCode) {
      const email = el('input', { type: 'email', placeholder: 'E-mailadres van het Plaud-account', autocomplete: 'email', value: a.email || '' });
      email.setAttribute('aria-label', 'E-mailadres van het Plaud-account');
      const btn = el('button', { type: 'submit', className: 'solid-btn' }, 'Code sturen');
      form.append(email, btn);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        btn.disabled = true;
        const { ok, data } = await api('/api/plaud', { action: 'send-code', owner: state.owner, email: email.value }).catch(() => ({ ok: false, data: {} }));
        btn.disabled = false;
        if (data.account) accounts[state.owner] = data.account;
        renderConn(ok ? `Plaud heeft een code gestuurd naar ${email.value.trim()}.` : data.error || 'Code sturen lukt nu niet.', !ok);
      });
    } else {
      const code = el('input', { type: 'text', placeholder: 'Code uit de mail van Plaud', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 20 });
      code.setAttribute('aria-label', 'Code uit de mail van Plaud');
      const btn = el('button', { type: 'submit', className: 'solid-btn' }, 'Koppelen');
      const again = el('button', { type: 'button', className: 'ghost-btn' }, 'Ander e-mailadres');
      again.addEventListener('click', () => { accounts[state.owner] = { ...a, waitingForCode: false }; renderConn(); });
      form.append(code, btn, again);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        btn.disabled = true;
        const { ok, data } = await api('/api/plaud', { action: 'verify', owner: state.owner, code: code.value }).catch(() => ({ ok: false, data: {} }));
        btn.disabled = false;
        if (data.account) accounts[state.owner] = data.account;
        if (!ok) return renderConn(data.error || 'Koppelen lukt nu niet.', true);
        renderConn();
        doSync(true);
      });
      setTimeout(() => code.focus(), 0);
    }
    parts.push(intro, form);
  }
  if (note) parts.push(el('p', { className: bad ? 'error' : 'pc-note' }, note));
  else if (a.lastError) parts.push(el('p', { className: 'error' }, a.lastError));
  box.replaceChildren(...parts);
}

// Nieuwe opnames ophalen. Automatisch bij openen als het langer dan 10 minuten geleden is.
async function doSync(force) {
  const a = accounts[state.owner];
  if (!(a?.connected || a?.viaOther) || syncing) return;
  // Hooguit eens per minuut (ging het de vorige keer mis, dan meteen opnieuw).
  if (!force && !a.lastError && a.lastSync && Date.now() - new Date(a.lastSync).getTime() < 60000) return;
  const owner = state.owner;
  syncing = true;
  renderConn();
  const { ok, data } = await api('/api/plaud', { action: 'sync', owner }).catch(() => ({ ok: false, data: {} }));
  syncing = false;
  if (data.account) accounts[owner] = data.account;
  const before = devices.length;
  if (data.devices) devices = data.devices;
  if (owner !== state.owner) return;
  const n = data.added || 0;
  renderConn(ok ? '' : data.error || 'Ophalen lukt nu niet.', !ok);
  if (ok && (n || data.updated || devices.length !== before)) load();
  // Er komen nog Plauds (serienummers) binnen en er is nog geen gekozen: snel nog een keer.
  if (ok && !accounts[owner]?.device && !devices.length && n) setTimeout(() => doSync(true), 31000);
}

function setOwner(owner) {
  state.owner = owner;
  document.querySelectorAll('.cal-owner button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.owner === owner)));
  document.title = `Callendar · Plaud ${NAMES[owner]}`;
  history.replaceState(null, '', `?plaud=${owner}`);
  renderConn();
  load();
  doSync(false);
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

// Plaud-samenvattingen zijn markdown; voor het lezen halen we de opmaaktekens weg.
const plain = cleanSummary;

// Transcript in een venster midden in beeld (sluiten met ×, Esc of klikken naast het venster).
function openTranscript(c) {
  const dlg = el('dialog', { className: 'cal-dialog' });
  const close = el('button', { type: 'button', className: 'cal-dialog-x' }, '×');
  close.setAttribute('aria-label', 'Sluiten');
  const day = new Date(`${c.day}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
  const head = el('div', { className: 'cal-dialog-head' });
  const h = el('div');
  h.append(el('h2', {}, 'Transcript'), el('p', { className: 'muted' }, `${cap(day)}${c.time ? ` · ${c.time}` : ''}${c.minutes != null ? ` · ${c.minutes} min` : ''}`));
  head.append(h, close);
  const body = el('div', { className: 'cal-dialog-body' });
  for (const line of c.transcript.split('\n')) {
    if (!line.trim()) continue;
    const m = line.match(/^\[(\d{1,3}:\d{2})\]\s*([^:]{1,60}):\s*(.*)$/);
    const p = el('p', { className: 'cal-tr' });
    if (m) p.append(el('span', { className: 'cal-tr-t' }, m[1]), el('b', {}, m[2]), el('span', {}, m[3]));
    else p.textContent = line;
    body.append(p);
  }
  dlg.append(head, body);
  const shut = () => dlg.close();
  close.addEventListener('click', shut);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) shut(); });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  close.focus();
}

/* ---------- gesprek koppelen aan een klant of contactpersoon ---------- */
let clientList = null; // klanten (met contactpersonen), één keer opgehaald
async function loadClients() {
  if (!clientList) {
    const { ok, data } = await api('/api/clients', undefined, 'GET').catch(() => ({ ok: false, data: {} }));
    if (!ok) throw new Error(data.error || 'Klanten ophalen lukt nu niet.');
    clientList = data.items || [];
  }
  return clientList;
}
const personName = (p) => [p.first, p.last].filter(Boolean).join(' ') || 'Contactpersoon';
// Alle keuzes: elke klant zelf, en elke contactpersoon bij die klant.
function choices(list) {
  const out = [];
  for (const k of list) {
    out.push({ client: k.id, contact: '', label: k.name || 'Naamloos', sub: k.type || 'Klant', hay: `${k.name || ''} ${k.city || ''}`.toLowerCase() });
    for (const p of Array.isArray(k.contacts) ? k.contacts : []) {
      out.push({ client: k.id, contact: p.id, label: personName(p), sub: k.name || 'Naamloos',
        hay: `${personName(p)} ${p.email || ''} ${p.phone || ''} ${p.mobile || ''} ${k.name || ''}`.toLowerCase() });
    }
  }
  return out;
}
function linkLabel(c) {
  const k = (clientList || []).find((x) => x.id === c.client);
  if (!k) return null;
  const p = c.contact && (k.contacts || []).find((x) => x.id === c.contact);
  return { href: `werving-klanten.html#klant=${encodeURIComponent(k.id)}`,
    text: p ? `${personName(p)} · ${k.name || 'Naamloos'}` : (k.name || 'Naamloos') };
}
async function saveLink(c, client, contact) {
  const { ok, data } = await api('/api/plaud-calls', { id: c.id, client, contact }, 'PUT').catch(() => ({ ok: false, data: {} }));
  if (!ok) throw new Error(data.error || 'Koppelen lukt nu niet.');
  Object.assign(c, { client: data.item.client, contact: data.item.contact });
}

function linkBox(c) {
  const box = el('div', { className: 'cal-link' });
  const draw = () => {
    const l = c.client ? linkLabel(c) : null;
    if (l) {
      const a = el('a', { href: l.href, className: 'cal-link-chip' }, l.text);
      const other = el('button', { type: 'button', className: 'link' }, 'Wijzig');
      const off = el('button', { type: 'button', className: 'link' }, 'Ontkoppelen');
      other.addEventListener('click', pick);
      off.addEventListener('click', async () => { try { await saveLink(c, '', ''); draw(); } catch (e) { off.textContent = e.message; } });
      box.replaceChildren(el('span', { className: 'cal-link-lbl' }, 'Gekoppeld aan'), a, other, off);
    } else {
      const b = el('button', { type: 'button', className: 'solid-btn small cal-link-btn' }, 'Koppelen aan klant of contactpersoon');
      b.addEventListener('click', pick);
      box.replaceChildren(b);
    }
  };
  async function pick() {
    const q = el('input', { type: 'search', placeholder: 'Zoek klant of contactpersoon…', autocomplete: 'off' });
    q.setAttribute('aria-label', 'Zoek klant of contactpersoon');
    const list = el('ul', { className: 'cal-pick' });
    const cancel = el('button', { type: 'button', className: 'link' }, 'Annuleren');
    cancel.addEventListener('click', draw);
    box.replaceChildren(el('div', { className: 'cal-pick-row' }, ''), list);
    box.firstChild.append(q, cancel);
    let all = [];
    const fill = () => {
      const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const hits = all.filter((o) => words.every((w) => o.hay.includes(w))).slice(0, 8);
      list.replaceChildren(...(hits.length ? hits.map((o) => {
        const b = el('button', { type: 'button' });
        b.append(el('b', {}, o.label), el('small', {}, o.contact ? `Contactpersoon · ${o.sub}` : o.sub));
        b.addEventListener('click', async () => {
          b.disabled = true;
          try { await saveLink(c, o.client, o.contact); draw(); } catch (e) { list.replaceChildren(el('li', { className: 'muted' }, e.message)); }
        });
        const li = el('li'); li.append(b); return li;
      }) : [el('li', { className: 'muted' }, words.length ? 'Niets gevonden.' : 'Nog geen klanten.')]));
    };
    q.addEventListener('input', fill);
    q.focus();
    try { all = choices(await loadClients()); fill(); } catch (e) { list.replaceChildren(el('li', { className: 'muted' }, e.message)); }
  }
  draw();
  // Namen van klant en contactpersoon komen uit de klantenlijst; die halen we op de achtergrond op.
  if (c.client && !clientList) loadClients().then(draw, () => {});
  return box;
}

// Titel kort houden: datum en tijd vooraan eraf (staan al in het blauw) en maximaal 2 woorden.
const MONTHS = 'jan|feb|mrt|maa|apr|mei|jun|jul|aug|sep|okt|oct|nov|dec';
function shortTitle(t) {
  let s = String(t || '').trim();
  const date = new RegExp(`^(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}([-/.]\\d{2,4})?|\\d{1,2}\\s+(${MONTHS})[a-z]*\\.?(\\s+\\d{4})?)(\\s*[T ]?\\s*\\d{1,2}[:.]\\d{2}([:.]\\d{2})?)?\\s*[-–:|·,]?\\s*`, 'i');
  s = s.replace(date, '').replace(/^\d{1,2}[:.]\d{2}([:.]\d{2})?\s*[-–:|·,]?\s*/, '').trim();
  // Geen dubbele punten of andere leestekens: alleen woorden.
  const words = s.replace(/[:;,|·–]+/g, ' ').replace(/\s-\s/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2);
  // Geen los "met", "van", "de" … aan het eind.
  if (words.length === 2 && /^(met|van|over|voor|bij|aan|op|in|de|het|een|en|of|te|naar|om)$/i.test(words[1])) words.pop();
  return words.join(' ').replace(/[\s:;,.\-–|·]+$/, '');
}

function callItem(c) {
  const li = el('li', { className: `cal-call${c.plaud ? ' from-plaud' : ''}` });
  const top = el('div', { className: 'cal-call-top' });
  // Plaud noemt een opname standaard naar datum en tijd: die staat al in het blauw.
  const title = shortTitle(c.title);
  top.append(el('span', { className: 'cal-time' }, c.time || '—'));
  if (c.who || title) top.append(el('strong', { title: c.who ? '' : c.title }, c.who || title));
  if (c.minutes != null) top.append(el('span', { className: 'cal-min' }, `${c.minutes} min`));
  li.append(top);
  if (title && c.who) li.append(el('p', { className: 'cal-subject' }, title));
  li.append(linkBox(c));
  if (c.plaud) {
    if (c.summary) li.append(el('p', { className: 'cal-summary cal-clamp' }, plain(c.summary))); // maximaal 5 regels
    else if (c.pending) li.append(el('p', { className: 'muted' }, 'De samenvatting volgt zodra Plaud hem klaar heeft.'));
    if (c.transcript) {
      const t = el('button', { type: 'button', className: 'link cal-tr-btn' }, 'Transcript bekijken');
      t.addEventListener('click', () => openTranscript(c));
      li.append(t);
    }
  } else if (c.summary) li.append(el('p', { className: 'cal-summary' }, c.summary));
  const del = el('button', { type: 'button', className: 'danger-link' }, 'Verwijderen');
  del.addEventListener('click', async () => {
    if (!del.classList.contains('sure')) { del.classList.add('sure'); del.textContent = 'Zeker weten?'; return; }
    const { ok, data } = await api('/api/plaud-calls', { id: c.id, confirm: true }, 'DELETE').catch(() => ({ ok: false, data: {} }));
    if (ok) load(); else { del.textContent = data.error || 'Lukt nu niet'; }
  });
  li.append(del);
  return li;
}

/* ---------- navigatie ---------- */
const shift = (n) => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + n, 1); state.day = iso(state.month); load(); };
$('cal-prev').addEventListener('click', () => shift(-1));
$('cal-next').addEventListener('click', () => shift(1));
$('cal-today').addEventListener('click', () => { const t = new Date(); state.month = new Date(t.getFullYear(), t.getMonth(), 1); state.day = iso(t); load(); });
document.querySelectorAll('.cal-owner button').forEach((b) => b.addEventListener('click', async () => { await loadAccounts(); setOwner(b.dataset.owner); }));
await loadAccounts();
setOwner(state.owner);
// Zolang de CALLendar open staat: elke 2 minuten kijken of er nieuwe opnames zijn, en meteen als je terugkomt naar dit tabblad.
setInterval(() => { if (!document.hidden) doSync(false); }, 2 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) doSync(false); });
