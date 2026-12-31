// Gedeelde server-API voor kandidaten, klanten, aanvragen en klaargezette social-mediaberichten (alleen beheerder en medewerker).
// Elk record is één JSON-object in de kolom "data"; de browser bepaalt de velden (zoals in de Recruitment Hub).
//   GET    → { items: [...] } (nieuwste eerst)
//   POST   → nieuw record: { data }
//   PUT    → velden bijwerken: { id, data } (alleen de meegestuurde velden veranderen)
//   DELETE → verwijderen: { id, confirm: true } (ook de bijbehorende bestanden)
import { randomUUID } from 'node:crypto';
import { requireRole } from './guard.js';
import { json, isJsonRequest, handler } from './http.js';
import { sealFields, openFields, CANDIDATE_FIELDS } from './crypt.js';

// Werving, verkoop, kanalen en bestanden: beheerders en medewerkers (zie public/js/roles.js).
export const RECORD_ROLES = ['beheerder', 'medewerker'];
export const RECORD_TABLES = ['candidates', 'clients', 'requests', 'social_posts'];
// Bestanden horen bij kandidaten, klanten en social-mediaberichten (afbeeldingen); de import alleen bij kandidaten en klanten.
export const FILE_TABLES = ['candidates', 'clients', 'social_posts'];
export const IMPORT_TABLES = ['candidates', 'clients'];

const MAX_BYTES = 512 * 1024; // ruim genoeg voor één kandidaat, klant of aanvraag
// Deze velden zet de server zelf; wat de browser stuurt wordt genegeerd.
const RESERVED = ['id', 'at', 'byName', 'updatedAt'];

// Kandidaten: geboortedatum en woonadres staan versleuteld in de database (lib/crypt.js).
const SEALED = { candidates: CANDIDATE_FIELDS };
const seal = (table, data) => (SEALED[table] ? sealFields(data, SEALED[table]) : data);
const shape = (r, table) => ({
  ...(SEALED[table] ? openFields(r.data, SEALED[table]) : r.data),
  id: r.id,
  at: new Date(r.created_at).getTime(),
  updatedAt: new Date(r.updated_at).getTime(),
  byName: r.created_by || '',
});

// Alleen een gewoon object met velden, niet te groot.
function cleanData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = { ...value };
  for (const k of RESERVED) delete data[k];
  if (Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) return null;
  return data;
}

const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id);

export function recordsApi(table, label) {
  if (!RECORD_TABLES.includes(table)) throw new Error(`Onbekende tabel: ${table}`);
  const notFound = () => json({ error: `Deze ${label} bestaat niet (meer).` }, 404);

  const GET = handler(async (request) => {
    const { db, error } = await requireRole(request, RECORD_ROLES);
    if (error) return error;
    const rows = await db`SELECT * FROM ${db(table)} ORDER BY created_at DESC, id LIMIT 5000`;
    return json({ items: rows.map((r) => shape(r, table)) });
  });

  const POST = handler(async (request) => {
    if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
    const { db, user, error } = await requireRole(request, RECORD_ROLES);
    if (error) return error;
    const body = await request.json().catch(() => ({}));
    const data = cleanData(body.data);
    if (!data) return json({ error: 'Ongeldige gegevens.' }, 400);
    const [row] = await db`
      INSERT INTO ${db(table)} (id, data, created_by)
      VALUES (${randomUUID()}, ${db.json(seal(table, data))}, ${user.name})
      RETURNING *`;
    return json({ item: shape(row, table) }, 201);
  });

  const PUT = handler(async (request) => {
    if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
    const { db, error } = await requireRole(request, RECORD_ROLES);
    if (error) return error;
    const body = await request.json().catch(() => ({}));
    const data = cleanData(body.data);
    if (!validId(body.id) || !data) return json({ error: 'Ongeldige gegevens.' }, 400);
    // || voegt de velden samen: wat niet is meegestuurd blijft staan. Wordt het geheel te groot, dan verandert er niets.
    const patch = db.json(seal(table, data));
    const [row] = await db`
      UPDATE ${db(table)} SET data = data || ${patch}, updated_at = now()
      WHERE id = ${body.id} AND octet_length((data || ${patch})::text) <= ${MAX_BYTES}
      RETURNING *`;
    if (row) return json({ item: shape(row, table) });
    const [exists] = await db`SELECT 1 FROM ${db(table)} WHERE id = ${body.id}`;
    if (!exists) return notFound();
    return json({ error: 'Dit record wordt te groot. Verwijder eerst wat gegevens.' }, 400);
  });

  const DELETE = handler(async (request) => {
    if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
    const { db, error } = await requireRole(request, RECORD_ROLES);
    if (error) return error;
    const body = await request.json().catch(() => ({}));
    if (!validId(body.id)) return json({ error: 'Ongeldige gegevens.' }, 400);
    if (body.confirm !== true) return json({ error: `Bevestig eerst dat je deze ${label} wilt verwijderen.` }, 400);
    const deleted = await db.begin(async (tx) => {
      const rows = await tx`DELETE FROM ${tx(table)} WHERE id = ${body.id} RETURNING id`;
      if (rows.length) await tx`DELETE FROM files WHERE owner_type = ${table} AND owner_id = ${body.id}`;
      return rows.length;
    });
    if (!deleted) return notFound();
    return json({ deleted: body.id });
  });

  return { GET, POST, PUT, DELETE };
}
