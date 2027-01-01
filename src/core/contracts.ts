// Clean module contracts so Simulation, Renderer, Audio, and UI integrate seamlessly

import type {
  BuildingEntity,
  BuildingTypeId,
  Discovery,
  GameAlert,
  GameCommand,
  GameStateSnapshot,
  MarketPrices,
  MatchConfig,
  PlayerState,
  ProjectileEntity,
  ResourceCost,
  ResourceNodeEntity,
  SoundEvent,
  TechId,
  TileData,
  TownBallState,
  UnitEntity,
  UnitTypeId,
  VisualEffectEvent,
} from './types';

export interface ResolvedUnitStats {
  hp: number;
  attack: number;
  attackType: 'melee' | 'pierce';
  meleeArmor: number;
  pierceArmor: number;
  range: number;
  minRange: number;
  reloadTime: number;
  speed: number;
  los: number;
  carryCapacity: number;
  gatherRateMultiplier: number;
}

export interface ResolvedBuildingStats {
  hp: number;
  meleeArmor: number;
  pierceArmor: number;
  attack: number;
  range: number;
  minRange: number;
  reloadTime: number;
  los: number;
  cost: ResourceCost;
}

export interface PlayerScoreBreakdown {
  playerId: number;
  military: number;
  economy: number;
  technology: number;
  society: number;
  total: number;
}

export interface DirectFpsActionResult {
  fired: boolean;
  kind: 'ranged' | 'melee' | 'heal' | 'none';
  hit: boolean;
  killed: boolean;
  damage: number;
  cooldown: number;
  targetId: number | null;
}

export interface IGameEngine {
  readonly config: MatchConfig;
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly tiles: TileData[]; // length = mapWidth * mapHeight, index = y * mapWidth + x
  readonly players: PlayerState[];
  readonly units: Map<number, UnitEntity>;
  readonly buildings: Map<number, BuildingEntity>;
  readonly resources: Map<number, ResourceNodeEntity>;
  readonly relicNodes: ReadonlySet<ResourceNodeEntity>;
  readonly sheepNodes: ReadonlySet<ResourceNodeEntity>;
  readonly boarNodes: ReadonlySet<ResourceNodeEntity>;
  readonly resourceVersion: number;
  readonly marketPrices: MarketPrices;
  readonly totalRelicsInMatch: number;
  readonly projectiles: Map<number, ProjectileEntity>;
  readonly effects: VisualEffectEvent[];
  readonly alerts: GameAlert[];
  readonly discoveries: Discovery[];
  readonly townBall: TownBallState | null;
  readonly humanPlayerId: number;

  tick: number;
  paused: boolean;
  gameSpeed: number;
  winnerTeam: number | null;
  victoryReason: string | null;
  /** Unit ID currently under direct manual FPS control (pauses autonomous RTS AI for that unit only). */
  directControlUnitId: number | null;

  /** Advance simulation by one fixed tick (SIM_DT) */
  step(): void;

  /** Issue a player or AI command */
  issueCommand(cmd: GameCommand): boolean;

  /** Execute a player-aimed FPS ranged shot, melee strike, or monk heal directly in the live simulation. */
  performDirectFpsAttack(
    unitId: number,
    aimTileX: number,
    aimTileY: number,
    targetEntityId: number | null,
    targetKind: 'unit' | 'building' | 'ground',
  ): DirectFpsActionResult;

  /** Drain sound events produced since last call */
  drainSoundEvents(): SoundEvent[];

  /** Fog of war query for a player: 0 = unexplored, 1 = explored/shroud, 2 = visible */
  getTileVisibility(playerId: number, tileX: number, tileY: number): 0 | 1 | 2;
  getFogGrid(playerId: number): Uint8Array;
  getFogVersion(playerId: number): number;

  /** Tile helpers */
  getTile(tileX: number, tileY: number): TileData | null;
  isTilePassable(tileX: number, tileY: number): boolean;
  canPlaceBuilding(playerId: number, buildingType: BuildingTypeId, tileX: number, tileY: number): boolean;

  /** Unit team & faction helpers (handles uncontrollable town NPCs cleanly) */
  getUnitTeam(unit: UnitEntity): number;
  getUnitFactionPlayer(unit: UnitEntity): PlayerState | undefined;

  /** Tech & stat queries */
  getEffectiveUnitType(playerId: number, baseType: UnitTypeId): UnitTypeId;
  getEffectiveBuildingType(playerId: number, baseType: BuildingTypeId): BuildingTypeId;
  getResolvedUnitStats(playerId: number, unitType: UnitTypeId): ResolvedUnitStats;
  getResolvedBuildingStats(playerId: number, buildingType: BuildingTypeId): ResolvedBuildingStats;
  canTrainUnit(playerId: number, buildingId: number, unitType: UnitTypeId): { ok: boolean; reason?: string };
  canResearchTech(playerId: number, buildingId: number, techId: TechId): { ok: boolean; reason?: string };
  canAfford(playerId: number, cost: ResourceCost): boolean;
  getIdleVillagers(playerId: number): UnitEntity[];
  getIdleMilitary(playerId: number): UnitEntity[];
  getPlayerScore(playerId: number): PlayerScoreBreakdown;
  getSnapshot(): GameStateSnapshot;

  /** Save/Load serialization */
  serialize(): string;
  staticDeserialize?: never;
}

export interface ISoundEngine {
  unlocked: boolean;
  muted: boolean;
  musicEnabled: boolean;
  masterVolume: number;
  unlock(): void;
  play(event: SoundEvent, cameraTileX?: number, cameraTileY?: number, gameSpeed?: number): void;
  setMuted(muted: boolean): void;
  setMusicEnabled(enabled: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

export interface CameraViewport {
  centerTileX: number;
  centerTileY: number;
  zoom: number;
  minTileX: number;
  maxTileX: number;
  minTileY: number;
  maxTileY: number;
}
