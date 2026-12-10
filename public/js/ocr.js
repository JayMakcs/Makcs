// Tekst lezen van een foto van een etiket: helemaal op de telefoon zelf, gratis (Tesseract, js/vendor/tesseract, Apache-2.0).
// De foto gaat nergens heen; alleen de naam en maat die je opslaat gaan naar de server.
// De eerste keer laadt de telefoon de leesbestanden (~9 MB, Nederlands + Engels); daarna komen ze uit de cache.
const BASE = '/js/vendor/tesseract';
let workerPromise = null;
let onProgress = null;

function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => fail(new Error('laden mislukt')) });
    document.head.append(s);
  });
}

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      if (!window.Tesseract) await loadScript(`${BASE}/tesseract.min.js`);
      return window.Tesseract.createWorker(['nld', 'eng'], 1, {
        workerPath: `${BASE}/worker.min.js`,
        corePath: `${BASE}/core`,
        langPath: `${BASE}/lang`,
        workerBlobURL: false, // onze CSP staat geen blob:-workers toe
        logger: (m) => onProgress?.(m),
      });
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

// Alvast laden (bijv. zodra de fotomodus opent), zodat het lezen daarna sneller gaat.
export function warmUp() { getWorker().catch(() => {}); }

const STATUS = {
  'loading tesseract core': 'Lezer laden',
  'initializing tesseract': 'Lezer starten',
  'loading language traineddata': 'Taal laden',
  'initializing api': 'Lezer starten',
  'recognizing text': 'Tekst lezen',
};

// canvas → { name, size, text }. progress(tekst) krijgt korte statusmeldingen.
export async function readLabel(canvas, progress) {
  onProgress = (m) => progress?.(`${STATUS[m.status] || 'Bezig'}… ${Math.round((m.progress || 0) * 100)}%`);
  try {
    const worker = await getWorker();
    const { data } = await worker.recognize(prepare(canvas), {}, { text: true, blocks: true });
    return extract(data);
  } finally {
    onProgress = null;
  }
}

// Grijs en (als de foto klein is) groter maken: Tesseract leest dat beter.
function prepare(src) {
  const scale = Math.min(2, Math.max(1, 1400 / src.width));
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * scale);
  c.height = Math.round(src.height * scale);
  const ctx = c.getContext('2d');
  ctx.filter = 'grayscale(1) contrast(1.25)';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

const clean = (t) => String(t || '').replace(/[|_~^`{}<>[\]\\]/g, ' ').replace(/\s+/g, ' ').trim();
const letters = (t) => (t.match(/\p{L}/gu) || []).length;

// Maat herkennen: eerst met een woord als "maat"/"size", dan afmetingen (3,5 x 30 mm), Ø, draad (M8) en getal + eenheid.
const UNIT = '(?:mm|cm|m|kg|gr|gram|g|ml|cl|ltr|liter|l|w|v|volt|watt|ah|nm|bar|inch|")';
const NUM = '\\d+(?:[.,]\\d+)?';
const SIZE_PATTERNS = [
  new RegExp(`\\b(?:maat|size|afmeting(?:en)?|lengte|length|inhoud|gewicht)\\s*[:.]?\\s*([A-Z0-9][\\w.,/"-]{0,10}(?:\\s*[x×]\\s*[\\d.,]+){0,2}(?:\\s?${UNIT}(?![\\p{L}]))?)`, 'iu'),
  new RegExp(`${NUM}\\s*[x×]\\s*${NUM}(?:\\s*[x×]\\s*${NUM})?\\s*(?:mm|cm|m)\\b`, 'i'),
  new RegExp(`[Ø⌀]\\s*${NUM}\\s*(?:mm|cm)?`, 'i'),
  /\bM\d{1,2}(?:\s*[x×]\s*\d+(?:[.,]\d+)?)?\b/,
  new RegExp(`\\b${NUM}\\s?${UNIT}(?![\\p{L}])`, 'iu'),
];
export function findSize(text) {
  for (const re of SIZE_PATTERNS) {
    const m = text.match(re);
    if (m) return clean(m[1] || m[0]).replace(/(\d)([a-zA-Z"])/, '$1 $2').replace(/\s+$/, '').slice(0, 40);
  }
  return '';
}

// Naam = de grootste duidelijke regel tekst op het etiket (meestal de productnaam), eventueel met de regel eronder
// als die bijna even groot is (namen over twee regels).
export function extract(data) {
  const lines = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        const text = clean(line.text);
        const h = line.bbox.y1 - line.bbox.y0;
        if (text) lines.push({ text, h, conf: line.confidence, y0: line.bbox.y0, y1: line.bbox.y1 });
      }
    }
  }
  const text = lines.map((l) => l.text).join('\n') || clean(data.text);
  const size = findSize(text);
  const good = lines.filter((l) => l.conf >= 55 && letters(l.text) >= 3 && letters(l.text) / l.text.replace(/\s/g, '').length >= 0.5 &&
    !/(www\.|https?:|@|\.(?:nl|com|de|eu)\b)/i.test(l.text));
  let name = '';
  if (good.length) {
    const sorted = [...good].sort((a, b) => b.h - a.h);
    const top = sorted[0];
    const next = good.find((l) => l !== top && l.y0 >= top.y1 - top.h * 0.2 && l.y0 - top.y1 < top.h * 0.9 && l.h >= top.h * 0.75);
    name = next ? `${top.text} ${next.text}` : top.text;
    // De maat niet dubbel in de naam, zolang er dan nog een naam overblijft.
    if (size) {
      const without = clean(name.replace(new RegExp(size.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*'), 'i'), ' '));
      if (letters(without) >= 3) name = without;
    }
    name = name.replace(/^[^\p{L}\d]+|[^\p{L}\d)"]+$/gu, '').slice(0, 120);
  }
  return { name, size, text };
}
