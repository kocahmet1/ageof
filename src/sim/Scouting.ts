// A scout who knows his trade: rings outward from home, prefers ground nobody
// has seen, keeps clear of trouble and rides home to be patched up.
import { SIM_TICKS_PER_SECOND, type UnitEntity } from '../core/types';
import { UNITS } from './GameData';
import type { GameEngine } from './GameEngine';

const CELL = 6;

export function canScout(u: UnitEntity): boolean {
  const kind = UNITS[u.type].category;
  return kind === 'cavalry' || kind === 'infantry' || kind === 'archer';
}

export function updateScouting(engine: GameEngine): void {
  for (const u of engine.units.values()) {
    if (!u.exploring || u.garrisonedInId !== null || (engine.tick + u.id) % 10 !== 0) continue;
    const hurt = engine.tick - u.lastDamagedTick < 2 * SIM_TICKS_PER_SECOND;
    if (hurt) {
      const home = homeOf(engine, u);
      // Remember where it went badly and leave it be for the rest of the ride.
      u.scoutDanger = { x: u.x, y: u.y };
      if (u.order.type !== 'move' || Math.hypot((u.order.targetX ?? 0) - home.x, (u.order.targetY ?? 0) - home.y) > 7) {
        ride(engine, u, home.x, home.y);
      }
      continue;
    }
    if (u.order.type === 'attack_unit' || u.order.type === 'attack_building') u.order = { type: 'idle' };
    if (u.order.type !== 'idle') continue;
    const next = nextUnseen(engine, u);
    if (next) {
      ride(engine, u, next.x, next.y);
      continue;
    }
    u.exploring = false;
    if (u.ownerId === engine.humanPlayerId) {
      engine.addAlert('Your scout has seen all the land there is to see.', 'info', u.x, u.y);
    }
  }
}

function ride(engine: GameEngine, u: UnitEntity, x: number, y: number): void {
  const spot = engine.pathfinder.findNearestPassableTile(x, y);
  const tx = spot ? spot.x + 0.5 : x, ty = spot ? spot.y + 0.5 : y;
  u.order = { type: 'move', targetX: tx, targetY: ty };
  engine.computeUnitPath(u, tx, ty);
  if (!u.path.length) {
    u.order = { type: 'idle' };
    // An island or a sealed grove. Do not ask for it again.
    (u.scoutSkip ??= []).push(Math.floor(y / CELL) * 1000 + Math.floor(x / CELL));
  }
}

function homeOf(engine: GameEngine, u: UnitEntity): { x: number; y: number } {
  for (const b of engine.buildings.values()) {
    if (b.ownerId === u.ownerId && b.type === 'town_center') return { x: b.tileX + b.size * 0.5, y: b.tileY + b.sizeY + 1 };
  }
  return { x: u.homeX, y: u.homeY };
}

function nextUnseen(engine: GameEngine, u: UnitEntity): { x: number; y: number } | null {
  const { mapWidth: w, mapHeight: h } = engine;
  const fog = engine.getFogGrid(u.ownerId), home = homeOf(engine, u);
  let best: { x: number; y: number } | null = null, bestCost = Infinity;
  for (let cy = 0; cy * CELL < h; cy++) for (let cx = 0; cx * CELL < w; cx++) {
    if (u.scoutSkip?.includes(cy * 1000 + cx)) continue;
    const x1 = Math.min(w, (cx + 1) * CELL), y1 = Math.min(h, (cy + 1) * CELL);
    let dark = 0, sx = 0, sy = 0, total = 0;
    for (let y = cy * CELL; y < y1; y++) for (let x = cx * CELL; x < x1; x++) {
      total++;
      if (fog[y * w + x] === 0) { dark++; sx += x + 0.5; sy += y + 0.5; }
    }
    if (dark < total * 0.34) continue;
    const x = sx / dark, y = sy / dark;
    let cost = Math.hypot(x - u.x, y - u.y) + 0.55 * Math.hypot(x - home.x, y - home.y);
    // Two scouts split up instead of riding side by side.
    cost += ((cx * 7 + cy * 13 + u.id * 5) % 11) * 0.35;
    if (u.scoutDanger && Math.hypot(x - u.scoutDanger.x, y - u.scoutDanger.y) < 13) cost += 60;
    if (cost < bestCost) { bestCost = cost; best = { x, y }; }
  }
  return best;
}
