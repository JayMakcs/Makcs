// Zet gesproken tekst om in taken. Simpele regels op trefwoorden, geen AI nodig.
//
// Voorbeelden:
//   "Bram, fix de bug in het loginscherm"           -> taak voor Bram aan het bureau
//   "Cleo zoek uit hoe caching werkt en Dex check de servers"
//                                                    -> twee taken, elk voor de genoemde agent
//   "zet koffie en daarna de planten water geven"    -> twee taken, wie tijd heeft pakt ze op

const PLACE_KEYWORDS = [
  ['server', ['server', 'servers', 'logs', 'log', 'deploy', 'uptime', 'monitoring', 'backup', 'database']],
  ['keuken', ['koffie', 'thee', 'kook', 'koken', 'lunch', 'eten', 'diner', 'ontbijt', 'snack', 'afwas', 'boodschappen', 'pizza', 'keuken']],
  ['planten', ['plant', 'planten', 'water geven', 'bloemen']],
  ['boeken', ['lees', 'lezen', 'onderzoek', 'zoek uit', 'uitzoeken', 'docs', 'documentatie', 'research', 'leer', 'leren', 'boek']],
  ['tafel', ['review', 'plan', 'planning', 'vergader', 'meeting', 'overleg', 'retro', 'bespreek', 'brainstorm', 'roadmap', 'notulen']],
  ['bureau', ['code', 'bouw', 'maak', 'fix', 'bug', 'programmeer', 'schrijf', 'test', 'api', 'pagina', 'website', 'app', 'feature', 'refactor', 'debug']],
];

const FILLERS = [
  /^(hé|hey|hoi|oké|ok|okay|nou|zeg)\s+/i,
  /^(kun|kan|wil|zou)\s+(je|jij|u)\s+(even\s+|misschien\s+|alsjeblieft\s+)?/i,
  /^(ga|gaan|moet|moeten)\s+(je|jij|jullie)\s+/i,
  /^(even|graag|alsjeblieft|nog)\s+/i,
];

export function parseSpeech(text, agents) {
  const names = agents.map((a) => a.name.toLowerCase());
  const nameAlt = names.join('|');

  // Splits op "daarna", "en dan", "vervolgens", zinseinden, en "en <naam>".
  const parts = text
    .split(new RegExp(`\\s*(?:[.!?;]+\\s+|,?\\s+(?:en\\s+)?daarna\\s+|,?\\s+en\\s+dan\\s+|,?\\s+vervolgens\\s+|,?\\s+en\\s+(?=(?:${nameAlt})\\b))`, 'i'))
    .map((p) => p && p.trim())
    .filter(Boolean);

  const tasks = [];
  for (let part of parts) {
    let assignee = null;
    const nameMatch = part.match(new RegExp(`^(?:${['hé', 'hey', 'hoi', 'oké'].join('|')})?\\s*(${nameAlt})\\b[,:]?\\s*`, 'i'))
      || part.match(new RegExp(`\\b(${nameAlt})\\b`, 'i'));
    if (nameMatch) {
      assignee = agents.find((a) => a.name.toLowerCase() === nameMatch[1].toLowerCase());
      if (nameMatch.index === 0) part = part.slice(nameMatch[0].length);
    }

    let title = part.trim();
    for (const re of FILLERS) title = title.replace(re, '');
    title = title.replace(/[,.!?\s]+$/, '').replace(/^[,\s]+/, '');
    if (title.split(/\s+/).length < 2 && !findPlace(title)) continue; // te kort om iets mee te doen
    title = title.charAt(0).toUpperCase() + title.slice(1);
    if (title.length > 70) title = `${title.slice(0, 67)}…`;

    tasks.push({ title, place: findPlace(part) || favouritePlace(assignee) || 'bureau', assignee });
  }
  return tasks;
}

function findPlace(text) {
  const lower = ` ${text.toLowerCase()} `;
  for (const [place, words] of PLACE_KEYWORDS) {
    // korte woorden moeten heel zijn ("log" niet in "loginscherm"), langere mogen vervoegd zijn
    if (words.some((w) => new RegExp(`\\b${w}${w.length < 5 ? '\\b' : ''}`, 'i').test(lower))) return place;
  }
  return null;
}

const FAVOURITE = { Ada: 'tafel', Bram: 'bureau', Cleo: 'boeken', Dex: 'server' };
function favouritePlace(agent) {
  return agent ? FAVOURITE[agent.name] : null;
}
