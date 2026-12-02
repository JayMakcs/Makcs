// Notities op de startpagina.
//   GET    → alle notities (iedereen die is ingelogd)
//   POST   { text }          → nieuwe notitie (alleen beheerders)
//   DELETE { id, confirm }   → notitie weghalen (alleen beheerders)
import { requireRole } from '../lib/guard.js';
import { json, isJsonRequest, handler } from '../lib/http.js';
import { ROLE_NAMES } from '../public/js/roles.js';

const MAX_TEXT = 1000;
const shape = (r) => ({ id: r.id, text: r.text, author: r.author, at: new Date(r.created_at).getTime() });

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ROLE_NAMES);
  if (error) return error;
  const rows = await db`SELECT * FROM notes ORDER BY created_at DESC, id DESC LIMIT 50`;
  return json({ notes: rows.map(shape) });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, ['beheerder']);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  const text = String(body.text || '').trim();
  if (!text) return json({ error: 'Schrijf eerst een notitie.' }, 400);
  if (text.length > MAX_TEXT) return json({ error: `Een notitie mag maximaal ${MAX_TEXT} tekens zijn.` }, 400);
  const [row] = await db`INSERT INTO notes (text, author) VALUES (${text}, ${user.name}) RETURNING *`;
  return json({ note: shape(row) }, 201);
});

export const DELETE = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, ['beheerder']);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  if (!Number.isInteger(body.id) || body.confirm !== true) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const rows = await db`DELETE FROM notes WHERE id = ${body.id} RETURNING id`;
  if (!rows.length) return json({ error: 'Deze notitie bestaat niet (meer).' }, 404);
  return json({ deleted: body.id });
});
