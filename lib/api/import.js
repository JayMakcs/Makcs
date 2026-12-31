// Eenmalig overzetten van kandidaten en klanten (uit Zoho Recruit of de Recruitment Hub), alleen beheerders.
// Bestaat iets al (zelfde id), dan wordt het overgeslagen; je kunt de import dus veilig opnieuw draaien.
//   POST /api/import  { type: 'candidates' | 'clients', items: [...] }          → records (JSON)
//   POST /api/import?file=<id>&owner=candidates&ownerId=<id>&name=<naam>   → één bestand (body = bestand)
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { encBytes, sealFields, CANDIDATE_FIELDS } from '../crypt.js';
import { IMPORT_TABLES } from '../records.js';
import { TYPES, MAX_FILE, validId, cleanName } from './files.js';

const SOURCES = ['Zoho Recruit', 'Recruitment Hub'];
const sourceOf = (s) => (SOURCES.includes(s) ? s : SOURCES[0]);
const MAX_ITEMS = 1000;
const MAX_CONTACTS = 8; // zelfde grens als op de klantpagina

// Bestaande klant: contactpersonen uit de import aanvullen, zonder iets te overschrijven wat er al staat.
// Zelfde contactpersoon (zelfde id): alleen ontbrekende velden erbij. Nieuwe: toevoegen (tot het maximum).
function mergeContacts(existing, incoming) {
  const list = (Array.isArray(existing) ? existing : []).map((c) => ({ ...c }));
  let changed = 0;
  for (const c of Array.isArray(incoming) ? incoming : []) {
    if (!c || typeof c !== 'object' || !c.id) continue;
    const cur = list.find((x) => x.id === c.id);
    if (cur) {
      for (const [k, v] of Object.entries(c)) {
        if (!(k in cur)) { cur[k] = v; changed++; }
      }
    } else if (list.length < MAX_CONTACTS) {
      list.push({ ...c, primary: list.some((x) => x.primary) ? false : !!c.primary });
      changed++;
    }
  }
  return changed ? list : null;
}
const RESERVED = ['id', 'at', 'by', 'byName', 'updatedAt'];

// Contactpersonen weghalen die in de import als "verwijderen" staan: [{ client, contact }].
// Was het de primaire contactpersoon, dan wordt de eerstvolgende bij die klant primair.
async function removeContacts(db, items) {
  if (!Array.isArray(items) || items.length > MAX_ITEMS) return json({ error: 'Ongeldig importbestand.' }, 400);
  let removed = 0;
  await db.begin(async (tx) => {
    for (const it of items) {
      if (!it || !validId(it.client) || typeof it.contact !== 'string') continue;
      const [cur] = await tx`SELECT data FROM clients WHERE id = ${it.client} FOR UPDATE`;
      const list = cur && Array.isArray(cur.data.contacts) ? cur.data.contacts : [];
      const gone = list.find((c) => c && c.id === it.contact);
      if (!gone) continue;
      const rest = list.filter((c) => c !== gone).map((c) => ({ ...c }));
      if (gone.primary && rest.length && !rest.some((c) => c.primary)) rest[0].primary = true;
      await tx`UPDATE clients SET data = data || ${tx.json({ contacts: rest })}, updated_at = now() WHERE id = ${it.client}`;
      removed++;
    }
  });
  return json({ removed });
}

async function importRecords(db, body) {
  if (!IMPORT_TABLES.includes(body.type) || !Array.isArray(body.items) || body.items.length > MAX_ITEMS) {
    return json({ error: 'Ongeldig importbestand.' }, 400);
  }
  let added = 0;
  let skipped = 0;
  let updated = 0;
  await db.begin(async (tx) => {
    for (const item of body.items) {
      if (!item || typeof item !== 'object' || !validId(item.id)) { skipped++; continue; }
      const data = { ...item };
      for (const k of RESERVED) delete data[k];
      const at = Number(item.at) > 0 ? new Date(Number(item.at)) : new Date();
      const rows = await tx`
        INSERT INTO ${tx(body.type)} (id, data, created_by, created_at, updated_at)
        VALUES (${item.id}, ${tx.json(body.type === 'candidates' ? sealFields(data, CANDIDATE_FIELDS) : data)}, ${sourceOf(body.source)}, ${at}, ${at})
        ON CONFLICT (id) DO NOTHING RETURNING id`;
      if (rows.length) { added++; continue; }
      if (body.type === 'clients' && Array.isArray(data.contacts) && data.contacts.length) {
        const [cur] = await tx`SELECT data FROM clients WHERE id = ${item.id} FOR UPDATE`;
        const merged = cur && mergeContacts(cur.data.contacts, data.contacts);
        if (merged) {
          await tx`UPDATE clients SET data = data || ${tx.json({ contacts: merged })}, updated_at = now() WHERE id = ${item.id}`;
          updated++;
          continue;
        }
      }
      skipped++;
    }
  });
  return json({ added, skipped, updated });
}

async function importFile(db, request, url) {
  const mime = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const id = url.searchParams.get('file');
  const owner = url.searchParams.get('owner');
  const ownerId = url.searchParams.get('ownerId');
  if (!TYPES[mime] || !validId(id) || !IMPORT_TABLES.includes(owner) || !validId(ownerId)) {
    return json({ error: 'Ongeldig bestand in de import.' }, 400);
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_FILE) return json({ error: 'Bestand is leeg of groter dan 4 MB.' }, 413);
  if (!TYPES[mime](bytes)) return json({ error: 'Dit bestand is geen geldige foto of pdf.' }, 400);
  const name = cleanName(url.searchParams.get('name'), mime);
  const rows = await db`
    INSERT INTO files (id, owner_type, owner_id, name, mime, size, bytes, created_by)
    VALUES (${id}, ${owner}, ${ownerId}, ${name}, ${mime}, ${bytes.length}, ${encBytes(bytes)}, ${sourceOf(url.searchParams.get('source'))})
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
  if (body.type === 'removeContacts') return removeContacts(db, body.items);
  return importRecords(db, body);
});
