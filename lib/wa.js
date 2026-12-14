// WhatsApp Cloud API (officieel, van Meta): instellingen, versturen en binnenkomende berichten verwerken.
// De sleutels staan in app_settings (key 'whatsapp') en gaan nooit naar de browser.
//   token        permanente toegangssleutel (System User token) met whatsapp_business_messaging
//   phoneId      Phone number ID van het WhatsApp-nummer
//   appSecret    App secret van de Meta-app (om te controleren dat een webhook echt van Meta komt)
//   verifyToken  zelfgekozen tekst voor het aanmelden van de webhook (maakt de app zelf aan)
//   aiKey        Claude API-sleutel (Anthropic) voor de bot; ANTHROPIC_API_KEY in Vercel mag ook
//   botOn        bot aan/uit voor alle gesprekken; instructions = wat de bot over Makcs weet (vacatures, werkwijze, …)
//   intakeFrom / intakeTo / intakeOwner  tijden (ma-vr) en collega voor intakes die de bot plant
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const KEY = 'whatsapp';
// Alleen voor lokaal testen met een nagebootste Graph-server (nooit gezet op Vercel).
const TEST = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.WA_TEST_BASE || '') ? process.env.WA_TEST_BASE : '';
const GRAPH = TEST || 'https://graph.facebook.com/v21.0';
const TIMEOUT = 15_000;
export const WINDOW_MS = 24 * 3600_000; // WhatsApp: vrij antwoorden kan tot 24 uur na het laatste bericht van de ander

export class WaError extends Error {
  constructor(message, code = 0) { super(message); this.code = code; }
}

export async function loadCfg(db) {
  const [r] = await db`SELECT value FROM app_settings WHERE key = ${KEY}`;
  return r ? r.value : {};
}
export async function saveCfg(db, value) {
  await db`
    INSERT INTO app_settings (key, value, updated_at) VALUES (${KEY}, ${db.json(value)}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}
export const newVerifyToken = () => randomBytes(18).toString('base64url');
export const connected = (cfg) => Boolean(cfg.token && cfg.phoneId);
export const aiKeyOf = (cfg) => cfg.aiKey || process.env.ANTHROPIC_API_KEY || '';

// Komt de webhook echt van Meta? (X-Hub-Signature-256 = HMAC-SHA256 van de ruwe tekst met het app secret)
export function signatureOk(raw, header, secret) {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(raw).digest('hex'));
  const got = Buffer.from(header.slice(7));
  return want.length === got.length && timingSafeEqual(want, got);
}

async function graph(cfg, path, payload) {
  const res = await fetch(`${GRAPH}/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => null);
  if (!res) throw new WaError('WhatsApp reageert niet. Probeer het zo opnieuw.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data.error || {};
    const code = Number(e.code) || 0;
    if (code === 131047) throw new WaError('Het laatste bericht van deze persoon is langer dan 24 uur geleden. WhatsApp staat dan alleen een goedgekeurd sjabloon toe; stuur het via "Open in WhatsApp".', 131047);
    if (res.status === 401 || code === 190) throw new WaError('WhatsApp accepteert de toegangssleutel niet (meer). Vul bij "Koppeling & bot" een nieuwe sleutel in.', 190);
    throw new WaError(`WhatsApp gaf een fout: ${String(e.error_user_msg || e.message || `HTTP ${res.status}`).slice(0, 160)}`, code);
  }
  return data;
}

// Controle van de koppeling: naam en nummer van het WhatsApp-nummer.
export async function phoneInfo(cfg) {
  const res = await fetch(`${GRAPH}/${encodeURIComponent(cfg.phoneId)}?fields=display_phone_number,verified_name`, {
    headers: { authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => null);
  if (!res) throw new WaError('WhatsApp reageert niet. Probeer het zo opnieuw.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new WaError(`WhatsApp accepteert de gegevens niet: ${String(data.error?.message || `HTTP ${res.status}`).slice(0, 160)}`);
  return { number: String(data.display_phone_number || ''), name: String(data.verified_name || '') };
}

// Tekstbericht versturen → wamid (id van WhatsApp).
export async function sendText(cfg, phone, text) {
  const data = await graph(cfg, `${encodeURIComponent(cfg.phoneId)}/messages`, {
    messaging_product: 'whatsapp', recipient_type: 'individual', to: phone, type: 'text', text: { body: text, preview_url: false },
  });
  return data.messages?.[0]?.id || null;
}
export async function markRead(cfg, wamid) {
  await graph(cfg, `${encodeURIComponent(cfg.phoneId)}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: wamid }).catch(() => {});
}

const candName = (d) => [d.first, d.middle, d.last].filter(Boolean).join(' ').trim() || d.name || '';
const clean = (t, max) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max);

// Tekst van een binnenkomend bericht (andere soorten krijgen een korte omschrijving).
function textOf(m) {
  switch (m.type) {
    case 'text': return clean(m.text?.body, 4000);
    case 'button': return clean(m.button?.text, 500);
    case 'interactive': return clean(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title, 500);
    case 'image': return `[foto]${m.image?.caption ? ` ${clean(m.image.caption, 1000)}` : ''}`;
    case 'document': return `[document${m.document?.filename ? `: ${clean(m.document.filename, 120)}` : ''}]${m.document?.caption ? ` ${clean(m.document.caption, 1000)}` : ''}`;
    case 'audio': return '[spraakbericht]';
    case 'video': return '[video]';
    case 'sticker': return '[sticker]';
    case 'location': return `[locatie${m.location?.name ? `: ${clean(m.location.name, 120)}` : ''}]`;
    case 'contacts': return '[contactkaart]';
    case 'reaction': return m.reaction?.emoji ? `[reactie ${clean(m.reaction.emoji, 8)}]` : '';
    default: return '[bericht dat hier niet getoond kan worden]';
  }
}

// Kandidaat zoeken op telefoonnummer (laatste 9 cijfers, dan klopt 06… en +316… allebei).
export async function candidateByPhone(db, phone) {
  const tail = String(phone).slice(-9);
  if (tail.length < 9) return null;
  const [r] = await db`
    SELECT id, data FROM candidates
    WHERE right(regexp_replace(coalesce(nullif(data->>'mobile', ''), data->>'phone', ''), '\\D', '', 'g'), 9) = ${tail}
    ORDER BY updated_at DESC LIMIT 1`;
  return r ? { id: r.id, name: candName(r.data) || 'Kandidaat' } : null;
}

// Een webhook van Meta verwerken. Geeft de gesprekken terug waarin een nieuw bericht binnenkwam (voor de bot).
export async function ingest(db, cfg, payload) {
  const chatIds = new Set();
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      const v = change.value || {};
      if (cfg.phoneId && v.metadata?.phone_number_id && String(v.metadata.phone_number_id) !== String(cfg.phoneId)) continue;
      // Afleverstatus van onze eigen berichten.
      for (const s of Array.isArray(v.statuses) ? v.statuses : []) {
        if (!s.id || !['sent', 'delivered', 'read', 'failed'].includes(s.status)) continue;
        const err = s.status === 'failed' ? clean(s.errors?.[0]?.title || s.errors?.[0]?.message || 'niet afgeleverd', 200) : null;
        // Een status gaat nooit terug (gelezen blijft gelezen).
        await db`UPDATE wa_messages SET status = ${s.status}, error = coalesce(${err}, error)
          WHERE wamid = ${String(s.id)} AND coalesce(status, '') <> 'read' AND NOT (${s.status} = 'sent' AND status = 'delivered')`;
      }
      const names = new Map((Array.isArray(v.contacts) ? v.contacts : []).map((c) => [String(c.wa_id), clean(c.profile?.name, 80)]));
      for (const m of Array.isArray(v.messages) ? v.messages : []) {
        const phone = String(m.from || '').replace(/\D/g, '');
        const text = textOf(m);
        if (!phone || !m.id || !text) continue;
        // WhatsApp geeft hele seconden; een vers bericht krijgt de tijd van nu (dan staat het na een antwoord van dezelfde seconde).
        const sent = m.timestamp ? new Date(Number(m.timestamp) * 1000) : null;
        const at = sent && !Number.isNaN(sent.getTime()) && Date.now() - sent.getTime() > 120_000 ? sent : new Date();
        let [chat] = await db`SELECT id FROM wa_chats WHERE phone = ${phone}`;
        if (!chat) {
          const cand = await candidateByPhone(db, phone);
          const name = cand?.name || names.get(phone) || `+${phone}`;
          [chat] = await db`
            INSERT INTO wa_chats ${db({ name, phone, link_type: cand ? 'kandidaat' : '', link_id: cand?.id || '', link_name: cand?.name || '', created_by: 'WhatsApp' })}
            ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone RETURNING id`;
        }
        const ins = await db`
          INSERT INTO wa_messages ${db({ chat_id: chat.id, dir: 'in', text, at, by_name: '', via: 'whatsapp', wamid: String(m.id) })}
          ON CONFLICT (wamid) WHERE wamid IS NOT NULL DO NOTHING RETURNING id`;
        if (!ins.length) continue; // dit bericht hadden we al (Meta stuurt soms dubbel)
        await db`UPDATE wa_chats SET status = 'open', last_at = greatest(coalesce(last_at, ${at}), ${at}),
          last_in_at = greatest(coalesce(last_in_at, ${at}), ${at}) WHERE id = ${chat.id}`;
        chatIds.add(chat.id);
        await markRead(cfg, String(m.id));
      }
    }
  }
  return [...chatIds];
}
