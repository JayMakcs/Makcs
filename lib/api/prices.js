// Prijstool van Iron Tools: verkoopprijzen berekenen uit inkoopprijs + minimale marge, en vergelijken met andere bedrijven.
// De berekening zelf staat in public/js/pricing.js (de pagina rekent); hier worden alleen de gegevens bewaard.
// Artikelen uit de prijslijst hebben ons artikelnummer, het catalogusnummer, een map (soort > familie > uitvoering), maat en specificaties.
// Een vergelijking (prijs van een ander bedrijf) hoort bij één product (itemId) of bij een familie (familyKey, met de maat erbij):
// dan telt hij mee voor alle maten in die familie (de pagina rekent hem om naar de andere maten).
//   GET                         → { items, refs }           (alle producten met hun eigen vergelijkingen, en de vergelijkingen per familie)
//   POST { action: 'save', id?, name, purchase, margin, vat, rounding, ownPrice? }  → product nieuw of wijzigen (bedragen in centen)
//   POST { action: 'delete', id }                           → product weg (met zijn eigen vergelijkingen)
//   POST { action: 'comp-save', itemId | familyKey, id?, company, price, url?, brand?, title?, size?, sizeKey?, pieces?, tier? }
//   POST { action: 'comp-delete', id }                      → vergelijking weg
//   POST { action: 'fetch', url }                           → { price, company, title } van een webpagina (niets opgeslagen)
//   POST { action: 'refresh', id }                          → prijs van een vergelijking opnieuw ophalen via de link en opslaan
//   POST { action: 'set-prices', prices: [{ id, ownPrice }] } → verkoopprijzen in één keer (bijv. "advies overnemen" voor een map)
//   POST { action: 'import', items: [...], refs?: [...] }   → alleen beheerder: artikelen bijwerken/toevoegen op artikelnummer;
//        refs vervangen alle eerder geïmporteerde vergelijkingen (source 'import') van de families die erin staan.
//        Met replace: true worden álle geïmporteerde vergelijkingen vervangen en krijgen de artikelen de verkoopprijs uit de import
//        (ook als die leeg is), behalve artikelen waarvan iemand de prijs na de vorige import met de hand heeft gewijzigd.
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { MODULES } from '../../public/js/roles.js';
import { VATS, ROUNDINGS } from '../../public/js/pricing.js';
import { fetchPrice, FetchError } from '../pricefetch.js';

const MODULE = 'irontools';
const ROLES = MODULES[MODULE].roles;
const MAX_CENTS = 100000000; // € 1.000.000
const cleanText = (t, max) => String(t ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const ms = (t) => (t ? new Date(t).getTime() : null);
const cents = (v) => (Number.isInteger(v) && v >= 0 && v <= MAX_CENTS ? v : undefined);
const cleanUrl = (u) => {
  const s = String(u || '').trim().slice(0, 1000);
  if (!s) return '';
  try { const x = new URL(s); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
};
const TIERS = ['', 'budget', 'mid', 'premium'];

const comp = (c) => ({
  id: c.id, itemId: c.item_id, familyKey: c.family_key || '', company: c.company, brand: c.brand, title: c.title,
  size: c.size, sizeKey: c.size_key, pieces: c.pieces, tier: c.tier, price: c.price, url: c.url,
  checkedBy: c.checked_by || '', checkedAt: ms(c.checked_at),
});
const shape = (r, comps) => ({
  id: r.id, name: r.name, purchase: r.purchase, margin: Number(r.margin), vat: r.vat, rounding: r.rounding,
  ownPrice: r.own_price, updatedBy: r.updated_by || '', updatedAt: ms(r.updated_at),
  articleNo: r.article_no || '', catalogNo: r.catalog_no || '', category: r.category, family: r.family, familyKey: r.family_key,
  line: r.line, size: r.size, sizeKey: r.size_key, specs: r.specs || [], sort: r.sort,
  competitors: comps.filter((c) => c.item_id === r.id).map(comp),
});

async function itemOf(db, id) {
  const [row] = Number.isInteger(id) ? await db`SELECT * FROM price_items WHERE id = ${id} AND module = ${MODULE}` : [];
  if (!row) return null;
  const comps = await db`SELECT * FROM price_competitors WHERE item_id = ${id} ORDER BY price, id`;
  return shape(row, comps);
}
const familyRefs = async (db, key) => (await db`
  SELECT * FROM price_competitors WHERE module = ${MODULE} AND family_key = ${key} ORDER BY price, id`).map(comp);

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ROLES);
  if (error) return error;
  const rows = await db`SELECT * FROM price_items WHERE module = ${MODULE} ORDER BY category, family, sort, lower(name) LIMIT 5000`;
  const comps = rows.length ? await db`SELECT * FROM price_competitors WHERE item_id IN ${db(rows.map((r) => r.id))} ORDER BY price, id` : [];
  const refs = await db`SELECT * FROM price_competitors WHERE module = ${MODULE} AND family_key IS NOT NULL ORDER BY family_key, price, id`;
  return json({ items: rows.map((r) => shape(r, comps)), refs: refs.map(comp) });
});

function readComp(b) {
  const company = cleanText(b.company, 80);
  const price = cents(b.price);
  const url = cleanUrl(b.url);
  if (!company) return { error: 'Vul de naam van het bedrijf in.' };
  if (price === undefined || price === 0) return { error: 'Vul een geldige prijs in.' };
  if (url === null) return { error: 'De link moet met http:// of https:// beginnen.' };
  const pieces = Number.isInteger(b.pieces) && b.pieces > 0 && b.pieces < 1000 ? b.pieces : 1;
  return {
    c: {
      company, price, url, pieces, brand: cleanText(b.brand, 60), title: cleanText(b.title, 200),
      size: cleanText(b.size, 60), size_key: cleanText(b.sizeKey, 40).toLowerCase(), tier: TIERS.includes(b.tier) ? b.tier : '',
    },
  };
}

export const POST = handler(async (request) => {
  if (!isJsonRequest(request)) return json({ error: 'Ongeldige aanvraag.' }, 415);
  const { db, user, error } = await requireRole(request, ROLES);
  if (error) return error;
  const b = await request.json().catch(() => ({}));

  if (b.action === 'save') {
    const name = cleanText(b.name, 120);
    const purchase = cents(b.purchase);
    const margin = Number(b.margin);
    const vat = Number(b.vat);
    const rounding = Object.hasOwn(ROUNDINGS, b.rounding) ? b.rounding : 'cent';
    const own = b.ownPrice === null || b.ownPrice === undefined || b.ownPrice === '' ? null : cents(b.ownPrice);
    if (!name) return json({ error: 'Geef het product een naam.' }, 400);
    if (purchase === undefined) return json({ error: 'Vul een geldige inkoopprijs in.' }, 400);
    if (!Number.isFinite(margin) || margin < 0 || margin > 95) return json({ error: 'Vul een marge tussen 0 en 95% in.' }, 400);
    if (!VATS.includes(vat)) return json({ error: 'Kies 21%, 9% of 0% btw.' }, 400);
    if (own === undefined) return json({ error: 'Vul een geldige verkoopprijs in, of laat hem leeg.' }, 400);
    const m = Math.round(margin * 100) / 100;
    let row;
    if (b.id !== undefined && b.id !== null) {
      [row] = await db`
        UPDATE price_items SET name = ${name}, purchase = ${purchase}, margin = ${m}, vat = ${vat}, rounding = ${rounding},
          own_price = ${own}, updated_by = ${user.name}, updated_at = now()
        WHERE id = ${Number(b.id)} AND module = ${MODULE} RETURNING id`;
      if (!row) return json({ error: 'Dit product staat niet (meer) in de prijstool.' }, 404);
    } else {
      [row] = await db`
        INSERT INTO price_items (module, name, purchase, margin, vat, rounding, own_price, updated_by)
        VALUES (${MODULE}, ${name}, ${purchase}, ${m}, ${vat}, ${rounding}, ${own}, ${user.name}) RETURNING id`;
    }
    return json({ item: await itemOf(db, row.id) }, b.id ? 200 : 201);
  }

  if (b.action === 'delete') {
    const [row] = await db`DELETE FROM price_items WHERE id = ${Number(b.id) || 0} AND module = ${MODULE} RETURNING id`;
    if (!row) return json({ error: 'Dit product staat niet (meer) in de prijstool.' }, 404);
    return json({ ok: true });
  }

  if (b.action === 'set-prices') {
    const list = Array.isArray(b.prices) ? b.prices.slice(0, 5000) : [];
    const rows = list.map((p) => ({ id: Number(p.id), own: cents(p.ownPrice) })).filter((p) => Number.isInteger(p.id) && p.own !== undefined);
    if (!rows.length) return json({ error: 'Geen prijzen om op te slaan.' }, 400);
    await db.begin(async (tx) => {
      for (const p of rows) {
        await tx`UPDATE price_items SET own_price = ${p.own}, updated_by = ${user.name}, updated_at = now() WHERE id = ${p.id} AND module = ${MODULE}`;
      }
    });
    return json({ ok: true, count: rows.length });
  }

  if (b.action === 'comp-save') {
    const { c, error: bad } = readComp(b);
    if (bad) return json({ error: bad }, 400);
    const familyKey = cleanText(b.familyKey, 200);
    const itemId = Number(b.itemId);
    if (familyKey) {
      const [f] = await db`SELECT 1 FROM price_items WHERE module = ${MODULE} AND family_key = ${familyKey} LIMIT 1`;
      if (!f) return json({ error: 'Deze productfamilie bestaat niet (meer).' }, 404);
      if (b.id !== undefined && b.id !== null) {
        const [row] = await db`
          UPDATE price_competitors SET company = ${c.company}, price = ${c.price}, url = ${c.url}, brand = ${c.brand}, title = ${c.title},
            size = ${c.size}, size_key = ${c.size_key}, pieces = ${c.pieces}, tier = ${c.tier}, checked_by = ${user.name}, checked_at = now()
          WHERE id = ${Number(b.id)} AND module = ${MODULE} AND family_key = ${familyKey} RETURNING id`;
        if (!row) return json({ error: 'Deze vergelijking bestaat niet meer.' }, 404);
      } else {
        const [{ n }] = await db`SELECT count(*)::int AS n FROM price_competitors WHERE module = ${MODULE} AND family_key = ${familyKey}`;
        if (n >= 300) return json({ error: 'Maximaal 300 vergelijkingen per productfamilie.' }, 400);
        await db`INSERT INTO price_competitors ${db({ ...c, module: MODULE, family_key: familyKey, checked_by: user.name })}`;
      }
      return json({ refs: await familyRefs(db, familyKey), familyKey });
    }
    const [item] = Number.isInteger(itemId) ? await db`SELECT id FROM price_items WHERE id = ${itemId} AND module = ${MODULE}` : [];
    if (!item) return json({ error: 'Dit product staat niet (meer) in de prijstool.' }, 404);
    if (b.id !== undefined && b.id !== null) {
      const [row] = await db`
        UPDATE price_competitors SET company = ${c.company}, price = ${c.price}, url = ${c.url}, brand = ${c.brand}, title = ${c.title},
          size = ${c.size}, size_key = ${c.size_key}, pieces = ${c.pieces}, tier = ${c.tier}, checked_by = ${user.name}, checked_at = now()
        WHERE id = ${Number(b.id)} AND item_id = ${itemId} RETURNING id`;
      if (!row) return json({ error: 'Deze prijs bestaat niet meer.' }, 404);
    } else {
      const [{ n }] = await db`SELECT count(*)::int AS n FROM price_competitors WHERE item_id = ${itemId}`;
      if (n >= 50) return json({ error: 'Maximaal 50 bedrijven per product.' }, 400);
      await db`INSERT INTO price_competitors ${db({ ...c, module: MODULE, item_id: itemId, checked_by: user.name })}`;
    }
    return json({ item: await itemOf(db, itemId) });
  }

  if (b.action === 'comp-delete') {
    const [row] = await db`
      DELETE FROM price_competitors c WHERE c.id = ${Number(b.id) || 0} AND (
        (c.family_key IS NOT NULL AND c.module = ${MODULE}) OR
        EXISTS (SELECT 1 FROM price_items i WHERE i.id = c.item_id AND i.module = ${MODULE}))
      RETURNING c.item_id, c.family_key`;
    if (!row) return json({ error: 'Deze prijs bestaat niet meer.' }, 404);
    if (row.family_key) return json({ refs: await familyRefs(db, row.family_key), familyKey: row.family_key });
    return json({ item: await itemOf(db, row.item_id) });
  }

  if (b.action === 'fetch' || b.action === 'refresh') {
    let target = null;
    if (b.action === 'refresh') {
      [target] = await db`
        SELECT c.* FROM price_competitors c
        WHERE c.id = ${Number(b.id) || 0} AND ((c.family_key IS NOT NULL AND c.module = ${MODULE})
          OR EXISTS (SELECT 1 FROM price_items i WHERE i.id = c.item_id AND i.module = ${MODULE}))`;
      if (!target) return json({ error: 'Deze prijs bestaat niet meer.' }, 404);
      if (!target.url) return json({ error: 'Bij deze prijs staat geen link.' }, 400);
    }
    const url = target ? target.url : cleanUrl(b.url);
    if (!url) return json({ error: 'Plak eerst de link naar het product op de site van het andere bedrijf.' }, 400);
    let found;
    try { found = await fetchPrice(url); } catch (e) {
      const msg = e instanceof FetchError ? e.message : 'Deze pagina kan nu niet worden opgehaald. Vul de prijs zelf in.';
      return json({ error: msg }, 422);
    }
    if (!found.price) return json({ error: 'Op deze pagina staat geen prijs die automatisch te lezen is. Vul hem zelf in.', company: found.company, title: found.title }, 422);
    if (!target) return json(found);
    await db`UPDATE price_competitors SET price = ${found.price}, checked_by = ${user.name}, checked_at = now() WHERE id = ${target.id}`;
    const out = { before: target.price, price: found.price };
    if (target.family_key) return json({ ...out, refs: await familyRefs(db, target.family_key), familyKey: target.family_key });
    return json({ ...out, item: await itemOf(db, target.item_id) });
  }

  if (b.action === 'import') {
    if (user.role !== 'beheerder') return json({ error: 'Alleen een beheerder kan importeren.' }, 403);
    const items = Array.isArray(b.items) ? b.items.slice(0, 5000) : [];
    const refs = Array.isArray(b.refs) ? b.refs.slice(0, 10000) : [];
    const replace = b.replace === true;
    const rows = [];
    for (const [k, it] of items.entries()) {
      const articleNo = cleanText(it.articleNo, 40);
      const purchase = cents(it.purchase);
      const name = cleanText(it.name, 120);
      if (!articleNo || !name || purchase === undefined) return json({ error: `Regel ${k + 1}: artikelnummer, naam of inkoopprijs ontbreekt.` }, 400);
      const own = it.ownPrice === null || it.ownPrice === undefined ? null : cents(it.ownPrice);
      const specs = Array.isArray(it.specs) ? it.specs.slice(0, 30).map((s) => [cleanText(s[0], 40), cleanText(s[1], 400)]).filter((s) => s[0] && s[1]) : [];
      rows.push({
        module: MODULE, article_no: articleNo, catalog_no: cleanText(it.catalogNo, 40), name, purchase,
        margin: Number.isFinite(it.margin) && it.margin >= 0 && it.margin <= 95 ? it.margin : 30, vat: VATS.includes(it.vat) ? it.vat : 21,
        rounding: Object.hasOwn(ROUNDINGS, it.rounding) ? it.rounding : '95', own_price: own === undefined ? null : own,
        category: cleanText(it.category, 80), family: cleanText(it.family, 120), family_key: cleanText(it.familyKey, 200),
        line: cleanText(it.line, 120), size: cleanText(it.size, 60), size_key: cleanText(it.sizeKey, 40).toLowerCase(),
        specs: db.json(specs), sort: Number.isInteger(it.sort) ? it.sort : k, updated_by: 'Import',
      });
    }
    const refRows = [];
    for (const r of refs) {
      const { c } = readComp(r);
      const familyKey = cleanText(r.familyKey, 200);
      if (c && familyKey) refRows.push({ ...c, module: MODULE, family_key: familyKey, source: 'import', checked_by: 'Import' });
    }
    let added = 0;
    await db.begin(async (tx) => {
      // Moment van de vorige import: artikelen die daarna met de hand zijn gewijzigd, houden hun prijs.
      const [{ t }] = await tx`SELECT max(checked_at) AS t FROM price_competitors WHERE module = ${MODULE} AND source = 'import' AND checked_by = 'Import'`;
      // De vergelijkingen van een import krijgen dezelfde tijd als de artikelen (now() van de transactie).
      const lastImport = t || new Date(0);
      // Een prijs komt van de import als het artikel als laatste door 'Import' is bijgewerkt. Oudere imports zetten
      // daar nog de naam van de beheerder; zolang er geen enkel artikel met 'Import' is, telt daarom de tijd.
      const [{ marked }] = await tx`SELECT EXISTS (SELECT 1 FROM price_items WHERE module = ${MODULE} AND updated_by = 'Import') AS marked`;
      const reset = replace;
      const [{ now }] = await tx`SELECT now() AS now`;
      for (const r of refRows) r.checked_at = now;
      const byImport = marked ? tx`price_items.updated_by = 'Import'` : tx`price_items.updated_at <= ${lastImport}`;
      for (let i = 0; i < rows.length; i += 200) {
        const part = rows.slice(i, i + 200);
        const res = await tx`
          INSERT INTO price_items ${tx(part)}
          ON CONFLICT (module, article_no) WHERE article_no IS NOT NULL DO UPDATE SET
            catalog_no = EXCLUDED.catalog_no, name = EXCLUDED.name, purchase = EXCLUDED.purchase, category = EXCLUDED.category,
            family = EXCLUDED.family, family_key = EXCLUDED.family_key, line = EXCLUDED.line, size = EXCLUDED.size,
            size_key = EXCLUDED.size_key, specs = EXCLUDED.specs, sort = EXCLUDED.sort,
            own_price = CASE WHEN ${reset} AND ${byImport} THEN EXCLUDED.own_price
              ELSE COALESCE(price_items.own_price, EXCLUDED.own_price) END,
            updated_by = CASE WHEN ${byImport} OR price_items.own_price IS NULL THEN EXCLUDED.updated_by ELSE price_items.updated_by END,
            updated_at = CASE WHEN ${byImport} OR price_items.own_price IS NULL THEN now() ELSE price_items.updated_at END
          RETURNING (xmax = 0) AS inserted`;
        added += res.filter((r) => r.inserted).length;
      }
      const keys = [...new Set(refRows.map((r) => r.family_key))];
      if (replace) await tx`DELETE FROM price_competitors WHERE module = ${MODULE} AND source = 'import'`;
      else if (keys.length) await tx`DELETE FROM price_competitors WHERE module = ${MODULE} AND source = 'import' AND family_key IN ${tx(keys)}`;
      for (let i = 0; i < refRows.length; i += 200) await tx`INSERT INTO price_competitors ${tx(refRows.slice(i, i + 200))}`;
    });
    return json({ ok: true, items: rows.length, added, updated: rows.length - added, refs: refRows.length });
  }

  return json({ error: 'Onbekende actie.' }, 400);
});
