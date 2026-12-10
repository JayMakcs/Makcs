// Voorraad van Iron Tools (nu alleen de lokale voorraad). Gebruikt door de Scanner (telefoon) en Voorraad → Lokaal.
//   GET  ?code=…                       → { item | null }  (een gescande code opzoeken)
//   GET  [?q=…]                        → { items }        (de hele lokale voorraad, of zoeken op naam/code)
//   POST { action: 'create', code, name, qty? }   → nieuw product (eventueel meteen met een aantal)
//   POST { action: 'move', id, delta }            → aantal erbij (+) of eraf (−); nooit onder nul
// Elke wijziging wordt vastgelegd in stock_moves (wie, wanneer, hoeveel).
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { MODULES } from '../../public/js/roles.js';

const MODULE = 'irontools';
const LOCATION = 'lokaal';
const ROLES = MODULES[MODULE].roles; // beheerder + irontools
const MAX_DELTA = 100000;
const cleanCode = (c) => String(c || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
const shape = (r) => ({
  id: r.id, code: r.code, name: r.name, qty: r.qty,
  updatedBy: r.updated_by || '', updatedAt: r.updated_at ? new Date(r.updated_at).getTime() : null,
});

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ROLES);
  if (error) return error;
  const p = new URL(request.url).searchParams;
  if (p.has('code')) {
    const code = cleanCode(p.get('code'));
    if (!code) return json({ item: null });
    const [row] = await db`SELECT * FROM stock_items WHERE module = ${MODULE} AND location = ${LOCATION} AND code = ${code}`;
    return json({ item: row ? shape(row) : null });
  }
  const q = String(p.get('q') || '').trim().toLowerCase().slice(0, 60);
  const like = `%${q.replace(/[%_\\]/g, '')}%`;
  const rows = q
    ? await db`SELECT * FROM stock_items WHERE module = ${MODULE} AND location = ${LOCATION} AND (lower(name) LIKE ${like} OR lower(code) LIKE ${like}) ORDER BY lower(name) LIMIT 500`
    : await db`SELECT * FROM stock_items WHERE module = ${MODULE} AND location = ${LOCATION} ORDER BY lower(name) LIMIT 500`;
  return json({ items: rows.map(shape) });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, ROLES);
  if (error) return error;
  const body = await request.json().catch(() => ({}));

  if (body.action === 'create') {
    const code = cleanCode(body.code);
    const name = String(body.name || '').trim().slice(0, 120);
    const qty = body.qty === undefined ? 0 : Number(body.qty);
    if (!code) return json({ error: 'Er is geen code gescand.' }, 400);
    if (!name) return json({ error: 'Geef het product een naam.' }, 400);
    if (!Number.isInteger(qty) || qty < 0 || qty > MAX_DELTA) return json({ error: 'Vul een geldig aantal in.' }, 400);
    const item = await db.begin(async (tx) => {
      const [row] = await tx`
        INSERT INTO stock_items (module, location, code, name, qty, updated_by)
        VALUES (${MODULE}, ${LOCATION}, ${code}, ${name}, ${qty}, ${user.name})
        ON CONFLICT (module, location, code) DO NOTHING RETURNING *`;
      if (row && qty > 0) await tx`INSERT INTO stock_moves (item_id, delta, qty_after, by_name) VALUES (${row.id}, ${qty}, ${qty}, ${user.name})`;
      return row;
    });
    if (!item) return json({ error: 'Deze code staat al in de voorraad.' }, 409);
    return json({ item: shape(item) }, 201);
  }

  if (body.action === 'move') {
    const delta = Number(body.delta);
    if (!Number.isInteger(body.id) || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_DELTA) {
      return json({ error: 'Vul een geldig aantal in.' }, 400);
    }
    const result = await db.begin(async (tx) => {
      const [cur] = await tx`SELECT * FROM stock_items WHERE id = ${body.id} AND module = ${MODULE} AND location = ${LOCATION} FOR UPDATE`;
      if (!cur) return { status: 404 };
      if (cur.qty + delta < 0) return { status: 409, qty: cur.qty };
      const [row] = await tx`UPDATE stock_items SET qty = qty + ${delta}, updated_by = ${user.name}, updated_at = now() WHERE id = ${cur.id} RETURNING *`;
      await tx`INSERT INTO stock_moves (item_id, delta, qty_after, by_name) VALUES (${row.id}, ${delta}, ${row.qty}, ${user.name})`;
      return { row };
    });
    if (result.status === 404) return json({ error: 'Dit product staat niet (meer) in de voorraad.' }, 404);
    if (result.status === 409) return json({ error: `Er ${result.qty === 1 ? 'is' : 'zijn'} er maar ${result.qty} op voorraad.` }, 409);
    return json({ item: shape(result.row) });
  }

  return json({ error: 'Ongeldige aanvraag.' }, 400);
});
