// Verbinding met de Postgres-database (Neon op Vercel, of lokaal).
// Bij de eerste aanvraag maakt de app zelf de tabellen en de twee beheerders aan,
// dus je hoeft nooit handmatig iets in de database te zetten.
import postgres from 'postgres';

let sql;
let ready;

// De eerste twee beheerders. Hier staat alleen de hash van het wachtwoord, niet het wachtwoord zelf.
const ADMINS = [
  {
    username: 'beheerder1',
    name: 'Beheerder 1',
    hash: 'pbkdf2_sha256$100000$0a21f63bb57a8515c68a256771cc2e19$e450f7cb082e05075cff8f749fb99b2ee12962cff1ddfe0f6ff2ded9446a2200',
  },
  {
    username: 'beheerder2',
    name: 'Beheerder 2',
    hash: 'pbkdf2_sha256$100000$f55da77483eba43ac49d0377a451cc81$5b692519a4d644350101d2b1907a3d58596df36acf82af67b423ef4c18d35964',
  },
];

async function setup(db) {
  await db`
    CREATE TABLE IF NOT EXISTS users (
      id            SERIAL PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE,
      email         TEXT UNIQUE,
      name          TEXT NOT NULL,
      role          TEXT NOT NULL CHECK (role IN ('beheerder', 'gebruiker')),
      password_hash TEXT NOT NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`
    CREATE TABLE IF NOT EXISTS login_attempts (
      ip TEXT NOT NULL,
      at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`CREATE INDEX IF NOT EXISTS login_attempts_ip_at ON login_attempts (ip, at)`;
  // true = de gebruiker moet eerst een eigen wachtwoord kiezen (na een uitnodiging).
  await db`ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change BOOLEAN NOT NULL DEFAULT false`;
  for (const a of ADMINS) {
    await db`
      INSERT INTO users (username, name, role, password_hash)
      VALUES (${a.username}, ${a.name}, 'beheerder', ${a.hash})
      ON CONFLICT (username) DO NOTHING`;
  }
}

export async function getDb() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL ontbreekt');
  if (!sql) {
    // prepare: false omdat Neon een verbindingspool (PgBouncer) gebruikt.
    sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
  }
  if (!ready) ready = setup(sql).catch((err) => { ready = null; throw err; });
  await ready;
  return sql;
}
