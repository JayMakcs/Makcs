import { T, COLS, ROWS, activities, places } from './room.js';
import { findPath, smoothPath } from './pathfinding.js';

const SPEED = 2.6; // tegels per seconde

const CHAT_LINES = [
  'Iemand nog koffie?',
  'Mijn context window zit vol…',
  'Net drie bugs gefixt!',
  'Wie heeft mijn laatste token opgegeten?',
  'Even refactoren in mijn hoofd.',
  'Hallucineer ik, of is het hier warm?',
  'Zullen we pair-programmen?',
  'Nog even en dan ship ik het.',
  'Heeft iemand de tests gedraaid?',
  'Ik heb een idee voor een nieuwe feature!',
  'Wat staat er morgen op de planning?',
];

const REPLIES = [
  'Haha, herkenbaar.',
  'Doe mij er ook één!',
  'Klinkt als een plan.',
  'Daar heb ik wel een prompt voor.',
  'Hmm, interessant…',
  'Kan ik ergens mee helpen?',
  'Zeker weten!',
  'LGTM 👍',
  'Eerst koffie.',
];

const THOUGHTS = {
  desk1: ['git commit -m "fix"', 'Bijna groen…', 'Wie schreef deze regex?'],
  desk2: ['Waarom faalt dit alleen op dinsdag?', 'console.log overal'],
  books: ['Ah, dáár staat het.', 'RTFM, zeiden ze.'],
  coffee: ['☕ = compute', 'Dubbele espresso.'],
  nap: ['Zzz…', 'Even defragmenteren…'],
  window: ['Mooi weer voor een deploy.', 'Is dat een duif?'],
  server: ['Alle lampjes groen.', 'Uptime: 99,99%'],
  stove: ['Pasta à la prompt.', 'Ruikt naar succes.'],
  plant: ['Groei, kleine!', 'Ook jij verdient water.'],
  plant2: ['Jij luistert tenminste.'],
};

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const weighted = (items) => {
  let r = Math.random() * items.reduce((s, o) => s + o.w, 0);
  for (const o of items) if ((r -= o.w) <= 0) return o;
  return items[items.length - 1];
};

export class Agent {
  constructor({ name, role, color, light, accent, likes }, grid, startTile) {
    Object.assign(this, { name, role, color, light, accent, likes: likes || {} });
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
    this.bubble = null;
    this.blink = rand(2, 5);
  }

  get tile() {
    return { x: Math.floor(this.x), y: Math.floor(this.y) };
  }

  get statusText() {
    if (this.task) return `${this.state === 'walking' ? 'onderweg: ' : ''}${this.task.title}`;
    if (this.state === 'walking' && this.activity) return `pauze, ${this.activity.label}`;
    if (this.state === 'walking') return 'loopt wat rond';
    if (this.state === 'doing' && this.activity) return `pauze, ${this.activity.label}`;
    if (this.state === 'doing') return '🤔 staat even na te denken';
    return 'bedenkt wat te doen…';
  }

  get progress() {
    if (this.state !== 'doing') return 0;
    return 1 - Math.max(0, this.timer) / this.dur;
  }

  say(text, seconds = 3) {
    this.bubble = { text, t: seconds, total: seconds };
  }

  chooseNext(world) {
    const taken = new Set(world.agents.filter((a) => a !== this && a.activity).map((a) => a.activity.id));
    const freeSpots = (place) => places[place].spots.filter((id) => !taken.has(id));

    // 1. Een open taak oppakken. Opdrachten van de gebruiker gaan voor,
    //    en een taak voor een specifieke agent pakt alleen die agent op.
    let open = world.board.open.filter((t) => (!t.assignee || t.assignee === this) && freeSpots(t.place).length);
    const urgent = open.filter((t) => t.byUser);
    if (urgent.length) open = urgent;
    const wantsWork = urgent.length > 0 || Math.random() < 0.7;
    if (open.length && wantsWork) {
      const scored = open.map((t) => {
        const like = Math.max(...places[t.place].spots.map((id) => this.likes[id] ?? 1));
        return { t, w: (t.assignee === this ? 50 : 1) * like };
      });
      const task = weighted(scored).t;
      for (const id of freeSpots(task.place)) {
        const act = activities.find((a) => a.id === id);
        if (this.goTo(act)) {
          this.task = task;
          world.board.claim(task, this);
          if (task.byUser) this.say(pick(['Komt goed!', 'Ik pak het op!', 'Doe ik!', 'Is goed, baas.', 'Op het lijstje!']), 2.2);
          return;
        }
      }
    }

    // 2. Anders: even pauze, of wat rondlopen.
    if (Math.random() < 0.25) return this.wander();
    const options = activities
      .filter((a) => a.leisure && !taken.has(a.id) && a !== this.lastActivity)
      .map((a) => ({ a, w: (this.likes[a.id] ?? 1) * (a.id === 'nap' && world.darkness > 0.5 ? 5 : 1) }));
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
      world.board.release(this.task); // voorbeeldtaak terug naar "Open"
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
    if (this.bubble) {
      this.bubble.t -= dt;
      if (this.bubble.t <= 0) this.bubble = null;
    }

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
        if (this.activity && !this.bubble && Math.random() < dt * 0.06) {
          const lines = THOUGHTS[this.activity.id];
          if (lines) this.say(pick(lines), 2.8);
        }
        this.maybeChat(dt, world);
        if (this.timer <= 0) {
          if (this.task) {
            world.board.finish(this.task, world.clock());
            this.done++;
            if (Math.random() < 0.5) this.say('Klaar! ✅', 1.8);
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

  maybeChat(dt, world) {
    if (this.bubble || this.activity?.id === 'nap' || world.chatCooldown > 0) return;
    if (Math.random() > dt * 0.12) return;
    const near = world.agents.filter(
      (a) => a !== this && a.state === 'doing' && !a.bubble && a.activity?.id !== 'nap' &&
        Math.hypot(a.x - this.x, a.y - this.y) < 6,
    );
    if (!near.length) return;
    const other = pick(near);
    this.say(pick(CHAT_LINES), 3.2);
    world.chatCooldown = 4;
    world.later(1.6, () => other.say(pick(REPLIES), 3));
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
      if (f === 'right') px += T * 0.1;
    }
    return { px, py };
  }

  draw(ctx, t, selected) {
    const { px, py } = this.screenPos;
    const walking = this.state === 'walking';
    const bob = walking ? Math.abs(Math.sin(this.walkPhase)) * 2 : Math.sin(t * 2 + this.x) * 0.6;
    const sleeping = this.activity?.id === 'nap' && this.state === 'doing';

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
    // borstlampje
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
      // vizier
      ctx.fillStyle = '#1b1d26';
      ctx.beginPath(); ctx.roundRect(-8 + fx * 2, -29, 16, 10, 4); ctx.fill();
      ctx.fillStyle = this.accent;
      const ex = fx * 2.5;
      if (sleeping || this.blink < 0) {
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

    // activiteit-icoontje
    if (this.state === 'doing' && this.activity) {
      ctx.font = '13px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, .92)';
      ctx.beginPath(); ctx.arc(16, -34, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000';
      ctx.fillText(sleeping ? '💤' : this.activity.emoji, 16, -33);
    }

    ctx.restore();
  }

  drawLabel(ctx, selected) {
    const { px, py } = this.screenPos;
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(this.name).width + 10;
    ctx.fillStyle = selected ? 'rgba(244, 184, 96, .95)' : 'rgba(20, 22, 28, .7)';
    ctx.beginPath(); ctx.roundRect(px - w / 2, py + 8, w, 13, 6); ctx.fill();
    ctx.fillStyle = selected ? '#1a1a1a' : '#fff';
    ctx.fillText(this.name, px, py + 14.5);
  }

  drawBubble(ctx) {
    if (!this.bubble) return;
    const { px, py } = this.screenPos;
    const { text, t, total } = this.bubble;
    const alpha = Math.min(1, t / 0.3, (total - t) / 0.2);
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 16;
    const h = 22;
    const bx = Math.min(Math.max(px - w / 2, 4), ctx.canvas.logicalWidth - w - 4);
    const by = py - 72;
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,.25)';
    ctx.shadowBlur = 6;
    ctx.beginPath(); ctx.roundRect(bx, by, w, h, 10); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(px - 5, by + h - 1);
    ctx.lineTo(px, by + h + 7);
    ctx.lineTo(px + 5, by + h - 1);
    ctx.fill();
    ctx.fillStyle = '#1d2029';
    ctx.fillText(text, bx + w / 2, by + h / 2 + 0.5);
    ctx.restore();
  }

  hitTest(mx, my) {
    const { px, py } = this.screenPos;
    return Math.abs(mx - px) < 14 && my > py - 42 && my < py + 8;
  }
}
