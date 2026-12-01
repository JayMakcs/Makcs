// Scherm 2: agentkaarten, pijplijn met overdrachten en de activiteitenfeed van Pim.

const esc = (str) => String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STATUS_LABEL = { bezig: 'Bezig', onderweg: 'Onderweg', pauze: 'Pauze', beschikbaar: 'Beschikbaar' };

// De stromen waarin werk van agent naar agent gaat (zie `next` in team.js).
const LANES = [
  { title: 'Sales', flow: ['marketing', 'leads', 'outreach', 'notifications'] },
  { title: 'Recruitment', flow: ['recruitment', 'notifications'] },
];

export class CommandCenter {
  constructor({ world, cardsEl, pipelineEl, feedEl, onSelect }) {
    this.world = world;
    this.feedEl = feedEl;
    this.pipelineEl = pipelineEl;
    this.handoffs = new Map(); // "van>naar" -> { count, last, at }
    this.feedCount = 0;

    this.cards = world.agents.map((agent) => {
      const li = document.createElement('li');
      li.className = 'card';
      li.style.setProperty('--agent', agent.color);
      li.innerHTML = `
        <button type="button" class="card-head" title="Bekijk ${agent.name} in het kantoor">
          <span class="avatar">${agent.emoji}</span>
          <span class="card-name">${agent.name}<small>${agent.role}</small></span>
          <span class="pill"></span>
        </button>
        <div class="card-now">
          <div class="label">Nu</div>
          <div class="now-text"></div>
          <div class="bar"><span></span></div>
        </div>
        <div class="card-queue">
          <div class="label">Wachtrij <span class="queue-count"></span></div>
          <ol class="queue"></ol>
        </div>
        <div class="card-stats">
          <div><strong class="stat-done">0</strong><span>${agent.metric}</span></div>
          <div><strong class="stat-handoff">0</strong><span>doorgegeven</span></div>
        </div>`;
      li.querySelector('.card-head').addEventListener('click', () => onSelect(agent));
      cardsEl.appendChild(li);
      const q = (s) => li.querySelector(s);
      return {
        agent, li,
        pill: q('.pill'), now: q('.now-text'), bar: q('.bar span'), barWrap: q('.bar'),
        queue: q('.queue'), queueCount: q('.queue-count'),
        done: q('.stat-done'), handoff: q('.stat-handoff'),
        handoffs: 0, queueKey: null,
      };
    });

    this.buildPipeline();
  }

  agentByKey(key) {
    return this.world.agents.find((a) => a.key === key);
  }

  buildPipeline() {
    this.nodes = new Map();
    this.links = new Map();
    this.pipelineEl.innerHTML = '';
    for (const lane of LANES) {
      const row = document.createElement('div');
      row.className = 'lane';
      row.innerHTML = `<div class="lane-title">${lane.title}</div><div class="lane-flow"></div>`;
      const flow = row.querySelector('.lane-flow');
      lane.flow.forEach((key, i) => {
        const a = this.agentByKey(key);
        if (i > 0) {
          const from = lane.flow[i - 1];
          const link = document.createElement('div');
          link.className = 'link';
          link.innerHTML = '<span class="arrow"></span><span class="link-count">0</span><span class="link-last"></span>';
          flow.appendChild(link);
          this.links.set(`${from}>${key}`, link);
        }
        const node = document.createElement('div');
        node.className = 'node';
        node.style.setProperty('--agent', a.color);
        node.innerHTML = `<span class="avatar">${a.emoji}</span><span class="node-name">${a.name}</span><span class="node-meta"></span>`;
        flow.appendChild(node);
        if (!this.nodes.has(key)) this.nodes.set(key, []);
        this.nodes.get(key).push(node.querySelector('.node-meta'));
      });
      this.pipelineEl.appendChild(row);
    }
  }

  // Een taak is doorgegeven aan een collega.
  handoff(task, next) {
    const from = task.agent;
    const k = `${from.key}>${next.role}`;
    const h = this.handoffs.get(k) || { count: 0 };
    h.count++;
    h.last = next.title;
    this.handoffs.set(k, h);
    const card = this.cards.find((c) => c.agent === from);
    if (card) card.handoffs++;
    const link = this.links.get(k);
    if (link) {
      link.querySelector('.link-count').textContent = h.count;
      link.querySelector('.link-last').textContent = h.last;
      link.title = h.last;
      link.classList.remove('flash');
      void link.offsetWidth; // animatie opnieuw starten
      link.classList.add('flash');
    }
  }

  // Een regel in de feed van Pim.
  post({ icon, text, agent, time, kind = '' }) {
    this.feedCount++;
    const li = document.createElement('li');
    li.className = `feed-item ${kind}`;
    if (agent) li.style.setProperty('--agent', agent.color);
    li.innerHTML = `<span class="feed-time">${esc(time)}</span><span class="feed-ico">${icon}</span><span class="feed-text">${text}</span>`;
    this.feedEl.prepend(li);
    while (this.feedEl.children.length > 60) this.feedEl.lastChild.remove();
  }

  queueOf(agent) {
    return this.world.board.open.filter((t) => (t.assignee ? t.assignee === agent : t.role === agent.key));
  }

  update() {
    for (const c of this.cards) {
      const a = c.agent;
      const status = a.status;
      if (c.pill.dataset.status !== status) {
        c.pill.dataset.status = status;
        c.pill.textContent = STATUS_LABEL[status];
      }
      const now = a.task ? a.task.title : a.statusText;
      if (c.now.textContent !== now) c.now.textContent = now;
      c.now.classList.toggle('idle', !a.task);
      c.barWrap.hidden = !a.task;
      c.bar.style.width = `${Math.round(a.progress * 100)}%`;

      const queue = this.queueOf(a);
      const key = queue.map((t) => t.id).join(',');
      if (key !== c.queueKey) {
        c.queueKey = key;
        c.queueCount.textContent = queue.length;
        const shown = queue.slice(0, 3).map((t) => `<li class="${t.byUser ? 'user' : ''}">${t.from ? '<span class="from">↪</span>' : ''}${esc(t.title)}</li>`);
        if (queue.length > 3) shown.push(`<li class="more">+${queue.length - 3} meer</li>`);
        c.queue.innerHTML = shown.join('') || '<li class="empty">Niets in de wachtrij</li>';
      }
      c.done.textContent = a.done;
      c.handoff.textContent = c.handoffs;
    }

    for (const [key, metas] of this.nodes) {
      const a = this.agentByKey(key);
      const text = `${this.queueOf(a).length} open · ${a.task ? 'bezig' : STATUS_LABEL[a.status].toLowerCase()}`;
      for (const m of metas) if (m.textContent !== text) m.textContent = text;
    }
  }
}
