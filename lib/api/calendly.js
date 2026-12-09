// Planning → Calendly: koppeling met Calendly en een weekoverzicht van de geboekte Calendly-afspraken.
// De afspraken zelf staan in de tabel agenda (source 'calendly'), dus ze staan ook in de Makcs Agenda.
//   GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD[&refresh=1] → { status, canManage, items }
//   POST { action: 'connect', token }   (alleen beheerders) → sleutel controleren, bewaren en meteen ophalen
//   POST { action: 'disconnect' }       (alleen beheerders) → sleutel weg; opgehaalde afspraken blijven staan
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { loadCfg, saveCfg, clearCfg, whoAmI, maybeSync, CalendlyError } from '../calendly.js';

const STAFF = ['beheerder', 'medewerker'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const GET = handler(async (request) => {
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const p = new URL(request.url).searchParams;
  const from = p.get('from'); const to = p.get('to');
  if (!DAY_RE.test(from || '') || !DAY_RE.test(to || '') || to < from) return json({ error: 'Ongeldige periode.' }, 400);
  const status = await maybeSync(db, p.get('refresh') === '1');
  const rows = await db`
    SELECT id, to_char(day, 'YYYY-MM-DD') AS day, start_time, end_time, title, kind, owner_name, note, candidate_id, candidate_name
    FROM agenda WHERE source = 'calendly' AND day BETWEEN ${from} AND ${to} ORDER BY day, start_time, id`;
  return json({
    status, canManage: user.role === 'beheerder',
    items: rows.map((r) => ({ id: r.id, day: r.day, time: r.start_time || '', end: r.end_time || '', title: r.title, kind: r.kind, ownerName: r.owner_name || '', note: r.note || '', candidateId: r.candidate_id || '', candidateName: r.candidate_name || '' })),
  });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, ['beheerder']);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  if (body.action === 'disconnect') {
    await clearCfg(db);
    return json({ ok: true });
  }
  if (body.action === 'connect') {
    const token = String(body.token || '').trim();
    if (token.length < 20 || /\s/.test(token)) return json({ error: 'Plak de volledige persoonlijke toegangssleutel van Calendly.' }, 400);
    try {
      const me = await whoAmI(token);
      const prev = await loadCfg(db);
      await saveCfg(db, { token, ...me, scope: '', lastSync: null, lastTry: null, lastError: '', count: prev.count ?? null });
    } catch (e) {
      if (e instanceof CalendlyError) return json({ error: e.message }, 400);
      throw e;
    }
    const status = await maybeSync(db, true);
    return json({ status });
  }
  return json({ error: 'Ongeldige aanvraag.' }, 400);
});
