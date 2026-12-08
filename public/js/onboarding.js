// Onboarding voor kandidaten: één vraag per scherm, zonder voortgangsbalk of teller.
// Elk antwoord wordt meteen bewaard (je kunt dus later verder); na de laatste vraag gaat alles naar het kandidaatprofiel.
// Adres in Nederland: alleen postcode en huisnummer, de rest zoekt de server op (PDOK).
// De vragen staan in onboarding-questions.js. Een beheerder ziet hier een voorbeeld; dan wordt niets bewaard.
import { setupPage } from './layout.js';
import { api, logout } from './api.js';
import { fmtPhone } from './werving.js';
import { QUESTIONS, checkAnswer } from './onboarding-questions.js';
import { HOME } from './roles.js';

const me = await setupPage();
const main = document.getElementById('main');
const el = (tag, props = {}, text) => { const n = Object.assign(document.createElement(tag), props); if (text != null) n.textContent = text; return n; };
const svg = (path, size = 18) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; };
const ICON = {
  arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  back: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h8V3"/><path d="M8 14h8"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/>',
};
const optValue = (o) => (o && typeof o === 'object' ? o.value : o);
const optLabel = (o) => (o && typeof o === 'object' ? o.label : String(o));
const fine = window.matchMedia('(pointer: fine)').matches;
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let answers = {};
let preview = me.role !== 'kandidaat';
let step = -1; // -1 = welkom, QUESTIONS.length = klaar
const firstName = () => String(answers.first || (me.name && !/@/.test(me.name) ? me.name.split(' ')[0] : '')).trim();

// Eigen kopregel: logo en uitloggen (de gewone bovenbalk is tijdens de onboarding verborgen).
document.body.classList.add('ob-mode');
const head = el('header', { className: 'ob-head' });
const brand = el('span', { className: 'ob-brand' });
brand.append(el('img', { src: '/img/logo.png', alt: '', width: 26, height: 27 }), el('span', {}, 'Makcs'));
const out = el('button', { type: 'button', className: 'ob-out' }, preview ? 'Voorbeeld sluiten' : 'Uitloggen');
out.addEventListener('click', () => (preview ? location.assign(HOME) : logout()));
head.append(brand, out);
main.before(head);

/* ---------- schermen wisselen ---------- */
let keyHandler = null;
async function screen(children, cls = '') {
  const old = main.querySelector('.ob-card');
  if (old && !calm) { old.classList.add('out'); await new Promise((r) => { setTimeout(r, 170); }); }
  const card = el('section', { className: `ob-card ${cls}` });
  card.append(...children);
  main.replaceChildren(card);
  window.scrollTo(0, 0);
  if (fine) (card.querySelector('[data-autofocus]') || card.querySelector('input, textarea') || card.querySelector('.ob-go'))?.focus();
  return card;
}
document.addEventListener('keydown', (e) => keyHandler?.(e));

const nav = (...kids) => { const n = el('div', { className: 'ob-nav' }); n.append(...kids); return n; };
function goButton(label = 'Volgende') {
  const b = el('button', { type: 'button', className: 'ob-go' });
  b.append(el('span', {}, label), svg(ICON.arrow));
  return b;
}
function backButton() {
  const b = el('button', { type: 'button', className: 'ob-back', title: 'Vorige vraag' });
  b.setAttribute('aria-label', 'Vorige vraag');
  b.append(svg(ICON.back));
  b.addEventListener('click', () => { step -= 1; show(); });
  return b;
}
const enterHint = () => el('span', { className: 'ob-enter' }, 'of druk op Enter ↵');

/* ---------- welkom ---------- */
function welcome() {
  const again = Object.keys(answers).length > 0;
  const facts = el('ul', { className: 'ob-facts' });
  for (const [ic, t] of [[ICON.clock, 'Duurt ongeveer 3 minuten'], [ICON.save, 'Alles wordt meteen bewaard'], [ICON.chat, 'Daarna nemen we contact met je op']]) {
    const li = el('li'); li.append(svg(ic, 18), el('span', {}, t)); facts.append(li);
  }
  const go = goButton(again ? 'Verder waar je was' : 'Laten we beginnen');
  go.dataset.autofocus = '1';
  go.addEventListener('click', () => { step = again ? firstOpen() : 0; show(); });
  const kids = [
    el('img', { src: '/img/logo.png', alt: '', className: 'ob-logo', width: 58, height: 60 }),
    el('h1', { className: 'ob-title' }, firstName() ? `Welkom, ${firstName()}.` : 'Welkom.'),
    el('p', { className: 'ob-lead' }, 'Fijn dat je er bent. Voordat je verdergaat, willen we je graag wat beter leren kennen. We stellen je steeds één korte vraag.'),
    facts,
  ];
  if (preview) kids.push(el('p', { className: 'ob-preview' }, 'Voorbeeld voor beheerders: wat je hier invult, wordt niet bewaard.'));
  kids.push(nav(go));
  keyHandler = (e) => { if (e.key === 'Enter' && e.target === document.body) go.click(); };
  screen(kids, 'center');
}

// Eerste vraag die nog geen (geldig) antwoord heeft.
function firstOpen() {
  const i = QUESTIONS.findIndex((q) => answers[q.id] === undefined || !checkAnswer(q, answers[q.id]).ok);
  return i < 0 ? QUESTIONS.length - 1 : i;
}

/* ---------- invulvelden ---------- */
function field(label, input, cls = '') {
  const l = el('label', { className: `ob-field ${cls}` });
  l.append(el('span', {}, label), input);
  return l;
}
const textInput = (props = {}) => el('input', { className: 'ob-input', type: 'text', ...props });

// Adres. Nederland: postcode + huisnummer → straat, woonplaats en provincie worden opgezocht.
function addressBody(q, val, msg) {
  const nl = (answers.country || 'Nederland') === 'Nederland';
  const v = { zip: '', nr: '', add: '', street: '', city: '', province: '', ...(val || {}) };
  const body = el('div', { className: 'ob-body ob-address' });
  const street = textInput({ value: v.street, autocomplete: 'street-address' });
  const city = textInput({ value: v.city, autocomplete: 'address-level2' });
  let province = v.province || '';
  if (!nl) {
    const zip = textInput({ value: v.zip, autocomplete: 'postal-code' });
    body.append(field('Straat en huisnummer', street), el('div', { className: 'ob-row' }));
    body.lastChild.append(field('Postcode', zip, 'narrow'), field('Woonplaats', city));
    return { body, read: () => ({ zip: zip.value, street: street.value, city: city.value, province: '' }) };
  }
  const zip = textInput({ value: v.zip, autocomplete: 'postal-code', maxLength: 7, placeholder: '1234 AB' });
  const nr = textInput({ value: v.nr, inputMode: 'numeric', maxLength: 6, placeholder: '12' });
  const add = textInput({ value: v.add, maxLength: 6, placeholder: 'A' });
  zip.spellcheck = false;
  const row = el('div', { className: 'ob-row' });
  row.append(field('Postcode', zip, 'zip'), field('Huisnummer', nr, 'nr'), field('Toevoeging', add, 'add'));
  const found = el('div', { className: 'ob-found', hidden: true });
  const manual = el('div', { className: 'ob-manual', hidden: true });
  manual.append(field('Straat en huisnummer', street), field('Woonplaats', city));
  body.append(row, found, manual);

  const showFound = () => {
    found.replaceChildren();
    const txt = el('div');
    txt.append(el('b', {}, street.value), el('span', {}, [zip.value.toUpperCase(), city.value].filter(Boolean).join(' ') + (province ? ` · provincie ${province}` : '')));
    const edit = el('button', { type: 'button', className: 'ob-link' }, 'Aanpassen');
    edit.addEventListener('click', () => { manual.hidden = false; found.hidden = true; street.focus(); });
    found.append(svg(ICON.pin, 22), txt, edit);
    found.hidden = false;
    manual.hidden = true;
  };
  if (v.street && v.city) showFound();

  let timer = null;
  let seq = 0;
  const lookup = async () => {
    const pc = zip.value.toUpperCase().replace(/\s/g, '');
    if (!/^[1-9]\d{3}[A-Z]{2}$/.test(pc) || !nr.value.trim()) return;
    const my = ++seq;
    found.hidden = false;
    found.replaceChildren(el('span', { className: 'ob-searching' }, 'Adres opzoeken…'));
    const { ok, data } = await api(`/api/onboarding?postcode=${encodeURIComponent(pc)}&nr=${encodeURIComponent(nr.value.trim())}&add=${encodeURIComponent(add.value.trim())}`).catch(() => ({ ok: false, data: {} }));
    if (my !== seq) return;
    if (ok && data.found && data.exact) {
      zip.value = data.zip; street.value = data.street; city.value = data.city; province = data.province || '';
      msg.textContent = '';
      showFound();
    } else {
      // Niet gevonden (of geen verbinding): zelf invullen, met wat we wel weten alvast ingevuld.
      if (ok && data.found) { zip.value = data.zip; city.value = data.city; province = data.province || ''; street.value = data.streetName ? `${data.streetName} ${nr.value.trim()}${add.value.trim()}` : street.value; }
      found.hidden = false;
      found.replaceChildren(el('span', { className: 'ob-searching' }, ok && data.found ? 'Dit huisnummer vonden we niet bij deze postcode. Controleer het even hieronder.' : 'We konden dit adres niet vinden. Vul je straat en woonplaats hieronder in.'));
      manual.hidden = false;
    }
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(lookup, 350); };
  zip.addEventListener('input', later);
  nr.addEventListener('input', () => { nr.value = nr.value.replace(/\D/g, ''); later(); });
  add.addEventListener('input', later);
  zip.addEventListener('blur', () => { const p = zip.value.toUpperCase().replace(/\s/g, ''); if (/^\d{4}[A-Z]{2}$/.test(p)) zip.value = `${p.slice(0, 4)} ${p.slice(4)}`; });
  return {
    body,
    read: () => ({ zip: zip.value.toUpperCase().replace(/^(\d{4})\s*([A-Z]{2})$/, '$1 $2'), nr: nr.value, add: add.value, street: street.value, city: city.value, province }),
    check: () => {
      if (!/^[1-9]\d{3}\s?[A-Za-z]{2}$/.test(zip.value.trim())) return 'Vul een Nederlandse postcode in, bijvoorbeeld 1234 AB.';
      if (!nr.value.trim()) return 'Vul je huisnummer in.';
      if (!street.value.trim() || !city.value.trim()) { manual.hidden = false; return 'Vul je straat en woonplaats in.'; }
      return '';
    },
  };
}

/* ---------- één vraag ---------- */
function question(q) {
  const kids = [];
  if (q.section) kids.push(el('p', { className: 'ob-section' }, q.section));
  kids.push(el('h1', { className: 'ob-title' }, q.q));
  if (q.hint) kids.push(el('p', { className: 'ob-hint' }, q.hint));
  const msg = el('p', { className: 'ob-msg', role: 'alert' });
  let body;
  let read;
  let extraCheck = () => '';
  const val = answers[q.id];
  const go = goButton(q.type === 'textarea' && !q.required ? 'Afronden' : 'Volgende');

  if (q.type === 'choice' || q.type === 'multi') {
    const multi = q.type === 'multi';
    body = el('div', { className: `ob-body ob-opts${multi ? ' multi' : ''}${q.options.length > 6 ? ' many' : ''}` });
    const chosen = new Set(multi ? (Array.isArray(val) ? val : []) : (val !== undefined && val !== '' ? [val] : []));
    const buttons = q.options.map((o, i) => {
      const v = optValue(o);
      const b = el('button', { type: 'button', className: 'ob-opt' });
      b.append(el('kbd', {}, String.fromCharCode(65 + i)), el('span', {}, optLabel(o)), svg(ICON.check, 18));
      const mark = () => b.setAttribute('aria-pressed', String([...chosen].some((c) => String(c) === String(v))));
      mark();
      b.addEventListener('click', () => {
        if (multi) { if (chosen.has(v)) chosen.delete(v); else chosen.add(v); buttons.forEach((x) => x.mark()); msg.textContent = ''; return; }
        chosen.clear(); chosen.add(v); buttons.forEach((x) => x.mark());
        setTimeout(() => next(v), calm ? 0 : 220); // even laten zien wat je koos
      });
      b.mark = mark;
      if (i === 0) b.dataset.autofocus = '1';
      body.append(b);
      return b;
    });
    read = () => (multi ? q.options.map(optValue).filter((v) => chosen.has(v)) : [...chosen][0] ?? '');
    // Toetsen A, B, C … kiezen ook.
    keyHandler = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      const i = e.key.length === 1 ? e.key.toUpperCase().charCodeAt(0) - 65 : -1;
      if (i >= 0 && i < buttons.length) { e.preventDefault(); buttons[i].click(); }
      else if (e.key === 'Enter' && multi && e.target.tagName !== 'BUTTON') go.click();
    };
  } else if (q.type === 'address') {
    const a = addressBody(q, val, msg);
    body = a.body; read = a.read; if (a.check) extraCheck = a.check;
  } else {
    body = el('div', { className: 'ob-body' });
    const i = q.type === 'textarea'
      ? el('textarea', { className: 'ob-input', rows: 4, value: val ?? '', maxLength: 2000 })
      : textInput({ type: q.type === 'number' ? 'text' : q.type, value: val ?? '' });
    if (q.type === 'number') i.inputMode = 'decimal';
    if (q.type === 'tel') i.inputMode = 'tel';
    if (q.autocomplete) i.autocomplete = q.autocomplete;
    i.setAttribute('aria-label', q.q);
    if (q.prefix || q.suffix) {
      const box = el('div', { className: 'ob-affix' });
      if (q.prefix) box.append(el('span', {}, q.prefix));
      box.append(i);
      if (q.suffix) box.append(el('span', {}, q.suffix));
      body.append(box);
    } else body.append(i);
    read = () => (q.type === 'tel' ? fmtPhone(i.value) : i.value);
  }
  if (q.type !== 'choice' && q.type !== 'multi') {
    keyHandler = (e) => { if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') { e.preventDefault(); go.click(); } };
  }

  go.addEventListener('click', () => next(read()));
  const navKids = [backButton()];
  if (q.type !== 'choice') navKids.push(el('span', { className: 'ob-spacer' }), q.type === 'textarea' ? el('span') : enterHint(), go);
  kids.push(body, msg, nav(...navKids));

  async function next(value) {
    const own = extraCheck();
    if (own) { msg.textContent = own; return; }
    const c = checkAnswer(q, value);
    if (!c.ok) { msg.textContent = c.error; return; }
    msg.textContent = '';
    go.disabled = true;
    const { ok, data } = await api('/api/onboarding', { id: q.id, value: c.value }, 'PUT').catch(() => ({ ok: false, data: {} }));
    go.disabled = false;
    if (!ok) { msg.textContent = data.error || 'Opslaan lukt nu niet. Controleer je internet en probeer het opnieuw.'; return; }
    answers[q.id] = c.value;
    step += 1;
    show();
  }
  screen(kids);
}

/* ---------- klaar ---------- */
async function finish() {
  keyHandler = null;
  await screen([el('div', { className: 'ob-spinner', 'aria-hidden': 'true' }), el('p', { className: 'ob-lead' }, 'Even geduld, we zetten alles klaar…')], 'center');
  const { ok, data } = await api('/api/onboarding', { action: 'finish' }).catch(() => ({ ok: false, data: {} }));
  if (!ok) {
    const i = QUESTIONS.findIndex((q) => q.id === data.missing);
    if (i >= 0) { step = i; show(); setTimeout(() => { const m = main.querySelector('.ob-msg'); if (m) m.textContent = data.error; }, 250); return; }
    const retry = goButton('Opnieuw proberen');
    retry.addEventListener('click', finish);
    screen([el('h1', { className: 'ob-title' }, 'Dat lukte niet'), el('p', { className: 'ob-lead' }, data.error || 'Controleer je internet en probeer het opnieuw.'), nav(retry)], 'center');
    return;
  }
  const done = goButton(preview ? 'Terug naar start' : 'Naar je startpagina');
  done.dataset.autofocus = '1';
  done.addEventListener('click', () => location.replace(HOME));
  const check = el('div', { className: 'ob-done', 'aria-hidden': 'true' });
  check.append(svg('<circle cx="12" cy="12" r="10" class="c"/><path d="m7.5 12.5 3 3 6-6.5" class="t"/>', 72));
  screen([
    check,
    el('h1', { className: 'ob-title' }, `Dank je wel${firstName() ? `, ${firstName()}` : ''}.`),
    el('p', { className: 'ob-lead' }, preview ? 'Einde van het voorbeeld. Er is niets bewaard.' : 'We hebben alles goed ontvangen. Een van onze collega’s neemt snel contact met je op.'),
    nav(done),
  ], 'center');
}

function show() {
  keyHandler = null;
  if (step < 0) welcome();
  else if (step >= QUESTIONS.length) finish();
  else question(QUESTIONS[step]);
}

const { ok, data } = await api('/api/onboarding').catch(() => ({ ok: false, data: {} }));
if (ok) { answers = data.answers || {}; preview = data.preview; if (data.done) location.replace(HOME); }
show();
