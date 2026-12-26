import type { TerrainType, TileData } from '../core/types';

// Coordinates stay in map space. Adjacent surfaces share two filtered texels on
// either edge, including when one of them is rebuilt for a new farm.
export const DENSITY = 48;
export const PAD = 2;
const SIDE = 512;
const AREA = SIDE * SIDE;
const index = (x: number, y: number) => (x & 511) + ((y & 511) << 9);
export function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ seed;
  h = Math.imul(h ^ h >>> 16, 0x7feb352d);
  h = Math.imul(h ^ h >>> 15, 0x846ca68b);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}

function smooth(t: number) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

function noise(cell: number, salt: number): Float32Array {
  const n = SIDE / cell;
  const grid = Float32Array.from({ length: n*n }, (_, i) => hash(i%n, Math.floor(i/n), salt)*2-1);
  const out = new Float32Array(AREA);
  for (let y = 0; y < SIDE; y++) {
    const j = Math.floor(y/cell);
    const j0 = j*n, j1 = ((j+1)%n)*n;
    const v = smooth(y/cell-j);
    for (let x = 0; x < SIDE; x++) {
      const i = Math.floor(x/cell), r = (i+1)%n;
      const u = smooth(x/cell-i);
      const a = grid[j0+i]*(1-u) + grid[j0+r]*u;
      const b = grid[j1+i]*(1-u) + grid[j1+r]*u;
      out[y*SIDE+x] = a*(1-v) + b*v;
    }
  }
  return out;
}

// One shared table of microrelief for the entire game. Blades lean with the
// wind and their tips catch the sun. A pebble has a lit rim and a dark base.
class Relief {
  readonly broad = noise(128, 125);
  readonly meadow = noise(32, 82);
  readonly clumps = noise(8, 835);
  readonly fine = noise(2, 741);
  readonly grass = new Int16Array(AREA);
  readonly soil = new Int16Array(AREA);
  readonly wave = new Int16Array(AREA);
  readonly dx = new Float32Array(AREA);
  readonly dy = new Float32Array(AREA);

  constructor() {
    for (let p = 0; p < AREA; p++) {
      const x = p & 511, y = p >>> 9;
      const grain = hash(x, y, 8241) - 0.5;
      const clump = this.clumps[p], f = this.fine[p];
      const mixed = 0.15*clump + 0.06*f + 0.05*grain;
      this.dx[p] = this.meadow[p]*0.18 + mixed;
      this.dy[p] = this.meadow[(p+52475)%AREA]*0.18 - mixed;
      this.grass[p] = clump*11 + f*11 + grain*35;
      this.soil[p] = clump*8 + f*10 + grain*23;
      this.wave[p] = clump*3 + f*2 + this.fine[index((x-y)>>2, x+y)]*9 + grain*4;
    }
    for (let i = 0; i < 7100; i++) {
      const x = Math.floor(hash(i,4,145)*SIDE), y = Math.floor(hash(i,5,23)*SIDE);
      const tall = this.clumps[index(x,y)] > 0.34;
      for (let k = 0; k < (tall ? 7 : 3); k++) {
        const ox = x + Math.floor(hash(i,k,3211)*5), oy = y + Math.floor(hash(i,k,312)*5);
        const height = (tall ? 2 : 1) + Math.round(hash(i,k,871)*(tall ? 5 : 2));
        const tilt = hash(i,k,393)*0.95-0.38;
        this.grass[index(ox+1,oy)] -= 18;
        for (let h = 0; h < height; h++) {
          const lean = Math.round(tilt*h);
          this.grass[index(ox-h+lean,oy-h-lean)] += (h+1)/height*(tall ? 42 : 28)-16;
        }
      }
      if (i % 3 === 0) {
        for (let k = 0; k < (i%29 === 0 ? 3 : 1); k++) {
          this.soil[index(x+k,y)] += 32;
          this.soil[index(x+k+1,y+1)] -= 28;
        }
      }
    }
  }
}

let relief: Relief | undefined;
type Material = readonly [number, number, number, number, number, number];
const materials: Record<TerrainType, Material> = {
  // RGB, plant cover, water coverage, depth
  grass: [118, 141, 64, 1, 0, 0],
  grass_dark: [90, 119, 56, 1, 0, 0],
  forest_floor: [84, 90, 48, 0.55, 0, 0],
  dirt: [147, 123, 88, 0.08, 0, 0],
  road: [175, 150, 115, 0, 0, 0],
  sand: [198, 175, 130, 0, 0, 0],
  farm_soil: [119, 84, 49, 0, 0, 0],
  shallow_water: [98, 142, 128, 0, 1, 0.55],
  deep_water: [92, 138, 128, 0, 1, 1],
  asphalt: [82, 85, 90, 0, 0, 0],
  parke_tasi: [176, 173, 166, 0, 0, 0],
  meydan_tasi: [216, 206, 188, 0, 0, 0],
  wheat_field: [196, 172, 96, 0, 0, 0],
  sunflower_field: [106, 130, 52, 0, 0, 0],
  plowed_field: [134, 102, 68, 0, 0, 0],
  concrete_yard: [192, 190, 184, 0, 0, 0],
  turf_pitch: [74, 156, 66, 0, 0, 0],
  rail_bed: [134, 130, 122, 0, 0, 0],
};

/** Photographic crops for the Türkiye countryside; null paints them by formula. */
let fields: ReadonlyMap<TerrainType, { data: Uint8ClampedArray; size: number }> | null = null;
export function setFields(f: typeof fields): void { fields = f; }

function isCrispSurface(t: TerrainType): boolean {
  return (
    t === 'asphalt' ||
    t === 'parke_tasi' ||
    t === 'meydan_tasi' ||
    t === 'concrete_yard' ||
    t === 'turf_pitch' ||
    t === 'rail_bed' ||
    t === 'wheat_field' ||
    t === 'sunflower_field' ||
    t === 'plowed_field'
  );
}

/** Precomputes the per-tile material color grid once per chunk instead of per 24-row slice. */
export function buildGroundColorGrid(
  x0: number, y0: number, w: number, h: number,
  tiles: TileData[], width: number, height: number, seed: number
): Float32Array {
  const color = new Float32Array((w + 2) * (h + 2) * 6);
  const stride = (w + 2) * 6;
  for (let j = -1; j <= h; j++) {
    const cy = Math.max(0, Math.min(height - 1, y0 + j)) * width;
    for (let i = -1; i <= w; i++) {
      const cx = Math.max(0, Math.min(width - 1, x0 + i));
      const k = (j + 1) * stride + (i + 1) * 6;
      const tType = tiles[cy + cx].terrain;
      const m = materials[tType];
      const isUrbanTile = isCrispSurface(tType);
      const sun = 1 + (hash(x0 + i, y0 + j, seed) - 0.5) * (isUrbanTile ? 0.022 : 0.075);
      color[k] = m[0] * sun;
      color[k + 1] = m[1] * sun;
      color[k + 2] = m[2] * sun;
      color[k + 3] = m[3];
      color[k + 4] = m[4];
      color[k + 5] = m[5];
    }
  }
  return color;
}

/** Rasterize each patch once. Low frequency colors come from the map, never
 * from a repeated tile. Grain is expressed in the same coordinates on slopes. */
export function paintGround(
  data: Uint8ClampedArray, x0: number, y0: number, w: number, h: number,
  tiles: TileData[], width: number, height: number, seed: number,
  /** Rows to paint, so one patch can be spread over several frames. */
  from = 0, to = Infinity,
  prebuiltColor?: Float32Array
): void {
  const detail = relief ??= new Relief();
  const color = prebuiltColor ?? buildGroundColorGrid(x0, y0, w, h, tiles, width, height, seed);
  const stride = (w + 2) * 6;
  function tile(x: number, y: number) {
    return tiles[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))];
  }
  const rw = w*DENSITY+2*PAD, rh = h*DENSITY+2*PAD;
  let o = from*rw*4;
  for (let j = from; j < Math.min(to, rh); j++) {
    const y = y0*DENSITY+j-PAD+(seed & 511);
    const tileY = y0 + Math.floor((j - PAD) / DENSITY);
    for (let i = 0; i < rw; i++) {
      const x = x0*DENSITY+i-PAD+((seed>>9)&511);
      const tileX = x0 + Math.floor((i - PAD) / DENSITY);
      const exactTerrain = tile(tileX, tileY).terrain;
      const p = index(x,y);
      const crisp = isCrispSurface(exactTerrain);
      const u = (i-PAD+0.5)/DENSITY + 0.5 + (crisp ? 0 : detail.dx[p]);
      const v = (j-PAD+0.5)/DENSITY + 0.5 + (crisp ? 0 : detail.dy[p]);
      const a = Math.floor(u), b = Math.floor(v);
      const sharpEdge = crisp ? 4.8 : 1.6;
      const du = smooth((u-a-0.5)*sharpEdge+0.5), dv = smooth((v-b-0.5)*sharpEdge+0.5);
      const c0 = a*6+b*stride, c1=c0+6, c2=c0+stride, c3=c2+6;
      const w0 = (1-du)*(1-dv), w1=du*(1-dv), w2=(1-du)*dv, w3=du*dv;
      let r = color[c0]*w0+color[c1]*w1+color[c2]*w2+color[c3]*w3;
      let g = color[c0+1]*w0+color[c1+1]*w1+color[c2+1]*w2+color[c3+1]*w3;
      let blue = color[c0+2]*w0+color[c1+2]*w1+color[c2+2]*w2+color[c3+2]*w3;
      const green = color[c0+3]*w0+color[c1+3]*w1+color[c2+3]*w2+color[c3+3]*w3;
      const wet = color[c0+4]*w0+color[c1+4]*w1+color[c2+4]*w2+color[c3+4]*w3;
      const depth = color[c0+5]*w0+color[c1+5]*w1+color[c2+5]*w2+color[c3+5]*w3;
      const broad = detail.broad[index(x>>1,y>>1)]*0.75 + detail.broad[index(x+y,y-x)]*0.45;
      const patch = detail.meadow[p];
      const foil = 0.3*smooth((wet-0.24)*3.9)*(1-smooth((wet-0.49)*5.8));
      const dry = (broad*19+patch*9)*green;

      // Ragged edges between one field and the next, never along the tile grid.
      const field = fields && fields.get(tile(x0 + Math.floor((i-PAD)/DENSITY + detail.dx[p]*1.5), y0 + Math.floor((j-PAD)/DENSITY + detail.dy[p]*1.5)).terrain);
      if (field && wet < 0.02 && (fields!.has(exactTerrain) || exactTerrain === 'grass_dark')) {
        const n = field.size, q = ((((y0*DENSITY+j-PAD) % n) + n) % n * n + (((x0*DENSITY+i-PAD) % n) + n) % n) * 4;
        const shade = 1 + broad*0.05;
        data[o++] = field.data[q]*shade;
        data[o++] = field.data[q+1]*shade;
        data[o++] = field.data[q+2]*shade;
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'asphalt') {
        // Fine dark-gray Anatolian asphalt mineral aggregate grain
        const grit = (detail.fine[p] * 6.5 + (hash(x, y, 419) - 0.5) * 12 + broad * 4.0);
        data[o++] = r + grit;
        data[o++] = g + grit * 0.98;
        data[o++] = blue + grit * 0.96;
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'parke_tasi') {
        // Interlocking Anatolian kilit parke taşı cobblestone grid in tile space
        const lx = ((i - PAD) % DENSITY + DENSITY) % DENSITY;
        const ly = ((j - PAD) % DENSITY + DENSITY) % DENSITY;
        const row = Math.floor(ly / 8);
        const bx = (lx + (row & 1) * 6) % 12;
        const by = ly % 8;
        const joint = bx === 0 || by === 0;
        const stoneSeed = hash(tileX * 12 + Math.floor((lx + (row & 1) * 6) / 12), tileY * 8 + row, 913);
        const shade = joint ? -24 : (stoneSeed - 0.5) * 16;
        const roseAccent = !joint && stoneSeed > 0.88 ? 1 : 0;
        r += shade + roseAccent * 12;
        g += shade - roseAccent * 4;
        blue += shade - roseAccent * 8;
        const grit = detail.fine[p] * 3.2;
        data[o++] = r + grit;
        data[o++] = g + grit;
        data[o++] = blue + grit;
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'meydan_tasi') {
        // Iconic Cumhuriyet Meydanı red-terracotta & cream limestone geometric checkered paving!
        const lx = ((i - PAD) % DENSITY + DENSITY) % DENSITY;
        const ly = ((j - PAD) % DENSITY + DENSITY) % DENSITY;
        const gx = ((tileX & 1) * DENSITY + lx);
        const gy = ((tileY & 1) * DENSITY + ly);
        const isRedBand = gx < 10 || gy < 10 || (gx >= 86) || (gy >= 86);
        const isCenterAccent = gx >= 42 && gx < 54 && gy >= 42 && gy < 54;
        const joint = (lx % 12 === 0) || (ly % 12 === 0);
        const slabSeed = hash(tileX * 4 + Math.floor(lx / 12), tileY * 4 + Math.floor(ly / 12), 777);
        const grit = detail.fine[p] * 3.0 + (slabSeed - 0.5) * 10;
        if (isRedBand || isCenterAccent) {
          const jDark = joint ? -22 : 0;
          data[o++] = 186 + jDark + grit;
          data[o++] = 96 + jDark * 0.7 + grit * 0.8;
          data[o++] = 74 + jDark * 0.6 + grit * 0.7;
        } else {
          const jDark = joint ? -20 : 0;
          data[o++] = 220 + jDark + grit;
          data[o++] = 211 + jDark + grit;
          data[o++] = 194 + jDark + grit;
        }
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'concrete_yard') {
        // Bright sunlit Turkish schoolyard / basketball court concrete slabs
        const lx = ((i - PAD) % DENSITY + DENSITY) % DENSITY;
        const ly = ((j - PAD) % DENSITY + DENSITY) % DENSITY;
        const joint = lx === 0 || ly === 0 || lx === 24 || ly === 24;
        const jDark = joint ? -20 : 0;
        const grit = detail.fine[p] * 4.5 + broad * 4.0 + (hash(x, y, 521) - 0.5) * 8;
        data[o++] = r + jDark + grit;
        data[o++] = g + jDark + grit;
        data[o++] = blue + jDark + grit;
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'turf_pitch') {
        // Bright emerald Halı Saha mowed artificial turf stripes
        const stripe = ((tileX + tileY) & 1) === 0 ? 7 : -7;
        const blade = (hash(x, y, 613) - 0.5) * 12 + detail.fine[p] * 4.5;
        data[o++] = r + stripe * 0.7 + blade * 0.7;
        data[o++] = g + stripe + blade;
        data[o++] = blue + stripe * 0.6 + blade * 0.6;
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'rail_bed') {
        // Crushed gray granite railway ballast gravel
        const pebble = (hash(x, y, 811) - 0.5) * 34 + detail.fine[p] * 8;
        data[o++] = r + pebble;
        data[o++] = g + pebble * 0.98;
        data[o++] = blue + pebble * 0.94;
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'wheat_field') {
        // Golden Anatolian buğday tarlası with wind-combed harvest rows
        const lx = ((i - PAD) % DENSITY + DENSITY) % DENSITY;
        const ly = ((j - PAD) % DENSITY + DENSITY) % DENSITY;
        const rowWave = Math.sin((lx * 0.65 + ly * 0.12) + broad * 2.2) * 11;
        const stalk = (hash(x, y, 307) - 0.5) * 24 + detail.grass[p] * 0.45 + broad * 12;
        data[o++] = 198 + rowWave + stalk;
        data[o++] = 172 + rowWave * 0.88 + stalk * 0.85;
        data[o++] = 92 + rowWave * 0.45 + stalk * 0.52;
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'sunflower_field') {
        // Bright yellow ayçiçeği tarlası — green leafy rows dotted with vivid yellow flower heads!
        const cellX = Math.floor((i - PAD) / 6);
        const cellY = Math.floor((j - PAD) / 6);
        const fx = ((i - PAD) % 6 + 6) % 6 - 2.5;
        const fy = ((j - PAD) % 6 + 6) % 6 - 2.5;
        const jitterX = (hash(tileX * 8 + cellX, tileY * 8 + cellY, 401) - 0.5) * 1.4;
        const jitterY = (hash(tileX * 8 + cellX, tileY * 8 + cellY, 409) - 0.5) * 1.4;
        const d2 = (fx - jitterX) * (fx - jitterX) + (fy - jitterY) * (fy - jitterY);
        if (d2 < 0.85) {
          // Dark brown sunflower seed disk center
          data[o++] = 82;
          data[o++] = 56;
          data[o++] = 24;
        } else if (d2 < 3.6) {
          // Vivid sunlit golden-yellow petals
          const sheen = (hash(x, y, 419) - 0.5) * 16;
          data[o++] = 242 + sheen;
          data[o++] = 204 + sheen * 0.8;
          data[o++] = 42;
        } else {
          // Deep olive-green sunflower foliage row
          const leaf = (hash(x, y, 431) - 0.5) * 18 + broad * 8;
          data[o++] = 86 + leaf * 0.7;
          data[o++] = 116 + leaf;
          data[o++] = 44 + leaf * 0.5;
        }
        data[o++] = 255;
        continue;
      }

      if (exactTerrain === 'plowed_field') {
        // Warm terracotta-brown Anatolian furrowed farmland (sürülmüş tarla)
        const ly = ((j - PAD) % 8 + 8) % 8;
        const furrow = Math.sin((ly / 8) * Math.PI * 2) * 18;
        const clod = (hash(x, y, 509) - 0.5) * 16 + detail.soil[p] * 0.5;
        data[o++] = 136 + furrow + clod;
        data[o++] = 102 + furrow * 0.78 + clod * 0.8;
        data[o++] = 68 + furrow * 0.55 + clod * 0.65;
        data[o++] = 255;
        continue;
      }

      const lift = (1-wet)*(detail.grass[p]*green + detail.soil[p]*(1-green) + patch*8 + broad*9) +
        wet*(detail.wave[p]+patch*4+broad*5) + foil*(54+detail.fine[p]*37);
      data[o++] = r + lift + dry;
      data[o++] = g + lift*0.96 + dry*0.32;
      data[o++] = blue + lift*0.68 - dry*0.15 + foil*22;
      // Alpha holds dryness: 1 on land falling to 0 in open water.
      data[o++] = 255 - depth*255;
    }
  }
}
