// Versleuteling van gevoelige persoonsgegevens in de database (AES-256-GCM, versleuteld én beveiligd tegen knoeien).
// De sleutel staat alleen in de omgevingsvariabele DATA_KEY op Vercel (32 willekeurige bytes, base64), nooit in de code
// of de database. Zonder sleutel werkt alles gewoon, maar onversleuteld; zodra de sleutel er is, worden bestaande
// gegevens bij het opstarten vanzelf versleuteld (zie migrate()).
//
// Versleuteld:
//   - documenten van kandidaten (tabel files, kolom bytes): paspoort, ID, VCA enz.
//   - geboortedatum en woonadres (straat, postcode) van kandidaten (candidates.data)
//   - dezelfde antwoorden in de onboarding (onboarding.answers)
// Naam, e-mail en telefoon blijven leesbaar: daarop zoekt en koppelt de app (WhatsApp, Calendly, Zoom, onboarding).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const PREFIX = 'enc:v1:';
const MAGIC = Buffer.from('MKENC1'); // begin van een versleuteld bestand
export const CANDIDATE_FIELDS = ['birth', 'street', 'zip'];
export const ONBOARDING_FIELDS = ['birth', 'address'];

let cached;
function key() {
  if (cached !== undefined) return cached;
  const raw = (process.env.DATA_KEY || '').trim();
  const k = raw ? Buffer.from(raw, 'base64') : null;
  if (raw && (!k || k.length !== 32)) throw new Error('DATA_KEY moet 32 bytes zijn (base64).');
  cached = k;
  return cached;
}
export const encryptionOn = () => Boolean(key());
// Voor de melding op Start: 'aan', 'uit' (geen DATA_KEY) of 'ongeldig' (DATA_KEY is geen 32 bytes base64).
export function encryptionState() {
  try { return key() ? 'aan' : 'uit'; } catch { return 'ongeldig'; }
}

function seal(plain) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}
function open(buf) {
  if (!key()) throw new Error('Versleutelde gegevens, maar DATA_KEY ontbreekt.');
  const d = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
}

// Losse waarde (tekst, getal of object) → "enc:v1:…"; zonder sleutel blijft hij zoals hij is.
export function encValue(v) {
  if (v == null || v === '' || !key() || (typeof v === 'string' && v.startsWith(PREFIX))) return v;
  return PREFIX + seal(Buffer.from(JSON.stringify(v))).toString('base64');
}
export function decValue(v) {
  if (typeof v !== 'string' || !v.startsWith(PREFIX)) return v;
  return JSON.parse(open(Buffer.from(v.slice(PREFIX.length), 'base64')).toString('utf8'));
}
export const isSealed = (v) => typeof v === 'string' && v.startsWith(PREFIX);

// Velden in een object (bijv. candidates.data) versleutelen of terug leesbaar maken; geeft een nieuw object.
export function sealFields(obj, fields) {
  if (!obj || !key()) return obj;
  const out = { ...obj };
  for (const f of fields) if (f in out) out[f] = encValue(out[f]);
  return out;
}
export function openFields(obj, fields) {
  if (!obj) return obj;
  let out = obj;
  for (const f of fields) {
    if (isSealed(obj[f])) {
      if (out === obj) out = { ...obj };
      out[f] = decValue(obj[f]);
    }
  }
  return out;
}

// Bestanden (bytea).
export function encBytes(buf) {
  if (!key() || isSealedBytes(buf)) return buf;
  return Buffer.concat([MAGIC, seal(buf)]);
}
export const isSealedBytes = (buf) => Buffer.isBuffer(buf) && buf.length > MAGIC.length && buf.subarray(0, MAGIC.length).equals(MAGIC);
export const decBytes = (buf) => (isSealedBytes(buf) ? open(buf.subarray(MAGIC.length)) : buf);

// Bestaande gegevens versleutelen zodra er een sleutel is. In kleine porties met een tijdslimiet, zodat een aanvraag
// nooit lang duurt; zolang er nog iets over is, gaat het hooguit eens per 2 minuten verder. Daarna gebeurt er niets meer.
let migrated = false;
let lastRun = 0;
export async function migrate(db) {
  if (migrated || !key() || Date.now() - lastRun < 120000) return;
  lastRun = Date.now();
  const until = Date.now() + 4000;
  while (Date.now() < until) {
    if (!(await migrateBatch(db))) { migrated = true; return; }
  }
}

async function migrateBatch(db) {
  let n = 0;
  const files = await db`SELECT id, bytes FROM files WHERE substring(bytes from 1 for 6) <> ${MAGIC} LIMIT 5`;
  for (const f of files) await db`UPDATE files SET bytes = ${encBytes(f.bytes)} WHERE id = ${f.id}`;
  n += files.length;
  const cands = await db`
    SELECT id, data FROM candidates
    WHERE (coalesce(data->>'birth', '') NOT IN ('') AND data->>'birth' NOT LIKE 'enc:v1:%')
       OR (coalesce(data->>'street', '') NOT IN ('') AND data->>'street' NOT LIKE 'enc:v1:%')
       OR (coalesce(data->>'zip', '') NOT IN ('') AND data->>'zip' NOT LIKE 'enc:v1:%')
    LIMIT 200`;
  for (const c of cands) {
    const patch = {};
    for (const f of CANDIDATE_FIELDS) if (c.data[f] != null && c.data[f] !== '' && !isSealed(c.data[f])) patch[f] = encValue(c.data[f]);
    await db`UPDATE candidates SET data = data || ${db.json(patch)} WHERE id = ${c.id}`;
  }
  n += cands.length;
  const obs = await db`
    SELECT username, answers FROM onboarding
    WHERE (jsonb_typeof(answers->'birth') = 'string' AND answers->>'birth' NOT IN ('') AND answers->>'birth' NOT LIKE 'enc:v1:%')
       OR jsonb_typeof(answers->'address') = 'object'
    LIMIT 200`;
  for (const o of obs) {
    const patch = {};
    for (const f of ONBOARDING_FIELDS) if (o.answers[f] != null && o.answers[f] !== '' && !isSealed(o.answers[f])) patch[f] = encValue(o.answers[f]);
    await db`UPDATE onboarding SET answers = answers || ${db.json(patch)} WHERE username = ${o.username}`;
  }
  n += obs.length;
  return n;
}
