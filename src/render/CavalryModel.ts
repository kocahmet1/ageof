// High-Craft 3D PBR Cavalry, Warhorses, Dromedary Camels & Heroic Armored Riders.
// Replaces flat 2D ellipses with sculpted, Z-buffered, orthographic 3D mounts matching AoE IV craft.
// Coordinate system: +x forward, +y right, +z up, ground z = 0.
// Bounds fit cleanly inside ActorFrames mounted cell (w=140, top=94, h=124 at scale=2):
//   horizontal radius within ±52, vertical height z ∈ [0..76].

import type { CivId } from '../core/types';
import type { ActorPose } from './ActorPose';
import {
  Model,
  type V,
  type SurfaceSampler,
  plus,
  lerp,
  scaleV,
  addV,
  cross,
  unit,
  mat,
  tint,
  mixColor,
  MAT_CLOTH,
  MAT_IRON,
  MAT_LEATHER,
  MAT_FUR,
  MAT_FEATHER,
  steel,
  polishedSteel,
  darkSteel,
  brass,
  gold,
  paleGold,
  chainmail,
  lamellarSteel,
  lamellarGold,
  leather,
  darkLeather,
  tanLeather,
  walnut,
  black,
  ebony,
  ivory,
  crimson,
  furBrown,
  skinLight,
  skinWarm,
  skinDeep,
} from './Model';
import {
  drawHeadAndHelm,
  drawShield,
  drawWeapon,
  drawPauldron,
  drawMirrorDisc,
  drawFlowingCape,
  drawShoulderMantle,
  type HelmStyle,
  type ShieldStyle,
  type WeaponStyle,
} from './ArmorParts';

import { heroCoat, heroRider } from './HeroModel';

const TAU = Math.PI * 2;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const pulse = (phase: number, a: number, b: number, c: number, d: number): number =>
  ease((phase - a) / (b - a)) * (1 - ease((phase - c) / (d - c)));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

const clothInk = (rgb: number): number => mat(rgb & 0xffffff, MAT_CLOTH);
const leatherCoat = (rgb: number): number => mat(rgb & 0xffffff, MAT_LEATHER);
const furCoat = (rgb: number): number => mat(rgb & 0xffffff, MAT_FUR);
const featherInk = (rgb: number): number => mat(rgb & 0xffffff, MAT_FEATHER);

// Rich AoE IV coat palettes
const COAT_BAY = leatherCoat(0x8e4722);
const COAT_BAY_DARK = leatherCoat(0x643017);
const COAT_CHESTNUT = leatherCoat(0x9d532a);
const COAT_GREY = leatherCoat(0xc2bbb0);
const COAT_GREY_DARK = leatherCoat(0x8d867c);
const COAT_WHITE_GREY = leatherCoat(0xd8d2c7);
const COAT_SEAL = leatherCoat(0x523426);
const COAT_SEAL_DARK = leatherCoat(0x362018);
const COAT_DUNE = leatherCoat(0xc79a5e);
const COAT_DUNE_DARK = leatherCoat(0x997040);
const COAT_DUNE_FUR = furCoat(0xb5864c);
const COAT_IVORY_CAMEL = leatherCoat(0xddc596);
const COAT_IVORY_CAMEL_DARK = leatherCoat(0xb69c6d);
const COAT_IVORY_FUR = furCoat(0xcfb586);

const MANE_BLACK = furCoat(0x221916);
const MANE_CHESTNUT = furCoat(0x3d2215);
const MANE_GREY = furCoat(0x544d47);
const HOOF_DARK = mat(0x241d1c, MAT_IRON);
const HOOF_RIM = mat(0x4c484a, MAT_IRON);
const EYE_DARK = mat(0x140e0c, MAT_CLOTH);
const EYE_GLINT = mat(0xfff4d6, MAT_CLOTH);
const NOSTRIL_DARK = mat(0x1a100e, MAT_CLOTH);
const SOCK_IVORY = furCoat(0xe6d9bf);

// ============================================================================
// Rigid-body Space Transformer (supports crisp articulated 3D death collapse!)
// ============================================================================

interface Xform {
  pos: (p: V) => V;
  dir: (d: V) => V;
}

const IDENTITY_XFORM: Xform = {
  pos: (p) => p,
  dir: (d) => d,
};

/**
 * Roll a point around pivot (px, py, pz) sideways about X-axis and pitch slightly about Y-axis,
 * then translate vertically down onto the turf for true 3D death collapses.
 */
function makeFallXform(pivot: V, roll: number, pitch: number, shift: V): Xform {
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  const rot = (v: V): V => {
    // Pitch about Y
    const x1 = v[0] * cp + v[2] * sp;
    const y1 = v[1];
    const z1 = -v[0] * sp + v[2] * cp;
    // Roll about X (positive roll tips +y down toward ground)
    return [x1, y1 * cr - z1 * sr, y1 * sr + z1 * cr];
  };

  return {
    pos: (p) => {
      const rel: V = [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]];
      const r = rot(rel);
      return [pivot[0] + r[0] + shift[0], pivot[1] + r[1] + shift[1], Math.max(0.25, pivot[2] + r[2] + shift[2])];
    },
    dir: (d) => unit(rot(d)),
  };
}

/** Local basis-frame helper for oriented rings & ellipses. */
function makeBasis(origin: V, fwd: V, upHint: V = [0, 0, 1]): { o: V; f: V; r: V; u: V } {
  const f = unit(fwd);
  const rRaw = cross(upHint, f);
  const r = Math.hypot(rRaw[0], rRaw[1], rRaw[2]) > 0.02 ? unit(rRaw) : ([0, 1, 0] as V);
  const u = unit(cross(f, r));
  return { o: origin, f, r, u };
}

function basisPt(b: { o: V; f: V; r: V; u: V }, x: number, y: number, z: number): V {
  return [
    b.o[0] + b.f[0] * x + b.r[0] * y + b.u[0] * z,
    b.o[1] + b.f[1] * x + b.r[1] * y + b.u[1] * z,
    b.o[2] + b.f[2] * x + b.r[2] * y + b.u[2] * z,
  ];
}

// ============================================================================
// Mount Classification & Cultural Identity
// ============================================================================

interface MountSpec {
  camel: boolean;
  scout: boolean;
  lightCav: boolean;
  knight: boolean;
  cavalier: boolean;
  archer: boolean;
  heavyArcher: boolean;
  mameluke: boolean;
  eliteMameluke: boolean;
  hero: boolean;
  heavy: boolean;
  noble: boolean;
  coat: number;
  coatDark: number;
  coatFur: number;
  mane: number;
  tack: number;
  tackHi: number;
  trim: number;
  bodyZ: number;
  saddleZ: number;
  stride: number;
  stance: number;
  civ: CivId;
  armorTier: number;
  weaponTier: number;
  veterancy: number;
  skin: number;
  hair: number;
  teamRaw: number;
}

function getMountSpec(p: ActorPose): MountSpec {
  const { type } = p;
  const scout = type === 'scout_cavalry';
  const lightCav = type === 'light_cavalry';
  const knight = type === 'knight';
  const cavalier = type === 'cavalier';
  const archer = type === 'cavalry_archer' || type === 'heavy_cavalry_archer';
  const heavyArcher = type === 'heavy_cavalry_archer';
  const mameluke = type === 'mameluke' || type === 'elite_mameluke';
  const eliteMameluke = type === 'elite_mameluke';
  const hero = type === 'poyraz_alp';
  const camel = type === 'camel_rider' || type === 'heavy_camel_rider' || mameluke;
  const heavy = knight || cavalier || heavyArcher || type === 'heavy_camel_rider' || mameluke;
  const noble = cavalier || eliteMameluke;
  const armorTier = p.armorTier ?? (heavy ? 2 : 1);
  const weaponTier = p.weaponTier ?? (heavy ? 2 : 1);
  const veterancy = p.veterancy ?? 0;
  const civ = p.civ ?? (camel ? 'saracens' : 'britons');

  let coat = COAT_BAY;
  let coatDark = COAT_BAY_DARK;
  let coatFur = furBrown;
  let mane = MANE_BLACK;

  if (camel) {
    if (mameluke) {
      coat = COAT_IVORY_CAMEL;
      coatDark = COAT_IVORY_CAMEL_DARK;
      coatFur = COAT_IVORY_FUR;
    } else {
      coat = COAT_DUNE;
      coatDark = COAT_DUNE_DARK;
      coatFur = COAT_DUNE_FUR;
    }
    mane = coatFur;
  } else if (hero) {
    // A golden steppe horse with dark points.
    coat = heroCoat.coat;
    coatDark = heroCoat.dark;
    mane = MANE_BLACK;
  } else if (cavalier) {
    coat = COAT_WHITE_GREY;
    coatDark = COAT_GREY_DARK;
    mane = MANE_GREY;
  } else if (knight) {
    coat = COAT_GREY;
    coatDark = COAT_GREY_DARK;
    mane = MANE_BLACK;
  } else if (archer) {
    coat = heavyArcher ? COAT_SEAL : COAT_SEAL_DARK;
    coatDark = leatherCoat(0x281711);
    mane = MANE_BLACK;
  } else if (lightCav) {
    coat = COAT_BAY;
    coatDark = COAT_BAY_DARK;
    mane = MANE_BLACK;
  } else {
    coat = COAT_CHESTNUT;
    coatDark = COAT_BAY_DARK;
    mane = MANE_CHESTNUT;
  }

  const trim = noble || hero || veterancy >= 2 ? paleGold : heavy || camel ? gold : brass;
  const tack = camel ? leather : darkLeather;
  const tackHi = camel ? tanLeather : leather;

  // Match requested heights:
  //   Warhorse withers/back z≈25.5, saddle seat z≈28.5
  //   Dromedary hump/back z≈27.5, saddle seat z≈31
  const bodyZ = camel ? 20.6 : 18.6;
  const saddleZ = camel ? 31.0 : 28.5;

  const charging = p.tactic === 'charge';
  const stance = charging ? 0.29 : camel ? 0.33 : 0.35;
  const stride = charging ? 68 : camel ? 58 : 56;

  const skin = civ === 'saracens' ? skinDeep : p.variant === 2 ? skinWarm : skinLight;
  const hair = civ === 'saracens' ? ebony : 0x452818;
  const teamRaw = p.team & 0xffffff;

  return {
    camel,
    scout,
    lightCav,
    knight,
    cavalier,
    archer,
    heavyArcher,
    mameluke,
    eliteMameluke,
    hero,
    heavy,
    noble,
    coat,
    coatDark,
    coatFur,
    mane,
    tack,
    tackHi,
    trim,
    bodyZ,
    saddleZ,
    stride,
    stance,
    civ,
    armorTier,
    weaponTier,
    veterancy,
    skin,
    hair,
    teamRaw,
  };
}

// ============================================================================
// Small Decorative Helpers (Tassels, Flared Fringe)
// ============================================================================

function drawMiniTassel(
  m: Model,
  xf: Xform,
  anchor: V,
  dir: V,
  len: number,
  w: number,
  tasselInk: number,
  goldCol: number
): void {
  const a = xf.pos(anchor);
  const d = xf.dir(dir);
  const bead = addV(a, scaleV(d, len * 0.28));
  const end = addV(a, scaleV(d, len));
  m.rod(a, bead, Math.max(0.12, w * 0.16), goldCol, Math.max(0.12, w * 0.16), 5);
  m.orb(bead, w * 0.34, w * 0.34, w * 0.3, goldCol, 6);
  m.lathe(
    bead,
    end,
    [
      [0, w * 0.22],
      [0.35, w * 0.56],
      [0.95, w * 0.85],
      [1, 0],
    ],
    tasselInk,
    7,
    0.85
  );
}

/** Transform a polyline through an Xform for `m.tube` / `m.blade`. */
function xfPts(xf: Xform, pts: V[]): V[] {
  return pts.map((p) => xf.pos(p));
}

// ============================================================================
// 1. Sculpted 3D Anatomical Body Loft (Equine & Dromedary Camel)
// ============================================================================

function drawEquineBody(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number,
  pitchBody: number
): void {
  // Parametric seamless muscular barrel from rump (-16.2) to brisket (+16.4)
  // [x, widthRy, topDz, botDz, centerDz]
  const stations: readonly (readonly [number, number, number, number, number])[] = [
    [-16.4, 0.35, 0.4, 0.4, 2.2],
    [-15.2, 3.85, 3.1, 2.6, 2.0],
    [-12.6, 6.2, 5.2, 4.9, 1.4],
    [-9.2, 6.75, 6.0, 6.1, 0.8], // Broad muscular croup/haunches
    [-5.0, 6.15, 5.9, 6.5, 0.2], // Loin & flanks
    [0.0, 6.45, 6.0, 6.9, -0.1], // Deep barrel ribcage
    [5.2, 6.25, 6.6, 6.8, 0.2], // Withers rise behind shoulders
    [9.4, 6.05, 7.1, 6.5, 0.4], // Peak withers (z≈25.5..26.0!)
    [13.0, 5.15, 5.4, 5.4, 0.3], // Chest / shoulder front
    [15.6, 3.25, 3.0, 3.1, -0.1], // Brisket prow
    [16.6, 0.35, 0.4, 0.4, -0.3],
  ];

  const segs = 16;
  const rows: V[][] = [];
  for (const [lx, ry, topDz, botDz, cDz] of stations) {
    const pitchDz = lx * pitchBody;
    const row: V[] = [];
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * TAU;
      const sy = Math.sin(th);
      const cz = Math.cos(th);
      // Flatten underside subtly & carve mild spine contour along top ridge
      const rz = cz >= 0 ? topDz * (1 - 0.06 * Math.exp(-sy * sy * 8)) : botDz;
      const y = sy * ry + sway * (0.45 + 0.55 * (1 - Math.abs(lx) / 17));
      const z = h + cDz + pitchDz + cz * rz;
      row.push(xf.pos([lx, y, z]));
    }
    rows.push(row);
  }
  m.drape(rows, spec.coat);

  // Subtle sculpted muscled pectoral chest bulges & powerful thigh/shoulder transitions
  for (const s of [-1, 1]) {
    // Upper shoulder mass
    m.orb(xf.pos([10.0, s * 4.15 + sway * 0.6, h - 0.2 + 10 * pitchBody]), 3.5, 2.35, 4.4, spec.coat, 9);
    // Pectoral brisket breast muscle
    m.orb(xf.pos([14.0, s * 1.9 + sway * 0.4, h - 0.4 + 14 * pitchBody]), 2.6, 2.35, 3.1, spec.coat, 8);
    // Rounded muscular haunch/quarter
    m.orb(xf.pos([-10.4, s * 4.3 + sway * 0.6, h + 0.5 - 10 * pitchBody]), 4.4, 2.8, 4.7, spec.coat, 10);
  }
}

function drawCamelBody(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number,
  pitchBody: number
): void {
  // Slenderer, deeper-chested desert dromedary silhouette with seamless dorsal hump!
  const stations: readonly (readonly [number, number, number, number, number])[] = [
    [-15.6, 0.35, 0.35, 0.35, 1.4],
    [-14.2, 3.1, 2.6, 2.6, 1.0],
    [-11.2, 5.2, 4.8, 4.6, 0.8], // Lean camel hindquarters
    [-7.4, 5.75, 5.9, 5.2, 0.5], // Rising toward hump
    [-3.6, 5.9, 7.6, 5.6, 0.4], // Posterior hump flank
    [-0.2, 6.05, 8.8, 6.0, 0.3], // Prominent rounded hump peak (z≈29.7!)
    [3.4, 5.95, 7.5, 6.1, 0.3], // Anterior hump slope
    [7.4, 5.7, 5.8, 6.2, 0.2], // Deep dromedary chest
    [11.2, 4.9, 4.7, 5.6, 0.0], // Chest front
    [14.2, 3.1, 2.8, 3.2, -0.4], // Breast callosity zone
    [15.4, 0.35, 0.35, 0.35, -0.5],
  ];

  const segs = 16;
  const rows: V[][] = [];
  for (const [lx, ry, topDz, botDz, cDz] of stations) {
    const pitchDz = lx * pitchBody;
    const row: V[] = [];
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * TAU;
      const sy = Math.sin(th);
      const cz = Math.cos(th);
      // Hump tapers laterally into a proud ridge while belly stays broad & tucked
      const humpPinch = cz > 0.25 && Math.abs(lx) < 5.5 ? 1 - 0.34 * cz * Math.cos((lx / 5.5) * Math.PI * 0.5) : 1;
      const rz = cz >= 0 ? topDz : botDz;
      const y = sy * ry * humpPinch + sway * 0.6;
      const z = h + cDz + pitchDz + cz * rz;
      row.push(xf.pos([lx, y, z]));
    }
    rows.push(row);
  }
  m.drape(rows, spec.coat);

  // Woolly hump tuft crown & lean thigh/shoulder pads
  m.orb(xf.pos([-0.2, sway * 0.5, h + 7.6]), 3.9, 3.0, 2.4, spec.coatFur, 10);
  for (const s of [-1, 1]) {
    m.orb(xf.pos([9.2, s * 3.8 + sway * 0.5, h - 0.5]), 2.9, 1.9, 3.9, spec.coat, 8);
    m.orb(xf.pos([-10.2, s * 3.6 + sway * 0.5, h + 0.3]), 3.4, 2.1, 4.0, spec.coat, 8);
  }
  // Sternum chest callosity pad
  m.orb(xf.pos([10.5, sway * 0.4, h - 5.4]), 2.2, 2.1, 1.2, darkLeather, 7);
}

// ============================================================================
// 2. Arched Necks, Sculpted Heads, Bridles, Manes & Tails
// ============================================================================

function drawEquineHeadAndNeck(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number,
  pitchBody: number,
  phase: number,
  travelling: boolean,
  charging: boolean,
  wind: number,
  thrust: number,
  dying: boolean,
  fall: number
): { bitL: V; bitR: V } {
  const t = TAU * phase;
  const neckBob = dying ? -fall * 8.5 : travelling ? Math.sin(2 * t - 0.9) * (charging ? 1.85 : 1.15) : Math.sin(t + 0.35) * 0.85;
  const headYaw = dying ? 0.32 * fall : travelling ? Math.sin(t) * 0.08 : Math.sin(t * 0.5 + 0.6) * 0.22;

  const base: V = [10.4, sway * 0.7, h + 1.2 + 10.4 * pitchBody];
  const midNeck: V = [14.8 + (charging ? 1.8 : 0), sway * 0.5, h + 7.2 + neckBob * 0.55 + (charging ? -1.1 : 0.8)];
  const crest: V = [16.5 + (charging ? 2.4 : 0), sway * 0.4, h + 12.6 + neckBob * 0.8 + (charging ? -1.6 : 0.9)];
  const pollX = (charging ? 22.8 : travelling ? 20.6 : 19.6) + thrust * 1.4 - (dying ? fall * 1.5 : 0);
  const pollY = sway * 0.3 + Math.sin(headYaw) * 2.2;
  const pollZ = h + (charging ? 12.2 : 14.4) + neckBob + wind * 1.4 - thrust * 0.8 - (dying ? fall * 9.5 : 0);
  const poll: V = [pollX, pollY, pollZ];

  // Main muscular arched neck (laterally compressed elliptical tube!)
  m.tube(xfPts(xf, [base, midNeck, crest, poll]), [5.2, 4.3, 3.6, 2.75], spec.coat, 12, 0.64);
  // Subtle dorsal crest arch connecting withers cleanly to poll
  m.tube(
    xfPts(xf, [
      [8.4, sway * 0.6, h + 5.8 + 8.4 * pitchBody],
      [12.4, sway * 0.5, h + 10.5 + neckBob * 0.45],
      [15.6, sway * 0.4, h + 14.2 + neckBob * 0.72 + (charging ? -1.5 : 0)],
      [pollX - 0.6, pollY, pollZ + 1.3],
    ]),
    [2.6, 2.9, 2.4, 1.8],
    spec.coat,
    10,
    0.58
  );

  // Flowing multi-strand dynamic mane streaming off the arched crest & right neck side
  const maneStrands = spec.knight || spec.cavalier ? 5 : 6;
  for (let i = 0; i < maneStrands; i++) {
    const u = i / Math.max(1, maneStrands - 1);
    const rootX = mix(9.2, pollX - 1.2, u);
    const rootY = mix(sway * 0.6, pollY, u) + (i % 2 === 0 ? 1.1 : -0.9);
    const rootZ = mix(h + 6.8, pollZ + 1.8, u) + Math.sin(u * Math.PI) * 3.1 + neckBob * u;
    const wave = Math.sin(t * 2 - u * 3.1) * (travelling ? 1.55 : 0.42);
    const streamX = travelling ? (charging ? -5.8 : -3.8) : -1.5;
    const dropZ = travelling ? (charging ? -1.0 : -2.6) : -4.2;
    m.tube(
      xfPts(xf, [
        [rootX, rootY, rootZ],
        [rootX + streamX * 0.5, rootY + wave * 0.5 + (i % 2 === 0 ? 0.6 : -0.4), rootZ + dropZ * 0.42],
        [rootX + streamX, rootY + wave + (i % 2 === 0 ? 0.85 : -0.55), rootZ + dropZ],
      ]),
      [1.05, 0.92, 0.34],
      i === 2 && spec.cavalier ? tint(spec.mane, 1.22) : spec.mane,
      6,
      0.55
    );
  }

  // Head coordinate basis (facing forward and angled crisply downward like a noble charger!)
  const headFwdRaw: V = [Math.cos(headYaw) * 0.72, Math.sin(headYaw) * 0.72, charging ? -0.42 : -0.68];
  const hb = makeBasis(poll, headFwdRaw);
  const muzzleLen = 7.4;

  // Sculpted equine cranium, tapering bridge, jowls & muzzle
  const headPts: V[] = [
    basisPt(hb, -0.8, 0, 0.2),
    basisPt(hb, 1.6, 0, 0.05),
    basisPt(hb, 4.6, 0, -0.25),
    basisPt(hb, muzzleLen, 0, -0.55),
  ];
  m.tube(xfPts(xf, headPts), [2.65, 2.48, 1.72, 1.48], spec.coat, 12, 0.78);
  // Sculpted rounded jaw/jowl cheek muscles
  for (const s of [-1, 1]) {
    m.orb(xf.pos(basisPt(hb, 0.6, s * 1.35, -1.0)), 1.75, 0.95, 1.68, spec.coat, 8);
  }
  // Soft velvety dark muzzle pad & flared nostrils
  const muzzleTip = basisPt(hb, muzzleLen + 0.5, 0, -0.62);
  m.orb(xf.pos(muzzleTip), 1.42, 1.45, 1.28, darkLeather, 9);
  for (const s of [-1, 1]) {
    m.orb(xf.pos(basisPt(hb, muzzleLen + 0.68, s * 0.76, -0.25)), 0.34, 0.32, 0.44, NOSTRIL_DARK, 5);
  }

  // Pointed alert swiveling ears (pinned back slightly during heroic charge!)
  for (const s of [-1, 1]) {
    const earBase = basisPt(hb, -0.55, s * 1.38, 1.92);
    const earBack = charging ? -1.45 : Math.cos(t + s) * 0.45 - 0.15;
    const earTip = basisPt(hb, -0.55 + earBack, s * 1.98, 4.65);
    m.rod(xf.pos(earBase), xf.pos(earTip), 0.78, spec.coat, 0.18, 7);
    // Warm darker ear interior groove
    m.rod(xf.pos(basisPt(hb, -0.35, s * 1.42, 2.08)), xf.pos(basisPt(hb, -0.38 + earBack * 0.85, s * 1.86, 4.05)), 0.34, spec.coatDark, 0.1, 5);
  }

  // Expressive bright alert eyes
  for (const s of [-1, 1]) {
    const eyeP = basisPt(hb, 1.45, s * 1.96, 0.58);
    m.orb(xf.pos(eyeP), 0.56, 0.38, 0.46, EYE_DARK, 7);
    m.orb(xf.pos(basisPt(hb, 1.62, s * 2.15, 0.74)), 0.16, 0.12, 0.16, EYE_GLINT, 5);
  }

  // Ivory forehead blaze & nose snip on unarmored steeds (scout, light cav, horse archers)
  const armoredFace = spec.knight || spec.cavalier;
  if (!armoredFace) {
    m.tube(
      xfPts(xf, [basisPt(hb, 1.0, 0, 2.05), basisPt(hb, 3.8, 0, 1.45), basisPt(hb, 6.7, 0, 0.72)]),
      [0.62, 0.44, 0.55],
      ivory,
      6,
      0.4
    );
  }

  // Armored horse: sculpted fluted steel Chanfron face armor + articulated Criniere neck plates!
  if (armoredFace) {
    const plateCol = spec.cavalier ? polishedSteel : steel;
    const ridgeCol = spec.cavalier ? paleGold : brass;
    const rows: V[][] = [];
    const chanStations: readonly (readonly [number, number, number])[] = [
      [-0.6, 2.25, 2.35],
      [1.6, 2.38, 2.1],
      [3.9, 1.88, 1.55],
      [6.2, 1.56, 1.15],
    ];
    for (const [x, w, hz] of chanStations) {
      const row: V[] = [];
      for (let i = 0; i <= 6; i++) {
        const ang = -1.32 + (i / 6) * 2.64;
        row.push(xf.pos(basisPt(hb, x, Math.sin(ang) * w, Math.cos(ang) * hz + 0.35)));
      }
      rows.push(row);
    }
    m.drape(rows, plateCol);
    // Raised central gilded nasal ridge + brow spike rondel!
    m.tube(
      xfPts(xf, [basisPt(hb, -0.4, 0, 2.75), basisPt(hb, 1.8, 0, 2.52), basisPt(hb, 4.2, 0, 1.98), basisPt(hb, 6.3, 0, 1.48)]),
      [0.34, 0.36, 0.32, 0.28],
      ridgeCol,
      6,
      0.6
    );
    // Forehead gilded brass boss + mini spike on Cavalier!
    const browPos = basisPt(hb, 1.1, 0, 2.68);
    m.orb(xf.pos(browPos), 0.72, 0.72, 0.45, ridgeCol, 7);
    if (spec.cavalier) {
      m.rod(xf.pos(browPos), xf.pos(basisPt(hb, 1.3, 0, 4.35)), 0.28, paleGold, 0.05, 6);
    }
    // Side brass cheek rivets
    for (const s of [-1, 1]) {
      m.orb(xf.pos(basisPt(hb, 2.4, s * 2.15, 0.35)), 0.28, 0.22, 0.28, ridgeCol, 5);
    }

    // Articulated overlapping Criniere steel neck lames hugging the arched neck crest
    for (let i = 0; i < 5; i++) {
      const u = i / 4;
      const cx = mix(10.6, pollX - 1.2, u);
      const cz = mix(h + 7.2, pollZ + 1.0, u) + Math.sin(u * Math.PI) * 2.0 + neckBob * u;
      const lameRows: V[][] = [];
      for (let r = 0; r < 2; r++) {
        const dx = r * 1.45;
        const row: V[] = [];
        for (let c = 0; c <= 6; c++) {
          const ang = -1.25 + (c / 6) * 2.5;
          row.push(xf.pos([cx + dx, Math.sin(ang) * (3.15 - u * 0.75) + sway * 0.4, cz + Math.cos(ang) * (2.6 - u * 0.55) - 0.8]));
        }
        lameRows.push(row);
      }
      m.drape(lameRows, plateCol);
      m.tube(lameRows[1], [0.18], ridgeCol, 4);
    }
  } else if (spec.heavyArcher) {
    // Gilded lamellar armor shroud across the arched neck of Heavy Cavalry Archer
    const rows: V[][] = [];
    for (let r = 0; r < 4; r++) {
      const u = r / 3;
      const cx = mix(10.8, pollX - 1.8, u);
      const cz = mix(h + 5.8, pollZ - 0.2, u) + Math.sin(u * Math.PI) * 1.8 + neckBob * u;
      const row: V[] = [];
      for (let c = 0; c <= 6; c++) {
        const ang = -1.45 + (c / 6) * 2.9;
        row.push(xf.pos([cx, Math.sin(ang) * (3.5 - u * 0.8) + sway * 0.45, cz + Math.cos(ang) * (2.8 - u * 0.5) - 0.7]));
      }
      rows.push(row);
    }
    m.drape(rows, lamellarGold);
    m.tube(rows[3], [0.22], spec.trim, 5);
  }

  // Leather bridle headstall (browband, noseband, cheekstraps) & golden bit rings!
  const bitL = basisPt(hb, muzzleLen - 0.85, -1.68, -0.65);
  const bitR = basisPt(hb, muzzleLen - 0.85, 1.68, -0.65);
  // Noseband wrapping cleanly around snout
  const noseRing: V[] = [];
  for (let i = 0; i <= 8; i++) {
    const th = (i / 8) * TAU;
    noseRing.push(xf.pos(basisPt(hb, 5.2, Math.sin(th) * 1.72, Math.cos(th) * 1.38 - 0.25)));
  }
  m.tube(noseRing, [0.22], spec.tack, 5);
  // Browband + rosette
  m.tube(
    xfPts(xf, [basisPt(hb, 0.2, -2.18, 1.32), basisPt(hb, 1.25, 0, 2.28), basisPt(hb, 0.2, 2.18, 1.32)]),
    [0.24],
    spec.tack,
    5
  );
  if (!armoredFace) {
    m.orb(xf.pos(basisPt(hb, 1.3, 0, 2.34)), 0.5, 0.5, 0.34, spec.trim, 6);
  }
  for (const s of [-1, 1]) {
    const bPt = s < 0 ? bitL : bitR;
    m.rod(xf.pos(basisPt(hb, 0.2, s * 2.24, 1.22)), xf.pos(bPt), 0.24, spec.tackHi, 0.22, 5);
    m.orb(xf.pos(bPt), 0.62, 0.34, 0.62, spec.trim, 7);
    // Tiny cheek rosette at browband junction
    if (spec.lightCav || spec.heavy) {
      m.orb(xf.pos(basisPt(hb, 0.25, s * 2.32, 1.28)), 0.42, 0.22, 0.42, spec.trim, 6);
    }
  }

  return { bitL: xf.pos(bitL), bitR: xf.pos(bitR) };
}

function drawCamelHeadAndNeck(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number,
  pitchBody: number,
  phase: number,
  travelling: boolean,
  charging: boolean,
  wind: number,
  thrust: number,
  dying: boolean,
  fall: number
): { bitL: V; bitR: V } {
  const t = TAU * phase;
  const neckBob = dying ? -fall * 9.5 : travelling ? Math.sin(2 * t - 0.8) * 1.15 : Math.sin(t + 0.4) * 0.72;
  const headYaw = dying ? 0.28 * fall : travelling ? Math.sin(t) * 0.1 : Math.sin(t * 0.5 + 0.5) * 0.24;

  // Authentic deep S-curved low-dipping dromedary camel neck!
  const p0: V = [10.4, sway * 0.6, h + 0.5 + 10.4 * pitchBody];
  const p1: V = [15.4, sway * 0.5, h - 2.3 + neckBob * 0.35];
  const p2: V = [20.4, sway * 0.4, h - 1.5 + neckBob * 0.55];
  const p3: V = [23.8 + (charging ? 1.5 : 0), sway * 0.3 + Math.sin(headYaw) * 1.2, h + 4.8 + neckBob * 0.8];
  const pollX = (charging ? 27.6 : 26.2) + thrust * 1.2 - (dying ? fall * 2.0 : 0);
  const pollY = sway * 0.25 + Math.sin(headYaw) * 2.0;
  const pollZ = h + 11.4 + neckBob + wind * 0.9 - thrust * 0.5 - (dying ? fall * 11.0 : 0);
  const poll: V = [pollX, pollY, pollZ];

  m.tube(xfPts(xf, [p0, p1, p2, p3, poll]), [4.1, 3.15, 2.75, 2.52, 2.38], spec.coat, 12, 0.74);
  // Subtle woolly camel throat tuft & lower neck mane
  m.tube(
    xfPts(xf, [
      [14.2, sway * 0.5, h - 4.2],
      [18.8, sway * 0.4, h - 3.9 + neckBob * 0.4],
      [21.8, sway * 0.4, h - 1.6 + neckBob * 0.55],
    ]),
    [1.15, 1.45, 0.95],
    spec.coatFur,
    7,
    0.65
  );

  // Narrow proud camel head & elongated Roman-nosed muzzle
  const headFwd: V = [Math.cos(headYaw) * 0.94, Math.sin(headYaw) * 0.94, -0.34];
  const hb = makeBasis(poll, headFwd);
  m.tube(
    xfPts(xf, [
      basisPt(hb, -0.9, 0, 0.2),
      basisPt(hb, 2.0, 0, 0.45), // Characteristic arched Roman bridge
      basisPt(hb, 5.2, 0, -0.05),
      basisPt(hb, 7.6, 0, -0.45),
    ]),
    [2.3, 2.08, 1.45, 1.38],
    spec.coat,
    11,
    0.8
  );
  // Soft split camel upper lip / muzzle pad
  m.orb(xf.pos(basisPt(hb, 7.85, 0, -0.58)), 1.42, 1.32, 1.24, spec.coatDark, 9);
  for (const s of [-1, 1]) {
    m.orb(xf.pos(basisPt(hb, 7.95, s * 0.62, -0.1)), 0.3, 0.24, 0.22, NOSTRIL_DARK, 5);
    // Small rounded furry camel ears
    const eBase = basisPt(hb, -0.45, s * 1.42, 1.45);
    const eTip = basisPt(hb, -0.85, s * 2.08, 2.85);
    m.rod(xf.pos(eBase), xf.pos(eTip), 0.72, spec.coatFur, 0.36, 7);
    // Calm deep-set camel eyes with protective brow ridge
    m.orb(xf.pos(basisPt(hb, 1.5, s * 1.78, 0.62)), 0.52, 0.36, 0.42, EYE_DARK, 6);
    m.orb(xf.pos(basisPt(hb, 1.68, s * 1.92, 0.78)), 0.14, 0.1, 0.14, EYE_GLINT, 4);
    m.rod(xf.pos(basisPt(hb, 0.9, s * 1.65, 1.22)), xf.pos(basisPt(hb, 2.2, s * 1.58, 1.15)), 0.32, spec.coatDark, 0.24, 5);
  }

  // Heavy Camel Armored Neck Shroud (`heavy_camel_rider`!)
  if (spec.heavy && !spec.mameluke) {
    const rows: V[][] = [];
    const pts = [p0, p1, p2, p3];
    for (let r = 0; r < pts.length; r++) {
      const cPt = pts[r];
      const rad = 3.9 - r * 0.35;
      const row: V[] = [];
      for (let c = 0; c <= 6; c++) {
        const th = -1.6 + (c / 6) * 3.2;
        row.push(xf.pos([cPt[0] - Math.cos(th) * 0.5, cPt[1] + Math.sin(th) * rad * 0.85, cPt[2] + Math.cos(th) * rad]));
      }
      rows.push(row);
    }
    m.drape(rows, lamellarGold);
    m.tube(rows[3], [0.22], spec.trim, 5);
  }

  // Mameluke gilded crescent moon brow ornament + decorative braided silk throat collar!
  if (spec.mameluke) {
    const brow = basisPt(hb, 1.25, 0, 2.15);
    m.orb(xf.pos(brow), 0.56, 0.56, 0.35, paleGold, 7);
    const cPts: V[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = -2.1 + (i / 6) * 4.2;
      cPts.push(xf.pos(basisPt(hb, 1.25 + Math.cos(a) * 0.4, Math.sin(a) * 1.15, 2.85 - Math.cos(a) * 0.72)));
    }
    m.tube(cPts, [0.16, 0.26, 0.32, 0.34, 0.32, 0.26, 0.16], paleGold, 5);
  }

  // Braided brass halter & dangling crimson/team throat tassel!
  const bitL = basisPt(hb, 6.25, -1.55, -0.58);
  const bitR = basisPt(hb, 6.25, 1.55, -0.58);
  const halterRing: V[] = [];
  for (let i = 0; i <= 8; i++) {
    const th = (i / 8) * TAU;
    halterRing.push(xf.pos(basisPt(hb, 5.4, Math.sin(th) * 1.65, Math.cos(th) * 1.45 - 0.18)));
  }
  m.tube(halterRing, [0.26], spec.trim, 5);
  for (const s of [-1, 1]) {
    const bPt = s < 0 ? bitL : bitR;
    m.rod(xf.pos(basisPt(hb, 0.3, s * 1.98, 1.15)), xf.pos(bPt), 0.26, crimson, 0.24, 5);
    m.orb(xf.pos(bPt), 0.62, 0.35, 0.62, spec.trim, 7);
  }
  // Ornate silk tassel hanging beneath low curve of camel throat
  const throatAnchor: V = [19.4, sway * 0.4, h - 3.9 + neckBob * 0.5];
  drawMiniTassel(m, xf, throatAnchor, [travelling ? -0.45 : -0.05, Math.sin(t) * 0.18, -1], 3.8, 1.15, featherInk(spec.mameluke ? crimson : 0xb2362a), spec.trim);

  return { bitL: xf.pos(bitL), bitR: xf.pos(bitR) };
}

function drawTail(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number,
  phase: number,
  travelling: boolean,
  charging: boolean,
  dying: boolean
): void {
  const t = TAU * phase;
  const curl = dying ? 0.15 : travelling ? Math.sin(t - 0.7) * 0.8 : Math.sin(t) * 0.55 + Math.sin(t * 2) * 0.25;
  if (spec.camel) {
    const root: V = [-14.2, sway * 0.6, h + 1.8];
    const mid: V = [-17.8, sway * 0.4 + curl * 2.2, h - 2.6];
    const tip: V = [-18.6 - (travelling ? 2.4 : 0), sway * 0.2 + curl * 3.8, h - 8.2];
    m.tube(xfPts(xf, [root, mid, tip]), [0.78, 0.56, 0.46], spec.coatDark, 7);
    m.orb(xf.pos(tip), 1.05, 0.95, 1.85, spec.coatFur, 7);
    return;
  }

  // Lush billowing multi-strand warhorse tail!
  const liftZ = dying ? -2.0 : travelling ? (charging ? 3.8 : 2.1) : 0.0;
  const reachX = dying ? -19.5 : travelling ? (charging ? -28.0 : -24.5) : -20.6;
  const root: V = [-14.8, sway * 0.6, h + 4.4];
  const arch: V = [-18.5, sway * 0.4 + curl * 1.4, h + 4.4 + liftZ * 0.7];
  const mid: V = [mix(-18.5, reachX, 0.55), curl * 2.8, h + 0.5 + liftZ * 0.9];
  const tip: V = [reachX, curl * 4.4, h - (travelling ? (charging ? 3.0 : 5.6) : 11.4)];

  m.tube(xfPts(xf, [root, arch, mid, tip]), [1.55, 1.85, 1.72, 0.68], spec.mane, 8, 0.85);
  // 4 cascading side hair locks giving sumptuous fullness and silhouette motion
  const offsets: readonly (readonly [number, number])[] = [
    [-0.75, 0.6],
    [0.75, 0.5],
    [-0.5, -0.8],
    [0.65, -0.6],
  ];
  for (let i = 0; i < offsets.length; i++) {
    const [oy, oz] = offsets[i];
    m.tube(
      xfPts(xf, [
        plus(root, 0, oy * 0.4, oz * 0.3),
        plus(arch, 0, oy * 1.0, oz * 0.7),
        plus(mid, i * -0.45, oy * 1.45 + Math.sin(t + i) * 0.45, oz * 1.0),
        plus(tip, i * -0.65, oy * 1.65 + curl * 0.5, oz * 1.2),
      ]),
      [0.82, 1.15, 0.92, 0.28],
      i === 1 ? tint(spec.mane, 1.25) : spec.mane,
      6,
      0.65
    );
  }
}

// ============================================================================
// 3. Articulated 4-Joint Legs (Diagonal Trot / 4-Beat Gallop / Ipsilateral Camel Pace)
// ============================================================================

function drawLeg(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number,
  phase: number,
  fore: boolean,
  side: number,
  travelling: boolean,
  charging: boolean,
  dying: boolean,
  fall: number
): void {
  const { camel, knight, cavalier, stance, stride } = spec;
  // Diagonal trot for horses; ipsilateral left/right pacing for camels; 4-beat gallop during charge!
  const offset = charging
    ? (fore ? 0.36 : 0.0) + (side > 0 ? 0.14 : 0.0)
    : (side > 0 ? 0.5 : 0.0) + (fore ? 0.0 : camel ? 0.08 : 0.47);
  const u = (phase + offset) % 1;
  const reach = (stance * stride) / 2;
  const swing = Math.max(0, (u - stance) / (1 - stance));
  const lift = Math.sin(swing * Math.PI) ** 2;
  // Ground-locked linear travel during stance, matched-velocity return arc during swing
  const travel = reach - stride * u + stride * ease(swing);

  const rootX = fore ? 10.0 : -10.4;
  const rootY = side * (camel ? 3.45 : 3.85) + sway * 0.5;
  const rootZ = h + (fore ? 0.4 : 1.0);

  let footX = rootX;
  let footY = side * (camel ? 3.5 : 3.65);
  let footZ = 0.65;

  if (dying) {
    // Fold legs organically under body during collapse
    const tuckDir = fore ? -1 : 1;
    footX = rootX + tuckDir * (3.5 + fall * 5.0);
    footY = side * (3.8 + fall * 1.4);
    footZ = 0.9 + fall * 2.2;
  } else if (travelling) {
    footX = rootX + travel * (camel ? 0.88 : 0.92);
    footZ = lift * (charging ? (fore ? 9.4 : 8.4) : fore ? 7.6 : 6.8) + 0.65;
  } else {
    // Subtle natural idle rest & occasional slight pawing on near foreleg
    const paw = fore && side === 1 ? Math.max(0, Math.sin(phase * TAU - 2.2)) ** 3 * 2.4 : 0;
    footX = rootX + (fore ? 1.5 : -1.8) * side - (fore ? 0 : 1.2) + paw * 1.1;
    footZ = 0.65 + paw * 0.7;
  }

  const tuck = travelling && !dying ? lift : dying ? fall * 0.85 : 0;
  const flex = fore ? 1 : -1;

  const thigh: V = [rootX, rootY, rootZ];
  const elbow: V = [
    mix(rootX, footX, 0.28) - flex * (fore ? 1.7 : 2.9),
    side * (camel ? 3.5 : 3.75) + sway * 0.25,
    h - (camel ? 6.6 : 5.8) + tuck * 2.0,
  ];
  const knee: V = [
    mix(rootX, footX, 0.62) + flex * (1.2 + tuck * 4.4 + (dying ? fall * 4.2 : 0)),
    side * (camel ? 3.5 : 3.65),
    mix(h, footZ, 0.57) + tuck * 3.2,
  ];
  const fetlock: V = [footX - (fore ? 0.75 : 0.85), footY, footZ + (camel ? 2.5 : 2.85)];
  const hoof: V = [footX, footY, footZ];

  const isSock = !camel && !knight && !cavalier && fore === (side === 1);
  const limbMat = side < 0 && !camel ? spec.coatDark : spec.coat;
  const lowerMat = camel ? spec.coat : isSock ? SOCK_IVORY : darkLeather;

  // Muscular upper leg (thigh / shoulder) -> forearm/gaskin -> cannon -> pastern
  m.rod(xf.pos(thigh), xf.pos(elbow), camel ? 2.3 : 3.45, limbMat, camel ? 1.5 : 2.35, 9);
  m.rod(xf.pos(elbow), xf.pos(knee), camel ? 1.48 : 2.05, limbMat, camel ? 1.08 : 1.25, 8);
  m.orb(xf.pos(knee), camel ? 1.38 : 1.22, camel ? 1.28 : 1.15, camel ? 1.32 : 1.22, camel ? darkLeather : lowerMat, 7);
  m.rod(xf.pos(knee), xf.pos(fetlock), camel ? 1.12 : 1.15, lowerMat, camel ? 0.86 : 0.88, 7);
  m.rod(xf.pos(fetlock), xf.pos(hoof), camel ? 0.88 : 0.92, lowerMat, camel ? 1.22 : 1.18, 7);

  if (camel) {
    // Broad cushioned two-toed dromedary foot pad!
    const padCenter = xf.pos([footX + 0.55, footY, Math.max(0.45, footZ - 0.1)]);
    m.orb(padCenter, 2.25, 1.88, 0.98, tanLeather, 9);
    for (const ts of [-1, 1]) {
      m.orb(xf.pos([footX + 2.05, footY + ts * 0.65, Math.max(0.4, footZ - 0.2)]), 0.52, 0.42, 0.44, darkLeather, 5);
    }
  } else {
    // Heavy warhorse fetlock hair feathering
    if (knight || cavalier) {
      m.orb(xf.pos([footX - 0.8, footY, footZ + 1.8]), 1.35, 1.22, 1.32, spec.mane, 7);
    }
    // Crisp beveled dark equine hoof + steel horseshoe rim!
    const hoofTop = xf.pos([footX - 0.1, footY, footZ + 1.05]);
    const hoofBot = xf.pos([footX + 0.45, footY, Math.max(0.15, footZ - 0.62)]);
    m.lathe(hoofBot, hoofTop, [[0, 1.62], [0.22, 1.68], [0.98, 1.22], [1, 0]], HOOF_DARK, 9);
    m.rod(hoofBot, xf.pos([footX + 0.42, footY, Math.max(0.32, footZ - 0.35)]), 1.68, HOOF_RIM, 1.64, 8);
  }
}

// ============================================================================
// 4. Medieval Warhorse Armor, Draped Heraldic Caparison & Camel Barding
// ============================================================================

function drawWarhorseCaparison(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number,
  phase: number,
  travelling: boolean,
  charging: boolean
): void {
  const t = TAU * phase;
  const teamRaw = spec.teamRaw;
  const teamC = clothInk(teamRaw);
  const teamDark = clothInk(tint(teamRaw, 0.72));
  const trimC = spec.trim;

  const heraldSampler: SurfaceSampler = (u, v) => {
    // v = 0 at bottom scalloped hem, v = 1 at top back/saddle line
    if (v < 0.085) return trimC;
    if (v < 0.145) return teamDark;
    if (v < 0.19) return spec.cavalier ? gold : clothInk(ivory);
    // Subtle cultural geometric emblem centered on each flank & chest!
    if (spec.civ === 'britons') {
      const cx = Math.abs(u - 0.5);
      const cy = Math.abs(v - 0.52);
      if ((cx < 0.055 && cy < 0.24) || (cy < 0.07 && cx < 0.16)) return spec.cavalier ? paleGold : clothInk(ivory);
    } else {
      // Saracen vertical border & glowing diamond medallion
      const d = Math.abs(u - 0.5) * 1.4 + Math.abs(v - 0.52);
      if (d < 0.18 && d > 0.1) return gold;
      if (d <= 0.1) return crimson;
    }
    const fold = 0.88 + 0.16 * Math.sin(u * Math.PI * 6);
    return clothInk(tint(teamRaw, fold));
  };

  // 1) Front Draped Breast Apron (Peytral) wrapping chest & shoulders
  const chestRows: V[][] = [];
  const nrC = 6;
  const ncC = 13;
  for (let r = 0; r < nrC; r++) {
    const v = r / (nrC - 1); // 0 = hem, 1 = upper chest collar
    const zBase = h - 7.8 + v * 12.6;
    const scallop = r === 0 ? -0.95 : 0;
    const billow = (1 - v) * (travelling ? (charging ? 1.8 : 0.9) * Math.sin(t * 2) + 0.6 : 0.25);
    const row: V[] = [];
    for (let c = 0; c < ncC; c++) {
      const u = c / (ncC - 1);
      const ang = -1.62 + u * 3.24; // sweeps cleanly around brisket from left to right flank
      const x = 9.2 + Math.cos(ang) * (8.1 + billow * 0.45) - (1 - v) * 0.6;
      const y = Math.sin(ang) * (6.95 + (1 - v) * 0.65) + sway * 0.5;
      const notch = r === 0 ? Math.abs(Math.sin(u * Math.PI * 5)) * scallop : 0;
      row.push(xf.pos([x, y, zBase + notch]));
    }
    chestRows.push(row);
  }
  m.drape(chestRows, teamC, heraldSampler);

  // Scalloped gold-fringed tassels along front hem
  for (let i = 1; i < ncC - 1; i += 2) {
    const p = chestRows[0][i];
    m.orb(p, 0.42, 0.42, 0.58, trimC, 5);
  }

  // On Cavalier: gleaming Gothic steel peytral chest plates over upper chest caparison!
  if (spec.cavalier) {
    const plateRows: V[][] = [];
    for (let r = 0; r < 3; r++) {
      const v = r / 2;
      const z = h + 0.2 + v * 4.4;
      const row: V[] = [];
      for (let c = 0; c < 9; c++) {
        const ang = -1.3 + (c / 8) * 2.6;
        row.push(xf.pos([9.6 + Math.cos(ang) * 8.2, Math.sin(ang) * 7.25 + sway * 0.5, z]));
      }
      plateRows.push(row);
    }
    m.drape(plateRows, polishedSteel);
    m.tube(plateRows[0], [0.24], paleGold, 5);
    m.tube(plateRows[2], [0.24], paleGold, 5);
  }

  // Gleaming golden chest medallion boss on front brisket
  m.orb(xf.pos([17.5, sway * 0.4, h + 1.0]), 1.48, 1.48, 1.65, spec.trim, 9);
  m.orb(xf.pos([18.2, sway * 0.4, h + 1.0]), 0.72, 0.72, 0.78, paleGold, 7);

  // 2) Full Flank & Croup Caparison draping smoothly over hindquarters down both sides!
  for (const side of [-1, 1]) {
    const rows: V[][] = [];
    const nr = 6;
    const nc = 10;
    for (let r = 0; r < nr; r++) {
      const v = r / (nr - 1); // 0 = hem, 1 = spine/saddle ridge
      const zBase = h - 7.8 + v * 14.0;
      const row: V[] = [];
      for (let c = 0; c < nc; c++) {
        const u = c / (nc - 1); // 0 = tail/croup, 1 = front girth
        const x = mix(-15.2, 8.8, u) - (1 - v) * (travelling ? 1.4 : 0.3);
        // Curve inward cleanly toward rear croup edge
        const croupCurve = u < 0.28 ? Math.sin(((u / 0.28) * Math.PI) / 2) : 1.0;
        const flareY = (2.1 + (1 - v) * 4.8) * (0.45 + 0.55 * croupCurve) + (r === 0 ? 0.4 : 0);
        const wave = (1 - v) * (travelling ? Math.sin(t * 2 - u * 4.0) * (charging ? 1.3 : 0.85) : Math.sin(t + u * 2) * 0.2);
        const scallop = r === 0 ? -Math.abs(Math.sin(u * Math.PI * 5)) * 1.15 : 0;
        row.push(xf.pos([x + (r === 0 && travelling ? -0.9 : 0), side * (flareY + wave * 0.45) + sway * 0.45, zBase + scallop + (v > 0.75 ? (1 - croupCurve) * -0.9 : 0)]));
      }
      rows.push(row);
    }
    m.drape(rows, teamC, heraldSampler);

    // Gilded brass hem trim tube & subtle corner tassels
    m.tube(rows[0], [0.28], trimC, 5);
    m.orb(rows[0][1], 0.45, 0.45, 0.65, paleGold, 5);
    m.orb(rows[0][nc - 2], 0.45, 0.45, 0.65, paleGold, 5);
  }
  // Smooth croup cap wrapping behind cantle over tailbone so rear view has zero gaps!
  const croupRows: V[][] = [];
  for (let r = 0; r < 5; r++) {
    const v = r / 4;
    const row: V[] = [];
    for (let c = 0; c < 9; c++) {
      const ang = Math.PI + (c / 8 - 0.5) * 2.1; // sweeps across rear haunch (-x)
      row.push(xf.pos([-9.2 + Math.cos(ang) * (7.2 + (1 - v) * 0.9), Math.sin(ang) * (6.2 + (1 - v) * 1.1) + sway * 0.45, h - 5.2 + v * 11.4]));
    }
    croupRows.push(row);
  }
  m.drape(croupRows, teamC, heraldSampler);
  m.tube(croupRows[0], [0.28], trimC, 5);
  if (spec.cavalier) {
    // Gleaming crupper steel band accentuating Cavalier's rear armor
    m.tube(croupRows[2], [0.34], polishedSteel, 6);
    m.orb(xf.pos([-16.4, sway * 0.45, h + 1.8]), 0.95, 0.95, 0.95, paleGold, 7);
  }
}

function drawCamelBarding(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number,
  phase: number,
  travelling: boolean
): void {
  const t = TAU * phase;
  const teamRaw = spec.teamRaw;
  const teamC = clothInk(teamRaw);
  const goldCol = spec.trim;

  // Ornate brocade UV sampler for camel blankets & Mameluke royal caparisons
  const brocadeSampler: SurfaceSampler = (u, v) => {
    if (v < 0.085) return goldCol;
    if (v < 0.14) return crimson;
    if (v < 0.18) return paleGold;
    // Arabesque diamond brocade motif
    const px = Math.abs(((u * 3) % 1) - 0.5);
    const py = Math.abs(((v * 3) % 1) - 0.5);
    if (spec.mameluke && Math.abs(px + py - 0.34) < 0.065) return paleGold;
    if (spec.mameluke && px + py < 0.16) return crimson;
    if (!spec.mameluke && (u < 0.08 || u > 0.92)) return goldCol;
    const fold = 0.88 + 0.16 * Math.sin(u * Math.PI * 5);
    return clothInk(tint(teamRaw, fold));
  };

  const hemZ = spec.mameluke ? h - 7.8 : spec.heavy ? h - 6.8 : h - 4.4;
  const rearX = spec.mameluke ? -13.4 : spec.heavy ? -12.4 : -9.8;
  const frontX = spec.mameluke ? 10.6 : spec.heavy ? 9.8 : 7.8;

  for (const side of [-1, 1]) {
    const rows: V[][] = [];
    const nr = 5;
    const nc = 9;
    for (let r = 0; r < nr; r++) {
      const v = r / (nr - 1);
      const row: V[] = [];
      for (let c = 0; c < nc; c++) {
        const u = c / (nc - 1);
        const x = mix(rearX, frontX, u);
        // Curve softly up and around the dorsal hump
        const humpLift = Math.max(0, 1 - Math.abs(x + 0.2) / 6.2) * 2.4 * v;
        const flareY = 2.6 + (1 - v) * (spec.mameluke ? 4.4 : 3.9);
        const wave = (1 - v) * (travelling ? Math.sin(t * 2 - u * 3.5) * 0.8 : 0.18);
        const z = mix(hemZ, h + 6.4, v) + humpLift;
        row.push(xf.pos([x, side * (flareY + wave * 0.4) + sway * 0.45, z]));
      }
      rows.push(row);
    }
    m.drape(rows, teamC, brocadeSampler);
    m.tube(rows[0], [0.26], goldCol, 5);
    // Dangling silk & gold corner tassels along lower camel blanket edge!
    for (let c = 1; c < nc; c += 2) {
      drawMiniTassel(m, xf, rows[0][c], [travelling ? -0.3 : 0, side * 0.1, -1], spec.mameluke ? 3.2 : 2.3, 0.72, goldCol, paleGold);
    }
  }

  // Heavy Camel Rider: gilded lamellar flank armor aprons over brocade!
  if (spec.heavy && !spec.mameluke) {
    for (const side of [-1, 1]) {
      const lamRows: V[][] = [
        [xf.pos([-8.8, side * 6.55 + sway * 0.45, h - 4.2]), xf.pos([0, side * 6.8 + sway * 0.45, h - 4.4]), xf.pos([7.4, side * 6.3 + sway * 0.45, h - 4.0])],
        [xf.pos([-8.2, side * 6.25 + sway * 0.45, h + 1.8]), xf.pos([0, side * 6.55 + sway * 0.45, h + 2.2]), xf.pos([7.0, side * 6.0 + sway * 0.45, h + 1.6])],
      ];
      m.drape(lamRows, lamellarGold);
      m.tube(lamRows[0], [0.24], goldCol, 5);
    }
  }

  // Mameluke Royal Silk Chest Apron wrapping front of desert war camel
  if (spec.mameluke) {
    const chestRows: V[][] = [];
    for (let r = 0; r < 5; r++) {
      const v = r / 4;
      const row: V[] = [];
      for (let c = 0; c < 9; c++) {
        const u = c / 8;
        const ang = -1.35 + u * 2.7;
        row.push(xf.pos([8.6 + Math.cos(ang) * (7.2 + (1 - v) * 0.4), Math.sin(ang) * 5.8 + sway * 0.45, h - 6.8 + v * 10.6]));
      }
      chestRows.push(row);
    }
    m.drape(chestRows, teamC, brocadeSampler);
    m.tube(chestRows[0], [0.28], goldCol, 5);
    m.orb(xf.pos([16.0, sway * 0.4, h - 0.8]), 1.25, 1.25, 1.45, paleGold, 8);
  }
}

function drawLightSaddleAndTack(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number
): void {
  const teamRaw = spec.teamRaw;
  const teamC = clothInk(teamRaw);
  const trimC = spec.trim;

  // Crisp team-colored saddlecloth with gold/ivory trim border
  const clothSampler: SurfaceSampler = (u, v) => {
    if (v < 0.12 || u < 0.08 || u > 0.92) return trimC;
    if (Math.abs(u - 0.5) + Math.abs(v - 0.5) < 0.18) return spec.archer ? paleGold : clothInk(ivory);
    return teamC;
  };
  for (const side of [-1, 1]) {
    const rows: V[][] = [];
    for (let r = 0; r < 4; r++) {
      const v = r / 3;
      const row: V[] = [];
      for (let c = 0; c < 7; c++) {
        const u = c / 6;
        const x = mix(-10.2, 7.6, u);
        row.push(xf.pos([x, side * (2.6 + (1 - v) * 4.3) + sway * 0.45, h - 3.6 + v * 9.8]));
      }
      rows.push(row);
    }
    m.drape(rows, teamC, clothSampler);
    m.tube(rows[0], [0.24], trimC, 4);
  }

  // Leather chest breastplate strap (or studded steel peytral for Light Cavalry!)
  if (spec.lightCav) {
    const peytRows: V[][] = [];
    for (let r = 0; r < 2; r++) {
      const z = h - 0.8 + r * 3.0;
      const row: V[] = [];
      for (let c = 0; c < 7; c++) {
        const ang = -1.15 + (c / 6) * 2.3;
        row.push(xf.pos([9.8 + Math.cos(ang) * 7.1, Math.sin(ang) * 6.0 + sway * 0.5, z]));
      }
      peytRows.push(row);
    }
    m.drape(peytRows, steel);
    m.tube(peytRows[0], [0.2], brass, 4);
    m.orb(xf.pos([17.0, sway * 0.4, h + 0.7]), 1.1, 1.1, 1.15, gold, 7);
  } else {
    m.tube(
      xfPts(xf, [
        [10.2, -5.8 + sway * 0.4, h + 2.8],
        [16.2, sway * 0.4, h + 0.8],
        [10.2, 5.8 + sway * 0.4, h + 2.8],
      ]),
      [0.48, 0.58, 0.48],
      spec.tack,
      6
    );
    m.orb(xf.pos([16.5, sway * 0.4, h + 0.8]), 0.95, 0.95, 1.05, spec.trim, 7);
  }

  // Scout / Light Cavalry rolled ivory canvas bedroll strapped behind cantle!
  if (spec.scout || spec.lightCav) {
    const rL = xf.pos([-8.2, -4.6 + sway * 0.4, h + 8.6]);
    const rR = xf.pos([-8.2, 4.6 + sway * 0.4, h + 8.6]);
    m.rod(rL, rR, 1.85, clothInk(ivory), 1.85, 10);
    for (const s of [-1, 1]) {
      m.orb(xf.pos([-8.2, s * 4.6 + sway * 0.4, h + 8.6]), 1.82, 0.55, 1.82, tanLeather, 8);
      m.rod(xf.pos([-8.2, s * 2.6 + sway * 0.4, h + 6.9]), xf.pos([-8.2, s * 2.6 + sway * 0.4, h + 10.5]), 0.25, darkLeather, 0.25, 4);
    }
  }
}

function drawSaddleAndStirrups(
  m: Model,
  xf: Xform,
  spec: MountSpec,
  h: number,
  sway: number
): void {
  const seatZ = spec.camel ? h + 8.9 : h + 8.1;
  // Slim contoured leather seat tucked cleanly over spine / hump
  m.orb(xf.pos([-0.4, sway * 0.4, seatZ]), 5.2, 4.1, 1.35, spec.camel ? leather : darkLeather, 10);
  // Girth strap cinched around barrel
  m.tube(
    xfPts(xf, [
      [1.2, -6.5 + sway * 0.4, h + 2.5],
      [1.2, -6.2 + sway * 0.4, h - 6.6],
      [1.2, sway * 0.4, h - 7.3],
      [1.2, 6.2 + sway * 0.4, h - 6.6],
      [1.2, 6.5 + sway * 0.4, h + 2.5],
    ]),
    [0.34],
    darkLeather,
    5
  );
  // Sleek arched medieval war saddle pommel (front) & high cantle bow (back)
  const pomCol = spec.heavy || spec.mameluke ? spec.trim : walnut;
  const pomRise = spec.camel ? 2.2 : 1.7;
  const cantRise = spec.camel ? 2.5 : 2.1;
  m.tube(
    xfPts(xf, [
      [4.2, -3.1 + sway * 0.4, seatZ + 0.1],
      [4.6, -1.6 + sway * 0.4, seatZ + pomRise * 0.85],
      [4.7, sway * 0.4, seatZ + pomRise],
      [4.6, 1.6 + sway * 0.4, seatZ + pomRise * 0.85],
      [4.2, 3.1 + sway * 0.4, seatZ + 0.1],
    ]),
    [0.42, 0.56, 0.62, 0.56, 0.42],
    pomCol,
    7,
    0.72
  );
  m.tube(
    xfPts(xf, [
      [-4.6, -3.7 + sway * 0.4, seatZ + 0.15],
      [-5.1, -1.9 + sway * 0.4, seatZ + cantRise * 0.88],
      [-5.3, sway * 0.4, seatZ + cantRise],
      [-5.1, 1.9 + sway * 0.4, seatZ + cantRise * 0.88],
      [-4.6, 3.7 + sway * 0.4, seatZ + 0.15],
    ]),
    [0.46, 0.62, 0.68, 0.62, 0.46],
    pomCol,
    7,
    0.7
  );
  // Subtle leather trim lining inside front/back saddle bows
  if (spec.heavy || spec.mameluke) {
    m.orb(xf.pos([4.7, sway * 0.4, seatZ + pomRise + 0.15]), 0.42, 0.42, 0.55, paleGold, 6);
    m.orb(xf.pos([-5.3, sway * 0.4, seatZ + cantRise + 0.15]), 0.44, 0.44, 0.55, paleGold, 6);
  }

  // Hanging leather saddlebags on desert camels
  if (spec.camel && !spec.mameluke) {
    for (const s of [-1, 1]) {
      m.orb(xf.pos([-5.6, s * 6.45 + sway * 0.4, h + 3.0]), 2.6, 1.35, 2.8, leather, 8);
      m.orb(xf.pos([-5.6, s * 7.6 + sway * 0.4, h + 3.6]), 0.35, 0.25, 0.35, gold, 5);
    }
  }
}

// ============================================================================
// 5. Heroic 3D Armored Rider (integrated with ArmorParts.ts!)
// ============================================================================

/** Shared by the strategy renderer and the city wardrobe. */
export function riderLook(p: ActorPose, spec = getMountSpec(p), charging = p.tactic === 'charge') {
  const teamRaw = p.team & 0xffffff;
  // Choose authentic AoE IV rider armor, helm, shield & weapon!
  let cuirassInk = leather;
  let legInk = darkLeather;
  let helmStyle: HelmStyle = 'kettle';
  let shieldStyle: ShieldStyle | null = 'heater_chevron';
  let shieldScale = 0.84;
  let weaponStyle: WeaponStyle = 'spear';
  let pauldronStyle: 'gothic' | 'lamellar' | 'fur_gold' | 'mail' | 'leather' | 'cloth' = 'leather';
  let drawMantle = false;
  let drawCape = false;
  let capeFur = false;
  let mirrorDisc: 'none' | 'plain' | 'starburst' = 'none';

  if (spec.cavalier) {
    if (spec.civ === 'saracens') {
      cuirassInk = lamellarGold;
      legInk = steel;
      helmStyle = 'kulah_khud';
      shieldStyle = 'kalkan_gold';
      shieldScale = 0.96;
      weaponStyle = charging ? 'lance' : 'heavy_scimitar';
      pauldronStyle = 'fur_gold';
      drawCape = true;
      capeFur = true;
      mirrorDisc = 'starburst';
    } else {
      // sec_51.png Pinnacle Gothic Cavalier!
      cuirassInk = polishedSteel;
      legInk = steel;
      helmStyle = 'armet_plumed';
      shieldStyle = 'heater_bend';
      shieldScale = 0.98;
      weaponStyle = charging ? 'lance' : 'longsword';
      pauldronStyle = 'gothic';
      drawMantle = true;
      drawCape = true;
    }
  } else if (spec.knight) {
    if (spec.civ === 'saracens') {
      cuirassInk = lamellarSteel;
      legInk = darkSteel;
      helmStyle = 'kulah_khud';
      shieldStyle = 'round_heraldic';
      shieldScale = 0.92;
      weaponStyle = charging ? 'lance' : 'scimitar';
      pauldronStyle = 'lamellar';
      mirrorDisc = 'plain';
    } else {
      cuirassInk = steel;
      legInk = darkSteel;
      helmStyle = spec.armorTier >= 2 || spec.veterancy >= 1 ? 'sallet_plumed' : 'great_helm';
      shieldStyle = 'heater_cross';
      shieldScale = 0.92;
      weaponStyle = charging ? 'lance' : 'longsword';
      pauldronStyle = 'gothic';
    }
  } else if (spec.lightCav) {
    if (spec.civ === 'saracens') {
      cuirassInk = chainmail;
      legInk = darkLeather;
      helmStyle = 'turban_aigrette';
      shieldStyle = 'round_heraldic';
      shieldScale = 0.8;
      weaponStyle = charging ? 'lance' : 'scimitar';
      pauldronStyle = 'mail';
    } else {
      cuirassInk = steel;
      legInk = darkLeather;
      helmStyle = 'sallet_plumed';
      shieldStyle = 'heater_chevron';
      shieldScale = 0.84;
      weaponStyle = charging ? 'lance' : 'arming_sword';
      pauldronStyle = 'mail';
    }
  } else if (spec.scout) {
    if (spec.civ === 'saracens') {
      cuirassInk = mat(mixColor(teamRaw, 0xd8c398, 0.35), MAT_CLOTH);
      legInk = darkLeather;
      helmStyle = 'desert_hood';
      shieldStyle = 'round_heraldic';
      shieldScale = 0.72;
      weaponStyle = 'spear';
      pauldronStyle = 'cloth';
    } else {
      cuirassInk = tanLeather;
      legInk = darkLeather;
      helmStyle = 'kettle';
      shieldStyle = 'buckler';
      shieldScale = 0.84;
      weaponStyle = 'lance';
      pauldronStyle = 'leather';
    }
  } else if (spec.heavyArcher) {
    shieldStyle = null;
    weaponStyle = 'recurve_bow';
    if (spec.civ === 'saracens') {
      cuirassInk = lamellarSteel;
      legInk = leather;
      helmStyle = 'kulah_khud';
      pauldronStyle = 'fur_gold';
      mirrorDisc = 'starburst';
      drawCape = true;
      capeFur = true;
    } else {
      cuirassInk = steel;
      legInk = darkLeather;
      helmStyle = 'sallet_plumed';
      pauldronStyle = 'fur_gold';
      mirrorDisc = 'plain';
    }
  } else if (spec.archer) {
    shieldStyle = null;
    weaponStyle = 'recurve_bow';
    if (spec.civ === 'saracens') {
      cuirassInk = clothInk(mixColor(teamRaw, 0xd8c398, 0.25));
      legInk = darkLeather;
      helmStyle = 'desert_hood';
      pauldronStyle = 'cloth';
    } else {
      cuirassInk = leather;
      legInk = darkLeather;
      helmStyle = 'hood_yeoman';
      pauldronStyle = 'leather';
    }
  } else if (spec.eliteMameluke) {
    // sec_08.png Royal Saracen Camel Champion!
    cuirassInk = lamellarGold;
    legInk = darkSteel;
    helmStyle = 'turban_aigrette';
    shieldStyle = 'kalkan_gold';
    shieldScale = 0.96;
    weaponStyle = 'heavy_scimitar';
    pauldronStyle = 'lamellar';
    mirrorDisc = 'starburst';
    drawCape = true;
  } else if (spec.mameluke) {
    // sec_34.png Saracen Mameluke with litham & trefoil adarga!
    cuirassInk = lamellarGold;
    legInk = leather;
    helmStyle = 'litham_turban';
    shieldStyle = 'adarga';
    shieldScale = 0.92;
    weaponStyle = 'scimitar';
    pauldronStyle = 'lamellar';
    mirrorDisc = 'plain';
    drawCape = true;
  } else if (spec.heavy) {
    // heavy_camel_rider
    cuirassInk = lamellarGold;
    legInk = darkLeather;
    helmStyle = 'kulah_khud';
    shieldStyle = 'kalkan_gold';
    shieldScale = 0.88;
    weaponStyle = 'scimitar';
    pauldronStyle = 'lamellar';
    mirrorDisc = 'plain';
  } else {
    // camel_rider
    cuirassInk = chainmail;
    legInk = darkLeather;
    helmStyle = 'litham_turban';
    shieldStyle = 'adarga';
    shieldScale = 0.88;
    weaponStyle = 'spear';
    pauldronStyle = 'mail';
  }

  return {
    cuirassInk, legInk, helmStyle, shieldStyle, shieldScale, weaponStyle, pauldronStyle,
    drawMantle, drawCape, capeFur, mirrorDisc,
    trim: spec.trim, heavy: spec.heavy,
  };
}

function drawRider(
  m: Model,
  rXf: Xform,
  mountXf: Xform,
  spec: MountSpec,
  p: ActorPose,
  reins: { bitL: V; bitR: V },
  pelvisBase: V,
  travelling: boolean,
  charging: boolean,
  attacking: boolean,
  dying: boolean,
  bounce: number,
  wind: number,
  thrust: number,
  release: number
): void {
  const { phase, team } = p;
  const t = TAU * phase;
  const recoil = p.recoil ? 1 : 0;
  const combo = p.combo ?? 0;

  // Dynamic torso lean & twist
  const leanFwd = dying
    ? 0.0
    : (charging ? 0.34 : travelling ? 0.14 : 0.04) + thrust * 0.22 - wind * 0.14 - recoil * 0.18;
  const twistYaw = dying
    ? 0.0
    : spec.archer
      ? -0.48 - release * 0.34
      : attacking
        ? combo === 1
          ? -wind * 0.55 + thrust * 0.65
          : -wind * 0.36 + thrust * 0.44
        : travelling
          ? Math.sin(t) * 0.09
          : Math.sin(t * 0.5) * 0.08;

  const ct = Math.cos(twistYaw);
  const st = Math.sin(twistYaw);
  const localDir = (fx: number, fy: number, fz: number): V =>
    rXf.dir([fx * ct - fy * st, fx * st + fy * ct, fz]);
  const torsoLen = 12.6;
  const hip: V = pelvisBase;
  const chest: V = [
    hip[0] + Math.sin(leanFwd) * torsoLen,
    hip[1],
    hip[2] + Math.cos(leanFwd) * torsoLen,
  ];
  const neck: V = [
    chest[0] + Math.sin(leanFwd * 0.8) * 2.2,
    chest[1],
    chest[2] + Math.cos(leanFwd * 0.8) * 2.4,
  ];
  const head: V = [
    neck[0] + Math.sin(leanFwd * 0.5) * 1.4,
    neck[1],
    neck[2] + 4.4,
  ];
  const belt = lerp(hip, chest, 0.24);
  const shoulderOff = (s: number): V => [
    chest[0] - st * (s * 4.9),
    chest[1] + ct * (s * 4.9),
    chest[2] + 0.6,
  ];
  const shL = shoulderOff(-1);
  const shR = shoulderOff(1);

  const teamC = clothInk(team);
  const teamRaw = team & 0xffffff;
  const trimC = spec.trim;

  const {
    cuirassInk, legInk, helmStyle, shieldStyle, shieldScale, weaponStyle, pauldronStyle,
    drawMantle, drawCape, capeFur, mirrorDisc,
  } = riderLook(p, spec, charging);

  // 1) Seated legs hugging saddle flaps & boots nestled in golden stirrups!
  for (const s of [-1, 1]) {
    const thighRoot: V = [hip[0] - 0.6, hip[1] + s * 2.5, hip[2] + 0.4];
    const knee: V = dying
      ? [hip[0] - 4.2, hip[1] + s * 2.6, hip[2] - 2.6]
      : [hip[0] + 3.4, hip[1] + s * 6.85, hip[2] - 5.2];
    const ankle: V = dying
      ? [hip[0] - 10.6, hip[1] + s * 3.0, hip[2] - 1.2]
      : [hip[0] + 0.8, hip[1] + s * 7.25, hip[2] - 12.0 + bounce * -0.25];
    const toe: V = dying
      ? [hip[0] - 12.2, hip[1] + s * 3.0, hip[2] + 0.9]
      : [hip[0] + 3.8, hip[1] + s * 7.25, hip[2] - 12.4 + bounce * -0.25];
    m.rod(rXf.pos(thighRoot), rXf.pos(knee), 2.38, legInk, 1.92, 9);
    m.orb(rXf.pos(knee), 1.88, 1.72, 1.88, spec.heavy ? polishedSteel : legInk, 8);
    m.rod(rXf.pos(knee), rXf.pos(ankle), 1.86, legInk, 1.24, 8);
    m.rod(rXf.pos(ankle), rXf.pos(toe), 1.38, black, 1.04, 7);

    // Stirrup leather strap + golden stirrup arch (skip in death eject)
    if (!dying) {
      const strapTop = mountXf.pos([hip[0] + 0.5, s * 6.2, hip[2] - 0.4]);
      const stBot = mountXf.pos([hip[0] + 1.8, s * 7.35, hip[2] - 12.6]);
      m.rod(strapTop, stBot, 0.24, darkLeather, 0.24, 4);
      m.orb(stBot, 0.92, 0.45, 0.85, trimC, 6);
    }
  }

  // 2) Flowing draped team surcoat skirt flaps over rider's thighs & rear saddle
  for (const s of [-1, 1]) {
    const skirt: V[][] = [
      [rXf.pos([hip[0] - 3.6, hip[1] + s * 4.4, hip[2] + 1.8]), rXf.pos([hip[0] + 3.6, hip[1] + s * 4.2, hip[2] + 1.8])],
      [rXf.pos([hip[0] - 4.8, hip[1] + s * 6.6, hip[2] - 4.2]), rXf.pos([hip[0] + 3.4, hip[1] + s * 6.2, hip[2] - 3.6])],
    ];
    m.drape(skirt, teamC);
    m.tube(skirt[1], [0.22], trimC, 4);
  }

  // 3) Sculpted Torso Cuirass & Belt
  m.lathe(
    rXf.pos(hip),
    rXf.pos(neck),
    [
      [0, 0],
      [0.05, 3.85],
      [0.32, 4.15],
      [0.72, 4.95],
      [0.88, 4.5],
      [0.98, 2.25],
      [1, 0],
    ],
    cuirassInk,
    14,
    1.22
  );
  // Rich team waist sash / sword belt + gilded buckle
  m.lathe(rXf.pos(plus(belt, 0, 0, -0.95)), rXf.pos(plus(belt, 0, 0, 0.95)), [[0, 0], [0.02, 4.45], [0.98, 4.45], [1, 0]], spec.heavy ? darkLeather : teamC, 12, 1.24);
  m.orb(rXf.pos([belt[0] + ct * 4.55, belt[1] + st * 4.55, belt[2]]), 0.72, 1.05, 0.92, trimC, 7);

  // Diagonal team baldric sash on Scout & Cavalry Archer jerkins for strong faction readability!
  if ((spec.scout || (spec.archer && !spec.heavyArcher)) && !dying) {
    m.tube(
      [
        rXf.pos([chest[0] + ct * 3.1 - st * (-3.4), chest[1] + st * 3.1 + ct * (-3.4), chest[2] + 1.2]),
        rXf.pos([lerp(hip, chest, 0.55)[0] + ct * 4.95, lerp(hip, chest, 0.55)[1] + st * 4.95, lerp(hip, chest, 0.55)[2]]),
        rXf.pos([belt[0] + ct * 3.6 - st * 3.5, belt[1] + st * 3.6 + ct * 3.5, belt[2] + 0.6]),
      ],
      [0.85, 1.08, 0.85],
      teamC,
      6,
      0.42
    );
  }

  // Gilded horizontal chest bands on Cavalier Gothic plate!
  if (spec.cavalier && spec.civ === 'britons') {
    for (const frac of [0.35, 0.62]) {
      const bz = lerp(hip, chest, frac);
      m.lathe(rXf.pos(plus(bz, 0, 0, -0.22)), rXf.pos(plus(bz, 0, 0, 0.22)), [[0, 0], [0.02, 4.68 + frac * 0.45], [0.98, 4.68 + frac * 0.45], [1, 0]], gold, 12, 1.22);
    }
  }

  // Mirror chest disc (krug) on Saracen heavy riders & heavy horse archers!
  if (mirrorDisc !== 'none' && !dying) {
    const chestFwd = localDir(1, 0, -0.05);
    const chestRight = localDir(0, 1, 0);
    const discPos = rXf.pos([chest[0] + ct * 4.45, chest[1] + st * 4.45, chest[2] - 2.6]);
    drawMirrorDisc(m, discPos, chestFwd, chestRight, rXf.dir([0, 0, 1]), mirrorDisc === 'starburst' ? 2.65 : 2.2, mirrorDisc === 'starburst');
  }

  // Draped shoulder mantle with crimson tassel (sec_51.png Briton Cavalier!)
  if (drawMantle && !dying) {
    drawShoulderMantle(m, rXf.pos(chest), rXf.pos(neck), teamRaw, trimC, true);
  }

  // Flowing 3D cape behind heroic knights & Mamelukes!
  if (drawCape && !dying) {
    drawFlowingCape(
      m,
      rXf.pos(shL),
      rXf.pos(shR),
      rXf.pos(hip),
      phase,
      charging ? 1.0 : travelling ? 0.72 : 0.22,
      spec.camel ? 16.5 : 15.2,
      teamRaw,
      trimC,
      capeFur
    );
  }

  // 4) Hip quiver full of fletched arrows on cavalry archers!
  if (spec.archer) {
    const qBot = rXf.pos([hip[0] - 3.6, hip[1] + 4.4, hip[2] - 1.2]);
    const qTop = rXf.pos([chest[0] - 5.0, chest[1] + 3.4, chest[2] + 0.6]);
    m.rod(qBot, qTop, 1.45, darkLeather, 1.85, 8);
    m.rod(lerp(qBot, qTop, 0.85), qTop, 1.98, trimC, 2.02, 8);
    for (let i = -1; i <= 1; i++) {
      const fEnd = rXf.pos([chest[0] - 6.0, chest[1] + 3.2 + i * 1.1, chest[2] + 4.6 - Math.abs(i) * 0.4]);
      m.rod(qTop, fEnd, 0.18, ivory, 0.18, 4);
      m.rod(lerp(qTop, fEnd, 0.65), fEnd, 0.42, teamC, 0.2, 4);
    }
  }

  // 5) Multi-lame Pauldrons
  const torsoFwd = localDir(1, 0, 0);
  if (!dying) {
    drawPauldron(m, rXf.pos(shL), -1, torsoFwd, pauldronStyle, teamRaw, trimC);
    drawPauldron(m, rXf.pos(shR), 1, torsoFwd, pauldronStyle, teamRaw, trimC);
  }

  // 6) Head & Culturally Authentic Helm / Turban / Litham
  const headYaw = dying ? 0.4 : twistYaw * 0.72 + (p.state === 'idle' ? Math.sin(t * 0.5 + 0.3) * 0.28 : 0);
  const headPitch = dying ? 0.9 : leanFwd * 0.35 - recoil * 0.25;
  drawHeadAndHelm(m, rXf.pos(head), headYaw, headPitch, {
    style: helmStyle,
    team: teamRaw,
    skin: spec.skin,
    hair: spec.hair,
    trim: trimC,
    phase,
    moving: travelling,
    beard: true,
    veterancy: spec.veterancy,
    armorTier: spec.armorTier,
  });

  // 7) Articulated Arms, Reins, Shield & Weapon
  const armCol = spec.heavy ? cuirassInk : teamC;
  const forearmCol = spec.heavy ? polishedSteel : leather;

  // Left arm (-1): holds reins (plus mounted shield on melee riders, or recurve bow on horse archers!)
  const handL: V = spec.archer
    ? [chest[0] + ct * 11.4 - st * (-2.2), chest[1] + st * 11.4 + ct * (-2.2), chest[2] - 0.6 + release * 1.4]
    : [chest[0] + ct * 6.8 - st * (-3.8), chest[1] + st * 6.8 + ct * (-3.8), chest[2] - 3.6 + recoil * 1.4];
  const elbowL: V = [lerp(shL, handL, 0.52)[0] - 0.8, lerp(shL, handL, 0.52)[1] - 1.4, lerp(shL, handL, 0.52)[2] - 1.8];
  m.rod(rXf.pos(shL), rXf.pos(elbowL), 1.95, armCol, 1.55, 8);
  m.rod(rXf.pos(elbowL), rXf.pos(handL), 1.55, forearmCol, 1.15, 7);
  m.orb(rXf.pos(handL), 1.25, 1.25, 1.15, spec.heavy ? polishedSteel : spec.skin, 7);

  // Sweep two taut leather reins gracefully from rider's left hand to horse/camel bit rings!
  if (!dying) {
    const hLP = rXf.pos(handL);
    for (const bitPt of [reins.bitL, reins.bitR]) {
      const sagPt: V = [mix(hLP[0], bitPt[0], 0.5), mix(hLP[1], bitPt[1], 0.5), Math.min(hLP[2], bitPt[2]) - 2.6];
      m.tube([hLP, sagPt, bitPt], [0.22, 0.22, 0.2], spec.tack, 4);
    }
  }

  // Right arm (+1): sword slash combo / couched charge lance / drawing bowstring!
  let handR: V;
  let elbowR: V;
  if (spec.archer) {
    const drawBack = attacking ? Math.max(release, pulse(phase, 0.04, 0.28, 0.34, 0.5)) : 0.15;
    handR = [
      chest[0] + ct * (5.2 - drawBack * 5.2) - st * 2.2,
      chest[1] + st * (5.2 - drawBack * 5.2) + ct * 2.2,
      chest[2] - 0.4 + drawBack * 0.9,
    ];
    elbowR = [chest[0] - ct * 2.6 - st * 5.8, chest[1] - st * 2.6 + ct * 5.8, chest[2] + 0.6];
  } else if (charging) {
    // Low locked couched lance grip tucked solidly beneath right pauldron!
    handR = [chest[0] + ct * 5.4 - st * 6.0, chest[1] + st * 5.4 + ct * 6.0, chest[2] - 4.4 + thrust * -0.5];
    elbowR = [chest[0] - ct * 0.8 - st * 6.8, chest[1] - st * 0.8 + ct * 6.8, chest[2] - 2.8];
  } else if (attacking && combo === 1) {
    // Sweeping wide horizontal side-cut
    handR = [
      chest[0] + ct * (4.2 + thrust * 6.8) - st * (7.2 - thrust * 2.2),
      chest[1] + st * (4.2 + thrust * 6.8) + ct * (7.2 - thrust * 2.2),
      chest[2] - 1.2 + wind * 2.4 - thrust * 2.0,
    ];
    elbowR = [chest[0] - st * 7.6 + wind * -1.8, chest[1] + ct * 7.6, chest[2] - 1.0 + wind * 1.4];
  } else {
    // Classic heroic overhead downward cleave (or steady proud outward ready stance!)
    handR = [
      chest[0] + ct * (5.2 + thrust * 5.8 - wind * 3.8) - st * 7.2,
      chest[1] + st * (5.2 + thrust * 5.8 - wind * 3.8) + ct * 7.2,
      chest[2] - 2.6 + wind * 7.8 - thrust * 2.2,
    ];
    elbowR = [
      chest[0] + ct * (1.2 + thrust * 3.4 - wind * 1.6) - st * 7.0,
      chest[1] + st * (1.2 + thrust * 3.4 - wind * 1.6) + ct * 7.0,
      chest[2] - 2.4 + wind * 4.5,
    ];
  }
  m.rod(rXf.pos(shR), rXf.pos(elbowR), 2.0, armCol, 1.56, 8);
  m.rod(rXf.pos(elbowR), rXf.pos(handR), 1.56, forearmCol, 1.18, 7);
  m.orb(rXf.pos(handR), 1.28, 1.28, 1.18, spec.heavy ? polishedSteel : spec.skin, 7);

  // Mounted Shield on left arm (outer flank so heraldry gleams cleanly!)
  if (shieldStyle && !dying) {
    const shPos = rXf.pos([
      chest[0] + ct * 3.6 - st * (-7.4),
      chest[1] + st * 3.6 + ct * (-7.4),
      chest[2] - 2.4 + recoil * 1.2,
    ]);
    drawShield(
      m,
      shPos,
      localDir(0.58, -0.8, 0.08),
      localDir(0.8, 0.58, 0.0),
      rXf.dir([0.08, 0.0, 1]),
      {
        style: shieldStyle,
        team: teamRaw,
        trim: trimC,
        scale: shieldScale,
        phase,
      }
    );
  }

  // Heroic Weapon!
  if (spec.archer) {
    const drawAmt = attacking ? Math.max(0.15, pulse(phase, 0.04, 0.28, 0.34, 0.45)) : 0.08;
    const loaded = !attacking || phase < 0.36 || phase > 0.72;
    drawWeapon(m, rXf.pos(handL), localDir(0.96, 0.08, 0.08 + drawAmt * 0.08), rXf.dir([0, 0, 1]), {
      style: 'recurve_bow',
      team: teamRaw,
      trim: trimC,
      phase,
      draw: drawAmt,
      loaded,
      moving: travelling,
      weaponTier: spec.weaponTier,
    });
  } else {
    let wDir: V;
    let wFlat: V;
    if (dying) {
      wDir = rXf.dir([0.85, 0.35, -0.15]);
      wFlat = rXf.dir([0, 0, 1]);
    } else if (weaponStyle === 'lance' || weaponStyle === 'spear') {
      const pitch = charging ? -0.06 - thrust * 0.08 + bounce * 0.015 : spec.scout && !spec.camel ? 0.56 - thrust * 0.62 + wind * 0.22 : 0.44 - thrust * 0.54 + wind * 0.25;
      wDir = localDir(Math.cos(pitch) * 0.94, 0.28, Math.sin(pitch));
      wFlat = rXf.dir([0, 0, 1]);
    } else if (attacking && combo === 1) {
      const sweep = mix(-0.85, 0.95, thrust) - wind * 0.35;
      wDir = localDir(Math.cos(sweep) * 0.94, Math.sin(sweep) * 0.94, 0.12 + wind * 0.25 - thrust * 0.22);
      wFlat = localDir(0.28, -0.35, 0.89);
    } else if (attacking) {
      const pitch = 0.62 + wind * 0.82 - thrust * 1.15;
      wDir = localDir(Math.cos(pitch) * 0.94, 0.26, Math.sin(pitch));
      // Angle flat face toward sun & camera so Damascus blade gleams brightly during swing!
      wFlat = localDir(0.45, 0.82, 0.35);
    } else {
      // Heroic raised-outward ready carry so blade gleams unmistakably from front, 3/4, and side!
      wDir = localDir(0.32, 0.58, 0.75 + bounce * 0.02);
      wFlat = localDir(0.62, -0.58, 0.52);
    }

    drawWeapon(m, rXf.pos(handR), wDir, wFlat, {
      style: weaponStyle,
      team: teamRaw,
      trim: trimC,
      phase,
      moving: travelling,
      weaponTier: spec.weaponTier,
    });
  }
}

// ============================================================================
// Main Exported Entry Point
// ============================================================================

export function cavalry(m: Model, p: ActorPose): void {
  const spec = getMountSpec(p);

  const { state, phase } = p;
  const travelling = state === 'walk';
  const charging = p.tactic === 'charge';
  const attacking = state === 'attack';
  const dying = state === 'die';
  const t = TAU * phase;

  const fall = dying ? ease(phase * 1.25) : 0;
  const riderFall = dying ? ease((phase - 0.08) * 1.32) : 0;
  const wind = attacking ? pulse(phase, 0.0, 0.18, 0.22, 0.36) : 0;
  const thrust = attacking ? pulse(phase, 0.19, 0.36, 0.42, 0.78) : 0;
  const release = attacking ? pulse(phase, 0.0, 0.28, 0.34, 0.44) : 0;

  const beat = Math.cos(2 * t - 2.1);
  const bounce = dying
    ? 0
    : travelling
      ? charging
        ? -Math.cos(t - 0.62) * 1.9
        : -beat * (spec.camel ? 0.72 : 1.05)
      : Math.sin(t) * 0.3;
  const sway = dying ? 0 : travelling ? Math.sin(t) * (spec.camel ? 0.95 : 0.42) : Math.sin(t) * 0.24;
  const pitchBody = dying ? 0 : charging ? Math.sin(t - 0.62) * 0.095 : travelling ? Math.sin(2 * t - 1.0) * 0.028 : 0;

  const h = spec.bodyZ + bounce;
  const mountXf: Xform = dying
    ? makeFallXform([0, 0, spec.bodyZ], fall * 1.44, fall * 0.08, [0, fall * 2.2, -fall * (spec.bodyZ - 6.2)])
    : IDENTITY_XFORM;

  const rideZ = (spec.camel ? h + 10.4 : h + 9.9) + (travelling ? -0.45 * Math.cos(2 * t - 0.7) : 0);
  const pelvisBase: V = [-0.4, sway * 0.45, rideZ];
  const riderXf: Xform = dying
    ? makeFallXform(pelvisBase, riderFall * 1.38, -riderFall * 0.12, [-riderFall * 6.5, -riderFall * 10.5, -riderFall * (rideZ - 3.6)])
    : IDENTITY_XFORM;

  // 1) Articulated 4-joint legs (horse or ipsilateral camel!)
  for (const fore of [false, true]) {
    for (const side of [-1, 1]) {
      drawLeg(m, mountXf, spec, h, sway, phase, fore, side, travelling, charging, dying, fall);
    }
  }

  // 2) Sculpted 3D barrel/torso + tail
  if (spec.camel) {
    drawCamelBody(m, mountXf, spec, h, sway, pitchBody);
  } else {
    drawEquineBody(m, mountXf, spec, h, sway, pitchBody);
  }
  drawTail(m, mountXf, spec, h, sway, phase, travelling, charging, dying);

  // 3) Rich heraldic barding / caparison / saddlecloth & saddle
  if (spec.camel) {
    drawCamelBarding(m, mountXf, spec, h, sway, phase, travelling);
  } else if (spec.knight || spec.cavalier) {
    drawWarhorseCaparison(m, mountXf, spec, h, sway, phase, travelling, charging);
  } else {
    drawLightSaddleAndTack(m, mountXf, spec, h, sway);
  }
  drawSaddleAndStirrups(m, mountXf, spec, h, sway);

  // 4) Arched neck, sculpted head, chanfron/criniere armor, mane & leather bridle
  const reins = spec.camel
    ? drawCamelHeadAndNeck(m, mountXf, spec, h, sway, pitchBody, phase, travelling, charging, wind, thrust, dying, fall)
    : drawEquineHeadAndNeck(m, mountXf, spec, h, sway, pitchBody, phase, travelling, charging, wind, thrust, dying, fall);

  if (spec.hero) {
    if (!dying) {
      // Saffron tassels on the breast strap, swinging with the gait.
      for (const s of [-1, 1]) {
        drawMiniTassel(m, mountXf, [15.2, s * 3 + sway * 0.4, h + 0.6], [travelling ? -0.5 : -0.05, Math.sin(t) * 0.2, -1], 4.4, 1.35, clothInk(0xe2a336), paleGold);
      }
    }
    if (p.riderless) {
      // Reins knotted over the pommel.
      const horn: V = [4.8, sway * 0.4, h + 9.6];
      for (const bit of [reins.bitL, reins.bitR]) {
        m.tube([horn, [mix(horn[0], bit[0], 0.5), mix(horn[1], bit[1], 0.5), Math.min(horn[2], bit[2]) - 3], bit], [0.24, 0.24, 0.2], darkLeather, 4);
      }
    } else {
      heroRider(m, p, { pelvis: pelvisBase, put: riderXf.pos, way: riderXf.dir, travelling, dying, bitL: reins.bitL, bitR: reins.bitR });
    }
    return;
  }

  // 5) Heroic 3D Armored Rider (with cultural britons/saracens gear, weapons & death tumble!)
  drawRider(
    m,
    riderXf,
    mountXf,
    spec,
    p,
    reins,
    pelvisBase,
    travelling,
    charging,
    attacking,
    dying,
    bounce,
    wind,
    thrust,
    release
  );
}
