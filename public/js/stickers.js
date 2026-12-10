// Iron Tools → A4 met stickers van één product (?code=…). Komt vanuit de Scanner (nieuw product vanaf een foto)
// of vanuit Voorraad → Lokaal. 24 stickers per A4 (3 × 8, 70 × 37 mm); minder kan ook, de rest van het vel blijft leeg.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { stickerHtml, isEan13 } from './ean13.js';

await setupPage();
const $ = (id) => document.getElementById(id);
const code = new URLSearchParams(location.search).get('code') || '';
let sticker = null;

// Terug naar waar je vandaan kwam (Scanner of lijst).
if (document.referrer.startsWith(location.origin) && !document.referrer.includes('/irontools-stickers.html')) {
  $('st-back').href = new URL(document.referrer).pathname;
}

function render() {
  const n = Math.min(24, Math.max(1, parseInt($('st-n').value, 10) || 24));
  $('st-grid').innerHTML = Array.from({ length: n }, () => stickerHtml(sticker)).join('');
}

async function load() {
  if (!isEan13(code)) { $('st-msg').textContent = 'Van deze code kan geen sticker worden gemaakt (alleen EAN-13-streepjescodes).'; return; }
  const { ok, data } = await api(`/api/stock?code=${encodeURIComponent(code)}`).catch(() => ({ ok: false, data: {} }));
  if (!ok) { $('st-msg').textContent = data.error || 'Het product kan nu niet worden geladen.'; return; }
  const item = data.item;
  sticker = { code, serial: data.label?.serial, name: item?.name || '', size: item?.size || '' };
  $('st-title').textContent = item ? `Stickers: ${item.name}${item.size ? ` · ${item.size}` : ''}` : 'Stickers afdrukken';
  if (!item) $('st-msg').textContent = 'Deze code hoort nog niet bij een product; de stickers krijgen alleen de streepjescode.';
  $('st-print').disabled = false;
  render();
}

$('st-n').addEventListener('input', () => { if (sticker) render(); });
$('st-print').addEventListener('click', () => window.print());
load();
