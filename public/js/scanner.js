// Iron Tools → Scanner (alleen op een telefoon).
// De camera zit in de app zelf: richt op een streepjescode of QR-code en de app zoekt het product op in de LOKALE voorraad.
// - Bekend product: kies een aantal en tik "Toevoegen" of "Verwijderen" (nooit onder nul), of tel de voorraad ("Tellen").
//   Een product dat nog nooit is geteld, opent meteen op "Tellen".
// - Vrije sticker uit onze eigen map (Voorraad → Streepjescodes): maak een foto van het etiket; de app leest naam en maat
//   (op de telefoon zelf, js/ocr.js) en koppelt de sticker aan dat product. Daarmee is hij niet meer vrij.
//   Meteen daarna tel je de eerste voorraad (of later: dan opent de volgende scan op "Tellen").
// - Andere onbekende code: hetzelfde formulier, de foto is dan een hulpje.
// - "Nieuw product (foto)": foto van een product zonder sticker → naam en maat lezen → is het nieuw, dan krijgt het de
//   eerstvolgende vrije code en druk je meteen een A4 met 24 stickers af (irontools-stickers.html). Plakken, en bij de
//   volgende scan tel je de voorraad.
// Herkennen gebeurt met de ingebouwde BarcodeDetector van de browser (Android/Chrome); waar die ontbreekt
// (bijv. iPhone) laden we ZXing (js/vendor/zxing.min.js, eigen server). Er gaat geen beeld naar de server, alleen de code.
import { setupPage, isPhone } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';
import { readLabel, warmUp } from './ocr.js';
import { processShot, warmUpPhoto } from './productphoto.js';
import { eanSvg, isEan13 } from './ean13.js';

await setupPage();
const $ = (id) => document.getElementById(id);


/* ---------- camera en herkennen ---------- */
const video = $('sc-video');
let stream = null;
let detect = null; // (bron) → Promise<string|null>
let busy = false; // sheet open of verzoek bezig: niet scannen
let lastCode = '';
let lastAt = 0;
let timer = 0;

async function start() {
  if (!navigator.mediaDevices?.getUserMedia) return hint('Deze browser kan de camera niet gebruiken. Typ de code hieronder in.', true);
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (err) {
    return hint(err?.name === 'NotAllowedError'
      ? 'Geen toegang tot de camera. Sta de camera toe voor deze app (in de instellingen van je telefoon of browser) en open de Scanner opnieuw.'
      : 'De camera kan niet worden gestart. Typ de code hieronder in.', true);
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  setupTorch();
  detect = await makeDetector();
  if (!detect) return hint('Scannen lukt op deze telefoon niet. Typ de code hieronder in.', true);
  hint('Richt de camera op een streepjescode');
  loop();
}

function stop() {
  clearTimeout(timer);
  for (const t of stream?.getTracks() || []) t.stop();
  stream = null;
}
// Camera uit zodra de app naar de achtergrond gaat; weer aan als je terugkomt.
document.addEventListener('visibilitychange', () => {
  if (!isPhone() || $('sc-wrap').hidden) return;
  if (document.hidden) stop(); else if (!stream) start();
});
addEventListener('pagehide', stop);

function hint(text, bad = false) {
  $('sc-hint').textContent = text;
  $('sc-hint').classList.toggle('bad', bad);
  $('sc-cam').classList.toggle('off', bad);
}

async function makeDetector() {
  const formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code', 'data_matrix'];
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const use = formats.filter((f) => supported.includes(f));
      if (use.length) {
        const bd = new window.BarcodeDetector({ formats: use });
        return async (src) => (await bd.detect(src))[0]?.rawValue || null;
      }
    } catch { /* val terug op ZXing */ }
  }
  // ZXing van onze eigen server (geen externe scripts nodig).
  if (!window.ZXing) {
    await new Promise((ok, fail) => {
      const s = Object.assign(document.createElement('script'), { src: '/js/vendor/zxing.min.js', onload: ok, onerror: fail });
      document.head.append(s);
    }).catch(() => null);
  }
  const Z = window.ZXing;
  if (!Z) return null;
  const hints = new Map([[Z.DecodeHintType.TRY_HARDER, true]]);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (src) => {
    // Alleen het midden van het beeld (het kader), verkleind: sneller en minder verkeerde treffers.
    const w = src.videoWidth; const h = src.videoHeight;
    if (!w || !h) return null;
    const cw = Math.round(w * 0.8); const ch = Math.round(h * 0.5);
    const scale = Math.min(1, 900 / cw);
    canvas.width = Math.round(cw * scale); canvas.height = Math.round(ch * scale);
    ctx.drawImage(src, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height);
    try {
      const bitmap = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
      return reader.decodeWithState(bitmap).getText();
    } catch { return null; } finally { reader.reset(); }
  };
}

async function loop() {
  clearTimeout(timer);
  if (!stream) return;
  if (!busy && video.readyState >= 2) {
    const code = await detect(video).catch(() => null);
    // Dezelfde code vlak na het sluiten niet meteen opnieuw openen.
    if (code && !busy && !(code === lastCode && Date.now() - lastAt < 2500)) found(code.trim());
  }
  timer = setTimeout(loop, 180);
}

/* ---------- torch (lamp), als de telefoon dat ondersteunt ---------- */
function setupTorch() {
  const track = stream?.getVideoTracks()[0];
  const caps = track?.getCapabilities?.() || {};
  const btn = $('sc-torch');
  btn.hidden = !caps.torch;
  btn.onclick = async () => {
    const on = btn.getAttribute('aria-pressed') !== 'true';
    await track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {});
    btn.setAttribute('aria-pressed', String(on));
  };
}

/* ---------- gevonden: product tonen ---------- */
$('sc-manual').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = $('sc-code').value.trim();
  if (code) { $('sc-code').blur(); found(code); }
});

async function found(code) {
  busy = true;
  buzz(40);
  $('sc-cam').classList.add('hit');
  const { ok, data } = await api(`/api/stock?code=${encodeURIComponent(code)}`).catch(() => ({ ok: false, data: {} }));
  $('sc-cam').classList.remove('hit');
  if (!ok) { toast(data.error || 'Opzoeken lukt nu niet. Probeer het opnieuw.', true); busy = false; return; }
  if (data.item) return openKnown(code, data.item);
  // Een vrije sticker uit onze eigen map: meteen een foto van het etiket maken om hem te koppelen.
  if (data.label) return startPhoto(code, data.label);
  openNew(code, null);
}

const pad = (n) => String(n).padStart(4, '0');
const allBtns = () => $('sc-sheet').querySelectorAll('.sc-acts button, .sc-photo');
const lock = (on) => { for (const x of allBtns()) x.disabled = on; };

function stepper(val, min = 1) {
  return `<div class="sc-step" data-min="${min}"><button type="button" class="sc-pm" data-step="-1" aria-label="Eén minder">−</button>` +
    `<input id="sc-qty" type="number" inputmode="numeric" min="${min}" max="100000" value="${val}" aria-label="Aantal">` +
    '<button type="button" class="sc-pm" data-step="1" aria-label="Eén meer">+</button></div>';
}

function showSheet(html, handler) {
  const sheet = $('sc-sheet');
  sheet.innerHTML = html;
  sheet.hidden = false;
  $('sc-sheet-bg').hidden = false;
  requestAnimationFrame(() => sheet.classList.add('is-open'));
  sheet.onclick = handler;
}

/* Bekend product: aantal erbij/eraf, of tellen (staat open als het product nog nooit is geteld). */
function openKnown(code, item, tab = item.countedAt ? 'move' : 'count') {
  const counted = !!item.countedAt;
  showSheet(
    `<p class="sc-code">${esc(code)}</p><h2 id="sc-name">${esc(item.name)}</h2>` +
    (item.size ? `<p class="sc-size">Maat: <b>${esc(item.size)}</b></p>` : '') +
    `<p class="sc-stock">${counted ? `Op voorraad: <b id="sc-have">${item.qty}</b>` : '<span class="sc-new">Nog niet geteld</span>'}</p>` +
    '<div class="sc-tabs" role="tablist">' +
    `<button type="button" role="tab" data-tab="move" aria-selected="${tab === 'move'}">Erbij / eraf</button>` +
    `<button type="button" role="tab" data-tab="count" aria-selected="${tab === 'count'}">Tellen</button></div>` +
    (tab === 'move'
      ? `${stepper(1)}<p class="msg bad sc-err" id="sc-err" role="alert"></p>` +
        '<div class="sc-acts"><button type="button" class="btn sc-out" data-act="out">− Verwijderen</button>' +
        '<button type="button" class="btn primary sc-in" data-act="in">+ Toevoegen</button></div>'
      : `<label class="sc-label" for="sc-qty">Hoeveel liggen er nu? Tel ze en vul het aantal in.</label>${stepper(item.qty, 0)}` +
        '<p class="msg bad sc-err" id="sc-err" role="alert"></p>' +
        '<div class="sc-acts sc-acts-one"><button type="button" class="btn primary" data-act="count">Opslaan als geteld</button></div>') +
    `<div class="sc-links"><button type="button" class="link sc-close" data-act="close">${counted ? 'Verder scannen' : 'Later tellen (bij de volgende scan)'}</button>` +
    (isEan13(code) ? `<a class="link sc-printlink" href="/irontools-stickers.html?code=${encodeURIComponent(code)}">Stickers afdrukken</a>` : '') + '</div>',
    (e) => onKnown(e, code, item),
  );
}

async function onKnown(e, code, item) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) return openKnown(code, item, b.dataset.tab);
  if (b.dataset.step) return step(b);
  const act = b.dataset.act;
  if (act === 'close') return closeSheet(code);
  const qty = parseInt($('sc-qty').value, 10);
  const min = act === 'count' ? 0 : 1;
  if (!Number.isInteger(qty) || qty < min) { $('sc-err').textContent = `Vul een aantal van minstens ${min} in.`; return; }
  lock(true);
  let res;
  if (act === 'count') {
    res = await api('/api/stock', { action: 'count', id: item.id, qty }).catch(() => ({ ok: false, data: {} }));
    if (res.ok) {
      const { item: it, before, first } = res.data;
      toast(`Geteld: <b>${it.qty}</b> ${esc(it.name)}${first || before === it.qty ? '' : ` (was ${before})`}`);
    }
  } else {
    const delta = act === 'in' ? qty : -qty;
    res = await api('/api/stock', { action: 'move', id: item.id, delta }).catch(() => ({ ok: false, data: {} }));
    if (res.ok) toast(`${delta > 0 ? '+' : '−'}${qty} ${esc(res.data.item.name)} · nu <b>${res.data.item.qty}</b> op voorraad`);
  }
  if (!res.ok) { $('sc-err').textContent = res.data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'; lock(false); return; }
  buzz([30, 40, 30]);
  closeSheet(code);
}

function step(b) {
  const el = $('sc-qty');
  const min = Number(b.closest('.sc-step').dataset.min);
  el.value = String(Math.max(min, (parseInt(el.value, 10) || 0) + Number(b.dataset.step)));
}

/* Nieuwe code (vrije sticker of onbekende streepjescode): naam + maat, het liefst gelezen van een foto van het etiket.
   Tellen gebeurt de volgende keer dat de code wordt gescand. */
let readToken = 0;
let photoJob = null; // Promise<{ photo, text }|null>: de opgeschoonde productfoto (wit, 1:1, logo) en de uitsnede om te lezen
function openNew(code, label, shot = null, keep = {}) {
  const token = ++readToken;
  autoName = '';
  if (shot) photoJob = processShot(shot).catch(() => null);
  else if (!keep.name && !keep.size) photoJob = null;
  showSheet(
    (code ? `<p class="sc-code">${label ? `Sticker #${pad(label.serial)} · ` : ''}${esc(code)}</p>` : '') +
    `<h2 id="sc-name">${label ? 'Sticker koppelen' : 'Nieuw product'}</h2>` +
    (shot
      ? '<div class="sc-shot" id="sc-shot"></div><p class="sc-ocr" id="sc-ocr" role="status">Tekst lezen…</p>'
      : `<p class="sc-stock">${label ? 'Deze sticker hoort nog niet bij een product.' : code ? 'Deze code staat nog niet in de lokale voorraad.' : 'Nog geen foto.'} ` +
        'Maak een foto van het etiket, dan lees ik de naam en maat.</p>') +
    `<button type="button" class="btn sc-photo" data-act="photo">${CAMERA_ICON}${shot ? 'Nieuwe foto' : 'Foto van het etiket'}</button>` +
    '<label class="sc-label">Naam van het product<input id="sc-newname" type="text" maxlength="120" autocomplete="off" placeholder="Bijv. Klauwhamer"></label>' +
    '<div class="sc-chips" id="sc-namechips" hidden></div>' +
    '<label class="sc-label"><span>Maat <span class="sc-opt">(optioneel)</span></span><input id="sc-size" type="text" maxlength="40" autocomplete="off" placeholder="Bijv. 500 gr, M8 x 40, XL"></label>' +
    '<div class="sc-chips" id="sc-sizechips" hidden></div>' +
    (code ? '<p class="sc-note">Na het opslaan vul je meteen in hoeveel er op voorraad zijn (of later, bij de volgende scan).</p>'
      : '<p class="sc-note">Is het een nieuw product, dan krijgt het een eigen streepjescode en druk je meteen een A4 met stickers af.</p>') +
    '<p class="msg bad sc-err" id="sc-err" role="alert"></p>' +
    `<div class="sc-acts"><button type="button" class="btn" data-act="close">Annuleren</button>` +
    `<button type="button" class="btn primary" data-act="create">${label ? 'Koppelen' : code ? 'Opslaan' : 'Sticker maken'}</button></div>`,
    (e) => onNew(e, code, label),
  );
  if (keep.name) $('sc-newname').value = keep.name;
  if (keep.size) $('sc-size').value = keep.size;
  if (!shot) return;
  shot.className = 'sc-shot-img';
  $('sc-shot').append(shot, Object.assign(document.createElement('span'), { className: 'sc-shot-busy', textContent: 'Productfoto maken…' }));
  // Zodra de productfoto klaar is, die laten zien in plaats van de ruwe foto.
  photoJob.then((job) => {
    if (token !== readToken || !$('sc-shot')) return;
    if (job) { job.photo.className = 'sc-shot-img sc-shot-product'; $('sc-shot').replaceChildren(job.photo); } else $('sc-shot').querySelector('.sc-shot-busy')?.remove();
  });
  // Lezen van alleen het product (zonder rommel uit de achtergrond); lukt het uitknippen niet op tijd, dan de hele foto.
  $('sc-ocr').textContent = 'Product zoeken…';
  Promise.race([photoJob, new Promise((ok) => setTimeout(() => ok(null), 20000))])
    .then((job) => (token === readToken ? readLabel(job?.text || shot, (t) => { if (token === readToken) $('sc-ocr').textContent = t; }) : null))
    .then((r) => {
      if (!r || token !== readToken) return;
      // Alleen invullen wat je nog niet zelf hebt getypt.
      if (r.name && !$('sc-newname').value.trim()) { $('sc-newname').value = r.name; autoName = r.name; }
      if (r.size && !$('sc-size').value.trim()) $('sc-size').value = r.size;
      chips('sc-namechips', r.lines, 'name');
      chips('sc-sizechips', r.sizes, 'size');
      $('sc-ocr').textContent = r.name ? 'Gelezen van de foto. Klopt het niet? Tik hieronder op de goede tekst of typ het zelf.'
        : r.lines.length ? 'Tik hieronder op de naam, of typ hem zelf.' : 'Ik kon geen naam lezen. Vul hem zelf in of maak een nieuwe foto.';
      $('sc-ocr').classList.toggle('bad', !r.name && !r.lines.length);
    })
    .catch(() => {
      if (token !== readToken) return;
      $('sc-ocr').textContent = 'Lezen van de foto lukt nu niet. Vul de naam zelf in.';
      $('sc-ocr').classList.add('bad');
    });
}

// Gevonden tekst als knopjes: één tik zet hem in het veld (bij de naam: een tweede tik voegt toe, bijv. merk + soort).
let autoName = '';
function chips(id, list, field) {
  const box = $(id);
  if (!box) return;
  box.replaceChildren(...list.map((t) => Object.assign(document.createElement('button'), { type: 'button', className: 'sc-chip', textContent: t, title: 'Gebruiken' })));
  box.querySelectorAll('button').forEach((b) => { b.dataset.act = `chip-${field}`; });
  box.hidden = !list.length;
}

async function onNew(e, code, label) {
  const b = e.target.closest('button');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'chip-name' || act === 'chip-size') {
    const input = $(act === 'chip-name' ? 'sc-newname' : 'sc-size');
    const cur = input.value.trim();
    const add = act === 'chip-name' && cur && cur !== autoName && !cur.toLowerCase().includes(b.textContent.toLowerCase());
    input.value = add ? `${cur} ${b.textContent}`.slice(0, 120) : b.textContent;
    if (act === 'chip-name') autoName = ''; // na een eerste keuze voegt de volgende tik toe (bijv. merk + soort)
    return;
  }
  if (act === 'close') { readToken++; return closeSheet(code); }
  if (act === 'photo') return startPhoto(code, label, { name: $('sc-newname').value.trim(), size: $('sc-size').value.trim() });
  if (act !== 'create') return;
  const name = $('sc-newname').value.trim();
  const size = $('sc-size').value.trim();
  if (!name) { $('sc-err').textContent = 'Geef het product een naam.'; $('sc-newname').focus(); return; }
  lock(true);
  if (!code) return makeLabel(name, size, false);
  const res = await api('/api/stock', { action: 'create', code, name, size, photo: await photoData() }).catch(() => ({ ok: false, data: {} }));
  if (!res.ok) { $('sc-err').textContent = res.data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'; lock(false); return; }
  readToken++;
  toast(`${label ? `Sticker #${pad(label.serial)} gekoppeld aan` : 'Opgeslagen:'} ${esc(res.data.item.name)}`);
  buzz([30, 40, 30]);
  openKnown(code, res.data.item, 'count'); // meteen de eerste voorraad tellen (of later, bij de volgende scan)
}

/* Nieuw product vanaf een foto: bestaat het al (zelfde naam en maat)? Anders eerstvolgende vrije code + stickers afdrukken. */
async function makeLabel(name, size, force) {
  const res = await api('/api/stock', { action: 'label', name, size, force, photo: await photoData() }).catch(() => ({ ok: false, data: {} }));
  if (!res.ok) { $('sc-err').textContent = res.data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'; lock(false); return; }
  readToken++;
  const m = res.data.match;
  if (m) {
    // Al bekend: laat zien welk product het is, of maak toch een nieuw product.
    return showSheet(
      `<p class="sc-code">${res.data.serial ? `Sticker #${pad(res.data.serial)} · ` : ''}${esc(m.code)}</p><h2 id="sc-name">Dit product bestaat al</h2>` +
      `<p class="sc-stock"><b>${esc(m.name)}</b>${m.size ? ` · ${esc(m.size)}` : ''} staat al in de voorraad${m.countedAt ? ` (${m.qty} op voorraad)` : ''}.</p>` +
      '<p class="msg bad sc-err" id="sc-err" role="alert"></p>' +
      '<div class="sc-acts"><button type="button" class="btn" data-act="force">Nee, nieuw product</button>' +
      '<button type="button" class="btn primary" data-act="same">Ja, dat is hem</button></div>' +
      `<div class="sc-links">${isEan13(m.code) ? `<a class="link sc-printlink" href="/irontools-stickers.html?code=${encodeURIComponent(m.code)}">Stickers afdrukken</a>` : ''}` +
      '<button type="button" class="link sc-close" data-act="close">Annuleren</button></div>',
      async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.act === 'close') return closeSheet();
        if (b.dataset.act === 'same') return openKnown(m.code, m);
        if (b.dataset.act === 'force') { lock(true); return makeLabel(name, size, true); }
      },
    );
  }
  const { item, serial } = res.data;
  buzz([30, 40, 30]);
  showSheet(
    `<p class="sc-code">Sticker #${pad(serial)} · ${esc(item.code)}</p><h2 id="sc-name">${esc(item.name)}</h2>` +
    (item.size ? `<p class="sc-size">Maat: <b>${esc(item.size)}</b></p>` : '') +
    `<div class="sc-barcode">${eanSvg(item.code)}</div>` +
    '<p class="sc-note">Dit product heeft nu een eigen streepjescode. Druk de stickers af en plak er één op het product. ' +
    'De eerstvolgende keer dat je hem scant, tel je de voorraad.</p>' +
    '<div class="sc-acts"><button type="button" class="btn" data-act="close">Klaar</button>' +
    `<a class="btn primary sc-printbtn" href="/irontools-stickers.html?code=${encodeURIComponent(item.code)}">A4 afdrukken</a></div>`,
    (e) => { if (e.target.closest('[data-act=close]')) closeSheet(item.code); },
  );
}

// De opgeschoonde productfoto als JPEG (1000 × 1000, ± 60–150 kB) om bij het product te bewaren.
// Is hij nog niet klaar, dan wachten we er even op (hoogstens 15 s; anders zonder foto).
async function photoData() {
  if (!photoJob) return undefined;
  const job = await Promise.race([photoJob, new Promise((ok) => setTimeout(() => ok(null), 15000))]);
  return job ? job.photo.toDataURL('image/jpeg', 0.85) : undefined;
}

$('sc-newprod').addEventListener('click', () => { if (!busy) startPhoto(null, null); });

/* ---------- fotomodus: foto van het etiket maken met dezelfde camera ---------- */
const CAMERA_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>';
let photo = null; // { code, label, keep }

function startPhoto(code, label, keep = {}) {
  busy = true;
  hideSheet();
  photo = { code, label, keep };
  $('sc-wrap').classList.add('photo');
  hint(label ? `Sticker #${pad(label.serial)} · maak een foto van het etiket met de naam`
    : code ? 'Maak een foto van het etiket met de naam' : 'Nieuw product · zet het hele product in het kader, met de naam en maat leesbaar');
  if (!stream) { // geen camera: dan maar zelf invullen
    stopPhoto();
    return openNew(code, label, null, keep);
  }
  warmUp();
  warmUpPhoto();
}

function stopPhoto() {
  photo = null;
  $('sc-wrap').classList.remove('photo');
  if (stream) hint('Richt de camera op een streepjescode');
}

$('sc-shoot').addEventListener('click', () => {
  if (!photo || video.readyState < 2) return;
  const shot = grabFrame();
  const { code, label, keep } = photo;
  buzz(30);
  $('sc-cam').classList.add('flash');
  setTimeout(() => $('sc-cam').classList.remove('flash'), 180);
  stopPhoto();
  openNew(code, label, shot, keep);
});
$('sc-photo-cancel').addEventListener('click', () => {
  if (!photo) return;
  const { code, label, keep } = photo;
  stopPhoto();
  openNew(code, label, null, keep); // terug naar het formulier (zelf invullen kan ook)
});

// Het deel van het camerabeeld binnen het fotokader plus een ruime rand eromheen (valt het product er net buiten,
// dan is het toch heel), op volle resolutie. Het uitknippen zoekt het product daarna zelf op.
function grabFrame() {
  const vw = video.videoWidth; const vh = video.videoHeight;
  const box = video.getBoundingClientRect();
  const frame = $('sc-cam').querySelector('.sc-frame').getBoundingClientRect();
  const scale = Math.max(box.width / vw, box.height / vh); // object-fit: cover
  const ox = (box.width - vw * scale) / 2; const oy = (box.height - vh * scale) / 2;
  let sx = (frame.left - box.left - ox) / scale; let sy = (frame.top - box.top - oy) / scale;
  let sw = frame.width / scale; let sh = frame.height / scale;
  const mx = sw * 0.12; const my = sh * 0.12;
  sx -= mx; sy -= my; sw += 2 * mx; sh += 2 * my;
  if (sx < 0) { sw += sx; sx = 0; }
  if (sy < 0) { sh += sy; sy = 0; }
  sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(vw - sx, sw); sh = Math.min(vh - sy, sh);
  const c = document.createElement('canvas');
  c.width = Math.round(sw); c.height = Math.round(sh);
  c.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

function hideSheet() {
  const sheet = $('sc-sheet');
  sheet.classList.remove('is-open');
  sheet.hidden = true;
  $('sc-sheet-bg').hidden = true;
}

function closeSheet(code) {
  hideSheet();
  stopPhoto();
  lastCode = code || lastCode;
  lastAt = Date.now();
  $('sc-code').value = '';
  busy = false;
}
$('sc-sheet-bg').addEventListener('click', () => { readToken++; closeSheet(); });

let toastTimer = 0;
function toast(html, bad = false) {
  const t = $('sc-toast');
  t.innerHTML = html;
  t.classList.toggle('bad', bad);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ---------- starten: telefoon → camera; computer → uitleg ---------- */
if (!isPhone()) {
  $('sc-desktop').hidden = false;
} else {
  document.body.classList.add('sc-fit'); // volledig scherm: geen bovenbalk, niet scrollen, niet inzoomen
  $('sc-wrap').hidden = false;
  // Terug: naar de vorige pagina in de app, anders naar de startpagina van Iron Tools.
  $('sc-back').addEventListener('click', () => {
    stop();
    if (history.length > 1 && document.referrer.startsWith(location.origin)) history.back(); else location.assign('/irontools.html');
  });
  // Niet scrollen of 'meetrekken' (alleen in de onderste kaart mag dat, als die langer is dan het scherm).
  document.addEventListener('touchmove', (e) => { if (!e.target.closest('.sc-sheet')) e.preventDefault(); }, { passive: false });
  // Niet inzoomen met twee vingers (iPhone negeert user-scalable=no).
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  start();
}

// Trillen bij een scan (alleen als de telefoon het toestaat: na de eerste tik in de app).
function buzz(pattern) { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(pattern); }
