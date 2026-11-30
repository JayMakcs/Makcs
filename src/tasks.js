import { places } from './room.js';

// Voorbeeldtaken die vanzelf op het bord verschijnen.
const TEMPLATES = [
  ['bureau', 'Zoekfunctie bouwen'],
  ['bureau', 'Login-scherm refactoren'],
  ['bureau', 'Bug #{n} fixen'],
  ['bureau', 'Flaky test onderzoeken'],
  ['bureau', 'API-endpoint voor rapportages'],
  ['tafel', 'Code review van PR #{n}'],
  ['tafel', 'Planning voor morgen maken'],
  ['tafel', 'Retro voorbereiden'],
  ['boeken', 'Docs lezen over caching'],
  ['boeken', 'Onderzoek: nieuwe library'],
  ['server', 'Servers controleren'],
  ['server', 'Logs doorspitten'],
  ['keuken', 'Koffie zetten voor iedereen'],
  ['keuken', 'Lunch koken'],
  ['planten', 'Planten water geven'],
];

let nextId = 1;

export class TaskBoard {
  constructor() {
    this.tasks = [];
    this.version = 0; // gaat omhoog bij elke wijziging, zodat de UI weet wanneer te hertekenen
    this.refillTimer = 0;
    for (let i = 0; i < 5; i++) this.addRandom();
  }

  add(title, place, byUser = false, assignee = null) {
    const task = { id: nextId++, title, place, status: 'open', agent: null, assignee, byUser, doneAt: null };
    this.tasks.push(task);
    this.version++;
    return task;
  }

  addRandom() {
    const openTitles = new Set(this.open.map((t) => t.title));
    const pool = TEMPLATES.filter(([, title]) => !openTitles.has(title));
    const [place, title] = pool[Math.floor(Math.random() * pool.length)];
    this.add(title.replace('{n}', 100 + Math.floor(Math.random() * 900)), place);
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
    this.onFinish?.(task);
    // houd de lijst met afgeronde taken kort
    const done = this.tasks.filter((t) => t.status === 'klaar');
    if (done.length > 12) {
      this.tasks.splice(this.tasks.indexOf(done[0]), 1);
    }
  }

  update(dt) {
    this.refillTimer -= dt;
    if (this.refillTimer <= 0) {
      this.refillTimer = 12 + Math.random() * 10;
      if (this.open.length < 6) this.addRandom();
    }
  }
}

export { places };
