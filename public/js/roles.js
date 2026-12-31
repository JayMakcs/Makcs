// HIER bepaal je wie wat ziet. Dit bestand gebruiken zowel de browser (menu, pagina's)
// als de server (wie mag welke gegevens ophalen).
//
// Nieuwe pagina? Zet hem in PAGES met de rollen die hem mogen zien, en in MENU waar hij moet staan.

export const ROLES = {
  beheerder: { label: 'Beheerder', description: 'Beheert gebruikers en ziet alles' },
  medewerker: { label: 'Medewerker', description: 'Werkt in de app' },
  klant: { label: 'Klant', description: 'Ziet alleen het klantgedeelte' },
  kandidaat: { label: 'Kandidaat', description: 'Doet eerst de onboarding (vragenlijst), ziet daarna Start' },
  zaterdag: { label: 'Zaterdag', description: 'Belt kandidaten na: ziet alleen naam, telefoon en beschikbaarheid' },
  irontools: { label: 'Iron Tools', description: 'Werkt alleen in de module Iron Tools' },
  afterdark: { label: 'Afterdark Interiors', description: 'Werkt alleen in de module Afterdark Interiors' },
};

// Modules: losse onderdelen met een eigen menu. Beheerders wisselen via hun profielfoto rechtsboven;
// wie de rol van een module heeft, werkt alleen in die module.
export const MODULES = {
  makcs: { label: 'Makcs', home: '/start.html', roles: ['beheerder', 'medewerker', 'klant', 'kandidaat', 'zaterdag'] },
  irontools: { label: 'Iron Tools', home: '/irontools.html', logo: 'irontools', roles: ['beheerder', 'irontools'] },
  afterdark: { label: 'Afterdark Interiors', home: '/afterdark.html', roles: ['beheerder', 'afterdark'] },
};
export const modulesFor = (role) => Object.entries(MODULES).filter(([, m]) => m.roles.includes(role)).map(([key, m]) => ({ key, ...m }));

export const ROLE_NAMES = Object.keys(ROLES);

// Rol die een nieuwe uitnodiging standaard krijgt.
export const DEFAULT_ROLE = 'klant';

const ALL = ['beheerder', 'medewerker', 'klant', 'kandidaat', 'zaterdag'];
const STAFF = ['beheerder', 'medewerker'];
const ADMIN = ['beheerder'];

// Alle pagina's na het inloggen, met wie ze mag zien.
export const PAGES = [
  { path: '/start.html', title: 'Start', roles: ALL },

  { path: '/werving-kandidaten.html', title: 'Kandidaten', roles: STAFF, text: 'Kandidaten zoeken en volgen' },
  { path: '/werving-beschikbaarheid.html', title: 'Beschikbaarheid', roles: [...STAFF, 'zaterdag'], text: 'Kandidaten nabellen over hun beschikbaarheid' },
  { path: '/werving-klanten.html', title: 'Klanten', roles: STAFF, text: 'Klanten voor wie we werven' },
  { path: '/werving-contactpersonen.html', title: 'Contactpersonen', roles: STAFF, text: 'Alle contactpersonen bij klanten' },
  { path: '/werving-bellen.html', title: 'Belregistratie', roles: STAFF, text: 'Klanten bellen via Makcs, uitkomsten en terugbelacties' },
  { path: '/verkoop-aanvragen.html', title: 'Aanvragen', roles: STAFF, text: 'Binnengekomen aanvragen' },
  { path: '/verkoop-plaatsingen.html', title: 'Plaatsingen', roles: ADMIN, text: 'Geplaatste kandidaten' },
  { path: '/planning-agenda.html', title: 'Makcs Agenda', roles: STAFF, text: 'Gedeelde agenda van beheerders en medewerkers' },
  { path: '/planning-calendly.html', title: 'Calendly', roles: STAFF, text: 'Weekoverzicht van de Calendly-afspraken' },
  { path: '/kanalen-social-media.html', title: 'Social media', roles: STAFF, text: 'Berichten en posts' },
  { path: '/kanalen-whatsapp.html', title: 'WhatsApp', roles: STAFF, text: 'WhatsApp-gesprekken' },
  // Niet in het menu: alleen voor beheerders om Zoom te koppelen (link vanuit Intake bij een kandidaat).
  { path: '/kanalen-zoom.html', title: 'Zoom', roles: ADMIN, text: 'Zoom-koppeling, meetings, opnames en transcripten' },
  { path: '/rapportage.html', title: 'Rapportage', roles: ADMIN, text: 'Cijfers en overzichten' },
  { path: '/controle.html', title: 'Controle', roles: ADMIN, text: 'Controles en signaleringen' },
  { path: '/connecties-plaud.html', title: 'Plaud', roles: ADMIN, text: 'De Plaud-recorders van Casper en JayJay' },
  { path: '/connecties-sellbird.html', title: 'Sellbird', roles: ADMIN, text: 'Nieuwe klanten zoeken en mailen met Sellbird' },
  { path: '/connecties-callendar.html', title: 'Callendar', roles: ADMIN, text: 'Gesprekken per Plaud in een maandkalender', parent: '/connecties-plaud.html' }, // via de Plaud-pagina, niet in het menu

  { path: '/klanten.html', title: 'Klantportaal', roles: ['beheerder', 'klant'], text: 'Jouw klantgegevens en overzicht' },
  { path: '/beheer.html', title: 'Gebruikers', roles: ADMIN, text: 'Gebruikers uitnodigen en verwijderen' },
  { path: '/wachtwoord.html', title: 'Wachtwoord wijzigen', roles: [...ALL, 'irontools', 'afterdark'], module: 'all', text: 'Kies een nieuw wachtwoord' },
  // Niet in het menu: kandidaten komen hier na het inloggen vanzelf, tot de vragenlijst af is. Beheerders zien een voorbeeld.
  { path: '/onboarding.html', title: 'Welkom', roles: ['kandidaat', 'beheerder'], text: 'Vragenlijst voor nieuwe kandidaten' },

  // Module Iron Tools
  { path: '/irontools.html', title: 'Start', roles: ['beheerder', 'irontools'], module: 'irontools', text: 'Startpagina van Iron Tools' },
  { path: '/irontools-voorraad-lokaal.html', title: 'Lokaal', roles: ['beheerder', 'irontools'], module: 'irontools', text: 'Voorraad op de eigen locatie' },
  { path: '/irontools-voorraad-extern.html', title: 'Extern', roles: ['beheerder', 'irontools'], module: 'irontools', text: 'Voorraad op externe locaties' },
  // Geen menu-item: A4 met stickers van één product (vanuit de Scanner of Voorraad → Lokaal).
  { path: '/irontools-stickers.html', title: 'Stickers', roles: ['beheerder', 'irontools'], module: 'irontools', text: 'A4 met stickers van één product afdrukken' },
  { path: '/irontools-voorraad-codes.html', title: 'Streepjescodes', roles: ['beheerder', 'irontools'], module: 'irontools', text: 'Map met eigen streepjescodes (stickers) om af te drukken en te koppelen' },
  // Alleen op een telefoon in het menu (mobileOnly): streepjescodes scannen met de camera, aantallen bij of af in de lokale voorraad.
  { path: '/irontools-prijstool.html', title: 'Prijstool', roles: ['beheerder', 'irontools'], module: 'irontools', text: 'Prijzen berekenen' },
  { path: '/irontools-scanner.html', title: 'Scanner', roles: ['beheerder', 'irontools'], module: 'irontools', mobileOnly: true, text: 'Scan een product en pas de lokale voorraad aan' },
  { path: '/irontools-relaties-klanten.html', title: 'Klanten', roles: ['beheerder', 'irontools'], module: 'irontools', text: 'Klanten van Iron Tools' },
  { path: '/irontools-relaties-prospects.html', title: 'Prospects', roles: ['beheerder', 'irontools'], module: 'irontools', text: 'Mogelijke klanten van Iron Tools' },
  // Module Afterdark Interiors
  { path: '/afterdark.html', title: 'Start', roles: ['beheerder', 'afterdark'], module: 'afterdark', text: 'Startpagina van Afterdark Interiors' },
];

// Het menu bovenaan. Een tabblad met "items" klapt uit met die keuzes.
export const MENUS = {
  irontools: [
    { path: '/irontools.html' },
    { title: 'Relaties', items: ['/irontools-relaties-klanten.html', '/irontools-relaties-prospects.html'] },
    { title: 'Voorraad', items: ['/irontools-voorraad-lokaal.html', '/irontools-voorraad-extern.html', '/irontools-voorraad-codes.html'] },
    { path: '/irontools-prijstool.html' },
    { path: '/irontools-scanner.html' },
  ],
  afterdark: [{ path: '/afterdark.html' }],
};
export const MENU = [
  { path: '/start.html' },
  { title: 'Werving', items: ['/werving-kandidaten.html', '/werving-beschikbaarheid.html', '/werving-klanten.html', '/werving-contactpersonen.html', '/werving-bellen.html'] },
  { title: 'Verkoop', items: ['/verkoop-aanvragen.html', '/verkoop-plaatsingen.html'] },
  { title: 'Planning', items: ['/planning-agenda.html', '/planning-calendly.html'] },
  { title: 'Kanalen', items: ['/kanalen-social-media.html', '/kanalen-whatsapp.html'] },
  { title: 'Rapportage & controle', items: ['/rapportage.html', '/controle.html'] },
  { title: 'Connecties', items: ['/connecties-plaud.html', '/connecties-sellbird.html'] },
  { path: '/klanten.html' },
  { path: '/beheer.html' },
];

export const roleLabel = (role) => ROLES[role]?.label ?? role;

export const pageFor = (path) => PAGES.find((p) => p.path === path);

export function canSee(role, path) {
  const page = pageFor(path);
  return Boolean(page && page.roles.includes(role));
}

// In welke module een pagina hoort (standaard Makcs). 'all' = in elke module (bijv. wachtwoord wijzigen).
export const moduleOf = (path) => pageFor(path)?.module || 'makcs';

// Het menu voor één rol (binnen één module): alleen wat die rol mag zien; een tabblad zonder zichtbare keuzes valt weg.
export function menuFor(role, module = 'makcs') {
  return (MENUS[module] || MENU).flatMap((entry) => {
    if (entry.path) return canSee(role, entry.path) ? [pageFor(entry.path)] : [];
    const items = entry.items.filter((p) => canSee(role, p)).map(pageFor);
    return items.length ? [{ title: entry.title, items }] : [];
  });
}

// Waar je terechtkomt na het inloggen.
export const HOME = '/start.html';
// Startpagina voor een rol: Makcs, of de eigen module voor wie alleen een module-rol heeft.
export const homeFor = (role) => (MODULES.makcs.roles.includes(role) ? HOME : (modulesFor(role)[0]?.home || HOME));
