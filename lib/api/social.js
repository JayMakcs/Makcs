// Social media (Kanalen → Social media): kanalen en cijfers uit Zoho Social, alleen voor beheerder en medewerker.
// Voorlopig een momentopname (lib/social-snapshot.js, zelfde vorm als in de Recruitment Hub);
// later haalt de server dit live op via de Claude API.
//   GET → { portal, brand, channels: [{ id, name, network, status }], stats: { life, sum, top }, periodDays, fetchedAt }
import snap from '../social-snapshot.js';
import { requireRole } from '../guard.js';
import { json, handler } from '../http.js';
import { RECORD_ROLES } from '../records.js';

export const GET = handler(async (request) => {
  const { error } = await requireRole(request, RECORD_ROLES);
  if (error) return error;
  const { _uitleg, ...data } = snap;
  return json({ ...data, snapshot: true, fetchedAt: snap.fetchedAt || null });
});
