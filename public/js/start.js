// Startpagina: tegels voor alles wat jouw rol mag zien, gegroepeerd zoals in het menu.
import { setupPage } from './layout.js';
import { menuFor, pageFor, ROLES, HOME } from './roles.js';

const me = await setupPage();
document.getElementById('name').textContent = me.name;
document.getElementById('role-text').textContent =
  `Je bent ingelogd als ${ROLES[me.role]?.label.toLowerCase() ?? me.role}. Kies waar je naartoe wilt.`;

function tile(p) {
  const a = Object.assign(document.createElement('a'), { className: 'tile', href: p.path });
  a.append(
    Object.assign(document.createElement('strong'), { textContent: p.title }),
    Object.assign(document.createElement('span'), { textContent: p.text ?? '' }),
  );
  return a;
}

function group(title, pages) {
  const section = Object.assign(document.createElement('section'), { className: 'tile-group' });
  const grid = Object.assign(document.createElement('div'), { className: 'tiles' });
  grid.append(...pages.map(tile));
  section.append(Object.assign(document.createElement('h2'), { textContent: title }), grid);
  return section;
}

// Tabbladen met keuzes krijgen elk een eigen groep; losse pagina's komen samen onder "Overig",
// met "Wachtwoord wijzigen" (staat niet in het menu) erbij.
const menu = menuFor(me.role);
const groups = menu.filter((e) => e.items).map((e) => group(e.title, e.items));
const loose = [...menu.filter((e) => !e.items && e.path !== HOME), pageFor('/wachtwoord.html')];
groups.push(group('Overig', loose));
document.getElementById('tiles').replaceChildren(...groups);
