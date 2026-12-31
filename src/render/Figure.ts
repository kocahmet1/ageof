import type { ActorPose } from './ActorPose';
import type { CivId, ResourceType } from '../core/types';
import {
  Model,
  type V,
  type SurfaceSampler,
  plus,
  lerp,
  sub,
  addV,
  scaleV,
  cross,
  unit,
  mat,
  tint,
  mixColor,
  MAT_CLOTH,
  MAT_STEEL,
  MAT_GOLD,
  MAT_MAIL,
  MAT_LAMELLAR,
  MAT_QUILTED,
  MAT_EMISSIVE,
  steel,
  polishedSteel,
  darkSteel,
  bronze,
  brass,
  gold,
  paleGold,
  darkIron,
  chainmail,
  lamellarSteel,
  lamellarGold,
  leather,
  darkLeather,
  tanLeather,
  walnut,
  oak,
  ashWood,
  black,
  flax,
  ivory,
  parchment,
  linen,
  wool,
  crimson,
  maroon,
  skinLight,
  skinWarm,
  skinDeep,
} from './Model';
import { heroFigure } from './HeroModel';
import { tokatciFigure } from './TokatciModel';
import {
  type HelmStyle,
  type ShieldStyle,
  type WeaponStyle,
  drawHeadAndHelm,
  drawShield,
  drawWeapon,
  drawPauldron,
  drawMirrorDisc,
  drawFlowingCape,
  drawShoulderMantle,
} from './ArmorParts';

// ============================================================================
// Math & Kinematics Helpers
// ============================================================================

const TAU = Math.PI * 2;
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};
const pulse = (x: number, a: number, b: number, c: number, d: number) =>
  smooth((x - a) / Math.max(0.0001, b - a)) *
  (1 - smooth((x - c) / Math.max(0.0001, d - c)));
const dotV = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lenV = (a: V) => Math.hypot(a[0], a[1], a[2]);
const mixN = (a: number, b: number, k: number) => a + (b - a) * k;

/** Local orthonormal frame (f=forward, r=right, u=up) anchored at `o`. */
interface Frame {
  o: V;
  f: V;
  r: V;
  u: V;
}

const toLocal = (fr: Frame, x: number, y: number, z: number): V => [
  fr.o[0] + fr.f[0] * x + fr.r[0] * y + fr.u[0] * z,
  fr.o[1] + fr.f[1] * x + fr.r[1] * y + fr.u[1] * z,
  fr.o[2] + fr.f[2] * x + fr.r[2] * y + fr.u[2] * z,
];

const dirLocal = (fr: Frame, x: number, y: number, z: number): V => [
  fr.f[0] * x + fr.r[0] * y + fr.u[0] * z,
  fr.f[1] * x + fr.r[1] * y + fr.u[1] * z,
  fr.f[2] * x + fr.r[2] * y + fr.u[2] * z,
];

function makeFrame(origin: V, pitch: number, roll: number, yaw: number): Frame {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  // yaw around +z, pitch tilts +x forward/down (negative tilts +x up / torso back), roll tilts +y down
  const f: V = [cy * cp, sy * cp, -sp];
  const r0: V = [-sy, cy, 0];
  const u0: V = [cy * sp, sy * sp, cp];
  const r: V = [r0[0] * cr - u0[0] * sr, r0[1] * cr - u0[1] * sr, r0[2] * cr - u0[2] * sr];
  const u: V = [r0[0] * sr + u0[0] * cr, r0[1] * sr + u0[1] * cr, r0[2] * sr + u0[2] * cr];
  return { o: origin, f, r, u };
}

function buildBodyFrame(hip: V, chest: V, twist: number): Frame {
  const u = unit(sub(chest, hip));
  const c = Math.cos(twist);
  const s = Math.sin(twist);
  const fSeed: V = [c, s, 0];
  const fProj = sub(fSeed, scaleV(u, dotV(fSeed, u)));
  const f = lenV(fProj) > 0.01 ? unit(fProj) : [1, 0, 0] as V;
  const r = unit(cross(u, f));
  return { o: hip, f, r, u };
}

/** True analytic 2-bone IK solver with safe extension clamping. */
function solveIK(root: V, target: V, l1: number, l2: number, pole: V): V {
  const toT = sub(target, root);
  const rawD = lenV(toT);
  const minD = Math.abs(l1 - l2) + 0.08;
  const maxD = l1 + l2 - 0.08;
  const d = Math.max(minD, Math.min(maxD, rawD));
  const dir = rawD > 0.001 ? scaleV(toT, 1 / rawD) : [0, 0, -1] as V;
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const clamped = Math.max(-1, Math.min(1, cosA));
  const sinA = Math.sqrt(Math.max(0, 1 - clamped * clamped));
  const pProj = sub(pole, scaleV(dir, dotV(pole, dir)));
  const bendDir =
    lenV(pProj) > 0.01
      ? unit(pProj)
      : unit(cross(Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1], dir));
  return addV(addV(root, scaleV(dir, clamped * l1)), scaleV(bendDir, sinA * l1));
}

function cloth(rgb: number): number {
  return mat(rgb & 0xffffff, MAT_CLOTH);
}
function quilted(rgb: number): number {
  return mat(rgb & 0xffffff, MAT_QUILTED);
}

/** Wrap a world-space coordinate transform when the whole warrior collapses in `die`. */
function createDeathXform(phase: number): {
  active: boolean;
  collapse: number;
  toW: (p: V) => V;
  dirW: (d: V) => V;
  dropX: number;
  yawOff: number;
  pitchTilt: number;
} {
  const k = smooth(phase);
  // 0..0.34 stagger & buckle knees, 0.34..1.0 fall flat backward onto earth
  const tip = smooth((k - 0.24) / 0.72);
  // Negative pitch tilts head (+z) smoothly backward toward -x until lying flat on the ground
  const pitch = -tip * 1.48;
  const roll = tip * 0.16;
  const pivotZ = mixN(23.5, 3.6, smooth(k / 0.9));
  const pivotX = -tip * 4.5;
  const fr = makeFrame([pivotX, 0, pivotZ], pitch, roll, 0);
  // Map upright body coords relative to [0,0,23.5] into rotated world space
  // When pitch=-PI/2: local u (0,0,1) -> f (-1,0,0), local f (1,0,0) -> +z (0,0,1)
  const dirW = (d: V): V => {
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    // Rotate around Y by pitch (positive pitch noses down, negative tips head backward to -x)
    const x1 = d[0] * cp + d[2] * sp;
    const z1 = -d[0] * sp + d[2] * cp;
    // Slight roll around X so body rests organically on one shoulder
    const y2 = d[1] * cr - z1 * sr;
    const z2 = d[1] * sr + z1 * cr;
    return [x1, y2, z2];
  };
  const toW = (p: V): V => {
    const rd = dirW([p[0], p[1], p[2] - 23.5]);
    return [
      fr.o[0] + rd[0],
      fr.o[1] + rd[1],
      Math.max(0.45, fr.o[2] + rd[2]),
    ];
  };
  return {
    active: true,
    collapse: k,
    toW,
    dirW,
    dropX: pivotX,
    yawOff: tip * 0.25,
    pitchTilt: pitch,
  };
}

// ============================================================================
// Unit Appearance Descriptor (Britons & Saracens, Dark Age -> Imperial Age)
// ============================================================================

type PauldronStyle = 'bare' | 'gothic' | 'lamellar' | 'fur_gold' | 'mail' | 'leather' | 'cloth';
type SkirtStyle = 'none' | 'faulds' | 'kaftan' | 'robe' | 'tunic' | 'apron';
type ToolKind = 'none' | 'axe' | 'pickaxe' | 'sickle' | 'hammer';

interface UnitLook {
  civ: CivId;
  worker: boolean;
  woman: boolean;
  monk: boolean;
  archer: boolean;
  longbow: boolean;
  cross: boolean;
  gun: boolean;
  javelin: boolean;
  pole: boolean;
  twoHand: boolean;
  swordLine: boolean;
  heavyPlate: boolean;
  flutedTorso: boolean;
  elite: boolean;
  champion: boolean;
  helm: HelmStyle;
  shield: ShieldStyle | null;
  shieldScale: number;
  weapon: WeaponStyle | null;
  tool: ToolKind;
  pauldron: PauldronStyle;
  skirt: SkirtStyle;
  skirtDrop: number;
  torsoInk: number;
  underRobeInk: number;
  thighInk: number;
  greaveInk: number;
  bootInk: number;
  upperArmInk: number;
  forearmInk: number;
  handInk: number;
  kneePlate: boolean;
  couterPlate: boolean;
  cape: boolean;
  capeFur: boolean;
  capeLen: number;
  mantle: boolean;
  mantleTassel: boolean;
  mirrorDisc: boolean;
  mirrorStar: boolean;
  bandolier: boolean;
  backQuiver: boolean;
  hipQuiver: boolean;
  boltQuiver: boolean;
  javSheaf: boolean;
  scabbard: boolean;
  chestTabard: boolean;
  /** High-visibility waistcoat with reflective bands. */
  hiVis: boolean;
  goldCenterStrip: boolean;
  sashBelt: boolean;
  ropeBelt: boolean;
  beltInk: number;
  trim: number;
  skin: number;
  hair: number;
  beard: boolean;
}

/** Everyday clothes. Nobody here wears orange or yellow: those mean "at your orders". */
function dressTownsfolk(look: UnitLook, style: number): UnitLook {
  const man = (shirt: number, trousers: number, sleeves = shirt): void => {
    look.torsoInk = cloth(shirt);
    look.upperArmInk = cloth(sleeves);
    look.thighInk = look.greaveInk = cloth(trousers);
  };
  look.tool = 'none';
  look.helm = 'bare_head';
  look.woman = false;
  look.beard = false;
  look.skirt = 'none';
  look.skirtDrop = 0;
  look.sashBelt = look.ropeBelt = false;
  look.beltInk = black;
  look.pauldron = 'bare';
  look.bootInk = darkLeather;
  look.handInk = look.skin;
  look.hair = mat(0x3f2c22, MAT_CLOTH);
  const coat = (color: number, scarf: number): void => {
    man(color, 0x5a5054);
    look.woman = true;
    look.helm = 'headscarf';
    look.trim = cloth(scarf);
    look.skirt = 'robe';
    look.skirtDrop = 19;
    look.forearmInk = look.torsoInk;
  };
  switch (style) {
    case 0: man(0xf4f2ea, 0x4b6187); break;
    case 1: man(0x8dbbe6, 0x8a8478); look.beard = true; break;
    case 2: man(0xa98a63, 0x7d7263); look.helm = 'flat_cap'; look.trim = cloth(0x7a6c58); look.beard = true; look.hair = mat(0xb9b4ac, MAT_CLOTH); break;
    case 3: man(0xe0708a, 0x53719c); look.woman = true; break;
    case 4: coat(0x7d92bd, 0xf0dfc6); break;
    case 5: man(0xd2483f, 0x5c6272); break;
    case 6: man(0x7cc0a2, 0x5d6a85); look.woman = true; look.hair = mat(0x5a3522, MAT_CLOTH); break;
    case 7: man(0x7f8896, 0x676c76, 0xf0eee6); look.helm = 'flat_cap'; look.trim = cloth(0x8d8270); look.hair = mat(0xc9c5be, MAT_CLOTH); look.beard = true; break;
    case 8: coat(0xb06a78, 0xb9d4b4); break;
    case 9: man(0x5a6b8c, 0x55617c); break;
    case 10: man(0x4c8be0, 0x5a6480); break;
    case 11: man(0x4c8be0, 0x5a6480); look.woman = true; break;
    case 12: man(0xc42f33, 0xe8e6e0); look.greaveInk = cloth(0xc42f33); break;
    default: man(0x2c58a8, 0xf0eee6); look.greaveInk = cloth(0x2c58a8); break;
  }
  if (style !== 2 && style !== 7 && style !== 9 && style !== 4 && style !== 8) look.forearmInk = look.skin;
  else look.forearmInk = look.upperArmInk;
  look.underRobeInk = look.thighInk;
  return look;
}

/** Medieval townsfolk clothes for rival Britons and Saracens cities (unarmed, distinct from workers). */
function dressMedievalTownsfolk(look: UnitLook, civ: CivId, style: number): UnitLook {
  const sar = civ === 'saracens';
  look.tool = 'none';
  look.weapon = null;
  look.shield = null;
  look.pauldron = 'bare';
  look.bootInk = darkLeather;
  look.handInk = look.skin;
  look.beltInk = darkLeather;
  look.sashBelt = sar;
  look.ropeBelt = !sar;
  look.woman = style % 2 === 1;
  look.beard = !look.woman && (sar || style === 2 || style === 6);
  look.hair = sar ? mat(0x1f1714, MAT_CLOTH) : mat(style === 6 ? 0x9c968d : 0x4b2f1c, MAT_CLOTH);

  if (sar) {
    const robes: ReadonlyArray<readonly [number, number, number]> = [
      [0xd8c8a2, 0x2f5a7a, 0xc8a34b], // ivory caftan + indigo sash
      [0xb64a3a, 0xe8d9be, 0xd8a548], // terracotta robe + cream headscarf
      [0x3c6978, 0xd9cbb2, 0xc49c42], // teal merchant robe + sand turban
      [0x6b7f52, 0xe4d7ba, 0xb8964c], // olive dress + linen scarf
      [0x8f5b72, 0xe9dec8, 0xd1b164], // plum merchant + cream trim
      [0xc78d3c, 0x4b3f39, 0xe6d7b8], // saffron shawl
      [0x53637a, 0xd7ccb6, 0xbda166], // slate elder robe
      [0x9e6347, 0xe6d8bc, 0xc7a052], // ochre bazaar dress
    ];
    const [body, accent, trim] = robes[style % robes.length];
    look.torsoInk = cloth(body);
    look.upperArmInk = cloth(body);
    look.forearmInk = cloth(body);
    look.thighInk = look.greaveInk = cloth(accent);
    look.underRobeInk = cloth(accent);
    look.trim = cloth(trim);
    look.skirt = 'robe';
    look.skirtDrop = look.woman ? 19 : 16;
    look.helm = look.woman ? 'coif_female' : 'headwrap_villager';
    return look;
  }

  // Britons / West European medieval burghers, artisans & market folk
  const tunics: ReadonlyArray<readonly [number, number, number]> = [
    [0x8b6f4e, 0x4a4239, 0xd8cdb8], // wool merchant tunic
    [0x6b7f58, 0x5c4f41, 0xeae1cc], // sage linen dress
    [0x516885, 0x3f3c38, 0xd1c5ae], // indigo weaver cloak
    [0xa8594c, 0x4f433a, 0xece4d2], // madder red baker dress
    [0x7a6958, 0x423a32, 0xc7b99e], // russet craftsman
    [0x607388, 0x4c4842, 0xe6decb], // woad blue market woman
    [0x9a8458, 0x51463a, 0xd9ceb8], // ochre guild elder
    [0x7c5a6d, 0x49403c, 0xe8dfd0], // mulberry townswoman
  ];
  const [body, legs, trim] = tunics[style % tunics.length];
  look.torsoInk = cloth(body);
  look.upperArmInk = cloth(body);
  look.forearmInk = look.woman ? cloth(body) : look.skin;
  look.thighInk = look.greaveInk = cloth(legs);
  look.underRobeInk = cloth(legs);
  look.trim = cloth(trim);
  look.skirt = look.woman ? 'robe' : 'tunic';
  look.skirtDrop = look.woman ? 18 : 9;
  look.helm = look.woman ? 'headscarf' : style % 4 === 0 ? 'bare_head' : 'flat_cap';
  return look;
}

export function resolveLook(p: ActorPose): UnitLook {
  const { type, job, variant } = p;
  const civ: CivId = p.civ ?? 'britons';
  const sar = civ === 'saracens';
  const turk = civ === 'turkiye';
  const teamRaw = p.team & 0xffffff;
  const teamC = cloth(teamRaw);
  const vet = p.veterancy ?? 0;
  const armTier = p.armorTier ?? 1;

  const worker = type === 'villager' || type === 'civilian';
  const woman = worker && variant === 1;
  const monk = type === 'monk';
  const longbow = type === 'longbowman' || type === 'elite_longbowman';
  const eliteLong = type === 'elite_longbowman';
  const archer = type === 'archer' || longbow || (worker && job === 'hunt');
  const cross = type === 'crossbowman' || type === 'arbalester';
  const arb = type === 'arbalester';
  const piyade = type === 'piyade';
  const mg = type === 'makineli_tufekci';
  const gun = type === 'hand_cannoneer' || piyade || mg;
  const javelin = type === 'skirmisher' || type === 'elite_skirmisher';
  const eliteSkirm = type === 'elite_skirmisher';
  const pike = type === 'pikeman';
  const halberd = type === 'halberdier';
  const spear = type === 'spearman';
  const pole = spear || pike || halberd;
  const champion = type === 'champion';
  const twoHand = type === 'two_handed_swordsman';
  const longSword = type === 'long_swordsman';
  const maa = type === 'man_at_arms';
  const militia = type === 'militia';
  const swordLine = militia || maa || longSword || twoHand || champion;
  const elite = champion || halberd || arb || eliteLong || eliteSkirm || twoHand;

  const trim =
    vet >= 3
      ? paleGold
      : vet >= 2 || elite || monk || armTier >= 2
        ? gold
        : sar && (longSword || pike || cross)
          ? brass
          : maa || longSword || pike || cross
            ? polishedSteel
            : flax;

  const skin = sar
    ? variant === 2
      ? skinDeep
      : skinWarm
    : variant === 2
      ? skinWarm
      : skinLight;
  const hair = sar
    ? mat(0x1f1714, MAT_CLOTH)
    : variant === 2
      ? mat(0x3a2417, MAT_CLOTH)
      : mat(0x4b2f1c, MAT_CLOTH);

  const tool: ToolKind =
    worker && !archer
      ? job === 'gold' || job === 'stone'
        ? 'pickaxe'
        : job === 'food' || job === 'farm'
          ? 'sickle'
          : job === 'build' || job === 'repair'
            ? 'hammer'
            : 'axe'
      : 'none';

  // Sensible baseline look
  const look: UnitLook = {
    civ,
    worker,
    woman,
    monk,
    archer,
    longbow,
    cross,
    gun,
    javelin,
    pole,
    twoHand,
    swordLine,
    heavyPlate: false,
    flutedTorso: false,
    elite,
    champion,
    helm: 'kettle',
    shield: null,
    shieldScale: 1.0,
    weapon: null,
    tool,
    pauldron: 'leather',
    skirt: 'tunic',
    skirtDrop: 8.5,
    torsoInk: quilted(wool),
    underRobeInk: cloth(parchment),
    thighInk: cloth(mixColor(wool, 0x3b3532, 0.45)),
    greaveInk: leather,
    bootInk: darkLeather,
    upperArmInk: quilted(wool),
    forearmInk: leather,
    handInk: skin,
    kneePlate: false,
    couterPlate: false,
    cape: false,
    capeFur: false,
    capeLen: 21,
    mantle: false,
    mantleTassel: false,
    mirrorDisc: false,
    mirrorStar: false,
    bandolier: false,
    backQuiver: false,
    hipQuiver: false,
    boltQuiver: false,
    javSheaf: false,
    scabbard: false,
    chestTabard: false,
    hiVis: false,
    goldCenterStrip: false,
    sashBelt: sar,
    ropeBelt: false,
    beltInk: darkLeather,
    trim,
    skin,
    hair,
    beard: sar || (worker && !woman && variant === 2) || champion || twoHand || halberd,
  };

  if (worker) {
    if (p.townsfolk !== undefined) {
      return turk ? dressTownsfolk(look, p.townsfolk) : dressMedievalTownsfolk(look, civ, p.townsfolk);
    }
    if (turk) {
      // Everyone who takes orders wears the yellow helmet and the orange vest.
      look.helm = 'hard_hat';
      look.hiVis = true;
      if (!job) look.tool = 'none';
      look.torsoInk = cloth(0xf4781a);
      look.underRobeInk = cloth(0x28364a);
      look.thighInk = cloth(0x2e425c); // Modern denim jeans
      look.greaveInk = cloth(0x2b3e57);
      look.bootInk = darkLeather;
      look.upperArmInk = cloth([0x3d5878, 0x8d9aa8, 0x55663f][variant % 3]);
      look.forearmInk = skin;
      look.handInk = skin;
      look.pauldron = 'bare';
      look.skirt = 'none';
      look.skirtDrop = 0;
      look.ropeBelt = false;
      look.sashBelt = false;
      look.beltInk = black;
      look.beard = !woman && variant === 2;
      return look;
    }
    look.helm = sar
      ? woman
        ? 'coif_female'
        : 'headwrap_villager'
      : variant === 0
        ? 'straw_hat'
        : woman
          ? 'coif_female'
          : 'bare_head';
    look.torsoInk = sar
      ? cloth(woman ? mixColor(teamRaw, ivory, 0.35) : variant === 2 ? linen : parchment)
      : cloth(woman ? ivory : variant === 2 ? mixColor(wool, tanLeather, 0.35) : flax);
    look.underRobeInk = cloth(sar ? parchment : linen);
    look.thighInk = cloth(sar ? mixColor(parchment, wool, 0.45) : 0x5c4738);
    look.greaveInk = cloth(sar ? mixColor(parchment, leather, 0.35) : 0x5c4738);
    look.bootInk = darkLeather;
    look.upperArmInk = look.torsoInk;
    look.forearmInk = skin;
    look.handInk = skin;
    look.pauldron = 'cloth';
    look.skirt = woman ? 'robe' : 'apron';
    look.skirtDrop = woman ? 18.5 : 10.5;
    look.ropeBelt = !sar;
    look.sashBelt = sar;
    look.beltInk = sar ? teamC : tanLeather;
    if (job === 'hunt') {
      look.weapon = sar ? 'recurve_bow' : 'bow';
      look.backQuiver = true;
    }
    return look;
  }

  if (monk) {
    look.helm = sar ? 'imam_turban' : 'monk_tonsure';
    look.weapon = sar ? 'staff_crescent' : 'staff_cross';
    look.torsoInk = cloth(sar ? tint(teamRaw, 0.92) : mixColor(wool, 0x6b4d34, 0.28));
    look.underRobeInk = cloth(sar ? ivory : parchment);
    look.thighInk = darkLeather;
    look.greaveInk = darkLeather;
    look.bootInk = black;
    look.upperArmInk = look.torsoInk;
    look.forearmInk = look.torsoInk;
    look.handInk = skin;
    look.pauldron = 'cloth';
    look.skirt = 'robe';
    look.skirtDrop = 22.0;
    look.cape = !sar;
    look.capeLen = 23;
    look.mantle = sar;
    look.ropeBelt = !sar;
    look.sashBelt = sar;
    look.beltInk = sar ? gold : flax;
    look.chestTabard = !sar;
    look.beard = sar;
    return look;
  }

  // ---- MILITIA LINE ----
  if (militia) {
    look.helm = sar ? 'headwrap_villager' : 'bare_head';
    look.shield = 'buckler';
    look.shieldScale = 0.96;
    look.weapon = sar ? 'arming_sword' : 'club';
    look.torsoInk = quilted(sar ? parchment : 0x7c5a3e);
    look.thighInk = cloth(sar ? 0x6d5846 : 0x4f3f34);
    look.greaveInk = leather;
    look.upperArmInk = look.torsoInk;
    look.forearmInk = tanLeather;
    look.pauldron = sar ? 'cloth' : 'leather';
    look.skirt = 'tunic';
    look.skirtDrop = 9.0;
    look.chestTabard = !sar;
    look.sashBelt = sar;
    return look;
  }

  if (maa) {
    if (sar) {
      look.helm = 'kulah_khud';
      look.shield = 'round_heraldic';
      look.shieldScale = 1.02;
      look.weapon = 'scimitar';
      look.torsoInk = chainmail;
      look.underRobeInk = quilted(parchment);
      look.thighInk = cloth(0x463a35);
      look.greaveInk = darkLeather;
      look.bootInk = darkLeather;
      look.upperArmInk = chainmail;
      look.forearmInk = tanLeather;
      look.handInk = darkLeather;
      look.pauldron = 'mail';
      look.skirt = 'kaftan';
      look.skirtDrop = 13.5;
      look.sashBelt = true;
      look.beltInk = crimson;
      look.beard = true;
    } else {
      look.helm = 'kettle';
      look.shield = 'kite';
      look.shieldScale = 0.88;
      look.weapon = 'arming_sword';
      look.torsoInk = chainmail;
      look.thighInk = cloth(0x3f434a);
      look.greaveInk = darkLeather;
      look.bootInk = darkLeather;
      look.upperArmInk = chainmail;
      look.forearmInk = leather;
      look.handInk = darkLeather;
      look.pauldron = 'mail';
      look.skirt = 'tunic';
      look.skirtDrop = 11.5;
      look.chestTabard = true;
      look.scabbard = true;
    }
    return look;
  }

  if (longSword) {
    if (sar) {
      // sec_34.png: Ayyubid Ghulam! White litham + cobalt turban + lamellar pauldrons + trefoil adarga with silk tassels!
      look.helm = 'litham_turban';
      look.shield = 'adarga';
      look.shieldScale = 1.08;
      look.weapon = 'scimitar';
      look.heavyPlate = true;
      look.torsoInk = lamellarSteel;
      look.underRobeInk = cloth(ivory);
      look.thighInk = cloth(0x353b45);
      look.greaveInk = darkLeather;
      look.bootInk = darkLeather;
      look.upperArmInk = chainmail;
      look.forearmInk = gold;
      look.handInk = darkLeather;
      look.kneePlate = true;
      look.pauldron = 'lamellar';
      look.skirt = 'kaftan';
      look.skirtDrop = 15.2;
      look.sashBelt = true;
      look.beltInk = gold;
      look.scabbard = true;
      look.beard = false;
    } else {
      look.helm = 'bascinet';
      look.shield = 'heater_cross';
      look.shieldScale = 1.06;
      look.weapon = 'longsword';
      look.heavyPlate = true;
      look.torsoInk = steel;
      look.thighInk = chainmail;
      look.greaveInk = steel;
      look.bootInk = darkIron;
      look.upperArmInk = chainmail;
      look.forearmInk = steel;
      look.handInk = darkSteel;
      look.kneePlate = true;
      look.couterPlate = true;
      look.pauldron = 'gothic';
      look.skirt = 'faulds';
      look.skirtDrop = 8.8;
      look.chestTabard = true;
      look.scabbard = true;
    }
    return look;
  }

  if (twoHand) {
    if (sar) {
      // sec_24.png: Gilded conical helm + fur collar + starburst mirror disc + heavy curved kilij!
      look.helm = 'kulah_khud';
      look.shield = null;
      look.weapon = 'heavy_scimitar';
      look.heavyPlate = true;
      look.torsoInk = cloth(tint(teamRaw, 0.92));
      look.underRobeInk = cloth(maroon);
      look.thighInk = cloth(maroon);
      look.greaveInk = polishedSteel;
      look.bootInk = darkLeather;
      look.upperArmInk = cloth(teamRaw);
      look.forearmInk = polishedSteel;
      look.handInk = darkLeather;
      look.kneePlate = true;
      look.pauldron = 'fur_gold';
      look.skirt = 'kaftan';
      look.skirtDrop = 14.8;
      look.cape = true;
      look.capeFur = true;
      look.capeLen = 22;
      look.mirrorDisc = true;
      look.mirrorStar = true;
      look.sashBelt = true;
      look.beltInk = gold;
      look.beard = true;
    } else {
      look.helm = 'sallet_plumed';
      look.shield = null;
      look.weapon = 'greatsword';
      look.heavyPlate = true;
      look.flutedTorso = true;
      look.torsoInk = polishedSteel;
      look.thighInk = cloth(mixColor(teamRaw, 0x454f68, 0.45));
      look.greaveInk = polishedSteel;
      look.bootInk = darkSteel;
      look.upperArmInk = steel;
      look.forearmInk = polishedSteel;
      look.handInk = darkSteel;
      look.kneePlate = true;
      look.couterPlate = true;
      look.pauldron = 'gothic';
      look.skirt = 'faulds';
      look.skirtDrop = 9.2;
      look.cape = true;
      look.capeLen = 23;
      look.goldCenterStrip = true;
      look.scabbard = false;
    }
    return look;
  }

  if (champion) {
    if (sar) {
      // sec_08.png showstopper: Sultanate MAA with blue turban + aigrette + beard + scale aventail + kalkan + scimitar!
      look.helm = 'turban_aigrette';
      look.shield = 'kalkan_gold';
      look.shieldScale = 1.1;
      look.weapon = 'scimitar';
      look.heavyPlate = true;
      look.torsoInk = lamellarGold;
      look.underRobeInk = quilted(mixColor(ivory, parchment, 0.35));
      look.thighInk = cloth(0x2f343c);
      look.greaveInk = darkLeather;
      look.bootInk = darkLeather;
      look.upperArmInk = chainmail;
      look.forearmInk = brass;
      look.handInk = darkLeather;
      look.kneePlate = true;
      look.pauldron = 'lamellar';
      look.skirt = 'kaftan';
      look.skirtDrop = 15.2;
      look.mirrorDisc = true;
      look.mirrorStar = true;
      look.sashBelt = true;
      look.beltInk = crimson;
      look.scabbard = true;
      look.beard = true;
    } else {
      // sec_51.png showstopper: Fluted Gothic plate, gilded plumed armet, blue shoulder mantle + crimson tassel, heater bend!
      look.helm = 'armet_plumed';
      look.shield = 'heater_bend';
      look.shieldScale = 1.14;
      look.weapon = 'longsword';
      look.heavyPlate = true;
      look.flutedTorso = true;
      look.torsoInk = polishedSteel;
      look.thighInk = cloth(mixColor(teamRaw, 0x7b89c8, 0.38)); // slate-blue padded cuisses like sec_51!
      look.greaveInk = polishedSteel;
      look.bootInk = polishedSteel;
      look.upperArmInk = polishedSteel;
      look.forearmInk = polishedSteel;
      look.handInk = darkLeather;
      look.kneePlate = true;
      look.couterPlate = true;
      look.pauldron = 'gothic';
      look.skirt = 'faulds';
      look.skirtDrop = 9.4;
      look.mantle = true;
      look.mantleTassel = true;
      look.goldCenterStrip = true;
      look.beltInk = darkLeather;
      look.scabbard = true;
    }
    return look;
  }

  // ---- SPEARMAN LINE ----
  if (spear) {
    look.helm = sar ? 'desert_hood' : 'kettle';
    look.weapon = 'spear';
    look.torsoInk = quilted(sar ? parchment : mixColor(wool, tanLeather, 0.25));
    look.thighInk = cloth(sar ? 0x625444 : 0x4b4238);
    look.greaveInk = leather;
    look.upperArmInk = look.torsoInk;
    look.forearmInk = tanLeather;
    look.pauldron = sar ? 'cloth' : 'leather';
    look.skirt = 'tunic';
    look.skirtDrop = 10.5;
    look.chestTabard = !sar;
    look.sashBelt = sar;
    return look;
  }

  if (pike) {
    look.helm = sar ? 'kulah_khud' : 'sallet';
    look.weapon = 'pike';
    look.heavyPlate = true;
    look.torsoInk = sar ? lamellarSteel : steel;
    look.thighInk = cloth(sar ? 0x3b3d42 : 0x3f4654);
    look.greaveInk = sar ? darkLeather : steel;
    look.bootInk = sar ? darkLeather : darkIron;
    look.upperArmInk = chainmail;
    look.forearmInk = sar ? brass : steel;
    look.handInk = darkLeather;
    look.kneePlate = !sar;
    look.couterPlate = !sar;
    look.pauldron = sar ? 'lamellar' : 'gothic';
    look.skirt = sar ? 'kaftan' : 'faulds';
    look.skirtDrop = sar ? 13.5 : 8.5;
    look.chestTabard = !sar;
    return look;
  }

  if (halberd) {
    if (sar) {
      // sec_41.png: Tall golden palace helm + mirror disc + blue surcoat w/ ivory trim + crimson-tasseled glaive!
      look.helm = 'palace_helm';
      look.weapon = 'glaive';
      look.heavyPlate = true;
      look.torsoInk = lamellarSteel;
      look.underRobeInk = cloth(ivory);
      look.thighInk = cloth(0x2f343c);
      look.greaveInk = darkLeather;
      look.bootInk = black;
      look.upperArmInk = chainmail;
      look.forearmInk = gold;
      look.handInk = darkLeather;
      look.pauldron = 'lamellar';
      look.skirt = 'kaftan';
      look.skirtDrop = 16.5;
      look.mirrorDisc = true;
      look.mirrorStar = false;
      look.sashBelt = true;
      look.beltInk = crimson;
      look.beard = true;
    } else {
      look.helm = 'sallet_plumed';
      look.weapon = 'halberd';
      look.heavyPlate = true;
      look.flutedTorso = true;
      look.torsoInk = polishedSteel;
      look.thighInk = cloth(mixColor(teamRaw, 0x454f68, 0.45));
      look.greaveInk = polishedSteel;
      look.bootInk = darkSteel;
      look.upperArmInk = steel;
      look.forearmInk = polishedSteel;
      look.handInk = darkSteel;
      look.kneePlate = true;
      look.couterPlate = true;
      look.pauldron = 'gothic';
      look.skirt = 'faulds';
      look.skirtDrop = 9.2;
      look.cape = true;
      look.capeLen = 22;
      look.goldCenterStrip = true;
    }
    return look;
  }

  // ---- ARCHER / RANGED LINE ----
  if (longbow) {
    look.helm = eliteLong ? 'sallet_plumed' : 'hood_yeoman';
    look.weapon = 'longbow';
    look.torsoInk = eliteLong ? chainmail : quilted(mixColor(0x526040, wool, 0.3));
    look.thighInk = cloth(0x4a3b2e);
    look.greaveInk = leather;
    look.bootInk = darkLeather;
    look.upperArmInk = eliteLong ? chainmail : quilted(0x4c583c);
    look.forearmInk = tanLeather;
    look.handInk = skin;
    look.pauldron = eliteLong ? 'mail' : 'leather';
    look.skirt = 'tunic';
    look.skirtDrop = 11.5;
    look.hipQuiver = true;
    look.mantle = eliteLong;
    look.cape = true;
    look.capeLen = eliteLong ? 22 : 18;
    look.chestTabard = eliteLong;
    return look;
  }

  if (archer) {
    look.helm = sar ? 'desert_hood' : 'hood_yeoman';
    look.weapon = sar ? 'recurve_bow' : 'bow';
    look.torsoInk = quilted(sar ? parchment : 0x5c533c);
    look.thighInk = cloth(sar ? 0x625444 : 0x4b3f33);
    look.greaveInk = leather;
    look.upperArmInk = look.torsoInk;
    look.forearmInk = tanLeather;
    look.pauldron = sar ? 'cloth' : 'leather';
    look.skirt = 'tunic';
    look.skirtDrop = 10.5;
    look.backQuiver = !sar;
    look.hipQuiver = sar;
    look.sashBelt = sar;
    look.cape = !sar;
    look.capeLen = 17;
    return look;
  }

  if (cross) {
    look.helm = arb ? (sar ? 'turban_aigrette' : 'sallet_plumed') : sar ? 'kulah_khud' : 'kettle';
    look.weapon = arb ? 'arbalest' : 'crossbow';
    look.heavyPlate = arb;
    look.torsoInk = arb
      ? sar
        ? lamellarGold
        : polishedSteel
      : sar
        ? chainmail
        : quilted(mixColor(leather, teamRaw, 0.25));
    look.thighInk = cloth(sar ? 0x3b3d42 : 0x44403d);
    look.greaveInk = arb && !sar ? steel : darkLeather;
    look.bootInk = arb && !sar ? darkIron : darkLeather;
    look.upperArmInk = arb ? (sar ? chainmail : steel) : chainmail;
    look.forearmInk = arb ? (sar ? brass : polishedSteel) : leather;
    look.handInk = arb ? darkLeather : skin;
    look.kneePlate = arb && !sar;
    look.couterPlate = arb && !sar;
    look.pauldron = arb ? (sar ? 'lamellar' : 'gothic') : sar ? 'mail' : 'leather';
    look.skirt = arb ? (sar ? 'kaftan' : 'faulds') : sar ? 'kaftan' : 'tunic';
    look.skirtDrop = sar ? 13.5 : 9.0;
    look.boltQuiver = true;
    look.cape = arb;
    look.capeLen = 21;
    look.chestTabard = !sar && !arb;
    return look;
  }

  if (javelin) {
    look.helm = sar
      ? eliteSkirm
        ? 'litham_turban'
        : 'desert_hood'
      : eliteSkirm
        ? 'sallet_plumed'
        : 'hood_yeoman';
    look.shield = eliteSkirm ? (sar ? 'adarga' : 'kite') : 'buckler';
    look.shieldScale = eliteSkirm ? 0.92 : 0.96;
    look.weapon = 'javelin';
    look.torsoInk = eliteSkirm ? (sar ? lamellarSteel : chainmail) : quilted(sar ? linen : 0x6e5c44);
    look.thighInk = cloth(sar ? 0x5c4f3e : 0x4a4236);
    look.greaveInk = leather;
    look.upperArmInk = look.torsoInk;
    look.forearmInk = tanLeather;
    look.pauldron = eliteSkirm ? (sar ? 'lamellar' : 'mail') : sar ? 'cloth' : 'leather';
    look.skirt = sar && eliteSkirm ? 'kaftan' : 'tunic';
    look.skirtDrop = 10.5;
    look.javSheaf = true;
    look.sashBelt = sar;
    return look;
  }

  if (piyade || mg) {
    // Modern Turkish Army (TSK) Anatolian olive/tan camouflage fatigues & tactical vest
    const camoOlive = quilted(0x5a6342);
    const camoTan = cloth(0x6e694d);
    const vestDark = quilted(0x3c442e);
    look.helm = 'kevlar_helmet';
    look.weapon = mg ? 'machine_gun' : 'assault_rifle';
    look.heavyPlate = false;
    look.torsoInk = vestDark;
    look.underRobeInk = camoOlive;
    look.thighInk = camoTan;
    look.greaveInk = camoOlive;
    look.bootInk = mat(0x524432, MAT_CLOTH);
    look.upperArmInk = camoOlive;
    look.forearmInk = camoTan;
    look.handInk = darkLeather;
    look.pauldron = 'cloth';
    look.skirt = 'none';
    look.skirtDrop = 0;
    look.bandolier = mg;
    look.sashBelt = false;
    look.beltInk = black;
    look.beard = false;
    return look;
  }

  if (gun) {
    look.helm = sar ? 'turban_aigrette' : 'morion';
    look.weapon = 'hand_cannon';
    look.heavyPlate = !sar;
    look.torsoInk = sar ? lamellarGold : polishedSteel;
    look.thighInk = cloth(sar ? 0x38363c : 0x443934);
    look.greaveInk = sar ? darkLeather : darkSteel;
    look.bootInk = black;
    look.upperArmInk = sar ? cloth(teamRaw) : steel;
    look.forearmInk = sar ? brass : polishedSteel;
    look.handInk = darkLeather;
    look.pauldron = sar ? 'lamellar' : 'gothic';
    look.skirt = sar ? 'kaftan' : 'faulds';
    look.skirtDrop = sar ? 13.5 : 8.5;
    look.bandolier = true;
    look.sashBelt = sar;
    look.beltInk = sar ? crimson : darkLeather;
    return look;
  }

  // Fallback hero warrior
  look.weapon = 'arming_sword';
  look.shield = 'heater_bend';
  return look;
}

// ============================================================================
// Torso, Armor, Faulds, Kaftans & Gear Sculptors
// ============================================================================

function drawTorso(
  m: Model,
  hip: V,
  chest: V,
  neck: V,
  bf: Frame,
  look: UnitLook,
  p: ActorPose
): void {
  const teamRaw = p.team & 0xffffff;
  const teamC = cloth(teamRaw);
  const vet = p.veterancy ?? 0;

  // V-tapered athletic warrior torso profile: narrow waist -> broad hero chest -> tapering collar
  const waistStart = lerp(hip, chest, 0.05);
  const torsoTop = lerp(chest, neck, 0.92);
  const isPlate = look.heavyPlate && (look.torsoInk >>> 24 === MAT_STEEL || look.torsoInk >>> 24 === MAT_GOLD);
  const fluteAmp = look.flutedTorso ? 0.14 : isPlate ? 0.05 : 0.0;
  const fluteFreq = look.flutedTorso ? 10 : 8;

  const silver = cloth(0xe9ecdf);
  const torsoSampler: SurfaceSampler | undefined = look.hiVis
    ? (u, v) => {
        // Two bands around the body, one over each shoulder.
        const f = Math.cos(u * TAU), r = Math.abs(Math.sin(u * TAU));
        if ((v > 0.2 && v < 0.28) || (v > 0.42 && v < 0.5)) return silver;
        return v >= 0.5 && Math.abs(r - 0.56) < 0.1 && Math.abs(f) > 0.4 ? silver : look.torsoInk;
      }
    : look.chestTabard
    ? (u, v) => {
        // u=0 is front (+f), wraps around 0..1
        const f = Math.cos(u * TAU);
        if (f > 0.35 && v > 0.1 && v < 0.88) {
          if (Math.abs(Math.sin(u * TAU)) < 0.12 && v > 0.3 && v < 0.72) return look.trim;
          return teamC;
        }
        return look.torsoInk;
      }
    : undefined;

  m.lathe(
    waistStart,
    torsoTop,
    [
      [0.0, 0.0],
      [0.03, 3.62],
      [0.24, 3.48], // narrow athletic waist
      [0.48, 4.25], // ribcage swell
      [0.74, 5.15], // heroic broad chest
      [0.88, 4.82],
      [0.97, 2.38],
      [1.0, 0.0],
    ],
    look.torsoInk,
    16,
    1.38,
    fluteAmp,
    fluteFreq,
    torsoSampler
  );

  // Subtle sculpted pectoral / breastplate bevel ridge on Gothic cuirasses
  if (look.flutedTorso) {
    const breastPts: V[] = [];
    for (let i = -4; i <= 4; i++) {
      const ang = (i / 4) * 1.15;
      breastPts.push(toLocal(bf, Math.cos(ang) * 4.9, Math.sin(ang) * 6.1, 10.6 - Math.abs(i) * 0.18));
    }
    m.tube(breastPts, [0.22], darkSteel, 5);
    // Golden waist bevel seam above faulds (sec_51.png!)
    const waistTrim: V[] = [];
    for (let i = 0; i <= 14; i++) {
      const th = (i / 14) * TAU;
      waistTrim.push(toLocal(bf, Math.cos(th) * 3.72, Math.sin(th) * 4.82, 3.35));
    }
    m.tube(waistTrim, [0.24], look.trim, 5);
  }

  // Briton Champion golden central breast trim peeking under blue mantle (sec_51.png!)
  if (look.goldCenterStrip && !look.mirrorDisc) {
    const pTop = lerp(hip, chest, 0.86);
    const pBot = lerp(hip, chest, 0.42);
    m.orientedBox(
      addV(lerp(pTop, pBot, 0.5), scaleV(bf.f, 4.75)),
      bf.f,
      bf.r,
      bf.u,
      0.52,
      1.68,
      5.2,
      gold
    );
    // Horizontal golden breast chevron crossbar
    m.orientedBox(
      addV(lerp(pTop, pBot, 0.35), scaleV(bf.f, 4.82)),
      bf.f,
      bf.r,
      bf.u,
      0.55,
      3.55,
      1.15,
      paleGold
    );
  }

  // Neck gorget / armored collar base
  if (look.heavyPlate && !look.mantle) {
    m.lathe(
      lerp(chest, neck, 0.25),
      lerp(chest, neck, 1.05),
      [
        [0, 3.55],
        [0.45, 2.95],
        [0.9, 2.55],
        [1, 0],
      ],
      look.civ === 'saracens' ? gold : polishedSteel,
      12,
      1.2
    );
  } else if (!look.mantle) {
    m.orb(lerp(chest, neck, 0.65), 3.3, 4.1, 1.55, look.civ === 'saracens' ? look.underRobeInk : teamC, 12);
  }

  // Draped shoulder mantle with optional crimson tassel (sec_51.png Briton Champion!)
  if (look.mantle) {
    drawShoulderMantle(m, chest, neck, teamRaw, gold, look.mantleTassel);
  }

  // Iconic mirror chest disc (krug) — starburst for sec_24/Sultanate Champion, smooth for sec_41!
  if (look.mirrorDisc) {
    const discPos = addV(lerp(hip, chest, 0.69), scaleV(bf.f, 5.08));
    drawMirrorDisc(m, discPos, bf.f, bf.r, bf.u, look.mirrorStar ? 2.55 : 2.25, look.mirrorStar);
  }

  // Hand cannoneer diagonal leather bandolier of wooden powder flasks ("Twelve Apostles")
  if (look.bandolier) {
    const bPts: V[] = [
      toLocal(bf, 2.6, -4.6, 13.8),
      toLocal(bf, 4.95, -1.6, 10.6),
      toLocal(bf, 4.88, 1.4, 7.2),
      toLocal(bf, 3.2, 4.4, 3.8),
    ];
    m.tube(bPts, [0.45], leather, 5, 0.55);
    for (let i = 0; i < 5; i++) {
      const u = (i + 0.35) / 5.2;
      const idx = Math.min(2, Math.floor(u * 3));
      const p0 = lerp(bPts[idx], bPts[idx + 1], (u * 3) - idx);
      const hang = addV(p0, scaleV(bf.f, 0.45));
      m.rod(hang, plus(hang, 0, 0, -1.75), 0.34, walnut, 0.52, 6);
      m.orb(hang, 0.36, 0.36, 0.25, brass, 5);
    }
  }

  // Subtle rank chevrons for veterans (Rank 1+ golden pin/chevrons, Rank 3 radiant star)
  if (vet >= 1 && !look.mirrorDisc) {
    const cPos = addV(lerp(hip, chest, 0.54), scaleV(bf.f, 4.85));
    const cCol = vet >= 3 ? paleGold : gold;
    const rows = Math.min(2, vet);
    for (let r = 0; r < rows; r++) {
      const offZ = -r * 0.85;
      m.rod(
        addV(cPos, addV(scaleV(bf.r, -1.4), scaleV(bf.u, offZ - 0.35))),
        addV(cPos, scaleV(bf.u, offZ + 0.35)),
        0.18,
        cCol,
        0.18,
        4
      );
      m.rod(
        addV(cPos, scaleV(bf.u, offZ + 0.35)),
        addV(cPos, addV(scaleV(bf.r, 1.4), scaleV(bf.u, offZ - 0.35))),
        0.18,
        cCol,
        0.18,
        4
      );
    }
  }

  // Subtle glowing leadership brooch when inspired
  if (p.inspired) {
    const pinPos = addV(lerp(hip, chest, 0.8), addV(scaleV(bf.f, 4.75), scaleV(bf.r, -2.5)));
    m.orb(pinPos, 0.52, 0.52, 0.52, mat(0xffd24a, MAT_EMISSIVE), 6);
  }
}

function drawBeltAndGear(
  m: Model,
  hip: V,
  chest: V,
  bf: Frame,
  look: UnitLook,
  p: ActorPose
): void {
  const belt = lerp(hip, chest, 0.24);
  const teamRaw = p.team & 0xffffff;
  const teamC = cloth(teamRaw);

  // Wrapped belt or monastic rope cincture or Saracen silk sash
  if (look.ropeBelt) {
    m.lathe(
      plus(belt, 0, 0, -0.75),
      plus(belt, 0, 0, 0.75),
      [
        [0, 3.88],
        [0.5, 4.02],
        [1, 3.88],
      ],
      cloth(look.beltInk),
      14,
      1.28
    );
    // Trailing knotted rope ends at right front hip
    const knot = toLocal(bf, 3.9, 1.4, 2.8);
    m.orb(knot, 0.55, 0.55, 0.45, cloth(look.beltInk), 6);
    m.tube([knot, plus(knot, 0.4, 0.6, -4.5), plus(knot, 0.2, 0.8, -8.5)], [0.3, 0.28, 0.36], cloth(look.beltInk), 5);
  } else if (look.sashBelt) {
    // Rich wide pleated silk waist sash (sec_08.png, sec_34.png, sec_24.png!)
    m.lathe(
      plus(belt, 0, 0, -1.25),
      plus(belt, 0, 0, 1.25),
      [
        [0, 4.05],
        [0.35, 4.22],
        [0.7, 4.18],
        [1, 3.98],
      ],
      look.beltInk,
      14,
      1.28
    );
    // Draped sash tail down right hip
    const tailAnchor = toLocal(bf, 3.4, 2.2, 2.6);
    m.drape(
      [
        [plus(tailAnchor, 0, -0.85, 0), plus(tailAnchor, 0.25, 0, 0), plus(tailAnchor, 0, 0.85, 0)],
        [plus(tailAnchor, 0.3, -1.05, -4.8), plus(tailAnchor, 0.6, 0, -5.2), plus(tailAnchor, 0.2, 1.05, -4.6)],
        [plus(tailAnchor, 0.1, -0.95, -9.2), plus(tailAnchor, 0.3, 0, -9.8), plus(tailAnchor, 0.05, 0.95, -9.0)],
      ],
      look.beltInk
    );
    // Ornate gilded sash clasp
    m.orientedBox(toLocal(bf, 4.18, 0, 3.45), bf.f, bf.r, bf.u, 0.65, 1.95, 1.35, paleGold);
  } else {
    // Rich riveted medieval leather sword belt
    m.lathe(
      plus(belt, 0, 0, -0.92),
      plus(belt, 0, 0, 0.92),
      [
        [0, 3.98],
        [0.5, 4.08],
        [1, 3.98],
      ],
      look.beltInk,
      14,
      1.28
    );
    // Brass buckle frame at front center
    m.orientedBox(toLocal(bf, 4.1, 0, 3.4), bf.f, bf.r, bf.u, 0.62, 1.95, 1.48, look.heavyPlate ? gold : bronze);
    // Leather belt pouch at right-rear hip
    const pouch = toLocal(bf, -0.8, 5.15, 2.35);
    m.orb(pouch, 1.38, 0.95, 1.48, walnut, 8);
    m.orb(plus(pouch, 0, 0.88, 0.25), 0.28, 0.28, 0.28, bronze, 5);
  }

  // Empty/ornate leather sword scabbard slung diagonally down the left hip (-y)
  if (look.scabbard && p.state !== 'die') {
    const sTop = toLocal(bf, 0.5, -5.0, 2.6);
    const sTip = toLocal(bf, -8.5, -5.6, -12.8);
    m.rod(sTop, sTip, 0.65, look.civ === 'saracens' ? maroon : darkLeather, 0.45, 7);
    m.rod(sTop, lerp(sTop, sTip, 0.14), 0.72, gold, 0.72, 7); // locket mount
    m.rod(lerp(sTop, sTip, 0.86), sTip, 0.52, gold, 0.25, 7); // chape tip
    m.rod(toLocal(bf, 2.2, -4.4, 3.2), sTop, 0.22, leather, 0.2, 4);
  }

  // Back arrow quiver for English archers / huntsmen
  if (look.backQuiver) {
    const qBot = toLocal(bf, -4.2, -1.8, 5.4);
    const qTop = toLocal(bf, -4.8, 2.8, 15.6);
    m.rod(qBot, qTop, 1.25, walnut, 1.55, 8);
    m.rod(lerp(qBot, qTop, 0.86), qTop, 1.62, bronze, 1.68, 8);
    const dir = unit(sub(qTop, qBot));
    for (let i = -1; i <= 1; i++) {
      const a0 = plus(qTop, -0.3 * i, i * 0.65, 0);
      const a1 = addV(a0, scaleV(dir, 3.6 + (i === 0 ? 0.6 : 0)));
      m.rod(a0, a1, 0.18, ashWood, 0.16, 4);
      m.rod(lerp(a0, a1, 0.55), a1, 0.42, cloth(ivory), 0.2, 4);
    }
  }

  // Hip arrow / bolt quiver (English longbowman, Saracen archer, crossbowman)
  if (look.hipQuiver || look.boltQuiver) {
    const qLen = look.boltQuiver ? 6.5 : 10.5;
    const qTop = toLocal(bf, -1.2, 4.95, 2.4);
    const qBot = toLocal(bf, -4.2, 5.45, 2.4 - qLen);
    m.rod(qBot, qTop, look.boltQuiver ? 1.15 : 1.05, darkLeather, look.boltQuiver ? 1.38 : 1.3, 8);
    m.rod(lerp(qBot, qTop, 0.84), qTop, look.boltQuiver ? 1.44 : 1.36, brass, look.boltQuiver ? 1.48 : 1.4, 8);
    const dir = unit(sub(qTop, qBot));
    for (let i = -1; i <= 1; i++) {
      const a0 = plus(qTop, i * 0.45, i * 0.25, 0);
      const a1 = addV(a0, scaleV(dir, look.boltQuiver ? 2.6 : 4.2));
      m.rod(a0, a1, 0.16, ashWood, 0.14, 4);
      m.rod(lerp(a0, a1, 0.48), a1, 0.36, i === 0 ? teamC : cloth(ivory), 0.18, 4);
    }
  }

  // Skirmisher back sheaf of spare javelins
  if (look.javSheaf) {
    const sBot = toLocal(bf, -4.2, -1.5, 4.5);
    const sTop = toLocal(bf, -4.6, 1.5, 13.8);
    m.rod(sBot, sTop, 1.3, tanLeather, 1.55, 8);
    for (let i = -1; i <= 1; i++) {
      const j0 = plus(sBot, 0, i * 0.55, 1);
      const j1 = plus(sTop, -0.5, i * 1.45, 7.2 - Math.abs(i) * 0.9);
      m.rod(j0, j1, 0.22, ashWood, 0.18, 5);
      m.blade([j1, plus(j1, -0.2, i * 0.45, 2.2)], [0.42, 0.05], 0.1, [0, 1, 0], polishedSteel, steel);
    }
  }
}

function drawSkirtAndFaulds(
  m: Model,
  hip: V,
  chest: V,
  bf: Frame,
  look: UnitLook,
  p: ActorPose,
  gait: number
): void {
  const belt = lerp(hip, chest, 0.24);
  const teamRaw = p.team & 0xffffff;
  const teamC = cloth(teamRaw);
  const teamDark = cloth(tint(teamRaw, 0.72));

  if (look.skirt === 'faulds') {
    // sec_51.png: 3 overlapping curved articulated Gothic steel faulds lames + split tassets!
    for (let l = 0; l < 3; l++) {
      const z0 = 2.6 - l * 1.58;
      const z1 = 1.0 - l * 1.58;
      const r0 = 3.92 + l * 0.55;
      const r1 = 4.48 + l * 0.62;
      const rows: V[][] = [];
      for (const [z, rad] of [
        [z0, r0],
        [z1, r1],
      ]) {
        const row: V[] = [];
        for (let i = 0; i <= 14; i++) {
          const th = (i / 14) * TAU;
          row.push(toLocal(bf, Math.cos(th) * rad, Math.sin(th) * rad * 1.24, z));
        }
        rows.push(row);
      }
      m.drape(rows, l % 2 === 0 ? polishedSteel : steel);
      m.tube(rows[1], [0.2], l === 2 ? look.trim : darkSteel, 4);
    }
    // Split angled front-left & front-right articulated Gothic tassets draping over upper thighs
    for (const side of [-1, 1]) {
      const lift = side * gait * 1.25;
      const tasRows: V[][] = [
        [
          toLocal(bf, 4.9, side * 1.15, -1.6),
          toLocal(bf, 4.45, side * 2.85, -1.4),
          toLocal(bf, 2.75, side * 4.55, -1.6),
        ],
        [
          toLocal(bf, 5.45 + Math.max(0, lift), side * 1.2, -5.8),
          toLocal(bf, 4.95 + Math.max(0, lift) * 0.8, side * 3.1, -5.5),
          toLocal(bf, 3.1 + Math.max(0, lift) * 0.5, side * 5.05, -5.9),
        ],
      ];
      m.drape(tasRows, polishedSteel);
      m.tube(tasRows[1], [0.22], look.trim, 4);
      m.rod(tasRows[0][0], tasRows[1][0], 0.18, darkSteel, 0.18, 4);
      m.rod(tasRows[0][2], tasRows[1][2], 0.18, darkSteel, 0.18, 4);
      // Mid-lame crease line & brass buckle rivet
      const mid = [lerp(tasRows[0][0], tasRows[1][0], 0.5), lerp(tasRows[0][2], tasRows[1][2], 0.5)];
      m.rod(mid[0], mid[1], 0.16, darkSteel, 0.16, 4);
      m.orb(lerp(tasRows[0][1], tasRows[1][1], 0.28), 0.26, 0.26, 0.26, gold, 4);
    }
    return;
  }

  if (look.skirt === 'kaftan') {
    // sec_08, sec_34, sec_24, sec_41: Rich gold/ivory-bordered split brocade kaftan over under-robe!
    const drop = look.skirtDrop;
    // Inner under-robe (ivory/cream or maroon)
    m.lathe(
      toLocal(bf, -0.5, 0, -drop + 1.4),
      belt,
      [
        [0, 5.2],
        [0.4, 4.7],
        [0.95, 3.7],
        [1, 0],
      ],
      look.underRobeInk,
      14,
      1.18
    );

    const trimC = look.helm === 'palace_helm' || look.helm === 'litham_turban' ? cloth(ivory) : gold;
    const kaftanSampler: SurfaceSampler = (u, v) => {
      if (v < 0.095 || u < 0.08 || u > 0.92) return trimC;
      if (v < 0.13) return teamDark;
      return cloth(tint(teamRaw, 0.88 + 0.16 * Math.sin(u * Math.PI * 3)));
    };
    // Front split left/right kaftan panels parting cleanly with stride
    for (const side of [-1, 1]) {
      const swing = side * gait * 2.2;
      const rows: V[][] = [];
      for (let r = 0; r < 4; r++) {
        const t = r / 3; // 0=hem, 1=belt
        const z = mixN(-drop, 2.2, t);
        const flare = mixN(1.38, 1.0, t);
        const row: V[] = [];
        for (let c = 0; c < 4; c++) {
          const u = c / 3;
          const th = side * (0.28 + u * 1.42);
          row.push(
            toLocal(
              bf,
              Math.cos(th) * 4.25 * flare + (1 - t) * swing,
              Math.sin(th) * 5.0 * flare,
              z
            )
          );
        }
        rows.push(row);
      }
      m.drape(rows, teamC, kaftanSampler);
    }
    // Sweeping back kaftan skirt panel
    const backRows: V[][] = [];
    for (let r = 0; r < 4; r++) {
      const t = r / 3;
      const z = mixN(-drop, 2.2, t);
      const flare = mixN(1.42, 1.0, t);
      const row: V[] = [];
      for (let c = 0; c < 6; c++) {
        const u = c / 5;
        const th = 1.68 + u * (TAU - 3.36);
        row.push(
          toLocal(
            bf,
            Math.cos(th) * 4.35 * flare - (1 - t) * (1.2 + Math.abs(gait) * 1.4),
            Math.sin(th) * 5.1 * flare,
            z
          )
        );
      }
      backRows.push(row);
    }
    m.drape(backRows, teamC, kaftanSampler);
    return;
  }

  if (look.skirt === 'robe') {
    // Full-length pleated monastic cassock / Imam robe / female villager dress
    const drop = look.skirtDrop;
    const hemR = look.monk ? 6.4 : 6.1;
    const hem = toLocal(bf, -0.4 - gait * 0.85, 0, -drop);
    const robeSampler: SurfaceSampler = (u, v) => {
      const border = look.monk
        ? look.civ === 'saracens'
          ? v < 0.08
          : v < 0.055
        : v < 0.06;
      if (border) return look.monk ? (look.civ === 'saracens' ? gold : cloth(ivory)) : look.trim;
      const pleat = 0.88 + 0.14 * Math.cos(u * TAU * 7);
      const baseCol = look.woman && look.civ === 'britons' ? teamRaw : look.torsoInk & 0xffffff;
      return cloth(tint(baseCol, pleat));
    };
    m.lathe(
      hem,
      belt,
      [
        [0, 0],
        [0.01, hemR],
        [0.32, hemR - 0.7],
        [0.72, 4.9],
        [0.98, 3.85],
        [1, 0],
      ],
      teamC,
      16,
      1.18,
      0.24,
      8,
      robeSampler
    );
    // Front team-colored apron / scapular panel
    if (look.woman || look.monk) {
      const panelInk = look.woman ? cloth(ivory) : teamC;
      const rows: V[][] = [
        [toLocal(bf, 4.35, -2.15, 2.2), toLocal(bf, 4.65, 0, 2.2), toLocal(bf, 4.35, 2.15, 2.2)],
        [
          toLocal(bf, hemR * 0.92 + Math.max(0, gait) * 1.4, -2.75, -drop + 1.8),
          toLocal(bf, hemR * 0.96 + Math.max(0, gait) * 1.6, 0, -drop + 1.4),
          toLocal(bf, hemR * 0.92 + Math.max(0, gait) * 1.4, 2.75, -drop + 1.8),
        ],
      ];
      m.drape(rows, panelInk);
    }
    return;
  }

  // 'tunic' or 'apron'
  const drop = look.skirtDrop;
  const skirtInk =
    look.worker
      ? look.torsoInk
      : look.chestTabard
        ? teamC
        : look.torsoInk;
  const hemR = 5.2;
  const tunicSampler: SurfaceSampler | undefined = !look.worker
    ? (u, v) => {
        if (v < 0.08) return look.trim;
        const f = Math.cos(u * TAU);
        if (look.chestTabard && f > 0.25) return teamC;
        return cloth(tint(skirtInk & 0xffffff, 0.88 + 0.14 * Math.cos(u * TAU * 6)));
      }
    : undefined;
  m.lathe(
    toLocal(bf, -0.3 - gait * 0.65, 0, -drop),
    belt,
    [
      [0, 0],
      [0.01, hemR],
      [0.35, hemR - 0.5],
      [0.95, 3.8],
      [1, 0],
    ],
    skirtInk,
    14,
    1.22,
    0.16,
    6,
    tunicSampler
  );
  if (look.skirt === 'apron') {
    m.drape(
      [
        [toLocal(bf, 4.1, -2.15, 2.4), toLocal(bf, 4.4, 0, 2.4), toLocal(bf, 4.1, 2.15, 2.4)],
        [toLocal(bf, 5.15, -2.55, -drop + 0.8), toLocal(bf, 5.38, 0, -drop + 0.5), toLocal(bf, 5.15, 2.55, -drop + 0.8)],
      ],
      look.civ === 'saracens' ? cloth(parchment) : walnut
    );
  }
}

// ============================================================================
// Main Character Renderer
// ============================================================================

export function figure(m: Model, p: ActorPose): void {
  if (p.type === 'tokatci') return tokatciFigure(m, p);
  if (p.type === 'poyraz_alp_foot') return heroFigure(m, p);
  const look = resolveLook(p);
  const { phase, cargo, job, state } = p;
  const teamRaw = p.team & 0xffffff;
  const teamC = cloth(teamRaw);
  const t = phase * TAU;
  const breath = Math.sin(t);

  const walk = state === 'walk';
  const attack = state === 'attack';
  const idle = state === 'idle';
  const die = state === 'die';
  const farming = job === 'food' || job === 'farm';
  const using = state === 'build' || state === 'gather' || (look.worker && attack && !look.archer);

  const shieldWall = p.tactic === 'shield_wall' ? 1 : 0;
  const brace = p.tactic === 'brace' ? 1 : 0;
  const cleaveTactic = p.tactic === 'cleave' ? 1 : 0;
  const volleyTactic = p.tactic === 'volley' ? 1 : 0;
  const recoil = p.recoil ? 1 : 0;

  // Cohesive death collapse transform (true 3D articulated fall!)
  const death = die ? createDeathXform(phase) : null;
  const W = (v: V): V => (death ? death.toW(v) : v);
  const D = (v: V): V => (death ? death.dirW(v) : v);

  // Action timing envelopes
  const high = using ? pulse(phase, 0, 0.24, 0.24, 0.48) : 0;
  const low = using ? pulse(phase, 0.26, 0.48, 0.54, 0.98) : 0;
  const wind = attack ? pulse(phase, 0.01, 0.21, 0.22, 0.36) : 0;
  const strike = attack ? pulse(phase, 0.19, 0.36, 0.42, 0.78) : 0;
  const aim = attack ? pulse(phase, 0.01, 0.28, 0.42, 0.72) : 0;
  const bowDraw = look.archer && attack ? pulse(phase, 0.0, 0.32, 0.33, 0.38) : 0;
  const release = attack ? pulse(phase, 0.34, 0.38, 0.40, 0.58) : 0;

  // AoE IV signature idle sword-inspection window (sec_55.png!)
  const canInspectSword = idle && !shieldWall && !recoil && (look.swordLine && !look.twoHand && look.weapon !== 'club');
  const inspect = canInspectSword ? pulse(phase, 0.40, 0.50, 0.72, 0.82) : 0;

  // Heroic human skeletal anchor heights (~50u tall to crown, ~58-62u to plume!)
  const gait = walk ? Math.cos(t) : 0;
  const moveAmt = walk ? 1.0 : attack ? 0.55 : 0.0;
  const hipSwayY = walk ? -0.95 * breath : idle ? 0.62 * Math.sin(t - 0.5) : 0;
  const hipShiftX =
    low * 2.2 -
    high * 1.9 +
    strike * (p.combo === 2 ? 4.8 : 2.9) -
    wind * 2.4 -
    recoil * 1.8;
  const hipZ =
    24.5 +
    (walk ? -1.35 * Math.cos(2 * t) : idle ? 0.38 * breath : 0) -
    brace * 5.2 -
    shieldWall * 3.8 -
    low * (farming ? 4.0 : 2.6) -
    strike * (p.combo === 2 ? 2.4 : 1.5) -
    (death ? death.collapse * 3.2 : 0);

  const hip: V = [hipShiftX, hipSwayY, hipZ];
  const leanFwd =
    (walk ? 2.1 : idle ? 0.45 + 0.25 * breath : 0.6) +
    low * (farming ? 7.4 : 6.2) -
    high * 2.5 +
    (cargo ? 2.8 : 0) +
    strike * (p.combo === 2 ? 4.6 : 3.2) -
    wind * 2.3 +
    brace * 4.4 +
    shieldWall * 2.6 -
    recoil * 2.8;

  const chest = plus(hip, leanFwd, 0, 14.3 - (leanFwd * leanFwd) / 34);
  const neck = plus(chest, 0.35, 0, 3.4);

  const combo = cleaveTactic ? 1 : (p.combo ?? 0);
  const twist =
    -gait * 0.26 +
    (low * 0.22 - high * 0.30) +
    (attack && !look.archer && !look.cross && !look.gun && !look.worker
      ? combo === 1
        ? -wind * 0.55 + strike * 0.68
        : combo === 2
          ? -wind * 0.36 + strike * 0.45
          : -wind * 0.42 + strike * 0.48
      : 0) +
    (idle && inspect > 0 ? inspect * 0.14 : 0) +
    (shieldWall ? -0.22 : 0) +
    (brace ? 0.18 : 0);

  const bf = buildBodyFrame(hip, chest, twist);
  const headBase = addV(neck, plus(scaleV(bf.f, 0.48 + low * 1.6 - recoil * 0.8), 0, 0, 3.55 - low * 0.8));

  // Head scan & posture angles (remember ArmorParts: +pitch = look DOWN!)
  const headYaw = idle
    ? (inspect > 0 ? -0.18 * inspect : 0.46 * Math.sin(t) * smooth(Math.sin(t * 0.5)))
    : walk
      ? gait * 0.08
      : attack && look.archer
        ? -0.16 * aim
        : death
          ? death.yawOff
          : 0;
  const headPitch =
    idle
      ? inspect * 0.30 + 0.04 * breath
      : low * 0.28 + brace * 0.12 + shieldWall * 0.10 - recoil * 0.24 - volleyTactic * 0.14;

  // ---- LEGS & BOOTS / SABATONS (Sculpted heroic anatomy!) ----
  for (const side of [-1, 1]) {
    const u = (phase + (side === 1 ? 0 : 0.5)) % 1;
    // Planted foot moves linearly backward during stance (u < 0.5) so zero foot-sliding!
    const walkX = u < 0.5 ? 9.4 - 37.6 * u : -9.4 + 18.8 * smooth((u - 0.5) * 2);
    const walkRise = u > 0.5 ? Math.sin((u - 0.5) * TAU) * 5.8 : 0;

    let footX: number;
    let footY = side * (walk ? 2.85 : brace ? 4.45 : shieldWall ? 4.2 : 3.9);
    let footZ = 2.25;

    if (walk) {
      footX = walkX;
      footZ = 2.25 + walkRise;
    } else if (die) {
      // Buckling knees during collapse
      footX = side * 3.8 + (death!.collapse * 2.5);
      footY = side * (3.6 + death!.collapse * 1.4);
      footZ = 2.25 + (side === 1 ? death!.collapse * 1.2 : 0);
    } else if (brace) {
      footX = side * 6.4;
    } else if (shieldWall) {
      footX = side * 4.5;
    } else if (attack && !look.archer && !look.cross && !look.gun) {
      footX = side * (combo === 2 ? 5.8 : 3.8) + (side === -1 ? strike * 3.2 : 0);
    } else if (using) {
      footX = side * 3.6;
    } else {
      // Relaxed hero contrapposto idle stance (sec_51.png, sec_08.png!)
      footX = side * 1.25;
    }

    const foot: V = [footX, footY, footZ];
    const hipSocket = addV(hip, scaleV(bf.r, side * 2.65));
    const pole: V = [1.0, side * (0.28 + brace * 0.25 + shieldWall * 0.2), 0.15];
    const knee = solveIK(hipSocket, foot, 12.1, 11.2, pole);

    // Sculpted athletic thigh (tapers cleanly into knee!)
    const wHip = W(hipSocket);
    const wKnee = W(knee);
    const wFoot = W(foot);
    m.lathe(
      wKnee,
      wHip,
      [
        [0, 2.02],
        [0.32, 2.38],
        [0.72, 2.95],
        [0.98, 3.12],
        [1, 0],
      ],
      look.thighInk,
      10,
      1.05
    );

    // Sculpted calf / fluted steel greave / leather boot shaft
    m.lathe(
      wFoot,
      wKnee,
      [
        [0, 1.42],
        [0.24, 1.62],
        [0.62, 2.18],
        [0.96, 2.08],
        [1, 0],
      ],
      look.greaveInk,
      10,
      1.02,
      look.heavyPlate && look.greaveInk >>> 24 === MAT_STEEL ? 0.06 : 0,
      6
    );

    // Boot cuff collar right below knee
    const cuffBot = lerp(wFoot, wKnee, 0.72);
    const cuffTop = lerp(wFoot, wKnee, 0.84);
    m.rod(cuffBot, cuffTop, 2.28, look.bootInk, 2.42, 10);
    if (look.elite || look.civ === 'saracens') {
      m.rod(lerp(wFoot, wKnee, 0.81), lerp(wFoot, wKnee, 0.86), 2.48, look.civ === 'saracens' ? gold : look.trim, 2.46, 10);
    }

    // Articulated armored Gothic poleyn knee cop + side wing (sec_51.png!)
    if (look.kneePlate) {
      const kp = addV(wKnee, scaleV(D([1, 0, 0]), 1.15));
      m.orb(kp, 1.72, 2.15, 2.12, look.civ === 'saracens' ? gold : polishedSteel, 10);
      // Outer fan wing guarding side of knee
      m.orb(addV(wKnee, scaleV(D([0, side, 0]), 1.85)), 1.05, 0.58, 1.55, look.civ === 'saracens' ? brass : polishedSteel, 7);
    }

    // Articulated sabaton / pointed medieval war boot anchored cleanly at z=0 with slight heroic toe splay
    const fwdStep = D(unit([1, side * (walk ? 0.08 : 0.28), 0]));
    const heelPos = addV(wFoot, plus(scaleV(fwdStep, 0.25), 0, 0, -1.05));
    const toePos = addV(wFoot, plus(scaleV(fwdStep, 3.85), 0, 0, -1.05));
    // Grounded leather sole
    m.tube([heelPos, lerp(heelPos, toePos, 0.55), toePos], [1.48, 1.56, 0.88], black, 7, 0.62);
    // Upper armored sabaton / curved Saracen boot toe
    const instep = addV(wFoot, plus(scaleV(fwdStep, 0.45), 0, 0, 0.22));
    const vampTip = addV(wFoot, plus(scaleV(fwdStep, 3.95), 0, 0, look.civ === 'saracens' ? -0.3 : -0.76));
    m.tube([instep, lerp(instep, vampTip, 0.6), vampTip], [1.66, 1.46, look.civ === 'saracens' ? 0.52 : 0.74], look.bootInk, 8, 0.72);
  }

  // ---- TORSO, FAULDS/KAFTAN, BELT & CAPE ----
  if (!death) {
    drawSkirtAndFaulds(m, hip, chest, bf, look, p, gait);
    drawTorso(m, hip, chest, neck, bf, look, p);
    drawBeltAndGear(m, hip, chest, bf, look, p);

    if (look.cape) {
      const shL = addV(chest, scaleV(bf.r, -5.85));
      const shR = addV(chest, scaleV(bf.r, 5.85));
      drawFlowingCape(
        m,
        shL,
        shR,
        hip,
        phase,
        moveAmt + (strike * 0.6),
        look.capeLen,
        teamRaw,
        look.trim,
        look.capeFur
      );
    }
  } else {
    // Cohesive collapsed torso, skirt & gear
    const wHip = W(hip);
    const wChest = W(chest);
    const wNeck = W(neck);
    m.lathe(
      wHip,
      wNeck,
      [
        [0, 0],
        [0.05, 3.8],
        [0.3, 3.7],
        [0.75, 4.95],
        [0.95, 2.5],
        [1, 0],
      ],
      look.torsoInk,
      14,
      1.28,
      look.flutedTorso ? 0.12 : 0,
      8
    );
    const hemStart = W(plus(hip, 0, 0, 2.2));
    const hemEnd = W(plus(hip, -0.4, 0, -look.skirtDrop * 0.65));
    m.lathe(
      hemEnd,
      hemStart,
      [
        [0, 4.9],
        [0.4, 4.4],
        [0.92, 3.7],
        [1, 0],
      ],
      look.skirt === 'faulds' ? steel : look.worker || look.monk ? look.torsoInk : teamC,
      12,
      1.18
    );
    m.rod(
      addV(wHip, scaleV(D([0, 0, 1]), 1.8)),
      addV(wHip, scaleV(D([0, 0, 1]), 3.5)),
      4.15,
      look.beltInk,
      4.15,
      12
    );
  }

  // ---- HEAD & HELMET ----
  drawHeadAndHelm(m, W(headBase), headYaw, headPitch + (death ? death.pitchTilt * 0.85 : 0), {
    style: look.helm,
    team: teamRaw,
    skin: look.skin,
    hair: look.hair,
    trim: look.trim,
    phase,
    moving: walk,
    woman: look.woman,
    beard: look.beard,
    veterancy: p.veterancy,
    armorTier: p.armorTier,
  });

  // ---- HAND TARGETS, WEAPONS, SHIELDS & CARGO ----
  const shoulderL = addV(chest, addV(scaleV(bf.r, -6.15), scaleV(bf.u, -0.6)));
  const shoulderR = addV(chest, addV(scaleV(bf.r, 6.15), scaleV(bf.u, -0.6)));
  const hand: [V, V] = [
    addV(chest, plus(scaleV(bf.r, -7.2), gait * 5.8, 0, -13.2 + 2.2 * Math.max(gait, 0))),
    addV(chest, plus(scaleV(bf.r, 7.2), -gait * 5.8, 0, -13.2 + 2.2 * Math.max(-gait, 0))),
  ];

  // Weapon / Shield / Cargo placement
  if (death) {
    // Collapsed arms splayed organically beside the fallen body
    hand[0] = W(addV(chest, [-1.5, -10.5, -11.5]));
    hand[1] = W(addV(chest, [3.5, 11.2, -10.2]));
    const dropPos: V = p.knockdown ? hand[1] : [death.dropX + 6.5, 13.5, 1.05];
    if (look.weapon) {
      drawWeapon(m, dropPos, p.knockdown ? D(unit([0.66, 0.69, 0.28])) : unit([0.85, 0.48, 0.04]), [0.45, -0.88, 0.12], {
        style: look.weapon,
        team: teamRaw,
        trim: look.trim,
        phase,
        weaponTier: p.weaponTier,
      });
    }
    if (look.shield) {
      drawShield(
        m,
        p.knockdown ? hand[0] : [death.dropX - 1.5, -11.4, 1.15],
        p.knockdown ? D([1, 0, 0]) : [0.08, -0.05, 0.99],
        [0, 1, 0],
        p.knockdown ? D([0, 0, 1]) : [1, 0, 0],
        { style: look.shield, team: teamRaw, trim: look.trim, scale: look.shieldScale, phase }
      );
    }
  } else if (cargo) {
    // Carrying gathered wood / gold / stone / food
    const q = addV(chest, addV(scaleV(bf.f, 8.2), scaleV(bf.u, -5.2)));
    hand[0] = addV(q, [-0.5, -5.4, -2.5]);
    hand[1] = addV(q, [-0.5, 5.4, -2.5]);
    drawCargoBundle(m, q, cargo);
  } else if (look.monk && look.weapon) {
    // Monk / Imam staff held tall in right hand
    hand[1] = addV(chest, [5.4 + aim * 2.5, 6.2, -6.2 + aim * 7.2]);
    drawWeapon(m, hand[1], unit([0.08 + aim * 0.2, 0.02, 0.99]), [0, 1, 0], {
      style: look.weapon,
      team: teamRaw,
      trim: look.trim,
      phase,
      moving: walk,
      weaponTier: p.weaponTier,
    });
    if (p.carryingRelic) {
      // Gleaming golden Relic reliquary chest cradled proudly in the off-hand!
      hand[0] = addV(chest, [7.6, -4.4, -4.8 + breath * 0.35]);
      drawRelicBox(m, plus(hand[0], 0.8, 0.4, 2.2), phase);
    } else {
      hand[0] = addV(chest, [5.6 + aim * 6.5, -5.2, -4.2 + aim * 9.8]);
    }
  } else if (look.worker && !look.archer) {
    // Villager tools: axe, pickaxe, sickle, hammer
    const pitch = using
      ? 1.25 + high * 1.05 - low * (farming ? 2.18 : 2.05)
      : idle
        ? 1.72 + 0.12 * breath
        : 1.82 - 0.22 * gait;
    const grip = using
      ? addV(chest, [5.4 + low * 2.4 + high * 3.4, 2.2 + high * 1.8, -5.8 + high * 12.2 - low * (farming ? 4.8 : 2.8)])
      : addV(hand[1], [2.4, -0.4, 1.2]);
    const dir = unit([Math.cos(pitch), -0.08 * (using ? 1 : 0), Math.sin(pitch)]);
    const flat = unit([Math.sin(pitch), 0, -Math.cos(pitch)]);
    hand[1] = grip;
    if (using) hand[0] = addV(grip, scaleV(dir, 5.2 - low * 1.8));
    if (look.tool !== 'none') {
      drawWeapon(m, grip, dir, flat, {
        style: look.tool,
        team: teamRaw,
        trim: look.trim,
        phase,
        moving: walk,
      });
    }
  } else if (look.archer && look.weapon) {
    // Bow / English Longbow / Recurve Bow with real draw flexing & loaded arrow!
    const aimElev = volleyTactic * 0.24;
    const aimDir = unit([Math.cos(aimElev), 0.05, Math.sin(aimElev)]);
    const resting = !attack;
    hand[0] = resting
      ? addV(chest, [7.8, -4.2, -5.8 + breath * 0.3])
      : addV(chest, [14.4 + aim * 1.8, -1.8, -0.4 + aim * 2.4 + volleyTactic * 1.8]);
    hand[1] = resting
      ? addV(chest, [5.2, 5.4, -8.5])
      : addV(chest, [5.6 - bowDraw * 5.8 + release * 2.8, 2.6, 0.2 + aim * 2.2 + volleyTactic * 1.4]);
    const bowDir = resting ? unit([0.66, 0.56, -0.50]) : aimDir;
    const bowFlat = resting ? unit([0.28, -0.45, 0.85]) : [0, 0, 1] as V;
    drawWeapon(m, hand[0], bowDir, bowFlat, {
      style: look.weapon,
      team: teamRaw,
      trim: look.trim,
      phase,
      draw: bowDraw,
      loaded: attack && phase < 0.36,
      moving: walk,
      weaponTier: p.weaponTier,
    });
  } else if ((look.cross || look.gun) && look.weapon) {
    // Crossbow / Arbalest / Hand Cannon braced at shoulder level with recoil kick!
    const kick = release * 2.8;
    const elev = aim * (0.04 + volleyTactic * 0.22) - (1 - aim) * (look.gun ? 0.04 : 0.18) + (look.gun ? release * 0.14 : 0);
    const butt = addV(chest, [0.5 - kick, 3.8, -4.4 + aim * 5.2]);
    const wDir = unit([Math.cos(elev), look.gun && !attack ? -0.38 : -0.18, Math.sin(elev)]);
    const wFlat = unit([look.gun && !attack ? 0.38 : 0.18, 0.98, 0]);
    hand[1] = addV(butt, scaleV(wDir, 4.8));
    hand[0] = addV(butt, addV(scaleV(wDir, 12.2), [0, -0.6, -0.6]));
    drawWeapon(m, hand[1], wDir, wFlat, {
      style: look.weapon,
      team: teamRaw,
      trim: look.trim,
      phase,
      loaded: !look.gun && (!attack || phase < 0.36 || phase > 0.72),
      moving: walk,
      weaponTier: p.weaponTier,
    });
  } else if (look.pole && look.weapon) {
    // Spear / Pike / Halberd / Glaive (sec_41.png diagonal carry & brace anti-cavalry crouch!)
    const isGlaive = look.weapon === 'glaive';
    if (brace) {
      // Deep anti-cavalry brace wall stance!
      hand[1] = addV(chest, [-0.6, 5.2, -7.2]);
      hand[0] = addV(chest, [11.2, -0.8, -6.4]);
      const pDir = unit(sub(hand[0], hand[1]));
      drawWeapon(m, hand[1], pDir, [0, 0, 1], {
        style: look.weapon,
        team: teamRaw,
        trim: look.trim,
        phase,
        moving: false,
        weaponTier: p.weaponTier,
      });
    } else if (isGlaive && !attack) {
      // sec_41.png: Iconic diagonal heroic glaive carry right across torso!
      hand[1] = addV(chest, [5.6, 4.8, -7.2 + breath * 0.25]);
      hand[0] = addV(chest, [7.2, -3.2, -1.8 + breath * 0.25]);
      const gDir = unit(sub(hand[0], hand[1]));
      drawWeapon(m, hand[1], gDir, unit([0.65, 0.25, -0.72]), {
        style: 'glaive',
        team: teamRaw,
        trim: look.trim,
        phase,
        moving: walk,
        weaponTier: p.weaponTier,
      });
    } else {
      // Authentic trailing-butt mid-shaft grip! Keeps 14ft pike & halberd cleanly balanced & inside canvas margins.
      const isPike = look.weapon === 'pike';
      const tilt = (isPike ? 1.28 : 1.18) - strike * (isPike ? 1.16 : 1.08) + wind * 0.22;
      const thrustX = isPike ? -8.5 - wind * 4.5 + strike * 7.5 : -2.5 - wind * 4.0 + strike * 7.8;
      const carryX = isPike ? 3.8 : 4.2;
      hand[1] = addV(
        chest,
        [attack ? thrustX : carryX, 5.4, -7.8 + wind * 2.0 + strike * 1.1]
      );
      const along = unit([Math.cos(tilt), isPike ? -0.12 : -0.18, Math.sin(tilt)]);
      hand[0] = addV(hand[1], scaleV(along, isPike ? 10.5 : 8.8));
      const pFlat = unit([Math.sin(tilt), 0, -Math.cos(tilt)]);
      drawWeapon(m, hand[1], along, pFlat, {
        style: look.weapon,
        team: teamRaw,
        trim: look.trim,
        phase,
        moving: walk,
        weaponTier: p.weaponTier,
      });
    }
  } else if (look.javelin && look.weapon) {
    // Skirmisher poised javelin throw + shield
    const tilt = 0.28 + wind * 0.35 - strike * 0.42;
    hand[1] = addV(chest, [2.2 - wind * 6.5 + strike * 8.2, 6.2, 1.5 + wind * 5.2 - strike * 2.8]);
    const jDir = unit([Math.cos(tilt), -0.05, Math.sin(tilt)]);
    drawWeapon(m, hand[1], jDir, [0, 1, 0], {
      style: 'javelin',
      team: teamRaw,
      trim: look.trim,
      phase,
      moving: walk,
      weaponTier: p.weaponTier,
    });
    if (look.shield) {
      hand[0] = addV(chest, [6.2 + shieldWall * 2.4, -6.2 + shieldWall * 2.8, -5.8 + shieldWall * 3.8]);
      drawShield(
        m,
        addV(hand[0], [1.4, -0.6, 0.2]),
        unit([0.88, -0.45, 0.1]),
        [0, 1, 0],
        [0, 0, 1],
        { style: look.shield, team: teamRaw, trim: look.trim, scale: look.shieldScale, phase }
      );
    }
  } else if (look.twoHand && look.weapon) {
    // Massive two-handed Greatsword or Heavy Scimitar (sec_24.png!)
    let wDir: V;
    let wFlat: V;
    if (attack) {
      if (combo === 1 || cleaveTactic) {
        // Huge sweeping horizontal cleave arc!
        const ang = -1.45 * wind + 1.85 * strike;
        hand[1] = addV(chest, [4.8 + Math.cos(ang) * 4.5, 4.2 - Math.sin(ang) * 6.2, -4.8 + wind * 2.5]);
        wDir = unit([Math.cos(ang), -Math.sin(ang) * 1.15, 0.12 + wind * 0.28 - strike * 0.18]);
        wFlat = [0, 0, 1];
      } else {
        // Massive overhead diagonal slam!
        const pitch = 0.85 + wind * 1.25 - strike * 2.05;
        hand[1] = addV(chest, [3.8 - wind * 4.2 + strike * 7.8, 3.8, -4.2 + wind * 10.2 - strike * 5.2]);
        wDir = unit([Math.cos(pitch), -0.22, Math.sin(pitch)]);
        wFlat = unit([Math.sin(pitch), 0.12, -Math.cos(pitch)]);
      }
      hand[0] = addV(hand[1], scaleV(wDir, -3.2));
    } else if (walk) {
      hand[1] = addV(chest, [5.6, 4.4, -9.2 + breath * 0.35]);
      wDir = unit([0.66, -0.58, -0.46]);
      hand[0] = addV(hand[1], scaleV(wDir, -3.4));
      wFlat = unit([0.48, 0.32, 0.82]);
    } else {
      // Heroic two-handed grip across body (both hands clearly locked on hilt, sec_24.png!)
      hand[1] = addV(chest, [6.4, 4.6, -9.8 + breath * 0.25]);
      wDir = unit([0.64, -0.52, -0.56]);
      hand[0] = addV(hand[1], scaleV(wDir, -3.5));
      wFlat = unit([0.52, 0.32, 0.79]);
    }
    drawWeapon(m, hand[1], wDir, wFlat, {
      style: look.weapon,
      team: teamRaw,
      trim: look.trim,
      phase,
      moving: walk,
      weaponTier: p.weaponTier,
    });
  } else if (look.weapon) {
    // One-handed sword / scimitar / club + shield!
    let wDir: V;
    let wFlat: V;
    if (attack) {
      if (combo === 1) {
        // Horizontal forehand slash!
        const ang = -1.3 * wind + 1.65 * strike;
        hand[1] = addV(chest, [4.2 + Math.cos(ang) * 4.8, 5.2 - Math.sin(ang) * 6.5, -5.2 + wind * 2.0]);
        wDir = unit([Math.cos(ang), -Math.sin(ang) * 1.12, 0.08]);
        wFlat = unit([0, 0, 1]);
      } else if (combo === 2) {
        // Forward lunge thrust!
        hand[1] = addV(chest, [3.2 - wind * 4.5 + strike * 10.6, 5.2 - strike * 1.8, -6.5 + strike * 1.8]);
        wDir = unit([0.96, -0.18, 0.12 - wind * 0.2]);
        wFlat = [0, 0, 1];
      } else {
        // Powerful overhead diagonal cleave!
        const pitch = 0.8 + wind * 1.32 - strike * 2.05;
        hand[1] = addV(chest, [4.4 - wind * 4.2 + strike * 8.4, 5.4 - strike * 2.5, -5.4 + wind * 10.8 - strike * 4.8]);
        wDir = unit([Math.cos(pitch), -0.25 * strike, Math.sin(pitch)]);
        wFlat = unit([Math.sin(pitch), 0.15, -Math.cos(pitch)]);
      }
    } else if (inspect > 0) {
      // Iconic AoE IV sword-inspection idle pose (sec_55.png!)
      const restGrip = addV(chest, [5.6, 7.2, -11.4]);
      const inspGrip = addV(chest, [8.2, 5.8, -7.4]);
      hand[1] = lerp(restGrip, inspGrip, inspect);
      const restDir = unit([0.62, -0.44, -0.65]);
      const inspDir = unit([0.14, -0.98, 0.14]);
      wDir = unit(lerp(restDir, inspDir, inspect));
      const restFlat = unit([0.62, 0.35, 0.70]);
      const inspFlat = unit([0.24, 0.16, 0.96]);
      wFlat = unit(lerp(restFlat, inspFlat, inspect));
    } else if (shieldWall) {
      // Sword tucked tightly behind raised shield!
      hand[1] = addV(chest, [3.5, 6.2, -9.2]);
      wDir = unit([0.85, -0.1, 0.52]);
      wFlat = unit([-0.5, 0, 0.86]);
    } else {
      // Heroic rest carry matching sec_51.png & sec_08.png!
      const sw = walk ? gait * 3.8 : 0;
      hand[1] = addV(chest, [5.6 - sw, 7.2, -11.4 + (walk ? Math.max(0, -gait) * 1.6 : breath * 0.22)]);
      wDir = unit([0.62 - sw * 0.05, -0.44, -0.65]);
      wFlat = unit([0.62, 0.35, 0.70]);
    }
    drawWeapon(m, hand[1], wDir, wFlat, {
      style: look.weapon,
      team: teamRaw,
      trim: look.trim,
      phase,
      moving: walk,
      weaponTier: p.weaponTier,
    });

    // Off-hand shield!
    if (look.shield) {
      if (shieldWall) {
        // Shield hoisted high directly across chest/jaw!
        hand[0] = addV(chest, [7.8, -1.8, -3.2]);
        drawShield(m, addV(hand[0], [1.6, 0, 0.6]), unit([0.96, -0.24, 0.12]), [0, 1, 0], [0, 0, 1], {
          style: look.shield,
          team: teamRaw,
          trim: look.trim,
          scale: look.shieldScale * 1.04,
          phase,
        });
      } else if (inspect > 0) {
        // Shield relaxed outward/sideways so the inspecting blade gleams cleanly in front (sec_55.png!)
        const restHand = addV(chest, [6.4, -5.6, -7.2]);
        const inspHand = addV(chest, [1.2, -9.2, -8.8]);
        hand[0] = lerp(restHand, inspHand, inspect);
        const sFwd = unit(lerp([0.88, -0.46, 0.08], [0.38, -0.92, 0.08], inspect));
        drawShield(m, addV(hand[0], scaleV(sFwd, 1.5)), sFwd, [0, 1, 0], [0, 0, 1], {
          style: look.shield,
          team: teamRaw,
          trim: look.trim,
          scale: look.shieldScale,
          phase,
        });
      } else {
        // Iconic forward-angled heroic presentation (sec_51.png, sec_08.png, sec_34.png!)
        const sSwing = walk ? -gait * 2.1 : 0;
        hand[0] = addV(chest, [6.4 + wind * 2.5 - strike * 2.4 + sSwing + recoil * 1.4, -5.6 + recoil * 1.5, -7.2 + wind * 2.5 + recoil * 2.2]);
        const sFwd = unit([0.88, -0.46, 0.08]);
        drawShield(m, addV(hand[0], scaleV(sFwd, 1.45)), sFwd, [0, 1, 0], [0, 0, 1], {
          style: look.shield,
          team: teamRaw,
          trim: look.trim,
          scale: look.shieldScale,
          phase,
        });
      }
    }
  }

  // ---- ARMS, PAULDRONS, COUTERS, VAMBRACES & GAUNTLETS (2-bone IK!) ----
  for (let i = 0; i < 2; i++) {
    const side = i * 2 - 1; // -1 = left, +1 = right
    const sh = W(i === 0 ? shoulderL : shoulderR);
    const wr = hand[i];
    const pole: V = death
      ? [0.2, side, 0.6]
      : i === 1 && look.archer && attack
        ? [-0.55, 0.85, 0.48]
        : [-0.62, side * 0.68, -0.42];
    const elbow = solveIK(sh, wr, 9.2, 8.8, D(pole));

    // Upper arm / rerebrace / chainmail sleeve
    m.lathe(
      elbow,
      sh,
      [
        [0, 1.72],
        [0.45, 2.08],
        [0.95, 2.38],
        [1, 0],
      ],
      look.upperArmInk,
      10
    );

    // Multi-lame sculpted pauldron / shoulder cap (sec_51, sec_34, sec_24!)
    if (look.pauldron === 'bare') m.orb(addV(sh, [0, side * 0.35, 0]), 2.5, 2.4, 2.3, look.hiVis ? look.torsoInk : look.upperArmInk, 9);
    else drawPauldron(m, sh, side, D(bf.f), look.pauldron, teamRaw, look.trim);

    // Sculpted elbow couter (Gothic winged armor cop!)
    if (look.couterPlate) {
      const cInk = look.civ === 'saracens' ? gold : polishedSteel;
      m.orb(elbow, 1.78, 1.78, 1.78, cInk, 9);
      m.orb(addV(elbow, scaleV(D([0, side, 0]), 1.15)), 0.95, 0.48, 1.25, cInk, 6);
    } else {
      m.orb(elbow, 1.65, 1.65, 1.65, look.upperArmInk, 8);
    }

    // Tapered forearm / vambrace / gilded bracer
    m.lathe(
      wr,
      elbow,
      [
        [0, 1.24],
        [0.42, 1.56],
        [0.82, 1.78],
        [1, 0],
      ],
      look.forearmInk,
      9
    );

    // Crisp brass/dark cuff rim near wrist on armored forearms
    if (look.heavyPlate) {
      m.rod(lerp(wr, elbow, 0.14), lerp(wr, elbow, 0.28), 1.48, look.civ === 'saracens' ? gold : darkSteel, 1.54, 8);
    }

    // Sculpted gauntlet or hand
    m.orb(wr, 1.45, 1.38, 1.52, look.handInk, 8);
  }
}

// ============================================================================
// Villager Cargo & Monk Relic Helpers
// ============================================================================

function drawCargoBundle(m: Model, q: V, cargo: ResourceType): void {
  if (cargo === 'wood') {
    for (let i = 0; i < 4; i++) {
      const a = plus(q, (i % 2) * 3.1 - 1.55, -9.8 + i * 0.65, (i >> 1) * 3.1 - 1.55);
      const b = plus(a, 0, 19.2 - i * 0.65, 0);
      m.rod(a, b, 1.62, walnut, 1.58, 8);
      m.rod(plus(a, 0, -0.1, 0), a, 1.48, flax, 1.48, 8);
      m.rod(b, plus(b, 0, 0.1, 0), 1.48, flax, 1.48, 8);
    }
    for (const d of [-3.2, 3.2]) {
      m.rod(plus(q, 0, d, 0), plus(q, 0, d + 0.85, 0), 3.85, darkLeather, 3.85, 10);
    }
    return;
  }
  // Woven wicker basket brimming with gold nuggets / stone chunks / food!
  m.lathe(
    plus(q, 0, 0, -3.4),
    plus(q, 0, 0, 2.2),
    [
      [0, 0],
      [0.04, 4.1],
      [0.5, 4.8],
      [0.95, 5.5],
      [1, 4.9],
    ],
    oak,
    12
  );
  for (let i = 0; i < 3; i++) {
    m.rod(plus(q, 0, 0, i * 1.9 - 2.2), plus(q, 0, 0, i * 1.9 - 1.7), 4.4 + i * 0.52, flax, 4.55 + i * 0.52, 12);
  }
  for (let i = 0; i < 10; i++) {
    const rad = i < 6 ? 3.25 : 1.35;
    const ang = i * 1.05;
    const col =
      cargo === 'gold'
        ? i % 2
          ? paleGold
          : gold
        : cargo === 'stone'
          ? i % 2
            ? mat(0xa6adb6, MAT_STEEL)
            : mat(0x7c828a, MAT_QUILTED)
          : i % 2
            ? cloth(0xe3a829)
            : cloth(0xbe341b);
    m.orb(
      plus(q, rad * Math.cos(ang), rad * Math.sin(ang), 2.3 + (i >= 6 ? 1.4 : (i % 2) * 0.65)),
      1.68,
      1.68,
      1.48,
      col,
      7
    );
  }
}

function drawRelicBox(m: Model, center: V, phase: number): void {
  const glow = 0.85 + 0.15 * Math.sin(phase * TAU * 2);
  // Ornate miniature gabled cathedral reliquary chest in burnished gold + glowing amber jewel!
  m.box(center, 3.6, 5.4, 3.1, gold);
  // Pitched gilded roof
  m.panel(
    [
      plus(center, -1.8, -2.75, 1.55),
      plus(center, -1.8, 2.75, 1.55),
      plus(center, 0, 2.75, 3.05),
      plus(center, 0, -2.75, 3.05),
    ],
    paleGold
  );
  m.panel(
    [
      plus(center, 1.8, -2.75, 1.55),
      plus(center, 1.8, 2.75, 1.55),
      plus(center, 0, 2.75, 3.05),
      plus(center, 0, -2.75, 3.05),
    ],
    gold
  );
  // Roof ridge crest & tiny cross finial
  m.rod(plus(center, 0, -2.8, 3.05), plus(center, 0, 2.8, 3.05), 0.25, paleGold, 0.25, 5);
  m.rod(plus(center, 0, 0, 3.05), plus(center, 0, 0, 5.15), 0.2, paleGold, 0.18, 5);
  m.rod(plus(center, 0, -0.95, 4.35), plus(center, 0, 0.95, 4.35), 0.18, paleGold, 0.18, 5);
  // Glowing golden-amber core jewel on front face
  m.orb(
    plus(center, 1.85, 0, 0.15),
    0.72 * glow,
    0.72 * glow,
    0.95 * glow,
    mat(0xffd84a, MAT_EMISSIVE),
    8
  );
  // 4 corner brass feet
  for (const sx of [-1.5, 1.5]) {
    for (const sy of [-2.4, 2.4]) {
      m.orb(plus(center, sx, sy, -1.65), 0.42, 0.42, 0.35, bronze, 5);
    }
  }
}
