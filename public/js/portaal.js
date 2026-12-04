// Klantportaal: één dashboard voor alle klanten, opgebouwd uit widgets (zie portal-catalog.js).
// Twee widgets staan altijd aan (Aanvraag doen en de geanonimiseerde Kandidatenbank); beheerders zetten de rest aan of uit
// met "Widgets aanpassen" en vullen daar ook de gegevens van Makcs in. Gegevens komen van /api/portal.
import { setupPage } from './layout.js';
import { api } from './api.js';
import { esc, $, fmtShort, RQ_DISC, rqCls } from './werving.js';
import { WIDGETS, GROUPS, DEFAULT_ON, FIXED_IDS, INFO_FIELDS } from './portal-catalog.js';

await setupPage();

const main = $('main');
const st = { data: null, error: '', view: 'beheer', widgets: [], info: {}, dirty: false, saving: false, flash: '', flashBad: false,
  cand: { q: '', prov: '', emp: '', avail: false, page: 1 }, prefill: null };

/* ---------- hulpjes ---------- */
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoOf(new Date());
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return isoOf(d); };
const daysUntil = (iso) => Math.round((new Date(`${iso}T12:00:00`) - new Date(`${today()}T12:00:00`)) / 864e5);
const num = (n) => Number(n).toLocaleString('nl-NL');
const eur = (n) => Number(n).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');
const big = (v, label) => `<div class="pt-big">${v}</div><div class="pt-lbl">${label}</div>`;
const empty = (t) => `<p class="pt-empty">${esc(t)}</p>`;
const cands = () => st.data.candidates;
const reqs = () => st.data.requests;
const openReqs = () => reqs().filter((r) => r.status === 'Nieuw' || r.status === 'In behandeling');
const availNow = (c) => c.available && c.available <= today();
const availText = (c) => (!c.available ? 'Beschikbaarheid op aanvraag' : availNow(c) ? 'Direct beschikbaar' : `Beschikbaar vanaf ${fmtShort(c.available)}`);
const info = () => st.info || {};
const tel = (v) => String(v || '').replace(/[^\d+]/g, '');
function weekNo(iso) {
  const t = new Date(`${iso}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 3 - ((t.getUTCDay() + 6) % 7));
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - y) / 864e5 - 3 + ((y.getUTCDay() + 6) % 7)) / 7);
}
function countBy(arr, key, n = 8) {
  const m = {};
  for (const x of arr) for (const k of [].concat(key(x)).filter(Boolean)) m[k] = (m[k] || 0) + 1;
  return Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'nl')).slice(0, n);
}
// Horizontale balken; de breedte wordt na het tekenen gezet (inline style mag niet van het veiligheidsbeleid).
function hbars(pairs) {
  if (!pairs.length) return empty('Nog geen gegevens.');
  const max = Math.max(...pairs.map((p) => p[1]));
  return `<ul class="pt-hbars">${pairs.map(([l, v]) => `<li><span class="l">${esc(l)}</span><span class="bar"><i data-w="${Math.round((100 * v) / max)}"></i></span><b>${num(v)}</b></li>`).join('')}</ul>`;
}
function donut(pairs) {
  const total = pairs.reduce((a, b) => a + b[1], 0);
  if (!total) return empty('Nog geen gegevens.');
  const r = 42; const C = 2 * Math.PI * r; let off = 0; let arcs = '';
  pairs.forEach(([, v], i) => { const len = (C * v) / total; arcs += `<circle class="arc s${i % 6}" cx="55" cy="55" r="${r}" fill="none" stroke-width="16" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 55 55)"/>`; off += len; });
  return `<div class="donut"><svg viewBox="0 0 110 110" role="img" aria-label="Cirkeldiagram"><circle class="ring" cx="55" cy="55" r="${r}" fill="none" stroke-width="16"/>${arcs}<text x="55" y="60" text-anchor="middle" font-size="16" font-weight="800" fill="currentColor">${num(total)}</text></svg>` +
    `<div class="legend">${pairs.map(([l, v], i) => `<span class="s${i % 6}"><i></i>${esc(l)}<b>${num(v)}</b></span>`).join('')}</div></div>`;
}

// Nederlandse feestdagen (Pasen volgens de Gregoriaanse rekenregel).
function holidays(year) {
  const a = year % 19; const b = Math.floor(year / 100); const c = year % 100; const d = Math.floor(b / 4); const e = b % 4;
  const f = Math.floor((b + 8) / 25); const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7; const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); const day = ((h + l - 7 * m + 114) % 31) + 1;
  const easter = `${year}-${pad(month)}-${pad(day)}`;
  const kd = new Date(year, 3, 27).getDay() === 0 ? `${year}-04-26` : `${year}-04-27`;
  const list = [[`${year}-01-01`, 'Nieuwjaarsdag'], [addDays(easter, -2), 'Goede Vrijdag'], [easter, 'Eerste Paasdag'], [addDays(easter, 1), 'Tweede Paasdag'],
    [kd, 'Koningsdag'], [addDays(easter, 39), 'Hemelvaartsdag'], [addDays(easter, 49), 'Eerste Pinksterdag'], [addDays(easter, 50), 'Tweede Pinksterdag'],
    [`${year}-12-25`, 'Eerste Kerstdag'], [`${year}-12-26`, 'Tweede Kerstdag']];
  if (year % 5 === 0) list.push([`${year}-05-05`, 'Bevrijdingsdag']);
  return list.sort((x, y) => x[0].localeCompare(y[0]));
}
// Vrije dagen voor het tellen van werkdagen (Goede Vrijdag telt als werkdag).
const offDays = (year) => new Set(holidays(year).filter(([, n]) => n !== 'Goede Vrijdag').map(([d]) => d));
function workdays(from, to) {
  let n = 0; const off = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const y = Number(d.slice(0, 4)); if (!off.has(y)) off.set(y, offDays(y));
    const wd = new Date(`${d}T12:00:00`).getDay();
    if (wd !== 0 && wd !== 6 && !off.get(y).has(d)) n++;
  }
  return n;
}
const monthEnd = (y, m) => isoOf(new Date(y, m + 1, 0));

/* ---------- de widgets ---------- */
// Elke widget: html() geeft de inhoud (of null = niets te tonen voor de klant), mount(el) voegt knoppen en invoer toe.
const R = {
  /* vast */
  aanvraag: { html: aanvraagHtml, mount: aanvraagMount },
  kandidaten: { html: () => '<div class="pt-cand" id="pt-cand"></div>', mount: candMount },

  /* uw aanvragen */
  'my-open': { html: () => big(num(openReqs().length), 'aanvragen lopen nog') },
  'my-list': { html: () => (reqs().length ? `<ul class="pt-list">${reqs().slice(0, 6).map((r) => `<li><span class="grow"><b>${esc(r.disc.join(', ') || 'Aanvraag')}</b><small>${r.count}× · ${esc(r.city)} · start ${esc(fmtShort(r.start))}</small></span><span class="pill ${rqCls(r.status)}">${esc(r.status)}</span></li>`).join('')}</ul>${reqs().length > 6 ? `<p class="pt-more">en nog ${reqs().length - 6} eerdere</p>` : ''}` : empty('U heeft nog geen aanvragen gedaan. Gebruik “Aanvraag doen”.')) },
  'my-status': { html: () => donut(['Nieuw', 'In behandeling', 'Ingevuld', 'Vervallen'].map((s) => [s, reqs().filter((r) => r.status === s).length]).filter((p) => p[1])) },
  'my-people': { html: () => big(num(reqs().reduce((a, r) => a + r.count, 0)), 'vakmensen gevraagd in totaal') },
  'my-filled': { html: () => big(num(reqs().filter((r) => r.status === 'Ingevuld').length), `van de ${num(reqs().length)} aanvragen ingevuld`) },
  'my-last': { html: () => { const r = reqs()[0]; return r ? `<p class="pt-strong">${esc(r.disc.join(', '))}</p><p>${r.count}× in ${esc(r.city)}<br>Start ${esc(fmtShort(r.start))}</p><span class="pill ${rqCls(r.status)}">${esc(r.status)}</span>` : empty('Nog geen aanvragen.'); } },
  'my-disc': { html: () => hbars(countBy(reqs(), (r) => r.disc, 6)) },
  'my-timeline': { html: () => {
    const now = new Date(); const months = [];
    for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push([d.toLocaleDateString('nl-NL', { month: 'short' }), `${d.getFullYear()}-${pad(d.getMonth() + 1)}`]); }
    const pairs = months.map(([l, k]) => [l, reqs().filter((r) => r.at.slice(0, 7) === k).length]);
    return pairs.some((p) => p[1]) ? hbars(pairs) : empty('Nog geen aanvragen in de laatste 6 maanden.');
  } },
  'my-upcoming': { html: () => { const up = reqs().filter((r) => r.start >= today() && r.start <= addDays(today(), 30) && r.status !== 'Vervallen'); return up.length ? `<ul class="pt-list">${up.map((r) => `<li><span class="grow"><b>${esc(r.disc.join(', '))}</b><small>${esc(fmtShort(r.start))} · ${esc(r.city)}</small></span></li>`).join('')}</ul>` : empty('Geen aanvragen die binnen 30 dagen starten.'); } },
  'my-countdown': { html: () => { const r = reqs().filter((x) => x.start >= today() && x.status !== 'Vervallen').sort((a, b) => a.start.localeCompare(b.start))[0]; return r ? big(num(daysUntil(r.start)), `dagen tot de start van ${esc(r.disc.join(', '))}`) : empty('Geen startdatum in het verschiet.'); } },
  'pool-match': { html: () => {
    const want = [...new Set(openReqs().flatMap((r) => r.disc))];
    if (!want.length) return empty('Zodra u een aanvraag doet, ziet u hier hoeveel vakmensen erbij passen.');
    return hbars(want.map((d) => [d, cands().filter((c) => c.title.toLowerCase().includes(d.toLowerCase().split(' ')[0])).length]));
  } },

  /* ons vakmensenbestand */
  'pool-total': { html: () => big(num(cands().length), 'vakmensen in ons bestand') },
  'pool-available': { html: () => big(num(cands().filter(availNow).length), 'direct beschikbaar') },
  'pool-soon': { html: () => big(num(cands().filter((c) => c.available > today() && c.available <= addDays(today(), 30)).length), 'beschikbaar in de komende 30 dagen') },
  'pool-top': { html: () => hbars(countBy(cands(), (c) => (c.title === 'Vakman' ? '' : c.title), 8)) },
  'pool-province': { html: () => hbars(countBy(cands(), (c) => c.province || 'Onbekend', 8)) },
  'pool-employment': { html: () => donut(countBy(cands(), (c) => c.employment || 'Onbekend', 5)) },
  'pool-experience': { html: () => donut([['1–2 jaar', (c) => c.years <= 2], ['3–5 jaar', (c) => c.years >= 3 && c.years <= 5], ['6–10 jaar', (c) => c.years >= 6 && c.years <= 10], ['Meer dan 10 jaar', (c) => c.years > 10]]
    .map(([l, f]) => [l, cands().filter((c) => c.years != null && f(c)).length]).filter((p) => p[1])) },
  'pool-langs': { html: () => hbars(countBy(cands(), (c) => c.langs, 6)) },
  'pool-license': { html: () => big(pct(cands().filter((c) => c.license).length, cands().length), 'heeft een rijbewijs') },
  'pool-transport': { html: () => big(pct(cands().filter((c) => c.car).length, cands().length), 'heeft eigen vervoer (auto)') },
  'pool-new': { html: () => big(num(cands().filter((c) => c.added >= addDays(today(), -30)).length), 'nieuwe vakmensen in de laatste 30 dagen') },
  'pool-spotlight': { html: () => {
    const pool = cands().filter(availNow); const list = pool.length ? pool : cands();
    if (!list.length) return empty('Nog geen vakmensen.');
    const c = list[Number(today().replace(/-/g, '')) % list.length];
    return `<p class="pt-strong">${esc(c.title)}</p><p class="pt-ref">${esc(c.ref)}</p><p>${[c.province, c.years != null ? `${c.years} jaar ervaring` : '', c.employment].filter(Boolean).map(esc).join(' · ')}</p><p class="pt-ok">${esc(availText(c))}</p>` +
      `<button type="button" class="btn small" data-interest="${esc(c.ref)}">Interesse</button>`;
  }, mount: interestMount },
  'pool-search': { html: () => `<label class="pt-field"><span>Functie</span><input type="search" class="pt-ps" list="pt-titles" placeholder="Bijv. timmerman" autocomplete="off"></label><p class="pt-ps-out pt-lbl">Typ een functie.</p>`,
    mount(el) {
      const inp = el.querySelector('.pt-ps'); const out = el.querySelector('.pt-ps-out');
      inp.addEventListener('input', () => {
        const q = inp.value.trim().toLowerCase();
        if (!q) { out.textContent = 'Typ een functie.'; return; }
        const n = cands().filter((c) => c.title.toLowerCase().includes(q)).length;
        out.innerHTML = `<b>${num(n)}</b> vakmensen gevonden. <button type="button" class="link">Bekijk ze</button>`;
        out.querySelector('button').addEventListener('click', () => { st.cand.q = inp.value.trim(); st.cand.page = 1; candMount(); $('pt-cand').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      });
    } },

  /* contact met Makcs */
  contact: { html: () => (info().phone || info().email ? `<ul class="pt-contact">${info().phone ? `<li><span>Telefoon</span><a href="tel:${esc(tel(info().phone))}">${esc(info().phone)}</a></li>` : ''}${info().email ? `<li><span>E-mail</span><a href="mailto:${esc(info().email)}">${esc(info().email)}</a></li>` : ''}</ul>` : null) },
  manager: { html: () => (info().contactName ? `<div class="pt-person"><span class="avatar sm" aria-hidden="true">${esc(info().contactName.charAt(0))}</span><span><b>${esc(info().contactName)}</b>${info().contactPhone ? `<a href="tel:${esc(tel(info().contactPhone))}">${esc(info().contactPhone)}</a>` : ''}${info().contactEmail ? `<a href="mailto:${esc(info().contactEmail)}">${esc(info().contactEmail)}</a>` : ''}</span></div>` : null) },
  call: { html: () => (info().phone ? `<a class="btn primary pt-wide" href="tel:${esc(tel(info().phone))}">Bel ${esc(info().phone)}</a>` : null) },
  whatsapp: { html: () => (info().whatsapp ? `<p>Snel iets vragen? Stuur ons een bericht.</p><a class="btn primary pt-wide" href="https://wa.me/${esc(tel(info().whatsapp).replace(/^\+/, '').replace(/^0/, '31'))}" target="_blank" rel="noopener">WhatsApp ons</a>` : null) },
  mail: { html: () => (info().email ? `<p>Liever mailen? Wij reageren binnen een werkdag.</p><a class="btn pt-wide" href="mailto:${esc(info().email)}?subject=${encodeURIComponent('Vraag via het klantportaal')}">Mail ons</a>` : null) },
  hours: { html: () => (info().hours ? `<p class="pt-pre">${esc(info().hours)}</p>` : null) },
  address: { html: () => (info().address ? `<p class="pt-pre">${esc(info().address)}</p><a class="link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info().address)}" target="_blank" rel="noopener">Route plannen</a>` : null) },
  news: { html: () => (info().news ? `<p class="pt-pre">${esc(info().news)}</p>` : null) },
  social: { html: () => { const l = [['website', 'Website'], ['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram']].filter(([k]) => info()[k]); return l.length ? `<div class="pt-links">${l.map(([k, n]) => `<a class="btn small" href="${esc(info()[k])}" target="_blank" rel="noopener">${n}</a>`).join('')}</div>` : null; } },
  feedback: { html: () => (info().email ? `<label class="pt-field"><span>Uw cijfer voor Makcs</span><select class="pt-fb-score">${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<option>${n}</option>`).join('')}</select></label><label class="pt-field"><span>Tip of opmerking</span><textarea class="pt-fb-text" rows="2" maxlength="1000"></textarea></label><button type="button" class="btn small pt-fb-go">Versturen per e-mail</button>` : null),
    mount(el) {
      const b = el.querySelector('.pt-fb-go'); if (!b) return;
      b.addEventListener('click', () => {
        const body = `Cijfer: ${el.querySelector('.pt-fb-score').value}\n\n${el.querySelector('.pt-fb-text').value}`;
        location.href = `mailto:${info().email}?subject=${encodeURIComponent('Mijn mening over Makcs')}&body=${encodeURIComponent(body)}`;
      });
    } },

  /* zo werken wij */
  how: { html: () => `<ol class="pt-steps"><li><b>Aanvraag</b> U vertelt welke vakman u zoekt, waar en vanaf wanneer.</li><li><b>Zoeken</b> Wij kijken in ons bestand en bellen geschikte vakmensen.</li><li><b>Voorstellen</b> U krijgt binnen korte tijd een voorstel met de beste match.</li><li><b>Aan de slag</b> Wij regelen de papieren; de vakman meldt zich op de bouwplaats.</li><li><b>Contact</b> We bellen na de eerste week hoe het gaat.</li></ol>` },
  faq: { html: () => [['Hoe snel kan iemand beginnen?', 'Vaak al binnen enkele dagen; bij moeilijk vindbare functies duurt het iets langer. U ziet in de kandidatenbank wie direct beschikbaar is.'],
    ['Kan ik een vakman eerst spreken?', 'Ja. Geef het aan in uw aanvraag, dan plannen we een kennismaking.'],
    ['Wat als het niet klikt?', 'Laat het ons weten. We zoeken dan zo snel mogelijk een vervanger.'],
    ['Waarom zie ik geen namen?', 'Om de privacy van onze vakmensen te beschermen. Toont u interesse, dan nemen wij contact met u op.']]
    .map(([q, a]) => `<details class="pt-faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('') },
  'zzp-info': { html: () => '<div class="pt-two"><div><p class="pt-strong">ZZP</p><p>Zelfstandig ondernemer met eigen KvK-inschrijving. U betaalt een uurtarief; geschikt voor projecten en pieken.</p></div><div><p class="pt-strong">Uitzenden / loondienst</p><p>De vakman is in dienst via Makcs. Wij regelen loon, verzekeringen en administratie; u betaalt een tarief per uur.</p></div></div><p class="pt-lbl">Twijfelt u? Kies “Maakt niet uit” in uw aanvraag, dan adviseren wij.</p>' },
  tips: { html: () => '<ul class="pt-bullets"><li>Noem de functie zo precies mogelijk.</li><li>Geef aan welke certificaten nodig zijn (VCA, BHV …).</li><li>Vermeld de werktijden en of eigen vervoer nodig is.</li><li>Hoe eerder u aanvraagt, hoe meer keuze.</li></ul>' },
  safety: { html: () => '<p>Veiligheid gaat voor. Onze vakmensen werken volgens de afspraken op uw bouwplaats. Is VCA verplicht? Zet het in uw aanvraag, dan sturen we alleen vakmensen met een geldig diploma.</p>' },
  checklist: { html: () => '<ul class="pt-checks"><li>Geldig identiteitsbewijs</li><li>Werkvergunning (indien nodig)</li><li>VCA-diploma</li><li>KvK-inschrijving (bij ZZP)</li><li>Verzekeringen (bij ZZP)</li></ul>' },

  /* planning */
  today: { html: () => { const d = new Date(); return big(d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }), `week ${weekNo(today())} · ${d.getFullYear()}`); } },
  holidays: { html: () => { const y = new Date().getFullYear(); const next = [...holidays(y), ...holidays(y + 1)].filter(([d]) => d >= today()).slice(0, 5); return `<ul class="pt-list">${next.map(([d, n]) => `<li><span class="grow"><b>${esc(n)}</b><small>${esc(new Date(`${d}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</small></span></li>`).join('')}</ul>`; } },
  workdays: { html: () => {
    const d = new Date(); const y = d.getFullYear(); const m = d.getMonth();
    const n1 = workdays(isoOf(new Date(y, m, 1)), monthEnd(y, m)); const n2 = workdays(isoOf(new Date(y, m + 1, 1)), isoOf(new Date(y, m + 2, 0)));
    const name = (k) => new Date(y, m + k, 1).toLocaleDateString('nl-NL', { month: 'long' });
    return `<ul class="pt-contact"><li><span>${esc(name(0))}</span><b>${n1} werkdagen</b></li><li><span>${esc(name(1))}</span><b>${n2} werkdagen</b></li></ul><p class="pt-lbl">Zonder weekenden en feestdagen.</p>`;
  } },
  week: { html: () => {
    const t = today(); const mon = addDays(t, -((new Date(`${t}T12:00:00`).getDay() + 6) % 7));
    const hol = new Map([...holidays(Number(mon.slice(0, 4))), ...holidays(Number(mon.slice(0, 4)) + 1)]);
    return `<div class="pt-week">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const d = addDays(mon, i); const dt = new Date(`${d}T12:00:00`);
      return `<div class="pt-day${d === t ? ' now' : ''}${i > 4 || hol.has(d) ? ' off' : ''}"><span>${esc(dt.toLocaleDateString('nl-NL', { weekday: 'short' }))}</span><b>${dt.getDate()}</b>${hol.has(d) ? `<small>${esc(hol.get(d))}</small>` : ''}</div>`; }).join('')}</div><p class="pt-lbl">Week ${weekNo(t)}</p>`;
  } },

  /* rekenhulpen */
  'calc-cost': { html: () => calcHtml([['Uren per week', 40], ['Tarief per uur (€)', 45], ['Aantal weken', 4], ['Aantal vakmensen', 1]]) + '<p class="pt-calc-out"></p><p class="pt-lbl">Indicatie, exclusief btw.</p>',
    mount: (el) => calcMount(el, ([h, r, w, p]) => `Totaal <b>${eur(h * r * w * p)}</b>`) },
  'calc-hours': { html: () => '<div class="pt-calc"><label class="pt-field"><span>Begin</span><input type="time" value="07:00"></label><label class="pt-field"><span>Eind</span><input type="time" value="16:00"></label><label class="pt-field"><span>Pauze (min)</span><input type="number" min="0" max="240" value="30"></label></div><p class="pt-calc-out"></p>',
    mount(el) {
      const ins = [...el.querySelectorAll('input')]; const out = el.querySelector('.pt-calc-out');
      const go = () => { const [b, e] = ins.slice(0, 2).map((i) => { const [h, m] = i.value.split(':').map(Number); return h * 60 + m; }); let min = e - b; if (min < 0) min += 1440; min -= Number(ins[2].value) || 0;
        out.innerHTML = Number.isFinite(min) && min > 0 ? `Gewerkt: <b>${Math.floor(min / 60)} uur${min % 60 ? ` en ${min % 60} min` : ''}</b>` : 'Controleer de tijden.'; };
      ins.forEach((i) => i.addEventListener('input', go)); go();
    } },
  'calc-team': { html: () => calcHtml([['Aantal vakmensen', 3], ['Aantal weken', 6], ['Uren per week', 40]]) + '<p class="pt-calc-out"></p>',
    mount: (el) => calcMount(el, ([p, w, h]) => `<b>${num(p * w * h)}</b> manuren`) },
  'calc-days': { html: () => `<div class="pt-calc"><label class="pt-field"><span>Van</span><input type="date" value="${today()}"></label><label class="pt-field"><span>Tot en met</span><input type="date" value="${addDays(today(), 27)}"></label></div><p class="pt-calc-out"></p>`,
    mount(el) {
      const [a, b] = el.querySelectorAll('input'); const out = el.querySelector('.pt-calc-out');
      const go = () => { out.innerHTML = a.value && b.value && b.value >= a.value && daysUntil(b.value) - daysUntil(a.value) < 3700 ? `<b>${workdays(a.value, b.value)}</b> werkdagen (zonder feestdagen)` : 'Kies een geldige periode.'; };
      a.addEventListener('input', go); b.addEventListener('input', go); go();
    } },
};

function calcHtml(fields) {
  return `<div class="pt-calc">${fields.map(([l, v]) => `<label class="pt-field"><span>${esc(l)}</span><input type="number" min="0" step="any" value="${v}"></label>`).join('')}</div>`;
}
function calcMount(el, fn) {
  const ins = [...el.querySelectorAll('input')]; const out = el.querySelector('.pt-calc-out');
  const go = () => { const v = ins.map((i) => Math.max(0, Number(i.value) || 0)); out.innerHTML = fn(v); };
  ins.forEach((i) => i.addEventListener('input', go)); go();
}
function interestMount(el) {
  for (const b of el.querySelectorAll('[data-interest]')) b.addEventListener('click', () => interest(b.dataset.interest));
}

/* ---------- Kandidatenbank (geanonimiseerd) ---------- */
const PER_PAGE = 12;
function candFiltered() {
  const f = st.cand; const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return cands().filter((c) => (!f.prov || c.province === f.prov) && (!f.emp || c.employment === f.emp) && (!f.avail || availNow(c))
    && words.every((w) => `${c.title} ${c.ref} ${c.langs.join(' ')}`.toLowerCase().includes(w)));
}
function candMount() {
  const box = $('pt-cand'); if (!box) return;
  const f = st.cand; const provs = [...new Set(cands().map((c) => c.province).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl'));
  const emps = [...new Set(cands().map((c) => c.employment).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl'));
  const list = candFiltered(); const pages = Math.max(1, Math.ceil(list.length / PER_PAGE)); f.page = Math.min(f.page, pages);
  const shown = list.slice((f.page - 1) * PER_PAGE, f.page * PER_PAGE);
  box.innerHTML = '<p class="pt-lbl">Om de privacy van onze vakmensen te beschermen ziet u geen namen of contactgegevens. Klik op <b>Interesse</b>, dan nemen wij contact met u op.</p>' +
    '<div class="pt-filters">' +
      `<input type="search" id="pc-q" placeholder="Zoek op functie of taal…" value="${esc(f.q)}" aria-label="Zoeken" list="pt-titles" autocomplete="off">` +
      `<select id="pc-prov" aria-label="Provincie"><option value="">Alle provincies</option>${provs.map((p) => `<option${p === f.prov ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select>` +
      `<select id="pc-emp" aria-label="Soort"><option value="">ZZP en loondienst</option>${emps.map((p) => `<option${p === f.emp ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select>` +
      `<label class="check"><input type="checkbox" id="pc-av"${f.avail ? ' checked' : ''}> Direct beschikbaar</label>` +
    `</div><p class="pt-count">${num(list.length)} ${list.length === 1 ? 'vakman' : 'vakmensen'}</p>` +
    (shown.length ? `<div class="pt-cards">${shown.map((c) => `<article class="pt-card"><div class="pt-card-top"><b>${esc(c.title)}</b><span class="pt-ref">${esc(c.ref)}</span></div>` +
      `<ul class="pt-facts">${c.province ? `<li>${esc(c.province)}</li>` : ''}${c.years != null ? `<li>${c.years} jaar ervaring</li>` : ''}${c.employment ? `<li>${esc(c.employment)}</li>` : ''}${c.langs.length ? `<li>${esc(c.langs.join(', '))}</li>` : ''}${c.license ? '<li>Rijbewijs</li>' : ''}${c.car ? '<li>Eigen auto</li>' : ''}</ul>` +
      `<div class="pt-card-foot"><span class="${availNow(c) ? 'pt-ok' : 'pt-lbl'}">${esc(availText(c))}</span><button type="button" class="btn small" data-interest="${esc(c.ref)}">Interesse</button></div></article>`).join('')}</div>`
      : empty('Geen vakmensen gevonden met deze filters.')) +
    (pages > 1 ? `<div class="pager"><span class="pinfo">Pagina ${f.page} van ${pages}</span><span class="pbtns"><button type="button" class="pbtn" data-p="${f.page - 1}" ${f.page === 1 ? 'disabled' : ''} aria-label="Vorige">‹</button><button type="button" class="pbtn" data-p="${f.page + 1}" ${f.page === pages ? 'disabled' : ''} aria-label="Volgende">›</button></span></div>` : '');
  const q = $('pc-q');
  q.addEventListener('input', () => { f.q = q.value; f.page = 1; trackSearch(); const pos = q.selectionStart; candMount(); const n = $('pc-q'); n.focus(); n.setSelectionRange(pos, pos); });
  $('pc-prov').addEventListener('change', (e) => { f.prov = e.target.value; f.page = 1; candMount(); });
  $('pc-emp').addEventListener('change', (e) => { f.emp = e.target.value; f.page = 1; candMount(); });
  $('pc-av').addEventListener('change', (e) => { f.avail = e.target.checked; f.page = 1; candMount(); });
  for (const b of box.querySelectorAll('.pbtn')) b.addEventListener('click', () => { if (b.disabled) return; f.page = Number(b.dataset.p); candMount(); box.scrollIntoView({ block: 'start' }); });
  interestMount(box);
}
function interest(ref) {
  const c = cands().find((x) => x.ref === ref); if (!c) return;
  track('interest', ref);
  st.prefill = { disc: c.title, candidate: c.ref };
  const w = main.querySelector('[data-w="aanvraag"]');
  if (w) { w.querySelector('.pt-body').innerHTML = aanvraagHtml(); aanvraagMount(w); w.scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => $('pa-company')?.focus(), 400); }
}

/* ---------- Aanvraag doen ---------- */
function lastCompany() {
  try { const v = localStorage.getItem('makcs-portal-company'); if (v) return v; } catch { /* geen opslag */ }
  return reqs()[0]?.company || '';
}
function aanvraagHtml() {
  const p = st.prefill || {};
  return (p.candidate ? `<p class="pt-chip">Interesse in kandidaat <b>${esc(p.candidate)}</b> (${esc(p.disc)}) <button type="button" class="link" id="pa-clear">Weghalen</button></p>` : '') +
    '<form class="pt-form" id="pa-form" novalidate>' +
      `<label class="pt-field"><span>Bedrijf *</span><input type="text" id="pa-company" maxlength="120" value="${esc(lastCompany())}" autocomplete="organization"></label>` +
      `<label class="pt-field"><span>Uw naam</span><input type="text" id="pa-contact" maxlength="80" value="${esc(st.data.me.name)}" autocomplete="name"></label>` +
      '<label class="pt-field"><span>Telefoon</span><input type="tel" id="pa-phone" maxlength="30" autocomplete="tel"></label>' +
      `<label class="pt-field"><span>Welke vakman? *</span><input type="text" id="pa-disc" maxlength="80" list="pt-disc" value="${esc(p.disc || '')}" placeholder="Bijv. Timmerman" autocomplete="off"></label>` +
      '<label class="pt-field"><span>Aantal *</span><input type="number" id="pa-count" min="1" max="99" value="1"></label>' +
      '<label class="pt-field"><span>Plaats van het werk *</span><input type="text" id="pa-city" maxlength="80"></label>' +
      '<label class="pt-field"><span>Soort</span><select id="pa-kind"><option value="">Maakt niet uit</option><option value="zzp">ZZP</option><option value="loondienst">Uitzenden / loondienst</option></select></label>' +
      `<label class="pt-field"><span>Gewenste start *</span><input type="date" id="pa-start" min="${today()}"></label>` +
      '<label class="pt-field"><span>Tot (optioneel)</span><input type="date" id="pa-end"></label>' +
      '<label class="pt-field pt-full"><span>Toelichting</span><textarea id="pa-about" rows="3" maxlength="2000" placeholder="Werkzaamheden, certificaten (VCA), werktijden, eigen vervoer…"></textarea></label>' +
      '<div class="pt-full pt-form-foot"><button type="submit" class="btn primary" id="pa-go">Aanvraag versturen</button><span class="pt-msg" id="pa-msg" role="status"></span></div>' +
    '</form>';
}
function aanvraagMount(el) {
  const form = el.querySelector('#pa-form'); if (!form) return;
  el.querySelector('#pa-clear')?.addEventListener('click', () => { st.prefill = null; el.querySelector('.pt-body').innerHTML = aanvraagHtml(); aanvraagMount(el); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (id) => $(id).value.trim(); const msg = $('pa-msg'); const go = $('pa-go');
    const bad = (t, id) => { msg.className = 'pt-msg bad'; msg.textContent = t; $(id).focus(); };
    if (!v('pa-company')) return bad('Vul de naam van uw bedrijf in.', 'pa-company');
    if (!v('pa-disc')) return bad('Welke vakman zoekt u?', 'pa-disc');
    const count = Number(v('pa-count'));
    if (!(Number.isInteger(count) && count >= 1 && count <= 99)) return bad('Het aantal moet tussen 1 en 99 liggen.', 'pa-count');
    if (!v('pa-city')) return bad('Vul de plaats van het werk in.', 'pa-city');
    if (!v('pa-start')) return bad('Kies een gewenste startdatum.', 'pa-start');
    if (v('pa-end') && v('pa-end') < v('pa-start')) return bad('De einddatum ligt vóór de start.', 'pa-end');
    if (st.data.me.admin) { msg.className = 'pt-msg'; msg.textContent = 'Dit is een voorbeeld: als beheerder verstuur je hier geen aanvraag.'; return; }
    go.disabled = true; msg.className = 'pt-msg'; msg.textContent = 'Versturen…';
    const body = { action: 'request', company: v('pa-company'), contact: v('pa-contact'), phone: v('pa-phone'), disc: v('pa-disc'), count, city: v('pa-city'),
      kind: v('pa-kind'), start: v('pa-start'), end: v('pa-end'), about: v('pa-about'), candidate: st.prefill?.candidate || '' };
    const { ok, data } = await api('/api/portal', body).catch(() => ({ ok: false, data: {} }));
    go.disabled = false;
    if (!ok) { msg.className = 'pt-msg bad'; msg.textContent = data.error || 'Versturen lukt nu niet. Probeer het opnieuw.'; return; }
    try { localStorage.setItem('makcs-portal-company', body.company); } catch { /* geen opslag */ }
    st.data.requests = data.requests; st.prefill = null;
    st.flash = 'Bedankt! Uw aanvraag is verstuurd. Wij nemen zo snel mogelijk contact met u op.'; st.flashBad = false;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}


/* ---------- iconen per groep (lijnicoontjes, zelfde stijl als de startpagina) ---------- */
const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  aanvraag: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  kandidaten: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 14.2a5 5 0 0 1 6 4.8"/>'),
  'Uw aanvragen': svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  'Ons vakmensenbestand': svg('<path d="M3 21V9l9-6 9 6v12"/><path d="M9 21v-6h6v6"/>'),
  'Contact met Makcs': svg('<path d="M4 4h16v12H8l-4 4z"/>'),
  'Zo werken wij': svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 2"/>'),
  Planning: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>'),
  Rekenhulpen: svg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2M14 11h2M8 15h2M14 15h2"/>'),
};
const iconOf = (w) => ICONS[w.id] || ICONS[w.group] || ICONS['Uw aanvragen'];
const DAYPART = () => { const h = new Date().getHours(); return h < 6 ? 'Goedenacht' : h < 12 ? 'Goedemorgen' : h < 18 ? 'Goedemiddag' : 'Goedenavond'; };

/* ---------- bijhouden wat klanten zoeken en waar ze interesse in hebben (voor het beheer-inzicht) ---------- */
const track = (kind, value, hits) => {
  if (st.data?.me?.admin) return; // het voorbeeld van een beheerder telt niet mee
  api('/api/portal', { action: 'track', kind, value, hits }).catch(() => {});
};
let searchTimer = 0;
const trackSearch = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { const q = st.cand.q.trim(); if (q.length >= 3) track('search', q, candFiltered().length); }, 1500);
};

/* ---------- tekenen ---------- */
function widgetHtml(w) {
  const r = R[w.id]; let body = r ? r.html() : null;
  if (body == null) {
    if (!st.data.me.admin || st.view === 'voorbeeld') return '';
    body = '<p class="pt-empty">Nog niet ingevuld. Vul dit in bij <b>Widgets aanpassen → Gegevens van Makcs</b>. Klanten zien deze widget pas als hij is ingevuld.</p>';
  }
  return `<section class="pt-w pt-${w.size}${w.fixed ? ' fixed' : ''}" data-w="${w.id}"><div class="pt-in"><h2><span class="ph-icon">${iconOf(w)}</span>${esc(w.title)}</h2><div class="pt-body">${body}</div></div></section>`;
}
function render() {
  if (st.error) { main.innerHTML = `<div class="titlebar"><h1>Klantportaal</h1></div><p class="notice">${esc(st.error)}</p>`; return; }
  if (!st.data) { main.innerHTML = '<div class="titlebar"><h1>Klantportaal</h1></div><p class="lead">Laden…</p>'; return; }
  const me = st.data.me;
  if (me.admin && st.view !== 'voorbeeld') { renderBeheer(); return; }
  const first = me.admin ? '' : me.name.split(' ')[0];
  const nOpen = openReqs().length; const nNow = cands().filter(availNow).length;
  const chips = [`${num(cands().length)} vakmensen in ons bestand`, `${num(nNow)} direct beschikbaar`,
    nOpen ? `${nOpen} ${nOpen === 1 ? 'aanvraag loopt' : 'aanvragen lopen'}` : 'Geen lopende aanvragen'];
  main.innerHTML = (me.admin ? viewBar('Voorbeeld: zo ziet elke klant het portaal. Wijzigingen die je nog niet hebt opgeslagen, zie je hier ook al.') : '') +
    '<header class="hero pt-hero"><div class="hero-text">' +
      `<p class="hero-date">${esc(dateText())}</p>` +
      `<h1>${DAYPART()}${first ? `, ${esc(first)}` : ''}</h1>` +
      '<p class="hero-lead">Welkom in uw klantportaal. Bekijk onze vakmensen en vraag direct personeel aan.</p>' +
      `<ul class="hero-chips">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` +
    '</div><img class="hero-logo" src="/img/logo.png" alt="" width="93" height="96" /></header>' +
    (st.flash ? `<p class="pt-flash${st.flashBad ? ' bad' : ''}" role="status">${esc(st.flash)}</p>` : '') +
    '<div class="pt-grid" id="pt-grid"></div>' +
    `<datalist id="pt-disc">${RQ_DISC.map((d) => `<option value="${esc(d)}">`).join('')}</datalist>` +
    `<datalist id="pt-titles">${[...new Set(cands().map((c) => c.title))].sort((a, b) => a.localeCompare(b, 'nl')).map((d) => `<option value="${esc(d)}">`).join('')}</datalist>`;
  drawGrid();
  if (me.admin) viewBarMount();
}

const dateText = () => { const t = new Date().toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1); };

/* ---------- beheerders: eigen weergave (beheer) en een voorbeeld van wat de klant ziet ---------- */
function viewBar(hint) {
  const v = st.view === 'voorbeeld' ? 'voorbeeld' : 'beheer';
  return `<div class="pt-viewbar"><div class="rpseg" role="group" aria-label="Weergave">` +
    `<button type="button" data-view="beheer" aria-pressed="${v === 'beheer'}">Beheer</button>` +
    `<button type="button" data-view="voorbeeld" aria-pressed="${v === 'voorbeeld'}">Voorbeeld klant</button></div>` +
    `<p class="pt-viewhint">${esc(hint)}</p></div>`;
}
function viewBarMount() {
  for (const b of main.querySelectorAll('.pt-viewbar [data-view]')) b.addEventListener('click', () => {
    if (st.view === b.dataset.view) return;
    st.view = b.dataset.view; st.flash = ''; st.drawn = false; render(); window.scrollTo({ top: 0 });
  });
}
// "vandaag 10:31", "gisteren", "3 dagen geleden", "nog nooit"
function seenText(a) {
  const t = a.lastSeen || a.lastLogin;
  if (!t) return a.active ? 'nog niet in het portaal geweest' : 'nog niet ingelogd';
  const d = new Date(t); const days = daysUntil(isoOf(d)) * -1;
  const hm = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  return `laatst gezien ${days === 0 ? `vandaag ${hm}` : days === 1 ? `gisteren ${hm}` : days < 30 ? `${days} dagen geleden` : fmtShort(isoOf(d))}`;
}

// Inzicht: hoe klanten het portaal gebruiken (laatste 30 dagen; zoeken en interesse over 90 dagen).
function insightHtml(ins) {
  if (!ins) return '';
  const icon = (k) => `<span class="ph-icon">${ICONS[k]}</span>`;
  const tile = (n, l) => `<div class="pt-tile"><div class="pt-big">${num(n)}</div><div class="pt-lbl">${l}</div></div>`;
  const tot = ins.totals;
  const maxW = Math.max(1, ...ins.visitWeeks.map((w) => w.n));
  const weeks = `<div class="pt-vbars">${ins.visitWeeks.map((w, i) => `<div class="pt-vbar${i === ins.visitWeeks.length - 1 ? ' now' : ''}"><b>${w.n || ''}</b><span class="col"><i data-h="${Math.round((100 * w.n) / maxW)}"></i></span><small>wk ${weekNo(w.week)}</small></div>`).join('')}</div>`;
  const found = ins.searches.filter((x) => x.found > 0).slice(0, 8);
  const missing = ins.searches.filter((x) => x.found === 0).slice(0, 10);
  const searches = (found.length ? hbars(found.map((x) => [x.q, x.n])) : empty('Nog geen zoekopdrachten van klanten.')) +
    (missing.length ? `<p class="pt-sub">Niets gevonden, kans voor werving:</p><ul class="pt-miss">${missing.map((x) => `<li title="${x.users} ${x.users === 1 ? 'klant' : 'klanten'}">${esc(x.q)} <b>${x.n}×</b></li>`).join('')}</ul>` : '');
  const interest = ins.interest.length
    ? `<ul class="pt-list">${ins.interest.map((x) => `<li><span class="grow">${x.id
      ? `<a class="pt-strong" href="werving-kandidaten.html#kandidaat=${encodeURIComponent(x.id)}">${esc(x.name || x.title || x.ref)}</a>`
      : `<b>${esc(x.ref)}</b>`}<small>${esc([x.title, x.ref, x.id ? '' : 'niet meer in het bestand'].filter(Boolean).join(' · '))}</small></span><span class="pill pt-hot">${x.n}×${x.users > 1 ? ` · ${x.users} klanten` : ''}</span></li>`).join('')}</ul>`
    : empty('Nog niemand heeft op Interesse geklikt.');
  const panel = (k, title, body, extra = '') => `<section class="pt-w pt-panel${extra}"><div class="pt-in"><h2>${icon(k)}${esc(title)}</h2><div class="pt-body">${body}</div></div></section>`;
  return '<h2 class="pt-section">Inzicht <small>hoe klanten het portaal gebruiken</small></h2>' +
    `<div class="pt-tiles">${tile(tot.visits, 'bezoeken (30 dagen)')}${tile(tot.searches, 'zoekopdrachten (30 dagen)')}${tile(tot.interest, 'keer op Interesse geklikt')}${tile(tot.requests, 'aanvragen (30 dagen)')}</div>` +
    '<div class="pt-admin">' +
      panel('Planning', 'Bezoeken per week', weeks) +
      panel('kandidaten', 'Meeste interesse (90 dagen)', interest) +
      panel('Ons vakmensenbestand', 'Gezocht door klanten (90 dagen)', searches, ' pt-wide2') +
    '</div>';
}

function renderBeheer() {
  const ov = st.data.overview || { accounts: [], requests: [] };
  const pr = ov.requests; const fresh = pr.filter((r) => r.status === 'Nieuw').length;
  const month = today().slice(0, 7); const thisMonth = pr.filter((r) => r.at.slice(0, 7) === month).length;
  const active = ov.accounts.filter((a) => a.active).length;
  const chips = [`${st.widgets.length} van ${WIDGETS.length} widgets aan`, `${ov.accounts.length} ${ov.accounts.length === 1 ? 'klantaccount' : 'klantaccounts'}`,
    `${fresh} ${fresh === 1 ? 'nieuwe aanvraag' : 'nieuwe aanvragen'}`, `${thisMonth} via het portaal deze maand`];
  const reqList = pr.length
    ? `<ul class="pt-list">${pr.slice(0, 8).map((r) => `<li><span class="grow"><b>${esc(r.company || 'Onbekend bedrijf')}</b><small>${esc(r.disc.join(', ') || 'Aanvraag')} · ${r.count}× · ${esc(r.city)} · start ${esc(fmtShort(r.start))}${r.contact ? ` · ${esc(r.contact)}` : ''}</small></span><span class="pill ${rqCls(r.status)}">${esc(r.status)}</span></li>`).join('')}</ul>` +
      (pr.length > 8 ? `<p class="pt-more">en nog ${pr.length - 8} eerdere</p>` : '')
    : empty('Nog geen aanvragen via het portaal. Zodra een klant iets aanvraagt, zie je het hier en bij Verkoop → Aanvragen.');
  const accList = ov.accounts.length
    ? `<ul class="pt-list">${[...ov.accounts].sort((a, b) => (b.lastSeen || b.lastLogin || '').localeCompare(a.lastSeen || a.lastLogin || '')).slice(0, 8).map((a) => `<li><span class="grow"><b>${esc(a.name)}</b><small>${esc(a.email || 'geen e-mail')} · ${esc(seenText(a))}${a.visits ? ` · ${a.visits}× bezocht in 30 dagen` : ''}</small></span><span class="pill ${a.active ? 'kk' : 'kp'}">${a.active ? 'Actief' : 'Uitgenodigd'}</span></li>`).join('')}</ul>` +
      (ov.accounts.length > 8 ? `<p class="pt-more">en nog ${ov.accounts.length - 8}</p>` : '')
    : empty('Nog geen klantaccounts. Nodig een klant uit bij Gebruikers, met de rol Klant.');
  const panel = (icon, title, body, link) => `<section class="pt-w pt-panel"><div class="pt-in"><h2><span class="ph-icon">${icon}</span>${esc(title)}</h2><div class="pt-body">${body}</div>${link}</div></section>`;
  main.innerHTML = viewBar('Hier stel je het portaal in. Klanten zien dit scherm niet; met “Voorbeeld klant” zie je wat zij zien.') +
    '<header class="hero pt-hero"><div class="hero-text">' +
      `<p class="hero-date">${esc(dateText())}</p><h1>Klantportaal beheren</h1>` +
      '<p class="hero-lead">Bepaal welke widgets klanten zien en vul de gegevens van Makcs in. Alle klanten zien hetzelfde portaal.</p>' +
      `<ul class="hero-chips">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` +
    '</div><img class="hero-logo" src="/img/logo.png" alt="" width="93" height="96" /></header>' +
    (st.flash ? `<p class="pt-flash${st.flashBad ? ' bad' : ''}" role="status">${esc(st.flash)}</p>` : '') +
    '<div class="pt-admin">' +
      panel(ICONS['Uw aanvragen'], 'Aanvragen via het portaal', reqList, '<a class="link pt-panel-link" href="verkoop-aanvragen.html">Alle aanvragen bekijken →</a>') +
      panel(ICONS.kandidaten, `Klantaccounts${ov.accounts.length ? ` (${active} actief)` : ''}`, accList, '<a class="link pt-panel-link" href="beheer.html">Klant uitnodigen →</a>') +
    '</div>' + insightHtml(ov.insight) + editorHtml();
  for (const i of main.querySelectorAll('i[data-w]')) i.style.width = `${i.dataset.w}%`;
  for (const i of main.querySelectorAll('i[data-h]')) i.style.height = `${i.dataset.h}%`;
  viewBarMount(); editorMount();
}

function drawGrid() {
  const grid = $('pt-grid'); if (!grid) return;
  const on = new Set(st.widgets);
  grid.classList.toggle('still', Boolean(st.drawn)); // alleen de eerste keer invliegen
  st.drawn = true;
  grid.innerHTML = WIDGETS.filter((w) => on.has(w.id)).map(widgetHtml).join('');
  for (const el of grid.querySelectorAll('.pt-w')) R[el.dataset.w]?.mount?.(el);
  for (const i of grid.querySelectorAll('i[data-w]')) i.style.width = `${i.dataset.w}%`;
  watchFit(grid);
}

/* ---------- passende indeling ----------
   Welke widgets er ook aan staan, alles sluit altijd netjes aan, zonder gaten:
   - elke widget krijgt de hoogte van zijn inhoud (rijen van 4px);
   - van boven naar beneden: de eerstvolgende widget die past komt in de laagste kolom;
   - past er niets, dan wordt de widget erboven langer (of, als dat niet kan, de buurwidget breder);
   - een widget over de hele breedte (kandidatenbank) komt pas als alles erboven gelijk loopt;
   - onderaan worden alle kolommen even lang gemaakt. */
const UNIT = 4; // px per rij (zie .pt-grid in style.css)
const SPAN = { s: 1, m: 2, l: 99 };
let fitObs = null; let fitQueued = false;
const expected = new WeakMap(); // hoogte na het indelen: verandert die niet, dan niet opnieuw indelen
function watchFit(grid) {
  fitObs?.disconnect();
  fitObs = new ResizeObserver((entries) => {
    if (entries.some((e) => expected.get(e.target) !== e.target.offsetHeight)) queueFit(grid);
  });
  for (const el of grid.querySelectorAll('.pt-in')) fitObs.observe(el);
  queueFit(grid);
}
function queueFit(grid) {
  if (fitQueued) return; fitQueued = true;
  requestAnimationFrame(() => { fitQueued = false; fit(grid); });
}
addEventListener('resize', () => { const g = $('pt-grid'); if (g) queueFit(g); });

function fit(grid) {
  const els = [...grid.querySelectorAll('.pt-w')];
  if (!els.length) return;
  const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  // 1. meten op de eigen breedte
  for (const el of els) {
    const w = Math.min(cols, SPAN[[...el.classList].find((c) => /^pt-[sml]$/.test(c))?.slice(3)] || 1);
    el.style.gridColumn = `span ${w}`; el.style.gridRow = 'auto'; el.dataset.span = w;
  }
  const items = els.map((el) => {
    const cs = getComputedStyle(el);
    const px = el.querySelector('.pt-in').offsetHeight + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) +
      parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.marginBottom);
    return { el, w: Number(el.dataset.span), rows: Math.max(1, Math.ceil(px / UNIT)) };
  });
  // 2. inpakken
  const h = Array(cols).fill(0); const last = Array(cols).fill(null); const placed = [];
  const stack = Array.from({ length: cols }, () => []);
  const put = (it, c, top) => {
    Object.assign(it, { c, top, bottom: top + it.rows }); placed.push(it);
    for (let i = c; i < c + it.w; i++) { h[i] = it.bottom; last[i] = it; stack[i].push(it); }
  };
  // langer maken; staan er in deze kolom meer smalle widgets onder elkaar, dan verdelen we de extra ruimte over hen allemaal
  const grow = (it, to) => {
    if (it.w === 1) {
      const st3 = stack[it.c]; let k = st3.length;
      while (k > 0 && st3[k - 1].w === 1) k--;
      const run = st3.slice(k);
      if (run.length > 1) {
        const extra = to - it.bottom; let y = run[0].top;
        run.forEach((r, i) => { const add = Math.floor(extra / run.length) + (i < extra % run.length ? 1 : 0); const len = r.bottom - r.top + add; r.top = y; r.bottom = y + len; y = r.bottom; });
        h[it.c] = to; return;
      }
    }
    it.bottom = to; for (let i = it.c; i < it.c + it.w; i++) h[i] = to;
  };
  // de laagste kolom ophogen tot het volgende niveau; false als dat niet lukt
  const raise = () => {
    const low = Math.min(...h); const next = Math.min(...h.filter((x) => x > low));
    if (!Number.isFinite(next)) return false;
    let done = false;
    for (let c = 0; c < cols; c++) {
      if (h[c] !== low) continue;
      const it = last[c];
      if (it && [...Array(it.w).keys()].every((i) => h[it.c + i] === low)) { grow(it, next); done = true; continue; }
      if (!it && placed.length === 0) continue;
      // de widget erboven loopt ook door in een hogere kolom: dan de buurwidget breder maken
      const nb = [last[c - 1], last[c + 1]].find((n) => n && n.top === low && (n.c === c + 1 || n.c + n.w === c));
      if (nb) { if (nb.c === c + 1) nb.c = c; nb.w += 1; h[c] = nb.bottom; last[c] = nb; done = true; continue; }
      h[c] = next; done = true; // laatste uitweg: een klein gat (komt in de praktijk niet voor)
    }
    return done;
  };
  const level = () => { for (let n = 0; n < 200 && Math.max(...h) !== Math.min(...h); n++) if (!raise()) break; };
  const queue = [...items]; let limit = null;
  while (queue.length) {
    const barrier = queue.findIndex((it) => it.w >= cols);
    let avail = barrier === -1 ? queue : queue.slice(0, barrier);
    const low = Math.min(...h); const c = h.indexOf(low); const high = Math.max(...h);
    if (!avail.length) {
      // vóór een brede widget: eerst het gat ernaast vullen met kleinere widgets van verderop, zolang die niet ver uitsteken
      if (limit === null) limit = high; // de hoogste kolom op het moment dat de brede widget aan de beurt is
      avail = queue.filter((x) => x.w < cols && low + x.rows <= limit + Math.max(24, x.rows / 4));
      if (low === high || !avail.length) { level(); const it = queue.shift(); put(it, 0, h[0]); limit = null; continue; }
    }
    let run = 0; while (c + run < cols && h[c + run] === low) run++;
    const it = avail.find((x) => x.w <= run);
    if (it) { queue.splice(queue.indexOf(it), 1); put(it, c, low); continue; }
    if (!raise()) { const x = avail[0]; queue.splice(queue.indexOf(x), 1); const at = Math.max(...h.slice(0, x.w)); put(x, 0, at); }
  }
  level();
  // 3. toepassen
  for (const it of placed) {
    it.el.style.gridColumn = `${it.c + 1} / span ${it.w}`;
    it.el.style.gridRow = `${it.top + 1} / span ${it.bottom - it.top}`;
  }
  for (const it of placed) expected.set(it.el.querySelector('.pt-in'), it.el.querySelector('.pt-in').offsetHeight);
}

/* ---------- widgets aanpassen (beheerders) ---------- */
function editorHtml() {
  const on = new Set(st.widgets);
  return `<section class="pt-editor"><h2 class="pt-ed-title"><span class="ph-icon">${ICONS.Rekenhulpen}</span>Widgets en gegevens</h2><div class="pt-ed-head">` +
      `<p><b id="pe-count">${st.widgets.length} van ${WIDGETS.length}</b> widgets staan aan. Alle klanten zien hetzelfde portaal. Twee widgets staan altijd aan.</p>` +
      `<span class="pt-ed-btns"><button type="button" class="btn small" id="pe-all">Alles aan</button><button type="button" class="btn small" id="pe-def">Standaard</button><button type="button" class="btn small" id="pe-none">Alleen vaste</button>` +
      `<button type="button" class="btn primary small" id="pe-save" ${st.dirty && !st.saving ? '' : 'disabled'}>${st.saving ? 'Opslaan…' : st.dirty ? 'Opslaan' : 'Opgeslagen'}</button></span></div>` +
    GROUPS.map((g) => `<fieldset class="pt-ed-group"><legend>${esc(g)}</legend>${WIDGETS.filter((w) => w.group === g).map((w) =>
      `<label class="pt-ed-item${w.fixed ? ' fixed' : ''}"><input type="checkbox" data-id="${w.id}"${on.has(w.id) ? ' checked' : ''}${w.fixed ? ' disabled' : ''}><span><b>${esc(w.title)}</b><small>${esc(w.fixed ? `Staat altijd aan. ${w.text}` : w.text)}</small></span></label>`).join('')}</fieldset>`).join('') +
    `<fieldset class="pt-ed-group pt-ed-info"><legend>Gegevens van Makcs</legend>${INFO_FIELDS.map(([k, l, t]) => `<label class="pt-field${t === 'area' ? ' pt-full' : ''}"><span>${esc(l)}</span>${t === 'area'
      ? `<textarea data-k="${k}" rows="${k === 'news' ? 4 : 2}" maxlength="${k === 'news' ? 2000 : 300}">${esc(info()[k] || '')}</textarea>`
      : `<input type="${t === 'url' ? 'text' : t}" data-k="${k}" maxlength="300" value="${esc(info()[k] || '')}"${t === 'url' ? ' placeholder="https://…"' : ''}>`}</label>`).join('')}</fieldset></section>`;
}
function editorMount() {
  const mark = () => {
    st.dirty = true;
    const s = $('pe-save'); s.disabled = false; s.textContent = 'Opslaan';
    $('pe-count').textContent = `${st.widgets.length} van ${WIDGETS.length}`;
  };
  const changed = () => { mark(); for (const c of main.querySelectorAll('.pt-ed-item input[data-id]')) c.checked = st.widgets.includes(c.dataset.id); drawGrid(); };
  for (const c of main.querySelectorAll('.pt-ed-item input[data-id]')) c.addEventListener('change', () => {
    st.widgets = c.checked ? [...st.widgets, c.dataset.id] : st.widgets.filter((x) => x !== c.dataset.id); changed();
  });
  // Tekstvelden: niet bij elke letter opnieuw tekenen (dan verlies je de cursor), pas bij het verlaten van het veld.
  for (const f of main.querySelectorAll('.pt-ed-info [data-k]')) {
    f.addEventListener('input', () => { st.info = { ...st.info, [f.dataset.k]: f.value }; mark(); });
    f.addEventListener('change', drawGrid);
  }
  $('pe-all').addEventListener('click', () => { st.widgets = WIDGETS.map((w) => w.id); changed(); });
  $('pe-def').addEventListener('click', () => { st.widgets = [...DEFAULT_ON]; changed(); });
  $('pe-none').addEventListener('click', () => { st.widgets = [...FIXED_IDS]; changed(); });
  $('pe-save').addEventListener('click', async () => {
    st.saving = true; render();
    const { ok, data } = await api('/api/portal', { widgets: st.widgets, info: st.info }, 'PUT').catch(() => ({ ok: false, data: {} }));
    st.saving = false;
    if (ok) { st.widgets = data.widgets; st.info = data.info; st.dirty = false; st.flash = 'Opgeslagen. Alle klanten zien nu dit portaal.'; st.flashBad = false; }
    else { st.flash = data.error || 'Opslaan lukt nu niet.'; st.flashBad = true; }
    render();
  });
}
window.addEventListener('beforeunload', (e) => { if (st.dirty) e.preventDefault(); });

render();
const { ok, data } = await api('/api/portal').catch(() => ({ ok: false, data: {} }));
if (ok) { st.data = data; st.widgets = data.widgets; st.info = data.info; } else st.error = data.error || 'Het klantportaal kan nu niet worden geladen.';
render();
