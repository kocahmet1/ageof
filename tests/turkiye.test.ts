import { describe, expect, it } from 'vitest';
import type { BuildingTypeId, MatchConfig } from '../src/core/types';
import { GameEngine } from '../src/sim/GameEngine';
import { BUILDINGS, CIVS, getBuildingDisplayName, isBuildingAvailableToCiv } from '../src/sim/GameData';
import { Model } from '../src/render/Model';
import { figure } from '../src/render/Figure';
import { scanUrbanAsphaltStreets } from '../src/render/VillageRoads';
import { SpriteRigLibrary } from '../src/render/SpriteRig';
import { TOWN_MAP_SIZE, TOWN_PLAN, TOWN_SKINS } from '../src/town/Town';

function makeTurkiyeConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    seed: 2026,
    mapType: 'arabia',
    mapSize: 'small',
    victoryMode: 'standard',
    startingResources: '10k',
    startingAge: 3,
    postImperial: true,
    preset: 'free_build',
    peaceful: true,
    maxPop: 200,
    playerCiv: 'turkiye',
    playerColor: 1,
    aiCiv: 'britons',
    aiColor: 0,
    aiDifficulty: 'standard',
    hero: false,
    tokatci: false,
    ...overrides,
  };
}

describe('Türkiye civilization', () => {
  it('starts with an established Anatolian town square, apartments, shops, park, and patrol', () => {
    const engine = new GameEngine(makeTurkiyeConfig());
    const playerBuildings = [...engine.buildings.values()].filter((b) => b.ownerId === 0);
    const types = new Set(playerBuildings.map((b) => b.type));

    expect(CIVS.turkiye.architecture).toBe('anatolia_modern');
    expect(getBuildingDisplayName('town_center', 'turkiye')).toBe('Belediye Meydanı');
    expect(types.has('town_center')).toBe(true);
    expect(types.has('apartman_eski')).toBe(true);
    expect(types.has('esnaf_dukkani')).toBe(true);
    expect(types.has('mustakil_ev')).toBe(true);
    expect(types.has('cay_bahcesi')).toBe(true);
    expect(playerBuildings.length).toBeGreaterThanOrEqual(6);
    expect(playerBuildings.every((b) => b.constructed)).toBe(true);

    const playerUnits = [...engine.units.values()].filter((u) => u.ownerId === 0);
    expect(playerUnits.filter((u) => u.type === 'villager').length).toBeGreaterThanOrEqual(4);
    expect(playerUnits.some((u) => u.type === 'piyade')).toBe(true);
    expect(playerUnits.some((u) => u.type === 'scout_cavalry')).toBe(false);
  });

  it('generates passive resources from shops, apartments, and Belediye over time', () => {
    const engine = new GameEngine(makeTurkiyeConfig({ startingResources: 'standard', postImperial: false, preset: 'classic' }));
    const p = engine.players[0];
    const startGold = p.resources.gold;
    const startFood = p.resources.food;
    const startWood = p.resources.wood;

    // Advance 10 simulated seconds (200 ticks) with idle workers
    for (let i = 0; i < 200; i++) engine.step();

    expect(p.resources.gold).toBeGreaterThan(startGold + 25);
    expect(p.resources.food).toBeGreaterThan(startFood + 20);
    expect(p.resources.wood).toBeGreaterThan(startWood + 5);
  });

  it('isolates Türkiye buildings from medieval civs and allows AVM market trading', () => {
    expect(isBuildingAvailableToCiv('turkiye', 'apartman_modern')).toBe(true);
    expect(isBuildingAvailableToCiv('turkiye', 'avm')).toBe(true);
    expect(isBuildingAvailableToCiv('turkiye', 'nobet_kulesi')).toBe(true);
    expect(isBuildingAvailableToCiv('turkiye', 'castle')).toBe(false);
    expect(isBuildingAvailableToCiv('britons', 'apartman_modern')).toBe(false);
    expect(isBuildingAvailableToCiv('saracens', 'avm')).toBe(false);

    const engine = new GameEngine(makeTurkiyeConfig());
    // Place an AVM directly and verify market_trade succeeds
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    let placedAvm = false;
    for (let dy = -60; dy <= 60 && !placedAvm; dy += 3) {
      for (let dx = -60; dx <= 60 && !placedAvm; dx += 3) {
        const tx = tc.tileX + dx;
        const ty = tc.tileY + dy;
        if (engine.canPlaceBuilding(0, 'avm', tx, ty)) {
          engine.createBuildingEntity(0, 'avm', tx, ty, true);
          placedAvm = true;
        }
      }
    }
    expect(placedAvm).toBe(true);
    const goldBefore = engine.players[0].resources.gold;
    const ok = engine.issueCommand({ type: 'market_trade', playerId: 0, action: 'sell', resource: 'wood' });
    expect(ok).toBe(true);
    expect(engine.players[0].resources.gold).toBeGreaterThan(goldBefore);
  });

  it('trains Piyade and Makineli Tüfekçi at Karakol and fires bullets from Nöbet Kulesi', () => {
    const engine = new GameEngine(makeTurkiyeConfig({ peaceful: false }));
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;

    // Place a Karakol and enqueue both modern units
    let karakolId = -1;
    for (let dy = -10; dy <= 10 && karakolId === -1; dy++) {
      for (let dx = -10; dx <= 10 && karakolId === -1; dx++) {
        if (engine.canPlaceBuilding(0, 'karakol', tc.tileX + dx, tc.tileY + dy)) {
          karakolId = engine.createBuildingEntity(0, 'karakol', tc.tileX + dx, tc.tileY + dy, true).id;
        }
      }
    }
    expect(karakolId).toBeGreaterThan(0);
    expect(engine.issueCommand({ type: 'train', playerId: 0, buildingId: karakolId, unitType: 'piyade' })).toBe(true);
    expect(engine.issueCommand({ type: 'train', playerId: 0, buildingId: karakolId, unitType: 'makineli_tufekci' })).toBe(true);

    // Place a Nöbet Kulesi and spawn an enemy nearby to verify rapid bullet defense
    let tower = null;
    for (let dy = -10; dy <= 10 && !tower; dy++) {
      for (let dx = -10; dx <= 10 && !tower; dx++) {
        if (engine.canPlaceBuilding(0, 'nobet_kulesi', tc.tileX + dx, tc.tileY + dy)) {
          tower = engine.createBuildingEntity(0, 'nobet_kulesi', tc.tileX + dx, tc.tileY + dy, true);
        }
      }
    }
    expect(tower).not.toBeNull();
    const enemySpot = engine.findSafeSpawnNear(tower!.tileX + 4, tower!.tileY + 1);
    const enemy = engine.spawnUnit(1, 'militia', enemySpot.x, enemySpot.y)!;
    const enemyStartHp = enemy.hp;

    let sawBullet = false;
    for (let i = 0; i < 40; i++) {
      engine.step();
      for (const p of engine.projectiles.values()) {
        if (p.type === 'bullet') sawBullet = true;
      }
    }
    expect(sawBullet).toBe(true);
    expect(enemy.hp).toBeLessThan(enemyStartHp);
  });

  it('keeps AI peaceful in Free-Build mode and round-trips serialization cleanly', () => {
    const engine = new GameEngine(makeTurkiyeConfig());
    const player0StartIds = new Set(
      [...engine.buildings.values()].filter((b) => b.ownerId === 0).map((b) => b.id)
    );

    for (let i = 0; i < 300; i++) engine.step();

    // No human buildings damaged by AI in peaceful Free-Build mode
    for (const id of player0StartIds) {
      const b = engine.buildings.get(id);
      expect(b).toBeDefined();
      expect(b!.hp).toBe(b!.maxHp);
    }

    const roundTripped = GameEngine.deserialize(engine.serialize());
    expect(roundTripped.players[0].civ).toBe('turkiye');
    expect(roundTripped.config.peaceful).toBe(true);
    expect(roundTripped.buildings.size).toBe(engine.buildings.size);
  });

  it('renders articulated 3D models cleanly for Vatandaş, Piyade, and Makineli Tüfekçi', () => {
    const types = ['villager', 'piyade', 'makineli_tufekci'] as const;
    for (const type of types) {
      const img = Model.renderSSAA(108, 128, 96, 2, 0.4, (m) => {
        figure(m, {
          type,
          civ: 'turkiye',
          state: type === 'villager' ? 'build' : 'attack',
          facing: 0.4,
          phase: 0.35,
          team: 0xc53030,
          job: type === 'villager' ? 'build' : null,
          cargo: null,
          variant: 0,
        });
      });
      let opaque = 0;
      for (let i = 3; i < img.length; i += 4) if (img[i] > 100) opaque++;
      expect(opaque).toBeGreaterThan(400);
    }

    // Verify all 23 dedicated Türkiye buildings exist in BUILDINGS
    const expected: BuildingTypeId[] = [
      'mustakil_ev',
      'konak_ev',
      'apartman_eski',
      'apartman_carsi',
      'apartman_orta',
      'apartman_modern',
      'esnaf_dukkani',
      'pazar_yeri',
      'is_merkezi',
      'avm',
      'mahalle_camii',
      'cay_bahcesi',
      'sanayi_atolyesi',
      'karakol',
      'nobet_kulesi',
      'hukumet_konagi',
      'ilkokul',
      'tmo_silo',
      'tren_istasyonu',
      'su_deposu',
      'saat_kulesi',
      'meydan_havuzu',
      'insaat_binasi',
    ];
    for (const id of expected) {
      expect(BUILDINGS[id].exclusiveTo).toBe('turkiye');
    }
  });

  it('builds the full Anadolu İlçesi town with Cumhuriyet Meydanı, railway, Halı Saha, Pazar Yeri, and wheat/sunflower valley', () => {
    const engine = new GameEngine(makeTurkiyeConfig({ mapType: 'anadolu', mapSize: 'large' }));
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    const playerTypes = new Set(
      [...engine.buildings.values()].filter((b) => b.ownerId === 0).map((b) => b.type)
    );

    // Every signature Anatolian ilçe landmark spawns cleanly at tick 0
    expect(playerTypes.has('hukumet_konagi')).toBe(true);
    expect(playerTypes.has('ilkokul')).toBe(true);
    expect(playerTypes.has('pazar_yeri')).toBe(true);
    expect(playerTypes.has('tmo_silo')).toBe(true);
    expect(playerTypes.has('tren_istasyonu')).toBe(true);
    expect(playerTypes.has('su_deposu')).toBe(true);
    expect(playerTypes.has('saat_kulesi')).toBe(true);
    expect(playerTypes.has('meydan_havuzu')).toBe(true);
    expect(playerTypes.has('mahalle_camii')).toBe(true);
    expect(playerTypes.has('konak_ev')).toBe(true);
    expect(playerTypes.has('apartman_carsi')).toBe(true);
    expect(playerTypes.has('insaat_binasi')).toBe(true);

    // Checkered Cumhuriyet Meydanı, Halı Saha turf, schoolyard concrete, railway ballast, asphalt & golden fields
    const counts: Record<string, number> = {};
    for (const tile of engine.tiles) {
      counts[tile.terrain] = (counts[tile.terrain] ?? 0) + 1;
    }
    expect(counts.meydan_tasi ?? 0).toBeGreaterThan(80);
    expect(counts.asphalt ?? 0).toBeGreaterThan(80);
    expect(counts.parke_tasi ?? 0).toBeGreaterThan(200);
    expect(counts.turf_pitch ?? 0).toBeGreaterThanOrEqual(16);
    expect(counts.concrete_yard ?? 0).toBeGreaterThanOrEqual(20);
    expect(counts.rail_bed ?? 0).toBeGreaterThan(50);
    expect(counts.wheat_field ?? 0).toBeGreaterThan(500);
    expect(counts.sunflower_field ?? 0).toBeGreaterThan(200);

    // Zero grass tiles inside the core Cumhuriyet Meydanı & adjacent boulevards
    let grassInCore = 0;
    for (let y = tc.tileY; y <= tc.tileY + 12; y++) {
      for (let x = tc.tileX - 4; x <= tc.tileX + 12; x++) {
        const tile = engine.getTile(x, y);
        if (tile && (tile.terrain === 'grass' || tile.terrain === 'grass_dark')) grassInCore++;
      }
    }
    expect(grassInCore).toBe(0);

    // No Gaia sheep left wandering inside the paved town square
    for (const r of engine.resources.values()) {
      if (r.type !== 'sheep' || r.depleted) continue;
      const inSquare =
        r.tileX >= tc.tileX - 5 &&
        r.tileX <= tc.tileX + 11 &&
        r.tileY >= tc.tileY - 3 &&
        r.tileY <= tc.tileY + 12;
      expect(inSquare).toBe(false);
    }

    // Asphalt scanner detects both the horizontal and vertical 2-tile boulevards, never overlapping buildings
    const streets = scanUrbanAsphaltStreets(engine);
    expect(streets.some((s) => s.axis === 'x' && s.x1 - s.x0 >= 20)).toBe(true);
    expect(streets.some((s) => s.axis === 'y' && s.y1 - s.y0 >= 14)).toBe(true);
    const buildings = [...engine.buildings.values()];
    for (const seg of streets) {
      const steps = 20;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const px = seg.x0 + (seg.x1 - seg.x0) * t;
        const py = seg.y0 + (seg.y1 - seg.y0) * t;
        for (const b of buildings) {
          const inside =
            px > b.tileX + 0.05 &&
            px < b.tileX + b.size - 0.05 &&
            py > b.tileY + 0.05 &&
            py < b.tileY + b.size - 0.05;
          expect(inside).toBe(false);
        }
      }
    }

    // SpriteRigLibrary preloads all anatolia_modern archVariants and new Anatolian landmark sprites
    const rig = new SpriteRigLibrary();
    const urls: string[] = (rig as unknown as { collectAllManifestUrls(): string[] }).collectAllManifestUrls();
    expect(urls).toContain('assets/architecture/turkiye_belediye.webp');
    expect(urls).toContain('assets/architecture/turkiye_hukumet_konagi.webp');
    expect(urls).toContain('assets/architecture/turkiye_ilkokul.webp');
    expect(urls).toContain('assets/architecture/turkiye_pazar_yeri.webp');
    expect(urls).toContain('assets/architecture/turkiye_tmo_silo.webp');
    expect(urls).toContain('assets/architecture/turkiye_tren_istasyonu.webp');
    expect(urls).toContain('assets/architecture/turkiye_su_deposu.webp');
    expect(urls).toContain('assets/architecture/turkiye_saat_kulesi.webp');
    expect(urls).toContain('assets/architecture/turkiye_meydan_havuzu.webp');
    expect(urls).toContain('assets/architecture/turkiye_konak_ev.webp');
    expect(urls).toContain('assets/architecture/turkiye_apartman_carsi.webp');
    expect(urls).toContain('assets/architecture/turkiye_insaat_binasi.webp');
    expect(urls).toContain('assets/sprites/units/vatandas.png');
  });

  it('lays the town out at the scale of its people, one tile to 2.2 metres', () => {
    const engine = new GameEngine(makeTurkiyeConfig({ mapType: 'anadolu', mapSize: 'large' }));
    const at = engine.config.townOrigin!;
    expect(engine.mapWidth).toBe(TOWN_MAP_SIZE);
    const mine = [...engine.buildings.values()].filter((b) => b.ownerId === 0);
    expect(mine.length).toBe(TOWN_PLAN.buildings.length);
    // The town hall is a long building, and nobody can walk through any part of it.
    const hall = mine.find((b) => b.type === 'town_center')!;
    expect(hall.sizeY).toBeGreaterThan(hall.size);
    for (let y = 0; y < hall.sizeY; y++) for (let x = 0; x < hall.size; x++) expect(engine.isTilePassable(hall.tileX + x, hall.tileY + y)).toBe(false);
    // Plots never overlap.
    const used = new Map<string, string>();
    for (const b of mine) {
      if (TOWN_SKINS[b.skin!]?.open) continue;
      for (let y = 0; y < b.sizeY; y++) for (let x = 0; x < b.size; x++) {
        const key = `${b.tileX + x},${b.tileY + y}`;
        expect(used.get(key)).toBe(undefined);
        used.set(key, b.skin!);
      }
    }
    // The stream runs through from one edge of the map to the other.
    const water = (x: number, y: number) => engine.getTile(x, y)?.terrain === 'shallow_water';
    let east = false, south = false;
    for (let i = 0; i < engine.mapWidth; i++) {
      east ||= water(engine.mapWidth - 1, i);
      south ||= water(i, engine.mapHeight - 1);
    }
    expect(east && south).toBe(true);
    expect(at.x).toBeGreaterThan(0);
  });

  it('gives the player only the workers and soldiers, and lets them cross the town and build on long plots', () => {
    const engine = new GameEngine(makeTurkiyeConfig({ mapType: 'anadolu', mapSize: 'large' }));
    const at = engine.config.townOrigin!;
    const mine = [...engine.units.values()].filter((u) => u.ownerId === 0);
    expect(mine.length).toBe(7);
    const workers = mine.filter((u) => u.type === 'villager');
    const goal = { x: at.x + 94, y: at.y + 33 };
    engine.issueCommand({ type: 'move', playerId: 0, unitIds: workers.map((u) => u.id), x: goal.x, y: goal.y });
    for (let i = 0; i < 2400 && workers.some((u) => Math.hypot(u.x - goal.x, u.y - goal.y) > 4); i++) engine.step();
    for (const u of workers) expect(Math.hypot(u.x - goal.x, u.y - goal.y)).toBeLessThan(4.01);

    let spot: [number, number] | null = null;
    for (let y = 22; y < 30 && !spot; y++) for (let x = 84; x < 100 && !spot; x++) {
      if (engine.canPlaceBuilding(0, 'karakol', at.x + x, at.y + y)) spot = [at.x + x, at.y + y];
    }
    expect(spot).not.toBeNull();
    // Streets stay free for traffic, but a wall may close one.
    expect(engine.canPlaceBuilding(0, 'karakol', at.x + 100, at.y + 25)).toBe(false);
    expect(engine.canPlaceBuilding(0, 'stone_wall', at.x + 106, at.y + 30)).toBe(true);
    expect(engine.issueCommand({ type: 'build_place', playerId: 0, villagerIds: workers.map((u) => u.id), buildingType: 'karakol', tileX: spot![0], tileY: spot![1] })).toBe(true);
    const site = [...engine.buildings.values()].find((b) => b.type === 'karakol')!;
    expect([site.size, site.sizeY]).toEqual([9, 6]);
    for (let i = 0; i < 6000 && !site.constructed; i++) engine.step();
    expect(site.constructed).toBe(true);

    const copy = GameEngine.deserialize(engine.serialize());
    expect(copy.config.townOrigin).toEqual(at);
    expect(copy.buildings.get(site.id)!.sizeY).toBe(6);
    expect(copy.buildings.get(site.id)!.skin).toBe(site.skin);
  });
});
