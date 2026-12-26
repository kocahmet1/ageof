// High-Craft Orthographic 3D PBR Model Baker for AoE IV-grade characters.
// Coordinates are forward (+x), right (+y), up (+z).
// Rasterizes on cache misses only with deferred G-buffer per-pixel Phong shading,
// procedural surface shaders (fluted steel, gilded gold, chainmail, lamellar,
// quilted cloth, leather, wood, skin, feathers, fur), UV-mapped heraldry,
// SSAO, self-shadowing, dirty-rect clipping, and optional 2x2 SSAA.

export type V = [number, number, number];
export type SurfaceSampler = (u: number, v: number) => number;

export interface PixelBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  empty: boolean;
}

export const plus = (a: V, x: number, y: number, z: number): V => [a[0] + x, a[1] + y, a[2] + z];
export const lerp = (a: V, b: V, k: number): V => [
  a[0] + k * (b[0] - a[0]),
  a[1] + k * (b[1] - a[1]),
  a[2] + k * (b[2] - a[2]),
];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scaleV = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const addV = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const delta = (a: V, b: V): V => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
export const unit = (a: V): V => {
  const d = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1;
  const inv = 1 / d;
  return [a[0] * inv, a[1] * inv, a[2] * inv];
};

const SLOPE = Math.sqrt(0.75);
const Z_CLEAR = -1000;
const circles = new Map<number, V[]>();
function circle(n: number): V[] {
  let ring = circles.get(n);
  if (!ring) {
    ring = Array.from({ length: n }, (_, i): V => [
      Math.cos((i * 2 * Math.PI) / n),
      Math.sin((i * 2 * Math.PI) / n),
      0,
    ]);
    circles.set(n, ring);
  }
  return ring;
}

// High-byte material codes packed into 32-bit ink values (bits 24..27).
export const MAT_CLOTH = 0;
export const MAT_LINEN = 1;
export const MAT_STEEL = 2; // Keeps legacy 0x2xxxxxx steel literals compatible!
export const MAT_GOLD = 3;
export const MAT_IRON = 4;
export const MAT_MAIL = 5;
export const MAT_LAMELLAR = 6;
export const MAT_QUILTED = 7;
export const MAT_LEATHER = 8;
export const MAT_WOOD = 9;
export const MAT_SKIN = 10;
export const MAT_FEATHER = 11;
export const MAT_FUR = 12;
export const MAT_EMISSIVE = 13;

export function mat(rgb: number, material: number): number {
  return (rgb & 0xffffff) + material * 0x1000000;
}

// Preserved legacy color exports + rich AoE IV medieval material palette
export const steel = mat(0xb8c6d2, MAT_STEEL);
export const polishedSteel = mat(0xd4e0ea, MAT_STEEL);
export const darkSteel = mat(0x7c8896, MAT_STEEL);
export const damascus = mat(0xcfdce6, MAT_STEEL);
export const bronze = mat(0xcf9a46, MAT_GOLD);
export const brass = mat(0xdcb054, MAT_GOLD);
export const gold = mat(0xebc052, MAT_GOLD);
export const paleGold = mat(0xf4d87a, MAT_GOLD);
export const iron = mat(0x525b68, MAT_IRON);
export const darkIron = mat(0x363d47, MAT_IRON);
export const chainmail = mat(0x9aa6b2, MAT_MAIL);
export const darkMail = mat(0x6d7784, MAT_MAIL);
export const lamellarSteel = mat(0x8e9ba8, MAT_LAMELLAR);
export const lamellarGold = mat(0xd7aa4a, MAT_LAMELLAR);
export const leather = mat(0x613825, MAT_LEATHER);
export const darkLeather = mat(0x3f2418, MAT_LEATHER);
export const tanLeather = mat(0x98643c, MAT_LEATHER);
export const walnut = mat(0x7c4b2b, MAT_WOOD);
export const oak = mat(0xb07840, MAT_WOOD);
export const ashWood = mat(0xc49258, MAT_WOOD);
export const darkWood = mat(0x4b2c1a, MAT_WOOD);
export const black = mat(0x221b19, MAT_LEATHER);
export const ebony = mat(0x1b1617, MAT_CLOTH);
export const flax = mat(0xe3cda0, MAT_CLOTH);
export const ivory = mat(0xf1e5c8, MAT_CLOTH);
export const parchment = mat(0xd8c398, MAT_CLOTH);
export const linen = mat(0xc9b58e, MAT_CLOTH);
export const wool = mat(0x8f6646, MAT_CLOTH);
export const crimson = mat(0x8c2128, MAT_CLOTH);
export const maroon = mat(0x5e1b24, MAT_CLOTH);
export const furBrown = mat(0x5a3a26, MAT_FUR);
export const furDark = mat(0x332219, MAT_FUR);
export const furGrey = mat(0x746d66, MAT_FUR);
export const skinLight = mat(0xe6ad82, MAT_SKIN);
export const skinWarm = mat(0xd49468, MAT_SKIN);
export const skinDeep = mat(0xa86b46, MAT_SKIN);

export function tint(color: number, k: number): number {
  const high = color >>> 24;
  const m = (c: number) => Math.max(0, Math.min(255, Math.round(k * (c & 255))));
  const rgb = (m(color >> 16) << 16) | (m(color >> 8) << 8) | m(color);
  return high > 0 ? mat(rgb, high) : rgb;
}

export function mixColor(c1: number, c2: number, t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const high = c1 >>> 24;
  const r = Math.round(((c1 >> 16) & 255) * (1 - k) + ((c2 >> 16) & 255) * k);
  const g = Math.round(((c1 >> 8) & 255) * (1 - k) + ((c2 >> 8) & 255) * k);
  const b = Math.round((c1 & 255) * (1 - k) + (c2 & 255) * k);
  const rgb = (r << 16) | (g << 8) | b;
  return high > 0 ? mat(rgb, high) : rgb;
}

// Vertex layout:
// 0: sx, 1: sy, 2: sz (depth),
// 3: vnx, 4: vny, 5: vnz (camera-rotated normal),
// 6: mx, 7: my, 8: mz (model-space coords for procedural materials),
// 9: u, 10: v (optional texture UV)
type Vertex = [
  number, number, number,
  number, number, number,
  number, number, number,
  number, number
];

// Sun & view light directions in camera-aligned space
// Camera looks down from +y (0.866) and +z (0.5) toward origin.
const SUN_X = -0.58;
const SUN_Y = 0.24;
const SUN_Z = 0.778;
// Halfway vector between Sun and View (0, 0.866, 0.5)
const HALF_LEN = Math.hypot(SUN_X, SUN_Y + SLOPE, SUN_Z + 0.5);
const HALF_X = SUN_X / HALF_LEN;
const HALF_Y = (SUN_Y + SLOPE) / HALF_LEN;
const HALF_Z = (SUN_Z + 0.5) / HALF_LEN;

// Secondary cool-warm rim light from upper right-back
const RIM_X = 0.74;
const RIM_Y = -0.32;
const RIM_Z = 0.59;

// Reusable scratch Model instances to avoid multi-megabyte typed-array allocations per pose
let ssaaScratch: Model | null = null;
let directScratch: Model | null = null;

export class Model {
  width: number;
  height: number;
  ground: number;
  scale: number;
  // The game looks down 30 degrees. A portrait can lower the camera to eye level.
  private viewCos = SLOPE;
  private viewSin = 0.5;
  private halfX = HALF_X;
  private halfY = HALF_Y;
  private halfZ = HALF_Z;

  setElevation(radians: number): void {
    this.viewCos = Math.cos(radians);
    this.viewSin = Math.sin(radians);
    const length = Math.hypot(SUN_X, SUN_Y + this.viewCos, SUN_Z + this.viewSin);
    this.halfX = SUN_X / length;
    this.halfY = (SUN_Y + this.viewCos) / length;
    this.halfZ = (SUN_Z + this.viewSin) / length;
  }

  private c: number;
  private s: number;
  private detailScale: number;
  private capacity: number;
  private z: Float32Array;
  private gInk: Uint32Array;
  private gNx: Float32Array;
  private gNy: Float32Array;
  private gNz: Float32Array;
  private gMx: Float32Array;
  private gMy: Float32Array;
  private gMz: Float32Array;
  pixels: Uint8ClampedArray;

  // Dirty pixel bounding box (tracked during rasterization for O(filled) finish/clear/crop)
  private minX: number;
  private maxX: number;
  private minY: number;
  private maxY: number;
  // Last finished bounds including 1px silhouette outline (for fast partial clear on reset)
  private clearMinX = 0;
  private clearMaxX = -1;
  private clearMinY = 0;
  private clearMaxY = -1;
  private prevStride = 0;

  constructor(
    width: number,
    height: number,
    ground: number,
    scale: number,
    facing: number,
    pixels?: Uint8ClampedArray,
    detailScale = 1
  ) {
    this.width = width;
    this.height = height;
    this.ground = ground;
    this.scale = scale;
    this.detailScale = detailScale;
    this.c = Math.cos(facing + Math.PI * 0.25);
    this.s = Math.sin(facing + Math.PI * 0.25);
    const total = width * height;
    this.capacity = total;
    this.z = new Float32Array(total);
    this.z.fill(Z_CLEAR);
    this.gInk = new Uint32Array(total);
    this.gNx = new Float32Array(total);
    this.gNy = new Float32Array(total);
    this.gNz = new Float32Array(total);
    this.gMx = new Float32Array(total);
    this.gMy = new Float32Array(total);
    this.gMz = new Float32Array(total);
    this.pixels = pixels ?? new Uint8ClampedArray(total * 4);
    this.minX = width;
    this.maxX = -1;
    this.minY = height;
    this.maxY = -1;
    this.prevStride = width;
  }

  /**
   * Re-initialize an existing Model buffer for another pose, clearing ONLY the previous
   * dirty bounding box (~5-15% of pixels) instead of reallocating megabytes of typed arrays.
   */
  reset(
    width: number,
    height: number,
    ground: number,
    scale: number,
    facing: number,
    detailScale = 1
  ): void {
    this.viewCos = SLOPE;
    this.viewSin = 0.5;
    this.halfX = HALF_X;
    this.halfY = HALF_Y;
    this.halfZ = HALF_Z;
    const needed = width * height;
    if (needed > this.capacity) {
      this.capacity = needed;
      this.z = new Float32Array(needed);
      this.z.fill(Z_CLEAR);
      this.gInk = new Uint32Array(needed);
      this.gNx = new Float32Array(needed);
      this.gNy = new Float32Array(needed);
      this.gNz = new Float32Array(needed);
      this.gMx = new Float32Array(needed);
      this.gMy = new Float32Array(needed);
      this.gMz = new Float32Array(needed);
      this.pixels = new Uint8ClampedArray(needed * 4);
    } else if (this.clearMaxX >= this.clearMinX && this.clearMaxY >= this.clearMinY) {
      const oldW = this.prevStride;
      const z = this.z;
      const px = this.pixels;
      const x0 = Math.max(0, this.clearMinX);
      const x1 = Math.min(oldW - 1, this.clearMaxX);
      const y0 = Math.max(0, this.clearMinY);
      const y1 = Math.min(Math.floor(this.capacity / Math.max(1, oldW)) - 1, this.clearMaxY);
      for (let y = y0; y <= y1; y++) {
        const rowStart = y * oldW + x0;
        const rowEnd = y * oldW + x1 + 1;
        z.fill(Z_CLEAR, rowStart, rowEnd);
        px.fill(0, rowStart << 2, rowEnd << 2);
      }
    }
    this.width = width;
    this.height = height;
    this.ground = ground;
    this.scale = scale;
    this.detailScale = detailScale;
    this.c = Math.cos(facing + Math.PI * 0.25);
    this.s = Math.sin(facing + Math.PI * 0.25);
    this.minX = width;
    this.maxX = -1;
    this.minY = height;
    this.maxY = -1;
    this.clearMinX = 0;
    this.clearMaxX = -1;
    this.clearMinY = 0;
    this.clearMaxY = -1;
    this.prevStride = width;
  }

  /** Returns the tight rendered pixel bounding box (including 1px silhouette outline). */
  getBounds(): PixelBounds {
    if (this.clearMaxX < this.clearMinX || this.clearMaxY < this.clearMinY) {
      if (this.maxX < this.minX || this.maxY < this.minY) {
        return { minX: 0, minY: 0, maxX: -1, maxY: -1, empty: true };
      }
      return {
        minX: Math.max(0, this.minX - 1),
        minY: Math.max(0, this.minY - 1),
        maxX: Math.min(this.width - 1, this.maxX + 1),
        maxY: Math.min(this.height - 1, this.maxY + 1),
        empty: false,
      };
    }
    return {
      minX: this.clearMinX,
      minY: this.clearMinY,
      maxX: this.clearMaxX,
      maxY: this.clearMaxY,
      empty: false,
    };
  }

  /**
   * High-speed direct battlefield baker using reusable scratch buffers (no 4x SSAA overhead)
   * and returning the shared pixel buffer + tight non-empty bounding box for atlas packing.
   */
  static renderDirect(
    width: number,
    height: number,
    ground: number,
    scale: number,
    facing: number,
    draw: (m: Model) => void,
    detailScale = 0.72
  ): { pixels: Uint8ClampedArray; width: number; height: number; bounds: PixelBounds } {
    if (!directScratch) {
      directScratch = new Model(width, height, ground, scale, facing, undefined, detailScale);
    } else {
      directScratch.reset(width, height, ground, scale, facing, detailScale);
    }
    draw(directScratch);
    directScratch.finish();
    return {
      pixels: directScratch.pixels,
      width,
      height,
      bounds: directScratch.getBounds(),
    };
  }

  /**
   * Render at 2x supersampled resolution and downsample cleanly into `out` (w x h)
   * using a 2x2 alpha-weighted area filter for ultra-crisp anti-aliased edges and gleams.
   */
  static renderSSAA(
    width: number,
    height: number,
    ground: number,
    scale: number,
    facing: number,
    draw: (m: Model) => void,
    out?: Uint8ClampedArray
  ): Uint8ClampedArray {
    const sw = width * 2;
    const sh = height * 2;
    if (!ssaaScratch) {
      ssaaScratch = new Model(sw, sh, ground * 2, scale * 2, facing, undefined, 1);
    } else {
      ssaaScratch.reset(sw, sh, ground * 2, scale * 2, facing, 1);
    }
    draw(ssaaScratch);
    ssaaScratch.finish();
    const src = ssaaScratch.pixels;
    const dst = out ?? new Uint8ClampedArray(width * height * 4);
    const b = ssaaScratch.getBounds();
    if (b.empty) {
      if (out) dst.fill(0);
      return dst;
    }
    const yStart = Math.max(0, b.minY >> 1);
    const yEnd = Math.min(height - 1, b.maxY >> 1);
    const xStart = Math.max(0, b.minX >> 1);
    const xEnd = Math.min(width - 1, b.maxX >> 1);

    for (let y = yStart; y <= yEnd; y++) {
      const sy0 = (y << 1) * sw;
      const sy1 = ((y << 1) + 1) * sw;
      const dy = y * width;
      for (let x = xStart; x <= xEnd; x++) {
        const sx = x << 1;
        const i00 = (sy0 + sx) << 2;
        const i10 = i00 + 4;
        const i01 = (sy1 + sx) << 2;
        const i11 = i01 + 4;
        const a00 = src[i00 + 3];
        const a10 = src[i10 + 3];
        const a01 = src[i01 + 3];
        const a11 = src[i11 + 3];
        const aSum = a00 + a10 + a01 + a11;
        const o = (dy + x) << 2;
        if (aSum === 0) {
          dst[o] = dst[o + 1] = dst[o + 2] = dst[o + 3] = 0;
          continue;
        }
        const inv = 1 / aSum;
        dst[o] = (src[i00] * a00 + src[i10] * a10 + src[i01] * a01 + src[i11] * a11) * inv + 0.5;
        dst[o + 1] =
          (src[i00 + 1] * a00 + src[i10 + 1] * a10 + src[i01 + 1] * a01 + src[i11 + 1] * a11) *
            inv +
          0.5;
        dst[o + 2] =
          (src[i00 + 2] * a00 + src[i10 + 2] * a10 + src[i01 + 2] * a01 + src[i11 + 2] * a11) *
            inv +
          0.5;
        dst[o + 3] = (aSum + 2) >> 2;
      }
    }
    return dst;
  }

  private segs(n: number): number {
    if (this.detailScale >= 0.99 || n <= 5) return n;
    return Math.max(5, Math.round(n * this.detailScale));
  }

  private vertex(p: V, n: V, u = 0, v = 0): Vertex {
    const px = p[0];
    const py = p[1];
    const pz = p[2];
    const horizontal = px * this.s + py * this.c;
    const nx = n[0] * this.c - n[1] * this.s;
    const ny = n[0] * this.s + n[1] * this.c;
    return [
      this.width * 0.5 + this.scale * (px * this.c - py * this.s),
      this.ground + this.scale * (horizontal * this.viewSin - pz * this.viewCos),
      horizontal * this.viewCos + pz * this.viewSin,
      nx,
      ny,
      n[2],
      px,
      py,
      pz,
      u,
      v,
    ];
  }

  private shadePixel(
    img: Uint8ClampedArray,
    idx4: number,
    ink: number,
    nx: number,
    ny: number,
    nz: number,
    mx: number,
    my: number,
    mz: number,
    aoShade: number
  ): void {
    const invN = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    let x = nx * invN;
    let y = ny * invN;
    let z = nz * invN;

    const matId = ink >>> 24;
    const r = (ink >> 16) & 255;
    const g = (ink >> 8) & 255;
    const b = ink & 255;

    if (matId === MAT_EMISSIVE) {
      const nv = y * this.viewCos + z * this.viewSin;
      const glow = 0.85 + 0.25 * (nv > 0 ? nv : 0);
      let er = r * glow + 24;
      let eg = g * glow + 16;
      let eb = b * glow + 6;
      if (er > 255) er = 255;
      if (eg > 255) eg = 255;
      if (eb > 255) eb = 255;
      if (aoShade < 0.995) {
        er *= aoShade;
        eg *= aoShade * 0.995;
        eb = Math.min(255, eb * (aoShade + 0.045 * (1 - aoShade)));
      }
      img[idx4] = er;
      img[idx4 + 1] = eg;
      img[idx4 + 2] = eb;
      img[idx4 + 3] = 255;
      return;
    }

    // Procedural model-space micro-relief & albedo variation (anchored to 3D geometry!)
    let microShade = 1.0;
    let specBoost = 1.0;

    if (matId === MAT_MAIL) {
      // Interlocking riveted chainmail rings
      const gx = (mx + my) * 2.45;
      const gz = mz * 2.85;
      const row = Math.floor(gz);
      const gxOff = gx + (row & 1) * 0.5;
      const cx = gxOff - Math.floor(gxOff) - 0.5;
      const cz = gz - row - 0.5;
      const ringD = Math.sqrt(cx * cx + cz * cz);
      const ring = Math.cos((ringD - 0.34) * 14.0);
      microShade = 0.72 + 0.34 * ring;
      specBoost = ring > 0.2 ? 1.55 : 0.4;
      x += cx * 0.35;
      z += cz * 0.35;
      const il = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      x *= il;
      y *= il;
      z *= il;
    } else if (matId === MAT_LAMELLAR) {
      // Overlapping horizontal armor plates/scales with bevel highlight & dark seam
      const gz = mz * 0.58;
      const gzF = Math.floor(gz);
      const lz = gz - gzF;
      const gx = (mx + my) * 0.52 + (gzF & 1) * 0.5;
      const lx = gx - Math.floor(gx);
      const seamZ = lz < 0.14 ? 0.56 : lz > 0.84 ? 1.16 : 0.96 + 0.14 * lz;
      const seamX = lx < 0.09 ? 0.74 : 1.0;
      microShade = seamZ * seamX;
      z += (lz - 0.5) * 0.26;
      specBoost = lz > 0.76 ? 1.45 : 0.95;
      const il = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      x *= il;
      y *= il;
      z *= il;
    } else if (matId === MAT_QUILTED) {
      // Diamond-stitched medieval gambeson quilting
      const uqRaw = (mx + my + mz) * 0.38;
      const vqRaw = (mx - my - mz) * 0.38;
      const uq = uqRaw - Math.floor(uqRaw) - 0.5;
      const vq = vqRaw - Math.floor(vqRaw) - 0.5;
      const manh = (Math.abs(uq) + Math.abs(vq)) * 1.45;
      const puff = 1.0 - (manh > 1 ? 1 : manh);
      microShade = 0.78 + 0.3 * puff;
      x += uq * 0.22;
      z += vq * 0.22;
      const il = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      x *= il;
      y *= il;
      z *= il;
    } else if (matId === MAT_LINEN) {
      // Fine weave on unbleached linen. Keep the light fabric from showing broad diagonal bands.
      microShade = 0.975 + 0.022 * Math.sin((mx + my) * 10.3) * Math.sin(mz * 11.4);
    } else if (matId === MAT_CLOTH) {
      // Subtle woven fabric twill grain so rich cloth feels tactile, never flat plastic
      const weave =
        Math.sin((mx + my) * 4.2 + mz * 2.1) * Math.sin((mx - my) * 4.2 - mz * 3.3);
      microShade = 0.94 + 0.08 * weave;
    } else if (matId === MAT_WOOD) {
      // Longitudinal timber grain
      const grain = Math.sin(mz * 2.6 + Math.sin((mx + my) * 1.1) * 2.4);
      microShade = 0.91 + 0.11 * grain;
    } else if (matId === MAT_LEATHER) {
      const pebble = Math.sin(mx * 3.8 + my * 2.7) * Math.cos(mz * 3.5 - my * 1.9);
      microShade = 0.93 + 0.08 * pebble;
    } else if (matId === MAT_FEATHER) {
      // Fine feather barb striations
      const barb = Math.sin((mx - my) * 3.2 + mz * 4.4);
      microShade = 0.86 + 0.18 * barb;
      specBoost = 0.9 + 0.35 * (barb > 0 ? barb : 0);
    } else if (matId === MAT_FUR) {
      // Rough tufted animal fur
      const tuft =
        Math.sin(mx * 4.7 + mz * 1.9) * Math.cos(my * 4.3 - mz * 2.6) +
        0.5 * Math.sin((mx + my) * 7.5 + mz * 4.1);
      microShade = 0.78 + 0.24 * tuft;
    } else if (matId === MAT_STEEL) {
      // Subtle vertical brushed-plate sheen variation
      const brush = Math.sin(mz * 2.4 + (mx - my) * 0.8);
      microShade = 0.96 + 0.05 * brush;
    }

    const rawV = y * this.viewCos + z * this.viewSin;
    const nDotV = rawV > 0 ? rawV : 0;
    const rawSun = x * SUN_X + y * SUN_Y + z * SUN_Z;
    const nDotSun = rawSun > 0 ? rawSun : 0;
    const rawRim = x * RIM_X + y * RIM_Y + z * RIM_Z;
    const nDotRim = rawRim > 0 ? rawRim : 0;
    const rawH = x * this.halfX + y * this.halfY + z * this.halfZ;
    const nDotH = rawH > 0 ? rawH : 0;
    const omv = 1 - nDotV;
    const fresnel = omv * omv;

    // Hemisphere ambient: cool sky above, warm earthy grass bounce below
    const up = z * 0.5 + 0.5;
    const down = 1 - up;
    const ambR = 0.28 + 0.14 * up + 0.08 * down;
    const ambG = 0.29 + 0.16 * up + 0.08 * down;
    const ambB = 0.26 + 0.26 * up + 0.02 * down;

    let diffR = 0;
    let diffG = 0;
    let diffB = 0;
    let specR = 0;
    let specG = 0;
    let specB = 0;

    if (matId === MAT_STEEL || matId === MAT_MAIL || matId === MAT_LAMELLAR || matId === MAT_IRON) {
      // Metallic PBR approximation: low diffuse, strong environment reflection + sharp Blinn-Phong
      const isDark = matId === MAT_IRON;
      const isMail = matId === MAT_MAIL;
      const h2 = nDotH * nDotH;
      const h4 = h2 * h2;
      const h8 = h4 * h4;
      const h24 = h8 * h8 * h8;

      // Sky-horizon metallic reflection band (gives that gleaming AoE IV fluted plate look!)
      let refZ = 2 * nDotV * z - 0.5;
      if (refZ < -1) refZ = -1;
      else if (refZ > 1) refZ = 1;
      const envBand = refZ > 0 ? 0.52 + 0.55 * refZ : 0.26 + 0.22 * (1 + refZ);
      const envR = (refZ > 0 ? 0.88 : 0.72) * envBand;
      const envG = (refZ > 0 ? 0.93 : 0.74) * envBand;
      const envB = (refZ > 0 ? 1.06 : 0.62) * envBand;

      const metalWrap = isDark ? 0.58 : 0.76;
      diffR = (ambR * 0.45 + nDotSun * 0.68 + envR * 0.48 + nDotRim * 0.16) * metalWrap;
      diffG = (ambG * 0.45 + nDotSun * 0.66 + envG * 0.48 + nDotRim * 0.16) * metalWrap;
      diffB = (ambB * 0.5 + nDotSun * 0.6 + envB * 0.52 + nDotRim * 0.19) * metalWrap;

      const spBroad = h8 * (isDark ? 0.28 : 0.44);
      const spSharp = h24 * (isDark ? 0.72 : isMail ? 1.05 : 1.38);
      const spTotal = (spBroad + spSharp + fresnel * (isDark ? 0.18 : 0.34)) * specBoost;
      specR = spTotal * (0.45 * r + 150);
      specG = spTotal * (0.45 * g + 146);
      specB = spTotal * (0.45 * b + 142);
    } else if (matId === MAT_GOLD) {
      // Rich Gilded Brass / Gold: warm golden-tinted specular & deep bronze shadow crevices
      const h2 = nDotH * nDotH;
      const h4 = h2 * h2;
      const h8 = h4 * h4;
      const h20 = h8 * h8 * h4;
      let refZ = 2 * nDotV * z - 0.5;
      if (refZ < -1) refZ = -1;
      else if (refZ > 1) refZ = 1;
      const env = refZ > 0 ? 0.62 + 0.52 * refZ : 0.28 + 0.2 * (1 + refZ);

      diffR = ambR * 0.42 + nDotSun * 0.78 + env * 0.42 + nDotRim * 0.2;
      diffG = ambG * 0.34 + nDotSun * 0.71 + env * 0.34 + nDotRim * 0.16;
      diffB = ambB * 0.22 + nDotSun * 0.52 + env * 0.18 + nDotRim * 0.1;

      const sp = (h8 * 0.52 + h20 * 1.45 + fresnel * 0.36) * specBoost;
      specR = sp * (0.62 * r + 115);
      specG = sp * (0.58 * g + 95);
      specB = sp * (0.35 * b + 46);
    } else if (matId === MAT_SKIN) {
      // Soft subsurface-scattered warm skin
      const wrapRaw = (rawSun + 0.28) * (1 / 1.28);
      const wrap = wrapRaw > 0 ? wrapRaw : 0;
      const sssRaw = 1 - Math.abs(nDotSun - 0.25) * 2.2;
      const sss = (sssRaw > 0 ? sssRaw : 0) * 0.14;
      diffR = ambR + wrap * 0.74 + sss + nDotRim * 0.16;
      diffG = ambG + wrap * 0.67 + sss * 0.35 + nDotRim * 0.13;
      diffB = ambB + wrap * 0.58 + sss * 0.15 + nDotRim * 0.1;
      const h2 = nDotH * nDotH;
      const h4 = h2 * h2;
      const sp = h4 * h4 * h2 * 0.12;
      specR = sp * 255;
      specG = sp * 225;
      specB = sp * 200;
    } else if (matId === MAT_LEATHER || matId === MAT_WOOD) {
      const h2 = nDotH * nDotH;
      const h4 = h2 * h2;
      const h12 = h4 * h4 * h4;
      diffR = ambR + nDotSun * 0.76 + nDotRim * 0.15;
      diffG = ambG + nDotSun * 0.72 + nDotRim * 0.13;
      diffB = ambB + nDotSun * 0.64 + nDotRim * 0.11;
      const sp = (h4 * 0.1 + h12 * (matId === MAT_LEATHER ? 0.28 : 0.14) + fresnel * 0.08) * specBoost;
      specR = sp * 220;
      specG = sp * 200;
      specB = sp * 172;
    } else if (matId === MAT_FEATHER) {
      // Silky anisotropic feather sheen with bright rim glow
      const wrapRaw = (rawSun + 0.24) * (1 / 1.24);
      const wrap = wrapRaw > 0 ? wrapRaw : 0;
      diffR = ambR + wrap * 0.78 + nDotRim * 0.24 + fresnel * 0.22;
      diffG = ambG + wrap * 0.76 + nDotRim * 0.24 + fresnel * 0.22;
      diffB = ambB + wrap * 0.74 + nDotRim * 0.25 + fresnel * 0.24;
      const h2 = nDotH * nDotH;
      const h4 = h2 * h2;
      const sp = h4 * h4 * h4 * 0.24 * specBoost;
      specR = sp * (0.5 * r + 128);
      specG = sp * (0.5 * g + 128);
      specB = sp * (0.5 * b + 128);
    } else {
      // MAT_CLOTH, MAT_QUILTED, MAT_FUR — rich fabric with soft velvet sheen & deep folds
      const wrapRaw = (rawSun + 0.16) * (1 / 1.16);
      const wrap = wrapRaw > 0 ? wrapRaw : 0;
      const sheen = fresnel * (matId === MAT_FUR ? 0.24 : 0.16);
      diffR = ambR + wrap * 0.76 + nDotRim * 0.16 + sheen;
      diffG = ambG + wrap * 0.73 + nDotRim * 0.15 + sheen;
      diffB = ambB + wrap * 0.68 + nDotRim * 0.14 + sheen;
      const h2 = nDotH * nDotH;
      const h4 = h2 * h2;
      const sp = h4 * h4 * 0.08 * specBoost;
      specR = sp * 235;
      specG = sp * 225;
      specB = sp * 205;
    }

    let outR = r * diffR * microShade + specR;
    let outG = g * diffG * microShade + specG;
    let outB = b * diffB * microShade + specB;

    if (outR > 255) outR = 255;
    else if (outR < 0) outR = 0;
    if (outG > 255) outG = 255;
    else if (outG < 0) outG = 0;
    if (outB > 255) outB = 255;
    else if (outB < 0) outB = 0;

    if (aoShade < 0.995) {
      outR *= aoShade;
      outG *= aoShade * 0.995;
      outB *= aoShade + 0.045 * (1 - aoShade);
      if (outB > 255) outB = 255;
    }

    img[idx4] = outR;
    img[idx4 + 1] = outG;
    img[idx4 + 2] = outB;
    img[idx4 + 3] = 255;
  }

  private tri(a: Vertex, b: Vertex, c: Vertex, ink: number, sampler?: SurfaceSampler): void {
    const ax = a[0];
    const ay = a[1];
    const bx = b[0] - ax;
    const by = b[1] - ay;
    const cx = c[0] - ax;
    const cy = c[1] - ay;
    const det = bx * cy - cx * by;
    if (det > -0.001 && det < 0.001) return;

    const minFx = ax < b[0] ? (ax < c[0] ? ax : c[0]) : (b[0] < c[0] ? b[0] : c[0]);
    const maxFx = ax > b[0] ? (ax > c[0] ? ax : c[0]) : (b[0] > c[0] ? b[0] : c[0]);
    const minFy = ay < b[1] ? (ay < c[1] ? ay : c[1]) : (b[1] < c[1] ? b[1] : c[1]);
    const maxFy = ay > b[1] ? (ay > c[1] ? ay : c[1]) : (b[1] > c[1] ? b[1] : c[1]);

    const w = this.width;
    const h = this.height;
    const x0 = minFx <= 0 ? 0 : Math.ceil(minFx);
    const x1 = maxFx >= w - 1 ? w - 1 : Math.floor(maxFx);
    const y0 = minFy <= 0 ? 0 : Math.ceil(minFy);
    const y1 = maxFy >= h - 1 ? h - 1 : Math.floor(maxFy);
    if (x0 > x1 || y0 > y1) return;

    const invDet = 1 / det;
    const du = cy * invDet;
    const dv = -by * invDet;
    const duY = -cx * invDet;
    const dvY = bx * invDet;

    const az = a[2], dz = b[2] - az, ez = c[2] - az;
    const anx = a[3], dnx = b[3] - anx, enx = c[3] - anx;
    const any = a[4], dny = b[4] - any, eny = c[4] - any;
    const anz = a[5], dnz = b[5] - anz, enz = c[5] - anz;
    const amx = a[6], dmx = b[6] - amx, emx = c[6] - amx;
    const amy = a[7], dmy = b[7] - amy, emy = c[7] - amy;
    const amz = a[8], dmz = b[8] - amz, emz = c[8] - amz;

    const zbuf = this.z;
    const gInk = this.gInk;
    const gNx = this.gNx;
    const gNy = this.gNy;
    const gNz = this.gNz;
    const gMx = this.gMx;
    const gMy = this.gMy;
    const gMz = this.gMz;

    let hitAny = false;
    let tMinX = x1;
    let tMaxX = x0;
    let tMinY = y1;
    let tMaxY = y0;

    if (sampler) {
      const atu = a[9], dtu = b[9] - atu, etu = c[9] - atu;
      const atv = a[10], dtv = b[10] - atv, etv = c[10] - atv;
      for (let y = y0; y <= y1; y++) {
        const dx0 = x0 - ax;
        const dy0 = y - ay;
        let u = dx0 * du + dy0 * duY;
        let v = dx0 * dv + dy0 * dvY;
        let i = y * w + x0;
        for (let x = x0; x <= x1; x++, i++, u += du, v += dv) {
          if (u < -0.0001 || v < -0.0001 || u + v > 1.0001) continue;
          const z = az + u * dz + v * ez;
          if (z <= zbuf[i]) continue;
          const pxInk = sampler(atu + u * dtu + v * etu, atv + u * dtv + v * etv);
          if (pxInk < 0) continue;
          zbuf[i] = z;
          gInk[i] = pxInk;
          gNx[i] = anx + u * dnx + v * enx;
          gNy[i] = any + u * dny + v * eny;
          gNz[i] = anz + u * dnz + v * enz;
          gMx[i] = amx + u * dmx + v * emx;
          gMy[i] = amy + u * dmy + v * emy;
          gMz[i] = amz + u * dmz + v * emz;
          hitAny = true;
          if (x < tMinX) tMinX = x;
          if (x > tMaxX) tMaxX = x;
          if (y < tMinY) tMinY = y;
          if (y > tMaxY) tMaxY = y;
        }
      }
    } else {
      for (let y = y0; y <= y1; y++) {
        const dx0 = x0 - ax;
        const dy0 = y - ay;
        let u = dx0 * du + dy0 * duY;
        let v = dx0 * dv + dy0 * dvY;
        let i = y * w + x0;
        for (let x = x0; x <= x1; x++, i++, u += du, v += dv) {
          if (u < -0.0001 || v < -0.0001 || u + v > 1.0001) continue;
          const z = az + u * dz + v * ez;
          if (z <= zbuf[i]) continue;
          zbuf[i] = z;
          gInk[i] = ink;
          gNx[i] = anx + u * dnx + v * enx;
          gNy[i] = any + u * dny + v * eny;
          gNz[i] = anz + u * dnz + v * enz;
          gMx[i] = amx + u * dmx + v * emx;
          gMy[i] = amy + u * dmy + v * emy;
          gMz[i] = amz + u * dmz + v * emz;
          hitAny = true;
          if (x < tMinX) tMinX = x;
          if (x > tMaxX) tMaxX = x;
          if (y < tMinY) tMinY = y;
          if (y > tMaxY) tMaxY = y;
        }
      }
    }

    if (hitAny) {
      if (tMinX < this.minX) this.minX = tMinX;
      if (tMaxX > this.maxX) this.maxX = tMaxX;
      if (tMinY < this.minY) this.minY = tMinY;
      if (tMaxY > this.maxY) this.maxY = tMaxY;
    }
  }

  panel(points: V[], ink: number): void {
    const normal = unit(cross(delta(points[0], points[1]), delta(points[0], points[2])));
    if ((normal[0] * this.s + normal[1] * this.c) * this.viewCos + normal[2] * this.viewSin < 0) {
      normal[0] *= -1;
      normal[1] *= -1;
      normal[2] *= -1;
    }
    const len = points.length;
    const v0 = this.vertex(points[0], normal);
    let prev = this.vertex(points[1], normal);
    for (let i = 2; i < len; i++) {
      const cur = this.vertex(points[i], normal);
      this.tri(v0, prev, cur, ink);
      prev = cur;
    }
  }

  /** Textured polygon (e.g. heraldic shield face, banner, tabard emblem) with optional smooth vertex normals. */
  texturedPanel(
    points: V[],
    uvs: readonly (readonly [number, number])[],
    sampler: SurfaceSampler,
    normals?: V[]
  ): void {
    const fallback = unit(cross(delta(points[0], points[1]), delta(points[0], points[2])));
    if ((fallback[0] * this.s + fallback[1] * this.c) * this.viewCos + fallback[2] * this.viewSin < 0) {
      fallback[0] *= -1;
      fallback[1] *= -1;
      fallback[2] *= -1;
    }
    const len = points.length;
    const makeV = (i: number): Vertex => {
      const n = normals ? normals[i] : fallback;
      const flip = (n[0] * this.s + n[1] * this.c) * this.viewCos + n[2] * this.viewSin < 0 ? -1 : 1;
      return this.vertex(points[i], [n[0] * flip, n[1] * flip, n[2] * flip], uvs[i][0], uvs[i][1]);
    };
    const v0 = makeV(0);
    let prev = makeV(1);
    for (let i = 2; i < len; i++) {
      const cur = makeV(i);
      this.tri(v0, prev, cur, 0, sampler);
      prev = cur;
    }
  }

  /**
   * Smooth 3D cloth/armor mesh grid (rows x cols) with interpolated vertex normals
   * and optional procedural UV surface sampler for heraldry, cloaks, barding, and shields.
   */
  drape(rows: V[][], ink: number, sampler?: SurfaceSampler): void {
    const nr = rows.length;
    if (nr < 2) return;
    const nc = rows[0].length;
    if (nc < 2) return;

    const verts: Vertex[][] = new Array(nr);
    const invNr = 1 / (nr - 1);
    const invNc = 1 / (nc - 1);
    for (let r = 0; r < nr; r++) {
      const rowVerts: Vertex[] = new Array(nc);
      const r0 = r > 0 ? r - 1 : 0;
      const r1 = r < nr - 1 ? r + 1 : nr - 1;
      const vr = r * invNr;
      for (let c = 0; c < nc; c++) {
        const c0 = c > 0 ? c - 1 : 0;
        const c1 = c < nc - 1 ? c + 1 : nc - 1;
        const dr = delta(rows[r0][c], rows[r1][c]);
        const dc = delta(rows[r][c0], rows[r][c1]);
        const n = unit(cross(dr, dc));
        if ((n[0] * this.s + n[1] * this.c) * this.viewCos + n[2] * this.viewSin < 0) {
          n[0] *= -1;
          n[1] *= -1;
          n[2] *= -1;
        }
        rowVerts[c] = this.vertex(rows[r][c], n, c * invNc, vr);
      }
      verts[r] = rowVerts;
    }
    for (let r = 0; r < nr - 1; r++) {
      const rA = verts[r];
      const rB = verts[r + 1];
      for (let c = 0; c < nc - 1; c++) {
        this.tri(rA[c], rA[c + 1], rB[c], ink, sampler);
        this.tri(rA[c + 1], rB[c + 1], rB[c], ink, sampler);
      }
    }
  }

  // Reusable flat ring buffers for zero-alloc lathe() / tube() vertex projection (11 floats/vertex)
  private ringA = new Float64Array(64 * 11);
  private ringB = new Float64Array(64 * 11);

  private ensureRingCapacity(segCount: number): void {
    const needed = (segCount + 2) * 11;
    if (this.ringA.length < needed) {
      this.ringA = new Float64Array(needed);
      this.ringB = new Float64Array(needed);
    }
  }

  private writeVertex(
    buf: Float64Array,
    off: number,
    px: number,
    py: number,
    pz: number,
    nx0: number,
    ny0: number,
    nz0: number,
    u: number,
    v: number
  ): void {
    const horizontal = px * this.s + py * this.c;
    buf[off] = this.width * 0.5 + this.scale * (px * this.c - py * this.s);
    buf[off + 1] = this.ground + this.scale * (horizontal * this.viewSin - pz * this.viewCos);
    buf[off + 2] = horizontal * this.viewCos + pz * this.viewSin;
    buf[off + 3] = nx0 * this.c - ny0 * this.s;
    buf[off + 4] = nx0 * this.s + ny0 * this.c;
    buf[off + 5] = nz0;
    buf[off + 6] = px;
    buf[off + 7] = py;
    buf[off + 8] = pz;
    buf[off + 9] = u;
    buf[off + 10] = v;
  }

  private triFlat(
    ba: Float64Array,
    oa: number,
    bb: Float64Array,
    ob: number,
    bc: Float64Array,
    oc: number,
    ink: number,
    sampler?: SurfaceSampler
  ): void {
    const ax = ba[oa];
    const ay = ba[oa + 1];
    const bx = bb[ob] - ax;
    const by = bb[ob + 1] - ay;
    const cx = bc[oc] - ax;
    const cy = bc[oc + 1] - ay;
    const det = bx * cy - cx * by;
    if (det > -0.001 && det < 0.001) return;

    const b0 = bb[ob];
    const c0 = bc[oc];
    const b1 = bb[ob + 1];
    const c1 = bc[oc + 1];
    const minFx = ax < b0 ? (ax < c0 ? ax : c0) : (b0 < c0 ? b0 : c0);
    const maxFx = ax > b0 ? (ax > c0 ? ax : c0) : (b0 > c0 ? b0 : c0);
    const minFy = ay < b1 ? (ay < c1 ? ay : c1) : (b1 < c1 ? b1 : c1);
    const maxFy = ay > b1 ? (ay > c1 ? ay : c1) : (b1 > c1 ? b1 : c1);

    const w = this.width;
    const h = this.height;
    const x0 = minFx <= 0 ? 0 : Math.ceil(minFx);
    const x1 = maxFx >= w - 1 ? w - 1 : Math.floor(maxFx);
    const y0 = minFy <= 0 ? 0 : Math.ceil(minFy);
    const y1 = maxFy >= h - 1 ? h - 1 : Math.floor(maxFy);
    if (x0 > x1 || y0 > y1) return;

    const invDet = 1 / det;
    const du = cy * invDet;
    const dv = -by * invDet;
    const duY = -cx * invDet;
    const dvY = bx * invDet;

    const az = ba[oa + 2], dz = bb[ob + 2] - az, ez = bc[oc + 2] - az;
    const anx = ba[oa + 3], dnx = bb[ob + 3] - anx, enx = bc[oc + 3] - anx;
    const any = ba[oa + 4], dny = bb[ob + 4] - any, eny = bc[oc + 4] - any;
    const anz = ba[oa + 5], dnz = bb[ob + 5] - anz, enz = bc[oc + 5] - anz;
    const amx = ba[oa + 6], dmx = bb[ob + 6] - amx, emx = bc[oc + 6] - amx;
    const amy = ba[oa + 7], dmy = bb[ob + 7] - amy, emy = bc[oc + 7] - amy;
    const amz = ba[oa + 8], dmz = bb[ob + 8] - amz, emz = bc[oc + 8] - amz;

    const zbuf = this.z;
    const gInk = this.gInk;
    const gNx = this.gNx;
    const gNy = this.gNy;
    const gNz = this.gNz;
    const gMx = this.gMx;
    const gMy = this.gMy;
    const gMz = this.gMz;

    let hitAny = false;
    let tMinX = x1;
    let tMaxX = x0;
    let tMinY = y1;
    let tMaxY = y0;

    if (sampler) {
      const atu = ba[oa + 9], dtu = bb[ob + 9] - atu, etu = bc[oc + 9] - atu;
      const atv = ba[oa + 10], dtv = bb[ob + 10] - atv, etv = bc[oc + 10] - atv;
      for (let y = y0; y <= y1; y++) {
        const dx0 = x0 - ax;
        const dy0 = y - ay;
        let u = dx0 * du + dy0 * duY;
        let v = dx0 * dv + dy0 * dvY;
        let i = y * w + x0;
        for (let x = x0; x <= x1; x++, i++, u += du, v += dv) {
          if (u < -0.0001 || v < -0.0001 || u + v > 1.0001) continue;
          const z = az + u * dz + v * ez;
          if (z <= zbuf[i]) continue;
          const pxInk = sampler(atu + u * dtu + v * etu, atv + u * dtv + v * etv);
          if (pxInk < 0) continue;
          zbuf[i] = z;
          gInk[i] = pxInk;
          gNx[i] = anx + u * dnx + v * enx;
          gNy[i] = any + u * dny + v * eny;
          gNz[i] = anz + u * dnz + v * enz;
          gMx[i] = amx + u * dmx + v * emx;
          gMy[i] = amy + u * dmy + v * emy;
          gMz[i] = amz + u * dmz + v * emz;
          hitAny = true;
          if (x < tMinX) tMinX = x;
          if (x > tMaxX) tMaxX = x;
          if (y < tMinY) tMinY = y;
          if (y > tMaxY) tMaxY = y;
        }
      }
    } else {
      for (let y = y0; y <= y1; y++) {
        const dx0 = x0 - ax;
        const dy0 = y - ay;
        let u = dx0 * du + dy0 * duY;
        let v = dx0 * dv + dy0 * dvY;
        let i = y * w + x0;
        for (let x = x0; x <= x1; x++, i++, u += du, v += dv) {
          if (u < -0.0001 || v < -0.0001 || u + v > 1.0001) continue;
          const z = az + u * dz + v * ez;
          if (z <= zbuf[i]) continue;
          zbuf[i] = z;
          gInk[i] = ink;
          gNx[i] = anx + u * dnx + v * enx;
          gNy[i] = any + u * dny + v * eny;
          gNz[i] = anz + u * dnz + v * enz;
          gMx[i] = amx + u * dmx + v * emx;
          gMy[i] = amy + u * dmy + v * emy;
          gMz[i] = amz + u * dmz + v * emz;
          hitAny = true;
          if (x < tMinX) tMinX = x;
          if (x > tMaxX) tMaxX = x;
          if (y < tMinY) tMinY = y;
          if (y > tMaxY) tMaxY = y;
        }
      }
    }

    if (hitAny) {
      if (tMinX < this.minX) this.minX = tMinX;
      if (tMaxX > this.maxX) this.maxX = tMaxX;
      if (tMinY < this.minY) this.minY = tMinY;
      if (tMaxY > this.maxY) this.maxY = tMaxY;
    }
  }

  /**
   * Surface of revolution with optional elliptical cross-section and Gothic fluting.
   */
  lathe(
    a: V,
    b: V,
    profile: readonly (readonly [number, number])[],
    ink: number,
    n = 12,
    ratio = 1,
    fluteAmp = 0,
    fluteFreq = 0,
    sampler?: SurfaceSampler,
    closedSolid = false
  ): void {
    const ax = b[0] - a[0];
    const ay = b[1] - a[1];
    const az = b[2] - a[2];
    const len = Math.sqrt(ax * ax + ay * ay + az * az);
    if (len < 0.001) return;
    const invLen = 1 / len;
    const dx = ax * invLen;
    const dy = ay * invLen;
    const dz = az * invLen;
    // Orthogonal basis (x, y, dir)
    let x0: number, x1: number, x2: number;
    if (Math.abs(dy) < 0.92) {
      // [0, 1, 0] x dir = [dz, 0, -dx]
      x0 = dz;
      x1 = 0;
      x2 = -dx;
    } else {
      // [0, 0, 1] x dir = [-dy, dx, 0]
      x0 = -dy;
      x1 = dx;
      x2 = 0;
    }
    const xInv = 1 / (Math.sqrt(x0 * x0 + x1 * x1 + x2 * x2) || 1);
    x0 *= xInv;
    x1 *= xInv;
    x2 *= xInv;
    const y0 = dy * x2 - dz * x1;
    const y1 = dz * x0 - dx * x2;
    const y2 = dx * x1 - dy * x0;

    const segCount = this.segs(n);
    this.ensureRingCapacity(segCount);
    const ring = circle(segCount);
    const invN = 1 / segCount;
    const invRatio = 1 / ratio;
    const hasFlute = fluteAmp > 0 && fluteFreq > 0;

    let lastBuf: Float64Array | null = null;
    let curBuf = this.ringA;
    let altBuf = this.ringB;

    for (let j = 0; j < profile.length; j++) {
      const [t, baseR] = profile[j];
      const before = profile[j > 0 ? j - 1 : 0];
      const after = profile[j < profile.length - 1 ? j + 1 : profile.length - 1];
      const denom = (after[0] - before[0]) * len;
      const tilt = (before[1] - after[1]) / (denom > 0.001 ? denom : 0.001);
      const cx = a[0] + t * ax;
      const cy = a[1] + t * ay;
      const cz = a[2] + t * az;

      for (let i = 0; i < segCount; i++) {
        const [u, v] = ring[i];
        let r = baseR;
        let tangentialN = 0;
        if (hasFlute && baseR > 0.05) {
          const theta = i * invN * 2 * Math.PI * fluteFreq;
          r += fluteAmp * Math.cos(theta);
          tangentialN = fluteAmp * fluteFreq * Math.sin(theta) * 0.18;
        }
        const f = u * x0 + v * y0 * ratio;
        const l = u * x1 + v * y1 * ratio;
        const h = u * x2 + v * y2 * ratio;
        let nx = u * x0 + v * y0 * invRatio + tilt * dx;
        let ny = u * x1 + v * y1 * invRatio + tilt * dy;
        let nz = u * x2 + v * y2 * invRatio + tilt * dz;
        if (tangentialN !== 0) {
          nx += (-v * x0 + u * y0) * tangentialN;
          ny += (-v * x1 + u * y1) * tangentialN;
          nz += (-v * x2 + u * y2) * tangentialN;
        }
        const nInv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
        this.writeVertex(
          curBuf,
          i * 11,
          cx + r * f,
          cy + r * l,
          cz + r * h,
          nx * nInv,
          ny * nInv,
          nz * nInv,
          i * invN,
          t
        );
      }

      if (lastBuf !== null) {
        const prevR = before[1];
        if (closedSolid) {
          for (let i = 0; i < segCount; i++) {
            const k = i + 1 === segCount ? 0 : i + 1;
            const oi = i * 11;
            const ok = k * 11;
            const vLi = lastBuf[oi + 4] * this.viewCos + lastBuf[oi + 5] * this.viewSin;
            const vLk = lastBuf[ok + 4] * this.viewCos + lastBuf[ok + 5] * this.viewSin;
            const vCi = curBuf[oi + 4] * this.viewCos + curBuf[oi + 5] * this.viewSin;
            const vCk = curBuf[ok + 4] * this.viewCos + curBuf[ok + 5] * this.viewSin;
            if (prevR && (vLi > -0.18 || vLk > -0.18 || vCi > -0.18)) {
              this.triFlat(lastBuf, oi, lastBuf, ok, curBuf, oi, ink, sampler);
            }
            if (baseR && (vLk > -0.18 || vCk > -0.18 || vCi > -0.18)) {
              this.triFlat(lastBuf, ok, curBuf, ok, curBuf, oi, ink, sampler);
            }
          }
        } else {
          for (let i = 0; i < segCount; i++) {
            const k = i + 1 === segCount ? 0 : i + 1;
            const oi = i * 11;
            const ok = k * 11;
            if (prevR) this.triFlat(lastBuf, oi, lastBuf, ok, curBuf, oi, ink, sampler);
            if (baseR) this.triFlat(lastBuf, ok, curBuf, ok, curBuf, oi, ink, sampler);
          }
        }
      }
      lastBuf = curBuf;
      const tmp = curBuf;
      curBuf = altBuf;
      altBuf = tmp;
    }
  }

  /**
   * Smooth multi-segment curved 3D tube along an arbitrary polyline with parallel-transport frames.
   * Ideal for arched horse necks, flowing plumes, turban wraps, curved scimitars, and bent bows.
   */
  tube(
    pts: readonly V[],
    radii: readonly number[],
    ink: number,
    n = 10,
    ratio = 1
  ): void {
    const m = pts.length;
    if (m < 2) return;
    const segCount = this.segs(n);
    this.ensureRingCapacity(segCount);
    const ring = circle(segCount);
    const invN = 1 / segCount;
    const invRatio = 1 / ratio;
    const tangents: V[] = new Array(m);
    for (let j = 0; j < m; j++) {
      const p0 = pts[j > 0 ? j - 1 : 0];
      const p1 = pts[j < m - 1 ? j + 1 : m - 1];
      tangents[j] = unit(delta(p0, p1));
    }
    let nx = unit(cross(Math.abs(tangents[0][1]) < 0.9 ? [0, 1, 0] : [0, 0, 1], tangents[0]));
    let ny = cross(tangents[0], nx);
    let lastBuf: Float64Array | null = null;
    let curBuf = this.ringA;
    let altBuf = this.ringB;
    const capOff = segCount * 11;

    for (let j = 0; j < m; j++) {
      const dir = tangents[j];
      if (j > 0) {
        const dot = nx[0] * dir[0] + nx[1] * dir[1] + nx[2] * dir[2];
        const px = nx[0] - dot * dir[0];
        const py = nx[1] - dot * dir[1];
        const pz = nx[2] - dot * dir[2];
        const pLen = Math.sqrt(px * px + py * py + pz * pz);
        nx = pLen > 0.01 ? [px / pLen, py / pLen, pz / pLen] : unit(cross([0, 0, 1], dir));
        ny = cross(dir, nx);
      }
      const r = radii[j < radii.length ? j : radii.length - 1];
      const center = pts[j];
      const vj = j / (m - 1);
      for (let i = 0; i < segCount; i++) {
        const [u, v] = ring[i];
        const fx = u * nx[0] + v * ny[0] * ratio;
        const fy = u * nx[1] + v * ny[1] * ratio;
        const fz = u * nx[2] + v * ny[2] * ratio;
        const nmx = u * nx[0] + v * ny[0] * invRatio;
        const nmy = u * nx[1] + v * ny[1] * invRatio;
        const nmz = u * nx[2] + v * ny[2] * invRatio;
        const nInv = 1 / (Math.sqrt(nmx * nmx + nmy * nmy + nmz * nmz) || 1);
        this.writeVertex(
          curBuf,
          i * 11,
          center[0] + r * fx,
          center[1] + r * fy,
          center[2] + r * fz,
          nmx * nInv,
          nmy * nInv,
          nmz * nInv,
          i * invN,
          vj
        );
      }
      if (j === 0 && r > 0.05) {
        this.writeVertex(curBuf, capOff, center[0], center[1], center[2], -dir[0], -dir[1], -dir[2], 0, 0);
        if (curBuf[capOff + 4] * this.viewCos + curBuf[capOff + 5] * this.viewSin > -0.1) {
          for (let i = 0; i < segCount; i++) {
            const k = i + 1 === segCount ? 0 : i + 1;
            this.triFlat(curBuf, capOff, curBuf, k * 11, curBuf, i * 11, ink);
          }
        }
      }
      if (lastBuf !== null) {
        for (let i = 0; i < segCount; i++) {
          const k = i + 1 === segCount ? 0 : i + 1;
          const oi = i * 11;
          const ok = k * 11;
          const vLi = lastBuf[oi + 4] * this.viewCos + lastBuf[oi + 5] * this.viewSin;
          const vLk = lastBuf[ok + 4] * this.viewCos + lastBuf[ok + 5] * this.viewSin;
          const vCi = curBuf[oi + 4] * this.viewCos + curBuf[oi + 5] * this.viewSin;
          const vCk = curBuf[ok + 4] * this.viewCos + curBuf[ok + 5] * this.viewSin;
          if (vLi > -0.18 || vLk > -0.18 || vCi > -0.18) {
            this.triFlat(lastBuf, oi, lastBuf, ok, curBuf, oi, ink);
          }
          if (vLk > -0.18 || vCk > -0.18 || vCi > -0.18) {
            this.triFlat(lastBuf, ok, curBuf, ok, curBuf, oi, ink);
          }
        }
      }
      if (j === m - 1 && r > 0.05) {
        this.writeVertex(curBuf, capOff, center[0], center[1], center[2], dir[0], dir[1], dir[2], 0, 1);
        if (curBuf[capOff + 4] * this.viewCos + curBuf[capOff + 5] * this.viewSin > -0.1) {
          for (let i = 0; i < segCount; i++) {
            const k = i + 1 === segCount ? 0 : i + 1;
            this.triFlat(curBuf, capOff, curBuf, i * 11, curBuf, k * 11, ink);
          }
        }
      }
      lastBuf = curBuf;
      const tmp = curBuf;
      curBuf = altBuf;
      altBuf = tmp;
    }
  }

  /**
   * Diamond cross-section 3D steel blade along spine points with beveled razor edges.
   * `flatDir` points along the width of the blade (edge-to-edge).
   */
  blade(
    pts: readonly V[],
    widths: readonly number[],
    thickness: number,
    flatDir: V,
    ink = polishedSteel,
    edgeInk = damascus
  ): void {
    const m = pts.length;
    if (m < 2) return;
    const fDir = unit(flatDir);
    const leftEdge: V[] = new Array(m);
    const rightEdge: V[] = new Array(m);
    const frontRidge: V[] = new Array(m);
    const backRidge: V[] = new Array(m);
    const w0 = widths[0] > 0.01 ? widths[0] : 0.01;
    for (let j = 0; j < m; j++) {
      const p0 = pts[j > 0 ? j - 1 : 0];
      const p1 = pts[j < m - 1 ? j + 1 : m - 1];
      const tang = unit(delta(p0, p1));
      const side = unit(cross(tang, cross(fDir, tang)));
      const thick = unit(cross(tang, side));
      const w = widths[j < widths.length ? j : widths.length - 1];
      const th = thickness * Math.min(1, w / w0);
      leftEdge[j] = addV(pts[j], scaleV(side, -w));
      rightEdge[j] = addV(pts[j], scaleV(side, w));
      frontRidge[j] = addV(pts[j], scaleV(thick, th));
      backRidge[j] = addV(pts[j], scaleV(thick, -th));
    }
    for (let j = 0; j < m - 1; j++) {
      this.panel([frontRidge[j], leftEdge[j], leftEdge[j + 1], frontRidge[j + 1]], edgeInk);
      this.panel([frontRidge[j], rightEdge[j], rightEdge[j + 1], frontRidge[j + 1]], ink);
      this.panel([backRidge[j], leftEdge[j], leftEdge[j + 1], backRidge[j + 1]], ink);
      this.panel([backRidge[j], rightEdge[j], rightEdge[j + 1], backRidge[j + 1]], edgeInk);
    }
  }

  rod(a: V, b: V, r: number, ink: number, end = r, n = r < 1 ? 6 : 10): void {
    this.lathe(a, b, [[0, 0], [0.001, r], [0.999, end], [1, 0]], ink, n, 1, 0, 0, undefined, true);
  }

  orb(p: V, x: number, y: number, z: number, ink: number, n?: number): void {
    const segs = n ?? (x > 2.6 ? 14 : 9);
    this.lathe(
      plus(p, 0, 0, -z),
      plus(p, 0, 0, z),
      [
        [0, 0],
        [0.08, x * 0.52],
        [0.22, x * 0.82],
        [0.5, x],
        [0.78, x * 0.82],
        [0.92, x * 0.52],
        [1, 0],
      ],
      ink,
      segs,
      y / Math.max(0.001, x),
      0,
      0,
      undefined,
      true
    );
  }

  box(p: V, x: number, y: number, z: number, ink: number): void {
    const v = (a: number, b: number, c: number) => plus(p, (a * x) / 2, (b * y) / 2, (c * z) / 2);
    const sa = this.s * this.viewCos;
    const ca = this.c * this.viewCos;
    for (const a of [-1, 1]) {
      if (a * sa > -0.001) {
        this.panel([v(a, -1, -1), v(a, 1, -1), v(a, 1, 1), v(a, -1, 1)], ink);
      }
      if (a * ca > -0.001) {
        this.panel([v(-1, a, -1), v(1, a, -1), v(1, a, 1), v(-1, a, 1)], ink);
      }
      if (a * this.viewSin > -0.001) {
        this.panel([v(-1, -1, a), v(1, -1, a), v(1, 1, a), v(-1, 1, a)], ink);
      }
    }
  }

  orientedBox(p: V, fwd: V, right: V, up: V, sx: number, sy: number, sz: number, ink: number): void {
    const fn = unit(fwd);
    const rn = unit(right);
    const un = unit(up);
    const f = scaleV(fn, sx * 0.5);
    const r = scaleV(rn, sy * 0.5);
    const u = scaleV(un, sz * 0.5);
    const v = (a: number, b: number, c: number): V => [
      p[0] + a * f[0] + b * r[0] + c * u[0],
      p[1] + a * f[1] + b * r[1] + c * u[1],
      p[2] + a * f[2] + b * r[2] + c * u[2],
    ];
    const vf = (fn[0] * this.s + fn[1] * this.c) * this.viewCos + fn[2] * this.viewSin;
    const vr = (rn[0] * this.s + rn[1] * this.c) * this.viewCos + rn[2] * this.viewSin;
    const vu = (un[0] * this.s + un[1] * this.c) * this.viewCos + un[2] * this.viewSin;
    for (const a of [-1, 1]) {
      if (a * vf > -0.001) {
        this.panel([v(a, -1, -1), v(a, 1, -1), v(a, 1, 1), v(a, -1, 1)], ink);
      }
      if (a * vr > -0.001) {
        this.panel([v(-1, a, -1), v(1, a, -1), v(1, a, 1), v(-1, a, 1)], ink);
      }
      if (a * vu > -0.001) {
        this.panel([v(-1, -1, a), v(1, -1, a), v(1, 1, a), v(-1, 1, a)], ink);
      }
    }
  }

  // Single-pass deferred PBR shading + multi-tap screen-space ambient occlusion +
  // directional self-shadowing + soft anti-aliased silhouette edge, clipped strictly
  // to the dirty rasterized bounding box.
  finish(): Uint8ClampedArray {
    const img = this.pixels;
    if (this.maxX < this.minX || this.maxY < this.minY) {
      return img;
    }

    const z = this.z;
    const gInk = this.gInk;
    const gNx = this.gNx;
    const gNy = this.gNy;
    const gNz = this.gNz;
    const gMx = this.gMx;
    const gMy = this.gMy;
    const gMz = this.gMz;
    const w = this.width;
    const h = this.height;
    const r1 = Math.max(1, Math.round(this.scale * 1.1));
    const r2 = Math.max(2, Math.round(this.scale * 2.4));
    const r1Off = r1 + r1 * w;
    const r2Off = r2 + r2 * w;

    const y0 = Math.max(0, this.minY - 1);
    const y1 = Math.min(h - 1, this.maxY + 1);
    const x0 = Math.max(0, this.minX - 1);
    const x1 = Math.min(w - 1, this.maxX + 1);
    this.clearMinX = x0;
    this.clearMaxX = x1;
    this.clearMinY = y0;
    this.clearMaxY = y1;

    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      const interiorY = y > 0 && y < h - 1;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        const d = z[i];
        if (d === Z_CLEAR) {
          if (interiorY && x > 0 && x < w - 1) {
            // Subtle anti-aliased warm-charcoal contour around silhouette
            let hits = 0;
            if (z[i - 1] !== Z_CLEAR) hits++;
            if (z[i + 1] !== Z_CLEAR) hits++;
            if (z[i - w] !== Z_CLEAR) hits++;
            if (z[i + w] !== Z_CLEAR) hits++;
            if (hits > 0) {
              const p4 = i << 2;
              img[p4] = 24;
              img[p4 + 1] = 18;
              img[p4 + 2] = 16;
              img[p4 + 3] = hits >= 2 ? 155 : 96;
            }
          }
          continue;
        }

        let k = 1.0;
        if (interiorY && x > 0 && x < w - 1) {
          // Directional self-shadow along sun vector (upper-left)
          let shadow = 1.0;
          if (x >= r1 && y >= r1 && z[i - r1Off] > d + 1.8) shadow *= 0.78;
          if (x >= r2 && y >= r2 && z[i - r2Off] > d + 3.6) shadow *= 0.84;

          // 8-neighbor contact ambient occlusion (picks out armor seams, visor, pauldrons, belts)
          let occ = 0;
          const d1 = d + 1.05;
          const d2 = d + 1.55;
          if (z[i - 1] > d1) occ++;
          if (z[i + 1] > d1) occ++;
          if (z[i - w] > d1) occ++;
          if (z[i + w] > d1) occ++;
          if (z[i - w - 1] > d2) occ += 0.7;
          if (z[i - w + 1] > d2) occ += 0.7;
          if (z[i + w - 1] > d2) occ += 0.7;
          if (z[i + w + 1] > d2) occ += 0.7;

          const ao = occ > 0 ? (1 - occ * 0.068 > 0.62 ? 1 - occ * 0.068 : 0.62) : 1.0;
          k = shadow * ao;
        }

        this.shadePixel(
          img,
          i << 2,
          gInk[i],
          gNx[i],
          gNy[i],
          gNz[i],
          gMx[i],
          gMy[i],
          gMz[i],
          k
        );
      }
    }
    return img;
  }
}
