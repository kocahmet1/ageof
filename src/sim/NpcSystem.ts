// Deterministic simulation of uncontrollable, vulnerable town civilians (NPCs).
// Both Türkiye's Anatolian district town and rival Post-Imperial cities have living
// townsfolk who stroll streets, browse markets, play in yards/pitches, flee when
// attacked or caught near fighting, and die with exact villager durability.

import { SeededRNG } from '../core/rng';
import type { NpcProfile, NpcRole, TownBallState, UnitEntity } from '../core/types';
import { CAR_ROUTES, WALK_EDGES, WALK_POINTS } from '../town/streets';
import type { GameEngine } from './GameEngine';
import { UNITS } from './GameData';

const M = 1 / 2.2;
const T = (v: number): number => (v + 150) * M;

const STROLLERS = 26;
const YARD: readonly [number, number, number, number] = [T(-18), T(-60), T(5), T(-47)];
const PITCH: readonly [number, number, number, number] = [T(-37.2), T(-73.6), T(-26.2), T(-48.4)];

const WALK_LINKS: number[][] = (() => {
  const links = WALK_POINTS.map(() => [] as number[]);
  for (const [a, b] of WALK_EDGES) {
    links[a].push(b);
    links[b].push(a);
  }
  return links;
})();

const BUSY_POINTS: number[] = WALK_POINTS.flatMap((p, i) => Array<number>(p[2]).fill(i));
const STEER_OFFSETS: readonly number[] = [0, 0.55, -0.55, 1.15, -1.15, 1.8, -1.8];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createNpcUnit(
  engine: GameEngine,
  x: number,
  y: number,
  facing: number,
  npc: NpcProfile
): UnitEntity {
  const factionPlayer = engine.players[npc.factionId];
  const stats = engine.getResolvedUnitStats(npc.factionId, 'civilian');
  const maxHp = factionPlayer ? stats.hp : UNITS.civilian.hp;

  const unit: UnitEntity = {
    kind: 'unit',
    id: engine.allocateEntityId(),
    ownerId: -1,
    type: 'civilian',
    x,
    y,
    prevX: x,
    prevY: y,
    vx: 0,
    vy: 0,
    facing,
    hp: maxHp,
    maxHp,
    stance: 'no_attack',
    animState: 'idle',
    animTime: 0,
    order: { type: 'idle' },
    path: [],
    pathIndex: 0,
    attackCooldown: 0,
    gatherTimer: 0,
    carryType: null,
    carryAmount: 0,
    carryingRelic: false,
    faith: 0,
    conversionProgress: 0,
    garrisonedInId: null,
    garrisonedUnitIds: [],
    lastDamagedTick: -9999,
    idleSinceTick: engine.tick,
    homeX: npc.homeX,
    homeY: npc.homeY,
    hitFlashTimer: 0,
    kills: 0,
    npc,
  };
  engine.registerNpcUnit(unit);
  return unit;
}

/** Spawns the 37 living townsfolk of Türkiye's district town (26 strollers, 5 schoolyard kids, 6 pitch players). */
export function spawnTurkishTownNpcs(
  engine: GameEngine,
  factionId: number,
  ox: number,
  oy: number
): void {
  const rng = new SeededRNG((engine.config.seed ^ 20261) >>> 0);

  // 26 pavement strollers concentrated in the square, bazaar, and shops
  for (let i = 0; i < STROLLERS; i++) {
    const from = BUSY_POINTS[rng.int(0, BUSY_POINTS.length - 1)];
    const adj = WALK_LINKS[from];
    const to = adj.length > 0 ? adj[rng.int(0, adj.length - 1)] : from;
    const k = rng.next();
    const a = WALK_POINTS[from];
    const b = WALK_POINTS[to];
    const rawX = ox + T(a[0] + (b[0] - a[0]) * k);
    const rawY = oy + T(a[1] + (b[1] - a[1]) * k);
    const pos = engine.isTilePassable(Math.floor(rawX), Math.floor(rawY))
      ? { x: rawX, y: rawY }
      : engine.findSafeSpawnNear(rawX, rawY);

    createNpcUnit(engine, pos.x, pos.y, rng.range(0, Math.PI * 2), {
      factionId,
      style: i % 10,
      scale: 1,
      role: 'stroller',
      from,
      to,
      side: rng.range(-0.3, 0.3),
      rest: 0,
      homeX: pos.x,
      homeY: pos.y,
      walkSpeed: rng.range(0.5, 0.66),
    });
  }

  // 5 schoolyard children
  for (let i = 0; i < 5; i++) {
    const rawX = ox + rng.range(YARD[0], YARD[2]);
    const rawY = oy + rng.range(YARD[1], YARD[3]);
    const pos = engine.isTilePassable(Math.floor(rawX), Math.floor(rawY))
      ? { x: rawX, y: rawY }
      : engine.findSafeSpawnNear(rawX, rawY);

    createNpcUnit(engine, pos.x, pos.y, rng.range(0, Math.PI * 2), {
      factionId,
      style: 10 + (i % 2),
      scale: 0.7,
      role: 'yard',
      rest: rng.range(0, 1.5),
      homeX: pos.x,
      homeY: pos.y,
      walkSpeed: rng.range(0.8, 1.15),
    });
  }

  // 6 Halı Saha football players (3 red vs 3 blue)
  for (let i = 0; i < 6; i++) {
    const rawX = ox + rng.range(PITCH[0] + 0.4, PITCH[2] - 0.4);
    const rawY = oy + rng.range(PITCH[1] + 0.6, PITCH[3] - 0.6);
    const pos = engine.isTilePassable(Math.floor(rawX), Math.floor(rawY))
      ? { x: rawX, y: rawY }
      : engine.findSafeSpawnNear(rawX, rawY);

    createNpcUnit(engine, pos.x, pos.y, rng.range(0, Math.PI * 2), {
      factionId,
      style: 12 + (i % 2),
      scale: 1,
      role: 'pitch',
      rest: 0,
      homeX: pos.x,
      homeY: pos.y,
      walkSpeed: rng.range(1.1, 1.4),
    });
  }

  engine.setTownBall({
    x: ox + (PITCH[0] + PITCH[2]) * 0.5,
    y: oy + (PITCH[1] + PITCH[3]) * 0.5,
    vx: 0,
    vy: 0,
  });
}

/** Spawns living townsfolk strolling around a rival medieval city or secondary Turkish outpost. */
export function spawnCityTownsfolkNpcs(
  engine: GameEngine,
  factionId: number,
  centerX: number,
  centerY: number,
  count: number,
  styleCount: number
): void {
  const rng = new SeededRNG(((engine.config.seed ^ (0x4a7c15 * (factionId + 2))) >>> 0) || 1337);
  const anchors = collectFactionPlazaPoints(engine, factionId, centerX, centerY);
  if (anchors.length === 0) {
    anchors.push({ x: centerX, y: centerY });
  }

  for (let i = 0; i < count; i++) {
    const anchor = anchors[i % anchors.length];
    const jitterAngle = rng.range(0, Math.PI * 2);
    const jitterR = rng.range(0.6, 2.6);
    const pos = engine.findSafeSpawnNear(
      clamp(anchor.x + Math.cos(jitterAngle) * jitterR, 3, engine.mapWidth - 3),
      clamp(anchor.y + Math.sin(jitterAngle) * jitterR, 3, engine.mapHeight - 3)
    );
    const dest = anchors[rng.int(0, anchors.length - 1)];

    createNpcUnit(engine, pos.x, pos.y, rng.range(0, Math.PI * 2), {
      factionId,
      style: i % styleCount,
      scale: 1,
      role: 'medieval_town',
      rest: rng.range(0, 2.5),
      homeX: centerX,
      homeY: centerY,
      goalX: dest.x,
      goalY: dest.y,
      walkSpeed: rng.range(0.52, 0.7),
      patrolIndex: i % anchors.length,
    });
  }
}

function collectFactionPlazaPoints(
  engine: GameEngine,
  factionId: number,
  fallbackX: number,
  fallbackY: number
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (const b of engine.buildings.values()) {
    if (b.ownerId !== factionId || !b.constructed || b.type === 'farm') continue;
    const candidates: Array<[number, number]> = [
      [b.tileX + b.size * 0.5, b.tileY + b.sizeY + 0.9],
      [b.tileX + b.size + 0.9, b.tileY + b.sizeY * 0.5],
      [b.tileX - 0.9, b.tileY + b.sizeY * 0.5],
      [b.tileX + b.size * 0.5, b.tileY - 0.9],
    ];
    for (const [cx, cy] of candidates) {
      const tx = Math.floor(cx);
      const ty = Math.floor(cy);
      if (tx >= 2 && ty >= 2 && tx < engine.mapWidth - 2 && ty < engine.mapHeight - 2 && engine.isTilePassable(tx, ty)) {
        pts.push({ x: cx, y: cy });
        break;
      }
    }
  }
  if (pts.length === 0) {
    const safe = engine.findSafeSpawnNear(fallbackX, fallbackY);
    pts.push(safe);
  }
  return pts;
}

let lastAlertTick = -1;
const alertedCellsThisTick = new Set<number>();

/** Triggers panic/fleeing on an attacked NPC and nearby civilians of the same town. */
export function alertNpcDanger(
  engine: GameEngine,
  factionId: number,
  originX: number,
  originY: number,
  threatX: number,
  threatY: number,
  radius = 7.5
): void {
  if (engine.npcUnits.size === 0) return;
  if (engine.tick !== lastAlertTick) {
    lastAlertTick = engine.tick;
    alertedCellsThisTick.clear();
  }
  const cellKey =
    ((factionId & 0xf) << 20) |
    (((Math.floor(originX) >> 2) & 0x3ff) << 10) |
    ((Math.floor(originY) >> 2) & 0x3ff);
  if (alertedCellsThisTick.has(cellKey)) return;
  alertedCellsThisTick.add(cellKey);

  const rSq = radius * radius;
  engine.forEachUnitInRadius(originX, originY, radius, (u) => {
    if (!u.npc || u.npc.factionId !== factionId || u.garrisonedInId !== null) return;
    const dx = u.x - originX;
    const dy = u.y - originY;
    if (dx * dx + dy * dy <= rSq) {
      u.npc.panicTimer = Math.max(u.npc.panicTimer ?? 0, 6.0);
      u.npc.threatX = threatX;
      u.npc.threatY = threatY;
      u.npc.rest = 0;
    }
  });
}

export class NpcSystem {
  private readonly factionAnchors = new Map<number, { tick: number; pts: Array<{ x: number; y: number }> }>();
  private readonly dirBuf: [number, number] = [0, 0];

  clear(): void {
    this.factionAnchors.clear();
  }

  update(engine: GameEngine, dt: number): void {
    if (engine.npcUnits.size === 0) return;

    const origin = engine.config.townOrigin;
    const ox = origin?.x ?? 0;
    const oy = origin?.y ?? 0;

    // Identify the 2 closest living pitch players to the ball without heap allocations
    let chaser1Id = -1;
    let chaser2Id = -1;
    if (origin && engine.townBall) {
      this.stepBall(engine.townBall, ox, oy, dt);
      const bx = engine.townBall.x;
      const by = engine.townBall.y;
      let d1 = Infinity;
      let d2 = Infinity;
      for (const u of engine.npcUnits) {
        const npc = u.npc;
        if (!npc || npc.role !== 'pitch' || (npc.panicTimer ?? 0) > 0 || u.knockedDownAt !== undefined) continue;
        const dx = bx - u.x;
        const dy = by - u.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < d1) {
          d2 = d1;
          chaser2Id = chaser1Id;
          d1 = dSq;
          chaser1Id = u.id;
        } else if (dSq < d2) {
          d2 = dSq;
          chaser2Id = u.id;
        }
      }
    }

    for (const u of engine.npcUnits) {
      const npc = u.npc;
      if (!npc || u.garrisonedInId !== null) continue;

      u.prevX = u.x;
      u.prevY = u.y;
      u.animTime += dt;

      if (u.knockedDownAt !== undefined || (u.stunUntil !== undefined && engine.tick < u.stunUntil)) {
        u.vx = 0;
        u.vy = 0;
        continue;
      }

      // Periodically notice hostile military units approaching nearby
      if ((engine.tick + u.id) % 10 === 0) {
        this.scanNearbyThreat(engine, u, npc);
      }

      let vx = 0;
      let vy = 0;
      let speed = npc.walkSpeed;

      if ((npc.panicTimer ?? 0) > 0) {
        npc.panicTimer = Math.max(0, (npc.panicTimer ?? 0) - dt);
        const fleeSpeed = Math.max(1.18, engine.getResolvedUnitStats(npc.factionId, 'civilian').speed);
        speed = fleeSpeed;
        const awayX = u.x - (npc.threatX ?? u.x + 0.1);
        const awayY = u.y - (npc.threatY ?? u.y + 0.1);
        const baseAngle = Math.hypot(awayX, awayY) > 0.05 ? Math.atan2(awayY, awayX) : u.facing;
        const dir = this.steerPassable(engine, u.x, u.y, baseAngle, speed * dt + 0.45);
        vx = dir[0];
        vy = dir[1];
      } else if ((npc.rest ?? 0) > 0) {
        npc.rest = Math.max(0, (npc.rest ?? 0) - dt);
      } else if (npc.role === 'stroller' && origin) {
        const dir = this.stepStroller(engine, u, npc, ox, oy, dt);
        vx = dir[0];
        vy = dir[1];
      } else if (npc.role === 'yard' && origin) {
        const dir = this.stepYard(engine, u, npc, ox, oy);
        vx = dir[0];
        vy = dir[1];
      } else if (npc.role === 'pitch' && origin) {
        const dir = this.stepPitch(engine, u, npc, ox, oy, chaser1Id, chaser2Id);
        vx = dir[0];
        vy = dir[1];
      } else {
        const dir = this.stepCityTownsfolk(engine, u, npc);
        vx = dir[0];
        vy = dir[1];
      }

      const moving = vx !== 0 || vy !== 0;
      if (moving) {
        const stepX = vx * speed * dt;
        const stepY = vy * speed * dt;
        const nextX = clamp(u.x + stepX, 1.5, engine.mapWidth - 1.5);
        const nextY = clamp(u.y + stepY, 1.5, engine.mapHeight - 1.5);
        const canStep = engine.isTilePassable(Math.floor(nextX), Math.floor(nextY));
        if (canStep) {
          u.x = nextX;
          u.y = nextY;
          u.vx = vx * speed;
          u.vy = vy * speed;
          const want = Math.atan2(vy, vx);
          const turn = Math.atan2(Math.sin(want - u.facing), Math.cos(want - u.facing));
          u.facing += turn * Math.min(1, dt * 7.5);
          u.animState = 'walk';
        } else {
          // Smoothly steer around newly built walls/buildings
          const steer = this.steerPassable(engine, u.x, u.y, Math.atan2(vy, vx), speed * dt + 0.4);
          if (steer[0] !== 0 || steer[1] !== 0) {
            u.x = clamp(u.x + steer[0] * speed * dt, 1.5, engine.mapWidth - 1.5);
            u.y = clamp(u.y + steer[1] * speed * dt, 1.5, engine.mapHeight - 1.5);
            u.vx = steer[0] * speed;
            u.vy = steer[1] * speed;
            const want = Math.atan2(steer[1], steer[0]);
            const turn = Math.atan2(Math.sin(want - u.facing), Math.cos(want - u.facing));
            u.facing += turn * Math.min(1, dt * 7.5);
            u.animState = 'walk';
          } else {
            u.vx = 0;
            u.vy = 0;
            u.animState = 'idle';
            npc.goalX = undefined;
            npc.goalY = undefined;
            npc.rest = 0.6;
          }
        }
      } else {
        u.vx = 0;
        u.vy = 0;
        u.animState = 'idle';
      }
    }
  }

  private scanNearbyThreat(engine: GameEngine, u: UnitEntity, npc: NpcProfile): void {
    const myTeam = engine.getUnitTeam(u);
    let nearestDistSq = 5.5 * 5.5;
    let threatX = 0;
    let threatY = 0;
    let found = false;

    engine.forEachUnitInRadius(u.x, u.y, 5.5, (other) => {
      if (other.garrisonedInId !== null || other.npc) return;
      if (engine.getUnitTeam(other) === myTeam) return;
      if (UNITS[other.type].attack <= 0) return;
      const dx = other.x - u.x;
      const dy = other.y - u.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < nearestDistSq) {
        nearestDistSq = dSq;
        threatX = other.x;
        threatY = other.y;
        found = true;
      }
    });

    if (found) {
      npc.panicTimer = Math.max(npc.panicTimer ?? 0, 4.5);
      npc.threatX = threatX;
      npc.threatY = threatY;
      npc.rest = 0;
    }
  }

  private steerPassable(
    engine: GameEngine,
    x: number,
    y: number,
    angle: number,
    lookAhead: number
  ): [number, number] {
    for (let i = 0; i < STEER_OFFSETS.length; i++) {
      const a = angle + STEER_OFFSETS[i];
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const tx = Math.floor(x + cx * lookAhead);
      const ty = Math.floor(y + cy * lookAhead);
      if (
        tx >= 1 &&
        ty >= 1 &&
        tx < engine.mapWidth - 1 &&
        ty < engine.mapHeight - 1 &&
        engine.isTilePassable(tx, ty)
      ) {
        this.dirBuf[0] = cx;
        this.dirBuf[1] = cy;
        return this.dirBuf;
      }
    }
    this.dirBuf[0] = 0;
    this.dirBuf[1] = 0;
    return this.dirBuf;
  }

  private stepStroller(
    engine: GameEngine,
    u: UnitEntity,
    npc: NpcProfile,
    ox: number,
    oy: number,
    _dt: number
  ): [number, number] {
    const fromIdx = npc.from ?? 0;
    const toIdx = npc.to ?? 0;
    const a = WALK_POINTS[fromIdx];
    const b = WALK_POINTS[toIdx];
    const ax = ox + T(a[0]);
    const ay = oy + T(a[1]);
    const bx = ox + T(b[0]);
    const by = oy + T(b[1]);
    const segLen = Math.max(0.01, Math.hypot(bx - ax, by - ay));
    const nx = -(by - ay) / segLen;
    const ny = (bx - ax) / segLen;
    const side = npc.side ?? 0;
    const gx = bx + nx * side - u.x;
    const gy = by + ny * side - u.y;
    const far = Math.hypot(gx, gy);

    if (far < 0.16) {
      const back = fromIdx;
      const links = WALK_LINKS[toIdx];
      let forwardCount = 0;
      for (let i = 0; i < links.length; i++) {
        if (links[i] !== back) forwardCount++;
      }
      npc.from = toIdx;
      if (forwardCount > 0) {
        let pick = engine.rng.int(0, forwardCount - 1);
        for (let i = 0; i < links.length; i++) {
          if (links[i] === back) continue;
          if (pick-- === 0) {
            npc.to = links[i];
            break;
          }
        }
      } else {
        npc.to = back;
      }
      const browse = b[3] ?? 0;
      if (engine.rng.next() < 0.16 + browse) {
        npc.rest = engine.rng.range(2, 6 + browse * 12);
        u.facing = browse
          ? -Math.PI / 2 + (engine.rng.next() < 0.5 ? 0 : Math.PI)
          : u.facing + engine.rng.range(-1.4, 1.4);
      }
      this.dirBuf[0] = 0;
      this.dirBuf[1] = 0;
      return this.dirBuf;
    }
    this.dirBuf[0] = gx / far;
    this.dirBuf[1] = gy / far;
    return this.dirBuf;
  }

  private stepYard(
    engine: GameEngine,
    u: UnitEntity,
    npc: NpcProfile,
    ox: number,
    oy: number
  ): [number, number] {
    const x0 = ox + YARD[0];
    const y0 = oy + YARD[1];
    const x1 = ox + YARD[2];
    const y1 = oy + YARD[3];
    if (
      npc.goalX === undefined ||
      npc.goalY === undefined ||
      Math.hypot(npc.goalX - u.x, npc.goalY - u.y) < 0.35
    ) {
      npc.goalX = engine.rng.range(x0, x1);
      npc.goalY = engine.rng.range(y0, y1);
      if (engine.rng.next() < 0.45) {
        npc.rest = engine.rng.range(0.6, 3.0);
        this.dirBuf[0] = 0;
        this.dirBuf[1] = 0;
        return this.dirBuf;
      }
    }
    const gx = npc.goalX - u.x;
    const gy = npc.goalY - u.y;
    const l = Math.max(0.01, Math.hypot(gx, gy));
    this.dirBuf[0] = gx / l;
    this.dirBuf[1] = gy / l;
    return this.dirBuf;
  }

  private stepBall(ball: TownBallState, ox: number, oy: number, dt: number): void {
    const x0 = ox + PITCH[0];
    const y0 = oy + PITCH[1];
    const x1 = ox + PITCH[2];
    const y1 = oy + PITCH[3];
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    const damp = Math.max(0, 1 - dt * 0.7);
    ball.vx *= damp;
    ball.vy *= damp;
    if (ball.x < x0 || ball.x > x1) {
      ball.vx *= -0.7;
      ball.x = clamp(ball.x, x0, x1);
    }
    if (ball.y < y0 || ball.y > y1) {
      ball.vy *= -0.7;
      ball.y = clamp(ball.y, y0, y1);
    }
  }

  private stepPitch(
    engine: GameEngine,
    u: UnitEntity,
    npc: NpcProfile,
    ox: number,
    oy: number,
    chaser1Id: number,
    chaser2Id: number
  ): [number, number] {
    const b = engine.townBall;
    if (!b) {
      this.dirBuf[0] = 0;
      this.dirBuf[1] = 0;
      return this.dirBuf;
    }
    const near = Math.hypot(b.x - u.x, b.y - u.y);
    if (near < 0.38) {
      const a = (npc.style === 12 ? -Math.PI / 2 : Math.PI / 2) + engine.rng.range(-0.9, 0.9);
      const v = engine.rng.range(2.0, 4.4);
      b.vx = Math.cos(a) * v;
      b.vy = Math.sin(a) * v;
      npc.rest = engine.rng.range(0.2, 0.7);
      this.dirBuf[0] = 0;
      this.dirBuf[1] = 0;
      return this.dirBuf;
    }
    if ((u.id === chaser1Id || u.id === chaser2Id) && near > 0.01) {
      this.dirBuf[0] = (b.x - u.x) / near;
      this.dirBuf[1] = (b.y - u.y) / near;
      return this.dirBuf;
    }
    const clampedHomeX = clamp(npc.homeX, ox + PITCH[0], ox + PITCH[2]);
    const clampedHomeY = clamp(npc.homeY, oy + PITCH[1], oy + PITCH[3]);
    const gx = clampedHomeX * 0.7 + b.x * 0.3 - u.x;
    const gy = clampedHomeY * 0.6 + b.y * 0.4 - u.y;
    const l = Math.hypot(gx, gy);
    if (l < 0.5) {
      this.dirBuf[0] = 0;
      this.dirBuf[1] = 0;
    } else {
      this.dirBuf[0] = (gx / l) * 0.7;
      this.dirBuf[1] = (gy / l) * 0.7;
    }
    return this.dirBuf;
  }

  private getAnchors(engine: GameEngine, factionId: number, fallbackX: number, fallbackY: number) {
    const cached = this.factionAnchors.get(factionId);
    if (cached && engine.tick - cached.tick < 120 && engine.tick >= cached.tick) {
      return cached.pts;
    }
    const pts = collectFactionPlazaPoints(engine, factionId, fallbackX, fallbackY);
    this.factionAnchors.set(factionId, { tick: engine.tick, pts });
    return pts;
  }

  private stepCityTownsfolk(
    engine: GameEngine,
    u: UnitEntity,
    npc: NpcProfile
  ): [number, number] {
    const gx = (npc.goalX ?? npc.homeX) - u.x;
    const gy = (npc.goalY ?? npc.homeY) - u.y;
    const dist = Math.hypot(gx, gy);
    if (npc.goalX === undefined || npc.goalY === undefined || dist < 0.6) {
      const anchors = this.getAnchors(engine, npc.factionId, npc.homeX, npc.homeY);
      const next = anchors[engine.rng.int(0, anchors.length - 1)];
      npc.goalX = clamp(next.x + engine.rng.range(-1.4, 1.4), 2, engine.mapWidth - 2);
      npc.goalY = clamp(next.y + engine.rng.range(-1.4, 1.4), 2, engine.mapHeight - 2);
      if (engine.rng.next() < 0.42) {
        npc.rest = engine.rng.range(1.8, 6.5);
        u.facing += engine.rng.range(-1.6, 1.6);
      }
      this.dirBuf[0] = 0;
      this.dirBuf[1] = 0;
      return this.dirBuf;
    }
    this.dirBuf[0] = gx / dist;
    this.dirBuf[1] = gy / dist;
    return this.dirBuf;
  }
}

export { CAR_ROUTES };
