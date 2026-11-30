import { WIDTH, HEIGHT, buildGrid, drawFloor, drawWalls, drawFurniture, lights } from './room.js';
import { Agent } from './agents.js';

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
const starts = [{ x: 18, y: 10 }, { x: 22, y: 16 }, { x: 30, y: 18 }, { x: 12, y: 17 }];

const world = {
  agents: AGENTS.map((def, i) => new Agent(def, grid, starts[i])),
  chatCooldown: 0,
  darkness: 0,
  minutes: (Number.isFinite(startHour) && startHour > 0 ? startHour : 8) * 60,
  timers: [],
  later(delay, fn) { this.timers.push({ t: delay, fn }); },
};

let selected = null;
let paused = false;
let speed = 1;
let hover = null;

// ---------- canvas schalen ----------
function resize() {
  const dpr = window.devicePixelRatio || 1;
  const scale = Math.min(stage.clientWidth / WIDTH, (stage.clientHeight || Infinity) / HEIGHT, 1.6);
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

// ---------- sidebar ----------
const cards = world.agents.map((agent) => {
  const li = document.createElement('li');
  li.className = 'agent-card';
  li.innerHTML = `
    <div class="agent-head">
      <span class="dot" style="background:${agent.color}"></span>
      <span class="agent-name">${agent.name}</span>
      <span class="agent-role">${agent.role}</span>
    </div>
    <div class="agent-status"></div>
    <div class="bar"><span style="background:${agent.color}"></span></div>`;
  li.addEventListener('click', () => select(agent));
  list.appendChild(li);
  return { agent, li, status: li.querySelector('.agent-status'), bar: li.querySelector('.bar > span') };
});

function updateSidebar() {
  for (const c of cards) {
    const text = c.agent.statusText;
    if (c.status.textContent !== text) c.status.textContent = text;
    c.bar.style.width = `${Math.round(c.agent.progress * 100)}%`;
    c.li.classList.toggle('selected', c.agent === selected);
  }
  const h = Math.floor(world.minutes / 60) % 24;
  const m = Math.floor(world.minutes % 60);
  clockEl.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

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
  btnPause.textContent = paused ? '▶ Verder' : '⏸ Pauze';
}
btnPause.addEventListener('click', togglePause);
btnSpeed.addEventListener('click', () => {
  speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
  btnSpeed.textContent = `${speed}×`;
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && e.target === document.body) {
    e.preventDefault();
    togglePause();
  }
});

// ---------- loop ----------
function update(dt) {
  world.minutes += dt * 4; // 1 echte seconde = 4 minuten
  world.darkness = darknessAt(world.minutes);
  world.chatCooldown -= dt;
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
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused) {
    for (let i = 0; i < speed; i++) update(dt);
    simTime += dt * speed;
  }
  render(simTime);
  sidebarTick -= dt;
  if (sidebarTick <= 0) {
    updateSidebar();
    sidebarTick = 0.15;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
