// Poyraz Alp. One articulated figure serves him on foot, in the air and in the saddle.
// Coordinates: +x forward, +y right, +z up, about 49 units tall.
import type { ActorPose } from './ActorPose';
import { drawWeapon } from './ArmorParts';
import { KICK, LEAP_LAND, LEAP_SPRING } from '../sim/LeapBeats';
import {
  MAT_CLOTH, MAT_FEATHER, MAT_FUR, MAT_LEATHER, MAT_LINEN, MAT_SKIN,
  type Model, type SurfaceSampler, type V,
  addV, ashWood, cross, darkLeather, gold, lerp, mat, mixColor, paleGold, polishedSteel, scaleV, steel, sub, unit,
} from './Model';

const TAU = Math.PI * 2;
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (t: number) => { const c = clamp01(t); return c * c * (3 - 2 * c); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);

const linen = mat(0xfff8ee, MAT_LINEN), lining = mat(0xc3b9ae, MAT_CLOTH);
const braid = mat(0x282338, MAT_CLOTH), silk = mat(0x766884, MAT_CLOTH), thread = mat(0xf9ebd8, MAT_CLOTH);
const sash = mat(0xf2072c, MAT_CLOTH), sashFold = mat(0xaf0423, MAT_CLOTH);
const trousers = mat(0x181b24, MAT_CLOTH), boot = mat(0x2c2120, MAT_LEATHER), sole = mat(0x140f11, MAT_LEATHER);
const skin = mat(0xdfa082, MAT_SKIN), skinShade = mat(0xce896d, MAT_SKIN);
const hair = mat(0x271a17, MAT_FUR), chestnut = mat(0x412a21, MAT_FUR);
const lip = mat(0xc46861, MAT_SKIN);
const eyeWhite = mat(0xfff5e8, MAT_CLOTH), iris = mat(0x7595a6, MAT_CLOTH), pupil = mat(0x181420, MAT_CLOTH);
const fletching = mat(0xe2a336, MAT_FEATHER);

// ---------------------------------------------------------------------------
// Frames, limbs and hulls
// ---------------------------------------------------------------------------

export interface Frame { o: V; f: V; r: V; u: V }
export const at = (b: Frame, x: number, y: number, z: number): V => [
  b.o[0] + b.f[0] * x + b.r[0] * y + b.u[0] * z,
  b.o[1] + b.f[1] * x + b.r[1] * y + b.u[1] * z,
  b.o[2] + b.f[2] * x + b.r[2] * y + b.u[2] * z,
];
export const square = (o: V, u0: V, f0: V): Frame => {
  const u = unit(u0);
  let f = sub(f0, scaleV(u, dot(f0, u)));
  if (len(f) < 0.05) f = sub([0, 0, 1], scaleV(u, u[2]));
  f = unit(f);
  return { o, f, u, r: cross(u, f) };
};

/** Two-bone reach. The joint bends toward `pole`. */
export function bend(root: V, tip: V, a: number, b: number, pole: V): { mid: V; end: V } {
  const span = sub(tip, root), raw = len(span) || 0.001;
  const d = Math.max(Math.abs(a - b) + 0.1, Math.min(a + b - 0.06, raw));
  const dir = scaleV(span, 1 / raw);
  const c = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)));
  let side = sub(pole, scaleV(dir, dot(pole, dir)));
  side = len(side) > 0.01 ? unit(side) : unit(cross(Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1], dir));
  return { mid: addV(addV(root, scaleV(dir, c * a)), scaleV(side, Math.sqrt(1 - c * c) * a)), end: addV(root, scaleV(dir, d)) };
}

/** Rings of [height, front-back, sideways, forward shift] in a frame. u runs 0 behind, .5 in front. */
export function hull(m: Model, b: Frame, rings: readonly (readonly number[])[], ink: number, segs = 16, sampler?: SurfaceSampler, warp?: (p: V) => V): void {
  m.drape(rings.map(([z, rx, ry, cx = 0]) => Array.from({ length: segs + 1 }, (_, i): V => {
    const a = Math.PI + (i / segs) * TAU, p: V = [cx + Math.cos(a) * Math.max(0.03, rx), Math.sin(a) * Math.max(0.03, ry), z];
    const q = warp ? warp(p) : p;
    return at(b, q[0], q[1], q[2]);
  })), ink, sampler);
}
/** Angle round from the front, positive to his right. */
const round = (u: number) => (u - 0.5) * TAU;

export const ball = (m: Model, b: Frame, x: number, y: number, z: number, rx: number, ry: number, rz: number, ink: number, segs = 9) =>
  hull(m, { ...b, o: at(b, x, y, z) }, [[-rz, 0.03, 0.03], [-rz * 0.75, rx * 0.66, ry * 0.66], [-rz * 0.3, rx * 0.95, ry * 0.95], [rz * 0.3, rx * 0.95, ry * 0.95], [rz * 0.75, rx * 0.66, ry * 0.66], [rz, 0.03, 0.03]], ink, segs);

// ---------------------------------------------------------------------------
// The rig
// ---------------------------------------------------------------------------

/** Everything a pose has to say. Hands are measured from the chest and feet from the ground, both along the body's own axes. */
export interface Rig {
  hip: V;
  /** Lean: + forward, - back. Tilt: + to his right. Twist: shoulders against hips. */
  lean: number;
  tilt: number;
  twist: number;
  foot: [V, V];
  toe: [V, V];
  hand: [V, V];
  look: [number, number];
  /** Cloth: 0 hangs, 1 streams out behind. */
  stream: number;
  /** Turning of the whole man: about the vertical, and head over heels. */
  turn: number;
  roll: number;
  blade: V;
  edge: V;
}

const stand: Rig = {
  hip: [0, 0, 24.6], lean: 0.04, tilt: 0, twist: 0,
  foot: [[-1.4, -4, 2.25], [2.6, 4.3, 2.25]], toe: [[1, -0.32, 0], [1, 0.36, 0]],
  hand: [[1.55, -9.11, -16.12], [1.17, 9.46, -16.23]], look: [0, 0], stream: 0, turn: 0, roll: 0, blade: [0.6, 0.2, -0.75], edge: [0.5, 0, 0.86],
};
export const pose = (over: Partial<Rig>): Rig => ({ ...stand, ...over });
const mixV = (a: V, b: V, k: number): V => lerp(a, b, k);
function blend(a: Rig, b: Rig, k: number): Rig {
  return {
    hip: mixV(a.hip, b.hip, k), lean: mix(a.lean, b.lean, k), tilt: mix(a.tilt, b.tilt, k), twist: mix(a.twist, b.twist, k),
    foot: [mixV(a.foot[0], b.foot[0], k), mixV(a.foot[1], b.foot[1], k)], toe: [mixV(a.toe[0], b.toe[0], k), mixV(a.toe[1], b.toe[1], k)],
    hand: [mixV(a.hand[0], b.hand[0], k), mixV(a.hand[1], b.hand[1], k)], look: [mix(a.look[0], b.look[0], k), mix(a.look[1], b.look[1], k)],
    stream: mix(a.stream, b.stream, k), turn: mix(a.turn, b.turn, k), roll: mix(a.roll, b.roll, k), blade: mixV(a.blade, b.blade, k), edge: mixV(a.edge, b.edge, k),
  };
}
type Key = readonly [number, Rig];
export function play(keys: readonly Key[], t: number): Rig {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) return blend(keys[i - 1][1], keys[i][1], smooth((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])));
  return keys[keys.length - 1][1];
}

// ---- Sword and boot ----

const guard = pose({
  hip: [0.4, 0, 21.8], lean: 0.2, twist: -0.18, foot: [[5.2, -4.4, 2.25], [-5.4, 5, 2.25]], toe: [[1, -0.1, 0], [0.8, 0.6, 0]],
  hand: [[10.1, -8.7, -5.6], [9.7, 4.6, -7.8]], blade: [0.86, 0.22, 0.42], edge: [-0.6, 0, 0.75], stream: 0.12,
});
/** For each blow: drawn back, landing, and carried through. */
const blows: readonly (readonly [Rig, Rig, Rig])[] = [
  [ // A cut from the right shoulder down across the body.
    { ...guard, hip: [-2, 0, 22.8], lean: -0.02, twist: -0.62, hand: [[8.6, -3.2, -1.5], [-2.6, 7.4, 8.4]], blade: [-0.62, 0.3, 0.74], edge: [0.76, 0, 0.6], stream: 0.2 },
    { ...guard, hip: [4.4, 0, 19.8], lean: 0.42, twist: 0.36, foot: [[8.6, -4.4, 2.25], [-7.4, 5, 2.25]], hand: [[2, -7.6, -7], [11.4, 0.6, -1.6]], blade: [0.86, -0.3, -0.28], edge: [0.3, 0, 0.95], stream: 0.5 },
    { ...guard, hip: [4.6, 0, 19.2], lean: 0.5, twist: 0.74, foot: [[8.6, -4.4, 2.25], [-7.4, 5, 2.25]], hand: [[-1.4, -8.6, -7.6], [6.4, -5.6, -8.4]], blade: [0.16, -0.8, -0.58], edge: [0.8, 0, 0.5], stream: 0.55 },
  ],
  [ // Back again, flat and wide.
    { ...guard, hip: [2, 0, 20.6], lean: 0.26, twist: 0.78, hand: [[0.6, -8.8, -4.6], [3.8, -7.4, -1.4]], blade: [-0.36, -0.88, 0.3], edge: [0.2, 0.2, 0.95], stream: 0.25 },
    { ...guard, hip: [3.4, 0, 20.4], lean: 0.24, twist: -0.1, foot: [[7.4, -4.6, 2.25], [-6.6, 5.2, 2.25]], hand: [[-1.6, -9, -5], [11.6, 3.4, 0.6]], blade: [0.92, 0.34, 0.12], edge: [0, 0.2, 0.97], stream: 0.5 },
    { ...guard, hip: [2.6, 0.6, 20.8], lean: 0.12, twist: -0.66, hand: [[2.6, -8.4, -4], [3.6, 10.6, 2]], blade: [-0.2, 0.95, 0.26], edge: [0, 0.2, 0.97], stream: 0.5 },
  ],
  [ // A full turn on the left foot and the right boot comes round head high.
    { ...guard, hip: [0.6, -1.4, 23], lean: 0.1, turn: 3.7, foot: [[0.6, -1.8, 2.25], [2.4, 6.4, 13]], toe: [[1, 0, 0], [0.8, 0.2, -0.4]], hand: [[5.6, -4.6, -4], [4.4, 5.6, -5.4]], blade: [-0.3, 0.5, 0.8], stream: 0.7 },
    { ...guard, hip: [0.4, -2, 24.2], lean: -0.5, tilt: -0.34, turn: TAU, foot: [[-1, -2.4, 2.25], [19.6, 3.4, 36]], toe: [[0.7, -0.7, 0], [0.35, -0.5, 0.8]], hand: [[3.4, -8.6, -3], [-4.6, 9.4, -3.4]], blade: [-0.75, 0.55, 0.1], stream: 0.95 },
    { ...guard, hip: [0.6, -1.6, 23.6], lean: -0.2, tilt: -0.24, turn: TAU + 0.7, foot: [[-0.6, -2.2, 2.25], [13.6, -1, 25]], toe: [[0.7, -0.7, 0], [0.7, -0.5, 0.5]], hand: [[3, -8.4, -4], [-3.4, 9, -4]], blade: [-0.7, 0.6, 0.2], stream: 0.85 },
  ],
];

/** The blow lands at .36 of the cycle, where the count moves on, so the wind-up already belongs to the next one. */
function fighting(phase: number, combo: number): Rig {
  const settle = (r: Rig): Rig => ({ ...r, turn: r.turn > 6 ? r.turn - TAU : r.turn });
  if (phase >= 0.36) {
    const [, hit, through] = blows[combo % 3];
    return play([[0.36, settle(hit)], [0.5, settle(through)], [0.8, guard], [1, blend(guard, blows[(combo + 1) % 3][0], 0.42)]], phase);
  }
  const [back, hit] = blows[(combo + 1) % 3];
  return play([[0, blend(guard, back, 0.42)], [0.22, back], [0.36, hit]], phase);
}

// ---- In the air ----

const crouch = pose({
  hip: [-1.6, 0, 16.2], lean: 0.74, foot: [[1.6, -3.4, 2.25], [-1.4, 3.4, 2.25]], hand: [[-7, -8.4, -6], [-7, 8.4, -6]], look: [0, -0.4], stream: 0.05,
});
const landed = pose({
  hip: [-0.6, 0, 14.6], lean: 0.86, twist: 0.3, foot: [[6.6, -5.4, 2.25], [-7.6, 5.4, 2.25]], toe: [[1, -0.2, 0], [0.75, 0.6, 0]],
  hand: [[6.4, -5.4, -17.4], [-7.6, 9.4, 3]], look: [0, -0.62], stream: 0.42,
});
const ball_up = pose({
  hip: [0, 0, 24], lean: 0.98, foot: [[6.4, -3, 15.4], [6.4, 3, 15.4]], toe: [[0.6, 0, -0.8], [0.6, 0, -0.8]], hand: [[6.6, -5, -11.4], [6.6, 5, -11.4]], look: [0, 0.5], stream: 0.6,
});
/** Seconds into the kick, as a phase. */
const beat = (sec: number) => sec / KICK.end;
// Hops: both feet, a little one ahead. Knees give, arms swing back and then forward.
const dip = pose({
  hip: [-0.6, 0, 20.4], lean: 0.36, foot: [[1.2, -3, 2.25], [-1.6, 3.2, 2.25]], hand: [[-4.6, -8.4, -8.6], [-4.6, 8.4, -8.6]], look: [0, -0.1], stream: 0.1,
});
const push = pose({
  hip: [1.4, 0, 25], lean: 0.24, foot: [[-1.6, -2.8, 3.6], [-4.2, 3, 4]], toe: [[0.62, 0, -0.78], [0.58, 0, -0.81]], hand: [[5.2, -7, -6], [5.2, 7, -6]], look: [0, 0], stream: 0.2,
});
const hopping = pose({
  hip: [0.6, 0, 24.4], lean: 0.2, foot: [[2.8, -2.8, 5], [-0.6, 3, 5.8]], toe: [[0.92, 0, -0.38], [0.86, 0, -0.5]], hand: [[6.4, -7.4, -4], [6.4, 7.4, -4]], look: [0, 0], stream: 0.32,
});
const reaching = pose({
  hip: [-0.2, 0, 23.4], lean: 0.24, foot: [[3.4, -3, 2.5], [0.6, 3.2, 2.9]], toe: [[0.98, 0, -0.18], [0.94, 0, -0.32]], hand: [[2, -8.2, -6.4], [2, 8.2, -6.4]], look: [0, -0.04], stream: 0.26,
});
const gather = pose({
  hip: [-1.4, 0, 17], lean: 0.6, foot: [[1.8, -3.2, 2.25], [-0.8, 3.2, 2.25]], hand: [[-7, -8.6, -5.4], [-7, 8.6, -5.4]], look: [0, -0.3], stream: 0.1,
});
const flight: readonly Key[] = [
  [0, dip],
  [beat(KICK.off[0]), push],
  [beat(0.25), hopping],
  [beat(KICK.on[0]), reaching],
  [beat(0.45), dip],
  [beat(KICK.off[1]), push],
  [beat(0.65), hopping],
  [beat(KICK.on[1]), reaching],
  [beat(0.87), gather],
  // Up off both feet, knees to the chest, and out. The boots arrive at the height of a man's ribs.
  [beat(KICK.off[2]), pose({ hip: [1.2, 0, 25.2], lean: 0.12, foot: [[-1.8, -2.6, 3.8], [-3.8, 2.8, 4.2]], toe: [[0.55, 0, -0.84], [0.5, 0, -0.87]], hand: [[6.8, -7, 1.4], [6.8, 7, 1.4]], look: [0, 0], stream: 0.32 })],
  [beat(1.1), pose({ hip: [0, 0, 25.4], lean: -0.4, foot: [[9, -2.5, 19], [8.2, 2.5, 18.2]], toe: [[0.56, 0, 0.8], [0.56, 0, 0.8]], hand: [[3.4, -10, -2.6], [3.4, 10, -2.6]], look: [0, 0.3], stream: 0.6 })],
  [beat(1.22), pose({ hip: [0, 0, 25.2], lean: -0.84, foot: [[20.6, -2.1, 28.4], [20, 2.1, 27.8]], toe: [[0.2, -0.06, 0.98], [0.2, 0.06, 0.98]], hand: [[-0.4, -12.8, -3.4], [-0.4, 12.8, -3]], look: [0, 0.64], stream: 0.8 })],
  [beat(KICK.on[2]), pose({ hip: [0.6, 0, 25], lean: -0.92, foot: [[22.8, -2, 28.4], [22.8, 2, 28.6]], toe: [[0.14, -0.06, 0.98], [0.14, 0.06, 0.98]], hand: [[-1, -13.4, -3.4], [-1, 13.4, -2.8]], look: [0, 0.7], stream: 0.8 })],
  [beat(1.37), pose({ hip: [-0.8, 0, 24], lean: -0.36, foot: [[12.4, -3.4, 13.4], [8.4, 3.8, 11]], toe: [[0.8, 0, 0.55], [0.85, 0.1, 0.4]], hand: [[2.4, -11.4, -1.4], [0.4, 11.4, -0.6]], look: [0, 0.2], stream: 0.62 })],
  [beat(KICK.land), landed],
  [1, { ...guard, blade: stand.blade, hand: [[5.4, -6.4, -6.6], [-1.4, 6.8, -9.6]] }],
];
const saddle = pose({ hip: [0, 0, 24.6], lean: 0.1, foot: [[1, -7.2, 12.8], [1, 7.2, 12.8]], toe: [[1, -0.15, 0], [1, 0.15, 0]], hand: [[6, -4, -7], [6, 4, -7]], stream: 0.2 });
const tumble = (last: Key[]): readonly Key[] => [
  [0, crouch],
  [0.12, pose({ hip: [0.6, 0, 25], lean: 0.4, foot: [[-3.6, -3, 4], [-6, 3, 5]], toe: [[0.5, 0, -0.85], [0.5, 0, -0.85]], hand: [[6, -6.4, 7.6], [6, 6.4, 7.6]], stream: 0.4 })],
  [0.3, { ...ball_up, roll: 1.7 }],
  [0.62, { ...ball_up, roll: 5 }],
  ...last,
];
// Getting down: up on the hands, legs swung clear, a drop, and the knees take it.
const hop: readonly Key[] = [
  [0, saddle],
  [LEAP_SPRING, pose({ hip: [0, 0, 25.4], lean: 0.42, foot: [[-2.4, -5.4, 13], [-3.4, 6, 14.4]], toe: [[0.7, 0, -0.7], [0.6, 0, -0.8]], hand: [[6.6, -4.4, -9], [6.6, 4.4, -9]], look: [0, -0.24], stream: 0.2 })],
  [0.42, pose({ hip: [0, 0, 25], lean: 0.24, foot: [[1.4, -3.4, 7.4], [-1.6, 3.8, 8.6]], toe: [[0.8, 0, -0.6], [0.7, 0, -0.7]], hand: [[3.4, -10, -3.4], [3.4, 10, -3.4]], look: [0, -0.3], stream: 0.42 })],
  [0.74, pose({ hip: [0, 0, 24.4], lean: 0.2, foot: [[2.2, -3.2, 2.6], [-0.6, 3.4, 3]], toe: [[0.94, 0, -0.34], [0.9, 0, -0.42]], hand: [[2.6, -10, -4.6], [2.6, 10, -4.6]], look: [0, -0.2], stream: 0.4 })],
  [LEAP_LAND, dip],
  [1, stand],
];
const vault = tumble([[LEAP_LAND, { ...saddle, hip: [0, 0, 25.4], roll: TAU, hand: [[5, -9, 0], [5, 9, 0]], stream: 0.6 }], [1, { ...saddle, roll: TAU }]]);

export function resolveRig(p: ActorPose): Rig {
  const t = p.phase * TAU, breath = Math.sin(t);
  switch (p.state) {
    case 'leap':
      return play(p.leap === 'hop' ? hop : p.leap === 'vault' ? vault : flight, p.phase);
    case 'attack':
      return fighting(p.phase, p.combo ?? 0);
    case 'walk': {
      // A long, low run. Planted feet move back at the speed the ground does.
      const foot = [-1, 1].map((side): V => {
        const u = (p.phase + (side === 1 ? 0 : 0.5)) % 1, on = 0.42;
        if (u < on) return [10.4 - (20.8 * u) / on, side * 2.5, 2.25];
        const k = (u - on) / (1 - on);
        return [mix(-10.4, 10.4, smooth(k)) + 2.4 * Math.sin(k * Math.PI), side * 2.5, 2.25 + 11.4 * Math.sin(k * Math.PI) * (1 - 0.42 * k)];
      }) as [V, V];
      const toe = foot.map((f): V => (f[2] > 3 ? [0.62, 0, f[0] < 0 ? -0.78 : 0.12] : [1, 0, 0])) as [V, V];
      const swing = Math.cos(t);
      return pose({
        hip: [1.4, -0.6 * breath, 22.6 + 1.3 * Math.cos(2 * t - 0.5)], lean: 0.32, twist: -0.3 * swing, foot, toe,
        hand: [[2 + 8.6 * swing, -6 + Math.max(0, swing) * 2.4, -8.6 + Math.abs(swing) * 4], [2 - 8.6 * swing, 6 - Math.max(0, -swing) * 2.4, -8.6 + Math.abs(swing) * 4]],
        look: [0, -0.18], stream: 0.62,
      });
    }
    case 'die': {
      const k = smooth(p.phase / 0.45), flat = smooth((p.phase - 0.5) / 0.5);
      return { ...blend(blend(guard, crouch, k), { ...stand, foot: [[-0.6, -4.6, 2.25], [3.4, 5.2, 3.6]] }, flat * 0.92), lean: mix(0.2, -0.12, k), hand: [[mix(4, -3, k), -9.6, -3], [mix(4, -2, k), 10.2, -2]], look: [0.3 * k, 0.2], stream: 0.4 * (1 - k) };
    }
    default:
      return pose({
        hip: [0, 0.5 * Math.sin(t - 0.4), 24.6 + 0.34 * breath], lean: 0.02 + 0.012 * breath, twist: 0.1 * Math.sin(t * 0.5),
        look: [0.5 * Math.sin(t) * smooth(Math.sin(t * 0.5)), 0.03 * breath], stream: 0.05 + 0.05 * breath,
      });
  }
}

// ---------------------------------------------------------------------------
// The man
// ---------------------------------------------------------------------------

interface Dress { phase: number; sword: boolean; seated?: boolean; relaxed?: boolean }
interface Body { chest: Frame; hands: [V, V] }

/** Two dark cords enclosing a fine, pale diamond stitch. Distance across the band is 0..1. */
function embroidery(across: number, length: number): number {
  if (across < 0.21 || across > 0.79) return braid;
  return Math.abs(Math.abs((length % 1) - 0.5) + Math.abs(across - 0.5) * 1.55 - 0.45) < 0.12 ? thread : silk;
}

function drawLeg(m: Model, hip: V, knee: V, ankle: V, toe: V): void {
  m.lathe(knee, hip, [[-0.1, 1.46], [0, 1.83], [0.17, 1.99], [0.48, 2.33], [0.82, 2.62], [1, 2.32]], trousers, 14, 0.94, 0.045, 4);
  m.lathe(ankle, knee, [[0.27, 1.31], [0.35, 1.46], [0.43, 1.54], [0.66, 1.8], [0.83, 1.72], [0.92, 1.87], [1, 1.84], [1.1, 1.56]], trousers, 14, 0.94);
  ball(m, square(knee, unit(sub(hip, ankle)), toe), 0, 0, 0, 1.85, 1.77, 1.82, trousers);
  // White puttees above the low, fitted riding boots.
  m.lathe(ankle, knee, [[-0.05, 1.26], [0.12, 1.36], [0.18, 1.28], [0.23, 1.43], [0.28, 1.39]], boot, 12);
  m.lathe(ankle, knee, [[0.235, 1.35], [0.25, 1.56], [0.31, 1.54], [0.36, 1.58], [0.425, 1.67], [0.44, 1.4]], linen, 12);
  const foot = square(ankle, unit(sub(knee, ankle)), toe);
  // Keep the planted sole level even as the shin leans into the stride.
  foot.f = toe;
  foot.u = unit(cross(toe, foot.r));
  hull(m, foot, [[-2.25, 0.03, 0.03, 1.45], [-2.25, 2.79, 1.15, 1.45], [-2.2, 2.98, 1.32, 1.51], [-1.85, 3.07, 1.39, 1.54],
    [-1.69, 3.03, 1.33, 1.54]], sole, 18, undefined, ([x, y, z]) => [x, y, z + 0.19 * Math.max(0, x - 3.05)]);
  hull(m, foot, [[-1.91, 2.99, 1.21, 1.53], [-1.48, 3.06, 1.39, 1.55],
    [-1.09, 2.92, 1.4, 1.49], [-0.82, 2.37, 1.37, 1.03], [-0.48, 1.82, 1.34, 0.48], [0.4, 1.34, 1.29]], boot, 18, undefined, ([x, y, z]) => [x, y, z + 0.19 * Math.max(0, x - 3.05)]);
}

// The jacket is a continuous open shell. The two front edges come together underneath
// the sash and part again at the thigh. The hem follows each leg independently.
function drawJacket(m: Model, torso: Frame, hips: Frame, thighs: V[], rig: Rig, d: Dress): void {
  const t = (x: number, y: number, z: number) => at(torso, x, y, z);
  // A separate chest sits just behind the edges. Continue up into the neck so
  // the skin remains continuous as he turns his head to aim.
  hull(m, torso, [[1.9, 3.12, 3.95], [5, 3.2, 4.12], [7.7, 3.49, 4.65], [9.5, 3.79, 5.4],
    [11.4, 3.88, 5.5], [12.6, 3.69, 5.28], [13.2, 3.64, 5.15], [13.74, 3.49, 4.81], [14.4, 3.12, 4.28], [15.5, 2.36, 2.52],
    [16.4, 1.92, 1.76, 0.15], [19.8, 1.67, 1.55, 0.35]], skin, 24, undefined,
    ([x, y, z]) => {
      const sternum = 0.18 * gauss(y * 1.95) * gauss((z - 11.9) / 2.36);
      const clavicle = 0.19 * gauss((z - 13.43 - Math.abs(y) * 0.21) * 2.28);
      return [x + (x > 2 ? clavicle - sternum : 0), y, z];
    });
  hull(m, torso, [[-2.6, 0.03, 0.03], [-2.5, 2.8, 3.95], [-1.7, 3.38, 4.52], [0.6, 3.45, 4.35], [2.7, 3.37, 4.1]], trousers);

  // z, depth, half-width, half-opening. One column always follows the trim,
  // keeping the woven border a constant physical width all along the lapel.
  const cut = [
    [-4.6, 4.17, 6.1, 1.82], [-4.31, 4.18, 6.06, 1.74], [-2.4, 3.99, 5.62, 1.32],
    [-0.3, 3.83, 5.23, 0.72], [1.9, 3.6, 4.73, 0.22], [3.04, 3.51, 4.67, 0.22],
    [4.35, 3.8, 4.99, 0.71], [6.3, 3.96, 5.24, 1.39], [8.6, 4.16, 5.6, 1.77],
    [10.9, 4.36, 6.03, 1.86], [13, 4.04, 6.34, 1.95], [14.2, 3.62, 6.69, 2.04],
    [15.25, 2.97, 6.15, 2.13], [16.12, 2.26, 3.13, 1.77], [16.44, 1.84, 1.89, 1.28],
  ];
  for (const i of [0, 1]) {
    const s = i * 2 - 1;
    const rows = cut.map(([z, depth, width, opening]) => {
      const skirt = clamp01((1.9 - z) / 6.5);
      const start = Math.asin(opening / width), trimEnd = start + 0.69 / width;
      const point = (a: number) => {
        const front = Math.cos(a), outer = Math.sin(a);
        const fold = (0.08 * Math.sin(a * 11 + z * 0.25) + 0.085 * Math.cos(a * 6 - z * 0.34))
          * Math.min(1, (a - start) * 3) * Math.min(1, (Math.PI - a) * 4);
        const drift = skirt * rig.stream * (1 - front);
        const hem = skirt * skirt * (0.53 * outer + drift * 0.44 * Math.sin(d.phase * TAU + a * 3));
        let p = t((depth + fold) * front - drift * 0.79, s * (width + fold) * outer, z + hem);
        const follow = smooth((front + 0.68) * 0.8);
        if (skirt > 0 && d.seated) {
          // The saddle holds the hem in place as he twists to shoot. Drape the front
          // across the tops of the thighs, then let the outside fall down each flank.
          const overKnee = smooth((front + 0.1) * 1.5);
          const spread = smooth((front + 0.58) * 1.04);
          const x = front * (front > 0 ? 5.89 : 3.48) + 2.62 * outer * spread;
          const y = s * outer * (6.07 + 2.74 * spread);
          const zHem = -3.52 + (3.15 + 0.42 * outer) * overKnee + 0.3 * Math.cos(a * 4);
          const end = at(hips, x, y, zHem);
          const origin = t(3.6 * front, s * 4.73 * outer, 1.9);
          const arch = Math.sin(skirt * Math.PI);
          const foldTop = at(hips, 0.44 * arch * front, s * arch * outer * 0.8, arch * (0.48 + 0.77 * outer));
          p = addV(lerp(origin, end, skirt), sub(foldTop, hips.o));
        } else if (skirt > 0) {
          p = addV(p, scaleV(addV(thighs[i], torso.u), skirt * 4.9 * follow));
        }
        return p;
      };
      const arc = Array.from({ length: 16 }, (_, j) => point(mix(trimEnd, Math.PI, j / 15)));
      return [point(start), ...arc];
    });
    m.drape(rows, linen, (u, v) => {
      if (u < 1 / 16) return embroidery(u * 16, v * 36);
      if (v < 0.026) return lining;
      return linen;
    });
    // Thin turned lining along the inner edge of the opening.
    m.drape(rows.map(([p]) => [p, addV(p, scaleV(torso.f, -0.29))]), braid);
    // Folded points of the raised shirt collar.
    m.drape([
      [t(3.8, s * 2.28, 13.49), t(3.03, s * 3.09, 14.71), t(2.11, s * 4.05, 15.26)],
      [t(2.96, s * 1.92, 15.2), t(2.38, s * 2.87, 15.86), t(1.02, s * 3.98, 15.9)],
      [t(1.7, s * 1.59, 17.12), t(0.87, s * 2.53, 17.13), t(-0.46, s * 3.03, 16.49)],
    ], linen);
    // Fine gold chain resting in the opening.
    m.tube([t(1.55, s * 1.36, 16.2), t(2.33, s * 1.4, 15.4), t(3.29, s * 1.28, 14.32),
      t(3.82, s * 0.85, 13.11), t(3.96, 0, 11.52)], [0.068], paleGold, 5);
  }
  hull(m, torso, [[15.58, 2.35, 2.74], [16.63, 2.36, 2.34], [17.23, 2.43, 2.29]],
    linen, 20, (u, v) => Math.abs(round(u)) < 0.88 ? -1 : v > 0.66 ? embroidery((v - 0.66) / 0.34, u * 30) : linen);
  m.rod(t(3.96, 0, 11.56), t(3.99, 0, 10.64), 0.095, gold, 0.12, 7);
  ball(m, torso, 3.99, 0, 10.46, 0.16, 0.26, 0.25, paleGold);

  // Crimson silk wraps all the way around, including across the back.
  hull(m, torso, [[1.43, 3.85, 5.07], [1.55, 4.01, 5.25], [2.1, 3.97, 5.19],
    [2.61, 4.03, 5.2], [3.12, 3.94, 5.17], [3.67, 4.04, 5.22], [3.82, 3.87, 5.09]], sash, 28,
    (u, v) => v < 0.11 || v > 0.93 || Math.abs(v - 0.43 - 0.11 * Math.sin(round(u) * 2)) < 0.038 ? sashFold : sash,
    ([x, y, z]) => [x, y, z - 0.058 * x + 0.055 * y + 0.09 * Math.sin(y)]);
}

function drawSleeve(m: Model, shoulder: V, elbow: V, hand: V, chest: Frame, side: number, open: boolean): void {
  const along = unit(sub(hand, elbow));
  const cuff = addV(hand, scaleV(along, -1.18));
  // Orient one fabric surface along both bones. The bisector at the elbow keeps
  // the outside of the bend closed, including when he draws the bow.
  const upper = unit(sub(shoulder, elbow)), lower = unit(sub(elbow, cuff));
  const hinge = cross(upper, lower);
  const bendAxis = len(hinge) > 0.001 ? unit(hinge) : square(shoulder, upper, chest.f).r;
  const ringCount = 16;
  const rings = [
    [-1, 1.87], [-0.886, 1.82], [-0.71, 1.69], [-0.46, 1.59],
    [-0.32, 1.72], [-0.25, 1.61], [-0.16, 1.77], [0, 1.81], [0.14, 1.74], [0.23, 1.8],
    [0.47, 1.89], [0.7, 2.05], [0.89, 2.17], [1, 2.2], [1.12, 1.95], [1.21, 1.32], [1.26, 0.04],
  ];
  const sleeve = rings.map(([v, radius]) => {
    const center = v < 0 ? lerp(elbow, cuff, -v) : lerp(elbow, shoulder, v);
    const axis = unit(lerp(lower, upper, smooth(0.5 + v * 2.5)));
    const radial = cross(axis, bendAxis);
    return Array.from({ length: ringCount + 1 }, (_, j) => {
      const a = TAU * j / ringCount;
      const ripple = Math.sin(a * 4 + v * 2) * 0.055 + Math.sin(a * 3 - v * 3) * 0.043;
      const r = radius * (1 + ripple * 0.56);
      const fold = v < -0.6 || v > 0.38 ? 0 : 0.29 * Math.sin(a + 2 * v);
      return addV(addV(center, scaleV(axis, fold)), addV(scaleV(bendAxis, r * Math.cos(a)), scaleV(radial, r * Math.sin(a))));
    });
  });
  m.drape(sleeve, linen, (u, v) => v < 1 / 16 ? embroidery(v * 16, u * 21) : linen);
  m.drape([sleeve[0], sleeve[0].map((p) => lerp(lerp(p, elbow, 0.16), cuff, 0.68))], lining);
  ball(m, chest, 0, side * 5.06, -0.84, 2.1, 2.22, 2.02, linen, 14);
  const palm = square(hand, along, addV(chest.f, scaleV(chest.r, -0.72 * side)));
  const pt = (x: number, y: number, z: number) => at(palm, x, y * side, z);
  m.rod(pt(0, 0, -1.64), hand, 0.84, skinShade, 0.82, 9);
  if (open) {
    ball(m, palm, 0, 0, 0, 0.99, 0.55, 1.26, skin);
    for (let j = 0; j < 4; j++) {
      const x = (j - 1.5) * 0.435;
      const tip = [1.56, 1.89, 2, 1.87][j];
      m.tube([pt(x, 0, 0.48), pt(x * 1.06, -0.05, 1.22), pt(x * 1.09, -0.23, tip), pt(x * 1.1, -0.29, tip + 0.1)],
        [0.268, 0.226, 0.194, 0.08], skin, 6);
    }
    m.tube([pt(0.51, -0.17, -0.56), pt(1.03, -0.41, -0.07), pt(1.2, -0.57, 0.68)],
      [0.46, 0.36, 0.22], skin, 7);
  } else {
    ball(m, palm, 0, 0, 0, 1.03, 0.93, 1.21, skin);
    for (let j = 0; j < 4; j++) {
      const z = (j - 1.5) * 0.44;
      m.tube([pt(0.18, 0.58, z), pt(0.83, 0.37, z), pt(0.89, -0.34, z), pt(0.43, -0.67, z)],
        [0.34, 0.32, 0.29, 0.2], skin, 6);
    }
    m.tube([pt(-0.16, -0.5, -0.76), pt(0.45, -0.88, -0.65), pt(0.8, -0.87, -0.11)], [0.45, 0.35, 0.27], skin, 7);
  }
}

/** Slim, nearly straight single-edged sword with a dark grip and a steel knuckle guard. */
function drawSword(m: Model, hand: V, dir: V, edge: V): void {
  const grip = square(hand, dir, edge);
  const p = (length: number, rise = 0) => at(grip, rise, 0, length);
  m.rod(p(-1.94), p(1.67), 0.43, boot, 0.44, 10);
  m.rod(p(-2.15), p(-1.7), 0.48, steel, 0.6);
  m.tube([p(-1.96), p(-1.73, -1.17), p(-0.73, -1.68), p(1.27, -1.7), p(1.62, -1.28), p(1.62, 1.37)],
    [0.15, 0.17, 0.17, 0.21, 0.24, 0.18], steel, 7);
  m.rod(p(1.44), p(1.92), 0.78, polishedSteel, 0.63);
  m.blade([p(1.84), p(10), p(16.4, 0.24), p(21, 0.76), p(23.1, 1.27)],
    [0.72, 0.66, 0.59, 0.48, 0.018], 0.16, grip.f, steel, polishedSteel);
}

/** Draw him in a rig. put and way carry finished points and directions into the scene. */
export function drawMan(m: Model, rig: Rig, d: Dress, put: (p: V) => V = (p) => p, way: (v: V) => V = (v) => v): Body {
  // Turn about the vertical through the hips, then head over heels about them.
  const ct = Math.cos(rig.turn), st = Math.sin(rig.turn), cr = Math.cos(rig.roll), sr = Math.sin(rig.roll), o = rig.hip;
  const spin = (v: V): V => {
    const x = v[0] * ct - v[1] * st, y = v[0] * st + v[1] * ct;
    return [x * cr + v[2] * sr, y, -x * sr + v[2] * cr];
  };
  const W = (p: V): V => put(addV(spin(sub(p, o)), o));
  const D = (v: V): V => way(spin(v));
  const up: V = unit([Math.sin(rig.lean) * Math.cos(rig.tilt), Math.sin(rig.tilt), Math.cos(rig.lean) * Math.cos(rig.tilt)]);
  const chestAt = addV(o, scaleV(up, 14.2));
  const cSide: V = [-Math.sin(rig.twist), Math.cos(rig.twist), 0];
  const cFwd: V = [Math.cos(rig.twist), Math.sin(rig.twist), 0];
  const chest = square(W(chestAt), D(up), D(cFwd));
  const torso: Frame = { ...chest, o: W(o) };

  const thighs: V[] = [];
  for (const i of [0, 1]) {
    const side = i * 2 - 1, socket = addV(o, [0, side * 2.37, 0]);
    const leg = bend(socket, rig.foot[i], 11.86, 11.15, d.seated ? [0.9, side * 0.75, 0.35] : [1, side * 0.24, 0.25]);
    const hip = W(socket), knee = W(leg.mid);
    thighs.push(unit(sub(knee, hip)));
    drawLeg(m, hip, knee, W(leg.end), unit(D(rig.toe[i])));
  }
  drawJacket(m, torso, square(W(o), D([0, 0, 1]), D([1, 0, 0])), thighs, rig, d);

  const hands: [V, V] = [chest.o, chest.o];
  for (const i of [0, 1]) {
    const side = i * 2 - 1;
    const root = addV(chestAt, addV(scaleV(cSide, side * 5.68), scaleV(up, -1.06)));
    const h = rig.hand[i], want = addV(chestAt, addV(addV(scaleV(cFwd, h[0]), scaleV(cSide, h[1])), [0, 0, h[2]]));
    const arm = bend(root, want, 7.91, 8.14, [-0.82, side * 0.47, -0.36]);
    hands[i] = W(arm.end);
    drawSleeve(m, W(root), W(arm.mid), hands[i], chest, side, !!d.relaxed || (d.sword && i === 0));
  }
  const head = square(at(chest, 0.45, 0, 6.12), D(unit(addV(up, [0, 0, 0.42]))),
    D([Math.cos(rig.twist * 0.5), Math.sin(rig.twist * 0.5), 0]));
  drawHeadOf(m, head, rig);
  if (d.sword) drawSword(m, hands[1], D(unit(rig.blade)), D(unit(rig.edge)));

  // His archery gear stays with the horse, leaving the jacket clear on foot.
  if (d.seated) {
    const qLow = at(torso, -3.55, 4.28, 0.6), qTop = at(torso, -4.45, 5.05, 10.8), qDir = unit(sub(qTop, qLow));
    m.rod(qLow, qTop, 1.17, darkLeather, 1.39, 10);
    m.rod(lerp(qLow, qTop, 0.92), qTop, 1.45, gold, 1.49, 9);
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5;
      const root = addV(qTop, addV(scaleV(chest.r, Math.cos(a) * 0.77), scaleV(chest.f, Math.sin(a) * 0.77)));
      const tip = addV(root, scaleV(qDir, 3.4 + (i % 2) * 0.8));
      m.rod(root, tip, 0.16, ashWood, 0.16, 4);
      m.rod(lerp(root, tip, 0.5), tip, 0.39, i % 2 ? linen : fletching, 0.2, 4);
    }
  }
  return { chest, hands };
}


// The face uses the same coordinates for the sculpt and the features. A single curved
// surface keeps the lids, irises, brows and mouth flush with the skin even in profile.
// Rows run from chin to forehead: height, cheek half-width, front plane, rear plane.
const faceRows = [
  [-3.31, 0.56, 1.82, 0.73], [-3.19, 1.22, 2.17, -0.22], [-2.88, 1.66, 2.34, -0.92],
  [-2.56, 1.87, 2.34, -1.51], [-2.25, 1.99, 2.33, -1.94], [-2.01, 2.08, 2.36, -2.09],
  [-1.82, 2.14, 2.37, -2.28], [-1.66, 2.18, 2.38, -2.39], [-1.45, 2.21, 2.39, -2.47],
  [-1.17, 2.32, 2.39, -2.54], [-1.06, 2.35, 2.4, -2.56], [-0.96, 2.37, 2.41, -2.58], [-0.83, 2.39, 2.42, -2.6], [-0.72, 2.4, 2.425, -2.62],
  [-0.49, 2.415, 2.44, -2.65], [-0.22, 2.4, 2.46, -2.67], [0, 2.39, 2.48, -2.68],
  [0.22, 2.39, 2.52, -2.7], [0.45, 2.42, 2.58, -2.7], [0.69, 2.44, 2.57, -2.67],
  [1.14, 2.45, 2.53, -2.59], [1.66, 2.4, 2.43, -2.47], [2.16, 2.26, 2.28, -2.26],
  [2.78, 1.87, 1.76, -1.79], [3.39, 0.18, 0.18, -0.19],
];

const gauss = (x: number) => Math.exp(-x * x);
function complexion(u: number, v: number): number {
  const a = round(u);
  if (Math.abs(a) > 1.39) return skin;
  const f = clamp01(v) * (faceRows.length - 1), r = Math.min(faceRows.length - 2, Math.floor(f));
  const z = mix(faceRows[r][0], faceRows[r + 1][0], f - r);
  const y = Math.sin(a) * mix(faceRows[r][1], faceRows[r + 1][1], f - r);
  const w = Math.abs(y);
  let color = skin;
  if (z > -0.92 && z < 1.04 && w < 2.22) {
    const x = (w - 1.025) / 0.55;
    const lid = z + 0.156 - 0.018 * x;
    const arch = 1 - x * x;
    const brow = 0.267 + 0.061 * x - 0.083 * x * x + 0.021 * y;
    // Feathered brow and orbital shadows. Soften both corners of the eyelids.
    color = mixColor(color, 0x733d35, 0.44 * gauss(x * 0.86) * gauss((lid - 0.08) * 2.62));
    if (Math.abs(x) < 1.49) {
      const strength = smooth((1.49 - Math.abs(x - 0.06)) * 2.6);
      const stroke = gauss((z - brow + 0.004 * Math.sin(w * 29)) / (0.09 - x * 0.019));
      color = mixColor(color, 0x321c16, strength * stroke * 0.97);
    }
    if (arch > 0) {
      const top = 0.142 * arch ** 0.78, bottom = -0.109 * arch ** 0.82;
      if (lid > bottom && lid <= top) {
        const dx = w - 1.01, dz = z + 0.124, rr = dx * dx + dz * dz;
        if ((dx - Math.sign(y) * 0.059) ** 2 + (dz - 0.044) ** 2 < 0.00172) return eyeWhite;
        if (rr < 0.008) return pupil;
        if (rr < 0.036) return mixColor(iris, 0x1f3040, smooth((rr - 0.018) * 62) + 0.16 * (Math.sin(dx * 71) + 1));
        return mixColor(eyeWhite, 0xbe9590, 0.22 + 0.46 * x * x);
      }
      if (lid >= top) {
        color = mixColor(color, 0x35241e, 0.9 * gauss((lid - top) * 15));
        color = mixColor(color, 0x783f33, 0.37 * gauss((lid - top - 0.113) * 28) * arch);
      } else {
        color = mixColor(color, 0x995948, 0.68 * gauss((lid - bottom) * 21));
        color = mixColor(color, 0x9c5e4a, 0.4 * gauss((lid - bottom + 0.16) * 15) * arch);
      }
    }
  }
  if (z < -0.62 && z > -1.51) {
    color = mixColor(color, 0x6d3125, 0.9 * gauss((w - 0.346) * 9) * gauss((z + 1.02 - 0.1 * w) * 19));
    color = mixColor(color, 0xd3745d, 0.25 * gauss((w - 1.48) * 1.7) * gauss((z + 1.04) * 2.7));
  }
  if (z < -1.22 && w < 1.19) {
    const line = z + 1.795 + 0.018 * w + 0.048 * w * w - 0.023 * gauss((w - 0.26) * 7);
    const width = smooth((1 - w) * 3.15);
    color = mixColor(color, lip, gauss(line / (line > 0 ? 0.137 : 0.17)) * width);
    color = mixColor(color, 0x763631, gauss(line * 24) * smooth((1.01 - w) * 7.4));
  }
  return color;
}

export function drawFace(m: Model, b: Frame, paint?: (y: number, z: number, color: number, angle: number) => number): void {
  const segments = m.scale >= 6 ? 80 : 28;
  const rows = faceRows.map(([z, width, front, back]) =>
    Array.from({ length: segments + 1 }, (_, i) => {
      const a = round(i / segments), c = Math.cos(a), y = width * Math.sin(a), w = Math.abs(y);
      // A broad jaw, flatter cheek planes and a straight nose descending from the brow.
      let x = (front + back) / 2 + (front - back) / 2 * c;
      if (c > 0) {
        x += 0.39 * c * Math.sin(a) ** 2;
        x += 0.105 * gauss((w - 1.34) / 0.64) * gauss((z + 0.76) / 0.5);
        x -= 0.16 * gauss((w - 1.07) / 0.58) * gauss((z + 0.08) / 0.32);
        x += 0.091 * gauss((w - 0.99) / 0.43) * gauss((z + 0.14) / 0.17);
        x += (0.42 * gauss((z + 0.36) / 0.65) + 0.34 * gauss((z + 0.79) / 0.295)) * gauss(y / 0.339);
        x += 0.3 * gauss((w - 0.36) / 0.215) * gauss((z + 0.93) / 0.174);
        x += 0.137 * gauss(y / 0.73) * gauss((z + 1.78) / 0.32);
      }
      return at(b, x, y, z);
    }));
  m.drape(rows, skin, paint ? (u, v) => {
    const f = clamp01(v) * (faceRows.length - 1), r = Math.min(faceRows.length - 2, Math.floor(f));
    return paint(Math.sin(round(u)) * mix(faceRows[r][1], faceRows[r + 1][1], f - r),
      mix(faceRows[r][0], faceRows[r + 1][0], f - r), complexion(u, v), round(u));
  } : complexion);
  for (const s of [-1, 1]) {
    ball(m, b, -0.06, s * 2.46, -0.52, 0.46, 0.36, 0.78, skin, 10);
    ball(m, b, 0.04, s * 2.73, -0.48, 0.24, 0.1, 0.46, skinShade, 8);
  }
}

function drawHair(m: Model, b: Frame): void {
  // Two waved panels sweep from the slightly offset part over the temples to the nape.
  // The hairline rises over the brow, drops in front of each ear and curls under at the back.
  const close = m.scale >= 6;
  for (const s of [-1, 1]) {
    const nc = close ? 32 : 16, nr = close ? 15 : 10;
    const cap = Array.from({ length: nr + 1 }, (_, i) => {
      const k = i / nr;
      return Array.from({ length: nc + 1 }, (_, j) => {
        const u = j / nc, a = Math.PI * u;
        const fringe = 1.76 + 0.18 * Math.sin(a * 4.3) - 1.94 * smooth((u - 0.2) / 0.205)
          - 2.21 * smooth((u - 0.43) / 0.27) - 0.34 * u + 0.038 * Math.sin(17 * a) + 0.079 * Math.sin(a * 8);
        const sweep = a - Math.sin(a) * Math.sin(k * Math.PI) * 0.43;
        const angle = mix(0.01, Math.acos(clamp01(0.5 + fringe / 7.2) * 2 - 1), k);
        const y0 = Math.sin(sweep) * Math.sin(angle);
        const part = gauss(y0 * 7) * (1 - smooth((u - 0.52) / 0.22));
        const wave = Math.sin(a) * (0.17 * Math.sin(18 * sweep - k * 4 + s) + 0.087 * Math.sin(11 * sweep + k * 6));
        const lift = 0.21 * Math.sin(k * Math.PI) + wave * Math.sin(angle) - 0.25 * part;
        const radius = (1 + lift * 0.39 - 0.066 * smooth((k - 0.9) * 10)) * Math.sin(angle);
        const x = (3.22 - 0.35 * smooth((u - 0.48) * 3)) * radius * Math.cos(sweep) - 0.11;
        const y = s * (2.88 + 0.25 * smooth((u - 0.45) * 6)) * radius * Math.sin(sweep) + 0.1 * part;
        return at(b, x, y, (3.82 + lift) * Math.cos(angle) - 0.08);
      });
    });
    m.drape(cap, hair, (u, v) => {
      const comb = u * 63 - Math.sin(v * Math.PI) * 7.4 + s + 0.82 * Math.sin(17 * u + 5 * v);
      return Math.sin(comb) + 0.48 * Math.cos(comb * 4) > 0.51 ? chestnut : hair;
    });

    const curl = (points: V[], radii: number[], ink = hair) =>
      m.tube(points.map(([x, y, z]) => at(b, x, s * y, z)), radii, ink, 8, 0.78);
    // Layered front waves, wisps at the temples and longer locks behind the ears.
    curl([[1.31, 0.05, 3.02], [1.97, 0.42, 2.74], [2.31, 1.08, 2.33], [2.12, 1.83, 1.9],
      [1.82, 2.16, 1.44], [1.53, 2.07, 1.06]], [0.16, 0.49, 0.52, 0.34, 0.22, 0.024]);
    curl([[2.24, 0.02, 2.21], [2.47, 0.39, 2.08], [2.42, 0.87, 1.86], [2.28, 1.21, 1.54 + 0.19 * s]],
      [0.12, 0.19, 0.14, 0.02], chestnut);
    curl([[1.68, 0.08, 2.96], [2.12, 0.48, 2.77], [2.36, 1.12, 2.53], [2.08, 1.79, 2.08], [1.81, 2.17, 1.57]],
      [0.11, 0.27, 0.31, 0.27, 0.04], chestnut);
    curl([[-1.61, 1.95, 0.14], [-1.96, 1.93, -0.87], [-1.96, 1.54, -1.9], [-1.72, 1.46, -2.55], [-1.62, 1.72, -2.77]],
      [0.42, 0.61, 0.49, 0.34, 0.03], chestnut);
    curl([[2.08, 1.49, 2.1], [1.48, 2.21, 1.56], [1.05, 2.46, 0.92], [0.86, 2.49, 0.12], [0.64, 2.42, -0.69]],
      [0.37, 0.49, 0.45, 0.24, 0.06]);
    curl([[0.46, 2.29, 1.71], [-0.21, 2.62, 0.89], [-0.78, 2.52, 0.11], [-1.29, 2.35, -0.54], [-1.68, 2.29, -0.72]],
      [0.47, 0.53, 0.41, 0.27, 0.035], chestnut);
    curl([[-1.39, 2.17, -0.13], [-1.62, 2.18, -0.69], [-1.93, 2.1, -1.04], [-2.51, 1.85, -1.21], [-2.94, 1.42, -1.06]],
      [0.34, 0.43, 0.35, 0.21, 0.025], chestnut);
    curl([[-0.85, 2.14, 0.03], [-0.95, 2.37, -0.85], [-1.11, 2.26, -1.57], [-1.49, 2.12, -1.98], [-2.09, 2.05, -1.84]],
      [0.27, 0.38, 0.29, 0.19, 0.02], hair);
    curl([[-0.9, 2.13, 0.15], [-1.12, 2.25, -0.74], [-1.51, 2.11, -1.56], [-1.98, 1.7, -2.17], [-2.45, 1.44, -2.29]],
      [0.48, 0.56, 0.54, 0.31, 0.04]);
  }
}

function drawHeadOf(m: Model, base: Frame, rig: Rig): void {
  const [yaw, pitch] = rig.look, nod = pitch + 0.047, cy = Math.cos(yaw), sy = Math.sin(yaw), cn = Math.cos(nod), sn = Math.sin(nod);
  const f = addV(scaleV(base.f, cy), scaleV(base.r, sy)), r = addV(scaleV(base.r, cy), scaleV(base.f, -sy));
  const b: Frame = { o: base.o, f: addV(scaleV(f, cn), scaleV(base.u, -sn)), r, u: addV(scaleV(base.u, cn), scaleV(f, sn)) };
  drawFace(m, b);
  drawHair(m, b);
}


// ---------------------------------------------------------------------------
// On foot, and in the saddle
// ---------------------------------------------------------------------------

export function heroFigure(m: Model, p: ActorPose): void {
  const rig = resolveRig(p);
  const dress: Dress = { phase: p.phase, sword: p.state === 'attack', relaxed: p.state === 'idle' };
  if (p.state !== 'die') {
    drawMan(m, rig, dress);
    return;
  }
  // Knees go, then he topples straight back.
  const tip = smooth((p.phase - 0.28) / 0.7), a = -tip * 1.5, c = Math.cos(a), s = Math.sin(a), z0 = rig.hip[2];
  const turn = (v: V): V => [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  drawMan(m, rig, dress, (q) => { const r = turn([q[0], q[1], q[2] - z0]); return [r[0] - tip * 5, r[1], Math.max(0.5, r[2] + mix(z0, 5, tip))]; }, turn);
}

export interface Ride {
  pelvis: V;
  put: (p: V) => V;
  way: (d: V) => V;
  travelling: boolean;
  dying: boolean;
  bitL: V;
  bitR: V;
}

/** Bow in hand, three arrows to the string. */
export function heroRider(m: Model, p: ActorPose, ride: Ride): void {
  const { phase } = p, t = phase * TAU, hip = ride.pelvis, shoot = p.state === 'attack' && !ride.dying;
  // The volley leaves at .36. Before it he draws, after it he reaches down for three more.
  const pull = shoot ? smooth((phase - 0.02) / 0.28) * (phase < 0.36 ? 1 : 0) : 0;
  const loose = shoot && phase >= 0.36 ? 1 - smooth((phase - 0.36) / 0.16) : 0;
  const reach = shoot ? smooth((phase - 0.48) / 0.14) * (1 - smooth((phase - 0.7) / 0.18)) : 0;
  const nocked = shoot && (phase < 0.36 || phase > 0.84), bundle = shoot && phase > 0.6 && phase <= 0.84;
  const aim = shoot ? 1 - 0.3 * reach : 0;
  const rig: Rig = pose({
    hip, lean: ride.travelling ? 0.2 : 0.05 - pull * 0.05, twist: mix(0.06 * Math.sin(t * 0.5), 0.92, aim),
    foot: [[hip[0] + 1, -7.25, hip[2] - 12.2], [hip[0] + 1, 7.25, hip[2] - 12.2]], toe: [[1, -0.12, 0.08], [1, 0.12, 0.08]],
    hand: [
      lerp([7.4, -3.6, -7 + 0.2 * Math.sin(t)], [10.4, -10.3, 2.6], shoot ? 1 : 0),
      shoot ? lerp(lerp([7.5, -4.4, 2.8], [2.4, 3.8 + loose * 2.4, 3.4], Math.max(pull, loose)), [2.2, 6.8, -9.2], reach) : [4.4, 5.6, -11],
    ],
    look: [shoot ? -0.44 : 0.42 * Math.sin(t * 0.5 + 0.4) * (p.state === 'idle' ? 1 : 0.3), 0.02], stream: ride.travelling ? 0.78 : 0.1,
  });
  if (ride.dying) rig.hand = [[2, -11, -4], [3, 11, -3]];
  const man = drawMan(m, rig, { phase, sword: false, seated: true }, ride.put, ride.way);
  const [left, right] = man.hands;

  // Reins to the bow hand, or let go along the neck while he shoots.
  if (!ride.dying) {
    const held = shoot ? ride.put([hip[0] + 5, 0, hip[2] + 0.4]) : left;
    for (const bit of [ride.bitL, ride.bitR]) m.tube([held, [mix(held[0], bit[0], 0.5), mix(held[1], bit[1], 0.5), Math.min(held[2], bit[2]) - 2.4], bit], [0.24, 0.24, 0.2], darkLeather, 4);
  }

  const dir = shoot ? ride.way(unit([0.985, -0.12, 0.05])) : ride.way(unit([0.5, -0.58, -0.62])), span = shoot ? ride.way(unit([-0.06, -0.2, 0.98])) : ride.way(unit([0.42, -0.36, 0.84]));
  drawWeapon(m, left, dir, span, { style: 'recurve_bow', team: p.team & 0xffffff, trim: gold, phase, draw: Math.max(0.06, pull), loaded: false, weaponTier: 2 });
  if (nocked) {
    const nock = pull > 0.05 ? right : addV(left, scaleV(dir, -5));
    const axis = unit(sub(span, scaleV(dir, dot(span, dir))));
    for (const k of [-1, 0, 1]) arrow(m, addV(nock, scaleV(axis, k * 0.34)), addV(addV(left, scaleV(dir, 7.4 - pull * 3.4)), scaleV(axis, k * 2.7)));
  } else if (bundle) {
    for (const k of [-1, 0, 1]) arrow(m, addV(right, scaleV(man.chest.f, -3 + k * 0.3)), addV(right, addV(scaleV(man.chest.f, 9), scaleV(man.chest.u, 3 + k * 1.3))));
  }
}

function arrow(m: Model, tail: V, tip: V): void {
  const d = unit(sub(tip, tail)), side = unit(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]));
  m.rod(tail, tip, 0.27, ashWood, 0.25, 5);
  m.blade([tip, addV(tip, scaleV(d, 2))], [0.6, 0.05], 0.2, side, polishedSteel, steel);
  m.rod(addV(tail, scaleV(d, 0.4)), addV(tail, scaleV(d, 2.6)), 0.62, fletching, 0.3, 4);
}

/** Heights in figure units, where the man himself is 50. A hop clears a hand or so, the kick a knee. */
const FROM_SADDLE = 18, INTO_SADDLE = 5, HOPS = [4.6, 5.4], CHEST = 6.5;

/** How far off the ground he is, in figure units, at a point of the jump. */
export function leapHeight(kind: 'kick' | 'hop' | 'vault', mounted: boolean, t: number): number {
  if (kind === 'kick') {
    const sec = t * KICK.end;
    for (const i of [0, 1]) {
      const k = (sec - KICK.off[i]) / (KICK.on[i] - KICK.off[i]);
      if (k > 0 && k < 1) return 4 * HOPS[i] * k * (1 - k);
    }
    if (sec <= KICK.off[2] || sec >= KICK.land) return 0;
    // Up in an arc to meet the man's chest just past the top of it. Then he drops the rest of the way.
    if (sec <= KICK.on[2]) { const k = (sec - KICK.off[2]) / (KICK.on[2] - KICK.off[2]); return CHEST * k + 24 * k * (1 - k); }
    const k = (sec - KICK.on[2]) / (KICK.land - KICK.on[2]);
    return CHEST * (1 - k * k);
  }
  const from = mounted ? FROM_SADDLE : 0;
  if (t < LEAP_SPRING) return from;
  const k = clamp01((t - LEAP_SPRING) / (LEAP_LAND - LEAP_SPRING));
  return kind === 'vault' ? mix(from, INTO_SADDLE, k * k) + 4 * 36 * k * (1 - k) : from * (1 - k * k) + 4 * 2.5 * k * (1 - k);
}

export const heroCoat = { coat: mat(0xc9934c, MAT_LEATHER), dark: mat(0x6f431f, MAT_LEATHER), light: mixColor(mat(0xc9934c, MAT_LEATHER), 0xfff0cf, 0.4) };
