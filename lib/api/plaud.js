// Plaud-koppeling per Plaud (Casper en JayJay), alleen voor beheerders.
//   GET                                          → status van beide koppelingen (zonder tokens)
//   POST { action: 'send-code', owner, email }   → Plaud mailt een code
//   POST { action: 'verify', owner, code }       → koppelen met die code
//   POST { action: 'sync', owner }               → nieuwe opnames ophalen in de CALLendar
//   POST { action: 'device', owner, serial }     → welke Plaud (serienummer) bij deze CALLendar hoort ('' = opnieuw kiezen)
//   POST { action: 'disconnect', owner }         → koppeling verwijderen (opgehaalde gesprekken blijven staan)
// Gedeelde teamruimte: één koppeling haalt de opnames van alle Plauds op; elke CALLendar toont die van zijn eigen Plaud.
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { sendCode, verifyCode, syncOwner, defaultBase, PlaudError } from '../plaud.js';

const ADMIN = ['beheerder'];
const OWNERS = ['casper', 'jayjay'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const status = (r, owner, pool) => ({
  owner,
  connected: Boolean(r?.user_token),
  device: r?.device_serial || '',
  // Is een andere Plaud gekoppeld? Dan komen de opnames via die koppeling binnen (gedeelde teamruimte).
  viaOther: !r?.user_token && pool.length ? pool[0].owner : '',
  email: r?.email || '',
  waitingForCode: Boolean(r?.otp_token && r?.otp_at && Date.now() - new Date(r.otp_at).getTime() < 15 * 60000),
  lastSync: r?.user_token ? r.last_sync : pool[0]?.last_sync || null,
  lastError: r?.last_error || '',
  info: r?.last_info || null, // controlegegevens van de laatste keer ophalen (geen tokens)
});

// Vaste koppeling Plaud ↔ persoon (laatste cijfers van het serienummer), zodat niemand hoeft te kiezen.
const KNOWN_DEVICES = { jayjay: '2982', casper: '9059' };

// Nog geen Plaud gekozen en de bekende Plaud is er? Dan die vastzetten.
async function applyKnownDevices(db) {
  const found = await devices(db);
  for (const [owner, tail] of Object.entries(KNOWN_DEVICES)) {
    const d = found.find((x) => x.serial.endsWith(tail));
    if (!d) continue;
    await db`
      INSERT INTO plaud_accounts (owner, device_serial) VALUES (${owner}, ${d.serial})
      ON CONFLICT (owner) DO UPDATE SET device_serial = EXCLUDED.device_serial
      WHERE plaud_accounts.device_serial IS DISTINCT FROM EXCLUDED.device_serial`;
  }
  // Wie nog geen Plaud heeft, krijgt de enige Plaud die nog over is (bij twee Plauds: Casper de andere).
  const rows = await db`SELECT owner, device_serial FROM plaud_accounts`;
  const taken = new Set(rows.map((r) => r.device_serial).filter(Boolean));
  const free = found.filter((d) => !taken.has(d.serial));
  const without = OWNERS.filter((o) => !rows.find((r) => r.owner === o)?.device_serial);
  if (free.length === 1 && without.length === 1) {
    await db`
      INSERT INTO plaud_accounts (owner, device_serial) VALUES (${without[0]}, ${free[0].serial})
      ON CONFLICT (owner) DO UPDATE SET device_serial = EXCLUDED.device_serial
      WHERE plaud_accounts.device_serial IS NULL`;
  }
  return found;
}

const connectedOf = (rows) => rows.filter((r) => r.user_token).sort((a, b) => new Date(b.last_sync || 0) - new Date(a.last_sync || 0));

// Plauds die in de opgehaalde opnames voorkomen, met aantal en de nieuwste opname (om ze te herkennen).
async function devices(db) {
  return (await db`
    SELECT DISTINCT ON (plaud_serial) plaud_serial AS serial, count(*) OVER (PARTITION BY plaud_serial)::int AS count,
      title AS latest_title, to_char(day, 'YYYY-MM-DD') AS latest_day
    FROM plaud_calls WHERE plaud_serial <> '' AND NOT hidden
    ORDER BY plaud_serial, plaud_start DESC`).map((r) => ({ serial: r.serial, count: r.count, latestTitle: r.latest_title || '', latestDay: r.latest_day }));
}

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const found = await applyKnownDevices(db);
  const rows = await db`SELECT * FROM plaud_accounts`;
  return json({ accounts: OWNERS.map((o) => status(rows.find((r) => r.owner === o), o, connectedOf(rows))), devices: found });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  const owner = String(b.owner || '');
  if (!OWNERS.includes(owner)) return json({ error: 'Onbekende Plaud.' }, 400);
  const one = async () => {
    const rows = await db`SELECT * FROM plaud_accounts`;
    return status(rows.find((r) => r.owner === owner), owner, connectedOf(rows));
  };

  try {
    if (b.action === 'send-code') {
      const email = String(b.email || '').trim().toLowerCase().slice(0, 200);
      if (!EMAIL_RE.test(email)) return json({ error: 'Vul het e-mailadres van je Plaud-account in.' }, 400);
      const { otpToken, base } = await sendCode(email, defaultBase());
      await db`
        INSERT INTO plaud_accounts (owner, email, api_base, otp_token, otp_at) VALUES (${owner}, ${email}, ${base}, ${otpToken}, now())
        ON CONFLICT (owner) DO UPDATE SET email = EXCLUDED.email, api_base = EXCLUDED.api_base, otp_token = EXCLUDED.otp_token, otp_at = now()`;
      return json({ account: await one() });
    }

    if (b.action === 'verify') {
      const code = String(b.code || '').replace(/\s+/g, '').slice(0, 20);
      if (!code) return json({ error: 'Vul de code uit de mail van Plaud in.' }, 400);
      const [acc] = await db`SELECT * FROM plaud_accounts WHERE owner = ${owner}`;
      if (!acc?.otp_token || Date.now() - new Date(acc.otp_at).getTime() > 15 * 60000) return json({ error: 'Vraag eerst (opnieuw) een code aan.' }, 400);
      const token = await verifyCode(code, acc.otp_token, acc.api_base);
      // Ander Plaud-account dan eerst? Dan begint de koppeling opnieuw (werkruimte opnieuw zoeken).
      await db`
        UPDATE plaud_accounts SET user_token = ${token}, workspace_id = NULL, otp_token = NULL, otp_at = NULL,
          connected_at = now(), last_error = NULL WHERE owner = ${owner}`;
      return json({ account: await one() });
    }

    if (b.action === 'sync') {
      // Deze Plaud zelf niet gekoppeld? Dan via een andere koppeling (gedeelde teamruimte).
      const rows = await db`SELECT * FROM plaud_accounts`;
      const mine = rows.find((r) => r.owner === owner && r.user_token);
      const acc = mine || connectedOf(rows)[0];
      if (!acc) return json({ error: 'Deze Plaud is nog niet gekoppeld.', account: await one() }, 400);
      // Niet vaker dan eens per halve minuut bij Plaud aankloppen.
      if (acc.last_sync && Date.now() - new Date(acc.last_sync).getTime() < 30000) return json({ added: 0, updated: 0, account: await one(), devices: await devices(db) });
      const r = await syncOwner(db, acc.owner);
      const found = await applyKnownDevices(db);
      return json({ ...r, account: await one(), devices: found });
    }

    if (b.action === 'device') {
      const serial = String(b.serial || '').slice(0, 100);
      if (serial && !(await devices(db)).some((d) => d.serial === serial)) return json({ error: 'Onbekende Plaud.' }, 400);
      await db`
        INSERT INTO plaud_accounts (owner, device_serial) VALUES (${owner}, ${serial || null})
        ON CONFLICT (owner) DO UPDATE SET device_serial = EXCLUDED.device_serial`;
      return json({ account: await one() });
    }

    if (b.action === 'disconnect') {
      // Koppeling en gekozen Plaud weg (dan kun je opnieuw kiezen).
      await db`DELETE FROM plaud_accounts WHERE owner = ${owner}`;
      return json({ account: await one() });
    }
  } catch (err) {
    if (err instanceof PlaudError) {
      if (err.reconnect) await db`UPDATE plaud_accounts SET user_token = NULL, workspace_id = NULL WHERE owner = ${owner}`;
      return json({ error: err.message, account: await one() }, 502);
    }
    throw err;
  }
  return json({ error: 'Onbekende actie.' }, 400);
});
