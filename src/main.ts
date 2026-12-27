// Age of Empires II — Web Edition
// Main Application Bootstrap, Fixed-Timestep Simulation Loop & UI Orchestration

import './styles/aoe2.css';
import './styles/frontier.css';
import './styles/inside.css';

import type { IGameEngine, ISoundEngine } from './core/contracts';
import type { CivId, MatchConfig } from './core/types';
import { SIM_DT } from './core/types';
import { GameEngine } from './sim/GameEngine';
import { PixiRenderer } from './render/PixiRenderer';
import type { IPixiRenderer, RendererCallbacks } from './render/RendererContract';
import { listen } from './audio/Listener';
import { SoundEngine } from './audio/SoundEngine';
import { graphics } from './render/GraphicsSettings';
import { HUD } from './ui/HUD';
import {
  MenuScreens,
  SAVE_STORAGE_KEY,
  writeSavedGameMeta,
} from './ui/MenuScreens';
import { TechTreeModal } from './ui/TechTreeModal';
import { VisitUI } from './ui/VisitUI';
import { placesOf } from './town/Places';

declare global {
  interface Window {
    __AOE2__?: {
      engine: IGameEngine | null;
      renderer: IPixiRenderer | null;
      sound: ISoundEngine;
      visits: VisitUI;
      places: typeof placesOf;
      startSkirmish: (overrides?: Partial<MatchConfig>) => Promise<void>;
    };
  }
}

const HUD_REFRESH_INTERVAL = 1 / 10; // ~10 Hz DOM + Minimap update cadence (smoother on 320x320)
const MAX_FRAME_DT = 0.08;
const MAX_SIM_STEPS_PER_FRAME = 2;
const MAX_SIM_BUDGET_MS = 10;

class AoE2App {
  private canvasHost: HTMLElement;
  private uiRoot: HTMLElement;

  private sound: SoundEngine;
  private techTree: TechTreeModal;
  private menus: MenuScreens;

  private engine: IGameEngine | null = null;
  private renderer: IPixiRenderer | null = null;
  private hud: HUD | null = null;
  private visits: VisitUI;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private accumulator = 0;
  private hudRefreshTimer = 0;
  private listenTimer = 0;

  private matchActive = false;
  private victoryShown = false;
  private lastConfig: MatchConfig | null = null;
  private loadingInProgress = false;

  constructor() {
    const canvasHost = document.getElementById('canvas-host');
    const uiRoot = document.getElementById('ui-root');
    if (!canvasHost || !uiRoot) {
      throw new Error('Missing #canvas-host or #ui-root elements in index.html');
    }
    this.canvasHost = canvasHost;
    this.uiRoot = uiRoot;

    this.sound = new SoundEngine();
    this.sound.setAmbienceEnabled(graphics.current.ambience);
    this.sound.masterVolume = graphics.current.volume;
    graphics.onChange(() => {
      this.sound.setAmbienceEnabled(graphics.current.ambience);
      this.sound.masterVolume = graphics.current.volume;
    });

    this.techTree = new TechTreeModal(this.uiRoot, this.sound);
    this.visits = new VisitUI(this.uiRoot, document.body, this.sound, () => ({ engine: this.engine, renderer: this.renderer }), (on) => this.hud?.setVisible(on));

    this.menus = new MenuScreens(this.uiRoot, this.sound, {
      onLaunchSkirmish: (config) => {
        void this.startMatch(config);
      },
      onContinueSavedGame: () => {
        void this.loadFromLocalStorage();
      },
      onLoadSaveJson: (json) => {
        void this.loadFromJson(json);
      },
      onOpenTechTree: (civ) => {
        this.openTechTree(civ);
      },
      onResumeGame: () => {
        this.menus.hidePauseMenu();
        this.hud?.refresh();
      },
      onRestartMatch: () => {
        const cfg = this.lastConfig ?? this.menus.getCurrentConfig();
        const freshCfg: MatchConfig = {
          ...cfg,
          seed: Math.floor(Math.random() * 899999) + 100000,
        };
        void this.startMatch(freshCfg);
      },
      onReturnToMainMenu: () => {
        this.returnToMainMenu();
      },
      onSaveToLocalStorage: () => this.saveToLocalStorage(),
      onExportSaveFile: () => this.exportSaveFile(),
    });

    // Global Escape handler when on Title Screen (e.g., to close Tech Tree modal)
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !this.matchActive && this.techTree.isOpen()) {
        e.preventDefault();
        this.techTree.close();
        this.sound.play({ sound: 'ui_click' });
      }
    });

    // Keep Pixi renderer viewport cleanly fitted on window resize
    window.addEventListener('resize', () => {
      this.renderer?.resize();
    });

    // Expose debug & automated testing handle
    window.__AOE2__ = {
      engine: null,
      renderer: null,
      sound: this.sound,
      visits: this.visits,
      places: placesOf,
      startSkirmish: async (overrides?: Partial<MatchConfig>) => {
        const base = this.menus.getCurrentConfig();
        await this.startMatch({ ...base, ...overrides });
      },
    };

    this.menus.showTitleScreen();
    this.startLoop();
  }

  private syncDebugHandle(): void {
    if (window.__AOE2__) {
      window.__AOE2__.engine = this.engine;
      window.__AOE2__.renderer = this.renderer;
    }
  }

  private openTechTree(civ?: CivId): void {
    this.techTree.open(civ, this.matchActive ? this.engine : null);
  }

  private isSimBlockedByModal(): boolean {
    return (
      !this.matchActive ||
      this.menus.isTitleScreenOpen() ||
      this.menus.isPauseMenuOpen() ||
      this.menus.isGameOverOpen() ||
      this.techTree.isOpen() ||
      Boolean(this.hud?.isShowcaseOpen())
    );
  }

  private async startMatch(config: MatchConfig): Promise<void> {
    if (this.loadingInProgress) return;
    this.loadingInProgress = true;
    this.sound.unlock();
    this.lastConfig = { ...config };

    this.menus.hideTitleScreen();
    this.menus.hidePauseMenu();
    this.menus.hideGameOver();
    this.techTree.close();
    this.menus.showLoading('Generating Medieval Terrain & Empires...');
    this.menus.setLoadingProgress(0.12);

    // Yield one frame so the loading overlay renders visibly before sync map generation
    await nextFrame();

    try {
      const engine = new GameEngine(config);
      await this.mountEngine(engine);
    } catch (err) {
      console.error('Failed to start skirmish match:', err);
      this.menus.hideLoading();
      this.menus.showTitleScreen();
    } finally {
      this.loadingInProgress = false;
    }
  }

  private async loadFromLocalStorage(): Promise<void> {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return;
      await this.loadFromJson(raw);
    } catch (err) {
      console.error('Failed to load saved game from storage:', err);
    }
  }

  private async loadFromJson(json: string): Promise<void> {
    if (this.loadingInProgress) return;
    this.loadingInProgress = true;
    this.sound.unlock();

    this.menus.hideTitleScreen();
    this.menus.hidePauseMenu();
    this.menus.hideGameOver();
    this.techTree.close();
    this.menus.showLoading('Restoring Saved Chronicle...');
    this.menus.setLoadingProgress(0.18);
    await nextFrame();

    try {
      const engine = GameEngine.deserialize(json);
      this.lastConfig = { ...engine.config };
      await this.mountEngine(engine);
    } catch (err) {
      console.error('Failed to deserialize save game:', err);
      this.menus.hideLoading();
      if (!this.matchActive) {
        this.menus.showTitleScreen();
      } else {
        this.menus.showPauseMenu();
      }
    } finally {
      this.loadingInProgress = false;
    }
  }

  private async mountEngine(engine: IGameEngine): Promise<void> {
    this.engine = engine;
    this.victoryShown = engine.winnerTeam !== null;
    this.accumulator = 0;
    this.hudRefreshTimer = 0;

    const rendererCallbacks: RendererCallbacks = {
      onSelectionChange: () => {
        this.hud?.refresh();
      },
      onModeChange: () => {
        this.hud?.refresh();
      },
      isModalOpen: () => this.isSimBlockedByModal() || this.visits.inside,
      onStreet: (x, y) => { void this.visits.street(x, y); },
      onPlaces: (places, worker, x, y) => this.visits.places(places, worker, x, y),
      onZoomIntoCity: (at) => { void this.visits.enterCity(at.tileX, at.tileY, at.unitId, true); },
      onFollowEnd: () => this.visits.released(),
    };
    this.visits.reset();

    if (!this.renderer) {
      const renderer = new PixiRenderer();
      this.menus.setLoadingProgress(0.24, 'Preloading Isometric Sprites...');
      await renderer.init(
        this.canvasHost,
        engine,
        this.sound,
        rendererCallbacks,
        (progress) => {
          const scaled = 0.24 + progress * 0.72;
          this.menus.setLoadingProgress(
            scaled,
            `Preloading Medieval Sprites (${Math.round(progress * 100)}%)...`,
          );
        },
      );
      this.renderer = renderer;
    } else {
      this.menus.setLoadingProgress(0.75, 'Deploying Battlefield...');
      await this.renderer.prepare(engine.config);
      this.renderer.attachEngine(engine);
      this.renderer.setSelection([]);
      this.renderer.cancelMode();
    }

    this.centerCameraOnHumanStart(engine, this.renderer);

    if (!this.hud) {
      this.hud = new HUD(this.uiRoot, engine, this.renderer, this.sound, {
        onOpenTechTree: () => this.openTechTree(),
        onTogglePauseMenu: () => {
          if (this.menus.isPauseMenuOpen()) {
            this.menus.hidePauseMenu();
          } else {
            this.techTree.close();
            this.menus.showPauseMenu();
          }
        },
        onTogglePause: () => {
          if (!this.engine) return;
          this.engine.paused = !this.engine.paused;
        },
        onSetSpeed: (speed) => {
          if (!this.engine) return;
          this.engine.paused = false;
          this.engine.gameSpeed = speed;
        },
        isModalOpen: () => this.isSimBlockedByModal(),
        onEscapeModal: () => {
          if (this.techTree.isOpen()) {
            this.techTree.close();
            return true;
          }
          if (this.menus.isPauseMenuOpen()) {
            this.menus.hidePauseMenu();
            return true;
          }
          if (this.menus.isGameOverOpen()) {
            this.menus.hideGameOver();
            return true;
          }
          return false;
        },
      });
    } else {
      this.hud.attachEngine(engine);
      this.hud.setVisible(true);
    }

    this.menus.setLoadingProgress(1, 'Ready!');
    this.matchActive = true;
    this.syncDebugHandle();
    this.renderer.resize();
    this.hud.refresh();

    // Small settle before revealing battlefield
    await nextFrame();
    this.menus.hideLoading();
  }

  private centerCameraOnHumanStart(engine: IGameEngine, renderer: IPixiRenderer): void {
    const humanId = engine.humanPlayerId;
    for (const b of engine.buildings.values()) {
      if (b.ownerId === humanId && b.type === 'town_center' && b.hp > 0) {
        renderer.centerCameraOnTile(b.tileX + b.size * 0.5, b.tileY + b.sizeY * 0.5);
        return;
      }
    }
    for (const u of engine.units.values()) {
      if (u.ownerId === humanId && u.hp > 0) {
        renderer.centerCameraOnTile(u.x, u.y);
        return;
      }
    }
    renderer.centerCameraOnTile(engine.mapWidth * 0.5, engine.mapHeight * 0.5);
  }

  private saveToLocalStorage(): { ok: boolean; message: string } {
    if (!this.engine) {
      return { ok: false, message: 'No active match to save.' };
    }
    try {
      const json = this.engine.serialize();
      localStorage.setItem(SAVE_STORAGE_KEY, json);
      writeSavedGameMeta(this.engine);
      return { ok: true, message: 'Game saved successfully!' };
    } catch (err) {
      console.error('Save failed:', err);
      return { ok: false, message: 'Failed to save (storage quota exceeded).' };
    }
  }

  private exportSaveFile(): void {
    if (!this.engine) return;
    const json = this.engine.serialize();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aoe2-skirmish-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  private returnToMainMenu(): void {
    this.visits.reset();
    this.matchActive = false;
    this.victoryShown = false;
    this.engine = null;
    this.accumulator = 0;
    this.techTree.close();
    this.menus.hidePauseMenu();
    this.menus.hideGameOver();
    this.hud?.setVisible(false);
    this.syncDebugHandle();
    this.menus.showTitleScreen();
  }

  // =========================================================================
  // Fixed-Timestep Simulation, Spatial Audio, Rendering & Throttled HUD Loop
  // =========================================================================

  private startLoop(): void {
    this.lastFrameTime = performance.now();
    const tickFrame = (now: number) => {
      // Schedule next frame first so a transient error can never permanently freeze the game loop
      this.rafId = requestAnimationFrame(tickFrame);
      const rawDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      try {
        this.updateFrame(rawDt);
      } catch (err) {
        console.error('Frame update error (recovered):', err);
      }
    };
    this.rafId = requestAnimationFrame(tickFrame);
  }

  private updateFrame(dt: number): void {
    this.sound.update(dt);

    this.listenTimer += dt;
    const listening = this.listenTimer >= 0.2;
    if (listening) this.listenTimer = 0;
    if (!this.matchActive || !this.engine || !this.renderer) {
      if (listening) this.sound.setScene(null);
      return;
    }

    const engine = this.engine;
    const renderer = this.renderer;

    // Step deterministic simulation on fixed SIM_DT = 1/20s ticks with a strict wall-clock budget
    const modalBlocked = this.isSimBlockedByModal();
    if (!engine.paused && !modalBlocked && engine.winnerTeam === null) {
      const simBudgetStart = performance.now();
      this.accumulator += dt * Math.max(0.25, engine.gameSpeed);
      let steps = 0;
      while (this.accumulator >= SIM_DT && steps < MAX_SIM_STEPS_PER_FRAME) {
        engine.step();
        this.accumulator -= SIM_DT;
        steps++;
        if (engine.winnerTeam !== null) {
          this.accumulator = 0;
          break;
        }
        if (performance.now() - simBudgetStart >= MAX_SIM_BUDGET_MS) {
          this.accumulator = 0;
          break;
        }
      }
      if (steps >= MAX_SIM_STEPS_PER_FRAME && this.accumulator > SIM_DT) {
        this.accumulator = 0;
      }
    }

    // Drain spatial sound events into Web Audio SoundEngine (compute viewport only when needed)
    const soundEvents = engine.drainSoundEvents();
    const audioActive = this.sound.unlocked && !this.sound.muted;
    const insideListener = this.visits.listenerTile();
    const needVp = (!insideListener && soundEvents.length > 0 && audioActive) || (listening && audioActive && !modalBlocked && !engine.paused);
    const vp = needVp ? renderer.getViewport() : null;
    if (soundEvents.length > 0 && (insideListener || vp)) {
      const lx = insideListener ? insideListener[0] : vp!.centerTileX;
      const ly = insideListener ? insideListener[1] : vp!.centerTileY;
      for (let i = 0; i < soundEvents.length; i++) {
        this.sound.play(soundEvents[i], lx, ly, engine.gameSpeed);
      }
    }

    // Trigger Victory / Defeat Post-Game Screen on match conclusion
    if (engine.winnerTeam !== null && !this.victoryShown) {
      this.victoryShown = true;
      const human = engine.players[engine.humanPlayerId];
      const won = human && engine.winnerTeam === human.team;
      this.sound.play({ sound: won ? 'victory' : 'defeat' });
      this.hud?.refresh();
      this.menus.showGameOver(engine);
    }

    // Render interpolated 60 FPS isometric battlefield
    const alpha = Math.max(0, Math.min(1, this.accumulator / SIM_DT));
    if (!this.visits.covering) renderer.render(alpha, dt);
    const sky = renderer.getSky();
    this.visits.update(dt);
    if (sky.thunder) this.sound.thunder();
    if (listening) {
      this.sound.setScene(
        modalBlocked || engine.paused || !audioActive || !vp ? null : listen(engine, vp, sky)
      );
    }

    // Throttled HUD & Isometric Minimap refresh (skipped while fullscreen modals cover the UI)
    if (!modalBlocked) {
      this.hudRefreshTimer += dt;
      if (this.hudRefreshTimer >= HUD_REFRESH_INTERVAL) {
        this.hudRefreshTimer = 0;
        this.hud?.refresh();
      }
    }
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

// Bootstrap once DOM is ready
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => {
    new AoE2App();
  });
} else {
  new AoE2App();
}
