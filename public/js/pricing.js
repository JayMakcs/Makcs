// Rekenregels van de Prijstool. Alle bedragen in centen (gehele getallen), zodat er niet met kommagetallen wordt afgerond.
//   Inkoopprijs = excl. btw. Verkoopprijzen en prijzen van concurrenten = incl. btw (zoals de klant ze ziet).
//   Marge = winst als percentage van de verkoopprijs excl. btw:  marge = (verkoop excl − inkoop) / verkoop excl.
//   Minimale verkoopprijs excl. = inkoop / (1 − minimale marge); daarna btw erbij en afronden naar boven.

export const VATS = [21, 9, 0];
export const ROUNDINGS = {
  cent: 'Op de cent',
  '95': 'Op ,95',
  '99': 'Op ,99',
  euro: 'Hele euro',
};

// "12,50", "1.234,56", "€ 12.5", "12" → centen (of null als het geen bedrag is).
export function parseMoney(v) {
  let s = String(v ?? '').replace(/[€\s]/g, '').replace(/^EUR/i, '');
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) s = s.replace(/,/g, ''); // 1,234.56
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return Number.isFinite(c) && c <= 1e9 ? c : null;
}

// "25", "25,5", "25%" → 25.5 (of null)
export function parsePct(v) {
  const s = String(v ?? '').replace(/[%\s]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Number(s);
}

export const euro = (c) => (c === null || c === undefined ? '—'
  : (c / 100).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' }));
export const moneyInput = (c) => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));
export const pct = (p) => (p === null || p === undefined || !Number.isFinite(p) ? '—'
  : `${p.toLocaleString('nl-NL', { maximumFractionDigits: 1 })}%`);

const exOf = (inc, vat) => inc / (1 + vat / 100);

// Afronden naar boven (minimumprijs: nooit eronder) of naar beneden (advies: nooit boven de concurrent).
export function roundPrice(inc, mode, dir = 'up') {
  const c = dir === 'up' ? Math.ceil(inc - 1e-6) : Math.floor(inc + 1e-6);
  if (mode === 'euro') return dir === 'up' ? Math.ceil(c / 100) * 100 : Math.floor(c / 100) * 100;
  if (mode === '95' || mode === '99') {
    const end = Number(mode);
    if (dir === 'up') { const b = Math.floor(c / 100) * 100 + end; return b >= c ? b : b + 100; }
    const b = Math.floor(c / 100) * 100 + end; return b <= c ? b : b - 100;
  }
  return c;
}

// Minimale verkoopprijs (incl. en excl. btw) bij deze inkoopprijs, marge, btw en afronding.
export function minimum({ purchase, margin, vat, rounding }) {
  if (purchase === null || margin === null || margin >= 100) return null;
  const ex = purchase / (1 - margin / 100);
  const inc = roundPrice(ex * (1 + vat / 100), rounding, 'up');
  return { inc, ex: Math.round(exOf(inc, vat)) };
}

// Marge (in %) als je voor deze prijs incl. btw verkoopt.
export function marginAt(inc, { purchase, vat }) {
  if (inc === null || inc === undefined || purchase === null) return null;
  const ex = exOf(inc, vat);
  return ex > 0 ? ((ex - purchase) / ex) * 100 : null;
}

// Hoeveel we onder de marktprijs (het midden van de vergelijkbare prijzen) gaan zitten met het advies.
export const UNDER_MARKET = 0.10;

const median = (xs) => {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
};

// Hoort deze vergelijking bij dit product? Alleen een exact gelijk product telt:
//   een vergelijking die alleen bij dit product hoort, of een uit dezelfde familie met precies dezelfde maat;
//   een set alleen tegen een set met dezelfde inhoud (dat zit in de maat, bijv. "set:8:6-19"), en een los artikel nooit tegen een set of meerpak.
// Andere maten worden niet omgerekend en niet getoond.
export function matches(item, c) {
  if (c.itemId === item.id) return true;
  if (!c.familyKey || c.familyKey !== item.familyKey || (c.sizeKey || '') !== (item.sizeKey || '')) return false;
  return String(item.sizeKey).startsWith('set:') || !(c.pieces > 1);
}

// De vergelijkingen die bij dit product horen, goedkoopste eerst. A-merken zie je wel, maar ze tellen niet mee voor de marktprijs.
export function compare(item, comps = []) {
  return comps.filter((c) => matches(item, c))
    .map((c) => ({ ...c, counts: c.tier !== 'premium' }))
    .sort((a, b) => a.price - b.price);
}

// Marktprijs: het midden van de prijzen van exact hetzelfde product bij andere bedrijven.
export function market(rows) {
  const xs = rows.filter((r) => r.counts).map((r) => r.price);
  return xs.length ? { value: median(xs), n: xs.length, low: Math.min(...xs) } : { value: null, n: 0, low: null };
}

// Alles wat de Prijstool over één product laat zien: minimum, vergelijkingen, marktprijs, advies en de status van je eigen prijs.
export function analyse(item, comps = []) {
  const min = minimum(item);
  const rows = compare(item, comps);
  const mk = market(rows);
  const low = rows.length ? rows[0].price : null;
  const high = rows.length ? rows[rows.length - 1].price : null;
  let advice = null;
  let adviceWhy = '';
  if (min) {
    if (mk.value === null) { advice = null; adviceWhy = 'Nog geen vergelijking met exact dit product: voeg een prijs van een ander bedrijf toe voor een advies.'; }
    else {
      const target = roundPrice(mk.value * (1 - UNDER_MARKET), item.rounding, 'down');
      advice = Math.max(min.inc, target);
      adviceWhy = advice > target ? 'De markt zit onder je minimum: dit is je minimumprijs.'
        : `${Math.round(UNDER_MARKET * 100)}% onder de marktprijs.`;
    }
  }
  const own = item.ownPrice ?? null;
  let status = 'none';
  if (min) {
    if (own !== null && own < min.inc) status = 'below-min';
    else if (mk.value !== null && mk.low < min.inc) status = 'competitor-below';
    else if (own !== null && mk.value !== null && own > mk.value) status = 'pricier';
    else if (own !== null) status = 'ok';
  }
  return { min, rows, market: mk, low, high, count: rows.length, advice, adviceWhy, adviceMargin: marginAt(advice, item), own, ownMargin: marginAt(own, item), status };
}

export const STATUS = {
  'below-min': { cls: 'bad', text: 'Onder je minimale marge' },
  'competitor-below': { cls: 'warn', text: 'Concurrent goedkoper dan je minimum' },
  pricier: { cls: 'warn', text: 'Boven de marktprijs' },
  ok: { cls: 'ok', text: 'Goed geprijsd' },
  none: { cls: '', text: '' },
};
