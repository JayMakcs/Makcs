// Webhook voor de WhatsApp Cloud API (Meta stuurt hier nieuwe berichten en afleverstatussen naartoe).
// Openbaar adres, maar alleen echte berichten van Meta worden verwerkt (handtekening met het app secret).
//   GET  ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…  → aanmelden van de webhook in Meta
//   POST (van Meta)                                              → berichten opslaan, daarna antwoordt de bot (op de achtergrond)
import { waitUntil } from '@vercel/functions';
import { getDb } from '../db.js';
import { json, handler } from '../http.js';
import { loadCfg, signatureOk, ingest } from '../wa.js';
import { runBot, botReady } from '../wabot.js';

const MAX_BYTES = 1024 * 1024;

export const GET = handler(async (request) => {
  const p = new URL(request.url).searchParams;
  const cfg = await loadCfg(await getDb());
  if (p.get('hub.mode') === 'subscribe' && cfg.verifyToken && p.get('hub.verify_token') === cfg.verifyToken) {
    return new Response(String(p.get('hub.challenge') || '').slice(0, 200), { status: 200, headers: { 'content-type': 'text/plain' } });
  }
  return json({ error: 'Niet toegestaan.' }, 403);
});

export const POST = handler(async (request) => {
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return json({ error: 'Te groot.' }, 413);
  const db = await getDb();
  const cfg = await loadCfg(db);
  if (!signatureOk(raw, request.headers.get('x-hub-signature-256'), cfg.appSecret)) return json({ error: 'Niet toegestaan.' }, 403);
  let payload;
  try { payload = JSON.parse(raw); } catch { return json({ error: 'Ongeldig.' }, 400); }
  const chatIds = await ingest(db, cfg, payload);
  // Meta wil snel een 200; de bot antwoordt daarna (Vercel houdt de functie zo lang aan).
  if (chatIds.length && botReady(cfg)) {
    const work = Promise.all(chatIds.map((id) => runBot(db, id, cfg).catch((e) => console.error('whatsapp-bot', e))));
    if (process.env.VERCEL) waitUntil(work); else await work;
  }
  return json({ ok: true });
});
