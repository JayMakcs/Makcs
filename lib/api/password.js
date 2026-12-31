// Eigen wachtwoord wijzigen: { current, next }.
// Na het wijzigen worden al je andere sessies (op andere apparaten) uitgelogd; deze sessie blijft actief.
import { getDb } from '../db.js';
import { currentUser, verifyPassword, hashPassword, publicUser } from '../auth.js';
import { json, isJsonRequest, clientIp, handler } from '../http.js';

const MIN_LENGTH = 10;
const MAX_FAILURES = 10;   // zelfde grens als bij inloggen
const WINDOW_MINUTES = 15;

// Geeft een foutmelding terug als het nieuwe wachtwoord niet goed genoeg is, anders null.
function checkNewPassword(next, user) {
  if (next.length < MIN_LENGTH) return `Je nieuwe wachtwoord moet minstens ${MIN_LENGTH} tekens lang zijn.`;
  if (next.length > 200) return 'Je nieuwe wachtwoord is te lang (maximaal 200 tekens).';
  const lower = next.toLowerCase();
  if (lower.includes(user.username.toLowerCase())) return 'Je nieuwe wachtwoord mag je gebruikersnaam niet bevatten.';
  if (new Set(next).size < 4) return 'Je nieuwe wachtwoord is te eenvoudig. Gebruik meer verschillende tekens.';
  return null;
}

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const db = await getDb();
  const user = await currentUser(db, request);
  if (!user) return json({ error: 'Je bent niet ingelogd.' }, 401);

  const body = await request.json().catch(() => ({}));
  const current = String(body.current || '');
  const next = String(body.next || '');
  if (!current || !next) return json({ error: 'Vul je huidige en je nieuwe wachtwoord in.' }, 400);

  // Niet eindeloos kunnen raden naar het huidige wachtwoord.
  const ip = clientIp(request);
  const [{ count }] = await db`
    SELECT count(*)::int AS count FROM login_attempts
    WHERE ip = ${ip} AND at > now() - make_interval(mins => ${WINDOW_MINUTES})`;
  if (count >= MAX_FAILURES) {
    return json({ error: `Te veel mislukte pogingen. Probeer het over ${WINDOW_MINUTES} minuten opnieuw.` }, 429);
  }

  const [row] = await db`SELECT password_hash FROM users WHERE id = ${user.id}`;
  if (!(await verifyPassword(current, row.password_hash))) {
    await db`INSERT INTO login_attempts (ip) VALUES (${ip})`;
    return json({ error: 'Je huidige wachtwoord klopt niet.' }, 400);
  }
  if (next === current) return json({ error: 'Je nieuwe wachtwoord moet anders zijn dan je huidige.' }, 400);
  const problem = checkNewPassword(next, user);
  if (problem) return json({ error: problem }, 400);

  const hash = await hashPassword(next);
  await db.begin(async (tx) => {
    await tx`UPDATE users SET password_hash = ${hash}, must_change = false, password_changed_at = now() WHERE id = ${user.id}`;
    await tx`DELETE FROM sessions WHERE user_id = ${user.id} AND token_hash <> ${user.token_hash}`;
  });
  return json({ ok: true, user: publicUser({ ...user, must_change: false, pw_expired: false }) });
});
