import {
  Model,
  type V,
  type SurfaceSampler,
  plus,
  lerp,
  mat,
  MAT_CLOTH,
  MAT_WOOD,
  MAT_IRON,
  MAT_GOLD,
  MAT_QUILTED,
  MAT_EMISSIVE,
  steel,
  polishedSteel,
  darkSteel,
  bronze,
  brass,
  gold,
  iron,
  darkIron,
  chainmail,
  leather,
  darkLeather,
  tanLeather,
  walnut,
  oak,
  ashWood,
  darkWood,
  black,
  flax,
  ivory,
  parchment,
  skinLight,
  skinWarm,
  tint,
  mixColor,
} from './Model';
import type { ActorPose } from './ActorPose';
import type { UnitTypeId } from '../core/types';

export function mobileEngine(type: UnitTypeId): boolean {
  return (
    type === 'bombard_cannon' ||
    type === 'mangonel' ||
    type === 'onager' ||
    type === 'scorpion' ||
    type === 'battering_ram' ||
    type === 'capped_ram' ||
    type === 'trebuchet' ||
    type === 'trade_cart'
  );
}

const ramp = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const tau = 2 * Math.PI;

export function wheelRadius(type: UnitTypeId): number {
  return type === 'bombard_cannon'
    ? 12
    : type === 'trade_cart'
      ? 9
      : type === 'trebuchet'
        ? 8
        : 7;
}

// The release occurs at .36 of the combat cycle. Recoil is fast, the
// return stroke and the winch take most of the reload interval.
export function actionAt(p: ActorPose) {
  const t = (p.phase - 0.36 + 1) % 1;
  const active = p.state === 'attack';
  return {
    kick: active ? ramp(t / 0.036) * (1 - ramp((t - 0.046) / 0.22)) : 0,
    throw: active ? ramp((p.phase - 0.27) / 0.09) * (1 - ramp((p.phase - 0.43) / 0.52)) : 0,
    reload: active ? ramp((t - 0.09) / 0.21) * (1 - ramp((t - 0.58) / 0.28)) : 0,
  };
}

// Rich hammered gun-bronze & blackened-iron material presets
const gunBronze = mat(0x9a753f, MAT_GOLD);
const agedBronze = mat(0x7c5d32, MAT_GOLD);
const cannonBore = mat(0x0c0a09, MAT_IRON);
const stoneGranite = mat(0x8e8b82, MAT_IRON);
const stoneDark = mat(0x646058, MAT_IRON);
const emberCore = mat(0xffc94d, MAT_EMISSIVE);
const emberFlame = mat(0xff6b1c, MAT_EMISSIVE);
const terracotta = mat(0xb35c38, MAT_WOOD);
const silkSaffron = mat(0xd89d34, MAT_CLOTH);
const silkCrimson = mat(0x9a242c, MAT_CLOTH);
const muleCoat = mat(0x7a573b, MAT_CLOTH);
const muleDark = mat(0x4b3322, MAT_CLOTH);
const muleMuzzle = mat(0xb3977c, MAT_CLOTH);
const muleHoof = mat(0x231b17, MAT_IRON);

/** Spoked iron-rimmed wooden wheel with felloe, spokes, cross-braces, rivets, hub, and bronze cap. */
export function wheel(
  m: Model,
  x: number,
  y: number,
  r: number,
  angle: number,
  heavy = false
): void {
  const side = Math.sign(y) || 1;
  const point = (a: number, d: number, offset = 0): V => [
    x + Math.sin(a + angle) * d,
    y + side * offset,
    r + Math.cos(a + angle) * d,
  ];
  const count = r >= 11 ? 12 : r >= 9 ? 10 : 8;
  const spokeR = r >= 11 ? 1.24 : 0.96;
  for (let i = 0; i < count; i++) {
    const a = (tau * i) / count;
    // Tapered radial oak spoke
    m.rod([x, y, r], point(a, r - 1.15), spokeR, oak, spokeR * 0.68, 6);
    // Secondary decorative diagonal brace near hub on large wheels
    if (r >= 9 && i % 2 === 0) {
      m.rod(point(a, 2.5, 1.85), point(a, r - 1.75, 1.18), 0.28, walnut, 0.24, 5);
    }
    // Iron tire rivet on rim face
    m.orb(point(a, r - 1.18, 1.5), 0.42, 0.34, 0.42, heavy ? steel : polishedSteel, 6);
  }
  // Wooden felloe ring
  m.lathe(
    [x, y - 1.42, r],
    [x, y + 1.42, r],
    [
      [0, r - 2.35],
      [0, r - 0.65],
      [1, r - 0.65],
      [1, r - 2.35],
    ],
    heavy ? darkWood : walnut,
    22
  );
  // Forged iron outer tire band
  m.lathe(
    [x, y - 1.62, r],
    [x, y + 1.62, r],
    [
      [0, r - 0.96],
      [0, r + 0.08],
      [1, r + 0.08],
      [1, r - 0.96],
    ],
    heavy ? darkIron : iron,
    22
  );
  // Turned nave hub with iron hoops and gilded/bronze linchpin cap
  m.lathe(
    [x, y - side * 0.6, r],
    [x, y + side * 2.55, r],
    [
      [0, 3.1],
      [0.35, 3.65],
      [0.65, 3.3],
      [1, 2.55],
    ],
    oak,
    12
  );
  m.rod([x, y + side * 2.25, r], [x, y + side * 3.15, r], 2.35, iron, 2.1, 10);
  m.rod([x, y + side * 3.05, r], [x, y + side * 3.65, r], 1.35, heavy ? brass : bronze, 0.9, 8);
  m.orb([x, y + side * 3.7, r], 0.88, 0.65, 0.88, heavy ? gold : brass, 8);
}

/** Procedural UV sampler for billowing heraldic team banners/pennants. */
function bannerSampler(team: number, isSaracen: boolean): SurfaceSampler {
  const main = mat(team, MAT_CLOTH);
  const dark = tint(main, 0.72);
  const trim = gold;
  return (u: number, v: number) => {
    // Taper swallowtail pennant cutout on trailing edge
    if (u > 0.72) {
      const notch = (u - 0.72) / 0.28;
      if (Math.abs(v - 0.5) < notch * 0.28) return -1;
    }
    if (v < 0.1 || v > 0.9 || u < 0.06) return trim;
    if (isSaracen) {
      // Bold gold stripe + central crescent emblem
      if (Math.abs(v - 0.5) < 0.075 && u > 0.58) return trim;
      const cx = (u - 0.36) * 2.2;
      const cy = (v - 0.5) * 1.65;
      const dOuter = Math.hypot(cx, cy);
      const dInner = Math.hypot(cx - 0.16, cy);
      if (dOuter < 0.34 && dInner > 0.24) return trim;
    } else {
      // Crisp heraldic cross / bar trim
      if (Math.abs(v - 0.5) < 0.1 || (u > 0.26 && u < 0.38)) return trim;
      if (u > 0.62 && ((Math.floor(v * 6) & 1) === 0)) return dark;
    }
    return main;
  };
}

/** Billowing 3D heraldic war pennant mounted on an iron-shod pole with gold finial. */
export function drawBanner(
  m: Model,
  base: V,
  height: number,
  length: number,
  width: number,
  team: number,
  phase: number,
  isSaracen: boolean,
  leanX = 0
): void {
  const top: V = [base[0] + leanX, base[1], base[2] + height];
  m.rod(base, top, 0.68, darkWood, 0.52, 6);
  m.orb(top, 1.05, 1.05, 1.35, gold, 8);
  m.rod(plus(top, 0, 0, 0.7), plus(top, 0, 0, 2.9), 0.55, gold, 0.08, 6);

  const cols = 6;
  const rows = 4;
  const grid: V[][] = [];
  const t = phase * tau;
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    const zTop = top[2] - 0.7;
    const row: V[] = [];
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      const flutter = Math.sin(t * 2 - u * 4.5 + v * 1.1) * (0.4 + u * 2.1);
      const droop = u * u * 2.4;
      const taper = 1 - u * 0.22;
      const z = zTop - v * width * taper - droop;
      const x = top[0] - u * length;
      const y = top[1] + flutter;
      row.push([x, y, z]);
    }
    grid.push(row);
  }
  m.drape(grid, mat(team, MAT_CLOTH), bannerSampler(team, isSaracen));
}

/** Striped woven merchant canopy sampler with cultural flair. */
function canopySampler(team: number, isSaracen: boolean): SurfaceSampler {
  const main = mat(team, MAT_CLOTH);
  const bright = tint(main, 1.16);
  const accent = isSaracen ? silkSaffron : ivory;
  const border = isSaracen ? gold : darkLeather;
  return (u: number, v: number) => {
    // Scalloped hem border along lower left/right edges (v near 0 or 1)
    const edgeDist = Math.min(v, 1 - v);
    if (edgeDist < 0.08) return isSaracen ? gold : border;
    if (edgeDist < 0.14) return isSaracen ? silkCrimson : main;
    // Front/back arch trim
    if (u < 0.08 || u > 0.92) return isSaracen ? gold : darkLeather;
    // Crisp transverse woven stripes
    const stripe = Math.floor(u * (isSaracen ? 8 : 6));
    if (isSaracen) {
      return stripe % 3 === 0 ? accent : stripe % 3 === 1 ? main : silkCrimson;
    }
    return stripe % 2 === 0 ? accent : bright;
  };
}

/** Draw an oak barrel or spice amphora sitting in the trade cart. */
export function drawBarrel(m: Model, pos: V, r: number, h: number): void {
  const a = plus(pos, 0, 0, -h * 0.5);
  const b = plus(pos, 0, 0, h * 0.5);
  m.lathe(
    a,
    b,
    [
      [0, r * 0.78],
      [0.25, r],
      [0.5, r * 1.06],
      [0.75, r],
      [1, r * 0.78],
    ],
    oak,
    10
  );
  // Iron barrel hoops
  for (const t of [0.18, 0.82]) {
    const hz = a[2] + (b[2] - a[2]) * t;
    m.rod([pos[0], pos[1], hz - 0.35], [pos[0], pos[1], hz + 0.35], r * 1.03, darkIron, r * 1.03, 10);
  }
  m.rod(plus(b, 0, 0, -0.1), plus(b, 0, 0, 0.2), r * 0.76, walnut, r * 0.76, 10);
}

function drawAmphora(m: Model, pos: V, s: number, glaze: number): void {
  m.lathe(
    pos,
    plus(pos, 0, 0, s * 8.2),
    [
      [0, s * 0.8],
      [0.18, s * 1.7],
      [0.44, s * 2.5],
      [0.68, s * 1.65],
      [0.82, s * 0.85],
      [0.94, s * 1.15],
      [1, s * 0.9],
    ],
    glaze,
    10
  );
  // Brass lip & twin curved handles
  m.rod(plus(pos, 0, 0, s * 7.5), plus(pos, 0, 0, s * 8.3), s * 1.2, brass, s * 1.1, 8);
  for (const side of [-1, 1]) {
    m.tube(
      [
        plus(pos, 0, side * s * 0.9, s * 7.2),
        plus(pos, 0, side * s * 2.35, s * 6.5),
        plus(pos, 0, side * s * 2.3, s * 4.7),
      ],
      [s * 0.35, s * 0.38, s * 0.35],
      glaze,
      6
    );
  }
}

/** Draw an iron-banded gold bullion chest. */
export function drawTreasureChest(m: Model, pos: V, sx: number, sy: number, sz: number, gilded: boolean): void {
  m.box(pos, sx, sy, sz * 0.65, walnut);
  // Vaulted lid
  m.lathe(
    plus(pos, -sx * 0.5, 0, sz * 0.32),
    plus(pos, sx * 0.5, 0, sz * 0.32),
    [
      [0, sy * 0.48],
      [1, sy * 0.48],
    ],
    darkWood,
    10,
    0.58
  );
  // Bands & clasp
  const bandInk = gilded ? gold : iron;
  for (const bx of [-sx * 0.32, sx * 0.32]) {
    m.box(plus(pos, bx, 0, sz * 0.14), 0.72, sy * 1.05, sz * 0.9, bandInk);
  }
  m.box(plus(pos, 0, 0, sz * 0.1), sx * 1.04, 1.4, 1.4, gold);
  // Gleaming coins peaking slightly near clasp
  m.orb(plus(pos, 0, sy * 0.25, sz * 0.52), 1.4, 1.1, 0.7, gold, 8);
}

/** Articulated 3D Trade Cart with spoked wheels, slatted oak bed, striped canopy, cargo, and walking mule. */
function drawTradeCart(m: Model, p: ActorPose): void {
  const { team, phase } = p;
  const isSaracen = p.civ === 'saracens';
  const walk = p.state === 'walk';
  const roll = walk ? phase * tau : 0;
  const r = wheelRadius('trade_cart');
  const bounce = walk ? 0.55 * Math.sin(2 * roll) : 0;
  const bodyZ = 10.5 + bounce;

  // Axle & spoked merchant wheels (rear-biased so mule balances front shafts)
  const axleX = -9;
  const wheelY = 12.2;
  m.rod([axleX, -wheelY, r], [axleX, wheelY, r], 1.65, darkIron, 1.65, 8);
  for (const s of [-1, 1]) {
    wheel(m, axleX, s * wheelY, r, roll, false);
  }

  // Heavy oak under-chassis rails & cross-bearers
  for (const s of [-1, 1]) {
    // Main chassis beam extends slightly forward into harness shafts
    m.box([-8, s * 8.2, bodyZ - 1.4], 26, 2.3, 2.6, darkWood);
    // Front curved draft shafts cradling the pack mule
    m.tube(
      [
        [4.5, s * 8.2, bodyZ - 1.0],
        [10.5, s * 6.9, bodyZ + 0.4],
        [18.5, s * 6.0, 12.6 + bounce * 0.5],
        [24.5, s * 5.6, 13.8 + bounce * 0.5],
      ],
      [1.15, 0.98, 0.88, 0.72],
      oak,
      7
    );
    // Iron hitch ring at shaft tip
    m.orb([24.5, s * 5.6, 13.8 + bounce * 0.5], 0.9, 0.9, 0.9, iron, 6);
  }
  for (const cx of [-20, -13, -6, 1, 5]) {
    m.box([cx, 0, bodyZ - 1.4], 2.2, 18.2, 2.0, walnut);
  }
  // Planked timber deck floor
  m.box([-8, 0, bodyZ + 0.1], 27, 17.6, 1.2, ashWood);

  // Slatted timber wagon sides with corner posts & forged iron brackets
  for (const s of [-1, 1]) {
    // Corner & mid vertical stakes
    for (const sx of [-20.5, -12, -3.5, 4.5]) {
      m.box([sx, s * 9.1, bodyZ + 4.8], 1.7, 1.5, 9.2, walnut);
      m.box([sx, s * 9.45, bodyZ + 0.5], 2.0, 0.9, 2.0, iron);
    }
    // Two horizontal slatted side rails
    m.box([-8, s * 9.25, bodyZ + 3.2], 26.8, 1.05, 2.4, oak);
    m.box([-8, s * 9.25, bodyZ + 6.9], 26.8, 1.05, 2.2, walnut);
    // Team-color side heraldic shield/banner panel
    m.box([-8, s * 9.9, bodyZ + 5.1], 14, 0.55, 3.3, mat(team, MAT_CLOTH));
    m.box([-8, s * 10.1, bodyZ + 6.7], 14.4, 0.45, 0.55, isSaracen ? gold : brass);
    m.box([-8, s * 10.1, bodyZ + 3.5], 14.4, 0.45, 0.55, isSaracen ? gold : brass);
  }
  // Front driver headboard & tailgate
  m.box([4.5, 0, bodyZ + 4.5], 1.2, 18.8, 7.6, oak);
  m.box([5.5, 0, bodyZ + 5.2], 4.2, 14.2, 1.2, walnut); // driver bench
  m.box([-20.5, 0, bodyZ + 3.2], 1.2, 18.8, 5.2, oak);
  for (const s of [-1, 1]) {
    m.box([-20.7, s * 8.9, bodyZ + 3.2], 1.6, 1.8, 5.6, darkIron);
  }

  // Stacked merchant cargo visible at back and front
  if (isSaracen) {
    // Rich spice amphorae, silk bales, and gilded chest
    drawAmphora(m, [-17.5, -4.6, bodyZ + 0.7], 1.15, terracotta);
    drawAmphora(m, [-17.0, 4.4, bodyZ + 0.7], 1.05, brass);
    drawTreasureChest(m, [-15.2, 0.2, bodyZ + 3.2], 6.4, 6.2, 5.2, true);
    m.orb([-2.2, 0, bodyZ + 3.2], 4.5, 6.4, 3.2, silkCrimson, 10);
    m.rod([-2.2, -5.8, bodyZ + 3.2], [-2.2, 5.8, bodyZ + 3.2], 0.55, gold, 0.55, 6);
  } else {
    // Sturdy grain sacks, oak barrels, and iron-banded gold bullion chest
    drawBarrel(m, [-17.6, -4.8, bodyZ + 4.1], 2.8, 6.8);
    drawTreasureChest(m, [-16.6, 3.2, bodyZ + 3.2], 6.8, 6.6, 5.4, false);
    m.orb([-12.5, -4.0, bodyZ + 3.2], 3.4, 3.8, 2.8, parchment, 9);
    m.orb([-1.5, 0, bodyZ + 3.2], 4.2, 5.8, 3.2, flax, 10);
    // Gleaming gold bullion bar stack peeking under front edge
    m.box([-14.2, 3.2, bodyZ + 6.4], 3.2, 2.0, 1.3, gold);
  }

  // Arched wooden ribs supporting the merchant canopy
  const ribX = [-19.5, -12.0, -4.5, 3.0];
  const archHalfW = 9.4;
  const archBaseZ = bodyZ + 8.3;
  const archPeakZ = bodyZ + 21.8;
  for (const rx of ribX) {
    const pts: V[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * (i / 8);
      pts.push([rx, Math.cos(a) * archHalfW, archBaseZ + Math.sin(a) * (archPeakZ - archBaseZ)]);
    }
    m.tube(pts, [0.58], isSaracen ? gold : darkWood, 6);
  }

  // Crisp arched woven canopy (m.drape) with cultural stripe pattern
  const uSegs = 10;
  const vSegs = 11;
  const canopyGrid: V[][] = [];
  for (let vi = 0; vi < vSegs; vi++) {
    const v = vi / (vSegs - 1);
    const a = Math.PI * v;
    const yBase = Math.cos(a) * (archHalfW + 0.55);
    const zBase = archBaseZ + Math.sin(a) * (archPeakZ - archBaseZ + 0.55);
    // Slightly drooping scalloped edge along sides
    const edgeDrop = vi === 0 || vi === vSegs - 1 ? 2.2 : vi === 1 || vi === vSegs - 2 ? 0.8 : 0;
    const row: V[] = [];
    for (let ui = 0; ui < uSegs; ui++) {
      const u = ui / (uSegs - 1);
      const x = -20.2 + u * 24.2;
      // Subtle taut fabric sag between wooden ribs
      const ribWave = Math.abs(Math.sin(u * Math.PI * 3));
      const sag = 0.55 * ribWave * Math.sin(a);
      const scallop = edgeDrop * (0.6 + 0.4 * Math.abs(Math.sin(u * Math.PI * 6)));
      row.push([x, yBase, zBase - sag - scallop]);
    }
    canopyGrid.push(row);
  }
  m.drape(canopyGrid, mat(team, MAT_CLOTH), canopySampler(team, isSaracen));

  // Saracen golden ridge finial & merchant pennant
  if (isSaracen) {
    m.orb([-8, 0, archPeakZ + 1.2], 1.2, 1.2, 1.2, gold, 8);
    m.rod([-8, 0, archPeakZ + 1.2], [-8, 0, archPeakZ + 4.8], 0.4, gold, 0.08, 6);
    m.orb([-8, 0, archPeakZ + 4.8], 0.9, 0.9, 0.9, brass, 6);
  } else {
    // Coiled rope hanging on front side stake
    m.orb([4.2, 10.6, bodyZ + 5.8], 1.9, 0.8, 1.9, flax, 8);
  }

  // Hanging brass lantern on front-right stake
  const lanPos: V = [4.9, 10.3, bodyZ + 9.2 + Math.sin(roll * 2) * 0.25];
  m.rod([4.5, 9.4, bodyZ + 11.4], plus(lanPos, 0, 0, 1.3), 0.35, darkIron, 0.3, 5);
  m.orb(lanPos, 1.15, 1.15, 1.45, emberCore, 7);
  m.rod(plus(lanPos, 0, 0, 1.1), plus(lanPos, 0, 0, 1.85), 1.0, darkIron, 0.4, 6);

  // ========== Articulated Pack Mule / Draft Pony ==========
  const muleBob = walk ? 0.65 * Math.sin(roll * 2) : 0;
  const muleX = 19.2;
  const bellyZ = 14.0 + muleBob;
  const coat = isSaracen ? mixColor(muleCoat, 0xa8845a, 0.45) : muleCoat;

  // Muscular barrel torso (rump -> barrel -> chest)
  m.tube(
    [
      [muleX - 6.8, 0, bellyZ + 0.2],
      [muleX - 2.6, 0, bellyZ - 0.1],
      [muleX + 2.4, 0, bellyZ + 0.1],
      [muleX + 6.0, 0, bellyZ + 1.0],
    ],
    [3.35, 3.85, 3.65, 3.3],
    coat,
    12,
    1.15
  );
  // Leather saddle pad & team-colored draft blanket
  m.lathe(
    [muleX - 4.0, 0, bellyZ + 2.2],
    [muleX + 2.2, 0, bellyZ + 2.2],
    [
      [0, 3.7],
      [0.5, 3.9],
      [1, 3.7],
    ],
    mat(team, MAT_CLOTH),
    12,
    0.85
  );
  // Thick padded leather breast collar & breeching straps linked to cart shafts
  m.rod([muleX + 4.8, 0, bellyZ + 0.8], [muleX + 6.2, 0, bellyZ + 1.4], 3.7, darkLeather, 3.3, 12);
  for (const s of [-1, 1]) {
    // Trace strap linking collar to shaft
    m.rod([muleX + 4.8, s * 3.8, bellyZ + 0.6], [10.8, s * 6.8, bodyZ + 0.5], 0.48, tanLeather, 0.42, 5);
    // Saddle belly band
    m.rod([muleX - 0.8, s * 3.9, bellyZ + 2.4], [muleX - 0.8, s * 3.7, bellyZ - 3.6], 0.48, darkLeather, 0.45, 5);
    // Shaft loop strap
    m.rod([muleX - 0.8, s * 3.9, bellyZ + 0.8], [muleX - 0.8, s * 5.9, 12.6 + bounce * 0.5], 0.42, leather, 0.4, 5);
    // Brass harness stud on collar
    m.orb([muleX + 5.2, s * 3.4, bellyZ + 1.5], 0.6, 0.48, 0.6, brass, 6);
  }

  // Articulated 4-leg stride synchronized with cart wheel roll
  const legs: readonly { hx: number; hy: number; phaseOff: number }[] = [
    { hx: muleX + 4.4, hy: -2.4, phaseOff: 0 },
    { hx: muleX + 4.4, hy: 2.4, phaseOff: Math.PI },
    { hx: muleX - 5.2, hy: -2.4, phaseOff: Math.PI * 0.65 },
    { hx: muleX - 5.2, hy: 2.4, phaseOff: Math.PI * 1.65 },
  ];
  for (const leg of legs) {
    const a = walk ? Math.sin(roll * 2 + leg.phaseOff) : 0;
    const lift = walk ? Math.max(0, Math.cos(roll * 2 + leg.phaseOff)) * 2.1 : 0;
    const hip: V = [leg.hx, leg.hy, bellyZ - 1.2];
    const knee: V = [leg.hx + a * 2.4 + (leg.hx > muleX ? 0.4 : -0.6), leg.hy, 6.6 + lift * 0.65];
    const hoof: V = [leg.hx + a * 3.9, leg.hy, 1.0 + lift];
    m.rod(hip, knee, 1.35, coat, 0.92, 7);
    m.rod(knee, hoof, 0.88, muleDark, 0.78, 7);
    m.orb(hoof, 1.0, 0.92, 0.75, muleHoof, 6);
  }

  // Arched mule neck & bobbing head
  const headNod = walk ? Math.sin(roll * 2 + 0.4) * 1.1 : 0;
  const neckTop: V = [muleX + 9.2, 0, 22.8 + muleBob + headNod];
  m.tube(
    [
      [muleX + 4.9, 0, bellyZ + 1.8],
      [muleX + 7.2, 0, 19.2 + muleBob + headNod * 0.5],
      neckTop,
    ],
    [2.75, 2.25, 1.85],
    coat,
    10
  );
  // Dark cropped mane crest
  m.tube(
    [
      [muleX + 4.2, 0, bellyZ + 4.0],
      [muleX + 6.4, 0, 21.0 + muleBob + headNod * 0.5],
      [muleX + 8.6, 0, 24.4 + muleBob + headNod],
    ],
    [0.85, 0.78, 0.62],
    muleDark,
    6
  );
  // Tapered muzzle & soft pale snout
  const snout: V = [muleX + 13.6, 0, 20.6 + muleBob + headNod * 1.15];
  m.tube([plus(neckTop, 0.3, 0, 0.6), lerp(neckTop, snout, 0.55), snout], [2.05, 1.58, 1.2], coat, 9);
  m.orb(snout, 1.18, 1.12, 1.1, muleMuzzle, 7);
  // Bridle leather strap + brass bit
  m.rod(plus(snout, -1.6, -1.3, 0.2), plus(snout, -1.6, 1.3, 0.2), 0.38, darkLeather, 0.38, 5);
  for (const s of [-1, 1]) {
    // Reins looping back to cart front rail
    m.tube(
      [
        plus(snout, -1.4, s * 1.3, 0.1),
        [muleX + 4.0, s * 4.5, 17.5 + bounce * 0.5],
        [5.2, s * 4.8, bodyZ + 8.2],
      ],
      [0.24],
      darkLeather,
      4
    );
    // Pointed mule ears (slightly taller and more expressive!)
    m.rod(plus(neckTop, 0.2, s * 1.15, 1.4), plus(neckTop, -0.7, s * 1.75, 4.9), 0.72, coat, 0.18, 6);
    // Dark expressive eye
    m.orb(plus(neckTop, 1.6, s * 1.45, 0.85), 0.4, 0.36, 0.36, black, 6);
  }
  // Swishing tail
  const tailSway = walk ? Math.sin(roll * 2) * 1.6 : 0.4;
  m.tube(
    [
      [muleX - 8.4, 0, bellyZ + 1.0],
      [muleX - 10.6, tailSway * 0.6, bellyZ - 1.6],
      [muleX - 11.4, tailSway, bellyZ - 5.2],
    ],
    [0.68, 0.55, 0.35],
    muleDark,
    6
  );
}

/** Elevated Bombard Cannon with turned bronze barrel, brass astragals, trunnions, oak carriage & heroic gunner. */
function drawBombardCannon(m: Model, p: ActorPose): void {
  const { team, phase } = p;
  const isSaracen = p.civ === 'saracens';
  const walk = p.state === 'walk';
  const { kick, reload } = actionAt(p);
  const roll = walk ? phase * tau : 0;
  const r = wheelRadius('bombard_cannon');
  const side = 14;
  const bounce = walk ? 0.5 * Math.sin(2 * roll) : 0;
  const shift = -3.26 * kick;

  // Forged iron axle & large 12-spoke carriage wheels
  m.rod([2 + shift, -side, r], [2 + shift, side, r], 2.1, darkIron, 2.1, 10);
  for (const d of [-1, 1]) {
    wheel(m, 2 + shift, side * d, r, roll + shift / r, true);
  }

  // Heavy stepped oak carriage cheeks, trail transoms, iron banding & heraldic side plate
  for (const s of [-1, 1]) {
    // Tapered trail beam down to ground spade
    m.rod([-31 + shift, s * 4.2, 2.3], [10 + shift, s * 8.2, 14.3 + bounce], 2.85, walnut, 3.65, 8);
    // Iron trail reinforcement straps
    m.rod([-32 + shift, s * 4.1, 1.8], [-25 + shift, s * 4.8, 3.9], 2.95, darkIron, 2.8, 8);
    m.box([-18 + shift, s * 5.6, 6.2 + bounce * 0.4], 2.0, 5.2, 4.6, iron);
    // Stepped cheek block cradling trunnions
    m.box([1 + shift, s * 7.2, 14.2 + bounce], 22, 4.8, 6.2, oak);
    m.box([-5 + shift, s * 7.2, 16.4 + bounce], 10, 5.0, 3.6, walnut);
    // Iron strap over cheek & trunnion cap
    m.box([1 + shift, s * 7.3, 17.5 + bounce], 3.8, 5.4, 1.2, darkIron);
    m.box([9 + shift, s * 7.3, 14.2 + bounce], 2.2, 5.2, 6.6, darkIron);
    // Team-colored cheek shield panel with brass trim rivets
    m.box([1 + shift, s * 9.65, 14.7 + bounce], 15.8, 0.72, 3.4, mat(team, MAT_CLOTH));
    for (const rx of [-5, 1, 7]) {
      m.orb([rx + shift, s * 10.1, 14.7 + bounce], 0.52, 0.42, 0.52, gold, 6);
    }
  }
  // Trail cross-transoms & stacked spare iron cannonballs
  m.box([-25 + shift, 0, 3.8], 4.5, 9.6, 3.2, walnut);
  m.box([-9 + shift, 0, 9.2 + bounce * 0.5], 4.5, 13.5, 3.6, oak);
  m.box([-28.5 + shift, 0, 2.2], 2.2, 11.2, 3.4, darkIron); // recoil spade
  // Three stacked dark iron shot nestled between rear cheeks
  for (const bx of [-12, -16.2]) {
    m.orb([bx + shift, -1.6, 8.2], 2.0, 2.0, 2.0, darkIron, 8);
  }
  m.orb([-14 + shift, 1.8, 8.2], 2.0, 2.0, 2.0, iron, 8);

  // Richly turned hammered-bronze Bombard barrel with ornamental brass bands & lifting dolphins
  const back = -15 + shift - 4.6 * kick;
  const at = (x: number, y = 0, z = 0): V => [back + x, y, 15.7 + x * (0.19 + 0.074 * kick) + z + bounce];
  // Iron trunnion axle
  m.rod(at(16, -10.5), at(16, 10.5), 3.1, darkIron, 3.1, 12);
  // Cascabel breech knob & neck ring
  m.orb(at(-2.2), 2.75, 2.75, 2.75, brass, 10);
  m.rod(at(-0.6), at(1.2), 1.9, agedBronze, 2.35, 10);
  // Main turned bronze barrel (subtle longitudinal fluting near breech)
  m.lathe(
    at(0),
    at(49),
    [
      [0, 0],
      [0.02, 4.5],
      [0.07, 6.85],
      [0.33, 6.62],
      [0.39, 5.68],
      [0.78, 4.64],
      [0.9, 4.95],
      [0.96, 5.68],
      [1, 5.64],
      [1, 3.55],
      [0.94, 3.55],
    ],
    gunBronze,
    18
  );
  // Breech bolster rivets
  for (let i = 0; i < 6; i++) {
    const a = (i * tau) / 6;
    m.orb(at(12, Math.sin(a) * 6.58, Math.cos(a) * 6.58), 0.92, 0.72, 0.72, gold, 7);
  }
  // Reinforced ornamental brass astragal bands along barrel
  for (const [a, d] of [
    [3, 7.36],
    [8.2, 7.24],
    [16, 7.02],
    [20.2, 6.32],
    [33, 5.64],
    [43.8, 5.76],
    [47.1, 6.26],
  ]) {
    m.rod(at(a), at(a + 1.2), d, agedBronze, d, 16);
    m.rod(at(a + 1.0), at(a + 1.65), d + 0.16, brass, d - 0.05, 16);
  }
  // Touch-hole vent pan with priming glow during ignition
  m.box(at(6, 0, 6.95), 2.8, 2.2, 1.0, brass);
  if (kick > 0.15) {
    m.orb(at(6, 0, 7.8), 2.2 * kick, 2.2 * kick, 2.8 * kick, emberFlame, 8);
    m.orb(at(49.5, 0, 0), 5.4 * kick, 5.4 * kick, 5.4 * kick, emberCore, 9);
  }
  // Recessed bore with bright turned brass muzzle lip and deep black bore
  m.rod(at(48.75), at(49.06), 3.74, iron, 3.66, 16);
  m.rod(at(49.06), at(49.2), 2.95, cannonBore, 2.86, 16);
  // Sculpted gilded dolphin lifting handles astride barrel center
  for (const s of [-1, 1]) {
    m.tube(
      [
        at(10.5, s * 3.55, 5.3),
        at(12.6, s * 3.85, 7.6),
        at(15.2, s * 3.65, 5.5),
      ],
      [0.72, 0.85, 0.72],
      gold,
      7
    );
  }

  // ========== Heroic Realistic Bombard Gunner with Cultural Identity ==========
  const gx = -20 - 3 * kick;
  const gy = -12.68;
  const skin = isSaracen ? skinWarm : skinLight;
  const tunicMat = isSaracen ? mat(team, MAT_QUILTED) : mat(team, MAT_CLOTH);
  const stepBob = walk ? 1.1 * Math.sin(roll * 2) : 0;
  const torsoLean = reload * 4.2 - kick * 2.2;
  const pelvis: V = [gx, gy, 15.5 + stepBob * 0.4];
  const shoulders: V = [gx + 1.8 + torsoLean, gy, 26.8 + stepBob - 3.8 * reload];

  // Realistic articulated legs & cuffed leather boots
  for (const s of [-1, 1]) {
    const stride = walk ? s * 6.5 * Math.cos(roll) : s * 3.6;
    const lift = walk ? 2.6 * Math.max(0, -s * Math.sin(roll)) : 0;
    const foot: V = [gx + stride, gy + s * 2.4, 1.8 + lift];
    const knee: V = [gx + stride * 0.55 + 1.8 + 2.4 * reload, gy + s * 2.45, 9.6 + lift * 0.4];
    m.rod(plus(pelvis, 0, s * 2.1, -0.5), knee, 2.35, isSaracen ? flax : darkLeather, 1.82, 8);
    m.rod(knee, foot, 1.8, isSaracen ? tanLeather : leather, 1.48, 8);
    m.orb(plus(foot, 0.9, 0, -0.4), 2.75, 1.55, 1.35, darkLeather, 8);
  }

  // Sculpted torso (tabard/kaftan, cinched leather apron & brass-buckled belt)
  m.lathe(
    plus(pelvis, 0, 0, -1.8),
    shoulders,
    [
      [0, 4.1],
      [0.28, 3.85],
      [0.72, 4.95],
      [1, 4.3],
    ],
    tunicMat,
    12,
    1.18
  );
  // Leather artillery apron (Britons) or embroidered silk waist sash (Saracens)
  m.rod(plus(pelvis, 0, 0, 1.0), plus(pelvis, 0.5, 0, 3.4), 4.45, isSaracen ? silkCrimson : darkLeather, 4.35, 12);
  m.box(plus(pelvis, 4.2, 0, 2.2), 1.0, 2.0, 1.7, gold); // brass belt buckle
  if (!isSaracen) {
    m.panel(
      [
        plus(pelvis, 3.2, -2.9, 1.8),
        plus(pelvis, 3.2, 2.9, 1.8),
        plus(pelvis, 2.4, 3.2, -4.6),
        plus(pelvis, 2.4, -3.2, -4.6),
      ],
      tanLeather
    );
  }
  // Collar / gorget ring
  m.orb(plus(shoulders, 0.3, 0, 0.8), 3.6, 4.1, 1.65, isSaracen ? gold : darkSteel, 10);

  // Arms & glowing linstock match
  for (const s of [-1, 1]) {
    const sh = plus(shoulders, -0.4, s * 4.5, -0.8);
    const hand: V =
      s > 0
        ? [gx + 8.5 + 3.2 * reload - 1.5 * kick, gy + 5.2, 19.6 + 2.2 * reload + kick * 2.5]
        : [gx + 4.5 + 2.8 * reload, gy - 4.4, 19.2 + 1.5 * reload];
    const elbow: V = lerp(sh, hand, 0.52);
    elbow[0] -= 1.8;
    elbow[1] += s * 2.0;
    elbow[2] -= 1.6;
    m.rod(sh, elbow, 2.05, isSaracen ? flax : tunicMat, 1.65, 8);
    m.rod(elbow, hand, 1.6, isSaracen ? leather : skin, 1.32, 8);
    m.orb(hand, 1.35, 1.28, 1.35, darkLeather, 7);
    if (s > 0) {
      // Glowing linstock match stick raised to the touch-hole
      const tip = at(5.6, -2.2, 7.2 + kick * 3.4);
      m.rod(hand, tip, 0.58, oak, 0.44, 6);
      m.orb(tip, 0.92, 0.92, 1.25, emberFlame, 7);
      m.orb(plus(tip, 0, 0, 0.4), 0.52, 0.52, 0.68, emberCore, 6);
    }
  }

  // Head, facial features, beard & distinct cultural headgear
  const head: V = plus(shoulders, 1.1, 0, 5.2);
  m.orb(head, 3.05, 3.0, 3.45, skin, 11);
  // Sculpted nose & dark eyes
  m.orb(plus(head, 2.9, 0, -0.1), 0.72, 0.68, 0.85, skin, 6);
  for (const s of [-1, 1]) {
    m.orb(plus(head, 2.55, s * 1.1, 0.65), 0.34, 0.38, 0.28, black, 5);
  }
  // Full dark beard (Saracens) or trimmed mustache/jaw stubble (Britons)
  if (isSaracen) {
    m.orb(plus(head, 1.85, 0, -1.55), 1.85, 2.15, 1.95, black, 8);
    // Wrapped team turban over gilded conical cap
    m.orb(plus(head, 0.1, 0, 2.2), 4.15, 4.15, 2.7, mat(team, MAT_CLOTH), 12);
    m.rod(plus(head, 0.1, 0, 1.3), plus(head, 0.1, 0, 2.65), 4.28, ivory, 4.12, 12);
    m.rod(plus(head, 0.1, 0, 2.8), plus(head, 0.1, 0, 5.2), 2.15, gold, 0.65, 10);
    m.orb(plus(head, 3.85, 0, 2.2), 0.7, 0.85, 0.95, gold, 7); // turban jewel brooch
  } else {
    m.orb(plus(head, 2.15, 0, -1.25), 1.1, 1.75, 0.85, walnut, 7);
    // Steel kettle/morion helm with broad riveted brim
    m.lathe(
      plus(head, 0.1, 0, 1.4),
      plus(head, 0.1, 0, 4.8),
      [
        [0, 5.1],
        [0.14, 5.05],
        [0.24, 3.4],
        [0.72, 2.95],
        [1, 0.75],
      ],
      polishedSteel,
      14
    );
    m.rod(plus(head, 0.1, 0, 1.85), plus(head, 0.1, 0, 2.45), 3.7, brass, 3.55, 12);
  }
}

/** Heavy wheeled chassis shared by Ram, Scorpion, Mangonel/Onager, and Trebuchet. */
function drawChassis(
  m: Model,
  r: number,
  side: number,
  bounce: number,
  roll: number,
  wood: number,
  team: number,
  heavyIron = false
): void {
  for (const x of [-16, 16]) {
    m.rod([x, -side, r], [x, side, r], 1.98, heavyIron ? darkIron : iron, 1.98, 10);
    for (const d of [-1, 1]) {
      wheel(m, x, side * d, r, roll, heavyIron);
    }
  }
  for (const s of [-1, 1]) {
    m.box([0, s * 9, 10 + bounce], 47, 4.2, 5.5, wood);
    m.box([0, s * 11.2, 11 + bounce], 47, 0.68, 1.42, heavyIron ? darkIron : oak);
    for (const x of [-20, -6, 7, 20]) {
      m.box([x, s * 9, 10 + bounce], 1.9, 4.65, 6.05, heavyIron ? darkIron : iron);
    }
    // Team heraldic side plate with brass rivets
    m.box([0, s * 11.55, 11.1 + bounce], 10.6, 0.92, 3.55, mat(team, MAT_CLOTH));
    for (const rx of [-3.8, 3.8]) {
      m.orb([rx, s * 12.1, 11.1 + bounce], 0.48, 0.4, 0.48, gold, 6);
    }
  }
  for (const s of [-1, 1]) {
    m.box([16 * s, 0, 9.8 + bounce], 4.2, 19.2, 4.2, walnut);
  }
}

/** Sculpted Battering Ram & iron-plated Capped Ram with chain-slung log & horned prow. */
function drawRam(m: Model, p: ActorPose, bounce: number, roll: number, release: number): void {
  const { type, team, phase } = p;
  const isSaracen = p.civ === 'saracens';
  const cap = type === 'capped_ram';
  const wood = cap ? darkWood : walnut;

  drawChassis(m, wheelRadius(type), 16, bounce, roll, wood, team, cap);

  // Massive swinging oak ram log slung on vertical iron chains
  const nose = 22 + release * 14;
  const logZ = 18.0 + bounce + release * 0.8;
  m.rod([nose - 43, 0, logZ], [nose, 0, logZ], 4.75, walnut, 4.9, 14);
  for (const f of [-3, -9, -20, -31]) {
    m.rod([nose + f, 0, logZ], [nose + f + 2.1, 0, logZ], 5.18, cap ? darkIron : iron, 5.18, 14);
  }
  // Iron suspension chains from ridge beam to log
  for (const cx of [-11, 11]) {
    for (const s of [-1, 1]) {
      m.rod([cx, s * 2.2, 34.4 + bounce], [cx + release * 7, s * 3.8, logZ + 3.2], 0.55, darkIron, 0.5, 5);
    }
  }
  // Sculpted forged-steel / gilded ram's head prow
  const prowInk = cap ? gold : polishedSteel;
  const capInk = cap ? darkSteel : iron;
  m.lathe(
    [nose - 1, 0, logZ],
    [nose + 8.5, 0, logZ],
    [
      [0, 5.3],
      [0.24, 5.85],
      [0.58, 4.8],
      [0.85, 3.25],
      [1, 1.4],
    ],
    prowInk,
    14
  );
  // Brow ridge, nostrils & fierce curled horns (extra dramatic on Capped Ram!)
  m.orb([nose + 4.8, 0, logZ + 2.2], 2.2, 2.8, 1.9, capInk, 8);
  for (const s of [-1, 1]) {
    m.orb([nose + 7.2, s * 1.4, logZ - 0.8], 0.7, 0.55, 0.6, darkIron, 6);
    if (cap) {
      m.tube(
        [
          [nose + 2.2, s * 3.2, logZ + 3.0],
          [nose - 0.8, s * 5.6, logZ + 4.6],
          [nose - 3.6, s * 6.2, logZ + 2.2],
          [nose - 2.0, s * 5.2, logZ - 0.2],
        ],
        [1.45, 1.18, 0.9, 0.45],
        gold,
        8
      );
    } else {
      m.tube(
        [
          [nose + 2.2, s * 3.0, logZ + 2.6],
          [nose - 0.2, s * 4.8, logZ + 3.4],
        ],
        [1.05, 0.42],
        iron,
        6
      );
    }
  }

  // Timber A-frame supports, shingled penthouse roof, iron strapping & hanging skirt
  for (const s of [-1, 1]) {
    for (const x of [-18, 0, 18]) {
      m.box([x, s * 10, 18.5 + bounce], 3.0, 3.0, 19.0, oak);
      m.rod([x, s * 10, 26 + bounce], [x, 0, 34.4 + bounce], 1.9, leather, 1.7, 7);
    }
    // Hanging hide or riveted chainmail skirt shielding crew legs
    const skirtMat = cap ? chainmail : leather;
    m.drape(
      [
        [
          [-22, s * 12.8, 23.2 + bounce],
          [0, s * 12.8, 23.2 + bounce],
          [22, s * 12.8, 23.2 + bounce],
        ],
        [
          [-22, s * 13.8, 12.4 + bounce],
          [0, s * 13.8, 12.4 + bounce],
          [22, s * 13.8, 12.4 + bounce],
        ],
      ],
      skirtMat
    );
    // Shingled overlapping pitched penthouse roof planks
    const planks = 9;
    for (let j = 0; j < planks; j++) {
      const x = -23 + 5.12 * j;
      const step = (j % 2) * 0.28;
      const pInk = cap ? (j % 2 ? darkIron : iron) : j % 2 ? wood : oak;
      m.panel(
        [
          [x, 0, 35.2 + step + bounce],
          [x + 5.05, 0, 35.2 + step + bounce],
          [x + 5.05, s * 14.3, 25.0 + step + bounce],
          [x, s * 14.3, 25.0 + step + bounce],
        ],
        pInk
      );
      if (cap || j % 3 === 0) {
        m.rod([x, 0, 35.7 + bounce], [x, s * 14.4, 25.3 + bounce], cap ? 1.05 : 0.72, cap ? darkSteel : iron, 0.7, 6);
        if (cap) {
          m.orb([x, s * 7.2, 30.6 + bounce], 0.78, 0.78, 0.78, gold, 6);
        }
      }
    }
    // Team-color eave valance board with gilded studs
    m.box([0, s * 13.4, 25.1 + bounce], 47.2, 2.15, 3.65, mat(team, MAT_CLOTH));
    for (let x = -20; x <= 20; x += 8) {
      m.orb([x, s * 14.6, 25.1 + bounce], 0.78, 0.65, 0.78, gold, 6);
    }
  }
  // Heavy iron-shod ridge beam & end gable shields
  m.box([0, 0, 35.6 + bounce], 47, 3.1, 2.8, cap ? darkIron : iron);
  for (const gx of [-22.6, 22.6]) {
    m.panel(
      [
        [gx, -12.6, 25.2 + bounce],
        [gx, 12.6, 25.2 + bounce],
        [gx, 0, 35.2 + bounce],
      ],
      cap ? darkSteel : walnut
    );
    if (cap) {
      m.orb([gx + Math.sign(gx) * 0.5, 0, 30.0 + bounce], 1.8, 2.6, 2.6, gold, 8);
    }
  }
  // Fluttering heraldic war banners atop the roof ridge
  drawBanner(m, [-19, 0, 36.2 + bounce], 12.5, 13, 6.2, team, phase, isSaracen);
  if (cap) {
    drawBanner(m, [18, 0, 36.2 + bounce], 10.0, 10, 5.2, team, phase + 0.3, isSaracen);
  }
}

/** Sleek Torsion Scorpion Ballista with twin bronze-capped sinew coils, curved ash arms & forged bolt. */
function drawScorpion(m: Model, p: ActorPose, bounce: number, roll: number, release: number): void {
  const { type, team, phase } = p;
  const isSaracen = p.civ === 'saracens';
  drawChassis(m, wheelRadius(type), 14, bounce, roll, walnut, team, false);

  // Sturdy pedestal stand with iron collar
  m.rod([0, 0, 10 + bounce], [0, 0, 21.5 + bounce], 4.2, walnut, 3.7, 10);
  m.rod([0, 0, 17.5 + bounce], [0, 0, 20 + bounce], 4.5, iron, 4.5, 10);

  // Grooved firing stock & iron trigger rail
  const stockZ = 21.5 + bounce;
  m.box([-1, 0, stockZ], 43, 5.2, 4.6, oak);
  m.box([-1, 0, stockZ + 2.45], 42, 2.1, 0.7, darkIron); // steel-lined bolt trough
  // Windlass rear crank handles
  m.rod([-22.5, -5.2, stockZ], [-22.5, 5.2, stockZ], 0.95, iron, 0.95, 7);
  for (const s of [-1, 1]) {
    m.rod([-22.5, s * 5.2, stockZ], [-24.5, s * 6.8, stockZ + 3.2], 0.65, oak, 0.55, 6);
  }

  // Heavy torsion crossbeam box
  m.box([12, 0, stockZ], 7.4, 24.5, 5.8, walnut);
  m.box([12, 0, stockZ + 3.0], 7.8, 25.0, 0.9, iron);
  m.box([12, 0, stockZ - 3.0], 7.8, 25.0, 0.9, iron);

  // Twin bronze-capped braided sinew torsion spring cylinders + flexed curved ash bow arms
  const armPull = release * 8.5;
  const stringX = -15.5 + 28 * release;
  for (const s of [-1, 1]) {
    const sx = 12.6;
    const sy = s * 9.0;
    // Braided flax/sinew torsion bundle inside bronze rings
    m.rod([sx, sy, stockZ - 4.2], [sx, sy, stockZ + 4.8], 2.75, flax, 2.75, 10);
    m.rod([sx, sy, stockZ - 5.2], [sx, sy, stockZ - 3.4], 3.55, brass, 3.55, 12);
    m.rod([sx, sy, stockZ + 3.4], [sx, sy, stockZ + 5.2], 3.55, brass, 3.55, 12);
    m.orb([sx, sy, stockZ + 5.3], 1.4, 1.4, 0.8, gold, 8);
    // Curved ash bow arm sweeping outward & flexing forward on release
    const tip: V = [1 + armPull, s * 22.8, stockZ + 2.6];
    m.tube(
      [
        [sx, sy, stockZ + 2.4],
        [7.5 + armPull * 0.45, s * 16.5, stockZ + 2.7],
        tip,
      ],
      [2.35, 1.65, 1.05],
      ashWood,
      8
    );
    m.orb(tip, 1.15, 1.15, 1.15, brass, 7);
    // Taut braided bowstring
    m.rod(tip, [stringX, 0, stockZ + 2.9], 0.58, flax, 0.58, 5);
  }

  // Heavy forged-steel bolt resting in trough with diamond head & feather fletching
  if (release < 0.45) {
    const bx = -16 + release * 10;
    const bz = stockZ + 3.1;
    m.rod([bx, 0, bz], [bx + 41, 0, bz], 0.92, oak, 0.85, 7);
    // Diamond-section heavy iron bolt head
    m.blade(
      [
        [bx + 39, 0, bz],
        [bx + 46, 0, bz],
      ],
      [2.25, 0.15],
      1.0,
      [0, 1, 0],
      polishedSteel,
      darkSteel
    );
    // Team-color fletching vanes
    for (const s of [-1, 1]) {
      m.panel(
        [
          [bx + 1, 0, bz],
          [bx + 7, 0, bz],
          [bx + 2, s * 2.2, bz + 1.2],
        ],
        s > 0 ? mat(team, MAT_CLOTH) : ivory
      );
    }
  }

  for (const s of [-1, 1]) {
    drawBanner(m, [-16, 9 * s, 13 + bounce], 11.5, 9, 5.2, team, phase + s * 0.12, isSaracen);
  }
}

/** Mangonel & iron-plated Onager with torsion flax skein, winch ratchet, throwing arm & burning pitch pot. */
function drawMangonel(m: Model, p: ActorPose, bounce: number, roll: number, release: number): void {
  const { type, team, phase } = p;
  const isSaracen = p.civ === 'saracens';
  const onager = type === 'onager';
  const wood = onager ? darkWood : walnut;

  drawChassis(m, wheelRadius(type), 14, bounce, roll, wood, team, onager);

  const pivot = 17.5 + bounce;
  const armLen = 32;
  const angle = -0.32 + release * 2.13;
  const pt = (l: number, y = 0): V => [-4 - l * Math.cos(angle), y, pivot + l * Math.sin(angle)];

  // Reinforced A-frame vertical uprights & padded cross stop-beam
  for (const s of [-1, 1]) {
    for (const x of [-20, 20]) {
      m.rod([x, 9 * s, 11 + bounce], pt(0, s * 8), 2.38, onager ? darkWood : oak, 2.15, 8);
    }
    m.rod([10, s * 9, 12 + bounce], [10, s * 8, 33 + bounce], 2.45, wood, 2.2, 8);
    // Iron side-plate gusset at torsion axle
    m.box(pt(0, s * 9.2), 6.2, 2.2, 6.2, onager ? darkIron : iron);
    // Onager gilded flank shields with team heraldry
    if (onager) {
      m.orb([2, s * 11.6, 20 + bounce], 4.2, 1.1, 4.2, mat(team, MAT_CLOTH), 10);
      m.orb([2, s * 12.1, 20 + bounce], 1.6, 0.7, 1.6, gold, 8);
    }
    // Rear winch ratchet wheels
    m.lathe(
      [-18, s * 11.6, 13.5 + bounce],
      [-18, s * 12.9, 13.5 + bounce],
      [
        [0, 3.3],
        [1, 3.3],
      ],
      iron,
      10
    );
  }
  // Padded horizontal crossbar bumper
  m.rod([10, -10.5, 33 + bounce], [10, 10.5, 33 + bounce], 2.95, walnut, 2.95, 10);
  m.rod([9.4, -5.2, 33 + bounce], [9.4, 5.2, 33 + bounce], 3.35, darkLeather, 3.35, 10); // leather cushion

  // Twisted braided flax torsion rope skein around axle
  m.rod(pt(0, -10.5), pt(0, 10.5), 2.35, flax, 2.35, 10);
  for (let i = -3; i <= 3; i++) {
    m.rod(pt(0, i * 2.5 - 0.5), pt(0, i * 2.5 + 0.5), 3.15, i % 2 ? parchment : flax, 3.15, 10);
  }

  // Iron-bound throwing arm & cupped steel sling bucket
  m.rod(pt(-9.5), pt(armLen), 2.85, onager ? darkWood : oak, 1.85, 8);
  for (const bandL of [6, 14, 22, 29]) {
    m.rod(pt(bandL), pt(bandL + 1.5), 2.9 - bandL * 0.03, onager ? brass : iron, 2.9 - bandL * 0.03, 8);
  }
  const cup = pt(armLen);
  m.orb(cup, 4.6, 5.3, 3.2, onager ? darkIron : iron, 10);
  m.orb(plus(cup, 0, 0, 0.8), 4.1, 4.6, 2.5, onager ? darkSteel : steel, 10);

  // Loaded projectile (granite boulder for Mangonel, flaming pitch-pot for Onager!)
  if (release < 0.55) {
    const stonePos = plus(cup, 0, 0, 3.8);
    if (onager) {
      m.orb(stonePos, 4.8, 4.8, 4.5, stoneDark, 10);
      m.orb(plus(stonePos, 0, 0, 3.1), 3.4, 3.4, 3.8, emberFlame, 9);
      m.orb(plus(stonePos, 0.6, -0.4, 5.2), 1.9, 1.9, 2.6, emberCore, 7);
    } else {
      m.orb(stonePos, 4.85, 4.7, 4.65, stoneGranite, 11);
    }
  }

  for (const s of [-1, 1]) {
    drawBanner(m, [-16, 9 * s, 13 + bounce], 11.5, 9, 5.2, team, phase + s * 0.14, isSaracen);
  }
}

/** Counterweight Trebuchet: compact packed wain OR towering unpacked A-frame war engine. */
function drawTrebuchet(m: Model, p: ActorPose, bounce: number, roll: number, release: number): void {
  const { type, team, phase } = p;
  const isSaracen = p.civ === 'saracens';
  const tall = !p.packed;

  drawChassis(m, wheelRadius(type), 14, bounce, roll, walnut, team, tall);

  if (!tall) {
    // ===== Packed Trebuchet: neatly disassembled beams, folded ballast box & coiled ropes =====
    m.box([0, 0, 14.5 + bounce], 34, 15.2, 5.2, darkWood);
    m.box([-10, 0, 20.5 + bounce], 12, 13.5, 9.2, walnut);
    for (const s of [-4.2, 4.2]) {
      m.box([-10, s, 20.5 + bounce], 12.6, 1.4, 9.8, iron);
    }
    // Stacked timber truss beams lashed down with iron bands & rope
    for (const y of [-4.5, 0, 4.5]) {
      m.rod([-22, y, 22 + bounce], [22, y, 24.5 + bounce], 1.95, oak, 1.85, 8);
    }
    for (const bx of [-12, 8]) {
      m.rod([bx, -6.8, 22.8 + bounce], [bx, 6.8, 22.8 + bounce], 0.8, flax, 0.8, 6);
    }
    // Spare granite boulder tucked in front cradle + coiled hoist rope
    m.orb([14, 0, 17.5 + bounce], 3.8, 3.8, 3.6, stoneGranite, 9);
    m.orb([3, 7.2, 18.5 + bounce], 2.5, 1.1, 2.5, flax, 8);
    // Furled team banner bundle strapped along side
    m.rod([-16, 8.2, 17 + bounce], [14, 8.2, 17 + bounce], 1.6, mat(team, MAT_CLOTH), 1.4, 8);
    m.rod([-16, -8.2, 17 + bounce], [14, -8.2, 17 + bounce], 1.6, mat(team, MAT_CLOTH), 1.4, 8);
    return;
  }

  // ===== Unpacked Trebuchet: towering A-frame truss, ballast box, long tapering beam & dual pennants =====
  const pivot = 54;
  const armLen = 44;
  const angle = -0.64 + release * 2.5;
  const pt = (l: number, y = 0): V => [-4 - l * Math.cos(angle), y, pivot + l * Math.sin(angle)];

  for (const s of [-1, 1]) {
    // Main towering A-frame timber legs with forged iron gussets & bolts
    for (const x of [-20, 20]) {
      const foot: V = [x, 9 * s, 11];
      const top: V = pt(0, s * 8);
      m.rod(foot, top, 2.55, oak, 2.25, 8);
      for (let j = 0; j < 3; j++) {
        const a = lerp(foot, top, 0.28 + j * 0.28);
        m.rod(a, plus(a, 0.72, 0, 2.2), 2.85, darkIron, 2.85, 8);
      }
    }
    // Center king-post strut
    m.rod([0, 9.2 * s, 11], pt(0, s * 8.4), 1.9, walnut, 1.75, 7);
    // Iron pivot bearing & end flange
    m.rod(pt(0, s * 11.4), pt(0, s * 7), 3.6, iron, 3.6, 10);
    m.orb(pt(0, s * 11.8), 1.4, 1.0, 1.4, gold, 8);
    // Braided hoist rigging cable
    m.rod([-19, 9 * s, 13], pt(0, s * 8), 0.78, flax, 0.78, 5);
  }
  // Horizontal cross-braces locking the A-frame together
  m.rod([-11, -8.5, 32], [-11, 8.5, 32], 1.7, walnut, 1.7, 7);
  m.rod([6, -8.5, 32], [6, 8.5, 32], 1.7, walnut, 1.7, 7);

  // Main forged iron pivot axle
  m.rod(pt(0, -10.5), pt(0, 10.5), 2.3, darkIron, 2.3, 10);

  // Long tapering iron-banded throwing arm
  m.rod(pt(-12), pt(armLen), 3.05, oak, 1.65, 8);
  for (const bL of [-6, 10, 24, 38]) {
    m.rod(pt(bL), pt(bL + 1.6), 3.0 - bL * 0.025, darkIron, 2.95 - bL * 0.025, 8);
  }
  // Forged steel release prong at tip
  m.rod(pt(armLen), plus(pt(armLen), 1.8, 0, 1.6), 0.85, polishedSteel, 0.3, 6);

  // Heavy hanging iron-strapped ballast counterweight box
  const cwPivot = pt(-11.5);
  const cwCenter = plus(cwPivot, 0, 0, -10.5);
  for (const s of [-1, 1]) {
    m.rod(plus(cwPivot, 0, s * 2.5, 0), plus(cwCenter, 0, s * 4.5, 5.5), 1.35, darkIron, 1.25, 7);
  }
  m.box(cwCenter, 10.8, 14.4, 12.6, walnut);
  for (const i of [-4.2, 0, 4.2]) {
    m.box(plus(cwCenter, 0, i, 0), 11.4, 1.5, 13.1, darkIron);
  }
  // Team emblem on counterweight flank
  for (const s of [-1, 1]) {
    m.box(plus(cwCenter, 0, s * 7.4, 0), 6.2, 0.65, 5.6, mat(team, MAT_CLOTH));
  }

  // Rope sling cords & loaded leather stone pouch
  const tip = pt(armLen);
  const pouch: V = plus(tip, 10, 0, -8.5);
  for (const i of [-1, 1]) {
    m.rod(tip, plus(pouch, 0, i * 2.6, 0.6), 0.52, flax, 0.52, 5);
  }
  if (release < 0.42) {
    m.orb(pouch, 3.8, 3.8, 2.8, leather, 8);
    m.orb(plus(pouch, 0, 0, 1.5), 3.3, 3.2, 3.0, stoneGranite, 9);
  }

  // Rear winched trigger frame
  m.rod([-22, -7.5, 11], [-22, 7.5, 11], 1.5, iron, 1.5, 8);

  // Dual billowing heraldic war pennants flying from frame shoulders
  for (const s of [-1, 1]) {
    drawBanner(m, pt(0, s * 8.4), 16, 14, 6.2, team, phase + s * 0.2, isSaracen);
  }
}

export function engine(m: Model, p: ActorPose): void {
  const { type, phase } = p;
  if (type === 'trade_cart') {
    drawTradeCart(m, p);
    return;
  }
  if (type === 'bombard_cannon') {
    drawBombardCannon(m, p);
    return;
  }
  const walk = p.state === 'walk';
  const { throw: release } = actionAt(p);
  const roll = walk ? phase * tau : 0;
  const bounce = walk ? 0.52 * Math.sin(2 * roll) : 0;
  if (type === 'battering_ram' || type === 'capped_ram') {
    drawRam(m, p, bounce, roll, release);
  } else if (type === 'scorpion') {
    drawScorpion(m, p, bounce, roll, release);
  } else if (type === 'trebuchet') {
    drawTrebuchet(m, p, bounce, roll, release);
  } else {
    drawMangonel(m, p, bounce, roll, release);
  }
}
