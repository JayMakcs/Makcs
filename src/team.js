// Het team: vijf agents, elk met een eigen vak.
//
// key       : vak waarop taken gerouteerd worden
// place     : vaste werkplek in de kamer (zie places in room.js)
// keywords  : woorden in een opdracht die bij dit vak horen (voor automatisch toewijzen)
// templates : voorbeeldtaken die vanzelf op het bord komen; `next` is een vervolgtaak
//             voor een collega zodra deze taak af is ({x} wordt hetzelfde ingevuld)
// thoughts  : wat de agent denkt terwijl hij aan een taak werkt

export const TEAM = [
  {
    key: 'outreach',
    name: 'Dex',
    role: 'Outreach',
    emoji: '✉️',
    color: '#d9962b', light: '#f2cf8f', accent: '#ff8ac2',
    place: 'bureau',
    likes: { desk1: 4, coffee: 3, window: 2 },
    keywords: ['mail', 'mailen', 'e-mail', 'benader', 'benaderen', 'bel', 'bellen', 'follow-up', 'followup', 'opvolg', 'outreach', 'prospect', 'koude', 'cold', 'dm', 'contact opnemen', 'inmail'],
    templates: [
      { title: 'Koude mail naar {bedrijf}', next: { role: 'notifications', title: 'Herinnering: follow-up {bedrijf} over 3 dagen' } },
      { title: 'Follow-up sturen naar {bedrijf}' },
      { title: 'LinkedIn-bericht aan {persoon}' },
      { title: 'Bellijst van vandaag afwerken' },
      { title: 'Outreach-sequentie voor {branche} opzetten' },
    ],
    thoughts: ['Pakkende onderwerpregel…', 'Niet te salesy.', 'P.S. werkt altijd.', 'Persoonlijk houden!', 'Open rate 48%!'],
  },
  {
    key: 'marketing',
    name: 'Sem',
    role: 'Marketing',
    emoji: '📣',
    color: '#c2477a', light: '#eea3c2', accent: '#ffe08a',
    place: 'tafel',
    likes: { eat1: 4, sofa2: 2, plant2: 2 },
    keywords: ['campagne', 'marketing', 'post', 'posten', 'social', 'linkedin-post', 'instagram', 'nieuwsbrief', 'blog', 'seo', 'advertentie', 'ads', 'content', 'merk', 'branding', 'landingspagina', 'webinar'],
    templates: [
      { title: 'LinkedIn-post over {onderwerp} schrijven' },
      { title: 'Nieuwsbrief van deze maand opzetten' },
      { title: 'Campagne voor {branche} lanceren', next: { role: 'leads', title: 'Leads uit {branche}-campagne verwerken' } },
      { title: 'Contentkalender volgende week plannen' },
      { title: 'Blog over {onderwerp} schrijven' },
    ],
    thoughts: ['Hashtag of niet?', 'Dit wordt viral.', 'Call-to-action erbij!', 'Mooie visual nodig.', 'Doelgroep eerst.'],
  },
  {
    key: 'recruitment',
    name: 'Tom',
    role: 'Recruitment',
    emoji: '🤝',
    color: '#3f9e6b', light: '#a3dcbc', accent: '#7fe3ff',
    place: 'tafel',
    likes: { eat2: 4, books: 3, coffee: 2 },
    keywords: ['vacature', 'vacatures', 'kandidaat', 'kandidaten', 'cv', "cv's", 'sollicit', 'werven', 'recruit', 'sollicitatie', 'gesprek', 'interview', 'talent', 'personeel', 'nieuwe collega', 'aannemen'],
    templates: [
      { title: "CV's voor {functie} screenen", next: { role: 'notifications', title: 'Kandidaten {functie} uitnodiging sturen' } },
      { title: 'Vacaturetekst {functie} schrijven' },
      { title: 'Gesprek met {persoon} voorbereiden' },
      { title: 'Kandidaat {persoon} voorstellen' },
      { title: 'Talentpool {functie} doorzoeken' },
    ],
    thoughts: ['Mooi profiel!', 'Cultuurmatch?', 'Referenties checken.', 'Dit is een topper.', 'Nog één vraag…'],
  },
  {
    key: 'leads',
    name: 'Max',
    role: 'Leads',
    emoji: '🎯',
    color: '#3f7fd6', light: '#9cc2f2', accent: '#6ee7a0',
    place: 'bureau',
    likes: { desk2: 4, books: 3, server: 1 },
    keywords: ['lead', 'leads', 'kwalificeer', 'kwalificeren', 'crm', 'pipeline', 'klant', 'klanten', 'deal', 'deals', 'offerte', 'scoren', 'prospects zoeken', 'doelgroep'],
    templates: [
      { title: 'Lead {bedrijf} kwalificeren', next: { role: 'outreach', title: 'Koude mail naar {bedrijf}' } },
      { title: 'Nieuwe leads in {branche} zoeken' },
      { title: 'CRM opschonen' },
      { title: 'Leadscores bijwerken' },
      { title: 'Offerte voor {bedrijf} klaarzetten', next: { role: 'notifications', title: 'Seintje: offerte {bedrijf} verstuurd' } },
    ],
    thoughts: ['Hot lead! 🔥', 'Budget? Check.', 'Beslisser gevonden.', 'Pipeline groeit.', 'Score: 87/100'],
  },
  {
    key: 'notifications',
    name: 'Pim',
    role: 'Notificaties',
    emoji: '🔔',
    color: '#d9534f', light: '#f0a3a0', accent: '#fff3a0',
    place: 'server',
    likes: { server: 4, window: 2, fridge: 2 },
    keywords: ['melding', 'meldingen', 'notificatie', 'notificaties', 'herinner', 'herinnering', 'reminder', 'seintje', 'waarschuw', 'alert', 'samenvatting', 'agenda', 'push'],
    templates: [
      { title: 'Dagelijkse samenvatting versturen' },
      { title: 'Herinneringen voor vandaag klaarzetten' },
      { title: 'Meldingen-inbox opruimen' },
      { title: 'Team herinneren aan weekstart' },
    ],
    thoughts: ['Ding dong! 🔔', 'Niemand vergeet iets.', 'Inbox zero.', 'Precies op tijd.', 'Ping verstuurd.'],
  },
];

export const byRole = Object.fromEntries(TEAM.map((m) => [m.key, m]));

// Vullers voor {x} in de voorbeeldtaken.
export const FILL = {
  bedrijf: ['Bakkerij de Vries', 'Vanderberg BV', 'Tech Noord', 'Groenhuis', 'Atelier Jansen', 'Logistiek Oost', 'Studio Blauw', 'Kaasboerderij Kok'],
  persoon: ['Sanne', 'Ruben', 'Fatima', 'Jeroen', 'Lotte', 'Yusuf', 'Eva', 'Daan'],
  branche: ['horeca', 'bouw', 'zorg', 'retail', 'logistiek', 'IT', 'onderwijs'],
  functie: ['developer', 'accountmanager', 'marketeer', 'office manager', 'monteur'],
  onderwerp: ['klantverhalen', 'AI op de werkvloer', 'onze nieuwe dienst', 'tips voor ondernemers', 'achter de schermen'],
};
