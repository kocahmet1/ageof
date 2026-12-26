// A body and how it is held. Poses are plain numbers in the person's own space, so any two can be blended.
import { add, cross, dot, euler, frame, len, m3mul, m3t, m3v, mix3, mul, norm, sub, type M3, type M4, type V3 } from './math';

export const BONES = 27;
export const B = {
  HIPS: 0, SPINE: 1, CHEST: 2, NECK: 3, HEAD: 4, CLA_L: 5, UAR_L: 6, FAR_L: 7, HAN_L: 8, FI1_L: 9, FI2_L: 10, THU_L: 11,
  CLA_R: 12, UAR_R: 13, FAR_R: 14, HAN_R: 15, FI1_R: 16, FI2_R: 17, THU_R: 18, THI_L: 19, SHI_L: 20, FOO_L: 21, TOE_L: 22, THI_R: 23, SHI_R: 24, FOO_R: 25, TOE_R: 26,
} as const;
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 8, 9, 8, 2, 12, 13, 14, 15, 16, 15, 0, 19, 20, 21, 0, 23, 24, 25];

/** Places in a pose. Vectors take three numbers. */
export const P = {
  HIP: 0, HIP_R: 3, SPINE: 6, CHEST: 9, NECK: 12, HEAD: 15,
  // for each hand: where the wrist is, which way the elbow points, the fingers, the palm; then the curl of fingers and thumb, and the shoulder's lift
  HAND_L: 18, HAND_R: 33,
  // for each foot: the ankle, which way the knee points; then turn, tilt and toe bend
  FOOT_L: 48, FOOT_R: 57,
  BLINK: 66, JAW: 67, GAZE: 68, SMILE: 70, SIZE: 71,
} as const;
export type Pose = Float32Array;

export interface Rest {
  joints: V3[];
  eye: number;
  headSize: number;
  /** Lengths that poses are measured against. */
  hip: number; upper: number; fore: number; thigh: number; shin: number; shoulderZ: number; shoulderY: number; ankle: number;
}

export function readRest(n: number[]): Rest {
  const joints: V3[] = [];
  for (let b = 0; b < BONES; b++) joints.push([n[b * 3], n[b * 3 + 1], n[b * 3 + 2]]);
  const d = (a: number, b: number) => len(sub(joints[a], joints[b]));
  return {
    joints, eye: n[BONES * 3], headSize: n[BONES * 3 + 1], hip: joints[B.HIPS][2], upper: d(B.UAR_L, B.FAR_L), fore: d(B.FAR_L, B.HAN_L),
    thigh: d(B.THI_L, B.SHI_L), shin: d(B.SHI_L, B.FOO_L), shoulderZ: joints[B.UAR_L][2], shoulderY: joints[B.UAR_L][1], ankle: joints[B.FOO_L][2],
  };
}

const AA = (40 * Math.PI) / 180;
const armFrame = (side: number): M3 => frame([0, side * Math.sin(AA), -Math.cos(AA)], [1, 0, 0]);
const ARM_T: M3[] = [m3t(armFrame(1)), m3t(armFrame(-1))];
// the hand at rest: fingers along the arm, palm toward the thigh
const HAND_T: M3[] = [1, -1].map((s) => m3t(frame([0, s * Math.sin(AA), -Math.cos(AA)], [0, -s * Math.cos(AA), -Math.sin(AA)])));
const LEG_T: M3 = m3t(frame([0, 0, -1], [1, 0, 0]));

/** Two bones from a to the target; returns the joint between them and the end that was reached. */
function reach(a: V3, target: V3, hint: V3, l0: number, l1: number): { mid: V3; end: V3 } {
  let d = sub(target, a), L = len(d);
  const max = (l0 + l1) * 0.9985, min = Math.abs(l0 - l1) + 0.02;
  const dir = norm(d);
  if (L > max) { L = max; } else if (L < min) L = min;
  d = mul(dir, L);
  const k = (l0 * l0 - l1 * l1 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l0 * l0 - k * k));
  let side = sub(hint, mul(dir, dot(hint, dir)));
  if (len(side) < 1e-4) side = cross(dir, [0, 1, 0]);
  side = norm(side);
  return { mid: add(a, add(mul(dir, k), mul(side, h))), end: add(a, d) };
}

const v = (p: Pose, i: number): V3 => [p[i], p[i + 1], p[i + 2]];

export class Skeleton {
  /** Where each joint is and how it is turned, in the person's own space. */
  readonly at: V3[] = Array.from({ length: BONES }, () => [0, 0, 0] as V3);
  readonly rot: M3[] = Array.from({ length: BONES }, () => [1, 0, 0, 0, 1, 0, 0, 0, 1] as M3);
  /** Three rows of four per bone, ready for the shader. */
  readonly rows = new Float32Array(BONES * 12);

  constructor(readonly rest: Rest, readonly size = 1, readonly headScale = 1) {}

  private hang(b: number, r: M3): void {
    const p = PARENT[b], j = this.rest.joints;
    this.at[b] = p < 0 ? [...j[b]] as V3 : add(this.at[p], m3v(this.rot[p], sub(j[b], j[p])));
    this.rot[b] = r;
  }

  solve(p: Pose, root: V3, yaw: number): void {
    const rs = this.rest, j = rs.joints;
    const hips = euler(p[P.HIP_R], p[P.HIP_R + 1], p[P.HIP_R + 2]);
    this.at[0] = add(j[0], v(p, P.HIP)); this.rot[0] = hips;
    const bend = (b: number, i: number) => { const q = PARENT[b]; this.hang(b, m3mul(this.rot[q], euler(p[i], p[i + 1], p[i + 2]))); };
    bend(B.SPINE, P.SPINE); bend(B.CHEST, P.CHEST); bend(B.NECK, P.NECK); bend(B.HEAD, P.HEAD);
    for (let s = 0; s < 2; s++) {
      const o = s ? 7 : 0, h = s ? P.HAND_R : P.HAND_L, side = s ? -1 : 1, chest = this.rot[B.CHEST], lift = p[h + 14];
      this.hang(B.CLA_L + o, m3mul(chest, euler(0, -side * lift * 0.5, 0)));
      this.hang(B.UAR_L + o, chest);
      const S = this.at[B.UAR_L + o], r = reach(S, v(p, h), v(p, h + 3), rs.upper, rs.fore);
      const up = sub(r.mid, S), fo = sub(r.end, r.mid), fingers = norm(v(p, h + 6)), palm = norm(v(p, h + 9));
      const fl = norm(fo), across = sub(fo, mul(norm(up), dot(fo, norm(up)))), bendDir = len(across) > 0.02 ? across : mul(v(p, h + 3), -1);
      this.rot[B.UAR_L + o] = m3mul(frame(up, bendDir), ARM_T[s]);
      const hand = m3mul(frame(fingers, palm), HAND_T[s]);
      // The forearm turns with the hand: its thumb side follows the hand's.
      const thumb = m3v(hand, [1, 0, 0]), hinge = mul(up, -1);
      let sec = norm(sub(hinge, mul(fl, dot(hinge, fl)))); if (len(across) < 0.02) sec = norm(bendDir);
      const th = norm(sub(thumb, mul(fl, dot(thumb, fl))));
      this.at[B.FAR_L + o] = r.mid;
      this.rot[B.FAR_L + o] = m3mul(frame(fo, mix3(sec, th, 0.72)), ARM_T[s]);
      this.at[B.HAN_L + o] = r.end; this.rot[B.HAN_L + o] = hand;
      // Fingers close toward the palm: a turn about the thumb-side axis.
      const c1 = p[h + 12], th2 = p[h + 13], axis: V3 = [1, 0, 0];
      const curl = (a: number): M3 => { const k = axis, c = Math.cos(a), q = Math.sin(a) * side; return [c + k[0] * k[0] * (1 - c), 0, 0, 0, c, -q, 0, q, c]; };
      this.hang(B.FI1_L + o, m3mul(hand, curl(c1 * 1.25))); this.hang(B.FI2_L + o, m3mul(this.rot[B.FI1_L + o], curl(c1 * 1.35)));
      this.hang(B.THU_L + o, m3mul(hand, m3mul(curl(th2 * 0.5), euler(th2 * 0.55, 0, 0))));
    }
    for (let s = 0; s < 2; s++) {
      const o = s ? 4 : 0, f = s ? P.FOOT_R : P.FOOT_L;
      this.hang(B.THI_L + o, hips);
      const H = this.at[B.THI_L + o], r = reach(H, v(p, f), v(p, f + 3), rs.thigh, rs.shin);
      const th = sub(r.mid, H), sh = sub(r.end, r.mid), kn = norm(v(p, f + 3));
      this.rot[B.THI_L + o] = m3mul(frame(th, kn), LEG_T);
      this.at[B.SHI_L + o] = r.mid; this.rot[B.SHI_L + o] = m3mul(frame(sh, kn), LEG_T);
      this.at[B.FOO_L + o] = r.end;
      const foot = euler(p[f + 7], 0, p[f + 6]);
      this.rot[B.FOO_L + o] = foot; this.hang(B.TOE_L + o, m3mul(foot, euler(-p[f + 8], 0, 0)));
    }
    this.fill(root, yaw);
  }

  private fill(root: V3, yaw: number): void {
    const c = Math.cos(yaw), s = Math.sin(yaw), k = this.size, j = this.rest.joints, o = this.rows;
    for (let b = 0; b < BONES; b++) {
      const r = this.rot[b], a = this.at[b], g = b === B.HEAD ? this.headScale : 1, q = j[b], i = b * 12;
      // own space: a + r * g * (x - q), then size, turn and place
      const tx = a[0] - g * (r[0] * q[0] + r[3] * q[1] + r[6] * q[2]), ty = a[1] - g * (r[1] * q[0] + r[4] * q[1] + r[7] * q[2]), tz = a[2] - g * (r[2] * q[0] + r[5] * q[1] + r[8] * q[2]);
      for (let n = 0; n < 3; n++) {
        const x = r[n * 3] * g * k, y = r[n * 3 + 1] * g * k, z = r[n * 3 + 2] * g * k;
        o[i + n] = c * x - s * y; o[i + 4 + n] = s * x + c * y; o[i + 8 + n] = z;
      }
      o[i + 3] = (c * tx - s * ty) * k + root[0]; o[i + 7] = (s * tx + c * ty) * k + root[1]; o[i + 11] = tz * k + root[2];
    }
  }

  /** Model matrix of something held: its own frame placed in the frame of a bone. */
  hold(bone: number, offset: V3, turn: M3, root: V3, yaw: number, scale = 1): M4 {
    const r = m3mul(this.rot[bone], turn), a = add(this.at[bone], m3v(this.rot[bone], offset));
    const c = Math.cos(yaw), s = Math.sin(yaw), k = this.size, m = new Float32Array(16);
    for (let n = 0; n < 3; n++) { const x = r[n * 3] * scale, y = r[n * 3 + 1] * scale; m[n * 4] = c * x - s * y; m[n * 4 + 1] = s * x + c * y; m[n * 4 + 2] = r[n * 3 + 2] * scale; }
    m[12] = (c * a[0] - s * a[1]) * k + root[0]; m[13] = (s * a[0] + c * a[1]) * k + root[1]; m[14] = a[2] * k + root[2]; m[15] = 1;
    return m;
  }

  world(bone: number, root: V3, yaw: number): V3 {
    const a = this.at[bone], c = Math.cos(yaw), s = Math.sin(yaw), k = this.size;
    return [(c * a[0] - s * a[1]) * k + root[0], (s * a[0] + c * a[1]) * k + root[1], a[2] * k + root[2]];
  }
}
