// Prijstool: de prijs van een product op de webpagina van een ander bedrijf ophalen (gratis, zonder externe dienst).
// Webwinkels zetten de prijs bijna altijd als gestructureerde gegevens in de pagina (schema.org Product/Offer in JSON-LD,
// of meta-tags zoals product:price:amount en itemprop="price"). Die lezen we; de rest van de pagina negeren we.
// Veiligheid: alleen http(s) naar openbare adressen (geen interne netwerken), maximaal 4 doorverwijzingen, 8 seconden, 3 MB.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

// Fouten met een uitleg voor de gebruiker (andere fouten tonen we niet letterlijk).
export class FetchError extends Error {}

const MAX_BYTES = 3 * 1024 * 1024;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

function privateIp(ip) {
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
  }
  const l = ip.toLowerCase();
  return l === '::' || l === '::1' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('ff');
}

async function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new FetchError('Dit is geen geldige link.'); }
  if (!/^https?:$/.test(u.protocol)) throw new FetchError('Alleen links die met http:// of https:// beginnen.');
  if (u.username || u.password || (u.port && !['80', '443'].includes(u.port))) throw new FetchError('Deze link kan niet worden opgehaald.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new FetchError('Deze website is niet gevonden.');
  if (addrs.some((a) => privateIp(a.address))) throw new FetchError('Deze link kan niet worden opgehaald.');
  return u;
}

async function download(raw) {
  let u = await checkUrl(raw);
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(u, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'nl-NL,nl;q=0.9,en;q=0.5' },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      u = await checkUrl(new URL(res.headers.get('location'), u).href);
      continue;
    }
    if (res.status === 403 || res.status === 429 || res.status === 503) throw new FetchError('Deze website laat de prijs niet automatisch ophalen. Vul hem zelf in.');
    if (!res.ok) throw new FetchError(`De pagina gaf een fout (${res.status}). Kijk of de link klopt.`);
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      chunks.push(value);
      if (size > MAX_BYTES) { reader.cancel().catch(() => {}); break; }
    }
    return { html: Buffer.concat(chunks).toString('utf8'), url: u };
  }
  throw new FetchError('Deze link verwijst te vaak door.');
}

const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ').trim();

// Bedrag uit gestructureerde gegevens: "12.95", 12.95, "12,95", "1.234,56" → centen.
function toCents(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null;
  let s = String(v ?? '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n < 1e7 ? Math.round(n * 100) : null;
}

function* walk(node) {
  if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
  if (!node || typeof node !== 'object') return;
  yield node;
  for (const k of ['@graph', 'mainEntity', 'itemListElement', 'item', 'hasVariant', 'isVariantOf']) if (node[k]) yield* walk(node[k]);
}
const isType = (n, t) => [].concat(n['@type'] || []).some((x) => String(x).toLowerCase() === t);

function offerPrice(offers) {
  const found = [];
  for (const o of [].concat(offers || [])) {
    if (!o || typeof o !== 'object') continue;
    const cur = String(o.priceCurrency || o.priceSpecification?.priceCurrency || 'EUR').toUpperCase();
    if (cur !== 'EUR') continue;
    const p = toCents(o.price ?? o.lowPrice ?? [].concat(o.priceSpecification || [])[0]?.price);
    if (p) found.push(p);
    if (o.offers) found.push(...offerPrice(o.offers));
  }
  return found;
}

function fromJsonLd(html) {
  const out = [];
  let name = '';
  for (const m of html.matchAll(/<script[^>]+type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    for (const n of walk(data)) {
      if (isType(n, 'product') || isType(n, 'productgroup')) {
        const p = offerPrice(n.offers);
        if (p.length) { out.push(...p); if (!name && n.name) name = decode(n.name); }
      } else if ((isType(n, 'offer') || isType(n, 'aggregateoffer')) && !out.length) {
        out.push(...offerPrice(n));
      }
    }
  }
  return { prices: out, name };
}

function meta(html, key) {
  const re = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${key}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  return tag ? decode(tag.match(/content=["']([^"']*)["']/i)?.[1]) : '';
}

export async function fetchPrice(raw) {
  const { html, url } = await download(String(raw || '').trim());
  const ld = fromJsonLd(html);
  let price = ld.prices.length ? Math.min(...ld.prices) : null;
  if (price === null) {
    for (const k of ['product:price:amount', 'og:price:amount', 'price', 'twitter:data1']) {
      const c = toCents(meta(html, k));
      if (c) { price = c; break; }
    }
  }
  if (price === null) {
    const tag = html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']|content=["']([^"']+)["'][^>]*itemprop=["']price["']/i);
    if (tag) price = toCents(tag[1] || tag[2]);
  }
  // Bedrijfsnaam uit het webadres (toolstation.nl → Toolstation); og:site_name is vaak een slogan of "Main Website".
  const parts = url.hostname.replace(/^www\d*\./, '').split('.');
  const base = parts.length > 2 && /^(co|com|org)$/.test(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2] || parts[0];
  const site = base.charAt(0).toUpperCase() + base.slice(1);
  const title = ld.name || meta(html, 'og:title') || decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  return { price, company: site.slice(0, 80), title: title.slice(0, 160), url: url.href };
}
