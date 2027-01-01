// The people of the close-up view: which body, clothes, face and hair somebody has, ready for the graphics card.
import { unpack, texture, type GL } from './gl';
import { B, P, Skeleton, readRest, type Pose, type Rest } from './Skeleton';
import type { V3 } from './math';
import type { Uniform } from './SoldierLook';
import { makeUniform, STRIDE } from './UniformMesh';

export type BodyKind = 'man' | 'woman' | 'child';
/** pattern: 0 plain, 1 knit, 2 denim, 3 stripes, 4 checks, 5 flowers, 6 corduroy, 7 safety vest, 8 patterned knit, 9 dots, 10 team shirt, 11 leather, 12 hoops, 13 quilt, 14 mail, 15 lamellar, 16 metal, 17 camouflage */
export interface Cloth { color: number; pattern?: number; scale?: number; gloss?: number; second?: number; strength?: number; buttons?: boolean }
export interface Look {
  body: BodyKind;
  size: number;
  /** Children's heads are big for their bodies, more so the smaller they are. */
  headScale?: number;
  outfit: string;
  uniform?: Uniform;
  head: string;
  hair?: string;
  wear?: string[];
  skin: number;
  hairColor: number;
  grey?: number;
  eyes: number;
  lips?: number;
  lipstick?: number;
  stubble?: number;
  brows?: number;
  age?: number;
  top: Cloth; top2?: Cloth; bottom: Cloth; shoes: Cloth; extra?: Cloth; scarf?: Cloth; cap?: Cloth; trim?: number;
}

// Match the eyelid and lip placement of each head in scripts/inside/people/heads.h.
// Eye spacing, aperture, lip fullness and age of the sculpt.
const FEATURES: Record<string, [number, number, number, number]> = {
  hm1: [1, 1.1, 1.1, 0.02], hm2: [1.02, 1, 1, 0.1], hm3: [1.03, 0.95, 0.95, 0.35],
  hm4: [0.98, 0.95, 0.8, 0.55], hm5: [1, 0.9, 0.7, 1], hm6: [1.03, 0.92, 0.8, 0.9],
  hm7: [1, 1.15, 1.1, 0],
  hw1: [1, 1.15, 1.12, 0], hw2: [1.01, 1.05, 1.02, 0.22], hw3: [1, 0.95, 0.8, 0.85],
  hw4: [0.98, 1.18, 1.2, 0.02],
  hc1: [1, 1.1, 1, 0], hc2: [1.02, 1.05, 1, 0], hc3: [1, 1.18, 1.1, 0],
};

interface MeshRef { type: BodyKind; vao: WebGLVertexArrayObject; count: number }

export const rgb = (c: number): [number, number, number] => {
  const f = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return [f((c >> 16) & 255), f((c >> 8) & 255), f(c & 255)];
};

export class Wardrobe {
  private gl!: GL;
  private readonly meshes = new Map<string, MeshRef>();
  readonly rest = {} as Record<BodyKind, Rest>;

  skin!: WebGLTexture;
  cloth!: WebGLTexture;

  static async load(gl: GL, url: string): Promise<Wardrobe> {
    const w = new Wardrobe();
    w.gl = gl;
    const [buf, skin, cloth] = await Promise.all([unpack(url),
      texture(gl, './assets/inside/materials/skin.webp'), texture(gl, './assets/inside/materials/cloth.webp')]);
    w.skin = skin; w.cloth = cloth;
    const n = new DataView(buf).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as { rest: Record<BodyKind, number[]>; mesh: Record<string, [BodyKind, number, number, number, number]> };
    for (const k of Object.keys(head.rest) as BodyKind[]) w.rest[k] = readRest(head.rest[k]);
    const base = 4 + n;
    for (const [name, [type, vo, vc, io, ic]] of Object.entries(head.mesh)) {
      w.upload(name, type, new Uint8Array(buf, base + vo, vc * STRIDE), new Uint8Array(buf, base + io, ic * 2));
    }
    return w;
  }

  private upload(name: string, type: BodyKind, vertices: Uint8Array, indices: Uint8Array): MeshRef {
    const gl = this.gl;
    const vao = gl.createVertexArray()!, vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    const at = (i: number, size: number, type: number, normal: boolean, off: number) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, type, normal, STRIDE, off); };
    at(0, 3, gl.SHORT, false, 0); at(1, 2, gl.UNSIGNED_BYTE, false, 6); at(2, 3, gl.BYTE, true, 8); at(3, 2, gl.SHORT, false, 12);
    gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_BYTE, STRIDE, 16); at(5, 4, gl.UNSIGNED_BYTE, true, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const mesh = { type, vao, count: indices.byteLength / 2 };
    this.meshes.set(name, mesh);
    return mesh;
  }

  /** One vertex buffer per cut and level of detail, shared across players and poses. */
  uniform(kit: Uniform, distant: boolean): MeshRef | undefined {
    const key = JSON.stringify(kit) + (distant ? '.1' : '');
    const existing = this.meshes.get(key);
    if (existing) return existing;
    if (!this.gl) return undefined;
    const { vertices, indices } = makeUniform(kit, this.rest.man, distant);
    return this.upload(key, 'man', vertices, new Uint8Array(indices.buffer));
  }

  get(name: string): MeshRef | undefined { return this.meshes.get(name); }
  has(name: string): boolean { return this.meshes.has(name); }
}

/** Somebody who can be drawn. */
export class Body {
  readonly skeleton: Skeleton;
  readonly parts: MeshRef[] = [];
  readonly light: MeshRef[] = [];
  readonly pal = new Float32Array(48);
  readonly pat = new Float32Array(64);
  readonly pal2 = new Float32Array(48);
  readonly probe = new Float32Array(18);
  readonly hair: [number, number, number];
  readonly kind: [number, number, number];
  pos: V3 = [0, 0, 0];
  yaw = 0;
  gaze: [number, number] = [0, 0];
  blink = 0;
  jaw = 0;
  smile = 0;
  tired = 0;
  fade = 1;
  armorFlash = 0;

  constructor(readonly wardrobe: Wardrobe, readonly look: Look) {
    const w = wardrobe;
    const rest = w.rest[look.body];
    this.skeleton = new Skeleton(rest, look.size, look.headScale ?? 1);
    this.kind = [look.body === 'child' ? 1 : 0, look.body === 'woman' ? 1 : 0, 0];
    this.wear(w);
    const skin = rgb(look.skin);
    const set = (i: number, c: Cloth | undefined, fallback: number) => {
      const k = c ?? { color: fallback };
      this.pal.set(rgb(k.color), i * 3);
      this.pal2.set(rgb(k.second ?? 0xe8e4da), i * 3);
      this.pat.set([k.pattern ?? 0, k.scale ?? 1, k.gloss ?? 0.12, (k.buttons ? -1 : 1) * (k.strength ?? 1)], i * 4);
    };
    this.pal.set(skin, 0); this.pal2.set(rgb(look.lips ?? 0xb5534e), 0);
    this.pal.set(rgb(look.eyes), 6);
    set(5, look.top, 0x888888); set(6, look.top2, 0xe8e6e0); set(7, look.bottom, 0x333944); set(8, look.shoes, 0x2b2320);
    set(9, { color: look.shoes.second ?? 0x1c1a18, gloss: 0.15 }, 0); set(10, look.scarf, 0xc9b8a2); set(11, look.cap, 0x55504a); set(12, look.extra, 0x2b2b2e);
    set(13, { color: look.trim ?? 0x2a2622, gloss: 0.7, pattern: look.uniform ? 16 : 0 }, 0); set(14, { color: 0x3a2416, gloss: 0.4, pattern: 11 }, 0);
    // The face and eye material slots use their pattern channels for facial details.
    this.pat.set(FEATURES[look.head] ?? [1, 1, 1, 0], 4);
    this.pat.set([rest.joints[B.THI_L][2], rest.joints[B.SHI_L][2], rest.upper, rest.fore], 8);
    this.pat[4 * 4 + 3] = look.grey ?? 0;
    const hc = rgb(look.hairColor);
    this.hair = [Math.sqrt(hc[0]), Math.sqrt(hc[1]), Math.sqrt(hc[2])];
  }

  /** Hats come off indoors, so what is worn can change. */
  wear(w: Wardrobe, without: string[] = []): void {
    this.parts.length = this.light.length = 0;
    // hair that would stick out through a cap stays under it
    const capped = (this.look.wear ?? []).some((n) => n.startsWith('cap_') && !without.includes(n)), hair = capped && this.look.body === 'man' && w.has('m_bald') ? 'm_bald' : this.look.hair;
    const names = [this.look.outfit, this.look.head, hair, ...(this.look.wear ?? [])].filter((n): n is string => Boolean(n) && !without.includes(n!));
    this.pat[4 * 4] = names.some((name) => name.startsWith('be_')) ? 1 : 0;
    if (this.look.uniform) {
      const hi = w.uniform(this.look.uniform, false), lo = w.uniform(this.look.uniform, true);
      if (hi) this.parts.push(hi);
      if (lo) this.light.push(lo);
    }
    for (const n of names) {
      const m = w.get(n);
      if (!m) continue;
      this.parts.push(m);
      this.light.push(w.get(`${n}.1`) ?? m);
    }
  }

  apply(p: Pose): void {
    this.armorFlash = 0;
    this.skeleton.solve(p, this.pos, this.yaw);
    this.blink = p[P.BLINK]; this.jaw = p[P.JAW]; this.smile = p[P.SMILE]; this.gaze[0] = p[P.GAZE]; this.gaze[1] = p[P.GAZE + 1];
  }
}
