// Klantportaal: alle widgets. Beheerders zetten ze aan of uit (voor alle klanten tegelijk); "fixed" staat altijd aan.
// size: s = 1 kolom, m = 2 kolommen, l = hele breedte. on = standaard aan.
// Ook gebruikt door de server (lib/api/portal.js) om alleen bekende widgets op te slaan.
export const GROUPS = ['Vast', 'Uw aanvragen', 'Ons vakmensenbestand', 'Contact met Makcs', 'Zo werken wij', 'Planning', 'Rekenhulpen'];

export const WIDGETS = [
  { id: 'aanvraag', group: 'Vast', title: 'Aanvraag doen', size: 'm', fixed: true, text: 'Zelf een personeelsaanvraag indienen.' },
  { id: 'kandidaten', group: 'Vast', title: 'Kandidatenbank', size: 'l', fixed: true, text: 'Alle vakmensen, geanonimiseerd, met zoeken en filters.' },

  { id: 'my-open', group: 'Uw aanvragen', title: 'Open aanvragen', size: 's', on: true, text: 'Aantal aanvragen dat nog loopt.' },
  { id: 'my-list', group: 'Uw aanvragen', title: 'Mijn aanvragen', size: 'm', on: true, text: 'Alle eigen aanvragen met status.' },
  { id: 'my-status', group: 'Uw aanvragen', title: 'Aanvragen per status', size: 's', text: 'Cirkeldiagram van de statussen.' },
  { id: 'my-people', group: 'Uw aanvragen', title: 'Gevraagde vakmensen', size: 's', on: true, text: 'Totaal aantal gevraagde personen.' },
  { id: 'my-filled', group: 'Uw aanvragen', title: 'Ingevulde aanvragen', size: 's', text: 'Aantal aanvragen dat is ingevuld.' },
  { id: 'my-last', group: 'Uw aanvragen', title: 'Laatste aanvraag', size: 's', text: 'De meest recente aanvraag in het kort.' },
  { id: 'my-disc', group: 'Uw aanvragen', title: 'Gevraagde vakgebieden', size: 's', text: 'Welke vakgebieden u het meest vraagt.' },
  { id: 'my-timeline', group: 'Uw aanvragen', title: 'Aanvragen per maand', size: 'm', text: 'Staafdiagram van de laatste 6 maanden.' },
  { id: 'my-upcoming', group: 'Uw aanvragen', title: 'Binnenkort van start', size: 's', on: true, text: 'Aanvragen die binnen 30 dagen starten.' },
  { id: 'my-countdown', group: 'Uw aanvragen', title: 'Aftellen naar de start', size: 's', text: 'Dagen tot de eerstvolgende startdatum.' },
  { id: 'pool-match', group: 'Uw aanvragen', title: 'Past bij uw aanvragen', size: 's', text: 'Vakmensen in ons bestand voor uw open aanvragen.' },

  { id: 'pool-total', group: 'Ons vakmensenbestand', title: 'Vakmensen in ons bestand', size: 's', on: true, text: 'Totaal aantal kandidaten.' },
  { id: 'pool-available', group: 'Ons vakmensenbestand', title: 'Direct beschikbaar', size: 's', on: true, text: 'Kandidaten die nu beschikbaar zijn.' },
  { id: 'pool-soon', group: 'Ons vakmensenbestand', title: 'Binnenkort beschikbaar', size: 's', text: 'Beschikbaar in de komende 30 dagen.' },
  { id: 'pool-top', group: 'Ons vakmensenbestand', title: 'Meest voorkomende vakgebieden', size: 'm', on: true, text: 'Top 8 functies in ons bestand.' },
  { id: 'pool-province', group: 'Ons vakmensenbestand', title: 'Vakmensen per provincie', size: 'm', text: 'Waar onze vakmensen wonen.' },
  { id: 'pool-employment', group: 'Ons vakmensenbestand', title: 'ZZP of loondienst', size: 's', text: 'Verdeling ZZP, vast en uitzenden.' },
  { id: 'pool-experience', group: 'Ons vakmensenbestand', title: 'Jaren ervaring', size: 's', text: 'Verdeling naar ervaring.' },
  { id: 'pool-langs', group: 'Ons vakmensenbestand', title: 'Talen', size: 's', text: 'Welke talen onze vakmensen spreken.' },
  { id: 'pool-license', group: 'Ons vakmensenbestand', title: 'Met rijbewijs', size: 's', text: 'Percentage met rijbewijs.' },
  { id: 'pool-transport', group: 'Ons vakmensenbestand', title: 'Eigen vervoer', size: 's', text: 'Percentage met eigen auto.' },
  { id: 'pool-new', group: 'Ons vakmensenbestand', title: 'Nieuw in ons bestand', size: 's', text: 'Toegevoegd in de laatste 30 dagen.' },
  { id: 'pool-spotlight', group: 'Ons vakmensenbestand', title: 'Uitgelichte vakman', size: 's', on: true, text: 'Elke dag een andere beschikbare vakman.' },
  { id: 'pool-search', group: 'Ons vakmensenbestand', title: 'Snel zoeken', size: 's', text: 'Hoeveel vakmensen er zijn voor een functie.' },

  { id: 'contact', group: 'Contact met Makcs', title: 'Contact met Makcs', size: 's', on: true, text: 'Telefoon en e-mail.' },
  { id: 'manager', group: 'Contact met Makcs', title: 'Uw aanspreekpunt', size: 's', on: true, text: 'Naam en nummer van uw vaste contactpersoon.' },
  { id: 'call', group: 'Contact met Makcs', title: 'Bel direct', size: 's', text: 'Grote belknop (handig op de telefoon).' },
  { id: 'whatsapp', group: 'Contact met Makcs', title: 'WhatsApp', size: 's', text: 'Stuur ons een WhatsApp-bericht.' },
  { id: 'mail', group: 'Contact met Makcs', title: 'Mail ons', size: 's', text: 'Opent een nieuwe e-mail aan Makcs.' },
  { id: 'hours', group: 'Contact met Makcs', title: 'Openingstijden', size: 's', text: 'Wanneer we bereikbaar zijn.' },
  { id: 'address', group: 'Contact met Makcs', title: 'Bezoekadres', size: 's', text: 'Adres met routelink.' },
  { id: 'news', group: 'Contact met Makcs', title: 'Nieuws van Makcs', size: 'm', on: true, text: 'Een bericht dat u als beheerder zelf schrijft.' },
  { id: 'social', group: 'Contact met Makcs', title: 'Volg Makcs', size: 's', text: 'Links naar website en social media.' },
  { id: 'feedback', group: 'Contact met Makcs', title: 'Uw mening', size: 's', text: 'Geef een cijfer en een tip (per e-mail).' },

  { id: 'how', group: 'Zo werken wij', title: 'Zo werkt het', size: 'm', on: true, text: 'Van aanvraag tot vakman op de bouwplaats.' },
  { id: 'faq', group: 'Zo werken wij', title: 'Veelgestelde vragen', size: 'm', text: 'Korte antwoorden op de meest gestelde vragen.' },
  { id: 'zzp-info', group: 'Zo werken wij', title: 'ZZP of uitzenden?', size: 'm', text: 'Het verschil in het kort.' },
  { id: 'tips', group: 'Zo werken wij', title: 'Tips voor een goede aanvraag', size: 's', text: 'Zo vinden we sneller de juiste vakman.' },
  { id: 'safety', group: 'Zo werken wij', title: 'Veilig werken', size: 's', text: 'VCA en veiligheid op de bouwplaats.' },
  { id: 'checklist', group: 'Zo werken wij', title: 'Wat wij controleren', size: 's', text: 'Welke papieren wij nakijken.' },

  { id: 'today', group: 'Planning', title: 'Vandaag', size: 's', on: true, text: 'Datum en weeknummer.' },
  { id: 'holidays', group: 'Planning', title: 'Feestdagen', size: 's', text: 'De komende officiële feestdagen.' },
  { id: 'workdays', group: 'Planning', title: 'Werkdagen', size: 's', text: 'Werkdagen deze en volgende maand.' },
  { id: 'week', group: 'Planning', title: 'Deze week', size: 'm', text: 'Weekoverzicht met feestdagen.' },

  { id: 'calc-cost', group: 'Rekenhulpen', title: 'Kosten berekenen', size: 's', text: 'Uren × tarief × weken.' },
  { id: 'calc-hours', group: 'Rekenhulpen', title: 'Uren uitrekenen', size: 's', text: 'Begin, eind en pauze → gewerkte uren.' },
  { id: 'calc-team', group: 'Rekenhulpen', title: 'Manuren plannen', size: 's', text: 'Mensen × weken × uren per week.' },
  { id: 'calc-days', group: 'Rekenhulpen', title: 'Werkdagen tussen data', size: 's', text: 'Aantal werkdagen in een periode.' },
];

export const WIDGET_IDS = WIDGETS.map((w) => w.id);
export const FIXED_IDS = WIDGETS.filter((w) => w.fixed).map((w) => w.id);
export const DEFAULT_ON = WIDGETS.filter((w) => w.fixed || w.on).map((w) => w.id);
// Gegevens van Makcs die beheerders invullen (voor de contactwidgets en het nieuws).
export const INFO_FIELDS = [
  ['phone', 'Telefoonnummer', 'tel'], ['email', 'E-mailadres', 'email'], ['whatsapp', 'WhatsApp-nummer', 'tel'],
  ['hours', 'Openingstijden', 'area'], ['address', 'Bezoekadres', 'area'], ['contactName', 'Aanspreekpunt (naam)', 'text'],
  ['contactPhone', 'Aanspreekpunt (telefoon)', 'tel'], ['contactEmail', 'Aanspreekpunt (e-mail)', 'email'], ['website', 'Website', 'url'],
  ['linkedin', 'LinkedIn', 'url'], ['facebook', 'Facebook', 'url'], ['instagram', 'Instagram', 'url'], ['news', 'Nieuws voor klanten', 'area'],
];
