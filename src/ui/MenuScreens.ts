// Age of Empires II Title & Skirmish Setup, Loading Overlay, Pause Menu & Post-Game Victory/Defeat Screens

import { graphics, type Quality } from '../render/GraphicsSettings';
import type { IGameEngine, ISoundEngine } from '../core/contracts';
import type {
  AgeId,
  CivId,
  MapSize,
  MapType,
  MatchConfig,
  MatchPreset,
  StartingResourcesMode,
  VictoryMode,
} from '../core/types';
import { isTownMatch, isTurkishPostImperialBattle, townMapSizeFor } from '../town/Town';
import { AGE_NAMES, MAP_SIZE_TILES, PLAYER_COLORS, SIM_DT } from '../core/types';
import { CIVS, TECHS, UNITS, isPostImperialConfig } from '../sim/GameData';
import { BUILDING_SPRITE_MANIFEST, UNIT_SPRITE_MANIFEST } from '../assets/SpriteManifest';
import { battleCry } from '../audio/BattleCry';

export const SAVE_STORAGE_KEY = 'aoe2_web_save_v1';
export const SAVE_META_KEY = 'aoe2_web_save_meta_v1';

interface SavedGameMeta {
  savedAt: string;
  playerCiv: CivId;
  aiCiv: CivId;
  mapType: MapType;
  ageName: string;
  clock: string;
}

export interface MenuCallbacks {
  onLaunchSkirmish: (config: MatchConfig) => void;
  onContinueSavedGame: () => void;
  onLoadSaveJson: (json: string) => void;
  onOpenTechTree: (civ?: CivId) => void;
  onResumeGame: () => void;
  onRestartMatch: () => void;
  onReturnToMainMenu: () => void;
  onSaveToLocalStorage: () => { ok: boolean; message: string };
  onExportSaveFile: () => void;
}

const MAP_FLAVOR: Record<MapType, string> = {
  anadolu: 'Broad sunlit Anatolian plateau with an established Cumhuriyet Meydanı, boulevards, railway, wheat & sunflower fields, and endless room to grow.',
  riverlands: 'A green valley split by a winding river. Hold the three fords, or lose the far bank.',
  arabia: 'Open rolling plains and scattered hills. Fast early aggression and dynamic flanking battles.',
  black_forest: 'Dense ancient woodlands connected by narrow defensible chokepoints. Ideal for booming and late-game siege.',
  gold_rush: 'Rich gold deposits clustered in the contested center of the map. Control the middle to fund an unstoppable imperial army.',
};

const LOADING_TIPS: string[] = [
  'Hold Right-Click and drag anywhere on the map to smoothly pan around the battlefield.',
  'Hold Ctrl while placing buildings to queue multiple in a row — Villagers will automatically move on to the next unfinished structure!',
  'Click and drag when placing Stone or Palisade Walls to set direction and length. Gates auto-align to walls or rotate with R.',
  'Keep your Town Center constantly training Villagers until you reach a thriving economy.',
  'Briton foot archers gain +1 range in Castle Age and +1 more in Imperial Age — protect them with Pikemen!',
  'Saracen Markets have only a 5% trade fee, allowing rapid resource balancing in early rushes.',
  'Press "." to cycle through Idle Villagers and "H" to jump directly to your Town Center.',
  'Use Staggered Formation (C) to minimize splash damage from enemy Mangonels and Onagers.',
  'Garrison Relics inside your Monastery to generate a permanent trickle of Gold.',
];

export class MenuScreens {
  private host: HTMLElement;
  private sound: ISoundEngine;
  private callbacks: MenuCallbacks;

  private titleScreenEl: HTMLElement;
  private loadingOverlayEl: HTMLElement;
  private pauseBackdropEl: HTMLElement;
  private gameOverBackdropEl: HTMLElement;

  // Loading refs
  private loadingStatusEl!: HTMLElement;
  private loadingFillEl!: HTMLElement;
  private loadingTipEl!: HTMLElement;

  // Title / Skirmish state & refs
  private config: MatchConfig;
  private presetCards = new Map<MatchPreset, HTMLButtonElement>();
  private imperialBadgeEl!: HTMLElement;
  private startingAgeSelectEl!: HTMLSelectElement;
  private resSelectEl!: HTMLSelectElement;
  private pCivSelectEl!: HTMLSelectElement;
  private peacefulSelectEl!: HTMLSelectElement;
  private mapSelectEl!: HTMLSelectElement;
  private sizeSelectEl!: HTMLSelectElement;
  private launchBtnEl!: HTMLButtonElement;
  private civPreviewEl!: HTMLElement;
  private mapFlavorEl!: HTMLElement;
  private continueBtnEl!: HTMLButtonElement;
  private playerSwatchEls: HTMLButtonElement[] = [];
  private aiSwatchEls: HTMLButtonElement[] = [];
  private seedInputEl!: HTMLInputElement;

  // Pause menu refs
  private pauseToastEl!: HTMLElement;
  private pauseLoadBtnEl!: HTMLButtonElement;
  private fileInputEl: HTMLInputElement;

  // Game Over refs
  private gameOverModalEl!: HTMLElement;

  private pauseOpen = false;
  private gameOverOpen = false;

  constructor(host: HTMLElement, sound: ISoundEngine, callbacks: MenuCallbacks) {
    this.host = host;
    this.sound = sound;
    this.callbacks = callbacks;

    this.config = {
      seed: Math.floor(Math.random() * 899999) + 100000,
      mapType: 'anadolu',
      mapSize: 'large',
      victoryMode: 'standard',
      startingResources: '10k',
      startingAge: 3,
      postImperial: true,
      preset: 'free_build',
      peaceful: true,
      maxPop: 200,
      playerCiv: 'turkiye',
      playerColor: 1, // Crimson Red
      aiCiv: 'saracens',
      aiColor: 0, // Royal Blue
      aiDifficulty: 'standard',
      daylight: 'day',
      discoveries: false,
      hero: false,
      tokatci: false,
    };

    // Hidden file input for JSON save import
    this.fileInputEl = document.createElement('input');
    this.fileInputEl.type = 'file';
    this.fileInputEl.accept = '.json,application/json';
    this.fileInputEl.className = 'aoe-hidden';
    this.fileInputEl.addEventListener('change', () => this.handleFileImport());
    this.host.appendChild(this.fileInputEl);

    this.titleScreenEl = this.buildTitleScreen();
    this.loadingOverlayEl = this.buildLoadingOverlay();
    this.pauseBackdropEl = this.buildPauseMenu();
    this.gameOverBackdropEl = this.buildGameOverScreen();

    this.host.append(
      this.titleScreenEl,
      this.loadingOverlayEl,
      this.pauseBackdropEl,
      this.gameOverBackdropEl,
    );

    this.refreshSaveButtons();
  }

  public getCurrentConfig(): MatchConfig {
    return { ...this.config };
  }

  public showTitleScreen(): void {
    this.hidePauseMenu();
    this.hideGameOver();
    this.hideLoading();
    this.refreshSaveButtons();
    this.titleScreenEl.classList.remove('aoe-hidden');
  }

  public hideTitleScreen(): void {
    this.titleScreenEl.classList.add('aoe-hidden');
  }

  public isTitleScreenOpen(): boolean {
    return !this.titleScreenEl.classList.contains('aoe-hidden');
  }

  public showLoading(status = 'Preparing the Battlefield...'): void {
    this.loadingStatusEl.textContent = status;
    this.loadingFillEl.style.width = '4%';
    this.loadingTipEl.textContent =
      LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)];
    this.loadingOverlayEl.classList.remove('aoe-hidden');
  }

  public setLoadingProgress(progress: number, status?: string): void {
    const pct = Math.max(4, Math.min(100, Math.round(progress * 100)));
    this.loadingFillEl.style.width = `${pct}%`;
    if (status) this.loadingStatusEl.textContent = status;
  }

  public hideLoading(): void {
    this.loadingOverlayEl.classList.add('aoe-hidden');
  }

  public showPauseMenu(): void {
    this.pauseOpen = true;
    this.pauseToastEl.textContent = '';
    this.refreshSaveButtons();
    this.pauseBackdropEl.classList.remove('aoe-hidden');
  }

  public hidePauseMenu(): void {
    this.pauseOpen = false;
    this.pauseBackdropEl.classList.add('aoe-hidden');
  }

  public isPauseMenuOpen(): boolean {
    return this.pauseOpen;
  }

  public showGameOver(engine: IGameEngine): void {
    this.hidePauseMenu();
    this.gameOverOpen = true;
    this.renderGameOverContents(engine);
    this.gameOverBackdropEl.classList.remove('aoe-hidden');
  }

  public hideGameOver(): void {
    this.gameOverOpen = false;
    this.gameOverBackdropEl.classList.add('aoe-hidden');
  }

  public isGameOverOpen(): boolean {
    return this.gameOverOpen;
  }

  public refreshSaveButtons(): void {
    const hasSave = hasSavedGameInStorage();
    const meta = readSavedGameMeta();

    this.continueBtnEl.disabled = !hasSave;
    if (hasSave && meta) {
      this.continueBtnEl.textContent = `Continue (${CIVS[meta.playerCiv].name} · ${meta.ageName} · ${meta.clock})`;
      this.continueBtnEl.title = `Saved ${meta.savedAt}`;
    } else if (hasSave) {
      this.continueBtnEl.textContent = 'Continue Saved Game';
      this.continueBtnEl.title = 'Resume your saved skirmish match';
    } else {
      this.continueBtnEl.textContent = 'Continue Saved Game';
      this.continueBtnEl.title = 'No saved game found in browser storage';
    }

    if (this.pauseLoadBtnEl) {
      this.pauseLoadBtnEl.disabled = !hasSave;
    }
  }

  public destroy(): void {
    this.titleScreenEl.remove();
    this.loadingOverlayEl.remove();
    this.pauseBackdropEl.remove();
    this.gameOverBackdropEl.remove();
    this.fileInputEl.remove();
  }

  // =========================================================================
  // 1. Main Title & Skirmish Setup Screen
  // =========================================================================

  private buildTitleScreen(): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'aoe-title-screen';

    const shell = document.createElement('div');
    shell.className = 'aoe-title-shell aoe-wood-panel';
    screen.appendChild(shell);

    // Heraldic Title Banner
    const banner = document.createElement('div');
    banner.className = 'aoe-title-banner';
    banner.innerHTML = `
      <div class="aoe-title-crown"><i></i> Single-player <i></i></div>
      <h1 class="aoe-title-h1">AGE OF EMPIRES II</h1>
      <div class="aoe-title-sub">Skirmish</div>
    `;
    shell.appendChild(banner);

    // Skirmish Setup 2-Column Ledger (with Full-Width Game Mode Preset Selector on top)
    const grid = document.createElement('div');
    grid.className = 'aoe-skirmish-grid aoe-scroll';
    shell.appendChild(grid);

    // GAME MODE PRESET SELECTOR (3 inviting cards)
    const presetStrip = document.createElement('div');
    presetStrip.className = 'aoe-preset-strip';

    const classicCard = document.createElement('button');
    classicCard.type = 'button';
    classicCard.className = 'aoe-preset-card';
    classicCard.dataset.preset = 'classic';
    classicCard.innerHTML = `
      <div class="aoe-preset-icon">
        <img src="${BUILDING_SPRITE_MANIFEST.town_center.baseUrl}" alt="Town Center" />
      </div>
      <div class="aoe-preset-body">
        <div class="aoe-preset-head">
          <span class="aoe-preset-title">Classic Skirmish</span>
          <span class="aoe-preset-tag">Dark Age</span>
        </div>
        <div class="aoe-preset-desc">
          Found a village with three workers and a scout. Advance through four ages.
        </div>
      </div>
    `;
    classicCard.addEventListener('click', () => {
      this.applyPreset('classic');
    });

    const postImperialCard = document.createElement('button');
    postImperialCard.type = 'button';
    postImperialCard.className = 'aoe-preset-card is-post-imperial';
    postImperialCard.dataset.preset = 'post_imperial';
    postImperialCard.innerHTML = `
      <div class="aoe-preset-icon">
        <img src="${BUILDING_SPRITE_MANIFEST.castle.baseUrl}" alt="Castle" />
      </div>
      <div class="aoe-preset-body">
        <div class="aoe-preset-head">
          <span class="aoe-preset-title">Post-Imperial</span>
          <span class="aoe-preset-tag is-gold">All Unlocked</span>
        </div>
        <div class="aoe-preset-desc">
          Build your city with every technology, building and elite unit available.
        </div>
      </div>
    `;
    postImperialCard.addEventListener('click', () => {
      this.applyPreset('post_imperial');
    });

    const imperialCard = document.createElement('button');
    imperialCard.type = 'button';
    imperialCard.className = 'aoe-preset-card is-imperial';
    imperialCard.dataset.preset = 'imperial_siege';
    imperialCard.innerHTML = `
      <div class="aoe-preset-icon">
        <img src="${UNIT_SPRITE_MANIFEST.bombard_cannon.baseUrl}" alt="Bombard Cannon" />
      </div>
      <div class="aoe-preset-body">
        <div class="aoe-preset-head">
          <span class="aoe-preset-title">Imperial Siege</span>
          <span class="aoe-preset-tag is-gold">Instant War</span>
        </div>
        <div class="aoe-preset-desc">
          Take command of a fortress, siege engines and an army ready for battle.
        </div>
      </div>
    `;
    imperialCard.addEventListener('click', () => {
      this.applyPreset('imperial_siege');
    });

    const freeBuildCard = document.createElement('button');
    freeBuildCard.type = 'button';
    freeBuildCard.className = 'aoe-preset-card is-free-build';
    freeBuildCard.dataset.preset = 'free_build';
    freeBuildCard.innerHTML = `
      <div class="aoe-preset-icon">
        <img src="${BUILDING_SPRITE_MANIFEST.town_center.archVariants?.anatolia_modern ?? BUILDING_SPRITE_MANIFEST.town_center.baseUrl}" alt="Belediye Meydanı" />
      </div>
      <div class="aoe-preset-body">
        <div class="aoe-preset-head">
          <span class="aoe-preset-title">Şehir İnşası</span>
          <span class="aoe-preset-tag is-gold">Peaceful</span>
        </div>
        <div class="aoe-preset-desc">
          Build a living Anatolian Turkish town in peace with all buildings unlocked and passive trade income.
        </div>
      </div>
    `;
    freeBuildCard.addEventListener('click', () => {
      this.applyPreset('free_build');
    });

    this.presetCards.set('free_build', freeBuildCard);
    this.presetCards.set('classic', classicCard);
    this.presetCards.set('post_imperial', postImperialCard);
    this.presetCards.set('imperial_siege', imperialCard);
    presetStrip.append(freeBuildCard, classicCard, postImperialCard, imperialCard);
    grid.appendChild(presetStrip);

    // LEFT COLUMN: Civilizations, Colors & Opponent
    const leftCard = document.createElement('div');
    leftCard.className = 'aoe-setup-card';

    const leftHeading = document.createElement('h3');
    leftHeading.className = 'aoe-setup-heading';
    leftHeading.textContent = 'Empires & Commanders';
    leftCard.appendChild(leftHeading);

    // Player Civ Selector
    const pCivSelect = this.createSelect<CivId>(
      [
        { value: 'turkiye', label: 'Türkiye (Anadolu Şehir Medeniyeti)' },
        { value: 'britons', label: 'Britons (Foot Archers)' },
        { value: 'saracens', label: 'Saracens (Camels & Market)' },
      ],
      this.config.playerCiv,
      (val) => {
        this.config.playerCiv = val;
        this.updateCivPreview();
        this.syncPresetUi();
      },
    );
    this.pCivSelectEl = pCivSelect;
    leftCard.appendChild(this.createFormRow('Your Civilization', pCivSelect));

    // Player Color Picker
    const pSwatches = document.createElement('div');
    pSwatches.className = 'aoe-color-swatches';
    this.playerSwatchEls = PLAYER_COLORS.map((c) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = `aoe-swatch${c.id === this.config.playerColor ? ' is-selected' : ''}`;
      sw.style.background = c.hex;
      sw.title = c.name;
      sw.addEventListener('click', () => {
        this.config.playerColor = c.id;
        if (this.config.aiColor === c.id) {
          this.config.aiColor = (c.id + 1) % PLAYER_COLORS.length;
        }
        this.syncColorSwatches();
        this.sound.play({ sound: 'ui_click' });
      });
      pSwatches.appendChild(sw);
      return sw;
    });
    leftCard.appendChild(this.createFormRow('Your Banner Color', pSwatches));

    // Live Civilization Bonus Card Preview
    this.civPreviewEl = document.createElement('div');
    this.civPreviewEl.className = 'aoe-civ-preview aoe-parchment-card';
    leftCard.appendChild(this.civPreviewEl);

    // AI Civ Selector
    const aiCivSelect = this.createSelect<CivId>(
      [
        { value: 'saracens', label: 'Saracens' },
        { value: 'britons', label: 'Britons' },
        { value: 'turkiye', label: 'Türkiye' },
      ],
      this.config.aiCiv,
      (val) => {
        this.config.aiCiv = val;
        this.updateMapSizes();
        this.syncPresetUi();
      },
    );
    leftCard.appendChild(this.createFormRow('AI Civilization', aiCivSelect));

    // AI Color Picker
    const aiSwatches = document.createElement('div');
    aiSwatches.className = 'aoe-color-swatches';
    this.aiSwatchEls = PLAYER_COLORS.map((c) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = `aoe-swatch${c.id === this.config.aiColor ? ' is-selected' : ''}`;
      sw.style.background = c.hex;
      sw.title = c.name;
      sw.addEventListener('click', () => {
        this.config.aiColor = c.id;
        if (this.config.playerColor === c.id) {
          this.config.playerColor = (c.id + 1) % PLAYER_COLORS.length;
        }
        this.syncColorSwatches();
        this.sound.play({ sound: 'ui_click' });
      });
      aiSwatches.appendChild(sw);
      return sw;
    });
    leftCard.appendChild(this.createFormRow('AI Banner Color', aiSwatches));

    // AI Difficulty
    const diffSelect = this.createSelect<'standard' | 'moderate' | 'hard'>(
      [
        { value: 'standard', label: 'Standard (Relaxed)' },
        { value: 'moderate', label: 'Moderate (Balanced)' },
        { value: 'hard', label: 'Hard (Aggressive)' },
      ],
      this.config.aiDifficulty,
      (val) => {
        this.config.aiDifficulty = val;
      },
    );
    leftCard.appendChild(this.createFormRow('AI Difficulty', diffSelect));

    this.peacefulSelectEl = this.createSelect<'peaceful' | 'skirmish'>(
      [
        { value: 'peaceful', label: 'Peaceful / Free-Build (No AI Attacks)' },
        { value: 'skirmish', label: 'Standard Skirmish (AI Attacks)' },
      ],
      this.config.peaceful ? 'peaceful' : 'skirmish',
      (val) => {
        this.config.peaceful = val === 'peaceful';
        this.updateMapSizes();
        this.syncPresetUi();
      },
    );
    leftCard.appendChild(this.createFormRow('Hostility Mode', this.peacefulSelectEl));

    // RIGHT COLUMN: Battlefield & Rules
    const rightCard = document.createElement('div');
    rightCard.className = 'aoe-setup-card';

    const rightHeading = document.createElement('h3');
    rightHeading.className = 'aoe-setup-heading';
    rightHeading.textContent = 'Battlefield & Rules';
    rightCard.appendChild(rightHeading);

    const mapSelect = this.createSelect<MapType>(
      [
        { value: 'anadolu', label: 'Anadolu İlçesi (Anatolian Town)' },
        { value: 'arabia', label: 'Arabia' },
        { value: 'riverlands', label: 'Riverlands' },
        { value: 'black_forest', label: 'Black Forest' },
        { value: 'gold_rush', label: 'Gold Rush' },
      ],
      this.config.mapType,
      (val) => {
        this.config.mapType = val;
        this.mapFlavorEl.textContent = MAP_FLAVOR[val];
      },
    );
    this.mapSelectEl = mapSelect;
    rightCard.appendChild(this.createFormRow('Map Style', mapSelect));

    this.mapFlavorEl = document.createElement('div');
    this.mapFlavorEl.className = 'aoe-map-flavor';
    this.mapFlavorEl.textContent = MAP_FLAVOR[this.config.mapType];
    rightCard.appendChild(this.mapFlavorEl);

    this.imperialBadgeEl = document.createElement('div');
    this.imperialBadgeEl.className = 'aoe-preset-gold-badge aoe-hidden';
    this.imperialBadgeEl.innerHTML =
      '<strong>⚔ Imperial Fortress &amp; Siege Ready:</strong> Begin in Imperial Age with a fortified Castle, Bombard Towers, Trebuchets, Bombard Cannons, Elite Armies &amp; 5,000 starting resources.';
    rightCard.appendChild(this.imperialBadgeEl);

    const sizeSelect = this.createSelect<MapSize>(
      [
        { value: 'tiny', label: `Tiny (${MAP_SIZE_TILES.tiny}×${MAP_SIZE_TILES.tiny})` },
        { value: 'small', label: `Small (${MAP_SIZE_TILES.small}×${MAP_SIZE_TILES.small})` },
        { value: 'medium', label: `Medium (${MAP_SIZE_TILES.medium}×${MAP_SIZE_TILES.medium})` },
        { value: 'large', label: `Large (${MAP_SIZE_TILES.large}×${MAP_SIZE_TILES.large})` },
        { value: 'huge', label: `Huge (${MAP_SIZE_TILES.huge}×${MAP_SIZE_TILES.huge})` },
      ],
      this.config.mapSize,
      (val) => {
        this.config.mapSize = val;
      },
    );
    this.sizeSelectEl = sizeSelect;
    rightCard.appendChild(this.createFormRow('Map Size', sizeSelect));

    this.startingAgeSelectEl = this.createSelect<'post_imperial' | '0' | '1' | '2' | '3'>(
      [
        { value: 'post_imperial', label: 'Post-Imperial (All Unlocked)' },
        { value: '0', label: 'Dark Age' },
        { value: '1', label: 'Feudal Age' },
        { value: '2', label: 'Castle Age' },
        { value: '3', label: 'Imperial Age' },
      ],
      this.config.postImperial
        ? 'post_imperial'
        : (String(this.config.startingAge ?? 0) as '0' | '1' | '2' | '3'),
      (val) => {
        if (val === 'post_imperial') {
          this.config.startingAge = 3;
          this.config.postImperial = true;
          if (this.config.preset === 'classic') {
            this.config.preset = 'post_imperial';
          }
        } else {
          const nextAge = Number(val) as AgeId;
          this.config.startingAge = nextAge;
          this.config.postImperial = false;
          if (
            this.config.preset === 'post_imperial' ||
            (this.config.preset === 'imperial_siege' && nextAge !== 3)
          ) {
            this.config.preset = 'classic';
          }
        }
        this.updateMapSizes();
        this.syncPresetUi();
      },
    );
    rightCard.appendChild(this.createFormRow('Starting Age', this.startingAgeSelectEl));

    this.resSelectEl = this.createSelect<StartingResourcesMode>(
      [
        { value: '10k', label: '10,000 Each (10K F / W / G / S)' },
        { value: 'standard', label: 'Standard (200F / 200W)' },
        { value: 'high', label: 'High (1000F / 1000W / 800G)' },
        { value: 'deathmatch', label: 'Deathmatch (20K F/W · 10K G · 5K S)' },
      ],
      this.config.startingResources,
      (val) => {
        this.config.startingResources = val;
        this.syncPresetUi();
      },
    );
    rightCard.appendChild(this.createFormRow('Starting Resources', this.resSelectEl));

    const daylightSelect = this.createSelect<NonNullable<MatchConfig['daylight']>>(
      [
        { value: 'cycle', label: 'Day and night' },
        { value: 'day', label: 'Always day' },
        { value: 'golden', label: 'Golden hour' },
        { value: 'night', label: 'Always night' },
      ],
      this.config.daylight ?? 'cycle',
      (val) => {
        this.config.daylight = val;
      },
    );
    rightCard.appendChild(this.createFormRow('Time of Day', daylightSelect));

    const findsSelect = this.createSelect<'on' | 'off'>(
      [
        { value: 'on', label: 'Scattered finds' },
        { value: 'off', label: 'None' },
      ],
      this.config.discoveries ? 'on' : 'off',
      (val) => {
        this.config.discoveries = val === 'on';
      },
    );
    rightCard.appendChild(this.createFormRow('Discoveries', findsSelect));

    const heroSelect = this.createSelect<'both' | 'poyraz' | 'tokatci' | 'off'>(
      [
        { value: 'both', label: 'Poyraz Alp + Tokatçı' },
        { value: 'poyraz', label: 'Poyraz Alp' },
        { value: 'tokatci', label: 'Tokatçı' },
        { value: 'off', label: 'None' },
      ],
      this.config.tokatci ? (this.config.hero ? 'both' : 'tokatci') : (this.config.hero ? 'poyraz' : 'off'),
      (val) => {
        this.config.hero = val === 'poyraz' || val === 'both';
        this.config.tokatci = val === 'tokatci' || val === 'both';
      },
    );
    rightCard.appendChild(this.createFormRow('Your Heroes', heroSelect));

    const popSelect = this.createSelect<string>(
      [
        { value: '100', label: '100 Population' },
        { value: '150', label: '150 Population' },
        { value: '200', label: '200 Population' },
      ],
      String(this.config.maxPop),
      (val) => {
        this.config.maxPop = Number(val);
      },
    );
    rightCard.appendChild(this.createFormRow('Population Limit', popSelect));

    const victorySelect = this.createSelect<VictoryMode>(
      [
        { value: 'standard', label: 'Standard (Conquest / Relics / Wonder)' },
        { value: 'conquest', label: 'Conquest (Destroy All Enemies)' },
      ],
      this.config.victoryMode,
      (val) => {
        this.config.victoryMode = val;
      },
    );
    rightCard.appendChild(this.createFormRow('Victory Condition', victorySelect));

    // Map Seed row
    const seedWrap = document.createElement('div');
    seedWrap.style.display = 'flex';
    seedWrap.style.gap = '6px';
    this.seedInputEl = document.createElement('input');
    this.seedInputEl.type = 'number';
    this.seedInputEl.className = 'aoe-input';
    this.seedInputEl.style.minWidth = '112px';
    this.seedInputEl.style.width = '112px';
    this.seedInputEl.value = String(this.config.seed);
    this.seedInputEl.addEventListener('change', () => {
      const parsed = Number(this.seedInputEl.value);
      this.config.seed = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 42;
    });

    const randSeedBtn = document.createElement('button');
    randSeedBtn.type = 'button';
    randSeedBtn.className = 'aoe-btn';
    randSeedBtn.style.padding = '4px 10px';
    randSeedBtn.textContent = 'Random';
    randSeedBtn.addEventListener('click', () => {
      this.config.seed = Math.floor(Math.random() * 899999) + 100000;
      this.seedInputEl.value = String(this.config.seed);
      this.sound.play({ sound: 'ui_click' });
    });
    seedWrap.append(this.seedInputEl, randSeedBtn);
    rightCard.appendChild(this.createFormRow('Map Seed', seedWrap));

    grid.append(leftCard, rightCard);

    // Footer Action Bar
    const footer = document.createElement('div');
    footer.className = 'aoe-title-footer';

    const secondaryActions = document.createElement('div');
    secondaryActions.className = 'aoe-title-actions';

    const techTreeBtn = document.createElement('button');
    techTreeBtn.type = 'button';
    techTreeBtn.className = 'aoe-btn';
    techTreeBtn.textContent = 'View Tech Tree';
    techTreeBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play({ sound: 'ui_click' });
      this.callbacks.onOpenTechTree(this.config.playerCiv);
    });

    this.continueBtnEl = document.createElement('button');
    this.continueBtnEl.type = 'button';
    this.continueBtnEl.className = 'aoe-btn aoe-btn-gold';
    this.continueBtnEl.textContent = 'Continue Saved Game';
    this.continueBtnEl.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play({ sound: 'ui_click' });
      this.callbacks.onContinueSavedGame();
    });

    const configure = document.createElement('button');
    configure.type = 'button';
    configure.className = 'aoe-btn customize';
    configure.setAttribute('aria-expanded','false');
    configure.textContent = 'Match settings';
    const summary = document.createElement('div');
    summary.className = 'match-summary';
    const summarize = () => {
      const c = this.config;
      const title = (s: string) => s.split('_').map(w => w[0].toUpperCase()+w.slice(1)).join(' ');
      summary.textContent = CIVS[c.playerCiv].name+'  vs  '+CIVS[c.aiCiv].name+'    ·    '+
        title(c.mapType)+'    ·    '+title(c.mapSize)+'    ·    '+title(c.aiDifficulty)+' AI';
    };
    summarize();
    shell.addEventListener('change', summarize);
    shell.insertBefore(summary,grid);
    configure.addEventListener('click',()=>{
      const expanded = shell.classList.toggle('customizing');
      configure.setAttribute('aria-expanded',String(expanded));
      configure.textContent = expanded ? 'Done' : 'Match settings';
      grid.scrollTop = 0;
      this.sound.play({sound:'ui_click'});
    });
    secondaryActions.append(configure, techTreeBtn, this.continueBtnEl);

    this.launchBtnEl = document.createElement('button');
    this.launchBtnEl.type = 'button';
    this.launchBtnEl.className = 'aoe-btn aoe-btn-primary aoe-launch-btn';
    this.launchBtnEl.textContent = '⚔ Launch Skirmish';
    this.launchBtnEl.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play({ sound: 'horn_horn' });
      const parsedSeed = Number(this.seedInputEl.value);
      if (Number.isFinite(parsedSeed) && parsedSeed > 0) {
        this.config.seed = Math.floor(parsedSeed);
      }
      this.callbacks.onLaunchSkirmish({ ...this.config });
    });

    footer.append(secondaryActions, this.launchBtnEl);
    shell.appendChild(footer);

    this.updateCivPreview();
    this.syncPresetUi();
    return screen;
  }

  private applyPreset(preset: MatchPreset): void {
    this.config.preset = preset;
    if (preset === 'free_build') {
      this.config.startingAge = 3;
      this.config.postImperial = true;
      this.config.peaceful = true;
      this.config.startingResources = '10k';
      this.config.playerCiv = 'turkiye';
      this.config.mapType = 'anadolu';
      this.config.mapSize = 'large';
      if (this.pCivSelectEl) this.pCivSelectEl.value = 'turkiye';
      if (this.mapSelectEl) {
        this.mapSelectEl.value = 'anadolu';
        this.mapFlavorEl.textContent = MAP_FLAVOR.anadolu;
      }
      if (this.sizeSelectEl) this.sizeSelectEl.value = 'large';
      this.updateCivPreview();
    } else if (preset === 'post_imperial') {
      this.config.startingAge = 3;
      this.config.postImperial = true;
      this.config.peaceful = false;
    } else if (preset === 'imperial_siege') {
      this.config.startingAge = 3;
      this.config.postImperial = true;
      this.config.peaceful = false;
    } else {
      this.config.startingAge = 0;
      this.config.postImperial = false;
      this.config.peaceful = false;
    }
    this.startingAgeSelectEl.value = this.config.postImperial
      ? 'post_imperial'
      : String(this.config.startingAge ?? 0);
    this.resSelectEl.value = this.config.startingResources;
    if (this.peacefulSelectEl) {
      this.peacefulSelectEl.value = this.config.peaceful ? 'peaceful' : 'skirmish';
    }
    this.updateMapSizes();
    this.syncPresetUi();
    this.titleScreenEl.querySelector('.match-summary')?.dispatchEvent(new Event('change', { bubbles: true }));
    this.sound.unlock();
    this.sound.play({ sound: 'ui_click' });
  }

  private syncPresetUi(): void {
    const activePreset: MatchPreset = this.config.preset ?? 'classic';
    for (const [key, card] of this.presetCards.entries()) {
      const selected = key === activePreset;
      card.classList.toggle('is-selected', selected);
      card.setAttribute('aria-pressed', String(selected));
    }
    const isFreeBuild = activePreset === 'free_build';
    const isImperialSiege = activePreset === 'imperial_siege';
    const isPostImp = Boolean(this.config.postImperial || activePreset === 'post_imperial');
    const resSummary =
      this.config.startingResources === '10k'
        ? '10,000 of each starting resource'
        : this.config.startingResources === 'deathmatch'
          ? 'Deathmatch stockpile resources'
          : isImperialSiege
            ? '5,000 starting resources (3,000 Stone)'
            : this.config.startingResources === 'high'
              ? 'High starting resources'
              : 'Standard starting resources';

    if (isFreeBuild) {
      this.imperialBadgeEl.innerHTML =
        `<strong>🏙 Şehir İnşası · Peaceful Free-Build:</strong> Start with an established Anatolian Town Square, shops, apartments &amp; streets. All buildings unlocked, passive income active, and AI stays peaceful.`;
      this.imperialBadgeEl.classList.remove('aoe-hidden');
      this.launchBtnEl.textContent = '🏙 Şehir İnşasını Başlat';
    } else if (isImperialSiege) {
      this.imperialBadgeEl.innerHTML =
        `<strong>⚔ Imperial Fortress &amp; Siege Ready:</strong> Begin with a fortified Castle, Bombard Towers, Trebuchets, Bombard Cannons, Elite Armies${isPostImp ? ', all buildings/upgrades unlocked' : ''} &amp; ${resSummary}.`;
      this.imperialBadgeEl.classList.remove('aoe-hidden');
      this.launchBtnEl.textContent = '⚔ Launch Imperial Siege';
    } else if (isPostImp && isTurkishPostImperialBattle(this.config)) {
      const rivalCiv = this.config.playerCiv === 'turkiye' ? this.config.aiCiv : this.config.playerCiv;
      const battleSize = townMapSizeFor(this.config);
      this.imperialBadgeEl.innerHTML =
        `<strong>👑 Post-Imperial · Türkiye vs ${escapeHtml(CIVS[rivalCiv].name)}:</strong> Grand ${battleSize}×${battleSize} battlefield! Türkiye starts with its full Şehir İnşası town &amp; living civilians; the rival starts with a comparable Post-Imperial city. Neither side begins with soldiers — workers &amp; vulnerable townsfolk only, with ${resSummary}.`;
      this.imperialBadgeEl.classList.remove('aoe-hidden');
      this.launchBtnEl.textContent = '⚔ Launch Post-Imperial';
    } else if (isPostImp) {
      this.imperialBadgeEl.innerHTML =
        `<strong>👑 Post-Imperial (All Unlocked):</strong> Every building (no prerequisites), technology, tower upgrade &amp; max-tier elite soldier is ready from second one with ${resSummary}.`;
      this.imperialBadgeEl.classList.remove('aoe-hidden');
      this.launchBtnEl.textContent = '⚔ Launch Post-Imperial';
    } else {
      this.imperialBadgeEl.classList.add('aoe-hidden');
      this.launchBtnEl.textContent = '⚔ Launch Skirmish';
    }
  }

  /** A whole town needs its own room, whatever size is chosen. */
  private updateMapSizes(): void {
    const town = isTownMatch(this.config);
    const townBattle = isTurkishPostImperialBattle(this.config);
    const minTownSize = townMapSizeFor(this.config);
    if (!this.sizeSelectEl) return;
    this.sizeSelectEl.disabled = town;
    this.sizeSelectEl.title = townBattle
      ? 'Türkiye vs rival Post-Imperial cities require the grand 320×320 battlefield.'
      : town
        ? 'The town and the country around it always take a map of this size.'
        : '';
    for (const o of Array.from(this.sizeSelectEl.options)) {
      const n = Math.max(MAP_SIZE_TILES[o.value as MapSize], minTownSize);
      o.textContent = townBattle
        ? `Grand battlefield (${n}×${n})`
        : town
          ? `Whole town (${n}×${n})`
          : `${o.value[0].toUpperCase()}${o.value.slice(1)} (${n}×${n})`;
    }
  }

  private updateCivPreview(): void {
    this.updateMapSizes();
    const civ = CIVS[this.config.playerCiv];
    const uu = UNITS[civ.uniqueUnit];
    const cut = TECHS[civ.castleUniqueTech];
    const iut = TECHS[civ.imperialUniqueTech];

    this.civPreviewEl.innerHTML = `
      <div class="aoe-civ-preview-head">
        <div class="aoe-civ-preview-unit">
          <img src="${UNIT_SPRITE_MANIFEST[civ.uniqueUnit].baseUrl}" alt="${uu.name}" />
        </div>
        <div>
          <h4>${civ.name}</h4>
          <div class="aoe-civ-preview-sub">${civ.subtitle} · Unique Unit: <strong>${uu.name}</strong></div>
        </div>
      </div>
      <ul>
        ${civ.bonuses.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
      </ul>
      <div class="aoe-civ-preview-foot">
        Unique Techs: ${cut.name}, ${iut.name} · Team Bonus: ${escapeHtml(civ.teamBonus)}
      </div>
    `;
  }

  private syncColorSwatches(): void {
    this.playerSwatchEls.forEach((el, idx) => {
      el.classList.toggle('is-selected', idx === this.config.playerColor);
    });
    this.aiSwatchEls.forEach((el, idx) => {
      el.classList.toggle('is-selected', idx === this.config.aiColor);
    });
  }

  // =========================================================================
  // 2. Loading Overlay
  // =========================================================================

  private buildLoadingOverlay(): HTMLElement {
    const overlay = document.createElement('div');
    overlay.className = 'aoe-loading-overlay aoe-hidden';

    const card = document.createElement('div');
    card.className = 'aoe-loading-card aoe-wood-panel';

    const title = document.createElement('h2');
    title.className = 'aoe-loading-title';
    title.textContent = 'MUSTER YOUR FORCES';

    this.loadingStatusEl = document.createElement('div');
    this.loadingStatusEl.className = 'aoe-loading-status';
    this.loadingStatusEl.textContent = 'Loading Isometric Sprites...';

    const track = document.createElement('div');
    track.className = 'aoe-loading-track';
    this.loadingFillEl = document.createElement('div');
    this.loadingFillEl.className = 'aoe-loading-fill';
    track.appendChild(this.loadingFillEl);

    this.loadingTipEl = document.createElement('div');
    this.loadingTipEl.className = 'aoe-loading-tip';
    this.loadingTipEl.textContent = LOADING_TIPS[0];

    card.append(title, this.loadingStatusEl, track, this.loadingTipEl);
    overlay.appendChild(card);
    return overlay;
  }

  // =========================================================================
  // 3. In-Game Pause / F10 Menu
  // =========================================================================

  private buildPauseMenu(): HTMLElement {
    const backdrop = document.createElement('div');
    backdrop.className = 'aoe-modal-backdrop aoe-hidden';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        this.callbacks.onResumeGame();
      }
    });

    const modal = document.createElement('div');
    modal.className = 'aoe-pause-modal aoe-wood-panel';
    backdrop.appendChild(modal);

    const header = document.createElement('div');
    header.className = 'aoe-modal-header';
    header.innerHTML = `<h2 class="aoe-modal-title" style="font-size:18px;margin:0 auto;">GAME MENU</h2>`;
    modal.appendChild(header);

    const body = document.createElement('div');
    body.className = 'aoe-pause-body';

    const resumeBtn = this.makeMenuBtn('Resume Match (Esc)', 'aoe-btn aoe-btn-primary', () => {
      this.callbacks.onResumeGame();
    });

    // Save Row: Quick Save + Export .JSON
    const saveRow = document.createElement('div');
    saveRow.className = 'aoe-pause-row';

    const quickSaveBtn = this.makeMenuBtn('Save Game', 'aoe-btn aoe-btn-gold', () => {
      const res = this.callbacks.onSaveToLocalStorage();
      this.pauseToastEl.textContent = res.message;
      this.pauseToastEl.style.color = res.ok ? '#86efac' : '#fca5a5';
      this.refreshSaveButtons();
    });

    const exportBtn = this.makeMenuBtn('Export .JSON', 'aoe-btn', () => {
      this.callbacks.onExportSaveFile();
      this.pauseToastEl.textContent = 'Save file downloaded.';
      this.pauseToastEl.style.color = '#86efac';
    });
    saveRow.append(quickSaveBtn, exportBtn);

    // Load Row: Load Local Save + Import .JSON
    const loadRow = document.createElement('div');
    loadRow.className = 'aoe-pause-row';

    this.pauseLoadBtnEl = this.makeMenuBtn('Load Saved', 'aoe-btn', () => {
      this.callbacks.onContinueSavedGame();
    });

    const importBtn = this.makeMenuBtn('Import .JSON', 'aoe-btn', () => {
      this.fileInputEl.value = '';
      this.fileInputEl.click();
    });
    loadRow.append(this.pauseLoadBtnEl, importBtn);

    const ttBtn = this.makeMenuBtn('Technology Tree', 'aoe-btn', () => {
      this.callbacks.onOpenTechTree();
    });

    const restartBtn = this.makeMenuBtn('Restart Skirmish', 'aoe-btn', () => {
      this.callbacks.onRestartMatch();
    });

    const mainMenuBtn = this.makeMenuBtn('Return to Main Menu', 'aoe-btn', () => {
      this.callbacks.onReturnToMainMenu();
    });

    this.pauseToastEl = document.createElement('div');
    this.pauseToastEl.className = 'aoe-pause-toast';

    const settings = document.createElement('div');
    settings.className = 'aoe-pause-settings';
    const picture = this.createSelect<Quality>(
      [
        { value: 'auto', label: 'Automatic' },
        { value: 'high', label: 'High' },
        { value: 'medium', label: 'Medium' },
        { value: 'low', label: 'Low (fastest)' },
      ],
      graphics.current.quality,
      (quality) => graphics.set({ quality }),
    );
    const toggle = (key: 'weather' | 'shake' | 'ambience') => this.createSelect<'on' | 'off'>(
      [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
      graphics.current[key] ? 'on' : 'off',
      (v) => graphics.set({ [key]: v === 'on' }),
    );
    const volume = document.createElement('input');
    volume.type = 'range';
    volume.min = '0';
    volume.max = '100';
    volume.value = String(Math.round(graphics.current.volume * 100));
    volume.className = 'aoe-range';
    volume.addEventListener('input', () => graphics.set({ volume: Number(volume.value) / 100 }));
    settings.append(
      this.createFormRow('Picture', picture),
      this.createFormRow('Weather', toggle('weather')),
      this.createFormRow('Nature sounds', toggle('ambience')),
      this.createFormRow('Camera shake', toggle('shake')),
      this.createFormRow('Volume', volume),
      this.createFormRow('Hero’s voice', this.buildVoiceControl()),
    );

    const hotkeysBox = document.createElement('div');
    hotkeysBox.className = 'aoe-hotkeys-box';
    hotkeysBox.innerHTML = `
      <div><span class="aoe-kbd">Shift+Order</span> Queue it next</div>
      <div><span class="aoe-kbd">Ctrl+A</span> Whole army</div>
      <div><span class="aoe-kbd">J</span> Find Poyraz Alp</div>
      <div><span class="aoe-kbd">K</span> Find Tokatçı</div>
      <div><span class="aoe-kbd">V</span> Savulun! Flying kick</div>
      <div><span class="aoe-kbd">T</span> Poyraz mounts / dismounts</div>
      <div><span class="aoe-kbd">O</span> Scout explores</div>
      <div><span class="aoe-kbd">L</span> Drag battle line</div>
      <div><span class="aoe-kbd">E</span> Hold and brace pikes</div>
      <div><span class="aoe-kbd">Right-Drag</span> Pan Map</div>
      <div><span class="aoe-kbd">Wheel</span> Zoom Map</div>
      <div><span class="aoe-kbd">Ctrl+Click</span> Multi-Build</div>
      <div><span class="aoe-kbd">R / Tab</span> Rotate Gate</div>
      <div><span class="aoe-kbd">H</span> Town Center</div>
      <div><span class="aoe-kbd">.</span> Idle Villager</div>
      <div><span class="aoe-kbd">,</span> Idle Military</div>
      <div><span class="aoe-kbd">B / V</span> Eco / Mil Build</div>
      <div><span class="aoe-kbd">Ctrl+1..9</span> Set Group</div>
      <div><span class="aoe-kbd">Space</span> Center Selection</div>
      <div><span class="aoe-kbd">F3</span> Pause Game</div>
      <div><span class="aoe-kbd">+ / -</span> Game Speed</div>
    `;

    body.append(
      resumeBtn,
      saveRow,
      loadRow,
      ttBtn,
      restartBtn,
      mainMenuBtn,
      this.pauseToastEl,
      settings,
      hotkeysBox,
    );
    modal.appendChild(body);

    return backdrop;
  }

  private handleFileImport(): void {
    const file = this.fileInputEl.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (!content) return;
      try {
        this.callbacks.onLoadSaveJson(content);
      } catch {
        this.pauseToastEl.textContent = 'Invalid save file format.';
        this.pauseToastEl.style.color = '#fca5a5';
      }
    };
    reader.readAsText(file);
  }

  // =========================================================================
  // 4. Victory / Defeat Post-Game Screen
  // =========================================================================

  private buildGameOverScreen(): HTMLElement {
    const backdrop = document.createElement('div');
    backdrop.className = 'aoe-modal-backdrop aoe-hidden';

    this.gameOverModalEl = document.createElement('div');
    this.gameOverModalEl.className = 'aoe-gameover-modal aoe-wood-panel';
    backdrop.appendChild(this.gameOverModalEl);

    return backdrop;
  }

  private renderGameOverContents(engine: IGameEngine): void {
    const human = engine.players[engine.humanPlayerId];
    const isVictory = human && engine.winnerTeam === human.team;
    const elapsedSec = Math.floor(engine.tick * SIM_DT);
    const clock = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;

    const players = engine.players;
    const scores = players.map((p) => engine.getPlayerScore(p.id));

    const headerCols = players
      .map((p) => {
        const col = PLAYER_COLORS[p.colorIndex]?.hex ?? '#e5c15d';
        const tag = p.id === engine.humanPlayerId ? ' (You)' : '';
        return `<th><span class="aoe-color-dot" style="background:${col};margin-right:6px;"></span>${escapeHtml(p.name)}${tag}<br/><span style="font-size:10.5px;color:var(--parchment-aged);font-weight:400;">${CIVS[p.civ].name} · ${AGE_NAMES[p.age]}</span></th>`;
      })
      .join('');

    const makeRow = (label: string, values: Array<string | number>, rowClass = ''): string => {
      const cells = values.map((v) => `<td>${typeof v === 'number' ? v.toLocaleString() : escapeHtml(v)}</td>`).join('');
      return `<tr${rowClass ? ` class="${rowClass}"` : ''}><td>${escapeHtml(label)}</td>${cells}</tr>`;
    };

    const sectionRow = (label: string): string =>
      `<tr class="is-section"><td colspan="${players.length + 1}">${escapeHtml(label)}</td></tr>`;

    const tableRows = [
      sectionRow('Score Breakdown'),
      makeRow('Military Score', scores.map((s) => s.military)),
      makeRow('Economy Score', scores.map((s) => s.economy)),
      makeRow('Technology Score', scores.map((s) => s.technology)),
      makeRow('Society Score', scores.map((s) => s.society)),
      makeRow('Total Score', scores.map((s) => s.total), 'is-total'),
      sectionRow('Military & Empire Statistics'),
      makeRow('Units Trained', players.map((p) => p.stats.unitsTrained)),
      makeRow('Enemy Units Killed', players.map((p) => p.stats.unitsKilled)),
      makeRow('Units Lost', players.map((p) => p.stats.unitsLost)),
      makeRow('Buildings Constructed', players.map((p) => p.stats.buildingsBuilt)),
      makeRow('Enemy Buildings Razed', players.map((p) => p.stats.buildingsRazed)),
      sectionRow('Economy & Relics'),
      makeRow('Food Collected', players.map((p) => Math.floor(p.stats.foodCollected))),
      makeRow('Wood Collected', players.map((p) => Math.floor(p.stats.woodCollected))),
      makeRow('Gold Collected', players.map((p) => Math.floor(p.stats.goldCollected))),
      makeRow('Stone Collected', players.map((p) => Math.floor(p.stats.stoneCollected))),
      makeRow('Relics Held', players.map((p) => p.relicsHeld)),
      makeRow('Technologies Researched', players.map((p) => p.researchedTechs.length)),
    ].join('');

    this.gameOverModalEl.innerHTML = `
      <div class="aoe-gameover-banner ${isVictory ? 'is-victory' : 'is-defeat'}">
        <h2 class="aoe-gameover-title">${isVictory ? 'VICTORY!' : 'DEFEAT'}</h2>
        <div class="aoe-gameover-reason">
          ${escapeHtml(engine.victoryReason ?? (isVictory ? 'Your empire stands triumphant!' : 'Your civilization has fallen.'))} · Match Time: ${clock}
        </div>
      </div>
      <div class="aoe-gameover-content aoe-scroll">
        <table class="aoe-stats-table">
          <thead>
            <tr>
              <th>Chronicle Metric</th>
              ${headerCols}
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      <div class="aoe-gameover-footer">
        <button type="button" class="aoe-btn aoe-btn-primary" data-go="again">Play Again</button>
        <button type="button" class="aoe-btn" data-go="map">View Map</button>
        <button type="button" class="aoe-btn aoe-btn-gold" data-go="menu">Main Menu</button>
      </div>
    `;

    this.gameOverModalEl.querySelector('[data-go="again"]')?.addEventListener('click', () => {
      this.sound.play({ sound: 'ui_click' });
      this.hideGameOver();
      this.callbacks.onRestartMatch();
    });

    this.gameOverModalEl.querySelector('[data-go="map"]')?.addEventListener('click', () => {
      this.sound.play({ sound: 'ui_click' });
      this.hideGameOver();
    });

    this.gameOverModalEl.querySelector('[data-go="menu"]')?.addEventListener('click', () => {
      this.sound.play({ sound: 'ui_click' });
      this.hideGameOver();
      this.callbacks.onReturnToMainMenu();
    });
  }

  // =========================================================================
  // Small Form Builders
  // =========================================================================

  /** The player's own recording for the hero's shout: choose, hear, or go back to the stand-in. */
  private buildVoiceControl(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'aoe-voice-control';
    const choose = this.makeMenuBtn('Choose file…', 'aoe-btn', () => battleCry.pick((problem) => {
      note.textContent = problem ?? '';
      if (!problem) this.sound.play({ sound: 'hero_cry' });
    }));
    const hear = this.makeMenuBtn('▶', 'aoe-btn', () => this.sound.play({ sound: 'hero_cry' }));
    hear.title = 'Hear it';
    const drop = this.makeMenuBtn('✕', 'aoe-btn', () => void battleCry.forget());
    drop.title = 'Remove your recording';
    const note = document.createElement('span');
    note.className = 'aoe-voice-note';
    const show = (): void => {
      choose.textContent = battleCry.name ?? 'Choose file…';
      choose.title = battleCry.name ?? 'MP3, WAV, OGG or M4A';
      drop.classList.toggle('aoe-hidden', !battleCry.name);
    };
    battleCry.onChange(show);
    show();
    box.append(choose, hear, drop, note);
    return box;
  }

  private createFormRow(labelText: string, control: HTMLElement): HTMLElement {
    const row = document.createElement('div');
    row.className = 'aoe-form-row';
    const label = document.createElement('label');
    label.className = 'aoe-form-label';
    label.textContent = labelText;
    row.append(label, control);
    return row;
  }

  private createSelect<T extends string>(
    options: Array<{ value: T; label: string }>,
    initial: T,
    onChange: (val: T) => void,
  ): HTMLSelectElement {
    const sel = document.createElement('select');
    sel.className = 'aoe-select';
    for (const opt of options) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (opt.value === initial) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener('change', () => {
      this.sound.play({ sound: 'ui_click' });
      onChange(sel.value as T);
    });
    return sel;
  }

  private makeMenuBtn(label: string, cls: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      this.sound.play({ sound: 'ui_click' });
      onClick();
    });
    return btn;
  }
}

export function hasSavedGameInStorage(): boolean {
  try {
    return Boolean(localStorage.getItem(SAVE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function writeSavedGameMeta(engine: IGameEngine): void {
  try {
    const human = engine.players[engine.humanPlayerId];
    const ai = engine.players.find((p) => p.id !== engine.humanPlayerId);
    const elapsedSec = Math.floor(engine.tick * SIM_DT);
    const clock = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;
    const meta: SavedGameMeta = {
      savedAt: new Date().toLocaleString(),
      playerCiv: human?.civ ?? engine.config.playerCiv,
      aiCiv: ai?.civ ?? engine.config.aiCiv,
      mapType: engine.config.mapType,
      ageName: isPostImperialConfig(engine.config) ? 'Post-Imperial' : AGE_NAMES[human?.age ?? 0],
      clock,
    };
    localStorage.setItem(SAVE_META_KEY, JSON.stringify(meta));
  } catch {
    // Storage unavailable
  }
}

function readSavedGameMeta(): SavedGameMeta | null {
  try {
    const raw = localStorage.getItem(SAVE_META_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedGameMeta;
  } catch {
    return null;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
