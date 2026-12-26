// The state of the realm at a glance: hands on each resource, everything under
// way in every building, and what the sky is doing.
import type { IGameEngine } from '../core/contracts';
import type { BuildingEntity, CivId, ResourceType } from '../core/types';
import type { IPixiRenderer } from '../render/RendererContract';
import { BUILDINGS, TECHS, UNITS } from '../sim/GameData';
import { clockLabel } from '../sim/DayCycle';

const MAX_TILES = 9;

interface Job {
  key: string;
  building: BuildingEntity;
  kind: 'unit' | 'tech' | 'building';
  iconId: string;
  title: string;
  progress: number;
  count: number;
}

export class Overview {
  readonly stripEl = document.createElement('div');
  readonly skyEl = document.createElement('div');
  private readonly chips = new Map<ResourceType, HTMLElement>();
  private readonly tiles: HTMLButtonElement[] = [];
  private jobs: Job[] = [];
  private dial = '';

  constructor(
    pills: Record<ResourceType, HTMLElement>,
    private readonly iconFor: (kind: 'unit' | 'tech' | 'building', id: string, civ: CivId) => string,
    private readonly onPick: (b: BuildingEntity) => void,
  ) {
    for (const [type, pill] of Object.entries(pills) as Array<[ResourceType, HTMLElement]>) {
      const chip = document.createElement('span');
      chip.className = 'aoe-workers';
      chip.title = `Villagers gathering ${type}`;
      pill.appendChild(chip);
      this.chips.set(type, chip);
    }
    this.stripEl.className = 'aoe-jobs';
    this.stripEl.setAttribute('aria-label', 'In production');
    for (let i = 0; i < MAX_TILES; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'aoe-job aoe-hidden';
      b.innerHTML = '<span class="aoe-job-icon"></span><span class="aoe-job-count"></span>';
      b.addEventListener('click', () => { if (this.jobs[i]) this.onPick(this.jobs[i].building); });
      this.tiles.push(b);
      this.stripEl.appendChild(b);
    }
    this.skyEl.className = 'aoe-sky';
  }

  update(engine: IGameEngine, renderer: IPixiRenderer): void {
    const me = engine.humanPlayerId, player = engine.players[me];
    if (!player) return;
    const hands: Record<ResourceType, number> = { food: 0, wood: 0, gold: 0, stone: 0 };
    for (const u of engine.units.values()) {
      if (u.ownerId !== me || u.type !== 'villager') continue;
      if (u.order.type !== 'gather' && u.order.type !== 'return_resource') continue;
      const id = u.order.targetEntityId;
      const node = id !== undefined ? engine.resources.get(id) : undefined;
      const type = node && node.resourceType !== 'relic' ? node.resourceType
        : id !== undefined && engine.buildings.get(id)?.type === 'farm' ? 'food'
          : u.order.resourceFallbackType ?? u.carryType;
      if (type) hands[type]++;
    }
    for (const [type, chip] of this.chips) {
      const text = hands[type] ? String(hands[type]) : '';
      if (chip.textContent !== text) chip.textContent = text;
      chip.classList.toggle('is-none', !text);
    }

    const jobs: Job[] = [];
    for (const b of engine.buildings.values()) {
      if (b.ownerId !== me || b.hp <= 0) continue;
      const q = b.queue[0];
      if (!b.constructed) {
        if (b.size > 1) jobs.push({ key: 'b' + b.id, building: b, kind: 'building', iconId: b.type,
          title: `Building: ${BUILDINGS[b.type].name}`, progress: b.buildProgress, count: 1 });
      } else if (q) {
        const name = q.kind === 'unit' ? UNITS[q.id as keyof typeof UNITS]?.name : TECHS[q.id as keyof typeof TECHS]?.name;
        jobs.push({ key: `q${b.id}|${q.id}`, building: b, kind: q.kind, iconId: q.id,
          title: `${name ?? q.id} at the ${BUILDINGS[b.type].name}`, progress: q.totalTime > 0 ? 1 - q.remainingTime / q.totalTime : 0,
          count: b.queue.length });
      }
    }
    this.jobs = jobs.slice(0, MAX_TILES);
    this.tiles.forEach((el, i) => {
      const job = this.jobs[i];
      el.classList.toggle('aoe-hidden', !job);
      if (!job) {
        if (el.dataset.key) el.dataset.key = '';
        return;
      }
      if (el.dataset.key !== job.key) {
        el.dataset.key = job.key;
        el.title = job.title;
        el.firstElementChild!.innerHTML = this.iconFor(job.kind, job.iconId, player.civ);
      }
      const more = i === MAX_TILES - 1 && jobs.length > MAX_TILES ? `+${jobs.length - MAX_TILES}` : job.count > 1 ? String(job.count) : '';
      if (el.lastElementChild!.textContent !== more) el.lastElementChild!.textContent = more;
      const pct = `${Math.round(Math.max(0, Math.min(1, job.progress)) * 100)}%`;
      if (el.style.getPropertyValue('--done') !== pct) el.style.setProperty('--done', pct);
    });

    const sky = renderer.getSky();
    const label = sky.rain > 0.12 ? 'Rain' : clockLabel(sky.hour);
    const day = sky.night < 0.5;
    const key = `${label}|${day}|${sky.rain > 0.12}|${engine.config.daylight}`;
    if (key === this.dial) return;
    this.dial = key;
    const face = sky.rain > 0.12
      ? '<path d="M6 13a4 4 0 0 1 .6-7.9A5 5 0 0 1 16 6.6 3.3 3.3 0 0 1 16.6 13z" fill="#c5d2dc"/><path d="M7.5 15.5l-1 3M11.5 15.5l-1 3M15.5 15.5l-1 3" stroke="#7fc4ef" stroke-width="1.6" stroke-linecap="round"/>'
      : day
        ? '<circle cx="11" cy="11" r="4.6" fill="#ffd265"/><path d="M11 1.8v2.6M11 17.6v2.6M1.8 11h2.6M17.6 11h2.6M4.5 4.5l1.8 1.8M15.7 15.7l1.8 1.8M17.5 4.5l-1.8 1.8M6.3 15.7l-1.8 1.8" stroke="#f4b83e" stroke-width="1.7" stroke-linecap="round"/>'
        : '<path d="M15.9 13.9A7.4 7.4 0 0 1 8.4 3.3a7.9 7.9 0 1 0 9.7 9.9 7.4 7.4 0 0 1-2.2.7z" fill="#dfe8f7"/><circle cx="15.6" cy="6" r="1" fill="#fff"/>';
    this.skyEl.innerHTML = `<svg viewBox="0 0 22 22" width="18" height="18" aria-hidden="true">${face}</svg><span>${label}</span>`;
    this.skyEl.title = engine.config.daylight === 'cycle'
      ? 'After dark, soldiers in the field see about a quarter less far. Buildings keep their full sight.'
      : 'Time of day';
  }
}
