// The land as a continuous surface. The simulation keeps whole-number heights
// per tile. Here they become a smooth B-spline with level pads under
// buildings, plus a baked map of what each spot can see of the sun and sky.
import type { TileData } from '../core/types';
import { hash } from './GroundMaterial';

/** Samples per tile edge. */
export const SUB = 4;
/** Scenery continues this many tiles past the playable edge, under the mist. */
export const MARGIN = 9;
/** Tile heights per tile of ground, for real slope angles. Matches ELEV_H in 2:1 view. */
export const RISE = 0.65;
/** How far ahead the horizon search looks, in tiles. */
const REACH = 7;

export interface Pad { x: number; y: number; size: number }
export interface Region { x0: number; y0: number; x1: number; y1: number }

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

function valueNoise(x: number, y: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  const u = ease(x - i), v = ease(y - j);
  const a = hash(i, j, seed) * (1 - u) + hash(i + 1, j, seed) * u;
  const b = hash(i, j + 1, seed) * (1 - u) + hash(i + 1, j + 1, seed) * u;
  return a * (1 - v) + b * v;
}

export class HeightField {
  /** Grid size in samples, including the margin on every side. */
  readonly w: number;
  readonly h: number;
  private readonly base: Float32Array;
  private readonly fine: Float32Array;
  private pads: Pad[] = [];
  /** R horizon toward the sun, G open sky, B water depth, A height. */
  readonly baked: Uint8Array;
  private readonly water: Float32Array;
  private readonly depth: Float32Array;

  constructor(
    tiles: TileData[],
    readonly width: number,
    readonly height: number,
    seed: number
  ) {
    this.w = (width + MARGIN * 2) * SUB + 1;
    this.h = (height + MARGIN * 2) * SUB + 1;
    const n = this.w * this.h;
    this.base = new Float32Array(n);
    this.fine = new Float32Array(n);
    this.water = new Float32Array(n);
    this.depth = new Float32Array(n);
    this.baked = new Uint8Array(n * 4);

    // Corner heights, one sample per tile corner with clamped borders.
    const cw = width + MARGIN * 2 + 3, ch = height + MARGIN * 2 + 3;
    const corner = new Float32Array(cw * ch);
    const wet = new Float32Array(cw * ch), deep = new Float32Array(cw * ch);
    const at = (x: number, y: number) => tiles[clamp(y, 0, height - 1) * width + clamp(x, 0, width - 1)];
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const x = i - MARGIN - 1, y = j - MARGIN - 1;
      let sum = 0, water = 0, open = 0;
      for (const [a, b] of [[-1, -1], [0, -1], [-1, 0], [0, 0]] as const) {
        const t = at(x + a, y + b);
        sum += t.elevation;
        if (t.terrain === 'shallow_water' || t.terrain === 'deep_water') water++;
        if (t.terrain === 'deep_water') open++;
      }
      // Ponds sit in a shallow basin and meadows roll very gently.
      const roll = (valueNoise(x * 0.31, y * 0.31, seed + 71) - 0.5) * 0.34;
      corner[j * cw + i] = water ? sum / 4 * (1 - water / 4) - 0.32 * (water / 4) : sum / 4 + roll;
      wet[j * cw + i] = water / 4;
      deep[j * cw + i] = open / 4;
    }
    // Round the staircase of whole tiles into flowing contour lines.
    for (let pass = 0; pass < 1; pass++) {
      const from = corner.slice();
      for (let j = 1; j < ch - 1; j++) for (let i = 1; i < cw - 1; i++) {
        const k = j * cw + i;
        if (wet[k] > 0) continue;
        corner[k] = (from[k] * 4 + (from[k - 1] + from[k + 1] + from[k - cw] + from[k + cw]) * 2 +
          from[k - cw - 1] + from[k - cw + 1] + from[k + cw - 1] + from[k + cw + 1]) / 16;
      }
    }
    const spline = (src: Float32Array, x: number, y: number) => {
      const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
      const bx = basis(u), by = basis(v);
      let sum = 0;
      for (let b = 0; b < 4; b++) {
        const row = clamp(j + b - 1, 0, ch - 1) * cw;
        for (let a = 0; a < 4; a++) sum += src[row + clamp(i + a - 1, 0, cw - 1)] * bx[a] * by[b];
      }
      return sum;
    };
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) {
      const k = j * this.w + i;
      const z = spline(corner, i / SUB + 1, j / SUB + 1);
      this.water[k] = spline(wet, i / SUB + 1, j / SUB + 1);
      this.depth[k] = spline(deep, i / SUB + 1, j / SUB + 1);
      // Gather each rise into a bank between broad shelves, so a hill has a
      // flank to light, a foot in shade and a top worth holding.
      const step = Math.floor(z + 0.001), f = z - step;
      const bank = step + ease((f - 0.2) / 0.6);
      this.base[k] = z <= 0 || step >= 3 ? z : z + (bank - z) * 0.92;
    }
    this.fine.set(this.base);
    this.bake({ x0: 0, y0: 0, x1: this.w - 1, y1: this.h - 1 });
  }

  /** Smooth height at any fractional tile position. */
  at(tx: number, ty: number): number {
    const x = clamp((tx + MARGIN) * SUB, 0, this.w - 1.001);
    const y = clamp((ty + MARGIN) * SUB, 0, this.h - 1.001);
    const i = x | 0, j = y | 0, u = x - i, v = y - j;
    const k = j * this.w + i, f = this.fine;
    return (f[k] * (1 - u) + f[k + 1] * u) * (1 - v) + (f[k + this.w] * (1 - u) + f[k + this.w + 1] * u) * v;
  }

  /** Surface normal in tile space (x, y, up), normalized. */
  normal(tx: number, ty: number, out: [number, number, number]): void {
    const e = 0.5;
    const dx = (this.at(tx + e, ty) - this.at(tx - e, ty)) * RISE;
    const dy = (this.at(tx, ty + e) - this.at(tx, ty - e)) * RISE;
    const l = 1 / Math.hypot(dx, dy, 2 * e);
    out[0] = -dx * l;
    out[1] = -dy * l;
    out[2] = 2 * e * l;
  }

  /** Level the ground under buildings. Returns the areas (in tiles) that moved. */
  level(pads: Pad[]): Region[] {
    const key = (p: Pad) => p.x + ',' + p.y + ',' + p.size;
    const before = new Set(this.pads.map(key)), after = new Set(pads.map(key));
    const changed = [...this.pads.filter(p => !after.has(key(p))), ...pads.filter(p => !before.has(key(p)))];
    this.pads = pads;
    const reach = 1.6;
    return changed.map(p => {
      const tiles: Region = { x0: p.x - reach, y0: p.y - reach, x1: p.x + p.size + reach, y1: p.y + p.size + reach };
      const near = pads.filter(q => q.x < tiles.x1 + reach && q.x + q.size > tiles.x0 - reach &&
        q.y < tiles.y1 + reach && q.y + q.size > tiles.y0 - reach);
      const s = this.samples(tiles);
      for (let j = s.y0; j <= s.y1; j++) for (let i = s.x0; i <= s.x1; i++) {
        const x = i / SUB - MARGIN, y = j / SUB - MARGIN, k = j * this.w + i;
        let most = 0, sum = 0, weight = 0;
        for (const q of near) {
          const d = Math.max(q.x - x, x - q.x - q.size, q.y - y, y - q.y - q.size, 0);
          const m = ease(1 - d / reach);
          if (m <= 0) continue;
          const c = this.baseAt(q.x + q.size / 2, q.y + q.size / 2);
          sum += c * m * m;
          weight += m * m;
          if (m > most) most = m;
        }
        this.fine[k] = weight ? this.base[k] * (1 - most) + most * sum / weight : this.base[k];
      }
      this.bake(this.samples({ x0: tiles.x0 - 1, y0: tiles.y0 - 2, x1: tiles.x1 + REACH, y1: tiles.y1 + 3 }));
      return tiles;
    });
  }

  /** How much open water surrounds a spot, 0..1. */
  waterAt(tx: number, ty: number): number {
    const i = clamp(Math.round((tx + MARGIN) * SUB), 0, this.w - 1);
    const j = clamp(Math.round((ty + MARGIN) * SUB), 0, this.h - 1);
    return this.water[j * this.w + i];
  }

  private baseAt(tx: number, ty: number): number {
    const i = clamp(Math.round((tx + MARGIN) * SUB), 0, this.w - 1);
    const j = clamp(Math.round((ty + MARGIN) * SUB), 0, this.h - 1);
    return this.base[j * this.w + i];
  }

  private samples(r: Region): Region {
    return {
      x0: clamp(Math.floor((r.x0 + MARGIN) * SUB), 0, this.w - 1),
      y0: clamp(Math.floor((r.y0 + MARGIN) * SUB), 0, this.h - 1),
      x1: clamp(Math.ceil((r.x1 + MARGIN) * SUB), 0, this.w - 1),
      y1: clamp(Math.ceil((r.y1 + MARGIN) * SUB), 0, this.h - 1),
    };
  }

  /** The sun keeps one bearing (the painted buildings expect it) and only
   * changes height, so one horizon angle per sample gives moving shadows. */
  private bake(r: Region): void {
    const { w, h, fine, baked } = this;
    const steps = REACH * 2;
    for (let j = r.y0; j <= r.y1; j++) for (let i = r.x0; i <= r.x1; i++) {
      const k = j * w + i, z = fine[k];
      let horizon = 0;
      for (let s = 1; s <= steps; s++) {
        const d = s * 0.5;
        const x = i - d * SUB * SUN_BEARING[0], y = j - d * SUB * SUN_BEARING[1];
        if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) break;
        const q = (y | 0) * w + (x | 0);
        const slope = (fine[q] - z) * RISE / d;
        if (slope > horizon) horizon = slope;
      }
      let around = 0;
      for (const [a, b] of RING) {
        const x = clamp(i + a, 0, w - 1), y = clamp(j + b, 0, h - 1);
        around += fine[y * w + x];
      }
      // Hollows see less sky, crests see more.
      const open = clamp(0.5 - (around / RING.length - z) * 1.05, 0, 1);
      baked[k * 4] = clamp(horizon * 200, 0, 255);
      baked[k * 4 + 1] = open * 255;
      baked[k * 4 + 2] = clamp(this.depth[k] * 255, 0, 255);
      baked[k * 4 + 3] = clamp((z + 0.5) * 64, 0, 255);
    }
  }
}

/** Direction light travels across the map: down the +x axis with a slight yaw. */
export const SUN_BEARING: [number, number] = [0.985, 0.174];
/** The town's models are lit from further round to the left. */
export function setSunBearing(town: boolean): void {
  [SUN_BEARING[0], SUN_BEARING[1]] = town ? [0.3256, -0.9455] : [0.985, 0.174];
}

const RING: ReadonlyArray<readonly [number, number]> = Array.from({ length: 12 }, (_, i) => {
  const a = i / 12 * Math.PI * 2, r = (i & 1 ? 1.1 : 2.2) * SUB;
  return [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)] as const;
});

function basis(t: number): [number, number, number, number] {
  const u = 1 - t;
  return [u * u * u / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, t * t * t / 6];
}
