// Everything in the starting town that is not a building of the game: trees,
// garden walls, lamps, market stalls, parked cars, the railway.
import { Container, Graphics, Sprite } from 'pixi.js';
import type { IGameEngine } from '../core/contracts';
import type { BuildingEntity } from '../core/types';
import { TOWN_PLAN, TOWN_SKINS } from '../town/Town';
import { tileToScreen } from './IsoMath';
import { Art, type Box, overlaps, type TownArt } from './TownArt';
import { TownPiece } from './TownPiece';
import type { WorldRect } from './TerrainRenderer';

interface Prop { piece: TownPiece; x0: number; y0: number; x1: number; y1: number; small: boolean; of?: string; lamp?: 'street' | 'square'; tx: number; ty: number; name: string; gone?: boolean }
interface House {
  b: BuildingEntity;
  piece: TownPiece;
  parts: Prop[];
  join?: string;
  site: Graphics | null;
  /** The dug plot, under everyone's feet. */
  dig: Graphics | null;
  stage: string;
  x: number;
  y: number;
}

/** Street furniture too small to matter once the whole town is in view. */
const SMALL = /^(bench|tavuk|flower|bush_0|tea|tugla|dumpster|pota|odun|camasir|kum|cakil|betoniyer|pit)/;
/** Lie flat: always under people's feet. */
const FLAT = /^ray$/;

export class TownScenery {
  readonly shadows = new Container();
  readonly flat = new Container();
  private props: Prop[] = [];
  private readonly houses = new Map<number, House>();
  private engine: IGameEngine | null = null;
  private origin = { x: 0, y: 0 };
  private marketGone = false;
  private built = false;

  constructor(readonly art: TownArt, private readonly scene: Container) {
    this.shadows.label = 'townShadows';
    this.flat.label = 'townFlat';
    this.shadows.addChild(this.woods);
  }

  attach(engine: IGameEngine): void {
    this.clear();
    this.engine = engine;
    const at = engine.config.townOrigin;
    if (at) this.origin = at;
  }

  get active(): boolean { return this.art.ready && Boolean(this.engine?.config.townOrigin); }

  private place(name: string, tx: number, ty: number, scale = 1, front = 0): Prop | null {
    const art = this.art.get(name);
    if (!art) return null;
    const p = tileToScreen(tx, ty), flat = FLAT.test(name);
    const piece = new TownPiece(art, flat ? this.flat : this.scene, this.shadows, tx, ty, p.x, p.y, scale, front);
    return {
      piece, x0: p.x + art.left * scale, y0: p.y + art.top * scale,
      x1: p.x + (art.left + art.width) * scale + (art.shade ? 60 : 0), y1: p.y + (art.top + art.height) * scale,
      small: SMALL.test(name), tx, ty, name,
      lamp: name.startsWith('lamp') ? 'street' : name.startsWith('globelamp') ? 'square' : undefined,
    };
  }

  private build(): void {
    this.built = true;
    const data = this.art.data!, { x: ox, y: oy } = this.origin, W = this.engine!.mapWidth;
    const put = (p: Prop | null, of?: string) => { if (p) { p.of = of; this.props.push(p); } };
    for (const [name, x, y, s, extra] of data.inst) put(this.place(name, ox + x, oy + y, s, extra?.front ?? 0), extra?.of);
    for (const [name, x, y, hw, hh, kind] of data.own) {
      const art = this.art.get(name);
      if (!art) continue;
      // Wires hang high over the street; everything passes beneath them.
      void hw; void hh;
      put(this.place(name, ox + x, oy + y, 1, kind === 1 ? 0.6 : 0));
    }
    // The railway runs on past the town to both edges of the map.
    for (const row of [16.55, 14.45]) {
      for (let x = ox - 2; x > -4; x -= 4) put(this.place('ray', x, oy + row));
      for (let x = ox + TOWN_PLAN.size + 2; x < W + 4; x += 4) put(this.place('ray', x, oy + row));
    }
  }

  update(view: WorldRect, zoom: number, night: number, lamp?: (x: number, y: number, rx: number, ry: number, color: number, strength: number) => void): void {
    this.art.update();
    // Ensure visible buildings & parts sync to the latest Art version immediately so no sprite keeps an evicted source
    for (const h of this.houses.values()) {
      h.piece.syncVersion();
      for (const p of h.parts) p.piece.syncVersion();
    }
    if (this.engine && this.art.ready) this.surveyWalls();
    if (this.active) {
      if (!this.built) { this.build(); this.clearPlots(); }
      const tiny = zoom < 0.34;
      for (const p of this.props) {
        const on = overlaps(view, p.x0, p.y0, p.x1, p.y1) && !(tiny && p.small) && !p.gone && !(p.of && this.marketGone);
        p.piece.show(on);
        if (on && p.lamp && night > 0.05 && lamp) {
          const high = p.lamp === 'street';
          lamp(p.piece.x, p.piece.y - (high ? 0 : 20), high ? 210 : 140, high ? 112 : 78, 0xffbe72, (high ? 0.36 : 0.32) * night);
        }
      }
    }
  }

  /** Trees that can be felled grow as tall as those in the streets. */
  tree(id: number, type: string): Art | null {
    if (!this.active) return null;
    return this.art.get(type === 'tree_pine' ? `pine_${1 + (id % 3)}` : `tree_${2 + ((id * 7) % 5)}`);
  }

  treeShade(art: Art, x: number, y: number, k: number): void {
    if (!art.shade) return;
    let s = this.woods.children[this.usedShades++];
    if (!s) s = this.woods.addChild(new Sprite());
    s.visible = true;
    s.texture = art.shade.texture;
    s.scale.set(art.shade.scale * k);
    s.position.set(x + art.shade.x * k, y + art.shade.y * k);
  }
  private readonly woods = new Container<Sprite>();
  private usedShades = 0;
  finishShades(): void {
    for (let i = this.usedShades; i < this.woods.children.length; i++) this.woods.children[i].visible = false;
    this.usedShades = 0;
  }

  // --- Buildings ---------------------------------------------------------

  /** Walls join their neighbours; a gate shows its barrier up or down. */
  private joints(b: BuildingEntity): string[] {
    if (b.skin === 'kapi') return [`kapi_${b.gateOrientation === 'nw_se' ? 'x' : 'y'}${b.gateOpen ? 1 : 0}`];
    const at = (x: number, y: number) => this.wallTiles.has(y * 4096 + x), { tileX: x, tileY: y } = b;
    const px = at(x + 1, y), nx = at(x - 1, y), py = at(x, y + 1), ny = at(x, y - 1), out: string[] = [];
    if (px) out.push('dvr_px');
    if (nx) out.push('dvr_nx');
    if (py) out.push('dvr_py');
    if (ny) out.push('dvr_ny');
    if (!out.length) return ['dvr_px', 'dvr_nx'];
    if (!((px && nx && !py && !ny) || (py && ny && !px && !nx))) out.push('dvr_post');
    return out;
  }
  private readonly wallTiles = new Set<number>();
  private wallStamp = '';

  private surveyWalls(): void {
    const all = this.engine!.buildings;
    let count = 0;
    let hash = 0;
    for (const b of all.values()) {
      if (!b.skin && b.type !== 'stone_wall' && b.type !== 'gate' && b.type !== 'nobet_kulesi') continue;
      count++;
      hash = (hash * 31 + b.id * (b.constructed ? 7 : 3)) | 0;
    }
    const stamp = `${count}|${hash}`;
    if (stamp === this.wallStamp) return;
    this.wallStamp = stamp;
    this.wallTiles.clear();
    for (const b of all.values()) {
      if (b.type !== 'stone_wall' && b.type !== 'gate' && b.type !== 'nobet_kulesi') continue;
      for (let y = 0; y < b.sizeY; y++) for (let x = 0; x < b.size; x++) this.wallTiles.add((b.tileY + y) * 4096 + b.tileX + x);
    }
    this.clearPlots();
  }

  /** Trees and street furniture make way for whatever the player builds or paves there. */
  private clearPlots(): void {
    if (!this.built) return;
    const e = this.engine!, { x: ox, y: oy } = this.origin, N = TOWN_PLAN.size;
    const planned = new Set(TOWN_PLAN.buildings.map((b) => `${b[0]},${ox + b[1]},${oy + b[2]}`));
    const taken = new Set<number>();
    let hasPazar = false;
    for (const b of e.buildings.values()) {
      if (b.skin === 'pazar' && b.constructed) hasPazar = true;
      if (planned.has(`${b.skin},${b.tileX},${b.tileY}`)) continue;
      for (let y = 0; y < b.sizeY; y++) for (let x = 0; x < b.size; x++) taken.add((b.tileY + y) * 4096 + b.tileX + x);
    }
    if (hasPazar) this.marketGone = false;
    for (const p of this.props) {
      const x = Math.floor(p.tx), y = Math.floor(p.ty), px = x - ox, py = y - oy;
      if (p.gone || px < 0 || py < 0 || px >= N || py >= N) continue;
      const now = e.getTile(x, y)?.terrain;
      p.gone = taken.has(y * 4096 + x) || (now !== TOWN_PLAN.terrain(px, py) && now !== 'shallow_water');
    }
  }

  has(b: BuildingEntity): boolean {
    if (b.skin === 'duvar' || b.skin === 'kapi') return this.art.ready;
    return this.art.ready && this.art.has(b.skin) || Boolean(this.art.ready && b.skin && this.art.data?.parts[b.skin]) || Boolean(b.skin && TOWN_SKINS[b.skin]?.open && this.art.ready); }

  anchor(b: BuildingEntity): { x: number; y: number; tx: number; ty: number } {
    const tx = b.tileX + b.size / 2 + (b.offX ?? 0), ty = b.tileY + b.sizeY / 2 + (b.offY ?? 0);
    const elev = this.engine?.getTile(Math.floor(tx), Math.floor(ty))?.elevation ?? 0;
    const p = tileToScreen(tx, ty, elev);
    return { x: p.x, y: p.y, tx, ty };
  }

  house(b: BuildingEntity): House {
    let h = this.houses.get(b.id);
    if (h) return h;
    const at = this.anchor(b), name = b.skin!, art = this.art.get(name) ?? empty(this.art);
    const parts = (this.art.data!.parts[name] ?? []).map(([n, dx, dy, s]) => this.place(n, at.tx + dx, at.ty + dy, s)).filter((p): p is Prop => Boolean(p));
    h = { b, piece: new TownPiece(art, this.scene, this.shadows, at.tx, at.ty, at.x, at.y), parts, site: null, dig: null, stage: '', x: at.x, y: at.y };
    this.houses.set(b.id, h);
    return h;
  }

  /** World rectangle a building's picture can touch. */
  bounds(b: BuildingEntity): [number, number, number, number] {
    const h = this.house(b), a = h.piece.art;
    const half = (b.size + b.sizeY) * 24;
    return [Math.min(h.x + a.left, h.x - half), Math.min(h.y + a.top, h.y - half / 2 - 120), Math.max(h.x + a.left + a.width + 120, h.x + half), Math.max(h.y + a.top + a.height, h.y + half / 2)];
  }

  hideHouse(id: number): void {
    const h = this.houses.get(id);
    if (!h) return;
    h.piece.show(false);
    for (const p of h.parts) p.piece.show(false);
    if (h.site) h.site.visible = false;
    if (h.dig) h.dig.visible = false;
  }

  dropHouse(id: number): void {
    const h = this.houses.get(id);
    if (!h) return;
    this.unveil(h);
    h.piece.destroy();
    for (const p of h.parts) p.piece.destroy();
    h.site?.destroy();
    h.dig?.destroy();
    this.houses.delete(id);
    if (h.b.skin === 'pazar') this.marketGone = true;
  }

  /** Draws a building in view, finished or rising. Returns how tall it stands, in world pixels. */
  drawHouse(b: BuildingEntity, zoom: number, night: number, time: number): number {
    const h = this.house(b), art = h.piece.art, done = b.constructed, k = done ? 1 : Math.max(0, Math.min(1, b.buildProgress));
    if (b.skin === 'duvar' || b.skin === 'kapi') {
      const names = this.joints(b), key = names.join();
      if (key !== h.join) {
        h.join = key;
        for (const p of h.parts) p.piece.destroy();
        h.parts = names.map((n) => this.place(n, h.piece.tx, h.piece.ty)).filter((p): p is Prop => Boolean(p));
      }
    }
    this.art.want(art, zoom);
    const flash = b.hitFlashTimer > 0 ? 0xffddba : 0xffffff;
    if (done) {
      h.piece.show(true);
      if (h.stage !== 'done') {
        h.stage = 'done';
        this.unveil(h);
        h.site?.destroy();
        h.dig?.destroy();
        h.site = h.dig = null;
        if (h.piece.shade) h.piece.shade.alpha = 1;
      }
      h.piece.tint(flash);
      h.piece.lights(night);
      for (const p of h.parts) p.piece.show(true);
      return -art.top;
    }
    return this.drawSite(h, k, time);
  }

  /** Reinforced concrete goes up floor by floor behind a scaffold. */
  private drawSite(h: House, k: number, time: number): number {
    void time;
    const art = h.piece.art, b = h.b, key = `${Math.floor(k * 60)}|${art.version}`;
    let roof = Infinity;
    for (const box of art.boxes) roof = Math.min(roof, box[0] + box[1]);
    const tall = Math.max(30, roof * 24 - art.top), rise = Math.max(0, (k - 0.12) / 0.88), high = tall * Math.min(1, rise);
    const count = Math.floor(k * h.parts.length + 0.001);
    h.parts.forEach((p, i) => p.piece.show(i < count));
    if (!h.site) {
      h.site = new Graphics();
      h.site.zIndex = h.piece.tx + h.piece.ty;
      this.scene.addChild(h.site);
      h.dig = this.flat.addChild(new Graphics());
    }
    h.site.visible = h.dig!.visible = true;
    h.piece.show(rise > 0);
    if (key === h.stage) return high;
    h.stage = key;
    const g = h.site.clear(), at = (x: number, y: number, z = 0): [number, number] => [h.x + (x - y) * 48, h.y + (x + y) * 24 - z];
    const quad = (box: Box, z: number) => [...at(box[0], box[1], z), ...at(box[2], box[1], z), ...at(box[2], box[3], z), ...at(box[0], box[3], z)];
    const plot: Box = [-b.size / 2 - (b.offX ?? 0), -b.sizeY / 2 - (b.offY ?? 0), b.size / 2 - (b.offX ?? 0), b.sizeY / 2 - (b.offY ?? 0)];
    // Dug ground, string lines and corner stakes.
    const pit = h.dig!.clear();
    pit.poly(quad(plot, 0)).fill({ color: 0x8a6a48, alpha: 0.72 }).stroke({ width: 1.4, color: 0xf2e6c8, alpha: 0.7 });
    for (const [x, y] of [[plot[0], plot[1]], [plot[2], plot[1]], [plot[2], plot[3]], [plot[0], plot[3]]]) {
      const [sx, sy] = at(x, y);
      pit.rect(sx - 1.6, sy - 16, 3.2, 17).fill(0xc89a5e);
    }
    if (h.piece.shade) h.piece.shade.alpha = Math.min(1, rise * 1.2);
    // Only what is already standing shows; reuse the Graphics mask instead of recreating 60x per building.
    if (rise < 0.985 && rise > 0) {
      let wall = this.masks.get(h.b.id);
      if (!wall) {
        wall = new Graphics();
        this.scene.addChild(wall);
        this.masks.set(h.b.id, wall);
      } else {
        wall.clear();
      }
      for (const box of art.boxes) {
        const [x0, y0, x1, y1] = box, a = at(x0 - 0.5, y1 + 0.5), c = at(x1 + 0.5, y1 + 0.5), d = at(x1 + 0.5, y0 - 0.5);
        wall.poly([a[0], a[1] - high, c[0], c[1] - high, d[0], d[1] - high, d[0], d[1] + 40, c[0], c[1] + 60, a[0], a[1] + 40]).fill(0xffffff);
      }
      for (const s of h.piece.strips) s.mask = wall;
      for (const box of art.boxes) {
        const k0 = Math.min(0.22, (box[2] - box[0]) * 0.06), slab: Box = [box[0] + k0, box[1] + k0, box[2] - k0, box[3] - k0];
        const [a, c, d] = [at(slab[0], slab[3], high), at(slab[2], slab[3], high), at(slab[2], slab[1], high)];
        // The storey under the slab is still open and dark.
        g.poly([a[0] + 4, a[1], c[0], c[1], d[0] - 4, d[1], d[0] - 4, d[1] + 44, c[0], c[1] + 44, a[0] + 4, a[1] + 44]).fill(0x4d453b);
        g.poly([a[0], a[1], c[0], c[1], c[0], c[1] + 13, a[0], a[1] + 13]).fill(0x9c9486);
        g.poly([c[0], c[1], d[0], d[1], d[0], d[1] + 13, c[0], c[1] + 13]).fill(0x857d70);
        g.poly(quad(slab, high)).fill(0xb9b2a4).stroke({ width: 1.5, color: 0x9a9284 });
        for (let x = slab[0] + 0.3; x < slab[2]; x += 1.8) for (let y = slab[1] + 0.3; y < slab[3]; y += 1.8) {
          const [sx, sy] = at(x, y, high);
          g.rect(sx - 4, sy - 15, 8, 16).fill(0xa9a294).rect(sx - 4, sy - 15, 3, 16).fill(0xcfc8ba);
          for (const o of [-2.4, 0, 2.4]) g.rect(sx + o - 0.5, sy - 25, 1, 11).fill(0x7a4a32);
        }
      }
    } else {
      this.unveil(h);
    }
    // Scaffold on the two faces toward the viewer.
    if (rise > 0 && rise < 0.96) {
      const top = high + 46;
      for (const [x0, y0, x1, y1] of art.boxes.slice(0, 1)) {
        const faces: Array<[number, number, number, number]> = [[x0, y1 + 0.38, x1, y1 + 0.38], [x1 + 0.38, y1, x1 + 0.38, y0]];
        for (const [ax, ay, bx, by] of faces) {
          const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay)));
          for (let z = 46; z < top; z += 53) {
            const p = at(ax, ay, z), q = at(bx, by, z);
            g.poly([p[0], p[1] - 2, q[0], q[1] - 2, q[0], q[1] + 3, p[0], p[1] + 3]).fill(0xb98a55);
            g.moveTo(p[0], p[1] - 24).lineTo(q[0], q[1] - 24).stroke({ width: 1.3, color: 0xc7a23a });
          }
          for (let i = 0; i <= n; i++) {
            const p = at(ax + (bx - ax) * i / n, ay + (by - ay) * i / n);
            g.moveTo(p[0], p[1]).lineTo(p[0], p[1] - top).stroke({ width: 2, color: 0xc7a23a });
          }
        }
      }
      // In front of the walls being built.
      const strips = art.strips();
      const maxDepth = strips.length ? Math.max(...strips.map((s) => s.depth)) : 0;
      h.site.zIndex = h.piece.tx + h.piece.ty + maxDepth + 0.02;
    }
    return high;
  }

  /** The shape that hides what is not built yet. Without its building it would show as a white box, so it never outlives it. */
  private readonly masks = new Map<number, Graphics>();

  private unveil(h: House): void {
    for (const s of h.piece.strips) s.mask = null;
    this.masks.get(h.b.id)?.destroy();
    this.masks.delete(h.b.id);
  }

  hit(b: BuildingEntity, wx: number, wy: number): boolean {
    const h = this.houses.get(b.id);
    return Boolean(h && b.constructed && h.piece.art.covers(wx - h.x, wy - h.y));
  }

  /** Is this spot out of sight behind a building? */
  hides(tx: number, ty: number): boolean {
    for (const h of this.houses.values()) {
      if (!h.piece.visible) continue;
      const dx = tx - h.piece.tx, dy = ty - h.piece.ty;
      if (dx > 9 || dy > 9 || dx < -22 || dy < -22) continue;
      if (h.piece.art.hides(dx, dy)) return true;
    }
    return false;
  }

  clear(): void {
    for (const p of this.props) p.piece.destroy();
    this.props = [];
    for (const id of [...this.houses.keys()]) this.dropHouse(id);
    this.built = false;
    this.marketGone = false;
  }
}

/** Stands in for plots that are only a group of smaller things, like the market. */
let blank: Art | null = null;
function empty(owner: TownArt): Art {
  if (blank) return blank;
  const name = Object.keys(owner.data!.art)[0], a = owner.get(name)!;
  blank = Object.create(a) as Art;
  Object.defineProperties(blank, {
    left: { value: 0 }, top: { value: -70 }, width: { value: 1 }, height: { value: 1 }, shade: { value: null },
    boxes: { value: [] }, version: { value: 0 }, data: { value: { o: [0, 0] } }, strips: { value: () => [] }, glows: { value: () => null },
    covers: { value: () => false }, hides: { value: () => false },
  });
  return blank;
}
