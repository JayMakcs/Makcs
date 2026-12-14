// Kanalen → WhatsApp: gesprekken met kandidaten, contactpersonen en anderen, zonder koppeling met WhatsApp zelf.
// Berichten die binnenkomen zet je er met de hand bij; "Versturen" bewaart het bericht hier en opent WhatsApp
// (wa.me-link) met de tekst klaar, zodat je hem daar met één tik verstuurt. Er gaat niets automatisch naar WhatsApp.
//   GET                    → { chats, templates }
//   GET ?chat=ID           → { chat, messages }
//   GET ?search=tekst      → kandidaten en contactpersonen met een telefoonnummer (om een gesprek te starten)
//   POST { action: 'chat-save', id?, name, phone, linkType?, linkId?, linkName? }   → { chat }
//   POST { action: 'chat-status', id, status: 'open' | 'afgehandeld' }           → { chat }
//   POST { action: 'chat-delete', id, confirm: true }
//   POST { action: 'msg-add', chatId, dir: 'in' | 'uit', text, at?, via? }        → { message, chat }
//   POST { action: 'msg-delete', id }                                              → { chat }
//   POST { action: 'tpl-save', id?, title, text }  /  { action: 'tpl-delete', id } → { templates }
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';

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
  lastAt: ms(r.last_at), lastText: r.last_text || '', lastDir: r.last_dir || '', count: r.n ?? 0,
});
const msgShape = (r) => ({ id: r.id, dir: r.dir, text: r.text, at: ms(r.at), by: r.by_name || '', via: r.via });

async function chatOf(db, id) {
  const [r] = await db`
    SELECT c.*, m.text AS last_text, m.dir AS last_dir, (SELECT count(*)::int FROM wa_messages WHERE chat_id = c.id) AS n
    FROM wa_chats c
    LEFT JOIN LATERAL (SELECT text, dir FROM wa_messages WHERE chat_id = c.id ORDER BY at DESC, id DESC LIMIT 1) m ON true
    WHERE c.id = ${id}`;
  return r ? chatShape(r) : null;
}
async function templates(db) {
  const rows = await db`SELECT id, title, text FROM wa_templates ORDER BY lower(title), id`;
  return rows.map((r) => ({ id: r.id, title: r.title, text: r.text }));
}

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, STAFF);
  if (error) return error;
  const p = new URL(request.url).searchParams;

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
    SELECT c.*, m.text AS last_text, m.dir AS last_dir, coalesce(n.n, 0) AS n
    FROM wa_chats c
    LEFT JOIN LATERAL (SELECT text, dir FROM wa_messages WHERE chat_id = c.id ORDER BY at DESC, id DESC LIMIT 1) m ON true
    LEFT JOIN (SELECT chat_id, count(*)::int AS n FROM wa_messages GROUP BY chat_id) n ON n.chat_id = c.id
    ORDER BY c.last_at DESC NULLS LAST, c.id DESC LIMIT 1000`;
  return json({ chats: rows.map(chatShape), templates: await templates(db) });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, STAFF);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  const id = Number(b.id);
  const who = user.name || user.username;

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
    const via = dir === 'uit' && b.via === 'link' ? 'link' : 'hand';
    const [chat] = await db`SELECT id FROM wa_chats WHERE id = ${chatId}`;
    if (!chat) return json({ error: 'Dit gesprek bestaat niet (meer).' }, 404);
    const [m] = await db.begin(async (tx) => {
      const rows = await tx`INSERT INTO wa_messages ${tx({ chat_id: chatId, dir, text, at, by_name: who, via })} RETURNING *`;
      // Een nieuw bericht van de ander zet een afgehandeld gesprek weer open.
      await tx`UPDATE wa_chats SET last_at = (SELECT max(at) FROM wa_messages WHERE chat_id = ${chatId}),
        status = CASE WHEN ${dir} = 'in' THEN 'open' ELSE status END WHERE id = ${chatId}`;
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
