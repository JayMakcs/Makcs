// Belregistratie: medewerkers bellen klanten met de belknop in Makcs (hun eigen mobiel belt dan).
// Makcs legt vast wie wanneer welke klant belde; daarna vult de medewerker de uitkomst in.
// Medewerkers zien alleen hun eigen gesprekken, beheerders zien iedereen.
//   GET  ?open=1                      → { call } mijn laatste belpoging zonder uitkomst (laatste 12 uur), of null
//   GET  ?client=<id>                 → { items } belgeschiedenis van die klant
//   GET  ?week=JJJJ-MM-DD[&user=naam] → { items, callbacks, people?, last? } gesprekken van die week (maandag),
//                                        open terugbelacties; beheerders ook collega's en de laatste belpoging per klant
//   POST { client, contact?, phone }  → { id } belpoging begint (net voordat de telefoon belt)
//   PUT  { id, outcome, note?, callback? } → uitkomst invullen; outcome 'Niet gebeld' haalt de belpoging weg
//   PUT  { id, callbackDone: true }   → terugbelactie afgehandeld
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';

const STAFF = ['beheerder', 'medewerker'];
export const OUTCOMES = ['Succesvol', 'Terugbellen', 'Geen gehoor', 'Niet geïnteresseerd', 'Overig'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NOTE = 2000;

const COLS = "id, username, user_name, client_id, client_name, contact_id, contact_name, phone, started_at, outcome, note, to_char(callback, 'YYYY-MM-DD') AS callback, callback_done";
const shape = (r) => ({
  id: r.id, user: r.username, userName: r.user_name || r.username, client: r.client_id, clientName: r.client_name,
  contact: r.contact_id || '', contactName: r.contact_name, phone: r.phone, at: new Date(r.started_at).getTime(),
  outcome: r.outcome || '', note: r.note, callback: r.callback || '', callbackDone: r.callback_done,
});
const isAdmin = (user) => user.role === 'beheerder';
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

export const GET = handler(async (request) => {
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const q = new URL(request.url).searchParams;
  const mineOnly = !isAdmin(user);

  if (q.has('open')) {
    const [r] = await db.unsafe(
      `SELECT ${COLS} FROM call_log WHERE username = $1 AND outcome IS NULL AND started_at > now() - interval '12 hours'
       ORDER BY started_at DESC LIMIT 1`, [user.username]);
    return json({ call: r ? shape(r) : null });
  }

  const client = q.get('client');
  if (client) {
    const rows = await db.unsafe(
      `SELECT ${COLS} FROM call_log WHERE client_id = $1 AND outcome IS NOT NULL ${mineOnly ? 'AND username = $2' : ''}
       ORDER BY started_at DESC LIMIT 50`, mineOnly ? [client, user.username] : [client]);
    return json({ items: rows.map(shape) });
  }

  const week = q.get('week') || '';
  if (!DAY_RE.test(week)) return json({ error: 'Kies een week.' }, 400);
  const who = mineOnly ? user.username : str(q.get('user'), 100);
  const items = await db.unsafe(
    `SELECT ${COLS} FROM call_log
     WHERE outcome IS NOT NULL AND started_at >= ($1::date AT TIME ZONE 'Europe/Amsterdam')
       AND started_at < (($1::date + 7) AT TIME ZONE 'Europe/Amsterdam') ${who ? 'AND username = $2' : ''}
     ORDER BY started_at DESC LIMIT 2000`, who ? [week, who] : [week]);
  const callbacks = await db.unsafe(
    `SELECT ${COLS} FROM call_log WHERE outcome = 'Terugbellen' AND NOT callback_done ${who ? 'AND username = $1' : ''}
     ORDER BY callback NULLS LAST, started_at LIMIT 300`, who ? [who] : []);
  const out = { items: items.map(shape), callbacks: callbacks.map(shape) };
  if (!mineOnly) {
    out.people = (await db`SELECT username, name FROM users WHERE role IN ${db(STAFF)} ORDER BY name`)
      .map((u) => ({ username: u.username, name: u.name }));
    const last = await db`SELECT client_id, max(started_at) AS at FROM call_log WHERE outcome IS NOT NULL GROUP BY client_id`;
    out.last = Object.fromEntries(last.map((r) => [r.client_id, new Date(r.at).getTime()]));
  }
  return json(out);
});

export const POST = handler(async (request) => {
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const body = await request.json().catch(() => ({}));
  const clientId = str(body.client, 100);
  const phone = str(body.phone, 40);
  if (!clientId || !phone) return json({ error: 'Klant of telefoonnummer ontbreekt.' }, 400);
  const [c] = await db`SELECT data FROM clients WHERE id = ${clientId}`;
  if (!c) return json({ error: 'Deze klant bestaat niet meer.' }, 404);
  const contactId = str(body.contact, 100);
  const contact = contactId && Array.isArray(c.data.contacts) ? c.data.contacts.find((x) => x && x.id === contactId) : null;
  const contactName = contact ? [contact.first, contact.last].filter(Boolean).join(' ') : '';
  // Een vorige belpoging zonder uitkomst van deze medewerker blijft niet hangen: die telt als "Overig".
  await db`UPDATE call_log SET outcome = 'Overig', answered_at = now() WHERE username = ${user.username} AND outcome IS NULL`;
  const [r] = await db`
    INSERT INTO call_log (username, user_name, client_id, client_name, contact_id, contact_name, phone)
    VALUES (${user.username}, ${user.name || user.username}, ${clientId}, ${str(c.data.name, 200)}, ${contact ? contactId : null}, ${contactName}, ${phone})
    RETURNING id`;
  return json({ id: r.id });
});

export const PUT = handler(async (request) => {
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const body = await request.json().catch(() => ({}));
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) return json({ error: 'Onbekend gesprek.' }, 400);
  const [row] = await db`SELECT username FROM call_log WHERE id = ${id}`;
  if (!row || (row.username !== user.username && !isAdmin(user))) return json({ error: 'Dit gesprek bestaat niet.' }, 404);

  if (body.callbackDone === true) {
    await db`UPDATE call_log SET callback_done = true WHERE id = ${id}`;
    return json({ ok: true });
  }
  if (body.outcome === 'Niet gebeld') {
    await db`DELETE FROM call_log WHERE id = ${id}`;
    return json({ ok: true });
  }
  if (!OUTCOMES.includes(body.outcome)) return json({ error: 'Kies een uitkomst.' }, 400);
  const callback = body.outcome === 'Terugbellen' && DAY_RE.test(String(body.callback || '')) ? body.callback : null;
  if (body.outcome === 'Terugbellen' && !callback) return json({ error: 'Kies wanneer je terugbelt.' }, 400);
  await db`
    UPDATE call_log SET outcome = ${body.outcome}, note = ${str(body.note, MAX_NOTE)}, callback = ${callback},
      callback_done = false, answered_at = now()
    WHERE id = ${id}`;
  // Teruggebeld: eerdere terugbelacties voor deze klant zijn daarmee afgehandeld.
  await db`
    UPDATE call_log SET callback_done = true
    WHERE id <> ${id} AND outcome = 'Terugbellen' AND NOT callback_done
      AND client_id = (SELECT client_id FROM call_log WHERE id = ${id})`;
  return json({ ok: true });
});
