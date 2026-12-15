// Nederlandse vertaling van het Sellbird-dashboard (Connecties → Sellbird). Het koppelscript zet dit als
// sellbird/web/nl.js in de eigen Sellbird-installatie en laadt het in index.html. Het vertaalt alleen wat op het
// scherm staat (tekst, placeholder, title, aria-label); de code en de gegevens van Sellbird blijven ongemoeid.
// Mailteksten, antwoorden van prospects en invoervelden worden nooit aangeraakt.
import DICT from './sellbird-nl-dict.js';

// Zinnen die Sellbird uit stukjes en getallen opbouwt.
const RULES = [
  [/^(\d+) of (\d+) done$/, '$1 van $2 klaar'],
  [/^\+(\d+) this week$/, '+$1 deze week'],
  [/^last (\d+) days$/, 'afgelopen $1 dagen'],
  [/^last (\d+) days · (\d+) scheduled$/, 'afgelopen $1 dagen · $2 ingepland'],
  [/^(\d+) new in (\d+) days$/, '$1 nieuw in $2 dagen'],
  [/^(\d+) more steps? in Set up$/, 'Nog $1 stap(pen) bij Instellen'],
  [/^(\d+) need you$/, '$1 wachten op jou'],
  [/^Updated (.+)\. Refreshes every (\d+) seconds\.$/, 'Bijgewerkt om $1. Ververst elke $2 seconden.'],
  [/^(.+) found (\d+) (?:person|people) in the last day\.(.*)$/, '$1 vond in het afgelopen etmaal $2 mensen.$3'],
  [/^(\d+) emails? (?:is|are) waiting for your OK\.$/, '$1 e-mail(s) wachten op jouw akkoord.'],
  [/^(\d+) (?:thing needs|things need) you\.$/, '$1 ding(en) wachten op jou.'],
  [/^Nothing needs you\.$/, 'Niets wacht op jou.'],
  [/^(\S+) is working; nothing new since yesterday\.$/, '$1 is bezig; niets nieuws sinds gisteren.'],
  [/^(\d+) signals? waiting for your confirmation$/, '$1 signalen wachten op je bevestiging'],
  [/^(\d+) (people|persons?)$/, '$1 mensen'],
  [/^(\d+) emails?$/, '$1 e-mail(s)'],
  [/^(\d+) days? ago$/, '$1 dag(en) geleden'],
  [/^(\d+) hours? ago$/, '$1 uur geleden'],
  [/^(\d+) minutes? ago$/, '$1 minuten geleden'],
];

export function nlScript() {
  const exact = {};
  const frags = [];
  for (const [en, nl] of Object.entries(DICT)) {
    if (!nl || nl === en) continue;
    exact[en] = nl;
    // Stukjes van zinnen (minstens twee woorden) ook binnen een langere tekst vervangen.
    if (/\s/.test(en) && en.length >= 6) frags.push([en, nl]);
  }
  frags.sort((a, b) => b[0].length - a[0].length);
  // Teksten met getallen ("29 signals waiting…") ook herkennen als het getal anders is.
  const nums = {};
  for (const [en, nl] of Object.entries(exact)) {
    const n1 = en.match(/\d+/g) || [];
    const n2 = nl.match(/\d+/g) || [];
    if (n1.length && n1.join() === n2.join()) nums[en.replace(/\d+/g, '#')] = nl.replace(/\d+/g, '#');
  }
  const rules = RULES.map(([re, to]) => [re.source, to]);
  return `/* Sellbird in het Nederlands - gemaakt door Makcs. Vertaalt alleen wat op het scherm staat. */
(function () {
  'use strict';
  var EXACT = ${JSON.stringify(exact)};
  var FRAGS = ${JSON.stringify(frags)};
  var NUMS = ${JSON.stringify(nums)};
  var RULES = ${JSON.stringify(rules)}.map(function (r) { return [new RegExp(r[0]), r[1]]; });
  var FRAG_MAP = {};
  FRAGS.forEach(function (f) { FRAG_MAP[f[0]] = f[1]; });
  function esc(s) { return s.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&'); }
  var FRAG_RE = FRAGS.length ? new RegExp('(^|[^A-Za-z])(' + FRAGS.map(function (f) { return esc(f[0]); }).join('|') + ')(?=$|[^A-Za-z])', 'g') : null;
  // Hier nooit vertalen: mailteksten, antwoorden, berichten van leads, invoer en code.
  var SKIP = 'script,style,textarea,input,pre,code,kbd,[contenteditable],.te-body,.body,.td-body,.draft-mail,.thread-msg,.thread-email,.lead-words,.offer-preview,.tb,[data-no-nl]';
  var EN = /(^|[^A-Za-z'])(the|you|your|you're|to|and|for|of|in|on|with|this|that|these|is|are|was|can|can't|will|won't|have|has|haven't|what|which|it|its|be|not|only|by|or|from|when|until|after|before|all|any|no|yet|here|there|they|them|their|we|our|my|me|do|does|don't|if|at|as|so|than|then|more|new|needs?|need|waiting|signals?|people|person|emails?|found|wrote|sent|thing|things|nothing|day|days|week|ago|left|each|every|one|per|out|up|off|now|just|get|got|set)(?=$|[^A-Za-z'])/i;
  var done = new WeakMap();

  function tr(s, nested) {
    var t = s.replace(/\\s+/g, ' ').trim();
    if (!t || !/[A-Za-z]/.test(t)) return s;
    var lead = s.match(/^\\s*/)[0], trail = s.match(/\\s*$/)[0];
    if (Object.prototype.hasOwnProperty.call(EXACT, t)) return lead + EXACT[t] + trail;
    var shape = t.replace(/\\d+/g, '#');
    if (shape !== t && Object.prototype.hasOwnProperty.call(NUMS, shape)) {
      var got = t.match(/\\d+/g), k = 0;
      return lead + NUMS[shape].replace(/#/g, function () { return got[k++]; }) + trail;
    }
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i][0].test(t)) return lead + t.replace(RULES[i][0], RULES[i][1]) + trail;
    }
    // Meerdere zinnen achter elkaar: elke zin apart, alleen als ze allemaal vertaald kunnen worden.
    if (!nested && /[.!?] +[A-Z0-9]/.test(t)) {
      var parts = t.split(/(?<=[.!?]) +(?=[A-Z0-9])/), ok = true;
      var nl = parts.map(function (p) { var r = tr(p, true); if (r === p && /[A-Za-z]{2}/.test(p)) ok = false; return r; });
      if (ok) return lead + nl.join(' ') + trail;
    }
    if (!FRAG_RE) return s;
    // Alleen vertalen als er daarna geen Engels meer overblijft: half Engels, half Nederlands is erger dan Engels.
    var hit = false;
    var rest = t.replace(FRAG_RE, function (m, pre) { hit = true; return pre + ' '; });
    if (!hit || EN.test(rest)) return s;
    return lead + t.replace(FRAG_RE, function (m, pre, f) { return pre + FRAG_MAP[f]; }) + trail;
  }
  function skip(el) {
    try { return !!(el && el.closest && el.closest(SKIP)); } catch (e) { return false; }
  }
  function textNode(n) {
    if (skip(n.parentElement)) return;
    var v = n.nodeValue;
    if (done.get(n) === v) return;
    var nv = tr(v);
    done.set(n, nv);
    if (nv !== v) n.nodeValue = nv;
  }
  var ATTRS = ['placeholder', 'title', 'aria-label'];
  var SKIP_ATTR = 'script,style,pre,code,[contenteditable],.te-body,.body,.td-body,.draft-mail,.thread-msg,.thread-email,.lead-words,.offer-preview,.tb,[data-no-nl]';
  function attrs(el) {
    try { if (el.closest && el.closest(SKIP_ATTR)) return; } catch (e) { return; }
    for (var i = 0; i < ATTRS.length; i++) {
      var a = el.getAttribute && el.getAttribute(ATTRS[i]);
      if (a) { var nv = tr(a); if (nv !== a) el.setAttribute(ATTRS[i], nv); }
    }
    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && el.value) {
      var v = tr(el.value); if (v !== el.value) el.value = v;
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { textNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { attrs(root); if (skip(root)) return; }
    var w = document.createTreeWalker(root, 5, null);
    var n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) textNode(n);
      else attrs(n);
    }
  }
  function start() {
    document.documentElement.lang = 'nl';
    walk(document.body);
    if (document.title) document.title = tr(document.title);
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'characterData') textNode(m.target);
        else if (m.type === 'attributes') attrs(m.target);
        else for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]);
      }
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
`;
}
