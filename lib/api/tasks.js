// Taken op de startpagina van Iron Tools: beheerders en mensen met de rol Iron Tools geven elkaar (of zichzelf) taken.
// Elke taak hoort bij een module (kolom module); nu alleen 'irontools'.
//   GET                          → { mine: taken voor mij, given: taken die ik aan anderen gaf, people: collega's }
//                                   (afgeronde taken blijven nog 3 dagen zichtbaar)
//   POST   { title, assignee, due? }   → nieuwe taak
//   PUT    { id, done: true|false }    → afvinken of terugzetten (wie de taak kreeg of gaf)
//   DELETE { id, confirm: true }       → weghalen (wie de taak gaf, of een beheerder)
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';

import { MODULES } from '../../public/js/roles.js';

const MODULE = 'irontools';
const STAFF = MODULES[MODULE].roles; // beheerder + irontools
const MAX_TITLE = 200;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLS = "id, title, assignee, assignee_name, created_by, creator_name, to_char(due, 'YYYY-MM-DD') AS due, done_at, created_at";
const shape = (r) => ({
  id: r.id, title: r.title, assignee: r.assignee, assigneeName: r.assignee_name || r.assignee,
  by: r.created_by, byName: r.creator_name || r.created_by, due: r.due || '',
  done: Boolean(r.done_at), doneAt: r.done_at ? new Date(r.done_at).getTime() : null, at: new Date(r.created_at).getTime(),
});

export const GET = handler(async (request) => {
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const rows = await db.unsafe(
    `SELECT ${COLS} FROM tasks
     WHERE module = $2 AND (assignee = $1 OR created_by = $1) AND (done_at IS NULL OR done_at > now() - interval '3 days')
     ORDER BY done_at IS NOT NULL, due IS NULL, due, created_at DESC LIMIT 200`, [user.username, MODULE]);
  const people = await db`SELECT username, name FROM users WHERE role IN ${db(STAFF)} ORDER BY name`;
  const tasks = rows.map(shape);
  return json({
    mine: tasks.filter((t) => t.assignee === user.username),
    given: tasks.filter((t) => t.by === user.username && t.assignee !== user.username),
    people: people.map((u) => ({ username: u.username, name: u.name })),
  });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  const title = String(body.title || '').trim();
  if (!title) return json({ error: 'Schrijf eerst wat er moet gebeuren.' }, 400);
  if (title.length > MAX_TITLE) return json({ error: `Een taak mag maximaal ${MAX_TITLE} tekens zijn.` }, 400);
  const due = body.due ? String(body.due) : null;
  if (due && !DAY_RE.test(due)) return json({ error: 'Kies een geldige datum.' }, 400);
  const assignee = String(body.assignee || user.username);
  const [to] = await db`SELECT username, name FROM users WHERE username = ${assignee} AND role IN ${db(STAFF)}`;
  if (!to) return json({ error: 'Kies een collega.' }, 400);
  const [row] = await db.unsafe(
    `INSERT INTO tasks (title, assignee, assignee_name, created_by, creator_name, due, module) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS}`,
    [title, to.username, to.name, user.username, user.name, due, MODULE]);
  return json({ task: shape(row) }, 201);
});

export const PUT = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  if (!Number.isInteger(body.id) || typeof body.done !== 'boolean') return json({ error: 'Ongeldige aanvraag.' }, 400);
  const rows = body.done
    ? await db`UPDATE tasks SET done_at = now(), done_by = ${user.username} WHERE id = ${body.id} AND module = ${MODULE} AND (assignee = ${user.username} OR created_by = ${user.username}) RETURNING id`
    : await db`UPDATE tasks SET done_at = NULL, done_by = NULL WHERE id = ${body.id} AND module = ${MODULE} AND (assignee = ${user.username} OR created_by = ${user.username}) RETURNING id`;
  if (!rows.length) return json({ error: 'Deze taak bestaat niet (meer).' }, 404);
  return json({ ok: true });
});

export const DELETE = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  if (!Number.isInteger(body.id) || body.confirm !== true) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const rows = user.role === 'beheerder'
    ? await db`DELETE FROM tasks WHERE id = ${body.id} AND module = ${MODULE} RETURNING id`
    : await db`DELETE FROM tasks WHERE id = ${body.id} AND module = ${MODULE} AND created_by = ${user.username} RETURNING id`;
  if (!rows.length) return json({ error: 'Alleen wie de taak gaf kan hem weghalen.' }, 403);
  return json({ ok: true });
});
