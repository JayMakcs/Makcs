// EAN-13-streepjescodes: controlecijfer berekenen en de code tekenen als SVG (zonder externe bibliotheek).
// Wordt gebruikt door de server (nieuwe codes maken) en door de pagina Voorraad → Streepjescodes (afdrukken).
// Onze eigen codes beginnen met 21: het bereik voor intern gebruik, zodat ze nooit botsen met codes van fabrikanten.

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).reverse().join(''));
const R = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

// Controlecijfer voor de eerste 12 cijfers.
export function eanCheck(twelve) {
  const d = String(twelve);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (i % 2 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}

export const isEan13 = (code) => /^\d{13}$/.test(code) && eanCheck(code.slice(0, 12)) === code[12];

// Sticker-code voor volgnummer n (1, 2, 3 …): 21 + 10 cijfers + controlecijfer.
export const labelCode = (serial) => { const base = `21${String(serial).padStart(10, '0')}`; return base + eanCheck(base); };

// De 95 strepen (1 = zwart) van een EAN-13-code.
export function eanBits(code) {
  if (!isEan13(code)) throw new Error('Geen geldige EAN-13-code');
  const parity = PARITY[Number(code[0])];
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (parity[i - 1] === 'L' ? L : G)[Number(code[i])];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[Number(code[i])];
  return `${bits}101`;
}

// SVG met strepen en de cijfers eronder (zoals op een winkelproduct). Breedte in 'modules'; schaalt mee met CSS.
export function eanSvg(code, { height = 50 } = {}) {
  const bits = eanBits(code);
  const quiet = 11; // witruimte links (ook ruimte voor het eerste cijfer) en rechts
  const width = quiet + 95 + 7;
  const guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
  let bars = '';
  for (let i = 0; i < 95; i++) {
    if (bits[i] !== '1') continue;
    let run = 1;
    while (bits[i + run] === '1' && guard.has(i) === guard.has(i + run)) run++;
    const h = guard.has(i) ? height + 5 : height;
    bars += `<rect x="${quiet + i}" y="0" width="${run}" height="${h}"/>`;
    i += run - 1;
  }
  const t = (x, s) => `<text x="${x}" y="${height + 12}" text-anchor="middle">${s}</text>`;
  const digits = t(quiet - 5, code[0]) +
    [...code.slice(1, 7)].map((c, i) => t(quiet + 3 + 7 * i + 3.5, c)).join('') +
    [...code.slice(7)].map((c, i) => t(quiet + 50 + 7 * i + 3.5, c)).join('');
  return `<svg class="ean" viewBox="0 0 ${width} ${height + 14}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Streepjescode ${code}">` +
    `<rect width="${width}" height="${height + 14}" fill="#fff"/><g fill="#000" shape-rendering="crispEdges">${bars}</g>` +
    `<g fill="#000" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">${digits}</g></svg>`;
}

// Eén sticker (70 × 37 mm bij afdrukken): naam en maat van het product (als die er zijn), volgnummer en de streepjescode.
const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function stickerHtml({ code, serial, name = '', size = '' }) {
  const nr = serial ? `#${String(serial).padStart(4, '0')}` : '';
  return `<div class="cd-label${name ? ' named' : ''}">` +
    (name ? `<span class="cd-name">${escHtml(name)}</span>` : '') +
    // Met naam is er minder hoogte: kortere strepen, zodat de streepjescode net zo breed (en makkelijk te scannen) blijft.
    `<span class="cd-top"><b>${escHtml(name ? size : 'Iron Tools')}</b><span>${nr}</span></span>${eanSvg(code, { height: name ? 36 : 50 })}</div>`;
}
