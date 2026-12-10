// Productfoto netjes maken, helemaal op de telefoon zelf (gratis; de foto gaat nergens heen):
//   1. product uit de achtergrond halen met U²-Net (js/vendor/u2net, Apache-2.0) via onnxruntime-web (js/vendor/onnx, MIT);
//   2. glans (uitgebeten witte plekken) bijwerken met de kleuren eromheen;
//   3. belichting gelijk trekken (schaduw op het product zachter, wit is echt wit);
//   4. op een witte achtergrond zonder schaduw, vierkant (1:1), met het Iron Tools-logo rechtsonder.
// Lukt het uitknippen niet goed (bijv. het product vult de hele foto), dan gebruiken we de hele foto, wel opgeschoond.
const ORT = '/js/vendor/onnx/';
const MODEL = '/js/vendor/u2net/u2netp.onnx';
const LOGO = '/img/irontools.svg';
const OUT = 1000; // pixels, vierkant
const WORK = 900; // rekenformaat (langste zijde)
const LOGO_COLOR = '#1c1f26';

let sessionPromise = null;
function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => fail(new Error('laden mislukt')) });
    document.head.append(s);
  });
}
function getSession() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      if (!window.ort) await loadScript(`${ORT}ort.wasm.min.js`);
      const { ort } = window;
      ort.env.wasm.wasmPaths = ORT;
      ort.env.wasm.numThreads = 1; // geen SharedArrayBuffer nodig
      ort.env.wasm.proxy = false;
      return ort.InferenceSession.create(MODEL, { executionProviders: ['wasm'] });
    })();
    sessionPromise.catch(() => { sessionPromise = null; });
  }
  return sessionPromise;
}
export function warmUpPhoto() { getSession().catch(() => {}); loadLogo().catch(() => {}); }

let logoPromise = null;
function loadLogo() {
  if (!logoPromise) {
    logoPromise = new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => fail(new Error('logo'));
      img.src = LOGO;
    });
    logoPromise.catch(() => { logoPromise = null; });
  }
  return logoPromise;
}

// Masker (0..1 per pixel, w×h) van het product.
async function segment(canvas) {
  const S = 320;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, S, S);
  const px = ctx.getImageData(0, 0, S, S).data;
  let max = 1;
  for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
  const mean = [0.485, 0.456, 0.406]; const std = [0.229, 0.224, 0.225];
  const input = new Float32Array(3 * S * S);
  for (let i = 0, p = 0; p < S * S; i += 4, p++) {
    for (let ch = 0; ch < 3; ch++) input[ch * S * S + p] = (px[i + ch] / max - mean[ch]) / std[ch];
  }
  const session = await getSession();
  const { ort } = window;
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, S, S]) });
  const d = out[session.outputNames[0]].data;
  let lo = Infinity; let hi = -Infinity;
  for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; }
  // Masker terug naar het formaat van de foto (via een canvas, zodat het vloeiend wordt opgeschaald).
  const m = document.createElement('canvas');
  m.width = S; m.height = S;
  const mctx = m.getContext('2d');
  const img = mctx.createImageData(S, S);
  for (let p = 0; p < S * S; p++) { const v = Math.round(((d[p] - lo) / (hi - lo || 1)) * 255); img.data.set([v, v, v, 255], p * 4); }
  mctx.putImageData(img, 0, 0);
  const big = document.createElement('canvas');
  big.width = canvas.width; big.height = canvas.height;
  const bctx = big.getContext('2d', { willReadFrequently: true });
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(m, 0, 0, big.width, big.height);
  const bd = bctx.getImageData(0, 0, big.width, big.height).data;
  const mask = new Float32Array(big.width * big.height);
  for (let p = 0; p < mask.length; p++) {
    const t = Math.min(1, Math.max(0, (bd[p * 4] / 255 - 0.25) / 0.5));
    mask[p] = t * t * (3 - 2 * t); // zachte rand
  }
  return mask;
}

// Gemiddelde over een vierkant (2r+1) via een integraalbeeld: snel, ook bij grote r.
function boxBlur(src, w, h, r) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += src[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r); const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r); const x1 = Math.min(w, x + r + 1);
      out[y * w + x] = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

// Glans: kleine, uitgebeten (bijna puur witte) plekken op het product waar de rand eromheen duidelijk niet wit is.
// (Een wit etiket is groot en/of heeft een witte rand eromheen: dat blijft staan.) De plek vullen we met de kleur eromheen.
function removeGlare(rgb, alpha, w, h) {
  const n = w * h;
  const lum = (p) => 0.299 * rgb[p * 3] + 0.587 * rgb[p * 3 + 1] + 0.114 * rgb[p * 3 + 2];
  const white = new Uint8Array(n);
  let area = 0;
  for (let p = 0; p < n; p++) {
    if (alpha[p] < 0.5) continue;
    area++;
    if (Math.min(rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]) >= 235) white[p] = 1;
  }
  const lab = new Int32Array(n); const stack = []; const comps = [];
  for (let p0 = 0; p0 < n; p0++) {
    if (!white[p0] || lab[p0]) continue;
    const id = comps.length + 1; const c = { size: 0, x0: w, y0: h, x1: 0, y1: 0 };
    lab[p0] = id; stack.push(p0);
    while (stack.length) {
      const p = stack.pop(); const x = p % w; const y = (p - x) / w;
      c.size++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (const q of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) if (q >= 0 && q < n && white[q] && !lab[q]) { lab[q] = id; stack.push(q); }
    }
    comps.push(c);
  }
  const glare = new Float32Array(n);
  let any = false;
  const ringRgb = [0, 0, 0]; let ringN = 0; // kleur van de rand rond de glans: daarmee vullen we op
  comps.forEach((c, i) => {
    if (c.size < 12 || c.size > area * 0.06) return;
    // Rand rond de plek (binnen het product): gemiddelde helderheid en hoeveel ervan ook wit is.
    const pad = 10 + Math.round(Math.sqrt(c.size) * 0.5); // ruim genoeg: bij een letter-'o' valt de rand dan weer op het witte etiket
    let sum = 0; let cnt = 0; let whites = 0; const ringPx = [];
    for (let y = Math.max(0, c.y0 - pad); y <= Math.min(h - 1, c.y1 + pad); y++) {
      for (let x = Math.max(0, c.x0 - pad); x <= Math.min(w - 1, c.x1 + pad); x++) {
        const p = y * w + x;
        if (lab[p] === i + 1 || alpha[p] < 0.5) continue;
        if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) continue; // alleen de rand buiten het kader
        cnt++; sum += lum(p); if (white[p]) whites++;
        ringPx.push(p);
      }
    }
    if (cnt < 8 || whites / cnt > 0.25 || sum / cnt > 200) return;
    any = true;
    // Kleur van het oppervlak onder de glans: gemiddelde van de donkerste helft van de rand (niet van de gloed).
    const ringMean = sum / cnt;
    let surf = 0; let surfN = 0;
    for (const p of ringPx) if (lum(p) <= ringMean) { ringRgb[0] += rgb[p * 3]; ringRgb[1] += rgb[p * 3 + 1]; ringRgb[2] += rgb[p * 3 + 2]; ringN++; surf += lum(p); surfN++; }
    surf /= surfN || 1;
    // De plek plus de zachte gloed eromheen: alles in de buurt dat duidelijk lichter is dan de rand.
    // Uitbreiden vanaf de plek naar aangrenzende pixels die lichter zijn dan de rand én kleurloos (glans is wit, geen geel of rood).
    const limit = surf + 0.1 * (255 - surf) + 6; // tot vlak boven de kleur van het oppervlak: dan blijft er geen lichte kring over
    const g = Math.round(Math.sqrt(c.size) * 0.9) + 6;
    const gx0 = c.x0 - g; const gx1 = c.x1 + g; const gy0 = c.y0 - g; const gy1 = c.y1 + g;
    const grow = [];
    for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (lab[y * w + x] === i + 1) { glare[y * w + x] = 1; grow.push(y * w + x); }
    while (grow.length) {
      const p = grow.pop(); const x = p % w; const y = (p - x) / w;
      for (const [qx, qy] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (qx < Math.max(0, gx0) || qx > Math.min(w - 1, gx1) || qy < Math.max(0, gy0) || qy > Math.min(h - 1, gy1)) continue;
        const q = qy * w + qx;
        if (glare[q] || alpha[q] < 0.3) continue;
        const sat = Math.max(rgb[q * 3], rgb[q * 3 + 1], rgb[q * 3 + 2]) - Math.min(rgb[q * 3], rgb[q * 3 + 1], rgb[q * 3 + 2]);
        if (lum(q) > limit && sat < 50) { glare[q] = 1; grow.push(q); }
      }
    }
  });
  if (!any) return;
  // Iets ruimer nemen, zodat er geen lichte rand van de gloed overblijft.
  const grow = boxBlur(glare, w, h, 4);
  for (let p = 0; p < n; p++) glare[p] = grow[p] > 0.01 && alpha[p] > 0.3 ? 1 : 0;
  const rc = ringRgb.map((v) => v / (ringN || 1));
  const valid = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    if (glare[p]) continue;
    const d = Math.abs(rgb[p * 3] - rc[0]) + Math.abs(rgb[p * 3 + 1] - rc[1]) + Math.abs(rgb[p * 3 + 2] - rc[2]);
    valid[p] = Math.min(1, alpha[p] * 2) * Math.exp(-d / 45); // vooral pixels in de kleur van de rand
  }
  const fill = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const done = new Uint8Array(n);
  for (const r of [6, 16, 40, 100]) {
    const wsum = boxBlur(valid, w, h, r);
    const ch = [0, 1, 2].map((c) => { const v = new Float32Array(n); for (let p = 0; p < n; p++) v[p] = rgb[p * 3 + c] * valid[p]; return boxBlur(v, w, h, r); });
    for (let p = 0; p < n; p++) {
      if (!glare[p] || done[p] || wsum[p] < 0.04) continue;
      for (let c = 0; c < 3; c++) fill[c][p] = ch[c][p] / wsum[p];
      done[p] = 1;
    }
  }
  const soft = boxBlur(glare, w, h, 2); // zachte overgang aan de buitenkant
  for (let p = 0; p < n; p++) {
    if (!done[p] || !soft[p]) continue;
    const a = Math.min(1, soft[p] * 2);
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = rgb[p * 3 + c] * (1 - a) + fill[c][p] * a;
  }
}

// Belichting: schaduw op het product zachter maken (grote, donkere verlopen ophalen) en wit/zwart rechttrekken.
function evenLight(rgb, alpha, w, h) {
  const n = w * h;
  const lum = new Float32Array(n); const wgt = new Float32Array(n);
  for (let p = 0; p < n; p++) { wgt[p] = alpha[p]; lum[p] = (0.299 * rgb[p * 3] + 0.587 * rgb[p * 3 + 1] + 0.114 * rgb[p * 3 + 2]) * alpha[p]; }
  const r = Math.max(10, Math.round(Math.min(w, h) / 6));
  const bl = boxBlur(lum, w, h, r); const bw = boxBlur(wgt, w, h, r);
  // Helderheid van het product (zonder randen) om te bepalen hoe licht 'normaal' is.
  const vals = [];
  for (let p = 0; p < n; p += 7) if (alpha[p] > 0.9) vals.push(bl[p] / (bw[p] || 1));
  if (vals.length < 50) return;
  vals.sort((a, b) => a - b);
  const ref = vals[Math.floor(vals.length * 0.85)];
  // Contrast: zwart- en witpunt van het product.
  const pix = [];
  for (let p = 0; p < n; p += 5) if (alpha[p] > 0.9) pix.push(0.299 * rgb[p * 3] + 0.587 * rgb[p * 3 + 1] + 0.114 * rgb[p * 3 + 2]);
  pix.sort((a, b) => a - b);
  // Hooguit licht rekken: zwartpunt niet boven 25, witpunt niet onder 225 (anders worden kleuren schreeuwerig).
  const black = Math.min(25, pix[Math.floor(pix.length * 0.01)]); const white = Math.max(225, pix[Math.floor(pix.length * 0.995)]);
  for (let p = 0; p < n; p++) {
    if (alpha[p] <= 0) continue;
    const local = bl[p] / (bw[p] || 1);
    const gain = Math.min(1.25, Math.max(1, ref / Math.max(local, 1)) ** 0.4); // alleen ophalen, en met mate
    for (let c = 0; c < 3; c++) {
      const v = ((rgb[p * 3 + c] * gain - black) / (white - black)) * 255;
      rgb[p * 3 + c] = Math.min(255, Math.max(0, v));
    }
  }
}

// Achtergrondkleur per pixel schatten uit de rand van de foto (vlak per kleurkanaal: vangt ook verlopen op).
function backgroundPlane(rgb, w, h) {
  const band = Math.max(4, Math.round(Math.min(w, h) * 0.03));
  const samples = [];
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue;
      const p = (y * w + x) * 3;
      samples.push([x / w, y / h, rgb[p], rgb[p + 1], rgb[p + 2]]);
    }
  }
  // Raakt het product de rand, dan horen die randpixels niet bij de achtergrond: alleen pixels dicht bij de
  // meest voorkomende randkleur (mediaan) gebruiken.
  const med = [2, 3, 4].map((k) => samples.map((s) => s[k]).sort((a, b) => a - b)[samples.length >> 1]);
  const dist = (s) => Math.abs(s[2] - med[0]) + Math.abs(s[3] - med[1]) + Math.abs(s[4] - med[2]);
  const ds = samples.map(dist).sort((a, b) => a - b);
  const cut = Math.max(30, ds[Math.floor(ds.length * 0.6)] * 2.5);
  // Kleinste-kwadraten: c = a + b·x + d·y over de randpixels.
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; const T = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const sm of samples) {
    if (dist(sm) > cut) continue;
    const v = [1, sm[0], sm[1]];
    for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) S[i][j] += v[i] * v[j]; for (let c = 0; c < 3; c++) T[c][i] += v[i] * sm[2 + c]; }
  }
  const solve = (A, b) => { // 3×3 via Cramer
    const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(A) || 1;
    return [0, 1, 2].map((k) => det(A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)))) / D);
  };
  return [0, 1, 2].map((c) => solve(S, T[c]));
}

// Masker van het product: (AI-masker ∪ 'wijkt af van de achtergrondkleur'), schaduw telt als achtergrond,
// alleen de grootste stukken, gaten binnenin opgevuld, zachte rand.
function buildMask(rgb, u2, w, h) {
  const n = w * h;
  const plane = backgroundPlane(rgb, w, h);
  const fg = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const bg = plane.map((k) => k[0] + k[1] * (x / w) + k[2] * (y / h));
      const r = rgb[p * 3]; const g = rgb[p * 3 + 1]; const b = rgb[p * 3 + 2];
      const sum = r + g + b + 1; const bsum = bg[0] + bg[1] + bg[2] + 1;
      const dc = Math.abs(r / sum - bg[0] / bsum) + Math.abs(g / sum - bg[1] / bsum) + Math.abs(b / sum - bg[2] / bsum);
      const dl = sum / bsum;
      // Achtergrond: zelfde kleurtint, even licht of donkerder (schaduw), niet veel lichter.
      const isBg = dc < 0.06 && dl > 0.3 && dl < 1.18;
      const surelyBg = dc < 0.03 && dl > 0.55 && dl < 1.12; // precies de achtergrondkleur (of de schaduw ervan)
      fg[p] = isBg ? 0 : 1;
      if (u2 && u2[p] > 0.8 && !surelyBg) fg[p] = 1; // AI-masker helpt bij producten in dezelfde kleur als de achtergrond
    }
  }
  // Ruis weg: openen (krimpen en weer groeien).
  let m = boxBlur(fg, w, h, 2);
  for (let p = 0; p < n; p++) m[p] = m[p] > 0.85 ? 1 : 0;
  m = boxBlur(m, w, h, 2);
  for (let p = 0; p < n; p++) m[p] = m[p] > 0.15 ? 1 : 0;
  // Grootste stukken houden.
  const lab = new Int32Array(n); const sizes = [0];
  const stack = [];
  for (let p0 = 0; p0 < n; p0++) {
    if (!m[p0] || lab[p0]) continue;
    const id = sizes.length; let size = 0;
    lab[p0] = id; stack.push(p0);
    while (stack.length) {
      const p = stack.pop(); size++;
      const x = p % w;
      for (const q of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) {
        if (q >= 0 && q < n && m[q] && !lab[q]) { lab[q] = id; stack.push(q); }
      }
    }
    sizes.push(size);
  }
  const biggest = Math.max(0, ...sizes);
  const keep = sizes.map((sz) => sz >= biggest * 0.15 && sz > 0);
  const solid = new Uint8Array(n);
  for (let p = 0; p < n; p++) solid[p] = keep[lab[p]] ? 1 : 0;
  // Gaten opvullen: alles wat je vanaf de rand niet kunt bereiken zonder door het product te gaan, hoort erbij.
  const outside = new Uint8Array(n);
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const p = y * w + x; if (!solid[p] && !outside[p]) { outside[p] = 1; stack.push(p); } }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const p = y * w + x; if (!solid[p] && !outside[p]) { outside[p] = 1; stack.push(p); } }
  while (stack.length) {
    const p = stack.pop(); const x = p % w;
    for (const q of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) {
      if (q >= 0 && q < n && !solid[q] && !outside[q]) { outside[q] = 1; stack.push(q); }
    }
  }
  const hard = new Float32Array(n);
  for (let p = 0; p < n; p++) hard[p] = outside[p] ? 0 : 1;
  return boxBlur(hard, w, h, 1); // zachte rand
}

// canvas (foto) → canvas OUT×OUT: product op wit, met logo rechtsonder.
export async function makeProductPhoto(src) {
  const scale = Math.min(1, WORK / Math.max(src.width, src.height));
  const w = Math.round(src.width * scale); const h = Math.round(src.height * scale);
  const work = document.createElement('canvas');
  work.width = w; work.height = h;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(src, 0, 0, w, h);
  const data = wctx.getImageData(0, 0, w, h);
  const n = w * h;
  const rgb = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) { rgb[p * 3] = data.data[p * 4]; rgb[p * 3 + 1] = data.data[p * 4 + 1]; rgb[p * 3 + 2] = data.data[p * 4 + 2]; }

  const u2 = await segment(work).catch(() => null);
  let alpha = buildMask(rgb, u2, w, h);
  // Klopt het masker? Te klein of bijna alles → hele foto gebruiken.
  let cover = 0;
  for (let p = 0; p < n; p++) cover += alpha[p];
  if (cover < n * 0.03 || cover > n * 0.97) alpha = new Float32Array(n).fill(1);

  removeGlare(rgb, alpha, w, h);
  evenLight(rgb, alpha, w, h);

  // Uitsnede rond het product.
  let x0 = w; let y0 = h; let x1 = 0; let y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0 || y1 <= y0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
  // Product op wit (alpha-mengen met wit = geen rand, geen schaduw).
  for (let p = 0; p < n; p++) {
    const a = alpha[p];
    data.data[p * 4] = rgb[p * 3] * a + 255 * (1 - a);
    data.data[p * 4 + 1] = rgb[p * 3 + 1] * a + 255 * (1 - a);
    data.data[p * 4 + 2] = rgb[p * 3 + 2] * a + 255 * (1 - a);
    data.data[p * 4 + 3] = 255;
  }
  wctx.putImageData(data, 0, 0);

  const out = document.createElement('canvas');
  out.width = OUT; out.height = OUT;
  const o = out.getContext('2d');
  o.fillStyle = '#fff';
  o.fillRect(0, 0, OUT, OUT);
  const bw = x1 - x0 + 1; const bh = y1 - y0 + 1;
  const fit = Math.min((OUT * 0.8) / bw, (OUT * 0.78) / bh);
  const dw = bw * fit; const dh = bh * fit;
  o.imageSmoothingQuality = 'high';
  o.drawImage(work, x0, y0, bw, bh, (OUT - dw) / 2, (OUT - dh) / 2 - OUT * 0.02, dw, dh);

  // Logo rechtsonder, in donkergrijs (het logobestand is wit).
  const logo = await loadLogo().catch(() => null);
  if (logo) {
    const lw = OUT * 0.2; const lh = lw * (298.5 / 611.1); // verhouding van het logo (viewBox)
    const l = document.createElement('canvas');
    l.width = Math.round(lw); l.height = Math.round(lh);
    const lctx = l.getContext('2d');
    lctx.drawImage(logo, 0, 0, l.width, l.height);
    lctx.globalCompositeOperation = 'source-in';
    lctx.fillStyle = LOGO_COLOR;
    lctx.fillRect(0, 0, l.width, l.height);
    o.globalAlpha = 0.9;
    o.drawImage(l, OUT - l.width - OUT * 0.035, OUT - l.height - OUT * 0.035);
    o.globalAlpha = 1;
  }
  return out;
}
