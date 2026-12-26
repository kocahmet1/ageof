// Tokatçı. Geometry in body space (+X forward, +Y his right). His hand targets
// are relative to the shoulder line, independent of the twisting shirt.
import type { ActorPose } from './ActorPose';
import { SLAP_CYCLE, SLAP_HIT } from '../sim/Slap';
import { at, ball, bend, drawFace, hull, play, pose, resolveRig, square, type Frame, type Rig } from './HeroModel';
import {
  MAT_CLOTH, MAT_FUR, MAT_LEATHER, MAT_SKIN, type Model, type V, addV, cross,
  gold, lerp, mat, mixColor, paleGold, polishedSteel, scaleV, sub, unit,
} from './Model';

const TAU = Math.PI * 2;
const sat = (v: number) => Math.max(0, Math.min(1, v));
const ease = (x: number) => sat(x) ** 2 * (3 - 2 * sat(x));
const cloth = (rgb: number) => mat(rgb, MAT_CLOTH);
const red = cloth(0xb82c17), wine = cloth(0x842119), orange = cloth(0xeb6330), saffron = cloth(0xffbd55);
const wool = cloth(0x382c28), pressed = cloth(0x493b32), seam = cloth(0x231c1c);
const shoe = mat(0x271b18, MAT_LEATHER), belt = mat(0x281814, MAT_LEATHER);
const skin = mat(0xd0956e, MAT_SKIN), shade = mat(0xb6734e, MAT_SKIN);
const hair = mat(0x181312, MAT_FUR), lock = mat(0x281c15, MAT_FUR);

const rest = pose({
  hip: [0, 0, 24], lean: 0.03, foot: [[1.4, -3.6, 2], [-1.7, 3.8, 2]],
  hand: [[2, -10.8, -16.4], [1, 10.9, -16.5]],
  blade: [0.06, 0, -1], edge: [0.25, -1, 0],
});

// The last two vectors of the shared rig aim the fingers and palm normal.
// The palm brushes his lips, opens high out to his right, then cuts across
// the other man's cheek. A planted left foot takes the weight of the swing.
const brace: Rig = { ...rest, hip: [0, 0, 22.8], foot: [[6.1, -4, 2], [-4.3, 4.6, 2]] };
const kiss: Rig = {
  ...brace, twist: 0.18, lean: 0.04, look: [0.39, 0.09],
  hand: [[5, -10.6, -13.9], [4.55, 4.56, 1.49]], blade: [-0.27, -0.81, 0.77], edge: [-1, -0.44, 0.17],
};
const wind: Rig = {
  ...brace, hip: [-1.7, 1, 23.2], lean: -0.075, tilt: 0.08, twist: 0.69, look: [0.03, -0.02],
  hand: [[10.6, -12, -5.1], [-4.3, 16.2, 7.9]], blade: [-0.27, -0.08, 1], edge: [1, -0.24, -0.06],
};
const swing: Rig = {
  ...brace, hip: [1.5, 0, 22.4], lean: 0.14, twist: 0.12,
  hand: [[6, -14, -7], [9.1, 18.8, 5.2]], blade: [0.82, 0.57, 0.38], edge: [0.83, -0.75, 0],
};
const contact: Rig = {
  ...brace, hip: [4.6, -0.65, 21.9], lean: 0.39, tilt: -0.08, twist: -0.99, look: [0, -0.17],
  foot: [[8.8, -4, 2], [-4.3, 4.6, 2.95]], toe: [[1, -0.06, 0], [1, 0.24, -0.35]],
  hand: [[-6.7, -11, -9.1], [21.8, 2.4, 6.88]], blade: [0.97, -0.03, 0.23], edge: [0.09, -1, -0.12],
};
const follow: Rig = {
  ...contact, hip: [4.7, -1.6, 21.4], lean: 0.46, tilt: -0.24, twist: -1.46, look: [-0.82, 0.04],
  hand: [[-8.6, -5.2, -10], [9.4, -14, -5]], blade: [-0.02, -0.94, -0.4], edge: [-0.92, 0, -0.43],
};
const beats: readonly [number, Rig][] = [
  [0, rest],
  [2.5, { ...brace, hand: [[4, -11, -14], [7, 11.3, 5.6]], blade: [-0.2, -0.34, 1], edge: [-1, -0.2, 0] }],
  [4.5, kiss], [6.6, kiss],
  [9.4, { ...wind, hand: [[10, -11, -7], [6.4, 16, 2.6]], blade: [0.08, 0, 1], edge: [0.37, -1, 0] }],
  [12.5, wind], [14, { ...wind, hip: [0.5, 0.6, 23.1], twist: 0.5 }],
  [SLAP_HIT - 1, swing], [SLAP_HIT, contact],
  [SLAP_HIT + 1, { ...contact, twist: -1.26, hand: [[-7.5, -9, -10], [18, -7.4, 3.69]], blade: [0.7, -0.75, 0], edge: [-0.68, -0.7, -0.2] }],
  [19.6, follow], [21.2, follow],
  [25, { ...brace, lean: 0.16, twist: -0.64, hand: [[-4, -10.7, -14], [12, -3.1, -9]], blade: [0.51, -0.19, -1], edge: [-0.72, -0.61, 0] }],
  [SLAP_CYCLE, rest],
];

function stance(p: ActorPose): Rig {
  if (p.state === 'attack') {
    const tick = p.phase * SLAP_CYCLE, r = play(beats, tick);
    const stride = (p.slapStep ?? 6) * ease((28 - tick) / 6);
    // Advance the leading shoe first, then swing the hips over it.
    const drive = stride * ease((tick - 12) / 4);
    return {
      ...r, hip: addV(r.hip, [drive, 0, 0]),
      foot: [addV(r.foot[0], [stride * ease((tick - 10) / 4), 0, 0]),
        addV(r.foot[1], [drive * 0.58, 0, drive * 0.13])],
    };
  }
  if (p.state === 'die') return resolveRig(p);
  const t = p.phase * TAU, wave = Math.sin(t);
  if (p.state !== 'walk') return {
    ...rest, hip: [0, 0.37 * wave, 24 + 0.23 * wave], twist: 0.054 * wave,
    look: [0.38 * wave * ease(Math.sin(t / 2)), 0.028 * wave],
  };
  const step = (side: number): V => {
    const u = (p.phase + (side > 0 ? 0 : 0.5)) % 1;
    return [7.55 * Math.cos(TAU * u), side * 3.12, 2 + 4.1 * Math.max(0, -Math.sin(TAU * u))];
  };
  const swing = Math.cos(t);
  return {
    ...rest, hip: [0.1, 0.67 * wave, 23 - 0.9 * Math.cos(2 * t)], lean: 0.09, tilt: -0.044 * wave, twist: -0.14 * swing,
    hand: [[2.1 + 8 * swing, -10.55, -15.2], [2.1 - 8 * swing, 10.55, -15.2]],
    foot: [step(-1), step(1)], look: [0.06 * swing, -0.055],
  };
}

function pinstripe(u: number, repeats: number): number {
  const s = (u * repeats + 0.5) % 1 - 0.5, w = Math.abs(s);
  if (w < 0.061) return saffron;
  if (w < 0.136) return orange;
  if (w < 0.19 || Math.abs(s - 0.31) < 0.026) return wine;
  return red;
}

function trousers(m: Model, hip: V, knee: V, ankle: V, toe: V, up: V): void {
  const upper = unit(sub(hip, knee)), lower = unit(sub(knee, ankle));
  const crease = (u: number) => Math.abs(u - 0.5) < 0.012 ? pressed : Math.abs(u - 0.5) < 0.027 ? seam : wool;
  const thigh = square(knee, upper, toe), shin = square(ankle, lower, toe);
  hull(m, thigh, [[-1, 2.18, 2.15], [0.2, 2.5, 2.36], [1.1, 2.23, 2.22], [5.6, 2.95, 2.68],
    [9.8, 3.48, 2.83], [12, 3.55, 2.75], [13, 2.3, 2.1]], wool, 14, crease);
  hull(m, shin, [[-0.86, 2.05, 1.93, 0.24], [-0.41, 2.23, 2.01, 0.22], [-0.1, 2.14, 1.99],
    [0.6, 2.08, 1.92], [1.1, 2.21, 2.06], [2, 1.98, 1.9], [7, 2.28, 2.06, -0.2],
    [10, 2.18, 2.2], [11.2, 2.31, 2.24], [12.1, 2.08, 2]], wool, 14, crease);
  const foot = square(ankle, unit(cross(toe, cross(up, toe))), toe);
  hull(m, foot, [[-2, 3.39, 1.42, 1.42], [-1.59, 3.42, 1.48, 1.42], [-1.49, 3.32, 1.44, 1.42],
    [-0.85, 3.24, 1.46, 1.35], [-0.54, 2.99, 1.43, 1.2], [-0.18, 2.16, 1.32, 0.49],
    [0.46, 1.48, 1.27], [1.36, 1.31, 1.2]], shoe, 16, (_, v) => v < 0.21 ? seam : shoe);
  for (const z of [0, 0.35, 0.7]) {
    m.rod(at(foot, 2.84 - z, -0.63, -0.27 + 0.56 * z), at(foot, 2.84 - z, 0.63, -0.27 + 0.56 * z), 0.08, pressed);
  }
}

function shirt(m: Model, b: Frame, hips: Frame): void {
  hull(m, hips, [[-3.25, 2.16, 3.76], [-2.65, 3.98, 5.14], [-0.87, 4.84, 5.91],
    [0.84, 4.93, 6.16], [2.6, 4.22, 5.8]], wool, 26);
  hull(m, hips, [[0.32, 5.03, 6.21], [1.51, 5.12, 6.28]], belt, 26,
    (u) => Math.abs(Math.sin(u * TAU * 4 + 0.88)) < 0.16 ? wool : belt);
  const buckle = (y: number, z: number) => at(hips, 5.15, y, z);
  for (const y of [-0.95, 0.95]) m.rod(buckle(y, 0.45), buckle(y, 1.39), 0.12, paleGold);
  for (const z of [0.45, 1.39]) m.rod(buckle(-0.95, z), buckle(0.95, z), 0.12, paleGold);

  // Broad shoulders, a rounded shirt front, and loose cloth gathered into the waistband.
  const rows = [[1.32, 4.62, 5.74], [1.73, 5.17, 6.32, 0.3], [2.36, 5.63, 6.77, 0.83],
    [3.8, 6.06, 6.99, 1.07], [5.7, 5.94, 6.94, 0.98], [7.3, 5.51, 6.92, 0.82],
    [9.4, 5.16, 7.05, 0.53], [11.3, 4.92, 7.44, 0.36], [13.3, 4.19, 7.55],
    [14.46, 3.54, 6.84], [15.4, 2.94, 4.16], [15.85, 2.54, 2.8]];
  const panels = rows.map(([z, rx, ry, shift = 0]) =>
    Array.from({ length: 41 }, (_, j) => {
      const a = TAU * (j / 40 - 0.5);
      const ripple = (0.085 + 0.16 * sat(1 - z / 5)) * Math.sin(13 * a + 0.57 * z);
      const x = shift + (rx + ripple) * Math.cos(a), y = (ry + ripple) * Math.sin(a);
      return lerp(at(hips, x, y, z - 0.07 * x), at(b, x, y, z), ease((z - 1.32) / 9.4));
    }));
  m.drape(panels, red, (u, v) => {
    const distance = Math.abs(u - 0.5), open = Math.max(0, v - 0.516) * 0.217;
    if (distance < open) return -1;
    if (distance < open + 0.005) return wine;
    if (distance < open + 0.009) return orange;
    return pinstripe(u, 22);
  });
  // Dark chest hair visible through the open collar, with a fine chain.
  hull(m, b, [[8.7, 4.68, 4.8, 0.84], [10.8, 4.59, 4.9, 0.38], [12.9, 3.91, 4.52],
    [14.35, 3.43, 3.78], [15.78, 2.58, 2.62], [18.21, 2.58, 2.58, 0.38]], shade, 24,
    (u, v) => mixColor(skin, hair, ease((0.76 - v) * 5) *
      ease((0.15 - Math.abs(u - 0.5)) * 20) * (0.31 + 0.39 * Math.cos(672 * u + 3 * Math.sin(79 * v + u * 55) + 2.7 * Math.cos(291 * v + 974 * u)) ** 2)));
  for (const s of [-1, 1]) {
    const q = (x: number, y: number, z: number) => at(b, x, s * y, z);
    m.tube([q(2.53, 1.92, 15.38), q(3.94, 1.25, 13.12), q(4.63, 0, 11.95)], [0.085, 0.084, 0.082], gold, 5);
    const collar = [
      [q(4.59, 2.06, 12.58), q(4.45, 2.73, 12.64), q(4.35, 3.57, 12.16)],
      [q(3.84, 1.89, 14.41), q(3.6, 3.06, 14.21), q(3.28, 4.8, 13.7)],
      [q(2.6, 1.84, 16.38), q(2.43, 2.86, 16.28), q(2.11, 4.25, 15.17)],
      [q(-0.4, 2.65, 16.68), q(-0.6, 3.31, 16.19), q(-0.84, 4.01, 15.48)],
    ];
    m.drape(collar, red, (u, v) => v < 0.04 || u < 0.07 ? wine : pinstripe(u + 0.33 * v, 2));
    m.tube([q(5.8, 0.15, 9.1), q(5.22, 0.93, 11.26), q(4.49, 1.64, 12.95), q(2.66, 1.92, 16.31)],
      [0.12, 0.12, 0.14, 0.16], orange, 6);
  }
  hull(m, b, [[14.9, 3.08, 3.57], [16.58, 2.81, 3]], wine, 22, (u) => Math.abs(u - 0.5) < 0.16 ? -1 : pinstripe(u, 13));
  for (const i of [2, 3, 4, 5, 6]) ball(m, { ...b, o: panels[i][20] }, 0.07, 0, 0, 0.13, 0.15, 0.15, paleGold, 6);
}

function sleeve(m: Model, shoulder: V, elbow: V, wrist: V, left: boolean, chest: Frame): void {
  const lower = unit(sub(elbow, wrist)), upper = unit(sub(shoulder, elbow));
  const hinge = cross(lower, upper);
  const across = Math.hypot(...hinge) < 0.01 ? square(elbow, lower, chest.r).f : unit(hinge);
  const fold = [
    [-0.69, 1.45], [-0.68, 2.01], [-0.54, 2.19], [-0.5, 1.92], [-0.44, 2.31], [-0.31, 2.38],
    [-0.26, 2.17], [0, 2.36], [0.15, 2.2], [0.26, 2.31], [0.6, 2.38], [0.93, 2.45],
    [1.08, 2.28], [1.2, 1.67], [1.27, 0.03],
  ].map(([v, r]) => {
    const center = v < 0 ? lerp(elbow, wrist, -v) : lerp(elbow, shoulder, v);
    const axis = unit(lerp(lower, upper, ease(0.5 + v * 1.85)));
    const normal = cross(axis, across);
    return Array.from({ length: 17 }, (_, j) => {
      const a = TAU * j / 16, radius = r + 0.092 * Math.sin(4 * a + v * 6);
      return addV(center, addV(scaleV(across, radius * Math.cos(a)), scaleV(normal, radius * Math.sin(a))));
    });
  });
  m.drape(fold, red, (u, v) => v < 0.069 || Math.abs(v - 0.21) < 0.018 ? wine : pinstripe(u + 0.015 * Math.sin(v * 7), 8));
  m.rod(lerp(wrist, elbow, 0.46), wrist, 1.36, skin, 0.91, 12);
  ball(m, { ...chest, o: wrist }, 0, 0, 0, 0.94, 0.94, 0.91, skin, 10);
  if (left) {
    const band = square(lerp(wrist, elbow, 0.143), lower, addV(scaleV(chest.r, -1), scaleV(chest.f, 0.48)));
    hull(m, band, [[-0.54, 1.06, 1.06], [0.54, 1.13, 1.13]], gold, 16,
      (u, v) => v < 0.18 || v > 0.82 || (u * 17) % 1 < 0.15 ? polishedSteel : paleGold);
    m.rod(at(band, 1.04, 0, 0), at(band, 1.39, 0, 0), 0.81, paleGold, 0.81, 14);
    m.rod(at(band, 1.39, 0, 0), at(band, 1.44, 0, 0), 0.63, seam, 0.63, 14);
    m.tube([at(band, 1.46, -0.35, 0.29), at(band, 1.46, 0, 0), at(band, 1.46, 0.25, 0.18)], [0.046, 0.051, 0.042], paleGold, 4);
  }
}

function openHand(m: Model, b: Frame, side: number, spread: number): void {
  hull(m, b, [[-0.5, 0.74, 0.86], [0.58, 0.63, 1.09], [1.48, 0.54, 1.34], [2.16, 0.45, 1.13],
    [2.27, 0.26, 0.55]], skin, 12);
  for (let j = 0; j < 4; j++) {
    const y = (j - 1.5) * 0.585 * side;
    const end = [4.11, 4.32, 4.13, 3.73][j], curl = 0.46 - 0.42 * spread;
    m.tube([at(b, 0, y, 1.68), at(b, 0.02, y * (1.06 + spread * 0.24), 2.92),
      at(b, curl, y * (1.09 + spread * 0.64), end - 0.16), at(b, curl + 0.085, y * (1.09 + spread * 0.68), end)],
      [0.35, 0.277, 0.229, 0.1], skin, 7);
  }
  m.tube([at(b, 0.2, -0.62 * side, 0.3), at(b, 0.32, -1.22 * side, 1.08),
    at(b, 0.51, -(1.61 + spread * 0.53) * side, 2.13), at(b, 0.53, -(1.64 + spread * 0.57) * side, 2.38)],
    [0.59, 0.41, 0.33, 0.11], skin, 8);
}

function features(y: number, z: number, color: number, a: number): number {
  const w = Math.abs(y);
  const face = mixColor(color, 0x98522b, 0.21);
  if (Math.abs(a) > 1.69) return face;
  const grain = Math.sin(70 * y + 7 * Math.sin(56 * z)) * Math.cos(77 * z + y * 44);
  // Single continuous brow, dark eyes, close beard with clear upper lip.
  const brow = Math.abs(z - 0.29 - 0.067 * w + 0.39 * Math.max(0, w - 1.36));
  if (w < 2.09 && brow < 0.28) {
    const weight = sat((2.08 - w) * 2.37) * sat((0.25 + grain * 0.033 - brow) * 11.4);
    return mixColor(face, hair, weight);
  }
  if (Math.hypot(w - 1.02, z + 0.13) < 0.175) return color === mat(0xfff5e8, MAT_CLOTH) ? color : mixColor(color, 0x281c17, 0.72);
  const line = -2.18 + 0.83 * Math.max(0, w - 0.48) + 1.42 * Math.max(0, w - 1.93);
  const beard = ease((line - z + grain * 0.096 + 0.21) / 0.41) *
    Math.max(ease((-1.93 - z) / 0.36), ease((w - 0.86) / 0.46));
  const stubble = ease((1.23 - w) * 2.75) * ease(1 - Math.abs(z + 1.49 + w * 0.16) * 2.75);
  return mixColor(face, 0x201412, sat(beard * (0.59 + grain * 0.22 + 0.13 * (line - z)) + stubble * (0.32 + 0.15 * grain)));
}

function head(m: Model, b: Frame): void {
  drawFace(m, b, features);
  // Short uneven fringe, high temples and close-cut nape.
  const cap = Array.from({ length: 11 }, (_, i) => Array.from({ length: 41 }, (_, j) => {
    const a = (j / 40 - 0.5) * TAU, x = Math.cos(a), y = Math.sin(a);
    const fringe = 0.12 * Math.sin(9 * a) + 0.14 * Math.cos(5 * a) - 0.46 * Math.exp(-((a - 0.15) ** 2) * 81);
    const line = -0.2 + 2.06 * x - 0.55 * Math.exp(-((Math.abs(a) - 1.23) ** 2) * 38) + fringe;
    const t = i / 10, angle = Math.asin(line / 3.96) * (1 - t) + t * Math.PI / 2;
    const r = Math.cos(angle) * (1 + 0.023 * Math.sin(13 * a - t * 3) + 0.02 * Math.cos(a * 6 + t));
    return at(b, 3.18 * r * x - 0.04, 2.86 * r * y, 3.96 * Math.sin(angle));
  }));
  m.drape(cap, hair, (u, v) => mixColor(hair, lock, 0.5 + 0.47 * Math.sin(318 * u - v * 4)));
  for (let j = -3; j < 4; j++) {
    const y = j * 0.46, tip = 1.49 - 0.15 * Math.cos(j * 2.3) - (j === 1 ? 0.4 : 0);
    m.tube([at(b, 1.31, y - 0.3, 3.05 - y * y * 0.23), at(b, 2.33 - 0.19 * y * y, y, 2.28),
      at(b, 2.67 - 0.19 * y * y, y + 0.2, tip + 0.3), at(b, 2.6 - 0.19 * y * y, y + 0.33, tip)],
      [0.39, 0.33, 0.19, 0.024], j % 2 ? hair : lock, 7);
  }
}

export function tokatciFigure(m: Model, p: ActorPose): void {
  const r = stance(p), strike = p.state === 'attack', tick = p.phase * SLAP_CYCLE;
  const tip = p.state === 'die' ? ease((p.phase - 0.28) / 0.69) : 0;
  const c = Math.cos(1.49 * tip), s = Math.sin(1.49 * tip);
  const direction = ([x, y, z]: V): V => [x * c - z * s, y, x * s + z * c];
  const world = (pt: V): V => {
    if (!tip) return pt;
    const q = direction(sub(pt, r.hip));
    return [q[0] - tip * 5, q[1], Math.max(0.44, q[2] + r.hip[2] * (1 - tip) + tip * 6.4)];
  };
  const hips = square(world(r.hip), direction([0, 0, 1]), direction([1, 0, 0]));
  const up = unit([Math.sin(r.lean), Math.sin(r.tilt), Math.cos(r.lean)]);
  const torso = square(hips.o, direction(up), direction([Math.cos(r.twist), Math.sin(r.twist), 0]));
  const chest = addV(r.hip, scaleV(up, 14));
  for (const i of [0, 1]) {
    const side = i * 2 - 1, socket = addV(r.hip, [0, side * 2.96, 0]);
    const leg = bend(socket, r.foot[i], 11.5, 11.15, [1, side * 0.25, 0.1]);
    trousers(m, world(socket), world(leg.mid), world(leg.end), direction(r.toe[i]), hips.u);
  }
  shirt(m, torso, hips);
  const facing = unit([Math.cos(r.look[0]), Math.sin(r.look[0]), -Math.sin(r.look[1])]);
  const headAxis = square(at(torso, 0.52, 0, 19.32),
    direction(unit([Math.sin(r.look[1]) + up[0] * 0.32, up[1] * 0.4, 1])), direction(facing));
  head(m, { o: headAxis.o, f: scaleV(headAxis.f, 1.19), r: scaleV(headAxis.r, 1.27), u: scaleV(headAxis.u, 1.13) });
  for (const i of [0, 1]) {
    const side = i * 2 - 1, slapping = strike && side > 0;
    const root = at(torso, 0, side * 6.74, 12.91);
    const arm = bend(root, world(addV(chest, r.hand[i])), 8.58, 8.14,
      direction(slapping && tick < 10 ? [-0.52, 0.91, -1.1] : [-0.87, side * 0.42, -0.56]));
    sleeve(m, root, arm.mid, arm.end, side < 0, torso);
    const palm = slapping ? square(arm.end, direction(r.blade), direction(r.edge))
      : square(arm.end, sub(arm.end, arm.mid), direction([0.35, -side, 0.06]));
    openHand(m, palm, side, slapping ? ease(tick / 3) * ease((26 - tick) / 4) : 0.06);
  }
}
