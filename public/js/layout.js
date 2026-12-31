// Gedeelde opbouw voor alle pagina's na het inloggen:
// controleert wie er is ingelogd, stuurt weg wie hier niet hoort, en tekent de bovenbalk met het menu voor die rol.
//
// Gebruik bovenaan een pagina-script:   const me = await setupPage();
import { api, logout } from './api.js';
import './select.js'; // eigen uitklaplijst voor alle keuzelijsten
import { installButton } from './pwa.js';
import { canSee, menuFor, pageFor, moduleOf, modulesFor, homeFor, MODULES } from './roles.js';

// Een telefoon (of kleine tablet) met touchscreen? Dan tonen we onderdelen die alleen daar werken, zoals de Scanner.
export const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 820;
document.documentElement.classList.toggle('is-phone', isPhone());

export async function setupPage() {
  const { data } = await api('/api/me').catch(() => ({ data: {} }));
  const me = data.user;
  const path = location.pathname === '/' ? '/index.html' : location.pathname;

  if (!me) return stop('/');
  // Eerst een eigen wachtwoord kiezen, dan pas verder.
  if (me.mustChange && path !== '/wachtwoord.html') return stop('/wachtwoord.html');
  // Mag deze rol deze pagina niet zien? Terug naar de startpagina.
  if (!canSee(me.role, path)) return stop(homeFor(me.role));
  // Kandidaat die de onboarding nog niet heeft afgerond: eerst de vragenlijst.
  // (Niet zolang er nog een eigen wachtwoord gekozen moet worden: dat gaat voor.)
  if (me.onboarding && !me.mustChange && path !== '/onboarding.html') return stop('/onboarding.html');

  // Een subpagina (bijv. Callendar onder Plaud) licht het tabblad van zijn hoofdpagina op.
  renderTopbar(me, pageFor(path)?.parent || path);
  document.body.hidden = false;
  // Belregistratie: na een gesprek via de belknop eerst de uitkomst invullen (op elke Makcs-pagina).
  if (['beheerder', 'medewerker'].includes(me.role) && moduleOf(path) === 'makcs') import('./bellen.js').then((m) => m.initCalls()).catch(() => {});
  return me;
}

// Doorsturen en de rest van het pagina-script laten wachten (het wordt nooit getoond).
function stop(to) {
  location.replace(to);
  return new Promise(() => {});
}

function link(href, text, active) {
  const a = Object.assign(document.createElement('a'), { href, textContent: text });
  if (active) a.setAttribute('aria-current', 'page');
  return a;
}

// In welke module zit je nu? Een pagina voor elke module (wachtwoord wijzigen) houdt de laatst gekozen module aan.
function currentModule(me, path) {
  let mod = moduleOf(path);
  if (mod === 'all') {
    try { mod = sessionStorage.getItem('makcs-module') || ''; } catch { mod = ''; }
    if (!MODULES[mod]?.roles.includes(me.role)) mod = modulesFor(me.role)[0]?.key || 'makcs';
  } else {
    try { sessionStorage.setItem('makcs-module', mod); } catch { /* geen opslag: niet erg */ }
  }
  return mod;
}

function renderTopbar(me, path) {
  const bar = document.getElementById('topbar');
  const mod = currentModule(me, path);
  document.body.dataset.module = mod;
  // Logo linksboven: Makcs-logo, of de naam van de module; de tekst blijft voor schermlezers (alt).
  const brand = link(MODULES[mod].home, '');
  brand.className = 'brand';
  if (mod === 'makcs') brand.append(Object.assign(document.createElement('img'), { src: '/img/logo.png', alt: 'Makcs', width: 31, height: 32 }));
  else if (MODULES[mod].logo) {
    // Logo als masker: neemt de tekstkleur van het thema aan (licht én donker).
    const logo = Object.assign(document.createElement('span'), { className: `module-logo logo-${MODULES[mod].logo}` });
    logo.setAttribute('role', 'img');
    logo.setAttribute('aria-label', MODULES[mod].label);
    brand.append(logo);
  } else { brand.classList.add('brand-text'); brand.textContent = MODULES[mod].label; }

  const nav = document.createElement('nav');
  nav.className = 'menu';
  nav.setAttribute('aria-label', 'Menu');
  if (!me.mustChange && !me.onboarding) {
    for (const entry of menuFor(me.role, mod)) {
      const tab = entry.items ? dropdown(entry, path) : link(entry.path, entry.title, entry.path === path);
      if (entry.mobileOnly) tab.classList.add('mobile-only'); // bijv. de Scanner: alleen op een telefoon
      nav.append(tab);
    }
  }

  const who = profile(me, mod);

  const out = Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: 'Uitloggen' });
  out.addEventListener('click', logout);

  bar.replaceChildren(brand, nav, installButton(), who, out);
  if (!me.mustChange) glowFollow(nav);
}

// Profielfoto: een rondje met de eerste letter van je naam.
// Beheerders klikken erop om van module te wisselen (Makcs, Iron Tools, Afterdark Interiors); voor anderen doet hij niets.
function profile(me, mod) {
  const letter = (String(me.name || me.username || '?').trim()[0] || '?').toUpperCase();
  const pic = (tag) => {
    const el = Object.assign(document.createElement(tag), { className: 'who profile-pic', textContent: letter, title: me.name });
    el.setAttribute('aria-label', me.name);
    return el;
  };
  const mods = modulesFor(me.role);
  if (me.role !== 'beheerder' || mods.length < 2 || me.mustChange) return pic('span');

  const wrap = Object.assign(document.createElement('div'), { className: 'dropdown who-wrap' });
  const btn = pic('button');
  btn.type = 'button';
  btn.classList.add('menu-btn');
  btn.setAttribute('aria-label', `${me.name}: wissel van module`);
  btn.setAttribute('aria-expanded', 'false');
  const list = Object.assign(document.createElement('div'), { className: 'submenu align-right module-menu', hidden: true });
  list.append(Object.assign(document.createElement('p'), { className: 'module-head', textContent: me.name }));
  for (const m of mods) {
    const a = link(m.home, m.label, m.key === mod);
    a.prepend(Object.assign(document.createElement('span'), { className: 'module-dot', textContent: m.label[0] }));
    list.append(a);
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = list.hidden;
    closeMenus();
    if (open) { list.hidden = false; btn.setAttribute('aria-expanded', 'true'); }
  });
  wrap.append(btn, list);
  return wrap;
}

// Tabblad dat uitklapt met keuzes (bijv. Werving → Kandidaten, Klanten). Openen met klik of tik.
function dropdown(entry, path) {
  const wrap = Object.assign(document.createElement('div'), { className: 'dropdown' });
  const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'menu-btn' });
  btn.append(entry.title, Object.assign(document.createElement('span'), { className: 'caret', textContent: '▾' }));
  btn.setAttribute('aria-expanded', 'false');
  if (entry.items.some((p) => p.path === path)) btn.classList.add('active');

  const list = Object.assign(document.createElement('div'), { className: 'submenu', hidden: true });
  for (const p of entry.items) list.append(link(p.path, p.title, p.path === path));

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = list.hidden;
    closeMenus();
    if (open) {
      list.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      // Past het niet meer rechts in beeld (telefoon)? Dan rechts uitlijnen.
      list.classList.remove('align-right');
      if (list.getBoundingClientRect().right > window.innerWidth - 8) list.classList.add('align-right');
    }
  });
  wrap.append(btn, list);
  return wrap;
}

function closeMenus() {
  for (const l of document.querySelectorAll('.submenu')) l.hidden = true;
  for (const b of document.querySelectorAll('.menu-btn')) b.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', (e) => { if (!e.target.closest('.dropdown')) closeMenus(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

// Eén neongloed achter de tabbladen die soepel meeglijdt naar het tabblad onder de muis.
// Gaat de muis van het menu af, dan glijdt hij terug naar het tabblad van de huidige pagina (gedimd).
function glowFollow(nav) {
  const glow = Object.assign(document.createElement('span'), { className: 'menu-glow' });
  glow.setAttribute('aria-hidden', 'true');
  nav.prepend(glow);
  const tabs = () => [...nav.querySelectorAll(':scope > a, :scope > .dropdown > .menu-btn')];
  const current = () => tabs().find((t) => t.getAttribute('aria-current') === 'page' || t.classList.contains('active'));
  const openTab = () => nav.querySelector('.menu-btn[aria-expanded="true"]');

  function moveTo(tab, mode) {
    if (!tab) { glow.className = 'menu-glow'; return; }
    const n = nav.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    glow.style.width = `${r.width}px`;
    glow.style.height = `${r.height}px`;
    glow.style.transform = `translate(${r.left - n.left}px, ${r.top - n.top}px)`;
    glow.className = `menu-glow ${mode}`;
  }
  const rest = () => { const t = openTab(); moveTo(t || current(), t ? 'on' : 'rest'); };

  // Eerste plaatsing zonder animatie, pas als de pagina zichtbaar is (en opnieuw als de letters geladen zijn).
  const place = () => { glow.classList.add('instant'); rest(); requestAnimationFrame(() => requestAnimationFrame(() => glow.classList.remove('instant'))); };
  requestAnimationFrame(place);
  if (document.fonts) document.fonts.ready.then(place);

  for (const t of tabs()) {
    t.addEventListener('mouseenter', () => moveTo(t, 'on'));
    t.addEventListener('focus', () => moveTo(t, 'on'));
    t.addEventListener('click', () => setTimeout(rest, 0));
  }
  nav.addEventListener('mouseleave', rest);
  nav.addEventListener('focusout', (e) => { if (!nav.contains(e.relatedTarget)) rest(); });
  document.addEventListener('click', () => setTimeout(rest, 0));
  window.addEventListener('resize', place);
}
