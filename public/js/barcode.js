// Streepjescodes herkennen in het camerabeeld, en controleren voordat we er iets mee doen.
//  - Met de BarcodeDetector van de browser (Android/Chrome), anders met ZXing in een worker (iPhone, computer).
//  - EAN/UPC: het controlecijfer moet kloppen. UPC-A (12 cijfers) maken we EAN-13 (met een 0 ervoor), zodat
//    dezelfde streepjescode altijd dezelfde code geeft, welke telefoon hem ook leest.
//  - Codes zonder controlecijfer (Code 39, ITF …): pas als hij twee keer achter elkaar hetzelfde gelezen is.

const SHORT = new Set(['ean_8', 'upc_e', 'itf', 'code_39']);
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code', 'data_matrix'];

const gtinOk = (d) => { // controlecijfer van EAN-8/12/13 (GTIN)
  let sum = 0;
  for (let i = d.length - 2, k = 3; i >= 0; i--, k = 4 - k) sum += Number(d[i]) * k;
  return (10 - (sum % 10)) % 10 === Number(d[d.length - 1]);
};

// Ruwe uitkomst → { code, sure } of null (ongeldig). sure: meteen gebruiken; anders eerst nog eens bevestigen.
export function normalize(raw, format = '') {
  const text = String(raw || '').replace(/[\u0000-\u001f]/g, '').trim();
  if (!text) return null;
  const f = format.toLowerCase();
  if (/^\d+$/.test(text) && (/^(ean|upc)/.test(f) || [8, 12, 13].includes(text.length))) {
    if (f === 'upc_e' && text.length === 8) return { code: text, sure: false }; // korte UPC-E: niet altijd met controlecijfer
    if (![8, 12, 13].includes(text.length)) return /^(ean|upc)/.test(f) ? null : { code: text, sure: false };
    if (!gtinOk(text)) return /^(ean|upc)/.test(f) ? null : { code: text, sure: false };
    // EAN-8 is soms een stukje van een EAN-13 dat toevallig klopt: die pas na een tweede keer lezen.
    return { code: text.length === 12 ? `0${text}` : text, sure: text.length !== 8 };
  }
  if (/^(ean|upc)/.test(f)) return null; // een EAN die geen cijfers is: misgelezen
  return { code: text, sure: f === 'qr_code' || f === 'data_matrix' || f === 'code_128' }; // deze hebben een eigen controle
}

// Twee keer hetzelfde gelezen (binnen 1,5 s) voor codes zonder controlecijfer.
export function confirmer() {
  let last = ''; let at = 0;
  return (hit) => {
    if (!hit) return null;
    if (hit.sure) return hit.code;
    const now = Date.now();
    const ok = hit.code === last && now - at < 1500;
    last = hit.code; at = now;
    return ok ? hit.code : null;
  };
}

// (video) → Promise<{ code, sure } | null>. Geeft null als de telefoon geen enkele manier heeft om te scannen.
export async function makeDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const use = FORMATS.filter((f) => supported.includes(f));
      if (use.length) {
        const bd = new window.BarcodeDetector({ formats: use });
        return async (video) => {
          // Meerdere codes in beeld: de grootste (dichtstbij, meestal degene die je bedoelt) die geldig is.
          const found = (await bd.detect(video)).sort((a, b) => area(b) - area(a));
          for (const r of found) { const hit = normalize(r.rawValue, r.format); if (hit) return hit; }
          return null;
        };
      }
    } catch { /* val terug op ZXing */ }
  }
  return zxingDetector();
}
const area = (r) => (r.boundingBox?.width || 0) * (r.boundingBox?.height || 0);

function zxingDetector() {
  let worker;
  try { worker = new Worker('/js/barcode-worker.js'); } catch { return null; }
  let id = 0; let pending = null;
  worker.onmessage = ({ data }) => { if (pending?.id === data.id) { pending.ok(data); pending = null; } };
  worker.onerror = () => { pending?.ok({}); pending = null; };
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // Per beurt een andere uitsnede: vaakst het kader, maar ook een kwartslag gedraaid (streepjescode die rechtop staat),
  // schuin gedraaid (telefoon scheef gehouden) en het hele beeld. Om de beurt ook scherper gemaakt (wazig beeld).
  const plans = [
    { crop: 'frame' }, { crop: 'tall', rotate: 90 }, { crop: 'frame', sharpen: true }, { crop: 'square', tilt: 20, sharpen: true },
    { crop: 'frame' }, { crop: 'square', tilt: -20, sharpen: true }, { crop: 'full', sharpen: true }, { crop: 'square', tilt: 40, sharpen: true },
    { crop: 'frame', sharpen: true }, { crop: 'square', tilt: -40, sharpen: true },
  ];
  let turn = 0;
  return async (video) => {
    const vw = video.videoWidth; const vh = video.videoHeight;
    if (!vw || !vh || pending) return null;
    const plan = plans[turn++ % plans.length];
    let sw = vw; let sh = vh;
    if (plan.crop === 'frame') { sw = vw * 0.8; sh = vh * 0.5; } // breed kader in het midden
    if (plan.crop === 'tall') { sw = vw * 0.5; sh = vh * 0.8; } // hoog kader
    if (plan.crop === 'square') { sw = sh = Math.min(vw, vh) * 0.85; }
    const sx = (vw - sw) / 2; const sy = (vh - sh) / 2;
    const scale = Math.min(1, 1100 / Math.max(sw, sh));
    canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
    ctx.save();
    if (plan.tilt) { // rechtzetten: streepjes weer verticaal, zodat ZXing er recht doorheen kan lezen
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate((plan.tilt * Math.PI) / 180); ctx.translate(-canvas.width / 2, -canvas.height / 2);
    }
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const res = await new Promise((ok) => {
      const myId = ++id;
      pending = { id: myId, ok };
      worker.postMessage({ id: myId, width: img.width, height: img.height, data: img.data, rotate: plan.rotate || 0, sharpen: !!plan.sharpen }, [img.data.buffer]);
      setTimeout(() => { if (pending?.id === myId) { pending.ok({}); pending = null; } }, 2500); // hangt hij, dan volgende beurt
    });
    // Op een gedraaide uitsnede of het hele beeld alleen volledige codes: korte codes zijn daar vaak een stukje van een lange.
    if (!res.text || ((plan.tilt || plan.crop === 'full') && SHORT.has(res.format))) return null;
    return normalize(res.text, res.format);
  };
}
