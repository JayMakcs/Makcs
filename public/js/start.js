// Startpagina: een tegel voor elk onderdeel dat jouw rol mag zien.
import { setupPage } from './layout.js';
import { menuFor, PAGES, ROLES, HOME } from './roles.js';

const TILE_TEXT = {
  '/medewerkers.html': 'Alles voor medewerkers',
  '/klanten.html': 'Jouw klantgegevens en overzicht',
  '/beheer.html': 'Gebruikers uitnodigen en verwijderen',
  '/wachtwoord.html': 'Kies een nieuw wachtwoord',
};

const me = await setupPage();
document.getElementById('name').textContent = me.name;
document.getElementById('role-text').textContent =
  `Je bent ingelogd als ${ROLES[me.role]?.label.toLowerCase() ?? me.role}. Kies waar je naartoe wilt.`;

// Onderdelen uit het menu, plus "Wachtwoord wijzigen" (staat niet in het menu).
const tiles = [...menuFor(me.role), PAGES.find((p) => p.path === '/wachtwoord.html')]
  .filter((p) => p.path !== HOME)
  .map((p) => {
    const a = Object.assign(document.createElement('a'), { className: 'tile', href: p.path });
    a.append(
      Object.assign(document.createElement('strong'), { textContent: p.title }),
      Object.assign(document.createElement('span'), { textContent: TILE_TEXT[p.path] ?? '' }),
    );
    return a;
  });
document.getElementById('tiles').replaceChildren(...tiles);
