// Finds in the wild, built with the same modeller as the soldiers and engines
// so they sit in the world with the same light and grain.
import { CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { IGameEngine } from '../core/contracts';
import type { DiscoveryKind } from '../core/types';
import type { Stamp } from './BattleEffects';
import { flame } from './BattleEffects';
import { drawBarrel, drawTreasureChest, wheel } from './Engines';
import { hash } from './GroundMaterial';
import { getIsoDepth, tileToScreen } from './IsoMath';
import type { CastShadows } from './Landscape';
import {
  MAT_CLOTH, MAT_EMISSIVE, MAT_IRON, MAT_WOOD, Model, ashWood, brass, crimson, darkIron, darkWood, flax, gold, iron, leather,
  linen, mat, oak, parchment, steel, walnut, type V,
} from './Model';
import type { TerrainRenderer, WorldRect } from './TerrainRenderer';

const W = 210, H = 210, GROUND = 150, SCALE = 2;
const FADE_TICKS = 60;
const SIZE = 1.42;
const granite = mat(0xa9a498, MAT_CLOTH), slate = mat(0x7f7a70, MAT_CLOTH), moss = mat(0x6d7a45, MAT_CLOTH);
const canvas = mat(0xd9c7a0, MAT_CLOTH), canvasShade = mat(0xb49c70, MAT_CLOTH), glow = mat(0xffd77a, MAT_EMISSIVE);

function stones(m: Model, ring: number, salt: number): void {
  for (let i = 0; i < ring; i++) {
    const a = hash(i, salt, 1) * 6.28, r = 17 + hash(i, salt, 2) * 15, s = 1.6 + hash(i, salt, 3) * 2.8;
    m.orb([Math.cos(a) * r, Math.sin(a) * r, s * 0.3], s, s * 0.8, s * 0.62, i % 3 ? granite : slate, 7);
  }
}

function caravan(m: Model): void {
  // One wheel gone, so the bed leans on its corner.
  const lean = (x: number, y: number, z: number): V => [x, y, z + y * 0.16 - x * 0.05];
  wheel(m, -9, -11.5, 9, 0.3);
  wheel(m, 8, -11.5, 9, 0.8);
  wheel(m, -9, 11.5, 9, 0.1);
  m.lathe([17, 19, 0.6], [17, 19, 2.6], [[0, 6.4], [0, 8.6], [1, 8.6], [1, 6.4]], walnut, 20);
  for (let i = 0; i < 4; i++) m.rod([17, 19, 1.6], [17 + Math.cos(i * 1.57) * 7, 19 + Math.sin(i * 1.57) * 7, 1.6], 0.8, oak, 0.6, 6);
  for (let i = -3; i <= 3; i++) m.panel([lean(-19, i * 2.9 - 1.35, 10), lean(16, i * 2.9 - 1.35, 10), lean(16, i * 2.9 + 1.35, 10), lean(-19, i * 2.9 + 1.35, 10)], i % 2 ? ashWood : oak);
  for (const s of [-1, 1]) for (const z of [12.5, 15.8]) m.rod(lean(-19, s * 10, z), lean(16, s * 10, z), 1.1, walnut, 1.1, 6);
  for (const s of [-1, 1]) for (const x of [-18, -6, 5, 15]) m.rod(lean(x, s * 10, 9), lean(x, s * 10, 18.5), 1, darkWood, 0.9, 6);
  // Hoops with torn canvas across the rear half.
  const arch = (x: number): V[] => Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI * i / 8;
    return lean(x, -Math.cos(a) * 10.6, 17 + Math.sin(a) * 13);
  });
  for (const x of [-18, -8, 2, 12]) m.tube(arch(x), Array(9).fill(0.6), oak, 5);
  m.drape([arch(-19), arch(-13).map(p => [p[0], p[1], p[2] - 0.8] as V), arch(-7), arch(-1).map(p => [p[0], p[1], p[2] - 1.1] as V), arch(3)], canvas,
    (u, v) => (Math.sin(v * 22 + u * 3) > 0.86 ? canvasShade : u > 0.9 && Math.sin(v * 31) > 0 ? linen : canvas));
  m.orb(lean(8, -3, 13), 4.6, 4.2, 3.6, flax, 10);
  m.orb(lean(9, 4.5, 13), 4.2, 3.8, 3.4, parchment, 10);
  drawTreasureChest(m, [27, 3, 3.2], 9, 7.6, 6.6, true);
  drawBarrel(m, [23, -9, 4.4], 3.8, 8.8);
  m.lathe([31, -12, 3.6], [24, -17, 3.6], [[0, 2.9], [0.5, 3.9], [1, 2.9]], oak, 10);
  for (let i = 0; i < 9; i++) m.orb([29 + hash(i, 4, 6) * 7, 7 + hash(i, 5, 6) * 7, 0.5], 0.95, 0.95, 0.4, gold, 7);
}

function camp(m: Model): void {
  // A ridge tent with striped cloth, guy ropes and an open flap.
  const ridge = 24, half = 15, len = 17;
  const side = (s: number): V[][] => [-1, -0.34, 0.34, 1].map(k => [0, 0.33, 0.66, 1].map(t =>
    [k * len - 8, s * half * t, ridge * (1 - t) - Math.sin(t * Math.PI) * 1.9] as V));
  const stripes = (u: number, v: number) => (v > 0.92 ? leather : Math.floor(u * 7) % 2 ? crimson : canvas);
  m.drape(side(-1), canvas, stripes);
  m.drape(side(1), canvas, stripes);
  m.panel([[-25, -half, 0], [-25, half, 0], [-25, 0, ridge]], canvasShade);
  m.panel([[9, -half, 0], [9, -4, 0], [9, 0, ridge]], canvas);
  m.panel([[9, half, 0], [12, 6, 0], [9, 0, ridge]], linen);
  m.panel([[8.6, -5, 0.2], [8.6, 7, 0.2], [8.6, 0, ridge - 1]], mat(0x2a1e18, MAT_CLOTH));
  for (const x of [-25, 9]) m.rod([x, 0, 0], [x, 0, ridge + 4], 0.95, walnut, 0.7, 6);
  for (const [x, y] of [[-25, -24], [9, -24], [-25, 24], [9, 24]]) m.rod([x, 0, ridge], [x + Math.sign(x) * 3, y, 0], 0.32, linen, 0.32, 5);
  m.orb([9, 0, ridge + 5], 1.5, 1.5, 1.7, brass, 8);
  // Fire ring with crossed logs. The flames are live.
  for (let i = 0; i < 9; i++) m.orb([28 + Math.cos(i * 0.7) * 6.2, 9 + Math.sin(i * 0.7) * 6.2, 1.1], 1.9, 1.7, 1.4, i % 2 ? granite : slate, 7);
  for (let i = 0; i < 4; i++) { const a = i * 0.8; m.rod([28 - Math.cos(a) * 5, 9 - Math.sin(a) * 5, 1], [28 + Math.cos(a) * 4, 9 + Math.sin(a) * 4, 3.4], 1.1, darkWood, 0.9, 6); }
  // Arms rack: spears, a sword and a round shield.
  m.rod([18, -25, 8], [30, -19, 8], 0.8, oak, 0.8, 6);
  for (const [x, y] of [[18, -25], [30, -19]]) m.rod([x, y, 0], [x, y, 11], 0.9, walnut, 0.8, 6);
  for (let i = 0; i < 3; i++) {
    const x = 20 + i * 3.4, y = -24 + i * 1.7;
    m.rod([x + 2, y + 5, 0], [x, y, 25], 0.6, ashWood, 0.5, 6);
    m.lathe([x, y, 25], [x - 0.5, y - 1, 30], [[0, 0.7], [0.3, 1.5], [1, 0.1]], steel, 8);
  }
  m.lathe([31, -13, 6], [32.4, -11.6, 6.6], [[0, 6.4], [0.6, 5.6], [1, 0.4]], mat(0x8a2a2c, MAT_WOOD), 18);
  m.orb([32.6, -11.4, 6.8], 1.7, 1.7, 1.7, iron, 9);
}

function shrine(m: Model): void {
  m.box([0, 0, 1.6], 36, 36, 3.2, slate);
  m.box([0, 0, 4.4], 30, 30, 2.6, granite);
  for (const x of [-10.5, 10.5]) for (const y of [-10.5, 10.5]) {
    m.box([x, y, 6.6], 6, 6, 2, granite);
    m.lathe([x, y, 7.4], [x, y, 27], [[0, 2.5], [0.08, 2.1], [0.9, 1.8], [1, 2.6]], granite, 12);
    m.box([x, y, 28], 5.4, 5.4, 1.8, slate);
  }
  m.box([0, 0, 30.2], 29, 29, 2.8, granite);
  const tile = mat(0x9c5a3c, MAT_WOOD), eave = 17;
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    const p = (x: number, y: number, z: number): V => [x * c - y * s, x * s + y * c, z];
    for (let r = 0; r < 5; r++) {
      const u = r / 5, v = (r + 1) / 5, z = (t: number) => 31.4 + t * 15 + (1 - t) * -1;
      m.panel([p(eave * (1 - u), -eave * (1 - u), z(u)), p(eave * (1 - u), eave * (1 - u), z(u)), p(eave * (1 - v), eave * (1 - v), z(v) + 0.5), p(eave * (1 - v), -eave * (1 - v), z(v) + 0.5)], r % 2 ? tile : mat(0x85472f, MAT_WOOD));
    }
  }
  m.rod([0, 0, 45], [0, 0, 52], 0.7, gold, 0.5, 8);
  m.orb([0, 0, 50], 2.1, 2.1, 2.1, gold, 12);
  // A small altar with a kept flame.
  m.box([0, 0, 9.4], 9, 9, 7.4, granite);
  m.box([0, 0, 13.6], 11, 11, 1.2, slate);
  m.lathe([0, 0, 14.2], [0, 0, 17.2], [[0, 1.6], [0.5, 3.2], [1, 3.6]], brass, 12);
  m.orb([0, 0, 17.6], 2.6, 2.6, 1.6, glow, 10);
  for (let i = 0; i < 7; i++) m.orb([14 + hash(i, 8, 1) * 6, -16 + hash(i, 8, 2) * 30, 1.2 + hash(i, 8, 3) * 2], 3.2, 2.8, 1.3, moss, 8);
  stones(m, 9, 44);
}

function watchpost(m: Model): void {
  const posts: Array<[number, number]> = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
  for (const [x, y] of posts) m.rod([x * 1.35, y * 1.35, 0], [x, y, 46], 1.7, walnut, 1.3, 8);
  for (const z of [12, 27]) for (let i = 0; i < 4; i++) {
    const a = posts[i], b = posts[(i + 1) % 4], k = 1.35 - z / 46 * 0.35, n = 1.35 - (z + 12) / 46 * 0.35;
    m.rod([a[0] * k, a[1] * k, z], [b[0] * k, b[1] * k, z], 1, oak, 1, 6);
    m.rod([a[0] * k, a[1] * k, z], [b[0] * n, b[1] * n, z + 12], 0.75, darkWood, 0.75, 6);
  }
  for (let i = -5; i <= 5; i++) m.box([i * 2.6, 0, 42], 2.3, 29, 1.5, i % 2 ? ashWood : oak);
  for (const s of [-1, 1]) for (const z of [46, 49.5]) {
    m.rod([-13, s * 13, z], [13, s * 13, z], 0.85, walnut, 0.85, 6);
    if (s < 0 || z < 47) m.rod([s * 13, -13, z], [s * 13, 13, z], 0.85, walnut, 0.85, 6);
  }
  for (const [x, y] of posts) m.rod([x * 1.25, y * 1.25, 42], [x * 1.1, y * 1.1, 62], 1.1, walnut, 0.9, 6);
  const thatch = mat(0xb99552, MAT_WOOD), dark = mat(0x8f6f3b, MAT_WOOD);
  for (let k = 0; k < 10; k++) {
    const a = k / 10 * 6.283, b = (k + 1) / 10 * 6.283;
    for (let r = 0; r < 4; r++) {
      const at = (t: number, q: number): V => [Math.cos(q) * 20 * (1 - t), Math.sin(q) * 20 * (1 - t), 59 + t * 17];
      m.panel([at(r / 4, a), at(r / 4, b), at((r + 1) / 4.02, b), at((r + 1) / 4.02, a)], (k + r) % 2 ? thatch : dark);
    }
  }
  m.rod([0, 0, 74], [0, 0, 84], 0.7, darkWood, 0.5, 6);
  // Ladder and a brass spyglass left on the rail.
  for (const s of [-2.6, 2.6]) m.rod([27, s, 0], [14.5, s, 43], 0.8, oak, 0.7, 6);
  for (let i = 1; i < 9; i++) m.rod([27 - i * 1.4, -2.6, i * 4.8], [27 - i * 1.4, 2.6, i * 4.8], 0.6, ashWood, 0.6, 5);
  m.lathe([8, -16, 51], [18, -20, 54], [[0, 1], [0.5, 1.3], [0.55, 1.7], [1, 2]], brass, 10);
  m.rod([-13, 14, 46], [-13, 14, 52], 1.8, darkIron, 2.3, 8);
  stones(m, 10, 91);
}

const BUILD: Record<DiscoveryKind, (m: Model) => void> = { caravan, camp, shrine, watchpost };
const FACING: Record<DiscoveryKind, number> = { caravan: 0.5, camp: 0.95, shrine: 0.52, watchpost: 0.4 };

/** Where a model point lands relative to the sprite's foot, in world pixels. */
function onScreen(kind: DiscoveryKind, [x, y, z]: V): [number, number] {
  // The modeller turns everything a further eighth to face the diagonal.
  const c = Math.cos(FACING[kind] + Math.PI / 4), s = Math.sin(FACING[kind] + Math.PI / 4);
  return [(x * c - y * s) * SIZE, ((x * s + y * c) * 0.5 - z * Math.sqrt(0.75)) * SIZE];
}

export function drawDiscovery(kind: DiscoveryKind): Uint8ClampedArray {
  return Model.renderSSAA(W, H, GROUND, SCALE, FACING[kind], BUILD[kind]);
}

export class DiscoveryLayer {
  private readonly art = new Map<DiscoveryKind, Texture>();
  private readonly nodes = new Map<number, { box: Container; body: Sprite; mark: Graphics }>();

  private texture(kind: DiscoveryKind): Texture {
    let t = this.art.get(kind);
    if (!t) {
      const el = document.createElement('canvas');
      el.width = W;
      el.height = H;
      const c = el.getContext('2d')!, image = c.createImageData(W, H);
      image.data.set(drawDiscovery(kind));
      c.putImageData(image, 0, 0);
      t = new Texture({ source: new CanvasSource({ resource: el }) });
      this.art.set(kind, t);
    }
    return t;
  }

  update(engine: IGameEngine, terrain: TerrainRenderer, parent: Container, shadows: CastShadows, draw: Stamp, view: WorldRect, time: number,
    lamp: (x: number, y: number, rx: number, ry: number, color: number, strength: number) => void, night: number): void {
    for (const d of engine.discoveries) {
      const seen = engine.getTileVisibility(engine.humanPlayerId, Math.floor(d.x), Math.floor(d.y));
      const p = tileToScreen(d.x, d.y, terrain.getElevationAt(d.x, d.y));
      // Wagons and tents move on once claimed. Stone and timber stay.
      const leaves = d.kind === 'caravan' || d.kind === 'camp';
      const fade = d.claimedBy === null || !leaves ? 1 : 1 - (engine.tick - d.claimedTick) / FADE_TICKS;
      let n = this.nodes.get(d.id);
      if (!seen || fade <= 0 || p.x < view.minX || p.x > view.maxX || p.y < view.minY || p.y > view.maxY + 90) {
        if (n) n.box.visible = false;
        continue;
      }
      if (!n) {
        const box = new Container(), body = new Sprite(this.texture(d.kind)), mark = new Graphics();
        body.anchor.set(0.5, GROUND / H);
        body.scale.set(SIZE / SCALE);
        box.addChild(body, mark);
        parent.addChild(box);
        n = { box, body, mark };
        this.nodes.set(d.id, n);
      }
      n.box.visible = true;
      n.box.alpha = fade;
      n.box.position.set(p.x, p.y);
      n.box.zIndex = getIsoDepth(d.x, d.y, 0.05);
      shadows.project(n.body, p.x, p.y, false, false);
      draw('ground', 80, p.x, p.y, 118, 60, 0.42 * fade, 0x140f0a);
      if (d.kind === 'camp' && fade > 0.9 && seen === 2) {
        const f = onScreen('camp', [28, 9, 2]);
        flame(draw, p.x + f[0], p.y + f[1], 17, time + d.id, 0.95);
        draw('light', 80, p.x + f[0], p.y + f[1] - 3, 46, 38, 0.5, 0xff8a2a);
      }
      if (d.kind === 'shrine' && seen === 2) draw('light', 80, p.x, p.y - 22, 34, 30, 0.5 + 0.08 * Math.sin(time * 9), 0xffc558);
      n.mark.clear();
      if (d.claimedBy !== null) continue;
      // An unclaimed find carries a slow golden marker, visible from afar.
      const bob = Math.sin(time * 2.1 + d.id) * 2.6, y = -(d.kind === 'watchpost' ? 124 : d.kind === 'shrine' ? 94 : 72) + bob, w = 5.2;
      n.mark.poly([0, y - 8, w, y, 0, y + 8, -w, y]).fill(0xffd35c).stroke({ width: 1.4, color: 0x4a2f0c });
      n.mark.poly([0, y - 8, w, y, 0, y]).fill({ color: 0xfff4c4, alpha: 0.75 });
      const ring = (time * 0.42 + d.id * 0.31) % 1;
      n.mark.ellipse(0, 0, 24 + ring * 26, 12 + ring * 13).stroke({ width: 1.5, color: 0xffdf8c, alpha: (1 - ring) * 0.55 });
      lamp(p.x, p.y - 4, 92, 62, 0xffcf7a, 0.12 + 0.3 * night);
    }
  }

  clear(): void {
    for (const n of this.nodes.values()) n.box.destroy({ children: true });
    this.nodes.clear();
  }

  destroy(): void {
    this.clear();
    for (const t of this.art.values()) t.destroy(true);
    this.art.clear();
  }
}
