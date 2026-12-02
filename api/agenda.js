// Agenda: afspraken per dag (beheerder en medewerker).
//   GET    ?day=YYYY-MM-DD[&top=3]  → afspraken van die dag; met top: alleen de belangrijkste (eerst belangrijk, dan op tijd)
//   POST   { day, time?, title, important? }
//   DELETE { id, confirm: true }
import { requireRole } from '../lib/guard.js';
import { json, isJsonRequest, handler } from '../lib/http.js';

const STAFF = ['beheerder', 'medewerker'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const shape = (r) => ({ id: r.id, day: r.day, time: r.start_time || '', title: r.title, important: r.important, by: r.created_by || '' });

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, STAFF);
  if (error) return error;
  const url = new URL(request.url);
  const day = url.searchParams.get('day');
  if (!DAY_RE.test(day || '')) return json({ error: 'Ongeldige datum.' }, 400);
  const top = Math.min(Math.max(parseInt(url.searchParams.get('top'), 10) || 100, 1), 100);
  const rows = await db`
    SELECT id, to_char(day, 'YYYY-MM-DD') AS day, start_time, title, important, created_by FROM agenda
    WHERE day = ${day}
    ORDER BY important DESC, start_time NULLS LAST, id
    LIMIT ${top}`;
  const [{ total }] = await db`SELECT count(*)::int AS total FROM agenda WHERE day = ${day}`;
  return json({ items: rows.map(shape), total });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  const title = String(body.title || '').trim().slice(0, 200);
  const time = String(body.time || '').trim();
  if (!DAY_RE.test(String(body.day || ''))) return json({ error: 'Ongeldige datum.' }, 400);
  if (!title) return json({ error: 'Geef de afspraak een omschrijving.' }, 400);
  if (time && !TIME_RE.test(time)) return json({ error: 'Vul een tijd in als 09:30.' }, 400);
  const [row] = await db`
    INSERT INTO agenda (day, start_time, title, important, created_by)
    VALUES (${body.day}, ${time || null}, ${title}, ${body.important === true}, ${user.name})
    RETURNING id, to_char(day, 'YYYY-MM-DD') AS day, start_time, title, important, created_by`;
  return json({ item: shape(row) }, 201);
});

export const DELETE = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, STAFF);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  if (!Number.isInteger(body.id) || body.confirm !== true) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const rows = await db`DELETE FROM agenda WHERE id = ${body.id} RETURNING id`;
  if (!rows.length) return json({ error: 'Deze afspraak bestaat niet (meer).' }, 404);
  return json({ deleted: body.id });
});
