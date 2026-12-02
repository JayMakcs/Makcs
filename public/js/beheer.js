// Beheerpagina: gebruikers uitnodigen en de lijst met gebruikers.
import { api, logout } from './api.js';

const $ = (id) => document.getElementById(id);
const form = $('invite-form');
const submit = $('invite-submit');

const date = (iso) => new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });

function cell(text) {
  const td = document.createElement('td');
  td.textContent = text ?? '–';
  return td;
}

async function loadUsers() {
  const { ok, data } = await api('/api/users');
  if (!ok) return;
  const rows = data.users.map((u) => {
    const tr = document.createElement('tr');
    tr.append(cell(u.name), cell(u.username), cell(u.email), cell(u.role), cell(date(u.created_at)));
    return tr;
  });
  $('users').replaceChildren(...rows);
}

function message(id, text) {
  for (const el of ['invite-error', 'invite-ok', 'handoff']) $(el).hidden = true;
  if (!text) return;
  $(id).textContent = text;
  $(id).hidden = false;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('email').value.trim();
  if (!email || !$('email').checkValidity()) return message('invite-error', 'Vul een geldig mailadres in.');

  message();
  submit.disabled = true;
  submit.textContent = 'Versturen…';
  try {
    const { ok, data } = await api('/api/users', { email, name: $('name').value, role: $('role').value });
    if (ok) {
      form.reset();
      if (data.sent) message('invite-ok', `Uitnodiging verstuurd naar ${data.user.email}. Gebruikersnaam: ${data.user.username}.`);
      else showHandoff(data);
      loadUsers();
    } else {
      message('invite-error', data.error || 'Uitnodigen lukt nu niet.');
    }
  } catch {
    message('invite-error', 'Geen verbinding met de server. Probeer het opnieuw.');
  } finally {
    submit.disabled = false;
    submit.textContent = 'Uitnodigen';
  }
});

// Account is aangemaakt; de beheerder verstuurt de mail zelf vanuit zijn eigen mailprogramma.
let handoffText = '';
function showHandoff({ user, password, mail }) {
  message();
  handoffText = mail.text;
  $('handoff-title').textContent = `Account aangemaakt voor ${user.email}.`;
  $('handoff-user').textContent = user.username;
  $('handoff-pw').textContent = password;
  // Opent een nieuwe mail in Outlook op het web (Microsoft 365), met alles al ingevuld.
  const params = new URLSearchParams({ to: user.email, subject: mail.subject, body: mail.text });
  $('handoff-mail').href = `https://outlook.office.com/mail/deeplink/compose?${params.toString().replace(/\+/g, '%20')}`;
  $('handoff-copy').textContent = 'Mailtekst kopiëren';
  $('handoff').hidden = false;
}

$('handoff-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(handoffText);
    $('handoff-copy').textContent = 'Gekopieerd ✓';
  } catch {
    $('handoff-copy').textContent = 'Kopiëren lukt niet';
  }
});

$('logout').addEventListener('click', logout);

// Alleen beheerders mogen hier zijn; anderen gaan terug naar de inlogpagina.
const { data } = await api('/api/me').catch(() => ({ data: {} }));
if (data.user?.role !== 'beheerder') {
  location.replace('/');
} else {
  $('me-name').textContent = data.user.name;
  document.body.hidden = false;
  await loadUsers();
  $('email').focus();
}
