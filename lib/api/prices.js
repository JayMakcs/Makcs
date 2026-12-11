// Prijstool van Iron Tools: verkoopprijzen berekenen uit inkoopprijs + minimale marge, en vergelijken met andere bedrijven.
// De berekening zelf staat in public/js/pricing.js (de pagina rekent); hier worden alleen de gegevens bewaard.
//   GET                         → { items }                 (alle producten, met de prijzen van concurrenten)
//   POST { action: 'save', id?, name, purchase, margin, vat, rounding, ownPrice? }  → product nieuw of wijzigen (bedragen in centen)
//   POST { action: 'delete', id }                           → product weg (met zijn concurrentprijzen)
//   POST { action: 'comp-save', itemId, id?, company, price, url? } → prijs van een ander bedrijf toevoegen of wijzigen
//   POST { action: 'comp-delete', id }                      → die prijs weg
//   POST { action: 'fetch', url }                           → { price, company, title } van een webpagina (niets opgeslagen)
//   POST { action: 'refresh', id }                          → prijs van een concurrent opnieuw ophalen via zijn link en opslaan
import { requireRole } from '../guard.js';
import { json, isJsonRequest, handler } from '../http.js';
import { MODULES } from '../../public/js/roles.js';
import { VATS, ROUNDINGS } from '../../public/js/pricing.js';
import { fetchPrice, FetchError } from '../pricefetch.js';

const MODULE = 'irontools';
const ROLES = MODULES[MODULE].roles;
const MAX_CENTS = 100000000; // € 1.000.000
const cleanText = (t, max) => String(t || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const ms = (t) => (t ? new Date(t).getTime() : null);
const cents = (v) => (Number.isInteger(v) && v >= 0 && v <= MAX_CENTS ? v : undefined);
const cleanUrl = (u) => {
  const s = String(u || '').trim().slice(0, 1000);
  if (!s) return '';
  try { const x = new URL(s); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
};

const comp = (c) => ({ id: c.id, company: c.company, price: c.price, url: c.url, checkedBy: c.checked_by || '', checkedAt: ms(c.checked_at) });
const shape = (r, comps) => ({
  id: r.id, name: r.name, purchase: r.purchase, margin: Number(r.margin), vat: r.vat, rounding: r.rounding,
  ownPrice: r.own_price, updatedBy: r.updated_by || '', updatedAt: ms(r.updated_at),
  competitors: comps.filter((c) => c.item_id === r.id).map(comp),
});

async function itemOf(db, id) {
  const [row] = Number.isInteger(id) ? await db`SELECT * FROM price_items WHERE id = ${id} AND module = ${MODULE}` : [];
  if (!row) return null;
  const comps = await db`SELECT * FROM price_competitors WHERE item_id = ${id} ORDER BY price, id`;
  return shape(row, comps);
}

export const GET = handler(async (request) => {
  const { db, error } = await requireRole(request, ROLES);
  if (error) return error;
  const rows = await db`SELECT * FROM price_items WHERE module = ${MODULE} ORDER BY lower(name) LIMIT 2000`;
  const comps = rows.length ? await db`SELECT * FROM price_competitors WHERE item_id IN ${db(rows.map((r) => r.id))} ORDER BY price, id` : [];
  return json({ items: rows.map((r) => shape(r, comps)) });
});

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

  if (b.action === 'comp-save') {
    const itemId = Number(b.itemId);
    const company = cleanText(b.company, 80);
    const price = cents(b.price);
    const url = cleanUrl(b.url);
    if (!company) return json({ error: 'Vul de naam van het bedrijf in.' }, 400);
    if (price === undefined || price === 0) return json({ error: 'Vul een geldige prijs in.' }, 400);
    if (url === null) return json({ error: 'De link moet met http:// of https:// beginnen.' }, 400);
    const [item] = Number.isInteger(itemId) ? await db`SELECT id FROM price_items WHERE id = ${itemId} AND module = ${MODULE}` : [];
    if (!item) return json({ error: 'Dit product staat niet (meer) in de prijstool.' }, 404);
    if (b.id !== undefined && b.id !== null) {
      const [row] = await db`
        UPDATE price_competitors SET company = ${company}, price = ${price}, url = ${url}, checked_by = ${user.name}, checked_at = now()
        WHERE id = ${Number(b.id)} AND item_id = ${itemId} RETURNING id`;
      if (!row) return json({ error: 'Deze prijs bestaat niet meer.' }, 404);
    } else {
      const [{ n }] = await db`SELECT count(*)::int AS n FROM price_competitors WHERE item_id = ${itemId}`;
      if (n >= 50) return json({ error: 'Maximaal 50 bedrijven per product.' }, 400);
      await db`INSERT INTO price_competitors (item_id, company, price, url, checked_by) VALUES (${itemId}, ${company}, ${price}, ${url}, ${user.name})`;
    }
    return json({ item: await itemOf(db, itemId) });
  }

  if (b.action === 'comp-delete') {
    const [row] = await db`
      DELETE FROM price_competitors c USING price_items i
      WHERE c.id = ${Number(b.id) || 0} AND i.id = c.item_id AND i.module = ${MODULE} RETURNING c.item_id`;
    if (!row) return json({ error: 'Deze prijs bestaat niet meer.' }, 404);
    return json({ item: await itemOf(db, row.item_id) });
  }

  if (b.action === 'fetch' || b.action === 'refresh') {
    let target = null;
    if (b.action === 'refresh') {
      [target] = await db`
        SELECT c.* FROM price_competitors c JOIN price_items i ON i.id = c.item_id
        WHERE c.id = ${Number(b.id) || 0} AND i.module = ${MODULE}`;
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
    return json({ item: await itemOf(db, target.item_id), before: target.price, price: found.price });
  }

  return json({ error: 'Onbekende actie.' }, 400);
});
