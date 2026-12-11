// Streepjescodes lezen met ZXing (js/vendor/zxing.min.js, Apache-2.0) in een aparte 'worker', zodat het beeld en de knoppen
// soepel blijven terwijl er gezocht wordt. Gebruikt als de browser zelf geen BarcodeDetector heeft (bijv. op de iPhone).
// Bericht in:  { id, width, height, data (RGBA), rotate (0 of 90) }
// Bericht uit: { id, text, format } of { id, text: null }
/* global ZXing */
importScripts('/js/vendor/zxing.min.js');
const Z = ZXing;
const F = Z.BarcodeFormat;
const reader = new Z.MultiFormatReader();
reader.setHints(new Map([
  [Z.DecodeHintType.TRY_HARDER, true],
  [Z.DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.ITF, F.QR_CODE, F.DATA_MATRIX]],
]));

// RGBA → grijs (luminantie), eventueel een kwartslag gedraaid (streepjescode die rechtop staat).
function luma(data, w, h, rotate) {
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      if (rotate) out[x * h + (h - 1 - y)] = v; else out[y * w + x] = v;
    }
  }
  return rotate ? { lum: out, w: h, h: w } : { lum: out, w, h };
}

function decode(lum, w, h, Binarizer) {
  try {
    const src = new Z.RGBLuminanceSource(lum, w, h);
    const r = reader.decodeWithState(new Z.BinaryBitmap(new Binarizer(src)));
    return { text: r.getText(), format: String(F[r.getBarcodeFormat()] || '').toLowerCase() };
  } catch { return null; } finally { reader.reset(); }
}

// Wazig beeld (niet scherpgesteld, bewogen) scherper maken: verschil met de omgeving versterken (unsharp mask).
function sharpen(lum, w, h, r = 2, k = 1.6) {
  const tmp = new Float32Array(w * h); const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) { // horizontaal gemiddelde
    let s = 0; const row = y * w;
    for (let x = -r; x <= r; x++) s += lum[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = s / (2 * r + 1);
      s += lum[row + Math.min(w - 1, x + r + 1)] - lum[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) { // verticaal gemiddelde, en dan versterken
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      const p = y * w + x;
      out[p] = lum[p] + k * (lum[p] - s / (2 * r + 1));
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

self.onmessage = ({ data: msg }) => {
  const { lum, w, h } = luma(msg.data, msg.width, msg.height, msg.rotate);
  // Eerst met een drempel per stukje (goed bij wisselend licht), dan met één drempel (goed bij een wat wazige streepjescode),
  // en als laatste op een scherper gemaakte versie (wazig of bewogen).
  let r = decode(lum, w, h, Z.HybridBinarizer) || decode(lum, w, h, Z.GlobalHistogramBinarizer);
  if (!r && msg.sharpen) { const sh = sharpen(lum, w, h); r = decode(sh, w, h, Z.HybridBinarizer) || decode(sh, w, h, Z.GlobalHistogramBinarizer); }
  self.postMessage({ id: msg.id, text: r?.text || null, format: r?.format || null });
};
