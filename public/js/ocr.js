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

// canvas → { name, size, text, lines, sizes }. progress(tekst) krijgt korte statusmeldingen.
// lines: de duidelijkste regels tekst (grootste eerst), om met één tik als naam te kiezen; sizes: alle gevonden maten.
// Staat de tekst op zijn kant (bijv. langs een steel of koker), dan proberen we het ook een kwartslag gedraaid.
export async function readLabel(canvas, progress) {
  onProgress = (m) => progress?.(`${STATUS[m.status] || 'Bezig'}… ${Math.round((m.progress || 0) * 100)}%`);
  try {
    const worker = await getWorker();
    const img = prepare(canvas);
    // Twee keer lezen: met één drempel voor de hele foto, en met een drempel per stukje (beter bij gekleurde etiketten).
    // Wat beide keren gevonden is, voegen we samen.
    const read = async (pic, method) => {
      await worker.setParameters({ thresholding_method: method });
      const { data } = await worker.recognize(pic, {}, { text: true, blocks: true });
      return collect(data);
    };
    let best = merge([await read(img, '0'), await read(img, '2')]);
    // Weinig gevonden? Misschien staat de tekst op zijn kant (langs een steel of koker): een kwartslag gedraaid proberen.
    for (const turn of [90, 270]) {
      if (best.score >= 14) break;
      const r = await read(rotate(img, turn), '0');
      if (r.score > best.score * 1.3) best = r;
    }
    return summarize(best);
  } finally {
    onProgress = null;
  }
}

// Grijs, scherper contrast, en tot een formaat dat Tesseract goed leest (niet te klein, niet onnodig groot).
function prepare(src) {
  const long = Math.max(src.width, src.height);
  const scale = Math.min(2, 1800 / long);
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * scale);
  c.height = Math.round(src.height * scale);
  const ctx = c.getContext('2d');
  ctx.filter = 'grayscale(1) contrast(1.3)';
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function rotate(src, deg) {
  const c = document.createElement('canvas');
  c.width = src.height; c.height = src.width;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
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
export function findSize(text) { return findSizes(text)[0] || ''; }
export function findSizes(text) {
  const found = [];
  for (const re of SIZE_PATTERNS) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))) {
      const v = clean(m[1] || m[0]).replace(/(\d)([a-zA-Z"])/, '$1 $2').replace(/\s+$/, '').slice(0, 40);
      if (v && !found.some((f) => f.toLowerCase() === v.toLowerCase())) found.push(v);
    }
  }
  return found.slice(0, 5);
}

// Een woord dat echt gelezen is (geen ruis uit een structuur of plaatje): zeker genoeg, en vooral letters/cijfers.
const realWord = (w) => {
  const t = clean(w.text);
  const alnum = (t.match(/[\p{L}\d]/gu) || []).length;
  if (w.confidence < 50 || alnum < 2 || alnum / t.length < 0.6) return false;
  if (/^\p{L}+$/u.test(t) && !/[aeiouyáéíóúäëïöüAEIOUY]/.test(t) && t.length > 4 && t !== t.toUpperCase()) return false; // geen klinkers: ruis
  return true;
};

// Naam = de grootste duidelijke regel tekst op het etiket (meestal de productnaam), eventueel met de regel eronder
// als die bijna even groot is (namen over twee regels).
export function extract(data) { return summarize(collect(data)); }

// Alle regels die echt gelezen zijn (zie realWord), met hoogte, zekerheid en een rangorde.
function collect(data) {
  const lines = [];
  let score = 0;
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        const words = (line.words || []).filter(realWord);
        if (!words.length) continue;
        const text = clean(words.map((w) => w.text).join(' '));
        // Ruis ziet eruit als losse letterparen ('pr Jr', 'ue rg'): minstens één echt woord van 4+ tekens (of 3 hoofdletters).
        if (!words.some((w) => { const t = clean(w.text); return (t.match(/[\p{L}\d]/gu) || []).length >= 4 || /^[\p{Lu}\d]{3}$/u.test(t); })) continue;
        const y0 = Math.min(...words.map((w) => w.bbox.y0)); const y1 = Math.max(...words.map((w) => w.bbox.y1));
        const conf = words.reduce((s, w) => s + w.confidence, 0) / words.length;
        const wh = words.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b)[words.length >> 1]; // lettergrootte (mediaan)
        score += words.reduce((s, w) => s + (clean(w.text).match(/\p{L}/gu) || []).length * (w.confidence / 100), 0);
        lines.push({ text, h: y1 - y0, conf, y0, y1, rank: wh * (conf / 100) ** 2 * Math.min(1, letters(text) / 5) });
      }
    }
  }
  return { lines, raw: clean(data.text), score };
}

// Twee lezingen van dezelfde foto samenvoegen: dubbele regels (of een regel die in een andere zit) maar één keer, de beste houden.
function merge(reads) {
  const key = (t) => t.toLowerCase().replace(/[^\p{L}\d]/gu, '');
  const lines = [];
  for (const l of reads.flatMap((r) => r.lines).sort((a, b) => b.rank - a.rank)) {
    const k = key(l.text);
    if (k && !lines.some((m) => { const mk = key(m.text); return mk.includes(k) || (k.includes(mk) && mk.length >= k.length * 0.7); })) lines.push(l);
  }
  return { lines, raw: reads.map((r) => r.raw).join('\n'), score: Math.max(...reads.map((r) => r.score)) };
}

function summarize({ lines, raw }) {
  const text = lines.map((l) => l.text).join('\n');
  const sizes = findSizes(`${text}\n${raw}`.replace(/(\d\s?)m[!|I1](?![\p{L}\d])/gu, '$1ml')); // maten ook uit de ruwe tekst (bijv. '400 m!' → net niet zeker genoeg)
  const size = sizes[0] || '';
  const good = lines.filter((l) => letters(l.text) >= 3 && letters(l.text) / l.text.replace(/\s/g, '').length >= 0.5 &&
    !/(www\.|https?:|@|\.(?:nl|com|de|eu)\b)/i.test(l.text));
  let name = '';
  const sorted = [...good].sort((a, b) => b.rank - a.rank); // groot, zeker gelezen en niet te kort
  if (sorted.length) {
    const top = sorted[0];
    const next = good.find((l) => l !== top && l.y0 >= top.y1 - top.h * 0.2 && l.y0 - top.y1 < top.h * 0.9 && l.h >= top.h * 0.75);
    name = stripSize(next ? `${top.text} ${next.text}` : top.text, size);
  }
  const seen = new Set();
  const cands = sorted.map((l) => stripSize(l.text, size)).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, 8);
  return { name, size, text, lines: cands, sizes };
}

// De maat niet dubbel in de naam, zolang er dan nog een naam overblijft.
function stripSize(name, size) {
  if (size) {
    const without = clean(name.replace(new RegExp(size.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*'), 'i'), ' '));
    if (letters(without) >= 3) name = without;
  }
  return name.replace(/^[^\p{L}\d]+|[^\p{L}\d)"]+$/gu, '').slice(0, 120);
}
