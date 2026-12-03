// Dagelijks automatisch ophalen (Vercel Cron, zie vercel.json). Haalt voor elke gekoppelde Plaud de nieuwe opnames op.
// Zet je in Vercel de variabele CRON_SECRET, dan stuurt Vercel die mee en weigeren we verzoeken zonder.
import { getDb } from '../db.js';
import { json, handler } from '../http.js';
import { syncOwner } from '../plaud.js';

export const GET = handler(async (request) => {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get('authorization') || '';
  const fromCron = secret ? auth === `Bearer ${secret}` : /vercel-cron/i.test(request.headers.get('user-agent') || '');
  if (!fromCron) return json({ error: 'Niet toegestaan.' }, 403);
  const db = await getDb();
  const accounts = await db`SELECT owner FROM plaud_accounts WHERE user_token IS NOT NULL`;
  const result = {};
  for (const { owner } of accounts) {
    result[owner] = await syncOwner(db, owner, { deadline: Date.now() + 20000 }).catch((e) => ({ error: e.message }));
  }
  return json({ ok: true, result });
});
