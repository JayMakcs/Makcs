// Iron Tools → Voorraad → Lokaal. In de lijst alleen de naam en de huidige voorraad; tik op een product voor de productkaart:
// productfoto (uit de Scanner), maat, streepjescode en stickernummer, wanneer geteld/gewijzigd en door wie, de laatste wijzigingen,
// het aantal aanpassen (tellen, erbij, eraf), naam/maat wijzigen en stickers afdrukken.
// "Product toevoegen": met de hand een product in de voorraad zetten, met een eigen sticker-code (eerstvolgende vrije)
// of met de streepjescode die er al op zit. Hetzelfde kan met de Scanner op de telefoon (met foto).
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc } from './werving.js';
import { isEan13 } from './ean13.js';

await setupPage();
const $ = (id) => document.getElementById(id);
const dlg = $('vr-dlg');
const when = (t) => (t ? new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const pad = (n) => String(n).padStart(4, '0');
let timer = 0;

async function load() {
  const q = $('vr-q').value.trim();
  const { ok, data } = await api(`/api/stock${q ? `?q=${encodeURIComponent(q)}` : ''}`).catch(() => ({ ok: false, data: {} }));
  if (!ok) { $('vr-list').innerHTML = `<p class="placeholder">${esc(data.error || 'De voorraad kan nu niet worden geladen.')}</p>`; return; }
  const items = data.items || [];
  if (!q) $('vr-count').textContent = `${items.length} ${items.length === 1 ? 'product' : 'producten'}`;
  $('vr-list').innerHTML = items.length
    ? '<div class="vr-row vr-headrow" aria-hidden="true"><span>Product</span><span>Voorraad</span></div>' +
      items.map((i) => `<button type="button" class="vr-row${i.qty === 0 && i.countedAt ? ' empty' : ''}" data-id="${i.id}"><b class="vr-name">${esc(i.name)}</b>` +
        `<span class="vr-qty">${i.countedAt ? i.qty : '<span class="vr-uncounted">nog niet geteld</span>'}</span></button>`).join('')
    : `<p class="placeholder">${q ? 'Niets gevonden.' : 'Nog geen producten. Kies "Product toevoegen", of maak in de Scanner op je telefoon een foto van een nieuw product.'}</p>`;
}

function show(html) {
  dlg.innerHTML = html;
  if (!dlg.open) dlg.showModal();
}
const head = (title) => `<div class="vr-card-head"><h2>${title}</h2><button type="button" class="vr-x" data-act="close" aria-label="Sluiten">×</button></div>`;
const busy = (form, on) => { for (const el of form.querySelectorAll('button, input')) el.disabled = on; };

/* ---------- productkaart ---------- */
let card = null; // { item, serial, moves } van de open kaart
let mode = 'count';
async function openCard(id, note = '') {
  if (!dlg.open || !card || card.item.id !== id) show('<div class="vr-card"><p class="placeholder">Laden…</p></div>');
  const { ok, data } = await api(`/api/stock?id=${id}`).catch(() => ({ ok: false, data: {} }));
  if (!ok) { show(`<div class="vr-card"><p class="msg bad">${esc(data.error || 'Dit product kan nu niet worden geladen.')}</p><div class="vr-card-acts"><button type="button" class="btn" data-act="close">Sluiten</button></div></div>`); return; }
  card = data;
  mode = data.item.countedAt ? 'add' : 'count';
  renderCard(note);
}

const MODES = {
  count: { label: 'Tellen', note: 'Hoeveel zijn er nu op voorraad? Dit wordt het nieuwe aantal.', min: 0 },
  add: { label: 'Erbij', note: 'Hoeveel komen erbij?', min: 1 },
  remove: { label: 'Eraf', note: 'Hoeveel gaan eraf?', min: 1 },
};

function renderCard(note = '') {
  const { item: i, serial, moves } = card;
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
  const move = (m) => `<li><span class="vr-mv-what">${m.kind === 'count' ? `Geteld: <b>${m.qtyAfter}</b>` : `${m.delta > 0 ? '+' : '−'}${Math.abs(m.delta)} <span class="vr-mv-after">(nu ${m.qtyAfter})</span>`}</span>` +
    `<span class="vr-mv-who">${esc(when(m.at))}${m.by ? ` · ${esc(m.by)}` : ''}</span></li>`;
  show('<div class="vr-card">' +
    head(esc(i.name)) +
    (note ? `<p class="vr-ok" role="status">${esc(note)}</p>` : '') +
    (i.hasPhoto ? `<img class="vr-photo" src="/api/stock?photo=${i.id}&v=${i.photoVersion}" alt="Foto van ${esc(i.name)}">` : '<div class="vr-nophoto">Nog geen foto</div>') +
    `<div class="vr-stockline"><span>Op voorraad</span><b>${i.countedAt ? i.qty : '—'}</b>${i.countedAt ? '' : '<span class="vr-uncounted">nog niet geteld</span>'}</div>` +
    // Aantal aanpassen: tellen (precies dit aantal), erbij of eraf.
    `<form class="vr-adjust" id="vr-adjust" novalidate><div class="rpseg vr-seg" role="group" aria-label="Wat wil je doen">${
      Object.entries(MODES).map(([k, m]) => `<button type="button" data-mode="${k}" aria-pressed="${k === mode}">${m.label}</button>`).join('')}</div>` +
      `<p class="vr-adjnote" id="vr-adjnote">${MODES[mode].note}</p>` +
      `<div class="vr-adjrow"><input id="vr-n" type="number" inputmode="numeric" min="${MODES[mode].min}" max="100000" step="1" aria-label="Aantal" placeholder="Aantal">` +
      '<button type="submit" class="btn primary">Opslaan</button></div>' +
      '<p class="msg bad" id="vr-adjerr" role="alert"></p></form>' +
    '<dl class="vr-facts">' +
      row('Maat', esc(i.size)) +
      row('Streepjescode', `<span class="vr-mono">${esc(i.code)}</span>${serial ? ` · sticker #${pad(serial)}` : ''}`) +
      row('Laatst geteld', i.countedAt ? `${esc(when(i.countedAt))}${i.countedBy ? ` · ${esc(i.countedBy)}` : ''}` : 'nog niet') +
      row('Laatst gewijzigd', `${esc(when(i.updatedAt))}${i.updatedBy ? ` · ${esc(i.updatedBy)}` : ''}`) +
      row('Aangemaakt', esc(when(i.createdAt))) +
    '</dl>' +
    (moves.length ? `<h3>Laatste wijzigingen</h3><ul class="vr-moves">${moves.map(move).join('')}</ul>` : '') +
    '<div class="vr-card-acts">' +
      (isEan13(i.code) ? `<a class="btn primary" href="/irontools-stickers.html?code=${encodeURIComponent(i.code)}">Stickers afdrukken</a>` : '') +
      '<button type="button" class="btn" data-act="edit">Naam of maat wijzigen</button>' +
      '<button type="button" class="btn" data-act="close">Sluiten</button></div>' +
    '</div>');
  if (matchMedia('(pointer: fine)').matches) $('vr-n').focus();
}

async function saveAdjust() {
  const n = $('vr-n').value.trim();
  const qty = Number(n);
  const min = MODES[mode].min;
  if (n === '' || !Number.isInteger(qty) || qty < min || qty > 100000) {
    $('vr-adjerr').textContent = mode === 'count' ? 'Vul een aantal in (0 of meer).' : 'Vul een aantal in (1 of meer).';
    $('vr-n').focus();
    return;
  }
  const i = card.item;
  const body = mode === 'count' ? { action: 'count', id: i.id, qty } : { action: 'move', id: i.id, delta: mode === 'add' ? qty : -qty };
  busy($('vr-adjust'), true);
  const { ok, data } = await api('/api/stock', body).catch(() => ({ ok: false, data: {} }));
  if (!ok) { busy($('vr-adjust'), false); $('vr-adjerr').textContent = data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'; return; }
  const after = data.item.qty;
  const note = mode === 'count' ? `Geteld: ${after} op voorraad${data.before !== undefined && data.before !== after && i.countedAt ? ` (was ${data.before})` : ''}.`
    : `${mode === 'add' ? `${qty} erbij` : `${qty} eraf`}: nu ${after} op voorraad.`;
  load();
  openCard(i.id, note);
}

function editForm() {
  const i = card.item;
  show(`<form class="vr-card vr-form" id="vr-edit" novalidate>${head('Naam of maat wijzigen')}` +
    `<label>Naam van het product<input id="vf-name" type="text" maxlength="120" autocomplete="off" value="${esc(i.name)}"></label>` +
    `<label><span>Maat <span class="vr-opt">(optioneel)</span></span><input id="vf-size" type="text" maxlength="40" autocomplete="off" value="${esc(i.size)}" placeholder="Bijv. 500 gr, M8 x 40, XL"></label>` +
    '<p class="msg bad" id="vf-err" role="alert"></p>' +
    '<div class="vr-card-acts"><button type="button" class="btn" data-act="back">Terug</button><button type="submit" class="btn primary">Opslaan</button></div></form>');
  $('vf-name').focus();
}

async function saveEdit() {
  const name = $('vf-name').value.trim();
  if (!name) { $('vf-err').textContent = 'Geef het product een naam.'; $('vf-name').focus(); return; }
  busy($('vr-edit'), true);
  const { ok, data } = await api('/api/stock', { action: 'edit', id: card.item.id, name, size: $('vf-size').value.trim() }).catch(() => ({ ok: false, data: {} }));
  if (!ok) { busy($('vr-edit'), false); $('vf-err').textContent = data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.'; return; }
  load();
  openCard(card.item.id, 'Opgeslagen.');
}

/* ---------- product met de hand toevoegen ---------- */
function addForm(keep = {}) {
  card = null;
  const own = keep.kind !== 'code';
  show('<form class="vr-card vr-form" id="vr-new" novalidate>' + head('Product toevoegen') +
    `<label>Naam van het product<input id="vf-name" type="text" maxlength="120" autocomplete="off" placeholder="Bijv. Klauwhamer" value="${esc(keep.name || '')}"></label>` +
    `<label><span>Maat <span class="vr-opt">(optioneel)</span></span><input id="vf-size" type="text" maxlength="40" autocomplete="off" placeholder="Bijv. 500 gr, M8 x 40, XL" value="${esc(keep.size || '')}"></label>` +
    `<label><span>Aantal op voorraad <span class="vr-opt">(leeg = later tellen)</span></span><input id="vf-qty" type="number" inputmode="numeric" min="0" max="100000" step="1" value="${esc(keep.qty ?? '')}"></label>` +
    '<fieldset class="vr-kind"><legend>Streepjescode</legend>' +
      `<label class="vr-radio"><input type="radio" name="vf-kind" value="own"${own ? ' checked' : ''}><span><b>Eigen sticker</b> · krijgt de eerstvolgende vrije code; daarna druk je de stickers af</span></label>` +
      `<label class="vr-radio"><input type="radio" name="vf-kind" value="code"${own ? '' : ' checked'}><span><b>Er zit al een streepjescode op</b> · typ de cijfers onder de streepjes over</span></label>` +
      `<input id="vf-code" type="text" inputmode="numeric" maxlength="60" autocomplete="off" placeholder="Bijv. 8712345678906" aria-label="Streepjescode" value="${esc(keep.code || '')}"${own ? ' hidden' : ''}>` +
    '</fieldset>' +
    `<div id="vf-match">${keep.matchHtml || ''}</div>` +
    `<p class="msg bad" id="vf-err" role="alert">${esc(keep.error || '')}</p>` +
    '<div class="vr-card-acts"><button type="button" class="btn" data-act="close">Annuleren</button><button type="submit" class="btn primary">Toevoegen</button></div></form>');
  $('vf-name').focus();
}

let pending = null; // ingevulde gegevens terwijl "bestaat al?" open staat
async function saveNew(force = false) {
  const f = {
    name: $('vf-name').value.trim(), size: $('vf-size').value.trim(), qty: $('vf-qty').value.trim(),
    kind: dlg.querySelector('input[name=vf-kind]:checked').value, code: $('vf-code').value.replace(/\s+/g, ''),
  };
  const err = (t, focus) => { $('vf-err').textContent = t; $(focus)?.focus(); };
  if (!f.name) return err('Geef het product een naam.', 'vf-name');
  const qty = f.qty === '' ? null : Number(f.qty);
  if (qty !== null && (!Number.isInteger(qty) || qty < 0 || qty > 100000)) return err('Vul een geldig aantal in (0 of meer), of laat het leeg.', 'vf-qty');
  if (f.kind === 'code') {
    if (!f.code) return err('Typ de streepjescode over, of kies "Eigen sticker".', 'vf-code');
    if (/^\d{13}$/.test(f.code) && !isEan13(f.code)) return err('Deze streepjescode klopt niet (het laatste cijfer past niet bij de rest). Kijk hem nog eens na.', 'vf-code');
  }
  busy($('vr-new'), true);
  const code = /^\d{12}$/.test(f.code) ? `0${f.code}` : f.code; // UPC (12 cijfers) = EAN-13 met een 0 ervoor, net als in de Scanner
  const body = f.kind === 'code'
    ? { action: 'create', code, name: f.name, size: f.size, qty }
    : { action: 'label', name: f.name, size: f.size, qty, force };
  const { ok, status, data } = await api('/api/stock', body).catch(() => ({ ok: false, data: {} }));
  if (!ok) {
    busy($('vr-new'), false);
    if (status === 409 && f.kind === 'code') {
      // Deze code staat er al: laat zien welk product.
      const found = await api(`/api/stock?code=${encodeURIComponent(code)}`).catch(() => ({ data: {} }));
      const it = found.data?.item;
      if (it) {
        $('vf-match').innerHTML = `<div class="vr-match"><p>Deze streepjescode hoort al bij <b>${esc(it.name)}</b>${it.size ? ` · ${esc(it.size)}` : ''}.</p>` +
          `<button type="button" class="btn" data-act="open" data-id="${it.id}">Dat product openen</button></div>`;
        return err('');
      }
    }
    return err(data.error || 'Opslaan lukt nu niet. Probeer het opnieuw.');
  }
  if (data.match) { // al een product met dezelfde naam en maat
    busy($('vr-new'), false);
    pending = f;
    const m = data.match;
    $('vf-match').innerHTML = `<div class="vr-match"><p>Er staat al een product met deze naam en maat: <b>${esc(m.name)}</b>${m.size ? ` · ${esc(m.size)}` : ''}` +
      `${m.countedAt ? ` (${m.qty} op voorraad)` : ''}.</p><div class="vr-match-acts">` +
      `<button type="button" class="btn" data-act="open" data-id="${m.id}">Dat product openen</button>` +
      '<button type="button" class="btn" data-act="force">Toch als nieuw product toevoegen</button></div></div>';
    return;
  }
  load();
  const s = data.serial ? ` Eigen sticker #${pad(data.serial)}: druk de stickers af en plak er één op het product.` : '';
  openCard(data.item.id, `Toegevoegd.${s}`);
}

/* ---------- klikken en versturen ---------- */
$('vr-add').addEventListener('click', () => addForm());
$('vr-list').addEventListener('click', (e) => { const b = e.target.closest('.vr-row[data-id]'); if (b) openCard(Number(b.dataset.id)); });
dlg.addEventListener('click', (e) => {
  if (e.target === dlg) { dlg.close(); return; }
  const b = e.target.closest('[data-act], [data-mode]');
  if (!b) return;
  if (b.dataset.mode) {
    mode = b.dataset.mode;
    for (const x of dlg.querySelectorAll('[data-mode]')) x.setAttribute('aria-pressed', String(x === b));
    $('vr-adjnote').textContent = MODES[mode].note;
    $('vr-n').min = MODES[mode].min;
    $('vr-adjerr').textContent = '';
    $('vr-n').focus();
    return;
  }
  const act = b.dataset.act;
  if (act === 'close') dlg.close();
  else if (act === 'edit') editForm();
  else if (act === 'back') renderCard();
  else if (act === 'open') openCard(Number(b.dataset.id));
  else if (act === 'force' && pending) { $('vf-match').innerHTML = ''; saveNew(true); }
});
dlg.addEventListener('change', (e) => {
  if (e.target.name !== 'vf-kind') return;
  const code = e.target.value === 'code';
  $('vf-code').hidden = !code;
  if (code) $('vf-code').focus();
});
dlg.addEventListener('input', (e) => { if (e.target.id?.startsWith('vf-') && $('vf-match')?.innerHTML) $('vf-match').innerHTML = ''; });
dlg.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'vr-adjust') saveAdjust();
  else if (e.target.id === 'vr-edit') saveEdit();
  else if (e.target.id === 'vr-new') saveNew(false);
});
dlg.addEventListener('close', () => { card = null; pending = null; });
$('vr-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 200); });
// Vanuit een link (bijv. #nieuw) meteen het formulier openen.
if (location.hash === '#nieuw') addForm();
load();
