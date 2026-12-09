// Planning → Makcs Agenda: gedeelde maandagenda van beheerders en medewerkers.
// - Maand als kalender (ma t/m zo), rechts (op een telefoon: eronder) de gekozen dag met alle afspraken.
// - Elke afspraak hoort bij een collega; filter op iedereen, "mijn afspraken" of één collega.
// - Soorten: sollicitatie (gekoppeld aan een kandidaat), klant (gekoppeld aan een klant), intern,
//   en terugbellen: die komen vanzelf uit Werving → Beschikbaarheid (alleen lezen).
// - Afspraken uit Calendly komen later via de API binnen (bron "calendly") en zijn hier alleen te lezen.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';

const me = await setupPage();
document.body.classList.add('ag-fit');
const main = document.getElementById('main');
const $ = (id) => document.getElementById(id);

const KINDS = {
  sollicitatie: { label: 'Sollicitatie', link: 'Kandidaat' },
  klant: { label: 'Klantafspraak', link: 'Klant' },
  intern: { label: 'Intern / overig' },
  terugbellen: { label: 'Terugbellen' },
  calendly: { label: 'Calendly' },
};
const DAYS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const monthTitle = (y, m) => new Date(y, m, 1).toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
const dayTitle = (s) => parse(s).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
// Tijden in kwartieren (06:00 t/m 22:45). Een bestaande andere tijd blijft gewoon kiesbaar.
const QUARTERS = Array.from({ length: 68 }, (_, i) => `${pad(6 + Math.floor(i / 4))}:${pad((i % 4) * 15)}`);
const timeSel = (id, val, empty) => `<select id="${id}"><option value="">${empty}</option>` +
  [...new Set([...QUARTERS, ...(val ? [val] : [])])].sort().map((t) => `<option value="${t}"${t === val ? ' selected' : ''}>${t}</option>`).join('') + '</select>';
const timeText = (e) => (e.time ? (e.end ? `${e.time}–${e.end}` : e.time) : 'Hele dag');

const startCursor = (() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; })();
let cursor = { ...startCursor };
let selected = today();
let who = ''; // '' = iedereen, 'me' = mijn afspraken, anders een gebruikersnaam
const hidden = new Set(); // soorten die uit staan
let data = null; // { items, callbacks, people }
let loadError = '';
let editing = null; // afspraak in het venster (null = nieuw)

/* ---------- laden ---------- */
function gridDays() {
  const first = new Date(cursor.y, cursor.m, 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return iso(d); });
}
async function load() {
  const days = gridDays();
  const { ok, data: d } = await api(`/api/agenda?from=${days[0]}&to=${days[41]}`).catch(() => ({ ok: false, data: {} }));
  if (!ok) { loadError = d.error || 'De agenda kan nu niet worden geladen.'; data = data || { items: [], callbacks: [], people: [] }; } else { loadError = ''; data = d; }
  render();
}

function events() {
  const all = [...(data?.items || []), ...(data?.callbacks || [])];
  return all.filter((e) => !hidden.has(e.kind) && (who === '' || e.kind === 'terugbellen' || (who === 'me' ? e.owner === me.username : e.owner === who)));
}
function byDay() {
  const map = new Map();
  for (const e of events().sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title, 'nl'))) {
    if (!map.has(e.day)) map.set(e.day, []);
    map.get(e.day).push(e);
  }
  return map;
}

/* ---------- tekenen ---------- */
function shell() {
  main.innerHTML = '<div class="titlebar"><h1>Makcs Agenda</h1><button type="button" class="btn primary" data-act="new">+ Nieuwe afspraak</button></div>' +
    '<div class="ag-bar"><div class="ag-nav"><button type="button" class="btn ag-arrow" data-act="prev" aria-label="Vorige maand">‹</button>' +
    '<h2 id="ag-month"></h2><button type="button" class="btn ag-arrow" data-act="next" aria-label="Volgende maand">›</button>' +
    '<button type="button" class="btn small" data-act="today">Vandaag</button></div>' +
    '<div class="ag-filters"><select id="ag-who" aria-label="Wiens afspraken"></select><div class="ag-kinds" id="ag-kinds"></div></div></div>' +
    '<div class="ag-wrap"><div class="ag-cal"><div class="ag-head">' + DAYS.map((d) => `<span>${d}</span>`).join('') + '</div><div class="ag-grid" id="ag-grid"></div></div>' +
    '<aside class="ag-day" id="ag-day" aria-live="polite"></aside></div><p class="msg bad" id="ag-err" role="alert"></p>' +
    '<dialog class="ag-dialog" id="ag-dlg"></dialog>';
  main.addEventListener('click', onClick);
  $('ag-who').addEventListener('change', (e) => { who = e.target.value; render(); });
}

function render() {
  $('ag-month').textContent = monthTitle(cursor.y, cursor.m);
  $('ag-err').textContent = loadError;
  // Filter: iedereen / mijn afspraken / per collega
  const people = (data?.people || []).filter((p) => p.username !== me.username);
  const opts = [['', 'Iedereen'], ['me', 'Mijn afspraken'], ...people.map((p) => [p.username, p.name])];
  const sel = $('ag-who');
  const sig = opts.map((o) => o[0]).join('|');
  if (sel.dataset.sig !== sig) { sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(''); sel.dataset.sig = sig; }
  sel.value = who;
  $('ag-kinds').innerHTML = Object.entries(KINDS).map(([k, o]) =>
    `<button type="button" class="ag-kind k-${k}${hidden.has(k) ? ' off' : ''}" data-act="kind" data-kind="${k}" aria-pressed="${!hidden.has(k)}"><i></i>${o.label}</button>`).join('');

  const map = byDay();
  const t = today();
  $('ag-grid').innerHTML = gridDays().map((d) => {
    const list = map.get(d) || [];
    const inMonth = parse(d).getMonth() === cursor.m;
    const cls = ['ag-cell', inMonth ? '' : 'out', d === t ? 'today' : '', d === selected ? 'sel' : '', list.length ? 'has' : ''].filter(Boolean).join(' ');
    const shown = list; // wat niet past, verbergt fitCells() en telt het mee bij "+n meer"
    return `<div class="${cls}" data-act="day" data-day="${d}" role="button" tabindex="0" aria-label="${esc(dayTitle(d))}, ${list.length} afspraken">` +
      `<span class="ag-num">${parse(d).getDate()}</span>` +
      `<div class="ag-evs">${shown.map((e) => `<span class="ag-ev k-${e.kind}" data-act="open" data-id="${esc(e.id)}" title="${esc(`${timeText(e)} ${e.title}`)}">` +
        `${e.time ? `<b>${esc(e.time)}</b> ` : ''}${esc(e.title)}</span>`).join('')}` +
      `<span class="ag-more" hidden></span></div>` +
      `<span class="ag-dots">${list.slice(0, 4).map((e) => `<i class="k-${e.kind}"></i>`).join('')}</span></div>`;
  }).join('');
  renderDay(map.get(selected) || []);
  fitCells();
}

// Toon per dag zoveel afspraken als er in het vakje passen; de rest wordt "+n meer".
function fitCells() {
  for (const cell of document.querySelectorAll('#ag-grid .ag-cell')) {
    const evs = cell.querySelector('.ag-evs');
    if (!evs || getComputedStyle(evs).display === 'none') continue;
    const chips = [...evs.querySelectorAll('.ag-ev')];
    const more = evs.querySelector('.ag-more');
    chips.forEach((c) => { c.hidden = false; });
    more.hidden = true;
    let shown = chips.length;
    const over = () => cell.scrollHeight > cell.clientHeight + 1;
    while (shown > 0 && over()) {
      chips[--shown].hidden = true;
      more.textContent = `+${chips.length - shown} meer`;
      more.hidden = false;
    }
    if (over()) more.hidden = true;
  }
}
let fitTimer = 0;
addEventListener('resize', () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitCells, 80); });

function renderDay(list) {
  const links = (e) => [
    e.candidateId ? `<a href="/werving-kandidaten.html#kandidaat=${encodeURIComponent(e.candidateId)}">${esc(e.candidateName || 'Kandidaat')}</a>` : '',
    e.clientId ? `<a href="/werving-klanten.html#klant=${encodeURIComponent(e.clientId)}">${esc(e.clientName || 'Klant')}</a>` : '',
  ].filter(Boolean).join(' · ');
  $('ag-day').innerHTML = `<div class="ag-day-head"><h2>${esc(dayTitle(selected))}</h2>` +
    `<button type="button" class="btn ag-add" data-act="new" data-day="${selected}" aria-label="Nieuwe afspraak op deze dag" title="Nieuwe afspraak op deze dag">+</button></div>` +
    (list.length ? `<ul class="ag-list">${list.map((e) => `<li class="k-${e.kind}">` +
      `<button type="button" class="ag-item" data-act="open" data-id="${esc(e.id)}"><span class="ag-time">${esc(timeText(e))}</span>` +
      `<span class="ag-what"><b>${esc(e.title)}</b><small>${esc(KINDS[e.kind]?.label || '')}${e.ownerName ? ` · ${esc(e.ownerName)}` : ''}${e.source === 'calendly' ? ' · via Calendly' : ''}${e.important ? ' · belangrijk' : ''}</small></span>` +
      `${e.ownerName ? `<span class="avatar xs" title="${esc(e.ownerName)}">${esc(initials(e.ownerName))}</span>` : ''}</button>` +
      `${links(e) ? `<div class="ag-links">${links(e)}</div>` : ''}${e.note ? `<p class="ag-note">${esc(e.note)}</p>` : ''}</li>`).join('')}</ul>`
      : '<p class="ag-empty">Geen afspraken op deze dag.</p>');
}

/* ---------- venster: nieuwe afspraak / wijzigen ---------- */
function openDialog(e, day) {
  editing = e || null;
  const v = e || { day: day || selected, time: '', end: '', title: '', kind: 'intern', owner: me.username, note: '', important: false, candidateId: '', candidateName: '', clientId: '', clientName: '' };
  const ro = Boolean(e && (e.readOnly || e.source === 'calendly'));
  const people = data?.people || [];
  const dlg = $('ag-dlg');
  dlg.innerHTML = `<form method="dialog" class="ag-form" id="ag-form" novalidate>` +
    `<div class="ag-form-head"><h2>${ro ? esc(v.title) : e ? 'Afspraak wijzigen' : 'Nieuwe afspraak'}</h2><button type="button" class="link" data-act="close" aria-label="Sluiten">✕</button></div>` +
    (ro ? readOnlyBody(v) :
      '<div class="ag-kindpick" role="radiogroup" aria-label="Soort">' + ['sollicitatie', 'klant', 'intern'].map((k) =>
        `<label class="k-${k}"><input type="radio" name="kind" value="${k}"${v.kind === k ? ' checked' : ''}><span><i></i>${KINDS[k].label}</span></label>`).join('') + '</div>' +
      `<label class="ag-f"><span>Omschrijving</span><input type="text" id="ag-title" maxlength="200" value="${esc(v.title)}" placeholder="Bijvoorbeeld: kennismaking, intake, overleg" required></label>` +
      '<div class="ag-row3">' +
      `<label class="ag-f"><span>Datum</span><input type="date" id="ag-date" value="${esc(v.day)}" required></label>` +
      `<label class="ag-f"><span>Van</span>${timeSel('ag-time', v.time, 'Hele dag')}</label>` +
      `<label class="ag-f"><span>Tot</span>${timeSel('ag-end', v.end, '—')}</label></div>` +
      `<label class="ag-f"><span>Voor wie</span><select id="ag-owner">${people.map((p) => `<option value="${esc(p.username)}"${p.username === (v.owner || '') ? ' selected' : ''}>${esc(p.name)}${p.username === me.username ? ' (ik)' : ''}</option>`).join('')}<option value=""${!v.owner ? ' selected' : ''}>Iedereen / niemand in het bijzonder</option></select></label>` +
      picker('candidate', 'Kandidaat', v.candidateId, v.candidateName) + picker('client', 'Klant', v.clientId, v.clientName) +
      `<label class="ag-f"><span>Notitie <i>(optioneel)</i></span><textarea id="ag-note" maxlength="1000" rows="3">${esc(v.note)}</textarea></label>` +
      `<label class="check"><input type="checkbox" id="ag-imp"${v.important ? ' checked' : ''}> Belangrijk (komt bovenaan in de mini-agenda op Start)</label>` +
      '<p class="msg bad" id="ag-msg" role="alert"></p>' +
      `<div class="ag-acts">${e ? '<button type="button" class="btn danger-link" data-act="del">Verwijderen</button>' : ''}<span></span>` +
      '<button type="button" class="btn" data-act="close">Annuleren</button><button type="submit" class="btn primary">Opslaan</button></div>') +
    '</form>';
  dlg.dataset.cand = v.candidateId || ''; dlg.dataset.client = v.clientId || '';
  if (!ro) {
    syncKind();
    $('ag-form').addEventListener('submit', (ev) => { ev.preventDefault(); save(); });
    $('ag-form').addEventListener('change', (ev) => {
      if (ev.target.name === 'kind') syncKind();
      // Begintijd gekozen en nog geen (geldige) eindtijd? Dan standaard een uur later.
      if (ev.target.id === 'ag-time') {
        const t = ev.target.value; const end = $('ag-end');
        if (!t) end.value = '';
        else if (!end.value || end.value <= t) { const i = QUARTERS.indexOf(t); end.value = QUARTERS[Math.min(i + 4, QUARTERS.length - 1)] > t ? QUARTERS[Math.min(i + 4, QUARTERS.length - 1)] : ''; }
      }
    });
    $('ag-form').addEventListener('input', onPickInput);
  }
  dlg.addEventListener('click', onDialogClick);
  dlg.showModal();
  if (!ro) $('ag-title').focus();
}
function readOnlyBody(v) {
  const rows = [['Wanneer', `${dayTitle(v.day)}, ${timeText(v)}`], ['Soort', KINDS[v.kind]?.label || ''],
    v.ownerName ? ['Voor wie', v.ownerName] : null, v.note ? ['Notitie', v.note] : null].filter(Boolean);
  const link = v.candidateId ? `<a class="btn" href="${v.kind === 'terugbellen' ? '/werving-beschikbaarheid.html' : `/werving-kandidaten.html#kandidaat=${encodeURIComponent(v.candidateId)}`}">${v.kind === 'terugbellen' ? 'Naar Beschikbaarheid' : 'Naar de kandidaat'}</a>` : '';
  return `<dl class="ag-dl">${rows.map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>` +
    `<p class="ag-hint">${v.kind === 'terugbellen' ? 'Deze afspraak komt uit Werving → Beschikbaarheid (Terugbellen volgende week). Bellen en afronden doe je daar.' : 'Deze afspraak is via Calendly geboekt en kan hier niet worden gewijzigd.'}</p>` +
    `<p class="msg bad" id="ag-msg" role="alert"></p><div class="ag-acts">${v.source === 'calendly' ? '<button type="button" class="btn danger-link" data-act="del">Verwijderen</button>' : ''}<span></span>${link}<button type="button" class="btn primary" data-act="close">Sluiten</button></div>`;
}
function picker(name, label, id, text) {
  return `<div class="ag-f ag-pick" id="ag-pick-${name}"><span>${label}</span>` +
    `<div class="ag-chosen"${id ? '' : ' hidden'}><b>${esc(text || '')}</b><button type="button" class="link" data-act="unpick" data-pick="${name}">Wijzigen</button></div>` +
    `<input type="search" class="ag-q" data-pick="${name}" placeholder="Zoek op naam…" autocomplete="off"${id ? ' hidden' : ''}>` +
    '<ul class="ag-results" hidden></ul></div>';
}
function syncKind() {
  const k = $('ag-form').querySelector('input[name=kind]:checked')?.value || 'intern';
  $('ag-pick-candidate').hidden = k !== 'sollicitatie';
  $('ag-pick-client').hidden = k !== 'klant';
}
let searchTimer = null;
function onPickInput(ev) {
  const inp = ev.target.closest('.ag-q');
  if (!inp) return;
  clearTimeout(searchTimer);
  const box = inp.parentElement.querySelector('.ag-results');
  const q = inp.value.trim();
  if (q.length < 2) { box.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    const kind = inp.dataset.pick === 'candidate' ? 'candidates' : 'clients';
    const { ok, data: d } = await api(`/api/agenda?search=${kind}&q=${encodeURIComponent(q)}`).catch(() => ({ ok: false, data: {} }));
    if (inp.value.trim() !== q) return;
    box.innerHTML = ok && d.items.length
      ? d.items.map((x) => `<li><button type="button" data-act="pick" data-pick="${inp.dataset.pick}" data-id="${esc(x.id)}" data-name="${esc(x.name)}"><b>${esc(x.name)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</button></li>`).join('')
      : '<li class="ag-none">Niets gevonden.</li>';
    box.hidden = false;
  }, 200);
}
function setPick(name, id, text) {
  const dlg = $('ag-dlg');
  dlg.dataset[name === 'candidate' ? 'cand' : 'client'] = id;
  const wrap = $(`ag-pick-${name}`);
  wrap.querySelector('.ag-chosen').hidden = !id;
  wrap.querySelector('.ag-chosen b').textContent = text || '';
  const q = wrap.querySelector('.ag-q'); q.hidden = Boolean(id); q.value = '';
  wrap.querySelector('.ag-results').hidden = true;
  if (!id) q.focus();
  if (id && !$('ag-title').value.trim()) $('ag-title').value = name === 'candidate' ? `Sollicitatiegesprek ${text}` : `Afspraak ${text}`;
}
async function onDialogClick(ev) {
  const dlg = $('ag-dlg');
  if (ev.target === dlg) { dlg.close(); return; } // klik naast het venster
  const b = ev.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'close') dlg.close();
  else if (act === 'pick') setPick(b.dataset.pick, b.dataset.id, b.dataset.name);
  else if (act === 'unpick') setPick(b.dataset.pick, '', '');
  else if (act === 'del') {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Zeker weten? Klik nog eens'; return; }
    const { ok, data: d } = await api('/api/agenda', { id: editing.id, confirm: true }, 'DELETE').catch(() => ({ ok: false, data: {} }));
    if (!ok) { $('ag-msg').textContent = d.error || 'Verwijderen lukt nu niet.'; return; }
    dlg.close(); load();
  }
}
async function save() {
  const kind = $('ag-form').querySelector('input[name=kind]:checked')?.value || 'intern';
  const dlg = $('ag-dlg');
  const body = {
    day: $('ag-date').value, time: $('ag-time').value, end: $('ag-end').value, title: $('ag-title').value, kind,
    owner: $('ag-owner').value, note: $('ag-note').value, important: $('ag-imp').checked,
    candidateId: kind === 'sollicitatie' ? dlg.dataset.cand || '' : '', clientId: kind === 'klant' ? dlg.dataset.client || '' : '',
  };
  const msg = $('ag-msg');
  if (!body.title.trim()) { msg.textContent = 'Geef de afspraak een omschrijving.'; $('ag-title').focus(); return; }
  if (!body.day) { msg.textContent = 'Kies een datum.'; return; }
  if (body.end && (!body.time || body.end <= body.time)) { msg.textContent = 'De eindtijd moet na de begintijd liggen.'; return; }
  const btn = $('ag-form').querySelector('[type=submit]'); btn.disabled = true;
  const { ok, data: d } = await api('/api/agenda', editing ? { id: editing.id, ...body } : body, editing ? 'PUT' : 'POST').catch(() => ({ ok: false, data: {} }));
  btn.disabled = false;
  if (!ok) { msg.textContent = d.error || 'Opslaan lukt nu niet. Probeer het nog eens.'; return; }
  dlg.close();
  selected = d.item.day;
  const day = parse(selected);
  if (day.getFullYear() !== cursor.y || day.getMonth() !== cursor.m) cursor = { y: day.getFullYear(), m: day.getMonth() };
  load();
}

/* ---------- klikken ---------- */
function findEvent(id) { return [...(data?.items || []), ...(data?.callbacks || [])].find((e) => String(e.id) === String(id)); }
function onClick(ev) {
  const b = ev.target.closest('[data-act]');
  if (!b || b.closest('#ag-dlg')) return;
  const act = b.dataset.act;
  if (act === 'prev' || act === 'next') {
    cursor = act === 'prev' ? (cursor.m ? { y: cursor.y, m: cursor.m - 1 } : { y: cursor.y - 1, m: 11 }) : (cursor.m < 11 ? { y: cursor.y, m: cursor.m + 1 } : { y: cursor.y + 1, m: 0 });
    selected = iso(new Date(cursor.y, cursor.m, 1));
    if (cursor.y === startCursor.y && cursor.m === startCursor.m) selected = today();
    load();
  } else if (act === 'today') { cursor = { ...startCursor }; selected = today(); load(); }
  else if (act === 'kind') { const k = b.dataset.kind; if (hidden.has(k)) hidden.delete(k); else hidden.add(k); render(); }
  else if (act === 'new') openDialog(null, b.dataset.day || selected);
  else if (act === 'open') { ev.stopPropagation(); const e = findEvent(b.dataset.id); if (e) { selected = e.day; render(); openDialog(e); } }
  else if (act === 'day') {
    const d = b.dataset.day;
    if (d === selected && !matchMedia('(max-width: 760px)').matches) { openDialog(null, d); return; } // tweede klik op een dag: nieuwe afspraak
    selected = d;
    const pd = parse(d);
    if (pd.getMonth() !== cursor.m) { cursor = { y: pd.getFullYear(), m: pd.getMonth() }; load(); return; }
    render();
  }
}
main.addEventListener('keydown', (ev) => {
  const cell = ev.target.closest?.('.ag-cell');
  if (cell && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); cell.click(); }
});

shell();
render();
load();
