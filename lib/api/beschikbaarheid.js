// Beschikbaarheid nabellen (rol Zaterdag, en beheerders/medewerkers).
// Deze route geeft van een kandidaat ALLEEN naam, telefoonnummer en beschikbaarheid door; de rest van het profiel
// blijft gewoon in de database staan maar komt hier nooit mee (verborgen, niet verwijderd).
//   GET → { items: [{ id, first, last, mobile, available, notice, availCheck }] }
//   PUT { id, result: 'bijgewerkt', available, notice }  → beschikbaarheid bijwerken
//   PUT { id, result: 'niet-bereikt' }                   → alleen noteren dat er gebeld is
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';

export const AVAIL_ROLES = ['beheerder', 'medewerker', 'zaterdag'];
const NOTICE = [0, 7, 14, 21, 30, 60];
const RESULTS = ['bijgewerkt', 'niet-bereikt'];

const shape = (r) => {
  const d = r.data || {};
  const check = d.availCheck && typeof d.availCheck === 'object' ? d.availCheck : null;
  return {
    id: r.id,
    first: d.first || '',
    last: d.last || '',
    mobile: d.mobile || d.phone || '',
    available: d.available || '',
    notice: d.notice === 13 ? 14 : (d.notice ?? null),
    availCheck: check ? { at: check.at || '', by: check.by || '', result: check.result || '' } : null,
  };
};

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, AVAIL_ROLES);
  if (error) return error;
  const rows = await db`SELECT id, data FROM candidates ORDER BY created_at DESC, id LIMIT 5000`;
  return json({ items: rows.map(shape) });
});

export const PUT = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, AVAIL_ROLES);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  if (typeof b.id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(b.id) || !RESULTS.includes(b.result)) return json({ error: 'Ongeldige gegevens.' }, 400);
  const patch = { availCheck: { at: new Date().toISOString(), by: user.name, result: b.result } };
  if (b.result === 'bijgewerkt') {
    const av = String(b.available ?? '').trim();
    if (av && (!/^\d{4}-\d{2}-\d{2}$/.test(av) || Number.isNaN(Date.parse(av)))) return json({ error: 'Kies een geldige datum.' }, 400);
    if (!av) return json({ error: 'Kies vanaf wanneer de kandidaat kan beginnen.' }, 400);
    const n = b.notice === '' || b.notice == null ? null : Number(b.notice);
    if (n !== null && !NOTICE.includes(n)) return json({ error: 'Kies een geldige opzegtermijn.' }, 400);
    patch.available = av;
    patch.notice = n;
  }
  const [row] = await db`
    UPDATE candidates SET data = data || ${db.json(patch)}, updated_at = now()
    WHERE id = ${b.id} RETURNING id, data`;
  if (!row) return json({ error: 'Deze kandidaat bestaat niet (meer).' }, 404);
  return json({ item: shape(row) });
});
