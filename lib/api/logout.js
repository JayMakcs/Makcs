import { getDb } from '../db.js';
import { endSession } from '../auth.js';
import { json, handler } from '../http.js';

export const POST = handler(async (request) => {
  const db = await getDb();
  const cookie = await endSession(db, request);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
});
