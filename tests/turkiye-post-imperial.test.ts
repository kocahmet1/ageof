import { describe, expect, it } from 'vitest';
import type { MatchConfig } from '../src/core/types';
import { GameEngine } from '../src/sim/GameEngine';
import { UNITS } from '../src/sim/GameData';
import { TOWN_BATTLE_MAP_SIZE, TOWN_PLAN } from '../src/town/Town';
import { Model } from '../src/render/Model';
import { figure } from '../src/render/Figure';

function makePostImperialTurkiyeConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    seed: 202607,
    mapType: 'anadolu',
    mapSize: 'large',
    victoryMode: 'conquest',
    startingResources: '10k',
    startingAge: 3,
    postImperial: true,
    preset: 'post_imperial',
    peaceful: false,
    maxPop: 200,
    playerCiv: 'turkiye',
    playerColor: 1,
    aiCiv: 'saracens',
    aiColor: 0,
    aiDifficulty: 'standard',
    hero: false,
    tokatci: false,
    ...overrides,
  };
}

describe('Türkiye Post-Imperial gameplay', () => {
  it('generates a grand 320x320 battlefield with Türkiye town and comparable rival city, both starting with zero soldiers', () => {
    const engine = new GameEngine(makePostImperialTurkiyeConfig());

    expect(engine.mapWidth).toBe(TOWN_BATTLE_MAP_SIZE);
    expect(engine.mapHeight).toBe(TOWN_BATTLE_MAP_SIZE);
    expect(engine.config.townOrigin).toBeDefined();

    // Türkiye starts with its full Şehir İnşası district town (56 buildings)
    const trBuildings = [...engine.buildings.values()].filter((b) => b.ownerId === 0);
    expect(trBuildings.length).toBe(TOWN_PLAN.buildings.length);
    expect(trBuildings.every((b) => b.constructed)).toBe(true);
    expect(engine.players[0].popCap).toBe(200);

    // Rival (Saracens) starts with a comparable established Post-Imperial medieval city
    const rivalBuildings = [...engine.buildings.values()].filter((b) => b.ownerId === 1);
    const rivalTypes = new Set(rivalBuildings.map((b) => b.type));
    expect(rivalBuildings.length).toBeGreaterThanOrEqual(45);
    expect(rivalBuildings.every((b) => b.constructed)).toBe(true);
    expect(rivalTypes.has('town_center')).toBe(true);
    expect(rivalTypes.has('castle')).toBe(true);
    expect(rivalTypes.has('market')).toBe(true);
    expect(rivalTypes.has('monastery')).toBe(true);
    expect(rivalTypes.has('university')).toBe(true);
    expect(rivalTypes.has('blacksmith')).toBe(true);
    expect(rivalTypes.has('barracks')).toBe(true);
    expect(rivalTypes.has('archery_range')).toBe(true);
    expect(rivalTypes.has('stable')).toBe(true);
    expect(rivalTypes.has('siege_workshop')).toBe(true);
    expect(rivalTypes.has('farm')).toBe(true);
    expect(engine.players[1].popCap).toBeGreaterThanOrEqual(140);

    // Both cities sit cleanly separated across the battlefield
    const trTc = trBuildings.find((b) => b.type === 'town_center')!;
    const rivalTc = rivalBuildings.find((b) => b.type === 'town_center')!;
    const separation = Math.hypot(trTc.tileX - rivalTc.tileX, trTc.tileY - rivalTc.tileY);
    expect(separation).toBeGreaterThan(180);

    // Neither civilization starts with any soldiers — workers/villagers + NPCs only
    const trOwnedUnits = [...engine.units.values()].filter((u) => u.ownerId === 0);
    const rivalOwnedUnits = [...engine.units.values()].filter((u) => u.ownerId === 1);
    expect(trOwnedUnits.length).toBe(6);
    expect(trOwnedUnits.every((u) => u.type === 'villager')).toBe(true);
    expect(rivalOwnedUnits.length).toBe(12);
    expect(rivalOwnedUnits.every((u) => u.type === 'villager')).toBe(true);

    // Both cities have living uncontrollable NPCs
    const trNpcs = [...engine.units.values()].filter((u) => u.npc?.factionId === 0);
    const rivalNpcs = [...engine.units.values()].filter((u) => u.npc?.factionId === 1);
    expect(trNpcs.length).toBe(37);
    expect(rivalNpcs.length).toBe(28);
    expect(trNpcs.every((u) => u.ownerId === -1 && u.type === 'civilian')).toBe(true);
    expect(rivalNpcs.every((u) => u.ownerId === -1 && u.type === 'civilian')).toBe(true);

    // Both sides have Post-Imperial unlocks applied
    expect(engine.players[0].age).toBe(3);
    expect(engine.players[1].age).toBe(3);
    expect(engine.players[0].researchedTechs).toContain('loom');
    expect(engine.players[1].researchedTechs).toContain('loom');
  });

  it('supports human medieval civ vs AI Türkiye and Türkiye mirror in Post-Imperial with zero starting soldiers', () => {
    const britonsVsTr = new GameEngine(
      makePostImperialTurkiyeConfig({ playerCiv: 'britons', aiCiv: 'turkiye', mapType: 'arabia' })
    );
    expect(britonsVsTr.mapWidth).toBe(TOWN_BATTLE_MAP_SIZE);
    expect([...britonsVsTr.units.values()].filter((u) => u.ownerId === 0).every((u) => u.type === 'villager')).toBe(true);
    expect([...britonsVsTr.units.values()].filter((u) => u.ownerId === 1).every((u) => u.type === 'villager')).toBe(true);
    expect([...britonsVsTr.units.values()].filter((u) => u.npc?.factionId === 0).length).toBe(28);
    expect([...britonsVsTr.units.values()].filter((u) => u.npc?.factionId === 1).length).toBe(37);

    const mirror = new GameEngine(
      makePostImperialTurkiyeConfig({ playerCiv: 'turkiye', aiCiv: 'turkiye', mapType: 'gold_rush' })
    );
    expect(mirror.mapWidth).toBe(TOWN_BATTLE_MAP_SIZE);
    expect([...mirror.units.values()].filter((u) => u.ownerId === 0).every((u) => u.type === 'villager')).toBe(true);
    expect([...mirror.units.values()].filter((u) => u.ownerId === 1).every((u) => u.type === 'villager')).toBe(true);
    expect([...mirror.units.values()].filter((u) => u.npc?.factionId === 1).length).toBeGreaterThanOrEqual(20);
  });

  it('keeps NPCs uncontrollable, excluded from pop/idle/conquest, and autonomously active', () => {
    const engine = new GameEngine(makePostImperialTurkiyeConfig());
    const trNpcs = [...engine.units.values()].filter((u) => u.npc?.factionId === 0);
    const npc = trNpcs[0];

    // Commands from player 0 cannot control, delete, or change stance of NPCs
    expect(engine.issueCommand({ type: 'move', playerId: 0, unitIds: [npc.id], x: npc.x + 5, y: npc.y })).toBe(false);
    expect(engine.issueCommand({ type: 'delete', playerId: 0, entityIds: [npc.id] })).toBe(false);
    expect(engine.issueCommand({ type: 'set_stance', playerId: 0, unitIds: [npc.id], stance: 'aggressive' })).toBe(false);
    expect(engine.units.has(npc.id)).toBe(true);

    // Pop cap & idle selectors ignore NPCs
    expect(engine.players[0].pop).toBe(6);
    expect(engine.players[1].pop).toBe(12);
    expect(engine.getIdleVillagers(0).every((u) => !u.npc)).toBe(true);
    expect(engine.getIdleMilitary(0).length).toBe(0);

    // NPCs move around going about their business
    const initialPositions = new Map(trNpcs.map((u) => [u.id, { x: u.x, y: u.y }]));
    for (let i = 0; i < 60; i++) engine.step();
    const movedCount = trNpcs.filter((u) => {
      const p0 = initialPositions.get(u.id)!;
      return Math.hypot(u.x - p0.x, u.y - p0.y) > 0.25;
    }).length;
    expect(movedCount).toBeGreaterThan(10);
  });

  it('gives NPCs exact villager durability, lets enemy attacks/shots/splash kill them, and protects friendly NPCs', () => {
    const engine = new GameEngine(makePostImperialTurkiyeConfig());

    // 1. Exact durability match with villager (Loomed Post-Imperial: 40 HP, 1 melee / 2 pierce armor)
    const vilStats = engine.getResolvedUnitStats(0, 'villager');
    const npcStats = engine.getResolvedUnitStats(0, 'civilian');
    expect(npcStats.hp).toBe(vilStats.hp);
    expect(npcStats.meleeArmor).toBe(vilStats.meleeArmor);
    expect(npcStats.pierceArmor).toBe(vilStats.pierceArmor);
    expect(UNITS.civilian.armorClasses).toEqual(UNITS.villager.armorClasses);

    const trNpc = [...engine.units.values()].find((u) => u.npc?.factionId === 0)!;
    expect(trNpc.hp).toBe(vilStats.hp);
    expect(trNpc.maxHp).toBe(vilStats.hp);

    // 2. Friendly Turkish soldier cannot attack or hurt its own town NPC
    const friendlySpot = engine.findSafeSpawnNear(trNpc.x + 2, trNpc.y);
    const friendlyPiyade = engine.spawnUnit(0, 'piyade', friendlySpot.x, friendlySpot.y)!;
    expect(
      engine.issueCommand({ type: 'attack', playerId: 0, unitIds: [friendlyPiyade.id], targetId: trNpc.id })
    ).toBe(false);
    for (let i = 0; i < 30; i++) engine.step();
    expect(trNpc.hp).toBe(trNpc.maxHp);

    // 3. Enemy Monk cannot convert an NPC
    const enemyMonkSpot = engine.findSafeSpawnNear(trNpc.x + 3, trNpc.y + 1);
    const enemyMonk = engine.spawnUnit(1, 'monk', enemyMonkSpot.x, enemyMonkSpot.y)!;
    expect(
      engine.issueCommand({ type: 'convert', playerId: 1, monkIds: [enemyMonk.id], targetUnitId: trNpc.id })
    ).toBe(false);
    engine.units.delete(enemyMonk.id);
    engine.units.delete(friendlyPiyade.id);

    // 4. Enemy soldier shoots and kills the Turkish NPC, emitting a townsfolk corpse and panicking neighbors
    const killerSpot = engine.findSafeSpawnNear(trNpc.x + 2.5, trNpc.y);
    const enemyArb = engine.spawnUnit(1, 'arbalester', killerSpot.x, killerSpot.y)!;
    expect(
      engine.issueCommand({ type: 'attack', playerId: 1, unitIds: [enemyArb.id], targetId: trNpc.id })
    ).toBe(true);

    let sawCorpseWithTownsfolk = false;
    let sawPanic = false;
    for (let i = 0; i < 200 && engine.units.has(trNpc.id); i++) {
      engine.step();
      if ((trNpc.npc?.panicTimer ?? 0) > 0) sawPanic = true;
      for (const eff of engine.effects) {
        if (eff.type === 'unit_death' && eff.entityType === 'civilian' && eff.townsfolk === trNpc.npc?.style) {
          sawCorpseWithTownsfolk = true;
        }
      }
    }
    expect(engine.units.has(trNpc.id)).toBe(false);
    expect(sawPanic).toBe(true);
    expect(sawCorpseWithTownsfolk).toBe(true);
    // Killing unarmed civilians must not award military veterancy kills
    expect(enemyArb.kills ?? 0).toBe(0);

    // 5. Threat priority: enemy soldier prioritizes an armed Turkish defender over a closer civilian NPC
    const rivalNpc = [...engine.units.values()].find((u) => u.npc?.factionId === 1)!;
    const trPiyadeSpot = engine.findSafeSpawnNear(rivalNpc.x + 2.0, rivalNpc.y);
    const rivalChampSpot = engine.findSafeSpawnNear(rivalNpc.x + 4.5, rivalNpc.y);
    const trPiyade = engine.spawnUnit(0, 'piyade', trPiyadeSpot.x, trPiyadeSpot.y)!;
    const rivalChamp = engine.spawnUnit(1, 'champion', rivalChampSpot.x, rivalChampSpot.y)!;
    trPiyade.stance = 'aggressive';
    rivalChamp.stance = 'no_attack';
    for (let i = 0; i < 15; i++) engine.step();
    expect(trPiyade.order.type).toBe('attack_unit');
    expect(trPiyade.order.targetEntityId).toBe(rivalChamp.id);
    // And Turkish splash / bullets can also kill rival medieval NPCs when targeted directly
    engine.units.delete(rivalChamp.id);
    expect(
      engine.issueCommand({ type: 'attack', playerId: 0, unitIds: [trPiyade.id], targetId: rivalNpc.id })
    ).toBe(true);
    for (let i = 0; i < 120 && engine.units.has(rivalNpc.id); i++) engine.step();
    expect(engine.units.has(rivalNpc.id)).toBe(false);
  });

  it('gives Turkish soldiers viable breaching damage against medieval Post-Imperial castles and lets AI recruit from zero soldiers', () => {
    const engine = new GameEngine(makePostImperialTurkiyeConfig({ aiCiv: 'britons', aiDifficulty: 'hard' }));
    const castle = [...engine.buildings.values()].find((b) => b.ownerId === 1 && b.type === 'castle')!;
    const startHp = castle.hp;

    // Spawn 6 Makineli Tüfekçi firing at the Post-Imperial Castle
    const squad: number[] = [];
    for (let i = 0; i < 6; i++) {
      const spot = engine.findSafeSpawnNear(castle.tileX - 4, castle.tileY + i);
      const u = engine.spawnUnit(0, 'makineli_tufekci', spot.x, spot.y)!;
      squad.push(u.id);
    }
    expect(engine.issueCommand({ type: 'attack', playerId: 0, unitIds: squad, targetId: castle.id })).toBe(true);
    for (let i = 0; i < 60; i++) engine.step();
    // Should deal substantial siege/breaching damage (not 1 HP per shot!)
    expect(startHp - castle.hp).toBeGreaterThan(250);

    // Rival AI (which started with 0 soldiers) recruits military units cleanly
    const fresh = new GameEngine(makePostImperialTurkiyeConfig({ aiCiv: 'britons', aiDifficulty: 'hard' }));
    for (let i = 0; i < 400; i++) fresh.step();
    const rivalMilitary = [...fresh.units.values()].filter(
      (u) => u.ownerId === 1 && u.type !== 'villager' && !u.npc
    );
    expect(rivalMilitary.length).toBeGreaterThan(0);
  });

  it('renders medieval and Turkish townsfolk in living and falling death poses cleanly', () => {
    for (const civ of ['turkiye', 'britons', 'saracens'] as const) {
      for (const state of ['walk', 'die'] as const) {
        const img = Model.renderSSAA(96, 112, 88, 2, 0.4, (m) => {
          figure(m, {
            type: 'civilian',
            civ,
            townsfolk: 2,
            state,
            facing: 0.5,
            phase: state === 'die' ? 0.8 : 0.3,
            team: 0,
            job: null,
            cargo: null,
            variant: 0,
          });
        });
        let opaque = 0;
        for (let i = 3; i < img.length; i += 4) if (img[i] > 100) opaque++;
        expect(opaque).toBeGreaterThan(250);
      }
    }
  });

  it('serializes the 320x320 battle map compactly and preserves NPC states on round-trip', () => {
    const engine = new GameEngine(makePostImperialTurkiyeConfig());
    const targetNpc = [...engine.units.values()].find((u) => u.npc?.factionId === 0)!;
    targetNpc.hp = 17;
    const doomedNpc = [...engine.units.values()].find((u) => u.npc?.factionId === 1)!;
    engine.killUnit(doomedNpc.id, 0);

    for (let i = 0; i < 20; i++) engine.step();

    const json = engine.serialize();
    // Compact tile RLE encoding keeps a 320x320 save well under 1.5 MB (safe for localStorage!)
    expect(json.length).toBeLessThan(1_500_000);

    const restored = GameEngine.deserialize(json);
    expect(restored.mapWidth).toBe(TOWN_BATTLE_MAP_SIZE);
    expect(restored.mapHeight).toBe(TOWN_BATTLE_MAP_SIZE);
    expect(restored.config.townOrigin).toEqual(engine.config.townOrigin);
    expect(restored.townBall).toEqual(engine.townBall);
    expect(restored.units.get(targetNpc.id)?.hp).toBe(17);
    expect(restored.units.get(targetNpc.id)?.npc?.factionId).toBe(0);
    expect(restored.units.has(doomedNpc.id)).toBe(false);
    // Spot-check tile fidelity across the 320x320 grid
    for (let i = 0; i < engine.tiles.length; i += 503) {
      expect(restored.tiles[i]).toEqual(engine.tiles[i]);
    }
  });

  it('kills enemy NPCs via siege splash and defensive towers while ignoring them for Conquest victory', () => {
    const engine = new GameEngine(makePostImperialTurkiyeConfig());

    // 1. Enemy Onager attack-ground splash damages/kills Turkish NPCs, while friendly splash does NOT hurt own NPCs
    const trNpc = [...engine.units.values()].find((u) => u.npc?.factionId === 0)!;
    // Pause the NPC briefly and fire from beyond the 5.5-tile panic scan so the boulder lands squarely on the square
    trNpc.npc!.rest = 10;
    const onagerSpot = engine.findSafeSpawnNear(trNpc.x + 7.2, trNpc.y);
    const enemyOnager = engine.spawnUnit(1, 'onager', onagerSpot.x, onagerSpot.y)!;
    expect(
      engine.issueCommand({
        type: 'attack_ground',
        playerId: 1,
        unitIds: [enemyOnager.id],
        x: trNpc.x,
        y: trNpc.y,
      })
    ).toBe(true);
    for (let i = 0; i < 160 && engine.units.has(trNpc.id); i++) engine.step();
    expect(engine.units.has(trNpc.id)).toBe(false);
    engine.units.delete(enemyOnager.id);

    // Friendly Onager splash must NEVER hurt its own team's NPCs
    const rivalNpcSafe = [...engine.units.values()].find((u) => u.npc?.factionId === 1)!;
    rivalNpcSafe.npc!.rest = 10;
    const friendlyOnagerSpot = engine.findSafeSpawnNear(rivalNpcSafe.x + 7.2, rivalNpcSafe.y);
    const friendlyOnager = engine.spawnUnit(1, 'onager', friendlyOnagerSpot.x, friendlyOnagerSpot.y)!;
    engine.issueCommand({
      type: 'attack_ground',
      playerId: 1,
      unitIds: [friendlyOnager.id],
      x: rivalNpcSafe.x,
      y: rivalNpcSafe.y,
    });
    for (let i = 0; i < 80; i++) engine.step();
    expect(engine.units.has(rivalNpcSafe.id)).toBe(true);
    expect(rivalNpcSafe.hp).toBe(rivalNpcSafe.maxHp);
    engine.units.delete(friendlyOnager.id);

    // 2. Rival defensive Keep fires on an enemy (Turkish) NPC wandering in range
    const keep = [...engine.buildings.values()].find((b) => b.ownerId === 1 && b.type === 'keep')!;
    const victimNpc = [...engine.units.values()].find((u) => u.npc?.factionId === 0)!;
    const nearKeep = engine.findSafeSpawnNear(keep.tileX + 3, keep.tileY + 1);
    victimNpc.x = victimNpc.prevX = nearKeep.x;
    victimNpc.y = victimNpc.prevY = nearKeep.y;
    const hpBeforeTower = victimNpc.hp;
    for (let i = 0; i < 80 && engine.units.has(victimNpc.id); i++) engine.step();
    expect(!engine.units.has(victimNpc.id) || victimNpc.hp < hpBeforeTower).toBe(true);

    // 3. Conquest victory does NOT stall on surviving NPCs once player 1's units & production buildings are gone
    const prodTypes = new Set([
      'town_center',
      'barracks',
      'archery_range',
      'stable',
      'castle',
      'siege_workshop',
      'monastery',
      'karakol',
    ]);
    for (const u of [...engine.units.values()]) {
      if (u.ownerId === 1) engine.units.delete(u.id);
    }
    for (const b of [...engine.buildings.values()]) {
      if (b.ownerId === 1 && prodTypes.has(b.type)) engine.removeBuilding(b.id, false, 0);
    }
    // Rival still has living medieval townsfolk NPCs
    expect([...engine.units.values()].some((u) => u.npc?.factionId === 1)).toBe(true);
    for (let i = 0; i < 15 && engine.winnerTeam === null; i++) engine.step();
    expect(engine.winnerTeam).toBe(0);
    expect(engine.players[1].defeated).toBe(true);
  });

  it('initializes Turkish Post-Imperial cleanly across all 5 map types', () => {
    for (const mapType of ['anadolu', 'arabia', 'riverlands', 'black_forest', 'gold_rush'] as const) {
      const engine = new GameEngine(makePostImperialTurkiyeConfig({ mapType, seed: 4201 }));
      expect(engine.mapWidth).toBe(TOWN_BATTLE_MAP_SIZE);
      expect(engine.config.townOrigin).toBeDefined();
      const trSoldiers = [...engine.units.values()].filter((u) => u.ownerId === 0 && u.type !== 'villager');
      const rivalSoldiers = [...engine.units.values()].filter((u) => u.ownerId === 1 && u.type !== 'villager');
      expect(trSoldiers.length).toBe(0);
      expect(rivalSoldiers.length).toBe(0);
      expect([...engine.units.values()].filter((u) => u.npc?.factionId === 0).length).toBe(37);
      expect([...engine.units.values()].filter((u) => u.npc?.factionId === 1).length).toBe(28);
    }
  });

  it('handles rapid tower/wall queuing, troop training, and 50-soldier cross-map moves without freezing or index drift', () => {
    const engine = new GameEngine(makePostImperialTurkiyeConfig({ aiDifficulty: 'hard' }));
    const villagers = [...engine.units.values()].filter((u) => u.ownerId === 0 && u.type === 'villager');
    expect(villagers.length).toBeGreaterThan(0);

    // 1. Place 12 Nöbet Kulesi towers around the town perimeter (reproducing the exact user scenario)
    const origin = engine.config.townOrigin!;
    let placedTowers = 0;
    const t0 = performance.now();
    for (let ring = 4; ring <= 48 && placedTowers < 12; ring += 3) {
      for (let off = -ring; off <= ring && placedTowers < 12; off += 4) {
        const tx = Math.min(engine.mapWidth - 6, origin.x + TOWN_PLAN.size + ring);
        const ty = Math.max(4, Math.min(engine.mapHeight - 6, origin.y + Math.floor(TOWN_PLAN.size * 0.5) + off));
        if (!engine.canPlaceBuilding(0, 'nobet_kulesi', tx, ty)) continue;
        const ok = engine.issueCommand({
          type: 'build_place',
          playerId: 0,
          villagerIds: [villagers[placedTowers % villagers.length].id],
          buildingType: 'nobet_kulesi',
          tileX: tx,
          tileY: ty,
          queue: placedTowers > 0,
        });
        if (ok) placedTowers++;
      }
    }
    expect(placedTowers).toBe(12);

    // 2. Build a Karakol, queue 10 Piyade, place a wall line, and spawn a 50-soldier strike force
    let karakol = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'karakol');
    if (!karakol) {
      outer: for (let r = 4; r <= 36; r += 2) {
        for (let dy = -r; dy <= r; dy += 2) {
          const kx = Math.min(engine.mapWidth - 10, origin.x + TOWN_PLAN.size + r);
          const ky = Math.max(4, Math.min(engine.mapHeight - 10, origin.y + Math.floor(TOWN_PLAN.size * 0.5) + dy));
          if (engine.canPlaceBuilding(0, 'karakol', kx, ky)) {
            karakol = engine.createBuildingEntity(0, 'karakol', kx, ky, true);
            break outer;
          }
        }
      }
    }
    expect(karakol).toBeDefined();
    for (let i = 0; i < 10; i++) {
      expect(
        engine.issueCommand({ type: 'train', playerId: 0, buildingId: karakol!.id, unitType: 'piyade' })
      ).toBe(true);
    }

    // Place a 16-tile concrete wall line to exercise bulk wall placement and buildingGrid tracking
    const wallTiles: Array<{ tileX: number; tileY: number }> = [];
    const wallX = Math.min(engine.mapWidth - 8, origin.x + TOWN_PLAN.size + 14);
    for (let dy = 0; dy < 32 && wallTiles.length < 16; dy++) {
      const wy = Math.max(4, Math.min(engine.mapHeight - 6, origin.y + 20 + dy));
      if (engine.canPlaceBuilding(0, 'stone_wall', wallX, wy)) {
        wallTiles.push({ tileX: wallX, tileY: wy });
      }
    }
    if (wallTiles.length > 0) {
      expect(
        engine.issueCommand({
          type: 'build_wall_line',
          playerId: 0,
          villagerIds: [villagers[0].id],
          buildingType: 'stone_wall',
          tiles: wallTiles,
          queue: true,
        })
      ).toBe(true);
    }
    const armyIds: number[] = [];
    const rivalTc = [...engine.buildings.values()].find((b) => b.ownerId === 1 && b.type === 'town_center')!;
    const rallyX = origin.x + TOWN_PLAN.size + 6;
    const rallyY = origin.y + TOWN_PLAN.size + 6;
    for (let i = 0; i < 50; i++) {
      const spot = engine.findSafeSpawnNear(rallyX + (i % 10) * 0.9, rallyY + Math.floor(i / 10) * 0.9);
      const u = engine.spawnUnit(0, i % 4 === 0 ? 'makineli_tufekci' : 'piyade', spot.x, spot.y);
      if (u) armyIds.push(u.id);
    }
    expect(armyIds.length).toBe(50);

    // Issue a single 50-soldier cross-map attack-move (exercises shared group macro-pathing + O(L) smoothing)
    expect(
      engine.issueCommand({
        type: 'move',
        playerId: 0,
        unitIds: armyIds,
        x: rivalTc.tileX,
        y: rivalTc.tileY,
        formation: 'line',
        attackMove: true,
      })
    ).toBe(true);

    // Simulate 120 ticks (6 seconds of busy dual-city battle + AI + 65 NPCs + 12 queued towers)
    for (let i = 0; i < 120; i++) {
      engine.step();
    }
    const elapsedMs = performance.now() - t0;
    // Must run well under 4 seconds even on a loaded CI/desktop CPU
    expect(elapsedMs).toBeLessThan(4000);

    // Verify every tracked index matches brute force before and after save/load
    const verifyTrackedSets = (eng: GameEngine): void => {
      const expectedRelics = [...eng.resources.values()].filter((r) => !r.depleted && r.type === 'relic').length;
      const expectedSheep = [...eng.resources.values()].filter((r) => !r.depleted && r.type === 'sheep').length;
      const expectedBoars = [...eng.resources.values()].filter((r) => !r.depleted && r.type === 'boar').length;
      const expectedNpcs = [...eng.units.values()].filter((u) => Boolean(u.npc)).length;
      expect(eng.relicNodes.size).toBe(expectedRelics);
      expect(eng.sheepNodes.size).toBe(expectedSheep);
      expect(eng.boarNodes.size).toBe(expectedBoars);
      expect(eng.npcUnits.size).toBe(expectedNpcs);

      // Verify spatial resource buckets return the exact same wood nodes around map center as brute force
      const cx = eng.mapWidth * 0.5;
      const cy = eng.mapHeight * 0.5;
      const radius = 24;
      const viaBuckets = new Set<number>();
      eng.forEachResourceInRadius(cx, cy, radius, 'wood', (n) => {
        if ((n.x - cx) ** 2 + (n.y - cy) ** 2 <= radius * radius) viaBuckets.add(n.id);
      });
      const viaBrute = new Set<number>();
      for (const n of eng.resources.values()) {
        if (!n.depleted && n.amount > 0 && n.resourceType === 'wood' && (n.x - cx) ** 2 + (n.y - cy) ** 2 <= radius * radius) {
          viaBrute.add(n.id);
        }
      }
      expect(viaBuckets).toEqual(viaBrute);
    };

    verifyTrackedSets(engine);
    const restored = GameEngine.deserialize(engine.serialize());
    verifyTrackedSets(restored);
  });
});
