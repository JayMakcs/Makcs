import { getDb } from '../db.js';
import { currentUser, publicUser } from '../auth.js';
import { json, handler } from '../http.js';

// Wie is er ingelogd? Geeft { user: null } als niemand is ingelogd.
export const GET = handler(async (request) => {
  const db = await getDb();
  const user = await currentUser(db, request);
  return json({ user: user ? publicUser(user) : null });
});
