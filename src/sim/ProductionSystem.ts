// Authentic Age of Empires II Production, Technology, Stat Resolution, and Civ Bonus System.
// Pure TypeScript with zero DOM or rendering imports.

import type { ResolvedBuildingStats, ResolvedUnitStats } from '../core/contracts';
import type {
  ArmorClass,
  BuildingEntity,
  BuildingTypeId,
  PlayerState,
  ResourceCost,
  TechId,
  UnitEntity,
  UnitTypeId,
} from '../core/types';
import {
  BUILDINGS,
  TECHS,
  UNITS,
  getBaseBuildingType,
  getBaseUnitType,
  isHero,
  isPostImperialConfig,
  isTechAvailableToCiv,
  isUnitAvailableToCiv,
} from './GameData';
import type { GameEngine } from './GameEngine';
import { getVeterancyInfo } from './Tactics';

const MILITIA_LINE: ReadonlySet<UnitTypeId> = new Set([
  'militia',
  'man_at_arms',
  'long_swordsman',
  'two_handed_swordsman',
  'champion',
]);

const FOOT_ARCHER_BRITON_BONUS: ReadonlySet<UnitTypeId> = new Set([
  'archer',
  'crossbowman',
  'arbalester',
  'longbowman',
  'elite_longbowman',
]);

const FOOT_ARCHER_ALL: ReadonlySet<UnitTypeId> = new Set([
  'archer',
  'crossbowman',
  'arbalester',
  'skirmisher',
  'elite_skirmisher',
  'longbowman',
  'elite_longbowman',
]);

const CAMEL_UNITS: ReadonlySet<UnitTypeId> = new Set([
  'camel_rider',
  'heavy_camel_rider',
  'mameluke',
  'elite_mameluke',
]);

const TOWER_TYPES: ReadonlySet<BuildingTypeId> = new Set([
  'watch_tower',
  'guard_tower',
  'keep',
  'nobet_kulesi',
]);

const DEFENSIVE_ARROW_BUILDINGS: ReadonlySet<BuildingTypeId> = new Set([
  'town_center',
  'watch_tower',
  'guard_tower',
  'keep',
  'castle',
  'karakol',
  'nobet_kulesi',
]);

const CONSCRIPTION_BUILDINGS: ReadonlySet<BuildingTypeId> = new Set([
  'barracks',
  'archery_range',
  'stable',
  'castle',
  'karakol',
]);

const FEUDAL_QUALIFYING_BUILDINGS: ReadonlySet<BuildingTypeId> = new Set([
  'mill',
  'lumber_camp',
  'mining_camp',
  'barracks',
]);

const CASTLE_QUALIFYING_BUILDINGS: ReadonlySet<BuildingTypeId> = new Set([
  'archery_range',
  'stable',
  'blacksmith',
  'market',
]);

const IMPERIAL_QUALIFYING_BUILDINGS: ReadonlySet<BuildingTypeId> = new Set([
  'monastery',
  'siege_workshop',
  'university',
]);

interface PlayerStatsCache {
  techCount: number;
  lastTech: TechId | undefined;
  age: number;
  civ: string;
  techSet: Set<TechId>;
  unitStats: Map<UnitTypeId, ResolvedUnitStats>;
  buildingStats: Map<BuildingTypeId, ResolvedBuildingStats>;
}

const playerStatsCache = new WeakMap<PlayerState, PlayerStatsCache>();

function getPlayerCache(player: PlayerState): PlayerStatsCache {
  const techs = player.researchedTechs;
  const len = techs.length;
  const lastTech = len > 0 ? techs[len - 1] : undefined;
  let cache = playerStatsCache.get(player);
  if (
    !cache ||
    cache.techCount !== len ||
    cache.lastTech !== lastTech ||
    cache.age !== player.age ||
    cache.civ !== player.civ
  ) {
    const techSet = new Set<TechId>(techs);
    cache = {
      techCount: len,
      lastTech,
      age: player.age,
      civ: player.civ,
      techSet,
      unitStats: new Map(),
      buildingStats: new Map(),
    };
    playerStatsCache.set(player, cache);
  }
  return cache;
}

export function hasTech(player: PlayerState, techId: TechId): boolean {
  return getPlayerCache(player).techSet.has(techId);
}

/** Resolves a base unit type to the highest upgraded tier the player has unlocked. */
export function getEffectiveUnitType(player: PlayerState, baseType: UnitTypeId): UnitTypeId {
  let current = baseType;
  const base = getBaseUnitType(baseType);
  if (player.unitUpgrades[base]) {
    current = player.unitUpgrades[base] as UnitTypeId;
  }
  let guard = 0;
  while (guard++ < 6) {
    const next = player.unitUpgrades[current];
    if (!next || next === current) break;
    current = next;
  }
  return current;
}

/** Resolves a base building type to the highest upgraded tier the player has unlocked. */
export function getEffectiveBuildingType(
  player: PlayerState,
  baseType: BuildingTypeId
): BuildingTypeId {
  let current = baseType;
  const base = getBaseBuildingType(baseType);
  if (player.buildingUpgrades[base]) {
    current = player.buildingUpgrades[base] as BuildingTypeId;
  }
  let guard = 0;
  while (guard++ < 5) {
    const next = player.buildingUpgrades[current];
    if (!next || next === current) break;
    current = next;
  }
  return current;
}

/** Computes effective training cost for a unit after techs (e.g. Supplies). */
export function getEffectiveUnitCost(player: PlayerState, unitType: UnitTypeId): ResourceCost {
  const def = UNITS[unitType];
  const cost: ResourceCost = { ...def.cost };
  if (MILITIA_LINE.has(unitType) && hasTech(player, 'supplies') && cost.food !== undefined) {
    cost.food = Math.max(0, cost.food - 15);
  }
  return cost;
}

/** Computes effective construction cost for a building after civ bonuses. */
export function getEffectiveBuildingCost(
  player: PlayerState,
  buildingType: BuildingTypeId
): ResourceCost {
  const def = BUILDINGS[buildingType];
  const cost: ResourceCost = { ...def.cost };

  // Britons: Town Centers cost -50% wood starting in Castle Age
  if (
    player.civ === 'britons' &&
    buildingType === 'town_center' &&
    player.age >= 2 &&
    cost.wood !== undefined
  ) {
    cost.wood = Math.round(cost.wood * 0.5);
  }

  // Saracens: Markets cost -100 wood (75 wood instead of 175)
  if (
    player.civ === 'saracens' &&
    buildingType === 'market' &&
    cost.wood !== undefined
  ) {
    cost.wood = Math.max(0, cost.wood - 100);
  }

  return cost;
}

/** Computes unit production speed multiplier at a building. */
export function getTrainSpeedMultiplier(
  player: PlayerState,
  buildingType: BuildingTypeId
): number {
  let mult = 1.0;
  if (hasTech(player, 'conscription') && CONSCRIPTION_BUILDINGS.has(buildingType)) {
    mult *= 1.33;
  }
  // Britons Team Bonus: Archery Ranges work 20% faster
  if (player.civ === 'britons' && buildingType === 'archery_range') {
    mult *= 1.2;
  }
  return mult;
}

/** Computes effective bonus damage map for a unit after techs and civ bonuses. */
export function getEffectiveBonusDamage(
  player: PlayerState,
  unitType: UnitTypeId,
  resolvedAttack: number
): Partial<Record<ArmorClass, number>> {
  const def = UNITS[unitType];
  const bonus: Partial<Record<ArmorClass, number>> = { ...def.bonusDamage };

  // Arson: Infantry +2 vs buildings
  if (def.category === 'infantry' && hasTech(player, 'arson')) {
    bonus.building = (bonus.building ?? 0) + 2;
  }

  // Saracens civ + team bonus: Foot Archers +2 bonus vs buildings in Feudal, +3 in Castle/Imperial
  if (player.civ === 'saracens' && FOOT_ARCHER_ALL.has(unitType)) {
    const saracenBuildingBonus = player.age >= 2 ? 3 : 2;
    bonus.building = (bonus.building ?? 0) + saracenBuildingBonus;
  }

  // Siege Engineers: +20% bonus damage vs buildings for siege weapons
  if (def.category === 'siege' && hasTech(player, 'siege_engineers')) {
    const currentBuildingBonus = bonus.building ?? 0;
    const extra = Math.max(4, Math.round((currentBuildingBonus + resolvedAttack) * 0.2));
    bonus.building = currentBuildingBonus + extra;
  }

  return bonus;
}

/** Resolves all stats for a unit type owned by `player`, including civ bonuses and all researched techs. */
export function resolveUnitStats(
  player: PlayerState,
  unitType: UnitTypeId
): ResolvedUnitStats {
  const cache = getPlayerCache(player);
  const hit = cache.unitStats.get(unitType);
  if (hit) return hit;

  const def = UNITS[unitType];
  let hp = def.hp;
  let attack = def.attack;
  let meleeArmor = def.meleeArmor;
  let pierceArmor = def.pierceArmor;
  let range = def.range;
  let minRange = def.minRange ?? 0;
  let reloadTime = def.reloadTime;
  let speed = def.speed;
  let los = def.los;
  let carryCapacity = 10;
  let gatherRateMultiplier = 1.0;

  const isMounted =
    def.category === 'cavalry' || def.armorClasses.includes('cavalry_archer');
  const isCamel = CAMEL_UNITS.has(unitType);
  const isCavalryArcher = def.armorClasses.includes('cavalry_archer');

  // --- Villager & Townsfolk NPC techs (same Loom durability as a villager) ---
  if (unitType === 'villager' || unitType === 'civilian') {
    if (hasTech(player, 'loom')) {
      hp += 15;
      meleeArmor += 1;
      pierceArmor += 2;
    }
    if (unitType === 'villager') {
      if (hasTech(player, 'wheelbarrow')) {
        speed *= 1.1;
        carryCapacity += 3;
        gatherRateMultiplier *= 1.05;
      }
      if (hasTech(player, 'hand_cart')) {
        speed *= 1.1;
        carryCapacity += 7;
        gatherRateMultiplier *= 1.05;
      }
    }
  }

  // --- Infantry techs ---
  if (def.category === 'infantry') {
    if (hasTech(player, 'forging')) attack += 1;
    if (hasTech(player, 'iron_casting')) attack += 1;
    if (hasTech(player, 'blast_furnace')) attack += 2;

    if (hasTech(player, 'scale_mail_armor')) {
      meleeArmor += 1;
      pierceArmor += 1;
    }
    if (hasTech(player, 'chain_mail_armor')) {
      meleeArmor += 1;
      pierceArmor += 1;
    }
    if (hasTech(player, 'plate_mail_armor')) {
      meleeArmor += 1;
      pierceArmor += 2;
    }
    if (hasTech(player, 'squires')) {
      speed *= 1.1;
    }
  }

  // --- Cavalry & Camel techs (including Mamelukes) ---
  if (def.category === 'cavalry') {
    if (hasTech(player, 'forging')) attack += 1;
    if (hasTech(player, 'iron_casting')) attack += 1;
    if (hasTech(player, 'blast_furnace')) attack += 2;

    if (hasTech(player, 'scale_barding_armor')) {
      meleeArmor += 1;
      pierceArmor += 1;
    }
    if (hasTech(player, 'chain_barding_armor')) {
      meleeArmor += 1;
      pierceArmor += 1;
    }
    if (hasTech(player, 'plate_barding_armor')) {
      meleeArmor += 1;
      pierceArmor += 2;
    }
  }

  // --- Mounted bonuses (Cavalry, Camels, Cavalry Archers) ---
  if (isMounted) {
    if (isCamel && player.civ === 'saracens') {
      // Saracens Camel bonus (+25% HP, minimum +10)
      hp += Math.max(10, Math.round(def.hp * 0.25));
    }
    if (isCamel && hasTech(player, 'zealotry')) {
      hp += 20;
    }
    if (hasTech(player, 'bloodlines')) {
      hp += 20;
    }
    if (hasTech(player, 'husbandry')) {
      speed *= 1.1;
    }
  }

  // --- Archer techs & Britons bonuses ---
  if (def.category === 'archer') {
    const isGunpowder = unitType === 'hand_cannoneer';

    if (!isGunpowder) {
      if (hasTech(player, 'fletching')) {
        attack += 1;
        range += 1;
        los += 1;
      }
      if (hasTech(player, 'bodkin_arrow')) {
        attack += 1;
        range += 1;
        los += 1;
      }
      if (hasTech(player, 'bracer')) {
        attack += 1;
        range += 1;
        los += 1;
      }
    }

    if (hasTech(player, 'padded_archer_armor')) {
      meleeArmor += 1;
      pierceArmor += 1;
    }
    if (hasTech(player, 'leather_archer_armor')) {
      meleeArmor += 1;
      pierceArmor += 1;
    }
    if (hasTech(player, 'ring_archer_armor')) {
      meleeArmor += 1;
      pierceArmor += 2;
    }

    if (!isGunpowder && hasTech(player, 'thumb_ring')) {
      reloadTime /= 1.18;
    }

    // Britons: Foot archers (except Skirmishers & Cav Archers) +1 range in Castle, +1 in Imperial
    if (player.civ === 'britons' && FOOT_ARCHER_BRITON_BONUS.has(unitType)) {
      if (player.age >= 2) {
        range += 1;
        los += 1;
      }
      if (player.age >= 3) {
        range += 1;
        los += 1;
      }
    }

    // Yeomen: Foot archers +1 range
    if (!isCavalryArcher && hasTech(player, 'yeomen') && FOOT_ARCHER_ALL.has(unitType)) {
      range += 1;
      los += 1;
    }
  }

  // --- The hero grows with his people ---
  if (isHero(unitType)) {
    hp += player.age * 30;
    attack += unitType === 'poyraz_alp' ? player.age : player.age * 2;
  }

  // --- Chemistry (+1 attack for missile units) ---
  if (
    hasTech(player, 'chemistry') &&
    def.projectileType &&
    def.projectileType !== 'none' &&
    def.projectileType !== 'scimitar'
  ) {
    attack += 1;
  }

  // --- Siege techs ---
  if (def.category === 'siege') {
    if (hasTech(player, 'siege_engineers') && range > 1.5) {
      range += 1;
    }
    if (
      hasTech(player, 'counterweights') &&
      (unitType === 'trebuchet' ||
        unitType === 'mangonel' ||
        unitType === 'onager' ||
        unitType === 'bombard_cannon')
    ) {
      attack = Math.round(attack * 1.15);
    }
  }

  // --- Monk techs ---
  if (unitType === 'monk') {
    if (hasTech(player, 'sanctity')) {
      hp += 15;
    }
    if (hasTech(player, 'fervor')) {
      speed *= 1.15;
    }
  }

  const result: ResolvedUnitStats = {
    hp,
    attack,
    attackType: def.attackType,
    meleeArmor,
    pierceArmor,
    range,
    minRange,
    reloadTime,
    speed,
    los,
    carryCapacity,
    gatherRateMultiplier,
  };
  cache.unitStats.set(unitType, result);
  return result;
}

/** Resolves all stats for a building type owned by `player`. */
export function resolveBuildingStats(
  player: PlayerState,
  buildingType: BuildingTypeId
): ResolvedBuildingStats {
  const cache = getPlayerCache(player);
  const hit = cache.buildingStats.get(buildingType);
  if (hit) return hit;

  const def = BUILDINGS[buildingType];
  let hp = def.hp;
  let meleeArmor = def.meleeArmor;
  let pierceArmor = def.pierceArmor;
  let attack = def.attack ?? 0;
  let range = def.range ?? 0;
  let minRange = def.minRange ?? 0;
  const reloadTime = def.reloadTime ?? 2.0;
  let los = def.los;

  // Masonry & Architecture
  let hpMult = 1.0;
  if (hasTech(player, 'masonry') && !def.isFarm) {
    hpMult += 0.1;
    meleeArmor += 1;
    pierceArmor += 1;
  }
  if (hasTech(player, 'architecture') && !def.isFarm) {
    hpMult += 0.1;
    meleeArmor += 1;
    pierceArmor += 1;
  }
  if (buildingType === 'castle' && hasTech(player, 'hoardings')) {
    hpMult += 0.21;
  }
  hp = Math.round(hp * hpMult);

  // Town Watch & Town Patrol
  if (hasTech(player, 'town_watch')) {
    los += 4;
  }
  if (hasTech(player, 'town_patrol')) {
    los += 4;
  }

  // Arrow-firing defensive buildings (TC, Towers, Castle)
  if (DEFENSIVE_ARROW_BUILDINGS.has(buildingType)) {
    if (hasTech(player, 'fletching')) {
      attack += 1;
      range += 1;
    }
    if (hasTech(player, 'bodkin_arrow')) {
      attack += 1;
      range += 1;
    }
    if (hasTech(player, 'bracer')) {
      attack += 1;
      range += 1;
    }
    if (hasTech(player, 'chemistry')) {
      attack += 1;
    }
  }

  // Bombard Tower upgrades: Chemistry (+1 attack) and Bombard Tower tech (+20 attack, +300 HP)
  if (buildingType === 'bombard_tower') {
    if (hasTech(player, 'chemistry')) {
      attack += 1;
    }
    if (hasTech(player, 'bombard_tower_tech')) {
      attack += 20;
      hp += 300;
    }
  }

  // Yeomen: Towers +2 attack
  if (TOWER_TYPES.has(buildingType) && hasTech(player, 'yeomen')) {
    attack += 2;
  }

  // Murder Holes: removes minRange on Towers, Bombard Towers, and Castles
  if (
    hasTech(player, 'murder_holes') &&
    (TOWER_TYPES.has(buildingType) ||
      buildingType === 'bombard_tower' ||
      buildingType === 'castle')
  ) {
    minRange = 0;
  }

  const result: ResolvedBuildingStats = {
    hp,
    meleeArmor,
    pierceArmor,
    attack,
    range,
    minRange,
    reloadTime,
    los,
    cost: getEffectiveBuildingCost(player, buildingType),
  };
  cache.buildingStats.set(buildingType, result);
  return result;
}

/** Validates authentic AoE2 Age advancement building requirements. */
export function canAdvanceAge(
  player: PlayerState,
  buildings: Map<number, BuildingEntity>,
  techId: TechId
): { ok: boolean; reason?: string } {
  if (techId === 'feudal_age') {
    if (player.age !== 0) {
      return { ok: false, reason: 'Already past Dark Age' };
    }
    let count = 0;
    for (const b of buildings.values()) {
      if (b.ownerId !== player.id || !b.constructed) continue;
      if (FEUDAL_QUALIFYING_BUILDINGS.has(b.type)) {
        count++;
      }
    }
    if (count < 2) {
      return {
        ok: false,
        reason: `Requires 2 Dark Age buildings (Mill, Lumber Camp, Mining Camp, or Barracks) — ${count}/2 built`,
      };
    }
    return { ok: true };
  }

  if (techId === 'castle_age') {
    if (player.age !== 1) {
      return { ok: false, reason: 'Must be in Feudal Age first' };
    }
    let feudalCount = 0;
    let hasCastleAgeBldg = false;
    for (const b of buildings.values()) {
      if (b.ownerId !== player.id || !b.constructed) continue;
      if (CASTLE_QUALIFYING_BUILDINGS.has(b.type)) {
        feudalCount++;
      } else if (
        IMPERIAL_QUALIFYING_BUILDINGS.has(b.type) ||
        b.type === 'castle'
      ) {
        hasCastleAgeBldg = true;
      }
    }
    if (feudalCount < 2 && !hasCastleAgeBldg) {
      return {
        ok: false,
        reason: `Requires 2 Feudal Age buildings (Archery Range, Stable, Blacksmith, or Market) — ${feudalCount}/2 built`,
      };
    }
    return { ok: true };
  }

  if (techId === 'imperial_age') {
    if (player.age !== 2) {
      return { ok: false, reason: 'Must be in Castle Age first' };
    }
    let castleCount = 0;
    let hasCastle = false;
    for (const b of buildings.values()) {
      if (b.ownerId !== player.id || !b.constructed) continue;
      if (b.type === 'castle') {
        hasCastle = true;
      } else if (IMPERIAL_QUALIFYING_BUILDINGS.has(b.type)) {
        castleCount++;
      }
    }
    if (!hasCastle && castleCount < 2) {
      return {
        ok: false,
        reason: `Requires 1 Castle OR 2 Castle Age buildings (Monastery, Siege Workshop, University) — ${castleCount}/2 built`,
      };
    }
    return { ok: true };
  }

  return { ok: true };
}

export class ProductionSystem {
  canTrainUnit(
    engine: GameEngine,
    playerId: number,
    buildingId: number,
    requestedType: UnitTypeId
  ): { ok: boolean; reason?: string } {
    const player = engine.players[playerId];
    if (!player || player.defeated) {
      return { ok: false, reason: 'Invalid player' };
    }
    const building = engine.buildings.get(buildingId);
    if (!building || building.ownerId !== playerId) {
      return { ok: false, reason: 'Building not found' };
    }
    if (!building.constructed) {
      return { ok: false, reason: 'Building under construction' };
    }

    const allTechs = isPostImperialConfig(engine.config);
    const effectiveType = getEffectiveUnitType(player, requestedType);
    const def = UNITS[effectiveType];
    if (!def) {
      return { ok: false, reason: 'Unknown unit type' };
    }
    if (!isUnitAvailableToCiv(player.civ, effectiveType, allTechs)) {
      return { ok: false, reason: 'Not available to this civilization' };
    }

    const bDef = BUILDINGS[building.type];
    const baseReq = getBaseUnitType(effectiveType);
    if (!bDef.trains || (!bDef.trains.includes(baseReq) && !bDef.trains.includes(effectiveType))) {
      return { ok: false, reason: `${bDef.name} cannot train ${def.name}` };
    }

    if (player.age < def.age) {
      return { ok: false, reason: 'Requires a higher Age' };
    }
    if (def.requiredTech && !hasTech(player, def.requiredTech)) {
      return { ok: false, reason: `Requires ${TECHS[def.requiredTech].name}` };
    }
    if (building.queue.length >= 15) {
      return { ok: false, reason: 'Production queue is full' };
    }
    if (player.pop >= player.popCap) {
      return { ok: false, reason: 'Population limit reached — build Houses' };
    }

    const cost = getEffectiveUnitCost(player, effectiveType);
    if (!engine.canAfford(playerId, cost)) {
      return { ok: false, reason: 'Insufficient resources' };
    }

    return { ok: true };
  }

  canResearchTech(
    engine: GameEngine,
    playerId: number,
    buildingId: number,
    techId: TechId
  ): { ok: boolean; reason?: string } {
    const player = engine.players[playerId];
    if (!player || player.defeated) {
      return { ok: false, reason: 'Invalid player' };
    }
    const building = engine.buildings.get(buildingId);
    if (!building || building.ownerId !== playerId) {
      return { ok: false, reason: 'Building not found' };
    }
    if (!building.constructed) {
      return { ok: false, reason: 'Building under construction' };
    }

    const allTechs = isPostImperialConfig(engine.config);
    const tech = TECHS[techId];
    if (!tech) {
      return { ok: false, reason: 'Unknown technology' };
    }
    if (!isTechAvailableToCiv(player.civ, techId, allTechs)) {
      return { ok: false, reason: 'Not available to this civilization' };
    }

    const bDef = BUILDINGS[building.type];
    if (!bDef.researches || !bDef.researches.includes(techId)) {
      return { ok: false, reason: `${bDef.name} cannot research ${tech.name}` };
    }

    if (hasTech(player, techId)) {
      return { ok: false, reason: 'Already researched' };
    }
    if (player.researchingTechs.includes(techId)) {
      return { ok: false, reason: 'Already being researched' };
    }
    if (player.age < tech.age) {
      return { ok: false, reason: 'Requires a higher Age' };
    }
    if (tech.requiresTech && !hasTech(player, tech.requiresTech)) {
      return { ok: false, reason: `Requires ${TECHS[tech.requiresTech].name}` };
    }

    if (tech.advancesToAge !== undefined) {
      const ageCheck = canAdvanceAge(player, engine.buildings, techId);
      if (!ageCheck.ok) {
        return ageCheck;
      }
    }

    if (building.queue.length >= 15) {
      return { ok: false, reason: 'Queue is full' };
    }

    if (!engine.canAfford(playerId, tech.cost)) {
      return { ok: false, reason: 'Insufficient resources' };
    }

    return { ok: true };
  }

  enqueueUnit(
    engine: GameEngine,
    playerId: number,
    buildingId: number,
    requestedType: UnitTypeId
  ): boolean {
    const check = this.canTrainUnit(engine, playerId, buildingId, requestedType);
    if (!check.ok) return false;

    const player = engine.players[playerId];
    const building = engine.buildings.get(buildingId)!;
    const effectiveType = getEffectiveUnitType(player, requestedType);
    const def = UNITS[effectiveType];
    const cost = getEffectiveUnitCost(player, effectiveType);

    engine.spendResources(playerId, cost);
    building.queue.push({
      kind: 'unit',
      id: effectiveType,
      totalTime: def.trainTime,
      remainingTime: def.trainTime,
    });
    return true;
  }

  enqueueTech(
    engine: GameEngine,
    playerId: number,
    buildingId: number,
    techId: TechId
  ): boolean {
    const check = this.canResearchTech(engine, playerId, buildingId, techId);
    if (!check.ok) return false;

    const player = engine.players[playerId];
    const building = engine.buildings.get(buildingId)!;
    const tech = TECHS[techId];

    engine.spendResources(playerId, tech.cost);
    player.researchingTechs.push(techId);
    building.queue.push({
      kind: 'tech',
      id: techId,
      totalTime: tech.researchTime,
      remainingTime: tech.researchTime,
    });
    return true;
  }

  cancelQueueItem(
    engine: GameEngine,
    playerId: number,
    buildingId: number,
    queueIndex: number
  ): boolean {
    const player = engine.players[playerId];
    const building = engine.buildings.get(buildingId);
    if (!player || !building || building.ownerId !== playerId) return false;
    if (queueIndex < 0 || queueIndex >= building.queue.length) return false;

    const [removed] = building.queue.splice(queueIndex, 1);
    if (removed.kind === 'unit') {
      const unitType = removed.id as UnitTypeId;
      const cost = getEffectiveUnitCost(player, unitType);
      engine.refundResources(playerId, cost);
    } else {
      const techId = removed.id as TechId;
      const tech = TECHS[techId];
      engine.refundResources(playerId, tech.cost);
      const idx = player.researchingTechs.indexOf(techId);
      if (idx !== -1) {
        player.researchingTechs.splice(idx, 1);
      }
    }
    return true;
  }

  update(engine: GameEngine, dt: number): void {
    for (const building of engine.buildings.values()) {
      if (!building.constructed || building.queue.length === 0) continue;

      const player = engine.players[building.ownerId];
      if (!player || player.defeated) continue;

      const item = building.queue[0];

      if (item.kind === 'unit') {
        const speedMult = getTrainSpeedMultiplier(player, building.type);
        if (item.remainingTime > 0) {
          item.remainingTime = Math.max(0, item.remainingTime - dt * speedMult);
        }

        if (item.remainingTime <= 0) {
          // Pause at 100% if housed until population space opens
          if (player.pop >= player.popCap) {
            continue;
          }

          building.queue.shift();
          const unitType = getEffectiveUnitType(player, item.id as UnitTypeId);
          const spawnPos = engine.findBuildingSpawnPosition(building);
          const spawned = engine.spawnUnit(player.id, unitType, spawnPos.x, spawnPos.y);
          if (spawned) {
            player.stats.unitsTrained++;
            if (player.id === engine.humanPlayerId) {
              engine.emitSound('train_complete', spawned.x, spawned.y, 0.8);
            }
            this.dispatchRallyOrder(engine, building, spawned);
          }
        }
      } else {
        item.remainingTime = Math.max(0, item.remainingTime - dt);
        if (item.remainingTime <= 0) {
          building.queue.shift();
          const techId = item.id as TechId;
          this.completeTech(engine, player, building, techId);
        }
      }
    }
  }

  private dispatchRallyOrder(
    engine: GameEngine,
    building: BuildingEntity,
    unit: UnitEntity
  ): void {
    const rally = building.rallyPoint;
    if (!rally) return;

    if (rally.targetEntityId !== undefined) {
      const resNode = engine.resources.get(rally.targetEntityId);
      if (resNode && !resNode.depleted) {
        if (unit.type === 'villager' && resNode.resourceType !== 'relic') {
          engine.assignGatherOrder(unit, resNode.id);
          return;
        }
        if (unit.type === 'monk' && resNode.type === 'relic') {
          unit.order = {
            type: 'pickup_relic',
            targetEntityId: resNode.id,
            targetX: resNode.x,
            targetY: resNode.y,
          };
          engine.computeUnitPath(unit, resNode.x, resNode.y);
          return;
        }
      }

      const targetBldg = engine.buildings.get(rally.targetEntityId);
      if (targetBldg && targetBldg.ownerId === unit.ownerId) {
        if (!targetBldg.constructed && unit.type === 'villager') {
          unit.order = {
            type: 'build',
            targetEntityId: targetBldg.id,
            targetX: targetBldg.tileX + targetBldg.size * 0.5,
            targetY: targetBldg.tileY + targetBldg.sizeY * 0.5,
          };
          const pt = engine.findApproachPointForBuilding(unit.x, unit.y, targetBldg);
          engine.computeUnitPath(unit, pt.x, pt.y);
          return;
        }
        if (
          targetBldg.constructed &&
          BUILDINGS[targetBldg.type].isFarm &&
          unit.type === 'villager'
        ) {
          engine.assignGatherOrder(unit, targetBldg.id);
          return;
        }
      }
    }

    // Default: walk to rally point coordinates
    unit.order = {
      type: 'move',
      targetX: rally.x,
      targetY: rally.y,
    };
    unit.homeX = rally.x;
    unit.homeY = rally.y;
    engine.computeUnitPath(unit, rally.x, rally.y);
  }

  completeTech(
    engine: GameEngine,
    player: PlayerState,
    sourceBuilding: BuildingEntity,
    techId: TechId
  ): void {
    const tech = TECHS[techId];
    const idx = player.researchingTechs.indexOf(techId);
    if (idx !== -1) {
      player.researchingTechs.splice(idx, 1);
    }
    if (!player.researchedTechs.includes(techId)) {
      player.researchedTechs.push(techId);
    }

    const bx = sourceBuilding.tileX + sourceBuilding.size * 0.5;
    const by = sourceBuilding.tileY + sourceBuilding.sizeY * 0.5;

    // 1. Age advancement
    if (tech.advancesToAge !== undefined && tech.advancesToAge > player.age) {
      player.age = tech.advancesToAge;
      engine.emitSound('age_up', bx, by, 1.0);
      engine.addEffect('age_up', bx, by, '#fbbf24', tech.name, 50);
      engine.addAlert(
        `${player.name} advanced to the ${tech.name}!`,
        'age',
        bx,
        by
      );
    } else if (player.id === engine.humanPlayerId) {
      engine.emitSound('tech_complete', bx, by, 0.85);
      engine.addAlert(`Researched ${tech.name}`, 'info', bx, by);
    }

    // 2. Global unit line upgrade promotion
    if (tech.upgradesUnitFrom && tech.upgradesUnitTo) {
      const fromType = tech.upgradesUnitFrom;
      const toType = tech.upgradesUnitTo;
      const baseType = getBaseUnitType(fromType);
      player.unitUpgrades[baseType] = toType;
      player.unitUpgrades[fromType] = toType;

      for (const unit of engine.units.values()) {
        if (unit.ownerId !== player.id || unit.type !== fromType) continue;
        const oldMaxHp = unit.maxHp;
        unit.type = toType;
        const newStats = resolveUnitStats(player, toType);
        const vetBonus = Math.round(newStats.hp * getVeterancyInfo(unit.kills).hpBonusPct);
        const targetMaxHp = newStats.hp + vetBonus;
        const hpGain = Math.max(0, targetMaxHp - oldMaxHp);
        unit.maxHp = targetMaxHp;
        unit.hp = Math.min(unit.maxHp, unit.hp + hpGain);
      }

      // Also promote queued units of the previous tier
      for (const b of engine.buildings.values()) {
        if (b.ownerId !== player.id) continue;
        for (const q of b.queue) {
          if (q.kind === 'unit' && q.id === fromType) {
            q.id = toType;
          }
        }
      }
    }

    // 3. Global building upgrade promotion (e.g. Watch Tower -> Guard Tower -> Keep)
    if (tech.upgradesBuildingFrom && tech.upgradesBuildingTo) {
      const fromType = tech.upgradesBuildingFrom;
      const toType = tech.upgradesBuildingTo;
      const baseType = getBaseBuildingType(fromType);
      player.buildingUpgrades[baseType] = toType;
      player.buildingUpgrades[fromType] = toType;

      for (const b of engine.buildings.values()) {
        if (b.ownerId !== player.id || b.type !== fromType) continue;
        const oldMaxHp = b.maxHp;
        b.type = toType;
        const newStats = resolveBuildingStats(player, toType);
        const hpGain = Math.max(0, newStats.hp - oldMaxHp);
        b.maxHp = newStats.hp;
        b.hp = Math.min(b.maxHp, b.hp + hpGain);
      }
    }

    // 4. Refresh maxHP on existing units/buildings for HP-granting technologies
    if (
      techId === 'loom' ||
      techId === 'bloodlines' ||
      techId === 'sanctity' ||
      techId === 'zealotry' ||
      tech.advancesToAge !== undefined
    ) {
      for (const unit of engine.units.values()) {
        if (unit.ownerId !== player.id) continue;
        const newStats = resolveUnitStats(player, unit.type);
        const vetBonus = Math.round(newStats.hp * getVeterancyInfo(unit.kills).hpBonusPct);
        const targetMaxHp = newStats.hp + vetBonus;
        if (targetMaxHp > unit.maxHp) {
          const delta = targetMaxHp - unit.maxHp;
          unit.maxHp = targetMaxHp;
          unit.hp = Math.min(unit.maxHp, unit.hp + delta);
        }
      }
    }

    if (
      techId === 'masonry' ||
      techId === 'architecture' ||
      techId === 'hoardings' ||
      techId === 'bombard_tower_tech'
    ) {
      for (const b of engine.buildings.values()) {
        if (b.ownerId !== player.id) continue;
        const newStats = resolveBuildingStats(player, b.type);
        if (newStats.hp > b.maxHp) {
          const delta = newStats.hp - b.maxHp;
          b.maxHp = newStats.hp;
          if (b.constructed) {
            b.hp = Math.min(b.maxHp, b.hp + delta);
          }
        }
      }
    }
  }
}
