// Kanalen → Social media: kanalen, dashboard en een opstelscherm voor nieuwe berichten.
// Overgenomen uit de Recruitment Hub. De hub praat live met Zoho Social; deze site toont voorlopig een
// momentopname (api/social.js) en bewaart nieuwe berichten als "klaargezet" (api/social-posts.js, status "wacht"),
// zodat ze later via de Claude API in Zoho Social geplaatst kunnen worden.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, $, fmtStamp, store } from './werving.js';

await setupPage();

const main = $('main');
const posts = store('/api/social-posts');

// Netwerken: naam, maximaal aantal tekens en waarom je er (nog) niet op kunt plaatsen. Logo's staan in img/networks/.
const SO_NET = {
  facebookpage: { label: 'Facebook', max: 63206 },
  instagram: { label: 'Instagram', max: 2200, needMedia: true },
  linkedinpage: { label: 'LinkedIn', max: 3000 },
  linkedinprofile: { label: 'LinkedIn', max: 3000 },
  googlemybusiness: { label: 'Google Bedrijfsprofiel', max: 1500 },
  twitter: { label: 'X', max: 280, blocked: 'Zoho Social raadt af om via een koppeling op X te plaatsen, omdat het account dan als bot kan worden aangemerkt. Plaats op X daarom rechtstreeks in Zoho Social of op X zelf.' },
  tiktok: { label: 'TikTok', max: 2200, blocked: 'TikTok accepteert alleen video. Hier kun je nog geen video toevoegen. Plaats TikTok-video\'s in Zoho Social.' },
};
const SO_IMG = ['facebookpage', 'instagram', 'linkedinpage', 'linkedinprofile', 'googlemybusiness', 'twitter', 'tiktok'];
const MAX_FILES = 4;
const MAX_FILE = 4 * 1024 * 1024; // zelfde grens als de server (api/files.js)
const IMG_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

let soData = null; // antwoord van /api/social
let soError = '';
let soLoading = false;
let soPosts = null; // klaargezette berichten (null = laden)
let soPostsError = '';
let soFiles = []; // { file, mime } van het bericht in het opstelscherm
let soBusy = false;
let soConfirm = null; // id van het bericht waarvoor "Ja, verwijderen" staat

const soNet = (n) => SO_NET[n] || { label: n || 'Onbekend', max: 2000 };
function soLogo(n, size) {
  const cls = `logo${size ? ` ${size}` : ''}`;
  if (SO_IMG.includes(n)) return `<span class="${cls} img${n === 'googlemybusiness' ? ' pad' : ''}" aria-hidden="true"><img src="img/networks/${n}.png" alt=""></span>`;
  return `<span class="${cls}" aria-hidden="true">${esc(String(n || '?').charAt(0).toUpperCase())}</span>`;
}
const soOnline = (c) => c && c.status === 'token_active';
const soStatus = (c) => (soOnline(c) ? 'Online' : c.status === 'token_reconnect' ? 'Opnieuw verbinden' : 'Offline');
const channels = () => (soData && soData.channels) || [];
const fmtNum = (n) => (n == null ? '–' : new Intl.NumberFormat('nl-NL').format(n));
const fmtWhen = (t) => new Date(t).toLocaleString('nl-NL', { dateStyle: 'long', timeStyle: 'short' });

// Waarom je op dit kanaal (nu) niets kunt klaarzetten; leeg = het kan wel.
function soWhy(c) {
  if (!soOnline(c)) return `${soNet(c.network).label} is ${c.status === 'token_reconnect' ? 'niet meer verbonden. Verbind het opnieuw' : 'offline. Verbind het opnieuw'} in Zoho Social om te kunnen plaatsen.`;
  return soNet(c.network).blocked || '';
}

/* -- cijfers (zelfde berekening als de hub) -- */
function soVal(row, metric) {
  const ins = (row.insights || []).find((i) => i.metric === metric);
  const v = ins && ins.values && ins.values.length ? ins.values[ins.values.length - 1].value : null;
  return typeof v === 'number' ? v : null;
}
// Een rij hoort bij een kanaal via handle_id (live Zoho) of via het netwerk (momentopname: "facebook" → facebookpage).
function soRowChan(r) {
  const ch = channels();
  if (r.handle_id != null) { const c = ch.find((x) => x.profile_id === r.handle_id); if (c) return c; }
  const n = String(r.network || '');
  return n ? ch.find((x) => x.network === n) || ch.find((x) => x.network.startsWith(n)) || null : null;
}
function soTotal(rows, metric) {
  let n = 0; let any = false;
  for (const r of rows) { const v = soVal(r, metric); if (v != null) { n += v; any = true; } }
  return any ? n : null;
}
function soDonut(items, total) {
  const r = 42; const C = 2 * Math.PI * r; let off = 0; let arcs = '';
  items.forEach((it, i) => {
    const len = C * it.v / total;
    arcs += `<circle class="arc s${i % 6}" cx="55" cy="55" r="${r}" fill="none" stroke-width="16" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 55 55)"/>`;
    off += len;
  });
  return `<svg viewBox="0 0 110 110" role="img" aria-label="Cirkeldiagram"><circle class="ring" cx="55" cy="55" r="${r}" fill="none" stroke-width="16"/>${arcs}` +
    `<text x="55" y="60" text-anchor="middle" font-size="16" font-weight="800" fill="currentColor">${fmtNum(total)}</text></svg>`;
}
function soChart(title, rows, metric) {
  const items = rows.map((r) => { const c = soRowChan(r); const v = soVal(r, metric); return c && v > 0 ? { v, n: c.network, l: soNet(c.network).label } : null; }).filter(Boolean);
  const total = items.reduce((a, b) => a + b.v, 0);
  if (!total) return `<div class="chart"><h3>${esc(title)}</h3><div class="empty">Nog geen gegevens in deze periode.</div></div>`;
  return `<div class="chart"><h3>${esc(title)}</h3><div class="donut">${soDonut(items, total)}<div class="legend">` +
    items.map((i, k) => `<span class="s${k % 6}"><i></i>${esc(i.l)}<b>${fmtNum(i.v)}</b></span>`).join('') + '</div></div></div>';
}
function soStatsHtml() {
  const st = soData.stats || {};
  const life = st.life || []; const sum = st.sum || []; const top = st.top || [];
  const days = soData.periodDays || 30;
  const head = `<div class="dhead"><h2>Dashboard</h2><p class="sub">Laatste ${days} dagen · momentopname</p></div>`;
  const tiles = [['Totaal volgers', soTotal(life, 'total_followers')], ['Nieuwe volgers', soTotal(sum, 'net_followers')], ['Berichten', soTotal(sum, 'total_posts')],
    ['Interacties', soTotal(sum, 'engagements')], ['Likes en reacties', soTotal(sum, 'reactions')], ['Opmerkingen', soTotal(sum, 'comments')], ['Vertoningen', soTotal(sum, 'impressions')]];
  const best = sum.map((r) => ({ c: soRowChan(r), v: soVal(r, 'engagements') || 0 })).filter((x) => x.c && x.v > 0).sort((a, b) => b.v - a.v);
  const pick = (o, keys) => { for (const k of keys) if (o[k] != null && typeof o[k] !== 'object') return o[k]; return ''; };
  let tp = [];
  for (const r of top) {
    const c = soRowChan(r);
    for (const v of ((r.insights || [])[0] && r.insights[0].values) || []) if (v && typeof v === 'object') tp.push({ c, v });
  }
  tp = tp.map((x) => ({ c: x.c, n: Number(pick(x.v, ['engagement', 'engagements', 'total_engagement', 'likes'])) || 0,
    t: String(pick(x.v, ['message', 'text', 'caption', 'title', 'content'])).slice(0, 140), u: String(pick(x.v, ['permalink', 'link', 'url'])) }))
    .sort((a, b) => b.n - a.n).slice(0, 5);
  const bestHtml = '<div class="bests"><div class="best"><h3>Beste kanalen van de maand</h3>' +
    (best.length ? best.slice(0, 3).map((x, i) => `<div class="bestrow">${soLogo(x.c.network, 'sm')}<div class="grow"><b>${i + 1}. ${esc(x.c.name)}</b> <span>${esc(soNet(x.c.network).label)}</span></div><b>${fmtNum(x.v)} interacties</b></div>`).join('')
      : '<div class="empty">Nog geen interacties in deze periode.</div>') + '</div>' +
    '<div class="best"><h3>Beste berichten van de maand</h3>' +
    (tp.length ? tp.map((x) => {
      const link = /^https?:\/\//i.test(x.u) ? x.u : '';
      return `<div class="bestrow">${x.c ? soLogo(x.c.network, 'sm') : ''}<div class="grow">${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">` : ''}${esc(x.t || 'Bericht zonder tekst')}${link ? '</a>' : ''}</div><b>${fmtNum(x.n)}</b></div>`;
    }).join('') : '<div class="empty">Nog geen berichten in deze periode.</div>') + '</div></div>';
  return head + '<div class="tiles">' + tiles.map((t) => `<div class="tile"><div class="tv">${fmtNum(t[1])}</div><div class="tl">${esc(t[0])}</div></div>`).join('') + '</div>' +
    '<div class="charts">' + soChart('Volgers per kanaal', life, 'total_followers') + soChart('Interacties per kanaal', sum, 'engagements') +
    soChart('Berichten per kanaal', sum, 'total_posts') + soChart('Vertoningen per kanaal', sum, 'impressions') + '</div>' + bestHtml;
}

/* -- pagina -- */
function soRenderShell() {
  main.innerHTML = '<div class="sopage"><div class="titlebar"><h1>Social media</h1><div class="tools"><button type="button" class="btn small" id="so-refresh">Verversen</button></div></div>' +
    '<p class="sosnap" id="so-snap"></p><div id="so-top"></div>' +
    '<section class="pcard socomp" id="so-comp" aria-labelledby="so-comp-h"></section>' +
    '<section class="pcard soposts" id="so-posts" aria-live="polite"></section></div>';
  $('so-refresh').addEventListener('click', () => { soLoad(); soLoadPosts(); });
}

function soRenderTop() {
  const top = $('so-top');
  const snap = $('so-snap');
  const btn = $('so-refresh');
  btn.disabled = soLoading;
  btn.textContent = soLoading ? 'Laden…' : 'Verversen';
  if (soData && soData.fetchedAt) {
    const d = new Date(soData.fetchedAt);
    const tz = { timeZone: 'Europe/Amsterdam' };
    snap.textContent = `Bijgewerkt op ${d.toLocaleDateString('nl-NL', { ...tz, day: 'numeric', month: 'long', year: 'numeric' })} om ${d.toLocaleTimeString('nl-NL', { ...tz, hour: '2-digit', minute: '2-digit' })}. ` +
      'De cijfers zijn een momentopname uit Zoho Social; live cijfers volgen zodra de koppeling via de Claude API actief is.';
  } else snap.textContent = '';
  if (!soData) {
    top.innerHTML = soError ? `<div class="notice">${esc(soError)}</div>` : '<div class="empty">Kanalen ophalen…</div>';
    return;
  }
  const ch = channels();
  const online = ch.filter(soOnline).length;
  const brand = soData.brand && soData.brand.name;
  const list = !ch.length ? '<div class="empty">Er zijn nog geen kanalen gekoppeld in Zoho Social.</div>'
    : '<div class="sgrid">' + ch.map((c) => {
      const m = soNet(c.network); const on = soOnline(c);
      return `<button type="button" class="scard" data-so="${esc(c.id)}" aria-label="${esc(`${m.label} ${c.name || ''}: nieuw bericht`)}">` +
        `<span class="stop">${soLogo(c.network)}<span class="spill ${on ? 'on' : 'off'}">${soStatus(c)}</span></span>` +
        `<span class="sname">${esc(c.name || 'Naamloos')}</span><span class="snet">${esc(m.label)}</span></button>`;
    }).join('') + '</div>';
  top.innerHTML = (soError ? `<div class="notice">${esc(soError)}</div>` : '') +
    `<div class="sodash kan"><div class="dhead"><h2>Kanalen</h2><p class="sub">${online} van ${ch.length} kanalen online${brand ? ` · ${esc(brand)}` : ''}</p></div></div>` +
    list + (ch.length ? `<div class="sodash">${soStatsHtml()}</div>` : '');
  top.querySelectorAll('button[data-so]').forEach((b) => b.addEventListener('click', () => soPickChannel(b.dataset.so)));
}

// Klik op een kanaal: dat kanaal aanvinken in het opstelscherm en erheen gaan.
function soPickChannel(id) {
  const box = document.querySelector(`#so-chans input[value="${CSS.escape(id)}"]`);
  const c = channels().find((x) => x.id === id);
  if (box && !box.disabled) { box.checked = true; soCount(); say(''); } else if (c) say(soWhy(c), true);
  $('so-comp').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('so-text').focus({ preventScroll: true });
}

/* -- opstelscherm -- */
function localMin(ms) {
  const d = new Date(Date.now() + ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
function soRenderComposer() {
  const comp = $('so-comp');
  const ch = channels();
  const chans = ch.map((c) => {
    const why = soWhy(c);
    return `<label class="sochan${why ? ' off' : ''}"><input type="checkbox" name="so-ch" value="${esc(c.id)}"${why ? ' disabled' : ''}>` +
      `${soLogo(c.network, 'sm')}<span class="grow"><b>${esc(c.name || 'Naamloos')}</b><span>${esc(soNet(c.network).label)}${why ? ` · ${soOnline(c) ? 'niet beschikbaar' : soStatus(c).toLowerCase()}` : ''}</span></span></label>`;
  }).join('');
  const why = ch.map((c) => [c, soWhy(c)]).filter((x) => x[1]);
  comp.innerHTML = '<h2 id="so-comp-h">Nieuw bericht</h2><div class="soform">' +
    '<textarea id="so-text" placeholder="Schrijf je bericht…" aria-label="Tekst van het bericht"></textarea>' +
    '<div class="socnts" id="so-cnts"></div>' +
    `<div><div class="lbl">Kanalen</div><div class="sochans" id="so-chans">${chans || '<div class="empty">Geen kanalen.</div>'}</div>` +
    (why.length ? `<ul class="sowhy">${why.map(([c, w]) => `<li><b>${esc(soNet(c.network).label)}:</b> ${esc(w)}</li>`).join('')}</ul>` : '') + '</div>' +
    '<div class="sorow"><button type="button" class="btn small" id="so-add">Afbeelding toevoegen</button>' +
      '<input type="file" id="so-file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden>' +
      `<span class="count" id="so-imghint">JPG, PNG, GIF of WebP, maximaal ${MAX_FILES} (elk tot 4 MB).</span></div>` +
    '<div class="thumbs" id="so-thumbs"></div>' +
    '<div class="sorow"><label class="check"><input type="radio" name="so-when" value="now" checked> Zo snel mogelijk</label>' +
      '<label class="check"><input type="radio" name="so-when" value="plan"> Inplannen</label>' +
      `<input type="datetime-local" id="so-when-at" min="${localMin(10 * 60000)}" disabled aria-label="Datum en tijd"></div>` +
    '<div class="sorow" id="so-actions"></div>' +
    '<p class="sonote">Plaatsen gebeurt zodra de koppeling met Zoho Social via de Claude API actief is. Tot die tijd wordt je bericht hier klaargezet.</p></div>';
  soActions();
  $('so-text').addEventListener('input', soCount);
  $('so-chans').addEventListener('change', () => { soCount(); soResetActions(); });
  $('so-add').addEventListener('click', () => $('so-file').click());
  $('so-file').addEventListener('change', (e) => { soAddFiles(e.target.files); e.target.value = ''; });
  document.querySelectorAll('input[name="so-when"]').forEach((r) => r.addEventListener('change', () => {
    const plan = soPlan();
    const at = $('so-when-at');
    at.disabled = !plan;
    if (plan) { at.min = localMin(10 * 60000); if (!at.value) at.value = localMin(60 * 60000); }
    soResetActions();
  }));
  soCount();
  soThumbs();
}
const soPlan = () => { const r = document.querySelector('input[name="so-when"]:checked'); return !!r && r.value === 'plan'; };
const soSelected = () => [...document.querySelectorAll('#so-chans input[name="so-ch"]:checked')].map((b) => channels().find((c) => c.id === b.value)).filter(Boolean);

function soActions(msg, bad) {
  const box = $('so-actions');
  box.innerHTML = `<button type="button" class="btn primary" id="so-go">${soPlan() ? 'Inplannen' : 'Klaarzetten'}</button><span class="msg${bad ? ' bad' : ''}" id="so-msg" role="status">${esc(msg || '')}</span>`;
  $('so-go').addEventListener('click', soAsk);
}
function soResetActions() { if (!soBusy) soActions(); }
function say(t, bad) { const m = $('so-msg'); if (m) { m.className = `msg${bad ? ' bad' : ''}`; m.textContent = t; } }

// Tekenteller per netwerk: rood zodra de tekst te lang is voor dat netwerk. Netwerken die je niet hebt aangevinkt zijn grijs.
function soCount() {
  const n = $('so-text').value.length;
  const sel = soSelected().map((c) => soNet(c.network).label);
  const seen = new Set();
  const nets = channels().map((c) => soNet(c.network)).filter((m) => (seen.has(m.label) ? false : seen.add(m.label)));
  $('so-cnts').innerHTML = nets.map((m) => {
    const over = n > m.max;
    const on = sel.includes(m.label);
    return `<span class="socnt${on ? ' on' : ''}${over ? ' bad' : ''}">${esc(m.label)} <b>${fmtNum(n)} / ${fmtNum(m.max)}</b></span>`;
  }).join('');
}

/* -- afbeeldingen: voorbeeld op een canvas (de CSP staat geen blob:- of data:-afbeeldingen toe) -- */
async function soPreview(canvas, file) {
  const bmp = await createImageBitmap(file);
  const size = 168;
  canvas.width = size; canvas.height = size;
  const s = Math.max(size / bmp.width, size / bmp.height);
  const w = bmp.width * s; const h = bmp.height * s;
  canvas.getContext('2d').drawImage(bmp, (size - w) / 2, (size - h) / 2, w, h);
  bmp.close();
}
function soThumbs() {
  const t = $('so-thumbs');
  t.innerHTML = soFiles.map((f, i) => `<div class="thumb"><canvas data-i="${i}" role="img" aria-label="${esc(f.file.name || 'Afbeelding')}"></canvas>` +
    `<button type="button" data-rm="${i}" aria-label="Verwijder afbeelding ${i + 1}">×</button></div>`).join('');
  t.querySelectorAll('canvas[data-i]').forEach((cv) => soPreview(cv, soFiles[+cv.dataset.i].file).catch(() => {}));
  t.querySelectorAll('button[data-rm]').forEach((b) => b.addEventListener('click', () => { soFiles.splice(+b.dataset.rm, 1); soThumbs(); say(''); }));
  $('so-add').disabled = soFiles.length >= MAX_FILES;
}
async function soAddFiles(list) {
  let err = '';
  for (const f of [...(list || [])]) {
    if (soFiles.length >= MAX_FILES) { err = `Maximaal ${MAX_FILES} afbeeldingen.`; break; }
    const mime = (f.type || '').toLowerCase();
    if (!IMG_TYPES.includes(mime)) { err = 'Alleen JPG, PNG, GIF of WebP.'; continue; }
    if (f.size > MAX_FILE) { err = `${f.name} is te groot. Een afbeelding mag maximaal 4 MB zijn.`; continue; }
    try { (await createImageBitmap(f)).close(); } catch { err = `${f.name} kan niet worden gelezen.`; continue; }
    soFiles.push({ file: f, mime });
  }
  soThumbs();
  say(err, !!err);
}

/* -- klaarzetten -- */
function soAsk() {
  const text = $('so-text').value.trim();
  const sel = soSelected();
  const plan = soPlan();
  if (!text) return say('Schrijf eerst een bericht.', true);
  if (!sel.length) return say('Kies minstens één kanaal.', true);
  const long = sel.find((c) => text.length > soNet(c.network).max);
  if (long) return say(`Het bericht is te lang voor ${soNet(long.network).label} (maximaal ${fmtNum(soNet(long.network).max)} tekens).`, true);
  if (sel.some((c) => soNet(c.network).needMedia) && !soFiles.length) return say('Voeg een afbeelding toe. Instagram vraagt daar om.', true);
  let ts = 0;
  if (plan) {
    const at = $('so-when-at').value;
    ts = at ? new Date(at).getTime() : 0;
    if (!ts || ts < Date.now() + 5 * 60000) return say('Kies een tijdstip minstens 5 minuten vanaf nu.', true);
  }
  const names = sel.map((c) => `${c.name} (${soNet(c.network).label})`).join(', ');
  $('so-actions').innerHTML = `<span class="dconf">${plan ? `Inplannen op ${esc(fmtWhen(ts))} voor ` : 'Zo snel mogelijk plaatsen op '}<b>${esc(names)}</b>. Zeker weten? ` +
    `<button type="button" class="btn small primary" id="so-yes">Ja, ${plan ? 'plan in' : 'zet klaar'}</button> <button type="button" class="btn small" id="so-no">Nee</button></span><span class="msg" id="so-msg" role="status"></span>`;
  $('so-no').addEventListener('click', () => soActions());
  $('so-yes').addEventListener('click', () => soSend(text, sel, plan, ts));
}

async function uploadFile(postId, f) {
  const q = new URLSearchParams({ owner: 'social_posts', id: postId, name: f.file.name || '' });
  const res = await fetch(`/api/files?${q}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': f.mime }, body: f.file });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Uploaden niet gelukt (${res.status}).`);
  return { id: data.file.id, name: data.file.name };
}

async function soSend(text, sel, plan, ts) {
  if (soBusy) return;
  soBusy = true;
  $('so-yes').disabled = true;
  $('so-no').disabled = true;
  let rec = null;
  try {
    say('Opslaan…');
    rec = await posts.add({
      text, status: 'wacht', when: plan ? 'plan' : 'now', scheduledAt: plan ? ts : null,
      channels: sel.map((c) => ({ id: c.id, name: c.name, network: c.network })), files: [],
    });
    if (soFiles.length) {
      const files = [];
      for (let i = 0; i < soFiles.length; i++) {
        say(`Afbeelding ${i + 1} van ${soFiles.length} uploaden…`);
        files.push(await uploadFile(rec.id, soFiles[i]));
      }
      rec = await posts.update(rec.id, { files });
    }
    if (soPosts) soPosts.unshift(rec);
    soFiles = [];
    soBusy = false;
    soRenderComposer();
    soActions(plan ? `Klaargezet voor ${fmtWhen(ts)}.` : 'Klaargezet. Het wordt geplaatst zodra de koppeling actief is.');
    soRenderPosts();
  } catch (e) {
    // Half gelukt (bijv. een afbeelding te groot)? Dan het bericht weer weghalen, zodat er niets half klaarstaat.
    if (rec) await posts.remove(rec.id).catch(() => {});
    soBusy = false;
    soActions(e.message || 'Klaarzetten niet gelukt. Probeer het opnieuw.', true);
  }
}

/* -- klaargezette berichten -- */
function soRenderPosts() {
  const box = $('so-posts');
  const head = (n) => `<h2>Klaargezette berichten${n ? ` (${n})` : ''}</h2>`;
  if (soPostsError) { box.innerHTML = head() + `<div class="notice">${esc(soPostsError)}</div>`; return; }
  if (!soPosts) { box.innerHTML = head() + '<div class="empty">Laden…</div>'; return; }
  if (!soPosts.length) { box.innerHTML = head() + '<div class="empty">Er staan nog geen berichten klaar.</div>'; return; }
  box.innerHTML = head(soPosts.length) + soPosts.map((p) => {
    const chs = (p.channels || []).map((c) => `<span class="sotag">${soLogo(c.network, 'xs')}${esc(c.name || '')} <small>${esc(soNet(c.network).label)}</small></span>`).join('');
    const when = p.when === 'plan' && p.scheduledAt ? `Gepland: ${fmtWhen(p.scheduledAt)}` : 'Zo snel mogelijk';
    const files = (p.files || []).map((f) => `<span class="thumb sm"><img src="/api/files?id=${encodeURIComponent(f.id)}" alt="${esc(f.name || 'Afbeelding')}" loading="lazy"></span>`).join('');
    const del = soConfirm === p.id
      ? `<span class="dconf">Zeker weten? <button type="button" class="btn small danger" data-yes="${esc(p.id)}">Ja, verwijderen</button><button type="button" class="btn small" data-no="1">Annuleren</button></span>`
      : `<button type="button" class="btn small" data-del="${esc(p.id)}">Verwijderen</button>`;
    return `<article class="sopost"><div class="sohead"><span class="pill ${p.status === 'wacht' ? 'kp' : 'kn'} inrow">${p.status === 'wacht' ? 'Wacht op koppeling' : esc(p.status || '')}</span>` +
      `<b class="sowhen">${esc(when)}</b></div><div class="ktext">${esc(p.text || '')}</div>` +
      (files ? `<div class="thumbs">${files}</div>` : '') + `<div class="sotags">${chs}</div>` +
      `<div class="dfoot"><span>Klaargezet door ${esc(p.byName || 'onbekend')} op ${esc(fmtStamp(p.at))}</span>${del}</div></article>`;
  }).join('');
}
async function soDelete(id, btn) {
  btn.disabled = true;
  try {
    await posts.remove(id);
    soPosts = soPosts.filter((x) => x.id !== id);
    soConfirm = null;
    soRenderPosts();
  } catch (e) {
    btn.disabled = false;
    btn.closest('.dfoot').insertAdjacentHTML('beforeend', `<span class="msg bad" role="status">${esc(e.message)}</span>`);
  }
}

/* -- laden -- */
async function soLoad() {
  soLoading = true; soError = '';
  soRenderTop();
  const res = await api('/api/social').catch(() => ({ ok: false, data: {} }));
  soLoading = false;
  if (res.ok) {
    const first = !soData;
    soData = res.data;
    soRenderTop();
    if (first) soRenderComposer();
  } else {
    soError = res.data.error || 'De kanalen kunnen nu niet worden geladen. Probeer het later opnieuw.';
    soRenderTop();
  }
}
async function soLoadPosts() {
  soPostsError = '';
  try { soPosts = await posts.list(); } catch (e) { soPostsError = e.message; }
  soRenderPosts();
}

soRenderShell();
$('so-posts').addEventListener('click', (e) => {
  const d = e.target.closest('button[data-del]');
  const y = e.target.closest('button[data-yes]');
  const n = e.target.closest('button[data-no]');
  if (d) { soConfirm = d.dataset.del; soRenderPosts(); } else if (n) { soConfirm = null; soRenderPosts(); } else if (y) soDelete(y.dataset.yes, y);
});
soRenderPosts();
await Promise.all([soLoad(), soLoadPosts()]);
