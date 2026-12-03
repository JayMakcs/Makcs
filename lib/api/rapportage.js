// Rapportage: belregistratie uit Zoho Sheet ("Belregistratie Makcs"), alleen voor beheerders.
// Koppelen gaat eenmalig met een Zoho "Self Client" (gratis, api-console.zoho.com): client-id, client-secret en een code
// met scope ZohoSheet.dataAPI.READ. De server bewaart daarna een refresh-token en leest het spreadsheet zelf.
//   GET  [?refresh=1]                                   → { connected, rows, fetchedAt, error }
//   POST { action: 'connect', clientId, clientSecret, code }
//   POST { action: 'disconnect' }
// Client-secret en tokens blijven op de server en gaan nooit naar de browser.
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';

const ADMIN = ['beheerder'];
const KEY = 'rapportage';
const SHEET = '4c8nw8890c9aae68740fa9e0d1783811412e7'; // Belregistratie Makcs
const WORKSHEET = 'Blad1';
const DCS = ['eu', 'com', 'in', 'com.au', 'jp', 'ca', 'sa', 'uk']; // Zoho-datacenters; de code werkt alleen bij het eigen datacenter
const FRESH_MS = 60_000;
const TIMEOUT = 15_000;
// Alleen voor lokaal testen met een nagebootste Zoho-server (nooit gezet op Vercel).
const TEST = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.ZOHO_TEST_BASE || '') ? process.env.ZOHO_TEST_BASE : '';
const accountsUrl = (dc) => (TEST ? `${TEST}/accounts/${dc}` : `https://accounts.zoho.${dc}`);
const sheetUrl = (dc) => (TEST ? `${TEST}/sheet/${dc}` : `https://sheet.zoho.${dc}`);

class ZohoError extends Error {}

async function load(db) {
  const [r] = await db`SELECT value FROM app_settings WHERE key = ${KEY}`;
  return r ? r.value : {};
}
async function save(db, value) {
  await db`
    INSERT INTO app_settings (key, value, updated_at) VALUES (${KEY}, ${db.json(value)}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}

async function tokenCall(dc, params) {
  const res = await fetch(`${accountsUrl(dc)}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => null);
  if (!res) return { error: 'network' };
  return res.json().catch(() => ({ error: `http_${res.status}` }));
}

async function accessToken(db, cfg) {
  if (cfg.accessToken && cfg.accessUntil > Date.now() + 60_000) return cfg.accessToken;
  const r = await tokenCall(cfg.dc, { grant_type: 'refresh_token', client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: cfg.refreshToken });
  if (!r.access_token) throw new ZohoError(r.error === 'invalid_code' || r.error === 'invalid_client'
    ? 'De koppeling met Zoho is niet meer geldig. Koppel opnieuw.' : `Zoho gaf geen toegang (${r.error || 'onbekend'}).`);
  cfg.accessToken = r.access_token;
  cfg.accessUntil = Date.now() + (Number(r.expires_in) || 3600) * 1000;
  await save(db, cfg);
  return cfg.accessToken;
}

// Zoek de lijst met rijen in het antwoord, waar die ook staat.
function findRows(o) {
  if (!o || typeof o !== 'object') return null;
  if (Array.isArray(o.range_details)) return o.range_details;
  for (const k of Object.keys(o)) { const r = findRows(o[k]); if (r) return r; }
  return null;
}

// Datum uit het spreadsheet (26-11-2026, 2026-11-26 of een Excel-dagnummer) → JJJJ-MM-DD.
export function isoDate(v) {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/.exec(s);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5).toISOString().slice(0, 10);
  return '';
}

// Kolommen: Datum, Manager, Type, Naam, Bedrijf / functie, Bereikt?, Uitkomst, Volgende stap, Opmerking.
export function parseRows(payload) {
  const out = [];
  for (const row of findRows(payload) || []) {
    const c = [];
    for (const x of row.row_details || []) c[x.column_index] = String(x.content ?? '').trim();
    if (!c.slice(1).some(Boolean)) continue;
    if (/^datum$/i.test(c[1] || '') && /manager/i.test(c[2] || '')) continue; // kopregel
    out.push({
      datum: isoDate(c[1]), medewerker: c[2] || '', type: c[3] || '', naam: c[4] || '', bedrijf: c[5] || '',
      bereikt: c[6] || '', uitkomst: c[7] || '', volgende: c[8] || '', opmerking: c[9] || '',
    });
  }
  return out;
}

async function readSheet(db, cfg) {
  const token = await accessToken(db, cfg);
  const res = await fetch(`${sheetUrl(cfg.dc)}/api/v2/${SHEET}`, {
    method: 'POST',
    headers: { authorization: `Zoho-oauthtoken ${token}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ method: 'range.content.get', worksheet_name: WORKSHEET, start_row: '1', start_column: '1', end_row: '3000', end_column: '9' }),
    signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => null);
  if (!res) throw new ZohoError('Zoho Sheet reageert niet. Probeer het zo opnieuw.');
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.status === 'failure') {
    const why = data?.error_message || data?.message || `HTTP ${res.status}`;
    throw new ZohoError(`Het spreadsheet kon niet worden gelezen (${String(why).slice(0, 120)}).`);
  }
  return parseRows(data);
}

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const cfg = await load(db);
  if (!cfg.refreshToken) return json({ connected: false, rows: [], fetchedAt: null, error: '' });
  const force = new URL(request.url).searchParams.get('refresh') === '1';
  let err = '';
  if (force || !cfg.fetchedAt || Date.now() - cfg.fetchedAt > FRESH_MS) {
    try {
      cfg.rows = await readSheet(db, cfg);
      cfg.fetchedAt = Date.now();
      cfg.lastError = '';
    } catch (e) {
      if (!(e instanceof ZohoError)) throw e;
      err = e.message;
      cfg.lastError = err;
    }
    await save(db, cfg);
  }
  return json({ connected: true, rows: cfg.rows || [], fetchedAt: cfg.fetchedAt || null, error: err });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  if (b.action === 'disconnect') {
    await db`DELETE FROM app_settings WHERE key = ${KEY}`;
    return json({ connected: false });
  }
  if (b.action !== 'connect') return json({ error: 'Ongeldige aanvraag.' }, 400);
  const clientId = String(b.clientId || '').trim();
  const clientSecret = String(b.clientSecret || '').trim();
  const code = String(b.code || '').trim();
  if (!clientId || !clientSecret || !code) return json({ error: 'Vul client-id, client-secret en de code in.' }, 400);
  if ([clientId, clientSecret, code].some((x) => x.length > 300 || /\s/.test(x))) return json({ error: 'Deze gegevens kloppen niet.' }, 400);
  let last = '';
  for (const dc of DCS) {
    const r = await tokenCall(dc, { grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, code });
    if (r.refresh_token) {
      const cfg = { clientId, clientSecret, refreshToken: r.refresh_token, dc, accessToken: r.access_token || '',
        accessUntil: Date.now() + (Number(r.expires_in) || 3600) * 1000, connectedAt: Date.now() };
      await save(db, cfg);
      try {
        cfg.rows = await readSheet(db, cfg);
        cfg.fetchedAt = Date.now();
        await save(db, cfg);
        return json({ connected: true, rows: cfg.rows, fetchedAt: cfg.fetchedAt, error: '' });
      } catch (e) {
        if (!(e instanceof ZohoError)) throw e;
        return json({ connected: true, rows: [], fetchedAt: null, error: e.message });
      }
    }
    if (r.error && r.error !== 'invalid_code' && r.error !== 'network') last = r.error;
    if (r.error === 'invalid_client') last = 'invalid_client';
  }
  const msg = last === 'invalid_client' ? 'Client-id of client-secret klopt niet.'
    : 'De code is ongeldig of verlopen (een code werkt 10 minuten en maar één keer). Maak een nieuwe code en probeer het opnieuw.';
  return json({ error: msg }, 400);
});
