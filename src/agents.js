import { T, COLS, ROWS, activities, places } from './office.js';
import { findPath, smoothPath } from './pathfinding.js';

const SPEED = 2.6; // tegels per seconde

const rand = (a, b) => a + Math.random() * (b - a);
const weighted = (items) => {
  let r = Math.random() * items.reduce((s, o) => s + o.w, 0);
  for (const o of items) if ((r -= o.w) <= 0) return o;
  return items[items.length - 1];
};

export class Agent {
  constructor(member, grid, startTile) {
    const { key, name, role, emoji, metric, color, light, accent, likes } = member;
    Object.assign(this, { key, name, role, emoji, metric, color, light, accent, likes: likes || {} });
    this.grid = grid;
    this.x = startTile.x + 0.5;
    this.y = startTile.y + 0.5;
    this.path = [];
    this.state = 'idle';
    this.timer = rand(0.2, 1.5);
    this.dur = 1;
    this.activity = null;
    this.task = null;
    this.lastActivity = null;
    this.done = 0;
    this.facing = { x: 0, y: 1 };
    this.walkPhase = Math.random() * 10;
    this.blink = rand(2, 5);
  }

  get tile() {
    return { x: Math.floor(this.x), y: Math.floor(this.y) };
  }

  // Taken die deze agent mag oppakken: voor hem bestemd, van zijn vak, of een klusje voor iedereen.
  canTake(task) {
    if (task.assignee) return task.assignee === this;
    return !task.role || task.role === this.key;
  }

  // Kort label voor kaarten: bezig / onderweg / pauze / beschikbaar.
  get status() {
    if (this.task) return this.state === 'walking' ? 'onderweg' : 'bezig';
    if (this.activity?.leisure) return 'pauze';
    return 'beschikbaar';
  }

  get statusText() {
    if (this.task) return `${this.state === 'walking' ? 'onderweg: ' : ''}${this.task.title}`;
    if (this.activity) return `pauze, ${this.activity.label}`;
    if (this.state === 'walking') return 'loopt even rond';
    return 'kijkt wat er op de planning staat';
  }

  get progress() {
    if (this.state !== 'doing') return 0;
    return 1 - Math.max(0, this.timer) / this.dur;
  }

  chooseNext(world) {
    const taken = new Set(world.agents.filter((a) => a !== this && a.activity).map((a) => a.activity.id));
    const freeSpots = (place) => places[place].spots.filter((id) => !taken.has(id));

    // 1. Een open taak oppakken. Opdrachten van de gebruiker gaan voor.
    let open = world.board.open.filter((t) => this.canTake(t) && freeSpots(t.place).length);
    const urgent = open.filter((t) => t.byUser);
    if (urgent.length) open = urgent;
    const ownWork = open.some((t) => t.role === this.key || t.assignee === this);
    const wantsWork = urgent.length > 0 || Math.random() < (ownWork ? 0.85 : 0.25);
    if (open.length && wantsWork) {
      const scored = open.map((t) => ({ t, w: t.assignee === this ? 50 : t.role === this.key ? 4 : 1 }));
      const task = weighted(scored).t;
      // liefst de eerste plek (eigen bureau), anders een andere vrije plek
      for (const id of freeSpots(task.place)) {
        const act = activities.find((a) => a.id === id);
        if (this.goTo(act)) {
          this.task = task;
          world.board.claim(task, this);
          return;
        }
      }
    }

    // 2. Anders: even pauze, of wat rondlopen.
    if (Math.random() < 0.3) return this.wander();
    const options = activities
      .filter((a) => a.leisure && !taken.has(a.id) && a !== this.lastActivity)
      .map((a) => ({ a, w: this.likes[a.id] ?? 1 }));
    while (options.length) {
      const o = weighted(options);
      if (this.goTo(o.a)) return;
      options.splice(options.indexOf(o), 1);
    }
    this.wander();
  }

  // Stopt met pauzeren zodat een nieuwe opdracht meteen opgepakt kan worden.
  interrupt(world) {
    if (this.task?.byUser) return false; // een eerdere opdracht van jou maakt hij eerst af
    if (this.task) {
      world.board.release(this.task);
      this.task = null;
    }
    if (this.activity) this.lastActivity = this.activity;
    this.activity = null;
    this.path = [];
    this.state = 'idle';
    this.timer = 0.2 + Math.random() * 0.4;
    return true;
  }

  goTo(act) {
    const path = findPath(this.grid, this.tile, act);
    if (!path) return false;
    this.activity = act;
    this.path = smoothPath(this.grid, this.tile, path);
    this.state = 'walking';
    return true;
  }

  wander() {
    const { walkable } = this.grid;
    for (let i = 0; i < 30; i++) {
      const tx = 2 + Math.floor(Math.random() * (COLS - 4));
      const ty = 2 + Math.floor(Math.random() * (ROWS - 4));
      if (!walkable[ty * COLS + tx]) continue;
      const path = findPath(this.grid, this.tile, { x: tx, y: ty });
      if (path && path.length > 2) {
        this.activity = null;
        this.path = smoothPath(this.grid, this.tile, path);
        this.state = 'walking';
        return;
      }
    }
    this.state = 'idle';
    this.timer = 1;
  }

  update(dt, world) {
    this.blink -= dt;
    if (this.blink < -0.12) this.blink = rand(2, 6);

    switch (this.state) {
      case 'idle':
        this.timer -= dt;
        if (this.timer <= 0) this.chooseNext(world);
        break;

      case 'walking': {
        const target = this.path[0];
        if (!target) {
          this.arrive();
          break;
        }
        const tx = target.x + 0.5;
        const ty = target.y + 0.5;
        const dx = tx - this.x;
        const dy = ty - this.y;
        const dist = Math.hypot(dx, dy);
        const step = SPEED * dt;
        if (dist <= step) {
          this.x = tx;
          this.y = ty;
          this.path.shift();
        } else {
          this.x += (dx / dist) * step;
          this.y += (dy / dist) * step;
        }
        if (dist > 0.001) this.facing = { x: dx / dist, y: dy / dist };
        this.walkPhase += dt * 12;
        break;
      }

      case 'doing':
        this.timer -= dt;
        if (this.timer <= 0) {
          if (this.task) {
            world.board.finish(this.task, world.clock());
            this.done++;
            this.task = null;
          }
          this.lastActivity = this.activity;
          this.activity = null;
          this.state = 'idle';
          this.timer = rand(0.3, 1.5);
        }
        break;
    }
  }

  arrive() {
    this.state = 'doing';
    if (this.activity) {
      this.dur = rand(...this.activity.dur) * (this.task ? 1.4 : 1);
      this.facing = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }[this.activity.face];
    } else {
      this.dur = rand(1, 3);
    }
    this.timer = this.dur;
  }

  get seated() {
    return this.state === 'doing' && this.activity?.pose === 'sit';
  }

  // Tekenpositie in pixels (voeten).
  get screenPos() {
    let px = this.x * T;
    let py = this.y * T;
    if (this.seated) {
      const f = this.activity.face;
      if (f === 'down') py -= T * 0.45;
      if (f === 'up') py -= T * 0.15;
    }
    return { px, py };
  }

  draw(ctx, t, selected) {
    const { px, py } = this.screenPos;
    const walking = this.state === 'walking';
    const bob = walking ? Math.abs(Math.sin(this.walkPhase)) * 2 : Math.sin(t * 2 + this.x) * 0.6;

    ctx.save();
    ctx.translate(px, py);

    if (selected) {
      ctx.strokeStyle = 'rgba(244, 184, 96, .95)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 4, 16 + Math.sin(t * 4) * 1.5, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // schaduw
    ctx.fillStyle = 'rgba(30, 15, 5, .28)';
    ctx.beginPath();
    ctx.ellipse(0, 4, 11, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // benen
    if (!this.seated) {
      const s = walking ? Math.sin(this.walkPhase) * 3 : 0;
      ctx.fillStyle = '#2b2d38';
      ctx.beginPath(); ctx.roundRect(-6, -4 + s, 5, 8, 2); ctx.fill();
      ctx.beginPath(); ctx.roundRect(1, -4 - s, 5, 8, 2); ctx.fill();
    }

    ctx.translate(0, -bob);
    const fx = this.facing.x;
    const backView = this.facing.y < -0.6;

    // lijf
    ctx.fillStyle = this.color;
    ctx.beginPath(); ctx.roundRect(-9, -16, 18, 15, 6); ctx.fill();
    // armen
    const arm = walking ? Math.sin(this.walkPhase) * 2.5 : 0;
    ctx.fillStyle = this.light;
    ctx.beginPath(); ctx.roundRect(-12, -14 - arm, 4, 10, 2); ctx.fill();
    ctx.beginPath(); ctx.roundRect(8, -14 + arm, 4, 10, 2); ctx.fill();
    if (!backView) {
      ctx.fillStyle = this.accent;
      ctx.beginPath(); ctx.arc(fx * 2, -9, 2, 0, Math.PI * 2); ctx.fill();
    }

    // antenne
    ctx.strokeStyle = '#3a3d4a';
    ctx.lineWidth = 2;
    const sway = walking ? Math.sin(this.walkPhase * 0.5) * 2 : Math.sin(t * 1.5 + this.y) * 1;
    ctx.beginPath(); ctx.moveTo(0, -32); ctx.lineTo(sway, -39); ctx.stroke();
    const glow = 0.6 + Math.sin(t * 4 + this.x) * 0.4;
    ctx.fillStyle = this.accent;
    ctx.globalAlpha = 0.35 * glow;
    ctx.beginPath(); ctx.arc(sway, -40, 6, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(sway, -40, 3, 0, Math.PI * 2); ctx.fill();

    // hoofd
    ctx.fillStyle = this.light;
    ctx.beginPath(); ctx.roundRect(-11, -33, 22, 18, 7); ctx.fill();

    if (!backView) {
      ctx.fillStyle = '#1b1d26';
      ctx.beginPath(); ctx.roundRect(-8 + fx * 2, -29, 16, 10, 4); ctx.fill();
      ctx.fillStyle = this.accent;
      const ex = fx * 2.5;
      if (this.blink < 0) {
        ctx.fillRect(-5 + ex, -24, 4, 1.5);
        ctx.fillRect(1 + ex, -24, 4, 1.5);
      } else {
        ctx.beginPath(); ctx.arc(-3 + ex, -24, 2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(3 + ex, -24, 2, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ctx.fillStyle = this.color;
      ctx.beginPath(); ctx.roundRect(-5, -29, 10, 6, 2); ctx.fill();
    }

    // voortgangsring als hij aan een taak werkt
    if (this.task && this.state === 'doing') {
      ctx.strokeStyle = 'rgba(255, 255, 255, .35)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(16, -30, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = this.accent;
      ctx.beginPath(); ctx.arc(16, -30, 6, -Math.PI / 2, -Math.PI / 2 + this.progress * Math.PI * 2); ctx.stroke();
    }

    ctx.restore();
  }

  // Naam + vak-icoontje onder de agent.
  drawLabel(ctx, selected) {
    const { px, py } = this.screenPos;
    const text = `${this.emoji} ${this.name}`;
    ctx.font = '600 10px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = selected ? 'rgba(244, 184, 96, .95)' : 'rgba(20, 22, 28, .75)';
    ctx.beginPath(); ctx.roundRect(px - w / 2, py + 8, w, 14, 7); ctx.fill();
    ctx.fillStyle = selected ? '#1a1a1a' : '#fff';
    ctx.fillText(text, px, py + 15.5);
  }

  hitTest(mx, my) {
    const { px, py } = this.screenPos;
    return Math.abs(mx - px) < 14 && my > py - 42 && my < py + 22;
  }
}
