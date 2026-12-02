import { login, logout, currentUser } from './auth.js';

const $ = (id) => document.getElementById(id);
const form = $('login-form');
const error = $('error');
const submit = $('submit');

function showWelcome(user) {
  $('welcome-name').textContent = user.name;
  $('welcome-user').textContent = user.username;
  $('welcome-role').textContent = user.role;
  $('login-view').hidden = true;
  $('welcome-view').hidden = false;
}

function showError(msg) {
  error.textContent = msg;
  error.hidden = false;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  error.hidden = true;
  const username = $('username').value;
  const password = $('password').value;
  if (!username.trim() || !password) return showError('Vul je gebruikersnaam en wachtwoord in.');

  submit.disabled = true;
  submit.textContent = 'Bezig…';
  try {
    const user = await login(username, password, $('remember').checked);
    if (user) {
      form.reset();
      showWelcome(currentUser());
    } else {
      showError('Gebruikersnaam of wachtwoord klopt niet.');
      $('password').select();
    }
  } catch {
    showError('Inloggen lukt niet in deze browser. Open de pagina via http://localhost of https.');
  } finally {
    submit.disabled = false;
    submit.textContent = 'Inloggen';
  }
});

$('toggle-pw').addEventListener('click', () => {
  const pw = $('password');
  const show = pw.type === 'password';
  pw.type = show ? 'text' : 'password';
  $('toggle-pw').textContent = show ? 'Verberg' : 'Toon';
  $('toggle-pw').setAttribute('aria-label', show ? 'Wachtwoord verbergen' : 'Wachtwoord tonen');
});

$('logout').addEventListener('click', logout);

const existing = currentUser();
if (existing) showWelcome(existing);
