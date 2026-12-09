// Makcs Agenda: gedeelde afspraken van beheerders en medewerkers (maandweergave op Planning → Makcs Agenda,
// mini-agenda op Start).
//   GET    ?day=YYYY-MM-DD[&top=3]          → afspraken van die dag (met top: eerst belangrijk, dan op tijd)
//   GET    ?from=YYYY-MM-DD&to=YYYY-MM-DD   → afspraken in die periode + terugbelafspraken uit Beschikbaarheid + collega's
//   GET    ?search=candidates|clients&q=…   → zoeken om een afspraak aan een kandidaat of klant te koppelen
//   POST   { day, time?, end?, title, kind?, owner?, candidateId?, clientId?, note?, important? }
//   PUT    { id, …zelfde velden }
//   DELETE { id, confirm: true }
// Afspraken met source 'calendly' komen later via de Calendly-API binnen (external_id voorkomt dubbelingen);
// die zijn hier alleen te lezen en te verwijderen.
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { maybeSync } from '../calendly.js';

const STAFF = ['beheerder', 'medewerker'];
const KINDS = ['sollicitatie', 'klant', 'intern'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):(00|15|30|45)$/; // in kwartieren
const COLS = 'id, to_char(day, \'YYYY-MM-DD\') AS day, start_time, end_time, title, important, created_by, kind, owner, owner_name, note, candidate_id, candidate_name, client_id, client_name, source';
const shape = (r) => ({
  id: r.id, day: r.day, time: r.start_time || '', end: r.end_time || '', title: r.title, important: r.important, by: r.created_by || '',
  kind: r.kind || 'intern', owner: r.owner || '', ownerName: r.owner_name || '', note: r.note || '',
  candidateId: r.candidate_id || '', candidateName: r.candidate_name || '', clientId: r.client_id || '', clientName: r.client_name || '',
  source: r.source || 'makcs',
});
const amsDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
const amsTime = (d) => new Date(d).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const candName = (d) => [d.first, d.middle, d.last].filter(Boolean).join(' ').trim() || d.name || 'Kandidaat';

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, STAFF);
  if (error) return error;
  const url = new URL(request.url);
  const p = url.searchParams;

  if (p.get('search')) {
    const q = String(p.get('q') || '').trim().toLowerCase().slice(0, 60);
    if (q.length < 2) return json({ items: [] });
    const like = `%${q.replace(/[%_\\]/g, '')}%`;
    if (p.get('search') === 'candidates') {
      const rows = await db`
        SELECT id, data FROM candidates
        WHERE lower(concat_ws(' ', data->>'first', data->>'middle', data->>'last', data->>'name', data->>'mobile')) LIKE ${like}
        ORDER BY data->>'first', data->>'last' LIMIT 8`;
      return json({ items: rows.map((r) => ({ id: r.id, name: candName(r.data), sub: r.data.mobile || r.data.city || '' })) });
    }
    if (p.get('search') === 'clients') {
      const rows = await db`
        SELECT id, data FROM clients WHERE lower(coalesce(data->>'name', '')) LIKE ${like}
        ORDER BY data->>'name' LIMIT 8`;
      return json({ items: rows.map((r) => ({ id: r.id, name: r.data.name || 'Klant', sub: r.data.sCity || r.data.bCity || '' })) });
    }
    return json({ error: 'Ongeldige aanvraag.' }, 400);
  }

  const from = p.get('from');
  const to = p.get('to');
  if (from || to) {
    if (!DAY_RE.test(from || '') || !DAY_RE.test(to || '') || to < from) return json({ error: 'Ongeldige periode.' }, 400);
    await maybeSync(db).catch(() => {}); // Calendly-afspraken bijwerken (hooguit eens per 5 minuten)
    const rows = await db.unsafe(`SELECT ${COLS} FROM agenda WHERE day BETWEEN $1 AND $2 ORDER BY day, start_time NULLS FIRST, id`, [from, to]);
    // Terugbelafspraken uit Beschikbaarheid (alleen lezen): op de dag dat ze aan de beurt zijn.
    const cbs = await db`
      SELECT id, data FROM candidates
      WHERE coalesce(data->>'callbackAt', '') <> ''
        AND (data->>'callbackAt')::timestamptz >= (${from}::date - 1) AND (data->>'callbackAt')::timestamptz < (${to}::date + 2)`;
    const callbacks = cbs
      .map((r) => ({ id: `cb-${r.id}`, day: amsDay(r.data.callbackAt), time: amsTime(r.data.callbackAt), title: `Terugbellen: ${candName(r.data)}`, kind: 'terugbellen', candidateId: r.id, candidateName: candName(r.data), readOnly: true }))
      .filter((x) => x.day >= from && x.day <= to);
    const people = await db`SELECT username, name FROM users WHERE role IN ('beheerder', 'medewerker') ORDER BY name`;
    return json({ items: rows.map(shape), callbacks, people: people.map((u) => ({ username: u.username, name: u.name })) });
  }

  const day = p.get('day');
  if (!DAY_RE.test(day || '')) return json({ error: 'Ongeldige datum.' }, 400);
  const top = Math.min(Math.max(parseInt(p.get('top'), 10) || 100, 1), 100);
  const rows = await db.unsafe(`SELECT ${COLS} FROM agenda WHERE day = $1 ORDER BY important DESC, start_time NULLS LAST, id LIMIT ${top}`, [day]);
  const [{ total }] = await db`SELECT count(*)::int AS total FROM agenda WHERE day = ${day}`;
  return json({ items: rows.map(shape), total });
});

// Velden uit de aanvraag controleren en aanvullen (namen van eigenaar, kandidaat en klant worden hier opgezocht).
async function fields(db, body, user, keep = []) {
  const title = String(body.title || '').trim().slice(0, 200);
  const time = String(body.time || '').trim();
  const end = String(body.end || '').trim();
  const kind = KINDS.includes(body.kind) ? body.kind : 'intern';
  if (!DAY_RE.test(String(body.day || ''))) return { error: 'Kies een datum.' };
  if (!title) return { error: 'Geef de afspraak een omschrijving.' };
  const okTime = (t) => TIME_RE.test(t) || keep.includes(t); // een bestaande tijd (van vóór de kwartieren) mag blijven
  if (time && !okTime(time)) return { error: 'Kies een tijd in kwartieren (bijv. 09:15).' };
  if (end && (!okTime(end) || !time || end <= time)) return { error: 'De eindtijd moet na de begintijd liggen.' };
  const ownerU = body.owner === undefined ? user.username : String(body.owner || '');
  let owner = null; let ownerName = null;
  if (ownerU) {
    const [u] = await db`SELECT username, name FROM users WHERE username = ${ownerU} AND role IN ('beheerder', 'medewerker')`;
    if (!u) return { error: 'Kies een collega uit de lijst.' };
    owner = u.username; ownerName = u.name;
  }
  let candidateId = null; let candidateName = null; let clientId = null; let clientName = null;
  if (body.candidateId) {
    const [c] = await db`SELECT id, data FROM candidates WHERE id = ${String(body.candidateId)}`;
    if (!c) return { error: 'Deze kandidaat bestaat niet (meer).' };
    candidateId = c.id; candidateName = candName(c.data);
  }
  if (body.clientId) {
    const [c] = await db`SELECT id, data FROM clients WHERE id = ${String(body.clientId)}`;
    if (!c) return { error: 'Deze klant bestaat niet (meer).' };
    clientId = c.id; clientName = c.data.name || 'Klant';
  }
  return {
    v: {
      day: body.day, start_time: time || null, end_time: end || null, title, important: body.important === true, kind,
      owner, owner_name: ownerName, note: String(body.note || '').trim().slice(0, 1000) || null,
      candidate_id: candidateId, candidate_name: candidateName, client_id: clientId, client_name: clientName,
    },
  };
}

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  const f = await fields(db, body, user);
  if (f.error) return json({ error: f.error }, 400);
  const [row] = await db.unsafe(`INSERT INTO agenda ${'(' + Object.keys(f.v).join(', ') + ', created_by, updated_at)'}
    VALUES (${Object.keys(f.v).map((_, i) => `$${i + 1}`).join(', ')}, $${Object.keys(f.v).length + 1}, now()) RETURNING ${COLS}`,
  [...Object.values(f.v), user.name]);
  return json({ item: shape(row) }, 201);
});

export const PUT = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  if (!Number.isInteger(body.id)) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const [cur] = await db`SELECT source, start_time, end_time FROM agenda WHERE id = ${body.id}`;
  if (!cur) return json({ error: 'Deze afspraak bestaat niet (meer).' }, 404);
  if (cur.source !== 'makcs') return json({ error: 'Deze afspraak komt uit Calendly en kan hier niet worden gewijzigd.' }, 400);
  const f = await fields(db, body, user, [cur.start_time, cur.end_time].filter(Boolean));
  if (f.error) return json({ error: f.error }, 400);
  const keys = Object.keys(f.v);
  const [row] = await db.unsafe(`UPDATE agenda SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now()
    WHERE id = $${keys.length + 1} RETURNING ${COLS}`, [...Object.values(f.v), body.id]);
  return json({ item: shape(row) });
});

export const DELETE = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, STAFF);
  if (error) return error;
  const body = await request.json().catch(() => ({}));
  if (!Number.isInteger(body.id) || body.confirm !== true) return json({ error: 'Ongeldige aanvraag.' }, 400);
  const rows = await db`DELETE FROM agenda WHERE id = ${body.id} RETURNING id`;
  if (!rows.length) return json({ error: 'Deze afspraak bestaat niet (meer).' }, 404);
  return json({ deleted: body.id });
});
