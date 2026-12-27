// Pure math, coordinates, ground height, collision sliding, door discovery, and traffic
// for continuous 3D city exploration. Zero DOM/WebGL dependencies so everything is unit-testable.
import type { IGameEngine } from '../core/contracts';
import type { BuildingEntity } from '../core/types';
import { METRES_PER_TILE, TOWN_PLAN, TOWN_SKINS, skinCovers } from '../town/Town';
import { placesOf, type TownPlace } from '../town/Places';
import { CAR_ROUTES } from '../town/streets';
import { clamp, lerp, smooth, type V3 } from './math';

export interface TownOrigin {
  x: number;
  y: number;
}

export interface NavBitmap {
  x0: number;
  y0: number;
  s: number;
  w: number;
  h: number;
  blocked: Uint8Array;
}

export interface CityDoor {
  place: TownPlace;
  x: number;
  y: number;
  /** Outward-facing yaw in radians when stepping out of this door onto the street. */
  outYaw: number;
  /** Inward-facing yaw when looking toward the doorway. */
  inYaw: number;
}

export interface TrafficCar {
  kind: string;
  route: ReadonlyArray<readonly [number, number]>;
  leg: number;
  at: number;
  speed: number;
  stuck: number;
  x: number;
  y: number;
  yaw: number;
}

export interface TrainCarState {
  lib: string;
  x: number;
  y: number;
  yaw: number;
}

export const CITY_MIN_M = -146;
export const CITY_MAX_M = 146;

/** Converts RTS map tile coordinates (tx, ty) to 3D town metres (mx, my). */
export function tileToCity(tx: number, ty: number, origin: TownOrigin): [number, number] {
  return [(tx - origin.x) * METRES_PER_TILE - 150, (ty - origin.y) * METRES_PER_TILE - 150];
}

/** Converts 3D town metres (mx, my) back to RTS map tile coordinates (tx, ty). */
export function cityToTile(mx: number, my: number, origin: TownOrigin): [number, number] {
  return [origin.x + (mx + 150) / METRES_PER_TILE, origin.y + (my + 150) / METRES_PER_TILE];
}

/** True if RTS tile (tx, ty) lies inside or immediately bordering the 136x136 Turkish city plan. */
export function isInsideCityTiles(tx: number, ty: number, origin: TownOrigin | undefined, padTiles = 12): boolean {
  if (!origin) return false;
  return (
    tx >= origin.x - padTiles &&
    ty >= origin.y - padTiles &&
    tx <= origin.x + TOWN_PLAN.size + padTiles &&
    ty <= origin.y + TOWN_PLAN.size + padTiles
  );
}

/** Anchor position of a building in 3D town metres, matching PLAN_BUILDINGS & export_city3d.py 1:1. */
export function buildingCityAnchor(b: BuildingEntity, origin: TownOrigin): [number, number] {
  const tx = b.tileX + b.size * 0.5 + (b.offX ?? 0);
  const ty = b.tileY + b.sizeY * 0.5 + (b.offY ?? 0);
  return tileToCity(tx, ty, origin);
}

/** Distance from point (x, y) in metres to the stream centerline polyline. */
export function streamDistance(x: number, y: number, stream: ReadonlyArray<readonly [number, number]>): number {
  let best = 1e9;
  for (let i = 0; i < stream.length - 1; i++) {
    const [ax, ay] = stream[i];
    const [bx, by] = stream[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 1e-6 ? clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1) : 0;
    const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
    if (d < best) best = d;
  }
  return best;
}

/** Ground elevation z (metres) at (mx, my), including the depressed stream bed and flat bridge deck. */
export function cityGroundZ(x: number, y: number, stream: ReadonlyArray<readonly [number, number]>): number {
  // Concrete bridge across Atatürk Caddesi
  if (x >= 95.3 && x <= 110.7 && y >= 15.2 && y <= 28.8) return 0.03;
  if (x < 84 || stream.length < 2) return 0;
  const d = streamDistance(x, y, stream);
  if (d >= 5.0) return 0;
  const t = clamp((d - 2.4) / 2.6, 0, 1);
  return -1.25 * (1 - t * t * (3 - 2 * t));
}

/** Decodes a base64 MSB-first bitmask (packed with numpy.packbits) into a Uint8Array of 0/1 flags. */
export function decodeNavBitmap(raw: { x0: number; y0: number; s: number; w: number; h: number; b: string }): NavBitmap {
  const bytes = atob(raw.b);
  const total = raw.w * raw.h;
  const blocked = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    blocked[i] = (bytes.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1;
  }
  return { x0: raw.x0, y0: raw.y0, s: raw.s, w: raw.w, h: raw.h, blocked };
}

/** Dynamic + static 2D collision helper for walking around the 3D city. */
export class CityCollider {
  constructor(
    readonly nav: NavBitmap,
    readonly stream: ReadonlyArray<readonly [number, number]>,
  ) {}

  private isStaticBlocked(mx: number, my: number): boolean {
    const n = this.nav;
    const ix = Math.floor((mx - n.x0) / n.s);
    const iy = Math.floor((my - n.y0) / n.s);
    if (ix < 0 || iy < 0 || ix >= n.w || iy >= n.h) return true;
    return n.blocked[iy * n.w + ix] === 1;
  }

  /** Tests whether a single point (mx, my) lies inside any standing solid building or static obstacle. */
  isPointBlocked(mx: number, my: number, engine: IGameEngine, origin: TownOrigin): boolean {
    if (mx < CITY_MIN_M || mx > CITY_MAX_M || my < CITY_MIN_M || my > CITY_MAX_M) return true;
    if (this.isStaticBlocked(mx, my)) return true;
    const [tx, ty] = cityToTile(mx, my, origin);
    for (const b of engine.buildings.values()) {
      if (b.hp <= 0) continue;
      if (b.type === 'farm') continue;
      if (b.type === 'gate' && b.gateOpen) continue;
      const skin = b.skin ? TOWN_SKINS[b.skin] : undefined;
      if (skin?.open) continue;
      // Slightly inset by 0.08 tile (17cm) so doors and narrow alleys stay comfortably passable
      const pad = b.type === 'stone_wall' || b.type === 'palisade_wall' || b.type === 'gate' ? 0.0 : 0.08;
      if (tx >= b.tileX + pad && tx <= b.tileX + b.size - pad && ty >= b.tileY + pad && ty <= b.tileY + b.sizeY - pad) {
        if (!skin?.parts || skinCovers(b, skin, tx, ty)) return true;
      }
    }
    return false;
  }

  /** Circle-vs-world collision check around (mx, my) with radius r (metres). */
  isBlocked(mx: number, my: number, r: number, engine: IGameEngine, origin: TownOrigin): boolean {
    if (this.isPointBlocked(mx, my, engine, origin)) return true;
    const d = r * 0.7071;
    return (
      this.isPointBlocked(mx + r, my, engine, origin) ||
      this.isPointBlocked(mx - r, my, engine, origin) ||
      this.isPointBlocked(mx, my + r, engine, origin) ||
      this.isPointBlocked(mx, my - r, engine, origin) ||
      this.isPointBlocked(mx + d, my + d, engine, origin) ||
      this.isPointBlocked(mx - d, my + d, engine, origin) ||
      this.isPointBlocked(mx + d, my - d, engine, origin) ||
      this.isPointBlocked(mx - d, my - d, engine, origin)
    );
  }

  /** Moves (x, y) by (dx, dy) with sub-stepping and smooth wall sliding along X/Y. */
  moveWithSlide(
    x: number,
    y: number,
    dx: number,
    dy: number,
    radius: number,
    engine: IGameEngine,
    origin: TownOrigin,
  ): [number, number] {
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-5) return [x, y];
    const steps = Math.max(1, Math.ceil(dist / 0.22));
    const sx = dx / steps;
    const sy = dy / steps;
    let cx = x;
    let cy = y;
    for (let i = 0; i < steps; i++) {
      const nx = cx + sx;
      const ny = cy + sy;
      if (!this.isBlocked(nx, ny, radius, engine, origin)) {
        cx = nx;
        cy = ny;
      } else if (Math.abs(sx) > 1e-5 && !this.isBlocked(nx, cy, radius, engine, origin)) {
        cx = nx;
      } else if (Math.abs(sy) > 1e-5 && !this.isBlocked(cx, ny, radius, engine, origin)) {
        cy = ny;
      } else {
        // Gentle nudge off diagonal corners
        const alt1x = cx + sx * 0.5 - sy * 0.35;
        const alt1y = cy + sy * 0.5 + sx * 0.35;
        const alt2x = cx + sx * 0.5 + sy * 0.35;
        const alt2y = cy + sy * 0.5 - sx * 0.35;
        if (!this.isBlocked(alt1x, alt1y, radius, engine, origin)) {
          cx = alt1x;
          cy = alt1y;
        } else if (!this.isBlocked(alt2x, alt2y, radius, engine, origin)) {
          cx = alt2x;
          cy = alt2y;
        } else {
          break;
        }
      }
    }
    return [clamp(cx, CITY_MIN_M, CITY_MAX_M), clamp(cy, CITY_MIN_M, CITY_MAX_M)];
  }

  /** Finds the nearest walkable spot to (mx, my) so zooming in on a rooftop lands safely on the street. */
  findWalkableNear(mx: number, my: number, engine: IGameEngine, origin: TownOrigin, radius = 0.32): [number, number] {
    const x0 = clamp(mx, CITY_MIN_M + 1, CITY_MAX_M - 1);
    const y0 = clamp(my, CITY_MIN_M + 1, CITY_MAX_M - 1);
    if (!this.isBlocked(x0, y0, radius, engine, origin)) return [x0, y0];
    for (let r = 0.6; r <= 24; r += 0.6) {
      const n = Math.max(8, Math.round(r * 6));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const cx = clamp(x0 + Math.cos(a) * r, CITY_MIN_M + 1, CITY_MAX_M - 1);
        const cy = clamp(y0 + Math.sin(a) * r, CITY_MIN_M + 1, CITY_MAX_M - 1);
        if (!this.isBlocked(cx, cy, radius, engine, origin)) return [cx, cy];
      }
    }
    return [0, 8]; // Fallback: open Cumhuriyet Meydanı
  }

  /** Pulls a third-person camera forward if a solid building blocks the arm from target to eye. */
  clampCameraArm(target: V3, eye: V3, engine: IGameEngine, origin: TownOrigin): V3 {
    const dx = eye[0] - target[0];
    const dy = eye[1] - target[1];
    const dz = eye[2] - target[2];
    const L = Math.hypot(dx, dy, dz);
    if (L < 0.2) return eye;
    const steps = Math.max(4, Math.ceil(L / 0.35));
    let safeT = 1.0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = target[0] + dx * t;
      const py = target[1] + dy * t;
      const pz = target[2] + dz * t;
      const gz = cityGroundZ(px, py, this.stream);
      if (pz < gz + 0.25) {
        safeT = Math.min(safeT, Math.max(0.15, (i - 1) / steps));
        break;
      }
      // Only clip against solid building walls (not low benches/tree trunks) when camera is below roofline (~8m)
      if (pz < 9.0 && this.isInsideSolidBuilding(px, py, engine, origin)) {
        safeT = Math.min(safeT, Math.max(0.12, (i - 1.2) / steps));
        break;
      }
    }
    const out: V3 = [
      target[0] + dx * safeT,
      target[1] + dy * safeT,
      Math.max(cityGroundZ(target[0] + dx * safeT, target[1] + dy * safeT, this.stream) + 0.28, target[2] + dz * safeT),
    ];
    return out;
  }

  private isInsideSolidBuilding(mx: number, my: number, engine: IGameEngine, origin: TownOrigin): boolean {
    const [tx, ty] = cityToTile(mx, my, origin);
    for (const b of engine.buildings.values()) {
      if (b.hp <= 0 || b.type === 'farm') continue;
      const skin = b.skin ? TOWN_SKINS[b.skin] : undefined;
      if (skin?.open) continue;
      if (tx >= b.tileX && tx <= b.tileX + b.size && ty >= b.tileY && ty <= b.tileY + b.sizeY) {
        if (!skin?.parts || skinCovers(b, skin, tx, ty)) return true;
      }
    }
    return false;
  }
}

/** Collects all enterable building doors & outdoor activity spots in city metre coordinates. */
export function findCityDoors(engine: IGameEngine, origin: TownOrigin): CityDoor[] {
  const humanTeam = engine.players[engine.humanPlayerId]?.team;
  const doors: CityDoor[] = [];
  for (const b of engine.buildings.values()) {
    if (b.hp <= 0 || !b.constructed) continue;
    const owner = engine.players[b.ownerId];
    if (owner && humanTeam !== undefined && owner.team !== humanTeam) continue;
    const places = placesOf(b);
    if (!places.length) continue;
    const [bx, by] = buildingCityAnchor(b, origin);
    for (const p of places) {
      const [dx, dy] = tileToCity(p.x, p.y, origin);
      // Outward vector points away from building center toward the street
      const vx = dx - bx;
      const vy = dy - by;
      const outYaw = Math.hypot(vx, vy) > 0.2 ? Math.atan2(vy, vx) : Math.PI * 0.5;
      doors.push({
        place: p,
        x: dx,
        y: dy,
        outYaw,
        inYaw: outYaw + Math.PI,
      });
    }
  }
  return doors;
}

/** Live road traffic and passing freight train simulated in 3D city metres, mirroring TownLife.ts. */
export class CityTraffic {
  readonly cars: TrafficCar[] = [];
  trainX = -320;
  private seeded = false;

  reset(): void {
    this.cars.length = 0;
    this.seeded = false;
    this.trainX = -260;
  }

  private init(): void {
    this.seeded = true;
    const kinds = ['car0', 'car9', 'car8', 'car2', 'tractor', 'car11', 'car6', 'bus', 'car1', 'car5'];
    let seed = 20261;
    const next = () => {
      seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x297a2d39) | 0;
      const t = Math.imul(seed ^ (seed >>> 12), 0x297a2d39);
      return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 10; i++) {
      const route = CAR_ROUTES[i % CAR_ROUTES.length];
      const car: TrafficCar = {
        kind: kinds[i % kinds.length],
        route,
        leg: 0,
        at: 0,
        speed: 5.5,
        stuck: 0,
        x: route[0][0],
        y: route[0][1],
        yaw: 0,
      };
      this.placeOnRoute(car, next());
      this.cars.push(car);
    }
  }

  private placeOnRoute(car: TrafficCar, share: number): void {
    const r = car.route;
    let total = 0;
    const lens: number[] = [];
    for (let i = 0; i < r.length - 1; i++) {
      const l = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]);
      lens.push(l);
      total += l;
    }
    let left = total * share;
    car.leg = 0;
    while (car.leg < lens.length - 1 && left > lens[car.leg]) left -= lens[car.leg++];
    car.at = left;
    car.speed = 5.5;
    const a = r[car.leg];
    const b = r[car.leg + 1];
    car.yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const l = Math.max(0.01, lens[car.leg]);
    car.x = a[0] + ((b[0] - a[0]) / l) * car.at;
    car.y = a[1] + ((b[1] - a[1]) / l) * car.at;
  }

  update(dt: number, obstacles: ReadonlyArray<readonly [number, number]>): void {
    if (!this.seeded) this.init();
    if (dt <= 0) return;

    // Update road traffic (speeds in m/s: 2.2 * tile speeds from TownLife.ts)
    for (const c of this.cars) {
      const r = c.route;
      const a = r[c.leg];
      const b = r[c.leg + 1];
      const l = Math.max(0.01, Math.hypot(b[0] - a[0], b[1] - a[1]));
      const dx = (b[0] - a[0]) / l;
      const dy = (b[1] - a[1]) / l;
      c.x = a[0] + dx * c.at;
      c.y = a[1] + dy * c.at;

      const top = c.kind === 'tractor' ? 3.8 : c.kind === 'bus' ? 5.9 : 7.2;
      const long = c.kind === 'tractor' ? 7.8 : c.kind === 'bus' ? 7.4 : 4.6;
      let room = Infinity;
      for (let i = 0; i < obstacles.length; i++) {
        const px = obstacles[i][0] - c.x;
        const py = obstacles[i][1] - c.y;
        const fwd = px * dx + py * dy;
        if (fwd > 0.4 && Math.abs(px * dy - py * dx) < 1.85) {
          const d = fwd - 1.4;
          if (d < room) room = d;
        }
      }
      for (const o of this.cars) {
        if (o !== c && Math.cos(o.yaw - c.yaw) > -0.5) {
          const px = o.x - c.x;
          const py = o.y - c.y;
          const fwd = px * dx + py * dy;
          if (fwd > 0.4 && Math.abs(px * dy - py * dx) < 1.5) {
            const d = fwd - 2.6;
            if (d < room) room = d;
          }
        }
      }
      const nextPt = r[c.leg + 2];
      const bend =
        nextPt && Math.abs(Math.atan2(nextPt[1] - b[1], nextPt[0] - b[0]) - Math.atan2(dy, dx)) > 0.3
          ? 2.4 + (l - c.at) * 0.7
          : Infinity;
      const goal = c.stuck > 5 ? top * 0.45 : Math.max(0, Math.min(top, bend, (room - long * 0.5) * 1.6));
      c.stuck = goal < 0.2 ? c.stuck + dt : Math.max(0, c.stuck - dt * 6);
      c.speed += clamp(goal - c.speed, -18 * dt, 5.2 * dt);
      c.at += c.speed * dt;
      if (c.at >= l) {
        c.at -= l;
        if (++c.leg >= r.length - 1) {
          this.placeOnRoute(c, 0);
          continue;
        }
      }
      const want = Math.atan2(dy, dx);
      const diff = Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw));
      c.yaw += diff * Math.min(1, dt * 5);
    }

    // Passing freight train along y = -113.6m (eastbound at 9.7 m/s)
    this.trainX += dt * 9.7;
    if (this.trainX > 360) this.trainX = -240;
  }

  trainCars(): TrainCarState[] {
    const names = ['loco', 'vagon_0', 'vagon_1', 'vagon_3'];
    const backs = [0, 13.4, 25.8, 38.2];
    const out: TrainCarState[] = [];
    for (let i = 0; i < names.length; i++) {
      const x = this.trainX - backs[i];
      if (x > -190 && x < 190) out.push({ lib: names[i], x, y: -113.6, yaw: 0 });
    }
    return out;
  }
}

/** Analytical 6-direction outdoor ambient probe for Stage.pMan skeletal people in the 3D city. */
export function fillOutdoorProbe(
  out: Float32Array,
  skyTop: V3,
  skyHor: V3,
  groundAmb: V3,
  night: number,
  x: number,
  y: number,
  lamps: ReadonlyArray<readonly number[]>,
): void {
  // +X, -X, +Y, -Y receive warm horizon/sky mix; +Z receives skyTop; -Z receives groundAmb
  const sideR = lerp(skyHor[0], groundAmb[0], 0.35);
  const sideG = lerp(skyHor[1], groundAmb[1], 0.35);
  const sideB = lerp(skyHor[2], groundAmb[2], 0.35);
  for (let i = 0; i < 4; i++) {
    out[i * 3] = sideR;
    out[i * 3 + 1] = sideG;
    out[i * 3 + 2] = sideB;
  }
  out[12] = skyTop[0] * 0.95;
  out[13] = skyTop[1] * 0.95;
  out[14] = skyTop[2] * 0.95;
  out[15] = groundAmb[0] * 0.85;
  out[16] = groundAmb[1] * 0.85;
  out[17] = groundAmb[2] * 0.85;

  if (night > 0.08) {
    const nAmt = smooth(0.08, 0.55, night);
    for (let i = 0; i < lamps.length; i++) {
      const L = lamps[i];
      const dx = L[0] - x;
      const dy = L[1] - y;
      const r = L[3];
      const d2 = dx * dx + dy * dy + (L[2] - 1.0) * (L[2] - 1.0);
      if (d2 > r * r) continue;
      const att = (1 - Math.sqrt(d2) / r) / (1 + d2 * 0.12) * nAmt * 1.4;
      const lr = L[4] * att;
      const lg = L[5] * att;
      const lb = L[6] * att;
      for (let d = 0; d < 6; d++) {
        const w = d === 4 ? 1.15 : d === 5 ? 0.35 : 0.75;
        out[d * 3] += lr * w;
        out[d * 3 + 1] += lg * w;
        out[d * 3 + 2] += lb * w;
      }
    }
  }
}
