// A* op een tegelgrid, 8 richtingen, zonder hoeken af te snijden.

export function findPath(grid, start, goal) {
  const { cols, rows, walkable } = grid;
  const key = (x, y) => y * cols + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
  const free = (x, y) => inside(x, y) && walkable[key(x, y)];

  if (!free(goal.x, goal.y)) return null;
  if (start.x === goal.x && start.y === goal.y) return [];

  const h = (x, y) => {
    const dx = Math.abs(x - goal.x);
    const dy = Math.abs(y - goal.y);
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
  };

  const open = [{ x: start.x, y: start.y, g: 0, f: h(start.x, start.y) }];
  const gScore = new Map([[key(start.x, start.y), 0]]);
  const cameFrom = new Map();
  const closed = new Set();

  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    const ck = key(cur.x, cur.y);
    if (closed.has(ck)) continue;
    closed.add(ck);

    if (cur.x === goal.x && cur.y === goal.y) {
      const path = [];
      let k = ck;
      while (k !== key(start.x, start.y)) {
        path.push({ x: k % cols, y: Math.floor(k / cols) });
        k = cameFrom.get(k);
      }
      return path.reverse();
    }

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (!free(nx, ny)) continue;
        if (dx && dy && (!free(cur.x + dx, cur.y) || !free(cur.x, cur.y + dy))) continue;
        const nk = key(nx, ny);
        if (closed.has(nk)) continue;
        const g = cur.g + (dx && dy ? Math.SQRT2 : 1);
        if (g < (gScore.get(nk) ?? Infinity)) {
          gScore.set(nk, g);
          cameFrom.set(nk, ck);
          open.push({ x: nx, y: ny, g, f: g + h(nx, ny) });
        }
      }
    }
  }
  return null;
}

// Haalt tussenpunten weg die op een rechte, vrije lijn liggen.
export function smoothPath(grid, start, path) {
  if (path.length < 3) return path;
  const out = [];
  let anchor = start;
  for (let i = 0; i < path.length; i++) {
    const next = path[i + 1];
    if (next && lineFree(grid, anchor, next)) continue;
    out.push(path[i]);
    anchor = path[i];
  }
  return out;
}

function lineFree(grid, a, b) {
  const { cols, walkable } = grid;
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = a.x + 0.5 + (b.x - a.x) * t;
    const py = a.y + 0.5 + (b.y - a.y) * t;
    // controleer ook een kleine marge rond de lijn
    for (const [ox, oy] of [[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) {
      const tx = Math.floor(px + ox);
      const ty = Math.floor(py + oy);
      if (!walkable[ty * cols + tx]) return false;
    }
  }
  return true;
}
