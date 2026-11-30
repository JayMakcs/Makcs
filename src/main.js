import { WIDTH, HEIGHT, buildGrid, drawFloor, drawWalls, drawFurniture, lights } from './room.js';
import { Agent } from './agents.js';
import { TaskBoard, places } from './tasks.js';
import { PushToTalk, voiceSupported } from './voice.js';
import { parseSpeech } from './commands.js';
import { setupApp, notify } from './notify.js';

const AGENTS = [
  { name: 'Ada', role: 'Planner', color: '#d9534f', light: '#f0a3a0', accent: '#ffe08a', likes: { window: 3, plant: 3, eat3: 2 } },
  { name: 'Bram', role: 'Coder', color: '#3f7fd6', light: '#9cc2f2', accent: '#6ee7a0', likes: { desk1: 4, desk2: 3, coffee: 2 } },
  { name: 'Cleo', role: 'Researcher', color: '#8a5bd6', light: '#c7adf0', accent: '#7fe3ff', likes: { books: 4, sofa2: 2, plant2: 2 } },
  { name: 'Dex', role: 'Reviewer', color: '#d9962b', light: '#f2cf8f', accent: '#ff8ac2', likes: { server: 4, coffee: 3, stove: 2 } },
];

const canvas = document.getElementById('room');
const ctx = canvas.getContext('2d');
const stage = canvas.parentElement;
const tooltip = document.getElementById('tooltip');
const list = document.getElementById('agent-list');
const clockEl = document.getElementById('clock');
const btnPause = document.getElementById('btn-pause');
const btnSpeed = document.getElementById('btn-speed');

// Starttijd via ?tijd=22 (uur), handig om de avond te bekijken.
const startHour = Number(new URLSearchParams(location.search).get('tijd'));

const grid = buildGrid();
const starts = [{ x: 8, y: 15 }, { x: 14, y: 15 }, { x: 18, y: 17 }, { x: 10, y: 17 }];

const world = {
  agents: AGENTS.map((def, i) => new Agent(def, grid, starts[i])),
  board: new TaskBoard(),
  chatCooldown: 0,
  darkness: 0,
  minutes: (Number.isFinite(startHour) && startHour > 0 ? startHour : 8) * 60,
  timers: [],
  later(delay, fn) { this.timers.push({ t: delay, fn }); },
  clock() {
    const h = Math.floor(this.minutes / 60) % 24;
    const m = Math.floor(this.minutes % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  },
};

let selected = null;
let paused = false;
let speed = 1;
let hover = null;

// ---------- canvas schalen ----------
function resize() {
  const dpr = window.devicePixelRatio || 1;
  const cs = getComputedStyle(stage);
  const availW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = window.innerWidth > 760 ? stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) : Infinity;
  const scale = Math.max(0.3, Math.min(availW / WIDTH, availH / HEIGHT));
  canvas.style.width = `${WIDTH * scale}px`;
  canvas.style.height = `${HEIGHT * scale}px`;
  canvas.width = Math.round(WIDTH * scale * dpr);
  canvas.height = Math.round(HEIGHT * scale * dpr);
  canvas.logicalWidth = WIDTH;
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
}
new ResizeObserver(resize).observe(stage);
resize();

// ---------- dag/nacht ----------
function darknessAt(min) {
  const h = (min / 60) % 24;
  if (h >= 7 && h < 18) return 0;
  if (h >= 18 && h < 21) return (h - 18) / 3;
  if (h >= 21 || h < 5) return 1;
  return 1 - (h - 5) / 2; // 5–7 zonsopgang
}

function skyColors(d) {
  const mix = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * d));
  const top = mix([135, 200, 245], [20, 28, 64]);
  const bottom = mix([200, 232, 250], [52, 48, 98]);
  return [`rgb(${top})`, `rgb(${bottom})`];
}

// ---------- strook rechts ----------
const esc = (str) => str.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const cards = world.agents.map((agent) => {
  const li = document.createElement('li');
  li.className = 'agent-card';
  li.innerHTML = `
    <span class="dot" style="background:${agent.color}"></span>
    <span class="agent-name">${agent.name}<small>${agent.role}</small></span>
    <span class="agent-done"></span>
    <span class="agent-status"></span>`;
  li.addEventListener('click', () => select(agent));
  list.appendChild(li);
  return { agent, li, status: li.querySelector('.agent-status'), done: li.querySelector('.agent-done') };
});

const lists = {
  busy: document.getElementById('list-busy'),
  open: document.getElementById('list-open'),
  done: document.getElementById('list-done'),
};
const counts = {
  busy: document.getElementById('count-busy'),
  open: document.getElementById('count-open'),
  done: document.getElementById('count-done'),
};

const placeSelect = document.getElementById('task-place');
for (const [key, p] of Object.entries(places)) {
  placeSelect.add(new Option(`${p.emoji} ${p.label}`, key));
}
document.getElementById('task-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('task-title');
  const title = input.value.trim();
  if (!title) return;
  giveOrder({ title, place: placeSelect.value, assignee: null });
  input.value = '';
});

const who = (a) => `<span class="who"><span class="dot" style="background:${a.color}"></span>${a.name}</span>`;
const placeLabel = (key) => `${places[key].emoji} ${places[key].label}`;

function renderTask(t) {
  const cls = ['task', t.byUser ? 'user' : '', t.status === 'klaar' ? 'done' : ''].join(' ');
  let meta = placeLabel(t.place);
  if (t.status === 'open' && t.assignee) meta = `voor ${who(t.assignee)} · ${meta}`;
  if (t.status === 'bezig') meta = `${who(t.agent)} · ${meta}`;
  if (t.status === 'klaar') meta = `${who(t.agent)} · ${t.doneAt}`;
  const bar = t.status === 'bezig'
    ? `<div class="bar"><span data-task="${t.id}" style="background:${t.agent.color}"></span></div>`
    : '';
  return `<li class="${cls}"><div class="title">${esc(t.title)}</div><div class="meta">${meta}</div>${bar}</li>`;
}

let renderedVersion = -1;
function renderTasks() {
  const b = world.board;
  if (b.version === renderedVersion) return;
  renderedVersion = b.version;
  const groups = { busy: b.busy, open: b.open, done: b.done.slice(0, 8) };
  const emptyText = { busy: 'Niemand is met een taak bezig.', open: 'Geen open taken.', done: 'Nog niets afgerond.' };
  for (const key of Object.keys(groups)) {
    lists[key].innerHTML = groups[key].length
      ? groups[key].map(renderTask).join('')
      : `<li class="empty">${emptyText[key]}</li>`;
  }
  counts.busy.textContent = b.busy.length;
  counts.open.textContent = b.open.length;
  counts.done.textContent = b.done.length;
}

function updateSidebar() {
  for (const c of cards) {
    const text = c.agent.statusText;
    if (c.status.textContent !== text) c.status.textContent = text;
    c.done.textContent = `${c.agent.done} ✓`;
    c.li.classList.toggle('selected', c.agent === selected);
  }
  renderTasks();
  for (const t of world.board.busy) {
    const el = lists.busy.querySelector(`[data-task="${t.id}"]`);
    if (el) el.style.width = `${Math.round(t.agent.progress * 100)}%`;
  }
  clockEl.textContent = world.clock();
}

// Nieuwe opdracht: op het bord zetten en meteen iemand van de bank halen.
// Een agent die net is vrijgemaakt voor een opdracht, sla je over bij de volgende.
const reserved = new Set();
function giveOrder({ title, place, assignee }) {
  const task = world.board.add(title, place, true, assignee);
  if (assignee) {
    assignee.interrupt(world);
  } else {
    const dist = (a) => Math.hypot(a.x - 13, a.y - 13);
    const candidate = world.agents
      .filter((a) => !a.task?.byUser && !reserved.has(a))
      .sort((a, b) => Boolean(a.task) - Boolean(b.task) || dist(a) - dist(b))[0];
    if (candidate && candidate.interrupt(world)) {
      reserved.add(candidate);
      setTimeout(() => reserved.delete(candidate), 1500);
    }
  }
  return task;
}

// ---------- push-to-talk (houd T ingedrukt) ----------
const mic = document.getElementById('mic');
const micText = document.getElementById('mic-text');
const micBtn = document.getElementById('mic-btn');
const isTouch = window.matchMedia('(pointer: coarse)').matches;
if (isTouch) micText.textContent = 'Houd de microfoon ingedrukt om een opdracht te geven';
const IDLE_HTML = micText.innerHTML;
let micResetTimer = null;

function micState(state, html) {
  clearTimeout(micResetTimer);
  mic.className = `mic ${state}`;
  micText.innerHTML = html;
  if (state && state !== 'listening') {
    micResetTimer = setTimeout(() => micState('', IDLE_HTML), { error: 5000, info: 7000 }[state] || 4000);
  }
}

const ptt = new PushToTalk({
  onStart: () => micState('listening', isTouch ? 'Ik luister… laat los als je klaar bent' : 'Ik luister… laat <kbd>T</kbd> los als je klaar bent'),
  onInterim: (text) => micState('listening', `“${esc(text)}”`),
  onError: (msg) => micState('error', esc(msg)),
  onResult: (text) => {
    if (mic.classList.contains('error')) return;
    if (!text) return micState('error', 'Ik hoorde niets. Probeer het nog eens.');
    const orders = parseSpeech(text, world.agents);
    if (!orders.length) return micState('error', `“${esc(text)}” — daar kon ik geen taak van maken.`);
    orders.forEach(giveOrder);
    const summary = orders.map((o) => `${esc(o.title)}${o.assignee ? ` → ${o.assignee.name}` : ''}`).join(' · ');
    micState('result', `✓ ${orders.length === 1 ? 'Taak' : `${orders.length} taken`}: ${summary}`);
  },
});

// ---------- installeren + meldingen ----------
setupApp({
  notifyBtn: document.getElementById('btn-notify'),
  installBtn: document.getElementById('btn-install'),
  onMessage: (msg) => micState('info', esc(msg)),
});

// Seintje als een agent een taak van jou heeft afgerond.
world.board.onFinish = (task) => {
  if (task.byUser) notify(`${task.agent.name} is klaar ✅`, task.title);
};

if (!voiceSupported) {
  micState('', 'Spraak werkt niet in deze browser (gebruik Chrome, Edge of Safari)');
  micBtn.disabled = true;
}

const isTyping = (el) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyT' || e.repeat || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  ptt.start();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyT') ptt.stop();
});
window.addEventListener('blur', () => ptt.stop());
micBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  micBtn.setPointerCapture(e.pointerId);
  ptt.start();
});
micBtn.addEventListener('pointerup', () => ptt.stop());
micBtn.addEventListener('pointercancel', () => ptt.stop());

function select(agent) {
  selected = selected === agent ? null : agent;
}

// ---------- invoer ----------
function toLogical(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * WIDTH, y: ((e.clientY - r.top) / r.height) * HEIGHT };
}

function agentAt(p) {
  return [...world.agents].sort((a, b) => b.y - a.y).find((a) => a.hitTest(p.x, p.y)) || null;
}

canvas.addEventListener('click', (e) => {
  const a = agentAt(toLogical(e));
  if (a) select(a);
  else selected = null;
});

canvas.addEventListener('mousemove', (e) => {
  hover = agentAt(toLogical(e));
  if (hover) {
    const r = canvas.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const { px, py } = hover.screenPos;
    tooltip.hidden = false;
    tooltip.textContent = `${hover.name} · ${hover.statusText}`;
    tooltip.style.left = `${r.left - sr.left + (px / WIDTH) * r.width}px`;
    tooltip.style.top = `${r.top - sr.top + ((py - 44) / HEIGHT) * r.height}px`;
  } else {
    tooltip.hidden = true;
  }
});
canvas.addEventListener('mouseleave', () => { hover = null; tooltip.hidden = true; });

function togglePause() {
  paused = !paused;
  btnPause.textContent = paused ? '▶' : '⏸';
}
btnPause.addEventListener('click', togglePause);
btnSpeed.addEventListener('click', () => {
  speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
  btnSpeed.textContent = `${speed}×`;
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON'].includes(e.target.tagName)) {
    e.preventDefault();
    togglePause();
  }
});

// ---------- loop ----------
function update(dt) {
  world.minutes += dt * 4; // 1 echte seconde = 4 minuten
  world.darkness = darknessAt(world.minutes);
  world.chatCooldown -= dt;
  world.board.update(dt);
  for (const tm of world.timers) tm.t -= dt;
  for (const tm of world.timers.filter((x) => x.t <= 0)) tm.fn();
  world.timers = world.timers.filter((x) => x.t > 0);
  for (const a of world.agents) a.update(dt, world);
}

function render(t) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  drawFloor(ctx);
  drawWalls(ctx, skyColors(world.darkness));
  drawFurniture(ctx, t);

  const sorted = [...world.agents].sort((a, b) => a.screenPos.py - b.screenPos.py);
  for (const a of sorted) a.draw(ctx, t, a === selected || a === hover);

  // nachtfilter + lampen
  const d = world.darkness;
  if (d > 0) {
    ctx.fillStyle = `rgba(12, 16, 48, ${d * 0.5})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const l of lights) {
      const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      g.addColorStop(0, `rgba(${l.color}, ${0.28 * d})`);
      g.addColorStop(1, `rgba(${l.color}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }
    ctx.restore();
  }

  for (const a of sorted) a.drawLabel(ctx, a === selected);
  for (const a of sorted) a.drawBubble(ctx);
}

let last = performance.now();
let simTime = 0;
let sidebarTick = 0;

// Laat de tijd doorlopen in stapjes van max. 50 ms (ook na een tijd op de achtergrond).
function advance(seconds) {
  if (paused) return;
  let left = Math.min(seconds, 15 * 60) * speed; // max. 15 minuten inhalen
  while (left > 0) {
    const step = Math.min(0.05, left);
    update(step);
    left -= step;
  }
  simTime += Math.min(seconds, 15 * 60) * speed;
}

function frame(now) {
  const dt = Math.max(0, (now - last) / 1000);
  last = now;
  advance(dt);
  render(simTime);
  sidebarTick -= dt;
  if (sidebarTick <= 0) {
    updateSidebar();
    sidebarTick = 0.2;
  }
  requestAnimationFrame(frame);
}

// Op de achtergrond tekent de browser niet, maar we laten de agents wel doorwerken,
// zodat je een melding krijgt als je taak af is.
setInterval(() => {
  if (!document.hidden) return;
  const now = performance.now();
  advance(Math.max(0, (now - last) / 1000));
  last = now;
}, 1000);

requestAnimationFrame(frame);
