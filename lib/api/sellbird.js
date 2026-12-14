// Connecties → Sellbird (alleen beheerders). Sellbird zelf draait op de eigen computer (127.0.0.1:5555) en wordt
// in de pagina getoond; Makcs levert alleen het koppelscript met de klanten die Sellbird moet overslaan.
//   GET            → { count, sample } (hoeveel klanten/adressen Sellbird overslaat)
//   GET ?script=1  → makcs-sellbird.txt om te downloaden (een Python-script; .txt omdat browsers .py-downloads tegenhouden) (met de actuele klantenlijst erin)
import { requireRole } from '../guard.js';
import { json, handler } from '../http.js';
import { sellbirdScript } from '../sellbird-script.js';

// Mailadressen bij deze aanbieders zijn van personen, niet van een bedrijf: dan alleen dat ene adres overslaan.
const FREEMAIL = new Set(['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.nl', 'outlook.com', 'outlook.nl', 'live.com', 'live.nl', 'msn.com',
  'yahoo.com', 'yahoo.nl', 'icloud.com', 'me.com', 'mac.com', 'kpnmail.nl', 'kpnplanet.nl', 'planet.nl', 'home.nl', 'ziggo.nl', 'upcmail.nl',
  'chello.nl', 'casema.nl', 'xs4all.nl', 'hetnet.nl', 'quicknet.nl', 'zeelandnet.nl', 'online.nl', 'tele2.nl', 'telfort.nl', 'kabelfoon.nl',
  'gmx.com', 'gmx.net', 'gmx.de', 'proton.me', 'protonmail.com', 'aol.com', 'web.de', 't-online.de', 'skynet.be', 'telenet.be']);
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const EMAIL_RE = /^[a-z0-9._%+'-]+@([a-z0-9.-]+\.[a-z]{2,24})$/;

function siteDomain(v) {
  let s = String(v || '').trim().toLowerCase();
  if (!s) return '';
  if (!/^https?:\/\//.test(s)) s = `https://${s}`;
  try { const h = new URL(s).hostname.replace(/^www\./, ''); return DOMAIN_RE.test(h) && !FREEMAIL.has(h) ? h : ''; } catch { return ''; }
}

// Alle klanten (elk type, ook prospects en de zwarte lijst) → domeinen en losse adressen.
export async function doNotContact(db) {
  const rows = await db`SELECT data FROM clients`;
  const out = new Set();
  const addMail = (m) => {
    const e = String(m || '').trim().toLowerCase();
    const hit = e.match(EMAIL_RE);
    if (!hit) return;
    out.add(FREEMAIL.has(hit[1]) ? e : hit[1].replace(/^www\./, ''));
  };
  for (const { data: d } of rows) {
    const dom = siteDomain(d.website);
    if (dom) out.add(dom);
    addMail(d.email);
    for (const c of Array.isArray(d.contacts) ? d.contacts : []) { addMail(c.email); addMail(c.email2); }
  }
  // Een adres valt al onder zijn domein: dan is het losse adres overbodig.
  return [...out].filter((v) => !v.includes('@') || !out.has(v.split('@')[1])).sort();
}

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ['beheerder']);
  if (error) return error;
  const list = await doNotContact(db);
  if (new URL(request.url).searchParams.has('script')) {
    return new Response(sellbirdScript(list, new URL(request.url).origin), {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment; filename="makcs-sellbird.txt"', 'cache-control': 'no-store' },
    });
  }
  const [{ n }] = await db`SELECT count(*)::int AS n FROM clients`;
  return json({ clients: n, count: list.length });
});
