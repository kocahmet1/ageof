// Complete, Deterministic Age of Empires II Simulation Engine.
// Pure TypeScript with zero DOM or PixiJS imports so it runs cleanly in both browser and headless Vitest.

import type {
  DirectFpsActionResult,
  IGameEngine,
  PlayerScoreBreakdown,
  ResolvedBuildingStats,
  ResolvedUnitStats,
} from '../core/contracts';
import { SeededRNG } from '../core/rng';
import {
  SIM_DT,
  SIM_TICKS_PER_SECOND,
  type AgeId,
  type BuildingEntity,
  type BuildingTypeId,
  type CivId,
  type FormationType,
  type GameAlert,
  type GameCommand,
  type GameStateSnapshot,
  type GateOrientation,
  type MarketPrices,
  type MatchConfig,
  type PlayerState,
  type ProjectileEntity,
  type ResourceBag,
  type ResourceCost,
  type ResourceNodeEntity,
  type ResourceType,
  type SoundEvent,
  type SoundEventName,
  type TechId,
  type TerrainType,
  type TileData,
  type TownBallState,
  type UnitAbilityKind,
  type ResourceNodeType,
  type UnitEntity,
  type UnitTypeId,
  type Vec2,
  type VisualEffectEvent,
  type Discovery,
} from '../core/types';
import { AIController, type SerializedAIState } from './AIController';
import { CombatSystem } from './CombatSystem';
import { EconomySystem, getFarmMaxFood } from './EconomySystem';
import { FogOfWar, type SerializedFogOfWar, type VisionSource } from './FogOfWar';
import { NpcSystem, spawnCityTownsfolkNpcs, spawnTurkishTownNpcs } from './NpcSystem';
import { findPlace, pickHome, placesOf, type TownPlace } from '../town/Places';
import {
  TOWN_PLAN,
  TOWN_SKINS,
  isTurkishPostImperialBattle,
  nextSkin,
  plotOf,
  skinCovers,
  skinOffset,
} from '../town/Town';
import {
  BUILDINGS,
  CIVS,
  RESOURCE_NODE_DATA,
  TECHS,
  HERO,
  UNITS,
  canAttackGround,
  getBaseBuildingType,
  getBaseUnitType,
  getBuildingPassiveIncome,
  isBuildingAvailableToCiv,
  isHero,
  isPostImperialConfig,
  isTechAvailableToCiv,
} from './GameData';
import { generateMap, type SpawnLocation } from './MapGenerator';
import { Pathfinder } from './Pathfinding';
import { type Frontage, formationTargets, navigationRadius } from './Formation';
import { hourAt, nightAt, sightAtNight } from './DayCycle';
import { placeDiscoveries, updateDiscoveries } from './Discoveries';
import { flyLeap, kickOnCommand, moveSteed, slide, toggleSaddle } from './Hero';
import { MAX_QUEUED, canTakeOrderNow, commandFor, commandUnitIds, isUnitCommand, replacesPlan } from './OrderQueue';
import { canScout, updateScouting } from './Scouting';
import { getUnitAbilityDef, isAbilityActive, isInspired, isStunned } from './Tactics';
import { detectGateOrientation } from './WallPlacement';
import {
  ProductionSystem,
  getEffectiveBuildingCost,
  getEffectiveBuildingType,
  getEffectiveUnitType,
  resolveBuildingStats,
  resolveUnitStats,
} from './ProductionSystem';

const RELIC_GOLD_PER_SEC = 0.5;
const VICTORY_COUNTDOWN_TICKS = 200 * SIM_TICKS_PER_SECOND; // 200 seconds
const UNDER_ATTACK_ALERT_COOLDOWN_TICKS = 10 * SIM_TICKS_PER_SECOND; // 10 seconds
const TOWN_BELL_RADIUS = 18.0;
const SEPARATION_CELL_SIZE = 2;

const PRODUCTION_BUILDING_TYPES: ReadonlySet<BuildingTypeId> = new Set([
  'town_center',
  'barracks',
  'archery_range',
  'stable',
  'castle',
  'siege_workshop',
  'monastery',
  'karakol',
]);

interface CompactTileData {
  palette: TerrainType[];
  runs: number[];
}

interface SerializedEngineState {
  version: number;
  config: MatchConfig;
  mapWidth: number;
  mapHeight: number;
  tiles?: TileData[];
  tilesCompact?: CompactTileData;
  townBall?: TownBallState | null;
  players: PlayerState[];
  units: UnitEntity[];
  buildings: BuildingEntity[];
  resources: ResourceNodeEntity[];
  projectiles: ProjectileEntity[];
  effects: VisualEffectEvent[];
  alerts: GameAlert[];
  marketPrices: MarketPrices;
  tick: number;
  paused: boolean;
  gameSpeed: number;
  winnerTeam: number | null;
  victoryReason: string | null;
  nextEntityId: number;
  nextEffectId: number;
  nextAlertId: number;
  rngState: number;
  relicGoldAccum: number[];
  passiveIncomeAccum?: ResourceBag[];
  totalRelicsInMatch: number;
  lastUnderAttackTick: number;
  fogOfWar: SerializedFogOfWar;
  aiState: SerializedAIState;
  discoveries?: Discovery[];
}

const DESERIALIZE_TOKEN = Symbol('GameEngine.deserialize');

function encodeCompactTiles(tiles: TileData[]): CompactTileData {
  const palette: TerrainType[] = [];
  const terrainIndex = new Map<TerrainType, number>();
  const runs: number[] = [];
  let prevCode = -1;
  let count = 0;

  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    let idx = terrainIndex.get(t.terrain);
    if (idx === undefined) {
      idx = palette.length;
      palette.push(t.terrain);
      terrainIndex.set(t.terrain, idx);
    }
    const code = (idx << 4) | ((t.elevation & 3) << 2) | (t.variant & 3);
    if (code === prevCode) {
      count++;
    } else {
      if (count > 0) runs.push(prevCode, count);
      prevCode = code;
      count = 1;
    }
  }
  if (count > 0) runs.push(prevCode, count);
  return { palette, runs };
}

function decodeCompactTiles(compact: CompactTileData, expectedLength: number): TileData[] {
  const tiles: TileData[] = new Array(expectedLength);
  const { palette, runs } = compact;
  let write = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const code = runs[i];
    const count = runs[i + 1];
    const terrain = palette[code >> 4] ?? 'grass';
    const elevation = (code >> 2) & 3;
    const variant = code & 3;
    for (let k = 0; k < count && write < expectedLength; k++) {
      tiles[write++] = { terrain, elevation, variant };
    }
  }
  while (write < expectedLength) {
    tiles[write++] = { terrain: 'grass', elevation: 0, variant: 0 };
  }
  return tiles;
}

function getStartingResources(mode: MatchConfig['startingResources']): ResourceBag {
  if (mode === 'high') {
    return { food: 1000, wood: 1000, gold: 800, stone: 600 };
  }
  if (mode === '10k') {
    return { food: 10000, wood: 10000, gold: 10000, stone: 10000 };
  }
  if (mode === 'deathmatch') {
    return { food: 20000, wood: 20000, gold: 10000, stone: 5000 };
  }
  return { food: 200, wood: 200, gold: 100, stone: 200 };
}

function createInitialPlayer(
  id: number,
  name: string,
  civ: CivId,
  colorIndex: number,
  isAI: boolean,
  aiDifficulty: MatchConfig['aiDifficulty'],
  team: number,
  startingResources: ResourceBag,
  maxPopCap: number
): PlayerState {
  return {
    id,
    name,
    civ,
    colorIndex,
    isAI,
    aiDifficulty,
    team,
    age: 0,
    resources: { ...startingResources },
    pop: 0,
    popCap: 0,
    maxPopCap,
    researchedTechs: [],
    researchingTechs: [],
    unitUpgrades: {},
    buildingUpgrades: {},
    autoReseedFarms: false,
    townBellActive: false,
    defeated: false,
    relicsHeld: 0,
    wonderBuiltTick: null,
    relicCountdownStartTick: null,
    stats: {
      unitsTrained: 0,
      unitsLost: 0,
      unitsKilled: 0,
      buildingsBuilt: 0,
      buildingsRazed: 0,
      foodCollected: 0,
      woodCollected: 0,
      goldCollected: 0,
      stoneCollected: 0,
    },
  };
}

export class GameEngine implements IGameEngine {
  readonly config: MatchConfig;
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly tiles: TileData[];
  readonly players: PlayerState[];
  readonly units = new Map<number, UnitEntity>();
  readonly buildings = new Map<number, BuildingEntity>();
  readonly resources = new Map<number, ResourceNodeEntity>();
  readonly relicNodes = new Set<ResourceNodeEntity>();
  readonly sheepNodes = new Set<ResourceNodeEntity>();
  readonly boarNodes = new Set<ResourceNodeEntity>();
  readonly npcUnits = new Set<UnitEntity>();
  readonly defensiveBuildings = new Set<BuildingEntity>();
  readonly dropOffBuildings = new Set<BuildingEntity>();
  resourceVersion = 0;
  readonly projectiles = new Map<number, ProjectileEntity>();
  readonly effects: VisualEffectEvent[] = [];
  readonly alerts: GameAlert[] = [];
  readonly humanPlayerId = 0;

  readonly pathfinder: Pathfinder;
  readonly fogOfWar: FogOfWar;
  readonly rng: SeededRNG;
  readonly marketPrices: MarketPrices = { food: 100, wood: 100, stone: 130 };

  tick = 0;
  paused = false;
  gameSpeed = 1.0;
  winnerTeam: number | null = null;
  victoryReason: string | null = null;
  directControlUnitId: number | null = null;

  private readonly combatSystem = new CombatSystem();
  private readonly economySystem = new EconomySystem();
  private readonly productionSystem = new ProductionSystem();
  private readonly aiController = new AIController();
  private readonly npcSystem = new NpcSystem();
  townBall: TownBallState | null = null;

  private readonly soundQueue: SoundEvent[] = [];
  private readonly relicGoldAccum: number[] = [0, 0];
  private readonly passiveIncomeAccum: ResourceBag[] = [
    { food: 0, wood: 0, gold: 0, stone: 0 },
    { food: 0, wood: 0, gold: 0, stone: 0 },
  ];
  private nextEntityId = 1;
  private nextEffectId = 1;
  private nextAlertId = 1;
  totalRelicsInMatch = 0;
  readonly discoveries: Discovery[] = [];
  private lastUnderAttackTick = -1000;

  // Flat zero-allocation spatial grid reused every tick for O(N) separation steering & combat queries
  private readonly spatialGridW: number;
  private readonly spatialGridH: number;
  private readonly spatialHead: Int32Array;
  private spatialUsedCells = new Int32Array(256);
  private spatialUsedCount = 0;
  private spatialNext = new Int32Array(256);
  private spatialX = new Float32Array(256);
  private spatialY = new Float32Array(256);
  private spatialR = new Float32Array(256);
  private spatialWorking = new Uint8Array(256);
  private readonly spatialUnits: UnitEntity[] = [];
  private spatialGridTick = -1;
  // O(1) tile -> buildingId lookup (includes farms) + 8x8 static resource buckets
  private readonly buildingGrid: Int32Array;
  private readonly resBucketShift = 3;
  private readonly resBucketW: number;
  private readonly resBucketH: number;
  private readonly resBuckets: ResourceNodeEntity[][];
  private pathBudgetRemaining = 48000;
  private inExplicitCommand = false;
  private readonly lastPathAttempt = new Map<number, { tick: number; gx: number; gy: number; short: boolean }>();
  private readonly gates = new Set<BuildingEntity>();
  /** The town plan brings its own ground. */
  private layingTown = false;
  private readonly visionSourcesBuf: VisionSource[] = [];

  constructor(config: MatchConfig, internalState?: { token: symbol; data: SerializedEngineState }) {
    if (internalState && internalState.token === DESERIALIZE_TOKEN) {
      const d = internalState.data;
      this.config = structuredClone(d.config);
      this.mapWidth = d.mapWidth;
      this.mapHeight = d.mapHeight;
      this.spatialGridW = Math.ceil(this.mapWidth / SEPARATION_CELL_SIZE);
      this.spatialGridH = Math.ceil(this.mapHeight / SEPARATION_CELL_SIZE);
      this.spatialHead = new Int32Array(this.spatialGridW * this.spatialGridH);
      this.spatialHead.fill(-1);
      this.buildingGrid = new Int32Array(this.mapWidth * this.mapHeight);
      this.resBucketW = Math.max(1, Math.ceil(this.mapWidth / (1 << this.resBucketShift)));
      this.resBucketH = Math.max(1, Math.ceil(this.mapHeight / (1 << this.resBucketShift)));
      this.resBuckets = Array.from({ length: this.resBucketW * this.resBucketH }, () => []);
      this.tiles = d.tilesCompact
        ? decodeCompactTiles(d.tilesCompact, this.mapWidth * this.mapHeight)
        : (d.tiles ?? []).map((t) => ({ ...t }));
      this.townBall = d.townBall ? { ...d.townBall } : null;
      this.players = d.players.map((p) => structuredClone(p));
      this.pathfinder = new Pathfinder(this.mapWidth, this.mapHeight);
      this.fogOfWar = FogOfWar.fromSerialized(d.fogOfWar);
      this.rng = new SeededRNG(this.config.seed);
      this.rng.setState(d.rngState);

      this.marketPrices = { ...d.marketPrices };
      this.tick = d.tick;
      this.paused = d.paused;
      this.gameSpeed = d.gameSpeed;
      this.winnerTeam = d.winnerTeam;
      this.victoryReason = d.victoryReason;
      this.nextEntityId = d.nextEntityId;
      this.nextEffectId = d.nextEffectId;
      this.nextAlertId = d.nextAlertId;
      this.totalRelicsInMatch = d.totalRelicsInMatch;
      this.lastUnderAttackTick = d.lastUnderAttackTick;
      this.relicGoldAccum = [...d.relicGoldAccum];
      this.passiveIncomeAccum = d.passiveIncomeAccum
        ? d.passiveIncomeAccum.map((bag) => ({ ...bag }))
        : this.players.map(() => ({ food: 0, wood: 0, gold: 0, stone: 0 }));

      for (const r of d.resources) {
        this.registerResourceNode(structuredClone(r));
      }
      for (const b of d.buildings) {
        const cloned = structuredClone(b);
        cloned.sizeY ??= cloned.size;
        this.buildings.set(cloned.id, cloned);
        this.registerBuildingTracking(cloned);
      }
      for (const u of d.units) {
        const cloned = structuredClone(u);
        this.units.set(cloned.id, cloned);
        if (cloned.npc) this.npcUnits.add(cloned);
      }
      for (const p of d.projectiles) {
        this.projectiles.set(p.id, structuredClone(p));
      }
      for (const e of d.effects) {
        this.effects.push({ ...e });
      }
      for (const a of d.alerts) {
        this.alerts.push({ ...a });
      }

      for (const f of d.discoveries ?? []) this.discoveries.push({ ...f });
      this.aiController.deserialize(d.aiState);
      this.rebuildPathfinderGrid();
      return;
    }

    this.config = { ...config };
    this.rng = new SeededRNG((config.seed ^ 0x9e3779b9) >>> 0);

    const generated = generateMap(config);
    this.mapWidth = generated.width;
    this.mapHeight = generated.height;
    this.spatialGridW = Math.ceil(this.mapWidth / SEPARATION_CELL_SIZE);
    this.spatialGridH = Math.ceil(this.mapHeight / SEPARATION_CELL_SIZE);
    this.spatialHead = new Int32Array(this.spatialGridW * this.spatialGridH);
    this.spatialHead.fill(-1);
    this.buildingGrid = new Int32Array(this.mapWidth * this.mapHeight);
    this.resBucketW = Math.max(1, Math.ceil(this.mapWidth / (1 << this.resBucketShift)));
    this.resBucketH = Math.max(1, Math.ceil(this.mapHeight / (1 << this.resBucketShift)));
    this.resBuckets = Array.from({ length: this.resBucketW * this.resBucketH }, () => []);
    this.tiles = generated.tiles;
    this.pathfinder = new Pathfinder(this.mapWidth, this.mapHeight);
    this.fogOfWar = new FogOfWar(this.mapWidth, this.mapHeight, [0, 1]);

    // Mark impassable water tiles
    for (let y = 0; y < this.mapHeight; y++) {
      for (let x = 0; x < this.mapWidth; x++) {
        if (this.tiles[y * this.mapWidth + x].terrain === 'deep_water') {
          this.pathfinder.setBlocked(x, y, 1);
        }
      }
    }

    // Populate map resources and advance nextEntityId past all generated resource IDs
    let maxResId = 0;
    for (const node of generated.initialResources) {
      this.registerResourceNode(node);
      if (node.id > maxResId) maxResId = node.id;
      if (RESOURCE_NODE_DATA[node.type].blocksMovement) {
        this.pathfinder.setBlocked(node.tileX, node.tileY, 1);
      }
      if (node.type === 'relic') {
        this.totalRelicsInMatch++;
      }
    }
    this.nextEntityId = maxResId + 1;

    // Create Human (Player 0) and AI (Player 1)
    const startRes = getStartingResources(config.startingResources);
    const maxPop = Math.max(25, config.maxPop);
    const diffLabel =
      config.aiDifficulty.charAt(0).toUpperCase() + config.aiDifficulty.slice(1);

    this.players = [
      createInitialPlayer(
        0,
        `You (${CIVS[config.playerCiv].name})`,
        config.playerCiv,
        config.playerColor,
        false,
        config.aiDifficulty,
        0,
        startRes,
        maxPop
      ),
      createInitialPlayer(
        1,
        `${CIVS[config.aiCiv].name} AI (${diffLabel})`,
        config.aiCiv,
        config.aiColor,
        true,
        config.aiDifficulty,
        1,
        startRes,
        maxPop
      ),
    ];
    this.relicGoldAccum = this.players.map(() => 0);
    this.passiveIncomeAccum = this.players.map(() => ({ food: 0, wood: 0, gold: 0, stone: 0 }));

    // Spawn starting Town Center, workers, and scout (or an established Anatolian mahalle for Türkiye,
    // plus a comparable rival Post-Imperial city with zero starting soldiers in Turkish Post-Imperial battles)
    const townBattle = isTurkishPostImperialBattle(config);
    for (const spawn of generated.spawns) {
      const player = this.players[spawn.playerId];
      if (!player) continue;

      const tc = this.createBuildingEntity(
        player.id,
        'town_center',
        spawn.tcTileX,
        spawn.tcTileY,
        true
      );

      if (player.civ === 'turkiye') {
        this.setupTurkishTownStart(spawn, player, tc, townBattle);
      } else if (townBattle) {
        this.setupRivalPostImperialTown(spawn, player, tc);
      } else {
        // Spawn 3 villagers around the TC
        const vilOffsets: Array<[number, number]> = [
          [tc.tileX + 1.2, tc.tileY + tc.sizeY + 0.8],
          [tc.tileX + 2.8, tc.tileY + tc.sizeY + 0.8],
          [tc.tileX - 0.8, tc.tileY + 2.0],
        ];
        for (const [vx, vy] of vilOffsets) {
          const safe = this.findSafeSpawnNear(vx, vy);
          this.spawnUnit(player.id, 'villager', safe.x, safe.y);
        }

        // Spawn 1 Scout Cavalry nearby
        const scoutSafe = this.findSafeSpawnNear(tc.tileX + tc.size + 1.2, tc.tileY + 2.0);
        this.spawnUnit(player.id, 'scout_cavalry', scoutSafe.x, scoutSafe.y);
      }

      this.recalculatePlayerPop(player.id);
    }

    // Apply startingAge, Post-Imperial (All Unlocked), or Imperial Siege preset right after initial map & TC spawn
    const postImperial = isPostImperialConfig(config);
    if (config.preset === 'imperial_siege') {
      this.setupImperialSiegePreset(generated.spawns);
      if (postImperial) {
        for (const player of this.players) {
          this.applyPostImperialUnlocks(player);
        }
      }
    } else if (postImperial) {
      for (const player of this.players) {
        this.applyPostImperialUnlocks(player);
      }
    } else {
      const startAge: AgeId = config.startingAge ?? 0;
      if (startAge > 0) {
        for (const player of this.players) {
          player.age = startAge;
          if (startAge >= 1) this.applyPreResearchedTech(player, 'feudal_age');
          if (startAge >= 2) this.applyPreResearchedTech(player, 'castle_age');
          if (startAge >= 3) {
            this.applyPreResearchedTech(player, 'imperial_age');
            this.applyPreResearchedTech(player, 'chemistry');
          }
          this.refreshPlayerEntityStats(player.id);
        }
      }
    }

    const humanCiv = this.players[this.humanPlayerId]?.civ;
    if ((config.hero || config.tokatci) && humanCiv !== 'turkiye' && !townBattle) {
      this.welcomeHeroes(generated.spawns, config);
    }

    if (config.discoveries) {
      const homes = generated.spawns.map(s => ({ x: s.tcTileX + 2, y: s.tcTileY + 2 }));
      this.discoveries.push(...placeDiscoveries(config, this.tiles, this.mapWidth, this.mapHeight, homes,
        (x, y) => !this.pathfinder.isPassable(x, y, true)));
    }

    // Initial Fog of War pass so tile visibility is immediately valid at tick 0
    this.updateFogOfWar();
  }

  /** Start near the Town Center or at the head of the army by the castle. */
  private welcomeHeroes(spawns: SpawnLocation[], config: MatchConfig): void {
    const home = spawns.find((s) => s.playerId === this.humanPlayerId);
    if (!home) return;
    let x = home.tcTileX + 5.2, y = home.tcTileY + 4.4, facing = 0.4;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== this.humanPlayerId || b.type !== 'castle') continue;
      facing = Math.atan2(this.mapHeight * 0.5 - b.tileY - 2, this.mapWidth * 0.5 - b.tileX - 2);
      x = b.tileX + 2 + Math.cos(facing) * 7.4;
      y = b.tileY + 2 + Math.sin(facing) * 7.4;
    }
    const welcome = (type: UnitTypeId, offset: number) => {
      const spot = this.findSafeSpawnNear(x - Math.sin(facing) * offset, y + Math.cos(facing) * offset);
      const hero = this.spawnUnit(this.humanPlayerId, type, spot.x, spot.y);
      if (!hero) return;
      hero.facing = facing;
      this.addAlert(`${UNITS[type].name} has joined your army.`, 'info', hero.x, hero.y);
    };
    if (config.hero) welcome(HERO, 0);
    if (config.tokatci) welcome('tokatci', config.hero ? 1.65 : 0);
  }

  private applyPostImperialUnlocks(player: PlayerState): void {
    player.age = 3;
    for (const techId of Object.keys(TECHS) as TechId[]) {
      this.applyPreResearchedTech(player, techId, true);
    }
    this.refreshPlayerEntityStats(player.id);
  }

  private applyPreResearchedTech(
    player: PlayerState,
    techId: TechId,
    allTechs = false
  ): void {
    const tech = TECHS[techId];
    if (!tech || !isTechAvailableToCiv(player.civ, techId, allTechs)) return;
    if (!player.researchedTechs.includes(techId)) {
      player.researchedTechs.push(techId);
    }
    if (tech.advancesToAge !== undefined && tech.advancesToAge > player.age) {
      player.age = tech.advancesToAge;
    }
    if (tech.upgradesUnitFrom && tech.upgradesUnitTo) {
      const fromType = tech.upgradesUnitFrom;
      const toType = tech.upgradesUnitTo;
      const baseType = getBaseUnitType(fromType);
      player.unitUpgrades[baseType] = toType;
      player.unitUpgrades[fromType] = toType;
    }
    if (tech.upgradesBuildingFrom && tech.upgradesBuildingTo) {
      const fromType = tech.upgradesBuildingFrom;
      const toType = tech.upgradesBuildingTo;
      const baseType = getBaseBuildingType(fromType);
      player.buildingUpgrades[baseType] = toType;
      player.buildingUpgrades[fromType] = toType;
    }
  }

  private refreshPlayerEntityStats(playerId: number): void {
    const player = this.players[playerId];
    if (!player) return;

    for (const u of this.units.values()) {
      const factionId = u.npc ? u.npc.factionId : u.ownerId;
      if (factionId !== playerId) continue;
      if (!u.npc) {
        const effective = getEffectiveUnitType(player, u.type);
        u.type = effective;
      }
      const stats = resolveUnitStats(player, u.type);
      u.maxHp = stats.hp;
      u.hp = stats.hp;
    }

    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId) continue;
      const effective = getEffectiveBuildingType(player, b.type);
      b.type = effective;
      const stats = resolveBuildingStats(player, effective);
      b.maxHp = stats.hp;
      if (b.constructed) {
        b.hp = stats.hp;
      }
    }
  }

  private clearResourcesInRect(
    tileX: number,
    tileY: number,
    width: number,
    height: number
  ): void {
    const toRemove: ResourceNodeEntity[] = [];
    const bx0 = Math.max(0, tileX >> this.resBucketShift);
    const bx1 = Math.min(this.resBucketW - 1, (tileX + width - 1) >> this.resBucketShift);
    const by0 = Math.max(0, tileY >> this.resBucketShift);
    const by1 = Math.min(this.resBucketH - 1, (tileY + height - 1) >> this.resBucketShift);
    for (let by = by0; by <= by1; by++) {
      const row = by * this.resBucketW;
      for (let bx = bx0; bx <= bx1; bx++) {
        const bucket = this.resBuckets[row + bx];
        for (let i = 0; i < bucket.length; i++) {
          const r = bucket[i];
          if (
            !r.depleted &&
            r.tileX >= tileX &&
            r.tileX < tileX + width &&
            r.tileY >= tileY &&
            r.tileY < tileY + height
          ) {
            toRemove.push(r);
          }
        }
      }
    }
    for (const r of this.sheepNodes) {
      if (!r.depleted && r.tileX >= tileX && r.tileX < tileX + width && r.tileY >= tileY && r.tileY < tileY + height) {
        toRemove.push(r);
      }
    }
    for (const r of this.boarNodes) {
      if (!r.depleted && r.tileX >= tileX && r.tileX < tileX + width && r.tileY >= tileY && r.tileY < tileY + height) {
        toRemove.push(r);
      }
    }
    for (let i = 0; i < toRemove.length; i++) {
      const r = toRemove[i];
      this.removeResourceNode(r);
      if (RESOURCE_NODE_DATA[r.type].blocksMovement) {
        this.pathfinder.setBlocked(r.tileX, r.tileY, 0);
      }
    }
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) {
        const t = this.getTile(tileX + dx, tileY + dy);
        if (t && t.terrain === 'forest_floor') {
          t.terrain = 'grass';
        }
      }
    }
  }

  private canPlaceFortressFootprint(
    tileX: number,
    tileY: number,
    size: number,
    padding: number,
    allowResourceClear: boolean,
    sizeY = size
  ): boolean {
    if (
      tileX < 2 ||
      tileY < 2 ||
      tileX + size > this.mapWidth - 2 ||
      tileY + sizeY > this.mapHeight - 2
    ) {
      return false;
    }

    for (let dy = 0; dy < sizeY; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const tx = tileX + dx;
        const ty = tileY + dy;
        const tile = this.tiles[ty * this.mapWidth + tx];
        if (tile.terrain === 'deep_water' || tile.terrain === 'shallow_water') {
          return false;
        }
        if (!allowResourceClear && this.pathfinder.getBlocked(tx, ty) !== 0) {
          return false;
        }
      }
    }

    // Never overlap existing buildings (plus optional walkway padding) — O(size^2) grid check
    if (this.hasBuildingInRect(tileX, tileY, size, sizeY, padding)) {
      return false;
    }

    // Never bury Relics (tracked set of ~5 items)
    for (const r of this.relicNodes) {
      if (r.depleted) continue;
      if (
        r.tileX >= tileX &&
        r.tileX < tileX + size &&
        r.tileY >= tileY &&
        r.tileY < tileY + sizeY
      ) {
        return false;
      }
    }

    return true;
  }

  private placeFortressBuilding(
    playerId: number,
    buildingType: BuildingTypeId,
    prefCenterX: number,
    prefCenterY: number,
    maxSearchRadius = 10
  ): BuildingEntity | null {
    const def = BUILDINGS[buildingType];
    const { w: size, h: sizeY } = plotOf(buildingType, this.players[playerId]?.civ, def.size);
    const baseTx = Math.round(prefCenterX - size * 0.5);
    const baseTy = Math.round(prefCenterY - sizeY * 0.5);

    const search = (
      maxR: number,
      padding: number,
      allowClear: boolean
    ): { tx: number; ty: number } | null => {
      for (let r = 0; r <= maxR; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (r > 0 && Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
            const tx = baseTx + dx;
            const ty = baseTy + dy;
            if (this.canPlaceFortressFootprint(tx, ty, size, padding, allowClear, sizeY)) {
              return { tx, ty };
            }
          }
        }
      }
      return null;
    };

    // Prefer nearby open ground first, then clear blocking resources right on the desired spot
    const chosen =
      search(2, 1, false) ??
      search(4, 1, true) ??
      search(maxSearchRadius, 1, true) ??
      search(maxSearchRadius + 10, 0, true);

    if (!chosen) return null;

    this.clearResourcesInRect(chosen.tx, chosen.ty, size, sizeY);
    const bldg = this.createBuildingEntity(playerId, buildingType, chosen.tx, chosen.ty, true);
    if (!def.isFarm) {
      this.nudgeUnitsOutOfRect(chosen.tx, chosen.ty, size, sizeY);
    }
    return bldg;
  }

  /** Paints a tile with modern Anatolian urban/rural surface (preserving water and farms). */
  private paintUrbanTile(tx: number, ty: number, terrain: TerrainType): void {
    const t = this.getTile(tx, ty);
    if (!t || t.terrain === 'shallow_water' || t.terrain === 'deep_water' || t.terrain === 'farm_soil') {
      return;
    }
    if (terrain === 'parke_tasi' && t.terrain === 'asphalt') return;
    t.terrain = terrain;
  }

  /** Automatically paves parke taşı sidewalk around any Türkiye building and links nearby asphalt streets. */
  private urbanizeAroundTurkishBuilding(bldg: BuildingEntity): void {
    const pad = bldg.size >= 2 ? 1 : 0;
    for (let dy = -pad; dy < bldg.sizeY + pad; dy++) {
      for (let dx = -pad; dx < bldg.size + pad; dx++) {
        const tx = bldg.tileX + dx;
        const ty = bldg.tileY + dy;
        const insideFootprint = dx >= 0 && dx < bldg.size && dy >= 0 && dy < bldg.sizeY;
        const existing = this.getTile(tx, ty);
        // Never overwrite an existing asphalt avenue, meydan square, sports pitch, or railway bed
        if (
          existing &&
          (existing.terrain === 'asphalt' ||
            existing.terrain === 'rail_bed' ||
            existing.terrain === 'turf_pitch' ||
            existing.terrain === 'concrete_yard' ||
            existing.terrain === 'meydan_tasi')
        ) {
          continue;
        }
        if (!insideFootprint && existing?.terrain === 'asphalt') continue;
        this.paintUrbanTile(tx, ty, 'parke_tasi');
      }
    }

    if (bldg.size < 2 || bldg.type === 'gate') return;

    // Check if an asphalt street exists nearby and extend a 2-tile asphalt corridor cleanly along one edge
    const isBlockedByBuilding = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < this.mapWidth && y < this.mapHeight && this.buildingGrid[y * this.mapWidth + x] !== 0;

    const canPaveAsphalt = (x: number, y: number): boolean => {
      const t = this.getTile(x, y);
      if (!t || t.terrain === 'shallow_water' || t.terrain === 'deep_water' || t.terrain === 'farm_soil') return false;
      return !isBlockedByBuilding(x, y);
    };

    // Prefer fronting the south edge (y = tileY + size) or east edge (x = tileX + size)
    const southY = bldg.tileY + bldg.sizeY;
    let hasNearbyAsphalt = false;
    let nearX = -1;
    let nearY = -1;
    let bestD = 11;
    const cx = bldg.tileX + bldg.size * 0.5;
    const cy = bldg.tileY + bldg.sizeY * 0.5;
    for (let y = Math.max(2, bldg.tileY - 10); y <= Math.min(this.mapHeight - 3, bldg.tileY + bldg.sizeY + 10); y++) {
      for (let x = Math.max(2, bldg.tileX - 10); x <= Math.min(this.mapWidth - 3, bldg.tileX + bldg.size + 10); x++) {
        if (this.tiles[y * this.mapWidth + x].terrain !== 'asphalt') continue;
        const d = Math.hypot(x - cx, y - cy);
        if (d < bestD) {
          bestD = d;
          nearX = x;
          nearY = y;
          hasNearbyAsphalt = true;
        }
      }
    }

    if (!hasNearbyAsphalt || bestD <= Math.max(bldg.size, bldg.sizeY) * 0.65 + 1.5) return;

    // Paint a clean orthogonal asphalt connector from the front sidewalk toward the nearest asphalt street
    const startX = Math.floor(cx);
    const startY = canPaveAsphalt(startX, southY) ? southY : bldg.tileY - 1;
    const stepX = nearX >= startX ? 1 : -1;
    const stepY = nearY >= startY ? 1 : -1;
    let curX = startX;
    let curY = startY;
    for (let guard = 0; guard < 18 && curX !== nearX; guard++) {
      if (canPaveAsphalt(curX, curY)) this.paintUrbanTile(curX, curY, 'asphalt');
      if (canPaveAsphalt(curX, curY + 1)) this.paintUrbanTile(curX, curY + 1, 'asphalt');
      if (canPaveAsphalt(curX, curY - 1)) this.paintUrbanTile(curX, curY - 1, 'parke_tasi');
      if (canPaveAsphalt(curX, curY + 2)) this.paintUrbanTile(curX, curY + 2, 'parke_tasi');
      curX += stepX;
    }
    for (let guard = 0; guard < 18 && curY !== nearY; guard++) {
      if (canPaveAsphalt(curX, curY)) this.paintUrbanTile(curX, curY, 'asphalt');
      if (canPaveAsphalt(curX + 1, curY)) this.paintUrbanTile(curX + 1, curY, 'asphalt');
      if (canPaveAsphalt(curX - 1, curY)) this.paintUrbanTile(curX - 1, curY, 'parke_tasi');
      if (canPaveAsphalt(curX + 2, curY)) this.paintUrbanTile(curX + 2, curY, 'parke_tasi');
      curY += stepY;
    }
  }

  /** Lays out the district town around its town hall: streets, square, about fifty
   * buildings and the fields beyond, all from one plan measured in tiles. */
  private setupTurkishTownStart(
    spawn: SpawnLocation,
    player: PlayerState,
    tc: BuildingEntity,
    townBattle = false
  ): void {
    const W = this.mapWidth, H = this.mapHeight;
    const [, hallX, hallY, hallOffX, hallOffY] = TOWN_PLAN.hall;
    const ox = tc.tileX - hallX, oy = tc.tileY - hallY, N = TOWN_PLAN.size;
    const canClaimMainTown =
      !this.config.townOrigin &&
      (player.id === this.humanPlayerId || townBattle) &&
      ox >= 1 &&
      oy >= 1 &&
      ox + N <= W - 1 &&
      oy + N <= H - 1;
    if (!canClaimMainTown) {
      this.setupTurkishOutpost(player, tc, townBattle);
      return;
    }
    this.config.townOrigin = { x: ox, y: oy };
    tc.offX = hallOffX;
    tc.offY = hallOffY;

    // Bare, level ground first.
    this.clearResourcesInRect(ox, oy, N, N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const t = this.tiles[(oy + y) * W + ox + x];
        t.terrain = TOWN_PLAN.terrain(x, y);
        t.elevation = 0;
      }
    }
    // The avenue and the cross street run on to the edges of the map (without overwriting buildings or deep water).
    const isOccupiedByOtherBuilding = (x: number, y: number): boolean => {
      for (const b of this.buildings.values()) {
        if (x >= b.tileX - 1 && x < b.tileX + b.size + 1 && y >= b.tileY - 1 && y < b.tileY + b.sizeY + 1) {
          return true;
        }
      }
      return false;
    };
    // Index non-relic resources by tile once so edge-to-edge road/rail/stream paving stays O(1) per tile
    const resAtTile = new Map<number, number[]>();
    for (const r of this.resources.values()) {
      if (r.depleted || r.type === 'relic') continue;
      const key = r.tileY * W + r.tileX;
      const list = resAtTile.get(key);
      if (list) list.push(r.id);
      else resAtTile.set(key, [r.id]);
    }
    const clearTileResourceFast = (x: number, y: number): void => {
      const key = y * W + x;
      const ids = resAtTile.get(key);
      if (!ids) return;
      resAtTile.delete(key);
      for (const id of ids) {
        const r = this.resources.get(id);
        if (!r) continue;
        this.removeResourceNode(r);
        if (RESOURCE_NODE_DATA[r.type].blocksMovement) {
          this.pathfinder.setBlocked(r.tileX, r.tileY, 0);
        }
      }
    };
    const pave = (x: number, y: number, terrain: TerrainType) => {
      const t = this.getTile(x, y);
      if (!t || t.terrain === 'deep_water') return;
      if (townBattle && isOccupiedByOtherBuilding(x, y)) return;
      clearTileResourceFast(x, y);
      t.terrain = terrain;
      t.elevation = 0;
    };
    for (const [across, first, wide, from, to] of [
      [false, 76, 4, 0, ox], [false, 76, 4, ox + N, W], [true, 81, 3, 0, oy], [true, 81, 3, oy + N, H], [true, 105, 3, 0, oy], [true, 105, 3, oy + N, H],
    ] as const) {
      for (let a = from; a < to; a++) {
        for (let k = -1; k <= wide; k++) {
          const terrain = k < 0 || k === wide ? 'dirt' : 'asphalt';
          if (across) pave(ox + first + k, a, terrain);
          else pave(a, oy + first + k, terrain);
        }
      }
    }
    for (let x = 0; x < W; x++) if (x < ox || x >= ox + N) for (const y of [14, 15, 16, 17]) pave(x, oy + y, 'rail_bed');
    // So does the stream, winding a little.
    const [spring, mouth] = TOWN_PLAN.streamEnds;
    for (let k = 0; ox + N + k < W || oy + N + k < H; k++) {
      const bend = Math.round(Math.sin(k * 0.17) * 1.6);
      for (let w = -1; w <= 1; w++) {
        pave(ox + N + k, oy + spring + w + bend - Math.round(Math.min(k, 12) * 0.4), 'shallow_water');
        pave(ox + mouth + w + bend + Math.round(Math.min(k, 12) * 0.3), oy + N + k, 'shallow_water');
      }
    }

    this.layingTown = true;
    for (const [skin, x, y, offX, offY] of TOWN_PLAN.buildings) {
      if (skin === 'belediye') continue;
      const type = TOWN_SKINS[skin]!.type;
      this.createBuildingEntity(player.id, type, ox + x, oy + y, true, undefined, { skin, offX, offY });
    }
    this.layingTown = false;
    this.blockTownWalls();

    // Woods, ore and berries in the open corners of the plan.
    for (const [type, x, y] of TOWN_PLAN.nodes) this.addTownResource(type as ResourceNodeType, ox + x, oy + y);

    // Six workers on the square. In peaceful Şehir İnşası one piyade stands guard;
    // in Post-Imperial battles neither civilization starts with soldiers.
    const square: Array<[number, number]> = [[63.5, 71.6], [65.3, 72.4], [71.2, 72.2], [72.6, 70.6], [61.6, 65.4], [74.2, 66.2]];
    for (const [x, y] of square) {
      const safe = this.findSafeSpawnNear(ox + x, oy + y);
      this.spawnUnit(player.id, 'villager', safe.x, safe.y);
    }
    if (!townBattle) {
      const guard = this.findSafeSpawnNear(ox + 57.4, oy + 65.2);
      this.spawnUnit(player.id, 'piyade', guard.x, guard.y);
    }

    // Living, uncontrollable townsfolk NPCs who stroll, browse, play, flee danger, and can be killed
    spawnTurkishTownNpcs(this, player.id, ox, oy);

    this.fogOfWar.revealCircle(player.id, ox + N / 2, oy + N / 2, Math.ceil(N * 0.74));
    if (player.id === this.humanPlayerId) {
      this.addAlert(
        townBattle
          ? 'Post-Imperial savaş başladı: Şehir ve sivil halk hazır, iki taraf da askersiz başlıyor. Karakol kurup savunmayı hazırlayın!'
          : 'Baretli, turuncu yelekli vatandaşlar emrinizde. Sokaktaki halk kendi işine bakar.',
        'info'
      );
      this.addAlert('F2 ile sokağa inin. İşçiyle içeri girmek için onu seçip bir dükkâna, eve veya sahaya sağ tıklayın.', 'info');
    }
    void spawn;
  }

  private addTownResource(type: ResourceNodeType, tileX: number, tileY: number): void {
    const data = RESOURCE_NODE_DATA[type];
    const amount = type === 'gold_mine' ? 800 : type === 'stone_mine' ? 350 : type === 'berry_bush' ? 125 : 100;
    const node: ResourceNodeEntity = {
      kind: 'resource', id: this.allocateId(), type, resourceType: data.resourceType,
      x: tileX + 0.5, y: tileY + 0.5, tileX, tileY, amount, maxAmount: amount, ownerId: -1, depleted: false,
      variant: this.rng.int(0, 3),
    };
    this.registerResourceNode(node);
    if (data.blocksMovement) this.pathfinder.setBlocked(tileX, tileY, 1);
  }

  /** A few streets for a computer player, or where the plan has no room. */
  private setupTurkishOutpost(player: PlayerState, tc: BuildingEntity, townBattle = false): void {
    const cx = tc.tileX + tc.size / 2, cy = tc.tileY + tc.sizeY / 2;
    const plots: Array<[BuildingTypeId, number, number]> = townBattle
      ? [
          ['meydan_havuzu', 7, 3], ['saat_kulesi', 12, 2], ['hukumet_konagi', 0, -13],
          ['pazar_yeri', 14, -10], ['mahalle_camii', -12, 12], ['ilkokul', -16, -12],
          ['tmo_silo', -18, 2], ['sanayi_atolyesi', 17, 6], ['is_merkezi', 16, -20],
          ['cay_bahcesi', 8, 12], ['su_deposu', -10, -21], ['insaat_binasi', 2, -22],
          ['apartman_orta', -9, -2], ['apartman_carsi', -9, 6], ['esnaf_dukkani', 9, -5],
          ['apartman_orta', 18, 15], ['apartman_carsi', 2, 18], ['apartman_eski', -4, 18],
          ['konak_ev', 14, 1], ['konak_ev', 14, 11], ['konak_ev', -17, -4],
          ['mustakil_ev', 22, -4], ['mustakil_ev', 22, 2], ['mustakil_ev', 22, 10],
          ['mustakil_ev', -18, 13], ['mustakil_ev', -12, 21], ['mustakil_ev', 8, 21],
        ]
      : [
          ['meydan_havuzu', 7, 3], ['apartman_orta', -8, -2], ['apartman_carsi', -8, 5], ['esnaf_dukkani', 9, -6],
          ['konak_ev', 14, 3], ['mustakil_ev', 14, 8], ['mahalle_camii', -1, 13], ['mustakil_ev', 6, 14],
        ];
    for (const [type, dx, dy] of plots) this.placeFortressBuilding(player.id, type, cx + dx, cy + dy, 12);
    for (let i = 0; i < 6; i++) {
      const safe = this.findSafeSpawnNear(tc.tileX + tc.size + 1.5, tc.tileY + 1 + i * 1.6);
      this.spawnUnit(player.id, 'villager', safe.x, safe.y);
    }
    if (!townBattle) {
      const guard = this.findSafeSpawnNear(tc.tileX + tc.size + 2.5, tc.tileY + 4);
      this.spawnUnit(player.id, 'piyade', guard.x, guard.y);
    }
    if (townBattle) {
      spawnCityTownsfolkNpcs(this, player.id, cx, cy, 26, 10);
    }
    this.fogOfWar.revealCircle(player.id, cx, cy, townBattle ? 36 : 24);
  }

  /** Builds a comparable established Post-Imperial medieval city for the rival civilization
   * in Turkish Post-Imperial battles: grand civic/economic/military district, farms, houses,
   * workers, living medieval townsfolk NPCs, and zero starting soldiers. */
  private setupRivalPostImperialTown(
    spawn: SpawnLocation,
    player: PlayerState,
    tc: BuildingEntity
  ): void {
    const tcCx = tc.tileX + tc.size * 0.5;
    const tcCy = tc.tileY + tc.sizeY * 0.5;
    const rawDx = this.mapWidth * 0.5 - tcCx;
    const rawDy = this.mapHeight * 0.5 - tcCy;
    const dLen = Math.max(1, Math.hypot(rawDx, rawDy));
    const dirX = rawDx / dLen;
    const dirY = rawDy / dLen;
    const perpX = -dirY;
    const perpY = dirX;

    const placeRel = (
      type: BuildingTypeId,
      along: number,
      across: number,
      searchR = 10
    ): BuildingEntity | null =>
      this.placeFortressBuilding(
        player.id,
        type,
        tcCx + dirX * along + perpX * across,
        tcCy + dirY * along + perpY * across,
        searchR
      );

    // 1. Civic Heart & Landmarks around the main town square (wide 3-5 tile avenues)
    const market = placeRel('market', -4, -10, 10);
    placeRel('monastery', -4, 10, 10);
    placeRel('university', 5, -10, 10);
    placeRel('blacksmith', 5, 10, 10);

    // 2. Frontier Citadel & Watchtowers (no starting garrison or soldiers)
    placeRel('castle', 14, 0, 10);
    placeRel('keep', 21, -8, 10);
    placeRel('keep', 21, 8, 10);

    // 3. Military Guild Quarter (empty at start — ready to train Post-Imperial armies)
    placeRel('barracks', 11, -13, 10);
    placeRel('archery_range', 11, 13, 10);
    placeRel('stable', 18, -15, 12);
    placeRel('siege_workshop', 18, 15, 12);

    // 4. Outer Ward Town Center & Agricultural Ring (2 Mills + 12 Farms)
    const secondTc = placeRel('town_center', -15, 7, 12);
    const mill1 = placeRel('mill', -14, -11, 12);
    const mill2 = placeRel('mill', -22, 13, 12);

    const farmCenters: Array<[number, number]> = [];
    if (mill1) {
      const mx = mill1.tileX + 1;
      const my = mill1.tileY + 1;
      farmCenters.push([mx - 3, my], [mx + 3, my], [mx, my - 3], [mx, my + 3], [mx - 3, my - 3], [mx + 3, my + 3]);
    }
    if (mill2) {
      const mx = mill2.tileX + 1;
      const my = mill2.tileY + 1;
      farmCenters.push([mx - 3, my], [mx + 3, my], [mx, my - 3], [mx, my + 3], [mx - 3, my + 3], [mx + 3, my - 3]);
    }
    for (const [fx, fy] of farmCenters) {
      this.placeFortressBuilding(player.id, 'farm', fx, fy, 7);
    }

    // 5. Residential Quarters (26 Houses in neat medieval blocks -> ~160+ pop cap)
    const houseCoords: Array<[number, number]> = [
      // Western residential block
      [-2, -18], [3, -18], [8, -18], [-7, -18], [-2, -22], [3, -22], [8, -22], [-7, -22],
      // Eastern residential block
      [-2, 18], [3, 18], [8, 18], [-7, 18], [-2, 22], [3, 22], [8, 22], [-7, 22],
      // Southern suburban lanes
      [-11, -3], [-11, 1], [-16, -3], [-21, -2], [-21, 3], [-25, -4], [-25, 1], [-25, 6],
      // Outer guild cottages
      [14, -22], [14, 22],
    ];
    for (const [along, across] of houseCoords) {
      placeRel('house', along, across, 10);
    }

    // 6. Resource Drop-off Camps right next to nearby outer woodlines, gold, and stone mines
    const placeCampNearResource = (
      buildingType: 'lumber_camp' | 'mining_camp',
      resTypes: ResourceType[],
      minDistFromExisting: number
    ): void => {
      let best: ResourceNodeEntity | null = null;
      let bestDist = 52;
      for (const r of this.resources.values()) {
        if (r.depleted || r.amount <= 0 || !resTypes.includes(r.resourceType as ResourceType)) continue;
        const d = Math.hypot(r.x - tcCx, r.y - tcCy);
        if (d < 12 || d > bestDist) continue;
        // Avoid duplicating camps right on top of each other
        let tooClose = false;
        for (const b of this.buildings.values()) {
          if (b.ownerId === player.id && b.type === buildingType) {
            if (Math.hypot(b.tileX + 1 - r.x, b.tileY + 1 - r.y) < minDistFromExisting) {
              tooClose = true;
              break;
            }
          }
        }
        if (tooClose) continue;
        bestDist = d;
        best = r;
      }
      if (best) {
        const vx = tcCx - best.x;
        const vy = tcCy - best.y;
        const l = Math.max(1, Math.hypot(vx, vy));
        this.placeFortressBuilding(player.id, buildingType, best.x + (vx / l) * 2.4, best.y + (vy / l) * 2.4, 8);
      }
    };
    placeCampNearResource('lumber_camp', ['wood'], 16);
    placeCampNearResource('lumber_camp', ['wood'], 16);
    placeCampNearResource('mining_camp', ['gold'], 14);
    placeCampNearResource('mining_camp', ['stone'], 14);

    // 7. Workers only (12 Villagers, ZERO soldiers!) to mirror Türkiye's workers + passive town income
    const workerAnchors: Array<[number, number]> = [
      [tc.tileX + 1.0, tc.tileY + tc.sizeY + 1.0],
      [tc.tileX + 3.0, tc.tileY + tc.sizeY + 1.0],
      [tc.tileX - 1.0, tc.tileY + 1.5],
      [tc.tileX - 1.0, tc.tileY + 3.2],
      [tc.tileX + tc.size + 1.0, tc.tileY + 1.5],
      [tc.tileX + tc.size + 1.0, tc.tileY + 3.2],
      [tc.tileX + 1.2, tc.tileY - 1.0],
      [tc.tileX + 2.8, tc.tileY - 1.0],
      market ? [market.tileX + 1.5, market.tileY + market.sizeY + 1.0] : [tcCx - 4, tcCy + 4],
      market ? [market.tileX + 3.0, market.tileY + market.sizeY + 1.0] : [tcCx - 2, tcCy + 4],
      secondTc ? [secondTc.tileX + 1.2, secondTc.tileY + secondTc.sizeY + 1.0] : [tcCx + 4, tcCy - 4],
      secondTc ? [secondTc.tileX + 2.8, secondTc.tileY + secondTc.sizeY + 1.0] : [tcCx + 6, tcCy - 4],
    ];
    for (const [wx, wy] of workerAnchors) {
      const safe = this.findSafeSpawnNear(wx, wy);
      this.spawnUnit(player.id, 'villager', safe.x, safe.y);
    }

    // 8. Living medieval townsfolk NPCs strolling the rival's city streets & squares
    spawnCityTownsfolkNpcs(this, player.id, tcCx, tcCy, 28, 8);

    this.fogOfWar.revealCircle(player.id, tcCx, tcCy, 42);
    if (player.id === this.humanPlayerId) {
      this.addAlert(
        'Your Post-Imperial city stands ready with workers and townsfolk. Muster your armies before Türkiye strikes!',
        'info'
      );
    }
    void spawn;
  }

  private setupImperialSiegePreset(spawns: SpawnLocation[]): void {
    const commonTechs: TechId[] = [
      'feudal_age',
      'castle_age',
      'imperial_age',
      'loom',
      'wheelbarrow',
      'hand_cart',
      'forging',
      'iron_casting',
      'fletching',
      'bodkin_arrow',
      'bracer',
      'chemistry',
      'ballistics',
      'conscription',
      'masonry',
      'double_bit_axe',
      'bow_saw',
      'horse_collar',
      'crossbowman_upgrade',
      'arbalester_upgrade',
      'pikeman_upgrade',
      'man_at_arms_upgrade',
      'long_swordsman_upgrade',
      'capped_ram_upgrade',
      'onager_upgrade',
    ];

    const centerX = this.mapWidth * 0.5;
    const centerY = this.mapHeight * 0.5;
    const compact = this.mapWidth <= 72;

    for (const spawn of spawns) {
      const player = this.players[spawn.playerId];
      if (!player) continue;

      const imperialBaseline: ResourceBag = { food: 5000, wood: 5000, gold: 5000, stone: 3000 };
      const configuredRes = getStartingResources(this.config.startingResources);
      player.age = 3;
      player.resources = {
        food: Math.max(imperialBaseline.food, configuredRes.food),
        wood: Math.max(imperialBaseline.wood, configuredRes.wood),
        gold: Math.max(imperialBaseline.gold, configuredRes.gold),
        stone: Math.max(imperialBaseline.stone, configuredRes.stone),
      };

      for (const techId of commonTechs) {
        this.applyPreResearchedTech(player, techId);
      }
      if (player.civ === 'britons') {
        this.applyPreResearchedTech(player, 'elite_longbowman_upgrade');
        this.applyPreResearchedTech(player, 'cavalier_upgrade');
      } else if (player.civ === 'saracens') {
        this.applyPreResearchedTech(player, 'elite_mameluke_upgrade');
        this.applyPreResearchedTech(player, 'heavy_camel_upgrade');
      }

      // Apply pre-researched HP boosts (Loom, Masonry) to the initial TC & starting units
      this.refreshPlayerEntityStats(player.id);

      const tcCx = spawn.tcTileX + 2;
      const tcCy = spawn.tcTileY + 2;
      const rawDx = centerX - tcCx;
      const rawDy = centerY - tcCy;
      const distToCenter = Math.max(1, Math.hypot(rawDx, rawDy));
      const dirX = rawDx / distToCenter;
      const dirY = rawDy / distToCenter;
      const perpX = -dirY;
      const perpY = dirX;
      const facing = Math.atan2(dirY, dirX);

      const plan = player.id === this.humanPlayerId ? this.config.townOrigin : undefined;
      if (player.civ === 'turkiye' && plan) {
        // The garrison and the new quarter stand on the empty lots at the edge of town.
        const post = this.placeFortressBuilding(player.id, 'karakol', plan.x + 94.5, plan.y + 27, 5);
        const kx = post ? post.tileX + post.size / 2 : plan.x + 94.5, ky = post ? post.tileY + post.sizeY : plan.y + 30;
        this.placeFortressBuilding(player.id, 'nobet_kulesi', plan.x + 88, plan.y + 27, 4);
        this.placeFortressBuilding(player.id, 'nobet_kulesi', plan.x + 101, plan.y + 27, 4);
        this.placeFortressBuilding(player.id, 'apartman_modern', plan.x + 112, plan.y + 44, 6);
        this.placeFortressBuilding(player.id, 'avm', plan.x + 127, plan.y + 89, 6);
        this.placeFortressBuilding(player.id, 'sanayi_atolyesi', plan.x + 36, plan.y + 24, 6);
        for (let i = -3; i <= 3; i++) {
          const safe = this.findSafeSpawnNear(kx + i * 0.9, ky + 1.4);
          const u = this.spawnUnit(player.id, Math.abs(i) <= 1 ? 'makineli_tufekci' : 'piyade', safe.x, safe.y);
          if (u) {
            u.facing = Math.PI / 2;
            u.homeX = u.x;
            u.homeY = u.y;
          }
        }
        this.recalculatePlayerPop(player.id);
        continue;
      }

      if (player.civ === 'turkiye') {
        const garrisonDist = compact ? 6.2 : 7.5;
        const karakol = this.placeFortressBuilding(
          player.id,
          'karakol',
          tcCx + dirX * garrisonDist,
          tcCy + dirY * garrisonDist,
          8
        );
        const kCx = karakol ? karakol.tileX + 1.5 : tcCx + dirX * garrisonDist;
        const kCy = karakol ? karakol.tileY + 1.5 : tcCy + dirY * garrisonDist;
        this.placeFortressBuilding(player.id, 'nobet_kulesi', kCx + dirX * 1.4 + perpX * 3.8, kCy + dirY * 1.4 + perpY * 3.8, 6);
        this.placeFortressBuilding(player.id, 'nobet_kulesi', kCx + dirX * 1.4 - perpX * 3.8, kCy + dirY * 1.4 - perpY * 3.8, 6);
        this.placeFortressBuilding(player.id, 'apartman_modern', tcCx - dirX * 6.5 + perpX * 5.0, tcCy - dirY * 6.5 + perpY * 5.0, 12);
        this.placeFortressBuilding(player.id, 'avm', tcCx - dirX * 7.2 - perpX * 4.5, tcCy - dirY * 7.2 - perpY * 4.5, 12);
        this.placeFortressBuilding(player.id, 'sanayi_atolyesi', tcCx + perpX * 8.0, tcCy + perpY * 8.0, 12);
        for (let i = -3; i <= 3; i++) {
          const safe = this.findSafeSpawnNear(kCx + dirX * 3.8 + perpX * i * 0.9, kCy + dirY * 3.8 + perpY * i * 0.9);
          const u = this.spawnUnit(player.id, Math.abs(i) <= 1 ? 'makineli_tufekci' : 'piyade', safe.x, safe.y);
          if (u) {
            u.facing = facing;
            u.homeX = u.x;
            u.homeY = u.y;
          }
        }
        this.fogOfWar.revealCircle(player.id, tcCx, tcCy, 22);
        this.fogOfWar.revealCircle(player.id, kCx, kCy, 18);
        this.recalculatePlayerPop(player.id);
        continue;
      }

      // 1. Fortified Imperial Fortress around TC
      const castleDist = compact ? 6.2 : 7.5;
      const castle = this.placeFortressBuilding(
        player.id,
        'castle',
        tcCx + dirX * castleDist,
        tcCy + dirY * castleDist,
        8
      );
      const castleCx = castle ? castle.tileX + 2 : tcCx + dirX * castleDist;
      const castleCy = castle ? castle.tileY + 2 : tcCy + dirY * castleDist;

      // 2 Bombard Towers flanking the Castle
      this.placeFortressBuilding(
        player.id,
        'bombard_tower',
        castleCx + dirX * 1.4 + perpX * 3.8,
        castleCy + dirY * 1.4 + perpY * 3.8,
        6
      );
      this.placeFortressBuilding(
        player.id,
        'bombard_tower',
        castleCx + dirX * 1.4 - perpX * 3.8,
        castleCy + dirY * 1.4 - perpY * 3.8,
        6
      );

      // Military & Support complex
      this.placeFortressBuilding(
        player.id,
        'barracks',
        tcCx + dirX * 2.2 + perpX * 6.8,
        tcCy + dirY * 2.2 + perpY * 6.8,
        12
      );
      this.placeFortressBuilding(
        player.id,
        'archery_range',
        tcCx + dirX * 2.2 - perpX * 6.8,
        tcCy + dirY * 2.2 - perpY * 6.8,
        12
      );
      this.placeFortressBuilding(
        player.id,
        'stable',
        tcCx - dirX * 2.0 + perpX * 7.2,
        tcCy - dirY * 2.0 + perpY * 7.2,
        12
      );
      this.placeFortressBuilding(
        player.id,
        'siege_workshop',
        tcCx - dirX * 2.0 - perpX * 7.2,
        tcCy - dirY * 2.0 - perpY * 7.2,
        12
      );
      this.placeFortressBuilding(
        player.id,
        'blacksmith',
        tcCx - dirX * 6.2 + perpX * 4.2,
        tcCy - dirY * 6.2 + perpY * 4.2,
        12
      );
      this.placeFortressBuilding(
        player.id,
        'university',
        tcCx - dirX * 6.2 - perpX * 4.2,
        tcCy - dirY * 6.2 - perpY * 4.2,
        12
      );
      this.placeFortressBuilding(
        player.id,
        'monastery',
        tcCx - dirX * 7.0,
        tcCy - dirY * 7.0,
        12
      );

      // 4 Houses neatly tucked along the rear flanks
      const houseOffsets: Array<[number, number]> = [
        [-5.2, 8.2],
        [-8.0, 7.2],
        [-5.2, -8.2],
        [-8.0, -7.2],
      ];
      for (const [fwd, lat] of houseOffsets) {
        this.placeFortressBuilding(
          player.id,
          'house',
          tcCx + dirX * fwd + perpX * lat,
          tcCy + dirY * fwd + perpY * lat,
          14
        );
      }

      // 5 additional Villagers (8 total)
      const extraVilOffsets: Array<[number, number]> = [
        [-2.8, -1.6],
        [-2.8, 0.0],
        [-2.8, 1.6],
        [0.0, -3.2],
        [0.0, 3.2],
      ];
      for (const [fwd, lat] of extraVilOffsets) {
        const vx = tcCx + dirX * fwd + perpX * lat;
        const vy = tcCy + dirY * fwd + perpY * lat;
        const safe = this.findSafeSpawnNear(vx, vy);
        const vil = this.spawnUnit(player.id, 'villager', safe.x, safe.y);
        if (vil) vil.facing = facing;
      }

      // Clear blocking forest trees on the rally plaza directly in front of the Castle
      const plazaDist = compact ? 3.7 : 4.6;
      const plazaCx = Math.floor(castleCx + dirX * plazaDist);
      const plazaCy = Math.floor(castleCy + dirY * plazaDist);
      this.clearResourcesInRect(
        Math.max(2, plazaCx - 3),
        Math.max(2, plazaCy - 3),
        7,
        7
      );

      // 2. Imperial Vanguard Siege Army rallied cleanly in front of the Castle toward the center
      const spawnFormationUnit = (
        unitType: UnitTypeId,
        fwdFromCastle: number,
        latFromCastle: number
      ): void => {
        const ux = castleCx + dirX * fwdFromCastle + perpX * latFromCastle;
        const uy = castleCy + dirY * fwdFromCastle + perpY * latFromCastle;
        const safe = this.findSafeSpawnNear(ux, uy);
        const unit = this.spawnUnit(player.id, unitType, safe.x, safe.y);
        if (unit) {
          unit.facing = facing;
          unit.homeX = unit.x;
          unit.homeY = unit.y;
        }
      };

      const rSiege = compact ? 2.9 : 3.2;
      const rArch = compact ? 3.5 : 4.2;
      const rMid = compact ? 4.0 : 5.1;
      const rFront = compact ? 4.5 : 6.0;

      // Heavy Siege Battery: 3 Bombard Cannons, 2 Trebuchets, 1 Onager
      spawnFormationUnit('bombard_cannon', rSiege, -1.8);
      spawnFormationUnit('bombard_cannon', rSiege, 0.0);
      spawnFormationUnit('bombard_cannon', rSiege, 1.8);
      spawnFormationUnit('trebuchet', rSiege - 0.1, -3.5);
      spawnFormationUnit('trebuchet', rSiege - 0.1, 3.5);
      spawnFormationUnit('onager', rSiege + 0.5, 0.0);

      // 6 Elite Unique Units + 1 Monk
      const eliteUU: UnitTypeId =
        player.civ === 'britons' ? 'elite_longbowman' : 'elite_mameluke';
      const uuLats = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5];
      for (const lat of uuLats) {
        spawnFormationUnit(eliteUU, rArch, lat);
      }
      spawnFormationUnit('monk', rArch - 0.4, 0.0);

      // 4 Hand Cannoneers (center) + 6 Heavy Cavalry (wings)
      const hcLats = [-1.65, -0.55, 0.55, 1.65];
      for (const lat of hcLats) {
        spawnFormationUnit('hand_cannoneer', rMid, lat);
      }
      const heavyCav: UnitTypeId =
        player.civ === 'britons' ? 'cavalier' : 'heavy_camel_rider';
      const cavLats = [-4.4, -3.5, -2.6, 2.6, 3.5, 4.4];
      for (const lat of cavLats) {
        spawnFormationUnit(heavyCav, rMid, lat);
      }

      // Vanguard Front Line: 2 Capped Rams + 6 Infantry (3 Long Swordsmen + 3 Pikemen)
      spawnFormationUnit('capped_ram', rFront, -1.5);
      spawnFormationUnit('capped_ram', rFront, 1.5);
      spawnFormationUnit('long_swordsman', rFront, -3.3);
      spawnFormationUnit('long_swordsman', rFront, 0.0);
      spawnFormationUnit('long_swordsman', rFront, 3.3);
      spawnFormationUnit('pikeman', rFront + 0.25, -2.4);
      spawnFormationUnit('pikeman', rFront + 0.25, -0.6);
      spawnFormationUnit('pikeman', rFront + 0.25, 2.4);

      // Wider initial Fog of War reveal around the starting fortress
      this.fogOfWar.revealCircle(player.id, tcCx, tcCy, 22);
      this.fogOfWar.revealCircle(player.id, castleCx, castleCy, 18);

      this.recalculatePlayerPop(player.id);
    }
  }

  // --- Core Simulation Loop ---
  step(): void {
    if (this.paused || this.winnerTeam !== null) return;

    this.tick++;
    this.pathBudgetRemaining = this.mapWidth >= 240 ? 48000 : 32000;
    const dt = SIM_DT;

    // 1. Update unit movement, arrival transitions, patrol loops, gates, & separation steering
    this.updateMovementAndGates(dt);
    this.npcSystem.update(this, dt);
    this.advanceQueuedOrders();
    updateScouting(this);
    if (this.discoveries.length > 0) updateDiscoveries(this);

    // 2. Economy (villager gathering, farming/reseed, sheep capture, building, repair)
    this.economySystem.update(this, dt);

    // 3. Combat (damage, projectiles, Ballistics, splash, building arrows, monks, boars)
    this.combatSystem.update(this, dt);

    // 4. Production & Tech research queues
    this.productionSystem.update(this, dt);

    // 5. Garrisoning approach arrivals (walking into buildings or Battering Rams)
    this.updateGarrisonArrivals();
    this.updateVisits();

    // 6. Relic passive gold trickle (+0.5g/sec per relic) & Turkish commercial/municipal passive income
    this.updateRelicIncome(dt);
    this.updatePassiveBuildingIncome(dt);

    // 7. AI opponent decisions
    this.aiController.update(this);

    // 8. Fog of War refresh (5 Hz for human player, 2 Hz for AI)
    if (this.tick % 4 === 0) {
      this.updateFogOfWar(this.humanPlayerId);
    }
    if (this.tick % 10 === 0) {
      for (let i = 0; i < this.players.length; i++) {
        const pid = this.players[i].id;
        if (pid !== this.humanPlayerId) this.updateFogOfWar(pid);
      }
    }

    // 9. Prune expired visual effects in one O(N) forward compaction pass
    if (this.effects.length > 0) {
      let writeIdx = 0;
      const nowTick = this.tick;
      for (let i = 0; i < this.effects.length; i++) {
        const e = this.effects[i];
        if (nowTick - e.createdTick < e.durationTicks) {
          this.effects[writeIdx++] = e;
        }
      }
      this.effects.length = writeIdx;
    }

    // 10. Victory condition checks (every 10 ticks = 0.5s)
    if (this.tick % 10 === 0) {
      this.checkVictoryConditions();
    }
  }

  // --- Command Dispatcher ---
  issueCommand(cmd: GameCommand): boolean {
    const player = this.players[cmd.playerId];
    if (!player || player.defeated || this.winnerTeam !== null) return false;
    if (cmd.type === 'enqueue') return this.cmdEnqueue(player, cmd.order);
    if (replacesPlan(cmd)) {
      for (const id of commandUnitIds(cmd)) {
        const u = this.units.get(id);
        if (!u || u.ownerId !== player.id) continue;
        if (cmd.type === 'attack_ground' && !canAttackGround(u.type)) continue;
        u.queued = undefined;
        u.exploring = undefined;
        if (cmd.type !== 'visit' && u.garrisonedInId === null) u.visit = undefined;
      }
    }
    const prev = this.inExplicitCommand;
    this.inExplicitCommand = true;
    try {
      return this.dispatch(player, cmd);
    } finally {
      this.inExplicitCommand = prev;
    }
  }

  performDirectFpsAttack(
    unitId: number,
    aimTileX: number,
    aimTileY: number,
    targetEntityId: number | null,
    targetKind: 'unit' | 'building' | 'ground',
  ): DirectFpsActionResult {
    return this.combatSystem.performDirectFpsAttack(
      this,
      unitId,
      aimTileX,
      aimTileY,
      targetEntityId,
      targetKind,
    );
  }

  /** Run a command as given, leaving any plans the units have alone. */
  private dispatch(player: PlayerState, cmd: GameCommand): boolean {
    switch (cmd.type) {
      case 'move':
        return this.cmdMove(player, cmd.unitIds, cmd.x, cmd.y, cmd.formation, cmd.attackMove, cmd.front);
      case 'attack':
        return this.cmdAttack(player, cmd.unitIds, cmd.targetId);
      case 'attack_ground':
        return this.cmdAttackGround(player, cmd.unitIds, cmd.x, cmd.y);
      case 'gather':
        return this.cmdGather(player, cmd.unitIds, cmd.resourceId);
      case 'build_place':
        return this.cmdBuildPlace(
          player,
          cmd.villagerIds,
          cmd.buildingType,
          cmd.tileX,
          cmd.tileY,
          cmd.gateOrientation,
          cmd.queue
        );
      case 'build_wall_line':
        return this.cmdBuildWallLine(
          player,
          cmd.villagerIds,
          cmd.buildingType,
          cmd.tiles,
          cmd.queue
        );
      case 'build_assist':
        return this.cmdBuildAssist(player, cmd.villagerIds, cmd.buildingId);
      case 'repair':
        return this.cmdRepair(player, cmd.villagerIds, cmd.targetId);
      case 'garrison':
        return this.cmdGarrison(player, cmd.unitIds, cmd.targetBuildingId);
      case 'ungarrison':
        return this.cmdUngarrison(player, cmd.buildingId);
      case 'visit':
        return this.cmdVisit(player, cmd.unitId, cmd.place, cmd.hurry);
      case 'leave_place':
        return this.cmdLeavePlace(player, cmd.unitId);
      case 'town_bell':
        return this.cmdTownBell(player, cmd.townCenterId);
      case 'stop':
        return this.cmdStop(player, cmd.unitIds);
      case 'patrol':
        return this.cmdPatrol(player, cmd.unitIds, cmd.x, cmd.y);
      case 'set_stance':
        return this.cmdSetStance(player, cmd.unitIds, cmd.stance);
      case 'train':
        return this.productionSystem.enqueueUnit(this, player.id, cmd.buildingId, cmd.unitType);
      case 'research':
        return this.productionSystem.enqueueTech(this, player.id, cmd.buildingId, cmd.techId);
      case 'cancel_queue':
        return this.productionSystem.cancelQueueItem(this, player.id, cmd.buildingId, cmd.queueIndex);
      case 'set_rally':
        return this.cmdSetRally(player, cmd.buildingId, cmd.x, cmd.y, cmd.targetEntityId);
      case 'delete':
        return this.cmdDelete(player, cmd.entityIds);
      case 'market_trade':
        return this.economySystem.executeMarketTrade(this, player.id, cmd.action, cmd.resource);
      case 'toggle_auto_reseed':
        player.autoReseedFarms = !player.autoReseedFarms;
        return true;
      case 'toggle_gate_lock':
        return this.cmdToggleGateLock(player, cmd.buildingId);
      case 'pack_trebuchet':
        return this.cmdPackTrebuchet(player, cmd.unitIds);
      case 'pickup_relic':
        return this.cmdPickupRelic(player, cmd.monkIds, cmd.relicId);
      case 'deposit_relic':
        return this.cmdDepositRelic(player, cmd.monkIds, cmd.monasteryId);
      case 'heal':
        return this.cmdHeal(player, cmd.monkIds, cmd.targetUnitId);
      case 'convert':
        return this.cmdConvert(player, cmd.monkIds, cmd.targetUnitId);
      case 'use_ability':
        return this.cmdUseAbility(player, cmd.unitIds);
      case 'hero_mount': {
        const heroes = this.getOwnedUnits(player.id, cmd.unitIds).filter((u) => isHero(u.type));
        return heroes.filter((u) => toggleSaddle(this, u)).length > 0;
      }
      case 'auto_scout':
        return this.cmdAutoScout(player, cmd.unitIds, cmd.on);
      case 'enqueue':
        return this.cmdEnqueue(player, cmd.order);
    }
  }

  private cmdAutoScout(player: PlayerState, unitIds: number[], on: boolean): boolean {
    const riders = this.getOwnedUnits(player.id, unitIds).filter(canScout);
    for (const u of riders) {
      u.queued = undefined;
      u.exploring = on || undefined;
      u.scoutSkip = undefined;
      u.scoutDanger = undefined;
      u.order = { type: 'idle' };
      u.path = [];
      u.pathIndex = 0;
      u.idleSinceTick = this.tick;
    }
    return riders.length > 0;
  }

  /** Give each unit its own copy, so a group splits up and regroups naturally. */
  private cmdEnqueue(player: PlayerState, order: GameCommand): boolean {
    if (!isUnitCommand(order) || order.playerId !== player.id) return false;
    const units = this.getOwnedUnits(player.id, commandUnitIds(order)).filter(
      (u) => order.type !== 'attack_ground' || canAttackGround(u.type)
    );
    if (units.length === 0) return false;
    const ready = units.filter(canTakeOrderNow), busy = units.filter(u => !ready.includes(u));
    let ok = false;
    if (ready.length) {
      const ids = ready.map(u => u.id);
      const now = 'unitIds' in order ? { ...order, unitIds: ids }
        : 'villagerIds' in order ? { ...order, villagerIds: ids } : { ...order, monkIds: ids };
      for (const u of ready) u.exploring = undefined;
      ok = this.dispatch(player, now);
    }
    // March on in formation: settle every soldier's own place in line up front.
    const places = order.type === 'move' && busy.length > 1
      ? formationTargets(busy, order.x, order.y, order.formation ?? 'line', this.mapWidth, this.mapHeight,
        (x, y, radius) => this.canStandForTeam(x, y, radius, player.team), order.front) : null;
    busy.forEach((u, i) => {
      const list = (u.queued ??= []);
      if (list.length >= MAX_QUEUED) return;
      const own = commandFor(order, u.id);
      if (places && own.type === 'move') { own.x = places[i].x; own.y = places[i].y; }
      list.push(own);
      ok = true;
    });
    if (busy.length && player.id === this.humanPlayerId && 'x' in order) {
      const isGroundBomb = order.type === 'attack_ground';
      this.addEffect(
        isGroundBomb ? 'attack_marker' : 'move_marker',
        order.x,
        order.y,
        isGroundBomb ? '#ff6b57' : '#8fd8ff',
        undefined,
        16
      );
    }
    return ok;
  }

  private advanceQueuedOrders(): void {
    for (const u of this.units.values()) {
      if (!u.queued?.length || u.order.type !== 'idle' || u.garrisonedInId !== null) continue;
      const player = this.players[u.ownerId];
      const next = u.queued.shift()!;
      if (!u.queued.length) u.queued = undefined;
      const rest = u.queued;
      // Keep the plan silent: only the player's own click makes a sound.
      const sounds = this.soundQueue.length, effects = this.effects.length;
      if (player && !player.defeated) this.dispatch(player, next);
      this.soundQueue.length = Math.min(this.soundQueue.length, sounds);
      this.effects.length = Math.min(this.effects.length, effects);
      u.queued = rest;
    }
  }

  private getOwnedUnits(playerId: number, unitIds: number[]): UnitEntity[] {
    const list: UnitEntity[] = [];
    for (let i = 0; i < unitIds.length; i++) {
      const u = this.units.get(unitIds[i]);
      if (u && u.ownerId === playerId && u.garrisonedInId === null) {
        list.push(u);
      }
    }
    return list;
  }

  private cmdMove(
    player: PlayerState,
    unitIds: number[],
    x: number,
    y: number,
    formation: FormationType = 'line',
    attackMove = false,
    front?: Frontage
  ): boolean {
    const units = this.getOwnedUnits(player.id, unitIds);
    if (units.length === 0) return false;

    const tx = Math.max(0.5, Math.min(this.mapWidth - 0.5, x));
    const ty = Math.max(0.5, Math.min(this.mapHeight - 0.5, y));

    if (front && (!Number.isFinite(front.facing) || !Number.isFinite(front.span) || front.span < 0)) return false;
    const targets = formationTargets(units, tx, ty, formation, this.mapWidth, this.mapHeight,
      (x, y, radius) => this.canStandForTeam(x, y, radius, player.team), front);
    const pace = Math.min(...units.map(u => resolveUnitStats(player, u.type).speed));

    const moveUnits: UnitEntity[] = [];
    const moveTargets: Vec2[] = [];

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const { x: destX, y: destY } = targets[i];

      // If Trebuchet is currently unpacked, start packing before it moves
      if (u.type === 'trebuchet' && !u.packed && (u.packTimer ?? 0) <= 0) {
        this.combatSystem.startTrebuchetTogglePack(u);
      }

      u.order = {
        type: attackMove ? 'attack_move' : 'move',
        ...(units.length > 1 && pace > 0 ? { formationSpeed: pace } : {}),
        ...(front ? { finalFacing: front.facing } : {}),
        targetX: destX,
        targetY: destY,
      };
      u.homeX = destX;
      u.homeY = destY;
      u.conversionProgress = 0;

      if (u.type !== 'trebuchet' || u.packed) {
        moveUnits.push(u);
        moveTargets.push(targets[i]);
      }
    }

    this.computeGroupUnitPaths(moveUnits, moveTargets);

    if (front) {
      for (let i = 0; i < moveUnits.length; i++) {
        const u = moveUnits[i];
        const dest = moveTargets[i];
        if (!u.path.length && Math.hypot(u.x - dest.x, u.y - dest.y) <= 0.12) {
          u.facing = front.facing;
          u.order = { type: 'idle' };
          u.idleSinceTick = this.tick;
        }
      }
    }

    if (player.id === this.humanPlayerId) {
      this.addEffect(attackMove ? 'attack_marker' : 'move_marker', tx, ty, undefined, undefined, 16);
      this.emitSound(attackMove ? 'attack_order' : 'move_order', tx, ty, 0.55);
    }
    return true;
  }

  private cmdAttack(player: PlayerState, unitIds: number[], targetId: number): boolean {
    const units = this.getOwnedUnits(player.id, unitIds);
    if (units.length === 0) return false;

    // Target could be an enemy Unit (including enemy town NPCs), enemy Building, or Wild Boar
    const targetUnit = this.units.get(targetId);
    if (targetUnit && targetUnit.garrisonedInId === null && this.getUnitTeam(targetUnit) !== player.team) {
      let issued = false;
      const attackers: UnitEntity[] = [];
      const attackTargets: Vec2[] = [];
      const targetPt: Vec2 = { x: targetUnit.x, y: targetUnit.y };
      for (const u of units) {
        if (u.type === 'monk') {
          if (targetUnit.npc) continue;
          u.order = { type: 'convert', targetEntityId: targetUnit.id };
          issued = true;
          continue;
        }
        u.order = {
          type: 'attack_unit',
          targetEntityId: targetUnit.id,
        };
        attackers.push(u);
        attackTargets.push(targetPt);
        issued = true;
      }
      if (!issued) return false;
      this.computeGroupUnitPaths(attackers, attackTargets);
      if (player.id === this.humanPlayerId) {
        this.addEffect('attack_marker', targetUnit.x, targetUnit.y, '#ef4444', undefined, 16);
        this.emitSound('attack_order', targetUnit.x, targetUnit.y, 0.6);
      }
      return true;
    }

    const targetBldg = this.buildings.get(targetId);
    if (targetBldg && this.players[targetBldg.ownerId]?.team !== player.team) {
      const bx = targetBldg.tileX + targetBldg.size * 0.5;
      const by = targetBldg.tileY + targetBldg.sizeY * 0.5;
      const attackers: UnitEntity[] = [];
      const attackTargets: Vec2[] = [];
      for (const u of units) {
        if (u.type === 'monk') {
          u.order = { type: 'convert', targetEntityId: targetBldg.id };
          continue;
        }
        u.order = {
          type: 'attack_building',
          targetEntityId: targetBldg.id,
        };
        const pt = this.findApproachPointForBuilding(u.x, u.y, targetBldg, u);
        attackers.push(u);
        attackTargets.push(pt);
      }
      this.computeGroupUnitPaths(attackers, attackTargets);
      if (player.id === this.humanPlayerId) {
        this.addEffect('attack_marker', bx, by, '#ef4444', undefined, 16);
        this.emitSound('attack_order', bx, by, 0.6);
      }
      return true;
    }

    const boar = this.resources.get(targetId);
    if (boar && !boar.depleted && (boar.type === 'boar' || boar.type === 'sheep')) {
      for (const u of units) {
        this.combatSystem.handleAttackBoar(this, u, boar);
      }
      return true;
    }

    return false;
  }

  private cmdAttackGround(player: PlayerState, unitIds: number[], x: number, y: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

    const units = this.getOwnedUnits(player.id, unitIds).filter((u) => canAttackGround(u.type));
    if (units.length === 0) return false;

    const tx = Math.max(0.5, Math.min(this.mapWidth - 0.5, x));
    const ty = Math.max(0.5, Math.min(this.mapHeight - 0.5, y));

    for (const u of units) {
      const resolved = resolveUnitStats(player, u.type);
      const dist = Math.hypot(tx - u.x, ty - u.y);

      u.order = {
        type: 'attack_ground',
        targetX: tx,
        targetY: ty,
      };
      u.homeX = u.x;
      u.homeY = u.y;
      u.conversionProgress = 0;

      if (dist <= resolved.range && dist >= resolved.minRange) {
        u.path = [];
        u.pathIndex = 0;
        if (u.type === 'trebuchet' && u.packed !== false && (u.packTimer ?? 0) <= 0) {
          this.combatSystem.startTrebuchetTogglePack(u);
        }
      } else if (u.stance !== 'stand_ground') {
        if (u.type === 'trebuchet' && u.packed === false && (u.packTimer ?? 0) <= 0) {
          this.combatSystem.startTrebuchetTogglePack(u);
        } else if (u.type !== 'trebuchet' || u.packed !== false) {
          if (dist > resolved.range) {
            this.computeUnitPath(u, tx, ty);
          } else {
            const stand = this.findAttackGroundBackoffPoint(u, tx, ty, resolved.minRange, resolved.range);
            if (stand) {
              this.computeUnitPath(u, stand.x, stand.y);
            } else {
              u.path = [];
              u.pathIndex = 0;
            }
          }
        }
      } else {
        u.path = [];
        u.pathIndex = 0;
      }
    }

    if (player.id === this.humanPlayerId) {
      this.addEffect('attack_marker', tx, ty, '#ef4444', undefined, 16);
      this.emitSound('attack_order', tx, ty, 0.6);
    }
    return true;
  }

  /** Finds a nearby passable firing position outside a siege unit's minimum range from (targetX, targetY). */
  findAttackGroundBackoffPoint(
    unit: UnitEntity,
    targetX: number,
    targetY: number,
    minRange: number,
    maxRange: number
  ): Vec2 | null {
    const team = this.players[unit.ownerId]?.team ?? 0;
    const navR = navigationRadius(unit);
    const dx = unit.x - targetX;
    const dy = unit.y - targetY;
    const dist = Math.hypot(dx, dy);
    const baseAngle = dist > 0.05 ? Math.atan2(dy, dx) : unit.facing + Math.PI;
    const desiredDist = Math.min(Math.max(minRange + 0.25, maxRange - 0.35), minRange + 0.75);
    const offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.9, -1.9, 2.5, -2.5, Math.PI];

    for (let i = 0; i < offsets.length; i++) {
      const a = baseAngle + offsets[i];
      const cx = targetX + Math.cos(a) * desiredDist;
      const cy = targetY + Math.sin(a) * desiredDist;
      if (cx < 0.5 || cy < 0.5 || cx > this.mapWidth - 0.5 || cy > this.mapHeight - 0.5) {
        continue;
      }
      if (this.canStandForTeam(cx, cy, navR, team)) {
        return { x: cx, y: cy };
      }
    }
    return null;
  }

  private cmdGather(player: PlayerState, unitIds: number[], resourceId: number): boolean {
    const units = this.getOwnedUnits(player.id, unitIds).filter((u) => u.type === 'villager');
    if (units.length === 0) return false;

    const resNode = this.resources.get(resourceId);
    const farmBldg = this.buildings.get(resourceId);
    if (
      (!resNode || resNode.depleted || resNode.resourceType === 'relic') &&
      (!farmBldg || !BUILDINGS[farmBldg.type].isFarm || farmBldg.ownerId !== player.id)
    ) {
      return false;
    }

    const anchorX = resNode ? resNode.x : farmBldg!.tileX + farmBldg!.size * 0.5;
    const anchorY = resNode ? resNode.y : farmBldg!.tileY + farmBldg!.sizeY * 0.5;
    const ordered = units.slice().sort(
      (a, b) =>
        (a.x - anchorX) ** 2 + (a.y - anchorY) ** 2 - ((b.x - anchorX) ** 2 + (b.y - anchorY) ** 2) ||
        a.id - b.id
    );

    if (resNode) {
      const reservedByNode = new Map<number, Vec2[]>();
      const resType = resNode.resourceType as ResourceType;
      const blocks = RESOURCE_NODE_DATA[resNode.type].blocksMovement;
      for (const u of ordered) {
        let targetNode = resNode;
        if (blocks && !this.hasFreeResourceSlot(u, resNode, reservedByNode)) {
          const spread = this.findNearbyOpenResourceNode(u, resNode, resType, 3.2, reservedByNode);
          if (spread) targetNode = spread;
        }
        this.assignGatherOrder(u, targetNode.id, reservedByNode);
      }
    } else {
      const reserved: Vec2[] = [];
      for (const u of ordered) {
        this.assignGatherOrder(u, resourceId, undefined, reserved);
      }
    }

    if (player.id === this.humanPlayerId) {
      this.addEffect('move_marker', anchorX, anchorY, '#4ade80', undefined, 14);
      this.emitSound('move_order', anchorX, anchorY, 0.45);
    }
    return true;
  }

  private isVillagerActivelyBuilding(unit: UnitEntity): boolean {
    if (unit.order.type !== 'build' || unit.order.targetEntityId === undefined) return false;
    const target = this.buildings.get(unit.order.targetEntityId);
    return Boolean(
      target && target.ownerId === unit.ownerId && !target.constructed && target.hp > 0
    );
  }

  private replaceOwnWallsInRect(
    playerId: number,
    tileX: number,
    tileY: number,
    size: number
  ): void {
    const toRemove: BuildingEntity[] = [];
    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId) continue;
      if (b.type !== 'stone_wall' && b.type !== 'palisade_wall') continue;
      const overlaps =
        tileX < b.tileX + b.size &&
        tileX + size > b.tileX &&
        tileY < b.tileY + b.sizeY &&
        tileY + size > b.tileY;
      if (overlaps) {
        toRemove.push(b);
      }
    }
    for (const wall of toRemove) {
      this.buildings.delete(wall.id);
      this.blockBuilding(wall, 0);
    }
  }

  private cmdBuildPlace(
    player: PlayerState,
    villagerIds: number[],
    requestedType: BuildingTypeId,
    tileX: number,
    tileY: number,
    gateOrientation?: GateOrientation,
    queue?: boolean
  ): boolean {
    const effectiveType = getEffectiveBuildingType(player, requestedType);
    if (!this.canPlaceBuilding(player.id, effectiveType, tileX, tileY)) {
      if (player.id === this.humanPlayerId) {
        this.emitSound('error', undefined, undefined, 0.5);
      }
      return false;
    }

    const cost = getEffectiveBuildingCost(player, effectiveType);
    if (!this.canAfford(player.id, cost)) {
      if (player.id === this.humanPlayerId) {
        this.emitSound('error', undefined, undefined, 0.5);
      }
      return false;
    }

    // Detect gate orientation BEFORE removing any replaceable wall tiles underneath the footprint
    const resolvedGateOrientation =
      effectiveType === 'gate'
        ? gateOrientation ??
          detectGateOrientation(this.buildings.values(), tileX, tileY, BUILDINGS.gate.size)
        : undefined;

    if (effectiveType === 'gate') {
      this.replaceOwnWallsInRect(player.id, tileX, tileY, BUILDINGS.gate.size);
    }

    this.spendResources(player.id, cost);
    const building = this.createBuildingEntity(
      player.id,
      effectiveType,
      tileX,
      tileY,
      false,
      resolvedGateOrientation
    );

    // Gently nudge any friendly units standing inside the newly placed non-farm footprint
    if (!BUILDINGS[effectiveType].isFarm) {
      this.nudgeUnitsOutOfRect(tileX, tileY, building.size, building.sizeY);
    }

    const builders = this.getOwnedUnits(player.id, villagerIds)
      .filter((u) => u.type === 'villager')
      .sort((a, b) => {
        const bx = tileX + building.size * 0.5;
        const by = tileY + building.sizeY * 0.5;
        return (a.x - bx) ** 2 + (a.y - by) ** 2 - ((b.x - bx) ** 2 + (b.y - by) ** 2) || a.id - b.id;
      });
    const reserved: Vec2[] = [];
    for (const v of builders) {
      if (queue && this.isVillagerActivelyBuilding(v)) {
        continue;
      }
      const pt = this.findApproachPointForBuilding(v.x, v.y, building, v, reserved);
      reserved.push(pt);
      v.order = {
        type: 'build',
        targetEntityId: building.id,
        targetX: BUILDINGS[effectiveType].isFarm ? pt.x : tileX + building.size * 0.5,
        targetY: BUILDINGS[effectiveType].isFarm ? pt.y : tileY + building.sizeY * 0.5,
      };
      this.computeUnitPath(v, pt.x, pt.y);
    }

    if (player.id === this.humanPlayerId) {
      this.emitSound('ui_click', tileX + building.size * 0.5, tileY + building.sizeY * 0.5, 0.5);
    }
    return true;
  }

  private cmdBuildWallLine(
    player: PlayerState,
    villagerIds: number[],
    requestedType: 'palisade_wall' | 'stone_wall',
    tiles: Array<{ tileX: number; tileY: number }>,
    queue?: boolean
  ): boolean {
    if (tiles.length === 0) return false;

    const effectiveType = getEffectiveBuildingType(player, requestedType);
    const cost = getEffectiveBuildingCost(player, effectiveType);
    const seen = new Set<string>();
    const placed: BuildingEntity[] = [];

    for (let i = 0; i < tiles.length; i++) {
      const tx = Math.floor(tiles[i].tileX);
      const ty = Math.floor(tiles[i].tileY);
      const key = `${tx},${ty}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (!this.canPlaceBuilding(player.id, effectiveType, tx, ty)) continue;
      if (!this.canAfford(player.id, cost)) break;

      this.spendResources(player.id, cost);
      const wall = this.createBuildingEntity(player.id, effectiveType, tx, ty, false);
      this.nudgeUnitsOutOfRect(tx, ty, wall.size);
      placed.push(wall);
    }

    if (placed.length === 0) {
      if (player.id === this.humanPlayerId) {
        this.emitSound('error', undefined, undefined, 0.5);
      }
      return false;
    }

    const builders = this.getOwnedUnits(player.id, villagerIds).filter((u) => u.type === 'villager');
    const reservedByWall = new Map<number, Vec2[]>();
    for (const v of builders) {
      if (queue && this.isVillagerActivelyBuilding(v)) {
        continue;
      }
      let nearest = placed[0];
      let bestDist = Infinity;
      for (const wall of placed) {
        const d = this.distToBuildingEdge(v.x, v.y, wall);
        if (d < bestDist) {
          bestDist = d;
          nearest = wall;
        }
      }
      v.order = {
        type: 'build',
        targetEntityId: nearest.id,
        targetX: nearest.tileX + nearest.size * 0.5,
        targetY: nearest.tileY + nearest.sizeY * 0.5,
      };
      let wallReserved = reservedByWall.get(nearest.id);
      if (!wallReserved) {
        wallReserved = [];
        reservedByWall.set(nearest.id, wallReserved);
      }
      const pt = this.findApproachPointForBuilding(v.x, v.y, nearest, v, wallReserved);
      wallReserved.push(pt);
      this.computeUnitPath(v, pt.x, pt.y);
    }

    if (player.id === this.humanPlayerId) {
      const mid = placed[Math.floor(placed.length * 0.5)];
      this.emitSound('ui_click', mid.tileX + 0.5, mid.tileY + 0.5, 0.55);
    }
    return true;
  }

  private cmdBuildAssist(
    player: PlayerState,
    villagerIds: number[],
    buildingId: number
  ): boolean {
    const bldg = this.buildings.get(buildingId);
    if (!bldg || bldg.ownerId !== player.id || bldg.constructed) return false;

    const builders = this.getOwnedUnits(player.id, villagerIds)
      .filter((u) => u.type === 'villager')
      .sort((a, b) => {
        const bx = bldg.tileX + bldg.size * 0.5;
        const by = bldg.tileY + bldg.sizeY * 0.5;
        return (a.x - bx) ** 2 + (a.y - by) ** 2 - ((b.x - bx) ** 2 + (b.y - by) ** 2) || a.id - b.id;
      });
    if (builders.length === 0) return false;

    const reserved: Vec2[] = [];
    for (const v of builders) {
      const pt = this.findApproachPointForBuilding(v.x, v.y, bldg, v, reserved);
      reserved.push(pt);
      v.order = {
        type: 'build',
        targetEntityId: bldg.id,
        targetX: BUILDINGS[bldg.type].isFarm ? pt.x : bldg.tileX + bldg.size * 0.5,
        targetY: BUILDINGS[bldg.type].isFarm ? pt.y : bldg.tileY + bldg.sizeY * 0.5,
      };
      this.computeUnitPath(v, pt.x, pt.y);
    }
    return true;
  }

  private cmdRepair(player: PlayerState, villagerIds: number[], targetId: number): boolean {
    const bldg = this.buildings.get(targetId);
    const siege = this.units.get(targetId);

    const validBldg = bldg && bldg.ownerId === player.id && bldg.hp < bldg.maxHp;
    const validSiege =
      siege &&
      siege.ownerId === player.id &&
      UNITS[siege.type].category === 'siege' &&
      siege.hp < siege.maxHp;

    if (!validBldg && !validSiege) return false;

    const vils = this.getOwnedUnits(player.id, villagerIds).filter((u) => u.type === 'villager');
    if (vils.length === 0) return false;

    const reserved: Vec2[] = [];
    for (const v of vils) {
      v.order = { type: 'repair', targetEntityId: targetId };
      if (bldg) {
        const pt = this.findApproachPointForBuilding(v.x, v.y, bldg, v, reserved);
        reserved.push(pt);
        this.computeUnitPath(v, pt.x, pt.y);
      } else if (siege) {
        this.computeUnitPath(v, siege.x, siege.y);
      }
    }
    return true;
  }

  private cmdGarrison(
    player: PlayerState,
    unitIds: number[],
    targetId: number
  ): boolean {
    const units = this.getOwnedUnits(player.id, unitIds);
    if (units.length === 0) return false;

    // Target may be a friendly Building OR a friendly Battering Ram / Capped Ram
    const bldg = this.buildings.get(targetId);
    if (bldg && bldg.ownerId === player.id && bldg.constructed) {
      const def = BUILDINGS[bldg.type];
      if (!def.garrisonCapacity || def.garrisonCapacity <= 0) return false;

      let ordered = false;
      for (const u of units) {
        const uCat = UNITS[u.type].category;
        if (def.garrisonTypes && !def.garrisonTypes.includes(uCat)) continue;
        u.order = {
          type: 'garrison',
          targetEntityId: bldg.id,
          targetX: bldg.tileX + bldg.size * 0.5,
          targetY: bldg.tileY + bldg.sizeY * 0.5,
        };
        const pt = this.findApproachPointForBuilding(u.x, u.y, bldg, u);
        this.computeUnitPath(u, pt.x, pt.y);
        ordered = true;
      }
      return ordered;
    }

    const ram = this.units.get(targetId);
    if (
      ram &&
      ram.ownerId === player.id &&
      ram.garrisonedInId === null &&
      (ram.type === 'battering_ram' || ram.type === 'capped_ram')
    ) {
      let ordered = false;
      for (const u of units) {
        if (u.id === ram.id) continue;
        const cat = UNITS[u.type].category;
        if (cat !== 'infantry' && cat !== 'villager') continue;
        u.order = {
          type: 'garrison',
          targetEntityId: ram.id,
          targetX: ram.x,
          targetY: ram.y,
        };
        this.computeUnitPath(u, ram.x, ram.y);
        ordered = true;
      }
      return ordered;
    }

    return false;
  }

  private cmdUngarrison(player: PlayerState, targetId: number): boolean {
    const bldg = this.buildings.get(targetId);
    if (bldg && bldg.ownerId === player.id) {
      if (bldg.garrisonedUnitIds.length === 0) return false;
      this.ejectGarrisonedUnitsFromBuilding(bldg);
      return true;
    }

    const ram = this.units.get(targetId);
    if (ram && ram.ownerId === player.id && ram.garrisonedUnitIds.length > 0) {
      this.ejectGarrisonedUnitsFromRam(ram);
      return true;
    }

    return false;
  }

  private cmdTownBell(player: PlayerState, townCenterId: number): boolean {
    const tc = this.buildings.get(townCenterId);
    if (!tc || tc.ownerId !== player.id || tc.type !== 'town_center' || !tc.constructed) {
      return false;
    }

    player.townBellActive = !player.townBellActive;
    const tx = tc.tileX + tc.size * 0.5;
    const ty = tc.tileY + tc.sizeY * 0.5;

    if (player.id === this.humanPlayerId) {
      this.emitSound('horn_horn', tx, ty, 0.85);
    }

    if (player.townBellActive) {
      // Gather all player's TCs with free garrison slots
      const myTcs: BuildingEntity[] = [];
      for (const b of this.buildings.values()) {
        if (b.ownerId === player.id && b.type === 'town_center' && b.constructed) {
          myTcs.push(b);
        }
      }

      const assignedCounts = new Map<number, number>();
      for (const b of myTcs) {
        assignedCounts.set(b.id, b.garrisonedUnitIds.length);
      }

      for (const u of this.units.values()) {
        if (u.ownerId !== player.id || u.type !== 'villager' || u.garrisonedInId !== null) {
          continue;
        }
        if (Math.hypot(u.x - tx, u.y - ty) > TOWN_BELL_RADIUS) continue;

        // Pick closest TC with available capacity
        let bestTc: BuildingEntity | null = null;
        let bestDist = Infinity;
        for (const candidate of myTcs) {
          const cap = BUILDINGS[candidate.type].garrisonCapacity ?? 15;
          const used = assignedCounts.get(candidate.id) ?? 0;
          if (used >= cap) continue;
          const d = this.distToBuildingEdge(u.x, u.y, candidate);
          if (d < bestDist) {
            bestDist = d;
            bestTc = candidate;
          }
        }

        if (bestTc) {
          assignedCounts.set(bestTc.id, (assignedCounts.get(bestTc.id) ?? 0) + 1);
          u.order = {
            type: 'garrison',
            targetEntityId: bestTc.id,
            targetX: bestTc.tileX + bestTc.size * 0.5,
            targetY: bestTc.tileY + bestTc.sizeY * 0.5,
            resourceFallbackType: u.order.resourceFallbackType ?? u.carryType ?? undefined,
          };
          const pt = this.findApproachPointForBuilding(u.x, u.y, bestTc, u);
          this.computeUnitPath(u, pt.x, pt.y);
        }
      }
    } else {
      // Release all garrisoned units from player's Town Centers (and villagers still walking to TC)
      for (const u of this.units.values()) {
        if (
          u.ownerId === player.id &&
          u.type === 'villager' &&
          u.garrisonedInId === null &&
          u.order.type === 'garrison'
        ) {
          const fallback = u.order.resourceFallbackType ?? u.carryType ?? 'food';
          const res = this.economySystem.findNearestResourceNode(
            this,
            u.x,
            u.y,
            fallback,
            14,
            player.id
          );
          if (res) {
            this.assignGatherOrder(u, res.id);
          } else {
            u.order = { type: 'idle' };
            u.path = [];
          }
        }
      }
      for (const b of this.buildings.values()) {
        if (b.ownerId !== player.id || b.type !== 'town_center') continue;
        const released = this.ejectGarrisonedUnitsFromBuilding(b);
        for (const u of released) {
          if (u.type === 'villager') {
            const fallback = u.order.resourceFallbackType ?? u.carryType ?? 'food';
            const res = this.economySystem.findNearestResourceNode(
              this,
              u.x,
              u.y,
              fallback,
              14,
              player.id
            );
            if (res) {
              this.assignGatherOrder(u, res.id);
            }
          }
        }
      }
    }

    return true;
  }

  private cmdStop(player: PlayerState, unitIds: number[]): boolean {
    const units = this.getOwnedUnits(player.id, unitIds);
    if (units.length === 0) return false;
    for (const u of units) {
      u.order = { type: 'idle' };
      u.path = [];
      u.pathIndex = 0;
      u.animState = 'idle';
      u.conversionProgress = 0;
    }
    return true;
  }

  private cmdPatrol(player: PlayerState, unitIds: number[], x: number, y: number): boolean {
    const units = this.getOwnedUnits(player.id, unitIds);
    if (units.length === 0) return false;

    const tx = Math.max(0.5, Math.min(this.mapWidth - 0.5, x));
    const ty = Math.max(0.5, Math.min(this.mapHeight - 0.5, y));

    for (const u of units) {
      if (u.type === 'trebuchet' && !u.packed && (u.packTimer ?? 0) <= 0) {
        this.combatSystem.startTrebuchetTogglePack(u);
      }
      u.order = {
        type: 'patrol',
        targetX: tx,
        targetY: ty,
        patrolOriginX: u.x,
        patrolOriginY: u.y,
      };
      u.homeX = tx;
      u.homeY = ty;
      if (u.type !== 'trebuchet' || u.packed) {
        this.computeUnitPath(u, tx, ty);
      }
    }
    return true;
  }

  private cmdSetStance(
    player: PlayerState,
    unitIds: number[],
    stance: UnitEntity['stance']
  ): boolean {
    let changed = false;
    for (const id of unitIds) {
      const u = this.units.get(id);
      if (u && u.ownerId === player.id) {
        u.stance = stance;
        u.homeX = u.x;
        u.homeY = u.y;
        changed = true;
      }
    }
    return changed;
  }

  private cmdSetRally(
    player: PlayerState,
    buildingId: number,
    x: number,
    y: number,
    targetEntityId?: number
  ): boolean {
    const b = this.buildings.get(buildingId);
    if (!b || b.ownerId !== player.id) return false;
    b.rallyPoint = {
      x: Math.max(0.5, Math.min(this.mapWidth - 0.5, x)),
      y: Math.max(0.5, Math.min(this.mapHeight - 0.5, y)),
      targetEntityId,
    };
    return true;
  }

  private cmdDelete(player: PlayerState, entityIds: number[]): boolean {
    let deletedAny = false;
    for (const id of entityIds) {
      const u = this.units.get(id);
      if (u && u.ownerId === player.id) {
        this.killUnit(u.id, -1);
        deletedAny = true;
        continue;
      }
      const b = this.buildings.get(id);
      if (b && b.ownerId === player.id) {
        // Refund remaining unbuilt portion of unfinished foundation
        if (!b.constructed && b.buildProgress < 1) {
          const fullCost = getEffectiveBuildingCost(player, b.type);
          const frac = Math.max(0, 1 - b.buildProgress);
          this.refundResources(player.id, {
            food: fullCost.food ? Math.round(fullCost.food * frac) : 0,
            wood: fullCost.wood ? Math.round(fullCost.wood * frac) : 0,
            gold: fullCost.gold ? Math.round(fullCost.gold * frac) : 0,
            stone: fullCost.stone ? Math.round(fullCost.stone * frac) : 0,
          });
        }
        this.removeBuilding(b.id, true, -1);
        deletedAny = true;
      }
    }
    return deletedAny;
  }

  private cmdToggleGateLock(player: PlayerState, buildingId: number): boolean {
    const b = this.buildings.get(buildingId);
    if (!b || b.ownerId !== player.id || b.type !== 'gate') return false;
    b.gateLocked = !b.gateLocked;
    if (b.constructed) {
      b.gateOpen = false;
      this.blockBuilding(b, b.gateLocked ? 1 : 2);
    }
    return true;
  }

  private cmdPackTrebuchet(player: PlayerState, unitIds: number[]): boolean {
    const units = this.getOwnedUnits(player.id, unitIds).filter((u) => u.type === 'trebuchet');
    if (units.length === 0) return false;
    for (const u of units) {
      this.combatSystem.startTrebuchetTogglePack(u);
    }
    return true;
  }

  private cmdPickupRelic(player: PlayerState, monkIds: number[], relicId: number): boolean {
    const relic = this.resources.get(relicId);
    if (!relic || relic.depleted || relic.type !== 'relic') return false;
    const monks = this.getOwnedUnits(player.id, monkIds).filter(
      (u) => u.type === 'monk' && !u.carryingRelic
    );
    if (monks.length === 0) return false;
    for (const m of monks) {
      m.order = {
        type: 'pickup_relic',
        targetEntityId: relic.id,
        targetX: relic.x,
        targetY: relic.y,
      };
      this.computeUnitPath(m, relic.x, relic.y);
    }
    return true;
  }

  private cmdDepositRelic(player: PlayerState, monkIds: number[], monasteryId: number): boolean {
    const b = this.buildings.get(monasteryId);
    if (!b || b.ownerId !== player.id || !b.constructed || b.type !== 'monastery') return false;
    const monks = this.getOwnedUnits(player.id, monkIds).filter(
      (u) => u.type === 'monk' && u.carryingRelic
    );
    if (monks.length === 0) return false;
    for (const m of monks) {
      m.order = {
        type: 'deposit_relic',
        targetEntityId: b.id,
        targetX: b.tileX + b.size * 0.5,
        targetY: b.tileY + b.sizeY * 0.5,
      };
      const pt = this.findApproachPointForBuilding(m.x, m.y, b, m);
      this.computeUnitPath(m, pt.x, pt.y);
    }
    return true;
  }

  private cmdHeal(player: PlayerState, monkIds: number[], targetUnitId: number): boolean {
    const target = this.units.get(targetUnitId);
    if (!target || target.ownerId !== player.id || target.garrisonedInId !== null) return false;
    const monks = this.getOwnedUnits(player.id, monkIds).filter((u) => u.type === 'monk');
    if (monks.length === 0) return false;
    for (const m of monks) {
      m.order = {
        type: 'heal',
        targetEntityId: target.id,
        targetX: target.x,
        targetY: target.y,
      };
      this.computeUnitPath(m, target.x, target.y);
    }
    return true;
  }

  private cmdConvert(player: PlayerState, monkIds: number[], targetId: number): boolean {
    const targetUnit = this.units.get(targetId);
    const targetBldg = this.buildings.get(targetId);
    if (!targetUnit && !targetBldg) return false;
    if (targetUnit && (targetUnit.npc || this.getUnitTeam(targetUnit) === player.team)) return false;
    if (targetBldg && this.players[targetBldg.ownerId]?.team === player.team) return false;

    const monks = this.getOwnedUnits(player.id, monkIds).filter((u) => u.type === 'monk');
    if (monks.length === 0) return false;
    for (const m of monks) {
      m.order = {
        type: 'convert',
        targetEntityId: targetId,
      };
      if (targetUnit) {
        this.computeUnitPath(m, targetUnit.x, targetUnit.y);
      } else if (targetBldg) {
        const pt = this.findApproachPointForBuilding(m.x, m.y, targetBldg, m);
        this.computeUnitPath(m, pt.x, pt.y);
      }
    }
    return true;
  }

  private cmdUseAbility(player: PlayerState, unitIds: number[]): boolean {
    const units = this.getOwnedUnits(player.id, unitIds);
    if (units.length === 0) return false;

    const abilityColors: Record<UnitAbilityKind, string> = {
      shield_wall: '#60a5fa',
      cleave: '#fbbf24',
      brace_wall: '#93c5fd',
      volley_fire: '#facc15',
      spur_charge: '#fbbf24',
      hustle: '#4ade80',
      fervor: '#c084fc',
      flying_kick: '#ffe7a0',
    };
    let kicked = false;

    let activated = 0;
    let firstX = 0;
    let firstY = 0;
    let playHorn = false;

    for (const u of units) {
      const def = getUnitAbilityDef(u.type);
      if (!def || (u.abilityCooldown ?? 0) > 0) continue;
      if (def.kind === 'flying_kick') {
        kicked = kickOnCommand(this, u) || kicked;
        continue;
      }

      const activeUntil = this.tick + Math.round(def.durationSec * SIM_TICKS_PER_SECOND);
      u.abilityKind = def.kind;
      u.abilityActiveUntil = activeUntil;
      u.abilityCooldown = def.cooldownSec;

      if (def.kind === 'brace_wall') {
        u.stance = 'stand_ground';
        u.path = [];
        u.pathIndex = 0;
        u.braceTime = 0.65;
      } else if (def.kind === 'fervor') {
        for (const ally of this.units.values()) {
          if (ally.garrisonedInId !== null) continue;
          if (this.players[ally.ownerId]?.team !== player.team) continue;
          const cat = UNITS[ally.type].category;
          if (cat === 'siege' || cat === 'trade') continue;
          if (Math.hypot(ally.x - u.x, ally.y - u.y) <= 5.5) {
            ally.inspiredUntil = Math.max(ally.inspiredUntil ?? 0, activeUntil);
          }
        }
        this.addEffect('inspire', u.x, u.y, abilityColors.fervor, undefined, 28, {
          size: 5.5,
        });
      }

      this.addEffect('ability', u.x, u.y, abilityColors[def.kind], def.shortLabel, 26);
      if (def.kind !== 'hustle') {
        playHorn = true;
      }
      if (activated === 0) {
        firstX = u.x;
        firstY = u.y;
      }
      activated++;
    }

    if (activated === 0) return kicked;
    this.emitSound(playHorn ? 'horn_horn' : 'ui_click', firstX, firstY, playHorn ? 0.45 : 0.55);
    return true;
  }

  // --- Zero-Allocation Spatial Grid (used by separation steering, gates & combat queries) ---
  private rebuildUnitSpatialGrid(): void {
    const head = this.spatialHead;
    const used = this.spatialUsedCells;
    for (let i = 0; i < this.spatialUsedCount; i++) {
      head[used[i]] = -1;
    }
    this.spatialUsedCount = 0;
    const units = this.spatialUnits;
    units.length = 0;
    const gw = this.spatialGridW;
    const gh = this.spatialGridH;
    const inv = 1 / SEPARATION_CELL_SIZE;

    for (const u of this.units.values()) {
      if (u.garrisonedInId !== null || u.hp <= 0) continue;
      const idx = units.length;
      units.push(u);
      if (idx >= this.spatialNext.length) {
        const nextLen = this.spatialNext.length * 2;
        const grownNext = new Int32Array(nextLen);
        grownNext.set(this.spatialNext);
        this.spatialNext = grownNext;
        const grownX = new Float32Array(nextLen);
        grownX.set(this.spatialX);
        this.spatialX = grownX;
        const grownY = new Float32Array(nextLen);
        grownY.set(this.spatialY);
        this.spatialY = grownY;
        const grownR = new Float32Array(nextLen);
        grownR.set(this.spatialR);
        this.spatialR = grownR;
        const grownW = new Uint8Array(nextLen);
        grownW.set(this.spatialWorking);
        this.spatialWorking = grownW;
      }
      this.spatialX[idx] = u.x;
      this.spatialY[idx] = u.y;
      this.spatialR[idx] = UNITS[u.type].radius;
      this.spatialWorking[idx] = u.animState === 'gather' || u.animState === 'build' ? 1 : 0;
      let cx = Math.floor(u.x * inv);
      let cy = Math.floor(u.y * inv);
      if (cx < 0) cx = 0;
      else if (cx >= gw) cx = gw - 1;
      if (cy < 0) cy = 0;
      else if (cy >= gh) cy = gh - 1;
      const cell = cy * gw + cx;
      const prevHead = head[cell];
      if (prevHead === -1) {
        if (this.spatialUsedCount >= this.spatialUsedCells.length) {
          const grownUsed = new Int32Array(this.spatialUsedCells.length * 2);
          grownUsed.set(this.spatialUsedCells);
          this.spatialUsedCells = grownUsed;
        }
        this.spatialUsedCells[this.spatialUsedCount++] = cell;
      }
      this.spatialNext[idx] = prevHead;
      head[cell] = idx;
    }
    this.spatialGridTick = this.tick;
  }

  /** Iterates over all active, non-garrisoned living units whose spatial cell overlaps `(x, y, radius)`. */
  forEachUnitInRadius(x: number, y: number, radius: number, cb: (unit: UnitEntity) => void): void {
    if (this.spatialGridTick !== this.tick) {
      this.rebuildUnitSpatialGrid();
    }
    const gw = this.spatialGridW;
    const gh = this.spatialGridH;
    const inv = 1 / SEPARATION_CELL_SIZE;
    let minCx = Math.floor((x - radius) * inv);
    let maxCx = Math.floor((x + radius) * inv);
    let minCy = Math.floor((y - radius) * inv);
    let maxCy = Math.floor((y + radius) * inv);
    if (maxCx < 0 || maxCy < 0 || minCx >= gw || minCy >= gh) return;
    if (minCx < 0) minCx = 0;
    if (maxCx >= gw) maxCx = gw - 1;
    if (minCy < 0) minCy = 0;
    if (maxCy >= gh) maxCy = gh - 1;

    const head = this.spatialHead;
    const next = this.spatialNext;
    const units = this.spatialUnits;

    for (let cy = minCy; cy <= maxCy; cy++) {
      const row = cy * gw;
      for (let cx = minCx; cx <= maxCx; cx++) {
        let idx = head[row + cx];
        while (idx !== -1) {
          const u = units[idx];
          idx = next[idx];
          if (u.hp > 0 && u.garrisonedInId === null) {
            cb(u);
          }
        }
      }
    }
  }

  // --- Movement, Local Separation Steering, & Dynamic Gates ---
  private updateMovementAndGates(dt: number): void {
    // 1. Advance unit anim clocks and build zero-alloc spatial grid
    for (const u of this.units.values()) {
      if (!u.npc) u.animTime += dt;
    }
    this.rebuildUnitSpatialGrid();

    // 2. Update dynamic gate open/close state using tracked gates + spatial grid
    if (this.gates.size > 0) {
      const friendlySq = 2.75 * 2.75;
      const enemySq = 1.6 * 1.6;
      for (const b of this.gates) {
        if (!b.constructed) continue;
        if (b.gateLocked) {
          b.gateOpen = false;
          continue;
        }
        const gx = b.tileX + b.size * 0.5;
        const gy = b.tileY + b.sizeY * 0.5;
        const ownerTeam = this.players[b.ownerId]?.team;
        let friendlyNear = false;
        let enemyNear = false;

        this.forEachUnitInRadius(gx, gy, 2.75, (u) => {
          const dx = u.x - gx;
          const dy = u.y - gy;
          const dSq = dx * dx + dy * dy;
          if (this.getUnitTeam(u) === ownerTeam) {
            if (dSq <= friendlySq) friendlyNear = true;
          } else if (!u.npc && dSq <= enemySq) {
            enemyNear = true;
          }
        });
        b.gateOpen = friendlyNear && !enemyNear;
      }
    }

    const activeUnits = this.spatialUnits;
    const gw = this.spatialGridW;
    const gh = this.spatialGridH;
    const head = this.spatialHead;
    const next = this.spatialNext;
    const spX = this.spatialX;
    const spY = this.spatialY;
    const spR = this.spatialR;
    const spW = this.spatialWorking;
    const invCell = 1 / SEPARATION_CELL_SIZE;

    // 3. Follow A* waypoints + apply smooth boid-like separation steering
    for (let i = 0; i < activeUnits.length; i++) {
      const u = activeUnits[i];
      if (u.npc) {
        if (u.shove) {
          u.prevX = u.x;
          u.prevY = u.y;
          slide(this, u);
          u.vx = (u.x - u.prevX) / dt;
          u.vy = (u.y - u.prevY) / dt;
        }
        continue;
      }
      u.prevX = u.x;
      u.prevY = u.y;

      const player = this.players[u.ownerId];
      if (!player) continue;

      if (u.steed) moveSteed(this, u, dt);
      if (u.leap || u.shove) {
        if (u.leap) flyLeap(u, dt);
        else slide(this, u);
        u.vx = (u.x - u.prevX) / dt;
        u.vy = (u.y - u.prevY) / dt;
        continue;
      }

      if (u.knockedDownAt !== undefined) {
        u.vx = u.vy = 0;
        continue;
      }

      // Immobile when Trebuchet is unpacked or packing/unpacking
      if (u.type === 'trebuchet' && (!u.packed || (u.packTimer ?? 0) > 0)) {
        u.vx = 0;
        u.vy = 0;
        continue;
      }

      const resolved = resolveUnitStats(player, u.type);
      let moveSpeed = resolved.speed;

      // Garrisoned infantry make Battering Rams move faster!
      if (
        (u.type === 'battering_ram' || u.type === 'capped_ram') &&
        u.garrisonedUnitIds.length > 0
      ) {
        moveSpeed += 0.05 * u.garrisonedUnitIds.length;
      }

      if (u.order.formationSpeed && (u.order.type === 'move' || u.order.type === 'attack_move')) {
        moveSpeed = Math.min(moveSpeed, u.order.formationSpeed);
      }

      if (isStunned(u, this.tick)) {
        moveSpeed *= 0.38;
      } else {
        if (isAbilityActive(u, this.tick, 'spur_charge')) moveSpeed *= 1.22;
        if (isAbilityActive(u, this.tick, 'hustle')) moveSpeed *= 1.25;
        if (isAbilityActive(u, this.tick, 'shield_wall')) moveSpeed *= 0.75;
        if (isInspired(u, this.tick)) moveSpeed *= 1.1;
        // Wading a ford costs time, which makes a river worth defending.
        if (this.getTile(Math.floor(u.x), Math.floor(u.y))?.terrain === 'shallow_water') moveSpeed *= 0.78;
      }

      // If Trebuchet just finished packing while having a move/attack_move/patrol order, compute path now
      if (
        u.type === 'trebuchet' &&
        u.packed &&
        u.path.length === 0 &&
        (u.order.type === 'move' || u.order.type === 'attack_move' || u.order.type === 'patrol') &&
        u.order.targetX !== undefined &&
        u.order.targetY !== undefined
      ) {
        this.computeUnitPath(u, u.order.targetX, u.order.targetY);
      }

      let desiredDx = 0;
      let desiredDy = 0;
      let walking = false;

      if (u.path.length > 0 && u.pathIndex < u.path.length) {
        // Consume close waypoints cleanly
        while (u.pathIndex < u.path.length) {
          const wp = u.path[u.pathIndex];
          const dx = wp.x - u.x;
          const dy = wp.y - u.y;
          const distSq = dx * dx + dy * dy;
          const arrivalEps = u.pathIndex === u.path.length - 1 ? 0.11 : 0.035;
          if (distSq <= arrivalEps * arrivalEps) {
            u.pathIndex++;
          } else if (
            // Two walkers must not hold each other off the same corner forever.
            distSq < 0.09 && u.pathIndex < u.path.length - 1 && (this.tick + u.id) % 5 === 0 &&
            this.pathfinder.canTraverse(u.x, u.y, u.path[u.pathIndex + 1].x, u.path[u.pathIndex + 1].y, navigationRadius(u), true)
          ) {
            u.pathIndex++;
          } else {
            const dist = Math.sqrt(distSq);
            const step = Math.min(dist, moveSpeed * dt);
            desiredDx = (dx / dist) * step;
            desiredDy = (dy / dist) * step;
            u.facing = Math.atan2(dy, dx);
            walking = true;
            break;
          }
        }

        // Reached end of path
        if (u.pathIndex >= u.path.length) {
          u.path = [];
          u.pathIndex = 0;
          if (u.order.type === 'move' || u.order.type === 'attack_move') {
            if (u.order.finalFacing !== undefined) u.facing = u.order.finalFacing;
            u.order = { type: 'idle' };
            u.idleSinceTick = this.tick;
            u.animState = 'idle';
          } else if (
            u.order.type === 'patrol' &&
            u.order.patrolOriginX !== undefined &&
            u.order.patrolOriginY !== undefined &&
            u.order.targetX !== undefined &&
            u.order.targetY !== undefined
          ) {
            // Flip patrol endpoints and keep marching
            const nextX = u.order.patrolOriginX;
            const nextY = u.order.patrolOriginY;
            u.order.patrolOriginX = u.order.targetX;
            u.order.patrolOriginY = u.order.targetY;
            u.order.targetX = nextX;
            u.order.targetY = nextY;
            this.computeUnitPath(u, nextX, nextY);
          }
        }
      }

      // Local boid separation steering against neighboring units in 3x3 cells (packed typed arrays)
      let sepX = 0;
      let sepY = 0;
      const myR = spR[i];
      const working = spW[i] === 1;
      const desiredLen = walking ? Math.sqrt(desiredDx * desiredDx + desiredDy * desiredDy) : 0;
      const walkNx = walking ? desiredDx / Math.max(1e-5, desiredLen) : 0;
      const walkNy = walking ? desiredDy / Math.max(1e-5, desiredLen) : 0;

      const ux = spX[i];
      const uy = spY[i];
      const maxPairSep = (myR + 0.72) * 1.15;
      const maxCheckSq = walking ? 3.4 * maxPairSep * maxPairSep : maxPairSep * maxPairSep;
      const cellX = Math.max(0, Math.min(gw - 1, Math.floor(ux * invCell)));
      const cellY = Math.max(0, Math.min(gh - 1, Math.floor(uy * invCell)));
      const minCy = cellY > 0 ? cellY - 1 : 0;
      const maxCy = cellY + 1 < gh ? cellY + 1 : gh - 1;
      const minCx = cellX > 0 ? cellX - 1 : 0;
      const maxCx = cellX + 1 < gw ? cellX + 1 : gw - 1;

      for (let cy = minCy; cy <= maxCy; cy++) {
        const row = cy * gw;
        for (let cx = minCx; cx <= maxCx; cx++) {
          let nIdx = head[row + cx];
          while (nIdx !== -1) {
            const curIdx = nIdx;
            nIdx = next[curIdx];
            if (curIdx === i) continue;
            const dx = ux - spX[curIdx];
            const dy = uy - spY[curIdx];
            const dSq = dx * dx + dy * dy;
            if (dSq >= maxCheckSq) continue;
            const sepScale = working && spW[curIdx] === 1 ? 0.92 : 1.15;
            const minSep = (myR + spR[curIdx]) * sepScale;
            const minSepSq = minSep * minSep;
            // Start sidestepping before bodies overlap. Both travelers take
            // their own right, so an oncoming pair chooses opposite lanes.
            if (walking && dSq > 0.001 && dSq < 3.4 * minSepSq) {
              const ahead = -dx * walkNx - dy * walkNy;
              if (ahead > 0) {
                const side = dx * walkNy - dy * walkNx;
                if (side > -minSep && side < minSep) {
                  const other = activeUnits[curIdx];
                  const closing = (u.vx - other.vx) * walkNx + (u.vy - other.vy) * walkNy;
                  if (closing > 0.05) {
                    const weight =
                      (1 - Math.abs(side) / minSep) *
                      (1 - Math.sqrt(dSq) / (1.85 * minSep)) *
                      (side > 0.08 ? -1 : 1);
                    sepX -= walkNy * weight;
                    sepY += walkNx * weight;
                  }
                }
              }
            }
            if (dSq < minSepSq) {
              if (dSq > 1e-6) {
                const d = Math.sqrt(dSq);
                const push = (minSep - d) / (minSep * d);
                sepX += dx * push;
                sepY += dy * push;
              } else {
                // Deterministic tie-breaker if two units spawn at identical coords
                const angle = ((u.id * 2654435761) & 255) * ((Math.PI * 2) / 256);
                sepX += Math.cos(angle) * 0.5;
                sepY += Math.sin(angle) * 0.5;
              }
            }
          }
        }
      }

      // Reduce separation jitter when actively working/fighting so units stay planted on task
      const busy = working || u.animState === 'attack';
      const sepStrength = (working ? 0.2 : busy ? 0.35 : 1.35) * dt;
      const maxSepStep = moveSpeed * dt * 0.65;
      const sepLenSq = sepX * sepX + sepY * sepY;
      if (sepLenSq > 1e-10) {
        const sepLen = Math.sqrt(sepLenSq);
        const clamped = Math.min(maxSepStep, sepLen * sepStrength) / sepLen;
        desiredDx += sepX * clamped;
        desiredDy += sepY * clamped;
      }

      // Clamp after steering. Separation should never give a unit extra speed.
      const stepLenSq = desiredDx * desiredDx + desiredDy * desiredDy;
      if (stepLenSq > 1e-12) {
        const stepLength = Math.sqrt(stepLenSq);
        const magnitude = Math.min(1, (moveSpeed * dt) / stepLength);
        const nextX = Math.max(0.4, Math.min(this.mapWidth - 0.4, ux + desiredDx * magnitude));
        const nextY = Math.max(0.4, Math.min(this.mapHeight - 0.4, uy + desiredDy * magnitude));
        // Existing spawns and displaced villagers can start with a foot inside
        // a newly placed foundation. Allow them to clear it without trapping them.
        const r = navigationRadius(u);
        const radius = this.canStandForTeam(ux, uy, r, player.team) ? r : 0;
        if (this.canStandForTeam(nextX, nextY, radius, player.team)) {
          u.x = nextX;
          u.y = nextY;
        } else {
          const openX = this.canStandForTeam(nextX, uy, radius, player.team);
          const openY = this.canStandForTeam(ux, nextY, radius, player.team);
          if (openX && (!openY || Math.abs(desiredDx) >= Math.abs(desiredDy))) u.x = nextX;
          else if (openY) u.y = nextY;
          // A building, locked gate or crowd may have obstructed the old route.
          if (walking && (this.tick + u.id) % 8 === 0) {
            const end = u.path[u.path.length - 1];
            this.computeUnitPath(u, end.x, end.y);
            if (!u.path.length && (u.order.type === 'move' || u.order.type === 'attack_move')) {
              u.order = { type: 'idle' };
              u.idleSinceTick = this.tick;
              walking = false;
            }
          }
        }
      }

      u.vx = (u.x - u.prevX) / dt;
      u.vy = (u.y - u.prevY) / dt;

      if (walking && u.vx * u.vx + u.vy * u.vy > 0.000625) {
        u.facing = Math.atan2(u.vy, u.vx);
        u.animState = 'walk';
      } else if (u.animState === 'walk') {
        u.animState = 'idle';
      }

      // Keep garrisoned infantry synced with Ram position
      if (u.garrisonedUnitIds.length > 0) {
        for (const gid of u.garrisonedUnitIds) {
          const gu = this.units.get(gid);
          if (gu) {
            gu.x = u.x;
            gu.y = u.y;
          }
        }
      }
    }

    // Refresh spatial grid with post-movement coordinates so CombatSystem queries are 100% exact
    this.rebuildUnitSpatialGrid();
  }

  /** Is this ground a unit could stand on? */
  canStand(unit: UnitEntity, x: number, y: number): boolean {
    return x > 0.5 && y > 0.5 && x < this.mapWidth - 0.5 && y < this.mapHeight - 0.5 &&
      this.canStandForTeam(x, y, navigationRadius(unit), this.players[unit.ownerId]?.team ?? -1);
  }

  private canStandForTeam(x: number, y: number, r: number, team: number): boolean {
    return this.isPositionPassableForTeam(x - r, y - r, team)
      && this.isPositionPassableForTeam(x + r, y - r, team)
      && this.isPositionPassableForTeam(x - r, y + r, team)
      && this.isPositionPassableForTeam(x + r, y + r, team);
  }

  private isPositionPassableForTeam(x: number, y: number, team: number): boolean {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const bState = this.pathfinder.getBlocked(tx, ty);
    if (bState === 0) return true;
    if (bState === 1) return false;

    // Gate tile (2): passable only if owned by same team and unlocked
    for (const b of this.gates) {
      if (tx >= b.tileX && tx < b.tileX + b.size && ty >= b.tileY && ty < b.tileY + b.sizeY) {
        if (b.gateLocked) return false;
        return this.players[b.ownerId]?.team === team;
      }
    }
    return true;
  }

  /** One worker goes into a place of the town and stays until he is called out. */
  private cmdVisit(player: PlayerState, unitId: number, place: string, hurry = false): boolean {
    const u = this.units.get(unitId);
    if (!u || u.ownerId !== player.id || u.type !== 'villager') return false;
    let p: TownPlace | undefined;
    if (place === 'home') {
      const home = pickHome(this.buildings.values(), this.units.values(), u);
      if (!home) return false;
      u.homeId = home.id;
      p = placesOf(home).find((q) => q.kind === 'ev');
    } else p = findPlace(this.buildings, place);
    if (!p || this.players[this.buildings.get(p.buildingId)!.ownerId]?.team !== player.team) return false;
    if (u.visit?.inside && u.visit.place === p.id) return true;
    if (u.garrisonedInId !== null) {
      if (!u.visit) return false;
      this.bringOut(u);
    }
    u.queued = undefined;
    u.visit = { place: p.id, inside: false, since: this.tick };
    const door = this.doorOf(p, u);
    u.order = { type: 'visit', targetEntityId: p.buildingId, targetX: door.x, targetY: door.y };
    if (hurry) {
      u.x = u.prevX = door.x;
      u.y = u.prevY = door.y;
      u.path = [];
      this.enterPlace(u, p);
      return true;
    }
    this.computeUnitPath(u, door.x, door.y);
    return true;
  }

  private cmdLeavePlace(player: PlayerState, unitId: number): boolean {
    const u = this.units.get(unitId);
    if (!u || u.ownerId !== player.id || !u.visit) return false;
    if (u.garrisonedInId !== null) this.bringOut(u);
    u.visit = undefined;
    u.order = { type: 'idle' };
    u.path = [];
    return true;
  }

  /** Ground in front of the door where one can stand. */
  private doorOf(p: TownPlace, u: UnitEntity): Vec2 {
    for (let r = 0; r <= 3; r += 0.5) {
      const n = r === 0 ? 1 : 12;
      for (let i = 0; i < n; i++) {
        const a = Math.PI / 2 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * ((Math.PI * 2) / n);
        const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
        if (this.canStandForTeam(x, y, 0.3, this.players[u.ownerId].team)) return { x, y };
      }
    }
    return this.findApproachPointForBuilding(u.x, u.y, this.buildings.get(p.buildingId)!, u);
  }

  private enterPlace(u: UnitEntity, p: TownPlace): void {
    u.visit = { place: p.id, inside: true, since: this.tick };
    u.vx = u.vy = 0;
    u.path = [];
    u.pathIndex = 0;
    u.animState = 'idle';
    u.order = { type: 'idle', resourceFallbackType: u.order.resourceFallbackType };
    if (!p.indoors) return;
    const b = this.buildings.get(p.buildingId)!;
    u.garrisonedInId = b.id;
    b.garrisonedUnitIds.push(u.id);
  }

  /** Back onto the street in front of the door. */
  private bringOut(u: UnitEntity): void {
    const b = u.garrisonedInId === null ? undefined : this.buildings.get(u.garrisonedInId);
    const p = u.visit && findPlace(this.buildings, u.visit.place);
    if (b) b.garrisonedUnitIds = b.garrisonedUnitIds.filter((id) => id !== u.id);
    u.garrisonedInId = null;
    u.visit = undefined;
    const at = p ? this.doorOf(p, u) : b ? this.findBuildingSpawnPosition(b) : u;
    u.x = u.prevX = at.x;
    u.y = u.prevY = at.y;
    u.path = [];
    u.pathIndex = 0;
    u.animState = 'idle';
  }

  private updateVisits(): void {
    for (const u of this.units.values()) {
      if (!u.visit || u.visit.inside) continue;
      if (u.order.type !== 'visit') { u.visit = undefined; continue; }
      const p = findPlace(this.buildings, u.visit.place);
      if (!p) { u.visit = undefined; u.order = { type: 'idle' }; u.path = []; continue; }
      const d = Math.hypot((u.order.targetX ?? p.x) - u.x, (u.order.targetY ?? p.y) - u.y);
      if (d < 0.7 || (u.path.length === 0 && d < 2.2)) this.enterPlace(u, p);
      else if (u.path.length === 0) {
        const door = this.doorOf(p, u);
        u.order.targetX = door.x;
        u.order.targetY = door.y;
        this.computeUnitPath(u, door.x, door.y);
        // no way there at all: he gives up
        if (u.path.length === 0) { u.visit = undefined; u.order = { type: 'idle' }; }
      }
    }
  }

  private updateGarrisonArrivals(): void {
    for (const u of this.units.values()) {
      if (u.garrisonedInId !== null || u.order.type !== 'garrison') continue;
      const targetId = u.order.targetEntityId;
      if (targetId === undefined) {
        u.order = { type: 'idle' };
        continue;
      }

      const bldg = this.buildings.get(targetId);
      if (bldg && bldg.ownerId === u.ownerId && bldg.constructed) {
        const cap = BUILDINGS[bldg.type].garrisonCapacity ?? 0;
        if (bldg.garrisonedUnitIds.length >= cap) {
          u.order = { type: 'idle' };
          u.path = [];
          continue;
        }
        const edgeDist = this.distToBuildingEdge(u.x, u.y, bldg);
        if (edgeDist <= 0.72) {
          u.garrisonedInId = bldg.id;
          u.x = bldg.tileX + bldg.size * 0.5;
          u.y = bldg.tileY + bldg.sizeY * 0.5;
          u.vx = 0;
          u.vy = 0;
          u.path = [];
          u.pathIndex = 0;
          u.animState = 'idle';
          bldg.garrisonedUnitIds.push(u.id);
        } else if (u.path.length === 0) {
          const pt = this.findApproachPointForBuilding(u.x, u.y, bldg, u);
          if (Math.hypot(pt.x - u.x, pt.y - u.y) <= 0.35 && edgeDist <= 1.35) {
            u.garrisonedInId = bldg.id;
            u.x = bldg.tileX + bldg.size * 0.5;
            u.y = bldg.tileY + bldg.sizeY * 0.5;
            u.vx = 0;
            u.vy = 0;
            u.path = [];
            u.pathIndex = 0;
            u.animState = 'idle';
            bldg.garrisonedUnitIds.push(u.id);
          } else {
            this.computeUnitPath(u, pt.x, pt.y);
          }
        }
        continue;
      }

      const ram = this.units.get(targetId);
      if (
        ram &&
        ram.ownerId === u.ownerId &&
        ram.garrisonedInId === null &&
        (ram.type === 'battering_ram' || ram.type === 'capped_ram')
      ) {
        const cap = UNITS[ram.type].garrisonCapacity ?? 4;
        if (ram.garrisonedUnitIds.length >= cap) {
          u.order = { type: 'idle' };
          u.path = [];
          continue;
        }
        if (Math.hypot(ram.x - u.x, ram.y - u.y) <= 1.45) {
          u.garrisonedInId = ram.id;
          u.x = ram.x;
          u.y = ram.y;
          u.vx = 0;
          u.vy = 0;
          u.path = [];
          u.pathIndex = 0;
          u.animState = 'idle';
          ram.garrisonedUnitIds.push(u.id);
        } else if (u.path.length === 0) {
          this.computeUnitPath(u, ram.x, ram.y);
        }
        continue;
      }

      u.order = { type: 'idle' };
      u.path = [];
    }
  }

  private updateRelicIncome(dt: number): void {
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.defeated || p.relicsHeld <= 0) continue;
      this.relicGoldAccum[i] =
        (this.relicGoldAccum[i] ?? 0) + p.relicsHeld * RELIC_GOLD_PER_SEC * dt;
      if (this.relicGoldAccum[i] >= 1) {
        const whole = Math.floor(this.relicGoldAccum[i]);
        this.relicGoldAccum[i] -= whole;
        p.resources.gold += whole;
        p.stats.goldCollected += whole;
      }
    }
  }

  private updatePassiveBuildingIncome(dt: number): void {
    for (const b of this.buildings.values()) {
      if (!b.constructed) continue;
      const p = this.players[b.ownerId];
      if (!p || p.defeated) continue;
      const income = getBuildingPassiveIncome(b.type, p.civ);
      if (!income) continue;
      let acc = this.passiveIncomeAccum[b.ownerId];
      if (!acc) {
        acc = { food: 0, wood: 0, gold: 0, stone: 0 };
        this.passiveIncomeAccum[b.ownerId] = acc;
      }
      if (income.food) {
        acc.food += income.food * dt;
        if (acc.food >= 1) {
          const whole = Math.floor(acc.food);
          acc.food -= whole;
          p.resources.food += whole;
          p.stats.foodCollected += whole;
        }
      }
      if (income.wood) {
        acc.wood += income.wood * dt;
        if (acc.wood >= 1) {
          const whole = Math.floor(acc.wood);
          acc.wood -= whole;
          p.resources.wood += whole;
          p.stats.woodCollected += whole;
        }
      }
      if (income.gold) {
        acc.gold += income.gold * dt;
        if (acc.gold >= 1) {
          const whole = Math.floor(acc.gold);
          acc.gold -= whole;
          p.resources.gold += whole;
          p.stats.goldCollected += whole;
        }
      }
      if (income.stone) {
        acc.stone += income.stone * dt;
        if (acc.stone >= 1) {
          const whole = Math.floor(acc.stone);
          acc.stone -= whole;
          p.resources.stone += whole;
          p.stats.stoneCollected += whole;
        }
      }
    }
  }

  private checkVictoryConditions(): void {
    if (this.winnerTeam !== null) return;

    // 1. Conquest defeat check
    for (const p of this.players) {
      if (p.defeated) continue;

      let unitCount = 0;
      for (const u of this.units.values()) {
        if (u.ownerId === p.id) {
          unitCount++;
          break;
        }
      }

      let prodBuildingCount = 0;
      if (unitCount === 0) {
        for (const b of this.buildings.values()) {
          if (b.ownerId === p.id && PRODUCTION_BUILDING_TYPES.has(b.type)) {
            prodBuildingCount++;
            break;
          }
        }
      }

      if (unitCount === 0 && prodBuildingCount === 0) {
        p.defeated = true;
        this.addAlert(`${p.name} has been defeated!`, 'danger');
      }
    }

    const aliveTeams = new Set<number>();
    for (const p of this.players) {
      if (!p.defeated) aliveTeams.add(p.team);
    }

    if (aliveTeams.size === 1) {
      const [winner] = aliveTeams;
      this.declareWinner(winner, 'Conquest Victory');
      return;
    }

    // 2. Standard mode: Relic Victory & Wonder Victory (200s countdowns)
    if (this.config.victoryMode === 'standard') {
      for (const p of this.players) {
        if (p.defeated) continue;

        // Relic Victory
        if (this.totalRelicsInMatch > 0 && p.relicsHeld >= this.totalRelicsInMatch) {
          if (p.relicCountdownStartTick === null) {
            p.relicCountdownStartTick = this.tick;
            this.addAlert(
              `${p.name} controls all Relics! Relic Victory in 200 seconds!`,
              'warning'
            );
          } else if (this.tick - p.relicCountdownStartTick >= VICTORY_COUNTDOWN_TICKS) {
            this.declareWinner(p.team, 'Relic Victory');
            return;
          }
        } else if (p.relicCountdownStartTick !== null) {
          p.relicCountdownStartTick = null;
        }

        // Wonder Victory
        let hasConstructedWonder = false;
        for (const b of this.buildings.values()) {
          if (b.ownerId === p.id && b.type === 'wonder' && b.constructed) {
            hasConstructedWonder = true;
            break;
          }
        }
        if (hasConstructedWonder && p.wonderBuiltTick !== null) {
          if (this.tick - p.wonderBuiltTick >= VICTORY_COUNTDOWN_TICKS) {
            this.declareWinner(p.team, 'Wonder Victory');
            return;
          }
        } else if (!hasConstructedWonder && p.wonderBuiltTick !== null) {
          p.wonderBuiltTick = null;
        }
      }
    }
  }

  private declareWinner(team: number, reason: string): void {
    this.winnerTeam = team;
    this.victoryReason = reason;
    const humanWon = this.players[this.humanPlayerId]?.team === team;
    this.emitSound(humanWon ? 'victory' : 'defeat', undefined, undefined, 1.0);
    this.addAlert(
      humanWon ? `Victory! (${reason})` : `Defeat! (${reason})`,
      'victory'
    );
  }

  // --- Fog of War ---
  private updateFogOfWar(onlyPlayerId?: number): void {
    const buf = this.visionSourcesBuf;
    // Torches light the walls, but a soldier in the field sees less after dark.
    const night = this.config.daylight === 'cycle' ? nightAt(hourAt(this.tick)) : this.config.daylight === 'night' ? 1 : 0;
    for (const player of this.players) {
      if (onlyPlayerId !== undefined && player.id !== onlyPlayerId) continue;
      let count = 0;
      const pushSrc = (x: number, y: number, los: number): void => {
        if (count < buf.length) {
          const slot = buf[count++];
          slot.x = x;
          slot.y = y;
          slot.los = los;
        } else {
          buf.push({ x, y, los });
          count++;
        }
      };

      for (const u of this.units.values()) {
        if (u.ownerId !== player.id || u.garrisonedInId !== null) continue;
        const stats = resolveUnitStats(player, u.type);
        pushSrc(u.x, u.y, night > 0 ? sightAtNight(stats.los, night) : stats.los);
      }

      for (const b of this.buildings.values()) {
        if (b.ownerId !== player.id) continue;
        const stats = resolveBuildingStats(player, b.type);
        const los = b.constructed ? stats.los : Math.min(4, stats.los);
        pushSrc(b.tileX + b.size * 0.5, b.tileY + b.sizeY * 0.5, los);
      }

      // Captured herdable sheep provide small vision (tracked set of ~12 sheep instead of 15,000 resources)
      for (const r of this.sheepNodes) {
        if (!r.depleted && r.ownerId === player.id) {
          pushSrc(r.x, r.y, 3);
        }
      }

      buf.length = count;
      this.fogOfWar.updateVisibility(player.id, buf);
    }
  }

  // --- Tracked Entity & Spatial Bucket Helpers ---
  registerNpcUnit(unit: UnitEntity): void {
    this.units.set(unit.id, unit);
    this.npcUnits.add(unit);
  }

  registerResourceNode(node: ResourceNodeEntity): void {
    this.resources.set(node.id, node);
    if (!node.depleted) {
      if (node.type === 'relic') {
        this.relicNodes.add(node);
      } else if (node.type === 'sheep') {
        this.sheepNodes.add(node);
      } else if (node.type === 'boar') {
        this.boarNodes.add(node);
      } else {
        const bx = Math.max(0, Math.min(this.resBucketW - 1, node.tileX >> this.resBucketShift));
        const by = Math.max(0, Math.min(this.resBucketH - 1, node.tileY >> this.resBucketShift));
        this.resBuckets[by * this.resBucketW + bx].push(node);
      }
    }
    this.resourceVersion++;
  }

  removeResourceNode(node: ResourceNodeEntity): void {
    node.depleted = true;
    this.resources.delete(node.id);
    if (node.type === 'relic') {
      this.relicNodes.delete(node);
    } else if (node.type === 'sheep') {
      this.sheepNodes.delete(node);
    } else if (node.type === 'boar') {
      this.boarNodes.delete(node);
    } else {
      const bx = Math.max(0, Math.min(this.resBucketW - 1, node.tileX >> this.resBucketShift));
      const by = Math.max(0, Math.min(this.resBucketH - 1, node.tileY >> this.resBucketShift));
      const bucket = this.resBuckets[by * this.resBucketW + bx];
      const idx = bucket.indexOf(node);
      if (idx !== -1) {
        bucket[idx] = bucket[bucket.length - 1];
        bucket.pop();
      }
    }
    this.resourceVersion++;
  }

  /** Iterates all active non-depleted resources whose spatial bucket overlaps `(x, y, radius)`. */
  forEachResourceInRadius(
    x: number,
    y: number,
    radius: number,
    resType: ResourceType | null,
    cb: (node: ResourceNodeEntity) => void
  ): void {
    const bx0 = Math.max(0, Math.floor(x - radius) >> this.resBucketShift);
    const bx1 = Math.min(this.resBucketW - 1, Math.floor(x + radius) >> this.resBucketShift);
    const by0 = Math.max(0, Math.floor(y - radius) >> this.resBucketShift);
    const by1 = Math.min(this.resBucketH - 1, Math.floor(y + radius) >> this.resBucketShift);
    const buckets = this.resBuckets;
    const bw = this.resBucketW;

    for (let by = by0; by <= by1; by++) {
      const row = by * bw;
      for (let bx = bx0; bx <= bx1; bx++) {
        const bucket = buckets[row + bx];
        for (let i = 0; i < bucket.length; i++) {
          const n = bucket[i];
          if (n.depleted || n.amount <= 0) continue;
          if (resType !== null && n.resourceType !== resType) continue;
          cb(n);
        }
      }
    }

    if (resType === null || resType === 'food') {
      for (const n of this.sheepNodes) {
        if (!n.depleted && n.amount > 0 && Math.abs(n.x - x) <= radius && Math.abs(n.y - y) <= radius) {
          cb(n);
        }
      }
      for (const n of this.boarNodes) {
        if (!n.depleted && n.amount > 0 && Math.abs(n.x - x) <= radius && Math.abs(n.y - y) <= radius) {
          cb(n);
        }
      }
    }
    if (resType === null) {
      for (const n of this.relicNodes) {
        if (!n.depleted && n.amount > 0 && Math.abs(n.x - x) <= radius && Math.abs(n.y - y) <= radius) {
          cb(n);
        }
      }
    }
  }

  private registerBuildingTracking(b: BuildingEntity): void {
    if (b.type === 'gate') this.gates.add(b);
    const def = BUILDINGS[b.type];
    if ((def.attack ?? 0) > 0) this.defensiveBuildings.add(b);
    if (def.dropOffFor && def.dropOffFor.length > 0) this.dropOffBuildings.add(b);
    const w = this.mapWidth;
    const h = this.mapHeight;
    const x0 = Math.max(0, b.tileX);
    const y0 = Math.max(0, b.tileY);
    const x1 = Math.min(w, b.tileX + b.size);
    const y1 = Math.min(h, b.tileY + b.sizeY);
    for (let ty = y0; ty < y1; ty++) {
      const row = ty * w;
      for (let tx = x0; tx < x1; tx++) {
        this.buildingGrid[row + tx] = b.id;
      }
    }
  }

  private unregisterBuildingTracking(b: BuildingEntity): void {
    if (b.type === 'gate') this.gates.delete(b);
    this.defensiveBuildings.delete(b);
    this.dropOffBuildings.delete(b);
    const w = this.mapWidth;
    const h = this.mapHeight;
    const x0 = Math.max(0, b.tileX);
    const y0 = Math.max(0, b.tileY);
    const x1 = Math.min(w, b.tileX + b.size);
    const y1 = Math.min(h, b.tileY + b.sizeY);
    for (let ty = y0; ty < y1; ty++) {
      const row = ty * w;
      for (let tx = x0; tx < x1; tx++) {
        if (this.buildingGrid[row + tx] === b.id) {
          this.buildingGrid[row + tx] = 0;
        }
      }
    }
  }

  private hasBuildingInRect(tileX: number, tileY: number, size: number, sizeY: number, padding = 0): boolean {
    const w = this.mapWidth;
    const h = this.mapHeight;
    const x0 = Math.max(0, tileX - padding);
    const y0 = Math.max(0, tileY - padding);
    const x1 = Math.min(w, tileX + size + padding);
    const y1 = Math.min(h, tileY + sizeY + padding);
    const grid = this.buildingGrid;
    for (let ty = y0; ty < y1; ty++) {
      const row = ty * w;
      for (let tx = x0; tx < x1; tx++) {
        if (grid[row + tx] !== 0) return true;
      }
    }
    return false;
  }

  // --- Entity Creation, Destruction & Helpers ---
  allocateId(): number {
    return this.nextEntityId++;
  }

  allocateEntityId(): number {
    return this.nextEntityId++;
  }

  setTownBall(ball: TownBallState | null): void {
    this.townBall = ball;
  }

  getUnitTeam(unit: UnitEntity): number {
    const id = unit.npc ? unit.npc.factionId : unit.ownerId;
    return this.players[id]?.team ?? -1;
  }

  getUnitFactionPlayer(unit: UnitEntity): PlayerState | undefined {
    const id = unit.npc ? unit.npc.factionId : unit.ownerId;
    return this.players[id];
  }

  spawnUnit(
    playerId: number,
    unitType: UnitTypeId,
    x: number,
    y: number
  ): UnitEntity | null {
    const player = this.players[playerId];
    if (!player) return null;

    const effective = getEffectiveUnitType(player, unitType);
    const stats = resolveUnitStats(player, effective);
    const cx = Math.max(0.5, Math.min(this.mapWidth - 0.5, x));
    const cy = Math.max(0.5, Math.min(this.mapHeight - 0.5, y));

    const unit: UnitEntity = {
      kind: 'unit',
      id: this.allocateId(),
      ownerId: playerId,
      type: effective,
      x: cx,
      y: cy,
      prevX: cx,
      prevY: cy,
      vx: 0,
      vy: 0,
      facing: 0,
      hp: stats.hp,
      maxHp: stats.hp,
      stance: effective === 'villager' ? 'defensive' : 'aggressive',
      animState: 'idle',
      animTime: 0,
      order: { type: 'idle' },
      path: [],
      pathIndex: 0,
      attackCooldown: 0,
      gatherTimer: 0,
      carryType: null,
      carryAmount: 0,
      carryingRelic: false,
      faith: 100,
      conversionProgress: 0,
      garrisonedInId: null,
      garrisonedUnitIds: [],
      packed: effective === 'trebuchet' ? true : undefined,
      packTimer: effective === 'trebuchet' ? 0 : undefined,
      lastDamagedTick: -1000,
      idleSinceTick: this.tick,
      homeX: cx,
      homeY: cy,
      hitFlashTimer: 0,
    };

    this.units.set(unit.id, unit);
    this.recalculatePlayerPop(playerId);
    return unit;
  }

  createBuildingEntity(
    playerId: number,
    buildingType: BuildingTypeId,
    tileX: number,
    tileY: number,
    constructed: boolean,
    gateOrientation?: GateOrientation,
    model?: { skin: string; offX: number; offY: number }
  ): BuildingEntity {
    const player = this.players[playerId];
    const effective = getEffectiveBuildingType(player, buildingType);
    const def = BUILDINGS[effective];
    const stats = resolveBuildingStats(player, effective);
    const id = this.allocateId();
    if (!model) {
      const skin = nextSkin(this.buildings.values(), effective, playerId, player.civ);
      if (skin) {
        const off = skinOffset(skin);
        model = { skin, offX: off.x, offY: off.y };
      }
    }
    const plot = model ? TOWN_SKINS[model.skin]! : { w: def.size, h: def.size };

    const bldg: BuildingEntity = {
      kind: 'building',
      id,
      ownerId: playerId,
      type: effective,
      tileX,
      tileY,
      size: plot.w,
      sizeY: plot.h,
      ...model,
      hp: constructed ? stats.hp : Math.max(1, Math.round(stats.hp * 0.05)),
      maxHp: stats.hp,
      constructed,
      buildProgress: constructed ? 1 : 0,
      queue: [],
      rallyPoint: null,
      garrisonedUnitIds: [],
      relicsGarrisoned: 0,
      attackCooldown: 0,
      farmFoodRemaining: def.isFarm && constructed ? getFarmMaxFood(player) : undefined,
      gateLocked: def.isGate ? false : undefined,
      gateOpen: def.isGate ? false : undefined,
      gateOrientation: def.isGate ? (gateOrientation ?? 'ne_sw') : undefined,
      lastDamagedTick: -1000,
      hitFlashTimer: 0,
    };

    this.buildings.set(bldg.id, bldg);
    this.registerBuildingTracking(bldg);

    // Update pathfinder footprint (Farms are passable; constructed unlocked Gates are state 2; others are 1)
    if (!def.isFarm) {
      const state = def.isGate && constructed ? 2 : 1;
      this.blockBuilding(bldg, state);
      if (player.civ === 'turkiye' && !this.layingTown) {
        this.urbanizeAroundTurkishBuilding(bldg);
      }
    } else {
      // Paint farm_soil terrain under farm
      for (let dy = 0; dy < def.size; dy++) {
        for (let dx = 0; dx < def.size; dx++) {
          const t = this.getTile(tileX + dx, tileY + dy);
          if (t) t.terrain = 'farm_soil';
        }
      }
    }

    if (constructed) {
      this.recalculatePlayerPop(playerId);
    }

    return bldg;
  }

  killUnit(unitId: number, attackerOwnerId: number): void {
    const unit = this.units.get(unitId);
    if (!unit) return;

    // Eject any infantry garrisoned inside a dying Ram
    if (unit.garrisonedUnitIds.length > 0) {
      this.ejectGarrisonedUnitsFromRam(unit);
    }

    // Drop Relic if Monk was carrying one
    if (unit.carryingRelic) {
      this.dropRelicAt(unit.x, unit.y);
    }

    // Remove from any garrison container
    if (unit.garrisonedInId !== null) {
      const containerB = this.buildings.get(unit.garrisonedInId);
      if (containerB) {
        const idx = containerB.garrisonedUnitIds.indexOf(unit.id);
        if (idx !== -1) containerB.garrisonedUnitIds.splice(idx, 1);
      }
      const containerU = this.units.get(unit.garrisonedInId);
      if (containerU) {
        const idx = containerU.garrisonedUnitIds.indexOf(unit.id);
        if (idx !== -1) containerU.garrisonedUnitIds.splice(idx, 1);
      }
    }

    const isNpc = Boolean(unit.npc);
    if (!isNpc) {
      const owner = this.players[unit.ownerId];
      if (owner) {
        owner.stats.unitsLost++;
      }
      if (attackerOwnerId >= 0 && this.players[attackerOwnerId] && attackerOwnerId !== unit.ownerId) {
        this.players[attackerOwnerId].stats.unitsKilled++;
      }
    }

    unit.hp = 0;
    if (this.directControlUnitId === unitId) {
      this.directControlUnitId = null;
    }
    this.units.delete(unitId);
    if (isNpc) {
      this.npcUnits.delete(unit);
    }
    this.walledIn.delete(unitId);
    this.lastPathAttempt.delete(unitId);
    if (!isNpc) {
      this.recalculatePlayerPop(unit.ownerId);
    }

    this.addEffect('blood', unit.x, unit.y, '#dc2626', undefined, 20);
    this.addEffect('unit_death', unit.x, unit.y, undefined, undefined, 240, {
      entityType: unit.type,
      ownerId: unit.npc ? unit.npc.factionId : unit.ownerId,
      angle: unit.facing,
      townsfolk: unit.npc?.style,
      scale: unit.npc?.scale,
    });
    this.emitSound('unit_death', unit.x, unit.y, 0.55);

    if (unit.steed) {
      this.addEffect('steed_flees', unit.steed.x, unit.steed.y, undefined, undefined, 70, { angle: unit.steed.facing, ownerId: unit.ownerId });
    }
    if ((isHero(unit.type) || unit.type === 'tokatci') && unit.ownerId === this.humanPlayerId) {
      const sameCharacter = unit.type === 'tokatci' ? (id: string) => id === 'tokatci' : isHero;
      const anyLeft = [...this.units.values()].some((u) => u.ownerId === this.humanPlayerId && sameCharacter(u.type));
      if (!anyLeft) {
        this.addAlert(`${UNITS[unit.type].name} has fallen. Train more at the Town Center.`, 'danger', unit.x, unit.y);
      }
    }
  }

  removeBuilding(buildingId: number, exploded: boolean, attackerOwnerId = -1): void {
    const bldg = this.buildings.get(buildingId);
    if (!bldg) return;

    const def = BUILDINGS[bldg.type];
    const owner = this.players[bldg.ownerId];

    // Release any researching tech flags in this building's queue
    if (owner) {
      for (const q of bldg.queue) {
        if (q.kind === 'tech') {
          const idx = owner.researchingTechs.indexOf(q.id as TechId);
          if (idx !== -1) owner.researchingTechs.splice(idx, 1);
        }
      }
    }

    // Eject garrisoned units safely
    if (bldg.garrisonedUnitIds.length > 0) {
      this.ejectGarrisonedUnitsFromBuilding(bldg);
    }

    // Drop any garrisoned Relics from a destroyed Monastery
    if (bldg.relicsGarrisoned > 0) {
      const cx = bldg.tileX + bldg.size * 0.5;
      const cy = bldg.tileY + bldg.sizeY * 0.5;
      for (let i = 0; i < bldg.relicsGarrisoned; i++) {
        this.dropRelicAt(cx + (i - 0.5) * 0.8, cy + 0.5);
      }
      bldg.relicsGarrisoned = 0;
    }

    // Unblock footprint (or turn expired farm soil back into plowed dirt)
    if (!def.isFarm) {
      this.blockBuilding(bldg, 0);
    } else {
      for (let dy = 0; dy < bldg.sizeY; dy++) {
        for (let dx = 0; dx < bldg.size; dx++) {
          const t = this.getTile(bldg.tileX + dx, bldg.tileY + dy);
          if (t && t.terrain === 'farm_soil') {
            t.terrain = 'dirt';
          }
        }
      }
    }

    this.buildings.delete(buildingId);
    this.unregisterBuildingTracking(bldg);

    if (owner) {
      this.recalculatePlayerPop(owner.id);
      this.recalculatePlayerRelics(owner.id);
      if (bldg.type === 'wonder') {
        owner.wonderBuiltTick = null;
      }
    }

    if (
      attackerOwnerId >= 0 &&
      this.players[attackerOwnerId] &&
      attackerOwnerId !== bldg.ownerId
    ) {
      this.players[attackerOwnerId].stats.buildingsRazed++;
    }

    if (exploded) {
      const cx = bldg.tileX + bldg.size * 0.5;
      const cy = bldg.tileY + bldg.sizeY * 0.5;
      const arch = owner ? CIVS[owner.civ].architecture : 'west_europe';
      this.addEffect('building_collapse', cx, cy, '#f97316', undefined, 60, {
        entityType: bldg.type,
        size: bldg.size,
        arch,
        ownerId: bldg.ownerId,
      });
      const isMajor =
        bldg.size >= 3 ||
        bldg.type === 'castle' ||
        bldg.type === 'town_center' ||
        bldg.type === 'wonder';
      this.emitSound(
        isMajor ? 'castle_crumble' : 'building_collapse',
        cx,
        cy,
        isMajor ? 0.95 : 0.8
      );
    }
  }

  private dropRelicAt(x: number, y: number): void {
    const safe = this.findSafeSpawnNear(x, y);
    const tx = Math.floor(safe.x);
    const ty = Math.floor(safe.y);
    const relic: ResourceNodeEntity = {
      kind: 'resource',
      id: this.allocateId(),
      type: 'relic',
      resourceType: 'relic',
      x: tx + 0.5,
      y: ty + 0.5,
      tileX: tx,
      tileY: ty,
      amount: 1,
      maxAmount: 1,
      ownerId: -1,
      depleted: false,
      variant: 0,
    };
    this.registerResourceNode(relic);
  }

  private ejectGarrisonedUnitsFromBuilding(bldg: BuildingEntity): UnitEntity[] {
    const released: UnitEntity[] = [];
    const ids = [...bldg.garrisonedUnitIds];
    bldg.garrisonedUnitIds = [];

    for (const uid of ids) {
      const u = this.units.get(uid);
      if (!u) continue;
      const pos = this.findBuildingSpawnPosition(bldg);
      u.garrisonedInId = null;
      u.visit = undefined;
      u.x = pos.x;
      u.y = pos.y;
      u.prevX = pos.x;
      u.prevY = pos.y;
      u.order = { type: 'idle', resourceFallbackType: u.order.resourceFallbackType };
      u.path = [];
      u.pathIndex = 0;
      u.animState = 'idle';
      released.push(u);
    }
    return released;
  }

  private ejectGarrisonedUnitsFromRam(ram: UnitEntity): UnitEntity[] {
    const released: UnitEntity[] = [];
    const ids = [...ram.garrisonedUnitIds];
    ram.garrisonedUnitIds = [];

    for (let i = 0; i < ids.length; i++) {
      const u = this.units.get(ids[i]);
      if (!u) continue;
      const angle = (i / Math.max(1, ids.length)) * Math.PI * 2;
      const pos = this.findSafeSpawnNear(ram.x + Math.cos(angle) * 0.8, ram.y + Math.sin(angle) * 0.8);
      u.garrisonedInId = null;
      u.x = pos.x;
      u.y = pos.y;
      u.prevX = pos.x;
      u.prevY = pos.y;
      u.order = { type: 'idle' };
      u.path = [];
      u.pathIndex = 0;
      u.animState = 'idle';
      released.push(u);
    }
    return released;
  }

  recalculatePlayerPop(playerId: number): void {
    const p = this.players[playerId];
    if (!p) return;

    let pop = 0;
    for (const u of this.units.values()) {
      if (u.ownerId === playerId) pop++;
    }

    // Starting with Tokatçı brings one housing slot so a classic start
    // with both characters still fits under the Town Center's population cap.
    let cap = this.config.tokatci && playerId === this.humanPlayerId ? 1 : 0;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId || !b.constructed) continue;
      cap += BUILDINGS[b.type].popProvided ?? 0;
    }

    p.pop = pop;
    p.popCap = Math.min(p.maxPopCap, cap);
  }

  recalculatePlayerRelics(playerId: number): void {
    const p = this.players[playerId];
    if (!p) return;
    let total = 0;
    for (const b of this.buildings.values()) {
      if (b.ownerId === playerId && b.constructed && b.type === 'monastery') {
        total += b.relicsGarrisoned;
      }
    }
    p.relicsHeld = total;
  }

  // --- Resource & Cost Helpers ---
  canAfford(playerId: number, cost: ResourceCost): boolean {
    const p = this.players[playerId];
    if (!p) return false;
    if ((cost.food ?? 0) > p.resources.food) return false;
    if ((cost.wood ?? 0) > p.resources.wood) return false;
    if ((cost.gold ?? 0) > p.resources.gold) return false;
    if ((cost.stone ?? 0) > p.resources.stone) return false;
    return true;
  }

  spendResources(playerId: number, cost: ResourceCost): void {
    const p = this.players[playerId];
    if (!p) return;
    p.resources.food -= cost.food ?? 0;
    p.resources.wood -= cost.wood ?? 0;
    p.resources.gold -= cost.gold ?? 0;
    p.resources.stone -= cost.stone ?? 0;
  }

  refundResources(playerId: number, cost: ResourceCost): void {
    const p = this.players[playerId];
    if (!p) return;
    p.resources.food += cost.food ?? 0;
    p.resources.wood += cost.wood ?? 0;
    p.resources.gold += cost.gold ?? 0;
    p.resources.stone += cost.stone ?? 0;
  }

  // --- Pathing & Geometry Helpers ---
  /** Units whose last long search found no way through, and where they wanted to go. */
  private readonly walledIn = new Map<number, { goal: number; tick: number }>();

  /** Shared macro-pathing for multi-unit group move/attack orders so 50 soldiers don't run 50 full cross-map A* searches. */
  private computeGroupUnitPaths(units: UnitEntity[], targets: Vec2[]): void {
    const count = units.length;
    if (count === 0) return;
    if (count < 4) {
      for (let i = 0; i < count; i++) {
        this.computeUnitPath(units[i], targets[i].x, targets[i].y, true);
      }
      return;
    }

    // Compute group centroid and pick leader closest to centroid
    let sumX = 0;
    let sumY = 0;
    let sumTx = 0;
    let sumTy = 0;
    for (let i = 0; i < count; i++) {
      sumX += units[i].x;
      sumY += units[i].y;
      sumTx += targets[i].x;
      sumTy += targets[i].y;
    }
    const cx = sumX / count;
    const cy = sumY / count;
    const tcx = sumTx / count;
    const tcy = sumTy / count;

    if (Math.hypot(tcx - cx, tcy - cy) <= 18) {
      for (let i = 0; i < count; i++) {
        this.computeUnitPath(units[i], targets[i].x, targets[i].y, true);
      }
      return;
    }

    let leaderIdx = 0;
    let bestLeaderDistSq = Infinity;
    for (let i = 0; i < count; i++) {
      const dx = units[i].x - cx;
      const dy = units[i].y - cy;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestLeaderDistSq) {
        bestLeaderDistSq = dSq;
        leaderIdx = i;
      }
    }

    const leader = units[leaderIdx];
    const leaderTarget = targets[leaderIdx];
    this.computeUnitPath(leader, leaderTarget.x, leaderTarget.y, true);
    const leaderPath = leader.path;

    if (leaderPath.length < 2) {
      for (let i = 0; i < count; i++) {
        if (i !== leaderIdx) {
          this.computeUnitPath(units[i], targets[i].x, targets[i].y, true);
        }
      }
      return;
    }

    const leaderNavR = navigationRadius(leader);
    const clusterRSq = 14 * 14;
    const team = this.getUnitTeam(leader);
    const tempBlockedGates = this.blockEnemyGatesTemp(team);

    for (let i = 0; i < count; i++) {
      if (i === leaderIdx) continue;
      const u = units[i];
      const dest = targets[i];
      const dStartSq = (u.x - leader.x) ** 2 + (u.y - leader.y) ** 2;
      const dGoalSq = (dest.x - leaderTarget.x) ** 2 + (dest.y - leaderTarget.y) ** 2;
      const uNavR = navigationRadius(u);

      if (dStartSq > clusterRSq || dGoalSq > clusterRSq || uNavR > leaderNavR + 0.05) {
        this.unblockEnemyGatesTemp(tempBlockedGates);
        this.computeUnitPath(u, dest.x, dest.y, true);
        if (tempBlockedGates) {
          for (let g = 0; g < tempBlockedGates.length; g++) this.blockBuilding(tempBlockedGates[g], 1);
        }
        continue;
      }

      // Find the nearest forward waypoint along the leader's path
      let joinIdx = 0;
      let bestDistSq = Infinity;
      const maxSearch = Math.min(leaderPath.length - 1, 8);
      for (let w = 0; w <= maxSearch; w++) {
        const dSq = (leaderPath[w].x - u.x) ** 2 + (leaderPath[w].y - u.y) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          joinIdx = w;
        }
      }
      if (joinIdx < leaderPath.length - 1 && bestDistSq < 2.25) {
        joinIdx++;
      }

      const joinPt = leaderPath[joinIdx];
      let built: Vec2[] = [];
      if (
        !this.pathfinder.canTraverse(u.x, u.y, joinPt.x, joinPt.y, uNavR, true)
      ) {
        const localJoin = this.pathfinder.findPath(u.x, u.y, joinPt.x, joinPt.y, {
          maxIterations: 600,
          clearance: uNavR,
          allowGates: true,
          smooth: true,
        });
        if (localJoin.length > 0) built = localJoin;
        else built.push({ x: joinPt.x, y: joinPt.y });
      } else {
        built.push({ x: joinPt.x, y: joinPt.y });
      }

      // Append shared middle corridor waypoints
      for (let w = joinIdx + 1; w < leaderPath.length - 1; w++) {
        built.push({ x: leaderPath[w].x, y: leaderPath[w].y });
      }

      // Connect final waypoint to this unit's formation destination
      const lastPt = built[built.length - 1] ?? { x: u.x, y: u.y };
      if (this.pathfinder.canTraverse(lastPt.x, lastPt.y, dest.x, dest.y, uNavR, true)) {
        built.push({ x: dest.x, y: dest.y });
      } else {
        const tail = this.pathfinder.findPath(lastPt.x, lastPt.y, dest.x, dest.y, {
          maxIterations: 600,
          clearance: uNavR,
          allowGates: true,
          smooth: true,
        });
        if (tail.length > 0) {
          for (let k = 0; k < tail.length; k++) built.push(tail[k]);
        } else {
          built.push({ x: dest.x, y: dest.y });
        }
      }

      u.path = built;
      u.pathIndex = 0;
    }

    this.unblockEnemyGatesTemp(tempBlockedGates);
  }

  private blockEnemyGatesTemp(team: number): BuildingEntity[] | null {
    let tempBlockedGates: BuildingEntity[] | null = null;
    if (this.gates.size > 0) {
      for (const b of this.gates) {
        if (b.constructed && !b.gateLocked && this.players[b.ownerId]?.team !== team) {
          this.blockBuilding(b, 1);
          if (!tempBlockedGates) tempBlockedGates = [b];
          else tempBlockedGates.push(b);
        }
      }
    }
    return tempBlockedGates;
  }

  private unblockEnemyGatesTemp(tempBlockedGates: BuildingEntity[] | null): void {
    if (!tempBlockedGates) return;
    for (let i = 0; i < tempBlockedGates.length; i++) {
      this.blockBuilding(tempBlockedGates[i], 2);
    }
  }

  computeUnitPath(unit: UnitEntity, targetX: number, targetY: number, explicitCommand = false): void {
    const force = explicitCommand || this.inExplicitCommand;
    if (!force) {
      const prev = this.lastPathAttempt.get(unit.id);
      if (prev) {
        const cooldown = prev.short ? 20 : 8;
        if (
          this.tick - prev.tick < cooldown &&
          Math.abs(targetX - prev.gx) < 1.4 &&
          Math.abs(targetY - prev.gy) < 1.4
        ) {
          return;
        }
      }
      if (this.pathBudgetRemaining <= 0) {
        return;
      }
    }

    const team = this.getUnitTeam(unit);
    const tempBlockedGates = this.blockEnemyGatesTemp(team);

    const baseIter = this.mapWidth >= 240 ? 4000 : 2200;
    const options = { maxIterations: baseIter, clearance: navigationRadius(unit), allowGates: true, smooth: true };
    let path = this.pathfinder.findPath(unit.x, unit.y, targetX, targetY, options);
    const isShort = (): boolean => {
      const end = path[path.length - 1];
      return !end || Math.hypot(end.x - targetX, end.y - targetY) > 1.6;
    };
    let shortResult = isShort();
    this.pathBudgetRemaining -= shortResult ? baseIter : Math.max(250, path.length * 16);

    if ((this.config.townOrigin || this.mapWidth >= 240) && shortResult) {
      // Streets wind around whole blocks and 320x320 battlefields span ~245 tiles:
      // cross-town & cross-map walks deserve a longer look, without spamming walled-in spots.
      const goal = Math.floor(targetY) * this.mapWidth + Math.floor(targetX);
      const tried = this.walledIn.get(unit.id);
      if (!(tried?.goal === goal && this.tick - tried.tick < 200)) {
        const longIter = this.mapWidth >= 240 ? 28000 : 16000;
        options.maxIterations = longIter;
        path = this.pathfinder.findPath(unit.x, unit.y, targetX, targetY, options);
        shortResult = isShort();
        this.pathBudgetRemaining -= shortResult ? longIter : Math.max(1200, path.length * 32);
        if (shortResult) this.walledIn.set(unit.id, { goal, tick: this.tick });
        else this.walledIn.delete(unit.id);
      }
    }

    this.unblockEnemyGatesTemp(tempBlockedGates);

    this.lastPathAttempt.set(unit.id, { tick: this.tick, gx: targetX, gy: targetY, short: shortResult });
    unit.path = path;
    unit.pathIndex = 0;
  }

  assignGatherOrder(
    unit: UnitEntity,
    targetId: number,
    reservedByNode?: Map<number, Vec2[]>,
    reservedFarmSlots?: Vec2[]
  ): void {
    const res = this.resources.get(targetId);
    if (res && !res.depleted && res.resourceType !== 'relic') {
      unit.order = {
        type: 'gather',
        targetEntityId: res.id,
        targetX: res.x,
        targetY: res.y,
        resourceFallbackType: res.resourceType as ResourceType,
      };
      const reserved = reservedByNode?.get(res.id);
      const { point: approach } = this.findApproachPointForResource(unit, res, reserved);
      if (reservedByNode) {
        if (reserved) reserved.push(approach);
        else reservedByNode.set(res.id, [approach]);
      }
      this.computeUnitPath(unit, approach.x, approach.y);
      return;
    }

    const farm = this.buildings.get(targetId);
    if (farm && BUILDINGS[farm.type].isFarm) {
      const spot = this.findFarmWorkPointForUnit(unit, farm, reservedFarmSlots);
      if (reservedFarmSlots) reservedFarmSlots.push(spot);
      unit.order = {
        type: 'gather',
        targetEntityId: farm.id,
        targetX: spot.x,
        targetY: spot.y,
        resourceFallbackType: 'food',
      };
      this.computeUnitPath(unit, spot.x, spot.y);
    }
  }

  distToRectEdge(x: number, y: number, rectX: number, rectY: number, size: number, sizeY = size): number {
    const cx = Math.max(rectX, Math.min(rectX + size, x));
    const cy = Math.max(rectY, Math.min(rectY + sizeY, y));
    return Math.hypot(x - cx, y - cy);
  }

  distToBuildingEdge(x: number, y: number, bldg: BuildingEntity): number {
    return this.distToRectEdge(x, y, bldg.tileX, bldg.tileY, bldg.size, bldg.sizeY);
  }

  getFarmWorkPoints(farm: BuildingEntity): Vec2[] {
    const cx = farm.tileX + farm.size * 0.5;
    const cy = farm.tileY + farm.sizeY * 0.5;
    const inset = Math.max(0.25, farm.size * 0.5 - 0.85);
    return [
      { x: cx - inset, y: cy - inset },
      { x: cx + inset, y: cy - inset },
      { x: cx + inset, y: cy + inset },
      { x: cx - inset, y: cy + inset },
    ];
  }

  findFarmWorkPointForUnit(
    unit: UnitEntity,
    farm: BuildingEntity,
    reserved?: Vec2[]
  ): Vec2 {
    const points = this.getFarmWorkPoints(farm);
    const occupied = [...this.getTargetOccupiedSpots(farm.id, unit.id), ...(reserved ?? [])];
    return this.pickBestSlot(unit.x, unit.y, [points], occupied, 0.55) ?? points[unit.id % points.length];
  }

  private getTargetOccupiedSpots(targetEntityId: number, excludeUnitId?: number): Vec2[] {
    const spots: Vec2[] = [];
    for (const other of this.units.values()) {
      if (other.garrisonedInId !== null || other.hp <= 0) continue;
      if (excludeUnitId !== undefined && other.id === excludeUnitId) continue;
      if (other.order.targetEntityId !== targetEntityId) continue;
      if (
        other.order.type !== 'build' &&
        other.order.type !== 'repair' &&
        other.order.type !== 'gather'
      ) {
        continue;
      }
      if (other.path.length > 0 && other.pathIndex < other.path.length) {
        const dest = other.path[other.path.length - 1];
        spots.push({ x: dest.x, y: dest.y });
      } else {
        spots.push({ x: other.x, y: other.y });
      }
    }
    return spots;
  }

  private getRectPerimeterSlots(
    rectX: number,
    rectY: number,
    size: number,
    clearance: number,
    team: number,
    sizeY = size
  ): { cardinal: Vec2[]; secondary: Vec2[]; corner: Vec2[] } {
    const cardinal: Vec2[] = [];
    const secondary: Vec2[] = [];
    const corner: Vec2[] = [];
    const pad = clearance + 0.03;

    const add = (list: Vec2[], px: number, py: number): void => {
      if (
        px < 0.4 ||
        py < 0.4 ||
        px > this.mapWidth - 0.4 ||
        py > this.mapHeight - 0.4
      ) {
        return;
      }
      const ok =
        team >= 0
          ? this.canStandForTeam(px, py, clearance, team)
          : this.pathfinder.canStand(px, py, clearance, true);
      if (ok) list.push({ x: px, y: py });
    };

    const offsets = (length: number): [number[], number[]] => {
      if (length === 1) return [[0.5], [0.26, 0.74]];
      const main: number[] = [], half: number[] = [];
      const count = Math.max(2, Math.round(length / 0.72));
      for (let i = 0; i < count; i++) main.push(0.32 + ((length - 0.64) * i) / (count - 1));
      for (let k = 0; k < length; k++) half.push(k + 0.5);
      return [main, half];
    };
    const alongX = offsets(size), alongY = sizeY === size ? alongX : offsets(sizeY);
    [cardinal, secondary].forEach((list, k) => {
      for (const off of alongX[k]) {
        add(list, rectX + off, rectY - pad);
        add(list, rectX + off, rectY + sizeY + pad);
      }
      for (const off of alongY[k]) {
        add(list, rectX - pad, rectY + off);
        add(list, rectX + size + pad, rectY + off);
      }
    });

    add(corner, rectX - pad, rectY - pad);
    add(corner, rectX + size + pad, rectY - pad);
    add(corner, rectX + size + pad, rectY + sizeY + pad);
    add(corner, rectX - pad, rectY + sizeY + pad);

    return { cardinal, secondary, corner };
  }

  private pickBestSlot(
    fromX: number,
    fromY: number,
    pools: Vec2[][],
    occupied: Vec2[],
    minGap: number
  ): Vec2 | null {
    const gapSq = minGap * minGap;
    for (const pool of pools) {
      let best: Vec2 | null = null;
      let bestDistSq = Infinity;
      for (const p of pool) {
        let taken = false;
        for (const o of occupied) {
          if ((p.x - o.x) ** 2 + (p.y - o.y) ** 2 < gapSq) {
            taken = true;
            break;
          }
        }
        if (taken) continue;
        const dSq = (p.x - fromX) ** 2 + (p.y - fromY) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = p;
        }
      }
      if (best) return best;
    }

    // All slots occupied: choose least crowded slot closest to requester
    let fallback: Vec2 | null = null;
    let bestScore = -Infinity;
    for (const pool of pools) {
      for (const p of pool) {
        let nearestOccSq = Infinity;
        for (const o of occupied) {
          const dSq = (p.x - o.x) ** 2 + (p.y - o.y) ** 2;
          if (dSq < nearestOccSq) nearestOccSq = dSq;
        }
        const dist = Math.hypot(p.x - fromX, p.y - fromY);
        const score = Math.sqrt(nearestOccSq) * 2.5 - dist * 0.35;
        if (score > bestScore) {
          bestScore = score;
          fallback = p;
        }
      }
      if (fallback) return fallback;
    }
    return null;
  }

  hasFreeResourceSlot(
    unit: UnitEntity,
    node: ResourceNodeEntity,
    reservedByNode?: Map<number, Vec2[]>
  ): boolean {
    const clearance = navigationRadius(unit);
    const team = this.players[unit.ownerId]?.team ?? -1;
    const occupied = [
      ...this.getTargetOccupiedSpots(node.id, unit.id),
      ...(reservedByNode?.get(node.id) ?? []),
    ];
    const gapSq = 0.55 * 0.55;

    if (!RESOURCE_NODE_DATA[node.type].blocksMovement) {
      return occupied.length < 6;
    }

    const { cardinal } = this.getRectPerimeterSlots(node.tileX, node.tileY, 1, clearance, team);
    for (const p of cardinal) {
      let taken = false;
      for (const o of occupied) {
        if ((p.x - o.x) ** 2 + (p.y - o.y) ** 2 < gapSq) {
          taken = true;
          break;
        }
      }
      if (!taken) return true;
    }
    return false;
  }

  isResourceNodeAccessible(node: ResourceNodeEntity, clearance = 0.24, team = -1): boolean {
    if (!RESOURCE_NODE_DATA[node.type].blocksMovement) return true;
    const rx = node.tileX;
    const ry = node.tileY;
    const pad = clearance + 0.03;
    const maxX = this.mapWidth - 0.4;
    const maxY = this.mapHeight - 0.4;
    const check = (px: number, py: number): boolean => {
      if (px < 0.4 || py < 0.4 || px > maxX || py > maxY) return false;
      return team >= 0
        ? this.canStandForTeam(px, py, clearance, team)
        : this.pathfinder.canStand(px, py, clearance, true);
    };
    return (
      check(rx + 0.5, ry - pad) ||
      check(rx + 0.5, ry + 1 + pad) ||
      check(rx - pad, ry + 0.5) ||
      check(rx + 1 + pad, ry + 0.5) ||
      check(rx - pad, ry - pad) ||
      check(rx + 1 + pad, ry - pad) ||
      check(rx - pad, ry + 1 + pad) ||
      check(rx + 1 + pad, ry + 1 + pad)
    );
  }

  private findNearbyOpenResourceNode(
    unit: UnitEntity,
    origin: ResourceNodeEntity,
    resType: ResourceType,
    maxRadius: number,
    reservedByNode?: Map<number, Vec2[]>
  ): ResourceNodeEntity | null {
    let best: ResourceNodeEntity | null = null;
    let bestScore = Infinity;
    const maxSq = maxRadius * maxRadius;

    this.forEachResourceInRadius(origin.x, origin.y, maxRadius, resType, (candidate) => {
      if (candidate.id === origin.id) return;
      if (candidate.type === 'boar' && (candidate.hp ?? 0) > 0) return;
      if (candidate.type === 'sheep' && candidate.ownerId !== -1 && candidate.ownerId !== unit.ownerId) return;

      const dOriginSq = (candidate.x - origin.x) ** 2 + (candidate.y - origin.y) ** 2;
      if (dOriginSq > maxSq) return;
      if (!this.hasFreeResourceSlot(unit, candidate, reservedByNode)) return;

      const dUnit = Math.hypot(candidate.x - unit.x, candidate.y - unit.y);
      const score = Math.sqrt(dOriginSq) * 1.15 + dUnit * 0.65;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    });
    return best;
  }

  findApproachPointForBuilding(
    fromX: number,
    fromY: number,
    bldg: BuildingEntity,
    unit?: UnitEntity,
    reserved?: Vec2[]
  ): Vec2 {
    if (BUILDINGS[bldg.type].isFarm) {
      if (unit) return this.findFarmWorkPointForUnit(unit, bldg, reserved);
      return { x: bldg.tileX + bldg.size * 0.5, y: bldg.tileY + bldg.sizeY * 0.5 };
    }

    const clearance = unit ? navigationRadius(unit) : 0.24;
    const team = unit ? (this.players[unit.ownerId]?.team ?? -1) : -1;
    const { cardinal, secondary, corner } = this.getRectPerimeterSlots(
      bldg.tileX,
      bldg.tileY,
      bldg.size,
      clearance,
      team,
      bldg.sizeY
    );
    const occupied = [
      ...(unit ? this.getTargetOccupiedSpots(bldg.id, unit.id) : []),
      ...(reserved ?? []),
    ];
    const slot = this.pickBestSlot(fromX, fromY, [cardinal, secondary, corner], occupied, 0.58);
    if (slot) return slot;

    // Fallback for completely boxed-in sites: nearest passable tile biased toward requester
    const near = this.pathfinder.findNearestPassableTile(
      bldg.tileX + bldg.size * 0.5,
      bldg.tileY + bldg.sizeY * 0.5,
      8,
      true,
      fromX,
      fromY
    );
    if (near) {
      return { x: near.x + 0.5, y: near.y + 0.5 };
    }
    return { x: bldg.tileX + bldg.size * 0.5, y: bldg.tileY + bldg.sizeY + 0.5 };
  }

  findApproachPointForResource(
    unit: UnitEntity,
    node: ResourceNodeEntity,
    reserved?: Vec2[]
  ): { point: Vec2; accessible: boolean } {
    const clearance = navigationRadius(unit);
    const team = this.players[unit.ownerId]?.team ?? -1;
    const occupied = [...this.getTargetOccupiedSpots(node.id, unit.id), ...(reserved ?? [])];

    if (!RESOURCE_NODE_DATA[node.type].blocksMovement) {
      const ring: Vec2[] = [];
      const r = 0.52;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const px = node.x + Math.cos(a) * r;
        const py = node.y + Math.sin(a) * r;
        if (this.canStandForTeam(px, py, clearance, team)) {
          ring.push({ x: px, y: py });
        }
      }
      const chosen = this.pickBestSlot(unit.x, unit.y, [ring], occupied, 0.48);
      return { point: chosen ?? { x: node.x, y: node.y }, accessible: true };
    }

    const { cardinal, secondary, corner } = this.getRectPerimeterSlots(
      node.tileX,
      node.tileY,
      1,
      clearance,
      team
    );
    if (cardinal.length > 0 || corner.length > 0) {
      const chosen = this.pickBestSlot(
        unit.x,
        unit.y,
        [cardinal, secondary, corner],
        occupied,
        0.55
      );
      if (chosen) return { point: chosen, accessible: true };
    }

    const near = this.pathfinder.findNearestPassableTile(
      node.tileX,
      node.tileY,
      8,
      true,
      unit.x,
      unit.y
    );
    return {
      point: near ? { x: near.x + 0.5, y: near.y + 0.5 } : { x: node.x, y: node.y },
      accessible: false,
    };
  }

  findApproachPointForPoint(fromX: number, fromY: number, targetX: number, targetY: number): Vec2 {
    const tx = Math.floor(targetX);
    const ty = Math.floor(targetY);
    if (this.pathfinder.isPassable(tx, ty, true)) {
      return { x: targetX, y: targetY };
    }
    const { cardinal, corner } = this.getRectPerimeterSlots(tx, ty, 1, 0.24, -1);
    const slot = this.pickBestSlot(fromX, fromY, [cardinal, corner], [], 0);
    if (slot) return slot;
    const near = this.pathfinder.findNearestPassableTile(tx, ty, 6, true, fromX, fromY);
    if (near) {
      return { x: near.x + 0.5, y: near.y + 0.5 };
    }
    return { x: targetX, y: targetY };
  }

  findBuildingSpawnPosition(bldg: BuildingEntity): Vec2 {
    const prefX = bldg.rallyPoint ? bldg.rallyPoint.x : bldg.tileX + bldg.size * 0.5;
    const prefY = bldg.rallyPoint ? bldg.rallyPoint.y : bldg.tileY + bldg.sizeY + 1;

    if (BUILDINGS[bldg.type].isFarm) {
      return { x: bldg.tileX + bldg.size * 0.5, y: bldg.tileY + bldg.sizeY * 0.5 };
    }

    let bestX = bldg.tileX + bldg.size * 0.5;
    let bestY = bldg.tileY + bldg.sizeY + 0.5;
    let bestDistSq = Infinity;

    for (let ty = bldg.tileY - 1; ty <= bldg.tileY + bldg.sizeY; ty++) {
      for (let tx = bldg.tileX - 1; tx <= bldg.tileX + bldg.size; tx++) {
        if (
          tx >= bldg.tileX &&
          tx < bldg.tileX + bldg.size &&
          ty >= bldg.tileY &&
          ty < bldg.tileY + bldg.sizeY
        ) {
          continue;
        }
        if (!this.pathfinder.isPassable(tx, ty, true)) continue;
        const px = tx + 0.5;
        const py = ty + 0.5;
        const dSq = (px - prefX) ** 2 + (py - prefY) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestX = px;
          bestY = py;
        }
      }
    }

    return { x: bestX, y: bestY };
  }

  findSafeSpawnNear(x: number, y: number): Vec2 {
    const cx = Math.max(1.2, Math.min(this.mapWidth - 1.2, x));
    const cy = Math.max(1.2, Math.min(this.mapHeight - 1.2, y));
    const tx = Math.floor(cx);
    const ty = Math.floor(cy);
    if (this.pathfinder.isPassable(tx, ty, true)) {
      return { x: cx, y: cy };
    }
    const near = this.pathfinder.findNearestPassableTile(tx, ty, 10, true);
    if (near) {
      return { x: near.x + 0.5, y: near.y + 0.5 };
    }
    return { x: this.mapWidth * 0.5, y: this.mapHeight * 0.5 };
  }

  private nudgeUnitsOutOfRect(tileX: number, tileY: number, size: number, sizeY = size): void {
    for (const u of this.units.values()) {
      if (u.garrisonedInId !== null) continue;
      if (u.x >= tileX && u.x <= tileX + size && u.y >= tileY && u.y <= tileY + sizeY) {
        // Step out over the nearest side, not around a whole street block.
        const out = [
          [tileX + size + 0.6, u.y, tileX + size - u.x], [tileX - 0.6, u.y, u.x - tileX],
          [u.x, tileY + sizeY + 0.6, tileY + sizeY - u.y], [u.x, tileY - 0.6, u.y - tileY],
        ].sort((a, b) => a[2] - b[2])[0];
        const safe = this.findSafeSpawnNear(out[0], out[1]);
        u.x = safe.x;
        u.y = safe.y;
      }
    }
  }

  private rebuildPathfinderGrid(): void {
    this.pathfinder.clear();
    for (let y = 0; y < this.mapHeight; y++) {
      for (let x = 0; x < this.mapWidth; x++) {
        if (this.tiles[y * this.mapWidth + x].terrain === 'deep_water') {
          this.pathfinder.setBlocked(x, y, 1);
        }
      }
    }
    for (const r of this.resources.values()) {
      if (!r.depleted && RESOURCE_NODE_DATA[r.type].blocksMovement) {
        this.pathfinder.setBlocked(r.tileX, r.tileY, 1);
      }
    }
    for (const b of this.buildings.values()) {
      const def = BUILDINGS[b.type];
      if (def.isFarm) continue;
      const state = def.isGate && b.constructed && !b.gateLocked ? 2 : 1;
      this.blockBuilding(b, state);
    }
    this.blockTownWalls();
  }

  /** Closes or opens the ground a building stands on. Some models only fill part of their plot. */
  blockBuilding(b: BuildingEntity, state: 0 | 1 | 2): void {
    const skin = b.skin ? TOWN_SKINS[b.skin] : undefined;
    if (skin?.open) return;
    if (!skin?.parts) {
      this.pathfinder.setRectBlocked(b.tileX, b.tileY, b.size, state, b.sizeY);
      return;
    }
    for (let y = b.tileY; y < b.tileY + b.sizeY; y++) {
      for (let x = b.tileX; x < b.tileX + b.size; x++) {
        if (skinCovers(b, skin, x + 0.5, y + 0.5)) this.pathfinder.setBlocked(x, y, state);
      }
    }
  }

  /** Garden walls, fences and the like: scenery of the starting town that nobody walks through. */
  private blockTownWalls(): void {
    const at = this.config.townOrigin;
    if (!at) return;
    for (const [x, y] of TOWN_PLAN.walls) this.pathfinder.setBlocked(at.x + x, at.y + y, 1);
  }

  // --- Effects, Alerts & Audio ---
  emitSound(sound: SoundEventName, x?: number, y?: number, volume = 0.7): void {
    if (this.soundQueue.length < 64) {
      this.soundQueue.push({ sound, x, y, volume });
    }
  }

  drainSoundEvents(): SoundEvent[] {
    if (this.soundQueue.length === 0) return [];
    const out = this.soundQueue.slice();
    this.soundQueue.length = 0;
    return out;
  }

  addEffect(
    type: VisualEffectEvent['type'],
    x: number,
    y: number,
    color?: string,
    text?: string,
    durationTicks = 18,
    meta?: Pick<VisualEffectEvent, 'angle' | 'size' | 'entityType' | 'arch' | 'ownerId' | 'unitId' | 'townsfolk' | 'scale'>
  ): void {
    if (this.effects.length > 400) {
      this.effects.shift();
    }
    this.effects.push({
      id: this.nextEffectId++,
      type,
      x,
      y,
      color,
      text,
      angle: meta?.angle,
      size: meta?.size,
      entityType: meta?.entityType,
      arch: meta?.arch,
      ownerId: meta?.ownerId,
      unitId: meta?.unitId,
      townsfolk: meta?.townsfolk,
      scale: meta?.scale,
      createdTick: this.tick,
      durationTicks,
    });
  }

  addAlert(message: string, kind: GameAlert['kind'], x?: number, y?: number): void {
    this.alerts.push({
      id: this.nextAlertId++,
      tick: this.tick,
      message,
      x,
      y,
      kind,
    });
    if (this.alerts.length > 30) {
      this.alerts.shift();
    }
  }

  notifyUnderAttack(x: number, y: number): void {
    if (this.tick - this.lastUnderAttackTick < UNDER_ATTACK_ALERT_COOLDOWN_TICKS) {
      return;
    }
    this.lastUnderAttackTick = this.tick;
    this.emitSound('under_attack', x, y, 0.85);
    this.addEffect('attack_alert', x, y, '#ef4444', undefined, 50);
    this.addAlert('You are under attack!', 'danger', x, y);
  }

  // --- IGameEngine Queries ---
  getTileVisibility(playerId: number, tileX: number, tileY: number): 0 | 1 | 2 {
    return this.fogOfWar.getVisibility(playerId, tileX, tileY);
  }

  getFogGrid(playerId: number): Uint8Array {
    return this.fogOfWar.getGrid(playerId);
  }

  getFogVersion(playerId: number): number {
    return this.fogOfWar.getVersion(playerId);
  }

  getTile(tileX: number, tileY: number): TileData | null {
    if (tileX < 0 || tileY < 0 || tileX >= this.mapWidth || tileY >= this.mapHeight) {
      return null;
    }
    return this.tiles[tileY * this.mapWidth + tileX];
  }

  getElevationAt(x: number, y: number): number {
    const tx = Math.max(0, Math.min(this.mapWidth - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(this.mapHeight - 1, Math.floor(y)));
    return this.tiles[ty * this.mapWidth + tx].elevation;
  }

  isTilePassable(tileX: number, tileY: number): boolean {
    return this.pathfinder.isPassable(tileX, tileY, true);
  }

  canPlaceBuilding(
    playerId: number,
    buildingType: BuildingTypeId,
    tileX: number,
    tileY: number
  ): boolean {
    const player = this.players[playerId];
    if (!player || player.defeated) return false;

    const effective = getEffectiveBuildingType(player, buildingType);
    const def = BUILDINGS[effective];
    if (!def) return false;
    if (!isBuildingAvailableToCiv(player.civ, effective)) return false;

    // Age check (allow rebuilding Town Center if player currently has 0 TCs)
    if (player.age < def.age) {
      if (effective === 'town_center') {
        let hasTc = false;
        for (const b of this.buildings.values()) {
          if (b.ownerId === playerId && b.type === 'town_center') {
            hasTc = true;
            break;
          }
        }
        if (hasTc) return false;
      } else {
        return false;
      }
    }

    // Required tech check
    if (def.requiredTech && !player.researchedTechs.includes(def.requiredTech)) {
      return false;
    }

    // Prerequisite building check (bypassed in Post-Imperial All-Unlocked mode)
    const postImperial = isPostImperialConfig(this.config);
    if (def.requiresBuilding && !postImperial) {
      let hasPrereq = false;
      for (const b of this.buildings.values()) {
        if (b.ownerId === playerId && b.constructed && b.type === def.requiresBuilding) {
          hasPrereq = true;
          break;
        }
      }
      if (!hasPrereq) return false;
    }

    const { w: size, h: sizeY } = plotOf(effective, player.civ, def.size);
    if (
      tileX < 1 ||
      tileY < 1 ||
      tileX + size > this.mapWidth - 1 ||
      tileY + sizeY > this.mapHeight - 1
    ) {
      return false;
    }

    const streets = this.config.townOrigin && !['stone_wall', 'palisade_wall', 'gate', 'nobet_kulesi'].includes(effective);
    const isGate = effective === 'gate';
    const bGrid = this.buildingGrid;
    const mapW = this.mapWidth;

    // Terrain, pathfinder clearance, and O(size * sizeY) building overlap check
    for (let dy = 0; dy < sizeY; dy++) {
      const ty = tileY + dy;
      const row = ty * mapW;
      for (let dx = 0; dx < size; dx++) {
        const tx = tileX + dx;
        const idx = row + tx;
        const tile = this.tiles[idx];
        if (tile.terrain === 'deep_water' || tile.terrain === 'shallow_water') {
          return false;
        }
        // Streets and the railway stay open; only walls and their gates may cross them.
        if (streets && (tile.terrain === 'asphalt' || tile.terrain === 'rail_bed')) return false;

        let replaceableWall = false;
        const bid = bGrid[idx];
        if (bid !== 0) {
          if (isGate) {
            const b = this.buildings.get(bid);
            if (b && b.ownerId === playerId && (b.type === 'stone_wall' || b.type === 'palisade_wall')) {
              replaceableWall = true;
            } else {
              return false;
            }
          } else {
            return false;
          }
        }
        if (this.pathfinder.getBlocked(tx, ty) !== 0 && !replaceableWall) {
          return false;
        }
      }
    }

    // Avoid burying Relics (tracked set of ~5 items instead of 15,000 resources)
    for (const r of this.relicNodes) {
      if (r.depleted) continue;
      if (
        r.tileX >= tileX &&
        r.tileX < tileX + size &&
        r.tileY >= tileY &&
        r.tileY < tileY + sizeY
      ) {
        return false;
      }
    }

    // Cannot place directly on top of enemy units (spatial-grid query instead of scanning all units)
    let enemyBlocking = false;
    const cx = tileX + size * 0.5;
    const cy = tileY + sizeY * 0.5;
    const queryR = Math.max(size, sizeY) * 0.5 + 1.0;
    this.forEachUnitInRadius(cx, cy, queryR, (u) => {
      if (enemyBlocking) return;
      if (this.getUnitTeam(u) === player.team) return;
      if (
        u.x >= tileX - 0.3 &&
        u.x <= tileX + size + 0.3 &&
        u.y >= tileY - 0.3 &&
        u.y <= tileY + sizeY + 0.3
      ) {
        enemyBlocking = true;
      }
    });
    if (enemyBlocking) return false;

    return true;
  }

  getEffectiveUnitType(playerId: number, baseType: UnitTypeId): UnitTypeId {
    const p = this.players[playerId];
    return p ? getEffectiveUnitType(p, baseType) : baseType;
  }

  getEffectiveBuildingType(playerId: number, baseType: BuildingTypeId): BuildingTypeId {
    const p = this.players[playerId];
    return p ? getEffectiveBuildingType(p, baseType) : baseType;
  }

  getResolvedUnitStats(playerId: number, unitType: UnitTypeId): ResolvedUnitStats {
    const p = this.players[playerId];
    if (!p) {
      const d = UNITS[unitType];
      return {
        hp: d.hp,
        attack: d.attack,
        attackType: d.attackType,
        meleeArmor: d.meleeArmor,
        pierceArmor: d.pierceArmor,
        range: d.range,
        minRange: d.minRange ?? 0,
        reloadTime: d.reloadTime,
        speed: d.speed,
        los: d.los,
        carryCapacity: 10,
        gatherRateMultiplier: 1,
      };
    }
    return resolveUnitStats(p, unitType);
  }

  getResolvedBuildingStats(
    playerId: number,
    buildingType: BuildingTypeId
  ): ResolvedBuildingStats {
    const p = this.players[playerId];
    if (!p) {
      const d = BUILDINGS[buildingType];
      return {
        hp: d.hp,
        meleeArmor: d.meleeArmor,
        pierceArmor: d.pierceArmor,
        attack: d.attack ?? 0,
        range: d.range ?? 0,
        minRange: d.minRange ?? 0,
        reloadTime: d.reloadTime ?? 2.0,
        los: d.los,
        cost: { ...d.cost },
      };
    }
    return resolveBuildingStats(p, buildingType);
  }

  canTrainUnit(
    playerId: number,
    buildingId: number,
    unitType: UnitTypeId
  ): { ok: boolean; reason?: string } {
    return this.productionSystem.canTrainUnit(this, playerId, buildingId, unitType);
  }

  canResearchTech(
    playerId: number,
    buildingId: number,
    techId: TechId
  ): { ok: boolean; reason?: string } {
    return this.productionSystem.canResearchTech(this, playerId, buildingId, techId);
  }

  getIdleVillagers(playerId: number): UnitEntity[] {
    const result: UnitEntity[] = [];
    for (const u of this.units.values()) {
      if (
        u.ownerId === playerId &&
        u.type === 'villager' &&
        u.garrisonedInId === null &&
        u.order.type === 'idle'
      ) {
        result.push(u);
      }
    }
    return result;
  }

  getIdleMilitary(playerId: number): UnitEntity[] {
    const result: UnitEntity[] = [];
    for (const u of this.units.values()) {
      if (
        u.ownerId === playerId &&
        u.type !== 'villager' &&
        u.type !== 'trade_cart' &&
        u.garrisonedInId === null &&
        u.order.type === 'idle'
      ) {
        result.push(u);
      }
    }
    return result;
  }

  getPlayerScore(playerId: number): PlayerScoreBreakdown {
    const p = this.players[playerId];
    if (!p) {
      return { playerId, military: 0, economy: 0, technology: 0, society: 0, total: 0 };
    }

    let milValue = 0;
    let vilCount = 0;
    for (const u of this.units.values()) {
      if (u.ownerId !== playerId) continue;
      if (u.type === 'villager') {
        vilCount++;
      } else {
        const c = UNITS[u.type].cost;
        milValue += (c.food ?? 0) + (c.wood ?? 0) + (c.gold ?? 0) + (c.stone ?? 0);
      }
    }

    let ecoBldgValue = 0;
    let castles = 0;
    let wonders = 0;
    let constructedBuildings = 0;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId || !b.constructed) continue;
      constructedBuildings++;
      if (b.type === 'castle') castles++;
      if (b.type === 'wonder') wonders++;
      const c = BUILDINGS[b.type].cost;
      ecoBldgValue += (c.food ?? 0) + (c.wood ?? 0) + (c.gold ?? 0) + (c.stone ?? 0);
    }

    // Explored fraction of map contributes to technology score (authentic AoE2!)
    const fogGrid = this.fogOfWar.getGrid(playerId);
    let explored = 0;
    for (let i = 0; i < fogGrid.length; i++) {
      if (fogGrid[i] > 0) explored++;
    }
    const exploredFrac = fogGrid.length > 0 ? explored / fogGrid.length : 0;

    const military = Math.round(
      p.stats.unitsKilled * 20 + p.stats.buildingsRazed * 50 + milValue * 0.2
    );
    const economy = Math.round(
      (p.resources.food + p.resources.wood + p.resources.gold + p.resources.stone) * 0.1 +
        vilCount * 20 +
        ecoBldgValue * 0.2
    );
    const technology = Math.round(
      p.researchedTechs.length * 40 + p.age * 250 + exploredFrac * 1000
    );
    const society = Math.round(
      castles * 400 + wonders * 1500 + p.relicsHeld * 200 + constructedBuildings * 25
    );

    return {
      playerId,
      military,
      economy,
      technology,
      society,
      total: military + economy + technology + society,
    };
  }

  getSnapshot(): GameStateSnapshot {
    return {
      tick: this.tick,
      elapsedSeconds: this.tick * SIM_DT,
      paused: this.paused,
      gameSpeed: this.gameSpeed,
      winnerTeam: this.winnerTeam,
      victoryReason: this.victoryReason,
      config: { ...this.config },
      mapWidth: this.mapWidth,
      mapHeight: this.mapHeight,
      players: this.players.map((p) => ({
        ...p,
        resources: { ...p.resources },
        researchedTechs: [...p.researchedTechs],
        researchingTechs: [...p.researchingTechs],
        unitUpgrades: { ...p.unitUpgrades },
        buildingUpgrades: { ...p.buildingUpgrades },
        stats: { ...p.stats },
      })),
      marketPrices: { ...this.marketPrices },
    };
  }

  // --- Save / Load JSON Serialization ---
  serialize(): string {
    const payload: SerializedEngineState = {
      version: 1,
      config: this.config,
      mapWidth: this.mapWidth,
      mapHeight: this.mapHeight,
      tilesCompact: encodeCompactTiles(this.tiles),
      townBall: this.townBall,
      players: this.players,
      units: Array.from(this.units.values()),
      buildings: Array.from(this.buildings.values()),
      resources: Array.from(this.resources.values()),
      projectiles: Array.from(this.projectiles.values()),
      effects: this.effects,
      alerts: this.alerts,
      marketPrices: this.marketPrices,
      tick: this.tick,
      paused: this.paused,
      gameSpeed: this.gameSpeed,
      winnerTeam: this.winnerTeam,
      victoryReason: this.victoryReason,
      nextEntityId: this.nextEntityId,
      nextEffectId: this.nextEffectId,
      nextAlertId: this.nextAlertId,
      rngState: this.rng.getState(),
      discoveries: this.discoveries,
      relicGoldAccum: this.relicGoldAccum,
      passiveIncomeAccum: this.passiveIncomeAccum,
      totalRelicsInMatch: this.totalRelicsInMatch,
      lastUnderAttackTick: this.lastUnderAttackTick,
      fogOfWar: this.fogOfWar.serialize(),
      aiState: this.aiController.serialize(),
    };
    return JSON.stringify(payload);
  }

  static deserialize(json: string): GameEngine {
    const data = JSON.parse(json) as SerializedEngineState;
    if (!data || data.version !== 1 || !data.config || (!data.tilesCompact && !Array.isArray(data.tiles))) {
      throw new Error('Invalid or incompatible AoE2 save file');
    }
    return new GameEngine(data.config, { token: DESERIALIZE_TOKEN, data });
  }
}
