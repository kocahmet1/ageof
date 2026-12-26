// Vectors and matrices for the close-up view. Metres; x forward, y left, z up. Matrices are column-major.
export type V3 = [number, number, number];
export type M4 = Float32Array;

export const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a); return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1]; };
export const mix3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
/** Shortest way round from one angle to another. */
export const turn = (from: number, to: number): number => { let d = (to - from) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };

/** Rotation as nine numbers, column by column. */
export type M3 = [number, number, number, number, number, number, number, number, number];
export const I3: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const m3mul = (a: M3, b: M3): M3 => {
  const r = new Array(9) as unknown as M3;
  for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) r[c * 3 + i] = a[i] * b[c * 3] + a[3 + i] * b[c * 3 + 1] + a[6 + i] * b[c * 3 + 2];
  return r;
};
export const m3v = (m: M3, v: V3): V3 => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
export const m3t = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
/** Nod (positive looks down), lean toward the left shoulder, turn to the left. */
export const euler = (pitch: number, roll: number, yaw: number): M3 => {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const P: M3 = [cp, 0, -sp, 0, 1, 0, sp, 0, cp], R: M3 = [1, 0, 0, 0, cr, -sr, 0, sr, cr], Y: M3 = [cy, sy, 0, -sy, cy, 0, 0, 0, 1];
  return m3mul(Y, m3mul(P, R));
};
/** Frame with its first axis along a and its second as close to b as can be. */
export const frame = (a: V3, b: V3): M3 => {
  const x = norm(a);
  let y = sub(b, mul(x, dot(b, x)));
  if (len(y) < 1e-4) y = Math.abs(x[2]) < 0.9 ? cross(x, [0, 0, 1]) : cross(x, [0, 1, 0]);
  y = norm(y);
  const z = cross(x, y);
  return [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]];
};

export const m4 = (): M4 => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
export const m4mul = (a: M4, b: M4, o: M4 = new Float32Array(16)): M4 => {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
export const perspective = (fov: number, aspect: number, near: number, far: number): M4 => {
  const f = 1 / Math.tan(fov / 2), m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = (2 * far * near) / (near - far);
  return m;
};
export const ortho = (w: number, h: number, near: number, far: number): M4 => {
  const m = m4(); m[0] = 1 / w; m[5] = 1 / h; m[10] = -2 / (far - near); m[14] = -(far + near) / (far - near); return m;
};
export const lookAt = (eye: V3, at: V3, up: V3 = [0, 0, 1]): M4 => {
  const f = norm(sub(at, eye));
  let r = cross(f, up);
  if (len(r) < 1e-4) r = cross(f, [1, 0, 0]);
  r = norm(r);
  const u = cross(r, f), m = m4();
  m[0] = r[0]; m[4] = r[1]; m[8] = r[2]; m[12] = -dot(r, eye);
  m[1] = u[0]; m[5] = u[1]; m[9] = u[2]; m[13] = -dot(u, eye);
  m[2] = -f[0]; m[6] = -f[1]; m[10] = -f[2]; m[14] = dot(f, eye);
  return m;
};
export const invert = (a: M4): M4 => {
  const o = new Float32Array(16);
  const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
  const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
  const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
  return o;
};
export const m4point = (m: M4, p: V3): [number, number, number, number] => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15],
];
/** Placed at p, turned by yaw. */
export const place = (p: V3, yaw = 0, s = 1): M4 => {
  const m = m4(), c = Math.cos(yaw) * s, q = Math.sin(yaw) * s;
  m[0] = c; m[1] = q; m[4] = -q; m[5] = c; m[10] = s; m[12] = p[0]; m[13] = p[1]; m[14] = p[2];
  return m;
};
export const fromM3 = (r: M3, p: V3, s = 1): M4 => {
  const m = m4();
  for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) m[c * 4 + i] = r[c * 3 + i] * s;
  m[12] = p[0]; m[13] = p[1]; m[14] = p[2];
  return m;
};

/** Repeatable dice: the same key always gives the same number, 0..1. */
export const dice = (...key: number[]): number => {
  let h = 0x811c9dc5;
  for (const k of key) { h ^= (k * 1000003) | 0; h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16; }
  return (h >>> 0) / 4294967296;
};
/** Wandering value between -1 and 1. */
export const wander = (t: number, seed: number): number => {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return lerp(dice(i, seed, 77), dice(i + 1, seed, 77), u) * 2 - 1;
};
