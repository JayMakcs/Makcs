// Koppeling met Plaud (onofficieel): dezelfde web-API die web.plaud.ai zelf gebruikt.
// Plaud kan deze API zonder waarschuwing veranderen; dan stopt het ophalen tot dit bestand is aangepast.
//
// Inloggen gaat met een code die Plaud mailt:
//   1. POST /auth/otp-send-code { username: e-mail }      → { status, token }  (status -302 = ander land-server, zie data.domains.api)
//   2. POST /auth/otp-login     { code, token }           → { access_token }   (gebruikerstoken, ca. 300 dagen geldig)
// Opnames ophalen gaat met een werkruimtetoken (24 uur) dat we elke keer opnieuw maken:
//   GET  /team-app/workspaces/list?need_personal_workspace=true
//   POST /user-app/auth/workspace/token/<werkruimte>        → data.workspace_token
//   GET  /file-app/v4/recordings/all (Plaud 4.0) of anders het oude /file/simple/web → lijst met opnames
//   GET  /file-app/v4/files/detail/<id> (Plaud 4.0): starttijd, duur en links naar samenvatting en transcript
//   POST /ai/transsumm/<id>                                → data_result (transcript), data_result_summ (samenvatting)
import { gunzipSync } from 'node:zlib';
import { cleanSummary } from '../public/js/plaudtext.js';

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
  if (test && /^http:\/\/127\.0\.0\.1:\d+$/.test(base)) return base; // alleen bij lokaal testen
  let u;
  try { u = new URL(base); } catch { throw new PlaudError('Ongeldig Plaud-adres.'); }
  if (u.protocol !== 'https:' || !(u.hostname === 'plaud.ai' || u.hostname.endsWith('.plaud.ai'))) throw new PlaudError('Ongeldig Plaud-adres.');
  return u.origin;
}
export const defaultBase = () => process.env.PLAUD_TEST_BASE || DEFAULT_BASE;

// Plaud stuurt een account soms door naar zijn eigen land-server: { status: -302, data: { domains: { api } } }.
// Dat kan bij elke aanvraag gebeuren. `ctx.base` wordt dan bijgewerkt (en later opgeslagen) en de aanvraag herhaald.
async function call(ctx, path, opts = {}, hops = 0) {
  const data = await rawCall(ctx.base, path, opts);
  const next = data && data.status === -302 && data.data?.domains?.api;
  if (next && hops < 2) {
    ctx.base = safeBase(String(next).replace(/\/+$/, ''));
    return call(ctx, path, opts, hops + 1);
  }
  return data;
}

// Land-server uit het token zelf (claim "region", bijv. aws:eu-central-1).
const REGION_BASES = { 'aws:eu-central-1': 'https://api-euc1.plaud.ai', 'aws:ap-southeast-1': 'https://api-apse1.plaud.ai', 'aws:us-west-2': 'https://api.plaud.ai' };
export function baseFromToken(token) {
  try {
    const claims = JSON.parse(Buffer.from(String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return REGION_BASES[claims.region] || null;
  } catch { return null; }
}

async function rawCall(base, path, { token, method = 'GET', body } = {}) {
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
  const data = await rawCall(base, '/auth/otp-send-code', { method: 'POST', body: { username: email } });
  if (data.status === -302 && data.data?.domains?.api && hops < 3) return sendCode(email, safeBase(data.data.domains.api.replace(/\/+$/, '')), hops + 1);
  if (data.status !== 0 || !data.token) throw new PlaudError(data.msg ? `Plaud: ${data.msg}` : 'Plaud kon geen code sturen. Klopt het e-mailadres?');
  return { otpToken: data.token, base };
}

export async function verifyCode(code, otpToken, base) {
  const data = await call({ base }, '/auth/otp-login', { method: 'POST', body: { code, token: otpToken } });
  const token = data.access_token ?? data.data?.access_token;
  if (!token) throw new PlaudError('Die code klopt niet (of is verlopen). Vraag een nieuwe code aan.');
  return token;
}

/* ---------- opnames ---------- */
async function workspaceToken(userToken, ctx, workspaceId) {
  let id = workspaceId;
  if (!id) {
    const list = await call(ctx, '/team-app/workspaces/list?need_personal_workspace=true', { token: userToken });
    const ws = list.data?.workspaces || [];
    if (!ws.length) throw new PlaudError(`Plaud gaf geen werkruimte terug${list.msg ? ` (${list.msg})` : ''}.`);
    id = (ws.find((w) => w.workspace_type === '0') || ws[0]).workspace_id;
  }
  const r = await call(ctx, `/user-app/auth/workspace/token/${encodeURIComponent(id)}`, { token: userToken, method: 'POST', body: {} });
  if (r.status !== 0 || !r.data?.workspace_token) {
    if (workspaceId) return workspaceToken(userToken, ctx, null); // opgeslagen werkruimte bestaat niet meer: opnieuw zoeken
    throw new PlaudError(`Plaud gaf geen toegang tot je opnames${r.msg ? ` (${r.msg})` : ''}.`);
  }
  return { token: r.data.workspace_token, workspaceId: id };
}

// Alle werkruimtes van het account (persoonlijk én team), elk met een eigen werkruimtetoken.
async function allWorkspaceTokens(userToken, ctx) {
  const list = await call(ctx, '/team-app/workspaces/list?need_personal_workspace=true', { token: userToken });
  const ws = list.data?.workspaces || [];
  const out = [];
  for (const w of ws) {
    const r = await call(ctx, `/user-app/auth/workspace/token/${encodeURIComponent(w.workspace_id)}`, { token: userToken, method: 'POST', body: {} }).catch((e) => { if (e.reconnect) throw e; return null; });
    if (r?.status === 0 && r.data?.workspace_token) {
      out.push({ id: String(w.workspace_id), type: w.workspace_type === '0' ? 'persoonlijk' : 'team', name: w.workspace_name || w.name || '', token: r.data.workspace_token });
    }
  }
  return out;
}

// Plaud geeft tijden normaal in milliseconden; oudere/andere varianten in seconden.
const toMs = (t) => { const n = Number(t) || 0; return n > 0 && n < 1e12 ? n * 1000 : n; };
function normalize(f) {
  const secs = Number(f.start_time) > 0 && Number(f.start_time) < 1e12;
  return {
    id: String(f.id || f.file_id || ''),
    title: f.filename || f.file_name || f.fullname || 'Plaud-opname',
    start: toMs(f.start_time),
    durationMs: secs ? (Number(f.duration) || 0) * 1000 : Number(f.duration) || 0,
    serial: f.serial_number || null,
  };
}
const pageList = (p) => p.data_file_list ?? p.data?.data_file_list ?? (Array.isArray(p.data) ? p.data : []);

// Eén pagina opnames, nieuwste eerst. Geeft ook terug wat Plaud zei (voor de controle bij problemen).
async function listPage(token, ctx, skip) {
  const page = await call(ctx, `/file/simple/web?skip=${skip}&limit=50&is_trash=0&sort_by=start_time&is_desc=true`, { token });
  if (page.status !== undefined && page.status !== 0) throw new PlaudError(`Plaud weigerde de lijst met opnames${page.msg ? ` (${page.msg})` : ''}.`);
  return { list: pageList(page), keys: Object.keys(page) };
}

// Plaud 4.0: GET /file-app/v4/recordings/all?sort_by=created&sort_order=desc&page_size=50[&cursor=]
//   → data.items[] { file_id, name, duration_ms, created_at_show_ms }, data.next_cursor
// Geeft null als dit account nog de oude API gebruikt (dan valt de code terug op /file/simple/web).
async function listRecordingsV4(tokens, ctx, sinceMs, atLeast, info, max) {
  const out = [];
  for (const [i, token] of tokens.entries()) {
    let cursor = '';
    let pages = 0;
    out.length = 0;
    while (out.length < max && pages++ < 20) {
      const q = new URLSearchParams({ sort_by: 'created', sort_order: 'desc', page_size: '50' });
      if (cursor) q.set('cursor', cursor);
      const page = await call(ctx, `/file-app/v4/recordings/all?${q}`, { token }).catch((e) => { if (e.reconnect) throw e; return null; });
      if (!page || page.status !== 0 || !Array.isArray(page.data?.items)) {
        info.v4 = page ? `status ${page.status}${page.msg ? ` ${page.msg}` : ''}` : 'geen antwoord';
        if (i === tokens.length - 1 && !out.length) return null;
        break;
      }
      info.v4 = 'ok';
      info.tokenUsed = i ? 'gebruiker' : 'werkruimte';
      for (const it of page.data.items) {
        if (!it?.file_id) continue;
        const f = { id: String(it.file_id), title: it.name || 'Plaud-opname', start: toMs(it.created_at_show_ms), durationMs: Number(it.duration_ms) || 0, v4: true };
        if (sinceMs && f.start < sinceMs && out.length >= atLeast) { info.firstPage = out.length; return out; }
        out.push(f);
      }
      cursor = page.data.next_cursor;
      if (!cursor || !page.data.items.length) break;
    }
    if (info.v4 === 'ok' && (out.length || i === tokens.length - 1)) { info.firstPage = out.length; return out; }
  }
  return out.length ? out : null;
}

// Nieuwste opnames eerst; stopt bij opnames van vóór `sinceMs`. Is er dan niets, dan in elk geval de nieuwste `atLeast`.
async function listRecordings(tokens, ctx, sinceMs, atLeast, info, max = 300) {
  // Plaud 4.0 (sinds november 2026 voor alle accounts): nieuw adres, bladeren met een cursor.
  const v4 = await listRecordingsV4(tokens, ctx, sinceMs, atLeast, info, max);
  if (v4) return v4;
  // Eerst met het werkruimtetoken; levert dat niets op, dan met het gebruikerstoken (zo werkt het bij sommige accounts).
  let token = tokens[0];
  let first = await listPage(token, ctx, 0);
  info.tokenUsed = 'werkruimte';
  if (!first.list.length && tokens[1]) {
    const alt = await listPage(tokens[1], ctx, 0).catch(() => null);
    if (alt && alt.list.length) { first = alt; token = tokens[1]; info.tokenUsed = 'gebruiker'; }
  }
  info.responseKeys = first.keys;
  info.firstPage = first.list.length;
  if (first.list[0]) info.newestRaw = { start_time: first.list[0].start_time, duration: first.list[0].duration };

  const out = [];
  let list = first.list;
  for (let skip = 0; skip < max; skip += 50) {
    if (skip) list = (await listPage(token, ctx, skip)).list;
    for (const raw of list) {
      const f = normalize(raw);
      if (!f.id) continue;
      if (sinceMs && f.start < sinceMs && out.length >= atLeast) return out;
      out.push(f);
    }
    if (list.length < 50) break;
  }
  return out;
}

// Samenvatting in Plaud komt in verschillende vormen terug (tekst, JSON-tekst, object).
export function summaryText(input) {
  return cleanSummary(rawSummary(input));
}
function rawSummary(input) {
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

// Inhoud van Plaud (transcript/samenvatting) staat als (soms gzip-)bestand achter een tijdelijke link.
async function fetchContent(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) }).catch(() => null); // geen Plaud-token meesturen
  if (!res || !res.ok) return null;
  let buf = Buffer.from(await res.arrayBuffer());
  try { buf = gunzipSync(buf); } catch { /* niet ingepakt */ }
  const text = buf.toString('utf8');
  try { return JSON.parse(text); } catch { return text; }
}

function segmentsOf(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    for (const k of ['segments', 'trans_result', 'data_result', 'result', 'data', 'list']) if (Array.isArray(raw[k])) return raw[k];
    const vals = Object.values(raw);
    if (vals.length && vals.every((v) => v && typeof v === 'object' && 'content' in v)) return vals;
  }
  return [];
}

// Plaud 4.0: GET /file-app/v4/files/detail/<file_id> → data.meta { start_time, duration }, data.objects[] (TRANSCRIPT, SUMMARY, ...)
async function detailsV4(token, ctx, id, { content = true } = {}) {
  const r = await call(ctx, `/file-app/v4/files/detail/${encodeURIComponent(id)}`, { token });
  if (r.status !== 0 || !r.data) return null;
  const objs = (r.data.objects || []).filter((o) => o && (o.task_status === 1 || o.task_status == null));
  const pick = (type) => objs.find((o) => o.object_type === type && (o.content_url || o.content_id));
  const want = content ? [pick('SUMMARY'), pick('TRANSCRIPT')] : [];
  const missing = want.filter((o) => o && !o.content_url).map((o) => o.content_id);
  if (missing.length) {
    const u = await call(ctx, '/file-app/v4/files/content/url', { token, method: 'POST', body: { content_ids: missing } }).catch(() => null);
    const map = u?.data?.url_map || {};
    for (const o of want) if (o && !o.content_url) o.content_url = map[o.content_id];
  }
  const [sumObj, trObj] = want;
  const sumRaw = sumObj?.content_url ? await fetchContent(sumObj.content_url) : null;
  const trRaw = trObj?.content_url ? await fetchContent(trObj.content_url) : null;
  return {
    summary: sumRaw == null ? '' : summaryText(typeof sumRaw === 'string' ? sumRaw : JSON.stringify(sumRaw)),
    transcript: transcriptText(segmentsOf(trRaw)),
    start: toMs(r.data.meta?.start_time),
    durationMs: Number(r.data.meta?.duration) || 0,
    // serienummer van de Plaud waarmee is opgenomen (veldnaam verschilt soms)
    serial: String(r.data.meta?.serial_number || r.data.meta?.sn || r.data.meta?.device_sn || r.data.meta?.device_serial || r.data.node?.serial_number || r.data.serial_number || ''),
    metaKeys: Object.keys(r.data.meta || {}),
  };
}

async function details(token, ctx, id, opts = {}) {
  if (/^o?f_/.test(id)) return detailsV4(token, ctx, id, opts);
  if (opts.content === false) return { summary: '', transcript: '', serial: '' };
  const r = await call(ctx, `/ai/transsumm/${encodeURIComponent(id)}`, { token, method: 'POST', body: {} });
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
const DETAIL_BUDGET = 20;    // per keer maximaal zoveel opnames bijwerken (de rest volgt de volgende keer)
const CONTENT_DAYS = 30;     // samenvatting en transcript alleen voor opnames van de laatste 30 dagen

// Nieuwe opnames ophalen met de koppeling van `owner`. Alle opnames uit de (team)werkruimte komen in één gedeelde
// voorraad, met het serienummer van de Plaud waarop ze zijn gemaakt; elke CALLendar toont alleen die van zijn eigen Plaud.
// Geeft { added, updated } terug.
export async function syncOwner(db, owner, { deadline = Date.now() + 40000 } = {}) {
  const [acc] = await db`SELECT * FROM plaud_accounts WHERE owner = ${owner}`;
  if (!acc || !acc.user_token) throw new PlaudError('Deze Plaud is nog niet gekoppeld.');
  try {
    // Land-server: wat Plaud eerder doorgaf, anders wat in het token staat.
    const stored = safeBase(acc.api_base || defaultBase());
    const ctx = { base: stored === DEFAULT_BASE ? (baseFromToken(acc.user_token) || stored) : stored };
    // Alle werkruimtes lezen (persoonlijk én team): in een Plaud-team staan opnames in beide.
    // Lukt dat niet (sommige accounts), dan met het gebruikerstoken.
    const info = { server: '', at: new Date().toISOString(), workspaces: [] };
    let spaces = await allWorkspaceTokens(acc.user_token, ctx).catch((e) => { if (e.reconnect) throw e; info.workspaceError = e.message; return []; });
    if (!spaces.length) spaces = [{ id: '', type: 'gebruiker', name: '', token: acc.user_token }];
    const tokenFor = Object.fromEntries(spaces.map((w) => [w.id, w.token]));

    const known = new Set((await db`SELECT plaud_id FROM plaud_calls WHERE plaud_id IS NOT NULL`).map((r) => r.plaud_id));
    let added = 0;
    for (const w of spaces) {
      // Vanaf een dag vóór de laatste opname die we uit deze ruimte al hebben, of de laatste 90 dagen.
      const [{ newest }] = await db`SELECT max(plaud_start) AS newest FROM plaud_calls WHERE plaud_id IS NOT NULL AND COALESCE(plaud_ws, '') = ${w.id}`;
      const since = newest ? Number(newest) - 86400000 : Date.now() - FIRST_DAYS * 86400000;
      const wi = {};
      const files = await listRecordings([w.token], ctx, since, newest ? 0 : 20, wi).catch((e) => { if (e.reconnect) throw e; wi.error = e.message; return []; });
      // Eerder opgehaalde opnames zonder bekende werkruimte: nu weten we waar ze staan.
      const ids = files.map((f) => f.id).filter(Boolean);
      if (ids.length) await db`UPDATE plaud_calls SET plaud_ws = ${w.id} WHERE plaud_ws IS NULL AND plaud_id = ANY(${ids})`;
      let n = 0;
      for (const f of files) {
        if (!f.id || known.has(f.id) || !f.start) continue;
        known.add(f.id);
        const { day, time } = localParts(f.start);
        const title = String(f.title).slice(0, 200);
        await db`
          INSERT INTO plaud_calls (owner, day, start_time, who, title, minutes, plaud_id, plaud_start, plaud_pending, plaud_serial, plaud_ws, created_by)
          VALUES (${owner}, ${day}, ${time}, ${null}, ${title}, ${Math.max(0, Math.round(f.durationMs / 60000))}, ${f.id}, ${f.start}, true, ${f.serial || null}, ${w.id}, 'Plaud')
          ON CONFLICT (plaud_id) DO NOTHING`;
        n++;
      }
      added += n;
      info.workspaces.push({ type: w.type, name: w.name, found: files.length, added: n, api: wi.v4 || '', error: wi.error || undefined, newest: files[0] ? new Date(files[0].start).toISOString() : undefined });
    }
    info.server = new URL(ctx.base).host;
    if (ctx.base !== acc.api_base) await db`UPDATE plaud_accounts SET api_base = ${ctx.base} WHERE owner = ${owner}`;

    // Details bijwerken: eerst opnames waarvan we de Plaud (serienummer) nog niet weten, dan ontbrekende samenvattingen.
    const recent = Date.now() - CONTENT_DAYS * 86400000;
    const pending = await db`
      SELECT id, plaud_id, plaud_start, plaud_ws FROM plaud_calls
      WHERE plaud_id IS NOT NULL AND NOT hidden AND (plaud_serial IS NULL OR (plaud_pending AND plaud_start > ${recent}))
      ORDER BY (plaud_serial IS NULL) DESC, plaud_start DESC LIMIT ${DETAIL_BUDGET}`;
    let updated = 0;
    for (const p of pending) {
      if (Date.now() > deadline) break;
      const withContent = Number(p.plaud_start) > recent;
      // Eerst het token van de eigen werkruimte, anders de andere proberen.
      const tries = [tokenFor[p.plaud_ws || ''], ...spaces.map((w) => w.token)].filter((t, i, a) => t && a.indexOf(t) === i);
      let d = null;
      for (const t of tries) {
        d = await details(t, ctx, p.plaud_id, { content: withContent }).catch((e) => { if (e.reconnect) throw e; return null; });
        if (d) break;
      }
      if (!d) {
        // Niet op te vragen: niet blijven proberen (anders blokkeert hij de rest).
        await db`UPDATE plaud_calls SET plaud_serial = COALESCE(plaud_serial, ''), plaud_pending = false WHERE id = ${p.id}`;
        continue;
      }
      // Serienummer onbekend bij Plaud? Dan '' zodat we het niet blijven proberen.
      await db`UPDATE plaud_calls SET plaud_serial = COALESCE(NULLIF(${d.serial || ''}, ''), plaud_serial, '') WHERE id = ${p.id}`;
      if (!info.metaKeys && d.metaKeys) info.metaKeys = d.metaKeys; // controle: welke velden Plaud bij een opname geeft
      if (withContent) {
        await db`
          UPDATE plaud_calls SET summary = ${d.summary.slice(0, 20000) || null}, transcript = ${d.transcript.slice(0, 200000) || null},
            plaud_pending = ${!d.summary} WHERE id = ${p.id}`;
        if (d.summary || d.transcript) updated++;
      }
      // Plaud 4.0 geeft de echte starttijd en duur pas in de details.
      if (d.start) {
        const { day, time } = localParts(d.start);
        await db`UPDATE plaud_calls SET day = ${day}, start_time = ${time}, plaud_start = ${d.start},
          minutes = ${d.durationMs ? Math.round(d.durationMs / 60000) : db`minutes`} WHERE id = ${p.id}`;
      }
    }
    // Ouder dan 30 dagen en nog steeds geen samenvatting: niet meer blijven proberen.
    await db`UPDATE plaud_calls SET plaud_pending = false WHERE plaud_pending AND plaud_start <= ${recent}`;

    info.added = added;
    info.summaries = updated;
    await db`UPDATE plaud_accounts SET last_sync = now(), last_error = NULL, last_info = ${db.json(info)} WHERE owner = ${owner}`;
    return { added, updated };
  } catch (err) {
    const msg = err instanceof PlaudError ? err.message : 'Ophalen bij Plaud mislukte.';
    if (!(err instanceof PlaudError)) console.error(err);
    await db`UPDATE plaud_accounts SET last_error = ${msg}, last_sync = now() WHERE owner = ${owner}`;
    throw err instanceof PlaudError ? err : new PlaudError(msg);
  }
}
