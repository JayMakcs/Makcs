// Iron Tools → Voorraad → Lokaal: overzicht van de lokale voorraad (naam, code, aantal, laatste wijziging).
// Toevoegen en aantallen aanpassen gebeurt met de Scanner op de telefoon.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';

await setupPage();
const $ = (id) => document.getElementById(id);
const when = (t) => (t ? new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
let timer = 0;

async function load() {
  const q = $('vr-q').value.trim();
  const { ok, data } = await api(`/api/stock${q ? `?q=${encodeURIComponent(q)}` : ''}`).catch(() => ({ ok: false, data: {} }));
  if (!ok) { $('vr-list').innerHTML = `<p class="placeholder">${esc(data.error || 'De voorraad kan nu niet worden geladen.')}</p>`; return; }
  const items = data.items || [];
  if (!q) $('vr-count').textContent = `${items.length} ${items.length === 1 ? 'product' : 'producten'}`;
  $('vr-list').innerHTML = items.length
    ? '<div class="vr-row vr-headrow" aria-hidden="true"><span>Product</span><span>Code</span><span>Aantal</span><span>Laatst gewijzigd</span></div>' +
      items.map((i) => `<div class="vr-row${i.qty === 0 ? ' empty' : ''}"><b class="vr-name">${esc(i.name)}</b><span class="vr-code">${esc(i.code)}</span>` +
        `<span class="vr-qty">${i.qty}</span><span class="vr-when">${esc(when(i.updatedAt))}${i.updatedBy ? ` · ${esc(i.updatedBy)}` : ''}</span></div>`).join('')
    : `<p class="placeholder">${q ? 'Niets gevonden.' : 'Nog geen producten. Scan een product met de Scanner op je telefoon om te beginnen.'}</p>`;
}
$('vr-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 200); });
load();
