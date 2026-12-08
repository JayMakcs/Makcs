// Onboarding voor kandidaten: één vraag per scherm, zonder voortgangsbalk of teller.
// Elk antwoord wordt meteen bewaard (je kunt dus later verder); na de laatste vraag gaat alles naar het kandidaatprofiel.
// De vragen staan in onboarding-questions.js. Een beheerder ziet hier een voorbeeld; dan wordt niets bewaard.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { fmtPhone } from './werving.js';
import { QUESTIONS, checkAnswer } from './onboarding-questions.js';
import { HOME } from './roles.js';

const me = await setupPage();
const main = document.getElementById('main');
const el = (tag, props = {}, text) => { const n = Object.assign(document.createElement(tag), props); if (text != null) n.textContent = text; return n; };
const optValue = (o) => (o && typeof o === 'object' ? o.value : o);
const optLabel = (o) => (o && typeof o === 'object' ? o.label : String(o));
const firstName = () => String(answers.first || '').trim();

let answers = {};
let preview = me.role !== 'kandidaat';
let step = -1; // -1 = welkom, QUESTIONS.length = klaar

function screen(children, cls = '') {
  const card = el('section', { className: `ob-card ${cls}` });
  card.append(...children);
  main.replaceChildren(card);
  // Elk scherm schuift rustig binnen.
  card.classList.add('in');
  const f = card.querySelector('input, textarea, .ob-opt, button.primary');
  if (f && window.matchMedia('(pointer: fine)').matches) f.focus();
}

function welcome() {
  const kids = [
    el('img', { src: '/img/logo.png', alt: '', className: 'ob-logo', width: 46, height: 48 }),
    el('h1', {}, `Welkom${me.name && !/@/.test(me.name) ? `, ${me.name.split(' ')[0]}` : ''}!`),
    el('p', { className: 'ob-lead' }, 'Voordat je verdergaat, willen we je graag beter leren kennen. We stellen je steeds één vraag. Je antwoorden worden meteen bewaard, dus stoppen en later verdergaan kan gewoon.'),
  ];
  if (preview) kids.push(el('p', { className: 'ob-preview' }, 'Voorbeeld voor beheerders: wat je hier invult, wordt niet bewaard.'));
  const go = el('button', { type: 'button', className: 'ob-btn primary' }, Object.keys(answers).length ? 'Verder waar je was' : 'Beginnen');
  go.addEventListener('click', () => { step = Object.keys(answers).length ? firstOpen() : 0; show(); });
  kids.push(el('div', { className: 'ob-nav' }));
  kids[kids.length - 1].append(go);
  screen(kids, 'welcome');
}

// Eerste vraag die nog geen (geldig) antwoord heeft.
function firstOpen() {
  const i = QUESTIONS.findIndex((q) => answers[q.id] === undefined || !checkAnswer(q, answers[q.id]).ok);
  return i < 0 ? QUESTIONS.length - 1 : i;
}

function inputFor(q, value) {
  if (q.type === 'textarea') return el('textarea', { className: 'ob-input', rows: 5, value: value ?? '', maxLength: 2000 });
  const i = el('input', { className: 'ob-input', type: q.type === 'tel' ? 'tel' : q.type === 'number' ? 'text' : q.type, value: value ?? '' });
  if (q.type === 'number') { i.inputMode = 'decimal'; }
  if (q.autocomplete) i.autocomplete = q.autocomplete;
  return i;
}

function question(q) {
  const head = [el('h1', { className: 'ob-q' }, q.q)];
  if (q.hint) head.push(el('p', { className: 'ob-hint' }, q.hint));
  const msg = el('p', { className: 'ob-msg', role: 'alert' });
  const body = el('div', { className: `ob-body ob-${q.type}` });
  let read;
  const val = answers[q.id];

  if (q.type === 'choice') {
    const wrap = el('div', { className: 'ob-opts' });
    for (const o of q.options) {
      const b = el('button', { type: 'button', className: 'ob-opt' }, optLabel(o));
      b.setAttribute('aria-pressed', String(val !== undefined && String(val) === String(optValue(o))));
      b.addEventListener('click', () => {
        wrap.querySelectorAll('.ob-opt').forEach((x) => x.setAttribute('aria-pressed', 'false'));
        b.setAttribute('aria-pressed', 'true');
        next(optValue(o));
      });
      wrap.append(b);
    }
    body.append(wrap);
    read = () => { const p = [...wrap.children].findIndex((x) => x.getAttribute('aria-pressed') === 'true'); return p < 0 ? '' : optValue(q.options[p]); };
  } else if (q.type === 'multi') {
    const wrap = el('div', { className: 'ob-opts multi' });
    const chosen = new Set(Array.isArray(val) ? val : []);
    for (const o of q.options) {
      const v = optValue(o);
      const b = el('button', { type: 'button', className: 'ob-opt' }, optLabel(o));
      b.setAttribute('aria-pressed', String(chosen.has(v)));
      b.addEventListener('click', () => { if (chosen.has(v)) chosen.delete(v); else chosen.add(v); b.setAttribute('aria-pressed', String(chosen.has(v))); msg.textContent = ''; });
      wrap.append(b);
    }
    body.append(wrap);
    read = () => q.options.map(optValue).filter((v) => chosen.has(v));
  } else if (q.type === 'group') {
    const ins = {};
    for (const f of q.fields) {
      const l = el('label', { className: 'ob-field' });
      const i = el('input', { className: 'ob-input', type: 'text', value: val?.[f.field] ?? '' });
      if (f.autocomplete) i.autocomplete = f.autocomplete;
      l.append(el('span', {}, f.label), i);
      ins[f.field] = i;
      body.append(l);
    }
    read = () => Object.fromEntries(Object.entries(ins).map(([k, i]) => [k, i.value]));
  } else {
    const i = inputFor(q, val);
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

  const nav = el('div', { className: 'ob-nav' });
  const back = el('button', { type: 'button', className: 'ob-btn ghost' }, 'Terug');
  back.addEventListener('click', () => { step -= 1; show(); });
  const fwd = el('button', { type: 'button', className: 'ob-btn primary' }, q.required ? 'Volgende' : 'Volgende');
  fwd.addEventListener('click', () => next(read()));
  if (q.type !== 'choice') nav.append(back, fwd); else nav.append(back);

  async function next(value) {
    const c = checkAnswer(q, value);
    if (!c.ok) { msg.textContent = c.error; return; }
    msg.textContent = '';
    fwd.disabled = true;
    const { ok, data } = await api('/api/onboarding', { id: q.id, value: c.value }, 'PUT').catch(() => ({ ok: false, data: {} }));
    fwd.disabled = false;
    if (!ok) { msg.textContent = data.error || 'Opslaan lukt nu niet. Controleer je internet en probeer het opnieuw.'; return; }
    answers[q.id] = c.value;
    step += 1;
    show();
  }

  const card = [...head, body, msg, nav];
  screen(card);
  // Enter = volgende (niet in het grote tekstvak).
  main.querySelector('.ob-card').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON' && q.type !== 'choice') { e.preventDefault(); fwd.click(); }
  });
}

async function finish() {
  screen([el('h1', { className: 'ob-q' }, 'Even geduld…'), el('p', { className: 'ob-hint' }, 'We zetten je antwoorden klaar.')]);
  const { ok, data } = await api('/api/onboarding', { action: 'finish' }).catch(() => ({ ok: false, data: {} }));
  if (!ok) {
    const i = QUESTIONS.findIndex((q) => q.id === data.missing);
    if (i >= 0) { step = i; show(); main.querySelector('.ob-msg').textContent = data.error; return; }
    const retry = el('button', { type: 'button', className: 'ob-btn primary' }, 'Opnieuw proberen');
    retry.addEventListener('click', finish);
    const nav = el('div', { className: 'ob-nav' }); nav.append(retry);
    screen([el('h1', { className: 'ob-q' }, 'Dat lukte niet'), el('p', { className: 'ob-hint' }, data.error || 'Controleer je internet en probeer het opnieuw.'), nav]);
    return;
  }
  const done = el('button', { type: 'button', className: 'ob-btn primary' }, preview ? 'Terug naar start' : 'Verder');
  done.addEventListener('click', () => location.replace(HOME));
  const nav = el('div', { className: 'ob-nav' }); nav.append(done);
  screen([
    el('div', { className: 'ob-check', 'aria-hidden': 'true' }, '✓'),
    el('h1', {}, `Dank je wel${firstName() ? `, ${firstName()}` : ''}!`),
    el('p', { className: 'ob-lead' }, preview ? 'Einde van het voorbeeld. Er is niets bewaard.' : 'We hebben alles ontvangen. Een van onze collega’s neemt snel contact met je op.'),
    nav,
  ], 'welcome');
}

function show() {
  window.scrollTo(0, 0);
  if (step < 0) welcome();
  else if (step >= QUESTIONS.length) finish();
  else question(QUESTIONS[step]);
}

const { ok, data } = await api('/api/onboarding').catch(() => ({ ok: false, data: {} }));
if (ok) { answers = data.answers || {}; preview = data.preview; if (data.done) location.replace(HOME); }
show();
