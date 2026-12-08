// Gedeelde stukjes voor Zoom: het transcriptvenster, de datum/tijd van een meeting en het koppelen aan een kandidaat.
// Gebruikt op Kanalen → Zoom (zoom.js) en bij een kandidaat onder "Intake" (kandidaten.js).
import { api } from './api.js';

export function el(tag, props = {}, text) {
  const n = Object.assign(document.createElement(tag), props);
  if (text != null) n.textContent = text;
  return n;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function whenText(m) {
  if (!m.start) return '';
  const d = new Date(m.start);
  // Altijd in Nederlandse tijd, net als in de uitnodiging.
  const tz = { timeZone: 'Europe/Amsterdam' };
  return `${cap(d.toLocaleDateString('nl-NL', { ...tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))} · ${d.toLocaleTimeString('nl-NL', { ...tz, hour: '2-digit', minute: '2-digit' })}`;
}

// Transcript midden in beeld (sluiten met ×, Esc of klikken naast het venster).
export async function openTranscript(m) {
  let text = m.transcript;
  if (!text) {
    const { ok, data } = await api(`/api/zoom?id=${encodeURIComponent(m.id)}`).catch(() => ({ ok: false, data: {} }));
    text = ok ? data.item.transcript : '';
  }
  const dlg = el('dialog', { className: 'cal-dialog' });
  const close = el('button', { type: 'button', className: 'cal-dialog-x' }, '×');
  close.setAttribute('aria-label', 'Sluiten');
  const head = el('div', { className: 'cal-dialog-head' });
  const h = el('div');
  h.append(el('h2', {}, m.topic || 'Transcript'), el('p', { className: 'muted' }, `Transcript · ${whenText(m)}${m.minutes ? ` · ${m.minutes} min` : ''}`));
  head.append(h, close);
  const body = el('div', { className: 'cal-dialog-body' });
  if (!text) body.append(el('p', { className: 'muted' }, 'Het transcript kan nu niet worden geladen.'));
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const r = line.match(/^\[(\d{1,4}:\d{2})\]\s*(?:([^:]{1,60}):\s*)?(.*)$/);
    const p = el('p', { className: 'cal-tr' });
    if (r) {
      p.append(el('span', { className: 'cal-tr-t' }, r[1]));
      if (r[2]) p.append(el('b', {}, r[2]));
      p.append(el('span', {}, r[3]));
    } else p.textContent = line;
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

export async function saveLink(m, candidate) {
  const { ok, data } = await api('/api/zoom', { id: m.id, candidate }, 'PUT').catch(() => ({ ok: false, data: {} }));
  if (!ok) throw new Error(data.error || 'Koppelen lukt nu niet.');
  m.candidate = data.item.candidate;
}

/* ---------- kandidaten ---------- */
let candList = null;
export async function loadCandidates() {
  if (!candList) {
    const { ok, data } = await api('/api/candidates').catch(() => ({ ok: false, data: {} }));
    if (!ok) throw new Error(data.error || 'Kandidaten ophalen lukt nu niet.');
    candList = data.items || [];
  }
  return candList;
}
export const candName = (c) => [c.first, c.last].filter(Boolean).join(' ') || 'Naamloos';
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Staat de naam van een kandidaat in het onderwerp van de meeting (bijv. "Intake Jan de Vries")? Dan is dat een voorstel.
export function suggest(m, list) {
  const t = ` ${norm(m.topic).replace(/[^a-z0-9]+/g, ' ')} `;
  const hits = (list || []).filter((c) => {
    const full = norm(candName(c)).replace(/[^a-z0-9]+/g, ' ').trim();
    return c.first && c.last && full.length > 4 && t.includes(` ${full} `);
  });
  return hits.length === 1 ? hits[0] : null;
}

// Koppelvakje bij een meeting: "Gekoppeld aan <kandidaat>" of de knop om er een te kiezen (met voorstel).
export function linkBox(m, onChange) {
  const box = el('div', { className: 'cal-link' });
  const draw = () => {
    const c = m.candidate ? (candList || []).find((x) => x.id === m.candidate) : null;
    if (m.candidate) {
      const a = el('a', { href: `werving-kandidaten.html#kandidaat=${encodeURIComponent(m.candidate)}`, className: 'cal-link-chip' },
        c ? candName(c) : (candList ? 'Kandidaat bestaat niet meer' : 'Kandidaat'));
      const other = el('button', { type: 'button', className: 'link' }, 'Wijzig');
      const off = el('button', { type: 'button', className: 'link' }, 'Ontkoppelen');
      other.addEventListener('click', pick);
      off.addEventListener('click', async () => { try { await saveLink(m, ''); draw(); onChange?.(); } catch (e) { off.textContent = e.message; } });
      box.replaceChildren(el('span', { className: 'cal-link-lbl' }, 'Intake van'), a, other, off);
      return;
    }
    const b = el('button', { type: 'button', className: 'btn small zm-link-btn' }, 'Koppelen aan kandidaat (intake)');
    b.addEventListener('click', pick);
    box.replaceChildren(b);
    const s = suggest(m, candList);
    if (s) {
      const yes = el('button', { type: 'button', className: 'link zm-suggest' }, `${candName(s)}?`);
      yes.title = 'Deze kandidaat staat in het onderwerp van de meeting';
      yes.addEventListener('click', async () => { yes.disabled = true; try { await saveLink(m, s.id); draw(); onChange?.(); } catch (e) { yes.textContent = e.message; } });
      box.append(el('span', { className: 'cal-link-lbl' }, 'Voorstel:'), yes);
    }
  };
  async function pick() {
    const q = el('input', { type: 'search', placeholder: 'Zoek kandidaat op naam, functie of plaats…', autocomplete: 'off' });
    q.setAttribute('aria-label', 'Zoek kandidaat');
    const list = el('ul', { className: 'cal-pick' });
    const cancel = el('button', { type: 'button', className: 'link' }, 'Annuleren');
    cancel.addEventListener('click', draw);
    const row = el('div', { className: 'cal-pick-row' });
    row.append(q, cancel);
    box.replaceChildren(row, list);
    let all = [];
    const fill = () => {
      const words = norm(q.value).trim().split(/\s+/).filter(Boolean);
      const hits = all.filter((o) => words.every((w) => o.hay.includes(w))).slice(0, 8);
      list.replaceChildren(...(hits.length ? hits.map((o) => {
        const b = el('button', { type: 'button' });
        b.append(el('b', {}, o.label), el('small', {}, o.sub || 'Kandidaat'));
        b.addEventListener('click', async () => {
          b.disabled = true;
          try { await saveLink(m, o.id); draw(); onChange?.(); } catch (e) { list.replaceChildren(el('li', { className: 'muted' }, e.message)); }
        });
        const li = el('li'); li.append(b); return li;
      }) : [el('li', { className: 'muted' }, words.length ? 'Niets gevonden.' : 'Nog geen kandidaten.')]));
    };
    q.addEventListener('input', fill);
    q.focus();
    try {
      all = (await loadCandidates()).map((c) => ({ id: c.id, label: candName(c), sub: [c.title, c.city].filter(Boolean).join(' · '),
        hay: norm(`${candName(c)} ${c.title || ''} ${c.city || ''} ${c.email || ''}`) }));
      const s = suggest(m, candList);
      if (s) q.value = candName(s);
      fill();
    } catch (e) { list.replaceChildren(el('li', { className: 'muted' }, e.message)); }
  }
  draw();
  if (!candList) loadCandidates().then(draw, () => {});
  return box;
}

// Knoppen bij een meeting: transcript, opname, deelnemen.
export function actions(m) {
  const row = el('div', { className: 'zm-acts' });
  if (m.hasTranscript) {
    const t = el('button', { type: 'button', className: 'btn small' }, 'Transcript bekijken');
    t.addEventListener('click', () => openTranscript(m));
    row.append(t);
  } else if (m.transcriptPending) row.append(el('span', { className: 'muted' }, 'Transcript wordt opgehaald…'));
  const video = (m.files || []).find((f) => f.type === 'Video') || (m.files || []).find((f) => f.type === 'Audio');
  const play = video?.play || m.share;
  if (play) row.append(el('a', { href: play, className: 'btn small', target: '_blank', rel: 'noopener noreferrer' }, video?.type === 'Audio' ? 'Opname beluisteren' : 'Opname bekijken'));
  if (m.kind === 'gepland' && m.join) row.append(el('a', { href: m.join, className: 'btn small primary', target: '_blank', rel: 'noopener noreferrer' }, 'Deelnemen'));
  return row;
}

/* ---------- videocall plannen bij een kandidaat (Intake) ---------- */
const pad = (n) => String(n).padStart(2, '0');
const localIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function nextSlot() { const d = new Date(Date.now() + 60 * 60_000); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0); return localIso(d); }

// Klein formulier: e-mail (van de kandidaat al ingevuld), datum en tijd, duur. onDone(bericht, fout) na het plannen.
export function planBox(cand, onDone) {
  const form = el('form', { className: 'zm-plan-form zm-plan-cand', autocomplete: 'off' });
  const field = (label, input, cls) => { const d = el('div', { className: cls || '' }); const l = el('label', {}, label); l.htmlFor = input.id; d.append(l, input); return d; };
  const mail = el('input', { type: 'email', id: 'zi-mail', required: true, autocomplete: 'off', spellcheck: false, value: String(cand.email || '').trim() });
  const when = el('input', { type: 'datetime-local', id: 'zi-when', required: true, step: 300, value: nextSlot() });
  const dur = el('select', { id: 'zi-dur' });
  for (const m of [15, 30, 45, 60, 90]) { const o = el('option', { value: String(m) }, `${m} min`); if (m === 30) o.selected = true; dur.append(o); }
  const go = el('button', { type: 'submit', className: 'btn primary' }, 'Plannen en uitnodigen');
  const goWrap = el('div', { className: 'zm-f-go' }); goWrap.append(go);
  form.append(field('E-mailadres', mail, 'zm-f-mail'), field('Datum en tijd', when), field('Duur', dur), goWrap);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    go.disabled = true; go.textContent = 'Plannen…';
    const { ok, data } = await api('/api/zoom', { action: 'schedule', email: mail.value.trim(), start: when.value, minutes: Number(dur.value), candidate: cand.id })
      .catch(() => ({ ok: false, data: {} }));
    go.disabled = false; go.textContent = 'Plannen en uitnodigen';
    if (!ok) { onDone(data.error || 'Plannen lukt nu niet.', true); return; }
    const mailMsg = data.mailed ? ` De uitnodiging is gemaild naar ${mail.value.trim()}.`
      : ` Let op: de uitnodiging is niet gemaild (${data.mailError}). Stuur de link zelf: ${data.item.join}`;
    onDone(`Videocall gepland: ${whenText(data.item)}.${mailMsg}`, !data.mailed);
  });
  return form;
}
