// Callendar: gesprekken per Plaud-recorder (Casper en JayJay), alleen voor beheerders.
//   GET    ?owner=casper|jayjay&month=YYYY-MM   → gesprekken van die maand
//   POST   { owner, day, time?, who, title?, minutes?, summary? }
//   GET    ?client=<klant-id>                   → alle gesprekken die aan die klant gekoppeld zijn
//   PUT    { id, client, contact? }              → gesprek aan een klant / contactpersoon koppelen (client '' = ontkoppelen)
//   DELETE { id, confirm: true }                 → opnames uit Plaud worden verborgen (anders komen ze terug)
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';

const ADMIN = ['beheerder'];
export const OWNERS = ['casper', 'jayjay'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLS = (db) => db`id, owner, to_char(day, 'YYYY-MM-DD') AS day, start_time, who, title, minutes, summary, transcript, plaud_id, plaud_pending, created_by, client_id, contact_id`;
const shape = (r) => ({
  id: r.id, owner: r.owner, day: r.day, time: r.start_time || '', who: r.who || '', title: r.title || '', minutes: r.minutes,
  summary: r.summary || '', transcript: r.transcript || '', plaud: Boolean(r.plaud_id), pending: Boolean(r.plaud_pending), by: r.created_by || '',
  client: r.client_id || '', contact: r.contact_id || '',
});

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const url = new URL(request.url);
  const client = url.searchParams.get('client');
  if (client) {
    const rows = await db`
      SELECT ${COLS(db)} FROM plaud_calls WHERE NOT hidden AND client_id = ${client}
      ORDER BY day DESC, start_time DESC NULLS LAST, id DESC LIMIT 200`;
    return json({ items: rows.map(shape) });
  }
  const owner = url.searchParams.get('owner');
  const month = url.searchParams.get('month') || '';
  if (!OWNERS.includes(owner)) return json({ error: 'Onbekende Plaud.' }, 400);
  if (!MONTH_RE.test(month)) return json({ error: 'Ongeldige maand.' }, 400);
  const first = `${month}-01`;
  const [acc] = await db`SELECT device_serial FROM plaud_accounts WHERE owner = ${owner}`;
  const dev = acc?.device_serial || '';
  const rows = await db`
    SELECT ${COLS(db)} FROM plaud_calls
    WHERE NOT hidden AND day >= ${first}::date AND day < (${first}::date + interval '1 month')
      AND (
        (plaud_id IS NULL AND owner = ${owner})
        -- Opnames uit Plaud: die van de Plaud die bij deze CALLendar hoort; nog geen Plaud gekozen: wat deze koppeling ophaalde.
        OR (plaud_id IS NOT NULL AND (
          (${dev} <> '' AND plaud_serial = ${dev})
          OR (${dev} = '' AND owner = ${owner})))
      )
    ORDER BY day, start_time NULLS FIRST, id`;
  return json({ items: rows.map(shape) });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  const owner = String(b.owner || '');
  const day = String(b.day || '');
  const time = String(b.time || '').trim();
  const who = String(b.who || '').trim().slice(0, 120);
  const title = String(b.title || '').trim().slice(0, 200);
  const summary = String(b.summary || '').trim().slice(0, 5000);
  const minutes = b.minutes === '' || b.minutes == null ? null : Number(b.minutes);
  if (!OWNERS.includes(owner)) return json({ error: 'Onbekende Plaud.' }, 400);
  if (!DAY_RE.test(day) || Number.isNaN(Date.parse(day))) return json({ error: 'Ongeldige datum.' }, 400);
  if (time && !TIME_RE.test(time)) return json({ error: 'Vul een tijd in als 09:30.' }, 400);
  if (!who) return json({ error: 'Met wie was het gesprek?' }, 400);
  if (minutes !== null && !(Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440)) return json({ error: 'Duur in hele minuten (0 tot 1440).' }, 400);
  const [row] = await db`
    INSERT INTO plaud_calls (owner, day, start_time, who, title, minutes, summary, created_by)
    VALUES (${owner}, ${day}, ${time || null}, ${who}, ${title || null}, ${minutes}, ${summary || null}, ${user.name})
    RETURNING ${COLS(db)}`;
  return json({ item: shape(row) }, 201);
});

export const PUT = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  if (!Number.isInteger(b.id)) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const client = String(b.client || '');
  let contact = String(b.contact || '');
  if (client) {
    const [k] = await db`SELECT data FROM clients WHERE id = ${client}`;
    if (!k) return json({ error: 'Deze klant bestaat niet (meer).' }, 404);
    const people = Array.isArray(k.data?.contacts) ? k.data.contacts : [];
    if (contact && !people.some((p) => p && p.id === contact)) contact = '';
  } else contact = '';
  const rows = await db`
    UPDATE plaud_calls SET client_id = ${client || null}, contact_id = ${contact || null}
    WHERE id = ${b.id} AND NOT hidden RETURNING ${COLS(db)}`;
  if (!rows.length) return json({ error: 'Dit gesprek bestaat niet (meer).' }, 404);
  return json({ item: shape(rows[0]) });
});

export const DELETE = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  if (!Number.isInteger(b.id) || b.confirm !== true) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const rows = await db`
    WITH gone AS (DELETE FROM plaud_calls WHERE id = ${b.id} AND plaud_id IS NULL RETURNING id),
         hid  AS (UPDATE plaud_calls SET hidden = true WHERE id = ${b.id} AND plaud_id IS NOT NULL AND NOT hidden RETURNING id)
    SELECT id FROM gone UNION ALL SELECT id FROM hid`;
  if (!rows.length) return json({ error: 'Dit gesprek bestaat niet (meer).' }, 404);
  return json({ deleted: b.id });
});
