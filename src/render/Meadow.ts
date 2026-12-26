// Grass, ferns, reeds and wildflowers standing on the painted ground. Every
// plant takes its hue from the soil at its root and bends with the same wind.
import { CanvasSource, Geometry, GlProgram, Mesh, Shader, State, UniformGroup, type TextureSource } from 'pixi.js';
import type { TerrainType, TileData } from '../core/types';
import { DENSITY, PAD, hash } from './GroundMaterial';
import type { HeightField } from './HeightField';
import { tileToScreen } from './IsoMath';
import { GRASS_FRAG, GRASS_VERT } from './Shaders';

const CELL = 96;
const COLS = 8;
const ROWS = 4;

type Plant = { cell: number; w: number; h: number; tint: number };

/** Plants by atlas row. Sizes are world pixels at zoom 1. */
const TUFT = (n: number): Plant => ({ cell: n % 8, w: 19, h: 15, tint: 1 });
const TALL = (n: number): Plant => ({ cell: 8 + n % 4, w: 24, h: 23, tint: 1 });
const BLOOM = (n: number): Plant => ({ cell: 12 + n % 4, w: 21, h: 18, tint: 0 });
const FERN = (n: number): Plant => ({ cell: 16 + n % 3, w: 27, h: 19, tint: 0.7 });
const REED = (n: number): Plant => ({ cell: 19 + n % 2, w: 23, h: 34, tint: 0.25 });
const DRY = (n: number): Plant => ({ cell: 21 + n % 3, w: 20, h: 14, tint: 0.6 });
const LEAFY = (n: number): Plant => ({ cell: 24 + n % 4, w: 21, h: 14, tint: 0.8 });
const LITTER = (n: number): Plant => ({ cell: 28 + n % 4, w: 24, h: 12, tint: 0.45 });

function atlas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = CELL * COLS;
  canvas.height = CELL * ROWS;
  const c = canvas.getContext('2d')!;
  const grey = (v: number, warm = 0) => {
    const k = Math.round(Math.max(0, Math.min(1, v)) * 255);
    return `rgb(${Math.min(255, k + warm)},${k},${Math.max(0, k - warm)})`;
  };
  const cell = (n: number, draw: (r: (k: number) => number) => void) => {
    c.save();
    c.beginPath();
    c.rect((n % COLS) * CELL, Math.floor(n / COLS) * CELL, CELL, CELL);
    c.clip();
    c.translate((n % COLS) * CELL + CELL / 2, (Math.floor(n / COLS) + 1) * CELL - 7);
    draw(k => hash(n + 3, k, 977));
    c.restore();
  };
  // One tapered blade with a shaded root and a sunlit tip.
  const blade = (x: number, len: number, lean: number, width: number, low: string, high: string) => {
    const g = c.createLinearGradient(0, 0, 0, -len);
    g.addColorStop(0, low);
    g.addColorStop(1, high);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x - width, 1);
    c.quadraticCurveTo(x - width * 0.6 + lean * 0.28, -len * 0.62, x + lean, -len);
    c.quadraticCurveTo(x + width * 0.9 + lean * 0.36, -len * 0.5, x + width, 1);
    c.fill();
  };
  const tussock = (r: (k: number) => number, n: number, spread: number, tall: number, width: number, lo: number, hi: number, warm: number) => {
    for (let i = 0; i < n; i++) {
      const x = (r(i * 5) - 0.5) * spread;
      const len = tall * (0.45 + 0.55 * r(i * 5 + 1)) * (1 - Math.abs(x) / spread * 0.55);
      const lean = x * 0.42 + (r(i * 5 + 2) - 0.42) * tall * 0.52;
      const light = i / n;
      blade(x, len, lean, width * (0.7 + 0.5 * r(i * 5 + 3)), grey(lo * (0.8 + 0.35 * light)), grey(lo + (hi - lo) * (0.45 + 0.55 * light), warm));
    }
  };
  for (let n = 0; n < 8; n++) cell(n, r => tussock(r, 17 + n % 3 * 3, 54 + n % 4 * 7, 50, 2.3, 0.38, 0.84, 13));
  for (let n = 8; n < 12; n++) cell(n, r => {
    tussock(r, 23, 50, 82, 2.4, 0.33, 0.84, 18);
    for (let i = 0; i < 6; i++) {
      const x = (r(300 + i) - 0.5) * 42, y = -52 - r(320 + i) * 29;
      c.fillStyle = grey(0.94, 26);
      for (let k = 0; k < 5; k++) c.fillRect(x + k * 0.5 - 1, y + k * 3, 2.3, 2.4);
    }
  });
  const petals: Array<[string, string, string]> = [['#fdf8e6', '#f2ce4c', '#dcd7bd'], ['#ffd84f', '#d28a1c', '#e2ac30'], ['#e4482d', '#3a1614', '#b02c1c'], ['#8c93ea', '#f3e7a0', '#5f67c4']];
  for (let n = 12; n < 16; n++) cell(n, r => {
    for (let i = 0; i < 20; i++) blade((r(i) - 0.5) * 60, 20 + 30 * r(i + 30), (r(i + 60) - 0.5) * 20, 2, '#33451e', i % 3 ? '#7f9540' : '#a3b255');
    const [light, eye, dark] = petals[n - 12];
    for (let i = 0; i < 8; i++) {
      const x = (r(i + 90) - 0.5) * 66, y = -20 - r(i + 100) * 45, s = 4.1 + r(i + 110) * 2.7;
      c.strokeStyle = '#4c6428'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(x * 0.8, 0); c.lineTo(x, y); c.stroke();
      for (let p = 0; p < 6; p++) {
        const a = p / 6 * Math.PI * 2 + r(i);
        c.fillStyle = Math.sin(a) > 0.2 ? dark : light;
        c.beginPath(); c.ellipse(x + Math.cos(a) * s, y + Math.sin(a) * s * 0.66, s * 0.72, s * 0.5, a, 0, 7); c.fill();
      }
      c.fillStyle = eye;
      c.beginPath(); c.ellipse(x, y - 0.5, s * 0.5, s * 0.36, 0, 0, 7); c.fill();
    }
  });
  for (let n = 16; n < 19; n++) cell(n, r => {
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i - 4) * 0.33 + (r(i) - 0.5) * 0.18, len = 42 + 24 * r(i + 20) - Math.abs(i - 4) * 2;
      for (let k = 0; k < 13; k++) {
        const t = k / 13, x = Math.cos(a) * len * t, y = Math.sin(a) * len * t + t * t * 19;
        const s = 9 * (1 - t) + 1.6;
        c.fillStyle = grey(0.34 + 0.44 * t + (i % 2) * 0.09, 6);
        for (const d of [-1, 1]) {
          c.beginPath();
          c.ellipse(x + Math.cos(a + d * 1.25) * s * 0.7, y + Math.sin(a + d * 1.25) * s * 0.7, s, 1.9, a + d * 1.05, 0, 7);
          c.fill();
        }
      }
    }
  });
  for (let n = 19; n < 21; n++) cell(n, r => {
    for (let i = 0; i < 13; i++) {
      const x = (r(i) - 0.5) * 52, len = 48 + 36 * r(i + 20), lean = (r(i + 40) - 0.4) * 20;
      blade(x, len, lean, 2.1, '#3f4d25', i % 3 ? '#8d9b4c' : '#b9b061');
      if (i % 3 === 0) {
        c.strokeStyle = '#6b3f21'; c.lineWidth = 5; c.lineCap = 'round';
        c.beginPath(); c.moveTo(x + lean * 0.78, -len * 0.86); c.lineTo(x + lean, -len * 1.02); c.stroke();
        c.strokeStyle = '#a26a3a'; c.lineWidth = 1.7;
        c.beginPath(); c.moveTo(x + lean * 0.78 - 1.1, -len * 0.86); c.lineTo(x + lean - 1.1, -len * 1.01); c.stroke();
      }
    }
  });
  for (let n = 21; n < 24; n++) cell(n, r => tussock(r, 15, 50, 48, 1.8, 0.33, 0.9, 38));
  for (let n = 24; n < 28; n++) cell(n, r => {
    for (let i = 0; i < 26; i++) {
      const x = (r(i) - 0.5) * 66, y = -4 - r(i + 40) * 33 * (1 - Math.abs(x) / 52), s = 5 + r(i + 80) * 5;
      c.fillStyle = grey(0.2, 4);
      c.beginPath(); c.ellipse(x + 1.5, y + 2, s, s * 0.6, r(i) * 3, 0, 7); c.fill();
      c.fillStyle = grey(0.42 + 0.42 * (i / 26), 12);
      c.beginPath(); c.ellipse(x, y, s, s * 0.56, r(i) * 3, 0, 7); c.fill();
    }
  });
  const fallen = ['#a7702f', '#c08a3c', '#7d5228', '#936c34', '#b7602b'];
  for (let n = 28; n < 32; n++) cell(n, r => {
    for (let i = 0; i < 24; i++) {
      const x = (r(i) - 0.5) * 78, y = -4 - r(i + 40) * 30;
      c.save(); c.translate(x, y); c.rotate(r(i + 60) * 6);
      c.fillStyle = 'rgba(28,20,10,.4)'; c.beginPath(); c.ellipse(1.5, 1.8, 5.2, 2.6, 0, 0, 7); c.fill();
      c.fillStyle = fallen[i % 5]; c.beginPath(); c.ellipse(0, 0, 5, 2.4, 0, 0, 7); c.fill();
      c.restore();
    }
  });
  return canvas;
}

function pick(t: TerrainType, shore: boolean, k: number, patch: number): Plant | null {
  const n = Math.floor(k * 4096);
  if (shore) return k < 0.62 ? REED(n) : TALL(n);
  switch (t) {
    case 'grass':
      if (patch > 0.7 && k < 0.26) return TALL(n);
      if (patch > 0.52 && k > 0.93) return BLOOM(Math.floor(patch * 91));
      return k > 0.9 ? LEAFY(n) : TUFT(n);
    case 'grass_dark':
      if (patch > 0.5 && k < 0.4) return TALL(n);
      if (patch < 0.3 && k > 0.955) return BLOOM(Math.floor(patch * 91));
      return k > 0.84 ? LEAFY(n) : TUFT(n);
    case 'forest_floor': return k < 0.3 ? FERN(n) : k < 0.55 ? LITTER(n) : k < 0.8 ? LEAFY(n) : TUFT(n);
    case 'dirt': return k < 0.24 ? DRY(n) : null;
    case 'sand': return k < 0.12 ? DRY(n) : null;
    default: return null;
  }
}

const COUNT: Partial<Record<TerrainType, number>> = { grass: 11, grass_dark: 13, forest_floor: 9, dirt: 7, sand: 6 };

export class Meadow {
  private readonly source = new CanvasSource({ resource: atlas(), autoGenerateMipmaps: true, mipmapFilter: 'linear' } as ConstructorParameters<typeof CanvasSource>[0]);
  private readonly program = GlProgram.from({ vertex: GRASS_VERT, fragment: GRASS_FRAG, name: 'meadow' });
  private readonly look = new UniformGroup({ uOpacity: { value: 1, type: 'f32' } });
  private readonly state = State.for2d();

  set opacity(v: number) { this.look.uniforms.uOpacity = v; }

  /** Plant one patch. `paint` is the finished ground in RGBA rows of `stride` pixels. */
  build(
    x0: number, y0: number, w: number, h: number, paint: Uint8ClampedArray, stride: number,
    tile: (x: number, y: number) => TileData, field: HeightField, seed: number, density: number,
    sky: UniformGroup, land: TextureSource, wear: TextureSource, noise: TextureSource
  ): Mesh<Geometry, Shader> | null {
    const found: Array<{ x: number; y: number; p: Plant; k: number; sy: number }> = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = x0 + i, y = y0 + j, t = tile(x, y).terrain;
      const n = COUNT[t];
      if (!n) continue;
      const patch = hash(Math.floor(x / 3), Math.floor(y / 3), seed + 5) * 0.5 + hash(Math.floor((x + 1) / 5), Math.floor((y + 2) / 5), seed + 9) * 0.5;
      const wet = (a: number, b: number) => tile(x + a, y + b).terrain.endsWith('water');
      const bank = wet(1, 0) || wet(-1, 0) || wet(0, 1) || wet(0, -1);
      const total = Math.round(n * density * (0.72 + 0.6 * patch));
      for (let q = 0; q < total; q++) {
        const u = hash(x * 57 + q, y, seed + 31), v = hash(x, y * 57 + q, seed + 32), k = hash(x + q * 13, y - q * 7, seed + 33);
        const shore = bank && k > 0.45 && patch > 0.36 && field.waterAt(x + u, y + v) > 0.2;
        const p = pick(t, shore, shore ? (k - 0.45) / 0.55 : k, patch);
        if (p) found.push({ x: x + u, y: y + v, p, k: hash(q, x + y * 97, seed), sy: x + u + y + v });
      }
    }
    if (!found.length) return null;
    found.sort((a, b) => a.sy - b.sy);
    const n = found.length;
    const position = new Float32Array(n * 8), reach = new Float32Array(n * 8), uv = new Float32Array(n * 8);
    const where = new Float32Array(n * 8), tint = new Float32Array(n * 16), sway = new Float32Array(n * 8);
    const index = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const { x, y, p, k } = found[i];
      const s = tileToScreen(x, y, field.at(x, y));
      const size = 0.78 + 0.5 * k, flip = k * 7 % 1 < 0.5 ? -1 : 1;
      const px = Math.round((x - x0) * DENSITY) + PAD, py = Math.round((y - y0) * DENSITY) + PAD;
      let r = 0, g = 0, b = 0;
      for (const [a, c] of [[0, 0], [5, 2], [-4, 3], [2, -5]] as const) {
        const o = (Math.max(0, Math.min(stride - 1, py + c)) * stride + Math.max(0, Math.min(stride - 1, px + a))) * 4;
        r += paint[o]; g += paint[o + 1]; b += paint[o + 2];
      }
      const lift = 1 / 1020 * (0.93 + 0.16 * (k * 11 % 1));
      const u0 = p.cell % COLS / COLS, v0 = Math.floor(p.cell / COLS) / ROWS;
      for (let c = 0; c < 4; c++) {
        const right = c === 1 || c === 2, top = c < 2, o = i * 8 + c * 2;
        position[o] = s.x; position[o + 1] = s.y;
        reach[o] = (right ? 0.5 : -0.5) * p.w * size * flip;
        reach[o + 1] = (top ? -0.93 : 0.07) * p.h * size;
        uv[o] = u0 + (right ? 0.995 : 0.005) / COLS;
        uv[o + 1] = v0 + (top ? 0.005 : 0.995) / ROWS;
        where[o] = x; where[o + 1] = y;
        sway[o] = k * 6.28 + x; sway[o + 1] = top ? p.h / 23 : 0;
        const q = i * 16 + c * 4;
        tint[q] = r * lift; tint[q + 1] = g * lift; tint[q + 2] = b * lift; tint[q + 3] = p.tint;
      }
      index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const geometry = new Geometry({
      attributes: { aPosition: position, aReach: reach, aUV: uv, aTile: where, aSway: sway,
        aTint: { buffer: tint, format: 'float32x4' } },
      indexBuffer: index,
    });
    const shader = new Shader({
      glProgram: this.program,
      resources: { sky, look: this.look, uBlades: this.source, uLand: land, uWear: wear, uNoise: noise },
    });
    return new Mesh({ geometry, shader, state: this.state });
  }

  destroy(): void { this.source.destroy(); }
}
