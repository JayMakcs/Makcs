// Koppeling met Plaud (onofficieel): dezelfde web-API die web.plaud.ai zelf gebruikt.
// Plaud kan deze API zonder waarschuwing veranderen; dan stopt het ophalen tot dit bestand is aangepast.
//
// Inloggen gaat met een code die Plaud mailt:
//   1. POST /auth/otp-send-code { username: e-mail }      → { status, token }  (status -302 = ander land-server, zie data.domains.api)
//   2. POST /auth/otp-login     { code, token }           → { access_token }   (gebruikerstoken, ca. 300 dagen geldig)
// Opnames ophalen gaat met een werkruimtetoken (24 uur) dat we elke keer opnieuw maken:
//   GET  /team-app/workspaces/list?need_personal_workspace=true
//   POST /user-app/auth/workspace/token/<werkruimte>        → data.workspace_token
//   GET  /file/simple/web?skip&limit&is_trash=0&sort_by=start_time&is_desc=true → data_file_list[]
//   POST /ai/transsumm/<id>                                → data_result (transcript), data_result_summ (samenvatting)
const DEFAULT_BASE = 'https://api.plaud.ai';
// Plaud zit achter Cloudflare, dat verzoeken zonder browser-User-Agent weigert.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const TZ = 'Europe/Amsterdam';

export class PlaudError extends Error {
  constructor(message, { reconnect = false } = {}) { super(message); this.reconnect = reconnect; }
}

// Alleen https-adressen van plaud.ai (het land-adres komt uit Plaud's antwoord en wordt opgeslagen).
// Voor lokaal testen kan PLAUD_TEST_BASE naar een nepserver wijzen.
export function safeBase(base) {
  const test = process.env.PLAUD_TEST_BASE;
  if (test && base === test) return base;
  let u;
  try { u = new URL(base); } catch { throw new PlaudError('Ongeldig Plaud-adres.'); }
  if (u.protocol !== 'https:' || !(u.hostname === 'plaud.ai' || u.hostname.endsWith('.plaud.ai'))) throw new PlaudError('Ongeldig Plaud-adres.');
  return u.origin;
}
export const defaultBase = () => process.env.PLAUD_TEST_BASE || DEFAULT_BASE;

async function call(base, path, { token, method = 'GET', body } = {}) {
  const headers = { 'content-type': 'application/json', 'user-agent': UA };
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(safeBase(base) + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  } catch {
    throw new PlaudError('Plaud is nu niet bereikbaar. Probeer het later opnieuw.');
  }
  if (res.status === 401) throw new PlaudError('Plaud accepteert de koppeling niet meer. Koppel je Plaud opnieuw.', { reconnect: true });
  if (res.status === 429) throw new PlaudError('Plaud vraagt even te wachten. Probeer het over een paar minuten opnieuw.');
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new PlaudError(`Plaud gaf een fout (${res.status}). Probeer het later opnieuw.`);
  return data;
}

/* ---------- koppelen ---------- */
export async function sendCode(email, base = defaultBase(), hops = 0) {
  const data = await call(base, '/auth/otp-send-code', { method: 'POST', body: { username: email } });
  if (data.status === -302 && data.data?.domains?.api && hops < 3) return sendCode(email, safeBase(data.data.domains.api.replace(/\/+$/, '')), hops + 1);
  if (data.status !== 0 || !data.token) throw new PlaudError(data.msg ? `Plaud: ${data.msg}` : 'Plaud kon geen code sturen. Klopt het e-mailadres?');
  return { otpToken: data.token, base };
}

export async function verifyCode(code, otpToken, base) {
  const data = await call(base, '/auth/otp-login', { method: 'POST', body: { code, token: otpToken } });
  const token = data.access_token ?? data.data?.access_token;
  if (!token) throw new PlaudError('Die code klopt niet (of is verlopen). Vraag een nieuwe code aan.');
  return token;
}

/* ---------- opnames ---------- */
async function workspaceToken(userToken, base, workspaceId) {
  let id = workspaceId;
  if (!id) {
    const list = await call(base, '/team-app/workspaces/list?need_personal_workspace=true', { token: userToken });
    const ws = list.data?.workspaces || [];
    if (!ws.length) throw new PlaudError('Je Plaud-account heeft geen werkruimte.');
    id = (ws.find((w) => w.workspace_type === '0') || ws[0]).workspace_id;
  }
  const r = await call(base, `/user-app/auth/workspace/token/${encodeURIComponent(id)}`, { token: userToken, method: 'POST', body: {} });
  if (r.status !== 0 || !r.data?.workspace_token) {
    if (workspaceId) return workspaceToken(userToken, base, null); // opgeslagen werkruimte bestaat niet meer: opnieuw zoeken
    throw new PlaudError('Plaud gaf geen toegang tot je opnames.');
  }
  return { token: r.data.workspace_token, workspaceId: id };
}

// Nieuwste opnames eerst; stopt zodra we bij opnames van vóór `sinceMs` komen.
async function listRecordings(token, base, sinceMs, max = 300) {
  const out = [];
  for (let skip = 0; skip < max; skip += 50) {
    const page = await call(base, `/file/simple/web?skip=${skip}&limit=50&is_trash=0&sort_by=start_time&is_desc=true`, { token });
    const list = page.data_file_list || [];
    for (const f of list) {
      if (sinceMs && f.start_time < sinceMs) return out;
      out.push(f);
    }
    if (list.length < 50) break;
  }
  return out;
}

// Samenvatting in Plaud komt in verschillende vormen terug (tekst, JSON-tekst, object).
export function summaryText(input) {
  let obj = input;
  if (obj == null) return '';
  if (typeof obj === 'string') {
    const s = obj.trim();
    if (!s) return '';
    if (!s.startsWith('{') && !s.startsWith('[')) return s;
    try { obj = JSON.parse(s); } catch { return s; }
  }
  if (typeof obj !== 'object') return '';
  for (const k of ['ai_content', 'markdown']) if (typeof obj[k] === 'string' && obj[k].trim()) return obj[k].trim();
  if (typeof obj.content === 'string') return obj.content.trim();
  if (obj.content && typeof obj.content.markdown === 'string') return obj.content.markdown.trim();
  return '';
}

const clock = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
export function transcriptText(segments) {
  if (!Array.isArray(segments)) return '';
  return segments.map((s) => `[${clock(s.start_time || 0)}] ${s.speaker || s.original_speaker || 'Spreker'}: ${s.content || ''}`).join('\n');
}

async function details(token, base, id) {
  const r = await call(base, `/ai/transsumm/${encodeURIComponent(id)}`, { token, method: 'POST', body: {} });
  let summary = summaryText(r.data_result_summ);
  if (!summary && r.data_result_summ_mul) summary = summaryText(typeof r.data_result_summ_mul === 'string' ? r.data_result_summ_mul : JSON.stringify(r.data_result_summ_mul));
  if (!summary && Array.isArray(r.outline_result) && r.outline_result.length) summary = r.outline_result.map((o) => `- ${clock(o.start_time || 0)} ${o.topic}`).join('\n');
  return { summary, transcript: transcriptText(r.data_result) };
}

// Datum en tijd in Nederlandse tijd.
function localParts(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const FIRST_DAYS = 90;       // eerste keer: opnames van de laatste 90 dagen
const DETAIL_BUDGET = 12;    // per keer maximaal zoveel samenvattingen ophalen (de rest volgt de volgende keer)

// Nieuwe opnames van één Plaud in de CALLendar zetten. Geeft { added, updated } terug.
export async function syncOwner(db, owner, { deadline = Date.now() + 40000 } = {}) {
  const [acc] = await db`SELECT * FROM plaud_accounts WHERE owner = ${owner}`;
  if (!acc || !acc.user_token) throw new PlaudError('Deze Plaud is nog niet gekoppeld.');
  try {
    const base = safeBase(acc.api_base);
    const ws = await workspaceToken(acc.user_token, base, acc.workspace_id);
    if (ws.workspaceId !== acc.workspace_id) await db`UPDATE plaud_accounts SET workspace_id = ${ws.workspaceId} WHERE owner = ${owner}`;

    // Vanaf een dag vóór de laatste opname die we al hebben (zo vangen we ook late uploads), of de laatste 90 dagen.
    const [{ newest }] = await db`SELECT max(plaud_start) AS newest FROM plaud_calls WHERE owner = ${owner} AND plaud_id IS NOT NULL`;
    const since = newest ? Number(newest) - 86400000 : Date.now() - FIRST_DAYS * 86400000;
    const files = await listRecordings(ws.token, base, since);
    const known = new Set((await db`SELECT plaud_id FROM plaud_calls WHERE owner = ${owner} AND plaud_id IS NOT NULL`).map((r) => r.plaud_id));

    let added = 0;
    for (const f of files) {
      if (!f.id || known.has(f.id)) continue;
      const { day, time } = localParts(f.start_time);
      const title = String(f.filename || 'Plaud-opname').slice(0, 200);
      await db`
        INSERT INTO plaud_calls (owner, day, start_time, who, title, minutes, plaud_id, plaud_start, plaud_pending, created_by)
        VALUES (${owner}, ${day}, ${time}, ${null}, ${title}, ${Math.max(0, Math.round((f.duration || 0) / 60000))}, ${f.id}, ${f.start_time}, true, 'Plaud')
        ON CONFLICT (plaud_id) DO NOTHING`;
      added++;
    }

    // Samenvatting en transcript ophalen voor opnames die die nog missen (Plaud maakt ze soms pas later).
    const pending = await db`
      SELECT id, plaud_id FROM plaud_calls
      WHERE owner = ${owner} AND plaud_pending AND plaud_id IS NOT NULL AND plaud_start > ${Date.now() - 30 * 86400000}
      ORDER BY plaud_start DESC LIMIT ${DETAIL_BUDGET}`;
    let updated = 0;
    for (const p of pending) {
      if (Date.now() > deadline) break;
      const d = await details(ws.token, base, p.plaud_id).catch((e) => { if (e.reconnect) throw e; return null; });
      if (!d) continue;
      await db`
        UPDATE plaud_calls SET summary = ${d.summary.slice(0, 20000) || null}, transcript = ${d.transcript.slice(0, 200000) || null},
          plaud_pending = ${!d.summary} WHERE id = ${p.id}`;
      if (d.summary || d.transcript) updated++;
    }
    // Ouder dan 30 dagen en nog steeds geen samenvatting: niet meer blijven proberen.
    await db`UPDATE plaud_calls SET plaud_pending = false WHERE owner = ${owner} AND plaud_pending AND plaud_start <= ${Date.now() - 30 * 86400000}`;

    await db`UPDATE plaud_accounts SET last_sync = now(), last_error = NULL WHERE owner = ${owner}`;
    return { added, updated };
  } catch (err) {
    const msg = err instanceof PlaudError ? err.message : 'Ophalen bij Plaud mislukte.';
    if (!(err instanceof PlaudError)) console.error(err);
    await db`UPDATE plaud_accounts SET last_error = ${msg}, last_sync = now() WHERE owner = ${owner}`;
    throw err instanceof PlaudError ? err : new PlaudError(msg);
  }
}
