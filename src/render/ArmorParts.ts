// High-Craft 3D Armor, Headwear, Heraldry & Weapons Sculptor for AoE IV-grade characters.
// Shares the realistic heroic humanoid scale with Figure.ts & CavalryModel.ts:
//   - Standing height ~50 units (ground z=0 to crown z~49, plume tip up to z~59)
//   - Head radii ~2.72 (front-back) x 2.52 (width) x 3.25 (height)
//   - Coordinate frame: +x = forward, +y = right, +z = up

import {
  Model,
  type V,
  type SurfaceSampler,
  plus,
  lerp,
  sub,
  scaleV,
  addV,
  cross,
  unit,
  mat,
  tint,
  mixColor,
  MAT_CLOTH,
  MAT_STEEL,
  MAT_GOLD,
  MAT_IRON,
  MAT_MAIL,
  MAT_LAMELLAR,
  MAT_LEATHER,
  MAT_WOOD,
  MAT_SKIN,
  MAT_FEATHER,
  MAT_FUR,
  MAT_EMISSIVE,
  steel,
  polishedSteel,
  darkSteel,
  damascus,
  bronze,
  brass,
  gold,
  paleGold,
  iron,
  darkIron,
  chainmail,
  darkMail,
  lamellarSteel,
  lamellarGold,
  leather,
  darkLeather,
  tanLeather,
  walnut,
  oak,
  ashWood,
  darkWood,
  ebony,
  flax,
  ivory,
  parchment,
  crimson,
  maroon,
  furBrown,
  furDark,
} from './Model';

// ============================================================================
// Exported Types
// ============================================================================

export type HelmStyle =
  | 'armet_plumed'
  | 'sallet_plumed'
  | 'sallet'
  | 'great_helm'
  | 'bascinet'
  | 'kettle'
  | 'morion'
  | 'hood_yeoman'
  | 'straw_hat'
  | 'coif_female'
  | 'monk_tonsure'
  | 'bare_head'
  | 'turban_aigrette'
  | 'litham_turban'
  | 'kulah_khud'
  | 'palace_helm'
  | 'desert_hood'
  | 'imam_turban'
  | 'headwrap_villager'
  | 'kevlar_helmet'
  | 'hard_hat'
  | 'headscarf'
  | 'flat_cap';

export interface HeadOpts {
  style: HelmStyle;
  team: number;
  skin: number;
  hair: number;
  trim: number;
  phase: number;
  moving?: boolean;
  woman?: boolean;
  beard?: boolean;
  veterancy?: number;
  armorTier?: number;
}

export type ShieldStyle =
  | 'heater_bend'
  | 'heater_cross'
  | 'heater_chevron'
  | 'kite'
  | 'buckler'
  | 'kalkan_gold'
  | 'adarga'
  | 'round_heraldic';

export interface ShieldOpts {
  style: ShieldStyle;
  team: number;
  trim: number;
  scale?: number;
  phase?: number;
}

export type WeaponStyle =
  | 'longsword'
  | 'greatsword'
  | 'arming_sword'
  | 'club'
  | 'scimitar'
  | 'heavy_scimitar'
  | 'spear'
  | 'pike'
  | 'halberd'
  | 'glaive'
  | 'lance'
  | 'javelin'
  | 'bow'
  | 'longbow'
  | 'recurve_bow'
  | 'crossbow'
  | 'arbalest'
  | 'hand_cannon'
  | 'assault_rifle'
  | 'machine_gun'
  | 'staff_cross'
  | 'staff_crescent'
  | 'axe'
  | 'pickaxe'
  | 'sickle'
  | 'hammer';

export interface WeaponOpts {
  style: WeaponStyle;
  team: number;
  trim: number;
  phase?: number;
  draw?: number;
  loaded?: boolean;
  moving?: boolean;
  weaponTier?: number;
}

// ============================================================================
// Local Geometry & Material Helpers
// ============================================================================

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const dotV = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const withMat = (c: number, fallbackMat: number): number =>
  c >= 0x1000000 ? c : mat(c & 0xffffff, fallbackMat);

const clothInk = (c: number) => mat(c & 0xffffff, MAT_CLOTH);
const featherInk = (c: number) => mat(c & 0xffffff, MAT_FEATHER);
const skinInk = (c: number) => mat(c & 0xffffff, MAT_SKIN);
const hairInk = (c: number) => mat(c & 0xffffff, MAT_FUR);
const trimInk = (c: number) => withMat(c, MAT_GOLD);

interface Basis {
  o: V;
  f: V;
  r: V;
  u: V;
}

const pt = (b: Basis, x: number, y: number, z: number): V => [
  b.o[0] + b.f[0] * x + b.r[0] * y + b.u[0] * z,
  b.o[1] + b.f[1] * x + b.r[1] * y + b.u[1] * z,
  b.o[2] + b.f[2] * x + b.r[2] * y + b.u[2] * z,
];

const offLocal = (b: Basis, p: V, dx: number, dy: number, dz: number): V => [
  p[0] + b.f[0] * dx + b.r[0] * dy + b.u[0] * dz,
  p[1] + b.f[1] * dx + b.r[1] * dy + b.u[1] * dz,
  p[2] + b.f[2] * dx + b.r[2] * dy + b.u[2] * dz,
];

function headBasis(origin: V, yaw: number, pitch: number): Basis {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return {
    o: origin,
    f: [cy * cp, sy * cp, -sp],
    r: [-sy, cy, 0],
    u: [cy * sp, sy * sp, cp],
  };
}

function shieldBasis(origin: V, fwd: V, right: V, up: V): Basis {
  const f = unit(fwd);
  const uProj = sub(up, scaleV(f, dotV(up, f)));
  const u = Math.hypot(uProj[0], uProj[1], uProj[2]) > 0.01 ? unit(uProj) : unit(cross(f, right));
  const r = unit(cross(u, f));
  return { o: origin, f, r, u };
}

function weaponBasis(grip: V, dir: V, flat: V): Basis {
  const d = unit(dir);
  let fProj = sub(flat, scaleV(d, dotV(flat, d)));
  if (Math.hypot(fProj[0], fProj[1], fProj[2]) < 0.02) {
    const fb: V = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    fProj = sub(fb, scaleV(d, dotV(fb, d)));
  }
  const f = unit(fProj);
  const n = unit(cross(d, f));
  // For weapons: basis.f = along blade/shaft (dir), basis.r = width/flat axis, basis.u = thickness/normal
  return { o: grip, f: d, r: f, u: n };
}

/**
 * Oriented surface of revolution in local basis `b` around local +z (`b.u`)
 * with independent elliptical radii, optional Gothic fluting, and shape deformation.
 */
function revolve(
  m: Model,
  b: Basis,
  profile: readonly (readonly [number, number, number])[], // [z, rx, ry]
  ink: number,
  segs = 14,
  opts?: {
    fluteAmp?: number;
    fluteFreq?: number;
    a0?: number;
    a1?: number;
    sampler?: SurfaceSampler;
    deform?: (x: number, y: number, z: number, theta: number, t: number) => V;
    offsetY?: number;
  }
): void {
  const a0 = opts?.a0 ?? 0;
  const a1 = opts?.a1 ?? TAU;
  const closed = Math.abs(a1 - a0 - TAU) < 0.01;
  const amp = opts?.fluteAmp ?? 0;
  const freq = opts?.fluteFreq ?? 0;
  const oy = opts?.offsetY ?? 0;
  const rows: V[][] = [];
  const pLen = profile.length;
  for (let j = 0; j < pLen; j++) {
    const [z, rx0, ry0] = profile[j];
    const t = pLen > 1 ? j / (pLen - 1) : 0;
    const rx = Math.max(0.035, rx0);
    const ry = Math.max(0.035, ry0);
    const row: V[] = [];
    for (let i = 0; i <= segs; i++) {
      // Start ring at theta = PI (back of head) so seam faces away from camera
      const u = i / segs;
      const th = closed ? Math.PI + u * TAU : a0 + u * (a1 - a0);
      const fl = amp > 0 && freq > 0 && rx0 > 0.2 ? 1 + amp * Math.cos((th - Math.PI) * freq) : 1;
      const lx = Math.cos(th) * rx * fl;
      const ly = Math.sin(th) * ry * fl + oy;
      if (opts?.deform) {
        const d = opts.deform(lx, ly, z, th, t);
        row.push(pt(b, d[0], d[1], d[2]));
      } else {
        row.push(pt(b, lx, ly, z));
      }
    }
    rows.push(row);
  }
  m.drape(rows, ink, opts?.sampler);
}

/** Oriented ellipsoid in local basis `b` centered at (cx, cy, cz). */
function orientOrb(
  m: Model,
  b: Basis,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  ink: number,
  segs = 10
): void {
  const lb: Basis = { o: pt(b, cx, cy, cz), f: b.f, r: b.r, u: b.u };
  revolve(
    m,
    lb,
    [
      [-rz, 0.04, 0.04],
      [-rz * 0.78, rx * 0.62, ry * 0.62],
      [-rz * 0.35, rx * 0.93, ry * 0.93],
      [0, rx, ry],
      [rz * 0.35, rx * 0.93, ry * 0.93],
      [rz * 0.78, rx * 0.62, ry * 0.62],
      [rz, 0.04, 0.04],
    ],
    ink,
    segs
  );
}

/** Oriented domed cap/boss facing along +b.f (useful for shields & mirror discs). */
function faceDome(
  m: Model,
  b: Basis,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  height: number,
  ink: number,
  segs = 12,
  sampler?: SurfaceSampler
): void {
  const fb: Basis = { o: pt(b, cx, cy, cz), f: b.u, r: b.r, u: b.f };
  revolve(
    m,
    fb,
    [
      [0, radius, radius],
      [height * 0.32, radius * 0.88, radius * 0.88],
      [height * 0.66, radius * 0.62, radius * 0.62],
      [height * 0.9, radius * 0.3, radius * 0.3],
      [height, 0.03, 0.03],
    ],
    ink,
    segs,
    sampler ? { sampler } : undefined
  );
}

/** Draw a graceful curved feather strand using `m.tube` with MAT_FEATHER sheen. */
function featherStrand(
  m: Model,
  pts: V[],
  maxR: number,
  ink: number,
  ratio = 0.28,
  taperStart = 0.26,
  segs = 6
): void {
  const n = pts.length;
  const radii = pts.map((_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    const envelope = Math.sin(t * Math.PI);
    return Math.max(0.08, maxR * (taperStart * (1 - t) + envelope * 0.95));
  });
  m.tube(pts, radii, ink, segs, ratio);
}

/** Helper to draw a flared silky tassel (cord + gold bead cap + fringed cone). */
function drawTassel(
  m: Model,
  top: V,
  dir: V,
  length: number,
  width: number,
  tasselInk: number,
  goldCol: number
): void {
  const d = unit(dir);
  const beadPos = addV(top, scaleV(d, length * 0.24));
  const skirtEnd = addV(top, scaleV(d, length));
  m.rod(top, beadPos, Math.max(0.11, width * 0.14), goldCol, Math.max(0.11, width * 0.14), 5);
  m.orb(beadPos, width * 0.32, width * 0.32, width * 0.28, goldCol, 7);
  m.lathe(
    addV(beadPos, scaleV(d, width * 0.12)),
    skirtEnd,
    [
      [0, width * 0.22],
      [0.2, width * 0.36],
      [0.65, width * 0.68],
      [0.98, width * 0.85],
      [1, 0],
    ],
    tasselInk,
    8,
    0.88,
    width * 0.12,
    6
  );
  // Bright brass wrap collar right under the bead
  m.rod(
    addV(beadPos, scaleV(d, width * 0.14)),
    addV(beadPos, scaleV(d, width * 0.32)),
    width * 0.28,
    tint(goldCol, 1.08),
    width * 0.3,
    7
  );
}

/** Flared chainmail/scale aventail draping around neck & shoulders below a helm. */
function drawAventail(
  m: Model,
  b: Basis,
  topZ: number,
  botZ: number,
  topRx: number,
  topRy: number,
  botRx: number,
  botRy: number,
  ink: number,
  a0 = 0.68,
  a1 = TAU - 0.68,
  trimCol?: number
): void {
  const midZ = topZ + (botZ - topZ) * 0.52;
  revolve(
    m,
    b,
    [
      [topZ, topRx, topRy],
      [midZ, topRx + (botRx - topRx) * 0.42, topRy + (botRy - topRy) * 0.42],
      [botZ, botRx, botRy],
    ],
    ink,
    12,
    {
      a0,
      a1,
      deform: (x, y, z, th, t) => {
        const pleat = Math.sin(th * 8) * 0.16 * t;
        const flareX = x > 0 ? x * (1 - 0.08 * t) : x * (1 + 0.12 * t);
        return [flareX + Math.cos(th) * pleat, y + Math.sin(th) * pleat, z];
      },
    }
  );
  if (trimCol !== undefined) {
    const rim: V[] = [];
    for (let i = 0; i <= 12; i++) {
      const th = a0 + (i / 12) * (a1 - a0);
      rim.push(pt(b, Math.cos(th) * botRx * (Math.cos(th) > 0 ? 0.92 : 1.12), Math.sin(th) * botRy, botZ));
    }
    m.tube(rim, [0.22], trimCol, 5);
  }
}

/** Wrap a thick multi-coil twisted silk turban around a skull dome. */
function drawTurbanCoils(
  m: Model,
  b: Basis,
  teamCol: number,
  baseZ: number,
  coilRx: number,
  coilRy: number,
  layers: number,
  plump = 0.98
): void {
  const lightCol = tint(teamCol, 1.14);
  const deepCol = tint(teamCol, 0.78);
  for (let l = 0; l < layers; l++) {
    const t = l / Math.max(1, layers - 1);
    const z = baseZ + l * 0.74;
    const radScale = 1 + Math.sin(t * Math.PI) * 0.14 - t * 0.06;
    const pts: V[] = [];
    const radii: number[] = [];
    const steps = 11;
    const sideFlip = l % 2 === 0 ? 1 : -1;
    for (let i = 0; i <= steps; i++) {
      const th = -0.35 + (i / steps) * (TAU + 0.7);
      const frontPeak = Math.max(0, Math.cos(th)) * sideFlip;
      // Classic diagonal V-crossover fold at the forehead (matching sec_08 & sec_34!)
      const zWave =
        frontPeak * (0.48 - t * 0.18) +
        Math.sin(th + l * 0.85) * 0.32 +
        Math.max(0, Math.cos(th)) * 0.25;
      const rPulse = 1 + 0.07 * Math.cos(th * 2 + l * 1.1);
      pts.push(
        pt(
          b,
          Math.cos(th) * coilRx * radScale * rPulse,
          Math.sin(th) * coilRy * radScale * rPulse,
          z + zWave
        )
      );
      radii.push(plump * (0.86 + 0.2 * Math.sin((i / steps) * Math.PI)));
    }
    const col = l === layers - 1 ? lightCol : l === 0 ? deepCol : teamCol;
    m.tube(pts, radii, clothInk(col), 7, 0.74);
  }
}

// ============================================================================
// 1. Head & Helmet Sculptor
// ============================================================================

function drawSculptedHead(
  m: Model,
  b: Basis,
  opts: HeadOpts,
  cfg: {
    showCranium: boolean;
    showHair: boolean;
    showEars: boolean;
    showEyes: boolean;
    showBeard: boolean;
    fullBeard: boolean;
    litham: boolean;
    tonsure?: boolean;
  }
): void {
  const sCol = skinInk(opts.skin);
  const sShadow = skinInk(tint(opts.skin, 0.76));
  const hCol = hairInk(opts.hair);

  // Subtle neck column so head anchors cleanly to collar
  revolve(
    m,
    b,
    [
      [-4.1, 1.55, 1.48],
      [-2.9, 1.42, 1.38],
      [-1.8, 1.52, 1.46],
    ],
    cfg.litham ? clothInk(ivory) : sShadow,
    9
  );

  // Heroic realistic cranium (~2.72 front-back x 2.52 width x 3.25 height)
  if (cfg.showCranium) {
    revolve(
      m,
      b,
      [
        [-3.25, 0.42, 0.4],
        [-2.7, 1.85, 1.55],
        [-1.7, 2.38, 2.02],
        [-0.5, 2.68, 2.42],
        [0.65, 2.74, 2.54],
        [1.95, 2.52, 2.38],
        [2.85, 1.72, 1.66],
        [3.25, 0.12, 0.12],
      ],
      sCol,
      14,
      {
        deform: (x, y, z) => {
          // Slightly flatter temples & fuller chin forward projection
          const chin = z < -1.1 && x > 0 ? (x * 0.14 * (-z - 1.1)) / 2 : 0;
          const back = x < -0.6 && z > -0.8 ? -0.18 : 0;
          return [x + chin + back, y, z];
        },
      }
    );
  } else {
    // Inner face/head core under helmet to prevent hollow gaps
    orientOrb(m, b, 0.35, 0, -0.35, 2.36, 2.18, 2.78, sCol, 12);
  }

  // Ears when exposed
  if (cfg.showEars) {
    for (const s of [-1, 1]) {
      orientOrb(m, b, -0.05, s * 2.48, -0.12, 0.42, 0.28, 0.72, sCol, 7);
    }
  }

  // Hair cap / tonsure
  if (cfg.tonsure) {
    // Classic monastic wreath of cropped hair below bald dome
    revolve(
      m,
      b,
      [
        [-1.35, 2.48, 2.3],
        [-0.3, 2.72, 2.55],
        [0.55, 2.66, 2.48],
      ],
      hCol,
      12,
      { a0: 1.15, a1: TAU - 1.15 }
    );
  } else if (cfg.showHair) {
    revolve(
      m,
      b,
      [
        [-1.25, 2.48, 2.3],
        [0.2, 2.82, 2.62],
        [1.55, 2.78, 2.58],
        [2.72, 1.98, 1.88],
        [3.38, 0.15, 0.15],
      ],
      hCol,
      12,
      {
        deform: (x, y, z) => {
          // Recede hairline slightly over forehead so brow stays visible
          if (x > 1.4 && z < 1.3) return [x * 0.84, y * 0.96, z + 0.35];
          if (x < -1.0 && z < 0.2) return [x - 0.35, y * 0.96, z - 0.35];
          return [x, y, z];
        },
      }
    );
  }

  // Realistic subtle brow, nose bridge & recessed dark eyes
  if (cfg.showEyes) {
    // Slight brow ridge
    m.tube(
      [
        pt(b, 2.25, -1.35, 0.58),
        pt(b, 2.62, 0, 0.68),
        pt(b, 2.25, 1.35, 0.58),
      ],
      [0.26, 0.3, 0.26],
      sShadow,
      5
    );
    for (const s of [-1, 1]) {
      // Eye socket shadow & subtle dark pupil glint
      orientOrb(m, b, 2.42, s * 0.84, 0.18, 0.24, 0.36, 0.22, mat(0x281c18, MAT_CLOTH), 6);
      m.rod(pt(b, 2.64, s * 0.42, 0.58), pt(b, 2.32, s * 1.32, 0.64), 0.16, hCol, 0.12, 4);
    }
    if (!cfg.litham) {
      // Sculpted nose bridge & tip
      m.tube(
        [
          pt(b, 2.52, 0, 0.44),
          pt(b, 2.94, 0, -0.35),
          pt(b, 2.74, 0, -0.68),
        ],
        [0.34, 0.38, 0.28],
        sCol,
        6,
        0.72
      );
    }
  }

  // Sculpted dark beard & mustache (sec_08.png, sec_24.png, sec_41.png)
  if (cfg.showBeard && !cfg.litham && !opts.woman) {
    const bDeep = hairInk(tint(opts.hair, 0.82));
    // Sideburn-to-chin jaw mass
    orientOrb(
      m,
      b,
      1.68,
      0,
      cfg.fullBeard ? -2.28 : -2.05,
      cfg.fullBeard ? 1.56 : 1.32,
      cfg.fullBeard ? 1.78 : 1.54,
      cfg.fullBeard ? 1.82 : 1.24,
      hCol,
      10
    );
    if (cfg.fullBeard) {
      // Fuller Sultanate rounded spade beard tip
      orientOrb(m, b, 1.92, 0, -3.55, 1.15, 1.32, 1.28, bDeep, 9);
    }
    // Side jaw tufts connecting ears to beard
    for (const s of [-1, 1]) {
      m.tube(
        [pt(b, 0.85, s * 2.15, -0.4), pt(b, 1.55, s * 1.85, -1.75), pt(b, 2.02, s * 0.9, -2.5)],
        [0.52, 0.62, 0.56],
        hCol,
        5
      );
    }
    // Sculpted mustache wings
    m.tube(
      [
        pt(b, 2.38, -1.05, -1.32),
        pt(b, 2.86, -0.25, -0.96),
        pt(b, 2.88, 0.25, -0.96),
        pt(b, 2.38, 1.05, -1.32),
      ],
      [0.24, 0.34, 0.34, 0.24],
      bDeep,
      5
    );
  }

  // Wrapped ivory litham face-veil cloth (sec_34.png!)
  if (cfg.litham) {
    const lMain = clothInk(ivory);
    const lFold = clothInk(parchment);
    const lShade = clothInk(tint(parchment, 0.88));
    // Lower face mask shell over nose, cheeks, chin
    revolve(
      m,
      b,
      [
        [-3.45, 2.58, 2.38],
        [-2.15, 2.82, 2.52],
        [-0.9, 2.94, 2.56],
        [-0.18, 2.76, 2.48],
      ],
      lMain,
      14,
      {
        deform: (x, y, z) => {
          const nose = x > 1.2 && z > -0.7 ? 0.32 : 0;
          return [x + nose, y, z];
        },
      }
    );
    // Layered diagonal draped cloth folds descending onto collar
    const foldOffsets = [-0.75, -1.72, -2.68, -3.55];
    for (let i = 0; i < foldOffsets.length; i++) {
      const fz = foldOffsets[i];
      const rx = 2.92 - Math.abs(i - 1) * 0.14;
      const ry = 2.54 + i * 0.16;
      const pts: V[] = [];
      for (let k = 0; k <= 8; k++) {
        const th = -1.35 + (k / 8) * 2.7;
        const droop = Math.cos(th) * (-0.38 - i * 0.12);
        pts.push(pt(b, Math.cos(th) * rx + 0.18, Math.sin(th) * ry, fz + droop));
      }
      m.tube(pts, [0.46, 0.56, 0.62, 0.66, 0.66, 0.62, 0.56, 0.46], i % 2 ? lFold : i === 3 ? lShade : lMain, 6, 0.72);
    }
    // Side cloth wrap sweeping down past ears to chest
    for (const s of [-1, 1]) {
      m.tube(
        [
          pt(b, 0.4, s * 2.65, 0.35),
          pt(b, 0.85, s * 2.78, -1.7),
          pt(b, 1.15, s * 2.45, -3.9),
        ],
        [0.58, 0.74, 0.62],
        lFold,
        6,
        0.7
      );
    }
  }
}

export function drawHeadAndHelm(
  m: Model,
  head: V,
  yaw: number,
  pitch: number,
  opts: HeadOpts
): void {
  const b = headBasis(head, yaw, pitch);
  const teamC = clothInk(opts.team);
  const plumeC = featherInk(opts.team);
  const plumeHi = featherInk(mixColor(opts.team & 0xffffff, 0x8cc8ff, 0.32));
  const trimC = trimInk(opts.trim);
  const vet = opts.veterancy ?? 0;
  const arm = opts.armorTier ?? 1;
  const highTier = vet >= 2 || arm >= 2;
  const t = opts.phase * TAU;
  const sway = (opts.moving ? 1.0 : 0.42) * Math.sin(t * 2);
  const wind = opts.moving ? 1.0 : 0.35;

  switch (opts.style) {
    case 'armet_plumed': {
      // sec_51.png: gilded visored armet with dorsal comb, beak visor, brass socket & soaring blue feather plume!
      const isGilded = highTier || opts.armorTier === undefined;
      const bowlInk = isGilded ? gold : polishedSteel;
      const visorInk = isGilded ? mixColor(gold, brass, 0.45) : polishedSteel;
      const combInk = isGilded ? paleGold : gold;
      // Dark neck shadow / gorget collar base
      revolve(
        m,
        b,
        [
          [-4.2, 2.55, 2.42],
          [-3.15, 2.25, 2.15],
          [-2.0, 2.45, 2.3],
        ],
        darkSteel,
        12
      );
      // Sleek sculpted ovoid-Gothic armet skull
      revolve(
        m,
        b,
        [
          [-2.2, 2.38, 2.18],
          [-0.9, 2.86, 2.66],
          [0.55, 3.04, 2.78],
          [1.85, 2.84, 2.52],
          [2.95, 2.02, 1.72],
          [3.62, 0.14, 0.14],
        ],
        bowlInk,
        16,
        {
          fluteAmp: isGilded ? 0.018 : 0.035,
          fluteFreq: 8,
          deform: (x, y, z) => {
            // Elongated sleek rear occiput sweep
            const back = x < -0.5 ? -0.45 * Math.min(1, (-x - 0.5) / 2.2) : 0;
            const chin = z < -1.0 && x > 0.2 ? x * 0.18 : 0;
            return [x + back + chin, y * (z > 1.8 ? 0.92 : 1.0), z];
          },
        }
      );
      // Lower bevor / chin guard
      revolve(
        m,
        b,
        [
          [-2.85, 2.45, 2.22],
          [-1.75, 2.88, 2.56],
          [-0.85, 2.95, 2.54],
        ],
        bowlInk,
        12,
        { a0: -1.35, a1: 1.35 }
      );
      // Deep dark eye-slit crevice shadow across brow
      m.tube(
        [
          pt(b, 2.15, -1.78, 0.35),
          pt(b, 2.98, -0.75, 0.42),
          pt(b, 3.12, 0, 0.36),
          pt(b, 2.98, 0.75, 0.42),
          pt(b, 2.15, 1.78, 0.35),
        ],
        [0.24, 0.28, 0.3, 0.28, 0.24],
        darkIron,
        5
      );
      // Sculpted pointed sparrow-beak visor projecting crisply forward
      const beakTip = pt(b, 4.18, 0, -0.18);
      const browMid = pt(b, 3.22, 0, 0.26);
      const chinMid = pt(b, 3.05, 0, -1.45);
      for (const s of [-1, 1]) {
        const pivot = pt(b, 0.65, s * 2.72, -0.12);
        const browSide = pt(b, 2.52, s * 1.92, 0.3);
        const cheekSide = pt(b, 2.28, s * 2.02, -1.22);
        m.panel([pivot, browSide, beakTip, cheekSide], visorInk);
        m.panel([browSide, browMid, beakTip], tint(visorInk, 1.07));
        m.panel([cheekSide, beakTip, chinMid], tint(visorInk, 0.88));
        // Golden pivot rosette rivet on each temple
        m.orb(pivot, 0.36, 0.36, 0.36, paleGold, 6);
      }
      // Subtle visor edge trim
      m.rod(browMid, beakTip, 0.14, paleGold, 0.1, 4);
      m.rod(beakTip, chinMid, 0.12, paleGold, 0.12, 4);
      // Prominent raised dorsal comb ridge (sec_51.png!)
      const combPts: V[] = [
        pt(b, 2.42, 0, 2.25),
        pt(b, 1.45, 0, 3.65),
        pt(b, -0.1, 0, 4.42),
        pt(b, -1.55, 0, 4.02),
        pt(b, -2.55, 0, 2.75),
      ];
      m.tube(combPts, [0.36, 0.56, 0.68, 0.58, 0.36], combInk, 6, 0.34);
      // Brass plume socket at rear crown
      const sockA = pt(b, -2.05, 0, 3.15);
      const sockB = pt(b, -2.85, 0, 4.45);
      m.rod(sockA, sockB, 0.44, brass, 0.6, 8);
      m.orb(sockB, 0.58, 0.58, 0.32, paleGold, 8);
      // Lush multi-feather soaring blue plume arching backward + 2 thin dark tip filaments (sec_51.png!)
      const pBase = sockB;
      const arch1: V[] = [
        pBase,
        pt(b, -3.55, sway * 0.25, 6.25),
        pt(b, -4.65 - wind * 0.65, sway * 0.55, 7.95),
        pt(b, -6.2 - wind * 1.1, sway * 0.9, 8.95),
        pt(b, -8.3 - wind * 1.45, sway * 1.25, 9.05),
        pt(b, -10.1 - wind * 1.7, sway * 1.45, 8.25),
      ];
      const arch2: V[] = arch1.map((p, i) => offLocal(b, p, -0.2 * i, 0.58 + sway * 0.1 * i, -0.32 - 0.12 * i));
      const arch3: V[] = arch1.map((p, i) => offLocal(b, p, -0.15 * i, -0.52 + sway * 0.1 * i, -0.24 - 0.18 * i));
      const archHi: V[] = arch1.map((p, i) => offLocal(b, p, 0.1 * i, 0.15, 0.48 + 0.08 * i));
      featherStrand(m, arch1, 1.38, plumeC, 0.24, 0.3, 6);
      featherStrand(m, arch2, 1.05, plumeC, 0.26, 0.28, 6);
      featherStrand(m, arch3, 0.98, featherInk(tint(opts.team, 0.82)), 0.26, 0.28, 6);
      featherStrand(m, archHi, 0.88, plumeHi, 0.22, 0.24, 6);
      // Signature wispy dark/ebony tip streamers arching out past the blue crest
      m.tube(
        [
          arch1[3],
          pt(b, -9.2 - wind * 1.6, sway * 1.5 + 0.2, 8.95),
          pt(b, -11.4 - wind * 1.9, sway * 1.85 + 0.35, 7.65),
        ],
        [0.18, 0.12, 0.06],
        ebony,
        4
      );
      m.tube(
        [
          arch2[3],
          pt(b, -8.8 - wind * 1.5, sway * 1.35 - 0.45, 7.85),
          pt(b, -10.8 - wind * 1.8, sway * 1.7 - 0.65, 6.45),
        ],
        [0.16, 0.11, 0.05],
        ebony,
        4
      );
      break;
    }

    case 'sallet_plumed':
    case 'sallet': {
      // Swept Gothic steel sallet with articulated lobster tail, visor slit & gold brow band
      const isPlumed = opts.style === 'sallet_plumed';
      const salletInk = polishedSteel;
      // Lower chin bevor protecting jaw
      revolve(
        m,
        b,
        [
          [-3.2, 2.35, 2.15],
          [-2.05, 2.68, 2.38],
          [-1.05, 2.74, 2.35],
        ],
        darkSteel,
        12,
        { a0: -1.35, a1: 1.35 }
      );
      // Shadowed eye slit
      m.tube(
        [pt(b, 2.1, -1.9, 0.38), pt(b, 3.02, 0, 0.42), pt(b, 2.1, 1.9, 0.38)],
        [0.24, 0.32, 0.24],
        darkIron,
        5
      );
      // Main rounded sallet skull flaring dramatically backward into swept tail guard
      revolve(
        m,
        b,
        [
          [-1.65, 3.15, 2.9],
          [-0.4, 3.05, 2.82],
          [0.85, 3.04, 2.78],
          [2.1, 2.68, 2.48],
          [3.05, 1.82, 1.68],
          [3.52, 0.14, 0.14],
        ],
        salletInk,
        16,
        {
          deform: (x, y, z, th) => {
            const back = Math.max(0, -Math.cos(th));
            // Classic long articulated lobster-tail sweep
            const tailPush = z < 0.3 ? back * (1.85 + Math.max(0, -z) * 0.95) : back * 0.35;
            const visorStep = x > 1.4 && z < 0.9 && z > 0.05 ? 0.55 : 0;
            return [x - tailPush + visorStep, y, z - (z < -0.5 ? back * 0.35 : 0)];
          },
        }
      );
      // Articulated tail ridge step seams
      for (const rz of [-0.55, -1.15]) {
        const arc: V[] = [];
        for (let i = 0; i <= 8; i++) {
          const th = 1.65 + (i / 8) * (TAU - 3.3);
          const back = Math.max(0, -Math.cos(th));
          arc.push(pt(b, Math.cos(th) * 3.15 - back * (1.9 + Math.abs(rz) * 0.8), Math.sin(th) * 2.92, rz));
        }
        m.tube(arc, [0.16], highTier ? trimC : iron, 4);
      }
      // Low golden dorsal crest ridge & brow trim
      m.tube(
        [pt(b, 2.65, 0, 1.45), pt(b, 0.95, 0, 3.45), pt(b, -1.45, 0, 3.35), pt(b, -3.2, 0, 1.65)],
        [0.24, 0.36, 0.38, 0.2],
        highTier ? trimC : brass,
        5,
        0.4
      );
      // Gold visor brow band
      const brow: V[] = [];
      for (let i = 0; i <= 8; i++) {
        const th = -1.25 + (i / 8) * 2.5;
        brow.push(pt(b, Math.cos(th) * 3.38 + 0.15, Math.sin(th) * 2.86, 0.72));
      }
      m.tube(brow, [0.18], highTier ? paleGold : trimC, 5);
      if (isPlumed) {
        const sPos = pt(b, -2.05, 0, 2.95);
        m.rod(sPos, pt(b, -2.7, 0, 3.8), 0.34, brass, 0.44, 6);
        const cr: V[] = [
          pt(b, -2.65, 0, 3.75),
          pt(b, -3.85, sway * 0.25, 5.25),
          pt(b, -5.5 - wind * 0.65, sway * 0.65, 5.95),
          pt(b, -7.8 - wind * 1.15, sway * 1.1, 5.15),
          pt(b, -9.4 - wind * 1.4, sway * 1.3, 3.55),
        ];
        featherStrand(m, cr, 1.15, plumeC, 0.28, 0.32, 6);
        featherStrand(
          m,
          cr.map((p, i) => offLocal(b, p, -0.1, 0.38, 0.36 - i * 0.08)),
          0.78,
          plumeHi,
          0.25,
          0.25,
          5
        );
      }
      break;
    }

    case 'great_helm': {
      // Crusader cylindrical steel great helm with slightly domed crown, eye slits, breathing dots & golden cross
      revolve(
        m,
        b,
        [
          [-3.25, 3.18, 2.86],
          [-1.5, 3.1, 2.8],
          [0.8, 3.04, 2.75],
          [2.75, 2.95, 2.66],
          [3.65, 2.2, 1.98],
          [4.02, 0.14, 0.14],
        ],
        steel,
        16,
        {
          deform: (x, y, z) => [x > 0 ? x + 0.32 * (1 - Math.abs(y) / 2.8) : x, y, z],
        }
      );
      // Dark ocular vision slits on either side of nasal ridge
      for (const s of [-1, 1]) {
        m.rod(pt(b, 3.22, s * 0.35, 0.52), pt(b, 2.74, s * 1.92, 0.52), 0.24, darkIron, 0.22, 5);
        // Breathing ventilation holes on lower face
        for (let r = 0; r < 2; r++) {
          for (let c = 0; c < 3; c++) {
            const ang = s * (0.28 + c * 0.28);
            orientOrb(m, b, Math.cos(ang) * 3.38, Math.sin(ang) * 2.85, -0.88 - r * 0.65, 0.18, 0.18, 0.18, ebony, 5);
          }
        }
      }
      // Golden reinforced cross face plate
      m.rod(pt(b, 3.4, 0, -3.15), pt(b, 3.32, 0, 3.05), 0.34, trimC, 0.32, 6);
      const band: V[] = [];
      for (let i = 0; i <= 10; i++) {
        const th = -1.6 + (i / 10) * 3.2;
        const proj = Math.cos(th) > 0 ? Math.cos(th) * 3.08 + 0.34 : Math.cos(th) * 3.08;
        band.push(pt(b, proj, Math.sin(th) * 2.84, 0.18));
      }
      m.tube(band, [0.28], trimC, 5, 0.55);
      // Top & bottom rim bands
      const rimPts = (z: number, rx: number, ry: number, r: number, col: number) => {
        const pts: V[] = [];
        for (let i = 0; i <= 14; i++) {
          const th = (i / 14) * TAU;
          pts.push(pt(b, Math.cos(th) * rx + (Math.cos(th) > 0 ? 0.2 : 0), Math.sin(th) * ry, z));
        }
        m.tube(pts, [r], col, 5);
      };
      rimPts(-3.18, 3.18, 2.88, 0.24, highTier ? paleGold : brass);
      rimPts(2.75, 2.96, 2.68, highTier ? 0.28 : 0.22, highTier ? paleGold : trimC);
      if (highTier) {
        // Subtle crown trefoils around upper rim
        for (let i = 0; i < 6; i++) {
          const th = (i / 6) * TAU;
          m.orb(pt(b, Math.cos(th) * 2.98, Math.sin(th) * 2.7, 3.35), 0.36, 0.36, 0.55, paleGold, 6);
        }
      }
      break;
    }

    case 'bascinet': {
      // Pointed ogival steel bascinet + draped riveted chainmail aventail
      drawSculptedHead(m, b, opts, {
        showCranium: false,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      drawAventail(m, b, -0.55, -4.35, 2.82, 2.65, 4.15, 4.35, chainmail, 0.62, TAU - 0.62, highTier ? gold : darkMail);
      // Tall ogival pointed steel skull
      revolve(
        m,
        b,
        [
          [-0.95, 2.88, 2.68],
          [0.55, 2.96, 2.74],
          [2.0, 2.62, 2.42],
          [3.35, 1.82, 1.65],
          [4.35, 0.92, 0.84],
          [4.95, 0.1, 0.1],
        ],
        polishedSteel,
        14,
        {
          deform: (x, y, z) => [x - (z > 2.2 ? (z - 2.2) * 0.26 : 0), y, z],
        }
      );
      // Gilded brow vervelle trim around lower edge
      const verv: V[] = [];
      for (let i = 0; i <= 14; i++) {
        const th = (i / 14) * TAU;
        verv.push(pt(b, Math.cos(th) * 2.94, Math.sin(th) * 2.74, -0.82 + Math.max(0, Math.cos(th)) * 1.48));
      }
      m.tube(verv, [0.22], highTier ? paleGold : brass, 5);
      // Subtle nasal strip on higher tier
      if (highTier) {
        m.rod(pt(b, 2.98, 0, 0.85), pt(b, 3.08, 0, -0.78), 0.24, gold, 0.2, 5);
      }
      break;
    }

    case 'kettle': {
      // Broad-brimmed medieval iron-banded steel kettle hat + chinstrap
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: true,
        showEars: true,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      // Domed steel bowl
      revolve(
        m,
        b,
        [
          [0.35, 3.05, 2.86],
          [1.45, 2.92, 2.72],
          [2.58, 2.38, 2.2],
          [3.52, 1.38, 1.28],
          [3.92, 0.14, 0.14],
        ],
        steel,
        14
      );
      // Broad sloping circular brim
      revolve(
        m,
        b,
        [
          [0.52, 3.02, 2.84],
          [0.05, 4.32, 4.18],
          [-0.68, 5.45, 5.32],
          [-0.86, 5.6, 5.46],
        ],
        steel,
        18
      );
      // Crossed reinforcing iron crown straps & rim
      for (const a of [0, Math.PI * 0.5]) {
        const strap: V[] = [];
        for (let i = -4; i <= 4; i++) {
          const u = i / 4;
          const phi = u * 1.48;
          strap.push(
            pt(
              b,
              Math.cos(a) * Math.sin(phi) * 2.98,
              Math.sin(a) * Math.sin(phi) * 2.8,
              0.52 + Math.cos(phi) * 3.46
            )
          );
        }
        m.tube(strap, [0.16], highTier ? trimC : iron, 4);
      }
      const rim: V[] = [];
      for (let i = 0; i <= 18; i++) {
        const th = (i / 18) * TAU;
        rim.push(pt(b, Math.cos(th) * 5.56, Math.sin(th) * 5.42, -0.78));
      }
      m.tube(rim, [0.18], highTier ? brass : darkIron, 4);
      // Leather chinstrap
      m.tube(
        [pt(b, 0.65, -2.52, 0.05), pt(b, 1.35, -1.65, -2.45), pt(b, 1.78, 0, -3.28), pt(b, 1.35, 1.65, -2.45), pt(b, 0.65, 2.52, 0.05)],
        [0.14],
        leather,
        4
      );
      break;
    }

    case 'morion': {
      // Swept-brim late-medieval crested morion (for Hand Cannoneers)
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: true,
        showEars: false,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      // High oval steel bowl
      revolve(
        m,
        b,
        [
          [0.45, 2.88, 2.56],
          [1.65, 2.8, 2.48],
          [2.95, 2.25, 1.98],
          [3.92, 1.2, 1.05],
          [4.28, 0.14, 0.14],
        ],
        polishedSteel,
        14
      );
      // Swept boat-shaped upturned brim (high front & back, dipping over ears)
      revolve(
        m,
        b,
        [
          [0.52, 2.86, 2.55],
          [0.35, 3.85, 3.4],
          [0.18, 4.95, 4.1],
        ],
        darkSteel,
        18,
        {
          deform: (x, y, z, th, t) => {
            const c = Math.cos(th);
            const lift = (c * c * 1.95 - (1 - c * c) * 0.58) * t;
            const fore = Math.cos(th) > 0 ? 0.45 * t : -0.35 * t;
            return [x + fore, y, z + lift];
          },
        }
      );
      // Tall signature crescent dorsal comb
      const crestPts: V[] = [
        pt(b, 2.42, 0, 2.35),
        pt(b, 1.4, 0, 4.65),
        pt(b, 0, 0, 5.95),
        pt(b, -1.4, 0, 4.65),
        pt(b, -2.42, 0, 2.35),
      ];
      m.tube(crestPts, [0.22, 0.52, 0.72, 0.52, 0.22], highTier ? trimC : steel, 6, 0.28);
      // Rim & gilded brass rosettes
      const brimRim: V[] = [];
      for (let i = 0; i <= 18; i++) {
        const th = (i / 18) * TAU;
        const c = Math.cos(th);
        const lift = c * c * 1.95 - (1 - c * c) * 0.58;
        brimRim.push(pt(b, c * 4.95 + (c > 0 ? 0.45 : -0.35), Math.sin(th) * 4.1, 0.18 + lift));
      }
      m.tube(brimRim, [0.18], brass, 4);
      if (vet >= 2) {
        featherStrand(
          m,
          [pt(b, -1.1, 2.65, 1.15), pt(b, -2.6, 3.3, 3.25), pt(b, -4.4, 3.6 + sway * 0.5, 4.35)],
          0.72,
          plumeC,
          0.26
        );
      }
      break;
    }

    case 'hood_yeoman': {
      // Peaked medieval cloth archer hood with flowing liripipe tail & shoulder cowl
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      const hMain = clothInk(tint(opts.team, 0.86));
      const hShade = clothInk(tint(opts.team, 0.65));
      // Flared shoulder cowl
      drawAventail(m, b, -2.1, -4.45, 2.85, 2.65, 4.65, 4.8, hShade, 0, TAU, tint(opts.team, 1.12));
      // Sculpted hood shell covering back & crown with deep shadow brow overhang
      revolve(
        m,
        b,
        [
          [-2.35, 3.02, 2.82],
          [-0.65, 3.12, 2.9],
          [1.2, 3.06, 2.84],
          [2.75, 2.52, 2.34],
          [3.65, 1.35, 1.24],
          [4.05, 0.14, 0.14],
        ],
        hMain,
        14,
        {
          a0: 0.72,
          a1: TAU - 0.72,
          deform: (x, y, z, th) => {
            const back = Math.max(0, -Math.cos(th));
            const droop = z > 1.8 ? back * 1.9 : 0;
            return [x - droop, y, z];
          },
        }
      );
      // Forward brow lip casting dignified shadow over eyes
      m.tube(
        [
          pt(b, 1.75, -2.25, -0.35),
          pt(b, 2.52, -1.55, 1.65),
          pt(b, 3.18, 0, 2.15),
          pt(b, 2.52, 1.55, 1.65),
          pt(b, 1.75, 2.25, -0.35),
        ],
        [0.42, 0.48, 0.56, 0.48, 0.42],
        hMain,
        6
      );
      // Signature tapering liripipe tail drooping down the back
      m.tube(
        [
          pt(b, -1.4, 0, 3.25),
          pt(b, -3.75, sway * 0.2, 2.45),
          pt(b, -5.6, sway * 0.4, 0.85),
        ],
        [1.15, 0.65, 0.18],
        hShade,
        7
      );
      break;
    }

    case 'straw_hat': {
      // Wide-brimmed sunlit woven peasant straw hat with UV concentric weave
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: true,
        showEars: true,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      const strawSampler: SurfaceSampler = (_u, v) => {
        const ring = Math.sin(v * 34) > 0.25;
        return clothInk(ring ? flax : mixColor(parchment, tanLeather, 0.24));
      };
      // Broad gently conical brim
      revolve(
        m,
        b,
        [
          [1.65, 2.72, 2.56],
          [1.08, 4.45, 4.25],
          [0.35, 6.28, 6.08],
          [0.24, 6.38, 6.18],
        ],
        clothInk(flax),
        18,
        { sampler: strawSampler }
      );
      // Domed woven crown
      revolve(
        m,
        b,
        [
          [1.6, 2.78, 2.6],
          [2.75, 2.56, 2.4],
          [3.65, 1.85, 1.72],
          [4.05, 0.15, 0.15],
        ],
        clothInk(flax),
        14,
        { sampler: strawSampler }
      );
      // Team-colored cloth hatband
      const bandPts: V[] = [];
      for (let i = 0; i <= 14; i++) {
        const th = (i / 14) * TAU;
        bandPts.push(pt(b, Math.cos(th) * 2.86, Math.sin(th) * 2.68, 1.75));
      }
      m.tube(bandPts, [0.24], clothInk(tint(opts.team, 0.92)), 5);
      break;
    }

    case 'coif_female': {
      // Dignified medieval ivory linen coif & wimple framing a woman's face
      drawSculptedHead(m, b, { ...opts, woman: true }, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: false,
        fullBeard: false,
        litham: false,
      });
      const lCol = clothInk(ivory);
      const lShade = clothInk(parchment);
      // Soft shoulder-hugging wimple drape
      drawAventail(m, b, -1.9, -3.95, 2.68, 2.54, 3.65, 3.85, lShade, 0, TAU);
      // Pleated white linen cap over crown & nape
      revolve(
        m,
        b,
        [
          [-1.55, 2.72, 2.56],
          [0.35, 2.94, 2.74],
          [1.95, 2.86, 2.66],
          [3.15, 2.18, 2.02],
          [3.62, 0.25, 0.25],
        ],
        lCol,
        14,
        { a0: 0.92, a1: TAU - 0.92 }
      );
      // Soft rolled front linen bandeau
      m.tube(
        [
          pt(b, 0.65, -2.56, -0.65),
          pt(b, 1.55, -2.25, 1.45),
          pt(b, 2.28, 0, 2.52),
          pt(b, 1.55, 2.25, 1.45),
          pt(b, 0.65, 2.56, -0.65),
        ],
        [0.44, 0.46, 0.48, 0.46, 0.44],
        lCol,
        6
      );
      break;
    }

    case 'headscarf': {
      // A tied headscarf, in the wearer's own color
      drawSculptedHead(m, b, { ...opts, woman: true }, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: false,
        fullBeard: false,
        litham: false,
      });
      const lCol = opts.trim;
      const lShade = opts.trim;
      // Soft shoulder-hugging wimple drape
      drawAventail(m, b, -1.9, -3.95, 2.68, 2.54, 3.65, 3.85, lShade, 0, TAU);
      // Pleated white linen cap over crown & nape
      revolve(
        m,
        b,
        [
          [-1.55, 2.72, 2.56],
          [0.35, 2.94, 2.74],
          [1.95, 2.86, 2.66],
          [3.15, 2.18, 2.02],
          [3.62, 0.25, 0.25],
        ],
        lCol,
        14,
        { a0: 0.92, a1: TAU - 0.92 }
      );
      // Soft rolled front linen bandeau
      m.tube(
        [
          pt(b, 0.65, -2.56, -0.65),
          pt(b, 1.55, -2.25, 1.45),
          pt(b, 2.28, 0, 2.52),
          pt(b, 1.55, 2.25, 1.45),
          pt(b, 0.65, 2.56, -0.65),
        ],
        [0.44, 0.46, 0.48, 0.46, 0.44],
        lCol,
        6
      );
      break;
    }

    case 'flat_cap': {
      // The cloth cap of the coffee house
      drawSculptedHead(m, b, opts, {
        showCranium: true, showHair: true, showEars: true, showEyes: true, showBeard: !!opts.beard, fullBeard: false, litham: false,
      });
      revolve(m, b, [[1.15, 2.98, 2.84], [1.9, 3.35, 3.2], [2.7, 3.2, 3.05], [3.25, 2.2, 2.1], [3.45, 0.2, 0.2]], opts.trim, 14);
      m.orientedBox(pt(b, 3.05, 0, 1.45), b.f, b.r, b.u, 1.5, 2.6, 0.34, opts.trim);
      break;
    }

    case 'monk_tonsure': {
      // Exposed serene head with shaved crown tonsure & neat wreath of hair
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: true,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
        tonsure: true,
      });
      // Subtle lower monastic cowl edge resting at collar
      drawAventail(m, b, -3.15, -4.45, 2.42, 2.38, 3.9, 4.1, clothInk(tint(opts.team, 0.85)), 0, TAU, trimC);
      break;
    }

    case 'bare_head': {
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: true,
        showEars: true,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      break;
    }

    case 'turban_aigrette': {
      // sec_08.png: Sultanate warrior! Sculpted dark beard, cream-gold scale aventail,
      // multi-coiled blue silk turban over gilded dome, leafy gold aigrette & tall fluttering plume!
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: true,
        fullBeard: true,
        litham: false,
      });
      // Flared cream-gold woven lamellar/scale aventail (sec_08.png!)
      drawAventail(
        m,
        b,
        -0.35,
        -4.85,
        2.78,
        2.58,
        5.05,
        5.45,
        mat(mixColor(parchment, brass, 0.34), MAT_LAMELLAR),
        0.74,
        TAU - 0.74,
        brass
      );
      // Gilded peaked conical skullcap rising cleanly above turban coils
      revolve(
        m,
        b,
        [
          [2.0, 2.45, 2.32],
          [3.55, 1.88, 1.78],
          [4.82, 0.96, 0.9],
          [5.65, 0.14, 0.14],
        ],
        gold,
        14,
        { fluteAmp: 0.03, fluteFreq: 8 }
      );
      // Plump multi-coiled twisted silk team turban (sec_08.png!)
      drawTurbanCoils(m, b, opts.team, 1.05, 3.05, 2.88, 4, 1.02);
      // Ornate golden leafy front aigrette holder & tiny crimson jewel
      const aigBase = pt(b, 2.35, 0, 4.15);
      const aigTop = pt(b, 1.95, 0, 6.75);
      m.rod(aigBase, pt(b, 2.15, 0, 5.2), 0.42, gold, 0.56, 7);
      // Leafy gold side petals fanning outward
      for (const s of [-1, 1]) {
        m.tube(
          [pt(b, 2.18, s * 0.2, 4.85), pt(b, 2.08, s * 0.85, 5.85), pt(b, 1.98, s * 0.55, 6.65)],
          [0.34, 0.46, 0.22],
          paleGold,
          5,
          0.35
        );
      }
      m.orb(pt(b, 2.66, 0, 4.68), 0.34, 0.32, 0.42, mat(0xc4202a, MAT_EMISSIVE), 6);
      // Tall proud upright-swaying Sultanate feather plume rising to z ~ 12.6 (sec_08.png!)
      const plumePts: V[] = [
        aigTop,
        pt(b, 1.45, sway * 0.25, 8.65),
        pt(b, 0.85 - wind * 0.35, sway * 0.55, 10.65),
        pt(b, 0.1 - wind * 0.75, sway * 0.85, 12.25),
        pt(b, -0.8 - wind * 1.1, sway * 1.05, 13.05),
      ];
      featherStrand(m, plumePts, 1.02, plumeC, 0.24, 0.38, 6);
      featherStrand(
        m,
        plumePts.map((p) => offLocal(b, p, 0.18, 0.12, 0.1)),
        0.58,
        plumeHi,
        0.22,
        0.3,
        5
      );
      break;
    }

    case 'litham_turban': {
      // sec_34.png: Ayyubid Ghulam! Wrapped ivory litham face-cloth + blue fat coiled turban + gold peak!
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: false,
        fullBeard: false,
        litham: true,
      });
      // Golden peaked dome cap emerging from center of turban
      revolve(
        m,
        b,
        [
          [2.55, 2.38, 2.25],
          [3.95, 1.82, 1.72],
          [5.05, 0.85, 0.8],
          [5.48, 0.16, 0.16],
        ],
        gold,
        14
      );
      // Plump wide cobalt/team coiled silk turban
      drawTurbanCoils(m, b, opts.team, 1.25, 3.22, 3.04, 3, 1.12);
      // Subtle gold brow clasp jewel
      m.orb(pt(b, 3.45, 0, 2.28), 0.32, 0.42, 0.38, paleGold, 6);
      break;
    }

    case 'kulah_khud': {
      // sec_24.png: Heavy gilded fluted conical helmet, brass brow visor, nasal bar, mail aventail, spike & plume!
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: true,
        fullBeard: true,
        litham: false,
      });
      // Dark steel chainmail cheek & nape aventail
      drawAventail(m, b, 0.15, -4.35, 2.86, 2.7, 3.95, 4.18, darkMail, 0.86, TAU - 0.86, brass);
      // Conical steel-and-gold fluted dome
      revolve(
        m,
        b,
        [
          [0.55, 2.98, 2.8],
          [1.95, 2.78, 2.6],
          [3.42, 2.1, 1.94],
          [4.65, 1.12, 1.04],
          [5.25, 0.38, 0.36],
        ],
        highTier ? mixColor(steel, gold, 0.45) : steel,
        16,
        { fluteAmp: 0.04, fluteFreq: 10 }
      );
      // Broad golden brass brow band & peaked front visor brim (sec_24.png!)
      const rim: V[] = [];
      for (let i = 0; i <= 16; i++) {
        const th = (i / 16) * TAU;
        rim.push(pt(b, Math.cos(th) * 3.06, Math.sin(th) * 2.86, 0.62));
      }
      m.tube(rim, [0.24], gold, 5);
      // Projecting flat-curved brass forehead visor peak
      m.drape(
        [
          [pt(b, 2.2, -2.05, 0.68), pt(b, 2.98, -1.05, 0.64), pt(b, 3.16, 0, 0.62), pt(b, 2.98, 1.05, 0.64), pt(b, 2.2, 2.05, 0.68)],
          [pt(b, 2.65, -1.85, 0.56), pt(b, 3.55, -0.95, 0.48), pt(b, 3.82, 0, 0.45), pt(b, 3.55, 0.95, 0.48), pt(b, 2.65, 1.85, 0.56)],
        ],
        gold
      );
      // Sliding brass nasal guard bar
      m.rod(pt(b, 3.35, 0, 1.38), pt(b, 3.18, 0, -0.82), 0.2, paleGold, 0.16, 5);
      m.orb(pt(b, 3.36, 0, 1.1), 0.24, 0.34, 0.28, brass, 6);
      // Ornate gold dome finial + tall vertical steel spike (sec_24.png!)
      m.orb(pt(b, 0, 0, 5.2), 0.82, 0.82, 0.56, gold, 9);
      m.rod(pt(b, 0, 0, 5.55), pt(b, 0, 0, 8.75), 0.3, polishedSteel, 0.06, 6);
      // Side brass plume socket with crisp fluttering blue/team plume
      m.rod(pt(b, -0.65, 0, 5.05), pt(b, -1.1, 0, 6.55), 0.24, brass, 0.28, 6);
      featherStrand(
        m,
        [
          pt(b, -1.05, 0, 6.45),
          pt(b, -1.65, sway * 0.3, 7.65),
          pt(b, -2.8 - wind * 0.5, sway * 0.65, 8.15),
          pt(b, -4.1 - wind * 0.9, sway * 0.9, 7.35),
        ],
        0.78,
        plumeC,
        0.26,
        0.34,
        5
      );
      break;
    }

    case 'palace_helm': {
      // sec_41.png: Tall gleaming golden conical war helm with steel brow band & vertical blue crest!
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: true,
        fullBeard: false,
        litham: false,
      });
      // Steel/mail ear flaps & nape curtain
      drawAventail(m, b, 0.25, -4.15, 2.85, 2.68, 3.85, 4.08, chainmail, 0.9, TAU - 0.9, darkSteel);
      // Tall gleaming golden fluted conical dome
      revolve(
        m,
        b,
        [
          [0.65, 2.94, 2.75],
          [2.0, 2.72, 2.54],
          [3.65, 2.02, 1.88],
          [5.15, 1.12, 1.04],
          [6.35, 0.42, 0.38],
        ],
        gold,
        16,
        { fluteAmp: 0.03, fluteFreq: 10 }
      );
      // Dark steel riveted brow rim band with slight forehead arch
      const brow: V[] = [];
      for (let i = 0; i <= 16; i++) {
        const th = (i / 16) * TAU;
        const arch = Math.max(0, Math.cos(th)) * 0.35;
        brow.push(pt(b, Math.cos(th) * 3.04, Math.sin(th) * 2.84, 0.65 + arch));
      }
      m.tube(brow, [0.24], darkSteel, 5);
      // Vertical steel finial spear rod + signature blue triangular/vertical plume crest (sec_41.png!)
      m.orb(pt(b, 0, 0, 6.28), 0.56, 0.56, 0.42, paleGold, 8);
      m.rod(pt(b, 0, 0, 6.45), pt(b, 0, 0, 10.65), 0.16, polishedSteel, 0.06, 5);
      const crestRows: V[][] = [
        [pt(b, 0.1, 0, 7.65), pt(b, -1.35 - wind * 0.35, sway * 0.4, 7.35)],
        [pt(b, 0.1, 0, 8.95), pt(b, -1.05 - wind * 0.25, sway * 0.32, 8.85)],
        [pt(b, 0.08, 0, 10.1), pt(b, -0.58 - wind * 0.15, sway * 0.2, 9.95)],
        [pt(b, 0, 0, 10.75), pt(b, -0.08, sway * 0.1, 10.75)],
      ];
      m.drape(crestRows, plumeC);
      break;
    }

    case 'desert_hood': {
      // Sun-bleached keffiyeh headcloth sweeping to shoulders, bound by dark corded agal
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      const clothC = clothInk(ivory);
      const clothSh = clothInk(parchment);
      drawAventail(m, b, 1.45, -4.55, 2.95, 2.75, 4.75, 4.95, clothSh, 0.85, TAU - 0.85, tint(opts.team, 0.92));
      revolve(
        m,
        b,
        [
          [0.95, 2.98, 2.8],
          [2.15, 2.76, 2.58],
          [3.12, 2.02, 1.88],
          [3.65, 0.18, 0.18],
        ],
        clothC,
        14
      );
      // Dark corded agal double-ring around brow
      for (const rz of [1.45, 2.05]) {
        const agal: V[] = [];
        for (let i = 0; i <= 14; i++) {
          const th = (i / 14) * TAU;
          agal.push(pt(b, Math.cos(th) * (rz > 1.8 ? 2.86 : 3.04), Math.sin(th) * (rz > 1.8 ? 2.68 : 2.86), rz));
        }
        m.tube(agal, [0.28], vet >= 2 ? trimC : ebony, 5);
      }
      break;
    }

    case 'imam_turban': {
      // Dignified large layered scholar's ivory & team silk turban
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: true,
        fullBeard: true,
        litham: false,
      });
      revolve(
        m,
        b,
        [
          [1.6, 2.55, 2.42],
          [3.15, 2.25, 2.12],
          [4.28, 1.25, 1.18],
          [4.68, 0.18, 0.18],
        ],
        clothInk(opts.team),
        14
      );
      drawTurbanCoils(m, b, ivory, 1.05, 3.25, 3.08, 4, 1.05);
      // Subtle team-gold sash band wrapping front crest & short tail down nape
      m.tube(
        [pt(b, -1.6, 2.75, 1.35), pt(b, -2.55, 2.55, -0.45), pt(b, -3.1, 2.25, -2.65)],
        [0.42, 0.48, 0.28],
        clothInk(ivory),
        5,
        0.45
      );
      m.orb(pt(b, 3.25, 0, 2.45), 0.28, 0.45, 0.34, trimC, 6);
      break;
    }

    case 'headwrap_villager': {
      // Simple knotted cloth headwrap with subtle team-accent band & short nape tails
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: true,
        showEars: true,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      const wrapCol = clothInk(parchment);
      revolve(
        m,
        b,
        [
          [0.95, 2.95, 2.76],
          [2.1, 2.78, 2.58],
          [3.15, 1.98, 1.85],
          [3.52, 0.18, 0.18],
        ],
        wrapCol,
        14
      );
      const knotBand: V[] = [];
      for (let i = 0; i <= 14; i++) {
        const th = (i / 14) * TAU;
        knotBand.push(pt(b, Math.cos(th) * 3.02, Math.sin(th) * 2.84, 1.15));
      }
      m.tube(knotBand, [0.3], clothInk(mixColor(opts.team & 0xffffff, parchment, 0.35)), 5);
      // Small knotted tails behind head
      m.orb(pt(b, -2.95, 0, 1.05), 0.42, 0.56, 0.42, wrapCol, 6);
      for (const s of [-1, 1]) {
        m.tube(
          [pt(b, -3.05, s * 0.25, 0.95), pt(b, -3.65, s * 0.72, -0.35), pt(b, -3.9, s * 0.85, -1.65)],
          [0.32, 0.28, 0.16],
          wrapCol,
          5,
          0.5
        );
      }
      break;
    }

    case 'kevlar_helmet': {
      // Modern Turkish ballistic Kevlar helmet with subtle tactical goggles on brow
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: false,
        showEars: false,
        showEyes: true,
        showBeard: false,
        fullBeard: false,
        litham: false,
      });
      const oliveHelm = mat(0x525a3c, MAT_CLOTH);
      const strapDark = mat(0x282b24, MAT_LEATHER);
      const goggleGlass = mat(0x202830, MAT_STEEL);
      revolve(
        m,
        b,
        [
          [-0.25, 3.12, 2.96],
          [0.7, 3.18, 3.02],
          [1.85, 2.98, 2.84],
          [2.9, 2.25, 2.15],
          [3.52, 0.25, 0.25],
        ],
        oliveHelm,
        14
      );
      // Helmet band & protective tactical goggles resting on brow
      const band: V[] = [];
      for (let i = 0; i <= 14; i++) {
        const th = (i / 14) * TAU;
        band.push(pt(b, Math.cos(th) * 3.16, Math.sin(th) * 3.0, 1.35));
      }
      m.tube(band, [0.24], strapDark, 5);
      m.orientedBox(pt(b, 2.85, 0, 1.45), b.f, b.r, b.u, 0.95, 2.75, 1.15, goggleGlass);
      break;
    }

    case 'hard_hat': {
      // Modern Turkish construction worker yellow safety helmet
      drawSculptedHead(m, b, opts, {
        showCranium: true,
        showHair: true,
        showEars: true,
        showEyes: true,
        showBeard: !!opts.beard,
        fullBeard: false,
        litham: false,
      });
      const yellowHat = mat(0xf0b822, MAT_STEEL);
      revolve(
        m,
        b,
        [
          [0.75, 3.22, 3.05],
          [1.15, 3.04, 2.88],
          [2.1, 2.8, 2.68],
          [3.05, 1.95, 1.85],
          [3.52, 0.2, 0.2],
        ],
        yellowHat,
        14
      );
      // Front visor peak
      m.orientedBox(pt(b, 2.85, 0, 0.95), b.f, b.r, b.u, 1.65, 2.4, 0.32, yellowHat);
      // Center crown ridge
      m.orientedBox(pt(b, 0.2, 0, 3.32), b.f, b.r, b.u, 3.4, 0.72, 0.48, yellowHat);
      break;
    }
  }
}

// ============================================================================
// 2. Curved 3D Shields & Heraldry
// ============================================================================

function heaterHalfWidth(v: number, halfW: number): number {
  if (v >= 0.56) {
    // Upper vertical sides curving very slightly inward at top corners
    const t = (v - 0.56) / 0.44;
    return halfW * (1 - 0.04 * t * t);
  }
  // Smooth classic Gothic ogival curve tapering cleanly to lower point
  const t = v / 0.56;
  return halfW * Math.pow(Math.sin(t * Math.PI * 0.5), 0.68);
}

function kiteHalfWidth(v: number, halfW: number): number {
  if (v >= 0.74) {
    const t = (v - 0.74) / 0.26;
    return halfW * Math.sqrt(Math.max(0.02, 1 - t * t));
  }
  const t = v / 0.74;
  return halfW * Math.pow(Math.sin(t * Math.PI * 0.5), 0.78);
}

/** Draw perimeter metallic rim + thin dark backing + rear enarme grip straps on a convex shield. */
function finishShieldBack(
  m: Model,
  b: Basis,
  rimPts: V[],
  rimR: number,
  rimInk: number,
  strapSpan: number
): void {
  m.tube(rimPts, [rimR], rimInk, 6);
  // Subtle leather rear arm straps (enarmes) visible from behind/side
  for (const oy of [-strapSpan * 0.45, strapSpan * 0.45]) {
    m.tube(
      [pt(b, -0.52, oy, strapSpan * 0.65), pt(b, -1.18, oy, 0), pt(b, -0.52, oy, -strapSpan * 0.65)],
      [0.24, 0.26, 0.24],
      darkLeather,
      4,
      0.55
    );
  }
}

export function drawShield(
  m: Model,
  center: V,
  fwd: V,
  right: V,
  up: V,
  opts: ShieldOpts
): void {
  const b = shieldBasis(center, fwd, right, up);
  const sc = opts.scale ?? 1.0;
  const teamRaw = opts.team & 0xffffff;
  const teamC = clothInk(teamRaw);
  const teamDark = clothInk(tint(teamRaw, 0.72));
  const trimC = trimInk(opts.trim);
  const phase = opts.phase ?? 0;
  const sway = Math.sin(phase * TAU * 2) * 0.24;

  switch (opts.style) {
    case 'heater_bend':
    case 'heater_cross':
    case 'heater_chevron': {
      // Curved Gothic 3D heater shield (sec_51.png!)
      const halfW = 4.65 * sc;
      const height = 11.4 * sc;
      const curve = 1.65 * sc;
      const nr = 9;
      const nc = 9;
      const rows: V[][] = [];
      const backRows: V[][] = [];
      for (let r = 0; r < nr; r++) {
        const v = r / (nr - 1);
        const hw = Math.max(0.18 * sc, heaterHalfWidth(v, halfW));
        const zBase = (v - 0.56) * height;
        const row: V[] = [];
        const bRow: V[] = [];
        for (let c = 0; c < nc; c++) {
          const u = c / (nc - 1);
          const s = 2 * u - 1;
          const y = s * hw;
          // Gentle cylindrical convexity bowing toward viewer (+f)
          const x = curve * (1 - s * s) + 0.28 * sc * Math.sin(v * Math.PI) - 0.22 * sc * Math.pow(1 - v, 2);
          row.push(pt(b, x, y, zBase));
          bRow.push(pt(b, x - 0.36 * sc, y * 0.98, zBase));
        }
        rows.push(row);
        backRows.push(bRow);
      }

      // Razor-sharp procedural heraldry UV sampler
      const sampler: SurfaceSampler = (u, v) => {
        if (opts.style === 'heater_bend') {
          // Iconic white/ivory diagonal bend from upper-right to lower-left (sec_51.png!)
          const d = Math.abs(v - (0.04 + u * 0.9));
          if (d < 0.088) return clothInk(ivory);
          if (d < 0.112) return clothInk(mixColor(teamRaw, ivory, 0.28));
          // Subtle inner steel border line hugging rim
          if (u < 0.055 || u > 0.945 || v > 0.945) return teamDark;
          return teamC;
        }
        if (opts.style === 'heater_cross') {
          const cx = Math.abs(u - 0.5);
          const cy = Math.abs(v - 0.62);
          if (cx < 0.095 || cy < 0.072) return gold;
          if (cx < 0.12 || cy < 0.092) return clothInk(ivory);
          if (u < 0.055 || u > 0.945 || v > 0.945) return teamDark;
          return teamC;
        }
        // heater_chevron
        const chevY = 0.72 - Math.abs(u - 0.5) * 0.72;
        const dc = Math.abs(v - chevY);
        if (dc < 0.085) return gold;
        if (dc < 0.11) return clothInk(ivory);
        if (u < 0.055 || u > 0.945 || v > 0.945) return teamDark;
        return teamC;
      };

      m.drape(backRows, darkLeather);
      m.drape(rows, teamC, sampler);

      // Build continuous perimeter 3D metallic rim (beveled polished steel / gold!)
      const rimPts: V[] = [];
      for (let c = 0; c < nc; c++) rimPts.push(rows[nr - 1][c]);
      for (let r = nr - 2; r >= 0; r--) rimPts.push(rows[r][nc - 1]);
      for (let r = 1; r < nr; r++) rimPts.push(rows[r][0]);
      rimPts.push(rows[nr - 1][0]);

      const rimMat = opts.style === 'heater_bend' ? polishedSteel : trimC;
      finishShieldBack(m, b, rimPts, 0.36 * sc, rimMat, 2.8 * sc);
      if (opts.style === 'heater_cross') {
        m.orb(pt(b, curve + 0.44 * sc, 0, 0.06 * height), 0.65 * sc, 0.65 * sc, 0.65 * sc, paleGold, 8);
      }
      break;
    }

    case 'kite': {
      // Elongated Norman teardrop kite shield with vertical heraldic pale, boss & riveted iron rim
      const halfW = 4.25 * sc;
      const height = 16.4 * sc;
      const curve = 1.6 * sc;
      const nr = 10;
      const nc = 9;
      const rows: V[][] = [];
      const backRows: V[][] = [];
      for (let r = 0; r < nr; r++) {
        const v = r / (nr - 1);
        const hw = Math.max(0.16 * sc, kiteHalfWidth(v, halfW));
        const zBase = (v - 0.56) * height;
        const row: V[] = [];
        const bRow: V[] = [];
        for (let c = 0; c < nc; c++) {
          const u = c / (nc - 1);
          const s = 2 * u - 1;
          const x = curve * (1 - s * s);
          row.push(pt(b, x, s * hw, zBase));
          bRow.push(pt(b, x - 0.38 * sc, s * hw * 0.98, zBase));
        }
        rows.push(row);
        backRows.push(bRow);
      }
      const sampler: SurfaceSampler = (u, v) => {
        if (Math.abs(u - 0.5) < 0.085) return clothInk(ivory);
        if (Math.abs(u - 0.5) < 0.115 || Math.abs(v - 0.68) < 0.032) return trimC;
        return u < 0.5 ? teamC : teamDark;
      };
      m.drape(backRows, darkWood);
      m.drape(rows, teamC, sampler);
      const rimPts: V[] = [];
      for (let c = 0; c < nc; c++) rimPts.push(rows[nr - 1][c]);
      for (let r = nr - 2; r >= 0; r--) rimPts.push(rows[r][nc - 1]);
      for (let r = 1; r < nr; r++) rimPts.push(rows[r][0]);
      rimPts.push(rows[nr - 1][0]);
      finishShieldBack(m, b, rimPts, 0.34 * sc, steel, 3.0 * sc);
      // Prominent iron domed central boss at upper chest position
      const bossZ = 0.12 * height;
      faceDome(m, b, curve + 0.1 * sc, 0, bossZ, 1.38 * sc, 1.05 * sc, steel, 10);
      for (let i = 0; i < 4; i++) {
        const th = i * Math.PI * 0.5 + Math.PI * 0.25;
        m.orb(
          pt(b, curve + 0.16 * sc, Math.cos(th) * 1.1 * sc, bossZ + Math.sin(th) * 1.1 * sc),
          0.2 * sc,
          0.2 * sc,
          0.2 * sc,
          brass,
          5
        );
      }
      break;
    }

    case 'buckler': {
      // Round banded oak wooden buckler with iron rim & central iron umbo boss
      const rad = 3.65 * sc;
      const dome = 0.85 * sc;
      const woodSampler: SurfaceSampler = (u, v) => {
        const px = (u - 0.5) * 2;
        const py = (v - 0.5) * 2;
        if (px * px + py * py > 1.02) return -1;
        const plank = Math.abs((px * 2.5) % 1) < 0.06;
        return plank ? darkWood : oak;
      };
      // Build round disc face grid
      const nr = 7;
      const nc = 7;
      const rows: V[][] = [];
      for (let r = 0; r < nr; r++) {
        const v = r / (nr - 1);
        const py = 2 * v - 1;
        const row: V[] = [];
        for (let c = 0; c < nc; c++) {
          const u = c / (nc - 1);
          const px = 2 * u - 1;
          const d2 = Math.min(1, px * px + py * py);
          row.push(pt(b, dome * (1 - d2), px * rad, py * rad));
        }
        rows.push(row);
      }
      m.drape(rows, oak, woodSampler);
      const rim: V[] = [];
      for (let i = 0; i <= 16; i++) {
        const th = (i / 16) * TAU;
        rim.push(pt(b, 0.05 * sc, Math.cos(th) * rad, Math.sin(th) * rad));
      }
      finishShieldBack(m, b, rim, 0.34 * sc, iron, 1.8 * sc);
      faceDome(m, b, dome * 0.85, 0, 0, 1.15 * sc, 0.88 * sc, steel, 10);
      break;
    }

    case 'kalkan_gold': {
      // sec_08.png: Ornate round domed embossed brass & ivory kalkan shield
      // with concentric filigree rings, scrollwork arabesques & 4 ringed 3D bosses!
      const rad = 5.15 * sc;
      const dome = 1.75 * sc;
      const kalkanSampler: SurfaceSampler = (u, v) => {
        // u = polar theta [0..1], v = normalized radius [0..1] from center to rim
        const rho = v;
        const th = u * TAU;
        if (rho > 0.88) {
          // Outer beaded brass rim band
          return Math.sin(th * 24) > 0.2 ? paleGold : bronze;
        }
        if (rho > 0.81) return darkLeather; // deep embossed ring groove
        if (rho > 0.74) return gold; // bright inner ring
        if (rho < 0.24) {
          return rho < 0.14 ? paleGold : bronze;
        }
        // Rich ivory-parchment arabesque field embossed with golden spiral scrollwork
        const petal = Math.sin(th * 4 + rho * 11) * Math.cos(th * 8 - rho * 6);
        const scroll = Math.sin(rho * 24 + Math.cos(th * 4) * 2.2);
        if (Math.abs(scroll) < 0.26 || petal > 0.42) return gold;
        if (Math.abs(scroll) < 0.36) return bronze;
        return clothInk(mixColor(parchment, ivory, 0.45));
      };
      // Build domed polar revolve around +b.f (so u = angle, v = radius from edge to peak)
      const fb: Basis = { o: b.o, f: b.u, r: b.r, u: b.f };
      revolve(
        m,
        fb,
        [
          [dome * 1.0, 0.05, 0.05],
          [dome * 0.94, rad * 0.24, rad * 0.24],
          [dome * 0.76, rad * 0.5, rad * 0.5],
          [dome * 0.46, rad * 0.76, rad * 0.76],
          [0, rad, rad],
        ],
        gold,
        22,
        {
          // Remap v=0 at center peak to v=1 at rim
          sampler: (u, v) => kalkanSampler(u, v),
        }
      );
      // Outer golden rim ring & back straps
      const rim: V[] = [];
      for (let i = 0; i <= 20; i++) {
        const th = (i / 20) * TAU;
        rim.push(pt(b, 0.02 * sc, Math.cos(th) * rad, Math.sin(th) * rad));
      }
      finishShieldBack(m, b, rim, 0.32 * sc, bronze, 2.8 * sc);
      // Central golden sun medallion
      faceDome(m, b, dome * 0.88, 0, 0, 1.05 * sc, 0.55 * sc, paleGold, 10);
      m.tube(
        Array.from({ length: 13 }, (_, i) => {
          const th = (i / 12) * TAU;
          return pt(b, dome * 0.91, Math.cos(th) * 1.06 * sc, Math.sin(th) * 1.06 * sc);
        }),
        [0.14 * sc],
        bronze,
        4
      );
      // 4 symmetrically placed ringed 3D bosses (sec_08.png!)
      const bRad = rad * 0.46;
      const bX = dome * 0.77;
      for (let i = 0; i < 4; i++) {
        const th = i * Math.PI * 0.5 + Math.PI * 0.25;
        const by = Math.cos(th) * bRad;
        const bz = Math.sin(th) * bRad;
        faceDome(m, b, bX - 0.06 * sc, by, bz, 0.92 * sc, 0.25 * sc, bronze, 9);
        faceDome(m, b, bX + 0.08 * sc, by, bz, 0.56 * sc, 0.46 * sc, paleGold, 9);
      }
      break;
    }

    case 'adarga': {
      // sec_34.png: Authentic Saracen heart / trefoil twin-lobe olive-tan leather adarga
      // with scalloped gilded gold rim & 3 swaying team-colored silk tassels!
      const rad = 5.15 * sc;
      const dome = 1.48 * sc;
      // Authentic trefoil/heart-lobe contour: upper-left (150°), upper-right (30°),
      // lower rounded lobe (270°), top cleft (90°), matching sec_34.png!
      const lobeR = (th: number): number =>
        rad * (0.86 + 0.17 * Math.sin(th * 3) + 0.06 * Math.cos(th * 2));
      // Build exact parametric trefoil surface (revolve-like radial rings around center!)
      const rings = 5;
      const segs = 24;
      const rows: V[][] = [];
      for (let ri = 0; ri < rings; ri++) {
        const t = ri / (rings - 1); // 0 = center, 1 = perimeter
        const rr = Math.max(0.02, t);
        const row: V[] = [];
        for (let ci = 0; ci <= segs; ci++) {
          const th = (ci / segs) * TAU;
          const R = lobeR(th) * rr;
          row.push(pt(b, dome * (1 - t * t * 0.95), Math.cos(th) * R, Math.sin(th) * R));
        }
        rows.push(row);
      }
      const leatherBase = mat(mixColor(tanLeather, 0x8d7b40, 0.42), MAT_LEATHER);
      const leatherDark = mat(mixColor(darkLeather, 0x625329, 0.4), MAT_LEATHER);
      const adargaSampler: SurfaceSampler = (u, v) => {
        if (v > 0.87) return gold;
        if (v > 0.78) return leatherDark;
        // Subtle embossed leather scrollwork border
        const emboss = Math.sin(u * TAU * 6 + v * 9) > 0.55 && v > 0.3;
        return emboss ? leatherDark : leatherBase;
      };
      m.drape(rows, leatherBase, adargaSampler);
      // Gilded scalloped 3D perimeter rim hugging exact trefoil contour
      const rimPts: V[] = rows[rings - 1].slice();
      finishShieldBack(m, b, rimPts, 0.34 * sc, brass, 2.8 * sc);
      // 3 swaying team-colored silk tassels on face (triangular layout, sec_34.png!)
      const tasselAnchors: readonly (readonly [number, number])[] = [
        [0, 1.85 * sc],
        [-2.05 * sc, -0.55 * sc],
        [2.05 * sc, -0.55 * sc],
      ];
      for (let i = 0; i < tasselAnchors.length; i++) {
        const [ay, az] = tasselAnchors[i];
        const t2 = Math.min(1, Math.hypot(ay, az) / rad);
        const ax = dome * (1 - t2 * t2 * 0.95) + 0.14 * sc;
        const anchor = pt(b, ax, ay, az);
        const hangDir = unit(addV(scaleV(b.u, -1), scaleV(b.r, sway * 0.38 + (i - 1) * 0.08)));
        drawTassel(m, anchor, hangDir, 2.75 * sc, 0.78 * sc, teamC, paleGold);
      }
      break;
    }

    case 'round_heraldic': {
      // sec_17.png: Byzantine/Varangian round convex war shield: crimson quarters,
      // team cross, crisp white curved emblem motifs, studded iron rim & large domed brass boss!
      const rad = 5.0 * sc;
      const dome = 1.4 * sc;
      const heraldicSampler: SurfaceSampler = (u, v) => {
        const th = u * TAU;
        const px = Math.cos(th) * v;
        const py = Math.sin(th) * v;
        if (v > 0.9) return darkSteel;
        const ax = Math.abs(px);
        const ay = Math.abs(py);
        // Team cross dividing the shield into 4 crimson quarters
        if (ax < 0.19 || ay < 0.19) {
          if (ax < 0.145 || ay < 0.145) return teamC;
          return crimson;
        }
        // Crisp white heraldic B / firesteel-like double-loop emblem in each crimson quarter
        const qx = ax - 0.44;
        const qy = ay - 0.44;
        const dTop = Math.abs(Math.hypot(qx, qy - 0.09) - 0.1);
        const dBot = Math.abs(Math.hypot(qx, qy + 0.09) - 0.1);
        const spine = Math.abs(qx + 0.09) < 0.035 && Math.abs(qy) < 0.18;
        if (spine || (qx > -0.09 && (dTop < 0.036 || dBot < 0.036))) {
          return clothInk(ivory);
        }
        return crimson;
      };
      const fb: Basis = { o: b.o, f: b.u, r: b.r, u: b.f };
      revolve(
        m,
        fb,
        [
          [dome * 1.0, 0.05, 0.05],
          [dome * 0.85, rad * 0.35, rad * 0.35],
          [dome * 0.56, rad * 0.68, rad * 0.68],
          [0, rad, rad],
        ],
        crimson,
        22,
        { sampler: heraldicSampler }
      );
      // Studded iron/steel-grey rim
      const rim: V[] = [];
      for (let i = 0; i <= 20; i++) {
        const th = (i / 20) * TAU;
        rim.push(pt(b, 0.04 * sc, Math.cos(th) * rad, Math.sin(th) * rad));
      }
      finishShieldBack(m, b, rim, 0.38 * sc, steel, 2.8 * sc);
      for (let i = 0; i < 12; i++) {
        const th = (i / 12) * TAU;
        m.orb(pt(b, 0.38 * sc, Math.cos(th) * (rad * 0.96), Math.sin(th) * (rad * 0.96)), 0.16 * sc, 0.16 * sc, 0.16 * sc, polishedSteel, 4);
      }
      // Large prominent domed golden brass central boss & riveted flange plate
      faceDome(m, b, dome * 0.88, 0, 0, 1.55 * sc, 0.22 * sc, brass, 12);
      faceDome(m, b, dome * 0.94, 0, 0, 1.02 * sc, 0.88 * sc, gold, 12);
      for (let i = 0; i < 8; i++) {
        const th = (i / 8) * TAU;
        m.orb(pt(b, dome * 0.96, Math.cos(th) * 1.32 * sc, Math.sin(th) * 1.32 * sc), 0.15 * sc, 0.15 * sc, 0.15 * sc, paleGold, 4);
      }
      break;
    }
  }
}

// ============================================================================
// 3. Weapons & Polearms
// ============================================================================

/** Fluttering split swallowtail cloth pennant mounted to a lance or pike shaft. */
function drawPennant(
  m: Model,
  b: Basis,
  startX: number,
  length: number,
  width: number,
  teamRaw: number,
  trimC: number,
  phase: number,
  moving: boolean
): void {
  const amp = moving ? 1.15 : 0.45;
  const t = phase * TAU * 2;
  const rows: V[][] = [];
  const nr = 5;
  const nc = 6;
  for (let r = 0; r < nr; r++) {
    const v = r / (nr - 1); // 0 = bottom edge, 1 = top edge
    const s = 2 * v - 1;
    const row: V[] = [];
    for (let c = 0; c < nc; c++) {
      const u = c / (nc - 1); // 0 = attached to shaft, 1 = fluttering tail
      const wave = Math.sin(t - u * 4.2) * amp * u * 1.65;
      const hw = width * 0.5 * (1 - u * 0.35);
      // Forked swallowtail cutout at tail end
      const fork = u > 0.72 && Math.abs(s) < 0.35 ? -length * 0.16 : 0;
      row.push(pt(b, startX - u * length - fork, s * hw, wave + u * 0.45));
    }
    rows.push(row);
  }
  const teamC = clothInk(teamRaw);
  const sampler: SurfaceSampler = (u, v) => {
    if (v < 0.13 || v > 0.87) return trimC;
    if (u > 0.25 && u < 0.58 && Math.abs(v - 0.5) < 0.14) return clothInk(ivory);
    return teamC;
  };
  m.drape(rows, teamC, sampler);
}

/** Dynamic flexed bow (supports classic bow, English longbow & composite recurve bow). */
function drawBowBody(
  m: Model,
  b: Basis,
  span: number,
  depth: number,
  recurve: boolean,
  drawAmt: number,
  loaded: boolean,
  teamRaw: number,
  trimC: number,
  woodCol: number
): void {
  const flex = drawAmt * (span * 0.16);
  const segs = 12;
  const pts: V[] = [];
  const radii: number[] = [];
  let tipLocalX = -depth - flex;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const s = 2 * u - 1; // -1..+1 along b.r (vertical span axis)
    const a = Math.abs(s);
    // Natural D-bow curve + extra recurve siyah flip at outer tips
    let x = -depth * (s * s) - flex * Math.pow(a, 1.8);
    if (recurve && a > 0.72) {
      x += (a - 0.72) * 3.8 * depth * 0.42;
    }
    if (i === segs) tipLocalX = x;
    pts.push(pt(b, x, s * (span - flex * 0.28), 0));
    radii.push(a < 0.18 ? 0.54 : Math.max(0.2, 0.48 * (1 - 0.52 * a)));
  }
  m.tube(pts, radii, woodCol, 6, 0.82);
  // Leather center grip wrap & decorative horn/gold limb nocks
  m.rod(pt(b, 0, -1.65, 0), pt(b, 0, 1.65, 0), 0.58, leather, 0.58, 7);
  const topTip = pts[segs];
  const botTip = pts[0];
  m.orb(topTip, 0.26, 0.34, 0.26, recurve ? paleGold : ivory, 5);
  m.orb(botTip, 0.26, 0.34, 0.26, recurve ? paleGold : ivory, 5);
  if (recurve) {
    // Gilded brass accent cuffs near siyah bends
    m.rod(pts[2], pts[3], 0.38, trimC, 0.36, 5);
    m.rod(pts[segs - 3], pts[segs - 2], 0.38, trimC, 0.36, 5);
  }
  // Taut bowstring pulling back along -b.f by drawAmt (strictly in bow-local space!)
  const nockX = -depth - flex - drawAmt * (span * 0.62);
  const nockPt = pt(b, loaded || drawAmt > 0.05 ? Math.min(nockX, tipLocalX - 0.35) : tipLocalX - 0.18, 0, 0);
  m.rod(botTip, nockPt, 0.2, ivory, 0.2, 4);
  m.rod(nockPt, topTip, 0.2, ivory, 0.2, 4);
  // Loaded fletched arrow resting across the bow grip
  if (loaded) {
    const tipPt = pt(b, 3.2 + (1 - drawAmt) * (span * 0.58), 0, 0.35);
    const tailPt = addV(nockPt, scaleV(b.u, 0.35));
    m.rod(tailPt, tipPt, 0.34, ashWood, 0.32, 5);
    // Steel bodkin arrowhead
    m.blade([tipPt, addV(tipPt, scaleV(b.f, 2.2))], [0.56, 0.05], 0.18, b.r, polishedSteel, steel);
    // Feathered fletching vanes
    const fCol = featherInk(mixColor(teamRaw, 0xffffff, 0.45));
    for (const s of [-1, 1]) {
      m.panel(
        [
          addV(tailPt, scaleV(b.f, 0.4)),
          addV(tailPt, scaleV(b.f, 2.2)),
          addV(addV(tailPt, scaleV(b.f, 2.4)), scaleV(b.u, s * 0.55)),
          addV(addV(tailPt, scaleV(b.f, 0.25)), scaleV(b.u, s * 0.45)),
        ],
        fCol
      );
    }
  }
}

export function drawWeapon(
  m: Model,
  grip: V,
  dir: V,
  flat: V,
  opts: WeaponOpts
): void {
  const b = weaponBasis(grip, dir, flat);
  const teamRaw = opts.team & 0xffffff;
  const trimC = trimInk(opts.trim);
  const tier = opts.weaponTier ?? 1;
  const bladeCol = tier >= 2 ? damascus : polishedSteel;
  const guardCol = tier >= 2 ? gold : steel;
  const phase = opts.phase ?? 0;
  const moving = !!opts.moving;
  const draw = clamp01(opts.draw ?? 0);
  const loaded = !!opts.loaded;

  switch (opts.style) {
    case 'longsword':
    case 'arming_sword':
    case 'greatsword': {
      const isGreat = opts.style === 'greatsword';
      const isArming = opts.style === 'arming_sword';
      const gripBack = isGreat ? -5.6 : isArming ? -2.0 : -2.6;
      const len = isGreat ? 30.5 : isArming ? 17.0 : 22.8;
      const maxW = isGreat ? 1.32 : isArming ? 1.02 : 1.12;
      const gSpan = isGreat ? 4.4 : isArming ? 2.25 : 3.05;
      // Turned leather-wrapped grip & flared wheel pommel
      m.rod(pt(b, gripBack, 0, 0), pt(b, 1.35, 0, 0), isGreat ? 0.48 : 0.4, leather, 0.44, 7);
      if (isGreat) {
        // Central waist riser ring on two-handed grip
        m.orb(pt(b, -2.0, 0, 0), 0.56, 0.56, 0.56, brass, 7);
      }
      m.orb(pt(b, gripBack - 0.55, 0, 0), 0.65, 0.88, 0.48, guardCol, 8);
      m.orb(pt(b, gripBack - 0.55, 0, 0), 0.72, 0.36, 0.55, paleGold, 6);
      // Swept Gothic crossguard
      m.tube(
        [pt(b, 1.1, -gSpan, 0), pt(b, 1.6, -gSpan * 0.45, 0), pt(b, 1.65, 0, 0), pt(b, 1.6, gSpan * 0.45, 0), pt(b, 1.1, gSpan, 0)],
        [0.36, 0.32, 0.48, 0.32, 0.36],
        guardCol,
        6,
        0.7
      );
      if (isGreat) {
        // Flared parrying lugs / flukes along ricasso
        m.rod(pt(b, 5.4, -1.65, 0), pt(b, 5.4, 1.65, 0), 0.24, guardCol, 0.24, 5);
      }
      // Diamond-section forged steel blade
      const pts: V[] = [
        pt(b, 1.65, 0, 0),
        pt(b, len * 0.32, 0, 0),
        pt(b, len * 0.68, 0, 0),
        pt(b, len * 0.89, 0, 0),
        pt(b, len, 0, 0),
      ];
      m.blade(pts, [maxW, maxW * 0.88, maxW * 0.72, maxW * 0.44, 0.08], isGreat ? 0.34 : 0.3, b.r, bladeCol, polishedSteel);
      // Subtle fuller groove line on upper third
      m.rod(pt(b, 2.2, 0, 0.16), pt(b, len * 0.56, 0, 0.12), 0.14, darkSteel, 0.08, 4);
      break;
    }

    case 'club': {
      // Gnarled oak cudgel with iron-banded bulbous head & spikes
      m.rod(pt(b, -1.8, 0, 0), pt(b, 1.8, 0, 0), 0.52, leather, 0.56, 7);
      m.lathe(
        pt(b, 1.6, 0, 0),
        pt(b, 11.8, 0, 0),
        [
          [0, 0.56],
          [0.35, 0.82],
          [0.72, 1.48],
          [0.92, 1.56],
          [1, 0.3],
        ],
        walnut,
        9
      );
      for (const bx of [7.8, 10.2]) {
        m.rod(pt(b, bx, 0, 0), pt(b, bx + 0.55, 0, 0), 1.58, darkIron, 1.58, 9);
        for (let i = 0; i < 4; i++) {
          const th = i * Math.PI * 0.5 + (bx > 9 ? Math.PI * 0.25 : 0);
          const s = pt(b, bx + 0.25, Math.cos(th) * 1.45, Math.sin(th) * 1.45);
          const tip = pt(b, bx + 0.25, Math.cos(th) * 2.25, Math.sin(th) * 2.25);
          m.rod(s, tip, 0.28, steel, 0.05, 5);
        }
      }
      break;
    }

    case 'scimitar':
    case 'heavy_scimitar': {
      // sec_08.png & sec_24.png: Gleaming curved Middle-Eastern sword with golden knuckle-bow!
      const isHeavy = opts.style === 'heavy_scimitar';
      const len = isHeavy ? 21.8 : 18.6;
      const curve = isHeavy ? 5.6 : 4.2;
      // Angled ivory/leather pistol grip with golden pommel cap
      m.tube([pt(b, -2.6, 0.85, 0), pt(b, -1.0, 0.22, 0), pt(b, 1.3, 0, 0)], [0.46, 0.44, 0.42], darkLeather, 7);
      m.orb(pt(b, -2.75, 0.92, 0), 0.52, 0.58, 0.42, gold, 7);
      // Iconic bright golden brass crossguard & sweeping knuckle-bow guard (sec_08.png!)
      m.rod(pt(b, 1.45, -1.85, 0), pt(b, 1.45, 2.05, 0), 0.36, gold, 0.34, 6);
      m.tube(
        [
          pt(b, 1.45, 1.95, 0),
          pt(b, 0.65, 2.52, 0),
          pt(b, -1.35, 2.38, 0),
          pt(b, -2.65, 1.25, 0),
        ],
        [0.26, 0.28, 0.26, 0.22],
        paleGold,
        6
      );
      // Sweeping curved single-edged steel blade (flared yelman tip on heavy kilij!)
      const spine: V[] = [];
      const widths: number[] = [];
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const backBend = -curve * Math.pow(u, 1.85);
        spine.push(pt(b, 1.55 + u * (len - 1.55), backBend, 0));
        const flare = isHeavy && u > 0.58 && u < 0.88 ? 0.45 : 0;
        widths.push(u < 0.98 ? 0.96 + Math.sin(u * Math.PI) * (isHeavy ? 0.74 : 0.5) + flare : 0.08);
      }
      m.blade(spine, widths, 0.28, b.r, polishedSteel, damascus);
      break;
    }

    case 'spear':
    case 'pike':
    case 'javelin': {
      const isPike = opts.style === 'pike';
      const isJav = opts.style === 'javelin';
      const back = isPike ? -14 : isJav ? -7.5 : -10;
      const front = isPike ? 36.5 : isJav ? 14.5 : 24.5;
      const headLen = isPike ? 6.2 : isJav ? 4.2 : 6.8;
      const rad = isPike ? 0.52 : isJav ? 0.36 : 0.48;
      m.rod(pt(b, back, 0, 0), pt(b, front, 0, 0), rad, isPike ? darkWood : ashWood, rad * 0.92, 7);
      if (isJav) {
        // Leather throwing grip wrap
        m.rod(pt(b, -1.5, 0, 0), pt(b, 1.5, 0, 0), rad + 0.08, leather, rad + 0.08, 6);
      } else {
        // Iron butt ferrule & flared socket collar
        m.rod(pt(b, back - 0.6, 0, 0), pt(b, back + 1.2, 0, 0), rad + 0.08, iron, rad + 0.06, 6);
        m.rod(pt(b, front - 1.8, 0, 0), pt(b, front + 0.4, 0, 0), rad + 0.06, tier >= 2 ? gold : steel, rad + 0.16, 7);
      }
      // Leaf-shaped diamond steel head
      m.blade(
        [pt(b, front + 0.2, 0, 0), pt(b, front + headLen * 0.35, 0, 0), pt(b, front + headLen, 0, 0)],
        [rad * 0.72, isPike ? 0.88 : isJav ? 0.68 : 1.18, 0.05],
        isJav ? 0.14 : 0.22,
        b.r,
        bladeCol,
        polishedSteel
      );
      if (isPike || (opts.style === 'spear' && tier >= 2)) {
        drawPennant(m, b, front - 1.9, isPike ? 7.8 : 5.4, isPike ? 3.2 : 2.3, teamRaw, trimC, phase, moving);
      }
      break;
    }

    case 'halberd': {
      // Stout pole, spear spike, crescent steel axe head & rear armor-piercing fluke
      const top = 27.5;
      m.rod(pt(b, -11.5, 0, 0), pt(b, top, 0, 0), 0.5, ashWood, 0.46, 7);
      m.rod(pt(b, -12, 0, 0), pt(b, -10.2, 0, 0), 0.56, iron, 0.52, 6);
      m.rod(pt(b, top - 3.6, 0, 0), pt(b, top + 0.6, 0, 0), 0.56, tier >= 2 ? gold : steel, 0.62, 7);
      // Long top thrusting spike
      m.blade(
        [pt(b, top + 0.4, 0, 0), pt(b, top + 3.2, 0, 0), pt(b, top + 8.6, 0, 0)],
        [0.52, 0.68, 0.05],
        0.2,
        b.r,
        bladeCol,
        polishedSteel
      );
      // Crescent axe blade forward (+b.r)
      m.blade(
        [pt(b, top - 1.8, 0.65, 0), pt(b, top - 1.6, 2.85, 0), pt(b, top - 1.9, 4.45, 0)],
        [1.45, 2.75, 3.25],
        0.18,
        b.f,
        steel,
        polishedSteel
      );
      // Sharp curved rear armor-piercing beak (-b.r)
      m.blade(
        [pt(b, top - 1.8, -0.5, 0), pt(b, top - 2.3, -2.55, 0), pt(b, top - 3.4, -4.35, 0)],
        [0.9, 0.58, 0.06],
        0.18,
        b.f,
        darkSteel,
        steel
      );
      break;
    }

    case 'glaive': {
      // sec_41.png: Crimson-lacquered shaft, brass collar, fluttering crimson silk tassel & curved glaive blade!
      const top = 22.8;
      m.rod(pt(b, -12.5, 0, 0), pt(b, top, 0, 0), 0.48, mat(0x7c1c20, MAT_WOOD), 0.48, 7);
      m.rod(pt(b, -13.2, 0, 0), pt(b, -11.4, 0, 0), 0.54, brass, 0.5, 6);
      // Gleaming brass lotus collar socket
      m.rod(pt(b, top - 0.8, 0, 0), pt(b, top + 0.8, 0, 0), 0.72, gold, 0.86, 8);
      // Lush crimson fluttering silk tassel right beneath collar (sec_41.png!)
      const swayT = Math.sin(phase * TAU * 2) * (moving ? 0.65 : 0.28);
      const tassDir = unit(addV(scaleV(b.f, -0.82), scaleV(b.r, 0.52 + swayT * 0.25)));
      drawTassel(m, pt(b, top - 0.75, 0.55, 0), tassDir, 4.6, 1.45, featherInk(crimson), paleGold);
      // Wide curved single-edged war-glaive steel blade (sec_41.png!)
      const spine: V[] = [
        pt(b, top + 0.6, 0, 0),
        pt(b, top + 4.4, -0.25, 0),
        pt(b, top + 8.6, -0.85, 0),
        pt(b, top + 12.6, -1.65, 0),
        pt(b, top + 14.5, -2.05, 0),
      ];
      m.blade(spine, [0.82, 1.28, 1.42, 1.05, 0.12], 0.2, b.r, polishedSteel, damascus);
      break;
    }

    case 'lance': {
      // Heroic cavalry lance with conical steel vamplate guard & fluttering swallowtail pennant!
      m.rod(pt(b, -13.5, 0, 0), pt(b, 35.5, 0, 0), 0.62, darkWood, 0.28, 8);
      // Fluted hand-grip taper & conical steel vamplate shield guard
      m.rod(pt(b, -1.8, 0, 0), pt(b, 2.2, 0, 0), 0.45, leather, 0.52, 7);
      m.lathe(
        pt(b, 1.8, 0, 0),
        pt(b, 5.2, 0, 0),
        [
          [0, 2.15],
          [0.35, 1.48],
          [0.85, 0.78],
          [1, 0.62],
        ],
        polishedSteel,
        12
      );
      m.rod(pt(b, 1.75, 0, 0), pt(b, 2.15, 0, 0), 2.18, tier >= 2 ? paleGold : brass, 2.12, 12);
      // Gleaming steel lance war-tip
      m.blade(
        [pt(b, 32.5, 0, 0), pt(b, 35.5, 0, 0), pt(b, 39.2, 0, 0)],
        [0.48, 0.72, 0.05],
        0.24,
        b.r,
        bladeCol,
        polishedSteel
      );
      // Bold split swallowtail team pennant whipping gracefully behind tip
      drawPennant(m, b, 32.2, 10.2, 4.1, teamRaw, trimC, phase, moving);
      break;
    }

    case 'bow': {
      drawBowBody(m, b, 10.5, 3.3, false, draw, loaded, teamRaw, trimC, walnut);
      break;
    }
    case 'longbow': {
      drawBowBody(m, b, 14.8, 3.8, false, draw, loaded, teamRaw, trimC, oak);
      break;
    }
    case 'recurve_bow': {
      drawBowBody(m, b, 11.4, 3.6, true, draw, loaded, teamRaw, trimC, mat(mixColor(darkWood, brass, 0.28), MAT_WOOD));
      break;
    }

    case 'crossbow':
    case 'arbalest': {
      const isArb = opts.style === 'arbalest';
      // Walnut tiller stock
      m.orientedBox(pt(b, 1.8, 0, 0), b.f, b.r, b.u, 15.2, 1.05, 1.35, walnut);
      // Bottom trigger lever
      m.rod(pt(b, -1.6, 0, -0.65), pt(b, -4.4, 0, -1.25), 0.16, darkSteel, 0.14, 4);
      // Front iron foot-stirrup loop
      m.tube(
        [
          pt(b, 9.2, -0.65, 0),
          pt(b, 11.4, -0.88, 0),
          pt(b, 11.8, 0, 0),
          pt(b, 11.4, 0.88, 0),
          pt(b, 9.2, 0.65, 0),
        ],
        [0.18],
        iron,
        5
      );
      // Heavy steel/composite prod spanning horizontally across b.r
      const pSpan = isArb ? 8.2 : 6.8;
      const pPts: V[] = [];
      for (let i = 0; i <= 8; i++) {
        const s = (2 * i) / 8 - 1;
        pPts.push(pt(b, 8.95 - s * s * (isArb ? 2.1 : 1.7), s * pSpan, 0.22));
      }
      m.tube(pPts, [0.28, 0.38, 0.48, 0.54, 0.58, 0.54, 0.48, 0.38, 0.28], isArb ? polishedSteel : darkSteel, 6, 0.72);
      // Brass winding gear / nut on arbalest
      if (isArb) {
        m.orb(pt(b, -1.2, 0.78, 0.25), 0.78, 0.38, 0.78, gold, 8);
        m.rod(pt(b, -1.2, 0.88, 0.25), pt(b, -1.2, 1.85, 1.35), 0.18, brass, 0.22, 4);
      }
      // String & loaded quarrel bolt
      const nutX = loaded ? 1.0 : 6.8;
      m.rod(pPts[0], pt(b, nutX, 0, 0.72), 0.1, ivory, 0.1, 4);
      m.rod(pt(b, nutX, 0, 0.72), pPts[8], 0.1, ivory, 0.1, 4);
      if (loaded) {
        m.rod(pt(b, 1.2, 0, 0.76), pt(b, 9.8, 0, 0.76), 0.18, ashWood, 0.16, 5);
        m.blade([pt(b, 9.6, 0, 0.76), pt(b, 11.4, 0, 0.76)], [0.46, 0.05], 0.14, b.r, polishedSteel, steel);
      }
      break;
    }

    case 'hand_cannon': {
      // Banded bronze-and-iron culverin barrel on stout oak tiller stock + glowing matchcord!
      m.orientedBox(pt(b, -2.5, 0, -0.35), b.f, b.r, b.u, 11.5, 1.22, 1.48, oak);
      // Heavy bronze/iron culverin barrel
      m.lathe(
        pt(b, 1.6, 0, 0.55),
        pt(b, 13.4, 0, 0.55),
        [
          [0, 1.05],
          [0.24, 0.96],
          [0.28, 1.12],
          [0.34, 0.88],
          [0.64, 0.78],
          [0.68, 0.94],
          [0.74, 0.74],
          [0.92, 0.86],
          [0.99, 1.12],
          [1, 0.55],
        ],
        tier >= 2 ? bronze : iron,
        12
      );
      // Dark bore hollow
      m.orb(pt(b, 13.42, 0, 0.55), 0.15, 0.62, 0.62, ebony, 8);
      // Iron mounting straps clamping barrel to oak stock
      for (const sx of [3.2, 6.2]) {
        m.rod(pt(b, sx, 0, 0.05), pt(b, sx + 0.45, 0, 0.05), 1.26, darkIron, 1.26, 8);
      }
      // Coiled glowing slow-matchcord at breech touch-hole!
      m.tube(
        [pt(b, 1.8, 1.05, 0.25), pt(b, 2.4, 1.45, 0.95), pt(b, 2.8, 0.92, 1.38)],
        [0.14, 0.12, 0.14],
        darkLeather,
        4
      );
      m.orb(pt(b, 2.85, 0.88, 1.42), 0.26, 0.26, 0.26, mat(0xff841c, MAT_EMISSIVE), 6);
      break;
    }

    case 'assault_rifle': {
      // Modern Turkish matte-black assault rifle (MPT-76 silhouette)
      const polymer = mat(0x23262b, MAT_CLOTH);
      const gunmetal = mat(0x363b42, MAT_STEEL);
      // Buttstock + receiver + handguard
      m.orientedBox(pt(b, -4.4, 0, -0.15), b.f, b.r, b.u, 5.2, 0.72, 1.65, polymer);
      m.orientedBox(pt(b, 1.2, 0, 0.35), b.f, b.r, b.u, 7.6, 0.85, 1.55, gunmetal);
      m.orientedBox(pt(b, 6.2, 0, 0.4), b.f, b.r, b.u, 5.2, 0.78, 1.15, polymer);
      // Barrel & muzzle flash hider
      m.rod(pt(b, 8.6, 0, 0.45), pt(b, 13.8, 0, 0.45), 0.34, darkIron, 0.32, 7);
      m.rod(pt(b, 13.2, 0, 0.45), pt(b, 14.3, 0, 0.45), 0.44, darkSteel, 0.42, 7);
      // Curved magazine + pistol grip + optic sight
      m.orientedBox(pt(b, 2.6, 0, -1.55), b.f, b.r, b.u, 1.65, 0.58, 2.95, polymer);
      m.orientedBox(pt(b, -0.7, 0, -1.1), b.f, b.r, b.u, 1.05, 0.52, 1.85, polymer);
      m.orientedBox(pt(b, 1.4, 0, 1.48), b.f, b.r, b.u, 2.4, 0.58, 0.75, darkSteel);
      break;
    }

    case 'machine_gun': {
      // Heavy belt-fed squad machine gun (MG3 / PKM silhouette with brass ammo belt!)
      const polymer = mat(0x222529, MAT_CLOTH);
      const gunmetal = mat(0x31363d, MAT_STEEL);
      const ammoGreen = mat(0x3e4d30, MAT_STEEL);
      // Heavy stock + beefy receiver + vented shroud
      m.orientedBox(pt(b, -4.8, 0, -0.1), b.f, b.r, b.u, 5.6, 0.9, 1.95, polymer);
      m.orientedBox(pt(b, 1.6, 0, 0.45), b.f, b.r, b.u, 8.8, 1.25, 2.05, gunmetal);
      m.orientedBox(pt(b, 8.2, 0, 0.5), b.f, b.r, b.u, 6.2, 0.96, 1.25, darkSteel);
      // Heavy barrel + muzzle booster + folded bipod
      m.rod(pt(b, 11.0, 0, 0.5), pt(b, 16.4, 0, 0.5), 0.44, darkIron, 0.42, 8);
      m.rod(pt(b, 15.6, 0, 0.5), pt(b, 16.9, 0, 0.5), 0.58, darkSteel, 0.52, 8);
      // Ammo box + gleaming draped brass ammunition belt!
      m.orientedBox(pt(b, 2.2, 1.25, -1.45), b.f, b.r, b.u, 3.0, 1.85, 2.65, ammoGreen);
      m.tube(
        [pt(b, 2.2, 1.55, -0.35), pt(b, 2.4, 1.2, 0.45), pt(b, 2.2, 0.65, 0.75)],
        [0.42, 0.38, 0.36],
        brass,
        5
      );
      break;
    }

    case 'staff_cross': {
      // Polished monk's crosier/staff topped with ornate gilded flared Crusader cross
      m.rod(pt(b, -18, 0, 0), pt(b, 17.5, 0, 0), 0.46, walnut, 0.44, 7);
      m.rod(pt(b, 15.8, 0, 0), pt(b, 17.8, 0, 0), 0.68, brass, 0.78, 8);
      m.rod(pt(b, 17.5, 0, 0), pt(b, 23.8, 0, 0), 0.38, gold, 0.42, 6);
      m.rod(pt(b, 21.0, -2.65, 0), pt(b, 21.0, 2.65, 0), 0.38, gold, 0.38, 6);
      for (const [x, y] of [
        [23.9, 0],
        [21.0, -2.75],
        [21.0, 2.75],
      ]) {
        m.orb(pt(b, x, y, 0), 0.52, 0.52, 0.36, paleGold, 7);
      }
      m.orb(pt(b, 21.0, 0, 0), 0.58, 0.58, 0.45, mat(0xd4222b, MAT_EMISSIVE), 7);
      break;
    }

    case 'staff_crescent': {
      // Tall Imam/Saracen staff topped with sculpted gilded crescent moon & star orb
      m.rod(pt(b, -18, 0, 0), pt(b, 17.2, 0, 0), 0.46, walnut, 0.44, 7);
      m.rod(pt(b, 15.6, 0, 0), pt(b, 17.5, 0, 0), 0.68, gold, 0.78, 8);
      const cPts: V[] = [];
      const cRad: number[] = [];
      for (let i = 0; i <= 10; i++) {
        const th = -2.25 + (i / 10) * 4.5;
        cPts.push(pt(b, 20.4 - Math.cos(th) * 2.55, Math.sin(th) * 2.55, 0));
        cRad.push(Math.max(0.14, 0.56 * Math.cos((th / 2.45) * Math.PI * 0.5)));
      }
      m.tube(cPts, cRad, gold, 6);
      m.orb(pt(b, 21.35, 0, 0), 0.62, 0.62, 0.48, paleGold, 8);
      break;
    }

    case 'axe': {
      m.rod(pt(b, -6.5, 0, 0), pt(b, 13.5, 0, 0), 0.46, ashWood, 0.44, 7);
      m.rod(pt(b, 10.6, 0, 0), pt(b, 13.4, 0, 0), 0.68, darkIron, 0.68, 7);
      m.blade(
        [pt(b, 12.1, 0.4, 0), pt(b, 12.0, 2.35, 0), pt(b, 11.7, 3.85, 0)],
        [1.15, 2.35, 3.05],
        0.2,
        b.f,
        steel,
        polishedSteel
      );
      break;
    }

    case 'pickaxe': {
      m.rod(pt(b, -6.5, 0, 0), pt(b, 12.8, 0, 0), 0.44, oak, 0.44, 7);
      m.rod(pt(b, 11.2, 0, 0), pt(b, 13.0, 0, 0), 0.72, darkIron, 0.68, 7);
      for (const s of [-1, 1]) {
        m.tube(
          [pt(b, 12.1, 0, 0), pt(b, 11.7, s * 2.55, 0), pt(b, 10.4, s * 4.95, 0)],
          [0.54, 0.36, 0.08],
          s > 0 ? steel : iron,
          6,
          0.72
        );
      }
      break;
    }

    case 'sickle': {
      m.rod(pt(b, -2.5, 0, 0), pt(b, 2.0, 0, 0), 0.46, oak, 0.48, 7);
      m.rod(pt(b, 1.8, 0, 0), pt(b, 2.6, 0, 0), 0.56, brass, 0.5, 6);
      const pts: V[] = [];
      for (let i = 0; i <= 6; i++) {
        const th = (i / 6) * 2.35;
        pts.push(pt(b, 2.5 + Math.sin(th) * 4.35, 3.35 - Math.cos(th) * 3.35, 0));
      }
      m.blade(pts, [0.55, 0.78, 0.85, 0.78, 0.58, 0.32, 0.06], 0.14, b.r, steel, polishedSteel);
      break;
    }

    case 'hammer': {
      m.rod(pt(b, -5.5, 0, 0), pt(b, 12.0, 0, 0), 0.46, oak, 0.46, 7);
      m.orientedBox(pt(b, 11.4, 0, 0), b.f, b.r, b.u, 2.4, 5.2, 2.35, iron);
      for (const s of [-1, 1]) {
        m.orientedBox(pt(b, 11.4, s * 2.7, 0), b.f, b.r, b.u, 2.55, 0.48, 2.5, steel);
      }
      break;
    }
  }
}

// ============================================================================
// 4. Multi-Lame Pauldrons
// ============================================================================

export function drawPauldron(
  m: Model,
  shoulder: V,
  side: number,
  fwd: V,
  style: 'gothic' | 'lamellar' | 'fur_gold' | 'mail' | 'leather' | 'cloth',
  team: number,
  trim: number
): void {
  const fH = unit([fwd[0], fwd[1], 0]);
  const u: V = [0, 0, 1];
  const outDir = scaleV(unit(cross(u, fH)), side);
  const b: Basis = { o: shoulder, f: fH, r: outDir, u };
  const trimC = trimInk(trim);
  const teamC = clothInk(team);

  switch (style) {
    case 'gothic': {
      // sec_51.png: 3 overlapping articulated Gothic white-steel lames with brass bevels + gold haute-piece!
      for (let i = 0; i < 3; i++) {
        const drop = i * 1.48;
        const flare = i * 0.45;
        const rad = 2.65 + flare;
        const rows: V[][] = [];
        for (let r = 0; r < 3; r++) {
          const v = r / 2;
          const row: V[] = [];
          for (let c = 0; c < 6; c++) {
            const ang = -1.25 + (c / 5) * 2.5;
            const lx = Math.sin(ang) * rad;
            const ly = Math.cos(ang) * (rad * 0.72) * (0.45 + 0.55 * v) + 0.65;
            const lz = 1.95 - drop - v * 2.15 + (i === 0 ? Math.cos(ang) * 0.55 : 0);
            row.push(pt(b, lx, ly, lz));
          }
          rows.push(row);
        }
        m.drape(rows, i === 0 ? polishedSteel : steel);
        // Gleaming brass bevel edge tracing lower rim of each lame
        m.tube(rows[2], [0.22], i === 0 ? paleGold : trimC, 5);
        if (i === 0) {
          m.orb(pt(b, 1.55, 2.05, 0.35), 0.22, 0.22, 0.22, brass, 4);
          m.orb(pt(b, -1.55, 2.05, 0.35), 0.22, 0.22, 0.22, brass, 4);
        }
      }
      // Signature raised haute-piece neck guard fin (sec_51.png!)
      const hp: V[][] = [
        [pt(b, -1.65, 0.65, 1.65), pt(b, 0, 0.35, 1.85), pt(b, 1.55, 0.65, 1.65)],
        [pt(b, -1.45, -0.35, 3.85), pt(b, -0.1, -0.58, 4.15), pt(b, 1.25, -0.25, 3.35)],
      ];
      m.drape(hp, polishedSteel);
      m.tube(hp[1], [0.26], gold, 5);
      break;
    }

    case 'lamellar': {
      // sec_34.png: 3 stepped flared lamellar armor plates bordered with bright gold!
      for (let i = 0; i < 3; i++) {
        const drop = i * 1.68;
        const spread = 2.45 + i * 0.62;
        const rows: V[][] = [
          [pt(b, -spread * 0.78, 0.45 + i * 0.35, 1.65 - drop), pt(b, 0, 0.95 + i * 0.48, 1.9 - drop), pt(b, spread * 0.78, 0.45 + i * 0.35, 1.65 - drop)],
          [pt(b, -spread, 1.65 + i * 0.55, -0.25 - drop), pt(b, 0, 2.38 + i * 0.6, -0.1 - drop), pt(b, spread, 1.65 + i * 0.55, -0.25 - drop)],
        ];
        m.drape(rows, i === 0 ? lamellarGold : lamellarSteel);
        m.tube(rows[1], [0.24], gold, 4);
        m.rod(rows[0][0], rows[1][0], 0.22, gold, 0.2, 4);
        m.rod(rows[0][2], rows[1][2], 0.22, gold, 0.2, 4);
      }
      break;
    }

    case 'fur_gold': {
      // sec_24.png: Gilded gold spaulder plate nested beneath lush dark animal fur pelt!
      orientOrb(m, b, 0, 1.35, -0.25, 2.65, 2.45, 1.95, gold, 10);
      orientOrb(m, b, 0, 1.85, -0.75, 2.35, 2.15, 1.45, polishedSteel, 9);
      const rim: V[] = [];
      for (let i = 0; i <= 6; i++) {
        const ang = -1.25 + (i / 6) * 2.5;
        rim.push(pt(b, Math.sin(ang) * 2.65, 1.35 + Math.cos(ang) * 2.05, -1.72));
      }
      m.tube(rim, [0.24], paleGold, 5);
      // Lush tufted dark fur pelt draping over shoulder crown & collar edge
      const furPts: V[] = [
        pt(b, -2.55, -0.65, 1.65),
        pt(b, -1.8, 1.15, 1.95),
        pt(b, 0, 1.85, 2.05),
        pt(b, 1.95, 1.15, 1.85),
        pt(b, 2.65, -0.85, 1.35),
      ];
      m.tube(furPts, [1.05, 1.45, 1.55, 1.42, 1.05], furDark, 8, 0.72);
      m.tube(furPts.map((p) => plus(p, 0, 0, 0.42)), [0.75, 1.1, 1.2, 1.08, 0.72], furBrown, 6, 0.65);
      break;
    }

    case 'mail': {
      // sec_08.png: Smoothly draped chainmail shoulder cap
      orientOrb(m, b, 0, 0.95, -0.35, 2.85, 2.7, 2.35, chainmail, 10);
      const rim: V[] = [];
      for (let i = 0; i <= 6; i++) {
        const ang = -1.35 + (i / 6) * 2.7;
        rim.push(pt(b, Math.sin(ang) * 2.78, 1.1 + Math.cos(ang) * 2.35, -2.25));
      }
      m.tube(rim, [0.2], darkMail, 4);
      break;
    }

    case 'leather': {
      // 2 riveted leather cuirbouilli plates with brass studs
      orientOrb(m, b, 0, 1.05, 0.15, 2.72, 2.52, 1.75, leather, 9);
      orientOrb(m, b, 0, 1.45, -1.55, 2.48, 2.25, 1.35, tanLeather, 9);
      m.orb(pt(b, 1.65, 2.05, -0.45), 0.24, 0.24, 0.24, bronze, 5);
      m.orb(pt(b, -1.65, 2.05, -0.45), 0.24, 0.24, 0.24, bronze, 5);
      break;
    }

    case 'cloth': {
      orientOrb(m, b, 0, 0.92, 0.1, 2.68, 2.55, 2.1, teamC, 9);
      const hem: V[] = [];
      for (let i = 0; i <= 6; i++) {
        const ang = -1.3 + (i / 6) * 2.6;
        hem.push(pt(b, Math.sin(ang) * 2.62, 1.05 + Math.cos(ang) * 2.22, -1.55));
      }
      m.tube(hem, [0.22], trimC, 4);
      break;
    }
  }
}

// ============================================================================
// 5. Mirror Chest Disc (Krug)
// ============================================================================

export function drawMirrorDisc(
  m: Model,
  center: V,
  fwd: V,
  right: V,
  up: V,
  radius: number,
  starburst: boolean
): void {
  const b = shieldBasis(center, fwd, right, up);
  if (starburst) {
    // sec_24.png: Iconic 8-point gilded golden starburst krug chest frame!
    for (let i = 0; i < 8; i++) {
      const th = (i / 8) * TAU;
      const tip = pt(b, 0.18, Math.cos(th) * radius * 1.42, Math.sin(th) * radius * 1.42);
      const l = pt(b, 0.1, Math.cos(th - 0.34) * radius * 0.88, Math.sin(th - 0.34) * radius * 0.88);
      const r = pt(b, 0.1, Math.cos(th + 0.34) * radius * 0.88, Math.sin(th + 0.34) * radius * 0.88);
      const c = pt(b, 0.45, Math.cos(th) * radius * 0.72, Math.sin(th) * radius * 0.72);
      m.panel([l, tip, c], paleGold);
      m.panel([c, tip, r], gold);
    }
  }
  // Riveted golden bezel ring
  const bezel: V[] = [];
  for (let i = 0; i <= 16; i++) {
    const th = (i / 16) * TAU;
    bezel.push(pt(b, 0.22, Math.cos(th) * radius * 1.02, Math.sin(th) * radius * 1.02));
  }
  m.tube(bezel, [radius * 0.14], gold, 6);
  for (let i = 0; i < 8; i++) {
    const th = (i / 8) * TAU;
    m.orb(pt(b, 0.38, Math.cos(th) * radius * 1.02, Math.sin(th) * radius * 1.02), radius * 0.08, radius * 0.08, radius * 0.08, paleGold, 4);
  }
  // Gleaming convex mirror-steel central disc catching brilliant sky highlights
  faceDome(m, b, 0.18, 0, 0, radius * 0.92, radius * 0.34, starburst ? gold : polishedSteel, 14);
  if (starburst) {
    faceDome(m, b, 0.46, 0, 0, radius * 0.48, radius * 0.22, polishedSteel, 10);
  }
}

// ============================================================================
// 6. Flowing 3D Cape / Cloak
// ============================================================================

export function drawFlowingCape(
  m: Model,
  shoulderL: V,
  shoulderR: V,
  hip: V,
  phase: number,
  moveAmt: number,
  length: number,
  team: number,
  trim: number,
  furCollar?: boolean
): void {
  const across = sub(shoulderR, shoulderL);
  const back = unit(cross([0, 0, 1], across));
  const midShoulder = lerp(shoulderL, shoulderR, 0.5);
  const halfSpan = Math.hypot(across[0], across[1], across[2]) * 0.55;
  const rAxis = unit(across);
  const t = phase * TAU * 2;
  const teamRaw = team & 0xffffff;
  const teamC = clothInk(teamRaw);
  const trimC = trimInk(trim);

  const nr = 6;
  const nc = 7;
  const rows: V[][] = [];
  for (let r = 0; r < nr; r++) {
    const v = r / (nr - 1); // 0 = hem (bottom), 1 = shoulders (top)
    const down = 1 - v; // 0 at top -> 1 at bottom hem
    const z = midShoulder[2] - down * length;
    const width = halfSpan * (1 + down * 0.52);
    // Natural sweep behind hip & undulating S-wave wind ripple
    const baseBack = 1.6 + down * (2.6 + moveAmt * 5.2);
    const wave = Math.sin(t - down * 3.8) * (0.45 + moveAmt * 1.45) * down;
    const centerXY: V = [
      lerp(midShoulder, hip, Math.min(1, down * 0.9))[0] + back[0] * (baseBack + wave),
      lerp(midShoulder, hip, Math.min(1, down * 0.9))[1] + back[1] * (baseBack + wave),
      z,
    ];
    const row: V[] = [];
    for (let c = 0; c < nc; c++) {
      const u = c / (nc - 1);
      const s = 2 * u - 1;
      const pleat = Math.cos(s * Math.PI * 2.0) * (0.48 + down * 0.45);
      const curveEdge = -s * s * 0.95 * (1 - down * 0.55);
      row.push(
        addV(
          addV(centerXY, scaleV(rAxis, s * width)),
          scaleV(back, pleat + curveEdge)
        )
      );
    }
    rows.push(row);
  }

  const capeSampler: SurfaceSampler = (u, v) => {
    // Rich golden bottom hem border & subtle vertical side piping
    if (v < 0.095 || u < 0.055 || u > 0.945) return trimC;
    if (v < 0.13) return clothInk(tint(teamRaw, 0.72));
    // Soft shadow inside pleat troughs
    const shade = 0.85 + 0.18 * Math.cos((2 * u - 1) * Math.PI * 2.0);
    return clothInk(tint(teamRaw, shade));
  };
  m.drape(rows, teamC, capeSampler);

  // Small gilded shoulder brooches fastening cape
  m.orb(addV(shoulderL, scaleV(back, 0.5)), 0.62, 0.62, 0.48, trimC, 6);
  m.orb(addV(shoulderR, scaleV(back, 0.5)), 0.62, 0.62, 0.48, trimC, 6);

  if (furCollar) {
    // Lush dark tufted animal fur pelt collar sweeping across shoulders (sec_24.png!)
    const fPts: V[] = [];
    for (let i = 0; i <= 8; i++) {
      const s = (2 * i) / 8 - 1;
      const ang = s * 1.65;
      fPts.push([
        midShoulder[0] + back[0] * (Math.cos(ang) * 2.4 + 0.6) + rAxis[0] * (s * halfSpan * 1.15),
        midShoulder[1] + back[1] * (Math.cos(ang) * 2.4 + 0.6) + rAxis[1] * (s * halfSpan * 1.15),
        midShoulder[2] + 0.55 - Math.abs(s) * 0.45,
      ]);
    }
    m.tube(fPts, [0.92, 1.32, 1.48, 1.56, 1.58, 1.56, 1.48, 1.32, 0.92], furDark, 7, 0.76);
    m.tube(fPts.map((p) => plus(p, 0, 0, 0.45)), [0.6, 0.95, 1.15, 1.22, 1.24, 1.22, 1.15, 0.95, 0.6], furBrown, 6, 0.68);
  }
}

// ============================================================================
// 7. Draped Shoulder Mantle (sec_51.png!)
// ============================================================================

export function drawShoulderMantle(
  m: Model,
  chest: V,
  neck: V,
  team: number,
  trim: number,
  crimsonTassel?: boolean
): void {
  const b: Basis = { o: lerp(chest, neck, 0.76), f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  const teamRaw = team & 0xffffff;
  const trimC = trimInk(trim);

  // Smooth wrapped 3D cloth cowl curving over shoulders and dipping diagonally across upper chest
  const rows: V[][] = [];
  const nr = 5;
  const nc = 15;
  for (let r = 0; r < nr; r++) {
    const v = r / (nr - 1); // 0 = lower draped hem, 1 = high collar ring
    const row: V[] = [];
    for (let c = 0; c < nc; c++) {
      const th = (c / (nc - 1)) * TAU;
      const front = Math.max(0, Math.cos(th));
      const diag = Math.sin(th); // dips deeper toward right chest (+y) like sec_51.png!
      const radX = (2.65 + (1 - v) * 2.15) * (1 + front * 0.16);
      const radY = 3.15 + (1 - v) * 2.95;
      const drop = (1 - v) * (3.1 + front * 1.45 + Math.max(0, diag) * 0.85 * front);
      const foldWave = Math.sin(v * Math.PI * 2.5 + th * 2) * 0.24 * (1 - v * 0.5);
      row.push(pt(b, Math.cos(th) * (radX + foldWave), Math.sin(th) * (radY + foldWave), 1.4 - drop));
    }
    rows.push(row);
  }
  const mantleSampler: SurfaceSampler = (_u, v) => {
    if (v < 0.08) return trimC;
    const fold = 0.84 + 0.2 * Math.sin(v * 14);
    return clothInk(tint(teamRaw, fold));
  };
  m.drape(rows, clothInk(teamRaw), mantleSampler);

  if (crimsonTassel) {
    // sec_51.png: Iconic deep crimson fringed tassel hanging gracefully off the right breast!
    const clasp = pt(b, 3.65, 2.35, -0.55);
    m.orb(clasp, 0.44, 0.44, 0.36, gold, 6);
    const fan: V[][] = [
      [pt(b, 3.72, 1.85, -0.82), pt(b, 3.82, 2.35, -0.78), pt(b, 3.68, 2.85, -0.92)],
      [pt(b, 3.55, 1.35, -3.55), pt(b, 3.72, 2.18, -3.95), pt(b, 3.42, 3.05, -3.35)],
    ];
    m.drape(fan, mat(crimson & 0xffffff, MAT_FEATHER));
    // Fringed hanging crimson cord strands along the edge
    for (let i = 0; i < 4; i++) {
      const u = i / 3;
      const top = lerp(fan[0][0], fan[0][2], u);
      const bot = lerp(fan[1][0], fan[1][2], u);
      m.rod(top, plus(bot, 0, 0, -0.35 + Math.abs(u - 0.5) * 0.4), 0.22, i % 2 ? maroon : crimson, 0.14, 4);
    }
  }
}
