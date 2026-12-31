// Close-up military clothing. Positions are metres in the same bind pose as scripts/inside/people/body.h.
// The man shader skins these surfaces with the body, including sleeves, helmets and split riding hems.
import { B, type Rest } from './Skeleton';
import type { Uniform } from './SoldierLook';
import { add, cross, lerp, mul, norm, smooth, sub, type V3 } from './math';

export const STRIDE = 24;
const TAU = 2 * Math.PI;
const SLEEVE = 5, COAT = 6, BOOT = 8, DARK = 9, CUFF = 10, HELM = 11, TEAM = 12, TRIM = 13, HIDE = 14;
type Ring = [z: number, depth: number, width: number, x?: number, y?: number];
type Skin = number | ((p: V3) => [bone: number, other: number, blend: number]);
type Warp = (p: V3, angle: number, row: number) => V3;

const torso: Skin = ([, , z]) => z < 1.12
  ? [B.HIPS, B.SPINE, smooth(0.98, 1.09, z)]
  : [B.SPINE, B.CHEST, smooth(1.15, 1.26, z)];

class Tailor {
  private data = new DataView(new ArrayBuffer(STRIDE * 4096));
  private count = 0;
  private indices: number[] = [];
  constructor(readonly distant: boolean) {}

  private vertex(p: V3, n: V3, mat: number, skin: Skin, u: number, v: number) {
    const off = this.count++ * STRIDE;
    if (off >= this.data.byteLength) {
      const next = new Uint8Array(off * 2);
      next.set(new Uint8Array(this.data.buffer));
      this.data = new DataView(next.buffer);
    }
    const d = this.data;
    for (let i = 0; i < 3; i++) {
      d.setInt16(off + i * 2, Math.round(p[i] * 10000), true);
      d.setInt8(off + 8 + i, Math.round(n[i] * 127));
    }
    d.setUint8(off + 6, mat);
    d.setUint8(off + 7, 240);
    d.setInt16(off + 12, Math.round(u * 10000), true);
    d.setInt16(off + 14, Math.round(v * 10000), true);
    const [a, b, t] = typeof skin === 'number' ? [skin, 0, 0] : skin(p);
    const w = Math.round(t * 255);
    d.setUint8(off + 16, a);
    d.setUint8(off + 17, b);
    d.setUint8(off + 20, 255 - w);
    d.setUint8(off + 21, w);
  }

  // Join successive elliptical sections. Partial arcs form open hoods, surcoats and cloaks.
  loft(mat: number, skin: Skin, rings: Ring[], warp?: Warp, start = -Math.PI, end = Math.PI, sides = 24) {
    const steps = this.distant ? Math.max(6, sides >> 1) : sides;
    const at = (i: number, a: number): V3 => {
      const [z, rx, ry, x = 0, y = 0] = rings[i];
      const p: V3 = [x + rx * Math.cos(a), y + ry * Math.sin(a), z];
      return warp ? warp(p, a, i) : p;
    };
    // Size the UVs from the widest section, including ovals whose first ring is a pole.
    const circ = Math.PI * Math.max(...rings.map(r => r[1] + r[2]));
    for (let j = 0; j < rings.length; j++) {
      for (let i = 0; i <= steps; i++) {
        const a = lerp(start, end, i / steps);
        const tangent = sub(at(j, a + 0.01), at(j, a - 0.01));
        const up = sub(at(Math.min(j + 1, rings.length - 1), a), at(Math.max(0, j - 1), a));
        const k = this.count;
        this.vertex(at(j, a), norm(cross(tangent, up)), mat, skin, a * circ / TAU, rings[j][0]);
        if (i && j) this.indices.push(k - steps - 2, k - steps - 1, k, k - steps - 2, k, k - 1);
      }
    }
  }

  oval(mat: number, skin: Skin, [x, y, z]: V3, rx: number, ry: number, rz: number, warp?: Warp) {
    const rows: Ring[] = [];
    const count = this.distant ? 4 : 8;
    for (let i = 0; i <= count; i++) {
      const a = (i / count - 0.5) * Math.PI, r = Math.max(0.015, Math.cos(a));
      rows.push([z + rz * Math.sin(a), rx * r, ry * r, x, y]);
    }
    this.loft(mat, skin, rows, warp, -Math.PI, Math.PI, 16);
  }

  finish() {
    return { vertices: new Uint8Array(this.data.buffer, 0, this.count * STRIDE), indices: new Uint16Array(this.indices) };
  }
}

function headgear(m: Tailor, helm: Uniform['helm']) {
  const H = B.HEAD;
  if (helm === 'bare_head' || helm === 'monk_tonsure') return;
  if (helm === 'hood_yeoman' || helm === 'desert_hood') {
    // Roll the fabric around the face, leaving a recess above the eyebrows.
    const fold: Warp = ([x, y, z], a) => [x - 0.012 * Math.cos(7 * a), y, z - 0.025 * Math.sin(a / 2)];
    m.loft(HELM, H, [[1.46, .14, .142, -.036], [1.55, .121, .113, -.025],
      [1.649, .127, .112, -.018], [1.716, .115, .109, -.025], [1.77, .065, .063, -.051]], fold, .72, TAU - .72);
    m.oval(HELM, H, [-.025, 0, 1.696], .133, .117, .079);
    m.loft(TEAM, H, [[1.478, .131, .14, -.026], [1.51, .125, .128, -.024]], fold, .72, TAU - .72);
    return;
  }
  if (['imam_turban', 'turban_aigrette', 'litham_turban', 'headwrap_villager'].includes(helm)) {
    m.oval(HELM, H, [-.016, 0, 1.713], .12, .111, .075);
    for (let i = 0; i < 3; i++) {
      const z = 1.659 + i * .028;
      m.loft(i === 1 && helm === 'imam_turban' ? TEAM : HELM, H,
        [[z, .124, .114, -.012], [z + .02, .14, .133, -.012], [z + .045, .126, .119, -.012]],
        ([x, y, h]) => [x, y, h + (i === 1 ? .22 : -.18) * y]);
    }
    if (helm === 'litham_turban') m.loft(HELM, H, [[1.48, .105, .112], [1.551, .123, .114], [1.603, .114, .104]]);
    if (helm === 'turban_aigrette') {
      m.oval(TRIM, H, [.123, 0, 1.711], .017, .028, .035);
      m.oval(TRIM, H, [.093, 0, 1.788], .015, .024, .083, ([x, y, z]) => [x - .4 * (z - 1.79), y, z]);
    }
    return;
  }

  const modern = helm === 'kevlar_helmet', pointed = helm === 'kulah_khud' || helm === 'palace_helm';
  const visor = helm === 'great_helm' || helm === 'armet_plumed';
  const brim = helm === 'kettle' || helm === 'morion';
  const crown = pointed ? 1.846 : helm === 'bascinet' || helm === 'morion' ? 1.807 : 1.775;
  m.loft(HELM, H, [[1.65, .118, .109, -.012], [1.697, .119, .11, -.012],
    [1.743, .096, .086, -.014], [crown - .012, pointed ? .023 : .055, pointed ? .022 : .049, -.018],
    [crown, .002, .002, -.018]]);
  m.loft(HELM, H, [[modern ? 1.592 : 1.54, .12, .105, -.015], [1.676, .12, .111, -.015]], undefined, .85, TAU - .85);
  m.loft(modern ? DARK : TRIM, H, [[1.65, .121, .112, -.01], [1.666, .123, .113, -.01]]);
  if (brim || modern) {
    const w = modern ? .128 : .17;
    m.loft(HELM, H, [[1.645, w, w * .94, -.006], [1.67, .115, .11, -.009]],
      helm === 'morion' ? ([x, y, z]) => [x, y, z + Math.abs(x) * .32] : undefined);
  }
  if (visor) {
    m.loft(DARK, H, [[1.586, .127, .11, -.01], [1.668, .129, .113, -.01]]);
    m.loft(HELM, H, [[1.508, .109, .098, -.019], [1.575, .137, .109], [1.623, .133, .112]]);
    if (!m.distant) for (const side of [-1, 1]) for (let i = 1; i <= 3; i++) {
      m.oval(DARK, H, [.136 - .0027 * i * i, side * .021 * i, 1.582], .004, .004, .016);
    }
  }
  if (pointed || visor || helm === 'bascinet') m.oval(TRIM, H, [.119, 0, 1.622], .013, .011, .06);
  if (helm === 'sallet_plumed' || helm === 'armet_plumed' || helm === 'palace_helm') {
    m.oval(TRIM, H, [-.023, 0, crown], .032, .032, .026);
    for (const side of [-1, 1]) m.oval(TEAM, H, [-.083, .012 * side, crown + .063], .128, .032, .048,
      ([x, y, z]) => [x, y, z - 5 * (x + .077) ** 2 + .011 * side]);
  }
}

function limbs(m: Tailor, kit: Uniform, rest: Rest) {
  const modern = kit.cut === 'fatigues';
  for (const side of [-1, 1]) {
    const left = side > 0, shin = left ? B.SHI_L : B.SHI_R, upper = left ? B.UAR_L : B.UAR_R;
    const fore = left ? B.FAR_L : B.FAR_R;
    const start = rest.joints[upper];
    // Rotate radial sleeves into the 40-degree arm spread used in the bind pose.
    const axis = norm(sub(start, rest.joints[fore]));
    const arm: Warp = ([x, y, z]) => add(start, add([x, axis[2] * y, -axis[1] * y], mul(axis, z)));
    m.loft(TEAM, upper, [[-.216, .064, .064], [-.211, .07, .07], [-.157, .073, .073], [-.152, .066, .066]], arm, -Math.PI, Math.PI, 14);
    if (kit.cut === 'tokatci' || kit.cut === 'robe') continue;
    if (kit.pauldrons) {
      m.loft(COAT, upper, [[-.151, .085, .083], [-.083, .095, .099], [-.006, .102, .105],
        [.045, .089, .092], [.078, .058, .064], [.094, .004, .006]], arm, -Math.PI, Math.PI, 16);
      for (const z of [-.147, -.094]) m.loft(TRIM, upper,
        [[z, .095, .096], [z + .013, .094, .096]], arm, -Math.PI, Math.PI, 16);
    }
    if (kit.cut !== 'alp' && !modern) {
      m.loft(CUFF, fore, [[-.538, .049, .049], [-.501, .055, .055], [-.382, .068, .068], [-.326, .069, .069]], arm, -Math.PI, Math.PI, 14);
      for (const z of [-.53, -.354]) {
        const r = z < -.4 ? .055 : .071;
        m.loft(TRIM, fore, [[z, r, r], [z + .012, r, r]], arm, -Math.PI, Math.PI, 14);
      }
    }

    const leg: Warp = ([x, y, z]) => [x - .017 + .04 * z, y + side * .097, z];
    const boot = kit.cut === 'alp' ? SLEEVE : kit.greaves ? CUFF : BOOT;
    m.loft(boot, shin, [[.088, .071, .07], [.155, .072, .072], [.308, .087, .083],
      [.412, .081, .083], [.448, .082, .084]], leg, -Math.PI, Math.PI, 16);
    m.loft(BOOT, shin, [[.059, .063, .067], [.085, .077, .074], [.138, .076, .074], [.151, .07, .066]], leg, -Math.PI, Math.PI, 16);
    m.loft(kit.greaves ? TRIM : HIDE, shin, [[.415, .086, .087], [.448, .087, .089], [.454, .064, .067]], leg, -Math.PI, Math.PI, 16);
    if (kit.greaves || modern) m.oval(modern ? CUFF : COAT, shin, [.06, side * .096, .485], .047, .074, .081);
  }
}

function skirt(m: Tailor, kit: Uniform) {
  const robe = kit.cut === 'robe', plate = kit.cut === 'plate';
  const long = kit.cut === 'kaftan' || kit.cut === 'lamellar';
  const hem = kit.mounted ? .845 : robe ? .14 : long ? .565 : plate ? .744 : .675;
  const depth = robe ? .235 : .163, width = robe ? .269 : .223;
  const drape: Skin = ([, y, z]) => {
    const thigh = y > 0 ? B.THI_L : B.THI_R, shin = y > 0 ? B.SHI_L : B.SHI_R;
    return z < .52 ? [thigh, shin, smooth(.52, .19, z) * .82] : [B.HIPS, thigh, smooth(1, .73, z)];
  };
  const pleat: Warp = ([x, y, z], a) => {
    const f = (plate ? .015 : .05) * Math.cos(10 * a) * smooth(1.01, hem, z);
    return [x * (1 + f), y * (1 + f), z + .004 * f];
  };
  const cloth: Ring[] = [[hem, depth, width], [hem + .026, depth, width],
    ...(robe ? [[.5, .193, .235] as Ring] : []), [.885, .164, .216], [.969, .151, .204], [1.05, .135, .18]];
  // Split the hem between the legs. Each half can follow its own thigh without stretching across a stride.
  for (const side of [-1, 1]) {
    const from = side < 0 ? -Math.PI : 0, to = from + Math.PI;
    const panel: Warp = ([x, y, z], a, j) => pleat([x, y + side * .0001, z], a, j);
    m.loft(kit.cut === 'lamellar' ? TEAM : COAT, drape, cloth, panel, from, to, 20);
    m.loft(TRIM, drape, [[hem, depth + .002, width + .002], [hem + .016, depth + .002, width + .002]], panel, from, to, 20);
    if (kit.tabard || plate) {
      m.loft(TEAM, drape, cloth.map(([z, d, w]) => [z, d + .006, w + .006]), panel, side < 0 ? -.46 : 0, side < 0 ? 0 : .46, 6);
    }
  }
}

function torsoGear(m: Tailor, kit: Uniform) {
  const alp = kit.cut === 'alp', modern = kit.cut === 'fatigues', robe = kit.cut === 'robe';
  const plate = kit.cut === 'plate', brawler = kit.cut === 'tokatci';
  const shell: Ring[] = [[.986, .145, .193, -.005], [1.061, .133, .176], [1.117, .134, .179],
    [1.211, .146, .191], [1.31, plate ? .169 : .155, .197, -.009],
    [1.38, .148, .202, -.016], [1.426, .123, .185, -.018], [1.467, .092, .115, -.023]];
  const fluting: Warp = ([x, y, z], a) => [x + (plate ? .005 * Math.cos(14 * a) : 0), y, z];
  m.loft(COAT, torso, shell, fluting, -Math.PI, Math.PI, 40);
  if (kit.tabard || alp) {
    const outer = shell.map(([z, d, w, x]): Ring => [z, d + .009, w + .009, x]);
    if (kit.tabard) {
      for (const a of [0, Math.PI]) {
        const depth = (z: number) => plate && z < 1.21 ? .026 : 0;
        m.loft(TEAM, torso, outer.map(([z, d, w, x]) => [z, d + depth(z), w, x]), undefined, a - .55, a + .55, 14);
        m.loft(TRIM, torso, outer.map(([z, d, w, x]) => [z, d + depth(z) + .003, w + .003, x]), undefined, a - .049, a + .049, 4);
      }
    } else {
      for (const s of [-1, 1]) m.loft(TRIM, torso, outer,
        (p, a, j) => [p[0], p[1] + s * .066 * j / 7, p[2]], -.063 + s * .12, .063 + s * .12, 4);
    }
  }
  if (kit.disc) {
    m.oval(TRIM, B.CHEST, [.144, 0, 1.285], .03, .103, .104);
    m.oval(CUFF, B.CHEST, [.163, 0, 1.285], .018, .085, .085);
    m.oval(TRIM, B.CHEST, [.178, 0, 1.285], .014, .034, .034);
  }
  if (plate) {
    for (let i = 0; i < 3; i++) {
      const z = 1.067 + i * .041;
      m.loft(COAT, torso, [[z, .157, .196], [z + .044, .151, .192]]);
      m.loft(TRIM, torso, [[z, .159, .198], [z + .008, .158, .198]]);
    }
  }
  if (modern) {
    // Webbing, chest patch and ammunition pouches.
    for (const z of [1.178, 1.223, 1.268, 1.313, 1.358]) {
      m.loft(CUFF, torso, [[z, .162, .203, -.008], [z + .022, .162, .203, -.008]], undefined, -1.23, 1.23);
    }
    m.loft(TEAM, torso, [[1.297, .168, .21, -.008], [1.366, .168, .21, -.008]], undefined, -.37, .37);
    for (const y of [-.106, -.035, .035, .106]) {
      const x = .156 - 2 * y * y;
      m.loft(CUFF, torso, [[1.087, .025, .032, x, y], [1.097, .045, .041, x, y],
        [1.207, .045, .041, x, y], [1.227, .012, .012, x, y]], undefined, -Math.PI, Math.PI, 10);
      m.oval(COAT, torso, [x + .026, y, 1.2], .026, .041, .035);
    }
  }
  if (kit.bandolier) {
    const across: Warp = ([x, y, z]) => [x, y, z + y * 1.02];
    m.loft(HIDE, torso, [[1.195, .193, .205], [1.267, .193, .205]], across, -1.05, 1.05);
    for (let i = -5; i <= 5; i++) {
      const y = .026 * i;
      m.oval(TRIM, torso, [.198 * Math.sqrt(1 - (y / .205) ** 2), y, 1.23 + y], .013, .012, .046);
    }
  }
  // A standing collar, the roll of a hood or a draped mantle covers the base shirt's neckline.
  const hood = kit.helm === 'hood_yeoman' || kit.helm === 'desert_hood';
  const wide = kit.mantle || hood || robe;
  if (!brawler) {
    m.loft(wide ? TEAM : COAT, B.CHEST, [[1.387, .141, .177, -.018],
      [1.41, wide ? .162 : .145, wide ? .254 : .19, -.021],
      [1.463, .133, .167, -.025], [1.507, .094, .098, -.024], [1.512, .059, .063, -.024]]);
    m.loft(alp || modern ? TRIM : TEAM, B.CHEST, [[1.479, .123, .15, -.025], [1.5, .105, .119, -.025]]);
  }
  if (kit.cape) {
    const hem = kit.mounted ? .896 : .607;
    m.loft(TEAM, torso, [[hem, .155, .27, -.173], [hem + .08, .155, .26, -.162], [1.01, .136, .227, -.108],
      [1.26, .132, .214, -.069], [1.409, .124, .193, -.048], [1.468, .099, .125, -.03]],
      ([x, y, z], a) => [x + .018 * Math.cos(10 * a), y, z], 1.54, TAU - 1.54, 32);
  }
  if (!modern && !brawler) skirt(m, kit);
  const sash = kit.cut === 'kaftan' || kit.cut === 'lamellar' || alp;
  m.loft(alp ? CUFF : sash ? TEAM : robe ? TRIM : HIDE, torso,
    [[.973, .164, .209, -.005], [1, .166, .205], [sash ? 1.078 : 1.043, .163, .195]]);
  m.oval(brawler ? TEAM : TRIM, torso, [.167, 0, 1.015], .013, .049, .032);
}

export function makeUniform(kit: Uniform, rest: Rest, distant: boolean) {
  const m = new Tailor(distant);
  torsoGear(m, kit);
  limbs(m, kit, rest);
  headgear(m, kit.helm);
  return m.finish();
}
