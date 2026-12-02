// Gedeelde hulp voor Werving (Kandidaten en Klanten), overgenomen uit de Recruitment Hub.
import { api } from './api.js';

export const PROVINCES = ['Drenthe', 'Flevoland', 'Friesland', 'Gelderland', 'Groningen', 'Limburg', 'Noord-Brabant', 'Noord-Holland', 'Overijssel', 'Utrecht', 'Zeeland', 'Zuid-Holland'];
export const COUNTRIES = ['Nederland', 'België', 'Duitsland', 'Polen', 'Roemenië', 'Bulgarije', 'Spanje', 'Portugal', 'Verenigd Koninkrijk'];

export const ICON_EDIT = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

// Alle gebruikersinvoer gaat door esc() voordat hij in innerHTML komt.
export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
export function opts(list, first) {
  return (first ? `<option value="">${esc(first)}</option>` : '') + list.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join('');
}
export const $ = (id) => document.getElementById(id);

export function fmtDay(s) {
  if (!s) return '';
  const p = String(s).split('-');
  if (p.length !== 3) return s;
  return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
}
export function fmtShort(s) {
  const p = String(s || '').split('-');
  if (p.length !== 3) return s || '';
  return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtStamp(t) {
  const d = new Date(t);
  return `${d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })} ${d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`;
}

// Nederlandse nummers altijd in dezelfde vorm: mobiel "+31 6 12345678", vast "+31 10 1234567" of "+31 413 123456".
// Buitenlandse of onherkenbare nummers blijven zoals ze zijn.
const AREA2 = ['10', '13', '15', '20', '23', '24', '26', '30', '33', '35', '36', '38', '40', '43', '45', '46', '50', '53', '55', '58',
  '70', '71', '72', '73', '74', '75', '76', '77', '78', '79', '85', '88', '97'];
export function fmtPhone(v) {
  const raw = String(v == null ? '' : v).trim();
  if (!raw) return '';
  let n = raw.replace(/\D/g, '');
  if (raw.startsWith('+') || raw.startsWith('00')) {
    n = n.replace(/^00/, '');
    if (!n.startsWith('31')) return raw; // buitenlands nummer
    n = n.slice(2);
  } else if (n.startsWith('31') && n.length >= 11) n = n.slice(2);
  n = n.replace(/^0+/, '');
  if (n.length !== 9) return raw;
  if (n.startsWith('6')) return `+31 6 ${n.slice(1)}`;
  const a = AREA2.includes(n.slice(0, 2)) ? 2 : 3;
  return `+31 ${n.slice(0, a)} ${n.slice(a)}`;
}

export function row(label, html) {
  return `<div class="rw"><div class="k">${label}</div><div class="v${html ? '' : ' dash'}">${html || '–'}</div></div>`;
}

// Gegevens uit Zoho Recruit die geen eigen plek in de app hebben (bij het importeren bewaard onder "recruit").
export function recruitCard(d) {
  const x = d && d.recruit && typeof d.recruit === 'object' ? d.recruit : null;
  if (!x || !Object.keys(x).length) return '';
  const rows = Object.entries(x).map(([k, v]) => {
    const long = typeof v === 'string' && (v.length > 80 || v.includes('\n'));
    return row(esc(k), long ? `<div class="ktext">${esc(v)}</div>` : esc(v));
  }).join('');
  return `<section class="pcard full"><h2>Overige gegevens uit Recruit</h2>${rows}</section>`;
}

export function datalists() {
  return `<datalist id="dl-prov">${PROVINCES.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>` +
    `<datalist id="dl-country">${COUNTRIES.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>`;
}

// Eenvoudige fade: de browser vervaagt het oude beeld naar het nieuwe. Zonder die functie of bij "minder beweging" springt het gewoon over.
export function fade(update) {
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || calm) { update(); return; }
  document.startViewTransition(update);
}

// Praten met /api/candidates of /api/clients. Elke fout wordt een Error met een Nederlandse melding.
export function store(path) {
  async function call(body, method) {
    const res = await api(path, body, method);
    if (!res.ok) throw new Error(res.data.error || 'Opslaan niet gelukt. Probeer het opnieuw.');
    return res.data;
  }
  return {
    list: async () => (await call()).items,
    add: async (data) => (await call({ data }, 'POST')).item,
    update: async (id, data) => (await call({ id, data }, 'PUT')).item,
    remove: async (id) => call({ id, confirm: true }, 'DELETE'),
  };
}

// Kiezen uit een lijst (meerdere), met zoeken en chips: talen, hoofdbranche, sub-branche.
export function picker(id, label, options, { placeholder = 'Zoek en kies…', none = 'Geen keuze gevonden', keepUnknown = false } = {}) {
  let sel = [];
  const chips = () => {
    $(`${id}-chips`).innerHTML = sel.map((v) => `<span class="chip">${esc(v)}<button type="button" data-rm="${esc(v)}" aria-label="Verwijder ${esc(v)}">×</button></span>`).join('');
  };
  const matches = () => {
    const q = $(`${id}-in`).value.trim().toLowerCase();
    return options.filter((o) => !sel.includes(o) && o.toLowerCase().includes(q));
  };
  const show = () => {
    const m = matches();
    const box = $(`${id}-list`);
    box.innerHTML = m.length
      ? m.map((o, i) => `<button type="button" data-pick="${esc(o)}"${i === 0 ? ' class="on"' : ''}>${esc(o)}</button>`).join('')
      : `<div class="none">${esc(none)}</div>`;
    box.hidden = false;
    $(`${id}-in`).setAttribute('aria-expanded', 'true');
  };
  const hide = () => {
    const b = $(`${id}-list`);
    if (b) { b.hidden = true; $(`${id}-in`).setAttribute('aria-expanded', 'false'); }
  };
  const add = (v) => {
    if (v && !sel.includes(v)) sel.push(v);
    $(`${id}-in`).value = '';
    chips();
    hide();
  };
  return {
    html: () => `<div class="wide langbox"><label for="${id}-in">${esc(label)}</label><div class="chips" id="${id}-chips"></div>` +
      `<input id="${id}-in" type="search" placeholder="${esc(placeholder)}" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="${id}-list"><div class="langlist" id="${id}-list" hidden></div></div>`,
    wire() {
      const inp = $(`${id}-in`);
      for (const ev of ['focus', 'click', 'input']) inp.addEventListener(ev, show);
      inp.addEventListener('blur', hide);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); const m = matches(); if (m.length) add(m[0]); }
        else if (e.key === 'Backspace' && !inp.value && sel.length) { sel.pop(); chips(); show(); }
        else if (e.key === 'Escape') { hide(); e.stopPropagation(); }
      });
      $(`${id}-list`).addEventListener('mousedown', (e) => {
        e.preventDefault(); // houdt de focus in het zoekveld
        const b = e.target.closest('button[data-pick]');
        if (b) add(b.dataset.pick);
      });
      $(`${id}-chips`).addEventListener('click', (e) => {
        const b = e.target.closest('button[data-rm]');
        if (!b) return;
        sel = sel.filter((x) => x !== b.dataset.rm);
        chips();
      });
    },
    get: () => sel.slice(),
    set(a) { sel = (a || []).filter((x) => keepUnknown || options.includes(x)); if ($(`${id}-chips`)) chips(); hide(); },
  };
}
