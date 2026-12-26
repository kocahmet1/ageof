import { describe, expect, it } from 'vitest';
import type { GameCommand, MatchConfig, UnitEntity, UnitTypeId } from '../src/core/types';
import { GameEngine } from '../src/sim/GameEngine';
import { HERO, HERO_FOOT, isHero } from '../src/sim/GameData';
import { KICK_REACH, RUN_UP } from '../src/sim/Hero';
import { KICK } from '../src/sim/LeapBeats';
import { leapHeight } from '../src/render/HeroModel';

const config: MatchConfig = {
  seed: 4242, mapType: 'arabia', mapSize: 'tiny', victoryMode: 'conquest', startingResources: '10k', startingAge: 2,
  maxPop: 200, playerCiv: 'britons', playerColor: 0, aiCiv: 'saracens', aiColor: 1, aiDifficulty: 'standard',
};

/** An empty meadow with the hero on it. The computer player sits still. */
function meadow(over: Partial<MatchConfig> = {}) {
  const engine = new GameEngine({ ...config, ...over });
  (engine as unknown as { aiController: { update(): void } }).aiController.update = () => {};
  for (const r of [...engine.resources.values()]) { engine.resources.delete(r.id); engine.pathfinder.setBlocked(r.tileX, r.tileY, 0); }
  for (const t of engine.tiles) { t.terrain = 'grass'; t.elevation = 0; }
  for (let y = 0; y < engine.mapHeight; y++) for (let x = 0; x < engine.mapWidth; x++) engine.pathfinder.setBlocked(x, y, 0);
  for (const b of engine.buildings.values()) engine.pathfinder.setRectBlocked(b.tileX, b.tileY, b.size, 1);
  for (const u of [...engine.units.values()]) engine.units.delete(u.id);
  const hero = engine.spawnUnit(0, HERO, 36, 36)!;
  return { engine, hero };
}
function foe(engine: GameEngine, x: number, y: number, type: UnitTypeId = 'militia', hp?: number): UnitEntity {
  const u = engine.spawnUnit(1, type, x, y)!;
  u.stance = 'no_attack';
  if (hp) u.hp = u.maxHp = hp;
  return u;
}
const order = (engine: GameEngine, cmd: object) => engine.issueCommand({ playerId: 0, ...cmd } as GameCommand);
const run = (engine: GameEngine, ticks: number, until: () => boolean = () => false) => {
  for (let i = 0; i < ticks; i++) { engine.step(); if (until()) return i + 1; }
  return ticks;
};

describe('Poyraz Alp', () => {
  it('rides with the player from the start when the match says so, and only then', () => {
    const heroes = (e: GameEngine) => [...e.units.values()].filter((u) => isHero(u.type));
    expect(heroes(new GameEngine(config))).toHaveLength(0);
    for (const preset of ['classic', 'post_imperial', 'imperial_siege'] as const) {
      const found = heroes(new GameEngine({ ...config, hero: true, preset }));
      expect(found).toHaveLength(1);
      expect(found[0].ownerId).toBe(0);
    }
  });

  it('looses three arrows at once, one for each of three men', () => {
    const { engine, hero } = meadow();
    hero.stance = 'defensive';
    const men = [foe(engine, 41, 36, 'militia', 500), foe(engine, 41, 37.2, 'militia', 500), foe(engine, 41.4, 35, 'militia', 500)];
    order(engine, { type: 'attack', unitIds: [hero.id], targetId: men[0].id });
    run(engine, 40, () => engine.projectiles.size > 0);
    expect(engine.projectiles.size).toBe(3);
    expect(new Set([...engine.projectiles.values()].map((p) => p.targetEntityId)).size).toBe(3);
    run(engine, 30);
    for (const m of men) expect(m.hp).toBeLessThan(500);
  });

  it('gives a lone enemy all three', () => {
    const { engine, hero } = meadow();
    hero.stance = 'defensive';
    const man = foe(engine, 40, 36, 'militia', 500);
    order(engine, { type: 'attack', unitIds: [hero.id], targetId: man.id });
    run(engine, 40, () => engine.projectiles.size > 0);
    expect([...engine.projectiles.values()].map((p) => p.targetEntityId)).toEqual([man.id, man.id, man.id]);
    const one = engine.getResolvedUnitStats(0, HERO).attack - engine.getResolvedUnitStats(1, 'militia').pierceArmor;
    run(engine, 14, () => engine.projectiles.size === 0);
    expect(500 - man.hp).toBeGreaterThanOrEqual(3 * one);
  });

  it('gets off the horse, shouts, kicks with both feet and fights on from the ground', () => {
    const { engine, hero } = meadow();
    hero.stance = 'defensive';
    const man = foe(engine, 39.2, 36, 'long_swordsman', 400), beside = foe(engine, 39.8, 36.8, 'militia', 400);
    engine.step();
    engine.drainSoundEvents();
    expect(order(engine, { type: 'use_ability', unitIds: [hero.id] })).toBe(true);
    expect(hero.type).toBe(HERO_FOOT);
    expect(hero.leap?.mounted).toBe(true);
    expect(hero.steed).toBeDefined();
    run(engine, 20, () => hero.leap?.kind === 'kick');
    expect(hero.leap?.mounted).toBe(false);
    expect(engine.drainSoundEvents().some((s) => s.sound === 'hero_cry')).toBe(true);
    const before = man.x;
    run(engine, 40, () => !hero.leap);
    expect(hero.leap).toBeUndefined();
    expect(man.hp).toBeLessThan(400);
    expect(beside.hp).toBeLessThan(400);
    expect(400 - man.hp).toBeGreaterThan(400 - beside.hp);
    run(engine, 8);
    expect(man.x).toBeGreaterThan(before + 0.8);
    expect(hero.order.type).toBe('attack_unit');
    const wounded = man.hp;
    run(engine, 120);
    expect(man.hp).toBeLessThan(wounded);
    expect(hero.type).toBe(HERO_FOOT);
  });

  it('takes two short hops forward and then the jump', () => {
    const { engine, hero } = meadow();
    order(engine, { type: 'hero_mount', unitIds: [hero.id] });
    run(engine, 30, () => !hero.leap);
    const from = hero.x, man = foe(engine, from + 3.4, hero.y, 'militia', 400);
    hero.stance = 'no_attack';
    engine.step();
    order(engine, { type: 'use_ability', unitIds: [hero.id] });
    const spots: number[] = [];
    run(engine, 60, () => {
      const l = hero.leap;
      if (l && (l.hop ?? 0) > spots.length) spots.push(hero.x);
      if (l?.struck && spots.length === 2) { spots.push(hero.x); expect(man.hp).toBeLessThan(400); }
      return !l;
    });
    expect(spots).toHaveLength(3);
    const [one, two, jump] = [spots[0] - from, spots[1] - spots[0], spots[2] - spots[1]];
    for (const hop of [one, two]) { expect(hop).toBeGreaterThan(0.5); expect(hop).toBeLessThan(0.8); }
    expect(jump).toBeGreaterThan(two);
    expect(jump).toBeLessThan(1.81);
  });

  it('jumps no higher than a man could', () => {
    // He is 50 units tall, so 10 is about his knee.
    for (let sec = 0; sec <= KICK.end; sec += 0.01) expect(leapHeight('kick', false, sec / KICK.end)).toBeLessThan(10.5);
    for (const sec of [0, KICK.on[0], KICK.off[1], KICK.on[1], KICK.off[2], KICK.land]) expect(leapHeight('kick', false, sec / KICK.end)).toBeLessThan(0.1);
    for (let t = 0; t <= 1; t += 0.01) expect(leapHeight('hop', true, t)).toBeLessThan(28);
  });

  it('follows a man who walks off while he hops', () => {
    const { engine, hero } = meadow();
    order(engine, { type: 'hero_mount', unitIds: [hero.id] });
    run(engine, 30, () => !hero.leap);
    const man = engine.spawnUnit(1, 'militia', hero.x + 2.2, hero.y)!;
    man.hp = man.maxHp = 400;
    man.stance = 'no_attack';
    engine.issueCommand({ type: 'move', playerId: 1, unitIds: [man.id], x: man.x, y: man.y + 14 });
    run(engine, 4);
    order(engine, { type: 'use_ability', unitIds: [hero.id] });
    run(engine, 50, () => !hero.leap);
    expect(man.hp).toBeLessThan(400);
  });

  it('closes in first when the man is further off, unless told something else', () => {
    for (const change of [false, true]) {
      const { engine, hero } = meadow();
      hero.stance = 'defensive';
      const man = foe(engine, 43.5, 36, 'militia', 400);
      engine.step();
      expect(order(engine, { type: 'use_ability', unitIds: [hero.id] })).toBe(true);
      expect(hero.type).toBe(HERO);
      run(engine, 10);
      if (change) order(engine, { type: 'move', unitIds: [hero.id], x: 30, y: 36 });
      let arrows = 0;
      run(engine, 160, () => { arrows = Math.max(arrows, engine.projectiles.size); return man.hp < 400; });
      expect(man.hp < 400).toBe(!change);
      expect(hero.type).toBe(change ? HERO : HERO_FOOT);
      expect(arrows).toBe(0);
    }
  });

  it('will not go for someone out of reach', () => {
    const { engine, hero } = meadow();
    foe(engine, 36 + RUN_UP + 2, 36, 'militia', 400);
    engine.step();
    expect(order(engine, { type: 'use_ability', unitIds: [hero.id] })).toBe(false);
    expect(hero.type).toBe(HERO);
    expect(hero.abilityCooldown ?? 0).toBe(0);
  });

  it('kicks on his own account when crowded, but keeps the saddle on guard or hold', () => {
    for (const [stance, type] of [['aggressive', HERO_FOOT], ['defensive', HERO], ['stand_ground', HERO]] as const) {
      const { engine, hero } = meadow();
      hero.stance = stance;
      foe(engine, 38, 36, 'militia', 900);
      run(engine, 12);
      expect(hero.type, stance).toBe(type);
    }
  });

  it('gets down with nobody about, whistles, and is back in the saddle with the same wounds', () => {
    const { engine, hero } = meadow();
    hero.hp = Math.round(hero.maxHp / 2);
    const share = hero.hp / hero.maxHp;
    expect(order(engine, { type: 'hero_mount', unitIds: [hero.id] })).toBe(true);
    run(engine, 30, () => !hero.leap);
    expect(hero.type).toBe(HERO_FOOT);
    order(engine, { type: 'move', unitIds: [hero.id], x: 50, y: 40 });
    run(engine, 400, () => { hero.lastDamagedTick = engine.tick; return hero.order.type === 'idle'; });
    // The horse kept up without crowding him.
    const gap = Math.hypot(hero.steed!.x - hero.x, hero.steed!.y - hero.y);
    expect(gap).toBeGreaterThan(1);
    expect(gap).toBeLessThan(6);
    order(engine, { type: 'hero_mount', unitIds: [hero.id] });
    run(engine, 200, () => { hero.lastDamagedTick = engine.tick; return hero.type === HERO; });
    expect(hero.type).toBe(HERO);
    expect(hero.steed).toBeUndefined();
    expect(Math.abs(hero.hp / hero.maxHp - share)).toBeLessThan(0.02);
  });

  it('leaves his horse behind when he falls, and allows training multiple Poyraz Alps like any other soldier', () => {
    const { engine, hero } = meadow();
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    engine.createBuildingEntity(0, 'house', 4, 4, true);
    // Can train multiple while one is already alive and others are queued.
    expect(engine.canTrainUnit(0, tc.id, HERO).ok).toBe(true);
    expect(order(engine, { type: 'train', buildingId: tc.id, unitType: HERO })).toBe(true);
    expect(engine.canTrainUnit(0, tc.id, HERO).ok).toBe(true);
    expect(order(engine, { type: 'train', buildingId: tc.id, unitType: HERO })).toBe(true);
    expect(tc.queue.filter((q) => q.kind === 'unit' && q.id === HERO)).toHaveLength(2);
    // Dismounted hero still leaves a fleeing horse on death, and can still queue more.
    order(engine, { type: 'hero_mount', unitIds: [hero.id] });
    run(engine, 30, () => !hero.leap);
    engine.killUnit(hero.id, 1);
    expect(engine.effects.some((e) => e.type === 'steed_flees')).toBe(true);
    expect(order(engine, { type: 'train', buildingId: tc.id, unitType: HERO })).toBe(true);
    expect(tc.queue.filter((q) => q.kind === 'unit' && q.id === HERO)).toHaveLength(3);
    // Run long enough for all three queued Poyraz Alps to train and spawn.
    run(engine, 3000, () => tc.queue.length === 0);
    const heroes = [...engine.units.values()].filter((u) => u.ownerId === 0 && isHero(u.type));
    expect(heroes).toHaveLength(3);
  });

  it('keeps independent steeds and per-unit battle cries when multiple Poyraz Alps fight together', () => {
    const { engine, hero: h1 } = meadow();
    const h2 = engine.spawnUnit(0, HERO, 36, 40)!;
    h1.stance = h2.stance = 'defensive';
    const f1 = foe(engine, 39, 36, 'militia', 500);
    const f2 = foe(engine, 39, 40, 'militia', 500);
    engine.step();
    expect(order(engine, { type: 'use_ability', unitIds: [h1.id, h2.id] })).toBe(true);
    run(engine, 25, () => h1.leap?.kind === 'kick' && h2.leap?.kind === 'kick');
    expect(h1.steed).toBeDefined();
    expect(h2.steed).toBeDefined();
    expect(h1.steed).not.toBe(h2.steed);
    const cries = engine.effects.filter((e) => e.type === 'hero_cry');
    expect(cries.map((e) => e.unitId).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([h1.id, h2.id].sort((a, b) => a - b));
    run(engine, 45, () => !h1.leap && !h2.leap);
    expect(f1.hp).toBeLessThan(500);
    expect(f2.hp).toBeLessThan(500);
  });

  it('survives saving in mid-air', () => {
    const { engine, hero } = meadow();
    const man = foe(engine, 39, 36, 'militia', 400);
    engine.step();
    order(engine, { type: 'use_ability', unitIds: [hero.id] });
    run(engine, 24);
    expect(hero.leap?.kind).toBe('kick');
    const copy = GameEngine.deserialize(engine.serialize());
    (copy as unknown as { aiController: { update(): void } }).aiController.update = () => {};
    run(copy, 60, () => !copy.units.get(hero.id)!.leap);
    const same = copy.units.get(hero.id)!;
    expect(same.leap).toBeUndefined();
    expect(same.type).toBe(HERO_FOOT);
    expect(copy.units.get(man.id)!.hp).toBeLessThan(400);
  });

  it('throws a marching man off his feet but not off his errand', () => {
    const { engine, hero } = meadow();
    const man = engine.spawnUnit(1, 'champion', 38, 36)!;
    man.hp = man.maxHp = 900;
    man.stance = 'no_attack';
    engine.issueCommand({ type: 'move', playerId: 1, unitIds: [man.id], x: 38, y: 52 });
    engine.step();
    order(engine, { type: 'use_ability', unitIds: [hero.id] });
    run(engine, 60, () => man.shove !== undefined);
    expect(man.shove).toBeDefined();
    hero.stance = 'no_attack';
    order(engine, { type: 'stop', unitIds: [hero.id] });
    run(engine, 700, () => man.order.type === 'idle');
    expect(Math.hypot(man.x - 38, man.y - 52)).toBeLessThan(1);
  });

  it('never comes down inside a wall', () => {
    const { engine, hero } = meadow();
    const man = foe(engine, 39.6, 36, 'militia', 400);
    engine.pathfinder.setBlocked(38, 35, 1);
    engine.pathfinder.setBlocked(38, 36, 1);
    engine.step();
    order(engine, { type: 'use_ability', unitIds: [hero.id] });
    run(engine, 60, () => hero.type === HERO_FOOT && !hero.leap);
    expect(engine.pathfinder.getBlocked(Math.floor(hero.x), Math.floor(hero.y))).toBe(0);
    expect(man.hp).toBeLessThan(400);
  });

  it('grows with the ages', () => {
    const { engine, hero } = meadow({ startingAge: 0 });
    const young = engine.getResolvedUnitStats(0, HERO);
    engine.players[0].age = 3;
    const old = engine.getResolvedUnitStats(0, HERO);
    expect(old.hp).toBeGreaterThan(young.hp);
    expect(old.attack).toBeGreaterThan(young.attack);
    expect(hero.maxHp).toBe(young.hp);
  });
});
