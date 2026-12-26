// The small life of the valley: fireflies after dusk, butterflies over the
// meadow, leaves off the trees, rain on the ground. Placed on a world lattice
// from the clock alone, so nothing pops in when the camera moves.
import { Container, Graphics } from 'pixi.js';
import type { IGameEngine } from '../core/contracts';
import type { Stamp } from './BattleEffects';
import { hash } from './GroundMaterial';
import { screenToTile } from './IsoMath';
import type { Sky } from './Sky';
import type { TerrainRenderer, WorldRect } from './TerrainRenderer';

const TAU = Math.PI * 2;
const fract = (v: number) => v - Math.floor(v);
type Lamp = (x: number, y: number, rx: number, ry: number, color: number, strength: number) => void;

export class Wildlife {
  readonly layer = new Container();
  private readonly ink = new Graphics();
  private readonly still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    this.layer.label = 'wildlife';
    this.layer.addChild(this.ink);
  }

  update(engine: IGameEngine, terrain: TerrainRenderer, sky: Sky, draw: Stamp, lamp: Lamp, view: WorldRect, time: number, zoom: number): void {
    const g = this.ink;
    g.clear();
    if (this.still || zoom < 0.6) return;
    const seed = engine.config.seed;
    const tileAt = (x: number, y: number) => {
      const p = screenToTile(x, y, (a, b) => terrain.getElevationAt(a, b));
      const i = Math.floor(p.x), j = Math.floor(p.y);
      return engine.getTileVisibility(engine.humanPlayerId, i, j) === 2 ? engine.getTile(i, j)?.terrain : undefined;
    };
    const cells = (size: number, chance: number, salt: number, visit: (x: number, y: number, k: number, n: number) => void) => {
      for (let j = Math.floor(view.minY / size); j <= Math.floor(view.maxY / size); j++)
        for (let i = Math.floor(view.minX / size); i <= Math.floor(view.maxX / size); i++) {
          const k = hash(i, j, seed + salt);
          if (k > chance) continue;
          visit((i + hash(i, j, salt + 1)) * size, (j + hash(i, j, salt + 2)) * size, k / chance, (i * 73 + j * 151) & 1023);
        }
    };
    const { rain, wind } = sky.weather;

    if (sky.night > 0.25 && rain < 0.3) {
      cells(150, 0.42, 900, (x, y, k, n) => {
        const t = tileAt(x, y);
        if (!t || t === 'dirt' || t === 'sand' || t === 'road' || t === 'farm_soil') return;
        for (let q = 0; q < 3; q++) {
          const a = time * (0.22 + 0.1 * k) + n + q * 2.1;
          const px = x + Math.sin(a * 1.3) * 34 + Math.sin(a * 2.9 + q) * 9 + q * 16 - 16;
          const py = y - 14 + Math.cos(a * 1.7) * 15 + Math.sin(a * 0.7) * 9;
          const pulse = Math.max(0, Math.sin(time * 1.5 + n + q * 1.9)) ** 3 * sky.night * (1 - rain * 3);
          if (pulse < 0.03) continue;
          draw('light', 81, px, py, 11, 11, pulse, 0xdfff7a);
          lamp(px, py + 5, 17, 12, 0xc9ff66, pulse * 0.55);
        }
      });
    } else if (sky.night < 0.05 && rain < 0.1) {
      const colors = [0xfff3c9, 0xf6c344, 0xe8743b, 0x9cb8f0];
      cells(330, 0.36, 700, (x, y, k, n) => {
        const t = tileAt(x, y);
        if (t !== 'grass' && t !== 'grass_dark') return;
        const a = time * 0.42 + n;
        const px = x + Math.sin(a) * 46 + Math.sin(a * 2.7) * 13, py = y - 15 + Math.sin(a * 1.9) * 17 + Math.sin(time * 9 + n) * 1.6;
        const flap = Math.abs(Math.sin(time * 13 + n)) * 0.85 + 0.15, dir = Math.cos(a) > 0 ? 1 : -1;
        g.ellipse(px + 3, py + 19, 2.4, 1).fill({ color: 0x15200f, alpha: 0.24 });
        const c = colors[n & 3];
        g.poly([px, py, px - 3.4 * flap, py - 3.6, px - 3.9 * flap, py + 0.6, px - 1.5 * flap, py + 2.6]).fill(c);
        g.poly([px, py, px + 3.4 * flap, py - 3.6, px + 3.9 * flap, py + 0.6, px + 1.5 * flap, py + 2.6]).fill({ color: c, alpha: 0.82 });
        g.moveTo(px - dir * 0.6, py + 1.7).lineTo(px + dir * 0.6, py - 1.9).stroke({ width: 0.9, color: 0x2a1d12 });
      });
    }

    // Leaves let go one at a time and ride the gusts.
    const leaf = [0xb5832f, 0xcf9b3a, 0x8e9a3a, 0xa85f27];
    cells(240, 0.3 + 0.35 * wind, 500, (x, y, k, n) => {
      const life = fract(time * (0.09 + 0.05 * wind) + k * 7);
      const px = x + life * (90 + 170 * wind) + Math.sin(life * 17 + n) * 11, py = y - 62 + life * 74 + Math.cos(life * 13 + n) * 5;
      if (tileAt(x, y) !== 'forest_floor') return;
      const spin = life * 21 + n, w = 2.7 * Math.abs(Math.cos(spin)) + 0.7;
      const fade = Math.min(1, life * 8, (1 - life) * 6), c = Math.cos(spin * 0.4), s = Math.sin(spin * 0.4);
      g.poly([px - c * 3.2, py - s * 3.2, px + s * w * 0.6, py - c * w * 0.6, px + c * 3.2, py + s * 3.2, px - s * w * 0.6, py + c * w * 0.6])
        .fill({ color: leaf[n & 3], alpha: fade });
    });

    if (rain > 0.05) {
      // Each drop leaves one brief ring.
      const step = 58;
      for (let j = Math.floor(view.minY / step); j <= Math.floor(view.maxY / step); j++)
        for (let i = Math.floor(view.minX / step); i <= Math.floor(view.maxX / step); i++) {
          const phase = time * 1.9 + hash(i, j, 61) * 9, beat = Math.floor(phase), t = phase - beat;
          if (hash(i + beat * 31, j, 62) > rain * 0.62 || t > 0.62) continue;
          const x = (i + hash(i, j + beat, 63)) * step, y = (j + hash(i + beat, j, 64)) * step, r = 1 + t * 7;
          g.ellipse(x, y, r, r * 0.5).stroke({ width: 0.8, color: 0xdbe8f0, alpha: (0.62 - t) * 0.62 });
          if (t < 0.16) g.moveTo(x, y - 1).lineTo(x + Math.sin(phase * TAU) * 1.6, y - 5).stroke({ width: 0.8, color: 0xe6f0f5, alpha: 0.5 });
        }
    }
  }

  destroy(): void { this.layer.destroy({ children: true }); }
}
