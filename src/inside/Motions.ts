// How people move and hold themselves. Every motion fills a pose for one moment; the caller blends from one to the next.
import { clamp, dice, lerp, smooth, wander, type V3 } from './math';
import { B, P, type Pose, type Rest } from './Skeleton';

export interface Moment {
  rest: Rest;
  size: number;
  /** Seconds this person has been doing it, and a number of his own. */
  t: number;
  seed: number;
  /** Continuous clock for breathing and blinking across changes of action. */
  time?: number;
  /** Height of the seat; height of the table and how far its edge is. */
  seat?: number;
  table?: number;
  edge?: number;
  /** Something within reach, in the person's own space: a glass, a tile, a shelf, a ball. */
  thing?: V3;
  /** Where he is looking: left, up. */
  look?: [number, number];
  speed?: number;
  gait?: Gait;
  /** Angular velocity, positive when turning left. */
  turning?: number;
  talking?: boolean;
  /** Which hand carries something while walking. */
  carry?: 'tray' | 'bag' | 'bags' | 'box' | 'longarm' | 'pole' | 'bow' | 'blade' | 'javelin' | null;
  /** Optional 0..1 combat attack cycle phase synced to RTS attack cooldown. */
  phase?: number;
  /** Optional saddle height offset for mounted riders (horse vs camel). */
  mountZ?: number;
}
export type Motion = (p: Pose, m: Moment) => number;

const PI2 = Math.PI * 2;
const set3 = (p: Pose, i: number, x: number, y: number, z: number) => { p[i] = x; p[i + 1] = y; p[i + 2] = z; };
type Hand = { at: V3; elbow: V3; fingers: V3; palm: V3; curl?: number; thumb?: number; lift?: number };
function hand(p: Pose, side: number, h: Hand): void {
  const o = side > 0 ? P.HAND_L : P.HAND_R;
  set3(p, o, ...h.at); set3(p, o + 3, ...h.elbow); set3(p, o + 6, ...h.fingers); set3(p, o + 9, ...h.palm);
  p[o + 12] = h.curl ?? 0.3; p[o + 13] = h.thumb ?? 0.25; p[o + 14] = h.lift ?? 0;
}
/** Moves one hand part of the way from what it does now to something else. */
function handTo(p: Pose, side: number, h: Hand, k: number): void {
  if (k <= 0) return;
  const o = side > 0 ? P.HAND_L : P.HAND_R, a = p.slice(o, o + 15);
  hand(p, side, h);
  if (k >= 1) return;
  for (let i = 0; i < 15; i++) p[o + i] = lerp(a[i], p[o + i], k);
  // go round, not through
  p[o + 2] += Math.sin(k * Math.PI) * 0.03;
}
function foot(p: Pose, side: number, x: number, y: number, z: number, knee: V3 = [1, 0, 0.1], yaw = 0, pitch = 0, toe = 0): void {
  const o = side > 0 ? P.FOOT_L : P.FOOT_R;
  set3(p, o, x, y, z); set3(p, o + 3, ...knee); p[o + 6] = yaw; p[o + 7] = pitch; p[o + 8] = toe;
}
/** A repeating stretch of time of uneven length: which one it is and how far through it. */
export function beat(t: number, every: number, seed: number): { n: number; f: number } {
  let n = Math.floor(t / every), start = n * every + dice(n, seed) * every * 0.4;
  if (t < start) { n--; start = n * every + dice(n, seed) * every * 0.4; }
  const end = (n + 1) * every + dice(n + 1, seed) * every * 0.4;
  return { n, f: (t - start) / (end - start) };
}
const bump = (a: number, b: number, c: number, d: number, f: number) => smooth(a, b, f) * (1 - smooth(c, d, f));

/** Breath, blinking, eyes that wander: under everything else. */
function alive(p: Pose, m: Moment): void {
  const t = m.time ?? m.t, seed = m.seed;
  const breath = t * (1.25 + 0.55 * dice(seed, 20)) + seed + 0.42 * wander(t * 0.27, seed);
  const b = Math.sin(breath) + 0.18 * Math.sin(2 * breath);
  p[P.CHEST] -= 0.013 * b; p[P.NECK] += 0.008 * b;
  // Lids close quickly and open more slowly, sometimes in a pair.
  const w = beat(t, 3.4, seed + 11), k = w.f * 3.4;
  p[P.BLINK] = bump(0, 0.068, 0.085, 0.205, k) + (dice(w.n, seed, 3) > 0.8 ? bump(0.29, 0.35, 0.365, 0.48, k) : 0);
  const s = beat(t, 1.7, seed + 5), lx = m.look?.[0] ?? 0, ly = m.look?.[1] ?? 0;
  const glance = (axis: number) => lerp(dice(s.n - 1, seed, axis), dice(s.n, seed, axis), smooth(0, 0.045, s.f)) - 0.5;
  const gx = glance(8) * 0.22, gy = glance(9) * 0.10;
  // the head turns most of the way, the eyes the rest
  const hx = clamp(lx, -1.25, 1.25), hy = clamp(ly, -0.7, 0.5);
  p[P.NECK + 2] += hx * 0.32; p[P.HEAD + 2] += hx * 0.46 + wander(t * 0.35, seed + 1) * 0.05; p[P.HEAD] += -hy * 0.62 + wander(t * 0.3, seed + 2) * 0.03; p[P.HEAD + 1] += wander(t * 0.25, seed + 3) * 0.035;
  p[P.CHEST + 2] += hx * 0.12;
  p[P.GAZE] = clamp(hx * 0.22 + gx, -0.5, 0.5); p[P.GAZE + 1] = clamp(hy * 0.38 + gy, -0.35, 0.3);
  if (m.talking) {
    p[P.JAW] = clamp(0.15 + 0.45 * Math.sin(t * 17 + seed) * Math.sin(t * 6.3) + 0.35 * wander(t * 5, seed + 9), 0, 1);
    p[P.HEAD] += 0.05 * Math.sin(t * 2.7 + seed); p[P.HEAD + 1] += 0.04 * Math.sin(t * 1.9 + seed * 2);
  }
}
const scale = (m: Moment) => m.rest.hip / 0.965;

function hanging(m: Moment, s: number, swing = 0): Hand {
  const r = m.rest, L = r.upper + r.fore;
  return { at: [0.035 + swing * L * 0.62, s * (r.shoulderY + 0.062), r.shoulderZ - L * (0.972 - Math.abs(swing) * 0.10 - Math.max(0, swing) * 0.05)], elbow: [-1, s * 0.35, 0], fingers: [0.16 + swing * 0.5, -s * 0.06, -1], palm: [0.05, -s, -0.02], curl: 0.38, thumb: 0.3 };
}
function standing(p: Pose, m: Moment): void {
  p.fill(0);
  const r = m.rest, k = scale(m), sw = wander(m.t * 0.16, m.seed + 20), y = r.joints[21][1], side = dice(m.seed, 31) > 0.5 ? 1 : -1;
  const w = clamp(sw * 1.4, -1, 1) * side; // weight on one leg, then the other
  p[P.HIP + 1] = w * 0.032 * k; p[P.HIP + 2] = -0.012 * k; p[P.HIP_R + 1] = -w * 0.055; p[P.SPINE + 1] = w * 0.040; p[P.CHEST + 1] = w * 0.022; p[P.HIP_R] = 0.02;
  foot(p, 1, r.joints[21][0] + 0.02 * k, y * 1.12, r.ankle, [1, 0.12, 0], 0.16); foot(p, -1, r.joints[21][0] - 0.03 * k, -y * 1.12, r.ankle, [1, -0.12, 0], -0.20);
  p[P.HIP_R + 2] = 0.05 * w; p[P.SPINE + 2] = -0.035 * w;
  for (const s of [1, -1]) {
    const h = hanging(m, s, s * 0.05 * w);
    h.at[1] += p[P.HIP + 1] * 0.8;
    h.curl = 0.33 + 0.08 * wander(m.t * 0.5, m.seed + s);
    hand(p, s, h);
  }
}
/** Keep long weapons clear of the ground between attacks. Use the same grips on the march. */
function carryWeapon(p: Pose, m: Moment): void {
  const z = m.rest.shoulderZ + p[P.HIP + 2];
  if (m.carry === 'longarm') {
    hand(p, -1, { at: [.235, -.188, z - .21], elbow: [-.65, -1, -.7],
      fingers: [.74, .65, -.22], palm: [-.65, .74, 0], curl: .92, thumb: .82 });
    hand(p, 1, { at: [.465, .02, z - .295], elbow: [-.2, .95, -.85],
      fingers: [.9, -.32, .12], palm: [0, .12, .99], curl: .75, thumb: .6 });
  } else if (m.carry === 'bow') {
    hand(p, 1, { at: [.264, .277, z - .24], elbow: [-.47, 1, -.55],
      fingers: [.97, .04, -.19], palm: [.04, -.96, -.25], curl: .9, thumb: .78 });
  } else if (m.carry === 'blade' || m.carry === 'pole' || m.carry === 'javelin') {
    const blade = m.carry === 'blade', thrower = m.carry === 'javelin';
    hand(p, -1, { at: [.25, -.285, z - .27], elbow: [-.45, -1, -.55],
      fingers: [1, .04, blade ? -.54 : -.13], palm: [-.04, .96, .18], curl: .92, thumb: .82 });
    if (thrower || blade) hand(p, 1, { at: [.25, .29, z - .29], elbow: [-.45, 1, -.55],
      fingers: [.94, -.32, -.05], palm: [-.32, -.94, 0], curl: .84, thumb: .8 });
  }
}
export const idle: Motion = (p, m) => { standing(p, m); carryWeapon(p, m); alive(p, m); return 0; };

interface Gait { phase: number; stride: number; stance: number; run: number; scale: number }

/** A cycle is two steps. The root travels exactly one stride in that time.
 * Normalise pace to leg length, then shorten ground contact as walking gives way to running. */
export function advanceGait(m: Moment, phase: number, metres: number): Gait {
  const scale = (m.rest.thigh + m.rest.shin) / 0.84;
  const speed = Math.max(0, m.speed ?? 1.2) / Math.sqrt(scale * m.size);
  const run = smooth(1.85, 2.8, speed);
  const stance = lerp(0.615, 0.38 - 0.07 * smooth(2.8, 4.3, speed), run);
  // Cap the distance covered on one foot so a planted leg stays within reach.
  const free = 0.23 + (0.87 + 0.10 * dice(m.seed, 42)) * Math.sqrt(speed) + run * 0.70;
  const stride = Math.min(free, (0.80 + 0.015 * run) / stance) * scale;
  return { phase: (phase + metres / (stride * m.size)) % 1, stride, stance, run, scale };
}

export const walk: Motion = (p, m) => {
  p.fill(0);
  const r = m.rest, ankle = r.joints[B.FOO_L], toe = r.joints[B.TOE_L];
  const { phase: ph, stride, stance, run, scale: k } = m.gait ?? advanceGait(m, dice(m.seed, 1), m.t * (m.speed ?? 1.2));
  const amount = clamp(stride / (1.2 * k)), wave = ph * PI2, shift = Math.sin(wave) * amount;
  const twist = Math.cos(wave) * amount, turn = clamp((m.turning ?? 0) * 0.28, -1, 1);
  // Walking vaults over the planted leg. In a run that leg compresses under load.
  const dip = 0.011 + 0.047 * amount * amount * (0.5 + 0.5 * Math.cos(2 * wave - 0.27));
  p[P.HIP + 2] = -lerp(dip, 0.074 - 0.037 * Math.cos(2 * (wave + 0.09 * PI2)), run) * k;
  p[P.HIP + 1] = shift * lerp(0.025, 0.012, run) * k;
  p[P.HIP_R] = 0.03 + 0.10 * run; p[P.HIP_R + 1] = -shift * 0.045; p[P.HIP_R + 2] = -twist * 0.105;
  p[P.SPINE] = 0.01 + 0.06 * run; p[P.SPINE + 1] = shift * 0.065 + turn * 0.085;
  p[P.SPINE + 2] = twist * 0.095; p[P.CHEST + 2] = twist * 0.085 + turn * 0.11;
  p[P.NECK] = -0.025 - 0.115 * run; p[P.NECK + 1] = -shift * 0.02 - turn * 0.06;
  p[P.HEAD + 2] = -twist * 0.055 + turn * 0.11;
  for (const s of [1, -1]) {
    const f = (ph + (s > 0 ? 0 : 0.5)) % 1; // zero at heel strike
    const support = f / stance, swing = clamp((f - stance) / (1 - stance));
    const rise = (0.82 + 0.23 * run) * smooth(0.62, 1, support) * (1 - smooth(0.10, 0.67, swing));
    const heel = -0.23 * (1 - smooth(0, 0.15, support) + smooth(0.58, 1, swing));
    const pitch = (rise + heel) * amount;
    // Roll around the heel on landing and the ball of the foot on push-off.
    // Between the two, the ankle travels backwards at exactly the root speed.
    const px = pitch < 0 ? -0.09 * k : toe[0] - ankle[0], pz = pitch < 0 ? -r.ankle : toe[2] - r.ankle;
    const sin = Math.sin(pitch), vers = 1 - Math.cos(pitch);
    const dx = px * vers - pz * sin, dz = px * sin + pz * vers;
    const x = (stance * lerp(0.425, 0.40, run) - f + smooth(0, 1, swing)) * stride;
    const lift = Math.sin(swing * Math.PI) ** (1.3 - 0.3 * run) * (1 + 0.25 * Math.cos(swing * Math.PI));
    const z = r.ankle + dz + lift * lerp(0.048, 0.248, run) * amount * k;
    const toeBend = Math.max(0, pitch) * (1 - smooth(0, 0.32, swing));
    foot(p, s, x + dx, s * ankle[1] * lerp(0.72, 0.47, run), z, [1, s * 0.06, 0.05], s * 0.055, pitch, toeBend);

    // Contralateral arm swing. Bend the elbow on the forward stroke and tuck it in for a run.
    const arm = -s * Math.cos(wave - 0.11) * amount;
    const upper = lerp(-0.14 + 0.29 * arm, -0.53 + 0.63 * arm, run);
    const fore = lerp(0.24 + 0.42 * arm, 0.99 + 0.54 * arm, run);
    const wristX = r.upper * Math.sin(upper) + r.fore * Math.sin(fore);
    const wristZ = r.shoulderZ + p[P.HIP + 2] - r.upper * Math.cos(upper) - r.fore * Math.cos(fore);
    // Keep the hand clear of the hips on the backswing, drawing inward only
    // once it passes the torso.
    const width = r.shoulderY + k * (0.065 + run * (0.035 - 0.142 * smooth(-0.3, 0.75, arm)));
    hand(p, s, { at: [wristX, s * width + p[P.HIP + 1], wristZ], elbow: [-1, s * 0.30, -0.25],
      fingers: [Math.sin(fore), -s * 0.08, -Math.cos(fore)], palm: [0.08, -s, 0], curl: 0.38 + 0.34 * run, thumb: 0.30 + 0.24 * run });
  }
  carryWeapon(p, m);
  if (m.carry === 'tray') carryTray(p, m); else if (m.carry === 'box') carryBox(p, m);
  else if (m.carry === 'bag' || m.carry === 'bags') for (const s of m.carry === 'bag' ? [-1] : [1, -1]) { const h = hanging(m, s, 0.05 * Math.sin(ph * PI2)); h.curl = 0.95; h.thumb = 0.8; h.fingers = [0.05, -s * 0.05, -1]; hand(p, s, h); }
  alive(p, m);
  return ph;
};
function carryTray(p: Pose, m: Moment): void {
  const r = m.rest, L = r.upper + r.fore;
  hand(p, 1, { at: [L * 0.52, r.shoulderY + 0.05, r.shoulderZ - L * 0.42], elbow: [-0.4, 0.5, -1], fingers: [0.95, 0.15, 0.10], palm: [0, 0, 1], curl: 0.05, thumb: 0 });
}
function carryBox(p: Pose, m: Moment): void { const r = m.rest, L = r.upper + r.fore; for (const s of [1, -1]) hand(p, s, { at: [L * 0.62, s * 0.17, r.shoulderZ - L * 0.52], elbow: [-0.3, s, -0.8], fingers: [0.9, -s * 0.1, 0.1], palm: [0, -s, 0.3], curl: 0.2 }); }
export const stand: Motion = (p, m) => { standing(p, m); if (m.carry === 'tray') carryTray(p, m); if (m.carry === 'box') carryBox(p, m); alive(p, m); return 0; };

// ---------------------------------------------------------------- sitting
interface Seat { k: number; hz: number }
function seated(p: Pose, m: Moment, back = 0.08, feet = 0, splay = 0.12): Seat {
  p.fill(0);
  const r = m.rest, k = scale(m), seat = (m.seat ?? 0.46) / m.size, hz = seat + 0.112 * k, joint = hz - 0.04 * k;
  p[P.HIP] = -0.02 * k; p[P.HIP + 2] = hz - r.hip; p[P.HIP_R] = -back - 0.10; p[P.SPINE] = back * 0.6 + 0.10; p[P.CHEST] = 0.03; p[P.NECK] = back * 0.6 + 0.02;
  // A seated thigh can slope down a little. On a high seat shorter legs still dangle.
  const dangle = joint - r.ankle > r.shin + 0.28 * r.thigh;
  for (const s of [1, -1]) {
    const d = dice(m.seed, 40 + s), y = s * (splay + 0.03 * d) * k;
    if (dangle) { const sw = 0.10 * Math.sin(m.t * (1.6 + d) + s) * (0.4 + 0.6 * Math.max(0, wander(m.t * 0.2, m.seed + s))); foot(p, s, r.thigh * 0.98 + sw * r.shin, y, joint - r.shin * 0.97 + Math.abs(sw) * 0.02, [1, s * 0.1, 0.5], s * 0.12, 0.25 + sw); }
    else {
      const x = (0.40 + 0.07 * (d - 0.5) - feet * 0.12) * k;
      const tap = dice(m.seed, 44) > 0.7 && s > 0 ? Math.max(0, Math.sin(m.t * 9)) * 0.12 * smooth(0.1, 0.4, wander(m.t * 0.1, m.seed)) : 0;
      foot(p, s, x, y * 1.05, r.ankle + 0.09 * k * Math.sin(tap), [1, s * 0.28, 0.8], s * 0.22, -tap);
    }
  }
  return { k, hz };
}
const onLap = (m: Moment, k: number, hz: number, s: number): Hand => ({ at: [0.27 * k, s * 0.115 * k, hz + 0.075 * k], elbow: [-0.6, s, -0.2], fingers: [1, -s * 0.35, -0.22], palm: [0, 0, -1], curl: 0.32, thumb: 0.2 });
const onTable = (m: Moment, k: number, s: number, out = 0.10, wide = 0.17): Hand => ({ at: [(m.edge ?? 0.30) / m.size + out * k - 0.02, s * wide * k, (m.table ?? 0.75) / m.size + 0.032 * k], elbow: [-0.4, s, -0.35], fingers: [0.92, -s * 0.42, -0.06], palm: [0, 0, -1], curl: 0.30, thumb: 0.2 });
const mouth = (p: Pose, m: Moment): V3 => { const r = m.rest; const z = r.eye - r.hip; const lean = p[P.HIP_R] + p[P.SPINE] + p[P.CHEST]; return [p[P.HIP] + Math.sin(lean) * z * 0.72 + 0.115 * r.headSize, 0, r.hip + p[P.HIP + 2] + Math.cos(lean) * z - 0.075 * r.headSize]; };
/** Hands of someone who tells a story. */
function gestures(p: Pose, m: Moment, k: number, base: V3, amount: number): void {
  const g = beat(m.t, 2.6, m.seed + 60);
  for (const s of [1, -1]) {
    const on = dice(g.n, m.seed, 61 + s) > 0.45 ? 1 : 0.25, a = bump(0, 0.22, 0.65, 1, g.f) * on * amount, w = Math.sin(m.t * (4 + dice(g.n, 4) * 3)) * 0.03;
    handTo(p, s, { at: [base[0] + 0.05 * dice(g.n, s, 1), s * (0.17 + 0.09 * dice(g.n, s, 2)) * k, base[2] + (0.12 + 0.12 * dice(g.n, s, 3)) * k + w], elbow: [-0.4, s, -0.7], fingers: [0.8, -s * 0.2, 0.55 + w * 6], palm: [-0.15, -s * 0.55, 0.65], curl: 0.18, thumb: 0.05 }, a);
  }
}

export const sit: Motion = (p, m) => { const { k, hz } = seated(p, m); for (const s of [1, -1]) hand(p, s, m.table ? onTable(m, k, s, 0.09, 0.15) : onLap(m, k, hz, s)); if (m.talking) gestures(p, m, k, m.table ? [0.42 * k, 0, (m.table) / m.size] : [0.33 * k, 0, hz + 0.05], 0.9); alive(p, m); return 0; };
/** Leaning on the table on both elbows. */
export const lean: Motion = (p, m) => {
  const { k } = seated(p, m, -0.16, 1); p[P.CHEST] += 0.10; p[P.NECK] -= 0.12;
  const T = (m.table ?? 0.75) / m.size, E = (m.edge ?? 0.3) / m.size;
  hand(p, 1, { at: [E + 0.16 * k, 0.05, T + 0.045 * k], elbow: [-0.5, 1, -0.3], fingers: [0.35, -0.9, 0], palm: [0, 0, -1], curl: 0.35 });
  hand(p, -1, { at: [E + 0.19 * k, -0.04, T + 0.075 * k], elbow: [-0.5, -1, -0.3], fingers: [0.35, 0.9, 0], palm: [0, 0, -1], curl: 0.4 });
  if (m.talking) gestures(p, m, k, [E + 0.14, 0, T], 0.8); alive(p, m); return 0;
};
/** Sips of tea: returns 1 while the glass is in his hand. */
export const tea: Motion = (p, m) => {
  const { k, hz } = seated(p, m), T = (m.table ?? 0.75) / m.size, c = m.thing ?? [0.47, -0.16, T], g = beat(m.t, 9.5, m.seed + 70), f = g.f * 9.5;
  hand(p, 1, m.table ? onTable(m, k, 1, 0.08, 0.16) : onLap(m, k, hz, 1)); hand(p, -1, m.table ? onTable(m, k, -1, 0.04, 0.24) : onLap(m, k, hz, -1));
  if (m.talking) gestures(p, m, k, [0.42 * k, 0, T], f > 4.6 ? 0.8 : 0);
  const hold: Hand = { at: [c[0] - 0.105, c[1] - 0.045, c[2] + 0.062], elbow: [-0.5, -1, -0.5], fingers: [0.88, 0.42, -0.10], palm: [-0.35, 0.93, 0.05], curl: 0.60, thumb: 0.45 };
  const sip = smooth(1.0, 1.9, f) * (1 - smooth(2.9, 3.7, f)), M = mouth(p, m);
  handTo(p, -1, hold, smooth(0.1, 0.8, f) * (1 - smooth(3.9, 4.6, f)));
  handTo(p, -1, { at: [M[0] + 0.030, M[1] - 0.105, M[2] - 0.100], elbow: [-0.1, -1, -0.85], fingers: [-0.05, 0.62, 0.78], palm: [-0.72, 0.55, -0.40], curl: 0.60, thumb: 0.45 }, sip);
  p[P.HEAD] += -0.16 * smooth(1.8, 2.2, f) * (1 - smooth(2.7, 3.1, f)); alive(p, m);
  if (sip > 0.5) p[P.JAW] = 0;
  return f > 0.8 && f < 3.9 ? 1 : 0;
};
/** Tiles or cards: draws one from the middle, thinks, throws one out. */
export const okey: Motion = (p, m) => {
  const { k } = seated(p, m, -0.10, 0.6), T = (m.table ?? 0.75) / m.size, E = (m.edge ?? 0.3) / m.size, g = beat(m.t, 7, m.seed + 80), f = g.f * 7;
  p[P.CHEST] += 0.08;
  const rack = (s: number): Hand => ({ at: [E + 0.03 * k, s * 0.17 * k, T + 0.045 * k], elbow: [-0.4, s, -0.4], fingers: [0.75, -s * 0.62, 0.12], palm: [0.25, -s * 0.2, -0.9], curl: 0.42, thumb: 0.35 });
  hand(p, 1, rack(1)); hand(p, -1, rack(-1));
  const s = dice(m.seed, 81) > 0.2 ? -1 : 1, mid: Hand = { at: [E + 0.24 * k, s * (0.02 + 0.08 * dice(g.n, m.seed, 4)), T + 0.075 * k], elbow: [-0.4, s, -0.2], fingers: [0.92, -s * 0.15, -0.38], palm: [-0.2, -s * 0.15, -0.95], curl: 0.42, thumb: 0.5 };
  handTo(p, s, mid, bump(0.2, 0.9, 1.2, 1.9, f)); handTo(p, s, { ...mid, at: [E + 0.15 * k, s * 0.27 * k, T + 0.07 * k] }, bump(4.0, 4.7, 5.0, 5.7, f));
  const own = m.look; m.look = f > 1.8 && f < 4.4 ? [0, -0.75] : own ? [own[0], own[1] - 0.3] : [0, -0.5]; alive(p, m); m.look = own;
  return (f > 0.95 && f < 1.9) || (f > 3.9 && f < 4.9) ? 1 : 0;
};
export const paper: Motion = (p, m) => {
  const { k, hz } = seated(p, m, 0.12), z = Math.max(hz + 0.30 * k, ((m.table ?? 0) + 0.10) / m.size), turnT = beat(m.t, 16, m.seed + 90), q = bump(0, 0.05, 0.06, 0.12, turnT.f);
  for (const s of [1, -1]) hand(p, s, { at: [(0.36 - (s < 0 ? q * 0.08 : 0)) * k, s * (0.205 - (s < 0 ? q * 0.12 : 0)) * k, z + (s < 0 ? q * 0.07 : 0)], elbow: [-0.3, s, -0.8], fingers: [0.62, -s * 0.10, 0.78], palm: [0.1, -s, 0.1], curl: 0.62, thumb: 0.55 });
  const own = m.look; m.look = [Math.sin(m.t * 0.7 + m.seed) * 0.16, -0.42]; alive(p, m); m.look = own; return 1;
};
export const phone: Motion = (p, m) => {
  const st = m.seat === undefined; let k = scale(m), z: number;
  if (st) { standing(p, m); z = m.rest.shoulderZ - 0.22 * k; } else { const q = seated(p, m, 0.06); k = q.k; z = q.hz + 0.27 * k; hand(p, 1, m.table ? onTable(m, k, 1) : onLap(m, k, q.hz, 1)); }
  hand(p, -1, { at: [0.27 * k, -0.075 * k, z], elbow: [-0.4, -0.7, -1], fingers: [0.62, 0.32, 0.72], palm: [-0.72, 0.15, 0.62], curl: 0.42, thumb: 0.25 + 0.2 * Math.max(0, Math.sin(m.t * 5)) });
  const own = m.look; m.look = [-0.10, -0.62]; alive(p, m); m.look = own; return 1;
};
export const laptop: Motion = (p, m) => {
  const { k } = seated(p, m, -0.04, 0.4), T = (m.table ?? 0.75) / m.size, E = (m.edge ?? 0.3) / m.size, on = beat(m.t, 5, m.seed).f < 0.7 ? 1 : 0;
  for (const s of [1, -1]) hand(p, s, { at: [E + 0.06 * k, s * 0.085 * k, T + 0.052 * k + on * 0.004 * Math.sin(m.t * 21 + s)], elbow: [-0.5, s, -0.5], fingers: [0.95, -s * 0.12, -0.05], palm: [0, 0, -1], curl: 0.36 + on * 0.12 * Math.sin(m.t * 23 + s * 2), thumb: 0.2 });
  const own = m.look; m.look = [0, -0.34]; alive(p, m); m.look = own; return on;
};
export const write: Motion = (p, m) => {
  const { k } = seated(p, m, -0.20, 0.7), T = (m.table ?? 0.75) / m.size, E = (m.edge ?? 0.3) / m.size, a = m.t * 7;
  p[P.CHEST] += 0.14; p[P.NECK] += 0.10;
  hand(p, 1, { at: [E + 0.10 * k, 0.12 * k, T + 0.03 * k], elbow: [-0.3, 1, -0.2], fingers: [0.55, -0.83, 0], palm: [0, 0, -1], curl: 0.2 });
  hand(p, -1, { at: [E + 0.09 * k + 0.006 * Math.sin(a), -(0.04 + 0.05 * ((m.t * 0.13) % 1)) * k, T + 0.04 * k + 0.004 * Math.cos(a * 1.3)], elbow: [-0.4, -1, -0.3], fingers: [0.80, 0.50, -0.30], palm: [-0.25, 0.70, -0.66], curl: 0.66, thumb: 0.6 });
  const own = m.look; m.look = [-0.05, -0.62]; alive(p, m); m.look = own; return 1;
};
/** A meal: from the plate to the mouth. */
export const eat: Motion = (p, m) => {
  const { k } = seated(p, m, -0.08, 0.5), T = (m.table ?? 0.75) / m.size, E = (m.edge ?? 0.3) / m.size, g = beat(m.t, 4.6, m.seed + 100), f = g.f, M = mouth(p, m);
  hand(p, 1, onTable(m, k, 1, 0.05, 0.19)); hand(p, -1, { at: [E + 0.03 * k, -0.13 * k, T + 0.075 * k], elbow: [-0.3, -1, -0.5], fingers: [0.72, 0.52, -0.45], palm: [-0.3, 0.6, -0.7], curl: 0.62, thumb: 0.6 });
  handTo(p, -1, { at: [M[0] + 0.105, M[1] - 0.10, M[2] - 0.085], elbow: [0, -1, -0.8], fingers: [-0.45, 0.72, 0.42], palm: [-0.55, 0.05, -0.80], curl: 0.62, thumb: 0.6 }, bump(0.12, 0.34, 0.44, 0.62, f));
  p[P.CHEST] += 0.07 * bump(0.12, 0.34, 0.44, 0.62, f); const own = m.look; m.look = [own?.[0] ?? 0, (own?.[1] ?? 0) - 0.42 * (1 - bump(0.55, 0.65, 0.9, 1, f))]; alive(p, m); m.look = own;
  if (!m.talking) p[P.JAW] = f > 0.45 ? 0.16 * (0.5 + 0.5 * Math.sin(m.t * 9)) : 0.55 * bump(0.26, 0.34, 0.40, 0.46, f); return 1;
};
/** Sunk into a sofa, one leg over the other for some. */
export const sofa: Motion = (p, m) => {
  const { k, hz } = seated(p, m, 0.30, 0, 0.13); p[P.HIP] = -0.02 * k; p[P.NECK] += 0.10;
  if (dice(m.seed, 101) > 0.55 && m.rest.shin > 0.33) { const r = m.rest; foot(p, -1, 0.40 * k, -0.06 * k, r.ankle, [1, -0.1, 0.9], -0.1); foot(p, 1, 0.52 * k, -0.17 * k, r.ankle + 0.19 * k + 0.01 * Math.sin(m.t * 1.3), [0.55, 0.10, 1], -0.35, 0.18); }
  const a = dice(m.seed, 102);
  hand(p, 1, a > 0.5 ? { at: [0.08 * k, 0.34 * k, hz + 0.18 * k], elbow: [-0.6, 0.9, -0.2], fingers: [0.95, 0.10, -0.12], palm: [0, 0, -1], curl: 0.3 } : onLap(m, k, hz, 1)); hand(p, -1, onLap(m, k, hz, -1));
  if (m.talking) gestures(p, m, k, [0.26 * k, 0, hz + 0.05], 0.7); alive(p, m); return 0;
};
export const laugh: Motion = (p, m) => { const { k, hz } = seated(p, m, 0.14 + 0.05 * Math.sin(m.t * 1.7)); for (const s of [1, -1]) hand(p, s, onLap(m, k, hz, s)); const b = Math.abs(Math.sin(m.t * 9)) * 0.03; p[P.CHEST] += b * 1.6; p[P.HEAD] -= 0.12 - b; alive(p, m); p[P.JAW] = 0.65 + 0.2 * Math.sin(m.t * 18); p[P.SMILE] = 1; return 0; };
export const clapping: Motion = (p, m) => { const st = m.seat === undefined; let k = scale(m), z: number; if (st) { standing(p, m); z = m.rest.shoulderZ - 0.20 * k; } else { const q = seated(p, m, -0.02); k = q.k; z = q.hz + 0.30 * k; } const c = Math.max(0, Math.sin(m.t * 13)) * 0.09; hand(p, 1, { at: [0.26 * k, 0.045 + c, z], elbow: [-0.4, 1, -0.6], fingers: [0.75, -0.1, 0.65], palm: [0, -1, 0], curl: 0.1 }); hand(p, -1, { at: [0.26 * k, -0.045 - c * 0.6, z], elbow: [-0.4, -1, -0.6], fingers: [0.75, 0.1, 0.65], palm: [0, 1, 0], curl: 0.1 }); alive(p, m); p[P.SMILE] = 1; p[P.JAW] = 0.3; return 0; };

// ---------------------------------------------------------------- on the floor, in bed
/** Cross-legged on the carpet with something to play with. */
export const floorPlay: Motion = (p, m) => {
  p.fill(0); const r = m.rest, k = scale(m), hz = 0.115 * k; p[P.HIP + 2] = hz - r.hip; p[P.HIP_R] = 0.10; p[P.SPINE] = 0.16; p[P.CHEST] = 0.14;
  foot(p, 1, 0.20 * k, -0.10 * k, 0.055 * k, [0.55, 1, 0.12], -1.0, 0.5); foot(p, -1, 0.31 * k, 0.09 * k, 0.055 * k, [0.55, -1, 0.12], 1.0, 0.5);
  const g = beat(m.t, 3.1, m.seed), a = m.t * 1.6 + m.seed;
  for (const s of [1, -1]) { const act = dice(g.n, s, m.seed) > 0.35 ? 1 : 0.2; hand(p, s, { at: [(0.36 + 0.05 * Math.sin(a + s) * act) * k, s * (0.10 + 0.07 * act * Math.abs(Math.sin(a * 0.7 + s))) * k, (0.09 + 0.10 * act * bump(0, 0.3, 0.6, 1, g.f)) * k], elbow: [-0.4, s, 0.1], fingers: [0.8, -s * 0.25, -0.55], palm: [0.1, -s * 0.6, -0.7], curl: 0.42, thumb: 0.4 }); }
  const own = m.look; m.look = own ?? [0.1 * Math.sin(m.t), -0.7]; alive(p, m); m.look = own; p[P.SMILE] = 0.4; return 1;
};
/** On the belly in front of the television, chin in the hands, feet in the air. */
export const lieTV: Motion = (p, m) => {
  p.fill(0); const r = m.rest, k = scale(m); p[P.HIP + 2] = 0.105 * k - r.hip; p[P.HIP] = -0.32 * k; p[P.HIP_R] = 1.50; p[P.SPINE] = -0.30; p[P.CHEST] = -0.42; p[P.NECK] = -0.36; p[P.HEAD] = -0.36;
  for (const s of [1, -1]) { const u = 0.5 + 0.5 * Math.sin(m.t * 2.1 + (s > 0 ? 0 : 1.9)), th = r.thigh, a = lerp(0.35, 1.75, u); foot(p, s, -0.36 * k - th * 0.97 + Math.cos(Math.PI - a) * -r.shin * -1, s * 0.07 * k, 0.09 * k + Math.sin(a) * r.shin * 0.96, [0, 0, -1], 0, 1.4 + a, 0); }
  for (const s of [1, -1]) hand(p, s, { at: [0.30 * k, s * 0.055 * k, 0.215 * k], elbow: [0.5, s * 0.8, -1], fingers: [-0.15, s * 0.15, 1], palm: [-0.6, -s * 0.5, 0.3], curl: 0.35 }); alive(p, m); return 0;
};
/** Asleep on his back; the root lies along the bed. */
export const sleep: Motion = (p, m) => {
  p.fill(0); const r = m.rest, k = scale(m), h = (m.seat ?? 0.45) / m.size + 0.12 * k; p[P.HIP + 2] = h - r.hip; p[P.HIP_R] = -1.5708; p[P.NECK] = 0.18;
  for (const s of [1, -1]) foot(p, s, (r.thigh + r.shin) * 0.985, s * 0.10 * k, h - 0.02, [0, s * 0.3, 1], s * 0.3, -1.25);
  hand(p, 1, { at: [-0.20 * k, 0.03, h + 0.13 * k + 0.008 * Math.sin(m.t * 1.3)], elbow: [0.2, 1, -0.3], fingers: [0.2, -0.95, 0.05], palm: [0, 0, -1], curl: 0.35 }); hand(p, -1, { at: [0.02 * k, -0.27 * k, h - 0.02], elbow: [0, -1, 0], fingers: [1, 0, 0], palm: [0, 0, -1], curl: 0.4 });
  p[P.CHEST] = -0.012 * Math.sin(m.t * 1.3); p[P.BLINK] = 1; p[P.HEAD + 2] = (dice(m.seed, 7) - 0.5) * 0.8; return 0;
};

// ---------------------------------------------------------------- on his feet
export const talkStand: Motion = (p, m) => { standing(p, m); const k = scale(m); if (m.talking) gestures(p, m, k, [0.24 * k, 0, m.rest.shoulderZ - 0.40 * k], 1); alive(p, m); return 0; };
export const armsCrossed: Motion = (p, m) => { standing(p, m); const k = scale(m), z = m.rest.shoulderZ - 0.27 * k; hand(p, 1, { at: [0.215 * k, -0.075 * k, z], elbow: [0.35, 1, -0.7], fingers: [-0.15, -1, 0.1], palm: [-1, 0.1, 0], curl: 0.4 }); hand(p, -1, { at: [0.235 * k, 0.065 * k, z + 0.045 * k], elbow: [0.35, -1, -0.7], fingers: [-0.25, 1, 0.12], palm: [-1, -0.1, 0], curl: 0.4 }); alive(p, m); return 0; };
export const behindBack: Motion = (p, m) => { standing(p, m); const k = scale(m), z = m.rest.hip + 0.03 * k; hand(p, 1, { at: [-0.17 * k, -0.02 * k, z], elbow: [-0.6, 1, 0], fingers: [0.1, -0.8, -0.6], palm: [-1, 0, 0], curl: 0.4 }); hand(p, -1, { at: [-0.185 * k, 0.03 * k, z - 0.03 * k], elbow: [-0.6, -1, 0], fingers: [0.1, 0.7, -0.7], palm: [-1, 0, 0], curl: 0.5 }); p[P.CHEST] -= 0.04; alive(p, m); return 0; };
/** Takes something down, looks at it, puts it back or keeps it. */
export const browse: Motion = (p, m) => {
  standing(p, m); const k = scale(m), g = beat(m.t, 6.5, m.seed + 110), f = g.f, c = m.thing ?? [0.55, -0.05, 1.2 / m.size], r = m.rest, z = clamp(c[2] + (dice(g.n, m.seed, 1) - 0.5) * 0.5, 0.55, r.shoulderZ + 0.25), y = (dice(g.n, m.seed, 2) - 0.5) * 0.5;
  const s = y > 0 ? 1 : -1, reach = bump(0.04, 0.16, 0.22, 0.34, f), hold = bump(0.22, 0.34, 0.80, 0.94, f); p[P.SPINE] += 0.10 * reach + (z < 0.9 ? 0.25 * reach : 0);
  handTo(p, s, { at: [Math.min(c[0] - 0.13, r.upper + r.fore), y, z], elbow: [-0.3, s, -0.7], fingers: [1, -s * 0.1, 0.05], palm: [0, -s, 0], curl: 0.35, thumb: 0.2 }, reach);
  handTo(p, s, { at: [0.29 * k, s * 0.07 * k, r.shoulderZ - 0.20 * k], elbow: [-0.3, s, -0.9], fingers: [0.60, -s * 0.45, 0.55], palm: [-0.55, -s * 0.5, 0.6], curl: 0.42, thumb: 0.3 }, hold); handTo(p, -s, { at: [0.27 * k, -s * 0.10 * k, r.shoulderZ - 0.27 * k], elbow: [-0.3, -s, -0.9], fingers: [0.7, s * 0.5, 0.2], palm: [0, 0, 1], curl: 0.3 }, hold * 0.9);
  const own = m.look; m.look = hold > 0.5 ? [0, -0.55] : [y * 1.2, (z - r.eye) * 0.9]; alive(p, m); m.look = own; return f > 0.19 && f < 0.92 ? s : 0;
};
/** Behind a counter: at the till, wrapping, waiting. */
export const counter: Motion = (p, m) => {
  standing(p, m); const k = scale(m), T = (m.table ?? 0.95) / m.size, E = (m.edge ?? 0.22) / m.size, g = beat(m.t, 5, m.seed + 120), busy = dice(g.n, m.seed, 5);
  for (const s of [1, -1]) hand(p, s, { at: [E + 0.10 * k, s * 0.24 * k, T + 0.04 * k], elbow: [-0.7, s, 0], fingers: [0.9, -s * 0.35, -0.05], palm: [0, 0, -1], curl: 0.2 });
  if (busy > 0.45) for (const s of [1, -1]) handTo(p, s, { at: [E + (0.16 + 0.05 * Math.sin(m.t * 3.1 + s)) * k, s * (0.10 + 0.05 * Math.sin(m.t * 2.3 + s * 2)) * k, T + (0.08 + 0.03 * Math.sin(m.t * 4 + s)) * k], elbow: [-0.6, s, -0.3], fingers: [0.85, -s * 0.3, -0.35], palm: [0, -s * 0.4, -0.8], curl: 0.45 }, bump(0, 0.12, 0.88, 1, g.f));
  p[P.SPINE] += 0.07; const own = m.look; if (busy > 0.45 && !m.talking) m.look = [0, -0.55]; alive(p, m); m.look = own; return 0;
};
/** Wiping, kneading, washing up: circles over something at table height. */
export const wipe: Motion = (p, m) => {
  standing(p, m); const k = scale(m), T = (m.table ?? 0.76) / m.size, E = (m.edge ?? 0.25) / m.size, a = m.t * 3.4, low = clamp((m.rest.shoulderZ - 0.45 - T) * 0.9, 0, 0.5); p[P.HIP_R] += low * 0.6; p[P.SPINE] += low * 0.5; p[P.HIP] -= low * 0.18;
  hand(p, -1, { at: [E + (0.18 + 0.09 * Math.cos(a)) * k, (-0.06 + 0.13 * Math.sin(a)) * k, T + 0.035 * k], elbow: [-0.6, -1, 0.1], fingers: [0.95, 0.15, -0.1], palm: [0, 0, -1], curl: 0.15 }); hand(p, 1, { at: [E + 0.03 * k, 0.24 * k, T + 0.035 * k], elbow: [-0.6, 1, 0.1], fingers: [0.9, -0.3, 0], palm: [0, 0, -1], curl: 0.2 });
  const own = m.look; m.look = [0, -0.6]; alive(p, m); m.look = own; return 1;
};
/** Stirring a pot. */
export const cook: Motion = (p, m) => {
  standing(p, m); const k = scale(m), T = (m.table ?? 0.92) / m.size, E = (m.edge ?? 0.22) / m.size, a = m.t * 3.1; hand(p, -1, { at: [E + (0.17 + 0.045 * Math.cos(a)) * k, (-0.05 + 0.045 * Math.sin(a)) * k, T + 0.27 * k], elbow: [-0.4, -1, -0.5], fingers: [0.75, 0.35, -0.5], palm: [-0.2, 0.5, -0.8], curl: 0.75, thumb: 0.7 }); hand(p, 1, { at: [E + 0.05 * k, 0.19 * k, T + 0.10 * k], elbow: [-0.6, 1, -0.2], fingers: [0.9, -0.4, 0], palm: [0, -0.3, -0.9], curl: 0.5 });
  const own = m.look; if (!m.talking) m.look = [-0.05, -0.55]; alive(p, m); m.look = own; return 1;
};
/** Calls out what he sells. */
export const callOut: Motion = (p, m) => { standing(p, m); const k = scale(m), r = m.rest, g = beat(m.t, 5.5, m.seed + 130), a = bump(0, 0.12, 0.55, 0.68, g.f); if (dice(g.n, 3) > 0.5) handTo(p, 1, { at: [0.10 * k, 0.12 * k, r.eye - 0.13], elbow: [0.1, 1, -0.6], fingers: [0.15, -0.55, 0.85], palm: [0.7, -0.6, 0], curl: 0.15 }, a); else handTo(p, -1, { at: [0.42 * k, -0.30 * k, r.shoulderZ - 0.12 * k], elbow: [-0.2, -1, -0.8], fingers: [0.9, -0.25, 0.3], palm: [0.1, 0.3, 0.95], curl: 0.05 }, a); alive(p, m); p[P.JAW] = a * (0.6 + 0.4 * Math.sin(m.t * 11)); p[P.HEAD] -= a * 0.1; return a > 0.5 ? 1 : 0; };
/** Hands something over the counter or takes it. */
export const hand2: Motion = (p, m) => { standing(p, m); const k = scale(m), f = clamp(m.t / 1.6), a = bump(0, 0.35, 0.65, 1, f); handTo(p, -1, { at: [0.50 * k, -0.05 * k, m.rest.shoulderZ - 0.24 * k], elbow: [-0.3, -1, -0.8], fingers: [0.95, 0.1, 0.1], palm: [0, 0.35, 0.9], curl: 0.35 }, a); alive(p, m); return a; };
export const wave: Motion = (p, m) => { if (m.seat === undefined) standing(p, m); else sit(p, m); const r = m.rest, k = scale(m), top = r.shoulderZ + p[P.HIP + 2]; const a = bump(0, 0.2, 0.75, 1, clamp(m.t / 1.8)); handTo(p, -1, { at: [0.17 * k, (-0.30 + 0.05 * Math.sin(m.t * 11)) * k, top + 0.16 * k], elbow: [-0.1, -1, -0.7], fingers: [0.05, 0.12 * Math.sin(m.t * 11), 1], palm: [1, 0.1, 0], curl: 0.08, thumb: 0 }, a); alive(p, m); p[P.SMILE] = 1; return 0; };
/** Right hand on the heart, a little bow: a quiet greeting. */
export const salute: Motion = (p, m) => { if (m.seat === undefined) standing(p, m); else sit(p, m); const k = scale(m), r = m.rest, a = bump(0, 0.22, 0.7, 1, clamp(m.t / 1.9)); handTo(p, -1, { at: [0.165 * k, 0.03 * k, r.shoulderZ + p[P.HIP + 2] - 0.17 * k], elbow: [-0.1, -1, -0.5], fingers: [0, 0.95, 0.25], palm: [-1, 0, 0], curl: 0.12 }, a); alive(p, m); p[P.CHEST] += a * 0.12; p[P.HEAD] += a * 0.12; p[P.SMILE] = 0.7; return 0; };

// ---------------------------------------------------------------- ball games
/** Bounces the ball beside him; returns its height between floor and hand, 0..1. */
export const dribble: Motion = (p, m) => {
  const v = m.speed ?? 0; if (v > 0.3) walk(p, m); else { standing(p, m); const k = scale(m); p[P.HIP + 2] -= 0.09 * k; p[P.HIP_R] += 0.16; p[P.SPINE] += 0.10; foot(p, 1, 0.10 * k, 0.17 * k, m.rest.ankle, [1, 0.2, 0], 0.2); foot(p, -1, -0.10 * k, -0.17 * k, m.rest.ankle, [1, -0.2, 0], -0.3); }
  const k = scale(m), u = (m.t * 1.75) % 1, h = Math.abs(2 * u - 1); // 1 at the hand, 0 at the floor
  hand(p, -1, { at: [0.30 * k, -0.27 * k, m.rest.hip - 0.04 * k + (0.16 * smooth(0.35, 1, h)) * k], elbow: [-0.6, -1, 0.1], fingers: [0.95, 0.05, -0.15 - 0.5 * (1 - h)], palm: [0, 0, -1], curl: 0.12, thumb: 0 });
  return 1 - Math.pow(1 - h, 2);
};
/** Lifts, bends, shoots. m.t runs 0..1.6 s; returns 1 while the ball is in his hands. */
export const shoot: Motion = (p, m) => {
  standing(p, m); const k = scale(m), r = m.rest, f = m.t, down = bump(0.15, 0.55, 0.62, 0.86, f), jump = bump(0.70, 0.95, 1.0, 1.35, f), up = smooth(0.45, 0.90, f), rel = smooth(0.86, 1.02, f), end = smooth(1.35, 1.6, f);
  p[P.HIP + 2] += (-0.17 * down + 0.22 * jump) * k; p[P.HIP_R] += 0.22 * down; p[P.SPINE] += 0.12 * down - 0.06 * jump;
  for (const s of [1, -1]) foot(p, s, s * 0.05 * k, s * 0.12 * k, r.ankle + 0.22 * jump * k, [1, s * 0.15, 0], s * 0.1, 0.7 * jump, 0);
  const z = r.shoulderZ + lerp(-0.30, 0.36, up) * k + (-0.17 * down + 0.22 * jump) * k;
  handTo(p, -1, { at: [lerp(0.30, 0.24, up) * k + rel * 0.10, -0.07 * k, z + rel * 0.06], elbow: [0.6, -0.5, -1], fingers: rel > 0.5 ? [0.85, 0, -0.35] : [0.05, 0.05, 1], palm: rel > 0.5 ? [-0.3, 0, -0.9] : [0.75, 0.25, 0.55], curl: 0.15, thumb: 0 }, 1 - end);
  handTo(p, 1, { at: [lerp(0.32, 0.26, up) * k, (0.10 + 0.08 * rel) * k, z - 0.05 - rel * 0.08], elbow: [0.5, 1, -0.8], fingers: [0.2, -0.15, 1], palm: [0.1, -1, 0], curl: 0.2 }, 1 - end);
  const own = m.look; m.look = [0, 0.4]; alive(p, m); m.look = own; return f < 0.92 ? 1 : 0;
};
export const guard: Motion = (p, m) => { standing(p, m); const k = scale(m), a = m.t * 5; p[P.HIP + 2] -= 0.12 * k; p[P.HIP_R] += 0.22; p[P.SPINE] += 0.05; p[P.HIP + 1] = 0.04 * Math.sin(a * 0.6); for (const s of [1, -1]) { foot(p, s, 0.03 * k, s * 0.24 * k, m.rest.ankle + Math.max(0, Math.sin(a + (s > 0 ? 0 : Math.PI))) * 0.03, [1, s * 0.4, 0], s * 0.35); hand(p, s, { at: [0.30 * k, s * 0.46 * k, m.rest.shoulderZ + (-0.18 + 0.10 * Math.sin(m.t * 3 + s * 2)) * k], elbow: [-0.3, s, -0.6], fingers: [0.35, s * 0.5, 0.8], palm: [1, 0, 0.1], curl: 0.1 }); } alive(p, m); return 0; };
/** Swings the right leg through the ball at 0.45 s. */
export const kick: Motion = (p, m) => { standing(p, m); const k = scale(m), r = m.rest, f = m.t, b = bump(0, 0.28, 0.32, 0.45, f), g = bump(0.38, 0.55, 0.62, 1.0, f); p[P.HIP + 2] -= 0.05 * k; p[P.HIP_R] -= 0.16 * g; p[P.HIP_R + 2] = -0.25 * b + 0.3 * g; p[P.SPINE] += 0.16 * g; foot(p, 1, 0.02, 0.09 * k, r.ankle, [1, 0.1, 0]); foot(p, -1, (-0.05 - 0.42 * b + 0.55 * g) * k, -0.10 * k, r.ankle + (0.24 * b + 0.26 * g + 0.02) * k, [1, -0.1, 0.1], -0.1, 0.9 * b + 0.5 * g); handTo(p, 1, { ...hanging(m, 1), at: [0.18 * k, 0.45 * k, r.shoulderZ - 0.28 * k], elbow: [-0.5, 1, 0] }, b + g); handTo(p, -1, { ...hanging(m, -1), at: [-0.22 * k, -0.40 * k, r.shoulderZ - 0.33 * k], elbow: [-0.8, -1, 0.2] }, g); alive(p, m); return f < 0.47 ? 1 : 0; };
export const cheer: Motion = (p, m) => { standing(p, m); const k = scale(m), r = m.rest, j = Math.max(0, Math.sin(m.t * 6.5)) * 0.12 * k; p[P.HIP + 2] += j; for (const s of [1, -1]) { foot(p, s, 0, s * 0.11 * k, r.ankle + j, [1, 0, 0], s * 0.1, j > 0.02 ? 0.5 : 0); hand(p, s, { at: [0.08 * k, s * 0.30 * k, r.shoulderZ + 0.38 * k + j], elbow: [0, s, 0.2], fingers: [0, s * 0.1, 1], palm: [1, 0, 0], curl: 0.85, thumb: 0.8 }); } alive(p, m); p[P.JAW] = 0.8; p[P.SMILE] = 1; return 0; };

// ---------------------------------------------------------------- live RTS combat, mounts & death
function combatStance(p: Pose, m: Moment, crouch = 0.08): number {
  p.fill(0);
  const r = m.rest, k = scale(m);
  p[P.HIP + 2] = -crouch * k;
  p[P.HIP_R] = 0.10;
  p[P.SPINE] = 0.08;
  p[P.CHEST] = 0.05;
  foot(p, 1, 0.22 * k, 0.16 * k, r.ankle, [1, 0.18, 0], 0.18);
  foot(p, -1, -0.22 * k, -0.17 * k, r.ankle, [1, -0.18, 0], -0.32);
  return k;
}

function shieldGuard(p: Pose, m: Moment, k: number, raise = 0): void {
  const z = m.rest.shoulderZ - (0.20 - raise * 0.12) * k;
  hand(p, 1, {
    at: [0.34 * k, (0.20 - raise * 0.04) * k, z],
    elbow: [-0.25, 1, -0.5],
    fingers: [0.65, -0.7, 0.25],
    palm: [-0.7, -0.65, 0.1],
    curl: 0.85,
    thumb: 0.75,
  });
}

/** Sword / club / greatsword diagonal combat slash. */
export const slash: Motion = (p, m) => {
  const k = combatStance(p, m, 0.09);
  const r = m.rest;
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 1.15) % 1;
  const wind = bump(0.0, 0.20, 0.24, 0.34, f);
  const strike = bump(0.24, 0.42, 0.50, 0.78, f);
  p[P.HIP_R + 2] = -0.34 * wind + 0.38 * strike;
  p[P.CHEST + 2] = -0.28 * wind + 0.34 * strike;
  p[P.SPINE] += 0.14 * strike - 0.06 * wind;
  shieldGuard(p, m, k, 0.2 + 0.5 * strike);
  const guardH: Hand = {
    at: [0.34 * k, -0.26 * k, r.shoulderZ - 0.22 * k],
    elbow: [-0.45, -1, -0.4],
    fingers: [0.92, 0.22, 0.32],
    palm: [-0.22, 0.96, 0.06],
    curl: 0.92,
    thumb: 0.85,
  };
  hand(p, -1, guardH);
  handTo(p, -1, {
    at: [0.06 * k, -0.44 * k, r.shoulderZ + 0.34 * k],
    elbow: [-0.3, -1, -0.1],
    fingers: [0.45, 0.2, 0.86],
    palm: [-0.2, 0.95, -0.15],
    curl: 0.94,
    thumb: 0.85,
    lift: 0.45,
  }, wind);
  handTo(p, -1, {
    at: [0.54 * k, 0.14 * k, r.shoulderZ - 0.34 * k],
    elbow: [0.2, -0.9, -0.35],
    fingers: [0.92, 0.36, -0.12],
    palm: [-0.36, 0.92, 0.05],
    curl: 0.94,
    thumb: 0.85,
  }, strike);
  alive(p, m);
  p[P.JAW] = strike * 0.45;
  return strike > 0.5 ? 1 : 0;
};

/** Two-handed spear / halberd thrust. */
export const thrust: Motion = (p, m) => {
  const k = combatStance(p, m, 0.11);
  const r = m.rest;
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 1.1) % 1;
  const pull = bump(0.0, 0.22, 0.24, 0.34, f);
  const lunge = bump(0.24, 0.42, 0.52, 0.82, f);
  p[P.HIP] = (0.14 * lunge - 0.06 * pull) * k;
  p[P.HIP_R + 2] = -0.36 + 0.24 * lunge;
  p[P.CHEST + 2] = -0.18 + 0.18 * lunge;
  p[P.SPINE] += 0.16 * lunge;
  const shift = (0.34 * lunge - 0.18 * pull) * k;
  hand(p, -1, {
    at: [0.06 * k + shift, -0.26 * k, r.shoulderZ - 0.34 * k],
    elbow: [-0.8, -0.8, -0.3],
    fingers: [0.15, 0.1, -0.98],
    palm: [0.1, 0.99, 0.08],
    curl: 0.92,
    thumb: 0.85,
  });
  hand(p, 1, {
    at: [0.46 * k + shift * 0.85, 0.06 * k, r.shoulderZ - 0.24 * k],
    elbow: [-0.2, 1, -0.6],
    fingers: [0.85, -0.45, 0.2],
    palm: [-0.4, -0.85, 0.2],
    curl: 0.9,
    thumb: 0.8,
  });
  alive(p, m);
  return lunge > 0.5 ? 1 : 0;
};

/** Archer bow draw & release (bow held upright in left hand, right hand pulls string to cheek). */
export const bowDraw: Motion = (p, m) => {
  const k = combatStance(p, m, 0.06);
  const r = m.rest;
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 0.85) % 1;
  const draw = smooth(0.05, 0.48, f) * (1 - smooth(0.58, 0.72, f));
  const release = bump(0.56, 0.66, 0.72, 0.92, f);
  p[P.HIP_R + 2] = -0.58;
  p[P.CHEST + 2] = -0.38;
  // Turn head forward toward target (+0.95 rad left relative to sideways chest)
  p[P.NECK + 2] = 0.38;
  p[P.HEAD + 2] = 0.52;
  // Left bow arm locked straight toward target
  hand(p, 1, {
    at: [0.56 * k, 0.06 * k, r.shoulderZ - 0.04 * k],
    elbow: [-0.1, 1, -0.35],
    fingers: [0.98, -0.1, 0.05],
    palm: [-0.1, -0.98, 0],
    curl: 0.9,
    thumb: 0.8,
  });
  // Right string hand pulls back to cheek then snaps past ear on release
  const restR: Hand = {
    at: [0.36 * k, -0.06 * k, r.shoulderZ - 0.08 * k],
    elbow: [-0.4, -1, 0.1],
    fingers: [0.9, 0.35, 0.1],
    palm: [-0.35, 0.92, 0],
    curl: 0.75,
    thumb: 0.5,
  };
  hand(p, -1, restR);
  handTo(p, -1, {
    at: [0.06 * k, -0.14 * k, r.shoulderZ + 0.02 * k],
    elbow: [-0.95, -0.75, 0.25],
    fingers: [0.85, 0.5, 0.05],
    palm: [-0.5, 0.85, 0],
    curl: 0.85,
    thumb: 0.6,
  }, draw);
  handTo(p, -1, {
    at: [-0.08 * k, -0.24 * k, r.shoulderZ + 0.04 * k],
    elbow: [-1, -0.6, 0.2],
    fingers: [0.7, 0.6, 0.2],
    palm: [-0.5, 0.85, 0],
    curl: 0.25,
    thumb: 0.2,
  }, release);
  alive(p, m);
  return release > 0.4 ? 1 : 0;
};

/** Shouldered crossbow aim + bolt recoil kick. */
export const crossbowAim: Motion = (p, m) => {
  const k = combatStance(p, m, 0.08);
  const r = m.rest;
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 0.75) % 1;
  const kick = bump(0.08, 0.18, 0.24, 0.44, f);
  p[P.HIP_R + 2] = -0.24;
  p[P.CHEST] += -0.08 * kick;
  hand(p, -1, {
    at: [(0.22 - 0.05 * kick) * k, -0.14 * k, r.shoulderZ - (0.10 - 0.04 * kick) * k],
    elbow: [-0.55, -0.95, -0.45],
    fingers: [0.98, 0.1, 0.05 + 0.18 * kick],
    palm: [-0.1, 0.99, 0],
    curl: 0.9,
    thumb: 0.8,
  });
  hand(p, 1, {
    at: [(0.48 - 0.05 * kick) * k, 0.02 * k, r.shoulderZ - (0.11 - 0.04 * kick) * k],
    elbow: [-0.2, 0.85, -0.8],
    fingers: [0.95, -0.2, 0.1],
    palm: [0, 0, 1],
    curl: 0.65,
    thumb: 0.5,
  });
  alive(p, m);
  return kick > 0.4 ? 1 : 0;
};

/** Skirmisher overhead javelin throw. */
export const javelinThrow: Motion = (p, m) => {
  const k = combatStance(p, m, 0.08);
  const r = m.rest;
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 0.95) % 1;
  const cock = bump(0.0, 0.28, 0.34, 0.44, f);
  const hurl = bump(0.36, 0.52, 0.60, 0.88, f);
  p[P.HIP_R + 2] = -0.44 * cock + 0.36 * hurl;
  p[P.CHEST + 2] = -0.32 * cock + 0.32 * hurl;
  p[P.SPINE] += 0.16 * hurl - 0.08 * cock;
  shieldGuard(p, m, k, 0.35);
  hand(p, -1, {
    at: [0.24 * k, -0.28 * k, r.shoulderZ + 0.08 * k],
    elbow: [-0.5, -1, -0.2],
    fingers: [0.98, 0.1, 0.12],
    palm: [-0.1, 0.98, 0],
    curl: 0.9,
    thumb: 0.85,
  });
  handTo(p, -1, {
    at: [-0.14 * k, -0.34 * k, r.shoulderZ + 0.34 * k],
    elbow: [-0.6, -1, 0.2],
    fingers: [0.94, 0.12, 0.28],
    palm: [-0.1, 0.98, 0],
    curl: 0.92,
    thumb: 0.85,
    lift: 0.5,
  }, cock);
  handTo(p, -1, {
    at: [0.56 * k, -0.10 * k, r.shoulderZ + 0.10 * k],
    elbow: [0.2, -0.9, -0.2],
    fingers: [0.96, 0.18, -0.18],
    palm: [-0.18, 0.96, 0],
    curl: 0.35,
    thumb: 0.3,
  }, hurl);
  alive(p, m);
  return hurl > 0.45 ? 1 : 0;
};

/** Modern infantry shouldered rifle firing with crisp recoil kick. */
export const rifleFire: Motion = (p, m) => {
  const k = combatStance(p, m, 0.10);
  const r = m.rest;
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 1.6) % 1;
  const kick = bump(0.0, 0.12, 0.18, 0.38, f);
  p[P.HIP_R + 2] = -0.30;
  p[P.CHEST + 2] = -0.12;
  p[P.HEAD] += 0.08;
  p[P.CHEST] -= 0.05 * kick;
  hand(p, -1, {
    at: [(0.24 - 0.04 * kick) * k, -0.14 * k, r.shoulderZ - (0.09 - 0.03 * kick) * k],
    elbow: [-0.5, -0.95, -0.5],
    fingers: [0.98, 0.08, 0.04 + 0.14 * kick],
    palm: [-0.08, 0.99, 0],
    curl: 0.92,
    thumb: 0.82,
  });
  hand(p, 1, {
    at: [(0.50 - 0.04 * kick) * k, -0.02 * k, r.shoulderZ - (0.10 - 0.03 * kick) * k],
    elbow: [-0.15, 0.85, -0.85],
    fingers: [0.96, -0.15, 0.06],
    palm: [0, 0.2, 0.98],
    curl: 0.72,
    thumb: 0.6,
  });
  alive(p, m);
  return kick > 0.35 ? 1 : 0;
};

/** Heavy machine gunner crouched brace with rapid burst vibration. */
export const mgFire: Motion = (p, m) => {
  const k = combatStance(p, m, 0.22);
  const r = m.rest;
  const vib = Math.sin(m.t * 48) * 0.015;
  p[P.HIP_R] = 0.22;
  p[P.HIP_R + 2] = -0.26;
  p[P.SPINE] = 0.16;
  hand(p, -1, {
    at: [(0.26 + vib) * k, -0.16 * k, r.shoulderZ - 0.20 * k + vib * 0.5],
    elbow: [-0.55, -0.95, -0.4],
    fingers: [0.99, 0.05, 0.03],
    palm: [-0.05, 0.99, 0],
    curl: 0.92,
    thumb: 0.82,
  });
  hand(p, 1, {
    at: [(0.52 + vib) * k, 0.04 * k, r.shoulderZ - 0.20 * k],
    elbow: [-0.2, 0.9, -0.75],
    fingers: [0.96, -0.18, 0.05],
    palm: [0, 0.25, 0.95],
    curl: 0.8,
    thumb: 0.7,
  });
  alive(p, m);
  return 1;
};

/** Monk raising staff aloft while healing or converting. */
export const staffCast: Motion = (p, m) => {
  standing(p, m);
  const k = scale(m), r = m.rest, sw = Math.sin(m.t * 3.4);
  hand(p, -1, {
    at: [0.36 * k, -0.24 * k, r.shoulderZ + (0.14 + 0.05 * sw) * k],
    elbow: [-0.2, -1, -0.4],
    fingers: [0.75, 0.2, 0.6],
    palm: [-0.2, 0.95, 0.1],
    curl: 0.9,
    thumb: 0.8,
  });
  hand(p, 1, {
    at: [0.34 * k, 0.24 * k, r.shoulderZ - (0.04 - 0.04 * sw) * k],
    elbow: [-0.3, 1, -0.5],
    fingers: [0.9, -0.1, 0.35],
    palm: [0.4, -0.1, 0.9],
    curl: 0.15,
    thumb: 0.1,
  });
  alive(p, m);
  p[P.JAW] = 0.25 + 0.2 * Math.abs(sw);
  return 0;
};

/** Villager gathering / building / self-defense overhead tool swing. */
export const toolSwing: Motion = (p, m) => {
  const k = combatStance(p, m, 0.08);
  const r = m.rest;
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 1.35) % 1;
  const up = bump(0.0, 0.30, 0.36, 0.50, f);
  const chop = bump(0.42, 0.58, 0.66, 0.94, f);
  p[P.SPINE] += -0.14 * up + 0.28 * chop;
  p[P.CHEST] += -0.08 * up + 0.16 * chop;
  hand(p, -1, {
    at: [0.30 * k, -0.20 * k, r.shoulderZ - 0.22 * k],
    elbow: [-0.4, -1, -0.4],
    fingers: [0.92, 0.15, 0.35],
    palm: [-0.15, 0.98, 0],
    curl: 0.92,
    thumb: 0.85,
  });
  handTo(p, -1, {
    at: [0.14 * k, -0.22 * k, r.shoulderZ + 0.42 * k],
    elbow: [0.1, -1, 0.1],
    fingers: [0.4, 0.15, 0.9],
    palm: [-0.15, 0.98, 0],
    curl: 0.95,
    thumb: 0.85,
    lift: 0.5,
  }, up);
  handTo(p, -1, {
    at: [0.52 * k, -0.08 * k, r.shoulderZ - 0.44 * k],
    elbow: [-0.1, -1, -0.4],
    fingers: [0.82, 0.15, -0.55],
    palm: [-0.15, 0.98, 0],
    curl: 0.95,
    thumb: 0.85,
  }, chop);
  hand(p, 1, hanging(m, 1, 0.15 * chop));
  alive(p, m);
  return chop > 0.5 ? 1 : 0;
};

/** Tokatçı wide open-hand slap windup & strike. */
export const slapStrike: Motion = (p, m) => {
  const k = combatStance(p, m, 0.12);
  const r = m.rest;
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 1.15) % 1;
  const wind = bump(0.0, 0.30, 0.34, 0.44, f);
  const hit = bump(0.36, 0.50, 0.58, 0.88, f);
  p[P.HIP_R + 2] = -0.55 * wind + 0.52 * hit;
  p[P.CHEST + 2] = -0.42 * wind + 0.45 * hit;
  hand(p, 1, { at: [0.24 * k, 0.34 * k, r.shoulderZ - 0.24 * k], elbow: [-0.4, 1, -0.4], fingers: [0.8, -0.3, 0.4], palm: [0.3, -0.9, 0], curl: 0.5 });
  hand(p, -1, hanging(m, -1, 0.1));
  handTo(p, -1, {
    at: [-0.08 * k, -0.56 * k, r.shoulderZ + 0.04 * k],
    elbow: [-0.5, -1, -0.1],
    fingers: [0.2, -0.96, 0.12],
    palm: [0.95, 0.2, 0.1],
    curl: 0.05,
    thumb: 0.05,
  }, wind);
  handTo(p, -1, {
    at: [0.54 * k, 0.26 * k, r.shoulderZ + 0.02 * k],
    elbow: [0.3, -0.9, -0.2],
    fingers: [0.7, 0.7, 0.08],
    palm: [-0.7, 0.7, 0],
    curl: 0.06,
    thumb: 0.05,
  }, hit);
  alive(p, m);
  p[P.JAW] = hit * 0.75;
  return hit > 0.5 ? 1 : 0;
};

/** Seated riding base pose for cavalry & camel riders. */
function mountedBase(p: Pose, m: Moment): number {
  p.fill(0);
  const r = m.rest, k = scale(m), spd = m.speed ?? 0;
  const gallop = clamp(spd / 4.5, 0, 1);
  const bounce = gallop > 0.08 ? Math.sin(m.t * (7.5 + gallop * 5.0) + m.seed) * 0.045 * gallop : Math.sin(m.t * 1.8 + m.seed) * 0.008;
  const saddleZ = (m.mountZ ?? 1.48) / m.size;
  const hipZ = saddleZ + 0.04 * k + bounce;
  p[P.HIP] = -0.04 * k;
  p[P.HIP + 2] = hipZ - r.hip;
  p[P.HIP_R] = 0.08 + 0.16 * gallop;
  p[P.SPINE] = 0.06 + 0.12 * gallop;
  p[P.CHEST] = 0.04;
  for (const s of [1, -1]) {
    foot(p, s, 0.08 * k, s * 0.36 * k, hipZ - 0.64 * k, [0.75, s * 0.65, 0.1], s * 0.25, 0.28);
  }
  return k;
}

/** Mounted riding & galloping pose. */
export const rideIdle: Motion = (p, m) => {
  const k = mountedBase(p, m);
  const r = m.rest, z = r.shoulderZ + p[P.HIP + 2] - 0.22 * k;
  // Left hand holds reins / shield forward; right hand holds weapon at ready
  hand(p, 1, { at: [0.38 * k, 0.14 * k, z], elbow: [-0.35, 1, -0.5], fingers: [0.85, -0.4, -0.15], palm: [-0.4, -0.88, 0], curl: 0.85, thumb: 0.75 });
  hand(p, -1, { at: [0.28 * k, -0.28 * k, z + 0.04 * k], elbow: [-0.45, -1, -0.4], fingers: [0.9, 0.2, 0.35], palm: [-0.2, 0.96, 0.05], curl: 0.9, thumb: 0.85 });
  alive(p, m);
  return 0;
};

/** Cavalry sword / scimitar slash from horseback. */
export const rideSlash: Motion = (p, m) => {
  const k = mountedBase(p, m);
  const r = m.rest, z = r.shoulderZ + p[P.HIP + 2];
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 1.15) % 1;
  const wind = bump(0.0, 0.22, 0.26, 0.36, f);
  const strike = bump(0.26, 0.44, 0.54, 0.82, f);
  p[P.CHEST + 2] = -0.35 * wind + 0.42 * strike;
  p[P.SPINE] += 0.18 * strike;
  hand(p, 1, { at: [0.38 * k, 0.18 * k, z - 0.20 * k], elbow: [-0.3, 1, -0.5], fingers: [0.7, -0.65, 0.2], palm: [-0.65, -0.7, 0.1], curl: 0.85, thumb: 0.75 });
  hand(p, -1, { at: [0.30 * k, -0.30 * k, z - 0.18 * k], elbow: [-0.45, -1, -0.4], fingers: [0.9, 0.2, 0.35], palm: [-0.2, 0.96, 0.05], curl: 0.92, thumb: 0.85 });
  handTo(p, -1, { at: [0.06 * k, -0.44 * k, z + 0.38 * k], elbow: [-0.2, -1, 0.0], fingers: [0.4, 0.2, 0.88], palm: [-0.2, 0.95, -0.1], curl: 0.94, thumb: 0.85, lift: 0.5 }, wind);
  handTo(p, -1, { at: [0.54 * k, -0.10 * k, z - 0.36 * k], elbow: [0.2, -0.9, -0.3], fingers: [0.92, 0.25, -0.25], palm: [-0.25, 0.95, 0], curl: 0.94, thumb: 0.85 }, strike);
  alive(p, m);
  return strike > 0.5 ? 1 : 0;
};

/** Horse archer drawing & loosing bow from horseback. */
export const rideBow: Motion = (p, m) => {
  const k = mountedBase(p, m);
  const r = m.rest, z = r.shoulderZ + p[P.HIP + 2];
  const f = m.phase !== undefined ? clamp(m.phase) : (m.t * 0.9) % 1;
  const draw = smooth(0.05, 0.48, f) * (1 - smooth(0.58, 0.72, f));
  p[P.CHEST + 2] = -0.35;
  p[P.NECK + 2] = 0.25;
  p[P.HEAD + 2] = 0.32;
  hand(p, 1, { at: [0.56 * k, 0.06 * k, z - 0.04 * k], elbow: [-0.1, 1, -0.3], fingers: [0.98, -0.1, 0.05], palm: [-0.1, -0.98, 0], curl: 0.9, thumb: 0.8 });
  hand(p, -1, { at: [0.34 * k, -0.06 * k, z - 0.06 * k], elbow: [-0.4, -1, 0.1], fingers: [0.9, 0.35, 0.1], palm: [-0.35, 0.92, 0], curl: 0.75, thumb: 0.5 });
  handTo(p, -1, { at: [0.06 * k, -0.16 * k, z + 0.02 * k], elbow: [-0.95, -0.75, 0.25], fingers: [0.85, 0.5, 0.05], palm: [-0.5, 0.85, 0], curl: 0.85, thumb: 0.6 }, draw);
  alive(p, m);
  return 0;
};

/** Brief combat stagger when struck by a weapon or arrow. */
export const hitFlinch: Motion = (p, m) => {
  combatStance(p, m, 0.07);
  const a = bump(0.0, 0.08, 0.14, 0.34, m.t);
  p[P.SPINE] -= 0.26 * a;
  p[P.CHEST] -= 0.18 * a;
  p[P.HEAD] -= 0.22 * a;
  hand(p, 1, hanging(m, 1, -0.25 * a));
  hand(p, -1, hanging(m, -1, -0.25 * a));
  alive(p, m);
  p[P.JAW] = a * 0.5;
  return 0;
};

/** Dramatic collapse onto the ground upon death (settles flat by 0.65s). */
export const dieFall: Motion = (p, m) => {
  p.fill(0);
  const r = m.rest, k = scale(m);
  const u = smooth(0, 0.65, m.t);
  const groundH = 0.13 * k;
  p[P.HIP + 2] = lerp(-0.04 * k, groundH - r.hip, u * u);
  p[P.HIP] = -0.35 * k * u;
  p[P.HIP_R] = lerp(0.05, -1.52, u);
  p[P.SPINE] = lerp(0.05, 0.06, u);
  p[P.NECK] = lerp(0, 0.14, u);
  p[P.HEAD + 2] = (dice(m.seed, 19) - 0.5) * 0.9 * u;
  for (const s of [1, -1]) {
    const legOut = (r.thigh + r.shin) * 0.95;
    foot(
      p,
      s,
      lerp(0, legOut * 0.92, u),
      s * lerp(0.11, 0.18, u) * k,
      lerp(r.ankle, groundH * 0.85, u),
      [0.15, s * 0.35, 1],
      s * 0.35 * u,
      lerp(0, -1.25, u),
    );
    hand(p, s, {
      at: [lerp(0.05, -0.28 + s * 0.08, u) * k, s * lerp(0.24, 0.42, u) * k, lerp(r.shoulderZ - 0.55 * k, groundH * 0.9, u)],
      elbow: [-0.3, s, -0.2],
      fingers: [0.3, s * 0.85, -0.2],
      palm: [0, 0, -1],
      curl: 0.3,
    });
  }
  p[P.BLINK] = smooth(0.15, 0.45, m.t);
  return u;
};

export const MOTIONS = {
  idle, walk, stand, sit, lean, tea, okey, paper, phone, laptop, write, eat, sofa, laugh, clapping, floorPlay, lieTV, sleep,
  talkStand, armsCrossed, behindBack, browse, counter, wipe, cook, callOut, hand2, wave, salute, dribble, shoot, guard, kick, cheer,
  slash, thrust, bowDraw, crossbowAim, javelinThrow, rifleFire, mgFire, staffCast, toolSwing, slapStrike, rideIdle, rideSlash, rideBow, hitFlinch, dieFall,
} as const;
export type MotionName = keyof typeof MOTIONS;
