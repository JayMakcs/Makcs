// Pagina "Wachtwoord wijzigen". Voor iedereen die is ingelogd.
import { api } from './api.js';
import { setupPage } from './layout.js';
import { homeFor } from './roles.js';

const $ = (id) => document.getElementById(id);
const form = $('pw-form');
const submit = $('submit');
let me = null;


function message(id, text) {
  for (const x of ['error', 'ok']) $(x).hidden = true;
  if (!text) return;
  $(id).textContent = text;
  $(id).hidden = false;
}

// Regels live afvinken terwijl je typt.
function checkRules() {
  const current = $('current').value;
  const next = $('next').value;
  const repeat = $('repeat').value;
  const rules = {
    length: next.length >= 10,
    user: next.length > 0 && !next.toLowerCase().includes(me.username.toLowerCase()),
    same: next.length > 0 && next !== current,
    match: next.length > 0 && next === repeat,
  };
  for (const [rule, ok] of Object.entries(rules)) {
    document.querySelector(`[data-rule="${rule}"]`).classList.toggle('done', ok);
  }
  return Object.values(rules).every(Boolean);
}

for (const id of ['current', 'next', 'repeat']) {
  $(id).addEventListener('input', () => {
    $('error').hidden = true; // oude foutmelding weg zodra je verder typt
    checkRules();
  });
}

for (const btn of document.querySelectorAll('.toggle')) {
  btn.addEventListener('click', () => {
    const input = $(btn.dataset.for);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Verberg' : 'Toon';
    btn.setAttribute('aria-label', show ? 'Wachtwoord verbergen' : 'Wachtwoord tonen');
  });
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  message();
  if (!$('current').value) return message('error', 'Vul je huidige wachtwoord in.');
  if (!checkRules()) return message('error', 'Je nieuwe wachtwoord voldoet nog niet aan alle regels hieronder.');

  submit.disabled = true;
  submit.textContent = 'Bezig…';
  try {
    const { ok, data } = await api('/api/password', { current: $('current').value, next: $('next').value });
    if (ok) {
      form.reset();
      checkRules();
      $('must-change').hidden = true;
      $('pw-expired').hidden = true;
      message('ok', 'Je wachtwoord is gewijzigd. Je wordt doorgestuurd…');
      setTimeout(() => location.replace(homeFor(me.role)), 1500);
    } else {
      message('error', data.error || 'Wijzigen lukt nu niet. Probeer het later opnieuw.');
    }
  } catch {
    message('error', 'Geen verbinding met de server. Probeer het opnieuw.');
  } finally {
    submit.disabled = false;
    submit.textContent = 'Wachtwoord opslaan';
  }
});

// Voor iedereen die is ingelogd. Moet je eerst een eigen wachtwoord kiezen, dan is het menu leeg.
me = await setupPage();
$('must-change').hidden = !me.mustChange || me.pwExpired;
$('pw-expired').hidden = !me.pwExpired;
$('current').focus();
