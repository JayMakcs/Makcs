// Voorraad van Iron Tools (nu alleen de lokale voorraad). Gebruikt door de Scanner (telefoon), Voorraad → Lokaal en Voorraad → Streepjescodes.
//   GET  ?code=…                       → { item | null, label | null }  (een gescande code opzoeken; label = vrije sticker uit onze eigen map)
//   GET  ?view=codes                   → { codes, free, used }          (alle eigen sticker-codes, met het gekoppelde product)
//   GET  [?q=…]                        → { items }                      (de hele lokale voorraad, of zoeken op naam/code)
//   GET  ?id=…                         → { item, serial, moves }        (productkaart: alles van één product, laatste wijzigingen)
//   GET  ?photo=…                      → de productfoto (JPEG)
//   create en label nemen optioneel photo mee (data:image/jpeg;base64,…): de foto van het etiket wordt de productfoto.
//   POST { action: 'create', code, name, size?, qty? } → nieuw product; een sticker-code is daarmee gekoppeld (niet meer vrij)
//   POST { action: 'move', id, delta }                  → aantal erbij (+) of eraf (−); nooit onder nul
//   POST { action: 'count', id, qty }                   → geteld: het aantal wordt precies dit
//   POST { action: 'codes', count }                     → nieuwe sticker-codes maken (volgende volgnummers)
//   POST { action: 'label', name, size?, qty?, force? } → nieuw product (foto in de Scanner, of handmatig in Voorraad → Lokaal):
//        krijgt de eerstvolgende vrije sticker-code; met qty is het meteen geteld.
//        Staat er al een product met dezelfde naam en maat, dan { match } (niets aangemaakt), tenzij force.
//   POST { action: 'edit', id, name, size? }            → naam en maat van een product aanpassen
// Elke wijziging van een aantal wordt vastgelegd in stock_moves (wie, wanneer, hoeveel, tellen of erbij/eraf).
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { MODULES } from '../../public/js/roles.js';
import { labelCode } from '../../public/js/ean13.js';

const MODULE = 'irontools';
const LOCATION = 'lokaal';
const ROLES = MODULES[MODULE].roles; // beheerder + irontools
const MAX_DELTA = 100000;
const MAX_NEW_CODES = 1000;
const cleanCode = (c) => String(c || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
const cleanText = (t, max) => String(t || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const ms = (t) => (t ? new Date(t).getTime() : null);
const shape = (r) => ({
  id: r.id, code: r.code, name: r.name, size: r.size || '', qty: r.qty,
  updatedBy: r.updated_by || '', updatedAt: ms(r.updated_at),
  countedBy: r.counted_by || '', countedAt: ms(r.counted_at),
});

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ROLES);
  if (error) return error;
  const p = new URL(request.url).searchParams;
  if (p.has('photo')) {
    const id = Number(p.get('photo'));
    const [ph] = Number.isInteger(id) ? await db`
      SELECT f.mime, f.data FROM stock_photos f JOIN stock_items i ON i.id = f.item_id
      WHERE f.item_id = ${id} AND i.module = ${MODULE}` : [];
    if (!ph) return json({ error: 'Geen foto.' }, 404);
    return new Response(ph.data, { headers: { 'content-type': ph.mime, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' } });
  }
  if (p.has('id')) {
    const id = Number(p.get('id'));
    const [row] = Number.isInteger(id) ? await db`
      SELECT i.*, EXISTS (SELECT 1 FROM stock_photos f WHERE f.item_id = i.id) AS has_photo,
             extract(epoch FROM (SELECT updated_at FROM stock_photos f WHERE f.item_id = i.id))::bigint AS photo_v,
             (SELECT serial FROM stock_codes c WHERE c.module = i.module AND c.code = i.code) AS serial
      FROM stock_items i WHERE i.id = ${id} AND i.module = ${MODULE} AND i.location = ${LOCATION}` : [];
    if (!row) return json({ error: 'Dit product staat niet (meer) in de voorraad.' }, 404);
    const moves = await db`SELECT delta, qty_after, by_name, kind, at FROM stock_moves WHERE item_id = ${row.id} ORDER BY at DESC, id DESC LIMIT 10`;
    return json({
      item: { ...shape(row), hasPhoto: row.has_photo, photoVersion: row.photo_v || 0, createdAt: ms(row.created_at) },
      serial: row.serial || null,
      moves: moves.map((m) => ({ delta: m.delta, qtyAfter: m.qty_after, by: m.by_name || '', kind: m.kind, at: ms(m.at) })),
    });
  }
  if (p.has('code')) {
    const code = cleanCode(p.get('code'));
    if (!code) return json({ item: null, label: null });
    // Dezelfde UPC-streepjescode kan als 12 of als 13 cijfers (met een 0 ervoor) zijn opgeslagen: beide proberen.
    const alt = /^\d{12}$/.test(code) ? `0${code}` : /^0\d{12}$/.test(code) ? code.slice(1) : code;
    const [row] = await db`SELECT * FROM stock_items WHERE module = ${MODULE} AND location = ${LOCATION} AND code IN (${code}, ${alt}) ORDER BY (code = ${code}) DESC LIMIT 1`;
    const [label] = await db`SELECT serial FROM stock_codes WHERE module = ${MODULE} AND code = ${code}`;
    return json({ item: row ? shape(row) : null, label: label ? { serial: label.serial } : null });
  }
  if (p.get('view') === 'codes') {
    const rows = await db`
      SELECT c.code, c.serial, i.name, i.size
      FROM stock_codes c
      LEFT JOIN stock_items i ON i.module = c.module AND i.location = ${LOCATION} AND i.code = c.code
      WHERE c.module = ${MODULE}
      ORDER BY c.serial`;
    const codes = rows.map((r) => ({ code: r.code, serial: r.serial, item: r.name ? { name: r.name, size: r.size || '' } : null }));
    const used = codes.filter((c) => c.item).length;
    return json({ codes, free: codes.length - used, used });
  }
  const q = String(p.get('q') || '').trim().toLowerCase().slice(0, 60);
  const like = `%${q.replace(/[%_\\]/g, '')}%`;
  const rows = q
    ? await db`SELECT * FROM stock_items WHERE module = ${MODULE} AND location = ${LOCATION} AND (lower(name) LIKE ${like} OR lower(size) LIKE ${like} OR lower(code) LIKE ${like}) ORDER BY lower(name) LIMIT 500`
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
    const name = cleanText(body.name, 120);
    const size = cleanText(body.size, 40);
    const qty = body.qty === undefined || body.qty === null ? 0 : Number(body.qty);
    if (!code) return json({ error: 'Er is geen code gescand.' }, 400);
    if (!name) return json({ error: 'Geef het product een naam.' }, 400);
    if (!Number.isInteger(qty) || qty < 0 || qty > MAX_DELTA) return json({ error: 'Vul een geldig aantal in.' }, 400);
    const item = await db.begin(async (tx) => {
      const counted = body.qty !== undefined && body.qty !== null; // met een aantal = meteen geteld
      const [row] = await tx`
        INSERT INTO stock_items (module, location, code, name, size, qty, updated_by, counted_at, counted_by)
        VALUES (${MODULE}, ${LOCATION}, ${code}, ${name}, ${size}, ${qty}, ${user.name}, ${counted ? new Date() : null}, ${counted ? user.name : null})
        ON CONFLICT (module, location, code) DO NOTHING RETURNING *`;
      if (row && qty > 0) await tx`INSERT INTO stock_moves (item_id, delta, qty_after, by_name, kind) VALUES (${row.id}, ${qty}, ${qty}, ${user.name}, 'count')`;
      if (row) await savePhoto(tx, row.id, body.photo);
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

  if (body.action === 'count') {
    const qty = Number(body.qty);
    if (!Number.isInteger(body.id) || !Number.isInteger(qty) || qty < 0 || qty > MAX_DELTA) return json({ error: 'Vul een geldig aantal in.' }, 400);
    const result = await db.begin(async (tx) => {
      const [cur] = await tx`SELECT * FROM stock_items WHERE id = ${body.id} AND module = ${MODULE} AND location = ${LOCATION} FOR UPDATE`;
      if (!cur) return null;
      const [row] = await tx`
        UPDATE stock_items SET qty = ${qty}, updated_by = ${user.name}, updated_at = now(), counted_at = now(), counted_by = ${user.name}
        WHERE id = ${cur.id} RETURNING *`;
      await tx`INSERT INTO stock_moves (item_id, delta, qty_after, by_name, kind) VALUES (${row.id}, ${qty - cur.qty}, ${qty}, ${user.name}, 'count')`;
      return { row, before: cur.qty, first: !cur.counted_at };
    });
    if (!result) return json({ error: 'Dit product staat niet (meer) in de voorraad.' }, 404);
    return json({ item: shape(result.row), before: result.before, first: result.first });
  }

  if (body.action === 'codes') {
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_NEW_CODES) return json({ error: `Maak 1 tot ${MAX_NEW_CODES} codes tegelijk.` }, 400);
    const added = await db.begin((tx) => addCodes(tx, count));
    return json(added, 201);
  }

  if (body.action === 'edit') {
    const name = cleanText(body.name, 120);
    const size = cleanText(body.size, 40);
    if (!Number.isInteger(body.id)) return json({ error: 'Ongeldige aanvraag.' }, 400);
    if (!name) return json({ error: 'Geef het product een naam.' }, 400);
    const [row] = await db`
      UPDATE stock_items SET name = ${name}, size = ${size}, updated_by = ${user.name}, updated_at = now()
      WHERE id = ${body.id} AND module = ${MODULE} AND location = ${LOCATION} RETURNING *`;
    if (!row) return json({ error: 'Dit product staat niet (meer) in de voorraad.' }, 404);
    return json({ item: shape(row) });
  }

  if (body.action === 'label') {
    const name = cleanText(body.name, 120);
    const size = cleanText(body.size, 40);
    const counted = body.qty !== undefined && body.qty !== null;
    const qty = counted ? Number(body.qty) : 0;
    if (!name) return json({ error: 'Geef het product een naam.' }, 400);
    if (!Number.isInteger(qty) || qty < 0 || qty > MAX_DELTA) return json({ error: 'Vul een geldig aantal in.' }, 400);
    if (!body.force) {
      const key = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
      // Zelfde naam en maat, los van hoofdletters, spaties en leestekens ("Klauwhamer 500gr" = "klauwhamer · 500 gr").
      const rows = await db`SELECT * FROM stock_items WHERE module = ${MODULE} AND location = ${LOCATION}`;
      const hit = rows.find((r) => key(r.name) === key(name) && key(r.size || '') === key(size));
      if (hit) {
        const [label] = await db`SELECT serial FROM stock_codes WHERE module = ${MODULE} AND code = ${hit.code}`;
        return json({ match: shape(hit), serial: label?.serial || null });
      }
    }
    const result = await db.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext('stock_codes'))`; // twee telefoons tegelijk krijgen nooit dezelfde code
      let [free] = await tx`
        SELECT c.code, c.serial FROM stock_codes c
        WHERE c.module = ${MODULE}
          AND NOT EXISTS (SELECT 1 FROM stock_items i WHERE i.module = c.module AND i.location = ${LOCATION} AND i.code = c.code)
        ORDER BY c.serial LIMIT 1`;
      if (!free) { // map leeg: vanzelf 500 nieuwe codes erbij
        const { from } = await addCodes(tx, 500, false);
        [free] = await tx`SELECT code, serial FROM stock_codes WHERE module = ${MODULE} AND serial = ${from}`;
      }
      const [row] = await tx`
        INSERT INTO stock_items (module, location, code, name, size, qty, updated_by, counted_at, counted_by)
        VALUES (${MODULE}, ${LOCATION}, ${free.code}, ${name}, ${size}, ${qty}, ${user.name}, ${counted ? new Date() : null}, ${counted ? user.name : null})
        RETURNING *`;
      if (qty > 0) await tx`INSERT INTO stock_moves (item_id, delta, qty_after, by_name, kind) VALUES (${row.id}, ${qty}, ${qty}, ${user.name}, 'count')`;
      await savePhoto(tx, row.id, body.photo);
      return { item: shape(row), serial: free.serial };
    });
    return json(result, 201);
  }

  return json({ error: 'Ongeldige aanvraag.' }, 400);
});

// Nieuwe sticker-codes met de volgende volgnummers (binnen een transactie).
async function addCodes(tx, count, lock = true) {
  if (lock) await tx`SELECT pg_advisory_xact_lock(hashtext('stock_codes'))`; // twee keer tegelijk klikken geeft geen dubbele nummers
  const [{ max }] = await tx`SELECT coalesce(max(serial), 0)::int AS max FROM stock_codes WHERE module = ${MODULE}`;
  const rows = Array.from({ length: count }, (_, i) => ({ code: labelCode(max + 1 + i), module: MODULE, serial: max + 1 + i }));
  const res = await tx`INSERT INTO stock_codes ${tx(rows)} ON CONFLICT DO NOTHING RETURNING serial`;
  return { count: res.length, from: max + 1, to: max + count };
}

// Productfoto opslaan als die meegestuurd is: alleen JPEG, hoogstens ~1 MB. Een ongeldige foto slaan we over (het product komt er wel in).
const MAX_PHOTO = 1_000_000;
async function savePhoto(tx, itemId, dataUrl) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof dataUrl === 'string' && dataUrl.length < MAX_PHOTO * 1.4 ? dataUrl : '');
  if (!m) return;
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > MAX_PHOTO || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return;
  await tx`
    INSERT INTO stock_photos (item_id, mime, data) VALUES (${itemId}, 'image/jpeg', ${buf})
    ON CONFLICT (item_id) DO UPDATE SET data = EXCLUDED.data, mime = EXCLUDED.mime, updated_at = now()`;
}
