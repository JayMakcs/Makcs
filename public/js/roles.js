// HIER bepaal je wie wat ziet. Dit bestand gebruiken zowel de browser (menu, pagina's)
// als de server (wie mag welke gegevens ophalen).
//
// Nieuwe pagina? Zet hem in PAGES met de rollen die hem mogen zien. Het menu past zich vanzelf aan.

export const ROLES = {
  beheerder: { label: 'Beheerder', description: 'Beheert gebruikers en ziet alles' },
  medewerker: { label: 'Medewerker', description: 'Werkt in de app' },
  klant: { label: 'Klant', description: 'Ziet alleen het klantgedeelte' },
};

export const ROLE_NAMES = Object.keys(ROLES);

// Rol die een nieuwe uitnodiging standaard krijgt: de rol met de minste rechten.
export const DEFAULT_ROLE = 'klant';

// Alle pagina's na het inloggen. "menu: false" = wel toegankelijk, maar niet in het menu.
export const PAGES = [
  { path: '/start.html', title: 'Start', roles: ['beheerder', 'medewerker', 'klant'] },
  { path: '/medewerkers.html', title: 'Medewerkers', roles: ['beheerder', 'medewerker'] },
  { path: '/klanten.html', title: 'Klantportaal', roles: ['beheerder', 'klant'] },
  { path: '/beheer.html', title: 'Gebruikers', roles: ['beheerder'] },
  { path: '/wachtwoord.html', title: 'Wachtwoord wijzigen', roles: ['beheerder', 'medewerker', 'klant'], menu: false },
];

export const roleLabel = (role) => ROLES[role]?.label ?? role;

export function canSee(role, path) {
  const page = PAGES.find((p) => p.path === path);
  return Boolean(page && page.roles.includes(role));
}

export const menuFor = (role) => PAGES.filter((p) => p.menu !== false && p.roles.includes(role));

// Waar je terechtkomt na het inloggen.
export const HOME = '/start.html';
