// Core shared types for Age of Empires II — Web Edition
// Pure data types with zero rendering or DOM dependencies so simulation runs headlessly too.

export type CivId = 'britons' | 'saracens' | 'turkiye';
export type ArchStyle = 'west_europe' | 'middle_east' | 'anatolia_modern';
export type AgeId = 0 | 1 | 2 | 3; // 0: Dark, 1: Feudal, 2: Castle, 3: Imperial
export type ResourceType = 'food' | 'wood' | 'gold' | 'stone';

export interface ResourceCost {
  food?: number;
  wood?: number;
  gold?: number;
  stone?: number;
}

export interface ResourceBag {
  food: number;
  wood: number;
  gold: number;
  stone: number;
}

export type TerrainType =
  | 'grass'
  | 'grass_dark'
  | 'dirt'
  | 'sand'
  | 'forest_floor'
  | 'shallow_water'
  | 'deep_water'
  | 'farm_soil'
  | 'road'
  | 'asphalt'
  | 'parke_tasi'
  | 'meydan_tasi'
  | 'wheat_field'
  | 'sunflower_field'
  | 'plowed_field'
  | 'concrete_yard'
  | 'turf_pitch'
  | 'rail_bed';

export type ResourceNodeType =
  | 'tree_oak'
  | 'tree_pine'
  | 'tree_palm'
  | 'berry_bush'
  | 'gold_mine'
  | 'stone_mine'
  | 'sheep'
  | 'boar'
  | 'relic';

export type ArmorClass =
  | 'infantry'
  | 'archer'
  | 'cavalry'
  | 'camel'
  | 'cavalry_archer'
  | 'siege'
  | 'ram'
  | 'building'
  | 'stone_defense'
  | 'castle'
  | 'monk'
  | 'spearman'
  | 'unique_unit'
  | 'villager';

export type UnitTypeId =
  | 'villager'
  | 'civilian'
  | 'monk'
  | 'trade_cart'
  | 'militia'
  | 'man_at_arms'
  | 'long_swordsman'
  | 'two_handed_swordsman'
  | 'champion'
  | 'spearman'
  | 'pikeman'
  | 'halberdier'
  | 'archer'
  | 'crossbowman'
  | 'arbalester'
  | 'skirmisher'
  | 'elite_skirmisher'
  | 'cavalry_archer'
  | 'heavy_cavalry_archer'
  | 'scout_cavalry'
  | 'light_cavalry'
  | 'knight'
  | 'cavalier'
  | 'camel_rider'
  | 'heavy_camel_rider'
  | 'battering_ram'
  | 'capped_ram'
  | 'mangonel'
  | 'onager'
  | 'scorpion'
  | 'bombard_cannon'
  | 'hand_cannoneer'
  | 'longbowman'
  | 'elite_longbowman'
  | 'mameluke'
  | 'elite_mameluke'
  | 'trebuchet'
  | 'poyraz_alp'
  | 'poyraz_alp_foot'
  | 'tokatci'
  | 'piyade'
  | 'makineli_tufekci';

export type BuildingTypeId =
  | 'town_center'
  | 'house'
  | 'mill'
  | 'lumber_camp'
  | 'mining_camp'
  | 'farm'
  | 'barracks'
  | 'archery_range'
  | 'stable'
  | 'blacksmith'
  | 'market'
  | 'monastery'
  | 'siege_workshop'
  | 'university'
  | 'castle'
  | 'watch_tower'
  | 'guard_tower'
  | 'keep'
  | 'bombard_tower'
  | 'outpost'
  | 'palisade_wall'
  | 'stone_wall'
  | 'gate'
  | 'wonder'
  | 'mustakil_ev'
  | 'apartman_eski'
  | 'apartman_orta'
  | 'apartman_modern'
  | 'esnaf_dukkani'
  | 'is_merkezi'
  | 'avm'
  | 'mahalle_camii'
  | 'cay_bahcesi'
  | 'sanayi_atolyesi'
  | 'karakol'
  | 'nobet_kulesi'
  | 'hukumet_konagi'
  | 'ilkokul'
  | 'pazar_yeri'
  | 'tmo_silo'
  | 'tren_istasyonu'
  | 'su_deposu'
  | 'saat_kulesi'
  | 'meydan_havuzu'
  | 'konak_ev'
  | 'apartman_carsi'
  | 'insaat_binasi';

export type TechId =
  // Age advancements
  | 'feudal_age'
  | 'castle_age'
  | 'imperial_age'
  // Town Center economy
  | 'loom'
  | 'wheelbarrow'
  | 'hand_cart'
  | 'town_watch'
  | 'town_patrol'
  // Mill / Lumber / Mining
  | 'horse_collar'
  | 'heavy_plow'
  | 'crop_rotation'
  | 'double_bit_axe'
  | 'bow_saw'
  | 'two_man_saw'
  | 'gold_mining'
  | 'gold_shaft_mining'
  | 'stone_mining'
  | 'stone_shaft_mining'
  // Barracks & Unit Line Upgrades
  | 'man_at_arms_upgrade'
  | 'long_swordsman_upgrade'
  | 'two_handed_swordsman_upgrade'
  | 'champion_upgrade'
  | 'pikeman_upgrade'
  | 'halberdier_upgrade'
  | 'supplies'
  | 'squires'
  | 'arson'
  // Archery Range Upgrades
  | 'crossbowman_upgrade'
  | 'arbalester_upgrade'
  | 'elite_skirmisher_upgrade'
  | 'heavy_cavalry_archer_upgrade'
  | 'thumb_ring'
  // Stable Upgrades
  | 'light_cavalry_upgrade'
  | 'cavalier_upgrade'
  | 'heavy_camel_upgrade'
  | 'bloodlines'
  | 'husbandry'
  // Siege Upgrades
  | 'capped_ram_upgrade'
  | 'onager_upgrade'
  // Blacksmith Infantry/Cavalry/Archer
  | 'forging'
  | 'iron_casting'
  | 'blast_furnace'
  | 'scale_mail_armor'
  | 'chain_mail_armor'
  | 'plate_mail_armor'
  | 'scale_barding_armor'
  | 'chain_barding_armor'
  | 'plate_barding_armor'
  | 'fletching'
  | 'bodkin_arrow'
  | 'bracer'
  | 'padded_archer_armor'
  | 'leather_archer_armor'
  | 'ring_archer_armor'
  // University
  | 'masonry'
  | 'architecture'
  | 'murder_holes'
  | 'ballistics'
  | 'chemistry'
  | 'guard_tower_upgrade'
  | 'keep_upgrade'
  | 'bombard_tower_tech'
  | 'siege_engineers'
  // Monastery
  | 'sanctity'
  | 'fervor'
  | 'redemption'
  | 'illumination'
  // Castle Unique Techs & Elite Upgrades & Conscription
  | 'elite_longbowman_upgrade'
  | 'elite_mameluke_upgrade'
  | 'yeomen'
  | 'warwolf'
  | 'zealotry'
  | 'counterweights'
  | 'conscription'
  | 'hoardings';

export type UnitStance = 'aggressive' | 'defensive' | 'stand_ground' | 'no_attack';
export type FormationType = 'line' | 'box' | 'staggered' | 'flank';
export type UnitAnimState = 'idle' | 'walk' | 'attack' | 'gather' | 'build' | 'die' | 'leap';

export type UnitCategory = 'villager' | 'infantry' | 'archer' | 'cavalry' | 'siege' | 'monk' | 'trade';
export type UnitAbilityKind =
  | 'shield_wall'
  | 'cleave'
  | 'brace_wall'
  | 'volley_fire'
  | 'spur_charge'
  | 'hustle'
  | 'fervor'
  | 'flying_kick';

export interface UnitDefinition {
  id: UnitTypeId;
  name: string;
  description: string;
  category: UnitCategory;
  age: AgeId;
  trainedAt: BuildingTypeId;
  cost: ResourceCost;
  trainTime: number; // seconds
  hp: number;
  attack: number;
  attackType: 'melee' | 'pierce';
  meleeArmor: number;
  pierceArmor: number;
  range: number; // in tiles (0.6-1.0 for melee)
  minRange?: number;
  reloadTime: number; // seconds between attacks
  speed: number; // tiles per second
  los: number; // line of sight in tiles
  radius: number; // collision radius in tiles
  armorClasses: ArmorClass[];
  bonusDamage: Partial<Record<ArmorClass, number>>;
  projectileType?:
    | 'arrow'
    | 'bolt'
    | 'javelin'
    | 'boulder'
    | 'trebuchet_rock'
    | 'scimitar'
    | 'cannonball'
    | 'musket_ball'
    | 'bullet'
    | 'none';
  projectileSpeed?: number; // tiles per second
  splashRadius?: number;
  accuracy?: number; // 0..1
  garrisonCapacity?: number;
  isUniqueTo?: CivId;
  upgradesTo?: UnitTypeId;
  requiredTech?: TechId;
  hotkey?: string;
}

export interface BuildingDefinition {
  id: BuildingTypeId;
  name: string;
  description: string;
  category: 'economic' | 'military' | 'defensive' | 'special';
  age: AgeId;
  cost: ResourceCost;
  buildTime: number; // seconds (1 villager)
  size: number; // footprint tiles (size x size), e.g., 4 for TC/Castle, 2 for House, 3 for Barracks, 1 for Wall
  hp: number;
  meleeArmor: number;
  pierceArmor: number;
  los: number;
  popProvided?: number;
  dropOffFor?: ResourceType[];
  attack?: number;
  range?: number;
  minRange?: number;
  reloadTime?: number;
  garrisonCapacity?: number;
  garrisonTypes?: UnitCategory[];
  armorClasses: ArmorClass[];
  trains?: UnitTypeId[];
  researches?: TechId[];
  isFarm?: boolean;
  isWall?: boolean;
  isGate?: boolean;
  isMarket?: boolean;
  exclusiveTo?: CivId;
  passiveIncome?: Partial<Record<ResourceType, number>>;
  requiresBuilding?: BuildingTypeId;
  requiredTech?: TechId;
  hotkey?: string;
}

export interface TechDefinition {
  id: TechId;
  name: string;
  description: string;
  age: AgeId;
  researchedAt: BuildingTypeId;
  cost: ResourceCost;
  researchTime: number; // seconds
  requiresTech?: TechId;
  exclusiveTo?: CivId;
  unavailableTo?: CivId[];
  advancesToAge?: AgeId;
  upgradesUnitFrom?: UnitTypeId;
  upgradesUnitTo?: UnitTypeId;
  upgradesBuildingFrom?: BuildingTypeId;
  upgradesBuildingTo?: BuildingTypeId;
  hotkey?: string;
}

export interface CivDefinition {
  id: CivId;
  name: string;
  subtitle: string;
  architecture: ArchStyle;
  uniqueUnit: UnitTypeId;
  eliteUniqueUnit: UnitTypeId;
  castleUniqueTech: TechId;
  imperialUniqueTech: TechId;
  bonuses: string[];
  teamBonus: string;
  disabledUnits: UnitTypeId[];
  disabledTechs: TechId[];
  emblemColor: string;
}

export interface Vec2 {
  x: number;
  y: number;
}

export type UnitOrderType =
  | 'idle'
  | 'move'
  | 'attack_move'
  | 'attack_unit'
  | 'attack_building'
  | 'attack_ground'
  | 'gather'
  | 'return_resource'
  | 'build'
  | 'repair'
  | 'garrison'
  | 'visit'
  | 'heal'
  | 'convert'
  | 'pickup_relic'
  | 'deposit_relic'
  | 'patrol';

export interface UnitOrder {
  /** Shared pace for this formation order, preserved in saves. */
  formationSpeed?: number;
  /** Orientation to adopt on arrival at a drawn battle line. */
  finalFacing?: number;
  type: UnitOrderType;
  targetX?: number;
  targetY?: number;
  targetEntityId?: number;
  patrolOriginX?: number;
  patrolOriginY?: number;
  resourceFallbackType?: ResourceType;
}

/** A jump in progress: two hops and a double kick, a hop out of the saddle or a vault back into it. */
export interface HeroLeap {
  kind: 'kick' | 'hop' | 'vault';
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** Seconds since take-off, and seconds in the air altogether. */
  time: number;
  duration: number;
  /** He sprang from the saddle, so the jump starts higher. */
  mounted: boolean;
  targetId?: number;
  /** Which part of the kick he is in: first hop, second hop, or the jump. from and to belong to that part. */
  hop?: number;
  struck?: boolean;
}

/** The hero's horse, loose on the field while he fights on foot. */
export interface Steed {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facing: number;
  /** Whistled for, so he runs in to be mounted. Otherwise he keeps near his rider. */
  called: boolean;
  path: Vec2[];
  pathIndex: number;
}

export interface UnitEntity {
  kind: 'unit';
  id: number;
  ownerId: number;
  type: UnitTypeId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  facing: number; // radians, 0 = +x (SE in iso), used for 8/16-dir sprites
  hp: number;
  maxHp: number;
  stance: UnitStance;
  animState: UnitAnimState;
  animTime: number;
  order: UnitOrder;
  path: Vec2[];
  pathIndex: number;
  /** Distance covered on a straight attack run and time at rest with pikes set. */
  chargeRun?: number;
  chargeUntil?: number;
  chargeBearing?: number;
  braceTime?: number;
  attackCooldown: number;
  gatherTimer: number;
  carryType: ResourceType | null;
  carryAmount: number;
  carryingRelic: boolean;
  faith: number; // 0..100 for monks
  conversionProgress: number;
  garrisonedInId: number | null;
  garrisonedUnitIds: number[]; // for Rams
  packed?: boolean; // for Trebuchets
  packTimer?: number;
  lastDamagedTick: number;
  idleSinceTick: number;
  homeX: number; // for defensive stance leash
  homeY: number;
  hitFlashTimer: number;
  /** Character veterancy, active tactical ability, combat combo & physical reaction state */
  kills?: number;
  abilityKind?: UnitAbilityKind;
  abilityCooldown?: number;
  abilityActiveUntil?: number;
  attackCount?: number;
  inspiredUntil?: number;
  stunUntil?: number;
  hitRecoil?: number;
  /** Closest approach to the current work and seconds without getting closer. */
  stall?: { id: number; best: number; time: number };
  /** Orders to carry out next, in turn. */
  queued?: GameCommand[];
  /** Riding out on his own to map the land. */
  exploring?: boolean;
  scoutDanger?: Vec2;
  scoutSkip?: number[];
  leap?: HeroLeap;
  /** The hero closing in on a man he was told to kick. */
  rush?: { targetId: number; until: number };
  steed?: Steed;
  /** When the hero last shouted. */
  cryTick?: number;
  /** Thrown back by a blow: tiles still to travel, and ticks to do it in. */
  shove?: { dx: number; dy: number; ticks: number };
  /** A slap stays tied to its original target through windup and follow-through. */
  slap?: { targetId: number; start: number; landed: boolean; distance?: number };
  knockedDownAt?: number;
  /** Non-controllable town citizen profile. Owned by ownerId=-1; team/civ follow factionId. */
  npc?: NpcProfile;
  /** Sent into a place of the town: on his way there, or in it since a tick. */
  visit?: { place: string; inside: boolean; since: number };
  /** The house where his family lives. */
  homeId?: number;
}

export type NpcRole = 'stroller' | 'yard' | 'pitch' | 'medieval_town';

export interface NpcProfile {
  /** Player ID (0 or 1) whose civilization/town this NPC belongs to (team, civ, Loom durability). */
  factionId: number;
  /** Visual townsfolk outfit index (0..13 for Türkiye, 0..7 for medieval civs). */
  style: number;
  /** Visual height scale (e.g. 0.7 for schoolyard children, 1.0 for adults). */
  scale: number;
  role: NpcRole;
  /** Walk graph node indices (Turkish pavement network). */
  from?: number;
  to?: number;
  /** Lateral pavement offset in tiles. */
  side?: number;
  /** Seconds remaining standing still/browsing. */
  rest?: number;
  /** Home anchor in world tile coordinates. */
  homeX: number;
  homeY: number;
  /** Current wandering target in world tile coordinates. */
  goalX?: number;
  goalY?: number;
  /** Base walk speed in tiles/sec. */
  walkSpeed: number;
  /** Seconds remaining fleeing from nearby danger or attacks. */
  panicTimer?: number;
  /** World coordinates of the threat being fled. */
  threatX?: number;
  threatY?: number;
  /** Optional list of town plaza/street patrol anchors (medieval/outpost NPCs). */
  patrolIndex?: number;
}

export interface TownBallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export type DiscoveryKind = 'caravan' | 'camp' | 'shrine' | 'watchpost';

/** Something worth riding out for. */
export interface Discovery {
  id: number;
  kind: DiscoveryKind;
  x: number;
  y: number;
  claimedBy: number | null;
  claimedTick: number;
  spotted?: boolean;
}

export interface ProductionQueueItem {
  kind: 'unit' | 'tech';
  id: string; // UnitTypeId | TechId
  totalTime: number;
  remainingTime: number;
}

export type GateOrientation = 'ne_sw' | 'nw_se';

export interface BuildingEntity {
  kind: 'building';
  id: number;
  ownerId: number;
  type: BuildingTypeId;
  tileX: number; // top-left grid tile
  tileY: number;
  /** Footprint along x, in tiles. */
  size: number;
  /** Footprint along y. Equal to `size` for every square building. */
  sizeY: number;
  /** Which of the baked town models stands here (Türkiye). */
  skin?: string;
  /** Where that model really stands relative to the middle of the footprint, in tiles. */
  offX?: number;
  offY?: number;
  hp: number;
  maxHp: number;
  constructed: boolean;
  buildProgress: number; // 0..1
  queue: ProductionQueueItem[];
  rallyPoint: { x: number; y: number; targetEntityId?: number } | null;
  garrisonedUnitIds: number[];
  relicsGarrisoned: number;
  attackCooldown: number;
  farmFoodRemaining?: number;
  gateLocked?: boolean;
  gateOpen?: boolean;
  gateOrientation?: GateOrientation;
  lastDamagedTick: number;
  hitFlashTimer: number;
}

export interface ResourceNodeEntity {
  kind: 'resource';
  id: number;
  type: ResourceNodeType;
  resourceType: ResourceType | 'relic';
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  amount: number;
  maxAmount: number;
  ownerId: number; // -1 for Gaia/neutral, or playerId for captured sheep
  hp?: number; // for herdables/boars
  maxHp?: number;
  vx?: number;
  vy?: number;
  aggroTargetId?: number | null; // for boars
  depleted: boolean;
  variant: number; // visual variation 0..3
}

export interface ProjectileEntity {
  id: number;
  ownerId: number;
  sourceId: number;
  type:
    | 'arrow'
    | 'fire_arrow'
    | 'bolt'
    | 'javelin'
    | 'boulder'
    | 'trebuchet_rock'
    | 'scimitar'
    | 'cannonball'
    | 'musket_ball'
    | 'bullet';
  startX: number;
  startY: number;
  x: number;
  y: number;
  z: number; // visual arc height in tiles
  targetX: number;
  targetY: number;
  targetEntityId: number | null;
  speed: number;
  progress: number; // 0..1
  totalDist: number;
  damage: number;
  attackType: 'melee' | 'pierce';
  bonusDamage: Partial<Record<ArmorClass, number>>;
  splashRadius: number;
  sourceElevation: number;
  arcHeight: number;
}

export interface VisualEffectEvent {
  id: number;
  type:
    | 'hit_spark'
    | 'melee_slash'
    | 'charge'
    | 'brace'
    | 'flank'
    | 'shield_block'
    | 'cleave'
    | 'ability'
    | 'veteran_up'
    | 'inspire'
    | 'blood'
    | 'explosion'
    | 'cannon_blast'
    | 'cannon_impact'
    | 'musket_flash'
    | 'ram_smash'
    | 'dust'
    | 'build_complete'
    | 'building_collapse'
    | 'unit_death'
    | 'age_up'
    | 'convert_flash'
    | 'heal_spark'
    | 'resource_dropoff'
    | 'attack_alert'
    | 'move_marker'
    | 'attack_marker'
    | 'hero_cry'
    | 'kick_impact'
    | 'steed_flees';
  x: number;
  y: number;
  color?: string;
  text?: string;
  /** Optional metadata for directional slashes, cannon blasts, unit deaths, and crumbling buildings */
  angle?: number;
  size?: number;
  entityType?: string;
  arch?: ArchStyle;
  ownerId?: number;
  unitId?: number;
  /** Preserves townsfolk civilian appearance & scale on falling corpses. */
  townsfolk?: number;
  scale?: number;
  createdTick: number;
  durationTicks: number;
}

export interface PlayerColor {
  id: number;
  name: string;
  hex: string;
  num: number;
}

export const PLAYER_COLORS: PlayerColor[] = [
  { id: 0, name: 'Royal Blue', hex: '#2b6cb0', num: 0x2b6cb0 },
  { id: 1, name: 'Crimson Red', hex: '#c53030', num: 0xc53030 },
  { id: 2, name: 'Emerald Green', hex: '#2f855a', num: 0x2f855a },
  { id: 3, name: 'Imperial Gold', hex: '#d69e2e', num: 0xd69e2e },
  { id: 4, name: 'Teal Cyan', hex: '#2c7a7b', num: 0x2c7a7b },
  { id: 5, name: 'Byzantine Purple', hex: '#805ad5', num: 0x805ad5 },
  { id: 6, name: 'Burnt Orange', hex: '#dd6b20', num: 0xdd6b20 },
  { id: 7, name: 'Steel Grey', hex: '#718096', num: 0x718096 },
];

export interface PlayerState {
  id: number;
  name: string;
  civ: CivId;
  colorIndex: number;
  isAI: boolean;
  aiDifficulty: 'standard' | 'moderate' | 'hard';
  team: number;
  age: AgeId;
  resources: ResourceBag;
  pop: number;
  popCap: number;
  maxPopCap: number;
  researchedTechs: TechId[];
  researchingTechs: TechId[];
  unitUpgrades: Partial<Record<UnitTypeId, UnitTypeId>>;
  buildingUpgrades: Partial<Record<BuildingTypeId, BuildingTypeId>>;
  autoReseedFarms: boolean;
  townBellActive: boolean;
  defeated: boolean;
  relicsHeld: number;
  wonderBuiltTick: number | null;
  relicCountdownStartTick: number | null;
  stats: {
    unitsTrained: number;
    unitsLost: number;
    unitsKilled: number;
    buildingsBuilt: number;
    buildingsRazed: number;
    foodCollected: number;
    woodCollected: number;
    goldCollected: number;
    stoneCollected: number;
  };
}

export type MapType = 'arabia' | 'black_forest' | 'gold_rush' | 'riverlands' | 'anadolu';
export type MapSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge';
export type VictoryMode = 'standard' | 'conquest';

export type MatchPreset = 'classic' | 'post_imperial' | 'imperial_siege' | 'free_build';
export type StartingResourcesMode = 'standard' | 'high' | '10k' | 'deathmatch';

export interface MatchConfig {
  seed: number;
  mapType: MapType;
  mapSize: MapSize;
  victoryMode: VictoryMode;
  startingResources: StartingResourcesMode;
  startingAge?: AgeId;
  postImperial?: boolean;
  preset?: MatchPreset;
  /** When true, AI opponents stay peaceful and do not attack so the player can build freely. */
  peaceful?: boolean;
  maxPop: number;
  playerCiv: CivId;
  playerColor: number;
  aiCiv: CivId;
  aiColor: number;
  aiDifficulty: 'standard' | 'moderate' | 'hard';
  /** 'cycle' runs a full day and shortens sight after dark. Unset runs the same sky for looks only. */
  daylight?: 'cycle' | 'day' | 'golden' | 'night';
  /** Caravans, camps, shrines and watchposts to find in the wild. */
  discoveries?: boolean;
  /** Poyraz Alp rides with the player from the start. */
  hero?: boolean;
  tokatci?: boolean;
  /** Corner tile of the Türkiye starting town, set when the match is laid out. */
  townOrigin?: { x: number; y: number };
}

export interface TileData {
  terrain: TerrainType;
  elevation: number; // 0, 1, 2, 3
  variant: number; // 0..3 texture variant
}

export interface MarketPrices {
  food: number; // gold per 100 food
  wood: number; // gold per 100 wood
  stone: number; // gold per 100 stone
}

export interface GameAlert {
  id: number;
  tick: number;
  message: string;
  x?: number;
  y?: number;
  kind: 'info' | 'warning' | 'danger' | 'age' | 'victory';
}

export interface GameStateSnapshot {
  tick: number;
  elapsedSeconds: number;
  paused: boolean;
  gameSpeed: number;
  winnerTeam: number | null;
  victoryReason: string | null;
  config: MatchConfig;
  mapWidth: number;
  mapHeight: number;
  players: PlayerState[];
  marketPrices: MarketPrices;
}

export type SoundEventName =
  | 'select_villager'
  | 'select_military'
  | 'select_building'
  | 'move_order'
  | 'attack_order'
  | 'chop'
  | 'mine'
  | 'farm'
  | 'build_hammer'
  | 'build_complete'
  | 'sword_hit'
  | 'bow_shot'
  | 'siege_fire'
  | 'siege_impact'
  | 'cannon_fire'
  | 'cannon_impact'
  | 'musket_fire'
  | 'ram_hit'
  | 'unit_death'
  | 'building_collapse'
  | 'castle_crumble'
  | 'age_up'
  | 'train_complete'
  | 'tech_complete'
  | 'under_attack'
  | 'horn_horn'
  | 'convert'
  | 'relic_pickup'
  | 'error'
  | 'ui_click'
  | 'victory'
  | 'defeat'
  | 'hero_cry'
  | 'hero_kick'
  | 'slap_voice'
  | 'slap'
  | 'horse_call'
  | 'rifle_fire'
  | 'mg_burst';

export interface SoundEvent {
  sound: SoundEventName;
  x?: number;
  y?: number;
  volume?: number;
}

// Commands submitted from Player UI / AI to the Simulation Engine
export type GameCommand =
  | { type: 'move'; playerId: number; unitIds: number[]; x: number; y: number; formation?: FormationType; attackMove?: boolean; front?: { facing: number; span: number } }
  | { type: 'attack'; playerId: number; unitIds: number[]; targetId: number }
  | { type: 'attack_ground'; playerId: number; unitIds: number[]; x: number; y: number }
  | { type: 'gather'; playerId: number; unitIds: number[]; resourceId: number }
  | {
      type: 'build_place';
      playerId: number;
      villagerIds: number[];
      buildingType: BuildingTypeId;
      tileX: number;
      tileY: number;
      gateOrientation?: GateOrientation;
      queue?: boolean;
    }
  | {
      type: 'build_wall_line';
      playerId: number;
      villagerIds: number[];
      buildingType: 'palisade_wall' | 'stone_wall';
      tiles: Array<{ tileX: number; tileY: number }>;
      queue?: boolean;
    }
  | { type: 'build_assist'; playerId: number; villagerIds: number[]; buildingId: number }
  | { type: 'repair'; playerId: number; villagerIds: number[]; targetId: number }
  | { type: 'garrison'; playerId: number; unitIds: number[]; targetBuildingId: number }
  | { type: 'ungarrison'; playerId: number; buildingId: number }
  /** Go into a shop, a café, a home... 'home' is his own. hurry: be there at once. */
  | { type: 'visit'; playerId: number; unitId: number; place: string; hurry?: boolean }
  | { type: 'leave_place'; playerId: number; unitId: number }
  | { type: 'town_bell'; playerId: number; townCenterId: number }
  | { type: 'stop'; playerId: number; unitIds: number[] }
  | { type: 'patrol'; playerId: number; unitIds: number[]; x: number; y: number }
  | { type: 'set_stance'; playerId: number; unitIds: number[]; stance: UnitStance }
  | { type: 'train'; playerId: number; buildingId: number; unitType: UnitTypeId }
  | { type: 'research'; playerId: number; buildingId: number; techId: TechId }
  | { type: 'cancel_queue'; playerId: number; buildingId: number; queueIndex: number }
  | { type: 'set_rally'; playerId: number; buildingId: number; x: number; y: number; targetEntityId?: number }
  | { type: 'delete'; playerId: number; entityIds: number[] }
  | { type: 'market_trade'; playerId: number; action: 'buy' | 'sell'; resource: 'food' | 'wood' | 'stone' }
  | { type: 'toggle_auto_reseed'; playerId: number }
  | { type: 'toggle_gate_lock'; playerId: number; buildingId: number }
  | { type: 'pack_trebuchet'; playerId: number; unitIds: number[] }
  | { type: 'pickup_relic'; playerId: number; monkIds: number[]; relicId: number }
  | { type: 'deposit_relic'; playerId: number; monkIds: number[]; monasteryId: number }
  | { type: 'heal'; playerId: number; monkIds: number[]; targetUnitId: number }
  | { type: 'convert'; playerId: number; monkIds: number[]; targetUnitId: number }
  | { type: 'use_ability'; playerId: number; unitIds: number[] }
  /** The hero gets off his horse, or whistles for it. */
  | { type: 'hero_mount'; playerId: number; unitIds: number[] }
  | { type: 'auto_scout'; playerId: number; unitIds: number[]; on: boolean }
  /** Carry this out after the units finish what they are doing. */
  | { type: 'enqueue'; playerId: number; order: GameCommand };

export const MAP_SIZE_TILES: Record<MapSize, number> = {
  tiny: 72,
  small: 96,
  medium: 120,
  large: 144,
  huge: 180,
};

export const AGE_NAMES: Record<AgeId, string> = {
  0: 'Dark Age',
  1: 'Feudal Age',
  2: 'Castle Age',
  3: 'Imperial Age',
};

export const SIM_TICKS_PER_SECOND = 20;
export const SIM_DT = 1 / SIM_TICKS_PER_SECOND;
