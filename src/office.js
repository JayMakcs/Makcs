// Indeling en tekenwerk van het kantoor (bovenaanzicht). Alles in tegels (T px per tegel).

export const T = 24;
export const COLS = 28;
export const ROWS = 28;
export const WIDTH = COLS * T;
export const HEIGHT = ROWS * T;

// Vloerzones met een label, puur voor het overzicht.
const zones = [
  { x: 1, y: 1, w: 9, h: 7, color: 'rgba(63, 127, 214, .13)', label: 'Sales' },
  { x: 10, y: 1, w: 9, h: 7, color: 'rgba(63, 158, 107, .13)', label: 'Marketing & Recruitment' },
  { x: 20, y: 1, w: 7, h: 9, color: 'rgba(217, 150, 43, .13)', label: 'Vergaderruimte' },
  { x: 20, y: 16, w: 7, h: 11, color: 'rgba(217, 83, 79, .13)', label: 'Meldingen' },
  { x: 1, y: 18, w: 14, h: 9, color: 'rgba(138, 91, 214, .11)', label: 'Lounge & koffie', top: true },
];

// Bureaus: wie er zit, en waar de stoel staat.
const desks = [
  { id: 'deskDex', x: 2, y: 2, owner: 'Dex', color: '#d9962b' },
  { id: 'deskMax', x: 6, y: 2, owner: 'Max', color: '#3f7fd6' },
  { id: 'deskSem', x: 11, y: 2, owner: 'Sem', color: '#c2477a' },
  { id: 'deskTom', x: 15, y: 2, owner: 'Tom', color: '#3f9e6b' },
  { id: 'deskPim', x: 21, y: 20, owner: 'Pim', color: '#d9534f' },
];

// Meubels: solid = agents kunnen er niet doorheen lopen.
export const furniture = [
  { id: 'rug', x: 8, y: 10, w: 9, h: 5, solid: false, draw: drawRug },
  ...desks.map((d) => ({ id: d.id, x: d.x, y: d.y, w: 3, h: 2, solid: true, draw: (ctx, x, y, w, h, t) => drawDesk(ctx, x, y, w, h, t, d) })),
  { id: 'glass', x: 19, y: 1, w: 1, h: 5, solid: true, draw: drawGlass },
  { id: 'meetTable', x: 21, y: 3, w: 5, h: 2, solid: true, draw: drawMeetingTable },
  { id: 'sofa', x: 2, y: 25, w: 6, h: 2, solid: true, draw: drawSofa },
  { id: 'lowTable', x: 3, y: 20, w: 4, h: 2, solid: true, draw: drawLowTable },
  { id: 'counter', x: 9, y: 25, w: 4, h: 2, solid: true, draw: drawCounter },
  { id: 'cooler', x: 14, y: 25, w: 1, h: 2, solid: true, draw: drawCooler },
  { id: 'server', x: 26, y: 17, w: 1, h: 4, solid: true, draw: drawServerRack },
  { id: 'plantA', x: 1, y: 8, w: 2, h: 2, solid: true, draw: drawPlant },
  { id: 'plantB', x: 25, y: 7, w: 2, h: 2, solid: true, draw: drawPlant },
  { id: 'plantC', x: 18, y: 25, w: 2, h: 2, solid: true, draw: drawPlant },
  { id: 'plantD', x: 17, y: 8, w: 2, h: 2, solid: true, draw: drawPlant },
];

const meetChairs = [[22, 2], [24, 2], [22, 5], [24, 5], [20, 3], [26, 4]];
const DOOR_X = 15;

// Plekken waar agents iets doen. leisure = pauze (geen taak).
export const activities = [
  // bureaus (stoel onder het bureau, kijkt naar boven)
  { id: 'deskDex', x: 3, y: 4, pose: 'sit', face: 'up', label: 'werkt aan zijn bureau', dur: [10, 18] },
  { id: 'deskMax', x: 7, y: 4, pose: 'sit', face: 'up', label: 'werkt aan zijn bureau', dur: [10, 18] },
  { id: 'deskSem', x: 12, y: 4, pose: 'sit', face: 'up', label: 'werkt aan zijn bureau', dur: [10, 18] },
  { id: 'deskTom', x: 16, y: 4, pose: 'sit', face: 'up', label: 'werkt aan zijn bureau', dur: [10, 18] },
  { id: 'deskPim', x: 22, y: 22, pose: 'sit', face: 'up', label: 'zit achter de meldingenconsole', dur: [8, 14] },
  // vergadertafel
  { id: 'meet1', x: 22, y: 2, pose: 'sit', face: 'down', label: 'zit in de vergaderruimte', dur: [10, 16] },
  { id: 'meet2', x: 24, y: 2, pose: 'sit', face: 'down', label: 'zit in de vergaderruimte', dur: [10, 16] },
  { id: 'meet3', x: 22, y: 5, pose: 'sit', face: 'up', label: 'zit in de vergaderruimte', dur: [10, 16] },
  { id: 'meet4', x: 24, y: 5, pose: 'sit', face: 'up', label: 'zit in de vergaderruimte', dur: [10, 16] },
  // meldingenhoek
  { id: 'server', x: 25, y: 18, pose: 'stand', face: 'right', label: 'checkt de meldingenserver', dur: [5, 9] },
  // klusjes
  { id: 'coffee1', x: 10, y: 24, pose: 'stand', face: 'down', label: 'zet koffie', dur: [4, 8] },
  { id: 'coffee2', x: 12, y: 24, pose: 'stand', face: 'down', label: 'zet koffie', dur: [4, 8] },
  { id: 'plantA', x: 3, y: 9, pose: 'stand', face: 'left', label: 'geeft de plant water', dur: [3, 6] },
  { id: 'plantB', x: 24, y: 8, pose: 'stand', face: 'right', label: 'geeft de plant water', dur: [3, 6] },
  // pauze
  { id: 'sofa1', x: 3, y: 24, pose: 'sit', face: 'up', label: 'zit op de bank', dur: [6, 12], leisure: true },
  { id: 'sofa2', x: 5, y: 24, pose: 'sit', face: 'up', label: 'zit op de bank', dur: [6, 12], leisure: true },
  { id: 'sofa3', x: 7, y: 24, pose: 'sit', face: 'up', label: 'zit op de bank', dur: [6, 12], leisure: true },
  { id: 'cooler', x: 14, y: 24, pose: 'stand', face: 'down', label: 'haalt water', dur: [3, 6], leisure: true },
  { id: 'window', x: 14, y: 1, pose: 'stand', face: 'up', label: 'kijkt uit het raam', dur: [4, 8], leisure: true },
  { id: 'rug', x: 12, y: 12, pose: 'stand', face: 'down', label: 'staat even op het plein', dur: [3, 6], leisure: true },
];

// Plekken waar taken uitgevoerd worden, per vak (en een paar klusjes).
export const places = {
  outreach: { label: 'Bureau Dex', spots: ['deskDex'] },
  leads: { label: 'Bureau Max', spots: ['deskMax'] },
  marketing: { label: 'Bureau Sem', spots: ['deskSem', 'meet1', 'meet3'] },
  recruitment: { label: 'Bureau Tom', spots: ['deskTom', 'meet2', 'meet4'] },
  notifications: { label: 'Meldingenhoek', spots: ['deskPim', 'server'] },
  koffie: { label: 'Koffiehoek', spots: ['coffee1', 'coffee2'] },
  planten: { label: 'Planten', spots: ['plantA', 'plantB'] },
};

export function buildGrid() {
  const walkable = new Uint8Array(COLS * ROWS);
  for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) walkable[y * COLS + x] = 1;
  for (const f of furniture) {
    if (!f.solid) continue;
    for (let y = f.y; y < f.y + f.h; y++) for (let x = f.x; x < f.x + f.w; x++) walkable[y * COLS + x] = 0;
  }
  const grid = { cols: COLS, rows: ROWS, walkable };
  for (const a of activities) {
    if (!walkable[a.y * COLS + a.x]) console.warn('Activiteitplek niet beloopbaar:', a.id);
  }
  return grid;
}

// ---------- tekenen ----------

export function drawFloor(ctx) {
  // lichte tapijttegels
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#d9d6cf' : '#d3d0c8';
      ctx.fillRect(x * T, y * T, T, T);
    }
  }
  ctx.font = '600 10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (const z of zones) {
    roundRect(ctx, z.x * T + 2, z.y * T + 2, z.w * T - 4, z.h * T - 4, 10, z.color);
  }
  for (const z of zones) {
    ctx.fillStyle = 'rgba(40, 42, 52, .45)';
    const lx = z.x * T + 8;
    ctx.fillText(z.label.toUpperCase(), lx, z.top ? z.y * T + 8 : (z.y + z.h) * T - 16);
  }
}

export function drawWalls(ctx, sky) {
  ctx.fillStyle = '#3b3f52';
  ctx.fillRect(0, 0, WIDTH, T);
  ctx.fillRect(0, HEIGHT - T, WIDTH, T);
  ctx.fillRect(0, 0, T, HEIGHT);
  ctx.fillRect(WIDTH - T, 0, T, HEIGHT);
  ctx.fillStyle = '#555b74';
  ctx.fillRect(0, 0, WIDTH, 4);
  ctx.fillRect(0, HEIGHT - 4, WIDTH, 4);
  ctx.fillRect(0, 0, 4, HEIGHT);
  ctx.fillRect(WIDTH - 4, 0, 4, HEIGHT);

  // ramen
  drawWindow(ctx, 2 * T, 2, 7 * T, T - 4, sky);
  drawWindow(ctx, 11 * T, 2, 7 * T, T - 4, sky);
  drawWindow(ctx, 2, 12 * T, T - 4, 5 * T, sky);
  drawWindow(ctx, WIDTH - T + 2, 2 * T, T - 4, 5 * T, sky);

  // whiteboard in de vergaderruimte
  roundRect(ctx, 20.5 * T, 3, 6 * T, T - 6, 2, '#f7f7f4');
  ctx.strokeStyle = '#3f7fd6'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(20.9 * T, 14); ctx.lineTo(22.3 * T, 9); ctx.lineTo(23.6 * T, 13); ctx.lineTo(25 * T, 7); ctx.stroke();
  ctx.fillStyle = '#c2477a'; ctx.fillRect(25.6 * T, 7, 14, 8);

  // deur
  ctx.fillStyle = '#8a5a35';
  ctx.fillRect(DOOR_X * T, HEIGHT - T, 3 * T, T);
  ctx.fillStyle = '#6c4426';
  ctx.fillRect(DOOR_X * T + 3, HEIGHT - T + 3, 3 * T - 6, T - 6);
  ctx.fillStyle = '#e8c36a';
  ctx.beginPath(); ctx.arc((DOOR_X + 2.5) * T, HEIGHT - T / 2, 2.5, 0, Math.PI * 2); ctx.fill();
  roundRect(ctx, DOOR_X * T + 4, HEIGHT - 2 * T + 4, 3 * T - 8, T - 6, 4, '#7d6b55');
}

// Scherm op de muur van de meldingenhoek dat oplicht als Pim iets meldt.
export function drawNotificationWall(ctx, pulse, count) {
  const x = 20.5 * T;
  const y = HEIGHT - T + 2;
  const w = 6 * T;
  const h = T - 4;
  roundRect(ctx, x, y, w, h, 6, '#1b1d26');
  const glow = Math.max(0, pulse);
  roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 4, `rgba(217, 83, 79, ${0.25 + glow * 0.6})`);
  ctx.font = '600 11px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(`🔔 ${count} meldingen`, x + w / 2, y + h / 2 + 1);
}

function drawWindow(ctx, x, y, w, h, sky) {
  ctx.fillStyle = '#e6e8f0';
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, sky[0]);
  g.addColorStop(1, sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#e6e8f0';
  if (w > h) for (let i = 1; i < 4; i++) ctx.fillRect(x + (w * i) / 4 - 1, y, 2, h);
  else for (let i = 1; i < 3; i++) ctx.fillRect(x, y + (h * i) / 3 - 1, w, 2);
}

export function drawFurniture(ctx, t) {
  for (const [cx, cy] of meetChairs) chair(ctx, cx * T + T / 2, cy * T + T / 2, '#8d5f3b');
  for (const f of furniture) {
    ctx.save();
    f.draw(ctx, f.x * T, f.y * T, f.w * T, f.h * T, t);
    ctx.restore();
  }
}

function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}

function shadow(ctx, x, y, w, h, r = 6) {
  roundRect(ctx, x + 3, y + 5, w, h, r, 'rgba(30, 30, 40, .2)');
}

function chair(ctx, cx, cy, color = '#30333f') {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(cx, cy + 2, 10, 0, Math.PI * 2); ctx.fill();
}

function drawDesk(ctx, x, y, w, h, t, desk) {
  chair(ctx, x + w / 2, y + h + T / 2);
  shadow(ctx, x, y, w, h, 4);
  roundRect(ctx, x, y, w, h, 4, '#eceae4');
  ctx.fillStyle = desk.color;
  ctx.fillRect(x, y + h - 4, w, 4);
  // monitor
  const cx = x + w / 2;
  roundRect(ctx, cx - 22, y + 5, 44, 12, 3, '#1d1f27');
  ctx.fillStyle = Math.sin(t * 2.5 + x) > 0 ? '#6ee7a0' : '#4ac3ff';
  ctx.fillRect(cx - 18, y + 8, 26, 2);
  ctx.fillStyle = 'rgba(255,255,255,.5)';
  ctx.fillRect(cx - 18, y + 12, 16, 2);
  // toetsenbord + naambordje
  roundRect(ctx, cx - 14, y + 24, 28, 8, 2, '#cfcac0');
  ctx.font = '700 8px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = desk.color;
  ctx.fillText(desk.owner, x + 4, y + 28);
  // mok
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x + w - 9, y + 27, 4, 0, Math.PI * 2); ctx.fill();
}

function drawRug(ctx, x, y, w, h) {
  roundRect(ctx, x, y, w, h, 18, '#4a5578');
  roundRect(ctx, x + 8, y + 8, w - 16, h - 16, 12, null, 'rgba(244, 184, 96, .7)');
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(244, 184, 96, .85)';
  ctx.fillText('◆', x + w / 2, y + h / 2 - 8);
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(233, 234, 240, .75)';
  ctx.fillText('AGENT KANTOOR', x + w / 2, y + h / 2 + 14);
}

function drawGlass(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(170, 210, 240, .55)';
  ctx.fillRect(x + w / 2 - 3, y, 6, h);
  ctx.fillStyle = 'rgba(255, 255, 255, .7)';
  ctx.fillRect(x + w / 2 - 1, y, 2, h);
}

function drawMeetingTable(ctx, x, y, w, h) {
  shadow(ctx, x, y, w, h, 14);
  roundRect(ctx, x, y, w, h, 14, '#a8744a');
  roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 10, '#b98457');
  // laptop + notitieblokken
  roundRect(ctx, x + w / 2 - 14, y + h / 2 - 9, 28, 18, 3, '#3a3d4a');
  roundRect(ctx, x + 14, y + 12, 16, 20, 2, '#fff7d6');
  roundRect(ctx, x + w - 30, y + 14, 16, 20, 2, '#fff7d6');
}

function drawSofa(ctx, x, y, w, h) {
  shadow(ctx, x, y, w, h, 10);
  roundRect(ctx, x, y, w, h, 10, '#5a4b8c');
  roundRect(ctx, x + 4, y + h * 0.55, w - 8, h * 0.4, 8, '#6d5ca6');
  const seats = 3;
  const sw = (w - 28) / seats;
  for (let i = 0; i < seats; i++) roundRect(ctx, x + 14 + i * sw + 2, y + 4, sw - 4, h * 0.5, 6, '#7b6ab8');
  roundRect(ctx, x, y, 12, h - 4, 6, '#4b3f78');
  roundRect(ctx, x + w - 12, y, 12, h - 4, 6, '#4b3f78');
}

function drawLowTable(ctx, x, y, w, h) {
  shadow(ctx, x, y, w, h);
  roundRect(ctx, x, y, w, h, 8, '#7a4e2d');
  roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 6, '#94613a');
  roundRect(ctx, x + 14, y + 10, 26, 18, 2, '#e0b04a');
  ctx.fillStyle = '#f2f2f2';
  ctx.beginPath(); ctx.arc(x + w - 22, y + h / 2, 6, 0, Math.PI * 2); ctx.fill();
}

function drawCounter(ctx, x, y, w, h) {
  shadow(ctx, x, y, w, h, 4);
  roundRect(ctx, x, y, w, h, 4, '#f3efe7');
  ctx.fillStyle = '#d9d2c5';
  ctx.fillRect(x, y, w, 5);
  // koffiemachine
  roundRect(ctx, x + 8, y + 10, 26, 26, 4, '#2c2c34');
  ctx.fillStyle = '#e05252';
  ctx.beginPath(); ctx.arc(x + 28, y + 16, 2.5, 0, Math.PI * 2); ctx.fill();
  // mokken
  for (const [ox, c] of [[50, '#fff'], [62, '#f4b860'], [74, '#9cc2f2']]) {
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.arc(x + ox, y + 24, 5, 0, Math.PI * 2); ctx.fill();
  }
}

function drawCooler(ctx, x, y, w, h) {
  shadow(ctx, x + 2, y + 4, w - 4, h - 8);
  roundRect(ctx, x + 2, y + 4, w - 4, h - 8, 4, '#e6ebf2');
  ctx.fillStyle = 'rgba(90, 170, 240, .8)';
  ctx.beginPath(); ctx.arc(x + w / 2, y + 16, 8, 0, Math.PI * 2); ctx.fill();
}

function drawPlant(ctx, x, y, w, h, t) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.fillStyle = 'rgba(30, 30, 40, .2)';
  ctx.beginPath(); ctx.ellipse(cx + 3, cy + 6, 16, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#b5653d';
  ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
  const sway = Math.sin(t * 1.3 + x) * 0.08;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + sway;
    ctx.fillStyle = i % 2 ? '#3f8f4f' : '#4fae5f';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11 - 4, 11, 5, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#62c472';
  ctx.beginPath(); ctx.arc(cx, cy - 4, 6, 0, Math.PI * 2); ctx.fill();
}

function drawServerRack(ctx, x, y, w, h, t) {
  shadow(ctx, x - 6, y, w + 6, h);
  roundRect(ctx, x - 6, y, w + 6, h, 4, '#23252e');
  for (let i = 0; i < 6; i++) {
    const ly = y + 8 + i * 15;
    ctx.fillStyle = '#353946';
    ctx.fillRect(x - 2, ly, w - 2, 10);
    const on = Math.sin(t * 5 + i * 1.7) > -0.2;
    ctx.fillStyle = on ? '#6ee7a0' : '#2a5a3e';
    ctx.fillRect(x + w - 8, ly + 3, 3, 3);
  }
}

// Lichtpunten voor 's avonds (in px).
export const lights = [
  { x: 5.5 * T, y: 3 * T, r: 150, color: '255, 214, 150' },
  { x: 14.5 * T, y: 3 * T, r: 150, color: '255, 214, 150' },
  { x: 24.5 * T, y: 4 * T, r: 150, color: '255, 230, 190' },
  { x: 23 * T, y: 21 * T, r: 150, color: '255, 140, 130' },
  { x: 7 * T, y: 22 * T, r: 170, color: '255, 200, 120' },
  { x: 12.5 * T, y: 12.5 * T, r: 140, color: '255, 225, 180' },
];
