import { places } from './office.js';
import { TEAM, byRole, FILL } from './team.js';

// Huishoudelijke klusjes die iedereen mag oppakken.
const CHORES = [
  ['koffie', 'Koffie zetten voor het team'],
  ['koffie', 'Nieuwe koffiebonen bijvullen'],
  ['planten', 'Planten water geven'],
];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Vult {bedrijf}, {persoon}, … in. Dezelfde sleutel krijgt in één taak (en de vervolgtaak) dezelfde waarde.
function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ??= pick(FILL[k] || ['?'])));
}

let nextId = 1;

export class TaskBoard {
  constructor() {
    this.tasks = [];
    this.version = 0; // gaat omhoog bij elke wijziging, zodat de UI weet wanneer te hertekenen
    this.refillTimer = 0;
    for (const m of TEAM) this.addForRole(m.key);
  }

  add(title, place, byUser = false, assignee = null, role = null, next = null) {
    const task = { id: nextId++, title, place, role, next, status: 'open', agent: null, assignee, byUser, doneAt: null };
    this.tasks.push(task);
    this.version++;
    return task;
  }

  addForRole(role, title = null) {
    const member = byRole[role];
    if (title) return this.add(title, role, false, null, role);
    const openTitles = new Set(this.tasks.filter((t) => t.status !== 'klaar').map((t) => t.title));
    const vars = {};
    const tpl = pick(member.templates);
    const t = fill(tpl.title, vars);
    if (openTitles.has(t)) return null;
    const next = tpl.next ? { role: tpl.next.role, title: fill(tpl.next.title, vars) } : null;
    return this.add(t, role, false, null, role, next);
  }

  addRandom() {
    if (Math.random() < 0.12) {
      const [place, title] = pick(CHORES);
      if (!this.tasks.some((t) => t.status !== 'klaar' && t.title === title)) this.add(title, place);
      return;
    }
    // het vak met de minste open taken krijgt er een bij
    const load = (m) => this.open.filter((t) => t.role === m.key).length + Math.random() * 0.5;
    const role = [...TEAM].sort((a, b) => load(a) - load(b))[0].key;
    this.addForRole(role);
  }

  get open() { return this.tasks.filter((t) => t.status === 'open'); }
  get busy() { return this.tasks.filter((t) => t.status === 'bezig'); }
  get done() { return this.tasks.filter((t) => t.status === 'klaar').reverse(); }

  claim(task, agent) {
    task.status = 'bezig';
    task.agent = agent;
    this.version++;
  }

  release(task) {
    task.status = 'open';
    task.agent = null;
    this.version++;
  }

  finish(task, clock) {
    task.status = 'klaar';
    task.doneAt = clock;
    this.version++;
    // overdracht naar een collega (bijv. Max kwalificeert een lead → Dex mailt hem)
    if (task.next) {
      const handoff = this.addForRole(task.next.role, task.next.title);
      handoff.from = task.agent;
      this.onHandoff?.(task, handoff);
    }
    this.onFinish?.(task);
    // houd de lijst met afgeronde taken kort
    const done = this.tasks.filter((t) => t.status === 'klaar');
    if (done.length > 30) {
      this.tasks.splice(this.tasks.indexOf(done[0]), 1);
    }
  }

  update(dt) {
    this.refillTimer -= dt;
    if (this.refillTimer <= 0) {
      this.refillTimer = 5 + Math.random() * 5;
      if (this.open.length < 12) this.addRandom();
    }
  }
}

export { places };
