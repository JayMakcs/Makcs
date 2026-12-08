// De vragen van de onboarding voor kandidaten: één vraag per scherm, in deze volgorde.
// Dit bestand gebruiken zowel de browser (de schermen) als de server (controle en opslaan).
// Elk antwoord komt in het kandidaatprofiel onder de veldnaam bij "field" (zelfde namen als in Werving → Kandidaten).
//
// Vraag erbij of anders? Pas hem hier aan. Soorten (type):
//   text, tel, date, number, textarea : één invulveld
//   choice : één keuze uit "options" (klikken = door naar de volgende vraag)
//   multi  : meerdere keuzes uit "options"
//   group  : meerdere invulvelden op één scherm ("fields")

export const LANG_OPTIONS = ['Nederlands', 'Engels', 'Duits', 'Frans', 'Spaans', 'Pools', 'Roemeens', 'Bulgaars', 'Portugees', 'Turks', 'Arabisch', 'Oekraïens'];
export const COUNTRY_OPTIONS = ['Nederland', 'België', 'Duitsland', 'Polen', 'Roemenië', 'Bulgarije', 'Spanje', 'Portugal', 'Anders'];

export const QUESTIONS = [
  { id: 'first', type: 'text', field: 'first', q: 'Wat is je voornaam?', required: true, autocomplete: 'given-name' },
  { id: 'last', type: 'text', field: 'last', q: 'En je achternaam?', required: true, autocomplete: 'family-name' },
  { id: 'birth', type: 'date', field: 'birth', q: 'Wat is je geboortedatum?', required: true, autocomplete: 'bday' },
  { id: 'mobile', type: 'tel', field: 'mobile', q: 'Op welk nummer kunnen we je bellen?', hint: 'Het liefst je mobiele nummer.', required: true, autocomplete: 'tel' },
  { id: 'address', type: 'group', q: 'Waar woon je?', required: true, fields: [
    { field: 'street', label: 'Straat en huisnummer', autocomplete: 'street-address' },
    { field: 'zip', label: 'Postcode', autocomplete: 'postal-code' },
    { field: 'city', label: 'Woonplaats', autocomplete: 'address-level2' },
  ] },
  { id: 'country', type: 'choice', field: 'country', q: 'In welk land woon je?', required: true, options: COUNTRY_OPTIONS },
  { id: 'title', type: 'text', field: 'title', q: 'Wat voor werk doe je?', hint: 'Bijvoorbeeld lasser, elektromonteur of timmerman.', required: true },
  { id: 'years', type: 'number', field: 'years', q: 'Hoeveel jaar ervaring heb je in dit werk?', required: true, min: 0, max: 60, suffix: 'jaar' },
  { id: 'employment', type: 'choice', field: 'employment', q: 'Hoe wil je werken?', required: true,
    options: ['ZZP', 'Vast', 'Tijdelijk detachering', 'Tijdelijk uitzenden'] },
  { id: 'rate', type: 'number', field: 'rate', q: 'Welk uurtarief of uurloon verwacht je?', hint: 'In euro per uur. Weet je het niet precies? Een schatting is goed.', min: 0, max: 500, prefix: '€' },
  { id: 'notice', type: 'choice', field: 'notice', q: 'Hoe lang is je opzegtermijn?', required: true,
    options: [{ value: 0, label: 'Geen' }, { value: 7, label: '1 week' }, { value: 14, label: '2 weken' }, { value: 21, label: '3 weken' }, { value: 30, label: '1 maand' }, { value: 60, label: '2 maanden' }] },
  { id: 'available', type: 'date', field: 'available', q: 'Vanaf wanneer kun je beginnen?', required: true },
  { id: 'license', type: 'choice', field: 'license', q: 'Heb je een rijbewijs?', required: true, options: [{ value: 'ja', label: 'Ja' }, { value: 'nee', label: 'Nee' }] },
  { id: 'transport', type: 'multi', field: 'transport', q: 'Hoe kom je naar je werk?', hint: 'Kies alles wat past.', required: true, options: ['Auto', 'Bus', 'OV'] },
  { id: 'langs', type: 'multi', field: 'langs', q: 'Welke talen spreek je?', hint: 'Kies alles wat past.', required: true, options: LANG_OPTIONS },
  { id: 'note', type: 'textarea', field: 'note', q: 'Wil je ons nog iets vertellen?', hint: 'Bijvoorbeeld wat voor werk je zoekt of waar je op let. Mag ook leeg blijven.' },
];

const optValue = (o) => (o && typeof o === 'object' ? o.value : o);

// Eén antwoord controleren en netjes maken. Geeft { ok, value } of { ok: false, error }.
export function checkAnswer(q, raw) {
  const empty = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
  if (q.type === 'group') {
    const out = {};
    for (const f of q.fields) {
      const v = String(raw?.[f.field] ?? '').trim().slice(0, 200);
      if (q.required && !v) return { ok: false, error: `Vul ook "${f.label}" in.` };
      out[f.field] = v;
    }
    return { ok: true, value: out };
  }
  const need = q.type === 'multi' ? 'Kies er minstens één.' : q.type === 'choice' ? 'Kies een van de mogelijkheden.' : 'Vul dit even in om verder te gaan.';
  if (empty(raw)) return q.required ? { ok: false, error: need } : { ok: true, value: q.type === 'multi' ? [] : '' };
  switch (q.type) {
    case 'choice': {
      const hit = q.options.map(optValue).find((v) => String(v) === String(raw));
      return hit === undefined ? { ok: false, error: 'Kies een van de mogelijkheden.' } : { ok: true, value: hit };
    }
    case 'multi': {
      const all = q.options.map(optValue);
      const list = (Array.isArray(raw) ? raw : []).filter((v) => all.includes(v));
      return list.length || !q.required ? { ok: true, value: [...new Set(list)] } : { ok: false, error: 'Kies er minstens één.' };
    }
    case 'number': {
      const n = Number(String(raw).replace(',', '.'));
      if (!Number.isFinite(n) || n < (q.min ?? -Infinity) || n > (q.max ?? Infinity)) return { ok: false, error: 'Vul een geldig getal in.' };
      return { ok: true, value: Math.round(n * 100) / 100 };
    }
    case 'date': {
      const s = String(raw);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return { ok: false, error: 'Kies een datum.' };
      return { ok: true, value: s };
    }
    case 'tel': {
      const s = String(raw).trim();
      if (s.replace(/\D/g, '').length < 8 || s.length > 30) return { ok: false, error: 'Vul een geldig telefoonnummer in.' };
      return { ok: true, value: s };
    }
    default:
      return { ok: true, value: String(raw).trim().slice(0, q.type === 'textarea' ? 2000 : 200) };
  }
}

// Alle antwoorden → velden voor het kandidaatprofiel.
export function toCandidate(answers) {
  const out = {};
  for (const q of QUESTIONS) {
    const a = answers?.[q.id];
    if (a === undefined) continue;
    if (q.type === 'group') Object.assign(out, a);
    else out[q.field] = a;
  }
  return out;
}
