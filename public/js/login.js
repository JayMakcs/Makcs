// Inlogpagina. Na het inloggen ga je naar de startpagina (of eerst naar "wachtwoord wijzigen"
// als je nog een eigen wachtwoord moet kiezen).
import { api } from './api.js';
import { homeFor } from './roles.js';
import { queueIntro } from './intro.js';
import { installButton } from './pwa.js';

const $ = (id) => document.getElementById(id);
const form = $('login-form');
const error = $('error');
const submit = $('submit');
$('login-install')?.append(installButton('install-btn', 'Installeer Makcs als app'));

function showLogin() {
  $('login-view').hidden = false;
  $('username').focus();
}

function enter(user) {
  location.replace(user.mustChange ? '/wachtwoord.html' : homeFor(user.role));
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
    const { ok, data } = await api('/api/login', { username, password, remember: $('remember').checked });
    if (ok) {
      form.reset();
      queueIntro(); // na het inloggen speelt de startpagina eenmalig de logo-intro
      enter(data.user);
    } else {
      showError(data.error || 'Inloggen lukt nu niet. Probeer het later opnieuw.');
      $('password').select();
    }
  } catch {
    showError('Geen verbinding met de server. Controleer je internet en probeer het opnieuw.');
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

// Ben je al ingelogd? Dan meteen door.
api('/api/me')
  .then(({ ok, data }) => (ok && data.user ? enter(data.user) : showLogin()))
  .catch(showLogin);
