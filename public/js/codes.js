// Iron Tools → Voorraad → Streepjescodes: de map met eigen sticker-codes (EAN-13, beginnend met 21).
// "Vrij" = nog niet gekoppeld; die druk je af. Na het koppelen (Scanner → foto van het etiket) staat de code onder "Gekoppeld".
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';
import { eanSvg } from './ean13.js';

await setupPage();
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(4, '0');
let codes = [];
let show = 'free';

async function load() {
  const { ok, data } = await api('/api/stock?view=codes').catch(() => ({ ok: false, data: {} }));
  if (!ok) { $('cd-grid').innerHTML = `<p class="placeholder">${esc(data.error || 'De codes kunnen nu niet worden geladen.')}</p>`; return; }
  codes = data.codes || [];
  $('cd-free').textContent = `(${data.free})`;
  $('cd-used').textContent = `(${data.used})`;
  $('cd-count').textContent = `${codes.length} codes`;
  render();
}

function render() {
  const list = codes.filter((c) => (show === 'free' ? !c.item : c.item));
  for (const b of document.querySelectorAll('.cd-tabs button')) b.setAttribute('aria-selected', String(b.dataset.show === show));
  $('cd-print').disabled = show !== 'free' || !list.length;
  $('cd-grid').classList.toggle('used', show === 'used');
  $('cd-grid').innerHTML = list.length
    ? list.map((c) => `<div class="cd-label"><span class="cd-top"><b>Iron Tools</b><span>#${pad(c.serial)}</span></span>${eanSvg(c.code)}` +
        (c.item ? `<span class="cd-item">${esc(c.item.name)}${c.item.size ? ` · ${esc(c.item.size)}` : ''}</span>` : '') + '</div>').join('')
    : `<p class="placeholder">${show === 'free' ? 'Alle codes zijn gekoppeld. Maak nieuwe codes aan.' : 'Nog geen codes gekoppeld. Scan een sticker met de Scanner om te beginnen.'}</p>`;
}

for (const b of document.querySelectorAll('.cd-tabs button')) b.addEventListener('click', () => { show = b.dataset.show; render(); });
$('cd-print').addEventListener('click', () => window.print());
$('cd-more').addEventListener('click', async () => {
  if (!confirm('500 nieuwe streepjescodes aan de map toevoegen?')) return;
  $('cd-more').disabled = true;
  const { ok, data } = await api('/api/stock', { action: 'codes', count: 500 }).catch(() => ({ ok: false, data: {} }));
  $('cd-more').disabled = false;
  $('cd-msg').className = `msg ${ok ? 'ok' : 'bad'}`;
  $('cd-msg').textContent = ok ? `Codes #${pad(data.from)} t/m #${pad(data.to)} toegevoegd.` : (data.error || 'Codes maken lukt nu niet.');
  if (ok) { show = 'free'; load(); }
});
load();
