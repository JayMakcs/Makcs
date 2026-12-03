// Social media (Kanalen → Social media): kanalen en cijfers uit Zoho Social, alleen voor beheerder en medewerker.
// Voorlopig een momentopname (data/social-snapshot.json, zelfde vorm als in de Recruitment Hub);
// later haalt de server dit live op via de Claude API.
//   GET → { portal, brand, channels: [{ id, name, network, status }], stats: { life, sum, top }, periodDays, fetchedAt }
import snap from '../data/social-snapshot.json' with { type: 'json' };
import { requireRole } from '../lib/guard.js';
import { json, handler } from '../lib/http.js';
import { STAFF } from '../lib/records.js';

export const GET = handler(async (request) => {
  const { error } = await requireRole(request, STAFF);
  if (error) return error;
  const { _uitleg, ...data } = snap;
  return json({ ...data, snapshot: true, fetchedAt: snap.fetchedAt || null });
});
