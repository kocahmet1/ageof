// Authentic Age of Empires II Isometric Diamond Minimap with Minimize Toggle

import type { IGameEngine, ISoundEngine } from '../core/contracts';
import type { TerrainType } from '../core/types';
import { PLAYER_COLORS } from '../core/types';
import { BUILDINGS, canAttackGround } from '../sim/GameData';
import { HALF_TILE_H, HALF_TILE_W } from '../render/IsoMath';
import type { IPixiRenderer } from '../render/RendererContract';

export type MinimapFilterMode = 'normal' | 'combat' | 'economic';

interface MinimapPing {
  tx: number;
  ty: number;
  color: string;
  startTimeMs: number;
  durationMs: number;
}

const CANVAS_W = 320;
const CANVAS_H = 166;
const PAD_X = 12;
const PAD_Y = 6;
const DIAMOND_HALF_H = Math.min((CANVAS_H - PAD_Y * 2) * 0.5, (CANVAS_W - PAD_X * 2) * 0.25);
const DIAMOND_HALF_W = DIAMOND_HALF_H * 2;
const CENTER_X = CANVAS_W * 0.5;
const CENTER_Y = CANVAS_H * 0.5;

const MINIMAP_COLLAPSE_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M3.5 6L8 10.5L12.5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const MINIMAP_EXPAND_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M3.5 10L8 5.5L12.5 10" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const MINIMAP_DIAMOND_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><path d="M8 2.2L14.2 8L8 13.8L1.8 8Z" fill="rgba(215,178,90,0.22)" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.6" fill="currentColor"/></svg>`;

const TERRAIN_RGB: Record<TerrainType, readonly [number, number, number]> = {
  grass: [74, 118, 52],
  grass_dark: [56, 94, 42],
  dirt: [132, 108, 72],
  sand: [186, 162, 108],
  forest_floor: [44, 78, 36],
  shallow_water: [56, 118, 152],
  deep_water: [28, 72, 118],
  farm_soil: [118, 92, 54],
  road: [152, 134, 102],
  asphalt: [72, 76, 82],
  parke_tasi: [172, 168, 160],
  meydan_tasi: [204, 168, 142],
  wheat_field: [198, 174, 94],
  sunflower_field: [218, 188, 48],
  plowed_field: [130, 96, 62],
  concrete_yard: [192, 190, 184],
  turf_pitch: [68, 154, 64],
  rail_bed: [122, 118, 112],
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class Minimap {
  public readonly panelEl: HTMLElement;

  private engine: IGameEngine;
  private renderer: IPixiRenderer;
  private sound: ISoundEngine;
  private onCommandIssued?: () => void;

  private filtersWrapEl: HTMLElement;
  private frameEl: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private terrainCanvas: HTMLCanvasElement;
  private terrainCtx: CanvasRenderingContext2D;
  private terrainImageData: ImageData;

  private filterMode: MinimapFilterMode = 'normal';
  private filterButtons = new Map<MinimapFilterMode, HTMLButtonElement>();
  private toggleBtn: HTMLButtonElement;
  private minimized = false;
  private alertPulseUntilMs = 0;

  // Cached pixel->tile LUT for ultra-fast diamond rasterization
  private pixelTileIndex = new Int32Array(CANVAS_W * CANVAS_H);
  private diamondPixels = new Int32Array(0);
  private baseTerrainRGB = new Uint8ClampedArray(CANVAS_W * CANVAS_H * 3);
  private lastFogVersion = -1;
  private lastResourceVersion = -1;
  private lastBuildingCount = -1;
  private lastStaticLayerMs = 0;
  private lastFilterMode: MinimapFilterMode | null = null;
  private terrainDirty = true;

  // Interactive drag state & ping tracking
  private isDragging = false;
  private activePointerId: number | null = null;
  private cachedCanvasRect: DOMRect | null = null;
  private dragRenderRaf: number | null = null;
  private pings: MinimapPing[] = [];
  private lastSeenEffectId = 0;
  private lastSeenAlertId = 0;

  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;

  constructor(
    engine: IGameEngine,
    renderer: IPixiRenderer,
    sound: ISoundEngine,
    onCommandIssued?: () => void,
  ) {
    this.engine = engine;
    this.renderer = renderer;
    this.sound = sound;
    this.onCommandIssued = onCommandIssued;

    this.panelEl = document.createElement('div');
    this.panelEl.className = 'aoe-hud-panel aoe-wood-panel aoe-minimap-panel';

    // Top control strip: Normal / Combat / Economic + Minimize toggle
    const controls = document.createElement('div');
    controls.className = 'aoe-minimap-controls';

    const filtersWrap = document.createElement('div');
    filtersWrap.className = 'aoe-minimap-filters';
    this.filtersWrapEl = filtersWrap;

    const filterDefs: Array<{ mode: MinimapFilterMode; label: string; title: string }> = [
      { mode: 'normal', label: 'Normal', title: 'Standard Terrain, Units & Resources' },
      { mode: 'combat', label: 'Combat', title: 'Highlight Military Units & Defenses' },
      { mode: 'economic', label: 'Econ', title: 'Highlight Villagers, Camps & Resources' },
    ];

    for (const def of filterDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `aoe-mm-btn${def.mode === this.filterMode ? ' is-active' : ''}`;
      btn.textContent = def.label;
      btn.title = def.title;
      btn.addEventListener('click', () => {
        this.setFilterMode(def.mode);
        this.sound.play({ sound: 'ui_click' });
      });
      this.filterButtons.set(def.mode, btn);
      filtersWrap.appendChild(btn);
    }

    this.toggleBtn = document.createElement('button');
    this.toggleBtn.type = 'button';
    this.toggleBtn.className = 'aoe-mm-btn aoe-mm-toggle-btn';
    this.toggleBtn.addEventListener('click', () => {
      this.toggleMinimized();
      this.sound.play({ sound: 'ui_click' });
    });
    this.syncToggleButton();

    controls.appendChild(filtersWrap);
    controls.appendChild(this.toggleBtn);
    this.panelEl.appendChild(controls);

    // Minimap diamond canvas frame
    const frame = document.createElement('div');
    frame.className = 'aoe-minimap-frame';
    this.frameEl = frame;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'aoe-minimap-canvas';
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    frame.appendChild(this.canvas);
    this.panelEl.appendChild(frame);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to initialize 2D context for Minimap canvas.');
    }
    this.ctx = ctx;

    this.terrainCanvas = document.createElement('canvas');
    this.terrainCanvas.width = CANVAS_W;
    this.terrainCanvas.height = CANVAS_H;
    const tCtx = this.terrainCanvas.getContext('2d');
    if (!tCtx) {
      throw new Error('Failed to initialize offscreen 2D context for Minimap terrain.');
    }
    this.terrainCtx = tCtx;
    this.terrainImageData = tCtx.createImageData(CANVAS_W, CANVAS_H);

    // Pointer & right-click bindings
    this.boundPointerMove = (e: PointerEvent) => this.handlePointerMove(e);
    this.boundPointerUp = (e: PointerEvent) => this.handlePointerUp(e);

    this.canvas.addEventListener('pointerdown', (e: PointerEvent) => this.handlePointerDown(e));
    this.canvas.addEventListener('contextmenu', (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    });
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);

    this.rebuildTerrainCache();
    this.render();
  }

  public attachEngine(engine: IGameEngine): void {
    this.engine = engine;
    this.pings = [];
    this.lastSeenEffectId = 0;
    this.lastSeenAlertId = 0;
    this.alertPulseUntilMs = 0;
    this.lastFogVersion = -1;
    this.lastResourceVersion = -1;
    this.lastBuildingCount = -1;
    this.lastStaticLayerMs = 0;
    this.terrainDirty = true;
    this.rebuildTerrainCache();
    if (!this.minimized) {
      this.render();
    }
    this.toggleBtn.classList.remove('has-alert');
  }

  public setFilterMode(mode: MinimapFilterMode): void {
    this.filterMode = mode;
    for (const [m, btn] of this.filterButtons.entries()) {
      btn.classList.toggle('is-active', m === mode);
    }
    this.terrainDirty = true;
    if (!this.minimized) {
      this.render();
    }
  }

  public isMinimized(): boolean {
    return this.minimized;
  }

  public setMinimized(minimized: boolean): void {
    if (this.minimized === minimized) return;
    this.minimized = minimized;
    if (minimized) {
      this.isDragging = false;
      this.activePointerId = null;
    } else {
      this.alertPulseUntilMs = 0;
    }
    this.panelEl.classList.toggle('is-minimized', minimized);
    this.filtersWrapEl.classList.toggle('aoe-hidden', minimized);
    this.frameEl.classList.toggle('aoe-hidden', minimized);
    this.syncToggleButton();
    if (!minimized) {
      this.render();
    }
  }

  public toggleMinimized(): void {
    this.setMinimized(!this.minimized);
  }

  private syncToggleButton(): void {
    if (this.minimized) {
      this.toggleBtn.innerHTML = `${MINIMAP_DIAMOND_SVG}<span>Map</span>${MINIMAP_EXPAND_SVG}`;
      this.toggleBtn.title = 'Expand Minimap (Hotkey: M)';
      this.toggleBtn.setAttribute('aria-label', 'Expand Minimap');
      this.toggleBtn.setAttribute('aria-expanded', 'false');
    } else {
      this.toggleBtn.innerHTML = MINIMAP_COLLAPSE_SVG;
      this.toggleBtn.title = 'Minimize Minimap (Hotkey: M)';
      this.toggleBtn.setAttribute('aria-label', 'Minimize Minimap');
      this.toggleBtn.setAttribute('aria-expanded', 'true');
    }
    this.toggleBtn.classList.toggle('has-alert', this.minimized && performance.now() < this.alertPulseUntilMs);
  }

  public addPing(tx: number, ty: number, color = '#ef4444', durationMs = 2600): void {
    const now = performance.now();
    this.pings.push({
      tx,
      ty,
      color,
      startTimeMs: now,
      durationMs,
    });
    if (this.minimized && color === '#ef4444') {
      this.alertPulseUntilMs = Math.max(this.alertPulseUntilMs, now + durationMs);
    }
    if (this.pings.length > 24) {
      this.pings.shift();
    }
  }

  public update(): void {
    this.ingestAttackPings();
    if (this.minimized) {
      this.toggleBtn.classList.toggle('has-alert', performance.now() < this.alertPulseUntilMs);
      return;
    }
    this.render();
  }

  public destroy(): void {
    if (this.dragRenderRaf !== null) {
      cancelAnimationFrame(this.dragRenderRaf);
      this.dragRenderRaf = null;
    }
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    this.panelEl.remove();
  }

  // =========================================================================
  // Coordinate Projection (Classic 2:1 Isometric Diamond)
  // =========================================================================

  private tileToCanvas(tx: number, ty: number): { x: number; y: number } {
    const u = tx / this.engine.mapWidth;
    const v = ty / this.engine.mapHeight;
    return {
      x: CENTER_X + (u - v) * DIAMOND_HALF_W,
      y: CENTER_Y + (u + v - 1) * DIAMOND_HALF_H,
    };
  }

  private canvasToTile(px: number, py: number, clampInside = true): { tx: number; ty: number; inside: boolean } {
    const dx = (px - CENTER_X) / DIAMOND_HALF_W;
    const dy = (py - CENTER_Y) / DIAMOND_HALF_H;
    const inside = Math.abs(dx) + Math.abs(dy) <= 1.02;
    let u = (dx + dy + 1) * 0.5;
    let v = (dy + 1 - dx) * 0.5;
    if (clampInside) {
      u = clamp(u, 0, 0.999);
      v = clamp(v, 0, 0.999);
    }
    return {
      tx: u * this.engine.mapWidth,
      ty: v * this.engine.mapHeight,
      inside,
    };
  }

  private eventToCanvasCoords(e: PointerEvent | MouseEvent, useCachedRect = false): { x: number; y: number } {
    const rect = (useCachedRect && this.cachedCanvasRect) ? this.cachedCanvasRect : this.canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / Math.max(1, rect.width);
    const scaleY = CANVAS_H / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  private scheduleDragRender(): void {
    if (this.dragRenderRaf !== null) return;
    this.dragRenderRaf = requestAnimationFrame(() => {
      this.dragRenderRaf = null;
      if (!this.minimized) this.render();
    });
  }

  // =========================================================================
  // Mouse Interactivity (Left-click/drag Pan, Right-click Order)
  // =========================================================================

  private handlePointerDown(e: PointerEvent): void {
    e.stopPropagation();
    this.cachedCanvasRect = this.canvas.getBoundingClientRect();
    const pos = this.eventToCanvasCoords(e, true);
    const { tx, ty, inside } = this.canvasToTile(pos.x, pos.y, true);

    if (e.button === 0) {
      if (!inside) return;
      this.isDragging = true;
      this.activePointerId = e.pointerId;
      this.renderer.centerCameraOnTile(tx, ty);
      this.scheduleDragRender();
    } else if (e.button === 2) {
      e.preventDefault();
      if (!inside) return;
      this.issueMinimapRightClickOrder(tx, ty, e.shiftKey);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.isDragging || (this.activePointerId !== null && e.pointerId !== this.activePointerId)) {
      return;
    }
    const pos = this.eventToCanvasCoords(e, true);
    const { tx, ty } = this.canvasToTile(pos.x, pos.y, true);
    this.renderer.centerCameraOnTile(tx, ty);
    this.scheduleDragRender();
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.isDragging) return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    this.isDragging = false;
    this.activePointerId = null;
    this.cachedCanvasRect = null;
  }

  private issueMinimapRightClickOrder(tx: number, ty: number, shiftKey: boolean): void {
    const humanId = this.engine.humanPlayerId;
    const selectedIds = this.renderer.getSelectedIds();
    if (selectedIds.length === 0) {
      this.renderer.centerCameraOnTile(tx, ty);
      return;
    }

    const ownedUnitIds: number[] = [];
    const ownedBuildingIds: number[] = [];

    for (const id of selectedIds) {
      const unit = this.engine.units.get(id);
      if (unit && unit.ownerId === humanId && unit.hp > 0) {
        ownedUnitIds.push(id);
        continue;
      }
      const bld = this.engine.buildings.get(id);
      if (bld && bld.ownerId === humanId && bld.hp > 0) {
        ownedBuildingIds.push(id);
      }
    }

    if (ownedUnitIds.length > 0) {
      const mode = this.renderer.getMode();
      if (mode.kind === 'attack_ground') {
        const artilleryIds = ownedUnitIds.filter((id) => {
          const u = this.engine.units.get(id);
          return Boolean(u && canAttackGround(u.type));
        });
        if (artilleryIds.length > 0) {
          const cmd = {
            type: 'attack_ground' as const,
            playerId: humanId,
            unitIds: artilleryIds,
            x: tx,
            y: ty,
          };
          this.engine.issueCommand(
            shiftKey ? { type: 'enqueue', playerId: humanId, order: cmd } : cmd
          );
          if (!shiftKey) {
            this.renderer.cancelMode();
          }
          this.sound.play({ sound: 'attack_order' });
          this.addPing(tx, ty, '#f97316', 1400);
          this.renderer.triggerPing(tx, ty, '#f97316');
          this.onCommandIssued?.();
        }
        return;
      }
      if (mode.kind === 'patrol') {
        this.engine.issueCommand({
          type: 'patrol',
          playerId: humanId,
          unitIds: ownedUnitIds,
          x: tx,
          y: ty,
        });
        this.renderer.cancelMode();
        this.sound.play({ sound: 'move_order' });
        this.addPing(tx, ty, '#60a5fa', 1200);
        this.renderer.triggerPing(tx, ty, '#60a5fa');
      } else {
        const attackMove = mode.kind === 'attack_move' || shiftKey;
        this.engine.issueCommand({
          type: 'move',
          playerId: humanId,
          unitIds: ownedUnitIds,
          x: tx,
          y: ty,
          formation: this.renderer.getFormation(),
          attackMove,
        });
        if (mode.kind === 'attack_move') {
          this.renderer.cancelMode();
        }
        const pingColor = attackMove ? '#ef4444' : '#4ade80';
        this.sound.play({ sound: attackMove ? 'attack_order' : 'move_order' });
        this.addPing(tx, ty, pingColor, 1200);
        this.renderer.triggerPing(tx, ty, pingColor);
      }
      this.onCommandIssued?.();
      return;
    }

    if (ownedBuildingIds.length > 0) {
      let setAny = false;
      for (const bid of ownedBuildingIds) {
        const bld = this.engine.buildings.get(bid);
        if (!bld) continue;
        const def = BUILDINGS[bld.type];
        if (def.trains && def.trains.length > 0) {
          this.engine.issueCommand({
            type: 'set_rally',
            playerId: humanId,
            buildingId: bid,
            x: tx,
            y: ty,
          });
          setAny = true;
        }
      }
      if (setAny) {
        if (this.renderer.getMode().kind === 'rally') {
          this.renderer.cancelMode();
        }
        this.sound.play({ sound: 'ui_click' });
        this.addPing(tx, ty, '#facc15', 1100);
        this.renderer.triggerPing(tx, ty, '#facc15');
        this.onCommandIssued?.();
      }
    }
  }

  // =========================================================================
  // Terrain + Fog Caching & Rendering
  // =========================================================================

  private rebuildTerrainCache(): void {
    const w = this.engine.mapWidth;
    const h = this.engine.mapHeight;
    const tiles = this.engine.tiles;
    const insideIndices: number[] = [];

    // Zero outer background alpha once so refreshTerrainFogLayer only touches diamond pixels
    this.terrainImageData.data.fill(0);

    for (let py = 0; py < CANVAS_H; py++) {
      for (let px = 0; px < CANVAS_W; px++) {
        const idx = py * CANVAS_W + px;
        const dx = (px + 0.5 - CENTER_X) / DIAMOND_HALF_W;
        const dy = (py + 0.5 - CENTER_Y) / DIAMOND_HALF_H;
        if (Math.abs(dx) + Math.abs(dy) > 1.0) {
          this.pixelTileIndex[idx] = -1;
          continue;
        }
        insideIndices.push(idx);
        const u = (dx + dy + 1) * 0.5;
        const v = (dy + 1 - dx) * 0.5;
        const tx = clamp(Math.floor(u * w), 0, w - 1);
        const ty = clamp(Math.floor(v * h), 0, h - 1);
        const tileIdx = ty * w + tx;
        this.pixelTileIndex[idx] = tileIdx;

        const tile = tiles[tileIdx];
        const base = tile ? TERRAIN_RGB[tile.terrain] : TERRAIN_RGB.grass;
        // Subtle directional hill shading using neighbor elevation
        const elev = tile ? tile.elevation : 0;
        const nwTile = tx > 0 && ty > 0 ? tiles[(ty - 1) * w + (tx - 1)] : null;
        const slope = nwTile ? elev - nwTile.elevation : 0;
        const shade = 1 + elev * 0.08 + slope * 0.14;

        const rgbOff = idx * 3;
        this.baseTerrainRGB[rgbOff] = clamp(Math.round(base[0] * shade), 0, 255);
        this.baseTerrainRGB[rgbOff + 1] = clamp(Math.round(base[1] * shade), 0, 255);
        this.baseTerrainRGB[rgbOff + 2] = clamp(Math.round(base[2] * shade), 0, 255);
      }
    }
    this.diamondPixels = Int32Array.from(insideIndices);
    this.terrainDirty = true;
  }

  /** Composites terrain, fog, static resources (trees/gold/stone/berries), and buildings onto the cached offscreen canvas. */
  private refreshTerrainFogLayer(): void {
    const humanId = this.engine.humanPlayerId;
    const fogVersion = this.engine.getFogVersion(humanId);
    const resVersion = this.engine.resourceVersion;
    const bCount = this.engine.buildings.size;
    const nowMs = performance.now();

    const mustRebuild =
      this.terrainDirty ||
      this.filterMode !== this.lastFilterMode ||
      bCount !== this.lastBuildingCount;
    const staleByContent =
      (fogVersion !== this.lastFogVersion || resVersion !== this.lastResourceVersion) &&
      nowMs - this.lastStaticLayerMs >= 260;

    if (!mustRebuild && !staleByContent) {
      return;
    }

    this.lastFogVersion = fogVersion;
    this.lastResourceVersion = resVersion;
    this.lastBuildingCount = bCount;
    this.lastFilterMode = this.filterMode;
    this.lastStaticLayerMs = nowMs;
    this.terrainDirty = false;

    const fogGrid = this.engine.getFogGrid(humanId);
    const data = this.terrainImageData.data;
    const dimModeScale = this.filterMode === 'normal' ? 1.0 : 0.45;
    const dp = this.diamondPixels;
    const tileLut = this.pixelTileIndex;
    const baseRgb = this.baseTerrainRGB;

    for (let k = 0; k < dp.length; k++) {
      const i = dp[k];
      const pOff = i << 2;
      const vis = fogGrid[tileLut[i]];
      if (vis === 0) {
        data[pOff] = 10;
        data[pOff + 1] = 8;
        data[pOff + 2] = 7;
        data[pOff + 3] = 255;
      } else {
        const factor = (vis === 2 ? 1.0 : 0.46) * dimModeScale;
        const rgbOff = i * 3;
        data[pOff] = (baseRgb[rgbOff] * factor) | 0;
        data[pOff + 1] = (baseRgb[rgbOff + 1] * factor) | 0;
        data[pOff + 2] = (baseRgb[rgbOff + 2] * factor) | 0;
        data[pOff + 3] = 255;
      }
    }

    const mapW = this.engine.mapWidth;
    const mapH = this.engine.mapHeight;
    const invW = 1 / mapW;
    const invH = 1 / mapH;
    const showEcoBright = this.filterMode === 'economic';

    // Stamp static resources directly into ImageData (zero Canvas2D fillRect calls for 15,000 trees!)
    if (this.filterMode !== 'combat') {
      const stampSquare = (cx: number, cy: number, half: number, r: number, g: number, b: number): void => {
        const x0 = Math.max(0, cx - half);
        const x1 = Math.min(CANVAS_W - 1, cx + half);
        const y0 = Math.max(0, cy - half);
        const y1 = Math.min(CANVAS_H - 1, cy + half);
        for (let py = y0; py <= y1; py++) {
          const row = py * CANVAS_W;
          for (let px = x0; px <= x1; px++) {
            const idx = row + px;
            if (tileLut[idx] < 0) continue;
            const pOff = idx << 2;
            data[pOff] = r;
            data[pOff + 1] = g;
            data[pOff + 2] = b;
            data[pOff + 3] = 255;
          }
        }
      };

      for (const res of this.engine.resources.values()) {
        if (res.depleted) continue;
        if (res.type === 'relic' || res.type === 'sheep' || res.type === 'boar') continue;
        const rtx = res.tileX < 0 ? 0 : res.tileX >= mapW ? mapW - 1 : res.tileX;
        const rty = res.tileY < 0 ? 0 : res.tileY >= mapH ? mapH - 1 : res.tileY;
        const vis = fogGrid[rty * mapW + rtx];
        if (vis === 0) continue;

        const u = res.x * invW;
        const v = res.y * invH;
        const px = Math.round(CENTER_X + (u - v) * DIAMOND_HALF_W);
        const py = Math.round(CENTER_Y + (u + v - 1) * DIAMOND_HALF_H);
        const bright = vis === 2;

        if (res.resourceType === 'wood') {
          if (px >= 0 && px < CANVAS_W && py >= 0 && py < CANVAS_H) {
            const idx = py * CANVAS_W + px;
            if (tileLut[idx] >= 0) {
              const pOff = idx << 2;
              data[pOff] = bright ? 34 : 23;
              data[pOff + 1] = bright ? 94 : 52;
              data[pOff + 2] = bright ? 34 : 22;
              data[pOff + 3] = 255;
            }
          }
        } else if (res.resourceType === 'gold') {
          stampSquare(px, py, showEcoBright ? 1 : 1, bright ? 246 : 140, bright ? 199 : 114, bright ? 42 : 22);
        } else if (res.resourceType === 'stone') {
          stampSquare(px, py, 1, bright ? 203 : 110, bright ? 213 : 115, bright ? 225 : 123);
        } else if (res.type === 'berry_bush') {
          stampSquare(px, py, 1, bright ? 217 : 91, bright ? 107 : 53, bright ? 134 : 69);
        }
      }
    }

    const tCtx = this.terrainCtx;
    tCtx.putImageData(this.terrainImageData, 0, 0);

    // Draw buildings into the cached offscreen terrain canvas (zero per-frame building loop or save/restore!)
    tCtx.save();
    this.traceDiamondPath(tCtx);
    tCtx.clip();
    let curAlpha = 1.0;
    for (const bld of this.engine.buildings.values()) {
      if (bld.hp <= 0) continue;
      const cx = bld.tileX + bld.size * 0.5;
      const cy = bld.tileY + bld.sizeY * 0.5;
      const btx = clamp(Math.floor(cx), 0, mapW - 1);
      const bty = clamp(Math.floor(cy), 0, mapH - 1);
      const vis = fogGrid[bty * mapW + btx];
      if (vis === 0 && bld.ownerId !== humanId) continue;

      const def = BUILDINGS[bld.type];
      if (this.filterMode === 'combat' && def.category === 'economic' && bld.type !== 'town_center') {
        continue;
      }
      if (this.filterMode === 'economic' && def.category !== 'economic' && bld.type !== 'market') {
        continue;
      }

      const owner = this.engine.players[bld.ownerId];
      const colorHex = owner ? PLAYER_COLORS[owner.colorIndex]?.hex ?? '#e5c15d' : '#cccccc';
      const u = cx * invW;
      const v = cy * invH;
      const px = CENTER_X + (u - v) * DIAMOND_HALF_W;
      const py = CENTER_Y + (u + v - 1) * DIAMOND_HALF_H;
      const sz = Math.max(2.5, Math.min(7, bld.size * 1.45));
      const wantAlpha = vis === 2 || bld.ownerId === humanId ? 1.0 : 0.55;
      if (wantAlpha !== curAlpha) {
        tCtx.globalAlpha = wantAlpha;
        curAlpha = wantAlpha;
      }
      tCtx.fillStyle = '#0d0906';
      tCtx.fillRect(px - sz * 0.5 - 0.7, py - sz * 0.5 - 0.7, sz + 1.4, sz + 1.4);
      tCtx.fillStyle = colorHex;
      tCtx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
    }
    tCtx.restore();
  }

  private ingestAttackPings(): void {
    const nowTick = this.engine.tick;
    for (let i = 0; i < this.engine.effects.length; i++) {
      const fx = this.engine.effects[i];
      if (fx.id > this.lastSeenEffectId) {
        this.lastSeenEffectId = fx.id;
        if (fx.type === 'attack_alert') {
          this.addPing(fx.x, fx.y, fx.color ?? '#ef4444', 3200);
        }
      }
    }
    for (let i = 0; i < this.engine.alerts.length; i++) {
      const alert = this.engine.alerts[i];
      if (alert.id > this.lastSeenAlertId) {
        this.lastSeenAlertId = alert.id;
        if (
          alert.kind === 'danger' &&
          alert.x !== undefined &&
          alert.y !== undefined &&
          nowTick - alert.tick < 80
        ) {
          this.addPing(alert.x, alert.y, '#ef4444', 3400);
        }
      }
    }
  }

  private render(): void {
    this.refreshTerrainFogLayer();

    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle dark backdrop outside diamond
    ctx.fillStyle = '#0c0907';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Draw pre-composited terrain + fog + static resources + buildings diamond
    ctx.drawImage(this.terrainCanvas, 0, 0);

    // Clip dynamic entities & viewport box cleanly inside the diamond
    ctx.save();
    this.traceDiamondPath(ctx);
    ctx.clip();

    const humanId = this.engine.humanPlayerId;
    const fogGrid = this.engine.getFogGrid(humanId);
    const mapW = this.engine.mapWidth;
    const mapH = this.engine.mapHeight;
    const invW = 1 / mapW;
    const invH = 1 / mapH;
    const showEcoBright = this.filterMode === 'economic';

    // 1. Dynamic Special Resources: Relics (~5) & Animals (~12)
    for (const res of this.engine.relicNodes) {
      if (res.depleted) continue;
      const rtx = clamp(Math.floor(res.x), 0, mapW - 1);
      const rty = clamp(Math.floor(res.y), 0, mapH - 1);
      if (fogGrid[rty * mapW + rtx] === 0) continue;
      const u = res.x * invW;
      const v = res.y * invH;
      const px = CENTER_X + (u - v) * DIAMOND_HALF_W;
      const py = CENTER_Y + (u + v - 1) * DIAMOND_HALF_H;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1.7, py - 1.7, 3.4, 3.4);
    }

    if (this.filterMode !== 'combat') {
      for (const res of this.engine.sheepNodes) {
        if (res.depleted) continue;
        const rtx = clamp(Math.floor(res.x), 0, mapW - 1);
        const rty = clamp(Math.floor(res.y), 0, mapH - 1);
        const vis = fogGrid[rty * mapW + rtx];
        if (vis === 0 || (!showEcoBright && vis !== 2)) continue;
        const u = res.x * invW;
        const v = res.y * invH;
        const px = CENTER_X + (u - v) * DIAMOND_HALF_W;
        const py = CENTER_Y + (u + v - 1) * DIAMOND_HALF_H;
        ctx.fillStyle = '#e6e0d2';
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }
      for (const res of this.engine.boarNodes) {
        if (res.depleted) continue;
        const rtx = clamp(Math.floor(res.x), 0, mapW - 1);
        const rty = clamp(Math.floor(res.y), 0, mapH - 1);
        const vis = fogGrid[rty * mapW + rtx];
        if (vis === 0 || (!showEcoBright && vis !== 2)) continue;
        const u = res.x * invW;
        const v = res.y * invH;
        const px = CENTER_X + (u - v) * DIAMOND_HALF_W;
        const py = CENTER_Y + (u + v - 1) * DIAMOND_HALF_H;
        ctx.fillStyle = '#9a5b32';
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }
    }

    // 2. Discoveries you have spotted and nobody has claimed yet
    for (let i = 0; i < this.engine.discoveries.length; i++) {
      const d = this.engine.discoveries[i];
      if (!d.spotted || d.claimedBy !== null) continue;
      const u = d.x * invW;
      const v = d.y * invH;
      const px = CENTER_X + (u - v) * DIAMOND_HALF_W;
      const py = CENTER_Y + (u + v - 1) * DIAMOND_HALF_H;
      ctx.beginPath();
      ctx.moveTo(px, py - 4.4);
      ctx.lineTo(px + 3.4, py);
      ctx.lineTo(px, py + 4.4);
      ctx.lineTo(px - 3.4, py);
      ctx.closePath();
      ctx.fillStyle = '#ffd35c';
      ctx.fill();
      ctx.strokeStyle = '#3a240a';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 3. Units (only own units OR enemy units on currently visible tiles vis === 2)
    const r = this.filterMode === 'normal' ? 1.9 : 2.3;
    const r2 = r * 2;
    const rOut = r + 0.5;
    const rOut2 = r2 + 1;
    for (const unit of this.engine.units.values()) {
      if (unit.hp <= 0 || unit.garrisonedInId !== null || unit.npc) continue;
      const utx = clamp(Math.floor(unit.x), 0, mapW - 1);
      const uty = clamp(Math.floor(unit.y), 0, mapH - 1);
      const vis = fogGrid[uty * mapW + utx];
      if (unit.ownerId !== humanId && vis !== 2) continue;

      const isEcoUnit = unit.type === 'villager' || unit.type === 'trade_cart';
      if (this.filterMode === 'combat' && isEcoUnit) continue;
      if (this.filterMode === 'economic' && !isEcoUnit) continue;

      const owner = this.engine.players[unit.ownerId];
      const colorHex = owner ? PLAYER_COLORS[owner.colorIndex]?.hex ?? '#ffffff' : '#ffffff';
      const u = unit.x * invW;
      const v = unit.y * invH;
      const px = CENTER_X + (u - v) * DIAMOND_HALF_W;
      const py = CENTER_Y + (u + v - 1) * DIAMOND_HALF_H;

      ctx.fillStyle = '#090705';
      ctx.fillRect(px - rOut, py - rOut, rOut2, rOut2);
      ctx.fillStyle = colorHex;
      ctx.fillRect(px - r, py - r, r2, r2);
    }

    // 4. Animated Pulsing Attack & Order Pings
    const nowMs = performance.now();
    let writeIdx = 0;
    for (let i = 0; i < this.pings.length; i++) {
      const ping = this.pings[i];
      const age = nowMs - ping.startTimeMs;
      if (age >= ping.durationMs) continue;
      this.pings[writeIdx++] = ping;

      const p = this.tileToCanvas(ping.tx, ping.ty);
      const progress = age / ping.durationMs;
      const pulse = (age % 650) / 650;
      const radius = 3 + pulse * 14;
      const alpha = (1 - pulse) * (1 - progress * 0.4);

      ctx.save();
      ctx.strokeStyle = ping.color;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = ping.color;
      ctx.globalAlpha = clamp(1 - progress, 0.25, 0.95);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    this.pings.length = writeIdx;

    // 5. Crisp White Camera Viewport Rectangle
    this.drawCameraViewport(ctx);

    ctx.restore();

    // 6. Gilded Medieval Stone & Burnished Gold Diamond Bevel Border
    ctx.save();
    this.traceDiamondPath(ctx);
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#4e3914';
    ctx.stroke();

    this.traceDiamondPath(ctx);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#d7b25a';
    ctx.stroke();

    // Four cardinal gold corner studs
    const corners = [
      { x: CENTER_X, y: CENTER_Y - DIAMOND_HALF_H },
      { x: CENTER_X + DIAMOND_HALF_W, y: CENTER_Y },
      { x: CENTER_X, y: CENTER_Y + DIAMOND_HALF_H },
      { x: CENTER_X - DIAMOND_HALF_W, y: CENTER_Y },
    ];
    for (const c of corners) {
      ctx.fillStyle = '#f6e2a1';
      ctx.beginPath();
      ctx.arc(c.x, c.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private traceDiamondPath(ctx: CanvasRenderingContext2D): void {
    ctx.beginPath();
    ctx.moveTo(CENTER_X, CENTER_Y - DIAMOND_HALF_H);
    ctx.lineTo(CENTER_X + DIAMOND_HALF_W, CENTER_Y);
    ctx.lineTo(CENTER_X, CENTER_Y + DIAMOND_HALF_H);
    ctx.lineTo(CENTER_X - DIAMOND_HALF_W, CENTER_Y);
    ctx.closePath();
  }

  private drawCameraViewport(ctx: CanvasRenderingContext2D): void {
    const vp = this.renderer.getViewport();
    const center = this.tileToCanvas(vp.centerTileX, vp.centerTileY);

    let halfRectW: number;
    let halfRectH: number;

    if (vp.zoom > 0.05 && typeof window !== 'undefined') {
      const screenW = window.innerWidth;
      const screenH = window.innerHeight;
      const deltaUminusV = screenW / (vp.zoom * HALF_TILE_W * this.engine.mapWidth);
      const deltaUplusV = screenH / (vp.zoom * HALF_TILE_H * this.engine.mapHeight);
      halfRectW = Math.max(6, deltaUminusV * DIAMOND_HALF_W * 0.5);
      halfRectH = Math.max(4, deltaUplusV * DIAMOND_HALF_H * 0.5);
    } else {
      const spanTilesX = Math.max(8, vp.maxTileX - vp.minTileX);
      const spanTilesY = Math.max(8, vp.maxTileY - vp.minTileY);
      halfRectW = Math.max(8, (spanTilesX / this.engine.mapWidth) * DIAMOND_HALF_W * 0.5);
      halfRectH = Math.max(5, (spanTilesY / this.engine.mapHeight) * DIAMOND_HALF_H * 0.5);
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(
      Math.round(center.x - halfRectW) + 0.5,
      Math.round(center.y - halfRectH) + 0.5,
      Math.round(halfRectW * 2),
      Math.round(halfRectH * 2),
    );
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(
      Math.round(center.x - halfRectW) + 0.5,
      Math.round(center.y - halfRectH) + 0.5,
      Math.round(halfRectW * 2),
      Math.round(halfRectH * 2),
    );
    ctx.restore();
  }
}
