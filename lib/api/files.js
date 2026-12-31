// Bestanden bij een kandidaat of klant (foto's en pdf's van documenten) en afbeeldingen bij een klaargezet social-mediabericht
// (owner=social_posts, alleen afbeeldingen), alleen voor beheerder en medewerker.
//   POST   /api/files?owner=candidates&id=<id>&name=<naam>  → bestand uploaden; de body is het bestand zelf
//                                                             (content-type = soort bestand, maximaal 4 MB)
//   GET    /api/files?id=<id>[&download=1]                  → bestand bekijken of downloaden
//   DELETE /api/files  { id }                               → bestand verwijderen
import { randomUUID } from 'node:crypto';
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { encBytes, decBytes } from '../crypt.js';
import { RECORD_ROLES, FILE_TABLES } from '../records.js';

// Vercel neemt maximaal 4,5 MB per aanvraag aan; 4 MB laat ruimte over.
export const MAX_FILE = 4 * 1024 * 1024;
const TOO_BIG = 'Dit bestand is te groot. Het maximum is 4 MB. Verklein de foto of pdf en probeer het opnieuw.';

// Toegestane soorten, met hoe het begin van het bestand eruitziet (zo kan er niets anders binnenkomen).
export const TYPES = {
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/gif': (b) => b.subarray(0, 4).toString('latin1') === 'GIF8',
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

export const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id);
const kindOf = (mime) => (mime === 'application/pdf' ? 'pdf' : 'img');

export function cleanName(name, mime) {
  const n = String(name || '').replace(/[\u0000-\u001f\u007f/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  return n || `bestand.${mime.split('/')[1]}`;
}

export const POST = handler(async (request) => {
  const mime = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!TYPES[mime]) return json({ error: 'Alleen jpg, png, webp, gif en pdf zijn toegestaan.' }, 415);
  const { db, user, error } = await requireRole(request, RECORD_ROLES);
  if (error) return error;

  const url = new URL(request.url);
  const owner = url.searchParams.get('owner');
  const ownerId = url.searchParams.get('id');
  if (!FILE_TABLES.includes(owner) || !validId(ownerId)) return json({ error: 'Ongeldige aanvraag.' }, 400);
  if (owner === 'social_posts' && !mime.startsWith('image/')) return json({ error: 'Alleen jpg, png, webp en gif zijn toegestaan.' }, 415);
  if (Number(request.headers.get('content-length')) > MAX_FILE) return json({ error: TOO_BIG }, 413);

  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > MAX_FILE) return json({ error: TOO_BIG }, 413);
  if (!bytes.length) return json({ error: 'Het bestand is leeg.' }, 400);
  if (!TYPES[mime](bytes)) return json({ error: 'Dit bestand is geen geldige foto of pdf.' }, 400);

  const [exists] = await db`SELECT 1 FROM ${db(owner)} WHERE id = ${ownerId}`;
  if (!exists) return json({ error: owner === 'social_posts' ? 'Dit bericht bestaat niet (meer).' : 'Deze kandidaat bestaat niet (meer).' }, 404);

  const name = cleanName(url.searchParams.get('name'), mime);
  const [row] = await db`
    INSERT INTO files (id, owner_type, owner_id, name, mime, size, bytes, created_by)
    VALUES (${randomUUID()}, ${owner}, ${ownerId}, ${name}, ${mime}, ${bytes.length}, ${encBytes(bytes)}, ${user.name})
    RETURNING id, name, mime, size, created_at`;
  return json({ file: { id: row.id, name: row.name, kind: kindOf(row.mime), size: row.size, at: new Date(row.created_at).getTime() } }, 201);
});

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, RECORD_ROLES);
  if (error) return error;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  if (!validId(id)) return json({ error: 'Ongeldige aanvraag.' }, 400);

  // Een bestand verandert nooit (nieuw bestand = nieuw id), dus het id is een goede ETag.
  const etag = `"${id}"`;
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { etag, 'cache-control': 'private, no-cache' } });
  }
  const [row] = await db`SELECT name, mime, size, bytes FROM files WHERE id = ${id}`;
  if (!row) return json({ error: 'Dit bestand bestaat niet (meer).' }, 404);

  const bytes = decBytes(row.bytes); // documenten staan versleuteld in de database (lib/crypt.js)
  const disposition = url.searchParams.get('download') ? 'attachment' : 'inline';
  const ascii = row.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return new Response(bytes, {
    headers: {
      'content-type': row.mime,
      'content-length': String(bytes.length),
      'content-disposition': `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      'cache-control': 'private, no-cache',
      etag,
    },
  });
});

export const DELETE = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, RECORD_ROLES);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  if (!validId(body.id)) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const rows = await db`DELETE FROM files WHERE id = ${body.id} RETURNING id`;
  if (!rows.length) return json({ error: 'Dit bestand bestaat niet (meer).' }, 404);
  return json({ deleted: body.id });
});
