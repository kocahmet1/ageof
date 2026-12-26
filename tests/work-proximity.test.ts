import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/sim/GameEngine';
import { footprint } from '../src/render/WorksitePlan';
import { BUILDING_SPRITE_MANIFEST } from '../src/assets/SpriteManifest';
import type { MatchConfig } from '../src/core/types';

function makeConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    seed: 1337,
    mapType: 'arabia',
    mapSize: 'tiny',
    victoryMode: 'standard',
    startingResources: '10k',
    maxPop: 200,
    playerCiv: 'britons',
    playerColor: 0,
    aiCiv: 'saracens',
    aiColor: 1,
    aiDifficulty: 'moderate',
    ...overrides,
  };
}

describe('villager work proximity and perimeter spreading', () => {
  it('routes multiple builders right up to the foundation edge and spreads them along the perimeter', () => {
    const engine = new GameEngine(makeConfig());
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    const vils = [...engine.units.values()].filter((u) => u.ownerId === 0 && u.type === 'villager');
    expect(vils.length).toBe(3);

    // Find a clear 3x3 Barracks site near the Town Center
    let spot: { x: number; y: number } | null = null;
    for (let r = 3; r <= 12 && !spot; r++) {
      for (let dy = -r; dy <= r && !spot; dy++) {
        for (let dx = -r; dx <= r && !spot; dx++) {
          const tx = tc.tileX + dx;
          const ty = tc.tileY + dy;
          if (engine.canPlaceBuilding(0, 'barracks', tx, ty)) {
            spot = { x: tx, y: ty };
          }
        }
      }
    }
    expect(spot).not.toBeNull();

    // Cluster all 3 villagers on the same side (east) before commanding them to build
    for (let i = 0; i < vils.length; i++) {
      vils[i].x = spot!.x + 5.2 + i * 0.45;
      vils[i].y = spot!.y + 1.5;
      vils[i].prevX = vils[i].x;
      vils[i].prevY = vils[i].y;
    }

    expect(
      engine.issueCommand({
        type: 'build_place',
        playerId: 0,
        villagerIds: vils.map((v) => v.id),
        buildingType: 'barracks',
        tileX: spot!.x,
        tileY: spot!.y,
      })
    ).toBe(true);

    const barracks = engine.buildings.get(vils[0].order.targetEntityId!)!;
    let allWorkingTogether = false;
    let maxEdgeDistWhileBuilding = 0;

    for (let i = 0; i < 600 && !barracks.constructed; i++) {
      engine.step();
      const hammering = vils.filter((v) => v.animState === 'build' && v.order.targetEntityId === barracks.id);
      for (const v of hammering) {
        const d = engine.distToBuildingEdge(v.x, v.y, barracks);
        if (d > maxEdgeDistWhileBuilding) maxEdgeDistWhileBuilding = d;
      }
      if (hammering.length === 3) {
        allWorkingTogether = true;
        // All 3 villagers should stand tightly against the perimeter (well under 0.6 tiles, never 1.65!)
        for (const v of hammering) {
          expect(engine.distToBuildingEdge(v.x, v.y, barracks)).toBeLessThanOrEqual(0.58);
        }
        // And they should stay separated rather than stacking onto one point
        for (let a = 0; a < hammering.length; a++) {
          for (let b = a + 1; b < hammering.length; b++) {
            expect(Math.hypot(hammering[a].x - hammering[b].x, hammering[a].y - hammering[b].y)).toBeGreaterThan(0.45);
          }
        }
        break;
      }
    }

    expect(allWorkingTogether).toBe(true);
    expect(maxEdgeDistWhileBuilding).toBeLessThanOrEqual(0.58);
  });

  it('walks villagers right up to trees and gold mines and spreads multiple gatherers cleanly', () => {
    const engine = new GameEngine(makeConfig());
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    const vils = [...engine.units.values()].filter((u) => u.ownerId === 0 && u.type === 'villager');

    // Nearest accessible gold mine
    const goldNodes = [...engine.resources.values()]
      .filter((r) => r.resourceType === 'gold' && engine.isResourceNodeAccessible(r, 0.24, 0))
      .sort((a, b) => Math.hypot(a.x - tc.tileX, a.y - tc.tileY) - Math.hypot(b.x - tc.tileX, b.y - tc.tileY));
    expect(goldNodes.length).toBeGreaterThan(0);
    const targetGold = goldNodes[0];

    expect(
      engine.issueCommand({
        type: 'gather',
        playerId: 0,
        unitIds: vils.map((v) => v.id),
        resourceId: targetGold.id,
      })
    ).toBe(true);

    let gatheredCount = 0;
    let maxGatherEdgeDist = 0;
    for (let i = 0; i < 600; i++) {
      engine.step();
      const miners = vils.filter((v) => v.animState === 'gather');
      for (const v of miners) {
        const node = engine.resources.get(v.order.targetEntityId!);
        if (!node) continue;
        const edgeDist = engine.distToRectEdge(v.x, v.y, node.tileX, node.tileY, 1);
        if (edgeDist > maxGatherEdgeDist) maxGatherEdgeDist = edgeDist;
      }
      if (miners.length === 3) {
        gatheredCount = miners.length;
        break;
      }
    }

    expect(gatheredCount).toBe(3);
    expect(maxGatherEdgeDist).toBeLessThanOrEqual(0.56);

    // Also test woodcutting on nearest accessible tree with a single villager
    const tree = [...engine.resources.values()]
      .filter((r) => r.resourceType === 'wood' && engine.isResourceNodeAccessible(r, 0.24, 0))
      .sort((a, b) => Math.hypot(a.x - tc.tileX, a.y - tc.tileY) - Math.hypot(b.x - tc.tileX, b.y - tc.tileY))[0];
    expect(tree).toBeDefined();

    const lumberjack = vils[0];
    expect(
      engine.issueCommand({
        type: 'gather',
        playerId: 0,
        unitIds: [lumberjack.id],
        resourceId: tree.id,
      })
    ).toBe(true);

    let sawChop = false;
    let maxChopEdgeDist = 0;
    for (let i = 0; i < 500; i++) {
      engine.step();
      if (lumberjack.animState === 'gather') {
        const node = engine.resources.get(lumberjack.order.targetEntityId!);
        if (node) {
          sawChop = true;
          const edgeDist = engine.distToRectEdge(lumberjack.x, lumberjack.y, node.tileX, node.tileY, 1);
          if (edgeDist > maxChopEdgeDist) maxChopEdgeDist = edgeDist;
        }
        break;
      }
    }
    expect(sawChop).toBe(true);
    expect(maxChopEdgeDist).toBeLessThanOrEqual(0.54);
  });

  it('walks farmers inside the 3x3 farm plot when building and harvesting', () => {
    const engine = new GameEngine(makeConfig({ preset: 'post_imperial', postImperial: true }));
    const tc = [...engine.buildings.values()].find((b) => b.ownerId === 0 && b.type === 'town_center')!;
    const vil = [...engine.units.values()].find((u) => u.ownerId === 0 && u.type === 'villager')!;

    let spot: { x: number; y: number } | null = null;
    for (let r = 3; r <= 10 && !spot; r++) {
      for (let dy = -r; dy <= r && !spot; dy++) {
        for (let dx = -r; dx <= r && !spot; dx++) {
          const tx = tc.tileX + dx;
          const ty = tc.tileY + dy;
          if (engine.canPlaceBuilding(0, 'farm', tx, ty)) {
            spot = { x: tx, y: ty };
          }
        }
      }
    }
    expect(spot).not.toBeNull();

    expect(
      engine.issueCommand({
        type: 'build_place',
        playerId: 0,
        villagerIds: [vil.id],
        buildingType: 'farm',
        tileX: spot!.x,
        tileY: spot!.y,
      })
    ).toBe(true);

    const farm = engine.buildings.get(vil.order.targetEntityId!)!;
    let builtInside = false;
    const gatherPositions: Array<{ x: number; y: number }> = [];

    for (let i = 0; i < 900; i++) {
      engine.step();
      const insidePlot =
        vil.x >= farm.tileX + 0.3 &&
        vil.x <= farm.tileX + farm.size - 0.3 &&
        vil.y >= farm.tileY + 0.3 &&
        vil.y <= farm.tileY + farm.size - 0.3;

      if (vil.animState === 'build' && vil.order.targetEntityId === farm.id) {
        expect(insidePlot).toBe(true);
        builtInside = true;
      }
      if (vil.animState === 'gather' && vil.order.targetEntityId === farm.id) {
        expect(insidePlot).toBe(true);
        gatherPositions.push({ x: vil.x, y: vil.y });
      }
    }

    expect(builtInside).toBe(true);
    expect(farm.constructed).toBe(true);
    expect(gatherPositions.length).toBeGreaterThan(20);
    // Farmer should move between furrows inside the plot mid-trip
    const first = gatherPositions[0];
    const movedFurrow = gatherPositions.some((p) => Math.hypot(p.x - first.x, p.y - first.y) > 0.75);
    expect(movedFurrow).toBe(true);
  });

  it('sizes construction worksites to fill their tile footprints cleanly', () => {
    for (const [type, size] of [
      ['house', 2],
      ['barracks', 3],
      ['town_center', 4],
      ['castle', 4],
    ] as const) {
      const h = BUILDING_SPRITE_MANIFEST[type].displayHeight;
      const fp = footprint({ type, seed: 1, size, width: h * 1.1, height: h, bottom: size * 24 });
      // Worksite diamond should cover >= 80% of the tile half-width (48 * size)
      expect(fp.radius).toBeGreaterThanOrEqual(size * 39);
      expect(fp.radius).toBeLessThanOrEqual(size * 46);
    }
  });
});
