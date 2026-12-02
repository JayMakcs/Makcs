// Beheerpagina: gebruikers uitnodigen en de lijst met gebruikers.
import { api } from './api.js';
import { setupPage } from './layout.js';
import { ROLES, DEFAULT_ROLE, roleLabel } from './roles.js';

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
    tr.append(cell(u.name), cell(u.username), cell(u.email), cell(roleLabel(u.role)), cell(date(u.created_at)), actionsCell(u));
    return tr;
  });
  $('users').replaceChildren(...rows);
}

function el(tag, props = {}, text) {
  const node = Object.assign(document.createElement(tag), props);
  if (text !== undefined) node.textContent = text;
  return node;
}

function listMessage(id, text) {
  for (const x of ['users-error', 'users-ok']) $(x).hidden = true;
  if (!text) return;
  $(id).textContent = text;
  $(id).hidden = false;
}

// Verwijderen in twee stappen: eerst "Verwijderen", dan "Ja, verwijderen" of "Annuleren".
// Beheerders krijgen geen knop: die kunnen niet worden verwijderd.
function actionsCell(u) {
  const td = el('td', { className: 'row-actions' });
  if (u.role === 'beheerder') {
    td.append(el('span', { className: 'muted', title: 'Beheerders kunnen niet worden verwijderd' }, 'beschermd'));
    return td;
  }
  const start = el('button', { type: 'button', className: 'danger-link' }, 'Verwijderen');
  start.addEventListener('click', () => {
    listMessage();
    const confirm = el('span', { className: 'confirm' });
    const question = el('span', {}, 'Zeker weten?');
    const yes = el('button', { type: 'button', className: 'danger' }, 'Ja, verwijderen');
    const no = el('button', { type: 'button', className: 'secondary small' }, 'Annuleren');
    no.addEventListener('click', () => td.replaceChildren(start));
    yes.addEventListener('click', async () => {
      yes.disabled = no.disabled = true;
      yes.textContent = 'Bezig…';
      const { ok, data } = await api('/api/users', { username: u.username, confirm: true }, 'DELETE')
        .catch(() => ({ ok: false, data: { error: 'Geen verbinding met de server. Probeer het opnieuw.' } }));
      if (ok) {
        listMessage('users-ok', `${data.deleted.name} (${data.deleted.username}) is verwijderd.`);
        loadUsers();
      } else {
        listMessage('users-error', data.error || 'Verwijderen lukt nu niet.');
        td.replaceChildren(start);
      }
    });
    confirm.append(question, yes, no);
    td.replaceChildren(confirm);
    no.focus();
  });
  td.append(start);
  return td;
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

// Keuzelijst met rollen (uit roles.js); standaard de rol met de minste rechten.
$('role').replaceChildren(...Object.entries(ROLES).map(([value, r]) =>
  Object.assign(document.createElement('option'), { value, textContent: r.label, selected: value === DEFAULT_ROLE })));
form.addEventListener('reset', () => setTimeout(() => { $('role').value = DEFAULT_ROLE; }));

// Alleen beheerders mogen hier zijn (geregeld in roles.js).
await setupPage();
await loadUsers();
$('email').focus();
