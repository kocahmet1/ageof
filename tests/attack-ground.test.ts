import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/sim/GameEngine';
import { canAttackGround } from '../src/sim/GameData';
import type { MatchConfig, UnitTypeId } from '../src/core/types';

function makeConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    seed: 4242,
    mapType: 'arabia',
    mapSize: 'tiny',
    victoryMode: 'standard',
    startingResources: 'high',
    startingAge: 3,
    maxPop: 200,
    playerCiv: 'britons',
    playerColor: 0,
    aiCiv: 'saracens',
    aiColor: 1,
    aiDifficulty: 'standard',
    ...overrides,
  };
}

/**
 * Prepares a clean, passable firing range with no enemies anywhere near it
 * (keeping a distant AI TC alive so victory doesn't end the match).
 */
function prepareEmptyRange(engine: GameEngine): { x: number; y: number } {
  // Remove mobile enemy units and keep only enemy buildings far away so no stray scout wanders in
  for (const u of [...engine.units.values()]) {
    if (u.ownerId !== 0) {
      engine.units.delete(u.id);
    }
  }
  const enemyTc = [...engine.buildings.values()].find((b) => b.ownerId !== 0);
  const farCornerX = enemyTc && enemyTc.tileX > engine.mapWidth * 0.5 ? 10 : engine.mapWidth - 36;
  const farCornerY = enemyTc && enemyTc.tileY > engine.mapHeight * 0.5 ? 10 : engine.mapHeight - 18;

  // Clear trees/resources/obstacles in the 28x8 test range rectangle
  for (const r of [...engine.resources.values()]) {
    if (
      r.tileX >= farCornerX - 2 &&
      r.tileX <= farCornerX + 28 &&
      r.tileY >= farCornerY - 3 &&
      r.tileY <= farCornerY + 5
    ) {
      r.depleted = true;
      engine.resources.delete(r.id);
      engine.pathfinder.setBlocked(r.tileX, r.tileY, 0);
    }
  }
  for (let ty = farCornerY - 3; ty <= farCornerY + 5; ty++) {
    for (let tx = farCornerX - 2; tx <= farCornerX + 28; tx++) {
      const tile = engine.getTile(tx, ty);
      if (tile) {
        tile.terrain = 'grass';
        tile.elevation = 0;
        engine.pathfinder.setBlocked(tx, ty, 0);
      }
    }
  }
  return { x: farCornerX + 0.5, y: farCornerY + 0.5 };
}

describe('Siege Attack Ground', () => {
  it('identifies ranged siege equipment as capable of Attack Ground and excludes melee rams and non-siege', () => {
    const allowed: UnitTypeId[] = ['mangonel', 'onager', 'scorpion', 'bombard_cannon', 'trebuchet'];
    const disallowed: UnitTypeId[] = [
      'battering_ram',
      'capped_ram',
      'archer',
      'longbowman',
      'hand_cannoneer',
      'knight',
      'champion',
      'villager',
      'monk',
    ];

    for (const t of allowed) expect(canAttackGround(t)).toBe(true);
    for (const t of disallowed) expect(canAttackGround(t)).toBe(false);
  });

  it.each([
    { type: 'bombard_cannon' as const, dist: 9, impactEffect: 'cannon_impact' as const, sound: 'cannon_impact' as const },
    { type: 'mangonel' as const, dist: 5.5, impactEffect: 'cannon_impact' as const, sound: 'siege_impact' as const },
    { type: 'onager' as const, dist: 6.5, impactEffect: 'cannon_impact' as const, sound: 'siege_impact' as const },
    { type: 'scorpion' as const, dist: 5.5, impactEffect: 'dust' as const, sound: 'bow_shot' as const },
  ])(
    'allows $type to bombard empty ground continuously with no enemies around until stopped',
    ({ type, dist, impactEffect, sound }) => {
      const engine = new GameEngine(makeConfig());
      const spot = prepareEmptyRange(engine);
      const siege = engine.spawnUnit(0, type, spot.x, spot.y)!;
      const targetX = spot.x + dist;
      const targetY = spot.y;

      expect(
        engine.issueCommand({
          type: 'attack_ground',
          playerId: 0,
          unitIds: [siege.id],
          x: targetX,
          y: targetY,
        })
      ).toBe(true);
      expect(siege.order).toEqual({ type: 'attack_ground', targetX, targetY });

      let seenGroundProjectile = false;
      let impactCount = 0;
      const seenEffectIds = new Set<number>();
      let sawSound = false;

      // Run for 14 seconds (280 ticks) so at least 2 full salvos fire and impact
      for (let i = 0; i < 280; i++) {
        engine.step();
        for (const p of engine.projectiles.values()) {
          if (p.sourceId === siege.id && p.targetEntityId === null) {
            seenGroundProjectile = true;
          }
        }
        for (const e of engine.effects) {
          if (seenEffectIds.has(e.id)) continue;
          seenEffectIds.add(e.id);
          if (
            e.type === impactEffect &&
            e.ownerId === 0 &&
            Math.hypot(e.x - targetX, e.y - targetY) < 2.2
          ) {
            impactCount++;
          }
        }
        for (const s of engine.drainSoundEvents()) {
          if (s.sound === sound) sawSound = true;
        }
      }

      expect(seenGroundProjectile).toBe(true);
      expect(impactCount).toBeGreaterThanOrEqual(2);
      expect(sawSound).toBe(true);
      expect(siege.attackCount ?? 0).toBeGreaterThanOrEqual(2);
      expect(siege.order.type).toBe('attack_ground');

      // Stop command halts bombardment cleanly
      expect(engine.issueCommand({ type: 'stop', playerId: 0, unitIds: [siege.id] })).toBe(true);
      expect(siege.order.type).toBe('idle');
      const countAfterStop = siege.attackCount ?? 0;
      for (let i = 0; i < 160; i++) engine.step();
      expect(siege.attackCount ?? 0).toBe(countAfterStop);
    }
  );

  it('auto-unpacks a packed Trebuchet in range and packs/moves/unpacks when bombarding out of range', () => {
    const engine = new GameEngine(makeConfig());
    const spot = prepareEmptyRange(engine);
    const treb = engine.spawnUnit(0, 'trebuchet', spot.x, spot.y)!;
    expect(treb.packed).toBe(true);

    // 1. Target within range (10 tiles away, range 16, minRange 4) -> auto-unpacks & bombs empty ground
    const nearX = spot.x + 10;
    const nearY = spot.y;
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [treb.id],
        x: nearX,
        y: nearY,
      })
    ).toBe(true);

    // Packing/unpacking takes 5 seconds (100 ticks); step 140 ticks
    let launchedRock = false;
    for (let i = 0; i < 140; i++) {
      engine.step();
      for (const p of engine.projectiles.values()) {
        if (p.sourceId === treb.id && p.type === 'trebuchet_rock' && p.targetEntityId === null) {
          launchedRock = true;
        }
      }
    }
    expect(treb.packed).toBe(false);
    expect(launchedRock).toBe(true);

    // 2. Now designate a distant location (22 tiles away > range 16) -> packs, rolls into range, unpacks & bombs
    const farX = spot.x + 22;
    const farY = spot.y;
    const shotsBefore = treb.attackCount ?? 0;
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [treb.id],
        x: farX,
        y: farY,
      })
    ).toBe(true);

    let sawPackedAgain = false;
    for (let i = 0; i < 500; i++) {
      engine.step();
      if (treb.packed) sawPackedAgain = true;
      if ((treb.attackCount ?? 0) > shotsBefore) break;
    }

    expect(sawPackedAgain).toBe(true);
    expect(treb.packed).toBe(false);
    expect(treb.x).toBeGreaterThan(spot.x + 4);
    expect(Math.hypot(farX - treb.x, farY - treb.y)).toBeLessThanOrEqual(16.05);
    expect(treb.attackCount ?? 0).toBeGreaterThan(shotsBefore);
  });

  it('moves into firing range when too far and backs away when target is inside minimum range', () => {
    const engine = new GameEngine(makeConfig());
    const spot = prepareEmptyRange(engine);
    const cannon = engine.spawnUnit(0, 'bombard_cannon', spot.x + 6, spot.y)!;

    // Case A: Target too far (16 tiles away > Bombard Cannon range 12)
    const farX = spot.x + 22;
    const farY = spot.y;
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [cannon.id],
        x: farX,
        y: farY,
      })
    ).toBe(true);

    for (let i = 0; i < 200 && (cannon.attackCount ?? 0) === 0; i++) {
      engine.step();
    }
    expect(cannon.attackCount ?? 0).toBeGreaterThanOrEqual(1);
    expect(Math.hypot(farX - cannon.x, farY - cannon.y)).toBeLessThanOrEqual(12.05);

    // Case B: Target too close (1.5 tiles away < Bombard Cannon minRange 5) -> backs off and fires
    cannon.attackCooldown = 0;
    const shotsBeforeBackoff = cannon.attackCount ?? 0;
    const closeX = cannon.x + 1.5;
    const closeY = cannon.y;
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [cannon.id],
        x: closeX,
        y: closeY,
      })
    ).toBe(true);

    for (let i = 0; i < 220 && (cannon.attackCount ?? 0) === shotsBeforeBackoff; i++) {
      engine.step();
    }
    expect(cannon.attackCount ?? 0).toBeGreaterThan(shotsBeforeBackoff);
    expect(Math.hypot(closeX - cannon.x, closeY - cannon.y)).toBeGreaterThanOrEqual(4.95);
  });

  it('damages enemy units and buildings caught in ground bombardment while sparing allies, then keeps shelling', () => {
    const engine = new GameEngine(makeConfig());
    const spot = prepareEmptyRange(engine);
    const onager = engine.spawnUnit(0, 'onager', spot.x, spot.y)!;
    const targetX = spot.x + 6;
    const targetY = spot.y;

    const enemyArcher = engine.spawnUnit(1, 'archer', targetX, targetY)!;
    enemyArcher.stance = 'no_attack';
    const enemyHouse = engine.createBuildingEntity(1, 'house', Math.floor(targetX), Math.floor(targetY) + 1, true);
    const friendlyKnight = engine.spawnUnit(0, 'knight', targetX - 0.5, targetY)!;
    friendlyKnight.stance = 'no_attack';
    const allyHpBefore = friendlyKnight.hp;

    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [onager.id],
        x: targetX,
        y: targetY,
      })
    ).toBe(true);

    for (let i = 0; i < 200; i++) {
      engine.step();
    }

    // Enemy archer at ground zero should be killed, enemy house damaged, ally spared, and onager still bombarding
    expect(engine.units.has(enemyArcher.id)).toBe(false);
    expect(enemyHouse.hp).toBeLessThan(enemyHouse.maxHp);
    expect(friendlyKnight.hp).toBe(allyHpBefore);
    expect(onager.order.type).toBe('attack_ground');
    expect(onager.attackCount ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('respects stances (no_attack obeys explicit Attack Ground; stand_ground holds position)', () => {
    const engine = new GameEngine(makeConfig());
    const spot = prepareEmptyRange(engine);

    // 1. no_attack stance still obeys explicit Attack Ground
    const mangonel = engine.spawnUnit(0, 'mangonel', spot.x, spot.y)!;
    mangonel.stance = 'no_attack';
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [mangonel.id],
        x: spot.x + 5,
        y: spot.y,
      })
    ).toBe(true);
    for (let i = 0; i < 20; i++) engine.step();
    expect(mangonel.attackCount ?? 0).toBeGreaterThanOrEqual(1);

    // 2. stand_ground fires when in range, cancels without moving when out of range
    const cannon = engine.spawnUnit(0, 'bombard_cannon', spot.x, spot.y + 1.5)!;
    cannon.stance = 'stand_ground';
    const startX = cannon.x;
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [cannon.id],
        x: spot.x + 18, // out of range 12
        y: spot.y + 1.5,
      })
    ).toBe(true);
    for (let i = 0; i < 15; i++) engine.step();
    expect(cannon.order.type).toBe('idle');
    expect(Math.abs(cannon.x - startX)).toBeLessThan(0.25);

    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [cannon.id],
        x: spot.x + 9, // inside range [5, 12]
        y: spot.y + 1.5,
      })
    ).toBe(true);
    for (let i = 0; i < 15; i++) engine.step();
    expect(cannon.attackCount ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('filters mixed selections cleanly, supports Shift-queued Attack Ground, and survives save/load', () => {
    const engine = new GameEngine(makeConfig());
    const spot = prepareEmptyRange(engine);
    const cannon = engine.spawnUnit(0, 'bombard_cannon', spot.x, spot.y)!;
    const knight = engine.spawnUnit(0, 'knight', spot.x, spot.y + 1.2)!;

    // Give knight a move order; issuing attack_ground with both IDs must leave knight undisturbed
    engine.issueCommand({
      type: 'move',
      playerId: 0,
      unitIds: [knight.id],
      x: spot.x + 5,
      y: spot.y + 1.2,
    });
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [knight.id, cannon.id],
        x: spot.x + 8,
        y: spot.y,
      })
    ).toBe(true);
    expect(knight.order.type).toBe('move');
    expect(cannon.order.type).toBe('attack_ground');

    // Non-siege-only command returns false
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 0,
        unitIds: [knight.id],
        x: spot.x + 8,
        y: spot.y,
      })
    ).toBe(false);

    // Move -> Shift-queued Attack Ground -> Save/Load -> executes after reaching waypoint
    engine.issueCommand({
      type: 'move',
      playerId: 0,
      unitIds: [cannon.id],
      x: spot.x + 2,
      y: spot.y,
    });
    expect(
      engine.issueCommand({
        type: 'enqueue',
        playerId: 0,
        order: {
          type: 'attack_ground',
          playerId: 0,
          unitIds: [cannon.id],
          x: spot.x + 10,
          y: spot.y,
        },
      })
    ).toBe(true);
    expect(cannon.order.type).toBe('move');
    expect(cannon.queued?.length).toBe(1);

    const restored = GameEngine.deserialize(engine.serialize());
    const restoredCannon = restored.units.get(cannon.id)!;
    restoredCannon.attackCooldown = 0;
    const shotsStart = restoredCannon.attackCount ?? 0;

    for (let i = 0; i < 120; i++) {
      restored.step();
    }
    expect(restoredCannon.order.type).toBe('attack_ground');
    expect(restoredCannon.attackCount ?? 0).toBeGreaterThan(shotsStart);
  });
});
