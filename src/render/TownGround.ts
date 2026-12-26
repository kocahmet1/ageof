// The streets, square and gardens of the starting town, painted ahead of time at
// the same 48 pixels per tile the terrain uses. Tiles the player has since
// paved, farmed or flooded keep the game's own ground.
import type { IGameEngine } from '../core/contracts';
import type { TerrainType } from '../core/types';
import { TOWN_PLAN } from '../town/Town';
import { DENSITY, PAD } from './GroundMaterial';

const BLOCK = 34, COUNT = 4;
const ease = (t: number) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const MATERIALS: Partial<Record<TerrainType, string>> = {
  grass: 'grass', wheat_field: 'wheat', sunflower_field: 'sunflower', plowed_field: 'plow',
};

export interface FieldTexture { data: Uint8ClampedArray; size: number }

export class TownGround {
  private images: HTMLImageElement[] = [];
  /** Seamless crops and meadow for the country around the town. */
  readonly fields = new Map<TerrainType, FieldTexture>();
  private canvas: HTMLCanvasElement | null = null;
  private stream: Array<[number, number]> = [];
  private engine: IGameEngine | null = null;
  ready = false;
  private loading: Promise<void> | null = null;

  load(): Promise<void> { return (this.loading ??= this.fetch()); }

  private async fetch(): Promise<void> {
    const get = async (name: string) => {
      const img = new Image();
      img.src = `assets/town/ground/${name}.webp`;
      await img.decode();
      return img;
    };
    const names: string[] = [];
    for (let j = 0; j < COUNT; j++) for (let i = 0; i < COUNT; i++) names.push(`g_${i}_${j}`);
    const fields = Object.entries(MATERIALS) as Array<[TerrainType, string]>;
    const all = await Promise.all([...names, ...fields.map((f) => 'm_' + f[1])].map(get));
    this.images = all.slice(0, names.length);
    fields.forEach(([terrain], k) => {
      const img = all[names.length + k], c = document.createElement('canvas');
      c.width = c.height = img.width;
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.drawImage(img, 0, 0);
      this.fields.set(terrain, { data: x.getImageData(0, 0, img.width, img.width).data, size: img.width });
    });
    this.ready = true;
  }

  attach(engine: IGameEngine, stream: Array<[number, number]>): void {
    this.engine = engine;
    this.stream = stream;
  }

  private get origin(): { x: number; y: number } | undefined { return this.engine?.config.townOrigin; }

  /** Is every tile of this patch still as planned, dry and well inside the plan? Then nothing else needs painting. */
  covers(x0: number, y0: number, x1: number, y1: number): boolean {
    const o = this.origin;
    if (!this.ready || !o) return false;
    for (let y = y0 - 1; y <= y1; y++) for (let x = x0 - 1; x <= x1; x++) {
      const px = x - o.x, py = y - o.y;
      if (px < 3 || py < 3 || px >= TOWN_PLAN.size - 3 || py >= TOWN_PLAN.size - 3) return false;
      const t = this.engine!.getTile(x, y)?.terrain;
      if (t === 'shallow_water' || t !== TOWN_PLAN.terrain(px, py)) return false;
    }
    return true;
  }

  /** Lays the painted town over a freshly painted patch. */
  overlay(paint: Uint8ClampedArray, x0: number, y0: number, w: number, h: number, alone: boolean): void {
    const o = this.origin;
    if (!this.ready || !o) return;
    const px0 = x0 - o.x, py0 = y0 - o.y, N = TOWN_PLAN.size;
    if (px0 + w <= 0 || py0 + h <= 0 || px0 >= N || py0 >= N) return;
    const cw = w * DENSITY + PAD * 2, ch = h * DENSITY + PAD * 2, S = BLOCK * DENSITY;
    const canvas = (this.canvas ??= document.createElement('canvas'));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.clearRect(0, 0, cw, ch);
    const ox = px0 * DENSITY - PAD, oy = py0 * DENSITY - PAD;
    for (let j = 0; j < COUNT; j++) for (let i = 0; i < COUNT; i++) {
      const bx = i * S, by = j * S, ax = Math.max(ox, bx), ay = Math.max(oy, by), ex = Math.min(ox + cw, bx + S), ey = Math.min(oy + ch, by + S);
      if (ex > ax && ey > ay) c.drawImage(this.images[j * COUNT + i], ax - bx, ay - by, ex - ax, ey - ay, ax - ox, ay - oy, ex - ax, ey - ay);
    }
    const src = c.getImageData(0, 0, cw, ch).data;
    if (alone) {
      paint.set(src);
      return;
    }
    // How much of the plan each tile still shows, eased between neighbours.
    const share = (tx: number, ty: number): number => {
      const x = tx + px0, y = ty + py0;
      if (x < 0 || y < 0 || x >= N || y >= N) return 0;
      const t = this.engine!.getTile(tx + x0, ty + y0)?.terrain;
      return t === TOWN_PLAN.terrain(x, y) ? 1 : 0;
    };
    const near = this.stream.filter(([x, y]) => x > px0 - 4 && x < px0 + w + 4 && y > py0 - 4 && y < py0 + h + 4);
    for (let j = 0, k = 0; j < ch; j++) {
      const v = (j - PAD + 0.5) / DENSITY, ty = Math.floor(v);
      for (let i = 0; i < cw; i++, k += 4) {
        const u = (i - PAD + 0.5) / DENSITY, tx = Math.floor(u);
        let a = share(tx, ty);
        const x = u + px0, y = v + py0;
        const rim = Math.min(x, y, N - x, N - y);
        if (rim < 3) a *= ease(rim / 3);
        if (a > 0 && near.length) {
          const t = this.engine!.getTile(tx + x0, ty + y0)?.terrain;
          if (t === 'shallow_water' || t === 'grass' || t === 'dirt') {
            let d = 9;
            for (let n = 1; n < near.length; n++) {
              const [px, py] = near[n - 1], qx = near[n][0] - px, qy = near[n][1] - py;
              if (Math.abs(qx) + Math.abs(qy) > 6) continue;
              const f = Math.max(0, Math.min(1, ((x - px) * qx + (y - py) * qy) / (qx * qx + qy * qy + 1e-6)));
              d = Math.min(d, Math.hypot(x - px - qx * f, y - py - qy * f));
            }
            a *= ease((d - 1.25) / 0.7);
          }
        }
        if (a <= 0) continue;
        const b = 1 - a;
        paint[k] = src[k] * a + paint[k] * b;
        paint[k + 1] = src[k + 1] * a + paint[k + 1] * b;
        paint[k + 2] = src[k + 2] * a + paint[k + 2] * b;
        paint[k + 3] = 255 * a + paint[k + 3] * b;
      }
    }
  }
}
