// Plaud-koppeling per Plaud (Casper en JayJay), alleen voor beheerders.
//   GET                                          → status van beide koppelingen (zonder tokens)
//   POST { action: 'send-code', owner, email }   → Plaud mailt een code
//   POST { action: 'verify', owner, code }       → koppelen met die code
//   POST { action: 'sync', owner }               → nieuwe opnames ophalen in de CALLendar
//   POST { action: 'disconnect', owner }         → koppeling verwijderen (opgehaalde gesprekken blijven staan)
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { sendCode, verifyCode, syncOwner, defaultBase, PlaudError } from '../plaud.js';

const ADMIN = ['beheerder'];
const OWNERS = ['casper', 'jayjay'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const status = (r, owner) => ({
  owner,
  connected: Boolean(r?.user_token),
  email: r?.email || '',
  waitingForCode: Boolean(r?.otp_token && r?.otp_at && Date.now() - new Date(r.otp_at).getTime() < 15 * 60000),
  lastSync: r?.last_sync || null,
  lastError: r?.last_error || '',
  info: r?.last_info || null, // controlegegevens van de laatste keer ophalen (geen tokens)
});

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const rows = await db`SELECT * FROM plaud_accounts`;
  return json({ accounts: OWNERS.map((o) => status(rows.find((r) => r.owner === o), o)) });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  const owner = String(b.owner || '');
  if (!OWNERS.includes(owner)) return json({ error: 'Onbekende Plaud.' }, 400);
  const one = async () => status((await db`SELECT * FROM plaud_accounts WHERE owner = ${owner}`)[0], owner);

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
      const [acc] = await db`SELECT last_sync FROM plaud_accounts WHERE owner = ${owner}`;
      // Niet vaker dan eens per halve minuut bij Plaud aankloppen.
      if (acc?.last_sync && Date.now() - new Date(acc.last_sync).getTime() < 30000) return json({ added: 0, updated: 0, account: await one() });
      const r = await syncOwner(db, owner);
      return json({ ...r, account: await one() });
    }

    if (b.action === 'disconnect') {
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
