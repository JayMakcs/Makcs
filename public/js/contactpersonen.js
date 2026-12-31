// Alle contactpersonen op één plek. Ze horen bij een klant (opgeslagen bij die klant);
// klik op een contactpersoon om hem bij de juiste klant te openen en te bewerken.
import { setupPage } from './layout.js';
import { esc, store, fmtPhone } from './werving.js';
import { callLink } from './bellen.js';

const PER_PAGE = 25;
const $ = (id) => document.getElementById(id);
const clients = store('/api/clients');
let all = [];
let page = 1;

const name = (c) => [c.first, c.last].filter(Boolean).join(' ') || 'Naamloos'; // zonder aanhef (Dhr./Mw.)

function flatten(list) {
  return list.flatMap((k) => (Array.isArray(k.contacts) ? k.contacts : []).map((c) => ({ c, k })))
    .sort((a, b) => `${a.c.last} ${a.c.first}`.localeCompare(`${b.c.last} ${b.c.first}`, 'nl'));
}

function filtered() {
  const q = $('cp-q').value.trim().toLowerCase();
  const type = $('cp-type').value;
  const onlyPrimary = $('cp-primary').checked;
  return all.filter(({ c, k }) => {
    if (onlyPrimary && !c.primary) return false;
    if (type && k.type !== type) return false;
    if (!q) return true;
    return [c.first, c.last, c.title, c.dept, c.email, c.email2, c.phone, c.mobile, fmtPhone(c.phone), fmtPhone(c.mobile), k.name]
      .some((v) => String(v || '').toLowerCase().includes(q));
  });
}

function rowHtml({ c, k }) {
  const href = `/werving-klanten.html#klant=${encodeURIComponent(k.id)}&contact=${encodeURIComponent(c.id)}`;
  const phone = c.mobile || c.phone;
  return `<a class="cprow" href="${href}">` +
    `<span class="cpname"><b>${esc(name(c))}</b><small>${c.title ? esc(c.title) : '&nbsp;'}</small></span>` +
    `<span class="cpprim">${c.primary ? '<span class="tag">Primair</span>' : ''}</span>` +
    `<span class="cpclient">${esc(k.name || '–')}</span>` +
    `<span class="cpmail">${c.email ? esc(c.email) : '<span class="dash">–</span>'}</span>` +
    `<span class="cpphone">${phone ? callLink(phone, k.id, c.id) : '<span class="dash">–</span>'}</span></a>`;
}

function render() {
  const list = filtered();
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  page = Math.min(page, pages);
  $('cp-count').textContent = `${list.length} ${list.length === 1 ? 'contactpersoon' : 'contactpersonen'}`;
  $('cp-list').innerHTML = list.length
    ? '<div class="cphead"><span>Naam</span><span aria-hidden="true"></span><span>Klant</span><span>E-mail</span><span>Telefoon</span></div>' +
      list.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(rowHtml).join('')
    : '<p class="empty">Geen contactpersonen gevonden.</p>';
  $('cp-pager').innerHTML = pages > 1
    ? `<span class="pinfo">Pagina ${page} van ${pages}</span><span class="pbtns">` +
      `<button type="button" class="pbtn" data-p="${page - 1}" ${page === 1 ? 'disabled' : ''} aria-label="Vorige">‹</button>` +
      `<button type="button" class="pbtn" data-p="${page + 1}" ${page === pages ? 'disabled' : ''} aria-label="Volgende">›</button></span>`
    : '';
  const active = $('cp-q').value || $('cp-type').value || $('cp-primary').checked;
  $('cp-clear').disabled = !active;
}

$('cp-pager').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-p]');
  if (!b || b.disabled) return;
  page = Number(b.dataset.p);
  render();
  window.scrollTo(0, 0);
});
for (const id of ['cp-q', 'cp-type', 'cp-primary']) $(id).addEventListener('input', () => { page = 1; render(); });
$('cp-clear').addEventListener('click', () => { $('cp-q').value = ''; $('cp-type').value = ''; $('cp-primary').checked = false; page = 1; render(); });

await setupPage();
try {
  const list = await clients.list();
  all = flatten(list);
  const types = [...new Set(list.map((k) => k.type).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl'));
  $('cp-type').innerHTML = '<option value="">Alle klanttypes</option>' + types.map((t) => `<option>${esc(t)}</option>`).join('');
} catch (err) {
  $('cp-error').textContent = err.message;
  $('cp-error').hidden = false;
}
render();
$('cp-q').focus();
