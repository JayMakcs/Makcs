// Productfoto netjes maken, helemaal op de telefoon zelf (gratis; de foto gaat nergens heen):
//   1. product uit de achtergrond halen met U²-Net (js/vendor/u2net, Apache-2.0) via onnxruntime-web (js/vendor/onnx, MIT):
//      eerst op de hele foto om het product te vinden, dan nog eens ingezoomd op het product voor scherpe randen;
//   2. glans (uitgebeten witte plekken) bijwerken met de kleuren eromheen;
//   3. belichting gelijk trekken (schaduw op het product zachter, wit is echt wit);
//   4. scheef gefotografeerd? Dan recht zetten;
//   5. groot in beeld op een witte achtergrond zonder schaduw, vierkant (1:1), met het Iron Tools-logo rechtsonder.
// Daarnaast een uitsnede van alleen het product op volle resolutie, om de tekst van te lezen (zonder rommel uit de achtergrond).
// Lukt het uitknippen niet (bijv. het product vult de hele foto), dan gebruiken we de hele foto, wel opgeschoond.
const ORT = '/js/vendor/onnx/';
const MODEL = '/js/vendor/u2net/u2netp.onnx';
const LOGO = '/img/irontools.svg';
const OUT = 1000; // pixels, vierkant
const WORK = 900; // rekenformaat (langste zijde)
const NET = 320; // invoerformaat van U²-Net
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
      // Meerdere processorkernen kan alleen op een 'afgeschermde' pagina (de scanner: COOP/COEP in vercel.json).
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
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

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// U²-Net op een stuk (sx, sy, sw, sh) van de foto → NET×NET kansen (0..1) dat een pixel bij het product hoort.
// flip: ook gespiegeld laten kijken en het gemiddelde nemen (rustiger randen).
async function runNet(src, sx, sy, sw, sh, flip) {
  const session = await getSession();
  const { ort } = window;
  const once = async (mirror) => {
    const c = canvas(NET, NET);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (mirror) { ctx.translate(NET, 0); ctx.scale(-1, 1); }
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, NET, NET);
    const px = ctx.getImageData(0, 0, NET, NET).data;
    let max = 1;
    for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
    const mean = [0.485, 0.456, 0.406]; const std = [0.229, 0.224, 0.225];
    const input = new Float32Array(3 * NET * NET);
    for (let i = 0, p = 0; p < NET * NET; i += 4, p++) {
      for (let ch = 0; ch < 3; ch++) input[ch * NET * NET + p] = (px[i + ch] / max - mean[ch]) / std[ch];
    }
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, NET, NET]) });
    const d = out[session.outputNames[0]].data;
    let lo = Infinity; let hi = -Infinity;
    for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const r = new Float32Array(NET * NET);
    const span = Math.max(hi - lo, 0.3); // niets duidelijks gevonden → ook geen duidelijk masker
    for (let y = 0; y < NET; y++) for (let x = 0; x < NET; x++) r[y * NET + x] = (d[y * NET + (mirror ? NET - 1 - x : x)] - lo) / span;
    return r;
  };
  const a = await once(false);
  if (!flip) return a;
  const b = await once(true);
  for (let i = 0; i < a.length; i++) a[i] = (a[i] + b[i]) / 2;
  return a;
}

// NET×NET-uitkomst voor het stuk (sx, sy, sw, sh) terugzetten in een masker van w×h (bilineair).
function place(net, mask, w, h, sx, sy, sw, sh) {
  const x0 = Math.max(0, Math.floor(sx)); const x1 = Math.min(w, Math.ceil(sx + sw));
  const y0 = Math.max(0, Math.floor(sy)); const y1 = Math.min(h, Math.ceil(sy + sh));
  for (let y = y0; y < y1; y++) {
    const fy = Math.min(NET - 1, Math.max(0, ((y + 0.5 - sy) / sh) * NET - 0.5));
    const iy = Math.min(NET - 2, Math.floor(fy)); const ty = fy - iy;
    for (let x = x0; x < x1; x++) {
      const fx = Math.min(NET - 1, Math.max(0, ((x + 0.5 - sx) / sw) * NET - 0.5));
      const ix = Math.min(NET - 2, Math.floor(fx)); const tx = fx - ix;
      const a = net[iy * NET + ix] * (1 - tx) + net[iy * NET + ix + 1] * tx;
      const b = net[(iy + 1) * NET + ix] * (1 - tx) + net[(iy + 1) * NET + ix + 1] * tx;
      mask[y * w + x] = a * (1 - ty) + b * ty;
    }
  }
}

// Samenhangende stukken van een 0/1-beeld: label per pixel + grootte en kader per stuk.
function components(bin, w, h) {
  const n = w * h; const lab = new Int32Array(n); const comps = [null]; const stack = [];
  for (let p0 = 0; p0 < n; p0++) {
    if (!bin[p0] || lab[p0]) continue;
    const id = comps.length; const c = { size: 0, x0: w, y0: h, x1: 0, y1: 0 };
    lab[p0] = id; stack.push(p0);
    while (stack.length) {
      const p = stack.pop(); const x = p % w; const y = (p - x) / w;
      c.size++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (y > 0 && bin[p - w] && !lab[p - w]) { lab[p - w] = id; stack.push(p - w); }
      if (y < h - 1 && bin[p + w] && !lab[p + w]) { lab[p + w] = id; stack.push(p + w); }
      if (x > 0 && bin[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack.push(p - 1); }
      if (x < w - 1 && bin[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack.push(p + 1); }
    }
    comps.push(c);
  }
  return { lab, comps };
}

// Het product: de grote stukken van het masker (losse vlekjes in de achtergrond vallen weg).
function mainParts(mask, w, h, thr = 0.5) {
  const n = w * h; const bin = new Uint8Array(n);
  for (let p = 0; p < n; p++) bin[p] = mask[p] > thr ? 1 : 0;
  const { lab, comps } = components(bin, w, h);
  const biggest = Math.max(0, ...comps.slice(1).map((c) => c.size));
  const keep = comps.map((c) => !!c && c.size >= Math.max(30, biggest * 0.1));
  const out = new Uint8Array(n); let box = null;
  comps.forEach((c, i) => {
    if (!keep[i]) return;
    box = box ? { x0: Math.min(box.x0, c.x0), y0: Math.min(box.y0, c.y0), x1: Math.max(box.x1, c.x1), y1: Math.max(box.y1, c.y1) } : { ...c };
  });
  for (let p = 0; p < n; p++) out[p] = keep[lab[p]] ? 1 : 0;
  return { bin: out, box, area: comps.reduce((s, c, i) => s + (keep[i] ? c.size : 0), 0) };
}

// Gaten in het product: alles wat je vanaf de rand niet kunt bereiken. maxHole: grotere gaten blijven open (bijv. een handgreep).
function fillHoles(bin, w, h, maxHole) {
  const n = w * h; const inv = new Uint8Array(n);
  for (let p = 0; p < n; p++) inv[p] = bin[p] ? 0 : 1;
  const { lab, comps } = components(inv, w, h);
  const out = Uint8Array.from(bin);
  const fill = comps.map((c) => !!c && c.x0 > 0 && c.y0 > 0 && c.x1 < w - 1 && c.y1 < h - 1 && c.size <= maxHole);
  for (let p = 0; p < n; p++) if (fill[lab[p]]) out[p] = 1;
  return out;
}

// Randen van het masker laten aansluiten op de randen in de foto (guided filter op de grijswaarden).
function guided(I, P, w, h, r, eps) {
  const n = w * h; const II = new Float32Array(n); const IP = new Float32Array(n);
  for (let p = 0; p < n; p++) { II[p] = I[p] * I[p]; IP[p] = I[p] * P[p]; }
  const mI = boxBlur(I, w, h, r); const mP = boxBlur(P, w, h, r); const mII = boxBlur(II, w, h, r); const mIP = boxBlur(IP, w, h, r);
  const A = new Float32Array(n); const B = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const a = (mIP[p] - mI[p] * mP[p]) / (mII[p] - mI[p] * mI[p] + eps);
    A[p] = a; B[p] = mP[p] - a * mI[p];
  }
  const mA = boxBlur(A, w, h, r); const mB = boxBlur(B, w, h, r);
  const q = new Float32Array(n);
  for (let p = 0; p < n; p++) q[p] = Math.min(1, Math.max(0, mA[p] * I[p] + mB[p]));
  return q;
}

// Hoek (radialen) waarmee het product recht komt te staan, of 0. Kleinste omsluitende rechthoek via de convexe omhulling.
function straightenAngle(bin, w, h, area) {
  const pts = [];
  for (let y = 0; y < h; y++) {
    let first = -1; let last = -1;
    for (let x = 0; x < w; x++) if (bin[y * w + x]) { if (first < 0) first = x; last = x; }
    if (first >= 0) { pts.push([first, y]); if (last !== first) pts.push([last, y]); }
  }
  if (pts.length < 10) return 0;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = []; const upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  const boxAt = (t) => {
    const c = Math.cos(t); const s = Math.sin(t);
    let a0 = Infinity; let a1 = -Infinity; let b0 = Infinity; let b1 = -Infinity;
    for (const [x, y] of hull) { const a = x * c + y * s; const b = -x * s + y * c; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; }
    return { area: (a1 - a0) * (b1 - b0), long: Math.max(a1 - a0, b1 - b0), short: Math.min(a1 - a0, b1 - b0) };
  };
  let best = { area: Infinity, t: 0 };
  for (let i = 0; i < hull.length; i++) {
    const [x0, y0] = hull[i]; const [x1, y1] = hull[(i + 1) % hull.length];
    let t = Math.atan2(y1 - y0, x1 - x0);
    t = ((t % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2); // 0..90°
    if (t > Math.PI / 4) t -= Math.PI / 2; // -45..45°
    const b = boxAt(t);
    if (b.area < best.area) best = { ...b, t };
  }
  const straight = boxAt(0);
  const deg = Math.abs(best.t) * 180 / Math.PI;
  // Alleen draaien als het echt scheef staat, het kader er duidelijk kleiner van wordt, en het product
  // hoekig (doos, bus, waterpas) of langwerpig (gereedschap, koker) is. Een rolmaat met uitgetrokken band laten we zo.
  const boxy = area / best.area >= 0.72; const long = best.long / Math.max(1, best.short) >= 2.6;
  if (deg < 2 || deg > 40 || straight.area / best.area < 1.06 || !(boxy || long)) return 0;
  return best.t;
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


// Masker (0..1, w×h) van het product in de werkfoto, of null als er niets duidelijks te vinden is.
async function productMask(work, rgb, w, h) {
  const n = w * h;
  // 1. Hele foto: waar staat het product?
  const m1 = new Float32Array(n);
  place(await runNet(work, 0, 0, w, h, false), m1, w, h, 0, 0, w, h);
  const first = mainParts(m1, w, h, 0.25); // ruim: ook delen waar het model twijfelt (dunne tuit, steel) vallen in de uitsnede
  if (!first.box) return null;
  // 2. Ingezoomd op het product (met ruimte eromheen): fijnere randen, dunne delen blijven heel.
  const { x0, y0, x1, y1 } = first.box;
  const mx = (x1 - x0 + 1) * 0.15 + 8; const my = (y1 - y0 + 1) * 0.15 + 8;
  const sx = Math.max(0, x0 - mx); const sy = Math.max(0, y0 - my);
  const sw = Math.min(w, x1 + 1 + mx) - sx; const sh = Math.min(h, y1 + 1 + my) - sy;
  const m = new Float32Array(n);
  if (sw * sh < n * 0.8) {
    place(await runNet(work, sx, sy, sw, sh, false), m, w, h, sx, sy, sw, sh);
  } else {
    m.set(m1); // het product vult de foto al: inzoomen helpt niet
  }
  // 3. Randen laten aansluiten op de foto.
  const gray = new Float32Array(n);
  for (let p = 0; p < n; p++) gray[p] = (0.299 * rgb[p * 3] + 0.587 * rgb[p * 3 + 1] + 0.114 * rgb[p * 3 + 2]) / 255;
  const r = Math.max(2, Math.round(Math.max(w, h) / 220));
  const q = guided(gray, m, w, h, r, 2e-3);
  // 4. Alleen de grote stukken, kleine gaatjes dicht (bijv. in een wit etiket), duidelijke randen.
  const parts = mainParts(q, w, h);
  if (!parts.box) return null;
  const solid = fillHoles(parts.bin, w, h, parts.area * 0.015);
  const keepNear = boxBlur(solid, w, h, 2);
  const alpha = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    if (solid[p] && !parts.bin[p]) { alpha[p] = 1; continue; } // opgevuld gaatje
    const t = Math.min(1, Math.max(0, (q[p] - 0.3) / 0.4));
    alpha[p] = keepNear[p] > 0 ? t * t * (3 - 2 * t) : 0;
  }
  return { alpha, solid: fillHoles(parts.bin, w, h, Infinity), area: parts.area };
}

// Draai (hoek t) en snijd bij tot het kader van de niet-doorzichtige pixels (+ marge). Geeft een canvas.
function rotateCrop(src, t, margin, maxSide) {
  const c = Math.abs(Math.cos(t)); const s = Math.abs(Math.sin(t));
  const W = Math.ceil(src.width * c + src.height * s); const H = Math.ceil(src.width * s + src.height * c);
  const rot = canvas(W, H);
  const rctx = rot.getContext('2d', { willReadFrequently: true });
  rctx.imageSmoothingQuality = 'high';
  rctx.translate(W / 2, H / 2); rctx.rotate(-t); rctx.drawImage(src, -src.width / 2, -src.height / 2);
  const d = rctx.getImageData(0, 0, W, H).data;
  let x0 = W; let y0 = H; let x1 = -1; let y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < x0) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
  const m = Math.round(Math.max(x1 - x0, y1 - y0) * margin);
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
  const k = Math.min(1, maxSide / Math.max(x1 - x0 + 1, y1 - y0 + 1));
  const out = canvas(Math.round((x1 - x0 + 1) * k), Math.round((y1 - y0 + 1) * k));
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  o.drawImage(rot, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, out.width, out.height);
  return out;
}

// Product (doorzichtige achtergrond) groot op wit, vierkant, zonder over het logo heen te vallen.
function compose(cut, logo) {
  const out = canvas(OUT, OUT);
  const o = out.getContext('2d');
  o.fillStyle = '#fff';
  o.fillRect(0, 0, OUT, OUT);
  const lw = Math.round(OUT * 0.2); const lh = Math.round(lw * (298.5 / 611.1)); // verhouding van het logo (viewBox)
  const lm = Math.round(OUT * 0.035);
  const lx = OUT - lw - lm; const ly = OUT - lh - lm;
  const cd = cut.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cut.width, cut.height).data;
  const hitsLogo = (f, ox, oy) => { // valt er product in het logovak (met wat ruimte)?
    const pad = 12;
    for (let y = Math.max(0, Math.floor((ly - pad - oy) / f)); y < Math.min(cut.height, Math.ceil((OUT - oy) / f)); y++) {
      for (let x = Math.max(0, Math.floor((lx - pad - ox) / f)); x < Math.min(cut.width, Math.ceil((OUT - ox) / f)); x++) {
        if (cd[(y * cut.width + x) * 4 + 3] > 40) return true;
      }
    }
    return false;
  };
  let fill = 0.9; let f; let ox; let oy;
  for (;;) {
    f = Math.min((OUT * fill) / cut.width, (OUT * (fill - 0.02)) / cut.height);
    ox = (OUT - cut.width * f) / 2; oy = (OUT - cut.height * f) / 2 - OUT * 0.015;
    if (fill <= 0.72 || !logo || !hitsLogo(f, ox, oy)) break;
    fill -= 0.03;
  }
  o.imageSmoothingQuality = 'high';
  o.drawImage(cut, ox, oy, cut.width * f, cut.height * f);
  if (logo) { // logo rechtsonder, in donkergrijs (het logobestand is wit)
    const l = canvas(lw, lh);
    const lctx = l.getContext('2d');
    lctx.drawImage(logo, 0, 0, lw, lh);
    lctx.globalCompositeOperation = 'source-in';
    lctx.fillStyle = LOGO_COLOR;
    lctx.fillRect(0, 0, lw, lh);
    o.globalAlpha = 0.9;
    o.drawImage(l, lx, ly);
    o.globalAlpha = 1;
  }
  return out;
}

// canvas (foto) → { photo: canvas OUT×OUT (product op wit, logo rechtsonder), text: canvas om de tekst van te lezen }.
export async function processShot(src) {
  const scale = Math.min(1, WORK / Math.max(src.width, src.height));
  const w = Math.round(src.width * scale); const h = Math.round(src.height * scale);
  const work = canvas(w, h);
  const wctx = work.getContext('2d', { willReadFrequently: true });
  wctx.drawImage(src, 0, 0, w, h);
  const data = wctx.getImageData(0, 0, w, h);
  const n = w * h;
  const rgb = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) { rgb[p * 3] = data.data[p * 4]; rgb[p * 3 + 1] = data.data[p * 4 + 1]; rgb[p * 3 + 2] = data.data[p * 4 + 2]; }

  let found = await productMask(work, rgb, w, h).catch(() => null);
  // Klopt het masker? Te klein of bijna alles → hele foto gebruiken.
  if (found && (found.area < n * 0.02 || found.area > n * 0.97)) found = null;
  const alpha = found ? found.alpha : new Float32Array(n).fill(1);
  const angle = found ? straightenAngle(found.solid, w, h, found.area) : 0;

  removeGlare(rgb, alpha, w, h);
  evenLight(rgb, alpha, w, h);
  for (let p = 0; p < n; p++) {
    data.data[p * 4] = rgb[p * 3]; data.data[p * 4 + 1] = rgb[p * 3 + 1]; data.data[p * 4 + 2] = rgb[p * 3 + 2];
    data.data[p * 4 + 3] = Math.round(alpha[p] * 255);
  }
  wctx.putImageData(data, 0, 0);
  const logo = await loadLogo().catch(() => null);
  const photo = compose(rotateCrop(work, angle, 0, 4000), logo);

  // Voor het lezen: alleen het product (met gaten dicht), op volle resolutie, recht, op wit.
  let text = src;
  if (found) {
    const mc = canvas(w, h);
    const mctx = mc.getContext('2d');
    const md = mctx.createImageData(w, h);
    for (let p = 0; p < n; p++) md.data[p * 4 + 3] = found.solid[p] ? 255 : 0;
    mctx.putImageData(md, 0, 0);
    const full = canvas(src.width, src.height);
    const fctx = full.getContext('2d');
    fctx.drawImage(mc, 0, 0, src.width, src.height);
    fctx.globalCompositeOperation = 'source-in';
    fctx.drawImage(src, 0, 0);
    const cut = rotateCrop(full, angle, 0.03, 2200);
    text = canvas(cut.width, cut.height);
    const tctx = text.getContext('2d');
    tctx.fillStyle = '#fff';
    tctx.fillRect(0, 0, text.width, text.height);
    tctx.drawImage(cut, 0, 0);
  }
  return { photo, text };
}

