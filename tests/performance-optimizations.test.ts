import { describe, it, expect } from 'vitest';
import { Model } from '../src/render/Model';
import { figure } from '../src/render/Figure';
import { DIRECTION_COUNT, poseAt, quantizeFacing, type Motion } from '../src/render/ActorPose';
import { FogOfWar } from '../src/sim/FogOfWar';
import { GameEngine } from '../src/sim/GameEngine';
import { hasTech, resolveBuildingStats, resolveUnitStats } from '../src/sim/ProductionSystem';
import type { MatchConfig, UnitTypeId } from '../src/core/types';

const TEST_CFG: MatchConfig = {
  seed: 101,
  mapType: 'arabia',
  mapSize: 'small',
  victoryMode: 'standard',
  startingResources: 'deathmatch',
  maxPop: 200,
  playerCiv: 'britons',
  playerColor: 0,
  aiCiv: 'saracens',
  aiColor: 1,
  aiDifficulty: 'standard',
  preset: 'imperial_siege',
};

describe('large-army performance optimizations', () => {
  it('Model.renderDirect produces exact tight bounds and clears cleanly across reused scratch poses', () => {
    const w = 272;
    const h = 240;
    const top = 168;

    const first = Model.renderDirect(w, h, top, 2, 0.5, (m) => {
      figure(m, {
        type: 'champion',
        state: 'attack',
        facing: 0.5,
        phase: 0.4,
        team: 0x2b6cb0,
        job: null,
        cargo: null,
        variant: 0,
        civ: 'britons',
        armorTier: 2,
        weaponTier: 2,
      });
    }, 0.66);

    expect(first.bounds.empty).toBe(false);
    const { minX, maxX, minY, maxY } = first.bounds;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    // Tight crop should discard most of the transparent padding around the sprite
    expect(bw * bh).toBeLessThan(w * h * 0.45);

    // Every single non-transparent pixel must lie inside [minX..maxX, minY..maxY]
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const alpha = first.pixels[(y * w + x) * 4 + 3];
        if (alpha > 0) {
          expect(x).toBeGreaterThanOrEqual(minX);
          expect(x).toBeLessThanOrEqual(maxX);
          expect(y).toBeGreaterThanOrEqual(minY);
          expect(y).toBeLessThanOrEqual(maxY);
        }
      }
    }

    // Reusing directScratch for a smaller/different pose must not leave any ghost pixels
    const second = Model.renderDirect(w, h, top, 2, -1.8, (m) => {
      figure(m, {
        type: 'villager',
        state: 'idle',
        facing: -1.8,
        phase: 0,
        team: 0xc53030,
        job: null,
        cargo: null,
        variant: 0,
      });
    }, 0.66);

    expect(second.bounds.empty).toBe(false);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const alpha = second.pixels[(y * w + x) * 4 + 3];
        if (alpha > 0) {
          expect(x).toBeGreaterThanOrEqual(second.bounds.minX);
          expect(x).toBeLessThanOrEqual(second.bounds.maxX);
          expect(y).toBeGreaterThanOrEqual(second.bounds.minY);
          expect(y).toBeLessThanOrEqual(second.bounds.maxY);
        }
      }
    }
  });

  it('quantizeFacing maps arbitrary angles onto the bounded lattice and battlefield detail collapses cache multipliers', () => {
    const distinct = new Set<string>();
    for (let i = -360; i <= 360; i++) {
      const q = quantizeFacing((i * Math.PI) / 180);
      distinct.add(q.toFixed(6));
    }
    expect(distinct.size).toBe(DIRECTION_COUNT);

    const eng = new GameEngine(TEST_CFG);
    const u = [...eng.units.values()].find((unit) => unit.ownerId === 0)!;
    u.animState = 'attack';
    u.attackCount = 2;
    u.hitRecoil = 0.25;
    u.kills = 2; // rank 1 veterancy

    const mBattle: Motion = { x: u.x, y: u.y, time: 0, facing: 0, stride: 0, state: 'attack', start: 0 };
    const mPort: Motion = { x: u.x, y: u.y, time: 0, facing: 0, stride: 0, state: 'attack', start: 0 };
    const battlePose = poseAt(u, eng, mBattle, u.x, u.y, 0, false, 0x2b6cb0, 1, 'battlefield');
    const portraitPose = poseAt(u, eng, mPort, u.x, u.y, 0, false, 0x2b6cb0, 1, 'portrait');

    expect(battlePose.combo).toBe(0);
    expect(battlePose.recoil).toBeUndefined();
    expect(battlePose.veterancy).toBe(0);
    expect(portraitPose.combo).toBe(2);
    expect(portraitPose.recoil).toBe(1);
    expect(portraitPose.veterancy).toBe(1);
  });

  it('FogOfWar scanline spans and tile deduplication match exact rounded LOS circles', () => {
    const fog = new FogOfWar(32, 32, [0, 1]);
    // Two overlapping sources on the same tile with different LOS radii (3 and 6) + edge source
    fog.updateVisibility(0, [
      { x: 10.2, y: 10.8, los: 3 },
      { x: 10.7, y: 10.1, los: 6 },
      { x: 1.0, y: 1.0, los: 4 },
    ]);

    const r1Sq = 6.35 * 6.35;
    const r2Sq = 4.35 * 4.35;
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const d1Sq = (x - 10) * (x - 10) + (y - 10) * (y - 10);
        const d2Sq = (x - 1) * (x - 1) + (y - 1) * (y - 1);
        const expected =
          (Math.abs(y - 10) <= 6 && d1Sq <= r1Sq) ||
          (Math.abs(y - 1) <= 4 && d2Sq <= r2Sq);
        expect(fog.getVisibility(0, x, y) === 2).toBe(expected);
      }
    }
  });

  it('ProductionSystem stat cache invalidates immediately when techs or age change', () => {
    const eng = new GameEngine(TEST_CFG);
    const player = eng.players[0];
    // Strip forging if present in preset so we can verify transition cleanly
    player.researchedTechs = player.researchedTechs.filter(
      (t) => t !== 'forging' && t !== 'iron_casting' && t !== 'blast_furnace' && t !== 'masonry'
    );

    const beforeUnit = resolveUnitStats(player, 'champion');
    const beforeBldg = resolveBuildingStats(player, 'barracks');
    expect(hasTech(player, 'forging')).toBe(false);

    player.researchedTechs.push('forging', 'masonry');
    expect(hasTech(player, 'forging')).toBe(true);
    const afterUnit = resolveUnitStats(player, 'champion');
    const afterBldg = resolveBuildingStats(player, 'barracks');

    expect(afterUnit.attack).toBe(beforeUnit.attack + 1);
    expect(afterBldg.hp).toBeGreaterThan(beforeBldg.hp);
  });

  it('spatial grid queries match brute force and 100-soldier attack runs cleanly', () => {
    const eng = new GameEngine(TEST_CFG);
    const types: UnitTypeId[] = ['champion', 'halberdier', 'elite_longbowman', 'cavalier', 'arbalester'];
    const armyIds: number[] = [];

    let enemyX = eng.mapWidth * 0.7;
    let enemyY = eng.mapHeight * 0.7;
    for (const b of eng.buildings.values()) {
      if (b.type === 'town_center' && b.ownerId === 1) {
        enemyX = b.tileX + 2;
        enemyY = b.tileY + 2;
      }
    }

    const cx = eng.mapWidth * 0.45;
    const cy = eng.mapHeight * 0.45;
    for (let i = 0; i < 100; i++) {
      const tx = cx + ((i % 10) - 5) * 0.75;
      const ty = cy + (Math.floor(i / 10) - 5) * 0.75;
      const tile = eng.pathfinder.findNearestPassableTile(tx, ty) ?? { x: Math.floor(tx), y: Math.floor(ty) };
      const u = eng.spawnUnit(0, types[i % types.length], tile.x + 0.5, tile.y + 0.5);
      if (u) armyIds.push(u.id);
    }
    for (let i = 0; i < 40; i++) {
      const tx = cx + 8 + ((i % 8) - 4) * 0.75;
      const ty = cy + 8 + (Math.floor(i / 8) - 2) * 0.75;
      const tile = eng.pathfinder.findNearestPassableTile(tx, ty) ?? { x: Math.floor(tx), y: Math.floor(ty) };
      eng.spawnUnit(1, types[i % types.length], tile.x + 0.5, tile.y + 0.5);
    }

    expect(armyIds.length).toBe(100);
    eng.issueCommand({
      type: 'move',
      playerId: 0,
      unitIds: armyIds,
      x: enemyX,
      y: enemyY,
      formation: 'line',
      attackMove: true,
    });

    for (let t = 0; t < 40; t++) {
      eng.step();
    }

    // Verify spatial grid contains every living non-garrisoned unit within radius 10 of battle center
    const foundByGrid = new Set<number>();
    eng.forEachUnitInRadius(cx + 4, cy + 4, 10, (u) => {
      if (Math.hypot(u.x - (cx + 4), u.y - (cy + 4)) <= 10) {
        foundByGrid.add(u.id);
      }
    });
    const foundByBrute = new Set<number>();
    for (const u of eng.units.values()) {
      if (u.garrisonedInId !== null || u.hp <= 0) continue;
      if (Math.hypot(u.x - (cx + 4), u.y - (cy + 4)) <= 10) {
        foundByBrute.add(u.id);
      }
    }
    expect(foundByGrid).toEqual(foundByBrute);
    expect(foundByBrute.size).toBeGreaterThan(20);
  });
});
