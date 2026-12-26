// What the settlement does to the land: shade gathers against walls and under
// trees, grass gives way to buildings, and busy feet wear paths into the green.
// Optimized for 320x320 dual-city maps: static resource shade is cached once so
// placing or completing buildings never repaints 15,000 trees.
import { TOWN_PLAN } from '../town/Town';
import { BufferImageSource } from 'pixi.js';
import type { IGameEngine } from '../core/contracts';
import { MARGIN, SUB, type HeightField, type Pad } from './HeightField';

const UPLOAD_SECONDS = 0.4;
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class WearMap {
  readonly source: BufferImageSource;
  private readonly data: Uint8Array;
  private readonly wear: Float32Array;
  private readonly baseShade: Float32Array;
  private readonly baseClear: Float32Array;
  private readonly shade: Float32Array;
  private readonly clear: Float32Array;
  private readonly w: number;
  private readonly h: number;
  private bldgSignature = '';
  private lastResCount = -1;
  private resourcesBaked = false;
  private clock = UPLOAD_SECONDS;
  private regrowRow = 0;
  private regrowClock = 0;
  private dirty = true;

  constructor(field: HeightField) {
    this.w = field.w;
    this.h = field.h;
    const n = this.w * this.h;
    this.data = new Uint8Array(n * 4);
    this.wear = new Float32Array(n);
    this.baseShade = new Float32Array(n);
    this.baseClear = new Float32Array(n);
    this.shade = new Float32Array(n);
    this.clear = new Float32Array(n);
    this.source = new BufferImageSource({
      resource: this.data, width: this.w, height: this.h, format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha', scaleMode: 'linear', addressMode: 'clamp-to-edge',
    });
  }

  /** Returns the level pads when the set of known buildings has changed. */
  update(engine: IGameEngine, dt: number): Pad[] | null {
    this.clock += dt;
    if (this.clock < UPLOAD_SECONDS) return null;
    const elapsed = Math.min(1, this.clock);
    this.clock = 0;
    this.tread(engine, elapsed);

    let pads: Pad[] | null = null;
    const resCount = engine.resources.size;
    // Bake static resource shade once at init, and only refresh if a large batch of trees was cleared
    const needResBake = !this.resourcesBaked || Math.abs(resCount - this.lastResCount) >= 24;
    if (needResBake) {
      this.bakeResources(engine);
      this.lastResCount = resCount;
      this.resourcesBaked = true;
      this.bldgSignature = ''; // force composite refresh
    }

    const bldgSig = this.surveyBuildings(engine);
    if (bldgSig !== this.bldgSignature) {
      this.bldgSignature = bldgSig;
      pads = this.buildBuildings(engine);
    }

    if (this.dirty) {
      const { data, wear, shade, clear } = this;
      for (let k = 0, p = 0; k < wear.length; k++, p += 4) {
        data[p] = (wear[k] * 255) | 0;
        data[p + 1] = (shade[k] * 255) | 0;
        data[p + 2] = (clear[k] * 255) | 0;
        data[p + 3] = 255;
      }
      this.source.update();
      this.dirty = false;
    }
    return pads;
  }

  private known(engine: IGameEngine, x: number, y: number, size: number, sizeY: number, owner: number): boolean {
    const me = engine.humanPlayerId;
    if (owner === me) return true;
    const stepX = Math.max(1, Math.floor(size / 2));
    const stepY = Math.max(1, Math.floor(sizeY / 2));
    for (let j = 0; j < sizeY; j += stepY) {
      for (let i = 0; i < size; i += stepX) {
        if (engine.getTileVisibility(me, x + i, y + j) > 0) return true;
      }
    }
    return engine.getTileVisibility(me, x + size - 1, y + sizeY - 1) > 0;
  }

  private surveyBuildings(engine: IGameEngine): string {
    let sum = 0, count = 0;
    for (const b of engine.buildings.values()) {
      if (!this.known(engine, b.tileX, b.tileY, b.size, b.sizeY, b.ownerId)) continue;
      sum = (sum * 31 + b.id * (b.constructed ? 7 : 3)) | 0;
      count++;
    }
    return `${count}|${sum}`;
  }

  private paintInto(
    dstShade: Float32Array,
    dstClear: Float32Array,
    x: number,
    y: number,
    sx: number,
    sy: number,
    dark: number,
    soft: number,
    bare: number
  ): void {
    const w = this.w;
    const i0 = Math.max(0, Math.floor((x - soft + MARGIN) * SUB));
    const i1 = Math.min(w - 1, Math.ceil((x + sx + soft + MARGIN) * SUB));
    const j0 = Math.max(0, Math.floor((y - soft + MARGIN) * SUB));
    const j1 = Math.min(this.h - 1, Math.ceil((y + sy + soft + MARGIN) * SUB));
    const invSoft = 1 / soft;
    for (let j = j0; j <= j1; j++) {
      const v = j / SUB - MARGIN;
      const dy = v < y ? y - v : v > y + sy ? v - (y + sy) : 0;
      const dySq = dy * dy;
      const row = j * w;
      for (let i = i0; i <= i1; i++) {
        const u = i / SUB - MARGIN;
        const dx = u < x ? x - u : u > x + sx ? u - (x + sx) : 0;
        const d = Math.sqrt(dx * dx + dySq);
        if (d >= soft && bare === 0) continue;
        const f = ease(1 - d * invSoft);
        const k = row + i;
        if (dark > 0 && f > 0) dstShade[k] = 1 - (1 - dstShade[k]) * (1 - f * dark);
        if (bare > 0) {
          const c = ease(1.25 - d * 2.2222) * bare;
          if (c > dstClear[k]) dstClear[k] = c;
        }
      }
    }
  }

  private bakeResources(engine: IGameEngine): void {
    const { baseShade, baseClear } = this;
    baseShade.fill(0);
    baseClear.fill(0);
    for (const r of engine.resources.values()) {
      if (r.depleted) continue;
      if (r.type.startsWith('tree_')) this.paintInto(baseShade, baseClear, r.x - 0.2, r.y - 0.2, 0.4, 0.4, 0.3, 1.35, 0);
      else if (r.type === 'gold_mine' || r.type === 'stone_mine') this.paintInto(baseShade, baseClear, r.x - 0.32, r.y - 0.32, 0.64, 0.64, 0.42, 0.7, 1);
      else if (r.type === 'berry_bush') this.paintInto(baseShade, baseClear, r.x - 0.25, r.y - 0.25, 0.5, 0.5, 0.32, 0.6, 0.6);
    }
  }

  private buildBuildings(engine: IGameEngine): Pad[] {
    const { shade, clear, baseShade, baseClear } = this;
    // Fast native TypedArray memcpy of cached static resource layer (sub-millisecond even at 320x320!)
    shade.set(baseShade);
    clear.set(baseClear);
    const pads: Pad[] = [];
    for (const b of engine.buildings.values()) {
      if (!this.known(engine, b.tileX, b.tileY, b.size, b.sizeY, b.ownerId)) continue;
      // The town's models bring their own shade, and its streets do not wear.
      // Skip 1x1 walls (duvar) so wall lines never trigger expensive terrain leveling pads!
      if (b.skin) {
        if (b.size > 1 || b.sizeY > 1) {
          pads.push({ x: b.tileX, y: b.tileY, size: Math.max(b.size, b.sizeY) });
        }
        continue;
      }
      const wall = b.size === 1;
      if (b.type === 'farm') this.paintInto(shade, clear, b.tileX, b.tileY, b.size, b.size, 0, 0.6, 1);
      else this.paintInto(shade, clear, b.tileX + 0.08, b.tileY + 0.08, b.size - 0.16, b.size - 0.16, b.constructed ? (wall ? 0.5 : 0.72) : 0.26, wall ? 0.7 : 1.15, 1);
      if (b.size > 1) pads.push({ x: b.tileX, y: b.tileY, size: b.size });
    }
    this.dirty = true;
    return pads;
  }

  private tread(engine: IGameEngine, dt: number): void {
    const { wear, w, h } = this;
    const me = engine.humanPlayerId, town = engine.config.townOrigin;
    for (const u of engine.units.values()) {
      if (u.garrisonedInId !== null) continue;
      if (town && u.x > town.x && u.y > town.y && u.x < town.x + TOWN_PLAN.size && u.y < town.y + TOWN_PLAN.size) continue;
      const speedSq = u.vx * u.vx + u.vy * u.vy;
      if (speedSq < 0.0225) continue;
      if (u.ownerId !== me && engine.getTileVisibility(me, Math.floor(u.x), Math.floor(u.y)) < 2) continue;
      const i = Math.round((u.x + MARGIN) * SUB), j = Math.round((u.y + MARGIN) * SUB);
      if (i < 1 || j < 1 || i >= w - 1 || j >= h - 1) continue;
      const k = j * w + i;
      const add = 0.034 * dt * Math.min(2, Math.sqrt(speedSq));
      wear[k] = Math.min(0.92, wear[k] + add * 4);
      wear[k + 1] = Math.min(0.92, wear[k + 1] + add * 2.4);
      wear[k - 1] = Math.min(0.92, wear[k - 1] + add * 2.4);
      wear[k + w] = Math.min(0.92, wear[k + w] + add * 2.4);
      wear[k - w] = Math.min(0.92, wear[k - w] + add * 2.4);
      this.dirty = true;
    }
    // Spread grass regrowth across rolling row bands instead of scanning 1.83M pixels at once
    this.regrowClock += dt;
    if (this.regrowClock >= 0.4) {
      this.regrowClock = 0;
      const rowsPerSlice = Math.max(16, Math.ceil(h / 16));
      const yStart = this.regrowRow;
      const yEnd = Math.min(h, yStart + rowsPerSlice);
      let changed = false;
      for (let k = yStart * w, end = yEnd * w; k < end; k++) {
        if (wear[k] > 0) {
          wear[k] = wear[k] > 0.011 ? wear[k] - 0.011 : 0;
          changed = true;
        }
      }
      this.regrowRow = yEnd >= h ? 0 : yEnd;
      if (changed) this.dirty = true;
    }
  }

  destroy(): void { this.source.destroy(); }
}
