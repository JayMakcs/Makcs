// Calendly-koppeling: haalt geboekte Calendly-afspraken op en zet ze in de Makcs Agenda (tabel agenda, source 'calendly').
// Koppelen gaat met een persoonlijke toegangssleutel (Calendly → Integrations → API & Webhooks → Personal access token).
// De sleutel staat in app_settings (key 'calendly') en gaat nooit naar de browser.
// Calendly-webhooks zijn alleen voor betaalde abonnementen, dus we halen op: bij het openen van de agenda of de
// Calendly-pagina, als de vorige keer langer dan 5 minuten geleden is (of met "Vernieuwen").
const KEY = 'calendly';
const FRESH_MS = 5 * 60_000;
const TIMEOUT = 12_000;
const PAST_DAYS = 14;
const AHEAD_DAYS = 120;
const MAX_INVITEE_CALLS = 40; // per keer ophalen; de rest volgt de volgende keer
// Alleen voor lokaal testen met een nagebootste Calendly-server (nooit gezet op Vercel).
const TEST = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.CALENDLY_TEST_BASE || '') ? process.env.CALENDLY_TEST_BASE : '';
const API = TEST || 'https://api.calendly.com';
const okUrl = (u) => typeof u === 'string' && u.startsWith(`${API}/`); // de sleutel gaat alleen naar Calendly zelf

export class CalendlyError extends Error {}

export async function loadCfg(db) {
  const [r] = await db`SELECT value FROM app_settings WHERE key = ${KEY}`;
  return r ? r.value : {};
}
export async function saveCfg(db, value) {
  await db`
    INSERT INTO app_settings (key, value, updated_at) VALUES (${KEY}, ${db.json(value)}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}
export async function clearCfg(db) {
  await db`DELETE FROM app_settings WHERE key = ${KEY}`;
}

async function call(token, url) {
  if (!okUrl(url)) throw new CalendlyError('Onverwacht adres van Calendly.');
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT) }).catch(() => null);
  if (!res) throw new CalendlyError('Calendly reageert niet. Probeer het zo opnieuw.');
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new CalendlyError('Calendly accepteert de sleutel niet (meer). Koppel opnieuw met een nieuwe sleutel.');
  if (!res.ok) throw new CalendlyError(`Calendly gaf een fout (${String(data.message || data.title || `HTTP ${res.status}`).slice(0, 120)}).`);
  return data;
}

// Sleutel controleren en bij wie hij hoort.
export async function whoAmI(token) {
  const d = await call(token, `${API}/users/me`);
  const r = d.resource || {};
  if (!r.uri) throw new CalendlyError('Calendly gaf geen gebruiker terug.');
  return { userUri: r.uri, orgUri: r.current_organization || '', name: r.name || '', email: r.email || '' };
}

const amsDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
const amsTime = (d) => new Date(d).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const uuidOf = (uri) => String(uri || '').split('/').pop();

async function listEvents(token, cfg, scope) {
  const min = new Date(Date.now() - PAST_DAYS * 86400000).toISOString();
  const max = new Date(Date.now() + AHEAD_DAYS * 86400000).toISOString();
  const base = `${API}/scheduled_events?${scope === 'org' ? `organization=${encodeURIComponent(cfg.orgUri)}` : `user=${encodeURIComponent(cfg.userUri)}`}` +
    `&status=active&count=100&sort=start_time:asc&min_start_time=${encodeURIComponent(min)}&max_start_time=${encodeURIComponent(max)}`;
  const out = [];
  let url = base;
  for (let i = 0; i < 10 && url; i++) {
    const d = await call(token, url);
    out.push(...(d.collection || []));
    url = d.pagination?.next_page || '';
  }
  return { events: out, min, max };
}

// Alle Calendly-afspraken in de periode ophalen en de agenda bijwerken (nieuw, gewijzigd, geannuleerd = weg).
export async function sync(db, cfg) {
  let res;
  try {
    // Met een sleutel van een beheerder van de Calendly-organisatie: alle afspraken van het team; anders alleen die van jezelf.
    res = cfg.orgUri && cfg.scope !== 'user' ? await listEvents(cfg.token, cfg, 'org').catch(async (e) => {
      if (!/403|permission|Permission|forbidden|Forbidden/.test(e.message)) throw e;
      cfg.scope = 'user';
      return listEvents(cfg.token, cfg, 'user');
    }) : await listEvents(cfg.token, cfg, 'user');
  } catch (e) {
    await saveCfg(db, { ...cfg, lastError: e.message, lastTry: new Date().toISOString() });
    throw e;
  }
  const staff = await db`SELECT username, name, lower(coalesce(email, '')) AS email FROM users WHERE role IN ('beheerder', 'medewerker')`;
  const existing = new Map((await db`SELECT external_id, title, note, candidate_id FROM agenda WHERE source = 'calendly'`).map((r) => [r.external_id, r]));
  const seen = [];
  let inviteeCalls = 0;
  for (const ev of res.events) {
    const id = uuidOf(ev.uri);
    if (!id || !ev.start_time) continue;
    seen.push(id);
    const prev = existing.get(id);
    // Genodigde (naam + e-mail): alleen ophalen voor nieuwe afspraken, anders bewaren we wat we al hadden.
    let invitee = prev?.note ? { keep: true } : null;
    if (!invitee && inviteeCalls < MAX_INVITEE_CALLS && okUrl(`${ev.uri}/invitees`)) {
      inviteeCalls++;
      const d = await call(cfg.token, `${ev.uri}/invitees?count=5`).catch(() => ({}));
      const inv = (d.collection || []).find((x) => x.status !== 'canceled') || (d.collection || [])[0];
      invitee = inv ? { name: inv.name || '', email: inv.email || '' } : { name: '', email: '' };
    }
    const host = (ev.event_memberships || [])[0] || {};
    const owner = staff.find((u) => (host.user_email && u.email === String(host.user_email).toLowerCase()) || (host.user_name && u.name.toLowerCase() === String(host.user_name).toLowerCase()));
    const loc = ev.location || {};
    const where = loc.join_url || loc.location || '';
    let candidateId = prev?.candidate_id || null; let candidateName = null;
    if (invitee && !invitee.keep && invitee.email) {
      const [c] = await db`SELECT id, data FROM candidates WHERE lower(data->>'email') = ${invitee.email.toLowerCase()} LIMIT 1`;
      if (c) { candidateId = c.id; candidateName = [c.data.first, c.data.middle, c.data.last].filter(Boolean).join(' ') || null; }
    }
    const v = {
      day: amsDay(ev.start_time), start_time: amsTime(ev.start_time), end_time: ev.end_time ? amsTime(ev.end_time) : null,
      owner: owner?.username || null, owner_name: owner?.name || host.user_name || null,
    };
    if (invitee && !invitee.keep) {
      const who = invitee.name || invitee.email;
      v.title = String(who ? `${ev.name || 'Calendly'}: ${who}` : ev.name || 'Calendly-afspraak').slice(0, 200);
      v.note = [invitee.name || invitee.email ? `Geboekt door ${[invitee.name, invitee.email && `(${invitee.email})`].filter(Boolean).join(' ')}` : '', where ? `Locatie: ${where}` : '']
        .filter(Boolean).join('\n') || 'Via Calendly';
      v.candidate_id = candidateId; v.candidate_name = candidateName;
      v.kind = candidateId ? 'sollicitatie' : 'calendly';
    }
    if (prev) {
      const keys = Object.keys(v);
      await db.unsafe(`UPDATE agenda SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE source = 'calendly' AND external_id = $${keys.length + 1}`, [...Object.values(v), id]);
    } else {
      const full = { kind: 'calendly', title: ev.name || 'Calendly-afspraak', note: 'Via Calendly', ...v };
      const keys = Object.keys(full);
      await db.unsafe(`INSERT INTO agenda (${keys.join(', ')}, source, external_id, created_by, updated_at)
        VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}, 'calendly', $${keys.length + 1}, 'Calendly', now())
        ON CONFLICT (source, external_id) WHERE external_id IS NOT NULL DO NOTHING`, [...Object.values(full), id]);
    }
  }
  // Geannuleerd of verplaatst buiten de periode: weg uit de agenda (alleen binnen de opgehaalde periode).
  await db`
    DELETE FROM agenda WHERE source = 'calendly' AND day BETWEEN ${amsDay(res.min)} AND ${amsDay(res.max)}
      AND NOT (external_id = ANY(${seen}))`;
  await saveCfg(db, { ...cfg, lastSync: new Date().toISOString(), lastError: '', count: seen.length });
  return seen.length;
}

// Ophalen als het langer dan 5 minuten geleden is. Fouten komen in de status, niet als crash.
export async function maybeSync(db, force = false) {
  const cfg = await loadCfg(db);
  if (!cfg.token) return { connected: false };
  const last = Date.parse(cfg.lastSync || cfg.lastTry || 0) || 0;
  if (force || Date.now() - last > FRESH_MS) {
    try { await sync(db, cfg); } catch { /* staat in lastError */ }
  }
  const now = await loadCfg(db);
  return { connected: true, name: now.name || '', email: now.email || '', scope: now.scope === 'user' ? 'user' : 'org', syncedAt: now.lastSync || null, error: now.lastError || '', count: now.count ?? null };
}
