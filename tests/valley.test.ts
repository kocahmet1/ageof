import { describe, expect, it } from 'vitest';
import type { MatchConfig, UnitEntity } from '../src/core/types';
import { hourAt, nightAt, sightAtNight, weatherAt } from '../src/sim/DayCycle';
import { GameEngine } from '../src/sim/GameEngine';
import { HeightField } from '../src/render/HeightField';

const base: MatchConfig = {
  seed: 2024, mapType: 'arabia', mapSize: 'small', victoryMode: 'standard',
  startingResources: 'standard', maxPop: 200, playerCiv: 'britons', playerColor: 0,
  aiCiv: 'saracens', aiColor: 1, aiDifficulty: 'moderate',
};
const mine = (e: GameEngine, type?: string) =>
  [...e.units.values()].filter(u => u.ownerId === 0 && (!type || u.type === type));
const run = (e: GameEngine, seconds: number, until?: () => boolean) => {
  for (let i = 0; i < seconds * 20 && !until?.(); i++) e.step();
};
/** Open ground in reach of a unit, so tests do not depend on the map. */
function spots(e: GameEngine, u: UnitEntity, count: number) {
  const found: Array<{ x: number; y: number }> = [];
  for (let r = 4; r < 16 && found.length < count; r++) for (let k = 0; k < 16 && found.length < count; k++) {
    const x = Math.floor(u.x + Math.cos(k * 2.4) * r) + 0.5, y = Math.floor(u.y + Math.sin(k * 2.4) * r) + 0.5;
    if (e.isTilePassable(Math.floor(x), Math.floor(y)) && e.pathfinder.findPath(u.x, u.y, x, y).length &&
      found.every(f => Math.hypot(f.x - x, f.y - y) > 4)) found.push({ x, y });
  }
  expect(found.length).toBe(count);
  return found;
}

describe('queued orders', () => {
  it('visits every waypoint in order, survives a save, and is dropped by a direct order', () => {
    let e = new GameEngine(base);
    const id = mine(e, 'scout_cavalry')[0].id;
    const [a, b, c] = spots(e, e.units.get(id)!, 3);
    const go = (p: { x: number; y: number }) => ({ type: 'move' as const, playerId: 0, unitIds: [id], ...p });
    expect(e.issueCommand(go(a))).toBe(true);
    expect(e.issueCommand({ type: 'enqueue', playerId: 0, order: go(b) })).toBe(true);
    expect(e.issueCommand({ type: 'enqueue', playerId: 0, order: go(c) })).toBe(true);
    expect(e.units.get(id)!.queued!.length).toBe(2);
    e = GameEngine.deserialize(e.serialize());
    const seen: number[] = [];
    run(e, 60, () => {
      const u = e.units.get(id)!;
      [a, b, c].forEach((p, i) => { if (!seen.includes(i) && Math.hypot(u.x - p.x, u.y - p.y) < 0.4) seen.push(i); });
      return seen.length === 3;
    });
    expect(seen).toEqual([0, 1, 2]);
    e.issueCommand(go(a));
    e.issueCommand({ type: 'enqueue', playerId: 0, order: go(b) });
    e.issueCommand(go(c));
    expect(e.units.get(id)!.queued).toBeUndefined();
  });

  it('starts at once for a working villager and refuses orders to units of another player', () => {
    const e = new GameEngine(base);
    const v = mine(e, 'villager')[0];
    const tree = [...e.resources.values()].find(r => r.type.startsWith('tree_'))!;
    e.issueCommand({ type: 'gather', playerId: 0, unitIds: [v.id], resourceId: tree.id });
    const [p] = spots(e, v, 1);
    e.issueCommand({ type: 'enqueue', playerId: 0, order: { type: 'move', playerId: 0, unitIds: [v.id], ...p } });
    expect(v.order.type).toBe('move');
    const foe = [...e.units.values()].find(u => u.ownerId === 1)!;
    expect(e.issueCommand({ type: 'enqueue', playerId: 0, order: { type: 'move', playerId: 0, unitIds: [foe.id], ...p } })).toBe(false);
    expect(e.issueCommand({ type: 'enqueue', playerId: 0, order: { type: 'move', playerId: 1, unitIds: [foe.id], ...p } })).toBe(false);
  });
});

describe('auto scouting', () => {
  it('uncovers most of the map by itself and stops when told to do something else', () => {
    const e = new GameEngine({ ...base, mapSize: 'tiny' });
    const u = mine(e, 'scout_cavalry')[0];
    const known = () => e.getFogGrid(0).reduce((n, v) => n + (v ? 1 : 0), 0) / (e.mapWidth * e.mapHeight);
    const before = known();
    expect(e.issueCommand({ type: 'auto_scout', playerId: 0, unitIds: [u.id], on: true })).toBe(true);
    run(e, 100);
    expect(known()).toBeGreaterThan(before + 0.25);
    if (e.units.has(u.id)) {
      e.issueCommand({ type: 'stop', playerId: 0, unitIds: [u.id] });
      expect(u.exploring).toBeUndefined();
    }
  });
});

describe('discoveries', () => {
  it('are mirrored, reachable, off by default and paid out exactly once', () => {
    expect(new GameEngine(base).discoveries.length).toBe(0);
    for (const mapType of ['arabia', 'black_forest', 'gold_rush', 'riverlands'] as const) for (const seed of [3, 88, 2024]) {
      const e = new GameEngine({ ...base, seed, mapType, discoveries: true });
      expect(e.discoveries.length).toBeGreaterThan(3);
      expect(e.discoveries.length % 2).toBe(0);
      const scout = mine(e, 'scout_cavalry')[0];
      for (const d of e.discoveries) {
        const path = e.pathfinder.findPath(scout.x, scout.y, d.x, d.y);
        const end = path[path.length - 1];
        expect(Math.hypot(end.x - d.x, end.y - d.y)).toBeLessThan(1.5);
      }
    }
    const e = new GameEngine({ ...base, discoveries: true });
    const find = e.discoveries.find(d => d.kind === 'caravan') ?? e.discoveries[0];
    const scout = mine(e, 'scout_cavalry')[0];
    scout.x = scout.prevX = find.x;
    scout.y = scout.prevY = find.y;
    const wealth = () => Object.values(e.players[0].resources).reduce((a, b) => a + b, 0) + mine(e).length * 100 + (scout.kills ?? 0);
    const before = wealth();
    run(e, 1);
    expect(find.claimedBy).toBe(0);
    const after = wealth();
    if (find.kind !== 'watchpost') expect(after).toBeGreaterThan(before);
    run(e, 1);
    expect(wealth()).toBeLessThan(after + 1);
    expect(GameEngine.deserialize(e.serialize()).discoveries).toEqual(e.discoveries);
  });
});

describe('the river valley', () => {
  it('keeps both sides connected through its fords on every seed and size', () => {
    for (const mapSize of ['tiny', 'small', 'medium'] as const) for (let seed = 1; seed <= 12; seed++) {
      const e = new GameEngine({ ...base, seed: seed * 977, mapSize, mapType: 'riverlands' });
      const [a, b] = [0, 1].map(p => [...e.units.values()].find(u => u.ownerId === p)!);
      const path = e.pathfinder.findPath(a.x, a.y, b.x, b.y), end = path[path.length - 1];
      expect(Math.hypot(end.x - b.x, end.y - b.y)).toBeLessThan(1.5);
      expect(e.tiles.filter(t => t.terrain === 'deep_water').length).toBeGreaterThan(60);
    }
  });
});

describe('sky and land', () => {
  it('keeps the clock continuous, nights short, and the first minutes dry', () => {
    let dark = 0;
    for (let t = 0; t < 15000; t += 20) {
      const step = (hourAt(t + 20) - hourAt(t) + 24) % 24;
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(0.2);
      if (nightAt(hourAt(t)) > 0.5) dark += 1 / 750;
    }
    expect(dark).toBeLessThan(0.3);
    expect(dark).toBeGreaterThan(0.12);
    expect(sightAtNight(8, 1)).toBeLessThan(6.5);
    expect(sightAtNight(8, 0)).toBe(8);
    for (let seed = 0; seed < 40; seed++) for (let s = 0; s < 300; s += 10) expect(weatherAt(seed, s * 20).rain).toBe(0);
  });

  it('levels the ground under a building and restores it afterwards', () => {
    const e = new GameEngine(base);
    const f = new HeightField(e.tiles, e.mapWidth, e.mapHeight, 1);
    let pad = { x: 0, y: 0, size: 3 }, slope = 0;
    for (let y = 8; y < 80; y++) for (let x = 8; x < 80; x++) {
      const s = Math.abs(f.at(x, y) - f.at(x + 3, y + 3));
      if (s > slope) { slope = s; pad = { x, y, size: 3 }; }
    }
    expect(slope).toBeGreaterThan(0.3);
    const before = f.at(pad.x, pad.y);
    f.level([pad]);
    expect(f.at(pad.x + 0.25, pad.y + 0.25)).toBeCloseTo(f.at(pad.x + 2.75, pad.y + 2.75), 3);
    f.level([]);
    expect(f.at(pad.x, pad.y)).toBeCloseTo(before, 5);
  });
});

describe('villagers and the computer player', () => {
  it('gets the meat even when a sheep stands where nobody can walk right up to it', () => {
    const e = new GameEngine(base);
    const worker = mine(e, 'villager')[0];
    const tree = [...e.resources.values()].filter(n => n.type.startsWith('tree'))
      .filter(n => e.pathfinder.findPath(worker.x, worker.y, n.x, n.y).length)
      .sort((a, b) => Math.hypot(a.x - worker.x, a.y - worker.y) - Math.hypot(b.x - worker.x, b.y - worker.y))[0];
    const sheep = [...e.resources.values()].find(n => n.type === 'sheep')!;
    sheep.x = tree.x; sheep.y = tree.y;
    const food = e.players[0].resources.food;
    e.issueCommand({ type: 'gather', playerId: 0, unitIds: [worker.id], resourceId: sheep.id });
    run(e, 90, () => e.players[0].resources.food > food);
    expect(e.players[0].resources.food).toBeGreaterThan(food);
  });

  it('reaches the Feudal Age in a classic match and brings an army', () => {
    const e = new GameEngine({ ...base, seed: 42, preset: 'classic', startingAge: 0 });
    run(e, 15 * 60, () => e.players[1].age >= 1);
    expect(e.players[1].age).toBe(1);
    const home = [...e.buildings.values()].find(b => b.ownerId === 0 && b.type === 'town_center')!;
    run(e, 13 * 60, () => e.winnerTeam !== null || home.hp < home.maxHp);
    expect(e.winnerTeam === 1 || home.hp < home.maxHp).toBe(true);
  }, 60_000);
});
