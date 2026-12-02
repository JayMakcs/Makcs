// Inlogpagina: praat met de server via /api/login, /api/me en /api/logout.
const $ = (id) => document.getElementById(id);
const form = $('login-form');
const error = $('error');
const submit = $('submit');

async function api(path, body) {
  const res = await fetch(path, body === undefined
    ? { credentials: 'same-origin' }
    : { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

function showLogin() {
  $('welcome-view').hidden = true;
  $('login-view').hidden = false;
  $('username').focus();
}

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
    const { ok, data } = await api('/api/login', { username, password, remember: $('remember').checked });
    if (ok) {
      form.reset();
      showWelcome(data.user);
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

$('logout').addEventListener('click', async () => {
  await api('/api/logout', {}).catch(() => {});
  showLogin();
});

// Ben je al ingelogd? Dan meteen het welkomstscherm.
api('/api/me')
  .then(({ ok, data }) => (ok && data.user ? showWelcome(data.user) : showLogin()))
  .catch(showLogin);
