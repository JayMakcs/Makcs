// Beschikbaarheid nabellen (rol Zaterdag, en beheerders/medewerkers).
// Deze route geeft van een kandidaat ALLEEN naam, telefoonnummer en beschikbaarheid (met belgeschiedenis) door;
// de rest van het profiel blijft gewoon in de database staan maar komt hier nooit mee (verborgen, niet verwijderd).
//
//   GET                                   → { items, me }
//   PUT  { id, result, ... }              → uitkomst van een belpoging opslaan (zie RESULTS)
//   POST { action: 'claim', id }          → "ik bel deze nu" (10 minuten), zodat een andere beller hem overslaat
//   POST { action: 'release', id }        → toch niet (overslaan)
//   POST { action: 'undo', id }           → laatste eigen belpoging terugdraaien (binnen 15 minuten)
//
// In het kandidaatprofiel (data) komen alleen deze velden: available, notice, availStatus, callbackAt, badPhone,
// availCheck (laatste poging) en availCalls (geschiedenis, nieuwste eerst).
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';

export const AVAIL_ROLES = ['beheerder', 'medewerker', 'zaterdag'];
const NOTICE = [0, 7, 14, 21, 30, 60];
// Bereikt: de beschikbaarheid verandert. Niet bereikt: alleen de poging wordt genoteerd.
const REACHED = ['beschikbaar', 'later', 'bezet', 'geen-interesse'];
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// Tijdstip "dag om hh:00" in Amsterdamse tijd, als ISO (UTC).
function amsAt(day, hh) {
  const guess = new Date(`${day}T${String(hh).padStart(2, '0')}:00:00Z`);
  const local = new Date(guess.toLocaleString('en-US', { timeZone: 'Europe/Amsterdam' }));
  const utc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() - (local - utc)).toISOString();
}
const MISSED = ['geen-gehoor', 'voicemail', 'terugbellen', 'onjuist-nummer'];
const RESULTS = [...REACHED, ...MISSED];
const CLAIM_MIN = 10;
const UNDO_MIN = 15;
const KEEP_CALLS = 30;

const amsDay = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id);
const validDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const phoneOf = (d) => String(d.mobile || d.phone || '');

function shape(r, claims, user) {
  const d = r.data || {};
  const calls = Array.isArray(d.availCalls) ? d.availCalls : [];
  const c = claims.get(r.id);
  return {
    id: r.id,
    first: d.first || '',
    last: d.last || '',
    mobile: phoneOf(d),
    available: d.available || '',
    notice: d.notice === 13 ? 14 : (d.notice ?? null),
    availStatus: d.availStatus || '',
    callbackAt: d.callbackAt || '',
    // Onjuist nummer telt alleen zolang het nummer niet is aangepast.
    badPhone: Boolean(d.badPhone && d.badPhone === phoneOf(d)),
    availCheck: d.availCheck && typeof d.availCheck === 'object' ? { at: d.availCheck.at || '', by: d.availCheck.by || '', result: d.availCheck.result || '' } : null,
    calls: calls.slice(0, 6).map((x) => ({ at: x.at, by: x.by, result: x.result, note: x.note || '', available: x.available || '', callbackAt: x.callbackAt || '', mine: x.u === user.username })),
    claim: c ? { by: c.name, mine: c.username === user.username } : null,
  };
}

async function activeClaims(db) {
  await db`DELETE FROM avail_claims WHERE until < now()`;
  const rows = await db`SELECT candidate_id, username, name FROM avail_claims`;
  return new Map(rows.map((x) => [x.candidate_id, x]));
}

async function one(db, id, user) {
  const [row] = await db`SELECT id, data FROM candidates WHERE id = ${id}`;
  return row ? shape(row, await activeClaims(db), user) : null;
}

export const GET = handler(async (request) => {
  const { db, user, error } = await requireRole(request, AVAIL_ROLES);
  if (error) return error;
  const [rows, claims] = await Promise.all([db`SELECT id, data FROM candidates ORDER BY created_at DESC, id LIMIT 5000`, activeClaims(db)]);
  return json({ items: rows.map((r) => shape(r, claims, user)), me: { name: user.name, username: user.username }, today: amsDay() });
});

export const PUT = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, AVAIL_ROLES);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  if (!validId(b.id) || !RESULTS.includes(b.result)) return json({ error: 'Ongeldige gegevens.' }, 400);
  const [row] = await db`SELECT id, data FROM candidates WHERE id = ${b.id}`;
  if (!row) return json({ error: 'Deze kandidaat bestaat niet (meer).' }, 404);
  const d = row.data || {};
  const today = amsDay();
  const note = String(b.note ?? '').trim().slice(0, 300);
  if (note.length < 2) return json({ error: 'Schrijf er eerst een korte notitie bij.' }, 400);
  const now = new Date().toISOString();
  const patch = {};

  if (REACHED.includes(b.result)) {
    if (b.result === 'beschikbaar') patch.available = today;
    if (b.result === 'later') {
      const av = String(b.available ?? '').trim();
      if (!validDay(av)) return json({ error: 'Kies vanaf wanneer de kandidaat kan beginnen.' }, 400);
      if (av < today) return json({ error: 'Die datum is al geweest. Kies "Nu beschikbaar" of een datum in de toekomst.' }, 400);
      patch.available = av;
    }
    if (b.result === 'bezet') {
      const av = String(b.available ?? '').trim();
      if (av && !validDay(av)) return json({ error: 'Kies een geldige datum.' }, 400);
      patch.available = av; // tot wanneer bezet = vanaf wanneer weer beschikbaar (leeg = onbekend)
    }
    if (b.notice !== undefined && b.notice !== '' && b.notice !== null) {
      const n = Number(b.notice);
      if (!NOTICE.includes(n)) return json({ error: 'Kies een geldige opzegtermijn.' }, 400);
      patch.notice = n;
    }
    patch.availStatus = b.result;
    patch.callbackAt = '';
    patch.badPhone = '';
  } else if (b.result === 'terugbellen') {
    const t = Date.parse(String(b.callbackAt || ''));
    if (Number.isNaN(t) || t < Date.now() - 5 * 60000 || t > Date.now() + 90 * 86400000) return json({ error: 'Kies wanneer je terugbelt.' }, 400);
    patch.callbackAt = new Date(t).toISOString();
  } else if (b.result === 'geen-gehoor') {
    // Niet opgenomen: volgende week dezelfde dag opnieuw (vanaf 09:00), dan staat de kandidaat in "vandaag terugbellen".
    patch.callbackAt = amsAt(addDays(today, 7), 9);
  } else if (b.result === 'onjuist-nummer') {
    patch.badPhone = phoneOf(d);
    patch.callbackAt = '';
  }

  const prev = { available: d.available ?? '', notice: d.notice ?? null, availStatus: d.availStatus ?? '', callbackAt: d.callbackAt ?? '', badPhone: d.badPhone ?? '', availCheck: d.availCheck ?? null };
  const entry = { at: now, by: user.name, u: user.username, result: b.result, ...(note ? { note } : {}), ...(patch.available ? { available: patch.available } : {}), ...(patch.callbackAt ? { callbackAt: patch.callbackAt } : {}), prev };
  const calls = [entry, ...(Array.isArray(d.availCalls) ? d.availCalls : [])].slice(0, KEEP_CALLS);
  patch.availCheck = { at: now, by: user.name, result: b.result };
  patch.availCalls = calls;

  const [up] = await db`UPDATE candidates SET data = data || ${db.json(patch)}, updated_at = now() WHERE id = ${b.id} RETURNING id`;
  if (!up) return json({ error: 'Deze kandidaat bestaat niet (meer).' }, 404);
  await db`DELETE FROM avail_claims WHERE candidate_id = ${b.id}`;
  return json({ item: await one(db, b.id, user) });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, AVAIL_ROLES);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  if (!validId(b.id)) return json({ error: 'Ongeldige gegevens.' }, 400);

  if (b.action === 'claim') {
    const until = new Date(Date.now() + CLAIM_MIN * 60000);
    const [row] = await db`
      INSERT INTO avail_claims (candidate_id, username, name, until) VALUES (${b.id}, ${user.username}, ${user.name}, ${until})
      ON CONFLICT (candidate_id) DO UPDATE SET username = EXCLUDED.username, name = EXCLUDED.name, until = EXCLUDED.until
        WHERE avail_claims.until < now() OR avail_claims.username = EXCLUDED.username
      RETURNING candidate_id`;
    if (!row) {
      const [c] = await db`SELECT name FROM avail_claims WHERE candidate_id = ${b.id}`;
      return json({ error: `${c?.name || 'Iemand anders'} belt deze kandidaat al.`, by: c?.name || '' }, 409);
    }
    return json({ ok: true });
  }

  if (b.action === 'release') {
    await db`DELETE FROM avail_claims WHERE candidate_id = ${b.id} AND username = ${user.username}`;
    return json({ ok: true });
  }

  if (b.action === 'undo') {
    const [row] = await db`SELECT id, data FROM candidates WHERE id = ${b.id}`;
    if (!row) return json({ error: 'Deze kandidaat bestaat niet (meer).' }, 404);
    const calls = Array.isArray(row.data?.availCalls) ? row.data.availCalls : [];
    const last = calls[0];
    if (!last || last.u !== user.username || !last.prev || Date.now() - Date.parse(last.at) > UNDO_MIN * 60000) {
      return json({ error: 'Dit kan niet meer ongedaan worden gemaakt.' }, 409);
    }
    const p = last.prev;
    const patch = { available: p.available, notice: p.notice, availStatus: p.availStatus, callbackAt: p.callbackAt, badPhone: p.badPhone, availCheck: p.availCheck, availCalls: calls.slice(1) };
    await db`UPDATE candidates SET data = data || ${db.json(patch)}, updated_at = now() WHERE id = ${b.id}`;
    return json({ item: await one(db, b.id, user) });
  }

  return json({ error: 'Onbekende actie.' }, 400);
});
