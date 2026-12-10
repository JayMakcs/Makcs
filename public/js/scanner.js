// Iron Tools → Scanner (alleen op een telefoon).
// De camera zit in de app zelf: richt op een streepjescode of QR-code en de app zoekt het product op in de LOKALE voorraad.
// - Bekend product: kies een aantal en tik "Toevoegen" of "Verwijderen" (nooit onder nul).
// - Onbekende code: geef het product een naam en zet het meteen met een aantal in de voorraad.
// Herkennen gebeurt met de ingebouwde BarcodeDetector van de browser (Android/Chrome); waar die ontbreekt
// (bijv. iPhone) laden we ZXing (js/vendor/zxing.min.js, eigen server). Er gaat geen beeld naar de server, alleen de code.
import { setupPage, isPhone } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';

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
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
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
  openSheet(code, data.item);
}

function stepper(val) {
  return '<div class="sc-step"><button type="button" class="sc-pm" data-step="-1" aria-label="Eén minder">−</button>' +
    `<input id="sc-qty" type="number" inputmode="numeric" min="1" max="100000" value="${val}" aria-label="Aantal">` +
    '<button type="button" class="sc-pm" data-step="1" aria-label="Eén meer">+</button></div>';
}

function openSheet(code, item) {
  const sheet = $('sc-sheet');
  sheet.innerHTML = item
    ? `<p class="sc-code">${esc(code)}</p><h2 id="sc-name">${esc(item.name)}</h2>` +
      `<p class="sc-stock">Op voorraad: <b id="sc-have">${item.qty}</b></p>${stepper(1)}` +
      '<p class="msg bad sc-err" id="sc-err" role="alert"></p>' +
      '<div class="sc-acts"><button type="button" class="btn sc-out" data-act="out">− Verwijderen</button>' +
      '<button type="button" class="btn primary sc-in" data-act="in">+ Toevoegen</button></div>' +
      '<button type="button" class="link sc-close" data-act="close">Verder scannen</button>'
    : `<p class="sc-code">${esc(code)}</p><h2 id="sc-name">Nieuw product</h2>` +
      '<p class="sc-stock">Deze code staat nog niet in de lokale voorraad.</p>' +
      '<label class="sc-label">Naam van het product<input id="sc-newname" type="text" maxlength="120" autocomplete="off" placeholder="Bijv. Klauwhamer 500 gr"></label>' +
      `<label class="sc-label">Aantal</label>${stepper(1)}` +
      '<p class="msg bad sc-err" id="sc-err" role="alert"></p>' +
      '<div class="sc-acts"><button type="button" class="btn" data-act="close">Annuleren</button>' +
      '<button type="button" class="btn primary" data-act="create">Toevoegen aan voorraad</button></div>';
  sheet.hidden = false;
  $('sc-sheet-bg').hidden = false;
  requestAnimationFrame(() => sheet.classList.add('open'));
  sheet.onclick = (e) => onSheet(e, code, item);
  if (!item) setTimeout(() => $('sc-newname')?.focus(), 250);
}

function closeSheet(code) {
  const sheet = $('sc-sheet');
  sheet.classList.remove('open');
  sheet.hidden = true;
  $('sc-sheet-bg').hidden = true;
  lastCode = code || lastCode;
  lastAt = Date.now();
  $('sc-code').value = '';
  busy = false;
}
$('sc-sheet-bg').addEventListener('click', () => closeSheet());

async function onSheet(e, code, item) {
  const b = e.target.closest('button');
  if (!b) return;
  const qtyEl = $('sc-qty');
  if (b.dataset.step) {
    qtyEl.value = String(Math.max(1, (parseInt(qtyEl.value, 10) || 1) + Number(b.dataset.step)));
    return;
  }
  const act = b.dataset.act;
  if (act === 'close') return closeSheet(code);
  const qty = parseInt(qtyEl.value, 10);
  if (!Number.isInteger(qty) || qty < 1) { $('sc-err').textContent = 'Vul een aantal van minstens 1 in.'; return; }
  for (const x of $('sc-sheet').querySelectorAll('.sc-acts button')) x.disabled = true;
  let res;
  if (act === 'create') {
    const name = $('sc-newname').value.trim();
    if (!name) { $('sc-err').textContent = 'Geef het product een naam.'; for (const x of $('sc-sheet').querySelectorAll('.sc-acts button')) x.disabled = false; return; }
    res = await api('/api/stock', { action: 'create', code, name, qty }).catch(() => ({ ok: false, data: {} }));
    if (res.ok) toast(`${esc(res.data.item.name)} toegevoegd · nu <b>${res.data.item.qty}</b> op voorraad`);
  } else {
    const delta = act === 'in' ? qty : -qty;
    res = await api('/api/stock', { action: 'move', id: item.id, delta }).catch(() => ({ ok: false, data: {} }));
    if (res.ok) toast(`${delta > 0 ? '+' : '−'}${qty} ${esc(res.data.item.name)} · nu <b>${res.data.item.qty}</b> op voorraad`);
  }
  if (!res.ok) {
    $('sc-err').textContent = res.data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.';
    for (const x of $('sc-sheet').querySelectorAll('.sc-acts button')) x.disabled = false;
    return;
  }
  buzz([30, 40, 30]);
  closeSheet(code);
}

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
