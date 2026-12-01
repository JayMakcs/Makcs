// Zet een getypte opdracht om in taken voor de juiste agent. Simpele regels, geen AI nodig.
//
//   "Max, zoek leads in de horeca"                -> Max (naam genoemd)
//   "schrijf een vacature voor een monteur"       -> Tom (trefwoord "vacature")
//   "Sem plan een campagne en Pim stuur een herinnering"
//                                                 -> twee taken, voor Sem en voor Pim
//   "zet koffie"                                  -> klusje in de koffiehoek
//
// Wordt er geen naam of vak herkend, dan krijgt de agent met de kortste wachtrij hem.

import { TEAM } from './team.js';

const CHORE_KEYWORDS = [
  ['koffie', ['koffie', 'thee', 'koffiebonen', 'espresso']],
  ['planten', ['plant', 'planten', 'water geven', 'bloemen']],
];

const FILLERS = [
  /^(hé|hey|hoi|oké|ok|okay|nou|zeg)\s+/i,
  /^(kun|kan|wil|zou)\s+(je|jij|u)\s+(even\s+|misschien\s+|alsjeblieft\s+)?/i,
  /^(ga|gaan|moet|moeten)\s+(je|jij|jullie)\s+/i,
  /^(daarna|dan|vervolgens|en)\s+/i,
  /^(even|graag|alsjeblieft|nog)\s+/i,
];

const hasWord = (text, w) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${w.length < 5 ? '(?![\\p{L}])' : ''}`, 'iu').test(text);

// Welk vak past het best bij de tekst? (meeste trefwoorden; bij gelijkspel de volgorde in TEAM)
export function findRole(text) {
  let best = null;
  let bestScore = 0;
  for (const m of TEAM) {
    const score = m.keywords.filter((w) => hasWord(text, w)).length;
    if (score > bestScore) { best = m.key; bestScore = score; }
  }
  return best;
}

function findChore(text) {
  for (const [place, words] of CHORE_KEYWORDS) if (words.some((w) => hasWord(text, w))) return place;
  return null;
}

export function parseOrder(text, agents) {
  const nameAlt = agents.map((a) => a.name.toLowerCase()).join('|');

  // Splits op zinseinden, "daarna", "en dan", "vervolgens" en "en <naam>".
  const parts = text
    .split(new RegExp(`\\s*(?:[.!?;]+\\s+|,?\\s+(?:en\\s+)?daarna\\s+|,?\\s+en\\s+dan\\s+|,?\\s+vervolgens\\s+|,?\\s+en\\s+(?=(?:${nameAlt})\\b))`, 'i'))
    .map((p) => p && p.trim())
    .filter(Boolean);

  const orders = [];
  for (let part of parts) {
    let assignee = null;
    let routedBy = null;
    const nameMatch = part.match(new RegExp(`^(?:hé|hey|hoi|oké)?\\s*(${nameAlt})\\b[,:]?\\s*`, 'i'))
      || part.match(new RegExp(`\\b(${nameAlt})\\b`, 'i'));
    if (nameMatch) {
      assignee = agents.find((a) => a.name.toLowerCase() === nameMatch[1].toLowerCase());
      routedBy = 'naam';
      if (nameMatch.index === 0) part = part.slice(nameMatch[0].length);
    }

    let title = part.trim();
    for (const re of FILLERS) title = title.replace(re, '');
    title = title.replace(/[,.!?\s]+$/, '').replace(/^[,\s]+/, '');
    if (!title || (title.split(/\s+/).length < 2 && !findRole(title) && !findChore(title))) continue;
    title = title.charAt(0).toUpperCase() + title.slice(1);
    if (title.length > 70) title = `${title.slice(0, 67)}…`;

    const chore = findChore(part);
    const role = findRole(part);
    if (!assignee && role) {
      assignee = agents.find((a) => a.key === role);
      routedBy = 'vak';
    }
    // werkplek: klusjes op hun eigen plek, de rest aan het bureau van wie het doet
    const place = chore || assignee?.key || null;
    orders.push({ title, place, assignee, routedBy });
  }
  return orders;
}
