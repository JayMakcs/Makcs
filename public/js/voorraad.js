// Iron Tools → Voorraad → Lokaal. In de lijst alleen de naam en de huidige voorraad; tik op een product voor de productkaart:
// productfoto (uit de Scanner), maat, streepjescode en stickernummer, wanneer geteld/gewijzigd en door wie, de laatste wijzigingen,
// en een knop om stickers af te drukken. Toevoegen en aantallen aanpassen gebeurt met de Scanner op de telefoon.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';
import { isEan13 } from './ean13.js';

await setupPage();
const $ = (id) => document.getElementById(id);
const when = (t) => (t ? new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
let timer = 0;

async function load() {
  const q = $('vr-q').value.trim();
  const { ok, data } = await api(`/api/stock${q ? `?q=${encodeURIComponent(q)}` : ''}`).catch(() => ({ ok: false, data: {} }));
  if (!ok) { $('vr-list').innerHTML = `<p class="placeholder">${esc(data.error || 'De voorraad kan nu niet worden geladen.')}</p>`; return; }
  const items = data.items || [];
  if (!q) $('vr-count').textContent = `${items.length} ${items.length === 1 ? 'product' : 'producten'}`;
  $('vr-list').innerHTML = items.length
    ? '<div class="vr-row vr-headrow" aria-hidden="true"><span>Product</span><span>Voorraad</span></div>' +
      items.map((i) => `<button type="button" class="vr-row${i.qty === 0 ? ' empty' : ''}" data-id="${i.id}"><b class="vr-name">${esc(i.name)}</b>` +
        `<span class="vr-qty">${i.countedAt ? i.qty : '<span class="vr-uncounted">nog niet geteld</span>'}</span></button>`).join('')
    : `<p class="placeholder">${q ? 'Niets gevonden.' : 'Nog geen producten. Maak in de Scanner op je telefoon een foto van een nieuw product om te beginnen.'}</p>`;
}

/* ---------- productkaart ---------- */
async function openCard(id) {
  const dlg = $('vr-dlg');
  dlg.innerHTML = '<div class="vr-card"><p class="placeholder">Laden…</p></div>';
  if (!dlg.open) dlg.showModal();
  const { ok, data } = await api(`/api/stock?id=${id}`).catch(() => ({ ok: false, data: {} }));
  if (!ok) { dlg.innerHTML = `<div class="vr-card"><p class="msg bad">${esc(data.error || 'Dit product kan nu niet worden geladen.')}</p><div class="vr-card-acts"><button type="button" class="btn" data-act="close">Sluiten</button></div></div>`; return; }
  const { item: i, serial, moves } = data;
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
  const move = (m) => `<li><span class="vr-mv-what">${m.kind === 'count' ? `Geteld: <b>${m.qtyAfter}</b>` : `${m.delta > 0 ? '+' : '−'}${Math.abs(m.delta)} <span class="vr-mv-after">(nu ${m.qtyAfter})</span>`}</span>` +
    `<span class="vr-mv-who">${esc(when(m.at))}${m.by ? ` · ${esc(m.by)}` : ''}</span></li>`;
  dlg.innerHTML = '<div class="vr-card">' +
    `<div class="vr-card-head"><h2>${esc(i.name)}</h2><button type="button" class="vr-x" data-act="close" aria-label="Sluiten">×</button></div>` +
    (i.hasPhoto ? `<img class="vr-photo" src="/api/stock?photo=${i.id}&v=${i.photoVersion}" alt="Foto van ${esc(i.name)}">` : '<div class="vr-nophoto">Nog geen foto</div>') +
    `<div class="vr-stockline"><span>Op voorraad</span><b>${i.countedAt ? i.qty : '—'}</b>${i.countedAt ? '' : '<span class="vr-uncounted">nog niet geteld</span>'}</div>` +
    '<dl class="vr-facts">' +
      row('Maat', esc(i.size)) +
      row('Streepjescode', `<span class="vr-mono">${esc(i.code)}</span>${serial ? ` · sticker #${String(serial).padStart(4, '0')}` : ''}`) +
      row('Laatst geteld', i.countedAt ? `${esc(when(i.countedAt))}${i.countedBy ? ` · ${esc(i.countedBy)}` : ''}` : 'nog niet') +
      row('Laatst gewijzigd', `${esc(when(i.updatedAt))}${i.updatedBy ? ` · ${esc(i.updatedBy)}` : ''}`) +
      row('Aangemaakt', esc(when(i.createdAt))) +
    '</dl>' +
    (moves.length ? `<h3>Laatste wijzigingen</h3><ul class="vr-moves">${moves.map(move).join('')}</ul>` : '') +
    '<div class="vr-card-acts">' +
      (isEan13(i.code) ? `<a class="btn primary" href="/irontools-stickers.html?code=${encodeURIComponent(i.code)}">Stickers afdrukken</a>` : '') +
      '<button type="button" class="btn" data-act="close">Sluiten</button></div>' +
    '</div>';
}

$('vr-list').addEventListener('click', (e) => { const b = e.target.closest('.vr-row[data-id]'); if (b) openCard(Number(b.dataset.id)); });
$('vr-dlg').addEventListener('click', (e) => {
  if (e.target === $('vr-dlg') || e.target.closest('[data-act=close]')) $('vr-dlg').close();
});
$('vr-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 200); });
load();
