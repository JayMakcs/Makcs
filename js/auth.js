// Inloggen zonder server: de wachtwoorden staan hier niet zelf in, alleen een
// PBKDF2-hash (SHA-256, 100.000 rondes, eigen salt per gebruiker).
// Let op: dit is een simpele toegangsdrempel, geen echte beveiliging. Wie de
// broncode leest kan de controle omzeilen. Voor echte beveiliging is een server nodig.

const ITERATIONS = 100_000;
const SESSION_KEY = 'app-sessie';

export const USERS = [
  { username: 'admin', name: 'Beheerder', role: 'beheerder',
    salt: '6f4ae9cbe55a389c6e9dda933efe9cd3',
    hash: '016d51160d722cc1ca1cbc004a2134ee05656df3fd84b786f4bece7ac635fd57' },
  { username: 'lisa', name: 'Lisa de Vries', role: 'gebruiker',
    salt: '804e01a3c357051c6bb565e44a15a6b3',
    hash: 'f097be35d12ad10082acf25defce753a23f8b08abbf575670458cb9c23a1adf0' },
  { username: 'mark', name: 'Mark Jansen', role: 'gebruiker',
    salt: '6c2abd3f27abd1cc82dde6b9ab6e3084',
    hash: '0eac5183f867d1ff85cc27253976126e273c5ae27aa3d51f0b2b824ed5b97140' },
  { username: 'sophie', name: 'Sophie Bakker', role: 'gebruiker',
    salt: 'd5eadad345c56736c4ab8c61b7d598af',
    hash: '5b982392feb82b4f1c9c14fadadf30f3c4767f4437616ba6cf0ef6ba5ed391f6' },
  { username: 'bram', name: 'Bram Visser', role: 'gebruiker',
    salt: 'b5583cd245a4d0105e1a3e823b9830c8',
    hash: '7825f382747f461971883ef57a3d6e79a02e5e170f092cb7425a090496bf0182' },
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
