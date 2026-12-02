// Inloggen zonder server: de wachtwoorden staan hier niet zelf in, alleen een
// PBKDF2-hash (SHA-256, 100.000 rondes, eigen salt per gebruiker).
// Let op: dit is een simpele toegangsdrempel, geen echte beveiliging. Wie de
// broncode leest kan de controle omzeilen. Voor echte beveiliging is een server nodig.

const ITERATIONS = 100_000;
const SESSION_KEY = 'app-sessie';

export const USERS = [
  { username: 'beheerder1', name: 'Beheerder 1', role: 'beheerder',
    salt: '0a21f63bb57a8515c68a256771cc2e19',
    hash: 'e450f7cb082e05075cff8f749fb99b2ee12962cff1ddfe0f6ff2ded9446a2200' },
  { username: 'beheerder2', name: 'Beheerder 2', role: 'beheerder',
    salt: 'f55da77483eba43ac49d0377a451cc81',
    hash: '5b692519a4d644350101d2b1907a3d58596df36acf82af67b423ef4c18d35964' },
];

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (str) => new Uint8Array(str.match(/../g).map((h) => parseInt(h, 16)));

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: ITERATIONS }, key, 256);
  return hex(bits);
}

// Geeft de gebruiker terug bij een juiste combinatie, anders null.
export async function login(username, password, remember = false) {
  const user = USERS.find((u) => u.username === username.trim().toLowerCase());
  // Ook bij een onbekende naam rekenen, zodat je aan de wachttijd niet ziet of de naam bestaat.
  const hash = await hashPassword(password, user ? user.salt : USERS[0].salt);
  if (!user || hash !== user.hash) return null;
  const session = JSON.stringify({ username: user.username, name: user.name, role: user.role, since: Date.now() });
  (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, session);
  return user;
}

export function currentUser() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function logout() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch { /* opslag geblokkeerd: niets te wissen */ }
  location.replace("index.html");
}
