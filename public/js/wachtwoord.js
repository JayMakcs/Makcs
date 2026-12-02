// Pagina "Wachtwoord wijzigen". Voor iedereen die is ingelogd.
import { api, logout } from './api.js';

const $ = (id) => document.getElementById(id);
const form = $('pw-form');
const submit = $('submit');
let me = null;

// Waar je naartoe gaat na het opslaan of met "Terug".
const home = (user) => (user.role === 'beheerder' ? '/beheer.html' : '/');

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
      message('ok', 'Je wachtwoord is gewijzigd. Je wordt doorgestuurd…');
      setTimeout(() => location.replace(home(data.user)), 1500);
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

$('logout').addEventListener('click', logout);

// Alleen voor ingelogde gebruikers.
const { data } = await api('/api/me').catch(() => ({ data: {} }));
if (!data.user) {
  location.replace('/');
} else {
  me = data.user;
  $('me-name').textContent = me.name;
  $('back').href = home(me);
  // Moet je eerst een eigen wachtwoord kiezen, dan kun je nog nergens anders heen.
  $('must-change').hidden = !me.mustChange;
  $('back').hidden = me.mustChange;
  document.body.hidden = false;
  $('current').focus();
}
