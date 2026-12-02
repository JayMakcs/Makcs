import { getDb } from '../lib/db.js';
import { verifyPassword, createSession, DUMMY_HASH } from '../lib/auth.js';
import { json, isJsonRequest, clientIp, handler } from '../lib/http.js';

const MAX_FAILURES = 10;   // mislukte pogingen per IP-adres...
const WINDOW_MINUTES = 15; // ...binnen dit aantal minuten

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const body = await request.json().catch(() => ({}));
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  const remember = body.remember === true;
  if (!username || !password) return json({ error: 'Vul je gebruikersnaam en wachtwoord in.' }, 400);

  const db = await getDb();
  const ip = clientIp(request);

  const [{ count }] = await db`
    SELECT count(*)::int AS count FROM login_attempts
    WHERE ip = ${ip} AND at > now() - make_interval(mins => ${WINDOW_MINUTES})`;
  if (count >= MAX_FAILURES) {
    return json({ error: `Te veel mislukte pogingen. Probeer het over ${WINDOW_MINUTES} minuten opnieuw.` }, 429);
  }

  const [user] = await db`SELECT id, username, name, role, password_hash FROM users WHERE username = ${username}`;
  const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    await db`INSERT INTO login_attempts (ip) VALUES (${ip})`;
    await db`DELETE FROM login_attempts WHERE at < now() - interval '1 day'`;
    return json({ error: 'Gebruikersnaam of wachtwoord klopt niet.' }, 401);
  }

  await db`DELETE FROM login_attempts WHERE ip = ${ip}`;
  await db`DELETE FROM sessions WHERE expires_at < now()`;
  const cookie = await createSession(db, request, user.id, remember);
  return json({ user: { username: user.username, name: user.name, role: user.role } }, 200, { 'set-cookie': cookie });
});
