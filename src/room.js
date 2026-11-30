// Indeling en tekenwerk van de woonkamer. Alles in tegels (T px per tegel).

export const T = 24;
export const COLS = 40;
export const ROWS = 25;
export const WIDTH = COLS * T;
export const HEIGHT = ROWS * T;

// Meubels: solid = agents kunnen er niet doorheen lopen.
export const furniture = [
  { id: 'rug', x: 3, y: 5, w: 14, h: 9, solid: false, draw: drawRug },
  { id: 'kitchenFloor', x: 23, y: 1, w: 16, h: 7, solid: false, draw: drawKitchenFloor },
  { id: 'sofa', x: 5, y: 1, w: 10, h: 3, solid: true, draw: drawSofa },
  { id: 'table', x: 7, y: 7, w: 6, h: 2, solid: true, draw: drawCoffeeTable },
  { id: 'tv', x: 6, y: 14, w: 8, h: 1, solid: true, draw: drawTv },
  { id: 'bookcase', x: 1, y: 6, w: 1, h: 7, solid: true, draw: drawBookcase },
  { id: 'plant1', x: 1, y: 1, w: 2, h: 2, solid: true, draw: drawPlant },
  { id: 'plant2', x: 37, y: 22, w: 2, h: 2, solid: true, draw: drawPlant },
  { id: 'counter', x: 24, y: 1, w: 12, h: 2, solid: true, draw: drawCounter },
  { id: 'fridge', x: 36, y: 1, w: 3, h: 2, solid: true, draw: drawFridge },
  { id: 'dining', x: 26, y: 11, w: 7, h: 3, solid: true, draw: drawDiningTable },
  { id: 'desk', x: 1, y: 19, w: 8, h: 2, solid: true, draw: drawDesk },
  { id: 'beanbag', x: 18, y: 19, w: 3, h: 3, solid: true, draw: drawBeanbag },
  { id: 'lamp', x: 15, y: 1, w: 1, h: 1, solid: true, draw: drawFloorLamp },
  { id: 'server', x: 38, y: 12, w: 1, h: 4, solid: true, draw: drawServerRack },
];

// Plekken waar agents iets kunnen doen.
export const activities = [
  { id: 'sofa1', x: 7, y: 4, pose: 'sit', face: 'down', label: 'kijkt tv', emoji: '📺', dur: [8, 16] },
  { id: 'sofa2', x: 10, y: 4, pose: 'sit', face: 'down', label: 'hangt op de bank', emoji: '🛋️', dur: [6, 14] },
  { id: 'sofa3', x: 13, y: 4, pose: 'sit', face: 'down', label: 'kijkt tv', emoji: '📺', dur: [8, 16] },
  { id: 'books', x: 2, y: 9, pose: 'stand', face: 'left', label: 'leest documentatie', emoji: '📖', dur: [6, 12] },
  { id: 'plant', x: 3, y: 3, pose: 'stand', face: 'up', label: 'geeft de plant water', emoji: '🪴', dur: [3, 6] },
  { id: 'plant2', x: 36, y: 22, pose: 'stand', face: 'right', label: 'praat tegen de plant', emoji: '🌱', dur: [3, 6] },
  { id: 'coffee', x: 26, y: 3, pose: 'stand', face: 'up', label: 'zet koffie', emoji: '☕', dur: [4, 8] },
  { id: 'stove', x: 31, y: 3, pose: 'stand', face: 'up', label: 'kookt iets', emoji: '🍳', dur: [6, 12] },
  { id: 'fridge', x: 37, y: 3, pose: 'stand', face: 'up', label: 'zoekt een snack', emoji: '🧀', dur: [2, 5] },
  { id: 'eat1', x: 28, y: 10, pose: 'sit', face: 'down', label: 'eet wat', emoji: '🍝', dur: [6, 12] },
  { id: 'eat2', x: 31, y: 14, pose: 'sit', face: 'up', label: 'eet wat', emoji: '🥪', dur: [6, 12] },
  { id: 'eat3', x: 25, y: 12, pose: 'sit', face: 'right', label: 'drinkt thee', emoji: '🍵', dur: [5, 10] },
  { id: 'desk1', x: 3, y: 21, pose: 'sit', face: 'up', label: 'schrijft code', emoji: '💻', dur: [10, 20] },
  { id: 'desk2', x: 7, y: 21, pose: 'sit', face: 'up', label: 'debugt een test', emoji: '🐛', dur: [8, 16] },
  { id: 'nap', x: 19, y: 18, pose: 'sit', face: 'down', label: 'doet een power-nap', emoji: '💤', dur: [8, 14] },
  { id: 'window', x: 20, y: 1, pose: 'stand', face: 'up', label: 'kijkt uit het raam', emoji: '🌤️', dur: [4, 8] },
  { id: 'server', x: 37, y: 14, pose: 'stand', face: 'right', label: 'checkt de servers', emoji: '🖥️', dur: [4, 9] },
];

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
  // houten planken
  ctx.fillStyle = '#c99a6b';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const plankH = T / 2;
  for (let row = 0; row * plankH < HEIGHT; row++) {
    const y = row * plankH;
    ctx.fillStyle = row % 2 ? '#c4945f' : '#cc9f70';
    ctx.fillRect(0, y, WIDTH, plankH);
    ctx.fillStyle = 'rgba(80, 45, 20, .18)';
    ctx.fillRect(0, y + plankH - 1, WIDTH, 1);
    const offset = (row * 97) % 160;
    for (let x = -offset; x < WIDTH; x += 160) ctx.fillRect(x, y, 1, plankH);
  }
}

export function drawWalls(ctx, sky) {
  const wall = '#3b3f52';
  const top = '#555b74';
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, WIDTH, T);
  ctx.fillRect(0, HEIGHT - T, WIDTH, T);
  ctx.fillRect(0, 0, T, HEIGHT);
  ctx.fillRect(WIDTH - T, 0, T, HEIGHT);
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, WIDTH, 4);
  ctx.fillRect(0, HEIGHT - 4, WIDTH, 4);
  ctx.fillRect(0, 0, 4, HEIGHT);
  ctx.fillRect(WIDTH - 4, 0, 4, HEIGHT);

  // ramen in de bovenmuur
  drawWindow(ctx, 17 * T, 2, 6 * T, T - 4, sky);
  // raam in rechtermuur
  drawWindow(ctx, WIDTH - T + 2, 18 * T, T - 4, 3 * T, sky);

  // deur in ondermuur
  ctx.fillStyle = '#8a5a35';
  ctx.fillRect(22 * T, HEIGHT - T, 3 * T, T);
  ctx.fillStyle = '#6c4426';
  ctx.fillRect(22 * T + 3, HEIGHT - T + 3, 3 * T - 6, T - 6);
  ctx.fillStyle = '#e8c36a';
  ctx.beginPath();
  ctx.arc(24.5 * T, HEIGHT - T / 2, 2.5, 0, Math.PI * 2);
  ctx.fill();
  // deurmat
  roundRect(ctx, 22 * T + 4, HEIGHT - 2 * T + 4, 3 * T - 8, T - 6, 4, '#7d6b55');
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
  if (w > h) ctx.fillRect(x + w / 2 - 1, y, 2, h);
  else ctx.fillRect(x, y + h / 2 - 1, w, 2);
}

export function drawFurniture(ctx, t) {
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
  roundRect(ctx, x + 3, y + 5, w, h, r, 'rgba(40, 20, 10, .22)');
}

function drawRug(ctx, x, y, w, h) {
  roundRect(ctx, x, y, w, h, 14, '#5d6fa3');
  roundRect(ctx, x + 8, y + 8, w - 16, h - 16, 10, null, '#e9d7a8');
  roundRect(ctx, x + 18, y + 18, w - 36, h - 36, 8, null, 'rgba(233, 215, 168, .45)');
}

function drawKitchenFloor(ctx, x, y, w, h) {
  const s = T;
  for (let iy = 0; iy < h / s; iy++) {
    for (let ix = 0; ix < w / s; ix++) {
      ctx.fillStyle = (ix + iy) % 2 ? '#e9e4da' : '#d6d0c4';
      ctx.fillRect(x + ix * s, y + iy * s, s, s);
    }
  }
}

function drawSofa(ctx, x, y, w, h) {
  shadow(ctx, x, y, w, h, 10);
  roundRect(ctx, x, y, w, h, 10, '#2f7d6d');
  roundRect(ctx, x + 4, y + 2, w - 8, h * 0.4, 8, '#3a9583');
  // kussens
  const seats = 3;
  const sw = (w - 28) / seats;
  for (let i = 0; i < seats; i++) {
    roundRect(ctx, x + 14 + i * sw + 2, y + h * 0.42, sw - 4, h * 0.5, 6, '#45a892');
  }
  // armleuningen
  roundRect(ctx, x, y + 4, 12, h - 4, 6, '#286b5d');
  roundRect(ctx, x + w - 12, y + 4, 12, h - 4, 6, '#286b5d');
}

function drawCoffeeTable(ctx, x, y, w, h) {
  shadow(ctx, x, y, w, h);
  roundRect(ctx, x, y, w, h, 6, '#7a4e2d');
  roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 4, '#94613a');
  // mok + boek
  ctx.fillStyle = '#f2f2f2';
  ctx.beginPath(); ctx.arc(x + 22, y + h / 2, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5b3a24';
  ctx.beginPath(); ctx.arc(x + 22, y + h / 2, 4, 0, Math.PI * 2); ctx.fill();
  roundRect(ctx, x + w - 52, y + 10, 30, 22, 2, '#c94f4f');
  roundRect(ctx, x + w - 48, y + 12, 30, 22, 2, '#e0b04a');
}

function drawTv(ctx, x, y, w, h, t) {
  shadow(ctx, x, y - 10, w, h + 10);
  roundRect(ctx, x, y, w, h, 3, '#4a3426');
  // scherm (gezien van boven, iets schuin)
  const sx = x + 12;
  const sw = w - 24;
  roundRect(ctx, sx, y - 12, sw, 14, 3, '#111');
  const hue = (t * 40) % 360;
  const g = ctx.createLinearGradient(sx, 0, sx + sw, 0);
  g.addColorStop(0, `hsla(${hue}, 70%, 60%, .9)`);
  g.addColorStop(1, `hsla(${(hue + 80) % 360}, 70%, 55%, .9)`);
  ctx.fillStyle = g;
  ctx.fillRect(sx + 3, y - 10, sw - 6, 9);
}

function drawBookcase(ctx, x, y, w, h) {
  shadow(ctx, x, y, w + 4, h);
  roundRect(ctx, x, y, w + 4, h, 3, '#6b4529');
  const colors = ['#c94f4f', '#4f7ec9', '#e0b04a', '#5aa36b', '#8c5ac9', '#e07b4a'];
  let by = y + 4;
  let i = 0;
  while (by < y + h - 8) {
    const bh = 6 + ((i * 7) % 6);
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(x + 4, by, w - 6 - (i % 3) * 2, bh);
    by += bh + 2;
    i++;
  }
}

function drawPlant(ctx, x, y, w, h, t) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.fillStyle = 'rgba(40, 20, 10, .22)';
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

function drawCounter(ctx, x, y, w, h) {
  shadow(ctx, x, y, w, h, 4);
  roundRect(ctx, x, y, w, h, 4, '#f3efe7');
  ctx.fillStyle = '#d9d2c5';
  ctx.fillRect(x, y + h - 6, w, 6);
  // koffiemachine
  roundRect(ctx, x + 1 * T + 4, y + 6, 26, 26, 4, '#2c2c34');
  ctx.fillStyle = '#e05252';
  ctx.beginPath(); ctx.arc(x + 1 * T + 24, y + 12, 2.5, 0, Math.PI * 2); ctx.fill();
  // spoelbak
  roundRect(ctx, x + 4 * T, y + 8, 50, 26, 6, '#b8c0cc');
  roundRect(ctx, x + 4 * T + 4, y + 12, 42, 18, 4, '#9aa3b2');
  // kookplaat
  roundRect(ctx, x + 6.5 * T, y + 4, 2 * T, 36, 4, '#22232a');
  for (const [ox, oy] of [[12, 12], [36, 12], [12, 30], [36, 30]]) {
    ctx.strokeStyle = '#555'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x + 6.5 * T + ox, y + oy - 2, 7, 0, Math.PI * 2); ctx.stroke();
  }
  // fruitschaal
  ctx.fillStyle = '#c9b48a';
  ctx.beginPath(); ctx.arc(x + 10 * T, y + h / 2, 12, 0, Math.PI * 2); ctx.fill();
  for (const [ox, oy, c] of [[-4, -3, '#e94f3f'], [4, -2, '#f2c240'], [0, 4, '#7cc04a']]) {
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.arc(x + 10 * T + ox, y + h / 2 + oy, 5, 0, Math.PI * 2); ctx.fill();
  }
}

function drawFridge(ctx, x, y, w, h) {
  shadow(ctx, x + 6, y, w - 12, h);
  roundRect(ctx, x + 6, y, w - 12, h, 6, '#dfe6ee');
  ctx.fillStyle = '#b7c1cc';
  ctx.fillRect(x + 6, y + h * 0.55, w - 12, 2);
  roundRect(ctx, x + w - 16, y + 6, 4, 14, 2, '#8d98a6');
  // magneetjes
  ctx.fillStyle = '#e94f3f'; ctx.fillRect(x + 16, y + 10, 6, 6);
  ctx.fillStyle = '#4f7ec9'; ctx.fillRect(x + 26, y + 14, 6, 6);
}

function drawDiningTable(ctx, x, y, w, h) {
  // stoelen
  const chair = (cx, cy) => roundRect(ctx, cx - 9, cy - 9, 18, 18, 5, '#8d5f3b');
  for (const [tx, ty] of [[28, 10], [31, 10], [28, 14], [31, 14], [25, 12], [33, 12]]) {
    chair(tx * T + T / 2, ty * T + T / 2);
  }
  shadow(ctx, x, y, w, h, 10);
  roundRect(ctx, x, y, w, h, 10, '#a8744a');
  roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 8, '#b98457');
  // tafelloper + vaas
  ctx.fillStyle = 'rgba(255, 255, 255, .35)';
  ctx.fillRect(x + 20, y + h / 2 - 8, w - 40, 16);
  ctx.fillStyle = '#4f7ec9';
  ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2a1c0';
  ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2 - 3, 5, 0, Math.PI * 2); ctx.fill();
}

function drawDesk(ctx, x, y, w, h, t) {
  // stoelen
  for (const cx of [3, 7]) {
    ctx.fillStyle = '#30333f';
    ctx.beginPath(); ctx.arc(cx * T + T / 2, 21 * T + T / 2 + 2, 11, 0, Math.PI * 2); ctx.fill();
  }
  shadow(ctx, x, y, w, h, 4);
  roundRect(ctx, x, y, w, h, 4, '#e3e0d8');
  // twee monitoren
  for (const mx of [3, 7]) {
    const cx = mx * T + T / 2;
    roundRect(ctx, cx - 26, y + 6, 52, 12, 3, '#1d1f27');
    const blink = Math.sin(t * 3 + mx) > 0 ? '#6ee7a0' : '#4ac3ff';
    ctx.fillStyle = blink;
    ctx.fillRect(cx - 22, y + 9, 30, 2);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.fillRect(cx - 22, y + 13, 18, 2);
    roundRect(ctx, cx - 18, y + 26, 36, 10, 2, '#cfcac0');
  }
  // lampje
  ctx.fillStyle = '#f4b860';
  ctx.beginPath(); ctx.arc(x + w - 14, y + 14, 7, 0, Math.PI * 2); ctx.fill();
}

function drawBeanbag(ctx, x, y, w, h) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.fillStyle = 'rgba(40, 20, 10, .22)';
  ctx.beginPath(); ctx.ellipse(cx + 4, cy + 6, w / 2, h / 2.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e07b4a';
  ctx.beginPath(); ctx.ellipse(cx, cy, w / 2, h / 2.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ef9466';
  ctx.beginPath(); ctx.ellipse(cx - 4, cy - 6, w / 3.2, h / 3.6, -0.3, 0, Math.PI * 2); ctx.fill();
}

function drawFloorLamp(ctx, x, y, w, h) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.fillStyle = 'rgba(40, 20, 10, .22)';
  ctx.beginPath(); ctx.arc(cx + 3, cy + 4, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f7e2b0';
  ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8c87d';
  ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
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
  { x: 15.5 * T, y: 1.5 * T, r: 180, color: '255, 214, 150' },
  { x: 7.5 * T, y: 19.5 * T, r: 110, color: '255, 200, 120' },
  { x: 10 * T, y: 13.5 * T, r: 120, color: '140, 180, 255' },
  { x: 29.5 * T, y: 12.5 * T, r: 170, color: '255, 214, 150' },
  { x: 30 * T, y: 3 * T, r: 150, color: '255, 230, 190' },
];
