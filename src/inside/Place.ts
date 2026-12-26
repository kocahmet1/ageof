// A place that can be entered: its room with the light worked out beforehand, its seats and its ways, and the loose things in it.
import { unpack, type GL } from './gl';
import { Stage, roomMesh, ROOM_STRIDE, type Mesh } from './Stage';
import { clamp, lerp, type V3 } from './math';

export interface Seat { id: string; p: V3; yaw: number; h: number; style: string; table?: number; edge?: number; chair?: string; out: [number, number] | null }
export interface Stand { id: string; p: V3; yaw: number; role: string; table?: number; edge?: number; thing?: V3; way: [number, number] | null; seat?: number }
export interface Table { p: V3; w: number; d: number; r: number; kind: string; seats: string[]; round: boolean }
export interface Item { prop: string; p: V3; yaw: number; s?: number; when?: string; id?: string }
export interface KeyLight { dir?: V3; pos?: V3; col: V3; reach?: number }
export interface PlaceData {
  name: string; size: [number, number, number]; seats: Seat[]; stands: Stand[]; tables: Table[]; items: Item[];
  door: { in: [number, number]; out: [number, number]; yaw: number };
  tv?: V3; clock?: number[]; pano: string; panoYaw: number; outdoor?: boolean;
  key: { day: KeyLight; night: KeyLight }; mix: { day: [number, number]; night: [number, number] };
  cam: { yaw: number; pitch: number; dist: number; min?: number; max?: number };
  bounds: [V3, V3]; walls: Array<[number, number, number, number]>; layers: string[];
  groups: Array<[number, number, number]>; panes: Array<[number, number, number]>; glass: [number, number]; v: number; i: number;
  probes: { x: [number, number, number]; y: [number, number, number]; z: number[] };
  nav: { o: [number, number]; s: number; w: number; h: number; b: string };
  /** Whatever a place needs beyond this: balls, hoops, goals. */
  extra?: Record<string, unknown>;
}

const TEX = 1024;
async function picture(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' });
}

/** Loose things: chairs, glasses, toys. Loaded once. */
export class Props {
  readonly mesh = new Map<string, Mesh>();
  layers: string[] = [];
  static async load(gl: GL, base: string): Promise<Props> {
    const p = new Props(), buf = await unpack(`${base}/props.bin.gz`), n = new DataView(buf).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as { v: number; i: number; layers: string[]; props: Record<string, [number, number, number, number]> };
    p.layers = h.layers;
    const all = roomMesh(gl, new Uint8Array(buf, 4 + n, h.v * ROOM_STRIDE), new Uint32Array(buf, 4 + n + h.v * ROOM_STRIDE, h.i));
    for (const [name, [first, count, gf, gc]] of Object.entries(h.props)) p.mesh.set(name, { vao: all.vao, first, count, glass: gc ? { first: gf, count: gc } : undefined });
    return p;
  }
}

export class Place {
  mesh!: Mesh;
  private light!: Float32Array;
  readonly free: Uint8Array;
  private made: WebGLTexture[] = [];
  private constructor(readonly d: PlaceData, readonly gl: GL) {
    const { w, h, b } = d.nav, raw = atob(b), f = (this.free = new Uint8Array(w * h));
    for (let i = 0; i < w * h; i++) f[i] = (raw.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1;
  }

  static async load(stage: Stage, base: string, file: string, props: Props, small = false): Promise<Place> {
    const gl = stage.gl, buf = await unpack(`${base}/${file}.bin.gz`), n = new DataView(buf).getUint32(0, true);
    const d = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as PlaceData, p = new Place(d, gl);
    const vo = 4 + n, io = vo + d.v * ROOM_STRIDE, qo = io + d.i * 4;
    const names = [...d.layers, ...props.layers], size = small ? TEX / 2 : TEX;
    const [pics, highs, pano] = await Promise.all([
      Promise.all(names.map((t) => picture(`${base}/tex/${t}.webp`))),
      Promise.all(names.map((t) => picture(`${base}/tex/${t}.h.webp`).catch(() => null))),
      picture(`${base}/pano/${d.pano}.webp`),
    ]);
    p.mesh = roomMesh(gl, new Uint8Array(buf, vo, d.v * ROOM_STRIDE), new Uint32Array(buf, io, d.i), d.glass[0]);
    p.mesh.groups = d.groups; p.mesh.panes = d.panes; p.mesh.walls = d.walls;
    const q = new Uint8Array(buf, qo);
    p.light = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) p.light[i] = (q[i] / 255) ** 2 * 4;
    const array = (px: number, fmt: number, src: Array<ImageBitmap | null>, inner: number, type: number) => {
      const t = gl.createTexture()!, L = Math.floor(Math.log2(px)) + 1;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, L, inner, px, px, src.length);
      const flat = document.createElement('canvas'); flat.width = flat.height = px; const c = flat.getContext('2d', { willReadFrequently: false })!;
      src.forEach((im, i) => {
        let from: TexImageSource | null = im;
        if (!im || im.width !== px) { c.fillStyle = '#808080'; c.fillRect(0, 0, px, px); if (im) c.drawImage(im, 0, 0, px, px); from = flat; }
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, px, px, 1, fmt, type, from!);
        im?.close();
      });
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const an = gl.getExtension('EXT_texture_filter_anisotropic');
      if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      p.made.push(t);
      return t;
    };
    stage.textures = array(size, gl.RGBA, pics, gl.RGBA8, gl.UNSIGNED_BYTE);
    stage.heights = array(size / 2, gl.RED, highs, gl.R8, gl.UNSIGNED_BYTE);
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pano);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    pano.close(); p.made.push(t);
    stage.pano = t; stage.base = d.layers.length; stage.room = p.mesh;
    stage.bounds = { min: d.bounds[0], max: d.bounds[1] };
    stage.planes.fill(0); if (!d.outdoor) { d.walls.slice(0, 4).forEach((w, i) => stage.planes.set(w, i * 4)); stage.planes.set([0, 0, -1, -d.size[2]], 16); }
    const [a, b] = d.bounds, mid: [number, number] = d.outdoor ? [0, 0] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    stage.outside.at = [mid[0], mid[1], d.outdoor ? (d.pano === 'pazar' ? 3.4 : 3.2) : 1.9, d.outdoor ? 0 : 13]; stage.outside.yaw = d.panoYaw;
    return p;
  }

  /** Light that reaches a person at this spot, from six sides. */
  probe(at: V3, day: number, night: number, out: Float32Array): void {
    const { x, y, z } = this.d.probes, L = this.light;
    const fx = clamp((at[0] - x[0]) / (x[1] - x[0])) * (x[2] - 1), fy = clamp((at[1] - y[0]) / (y[1] - y[0])) * (y[2] - 1), h = at[2] + 0.95;
    let k = 0; while (k < z.length - 2 && h > z[k + 1]) k++;
    const fz = k + clamp((h - z[k]) / (z[k + 1] - z[k])), ix = Math.min(x[2] - 2, Math.floor(fx)), iy = Math.min(y[2] - 2, Math.floor(fy)), iz = Math.min(z.length - 2, Math.floor(fz));
    out.fill(0);
    for (let c = 0; c < 8; c++) {
      const cx = c & 1, cy = (c >> 1) & 1, cz = c >> 2, w = (cx ? fx - ix : 1 - fx + ix) * (cy ? fy - iy : 1 - fy + iy) * (cz ? fz - iz : 1 - fz + iz);
      if (w < 1e-4) continue;
      const o = (((iz + cz) * y[2] + iy + cy) * x[2] + ix + cx) * 36;
      for (let a = 0; a < 6; a++) for (let q = 0; q < 3; q++) out[a * 3 + q] += w * (L[o + a * 6 + q] * day + L[o + a * 6 + 3 + q] * night);
    }
  }

  dispose(): void { for (const t of this.made) this.gl.deleteTexture(t); this.gl.deleteVertexArray(this.mesh.vao); this.made = []; }

  // ------------------------------------------------------------ ways on foot
  cell(x: number, y: number): number {
    const n = this.d.nav, i = Math.floor((x - n.o[0]) / n.s), j = Math.floor((y - n.o[1]) / n.s);
    return i < 0 || j < 0 || i >= n.w || j >= n.h ? -1 : j * n.w + i;
  }
  /** Nearest spot where one can stand. */
  near(x: number, y: number): [number, number] {
    const n = this.d.nav, c = this.cell(x, y);
    if (c >= 0 && this.free[c]) return [x, y];
    let best = Infinity, r: [number, number] = [...this.d.door.in];
    for (let j = 0; j < n.h; j++) for (let i = 0; i < n.w; i++) if (this.free[j * n.w + i]) {
      const a = n.o[0] + (i + 0.5) * n.s, b = n.o[1] + (j + 0.5) * n.s, d = (a - x) ** 2 + (b - y) ** 2;
      if (d < best) { best = d; r = [a, b]; }
    }
    return r;
  }
  private sees(a: [number, number], b: [number, number]): boolean {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / 0.05);
    for (let i = 0; i <= n; i++) { const c = this.cell(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)); if (c < 0 || !this.free[c]) return false; }
    return true;
  }
  /** Way from a to b, corners only. */
  path(a0: [number, number], b0: [number, number]): Array<[number, number]> {
    const a = this.near(...a0), b = this.near(...b0), n = this.d.nav, S = this.cell(...a), E = this.cell(...b);
    if (this.sees(a, b)) return [b];
    const g = new Float32Array(n.w * n.h).fill(1e9), from = new Int32Array(n.w * n.h).fill(-1), open: Array<[number, number]> = [[0, S]];
    g[S] = 0;
    const h = (c: number) => Math.hypot((c % n.w) - (E % n.w), Math.floor(c / n.w) - Math.floor(E / n.w));
    while (open.length) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [, c] = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (c === E) break;
      const cx = c % n.w, cy = Math.floor(c / n.w);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, y = cy + dy; if ((!dx && !dy) || x < 0 || y < 0 || x >= n.w || y >= n.h) continue;
        const e = y * n.w + x; if (!this.free[e] || (dx && dy && (!this.free[cy * n.w + x] || !this.free[y * n.w + cx]))) continue;
        const q = g[c] + (dx && dy ? 1.414 : 1);
        if (q < g[e] - 1e-4) { g[e] = q; from[e] = c; open.push([q + h(e), e]); }
      }
    }
    if (from[E] < 0) return [b];
    const all: Array<[number, number]> = [b];
    for (let c = from[E]; c >= 0 && c !== S; c = from[c]) all.push([n.o[0] + ((c % n.w) + 0.5) * n.s, n.o[1] + (Math.floor(c / n.w) + 0.5) * n.s]);
    all.push(a); all.reverse();
    const out: Array<[number, number]> = []; let i = 0;
    while (i < all.length - 1) { let j = all.length - 1; while (j > i + 1 && !this.sees(all[i], all[j])) j--; out.push(all[j]); i = j; }
    return out;
  }
}
