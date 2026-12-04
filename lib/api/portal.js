// Klantportaal: één portaal voor alle klanten (en beheerders, die het ook kunnen aanpassen).
//   GET                                    → { widgets, info, candidates (geanonimiseerd), requests (eigen aanvragen), me }
//                                            beheerders krijgen ook overview: { accounts (klantaccounts), requests (alle portaalaanvragen) }
//   POST { action: 'request', ... }        → klant dient een aanvraag in (komt bij Verkoop → Aanvragen, status Nieuw)
//   PUT  { widgets, info }                  → alleen beheerders: welke widgets aan staan en de gegevens van Makcs
// Kandidaten gaan alleen geanonimiseerd naar de klant: geen naam, contactgegevens, adres, woonplaats, geboortedatum of tarief.
import { randomUUID, createHash } from 'node:crypto';
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { WIDGET_IDS, FIXED_IDS, DEFAULT_ON, INFO_FIELDS } from '../../public/js/portal-catalog.js';

const PORTAL = ['beheerder', 'klant'];
const KEY = 'portal';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PER_DAY = 20;

async function settings(db) {
  const [r] = await db`SELECT value FROM app_settings WHERE key = ${KEY}`;
  const v = r ? r.value : {};
  const widgets = Array.isArray(v.widgets) ? v.widgets.filter((id) => WIDGET_IDS.includes(id)) : DEFAULT_ON;
  return { widgets: [...new Set([...FIXED_IDS, ...widgets])], info: v.info && typeof v.info === 'object' ? v.info : {} };
}

// Vaste, niet terug te rekenen code per kandidaat (bijv. MK-4F2A9C).
const refOf = (id) => `MK-${createHash('sha256').update(`makcs-portaal:${id}`).digest('hex').slice(0, 6).toUpperCase()}`;
const str = (v, n = 80) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, 8) : []);

async function anonCandidates(db) {
  const rows = await db`
    SELECT id, created_at,
      data->>'title' AS title, data->>'province' AS province, data->'years' AS years, data->'langs' AS langs,
      data->>'license' AS license, data->'transport' AS transport, data->>'employment' AS employment, data->>'available' AS available
    FROM candidates ORDER BY created_at DESC`;
  return rows.map((r) => {
    const years = Number(r.years);
    return {
      ref: refOf(r.id), title: str(r.title) || 'Vakman', province: str(r.province, 40),
      years: Number.isFinite(years) && years > 0 && years < 70 ? Math.round(years) : null, // 0 = niet ingevuld
      langs: list(r.langs), license: r.license === 'ja', car: list(r.transport).includes('Auto'),
      employment: str(r.employment, 40), available: DAY_RE.test(r.available || '') ? r.available : '',
      added: new Date(r.created_at).toISOString().slice(0, 10),
    };
  });
}

async function ownRequests(db, user) {
  const rows = await db`
    SELECT id, data, created_at FROM requests WHERE data->>'portalUser' = ${user.username} ORDER BY created_at DESC LIMIT 200`;
  return rows.map(({ id, data: d, created_at }) => ({
    id, status: d.status || 'Nieuw', disc: Array.isArray(d.disc) ? d.disc : [], count: Number(d.count) || 1,
    city: d.city || '', kind: d.kind || '', start: d.start || '', end: d.end || '', company: d.clientName || '',
    about: d.portalAbout || '', candidate: d.candidateRef || '', at: new Date(created_at).toISOString(),
  }));
}

// Alleen voor beheerders: wie heeft een klantaccount en wat is er via het portaal aangevraagd.
async function adminOverview(db) {
  const [accounts, reqRows] = await Promise.all([
    db`SELECT name, email, must_change, created_at FROM users WHERE role = 'klant' ORDER BY created_at DESC LIMIT 200`,
    db`SELECT id, data, created_at FROM requests WHERE data->>'source' = 'Klantportaal' ORDER BY created_at DESC LIMIT 200`,
  ]);
  return {
    accounts: accounts.map((u) => ({ name: u.name, email: u.email || '', active: !u.must_change, since: new Date(u.created_at).toISOString() })),
    requests: reqRows.map(({ id, data: d, created_at }) => ({
      id, status: d.status || 'Nieuw', disc: Array.isArray(d.disc) ? d.disc : [], count: Number(d.count) || 1, city: d.city || '',
      start: d.start || '', company: d.clientName || '', contact: d.contactName || '', at: new Date(created_at).toISOString(),
    })),
  };
}

export const GET = handler(async (request) => {
  const { db, user, error } = await requireRole(request, PORTAL);
  if (error) return error;
  const admin = user.role === 'beheerder';
  const [s, candidates, requests, overview] = await Promise.all([settings(db), anonCandidates(db), ownRequests(db, user), admin ? adminOverview(db) : null]);
  return json({ ...s, candidates, requests, me: { name: user.name, email: user.email || '', admin }, ...(admin ? { overview } : {}) });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, PORTAL);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  if (b.action !== 'request') return json({ error: 'Ongeldige aanvraag.' }, 400);
  const company = str(b.company, 120);
  const contact = str(b.contact, 80) || user.name;
  const phone = str(b.phone, 30);
  const disc = str(b.disc, 80);
  const count = Number(b.count);
  const city = str(b.city, 80);
  const kind = ['zzp', 'loondienst'].includes(b.kind) ? b.kind : '';
  const start = str(b.start, 10);
  const end = str(b.end, 10);
  const about = str(b.about, 2000);
  const candidate = /^MK-[0-9A-F]{6}$/.test(b.candidate || '') ? b.candidate : '';
  if (!company) return json({ error: 'Vul de naam van uw bedrijf in.' }, 400);
  if (!disc) return json({ error: 'Welke vakman zoekt u?' }, 400);
  if (!(Number.isInteger(count) && count >= 1 && count <= 99)) return json({ error: 'Het aantal personen moet tussen 1 en 99 liggen.' }, 400);
  if (!city) return json({ error: 'Vul de plaats van het werk in.' }, 400);
  if (!DAY_RE.test(start) || Number.isNaN(Date.parse(start))) return json({ error: 'Vul een gewenste startdatum in.' }, 400);
  if (end && (!DAY_RE.test(end) || end < start)) return json({ error: 'De einddatum ligt vóór de startdatum.' }, 400);
  const [{ n }] = await db`
    SELECT count(*)::int AS n FROM requests WHERE data->>'portalUser' = ${user.username} AND created_at > now() - interval '1 day'`;
  if (n >= MAX_PER_DAY) return json({ error: 'U heeft vandaag al veel aanvragen gedaan. Neem contact met ons op als er meer nodig zijn.' }, 429);
  const note = [
    candidate && `Interesse in kandidaat ${candidate}.`,
    about,
    `Via het klantportaal door ${contact}${phone ? `, tel. ${phone}` : ''}${user.email ? `, ${user.email}` : ''}.`,
  ].filter(Boolean).join('\n\n');
  const data = {
    title: disc, clientId: '', clientName: company, status: 'Nieuw', disc: [disc], discCounts: { [disc]: count }, count,
    city, kind, rate: '', salary: '', start, end: kind === 'zzp' ? end : (end || ''), about: note,
    source: 'Klantportaal', portalUser: user.username, portalAbout: about, candidateRef: candidate,
    contactName: contact, contactPhone: phone, contactEmail: user.email || '',
  };
  const id = randomUUID();
  await db`INSERT INTO requests (id, data, created_by) VALUES (${id}, ${db.json(data)}, ${user.name})`;
  return json({ ok: true, requests: await ownRequests(db, user) }, 201);
});

export const PUT = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, ['beheerder']);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  const cur = await settings(db);
  const widgets = Array.isArray(b.widgets) ? [...new Set([...FIXED_IDS, ...b.widgets.filter((id) => WIDGET_IDS.includes(id))])] : cur.widgets;
  const info = { ...cur.info };
  if (b.info && typeof b.info === 'object') {
    for (const [k, , type] of INFO_FIELDS) {
      if (!(k in b.info)) continue;
      let v = String(b.info[k] ?? '').trim().slice(0, k === 'news' ? 2000 : 300);
      if (type === 'url' && v && !/^https?:\/\//i.test(v)) v = `https://${v}`;
      info[k] = v;
    }
  }
  await db`
    INSERT INTO app_settings (key, value, updated_at) VALUES (${KEY}, ${db.json({ widgets, info })}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
  return json({ widgets, info });
});
