// Kanalen → WhatsApp: gesprekken met kandidaten, contactpersonen en anderen.
// Met koppeling (WhatsApp Cloud API, lib/wa.js) komen berichten vanzelf binnen (webhook /api/wa-webhook), gaan
// berichten echt via WhatsApp de deur uit en antwoordt de bot (lib/wabot.js). Zonder koppeling zet je ontvangen
// berichten er met de hand bij en opent "Versturen" WhatsApp (wa.me-link) met de tekst klaar.
//   GET                    → { chats, templates, wa: { connected, bot, admin } }
//   GET ?settings=1        → koppeling en bot (alleen beheerders; zonder geheimen)
//   POST { action: 'settings-save', … }  (alleen beheerders)       → { settings }
//   POST { action: 'chat-bot', id, on }  bot aan/uit in een gesprek (aan = ook "medewerker nodig" weg) → { chat }
//   GET ?chat=ID           → { chat, messages }
//   GET ?search=tekst      → kandidaten en contactpersonen met een telefoonnummer (om een gesprek te starten)
//   POST { action: 'chat-save', id?, name, phone, linkType?, linkId?, linkName? }   → { chat }
//   POST { action: 'chat-status', id, status: 'open' | 'afgehandeld' }           → { chat }
//   POST { action: 'chat-delete', id, confirm: true }
//   POST { action: 'msg-add', chatId, dir: 'in' | 'uit', text, at?, via? }        → { message, chat }
//        via 'api' = echt versturen via WhatsApp (koppeling nodig; daarna zwijgt de bot in dit gesprek)
//   POST { action: 'msg-delete', id }                                              → { chat }
//   POST { action: 'tpl-save', id?, title, text }  /  { action: 'tpl-delete', id } → { templates }
import { waitUntil } from '@vercel/functions';
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { loadCfg, saveCfg, connected, aiKeyOf, sendText, phoneInfo, newVerifyToken, WaError, WINDOW_MS } from '../wa.js';
import { runBot, botReady } from '../wabot.js';

const STAFF = ['beheerder', 'medewerker'];
const LINKS = ['', 'kandidaat', 'contactpersoon'];
const STATUSES = ['open', 'afgehandeld'];
const line = (t, max) => String(t ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Berichttekst: regels blijven, overige stuurtekens weg.
const body = (t, max) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const ms = (t) => (t ? new Date(t).getTime() : null);
const candName = (d) => [d.first, d.middle, d.last].filter(Boolean).join(' ').trim() || d.name || '';

// Telefoonnummer → internationaal, alleen cijfers (zoals wa.me het wil): 06 12345678 → 31612345678.
export function waNumber(v) {
  const raw = String(v ?? '').trim();
  let n = raw.replace(/\D/g, '');
  if (!n) return '';
  if (raw.startsWith('+')) { /* al internationaal */ } else if (n.startsWith('00')) n = n.slice(2);
  else if (n.startsWith('0')) n = `31${n.slice(1)}`;
  else if (n.length === 9 && n.startsWith('6')) n = `31${n}`;
  return n.length >= 8 && n.length <= 15 ? n : '';
}

const chatShape = (r) => ({
  id: r.id, name: r.name, phone: r.phone, linkType: r.link_type || '', linkId: r.link_id || '', linkName: r.link_name || '',
  status: r.status, createdBy: r.created_by || '', createdAt: ms(r.created_at),
  lastAt: ms(r.last_at), lastText: r.last_text || '', lastDir: r.last_dir || '', lastVia: r.last_via || '', count: r.n ?? 0,
  lastInAt: ms(r.last_in_at), windowOpen: Boolean(r.last_in_at && Date.now() - new Date(r.last_in_at).getTime() < WINDOW_MS),
  botOn: r.bot_on !== false, needsHuman: r.needs_human === true, humanReason: r.human_reason || '', botNote: r.bot_note || '',
});
const msgShape = (r) => ({ id: r.id, dir: r.dir, text: r.text, at: ms(r.at), by: r.by_name || '', via: r.via, status: r.status || '', error: r.error || '' });
const waInfo = (cfg, user) => ({ connected: connected(cfg), bot: botReady(cfg), admin: user.role === 'beheerder' });
// Zonder geheimen: alleen of ze zijn ingevuld.
function settingsOut(cfg, request, users) {
  const origin = new URL(request.url).origin;
  return {
    hasToken: Boolean(cfg.token), phoneId: cfg.phoneId || '', hasAppSecret: Boolean(cfg.appSecret), verifyToken: cfg.verifyToken || '',
    webhookUrl: `${origin}/api/wa-webhook`, hasAiKey: Boolean(cfg.aiKey), aiFromEnv: !cfg.aiKey && Boolean(process.env.ANTHROPIC_API_KEY),
    botOn: cfg.botOn === true, instructions: cfg.instructions || '', intakeFrom: cfg.intakeFrom || '09:00', intakeTo: cfg.intakeTo || '17:00',
    intakeOwner: cfg.intakeOwner || '', number: cfg.number || '', numberName: cfg.numberName || '',
    connected: connected(cfg), botReady: botReady(cfg), users,
  };
}
// Op de achtergrond laten doorlopen (Vercel) of gewoon afwachten (lokaal).
const later = (p) => { const w = p.catch((e) => console.error('whatsapp-bot', e)); if (process.env.VERCEL) waitUntil(w); else return w; return null; };

async function chatOf(db, id) {
  const [r] = await db`
    SELECT c.*, m.text AS last_text, m.dir AS last_dir, m.via AS last_via, (SELECT count(*)::int FROM wa_messages WHERE chat_id = c.id) AS n
    FROM wa_chats c
    LEFT JOIN LATERAL (SELECT text, dir, via FROM wa_messages WHERE chat_id = c.id ORDER BY at DESC, id DESC LIMIT 1) m ON true
    WHERE c.id = ${id}`;
  return r ? chatShape(r) : null;
}
async function templates(db) {
  const rows = await db`SELECT id, title, text FROM wa_templates ORDER BY lower(title), id`;
  return rows.map((r) => ({ id: r.id, title: r.title, text: r.text }));
}

async function staffUsers(db) {
  return (await db`SELECT username, name FROM users WHERE role IN ('beheerder', 'medewerker') ORDER BY lower(name)`).map((u) => ({ username: u.username, name: u.name }));
}

export const GET = handler(async (request) => {
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const p = new URL(request.url).searchParams;

  if (p.has('settings')) {
    if (user.role !== 'beheerder') return json({ error: 'Alleen beheerders kunnen de koppeling instellen.' }, 403);
    const cfg = await loadCfg(db);
    if (!cfg.verifyToken) { cfg.verifyToken = newVerifyToken(); await saveCfg(db, cfg); }
    return json({ settings: settingsOut(cfg, request, await staffUsers(db)) });
  }

  if (p.has('chat')) {
    const id = Number(p.get('chat'));
    const chat = Number.isInteger(id) ? await chatOf(db, id) : null;
    if (!chat) return json({ error: 'Dit gesprek bestaat niet (meer).' }, 404);
    const rows = await db`SELECT * FROM wa_messages WHERE chat_id = ${id} ORDER BY at, id LIMIT 2000`;
    return json({ chat, messages: rows.map(msgShape) });
  }

  if (p.has('search')) {
    const q = line(p.get('search'), 60).toLowerCase();
    if (q.length < 2) return json({ items: [] });
    const like = `%${q.replace(/[%_\\]/g, '')}%`;
    const digits = q.replace(/\D/g, '');
    const cands = await db`
      SELECT id, data FROM candidates
      WHERE coalesce(nullif(data->>'mobile', ''), data->>'phone', '') <> ''
        AND (lower(concat_ws(' ', data->>'first', data->>'middle', data->>'last', data->>'name')) LIKE ${like}
             OR (${digits.length >= 4} AND regexp_replace(concat_ws(' ', data->>'mobile', data->>'phone'), '\\D', '', 'g') LIKE ${`%${digits}%`}))
      ORDER BY data->>'first', data->>'last' LIMIT 8`;
    const contacts = await db`
      SELECT k.id AS client_id, k.data->>'name' AS client, c AS contact
      FROM clients k, jsonb_array_elements(CASE WHEN jsonb_typeof(k.data->'contacts') = 'array' THEN k.data->'contacts' ELSE '[]'::jsonb END) c
      WHERE coalesce(nullif(c->>'mobile', ''), c->>'phone', '') <> ''
        AND (lower(concat_ws(' ', c->>'first', c->>'last', k.data->>'name')) LIKE ${like}
             OR (${digits.length >= 4} AND regexp_replace(concat_ws(' ', c->>'mobile', c->>'phone'), '\\D', '', 'g') LIKE ${`%${digits}%`}))
      LIMIT 8`;
    const items = [
      ...cands.map((r) => ({ type: 'kandidaat', id: r.id, name: candName(r.data) || 'Kandidaat', phone: r.data.mobile || r.data.phone, sub: 'Kandidaat' })),
      ...contacts.map((r) => {
        const c = r.contact || {};
        return { type: 'contactpersoon', id: `${r.client_id}:${c.id || ''}`, name: [c.first, c.last].filter(Boolean).join(' ') || 'Contactpersoon', phone: c.mobile || c.phone, sub: `Contactpersoon · ${r.client || 'klant'}` };
      }),
    ].map((x) => ({ ...x, phone: waNumber(x.phone) })).filter((x) => x.phone);
    return json({ items });
  }

  const rows = await db`
    SELECT c.*, m.text AS last_text, m.dir AS last_dir, m.via AS last_via, coalesce(n.n, 0) AS n
    FROM wa_chats c
    LEFT JOIN LATERAL (SELECT text, dir, via FROM wa_messages WHERE chat_id = c.id ORDER BY at DESC, id DESC LIMIT 1) m ON true
    LEFT JOIN (SELECT chat_id, count(*)::int AS n FROM wa_messages GROUP BY chat_id) n ON n.chat_id = c.id
    ORDER BY c.last_at DESC NULLS LAST, c.id DESC LIMIT 1000`;
  return json({ chats: rows.map(chatShape), templates: await templates(db), wa: waInfo(await loadCfg(db), user) });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  const id = Number(b.id);
  const who = user.name || user.username;

  if (b.action === 'settings-save') {
    if (user.role !== 'beheerder') return json({ error: 'Alleen beheerders kunnen de koppeling instellen.' }, 403);
    const cfg = await loadCfg(db);
    const secret = (v) => String(v ?? '').trim();
    if (b.clearWa === true) { delete cfg.token; delete cfg.phoneId; delete cfg.appSecret; delete cfg.number; delete cfg.numberName; cfg.botOn = false; }
    if (b.clearAi === true) delete cfg.aiKey;
    if (secret(b.token)) cfg.token = secret(b.token).slice(0, 600);
    const phoneChanged = b.phoneId !== undefined && String(b.phoneId).trim() !== (cfg.phoneId || '');
    if (b.phoneId !== undefined) { const v = secret(b.phoneId); if (v && !/^\d{5,30}$/.test(v)) return json({ error: 'Het Phone number ID bestaat alleen uit cijfers.' }, 400); cfg.phoneId = v; }
    if (secret(b.appSecret)) cfg.appSecret = secret(b.appSecret).slice(0, 200);
    if (secret(b.aiKey)) { if (!/^sk-ant-/.test(secret(b.aiKey))) return json({ error: 'Een Claude API-sleutel begint met sk-ant-.' }, 400); cfg.aiKey = secret(b.aiKey).slice(0, 300); }
    if (b.instructions !== undefined) cfg.instructions = body(b.instructions, 12000);
    for (const k of ['intakeFrom', 'intakeTo']) if (b[k] !== undefined) { if (!/^([01]\d|2[0-3]):(00|30)$/.test(String(b[k]))) return json({ error: 'Kies intaketijden op een heel of half uur.' }, 400); cfg[k] = String(b[k]); }
    if ((cfg.intakeFrom || '09:00') >= (cfg.intakeTo || '17:00')) return json({ error: 'De intaketijd "tot" moet na "van" liggen.' }, 400);
    if (b.intakeOwner !== undefined) {
      const o = line(b.intakeOwner, 60);
      if (o && !(await staffUsers(db)).some((u) => u.username === o)) return json({ error: 'Kies een collega uit de lijst.' }, 400);
      cfg.intakeOwner = o;
    }
    if (!cfg.verifyToken) cfg.verifyToken = newVerifyToken();
    // Koppeling meteen controleren, zodat een fout nummer of sleutel direct opvalt.
    if (connected(cfg) && (secret(b.token) || phoneChanged || b.test === true)) {
      try { const info = await phoneInfo(cfg); cfg.number = info.number; cfg.numberName = info.name; } catch (e) {
        if (e instanceof WaError) return json({ error: e.message }, 400);
        throw e;
      }
    }
    if (b.botOn !== undefined) {
      if (b.botOn === true && !(connected(cfg) && aiKeyOf(cfg))) return json({ error: 'Vul eerst de WhatsApp-koppeling en de Claude API-sleutel in.' }, 400);
      cfg.botOn = b.botOn === true;
    }
    await saveCfg(db, cfg);
    return json({ settings: settingsOut(cfg, request, await staffUsers(db)) });
  }

  if (b.action === 'chat-bot') {
    const on = b.on === true;
    // Aan of uit: in beide gevallen is "medewerker nodig" afgehandeld (uit = een collega neemt het over).
    const res = await db`UPDATE wa_chats SET bot_on = ${on}, needs_human = false, human_reason = NULL WHERE id = ${id} RETURNING id`;
    if (!res.length) return json({ error: 'Dit gesprek bestaat niet (meer).' }, 404);
    // Bot weer aan en wacht er nog een bericht op antwoord? Dan antwoordt hij nu.
    if (on) await later(runBot(db, id));
    return json({ chat: await chatOf(db, id) });
  }

  if (b.action === 'chat-save') {
    const name = line(b.name, 80);
    const phone = waNumber(b.phone);
    const linkType = LINKS.includes(b.linkType) ? b.linkType : '';
    if (!name) return json({ error: 'Vul een naam in.' }, 400);
    if (!phone) return json({ error: 'Vul een geldig mobiel nummer in, bijv. 06 12345678 of +32 470 12 34 56.' }, 400);
    const [dup] = await db`SELECT id, name FROM wa_chats WHERE phone = ${phone} AND id <> ${Number.isInteger(id) ? id : 0}`;
    if (dup) return json({ error: `Met dit nummer is er al een gesprek: ${dup.name}.`, existing: dup.id }, 409);
    const link = { link_type: linkType, link_id: linkType ? line(b.linkId, 80) : '', link_name: linkType ? line(b.linkName, 120) : '' };
    let rowId = id;
    if (Number.isInteger(id) && id > 0) {
      const res = await db`UPDATE wa_chats SET name = ${name}, phone = ${phone}, ${db(link)} WHERE id = ${id} RETURNING id`;
      if (!res.length) return json({ error: 'Dit gesprek bestaat niet (meer).' }, 404);
    } else {
      [{ id: rowId }] = await db`INSERT INTO wa_chats ${db({ name, phone, ...link, created_by: who })} RETURNING id`;
    }
    return json({ chat: await chatOf(db, rowId) });
  }

  if (b.action === 'chat-status') {
    if (!STATUSES.includes(b.status)) return json({ error: 'Ongeldige status.' }, 400);
    const res = await db`UPDATE wa_chats SET status = ${b.status} WHERE id = ${id} RETURNING id`;
    if (!res.length) return json({ error: 'Dit gesprek bestaat niet (meer).' }, 404);
    return json({ chat: await chatOf(db, id) });
  }

  if (b.action === 'chat-delete') {
    if (b.confirm !== true) return json({ error: 'Bevestig het verwijderen.' }, 400);
    await db`DELETE FROM wa_chats WHERE id = ${id}`;
    return json({ ok: true });
  }

  if (b.action === 'msg-add') {
    const chatId = Number(b.chatId);
    const dir = b.dir === 'in' ? 'in' : b.dir === 'uit' ? 'uit' : null;
    const text = body(b.text, 4000);
    if (!dir) return json({ error: 'Ongeldig bericht.' }, 400);
    if (!text) return json({ error: 'Typ eerst een bericht.' }, 400);
    let at = b.at ? new Date(b.at) : new Date();
    if (Number.isNaN(at.getTime())) return json({ error: 'Ongeldige tijd.' }, 400);
    if (at.getTime() > Date.now() + 5 * 60000) return json({ error: 'De tijd ligt in de toekomst.' }, 400);
    if (at.getTime() < Date.now() - 5 * 365 * 86400000) at = new Date();
    const via = dir === 'uit' && ['link', 'api'].includes(b.via) ? b.via : 'hand';
    const [chat] = await db`SELECT id, phone, last_in_at FROM wa_chats WHERE id = ${chatId}`;
    if (!chat) return json({ error: 'Dit gesprek bestaat niet (meer).' }, 404);
    let wamid = null;
    if (via === 'api') {
      const cfg = await loadCfg(db);
      if (!connected(cfg)) return json({ error: 'WhatsApp is nog niet gekoppeld.' }, 400);
      if (!chat.last_in_at || Date.now() - new Date(chat.last_in_at).getTime() > WINDOW_MS) {
        return json({ error: 'Het laatste bericht van deze persoon is langer dan 24 uur geleden (of er is nog niets ontvangen). WhatsApp staat dan alleen een goedgekeurd sjabloon toe; stuur het via "Open in WhatsApp".', window: false }, 409);
      }
      try { wamid = await sendText(cfg, chat.phone, text); } catch (e) {
        if (e instanceof WaError) return json({ error: e.message, window: e.code !== 131047 }, e.code === 131047 ? 409 : 502);
        throw e;
      }
      at = new Date();
    }
    const [m] = await db.begin(async (tx) => {
      const rows = await tx`INSERT INTO wa_messages ${tx({ chat_id: chatId, dir, text, at, by_name: who, via, wamid, status: via === 'api' ? 'sent' : null })} RETURNING *`;
      // Een collega antwoordt zelf: de mens neemt het over, de bot zwijgt in dit gesprek.
      if (dir === 'uit' && via !== 'hand') await tx`UPDATE wa_chats SET bot_on = false, needs_human = false, human_reason = NULL WHERE id = ${chatId}`;
      // Een nieuw bericht van de ander zet een afgehandeld gesprek weer open.
      await tx`UPDATE wa_chats SET last_at = (SELECT max(at) FROM wa_messages WHERE chat_id = ${chatId}),
        status = CASE WHEN ${dir} = 'in' THEN 'open' ELSE status END,
        last_in_at = CASE WHEN ${dir} = 'in' AND ${via} = 'whatsapp' THEN greatest(coalesce(last_in_at, ${at}), ${at}) ELSE last_in_at END WHERE id = ${chatId}`;
      return rows;
    });
    return json({ message: msgShape(m), chat: await chatOf(db, chatId) });
  }

  if (b.action === 'msg-delete') {
    const [m] = await db`DELETE FROM wa_messages WHERE id = ${id} RETURNING chat_id`;
    if (!m) return json({ error: 'Dit bericht bestaat niet (meer).' }, 404);
    await db`UPDATE wa_chats SET last_at = (SELECT max(at) FROM wa_messages WHERE chat_id = ${m.chat_id}) WHERE id = ${m.chat_id}`;
    return json({ chat: await chatOf(db, m.chat_id) });
  }

  if (b.action === 'tpl-save') {
    const title = line(b.title, 60);
    const text = body(b.text, 2000);
    if (!title || !text) return json({ error: 'Vul een titel en een tekst in.' }, 400);
    if (Number.isInteger(id) && id > 0) await db`UPDATE wa_templates SET title = ${title}, text = ${text} WHERE id = ${id}`;
    else await db`INSERT INTO wa_templates ${db({ title, text, created_by: who })}`;
    return json({ templates: await templates(db) });
  }

  if (b.action === 'tpl-delete') {
    await db`DELETE FROM wa_templates WHERE id = ${id}`;
    return json({ templates: await templates(db) });
  }

  return json({ error: 'Onbekende actie.' }, 400);
});
