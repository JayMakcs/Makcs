// Eenmalig overzetten van kandidaten en klanten (uit Zoho Recruit of de Recruitment Hub), alleen beheerders.
// Bestaat iets al (zelfde id), dan wordt het overgeslagen; je kunt de import dus veilig opnieuw draaien.
//   POST /api/import  { type: 'candidates' | 'clients', items: [...] }          → records (JSON)
//   POST /api/import?file=<id>&owner=candidates&ownerId=<id>&name=<naam>   → één bestand (body = bestand)
import { requireRole } from '../lib/guard.js';
import { json, isJsonRequest, handler } from '../lib/http.js';
import { RECORD_TABLES } from '../lib/records.js';
import { TYPES, MAX_FILE, validId, cleanName } from './files.js';

const SOURCES = ['Zoho Recruit', 'Recruitment Hub'];
const sourceOf = (s) => (SOURCES.includes(s) ? s : SOURCES[0]);
const MAX_ITEMS = 1000;
const RESERVED = ['id', 'at', 'by', 'byName', 'updatedAt'];

async function importRecords(db, body) {
  if (!RECORD_TABLES.includes(body.type) || !Array.isArray(body.items) || body.items.length > MAX_ITEMS) {
    return json({ error: 'Ongeldig importbestand.' }, 400);
  }
  let added = 0;
  let skipped = 0;
  await db.begin(async (tx) => {
    for (const item of body.items) {
      if (!item || typeof item !== 'object' || !validId(item.id)) { skipped++; continue; }
      const data = { ...item };
      for (const k of RESERVED) delete data[k];
      const at = Number(item.at) > 0 ? new Date(Number(item.at)) : new Date();
      const rows = await tx`
        INSERT INTO ${tx(body.type)} (id, data, created_by, created_at, updated_at)
        VALUES (${item.id}, ${tx.json(data)}, ${sourceOf(body.source)}, ${at}, ${at})
        ON CONFLICT (id) DO NOTHING RETURNING id`;
      if (rows.length) added++; else skipped++;
    }
  });
  return json({ added, skipped });
}

async function importFile(db, request, url) {
  const mime = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const id = url.searchParams.get('file');
  const owner = url.searchParams.get('owner');
  const ownerId = url.searchParams.get('ownerId');
  if (!TYPES[mime] || !validId(id) || !RECORD_TABLES.includes(owner) || !validId(ownerId)) {
    return json({ error: 'Ongeldig bestand in de import.' }, 400);
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_FILE) return json({ error: 'Bestand is leeg of groter dan 4 MB.' }, 413);
  if (!TYPES[mime](bytes)) return json({ error: 'Dit bestand is geen geldige foto of pdf.' }, 400);
  const name = cleanName(url.searchParams.get('name'), mime);
  const rows = await db`
    INSERT INTO files (id, owner_type, owner_id, name, mime, size, bytes, created_by)
    VALUES (${id}, ${owner}, ${ownerId}, ${name}, ${mime}, ${bytes.length}, ${bytes}, ${sourceOf(url.searchParams.get('source'))})
    ON CONFLICT (id) DO NOTHING RETURNING id`;
  return json({ added: rows.length, skipped: rows.length ? 0 : 1 });
}

export const POST = handler(async (request) => {
  const { db, error } = await requireRole(request, ['beheerder']);
  if (error) return error;
  const url = new URL(request.url);
  if (url.searchParams.has('file')) return importFile(db, request, url);
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'Ongeldig importbestand.' }, 400);
  return importRecords(db, body);
});
