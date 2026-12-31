// Onboarding voor kandidaten: na het inloggen eerst een vragenlijst, één vraag per scherm (public/onboarding.html).
// De vragen staan in public/js/onboarding-questions.js. Antwoorden worden na elke vraag bewaard, zodat je later verder kunt.
// Na de laatste vraag komen de antwoorden in het kandidaatprofiel (Werving → Kandidaten): een bestaande kandidaat met
// hetzelfde e-mailadres wordt bijgewerkt, anders komt er een nieuwe bij.
//   GET                          → { answers, done }
//   GET  ?postcode=1234AB&nr=12  → { found, street, city, province } (adres opzoeken bij PDOK, gratis van de overheid)
//   PUT  { id, value }           → één antwoord bewaren
//   POST { action: 'finish' }    → alles controleren en in het kandidaatprofiel zetten
// Beheerders mogen de pagina bekijken als voorbeeld; voor hen wordt niets bewaard.
import { randomUUID } from 'node:crypto';
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { sealFields, openFields, CANDIDATE_FIELDS, ONBOARDING_FIELDS } from '../crypt.js';
import { QUESTIONS, checkAnswer, toCandidate } from '../../public/js/onboarding-questions.js';

const ROLES = ['kandidaat', 'beheerder'];

export async function onboardingDone(db, username) {
  const [r] = await db`SELECT done_at FROM onboarding WHERE username = ${username}`;
  return Boolean(r && r.done_at);
}

// Nederlands adres opzoeken: postcode + huisnummer → straat, woonplaats en provincie (PDOK Locatieserver, geen sleutel nodig).
const PDOK = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free';
export async function lookupAddress(postcode, nr, add = '') {
  const pc = String(postcode || '').toUpperCase().replace(/\s/g, '');
  const num = String(nr || '').replace(/\D/g, '');
  if (!/^[1-9]\d{3}[A-Z]{2}$/.test(pc)) return { found: false };
  const ask = async (q, type) => {
    const u = new URL(PDOK);
    u.searchParams.set('q', q);
    u.searchParams.set('fq', `type:${type}`);
    u.searchParams.set('fl', 'straatnaam,huisnummer,huisletter,huisnummertoevoeging,woonplaatsnaam,provincienaam');
    u.searchParams.set('rows', '20');
    const res = await fetch(u, { signal: AbortSignal.timeout(6000) }).catch(() => null);
    const data = res && res.ok ? await res.json().catch(() => null) : null;
    return data?.response?.docs || [];
  };
  let docs = num ? await ask(`postcode:${pc} and huisnummer:${num}`, 'adres') : [];
  let exact = docs.length > 0;
  if (!docs.length) docs = await ask(`postcode:${pc}`, 'postcode');
  const d = docs[0];
  if (!d) return { found: false };
  const fmtZip = `${pc.slice(0, 4)} ${pc.slice(4)}`;
  const extra = String(add || '').trim();
  // Toevoeging (A, 2-hoog …) die bij dit huisnummer bestaat? Dan die; anders wat de kandidaat zelf invulde.
  const adds = [...new Set(docs.map((x) => [x.huisletter, x.huisnummertoevoeging].filter(Boolean).join('-')).filter(Boolean))];
  return {
    found: true, exact, zip: fmtZip, city: d.woonplaatsnaam || '', province: d.provincienaam || '',
    street: d.straatnaam ? `${d.straatnaam}${num ? ` ${num}${extra ? (/^\d/.test(extra) ? `-${extra}` : extra) : ''}` : ''}` : '',
    streetName: d.straatnaam || '', additions: adds.slice(0, 12),
  };
}

export const GET = handler(async (request) => {
  const { db, user, error } = await requireRole(request, ROLES);
  if (error) return error;
  const sp = new URL(request.url).searchParams;
  if (sp.has('postcode')) return json(await lookupAddress(sp.get('postcode'), sp.get('nr'), sp.get('add')));
  if (user.role !== 'kandidaat') return json({ answers: {}, done: false, preview: true });
  const [r] = await db`SELECT answers, done_at FROM onboarding WHERE username = ${user.username}`;
  return json({ answers: openFields(r?.answers || {}, ONBOARDING_FIELDS), done: Boolean(r?.done_at), preview: false });
});

export const PUT = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, ROLES);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  const q = QUESTIONS.find((x) => x.id === b.id);
  if (!q) return json({ error: 'Onbekende vraag.' }, 400);
  const c = checkAnswer(q, b.value);
  if (!c.ok) return json({ error: c.error }, 400);
  if (user.role !== 'kandidaat') return json({ ok: true, preview: true });
  const [r] = await db`SELECT done_at FROM onboarding WHERE username = ${user.username}`;
  if (r?.done_at) return json({ error: 'Je hebt de vragenlijst al afgerond.' }, 409);
  await db`
    INSERT INTO onboarding (username, answers, updated_at) VALUES (${user.username}, ${db.json(sealFields({ [q.id]: c.value }, ONBOARDING_FIELDS))}, now())
    ON CONFLICT (username) DO UPDATE SET answers = onboarding.answers || EXCLUDED.answers, updated_at = now()`;
  return json({ ok: true });
});

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, ROLES);
  if (error) return error;
  const b = await request.json().catch(() => ({}));
  if (b.action !== 'finish') return json({ error: 'Ongeldige aanvraag.' }, 400);
  if (user.role !== 'kandidaat') return json({ ok: true, preview: true });
  const [r] = await db`SELECT answers, done_at FROM onboarding WHERE username = ${user.username}`;
  if (r?.done_at) return json({ ok: true });
  const answers = openFields(r?.answers || {}, ONBOARDING_FIELDS);
  // Alles nog een keer nalopen; ontbreekt er iets, dan terug naar die vraag.
  for (const q of QUESTIONS) {
    const c = checkAnswer(q, answers[q.id]);
    if (!c.ok) return json({ error: c.error, missing: q.id }, 400);
  }
  const fields = toCandidate(answers);
  const [u] = await db`SELECT email, name FROM users WHERE username = ${user.username}`;
  const email = String(u?.email || '').trim().toLowerCase();
  if (email) fields.email = email;
  fields.onboardedAt = new Date().toISOString();
  let candId;
  await db.begin(async (tx) => {
    const [cand] = email
      ? await tx`SELECT id, data FROM candidates WHERE lower(trim(data->>'email')) = ${email} ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`
      : [];
    if (cand) {
      // Bestaande kandidaat: de nieuwe antwoorden gaan voor; een bestaande notitie blijft staan.
      const data = sealFields({ ...cand.data, ...fields }, CANDIDATE_FIELDS);
      if (cand.data.note && fields.note) data.note = `${cand.data.note}\n\nOnboarding: ${fields.note}`;
      else if (cand.data.note) data.note = cand.data.note;
      await tx`UPDATE candidates SET data = ${tx.json(data)}, updated_at = now() WHERE id = ${cand.id}`;
      candId = cand.id;
    } else {
      candId = randomUUID();
      await tx`INSERT INTO candidates (id, data, created_by) VALUES (${candId}, ${tx.json(sealFields(fields, CANDIDATE_FIELDS))}, ${`${u?.name || user.username} (onboarding)`})`;
    }
    await tx`UPDATE onboarding SET done_at = now(), candidate_id = ${candId} WHERE username = ${user.username}`;
  });
  return json({ ok: true });
});
