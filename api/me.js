import { getDb } from '../lib/db.js';
import { currentUser, publicUser } from '../lib/auth.js';
import { json, handler } from '../lib/http.js';

// Wie is er ingelogd? Geeft { user: null } als niemand is ingelogd.
export const GET = handler(async (request) => {
  const db = await getDb();
  const user = await currentUser(db, request);
  return json({ user: user ? publicUser(user) : null });
});
