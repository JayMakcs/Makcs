// Gedeelde opbouw voor alle pagina's na het inloggen:
// controleert wie er is ingelogd, stuurt weg wie hier niet hoort, en tekent de bovenbalk met het menu voor die rol.
//
// Gebruik bovenaan een pagina-script:   const me = await setupPage();
import { api, logout } from './api.js';
import { canSee, menuFor, roleLabel, HOME } from './roles.js';

export async function setupPage() {
  const { data } = await api('/api/me').catch(() => ({ data: {} }));
  const me = data.user;
  const path = location.pathname === '/' ? '/index.html' : location.pathname;

  if (!me) return stop('/');
  // Eerst een eigen wachtwoord kiezen, dan pas verder.
  if (me.mustChange && path !== '/wachtwoord.html') return stop('/wachtwoord.html');
  // Mag deze rol deze pagina niet zien? Terug naar de startpagina.
  if (!canSee(me.role, path)) return stop(HOME);

  renderTopbar(me, path);
  document.body.hidden = false;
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

function renderTopbar(me, path) {
  const bar = document.getElementById('topbar');
  const brand = link(HOME, 'Makcs');
  brand.className = 'brand';

  const nav = document.createElement('nav');
  nav.className = 'menu';
  nav.setAttribute('aria-label', 'Menu');
  if (!me.mustChange) for (const p of menuFor(me.role)) nav.append(link(p.path, p.title, p.path === path));

  const who = document.createElement('span');
  who.className = 'who';
  const name = Object.assign(document.createElement('b'), { textContent: me.name });
  const badge = Object.assign(document.createElement('span'), { className: `badge role-${me.role}`, textContent: roleLabel(me.role) });
  who.append(name, ' ', badge);

  const pw = link('/wachtwoord.html', 'Wachtwoord', path === '/wachtwoord.html');
  pw.className = 'link';
  pw.hidden = me.mustChange;
  const out = Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: 'Uitloggen' });
  out.addEventListener('click', logout);

  bar.replaceChildren(brand, nav, who, pw, out);
}
