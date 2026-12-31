// Main PixiJS v8 Isometric RTS Renderer & Authentic Age of Empires II Input Controller.
// Composes TerrainRenderer, EntityRenderer, FogRenderer, and SpriteRigLibrary with
// smooth camera pan/zoom, marquee drag selection, double-click unit-type selection,
// control groups, smart AoE2 right-click context orders, and live build-placement ghosts.

import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { CameraViewport, IGameEngine, ISoundEngine } from '../core/contracts';
import type { MatchConfig,
  BuildingEntity,
  BuildingTypeId,
  FormationType,
  GameCommand,
  GateOrientation,
  ResourceNodeEntity,
  UnitEntity,
} from '../core/types';
import { BUILDINGS, CIVS, UNITS, canAttackGround } from '../sim/GameData';
import { Sunlight } from './Sunlight';
import { TownArt } from './TownArt';
import { TownLife } from './TownLife';
import { TownScenery } from './TownScenery';
import { setSunBearing } from './HeightField';
import { openPlaceAt, placesOf } from '../town/Places';
import { TOWN_PLAN, isTownMatch, nextSkin, plotOf, skinOffset } from '../town/Town';
import { getUnitVisualSpec } from '../inside/combatProfiles';
import { VillageRoadLayer } from './VillageRoads';
import { SIM_DT } from '../core/types';
import { formationTargets } from '../sim/Formation';
import { computeWallLineTiles, detectGateOrientation } from '../sim/WallPlacement';
import { computeEdgeScrollVector, detectViewportExitEdge } from './EdgeScroll';
import { EntityRenderer, type HitTestResult } from './EntityRenderer';
import { FogRenderer } from './FogRenderer';
import { graphics, Pacer, TIERS, type Tier } from './GraphicsSettings';
import { HALF_TILE_H, screenToTile, tileToScreen } from './IsoMath';
import { Lighting } from './Lighting';
import { Sky } from './Sky';
import { Wildlife } from './Wildlife';
import type {
  GatePlacementInfo,
  IPixiRenderer,
  InteractionMode,
  RendererCallbacks,
  WallDragPreviewInfo,
} from './RendererContract';
import { SpriteRigLibrary, type ArchStyle } from './SpriteRig';
import { TerrainRenderer, type WorldRect } from './TerrainRenderer';

const MIN_ZOOM = 0.28;
/** The Türkiye town is far larger, so the camera may climb higher over it. */
const TOWN_MIN_ZOOM = 0.17;
const MAX_ZOOM = 4.4;
const DEFAULT_ZOOM = 1.12;
const KEY_PAN_SPEED = 780; // screen pixels/sec
const EDGE_PAN_SPEED = 760; // screen pixels/sec
const DRAG_THRESHOLD_PX = 6;
const DOUBLE_CLICK_MS = 340;
const DOUBLE_CLICK_DIST_PX = 14;
const GROUP_DOUBLE_TAP_MS = 360;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function isInteractiveHudTarget(target: EventTarget | null, canvas: HTMLCanvasElement): boolean {
  if (!target || target === canvas || !(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest('button, input, select, textarea, a, .aoe-minimap-canvas, .aoe-cmd-slot')
  );
}

export class PixiRenderer implements IPixiRenderer {
  private app: Application | null = null;
  private host: HTMLElement | null = null;
  private engine: IGameEngine | null = null;
  private sound: ISoundEngine | null = null;
  private callbacks: RendererCallbacks = {};

  private readonly spriteRig = new SpriteRigLibrary();
  private readonly sky = new Sky();
  private readonly terrain = new TerrainRenderer(this.sky);
  private readonly wildlife = new Wildlife();
  private readonly pacer = new Pacer();
  private lighting: Lighting | null = null;
  private tier: Tier = TIERS.high;
  private litSize = '';
  private unwatchSettings: (() => void) | null = null;
  private readonly sun = new Sunlight();
  private readonly glows = new Map<number, number>();
  private readonly roads = new VillageRoadLayer();
  private readonly townArt = new TownArt();
  private readonly scenery: TownScenery;
  private readonly townLife: TownLife;
  private readonly fog = new FogRenderer(this.terrain.noise);
  private readonly entities: EntityRenderer;

  // Scene hierarchy
  private readonly worldContainer = new Container();
  private readonly sceneRoot = new Container();
  /** World-space marks drawn over the finished picture, never lit or fogged. */
  private readonly markContainer = new Container();
  private readonly uiOverlayLayer = new Container();
  private readonly overlayRoot = new Container();
  private readonly buildGhostContainer = new Container();
  private readonly buildGhostGrid = new Graphics();
  private readonly buildGhostSprite = new Sprite();
  private readonly wallGhostSprites: Sprite[] = [];
  private readonly dragBoxGraphics = new Graphics();

  // Camera state
  private camWorldX = 0;
  private camWorldY = 0;
  private zoom = DEFAULT_ZOOM;
  private targetZoom = DEFAULT_ZOOM;
  private followId: number | null = null;
  private workerPick: ((id: number | null) => void) | null = null;
  private zoomAnchorScreenX: number | null = null;
  private zoomAnchorScreenY: number | null = null;
  private zoomAnchorWorldX = 0;
  private zoomAnchorWorldY = 0;
  private shakeIntensity = 0;
  private shakePhase = 0;

  // Selection, formation & interaction mode
  private selectedIds: number[] = [];
  private selectedSet = new Set<number>();
  private formation: FormationType = 'line';
  private mode: InteractionMode = { kind: 'normal' };

  // Control groups (0..9)
  private readonly controlGroups = new Map<number, number[]>();
  private lastGroupRecallKey = -1;
  private lastGroupRecallTime = 0;

  // Pointer & keyboard input state
  private readonly keysDown = new Set<string>();
  private pointerScreenX = 0;
  private pointerScreenY = 0;
  private pointerInside = false;
  private hasPointerPos = false;
  private pointerOverInteractiveHud = false;
  private pointerHudDrag = false;
  private pointerOutEdgeX: -1 | 0 | 1 = 0;
  private pointerOutEdgeY: -1 | 0 | 1 = 0;
  private hoverTileX = 0;
  private hoverTileY = 0;
  private lastNotifiedTileX = -1;
  private lastNotifiedTileY = -1;

  private isLeftDown = false;
  private isDraggingBox = false;
  private deploymentStart: { x:number; y:number } | null = null;
  private readonly deploymentGuide = new Graphics();
  private readonly bombardGuide = new Graphics();
  private dragStartX = 0;
  private dragStartY = 0;

  // Wall drag-line placement & gate orientation state
  private isWallDragging = false;
  private wallDragPointerId: number | null = null;
  private wallDragStartTileX = 0;
  private wallDragStartTileY = 0;
  private wallDragEndTileX = 0;
  private wallDragEndTileY = 0;
  private wallDragPreview: WallDragPreviewInfo | null = null;
  private gateOrientationOverride: GateOrientation | null = null;
  private resolvedGateOrientation: GateOrientation = 'ne_sw';

  private isRightDown = false;
  private chaining = false;
  private rightDownScreenX = 0;
  private rightDownScreenY = 0;
  private rightDownAltKey = false;

  private isPanningDrag = false;
  private panButton = -1;
  private panPointerId: number | null = null;
  private panLastScreenX = 0;
  private panLastScreenY = 0;
  private suppressContextMenu = false;

  // Double-click unit-type selection tracking
  private lastClickTime = 0;
  private lastClickScreenX = 0;
  private lastClickScreenY = 0;
  private lastClickUnitType: string | null = null;

  private zoomInCharge = 0;

  private initialized = false;
  private destroyed = false;

  // Bound DOM listeners for clean teardown
  private boundContextMenu?: (e: MouseEvent) => void;
  private boundWindowContextMenu?: (e: MouseEvent) => void;
  private boundPointerDown?: (e: PointerEvent) => void;
  private boundPointerMove?: (e: PointerEvent) => void;
  private boundPointerUp?: (e: PointerEvent) => void;
  private boundPointerCancel?: (e: PointerEvent) => void;
  private boundPointerLeave?: () => void;
  private boundDocumentMouseLeave?: (e: MouseEvent) => void;
  private boundVisibilityChange?: () => void;
  private boundWheel?: (e: WheelEvent) => void;
  private boundKeyDown?: (e: KeyboardEvent) => void;
  private boundKeyUp?: (e: KeyboardEvent) => void;
  private boundWindowBlur?: () => void;

  constructor() {
    this.entities = new EntityRenderer(this.spriteRig);
    this.scenery = new TownScenery(this.townArt, this.entities.entityContainer, this.sky, this.terrain.noise);
    this.townLife = new TownLife(this.townArt, this.entities.entityContainer, this.scenery.shadows, this.entities.actorFrames);
    this.entities.town = this.scenery;

    this.worldContainer.label = 'worldContainer';
    this.uiOverlayLayer.label = 'uiOverlayLayer';

    this.buildGhostContainer.label = 'buildGhostContainer';
    this.buildGhostGrid.label = 'buildGhostGrid';
    this.buildGhostSprite.label = 'buildGhostSprite';
    this.buildGhostSprite.visible = false;
    this.buildGhostContainer.addChild(this.buildGhostGrid, this.buildGhostSprite);

    this.dragBoxGraphics.label = 'dragBoxGraphics';
    this.uiOverlayLayer.addChild(this.dragBoxGraphics);

    // Exact layered isometric rendering order:
    // terrain -> flat farms -> ground overlays & build ghost -> Y-sorted entities -> fog -> pings
    this.worldContainer.addChild(this.terrain.container);
    this.worldContainer.addChild(this.terrain.meadowContainer);
    this.worldContainer.addChild(this.roads.layer);
    this.worldContainer.addChild(this.scenery.flat);
    this.worldContainer.addChild(this.entities.farmContainer);
    this.worldContainer.addChild(this.sun.ground);
    this.worldContainer.addChild(this.entities.groundOverlayContainer);
    this.worldContainer.addChild(this.buildGhostContainer);
    this.worldContainer.addChild(this.entities.entityContainer);
    this.worldContainer.addChild(this.wildlife.layer);
    this.worldContainer.addChild(this.sun.layer);
    this.worldContainer.addChild(this.fog.container);
    this.sceneRoot.addChild(this.worldContainer);
    this.markContainer.addChild(
      this.entities.behind,
      this.entities.readoutContainer,
      this.entities.pingContainer,
      this.deploymentGuide,
      this.bombardGuide
    );
    this.overlayRoot.addChild(this.markContainer, this.uiOverlayLayer);
  }

  public async init(
    host: HTMLElement,
    engine: IGameEngine,
    sound: ISoundEngine,
    callbacks?: RendererCallbacks,
    onProgress?: (progress: number) => void
  ): Promise<void> {
    if (this.initialized) {
      this.callbacks = callbacks ?? {};
      this.sound = sound;
      this.attachEngine(engine);
      onProgress?.(1);
      return;
    }

    this.host = host;
    this.sound = sound;
    this.callbacks = callbacks ?? {};

    // Initialize PixiJS v8 Application
    const app = new Application();
    await app.init({
      resizeTo: host,
      autoStart: false,
      // Sprites and ground use filtered, oversampled textures. Multisampling
      // the entire framebuffer adds a costly resolve on integrated graphics.
      antialias: false,
      preference: 'webgl',
      backgroundColor: 0x0b0f13,
      resolution: Math.min(window.devicePixelRatio || 1, TIERS[this.pacer.tier].resolution),
      autoDensity: true,
    });

    if (this.destroyed) {
      app.destroy({ removeView: true });
      return;
    }

    this.app = app;
    app.canvas.style.display = 'block';
    app.canvas.style.width = '100%';
    app.canvas.style.height = '100%';
    app.canvas.style.userSelect = 'none';
    app.canvas.style.touchAction = 'none';
    host.appendChild(app.canvas);

    this.lighting = new Lighting(app.renderer, this.terrain.noise);
    this.lighting.shadowWorld.addChild(this.entities.castShadows, this.scenery.shadows);
    this.entities.groundOverlayContainer.addChildAt(this.lighting.shadowOverlay, 0);
    this.entities.fx.onGlow = (x, y, w, h, alpha, tint) => {
      // Light spills across level ground, so pools are wider than tall.
      const reach = 1.5 + 1.5 * this.sky.night;
      // A dozen sparks in one spot are one flash, not a dozen lanterns.
      const cell = Math.floor(x / 56) * 4099 + Math.floor(y / 40), crowd = this.glows.get(cell) ?? 0;
      this.glows.set(cell, crowd + alpha);
      this.lighting?.lamp(x, y + h * 0.3, w * reach, w * reach * 0.62, tint, alpha * (0.12 + 0.34 * this.sky.night) / (1 + crowd * 1.6));
    };
    this.entities.scene = {
      night: 0,
      shadowLength: 0.8,
      volumes: this.lighting.volumes,
      lamp: (x, y, rx, ry, color, strength) => this.lighting?.lamp(x, y, rx, ry, color, strength),
      life: (draw, view, time) => {
        if (this.engine && this.tier.critters)
          this.wildlife.update(this.engine, this.terrain, this.sky, draw, (...a) => this.lighting?.lamp(...a), view, time, this.zoom);
      },
    };
    this.applyTier();
    this.unwatchSettings = graphics.onChange(() => this.applyTier());

    // Preload all 52 sprites gracefully (falls back to medieval vectors if any PNG is missing)
    await Promise.all([this.prepare(engine.config), this.spriteRig.preloadAll(onProgress), this.entities.village.load(), this.entities.fx.load(), this.entities.workshop.load()]);

    if (this.destroyed) {
      return;
    }

    this.attachInputListeners(app.canvas);
    this.initialized = true;
    this.attachEngine(engine);
  }

  /** Fetches what a match needs beyond the common art. Safe to call again. */
  public async prepare(config: MatchConfig): Promise<void> {
    if (config.playerCiv !== 'turkiye' && config.aiCiv !== 'turkiye') return;
    try {
      await Promise.all([this.townArt.load(), isTownMatch(config) ? this.terrain.town.load() : undefined]);
    } catch (err) {
      console.error('The town art could not be loaded:', err);
    }
  }

  private get minZoom(): number { return this.engine?.config.townOrigin ? TOWN_MIN_ZOOM : MIN_ZOOM; }

  public attachEngine(engine: IGameEngine): void {
    this.engine = engine;
    setSunBearing(Boolean(engine.config.townOrigin));
    this.entities.castShadows.turn();
    this.sky.town = Boolean(engine.config.townOrigin);
    this.terrain.town.attach(engine, this.townArt.data?.stream ?? []);
    this.scenery.attach(engine);
    this.selectedIds = [];
    this.selectedSet.clear();
    this.controlGroups.clear();
    this.shakeIntensity = 0;
    this.shakePhase = 0;
    this.isLeftDown = false;
    this.isDraggingBox = false;
    this.isWallDragging = false;
    this.wallDragPointerId = null;
    this.wallDragPreview = null;
    this.gateOrientationOverride = null;
    this.resolvedGateOrientation = 'ne_sw';
    this.isRightDown = false;
    this.isPanningDrag = false;
    this.panButton = -1;
    this.panPointerId = null;
    this.suppressContextMenu = false;
    this.hasPointerPos = false;
    this.pointerOverInteractiveHud = false;
    this.pointerHudDrag = false;
    this.pointerOutEdgeX = 0;
    this.pointerOutEdgeY = 0;
    this.setMode({ kind: 'normal' });
    this.callbacks.onSelectionChange?.([]);

    this.terrain.attachEngine(engine);
    this.entities.attachEngine(engine, this.terrain);
    this.roads.clear();
    this.townLife.attach(engine);
    this.fog.attachEngine(engine, (tx, ty) => this.terrain.getElevationAt(tx, ty));

    this.centerOnHumanStart(engine);
    this.applyWorldTransform();
  }

  public render(alpha: number, dt: number): void {
    if (!this.app || !this.engine || this.destroyed) return;

    const safeDt = clamp(dt, 0, 0.1);

    // 1. Update smooth camera pan & zoom
    this.updateCamera(safeDt);
    this.applyWorldTransform();
    if (this.pacer.sample(dt)) this.applyTier();
    this.lighting?.begin();
    this.glows.clear();
    const running = this.engine.paused || this.engine.winnerTeam !== null ? 0 : safeDt;
    this.sky.update(this.engine.config, this.engine.tick + alpha, running, graphics.current.weather, this.zoom);
    if (this.entities.scene) {
      this.entities.scene.night = this.sky.night;
      this.entities.scene.shadowLength = this.sky.shadowLength;
    }

    // 2. Prune dead / garrisoned / lost-vision selections cleanly
    this.pruneSelection();

    // 3. Compute visible world bounds for frustum culling
    const worldRect = this.getWorldViewportRect();

    // 4. Update Terrain chunks & water shimmer
    const simTime = (this.engine.tick + alpha) * SIM_DT;
    this.terrain.distant = this.zoom < 0.4;
    this.terrain.update(safeDt, worldRect);
    this.roads.update(this.engine, this.terrain, worldRect);
    this.terrain.setGrassOpacity(this.tier.grass ? clamp((this.zoom - 0.42) / 0.22, 0, 1) : 0);
    this.sun.update(simTime,worldRect,this.engine.config.seed,this.sky);

    // 5. Update Entities, Buildings, Resources, Projectiles, Particles & Decals
    this.entities.magnification = this.zoom * (this.app?.renderer.resolution ?? 1);
    const lamp = (x: number, y: number, rx: number, ry: number, color: number, strength: number) => this.lighting?.lamp(x, y, rx, ry, color, strength);
    this.scenery.update(worldRect, this.entities.magnification, this.sky.night, lamp);
    this.entities.ambient = () => this.townLife.update(worldRect, running * this.engine!.gameSpeed, this.sky.night, this.entities.castShadows, lamp);
    this.entities.update(alpha, safeDt, this.selectedSet, worldRect);
    // 5b. Consume combat/collapse camera shake impulses, decay smoothly, and apply screen-space tremor
    const incomingShake = this.entities.consumeCameraShake() * (graphics.current.shake ? 1 : 0);
    this.shakeIntensity *= Math.exp(-safeDt * 7.5);
    if (incomingShake > 0) {
      this.shakeIntensity = Math.min(5, this.shakeIntensity + incomingShake);
    }
    if (this.shakeIntensity < 0.05) {
      this.shakeIntensity = 0;
    } else {
      this.shakePhase += safeDt;
    }
    this.applyWorldTransform();

    // 6. Update Build-placement live isometric grid ghost
    this.updateBuildPlacementGhost();

    // 7. Update 3-state Fog of War (only redraws if fog version changed)
    this.fog.update(safeDt, this.sky);

    // 8. Update screen-space marquee drag selection box
    this.renderDragBox();
    this.drawDeployment();
    this.drawBombardGuide();

    // 9. Update dynamic cursor feedback
    this.updateCursorStyle();
    // Draw on the simulation RAF, after interpolation, with no second ticker.
    this.present(worldRect);
  }

  /** Compose the lit world, then lay the player's marks over it. */
  private present(view: WorldRect): void {
    const app = this.app!;
    const { width, height } = app.screen;
    const key = `${width}x${height}@${app.renderer.resolution}/${this.tier.shadow}/${this.tier.bloom}`;
    if (key !== this.litSize) {
      this.litSize = key;
      this.lighting!.resize(width, height, app.renderer.resolution, this.tier);
    }
    this.markContainer.position.copyFrom(this.worldContainer.position);
    this.markContainer.scale.copyFrom(this.worldContainer.scale);
    this.lighting!.render(this.worldContainer, this.sceneRoot, this.sky, view, this.tier,
      { x: this.camWorldX, y: this.camWorldY, zoom: this.zoom });
    app.renderer.render({ container: this.overlayRoot, clear: false });
  }

  private applyTier(): void {
    const tier = TIERS[this.pacer.tier];
    const grass = this.tier.grass !== tier.grass || this.terrain.grassDensity !== tier.grass;
    this.tier = tier;
    this.wildlife.layer.visible = tier.critters;
    if (grass) {
      this.terrain.grassDensity = tier.grass;
      this.terrain.repaint();
    }
    const resolution = Math.min(window.devicePixelRatio || 1, tier.resolution);
    if (this.app && this.app.renderer.resolution !== resolution) {
      this.app.renderer.resolution = resolution;
      this.app.resize();
    }
  }

  /** The sky as it looks right now, for the clock on the HUD and the soundscape. */
  public getSky(): { hour: number; night: number; rain: number; wind: number; thunder: boolean } {
    const { hour, night, weather, struck } = this.sky;
    return { hour, night, rain: weather.rain, wind: weather.wind, thunder: struck };
  }

  // ============================================================================
  // Public Camera, Selection, Formation, Mode & Ping API
  // ============================================================================

  public centerCameraOnTile(tileX: number, tileY: number): void {
    const elev = this.terrain.getElevationAt(tileX, tileY);
    const pos = tileToScreen(tileX, tileY, elev);
    this.camWorldX = pos.x;
    this.camWorldY = pos.y;
    this.zoomAnchorScreenX = null;
    this.zoomAnchorScreenY = null;
    this.clampCameraToMap();
    this.applyWorldTransform();
  }

  public getViewport(): CameraViewport {
    const { width, height } = this.getViewSize();
    const elevFn = (tx: number, ty: number) => this.terrain.getElevationAt(tx, ty);

    const center = screenToTile(this.camWorldX, this.camWorldY, elevFn);
    const topLeft = screenToTile(
      this.camWorldX - (width * 0.5) / this.zoom,
      this.camWorldY - (height * 0.5) / this.zoom,
      elevFn
    );
    const topRight = screenToTile(
      this.camWorldX + (width * 0.5) / this.zoom,
      this.camWorldY - (height * 0.5) / this.zoom,
      elevFn
    );
    const botLeft = screenToTile(
      this.camWorldX - (width * 0.5) / this.zoom,
      this.camWorldY + (height * 0.5) / this.zoom,
      elevFn
    );
    const botRight = screenToTile(
      this.camWorldX + (width * 0.5) / this.zoom,
      this.camWorldY + (height * 0.5) / this.zoom,
      elevFn
    );

    const mapW = this.engine?.mapWidth ?? 96;
    const mapH = this.engine?.mapHeight ?? 96;

    return {
      centerTileX: clamp(center.x, 0, mapW),
      centerTileY: clamp(center.y, 0, mapH),
      zoom: this.zoom,
      minTileX: Math.min(topLeft.x, topRight.x, botLeft.x, botRight.x),
      maxTileX: Math.max(topLeft.x, topRight.x, botLeft.x, botRight.x),
      minTileY: Math.min(topLeft.y, topRight.y, botLeft.y, botRight.y),
      maxTileY: Math.max(topLeft.y, topRight.y, botLeft.y, botRight.y),
    };
  }

  public follow(unitId: number | null, zoom?: number): void {
    this.followId = unitId;
    if (unitId === null) return;
    if (zoom !== undefined) this.targetZoom = clamp(zoom, this.minZoom, MAX_ZOOM);
    this.zoomAnchorScreenX = null;
    this.zoomAnchorScreenY = null;
  }

  public pickWorker(done: ((id: number | null) => void) | null): void {
    this.workerPick = done;
    this.updateCursorStyle();
  }

  private endFollow(): void {
    if (this.followId === null) return;
    this.followId = null;
    this.callbacks.onFollowEnd?.();
  }

  public setZoom(zoom: number): void {
    const clamped = clamp(zoom, this.minZoom, MAX_ZOOM);
    this.zoom = clamped;
    this.targetZoom = clamped;
    this.zoomAnchorScreenX = null;
    this.zoomAnchorScreenY = null;
    this.applyWorldTransform();
  }

  public getSelectedIds(): number[] {
    return this.selectedIds.slice();
  }

  public setSelection(ids: number[]): void {
    const deduped: number[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (!seen.has(id) && (!this.engine || this.entities.isEntityVisibleToHuman(id))) {
        seen.add(id);
        deduped.push(id);
      }
    }

    const changed =
      deduped.length !== this.selectedIds.length ||
      deduped.some((id, idx) => this.selectedIds[idx] !== id);

    this.selectedIds = deduped;
    this.selectedSet = seen;
    if (this.mode.kind === 'deploy' && !this.getSelectedFriendlyUnits().length) this.cancelMode();
    if (
      this.mode.kind === 'attack_ground' &&
      !this.getSelectedFriendlyUnits().some((u) => canAttackGround(u.type))
    ) {
      this.cancelMode();
    }

    if (changed) {
      this.callbacks.onSelectionChange?.(this.selectedIds.slice());
    }
  }

  public getFormation(): FormationType {
    return this.formation;
  }

  public setFormation(formation: FormationType): void {
    this.formation = formation;
  }

  public getMode(): InteractionMode {
    return this.mode;
  }

  public setMode(mode: InteractionMode): void {
    const changed =
      this.mode.kind !== mode.kind ||
      (this.mode.kind === 'build' &&
        mode.kind === 'build' &&
        this.mode.buildingType !== mode.buildingType);

    if (this.deploymentStart) this.isLeftDown = false;
    this.deploymentStart = null;
    this.mode = mode;
    this.isWallDragging = false;
    this.wallDragPointerId = null;
    this.wallDragPreview = null;
    if (changed) {
      this.gateOrientationOverride = null;
    }
    if (mode.kind !== 'build') {
      this.buildGhostGrid.clear();
      this.buildGhostSprite.visible = false;
      this.hideWallGhostSprites();
    }
    if (changed) {
      this.callbacks.onModeChange?.(mode);
    }
  }

  public cancelMode(): void {
    this.isWallDragging = false;
    this.wallDragPointerId = null;
    this.wallDragPreview = null;
    if (this.mode.kind !== 'normal') {
      this.setMode({ kind: 'normal' });
    }
  }

  public rotateGatePlacement(): GateOrientation {
    const current =
      this.gateOrientationOverride ??
      (this.engine && this.mode.kind === 'build' && this.mode.buildingType === 'gate'
        ? this.resolveGateOrientationAt(
            this.getSnappedBuildOrigin('gate').tileX,
            this.getSnappedBuildOrigin('gate').tileY
          )
        : this.resolvedGateOrientation);
    const next: GateOrientation = current === 'ne_sw' ? 'nw_se' : 'ne_sw';
    this.gateOrientationOverride = next;
    this.resolvedGateOrientation = next;
    this.playAudio('ui_click');
    this.callbacks.onModeChange?.(this.mode);
    return next;
  }

  public resetGatePlacementAuto(): void {
    this.gateOrientationOverride = null;
    if (this.engine && this.mode.kind === 'build' && this.mode.buildingType === 'gate') {
      const { tileX, tileY } = this.getSnappedBuildOrigin('gate');
      this.resolvedGateOrientation = this.resolveGateOrientationAt(tileX, tileY);
    }
    this.playAudio('ui_click');
    this.callbacks.onModeChange?.(this.mode);
  }

  public getGatePlacementInfo(): GatePlacementInfo {
    return {
      orientation: this.gateOrientationOverride ?? this.resolvedGateOrientation,
      isManual: this.gateOrientationOverride !== null,
    };
  }

  public getWallDragPreview(): WallDragPreviewInfo | null {
    return this.wallDragPreview ? { ...this.wallDragPreview } : null;
  }

  public triggerPing(tileX: number, tileY: number, color = '#ffd84d'): void {
    this.entities.addLocalEffect('ping', tileX, tileY, color, undefined, 1.5);
  }

  public resize(): void {
    if (!this.app || !this.host) return;
    this.app.resize();
    this.applyWorldTransform();
  }

  public destroy(): void {
    this.destroyed = true;
    this.detachInputListeners();
    this.unwatchSettings?.();
    this.roads.clear();
    this.townLife.clear();
    this.scenery.clear();
    this.sun.destroy();
    this.wildlife.destroy();
    this.fog.destroy();
    this.terrain.destroy();
    this.lighting?.destroy();
    this.lighting = null;
    this.entities.destroy();
    this.spriteRig.dispose();

    this.buildGhostGrid.destroy();
    this.buildGhostSprite.destroy();
    for (const sp of this.wallGhostSprites) {
      sp.destroy();
    }
    this.wallGhostSprites.length = 0;
    this.buildGhostContainer.destroy();
    this.dragBoxGraphics.destroy();
    this.overlayRoot.destroy({ children: true });
    this.sceneRoot.destroy({ children: true });

    if (this.app) {
      this.app.destroy({ removeView: true });
      this.app = null;
    }

    this.host = null;
    this.engine = null;
    this.sound = null;
    this.initialized = false;
  }

  // ============================================================================
  // Camera Math & Movement
  // ============================================================================

  private centerOnHumanStart(engine: IGameEngine): void {
    const humanId = engine.humanPlayerId;
    const isTurkiye = engine.players[humanId]?.civ === 'turkiye';
    for (const b of engine.buildings.values()) {
      if (b.ownerId === humanId && b.type === 'town_center') {
        if (isTurkiye) {
          // The square, with the town hall, the fountain and the clock tower around the workers.
          this.zoom = 0.62;
          this.targetZoom = 0.62;
          const at = engine.config.townOrigin;
          if (at) this.centerCameraOnTile(at.x + 68, at.y + 68);
          else this.centerCameraOnTile(b.tileX + b.size * 0.5, b.tileY + b.sizeY * 0.5);
        } else {
          this.zoom = DEFAULT_ZOOM;
          this.targetZoom = DEFAULT_ZOOM;
          this.centerCameraOnTile(b.tileX + b.size * 0.5, b.tileY + b.sizeY * 0.5);
        }
        return;
      }
    }
    for (const b of engine.buildings.values()) {
      if (b.ownerId === humanId) {
        this.centerCameraOnTile(b.tileX + b.size * 0.5, b.tileY + b.sizeY * 0.5);
        return;
      }
    }
    for (const u of engine.units.values()) {
      if (u.ownerId === humanId) {
        this.centerCameraOnTile(u.x, u.y);
        return;
      }
    }
    this.centerCameraOnTile(engine.mapWidth * 0.5, engine.mapHeight * 0.5);
  }

  private getViewSize(): { width: number; height: number } {
    if (!this.app) return { width: 1280, height: 720 };
    return {
      width: Math.max(1, this.app.screen.width),
      height: Math.max(1, this.app.screen.height),
    };
  }

  private screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const { width, height } = this.getViewSize();
    return {
      x: (sx - width * 0.5) / this.zoom + this.camWorldX,
      y: (sy - height * 0.5) / this.zoom + this.camWorldY,
    };
  }

  private getWorldViewportRect(): WorldRect {
    const { width, height } = this.getViewSize();
    const halfW = (width * 0.5) / this.zoom;
    const halfH = (height * 0.5) / this.zoom;
    return {
      minX: this.camWorldX - halfW,
      maxX: this.camWorldX + halfW,
      minY: this.camWorldY - halfH,
      maxY: this.camWorldY + halfH,
    };
  }

  private updateCamera(dt: number): void {
    // 1. Smooth mouse-wheel zoom anchored to cursor world coordinate
    if (Math.abs(this.targetZoom - this.zoom) > 1e-4) {
      const blend = 1 - Math.exp(-dt * 16);
      this.zoom += (this.targetZoom - this.zoom) * blend;
      if (Math.abs(this.targetZoom - this.zoom) < 5e-4) {
        this.zoom = this.targetZoom;
      }
      if (this.zoomAnchorScreenX !== null && this.zoomAnchorScreenY !== null) {
        const { width, height } = this.getViewSize();
        this.camWorldX =
          this.zoomAnchorWorldX - (this.zoomAnchorScreenX - width * 0.5) / this.zoom;
        this.camWorldY =
          this.zoomAnchorWorldY - (this.zoomAnchorScreenY - height * 0.5) / this.zoom;
      }
    }

    // Staying with somebody who is on his way
    if (this.followId !== null) {
      const u = this.engine?.units.get(this.followId);
      if (!u) this.endFollow();
      else if (this.isPanningDrag) this.endFollow();
      else {
        const at = tileToScreen(u.x, u.y, this.terrain.getElevationAt(u.x, u.y)), k = 1 - Math.exp(-dt * 3.2);
        this.camWorldX += (at.x - this.camWorldX) * k;
        this.camWorldY += (at.y - 18 - this.camWorldY) * k;
        this.zoomAnchorScreenX = null;
        this.zoomAnchorScreenY = null;
      }
    }

    // 2. Keyboard pan (Arrow keys + WASD)
    let moveX = 0;
    let moveY = 0;
    if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) moveX -= 1;
    if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) moveX += 1;
    if (this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW')) moveY -= 1;
    if (this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS')) moveY += 1;

    if (moveX !== 0 || moveY !== 0) {
      this.endFollow();
      const len = Math.hypot(moveX, moveY);
      const speed = (KEY_PAN_SPEED / this.zoom) * dt;
      this.camWorldX += (moveX / len) * speed;
      this.camWorldY += (moveY / len) * speed;
      this.zoomAnchorScreenX = null;
      this.zoomAnchorScreenY = null;
    }

    // 3. Edge scrolling when pointer moves toward OR exits past any of the 4 screen edges
    const modalOpen = this.callbacks.isModalOpen?.() ?? false;
    if (
      this.hasPointerPos &&
      this.followId === null &&
      !modalOpen &&
      !this.isDraggingBox &&
      !this.deploymentStart &&
      !this.isPanningDrag &&
      !this.isRightDown &&
      !this.pointerHudDrag &&
      typeof document !== 'undefined' &&
      document.hasFocus()
    ) {
      const { width, height } = this.getViewSize();
      const edgeVec = computeEdgeScrollVector({
        pointerX: this.pointerScreenX,
        pointerY: this.pointerScreenY,
        viewWidth: width,
        viewHeight: height,
        overInteractiveHud: this.pointerOverInteractiveHud,
        outEdgeX: this.pointerOutEdgeX,
        outEdgeY: this.pointerOutEdgeY,
      });

      if (edgeVec.x !== 0 || edgeVec.y !== 0) {
        const edgeSpeed = (EDGE_PAN_SPEED / this.zoom) * dt;
        this.camWorldX += edgeVec.x * edgeSpeed;
        this.camWorldY += edgeVec.y * edgeSpeed;
        this.zoomAnchorScreenX = null;
        this.zoomAnchorScreenY = null;
      }
    }

    this.clampCameraToMap();
  }

  private clampCameraToMap(): void {
    const bounds = this.terrain.getMapScreenBounds();
    const padX = 160;
    const padY = 120;
    this.camWorldX = clamp(this.camWorldX, bounds.minX - padX, bounds.maxX + padX);
    this.camWorldY = clamp(this.camWorldY, bounds.minY - padY, bounds.maxY + padY);
  }

  private applyWorldTransform(): void {
    const { width, height } = this.getViewSize();
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeIntensity > 0.05) {
      const p = this.shakePhase;
      shakeX =
        (Math.sin(p * 43.0) * 0.62 + Math.cos(p * 71.3) * 0.38) * this.shakeIntensity;
      shakeY =
        (Math.cos(p * 53.7) * 0.58 + Math.sin(p * 89.1) * 0.42) * this.shakeIntensity * 0.78;
    }
    this.worldContainer.scale.set(this.zoom, this.zoom);
    this.worldContainer.position.set(
      width * 0.5 - this.camWorldX * this.zoom + shakeX,
      height * 0.5 - this.camWorldY * this.zoom + shakeY
    );
  }

  // ============================================================================
  // Build Placement Live Isometric Ghost & Marquee Box
  // ============================================================================

  private getSnappedBuildOrigin(buildingType: BuildingTypeId): { tileX: number; tileY: number } {
    const { w, h } = plotOf(buildingType, this.engine?.players[this.engine.humanPlayerId]?.civ, BUILDINGS[buildingType].size);
    const tileX = Math.floor(this.hoverTileX - w * 0.5 + 0.5);
    const tileY = Math.floor(this.hoverTileY - h * 0.5 + 0.5);
    return { tileX, tileY };
  }

  private isDraggableWallBuild(bType: BuildingTypeId): bType is 'palisade_wall' | 'stone_wall' {
    return bType === 'palisade_wall' || bType === 'stone_wall';
  }

  private wallGhostCount = 0;
  private lastBuildGhostSig = '';

  private hideWallGhostSprites(): void {
    for (let i = 0; i < this.wallGhostSprites.length; i++) {
      const sp = this.wallGhostSprites[i];
      sp.visible = false;
      sp.texture = Texture.EMPTY;
    }
    this.wallGhostCount = 0;
  }

  private acquireWallGhostSprite(index: number): Sprite {
    while (this.wallGhostSprites.length <= index) {
      const sp = new Sprite();
      sp.visible = false;
      this.wallGhostSprites.push(sp);
      this.buildGhostContainer.addChild(sp);
    }
    return this.wallGhostSprites[index];
  }

  /** The next stretch of the town's concrete wall, before it is ordered. */
  private ghostTownWall(tx: number, ty: number, arms: string[], ok: boolean): void {
    const at = tileToScreen(tx + 0.5, ty + 0.5, this.terrain.getElevationAt(tx + 0.5, ty + 0.5));
    for (const arm of arms) {
      const art = this.townArt.get('dvr_' + arm);
      if (!art) continue;
      const sp = this.acquireWallGhostSprite(this.wallGhostCount++);
      sp.texture = art.picture();
      sp.anchor.set(0);
      sp.scale.set(art.scale);
      sp.position.set(at.x + art.left, at.y + art.top);
      sp.alpha = ok ? 0.72 : 0.45;
      sp.tint = ok ? 0xf6fff0 : 0xff8080;
      sp.visible = true;
    }
  }

  private resolveGateOrientationAt(tileX: number, tileY: number): GateOrientation {
    if (this.gateOrientationOverride) {
      return this.gateOrientationOverride;
    }
    if (!this.engine) {
      return this.resolvedGateOrientation;
    }
    return detectGateOrientation(
      this.engine.buildings.values(),
      tileX,
      tileY,
      BUILDINGS.gate.size,
      this.resolvedGateOrientation
    );
  }

  private drawGateOrientationGuide(
    g: Graphics,
    tileX: number,
    tileY: number,
    size: number,
    orientation: GateOrientation,
    overallValid: boolean
  ): void {
    const cx = tileX + size * 0.5;
    const cy = tileY + size * 0.5;
    const elev = this.terrain.getElevationAt(cx, cy);
    const pt = (x: number, y: number) => tileToScreen(x, y, elev);

    const wallCol = overallValid ? 0xfef08a : 0xffb4b4;
    const arrowCol = overallValid ? 0x86efac : 0xffa8a8;

    // Wall alignment bar along the gate's span axis
    const wA = orientation === 'nw_se' ? pt(cx - size * 0.48, cy) : pt(cx, cy - size * 0.48);
    const wB = orientation === 'nw_se' ? pt(cx + size * 0.48, cy) : pt(cx, cy + size * 0.48);
    g.moveTo(wA.x, wA.y).lineTo(wB.x, wB.y).stroke({ width: 4.5, color: 0x110d08, alpha: 0.72 });
    g.moveTo(wA.x, wA.y).lineTo(wB.x, wB.y).stroke({ width: 2.5, color: wallCol, alpha: 0.95 });

    // Twin passage arrows perpendicular to the wall (showing where troops walk through)
    const drawArrow = (dirX: number, dirY: number): void => {
      const base = pt(cx + dirX * 0.35, cy + dirY * 0.35);
      const tip = pt(cx + dirX * 1.18, cy + dirY * 1.18);
      const sideX = -dirY;
      const sideY = dirX;
      const wingL = pt(cx + dirX * 0.86 + sideX * 0.24, cy + dirY * 0.86 + sideY * 0.24);
      const wingR = pt(cx + dirX * 0.86 - sideX * 0.24, cy + dirY * 0.86 - sideY * 0.24);

      g.moveTo(base.x, base.y)
        .lineTo(tip.x, tip.y)
        .stroke({ width: 4.2, color: 0x0e0a07, alpha: 0.72 });
      g.moveTo(wingL.x, wingL.y)
        .lineTo(tip.x, tip.y)
        .lineTo(wingR.x, wingR.y)
        .stroke({ width: 4.2, color: 0x0e0a07, alpha: 0.72 });

      g.moveTo(base.x, base.y)
        .lineTo(tip.x, tip.y)
        .stroke({ width: 2.2, color: arrowCol, alpha: 0.96 });
      g.moveTo(wingL.x, wingL.y)
        .lineTo(tip.x, tip.y)
        .lineTo(wingR.x, wingR.y)
        .stroke({ width: 2.2, color: arrowCol, alpha: 0.96 });
    };

    if (orientation === 'nw_se') {
      // Wall spans X (NW-SE), units pass along Y (NE-SW)
      drawArrow(0, -1);
      drawArrow(0, 1);
    } else {
      // Wall spans Y (NE-SW), units pass along X (NW-SE)
      drawArrow(-1, 0);
      drawArrow(1, 0);
    }
  }

  private updateBuildPlacementGhost(): void {
    const g = this.buildGhostGrid;
    if (this.mode.kind !== 'build' || !this.engine || (!this.pointerInside && !this.isWallDragging)) {
      if (this.lastBuildGhostSig !== '') {
        g.clear();
        this.hideWallGhostSprites();
        this.buildGhostSprite.visible = false;
        this.buildGhostSprite.texture = Texture.EMPTY;
        this.wallDragPreview = null;
        this.lastBuildGhostSig = '';
      }
      return;
    }

    const engine = this.engine;
    const humanId = engine.humanPlayerId;
    const bType = this.mode.buildingType;
    const humanPlayer = engine.players[humanId];
    const snap = this.getSnappedBuildOrigin(bType);
    const resKey = humanPlayer
      ? `${Math.floor(humanPlayer.resources.food)}|${Math.floor(humanPlayer.resources.wood)}|${Math.floor(humanPlayer.resources.gold)}|${Math.floor(humanPlayer.resources.stone)}`
      : '';
    const ghostSig = this.isWallDragging
      ? `W|${bType}|${this.wallDragStartTileX},${this.wallDragStartTileY}|${this.wallDragEndTileX},${this.wallDragEndTileY}|${engine.buildings.size}|${resKey}|${Math.floor(engine.tick / 4)}`
      : `B|${bType}|${snap.tileX},${snap.tileY}|${this.gateOrientationOverride ?? ''}|${engine.buildings.size}|${resKey}|${Math.floor(engine.tick / 4)}`;
    if (ghostSig === this.lastBuildGhostSig) return;
    this.lastBuildGhostSig = ghostSig;

    g.clear();
    this.hideWallGhostSprites();

    // Multi-tile click-and-drag wall placement preview
    if (this.isWallDragging && this.isDraggableWallBuild(bType)) {
      this.buildGhostSprite.visible = false;
      this.buildGhostSprite.texture = Texture.EMPTY;
      const tiles = computeWallLineTiles(
        this.wallDragStartTileX,
        this.wallDragStartTileY,
        this.wallDragEndTileX,
        this.wallDragEndTileY,
        engine.mapWidth,
        engine.mapHeight
      );
      const tileSet = new Set<number>();
      for (let i = 0; i < tiles.length; i++) tileSet.add(tiles[i].tileY * 4096 + tiles[i].tileX);

      const player = engine.players[humanId];
      const arch: ArchStyle = player ? CIVS[player.civ].architecture : 'west_europe';
      const texRes = this.spriteRig.getBuildingTexture(bType, arch);
      const unitCost = engine.getResolvedBuildingStats(humanId, bType).cost;

      const townWall = nextSkin(engine.buildings.values(), bType, humanId, player?.civ) === 'duvar' && this.townArt.ready;

      let remFood = player ? player.resources.food : 0;
      let remWood = player ? player.resources.wood : 0;
      let remGold = player ? player.resources.gold : 0;
      let remStone = player ? player.resources.stone : 0;
      let validCount = 0;

      for (let i = 0; i < tiles.length; i++) {
        const { tileX: tx, tileY: ty } = tiles[i];
        const canPlace = engine.canPlaceBuilding(humanId, bType, tx, ty);
        const canAffordNext =
          remFood >= (unitCost.food ?? 0) &&
          remWood >= (unitCost.wood ?? 0) &&
          remGold >= (unitCost.gold ?? 0) &&
          remStone >= (unitCost.stone ?? 0);
        const tileOk = canPlace && canAffordNext;

        if (tileOk) {
          remFood -= unitCost.food ?? 0;
          remWood -= unitCost.wood ?? 0;
          remGold -= unitCost.gold ?? 0;
          remStone -= unitCost.stone ?? 0;
          validCount++;
        }

        const [n, e, s, w] = this.terrain.getTileCornerScreenPoints(tx, ty);
        const fillCol = tileOk ? 0xcbd58a : 0xf24444;
        const strokeCol = tileOk ? 0x9cffab : 0xff9494;
        g.poly([n.x, n.y, e.x, e.y, s.x, s.y, w.x, w.y])
          .fill({ color: fillCol, alpha: tileOk ? 0.36 : 0.44 })
          .stroke({ width: 1.7, color: strokeCol, alpha: 0.92 });

        if (townWall) {
          const arms: string[] = [];
          if (tileSet.has(ty * 4096 + tx + 1)) arms.push('px');
          if (tileSet.has(ty * 4096 + tx - 1)) arms.push('nx');
          if (tileSet.has((ty + 1) * 4096 + tx)) arms.push('py');
          if (tileSet.has((ty - 1) * 4096 + tx)) arms.push('ny');
          this.ghostTownWall(tx, ty, arms.length ? arms : ['px', 'nx'], tileOk);
        } else if (texRes.texture) {
          const sp = this.acquireWallGhostSprite(i);
          const cx = tx + 0.5;
          const cy = ty + 0.5;
          const centerPos = tileToScreen(cx, cy, this.terrain.getElevationAt(cx, cy));
          const baseScale = texRes.entry.displayHeight / Math.max(1, texRes.texture.height);
          sp.texture = texRes.texture;
          sp.anchor.set(texRes.entry.anchorX, texRes.entry.anchorY);
          sp.scale.set(baseScale, baseScale);
          sp.position.set(centerPos.x, centerPos.y + HALF_TILE_H * 0.42);
          sp.alpha = tileOk ? 0.64 : 0.38;
          sp.tint = tileOk ? 0xb7ffb0 : 0xff7a7a;
          sp.visible = true;
        }
      }

      this.wallDragPreview = {
        active: true,
        buildingType: bType,
        validCount,
        totalCount: tiles.length,
      };
      return;
    }

    this.wallDragPreview = null;

    const def = BUILDINGS[bType];
    const civ = engine.players[humanId]?.civ;
    const { w: size, h: sizeY } = plotOf(bType, civ, def.size);
    const { tileX, tileY } = this.getSnappedBuildOrigin(bType);

    const resolvedStats = engine.getResolvedBuildingStats(humanId, bType);
    const affordable = engine.canAfford(humanId, resolvedStats.cost);
    const overallValid = affordable && engine.canPlaceBuilding(humanId, bType, tileX, tileY);

    let gateOrientation: GateOrientation = this.resolvedGateOrientation;
    if (bType === 'gate') {
      gateOrientation = this.resolveGateOrientationAt(tileX, tileY);
      this.resolvedGateOrientation = gateOrientation;
    }

    // Draw each tile of the footprint following smooth 3D terrain vertex elevations
    for (let dy = 0; dy < sizeY; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const tx = tileX + dx;
        const ty = tileY + dy;
        const tileOk = overallValid;

        const [n, e, s, w] = this.terrain.getTileCornerScreenPoints(tx, ty);
        const fillCol = tileOk ? 0x3ce85a : 0xf24444;
        const strokeCol = tileOk ? 0x9cffab : 0xff9494;

        g.poly([n.x, n.y, e.x, e.y, s.x, s.y, w.x, w.y])
          .fill({ color: fillCol, alpha: tileOk ? .13 : .34 })
          .stroke({ width: 1, color: strokeCol, alpha: tileOk ? .32 : .8 });
      }
    }

    // Crisp outer perimeter border around the entire footprint
    const topN = tileToScreen(tileX, tileY, this.terrain.getVertexElevation(tileX, tileY));
    const rightE = tileToScreen(
      tileX + size,
      tileY,
      this.terrain.getVertexElevation(tileX + size, tileY)
    );
    const botS = tileToScreen(
      tileX + size,
      tileY + sizeY,
      this.terrain.getVertexElevation(tileX + size, tileY + sizeY)
    );
    const leftW = tileToScreen(
      tileX,
      tileY + sizeY,
      this.terrain.getVertexElevation(tileX, tileY + sizeY)
    );
    g.poly([topN.x, topN.y, rightE.x, rightE.y, botS.x, botS.y, leftW.x, leftW.y]).stroke({
      width: 2.4,
      color: overallValid ? 0xb5ffc2 : 0xffa0a0,
      alpha: 0.95,
    });

    if (bType === 'gate') {
      this.drawGateOrientationGuide(g, tileX, tileY, size, gateOrientation, overallValid);
    }

    // Translucent building sprite silhouette floating directly over the footprint
    const player = engine.players.find((p) => p.id === humanId);
    const arch: ArchStyle = player ? CIVS[player.civ].architecture : 'west_europe';
    const texRes = this.spriteRig.getBuildingTexture(bType, arch);
    const name = nextSkin(engine.buildings.values(), bType, humanId, civ);
    const skin = name === 'kapi' ? `kapi_${gateOrientation === 'nw_se' ? 'x' : 'y'}0` : name;
    const model = skin && this.townArt.has(skin) ? this.townArt.get(skin) : null;
    if (skin === 'duvar' && this.townArt.ready) {
      this.buildGhostSprite.visible = false;
      this.buildGhostSprite.texture = Texture.EMPTY;
      this.ghostTownWall(tileX, tileY, ['px', 'nx'], overallValid);
    } else if (skin && !model) {
      this.buildGhostSprite.visible = false;
      this.buildGhostSprite.texture = Texture.EMPTY;
    } else if (skin && model) {
      // Use the already-resident far/near picture for translucent ghost (never trigger 20 MB sharp loads on hover!)
      const off = skinOffset(skin);
      const gx = tileX + size / 2 + off.x, gy = tileY + sizeY / 2 + off.y;
      const at = tileToScreen(gx, gy, this.terrain.getElevationAt(gx, gy));
      this.buildGhostSprite.texture = model.picture();
      this.buildGhostSprite.anchor.set(0);
      this.buildGhostSprite.scale.set(model.scale);
      this.buildGhostSprite.position.set(at.x + model.left, at.y + model.top);
      this.buildGhostSprite.alpha = overallValid ? 0.72 : 0.5;
      this.buildGhostSprite.tint = overallValid ? 0xf6fff0 : 0xff8080;
      this.buildGhostSprite.visible = true;
    } else if (texRes.texture) {
      const cx = tileX + size * 0.5;
      const cy = tileY + sizeY * 0.5;
      const centerPos = tileToScreen(cx, cy, this.terrain.getElevationAt(cx, cy));
      const isFarm = bType === 'farm';
      const targetH = isFarm ? size * HALF_TILE_H * 2.02 : texRes.entry.displayHeight *
        (bType === 'town_center' ? 1.19 : bType === 'castle' ? 1.08 : 1);
      const baseScale = targetH / Math.max(1, texRes.texture.height);
      const flipX = bType === 'gate' && gateOrientation === 'nw_se' ? -1 : 1;
      this.buildGhostSprite.texture = texRes.texture;
      this.buildGhostSprite.anchor.set(texRes.entry.anchorX, isFarm ? 0.5 : texRes.entry.anchorY);
      this.buildGhostSprite.scale.set(baseScale * flipX, baseScale);
      this.buildGhostSprite.position.set(
        centerPos.x,
        centerPos.y + (isFarm ? 0 : size * HALF_TILE_H * 0.34)
      );
      this.buildGhostSprite.alpha = overallValid ? .77 : .58;
      this.buildGhostSprite.tint = overallValid ? 0xf6fff0 : 0xff8080;
      this.buildGhostSprite.visible = true;
    } else {
      this.buildGhostSprite.visible = false;
    }
  }

  private deploymentOrder() {
    const units = this.getSelectedFriendlyUnits();
    if (!units.length || !this.engine) return null;
    const tip = {x:this.hoverTileX,y:this.hoverTileY};
    const from = this.deploymentStart ?? tip;
    const x = clamp((from.x+tip.x)*.5,.5,this.engine.mapWidth-.5);
    const y = clamp((from.y+tip.y)*.5,.5,this.engine.mapHeight-.5);
    const span = Math.hypot(tip.x-from.x,tip.y-from.y);
    // Reversing the drag turns the entire line. A click alone deploys
    // perpendicular to the direction of travel.
    const facing = span>.25 ? Math.atan2(tip.y-from.y,tip.x-from.x)-Math.PI/2 :
      Math.atan2(y-units.reduce((s,u)=>s+u.y,0)/units.length,
                 x-units.reduce((s,u)=>s+u.x,0)/units.length);
    return {x,y,units,front:{facing,span:span>.25?span:Math.sqrt(units.length)*1.35}};
  }

  private drawDeployment(): void {
    const g=this.deploymentGuide;
    g.clear();
    const e=this.engine;
    if (this.mode.kind!=='deploy' || !e || !this.pointerInside) return;
    const order=this.deploymentOrder();
    if (!order) return;
    const {x,y,units,front}=order;
    const screen=(a:number,b:number)=>tileToScreen(a,b,this.terrain.getElevationAt(a,b));
    // Never reveal unseen resource nodes or buildings through a preview.
    const open=(a:number,b:number)=>{
      const i=Math.floor(a), j=Math.floor(b);
      return i>=0 && j>=0 && i<e.mapWidth && j<e.mapHeight &&
        (e.getTileVisibility(e.humanPlayerId,i,j)<2 || e.isTilePassable(i,j));
    };
    const slots=formationTargets(units,x,y,'line',e.mapWidth,e.mapHeight,
      (a,b,r)=>open(a-r,b-r)&&open(a+r,b-r)&&open(a-r,b+r)&&open(a+r,b+r),front);
    const c=Math.cos(front.facing),s=Math.sin(front.facing);
    const gold=0xffdc83, blue=0x91e1fa, shadow=0x15252c;
    slots.forEach((slot,i)=>{
      const u=units[i], p=screen(slot.x,slot.y);
      const ink=UNITS[u.type].range>2?blue:gold;
      g.ellipse(p.x,p.y,13,6.5).fill({color:shadow,alpha:.63}).stroke({width:1.6,color:ink});
      const nose=screen(slot.x+c*.36,slot.y+s*.36);
      g.moveTo(p.x,p.y).lineTo(nose.x,nose.y).stroke({width:2.7,color:ink,cap:'round'});
    });
    const at=(d:number,r=0)=>screen(x+c*d-s*r,y+s*d+c*r);
    const tail=at(.42),tip=at(1.55),l=at(1,.4),r=at(1,-.4);
    for(const [color,width] of [[shadow,6],[gold,3]]) {
      g.moveTo(tail.x,tail.y).lineTo(tip.x,tip.y).moveTo(l.x,l.y).lineTo(tip.x,tip.y)
        .lineTo(r.x,r.y).stroke({color,width,cap:'round',join:'round'});
    }
  }

  private drawTileRing(
    g: Graphics,
    cx: number,
    cy: number,
    radius: number,
    color: number,
    width: number,
    alpha: number,
    fillAlpha = 0,
    dashed = false
  ): void {
    const e = this.engine;
    if (!e || radius <= 0.05) return;
    const segs = Math.max(24, Math.min(64, Math.round(radius * 10)));
    const pts: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const px = clamp(cx + Math.cos(a) * radius, 0.25, e.mapWidth - 0.25);
      const py = clamp(cy + Math.sin(a) * radius, 0.25, e.mapHeight - 0.25);
      const sp = tileToScreen(px, py, this.terrain.getElevationAt(px, py));
      pts.push(sp.x, sp.y);
    }
    if (dashed) {
      if (fillAlpha > 0) {
        g.poly(pts).fill({ color, alpha: fillAlpha });
      }
      for (let i = 0; i < segs; i += 2) {
        const i0 = i * 2;
        const i1 = ((i + 1) % segs) * 2;
        g.moveTo(pts[i0], pts[i0 + 1]).lineTo(pts[i1], pts[i1 + 1]);
      }
      g.stroke({ width, color, alpha, cap: 'round' });
    } else if (fillAlpha > 0) {
      g.poly(pts).fill({ color, alpha: fillAlpha }).stroke({ width, color, alpha });
    } else {
      g.poly(pts).stroke({ width, color, alpha });
    }
  }

  private drawBombardGuide(): void {
    const g = this.bombardGuide;
    g.clear();
    const e = this.engine;
    if (this.mode.kind !== 'attack_ground' || !e) return;

    const artillery = this.getSelectedFriendlyUnits().filter((u) => canAttackGround(u.type));
    if (artillery.length === 0) return;

    const humanId = e.humanPlayerId;
    const humanPlayer = e.players[humanId];
    const hasWarwolf = Boolean(humanPlayer?.researchedTechs.includes('warwolf'));

    // Range & min-range rings around selected siege engines (capped at 6 for readability)
    const previewUnits = artillery.slice(0, 6);
    for (let i = 0; i < previewUnits.length; i++) {
      const u = previewUnits[i];
      const stats = e.getResolvedUnitStats(humanId, u.type);
      this.drawTileRing(g, u.x, u.y, stats.range, 0xfbbf24, 1.6, 0.5, 0, true);
      if (stats.minRange > 0) {
        this.drawTileRing(g, u.x, u.y, stats.minRange, 0xf87171, 1.4, 0.38, 0, true);
      }
    }

    if (!this.pointerInside) return;

    const tx = clamp(this.hoverTileX, 0.5, e.mapWidth - 0.5);
    const ty = clamp(this.hoverTileY, 0.5, e.mapHeight - 0.5);

    let anyInRange = false;
    let maxSplash = 0.55;
    for (let i = 0; i < artillery.length; i++) {
      const u = artillery[i];
      const stats = e.getResolvedUnitStats(humanId, u.type);
      const d = Math.hypot(tx - u.x, ty - u.y);
      if (d <= stats.range && d >= stats.minRange) {
        anyInRange = true;
      }
      let splash = UNITS[u.type].splashRadius ?? 0.55;
      if (u.type === 'trebuchet' && hasWarwolf) {
        splash = Math.max(splash, 1.5);
      }
      if (splash > maxSplash) maxSplash = splash;
    }

    const ringCol = anyInRange ? 0xff5a36 : 0xfbbf24;
    const coreCol = anyInRange ? 0xffd166 : 0xfff0b3;

    // Blast radius footprint + crisp dark backing
    this.drawTileRing(g, tx, ty, maxSplash, 0x120b08, 4.0, 0.65, 0, false);
    this.drawTileRing(g, tx, ty, maxSplash, ringCol, 2.1, 0.92, 0.16, false);

    // Crosshair ticks and center pip in terrain-following isometric ground plane
    const at = (x: number, y: number) =>
      tileToScreen(x, y, this.terrain.getElevationAt(x, y));
    const center = at(tx, ty);
    const inner = Math.max(0.22, maxSplash * 0.32);
    const outer = maxSplash + 0.32;
    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of dirs) {
      const p0 = at(clamp(tx + dx * inner, 0.25, e.mapWidth - 0.25), clamp(ty + dy * inner, 0.25, e.mapHeight - 0.25));
      const p1 = at(clamp(tx + dx * outer, 0.25, e.mapWidth - 0.25), clamp(ty + dy * outer, 0.25, e.mapHeight - 0.25));
      g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y).stroke({ width: 4.0, color: 0x120b08, alpha: 0.72, cap: 'round' });
      g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y).stroke({ width: 2.0, color: coreCol, alpha: 0.96, cap: 'round' });
    }
    g.ellipse(center.x, center.y, 4.5, 2.3)
      .fill({ color: ringCol, alpha: 0.92 })
      .stroke({ width: 1.4, color: 0x120b08, alpha: 0.85 });
  }

  private renderDragBox(): void {
    const g = this.dragBoxGraphics;
    g.clear();
    if (!this.isDraggingBox) return;

    const x = Math.min(this.dragStartX, this.pointerScreenX);
    const y = Math.min(this.dragStartY, this.pointerScreenY);
    const w = Math.abs(this.pointerScreenX - this.dragStartX);
    const h = Math.abs(this.pointerScreenY - this.dragStartY);
    if (w < 2 && h < 2) return;

    // Dark outer shadow frame + crisp AoE2 imperial gold marquee border
    g.rect(x - 1, y - 1, w + 2, h + 2).stroke({ width: 2.4, color: 0x120e08, alpha: 0.72 });
    g.rect(x, y, w, h)
      .fill({ color: 0xf2cf66, alpha: 0.14 })
      .stroke({ width: 1.5, color: 0xf6d878, alpha: 0.96 });
  }

  private updateCursorStyle(): void {
    const canvas = this.app?.canvas;
    if (!canvas) return;
    if (this.isPanningDrag) {
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (this.workerPick) {
      canvas.style.cursor = 'pointer';
      return;
    }
    switch (this.mode.kind) {
      case 'build':
        canvas.style.cursor = 'cell';
        break;
      case 'deploy':
      case 'attack_move':
      case 'attack_ground':
      case 'patrol':
      case 'rally':
        canvas.style.cursor = 'crosshair';
        break;
      case 'garrison':
        canvas.style.cursor = 'alias';
        break;
      default:
        canvas.style.cursor = 'default';
        break;
    }
  }

  // ============================================================================
  // Selection Maintenance & Helpers
  // ============================================================================

  private pruneSelection(): void {
    if (!this.engine || this.selectedIds.length === 0) return;
    let dirty = false;
    const kept: number[] = [];

    for (let i = 0; i < this.selectedIds.length; i++) {
      const id = this.selectedIds[i];
      if (this.entities.isEntityVisibleToHuman(id)) {
        kept.push(id);
      } else {
        dirty = true;
      }
    }

    if (dirty) {
      this.selectedIds = kept;
      this.selectedSet = new Set(kept);
      if (this.mode.kind === 'deploy' && !kept.length) this.cancelMode();
      if (
        this.mode.kind === 'attack_ground' &&
        !this.getSelectedFriendlyUnits().some((u) => canAttackGround(u.type))
      ) {
        this.cancelMode();
      }
      this.callbacks.onSelectionChange?.(this.selectedIds.slice());
    }
  }

  private getSelectedFriendlyUnits(): UnitEntity[] {
    if (!this.engine) return [];
    const humanId = this.engine.humanPlayerId;
    const out: UnitEntity[] = [];
    for (let i = 0; i < this.selectedIds.length; i++) {
      const u = this.engine.units.get(this.selectedIds[i]);
      if (u && u.ownerId === humanId && u.garrisonedInId === null) {
        out.push(u);
      }
    }
    return out;
  }

  private getSelectedFriendlyBuildings(): BuildingEntity[] {
    if (!this.engine) return [];
    const humanId = this.engine.humanPlayerId;
    const out: BuildingEntity[] = [];
    for (let i = 0; i < this.selectedIds.length; i++) {
      const b = this.engine.buildings.get(this.selectedIds[i]);
      if (b && b.ownerId === humanId) {
        out.push(b);
      }
    }
    return out;
  }

  private getPlayerTeam(playerId: number): number {
    if (!this.engine) return -1;
    const p = this.engine.players.find((pl) => pl.id === playerId);
    return p ? p.team : -1;
  }

  private isFriendlyOwner(ownerId: number): boolean {
    if (!this.engine) return false;
    const humanId = this.engine.humanPlayerId;
    if (ownerId === humanId) return true;
    const myTeam = this.getPlayerTeam(humanId);
    const otherTeam = this.getPlayerTeam(ownerId);
    return myTeam >= 0 && otherTeam === myTeam;
  }

  private isFriendlyTarget(entity: { kind: 'unit'; ownerId: number; npc?: { factionId: number } } | { kind: 'building'; ownerId: number }): boolean {
    const factionId = entity.kind === 'unit' && entity.npc ? entity.npc.factionId : entity.ownerId;
    return this.isFriendlyOwner(factionId);
  }

  private playAudio(soundName: Parameters<ISoundEngine['play']>[0]['sound'], x?: number, y?: number): void {
    if (!this.sound) return;
    const vp = this.getViewport();
    this.sound.play({ sound: soundName, x, y }, vp.centerTileX, vp.centerTileY);
  }

  // ============================================================================
  // Mouse, Wheel & Keyboard Input Handling
  // ============================================================================

  private attachInputListeners(canvas: HTMLCanvasElement): void {
    const capturePointer = (pointerId: number): void => {
      try {
        canvas.setPointerCapture(pointerId);
      } catch {
        // Synthetic or unsupported pointer events may not allow capture
      }
    };

    const releasePointer = (pointerId: number): void => {
      try {
        if (canvas.hasPointerCapture(pointerId)) {
          canvas.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore if capture was already released
      }
    };

    this.boundContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    this.boundWindowContextMenu = (e: MouseEvent) => {
      if (this.isRightDown || this.suppressContextMenu) {
        e.preventDefault();
        if (!this.isRightDown) {
          this.suppressContextMenu = false;
        }
      }
    };

    this.boundPointerDown = (e: PointerEvent) => {
      this.sound?.unlock();
      const { sx, sy } = this.getCanvasPointerCoords(canvas, e);
      this.pointerScreenX = sx;
      this.pointerScreenY = sy;
      this.pointerInside = true;
      this.updateHoverTileFromScreen(sx, sy);

      // Middle-mouse drag OR Alt+Left-drag => immediate smooth camera pan
      if (e.button === 1 || (e.button === 0 && e.altKey)) {
        if (this.isRightDown || this.isPanningDrag) return;
        e.preventDefault();
        this.isPanningDrag = true;
        this.panButton = e.button;
        this.panPointerId = e.pointerId;
        this.panLastScreenX = sx;
        this.panLastScreenY = sy;
        this.zoomAnchorScreenX = null;
        this.zoomAnchorScreenY = null;
        capturePointer(e.pointerId);
        this.updateCursorStyle();
        return;
      }

      // Left-click / drag selection or wall-line drag start
      if (e.button === 0) {
        if (this.isPanningDrag || this.isRightDown) return;
        if (this.mode.kind === 'deploy') {
          e.preventDefault();
          this.deploymentStart = { x:this.hoverTileX, y:this.hoverTileY };
          this.isLeftDown = true;
          capturePointer(e.pointerId);
          return;
        }
        if (this.mode.kind === 'build' && this.isDraggableWallBuild(this.mode.buildingType)) {
          this.isLeftDown = true;
          this.isWallDragging = true;
          this.wallDragPointerId = e.pointerId;
          this.wallDragStartTileX = Math.floor(this.hoverTileX);
          this.wallDragStartTileY = Math.floor(this.hoverTileY);
          this.wallDragEndTileX = this.wallDragStartTileX;
          this.wallDragEndTileY = this.wallDragStartTileY;
          capturePointer(e.pointerId);
          return;
        }
        this.isLeftDown = true;
        this.isDraggingBox = false;
        this.dragStartX = sx;
        this.dragStartY = sy;
        return;
      }

      // Right-click: cancel active wall drag; otherwise quick tap => smart context order, hold & drag => smooth map pan
      if (e.button === 2) {
        if (this.mode.kind === 'deploy') {
          e.preventDefault();
          this.cancelMode();
          releasePointer(e.pointerId);
          return;
        }
        if (this.isWallDragging) {
          e.preventDefault();
          if (this.wallDragPointerId !== null) {
            releasePointer(this.wallDragPointerId);
          }
          this.isWallDragging = false;
          this.wallDragPointerId = null;
          this.wallDragPreview = null;
          this.isLeftDown = false;
          this.suppressContextMenu = true;
          window.setTimeout(() => {
            if (!this.isRightDown) this.suppressContextMenu = false;
          }, 0);
          this.playAudio('ui_click');
          this.callbacks.onModeChange?.(this.mode);
          return;
        }
        if (this.isPanningDrag || this.isLeftDown) return;
        e.preventDefault();
        this.isRightDown = true;
        this.rightDownScreenX = sx;
        this.rightDownScreenY = sy;
        this.rightDownAltKey = e.altKey;
        this.panLastScreenX = sx;
        this.panLastScreenY = sy;
        this.panPointerId = e.pointerId;
        this.suppressContextMenu = true;
        capturePointer(e.pointerId);
      }
    };

    this.boundPointerMove = (e: PointerEvent) => {
      const { sx, sy } = this.getCanvasPointerCoords(canvas, e);
      const rect = canvas.getBoundingClientRect();
      // Only treat pointer as inside the live battlefield canvas when hovering the canvas itself,
      // NOT when clicking/hovering over HUD panels, top bar, minimap, or modals.
      const overCanvas = e.target === canvas;
      this.pointerInside =
        overCanvas &&
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      this.hasPointerPos = true;
      this.pointerOutEdgeX = 0;
      this.pointerOutEdgeY = 0;
      this.pointerOverInteractiveHud = isInteractiveHudTarget(e.target, canvas);
      this.pointerHudDrag = (e.buttons & 1) !== 0 && !this.isLeftDown && !this.isWallDragging;
      this.pointerScreenX = sx;
      this.pointerScreenY = sy;

      // Transition right-click hold into map drag-pan once moved past drag threshold
      if (
        this.isRightDown &&
        !this.isPanningDrag &&
        (this.panPointerId === null || e.pointerId === this.panPointerId)
      ) {
        const dist = Math.hypot(sx - this.rightDownScreenX, sy - this.rightDownScreenY);
        if (dist >= DRAG_THRESHOLD_PX) {
          this.isPanningDrag = true;
          this.panButton = 2;
          this.zoomAnchorScreenX = null;
          this.zoomAnchorScreenY = null;
          this.updateCursorStyle();
        } else {
          return;
        }
      }

      if (this.isPanningDrag) {
        if (this.panPointerId !== null && e.pointerId !== this.panPointerId) {
          return;
        }
        const dx = sx - this.panLastScreenX;
        const dy = sy - this.panLastScreenY;
        this.panLastScreenX = sx;
        this.panLastScreenY = sy;
        this.camWorldX -= dx / this.zoom;
        this.camWorldY -= dy / this.zoom;
        this.clampCameraToMap();
        this.applyWorldTransform();
        return;
      }

      if (
        this.isWallDragging &&
        (this.wallDragPointerId === null || e.pointerId === this.wallDragPointerId)
      ) {
        this.updateHoverTileFromScreen(sx, sy);
        this.wallDragEndTileX = Math.floor(this.hoverTileX);
        this.wallDragEndTileY = Math.floor(this.hoverTileY);
        return;
      }

      if (this.isLeftDown && this.mode.kind === 'normal') {
        const dist = Math.hypot(sx - this.dragStartX, sy - this.dragStartY);
        if (dist >= DRAG_THRESHOLD_PX) {
          this.isDraggingBox = true;
        }
      }

      if (this.pointerInside) {
        this.updateHoverTileFromScreen(sx, sy);
      }
    };

    this.boundPointerUp = (e: PointerEvent) => {
      const { sx, sy } = this.getCanvasPointerCoords(canvas, e);
      this.pointerScreenX = sx;
      this.pointerScreenY = sy;
      this.pointerHudDrag = false;

      // Right mouse release: finish map pan OR execute AoE2 smart right-click command
      if (
        e.button === 2 &&
        this.isRightDown &&
        (this.panPointerId === null || e.pointerId === this.panPointerId)
      ) {
        releasePointer(e.pointerId);
        const wasRightPanning = this.isPanningDrag && this.panButton === 2;
        const altKey = e.altKey || this.rightDownAltKey;
        this.isRightDown = false;
        this.panPointerId = null;

        // Keep contextmenu suppressed through the browser's immediate post-mouseup event
        window.setTimeout(() => {
          if (!this.isRightDown) {
            this.suppressContextMenu = false;
          }
        }, 0);

        if (wasRightPanning) {
          this.isPanningDrag = false;
          this.panButton = -1;
          const rect = canvas.getBoundingClientRect();
          const underCursor =
            typeof document !== 'undefined' && typeof document.elementFromPoint === 'function'
              ? document.elementFromPoint(e.clientX, e.clientY)
              : canvas;
          this.pointerInside =
            underCursor === canvas &&
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom;
          this.updateCursorStyle();
          if (this.pointerInside) {
            this.updateHoverTileFromScreen(sx, sy);
          }
        } else {
          this.handleRightClick(sx, sy, altKey, e.shiftKey);
        }
        return;
      }

      if (
        this.isPanningDrag &&
        e.button === this.panButton &&
        (this.panPointerId === null || e.pointerId === this.panPointerId)
      ) {
        releasePointer(e.pointerId);
        this.isPanningDrag = false;
        this.panButton = -1;
        this.panPointerId = null;
        const rect = canvas.getBoundingClientRect();
        const underCursor =
          typeof document !== 'undefined' && typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(e.clientX, e.clientY)
            : canvas;
        this.pointerInside =
          underCursor === canvas &&
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        this.updateCursorStyle();
        return;
      }

      if (
        e.button === 0 &&
        this.isWallDragging &&
        (this.wallDragPointerId === null || e.pointerId === this.wallDragPointerId)
      ) {
        releasePointer(e.pointerId);
        this.updateHoverTileFromScreen(sx, sy);
        this.wallDragEndTileX = Math.floor(this.hoverTileX);
        this.wallDragEndTileY = Math.floor(this.hoverTileY);

        const startX = this.wallDragStartTileX;
        const startY = this.wallDragStartTileY;
        const endX = this.wallDragEndTileX;
        const endY = this.wallDragEndTileY;
        this.isWallDragging = false;
        this.wallDragPointerId = null;
        this.wallDragPreview = null;
        this.isLeftDown = false;

        this.completeWallLinePlacement(
          startX,
          startY,
          endX,
          endY,
          e.ctrlKey || e.shiftKey || e.metaKey
        );
        return;
      }

      if (e.button === 0 && this.isLeftDown) {
        if (this.mode.kind === 'deploy' && this.deploymentStart) {
          releasePointer(e.pointerId);
          this.updateHoverTileFromScreen(sx,sy);
          const order = this.deploymentOrder();
          if (order && this.engine && !this.callbacks.isModalOpen?.()) {
            this.engine.issueCommand({ type:'move', playerId:this.engine.humanPlayerId,
              unitIds:order.units.map(u=>u.id), x:order.x, y:order.y, front:order.front });
          }
          this.cancelMode();
          return;
        }
        const wasDragging = this.isDraggingBox;
        this.isLeftDown = false;
        this.isDraggingBox = false;

        if (wasDragging) {
          this.completeDragBoxSelection(e.shiftKey);
        } else {
          this.handleLeftClick(sx, sy, e.shiftKey, e.ctrlKey || e.metaKey);
        }
      }
    };

    this.boundPointerCancel = (e: PointerEvent) => {
      this.deploymentStart = null;
      if (this.panPointerId === e.pointerId || this.wallDragPointerId === e.pointerId) {
        releasePointer(e.pointerId);
      }
      this.isLeftDown = false;
      this.isWallDragging = false;
      this.wallDragPointerId = null;
      this.wallDragPreview = null;
      this.isRightDown = false;
      this.isDraggingBox = false;
      this.isPanningDrag = false;
      this.panButton = -1;
      this.panPointerId = null;
      this.suppressContextMenu = false;
      this.updateCursorStyle();
    };

    this.boundPointerLeave = () => {
      this.pointerInside = false;
    };

    this.boundDocumentMouseLeave = (e: MouseEvent) => {
      this.pointerInside = false;
      this.pointerHudDrag = false;
      if (
        !this.hasPointerPos ||
        this.callbacks.isModalOpen?.() ||
        this.isPanningDrag ||
        this.isDraggingBox
      ) {
        this.pointerOutEdgeX = 0;
        this.pointerOutEdgeY = 0;
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const { outEdgeX, outEdgeY } = detectViewportExitEdge(
        e.clientX,
        e.clientY,
        rect.left,
        rect.top,
        rect.right,
        rect.bottom
      );
      this.pointerOutEdgeX = outEdgeX;
      this.pointerOutEdgeY = outEdgeY;
    };

    this.boundVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        this.hasPointerPos = false;
        this.pointerOutEdgeX = 0;
        this.pointerOutEdgeY = 0;
        this.pointerHudDrag = false;
        this.pointerInside = false;
      }
    };

    const street = (sx: number, sy: number) => {
      const engine = this.engine, origin = engine?.config.townOrigin;
      if (!origin || !engine || engine.players[engine.humanPlayerId]?.civ !== 'turkiye' ||
          this.mode.kind !== 'normal' || this.callbacks.isModalOpen?.() || !this.callbacks.onStreet) return false;
      const pt = screenToTile(sx, sy, (x,y) => this.terrain.getElevationAt(x,y));
      if (Math.abs(pt.x-origin.x-68) > 58 || Math.abs(pt.y-origin.y-68) > 49) return false;
      this.keysDown.clear();
      this.callbacks.onStreet(pt.x, pt.y);
      return true;
    };

    this.boundWheel = (e: WheelEvent) => {
      e.preventDefault();

      // Holding Shift or Ctrl + Mouse Wheel while placing a Gate rotates its orientation
      if (
        (e.shiftKey || e.ctrlKey) &&
        this.mode.kind === 'build' &&
        this.mode.buildingType === 'gate'
      ) {
        this.rotateGatePlacement();
        return;
      }

      const { sx, sy } = this.getCanvasPointerCoords(canvas, e);
      const worldPt = this.screenToWorld(sx, sy);

      this.zoomAnchorScreenX = sx;
      this.zoomAnchorScreenY = sy;
      this.zoomAnchorWorldX = worldPt.x;
      this.zoomAnchorWorldY = worldPt.y;

      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const origin = this.engine?.config.townOrigin;
      if (
        e.deltaY < 0 &&
        origin &&
        this.mode.kind === 'normal' &&
        !this.callbacks.isModalOpen?.() &&
        this.targetZoom >= MAX_ZOOM * 0.96 &&
        this.zoom >= MAX_ZOOM * 0.86
      ) {
        const tile = screenToTile(worldPt.x, worldPt.y, (x, y) => this.terrain.getElevationAt(x, y));
        const inCity =
          tile.x >= origin.x - 12 &&
          tile.y >= origin.y - 12 &&
          tile.x <= origin.x + TOWN_PLAN.size + 12 &&
          tile.y <= origin.y + TOWN_PLAN.size + 12;
        if (inCity) {
          this.zoomInCharge++;
          if (this.zoomInCharge >= 2) {
            this.zoomInCharge = 0;
            this.triggerZoomIntoCity(tile.x, tile.y);
            return;
          }
        }
      } else {
        this.zoomInCharge = 0;
      }
      this.targetZoom = clamp(this.targetZoom * factor, this.minZoom, MAX_ZOOM);
    };

    this.boundKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if (e.code === 'F2' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && street(this.camWorldX, this.camWorldY)) {
        e.preventDefault();
        return;
      }

      // Rotate Gate placement with R or Tab
      if (
        this.mode.kind === 'build' &&
        this.mode.buildingType === 'gate' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (e.code === 'KeyR' || e.code === 'Tab')
      ) {
        e.preventDefault();
        this.rotateGatePlacement();
        return;
      }

      // Esc cancels special interaction mode or clears selection
      if (e.code === 'Escape') {
        if (this.mode.kind !== 'normal') {
          this.cancelMode();
          this.playAudio('ui_click');
        } else if (this.selectedIds.length > 0) {
          this.setSelection([]);
        }
        return;
      }

      // Quick zoom-in into 3D street view (Z) when in the Turkish city
      if (
        !e.defaultPrevented &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.code === 'KeyZ' &&
        this.mode.kind === 'normal' &&
        this.engine?.config.townOrigin &&
        !this.callbacks.isModalOpen?.()
      ) {
        e.preventDefault();
        const origin = this.engine.config.townOrigin;
        const vp = this.getViewport();
        const inCity =
          vp.centerTileX >= origin.x - 12 &&
          vp.centerTileY >= origin.y - 12 &&
          vp.centerTileX <= origin.x + TOWN_PLAN.size + 12 &&
          vp.centerTileY <= origin.y + TOWN_PLAN.size + 12;
        this.triggerZoomIntoCity(
          inCity ? vp.centerTileX : origin.x + 68,
          inCity ? vp.centerTileY : origin.y + 68,
          true,
        );
        return;
      }

      // Control groups: Ctrl+0..9 assigns, 0..9 recalls (double-tap centers camera!)
      const digitMatch = /^Digit([0-9])$/.exec(e.code);
      if (digitMatch && !e.altKey && !e.metaKey) {
        const groupNum = Number(digitMatch[1]);
        if (e.ctrlKey) {
          e.preventDefault();
          this.assignControlGroup(groupNum);
          return;
        }
        if (!e.shiftKey) {
          this.recallControlGroup(groupNum);
          return;
        }
      }

      // Camera pan keys: Arrow keys always pan; WASD pans when no modifier & not consumed by UI hotkey
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        this.keysDown.add(e.code);
        return;
      }

      // Tactical ability hotkey (V) when player units are selected and HUD did not consume it
      if (
        !e.defaultPrevented &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.code === 'KeyV' &&
        this.engine
      ) {
        const ownedUnits = this.getSelectedFriendlyUnits();
        if (ownedUnits.length > 0) {
          e.preventDefault();
          this.engine.issueCommand({
            type: 'use_ability',
            playerId: this.engine.humanPlayerId,
            unitIds: ownedUnits.map((u) => u.id),
          });
          this.playAudio('ui_click');
          return;
        }
      }

      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.defaultPrevented &&
        (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD')
      ) {
        this.keysDown.add(e.code);
      }
    };

    this.boundKeyUp = (e: KeyboardEvent) => {
      this.keysDown.delete(e.code);
    };

    this.boundWindowBlur = () => {
      this.deploymentStart = null;
      this.keysDown.clear();
      this.isLeftDown = false;
      this.isWallDragging = false;
      this.wallDragPointerId = null;
      this.wallDragPreview = null;
      this.isRightDown = false;
      this.isDraggingBox = false;
      this.isPanningDrag = false;
      this.panButton = -1;
      this.panPointerId = null;
      this.suppressContextMenu = false;
      this.pointerInside = false;
      this.hasPointerPos = false;
      this.pointerOverInteractiveHud = false;
      this.pointerHudDrag = false;
      this.pointerOutEdgeX = 0;
      this.pointerOutEdgeY = 0;
      this.updateCursorStyle();
    };

    canvas.addEventListener('contextmenu', this.boundContextMenu);
    canvas.addEventListener('pointerdown', this.boundPointerDown);
    canvas.addEventListener('pointerleave', this.boundPointerLeave);
    canvas.addEventListener('wheel', this.boundWheel, { passive: false });
    window.addEventListener('contextmenu', this.boundWindowContextMenu);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerCancel);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundWindowBlur);
    if (typeof document !== 'undefined') {
      document.documentElement.addEventListener('mouseleave', this.boundDocumentMouseLeave);
      document.addEventListener('visibilitychange', this.boundVisibilityChange);
    }
  }

  private detachInputListeners(): void {
    const canvas = this.app?.canvas;
    if (canvas) {
      if (this.boundContextMenu) canvas.removeEventListener('contextmenu', this.boundContextMenu);
      if (this.boundPointerDown) canvas.removeEventListener('pointerdown', this.boundPointerDown);
      if (this.boundPointerLeave) canvas.removeEventListener('pointerleave', this.boundPointerLeave);
      if (this.boundWheel) canvas.removeEventListener('wheel', this.boundWheel);
    }
    if (this.boundWindowContextMenu) {
      window.removeEventListener('contextmenu', this.boundWindowContextMenu);
    }
    if (this.boundPointerMove) window.removeEventListener('pointermove', this.boundPointerMove);
    if (this.boundPointerUp) window.removeEventListener('pointerup', this.boundPointerUp);
    if (this.boundPointerCancel) window.removeEventListener('pointercancel', this.boundPointerCancel);
    if (this.boundKeyDown) window.removeEventListener('keydown', this.boundKeyDown);
    if (this.boundKeyUp) window.removeEventListener('keyup', this.boundKeyUp);
    if (this.boundWindowBlur) window.removeEventListener('blur', this.boundWindowBlur);
    if (typeof document !== 'undefined') {
      if (this.boundDocumentMouseLeave) {
        document.documentElement.removeEventListener('mouseleave', this.boundDocumentMouseLeave);
      }
      if (this.boundVisibilityChange) {
        document.removeEventListener('visibilitychange', this.boundVisibilityChange);
      }
    }
  }

  private getCanvasPointerCoords(
    canvas: HTMLCanvasElement,
    e: { clientX: number; clientY: number }
  ): { sx: number; sy: number } {
    const rect = canvas.getBoundingClientRect();
    return {
      sx: e.clientX - rect.left,
      sy: e.clientY - rect.top,
    };
  }

  private updateHoverTileFromScreen(sx: number, sy: number): void {
    const world = this.screenToWorld(sx, sy);
    const tile = screenToTile(world.x, world.y, (tx, ty) => this.terrain.getElevationAt(tx, ty));
    this.hoverTileX = tile.x;
    this.hoverTileY = tile.y;

    const ix = Math.floor(tile.x);
    const iy = Math.floor(tile.y);
    if (ix !== this.lastNotifiedTileX || iy !== this.lastNotifiedTileY) {
      this.lastNotifiedTileX = ix;
      this.lastNotifiedTileY = iy;
      this.callbacks.onHoverTileChange?.(ix, iy);
    }
  }

  private triggerZoomIntoCity(tileX: number, tileY: number, preferSelected = false): void {
    const engine = this.engine;
    if (!engine || !this.callbacks.onZoomIntoCity) return;

    const isControllable = (u: UnitEntity): boolean => {
      if (
        u.ownerId !== engine.humanPlayerId ||
        u.hp <= 0 ||
        u.garrisonedInId !== null ||
        u.npc ||
        u.type === 'civilian' ||
        u.visit?.inside
      ) {
        return false;
      }
      const spec = getUnitVisualSpec(u.type);
      return spec.kind === 'human' || spec.kind === 'mounted';
    };

    let targetX = tileX;
    let targetY = tileY;
    let unitId: number | null = null;

    // 1. If friendly soldier(s) or a villager are selected (and either requested via Z or nearby), drive the closest selected controllable unit!
    if (this.selectedIds.length >= 1) {
      let bestSelDist = preferSelected ? Infinity : 14;
      for (const id of this.selectedIds) {
        const sel = engine.units.get(id);
        if (!sel || !isControllable(sel)) continue;
        const d = Math.hypot(sel.x - tileX, sel.y - tileY);
        if (d < bestSelDist) {
          bestSelDist = d;
          unitId = sel.id;
          targetX = sel.x;
          targetY = sel.y;
        }
      }
    }

    // 2. Otherwise, bind to the closest friendly controllable soldier or villager within cursor reach so you step directly into their boots.
    if (unitId === null) {
      let bestDist = preferSelected ? 8.0 : 5.5;
      for (const u of engine.units.values()) {
        if (!isControllable(u)) continue;
        const d = Math.hypot(u.x - tileX, u.y - tileY);
        if (d < bestDist) {
          bestDist = d;
          unitId = u.id;
          targetX = u.x;
          targetY = u.y;
        }
      }
    }

    this.followId = null;
    this.keysDown.clear();
    this.zoomAnchorScreenX = null;
    this.zoomAnchorScreenY = null;
    this.callbacks.onZoomIntoCity({ tileX: targetX, tileY: targetY, unitId });
  }

  // ============================================================================
  // Left-Click, Drag-Box, Double-Click & Mode Execution
  // ============================================================================

  private completeWallLinePlacement(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    keepBuildMode: boolean
  ): void {
    const engine = this.engine;
    if (!engine || this.mode.kind !== 'build' || !this.isDraggableWallBuild(this.mode.buildingType)) {
      return;
    }

    const bType = this.mode.buildingType;
    const villagers = this.getSelectedFriendlyUnits().filter((u) => u.type === 'villager');
    if (villagers.length === 0) {
      this.playAudio('error', startX, startY);
      this.cancelMode();
      return;
    }

    const tiles = computeWallLineTiles(
      startX,
      startY,
      endX,
      endY,
      engine.mapWidth,
      engine.mapHeight
    );
    const ok = engine.issueCommand({
      type: 'build_wall_line',
      playerId: engine.humanPlayerId,
      villagerIds: villagers.map((v) => v.id),
      buildingType: bType,
      tiles,
      queue: keepBuildMode,
    });

    if (ok) {
      const mid = tiles[Math.floor(tiles.length * 0.5)] ?? { tileX: startX, tileY: startY };
      this.entities.addLocalEffect('dust', mid.tileX + 0.5, mid.tileY + 0.5, '#d4bc8e', undefined, 0.55);
      this.playAudio('build_hammer', mid.tileX + 0.5, mid.tileY + 0.5);
      if (!keepBuildMode) {
        this.setMode({ kind: 'normal' });
      } else {
        this.callbacks.onModeChange?.(this.mode);
      }
    } else {
      this.playAudio('error', startX, startY);
      this.callbacks.onModeChange?.(this.mode);
    }
  }

  private handleLeftClick(sx: number, sy: number, shiftKey: boolean, ctrlKey = false): void {
    const engine = this.engine;
    if (!engine) return;

    const humanId = engine.humanPlayerId;
    this.updateHoverTileFromScreen(sx, sy);
    const world = this.screenToWorld(sx, sy);
    const tile = screenToTile(world.x, world.y, (tx, ty) => this.terrain.getElevationAt(tx, ty));
    const hit = this.entities.hitTest(world.x, world.y);

    if (this.workerPick) {
      const done = this.workerPick;
      this.pickWorker(null);
      done(hit?.kind === 'unit' && hit.entity.ownerId === humanId && hit.entity.type === 'villager' ? hit.id : null);
      return;
    }

    // Handle active interaction modes first
    if (this.mode.kind === 'build') {
      const bType = this.mode.buildingType;
      const { tileX, tileY } = this.getSnappedBuildOrigin(bType);
      const villagers = this.getSelectedFriendlyUnits().filter((u) => u.type === 'villager');

      if (villagers.length === 0) {
        this.playAudio('error', tileX, tileY);
        this.cancelMode();
        return;
      }

      const keepBuildMode = ctrlKey || shiftKey;
      const gateOrientation =
        bType === 'gate' ? this.resolveGateOrientationAt(tileX, tileY) : undefined;

      const ok = engine.issueCommand({
        type: 'build_place',
        playerId: humanId,
        villagerIds: villagers.map((v) => v.id),
        buildingType: bType,
        tileX,
        tileY,
        gateOrientation,
        queue: keepBuildMode,
      });

      if (ok) {
        const { w, h } = plotOf(bType, engine.players[humanId]?.civ, BUILDINGS[bType].size);
        this.entities.addLocalEffect('dust', tileX + w * 0.5, tileY + h * 0.5, '#d4bc8e', undefined, 0.55);
        this.playAudio('build_hammer', tileX + w * 0.5, tileY + h * 0.5);
        // Holding Ctrl or Shift keeps build mode active for rapid multi-building placement!
        if (!keepBuildMode) {
          this.setMode({ kind: 'normal' });
        }
      } else {
        this.playAudio('error', tileX, tileY);
      }
      return;
    }

    if (this.mode.kind === 'attack_move') {
      this.chaining = shiftKey;
      const units = this.getSelectedFriendlyUnits();
      if (units.length > 0) {
        this.order(engine, {
          type: 'move',
          playerId: humanId,
          unitIds: units.map((u) => u.id),
          x: clamp(tile.x, 0.5, engine.mapWidth - 0.5),
          y: clamp(tile.y, 0.5, engine.mapHeight - 0.5),
          formation: this.formation,
          attackMove: true,
        });
        this.entities.addLocalEffect('attack_marker', tile.x, tile.y, '#ff4848', undefined, 0.7);
        this.playAudio('attack_order', tile.x, tile.y);
      }
      // Hold Shift to lay down a whole route.
      if (!shiftKey) this.setMode({ kind: 'normal' });
      return;
    }

    if (this.mode.kind === 'attack_ground') {
      this.chaining = shiftKey;
      const artillery = this.getSelectedFriendlyUnits().filter((u) => canAttackGround(u.type));
      if (artillery.length > 0) {
        const tx = clamp(tile.x, 0.5, engine.mapWidth - 0.5);
        const ty = clamp(tile.y, 0.5, engine.mapHeight - 0.5);
        this.order(engine, {
          type: 'attack_ground',
          playerId: humanId,
          unitIds: artillery.map((u) => u.id),
          x: tx,
          y: ty,
        });
        this.entities.addLocalEffect('attack_marker', tx, ty, '#ff5c38', undefined, 0.85);
        this.playAudio('attack_order', tx, ty);
      }
      if (!shiftKey) this.setMode({ kind: 'normal' });
      return;
    }

    if (this.mode.kind === 'patrol') {
      this.chaining = shiftKey;
      const units = this.getSelectedFriendlyUnits();
      if (units.length > 0) {
        this.order(engine, {
          type: 'patrol',
          playerId: humanId,
          unitIds: units.map((u) => u.id),
          x: clamp(tile.x, 0.5, engine.mapWidth - 0.5),
          y: clamp(tile.y, 0.5, engine.mapHeight - 0.5),
        });
        this.entities.addLocalEffect('move_marker', tile.x, tile.y, '#5cf268', undefined, 0.7);
        this.playAudio('move_order', tile.x, tile.y);
      }
      // Hold Shift to lay down a whole route.
      if (!shiftKey) this.setMode({ kind: 'normal' });
      return;
    }

    if (this.mode.kind === 'garrison') {
      const units = this.getSelectedFriendlyUnits();
      const validBuildingTarget =
        hit &&
        hit.kind === 'building' &&
        hit.entity.ownerId === humanId &&
        hit.entity.constructed &&
        (BUILDINGS[hit.entity.type].garrisonCapacity ?? 0) > 0;
      const validRamTarget =
        hit &&
        hit.kind === 'unit' &&
        hit.entity.ownerId === humanId &&
        (UNITS[hit.entity.type].garrisonCapacity ?? 0) > 0;

      if (units.length > 0 && (validBuildingTarget || validRamTarget)) {
        engine.issueCommand({
          type: 'garrison',
          playerId: humanId,
          unitIds: units.map((u) => u.id),
          targetBuildingId: hit.id,
        });
        this.entities.addLocalEffect('move_marker', tile.x, tile.y, '#7bff6b', undefined, 0.65);
        this.playAudio('move_order', tile.x, tile.y);
        this.setMode({ kind: 'normal' });
      } else {
        this.playAudio('error', tile.x, tile.y);
      }
      return;
    }

    if (this.mode.kind === 'rally') {
      const buildings = this.getSelectedFriendlyBuildings();
      const targetEntityId =
        hit && (hit.kind === 'resource' || hit.kind === 'building') ? hit.id : undefined;
      for (const b of buildings) {
        engine.issueCommand({
          type: 'set_rally',
          playerId: humanId,
          buildingId: b.id,
          x: clamp(tile.x, 0.5, engine.mapWidth - 0.5),
          y: clamp(tile.y, 0.5, engine.mapHeight - 0.5),
          targetEntityId,
        });
      }
      this.entities.addLocalEffect('move_marker', tile.x, tile.y, '#ffe078', undefined, 0.65);
      this.playAudio('ui_click', tile.x, tile.y);
      this.setMode({ kind: 'normal' });
      return;
    }

    // Normal mode selection (single click, Shift+toggle, and Double-Click unit-type selection)
    if (!hit) {
      const place = openPlaceAt(engine.buildings.values(), tile.x, tile.y);
      if (place && !shiftKey && engine.buildings.get(place.buildingId)?.ownerId === humanId) this.callbacks.onPlaces?.([place], null, sx, sy);
      if (!shiftKey) {
        this.setSelection([]);
      }
      this.lastClickUnitType = null;
      return;
    }

    const now = performance.now();
    const isDoubleClick =
      hit.kind === 'unit' &&
      hit.entity.ownerId === humanId &&
      this.lastClickUnitType === hit.entity.type &&
      now - this.lastClickTime <= DOUBLE_CLICK_MS &&
      Math.hypot(sx - this.lastClickScreenX, sy - this.lastClickScreenY) <= DOUBLE_CLICK_DIST_PX;

    this.lastClickTime = now;
    this.lastClickScreenX = sx;
    this.lastClickScreenY = sy;
    this.lastClickUnitType = hit.kind === 'unit' && hit.entity.ownerId === humanId ? hit.entity.type : null;

    if (isDoubleClick && hit.kind === 'unit') {
      const sameType = this.entities.queryVisibleFriendlyUnitsByType(
        hit.entity.type,
        this.getWorldViewportRect()
      );
      const ids = sameType.map((u) => u.id);
      if (shiftKey) {
        const merged = new Set(this.getSelectedFriendlyUnits().map((u) => u.id));
        for (const id of ids) merged.add(id);
        this.setSelection(Array.from(merged));
      } else {
        this.setSelection(ids);
      }
      this.playSelectionSoundForHit(hit);
      return;
    }

    if (shiftKey && hit.kind === 'unit' && hit.entity.ownerId === humanId) {
      const currentFriendlyUnits = this.getSelectedFriendlyUnits().map((u) => u.id);
      const idx = currentFriendlyUnits.indexOf(hit.id);
      if (idx >= 0) {
        currentFriendlyUnits.splice(idx, 1);
      } else {
        currentFriendlyUnits.push(hit.id);
      }
      this.setSelection(currentFriendlyUnits);
      this.playSelectionSoundForHit(hit);
      return;
    }

    this.setSelection([hit.id]);
    this.playSelectionSoundForHit(hit);
  }

  private completeDragBoxSelection(shiftKey: boolean): void {
    const p0 = this.screenToWorld(
      Math.min(this.dragStartX, this.pointerScreenX),
      Math.min(this.dragStartY, this.pointerScreenY)
    );
    const p1 = this.screenToWorld(
      Math.max(this.dragStartX, this.pointerScreenX),
      Math.max(this.dragStartY, this.pointerScreenY)
    );

    const boxed = this.entities.queryFriendlyUnitsInWorldRect({
      minX: p0.x,
      maxX: p1.x,
      minY: p0.y,
      maxY: p1.y,
    });

    if (boxed.length === 0) {
      if (!shiftKey) {
        this.setSelection([]);
      }
      return;
    }

    // Authentic AoE2 rule: prefer military units over villagers when mixed inside a marquee box!
    const military = boxed.filter((u) => {
      const cat = UNITS[u.type].category;
      return cat !== 'villager' && cat !== 'trade';
    });
    const chosen = military.length > 0 ? military : boxed;

    if (shiftKey) {
      const merged = new Set(this.getSelectedFriendlyUnits().map((u) => u.id));
      for (const u of chosen) merged.add(u.id);
      this.setSelection(Array.from(merged));
    } else {
      this.setSelection(chosen.map((u) => u.id));
    }

    const first = chosen[0];
    this.playAudio(
      first.type === 'villager' ? 'select_villager' : 'select_military',
      first.x,
      first.y
    );
  }

  private playSelectionSoundForHit(hit: HitTestResult): void {
    if (!this.engine) return;
    const humanId = this.engine.humanPlayerId;
    if (hit.kind === 'unit') {
      if (hit.entity.ownerId === humanId) {
        this.playAudio(
          hit.entity.type === 'villager' ? 'select_villager' : 'select_military',
          hit.entity.x,
          hit.entity.y
        );
      } else {
        this.playAudio('ui_click', hit.entity.x, hit.entity.y);
      }
    } else if (hit.kind === 'building') {
      this.playAudio(
        hit.entity.ownerId === humanId ? 'select_building' : 'ui_click',
        hit.entity.tileX + hit.entity.size * 0.5,
        hit.entity.tileY + hit.entity.sizeY * 0.5
      );
    } else {
      this.playAudio('ui_click', hit.entity.x, hit.entity.y);
    }
  }

  // ============================================================================
  // Right-Click Smart AoE2 Context Orders
  // ============================================================================

  /** Send an order now, or add it to the plan while Shift is held. */
  private order(engine: IGameEngine, cmd: GameCommand): boolean {
    return engine.issueCommand(this.chaining ? { type: 'enqueue', playerId: cmd.playerId, order: cmd } : cmd);
  }

  private handleRightClick(sx: number, sy: number, altKey: boolean, shiftKey = false): void {
    const engine = this.engine;
    if (!engine) return;
    this.chaining = shiftKey;

    // Right-click cancels active build / attack-move / patrol / garrison / rally mode
    if (this.mode.kind !== 'normal') {
      this.cancelMode();
      this.playAudio('ui_click');
      return;
    }

    const humanId = engine.humanPlayerId;
    const world = this.screenToWorld(sx, sy);
    const tile = screenToTile(world.x, world.y, (tx, ty) => this.terrain.getElevationAt(tx, ty));
    const tx = clamp(tile.x, 0.5, engine.mapWidth - 0.5);
    const ty = clamp(tile.y, 0.5, engine.mapHeight - 0.5);
    const hit = this.entities.hitTest(world.x, world.y);

    const units = this.getSelectedFriendlyUnits();
    const buildings = this.getSelectedFriendlyBuildings();

    // Case 1: Only friendly buildings selected -> set rally point
    if (units.length === 0 && buildings.length > 0) {
      const targetEntityId =
        hit && (hit.kind === 'resource' || hit.kind === 'building') ? hit.id : undefined;
      for (const b of buildings) {
        engine.issueCommand({
          type: 'set_rally',
          playerId: humanId,
          buildingId: b.id,
          x: tx,
          y: ty,
          targetEntityId,
        });
      }
      this.entities.addLocalEffect('move_marker', tx, ty, '#ffe078', undefined, 0.65);
      this.playAudio('ui_click', tx, ty);
      return;
    }

    if (units.length === 0) return;

    const villagers = units.filter((u) => u.type === 'villager');
    const monks = units.filter((u) => u.type === 'monk');
    const nonMonks = units.filter((u) => u.type !== 'monk');

    // Case 2: Right-clicked an enemy unit (including rival town NPCs) or enemy building -> attack / convert
    if (
      hit &&
      (hit.kind === 'unit' || hit.kind === 'building') &&
      !this.isFriendlyTarget(hit.entity)
    ) {
      const targetPos =
        hit.kind === 'unit'
          ? { x: hit.entity.x, y: hit.entity.y }
          : { x: hit.entity.tileX + hit.entity.size * 0.5, y: hit.entity.tileY + hit.entity.sizeY * 0.5 };
      const targetIsNpc = hit.kind === 'unit' && Boolean(hit.entity.npc);

      if (monks.length > 0 && hit.kind === 'unit' && !targetIsNpc) {
        this.order(engine, {
          type: 'convert',
          playerId: humanId,
          monkIds: monks.map((m) => m.id),
          targetUnitId: hit.id,
        });
      }
      if (nonMonks.length > 0) {
        this.order(engine, {
          type: 'attack',
          playerId: humanId,
          unitIds: nonMonks.map((u) => u.id),
          targetId: hit.id,
        });
      } else if (monks.length > 0 && hit.kind === 'building') {
        // Monks with Redemption can attempt building conversion
        this.order(engine, {
          type: 'convert',
          playerId: humanId,
          monkIds: monks.map((m) => m.id),
          targetUnitId: hit.id,
        });
      }

      this.entities.addLocalEffect('attack_marker', targetPos.x, targetPos.y, '#ff4848', undefined, 0.7);
      this.playAudio('attack_order', targetPos.x, targetPos.y);
      return;
    }

    // Case 3: Right-clicked a Resource Node (trees, gold, stone, berries, sheep, boar, relic)
    if (hit && hit.kind === 'resource') {
      this.handleRightClickResource(engine, humanId, hit.entity, units, villagers, monks);
      return;
    }

    // Case 4: Right-clicked a Friendly Building (build_assist, deposit_relic, repair, farm gather, garrison)
    if (hit && hit.kind === 'building' && this.isFriendlyOwner(hit.entity.ownerId)) {
      this.handleRightClickFriendlyBuilding(
        engine,
        humanId,
        hit.entity,
        units,
        villagers,
        monks,
        altKey
      );
      return;
    }

    // Case 4b: A single worker sent to a pitch, a market or a tea garden
    if (!hit && units.length === 1 && villagers.length === 1 && !shiftKey && this.callbacks.onPlaces) {
      const place = openPlaceAt(engine.buildings.values(), tile.x, tile.y);
      if (place && engine.buildings.get(place.buildingId)?.ownerId === humanId) {
        this.callbacks.onPlaces([place], villagers[0].id, sx, sy);
        return;
      }
    }

    // Case 5: Right-clicked a Friendly Unit (monk heal, villager siege repair, alt-garrison ram)
    if (hit && hit.kind === 'unit' && this.isFriendlyOwner(hit.entity.ownerId)) {
      const targetUnit = hit.entity;
      if (altKey && targetUnit.ownerId === humanId && (UNITS[targetUnit.type].garrisonCapacity ?? 0) > 0) {
        const garrisoners = units.filter((u) => u.id !== targetUnit.id);
        if (garrisoners.length > 0) {
          this.order(engine, {
            type: 'garrison',
            playerId: humanId,
            unitIds: garrisoners.map((u) => u.id),
            targetBuildingId: targetUnit.id,
          });
          this.entities.addLocalEffect('move_marker', targetUnit.x, targetUnit.y, '#7bff6b', undefined, 0.6);
          this.playAudio('move_order', targetUnit.x, targetUnit.y);
          return;
        }
      }

      if (monks.length > 0 && targetUnit.hp < targetUnit.maxHp) {
        const healers = monks.filter((m) => m.id !== targetUnit.id);
        if (healers.length > 0) {
          this.order(engine, {
            type: 'heal',
            playerId: humanId,
            monkIds: healers.map((m) => m.id),
            targetUnitId: targetUnit.id,
          });
          this.entities.addLocalEffect('heal_spark', targetUnit.x, targetUnit.y, '#7eff9b', undefined, 0.65);
          this.playAudio('move_order', targetUnit.x, targetUnit.y);
          return;
        }
      }

      if (
        villagers.length > 0 &&
        UNITS[targetUnit.type].category === 'siege' &&
        targetUnit.hp < targetUnit.maxHp
      ) {
        this.order(engine, {
          type: 'repair',
          playerId: humanId,
          villagerIds: villagers.map((v) => v.id),
          targetId: targetUnit.id,
        });
        this.entities.addLocalEffect('move_marker', targetUnit.x, targetUnit.y, '#7bff6b', undefined, 0.6);
        this.playAudio('move_order', targetUnit.x, targetUnit.y);
        return;
      }
    }

    // Case 6: Standard Move order with current formation
    this.order(engine, {
      type: 'move',
      playerId: humanId,
      unitIds: units.map((u) => u.id),
      x: tx,
      y: ty,
      formation: this.formation,
    });
    this.entities.addLocalEffect('move_marker', tx, ty, '#62f556', undefined, 0.68);
    this.playAudio('move_order', tx, ty);
  }

  private handleRightClickResource(
    engine: IGameEngine,
    humanId: number,
    res: ResourceNodeEntity,
    units: UnitEntity[],
    villagers: UnitEntity[],
    monks: UnitEntity[]
  ): void {
    // Relic -> Monks pick up relic
    if (res.type === 'relic' && monks.length > 0) {
      this.order(engine, {
        type: 'pickup_relic',
        playerId: humanId,
        monkIds: monks.map((m) => m.id),
        relicId: res.id,
      });
      const others = units.filter((u) => u.type !== 'monk');
      if (others.length > 0) {
        this.order(engine, {
          type: 'move',
          playerId: humanId,
          unitIds: others.map((u) => u.id),
          x: res.x,
          y: res.y,
          formation: this.formation,
        });
      }
      this.entities.addLocalEffect('move_marker', res.x, res.y, '#ffe078', undefined, 0.68);
      this.playAudio('move_order', res.x, res.y);
      return;
    }

    // Standard gatherable resource -> Villagers gather!
    if (res.type !== 'relic' && villagers.length > 0) {
      this.order(engine, {
        type: 'gather',
        playerId: humanId,
        unitIds: villagers.map((v) => v.id),
        resourceId: res.id,
      });
      const nonVillagers = units.filter((u) => u.type !== 'villager');
      if (nonVillagers.length > 0) {
        this.order(engine, {
          type: 'move',
          playerId: humanId,
          unitIds: nonVillagers.map((u) => u.id),
          x: res.x,
          y: res.y,
          formation: this.formation,
        });
      }
      this.entities.addLocalEffect('move_marker', res.x, res.y, '#62f556', undefined, 0.68);
      this.playAudio('move_order', res.x, res.y);
      return;
    }

    // Military units right-clicking a wild boar -> attack it; otherwise move near resource
    if (res.type === 'boar') {
      this.order(engine, {
        type: 'attack',
        playerId: humanId,
        unitIds: units.map((u) => u.id),
        targetId: res.id,
      });
      this.entities.addLocalEffect('attack_marker', res.x, res.y, '#ff4848', undefined, 0.68);
      this.playAudio('attack_order', res.x, res.y);
      return;
    }

    this.order(engine, {
      type: 'move',
      playerId: humanId,
      unitIds: units.map((u) => u.id),
      x: res.x,
      y: res.y,
      formation: this.formation,
    });
    this.entities.addLocalEffect('move_marker', res.x, res.y, '#62f556', undefined, 0.68);
    this.playAudio('move_order', res.x, res.y);
  }

  private handleRightClickFriendlyBuilding(
    engine: IGameEngine,
    humanId: number,
    b: BuildingEntity,
    units: UnitEntity[],
    villagers: UnitEntity[],
    monks: UnitEntity[],
    altKey: boolean
  ): void {
    const cx = b.tileX + b.size * 0.5;
    const cy = b.tileY + b.sizeY * 0.5;

    // 1. Alt + Right-click on garrisonable building -> Garrison immediately
    if (altKey && b.ownerId === humanId && b.constructed && (BUILDINGS[b.type].garrisonCapacity ?? 0) > 0) {
      this.order(engine, {
        type: 'garrison',
        playerId: humanId,
        unitIds: units.map((u) => u.id),
        targetBuildingId: b.id,
      });
      this.entities.addLocalEffect('move_marker', cx, cy, '#7bff6b', undefined, 0.65);
      this.playAudio('move_order', cx, cy);
      return;
    }

    // 2. Unfinished friendly building -> Villagers build_assist!
    if (!b.constructed && villagers.length > 0) {
      this.order(engine, {
        type: 'build_assist',
        playerId: humanId,
        villagerIds: villagers.map((v) => v.id),
        buildingId: b.id,
      });
      this.entities.addLocalEffect('move_marker', cx, cy, '#7bff6b', undefined, 0.65);
      this.playAudio('move_order', cx, cy);
      return;
    }

    // 3. Monastery + Monks carrying Relic -> Deposit Relic!
    if (b.type === 'monastery' && b.constructed && b.ownerId === humanId) {
      const relicMonks = monks.filter((m) => m.carryingRelic);
      if (relicMonks.length > 0) {
        this.order(engine, {
          type: 'deposit_relic',
          playerId: humanId,
          monkIds: relicMonks.map((m) => m.id),
          monasteryId: b.id,
        });
        this.entities.addLocalEffect('move_marker', cx, cy, '#ffe078', undefined, 0.65);
        this.playAudio('move_order', cx, cy);
        return;
      }
    }

    // 4. Constructed Farm -> Villagers gather food from farm!
    if (b.type === 'farm' && b.constructed && villagers.length > 0) {
      const ok = this.order(engine, {
        type: 'gather',
        playerId: humanId,
        unitIds: villagers.map((v) => v.id),
        resourceId: b.id,
      });
      if (ok) {
        this.entities.addLocalEffect('move_marker', cx, cy, '#7bff6b', undefined, 0.65);
        this.playAudio('move_order', cx, cy);
        return;
      }
    }

    // 5. Damaged friendly building -> Villagers repair!
    if (b.constructed && b.hp < b.maxHp && villagers.length > 0) {
      this.order(engine, {
        type: 'repair',
        playerId: humanId,
        villagerIds: villagers.map((v) => v.id),
        targetId: b.id,
      });
      this.entities.addLocalEffect('move_marker', cx, cy, '#7bff6b', undefined, 0.65);
      this.playAudio('move_order', cx, cy);
      return;
    }

    // 6. A single worker is sent into a shop, a café, a home
    if (villagers.length === 1 && units.length === 1 && b.ownerId === humanId && this.callbacks.onPlaces) {
      const places = placesOf(b);
      if (places.length > 0) {
        this.callbacks.onPlaces(places, villagers[0].id, this.pointerScreenX, this.pointerScreenY);
        return;
      }
    }

    // 7. Drop-off building when villagers carry matching resources -> gather / drop-off fallback to move
    const dropOff = BUILDINGS[b.type].dropOffFor;
    if (b.constructed && dropOff && dropOff.length > 0 && villagers.length > 0) {
      const carriers = villagers.filter(
        (v) => v.carryType !== null && v.carryAmount > 0 && dropOff.includes(v.carryType)
      );
      if (carriers.length > 0) {
        const ok = this.order(engine, {
          type: 'gather',
          playerId: humanId,
          unitIds: carriers.map((v) => v.id),
          resourceId: b.id,
        });
        if (ok) {
          this.entities.addLocalEffect('move_marker', cx, cy, '#7bff6b', undefined, 0.65);
          this.playAudio('move_order', cx, cy);
          return;
        }
      }
    }

    // Fallback: move beside building
    this.order(engine, {
      type: 'move',
      playerId: humanId,
      unitIds: units.map((u) => u.id),
      x: cx,
      y: cy,
      formation: this.formation,
    });
    this.entities.addLocalEffect('move_marker', cx, cy, '#62f556', undefined, 0.65);
    this.playAudio('move_order', cx, cy);
  }

  // ============================================================================
  // Control Groups (Ctrl+0..9 Assign, 0..9 Recall & Double-Tap Center)
  // ============================================================================

  private assignControlGroup(groupNum: number): void {
    if (!this.engine) return;
    const humanId = this.engine.humanPlayerId;
    const ownIds = this.selectedIds.filter((id) => {
      const u = this.engine!.units.get(id);
      if (u && u.ownerId === humanId) return true;
      const b = this.engine!.buildings.get(id);
      return Boolean(b && b.ownerId === humanId);
    });
    if (ownIds.length === 0) return;

    this.controlGroups.set(groupNum, ownIds);
    this.playAudio('ui_click');
  }

  private recallControlGroup(groupNum: number): void {
    const engine = this.engine;
    if (!engine) return;
    const saved = this.controlGroups.get(groupNum);
    if (!saved || saved.length === 0) return;

    const humanId = engine.humanPlayerId;
    const alive = saved.filter((id) => {
      const u = engine.units.get(id);
      if (u && u.ownerId === humanId && u.garrisonedInId === null) return true;
      const b = engine.buildings.get(id);
      return Boolean(b && b.ownerId === humanId);
    });

    if (alive.length === 0) {
      this.controlGroups.delete(groupNum);
      return;
    }

    this.controlGroups.set(groupNum, alive);
    this.setSelection(alive);

    const firstUnit = engine.units.get(alive[0]);
    if (firstUnit) {
      this.playAudio(
        firstUnit.type === 'villager' ? 'select_villager' : 'select_military',
        firstUnit.x,
        firstUnit.y
      );
    } else {
      this.playAudio('select_building');
    }

    const now = performance.now();
    const isDoubleTap =
      this.lastGroupRecallKey === groupNum && now - this.lastGroupRecallTime <= GROUP_DOUBLE_TAP_MS;
    this.lastGroupRecallKey = groupNum;
    this.lastGroupRecallTime = now;

    if (isDoubleTap) {
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      for (const id of alive) {
        const u = engine.units.get(id);
        if (u) {
          sumX += u.x;
          sumY += u.y;
          count++;
        } else {
          const b = engine.buildings.get(id);
          if (b) {
            sumX += b.tileX + b.size * 0.5;
            sumY += b.tileY + b.sizeY * 0.5;
            count++;
          }
        }
      }
      if (count > 0) {
        this.centerCameraOnTile(sumX / count, sumY / count);
      }
    }
  }
}
