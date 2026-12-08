// Kanalen → Zoom: meetings (gepland en geweest), cloud-opnames en transcripten van het Zoom-account,
// en het koppelen van een meeting aan een kandidaat (die staat dan bij de kandidaat onder "Intake").
// Koppelen gaat eenmalig met een Zoom "Server-to-Server OAuth"-app (gratis, marketplace.zoom.us): Account ID, Client ID en Client Secret.
// Het secret en de toegangssleutels blijven op de server en gaan nooit naar de browser.
//   GET  [?refresh=1]                 → { connected, canManage, items, syncedAt, error }   (zonder transcripttekst)
//   GET  ?id=<key>                    → { item }  (met transcript)
//   GET  ?candidate=<id>              → { items } (met transcript) die aan die kandidaat gekoppeld zijn
//   PUT  { id, candidate }            → koppelen (candidate '' = ontkoppelen)
//   POST { action: 'schedule', email, start: 'JJJJ-MM-DDTHH:MM', minutes, candidate? }  → videocall plannen, uitnodiging mailen,
//        meteen koppelen aan de kandidaat met dat e-mailadres (beheerders en medewerkers)
//   POST { action: 'connect', accountId, clientId, clientSecret }   (alleen beheerders)
//   POST { action: 'disconnect' }                                    (alleen beheerders)
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { sendMail, MailError } from '../mail.js';

const STAFF = ['beheerder', 'medewerker'];
const ADMIN = ['beheerder'];
const KEY = 'zoom';
const FRESH_MS = 5 * 60_000;
const TIMEOUT = 15_000;
const WINDOWS = 3; // opnames van de laatste 3 × 30 dagen bij elke verversing (oudere blijven bewaard)
const MAX_TRANSCRIPTS = 8; // per verversing, zodat het binnen de tijd blijft
// Alleen voor lokaal testen met een nagebootste Zoom-server (nooit gezet op Vercel).
const TEST = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.ZOOM_TEST_BASE || '') ? process.env.ZOOM_TEST_BASE : '';
const OAUTH = TEST ? `${TEST}/oauth/token` : 'https://zoom.us/oauth/token';
const API = TEST ? `${TEST}/v2` : 'https://api.zoom.us/v2';
// Downloads mogen alleen naar Zoom zelf (of de testserver): zo gaat de sleutel nooit naar een ander adres.
const okDownload = (u) => (TEST ? u.startsWith(`${TEST}/`) : /^https:\/\/([a-z0-9-]+\.)*zoom\.us\//i.test(u));

class ZoomError extends Error {}

async function load(db) {
  const [r] = await db`SELECT value FROM app_settings WHERE key = ${KEY}`;
  return r ? r.value : {};
}
async function save(db, value) {
  await db`
    INSERT INTO app_settings (key, value, updated_at) VALUES (${KEY}, ${db.json(value)}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}

async function newToken(cfg) {
  const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
  const res = await fetch(`${OAUTH}?grant_type=account_credentials&account_id=${encodeURIComponent(cfg.accountId)}`, {
    method: 'POST', headers: { authorization: `Basic ${basic}` }, signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => null);
  if (!res) throw new ZoomError('Zoom reageert niet. Probeer het zo opnieuw.');
  const data = await res.json().catch(() => ({}));
  if (!data.access_token) {
    const why = data.reason || data.error || `HTTP ${res.status}`;
    throw new ZoomError(res.status === 400 || res.status === 401
      ? `Zoom accepteert deze gegevens niet (${String(why).slice(0, 100)}). Controleer Account ID, Client ID en Client Secret, en of de app is geactiveerd.`
      : `Zoom gaf geen toegang (${String(why).slice(0, 100)}).`);
  }
  return { token: data.access_token, until: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
}

async function accessToken(db, cfg) {
  if (cfg.accessToken && cfg.accessUntil > Date.now() + 60_000) return cfg.accessToken;
  const t = await newToken(cfg);
  cfg.accessToken = t.token;
  cfg.accessUntil = t.until;
  await save(db, cfg);
  return cfg.accessToken;
}

// Zoom staat maar een paar aanvragen per seconde toe (bij een gratis account 2 per seconde voor opnames).
// Daarom altijd even ruimte tussen twee aanvragen, en bij "rate limit" wachten en opnieuw proberen.
const GAP_MS = TEST ? 0 : 600;
let lastCall = 0;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function throttle() {
  const wait = lastCall + GAP_MS - Date.now();
  if (wait > 0) await pause(wait);
  lastCall = Date.now();
}

async function zget(token, path, params = {}, { method = 'GET', body } = {}) {
  const u = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') u.searchParams.set(k, String(v));
  for (let attempt = 1; ; attempt += 1) {
    await throttle();
    const res = await fetch(u, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT),
    }).catch(() => null);
    if (!res) throw new ZoomError('Zoom reageert niet. Probeer het zo opnieuw.');
    const data = await res.json().catch(() => ({}));
    if (res.status === 404) return null; // bijv. een gebruiker zonder opnames
    if (res.status === 429) {
      const msg = String(data.message || '');
      if (/daily/i.test(msg)) throw new ZoomError('Zoom heeft voor vandaag het maximum aantal aanvragen bereikt. Morgen werkt het weer; wat al is opgehaald blijft zichtbaar.');
      if (attempt >= 5) throw new ZoomError('Zoom is even druk (te veel aanvragen). Probeer het over een minuut opnieuw met Verversen.');
      const after = Number(res.headers.get('retry-after'));
      await pause(Number.isFinite(after) && after > 0 && after <= 10 ? after * 1000 : 1000 * attempt);
      continue;
    }
    if (!res.ok) {
      const msg = String(data.message || `HTTP ${res.status}`).slice(0, 140);
      throw new ZoomError(/scope/i.test(msg)
        ? `De Zoom-app mist een recht (${msg}). Voeg de scopes toe in de Zoom Marketplace en activeer de app opnieuw.`
        : `Zoom gaf een fout (${msg}).`);
    }
    return data;
  }
}

// Alle pagina's van een lijst ophalen (Zoom geeft maximaal 300 per keer).
async function zlist(token, path, params, field) {
  const out = [];
  let next = '';
  for (let i = 0; i < 10; i += 1) {
    const d = await zget(token, path, { ...params, page_size: 300, next_page_token: next });
    if (!d) break;
    out.push(...(d[field] || []));
    next = d.next_page_token || '';
    if (!next) break;
  }
  return out;
}

const day = (d) => d.toISOString().slice(0, 10);

// WebVTT van Zoom → regels "[m:ss] Spreker: tekst"; opeenvolgende stukjes van dezelfde spreker worden samengevoegd.
export function parseVtt(vtt) {
  const out = [];
  const blocks = String(vtt || '').replace(/\r/g, '').split(/\n\s*\n/);
  for (const b of blocks) {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})/.exec(lines[ti]);
    const secs = m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
    const text = lines.slice(ti + 1).join(' ').trim();
    if (!text) continue;
    const sm = /^([^:]{1,60}):\s*(.*)$/.exec(text);
    const who = sm ? sm[1].trim() : '';
    const said = sm ? sm[2].trim() : text;
    const last = out[out.length - 1];
    if (last && last.who === who && secs - last.end < 30) { last.text += ` ${said}`; last.end = secs; continue; }
    out.push({ secs, end: secs, who, text: said });
  }
  return out.map((l) => {
    const t = `${Math.floor(l.secs / 60)}:${String(l.secs % 60).padStart(2, '0')}`;
    return `[${t}] ${l.who ? `${l.who}: ` : ''}${l.text}`;
  }).join('\n');
}

async function download(token, url) {
  if (!okDownload(url)) return '';
  await throttle();
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT) }).catch(() => null);
  if (!res || !res.ok) return '';
  const txt = await res.text().catch(() => '');
  return txt.length > 2_000_000 ? txt.slice(0, 2_000_000) : txt;
}

const FILE_LABEL = {
  shared_screen_with_speaker_view: 'Video', shared_screen_with_gallery_view: 'Video', active_speaker: 'Video', gallery_view: 'Video',
  shared_screen: 'Video', speaker_view: 'Video', audio_only: 'Audio', audio_transcript: 'Transcript', chat_file: 'Chat',
};

async function sync(db, cfg) {
  const token = await accessToken(db, cfg);
  const users = await zlist(token, '/users', { status: 'active' }, 'users');
  const seenUpcoming = [];
  const rows = [];
  const now = new Date();
  for (const u of users.slice(0, 30)) {
    const host = [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || '';
    for (const m of await zlist(token, `/users/${encodeURIComponent(u.id)}/meetings`, { type: 'upcoming' }, 'meetings')) {
      if (!m.start_time) continue; // terugkerende meeting zonder vaste tijd
      const key = `u:${m.id}:${m.start_time}`;
      seenUpcoming.push(key);
      rows.push({ key, meeting_id: String(m.id), uuid: m.uuid || '', topic: m.topic || '', host, start_time: m.start_time,
        duration: Number(m.duration) || null, kind: 'gepland', join_url: m.join_url || '', share_url: '', files: [], tx: null });
    }
    // Basic-gebruikers (type 1) kunnen geen cloud-opnames hebben: die slaan we over (scheelt aanvragen).
    for (let w = 0; w < (u.type === 1 ? 0 : WINDOWS); w += 1) {
      const to = new Date(now.getTime() - w * 30 * 864e5);
      const from = new Date(to.getTime() - 30 * 864e5);
      for (const r of await zlist(token, `/users/${encodeURIComponent(u.id)}/recordings`, { from: day(from), to: day(to) }, 'meetings')) {
        const files = r.recording_files || [];
        const tx = files.find((f) => f.file_type === 'TRANSCRIPT' || f.recording_type === 'audio_transcript');
        rows.push({
          key: `r:${r.uuid}`, meeting_id: String(r.id), uuid: r.uuid || '', topic: r.topic || '', host, start_time: r.start_time,
          duration: Number(r.duration) || null, kind: 'opname', join_url: '', share_url: r.share_url || '',
          files: files.filter((f) => FILE_LABEL[f.recording_type]).map((f) => ({
            type: FILE_LABEL[f.recording_type], play: f.play_url || '', size: Number(f.file_size) || 0,
          })).filter((f) => f.play && f.type !== 'Transcript'),
          tx: tx ? tx.download_url : null,
        });
      }
    }
  }
  // Opslaan; koppeling (candidate_id) en transcript blijven staan.
  for (const r of rows) {
    await db`
      INSERT INTO zoom_meetings (key, meeting_id, uuid, topic, host, start_time, duration, kind, join_url, share_url, files, has_transcript, updated_at)
      VALUES (${r.key}, ${r.meeting_id}, ${r.uuid}, ${r.topic}, ${r.host}, ${r.start_time}, ${r.duration}, ${r.kind}, ${r.join_url}, ${r.share_url},
              ${db.json(r.files)}, ${Boolean(r.tx)}, now())
      ON CONFLICT (key) DO UPDATE SET topic = EXCLUDED.topic, host = EXCLUDED.host, start_time = EXCLUDED.start_time, duration = EXCLUDED.duration,
        join_url = EXCLUDED.join_url, share_url = EXCLUDED.share_url, files = EXCLUDED.files,
        has_transcript = zoom_meetings.has_transcript OR EXCLUDED.has_transcript, updated_at = now()`;
  }
  // Een geplande meeting die nu een opname heeft: de koppeling met de kandidaat gaat mee naar de opname.
  await db`
    UPDATE zoom_meetings r SET candidate_id = g.candidate_id
    FROM zoom_meetings g
    WHERE r.kind = 'opname' AND r.candidate_id IS NULL AND g.kind IN ('gepland', 'geweest') AND g.candidate_id IS NOT NULL
      AND g.meeting_id = r.meeting_id AND abs(extract(epoch FROM (g.start_time - r.start_time))) < 86400`;
  // Geplande meetings die niet meer gepland staan (geweest of afgezegd) en niet gekoppeld zijn: weg.
  // Gekoppelde blijven als "geweest" staan (zonder opname), zodat ze bij de kandidaat zichtbaar blijven.
  await db`DELETE FROM zoom_meetings WHERE kind = 'gepland' AND candidate_id IS NULL AND NOT (key = ANY(${seenUpcoming}))`;
  await db`
    UPDATE zoom_meetings g SET kind = 'geweest' WHERE g.kind = 'gepland' AND NOT (g.key = ANY(${seenUpcoming}))`;
  await db`
    DELETE FROM zoom_meetings g USING zoom_meetings r
    WHERE g.kind = 'geweest' AND r.kind = 'opname' AND r.meeting_id = g.meeting_id
      AND abs(extract(epoch FROM (g.start_time - r.start_time))) < 86400 AND r.candidate_id IS NOT DISTINCT FROM g.candidate_id`;
  // Transcripten ophalen die we nog niet hebben.
  const need = rows.filter((r) => r.tx).map((r) => r.key);
  if (need.length) {
    const missing = await db`SELECT key FROM zoom_meetings WHERE key = ANY(${need}) AND transcript IS NULL ORDER BY start_time DESC LIMIT ${MAX_TRANSCRIPTS}`;
    for (const { key } of missing) {
      const r = rows.find((x) => x.key === key);
      const text = parseVtt(await download(token, r.tx));
      if (text) await db`UPDATE zoom_meetings SET transcript = ${text} WHERE key = ${key}`;
    }
  }
}

const COLS = (db) => db`key, meeting_id, topic, host, start_time, duration, kind, join_url, share_url, files, has_transcript, candidate_id,
  (transcript IS NOT NULL) AS tx_ready`;
const shape = (r, withText) => ({
  id: r.key, meetingId: r.meeting_id, topic: r.topic || '', host: r.host || '', start: r.start_time ? new Date(r.start_time).toISOString() : '',
  minutes: r.duration, kind: r.kind, join: r.join_url || '', share: r.share_url || '', files: r.files || [],
  transcript: withText ? (r.transcript || '') : '', hasTranscript: Boolean(r.tx_ready), transcriptPending: Boolean(r.has_transcript && !r.tx_ready),
  candidate: r.candidate_id || '',
});

// Verversen bij Zoom als de gegevens ouder zijn dan 5 minuten (of als het moet), maar nooit twee tegelijk.
async function maybeSync(db, cfg, force) {
  let err = '';
  let synced = false;
  // Is er net al een verversing bezig (ander tabblad of collega)? Dan niet nog een: dat geeft alleen "rate limit" bij Zoom.
  const busy = cfg.syncingAt && Date.now() - cfg.syncingAt < 90_000;
  if (!busy && (force || !cfg.syncedAt || Date.now() - cfg.syncedAt > FRESH_MS)) {
    cfg.syncingAt = Date.now();
    synced = true;
    await save(db, cfg);
    try {
      await sync(db, cfg);
      cfg.syncedAt = Date.now();
      cfg.lastError = '';
    } catch (e) {
      if (!(e instanceof ZoomError)) throw e;
      err = e.message;
      cfg.lastError = err;
      if (/accepteert/.test(err)) { cfg.accessToken = ''; }
    }
    cfg.syncingAt = 0;
    await save(db, cfg);
  }
  return { synced, err };
}

export const GET = handler(async (request) => {
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const url = new URL(request.url);
  const one = url.searchParams.get('id');
  if (one) {
    const [r] = await db`SELECT ${COLS(db)}, transcript FROM zoom_meetings WHERE key = ${one}`;
    if (!r) return json({ error: 'Deze meeting bestaat niet meer.' }, 404);
    return json({ item: shape(r, true) });
  }
  const cand = url.searchParams.get('candidate');
  if (cand) {
    const cfg = await load(db);
    const connected = Boolean(cfg.clientSecret);
    // Is er bij deze kandidaat een call afgelopen (laatste 7 dagen) waarvan de opname nog niet binnen is? Dan eerst bij Zoom kijken.
    if (connected) {
      const [wait] = await db`
        SELECT 1 FROM zoom_meetings WHERE candidate_id = ${cand} AND kind IN ('gepland', 'geweest')
          AND start_time + make_interval(mins => COALESCE(duration, 30)) < now() AND start_time > now() - interval '7 days' LIMIT 1`;
      if (wait) await maybeSync(db, cfg, false);
    }
    const rows = await db`SELECT ${COLS(db)}, transcript FROM zoom_meetings WHERE candidate_id = ${cand} ORDER BY start_time DESC LIMIT 100`;
    return json({ connected, canManage: user.role === 'beheerder', items: rows.map((r) => shape(r, true)) });
  }
  const cfg = await load(db);
  const canManage = user.role === 'beheerder';
  if (!cfg.clientSecret) return json({ connected: false, canManage, items: [], syncedAt: null, error: '' });
  const { synced, err } = await maybeSync(db, cfg, url.searchParams.get('refresh') === '1');
  const rows = await db`
    SELECT ${COLS(db)} FROM zoom_meetings
    WHERE kind = 'gepland' OR start_time > now() - interval '400 days'
    ORDER BY start_time DESC LIMIT 500`;
  return json({ connected: true, canManage, items: rows.map((r) => shape(r, false)), syncedAt: cfg.syncedAt || null,
    error: synced ? err : (cfg.lastError || '') });
});

export const PUT = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, error } = await requireRole(request, STAFF);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  const id = String(b.id || '');
  const cand = String(b.candidate || '');
  if (!id || id.length > 300 || cand.length > 100) return json({ error: 'Ongeldige aanvraag.' }, 400);
  if (cand) {
    const [c] = await db`SELECT id FROM candidates WHERE id = ${cand}`;
    if (!c) return json({ error: 'Deze kandidaat bestaat niet (meer).' }, 404);
  }
  const [r] = await db`UPDATE zoom_meetings SET candidate_id = ${cand || null} WHERE key = ${id} RETURNING ${COLS(db)}`;
  if (!r) return json({ error: 'Deze meeting bestaat niet meer.' }, 404);
  return json({ item: shape(r, false) });
});


/* ---------- videocall plannen ---------- */
const TZ = 'Europe/Amsterdam';
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

// "2026-12-09T14:00" in Nederlandse tijd → het echte moment (rekening houdend met zomer- en wintertijd).
export function amsToDate(local) {
  const m = LOCAL_RE.exec(local);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const part = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  const p = part(new Date(guess));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess - (shown - guess));
}
const longWhen = (d) => d.toLocaleString('nl-NL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Op wiens Zoom-account de meeting komt: de eigenaar van het account (anders de eerste betaalde gebruiker).
async function hostUser(db, cfg, token) {
  if (cfg.hostId) return { id: cfg.hostId, name: cfg.hostName || '' };
  const users = await zlist(token, '/users', { status: 'active' }, 'users');
  const u = users.find((x) => /owner/i.test(x.role_name || '')) || users.find((x) => x.type === 2) || users[0];
  if (!u) throw new ZoomError('Er staat geen actieve gebruiker in het Zoom-account.');
  cfg.hostId = u.id;
  cfg.hostName = [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || '';
  await save(db, cfg);
  return { id: cfg.hostId, name: cfg.hostName };
}

async function schedule(db, user, b) {
  const email = String(b.email || '').trim().toLowerCase();
  const local = String(b.start || '').trim();
  const minutes = [15, 30, 45, 60, 90].includes(Number(b.minutes)) ? Number(b.minutes) : 30;
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: 'Vul een geldig e-mailadres in.' }, 400);
  const when = amsToDate(local);
  if (!when || Number.isNaN(when.getTime())) return json({ error: 'Kies een datum en tijd.' }, 400);
  if (when.getTime() < Date.now() - 5 * 60_000) return json({ error: 'Deze tijd is al voorbij. Kies een moment in de toekomst.' }, 400);
  if (when.getTime() > Date.now() + 365 * 864e5) return json({ error: 'Kies een moment binnen een jaar.' }, 400);
  const cfg = await load(db);
  if (!cfg.clientSecret) return json({ error: 'Zoom is nog niet gekoppeld.' }, 400);

  // De kandidaat met dit e-mailadres (als die er is).
  // Vanaf de kandidaat zelf: altijd die kandidaat. Anders de kandidaat met dit e-mailadres (als die er is).
  const candId = String(b.candidate || '').slice(0, 100);
  const [cand] = candId
    ? await db`SELECT id, data FROM candidates WHERE id = ${candId}`
    : await db`SELECT id, data FROM candidates WHERE lower(trim(data->>'email')) = ${email} ORDER BY updated_at DESC LIMIT 1`;
  if (candId && !cand) return json({ error: 'Deze kandidaat bestaat niet (meer).' }, 404);
  const candName = cand ? [cand.data.first, cand.data.last].filter(Boolean).join(' ') : '';
  const topic = `Videocall ${candName || email} – Makcs`.slice(0, 200);

  let m;
  let host;
  try {
    const token = await accessToken(db, cfg);
    host = await hostUser(db, cfg, token);
    m = await zget(token, `/users/${encodeURIComponent(host.id)}/meetings`, {}, {
      method: 'POST',
      body: {
        topic, type: 2, start_time: `${local}:00`, timezone: TZ, duration: minutes,
        agenda: `Ingepland door ${user.name || user.username} via de Makcs-app.`,
        settings: { join_before_host: false, waiting_room: true, meeting_invitees: [{ email }] },
      },
    });
  } catch (e) {
    if (!(e instanceof ZoomError)) throw e;
    const msg = /mist een recht/.test(e.message)
      ? 'De Zoom-app mag nog geen meetings aanmaken. Voeg in de Zoom Marketplace de scope meeting:write:meeting:admin toe en activeer de app opnieuw.'
      : e.message;
    return json({ error: msg }, 400);
  }
  if (!m || !m.id) return json({ error: 'Zoom heeft de meeting niet aangemaakt. Probeer het opnieuw.' }, 400);

  const key = `u:${m.id}:${m.start_time}`;
  const [row] = await db`
    INSERT INTO zoom_meetings (key, meeting_id, uuid, topic, host, start_time, duration, kind, join_url, candidate_id, updated_at)
    VALUES (${key}, ${String(m.id)}, ${m.uuid || ''}, ${m.topic || topic}, ${host.name}, ${m.start_time || when.toISOString()}, ${minutes}, 'gepland',
            ${m.join_url || ''}, ${cand ? cand.id : null}, now())
    ON CONFLICT (key) DO UPDATE SET candidate_id = COALESCE(zoom_meetings.candidate_id, EXCLUDED.candidate_id), join_url = EXCLUDED.join_url
    RETURNING ${COLS(db)}`;

  // Uitnodiging mailen (via Outlook, zoals de andere mails van de app).
  const at = longWhen(new Date(m.start_time || when));
  const pw = m.password ? `<br>Toegangscode: <b>${escHtml(m.password)}</b>` : '';
  const html = `<p>Hallo${cand && cand.data.first ? ` ${escHtml(cand.data.first)}` : ''},</p>` +
    `<p>Je bent uitgenodigd voor een videocall met Makcs op <b>${escHtml(at)}</b> (${minutes} minuten).</p>` +
    `<p><a href="${escHtml(m.join_url)}">Klik hier om deel te nemen via Zoom</a><br>Meeting-ID: <b>${escHtml(String(m.id).replace(/(\d{3})(\d{3,4})(\d{4})$/, '$1 $2 $3'))}</b>${pw}</p>` +
    '<p>Je hebt geen account nodig: klik op de link op het afgesproken tijdstip. Lukt het niet? Laat het ons even weten.</p>' +
    '<p>Met vriendelijke groet,<br>Makcs</p>';
  let mailed = true;
  let mailError = '';
  try {
    await sendMail({ to: email, toName: candName || email, subject: `Uitnodiging videocall Makcs – ${at}`, html, text: html.replace(/<[^>]+>/g, ' ') });
  } catch (e) {
    if (!(e instanceof MailError)) throw e;
    mailed = false;
    mailError = e.message;
  }
  return json({
    item: shape(row, false), mailed, mailError, candidate: cand ? { id: cand.id, name: candName || 'Naamloos' } : null,
  });
}

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const b = await request.json().catch(() => ({}));
  if (b.action === 'schedule') {
    const { db, user, error } = await requireRole(request, STAFF);
    if (error) return error;
    return schedule(db, user, b);
  }
  const { db, error } = await requireRole(request, ADMIN);
  if (error) return error;
  if (b.action === 'disconnect') {
    // De gegevens van Zoom (meetings, transcripten, koppelingen) blijven staan; alleen de sleutels gaan weg.
    await db`DELETE FROM app_settings WHERE key = ${KEY}`;
    return json({ connected: false });
  }
  if (b.action !== 'connect') return json({ error: 'Ongeldige aanvraag.' }, 400);
  const accountId = String(b.accountId || '').trim();
  const clientId = String(b.clientId || '').trim();
  const clientSecret = String(b.clientSecret || '').trim();
  if (!accountId || !clientId || !clientSecret) return json({ error: 'Vul Account ID, Client ID en Client Secret in.' }, 400);
  if ([accountId, clientId, clientSecret].some((x) => x.length > 200 || /\s/.test(x))) return json({ error: 'Deze gegevens kloppen niet.' }, 400);
  const cfg = { accountId, clientId, clientSecret, connectedAt: Date.now() };
  try {
    const t = await newToken(cfg);
    cfg.accessToken = t.token;
    cfg.accessUntil = t.until;
  } catch (e) {
    if (!(e instanceof ZoomError)) throw e;
    return json({ error: e.message }, 400);
  }
  await save(db, cfg);
  let err = '';
  try { await sync(db, cfg); } catch (e) { if (!(e instanceof ZoomError)) throw e; err = e.message; }
  // Ook bij een fout niet meteen opnieuw: anders vraagt de pagina direct weer alles op.
  cfg.syncedAt = Date.now();
  cfg.lastError = err;
  await save(db, cfg);
  return json({ connected: true, error: err });
});
