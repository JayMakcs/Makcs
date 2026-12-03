// Eigen uitklaplijst voor alle <select>-keuzelijsten (in plaats van de grijze lijst van de browser).
// De echte <select> blijft bestaan en zichtbaar als knop: waarde, formulieren, filters en
// "change"-meldingen werken dus precies zoals altijd. Alleen de lijst die openklapt is van ons.
// Op een aanraakscherm (telefoon) houden we de keuzelijst van het toestel: die werkt daar het prettigst.

const fine = window.matchMedia('(pointer: fine)');
let pop = null;      // de open lijst
let owner = null;    // de <select> waar hij bij hoort
let items = [];      // [{ el, option }]
let active = -1;     // gemarkeerde regel
let typed = '';
let typedTimer = 0;

const usable = (s) => s instanceof HTMLSelectElement && !s.multiple && s.size <= 1 && !s.disabled;

function close(refocus = true) {
  if (!pop) return;
  pop.remove();
  const s = owner;
  pop = null; owner = null; items = []; active = -1;
  s.classList.remove('sel-open');
  s.setAttribute('aria-expanded', 'false');
  if (refocus) s.focus({ preventScroll: true });
}

function mark(i) {
  if (!items.length) return;
  active = Math.max(0, Math.min(items.length - 1, i));
  items.forEach((it, n) => it.el.classList.toggle('active', n === active));
  items[active].el.scrollIntoView({ block: 'nearest' });
}

function choose(i) {
  const it = items[i];
  if (!it || it.option.disabled) return;
  const s = owner;
  const changed = s.value !== it.option.value;
  s.value = it.option.value;
  close();
  if (changed) {
    s.dispatchEvent(new Event('input', { bubbles: true }));
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function place() {
  if (!pop) return;
  const r = owner.getBoundingClientRect();
  const below = window.innerHeight - r.bottom - 12;
  const above = r.top - 12;
  const up = below < 200 && above > below;
  pop.style.minWidth = `${Math.max(r.width, 160)}px`;
  pop.style.maxHeight = `${Math.max(120, Math.min(320, up ? above : below))}px`;
  pop.style.left = `${Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)}px`;
  pop.style.top = up ? '' : `${r.bottom + 6}px`;
  pop.style.bottom = up ? `${window.innerHeight - r.top + 6}px` : '';
  pop.classList.toggle('up', up);
}

function open(s) {
  if (owner === s) return;
  close(false);
  owner = s;
  pop = document.createElement('div');
  pop.className = 'sel-pop';
  pop.setAttribute('role', 'listbox');
  items = [];
  for (const o of s.options) {
    if (o.hidden) continue;
    const el = document.createElement('div');
    el.className = 'sel-opt';
    el.setAttribute('role', 'option');
    el.textContent = o.textContent;
    if (o.disabled) el.classList.add('disabled');
    if (o.selected) { el.classList.add('selected'); el.setAttribute('aria-selected', 'true'); }
    const idx = items.length;
    el.addEventListener('mousemove', () => { if (active !== idx) mark(idx); });
    el.addEventListener('mousedown', (e) => e.preventDefault()); // focus blijft op de select
    el.addEventListener('click', () => choose(idx));
    pop.append(el);
    items.push({ el, option: o });
  }
  document.body.append(pop);
  s.classList.add('sel-open');
  s.setAttribute('aria-expanded', 'true');
  place();
  mark(Math.max(0, items.findIndex((it) => it.option.selected)));
}

// Klik op een keuzelijst: onze lijst openen in plaats van die van de browser.
document.addEventListener('mousedown', (e) => {
  const s = e.target.closest && e.target.closest('select');
  if (pop && !pop.contains(e.target) && s !== owner) close(false);
  if (!usable(s) || !fine.matches || e.button !== 0) return;
  e.preventDefault();
  s.focus({ preventScroll: true });
  if (owner === s) close(); else open(s);
}, true);

// Toetsenbord.
document.addEventListener('keydown', (e) => {
  const s = e.target;
  if (!pop) {
    if (!usable(s) || !fine.matches) return;
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key) || (e.altKey && e.key === 'ArrowDown')) {
      e.preventDefault();
      open(s);
    }
    return;
  }
  if (s !== owner) return;
  const k = e.key;
  if (k === 'ArrowDown') { e.preventDefault(); mark(active + 1); }
  else if (k === 'ArrowUp') { e.preventDefault(); mark(active - 1); }
  else if (k === 'Home') { e.preventDefault(); mark(0); }
  else if (k === 'End') { e.preventDefault(); mark(items.length - 1); }
  else if (k === 'Enter' || k === ' ') { e.preventDefault(); choose(active); }
  else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  else if (k === 'Tab') close(false);
  else if (k.length === 1 && /\S/.test(k)) {
    // Letters typen springt naar de eerste keuze die zo begint.
    typed += k.toLowerCase();
    clearTimeout(typedTimer);
    typedTimer = setTimeout(() => { typed = ''; }, 700);
    const hit = items.findIndex((it) => it.option.textContent.trim().toLowerCase().startsWith(typed));
    if (hit >= 0) mark(hit);
  }
}, true);

window.addEventListener('resize', () => close(false));
document.addEventListener('scroll', (e) => { if (pop && !pop.contains(e.target)) place(); }, true);
