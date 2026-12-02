// Gebruikers beheren (alleen voor beheerders).
//   GET  /api/users  → lijst van alle gebruikers
//   POST /api/users  → nieuwe gebruiker uitnodigen: { email, name?, role? }
//                      De app bedenkt een gebruikersnaam en wachtwoord en mailt die naar het mailadres.
//   DELETE /api/users → gebruiker verwijderen: { username, confirm: true }
//                      Beheerders kunnen niet worden verwijderd (ook niet door elkaar).
import { randomInt } from 'node:crypto';
import { getDb } from '../lib/db.js';
import { currentUser, hashPassword } from '../lib/auth.js';
import { sendMail, mailConfigured, missingMailSettings, MailError } from '../lib/mail.js';
import { json, isJsonRequest, handler } from '../lib/http.js';

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const ROLES = ['gebruiker', 'beheerder'];

async function requireAdmin(request) {
  const db = await getDb();
  const user = await currentUser(db, request);
  if (!user) return { error: json({ error: 'Je bent niet ingelogd.' }, 401) };
  if (user.role !== 'beheerder') return { error: json({ error: 'Alleen beheerders mogen dit.' }, 403) };
  if (user.must_change) return { error: json({ error: 'Kies eerst een eigen wachtwoord.' }, 403) };
  return { db, user };
}

export const GET = handler(async (request) => {
  const { db, error } = await requireAdmin(request);
  if (error) return error;
  const users = await db`
    SELECT username, name, email, role, created_at FROM users ORDER BY created_at, id`;
  return json({ users, mailReady: mailConfigured(), mailMissing: missingMailSettings() });
});

// Wachtwoord zoals "Kp7m-Xq2r-Bn4t": goed te lezen, zonder tekens die op elkaar lijken (0/O, 1/l/I).
function generatePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const block = () => Array.from({ length: 4 }, () => chars[randomInt(chars.length)]).join('');
  return `${block()}-${block()}-${block()}`;
}

// Gebruikersnaam uit het mailadres: "jan.de.vries@bedrijf.nl" → "jan.de.vries" (of "jan.de.vries2" als die al bestaat).
async function uniqueUsername(db, email) {
  const base = email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30) || 'gebruiker';
  const taken = new Set((await db`
    SELECT username FROM users WHERE username = ${base} OR username ~ ${`^${base.replace(/[.\-]/g, '\\$&')}[0-9]+$`}`)
    .map((r) => r.username));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function inviteMail({ name, username, password, url, invitedBy }) {
  const text = `Hoi ${name},

${invitedBy} heeft een account voor je aangemaakt.

Gebruikersnaam: ${username}
Wachtwoord: ${password}

Inloggen kan op: ${url}

Bewaar deze gegevens goed en deel ze met niemand.`;
  const html = `<p>Hoi ${escapeHtml(name)},</p>
<p>${escapeHtml(invitedBy)} heeft een account voor je aangemaakt.</p>
<table style="border-collapse:collapse;margin:16px 0">
  <tr><td style="padding:4px 16px 4px 0;color:#6b7180">Gebruikersnaam</td><td style="padding:4px 0"><b>${escapeHtml(username)}</b></td></tr>
  <tr><td style="padding:4px 16px 4px 0;color:#6b7180">Wachtwoord</td><td style="padding:4px 0;font-family:monospace;font-size:15px"><b>${escapeHtml(password)}</b></td></tr>
</table>
<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 16px;background:#2f6fed;color:#fff;border-radius:8px;text-decoration:none;font-weight:600">Inloggen</a></p>
<p style="color:#6b7180;font-size:13px">Bewaar deze gegevens goed en deel ze met niemand.</p>`;
  return { subject: 'Je inloggegevens', text, html };
}

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user: admin, error } = await requireAdmin(request);
  if (error) return error;

  const body = await request.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const role = ROLES.includes(body.role) ? body.role : 'gebruiker';
  const name = String(body.name || '').trim().slice(0, 80) || email.split('@')[0];

  if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: 'Vul een geldig mailadres in.' }, 400);

  const [existing] = await db`SELECT 1 FROM users WHERE email = ${email}`;
  if (existing) return json({ error: 'Er bestaat al een gebruiker met dit mailadres.' }, 409);

  const password = generatePassword();
  const url = new URL('/', request.url).href;
  // Is Outlook (Graph) ingesteld, dan verstuurt de server de mail zelf. Zo niet, dan krijgt de beheerder
  // de kant-en-klare mail terug en opent die in zijn eigen mailprogramma (geen instellingen nodig).
  const autoMail = mailConfigured();
  let created;
  let mail;
  try {
    // Alles in één transactie: lukt de mail niet, dan wordt de gebruiker ook niet aangemaakt.
    created = await db.begin(async (tx) => {
      const username = await uniqueUsername(tx, email);
      const [row] = await tx`
        INSERT INTO users (username, email, name, role, password_hash, must_change)
        VALUES (${username}, ${email}, ${name}, ${role}, ${await hashPassword(password)}, true)
        RETURNING username, name, email, role, created_at`;
      mail = inviteMail({ name, username, password, url, invitedBy: admin.name });
      if (autoMail) await sendMail({ to: email, toName: name, ...mail });
      return row;
    });
  } catch (err) {
    if (err instanceof MailError) return json({ error: err.message }, 502);
    if (err.code === '23505') return json({ error: 'Er bestaat al een gebruiker met dit mailadres.' }, 409);
    throw err;
  }
  if (autoMail) return json({ user: created, sent: true }, 201);
  return json({ user: created, sent: false, password, mail: { subject: mail.subject, text: mail.text } }, 201);
});

export const DELETE = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireAdmin(request);
  if (error) return error;

  const body = await request.json().catch(() => ({}));
  const username = String(body.username || '').trim().toLowerCase();
  if (!username) return json({ error: 'Geen gebruiker gekozen.' }, 400);
  // Tweede stap verplicht: de pagina stuurt dit pas mee na "Ja, verwijderen".
  if (body.confirm !== true) return json({ error: 'Bevestig eerst dat je deze gebruiker wilt verwijderen.' }, 400);

  // Beheerders worden nooit verwijderd; de controle zit in de query zelf.
  const deleted = await db`
    DELETE FROM users WHERE username = ${username} AND role <> 'beheerder'
    RETURNING username, name`;
  if (deleted.length) return json({ deleted: deleted[0] });

  const [exists] = await db`SELECT role FROM users WHERE username = ${username}`;
  if (exists) return json({ error: 'Beheerders kunnen niet worden verwijderd.' }, 403);
  return json({ error: 'Deze gebruiker bestaat niet (meer).' }, 404);
});
