// The town's pictures: buildings, trees, cars and street furniture, all rendered
// from one set of 3D models at one scale. Long buildings are cut into upright
// strips so that people walking past any side of them sort correctly.
import { Assets, Rectangle, Texture, type TextureSource } from 'pixi.js';
import type { WorldRect } from './TerrainRenderer';

const ROOT = 'assets/town/';
/** Tiles, around the point the model stands on. */
export type Box = readonly [number, number, number, number];
type Region = [page: number, x: number, y: number, w: number, h: number, scale: number];

interface ArtData {
  /** Where the picture starts, seen from the model's anchor, in world pixels. */
  o: [number, number];
  /** Near picture in a shared sheet, or a file of its own. */
  near?: Region;
  file?: [string, number, number, number];
  far?: Region;
  shade?: [...Region, number, number];
  glow?: Region;
  /** Ground the model stands on. */
  r?: Box[];
}

export interface TownData {
  pages: string[];
  far: string[];
  shades: string[];
  glows: string[];
  art: Record<string, ArtData>;
  inst: Array<[string, number, number, number, { of?: string; front?: number }?]>;
  own: Array<[string, number, number, number, number, number]>;
  parts: Record<string, Array<[string, number, number, number]>>;
  stream: Array<[number, number]>;
}

/** One upright cut of a model. Columns are measured in tiles across the screen. */
export interface Strip { from: number; to: number; depth: number; texture: Texture; x: number }

/**
 * Splits a footprint into as few upright cuts as needed for each to have one
 * honest depth: nearer than everything behind it, farther than all in front.
 */
export function cutStrips(boxes: readonly Box[], left: number, right: number, slack: number): Array<{ from: number; to: number; depth: number }> {
  const span = (u: number): [number, number] => {
    let back = Infinity, front = -Infinity, near = Infinity, spot = 0;
    for (const [x0, y0, x1, y1] of boxes) {
      const lo = x0 - y1, hi = x1 - y0;
      if (u >= lo && u <= hi) {
        back = Math.min(back, 2 * Math.max(x0, y0 + u) - u);
        front = Math.max(front, 2 * Math.min(x1, y1 + u) - u);
      } else {
        const away = u < lo ? lo - u : u - hi;
        if (away < near) { near = away; spot = u < lo ? x0 + y1 : x1 + y0; }
      }
    }
    return back === Infinity ? [spot, spot] : [back, front];
  };
  const step = 0.125, out: Array<{ from: number; to: number; depth: number }> = [];
  let from = left, back = -Infinity, front = Infinity;
  for (let u = left; u < right; u += step) {
    const [b, f] = span(Math.min(right, u + step * 0.5));
    const nb = Math.max(back, b), nf = Math.min(front, f);
    if (nb > nf + slack && u > from) {
      out.push({ from, to: u, depth: (back + front) / 2 });
      from = u; back = b; front = f;
    } else { back = nb; front = nf; }
  }
  out.push({ from, to: right, depth: (back + front) / 2 });
  return out;
}

export class Art {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly hideTall: number;
  readonly shade: { texture: Texture; x: number; y: number; scale: number } | null = null;
  readonly boxes: readonly Box[];
  private source: TextureSource | null = null;
  private region: Region;
  private cuts: Strip[] | null = null;
  private glowCuts: Texture[] | null = null;
  private whole: Texture | null = null;
  /** Counts up whenever sharper or softer pictures were swapped in. */
  version = 0;
  loading = false;
  lastSeen = 0;

  constructor(readonly name: string, readonly data: ArtData, private readonly owner: TownArt) {
    const base = data.near ?? data.far!;
    this.region = base;
    this.source = data.near ? owner.near[base[0]] : owner.far[base[0]];
    this.left = data.o[0];
    this.top = data.o[1];
    this.width = base[3] / base[5];
    this.height = base[4] / base[5];
    this.boxes = data.r ?? [[-0.2, -0.2, 0.2, 0.2]];
    let roof = Infinity;
    for (const b of this.boxes) roof = Math.min(roof, b[0] + b[1]);
    this.hideTall = (roof * 24 - this.top) * 0.9;
    if (data.shade) {
      const [page, x, y, w, h, scale, l, t] = data.shade;
      this.shade = { texture: new Texture({ source: owner.shades[page], frame: new Rectangle(x, y, w, h) }), x: l, y: t, scale: 1 / scale };
    }
  }

  usesSource(src: TextureSource): boolean {
    return this.source === src;
  }

  get scale(): number { return 1 / this.region[5]; }

  strips(): Strip[] {
    if (this.cuts) return this.cuts;
    const [, x, y, w, h, s] = this.region, source = this.source!;
    const thin = this.boxes.some((b) => b[2] - b[0] < 0.5 || b[3] - b[1] < 0.5);
    const cuts = this.data.r ? cutStrips(this.boxes, this.left / 48, (this.left + this.width) / 48, thin ? 0.55 : 0.3)
      : [{ from: this.left / 48, to: (this.left + this.width) / 48, depth: 0 }];
    return (this.cuts = cuts.map((c, i) => {
      const a = Math.round((c.from * 48 - this.left) * s), b = i === cuts.length - 1 ? w : Math.round((c.to * 48 - this.left) * s);
      return { ...c, x: this.left + a / s, texture: new Texture({ source, frame: new Rectangle(x + a, y, Math.max(1, b - a), h) }) };
    }));
  }

  /** Lit windows, cut the same way as the walls. */
  glows(): Texture[] | null {
    const g = this.data.glow;
    if (!g) return null;
    if (this.glowCuts) return this.glowCuts;
    const [page, x, y, w, h, s] = g, source = this.owner.glows[page], cuts = this.strips();
    return (this.glowCuts = cuts.map((c) => {
      const a = Math.min(w - 1, (c.x - this.left) * s), b = Math.min(w, a + (c.texture.frame.width / this.region[5]) * s);
      return new Texture({ source, frame: new Rectangle(x + a, y, Math.max(1, b - a), h) });
    }));
  }

  picture(): Texture {
    const [, x, y, w, h] = this.region;
    return (this.whole ??= new Texture({ source: this.source!, frame: new Rectangle(x, y, w, h) }));
  }

  /** Swap the picture. Every holder rebuilds its sprites when `version` changes. */
  use(source: TextureSource, region: Region): void {
    if (source.destroyed) return;
    const old: Texture[] = [];
    if (this.cuts) for (const c of this.cuts) old.push(c.texture);
    if (this.glowCuts) for (const g of this.glowCuts) old.push(g);
    if (this.whole) old.push(this.whole);
    if (old.length) this.retired.push({ textures: old, wait: 2 });
    this.source = source;
    this.region = region;
    this.cuts = this.glowCuts = this.whole = null;
    this.version++;
  }
  private readonly retired: Array<{ textures: Texture[]; wait: number }> = [];
  sweep(): void {
    if (this.retired.length === 0) return;
    let write = 0;
    for (let i = 0; i < this.retired.length; i++) {
      const batch = this.retired[i];
      if (--batch.wait > 0) {
        this.retired[write++] = batch;
      } else {
        for (const t of batch.textures) if (!t.destroyed) t.destroy(false);
      }
    }
    this.retired.length = write;
  }

  /** Does a click at this offset from the anchor land on the body? */
  covers(x: number, y: number): boolean {
    const u = x / 48;
    let hit = false, roof = Infinity;
    for (const b of this.boxes) roof = Math.min(roof, b[0] + b[1]);
    const tall = Math.max(0, roof * 24 - this.top) * 0.93;
    for (const [x0, y0, x1, y1] of this.boxes) {
      if (u < x0 - y1 || u > x1 - y0) continue;
      const back = 2 * Math.max(x0, y0 + u) - u, front = 2 * Math.min(x1, y1 + u) - u;
      if (y > back * 24 - tall && y < front * 24) hit = true;
    }
    return hit;
  }

  /** Is someone standing at (dx, dy) tiles from the anchor out of sight behind it? */
  hides(dx: number, dy: number): boolean {
    const tall = this.hideTall;
    if (tall < 40) return false;
    for (const [x0, y0, x1, y1] of this.boxes) {
      // Walk toward the camera until the wall is met.
      const enter = Math.max(x0 - dx, y0 - dy), leave = Math.min(x1 - dx, y1 - dy);
      if (enter >= 0 && leave > enter && enter * 48 < tall - 20) return true;
    }
    return false;
  }
}

/** Sharp pictures of big buildings are fetched as the camera comes near and dropped again after. */
const SHARP_BUDGET = 120e6;

export class TownArt {
  ready = false;
  data: TownData | null = null;
  near: TextureSource[] = [];
  far: TextureSource[] = [];
  shades: TextureSource[] = [];
  glows: TextureSource[] = [];
  private readonly arts = new Map<string, Art>();
  private readonly sharp = new Map<Art, { source: TextureSource; url: string; bytes: number }>();
  private readonly pendingUnloads = new Map<string, ReturnType<typeof setTimeout>>();
  private queue: Art[] = [];
  private busy = 0;
  private clock = 0;

  private loading: Promise<void> | null = null;
  load(): Promise<void> {
    return (this.loading ??= this.fetch());
  }

  private async fetch(): Promise<void> {
    const data = (await (await fetch(ROOT + 'town.json')).json()) as TownData;
    const sheets = async (names: string[]) => Promise.all(names.map(async (n) => {
      const t = await Assets.load<Texture>({ src: ROOT + n, data: { autoGenerateMipmaps: true, scaleMode: 'linear' } });
      t.source.autoGenerateMipmaps = true;
      return t.source;
    }));
    [this.near, this.far, this.shades, this.glows] = await Promise.all([sheets(data.pages), sheets(data.far), sheets(data.shades), sheets(data.glows)]);
    this.data = data;
    this.ready = true;
  }

  has(name: string | undefined): name is string { return Boolean(name && this.data?.art[name]); }

  get(name: string): Art | null {
    let a = this.arts.get(name);
    if (!a) {
      const d = this.data?.art[name];
      if (!d) return null;
      a = new Art(name, d, this);
      this.arts.set(name, a);
    }
    return a;
  }

  /** Called for each building in view: asks for its sharp picture once it is drawn larger than the soft one. */
  want(art: Art, zoom: number): void {
    art.lastSeen = this.clock;
    const file = art.data.file;
    if (!file || art.loading || this.sharp.has(art) || zoom < 0.72) return;
    // Cancel any queued unload for this URL so a stale timer never destroys a live texture source!
    const url = ROOT + file[0];
    const pending = this.pendingUnloads.get(url);
    if (pending !== undefined) {
      clearTimeout(pending);
      this.pendingUnloads.delete(url);
    }
    art.loading = true;
    this.queue.push(art);
  }

  update(): void {
    this.clock++;
    for (const a of this.arts.values()) a.sweep();
    while (this.busy < 1 && this.queue.length) {
      const art = this.queue.pop()!;
      if (this.clock - art.lastSeen > 60) { art.loading = false; continue; }
      this.busy++;
      const [file, w, h, scale] = art.data.file!, url = ROOT + file;
      const pending = this.pendingUnloads.get(url);
      if (pending !== undefined) {
        clearTimeout(pending);
        this.pendingUnloads.delete(url);
      }
      // Sharp textures are only shown when zoomed in (>= 0.72), so skip expensive NPOT mipmap generation
      void Assets.load<Texture>({ src: url, data: { autoGenerateMipmaps: false, scaleMode: 'linear' } }).then((t) => {
        this.busy--;
        art.loading = false;
        if (!t?.source || t.source.destroyed) return;
        this.sharp.set(art, { source: t.source, url, bytes: w * h * 4 });
        art.use(t.source, [0, 0, 0, w, h, scale]);
        this.trim();
      }, () => { this.busy--; art.loading = false; });
    }
  }

  private trim(): void {
    let total = 0;
    for (const s of this.sharp.values()) total += s.bytes;
    if (total < SHARP_BUDGET) return;
    const hardLimit = SHARP_BUDGET * 1.35;
    for (const [art, s] of [...this.sharp].sort((a, b) => a[0].lastSeen - b[0].lastSeen)) {
      if (total < SHARP_BUDGET) break;
      if (total < hardLimit && this.clock - art.lastSeen < 120) break;
      if (!art.data.far) continue;
      total -= s.bytes;
      this.sharp.delete(art);
      art.use(this.far[art.data.far[0]], art.data.far);
      const prevTimer = this.pendingUnloads.get(s.url);
      if (prevTimer !== undefined) clearTimeout(prevTimer);
      const evictedSource = s.source;
      const timer = setTimeout(() => {
        this.pendingUnloads.delete(s.url);
        // Never unload if the asset was re-acquired or is still referenced by any Art!
        if (this.sharp.has(art) || art.usesSource(evictedSource)) return;
        void Assets.unload(s.url);
      }, 1000);
      this.pendingUnloads.set(s.url, timer);
    }
  }
}

export const overlaps = (r: WorldRect, x0: number, y0: number, x1: number, y1: number): boolean =>
  x1 >= r.minX && x0 <= r.maxX && y1 >= r.minY && y0 <= r.maxY;
