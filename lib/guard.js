// Controle op de server: is er iemand ingelogd, en heeft die een van de toegestane rollen?
// Gebruik in een API:   const { db, user, error } = await requireRole(request, ['beheerder', 'medewerker']);
//                       if (error) return error;
import { getDb } from './db.js';
import { currentUser } from './auth.js';
import { json } from './http.js';

export async function requireRole(request, roles) {
  const db = await getDb();
  const user = await currentUser(db, request);
  if (!user) return { error: json({ error: 'Je bent niet ingelogd.' }, 401) };
  if (user.must_change) return { error: json({ error: 'Kies eerst een eigen wachtwoord.' }, 403) };
  if (!roles.includes(user.role)) return { error: json({ error: 'Je hebt geen toegang tot dit onderdeel.' }, 403) };
  return { db, user };
}
