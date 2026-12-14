// Kanalen → WhatsApp (server: lib/api/whatsapp.js, koppeling lib/wa.js, bot lib/wabot.js).
// Links de gesprekken (open / afgehandeld / alle, zoeken), rechts het gesprek als chat.
// Met koppeling: berichten komen vanzelf binnen, "Versturen" gaat echt via WhatsApp en de bot antwoordt zelf
// (tot hij overdraagt: "Medewerker nodig"). Zonder koppeling: ontvangen berichten met de hand erbij, versturen via wa.me.
// Snelle teksten met {voornaam}, {naam} en {ik} worden ingevuld voor dit gesprek. Op de telefoon eerst de lijst, dan het gesprek.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, fmtPhone } from './werving.js';

const me = await setupPage();
const $ = (id) => document.getElementById(id);
const dlg = $('wa-dlg');
const head = (title) => `<div class="vr-card-head"><h2>${title}</h2><button type="button" class="vr-x" data-act="close" aria-label="Sluiten">×</button></div>`;
const busy = (el, on) => { for (const x of el.querySelectorAll('button, input, select, textarea')) x.disabled = on; };

let chats = null; // null = laden
let templates = [];
let loadError = '';
let filter = 'open';
let current = null; // open gesprek
let messages = [];
let mode = 'uit'; // 'uit' = ik stuur, 'in' = ontvangen bericht toevoegen
let delMsg = null; // id van het bericht waarvoor "Verwijderen?" staat
let draft = new Map(); // gesprek-id → nog niet verstuurde tekst
let wa = { connected: false, bot: false, admin: false };
const POLL_MS = 8000;

/* ---------- hulp ---------- */
const phoneLabel = (p) => fmtPhone(`+${p}`) || `+${p}`;
const first = (name) => String(name || '').trim().split(/\s+/)[0] || '';
const initial = (name) => (String(name || '?').trim().charAt(0) || '?').toUpperCase();
const dayKey = (t) => new Date(t).toLocaleDateString('sv-SE');
const timeOf = (t) => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
function dayLabel(t) {
  const k = dayKey(t);
  const today = dayKey(Date.now());
  const yest = dayKey(Date.now() - 86400000);
  if (k === today) return 'Vandaag';
  if (k === yest) return 'Gisteren';
  return new Date(t).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
function listTime(t) {
  if (!t) return '';
  if (dayKey(t) === dayKey(Date.now())) return timeOf(t);
  if (dayKey(t) === dayKey(Date.now() - 86400000)) return 'gisteren';
  return new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
}
const fill = (text, chat) => text.replace(/\{voornaam\}/gi, first(chat.name)).replace(/\{naam\}/gi, chat.name).replace(/\{ik\}/gi, first(me.name) || me.name || '');
const waLink = (chat, text) => `https://wa.me/${chat.phone}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const linkHref = (c) => (c.linkType === 'kandidaat' ? `/werving-kandidaten.html#kandidaat=${encodeURIComponent(c.linkId)}` : c.linkType === 'contactpersoon' ? '/werving-contactpersonen.html' : '');

function routeId() {
  const id = Number(new URLSearchParams(location.hash.slice(1)).get('gesprek'));
  return Number.isInteger(id) && id > 0 ? id : null;
}
function go(id) {
  const h = id ? `#gesprek=${id}` : '';
  if (location.hash !== h) history.pushState(null, '', h || location.pathname);
  openRoute();
}

/* ---------- laden ---------- */
async function loadList() {
  const { ok, data } = await api('/api/whatsapp').catch(() => ({ ok: false, data: {} }));
  if (!ok) { loadError = data.error || 'De gesprekken kunnen nu niet worden geladen. Probeer het later opnieuw.'; chats = chats || []; renderList(); return; }
  loadError = '';
  chats = data.chats;
  templates = data.templates;
  const was = JSON.stringify(wa);
  wa = data.wa || wa;
  renderTop();
  if (was !== JSON.stringify(wa) && current && !current.loading && !current.error) renderMain();
  renderList();
}
function renderTop() {
  $('wa-setup').hidden = !wa.admin;
  $('wa-hint').textContent = wa.connected
    ? `Gekoppeld met WhatsApp: berichten komen vanzelf binnen en "Versturen" gaat echt via WhatsApp. ${wa.bot ? 'De bot antwoordt zelf; twijfelt hij, dan staat er "Medewerker nodig". Antwoord je zelf, dan gaat de bot in dat gesprek uit.' : 'De bot staat uit.'}`
    : `Nog niet gekoppeld aan WhatsApp. Ontvangen berichten zet je er zelf bij; versturen opent WhatsApp met de tekst klaar.${wa.admin ? ' Koppelen en de bot aanzetten doe je bij "Koppeling & bot".' : ''}`;
}
async function openRoute() {
  const id = routeId();
  $('wa-wrap').classList.toggle('has-chat', Boolean(id));
  if (!id) { current = null; messages = []; renderMain(); renderList(); return; }
  if (current?.id !== id) { current = chats?.find((c) => c.id === id) || { id, name: '', phone: '', loading: true }; messages = []; mode = 'uit'; delMsg = null; renderMain(); }
  renderList();
  const { ok, data } = await api(`/api/whatsapp?chat=${id}`).catch(() => ({ ok: false, data: {} }));
  if (routeId() !== id) return;
  if (!ok) { current = { id, error: data.error || 'Dit gesprek kan nu niet worden geladen.' }; renderMain(); return; }
  current = data.chat;
  messages = data.messages;
  setChat(data.chat);
  renderMain();
  scrollDown();
}
function setChat(c) {
  if (!chats) return;
  const k = chats.findIndex((x) => x.id === c.id);
  if (k >= 0) chats[k] = c; else chats.unshift(c);
  chats.sort((a, b) => (b.lastAt ?? b.createdAt ?? 0) - (a.lastAt ?? a.createdAt ?? 0) || b.id - a.id);
  if (current?.id === c.id) current = { ...current, ...c };
  renderList();
}

/* ---------- lijst ---------- */
function renderList() {
  const list = $('wa-list');
  if (chats === null) return;
  const q = $('wa-q').value.trim().toLowerCase();
  const qd = q.replace(/\D/g, '');
  for (const b of document.querySelectorAll('.wa-filter button')) b.setAttribute('aria-pressed', String(b.dataset.f === filter));
  const shown = chats.filter((c) => (filter === 'alle' || c.status === filter)
    && (!q || c.name.toLowerCase().includes(q) || c.linkName.toLowerCase().includes(q) || (qd.length >= 3 && c.phone.includes(qd.replace(/^0/, '')))));
  const counts = { open: chats.filter((c) => c.status === 'open').length };
  document.querySelector('.wa-filter [data-f=open]').textContent = counts.open ? `Open (${counts.open})` : 'Open';
  if (loadError) { list.innerHTML = `<p class="msg bad wa-pad" role="alert">${esc(loadError)}</p>`; return; }
  if (!shown.length) {
    list.innerHTML = `<p class="placeholder wa-pad">${q ? 'Geen gesprek gevonden.' : filter === 'open' ? (chats.length ? 'Geen open gesprekken.' : 'Nog geen gesprekken. Kies "+ Nieuw" om er een te beginnen.') : 'Geen gesprekken.'}</p>`;
    return;
  }
  list.innerHTML = shown.map((c) => {
    const preview = c.lastText ? `${c.lastDir === 'uit' ? (c.lastVia === 'bot' ? 'Bot: ' : 'Jij: ') : ''}${c.lastText}` : 'Nog geen berichten';
    return `<a class="wa-item${current?.id === c.id ? ' active' : ''}${(c.lastDir === 'in' && c.status === 'open') || c.needsHuman ? ' waiting' : ''}" href="#gesprek=${c.id}" data-id="${c.id}"${current?.id === c.id ? ' aria-current="true"' : ''}>` +
      `<span class="wa-av" aria-hidden="true">${esc(initial(c.name))}</span>` +
      `<span class="wa-itext"><span class="wa-irow"><b>${esc(c.name)}</b><small>${esc(listTime(c.lastAt))}</small></span>` +
      `<span class="wa-irow"><span class="wa-prev">${esc(preview)}</span>` +
      `${c.needsHuman ? '<span class="wa-dot wa-human" title="De bot heeft het gesprek overgedragen">Medewerker nodig</span>' : c.lastDir === 'in' && c.status === 'open' ? '<span class="wa-dot" title="Wacht op antwoord">Antwoord</span>' : ''}${filter === 'alle' && c.status === 'afgehandeld' ? '<span class="wa-done">Afgehandeld</span>' : ''}</span></span></a>`;
  }).join('');
}

/* ---------- gesprek ---------- */
function renderMain() {
  const main = $('wa-main');
  const c = current;
  if (!c) {
    main.innerHTML = '<div class="wa-empty"><span class="wa-bigicon" aria-hidden="true"></span><p>Kies links een gesprek of begin een nieuw gesprek.</p></div>';
    return;
  }
  if (c.error) { main.innerHTML = `<div class="wa-empty"><p class="msg bad" role="alert">${esc(c.error)}</p><button type="button" class="btn" data-act="back">Terug naar de lijst</button></div>`; return; }
  if (c.loading) { main.innerHTML = '<div class="wa-empty"><p class="placeholder">Laden…</p></div>'; return; }
  const href = linkHref(c);
  const link = c.linkType ? `${c.linkType === 'kandidaat' ? 'Kandidaat' : 'Contactpersoon'}${c.linkName ? `: ${c.linkName}` : ''}` : '';
  main.innerHTML =
    '<header class="wa-head">' +
      '<button type="button" class="vr-x wa-back" data-act="back" aria-label="Terug naar de gesprekken">‹</button>' +
      `<span class="wa-av" aria-hidden="true">${esc(initial(c.name))}</span>` +
      `<div class="wa-who"><b>${esc(c.name)}</b><small>${esc(phoneLabel(c.phone))}${link ? ` · ${href ? `<a href="${esc(href)}">${esc(link)}</a>` : esc(link)}` : ''}</small></div>` +
      '<div class="wa-hacts">' +
        (wa.bot ? `<button type="button" class="btn small${c.botOn ? ' wa-boton' : ''}" data-act="bot" aria-pressed="${c.botOn}" title="${c.botOn ? 'De bot antwoordt in dit gesprek. Klik om hem uit te zetten.' : 'De bot antwoordt niet in dit gesprek. Klik om hem aan te zetten.'}">Bot ${c.botOn ? 'aan' : 'uit'}</button>` : '') +
        `<a class="btn small" href="${esc(waLink(c))}" target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>` +
        `<button type="button" class="btn small" data-act="status">${c.status === 'open' ? 'Afgehandeld' : 'Heropenen'}</button>` +
        '<button type="button" class="btn small" data-act="edit">Wijzigen</button>' +
      '</div>' +
    '</header>' +
    (c.needsHuman ? `<div class="wa-alert" role="status"><p><b>Medewerker nodig.</b> ${esc(c.humanReason || 'De bot heeft het gesprek overgedragen.')}</p>` +
      '<span><button type="button" class="btn small primary" data-act="take">Ik pak het op</button>' +
      (wa.bot ? '<button type="button" class="btn small" data-act="bot-back">Bot laat verder</button>' : '') + '</span></div>' : '') +
    (c.botNote ? `<p class="wa-botnote">Bot: ${esc(c.botNote)}</p>` : '') +
    `<div class="wa-thread" id="wa-thread">${thread()}</div>` +
    composer(c);
  const t = $('wa-text');
  if (t) { t.value = draft.get(c.id) || ''; grow(t); }
}

function thread() {
  if (!messages.length) return `<p class="wa-note">Nog geen berichten. Typ hieronder je eerste bericht${current.status === 'afgehandeld' ? '' : ', of zet een bericht dat je hebt ontvangen erbij'}.</p>`;
  let html = '';
  let day = '';
  for (const m of messages) {
    const k = dayKey(m.at);
    if (k !== day) { day = k; html += `<p class="wa-day"><span>${esc(dayLabel(m.at))}</span></p>`; }
    const meta = [timeOf(m.at), m.dir === 'uit' ? m.by : '', viaText(m)].filter(Boolean).join(' · ');
    html += `<div class="wa-msg ${m.dir === 'uit' ? 'out' : 'in'}${m.via === 'bot' ? ' bot' : ''}${m.status === 'failed' ? ' failed' : ''}"><div class="wa-bubble"><p>${esc(m.text).replace(/\n/g, '<br>')}</p>` +
      `<span class="wa-meta">${esc(meta)}${delMsg === m.id
        ? ` <button type="button" class="wa-del yes" data-act="msg-del-yes" data-id="${m.id}">Ja, verwijderen</button> <button type="button" class="wa-del" data-act="msg-del-no">Nee</button>`
        : ` <button type="button" class="wa-del" data-act="msg-del" data-id="${m.id}" aria-label="Bericht verwijderen" title="Verwijderen">×</button>`}</span></div></div>`;
  }
  return html;
}

const STATUS = { sent: 'verstuurd', delivered: 'afgeleverd', read: 'gelezen', failed: 'niet verstuurd' };
function viaText(m) {
  if (m.dir === 'in') return m.via === 'whatsapp' ? '' : 'met de hand toegevoegd';
  if (m.via === 'api' || m.via === 'bot') return m.status === 'failed' ? `niet verstuurd${m.error ? `: ${m.error}` : ''}` : STATUS[m.status] || 'verstuurd';
  return m.via === 'link' ? 'via WhatsApp geopend' : 'alleen bewaard';
}

function composer(c) {
  if (wa.connected && mode === 'in') mode = 'uit';
  const live = wa.connected && c.windowOpen;
  const note = !wa.connected ? ''
    : !c.windowOpen ? `<p class="wa-note">${c.lastInAt ? `${esc(first(c.name) || c.name)} stuurde langer dan 24 uur geleden voor het laatst een bericht` : `${esc(first(c.name) || c.name)} heeft nog geen bericht gestuurd`}. WhatsApp staat dan alleen goedgekeurde sjablonen toe, dus dit gaat via WhatsApp op je telefoon of computer.</p>`
      : wa.bot && c.botOn && !c.needsHuman ? '<p class="wa-note">De bot antwoordt in dit gesprek. Stuur je zelf een bericht, dan neem jij het over en gaat de bot hier uit.</p>' : '';
  const tplOpts = templates.length
    ? `<select id="wa-tpl" aria-label="Snelle tekst invoegen"><option value="">Snelle tekst…</option>${templates.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join('')}</select>`
    : '<button type="button" class="btn small" data-act="tpls">Snelle tekst maken</button>';
  return `<form class="wa-compose${mode === 'in' ? ' incoming' : ''}" id="wa-send" novalidate>` +
    '<div class="wa-crow">' +
      (wa.connected ? '<span></span>' : `<div class="rpseg wa-mode" role="group" aria-label="Wat wil je doen"><button type="button" data-mode="uit" aria-pressed="${mode === 'uit'}">Ik stuur</button><button type="button" data-mode="in" aria-pressed="${mode === 'in'}">Ontvangen</button></div>`) +
      (mode === 'uit' ? tplOpts : `<label class="wa-at"><span>Ontvangen op</span><input id="wa-at" type="datetime-local" value="${localNow()}" max="${localNow()}"></label>`) +
    '</div>' +
    `<textarea id="wa-text" rows="2" maxlength="4000" placeholder="${mode === 'uit' ? `Bericht aan ${esc(first(c.name) || c.name)}` : `Plak of typ het bericht van ${esc(first(c.name) || c.name)}`}" aria-label="${mode === 'uit' ? 'Je bericht' : 'Ontvangen bericht'}"></textarea>` +
    note +
    '<p class="msg bad" id="wa-err" role="alert"></p>' +
    '<div class="wa-cacts">' +
      (mode === 'in' ? '<button type="submit" class="btn primary">Bericht toevoegen</button>'
        : live ? '<button type="button" class="btn" data-act="send-link" title="Open WhatsApp met de tekst klaar en bewaar het bericht hier">Via WhatsApp-app</button><button type="submit" class="btn primary">Versturen</button>'
          : '<button type="button" class="btn" data-act="save-only" title="Bewaar het bericht zonder WhatsApp te openen (bijv. als je het al hebt verstuurd)">Alleen bewaren</button><button type="submit" class="btn primary">Versturen via WhatsApp</button>') +
    '</div></form>';
}

function grow(t) { t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight + 2, 220)}px`; }
function scrollDown() { const t = $('wa-thread'); if (t) t.scrollTop = t.scrollHeight; }
function rerenderThread() { const t = $('wa-thread'); if (t) { const at = t.scrollTop; t.innerHTML = thread(); t.scrollTop = at; } }

async function send(how) {
  const c = current;
  const t = $('wa-text');
  const text = t.value.trim();
  const err = $('wa-err');
  err.textContent = '';
  if (!text) { err.textContent = mode === 'uit' ? 'Typ eerst een bericht.' : 'Plak of typ eerst het ontvangen bericht.'; t.focus(); return; }
  let at;
  if (mode === 'in') {
    const v = $('wa-at').value;
    at = v ? new Date(v) : new Date();
    // Dezelfde minuut als nu → de echte tijd, zodat het bericht na je laatste bericht komt.
    if (Math.abs(Date.now() - at.getTime()) < 60000) at = new Date();
    if (Number.isNaN(at.getTime())) { err.textContent = 'Vul een geldige datum en tijd in.'; return; }
    if (at.getTime() > Date.now() + 60000) { err.textContent = 'Die tijd ligt in de toekomst.'; return; }
  }
  // WhatsApp meteen openen (nog tijdens de klik, anders blokkeert de browser het nieuwe venster).
  if (mode === 'uit' && how === 'link') window.open(waLink(c, text), '_blank', 'noopener');
  const form = $('wa-send');
  busy(form, true);
  const { ok, status, data } = await api('/api/whatsapp', { action: 'msg-add', chatId: c.id, dir: mode, text, at: at?.toISOString(), via: how }).catch(() => ({ ok: false, data: {} }));
  busy(form, false);
  if (!ok) {
    err.textContent = data.error || (how === 'api' ? 'Versturen lukt nu niet. Probeer het opnieuw.' : 'Bewaren lukt nu niet. Probeer het opnieuw.');
    // Buiten de 24 uur: het venster is dicht, laat de knop voor de WhatsApp-app zien (tekst blijft staan).
    if (status === 409 && data.window === false) { current = { ...current, windowOpen: false }; renderMain(); $('wa-err').textContent = data.error; }
    return;
  }
  draft.delete(c.id);
  messages.push(data.message);
  messages.sort((a, b) => a.at - b.at || a.id - b.id);
  current = { ...current, ...data.chat };
  setChat(data.chat);
  renderMain();
  scrollDown();
  $('wa-text')?.focus();
}

/* ---------- gesprek maken of wijzigen ---------- */
function show(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }
let searchTimer = null;
function chatForm(c = null, error = '') {
  show(`<form class="vr-card vr-form" id="wa-chatform" novalidate>${head(c ? 'Gesprek wijzigen' : 'Nieuw gesprek')}` +
    `<label><span>Zoek een kandidaat of contactpersoon <span class="vr-opt">(optioneel)</span></span><input id="wf-find" type="search" autocomplete="off" placeholder="Naam of telefoonnummer"></label>` +
    '<div class="wa-found" id="wf-found"></div>' +
    `<label>Naam<input id="wf-name" type="text" maxlength="80" autocomplete="off" value="${esc(c?.name || '')}"></label>` +
    `<label><span>Mobiel nummer <span class="vr-opt">(met WhatsApp)</span></span><input id="wf-phone" type="tel" maxlength="30" autocomplete="off" placeholder="06 12345678 of +32 470 12 34 56" value="${esc(c ? phoneLabel(c.phone) : '')}"></label>` +
    `<p class="wa-linked" id="wf-link">${c?.linkType ? linkText(c) : ''}</p>` +
    `<p class="msg bad" id="wf-err" role="alert">${esc(error)}</p>` +
    `<div class="vr-card-acts">${c ? '<button type="button" class="btn danger" data-act="chat-del">Verwijderen</button>' : ''}<button type="button" class="btn" data-act="close">Annuleren</button><button type="submit" class="btn primary">${c ? 'Opslaan' : 'Gesprek starten'}</button></div></form>`);
  dlg.dataset.link = JSON.stringify(c?.linkType ? { linkType: c.linkType, linkId: c.linkId, linkName: c.linkName } : {});
  $(c ? 'wf-name' : 'wf-find').focus();
}
const linkText = (l) => `Gekoppeld aan ${l.linkType === 'kandidaat' ? 'kandidaat' : 'contactpersoon'} ${esc(l.linkName || '')} <button type="button" class="wa-del" data-act="unlink">ontkoppelen</button>`;
let found = [];
async function findPeople() {
  const q = $('wf-find').value.trim();
  const box = $('wf-found');
  if (q.length < 2) { box.innerHTML = ''; found = []; return; }
  const { ok, data } = await api(`/api/whatsapp?search=${encodeURIComponent(q)}`).catch(() => ({ ok: false, data: {} }));
  if (!dlg.open || $('wf-find')?.value.trim() !== q) return;
  found = ok ? data.items : [];
  box.innerHTML = !ok ? '<p class="msg bad">Zoeken lukt nu niet.</p>'
    : found.length ? found.map((x, k) => `<button type="button" class="wa-pick" data-act="pick" data-k="${k}"><b>${esc(x.name)}</b><small>${esc(x.sub)} · ${esc(phoneLabel(x.phone))}</small></button>`).join('')
      : '<p class="wa-note">Niemand gevonden met een telefoonnummer. Vul hieronder naam en nummer zelf in.</p>';
}
async function saveChat() {
  const editing = dlg.dataset.edit ? Number(dlg.dataset.edit) : null;
  const link = JSON.parse(dlg.dataset.link || '{}');
  const name = $('wf-name').value.trim();
  const phone = $('wf-phone').value.trim();
  const err = $('wf-err');
  if (!name) { err.textContent = 'Vul een naam in.'; $('wf-name').focus(); return; }
  if (!phone) { err.textContent = 'Vul het mobiele nummer in.'; $('wf-phone').focus(); return; }
  busy($('wa-chatform'), true);
  const { ok, status, data } = await api('/api/whatsapp', { action: 'chat-save', id: editing || undefined, name, phone, ...link }).catch(() => ({ ok: false, data: {} }));
  busy($('wa-chatform'), false);
  if (!ok) {
    err.innerHTML = esc(data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.') + (status === 409 && data.existing ? ` <button type="button" class="wa-del" data-act="goto" data-id="${data.existing}">Open dat gesprek</button>` : '');
    return;
  }
  dlg.close();
  setChat(data.chat);
  if (editing) { current = { ...current, ...data.chat }; renderMain(); scrollDown(); } else go(data.chat.id);
}

/* ---------- snelle teksten ---------- */
let editTpl = null;
function tplDialog(error = '') {
  const t = editTpl ? templates.find((x) => x.id === editTpl) : null;
  show(`<div class="vr-card">${head('Snelle teksten')}` +
    '<p class="wa-note">Teksten die je vaak stuurt. {voornaam}, {naam} en {ik} worden bij het invoegen vervangen door de voornaam en naam van het contact en jouw voornaam.</p>' +
    (templates.length ? `<ul class="wa-tpls">${templates.map((x) => `<li><div><b>${esc(x.title)}</b><span>${esc(x.text)}</span></div>` +
      `<span class="wa-tacts"><button type="button" class="btn small" data-act="tpl-edit" data-id="${x.id}">Wijzig</button><button type="button" class="btn small" data-act="tpl-del" data-id="${x.id}" aria-label="${esc(x.title)} verwijderen">×</button></span></li>`).join('')}</ul>` : '') +
    `<form class="vr-form wa-tplform" id="wa-tplform" novalidate><h3>${t ? 'Tekst wijzigen' : 'Nieuwe tekst'}</h3>` +
      `<label>Titel<input id="wt-title" type="text" maxlength="60" autocomplete="off" placeholder="Bijv. Uitnodiging gesprek" value="${esc(t?.title || '')}"></label>` +
      `<label>Tekst<textarea id="wt-text" rows="4" maxlength="2000" placeholder="Hoi {voornaam}, …">${esc(t?.text || '')}</textarea></label>` +
      `<p class="msg bad" role="alert">${esc(error)}</p>` +
      `<div class="vr-card-acts">${t ? '<button type="button" class="btn" data-act="tpl-cancel">Annuleren</button>' : ''}<button type="submit" class="btn primary">${t ? 'Opslaan' : 'Toevoegen'}</button></div>` +
    '</form></div>');
}
async function tplCall(body) {
  const { ok, data } = await api('/api/whatsapp', body).catch(() => ({ ok: false, data: {} }));
  if (!ok) { tplDialog(data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'); return; }
  templates = data.templates;
  editTpl = null;
  tplDialog();
  if (current && !current.loading && !current.error && mode === 'uit') { const keep = $('wa-text')?.value; renderMain(); if (keep) { $('wa-text').value = keep; grow($('wa-text')); } }
}

/* ---------- gebeurtenissen ---------- */
$('wa-q').addEventListener('input', renderList);
document.querySelector('.wa-filter').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderList(); } });
$('wa-new').addEventListener('click', () => { delete dlg.dataset.edit; chatForm(); });
$('wa-tpls').addEventListener('click', () => { editTpl = null; tplDialog(); });
$('wa-list').addEventListener('click', (e) => { const a = e.target.closest('.wa-item'); if (a) { e.preventDefault(); go(Number(a.dataset.id)); } });
addEventListener('popstate', openRoute);
addEventListener('hashchange', openRoute);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadList(); });

$('wa-main').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act], [data-mode]');
  if (!b) return;
  if (b.dataset.mode) {
    const keep = $('wa-text')?.value || '';
    mode = b.dataset.mode;
    renderMain();
    $('wa-text').value = keep; grow($('wa-text')); $('wa-text').focus();
    return;
  }
  const act = b.dataset.act;
  if (act === 'back') go(null);
  else if (act === 'edit') { dlg.dataset.edit = String(current.id); chatForm(current); }
  else if (act === 'tpls') { editTpl = null; tplDialog(); }
  else if (act === 'save-only') send('hand');
  else if (act === 'send-link') send('link');
  else if (act === 'bot' || act === 'take' || act === 'bot-back') {
    const on = act === 'bot-back' || (act === 'bot' && !current.botOn);
    b.disabled = true;
    const { ok, data } = await api('/api/whatsapp', { action: 'chat-bot', id: current.id, on }).catch(() => ({ ok: false, data: {} }));
    if (!ok) { b.disabled = false; $('wa-err').textContent = data.error || 'Dat lukt nu niet.'; return; }
    current = { ...current, ...data.chat };
    setChat(data.chat);
    renderMain();
    if (on) refreshCurrent(true);
  }
  else if (act === 'status') {
    b.disabled = true;
    const { ok, data } = await api('/api/whatsapp', { action: 'chat-status', id: current.id, status: current.status === 'open' ? 'afgehandeld' : 'open' }).catch(() => ({ ok: false, data: {} }));
    if (!ok) { b.disabled = false; $('wa-err').textContent = data.error || 'Dat lukt nu niet.'; return; }
    current = { ...current, ...data.chat };
    setChat(data.chat);
    if (data.chat.status === 'afgehandeld' && filter === 'open' && matchMedia('(max-width: 760px)').matches) go(null); else renderMain();
  } else if (act === 'msg-del') { delMsg = Number(b.dataset.id); rerenderThread(); }
  else if (act === 'msg-del-no') { delMsg = null; rerenderThread(); }
  else if (act === 'msg-del-yes') {
    const id = Number(b.dataset.id);
    b.disabled = true;
    const { ok, data } = await api('/api/whatsapp', { action: 'msg-delete', id }).catch(() => ({ ok: false, data: {} }));
    if (!ok) { b.disabled = false; return; }
    delMsg = null;
    messages = messages.filter((m) => m.id !== id);
    setChat(data.chat);
    rerenderThread();
  }
});
$('wa-main').addEventListener('change', (e) => {
  if (e.target.id !== 'wa-tpl' || !e.target.value) return;
  const t = templates.find((x) => x.id === Number(e.target.value));
  e.target.value = '';
  if (!t) return;
  const box = $('wa-text');
  const add = fill(t.text, current);
  box.value = box.value.trim() ? `${box.value.trimEnd()}\n${add}` : add;
  draft.set(current.id, box.value);
  grow(box);
  box.focus();
});
$('wa-main').addEventListener('input', (e) => { if (e.target.id === 'wa-text') { draft.set(current.id, e.target.value); grow(e.target); } });
$('wa-main').addEventListener('keydown', (e) => {
  // Ctrl/Cmd + Enter verstuurt (Enter alleen = nieuwe regel, net als op de telefoon).
  if (e.target.id === 'wa-text' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(sendHow()); }
});
const sendHow = () => (mode === 'in' ? 'hand' : wa.connected && current?.windowOpen ? 'api' : 'link');
$('wa-main').addEventListener('submit', (e) => { e.preventDefault(); send(sendHow()); });

dlg.addEventListener('click', async (e) => {
  if (e.target === dlg) { dlg.close(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'close') dlg.close();
  else if (act === 'copy') { navigator.clipboard?.writeText(b.dataset.v).then(() => { b.textContent = 'Gekopieerd'; }, () => {}); }
  else if (act === 'unlink-wa') {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Echt ontkoppelen?'; return; }
    saveSetup({ clearWa: true, token: '', appSecret: '', phoneId: '', botOn: false });
  } else if (act === 'pick') {
    const x = found[Number(b.dataset.k)];
    if (!x) return;
    $('wf-name').value = x.name;
    $('wf-phone').value = phoneLabel(x.phone);
    const link = { linkType: x.type, linkId: x.id, linkName: x.name };
    dlg.dataset.link = JSON.stringify(link);
    $('wf-link').innerHTML = linkText(link);
    $('wf-found').innerHTML = '';
    $('wf-find').value = '';
  } else if (act === 'unlink') { dlg.dataset.link = '{}'; $('wf-link').innerHTML = ''; }
  else if (act === 'goto') { dlg.close(); go(Number(b.dataset.id)); }
  else if (act === 'chat-del') {
    b.textContent = 'Echt verwijderen?';
    b.dataset.act = 'chat-del-yes';
  } else if (act === 'chat-del-yes') {
    busy($('wa-chatform'), true);
    const id = Number(dlg.dataset.edit);
    const { ok, data } = await api('/api/whatsapp', { action: 'chat-delete', id, confirm: true }).catch(() => ({ ok: false, data: {} }));
    if (!ok) { busy($('wa-chatform'), false); $('wf-err').textContent = data.error || 'Verwijderen lukt nu niet.'; return; }
    dlg.close();
    chats = chats.filter((c) => c.id !== id);
    draft.delete(id);
    go(null);
  } else if (act === 'tpl-edit') { editTpl = Number(b.dataset.id); tplDialog(); $('wt-text').focus(); }
  else if (act === 'tpl-cancel') { editTpl = null; tplDialog(); }
  else if (act === 'tpl-del') {
    if (b.dataset.sure) { b.disabled = true; tplCall({ action: 'tpl-delete', id: Number(b.dataset.id) }); return; }
    b.dataset.sure = '1'; b.textContent = 'Zeker?';
  }
});
dlg.addEventListener('input', (e) => {
  if (e.target.id === 'wf-find') { clearTimeout(searchTimer); searchTimer = setTimeout(findPeople, 250); }
});
dlg.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'wa-chatform') saveChat();
  if (e.target.id === 'wa-setupform') saveSetup();
  if (e.target.id === 'wa-tplform') {
    const title = $('wt-title').value.trim();
    const text = $('wt-text').value.trim();
    if (!title || !text) { e.target.querySelector('.msg.bad').textContent = 'Vul een titel en een tekst in.'; return; }
    busy(e.target, true);
    tplCall({ action: 'tpl-save', id: editTpl || undefined, title, text });
  }
});
dlg.addEventListener('close', () => { found = []; });

/* ---------- bijwerken terwijl de pagina open staat ---------- */
// Met koppeling komen berichten vanzelf binnen; elke paar seconden kijken of er iets nieuws is.
async function refreshCurrent(force = false) {
  const c = current;
  if (!c || c.loading || c.error) return;
  const { ok, data } = await api(`/api/whatsapp?chat=${c.id}`).catch(() => ({ ok: false, data: {} }));
  if (!ok || current?.id !== c.id) return;
  const sig = (list) => list.map((m) => `${m.id}:${m.status}`).join(',');
  const head = (x) => [x.name, x.botOn, x.needsHuman, x.humanReason, x.botNote, x.windowOpen, x.status, x.linkName].join('|');
  const changedMsgs = force || sig(data.messages) !== sig(messages);
  const changedHead = head(data.chat) !== head(current);
  if (!changedMsgs && !changedHead) return;
  const t = $('wa-thread');
  const atBottom = !t || t.scrollHeight - t.scrollTop - t.clientHeight < 40;
  messages = data.messages;
  setChat(data.chat);
  if (changedHead) {
    const focus = document.activeElement?.id === 'wa-text';
    renderMain();
    if (focus) $('wa-text')?.focus();
  } else rerenderThread();
  if (atBottom) scrollDown();
}
setInterval(() => {
  if (document.hidden || !wa.connected || dlg.open) return;
  loadList();
  refreshCurrent();
}, POLL_MS);

/* ---------- koppeling & bot (alleen beheerders) ---------- */
let settings = null;
async function openSetup() {
  show(`<div class="vr-card">${head('Koppeling &amp; bot')}<p class="placeholder">Laden…</p></div>`);
  const { ok, data } = await api('/api/whatsapp?settings=1').catch(() => ({ ok: false, data: {} }));
  if (!ok) { show(`<div class="vr-card">${head('Koppeling &amp; bot')}<p class="msg bad" role="alert">${esc(data.error || 'Laden lukt nu niet.')}</p></div>`); return; }
  settings = data.settings;
  setupForm();
}
const filled = (yes) => (yes ? '<span class="vr-ok">ingevuld</span>' : '');
function setupForm(error = '', okText = '') {
  const s = settings;
  const times = []; for (let h = 7; h <= 21; h++) for (const m of ['00', '30']) times.push(`${String(h).padStart(2, '0')}:${m}`);
  const opt = (v, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${v}</option>`;
  show(`<form class="vr-card vr-form wa-setup" id="wa-setupform" novalidate>${head('Koppeling &amp; bot')}` +
    `<p class="msg bad" role="alert" id="ws-err">${esc(error)}</p>${okText ? `<p class="vr-ok" role="status">${esc(okText)}</p>` : ''}` +
    '<h3>1. WhatsApp (officiële Cloud API van Meta)</h3>' +
    `<p class="wa-note">${s.connected ? `Gekoppeld${s.number ? ` met ${esc(s.number)}` : ''}${s.numberName ? ` (${esc(s.numberName)})` : ''}.` : 'Nog niet gekoppeld.'} In Meta for Developers: maak een app (type Business) met het product WhatsApp, voeg je nummer toe en maak bij Business-instellingen → Systeemgebruikers een permanente toegangssleutel met de rechten whatsapp_business_messaging en whatsapp_business_management.</p>` +
    `<label><span>Toegangssleutel ${filled(s.hasToken)}</span><input id="ws-token" type="password" autocomplete="off" placeholder="${s.hasToken ? 'Laat leeg om te houden' : 'EAA…'}"></label>` +
    `<label>Phone number ID<input id="ws-phone" type="text" inputmode="numeric" autocomplete="off" value="${esc(s.phoneId)}"></label>` +
    `<label><span>App secret ${filled(s.hasAppSecret)}</span><input id="ws-secret" type="password" autocomplete="off" placeholder="${s.hasAppSecret ? 'Laat leeg om te houden' : 'App-instellingen → Basis → App secret'}"></label>` +
    '<p class="wa-note">Webhook in Meta (WhatsApp → Configuratie), en abonneer op het veld <b>messages</b>:</p>' +
    `<div class="wa-copy"><span>Callback-URL</span><code>${esc(s.webhookUrl)}</code><button type="button" class="btn small" data-act="copy" data-v="${esc(s.webhookUrl)}">Kopieer</button></div>` +
    `<div class="wa-copy"><span>Verify token</span><code>${esc(s.verifyToken)}</code><button type="button" class="btn small" data-act="copy" data-v="${esc(s.verifyToken)}">Kopieer</button></div>` +
    '<h3>2. Bot (Claude)</h3>' +
    `<p class="wa-note">De bot gebruikt Claude van Anthropic. Maak een sleutel op console.anthropic.com (betalen per gebruik, enkele centen per gesprek). ${s.aiFromEnv ? 'Er staat al een sleutel in Vercel (ANTHROPIC_API_KEY).' : ''}</p>` +
    `<label><span>Claude API-sleutel ${filled(s.hasAiKey)}</span><input id="ws-ai" type="password" autocomplete="off" placeholder="${s.hasAiKey ? 'Laat leeg om te houden' : 'sk-ant-…'}"></label>` +
    `<label class="wa-check"><input id="ws-boton" type="checkbox"${s.botOn ? ' checked' : ''}> Bot antwoordt zelf op nieuwe berichten</label>` +
    `<label><span>Wat moet de bot weten? <span class="vr-opt">(vacatures, werkwijze, vragen en antwoorden)</span></span><textarea id="ws-info" rows="8" maxlength="12000" placeholder="Bijv.: Makcs zoekt nu timmerlieden en betonvlechters in de regio Eindhoven. Je werkt via Makcs met een uitzendcontract…">${esc(s.instructions)}</textarea></label>` +
    '<p class="wa-note">Alleen wat hier staat gebruikt de bot voor inhoudelijke antwoorden. Weet hij iets niet, dan draagt hij het gesprek over.</p>' +
    '<h3>3. Intakes die de bot plant</h3>' +
    `<div class="wa-row"><label>Van<select id="ws-from">${times.map((t) => opt(t, s.intakeFrom)).join('')}</select></label><label>Tot<select id="ws-to">${times.map((t) => opt(t, s.intakeTo)).join('')}</select></label></div>` +
    `<label>Bij wie<select id="ws-owner"><option value="">Niemand in het bijzonder</option>${s.users.map((u) => `<option value="${esc(u.username)}"${u.username === s.intakeOwner ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>` +
    '<p class="wa-note">Maandag t/m vrijdag, 30 minuten, alleen tijden zonder andere sollicitatie (of afspraak van deze collega) in de Makcs Agenda.</p>' +
    `<div class="vr-card-acts">${s.connected ? '<button type="button" class="btn danger" data-act="unlink-wa">WhatsApp ontkoppelen</button>' : ''}<button type="button" class="btn" data-act="close">Sluiten</button><button type="submit" class="btn primary">Opslaan</button></div></form>`);
}
async function saveSetup(extra = {}) {
  const form = $('wa-setupform');
  const body = {
    action: 'settings-save', token: $('ws-token').value, phoneId: $('ws-phone').value, appSecret: $('ws-secret').value, aiKey: $('ws-ai').value,
    botOn: $('ws-boton').checked, instructions: $('ws-info').value, intakeFrom: $('ws-from').value, intakeTo: $('ws-to').value, intakeOwner: $('ws-owner').value, ...extra,
  };
  busy(form, true);
  const { ok, data } = await api('/api/whatsapp', body).catch(() => ({ ok: false, data: {} }));
  if (!ok) { busy(form, false); $('ws-err').textContent = data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'; $('ws-err').scrollIntoView({ block: 'nearest' }); return; }
  settings = data.settings;
  setupForm('', extra.clearWa ? 'WhatsApp is ontkoppeld.' : 'Opgeslagen.');
  loadList();
}
$('wa-setup').addEventListener('click', openSetup);

await loadList();
openRoute();
