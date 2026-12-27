// Movement in metres in the close-up coordinate system (+Y is left).
import { graphics } from '../render/GraphicsSettings';
import { clamp, norm, type V3 } from './math';

export type Ground = (x: number, y: number) => boolean;

export function walkStep(x: number, y: number, yaw: number, keys: ReadonlySet<string>, distance: number, free: Ground): [number, number] {
  const forward = +keys.has('KeyW') - +keys.has('KeyS');
  const left = +keys.has('KeyA') - +keys.has('KeyD');
  if ((!forward && !left) || distance <= 0) return [x, y];
  // Permit sliding along an obstruction. Substeps are smaller than a cell,
  // even at double game speed and during long frames.
  const steps = Math.ceil(distance / 0.04);
  const step = distance / (steps * Math.hypot(forward, left));
  const dx = (Math.cos(yaw) * forward - Math.sin(yaw) * left) * step;
  const dy = (Math.sin(yaw) * forward + Math.cos(yaw) * left) * step;
  for (let i = 0; i < steps; i++) {
    if (dx && free(x + dx, y)) x += dx;
    if (dy && free(x, y + dy)) y += dy;
  }
  return [x, y];
}

export function nearestGround(x: number, y: number, free: Ground): [number, number] | null {
  if (free(x, y)) return [x, y];
  for (let r = 0.4; r < 27; r += 0.4) {
    for (let i = 0; i < 48; i++) {
      const a = Math.PI * (i / 24 - 0.25);
      const u = x + r * Math.cos(a), v = y + r * Math.sin(a);
      if (free(u, v)) return [u, v];
    }
  }
  return null;
}

export class WalkCamera {
  x = 0; y = 0; z = 1.64;
  yaw = 0; pitch = 0;
  private stride = 0;
  private bob = 0;
  private readonly reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  start(x: number, y: number, yaw: number, height = 1.64): void {
    this.x = x; this.y = y; this.z = height;
    this.yaw = yaw; this.pitch = 0.045;
    this.stride = this.bob = 0;
  }
  look(dx: number, dy: number): void {
    this.yaw -= dx * 0.004;
    this.pitch = clamp(this.pitch + dy * 0.004, -1.32, 1.37);
  }
  turn(keys: ReadonlySet<string>, dt: number): void {
    this.look((+keys.has('ArrowRight') - +keys.has('ArrowLeft')) * dt * 450,
      (+keys.has('ArrowDown') - +keys.has('ArrowUp')) * dt * 320);
  }
  move(x: number, y: number, dt: number): void {
    const d = Math.hypot(x - this.x, y - this.y);
    this.x = x; this.y = y;
    this.stride += d * Math.PI / 0.74;
    const amount = this.reduceMotion || !graphics.current.shake ? 0 : clamp(d / Math.max(dt * 1.4, 0.001));
    this.bob += (amount - this.bob) * (1 - Math.exp(-dt * 10));
  }
  lens() {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), sway = 0.019 * this.bob * Math.sin(this.stride);
    const eye: V3 = [this.x - s * sway, this.y + c * sway, this.z - 0.016 * this.bob * Math.cos(2 * this.stride)];
    const f = norm([c, s, -Math.tan(this.pitch)]);
    const at: V3 = [eye[0] + f[0], eye[1] + f[1], eye[2] + f[2]];
    return { eye, at, fov: 1.04, firstPerson: true };
  }
}
