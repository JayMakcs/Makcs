import { WIDTH, HEIGHT, buildGrid, drawFloor, drawWalls, drawFurniture, drawNotificationWall, lights } from './office.js';
import { Agent } from './agents.js';
import { TaskBoard } from './tasks.js';
import { TEAM } from './team.js';
import { parseOrder } from './commands.js';
import { CommandCenter } from './command-center.js';
import { setupApp, notify } from './notify.js';

const canvas = document.getElementById('office');
const ctx = canvas.getContext('2d');
const stage = canvas.parentElement;
const tooltip = document.getElementById('tooltip');
const clockEl = document.getElementById('clock');
const btnPause = document.getElementById('btn-pause');
const btnSpeed = document.getElementById('btn-speed');

// Starttijd via ?tijd=22 (uur), handig om de avond te bekijken.
const startHour = Number(new URLSearchParams(location.search).get('tijd'));

const grid = buildGrid();
const starts = [{ x: 5, y: 11 }, { x: 13, y: 16 }, { x: 18, y: 12 }, { x: 7, y: 15 }, { x: 22, y: 13 }];

const world = {
  agents: TEAM.map((m, i) => new Agent(m, grid, starts[i])),
  board: new TaskBoard(),
  darkness: 0,
  minutes: (Number.isFinite(startHour) && startHour > 0 ? startHour : 8) * 60,
  clock() {
    const h = Math.floor(this.minutes / 60) % 24;
    const m = Math.floor(this.minutes % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  },
};
const pim = world.agents.find((a) => a.key === 'notifications');

let selected = null;
let paused = false;
let speed = 1;
let hover = null;
let wallPulse = 0;

const esc = (str) => String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const who = (a) => `<b style="color:${a.color}">${a.name}</b>`;

// ---------- commandocentrum ----------
const cc = new CommandCenter({
  world,
  cardsEl: document.getElementById('cards'),
  pipelineEl: document.getElementById('pipeline'),
  feedEl: document.getElementById('feed'),
  onSelect: (agent) => {
    selected = agent;
    showView('kantoor');
  },
});

// Pim houdt de feed bij en stuurt pushmeldingen.
world.board.onFinish = (task) => {
  const a = task.agent;
  if (a === pim && task.role === 'notifications') {
    cc.post({ icon: '🔔', agent: a, time: world.clock(), text: `${who(a)} verstuurde: ${esc(task.title)}` });
  } else {
    cc.post({ icon: '✅', agent: a, time: world.clock(), kind: task.byUser ? 'user' : '', text: `${who(a)} rondde af: ${esc(task.title)}` });
  }
  wallPulse = 1;
  if (task.byUser) notify(`${a.emoji} ${a.name} is klaar`, `${task.title}\n— gemeld door Pim 🔔`);
};
world.board.onHandoff = (task, next) => {
  const to = world.agents.find((a) => a.key === next.role);
  cc.handoff(task, next);
  cc.post({ icon: '↪️', agent: to, time: world.clock(), kind: 'handoff', text: `${who(task.agent)} → ${who(to)}: ${esc(next.title)}` });
};

// ---------- opdrachten (tekstveld) ----------
const orderForm = document.getElementById('order-form');
const orderInput = document.getElementById('order-input');
const orderResult = document.getElementById('order-result');

// Zonder naam of vak: de agent met de kortste wachtrij.
function leastBusy() {
  const load = (a) => cc.queueOf(a).length + (a.task ? 1 : 0);
  return [...world.agents].sort((a, b) => load(a) - load(b))[0];
}

function giveOrder({ title, place, assignee }) {
  const agent = assignee || leastBusy();
  const task = world.board.add(title, place || agent.key, true, agent, assignee ? agent.key : null);
  agent.interrupt(world);
  return { task, agent };
}

orderForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = orderInput.value.trim();
  if (!text) return;
  const orders = parseOrder(text, world.agents);
  if (!orders.length) {
    orderResult.className = 'order-result error';
    orderResult.textContent = `“${text}”: daar kon ik geen taak van maken. Probeer iets als “Max, zoek leads in de horeca”.`;
    return;
  }
  const given = orders.map((o) => ({ ...giveOrder(o), routedBy: o.routedBy }));
  for (const { task, agent, routedBy } of given) {
    const why = routedBy === 'naam' ? '' : routedBy === 'vak' ? ` (vak: ${agent.role.toLowerCase()})` : ' (had tijd)';
    cc.post({ icon: '📝', agent, time: world.clock(), kind: 'user', text: `Opdracht voor ${who(agent)}${why}: ${esc(task.title)}` });
  }
  orderResult.className = 'order-result ok';
  orderResult.textContent = `✓ ${given.map(({ task, agent }) => `${agent.emoji} ${agent.name}: ${task.title}`).join(' · ')}`;
  orderInput.value = '';
});

// ---------- schermen wisselen ----------
const views = {
  kantoor: { tab: document.getElementById('tab-office'), el: document.getElementById('view-office') },
  commandocentrum: { tab: document.getElementById('tab-cc'), el: document.getElementById('view-cc') },
};
let current = null;

function showView(name) {
  if (!views[name]) name = 'kantoor';
  current = name;
  for (const [key, v] of Object.entries(views)) {
    const on = key === name;
    v.el.hidden = !on;
    v.tab.classList.toggle('active', on);
    v.tab.setAttribute('aria-selected', on);
  }
  if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  if (name === 'kantoor') resize();
  else cc.update();
}
for (const [key, v] of Object.entries(views)) v.tab.addEventListener('click', () => showView(key));
window.addEventListener('hashchange', () => showView(location.hash.slice(1)));

// ---------- canvas schalen ----------
function resize() {
  if (stage.hidden) return;
  const dpr = window.devicePixelRatio || 1;
  const cs = getComputedStyle(stage);
  const availW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = window.innerWidth > 760 ? stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) : Infinity;
  const scale = Math.max(0.3, Math.min(availW / WIDTH, availH / HEIGHT));
  canvas.style.width = `${WIDTH * scale}px`;
  canvas.style.height = `${HEIGHT * scale}px`;
  canvas.width = Math.round(WIDTH * scale * dpr);
  canvas.height = Math.round(HEIGHT * scale * dpr);
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
}
new ResizeObserver(resize).observe(stage);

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

// ---------- invoer op het kantoor ----------
function toLogical(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * WIDTH, y: ((e.clientY - r.top) / r.height) * HEIGHT };
}

function agentAt(p) {
  return [...world.agents].sort((a, b) => b.y - a.y).find((a) => a.hitTest(p.x, p.y)) || null;
}

canvas.addEventListener('click', (e) => {
  const a = agentAt(toLogical(e));
  selected = a && a !== selected ? a : null;
});

canvas.addEventListener('mousemove', (e) => {
  hover = agentAt(toLogical(e));
  if (hover) {
    const r = canvas.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const { px, py } = hover.screenPos;
    tooltip.hidden = false;
    tooltip.textContent = `${hover.emoji} ${hover.name} · ${hover.statusText}`;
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
  if (e.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA'].includes(e.target.tagName)) {
    e.preventDefault();
    togglePause();
  }
});

// ---------- installeren + meldingen ----------
setupApp({
  notifyBtn: document.getElementById('btn-notify'),
  installBtn: document.getElementById('btn-install'),
  onMessage: (msg) => cc.post({ icon: 'ℹ️', agent: pim, time: world.clock(), text: esc(msg) }),
});

// ---------- loop ----------
function update(dt) {
  world.minutes += dt * 4; // 1 echte seconde = 4 minuten
  world.darkness = darknessAt(world.minutes);
  world.board.update(dt);
  wallPulse = Math.max(0, wallPulse - dt * 0.7);
  for (const a of world.agents) a.update(dt, world);
}

function render(t) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  drawFloor(ctx);
  drawWalls(ctx, skyColors(world.darkness));
  drawNotificationWall(ctx, wallPulse, cc.feedCount);
  drawFurniture(ctx, t);

  const sorted = [...world.agents].sort((a, b) => a.screenPos.py - b.screenPos.py);
  for (const a of sorted) a.draw(ctx, t, a === selected || a === hover);

  // nachtfilter + lampen
  const d = world.darkness;
  if (d > 0) {
    ctx.fillStyle = `rgba(12, 16, 48, ${d * 0.45})`;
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
}

let last = performance.now();
let simTime = 0;
let uiTick = 0;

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
  if (current === 'kantoor') render(simTime);
  uiTick -= dt;
  if (uiTick <= 0) {
    if (current === 'commandocentrum') cc.update();
    clockEl.textContent = world.clock();
    uiTick = 0.25;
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

cc.post({ icon: '🔔', agent: pim, time: world.clock(), text: `${who(pim)}: goedemorgen! Het team is begonnen. Ik houd je hier op de hoogte.` });
showView(location.hash.slice(1));
requestAnimationFrame(frame);
