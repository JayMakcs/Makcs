// Belregistratie: de belknop bij klanten en contactpersonen, en het venster "Hoe ging het gesprek?".
// Wie op een belknop tikt, belt met de eigen telefoon (tel:-link). Makcs legt vast wie welke klant belde;
// komt de medewerker terug in Makcs, dan vult hij eerst de uitkomst in. Zie lib/api/calls.js.
//
// Gebruik:  callLink(telefoon, klantId, contactId?)  → HTML van een belknop (werkt op elke pagina na setupPage).
import { api } from './api.js';
import { esc, fmtPhone } from './werving.js';

export const OUTCOMES = [['Succesvol', 's2'], ['Terugbellen', 's0'], ['Geen gehoor', 's3'], ['Niet geïnteresseerd', 's4'], ['Overig', 's5']];
const PHONE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>';

const telOf = (v) => {
  let n = String(v || '').replace(/[^\d+]/g, '');
  if (n.startsWith('00')) n = `+${n.slice(2)}`;
  return n;
};

// Belknop. Een <span> in plaats van een <a>, zodat hij ook binnen een link (een rij in een lijst) mag staan.
export function callLink(phone, client, contact = '', label = '') {
  const tel = telOf(phone);
  if (!tel || !client) return phone ? esc(fmtPhone(phone)) : '';
  return `<span class="callbtn" role="link" tabindex="0" data-call="${esc(tel)}" data-call-client="${esc(client)}" data-call-contact="${esc(contact)}" title="Bellen via Makcs">` +
    `${PHONE_ICON}<span>${esc(label || fmtPhone(phone))}</span></span>`;
}

let started = 0; // tijdstip van de laatste tik op een belknop (om te zien of de telefoon het overnam)
let open = null; // belpoging waarvan de uitkomst nog moet komen
let dlg = null;

async function startCall(el) {
  started = Date.now();
  const body = { client: el.dataset.callClient, contact: el.dataset.callContact, phone: el.dataset.call };
  // Eerst vastleggen, dan pas bellen; keepalive zodat het ook lukt als de telefoon de pagina meteen naar achteren stuurt.
  const req = fetch('/api/calls', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => r.json().catch(() => ({}))).catch(() => ({}));
  location.href = `tel:${el.dataset.call}`;
  await req;
  // Een computer zonder telefoon-app blijft gewoon op de pagina: dan na een paar seconden toch het venster tonen.
  const t = started;
  setTimeout(() => { if (t === started && document.visibilityState === 'visible') check(); }, 4000);
}

async function check() {
  if (dlg && dlg.open) return;
  const { ok, data } = await api('/api/calls?open=1').catch(() => ({ ok: false, data: {} }));
  if (!ok || !data.call) return;
  open = data.call;
  show();
}

const nextWorkday = () => {
  const d = new Date();
  do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function mount() {
  dlg = document.createElement('dialog');
  dlg.className = 'bl-dialog hub';
  dlg.setAttribute('aria-labelledby', 'bl-title');
  dlg.innerHTML = '<form id="bl-form" novalidate>' +
    '<div class="bl-head"><h2 id="bl-title">Hoe ging het gesprek?</h2><p id="bl-who"></p></div>' +
    '<div class="bl-body">' +
      `<div class="bl-outs" role="radiogroup" aria-label="Uitkomst">${OUTCOMES.map(([o, s]) => `<label class="bl-out ${s}"><input type="radio" name="bl-out" value="${esc(o)}"><span>${esc(o)}</span></label>`).join('')}</div>` +
      '<div id="bl-cbwrap" hidden><label for="bl-cb">Terugbellen op</label><input id="bl-cb" type="date"></div>' +
      '<div><label for="bl-note">Notitie</label><textarea id="bl-note" rows="3" maxlength="2000" placeholder="Wat is er besproken of afgesproken?"></textarea></div>' +
      '<p class="msg bad" id="bl-msg" hidden></p>' +
      '<div class="bl-foot"><button type="button" class="link" id="bl-none">Ik heb toch niet gebeld</button><button type="submit" class="btn primary" id="bl-save">Opslaan</button></div>' +
    '</div></form>';
  document.body.append(dlg);
  // Niet wegklikken met Escape: eerst de uitkomst invullen.
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  const form = dlg.querySelector('form');
  form.addEventListener('change', () => {
    const v = form.querySelector('input[name="bl-out"]:checked')?.value;
    dlg.querySelector('#bl-cbwrap').hidden = v !== 'Terugbellen';
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); save(form.querySelector('input[name="bl-out"]:checked')?.value); });
  dlg.querySelector('#bl-none').addEventListener('click', () => save('Niet gebeld'));
}

function show() {
  if (!dlg) mount();
  const form = dlg.querySelector('form');
  form.reset();
  dlg.querySelector('#bl-cbwrap').hidden = true;
  dlg.querySelector('#bl-cb').value = nextWorkday();
  dlg.querySelector('#bl-msg').hidden = true;
  const at = new Date(open.at).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  dlg.querySelector('#bl-who').textContent = [open.clientName, open.contactName, fmtPhone(open.phone), at].filter(Boolean).join(' · ');
  if (!dlg.open) dlg.showModal();
}

async function save(outcome) {
  const msg = dlg.querySelector('#bl-msg');
  if (!outcome) { msg.textContent = 'Kies hoe het gesprek ging.'; msg.hidden = false; return; }
  const btn = dlg.querySelector('#bl-save');
  btn.disabled = true;
  const { ok, data } = await api('/api/calls', {
    id: open.id, outcome, note: dlg.querySelector('#bl-note').value, callback: dlg.querySelector('#bl-cb').value,
  }, 'PUT').catch(() => ({ ok: false, data: {} }));
  btn.disabled = false;
  if (!ok) { msg.textContent = data.error || 'Opslaan lukte niet. Probeer het opnieuw.'; msg.hidden = false; return; }
  dlg.close();
  open = null;
  document.dispatchEvent(new CustomEvent('makcs:call-saved', { detail: { outcome } }));
}

// Eén keer per pagina (vanuit setupPage) voor beheerders en medewerkers.
export function initCalls() {
  const go = (e) => {
    const el = e.target.closest && e.target.closest('[data-call]');
    if (!el) return;
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    startCall(el);
  };
  document.addEventListener('click', go, true);
  document.addEventListener('keydown', go, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  check();
}
