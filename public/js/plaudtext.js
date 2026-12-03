// Samenvattingen uit Plaud zijn markdown met eigen codes, zoals [](plaud://image?...) en [](plaud://highlight-card?...).
// cleanSummary maakt daar gewone, leesbare tekst van. Wordt gebruikt op de server (bij ophalen) én in de browser (bij tonen).
export function cleanSummary(md) {
  let s = String(md || '').replace(/\r\n?/g, '\n');
  s = s.replace(/<[^>\n]+>/g, '');                                  // html-tags
  s = s.replace(/!?\[[^\]\n]*\]\(\s*plaud:[^)\n]*\)/gi, '');        // Plaud-kaarten en -plaatjes
  s = s.replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, '');                   // overige plaatjes
  s = s.replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, '$1');                // links: alleen de tekst
  s = s.replace(/\bplaud:\/\/\S+/gi, '');                           // losse plaud://-adressen
  s = s.split('\n').map((line) => {
    let l = line.trim();
    if (/^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(l)) return null;   // scheidingsregel van een tabel
    if (/^([-*_]\s*){3,}$/.test(l)) return null;                             // horizontale lijn
    if (/^\|.*\|$/.test(l)) l = l.slice(1, -1).split('|').map((c) => c.trim()).filter(Boolean).join(' · ');
    l = l.replace(/^#{1,6}\s*/, '').replace(/^>\s?/, '').replace(/^\s*[-*+]\s+(\[[ xX]\]\s*)?/, '• ');
    l = l.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1$2').replace(/~~(.+?)~~/g, '$1').replace(/`([^`]*)`/g, '$1');
    return l.replace(/\s{2,}/g, ' ').trim();
  }).filter((l) => l !== null).join('\n');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}
