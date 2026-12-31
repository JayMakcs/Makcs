import { getDb } from '../db.js';
import { currentUser, publicUser } from '../auth.js';
import { json, handler } from '../http.js';
import { onboardingDone } from './onboarding.js';
import { encryptionState } from '../crypt.js';

// Wie is er ingelogd? Geeft { user: null } als niemand is ingelogd.
export const GET = handler(async (request) => {
  const db = await getDb();
  const user = await currentUser(db, request);
  if (!user) return json({ user: null });
  const out = publicUser(user);
  // Kandidaten doen eerst de onboarding (vragenlijst); daarna pas de rest van de app.
  if (user.role === 'kandidaat') out.onboarding = !(await onboardingDone(db, user.username));
  // Beheerders zien op Start of de versleuteling van persoonsgegevens aan staat (sleutel DATA_KEY in Vercel).
  if (user.role === 'beheerder') out.encryption = encryptionState();
  return json({ user: out });
});
