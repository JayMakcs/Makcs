// Verbinding met de Postgres-database (Neon op Vercel, of lokaal).
// Bij de eerste aanvraag maakt de app zelf de tabellen en de twee beheerders aan,
// dus je hoeft nooit handmatig iets in de database te zetten.
import postgres from 'postgres';
import { ROLE_NAMES } from '../public/js/roles.js';
import { labelCode } from '../public/js/ean13.js';
import { migrate as encryptExisting } from './crypt.js';

let sql;
let ready;

// De eerste twee beheerders. Hier staat alleen de hash van het wachtwoord, niet het wachtwoord zelf.
const ADMINS = [
  {
    username: 'jayjay',
    name: 'JayJay',
    oldUsername: 'beheerder1',
    oldName: 'Beheerder 1',
    hash: 'pbkdf2_sha256$100000$0a21f63bb57a8515c68a256771cc2e19$e450f7cb082e05075cff8f749fb99b2ee12962cff1ddfe0f6ff2ded9446a2200',
  },
  {
    username: 'casper',
    name: 'Casper',
    oldUsername: 'beheerder2',
    oldName: 'Beheerder 2',
    hash: 'pbkdf2_sha256$100000$f55da77483eba43ac49d0377a451cc81$5b692519a4d644350101d2b1907a3d58596df36acf82af67b423ef4c18d35964',
  },
];

// Contactpersonen met "administratie" als voor- of achternaam horen er niet in: weghalen bij elke klant.
// Was zo iemand het primaire contact, dan wordt de eerstvolgende contactpersoon van die klant primair.
async function removeAdministratieContacts(db) {
  const isAdmin = (c) => /administratie/i.test(`${(c && c.first) || ''} ${(c && c.last) || ''}`);
  const rows = await db`
    SELECT id, data->'contacts' AS contacts FROM clients
    WHERE EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(data->'contacts') = 'array' THEN data->'contacts' ELSE '[]'::jsonb END) c
      WHERE concat_ws(' ', c->>'first', c->>'last') ILIKE '%administratie%')`;
  for (const r of rows) {
    const gone = r.contacts.filter(isAdmin);
    const rest = r.contacts.filter((c) => !isAdmin(c)).map((c) => ({ ...c }));
    if (gone.some((c) => c.primary) && rest.length && !rest.some((c) => c.primary)) rest[0].primary = true;
    await db`UPDATE clients SET data = data || ${db.json({ contacts: rest })}, updated_at = now() WHERE id = ${r.id}`;
  }
}

async function setup(db) {
  await db`
    CREATE TABLE IF NOT EXISTS users (
      id            SERIAL PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE,
      email         TEXT UNIQUE,
      name          TEXT NOT NULL,
      role          TEXT NOT NULL,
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
  // Wanneer het wachtwoord het laatst is gekozen; na 90 dagen moet iedereen een nieuw wachtwoord kiezen (lib/auth.js).
  // Bestaande gebruikers beginnen te tellen op het moment dat deze kolom erbij kwam.
  await db`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now()`;
  // Toegestane rollen (uit public/js/roles.js). De oude rol "gebruiker" heet nu "medewerker".
  // Volgorde is belangrijk: eerst de oude regel weg, dan omzetten, dan de nieuwe regel erin (alles of niets).
  const allowed = ROLE_NAMES.map((r) => `'${r.replace(/'/g, "''")}'`).join(', ');
  await db.begin(async (tx) => {
    await tx`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`;
    await tx`UPDATE users SET role = 'medewerker' WHERE role = 'gebruiker'`;
    await tx.unsafe(`ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN (${allowed}))`);
  });
  // Werving: kandidaten en klanten; Verkoop: aanvragen; Kanalen: klaargezette social-mediaberichten. Elk record staat als één JSON-object in "data" (zelfde vorm als in de Recruitment Hub).
  for (const table of ['candidates', 'clients', 'requests', 'social_posts']) {
    await db`
      CREATE TABLE IF NOT EXISTS ${db(table)} (
        id         TEXT PRIMARY KEY,
        data       JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
  }
  // Geüploade bestanden (foto's en pdf's van documenten), gekoppeld aan een kandidaat.
  await db`
    CREATE TABLE IF NOT EXISTS files (
      id         TEXT PRIMARY KEY,
      owner_type TEXT NOT NULL,
      owner_id   TEXT NOT NULL,
      name       TEXT NOT NULL,
      mime       TEXT NOT NULL,
      size       INTEGER NOT NULL,
      bytes      BYTEA NOT NULL,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`CREATE INDEX IF NOT EXISTS files_owner ON files (owner_type, owner_id)`;
  await removeAdministratieContacts(db);
  // Notities op de startpagina: beheerders zetten ze klaar, iedereen ziet ze.
  await db`
    CREATE TABLE IF NOT EXISTS notes (
      id         SERIAL PRIMARY KEY,
      text       TEXT NOT NULL,
      author     TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  // Agenda (eenvoudig): afspraken per dag; "important" bepaalt wat in de mini-agenda bovenaan staat.
  await db`
    CREATE TABLE IF NOT EXISTS agenda (
      id         SERIAL PRIMARY KEY,
      day        DATE NOT NULL,
      start_time TEXT,
      title      TEXT NOT NULL,
      important  BOOLEAN NOT NULL DEFAULT false,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`CREATE INDEX IF NOT EXISTS agenda_day ON agenda (day)`;
  // Taken op de startpagina van een module (nu Iron Tools): collega's geven elkaar (of zichzelf) taken.
  await db`
    CREATE TABLE IF NOT EXISTS tasks (
      id            SERIAL PRIMARY KEY,
      title         TEXT NOT NULL,
      assignee      TEXT NOT NULL,
      assignee_name TEXT,
      created_by    TEXT NOT NULL,
      creator_name  TEXT,
      due           DATE,
      done_at       TIMESTAMPTZ,
      done_by       TEXT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS module TEXT NOT NULL DEFAULT 'irontools'`;
  await db`CREATE INDEX IF NOT EXISTS tasks_assignee ON tasks (assignee)`;
  await db`CREATE INDEX IF NOT EXISTS tasks_created_by ON tasks (created_by)`;
  // Voorraad per module en locatie (nu Iron Tools, lokaal). Code = streepjescode/QR-inhoud; elke wijziging komt in stock_moves.
  await db`
    CREATE TABLE IF NOT EXISTS stock_items (
      id          SERIAL PRIMARY KEY,
      module      TEXT NOT NULL DEFAULT 'irontools',
      location    TEXT NOT NULL DEFAULT 'lokaal',
      code        TEXT NOT NULL,
      name        TEXT NOT NULL,
      qty         INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0),
      updated_by  TEXT,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`CREATE UNIQUE INDEX IF NOT EXISTS stock_items_code ON stock_items (module, location, code)`;
  await db`
    CREATE TABLE IF NOT EXISTS stock_moves (
      id         SERIAL PRIMARY KEY,
      item_id    INTEGER NOT NULL REFERENCES stock_items (id) ON DELETE CASCADE,
      delta      INTEGER NOT NULL,
      qty_after  INTEGER NOT NULL,
      by_name    TEXT,
      at         TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`CREATE INDEX IF NOT EXISTS stock_moves_item ON stock_moves (item_id, at DESC)`;
  // Maat (optioneel, van het etiket) en wanneer/door wie het product voor het laatst is geteld (leeg = nog nooit geteld).
  await db`ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS size TEXT NOT NULL DEFAULT ''`;
  await db`ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS counted_at TIMESTAMPTZ`;
  await db`ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS counted_by TEXT`;
  await db`ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'move'`;
  // Eigen streepjescodes (stickers) om op producten te plakken. Een code is 'vrij' zolang er geen product mee is gekoppeld
  // (geen stock_items-rij met die code). De eerste keer maken we er meteen 500.
  await db`
    CREATE TABLE IF NOT EXISTS stock_codes (
      code        TEXT PRIMARY KEY,
      module      TEXT NOT NULL,
      serial      INTEGER NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (module, serial)
    )`;
  // Productfoto (de foto van het etiket uit de Scanner), verkleind als JPEG. Eén per product.
  await db`
    CREATE TABLE IF NOT EXISTS stock_photos (
      item_id     INTEGER PRIMARY KEY REFERENCES stock_items (id) ON DELETE CASCADE,
      mime        TEXT NOT NULL,
      data        BYTEA NOT NULL,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  const [{ n: codeCount }] = await db`SELECT count(*)::int AS n FROM stock_codes WHERE module = 'irontools'`;
  if (!codeCount) {
    const rows = Array.from({ length: 500 }, (_, i) => ({ code: labelCode(i + 1), module: 'irontools', serial: i + 1 }));
    await db`INSERT INTO stock_codes ${db(rows)} ON CONFLICT DO NOTHING`;
  }
  // Prijstool (Iron Tools): per product de inkoopprijs (excl. btw), minimale marge, btw, afronding en eventueel de eigen verkoopprijs.
  // Bedragen in centen. Per product de prijzen bij andere bedrijven (incl. btw, zoals op hun site), met link en wanneer gecontroleerd.
  await db`
    CREATE TABLE IF NOT EXISTS price_items (
      id          SERIAL PRIMARY KEY,
      module      TEXT NOT NULL DEFAULT 'irontools',
      name        TEXT NOT NULL,
      purchase    INTEGER NOT NULL CHECK (purchase >= 0),
      margin      NUMERIC(5,2) NOT NULL CHECK (margin >= 0 AND margin < 100),
      vat         INTEGER NOT NULL DEFAULT 21,
      rounding    TEXT NOT NULL DEFAULT 'cent',
      own_price   INTEGER CHECK (own_price >= 0),
      updated_by  TEXT,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`
    CREATE TABLE IF NOT EXISTS price_competitors (
      id          SERIAL PRIMARY KEY,
      item_id     INTEGER NOT NULL REFERENCES price_items (id) ON DELETE CASCADE,
      company     TEXT NOT NULL,
      price       INTEGER NOT NULL CHECK (price >= 0),
      url         TEXT NOT NULL DEFAULT '',
      checked_by  TEXT,
      checked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`CREATE INDEX IF NOT EXISTS price_competitors_item ON price_competitors (item_id)`;
  // Geïmporteerde artikelen (prijslijst): eigen artikelnummer, catalogusnummer, map (soort > familie > uitvoering), maat en specificaties.
  for (const col of ['article_no TEXT', 'catalog_no TEXT', "category TEXT NOT NULL DEFAULT ''", "family TEXT NOT NULL DEFAULT ''",
    "family_key TEXT NOT NULL DEFAULT ''", "line TEXT NOT NULL DEFAULT ''", "size TEXT NOT NULL DEFAULT ''", "size_key TEXT NOT NULL DEFAULT ''",
    "specs JSONB NOT NULL DEFAULT '[]'::jsonb", 'sort INTEGER NOT NULL DEFAULT 0']) {
    await db.unsafe(`ALTER TABLE price_items ADD COLUMN IF NOT EXISTS ${col}`);
  }
  await db`CREATE UNIQUE INDEX IF NOT EXISTS price_items_article ON price_items (module, article_no) WHERE article_no IS NOT NULL`;
  // Een vergelijking hoort bij één product (item_id) of bij een hele familie (family_key): dan geldt hij voor alle maten daarin.
  await db`ALTER TABLE price_competitors ALTER COLUMN item_id DROP NOT NULL`;
  for (const col of ["family_key TEXT", "module TEXT NOT NULL DEFAULT 'irontools'", "brand TEXT NOT NULL DEFAULT ''", "title TEXT NOT NULL DEFAULT ''",
    "size TEXT NOT NULL DEFAULT ''", "size_key TEXT NOT NULL DEFAULT ''", 'pieces INTEGER NOT NULL DEFAULT 1', "tier TEXT NOT NULL DEFAULT ''", "source TEXT NOT NULL DEFAULT ''"]) {
    await db.unsafe(`ALTER TABLE price_competitors ADD COLUMN IF NOT EXISTS ${col}`);
  }
  await db`CREATE INDEX IF NOT EXISTS price_competitors_family ON price_competitors (module, family_key)`;
  // Makcs Agenda (maandweergave): eigenaar, soort, eindtijd, koppeling met kandidaat/klant, notitie,
  // en bron + extern id zodat Calendly-afspraken later via de API kunnen worden ingeboekt (zonder dubbelingen).
  for (const col of ['end_time TEXT', "kind TEXT NOT NULL DEFAULT 'intern'", 'owner TEXT', 'owner_name TEXT', 'note TEXT',
    'candidate_id TEXT', 'candidate_name TEXT', 'client_id TEXT', 'client_name TEXT', "source TEXT NOT NULL DEFAULT 'makcs'", 'external_id TEXT',
    'updated_at TIMESTAMPTZ']) {
    await db.unsafe(`ALTER TABLE agenda ADD COLUMN IF NOT EXISTS ${col}`);
  }
  await db`CREATE UNIQUE INDEX IF NOT EXISTS agenda_external ON agenda (source, external_id) WHERE external_id IS NOT NULL`;
  // Callendar: gesprekken per Plaud-recorder (Casper of JayJay).
  await db`
    CREATE TABLE IF NOT EXISTS plaud_calls (
      id         SERIAL PRIMARY KEY,
      owner      TEXT NOT NULL CHECK (owner IN ('casper', 'jayjay')),
      day        DATE NOT NULL,
      start_time TEXT,
      who        TEXT NOT NULL,
      title      TEXT,
      minutes    INTEGER,
      summary    TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`CREATE INDEX IF NOT EXISTS plaud_calls_owner_day ON plaud_calls (owner, day)`;
  // Automatisch uit Plaud: id van de opname, starttijd (ms), transcript, en of de samenvatting nog moet komen.
  await db`ALTER TABLE plaud_calls ALTER COLUMN who DROP NOT NULL`;
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS plaud_id TEXT`;
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS plaud_start BIGINT`;
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS plaud_pending BOOLEAN NOT NULL DEFAULT false`;
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS transcript TEXT`;
  // Verwijderde Plaud-opnames blijven als "verborgen" staan, zodat ze niet opnieuw binnenkomen.
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false`;
  await db`CREATE UNIQUE INDEX IF NOT EXISTS plaud_calls_plaud_id ON plaud_calls (plaud_id)`;
  // Gekoppelde Plaud-accounts (één per Plaud). Het token blijft op de server en gaat nooit naar de browser.
  await db`
    CREATE TABLE IF NOT EXISTS plaud_accounts (
      owner        TEXT PRIMARY KEY CHECK (owner IN ('casper', 'jayjay')),
      email        TEXT,
      api_base     TEXT,
      user_token   TEXT,
      workspace_id TEXT,
      otp_token    TEXT,
      otp_at       TIMESTAMPTZ,
      connected_at TIMESTAMPTZ,
      last_sync    TIMESTAMPTZ,
      last_error   TEXT
    )`;
  // Wat Plaud bij de laatste keer ophalen terugstuurde (aantallen en server, geen tokens): voor controle bij problemen.
  await db`ALTER TABLE plaud_accounts ADD COLUMN IF NOT EXISTS last_info JSONB`;
  // Gedeelde teamruimte: elke opname krijgt het serienummer van de Plaud waarop hij is gemaakt,
  // en elke CALLendar (Casper / JayJay) hoort bij één Plaud (device_serial).
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS plaud_serial TEXT`;
  await db`ALTER TABLE plaud_accounts ADD COLUMN IF NOT EXISTS device_serial TEXT`;
  // In welke Plaud-werkruimte (persoonlijk / team) een opname staat: nodig om hem later op te vragen.
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS plaud_ws TEXT`;
  // Losse instellingen per onderdeel (bijv. de Zoho-koppeling van Rapportage). Geheimen gaan nooit naar de browser.
  // Kanalen → WhatsApp: gesprekken, berichten en snelle teksten (met of zonder koppeling met de WhatsApp Cloud API).
  await db`
    CREATE TABLE IF NOT EXISTS wa_chats (
      id         SERIAL PRIMARY KEY,
      name       TEXT NOT NULL,
      phone      TEXT NOT NULL UNIQUE,
      link_type  TEXT NOT NULL DEFAULT '',
      link_id    TEXT NOT NULL DEFAULT '',
      link_name  TEXT NOT NULL DEFAULT '',
      status     TEXT NOT NULL DEFAULT 'open',
      last_at    TIMESTAMPTZ,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`
    CREATE TABLE IF NOT EXISTS wa_messages (
      id         SERIAL PRIMARY KEY,
      chat_id    INTEGER NOT NULL REFERENCES wa_chats (id) ON DELETE CASCADE,
      dir        TEXT NOT NULL CHECK (dir IN ('in', 'uit')),
      text       TEXT NOT NULL,
      at         TIMESTAMPTZ NOT NULL DEFAULT now(),
      by_name    TEXT,
      via        TEXT NOT NULL DEFAULT 'hand'
    )`;
  await db`CREATE INDEX IF NOT EXISTS wa_messages_chat ON wa_messages (chat_id, at)`;
  // WhatsApp Cloud API + bot: id van WhatsApp (tegen dubbelen), afleverstatus, bot per gesprek, overdracht aan een medewerker.
  for (const col of ['wamid TEXT', 'status TEXT', 'error TEXT']) await db.unsafe(`ALTER TABLE wa_messages ADD COLUMN IF NOT EXISTS ${col}`);
  await db`CREATE UNIQUE INDEX IF NOT EXISTS wa_messages_wamid ON wa_messages (wamid) WHERE wamid IS NOT NULL`;
  for (const col of ['last_in_at TIMESTAMPTZ', 'bot_on BOOLEAN NOT NULL DEFAULT true', 'needs_human BOOLEAN NOT NULL DEFAULT false',
    'human_reason TEXT', 'bot_busy_until TIMESTAMPTZ', 'bot_note TEXT']) {
    await db.unsafe(`ALTER TABLE wa_chats ADD COLUMN IF NOT EXISTS ${col}`);
  }
  await db`
    CREATE TABLE IF NOT EXISTS wa_templates (
      id         SERIAL PRIMARY KEY,
      title      TEXT NOT NULL,
      text       TEXT NOT NULL,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`
    CREATE TABLE IF NOT EXISTS app_settings (
      key        TEXT PRIMARY KEY,
      value      JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  // Klantportaal: wat klanten doen (bezoek, zoekopdracht, interesse), voor het beheer-inzicht. Alleen van klanten.
  await db`
    CREATE TABLE IF NOT EXISTS portal_events (
      id       BIGSERIAL PRIMARY KEY,
      at       TIMESTAMPTZ NOT NULL DEFAULT now(),
      username TEXT NOT NULL,
      kind     TEXT NOT NULL,
      value    TEXT NOT NULL DEFAULT '',
      hits     INTEGER
    )`;
  await db`CREATE INDEX IF NOT EXISTS portal_events_at ON portal_events (at)`;
  await db`CREATE INDEX IF NOT EXISTS portal_events_user ON portal_events (username, kind, at)`;
  await db`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ`;
  // Onboarding van kandidaten: antwoorden per vraag (tussendoor bewaard) en wanneer hij is afgerond.
  await db`
    CREATE TABLE IF NOT EXISTS onboarding (
      username     TEXT PRIMARY KEY REFERENCES users(username) ON DELETE CASCADE ON UPDATE CASCADE,
      answers      JSONB NOT NULL DEFAULT '{}'::jsonb,
      done_at      TIMESTAMPTZ,
      candidate_id TEXT,
      updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  // Beschikbaarheid nabellen: wie belt nu welke kandidaat (zodat twee bellers niet dezelfde persoon bellen). Verloopt vanzelf.
  await db`
    CREATE TABLE IF NOT EXISTS avail_claims (
      candidate_id TEXT PRIMARY KEY,
      username     TEXT NOT NULL,
      name         TEXT NOT NULL DEFAULT '',
      until        TIMESTAMPTZ NOT NULL
    )`;
  // Zoom: meetings (gepland / geweest / opname) met transcript, eventueel gekoppeld aan een kandidaat (Intake).
  await db`
    CREATE TABLE IF NOT EXISTS zoom_meetings (
      key            TEXT PRIMARY KEY,
      meeting_id     TEXT NOT NULL DEFAULT '',
      uuid           TEXT NOT NULL DEFAULT '',
      topic          TEXT NOT NULL DEFAULT '',
      host           TEXT NOT NULL DEFAULT '',
      start_time     TIMESTAMPTZ,
      duration       INTEGER,
      kind           TEXT NOT NULL,
      join_url       TEXT NOT NULL DEFAULT '',
      share_url      TEXT NOT NULL DEFAULT '',
      files          JSONB NOT NULL DEFAULT '[]'::jsonb,
      has_transcript BOOLEAN NOT NULL DEFAULT false,
      transcript     TEXT,
      candidate_id   TEXT,
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await db`CREATE INDEX IF NOT EXISTS zoom_meetings_cand ON zoom_meetings (candidate_id)`;
  // Gesprek gekoppeld aan een klant (clients.id) en eventueel een contactpersoon van die klant.
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS client_id TEXT`;
  await db`ALTER TABLE plaud_calls ADD COLUMN IF NOT EXISTS contact_id TEXT`;
  await db`CREATE INDEX IF NOT EXISTS plaud_calls_client ON plaud_calls (client_id)`;
  // Belregistratie: elke keer dat een medewerker via Makcs een klant belt (belknop), met de uitkomst die hij daarna invult.
  await db`
    CREATE TABLE IF NOT EXISTS call_log (
      id           SERIAL PRIMARY KEY,
      username     TEXT NOT NULL,
      user_name    TEXT NOT NULL DEFAULT '',
      client_id    TEXT NOT NULL,
      client_name  TEXT NOT NULL DEFAULT '',
      contact_id   TEXT,
      contact_name TEXT NOT NULL DEFAULT '',
      phone        TEXT NOT NULL DEFAULT '',
      started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      outcome      TEXT,
      note         TEXT NOT NULL DEFAULT '',
      callback     DATE,
      callback_done BOOLEAN NOT NULL DEFAULT false,
      answered_at  TIMESTAMPTZ
    )`;
  await db`CREATE INDEX IF NOT EXISTS call_log_started ON call_log (started_at)`;
  await db`CREATE INDEX IF NOT EXISTS call_log_user ON call_log (username, started_at)`;
  await db`CREATE INDEX IF NOT EXISTS call_log_client ON call_log (client_id, started_at)`;
  for (const a of ADMINS) {
    // Bestaat de beheerder nog onder de oude gebruikersnaam (beheerder1/beheerder2)? Dan hernoemen,
    // zodat wachtwoord en sessies gewoon blijven werken.
    await db`
      UPDATE users SET username = ${a.username}
      WHERE username = ${a.oldUsername}
        AND NOT EXISTS (SELECT 1 FROM users WHERE username = ${a.username})`;
    await db`
      INSERT INTO users (username, name, role, password_hash)
      VALUES (${a.username}, ${a.name}, 'beheerder', ${a.hash})
      ON CONFLICT (username) DO NOTHING`;
    // Nog de oude standaardnaam ("Beheerder 1")? Dan de nieuwe naam zetten; een zelfgekozen naam blijft staan.
    await db`UPDATE users SET name = ${a.name} WHERE username = ${a.username} AND name = ${a.oldName}`;
  }
}

export async function getDb() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL ontbreekt');
  if (!sql) {
    // prepare: false omdat Neon een verbindingspool (PgBouncer) gebruikt.
    // Buiten de eigen computer altijd een versleutelde verbinding (TLS) met de database.
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL);
    sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {}, ...(local ? {} : { ssl: 'require' }) });
  }
  if (!ready) ready = setup(sql).catch((err) => { ready = null; throw err; });
  await ready;
  // Staat de sleutel DATA_KEY er (net) in? Dan bestaande documenten en persoonsgegevens versleutelen (in porties).
  await encryptExisting(sql).catch((err) => console.error('versleutelen', err));
  return sql;
}
