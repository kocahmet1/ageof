import { describe, it, expect } from 'vitest';
import { GameEngine } from '../src/sim/GameEngine';
import { calculateDamage } from '../src/sim/CombatSystem';
import { BUILDINGS, TECHS, UNITS, isTechAvailableToCiv, isUnitAvailableToCiv } from '../src/sim/GameData';
import { getEffectiveBonusDamage } from '../src/sim/ProductionSystem';
import { computeWallLineTiles, detectGateOrientation } from '../src/sim/WallPlacement';
import type { BuildingTypeId, MatchConfig } from '../src/core/types';

function makeConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    seed: 1337,
    mapType: 'arabia',
    mapSize: 'tiny',
    victoryMode: 'standard',
    startingResources: 'standard',
    maxPop: 200,
    playerCiv: 'britons',
    playerColor: 0,
    aiCiv: 'saracens',
    aiColor: 1,
    aiDifficulty: 'moderate',
    ...overrides,
  };
}

describe('Age of Empires II Simulation Engine', () => {
  it('spawns authentic starting TC, 3 villagers, 1 scout, and resources for both players', () => {
    const engine = new GameEngine(makeConfig());
    expect(engine.players.length).toBe(2);

    for (const p of engine.players) {
      expect(p.age).toBe(0);
      expect(p.resources.food).toBe(200);
      expect(p.resources.wood).toBe(200);
      expect(p.resources.gold).toBe(100);
      expect(p.resources.stone).toBe(200);

      const myBuildings = [...engine.buildings.values()].filter((b) => b.ownerId === p.id);
      const myUnits = [...engine.units.values()].filter((u) => u.ownerId === p.id);
      expect(myBuildings.some((b) => b.type === 'town_center' && b.constructed)).toBe(true);
      expect(myUnits.filter((u) => u.type === 'villager').length).toBe(3);
      expect(myUnits.filter((u) => u.type === 'scout_cavalry').length).toBe(1);
      expect(p.pop).toBe(4);
      expect(p.popCap).toBe(5);
    }

    // Check 5 relics on map
    const relics = [...engine.resources.values()].filter((r) => r.type === 'relic');
    expect(relics.length).toBe(5);
  });

  it('applies authentic AoE2 armor class bonus damage and elevation +/-25% modifiers', () => {
    // Spearman (attack 3, +15 vs cavalry) vs Knight (meleeArmor 2, armorClass cavalry)
    const flat = calculateDamage(3, 2, { cavalry: 15 }, ['cavalry'], 0, 0);
    // base = max(0, 3 - 2) = 1; bonus = 15 => 16
    expect(flat).toBe(16);

    const downhill = calculateDamage(3, 2, { cavalry: 15 }, ['cavalry'], 2, 0);
    expect(downhill).toBe(20); // 16 * 1.25

    const uphill = calculateDamage(3, 2, { cavalry: 15 }, ['cavalry'], 0, 2);
    expect(uphill).toBe(12); // 16 * 0.75

    // Minimum 1 damage rule
    const minOne = calculateDamage(1, 10, {}, ['ram'], 0, 2);
    expect(minOne).toBe(1);
  });

  it('enforces Britons and Saracens civ bonuses (Market cost/fee & Foot Archer range)', () => {
    const engine = new GameEngine(makeConfig({ startingResources: 'high' }));
    // Saracens Market costs 75 wood instead of 175 wood
    const britMarket = engine.getResolvedBuildingStats(0, 'market');
    const saraMarket = engine.getResolvedBuildingStats(1, 'market');
    expect(britMarket.cost.wood).toBe(175);
    expect(saraMarket.cost.wood).toBe(75);

    // Britons Foot Archer gains +1 range in Castle Age and +2 in Imperial Age
    const darkArcher = engine.getResolvedUnitStats(0, 'archer');
    engine.players[0].age = 2;
    const castleArcher = engine.getResolvedUnitStats(0, 'archer');
    engine.players[0].age = 3;
    const impArcher = engine.getResolvedUnitStats(0, 'archer');
    expect(castleArcher.range).toBe(darkArcher.range + 1);
    expect(impArcher.range).toBe(darkArcher.range + 2);
  });

  it('trains villagers, constructs buildings, and gathers resources cleanly', () => {
    const engine = new GameEngine(makeConfig());
    const p0 = engine.players[0];
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    const vills = [...engine.units.values()].filter((u) => u.ownerId === 0 && u.type === 'villager');

    // Train a villager at TC
    expect(engine.issueCommand({ type: 'train', playerId: 0, buildingId: tc.id, unitType: 'villager' })).toBe(true);
    expect(tc.queue.length).toBe(1);

    // Find a valid tile near TC to place a House
    let placed = false;
    for (let dx = -7; dx <= 7 && !placed; dx++) {
      for (let dy = -7; dy <= 7 && !placed; dy++) {
        const tx = tc.tileX + dx;
        const ty = tc.tileY + dy;
        if (engine.canPlaceBuilding(0, 'house', tx, ty)) {
          placed = engine.issueCommand({
            type: 'build_place',
            playerId: 0,
            villagerIds: [vills[0].id],
            buildingType: 'house',
            tileX: tx,
            tileY: ty,
          });
        }
      }
    }
    expect(placed).toBe(true);

    // Send another villager to nearest tree
    const trees = [...engine.resources.values()]
      .filter((r) => r.resourceType === 'wood')
      .sort((a, b) => Math.hypot(a.x - tc.tileX, a.y - tc.tileY) - Math.hypot(b.x - tc.tileX, b.y - tc.tileY));
    expect(
      engine.issueCommand({
        type: 'gather',
        playerId: 0,
        unitIds: [vills[1].id],
        resourceId: trees[0].id,
      }),
    ).toBe(true);

    const woodAfterHouse = p0.resources.wood;

    // Step 65 seconds of simulation (1300 ticks) so villager completes full chop & drop-off round-trip
    for (let i = 0; i < 1300; i++) {
      engine.step();
    }

    // House finished -> popCap increased to 10; villager trained -> pop >= 5; wood collected
    expect(p0.popCap).toBeGreaterThanOrEqual(10);
    expect(p0.pop).toBeGreaterThanOrEqual(5);
    expect(p0.stats.woodCollected).toBeGreaterThan(0);
    expect(p0.resources.wood).toBeGreaterThan(woodAfterHouse);
  });

  it('runs AI opponent smoothly across hundreds of ticks and round-trips JSON serialization', () => {
    const engine = new GameEngine(makeConfig({ mapType: 'gold_rush', startingResources: 'high' }));

    // Simulate 2 minutes (2400 ticks) so AI expands, builds houses/camps, trains villagers & military
    for (let i = 0; i < 2400; i++) {
      engine.step();
    }

    const ai = engine.players[1];
    expect(ai.stats.unitsTrained).toBeGreaterThan(0);
    expect(ai.stats.buildingsBuilt).toBeGreaterThan(0);
    expect(ai.stats.foodCollected + ai.stats.woodCollected).toBeGreaterThan(0);

    // Full save/load serialization round-trip
    const saved = engine.serialize();
    const restored = GameEngine.deserialize(saved);
    expect(restored.tick).toBe(engine.tick);
    expect(restored.players[1].resources).toEqual(engine.players[1].resources);
    expect(restored.units.size).toBe(engine.units.size);
    expect(restored.buildings.size).toBe(engine.buildings.size);

    // Ensure restored engine continues stepping cleanly
    for (let i = 0; i < 60; i++) {
      restored.step();
    }
    expect(restored.tick).toBe(engine.tick + 60);
  });

  it('supports Bombard Cannon, Hand Cannoneer, Bombard Tower, and their upgrades for both civs', () => {
    // Availability to both Britons & Saracens
    expect(isUnitAvailableToCiv('britons', 'bombard_cannon')).toBe(true);
    expect(isUnitAvailableToCiv('saracens', 'bombard_cannon')).toBe(true);
    expect(isUnitAvailableToCiv('britons', 'hand_cannoneer')).toBe(true);
    expect(isUnitAvailableToCiv('saracens', 'hand_cannoneer')).toBe(true);
    expect(isTechAvailableToCiv('britons', 'bombard_tower_tech')).toBe(true);
    expect(isTechAvailableToCiv('saracens', 'bombard_tower_tech')).toBe(true);
    expect(BUILDINGS.siege_workshop.trains).toContain('bombard_cannon');
    expect(BUILDINGS.archery_range.trains).toContain('hand_cannoneer');
    expect(BUILDINGS.university.researches).toContain('bombard_tower_tech');
    expect(UNITS.bombard_cannon.range).toBe(12);
    expect(UNITS.hand_cannoneer.projectileType).toBe('musket_ball');
    expect(TECHS.bombard_tower_tech.cost).toEqual({ food: 800, wood: 400 });

    const engine = new GameEngine(makeConfig({ startingAge: 3, startingResources: 'high' }));
    const brit = engine.players[0];
    const sara = engine.players[1];

    // startingAge 3 pre-researches imperial_age + chemistry
    expect(brit.age).toBe(3);
    expect(brit.researchedTechs).toEqual(
      expect.arrayContaining(['feudal_age', 'castle_age', 'imperial_age', 'chemistry']),
    );

    // Bombard Cannon with Siege Engineers (+1 range, +20% building bonus) & Saracens Counterweights (+15% attack)
    const baseSaraBC = engine.getResolvedUnitStats(1, 'bombard_cannon');
    const baseBonus = getEffectiveBonusDamage(sara, 'bombard_cannon', baseSaraBC.attack);
    sara.researchedTechs.push('siege_engineers', 'counterweights');
    const upgSaraBC = engine.getResolvedUnitStats(1, 'bombard_cannon');
    const upgBonus = getEffectiveBonusDamage(sara, 'bombard_cannon', upgSaraBC.attack);
    expect(upgSaraBC.range).toBe(baseSaraBC.range + 1);
    expect(upgSaraBC.attack).toBe(Math.round(baseSaraBC.attack * 1.15));
    expect(upgBonus.building ?? 0).toBeGreaterThan(baseBonus.building ?? 0);

    // Bombard Tower with Chemistry (+1 atk), Masonry/Architecture (+10% HP & +1/+1 armor each), and Bombard Tower tech (+20 atk, +300 HP)
    const btBase = engine.getResolvedBuildingStats(0, 'bombard_tower');
    expect(btBase.attack).toBe(121); // 120 + 1 from chemistry
    expect(btBase.hp).toBe(2220);

    brit.researchedTechs.push('masonry', 'architecture', 'bombard_tower_tech');
    const btMax = engine.getResolvedBuildingStats(0, 'bombard_tower');
    expect(btMax.attack).toBe(141); // 120 + 1 chemistry + 20 bombard_tower_tech
    expect(btMax.hp).toBe(Math.round(2220 * 1.2) + 300);
    expect(btMax.meleeArmor).toBe(5);
    expect(btMax.pierceArmor).toBe(11);
  });

  it('emits rich directional combat VisualEffectEvents and sounds for melee, rams, gunpowder, siege, deaths, and collapses', () => {
    const engine = new GameEngine(makeConfig({ startingAge: 3, startingResources: 'high' }));
    const seenEffects = new Set<string>();
    const allEffects: typeof engine.effects = [];
    const allSounds: ReturnType<typeof engine.drainSoundEvents> = [];

    const collect = (): void => {
      for (const e of engine.effects) {
        if (!seenEffects.has(`${e.id}`)) {
          seenEffects.add(`${e.id}`);
          allEffects.push({ ...e });
        }
      }
      allSounds.push(...engine.drainSoundEvents());
    };

    // Place a clear arena near map center
    const cx = Math.floor(engine.mapWidth * 0.5);
    const cy = Math.floor(engine.mapHeight * 0.5);

    // 1. Melee slash + unit death
    const p0Sword = engine.spawnUnit(0, 'champion', cx - 1, cy)!;
    const p1Victim = engine.spawnUnit(1, 'archer', cx - 0.3, cy)!;
    p1Victim.hp = 5;
    engine.issueCommand({ type: 'attack', playerId: 0, unitIds: [p0Sword.id], targetId: p1Victim.id });
    for (let i = 0; i < 6; i++) {
      engine.step();
      collect();
    }
    expect(allEffects.some((e) => e.type === 'melee_slash' && e.color === '#fef08a' && e.durationTicks === 10 && e.angle !== undefined)).toBe(true);
    expect(allEffects.some((e) => e.type === 'hit_spark')).toBe(true);
    expect(
      allEffects.some(
        (e) =>
          e.type === 'unit_death' &&
          e.entityType === 'archer' &&
          e.ownerId === 1 &&
          e.durationTicks === 240 &&
          e.angle !== undefined,
      ),
    ).toBe(true);

    // 2. Hand Cannoneer firing musket_flash + musket_fire + musket_ball
    const p0HC = engine.spawnUnit(0, 'hand_cannoneer', cx - 4, cy + 2)!;
    const p1Target = engine.spawnUnit(1, 'champion', cx + 1, cy + 2)!;
    engine.issueCommand({ type: 'attack', playerId: 0, unitIds: [p0HC.id], targetId: p1Target.id });
    for (let i = 0; i < 6; i++) {
      engine.step();
      collect();
    }
    expect(allEffects.some((e) => e.type === 'musket_flash' && e.durationTicks === 8 && e.angle !== undefined)).toBe(true);
    expect(allSounds.some((s) => s.sound === 'musket_fire')).toBe(true);

    // 3. Bombard Cannon firing cannon_blast + cannon_fire + cannonball -> cannon_impact + building_collapse + castle_crumble
    const p0BC = engine.spawnUnit(0, 'bombard_cannon', cx - 9, cy - 3)!;
    const p1Castle = engine.createBuildingEntity(1, 'castle', cx, cy - 5, true);
    p1Castle.hp = 50; // low HP so cannonball destroys it!
    engine.issueCommand({ type: 'attack', playerId: 0, unitIds: [p0BC.id], targetId: p1Castle.id });
    for (let i = 0; i < 40; i++) {
      engine.step();
      collect();
    }
    expect(allEffects.some((e) => e.type === 'cannon_blast' && e.size === 1.3 && e.durationTicks === 14)).toBe(true);
    expect(allSounds.some((s) => s.sound === 'cannon_fire')).toBe(true);
    expect(allEffects.some((e) => e.type === 'cannon_impact' && e.size === 1.45 && e.durationTicks === 26)).toBe(true);
    expect(allSounds.some((s) => s.sound === 'cannon_impact')).toBe(true);
    expect(
      allEffects.some(
        (e) =>
          e.type === 'building_collapse' &&
          e.entityType === 'castle' &&
          e.size === 4 &&
          e.arch === 'middle_east' &&
          e.ownerId === 1 &&
          e.durationTicks === 60,
      ),
    ).toBe(true);
    expect(allSounds.some((s) => s.sound === 'castle_crumble')).toBe(true);

    // 4. Battering Ram smash + smaller building collapse sound
    const p1House = engine.createBuildingEntity(1, 'house', cx + 4, cy + 4, true);
    p1House.hp = 40;
    const p0Ram = engine.spawnUnit(0, 'capped_ram', cx + 3.2, cy + 5)!;
    engine.issueCommand({ type: 'attack', playerId: 0, unitIds: [p0Ram.id], targetId: p1House.id });
    for (let i = 0; i < 15; i++) {
      engine.step();
      collect();
    }
    expect(allEffects.some((e) => e.type === 'ram_smash' && e.size === 1.2 && e.durationTicks === 14)).toBe(true);
    expect(allSounds.some((s) => s.sound === 'ram_hit')).toBe(true);
    expect(allSounds.some((s) => s.sound === 'building_collapse')).toBe(true);

    // 5. Bombard Tower fires cannonball with splashRadius 0.45
    const p0BT = engine.createBuildingEntity(0, 'bombard_tower', cx - 6, cy + 6, true);
    const p1Scout = engine.spawnUnit(1, 'knight', cx - 2, cy + 6.5)!;
    let sawBtcannonball = false;
    for (let i = 0; i < 10; i++) {
      engine.step();
      for (const p of engine.projectiles.values()) {
        if (p.sourceId === p0BT.id && p.type === 'cannonball' && p.splashRadius === 0.45) {
          sawBtcannonball = true;
        }
      }
      collect();
    }
    expect(sawBtcannonball).toBe(true);
    void p1Scout;
  });

  it('initializes Imperial Siege preset cleanly on Arabia, Black Forest, and Gold Rush and launches AI siege probe', () => {
    const mapTypes: Array<MatchConfig['mapType']> = ['arabia', 'black_forest', 'gold_rush'];
    const expectedBuildings: Array<[BuildingTypeId, number]> = [
      ['town_center', 1],
      ['castle', 1],
      ['bombard_tower', 2],
      ['barracks', 1],
      ['archery_range', 1],
      ['stable', 1],
      ['siege_workshop', 1],
      ['blacksmith', 1],
      ['university', 1],
      ['monastery', 1],
      ['house', 4],
    ];

    for (const mapType of mapTypes) {
      const engine = new GameEngine(
        makeConfig({
          mapType,
          mapSize: 'small',
          preset: 'imperial_siege',
          aiDifficulty: 'moderate',
        }),
      );

      // All 5 relics preserved
      const relics = [...engine.resources.values()].filter((r) => r.type === 'relic');
      expect(relics.length).toBe(5);

      for (const p of engine.players) {
        expect(p.age).toBe(3);
        expect(p.resources).toEqual({ food: 5000, wood: 5000, gold: 5000, stone: 3000 });
        expect(p.researchedTechs).toEqual(
          expect.arrayContaining([
            'feudal_age',
            'castle_age',
            'imperial_age',
            'chemistry',
            'ballistics',
            'conscription',
            'masonry',
            'capped_ram_upgrade',
            'onager_upgrade',
          ]),
        );

        const myBuildings = [...engine.buildings.values()].filter((b) => b.ownerId === p.id);
        for (const [bType, count] of expectedBuildings) {
          expect(myBuildings.filter((b) => b.type === bType && b.constructed).length).toBe(count);
        }

        const myUnits = [...engine.units.values()].filter((u) => u.ownerId === p.id);
        expect(myUnits.filter((u) => u.type === 'villager').length).toBe(8);
        expect(myUnits.filter((u) => u.type === 'bombard_cannon').length).toBe(3);
        expect(myUnits.filter((u) => u.type === 'trebuchet').length).toBe(2);
        expect(myUnits.filter((u) => u.type === 'onager').length).toBe(1);
        expect(myUnits.filter((u) => u.type === 'capped_ram').length).toBe(2);
        expect(myUnits.filter((u) => u.type === 'hand_cannoneer').length).toBe(4);
        expect(myUnits.filter((u) => u.type === 'monk').length).toBe(1);
        expect(myUnits.filter((u) => u.type === 'long_swordsman').length).toBe(3);
        expect(myUnits.filter((u) => u.type === 'pikeman').length).toBe(3);

        const expectedUU = p.civ === 'britons' ? 'elite_longbowman' : 'elite_mameluke';
        const expectedCav = p.civ === 'britons' ? 'cavalier' : 'heavy_camel_rider';
        expect(myUnits.filter((u) => u.type === expectedUU).length).toBe(6);
        expect(myUnits.filter((u) => u.type === expectedCav).length).toBe(6);
        expect(p.pop).toBe(40);
        expect(p.popCap).toBe(45);
      }
    }

    // Verify AI launches its opening probing siege wave within 15-25s (300-500 ticks) while keeping home defenders
    const siegeEngine = new GameEngine(
      makeConfig({
        mapType: 'arabia',
        mapSize: 'medium',
        preset: 'imperial_siege',
        aiDifficulty: 'moderate',
      }),
    );

    // At tick 200 (10s), AI should still be holding its vanguard at home
    for (let i = 0; i < 200; i++) siegeEngine.step();
    const aiUnitsEarly = [...siegeEngine.units.values()].filter(
      (u) => u.ownerId === 1 && u.type === 'bombard_cannon',
    );
    expect(aiUnitsEarly.every((u) => u.order.type === 'idle')).toBe(true);

    // By tick 420 (21s), AI should have launched its probing wave with cannons/trebs/cavalry while leaving defenders home
    for (let i = 0; i < 220; i++) siegeEngine.step();
    const aiMil = [...siegeEngine.units.values()].filter(
      (u) => u.ownerId === 1 && u.type !== 'villager' && u.type !== 'monk',
    );
    const marching = aiMil.filter(
      (u) => u.order.type === 'attack_move' || u.order.type === 'attack_unit' || u.order.type === 'attack_building',
    );
    const defendersAtHome = aiMil.filter((u) => u.order.type === 'idle');
    expect(marching.length).toBeGreaterThanOrEqual(10);
    expect(marching.some((u) => u.type === 'bombard_cannon')).toBe(true);
    expect(marching.some((u) => u.type === 'trebuchet')).toBe(true);
    expect(defendersAtHome.length).toBeGreaterThanOrEqual(8);
  });

  it('starts both players with 10,000 of each resource in 10k mode for Classic and Imperial Siege presets', () => {
    const classic10k = new GameEngine(makeConfig({ startingResources: '10k' }));
    for (const p of classic10k.players) {
      expect(p.resources).toEqual({
        food: 10000,
        wood: 10000,
        gold: 10000,
        stone: 10000,
      });
    }

    // Round-trip save/load preserves 10k config & resources
    const restored = GameEngine.deserialize(classic10k.serialize());
    expect(restored.config.startingResources).toBe('10k');
    for (const p of restored.players) {
      expect(p.resources).toEqual({
        food: 10000,
        wood: 10000,
        gold: 10000,
        stone: 10000,
      });
    }

    // Imperial Siege preserves 10k stockpile instead of clamping down to 5,000 / 3,000
    const imperial10k = new GameEngine(
      makeConfig({ preset: 'imperial_siege', startingResources: '10k' }),
    );
    for (const p of imperial10k.players) {
      expect(p.age).toBe(3);
      expect(p.resources).toEqual({
        food: 10000,
        wood: 10000,
        gold: 10000,
        stone: 10000,
      });
    }

    // Imperial Siege also preserves Deathmatch stockpile
    const imperialDM = new GameEngine(
      makeConfig({ preset: 'imperial_siege', startingResources: 'deathmatch' }),
    );
    for (const p of imperialDM.players) {
      expect(p.resources).toEqual({
        food: 20000,
        wood: 20000,
        gold: 10000,
        stone: 5000,
      });
    }
  });

  it('unlocks every building (no prerequisites), every tech, and every max-tier unit in Post-Imperial mode', () => {
    const engine = new GameEngine(
      makeConfig({
        preset: 'post_imperial',
        postImperial: true,
        startingAge: 3,
        startingResources: '10k',
      }),
    );

    const findOpenSpot = (playerId: number, bType: BuildingTypeId): { x: number; y: number } | null => {
      const tc = [...engine.buildings.values()].find(
        (b) => b.ownerId === playerId && b.type === 'town_center',
      )!;
      for (let r = 4; r <= 18; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const tx = tc.tileX + dx;
            const ty = tc.tileY + dy;
            if (engine.canPlaceBuilding(playerId, bType, tx, ty)) {
              return { x: tx, y: ty };
            }
          }
        }
      }
      return null;
    };

    for (const p of engine.players) {
      expect(p.age).toBe(3);
      expect(p.resources).toEqual({ food: 10000, wood: 10000, gold: 10000, stone: 10000 });

      // Watch Tower automatically resolves to fully upgraded Keep
      expect(engine.getEffectiveBuildingType(p.id, 'watch_tower')).toBe('keep');

      // Every generic unit line is immediately upgraded to max Imperial tier for both Britons and Saracens
      expect(engine.getEffectiveUnitType(p.id, 'militia')).toBe('champion');
      expect(engine.getEffectiveUnitType(p.id, 'spearman')).toBe('halberdier');
      expect(engine.getEffectiveUnitType(p.id, 'archer')).toBe('arbalester');
      expect(engine.getEffectiveUnitType(p.id, 'skirmisher')).toBe('elite_skirmisher');
      expect(engine.getEffectiveUnitType(p.id, 'cavalry_archer')).toBe('heavy_cavalry_archer');
      expect(engine.getEffectiveUnitType(p.id, 'scout_cavalry')).toBe('light_cavalry');
      expect(engine.getEffectiveUnitType(p.id, 'knight')).toBe('cavalier');
      expect(engine.getEffectiveUnitType(p.id, 'camel_rider')).toBe('heavy_camel_rider');
      expect(engine.getEffectiveUnitType(p.id, 'battering_ram')).toBe('capped_ram');
      expect(engine.getEffectiveUnitType(p.id, 'mangonel')).toBe('onager');

      // Starting scout is already upgraded to Light Cavalry
      const myUnits = [...engine.units.values()].filter((u) => u.ownerId === p.id);
      expect(myUnits.some((u) => u.type === 'light_cavalry')).toBe(true);

      // Civ unique unit & techs are fully unlocked
      if (p.civ === 'britons') {
        expect(engine.getEffectiveUnitType(p.id, 'longbowman')).toBe('elite_longbowman');
        expect(p.researchedTechs).toEqual(
          expect.arrayContaining(['yeomen', 'warwolf', 'bloodlines', 'thumb_ring', 'keep_upgrade', 'bombard_tower_tech']),
        );
      } else {
        expect(engine.getEffectiveUnitType(p.id, 'mameluke')).toBe('elite_mameluke');
        expect(p.researchedTechs).toEqual(
          expect.arrayContaining(['zealotry', 'counterweights', 'cavalier_upgrade', 'halberdier_upgrade', 'keep_upgrade', 'bombard_tower_tech']),
        );
      }
    }

    // Prerequisite buildings are bypassed: player 0 can immediately place Archery Range, Stable, Siege Workshop,
    // Market, Farm, Castle, Keep, Bombard Tower, Wonder at tick 0 with only a Town Center!
    const directBuildings: BuildingTypeId[] = [
      'archery_range',
      'stable',
      'siege_workshop',
      'market',
      'farm',
      'castle',
      'watch_tower',
      'bombard_tower',
      'monastery',
      'university',
      'stone_wall',
      'gate',
      'wonder',
    ];
    for (const bType of directBuildings) {
      expect(findOpenSpot(0, bType)).not.toBeNull();
    }

    // Verify player 0 (Britons) can immediately train Heavy Camel Rider from a Stable & Bombard Cannon from a Siege Workshop
    const stableSpot = findOpenSpot(0, 'stable')!;
    const stable = engine.createBuildingEntity(0, 'stable', stableSpot.x, stableSpot.y, true);
    const castleSpot = findOpenSpot(0, 'castle')!;
    const castle = engine.createBuildingEntity(0, 'castle', castleSpot.x, castleSpot.y, true);
    const siegeSpot = findOpenSpot(0, 'siege_workshop')!;
    const siege = engine.createBuildingEntity(0, 'siege_workshop', siegeSpot.x, siegeSpot.y, true);

    expect(engine.canTrainUnit(0, stable.id, 'camel_rider').ok).toBe(true);
    expect(engine.canTrainUnit(0, stable.id, 'knight').ok).toBe(true);
    expect(engine.canTrainUnit(0, castle.id, 'longbowman').ok).toBe(true);
    expect(engine.canTrainUnit(0, castle.id, 'trebuchet').ok).toBe(true);
    expect(engine.canTrainUnit(0, siege.id, 'bombard_cannon').ok).toBe(true);

    // Save/load preserves postImperial flag
    const restored = GameEngine.deserialize(engine.serialize());
    expect(restored.config.postImperial).toBe(true);
    expect(restored.config.preset).toBe('post_imperial');
  });

  it('queues multiple buildings with Ctrl/Shift and auto-continues villagers onto nearby unfinished buildings', () => {
    const engine = new GameEngine(
      makeConfig({ preset: 'post_imperial', postImperial: true, startingResources: '10k' }),
    );
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    const vil = [...engine.units.values()].find((u) => u.ownerId === 0 && u.type === 'villager')!;

    // Find 3 nearby valid 2x2 spots for Houses
    const spots: Array<{ x: number; y: number }> = [];
    for (let r = 4; r <= 14 && spots.length < 3; r++) {
      for (let dy = -r; dy <= r && spots.length < 3; dy++) {
        for (let dx = -r; dx <= r && spots.length < 3; dx++) {
          const tx = tc.tileX + dx;
          const ty = tc.tileY + dy;
          if (
            spots.every((s) => Math.abs(s.x - tx) >= 3 || Math.abs(s.y - ty) >= 3) &&
            engine.canPlaceBuilding(0, 'house', tx, ty)
          ) {
            spots.push({ x: tx, y: ty });
          }
        }
      }
    }
    expect(spots.length).toBe(3);

    // Place 3 Houses while holding Ctrl (queue: true) with the same single villager
    for (const s of spots) {
      expect(
        engine.issueCommand({
          type: 'build_place',
          playerId: 0,
          villagerIds: [vil.id],
          buildingType: 'house',
          tileX: s.x,
          tileY: s.y,
          queue: true,
        }),
      ).toBe(true);
    }

    const houses = [...engine.buildings.values()].filter((b) => b.ownerId === 0 && b.type === 'house');
    expect(houses.length).toBe(3);

    // Villager should stay committed to House #1 rather than abandoning it for House #3
    expect(vil.order.type).toBe('build');
    expect(vil.order.targetEntityId).toBe(houses[0].id);

    // Step simulation (110 seconds = 2200 ticks, enough for 1 villager to build all 3 x 25s houses + walk)
    for (let i = 0; i < 2200; i++) {
      engine.step();
    }

    // All 3 houses should be automatically finished by the single villager!
    expect(houses.every((h) => h.constructed)).toBe(true);
  });

  it('computes clean 8-way wall lines, places dragged walls, and auto-builds every segment', () => {
    // 1. NW-SE (+x) with minor 1-tile cursor drift snaps straight
    const nwSe = computeWallLineTiles(10, 10, 15, 11, 72, 72);
    expect(nwSe).toEqual([
      { tileX: 10, tileY: 10 },
      { tileX: 11, tileY: 10 },
      { tileX: 12, tileY: 10 },
      { tileX: 13, tileY: 10 },
      { tileX: 14, tileY: 10 },
      { tileX: 15, tileY: 10 },
    ]);

    // 2. NE-SW (+y) snaps straight along Y
    const neSw = computeWallLineTiles(10, 10, 10, 14, 72, 72);
    expect(neSw).toEqual([
      { tileX: 10, tileY: 10 },
      { tileX: 10, tileY: 11 },
      { tileX: 10, tileY: 12 },
      { tileX: 10, tileY: 13 },
      { tileX: 10, tileY: 14 },
    ]);

    // 3. Screen-horizontal E-W (+x, -y) diagonal tile line
    const eastWest = computeWallLineTiles(10, 15, 13, 12, 72, 72);
    expect(eastWest).toEqual([
      { tileX: 10, tileY: 15 },
      { tileX: 11, tileY: 14 },
      { tileX: 12, tileY: 13 },
      { tileX: 13, tileY: 12 },
    ]);

    // 4. Screen-vertical N-S (+x, +y) diagonal tile line
    const northSouth = computeWallLineTiles(10, 10, 13, 13, 72, 72);
    expect(northSouth).toEqual([
      { tileX: 10, tileY: 10 },
      { tileX: 11, tileY: 11 },
      { tileX: 12, tileY: 12 },
      { tileX: 13, tileY: 13 },
    ]);

    // 5. Place a 5-tile stone wall via build_wall_line and verify villager builds every segment
    const engine = new GameEngine(
      makeConfig({ preset: 'post_imperial', postImperial: true, startingResources: '10k' }),
    );
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    const vil = [...engine.units.values()].find((u) => u.ownerId === 0 && u.type === 'villager')!;

    let lineTiles: Array<{ tileX: number; tileY: number }> = [];
    for (let dy = -12; dy <= 12 && lineTiles.length === 0; dy++) {
      for (let dx = -12; dx <= 12 && lineTiles.length === 0; dx++) {
        const candidate = computeWallLineTiles(tc.tileX + dx, tc.tileY + dy, tc.tileX + dx + 4, tc.tileY + dy, engine.mapWidth, engine.mapHeight);
        if (
          candidate.length === 5 &&
          candidate.every((t) => engine.canPlaceBuilding(0, 'stone_wall', t.tileX, t.tileY))
        ) {
          lineTiles = candidate;
        }
      }
    }
    expect(lineTiles.length).toBe(5);

    const stoneBefore = engine.players[0].resources.stone;
    expect(
      engine.issueCommand({
        type: 'build_wall_line',
        playerId: 0,
        villagerIds: [vil.id],
        buildingType: 'stone_wall',
        tiles: lineTiles,
      }),
    ).toBe(true);
    expect(engine.players[0].resources.stone).toBe(stoneBefore - 25); // 5 x 5 Stone

    const walls = [...engine.buildings.values()].filter((b) => b.ownerId === 0 && b.type === 'stone_wall');
    expect(walls.length).toBe(5);

    // Step 80s (1600 ticks): villager automatically completes all 5 stone wall segments (10s each)
    for (let i = 0; i < 1600; i++) {
      engine.step();
    }
    expect(walls.every((w) => w.constructed)).toBe(true);
  });

  it('auto-orients Gates to fit wall gaps or replace straight own walls, and honors manual rotation', () => {
    const engine = new GameEngine(
      makeConfig({ preset: 'post_imperial', postImperial: true, startingResources: '10k' }),
    );
    const vil = [...engine.units.values()].find((u) => u.ownerId === 0 && u.type === 'villager')!;

    // Find a clean 8x8 open patch near the map center
    const cx = Math.floor(engine.mapWidth * 0.5);
    const cy = Math.floor(engine.mapHeight * 0.5);
    let patchX = cx;
    let patchY = cy;
    outer: for (let r = 0; r <= 20; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const ox = cx + dx;
          const oy = cy + dy;
          let ok = true;
          for (let py = 0; py < 8 && ok; py++) {
            for (let px = 0; px < 8 && ok; px++) {
              if (!engine.canPlaceBuilding(0, 'stone_wall', ox + px, oy + py)) ok = false;
            }
          }
          if (ok) {
            patchX = ox;
            patchY = oy;
            break outer;
          }
        }
      }
    }

    // 1. Two NW-SE stone walls flanking a 2-tile gap at (patchX + 2..3, patchY + 1)
    engine.createBuildingEntity(0, 'stone_wall', patchX + 1, patchY + 1, true);
    engine.createBuildingEntity(0, 'stone_wall', patchX + 4, patchY + 1, true);
    expect(detectGateOrientation(engine.buildings.values(), patchX + 2, patchY + 1, 2)).toBe('nw_se');

    expect(
      engine.issueCommand({
        type: 'build_place',
        playerId: 0,
        villagerIds: [vil.id],
        buildingType: 'gate',
        tileX: patchX + 2,
        tileY: patchY + 1,
      }),
    ).toBe(true);
    const nwSeGate = [...engine.buildings.values()].find(
      (b) => b.type === 'gate' && b.tileX === patchX + 2 && b.tileY === patchY + 1,
    )!;
    expect(nwSeGate.gateOrientation).toBe('nw_se');

    // 2. Continuous NE-SW straight wall -> placing a Gate directly onto own walls replaces them & auto-orients 'ne_sw'
    const wallA = engine.createBuildingEntity(0, 'stone_wall', patchX + 6, patchY + 1, true);
    const wallB = engine.createBuildingEntity(0, 'stone_wall', patchX + 6, patchY + 2, true);
    const wallC = engine.createBuildingEntity(0, 'stone_wall', patchX + 6, patchY + 3, true);
    const wallD = engine.createBuildingEntity(0, 'stone_wall', patchX + 6, patchY + 4, true);
    expect(engine.canPlaceBuilding(0, 'gate', patchX + 5, patchY + 2)).toBe(true);
    expect(detectGateOrientation(engine.buildings.values(), patchX + 5, patchY + 2, 2)).toBe('ne_sw');

    expect(
      engine.issueCommand({
        type: 'build_place',
        playerId: 0,
        villagerIds: [vil.id],
        buildingType: 'gate',
        tileX: patchX + 5,
        tileY: patchY + 2,
      }),
    ).toBe(true);
    const neSwGate = [...engine.buildings.values()].find(
      (b) => b.type === 'gate' && b.tileX === patchX + 5 && b.tileY === patchY + 2,
    )!;
    expect(neSwGate.gateOrientation).toBe('ne_sw');
    // Overlapping middle wall tiles B and C were replaced cleanly; flanking walls A and D remain
    expect(engine.buildings.has(wallB.id)).toBe(false);
    expect(engine.buildings.has(wallC.id)).toBe(false);
    expect(engine.buildings.has(wallA.id)).toBe(true);
    expect(engine.buildings.has(wallD.id)).toBe(true);

    // 3. Explicit manual orientation override is respected and preserved across save/load
    expect(
      engine.issueCommand({
        type: 'build_place',
        playerId: 0,
        villagerIds: [vil.id],
        buildingType: 'gate',
        tileX: patchX + 1,
        tileY: patchY + 5,
        gateOrientation: 'nw_se',
      }),
    ).toBe(true);
    const manualGate = [...engine.buildings.values()].find(
      (b) => b.type === 'gate' && b.tileX === patchX + 1 && b.tileY === patchY + 5,
    )!;
    expect(manualGate.gateOrientation).toBe('nw_se');

    const restored = GameEngine.deserialize(engine.serialize());
    expect(restored.buildings.get(nwSeGate.id)?.gateOrientation).toBe('nw_se');
    expect(restored.buildings.get(neSwGate.id)?.gateOrientation).toBe('ne_sw');
    expect(restored.buildings.get(manualGate.id)?.gateOrientation).toBe('nw_se');
  });
});
