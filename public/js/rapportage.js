// Rapportage (overgenomen uit de Recruitment Hub): dashboard met de telefoongesprekken uit het spreadsheet
// "Belregistratie Makcs" in Zoho Sheet. Totaaloverzicht, een pagina per medewerker (deze week of totaal) en een pdf-belrapport.
// De server (lib/api/rapportage.js) leest het spreadsheet; hier wordt alleen geteld en getekend. Alleen voor beheerders.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, $, fade, fmtShort } from './werving.js';

await setupPage();

const main = $('main');
const NI = 'Niet geïnteresseerd';
// Uitkomsten met elk een eigen kleur uit ons thema (s0–s5 in style.css).
const OUTCOMES = [['Succesvol', 's2'], ['Terugbellen', 's0'], ['Geen gehoor', 's3'], [NI, 's4'], ['Overig', 's5']];
const FIRST_WEEK = '2026-11-23'; // begin van de belregistratie
const DEFAULT_PEOPLE = ['Bryanna', 'Sophie'];

const st = { connected: null, rows: [], fetchedAt: null, error: '', busy: false, person: null, mode: 'week', note: '', noteBad: false };

/* ---------- rekenen ---------- */
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function outcome(r) {
  const u = norm(r.bereikt);
  if (/(geen|niet|weinig|nooit).{0,12}interes/.test(u)) return NI;
  if (/succes|interesse|afspraak|opdracht|plaatsing/.test(u) && !/niet/.test(u)) return 'Succesvol';
  if (/terugbel|later|callback/.test(u)) return 'Terugbellen';
  if (/geen gehoor|voicemail|niet bereikt|onbereikbaar/.test(u)) return 'Geen gehoor';
  return 'Overig';
}
// "Niet geïnteresseerd": de uitkomst zelf, of wat er bij Uitkomst staat (bijv. "Nu geen interesse").
const notInterested = (r) => r.u === NI || /(geen|niet|weinig|nooit).{0,12}interes/.test(norm(r.uitkomst));
const clientOf = (r) => r.bedrijf || r.naam || '';
const pad = (n) => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
function monday(iso) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); }
function weekNo(iso) {
  const t = new Date(`${iso}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 3);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - y) / 864e5 - 3 + ((y.getUTCDay() + 6) % 7)) / 7);
}
const thisMonday = () => monday(todayIso());
function lastWeeks() {
  const out = []; const m0 = thisMonday();
  for (const d = new Date(`${FIRST_WEEK}T00:00:00Z`); d.toISOString().slice(0, 10) <= m0; d.setUTCDate(d.getUTCDate() + 7)) out.push(d.toISOString().slice(0, 10));
  return (out.length ? out : [m0]).slice(-6);
}
function people() {
  const count = {};
  for (const r of st.rows) { const n = String(r.medewerker || '').trim(); if (n) { const k = n.charAt(0).toUpperCase() + n.slice(1); count[k] = (count[k] || 0) + 1; } }
  const names = Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b, 'nl'));
  for (const d of DEFAULT_PEOPLE) if (!names.some((n) => n.toLowerCase() === d.toLowerCase())) names.push(d);
  return names;
}
const samePerson = (r, name) => String(r.medewerker || '').trim().toLowerCase() === name.toLowerCase();

function stats(name) {
  const week = Boolean(name) && st.mode === 'week';
  const rows = st.rows
    .filter((r) => !name || (samePerson(r, name) && (!week || (r.datum && monday(r.datum) === thisMonday()))))
    .map((r) => ({ ...r, u: outcome(r) }));
  const ok = rows.filter((r) => r.u === 'Succesvol');
  const no = rows.filter(notInterested);
  const byDate = (a, b) => String(b.datum).localeCompare(String(a.datum));
  const att = rows.filter((r) => r.volgende.trim()).sort(byDate);
  let bars;
  if (week) {
    bars = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'].map((l, i) => {
      const d = new Date(`${thisMonday()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i); const iso = d.toISOString().slice(0, 10);
      const x = rows.filter((r) => r.datum === iso);
      return { l, all: x.length, ok: x.filter((r) => r.u === 'Succesvol').length };
    });
  } else {
    bars = lastWeeks().map((w) => {
      const x = rows.filter((r) => r.datum && monday(r.datum) === w);
      return { l: `wk ${weekNo(w)}`, all: x.length, ok: x.filter((r) => r.u === 'Succesvol').length };
    });
  }
  return {
    rows, n: rows.length, ok, no, att, bars, week,
    outs: OUTCOMES.map(([l, s]) => ({ l, s, v: rows.filter((r) => r.u === l).length })),
    best: ok.slice().sort(byDate).slice(0, 5),
  };
}

/* ---------- tekenen ---------- */
function donut(items) {
  const total = items.reduce((a, b) => a + b.v, 0);
  if (!total) return '<div class="rd-empty">Nog geen gegevens</div>';
  const r = 42; const C = 2 * Math.PI * r; let off = 0; let arcs = '';
  for (const it of items) {
    if (!it.v) continue;
    const len = (C * it.v) / total;
    arcs += `<circle class="arc ${it.s}" cx="55" cy="55" r="${r}" fill="none" stroke-width="16" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 55 55)"/>`;
    off += len;
  }
  return `<div class="donut"><svg viewBox="0 0 110 110" role="img" aria-label="Cirkeldiagram"><circle class="ring" cx="55" cy="55" r="${r}" fill="none" stroke-width="16"/>${arcs}` +
    `<text x="55" y="60" text-anchor="middle" font-size="16" font-weight="800" fill="currentColor">${total}</text></svg>` +
    `<div class="legend">${items.map((i) => `<span class="${i.s}"><i></i>${esc(i.l)}<b>${i.v}</b></span>`).join('')}</div></div>`;
}
function bars(groups) {
  const max = Math.max(0, ...groups.flatMap((g) => [g.all, g.ok]));
  if (!max) return '<div class="rd-empty">Nog geen gegevens</div>';
  const col = (v, cls, label) => `<div class="rd-col" title="${label}: ${v}"><b>${v || ''}</b><i class="${cls}" data-h="${Math.round((100 * v) / max)}"></i></div>`;
  return `<div class="rd-bars">${groups.map((g) => `<div class="rd-grp"><div class="rd-cols">${col(g.all, 'all', 'Totaal')}${col(g.ok, 'ok', 'Succesvol')}</div><span>${esc(g.l)}</span></div>`).join('')}</div>` +
    '<div class="rd-key"><span><i class="all"></i>Totaal</span><span><i class="ok"></i>Succesvol</span></div>';
}
const list = (arr, fn, empty) => (arr.length ? `<ul class="rd-list">${arr.map(fn).join('')}</ul>` : `<div class="rd-empty">${empty}</div>`);
const dt = (r) => (r.datum ? esc(fmtShort(r.datum)) : '');
const sub = (...parts) => parts.filter(Boolean).join(' · ');

function tilesHtml(S) {
  const pct = (x) => (S.n ? `<small>${Math.round((100 * x) / S.n)}%</small>` : '');
  const v = (x) => (S.n ? String(x) : '–');
  const t = [['Totaal telefoongesprekken', v(S.n)], ['Succesvolle gesprekken', v(S.ok.length) + pct(S.ok.length)],
    [NI, v(S.no.length) + pct(S.no.length)], ['Aandachtspunten', v(S.att.length)]];
  return `<div class="rd-tiles">${t.map(([l, x]) => `<div class="rd-tile"><div class="tv">${x}</div><div class="tl">${esc(l)}</div></div>`).join('')}</div>`;
}

function noticeHtml(name) {
  if (st.error) return `<p class="rp-msg bad">${esc(st.error)}</p>`;
  if (st.busy && !st.rows.length) return '<p class="rp-msg">Gesprekken laden uit Belregistratie Makcs…</p>';
  if (!st.rows.length) return '<p class="rp-msg">Er staan nog geen gesprekken in het spreadsheet Belregistratie Makcs.</p>';
  if (name && !stats(name).n) return `<p class="rp-msg">Er staan nog geen gesprekken van ${esc(name)}${st.mode === 'week' ? ` in week ${weekNo(thisMonday())}` : ' in het spreadsheet'}.</p>`;
  return '';
}

function dashHtml() {
  const S = stats(null);
  const ppl = people().map((name, i) => {
    const m = S.rows.filter((r) => samePerson(r, name));
    return { name, s: `s${i % 6}`, all: m.length, ok: m.filter((r) => r.u === 'Succesvol').length, no: m.filter(notInterested).length };
  });
  return noticeHtml() +
    '<h2 class="rd-h">Totaaloverzicht</h2>' + tilesHtml(S) +
    '<div class="rd-row">' +
      `<section class="rd-card"><h3>Gesprekken per week</h3>${bars(S.bars)}</section>` +
      `<section class="rd-card"><h3>Per medewerker</h3>${bars(ppl.map((p) => ({ l: p.name, all: p.all, ok: p.ok })))}</section>` +
      `<section class="rd-card"><h3>Uitkomst van de gesprekken</h3>${donut(S.outs)}</section>` +
    '</div><div class="rd-row">' +
      `<section class="rd-card"><h3>Gesprekken per medewerker</h3>${donut(ppl.map((p) => ({ l: p.name, s: p.s, v: p.all })))}</section>` +
      `<section class="rd-card"><h3>Totaal niet geïnteresseerd</h3>${donut(ppl.map((p) => ({ l: p.name, s: p.s, v: p.no })))}</section>` +
      `<section class="rd-card"><h3>Meest succesvolle gesprekken</h3>${list(S.best, (r) => `<li><span>${esc(clientOf(r) || 'Zonder klantnaam')}</span><span class="rd-sub">${sub(esc(r.medewerker), dt(r))}</span></li>`, 'Nog geen gegevens')}</section>` +
    '</div>' +
    `<section class="rd-card rd-wide"><h3>Aandachtspunten${S.att.length ? ` (${S.att.length})` : ''}</h3>${list(S.att.slice(0, 5), (r) => `<li><span>${esc(r.volgende)}</span><span class="rd-sub">${sub(esc(r.medewerker), esc(clientOf(r)), dt(r))}</span></li>`, 'Geen aandachtspunten')}</section>`;
}

function personHtml(name) {
  const S = stats(name);
  return noticeHtml(name) + tilesHtml(S) +
    '<div class="rd-row">' +
      `<section class="rd-card"><h3>Gesprekken per ${S.week ? 'dag' : 'week'}</h3>${bars(S.bars)}</section>` +
      `<section class="rd-card"><h3>Uitkomst van de gesprekken</h3>${donut(S.outs)}</section>` +
      `<section class="rd-card"><h3>Meest succesvolle gesprekken</h3>${list(S.best, (r) => `<li><span>${esc(clientOf(r) || 'Zonder klantnaam')}</span><span class="rd-sub">${dt(r)}</span></li>`, 'Nog geen gegevens')}</section>` +
    '</div>' +
    `<section class="rd-card rd-wide"><h3>Aandachtspunten${S.att.length ? ` (${S.att.length})` : ''}</h3>${list(S.att.slice(0, 8), (r) => `<li><span>${esc(r.volgende)}</span><span class="rd-sub">${sub(esc(clientOf(r)), dt(r))}</span></li>`, 'Geen aandachtspunten')}</section>`;
}

const stamp = () => (st.fetchedAt ? `Bijgewerkt ${new Date(st.fetchedAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}` : '');
const noteHtml = () => (st.note ? `<p class="rp-msg${st.noteBad ? ' bad' : ' good'}">${esc(st.note)}</p>` : '');

function render() {
  if (st.connected === null) { main.innerHTML = '<div class="titlebar"><h1>Rapportage</h1></div><p class="lead">Laden…</p>'; return; }
  if (!st.connected) { renderConnect(); return; }
  const refresh = `<button type="button" class="btn" id="rp-refresh" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Laden…' : 'Verversen'}</button>`;
  if (!st.person) {
    main.innerHTML = '<div class="rp"><div class="titlebar"><h1>Rapportage</h1>' +
      `<div class="rpbtns"><span class="rp-stamp">${esc(stamp())}</span>${refresh}</div></div>${noteHtml()}` +
      `<div class="rpgrid">${people().map((n) => `<button type="button" class="rpcard" data-rp="${esc(n)}"><span class="avatar rpav" aria-hidden="true">${esc(n.charAt(0))}</span><span><span class="rpname">${esc(n)}</span><span class="rpgo">Bekijk rapportage →</span></span></button>`).join('')}</div>` +
      `<div id="rp-dash">${dashHtml()}</div>` +
      '<p class="rp-foot">Bron: Belregistratie Makcs (Zoho Sheet) · <button type="button" class="link" id="rp-off">Koppeling verwijderen</button></p></div>';
    for (const b of main.querySelectorAll('[data-rp]')) b.addEventListener('click', () => fade(() => { st.person = b.dataset.rp; st.note = ''; render(); window.scrollTo(0, 0); }));
    $('rp-off').addEventListener('click', disconnect);
  } else {
    const n = st.person;
    main.innerHTML = '<div class="profile rpwide"><button type="button" class="back" id="rp-back">← Rapportage</button>' +
      `<div class="phead"><div class="avatar" aria-hidden="true">${esc(n.charAt(0))}</div><div class="who"><h1><span class="nm">${esc(n)}</span></h1><div class="sub">Rapportage</div></div>` +
      `<div class="rpbtns"><div class="rpseg" role="group" aria-label="Periode"><button type="button" data-m="week" aria-pressed="${st.mode === 'week'}">Week ${weekNo(thisMonday())}</button><button type="button" data-m="totaal" aria-pressed="${st.mode === 'totaal'}">Totaal</button></div>` +
      `${refresh}<button type="button" class="btn" id="rp-save">Opslaan (pdf)</button></div></div>${noteHtml()}` +
      `<div id="rp-pdash">${personHtml(n)}</div></div>`;
    $('rp-back').addEventListener('click', () => fade(() => { st.person = null; st.note = ''; render(); window.scrollTo(0, 0); }));
    for (const b of main.querySelectorAll('.rpseg button')) b.addEventListener('click', () => { st.mode = b.dataset.m; render(); });
    $('rp-save').addEventListener('click', () => savePdf(n));
  }
  $('rp-refresh').addEventListener('click', () => load(true));
  sizeBars();
}
// Hoogte van de staven via JavaScript: inline style-attributen worden door het veiligheidsbeleid (CSP) geblokkeerd.
function sizeBars() { for (const i of main.querySelectorAll('i[data-h]')) i.style.height = `${i.dataset.h}%`; }

/* ---------- koppelen met Zoho Sheet ---------- */
function renderConnect() {
  main.innerHTML = '<div class="rp"><div class="titlebar"><h1>Rapportage</h1></div>' +
    '<p class="lead fg">De rapportage leest de gesprekken uit het spreadsheet <b>Belregistratie Makcs</b> in Zoho Sheet. Koppel Zoho één keer; daarna komen de cijfers vanzelf binnen.</p>' +
    '<section class="pcard rp-connect"><h2>Zoho Sheet koppelen</h2>' +
    '<ol class="rp-steps">' +
      '<li>Log in met het Zoho-account dat het spreadsheet kan openen en ga naar <b>api-console.zoho.eu</b> (of api-console.zoho.com als jullie Zoho op .com draait).</li>' +
      '<li>Kies <b>Self Client</b> → <b>Create</b> (gratis).</li>' +
      '<li>Tab <b>Client Secret</b>: kopieer de <b>Client ID</b> en het <b>Client Secret</b>.</li>' +
      '<li>Tab <b>Generate Code</b>: vul bij Scope <code>ZohoSheet.dataAPI.READ</code> in, kies 10 minuten, beschrijving “Makcs”, en klik Create. Kopieer de code.</li>' +
      '<li>Vul alles hieronder in en klik Koppelen (binnen 10 minuten).</li>' +
    '</ol>' +
    '<form id="rp-form" class="rp-form" autocomplete="off">' +
      '<div><label for="rp-id">Client ID</label><input type="text" id="rp-id" spellcheck="false" required></div>' +
      '<div><label for="rp-secret">Client Secret</label><input type="password" id="rp-secret" spellcheck="false" required></div>' +
      '<div><label for="rp-code">Code</label><input type="text" id="rp-code" spellcheck="false" required></div>' +
      '<div class="rp-go"><button type="submit" class="btn primary" id="rp-connect">Koppelen</button></div>' +
    `</form>${noteHtml()}<p class="rp-foot">Het secret en de toegangssleutels blijven op de server; niemand ziet ze terug in de browser.</p></section></div>`;
  $('rp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('rp-connect'); b.disabled = true; b.textContent = 'Koppelen…';
    const { ok, data } = await api('/api/rapportage', { action: 'connect', clientId: $('rp-id').value, clientSecret: $('rp-secret').value, code: $('rp-code').value })
      .catch(() => ({ ok: false, data: {} }));
    if (!ok) { st.note = data.error || 'Koppelen lukt nu niet. Probeer het opnieuw.'; st.noteBad = true; render(); return; }
    Object.assign(st, { connected: true, rows: data.rows || [], fetchedAt: data.fetchedAt, error: data.error || '', note: data.error ? '' : 'Zoho Sheet is gekoppeld.', noteBad: false });
    render();
  });
}
async function disconnect() {
  const b = $('rp-off');
  if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Zeker weten? Klik nog een keer'; return; }
  const { ok } = await api('/api/rapportage', { action: 'disconnect' }).catch(() => ({ ok: false }));
  if (ok) { Object.assign(st, { connected: false, rows: [], fetchedAt: null, error: '', note: '' }); render(); }
}

async function load(force) {
  if (st.busy) return;
  st.busy = true; if (st.connected) render();
  const { ok, data } = await api(`/api/rapportage${force ? '?refresh=1' : ''}`).catch(() => ({ ok: false, data: {} }));
  st.busy = false;
  if (ok) Object.assign(st, { connected: data.connected, rows: data.rows || [], fetchedAt: data.fetchedAt, error: data.error || '' });
  else Object.assign(st, { connected: st.connected ?? true, error: data.error || 'De rapportage kan nu niet worden geladen.' });
  if (ok && force && !data.error) st.note = '';
  render();
}

/* ---------- pdf-belrapport per medewerker ---------- */
function loadPdfLib() {
  if (window.jspdf?.jsPDF) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/jspdf/jspdf.umd.min.js';
    s.onload = res; s.onerror = () => rej(new Error('pdf-bibliotheek niet geladen'));
    document.head.append(s);
  });
}
// Kleuren uit ons thema (lichte variant) voor op papier.
function themeColor(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
}
async function savePdf(name) {
  const btn = $('rp-save'); if (!btn || btn.disabled) return;
  btn.disabled = true; btn.textContent = 'Pdf maken…';
  try {
    await loadPdfLib();
    const S = stats(name);
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const ACC = themeColor('--accent', '#2f6fed'); const SOFT = themeColor('--accent-soft', '#e8effd'); const OK = themeColor('--ok', '#1f7a4d');
    const INK = '#1c1f26'; const LINE = '#d9dce3'; const W = 210; const L = 14; const R = 196; const CW = R - L;
    const OUTC = { s0: ACC, s2: OK, s3: '#c99a06', s4: themeColor('--error', '#c5283d'), s5: '#6b7180' };
    const txt = (t, x, y, size, bold, color, opt) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color || INK); doc.text(String(t), x, y, opt || {}); };
    const card = (x, y, w, h, title) => { doc.setFillColor('#FFFFFF'); doc.setDrawColor(LINE); doc.setLineWidth(0.3); doc.roundedRect(x, y, w, h, 3, 3, 'FD'); txt(title, x + 5, y + 8, 11, true, ACC); };
    // kop
    doc.setFillColor(ACC); doc.rect(0, 0, W, 46, 'F');
    txt('MAKCS', L, 15, 12, true, '#FFFFFF', { charSpace: 2 });
    txt(`Persoonlijk belrapport · ${S.week ? 'deze week' : 'totaal'}`, L, 22, 10, false, '#FFFFFF');
    txt(name, L, 37, 28, true, '#FFFFFF');
    doc.setFillColor('#FFFFFF'); doc.circle(R - 12, 23, 12, 'F');
    txt(name.charAt(0).toUpperCase(), R - 12, 26.1, 24, true, ACC, { align: 'center' });
    const fd = new Date().toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
    const per = S.week ? `week ${weekNo(thisMonday())}` : (S.bars.length > 1 ? `${S.bars[0].l} t/m ${S.bars[S.bars.length - 1].l}` : S.bars[0].l);
    txt(`Periode: ${per}   ·   Opgemaakt op ${fd}   ·   Bron: Belregistratie Makcs`, L, 55, 9);
    // tegels
    const pc = (x) => (S.n ? `${Math.round((100 * x) / S.n)}%` : '');
    const tiles = [['Telefoongesprekken', S.n, ''], ['Succesvol', S.ok.length, pc(S.ok.length)], [NI, S.no.length, pc(S.no.length)], ['Aandachtspunten', S.att.length, '']];
    const tw = (CW - 12) / 4;
    tiles.forEach((t, i) => {
      const x = L + i * (tw + 4);
      doc.setFillColor(SOFT); doc.roundedRect(x, 62, tw, 28, 3, 3, 'F');
      txt(t[1], x + 5, 77, 24, true, ACC);
      doc.setFontSize(24); doc.setFont('helvetica', 'bold');
      if (t[2]) txt(t[2], x + 5 + doc.getTextWidth(String(t[1])) + 3, 77, 9, true, INK);
      txt(t[0], x + 5, 85, 9, false, INK);
    });
    // staafdiagram
    const y1 = 98; const h1 = 108; const bw = CW * 0.58;
    card(L, y1, bw, h1, S.week ? 'Gesprekken per dag' : 'Gesprekken per week');
    const base = y1 + h1 - 14; const mh = h1 - 38; const mx = Math.max(1, ...S.bars.map((g) => g.all)); const gw = (bw - 12) / S.bars.length;
    doc.setDrawColor(LINE); doc.line(L + 5, base, L + bw - 5, base);
    S.bars.forEach((g, i) => {
      const gx = L + 6 + i * gw + gw / 2; const bwid = Math.min(9, gw / 3);
      [[g.all, ACC], [g.ok, OK]].forEach(([v, c], k) => {
        const hh = v ? Math.max(1.2, (mh * v) / mx) : 0.8; const bx = gx + (k ? 0.8 : -bwid - 0.8);
        doc.setFillColor(c); doc.rect(bx, base - hh, bwid, hh, 'F');
        if (v) txt(v, bx + bwid / 2, base - hh - 1.5, 9, true, INK, { align: 'center' });
      });
      txt(g.l, gx, base + 5, 9, false, INK, { align: 'center' });
    });
    doc.setFillColor(ACC); doc.circle(L + 7, y1 + h1 - 4, 1.3, 'F'); txt('Totaal', L + 10, y1 + h1 - 2.8, 8.5);
    doc.setFillColor(OK); doc.circle(L + 27, y1 + h1 - 4, 1.3, 'F'); txt('Succesvol', L + 30, y1 + h1 - 2.8, 8.5);
    // cirkeldiagram
    const dx = L + bw + 4; const dw = CW - bw - 4; card(dx, y1, dw, h1, 'Uitkomst');
    const cx = dx + dw / 2; const cy = y1 + 36; const Ro = 24; const Ri = 14.5; const tot = S.outs.reduce((a, b) => a + b.v, 0);
    if (tot) {
      let a0 = -Math.PI / 2;
      for (const o of S.outs) {
        if (!o.v) continue;
        const a1 = a0 + (2 * Math.PI * o.v) / tot; const c = OUTC[o.s];
        doc.setFillColor(c); doc.setDrawColor(c); doc.setLineWidth(0.15);
        const n = Math.max(2, Math.ceil((a1 - a0) / 0.06));
        for (let k = 0; k < n; k++) {
          const s0 = a0 + ((a1 - a0) * k) / n; const s1 = a0 + ((a1 - a0) * (k + 1)) / n;
          doc.triangle(cx, cy, cx + Ro * Math.cos(s0), cy + Ro * Math.sin(s0), cx + Ro * Math.cos(s1), cy + Ro * Math.sin(s1), 'FD');
        }
        a0 = a1;
      }
      doc.setFillColor('#FFFFFF'); doc.setDrawColor('#FFFFFF'); doc.circle(cx, cy, Ri, 'FD');
      txt(tot, cx, cy + 3.5, 15, true, INK, { align: 'center' });
    } else txt('Nog geen gegevens', cx, cy, 9, false, INK, { align: 'center' });
    S.outs.forEach((o, i) => { const ly = y1 + 74 + i * 6; doc.setFillColor(OUTC[o.s]); doc.circle(dx + 7, ly - 1, 1.4, 'F'); txt(o.l, dx + 11, ly, 8.5); txt(o.v, dx + dw - 6, ly, 8.5, true, INK, { align: 'right' }); });
    // lijsten
    const y2 = y1 + h1 + 8; const h2 = 66; const lw = (CW - 4) / 2;
    const fdt = (r) => (r.datum ? fmtShort(r.datum) : '');
    const pdfList = (x, title, items, fn) => {
      card(x, y2, lw, h2, title); let yy = y2 + 16;
      if (!items.length) { txt('Nog geen gegevens', x + 5, yy, 9); return; }
      for (const r of items.slice(0, 6)) {
        if (yy > y2 + h2 - 9) break;
        const [a, b] = fn(r); const lines = doc.splitTextToSize(a, lw - 10).slice(0, 2);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(INK); doc.text(lines, x + 5, yy); yy += lines.length * 4.4;
        if (b) { txt(b, x + 5, yy, 8.5); yy += 4.2; }
        doc.setDrawColor(LINE); doc.line(x + 5, yy - 1.2, x + lw - 5, yy - 1.2); yy += 3.2;
      }
    };
    pdfList(L, 'Meest succesvolle gesprekken', S.best, (r) => [clientOf(r) || 'Zonder klantnaam', fdt(r)]);
    pdfList(L + lw + 4, 'Aandachtspunten', S.att, (r) => [r.volgende, sub(clientOf(r), fdt(r))]);
    // voet
    doc.setDrawColor(ACC); doc.setLineWidth(0.6); doc.line(L, 284, R, 284);
    txt('Makcs', L, 290, 8.5, true, ACC); txt(`Belrapport ${name} · ${fd}`, R, 290, 8.5, false, INK, { align: 'right' });
    const url = URL.createObjectURL(doc.output('blob'));
    const a = document.createElement('a');
    a.href = url; a.download = `Belrapport ${name} ${S.week ? `week ${weekNo(thisMonday())}` : 'totaal'} ${todayIso()}.pdf`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    st.note = `De pdf kon niet worden gemaakt (${e.message || 'onbekende fout'}).`; st.noteBad = true; render(); return;
  }
  const b2 = $('rp-save'); if (b2) { b2.disabled = false; b2.textContent = 'Opslaan (pdf)'; }
}

render();
load(false);
