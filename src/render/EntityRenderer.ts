// Authentic Age of Empires II PixiJS v8 Isometric Entity, Building, Resource,
// Projectile, Particle, and Visual Effects Renderer.
// Supports smooth tick interpolation, Fog of War culling, SpriteRigLibrary sprites
// with automatic medieval vector fallbacks, team-color identity, construction stages,
// burning building fire & smoke, parabolic 3D projectiles, and reverse-painter hit testing.

import { fracture, fall, type Shard } from './Fracture';
import { Container, Graphics, MeshSimple, Sprite, Text, Texture } from 'pixi.js';
import { UNIT_SPRITE_MANIFEST } from '../assets/SpriteManifest';
import { DiscoveryLayer } from './DiscoveryArt';
import { EffectSprites } from './EffectSprites';
import { billow, burn, chimney, dustWave, flame, impact, muzzle } from './BattleEffects';
import { standard, hearths, turkishFlag } from './VillageDetails';
import { Workshop, Worksite } from './Worksite';
import { VillageArt } from './VillageArt';
import type { TownScenery } from './TownScenery';
import { SIM_DT } from '../core/types';
import { CastShadows, Courtyards, sweptBlock } from './Landscape';
import { leapPhase, quantizeFacing, type ActorPose } from './ActorPose';
import { leapHeight } from './HeroModel';
import { KICK, LEAP_LAND, LEAP_SPRING } from '../sim/LeapBeats';
import { flightAt } from './Flight';
import { mobileEngine } from './Engines';
import { ActorFrames } from './ActorFrames';
import { CropFields } from './CropFields';
import type { IGameEngine } from '../core/contracts';
import {
  PLAYER_COLORS,
  type BuildingEntity,
  type BuildingTypeId,
  type GameCommand,
  type ProjectileEntity,
  type ResourceNodeEntity,
  type ResourceType,
  type UnitAnimState,
  type UnitEntity,
  type UnitTypeId,
  type Vec2,
  type VisualEffectEvent,
} from '../core/types';
import { BUILDINGS, CIVS, HERO, UNITS, isHero } from '../sim/GameData';
import {
  getVeterancyRank,
  getVisualArmorTier,
  getVisualWeaponTier,
  isAbilityActive,
  isInspired,
} from '../sim/Tactics';
import {
  ELEV_H,
  HALF_TILE_H,
  HALF_TILE_W,
  getIsoDepth,
  getScreenFacingVector,
  shouldMirrorHorizontal,
  tileToScreen,
} from './IsoMath';
import {
  SpriteRigLibrary,
  computeProceduralTransform,
  type ArchStyle,
  type RubbleKind,
} from './SpriteRig';
import type { TerrainRenderer, WorldRect } from './TerrainRenderer';

export type HitTestResult =
  | { kind: 'unit'; id: number; entity: UnitEntity }
  | { kind: 'building'; id: number; entity: BuildingEntity }
  | { kind: 'resource'; id: number; entity: ResourceNodeEntity };

interface UnitRenderNode {
  container: Container;
  teamRing: Graphics;
  sprite: Sprite;
  fallback: Graphics | null;
  badge: Graphics;
  lastType: string;
  lastColor: number;
  lastToolPhase?: number;
  lastBadgeKey: string;
  usedFallback: boolean;
  gallopDustTimer: number;
  /** Last seen point of the hero's jump, to kick up dust once at each end. */
  leapSeen?: number;
  screenX: number;
  screenY: number;
  displayHeight: number;
  hitHalfW: number;
  depth: number;
  visibleOnScreen: boolean;
}

/** The hero's horse with nobody on it. */
interface LooseHorse {
  node: UnitRenderNode;
  body: UnitEntity;
  seen: boolean;
}

interface BuildingRenderNode {
  fireSeverity: number;
  ignition?: number;
  extinguished?: number;
  apron: Sprite;
  container: Container;
  shadow: Graphics;
  site?: Worksite;
  sprite: Sprite;
  fallback: Graphics | null;
  banner: Graphics;
  hpBar: Graphics;
  inFarmLayer: boolean;
  lastType: string;
  lastArch: ArchStyle;
  lastColor: number;
  lastConstructed: boolean;
  lastBannerKey: string;
  lastHpKey: string;
  usedFallback: boolean;
  screenX: number;
  screenY: number;
  displayHeight: number;
  hitHalfW: number;
  depth: number;
  visibleOnScreen: boolean;
  /** Town model shown here, and where it stands. */
  model?: { name: string; x: number; y: number };
}

interface ResourceRenderNode {
  container: Container;
  shadow: Graphics;
  aura: Graphics;
  sprite: Sprite;
  fallback: Graphics | null;
  hpBar: Graphics;
  lastType: string;
  lastHpKey: string;
  usedFallback: boolean;
  screenX: number;
  screenY: number;
  displayHeight: number;
  hitHalfW: number;
  depth: number;
  visibleOnScreen: boolean;
  seenStamp: number;
}

const TREE_TINTS = [0xfff6da, 0xe1f3d6, 0xdbe7bb, 0xffead0, 0xfffcf3] as const;
const MINE_TINTS = [0xfff4e4, 0xe1e2e8, 0xdacbb5, 0xffffff] as const;
const RES_CHUNK_SHIFT = 4; // 16x16 tiles per spatial resource chunk
const MAX_CACHED_RESOURCE_NODES = 1400;

interface Particle {
  seed?: number;
  landed?: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  maxAge: number;
  sizeStart: number;
  sizeEnd: number;
  color: number;
  alphaStart: number;
  kind: 'smoke' | 'spark' | 'dust' | 'stone' | 'timber' | 'ember';
  gravity?: number;
  groundY?: number;
  bounce?: number;
  drag?: number;
  rot?: number;
  vRot?: number;
  aspect?: number;
}

interface LostBuilding {
  model?: { name: string; x: number; y: number };
  id: number;
  x: number;
  y: number;
  flip: boolean;
  unfinished: boolean;
  severity: number;
  ignition?: number;
  extinguished?: number;
}

interface CollapsingBuildingAnim {
  source?: LostBuilding;
  displayWidth: number;
  fireY: number;
  container: Container;
  pieces: { mesh: MeshSimple; shard: Shard; x: number; y: number }[];
  fallback: Graphics | null;
  tileX: number;
  tileY: number;
  screenX: number;
  screenY: number;
  size: number;
  buildingType: BuildingTypeId;
  arch: ArchStyle;
  displayHeight: number;
  age: number;
  seed: number;
  debrisBurstFired: boolean;
  rubbleSpawned: boolean;
}

interface PersistentRubble {
  container: Container;
  tileX: number;
  tileY: number;
  screenX: number;
  screenY: number;
  size: number;
  age: number;
  maxAge: number;
  smokeTimer: number;
}

interface UnitCorpseAnim {
  actor: { pose: ActorPose; mounted: boolean; scale: number } | null;
  container: Container;
  shadow: Graphics;
  visual: Sprite | Graphics;
  tileX: number;
  tileY: number;
  screenX: number;
  screenY: number;
  baseScaleX: number;
  baseScaleY: number;
  fallSign: number;
  age: number;
  settledOnGround: boolean;
}

interface ScorchDecal {
  x: number;
  y: number;
  radius: number;
  age: number;
  maxAge: number;
  seed: number;
}

interface CombatVfxAnim {
  type: 'cannon_blast' | 'musket_flash' | 'cannon_impact' | 'ram_smash' | 'melee_slash';
  stone?: boolean;
  seed?: number;
  x: number;
  y: number;
  screenAngle: number;
  size: number;
  age: number;
  duration: number;
  flipSign: number;
}

interface LocalEffect {
  id: number;
  type: VisualEffectEvent['type'] | 'ping';
  tileX: number;
  tileY: number;
  color: number;
  text?: string;
  age: number;
  duration: number;
}

interface ProjectileTrail {
  fromBuilding:boolean;
  points: Vec2[];
  lastX: number;
  lastY: number;
  angle: number;
  spin: number;
  smokeTimer: number;
}

const MAX_PARTICLES = 900;
const MAX_CORPSES = 80;
const MAX_PERSISTENT_RUBBLE = 60;
const MAX_SCORCH_DECALS = 48;
const MAX_FLOATING_TEXTS = 24;
const PROJECTILE_Z_PX = 28; // Visual pixels per tile of parabolic arc height

const CAVALRY_DUST_UNITS: ReadonlySet<string> = new Set([
  'scout_cavalry',
  'light_cavalry',
  'knight',
  'cavalier',
  'camel_rider',
  'heavy_camel_rider',
  'mameluke',
  'elite_mameluke',
  'cavalry_archer',
  'heavy_cavalry_archer',
  'poyraz_alp',
]);

const FALL_ANGLE_RAD = (82 * Math.PI) / 180;

const RESOURCE_COLORS: Record<ResourceType, number> = {
  food: 0xd64545,
  wood: 0x8b5a2b,
  gold: 0xf0c238,
  stone: 0xb8c0c8,
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

const smoothIn = (t: number): number => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };

function parseHexColor(color: string | undefined, fallback: number): number {
  if (!color) return fallback;
  const cleaned = color.trim().replace(/^#|^0x/i, '');
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed & 0xffffff : fallback;
}

function shadeColor(color: number, factor: number): number {
  const r = clamp(Math.round(((color >> 16) & 0xff) * factor), 0, 255);
  const g = clamp(Math.round(((color >> 8) & 0xff) * factor), 0, 255);
  const b = clamp(Math.round((color & 0xff) * factor), 0, 255);
  return (r << 16) | (g << 8) | b;
}

function lerpColor(c1: number, c2: number, t: number): number {
  const k = clamp(t, 0, 1);
  const r = Math.round(((c1 >> 16) & 0xff) * (1 - k) + ((c2 >> 16) & 0xff) * k);
  const g = Math.round(((c1 >> 8) & 0xff) * (1 - k) + ((c2 >> 8) & 0xff) * k);
  const b = Math.round((c1 & 0xff) * (1 - k) + (c2 & 0xff) * k);
  return (r << 16) | (g << 8) | b;
}

function resolveRubbleKind(buildingType: BuildingTypeId, size: number): RubbleKind {
  if (buildingType === 'castle' || buildingType === 'wonder') {
    return 'castle';
  }
  if (
    buildingType === 'stone_wall' ||
    buildingType === 'palisade_wall' ||
    buildingType === 'gate' ||
    buildingType === 'outpost' ||
    size <= 1
  ) {
    return 'wall';
  }
  return 'building';
}

function getHealthBarColor(ratio: number): number {
  if (ratio > 0.6) return 0x3bd44a;
  if (ratio > 0.3) return 0xf2c230;
  return 0xe63b3b;
}

function pointInQuad(px: number, py: number, q: [Vec2, Vec2, Vec2, Vec2]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) & 3];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (Math.abs(cross) < 1e-4) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

export interface SceneHooks {
  /** 0 by day, 1 in the dead of night. */
  night: number;
  /** Shadow length per unit of height. */
  shadowLength: number;
  volumes: Graphics;
  lamp(x: number, y: number, rx: number, ry: number, color: number, strength: number): void;
  /** Called while effect sprites are open for the frame. */
  life(draw: EffectSprites['draw'], view: WorldRect, time: number): void;
}

export class EntityRenderer {
  /** Flat constructed farms drawn right above terrain so units walk cleanly on top. */
  public readonly farmContainer = new Container();
  /** Ground selection ellipses, building outlines, rally lines, and ground command decals. */
  public readonly groundOverlayContainer = new Container();
  /** Isometric Y-sorted 3D layer for units, buildings, resources, projectiles, and particles. */
  public readonly entityContainer = new Container();
  /** High-visibility ping layer drawn above Fog of War. */
  public readonly pingContainer = new Container();
  /** Unit bars and floating numbers, drawn over the finished picture. */
  public readonly readoutContainer = new Container();

  private readonly groundDecalGraphics = new Graphics();
  private readonly unitHpBarGraphics = new Graphics();
  private readonly projectileGraphics = new Graphics();
  private readonly particleGraphics = new Graphics();
  private readonly floatingTextContainer = new Container();
  private readonly pingGraphics = new Graphics();

  readonly village = new VillageArt();
  /** Models of the Türkiye town. Set by the renderer. */
  town: TownScenery | null = null;
  /** Outlines of people walking behind the tall houses, drawn over everything. */
  readonly behind = new Container<Sprite>();
  private behindCount = 0;
  /** Draws the townspeople and traffic while figures and shadows are being laid out. */
  ambient: (() => void) | null = null;
  get actorFrames(): ActorFrames { return this.actors; }
  readonly workshop = new Workshop();
  private readonly crews = new Map<number,number>();
  private readonly actors = new ActorFrames();
  public readonly castShadows = new CastShadows();
  /** Lamps, shadow bodies and small life, supplied by the renderer. */
  public scene: SceneHooks | null = null;
  private readonly courtyards = new Courtyards();
  private readonly finds = new DiscoveryLayer();
  private readonly crops = new CropFields();
  private readonly unitNodes = new Map<number, UnitRenderNode>();
  /** Keyed by rider, or by minus the effect when it is running off for good. */
  private readonly horses = new Map<number, LooseHorse>();
  /** Screen pixels per world pixel. */
  public magnification = 1;
  private readonly buildingNodes = new Map<number, BuildingRenderNode>();
  private readonly resourceNodes = new Map<number, ResourceRenderNode>();
  private readonly attachedResourceIds = new Set<number>();
  private resourceSyncStamp = 0;
  private resIndexEngine: IGameEngine | null = null;
  private resIndexSize = -1;
  private resIndexVersion = -1;
  private resChunkCols = 0;
  private resChunkRows = 0;
  private resStaticChunks: ResourceNodeEntity[][] = [];
  private resDynamicList: ResourceNodeEntity[] = [];
  private readonly projectileTrails = new Map<number, ProjectileTrail>();
  private readonly effectTexts = new Map<number, { txt: Text; label: string; color: number }>();
  private readonly textPool: Array<{ txt: Text; label: string; color: number }> = [];
  private readonly activeTextIds = new Set<number>();
  private readonly liveEffectIds = new Set<number>();

  readonly fx = new EffectSprites();
  private particleSequence = 0;
  private particleOverwriteIdx = 0;
  private readonly particles: Particle[] = [];
  // The simulation removes buildings before dispatching their effects.
  // Retain only last frame's visible poses until the collapse is set up.
  private readonly lostBuildings: LostBuilding[] = [];
  private readonly collapsingBuildings: CollapsingBuildingAnim[] = [];
  private readonly persistentRubbles: PersistentRubble[] = [];
  private readonly unitCorpses: UnitCorpseAnim[] = [];
  private readonly scorchDecals: ScorchDecal[] = [];
  private readonly combatVfxs: CombatVfxAnim[] = [];
  private readonly processedEffectIds = new Set<number>();
  private readonly localEffects: LocalEffect[] = [];
  private nextLocalEffectId = 1;
  private pendingCameraShake = 0;

  private readonly spriteRig: SpriteRigLibrary;
  private engine: IGameEngine | null = null;
  private terrain: TerrainRenderer | null = null;
  private elapsedTime = 0;

  constructor(spriteRig: SpriteRigLibrary) {
    this.spriteRig = spriteRig;

    this.farmContainer.label = 'farmLayer';
    this.farmContainer.sortableChildren = true;

    this.groundOverlayContainer.label = 'groundOverlayLayer';
    this.groundDecalGraphics.label = 'groundDecals';
    // Silhouettes go to the shadow mask, not into the scene.
    this.groundOverlayContainer.addChild(this.groundDecalGraphics, this.fx.ground);

    this.entityContainer.label = 'entityLayer';
    this.entityContainer.sortableChildren = true;

    this.unitHpBarGraphics.label = 'unitHpBars';
    this.unitHpBarGraphics.zIndex = 99990;
    this.projectileGraphics.label = 'projectiles';
    this.projectileGraphics.zIndex = 100000;
    this.particleGraphics.label = 'particles';
    this.particleGraphics.zIndex = 100010;
    this.floatingTextContainer.label = 'floatingTexts';
    this.floatingTextContainer.zIndex = 100020;

    // Bars and numbers belong to the player, not the scene, so night and
    // weather never dim them.
    this.readoutContainer.label = 'readoutLayer';
    this.readoutContainer.addChild(this.unitHpBarGraphics, this.floatingTextContainer);
    this.entityContainer.addChild(this.projectileGraphics);
    this.entityContainer.addChild(this.particleGraphics);
    this.fx.air.zIndex = 100011;
    this.fx.light.zIndex = 100012;
    this.entityContainer.addChild(this.fx.air, this.fx.light);

    this.behind.label = 'behindHouses';

    this.pingContainer.label = 'worldPingLayer';
    this.pingGraphics.label = 'worldPings';
    this.pingContainer.addChild(this.pingGraphics);
  }

  public attachEngine(engine: IGameEngine, terrain: TerrainRenderer): void {
    this.clearAllNodes();
    this.engine = engine;
    this.terrain = terrain;
  }

  /** Return and reset accumulated camera shake trauma impulses triggered by blasts and collapses. */
  public consumeCameraShake(): number {
    const trauma = this.pendingCameraShake;
    this.pendingCameraShake = 0;
    return trauma;
  }

  private addCameraShake(amount: number): void {
    if (amount > 0) {
      this.pendingCameraShake += amount;
    }
  }

  /** Spawn an immediate client-side ground marker or world ping (responsive even while paused). */
  public addLocalEffect(
    type: LocalEffect['type'],
    tileX: number,
    tileY: number,
    color?: string,
    text?: string,
    duration = 0.75
  ): void {
    const defaultColor =
      type === 'attack_marker'
        ? 0xf04848
        : type === 'ping'
          ? 0xffd84d
          : 0x62f258;
    this.localEffects.push({
      id: this.nextLocalEffectId++,
      type,
      tileX,
      tileY,
      color: parseHexColor(color, defaultColor),
      text,
      age: 0,
      duration: Math.max(0.15, duration),
    });
  }

  /** Main per-frame update syncing all entities, animations, particles, projectiles, and decals. */
  public update(
    alpha: number,
    dt: number,
    selectedSet: ReadonlySet<number>,
    viewport: WorldRect
  ): void {
    const engine = this.engine;
    const terrain = this.terrain;
    if (!engine || !terrain) return;

    const clampedAlpha = clamp(alpha, 0, 1);
    // Stay in sync with pause and speed changes. Once play has ended the
    // final impact and destruction sequence can still run to completion.
    const now = engine.winnerTeam === null ? (engine.tick+clampedAlpha)*SIM_DT : this.elapsedTime+dt;
    const safeDt = clamp(now-this.elapsedTime,0,.15);
    this.elapsedTime = now;
    this.fx.begin();
    this.actors.closeUp = this.magnification > 1.9;
    for (const h of this.horses.values()) h.seen = false;

    this.groundDecalGraphics.clear();
    this.unitHpBarGraphics.clear();
    this.projectileGraphics.clear();
    this.particleGraphics.clear();
    this.pingGraphics.clear();

    const padX = 240;
    const padY = 260;
    const cull: WorldRect = {
      minX: viewport.minX - padX,
      maxX: viewport.maxX + padX,
      minY: viewport.minY - padY,
      maxY: viewport.maxY + padY,
    };

    this.castShadows.length = this.scene?.shadowLength ?? 0.8;
    this.updateAndRenderScorchDecals(safeDt, cull);
    this.syncResources(engine, terrain, selectedSet, cull);
    this.syncBuildings(engine, terrain, selectedSet, cull, safeDt);
    this.behindCount = 0;
    this.syncUnits(engine, terrain, selectedSet, cull, clampedAlpha, safeDt);
    for (let i = this.behindCount; i < this.behind.children.length; i++) {
      const child = this.behind.children[i] as Sprite;
      child.visible = false;
      child.texture = Texture.EMPTY;
    }
    this.behind.visible = this.behindCount > 0;
    if (engine.discoveries.length > 0) {
      this.finds.update(engine, terrain, this.entityContainer, this.castShadows, this.fx.draw, cull, this.elapsedTime,
        (...a) => this.scene?.lamp(...a), this.scene?.night ?? 0);
    }
    this.renderRallyLines(engine, terrain, selectedSet);
    this.renderPlans(engine, terrain, selectedSet);
    this.renderBombardTargets(engine, terrain, selectedSet);
    this.renderProjectiles(engine, terrain, cull, safeDt, clampedAlpha);
    this.renderEngineEffects(engine, terrain, clampedAlpha, cull);
    this.renderLocalEffects(terrain, clamp(dt,0,.1));
    this.updateCollapsingBuildings(safeDt, cull);
    this.updatePersistentRubble(engine, safeDt, cull);
    this.updateUnitCorpses(safeDt, cull);
    this.ambient?.();
    this.tidyHorses();
    this.castShadows.finish();
    this.town?.finishShades();
    this.actors.finish();
    this.updateAndRenderCombatVfxs(safeDt, cull);
    this.updateAndRenderParticles(safeDt, cull);
    this.scene?.life(this.fx.draw, cull, this.elapsedTime);
    this.fx.finish();
  }

  // ============================================================================
  // Hit-Testing & Box Selection Queries (Reverse Painter's Order)
  // ============================================================================

  public hitTest(worldX: number, worldY: number): HitTestResult | null {
    const engine = this.engine;
    const terrain = this.terrain;
    if (!engine || !terrain) return null;

    // 1. Units first (front-most depth wins; units standing in front of buildings win clicks!)
    let bestUnit: { id: number; entity: UnitEntity; depth: number; distSq: number } | null = null;
    for (const [id, node] of this.unitNodes) {
      if (!node.visibleOnScreen) continue;
      const unit = engine.units.get(id);
      if (!unit) continue;

      const left = node.screenX - node.hitHalfW;
      const right = node.screenX + node.hitHalfW;
      const top = node.screenY - node.displayHeight * 0.96;
      const bottom = node.screenY + 10;

      if (worldX >= left && worldX <= right && worldY >= top && worldY <= bottom) {
        const dx = worldX - node.screenX;
        const dy = worldY - (node.screenY - node.displayHeight * 0.45);
        const distSq = dx * dx + dy * dy;
        if (
          !bestUnit ||
          node.depth > bestUnit.depth + 0.35 ||
          (Math.abs(node.depth - bestUnit.depth) <= 0.35 && distSq < bestUnit.distSq)
        ) {
          bestUnit = { id, entity: unit, depth: node.depth, distSq };
        }
      }
    }
    if (bestUnit) {
      return { kind: 'unit', id: bestUnit.id, entity: bestUnit.entity };
    }

    // 2. Non-farm 3D buildings & resources sorted together by exact isometric front-to-back depth
    let bestObj: (HitTestResult & { depth: number }) | null = null;

    for (const [id, node] of this.buildingNodes) {
      if (!node.visibleOnScreen) continue;
      const b = engine.buildings.get(id);
      if (!b || b.type === 'farm') continue;

      const quad = this.getBuildingFootprintQuad(terrain, b);
      const inFootprint = pointInQuad(worldX, worldY, quad);
      const inSprite = b.skin && this.town ? this.town.hit(b, worldX, worldY) :
        worldX >= node.screenX - node.hitHalfW &&
        worldX <= node.screenX + node.hitHalfW &&
        worldY >= node.screenY - node.displayHeight * 0.84 &&
        worldY <= node.screenY + b.size * HALF_TILE_H * 0.55;

      if (inFootprint || inSprite) {
        if (!bestObj || node.depth > bestObj.depth) {
          bestObj = { kind: 'building', id, entity: b, depth: node.depth };
        }
      }
    }

    for (const id of this.attachedResourceIds) {
      const node = this.resourceNodes.get(id);
      if (!node || !node.visibleOnScreen) continue;
      const res = engine.resources.get(id);
      if (!res || res.depleted) continue;

      const left = node.screenX - node.hitHalfW;
      const right = node.screenX + node.hitHalfW;
      const top = node.screenY - node.displayHeight * 0.9;
      const bottom = node.screenY + 12;

      if (worldX >= left && worldX <= right && worldY >= top && worldY <= bottom) {
        if (!bestObj || node.depth > bestObj.depth) {
          bestObj = { kind: 'resource', id, entity: res, depth: node.depth };
        }
      }
    }

    if (bestObj) {
      return bestObj.kind === 'building'
        ? { kind: 'building', id: bestObj.id, entity: bestObj.entity }
        : { kind: 'resource', id: bestObj.id, entity: bestObj.entity };
    }

    // 3. Flat farms checked last so units/trees/buildings overlapping a farm always win clicks
    for (const [id, node] of this.buildingNodes) {
      if (!node.visibleOnScreen) continue;
      const b = engine.buildings.get(id);
      if (!b || b.type !== 'farm') continue;
      const quad = this.getBuildingFootprintQuad(terrain, b);
      if (pointInQuad(worldX, worldY, quad)) {
        return { kind: 'building', id, entity: b };
      }
    }

    return null;
  }

  /** Return all currently visible friendly units whose anchor/body lies inside a world rectangle. */
  public queryFriendlyUnitsInWorldRect(rect: WorldRect): UnitEntity[] {
    const engine = this.engine;
    if (!engine) return [];
    const humanId = engine.humanPlayerId;
    const out: UnitEntity[] = [];

    for (const [id, node] of this.unitNodes) {
      if (!node.visibleOnScreen) continue;
      const unit = engine.units.get(id);
      if (!unit || unit.ownerId !== humanId || unit.garrisonedInId !== null) continue;

      const cx = node.screenX;
      const cy = node.screenY - node.displayHeight * 0.35;
      if (
        (cx >= rect.minX && cx <= rect.maxX && cy >= rect.minY && cy <= rect.maxY) ||
        (node.screenX >= rect.minX &&
          node.screenX <= rect.maxX &&
          node.screenY >= rect.minY &&
          node.screenY <= rect.maxY)
      ) {
        out.push(unit);
      }
    }
    return out;
  }

  /** Return all currently visible friendly units of a given UnitTypeId inside the viewport (for double-click). */
  public queryVisibleFriendlyUnitsByType(unitType: string, viewport: WorldRect): UnitEntity[] {
    const engine = this.engine;
    if (!engine) return [];
    const humanId = engine.humanPlayerId;
    const out: UnitEntity[] = [];

    for (const [id, node] of this.unitNodes) {
      if (!node.visibleOnScreen) continue;
      const unit = engine.units.get(id);
      if (!unit || unit.ownerId !== humanId || unit.garrisonedInId !== null) continue;
      if (isHero(unitType) ? !isHero(unit.type) : unit.type !== unitType) continue;

      if (
        node.screenX >= viewport.minX &&
        node.screenX <= viewport.maxX &&
        node.screenY >= viewport.minY &&
        node.screenY <= viewport.maxY + 40
      ) {
        out.push(unit);
      }
    }
    return out;
  }

  /** Returns whether an entity ID is currently selectable/visible for the human player. */
  public isEntityVisibleToHuman(id: number): boolean {
    const engine = this.engine;
    if (!engine) return false;
    const humanId = engine.humanPlayerId;

    const unit = engine.units.get(id);
    if (unit) {
      if (unit.garrisonedInId !== null) return false;
      if (unit.ownerId === humanId) return true;
      return this.getFogAt(engine, humanId, unit.x, unit.y) === 2;
    }

    const b = engine.buildings.get(id);
    if (b) {
      if (b.ownerId === humanId) return true;
      return this.getBuildingMaxVisibility(engine, humanId, b) >= 1;
    }

    const res = engine.resources.get(id);
    if (res) {
      if (res.depleted) return false;
      if (res.ownerId === humanId) return true;
      return this.getFogAt(engine, humanId, res.x, res.y) >= 1;
    }

    return false;
  }

  // ============================================================================
  // Units Rendering
  // ============================================================================

  private syncUnits(
    engine: IGameEngine,
    terrain: TerrainRenderer,
    selectedSet: ReadonlySet<number>,
    cull: WorldRect,
    alpha: number,
    dt: number
  ): void {
    const humanId = engine.humanPlayerId;

    // Remove stale unit nodes
    for (const [id, node] of this.unitNodes) {
      if (!engine.units.has(id)) {
        this.entityContainer.removeChild(node.container);
        node.container.destroy({ children: true });
        this.unitNodes.delete(id);
      }
    }

    for (const [id, unit] of engine.units) {
      // Hide garrisoned units and enemy units not on actively visible (2) tiles
      const isOwn = unit.ownerId === humanId;
      const isVisibleByFog =
        unit.garrisonedInId === null &&
        (isOwn || this.getFogAt(engine, humanId, unit.x, unit.y) === 2);

      let node = this.unitNodes.get(id);
      if (!isVisibleByFog) {
        if (node) {
          node.container.visible = false;
          node.visibleOnScreen = false;
        }
        continue;
      }

      // Smooth simulation tick interpolation (guard against initial spawn teleport)
      const jumpDist = Math.hypot(unit.x - unit.prevX, unit.y - unit.prevY);
      const rx = jumpDist > 4 ? unit.x : unit.prevX + (unit.x - unit.prevX) * alpha;
      const ry = jumpDist > 4 ? unit.y : unit.prevY + (unit.y - unit.prevY) * alpha;
      const elev = terrain.getElevationAt(rx, ry);
      const screenPos = tileToScreen(rx, ry, elev);

      const inView =
        screenPos.x >= cull.minX &&
        screenPos.x <= cull.maxX &&
        screenPos.y >= cull.minY &&
        screenPos.y <= cull.maxY;

      if (!inView) {
        if (node) {
          node.container.visible = false;
          node.visibleOnScreen = false;
        }
        continue;
      }

      if (!node) {
        node = this.createUnitNode();
        this.unitNodes.set(id, node);
        this.entityContainer.addChild(node.container);
      }

      const teamColor = this.getPlayerColor(engine, unit.ownerId);
      const entry = UNIT_SPRITE_MANIFEST[unit.type];
      const hasSheet = this.spriteRig.hasAnimatedTrack(unit.type, unit.animState);
      const articulated =
        !hasSheet &&
        (entry.proceduralStyle === 'humanoid' ||
          entry.proceduralStyle === 'cavalry' ||
          mobileEngine(unit.type));

      const npcScale = unit.npc?.scale ?? 1;
      // Ground contact shadow batched into fx.ground (eliminates 100+ Graphics batch breaks!)
      const shadowR = Math.max(8, entry.shadowScale * 22) * npcScale;
      const mounted = entry.proceduralStyle === 'cavalry';
      // A man in the air: his body goes up and his shadow stays down, smaller and fainter.
      let lift = 0;
      if (unit.leap) {
        const at = leapPhase(unit, alpha);
        lift = leapHeight(unit.leap.kind, unit.leap.mounted, at) * 0.866 * Math.min(1.14, entry.displayHeight / 45);
        const seen = node.leapSeen !== undefined && node.leapSeen <= at ? node.leapSeen : 0;
        const passed = (beat: number) => seen < beat && at >= beat;
        if (unit.leap.kind === 'kick') {
          for (const sec of [KICK.off[0], KICK.on[0], KICK.on[1]]) if (passed(sec / KICK.end)) this.puff(screenPos, 1);
          if (passed(KICK.off[2] / KICK.end)) this.puff(screenPos, 2);
          if (passed(KICK.land / KICK.end)) this.puff(screenPos, 4);
        } else {
          if (!unit.leap.mounted && passed(LEAP_SPRING)) this.puff(screenPos, 6);
          if (unit.leap.kind === 'hop' && passed(LEAP_LAND)) this.puff(screenPos, 2);
        }
        node.leapSeen = at;
      } else {
        node.leapSeen = undefined;
      }
      const high = Math.min(1, lift / 90);
      this.fx.draw(
        'ground',
        80,
        screenPos.x + (mounted ? 4 : 2),
        screenPos.y + 1.5,
        shadowR * (mounted ? 2.55 : 2.25) * (1 - high * 0.35),
        shadowR * (mounted ? 1.1 : 0.95) * (1 - high * 0.35),
        0.58 * (1 - high * 0.5),
        0x16141a
      );
      if (unit.steed) this.syncHorse(engine, terrain, unit, teamColor, alpha);

      // Crisp AoE2 team-colored isometric base ring under unit feet (non-articulated units only)
      if (!articulated) {
        if (node.lastColor !== teamColor || node.lastType !== unit.type) {
          const ringRx = Math.max(10, entry.shadowScale * 23);
          const ringRy = ringRx * 0.5;
          node.teamRing.clear();
          node.teamRing
            .ellipse(0, 0, ringRx, ringRy)
            .fill({ color: teamColor, alpha: 0.24 })
            .stroke({ width: 2.0, color: teamColor, alpha: 0.88 });
          node.teamRing
            .ellipse(0, 0, ringRx + 1.2, ringRy + 0.6)
            .stroke({ width: 0.9, color: 0x14110d, alpha: 0.65 });
        }
        node.teamRing.visible = true;
      } else {
        node.teamRing.visible = false;
      }

      if (articulated) {
        if (node.fallback) node.fallback.visible = false;
        node.sprite.visible = true;
        node.usedFallback = false;
        const actor = this.actors.render(
          node.sprite,
          unit,
          engine,
          rx,
          ry,
          alpha,
          teamColor,
          mounted,
          entry.displayHeight * npcScale
        );
        // Zero-cost visual hit recoil knockback nudge (replaces doubling the 3D pose cache!)
        if ((unit.hitRecoil ?? 0) > 0.02) {
          const dir = getScreenFacingVector(unit.facing);
          const kick = Math.min(3.5, (unit.hitRecoil ?? 0) * 11.5);
          node.sprite.position.set(-dir.x * kick, -dir.y * kick);
        }
        node.sprite.position.y -= lift;
        if (actor.state === 'gather' || actor.state === 'build') {
          if ((node.lastToolPhase ?? 1) < 0.5 && actor.phase >= 0.5 && actor.phase < 0.82) {
            this.workContact(actor, screenPos);
          }
          node.lastToolPhase = actor.phase;
        } else {
          node.lastToolPhase = undefined;
        }
        this.castShadows.project(node.sprite, screenPos.x, screenPos.y, false, false, 1, lift);
        // A faint torch keeps your own people readable at night; Turkish townsfolk emit warm street ambient.
        if (this.scene && this.scene.night > 0.02) {
          if (isOwn) {
            this.scene.lamp(screenPos.x, screenPos.y - 8, 62, 42, 0xffb877, 0.17 * this.scene.night);
          } else if (unit.npc && engine.getUnitFactionPlayer(unit)?.civ === 'turkiye') {
            this.scene.lamp(screenPos.x, screenPos.y - 8, 46, 32, 0xffc48a, 0.12 * this.scene.night);
          }
        }
        node.sprite.tint = unit.hitFlashTimer > 0 ? 0xff9a8a : 0xffffff;
      } else {
        const unitArch = this.getPlayerArch(engine, unit.ownerId);
        let specialKey:
          | 'villager_female'
          | 'villager_miner'
          | 'villager_farmer'
          | 'villager_hunter'
          | 'trebuchet_packed'
          | undefined;
        if (unit.type === 'trebuchet' && unit.packed) {
          specialKey = 'trebuchet_packed';
        } else if (unit.type === 'villager') {
          const resFallback = unit.order.resourceFallbackType ?? unit.carryType;
          const targetRes =
            unit.order.targetEntityId !== undefined ? engine.resources.get(unit.order.targetEntityId) : undefined;
          if (targetRes && (targetRes.type === 'boar' || targetRes.type === 'sheep')) {
            specialKey = 'villager_hunter';
          } else if (resFallback === 'gold' || resFallback === 'stone') {
            specialKey = 'villager_miner';
          } else if (resFallback === 'food') {
            specialKey = 'villager_farmer';
          } else if (unit.id % 2 === 1 && unit.animState !== 'build') {
            specialKey = 'villager_female';
          }
        }
        const texRes = this.spriteRig.getUnitTexture(
          unit.type,
          unit.animState,
          unit.animTime,
          unit.facing,
          { arch: unitArch, specialKey }
        );
        const proc = hasSheet
          ? { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, rotation: 0 }
          : computeProceduralTransform(
              entry.proceduralStyle,
              unit.animState,
              unit.animTime,
              unit.facing
            );
        const packScaleY =
          unit.type === 'trebuchet' && unit.packed && specialKey !== 'trebuchet_packed' ? 0.72 : 1.0;

        if (texRes.texture) {
          if (node.fallback) {
            node.fallback.visible = false;
          }
          node.sprite.visible = true;
          node.usedFallback = false;
          if (node.sprite.texture !== texRes.texture) {
            node.sprite.texture = texRes.texture;
          }
          node.sprite.anchor.set(entry.anchorX, entry.anchorY);
          const baseScale = entry.displayHeight / Math.max(1, texRes.texture.height);
          const signX = texRes.flipX ? -1 : 1;
          node.sprite.scale.set(
            signX * baseScale * proc.scaleX,
            baseScale * proc.scaleY * packScaleY
          );
          node.sprite.position.set(proc.offsetX, proc.offsetY);
          node.sprite.rotation = proc.rotation;
          node.sprite.tint = unit.hitFlashTimer > 0 ? 0xff9a8a : 0xffffff;
        } else {
          node.sprite.visible = false;
          if (!node.fallback || node.lastType !== unit.type || node.lastColor !== teamColor) {
            if (node.fallback) {
              node.container.removeChild(node.fallback);
              node.fallback.destroy();
            }
            node.fallback = this.spriteRig.createFallbackUnitGraphic(unit.type, teamColor);
            node.container.addChildAt(node.fallback, 1);
          }
          node.usedFallback = true;
          node.fallback.visible = true;
          const signX = texRes.flipX ? -1 : 1;
          node.fallback.scale.set(signX * proc.scaleX, proc.scaleY * packScaleY);
          node.fallback.position.set(proc.offsetX, proc.offsetY);
          node.fallback.rotation = proc.rotation;
          node.fallback.tint = unit.hitFlashTimer > 0 ? 0xff9a8a : 0xffffff;
        }
      }

      // Heraldic team shield pip + carry resource bundle + relic golden aura + packed indicator + veterancy stars
      const vetRank = articulated ? getVeterancyRank(unit.kills) : 0;
      const hasBadgeContent =
        !articulated ||
        vetRank > 0 ||
        unit.carryingRelic ||
        unit.conversionProgress > 0 ||
        unit.garrisonedUnitIds.length > 0 ||
        (unit.type === 'trebuchet' && Boolean(unit.packed));
      node.badge.visible = hasBadgeContent;
      if (hasBadgeContent) {
        const badgeKey = `${articulated}|${teamColor}|${vetRank}|${unit.carryType ?? ''}|${unit.carryAmount > 0 ? 1 : 0}|${unit.carryingRelic ? 1 : 0}|${unit.packed ? 1 : 0}|${unit.garrisonedUnitIds.length}|${unit.conversionProgress > 0 ? 1 : 0}`;
        if (badgeKey !== node.lastBadgeKey || unit.carryingRelic || unit.conversionProgress > 0) {
          node.lastBadgeKey = badgeKey;
          this.drawUnitBadge(node.badge, unit, teamColor, entry.displayHeight, entry.shadowScale, articulated);
        }
      } else {
        node.lastBadgeKey = '';
      }

      // Subtle pulsing tactical ability / inspired ground ring accent
      const abilityOn = isAbilityActive(unit, engine.tick);
      const inspiredOn = isInspired(unit, engine.tick);
      if (abilityOn || inspiredOn) {
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 6.0 + unit.id * 0.7);
        const auraRx = Math.max(13, entry.shadowScale * 26) + pulse * 1.8;
        const auraRy = auraRx * 0.5;
        const auraColor = abilityOn
          ? unit.abilityKind === 'shield_wall' || unit.abilityKind === 'brace_wall'
            ? 0x7dd3fc
            : 0xffd65c
          : 0xe6b8ff;
        this.groundDecalGraphics
          .ellipse(screenPos.x, screenPos.y, auraRx, auraRy)
          .stroke({ width: abilityOn ? 2.0 : 1.5, color: auraColor, alpha: 0.42 + pulse * 0.34 });
      }

      // A thin gold ring, so the hero can be found in a crowd.
      if (isHero(unit.type)) {
        const ringRx = Math.max(12, entry.shadowScale * 24);
        this.groundDecalGraphics.ellipse(screenPos.x, screenPos.y, ringRx, ringRx * 0.5).stroke({ width: 1.3, color: 0xffd66b, alpha: 0.62 });
      }

      // Selection ground ellipse
      const isSelected = selectedSet.has(id);
      if (isSelected) {
        const selRx = Math.max(12, entry.shadowScale * 29 * npcScale);
        const selRy = selRx * 0.5;
        const isFriendlyNpc = unit.npc !== undefined && unit.npc.factionId === engine.humanPlayerId;
        const selColor = isOwn ? 0xfff5c2 : isFriendlyNpc ? 0xffe09c : 0xff6860;
        this.groundDecalGraphics
          .ellipse(screenPos.x, screenPos.y, selRx + 1.4, selRy + 0.8)
          .stroke({ width: 2.6, color: 0x0e130b, alpha: 0.78 });
        this.groundDecalGraphics
          .ellipse(screenPos.x, screenPos.y, selRx, selRy)
          .fill({ color: selColor, alpha: 0.055 })
          .stroke({ width: 2.0, color: selColor, alpha: 0.96 });
      }

      // Batched Health / faith / pack / conversion bar drawn in single shared Graphics pass
      const showHp =
        isSelected ||
        unit.hp < unit.maxHp ||
        (unit.packTimer !== undefined && unit.packTimer > 0) ||
        unit.conversionProgress > 0;
      if (showHp) {
        const hpRatio = clamp(unit.hp / Math.max(1, unit.maxHp), 0, 1);
        const barW = Math.round(clamp(26 + entry.shadowScale * 14, 28, 46));
        const barH = 4;
        const barX = screenPos.x - barW * 0.5;
        const barY = screenPos.y - entry.displayHeight * npcScale - (isHero(unit.type) ? 20 : 10) - lift;
        const hpg = this.unitHpBarGraphics;

        hpg.rect(barX - 1, barY - 1, barW + 2, barH + 2).fill({ color: 0x100e0b, alpha: 0.88 });
        hpg.rect(barX, barY, barW, barH).fill(0x2a1414);
        if (hpRatio > 0) {
          hpg.rect(barX, barY, Math.max(1, barW * hpRatio), barH).fill(getHealthBarColor(hpRatio));
        }

        if (unit.type === 'monk' && isSelected && isOwn) {
          const faithRatio = clamp(unit.faith / 100, 0, 1);
          const fY = barY + barH + 2;
          hpg.rect(barX - 1, fY - 1, barW + 2, 3.5).fill({ color: 0x100e0b, alpha: 0.82 });
          hpg.rect(barX, fY, barW * faithRatio, 2).fill(0x5ac8fa);
        }

        if (unit.conversionProgress > 0) {
          const cY = barY - 6;
          const cRatio = clamp(unit.conversionProgress, 0, 1);
          hpg.rect(barX - 1, cY - 1, barW + 2, 4).fill({ color: 0x1a0d24, alpha: 0.9 });
          hpg.rect(barX, cY, barW * cRatio, 2.5).fill(0xd992ff);
        }
      }

      if (articulated && isOwn && this.town?.hides(rx, ry)) {
        let g = this.behind.children[this.behindCount++] as Sprite | undefined;
        if (!g) {
          g = this.behind.addChild(new Sprite());
          g.tint = 0xffc066;
          g.alpha = 0.62;
        }
        g.visible = true;
        g.texture = node.sprite.texture;
        g.anchor.copyFrom(node.sprite.anchor);
        g.scale.copyFrom(node.sprite.scale);
        g.position.set(screenPos.x + node.sprite.x, screenPos.y + node.sprite.y);
      }

      const depth = getIsoDepth(rx, ry, lift > 6 ? 0.9 : 0.25);
      node.container.position.set(screenPos.x, screenPos.y);
      node.container.zIndex = depth;
      node.container.visible = true;

      // Subtle warm earthy hoof dust puffs kicked up by galloping cavalry
      if (
        CAVALRY_DUST_UNITS.has(unit.type) &&
        unit.animState === 'walk' &&
        this.particles.length < MAX_PARTICLES * 0.85
      ) {
        node.gallopDustTimer -= dt;
        if (node.gallopDustTimer <= 0) {
          node.gallopDustTimer = 0.14 + Math.random() * 0.1;
          const dir = getScreenFacingVector(unit.facing);
          const puffCount = Math.random() < 0.35 ? 2 : 1;
          for (let i = 0; i < puffCount; i++) {
            this.spawnParticle({
              x: screenPos.x - dir.x * (7 + Math.random() * 6) + (Math.random() - 0.5) * 8,
              y: screenPos.y + 1 + (Math.random() - 0.5) * 4,
              vx: -dir.x * (14 + Math.random() * 14) + (Math.random() - 0.5) * 10,
              vy: -7 - Math.random() * 10,
              age: 0,
              maxAge: 0.42 + Math.random() * 0.22,
              sizeStart: 2.8 + Math.random() * 1.4,
              sizeEnd: 8.5 + Math.random() * 3.5,
              color: Math.random() > 0.45 ? 0xc2ab87 : 0xa8926e,
              alphaStart: 0.34,
              kind: 'dust',
              drag: 2.2,
            });
          }
        }
      }

      node.lastType = unit.type;
      node.lastColor = teamColor;
      node.screenX = screenPos.x;
      node.screenY = screenPos.y;
      node.displayHeight = entry.displayHeight;
      node.hitHalfW = Math.max(15, entry.shadowScale * 26);
      node.depth = depth;
      node.visibleOnScreen = true;
    }
  }

  /** Dust under a jump. */
  private puff(pos: Vec2, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4, speed = 34 + Math.random() * 40;
      this.spawnParticle({
        kind: 'dust', x: pos.x + Math.cos(a) * 6, y: pos.y + Math.sin(a) * 3,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed * 0.42 - 10 - Math.random() * 12,
        age: 0, maxAge: 0.4 + Math.random() * 0.22, sizeStart: 3, sizeEnd: 10 + Math.random() * 3,
        color: i % 2 ? 0xc9b48c : 0xab946f, alphaStart: 0.46, drag: 2.3,
      });
    }
  }

  private horse(key: number, like: Pick<UnitEntity, 'ownerId' | 'x' | 'y' | 'facing'>): LooseHorse {
    let h = this.horses.get(key);
    if (!h) {
      const node = this.createUnitNode();
      this.entityContainer.addChild(node.container);
      const body: UnitEntity = {
        kind: 'unit', id: Math.abs(key), ownerId: like.ownerId, type: HERO, x: like.x, y: like.y, prevX: like.x, prevY: like.y, vx: 0, vy: 0,
        facing: like.facing, hp: 1, maxHp: 1, stance: 'no_attack', animState: 'idle', animTime: 0, order: { type: 'idle' }, path: [], pathIndex: 0,
        attackCooldown: 0, gatherTimer: 0, carryType: null, carryAmount: 0, carryingRelic: false, faith: 0, conversionProgress: 0,
        garrisonedInId: null, garrisonedUnitIds: [], lastDamagedTick: -1000, idleSinceTick: 0, homeX: 0, homeY: 0, hitFlashTimer: 0,
      };
      h = { node, body, seen: true };
      this.horses.set(key, h);
    }
    h.seen = true;
    return h;
  }

  private drawHorse(h: LooseHorse, engine: IGameEngine, terrain: TerrainRenderer, x: number, y: number, team: number, alpha: number, opacity: number): void {
    const entry = UNIT_SPRITE_MANIFEST[HERO], pos = tileToScreen(x, y, terrain.getElevationAt(x, y)), r = entry.shadowScale * 22;
    this.fx.draw('ground', 80, pos.x + 4, pos.y + 1.5, r * 2.55, r * 1.1, 0.58 * opacity, 0x16141a);
    this.actors.render(h.node.sprite, h.body, engine, x, y, alpha, team, true, entry.displayHeight, true);
    if (opacity > 0.5) this.castShadows.project(h.node.sprite, pos.x, pos.y);
    h.node.container.position.set(pos.x, pos.y);
    h.node.container.zIndex = getIsoDepth(x, y, 0.2);
    h.node.container.alpha = opacity;
    h.node.container.visible = true;
  }

  /** The horse he left standing. */
  private syncHorse(engine: IGameEngine, terrain: TerrainRenderer, rider: UnitEntity, team: number, alpha: number): void {
    const s = rider.steed!, h = this.horse(rider.id, { ownerId: rider.ownerId, x: s.x, y: s.y, facing: s.facing }), b = h.body;
    b.vx = (s.x - s.prevX) / SIM_DT;
    b.vy = (s.y - s.prevY) / SIM_DT;
    b.x = s.x;
    b.y = s.y;
    b.facing = s.facing;
    b.animState = Math.hypot(b.vx, b.vy) > 0.05 ? 'walk' : 'idle';
    this.drawHorse(h, engine, terrain, s.prevX + (s.x - s.prevX) * alpha, s.prevY + (s.y - s.prevY) * alpha, team, alpha, 1);
  }

  private tidyHorses(): void {
    for (const [key, h] of this.horses) {
      if (h.seen) continue;
      h.node.container.parent?.removeChild(h.node.container);
      h.node.container.destroy({ children: true });
      this.horses.delete(key);
    }
  }

  private softShadow(g: Graphics, x: number, y: number, rx: number, ry: number, opacity: number): void {
    // Layer penumbra and contact separately. Emitted only when the node changes.
    for (let i = 0; i < 7; i++) {
      const scale = 1.22 - i * .125;
      g.ellipse(x, y, rx * scale, ry * scale).fill({ color: 0x16141a, alpha: opacity * (.08 + i * .035) });
    }
  }

  private createUnitNode(): UnitRenderNode {
    const container = new Container();
    const teamRing = new Graphics();
    const sprite = new Sprite();
    const badge = new Graphics();
    teamRing.visible = false;
    badge.visible = false;

    container.addChild(teamRing, sprite, badge);

    return {
      container,
      teamRing,
      sprite,
      fallback: null,
      badge,
      lastType: '',
      lastColor: -1,
      lastBadgeKey: '',
      usedFallback: false,
      gallopDustTimer: Math.random() * 0.14,
      screenX: 0,
      screenY: 0,
      displayHeight: 48,
      hitHalfW: 16,
      depth: 0,
      visibleOnScreen: false,
    };
  }

  private drawUnitBadge(
    g: Graphics,
    unit: UnitEntity,
    teamColor: number,
    displayHeight: number,
    shadowScale: number,
    articulated: boolean
  ): void {
    g.clear();

    // 1. Crisp medieval heraldic team kite-shield pip at foot-right for instant civ/team readability
    const sx = Math.max(11, shadowScale * 17);
    const sy = -7;
    if (!articulated) {
      g.poly([sx - 4, sy - 4.5, sx + 4, sy - 4.5, sx + 3.6, sy + 0.8, sx, sy + 4.8, sx - 3.6, sy + 0.8])
        .fill(teamColor)
        .stroke({ width: 1.1, color: 0xf4d88c, alpha: 0.92 });
      g.circle(sx, sy - 1.2, 1.3).fill({ color: 0xfff6d6, alpha: 0.78 });
    }

    // Moving workers carry a real bundle in their arms.
    if (unit.carryType && unit.carryAmount > 0 && !articulated) {
      const resCol = RESOURCE_COLORS[unit.carryType];
      const cx = -sx + 1;
      const cy = -displayHeight * 0.45;
      g.circle(cx, cy, 5.2)
        .fill(0x16120d)
        .stroke({ width: 1, color: 0xd9be7a, alpha: 0.85 });
      if (unit.carryType === 'wood') {
        g.roundRect(cx - 3.4, cy - 1.8, 6.8, 3.6, 1.2).fill(resCol);
      } else if (unit.carryType === 'gold') {
        g.poly([cx, cy - 3.4, cx + 3.4, cy + 1.5, cx - 3.4, cy + 1.5]).fill(resCol);
      } else if (unit.carryType === 'stone') {
        g.poly([cx - 3, cy - 1, cx - 0.5, cy - 3.2, cx + 3.2, cy - 0.5, cx + 1.8, cy + 2.8, cx - 2.4, cy + 2.4]).fill(resCol);
      } else {
        g.circle(cx, cy, 3.1).fill(resCol);
      }
    }

    // 3. Monk carrying Relic: radiant pulsing golden aura & floating cross gleam
    if (unit.carryingRelic) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 5.2);
      g.ellipse(0, 0, 17 + pulse * 3, 8.5 + pulse * 1.5)
        .stroke({ width: 2.0, color: 0xffdf66, alpha: 0.55 + pulse * 0.35 });
      const ry = -displayHeight - 4 + Math.sin(this.elapsedTime * 3.4) * 2;
      g.circle(0, ry, 5 + pulse * 1.5).fill({ color: 0xffe680, alpha: 0.38 });
      g.moveTo(0, ry - 4.5).lineTo(0, ry + 4.5).stroke({ width: 1.8, color: 0xfff5be });
      g.moveTo(-3.2, ry - 1).lineTo(3.2, ry - 1).stroke({ width: 1.8, color: 0xfff5be });
    }

    // 4. Monk active conversion mystical pulse ring
    if (unit.conversionProgress > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 8.5);
      g.ellipse(0, -displayHeight * 0.5, 16 + pulse * 5, 8 + pulse * 2.5)
        .stroke({ width: 1.6, color: 0xe6a8ff, alpha: 0.65 });
    }

    // 5. Garrisoned infantry pips inside Rams
    if (unit.garrisonedUnitIds.length > 0) {
      const count = Math.min(6, unit.garrisonedUnitIds.length);
      const startX = -((count - 1) * 5.5) * 0.5;
      const py = -displayHeight - 2;
      for (let i = 0; i < count; i++) {
        g.circle(startX + i * 5.5, py, 2.3)
          .fill(0xf7f2d6)
          .stroke({ width: 0.8, color: 0x16120c });
      }
    }

    // 6. Packed Trebuchet timber wheel badge
    if (unit.type === 'trebuchet' && unit.packed) {
      g.roundRect(-13, -15, 26, 9, 2.5)
        .fill({ color: 0x221910, alpha: 0.86 })
        .stroke({ width: 0.9, color: 0xdcb964 });
      g.circle(-7, -10.5, 2.5).stroke({ width: 1.2, color: 0xdcb964 });
      g.circle(7, -10.5, 2.5).stroke({ width: 1.2, color: 0xdcb964 });
    }

    // 7. Subtle razor-crisp golden veterancy star diamonds (Veteran=1, Elite=2, Heroic=3)
    if (articulated && !unit.carryingRelic) {
      const vetRank = getVeterancyRank(unit.kills);
      if (vetRank > 0) {
        const starY = -displayHeight - 3.5;
        const spacing = 6.2;
        const startX = -((vetRank - 1) * spacing) * 0.5;
        for (let i = 0; i < vetRank; i++) {
          const cx = startX + i * spacing;
          g.poly([cx, starY - 2.6, cx + 2.4, starY, cx, starY + 2.6, cx - 2.4, starY])
            .fill(vetRank >= 3 ? 0xfff09a : 0xf5c842)
            .stroke({ width: 0.8, color: 0x241708, alpha: 0.92 });
        }
      }
    }
  }

  // ============================================================================
  // Buildings Rendering (with Construction Stages, Team Banners, Fire & Smoke)
  // ============================================================================

  private syncBuildings(
    engine: IGameEngine,
    terrain: TerrainRenderer,
    selectedSet: ReadonlySet<number>,
    cull: WorldRect,
    dt: number
  ): void {
    const humanId = engine.humanPlayerId;

    this.crews.clear();
    for (const u of engine.units.values()) {
      const id=u.order.targetEntityId;
      if (id!==undefined && u.order.type==='build' && u.animState==='build' && u.hp>0) {
        this.crews.set(id,(this.crews.get(id)??0)+1);
      }
    }
    this.lostBuildings.length = 0;
    // Cleanup removed buildings
    for (const [id, node] of this.buildingNodes) {
      if (!engine.buildings.has(id)) {
        if (node.visibleOnScreen) this.lostBuildings.push({
          id, x:node.screenX, y:node.screenY, flip:node.sprite.scale.x<0, severity:node.fireSeverity,
          model:node.model,
          unfinished:!node.lastConstructed,
          ignition:node.ignition, extinguished:node.extinguished
        });
        node.site?.destroy();
        node.container.parent?.removeChild(node.container);
        node.container.destroy({ children: true });
        this.buildingNodes.delete(id);
        this.town?.dropHouse(id);
      }
    }

    for (const [id, b] of engine.buildings) {
      const isOwn = b.ownerId === humanId;
      const maxVis = isOwn ? 2 : this.getBuildingMaxVisibility(engine, humanId, b);

      let node = this.buildingNodes.get(id);
      if (maxVis < 1) {
        if (node) {
          node.container.visible = false;
          node.visibleOnScreen = false;
          this.town?.hideHouse(id);
        }
        continue;
      }
      if (this.town?.has(b)) {
        if (!node) {
          node = this.createBuildingNode(false);
          node.sprite.visible = false;
          this.buildingNodes.set(id, node);
          this.entityContainer.addChild(node.container);
        }
        this.syncTownBuilding(this.town, terrain, b, node, maxVis, isOwn, selectedSet.has(id), cull, dt);
        continue;
      }

      const cx = b.tileX + b.size * 0.5;
      const cy = b.tileY + b.sizeY * 0.5;
      const elev = terrain.getElevationAt(cx, cy);
      const screenPos = tileToScreen(cx, cy, elev);

      const inView =
        screenPos.x >= cull.minX - 100 &&
        screenPos.x <= cull.maxX + 100 &&
        screenPos.y >= cull.minY - 120 &&
        screenPos.y <= cull.maxY + 120;

      if (!inView) {
        if (node) {
          node.container.visible = false;
          node.visibleOnScreen = false;
        }
        continue;
      }

      const shouldBeFarmLayer = b.type === 'farm';
      if (!node) {
        node = this.createBuildingNode(shouldBeFarmLayer);
        this.buildingNodes.set(id, node);
        (shouldBeFarmLayer ? this.farmContainer : this.entityContainer).addChild(node.container);
      } else if (node.inFarmLayer !== shouldBeFarmLayer) {
        node.container.parent?.removeChild(node.container);
        node.inFarmLayer = shouldBeFarmLayer;
        (shouldBeFarmLayer ? this.farmContainer : this.entityContainer).addChild(node.container);
      }

      const teamColor = this.getPlayerColor(engine, b.ownerId);
      const arch = this.getPlayerArch(engine, b.ownerId);
      const texRes = this.spriteRig.getBuildingTexture(b.type, arch);
      const entry = texRes.entry;

      // Ground shadow under constructed non-farm buildings
      if (node.lastType !== b.type || node.lastConstructed !== b.constructed || node.lastArch !== arch) {
        node.shadow.clear();
        // Modern Türkiye buildings sit directly on native parke taşı sidewalk tiles, so skip the oversized
        // courtyard diamond apron that would otherwise spill over adjacent asphalt curbs.
        node.apron.visible = arch !== 'anatolia_modern' && b.type !== 'farm' && b.size > 1 && b.type !== 'gate';
        if (node.apron.visible) {
          const isGrand = b.type === 'town_center' || b.type === 'castle';
          node.apron.texture = this.courtyards.get(b.size, isGrand, false);
          node.apron.alpha = b.constructed ? .98 : .68;
        }
        if (entry.shadowScale > 0 && b.type !== 'farm') {
          const hw = b.size * HALF_TILE_W;
          const hh = hw * 0.5;
          this.softShadow(node.shadow, hw * .28, hh * .23, hw * .78, hh * .64, b.constructed ? .29 : .12);
          this.softShadow(node.shadow, 0, hh*.2, hw*.72, hh*.66, b.constructed ? .4 : .14);
        }
      }

      const progress = b.constructed ? 1 : clamp(b.buildProgress, 0, 1);
      const crew = this.crews.get(b.id) ?? 0;
      if (b.constructed && node.site) {
        node.site.destroy();
        node.site=undefined;
      }
      const revealAlpha = b.type==='gate' && b.gateOpen ? .68 : 1;
      let siteHeight = 0;
      const tower = b.type === 'mill' ? this.village.mill(arch === 'middle_east') : undefined;
      const texture = tower ?? texRes.texture;
      if (shouldBeFarmLayer) {
        if (node.fallback) node.fallback.visible = false;
        node.sprite.texture = this.crops.get(b, engine);
        node.sprite.visible = true;
        node.sprite.anchor.set(0.5);
        node.sprite.width = b.size * 2.2 * HALF_TILE_W;
        node.sprite.height = b.size * 2.5 * HALF_TILE_H;
        node.sprite.position.set(0, 0);
        node.sprite.alpha = 1;
        node.sprite.tint = b.hitFlashTimer > 0 ? 0xffddba : 0xffffff;
      } else if (texture) {
        if (node.fallback) node.fallback.visible = false;
        node.sprite.visible = b.constructed || progress>.185;
        node.usedFallback = false;
        if (node.sprite.texture !== texture) node.sprite.texture = texture;
        node.sprite.anchor.set(tower ? .5 : entry.anchorX, tower ? .84 : entry.anchorY);
        const sizeBoost =
          b.type === 'town_center'
            ? arch === 'anatolia_modern'
              ? 1.24
              : 1.19
            : b.type === 'castle'
              ? 1.08
              : 1;
        const baseScale = entry.displayHeight * sizeBoost / Math.max(1, texture.height);
        const flipX = b.type === 'gate' && b.gateOrientation === 'nw_se' ? -1 : 1;
        node.sprite.scale.set(baseScale * flipX, baseScale);
        node.sprite.position.set(0, b.size * HALF_TILE_H * 0.34);
        node.sprite.alpha = revealAlpha;
        node.sprite.tint = b.hitFlashTimer > 0 ? 0xffddba : 0xffffff;
      } else {
        node.sprite.visible = false;
        if (
          !node.fallback ||
          node.lastType !== b.type ||
          node.lastArch !== arch ||
          node.lastColor !== teamColor
        ) {
          if (node.fallback) {
            node.container.removeChild(node.fallback);
            node.fallback.destroy();
          }
          node.fallback = this.spriteRig.createFallbackBuildingGraphic(
            b.type,
            arch,
            b.size,
            teamColor
          );
          node.container.addChildAt(node.fallback, 2);
        }
        node.usedFallback = true;
        node.fallback.visible = b.constructed;
        const flipX = b.type === 'gate' && b.gateOrientation === 'nw_se' ? -1 : 1;
        node.fallback.scale.set(flipX, 1);
        node.fallback.alpha = revealAlpha;
        node.fallback.tint = b.hitFlashTimer > 0 ? 0xff9a8a : 0xffffff;
      }

      if (!b.constructed && !shouldBeFarmLayer) {
        node.site ??= new Worksite(this.workshop,node.sprite);
        const width=texture ? node.sprite.width : b.size*65;
        const height=texture ? node.sprite.height : entry.displayHeight;
        const bottom=texture ? node.sprite.y+height*(1-node.sprite.anchor.y) : b.size*HALF_TILE_H;
        siteHeight=node.site.update({width,height,bottom,type:b.type,size:b.size,seed:b.id},
          progress,this.elapsedTime,crew,teamColor,arch==='anatolia_modern');
        const shade=.12+Math.min(1,progress*3)*.43;
        this.fx.draw('ground',80,screenPos.x+8,screenPos.y+7,width*1.48,width*.76,shade,0x251609);
      }
      if (node.sprite.visible && !shouldBeFarmLayer) {
        const built = clamp((progress-.18)/.78,0,1);
        if (b.type!=='gate') this.castShadows.project(node.sprite,screenPos.x,screenPos.y,false,true,built);
        if (this.scene && built>0) {
          const wall=entry.displayHeight*(b.size===1?.56:.36)*built;
          const pts=sweptBlock(b.tileX,b.tileY,b.size,wall,this.scene.shadowLength);
          for(let i=0;i<pts.length;i+=2){
            const q=tileToScreen(pts[i],pts[i+1],terrain.getElevationAt(pts[i],pts[i+1]));
            pts[i]=q.x;pts[i+1]=q.y;
          }
          this.scene.volumes.poly(pts).fill({color:0,alpha:.96*Math.min(1,built*2)});
          // After dark every home keeps a fire lit by the door.
          if(b.constructed && maxVis===2 && this.scene.night>.02){
            const flicker=.93+.05*Math.sin(this.elapsedTime*7+b.id)+.03*Math.sin(this.elapsedTime*17+b.id*3);
            const r=b.size===1?54:58+b.size*46;
            this.scene.lamp(screenPos.x,screenPos.y+b.size*7,r*1.25,r*.8,0xffa352,(b.size===1?.16:.42)*this.scene.night*flicker);
          }
        }
        const w = node.sprite.width;
        const footY = screenPos.y+node.sprite.y+node.sprite.height*(1-node.sprite.anchor.y);
        // Contact shade follows both walls to the front corner of the footprint.
        for(const side of [-1,1]) {
          this.fx.draw('ground',80,screenPos.x+side*w*.222,footY-w*.124,w*.89,w*.206,
            .78*Math.min(1,built*3),0x231508,-side*.464);
        }
        if(b.constructed) this.village.animate(b,node.sprite,arch==='middle_east',this.elapsedTime);
      }

      // Waving team-colored heraldic banner flag (or rippling Turkish flag on official Türkiye buildings)
      const bannerStatic = b.type === 'palisade_wall' || b.type === 'gate' || b.type === 'stone_wall';
      const animBucket = bannerStatic ? 0 : Math.floor(this.elapsedTime * (shouldBeFarmLayer ? 10 : 16)) % 240;
      const bannerKey = `${b.type}|${arch}|${b.constructed ? 1 : 0}|${teamColor}|${b.garrisonedUnitIds.length}|${b.relicsGarrisoned}|${b.gateLocked ? 1 : 0}|${animBucket}`;
      if (bannerKey !== node.lastBannerKey) {
        node.lastBannerKey = bannerKey;
        this.drawBuildingBanner(node.banner, b, teamColor, entry.displayHeight, node.sprite, arch);
        if (shouldBeFarmLayer && b.constructed)
          this.crops.wind(node.banner, b, engine, this.elapsedTime);
      }

      // Selection isometric diamond perimeter hugging exact vertex elevation corners
      const isSelected = selectedSet.has(id);
      if (isSelected) {
        const quad = this.getBuildingFootprintQuad(terrain, b);
        const selColor = isOwn ? 0xfff5c2 : 0xff6860;
        const pts = [
          quad[0].x,
          quad[0].y,
          quad[1].x,
          quad[1].y,
          quad[2].x,
          quad[2].y,
          quad[3].x,
          quad[3].y,
        ];
        this.groundDecalGraphics
          .poly(pts)
          .fill({ color: selColor, alpha: 0.055 })
          .stroke({ width: 3.4, color: 0x0c1109, alpha: 0.72 });
        this.groundDecalGraphics
          .poly(pts)
          .stroke({ width: 2.0, color: selColor, alpha: 0.96 });
      }

      // Health bar / Construction progress bar / Active production queue bar
      const hpRatio = clamp(b.hp / Math.max(1, b.maxHp), 0, 1);
      const activeQueue = b.queue.length > 0 ? b.queue[0] : null;
      const queueRatio =
        activeQueue && activeQueue.totalTime > 0
          ? clamp(1 - activeQueue.remainingTime / activeQueue.totalTime, 0, 1)
          : 0;
      const showBar = isSelected || !b.constructed || b.hp < b.maxHp;
      const hpKey = showBar
        ? `${crew}|${Math.round(siteHeight)}|${b.constructed ? 1 : 0}|${Math.round(hpRatio * 50)}|${Math.round(progress * 40)}|${isSelected ? 1 : 0}|${Math.round(queueRatio * 30)}`
        : 'hidden';

      if (hpKey !== node.lastHpKey) {
        node.lastHpKey = hpKey;
        node.hpBar.clear();
        if (showBar) {
          const barW = Math.round(clamp(28 + b.size * 15, 42, 92));
          const barH = 5;
          const barX = -barW * 0.5;
          const barY =
            b.type === 'farm'
              ? -24
              : !b.constructed
                ? -Math.ceil(siteHeight)-16
                : -entry.displayHeight * (b.type === 'town_center' ? .96 : .76) - 10;

          // New foundations are healthy even when progress is low.
          if (b.constructed || hpRatio+.016<progress) {
            node.hpBar
              .rect(barX - 1, barY - 1, barW + 2, barH + 2)
              .fill({ color: 0x100e0b, alpha: 0.9 });
            node.hpBar.rect(barX, barY, barW, barH).fill(0x2b1515);
            if (hpRatio > 0) {
              node.hpBar
                .rect(barX, barY, Math.max(1, barW * hpRatio), barH)
                .fill(getHealthBarColor(hpRatio));
            }
          }
          if (!b.constructed) {
            const pY = barY + 8;
            const amber = crew ? 0xffcd67 : 0xc79154;
            node.hpBar.roundRect(barX-2,pY-2,barW+4,7,3).fill({color:0x21170f,alpha:.92});
            node.hpBar.roundRect(barX,pY,barW,3,1.5).fill(0x57422c);
            node.hpBar.roundRect(barX,pY,Math.max(2,barW*progress),3,1.5).fill(amber);
            if(isOwn && !crew && progress>0){
              for(const dx of [6,9]) node.hpBar.rect(barX+barW+dx,pY-1,1.8,5).fill(amber);
            }
          } else if (isSelected && isOwn && activeQueue) {
            // Subtle active train/research progress bar under HP bar
            const qY = barY + barH + 2;
            node.hpBar
              .rect(barX - 1, qY - 1, barW + 2, 4)
              .fill({ color: 0x100e0b, alpha: 0.85 });
            node.hpBar.rect(barX, qY, barW, 2).fill(0x1e2530);
            node.hpBar.rect(barX, qY, Math.max(1, barW * queueRatio), 2).fill(0x52c4f7);
          }
        }
      }

      if (b.constructed && b.type !== 'farm' && maxVis === 2 && hpRatio > 0) {
        const body = node.sprite;
        const h = body.visible ? body.height : entry.displayHeight;
        const w = body.visible ? body.width : b.size*48;
        const smith = b.type==='blacksmith';
        if (hpRatio < .55) {
          const severity = clamp((.55-hpRatio)/.55,.12,1);
          if (!node.fireSeverity) {
            // A fire already in progress when the camera arrives has a full plume.
            node.ignition = this.elapsedTime - (node.visibleOnScreen ? 0 : 3);
          }
          node.extinguished = undefined;
          node.fireSeverity = node.visibleOnScreen
            ? node.fireSeverity+clamp(severity-node.fireSeverity,-dt*.62,dt*1.5) : severity;
        } else if (node.fireSeverity) {
          node.extinguished ??= this.elapsedTime;
          if (this.elapsedTime-node.extinguished>2.6) node.fireSeverity=0;
        }
        if (node.fireSeverity) {
          const y = screenPos.y + (body.visible ? body.y-h*(body.anchor.y-.52) : -h*.3);
          const cooling = node.extinguished===undefined ? 0 : this.elapsedTime-node.extinguished;
          burn(this.fx.draw,screenPos.x,y,w,h,this.elapsedTime,b.id,node.fireSeverity,
            cooling,this.elapsedTime-(node.ignition??0));
        } else if (body.visible) {
          const east = arch === 'middle_east';
          const top = screenPos.y + body.y - h * body.anchor.y;
          hearths(this.fx.draw, b.type, arch, screenPos.x, top, w, h, this.elapsedTime, b.id, this.scene?.night ?? 0);
          if (smith || (b.type === 'town_center' && arch === 'west_europe')) {
            chimney(this.fx.draw, screenPos.x + w * (smith ? (east ? .094 : .077) : .067),
              top + h * (smith ? .038 : .034), this.elapsedTime, b.id, smith);
          }
        }
      }

      const depth = getIsoDepth(cx, cy, b.type === 'farm' ? -0.5 : 0);
      node.container.position.set(screenPos.x, screenPos.y);
      node.container.zIndex = depth;
      node.container.visible = true;

      node.lastType = b.type;
      node.lastArch = arch;
      node.lastColor = teamColor;
      node.lastConstructed = b.constructed;
      node.screenX = screenPos.x;
      node.screenY = screenPos.y;
      node.displayHeight = b.constructed ? entry.displayHeight : Math.max(24,siteHeight);
      node.hitHalfW = Math.max(26, b.size * HALF_TILE_W * 0.78);
      node.depth = depth;
      node.visibleOnScreen = true;
    }
  }

  /** A building of the Türkiye town: drawn from the shared models, true to the people's size. */
  private syncTownBuilding(
    town: TownScenery, terrain: TerrainRenderer, b: BuildingEntity, node: BuildingRenderNode,
    maxVis: number, isOwn: boolean, isSelected: boolean, cull: WorldRect, dt: number
  ): void {
    const [x0, y0, x1, y1] = town.bounds(b);
    const inView = x1 >= cull.minX && x0 <= cull.maxX && y1 >= cull.minY && y0 <= cull.maxY;
    node.container.visible = inView;
    node.visibleOnScreen = inView;
    if (!inView) { town.hideHouse(b.id); return; }

    const night = this.scene?.night ?? 0, at = town.anchor(b), art = town.house(b).piece.art;
    const tall = town.drawHouse(b, this.magnification, b.constructed && maxVis === 2 ? night : 0, this.elapsedTime);
    const middle = tileToScreen(b.tileX + b.size / 2, b.tileY + b.sizeY / 2);
    const crew = this.crews.get(b.id) ?? 0, progress = b.constructed ? 1 : clamp(b.buildProgress, 0, 1);
    if (b.constructed && night > 0.02 && maxVis === 2 && this.scene) {
      const reach = 90 + (b.size + b.sizeY) * 15;
      this.scene.lamp(at.x - 8, at.y + (b.size + b.sizeY) * 8, reach * 1.5, reach * 0.8, 0xffb869, 0.34 * night);
    }
    if (!b.constructed && crew && this.elapsedTime % 0.5 < dt) {
      this.fx.draw('ground', 80, at.x, at.y, (b.size + b.sizeY) * 40, (b.size + b.sizeY) * 20, 0.2, 0x251609);
    }

    if (isSelected) {
      const pts = this.getBuildingFootprintQuad(terrain, b).flatMap((q) => [q.x, q.y]), color = isOwn ? 0xfff5c2 : 0xff6860;
      this.groundDecalGraphics.poly(pts).fill({ color, alpha: 0.1 }).stroke({ width: 5, color: 0x0c1109, alpha: 0.6 });
      this.groundDecalGraphics.poly(pts).stroke({ width: 2.6, color, alpha: 0.96 });
    }

    const hpRatio = clamp(b.hp / Math.max(1, b.maxHp), 0, 1), job = b.queue[0];
    const queue = job && job.totalTime > 0 ? clamp(1 - job.remainingTime / job.totalTime, 0, 1) : 0;
    const showBar = isSelected || !b.constructed || b.hp < b.maxHp;
    const key = showBar ? `${crew}|${Math.round(tall)}|${b.constructed}|${Math.round(hpRatio * 60)}|${Math.round(progress * 60)}|${isSelected}|${Math.round(queue * 40)}` : 'hidden';
    if (key !== node.lastHpKey) {
      node.lastHpKey = key;
      const g = node.hpBar.clear();
      if (showBar) {
        const w = clamp(46 + (b.size + b.sizeY) * 6, 60, 170), x = art.left + art.width / 2 - w / 2, y = -tall - 16;
        if (b.constructed || hpRatio + 0.016 < progress) {
          g.rect(x - 1.5, y - 1.5, w + 3, 9).fill({ color: 0x100e0b, alpha: 0.9 }).rect(x, y, w, 6).fill(0x2b1515);
          if (hpRatio > 0) g.rect(x, y, Math.max(1, w * hpRatio), 6).fill(getHealthBarColor(hpRatio));
        }
        if (!b.constructed) {
          const c = crew ? 0xffcd67 : 0xc79154;
          g.roundRect(x - 2, y + 9, w + 4, 9, 4).fill({ color: 0x21170f, alpha: 0.92 }).roundRect(x, y + 11, w, 5, 2.5).fill(0x57422c)
            .roundRect(x, y + 11, Math.max(3, w * progress), 5, 2.5).fill(c);
          if (isOwn && !crew && progress > 0) for (const dx of [8, 13]) g.rect(x + w + dx, y + 9, 3, 9).fill(c);
        } else if (isSelected && isOwn && job) {
          g.rect(x - 1.5, y + 9, w + 3, 6).fill({ color: 0x100e0b, alpha: 0.85 }).rect(x, y + 10.5, w, 3).fill(0x1e2530)
            .rect(x, y + 10.5, Math.max(1, w * queue), 3).fill(0x52c4f7);
        }
      }
    }

    if (b.constructed && maxVis === 2 && hpRatio > 0) {
      if (hpRatio < 0.55) {
        const severity = clamp((0.55 - hpRatio) / 0.55, 0.12, 1);
        node.ignition ??= this.elapsedTime;
        node.fireSeverity = node.fireSeverity ? node.fireSeverity + clamp(severity - node.fireSeverity, -dt * 0.62, dt * 1.5) : severity;
        burn(this.fx.draw, at.x + art.left + art.width / 2, at.y - tall * 0.42, art.width * 0.8, tall, this.elapsedTime, b.id,
          node.fireSeverity, 0, this.elapsedTime - node.ignition);
      } else { node.fireSeverity = 0; node.ignition = undefined; }
    }

    const depth = getIsoDepth(b.tileX + b.size / 2, b.tileY + b.sizeY / 2);
    node.container.position.set(at.x, at.y);
    node.container.zIndex = 99980;
    node.model = { name: b.skin!, x: at.x, y: at.y };
    node.lastType = b.type;
    node.lastConstructed = b.constructed;
    node.screenX = middle.x;
    node.screenY = middle.y;
    node.displayHeight = tall;
    node.hitHalfW = 0;
    node.depth = depth;
  }

  private createBuildingNode(inFarmLayer: boolean): BuildingRenderNode {
    const container = new Container();
    const shadow = new Graphics();
    const sprite = new Sprite();
    const banner = new Graphics();
    const hpBar = new Graphics();

    const apron = new Sprite();
    apron.anchor.set(.5);
    apron.scale.set(2/3);
    container.addChild(apron, shadow, sprite, banner, hpBar);

    return {
      apron,
      container,
      shadow,
      sprite,
      fallback: null,
      banner,
      hpBar,
      inFarmLayer,
      fireSeverity: 0,
      lastType: '',
      lastArch: 'west_europe',
      lastColor: -1,
      lastConstructed: true,
      lastBannerKey: '',
      lastHpKey: '',
      usedFallback: false,
      screenX: 0,
      screenY: 0,
      displayHeight: 120,
      hitHalfW: 50,
      depth: 0,
      visibleOnScreen: false,
    };
  }

  private drawBuildingBanner(
    g: Graphics,
    b: BuildingEntity,
    teamColor: number,
    displayHeight: number,
    sprite: Sprite,
    arch: ArchStyle
  ): void {
    g.clear();
    if (!b.constructed) return;

    // Farms get a subtle corner team post; walls/gates get crisp shield/lock emblem
    if (b.type === 'farm') {
      const fx = -b.size * HALF_TILE_W * 0.92;
      const fy = -2;
      g.moveTo(fx, fy).lineTo(fx, fy - 14).stroke({ width: 1.5, color: 0x4b351f });
      g.poly([fx + 1, fy - 13, fx + 9, fy - 11, fx + 1, fy - 8.5]).fill(teamColor);
      return;
    }

    if (b.type === 'mill') return;
    if (b.type === 'palisade_wall' || b.type === 'stone_wall' || b.type === 'gate') {
      const cy = -displayHeight * 0.45;
      g.poly([-4.5, cy - 4, 4.5, cy - 4, 4, cy + 1.5, 0, cy + 5, -4, cy + 1.5])
        .fill(teamColor)
        .stroke({ width: 1.0, color: 0xeed07d });
      if (b.type === 'gate' && b.gateLocked) {
        g.roundRect(-4, cy - 16, 8, 7, 1.5)
          .fill(0xc49c3d)
          .stroke({ width: 1, color: 0x1a140e });
        g.circle(0, cy - 18, 2.8).stroke({ width: 1.3, color: 0xc49c3d });
      }
      return;
    }

    const h = sprite.visible ? sprite.height : displayHeight;
    const w = sprite.visible ? sprite.width : b.size * 68;
    const y = sprite.visible ? sprite.y - h * sprite.anchor.y : -h * .7;

    let mastX = 0;
    let topY = y;

    if (arch === 'anatolia_modern') {
      // Only official Turkish civic/security buildings fly the rippling Turkish flag;
      // civilian apartments, shops, parks, and malls stay realistic and banner-free.
      if (b.type === 'town_center' || b.type === 'karakol' || b.type === 'nobet_kulesi') {
        const res = turkishFlag(
          (points, color) => g.poly(points).fill(color),
          b.type,
          w,
          h,
          y,
          b.size,
          this.elapsedTime,
          b.id
        );
        mastX = res.x;
        topY = res.head;
      } else if (b.garrisonedUnitIds.length === 0 && b.relicsGarrisoned === 0) {
        return;
      }
    } else {
      const res = standard(
        (points, color) => g.poly(points).fill(color),
        b.type,
        arch === 'middle_east',
        w,
        h,
        y,
        b.size,
        teamColor,
        this.elapsedTime,
        b.id
      );
      mastX = res.x;
      topY = res.head;
    }

    // Garrisoned unit indicator pips (classic AoE2 white/gold pennant dots)
    if (b.garrisonedUnitIds.length > 0) {
      const count = Math.min(8, b.garrisonedUnitIds.length);
      const gy = topY - 6;
      for (let i = 0; i < count; i++) {
        g.circle(mastX + 3 + i * 5.2, gy, 2.2)
          .fill(0xfef9e7)
          .stroke({ width: 0.8, color: 0x1a150e });
      }
    }

    // Monastery garrisoned Relics golden crosses
    if (b.relicsGarrisoned > 0) {
      const count = Math.min(5, b.relicsGarrisoned);
      const rx0 = -((count - 1) * 9) * 0.5;
      const ry = -displayHeight * 0.72;
      for (let i = 0; i < count; i++) {
        const rx = rx0 + i * 9;
        g.circle(rx, ry, 4.5).fill({ color: 0xffdf66, alpha: 0.3 });
        g.moveTo(rx, ry - 4).lineTo(rx, ry + 4).stroke({ width: 1.7, color: 0xffe885 });
        g.moveTo(rx - 3, ry - 1).lineTo(rx + 3, ry - 1).stroke({ width: 1.7, color: 0xffe885 });
      }
    }
  }

  // ============================================================================
  // Resources Rendering
  // ============================================================================

  private ensureResourceSpatialIndex(engine: IGameEngine): void {
    const version = (engine as { resourceVersion?: number }).resourceVersion ?? 0;
    if (
      this.resIndexEngine === engine &&
      this.resIndexSize === engine.resources.size &&
      this.resIndexVersion === version
    ) {
      return;
    }
    this.resIndexEngine = engine;
    this.resIndexSize = engine.resources.size;
    this.resIndexVersion = version;

    const cols = Math.max(1, Math.ceil(engine.mapWidth / (1 << RES_CHUNK_SHIFT)));
    const rows = Math.max(1, Math.ceil(engine.mapHeight / (1 << RES_CHUNK_SHIFT)));
    this.resChunkCols = cols;
    this.resChunkRows = rows;
    const total = cols * rows;
    if (this.resStaticChunks.length !== total) {
      this.resStaticChunks = Array.from({ length: total }, () => []);
    } else {
      for (let i = 0; i < total; i++) this.resStaticChunks[i].length = 0;
    }
    this.resDynamicList.length = 0;

    for (const res of engine.resources.values()) {
      if (res.depleted) continue;
      if (res.type === 'sheep' || res.type === 'boar' || res.type === 'relic') {
        this.resDynamicList.push(res);
      } else {
        const cx = clamp(Math.floor(res.x) >> RES_CHUNK_SHIFT, 0, cols - 1);
        const cy = clamp(Math.floor(res.y) >> RES_CHUNK_SHIFT, 0, rows - 1);
        this.resStaticChunks[cy * cols + cx].push(res);
      }
    }
  }

  private syncSingleResource(
    res: ResourceNodeEntity,
    engine: IGameEngine,
    terrain: TerrainRenderer,
    selectedSet: ReadonlySet<number>,
    cull: WorldRect,
    humanId: number,
    stamp: number
  ): void {
    if (res.depleted) return;
    const id = res.id;

    const isOwnSheep = res.ownerId === humanId;
    const visibleByFog = isOwnSheep || this.getFogAt(engine, humanId, res.x, res.y) >= 1;
    if (!visibleByFog) return;

    const elev = terrain.getElevationAt(res.x, res.y);
    const screenX = (res.x - res.y) * HALF_TILE_W;
    const screenY = (res.x + res.y) * HALF_TILE_H - elev * ELEV_H;

    if (
      screenX < cull.minX ||
      screenX > cull.maxX ||
      screenY < cull.minY ||
      screenY > cull.maxY
    ) {
      return;
    }

    let node = this.resourceNodes.get(id);
    if (!node) {
      node = this.createResourceNode();
      this.resourceNodes.set(id, node);
    }
    if (!node.container.parent) {
      this.entityContainer.addChild(node.container);
      this.attachedResourceIds.add(id);
    }
    node.seenStamp = stamp;

    const texRes = this.spriteRig.getResourceTexture(res.type);
    const entry = texRes.entry;

    // Ground shadow
    if (node.lastType !== res.type) {
      node.shadow.clear();
      const rxS = Math.max(10, entry.shadowScale * 26);
      const ryS = rxS * 0.48;
      const tree = res.type.startsWith('tree_');
      this.softShadow(node.shadow, 1, 1, rxS * 1.1, ryS, .52);
      this.softShadow(node.shadow, tree ? 24 : 8, tree ? 8 : 3, rxS * (tree ? 1.58 : 1.1), ryS * 1.22, tree ? .19 : .31);
      if (tree) this.softShadow(node.shadow, 15, 6, rxS * .8, ryS * .59, .26);
    }

    // Relic pulsing golden aura OR owned sheep team collar
    if (res.type === 'relic') {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 3.6 + id);
      node.aura.clear();
      node.aura
        .ellipse(0, 0, 18 + pulse * 4, 9 + pulse * 2)
        .fill({ color: 0xffd95a, alpha: 0.14 + pulse * 0.12 })
        .stroke({ width: 1.6, color: 0xffe88c, alpha: 0.55 + pulse * 0.3 });
    } else if (res.type === 'sheep' && res.ownerId >= 0) {
      const teamCol = this.getPlayerColor(engine, res.ownerId);
      node.aura.clear();
      node.aura
        .ellipse(0, 0, 14, 7)
        .stroke({ width: 1.6, color: teamCol, alpha: 0.8 });
    } else if (node.lastType !== res.type) {
      node.aura.clear();
    }

    // Subtle sway for trees; grazing/walking bounce for sheep & boar
    let flipX = (res.variant & 1) === 1;
    let animState: UnitAnimState = 'idle';
    let facing = 0;
    if (entry.proceduralStyle === 'animal') {
      const vx = res.vx ?? 0;
      const vy = res.vy ?? 0;
      if (Math.hypot(vx, vy) > 0.05) {
        animState = 'walk';
        facing = Math.atan2(vy, vx);
        flipX = shouldMirrorHorizontal(facing);
      }
    }

    const proc = computeProceduralTransform(
      entry.proceduralStyle,
      animState,
      this.elapsedTime + res.variant * 1.9 + id * 0.37,
      facing
    );

    const isTree = res.type.startsWith('tree_');
    const grown = isTree ? this.town?.tree(id, res.type) : null;
    const woodland = grown ? grown.picture() : this.village.tree(res);
    const resourceTexture = woodland ?? texRes.texture;
    // Slight size variation per forest tree for organic silhouettes
    const sizeVar =
      res.type === 'tree_oak' || res.type === 'tree_pine' || res.type === 'tree_palm'
        ? 1.03 + (res.variant % 4) * .068
        : 1.0;

    if (resourceTexture) {
      if (node.fallback) node.fallback.visible = false;
      node.sprite.visible = true;
      node.usedFallback = false;
      if (node.sprite.texture !== resourceTexture) node.sprite.texture = resourceTexture;
      node.sprite.anchor.set(entry.anchorX, entry.anchorY);
      const baseScale = (entry.displayHeight * sizeVar) / Math.max(1, resourceTexture.height);
      const signX = flipX ? -1 : 1;
      node.sprite.scale.set(signX * baseScale * proc.scaleX, baseScale * proc.scaleY);
      node.sprite.position.set(proc.offsetX, proc.offsetY);
      node.sprite.rotation = proc.rotation;
      if (isTree) {
        node.sprite.tint = TREE_TINTS[id % 5];
        node.sprite.anchor.y = .94;
        if (woodland) {
          // Maintain one sun direction, even when the legacy sprite was mirrored.
          node.sprite.scale.x = Math.abs(node.sprite.scale.x);
          const gust = Math.sin(this.elapsedTime * 1.3 - res.x * .24 + res.y * .39);
          node.sprite.skew.x = -.013 * gust - .008 * Math.sin(this.elapsedTime * 2 + id);
        }
        if (grown) {
          const k = 0.92 + (id % 7) * 0.03;
          node.shadow.visible = false;
          node.sprite.anchor.set(0);
          node.sprite.scale.set(grown.scale * k);
          node.sprite.position.set(grown.left * k, grown.top * k);
          node.sprite.skew.x = 0;
          node.sprite.tint = 0xffffff;
          this.town!.treeShade(grown, screenX, screenY, k);
        } else this.castShadows.project(node.sprite, screenX, screenY, true);
      } else if (res.type === 'gold_mine' || res.type === 'stone_mine') {
        // A vein loses height faster than width. Keep the tile selectable
        // until exhausted, even when only a few boulders remain.
        const richness = Math.sqrt(clamp(res.amount / Math.max(1, res.maxAmount), 0, 1));
        node.sprite.scale.x *= (.86 + res.variant * .059) * (.75 + .25 * richness);
        node.sprite.scale.y *= (.8 + (id % 5) * .071) * (.46 + .54 * richness);
        node.sprite.tint = MINE_TINTS[res.variant % 4];
        node.sprite.position.set((id % 7 - 3) * 1.6, res.variant * 1.4 - 2);
      } else if (res.type === 'berry_bush') {
        node.sprite.scale.x *= .91 + (id % 4) * .064;
        node.sprite.scale.y *= .83 + res.variant * .104;
      }
    } else {
      node.sprite.visible = false;
      if (!node.fallback || node.lastType !== res.type) {
        if (node.fallback) {
          node.container.removeChild(node.fallback);
          node.fallback.destroy();
        }
        node.fallback = this.spriteRig.createFallbackResourceGraphic(res.type);
        node.container.addChildAt(node.fallback, 2);
      }
      node.usedFallback = true;
      node.fallback.visible = true;
      const signX = flipX ? -1 : 1;
      node.fallback.scale.set(signX * sizeVar * proc.scaleX, sizeVar * proc.scaleY);
      node.fallback.position.set(proc.offsetX, proc.offsetY);
      node.fallback.rotation = proc.rotation;
    }

    // Selection highlight ring around resource node
    const isSelected = selectedSet.has(id);
    if (isSelected) {
      const selRx = Math.max(18, entry.shadowScale * 30);
      const selRy = selRx * 0.5;
      this.groundDecalGraphics
        .ellipse(screenX, screenY, selRx, selRy)
        .fill({ color: 0xf4cf5d, alpha: 0.14 })
        .stroke({ width: 2.0, color: 0xf6d56b, alpha: 0.94 });
    }

    // HP bar for damaged/selected animals (sheep/boar) or depletion bar when selected
    const hasAnimalHp = res.hp !== undefined && res.maxHp !== undefined && res.maxHp > 0;
    const showHp =
      (hasAnimalHp && (isSelected || res.hp! < res.maxHp!)) ||
      (isSelected && res.maxAmount > 1 && res.amount < res.maxAmount);
    const ratio = hasAnimalHp
      ? clamp(res.hp! / res.maxHp!, 0, 1)
      : clamp(res.amount / Math.max(1, res.maxAmount), 0, 1);
    const hpKey = showHp ? `${hasAnimalHp ? 'hp' : 'amt'}|${Math.round(ratio * 40)}` : 'hidden';

    if (hpKey !== node.lastHpKey) {
      node.lastHpKey = hpKey;
      node.hpBar.clear();
      if (showHp) {
        const barW = 30;
        const barH = 4;
        const barX = -barW * 0.5;
        const barY = -entry.displayHeight * sizeVar - 6;
        node.hpBar
          .rect(barX - 1, barY - 1, barW + 2, barH + 2)
          .fill({ color: 0x100e0b, alpha: 0.88 });
        node.hpBar.rect(barX, barY, barW, barH).fill(0x281e15);
        node.hpBar
          .rect(barX, barY, Math.max(1, barW * ratio), barH)
          .fill(hasAnimalHp ? getHealthBarColor(ratio) : 0xe8be4a);
      }
    }

    const depth = getIsoDepth(res.x, res.y, 0.1);
    node.container.position.set(screenX, screenY);
    node.container.zIndex = depth;
    node.container.visible = true;

    node.lastType = res.type;
    node.screenX = screenX;
    node.screenY = screenY;
    node.displayHeight = entry.displayHeight * sizeVar;
    node.hitHalfW = Math.max(18, entry.shadowScale * 28);
    node.depth = depth;
    node.visibleOnScreen = true;
  }

  private syncResources(
    engine: IGameEngine,
    terrain: TerrainRenderer,
    selectedSet: ReadonlySet<number>,
    cull: WorldRect
  ): void {
    const humanId = engine.humanPlayerId;
    this.ensureResourceSpatialIndex(engine);
    const stamp = ++this.resourceSyncStamp;

    // Project viewport AABB back to tile diagonal bounds so we only visit overlapping 16x16 chunks
    const minU = cull.minX / HALF_TILE_W;
    const maxU = cull.maxX / HALF_TILE_W;
    const minV = (cull.minY - 60) / HALF_TILE_H;
    const maxV = (cull.maxY + 140) / HALF_TILE_H;

    const minTx = Math.floor((minU + minV) * 0.5) - 1;
    const maxTx = Math.ceil((maxU + maxV) * 0.5) + 1;
    const minTy = Math.floor((minV - maxU) * 0.5) - 1;
    const maxTy = Math.ceil((maxV - minU) * 0.5) + 1;

    const chunkSpan = 1 << RES_CHUNK_SHIFT;
    const cols = this.resChunkCols;
    const rows = this.resChunkRows;
    const cx0 = clamp(minTx >> RES_CHUNK_SHIFT, 0, cols - 1);
    const cx1 = clamp(maxTx >> RES_CHUNK_SHIFT, 0, cols - 1);
    const cy0 = clamp(minTy >> RES_CHUNK_SHIFT, 0, rows - 1);
    const cy1 = clamp(maxTy >> RES_CHUNK_SHIFT, 0, rows - 1);

    for (let cy = cy0; cy <= cy1; cy++) {
      const yMin = cy * chunkSpan;
      const yMax = yMin + chunkSpan;
      const rowOffset = cy * cols;
      for (let cx = cx0; cx <= cx1; cx++) {
        const xMin = cx * chunkSpan;
        const xMax = xMin + chunkSpan;
        // Skip chunks outside the isometric diamond band
        if (xMax - yMin < minU || xMin - yMax > maxU || xMax + yMax < minV || xMin + yMin > maxV) {
          continue;
        }
        const bucket = this.resStaticChunks[rowOffset + cx];
        for (let i = 0; i < bucket.length; i++) {
          this.syncSingleResource(bucket[i], engine, terrain, selectedSet, cull, humanId, stamp);
        }
      }
    }

    // Mobile/special resources (sheep, boar, relic) are always tiny (~15 total)
    for (let i = 0; i < this.resDynamicList.length; i++) {
      this.syncSingleResource(this.resDynamicList[i], engine, terrain, selectedSet, cull, humanId, stamp);
    }

    // Detach off-screen or depleted resource nodes so entityContainer.sortableChildren stays small
    for (const id of this.attachedResourceIds) {
      const node = this.resourceNodes.get(id);
      if (!node || node.seenStamp !== stamp) {
        this.attachedResourceIds.delete(id);
        if (!node) continue;
        node.container.removeFromParent();
        node.container.visible = false;
        node.visibleOnScreen = false;
        const res = engine.resources.get(id);
        if (!res || res.depleted || this.resourceNodes.size > MAX_CACHED_RESOURCE_NODES) {
          node.container.destroy({ children: true });
          this.resourceNodes.delete(id);
        }
      }
    }
  }

  private createResourceNode(): ResourceRenderNode {
    const container = new Container();
    const shadow = new Graphics();
    const aura = new Graphics();
    const sprite = new Sprite();
    const hpBar = new Graphics();

    container.addChild(shadow, aura, sprite, hpBar);

    return {
      container,
      shadow,
      aura,
      sprite,
      fallback: null,
      hpBar,
      lastType: '',
      lastHpKey: '',
      usedFallback: false,
      screenX: 0,
      screenY: 0,
      displayHeight: 64,
      hitHalfW: 20,
      depth: 0,
      visibleOnScreen: false,
      seenStamp: 0,
    };
  }

  // ============================================================================
  // Rally Lines & Flags
  // ============================================================================

  /** The road ahead for selected units: dashed legs and a flag at each stop. */
  private renderPlans(engine: IGameEngine, terrain: TerrainRenderer, selectedSet: ReadonlySet<number>): void {
    const g = this.groundDecalGraphics;
    let drawn = 0;
    for (const id of selectedSet) {
      const u = engine.units.get(id);
      if (!u?.queued?.length || u.ownerId !== engine.humanPlayerId || drawn++ > 40) continue;
      const at = (x: number, y: number) => tileToScreen(x, y, terrain.getElevationAt(x, y));
      const stop = (cmd: GameCommand): Vec2 | null => {
        if ('x' in cmd) return { x: cmd.x, y: cmd.y };
        const target = 'resourceId' in cmd ? cmd.resourceId : 'targetId' in cmd ? cmd.targetId
          : 'targetBuildingId' in cmd ? cmd.targetBuildingId : 'buildingId' in cmd ? cmd.buildingId : -1;
        const e = engine.units.get(target) ?? engine.resources.get(target);
        if (e) return { x: e.x, y: e.y };
        const b = engine.buildings.get(target);
        return b ? { x: b.tileX + b.size / 2, y: b.tileY + b.sizeY / 2 } : null;
      };
      let from = at(u.order.targetX ?? u.x, u.order.targetY ?? u.y);
      if (u.order.targetX !== undefined) this.dash(g, at(u.x, u.y), from, 0xbfe6ff, 0.55);
      u.queued.forEach(cmd => {
        const p = stop(cmd);
        if (!p) return;
        const to = at(p.x, p.y),
          hot = cmd.type === 'attack' || cmd.type === 'attack_ground' || (cmd.type === 'move' && cmd.attackMove);
        this.dash(g, from, to, hot ? 0xff9a8a : 0x9fdcff, 0.8);
        g.ellipse(to.x, to.y, 7, 3.5).fill({ color: 0x0d1418, alpha: 0.4 }).stroke({ width: 1.6, color: hot ? 0xff7b6b : 0x9fdcff, alpha: 0.95 });
        from = to;
      });
    }
  }

  /** Persistent target reticle and line of fire for selected siege units carrying out Attack Ground. */
  private renderBombardTargets(
    engine: IGameEngine,
    terrain: TerrainRenderer,
    selectedSet: ReadonlySet<number>
  ): void {
    const g = this.pingGraphics;
    const humanId = engine.humanPlayerId;
    const drawnTargets = new Set<string>();
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 5.2);

    for (const id of selectedSet) {
      const u = engine.units.get(id);
      if (
        !u ||
        u.ownerId !== humanId ||
        u.garrisonedInId !== null ||
        u.order.type !== 'attack_ground' ||
        u.order.targetX === undefined ||
        u.order.targetY === undefined
      ) {
        continue;
      }

      const tx = u.order.targetX;
      const ty = u.order.targetY;
      const from = tileToScreen(u.x, u.y, terrain.getElevationAt(u.x, u.y));
      const to = tileToScreen(tx, ty, terrain.getElevationAt(tx, ty));
      this.dash(g, from, to, 0xff7a59, 0.62);

      const key = `${Math.round(tx * 4)},${Math.round(ty * 4)}`;
      if (drawnTargets.has(key)) continue;
      drawnTargets.add(key);

      const outerRx = 16 + pulse * 3.5;
      const outerRy = outerRx * 0.5;
      const innerRx = 7.5;
      const innerRy = innerRx * 0.5;

      g.ellipse(to.x, to.y, outerRx, outerRy)
        .stroke({ width: 3.6, color: 0x160a06, alpha: 0.65 });
      g.ellipse(to.x, to.y, outerRx, outerRy)
        .fill({ color: 0xff5a36, alpha: 0.12 + pulse * 0.06 })
        .stroke({ width: 2.0, color: 0xff5c38, alpha: 0.9 });
      g.ellipse(to.x, to.y, innerRx, innerRy)
        .stroke({ width: 1.5, color: 0xffd98a, alpha: 0.9 });

      const tick = 6;
      g.moveTo(to.x - outerRx - tick, to.y).lineTo(to.x - outerRx + 2, to.y)
        .moveTo(to.x + outerRx - 2, to.y).lineTo(to.x + outerRx + tick, to.y)
        .moveTo(to.x, to.y - outerRy - tick * 0.6).lineTo(to.x, to.y - outerRy + 1.5)
        .moveTo(to.x, to.y + outerRy - 1.5).lineTo(to.x, to.y + outerRy + tick * 0.6)
        .stroke({ width: 2.0, color: 0xffdf91, alpha: 0.92, cap: 'round' });
    }
  }

  private dash(g: Graphics, a: Vec2, b: Vec2, color: number, alpha: number): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.min(60, Math.floor(len / 13));
    const shift = (this.elapsedTime * 0.9) % 1;
    for (let i = 0; i < n; i++) {
      const s = (i + shift) / n, e = Math.min(1, s + 0.5 / n);
      if (s >= 1) break;
      g.moveTo(a.x + (b.x - a.x) * s, a.y + (b.y - a.y) * s).lineTo(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e);
    }
    g.stroke({ width: 2, color, alpha });
  }

  private renderRallyLines(
    engine: IGameEngine,
    terrain: TerrainRenderer,
    selectedSet: ReadonlySet<number>
  ): void {
    const humanId = engine.humanPlayerId;
    const g = this.groundDecalGraphics;

    for (const id of selectedSet) {
      const b = engine.buildings.get(id);
      if (!b || b.ownerId !== humanId || !b.rallyPoint) continue;

      const startCx = b.tileX + b.size * 0.5;
      const startCy = b.tileY + b.sizeY * 0.5;
      const startPos = tileToScreen(startCx, startCy, terrain.getElevationAt(startCx, startCy));
      const endPos = tileToScreen(
        b.rallyPoint.x,
        b.rallyPoint.y,
        terrain.getElevationAt(b.rallyPoint.x, b.rallyPoint.y)
      );

      // Dashed golden rally line
      const dx = endPos.x - startPos.x;
      const dy = endPos.y - startPos.y;
      const len = Math.hypot(dx, dy);
      if (len > 4) {
        const dashLen = 8;
        const gapLen = 6;
        const step = dashLen + gapLen;
        const ux = dx / len;
        const uy = dy / len;
        for (let d = 0; d < len; d += step) {
          const dEnd = Math.min(len, d + dashLen);
          g.moveTo(startPos.x + ux * d, startPos.y + uy * d)
            .lineTo(startPos.x + ux * dEnd, startPos.y + uy * dEnd)
            .stroke({ width: 1.8, color: 0xf7e088, alpha: 0.78 });
        }
      }

      // Waving rally point flag pole at destination
      const fx = endPos.x;
      const fy = endPos.y;
      const wave = Math.sin(this.elapsedTime * 6 + id) * 1.6;
      const teamCol = this.getPlayerColor(engine, b.ownerId);

      g.ellipse(fx, fy, 9, 4.5)
        .fill({ color: 0xf7e088, alpha: 0.25 })
        .stroke({ width: 1.4, color: 0xf7e088, alpha: 0.85 });
      g.moveTo(fx, fy).lineTo(fx, fy - 24).stroke({ width: 2.0, color: 0xf0e0b2, cap: 'round' });
      g.poly([
        fx + 1,
        fy - 23,
        fx + 15,
        fy - 19.5 + wave,
        fx + 1,
        fy - 14.5,
      ])
        .fill(teamCol)
        .stroke({ width: 1.0, color: 0xf7e088 });
    }
  }

  // ============================================================================
  // Projectiles with 3D Parabolic Arcs & Trails
  // ============================================================================

  private renderProjectiles(
    engine: IGameEngine,
    terrain: TerrainRenderer,
    cull: WorldRect,
    dt: number,
    alpha: number
  ): void {
    const humanId = engine.humanPlayerId;
    const g = this.projectileGraphics;
    const gd = this.groundDecalGraphics;

    for (const id of this.projectileTrails.keys()) {
      if (!engine.projectiles.has(id)) {
        this.projectileTrails.delete(id);
      }
    }

    for (const [id, proj] of engine.projectiles) {
      const visible =
        proj.ownerId === humanId || this.getFogAt(engine, humanId, proj.x, proj.y) === 2;
      if (!visible) continue;

      let trail = this.projectileTrails.get(id);
      const fromBuilding=trail?.fromBuilding??engine.buildings.has(proj.sourceId);
      const pos=flightAt(proj,alpha,fromBuilding);
      const groundElev=terrain.getElevationAt(pos.x,pos.y);
      const groundPos=tileToScreen(pos.x,pos.y,groundElev);
      const liftPx=pos.height+pos.arc*PROJECTILE_Z_PX;
      const sx = groundPos.x;
      const sy = groundPos.y - liftPx;

      if (sx < cull.minX || sx > cull.maxX || sy < cull.minY - 180 || sy > cull.maxY + 80) {
        continue;
      }

      // Derive the tangent from the interpolated screen path.
      if (!trail) {
        const startPos = tileToScreen(
          proj.startX,
          proj.startY,
          terrain.getElevationAt(proj.startX, proj.startY)
        );
        const targetPos = tileToScreen(
          proj.targetX,
          proj.targetY,
          terrain.getElevationAt(proj.targetX, proj.targetY)
        );
        const initAngle = Math.atan2(
          targetPos.y - startPos.y - proj.arcHeight * PROJECTILE_Z_PX * 1.4,
          targetPos.x - startPos.x
        );
        trail = {
          fromBuilding,
          points: [{ x: sx, y: sy }],
          lastX: sx,
          lastY: sy,
          angle: initAngle,
          spin: 0,
          smokeTimer: 0,
        };
        this.projectileTrails.set(id, trail);
      } else {
        const moveDx = sx - trail.lastX;
        const moveDy = sy - trail.lastY;
        const maxPts =
          proj.type === 'cannonball' ||
          proj.type === 'trebuchet_rock' ||
          proj.type === 'musket_ball' ||
          proj.type === 'fire_arrow'
            ? 9
            : 6;
        if (Math.hypot(moveDx, moveDy) > 1.2) {
          trail.angle = Math.atan2(moveDy, moveDx);
          trail.points.push({ x: sx, y: sy });
          if (trail.points.length > maxPts) {
            trail.points.shift();
          }
          trail.lastX = sx;
          trail.lastY = sy;
        }
        trail.spin += dt * 19;
        trail.smokeTimer -= dt;
      }

      // Draw aerodynamic / smoke / tracer trail
      if (trail.points.length >= 2) {
        const isFiery = proj.type === 'fire_arrow' || proj.type === 'trebuchet_rock';
        const isCannon = proj.type === 'cannonball';
        const isMusket = proj.type === 'musket_ball' || proj.type === 'bullet';
        const trailCol = isMusket
          ? 0xfff5c2
          : isCannon
            ? 0x524d47
            : isFiery
              ? 0xff9a34
              : proj.type === 'boulder'
                ? 0xb6a996
                : 0xf4ecd8;
        for (let i = 1; i < trail.points.length; i++) {
          const p0 = trail.points[i - 1];
          const p1 = trail.points[i];
          const frac = i / trail.points.length;
          const width = isCannon
            ? 2.6 * frac
            : isMusket
              ? 2.2 * frac
              : proj.type === 'trebuchet_rock'
                ? 2.6 * frac
                : isFiery
                  ? 2.1 * frac
                  : 1.1 * frac;
          const alphaTrail = isMusket
            ? frac * 0.85
            : isCannon
              ? frac * 0.22
              : isFiery
                ? frac * 0.34
                : frac * 0.34;
          g.moveTo(p0.x, p0.y)
            .lineTo(p1.x, p1.y)
            .stroke({
              width,
              color: trailCol,
              alpha: alphaTrail,
              cap: 'round',
            });
          if (proj.type === 'trebuchet_rock') {
            g.moveTo(p0.x, p0.y)
              .lineTo(p1.x, p1.y)
              .stroke({
                width: 2.0 * frac,
                color: 0xffe478,
                alpha: frac * 0.62,
                cap: 'round',
              });
          }
        }
      }

      // Draw projectile body + ground shadow + continuous flight smoke/fire/ember trails
      this.drawProjectileBody(
        g,
        gd,
        proj,
        sx,
        sy,
        groundPos.x,
        groundPos.y,
        trail,
        dt
      );
    }
  }

  private drawProjectileBody(
    g: Graphics,
    gd: Graphics,
    proj: ProjectileEntity,
    sx: number,
    sy: number,
    gx: number,
    gy: number,
    trail: ProjectileTrail,
    dt: number
  ): void {
    const angle = trail.angle;
    const spin = trail.spin;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    switch (proj.type) {
      case 'arrow':
      case 'fire_arrow': {
        const len = 12;
        const tx = sx - cos * len;
        const ty = sy - sin * len;
        // Wooden shaft
        g.moveTo(tx, ty)
          .lineTo(sx, sy)
          .stroke({ width: 1.7, color: 0x5c3c1e, cap: 'round' });
        // Pale feather fletching
        g.moveTo(tx, ty)
          .lineTo(tx - cos * 3 + sin * 2.2, ty - sin * 3 - cos * 2.2)
          .moveTo(tx, ty)
          .lineTo(tx - cos * 3 - sin * 2.2, ty - sin * 3 + cos * 2.2)
          .stroke({ width: 1.2, color: 0xeee6d0 });

        if (proj.type === 'fire_arrow') {
          flame(this.fx.draw,sx,sy,14,this.elapsedTime,.97,angle-Math.PI/2);
          if (dt > 0 && trail.smokeTimer <= 0) {
            trail.smokeTimer = 0.035;
            this.spawnParticle({
              x: sx - cos * 2 + (Math.random() - 0.5) * 2.5,
              y: sy - sin * 2 + (Math.random() - 0.5) * 2.5,
              vx: -cos * 24 + (Math.random() - 0.5) * 18,
              vy: -sin * 16 - 10 - Math.random() * 14,
              age: 0,
              maxAge: 0.24 + Math.random() * 0.14,
              sizeStart: 2.3,
              sizeEnd: 0.4,
              color: Math.random() > 0.4 ? 0xff9a28 : 0xffe066,
              alphaStart: 0.92,
              kind: 'ember',
              gravity: 55,
            });
          }
        } else {
          // Steel arrowhead
          g.circle(sx, sy, 1.8).fill(0xdde4ec);
        }
        break;
      }

      case 'bullet':
      case 'musket_ball': {
        // High-speed blazing golden-white tracer streak!
        const isBullet = proj.type === 'bullet';
        const streakLen = isBullet ? 30 : 24;
        const tx = sx - cos * streakLen;
        const ty = sy - sin * streakLen;
        g.moveTo(tx, ty)
          .lineTo(sx, sy)
          .stroke({ width: isBullet ? 3.4 : 4.4, color: 0xffae34, alpha: isBullet ? 0.45 : 0.36, cap: 'round' });
        g.moveTo(sx - cos * (streakLen * 0.78), sy - sin * (streakLen * 0.78))
          .lineTo(sx, sy)
          .stroke({ width: isBullet ? 1.8 : 2.2, color: 0xfff8cc, alpha: 0.98, cap: 'round' });
        g.circle(sx, sy, isBullet ? 1.8 : 2.3).fill(0xffffff);
        if (!isBullet && dt > 0 && trail.smokeTimer <= 0) {
          trail.smokeTimer = 0.04;
          this.spawnParticle({
            x: sx - cos * 8,
            y: sy - sin * 8,
            vx: (Math.random() - 0.5) * 10,
            vy: -8 - Math.random() * 8,
            age: 0,
            maxAge: 0.25,
            sizeStart: 2.2,
            sizeEnd: 5.5,
            color: 0xe6e2d8,
            alphaStart: 0.38,
            kind: 'smoke',
          });
        }
        break;
      }

      case 'cannonball': {
        this.fx.draw('ground',80,gx,gy,22,11,.66,0x150f0a);
        g.circle(sx,sy,5.2).fill(0x171716);
        g.circle(sx-.9,sy-1,3.7).fill(0x393834);
        g.circle(sx-1.9,sy-2,1.54).fill(0x938c7e);
        g.circle(sx-2.1,sy-2.3,.81).fill(0xf4e7ca);
        break;
      }

      case 'bolt': {
        const len = 15;
        const tx = sx - cos * len;
        const ty = sy - sin * len;
        g.moveTo(tx, ty)
          .lineTo(sx, sy)
          .stroke({ width: 2.5, color: 0x4b3520, cap: 'round' });
        g.poly([
          sx + cos * 3.5,
          sy + sin * 3.5,
          sx - cos * 2 + sin * 2.4,
          sy - sin * 2 - cos * 2.4,
          sx - cos * 2 - sin * 2.4,
          sy - sin * 2 + cos * 2.4,
        ]).fill(0xcfd8e3);
        break;
      }

      case 'javelin': {
        const len = 17;
        const tx = sx - cos * len;
        const ty = sy - sin * len;
        g.moveTo(tx, ty)
          .lineTo(sx, sy)
          .stroke({ width: 1.9, color: 0x7c5329, cap: 'round' });
        g.circle(sx + cos * 1.5, sy + sin * 1.5, 2.0).fill(0xe4eaf0);
        break;
      }

      case 'scimitar': {
        // Spinning gleaming curved Saracen scimitar blade!
        const r = 7;
        const a0 = spin;
        const a1 = spin + 1.8;
        const x0 = sx + Math.cos(a0) * r;
        const y0 = sy + Math.sin(a0) * r;
        const x1 = sx + Math.cos(a1) * r;
        const y1 = sy + Math.sin(a1) * r;
        const mx = sx + Math.cos(a0 + 0.9) * (r * 1.35);
        const my = sy + Math.sin(a0 + 0.9) * (r * 1.35);
        g.moveTo(x0, y0)
          .quadraticCurveTo(mx, my, x1, y1)
          .stroke({ width: 2.8, color: 0xe6eef6, cap: 'round' });
        g.circle(x0, y0, 1.8).fill(0xd4a438);
        break;
      }

      case 'boulder': {
        this.fx.draw('ground',80,gx,gy,21,10,.62,0x17100b);
        this.fx.draw('air',87,sx,sy,16,16,1,0xaca8a3,spin*.36);
        break;
      }

      case 'trebuchet_rock': {
        this.fx.draw('ground',80,gx,gy,33,18,.68,0x160f0b);
        flame(this.fx.draw,sx,sy,38,this.elapsedTime,.95,angle-Math.PI/2);
        this.fx.draw('air',85,sx,sy,25,24,1,0x958277,spin*.38);
        if (dt>0 && trail.smokeTimer<=0) {
          trail.smokeTimer=.047;
          // Dark pitch smoke puff
          this.spawnParticle({
            x: sx - cos * 8 + (Math.random() - 0.5) * 5,
            y: sy - sin * 8 + (Math.random() - 0.5) * 5,
            vx: (Math.random() - 0.5) * 18,
            vy: -16 - Math.random() * 16,
            age: 0,
            maxAge: 0.56 + Math.random() * 0.26,
            sizeStart: 5.2,
            sizeEnd: 13.5,
            color: Math.random() > 0.4 ? 0x2c2824 : 0x4b443d,
            alphaStart: 0.72,
            kind: 'smoke',
          });
        }
        break;
      }
    }
  }

  // ============================================================================
  // Simulation Visual Effects & Local Effects
  // ============================================================================

  private renderEngineEffects(
    engine: IGameEngine,
    terrain: TerrainRenderer,
    alpha: number,
    cull: WorldRect
  ): void {
    const humanId = engine.humanPlayerId;
    const activeTextIds = this.activeTextIds;
    const liveEffectIds = this.liveEffectIds;
    activeTextIds.clear();
    liveEffectIds.clear();

    for (let i = 0; i < engine.effects.length; i++) {
      const eff = engine.effects[i];
      liveEffectIds.add(eff.id);
      const ageTicks = engine.tick - eff.createdTick + alpha;
      const dur = Math.max(1, eff.durationTicks);
      if (ageTicks < 0 || ageTicks > dur) continue;

      const t = clamp(ageTicks / dur, 0, 1);
      const isOwnedByHuman = eff.ownerId === humanId;
      const fogVis = this.getFogAt(engine, humanId, eff.x, eff.y);

      // Hide enemy combat effects inside unexplored/shrouded fog (except attack alerts / age ups / collapses on explored tiles)
      const isAlwaysVisible =
        eff.type === 'attack_alert' ||
        eff.type === 'age_up' ||
        eff.type === 'move_marker' ||
        eff.type === 'attack_marker';
      const minVis = eff.type === 'building_collapse' ? 1 : 2;
      const visible = isAlwaysVisible || isOwnedByHuman || fogVis >= minVis;

      const pos = tileToScreen(eff.x, eff.y, terrain.getElevationAt(eff.x, eff.y));

      // Trigger one-shot stateful warfare animations, particle bursts & camera shake ONCE per eff.id
      if (!this.processedEffectIds.has(eff.id)) {
        this.processedEffectIds.add(eff.id);
        if (visible) {
          this.onNewEngineEffect(engine, eff, pos, cull, isOwnedByHuman || fogVis === 2);
        }
      }

      if (!visible) continue;

      // Stateful one-shot warfare events are driven by dedicated 60 FPS animations above
      if (
        eff.type === 'building_collapse' ||
        eff.type === 'unit_death' ||
        eff.type === 'cannon_blast' ||
        eff.type === 'musket_flash' ||
        eff.type === 'cannon_impact' ||
        eff.type === 'ram_smash' ||
        eff.type === 'melee_slash'
      ) {
        continue;
      }

      if (eff.type === 'steed_flees') {
        // His rider is down. He bolts, and is gone in the distance.
        const a = eff.angle ?? 0, run = 0.6 * t * dur * SIM_DT + 4.4 * t * t * dur * SIM_DT;
        const owner = eff.ownerId ?? humanId, x = eff.x + Math.cos(a) * run, y = eff.y + Math.sin(a) * run;
        const h = this.horse(-eff.id, { ownerId: owner, x: eff.x, y: eff.y, facing: a });
        h.body.vx = Math.cos(a) * 3;
        h.body.vy = Math.sin(a) * 3;
        h.body.animState = 'walk';
        this.drawHorse(h, engine, terrain, x, y, this.getPlayerColor(engine, owner), alpha, clamp((1 - t) * 2.6, 0, 1));
        continue;
      }

      if (eff.type === 'hero_cry') {
        const u = eff.unitId !== undefined
          ? engine.units.get(eff.unitId)
          : [...engine.units.values()].find((unit) => unit.ownerId === eff.ownerId && isHero(unit.type));
        if (u && isHero(u.type)) {
          const node = this.unitNodes.get(u.id);
          if (node?.visibleOnScreen && node.container.visible) {
            activeTextIds.add(eff.id);
            this.updateFloatingText(eff.id, eff.text ?? 'Savulun!', node.screenX, node.screenY + node.sprite.position.y - node.displayHeight - 26 - t * 14,
              Math.min(1, (1 - t) * 3), parseHexColor(eff.color, 0xffe7a0));
            this.effectTexts.get(eff.id)?.txt.scale.set(1.5 - 0.35 * smoothIn(t * 5));
          }
        }
        continue;
      }

      if (eff.type === 'attack_alert') {
        this.drawPingRing(pos.x, pos.y, t, parseHexColor(eff.color, 0xff4545));
        continue;
      }

      if (pos.x < cull.minX || pos.x > cull.maxX || pos.y < cull.minY || pos.y > cull.maxY) {
        continue;
      }

      if (
        eff.type === 'resource_dropoff' ||
        eff.type === 'charge' ||
        eff.type === 'brace' ||
        eff.type === 'flank' ||
        eff.type === 'ability' ||
        eff.type === 'veteran_up'
      ) {
        const defaultLabel =
          eff.type === 'flank'
            ? 'Flank!'
            : eff.type === 'veteran_up'
              ? 'Veteran ★'
              : eff.type === 'resource_dropoff'
                ? '+10'
                : '';
        const defaultCol =
          eff.type === 'flank'
            ? 0xffb347
            : eff.type === 'veteran_up'
              ? 0xffe873
              : eff.type === 'ability'
                ? 0x93e2ff
                : 0xffe484;
        const label = eff.text ?? defaultLabel;
        if (label) {
          activeTextIds.add(eff.id);
          this.updateFloatingText(
            eff.id,
            label,
            pos.x,
            pos.y - (eff.type === 'resource_dropoff' ? 38 : eff.type === 'veteran_up' ? 76 : 66) - t * 28,
            1 - t * t,
            parseHexColor(eff.color, defaultCol)
          );
        }
        if (eff.type === 'resource_dropoff') continue;
      }

      this.drawEffectPrimitive(eff.type, pos.x, pos.y, t, parseHexColor(eff.color, 0xffd56a));
    }

    // Prune expired effect IDs from deduplication set
    for (const seenId of this.processedEffectIds) {
      if (!liveEffectIds.has(seenId)) {
        this.processedEffectIds.delete(seenId);
      }
    }

    // Return expired floating text objects to pool (avoids recreating Text WebGL canvases in huge battles)
    for (const [id, entry] of this.effectTexts) {
      if (!activeTextIds.has(id)) {
        entry.txt.visible = false;
        this.effectTexts.delete(id);
        if (this.textPool.length < MAX_FLOATING_TEXTS) {
          this.textPool.push(entry);
        } else {
          this.floatingTextContainer.removeChild(entry.txt);
          entry.txt.destroy();
        }
      }
    }
  }

  private onNewEngineEffect(
    engine: IGameEngine,
    eff: VisualEffectEvent,
    pos: Vec2,
    cull: WorldRect,
    activelyVisible: boolean
  ): void {
    const inViewport =
      pos.x >= cull.minX &&
      pos.x <= cull.maxX &&
      pos.y >= cull.minY &&
      pos.y <= cull.maxY;

    switch (eff.type) {
      case 'charge':
      case 'brace':
        if (inViewport && activelyVisible) {
          this.addCameraShake(1.4);
          for (let i=0; i<10; i++) {
            const a=i*.628 + (eff.angle ?? 0);
            this.spawnParticle({
              kind:'dust', x:pos.x, y:pos.y, vx:Math.cos(a)*67, vy:Math.sin(a)*27-16,
              age:0, maxAge:.42+i*.014, sizeStart:3, sizeEnd:11,
              color:0xd3af72, alphaStart:.52, drag:1.85,
            });
          }
        }
        break;
      case 'kick_impact':
        if (inViewport && activelyVisible) {
          const way = getScreenFacingVector(eff.angle ?? 0), sa = Math.atan2(way.y, way.x), power = eff.size ?? 1;
          this.addCameraShake(2.2 * power);
          for (let i = 0; i < 16; i++) {
            const a = sa + (Math.random() - 0.5) * 2.4, speed = (90 + Math.random() * 150) * power;
            this.spawnParticle({
              kind: 'spark', x: pos.x, y: pos.y - 30, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 40, age: 0, maxAge: 0.24 + Math.random() * 0.16,
              sizeStart: 3, sizeEnd: 0.5, color: i % 2 ? 0xfff3c4 : 0xffc04d, alphaStart: 0.98, gravity: 240, drag: 2.6,
            });
          }
          this.puff(pos, 12);
        }
        break;
      case 'flank':
        if (inViewport && activelyVisible) {
          const dir = getScreenFacingVector(eff.angle ?? 0);
          const sa = Math.atan2(dir.y, dir.x);
          for (let i = 0; i < 8; i++) {
            const a = sa + (Math.random() - 0.5) * 1.4;
            const spd = 95 + Math.random() * 115;
            this.spawnParticle({
              kind: 'spark',
              x: pos.x,
              y: pos.y - 22,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd - 30,
              age: 0,
              maxAge: 0.24 + Math.random() * 0.14,
              sizeStart: 2.6,
              sizeEnd: 0.5,
              color: i % 2 === 0 ? 0xffb84d : 0xffe48f,
              alphaStart: 0.96,
              gravity: 220,
              drag: 2.6,
            });
          }
          this.combatVfxs.push({
            type: 'melee_slash',
            x: pos.x + dir.x * 5,
            y: pos.y - 22,
            screenAngle: sa,
            size: 1.25,
            age: 0,
            duration: 0.24,
            flipSign: Math.random() < 0.5 ? 1 : -1,
          });
        }
        break;
      case 'shield_block':
        if (inViewport && activelyVisible) {
          const sa = eff.angle ?? 0;
          for (let i = 0; i < 7; i++) {
            const a = sa + (Math.random() - 0.5) * 2.2;
            const spd = 75 + Math.random() * 110;
            this.spawnParticle({
              kind: 'spark',
              x: pos.x,
              y: pos.y - 21,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd - 40,
              age: 0,
              maxAge: 0.2 + Math.random() * 0.12,
              sizeStart: 2.2,
              sizeEnd: 0.4,
              color: i % 2 === 0 ? 0xd9f6ff : 0x7dd3fc,
              alphaStart: 0.98,
              gravity: 260,
              drag: 2.4,
            });
          }
        }
        break;
      case 'cleave':
        if (inViewport && activelyVisible) {
          const dir = getScreenFacingVector(eff.angle ?? 0);
          const sa = Math.atan2(dir.y, dir.x);
          this.addCameraShake(1.1);
          for (let i = 0; i < 12; i++) {
            const a = sa + (Math.random() - 0.5) * 2.3;
            const spd = 95 + Math.random() * 130;
            this.spawnParticle({
              kind: 'spark',
              x: pos.x + dir.x * 8,
              y: pos.y - 21,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd - 35,
              age: 0,
              maxAge: 0.26 + Math.random() * 0.14,
              sizeStart: 2.6,
              sizeEnd: 0.5,
              color: i % 2 === 0 ? 0xfff5c0 : 0xffbe42,
              alphaStart: 0.98,
              gravity: 240,
              drag: 2.5,
            });
          }
          this.combatVfxs.push({
            type: 'melee_slash',
            x: pos.x + dir.x * 8,
            y: pos.y - 20 + dir.y * 4,
            screenAngle: sa,
            size: 1.5,
            age: 0,
            duration: 0.28,
            flipSign: Math.random() < 0.5 ? 1 : -1,
          });
        }
        break;
      case 'ability':
        if (inViewport && activelyVisible) {
          const teamCol =
            eff.ownerId !== undefined ? this.getPlayerColor(engine, eff.ownerId) : 0xffd56a;
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            this.spawnParticle({
              kind: i % 2 === 0 ? 'spark' : 'dust',
              x: pos.x + Math.cos(a) * 14,
              y: pos.y + Math.sin(a) * 7,
              vx: Math.cos(a) * 32,
              vy: -36 - Math.random() * 34,
              age: 0,
              maxAge: 0.52 + Math.random() * 0.2,
              sizeStart: i % 2 === 0 ? 2.8 : 4.2,
              sizeEnd: i % 2 === 0 ? 0.6 : 10,
              color: i % 2 === 0 ? 0xffe484 : teamCol,
              alphaStart: 0.78,
              drag: 2.1,
            });
          }
        }
        break;
      case 'veteran_up':
        if (inViewport && activelyVisible) {
          for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
            const spd = 28 + Math.random() * 58;
            this.spawnParticle({
              kind: 'spark',
              x: pos.x + (Math.random() - 0.5) * 10,
              y: pos.y - 12,
              vx: Math.cos(a) * spd,
              vy: -65 - Math.random() * 85,
              age: 0,
              maxAge: 0.62 + Math.random() * 0.28,
              sizeStart: 3.1,
              sizeEnd: 0.5,
              color: i % 2 === 0 ? 0xfff7b8 : 0xffbe33,
              alphaStart: 0.98,
              gravity: 120,
              drag: 1.5,
            });
          }
        }
        break;
      case 'inspire':
        if (inViewport && activelyVisible) {
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            this.spawnParticle({
              kind: 'spark',
              x: pos.x + Math.cos(a) * 16,
              y: pos.y - 8 + Math.sin(a) * 8,
              vx: Math.cos(a) * 14,
              vy: -24 - Math.random() * 24,
              age: 0,
              maxAge: 0.55 + Math.random() * 0.25,
              sizeStart: 2.4,
              sizeEnd: 0.5,
              color: i % 2 === 0 ? 0xffe699 : 0xdda8ff,
              alphaStart: 0.85,
              drag: 1.6,
            });
          }
        }
        break;
      case 'building_collapse':
        this.spawnBuildingCollapse(engine, eff, pos, inViewport && activelyVisible);
        break;

      case 'unit_death':
        if (inViewport) {
          this.spawnUnitCorpse(engine, eff, pos);
        }
        break;

      case 'cannon_blast':
        if (inViewport) {
          this.triggerCannonBlast(eff, pos);
        }
        break;

      case 'musket_flash':
        if (inViewport) {
          this.triggerMusketFlash(eff, pos);
        }
        break;

      case 'cannon_impact':
        if (inViewport) {
          this.triggerCannonImpact(eff, pos);
        }
        break;

      case 'ram_smash':
        if (inViewport) {
          this.triggerRamSmash(eff, pos);
        }
        break;

      case 'melee_slash':
        if (inViewport) {
          this.triggerMeleeSlash(eff, pos);
        }
        break;

      default:
        break;
    }
  }

  // ============================================================================
  // Multi-Stage Crumbling Building & Castle Collapse + Persistent Rubble Ruins
  // ============================================================================

  private spawnBuildingCollapse(
    engine: IGameEngine,
    eff: VisualEffectEvent,
    pos: Vec2,
    shouldShake: boolean
  ): void {
    const bType: BuildingTypeId =
      eff.entityType && eff.entityType in BUILDINGS
        ? (eff.entityType as BuildingTypeId)
        : 'house';
    const size = eff.size ?? BUILDINGS[bType].size ?? 2;
    const arch: ArchStyle =
      eff.arch ??
      (eff.ownerId !== undefined ? this.getPlayerArch(engine, eff.ownerId) : 'west_europe');
    const teamColor =
      eff.ownerId !== undefined ? this.getPlayerColor(engine, eff.ownerId) : 0x718096;

    const texRes = this.spriteRig.getBuildingTexture(bType, arch);
    const entry = texRes.entry;
    const source = this.lostBuildings.find(b=>b.x===pos.x && Math.abs(b.y-pos.y)<(b.model?12:.001));
    const model = source?.model && this.town?.art.has(source.model.name) ? this.town.art.get(source.model.name) : null;
    const site = { tileX: eff.x, tileY: eff.y, screenX: pos.x, screenY: pos.y,
      size, buildingType: bType, arch };
    if (source?.unfinished) {
      // Never resurrect a completed facade just to demolish an unfinished site.
      if (shouldShake) {
        this.addLocalEffect('dust',eff.x,eff.y,undefined,undefined,1.1);
        for (let i=0;i<8*size;i++) {
          this.spawnParticle({kind:i%3?'timber':'stone',x:pos.x+(Math.random()-.5)*size*46,
            y:pos.y-Math.random()*size*10,groundY:pos.y+Math.random()*size*11,
            vx:(Math.random()-.5)*68,vy:-Math.random()*56,gravity:346,
            age:0,maxAge:1.5+Math.random(),sizeStart:4,sizeEnd:3,aspect:2.1,
            rot:i,vRot:i%2?3:-4,alphaStart:1,color:0xddd6bc});
        }
      }
      return;
    }
    if (!shouldShake || bType==='farm') {
      if (bType!=='farm') this.spawnPersistentRubble(site);
      return;
    }
    const container = new Container();
    container.position.set(pos.x, pos.y);
    container.zIndex = getIsoDepth(eff.x, eff.y, .05);
    const tower = bType==='mill' ? this.village.mill(arch==='middle_east') : undefined;
    const texture = model ? model.picture() : tower ?? texRes.texture;
    const h = model ? model.height : entry.displayHeight * (bType==='town_center'?1.19:bType==='castle'?1.08:1);
    const w = model ? model.width : texture ? h * texture.width / texture.height : size*48;
    const base = model ? source!.model!.y - pos.y : size*HALF_TILE_H*.42;
    const ax = model ? (pos.x - source!.model!.x - model.left) / w : tower ? .5 : entry.anchorX;
    const ay = model ? -model.top / h : tower ? .84 : entry.anchorY;
    const pieces: CollapsingBuildingAnim['pieces'] = [];
    let fallback: Graphics | null = null;
    if (texture) {
      if (source?.flip) container.scale.x=-1;
      for (const shard of fracture(w,h,ay,base,eff.id)) {
        const {points,u,v} = shard;
        const indices = new Uint32Array((points.length-2)*3);
        for(let i=0;i<points.length-2;i++) indices.set([0,i+1,i+2],3*i);
        const mesh = new MeshSimple({
          texture, indices, topology:'triangle-list',
          vertices: new Float32Array(points.flatMap(p=>[(p.x-u)*w,(p.y-v)*h])),
          uvs: new Float32Array(points.flatMap(p=>[p.x,p.y]))
        });
        mesh.autoUpdate=false;
        const x=(u-ax)*w, y=base+(v-ay)*h;
        mesh.position.set(x,y);
        pieces.push({mesh,shard,x,y});
        container.addChild(mesh);
      }
    } else {
      fallback = this.spriteRig.createFallbackBuildingGraphic(bType,arch,size,teamColor);
      container.addChild(fallback);
    }
    this.entityContainer.addChild(container);
    this.collapsingBuildings.push({
      ...site,container,pieces,fallback,source,displayWidth:w,displayHeight:h,
      fireY:pos.y+base-h*(ay-.52),age:0,seed:eff.id,
      debrisBurstFired:false,rubbleSpawned:false
    });
    this.addCameraShake(Math.min(3,size*.66));
  }

  private releaseCollapse(anim: CollapsingBuildingAnim): void {
    for (const {mesh} of anim.pieces) {
      const geometry=mesh.geometry;
      mesh.destroy();
      geometry.destroy();
    }
    anim.container.destroy({children:true});
  }

  private updateCollapsingBuildings(dt: number, cull: WorldRect): void {
    for(let i=this.collapsingBuildings.length-1;i>=0;i--) {
      const anim=this.collapsingBuildings[i];
      const {screenX:x,screenY:y,size,seed}=anim;
      const age=anim.age;
      anim.age+=dt;
      if (age>=2.65) {
        this.releaseCollapse(anim);
        this.collapsingBuildings.splice(i,1);
        continue;
      }
      // Expose the rubble under the first gaps as soon as supports fail.
      if (age>=.18 && !anim.rubbleSpawned) {
        this.spawnPersistentRubble(anim);
        anim.rubbleSpawned=true;
      }
      const visible=x>=cull.minX && x<=cull.maxX && y>=cull.minY && y<=cull.maxY;
      anim.container.visible=visible;
      if (!visible) continue;
      if (age>=.3 && !anim.debrisBurstFired) {
        anim.debrisBurstFired=true;
        if (age<.62) this.burstBuildingCollapseDebris(anim);
      }
      for(const {mesh,shard,x:ox,y:oy} of anim.pieces) {
        const pose=fall(shard,age);
        mesh.visible=pose.alpha>.005;
        if (!mesh.visible) continue;
        mesh.position.set(ox+pose.x,oy+pose.y);
        mesh.rotation=pose.angle;
        mesh.scale.y=pose.pitch;
        mesh.tint=lerpColor(0xffffff,0x635141,pose.shade);
        mesh.alpha=pose.alpha;
      }
      if (anim.fallback) {
        anim.fallback.alpha=clamp(1.25-age*1.7,0,1);
        anim.fallback.y=age*age*anim.displayHeight*.36;
      }
      if (anim.source?.severity) {
        burn(this.fx.draw,x,anim.fireY,anim.displayWidth,anim.displayHeight,
          this.elapsedTime,anim.source.id,anim.source.severity,
          anim.source.extinguished===undefined ? age : this.elapsedTime-anim.source.extinguished,
          this.elapsedTime-(anim.source.ignition??-3));
      }
      const radius=Math.max(25,size*23);
      dustWave(this.fx.draw,x,y,radius*.86,age/1.42,seed,.94);
      dustWave(this.fx.draw,x,y+size*9,radius*1.08,(age-.31)/2.23,seed+11);
      if (size>=2 && age>=.23 && age<1.42) {
        // Mortar powder at the foot of the nearest wall, in front of the rubble.
        const t=(age-.23)/1.19;
        for(let k=-3;k<=3;k++) {
          const w=radius*(.28+t*.81+.1*Math.cos(k*7+seed));
          const sx=x+k*radius*.29*(.62+t);
          const sy=y+radius*(.68-.12*Math.abs(k)-t*.32);
          billow(this.fx.draw,Math.abs(k)%2,t,sx,sy,w*1.27,w,
            .86*Math.sin(Math.sqrt(t)*Math.PI),0xd6ba94,k*.4+t*.35);
        }
      }
      if(size>=3 && age<1.45) {
        dustWave(this.fx.draw,x,y-anim.displayHeight*.32+age*age*42,
          radius*.64,(age-.19)/1.26,seed+27,.74);
      }
    }
  }

  private burstBuildingCollapseDebris(anim: CollapsingBuildingAnim): void {
    const {size,screenX:x,screenY:y,displayHeight:h}=anim;
    const count = 12+size*7;
    for(let i=0;i<count;i++) {
      const ox=(Math.random()-.5)*size*33;
      const z=Math.random()*h*.46;
      const groundY=y+(Math.random()-.31)*size*12;
      const vx=ox*.76+(Math.random()-.5)*109;
      const roll=Math.random();
      const timber=roll<.24;
      const ember=roll>.78;
      const r=(1.4+Math.random()*3.3)*(ember?.46:1);
      this.spawnParticle({
        x:x+ox,y:groundY-z,vx,vy:-25-Math.random()*(ember?134:76),
        age:0,maxAge:ember?.63+Math.random()*.65:1.33+Math.random()*.9,
        sizeStart:r,sizeEnd:r*(ember?.12:.85),
        alphaStart:1,kind:ember?'ember':timber?'timber':'stone',
        color:ember?0xff9826:anim.arch==='middle_east'?0xe7c390:0xffffff,
        gravity:ember?139:470,groundY,bounce:timber?.21:.31,
        rot:Math.random()*Math.PI,vRot:(Math.random()-.5)*15,
        aspect:timber?2.2+Math.random()*1.34:1+Math.random()*.46
      });
    }
  }

  private spawnPersistentRubble(anim: Pick<CollapsingBuildingAnim,
    'buildingType'|'size'|'arch'|'screenX'|'screenY'|'tileX'|'tileY'>): void {
    // Cap persistent rubble count for long matches
    while (this.persistentRubbles.length >= MAX_PERSISTENT_RUBBLE) {
      const oldest = this.persistentRubbles.shift()!;
      oldest.container.parent?.removeChild(oldest.container);
      oldest.container.destroy({ children: true });
    }

    const kind = resolveRubbleKind(anim.buildingType, anim.size);
    const tex = this.spriteRig.getRubbleTexture(kind);

    const container = new Container();
    container.position.set(anim.screenX, anim.screenY);
    container.zIndex = getIsoDepth(anim.tileX, anim.tileY, -0.45);
    container.alpha = 0;

    if (tex) {
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.58);
      const targetW = Math.max(65,anim.size*HALF_TILE_W*(kind==='castle'?1.51:1.72));
      const scale = targetW / Math.max(1, tex.width);
      sp.scale.set(scale, scale);
      container.addChild(sp);
    } else {
      const fallback = this.spriteRig.createFallbackRubbleGraphic(kind, anim.size, anim.arch);
      container.addChild(fallback);
    }

    // Rendered in farmContainer (ground layer underneath walking soldiers!)
    this.farmContainer.addChild(container);

    this.persistentRubbles.push({
      container,
      tileX: anim.tileX,
      tileY: anim.tileY,
      screenX: anim.screenX,
      screenY: anim.screenY,
      size: anim.size,
      age: 0,
      maxAge: 45.0,
      smokeTimer: 0.25 + Math.random() * 0.3,
    });
  }

  private updatePersistentRubble(engine: IGameEngine, dt: number, cull: WorldRect): void {
    const humanId = engine.humanPlayerId;

    for (let i = this.persistentRubbles.length - 1; i >= 0; i--) {
      const r = this.persistentRubbles[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.container.parent?.removeChild(r.container);
        r.container.destroy({ children: true });
        this.persistentRubbles.splice(i, 1);
        continue;
      }

      if (r.age < .42) {
        r.container.alpha = clamp(r.age/.42,0,1);
      } else if (r.age > r.maxAge - 5.0) {
        r.container.alpha = clamp((r.maxAge - r.age) / 5.0, 0, 1);
      } else {
        r.container.alpha = 1;
      }

      // Gently rising smoldering smoke wisps from the ruins (tapering off over time)
      const inView =
        r.screenX >= cull.minX &&
        r.screenX <= cull.maxX &&
        r.screenY >= cull.minY &&
        r.screenY <= cull.maxY;

      if (
        inView &&
        r.age < r.maxAge - 4.0 &&
        this.particles.length < MAX_PARTICLES * 0.8 &&
        this.getFogAt(engine, humanId, r.tileX, r.tileY) === 2
      ) {
        if (r.age<11 && r.size>1) {
          const heat = Math.min(1,r.age/.64)*(1-r.age/11);
          for(let j=0;j<3;j++) {
            const k = j*2.4 + r.tileX;
            const x = r.screenX+Math.cos(k)*r.size*13;
            const y = r.screenY+Math.sin(k)*r.size*6;
            this.fx.draw('light',80,x,y,38,26,heat*(.52+.14*Math.sin(this.elapsedTime*15+k)),0xff530e);
            if (j!==1) flame(this.fx.draw,x,y,8+heat*15,this.elapsedTime+j,heat*.86);
          }
        }
        r.smokeTimer -= dt;
        if (r.smokeTimer <= 0) {
          const decayFactor = clamp(r.age / 30, 0, 1);
          r.smokeTimer = 0.45 + decayFactor * 0.85 + Math.random() * 0.45;
          const spread = Math.max(12, r.size * 18);
          this.spawnParticle({
            x: r.screenX + (Math.random() - 0.5) * spread,
            y: r.screenY - 4 + (Math.random() - 0.5) * (spread * 0.4),
            vx: 5 + Math.random() * 8,
            vy: -16 - Math.random() * 14,
            age: 0,
            maxAge: 1.4 + Math.random() * 0.9,
            sizeStart: 3.5 + Math.random() * 2.0,
            sizeEnd: 12 + Math.random() * 6,
            color: Math.random() > 0.45 ? 0x45403b : 0x625b54,
            alphaStart: 0.34 * (1 - decayFactor * 0.55),
            kind: 'smoke',
          });
        }
      }
    }
  }

  // ============================================================================
  // Bombard Cannon, Musket, Ram & Melee Clash Warfare VFX
  // ============================================================================

  private workContact(p:ActorPose,pos:Vec2) {
    if (this.particles.length>MAX_PARTICLES*.82)return;
    const a=p.facing+Math.PI/4;
    const crop=p.job==='food'||p.job==='farm';
    const chips=p.job==='wood'||p.job==='build'||p.job==='repair';
    const x=pos.x+Math.cos(a)*(crop?25:30);
    const y=pos.y+Math.sin(a)*(crop?12.5:15)-(crop?3:11);
    if (p.job==='build'||p.job==='repair') {
      this.spawnParticle({kind:'dust',x,y,vx:8,vy:-16,age:0,maxAge:.52,
        sizeStart:2.6,sizeEnd:9,alphaStart:.58,color:0xe1c595,drag:1.25});
    }
    for(let i=0;i<5;i++){
      this.spawnParticle({
        x,y, vx:(Math.random()-.5)*52, vy:-12-Math.random()*39,
        age:0,maxAge:.19+Math.random()*.27,sizeStart:.75+Math.random()*1.45,sizeEnd:.18,
        color:crop?(i%2?0xe2b240:0xfbea92):chips?(i%2?0xffcb83:0xb97543):i%2?0xffc056:0xfff8e1,
        rot:Math.random()*Math.PI,vRot:(Math.random()-.5)*17,aspect:crop?1.24:1.6,
        alphaStart:.91,kind:crop||chips?'timber':'spark',drag:1.7,gravity:106
      });
    }
  }

  private triggerCannonBlast(eff: VisualEffectEvent, pos: Vec2): void {
    const dir = getScreenFacingVector(eff.angle ?? 0);
    const screenAngle = Math.atan2(dir.y, dir.x);
    const isTower = eff.entityType === 'bombard_tower';
    const a=(eff.angle??0)+Math.PI/4;
    const mx = pos.x + (isTower?dir.x*22:34*Math.cos(a));
    const my = pos.y + (isTower?-92+dir.y*8:17*Math.sin(a)-21.67);

    this.addCameraShake(1.75);

    // Bright golden spark spray shooting out of the cannon barrel
    for (let i = 0; i < 12; i++) {
      const spread = (Math.random() - 0.5) * 0.64;
      const a = screenAngle + spread;
      const speed = 155 + Math.random() * 175;
      this.spawnParticle({
        x: mx,
        y: my,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        age: 0,
        maxAge: 0.18 + Math.random() * 0.2,
        sizeStart: 2.4,
        sizeEnd: 0.5,
        color: Math.random() > 0.4 ? 0xffe478 : 0xff9a28,
        alphaStart: 0.98,
        kind: 'spark',
        drag: 4.2,
        gravity: 110,
      });
    }

    this.combatVfxs.push({
      type: 'cannon_blast',
      seed: eff.id,
      x: mx,
      y: my,
      screenAngle,
      size: eff.size ?? 1.0,
      age: 0,
      duration: 2.25,
      flipSign: 1,
    });
  }

  private triggerMusketFlash(eff: VisualEffectEvent, pos: Vec2): void {
    const dir = getScreenFacingVector(eff.angle ?? 0);
    const screenAngle = Math.atan2(dir.y, dir.x);
    const a=(eff.angle??0)+Math.PI/4;
    const mx = pos.x + Math.cos(a)*29;
    const my = pos.y - 35 + Math.sin(a)*14.5;

    // Compact muzzle spark snap
    for (let i = 0; i < 4; i++) {
      const a = screenAngle + (Math.random() - 0.5) * 0.48;
      const speed = 130 + Math.random() * 110;
      this.spawnParticle({
        x: mx,
        y: my,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        age: 0,
        maxAge: 0.14 + Math.random() * 0.1,
        sizeStart: 1.8,
        sizeEnd: 0.4,
        color: 0xfff0a0,
        alphaStart: 0.96,
        kind: 'spark',
        drag: 5.0,
      });
    }

    this.combatVfxs.push({
      type: 'musket_flash',
      seed: eff.id,
      x: mx,
      y: my,
      screenAngle,
      size: eff.size ?? 1.0,
      age: 0,
      duration: 1.16,
      flipSign: 1,
    });
  }

  private triggerCannonImpact(eff: VisualEffectEvent, pos: Vec2): void {
    const impactSize = eff.size ?? 1.0;
    const stone = eff.entityType==='boulder';

    this.addCameraShake(impactSize >= 1.5 ? 3.6 : 2.4);

    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (42 + Math.random() * 96) * (0.85 + impactSize * 0.25);
      const stoneCol = Math.random() > .45 ? 0xd4ccbe : 0xfff9ed;
      this.spawnParticle({
        x: pos.x + (Math.random() - 0.5) * 14,
        y: pos.y - 8 - Math.random() * 10,
        vx: Math.cos(a) * spd,
        vy: -67 - Math.random() * 106,
        age: 0,
        maxAge: 0.95 + Math.random() * 0.6,
        sizeStart: 1.5 + Math.random() * 3,
        sizeEnd: 1 + Math.random() * 2,
        color: stoneCol,
        alphaStart: 0.96,
        kind: 'stone',
        gravity: 470,
        groundY: pos.y + (Math.random() - 0.3) * 18,
        bounce: 0.36,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 18,
        aspect: 1.1 + Math.random() * 0.65,
      });
    }

    for (let i = 0; i < (stone ? 0 : 8); i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 130;
      this.spawnParticle({
        x: pos.x + (Math.random() - 0.5) * 10,
        y: pos.y - 10,
        vx: Math.cos(a) * spd,
        vy: -95 - Math.random() * 140,
        age: 0,
        maxAge: 0.55 + Math.random() * 0.45,
        sizeStart: 1.5 + Math.random() * 1.2,
        sizeEnd: 0.5,
        color: Math.random() > 0.45 ? 0xff7a18 : 0xffe05a,
        alphaStart: 0.98,
        kind: 'ember',
        gravity: 210,
        groundY: pos.y + 8,
        bounce: 0.25,
      });
    }

    // Thick rolling impact dust & dark smoke
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 30 + Math.random() * 55;
      this.spawnParticle({
        x: pos.x + Math.cos(a) * 6,
        y: pos.y - 8 + Math.sin(a) * 4,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.4 - 22 - Math.random() * 24,
        age: 0,
        maxAge: 0.85 + Math.random() * 0.55,
        sizeStart: 7 + impactSize * 3,
        sizeEnd: 22 + impactSize * 8,
        color: stone ? 0xcfb694 : Math.random() > 0.4 ? 0x4b443e : 0x7c7469,
        alphaStart: 0.68,
        kind: 'smoke',
        drag: 2.1,
      });
    }

    if (!stone) this.scorchDecals.push({
      x:pos.x,y:pos.y,radius:clamp(20+impactSize*12,22,46),
      age:0,maxAge:12,seed:eff.id,
    });
    if (this.scorchDecals.length>MAX_SCORCH_DECALS) this.scorchDecals.shift();

    this.combatVfxs.push({
      type: 'cannon_impact',
      stone,
      x: pos.x,
      y: pos.y,
      screenAngle: 0,
      size: impactSize,
      age: 0,
      duration: 1.36,
      flipSign: 1,
    });
  }

  private triggerRamSmash(eff: VisualEffectEvent, pos: Vec2): void {
    const dir = getScreenFacingVector(eff.angle ?? 0);
    const screenAngle = Math.atan2(dir.y, dir.x);

    this.addCameraShake(2.8);

    // 10 flying oak splinters with gravity & bounce
    for (let i = 0; i < 10; i++) {
      const a = screenAngle + (Math.random() - 0.5) * 2.2;
      const spd = 65 + Math.random() * 105;
      this.spawnParticle({
        x: pos.x + (Math.random() - 0.5) * 10,
        y: pos.y - 14 + (Math.random() - 0.5) * 8,
        vx: Math.cos(a) * spd,
        vy: -95 - Math.random() * 120,
        age: 0,
        maxAge: 0.8 + Math.random() * 0.45,
        sizeStart: 3.0 + Math.random() * 1.8,
        sizeEnd: 2.2,
        color: Math.random() > 0.45 ? 0x8c5b2e : 0x623d1c,
        alphaStart: 0.95,
        kind: 'timber',
        gravity: 440,
        groundY: pos.y + (Math.random() - 0.3) * 14,
        bounce: 0.32,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 22,
        aspect: 3.0 + Math.random() * 1.2,
      });
    }

    // Impact dust burst
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.random() * 0.35;
      const spd = 30 + Math.random() * 48;
      this.spawnParticle({
        x: pos.x,
        y: pos.y - 6,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.45 - 12 - Math.random() * 14,
        age: 0,
        maxAge: 0.65 + Math.random() * 0.35,
        sizeStart: 5.5,
        sizeEnd: 16,
        color: Math.random() > 0.45 ? 0xc2ad8c : 0x99876d,
        alphaStart: 0.58,
        kind: 'dust',
        drag: 2.6,
      });
    }

    this.combatVfxs.push({
      type: 'ram_smash',
      x: pos.x,
      y: pos.y - 12,
      screenAngle,
      size: eff.size ?? 1.0,
      age: 0,
      duration: 0.36,
      flipSign: 1,
    });
  }

  private triggerMeleeSlash(eff: VisualEffectEvent, pos: Vec2): void {
    const dir = getScreenFacingVector(eff.angle ?? 0);
    const screenAngle = Math.atan2(dir.y, dir.x);
    const sx = pos.x + dir.x * 6;
    const sy = pos.y - 20 + dir.y * 3;

    // Metallic steel-clash spark shower!
    const sparkCount = 6;
    for (let i = 0; i < sparkCount; i++) {
      const a = screenAngle + (Math.random() - 0.5) * 2.5;
      const spd = 85 + Math.random() * 125;
      this.spawnParticle({
        x: sx,
        y: sy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 35 - Math.random() * 35,
        age: 0,
        maxAge: 0.16 + Math.random() * 0.14,
        sizeStart: 2.0,
        sizeEnd: 0.4,
        color: i % 2 === 0 ? 0xfff8cc : 0xffd058,
        alphaStart: 0.98,
        kind: 'spark',
        gravity: 260,
        drag: 2.8,
      });
    }

    this.combatVfxs.push({
      type: 'melee_slash',
      x: sx,
      y: sy,
      screenAngle,
      size: eff.size ?? 1.0,
      age: 0,
      duration: 0.22,
      flipSign: Math.random() < 0.5 ? 1 : -1,
    });
  }

  private updateAndRenderScorchDecals(dt: number, cull: WorldRect): void {
    for (let i = this.scorchDecals.length - 1; i >= 0; i--) {
      const sc = this.scorchDecals[i];
      sc.age += dt;
      if (sc.age >= sc.maxAge) {
        this.scorchDecals.splice(i, 1);
        continue;
      }
      if (sc.x < cull.minX || sc.x > cull.maxX || sc.y < cull.minY || sc.y > cull.maxY) {
        continue;
      }

      const fade = sc.age > sc.maxAge - 3.0 ? clamp((sc.maxAge - sc.age) / 3.0, 0, 1) : 1.0;
      const rx = sc.radius;
      const ry = rx * 0.5;

      this.fx.draw('ground',82,sc.x,sc.y,rx*2.75,ry*2.75,.79*fade,0xffffff,.18*Math.sin(sc.seed));
      this.fx.draw('ground',80,sc.x,sc.y,rx*2,ry*2,.72*(1-sc.age/1.6),0xff7817);
    }
  }

  private updateAndRenderCombatVfxs(dt: number, cull: WorldRect): void {
    const pg = this.particleGraphics;
    for (let i = this.combatVfxs.length - 1; i >= 0; i--) {
      const vfx = this.combatVfxs[i];
      const age = vfx.age;
      vfx.age += dt;
      if (vfx.age >= vfx.duration) {
        this.combatVfxs.splice(i, 1);
        continue;
      }

      if (
        vfx.x < cull.minX - 80 ||
        vfx.x > cull.maxX + 80 ||
        vfx.y < cull.minY - 80 ||
        vfx.y > cull.maxY + 80
      ) {
        continue;
      }

      const t = clamp(vfx.age / vfx.duration, 0, 1);
      const fade = 1 - t;

      switch (vfx.type) {
        case 'cannon_blast':
        case 'musket_flash':
          muzzle(this.fx.draw,vfx.x,vfx.y,vfx.screenAngle,age,vfx.size,
            vfx.type==='musket_flash',vfx.seed ?? 0);
          break;
        case 'cannon_impact':
          impact(this.fx.draw,vfx.x,vfx.y,age,vfx.size,vfx.stone);
          break;
        case 'ram_smash':
          dustWave(this.fx.draw,vfx.x,vfx.y-6,32,t,vfx.x,.71);
          break;
        case 'melee_slash': {
          // Keep the blade trail narrow so the weapon stays visible.
          const sweepSpan = 1.48;
          const dirSign = vfx.flipSign;
          const headFrac = clamp(t * 2.15, 0, 1);
          const tailFrac = clamp((t - 0.16) / 0.84, 0, 1);
          if (headFrac <= tailFrac + 0.02) break;

          const startAng = vfx.screenAngle - dirSign * sweepSpan * 0.5;
          const aTail = startAng + dirSign * sweepSpan * tailFrac;
          const aHead = startAng + dirSign * sweepSpan * headFrac;

          const arcScale = Math.max(0.75, vfx.size || 1);
          const outerR = 20 * arcScale * (0.88 + t * 0.24);
          const maxThick = (arcScale > 1.25 ? 4.8 : 3.4) * (1 - t * .45);
          const segs = 8;

          const outerPts: number[] = [];
          const innerPts: number[] = [];
          const corePts: number[] = [];
          const coreInnerPts: number[] = [];

          for (let s = 0; s <= segs; s++) {
            const u = s / segs; // 0 = tail tip, 1 = leading blade tip
            const ang = aTail + (aHead - aTail) * u;
            // Tapered crescent blade profile: razor thin at tail, fullest behind blade tip, pointed at tip
            const profile = Math.sin(Math.pow(u, 0.72) * Math.PI);
            const thick = maxThick * profile;
            const c = Math.cos(ang);
            const sn = Math.sin(ang);

            outerPts.push(vfx.x + c * outerR, vfx.y + sn * outerR * 0.74);
            innerPts.unshift(vfx.x + c * (outerR - thick), vfx.y + sn * (outerR - thick) * 0.74);

            const coreOuter = outerR - thick * 0.12;
            const coreInner = outerR - thick * 0.58;
            corePts.push(vfx.x + c * coreOuter, vfx.y + sn * coreOuter * 0.74);
            coreInnerPts.unshift(vfx.x + c * coreInner, vfx.y + sn * coreInner * 0.74);
          }

          // Warm golden-steel outer blade ribbon
          pg.poly([...outerPts, ...innerPts]).fill({
            color: 0xffdf85,
            alpha: fade * 0.31,
          });
          // Razor gleaming silver-white steel edge
          pg.poly([...corePts, ...coreInnerPts]).fill({
            color: 0xf4f9ff,
            alpha: fade * 0.96,
          });
          // Specular steel glint at the leading edge tip
          const tipX = vfx.x + Math.cos(aHead) * outerR;
          const tipY = vfx.y + Math.sin(aHead) * outerR * 0.74;
          this.fx.draw('light',81,tipX,tipY,15,7,fade,0xffedc1,aHead+Math.PI/2);
          break;
        }
      }
    }
  }

  // ============================================================================
  // Fallen Soldier Corpses (82° Topple, 12s Battlefield Rest, Cap 80)
  // ============================================================================

  private spawnUnitCorpse(engine: IGameEngine, eff: VisualEffectEvent, pos: Vec2): void {
    // Cap active corpses at 80 for silky 60 FPS in massive 200-unit battles!
    while (this.unitCorpses.length >= MAX_CORPSES) {
      const oldest = this.unitCorpses.shift()!;
      oldest.container.parent?.removeChild(oldest.container);
      oldest.container.destroy({ children: true });
    }

    const unitType: UnitTypeId =
      eff.entityType && eff.entityType in UNITS
        ? (eff.entityType as UnitTypeId)
        : 'militia';
    const facing = eff.angle ?? 0;
    const teamColor =
      eff.ownerId !== undefined ? this.getPlayerColor(engine, eff.ownerId) : 0x718096;

    const texRes = this.spriteRig.getUnitTexture(unitType, 'idle', 0, facing);
    const entry = texRes.entry;

    const container = new Container();
    container.position.set(pos.x, pos.y);
    container.zIndex = getIsoDepth(eff.x, eff.y, 0.15);

    const shadow = new Graphics();
    const rxS = Math.max(10, entry.shadowScale * 22);
    shadow.ellipse(0, 2, rxS, rxS * 0.48).fill({ color: 0x0b0807, alpha: 0.34 });

    let visual: Sprite | Graphics;
    let baseScaleX = 1;
    let baseScaleY = 1;
    const signX = texRes.flipX ? -1 : 1;

    const mounted = entry.proceduralStyle === 'cavalry';
    const ownerPlayer = eff.ownerId !== undefined ? engine.players[eff.ownerId] : undefined;
    const civ = ownerPlayer?.civ ?? 'britons';
    const armorTier = Math.min(2, Math.floor((getVisualArmorTier(ownerPlayer, unitType) + 1) / 2));
    const weaponTier = Math.min(2, Math.floor((getVisualWeaponTier(ownerPlayer, unitType) + 1) / 2));
    const isTownsfolkCorpse = eff.townsfolk !== undefined;
    const corpseScale = eff.scale ?? 1;
    let actor: UnitCorpseAnim['actor'] = null;
    if (mounted || entry.proceduralStyle === 'humanoid') {
      actor = {
        pose: {
          type: unitType,
          state: 'die',
          facing: quantizeFacing(facing),
          team: isTownsfolkCorpse ? 0 : teamColor,
          civ,
          townsfolk: eff.townsfolk,
          armorTier: isTownsfolkCorpse ? 0 : armorTier,
          weaponTier: isTownsfolkCorpse ? 0 : weaponTier,
          variant: 0,
          job: null,
          cargo: null,
          phase: 0,
        },
        mounted,
        scale:
          (mounted ? Math.min(1.22, entry.displayHeight / 58) : Math.min(1.14, entry.displayHeight / 45)) *
          corpseScale,
      };
      visual = new Sprite();
    } else if (texRes.texture) {
      const sp = new Sprite(texRes.texture);
      sp.anchor.set(entry.anchorX, entry.anchorY);
      const baseScale = entry.displayHeight / Math.max(1, texRes.texture.height);
      baseScaleX = signX * baseScale;
      baseScaleY = baseScale;
      sp.scale.set(baseScaleX, baseScaleY);
      visual = sp;
    } else {
      const g = this.spriteRig.createFallbackUnitGraphic(unitType, teamColor);
      baseScaleX = signX;
      baseScaleY = 1;
      g.scale.set(baseScaleX, baseScaleY);
      visual = g;
    }

    container.addChild(shadow, visual);
    this.entityContainer.addChild(container);

    const fallSign = texRes.flipX ? -1 : 1;
    this.unitCorpses.push({
      actor,
      container,
      shadow,
      visual,
      tileX: eff.x,
      tileY: eff.y,
      screenX: pos.x,
      screenY: pos.y,
      baseScaleX,
      baseScaleY,
      fallSign,
      age: 0,
      settledOnGround: false,
    });

    // Crimson impact puff & warm ground dust cloud on death!
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 24 + Math.random() * 44;
      this.spawnParticle({
        x: pos.x + (Math.random() - 0.5) * 6,
        y: pos.y - 16 + (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * spd,
        vy: -24 - Math.random() * 42,
        age: 0,
        maxAge: 0.42 + Math.random() * 0.22,
        sizeStart: 3.0 + Math.random() * 1.4,
        sizeEnd: 1.0,
        color: i % 2 === 0 ? 0xb51b1b : 0x821212,
        alphaStart: 0.88,
        kind: 'dust',
        gravity: 230,
        groundY: pos.y + 3,
      });
    }
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.random() * 0.5;
      const spd = 18 + Math.random() * 32;
      this.spawnParticle({
        x: pos.x + fallSign * 6,
        y: pos.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.45 - 8 - Math.random() * 10,
        age: 0,
        maxAge: 0.55 + Math.random() * 0.3,
        sizeStart: 4.5,
        sizeEnd: 12,
        color: 0xb59f7e,
        alphaStart: 0.45,
        kind: 'dust',
        drag: 2.5,
      });
    }
  }

  private updateUnitCorpses(dt: number, cull: WorldRect): void {
    const FALL_DUR = 0.52;
    const REST_END = FALL_DUR + 12.0; // rests 12 seconds on the battlefield
    const FADE_DUR = 2.0;
    const TOTAL_DUR = REST_END + FADE_DUR;

    for (let i = this.unitCorpses.length - 1; i >= 0; i--) {
      const c = this.unitCorpses[i];
      c.age += dt;
      if (c.age >= TOTAL_DUR) {
        c.container.parent?.removeChild(c.container);
        c.container.destroy({ children: true });
        this.unitCorpses.splice(i, 1);
        continue;
      }

      if (c.actor && c.visual instanceof Sprite) {
        const f = Math.min(1, c.age / FALL_DUR);
        const tex = c.visual.texture;
        const needApply =
          !c.settledOnGround ||
          tex === Texture.EMPTY ||
          tex.destroyed ||
          tex.source?.destroyed;
        if (needApply) {
          c.actor.pose.phase = Math.round(f * 4) / 4;
          this.actors.apply(c.visual, c.actor.pose, c.actor.mounted, c.actor.scale);
          c.visual.tint = lerpColor(0xffffff, 0x918474, f);
        } else {
          this.actors.touch(c.visual);
        }
        c.container.alpha = c.age <= REST_END ? 1 - f * .12 : .88 * Math.max(0, 1 - (c.age-REST_END)/FADE_DUR);
        if (f === 1 && !c.settledOnGround) {
          c.settledOnGround = true;
          c.container.parent?.removeChild(c.container);
          c.container.zIndex = getIsoDepth(c.tileX, c.tileY, .25);
          this.farmContainer.addChild(c.container);
        }
      } else if (c.age <= FALL_DUR) {
        const p = clamp(c.age / FALL_DUR, 0, 1);
        const ease = p * p;
        c.visual.rotation = c.fallSign * ease * FALL_ANGLE_RAD;
        c.visual.position.set(c.fallSign * ease * 5, ease * 4.5);
        c.visual.scale.set(c.baseScaleX, c.baseScaleY * (1 - ease * 0.14));
        c.visual.tint = lerpColor(0xffffff, 0xb2a89e, ease);
        c.container.alpha = 1 - ease * 0.08;
      } else {
        if (!c.settledOnGround) {
          c.settledOnGround = true;
          c.visual.rotation = c.fallSign * FALL_ANGLE_RAD;
          c.visual.position.set(c.fallSign * 5, 4.5);
          c.visual.scale.set(c.baseScaleX, c.baseScaleY * 0.86);
          c.visual.tint = 0xb2a89e;
          // Subtle crimson pool under settled corpse & move into ground layer so marching troops walk cleanly over!
          c.shadow.ellipse(c.fallSign * 14, 2, 12, 5.5).fill({ color: 0x5c1111, alpha: 0.42 });
          c.container.parent?.removeChild(c.container);
          c.container.zIndex = getIsoDepth(c.tileX, c.tileY, 0.25);
          this.farmContainer.addChild(c.container);
        }

        if (c.age > REST_END) {
          const fadeOut = clamp(1 - (c.age - REST_END) / FADE_DUR, 0, 1);
          c.container.alpha = 0.92 * fadeOut;
        } else {
          c.container.alpha = 0.92;
        }
      }

      c.container.visible =
        c.screenX >= cull.minX - 60 &&
        c.screenX <= cull.maxX + 60 &&
        c.screenY >= cull.minY - 60 &&
        c.screenY <= cull.maxY + 60;
    }
  }

  private renderLocalEffects(terrain: TerrainRenderer, dt: number): void {
    for (let i = this.localEffects.length - 1; i >= 0; i--) {
      const eff = this.localEffects[i];
      eff.age += dt;
      if (eff.age >= eff.duration) {
        this.localEffects.splice(i, 1);
        continue;
      }
      const t = clamp(eff.age / eff.duration, 0, 1);
      const pos = tileToScreen(
        eff.tileX,
        eff.tileY,
        terrain.getElevationAt(eff.tileX, eff.tileY)
      );

      if (eff.type === 'ping') {
        this.drawPingRing(pos.x, pos.y, t, eff.color);
      } else {
        this.drawEffectPrimitive(eff.type, pos.x, pos.y, t, eff.color);
      }
    }
  }

  private drawEffectPrimitive(
    type: VisualEffectEvent['type'],
    x: number,
    y: number,
    t: number,
    color: number
  ): void {
    const gd = this.groundDecalGraphics;
    const pg = this.particleGraphics;
    const fade = 1 - t;

    switch (type) {
      case 'move_marker': {
        // Classic AoE2 inward-converging green diamond/chevron arrows on ground
        const spread = (1 - t) * 20 + 3;
        const alpha = Math.sin(t * Math.PI) * 0.95;
        gd.ellipse(x, y, spread * 0.85, spread * 0.42)
          .stroke({ width: 1.8, color: 0x62f556, alpha: alpha * 0.72 });

        // 4 inward-pointing arrowheads along N/S/E/W
        const s = 5;
        // East chevron pointing left
        gd.moveTo(x + spread + s, y - s * 0.5)
          .lineTo(x + spread, y)
          .lineTo(x + spread + s, y + s * 0.5)
          // West chevron pointing right
          .moveTo(x - spread - s, y - s * 0.5)
          .lineTo(x - spread, y)
          .lineTo(x - spread - s, y + s * 0.5)
          // North chevron pointing down
          .moveTo(x - s * 0.7, y - spread * 0.5 - s * 0.45)
          .lineTo(x, y - spread * 0.5)
          .lineTo(x + s * 0.7, y - spread * 0.5 - s * 0.45)
          // South chevron pointing up
          .moveTo(x - s * 0.7, y + spread * 0.5 + s * 0.45)
          .lineTo(x, y + spread * 0.5)
          .lineTo(x + s * 0.7, y + spread * 0.5 + s * 0.45)
          .stroke({ width: 2.2, color: 0x7bff6b, alpha, cap: 'round' });
        break;
      }

      case 'attack_marker': {
        // Pulsing crimson contracting target ring & cross
        const r = (1 - t * 0.55) * 24;
        const alpha = Math.sin(t * Math.PI) * 0.96;
        gd.ellipse(x, y, r, r * 0.5)
          .stroke({ width: 2.3, color: 0xff4646, alpha });
        gd.ellipse(x, y, r * 0.45, r * 0.225)
          .stroke({ width: 1.5, color: 0xffa6a6, alpha: alpha * 0.85 });
        break;
      }

      case 'hit_spark': {
        this.fx.draw('light',80,x,y-20,32,26,fade*.76,0xffa541);
        for (let i=0;i<6;i++) {
          const a=i*2.39+x;
          const r=(1-fade*fade)*(9+i*2.4);
          this.fx.draw('light',81,x+Math.cos(a)*r,y-20+Math.sin(a)*r+t*t*9,
            18*fade+2,4,fade,0xffe19b,a);
        }
        break;
      }

      case 'blood': {
        for (let i = 0; i < 4; i++) {
          const ang = i * 1.6 + 0.4;
          const dist = 4 + t * 12;
          pg.circle(
            x + Math.cos(ang) * dist,
            y - 14 + Math.sin(ang) * dist * 0.5 + t * 10,
            2.2 * fade + 0.5
          ).fill({ color: 0xa61c1c, alpha: fade * 0.85 });
        }
        break;
      }

      case 'explosion': {
        impact(this.fx.draw,x,y,1.36*t,1);
        break;
      }

      case 'dust': {
        dustWave(this.fx.draw,x,y,32,t,x+y,.61);
        break;
      }

      case 'build_complete':
      case 'age_up': {
        const large=type==='age_up';
        const radius=large?92:53;
        const light=Math.sin(t*Math.PI);
        this.fx.draw('light',80,x,y-radius*.43,radius*2,radius*2.15,light*.44,0xffce71);
        if (!large) dustWave(this.fx.draw,x,y,radius,t,x,.5);
        for (let i=0;i<(large?19:9);i++) {
          const a=i*2.4;
          this.fx.draw('light',81,x+Math.cos(a)*radius*.73,y-12-t*radius*(1.2+.46*Math.sin(a)),
            6,17*fade+6,light,0xffdc7c,.14*Math.sin(a));
        }
        break;
      }

      case 'convert_flash': {
        const rx = 14 + t * 34;
        gd.ellipse(x, y, rx, rx * 0.5)
          .fill({ color: 0xc278ff, alpha: fade * 0.22 })
          .stroke({ width: 2.2, color: 0xebb8ff, alpha: fade * 0.92 });
        pg.ellipse(x, y - 22 - t * 24, 14 + t * 10, 6)
          .stroke({ width: 2.0, color: 0xffe484, alpha: fade * 0.85 });
        break;
      }

      case 'heal_spark': {
        const lift = t * 28;
        const cx = x + Math.sin(t * 9) * 5;
        const cy = y - 22 - lift;
        pg.moveTo(cx, cy - 4.5).lineTo(cx, cy + 4.5).stroke({ width: 2.0, color: 0x7eff9b, alpha: fade });
        pg.moveTo(cx - 4.5, cy).lineTo(cx + 4.5, cy).stroke({ width: 2.0, color: 0x7eff9b, alpha: fade });
        pg.circle(cx + 7, cy + 5, 1.8).fill({ color: 0xfff199, alpha: fade * 0.85 });
        break;
      }

      case 'shield_block': {
        this.fx.draw('light', 80, x, y - 22, 26 * fade + 8, 26 * fade + 8, fade * 0.9, 0x9de6ff);
        pg.poly([x, y - 29, x + 6, y - 26, x + 5, y - 19, x, y - 15, x - 5, y - 19, x - 6, y - 26])
          .stroke({ width: 1.8, color: 0xdff8ff, alpha: fade * 0.92 });
        break;
      }

      case 'flank': {
        const rx = 14 + t * 24;
        gd.ellipse(x, y, rx, rx * 0.5)
          .stroke({ width: 2.0, color: 0xffa83a, alpha: fade * 0.8 });
        break;
      }

      case 'cleave': {
        const rx = 18 + t * 34;
        gd.ellipse(x, y, rx, rx * 0.5)
          .stroke({ width: 2.2, color: 0xffe07d, alpha: fade * 0.72 });
        break;
      }

      case 'ability': {
        const rx = 14 + t * 38;
        gd.ellipse(x, y, rx, rx * 0.5)
          .stroke({ width: 2.4, color: 0xffdf72, alpha: fade * 0.88 });
        gd.ellipse(x, y, rx * 0.7, rx * 0.35)
          .stroke({ width: 1.6, color, alpha: fade * 0.72 });
        break;
      }

      case 'veteran_up': {
        const light = Math.sin(t * Math.PI);
        this.fx.draw('light', 80, x, y - 28, 48, 56, light * 0.55, 0xffd857);
        const rx = 10 + t * 32;
        gd.ellipse(x, y, rx, rx * 0.5)
          .stroke({ width: 2.4, color: 0xffe97d, alpha: fade * 0.95 });
        break;
      }

      case 'inspire': {
        const rx = 12 + t * 26;
        gd.ellipse(x, y, rx, rx * 0.5)
          .stroke({ width: 1.6, color: 0xe6b8ff, alpha: fade * 0.65 });
        break;
      }

      case 'kick_impact': {
        this.fx.draw('light', 80, x, y - 30, 30 + t * 74, 30 + t * 74, fade * fade * 0.95, 0xffe2a0);
        for (const [grow, wide] of [[58, 3], [38, 1.6]]) {
          const rx = 12 + t * grow;
          gd.ellipse(x, y, rx, rx * 0.5).stroke({ width: wide, color: 0xffe3a6, alpha: fade * 0.9 });
        }
        break;
      }

      case 'charge':
      case 'brace': {
        const rx = 14 + t * 26;
        gd.ellipse(x, y, rx, rx * 0.5)
          .stroke({ width: 2.0, color, alpha: fade * 0.75 });
        break;
      }

      case 'cannon_blast':
      case 'musket_flash':
      case 'cannon_impact':
      case 'ram_smash':
      case 'melee_slash':
      case 'building_collapse':
      case 'unit_death':
        // Handled by dedicated multi-stage warfare animation & physics VFX pipelines
        break;

      default: {
        const rx = 10 + t * 24;
        gd.ellipse(x, y, rx, rx * 0.5).stroke({ width: 1.8, color, alpha: fade * 0.8 });
        break;
      }
    }
  }

  private drawPingRing(x: number, y: number, t: number, color: number): void {
    const g = this.pingGraphics;
    const fade = 1 - t;
    const r1 = 14 + t * 72;
    const r2 = 8 + ((t + 0.35) % 1) * 58;
    const fade2 = 1 - ((t + 0.35) % 1);

    g.ellipse(x, y, r1, r1 * 0.5)
      .stroke({ width: 3.2, color, alpha: fade * 0.95 });
    g.ellipse(x, y, r2, r2 * 0.5)
      .stroke({ width: 2.0, color: 0xffffff, alpha: fade2 * 0.72 });
    g.circle(x, y, 4.5 * fade + 1.5).fill({ color, alpha: fade });
  }

  private updateFloatingText(
    id: number,
    label: string,
    x: number,
    y: number,
    alpha: number,
    color: number
  ): void {
    let entry = this.effectTexts.get(id);
    if (!entry) {
      if (this.effectTexts.size >= MAX_FLOATING_TEXTS) return;
      // Prefer reusing a pooled Text with identical label+color (zero Canvas/WebGL re-rasterization!)
      let poolIdx = -1;
      for (let i = 0; i < this.textPool.length; i++) {
        if (this.textPool[i].label === label && this.textPool[i].color === color) {
          poolIdx = i;
          break;
        }
      }
      if (poolIdx >= 0) {
        entry = this.textPool.splice(poolIdx, 1)[0];
        entry.txt.visible = true;
      } else if (this.textPool.length > 0) {
        entry = this.textPool.pop()!;
        entry.label = label;
        entry.color = color;
        entry.txt.text = label;
        entry.txt.style.fill = color;
        entry.txt.visible = true;
      } else {
        const txt = new Text({
          text: label,
          style: {
            fontFamily: 'Georgia, "Times New Roman", serif',
            fontSize: 13,
            fontWeight: 'bold',
            fill: color,
            stroke: { color: 0x120d08, width: 3 },
          },
        });
        txt.anchor.set(0.5, 0.5);
        this.floatingTextContainer.addChild(txt);
        entry = { txt, label, color };
      }
      this.effectTexts.set(id, entry);
    }
    entry.txt.position.set(x, y);
    entry.txt.scale.set(1);
    entry.txt.alpha = clamp(alpha, 0, 1);
  }

  // ============================================================================
  // Shared Particle Pool (Fire, Smoke, Embers)
  // ============================================================================

  private spawnParticle(p: Particle): void {
    p.seed = (++this.particleSequence * 0.61803399) % 1;
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles[this.particleOverwriteIdx] = p;
      this.particleOverwriteIdx = (this.particleOverwriteIdx + 1) % MAX_PARTICLES;
      return;
    }
    this.particles.push(p);
  }

  private updateAndRenderParticles(dt: number, cull: WorldRect): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        const last = this.particles.length - 1;
        if (i !== last) this.particles[i] = this.particles[last];
        this.particles.pop();
        continue;
      }

      if (p.gravity !== undefined) {
        p.vy += p.gravity * dt;
      }
      if (p.drag !== undefined) {
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      const seed = p.seed ?? 0;
      if (p.kind==='smoke' || p.kind==='dust') {
        const wind = 13 + 7*Math.sin(this.elapsedTime*1.4+seed*6.28);
        p.vx += (wind - p.vx*.32)*dt;
        p.vy -= (p.kind==='smoke'?17:4)*dt;
      }

      // Ground bounce for physics-simulated stone masonry, timber beams & embers
      if (p.groundY !== undefined && p.y > p.groundY) {
        p.y = p.groundY;
        if (!p.landed && (p.kind==='stone' || p.kind==='timber') && p.vy>55 && this.particles.length < MAX_PARTICLES) {
          p.landed = true;
          this.spawnParticle({ kind:'dust',x:p.x,y:p.y,vx:p.vx*.13,vy:-11,
            maxAge:.54,age:0,sizeStart:2,sizeEnd:p.sizeStart*3,color:0xd5bd95,alphaStart:.57 });
        }
        if (Math.abs(p.vy) > 28) {
          p.vy = -Math.abs(p.vy) * (p.bounce ?? 0.35);
          p.vx *= 0.64;
          if (p.vRot !== undefined) p.vRot *= 0.55;
        } else {
          p.vy = 0;
          p.vx *= 0.78;
          if (p.vRot !== undefined) p.vRot *= 0.45;
        }
      }

      if (p.rot !== undefined && p.vRot !== undefined) {
        p.rot += p.vRot * dt;
      }

      if (p.x < cull.minX || p.x > cull.maxX || p.y < cull.minY || p.y > cull.maxY) {
        continue;
      }

      const t = p.age / p.maxAge;
      const radius = p.sizeStart + (p.sizeEnd - p.sizeStart) * t;
      const alpha =
        p.kind === 'stone' || p.kind === 'timber'
          ? p.alphaStart * (t < 0.75 ? 1 : (1 - t) / 0.25)
          : p.alphaStart * (1 - t);

      const draw = this.fx.draw;
      if (p.kind==='smoke' || p.kind==='dust') {
        const dust = p.kind==='dust';
        const w = radius * (dust ? 3.8 : 3.26);
        billow(draw,seed,t,p.x,p.y,w,w*(dust?.71:1.06),alpha*(1+.29*t),
          p.color,(seed-.5)*(dust?.8:2.1)*(1+t));
      } else if (p.kind==='stone' || p.kind==='timber') {
        const timber = p.kind==='timber';
        const w = radius*2.34*(p.aspect??1);
        const h = radius*(timber?1.52:2.45)*(.84+.16*Math.cos(p.rot??0));
        const z = (p.groundY??p.y)-p.y;
        draw('ground',80,p.x+z*.18,p.y+z,w*1.54,Math.max(3,h),alpha*.56/(1+z*.044),0x21150e);
        const tint = timber ? (seed<.3 ? 0xc2ac99 : 0xfff9ef) : p.color;
        draw('air',(timber?90:84)+Math.floor(seed*6),p.x,p.y,w,h,alpha,tint,p.rot);
      } else {
        const speed = Math.hypot(p.vx,p.vy);
        const length = Math.min(17,radius*4+speed*.028);
        draw('light',80,p.x,p.y,radius*6,radius*5,alpha*.51,p.color);
        draw('light',81,p.x,p.y,length*1.84,Math.max(3,radius*2.55),alpha,
          p.kind==='spark'?0xffefa1:p.color,Math.atan2(p.vy,p.vx));
      }
    }
  }

  // ============================================================================
  // Helpers
  // ============================================================================

  private getFogAt(engine: IGameEngine, playerId: number, x: number, y: number): 0 | 1 | 2 {
    const tx = clamp(Math.floor(x), 0, engine.mapWidth - 1);
    const ty = clamp(Math.floor(y), 0, engine.mapHeight - 1);
    return engine.getTileVisibility(playerId, tx, ty);
  }

  private getBuildingMaxVisibility(
    engine: IGameEngine,
    playerId: number,
    b: BuildingEntity
  ): 0 | 1 | 2 {
    let best: 0 | 1 | 2 = 0;
    const xEnd = Math.min(engine.mapWidth - 1, b.tileX + b.size - 1);
    const yEnd = Math.min(engine.mapHeight - 1, b.tileY + b.sizeY - 1);
    const xStart = Math.max(0, b.tileX);
    const yStart = Math.max(0, b.tileY);

    for (let ty = yStart; ty <= yEnd; ty++) {
      for (let tx = xStart; tx <= xEnd; tx++) {
        const v = engine.getTileVisibility(playerId, tx, ty);
        if (v > best) {
          best = v;
          if (best === 2) return 2;
        }
      }
    }
    return best;
  }

  private getBuildingFootprintQuad(
    terrain: TerrainRenderer,
    b: BuildingEntity
  ): [Vec2, Vec2, Vec2, Vec2] {
    const x0 = b.tileX;
    const y0 = b.tileY;
    const x1 = b.tileX + b.size;
    const y1 = b.tileY + b.sizeY;
    return [
      tileToScreen(x0, y0, terrain.getVertexElevation(x0, y0)),
      tileToScreen(x1, y0, terrain.getVertexElevation(x1, y0)),
      tileToScreen(x1, y1, terrain.getVertexElevation(x1, y1)),
      tileToScreen(x0, y1, terrain.getVertexElevation(x0, y1)),
    ];
  }

  private getPlayerColor(engine: IGameEngine, playerId: number): number {
    const direct = engine.players[playerId];
    const player = direct && direct.id === playerId ? direct : engine.players.find((p) => p.id === playerId);
    if (!player) return 0x9ca3af;
    const col = PLAYER_COLORS[player.colorIndex % PLAYER_COLORS.length];
    return col ? col.num : 0x2b6cb0;
  }

  private getPlayerArch(engine: IGameEngine, playerId: number): ArchStyle {
    const direct = engine.players[playerId];
    const player = direct && direct.id === playerId ? direct : engine.players.find((p) => p.id === playerId);
    if (!player) return 'west_europe';
    return CIVS[player.civ]?.architecture ?? 'west_europe';
  }

  public clearAllNodes(): void {
    this.finds.clear();
    for (const h of this.horses.values()) h.seen = false;
    this.tidyHorses();
    for (const node of this.unitNodes.values()) {
      node.container.parent?.removeChild(node.container);
      node.container.destroy({ children: true });
    }
    this.unitNodes.clear();
    this.castShadows.finish();

    for (const node of this.buildingNodes.values()) {
      node.site?.destroy();
      node.container.parent?.removeChild(node.container);
      node.container.destroy({ children: true });
    }
    this.buildingNodes.clear();

    for (const node of this.resourceNodes.values()) {
      node.container.parent?.removeChild(node.container);
      node.container.destroy({ children: true });
    }
    this.resourceNodes.clear();
    this.attachedResourceIds.clear();
    this.resIndexEngine = null;
    this.resIndexSize = -1;
    this.resIndexVersion = -1;
    this.resStaticChunks.length = 0;
    this.resDynamicList.length = 0;

    for (const entry of this.effectTexts.values()) {
      this.floatingTextContainer.removeChild(entry.txt);
      entry.txt.destroy();
    }
    this.effectTexts.clear();
    for (const entry of this.textPool) {
      this.floatingTextContainer.removeChild(entry.txt);
      entry.txt.destroy();
    }
    this.textPool.length = 0;

    for (const anim of this.collapsingBuildings) {
      this.releaseCollapse(anim);
    }
    this.collapsingBuildings.length = 0;
    this.lostBuildings.length = 0;

    for (const rubble of this.persistentRubbles) {
      rubble.container.parent?.removeChild(rubble.container);
      rubble.container.destroy({ children: true });
    }
    this.persistentRubbles.length = 0;

    for (const corpse of this.unitCorpses) {
      corpse.container.parent?.removeChild(corpse.container);
      corpse.container.destroy({ children: true });
    }
    this.unitCorpses.length = 0;

    this.scorchDecals.length = 0;
    this.combatVfxs.length = 0;
    this.processedEffectIds.clear();
    this.pendingCameraShake = 0;

    this.projectileTrails.clear();
    this.particles.length = 0;
    this.fx.begin();
    this.fx.finish();
    this.elapsedTime = 0;
    this.localEffects.length = 0;

    this.groundDecalGraphics.clear();
    this.unitHpBarGraphics.clear();
    this.projectileGraphics.clear();
    this.particleGraphics.clear();
    this.pingGraphics.clear();
    this.particleOverwriteIdx = 0;
  }

  public destroy(): void {
    this.finds.destroy();
    this.clearAllNodes();
    this.actors.destroy();
    this.fx.destroy();
    this.village.destroy();
    this.workshop.destroy();
    this.courtyards.destroy();
    this.crops.destroy();
    this.farmContainer.destroy({ children: true });
    this.groundOverlayContainer.destroy({ children: true });
    this.entityContainer.destroy({ children: true });
    this.pingContainer.destroy({ children: true });
    this.engine = null;
    this.terrain = null;
  }
}

// Re-export helpers used across renderer modules
export { BUILDINGS, UNITS, shadeColor, ELEV_H };
