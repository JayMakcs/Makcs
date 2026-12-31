// Wachtwoorden en sessies.
import { pbkdf2, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2Async = promisify(pbkdf2);
const ITERATIONS = 100_000;
const COOKIE = 'sessie';
const SHORT_SESSION_MS = 12 * 60 * 60 * 1000;      // 12 uur zonder "ingelogd blijven"
const LONG_SESSION_MS = 30 * 24 * 60 * 60 * 1000;  // 30 dagen met "ingelogd blijven"

// Vorm van een opgeslagen wachtwoord: pbkdf2_sha256$<rondes>$<salt>$<hash>
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await pbkdf2Async(password, Buffer.from(salt, 'hex'), ITERATIONS, 32, 'sha256');
  return `pbkdf2_sha256$${ITERATIONS}$${salt}$${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [algo, rounds, salt, expected] = String(stored).split('$');
  if (algo !== 'pbkdf2_sha256') return false;
  const hash = await pbkdf2Async(password, Buffer.from(salt, 'hex'), Number(rounds), 32, 'sha256');
  const want = Buffer.from(expected, 'hex');
  return want.length === hash.length && timingSafeEqual(want, hash);
}

// Een hash die bij geen enkel wachtwoord hoort. Een onbekende gebruikersnaam wordt hiermee
// even lang doorgerekend als een fout wachtwoord, zodat je niet kunt raden welke namen bestaan.
export const DUMMY_HASH = `pbkdf2_sha256$${ITERATIONS}$${'0'.repeat(32)}$${'0'.repeat(64)}`;

const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function cookieHeader(request, value, maxAgeSeconds) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  const age = maxAgeSeconds === null ? '' : `; Max-Age=${maxAgeSeconds}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict${secure}${age}`;
}

// Maakt een sessie aan en geeft de Set-Cookie-header terug.
export async function createSession(db, request, userId, remember) {
  const token = randomBytes(32).toString('base64url');
  const ms = remember ? LONG_SESSION_MS : SHORT_SESSION_MS;
  await db`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${tokenHash(token)}, ${userId}, ${new Date(Date.now() + ms)})`;
  // Zonder "ingelogd blijven" verdwijnt de cookie als de browser sluit.
  return cookieHeader(request, token, remember ? Math.floor(ms / 1000) : null);
}

// Elke 90 dagen een nieuw wachtwoord: een verlopen wachtwoord telt als "moet eerst een eigen wachtwoord kiezen",
// zodat de app (guard.js en de pagina's) je overal naar Wachtwoord wijzigen stuurt tot je een nieuw wachtwoord hebt.
export const PASSWORD_DAYS = 90;
export const PW_FIELDS = (db) => db`
  (u.must_change OR u.password_changed_at < now() - make_interval(days => ${PASSWORD_DAYS})) AS must_change,
  (u.password_changed_at < now() - make_interval(days => ${PASSWORD_DAYS})) AS pw_expired`;

export async function currentUser(db, request) {
  const token = readCookie(request, COOKIE);
  if (!token) return null;
  const [user] = await db`
    SELECT u.id, u.username, u.name, u.role, u.email, ${PW_FIELDS(db)}, s.token_hash
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash(token)} AND s.expires_at > now()`;
  return user || null;
}

// Gebruikersgegevens die de browser mag zien.
export const publicUser = (u) => ({ username: u.username, name: u.name, role: u.role, mustChange: Boolean(u.must_change), pwExpired: Boolean(u.pw_expired) });

export async function endSession(db, request) {
  const token = readCookie(request, COOKIE);
  if (token) await db`DELETE FROM sessions WHERE token_hash = ${tokenHash(token)}`;
  return cookieHeader(request, '', 0);
}
