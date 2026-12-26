// Authentic Age of Empires II Multi-Difficulty AI Opponent (Standard / Moderate / Hard).
// Obeys all standard game commands, economy rules, tech trees, and civ bonuses cleanly.
// Pure TypeScript with zero DOM or rendering imports.

import type {
  BuildingEntity,
  BuildingTypeId,
  PlayerState,
  ResourceNodeEntity,
  ResourceType,
  TechId,
  UnitAbilityKind,
  UnitEntity,
  UnitTypeId,
} from '../core/types';
import { BUILDINGS, TECHS, UNITS, isPeacefulConfig, isPostImperialConfig, isTechAvailableToCiv, isUnitAvailableToCiv } from './GameData';
import type { GameEngine } from './GameEngine';
import { charging } from './Momentum';
import { getEffectiveBuildingCost, getEffectiveBuildingType, hasTech } from './ProductionSystem';
import { getUnitAbilityDef } from './Tactics';

interface DifficultyProfile {
  decisionIntervalTicks: number;
  targetVillagers: number;
  maxMilitary: number;
  attackWaveSize: number;
  waveCooldownTicks: number;
  maxFarms: number;
  buildSecondTC: boolean;
  maxProductionPerType: number;
  /** Villagers at which to stop and save for the Feudal, Castle and Imperial Age. */
  advanceAt: [number, number, number];
}

/** Upgrades that pay for themselves and are bought before any others. */
const ECONOMY_FIRST: Partial<Record<TechId, true>> = {
  loom: true, double_bit_axe: true, horse_collar: true, gold_mining: true, wheelbarrow: true, bow_saw: true, heavy_plow: true,
};

const PROFILES: Record<'standard' | 'moderate' | 'hard', DifficultyProfile> = {
  standard: {
    decisionIntervalTicks: 35,
    targetVillagers: 24,
    maxMilitary: 24,
    attackWaveSize: 7,
    waveCooldownTicks: 1800, // 90s between waves
    maxFarms: 8,
    buildSecondTC: false,
    maxProductionPerType: 1,
    advanceAt: [14, 19, 23],
  },
  moderate: {
    decisionIntervalTicks: 20,
    targetVillagers: 36,
    maxMilitary: 45,
    attackWaveSize: 12,
    waveCooldownTicks: 1300, // 65s between waves
    maxFarms: 14,
    buildSecondTC: true,
    maxProductionPerType: 2,
    advanceAt: [16, 23, 30],
  },
  hard: {
    decisionIntervalTicks: 10,
    targetVillagers: 50,
    maxMilitary: 75,
    attackWaveSize: 18,
    waveCooldownTicks: 950, // 47.5s between waves
    maxFarms: 20,
    buildSecondTC: true,
    maxProductionPerType: 3,
    advanceAt: [18, 27, 38],
  },
};

export interface SerializedAIState {
  lastWaveTicks: Record<string, number>;
  lastDefenseTicks: Record<string, number>;
}

export class AIController {
  private readonly lastWaveTick = new Map<number, number>();
  private readonly lastDefenseTick = new Map<number, number>();
  private readonly lastShiftTick = new Map<number, number>();

  serialize(): SerializedAIState {
    const lastWaveTicks: Record<string, number> = {};
    const lastDefenseTicks: Record<string, number> = {};
    for (const [k, v] of this.lastWaveTick.entries()) lastWaveTicks[String(k)] = v;
    for (const [k, v] of this.lastDefenseTick.entries()) lastDefenseTicks[String(k)] = v;
    return { lastWaveTicks, lastDefenseTicks };
  }

  deserialize(data?: SerializedAIState): void {
    this.lastWaveTick.clear();
    this.lastDefenseTick.clear();
    if (!data) return;
    for (const [k, v] of Object.entries(data.lastWaveTicks ?? {})) {
      this.lastWaveTick.set(Number(k), v);
    }
    for (const [k, v] of Object.entries(data.lastDefenseTicks ?? {})) {
      this.lastDefenseTick.set(Number(k), v);
    }
  }

  update(engine: GameEngine): void {
    if (engine.winnerTeam !== null) return;

    for (const player of engine.players) {
      if (!player.isAI || player.defeated) continue;

      const profile = PROFILES[player.aiDifficulty];
      // Stagger per player ID
      if ((engine.tick + player.id * 7) % profile.decisionIntervalTicks !== 0) {
        continue;
      }

      this.runPlayerTurn(engine, player, profile);
    }
  }

  private runPlayerTurn(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile
  ): void {
    // AI keeps auto-reseed enabled for smooth late-game farming
    if (!player.autoReseedFarms && player.age >= 1) {
      player.autoReseedFarms = true;
    }

    const myUnits: UnitEntity[] = [];
    const villagers: UnitEntity[] = [];
    const military: UnitEntity[] = [];
    const monks: UnitEntity[] = [];

    for (const u of engine.units.values()) {
      if (u.ownerId !== player.id) continue;
      myUnits.push(u);
      if (u.type === 'villager') villagers.push(u);
      else if (u.type === 'monk') monks.push(u);
      else if (UNITS[u.type].category !== 'trade' && !u.exploring) military.push(u);
    }

    const myBuildings: BuildingEntity[] = [];
    const tcs: BuildingEntity[] = [];
    for (const b of engine.buildings.values()) {
      if (b.ownerId !== player.id) continue;
      myBuildings.push(b);
      if (b.type === 'town_center' && b.constructed) tcs.push(b);
    }

    // The first scout goes looking for finds while the land is still unknown.
    const peaceful = isPeacefulConfig(engine.config);
    if (!peaceful && engine.config.discoveries && engine.tick < 9 * 60 * 20 && !myUnits.some(u => u.exploring)) {
      const rider = military.find(u => u.type === 'scout_cavalry' && u.order.type === 'idle' && u.hp > u.maxHp * 0.6);
      if (rider && engine.issueCommand({ type: 'auto_scout', playerId: player.id, unitIds: [rider.id], on: true })) {
        military.splice(military.indexOf(rider), 1);
      }
    }

    // Home anchor (primary TC or fallback first building/unit)
    const home = this.getHomeAnchor(tcs, myBuildings, myUnits, engine);

    // 1. Immediate base defense if recently attacked
    if (!peaceful) {
      this.handleBaseDefense(engine, player, myBuildings, villagers, military);
    }

    // 2. Proactive House building whenever pop >= popCap - 3
    this.ensurePopulationHeadroom(engine, player, myBuildings, villagers, home);

    // 3. Age Advancement (high priority!)
    const savingForAge = this.tryAdvanceAge(engine, player, profile, tcs, villagers.length);

    // 4. Continuous Villager Training
    this.trainVillagers(engine, player, profile, tcs, villagers.length, savingForAge);

    // 5. Assign idle villagers & balance economy
    this.rebalanceWorkers(engine, player, profile, myBuildings, villagers, home, savingForAge);
    this.manageVillagers(engine, player, profile, myBuildings, villagers, home);

    // 6. Progression & Economy/Military Buildings
    this.manageBuildings(engine, player, profile, myBuildings, villagers, home);

    // 7. Research Economy, Blacksmith, Unit, and Unique Technologies
    this.manageTechnologies(engine, player, myBuildings, savingForAge);

    // 8. Market resource balancing if imbalanced
    this.balanceMarket(engine, player, myBuildings);

    // 9. Train Military Army & Monks (skipped in Peaceful / Free-Build mode)
    if (!peaceful) {
      this.manageMilitaryProduction(engine, player, profile, myBuildings, military, monks, savingForAge);
    }

    // 10. Monk Relic collection
    this.manageMonks(engine, player, myBuildings, monks);

    // 11. Active tactical abilities during real combat
    if (!peaceful) {
      this.manageUnitAbilities(engine, player, military, monks);

      // 12. Army rallying & timed coordinated attack waves
      this.manageArmyWaves(engine, player, profile, military, home);
    }
  }

  private getHomeAnchor(
    tcs: BuildingEntity[],
    buildings: BuildingEntity[],
    units: UnitEntity[],
    engine: GameEngine
  ): { x: number; y: number } {
    if (tcs.length > 0) {
      return { x: tcs[0].tileX + 2, y: tcs[0].tileY + 2 };
    }
    if (buildings.length > 0) {
      return {
        x: buildings[0].tileX + buildings[0].size * 0.5,
        y: buildings[0].tileY + buildings[0].sizeY * 0.5,
      };
    }
    if (units.length > 0) {
      return { x: units[0].x, y: units[0].y };
    }
    return { x: engine.mapWidth * 0.5, y: engine.mapHeight * 0.5 };
  }

  // --- 1. Base Defense ---
  private handleBaseDefense(
    engine: GameEngine,
    player: PlayerState,
    buildings: BuildingEntity[],
    villagers: UnitEntity[],
    military: UnitEntity[]
  ): void {
    const lastDef = this.lastDefenseTick.get(player.id) ?? -999;
    if (engine.tick - lastDef < 60) return;

    let threatX: number | null = null;
    let threatY: number | null = null;

    for (const b of buildings) {
      if (b.lastDamagedTick > 0 && engine.tick - b.lastDamagedTick <= 100) {
        threatX = b.tileX + b.size * 0.5;
        threatY = b.tileY + b.sizeY * 0.5;
        break;
      }
    }

    if (threatX === null) {
      for (const v of villagers) {
        if (v.lastDamagedTick > 0 && engine.tick - v.lastDamagedTick <= 80) {
          threatX = v.x;
          threatY = v.y;
          break;
        }
      }
    }

    if (threatX === null) {
      for (const u of engine.units.values()) {
        if (u.npc && u.npc.factionId === player.id && u.lastDamagedTick > 0 && engine.tick - u.lastDamagedTick <= 80) {
          threatX = u.x;
          threatY = u.y;
          break;
        }
      }
    }

    if (threatX === null || threatY === null) return;

    // Rally nearby/idle defenders to intercept attackers
    const defenderIds: number[] = [];
    for (const m of military) {
      if (m.garrisonedInId !== null) continue;
      if (
        m.order.type === 'idle' ||
        Math.hypot(m.x - threatX, m.y - threatY) < 28
      ) {
        defenderIds.push(m.id);
      }
    }

    if (defenderIds.length > 0) {
      this.lastDefenseTick.set(player.id, engine.tick);
      engine.issueCommand({
        type: 'move',
        playerId: player.id,
        unitIds: defenderIds,
        x: threatX,
        y: threatY,
        attackMove: true,
      });
    }
  }

  // --- 2. House Management ---
  private ensurePopulationHeadroom(
    engine: GameEngine,
    player: PlayerState,
    buildings: BuildingEntity[],
    villagers: UnitEntity[],
    home: { x: number; y: number }
  ): void {
    if (player.popCap >= player.maxPopCap) return;
    if (player.pop < player.popCap - 3) return;

    const housingType: BuildingTypeId = player.civ === 'turkiye' ? 'apartman_eski' : 'house';
    // Check if housing is already under construction
    const buildingHouse = buildings.some(
      (b) => (b.type === housingType || b.type === 'mustakil_ev') && !b.constructed
    );
    if (buildingHouse) return;

    this.tryBuildNear(engine, player, housingType, home.x, home.y, 4, 14, villagers, 1);
  }

  // --- 3. Age Advancements ---
  private tryAdvanceAge(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile,
    tcs: BuildingEntity[],
    villagerCount: number
  ): boolean {
    if (tcs.length === 0) return false;

    const nextAgeTech: TechId | null =
      player.age === 0
        ? 'feudal_age'
        : player.age === 1
          ? 'castle_age'
          : player.age === 2
            ? 'imperial_age'
            : null;

    if (!nextAgeTech) return false;
    if (
      hasTech(player, nextAgeTech) ||
      player.researchingTechs.includes(nextAgeTech)
    ) {
      return false;
    }

    for (const tc of tcs) {
      const check = engine.canResearchTech(player.id, tc.id, nextAgeTech);
      if (check.ok) {
        if (tc.queue.length === 0) {
          engine.issueCommand({
            type: 'research',
            playerId: player.id,
            buildingId: tc.id,
            techId: nextAgeTech,
          });
        }
        return true;
      }
    }

    // Check if we meet building requirements and are close to affording the Age click
    const cost = TECHS[nextAgeTech].cost;
    const foodNeeded = cost.food ?? 0;
    const goldNeeded = cost.gold ?? 0;
    if (
      player.resources.food >= foodNeeded * 0.72 &&
      player.resources.gold >= goldNeeded * 0.6
    ) {
      // Hold off spending food on extra villagers/units briefly so we hit the Age up cleanly
      return true;
    }

    // A steady stream of villagers eats food as fast as it comes in. Once the
    // village is big enough for this age, stop and save.
    return villagerCount >= profile.advanceAt[player.age as 0 | 1 | 2];
  }

  // --- 4. Villager Training ---
  private trainVillagers(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile,
    tcs: BuildingEntity[],
    villagerCount: number,
    savingForAge: boolean
  ): void {
    if (villagerCount >= profile.targetVillagers) return;
    if (savingForAge && villagerCount >= 14) return;

    for (const tc of tcs) {
      if (tc.queue.length > 0) continue;
      if (engine.canTrainUnit(player.id, tc.id, 'villager').ok) {
        engine.issueCommand({
          type: 'train',
          playerId: player.id,
          buildingId: tc.id,
          unitType: 'villager',
        });
      }
    }
  }

  // --- 5. Economy & Villager Allocation ---
  private manageVillagers(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile,
    buildings: BuildingEntity[],
    villagers: UnitEntity[],
    home: { x: number; y: number }
  ): void {
    // Count current roles
    let foodWorkers = 0;
    let woodWorkers = 0;
    let goldWorkers = 0;
    let stoneWorkers = 0;
    const idleVils: UnitEntity[] = [];

    for (const v of villagers) {
      if (v.garrisonedInId !== null) continue;
      if (v.order.type === 'idle') {
        idleVils.push(v);
      } else if (v.order.type === 'gather' || v.order.type === 'return_resource') {
        const rt = v.order.resourceFallbackType ?? v.carryType;
        if (rt === 'food') foodWorkers++;
        else if (rt === 'wood') woodWorkers++;
        else if (rt === 'gold') goldWorkers++;
        else if (rt === 'stone') stoneWorkers++;
      }
    }

    // Assist any unfinished building with 1 idle villager
    const unfinished = buildings.find((b) => !b.constructed);
    if (unfinished && idleVils.length > 0) {
      const hasBuilder = villagers.some(
        (v) => v.order.type === 'build' && v.order.targetEntityId === unfinished.id
      );
      if (!hasBuilder) {
        const helper = idleVils.pop()!;
        engine.issueCommand({
          type: 'build_assist',
          playerId: player.id,
          villagerIds: [helper.id],
          buildingId: unfinished.id,
        });
      }
    }

    // Target distribution ratios by Age
    const total = Math.max(1, villagers.length);
    const desiredFood =
      player.age === 0 ? Math.ceil(total * 0.62) : Math.ceil(total * (player.age === 1 ? 0.52 : 0.44));
    const desiredWood =
      player.age === 0 ? Math.ceil(total * 0.33) : Math.ceil(total * 0.29);
    const desiredGold =
      player.age === 0
        ? total >= 14
          ? 1
          : 0
        : Math.max(3, Math.ceil(total * 0.17));
    const desiredStone =
      player.age >= 2 && total >= 16 ? Math.max(2, Math.ceil(total * 0.1)) : 0;

    // Assign each idle villager to the most needed resource
    for (const v of idleVils) {
      let chosen: ResourceType = 'food';
      if (foodWorkers < desiredFood) {
        chosen = 'food';
        foodWorkers++;
      } else if (woodWorkers < desiredWood) {
        chosen = 'wood';
        woodWorkers++;
      } else if (goldWorkers < desiredGold) {
        chosen = 'gold';
        goldWorkers++;
      } else if (stoneWorkers < desiredStone) {
        chosen = 'stone';
        stoneWorkers++;
      } else {
        chosen = foodWorkers <= woodWorkers ? 'food' : 'wood';
        if (chosen === 'food') foodWorkers++;
        else woodWorkers++;
      }

      if (!this.assignVillagerToResource(engine, player, profile, buildings, v, chosen, home)) {
        // Fallback to wood or food if primary not found
        const alt: ResourceType = chosen === 'wood' ? 'food' : 'wood';
        this.assignVillagerToResource(engine, player, profile, buildings, v, alt, home);
      }
    }
  }

  /**
   * The best place for one more pair of hands: close to a building that takes
   * the goods, not yet crowded, and no long walk from where the villager is.
   */
  private findWorkSite(
    engine: GameEngine,
    player: PlayerState,
    buildings: BuildingEntity[],
    villager: UnitEntity,
    resType: ResourceType,
    maxHaul: number
  ): { node: ResourceNodeEntity; haul: number } | null {
    const camp = resType === 'food' ? 'mill' : resType === 'wood' ? 'lumber_camp' : 'mining_camp';
    const depots = buildings.filter(
      (b) =>
        b.constructed &&
        (b.type === 'town_center' ||
          b.type === camp ||
          (BUILDINGS[b.type].dropOffFor?.includes(resType) ?? false))
    );
    if (depots.length === 0) return null;
    const busy = new Map<number, number>();
    for (const u of engine.units.values()) {
      const id = u.ownerId === player.id && u.id !== villager.id ? u.order.targetEntityId : undefined;
      if (id !== undefined) busy.set(id, (busy.get(id) ?? 0) + 1);
    }
    let best: ResourceNodeEntity | null = null;
    let bestCost = Infinity;
    let bestHaul = 0;
    const seen = new Set<number>();
    const consider = (node: ResourceNodeEntity): void => {
      if (seen.has(node.id)) return;
      seen.add(node.id);
      if (resType === 'food' && node.type !== 'sheep' && node.type !== 'berry_bush') return;
      if (node.type === 'sheep' && node.ownerId !== -1 && node.ownerId !== player.id) return;
      const room = node.type === 'sheep' ? 4 : resType === 'gold' || resType === 'stone' ? 4 : resType === 'wood' ? 2 : 3;
      if ((busy.get(node.id) ?? 0) >= room) return;
      let haul = Infinity;
      for (let i = 0; i < depots.length; i++) {
        const d = engine.distToBuildingEdge(node.x, node.y, depots[i]);
        if (d < haul) haul = d;
      }
      if (haul > maxHaul) return;
      const cost = haul * 2 + 0.4 * Math.hypot(node.x - villager.x, node.y - villager.y);
      if (cost < bestCost) {
        bestCost = cost;
        best = node;
        bestHaul = haul;
      }
    };
    for (let i = 0; i < depots.length; i++) {
      const b = depots[i];
      const bx = b.tileX + b.size * 0.5;
      const by = b.tileY + b.sizeY * 0.5;
      engine.forEachResourceInRadius(bx, by, maxHaul + Math.max(b.size, b.sizeY) * 0.5 + 1, resType, consider);
    }
    return best && { node: best, haul: bestHaul };
  }

  private countVillagers(engine: GameEngine, playerId: number): number {
    let n = 0;
    for (const u of engine.units.values()) if (u.ownerId === playerId && u.type === 'villager') n++;
    return n;
  }

  /** Move a hand or two from a full stockpile to an empty one. */
  private rebalanceWorkers(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile,
    buildings: BuildingEntity[],
    villagers: UnitEntity[],
    home: { x: number; y: number },
    savingForAge: boolean
  ): void {
    const last = this.lastShiftTick.get(player.id) ?? 0;
    if (engine.tick - last < 160) return;
    const have = player.resources;
    const ages = ['feudal_age', 'castle_age', 'imperial_age'] as const;
    const next = player.age < 3 ? TECHS[ages[player.age as 0 | 1 | 2]].cost : {};
    const need: Record<'food' | 'wood' | 'gold', number> = {
      food: savingForAge ? next.food ?? 0 : 160,
      wood: savingForAge ? 90 : 175,
      gold: savingForAge ? next.gold ?? 0 : player.age >= 1 ? 160 : 0,
    };
    const short = (['food', 'gold', 'wood'] as const).filter(r => have[r] < need[r])
      .sort((a, b) => have[a] / Math.max(1, need[a]) - have[b] / Math.max(1, need[b]))[0];
    if (!short) return;
    const rich = (['wood', 'food', 'gold', 'stone'] as const)
      .filter(r => r !== short && have[r] > (r === 'stone' ? 650 : need[r] + 190))
      .sort((a, b) => have[b] - have[a])[0];
    if (!rich) return;
    const movable = villagers.filter(v => v.garrisonedInId === null && v.order.type === 'gather' &&
      v.order.resourceFallbackType === rich && v.carryAmount < 4);
    if (movable.length < 3) return;
    this.lastShiftTick.set(player.id, engine.tick);
    for (const v of movable.slice(0, movable.length > 7 ? 3 : 2)) {
      this.assignVillagerToResource(engine, player, profile, buildings, v, short, home);
    }
  }

  private assignVillagerToResource(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile,
    buildings: BuildingEntity[],
    villager: UnitEntity,
    resType: ResourceType,
    home: { x: number; y: number }
  ): boolean {
    if (resType === 'food') {
      // 1. Meat and berries, as long as there is a basket close by. Hauling
      // ten food at a time across the map feeds nobody.
      const wild = this.findWorkSite(engine, player, buildings, villager, 'food', 8.5);
      if (wild) {
        engine.issueCommand({
          type: 'gather',
          playerId: player.id,
          unitIds: [villager.id],
          resourceId: wild.node.id,
        });
        return true;
      }

      // 2. Unoccupied constructed Farm
      const farms = buildings.filter((b) => b.type === 'farm' && b.constructed);
      for (const farm of farms) {
        let taken = false;
        for (const u of engine.units.values()) {
          if (
            u.ownerId === player.id &&
            u.type === 'villager' &&
            u.id !== villager.id &&
            u.order.targetEntityId === farm.id
          ) {
            taken = true;
            break;
          }
        }
        if (!taken) {
          engine.issueCommand({
            type: 'gather',
            playerId: player.id,
            unitIds: [villager.id],
            resourceId: farm.id,
          });
          return true;
        }
      }

      // 3. Build a new Farm if Mill exists and under farm cap
      const hasMill = buildings.some((b) => b.type === 'mill' && b.constructed);
      const totalFarms = buildings.filter((b) => b.type === 'farm').length;
      if (hasMill && totalFarms < profile.maxFarms && player.resources.wood >= 60) {
        // Around the Town Center and the mill by turns, so every field is close
        // to a basket.
        const mill = buildings.find((b) => b.type === 'mill' && b.constructed);
        const center = buildings.find((b) => b.type === 'town_center' && b.constructed);
        for (const anchor of totalFarms % 2 === 0 ? [center, mill] : [mill, center]) {
          if (!anchor) continue;
          const ax = anchor.tileX + anchor.size * 0.5;
          const ay = anchor.tileY + anchor.sizeY * 0.5;
          if (this.tryBuildNear(engine, player, 'farm', ax - 1, ay - 1, 3, 7, [villager], 1)) return true;
        }
        if (this.tryBuildNear(engine, player, 'farm', home.x, home.y, 5, 13, [villager], 1)) return true;
      }
      return false;
    }

    // Wood / Gold / Stone
    const site = this.findWorkSite(engine, player, buildings, villager, resType, 36);
    const node = site?.node;
    if (!site || !node) return false;

    // Nothing left near the camp? Put up a new one where the work is.
    if (site.haul > 7 && player.resources.wood >= 100) {
      const camp = resType === 'wood' ? 'lumber_camp' : 'mining_camp';
      const started = buildings.some((b) => b.type === camp && !b.constructed);
      if (!started && this.tryBuildNear(engine, player, camp, node.x, node.y, 1, 6, [villager], 1)) return true;
    }

    engine.issueCommand({
      type: 'gather',
      playerId: player.id,
      unitIds: [villager.id],
      resourceId: node.id,
    });
    return true;
  }

  // --- 6. Build Order & Expansion ---
  private manageBuildings(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile,
    buildings: BuildingEntity[],
    villagers: UnitEntity[],
    home: { x: number; y: number }
  ): void {
    if (villagers.length === 0) return;

    const counts = new Map<BuildingTypeId, number>();
    const constructedTypes = new Set<BuildingTypeId>();
    let unfinishedCount = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      counts.set(b.type, (counts.get(b.type) ?? 0) + 1);
      if (b.constructed) {
        constructedTypes.add(b.type);
      } else if (b.type !== 'farm') {
        unfinishedCount++;
      }
    }

    const countOf = (type: BuildingTypeId): number => counts.get(type) ?? 0;
    const hasConstructed = (type: BuildingTypeId): boolean => constructedTypes.has(type);

    // Don't start too many foundations simultaneously
    if (unfinishedCount >= 2) return;

    if (player.civ === 'turkiye') {
      const peaceful = isPeacefulConfig(engine.config);
      const wantKarakols = peaceful ? 1 : Math.max(1, profile.maxProductionPerType);
      const wantTowers = peaceful ? 2 : 2 + profile.maxProductionPerType;
      const outerR = engine.config.townOrigin ? 32 : 22;
      let failedAttempts = 0;
      const tryPlan = (type: BuildingTypeId, minR: number, maxR: number, builders: number): boolean => {
        if (failedAttempts >= 2) return false;
        if (this.tryBuildNear(engine, player, type, home.x, home.y, minR, maxR, villagers, builders)) {
          return true;
        }
        failedAttempts++;
        return false;
      };
      if (countOf('karakol') < wantKarakols && tryPlan('karakol', 6, outerR, 2)) return;
      if (countOf('nobet_kulesi') < wantTowers && tryPlan('nobet_kulesi', 7, outerR, 1)) return;
      if (countOf('sanayi_atolyesi') === 0 && tryPlan('sanayi_atolyesi', 5, outerR, 1)) return;
      if (countOf('apartman_orta') < 2 && tryPlan('apartman_orta', 5, outerR, 1)) return;
      if (countOf('is_merkezi') === 0 && tryPlan('is_merkezi', 5, outerR, 1)) return;
      if (countOf('mahalle_camii') === 0 && tryPlan('mahalle_camii', 6, outerR, 1)) return;
      if (countOf('avm') === 0 && tryPlan('avm', 6, outerR, 2)) return;
      if (countOf('apartman_modern') < 2 && tryPlan('apartman_modern', 6, outerR, 2)) return;
      return;
    }

    // Bread before stables: while hands wait for a field, wood goes to farms.
    const fields = buildings.filter((b) => b.type === 'farm').length;
    const eaters = villagers.filter(
      (v) => (v.order.type === 'gather' || v.order.type === 'return_resource') && (v.order.resourceFallbackType ?? v.carryType) === 'food'
    ).length;
    const fieldsWanted = Math.min(profile.maxFarms, Math.ceil(villagers.length * 0.45));
    const hungry = player.age >= 1 && fields < fieldsWanted && player.resources.food < 500 && (fields < 4 || eaters > fields);
    if (hungry && player.resources.wood < 260) return;

    // --- Dark Age Essentials ---
    if (countOf('lumber_camp') === 0 && villagers.length >= 5) {
      const tree = this.findBestResourceNode(engine, home.x, home.y, 'wood', 24, player.id);
      const ax = tree ? tree.x : home.x;
      const ay = tree ? tree.y : home.y;
      if (this.tryBuildNear(engine, player, 'lumber_camp', ax, ay, 1, 8, villagers, 1)) return;
    }

    if (countOf('mill') === 0 && villagers.length >= 6) {
      const berry = this.findBestResourceNode(
        engine,
        home.x,
        home.y,
        'food',
        20,
        player.id,
        'berry_bush'
      );
      const ax = berry ? berry.x : home.x;
      const ay = berry ? berry.y : home.y;
      if (this.tryBuildNear(engine, player, 'mill', ax, ay, 1, 9, villagers, 1)) return;
    }

    // Soldiers only come with the Feudal Age, so in the Dark Age farms go first.
    if (countOf('barracks') === 0 && villagers.length >= 8 && (player.age >= 1 || player.resources.wood >= 290)) {
      if (this.tryBuildNear(engine, player, 'barracks', home.x, home.y, 5, 14, villagers, 1)) return;
    }

    if (countOf('mining_camp') === 0 && villagers.length >= 10) {
      const gold = this.findBestResourceNode(engine, home.x, home.y, 'gold', 24, player.id);
      if (gold) {
        if (this.tryBuildNear(engine, player, 'mining_camp', gold.x, gold.y, 1, 7, villagers, 1)) {
          return;
        }
      }
    }

    // --- Feudal Age Buildings ---
    if (player.age >= 1) {
      if (hasConstructed('barracks') && countOf('archery_range') === 0) {
        if (this.tryBuildNear(engine, player, 'archery_range', home.x, home.y, 5, 16, villagers, 1)) {
          return;
        }
      }
      if (countOf('blacksmith') === 0) {
        if (this.tryBuildNear(engine, player, 'blacksmith', home.x, home.y, 5, 16, villagers, 1)) {
          return;
        }
      }
      if (hasConstructed('mill') && countOf('market') === 0) {
        if (this.tryBuildNear(engine, player, 'market', home.x, home.y, 6, 18, villagers, 1)) {
          return;
        }
      }
      if (hasConstructed('barracks') && countOf('stable') === 0) {
        if (this.tryBuildNear(engine, player, 'stable', home.x, home.y, 6, 16, villagers, 1)) {
          return;
        }
      }

      // 2nd Mining Camp near Stone if we only have 1
      if (player.age >= 2 && countOf('mining_camp') < 2 && villagers.length >= 16) {
        const stone = this.findBestResourceNode(engine, home.x, home.y, 'stone', 28, player.id);
        if (stone) {
          if (this.tryBuildNear(engine, player, 'mining_camp', stone.x, stone.y, 1, 7, villagers, 1)) {
            return;
          }
        }
      }
    }

    // --- Castle Age Buildings ---
    if (player.age >= 2) {
      // Castle! (Huge power spike for Britons Longbowmen / Saracens Mamelukes + Trebuchets!)
      if (countOf('castle') === 0 && player.resources.stone >= 650) {
        if (this.tryBuildNear(engine, player, 'castle', home.x, home.y, 6, 18, villagers, 2)) {
          return;
        }
      }

      // 2nd Town Center boom on moderate/hard
      if (profile.buildSecondTC && countOf('town_center') < 2) {
        const woodOrGold =
          this.findBestResourceNode(engine, home.x, home.y, 'gold', 30, player.id) ??
          this.findBestResourceNode(engine, home.x, home.y, 'wood', 30, player.id);
        const ax = woodOrGold ? woodOrGold.x : home.x;
        const ay = woodOrGold ? woodOrGold.y : home.y;
        if (this.tryBuildNear(engine, player, 'town_center', ax, ay, 3, 14, villagers, 2)) {
          return;
        }
      }

      if (countOf('university') === 0) {
        if (this.tryBuildNear(engine, player, 'university', home.x, home.y, 6, 18, villagers, 1)) {
          return;
        }
      }

      if (hasConstructed('blacksmith') && countOf('siege_workshop') === 0) {
        if (
          this.tryBuildNear(engine, player, 'siege_workshop', home.x, home.y, 6, 18, villagers, 1)
        ) {
          return;
        }
      }

      if (countOf('monastery') === 0) {
        if (this.tryBuildNear(engine, player, 'monastery', home.x, home.y, 6, 18, villagers, 1)) {
          return;
        }
      }

      // Extra production buildings for strong army output
      if (
        hasConstructed('barracks') &&
        countOf('archery_range') < profile.maxProductionPerType &&
        player.resources.wood >= 450
      ) {
        if (this.tryBuildNear(engine, player, 'archery_range', home.x, home.y, 6, 19, villagers, 1)) {
          return;
        }
      }
      if (
        hasConstructed('barracks') &&
        countOf('stable') < profile.maxProductionPerType &&
        player.resources.wood >= 500
      ) {
        if (this.tryBuildNear(engine, player, 'stable', home.x, home.y, 6, 19, villagers, 1)) {
          return;
        }
      }
    }
  }

  // --- 7. Technology Research Priorities ---
  private manageTechnologies(
    engine: GameEngine,
    player: PlayerState,
    buildings: BuildingEntity[],
    savingForAge: boolean
  ): void {
    const priorities: TechId[] = [
      // Eco upgrades
      ...(player.age >= 1 ? (['loom'] as TechId[]) : []),
      'double_bit_axe',
      'horse_collar',
      'gold_mining',
      'wheelbarrow',
      'bow_saw',
      'heavy_plow',
      'stone_mining',
      'gold_shaft_mining',
      'hand_cart',
      'two_man_saw',
      // Key combat upgrades
      'fletching',
      'forging',
      'padded_archer_armor',
      'scale_barding_armor',
      'scale_mail_armor',
      'bloodlines',
      'crossbowman_upgrade',
      'pikeman_upgrade',
      'bodkin_arrow',
      'iron_casting',
      'leather_archer_armor',
      'chain_barding_armor',
      'ballistics',
      'husbandry',
      'yeomen',
      'zealotry',
      // Imperial power spikes
      'conscription',
      'bracer',
      'chemistry',
      'arbalester_upgrade',
      'elite_longbowman_upgrade',
      'elite_mameluke_upgrade',
      'cavalier_upgrade',
      'heavy_camel_upgrade',
      'halberdier_upgrade',
      'warwolf',
      'counterweights',
      'siege_engineers',
      'bombard_tower_tech',
      'blast_furnace',
      'ring_archer_armor',
      'plate_barding_armor',
      'plate_mail_armor',
      'murder_holes',
      'masonry',
      'capped_ram_upgrade',
      'onager_upgrade',
    ];

    const allTechs = isPostImperialConfig(engine.config);
    for (const techId of priorities) {
      if (!isTechAvailableToCiv(player.civ, techId, allTechs)) continue;
      if (hasTech(player, techId) || player.researchingTechs.includes(techId)) continue;
      const tech = TECHS[techId];
      if (player.age < tech.age) continue;
      // The next age is worth more than a sharper spear. Only the tools that
      // pay for themselves are bought meanwhile.
      if (savingForAge && !['double_bit_axe', 'horse_collar', 'bow_saw'].includes(techId)) continue;
      if (player.age === 1 && player.resources.food < 260 && !(techId in ECONOMY_FIRST)) continue;

      const bldg = buildings.find(
        (b) => b.constructed && b.type === tech.researchedAt && b.queue.length === 0
      );
      if (!bldg) continue;

      if (engine.canResearchTech(player.id, bldg.id, techId).ok) {
        engine.issueCommand({
          type: 'research',
          playerId: player.id,
          buildingId: bldg.id,
          techId,
        });
        return; // 1 tech per tick to avoid draining everything at once
      }
    }
  }

  // --- 8. Market Resource Balancing ---
  private balanceMarket(
    engine: GameEngine,
    player: PlayerState,
    buildings: BuildingEntity[]
  ): void {
    const hasMarket = buildings.some(
      (b) => (b.type === 'market' || BUILDINGS[b.type].isMarket) && b.constructed
    );
    if (!hasMarket) return;

    if (player.resources.gold < 180) {
      if (player.resources.wood > 900) {
        engine.issueCommand({
          type: 'market_trade',
          playerId: player.id,
          action: 'sell',
          resource: 'wood',
        });
      } else if (player.resources.food > 1100) {
        engine.issueCommand({
          type: 'market_trade',
          playerId: player.id,
          action: 'sell',
          resource: 'food',
        });
      }
    } else if (player.resources.gold > 1100 && player.resources.food < 250) {
      engine.issueCommand({
        type: 'market_trade',
        playerId: player.id,
        action: 'buy',
        resource: 'food',
      });
    }
  }

  // --- 9. Military & Monk Production ---
  private manageMilitaryProduction(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile,
    buildings: BuildingEntity[],
    military: UnitEntity[],
    monks: UnitEntity[],
    savingForAge: boolean
  ): void {
    if (savingForAge && military.length >= 6) return;
    // Villagers first while the village is still small, unless under attack.
    const growing = player.age < 3 &&
      this.countVillagers(engine, player.id) < profile.advanceAt[player.age as 0 | 1 | 2];
    const calm = engine.tick - (this.lastDefenseTick.get(player.id) ?? -9999) > 600;
    if (growing && calm && military.length >= 4 && player.resources.food < 170) return;
    if (military.length >= profile.maxMilitary) return;

    // Train 1-2 Monks to collect Relics and heal
    if (monks.length < 2) {
      const monastery = buildings.find(
        (b) => b.type === 'monastery' && b.constructed && b.queue.length === 0
      );
      if (monastery && engine.canTrainUnit(player.id, monastery.id, 'monk').ok) {
        engine.issueCommand({
          type: 'train',
          playerId: player.id,
          buildingId: monastery.id,
          unitType: 'monk',
        });
      }
    }

    const trebCount = military.filter((u) => u.type === 'trebuchet').length;
    const siegeCount = military.filter((u) => UNITS[u.type].category === 'siege').length;
    const maxSiege = player.age >= 3 ? 7 : 4;

    for (const b of buildings) {
      if (!b.constructed || b.queue.length >= 2) continue;

      let chosen: UnitTypeId | null = null;

      if (b.type === 'karakol') {
        chosen =
          engine.rng.next() < 0.38 && engine.canTrainUnit(player.id, b.id, 'makineli_tufekci').ok
            ? 'makineli_tufekci'
            : 'piyade';
      } else if (b.type === 'castle') {
        if (player.age >= 3 && trebCount < 2 && engine.canTrainUnit(player.id, b.id, 'trebuchet').ok) {
          chosen = 'trebuchet';
        } else {
          chosen = player.civ === 'britons' ? 'longbowman' : 'mameluke';
        }
      } else if (b.type === 'archery_range') {
        if (
          player.age >= 3 &&
          engine.canTrainUnit(player.id, b.id, 'hand_cannoneer').ok &&
          engine.rng.next() < 0.4
        ) {
          chosen = 'hand_cannoneer';
        } else if (player.resources.gold >= 45) {
          chosen = 'archer';
        } else {
          chosen = 'skirmisher';
        }
      } else if (b.type === 'stable') {
        if (player.age >= 2) {
          if (player.civ === 'saracens' && isUnitAvailableToCiv(player.civ, 'camel_rider')) {
            chosen = engine.rng.next() < 0.65 ? 'camel_rider' : 'knight';
          } else {
            chosen = 'knight';
          }
        } else {
          chosen = 'scout_cavalry';
        }
      } else if (b.type === 'barracks') {
        if (player.age >= 1) {
          chosen = engine.rng.next() < 0.6 ? 'spearman' : 'militia';
        }
      } else if (b.type === 'siege_workshop' && siegeCount < maxSiege) {
        if (
          player.age >= 3 &&
          engine.canTrainUnit(player.id, b.id, 'bombard_cannon').ok &&
          engine.rng.next() < 0.55
        ) {
          chosen = 'bombard_cannon';
        } else {
          chosen = engine.rng.next() < 0.55 ? 'mangonel' : 'battering_ram';
        }
      }

      if (chosen && engine.canTrainUnit(player.id, b.id, chosen).ok) {
        engine.issueCommand({
          type: 'train',
          playerId: player.id,
          buildingId: b.id,
          unitType: chosen,
        });
      }
    }
  }

  // --- 10. Monk Relic Collection ---
  private manageMonks(
    engine: GameEngine,
    player: PlayerState,
    buildings: BuildingEntity[],
    monks: UnitEntity[]
  ): void {
    const hasMonastery = buildings.some((b) => b.type === 'monastery' && b.constructed);
    if (!hasMonastery) return;

    for (const monk of monks) {
      if (monk.garrisonedInId !== null) continue;
      if (monk.order.type !== 'idle') continue;

      if (monk.carryingRelic) {
        const monastery = buildings.find((b) => b.type === 'monastery' && b.constructed);
        if (monastery) {
          engine.issueCommand({
            type: 'deposit_relic',
            playerId: player.id,
            monkIds: [monk.id],
            monasteryId: monastery.id,
          });
        }
        continue;
      }

      // Find nearest available Relic on the map (tracked set of ~5 relics)
      let bestRelic: ResourceNodeEntity | null = null;
      let bestDistSq = Infinity;
      for (const res of engine.relicNodes) {
        if (res.depleted) continue;
        const dSq = (res.x - monk.x) ** 2 + (res.y - monk.y) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestRelic = res;
        }
      }

      if (bestRelic) {
        engine.issueCommand({
          type: 'pickup_relic',
          playerId: player.id,
          monkIds: [monk.id],
          relicId: bestRelic.id,
        });
      }
    }
  }

  // --- 11. Active Tactical Ability Usage ---
  private manageUnitAbilities(
    engine: GameEngine,
    player: PlayerState,
    military: UnitEntity[],
    monks: UnitEntity[]
  ): void {
    const groups = new Map<UnitAbilityKind, number[]>();
    const enqueue = (kind: UnitAbilityKind, unitId: number): void => {
      let arr = groups.get(kind);
      if (!arr) {
        arr = [];
        groups.set(kind, arr);
      }
      arr.push(unitId);
    };

    let enemyCache: UnitEntity[] | null = null;
    const getEnemies = (): UnitEntity[] => {
      if (enemyCache) return enemyCache;
      enemyCache = [];
      for (const other of engine.units.values()) {
        if (other.garrisonedInId !== null || other.npc) continue;
        if (engine.getUnitTeam(other) === player.team) continue;
        enemyCache.push(other);
      }
      return enemyCache;
    };

    for (const u of military) {
      if (u.garrisonedInId !== null || (u.abilityCooldown ?? 0) > 0) continue;
      const def = getUnitAbilityDef(u.type);
      if (!def) continue;

      const recentlyHit = u.lastDamagedTick > 0 && engine.tick - u.lastDamagedTick <= 40;
      switch (def.kind) {
        case 'shield_wall':
          if (recentlyHit || u.animState === 'attack') {
            enqueue(def.kind, u.id);
          }
          break;
        case 'cleave':
          if (u.animState === 'attack' && u.order.type === 'attack_unit') {
            enqueue(def.kind, u.id);
          }
          break;
        case 'volley_fire':
          if (
            u.animState === 'attack' &&
            (u.order.type === 'attack_unit' || u.order.type === 'attack_building')
          ) {
            enqueue(def.kind, u.id);
          }
          break;
        case 'spur_charge':
          if (charging(u)) {
            enqueue(def.kind, u.id);
          } else if (u.order.type === 'attack_unit') {
            const enemies = getEnemies();
            if (enemies.some((e) => Math.hypot(e.x - u.x, e.y - u.y) < 6)) {
              enqueue(def.kind, u.id);
            }
          }
          break;
        case 'brace_wall': {
          const enemies = getEnemies();
          if (
            enemies.some(
              (e) =>
                UNITS[e.type].category === 'cavalry' &&
                Math.hypot(e.x - u.x, e.y - u.y) < 4.5
            )
          ) {
            enqueue(def.kind, u.id);
          }
          break;
        }
        default:
          break;
      }
    }

    for (const monk of monks) {
      if (monk.garrisonedInId !== null || (monk.abilityCooldown ?? 0) > 0) continue;
      let alliesNear = 0;
      let allyFighting = false;
      for (const ally of military) {
        if (ally.garrisonedInId !== null) continue;
        if (UNITS[ally.type].category === 'siege') continue;
        if (Math.hypot(ally.x - monk.x, ally.y - monk.y) <= 5.5) {
          alliesNear++;
          if (
            ally.animState === 'attack' ||
            (ally.lastDamagedTick > 0 && engine.tick - ally.lastDamagedTick <= 40)
          ) {
            allyFighting = true;
          }
        }
      }
      if (alliesNear >= 2 && allyFighting) {
        enqueue('fervor', monk.id);
      }
    }

    for (const unitIds of groups.values()) {
      if (unitIds.length > 0) {
        engine.issueCommand({
          type: 'use_ability',
          playerId: player.id,
          unitIds,
        });
      }
    }
  }

  // --- 12. Army Rallying & Coordinated Attack Waves ---
  private manageArmyWaves(
    engine: GameEngine,
    player: PlayerState,
    profile: DifficultyProfile,
    military: UnitEntity[],
    home: { x: number; y: number }
  ): void {
    const activeMilitary = military.filter((u) => u.garrisonedInId === null);
    if (activeMilitary.length === 0) return;

    const enemyTarget = this.findEnemyBaseTarget(engine, player.team, home);
    if (!enemyTarget) return;

    const hasLaunchedBefore = this.lastWaveTick.has(player.id);
    const lastWave = this.lastWaveTick.get(player.id) ?? -profile.waveCooldownTicks;
    const readyIdle = activeMilitary.filter((u) => u.order.type === 'idle');

    // Imperial Siege preset: promptly march a balanced first probing siege wave within ~15-25s
    // (with Bombard Cannons, Trebuchet, Cavalry, and escort) while keeping strong defenders at home!
    if (engine.config.preset === 'imperial_siege' && !hasLaunchedBefore) {
      const probeTick =
        player.aiDifficulty === 'hard'
          ? 320 // 16s
          : player.aiDifficulty === 'moderate'
            ? 360 // 18s
            : 420; // 21s

      if (engine.tick < probeTick) {
        return;
      }

      const probeUnits = this.selectImperialSiegeProbeWave(readyIdle);
      if (probeUnits.length > 0) {
        this.lastWaveTick.set(player.id, engine.tick);
        engine.issueCommand({
          type: 'move',
          playerId: player.id,
          unitIds: probeUnits.map((u) => u.id),
          x: enemyTarget.x,
          y: enemyTarget.y,
          formation: 'line',
          attackMove: true,
        });
      }
      return;
    }

    // Launch wave when army reaches threshold and wave cooldown elapsed
    const waveReady =
      readyIdle.length >= (player.age <= 1 ? Math.ceil(profile.attackWaveSize * 0.6) : profile.attackWaveSize) &&
      engine.tick - lastWave >= profile.waveCooldownTicks;

    // Also launch sooner if we have siege / cannons / trebuchets ready in Imperial Age
    const siegeReady =
      player.age >= 3 &&
      readyIdle.length >= Math.max(6, Math.floor(profile.attackWaveSize * 0.7)) &&
      readyIdle.some(
        (u) =>
          u.type === 'trebuchet' ||
          u.type === 'bombard_cannon' ||
          u.type === 'battering_ram' ||
          u.type === 'capped_ram'
      ) &&
      engine.tick - lastWave >= 600;

    if (waveReady || siegeReady) {
      this.lastWaveTick.set(player.id, engine.tick);
      let waveUnits = readyIdle;
      // Keep a defensive home garrison in Imperial Siege so the fortress is never left empty
      if (engine.config.preset === 'imperial_siege' && readyIdle.length > 10) {
        const keepAtHome = Math.min(8, Math.max(4, Math.floor(readyIdle.length * 0.28)));
        waveUnits = readyIdle.slice(0, readyIdle.length - keepAtHome);
      }
      engine.issueCommand({
        type: 'move',
        playerId: player.id,
        unitIds: waveUnits.map((u) => u.id),
        x: enemyTarget.x,
        y: enemyTarget.y,
        formation: 'line',
        attackMove: true,
      });
      return;
    }

    // Otherwise gather freshly trained idle units at a forward defensive rally point
    const dx = enemyTarget.x - home.x;
    const dy = enemyTarget.y - home.y;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const rallyX = Math.max(4, Math.min(engine.mapWidth - 4, home.x + (dx / dist) * 9));
    const rallyY = Math.max(4, Math.min(engine.mapHeight - 4, home.y + (dy / dist) * 9));

    const stragglers = readyIdle.filter(
      (u) => Math.hypot(u.x - rallyX, u.y - rallyY) > 7.5 && u.type !== 'trebuchet'
    );
    if (stragglers.length >= 2) {
      engine.issueCommand({
        type: 'move',
        playerId: player.id,
        unitIds: stragglers.map((u) => u.id),
        x: rallyX,
        y: rallyY,
        attackMove: true,
      });
    }
  }

  /** Selects a balanced probing siege force (cannons, treb, ram, cavalry, escort) while leaving defenders at home. */
  private selectImperialSiegeProbeWave(readyIdle: UnitEntity[]): UnitEntity[] {
    const picked: UnitEntity[] = [];
    const pickedIds = new Set<number>();

    const takeMatching = (
      predicate: (u: UnitEntity) => boolean,
      maxCount: number
    ): void => {
      let taken = 0;
      for (const u of readyIdle) {
        if (taken >= maxCount) break;
        if (pickedIds.has(u.id)) continue;
        if (predicate(u)) {
          picked.push(u);
          pickedIds.add(u.id);
          taken++;
        }
      }
    };

    // Core siege strike elements (leaving 1 Cannon, 1 Treb, 1 Onager, 1 Ram defending home)
    takeMatching((u) => u.type === 'bombard_cannon', 2);
    takeMatching((u) => u.type === 'trebuchet', 1);
    takeMatching((u) => u.type === 'capped_ram' || u.type === 'battering_ram', 1);

    // Mobile cavalry vanguard & ranged/infantry escort (leaving ~half of each at home)
    takeMatching((u) => UNITS[u.type].category === 'cavalry' && u.type !== 'mameluke' && u.type !== 'elite_mameluke', 4);
    takeMatching(
      (u) =>
        u.type === 'elite_longbowman' ||
        u.type === 'longbowman' ||
        u.type === 'elite_mameluke' ||
        u.type === 'mameluke',
      3
    );
    takeMatching((u) => u.type === 'hand_cannoneer' || u.type === 'makineli_tufekci' || u.type === 'piyade', 4);
    takeMatching((u) => UNITS[u.type].category === 'infantry', 3);

    return picked;
  }

  private findEnemyBaseTarget(
    engine: GameEngine,
    myTeam: number,
    home: { x: number; y: number }
  ): { x: number; y: number } | null {
    // Prioritize enemy Town Center, then Castle, then any building, then any unit
    let bestBldg: BuildingEntity | null = null;
    let bestScore = Infinity;

    for (const b of engine.buildings.values()) {
      if (engine.players[b.ownerId]?.team === myTeam) continue;
      const bx = b.tileX + b.size * 0.5;
      const by = b.tileY + b.sizeY * 0.5;
      const d = Math.hypot(bx - home.x, by - home.y);
      const priorityBias =
        b.type === 'town_center' ? -30 : b.type === 'castle' ? -20 : BUILDINGS[b.type].isFarm ? 25 : 0;
      const score = d + priorityBias;
      if (score < bestScore) {
        bestScore = score;
        bestBldg = b;
      }
    }

    if (bestBldg) {
      return {
        x: bestBldg.tileX + bestBldg.size * 0.5,
        y: bestBldg.tileY + bestBldg.sizeY * 0.5,
      };
    }

    for (const u of engine.units.values()) {
      if (u.garrisonedInId !== null || u.npc) continue;
      if (engine.getUnitTeam(u) === myTeam) continue;
      return { x: u.x, y: u.y };
    }

    return null;
  }

  // --- Placement & Resource Search Helpers ---
  private tryBuildNear(
    engine: GameEngine,
    player: PlayerState,
    baseType: BuildingTypeId,
    anchorX: number,
    anchorY: number,
    minR: number,
    maxR: number,
    villagers: UnitEntity[],
    numBuilders: number
  ): boolean {
    const effectiveType = getEffectiveBuildingType(player, baseType);
    const cost = getEffectiveBuildingCost(player, effectiveType);
    if (!engine.canAfford(player.id, cost)) return false;

    const spot = this.findBuildSpot(engine, player.id, effectiveType, anchorX, anchorY, minR, maxR);
    if (!spot) return false;

    const builders = this.pickBuilders(villagers, spot.tileX + 1, spot.tileY + 1, numBuilders);
    if (builders.length === 0) return false;

    return engine.issueCommand({
      type: 'build_place',
      playerId: player.id,
      villagerIds: builders.map((v) => v.id),
      buildingType: effectiveType,
      tileX: spot.tileX,
      tileY: spot.tileY,
    });
  }

  private findBuildSpot(
    engine: GameEngine,
    playerId: number,
    buildingType: BuildingTypeId,
    anchorX: number,
    anchorY: number,
    minR: number,
    maxR: number
  ): { tileX: number; tileY: number } | null {
    const cx = Math.floor(anchorX);
    const cy = Math.floor(anchorY);

    for (let r = minR; r <= maxR; r += 2) {
      // Sample 12 angles around the ring for clean organic town layout
      const steps = Math.max(8, r * 3);
      const phase = (engine.tick + r * 3) % steps;
      for (let i = 0; i < steps; i++) {
        const idx = (i + phase) % steps;
        const angle = (idx / steps) * Math.PI * 2;
        const tx = Math.floor(cx + Math.cos(angle) * r);
        const ty = Math.floor(cy + Math.sin(angle) * r);
        if (engine.canPlaceBuilding(playerId, buildingType, tx, ty)) {
          return { tileX: tx, tileY: ty };
        }
      }
    }
    return null;
  }

  private pickBuilders(
    villagers: UnitEntity[],
    targetX: number,
    targetY: number,
    count: number
  ): UnitEntity[] {
    const candidates = villagers.filter(
      (v) =>
        v.garrisonedInId === null &&
        v.order.type !== 'build' &&
        v.order.type !== 'repair'
    );
    if (candidates.length === 0) return [];

    // Prefer idle villagers first, then closest gatherers
    candidates.sort((a, b) => {
      const aIdle = a.order.type === 'idle' ? 0 : 1;
      const bIdle = b.order.type === 'idle' ? 0 : 1;
      if (aIdle !== bIdle) return aIdle - bIdle;
      const da = (a.x - targetX) ** 2 + (a.y - targetY) ** 2;
      const db = (b.x - targetX) ** 2 + (b.y - targetY) ** 2;
      return da - db;
    });

    return candidates.slice(0, count);
  }

  private findBestResourceNode(
    engine: GameEngine,
    x: number,
    y: number,
    resourceType: ResourceType,
    maxRadius: number,
    playerId: number,
    exactNodeType?: ResourceNodeEntity['type']
  ): ResourceNodeEntity | null {
    let best: ResourceNodeEntity | null = null;
    let bestDistSq = maxRadius * maxRadius;

    engine.forEachResourceInRadius(x, y, maxRadius, resourceType, (node) => {
      if (exactNodeType && node.type !== exactNodeType) return;
      if (node.type === 'boar' && (node.hp ?? 0) > 0) return;
      if (node.type === 'sheep' && node.ownerId !== -1 && node.ownerId !== playerId) return;

      const dSq = (node.x - x) ** 2 + (node.y - y) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = node;
      }
    });

    return best;
  }
}
