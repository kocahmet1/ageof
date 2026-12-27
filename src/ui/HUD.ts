// Authentic Age of Empires II HUD, Command Grid, Inspector, Tooltip & Classic Hotkeys

import { constructionStatus, nearestIdle } from '../sim/Construction';
import { canScout } from '../sim/Scouting';
import { battleCry } from '../audio/BattleCry';
import { RUN_UP, kickTarget } from '../sim/Hero';
import { SLAP_CYCLE, SLAP_HIT } from '../sim/Slap';
import type { GameEngine } from '../sim/GameEngine';
import { Overview } from './Overview';
import { UnitPortrait, renderShowcaseFrame } from '../render/UnitPortrait';
import type { ActorPose } from '../render/ActorPose';
import { mobileEngine } from '../render/Engines';
import { braced, charging, isLancer, isPike } from '../sim/Momentum';
import {
  getUnitAbilityDef,
  getVeterancyInfo,
  getVisualArmorTier,
  getVisualWeaponTier,
  isAbilityActive,
  isInspired,
  isStunned,
} from '../sim/Tactics';
import type { IGameEngine, ISoundEngine } from '../core/contracts';
import type {
  AgeId,
  BuildingEntity,
  BuildingTypeId,
  CivId,
  FormationType,
  GameAlert,
  ResourceBag,
  ResourceCost,
  ResourceNodeEntity,
  TechId,
  UnitEntity,
  UnitStance,
  UnitTypeId,
} from '../core/types';
import { AGE_NAMES, PLAYER_COLORS, SIM_DT } from '../core/types';
import {
  BUILDINGS,
  CIVS,
  HERO,
  HERO_FOOT,
  RESOURCE_NODE_DATA,
  TECHS,
  UNITS,
  canAttackGround,
  getBuildingDisplayDescription,
  getBuildingDisplayName,
  getBuildingPassiveIncome,
  getUnitDisplayName,
  isHero,
  isPostImperialConfig,
  isTechAvailableToCiv,
  isUnitAvailableToCiv,
} from '../sim/GameData';
import {
  BUILDING_SPRITE_MANIFEST,
  RESOURCE_SPRITE_MANIFEST,
  UNIT_SPRITE_MANIFEST,
} from '../assets/SpriteManifest';
import type { IPixiRenderer, InteractionMode } from '../render/RendererContract';
import { Minimap } from './Minimap';
import { getTechGlyphSvg } from './TechTreeModal';

export interface HUDCallbacks {
  onOpenTechTree: () => void;
  onTogglePauseMenu: () => void;
  onTogglePause: () => void;
  onSetSpeed: (speed: number) => void;
  isModalOpen: () => boolean;
  onEscapeModal: () => boolean;
}

interface TooltipData {
  title: string;
  hotkey?: string;
  cost?: ResourceCost;
  description: string;
  stats?: string[];
  requirement?: string;
}

interface CommandSlotSpec {
  id: string;
  label: string;
  hotkey?: string;
  iconImg?: string;
  iconSvg?: string;
  badge?: string;
  badgeVariant?: 'default' | 'gold' | 'lock';
  subtag?: string;
  disabled?: boolean;
  active?: boolean;
  isAgeTech?: boolean;
  isDanger?: boolean;
  tooltip: TooltipData;
  action: () => void;
}

const AGE_ROMAN: Record<AgeId, string> = {
  0: 'I',
  1: 'II',
  2: 'III',
  3: 'IV',
};

const SPEED_OPTIONS = [1, 1.5, 2] as const;

const ECO_BUILDINGS: Array<{ type: BuildingTypeId; hotkey: string; slot: number }> = [
  { type: 'house', hotkey: 'Q', slot: 0 },
  { type: 'mill', hotkey: 'W', slot: 1 },
  { type: 'lumber_camp', hotkey: 'E', slot: 2 },
  { type: 'mining_camp', hotkey: 'R', slot: 3 },
  { type: 'farm', hotkey: 'T', slot: 4 },
  { type: 'market', hotkey: 'A', slot: 5 },
  { type: 'town_center', hotkey: 'S', slot: 6 },
  { type: 'outpost', hotkey: 'D', slot: 7 },
  { type: 'palisade_wall', hotkey: 'F', slot: 8 },
];

const MIL_BUILDINGS: Array<{ type: BuildingTypeId; hotkey: string; slot: number }> = [
  { type: 'barracks', hotkey: 'Q', slot: 0 },
  { type: 'archery_range', hotkey: 'W', slot: 1 },
  { type: 'stable', hotkey: 'E', slot: 2 },
  { type: 'blacksmith', hotkey: 'R', slot: 3 },
  { type: 'siege_workshop', hotkey: 'T', slot: 4 },
  { type: 'monastery', hotkey: 'A', slot: 5 },
  { type: 'university', hotkey: 'S', slot: 6 },
  { type: 'castle', hotkey: 'D', slot: 7 },
  { type: 'watch_tower', hotkey: 'F', slot: 8 },
  { type: 'bombard_tower', hotkey: 'G', slot: 9 },
  { type: 'stone_wall', hotkey: 'Z', slot: 10 },
  { type: 'gate', hotkey: 'X', slot: 11 },
  { type: 'wonder', hotkey: 'C', slot: 12 },
];

const TURKIYE_ECO_BUILDINGS: Array<{ type: BuildingTypeId; hotkey: string; slot: number }> = [
  { type: 'mustakil_ev', hotkey: 'Q', slot: 0 },
  { type: 'konak_ev', hotkey: 'W', slot: 1 },
  { type: 'apartman_eski', hotkey: 'E', slot: 2 },
  { type: 'apartman_carsi', hotkey: 'R', slot: 3 },
  { type: 'apartman_orta', hotkey: 'T', slot: 4 },
  { type: 'apartman_modern', hotkey: 'A', slot: 5 },
  { type: 'esnaf_dukkani', hotkey: 'S', slot: 6 },
  { type: 'pazar_yeri', hotkey: 'D', slot: 7 },
  { type: 'avm', hotkey: 'F', slot: 8 },
];

const TURKIYE_CIVIC_BUILDINGS: Array<{ type: BuildingTypeId; hotkey: string; slot: number }> = [
  { type: 'town_center', hotkey: 'Q', slot: 0 },
  { type: 'hukumet_konagi', hotkey: 'W', slot: 1 },
  { type: 'ilkokul', hotkey: 'E', slot: 2 },
  { type: 'mahalle_camii', hotkey: 'R', slot: 3 },
  { type: 'saat_kulesi', hotkey: 'T', slot: 4 },
  { type: 'meydan_havuzu', hotkey: 'A', slot: 5 },
  { type: 'cay_bahcesi', hotkey: 'S', slot: 6 },
  { type: 'is_merkezi', hotkey: 'D', slot: 7 },
  { type: 'tmo_silo', hotkey: 'F', slot: 8 },
  { type: 'tren_istasyonu', hotkey: 'G', slot: 9 },
  { type: 'su_deposu', hotkey: 'Z', slot: 10 },
  { type: 'insaat_binasi', hotkey: 'X', slot: 11 },
];

const TURKIYE_MIL_BUILDINGS: Array<{ type: BuildingTypeId; hotkey: string; slot: number }> = [
  { type: 'karakol', hotkey: 'Q', slot: 0 },
  { type: 'nobet_kulesi', hotkey: 'W', slot: 1 },
  { type: 'stone_wall', hotkey: 'E', slot: 2 },
  { type: 'gate', hotkey: 'R', slot: 3 },
  { type: 'sanayi_atolyesi', hotkey: 'T', slot: 4 },
];

function formatPassiveIncome(income?: Partial<Record<'food' | 'wood' | 'gold' | 'stone', number>>): string {
  if (!income) return '';
  const parts: string[] = [];
  if (income.gold) parts.push(`+${income.gold.toFixed(1)} Altın/sn`);
  if (income.food) parts.push(`+${income.food.toFixed(1)} Gıda/sn`);
  if (income.wood) parts.push(`+${income.wood.toFixed(1)} Odun/sn`);
  if (income.stone) parts.push(`+${income.stone.toFixed(1)} Taş/sn`);
  return parts.join(' · ');
}

export class HUD {
  public readonly rootEl: HTMLElement;
  public readonly minimap: Minimap;

  private host: HTMLElement;
  private engine: IGameEngine;
  private renderer: IPixiRenderer;
  private sound: ISoundEngine;
  private callbacks: HUDCallbacks;

  // Top bar refs
  private woodValEl!: HTMLElement;
  private foodValEl!: HTMLElement;
  private goldValEl!: HTMLElement;
  private stoneValEl!: HTMLElement;
  private popPillEl!: HTMLElement;
  private popValEl!: HTMLElement;
  private idleBtnEl!: HTMLButtonElement;
  private idleValEl!: HTMLElement;
  private relicValEl!: HTMLElement;
  private ageRomanEl!: HTMLElement;
  private ageTextEl!: HTMLElement;
  private ageProgEl!: HTMLElement;
  private clockEl!: HTMLElement;
  private overview!: Overview;
  private pauseBtnEl!: HTMLButtonElement;
  private speedBtns = new Map<number, HTMLButtonElement>();
  private sfxBtnEl!: HTMLButtonElement;
  private musicBtnEl!: HTMLButtonElement;

  // Alerts, countdown, mode banner & command feedback toast refs
  private countdownBannerEl!: HTMLElement;
  private alertsBoxEl!: HTMLElement;
  private modeBannerEl!: HTMLElement;
  private modeBannerTextEl!: HTMLElement;
  private gateRotateBtnEl!: HTMLButtonElement;
  private gateAutoBtnEl!: HTMLButtonElement;
  private cmdToastEl!: HTMLElement;
  private cmdToastTimer: number | null = null;
  private lastAlertsSignature = '__UNSET__';

  // Command card refs (persistent tabs + 15 persistent slot buttons -> zero dropped clicks!)
  private cmdPanelEl!: HTMLElement;
  private cmdTitleEl!: HTMLElement;
  private cmdTabsEl!: HTMLElement;
  private ecoTabBtn!: HTMLButtonElement;
  private milTabBtn!: HTMLButtonElement;
  private secTabBtn!: HTMLButtonElement;
  private slotButtons: HTMLButtonElement[] = [];
  private slotSpecs: Array<CommandSlotSpec | null> = new Array(15).fill(null);
  private slotVisualSigs: string[] = new Array(15).fill('');
  private villagerTab: 'eco' | 'mil' | 'civic' = 'eco';
  private hoveredSlotIndex: number | null = null;

  // Inspector & control groups refs
  private cgBarEl!: HTMLElement;
  private inspectorPanelEl!: HTMLElement;
  private inspectorBodyEl!: HTMLElement;
  private readonly portrait=new UnitPortrait();
  private lastInspectorStructSig = '__UNSET__';
  private lastUnitStateHtml = '';
  private lastCgSignature = '__UNSET__';
  private multiUnitDomCache = new Map<
    number,
    { bar: HTMLElement | null; btn: HTMLButtonElement; lastHpInt: number; lastMaxHpInt: number }
  >();

  // Floating tooltip
  private tooltipEl: HTMLElement;

  // Close-Up 3D Character Showcase Modal state
  private showcaseModalEl: HTMLElement | null = null;
  private showcaseRaf: number | null = null;
  private showcaseState: {
    unitType: UnitTypeId;
    ownerTeam: number;
    civ: CivId;
    upgraded: boolean;
    anim: 'idle' | 'walk' | 'attack' | 'ability' | 'die';
    angle: number;
    autoRotate: boolean;
    phase: number;
    lastTime: number;
    kills: number;
    packed?: boolean;
    townsfolk?: number;
    zoom: number;
    blow: number;
  } | null = null;

  // Hotkey state: control groups, idle cyclers, double-tap timers
  private controlGroups = new Map<number, number[]>();
  private lastGroupTapKey: number | null = null;
  private lastGroupTapTime = 0;
  private lastTcTapTime = 0;
  private tcCycleIndex = 0;
  private idleVilCycleIndex = 0;
  private idleMilCycleIndex = 0;
  private heroCycleIndex = 0;
  private tokatciCycleIndex = 0;

  private boundKeyDown: (e: KeyboardEvent) => void;

  constructor(
    host: HTMLElement,
    engine: IGameEngine,
    renderer: IPixiRenderer,
    sound: ISoundEngine,
    callbacks: HUDCallbacks,
  ) {
    this.host = host;
    this.engine = engine;
    this.renderer = renderer;
    this.sound = sound;
    this.callbacks = callbacks;

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'aoe-hud';

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'aoe-tooltip aoe-hidden';

    this.minimap = new Minimap(engine, renderer, sound, () => this.refresh());

    this.buildTopBar();
    this.buildOverlays();
    this.buildBottomPanels();

    this.rootEl.appendChild(this.tooltipEl);
    this.host.appendChild(this.rootEl);

    this.boundKeyDown = (e: KeyboardEvent) => this.handleKeyDown(e);
    window.addEventListener('keydown', this.boundKeyDown, { capture: true });

    this.refresh();
  }

  public attachEngine(engine: IGameEngine): void {
    this.engine = engine;
    this.controlGroups.clear();
    this.tcCycleIndex = 0;
    this.idleVilCycleIndex = 0;
    this.idleMilCycleIndex = 0;
    this.villagerTab = 'eco';
    this.lastAlertsSignature = '__UNSET__';
    this.lastInspectorStructSig = '__UNSET__';
    this.lastUnitStateHtml = '';
    this.lastCgSignature = '__UNSET__';
    this.clearCommandToast();
    this.slotVisualSigs.fill('');
    this.minimap.attachEngine(engine);
    this.refresh();
  }

  public setVisible(visible: boolean): void {
    this.rootEl.classList.toggle('aoe-hidden', !visible);
    if (!visible) {
      this.hideTooltip();
      this.clearCommandToast();
    }
  }

  public isShowcaseOpen(): boolean {
    return this.showcaseModalEl !== null;
  }

  public refresh(): void {
    if (this.rootEl.classList.contains('aoe-hidden')) return;
    this.updateTopBar();
    this.updateCountdownBanner();
    this.updateAlerts();
    this.updateModeBanner();
    const sel = this.resolveSelection();
    this.updateCommandCard(sel);
    this.updateControlGroupBar();
    this.updateInspector(sel);
    this.minimap.update();

    if (this.hoveredSlotIndex !== null) {
      const spec = this.slotSpecs[this.hoveredSlotIndex];
      const btn = this.slotButtons[this.hoveredSlotIndex];
      if (spec && btn) {
        const changed = this.renderTooltipContent(spec.tooltip);
        if (changed || this.lastTooltipAnchor !== btn || this.tooltipEl.classList.contains('aoe-hidden')) {
          this.positionTooltipAboveElement(btn);
          this.lastTooltipAnchor = btn;
        }
      } else {
        this.hideTooltip();
      }
    }
  }

  public destroy(): void {
    this.closeShowcaseModal();
    this.clearCommandToast();
    window.removeEventListener('keydown', this.boundKeyDown, { capture: true });
    this.minimap.destroy();
    this.rootEl.remove();
  }

  // =========================================================================
  // DOM Construction
  // =========================================================================

  private buildTopBar(): void {
    const bar = document.createElement('header');
    bar.className = 'aoe-topbar';

    // Left: Resource Counters + Idle Villager + Relics
    const left = document.createElement('div');
    left.className = 'aoe-topbar-group';

    const resStrip = document.createElement('div');
    resStrip.className = 'aoe-res-strip';

    const makeResPill = (iconSvg: string, title: string): { pill: HTMLElement; val: HTMLElement } => {
      const pill = document.createElement('div');
      pill.className = 'aoe-res-pill';
      pill.title = title;
      pill.innerHTML = `<span class="aoe-ico">${iconSvg}</span>`;
      const val = document.createElement('span');
      val.className = 'aoe-res-val';
      val.textContent = '0';
      pill.appendChild(val);
      return { pill, val };
    };

    const wood = makeResPill(SVG_ICONS.wood, 'Wood');
    const food = makeResPill(SVG_ICONS.food, 'Food');
    const gold = makeResPill(SVG_ICONS.gold, 'Gold');
    const stone = makeResPill(SVG_ICONS.stone, 'Stone');
    const pop = makeResPill(SVG_ICONS.pop, 'Population (Current / Housing Cap)');

    this.woodValEl = wood.val;
    this.foodValEl = food.val;
    this.goldValEl = gold.val;
    this.stoneValEl = stone.val;
    this.popPillEl = pop.pill;
    this.popValEl = pop.val;

    this.overview = new Overview(
      { wood: wood.pill, food: food.pill, gold: gold.pill, stone: stone.pill },
      (kind, id, civ) => kind === 'building'
        ? `<img src="${this.getBuildingSprite(id as BuildingTypeId, civ)}" alt="" />` : this.getQueueItemIconHtml(kind, id, civ),
      (b) => {
        this.renderer.setSelection([b.id]);
        this.renderer.centerCameraOnTile(b.tileX + b.size * 0.5, b.tileY + b.sizeY * 0.5);
        this.sound.play({ sound: 'select_building' });
        this.refresh();
      },
    );
    resStrip.append(wood.pill, food.pill, gold.pill, stone.pill, pop.pill);
    left.appendChild(resStrip);

    // Clickable Idle Villager Badge
    this.idleBtnEl = document.createElement('button');
    this.idleBtnEl.type = 'button';
    this.idleBtnEl.className = 'aoe-idle-badge';
    this.idleBtnEl.title = 'Select Next Idle Villager (Hotkey: .)';
    this.idleBtnEl.innerHTML = `<span class="aoe-ico" style="width:16px;height:16px;">${SVG_ICONS.idleVillager}</span><span>Idle:</span>`;
    this.idleValEl = document.createElement('span');
    this.idleValEl.textContent = '0';
    this.idleBtnEl.appendChild(this.idleValEl);
    this.idleBtnEl.addEventListener('click', () => {
      this.selectNextIdleVillager();
    });
    left.appendChild(this.idleBtnEl);

    // Relics Counter
    const relicPill = document.createElement('div');
    relicPill.className = 'aoe-relic-pill';
    relicPill.title = 'Relics Garrisoned in Monasteries (trickles Gold)';
    relicPill.innerHTML = `<span class="aoe-ico" style="width:16px;height:16px;">${SVG_ICONS.relic}</span>`;
    this.relicValEl = document.createElement('span');
    this.relicValEl.textContent = '0';
    relicPill.appendChild(this.relicValEl);
    left.appendChild(relicPill);

    // Center: Age Plaque
    const agePlaque = document.createElement('div');
    agePlaque.className = 'aoe-age-plaque';
    this.ageRomanEl = document.createElement('span');
    this.ageRomanEl.className = 'aoe-age-roman';
    this.ageRomanEl.textContent = 'I';
    this.ageTextEl = document.createElement('span');
    this.ageTextEl.className = 'aoe-age-text';
    this.ageTextEl.textContent = 'Dark Age';
    this.ageProgEl = document.createElement('div');
    this.ageProgEl.className = 'aoe-age-progress';
    this.ageProgEl.style.width = '0%';
    agePlaque.append(this.ageRomanEl, this.ageTextEl, this.ageProgEl);

    // Right: Clock, Speed, Tech Tree, Audio/Music, Menu
    const right = document.createElement('div');
    right.className = 'aoe-topbar-group';

    this.clockEl = document.createElement('div');
    this.clockEl.className = 'aoe-clock';
    this.clockEl.title = 'Elapsed Match Time';
    this.clockEl.textContent = '00:00';
    right.append(this.overview.skyEl, this.clockEl);

    const speedGroup = document.createElement('div');
    speedGroup.className = 'aoe-speed-group';

    this.pauseBtnEl = document.createElement('button');
    this.pauseBtnEl.type = 'button';
    this.pauseBtnEl.className = 'aoe-top-mini-btn';
    this.pauseBtnEl.title = 'Pause / Resume (F3)';
    this.pauseBtnEl.textContent = '⏸';
    this.pauseBtnEl.addEventListener('click', () => {
      this.sound.play({ sound: 'ui_click' });
      this.callbacks.onTogglePause();
      this.refresh();
    });
    speedGroup.appendChild(this.pauseBtnEl);

    for (const spd of SPEED_OPTIONS) {
      const sBtn = document.createElement('button');
      sBtn.type = 'button';
      sBtn.className = 'aoe-top-mini-btn';
      sBtn.textContent = `${spd}×`;
      sBtn.title = `Set Game Speed to ${spd}× (+/-)`;
      sBtn.addEventListener('click', () => {
        this.sound.play({ sound: 'ui_click' });
        this.callbacks.onSetSpeed(spd);
        this.refresh();
      });
      this.speedBtns.set(spd, sBtn);
      speedGroup.appendChild(sBtn);
    }
    right.appendChild(speedGroup);

    const ttBtn = document.createElement('button');
    ttBtn.type = 'button';
    ttBtn.className = 'aoe-btn aoe-top-action-btn';
    ttBtn.innerHTML = `<span style="width:14px;height:14px;display:inline-flex;">${SVG_ICONS.techTree}</span><span>Tech Tree</span>`;
    ttBtn.title = 'View Civilization & Technology Tree';
    ttBtn.addEventListener('click', () => {
      this.sound.play({ sound: 'ui_click' });
      this.callbacks.onOpenTechTree();
    });
    right.appendChild(ttBtn);

    this.sfxBtnEl = document.createElement('button');
    this.sfxBtnEl.type = 'button';
    this.sfxBtnEl.className = 'aoe-btn aoe-top-action-btn';
    this.sfxBtnEl.title = 'Mute / Unmute All Audio';
    this.sfxBtnEl.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.setMuted(!this.sound.muted);
      if (!this.sound.muted) this.sound.play({ sound: 'ui_click' });
      this.updateAudioButtons();
    });
    right.appendChild(this.sfxBtnEl);

    this.musicBtnEl = document.createElement('button');
    this.musicBtnEl.type = 'button';
    this.musicBtnEl.className = 'aoe-btn aoe-top-action-btn';
    this.musicBtnEl.title = 'Toggle Medieval Soundtrack Music';
    this.musicBtnEl.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.setMusicEnabled(!this.sound.musicEnabled);
      this.sound.play({ sound: 'ui_click' });
      this.updateAudioButtons();
    });
    right.appendChild(this.musicBtnEl);

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'aoe-btn aoe-btn-gold aoe-top-action-btn';
    menuBtn.textContent = 'Menu';
    menuBtn.title = 'Pause, Save/Load & Match Menu (F10)';
    menuBtn.addEventListener('click', () => {
      this.sound.play({ sound: 'ui_click' });
      this.callbacks.onTogglePauseMenu();
    });
    right.appendChild(menuBtn);

    bar.append(left, agePlaque, right);
    this.rootEl.appendChild(bar);
    this.updateAudioButtons();
  }

  private buildOverlays(): void {
    const topBanners = document.createElement('div');
    topBanners.className = 'aoe-top-banners';

    this.countdownBannerEl = document.createElement('div');
    this.countdownBannerEl.className = 'aoe-countdown-banner aoe-hidden';
    topBanners.appendChild(this.countdownBannerEl);

    this.alertsBoxEl = document.createElement('div');
    this.alertsBoxEl.className = 'aoe-alerts-box';
    this.rootEl.appendChild(this.alertsBoxEl);

    this.modeBannerEl = document.createElement('div');
    this.modeBannerEl.className = 'aoe-mode-banner aoe-hidden';

    this.modeBannerTextEl = document.createElement('span');
    this.modeBannerTextEl.className = 'aoe-mode-banner-text';

    this.gateRotateBtnEl = document.createElement('button');
    this.gateRotateBtnEl.type = 'button';
    this.gateRotateBtnEl.className = 'aoe-btn aoe-mode-banner-btn aoe-hidden';
    this.gateRotateBtnEl.textContent = '↻ Rotate [R]';
    this.gateRotateBtnEl.title = 'Rotate Gate orientation between NE–SW and NW–SE (Hotkey: R or Tab)';
    this.gateRotateBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.renderer.rotateGatePlacement();
      this.refresh();
    });

    this.gateAutoBtnEl = document.createElement('button');
    this.gateAutoBtnEl.type = 'button';
    this.gateAutoBtnEl.className = 'aoe-btn aoe-mode-banner-btn aoe-hidden';
    this.gateAutoBtnEl.textContent = 'Auto';
    this.gateAutoBtnEl.title = 'Return to automatic Gate orientation snapping along nearby walls';
    this.gateAutoBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.renderer.resetGatePlacementAuto();
      this.refresh();
    });

    this.modeBannerEl.append(this.modeBannerTextEl, this.gateRotateBtnEl, this.gateAutoBtnEl);
    topBanners.appendChild(this.modeBannerEl);
    this.rootEl.append(topBanners, this.overview.stripEl);

    this.cmdToastEl = document.createElement('div');
    this.cmdToastEl.className = 'aoe-cmd-toast aoe-hidden';
    this.cmdToastEl.setAttribute('role', 'status');
    this.rootEl.appendChild(this.cmdToastEl);
  }

  private buildBottomPanels(): void {
    const bottom = document.createElement('div');
    bottom.className = 'aoe-bottom-hud';

    const leftCluster = document.createElement('div');
    leftCluster.className = 'aoe-bottom-left';

    // 1. Left Panel — Quick Selection / Command Card (3x5 grid)
    const cmdPanel = document.createElement('section');
    cmdPanel.className = 'aoe-hud-panel aoe-wood-panel aoe-cmd-panel';
    this.cmdPanelEl = cmdPanel;

    this.cgBarEl = document.createElement('div');
    this.cgBarEl.className = 'aoe-cg-bar';
    cmdPanel.appendChild(this.cgBarEl);

    const cmdHeader = document.createElement('div');
    cmdHeader.className = 'aoe-cmd-header';
    this.cmdTitleEl = document.createElement('div');
    this.cmdTitleEl.className = 'aoe-cmd-title';
    this.setCaption(this.cmdTitleEl, 'Commands');

    // Persistent Eco [B] / Mil [V] villager build tabs (never recreated during 15 Hz refresh!)
    this.cmdTabsEl = document.createElement('div');
    this.cmdTabsEl.className = 'aoe-cmd-tabs aoe-hidden';

    this.ecoTabBtn = document.createElement('button');
    this.ecoTabBtn.type = 'button';
    this.ecoTabBtn.className = 'aoe-cmd-tab is-active';
    this.ecoTabBtn.textContent = 'Eco [B]';
    this.ecoTabBtn.title = 'Economic Buildings (Hotkey: B)';
    this.ecoTabBtn.addEventListener('click', () => {
      if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
      this.villagerTab = 'eco';
      this.sound.play({ sound: 'ui_click' });
      this.refresh();
    });

    this.milTabBtn = document.createElement('button');
    this.milTabBtn.type = 'button';
    this.milTabBtn.className = 'aoe-cmd-tab';
    this.milTabBtn.textContent = 'Mil [V]';
    this.milTabBtn.title = 'Military & Civic Buildings (Hotkey: V)';
    this.milTabBtn.addEventListener('click', () => {
      if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
      const player = this.engine.players[this.engine.humanPlayerId];
      this.villagerTab = player?.civ === 'turkiye' ? 'civic' : 'mil';
      this.sound.play({ sound: 'ui_click' });
      this.refresh();
    });

    this.secTabBtn = document.createElement('button');
    this.secTabBtn.type = 'button';
    this.secTabBtn.className = 'aoe-cmd-tab aoe-hidden';
    this.secTabBtn.textContent = 'Güvenlik [N]';
    this.secTabBtn.title = 'Karakol, Nöbet Kulesi & Sanayi (Kısayol: N)';
    this.secTabBtn.addEventListener('click', () => {
      if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
      this.villagerTab = 'mil';
      this.sound.play({ sound: 'ui_click' });
      this.refresh();
    });

    this.cmdTabsEl.append(this.ecoTabBtn, this.milTabBtn, this.secTabBtn);
    cmdHeader.append(this.cmdTitleEl, this.cmdTabsEl);

    const cmdGrid = document.createElement('div');
    cmdGrid.className = 'aoe-cmd-grid';

    for (let i = 0; i < 15; i++) {
      const slotIdx = i;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aoe-cmd-slot is-empty';

      btn.addEventListener('click', () => {
        const spec = this.slotSpecs[slotIdx];
        if (!spec) return;
        if (spec.disabled) {
          this.sound.play({ sound: 'error' });
          const reason = spec.tooltip.requirement ?? `${spec.label} is currently unavailable`;
          this.showCommandToast(reason);
          if (this.hoveredSlotIndex === slotIdx) {
            this.positionTooltipAboveElement(btn);
          }
          return;
        }
        spec.action();
        this.refresh();
      });

      btn.addEventListener('pointerenter', () => {
        const spec = this.slotSpecs[slotIdx];
        if (!spec) return;
        this.hoveredSlotIndex = slotIdx;
        this.renderTooltipContent(spec.tooltip);
        this.tooltipEl.classList.remove('aoe-hidden');
        this.positionTooltipAboveElement(btn);
      });

      btn.addEventListener('pointerleave', () => {
        if (this.hoveredSlotIndex === slotIdx) {
          this.hoveredSlotIndex = null;
          this.hideTooltip();
        }
      });

      this.slotButtons.push(btn);
      cmdGrid.appendChild(btn);
    }

    cmdPanel.append(cmdHeader, cmdGrid);

    // 2. Compact Selection Inspector (shown only while an entity is selected)
    const inspectorPanel = document.createElement('section');
    inspectorPanel.className = 'aoe-hud-panel aoe-wood-panel aoe-inspector-panel aoe-hidden';
    this.inspectorPanelEl = inspectorPanel;

    this.inspectorBodyEl = document.createElement('div');
    this.inspectorBodyEl.className = 'aoe-inspector-body';
    inspectorPanel.appendChild(this.inspectorBodyEl);

    leftCluster.append(cmdPanel, inspectorPanel);

    // 3. Right Panel — Minimizable Isometric Diamond Minimap
    bottom.append(leftCluster, this.minimap.panelEl);
    this.rootEl.appendChild(bottom);
  }

  // =========================================================================
  // Top Bar, Countdown, Alerts & Mode Banner Updates
  // =========================================================================

  private updateAudioButtons(): void {
    this.sfxBtnEl.innerHTML = `<span style="width:14px;height:14px;display:inline-flex;">${this.sound.muted ? SVG_ICONS.soundOff : SVG_ICONS.soundOn}</span>`;
    this.sfxBtnEl.classList.toggle('is-muted', this.sound.muted);

    this.musicBtnEl.innerHTML = `<span style="width:14px;height:14px;display:inline-flex;">${SVG_ICONS.music}</span>`;
    this.musicBtnEl.classList.toggle('is-muted', !this.sound.musicEnabled || this.sound.muted);
  }

  // Preserve text nodes across 15 Hz refreshes when counts haven't changed.
  private setCaption(element: HTMLElement, caption: string): void {
    if (element.textContent !== caption) element.textContent = caption;
  }

  private updateTopBar(): void {
    const human = this.engine.players[this.engine.humanPlayerId];
    if (!human) return;
    this.overview.update(this.engine, this.renderer);

    this.setCaption(this.woodValEl, String(Math.floor(human.resources.wood)));
    this.setCaption(this.foodValEl, String(Math.floor(human.resources.food)));
    this.setCaption(this.goldValEl, String(Math.floor(human.resources.gold)));
    this.setCaption(this.stoneValEl, String(Math.floor(human.resources.stone)));

    this.setCaption(this.popValEl, `${human.pop} / ${human.popCap}`);
    const isHoused = human.pop >= human.popCap && human.popCap < human.maxPopCap;
    this.popPillEl.classList.toggle('aoe-housed', isHoused);

    const idleVils = this.engine.getIdleVillagers(human.id);
    this.setCaption(this.idleValEl, String(idleVils.length));
    this.idleBtnEl.classList.toggle('has-idle', idleVils.length > 0);

    let totalRelics = 0;
    for (const r of this.engine.relicNodes) {
      if (!r.depleted) totalRelics++;
    }
    for (const p of this.engine.players) totalRelics += p.relicsHeld;
    for (const u of this.engine.units.values()) {
      if (u.hp > 0 && u.carryingRelic) totalRelics++;
    }
    this.setCaption(this.relicValEl, totalRelics > 0 ? `${human.relicsHeld}/${totalRelics}` : `${human.relicsHeld}`);

    // Age plaque + active Age advancement progress bar
    this.setCaption(this.ageRomanEl, AGE_ROMAN[human.age] ?? 'I');
    const ageProgress = human.age < 3 ? this.findActiveAgeAdvancement(human.id) : null;
    if (ageProgress) {
      const pct = Math.round(ageProgress.progress * 100);
      this.setCaption(this.ageTextEl, `→ ${ageProgress.targetName} (${pct}%)`);
      this.ageProgEl.style.width = `${pct}%`;
    } else {
      const ageLabel = isPostImperialConfig(this.engine.config) ? 'Post-Imperial' : AGE_NAMES[human.age];
      this.setCaption(this.ageTextEl, ageLabel);
      this.ageProgEl.style.width = '0%';
    }

    // Match Clock
    const elapsedSec = Math.floor(this.engine.tick * SIM_DT);
    const mins = Math.floor(elapsedSec / 60);
    const secs = elapsedSec % 60;
    this.setCaption(this.clockEl, `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);

    // Speed & Pause indicators
    this.pauseBtnEl.classList.toggle('is-active', this.engine.paused);
    this.setCaption(this.pauseBtnEl, this.engine.paused ? '▶' : '⏸');
    for (const [spd, btn] of this.speedBtns.entries()) {
      btn.classList.toggle('is-active', !this.engine.paused && Math.abs(this.engine.gameSpeed - spd) < 0.05);
    }
  }

  private findActiveAgeAdvancement(playerId: number): { targetName: string; progress: number } | null {
    for (const bld of this.engine.buildings.values()) {
      if (bld.ownerId !== playerId || bld.type !== 'town_center' || bld.queue.length === 0) continue;
      const head = bld.queue[0];
      if (head.kind === 'tech') {
        const tech = TECHS[head.id as TechId];
        if (tech && tech.advancesToAge !== undefined) {
          const prog = head.totalTime > 0 ? 1 - head.remainingTime / head.totalTime : 0;
          return {
            targetName: AGE_NAMES[tech.advancesToAge],
            progress: Math.max(0, Math.min(1, prog)),
          };
        }
      }
    }
    return null;
  }

  private updateCountdownBanner(): void {
    const countdownDurationSec = 200;
    const messages: string[] = [];

    for (const p of this.engine.players) {
      if (p.defeated) continue;
      if (p.wonderBuiltTick !== null) {
        const elapsed = (this.engine.tick - p.wonderBuiltTick) * SIM_DT;
        const rem = Math.max(0, Math.ceil(countdownDurationSec - elapsed));
        messages.push(`${p.name}'s Wonder Victory in ${rem}s`);
      }
      if (p.relicCountdownStartTick !== null) {
        const elapsed = (this.engine.tick - p.relicCountdownStartTick) * SIM_DT;
        const rem = Math.max(0, Math.ceil(countdownDurationSec - elapsed));
        messages.push(`${p.name} holds all Relics — Victory in ${rem}s`);
      }
    }

    if (messages.length === 0) {
      this.countdownBannerEl.classList.add('aoe-hidden');
    } else {
      this.countdownBannerEl.textContent = messages.join('  •  ');
      this.countdownBannerEl.classList.remove('aoe-hidden');
    }
  }

  private updateAlerts(): void {
    const nowTick = this.engine.tick;
    const maxAgeTicks = 25 * 20; // 25 seconds
    const recent: GameAlert[] = [];
    for (let i = this.engine.alerts.length - 1; i >= 0 && recent.length < 5; i--) {
      const a = this.engine.alerts[i];
      if (nowTick - a.tick <= maxAgeTicks) {
        recent.push(a);
      }
    }

    const sig = recent.map((a) => `${a.id}:${a.message}`).join('|');
    if (sig === this.lastAlertsSignature) return;
    this.lastAlertsSignature = sig;

    this.alertsBoxEl.innerHTML = '';
    for (const alert of recent) {
      const el = document.createElement('div');
      const clickable = alert.x !== undefined && alert.y !== undefined;
      el.className = `aoe-alert-item kind-${alert.kind}${clickable ? ' is-clickable' : ''}`;
      el.innerHTML = `
        <span class="aoe-alert-dot"></span>
        <span>${escapeHtml(alert.message)}</span>
        ${clickable ? '<span class="aoe-alert-jump">Jump ⌖</span>' : ''}
      `;
      if (clickable && alert.x !== undefined && alert.y !== undefined) {
        const ax = alert.x;
        const ay = alert.y;
        el.addEventListener('click', () => {
          this.renderer.centerCameraOnTile(ax, ay);
          this.minimap.addPing(ax, ay, alert.kind === 'danger' ? '#ef4444' : '#f6e2a1', 1800);
          this.renderer.triggerPing(ax, ay, alert.kind === 'danger' ? '#ef4444' : '#f6e2a1');
          this.sound.play({ sound: 'ui_click' });
        });
      }
      this.alertsBoxEl.appendChild(el);
    }
  }

  private updateModeBanner(): void {
    const mode: InteractionMode = this.renderer.getMode();
    if (mode.kind === 'normal') {
      this.modeBannerEl.classList.add('aoe-hidden');
      this.gateRotateBtnEl.classList.add('aoe-hidden');
      this.gateAutoBtnEl.classList.add('aoe-hidden');
      return;
    }

    let text = '';
    let showGateRotate = false;
    let showGateAuto = false;

    if (mode.kind === 'build') {
      const bType = mode.buildingType;
      const humanCiv = this.engine.players[this.engine.humanPlayerId]?.civ ?? 'britons';
      const bName = getBuildingDisplayName(bType, humanCiv);
      const wallDrag = this.renderer.getWallDragPreview();

      if (wallDrag && wallDrag.active && (bType === 'stone_wall' || bType === 'palisade_wall')) {
        const unitCost = this.engine.getResolvedBuildingStats(this.engine.humanPlayerId, bType).cost;
        const costParts: string[] = [];
        if (unitCost.wood) costParts.push(`${unitCost.wood * wallDrag.validCount}W`);
        if (unitCost.stone) costParts.push(`${unitCost.stone * wallDrag.validCount}S`);
        if (unitCost.food) costParts.push(`${unitCost.food * wallDrag.validCount}F`);
        if (unitCost.gold) costParts.push(`${unitCost.gold * wallDrag.validCount}G`);
        const costStr = costParts.length > 0 ? ` (${costParts.join(' ')})` : '';
        text = `${bName} ×${wallDrag.validCount}/${wallDrag.totalCount}${costStr} — Release to place · Hold Ctrl to continue · Right-click to cancel`;
      } else if (bType === 'stone_wall' || bType === 'palisade_wall') {
        text = `Place ${bName} — Left-click & drag to set direction & length · Hold Ctrl to continue · Right-click or Esc to cancel`;
      } else if (bType === 'gate') {
        const info = this.renderer.getGatePlacementInfo();
        const dirLabel = info.orientation === 'nw_se' ? 'NW–SE' : 'NE–SW';
        const modeTag = info.isManual ? 'Manual' : 'Auto';
        text = `Place Gate (${dirLabel} · ${modeTag}) — Fits walls/gaps automatically · Hold Ctrl for multiple · Right-click or Esc to cancel`;
        showGateRotate = true;
        showGateAuto = info.isManual;
      } else {
        text = `Place ${bName} — Left-click to build · Hold Ctrl to place multiple · Right-click or Esc to cancel`;
      }
    } else if (mode.kind === 'deploy') {
      text = 'Deploy  ·  Drag a line to set width and facing  ·  Reverse the drag to turn  ·  Esc cancels';
    } else if (mode.kind === 'attack_move') {
      text = 'Attack-Move — Left-click destination or minimap · Right-click or Esc to cancel';
    } else if (mode.kind === 'attack_ground') {
      text = 'Attack Ground — Left-click any location to bombard (even without enemies) · Shift+Click to queue · Right-click or Esc to cancel';
    } else if (mode.kind === 'patrol') {
      text = 'Patrol — Left-click patrol waypoint · Right-click or Esc to cancel';
    } else if (mode.kind === 'garrison') {
      text = 'Garrison — Left-click a friendly Town Center, Castle, Tower, or Ram · Esc to cancel';
    } else if (mode.kind === 'rally') {
      text = 'Set Rally Point — Left-click ground or resource · Right-click or Esc to cancel';
    }

    this.setCaption(this.modeBannerTextEl, text);
    this.gateRotateBtnEl.classList.toggle('aoe-hidden', !showGateRotate);
    this.gateAutoBtnEl.classList.toggle('aoe-hidden', !showGateAuto);
    this.modeBannerEl.classList.remove('aoe-hidden');
  }

  // =========================================================================
  // Selection Resolution Helper
  // =========================================================================

  private resolveSelection(): {
    ownedUnits: UnitEntity[];
    ownedBuildings: BuildingEntity[];
    otherUnit: UnitEntity | null;
    otherBuilding: BuildingEntity | null;
    resource: ResourceNodeEntity | null;
  } {
    const humanId = this.engine.humanPlayerId;
    const ids = this.renderer.getSelectedIds();

    const ownedUnits: UnitEntity[] = [];
    const ownedBuildings: BuildingEntity[] = [];
    let otherUnit: UnitEntity | null = null;
    let otherBuilding: BuildingEntity | null = null;
    let resource: ResourceNodeEntity | null = null;

    for (const id of ids) {
      const u = this.engine.units.get(id);
      if (u && u.hp > 0) {
        if (u.ownerId === humanId) ownedUnits.push(u);
        else if (!otherUnit) otherUnit = u;
        continue;
      }
      const b = this.engine.buildings.get(id);
      if (b && b.hp > 0) {
        if (b.ownerId === humanId) ownedBuildings.push(b);
        else if (!otherBuilding) otherBuilding = b;
        continue;
      }
      const r = this.engine.resources.get(id);
      if (r && !r.depleted && !resource) {
        resource = r;
      }
    }

    return { ownedUnits, ownedBuildings, otherUnit, otherBuilding, resource };
  }

  // =========================================================================
  // Command Card (3×5 Grid)
  // =========================================================================

  private updateCommandCard(resolvedSel?: ReturnType<HUD['resolveSelection']>): void {
    const humanId = this.engine.humanPlayerId;
    const player = this.engine.players[humanId];
    if (!player) return;

    const sel = resolvedSel ?? this.resolveSelection();
    const specs: Array<CommandSlotSpec | null> = new Array(15).fill(null);

    const isVillagerSelection =
      sel.ownedUnits.length > 0 && sel.ownedUnits.every((u) => u.type === 'villager');

    this.cmdTabsEl.classList.toggle('aoe-hidden', !isVillagerSelection);
    if (isVillagerSelection) {
      const isTr = player.civ === 'turkiye';
      this.ecoTabBtn.classList.toggle('is-active', this.villagerTab === 'eco');
      this.milTabBtn.classList.toggle('is-active', isTr ? this.villagerTab === 'civic' : this.villagerTab === 'mil');
      this.secTabBtn.classList.toggle('aoe-hidden', !isTr);
      this.secTabBtn.classList.toggle('is-active', isTr && this.villagerTab === 'mil');
      this.setCaption(this.ecoTabBtn, isTr ? 'Şehir [B]' : 'Eco [B]');
      this.setCaption(this.milTabBtn, isTr ? 'Meydan [V]' : 'Mil [V]');
      this.setCaption(this.secTabBtn, 'Güvenlik [N]');
      this.populateVillagerCommands(sel.ownedUnits, player.civ, specs);
    } else if (sel.ownedUnits.length > 0) {
      this.populateMilitaryCommands(sel.ownedUnits, specs);
    } else if (sel.ownedBuildings.length > 0) {
      this.populateBuildingCommands(sel.ownedBuildings[0], player.civ, specs);
    } else {
      this.setCaption(this.cmdTitleEl, player.civ === 'turkiye' ? 'Hızlı Seçim' : 'Quick selection');
      const workers = this.engine.getIdleVillagers(humanId);
      const military = this.engine.getIdleMilitary(humanId);
      let town = false;
      for (const b of this.engine.buildings.values()) {
        if (b.ownerId === humanId && b.type === 'town_center' && b.hp > 0) {
          town = true;
          break;
        }
      }
      specs[0] = {
        id: 'find-town',
        label: player.civ === 'turkiye' ? 'Belediye' : 'Town center',
        hotkey: 'H',
        iconImg: this.getBuildingSprite('town_center', player.civ),
        tooltip: {
          title: getBuildingDisplayName('town_center', player.civ),
          description: player.civ === 'turkiye'
            ? 'Belediye Meydanı\'nı seçer ve kamerayı merkeze alır.'
            : 'Select and center the camera on your next town center.',
        },
        action: () => this.selectNextTownCenter(), disabled: !town,
      };
      specs[1] = {
        id: 'find-worker',
        label: player.civ === 'turkiye' ? 'Boş Vatandaş' : 'Idle villager',
        hotkey: '.',
        badge: String(workers.length),
        iconImg: player.civ === 'turkiye'
          ? UNIT_SPRITE_MANIFEST.villager.archVariants?.anatolia_modern ?? UNIT_SPRITE_MANIFEST.villager.baseUrl
          : UNIT_SPRITE_MANIFEST.villager.baseUrl,
        tooltip: {
          title: player.civ === 'turkiye' ? 'Boş Vatandaş' : 'Idle villager',
          description: player.civ === 'turkiye'
            ? 'Baretli, turuncu yelekli vatandaşlardan görev bekleyen bir sonrakini seçer.'
            : 'Find the next villager waiting for work.',
        },
        action: () => this.selectNextIdleVillager(), disabled: !workers.length,
      };
      specs[2] = {
        id: 'find-army',
        label: player.civ === 'turkiye' ? 'Boş Asker' : 'Idle military',
        hotkey: ',',
        badge: String(military.length),
        iconImg: UNIT_SPRITE_MANIFEST[military[0]?.type ?? (player.civ === 'turkiye' ? 'piyade' : 'knight')].baseUrl,
        tooltip: { title: 'Idle military', description: 'Find the next idle military unit.' },
        action: () => this.selectNextIdleMilitary(), disabled: !military.length,
      };
      const army = this.army();
      specs[3] = {
        id: 'whole-army',
        label: player.civ === 'turkiye' ? 'Tüm Birlik' : 'Whole army',
        hotkey: 'Ctrl A',
        badge: String(army.length),
        iconImg: UNIT_SPRITE_MANIFEST[army[0]?.type ?? (player.civ === 'turkiye' ? 'makineli_tufekci' : 'champion')].baseUrl,
        tooltip: { title: 'Whole army', description: 'Select every soldier you have. Scouts out exploring are left to their work.' },
        action: () => this.selectArmy(), disabled: !army.length,
      };
      const heroes = army.filter((u) => isHero(u.type));
      const brawlers = army.filter((u) => u.type === 'tokatci');
      const group = heroes.length > 0 ? heroes : brawlers;
      const hero = group[0];
      if (hero) {
        const isTokatci = heroes.length === 0;
        const hotkey = isTokatci ? 'K' : 'J';
        const label = UNITS[hero.type].name;
        const hint = !isTokatci && brawlers.length > 0 ? ' Press K to find Tokatçı.' : '';
        specs[4] = {
          id: 'find-hero',
          label,
          hotkey,
          badge: group.length > 1 ? String(group.length) : undefined,
          iconImg: UNIT_SPRITE_MANIFEST[hero.type].baseUrl,
          tooltip: {
            title: label,
            hotkey,
            description:
              (group.length > 1
                ? `Cycle through your ${label} units and bring the camera to each.`
                : 'Select your hero and bring the camera to him.') + hint,
          },
          action: () => {
            this.selectNextCharacter(isTokatci ? 'tokatci' : 'poyraz');
          },
        };
      }
    }
    const isQuick = specs[0]?.id === 'find-town';
    this.slotButtons[0].parentElement?.classList.toggle('is-quick', isQuick);
    this.cmdPanelEl.classList.toggle('is-quick-panel', isQuick);
    this.cmdPanelEl.classList.toggle('has-hero', isQuick && specs[4] !== null);

    // Apply specs to the 15 persistent buttons with minimal DOM mutations
    this.slotSpecs = specs;
    for (let i = 0; i < 15; i++) {
      const btn = this.slotButtons[i];
      const spec = specs[i];

      if (!spec) {
        if (this.slotVisualSigs[i] !== 'EMPTY') {
          this.slotVisualSigs[i] = 'EMPTY';
          btn.className = 'aoe-cmd-slot is-empty';
          btn.innerHTML = '';
        }
        continue;
      }

      const visualSig = `${spec.id}|${spec.label}|${spec.hotkey ?? ''}|${spec.iconImg ?? ''}|${spec.badge ?? ''}|${spec.badgeVariant ?? ''}|${spec.subtag ?? ''}`;
      if (this.slotVisualSigs[i] !== visualSig) {
        this.slotVisualSigs[i] = visualSig;
        const iconHtml = spec.iconImg
          ? `<img class="aoe-cmd-icon-img" src="${spec.iconImg}" alt="${escapeHtml(spec.label)}" />`
          : `<span class="aoe-cmd-icon-svg">${spec.iconSvg ?? ''}</span>`;
        const hotkeyHtml = spec.hotkey ? `<span class="aoe-cmd-hotkey">${escapeHtml(spec.hotkey)}</span>` : '';
        const badgeHtml = spec.badge
          ? `<span class="aoe-cmd-badge${spec.badgeVariant === 'gold' ? ' is-gold' : spec.badgeVariant === 'lock' ? ' is-lock' : ''}">${escapeHtml(spec.badge)}</span>`
          : '';
        const subtagHtml = spec.subtag ? `<span class="aoe-cmd-subtag">${escapeHtml(spec.subtag)}</span>` : '';
        btn.innerHTML = `${hotkeyHtml}${badgeHtml}${iconHtml}<span class="aoe-cmd-label">${escapeHtml(spec.label)}</span>${subtagHtml}`;
      }

      const slotClass =
        'aoe-cmd-slot' +
        (spec.disabled ? ' is-disabled' : '') +
        (spec.active ? ' is-active' : '') +
        (spec.isAgeTech ? ' is-age-tech' : '') +
        (spec.isDanger ? ' is-danger-btn' : '');
      if (btn.className !== slotClass) btn.className = slotClass;
    }
  }

  private populateVillagerCommands(
    villagers: UnitEntity[],
    civ: CivId,
    specs: Array<CommandSlotSpec | null>,
  ): void {
    const humanId = this.engine.humanPlayerId;
    const player = this.engine.players[humanId];
    const mode = this.renderer.getMode();
    const vilIds = villagers.map((v) => v.id);

    const isTurkiye = civ === 'turkiye';
    // The HUD receives key events before the map. Leave Z for entering the
    // live city as one worker, even when Repair is currently unavailable.
    const slot10Key = isTurkiye && this.engine.config.townOrigin && villagers.length === 1 &&
      mode.kind === 'normal' ? 'U' : 'Z';
    this.setCaption(
      this.cmdTitleEl,
      isTurkiye
        ? this.villagerTab === 'eco'
          ? 'Konut, Mahalle & Ticaret'
          : this.villagerTab === 'civic'
            ? 'Meydan, Kamu & Altyapı'
            : 'Güvenlik & Sanayi'
        : this.villagerTab === 'eco'
          ? 'Economic Structures'
          : 'Military & Civic Structures'
    );

    const allTechs = isPostImperialConfig(this.engine.config);
    const list = isTurkiye
      ? this.villagerTab === 'eco'
        ? TURKIYE_ECO_BUILDINGS
        : this.villagerTab === 'civic'
          ? TURKIYE_CIVIC_BUILDINGS
          : TURKIYE_MIL_BUILDINGS
      : this.villagerTab === 'eco'
        ? ECO_BUILDINGS
        : MIL_BUILDINGS;
    for (const entry of list) {
      const effectiveType = this.engine.getEffectiveBuildingType(humanId, entry.type);
      const def = BUILDINGS[effectiveType];
      if (!def) continue;
      const bName = getBuildingDisplayName(effectiveType, civ);
      const bDesc = getBuildingDisplayDescription(effectiveType, civ);
      const resolved = this.engine.getResolvedBuildingStats(humanId, effectiveType);
      const cost = resolved.cost;
      const affordable = this.engine.canAfford(humanId, cost);

      let lockReason: string | undefined;
      let badge: string | undefined;
      let badgeVariant: 'default' | 'gold' | 'lock' | undefined;

      if (def.requiredTech && !isTechAvailableToCiv(civ, def.requiredTech, allTechs)) {
        lockReason = `${bName} is not available to ${CIVS[civ].name}`;
        badge = '✕';
        badgeVariant = 'lock';
      } else if (player.age < def.age) {
        lockReason = `${bName} requires ${AGE_NAMES[def.age]} — advance at Town Center [H]`;
        badge = AGE_ROMAN[def.age];
        badgeVariant = 'lock';
      } else if (def.requiredTech && !player.researchedTechs.includes(def.requiredTech)) {
        const reqTech = TECHS[def.requiredTech];
        const techName = reqTech?.name ?? def.requiredTech;
        const atBld = reqTech ? BUILDINGS[reqTech.researchedAt]?.name ?? 'University' : 'University';
        lockReason = `${bName} requires ${techName} — research at ${atBld}`;
        badge = 'TECH';
        badgeVariant = 'lock';
      } else if (!allTechs && def.requiresBuilding && !this.playerHasConstructedBuilding(humanId, def.requiresBuilding)) {
        lockReason = `${bName} requires a constructed ${getBuildingDisplayName(def.requiresBuilding, civ)}`;
      } else if (!affordable) {
        const shortfall = formatResourceShortfall(cost, player.resources);
        lockReason = shortfall ? `${bName} requires ${shortfall}` : `${bName}: Insufficient resources`;
      }

      const isPlacing = mode.kind === 'build' && mode.buildingType === effectiveType;
      const stats: string[] = [`HP ${resolved.hp}`, `Armor ${resolved.meleeArmor}/${resolved.pierceArmor}`];
      if (resolved.attack > 0) stats.push(`Atk ${resolved.attack}`, `Rng ${resolved.range}`);
      if (def.popProvided) stats.push(`+${def.popProvided} Nüfus`);
      const passiveStr = formatPassiveIncome(getBuildingPassiveIncome(effectiveType, civ));
      if (passiveStr) stats.push(passiveStr);
      stats.push(`Build ${def.buildTime}s`);

      specs[entry.slot] = {
        id: `build_${effectiveType}`,
        label: bName,
        hotkey: entry.hotkey === 'Z' ? slot10Key : entry.hotkey,
        iconImg: this.getBuildingSprite(effectiveType, civ),
        badge,
        badgeVariant,
        disabled: Boolean(lockReason),
        active: isPlacing,
        tooltip: {
          title: isTurkiye ? `İnşa Et: ${bName}` : `Build ${bName}`,
          hotkey: entry.hotkey === 'Z' ? slot10Key : entry.hotkey,
          cost,
          description: bDesc,
          stats,
          requirement: lockReason,
        },
        action: () => {
          this.sound.play({ sound: 'ui_click' });
          this.renderer.setMode({ kind: 'build', buildingType: effectiveType });
        },
      };
    }

    if (this.villagerTab === 'eco') {
      // Repair nearest damaged building (also available anytime by right-clicking a damaged building)
      const damagedTarget = this.findNearestDamagedFriendlyBuilding(villagers);
      specs[10] = {
        id: 'vil_repair',
        label: 'Repair',
        hotkey: slot10Key,
        iconSvg: SVG_ICONS.repair,
        disabled: !damagedTarget,
        tooltip: {
          title: 'Repair Building',
          hotkey: slot10Key,
          description: damagedTarget
            ? `Send selected Villagers to repair nearest damaged ${BUILDINGS[damagedTarget.type].name}. (Right-click any damaged building to target it directly.)`
            : 'No friendly buildings currently need repair. Right-click a damaged building to repair it.',
          requirement: damagedTarget ? undefined : 'No damaged friendly buildings to repair',
        },
        action: () => {
          if (!damagedTarget) return;
          this.engine.issueCommand({
            type: 'repair',
            playerId: humanId,
            villagerIds: vilIds,
            targetId: damagedTarget.id,
          });
          this.sound.play({ sound: 'move_order' });
        },
      };
      specs[11] = {
        id: 'vil_stop',
        label: 'Stop',
        hotkey: 'X',
        iconSvg: SVG_ICONS.stop,
        tooltip: {
          title: 'Stop',
          hotkey: 'X',
          description: 'Halts selected Villagers and cancels their current task.',
        },
        action: () => {
          this.engine.issueCommand({ type: 'stop', playerId: humanId, unitIds: vilIds });
          this.sound.play({ sound: 'ui_click' });
        },
      };
      specs[12] = {
        id: 'vil_garrison',
        label: 'Garrison',
        hotkey: 'G',
        iconSvg: SVG_ICONS.garrison,
        active: mode.kind === 'garrison',
        tooltip: {
          title: 'Garrison',
          hotkey: 'G',
          description: 'Shelter Villagers inside a Town Center, Watch Tower, or Castle.',
        },
        action: () => {
          this.sound.play({ sound: 'ui_click' });
          this.renderer.setMode({ kind: 'garrison' });
        },
      };
      specs[13] = {
        id: 'tab_mil',
        label: isTurkiye ? 'Meydan' : 'Military',
        hotkey: 'V',
        iconSvg: SVG_ICONS.militaryTab,
        tooltip: {
          title: isTurkiye ? 'Meydan, Kamu & Altyapı' : 'Military & Civic Buildings',
          hotkey: 'V',
          description: isTurkiye
            ? 'Belediye, Hükümet Konağı, İlkokul, Mahalle Camii, Saat Kulesi, Meydan Havuzu, TMO Silosu, İstasyon ve Su Deposu.'
            : 'Switch to Barracks, Archery Range, Stable, Blacksmith, Castle, Bombard Tower, Walls, and Siege buildings.',
        },
        action: () => {
          if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
          this.villagerTab = isTurkiye ? 'civic' : 'mil';
          this.sound.play({ sound: 'ui_click' });
        },
      };
      // Villager Emergency Hustle ability in free slot 9 (no hotkey conflict with Mil [V] tab)
      const vilAbDef = getUnitAbilityDef('villager');
      if (vilAbDef) {
        const anyActive = villagers.some((u) => isAbilityActive(u, this.engine.tick, vilAbDef.kind));
        let minCd = Infinity;
        let anyReady = false;
        for (const u of villagers) {
          const cd = u.abilityCooldown ?? 0;
          if (cd <= 0.05) anyReady = true;
          if (cd < minCd) minCd = cd;
        }
        const onCd = !anyActive && !anyReady;
        specs[9] = {
          id: `ability_${vilAbDef.kind}`,
          label: vilAbDef.shortLabel,
          hotkey: 'Y',
          iconSvg: SVG_ICONS.abilityHustle,
          active: anyActive,
          disabled: onCd,
          badge: anyActive ? 'ON' : onCd ? `${Math.ceil(minCd)}s` : undefined,
          badgeVariant: anyActive ? 'gold' : 'default',
          tooltip: {
            title: vilAbDef.name,
            hotkey: 'Y',
            description: vilAbDef.description,
            stats: [`Duration ${vilAbDef.durationSec}s`, `Cooldown ${vilAbDef.cooldownSec}s`],
            requirement: onCd ? `${vilAbDef.name} recharging (${Math.ceil(minCd)}s)` : undefined,
          },
          action: () => {
            this.engine.issueCommand({ type: 'use_ability', playerId: humanId, unitIds: vilIds });
            this.sound.play({ sound: 'ui_click' });
          },
        };
      }
    } else {
      if (isTurkiye) {
        specs[12] = {
          id: this.villagerTab === 'civic' ? 'tab_sec' : 'tab_civic',
          label: this.villagerTab === 'civic' ? 'Güvenlik' : 'Meydan',
          hotkey: this.villagerTab === 'civic' ? 'N' : 'V',
          iconSvg: SVG_ICONS.militaryTab,
          tooltip: {
            title: this.villagerTab === 'civic' ? 'Güvenlik & Sanayi' : 'Meydan, Kamu & Altyapı',
            hotkey: this.villagerTab === 'civic' ? 'N' : 'V',
            description:
              this.villagerTab === 'civic'
                ? 'Karakol, Nöbet Kulesi, Beton Duvar, Nizamiye Kapısı ve Sanayi Atölyesi.'
                : 'Belediye, Hükümet Konağı, İlkokul, Cami, Saat Kulesi, Meydan Havuzu, TMO Silosu, İstasyon ve Su Deposu.',
          },
          action: () => {
            if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
            this.villagerTab = this.villagerTab === 'civic' ? 'mil' : 'civic';
            this.sound.play({ sound: 'ui_click' });
          },
        };
      }
      specs[13] = {
        id: 'tab_eco',
        label: isTurkiye ? 'Şehir' : 'Economic',
        hotkey: 'B',
        iconSvg: SVG_ICONS.ecoTab,
        tooltip: {
          title: isTurkiye ? 'Konut, Mahalle & Ticaret' : 'Economic Buildings',
          hotkey: 'B',
          description: isTurkiye
            ? 'Müstakil Ev, Anadolu Konağı, 3/4/5/10 Katlı Apartmanlar, Esnaf Dükkânı, Semt Pazarı ve AVM.'
            : 'Switch to House, Mill, Lumber Camp, Mining Camp, Farm, Market, and Town Center.',
        },
        action: () => {
          if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
          this.villagerTab = 'eco';
          this.sound.play({ sound: 'ui_click' });
        },
      };
    }

    specs[14] = this.makeDeleteSlot(vilIds, 'Villager');
  }

  private populateMilitaryCommands(
    units: UnitEntity[],
    specs: Array<CommandSlotSpec | null>,
  ): void {
    const humanId = this.engine.humanPlayerId;
    const unitIds = units.map((u) => u.id);
    const mode = this.renderer.getMode();
    const formation = this.renderer.getFormation();

    this.setCaption(this.cmdTitleEl, units.length === 1 ? UNITS[units[0].type].name : `Army Orders (${units.length})`);

    // Row 1: Attack-Move, Patrol, Stop, Garrison, Special (Trebuchet Pack / Ram Ungarrison)
    specs[0] = {
      id: 'cmd_amove',
      label: 'A-Move',
      hotkey: 'A',
      iconSvg: SVG_ICONS.attackMove,
      active: mode.kind === 'attack_move',
      tooltip: {
        title: 'Attack-Move',
        hotkey: 'A',
        description: 'March toward target location, engaging any enemy encountered along the way.',
      },
      action: () => {
        this.sound.play({ sound: 'ui_click' });
        this.renderer.setMode({ kind: 'attack_move' });
      },
    };

    specs[1] = {
      id: 'cmd_patrol',
      label: 'Patrol',
      hotkey: 'P',
      iconSvg: SVG_ICONS.patrol,
      active: mode.kind === 'patrol',
      tooltip: {
        title: 'Patrol',
        hotkey: 'P',
        description: 'Patrol continuously between current position and destination, attacking enemies on sight.',
      },
      action: () => {
        this.sound.play({ sound: 'ui_click' });
        this.renderer.setMode({ kind: 'patrol' });
      },
    };

    specs[2] = {
      id: 'cmd_stop',
      label: 'Stop',
      hotkey: 'S',
      iconSvg: SVG_ICONS.stop,
      tooltip: {
        title: 'Stop',
        hotkey: 'S',
        description: 'Immediately halt movement and cancel active orders.',
      },
      action: () => {
        this.engine.issueCommand({ type: 'stop', playerId: humanId, unitIds });
        this.sound.play({ sound: 'ui_click' });
      },
    };

    const artillery = units.filter((u) => canAttackGround(u.type));
    const allSiege = units.every((u) => UNITS[u.type].category === 'siege');
    const attackGroundSpec: CommandSlotSpec | null =
      artillery.length > 0
        ? {
            id: 'cmd_attack_ground',
            label: 'Atk Ground',
            hotkey: 'B',
            iconSvg: SVG_ICONS.attackGround,
            active: mode.kind === 'attack_ground',
            tooltip: {
              title: 'Attack Ground',
              hotkey: 'B',
              description:
                'Bombard any designated location continuously, whether an enemy is present or not. Siege equipment will move into range (and unpack if needed) to shell the area.',
            },
            action: () => {
              this.sound.play({ sound: 'ui_click' });
              this.renderer.setMode({ kind: 'attack_ground' });
            },
          }
        : null;

    if (allSiege && attackGroundSpec) {
      specs[3] = attackGroundSpec;
    } else {
      specs[3] = {
        id: 'cmd_garrison',
        label: 'Garrison',
        hotkey: 'G',
        iconSvg: SVG_ICONS.garrison,
        active: mode.kind === 'garrison',
        tooltip: {
          title: 'Garrison',
          hotkey: 'G',
          description: 'Garrison selected units inside a Castle, Watch Tower, Town Center, or Battering Ram.',
        },
        action: () => {
          this.sound.play({ sound: 'ui_click' });
          this.renderer.setMode({ kind: 'garrison' });
        },
      };
    }

    const trebuchets = units.filter((u) => u.type === 'trebuchet');
    if (trebuchets.length > 0) {
      const anyPacked = trebuchets.some((t) => t.packed !== false);
      specs[4] = {
        id: `cmd_treb_${anyPacked ? 'unpack' : 'pack'}`,
        label: anyPacked ? 'Unpack' : 'Pack',
        hotkey: 'T',
        iconSvg: SVG_ICONS.trebPack,
        active: !anyPacked,
        tooltip: {
          title: anyPacked ? 'Unpack Trebuchet' : 'Pack Trebuchet',
          hotkey: 'T',
          description: anyPacked
            ? 'Deploy Trebuchet into firing stance so it can bombard distant fortifications.'
            : 'Pack Trebuchet for mobility so it can reposition on the battlefield.',
        },
        action: () => {
          this.engine.issueCommand({
            type: 'pack_trebuchet',
            playerId: humanId,
            unitIds: trebuchets.map((t) => t.id),
          });
          this.sound.play({ sound: 'ui_click' });
        },
      };
    } else {
      const abDef = getUnitAbilityDef(units[0].type);
      if (abDef) {
        const capable = units.filter((u) => getUnitAbilityDef(u.type)?.kind === abDef.kind);
        const anyActive = capable.some((u) => isAbilityActive(u, this.engine.tick, abDef.kind));
        let minCd = Infinity;
        let anyReady = false;
        for (const u of capable) {
          const cd = u.abilityCooldown ?? 0;
          if (cd <= 0.05) anyReady = true;
          if (cd < minCd) minCd = cd;
        }
        const onCd = !anyActive && !anyReady;
        const iconSvg =
          abDef.kind === 'shield_wall'
            ? SVG_ICONS.abilityShieldWall
            : abDef.kind === 'cleave'
              ? SVG_ICONS.abilityCleave
              : abDef.kind === 'brace_wall'
                ? SVG_ICONS.abilityBrace
                : abDef.kind === 'volley_fire'
                  ? SVG_ICONS.abilityVolley
                  : abDef.kind === 'spur_charge'
                    ? SVG_ICONS.abilitySpur
                    : abDef.kind === 'hustle'
                      ? SVG_ICONS.abilityHustle
                      : abDef.kind === 'flying_kick'
                        ? SVG_ICONS.abilityKick
                        : SVG_ICONS.abilityChant;
        specs[4] = {
          id: `ability_${abDef.kind}`,
          label: abDef.shortLabel,
          hotkey: abDef.hotkey,
          iconSvg,
          active: anyActive,
          disabled: onCd,
          badge: anyActive ? 'ON' : onCd ? `${Math.ceil(minCd)}s` : undefined,
          badgeVariant: anyActive ? 'gold' : 'default',
          tooltip: {
            title: abDef.name,
            hotkey: abDef.hotkey,
            description: abDef.description,
            stats: [`Duration ${abDef.durationSec}s`, `Cooldown ${abDef.cooldownSec}s`],
            requirement: onCd ? `${abDef.name} recharging (${Math.ceil(minCd)}s)` : undefined,
          },
          action: () => {
            this.engine.issueCommand({
              type: 'use_ability',
              playerId: humanId,
              unitIds,
            });
            this.sound.play({ sound: 'ui_click' });
          },
        };
      }
    }

    let placedAttackGround = Boolean(allSiege && attackGroundSpec);
    if (!placedAttackGround && attackGroundSpec && !specs[4]) {
      specs[4] = attackGroundSpec;
      placedAttackGround = true;
    }

    // Row 2: Combat Stances
    const primaryStance = units[0].stance;
    const stances: Array<{ id: UnitStance; label: string; hotkey: string; desc: string; slot: number; svg: string }> = [
      {
        id: 'aggressive',
        label: 'Aggressive',
        hotkey: 'Q',
        desc: 'Attacks and pursues nearby enemies aggressively.',
        slot: 5,
        svg: SVG_ICONS.stanceAggressive,
      },
      {
        id: 'defensive',
        label: 'Defensive',
        hotkey: 'W',
        desc: 'Engages nearby enemies but returns to guard position instead of chasing far.',
        slot: 6,
        svg: SVG_ICONS.stanceDefensive,
      },
      {
        id: 'stand_ground',
        label: 'Stand Grd',
        hotkey: 'E',
        desc: 'Hold position. Spearmen set their pikes after a short pause, stopping frontal charges.',
        slot: 7,
        svg: SVG_ICONS.stanceStand,
      },
      {
        id: 'no_attack',
        label: 'No Attack',
        hotkey: 'R',
        desc: 'Does not attack enemies automatically unless explicitly ordered.',
        slot: 8,
        svg: SVG_ICONS.stanceNoAttack,
      },
    ];

    for (const st of stances) {
      specs[st.slot] = {
        id: `stance_${st.id}`,
        label: st.id === 'stand_ground' ? 'Hold' : st.id === 'aggressive' ? 'Pursue' : st.id === 'defensive' ? 'Guard' : st.label,
        hotkey: st.hotkey,
        iconSvg: st.svg,
        active: primaryStance === st.id,
        tooltip: {
          title: `${st.label} Stance`,
          hotkey: st.hotkey,
          description: st.desc,
        },
        action: () => {
          this.engine.issueCommand({
            type: 'set_stance',
            playerId: humanId,
            unitIds,
            stance: st.id,
          });
          this.sound.play({ sound: 'ui_click' });
        },
      };
    }

    specs[9] =
      !placedAttackGround && attackGroundSpec
        ? attackGroundSpec
        : {
            id: 'draw-front', label: 'Deploy', hotkey: 'L', active: mode.kind==='deploy',
            iconSvg: '<svg viewBox="0 0 24 24" fill="none" stroke="#ffdc82" stroke-width="2"><path d="M2 16h20M12 13V3M7 8l5-5 5 5"/><path stroke="#95eaff" stroke-dasharray="3 2" d="M3 21h18"/></svg>',
            tooltip: {title:'Draw a battle line', hotkey:'L',
              description:'Drag across the ground to set rank width and facing. Spears take the front and archers the rear. Use Hold to brace against cavalry.'},
            action: () => this.renderer.setMode({kind:'deploy'}),
          };

    // One or two riders have no line to draw, but they can go and look around.
    if (units.length <= 2 && units.every(canScout)) {
      const riding = units.every(u => u.exploring);
      specs[9] = {
        id: `scout_${riding ? 'on' : 'off'}`, label: 'Explore', hotkey: 'O', active: riding,
        iconSvg: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.6" stroke="#ffdc82" stroke-width="1.8"/><path d="M15.8 8.2l-2.4 5.2-5.2 2.4 2.4-5.2z" fill="#95eaff" stroke="#12303b" stroke-width=".9"/><path d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4" stroke="#ffdc82" stroke-width="1.8" stroke-linecap="round"/></svg>',
        tooltip: { title: riding ? 'Exploring' : 'Explore on their own', hotkey: 'O',
          description: 'Rides out to map unseen land, keeps away from trouble and comes home if hurt. Any other order calls the scout back.' },
        action: () => {
          this.engine.issueCommand({ type: 'auto_scout', playerId: humanId, unitIds, on: !riding });
          this.sound.play({ sound: 'ui_click' });
        },
      };
    }

    // Row 3: Formations + Delete
    const formations: Array<{ id: FormationType; label: string; hotkey: string; desc: string; slot: number; svg: string }> = [
      { id: 'line', label: 'Line', hotkey: 'Z', desc: 'Standard melee-in-front, archers-behind battle line.', slot: 10, svg: SVG_ICONS.formLine },
      { id: 'box', label: 'Box', hotkey: 'X', desc: 'Defensive square protecting fragile units in the center.', slot: 11, svg: SVG_ICONS.formBox },
      { id: 'staggered', label: 'Staggered', hotkey: 'C', desc: 'Loose spacing to minimize Mangonel and Onager splash damage.', slot: 12, svg: SVG_ICONS.formStaggered },
      { id: 'flank', label: 'Flank', hotkey: 'F', desc: 'Splits troops into two wings to dodge siege volleys or envelop foes.', slot: 13, svg: SVG_ICONS.formFlank },
    ];

    for (const fm of formations) {
      specs[fm.slot] = {
        id: `form_${fm.id}`,
        label: fm.label,
        hotkey: fm.hotkey,
        iconSvg: fm.svg,
        active: formation === fm.id,
        tooltip: {
          title: `${fm.label} Formation`,
          hotkey: fm.hotkey,
          description: fm.desc,
        },
        action: () => {
          this.renderer.setFormation(fm.id);
          this.sound.play({ sound: 'ui_click' });
        },
      };
    }

    specs[14] = this.makeDeleteSlot(unitIds, units.length === 1 ? UNITS[units[0].type].name : 'Selected Units');
    if (units.length > 0 && units.every((u) => isHero(u.type))) this.populateHeroCommands(units, specs);
  }

  private heroMountTargetIds(heroes: UnitEntity[]): number[] {
    const ready = heroes.filter((h) => !h.leap && h.garrisonedInId === null);
    const riding = ready.filter((h) => h.type === HERO);
    if (riding.length > 0) return riding.map((h) => h.id);
    const uncalled = ready.filter((h) => !h.steed?.called);
    if (uncalled.length > 0) return uncalled.map((h) => h.id);
    return ready.map((h) => h.id);
  }

  /** Give Poyraz Alp selections dedicated horse and voice controls on Row 3. */
  private populateHeroCommands(heroes: UnitEntity[], specs: Array<CommandSlotSpec | null>): void {
    const humanId = this.engine.humanPlayerId;
    const riding = heroes.some((h) => h.type === HERO);
    const coming = !riding && heroes.length > 0 && heroes.every((h) => Boolean(h.steed?.called));
    const allLeaping = heroes.every((h) => Boolean(h.leap));
    const kick = specs[4];
    if (kick) {
      kick.action = () => {
        if (!heroes.some((h) => kickTarget(this.engine as GameEngine, h, RUN_UP))) {
          this.sound.play({ sound: 'error' });
          this.showCommandToast('No enemy close enough to kick');
          return;
        }
        this.engine.issueCommand({ type: 'use_ability', playerId: humanId, unitIds: heroes.map((h) => h.id) });
      };
    }
    specs[10] = {
      id: `hero_${riding ? 'down' : coming ? 'coming' : 'up'}`,
      label: riding ? 'Dismount' : coming ? 'Coming' : 'Mount', hotkey: 'T', active: coming, disabled: allLeaping,
      iconSvg: riding ? SVG_ICONS.heroDown : SVG_ICONS.heroUp,
      tooltip: {
        title: riding ? 'Get off the horse' : 'Whistle for the horse', hotkey: 'T',
        description: riding
          ? 'Gets off the horse to fight on foot. With an enemy close by he goes straight into two hops and a double kick.'
          : 'His horse gallops over and he vaults back into the saddle, bow in hand. Press again to send it back.',
      },
      action: () => {
        const ids = this.heroMountTargetIds(heroes);
        if (ids.length > 0) {
          this.engine.issueCommand({ type: 'hero_mount', playerId: humanId, unitIds: ids });
          this.sound.play({ sound: 'ui_click' });
        }
      },
    };
    specs[11] = {
      id: `hero_voice_${battleCry.name ?? ''}`, label: 'His voice', hotkey: 'U', iconSvg: SVG_ICONS.heroVoice,
      badge: battleCry.name ? 'YOURS' : undefined, badgeVariant: 'gold',
      tooltip: {
        title: 'Your recording for his shout', hotkey: 'U',
        description: `Choose a sound file (MP3, WAV, OGG or M4A) and he shouts it as he goes in for the kick. ${battleCry.name ? `Now playing: ${battleCry.name}.` : battleCry.clip ? 'Now playing: the recording that came with the game.' : 'Until then a stand-in is used.'}`,
      },
      action: () => battleCry.pick((problem) => {
        if (problem) {
          this.sound.play({ sound: 'error' });
          this.showCommandToast(problem);
        } else {
          this.sound.play({ sound: 'hero_cry' });
        }
        this.refresh();
      }),
    };
    specs[12] = null;
    specs[13] = null;
  }

  private populateBuildingCommands(
    building: BuildingEntity,
    civ: CivId,
    specs: Array<CommandSlotSpec | null>,
  ): void {
    const humanId = this.engine.humanPlayerId;
    const player = this.engine.players[humanId];
    const def = BUILDINGS[building.type];
    const mode = this.renderer.getMode();

    const bDisplayName = getBuildingDisplayName(building.type, civ);
    this.setCaption(this.cmdTitleEl, bDisplayName);

    if (!building.constructed) {
      const idle=this.engine.getIdleVillagers(humanId);
      for (const [i,limit] of [1,3].entries()){
        const key=i===0?'Q':'W';
        const label=i===0?'Add builder':'Add crew';
        const disabled=idle.length<(i===0?1:2);
        specs[i]={
          id:'assist-'+limit, label, hotkey:key,
          iconSvg:i===0?SVG_ICONS.repair:SVG_ICONS.idleVillager,
          badge:disabled?undefined:'+'+Math.min(limit,idle.length),
          disabled,
          tooltip:{
            title:label,hotkey:key,
            description:i===0?'Send the nearest idle villager to this site.':
              'Send up to three nearby idle villagers. Each additional builder adds one third of the first builder’s speed.',
            requirement:disabled?(i===0?'No idle villagers':'Requires at least two idle villagers'):undefined,
          },
          action:()=>{
            const ids=nearestIdle(this.engine.getIdleVillagers(humanId),building,limit);
            if(!ids.length || !this.engine.issueCommand({
              type:'build_assist',playerId:humanId,villagerIds:ids,buildingId:building.id
            })) {
              this.sound.play({sound:'error'});
              return;
            }
            this.sound.play({sound:'move_order'});
            this.refresh();
          },
        };
      }
      specs[14] = this.makeDeleteSlot([building.id], `${def.name} Foundation`);
      return;
    }

    // Special Market UI (Trade Cart + Live Buy/Sell Food/Wood/Stone) — also on Türkiye AVM!
    if (building.type === 'market' || def.isMarket) {
      this.populateMarketCommands(building, civ, specs);
      return;
    }

    const row1Hotkeys = ['Q', 'W', 'E', 'R', 'T'];
    const row2Hotkeys = ['A', 'S', 'D', 'F', 'G'];

    const allTechs = isPostImperialConfig(this.engine.config);

    // 1. Trainable Units on Row 1
    const trains = (def.trains ?? []).filter((u) => isUnitAvailableToCiv(civ, u, allTechs));
    trains.forEach((baseUnitId, idx) => {
      if (idx >= 5) return;
      const effUnitId = this.engine.getEffectiveUnitType(humanId, baseUnitId);
      const uDef = UNITS[effUnitId];
      const stats = this.engine.getResolvedUnitStats(humanId, effUnitId);
      const check = this.engine.canTrainUnit(humanId, building.id, effUnitId);
      const queuedCount = building.queue.filter(
        (q) => q.kind === 'unit' && (q.id === effUnitId || q.id === baseUnitId),
      ).length;

      const statLines: string[] = [
        `HP ${stats.hp}`,
        `Atk ${stats.attack}`,
        `Arm ${stats.meleeArmor}/${stats.pierceArmor}`,
      ];
      if (stats.range > 1.2) statLines.push(`Rng ${stats.range}`);
      statLines.push(`Train ${uDef.trainTime}s`);

      const hk = row1Hotkeys[idx];
      const displayCost: ResourceCost = { ...uDef.cost };
      if (
        player.researchedTechs.includes('supplies') &&
        displayCost.food !== undefined &&
        (effUnitId === 'militia' ||
          effUnitId === 'man_at_arms' ||
          effUnitId === 'long_swordsman' ||
          effUnitId === 'two_handed_swordsman' ||
          effUnitId === 'champion')
      ) {
        displayCost.food = Math.max(0, displayCost.food - 15);
      }
      let trainRequirement: string | undefined;
      if (!check.ok) {
        if (player.age < uDef.age) {
          trainRequirement = `${uDef.name} requires ${AGE_NAMES[uDef.age]} — advance at Town Center [H]`;
        } else if (uDef.requiredTech && !player.researchedTechs.includes(uDef.requiredTech)) {
          const reqT = TECHS[uDef.requiredTech];
          const atBld = reqT ? BUILDINGS[reqT.researchedAt]?.name : undefined;
          trainRequirement = `${uDef.name} requires ${reqT?.name ?? uDef.requiredTech}${atBld ? ` — research at ${atBld}` : ''}`;
        } else if (check.reason === 'Insufficient resources') {
          const shortfall = formatResourceShortfall(displayCost, player.resources);
          trainRequirement = shortfall ? `${uDef.name} requires ${shortfall}` : `${uDef.name}: Insufficient resources`;
        } else {
          trainRequirement = check.reason ? `${uDef.name}: ${check.reason}` : `${uDef.name} is unavailable`;
        }
      }

      const uLabel = getUnitDisplayName(effUnitId, civ);
      specs[idx] = {
        id: `train_${effUnitId}`,
        label: uLabel,
        hotkey: hk,
        iconImg:
          (civ === 'turkiye' ? UNIT_SPRITE_MANIFEST[effUnitId].archVariants?.anatolia_modern : undefined) ??
          UNIT_SPRITE_MANIFEST[effUnitId].baseUrl,
        badge:
          queuedCount > 0
            ? `${queuedCount}`
            : player.age < uDef.age
              ? AGE_ROMAN[uDef.age]
              : uDef.requiredTech && !player.researchedTechs.includes(uDef.requiredTech)
                ? 'TECH'
                : undefined,
        badgeVariant:
          queuedCount > 0
            ? 'gold'
            : player.age < uDef.age || (uDef.requiredTech && !player.researchedTechs.includes(uDef.requiredTech))
              ? 'lock'
              : undefined,
        disabled: !check.ok,
        tooltip: {
          title: civ === 'turkiye' ? `Eğit: ${uLabel}` : `Train ${uLabel}`,
          hotkey: hk,
          cost: displayCost,
          description: uDef.description,
          stats: statLines,
          requirement: trainRequirement,
        },
        action: () => {
          const ok = this.engine.issueCommand({
            type: 'train',
            playerId: humanId,
            buildingId: building.id,
            unitType: effUnitId,
          });
          this.sound.play({ sound: ok ? 'ui_click' : 'error' });
        },
      };
    });

    // 2. Researchable Techs (filtered to next available tier in each line!)
    const visibleTechs: TechId[] = [];
    for (const techId of def.researches ?? []) {
      if (!isTechAvailableToCiv(civ, techId, allTechs)) continue;
      if (player.researchedTechs.includes(techId)) continue;
      if (player.researchingTechs.includes(techId)) continue;
      const tDef = TECHS[techId];
      if (tDef.requiresTech && !player.researchedTechs.includes(tDef.requiresTech)) continue;
      visibleTechs.push(techId);
    }

    const startSlot = trains.length > 0 ? 5 : 0;
    visibleTechs.forEach((techId, idx) => {
      const slot = startSlot + idx;
      if (slot >= 10 && trains.length > 0) return;
      if (slot >= 12) return;

      const tDef = TECHS[techId];
      const check = this.engine.canResearchTech(humanId, building.id, techId);
      const isAge = tDef.advancesToAge !== undefined;
      const hk = slot < 5 ? row1Hotkeys[slot] : slot < 10 ? row2Hotkeys[slot - 5] : slot === 10 ? 'Z' : 'X';

      const iconImg = tDef.upgradesUnitTo
        ? UNIT_SPRITE_MANIFEST[tDef.upgradesUnitTo].baseUrl
        : tDef.upgradesBuildingTo
          ? this.getBuildingSprite(tDef.upgradesBuildingTo, civ)
          : techId === 'bombard_tower_tech'
            ? this.getBuildingSprite('bombard_tower', civ)
            : undefined;

      let techRequirement: string | undefined;
      if (!check.ok) {
        if (player.age < tDef.age) {
          techRequirement = `${tDef.name} requires ${AGE_NAMES[tDef.age]} — advance at Town Center [H]`;
        } else if (check.reason === 'Insufficient resources') {
          const shortfall = formatResourceShortfall(tDef.cost, player.resources);
          techRequirement = shortfall ? `${tDef.name} requires ${shortfall}` : `${tDef.name}: Insufficient resources`;
        } else {
          techRequirement = check.reason ? `${tDef.name}: ${check.reason}` : `${tDef.name} is unavailable`;
        }
      }

      specs[slot] = {
        id: `tech_${techId}`,
        label: tDef.name,
        hotkey: hk,
        iconImg,
        iconSvg: iconImg ? undefined : getTechGlyphSvg(techId),
        badge: player.age < tDef.age ? AGE_ROMAN[tDef.age] : isAge ? 'AGE' : undefined,
        badgeVariant: player.age < tDef.age ? 'lock' : 'gold',
        disabled: !check.ok,
        isAgeTech: isAge,
        tooltip: {
          title: isAge ? `Advance to ${tDef.name}` : `Research ${tDef.name}`,
          hotkey: hk,
          cost: tDef.cost,
          description: tDef.description,
          stats: [`Research time: ${tDef.researchTime}s`],
          requirement: techRequirement,
        },
        action: () => {
          const ok = this.engine.issueCommand({
            type: 'research',
            playerId: humanId,
            buildingId: building.id,
            techId,
          });
          this.sound.play({ sound: ok ? 'ui_click' : 'error' });
        },
      };
    });

    // 3. Utility Commands on Row 3 (slots 10..14)
    let utilSlot = 10;
    if (trains.length > 0) {
      specs[utilSlot++] = {
        id: 'bld_rally',
        label: 'Rally Pt',
        hotkey: 'Z',
        iconSvg: SVG_ICONS.rally,
        active: mode.kind === 'rally',
        tooltip: {
          title: 'Set Gather / Rally Point',
          hotkey: 'Z',
          description: 'Newly trained units automatically march to (or gather from) the rally point. You can also right-click directly with the building selected.',
        },
        action: () => {
          this.sound.play({ sound: 'ui_click' });
          this.renderer.setMode({ kind: 'rally' });
        },
      };
    }

    if (building.type === 'town_center') {
      specs[utilSlot++] = {
        id: `bld_bell_${player.townBellActive ? 'on' : 'off'}`,
        label: player.townBellActive ? 'End Bell' : 'Town Bell',
        hotkey: 'X',
        iconSvg: SVG_ICONS.townBell,
        active: player.townBellActive,
        tooltip: {
          title: player.townBellActive ? 'Return Villagers to Work' : 'Ring Town Bell',
          hotkey: 'X',
          description: player.townBellActive
            ? 'Ungarrisons sheltering Villagers and sends them back to work.'
            : 'Calls nearby Villagers to garrison inside this Town Center for protection and arrow defense.',
        },
        action: () => {
          this.engine.issueCommand({
            type: 'town_bell',
            playerId: humanId,
            townCenterId: building.id,
          });
          this.sound.play({ sound: 'horn_horn' });
        },
      };
    }

    if (building.garrisonedUnitIds.length > 0) {
      specs[utilSlot++] = {
        id: 'bld_ungarrison',
        label: 'Ungarrison',
        hotkey: 'C',
        iconSvg: SVG_ICONS.ungarrison,
        badge: `${building.garrisonedUnitIds.length}`,
        badgeVariant: 'gold',
        tooltip: {
          title: 'Ungarrison All Units',
          hotkey: 'C',
          description: `Eject all ${building.garrisonedUnitIds.length} garrisoned units from this ${def.name}.`,
        },
        action: () => {
          this.engine.issueCommand({
            type: 'ungarrison',
            playerId: humanId,
            buildingId: building.id,
          });
          this.sound.play({ sound: 'ui_click' });
        },
      };
    }

    if (building.type === 'mill') {
      specs[utilSlot++] = {
        id: `bld_reseed_${player.autoReseedFarms ? 'on' : 'off'}`,
        label: 'Auto Farm',
        hotkey: 'Z',
        iconSvg: SVG_ICONS.autoReseed,
        badge: player.autoReseedFarms ? 'ON' : 'OFF',
        badgeVariant: player.autoReseedFarms ? 'gold' : 'lock',
        active: player.autoReseedFarms,
        tooltip: {
          title: `Auto-Reseed Farms (${player.autoReseedFarms ? 'Enabled' : 'Disabled'})`,
          hotkey: 'Z',
          description: 'Automatically spends 60 Wood to rebuild depleted Farms so farmers never go idle.',
        },
        action: () => {
          this.engine.issueCommand({ type: 'toggle_auto_reseed', playerId: humanId });
          this.sound.play({ sound: 'ui_click' });
        },
      };
    }

    if (building.type === 'gate') {
      const locked = Boolean(building.gateLocked);
      specs[utilSlot++] = {
        id: `bld_gate_${locked ? 'locked' : 'open'}`,
        label: locked ? 'Unlock Gate' : 'Lock Gate',
        hotkey: 'Z',
        iconSvg: locked ? SVG_ICONS.lockClosed : SVG_ICONS.lockOpen,
        badge: locked ? 'LOCK' : 'OPEN',
        badgeVariant: locked ? 'default' : 'gold',
        active: locked,
        tooltip: {
          title: locked ? 'Unlock Gate' : 'Lock Gate',
          hotkey: 'Z',
          description: locked
            ? 'Allow friendly units to pass through this Gate automatically.'
            : 'Lock this Gate shut so enemy troops cannot slip in behind your units.',
        },
        action: () => {
          this.engine.issueCommand({
            type: 'toggle_gate_lock',
            playerId: humanId,
            buildingId: building.id,
          });
          this.sound.play({ sound: 'ui_click' });
        },
      };
    }

    specs[14] = this.makeDeleteSlot([building.id], def.name);
  }

  private populateMarketCommands(
    building: BuildingEntity,
    civ: CivId,
    specs: Array<CommandSlotSpec | null>,
  ): void {
    const humanId = this.engine.humanPlayerId;
    const player = this.engine.players[humanId];
    const prices = this.engine.marketPrices;
    const feeRate = civ === 'saracens' ? 0.05 : civ === 'turkiye' ? 0.15 : 0.3;

    // Row 1: Train Trade Cart + Rally (for medieval Markets; Türkiye AVM focuses on commodity trade & passive income)
    if (building.type === 'market') {
      const tcDef = UNITS.trade_cart;
      const tcCheck = this.engine.canTrainUnit(humanId, building.id, 'trade_cart');
      const tcQueued = building.queue.filter((q) => q.kind === 'unit' && q.id === 'trade_cart').length;

      specs[0] = {
        id: 'train_trade_cart',
        label: 'Trade Cart',
        hotkey: 'Q',
        iconImg: UNIT_SPRITE_MANIFEST.trade_cart.baseUrl,
        badge: tcQueued > 0 ? `${tcQueued}` : undefined,
        badgeVariant: 'gold',
        disabled: !tcCheck.ok,
        tooltip: {
          title: 'Train Trade Cart',
          hotkey: 'Q',
          cost: tcDef.cost,
          description: tcDef.description,
          stats: [`HP ${tcDef.hp}`, `Spd ${tcDef.speed.toFixed(1)}`, `Train ${tcDef.trainTime}s`],
          requirement: tcCheck.ok ? undefined : tcCheck.reason,
        },
        action: () => {
          const ok = this.engine.issueCommand({
            type: 'train',
            playerId: humanId,
            buildingId: building.id,
            unitType: 'trade_cart',
          });
          this.sound.play({ sound: ok ? 'ui_click' : 'error' });
        },
      };

      specs[4] = {
        id: 'bld_rally',
        label: 'Rally Pt',
        hotkey: 'T',
        iconSvg: SVG_ICONS.rally,
        active: this.renderer.getMode().kind === 'rally',
        tooltip: {
          title: 'Set Rally Point',
          hotkey: 'T',
          description: 'Set destination for newly trained Trade Carts.',
        },
        action: () => {
          this.sound.play({ sound: 'ui_click' });
          this.renderer.setMode({ kind: 'rally' });
        },
      };
    }

    const marketItems: Array<{
      res: 'food' | 'wood' | 'stone';
      name: string;
      icon: string;
      sellSlot: number;
      sellKey: string;
      buySlot: number;
      buyKey: string;
    }> = [
      { res: 'food', name: 'Food', icon: SVG_ICONS.food, sellSlot: 5, sellKey: 'A', buySlot: 10, buyKey: 'Z' },
      { res: 'wood', name: 'Wood', icon: SVG_ICONS.wood, sellSlot: 6, sellKey: 'S', buySlot: 11, buyKey: 'X' },
      { res: 'stone', name: 'Stone', icon: SVG_ICONS.stone, sellSlot: 7, sellKey: 'D', buySlot: 12, buyKey: 'C' },
    ];

    for (const item of marketItems) {
      const basePrice = prices[item.res];
      const sellGold = Math.max(1, Math.round(basePrice * (1 - feeRate)));
      const buyGold = Math.max(1, Math.round(basePrice * (1 + feeRate)));
      const canSell = player.resources[item.res] >= 100;
      const canBuy = player.resources.gold >= buyGold;

      specs[item.sellSlot] = {
        id: `mkt_sell_${item.res}`,
        label: `Sell ${item.name}`,
        hotkey: item.sellKey,
        iconSvg: item.icon,
        subtag: `+${sellGold}g`,
        disabled: !canSell,
        tooltip: {
          title: `Sell 100 ${item.name}`,
          hotkey: item.sellKey,
          cost: { [item.res]: 100 },
          description: `Sell 100 ${item.name} for approximately ${sellGold} Gold (${Math.round(feeRate * 100)}% trade fee${civ === 'saracens' ? ' — Saracen bonus!' : ''}).`,
          requirement: canSell ? undefined : `Need at least 100 ${item.name}`,
        },
        action: () => {
          const ok = this.engine.issueCommand({
            type: 'market_trade',
            playerId: humanId,
            action: 'sell',
            resource: item.res,
          });
          this.sound.play({ sound: ok ? 'ui_click' : 'error' });
        },
      };

      specs[item.buySlot] = {
        id: `mkt_buy_${item.res}`,
        label: `Buy ${item.name}`,
        hotkey: item.buyKey,
        iconSvg: item.icon,
        subtag: `-${buyGold}g`,
        disabled: !canBuy,
        tooltip: {
          title: `Buy 100 ${item.name}`,
          hotkey: item.buyKey,
          cost: { gold: buyGold },
          description: `Purchase 100 ${item.name} for approximately ${buyGold} Gold (${Math.round(feeRate * 100)}% trade fee${civ === 'saracens' ? ' — Saracen bonus!' : ''}).`,
          requirement: canBuy ? undefined : `Need ${buyGold} Gold`,
        },
        action: () => {
          const ok = this.engine.issueCommand({
            type: 'market_trade',
            playerId: humanId,
            action: 'buy',
            resource: item.res,
          });
          this.sound.play({ sound: ok ? 'ui_click' : 'error' });
        },
      };
    }

    specs[14] = this.makeDeleteSlot([building.id], 'Market');
  }

  private makeDeleteSlot(entityIds: number[], label: string): CommandSlotSpec {
    return {
      id: 'cmd_delete',
      label: 'Delete',
      hotkey: 'Del',
      iconSvg: SVG_ICONS.skull,
      isDanger: true,
      tooltip: {
        title: `Delete ${label}`,
        hotkey: 'Del',
        description: 'Permanently destroy the selected friendly unit(s) or structure.',
      },
      action: () => {
        this.engine.issueCommand({
          type: 'delete',
          playerId: this.engine.humanPlayerId,
          entityIds,
        });
        this.renderer.setSelection([]);
        this.sound.play({ sound: 'ui_click' });
      },
    };
  }

  // =========================================================================
  // Control Groups Bar
  // =========================================================================

  private updateControlGroupBar(): void {
    const activeGroups: Array<{ key: number; count: number }> = [];
    for (let k = 1; k <= 9; k++) {
      const ids = this.controlGroups.get(k);
      if (!ids || ids.length === 0) continue;
      const alive = ids.filter((id) => this.isOwnedAliveEntity(id));
      if (alive.length !== ids.length) {
        if (alive.length === 0) this.controlGroups.delete(k);
        else this.controlGroups.set(k, alive);
      }
      if (alive.length > 0) {
        activeGroups.push({ key: k, count: alive.length });
      }
    }

    const sig = activeGroups.map((g) => `${g.key}:${g.count}`).join(',');
    if (sig === this.lastCgSignature) return;
    this.lastCgSignature = sig;

    this.cgBarEl.innerHTML = '';
    for (const g of activeGroups) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'aoe-cg-pill';
      btn.title = `Control Group ${g.key} (${g.count} units) — Click to select, double-click to center`;
      btn.innerHTML = `<span>${g.key}</span><span class="aoe-cg-count">×${g.count}</span>`;
      btn.addEventListener('click', () => {
        this.recallControlGroup(g.key);
      });
      this.cgBarEl.appendChild(btn);
    }
  }

  // =========================================================================
  // Center Panel — Entity Inspector & Production Queue
  // =========================================================================

  private updateInspector(resolvedSel?: ReturnType<HUD['resolveSelection']>): void {
    const sel = resolvedSel ?? this.resolveSelection();

    if (sel.ownedUnits.length > 1) {
      this.inspectorPanelEl.classList.remove('aoe-hidden');
      this.inspectorPanelEl.classList.add('is-multi');
      this.renderMultiUnitInspector(sel.ownedUnits);
      return;
    }

    this.inspectorPanelEl.classList.remove('is-multi');

    const singleUnit = sel.ownedUnits[0] ?? sel.otherUnit;
    if (singleUnit) {
      this.inspectorPanelEl.classList.remove('aoe-hidden');
      this.renderSingleUnitInspector(singleUnit);
      return;
    }

    const singleBuilding = sel.ownedBuildings[0] ?? sel.otherBuilding;
    if (singleBuilding) {
      this.inspectorPanelEl.classList.remove('aoe-hidden');
      this.renderSingleBuildingInspector(singleBuilding);
      return;
    }

    if (sel.resource) {
      this.inspectorPanelEl.classList.remove('aoe-hidden');
      this.renderResourceInspector(sel.resource);
      return;
    }

    this.hideInspector();
  }

  private hideInspector(): void {
    this.inspectorPanelEl.classList.add('aoe-hidden');
    this.inspectorPanelEl.classList.remove('is-multi');
    if (this.lastInspectorStructSig !== 'HIDDEN') {
      this.lastInspectorStructSig = 'HIDDEN';
      this.lastUnitStateHtml = '';
      this.multiUnitDomCache.clear();
      this.inspectorBodyEl.innerHTML = '';
    }
  }

  private renderSingleUnitInspector(unit: UnitEntity): void {
    const def = UNITS[unit.type];
    const isNpc = Boolean(unit.npc);
    const owner = this.engine.getUnitFactionPlayer(unit);
    const statOwnerId = unit.npc ? unit.npc.factionId : unit.ownerId;
    const stats = this.engine.getResolvedUnitStats(statOwnerId, unit.type);
    const colorHex = owner ? PLAYER_COLORS[owner.colorIndex]?.hex ?? '#c8a24b' : '#ccc';
    const ownerLabel = isNpc
      ? `${owner ? CIVS[owner.civ].name : 'Town'} · Civilian (Uncontrollable)`
      : owner
        ? `${CIVS[owner.civ].name} · ${owner.id === this.engine.humanPlayerId ? 'You' : owner.name}`
        : 'Neutral';

    const displayName =
      unit.npc && owner?.civ === 'turkiye'
        ? unit.npc.role === 'yard'
          ? 'Öğrenci'
          : unit.npc.role === 'pitch'
            ? 'Halı Saha Oyuncusu'
            : 'Mahalle Sakini'
        : getUnitDisplayName(unit.type, owner?.civ);

    const atkDiff = stats.attack - def.attack;
    const mArmDiff = stats.meleeArmor - def.meleeArmor;
    const pArmDiff = stats.pierceArmor - def.pierceArmor;
    const rngDiff = Math.round((stats.range - def.range) * 10) / 10;

    const carryText = unit.carryingRelic
      ? 'Carrying Relic'
      : unit.carryType && unit.carryAmount > 0
        ? `Carrying ${Math.floor(unit.carryAmount)}/${stats.carryCapacity} ${capitalize(unit.carryType)}`
        : '';

    const trebTag = unit.type === 'trebuchet' ? (unit.packed !== false ? 'Packed (Mobile)' : 'Unpacked (Siege)') : '';
    const monkTag = unit.type === 'monk' ? `Faith: ${Math.floor(unit.faith)}%` : '';
    const waiting = unit.queued?.length ?? 0;
    const orderLabel = isNpc
      ? (unit.npc!.panicTimer ?? 0) > 0
        ? 'Fleeing danger!'
        : unit.npc!.role === 'pitch'
          ? 'Playing football'
          : unit.npc!.role === 'yard'
            ? 'Playing in schoolyard'
            : 'Going about daily business'
      : (unit.exploring ? 'Exploring' : formatOrderState(unit.order.type)) +
        (waiting ? `, then ${waiting} more` : '');

    const hpPct = Math.max(0, Math.min(100, (unit.hp / Math.max(1, unit.maxHp)) * 100));
    const hpClass = hpPct > 55 ? '' : hpPct > 25 ? ' is-mid' : ' is-low';

    const vet = getVeterancyInfo(unit.kills);
    const kills = unit.kills ?? 0;
    const tactic = isLancer(unit.type)
      ? charging(unit)
        ? 'Charging'
        : 'Charge after a straight run'
      : isPike(unit.type)
        ? braced(unit)
          ? 'Braced'
          : 'Hold to brace'
        : '';

    const statusPills: string[] = [];
    if (vet.rank > 0) {
      statusPills.push(`<span class="aoe-pill-tag veteran">${vet.stars} ${vet.label}</span>`);
    }
    if (kills > 0) {
      statusPills.push(`<span class="aoe-pill-tag kills">Kills: ${kills}</span>`);
    }
    if (isAbilityActive(unit, this.engine.tick, 'shield_wall')) {
      statusPills.push(`<span class="aoe-pill-tag ability-active">Shield Wall</span>`);
    } else if (isAbilityActive(unit, this.engine.tick, 'cleave')) {
      statusPills.push(`<span class="aoe-pill-tag ability-active">Cleave</span>`);
    } else if (isAbilityActive(unit, this.engine.tick, 'volley_fire')) {
      statusPills.push(`<span class="aoe-pill-tag ability-active">Volley Fire</span>`);
    } else if (isAbilityActive(unit, this.engine.tick, 'spur_charge')) {
      statusPills.push(`<span class="aoe-pill-tag ability-active">Spur Charge</span>`);
    } else if (isAbilityActive(unit, this.engine.tick, 'brace_wall')) {
      statusPills.push(`<span class="aoe-pill-tag ability-active">Pike Wall</span>`);
    } else if (isAbilityActive(unit, this.engine.tick, 'hustle')) {
      statusPills.push(`<span class="aoe-pill-tag ability-active">Hustle</span>`);
    } else if (isAbilityActive(unit, this.engine.tick, 'fervor')) {
      statusPills.push(`<span class="aoe-pill-tag ability-active">Battle Chant</span>`);
    }
    if (isHero(unit.type)) {
      const where = unit.leap ? 'In the air' : unit.steed?.called ? 'Horse on its way' : unit.type === HERO ? 'Mounted · 3 arrows' : 'On foot';
      statusPills.push(`<span class="aoe-pill-tag ability-active">${where}</span>`);
    }
    if (isInspired(unit, this.engine.tick)) {
      statusPills.push(`<span class="aoe-pill-tag inspired">Inspired</span>`);
    }
    if (isStunned(unit, this.engine.tick)) {
      statusPills.push(`<span class="aoe-pill-tag stunned">Staggered</span>`);
    }
    if (tactic) {
      statusPills.push(`<span class="aoe-pill-tag tactical">${tactic}</span>`);
    }

    const stateStripHtml = `
      ${statusPills.join('')}
      <span class="aoe-pill-tag">${orderLabel}</span>
      ${!isNpc && unit.type !== 'villager' ? `<span class="aoe-pill-tag">Stance: ${formatStance(unit.stance)}</span>` : ''}
      ${carryText ? `<span class="aoe-pill-tag">${escapeHtml(carryText)}</span>` : ''}
      ${trebTag ? `<span class="aoe-pill-tag">${trebTag}</span>` : ''}
      ${monkTag ? `<span class="aoe-pill-tag">${monkTag}</span>` : ''}
    `;

    const structSig = `UNIT|${unit.id}|${unit.type}|${statOwnerId}|${stats.attack}|${stats.meleeArmor}|${stats.pierceArmor}|${stats.range}|${stats.speed}`;

    if (structSig !== this.lastInspectorStructSig) {
      this.lastInspectorStructSig = structSig;
      this.lastUnitStateHtml = stateStripHtml;
      this.inspectorBodyEl.innerHTML = `
        <div class="aoe-portrait-col">
          <div class="aoe-portrait-frame">
            <div class="aoe-portrait-ribbon" style="background:${colorHex};"></div>
            <canvas width="224" height="224" class="aoe-portrait-img" title="Drag to rotate • Double-click to reset" aria-label="${escapeHtml(displayName)}"></canvas>
            <button type="button" class="aoe-inspect-3d-btn" data-action="open-showcase" title="Open 3D Close-Up Showcase" aria-label="Open 3D Close-Up Showcase">${SVG_ICONS.inspect3d}</button>
          </div>
          <div class="aoe-hp-bar-wrap">
            <div class="aoe-hp-bar-fill${hpClass}" data-role="hp-fill" style="width:${hpPct}%;"></div>
            <div class="aoe-hp-text" data-role="hp-text">${Math.ceil(unit.hp)} / ${Math.ceil(unit.maxHp)}</div>
          </div>
        </div>
        <div class="aoe-details-col">
          <div class="aoe-entity-head">
            <span class="aoe-entity-name">${escapeHtml(displayName)}</span>
            <span class="aoe-owner-tag"><span class="aoe-color-dot" style="background:${colorHex};"></span>${escapeHtml(ownerLabel)}</span>
          </div>
          <div class="aoe-stats-grid">
            ${
              !isNpc
                ? `<div class="aoe-stat-row" title="Attack (${stats.attackType})">
              <span class="aoe-ico">${SVG_ICONS.attack}</span>
              <span>Atk:</span>
              <span class="aoe-stat-val">${def.attack}</span>
              ${atkDiff > 0 ? `<span class="aoe-stat-bonus">+${atkDiff}</span>` : ''}
            </div>`
                : ''
            }
            <div class="aoe-stat-row" title="Melee / Pierce Armor">
              <span class="aoe-ico">${SVG_ICONS.armor}</span>
              <span>Arm:</span>
              <span class="aoe-stat-val">${def.meleeArmor}${mArmDiff > 0 ? `<span class="aoe-stat-bonus">+${mArmDiff}</span>` : ''} / ${def.pierceArmor}${pArmDiff > 0 ? `<span class="aoe-stat-bonus">+${pArmDiff}</span>` : ''}</span>
            </div>
            ${
              stats.range > 1.2
                ? `<div class="aoe-stat-row" title="Weapon Range"><span class="aoe-ico">${SVG_ICONS.range}</span><span>Rng:</span><span class="aoe-stat-val">${def.range}</span>${rngDiff > 0 ? `<span class="aoe-stat-bonus">+${rngDiff}</span>` : ''}</div>`
                : ''
            }
            <div class="aoe-stat-row" title="Movement Speed">
              <span class="aoe-ico">${SVG_ICONS.speed}</span>
              <span>Spd:</span>
              <span class="aoe-stat-val">${stats.speed.toFixed(2)}</span>
            </div>
          </div>
          <div class="aoe-state-strip" data-role="unit-state-strip">
            ${stateStripHtml}
          </div>
        </div>
      `;
      const showcaseBtn = this.inspectorBodyEl.querySelector<HTMLButtonElement>('[data-action="open-showcase"]');
      if (showcaseBtn) {
        showcaseBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.sound.play({ sound: 'ui_click' });
          this.openShowcaseModal(unit);
        });
      }
    } else {
      // Smooth in-place HP & state strip updates without rebuilding portrait DOM
      const fill = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="hp-fill"]');
      const txt = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="hp-text"]');
      if (fill) {
        fill.style.width = `${hpPct}%`;
        fill.className = `aoe-hp-bar-fill${hpClass}`;
      }
      if (txt) txt.textContent = `${Math.ceil(unit.hp)} / ${Math.ceil(unit.maxHp)}`;

      if (stateStripHtml !== this.lastUnitStateHtml) {
        this.lastUnitStateHtml = stateStripHtml;
        const strip = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="unit-state-strip"]');
        if (strip) strip.innerHTML = stateStripHtml;
      }
    }
    const portrait=this.inspectorBodyEl.querySelector<HTMLCanvasElement>('canvas.aoe-portrait-img');
    if(portrait)this.portrait.update(portrait,this.engine,unit,PLAYER_COLORS[owner?.colorIndex??0]?.num??0xc8a24b);
  }

  private renderSingleBuildingInspector(building: BuildingEntity): void {
    const def = BUILDINGS[building.type];
    const owner = this.engine.players[building.ownerId];
    const civ: CivId = owner?.civ ?? 'britons';
    const isOwn = building.ownerId === this.engine.humanPlayerId;
    const stats = this.engine.getResolvedBuildingStats(building.ownerId, building.type);
    const colorHex = owner ? PLAYER_COLORS[owner.colorIndex]?.hex ?? '#c8a24b' : '#ccc';
    const ownerLabel = owner
      ? `${CIVS[owner.civ].name} · ${isOwn ? 'You' : owner.name}`
      : 'Neutral';

    const hpPct = Math.max(0, Math.min(100, (building.hp / Math.max(1, building.maxHp)) * 100));
    const hpClass = hpPct > 55 ? '' : hpPct > 25 ? ' is-mid' : ' is-low';

    const queueSig = building.queue.map((q) => `${q.kind}:${q.id}`).join(',');
    const garrisonSig = `${building.garrisonedUnitIds.length}:${building.garrisonedUnitIds.join(',')}`;
    const statsSig = `${stats.attack}:${stats.meleeArmor}:${stats.pierceArmor}:${stats.range}`;
    const structSig = `BLD|${building.id}|${building.type}|${building.constructed}|${statsSig}|${queueSig}|${garrisonSig}|${building.relicsGarrisoned}|${building.gateLocked ?? ''}`;

    if (structSig !== this.lastInspectorStructSig) {
      this.lastInspectorStructSig = structSig;

      const statHtmlParts: string[] = [
        `<div class="aoe-stat-row"><span class="aoe-ico">${SVG_ICONS.armor}</span><span>Arm:</span><span class="aoe-stat-val">${stats.meleeArmor} / ${stats.pierceArmor}</span></div>`,
      ];
      if (stats.attack > 0) {
        statHtmlParts.push(
          `<div class="aoe-stat-row"><span class="aoe-ico">${SVG_ICONS.attack}</span><span>Atk:</span><span class="aoe-stat-val">${stats.attack}</span></div>`,
          `<div class="aoe-stat-row"><span class="aoe-ico">${SVG_ICONS.range}</span><span>Rng:</span><span class="aoe-stat-val">${stats.range}</span></div>`,
        );
      }
      if (def.popProvided) {
        statHtmlParts.push(
          `<div class="aoe-stat-row"><span class="aoe-ico">${SVG_ICONS.pop}</span><span>Pop:</span><span class="aoe-stat-val">+${def.popProvided}</span></div>`,
        );
      }
      if (building.type === 'farm' && building.farmFoodRemaining !== undefined) {
        statHtmlParts.push(
          `<div class="aoe-stat-row"><span class="aoe-ico">${SVG_ICONS.food}</span><span>Food:</span><span class="aoe-stat-val" data-role="farm-food">${Math.floor(building.farmFoodRemaining)}</span></div>`,
        );
      }
      if (building.type === 'monastery') {
        statHtmlParts.push(
          `<div class="aoe-stat-row"><span class="aoe-ico">${SVG_ICONS.relic}</span><span>Relics:</span><span class="aoe-stat-val">${building.relicsGarrisoned}</span></div>`,
        );
      }
      if (def.garrisonCapacity) {
        statHtmlParts.push(
          `<div class="aoe-stat-row"><span class="aoe-ico">${SVG_ICONS.garrison}</span><span>Garrison:</span><span class="aoe-stat-val">${building.garrisonedUnitIds.length}/${def.garrisonCapacity}</span></div>`,
        );
      }
      const passiveTxt = formatPassiveIncome(getBuildingPassiveIncome(building.type, civ));
      if (passiveTxt) {
        statHtmlParts.push(
          `<div class="aoe-stat-row" style="grid-column:1/-1;"><span class="aoe-ico">${SVG_ICONS.gold}</span><span>Gelir:</span><span class="aoe-stat-val" style="color:#f5d787;">${escapeHtml(passiveTxt)}</span></div>`,
        );
      }

      // Garrison clickable summary strip
      let garrisonHtml = '';
      if (isOwn && building.garrisonedUnitIds.length > 0) {
        const grouped = new Map<UnitTypeId, number>();
        for (const uid of building.garrisonedUnitIds) {
          const gu = this.engine.units.get(uid);
          if (gu) grouped.set(gu.type, (grouped.get(gu.type) ?? 0) + 1);
        }
        const chips: string[] = [];
        for (const [uType, cnt] of grouped.entries()) {
          chips.push(
            `<button type="button" class="aoe-garrison-chip" data-action="ungarrison" title="Click to Ungarrison All"><img src="${UNIT_SPRITE_MANIFEST[uType].baseUrl}" alt="" /><span>${UNITS[uType].name} ×${cnt}</span></button>`,
          );
        }
        garrisonHtml = `<div class="aoe-garrison-strip">${chips.join('')}</div>`;
      }

      // Construction bar OR Production Queue
      let bottomSectionHtml = '';
      if (!building.constructed) {
        const bPct = Math.floor(building.buildProgress * 100);
        bottomSectionHtml = `
          <div class="aoe-queue-section">
            <div class="aoe-queue-prog-head">
              <span data-role="build-status">${isOwn?constructionStatus(building,this.engine.units.values()):'Construction'}</span>
              <span data-role="build-pct">${bPct}%</span>
            </div>
            <div class="aoe-prog-bar">
              <div class="aoe-prog-fill" data-role="build-fill" style="width:${bPct}%;"></div>
            </div>
          </div>
        `;
      } else if (isOwn && building.queue.length > 0) {
        const head = building.queue[0];
        const headName =
          head.kind === 'unit'
            ? UNITS[head.id as UnitTypeId]?.name ?? head.id
            : TECHS[head.id as TechId]?.name ?? head.id;
        const pct = head.totalTime > 0 ? Math.round((1 - head.remainingTime / head.totalTime) * 100) : 0;

        const slotsHtml = building.queue
          .slice(0, 6)
          .map((q, idx) => {
            const img = this.getQueueItemIconHtml(q.kind, q.id, civ);
            const label =
              q.kind === 'unit'
                ? UNITS[q.id as UnitTypeId]?.name ?? q.id
                : TECHS[q.id as TechId]?.name ?? q.id;
            return `<button type="button" class="aoe-queue-item" data-queue-idx="${idx}" title="Click to cancel & refund ${escapeHtml(label)}">${img}<span class="aoe-queue-idx">${idx + 1}</span></button>`;
          })
          .join('');

        bottomSectionHtml = `
          <div class="aoe-queue-section">
            <div class="aoe-queue-active">
              <div class="aoe-queue-prog-wrap">
                <div class="aoe-queue-prog-head">
                  <span>${head.kind === 'unit' ? 'Training' : 'Researching'}: ${escapeHtml(headName)}</span>
                  <span data-role="queue-pct">${pct}%</span>
                </div>
                <div class="aoe-prog-bar">
                  <div class="aoe-prog-fill" data-role="queue-fill" style="width:${pct}%;"></div>
                </div>
              </div>
            </div>
            <div class="aoe-queue-slots">${slotsHtml}</div>
          </div>
        `;
      } else if (building.type === 'market' || def.isMarket) {
        const prices = this.engine.marketPrices;
        bottomSectionHtml = `
          <div class="aoe-state-strip" style="margin-top:auto;">
            <span class="aoe-pill-tag" data-role="market-prices">Base Prices (per 100): Food ${prices.food}g · Wood ${prices.wood}g · Stone ${prices.stone}g</span>
          </div>
        `;
      }

      const bDisplayTitle = getBuildingDisplayName(building.type, civ);
      this.inspectorBodyEl.innerHTML = `
        <div class="aoe-portrait-col">
          <div class="aoe-portrait-frame">
            <div class="aoe-portrait-ribbon" style="background:${colorHex};"></div>
            <img class="aoe-portrait-img" src="${this.getBuildingSprite(building.type, civ)}" alt="${escapeHtml(bDisplayTitle)}" />
          </div>
          <div class="aoe-hp-bar-wrap">
            <div class="aoe-hp-bar-fill${hpClass}" data-role="hp-fill" style="width:${hpPct}%;"></div>
            <div class="aoe-hp-text" data-role="hp-text">${Math.ceil(building.hp)} / ${Math.ceil(building.maxHp)}</div>
          </div>
        </div>
        <div class="aoe-details-col">
          <div class="aoe-entity-head">
            <span class="aoe-entity-name">${escapeHtml(bDisplayTitle)}${building.gateLocked ? ' (Locked)' : ''}</span>
            <span class="aoe-owner-tag"><span class="aoe-color-dot" style="background:${colorHex};"></span>${escapeHtml(ownerLabel)}</span>
          </div>
          <div class="aoe-stats-grid">${statHtmlParts.join('')}</div>
          ${garrisonHtml}
          ${bottomSectionHtml}
        </div>
      `;

      // Bind queue cancel & ungarrison click handlers
      this.inspectorBodyEl.querySelectorAll<HTMLButtonElement>('[data-queue-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qIdx = Number(btn.dataset.queueIdx);
          if (!Number.isNaN(qIdx)) {
            this.engine.issueCommand({
              type: 'cancel_queue',
              playerId: this.engine.humanPlayerId,
              buildingId: building.id,
              queueIndex: qIdx,
            });
            this.sound.play({ sound: 'ui_click' });
            this.refresh();
          }
        });
      });

      this.inspectorBodyEl.querySelectorAll<HTMLButtonElement>('[data-action="ungarrison"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.engine.issueCommand({
            type: 'ungarrison',
            playerId: this.engine.humanPlayerId,
            buildingId: building.id,
          });
          this.sound.play({ sound: 'ui_click' });
          this.refresh();
        });
      });
    } else {
      // Smooth in-place updates for HP, construction progress, queue progress, farm food & market prices!
      const fill = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="hp-fill"]');
      const txt = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="hp-text"]');
      if (fill) {
        fill.style.width = `${hpPct}%`;
        fill.className = `aoe-hp-bar-fill${hpClass}`;
      }
      if (txt) txt.textContent = `${Math.ceil(building.hp)} / ${Math.ceil(building.maxHp)}`;

      if (building.type === 'farm' && building.farmFoodRemaining !== undefined) {
        const ff = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="farm-food"]');
        if (ff) ff.textContent = String(Math.floor(building.farmFoodRemaining));
      }

      if (!building.constructed) {
        const bPct = Math.floor(building.buildProgress * 100);
        const status = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="build-status"]');
        if (isOwn && status) status.textContent=constructionStatus(building,this.engine.units.values());
        const bf = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="build-fill"]');
        const bp = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="build-pct"]');
        if (bf) bf.style.width = `${bPct}%`;
        if (bp) bp.textContent = `${bPct}%`;
      } else if (building.queue.length > 0) {
        const head = building.queue[0];
        const qPct = head.totalTime > 0 ? Math.round((1 - head.remainingTime / head.totalTime) * 100) : 0;
        const qf = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="queue-fill"]');
        const qp = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="queue-pct"]');
        if (qf) qf.style.width = `${qPct}%`;
        if (qp) qp.textContent = `${qPct}%`;
      } else if (building.type === 'market' || def.isMarket) {
        const mp = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="market-prices"]');
        if (mp) {
          const prices = this.engine.marketPrices;
          mp.textContent = `Base Prices (per 100): Food ${prices.food}g · Wood ${prices.wood}g · Stone ${prices.stone}g`;
        }
      }
    }
  }

  private renderMultiUnitInspector(units: UnitEntity[]): void {
    const shown = units.slice(0, 24);
    const sig = `MULTI|${units.length}|${shown.map((u) => `${u.id}:${u.type}`).join(',')}`;

    if (sig !== this.lastInspectorStructSig) {
      this.lastInspectorStructSig = sig;
      const overflow = units.length > 24 ? ` (+${units.length - 24} more)` : '';

      this.inspectorBodyEl.innerHTML = `
        <div class="aoe-multi-wrap">
          <div class="aoe-multi-head">
            <span class="aoe-multi-title">${units.length} Units Selected${overflow}</span>
            <span style="font-size:11.5px;color:var(--parchment-aged);">Click unit to focus · Shift+Click to remove</span>
          </div>
          <div class="aoe-multi-grid aoe-scroll">
            ${shown
              .map((u) => {
                const hpPct = Math.max(0, Math.min(100, (u.hp / Math.max(1, u.maxHp)) * 100));
                const hpCls = hpPct > 55 ? '' : hpPct > 25 ? ' is-mid' : ' is-low';
                return `
                  <button type="button" class="aoe-multi-unit-btn" data-unit-id="${u.id}" title="${UNITS[u.type].name} (${Math.ceil(u.hp)}/${Math.ceil(u.maxHp)} HP)">
                    <img src="${UNIT_SPRITE_MANIFEST[u.type].baseUrl}" alt="${UNITS[u.type].name}" />
                    <div class="aoe-mini-hp"><div class="aoe-mini-hp-fill${hpCls}" data-mini-hp="${u.id}" style="width:${hpPct}%;"></div></div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>
      `;

      this.multiUnitDomCache.clear();
      this.inspectorBodyEl.querySelectorAll<HTMLButtonElement>('[data-unit-id]').forEach((btn) => {
        const uid = Number(btn.dataset.unitId);
        if (!Number.isNaN(uid)) {
          const bar = btn.querySelector<HTMLElement>('[data-mini-hp]');
          const match = shown.find((u) => u.id === uid);
          this.multiUnitDomCache.set(uid, {
            bar,
            btn,
            lastHpInt: match ? Math.ceil(match.hp) : -1,
            lastMaxHpInt: match ? Math.ceil(match.maxHp) : -1,
          });
        }
        btn.addEventListener('click', (e) => {
          const uidClick = Number(btn.dataset.unitId);
          if (Number.isNaN(uidClick)) return;
          if (e.shiftKey) {
            const next = this.renderer.getSelectedIds().filter((id) => id !== uidClick);
            this.renderer.setSelection(next);
          } else {
            this.renderer.setSelection([uidClick]);
          }
          this.sound.play({ sound: 'ui_click' });
          this.refresh();
        });
      });
    } else {
      // Smoothly update mini HP bars & hover titles via cached refs only when HP changes
      for (const u of shown) {
        const cached = this.multiUnitDomCache.get(u.id);
        if (!cached) continue;
        const hpInt = Math.ceil(u.hp);
        const maxHpInt = Math.ceil(u.maxHp);
        if (hpInt === cached.lastHpInt && maxHpInt === cached.lastMaxHpInt) continue;
        cached.lastHpInt = hpInt;
        cached.lastMaxHpInt = maxHpInt;
        if (cached.bar) {
          const hpPct = Math.max(0, Math.min(100, (u.hp / Math.max(1, u.maxHp)) * 100));
          const hpCls = hpPct > 55 ? '' : hpPct > 25 ? ' is-mid' : ' is-low';
          cached.bar.style.width = `${hpPct}%`;
          cached.bar.className = `aoe-mini-hp-fill${hpCls}`;
        }
        cached.btn.title = `${UNITS[u.type].name} (${hpInt}/${maxHpInt} HP)`;
      }
    }
  }

  private renderResourceInspector(res: ResourceNodeEntity): void {
    const meta = RESOURCE_NODE_DATA[res.type];
    const amt = Math.ceil(res.amount);
    const maxAmt = Math.ceil(res.maxAmount);
    const pct = Math.max(0, Math.min(100, (amt / Math.max(1, maxAmt)) * 100));
    const sig = `RES|${res.id}|${res.ownerId}`;

    if (sig !== this.lastInspectorStructSig) {
      this.lastInspectorStructSig = sig;
      const owner = res.ownerId >= 0 ? this.engine.players[res.ownerId] : null;
      const ownerTag = owner ? owner.name : 'Gaia';
      const resIcon =
        res.resourceType === 'wood'
          ? SVG_ICONS.wood
          : res.resourceType === 'food'
            ? SVG_ICONS.food
            : res.resourceType === 'gold'
              ? SVG_ICONS.gold
              : res.resourceType === 'stone'
                ? SVG_ICONS.stone
                : SVG_ICONS.relic;

      this.inspectorBodyEl.innerHTML = `
        <div class="aoe-portrait-col">
          <div class="aoe-portrait-frame">
            <img class="aoe-portrait-img" src="${RESOURCE_SPRITE_MANIFEST[res.type].baseUrl}" alt="${meta.name}" />
          </div>
          <div class="aoe-hp-bar-wrap">
            <div class="aoe-hp-bar-fill" data-role="res-fill" style="width:${pct}%;background:linear-gradient(180deg,#d6a83a,#8a6214);"></div>
            <div class="aoe-hp-text" data-role="res-bar-text">${res.resourceType === 'relic' ? 'Relic' : `${amt} / ${maxAmt}`}</div>
          </div>
        </div>
        <div class="aoe-details-col">
          <div class="aoe-entity-head">
            <span class="aoe-entity-name">${meta.name}</span>
            <span class="aoe-owner-tag">${escapeHtml(ownerTag)}</span>
          </div>
          <div class="aoe-stats-grid">
            <div class="aoe-stat-row">
              <span class="aoe-ico">${resIcon}</span>
              <span>${capitalize(res.resourceType)}:</span>
              <span class="aoe-stat-val" data-role="res-val">${res.resourceType === 'relic' ? 'Garrison in Monastery for Gold' : `${amt} / ${maxAmt}`}</span>
            </div>
          </div>
          <div class="aoe-state-strip">
            <span class="aoe-pill-tag">${
              res.resourceType === 'relic'
                ? 'Order a Monk to collect this Relic'
                : 'Right-click with Villagers to gather'
            }</span>
          </div>
        </div>
      `;
    } else if (res.resourceType !== 'relic') {
      const fill = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="res-fill"]');
      const barTxt = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="res-bar-text"]');
      const valEl = this.inspectorBodyEl.querySelector<HTMLElement>('[data-role="res-val"]');
      if (fill) fill.style.width = `${pct}%`;
      if (barTxt) barTxt.textContent = `${amt} / ${maxAmt}`;
      if (valEl) valEl.textContent = `${amt} / ${maxAmt}`;
    }
  }

  // =========================================================================
  // Rich Floating AoE2 Tooltip
  // =========================================================================

  private lastTooltipHtml = '';
  private lastTooltipAnchor: HTMLElement | null = null;

  private renderTooltipContent(tt: TooltipData): boolean {
    const human = this.engine.players[this.engine.humanPlayerId];
    const costItems: string[] = [];

    if (tt.cost && human) {
      const entries: Array<{ key: keyof ResourceCost; label: string; icon: string }> = [
        { key: 'wood', label: 'Wood', icon: SVG_ICONS.wood },
        { key: 'food', label: 'Food', icon: SVG_ICONS.food },
        { key: 'gold', label: 'Gold', icon: SVG_ICONS.gold },
        { key: 'stone', label: 'Stone', icon: SVG_ICONS.stone },
      ];
      for (const e of entries) {
        const amt = tt.cost[e.key];
        if (!amt) continue;
        const short = human.resources[e.key] < amt;
        costItems.push(
          `<span class="aoe-tt-cost${short ? ' is-short' : ''}"><span class="aoe-ico">${e.icon}</span>${amt}</span>`,
        );
      }
    }

    const html = `
      <div class="aoe-tt-head">
        <span class="aoe-tt-title">${escapeHtml(tt.title)}</span>
        ${tt.hotkey ? `<span class="aoe-tt-hotkey">${escapeHtml(tt.hotkey)}</span>` : ''}
      </div>
      ${costItems.length > 0 ? `<div class="aoe-tt-costs">${costItems.join('')}</div>` : ''}
      <div class="aoe-tt-desc">${escapeHtml(tt.description)}</div>
      ${tt.stats && tt.stats.length > 0 ? `<div class="aoe-tt-stats">${tt.stats.map((s) => `<span>${escapeHtml(s)}</span>`).join('')}</div>` : ''}
      ${tt.requirement ? `<div class="aoe-tt-req">${escapeHtml(tt.requirement)}</div>` : ''}
    `;
    if (html === this.lastTooltipHtml) return false;
    this.lastTooltipHtml = html;
    this.tooltipEl.innerHTML = html;
    return true;
  }

  private positionTooltipAboveElement(anchor: HTMLElement): void {
    const rect = anchor.getBoundingClientRect();
    const ttRect = this.tooltipEl.getBoundingClientRect();
    const pad = 10;

    let left = rect.left;
    if (left + ttRect.width + pad > window.innerWidth) {
      left = window.innerWidth - ttRect.width - pad;
    }
    if (left < pad) left = pad;

    // Anchor cleanly above the command panel (and above any active Command Card toast)
    const panel = anchor.closest('.aoe-hud-panel') as HTMLElement | null;
    let anchorTop = panel ? Math.min(rect.top, panel.getBoundingClientRect().top) : rect.top;
    if (!this.cmdToastEl.classList.contains('aoe-hidden')) {
      const toastRect = this.cmdToastEl.getBoundingClientRect();
      if (left < toastRect.right + 6 && left + ttRect.width > toastRect.left - 6) {
        anchorTop = Math.min(anchorTop, toastRect.top);
      }
    }
    let top = anchorTop - ttRect.height - 10;
    if (top < pad) {
      top = rect.bottom + 10;
    }

    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }

  private hideTooltip(): void {
    this.tooltipEl.classList.add('aoe-hidden');
    this.lastTooltipHtml = '';
    this.lastTooltipAnchor = null;
  }

  private showCommandToast(message: string): void {
    if (!message) return;
    if (this.cmdToastTimer !== null) {
      window.clearTimeout(this.cmdToastTimer);
      this.cmdToastTimer = null;
    }
    this.cmdToastEl.innerHTML = `<span class="aoe-cmd-toast-icon" aria-hidden="true">⚠</span><span>${escapeHtml(message)}</span>`;
    this.cmdToastEl.classList.remove('aoe-hidden');
    if (this.cmdPanelEl) {
      const panelRect = this.cmdPanelEl.getBoundingClientRect();
      const cgOffset = this.cgBarEl.childElementCount > 0 ? 26 : 0;
      const bottomPx = Math.max(8, Math.round(window.innerHeight - panelRect.top + 8 + cgOffset));
      this.cmdToastEl.style.bottom = `${bottomPx}px`;
      this.cmdToastEl.style.width = `${Math.max(220, Math.round(panelRect.width - 12))}px`;
    }
    this.cmdToastEl.classList.remove('is-pop');
    void this.cmdToastEl.offsetWidth;
    this.cmdToastEl.classList.add('is-pop');
    this.cmdToastTimer = window.setTimeout(() => {
      this.cmdToastEl.classList.add('aoe-hidden');
      this.cmdToastEl.classList.remove('is-pop');
      this.cmdToastTimer = null;
    }, 2500);
  }

  private clearCommandToast(): void {
    if (this.cmdToastTimer !== null) {
      window.clearTimeout(this.cmdToastTimer);
      this.cmdToastTimer = null;
    }
    if (this.cmdToastEl) {
      this.cmdToastEl.classList.add('aoe-hidden');
      this.cmdToastEl.classList.remove('is-pop');
    }
  }

  // =========================================================================
  // Classic Age of Empires II Keyboard Hotkey Controller
  // =========================================================================

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.rootEl.classList.contains('aoe-hidden')) return;

    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
    ) {
      return;
    }

    // Escape always works (close 3D Showcase -> cancel mode -> close Tech Tree -> toggle Pause Menu)
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (this.showcaseModalEl) {
        this.closeShowcaseModal();
        this.sound.play({ sound: 'ui_click' });
        return;
      }
      if (this.renderer.getMode().kind !== 'normal') {
        this.renderer.cancelMode();
        this.sound.play({ sound: 'ui_click' });
        this.refresh();
        return;
      }
      if (this.callbacks.onEscapeModal()) {
        this.sound.play({ sound: 'ui_click' });
        return;
      }
      this.callbacks.onTogglePauseMenu();
      this.sound.play({ sound: 'ui_click' });
      return;
    }

    if (e.key === 'F10') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.callbacks.onTogglePauseMenu();
      this.sound.play({ sound: 'ui_click' });
      return;
    }

    // Block gameplay & renderer hotkeys while a modal (Tech Tree / Pause / Game Over) is open
    if (this.callbacks.isModalOpen()) {
      e.stopImmediatePropagation();
      return;
    }

    if (e.key === 'F3') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.callbacks.onTogglePause();
      this.sound.play({ sound: 'ui_click' });
      this.refresh();
      return;
    }

    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.stepGameSpeed(1);
      return;
    }

    if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.stepGameSpeed(-1);
      return;
    }

    // Control Groups: Ctrl+1..9 assign, 1..9 recall (double-tap centers!)
    if (/^[1-9]$/.test(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const groupNum = Number(e.key);
      if (e.ctrlKey || e.metaKey) {
        this.assignControlGroup(groupNum);
      } else {
        this.recallControlGroup(groupNum);
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.selectArmy();
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // Delete selected friendly units / buildings
    if (e.key === 'Delete') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.deleteSelectedOwnedEntities();
      return;
    }

    // Space: Center camera on selection
    if (e.key === ' ') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.centerOnCurrentSelection();
      return;
    }

    // . : Next Idle Villager
    if (e.key === '.') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.selectNextIdleVillager();
      return;
    }

    // , : Next Idle Military
    if (e.key === ',') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.selectNextIdleMilitary();
      return;
    }

    const upper = e.key.toUpperCase();

    // Rotate Gate orientation with R or Tab while placing a Gate (takes priority over build-card R hotkey)
    const activeMode = this.renderer.getMode();
    if (
      activeMode.kind === 'build' &&
      activeMode.buildingType === 'gate' &&
      (upper === 'R' || e.key === 'Tab')
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.renderer.rotateGatePlacement();
      this.refresh();
      return;
    }

    // J cycles through Poyraz Alp units. K cycles through Tokatçı units independently.
    if (upper === 'J' || upper === 'K') {
      if (this.selectNextCharacter(upper === 'J' ? 'poyraz' : 'tokatci')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }

    // H : Select & cycle Town Centers (double-tap centers camera)
    if (upper === 'H') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.selectNextTownCenter();
      return;
    }

    // M : Minimize / expand Minimap
    if (upper === 'M') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.minimap.toggleMinimized();
      this.sound.play({ sound: 'ui_click' });
      return;
    }

    // Villager Economic (B) / Military (V) Build Tab Switching
    const sel = this.resolveSelection();
    if (sel.ownedUnits.length > 0 && sel.ownedUnits.every((u) => u.type === 'villager')) {
      if (upper === 'B') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
        this.villagerTab = 'eco';
        this.sound.play({ sound: 'ui_click' });
        this.refresh();
        return;
      }
      if (upper === 'V') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
        const player = this.engine.players[this.engine.humanPlayerId];
        this.villagerTab = player?.civ === 'turkiye' ? 'civic' : 'mil';
        this.sound.play({ sound: 'ui_click' });
        this.refresh();
        return;
      }
      if (upper === 'N' && this.engine.players[this.engine.humanPlayerId]?.civ === 'turkiye') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.renderer.getMode().kind === 'build') this.renderer.cancelMode();
        this.villagerTab = 'mil';
        this.sound.play({ sound: 'ui_click' });
        this.refresh();
        return;
      }
    }

    // Contextual Command Card Grid Hotkeys (Q/W/E/R/T/A/S/D/F/G/Z/X/C/P/U)
    for (const spec of this.slotSpecs) {
      if (spec && spec.hotkey && spec.hotkey.toUpperCase() === upper) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (spec.disabled) {
          this.sound.play({ sound: 'error' });
          const reason = spec.tooltip.requirement ?? `${spec.label} is currently unavailable`;
          this.showCommandToast(reason);
        } else {
          spec.action();
          this.refresh();
        }
        return;
      }
    }

    // Allow [T] to mount/dismount Poyraz Alp units even inside a mixed military selection
    if (upper === 'T' && sel.ownedUnits.length > 0) {
      const selectedHeroes = sel.ownedUnits.filter((u) => isHero(u.type));
      if (selectedHeroes.length > 0) {
        const ids = this.heroMountTargetIds(selectedHeroes);
        if (ids.length > 0) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.engine.issueCommand({ type: 'hero_mount', playerId: this.engine.humanPlayerId, unitIds: ids });
          this.sound.play({ sound: 'ui_click' });
          this.refresh();
        }
      }
    }
  }

  private stepGameSpeed(dir: 1 | -1): void {
    const idx = SPEED_OPTIONS.findIndex((s) => Math.abs(s - this.engine.gameSpeed) < 0.05);
    const cur = idx >= 0 ? idx : 0;
    const next = Math.max(0, Math.min(SPEED_OPTIONS.length - 1, cur + dir));
    this.callbacks.onSetSpeed(SPEED_OPTIONS[next]);
    this.sound.play({ sound: 'ui_click' });
    this.refresh();
  }

  private assignControlGroup(groupNum: number): void {
    const owned = this.renderer.getSelectedIds().filter((id) => this.isOwnedAliveEntity(id));
    if (owned.length === 0) {
      this.controlGroups.delete(groupNum);
    } else {
      this.controlGroups.set(groupNum, [...owned]);
    }
    this.sound.play({ sound: 'ui_click' });
    this.updateControlGroupBar();
  }

  private recallControlGroup(groupNum: number): void {
    const ids = this.controlGroups.get(groupNum);
    if (!ids || ids.length === 0) return;
    const alive = ids.filter((id) => this.isOwnedAliveEntity(id));
    if (alive.length === 0) {
      this.controlGroups.delete(groupNum);
      this.updateControlGroupBar();
      return;
    }
    this.controlGroups.set(groupNum, alive);
    this.renderer.setSelection(alive);

    const now = performance.now();
    const isDoubleTap = this.lastGroupTapKey === groupNum && now - this.lastGroupTapTime < 450;
    this.lastGroupTapKey = groupNum;
    this.lastGroupTapTime = now;

    if (isDoubleTap) {
      this.centerOnEntityIds(alive);
    }
    this.sound.play({ sound: 'select_military' });
    this.refresh();
  }

  private selectNextCharacter(kind: 'poyraz' | 'tokatci'): boolean {
    const list = [...this.engine.units.values()].filter(
      (u) =>
        u.ownerId === this.engine.humanPlayerId &&
        u.garrisonedInId === null &&
        (kind === 'poyraz' ? isHero(u.type) : u.type === 'tokatci')
    );
    if (list.length === 0) return false;
    const currentSel = this.renderer.getSelectedIds();
    const curIdx = currentSel.length === 1 ? list.findIndex((u) => u.id === currentSel[0]) : -1;
    let nextIdx: number;
    if (curIdx >= 0) {
      nextIdx = (curIdx + 1) % list.length;
    } else {
      const stored = kind === 'poyraz' ? this.heroCycleIndex : this.tokatciCycleIndex;
      nextIdx = stored % list.length;
    }
    if (kind === 'poyraz') this.heroCycleIndex = (nextIdx + 1) % list.length;
    else this.tokatciCycleIndex = (nextIdx + 1) % list.length;
    const unit = list[nextIdx];
    this.renderer.setSelection([unit.id]);
    this.renderer.centerCameraOnTile(unit.x, unit.y);
    this.sound.play({ sound: 'select_military' });
    this.refresh();
    return true;
  }

  private selectNextTownCenter(): void {
    const humanId = this.engine.humanPlayerId;
    const tcs: BuildingEntity[] = [];
    for (const b of this.engine.buildings.values()) {
      if (b.ownerId === humanId && b.type === 'town_center' && b.hp > 0) {
        tcs.push(b);
      }
    }
    if (tcs.length === 0) return;

    const now = performance.now();
    const isDoubleTap = now - this.lastTcTapTime < 450;
    this.lastTcTapTime = now;

    const currentSel = this.renderer.getSelectedIds();
    const alreadyOnTc = currentSel.length === 1 && tcs.some((tc) => tc.id === currentSel[0]);

    if (alreadyOnTc && tcs.length > 1) {
      this.tcCycleIndex = (this.tcCycleIndex + 1) % tcs.length;
    } else if (this.tcCycleIndex >= tcs.length) {
      this.tcCycleIndex = 0;
    }

    const tc = tcs[this.tcCycleIndex];
    this.renderer.setSelection([tc.id]);
    if (isDoubleTap || tcs.length > 1) {
      this.renderer.centerCameraOnTile(tc.tileX + tc.size * 0.5, tc.tileY + tc.sizeY * 0.5);
    }
    this.sound.play({ sound: 'select_building' });
    this.refresh();
  }

  private selectNextIdleVillager(): void {
    const idle = this.engine.getIdleVillagers(this.engine.humanPlayerId);
    if (idle.length === 0) {
      this.sound.play({ sound: 'error' });
      return;
    }
    this.idleVilCycleIndex = this.idleVilCycleIndex % idle.length;
    const unit = idle[this.idleVilCycleIndex];
    this.idleVilCycleIndex = (this.idleVilCycleIndex + 1) % idle.length;

    this.renderer.setSelection([unit.id]);
    this.renderer.centerCameraOnTile(unit.x, unit.y);
    this.sound.play({ sound: 'select_villager' });
    this.refresh();
  }

  private selectNextIdleMilitary(): void {
    const idle = this.engine.getIdleMilitary(this.engine.humanPlayerId);
    if (idle.length === 0) {
      this.sound.play({ sound: 'error' });
      return;
    }
    this.idleMilCycleIndex = this.idleMilCycleIndex % idle.length;
    const unit = idle[this.idleMilCycleIndex];
    this.idleMilCycleIndex = (this.idleMilCycleIndex + 1) % idle.length;

    this.renderer.setSelection([unit.id]);
    this.renderer.centerCameraOnTile(unit.x, unit.y);
    this.sound.play({ sound: 'select_military' });
    this.refresh();
  }

  private army(): UnitEntity[] {
    const me = this.engine.humanPlayerId;
    return [...this.engine.units.values()].filter(u => u.ownerId === me && u.garrisonedInId === null && !u.exploring &&
      u.type !== 'villager' && UNITS[u.type].category !== 'trade');
  }

  private selectArmy(): void {
    const army = this.army();
    if (!army.length) {
      this.sound.play({ sound: 'error' });
      return;
    }
    this.renderer.setSelection(army.map(u => u.id));
    this.sound.play({ sound: 'select_military' });
    this.refresh();
  }

  private centerOnCurrentSelection(): void {
    const ids = this.renderer.getSelectedIds();
    if (ids.length > 0) {
      this.centerOnEntityIds(ids);
      return;
    }
    // Fallback to player's primary Town Center
    for (const b of this.engine.buildings.values()) {
      if (b.ownerId === this.engine.humanPlayerId && b.type === 'town_center' && b.hp > 0) {
        this.renderer.centerCameraOnTile(b.tileX + b.size * 0.5, b.tileY + b.sizeY * 0.5);
        return;
      }
    }
  }

  private centerOnEntityIds(ids: number[]): void {
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const id of ids) {
      const u = this.engine.units.get(id);
      if (u && u.hp > 0) {
        sumX += u.x;
        sumY += u.y;
        count++;
        continue;
      }
      const b = this.engine.buildings.get(id);
      if (b && b.hp > 0) {
        sumX += b.tileX + b.size * 0.5;
        sumY += b.tileY + b.sizeY * 0.5;
        count++;
        continue;
      }
      const r = this.engine.resources.get(id);
      if (r && !r.depleted) {
        sumX += r.x;
        sumY += r.y;
        count++;
      }
    }
    if (count > 0) {
      this.renderer.centerCameraOnTile(sumX / count, sumY / count);
    }
  }

  private deleteSelectedOwnedEntities(): void {
    const owned = this.renderer.getSelectedIds().filter((id) => this.isOwnedAliveEntity(id));
    if (owned.length === 0) return;
    this.engine.issueCommand({
      type: 'delete',
      playerId: this.engine.humanPlayerId,
      entityIds: owned,
    });
    this.renderer.setSelection([]);
    this.sound.play({ sound: 'ui_click' });
    this.refresh();
  }

  // =========================================================================
  // Entity & Asset Helpers
  // =========================================================================

  private isOwnedAliveEntity(id: number): boolean {
    const humanId = this.engine.humanPlayerId;
    const u = this.engine.units.get(id);
    if (u && u.ownerId === humanId && u.hp > 0) return true;
    const b = this.engine.buildings.get(id);
    if (b && b.ownerId === humanId && b.hp > 0) return true;
    return false;
  }

  private playerHasConstructedBuilding(playerId: number, type: BuildingTypeId): boolean {
    for (const b of this.engine.buildings.values()) {
      if (b.ownerId === playerId && b.type === type && b.constructed && b.hp > 0) {
        return true;
      }
    }
    return false;
  }

  private findNearestDamagedFriendlyBuilding(villagers: UnitEntity[]): BuildingEntity | null {
    if (villagers.length === 0) return null;
    const humanId = this.engine.humanPlayerId;
    const vx = villagers[0].x;
    const vy = villagers[0].y;
    let best: BuildingEntity | null = null;
    let bestDistSq = Infinity;
    for (const b of this.engine.buildings.values()) {
      if (b.ownerId !== humanId || b.hp <= 0) continue;
      if (b.constructed && b.hp >= b.maxHp - 0.5) continue;
      const cx = b.tileX + b.size * 0.5;
      const cy = b.tileY + b.sizeY * 0.5;
      const dSq = (cx - vx) ** 2 + (cy - vy) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = b;
      }
    }
    return best;
  }

  private getBuildingSprite(buildingType: BuildingTypeId, civ: CivId): string {
    const entry = BUILDING_SPRITE_MANIFEST[buildingType];
    const arch = CIVS[civ].architecture;
    return entry.archVariants?.[arch] ?? entry.baseUrl;
  }

  // =========================================================================
  // Close-Up 3D Character Showcase Modal (AoE IV Turntable Inspector)
  // =========================================================================

  private openShowcaseModal(unit: UnitEntity): void {
    this.closeShowcaseModal();
    const owner = this.engine.getUnitFactionPlayer(unit);
    const statOwnerId = unit.npc ? unit.npc.factionId : unit.ownerId;
    const teamNum = PLAYER_COLORS[owner?.colorIndex ?? 0]?.num ?? 0x2b6cb0;
    const armorTier = unit.npc ? 0 : getVisualArmorTier(owner, unit.type);
    const weaponTier = unit.npc ? 0 : getVisualWeaponTier(owner, unit.type);

    this.showcaseState = {
      unitType: unit.type,
      ownerTeam: unit.npc ? 0 : teamNum,
      civ: owner?.civ ?? 'britons',
      upgraded: armorTier >= 2 || weaponTier >= 2,
      anim: 'idle',
      angle: 0.25,
      autoRotate: true,
      phase: 0,
      lastTime: performance.now(),
      kills: unit.kills ?? 0,
      packed: unit.type === 'trebuchet' ? Boolean(unit.packed) : undefined,
      townsfolk: unit.npc?.style,
      zoom: 1,
      blow: 0,
    };

    const backdrop = document.createElement('div');
    backdrop.className = 'aoe-modal-backdrop aoe-showcase-backdrop';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        this.closeShowcaseModal();
        this.sound.play({ sound: 'ui_click' });
      }
    });

    const def = UNITS[unit.type];
    const stats = this.engine.getResolvedUnitStats(statOwnerId, unit.type);
    const vet = getVeterancyInfo(unit.kills);
    const abDef = getUnitAbilityDef(unit.type);

    backdrop.innerHTML = `
      <div class="aoe-modal aoe-wood-panel aoe-showcase-modal" role="dialog" aria-label="3D Character Showcase">
        <div class="aoe-modal-header">
          <h2 class="aoe-modal-title">3D Close-Up Showcase — ${escapeHtml(def.name)}</h2>
          <button type="button" class="aoe-btn" data-role="close-showcase" title="Close (Esc)">✕</button>
        </div>
        <div class="aoe-showcase-body">
          <div class="aoe-showcase-stage-col">
            <div class="aoe-showcase-canvas-wrap">
              <canvas width="360" height="360" class="aoe-showcase-canvas" title="Drag horizontally to rotate 360° • Double-click to reset"></canvas>
              <button type="button" class="aoe-showcase-autorotate is-active" data-role="toggle-spin" title="Toggle 360° Auto-Rotate">⟳ Auto-Rotate</button>
              <div class="aoe-showcase-drag-hint">Drag to rotate · Wheel to zoom</div>
            </div>
            <div class="aoe-showcase-anim-row">
              <button type="button" class="aoe-showcase-pill is-active" data-anim="idle">Idle</button>
              <button type="button" class="aoe-showcase-pill" data-anim="walk">March</button>
              <button type="button" class="aoe-showcase-pill" data-anim="attack">${unit.type === 'tokatci' ? 'Slap' : 'Attack'}</button>
              ${unit.type === 'tokatci' ? '' : '<button type="button" class="aoe-showcase-pill" data-anim="ability">Tactic</button>'}
              <button type="button" class="aoe-showcase-pill" data-anim="die">Fall</button>
            </div>
          </div>
          <div class="aoe-showcase-info-col">
            <div class="aoe-showcase-toggle-group">
              <div class="aoe-showcase-label">Civilization Culture</div>
              <div class="aoe-showcase-seg">
                <button type="button" class="aoe-showcase-seg-btn${this.showcaseState.civ === 'turkiye' ? ' is-active' : ''}" data-civ="turkiye">Türkiye</button>
                <button type="button" class="aoe-showcase-seg-btn${this.showcaseState.civ === 'britons' ? ' is-active' : ''}" data-civ="britons">Britons</button>
                <button type="button" class="aoe-showcase-seg-btn${this.showcaseState.civ === 'saracens' ? ' is-active' : ''}" data-civ="saracens">Saracens</button>
              </div>
            </div>
            <div class="aoe-showcase-toggle-group">
              <div class="aoe-showcase-label">Blacksmith Gear Tier</div>
              <div class="aoe-showcase-seg">
                <button type="button" class="aoe-showcase-seg-btn${!this.showcaseState.upgraded ? ' is-active' : ''}" data-tier="base">Base</button>
                <button type="button" class="aoe-showcase-seg-btn${this.showcaseState.upgraded ? ' is-active' : ''}" data-tier="upgraded">Upgraded</button>
              </div>
            </div>
            <div class="aoe-showcase-card">
              <div class="aoe-showcase-card-title">${escapeHtml(def.name)} <span class="aoe-showcase-role">${escapeHtml(capitalize(def.category))}</span></div>
              <p class="aoe-showcase-desc">${escapeHtml(def.description)}</p>
              <div class="aoe-showcase-stats">
                <div><span>HP</span><strong>${Math.ceil(stats.hp)}</strong></div>
                <div><span>Attack</span><strong>${stats.attack} (${capitalize(stats.attackType)})</strong></div>
                <div><span>Armor</span><strong>${stats.meleeArmor} / ${stats.pierceArmor}</strong></div>
                <div><span>Speed</span><strong>${stats.speed.toFixed(2)}</strong></div>
                ${stats.range > 1.2 ? `<div><span>Range</span><strong>${stats.range}</strong></div>` : ''}
                ${vet.rank > 0 ? `<div><span>Rank</span><strong class="is-gold">${vet.stars} ${vet.label} (${this.showcaseState.kills})</strong></div>` : ''}
              </div>
              ${
                abDef
                  ? `<div class="aoe-showcase-ability">
                      <div class="aoe-showcase-ability-head"><span>${escapeHtml(abDef.name)}</span><span class="aoe-kbd">${escapeHtml(abDef.hotkey)}</span></div>
                      <div class="aoe-showcase-ability-desc">${escapeHtml(abDef.description)}</div>
                      <div class="aoe-showcase-ability-meta">Duration: ${abDef.durationSec}s · Cooldown: ${abDef.cooldownSec}s</div>
                    </div>`
                  : ''
              }
            </div>
          </div>
        </div>
      </div>
    `;

    this.rootEl.appendChild(backdrop);
    this.showcaseModalEl = backdrop;

    const canvas = backdrop.querySelector<HTMLCanvasElement>('.aoe-showcase-canvas')!;
    let dragging = false;
    let lastX = 0;
    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      canvas.setPointerCapture(e.pointerId);
      if (this.showcaseState) this.showcaseState.autoRotate = false;
      const spinBtn = backdrop.querySelector<HTMLButtonElement>('[data-role="toggle-spin"]');
      spinBtn?.classList.remove('is-active');
      e.stopPropagation();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging || !this.showcaseState) return;
      this.showcaseState.angle += (e.clientX - lastX) * 0.016;
      lastX = e.clientX;
    });
    canvas.addEventListener('pointerup', () => {
      dragging = false;
    });
    canvas.addEventListener('pointercancel', () => {
      dragging = false;
    });
    canvas.addEventListener('dblclick', () => {
      if (!this.showcaseState) return;
      this.showcaseState.angle = 0.25;
      this.showcaseState.zoom = 1;
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.showcaseState) this.showcaseState.zoom = Math.max(1, Math.min(4.2, this.showcaseState.zoom * Math.exp(-e.deltaY * 0.0014)));
    }, { passive: false });

    backdrop.querySelector<HTMLButtonElement>('[data-role="close-showcase"]')?.addEventListener('click', () => {
      this.closeShowcaseModal();
      this.sound.play({ sound: 'ui_click' });
    });

    const spinBtn = backdrop.querySelector<HTMLButtonElement>('[data-role="toggle-spin"]');
    spinBtn?.addEventListener('click', () => {
      if (!this.showcaseState) return;
      this.showcaseState.autoRotate = !this.showcaseState.autoRotate;
      spinBtn.classList.toggle('is-active', this.showcaseState.autoRotate);
      this.sound.play({ sound: 'ui_click' });
    });

    backdrop.querySelectorAll<HTMLButtonElement>('[data-anim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.showcaseState) return;
        const anim = btn.dataset.anim as 'idle' | 'walk' | 'attack' | 'ability' | 'die';
        this.showcaseState.anim = anim;
        this.showcaseState.phase = 0;
        backdrop.querySelectorAll<HTMLButtonElement>('[data-anim]').forEach((b) =>
          b.classList.toggle('is-active', b === btn)
        );
        const slap = this.showcaseState.unitType === 'tokatci' && anim === 'attack';
        this.sound.play({ sound: slap ? 'slap_voice' : 'ui_click' });
      });
    });

    backdrop.querySelectorAll<HTMLButtonElement>('[data-civ]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.showcaseState) return;
        this.showcaseState.civ = btn.dataset.civ as CivId;
        backdrop.querySelectorAll<HTMLButtonElement>('[data-civ]').forEach((b) =>
          b.classList.toggle('is-active', b === btn)
        );
        this.sound.play({ sound: 'ui_click' });
      });
    });

    backdrop.querySelectorAll<HTMLButtonElement>('[data-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.showcaseState) return;
        this.showcaseState.upgraded = btn.dataset.tier === 'upgraded';
        backdrop.querySelectorAll<HTMLButtonElement>('[data-tier]').forEach((b) =>
          b.classList.toggle('is-active', b === btn)
        );
        this.sound.play({ sound: 'ui_click' });
      });
    });

    let lastDrawMs = 0;
    const tickShowcase = () => {
      if (!this.showcaseModalEl || !this.showcaseState) return;
      const st = this.showcaseState;
      const now = performance.now();
      if (now - lastDrawMs < 33) {
        this.showcaseRaf = requestAnimationFrame(tickShowcase);
        return;
      }
      lastDrawMs = now;
      const dt = Math.min(0.08, Math.max(0, (now - st.lastTime) / 1000));
      st.lastTime = now;

      if (st.autoRotate) st.angle += dt * 0.55;
      const cycleSpeed =
        st.anim === 'idle'
          ? 0.2
          : st.anim === 'walk'
            ? 0.95
            : st.anim === 'die'
              ? 0.55
              : st.unitType === 'tokatci'
                ? 1 / (SLAP_CYCLE * SIM_DT)
                : st.anim === 'ability' && isHero(st.unitType)
                  ? 0.6
                  : 0.78;
      const next = st.phase + dt * cycleSpeed;
      if (st.unitType === 'tokatci' && st.anim === 'attack') {
        const contact = SLAP_HIT / SLAP_CYCLE;
        if (st.phase < contact && next >= contact) this.sound.play({ sound: 'slap', volume: 0.96 });
        if (next >= 1) this.sound.play({ sound: 'slap_voice' });
      }
      // Each blow lands at .36, and that is where the next of the hero's three begins.
      if (st.phase < 0.36 && next >= 0.36) st.blow++;
      st.phase = st.anim === 'die' ? Math.min(1, next % 1.35) : next % 1;

      // His tactic is the leap itself, and nobody leaps sitting down.
      const kick = isHero(st.unitType) && st.anim === 'ability';
      const mounted = !kick && UNIT_SPRITE_MANIFEST[st.unitType].proceduralStyle === 'cavalry';
      const siege = mobileEngine(st.unitType);
      const tactic: ActorPose['tactic'] =
        st.anim === 'ability' && !kick
          ? mounted
            ? 'charge'
            : /spear|pike|halberd/.test(st.unitType)
              ? 'brace'
              : /two_handed/.test(st.unitType)
                ? 'cleave'
                : /archer|longbow|crossbow|skirmisher|hand_cannon/.test(st.unitType)
                  ? 'volley'
                  : 'shield_wall'
          : undefined;

      const pose: ActorPose = {
        type: kick ? HERO_FOOT : st.unitType,
        state: kick ? 'leap' : st.anim === 'ability' ? 'attack' : st.anim,
        leap: kick ? 'kick' : undefined,
        combo: isHero(st.unitType) ? st.blow % 3 : undefined,
        facing: st.angle,
        phase: Math.min(1, st.phase),
        team: st.ownerTeam,
        job: null,
        cargo: null,
        variant: 0,
        packed: st.packed,
        civ: st.civ,
        townsfolk: st.townsfolk,
        armorTier: st.townsfolk !== undefined ? 0 : st.upgraded ? 2 : 0,
        weaponTier: st.townsfolk !== undefined ? 0 : st.upgraded ? 2 : 0,
        veterancy: st.townsfolk !== undefined ? 0 : Math.min(3, getVeterancyInfo(st.kills).rank),
        tactic,
      };
      renderShowcaseFrame(canvas, pose, mounted, siege, st.zoom);
      this.showcaseRaf = requestAnimationFrame(tickShowcase);
    };

    this.showcaseRaf = requestAnimationFrame(tickShowcase);
  }

  private closeShowcaseModal(): void {
    if (this.showcaseRaf !== null) {
      cancelAnimationFrame(this.showcaseRaf);
      this.showcaseRaf = null;
    }
    if (this.showcaseModalEl) {
      this.showcaseModalEl.remove();
      this.showcaseModalEl = null;
    }
    this.showcaseState = null;
  }

  private getQueueItemIconHtml(kind: 'unit' | 'tech', id: string, civ: CivId): string {
    if (kind === 'unit') {
      const url = UNIT_SPRITE_MANIFEST[id as UnitTypeId]?.baseUrl;
      return url ? `<img src="${url}" alt="" />` : '';
    }
    const tDef = TECHS[id as TechId];
    if (tDef?.upgradesUnitTo) {
      return `<img src="${UNIT_SPRITE_MANIFEST[tDef.upgradesUnitTo].baseUrl}" alt="" />`;
    }
    if (tDef?.upgradesBuildingTo) {
      return `<img src="${this.getBuildingSprite(tDef.upgradesBuildingTo, civ)}" alt="" />`;
    }
    if (id === 'bombard_tower_tech') {
      return `<img src="${this.getBuildingSprite('bombard_tower', civ)}" alt="" />`;
    }
    return getTechGlyphSvg(id as TechId);
  }
}

// =========================================================================
// Crisp Medieval Inline SVG Icon Library
// =========================================================================

const SVG_ICONS = {
  wood: `<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="13" width="18" height="5" rx="2.5" fill="#9c6230" stroke="#532d11" stroke-width="1.3"/><rect x="5" y="7" width="14" height="5" rx="2.5" fill="#b7773f" stroke="#532d11" stroke-width="1.3"/><circle cx="18.5" cy="15.5" r="1.5" fill="#e6be8a"/><circle cx="16.5" cy="9.5" r="1.4" fill="#e6be8a"/></svg>`,
  food: `<svg viewBox="0 0 24 24" fill="none"><path d="M5 17c0-6 5-11 11-11 2 0 3 1.5 3 3.5 0 5.5-5 10.5-11 10.5-2 0-3-1-3-3z" fill="#c9463b" stroke="#661c15" stroke-width="1.3"/><circle cx="14.5" cy="9.5" r="2.2" fill="#f7e3c6"/><path d="M5 19l-2 2" stroke="#f5e6c8" stroke-width="2" stroke-linecap="round"/></svg>`,
  gold: `<svg viewBox="0 0 24 24" fill="none"><ellipse cx="12" cy="17" rx="7" ry="3.2" fill="#b88418" stroke="#614209" stroke-width="1.2"/><ellipse cx="12" cy="13" rx="7" ry="3.2" fill="#dfb034" stroke="#6d4c0c" stroke-width="1.2"/><ellipse cx="12" cy="9" rx="7" ry="3.2" fill="#f8d766" stroke="#855e13" stroke-width="1.2"/></svg>`,
  stone: `<svg viewBox="0 0 24 24" fill="none"><polygon points="4,17 7,8 14,5 20,10 19,18 11,20" fill="#9ca3af" stroke="#374151" stroke-width="1.4"/><polygon points="7,8 14,5 15,12 9,14" fill="#d1d5db"/><polygon points="15,12 20,10 19,18 11,20" fill="#6b7280"/></svg>`,
  pop: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 12l8-7 8 7v8H4v-8z" fill="#c8a24b" stroke="#5b4011" stroke-width="1.3"/><rect x="10" y="13" width="4" height="7" fill="#3a2817"/></svg>`,
  idleVillager: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="7.5" r="3.5" fill="#f6e2a1" stroke="#6e4f16" stroke-width="1.3"/><path d="M5 20c0-3.8 3.1-6.5 7-6.5s7 2.7 7 6.5" fill="#d9a94e" stroke="#6e4f16" stroke-width="1.3"/><path d="M18 4l1.5 4M15.5 5.5l4 1" stroke="#fde047" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  relic: `<svg viewBox="0 0 24 24" fill="none"><path d="M7 18h10l-1-9H8l-1 9z" fill="#f8d66d" stroke="#7a5410" stroke-width="1.3"/><path d="M9 9l3-5 3 5" fill="#fff7d6" stroke="#7a5410" stroke-width="1.3"/><rect x="5" y="18" width="14" height="2.5" rx="1" fill="#c49123"/></svg>`,
  techTree: `<svg viewBox="0 0 24 24" fill="none"><rect x="9" y="3" width="6" height="4" rx="1" fill="#f6e2a1"/><rect x="3" y="16" width="6" height="4" rx="1" fill="#e5c15d"/><rect x="15" y="16" width="6" height="4" rx="1" fill="#e5c15d"/><path d="M12 7v5M6 16v-4h12v4" stroke="#f6e2a1" stroke-width="1.7"/></svg>`,
  soundOn: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9h4l5-4v14l-5-4H4V9z" fill="#f6e2a1"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" stroke="#f6e2a1" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  soundOff: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9h4l5-4v14l-5-4H4V9z" fill="#9ca3af"/><path d="M16 9l5 6M21 9l-5 6" stroke="#ef4444" stroke-width="2" stroke-linecap="round"/></svg>`,
  music: `<svg viewBox="0 0 24 24" fill="none"><path d="M9 18V6l11-2v12" stroke="#f6e2a1" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.5" fill="#f6e2a1"/><circle cx="17.5" cy="16" r="2.5" fill="#f6e2a1"/></svg>`,
  attack: `<svg viewBox="0 0 24 24" fill="none"><path d="M19 4l1 1-9.5 9.5-2.5.8.8-2.5L19 4z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.1"/><path d="M6.5 14.5l3 3M4 20l3.5-3.5" stroke="#e5c15d" stroke-width="2" stroke-linecap="round"/></svg>`,
  armor: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" fill="#94a3b8" stroke="#e2e8f0" stroke-width="1.3"/></svg>`,
  range: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7" stroke="#f6e2a1" stroke-width="1.5"/><circle cx="12" cy="12" r="2.2" fill="#ef4444"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4" stroke="#f6e2a1" stroke-width="1.5"/></svg>`,
  speed: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 17l5-5 4 2 7-8" stroke="#86efac" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 6h4v4" stroke="#86efac" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  attackMove: `<svg viewBox="0 0 24 24" fill="none"><path d="M5 19L19 5M19 5h-6M19 5v6" stroke="#f87171" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 7l5 5" stroke="#e5c15d" stroke-width="2" stroke-linecap="round"/></svg>`,
  attackGround: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="13" r="6.5" stroke="#f87171" stroke-width="1.8" stroke-dasharray="3 2"/><circle cx="12" cy="13" r="2.4" fill="#fb923c" stroke="#fef08a" stroke-width="1.1"/><path d="M12 3.5v4M12 18.5v3M2.5 13h4M17.5 13h4" stroke="#f6e2a1" stroke-width="1.7" stroke-linecap="round"/><path d="M5 5.5c2.2-1.8 4.8-1.4 6.4 1.2" stroke="#fde047" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  patrol: `<svg viewBox="0 0 24 24" fill="none"><path d="M5 8h13l-3-3M19 16H6l3 3" stroke="#93c5fd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  stop: `<svg viewBox="0 0 24 24" fill="none"><polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" fill="#b91c1c" stroke="#fca5a5" stroke-width="1.4"/><rect x="8.5" y="8.5" width="7" height="7" rx="1" fill="#fff"/></svg>`,
  garrison: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 20V8l4-3h8l4 3v12H4z" fill="#78716c" stroke="#e7e5e4" stroke-width="1.3"/><path d="M12 18v-7M9 14l3-3 3 3" stroke="#f6e2a1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  ungarrison: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 18V7l4-3h8l4 3v11H4z" fill="#78716c" stroke="#e7e5e4" stroke-width="1.3"/><path d="M12 10v9M9 16l3 3 3-3" stroke="#86efac" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  rally: `<svg viewBox="0 0 24 24" fill="none"><path d="M6 20V4" stroke="#f6e2a1" stroke-width="2.2" stroke-linecap="round"/><path d="M6 5l12 3.5L6 13V5z" fill="#eab308" stroke="#fef08a" stroke-width="1.1"/></svg>`,
  townBell: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 4a5.5 5.5 0 00-5.5 5.5V14L4 17h16l-2.5-3V9.5A5.5 5.5 0 0012 4z" fill="#e5c15d" stroke="#fff3c4" stroke-width="1.3"/><circle cx="12" cy="19.5" r="2" fill="#f6e2a1"/></svg>`,
  repair: `<svg viewBox="0 0 24 24" fill="none"><path d="M6 19l9-9" stroke="#b47b3e" stroke-width="2.6" stroke-linecap="round"/><path d="M13 5l6 6-2.5 2.5-6-6L13 5z" fill="#cbd5e1" stroke="#475569" stroke-width="1.2"/></svg>`,
  ecoTab: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 12l8-7 8 7v8H4v-8z" fill="#c8963e" stroke="#f6e2a1" stroke-width="1.4"/><rect x="10" y="14" width="4" height="6" fill="#2b1e10"/></svg>`,
  militaryTab: `<svg viewBox="0 0 24 24" fill="none"><path d="M5 19L18 6M19 19L6 6" stroke="#e2e8f0" stroke-width="2.2" stroke-linecap="round"/><path d="M16 4l4 4M8 4L4 8" stroke="#e5c15d" stroke-width="2" stroke-linecap="round"/></svg>`,
  trebPack: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 19h16M7 19l5-12 5 12M6 10l12-4" stroke="#e5c15d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="18" cy="6" r="2.2" fill="#cbd5e1"/></svg>`,
  stanceAggressive: `<svg viewBox="0 0 24 24" fill="none"><path d="M5 19L19 5M14 5h5v5" stroke="#ef4444" stroke-width="2.3" stroke-linecap="round"/><path d="M5 5l14 14" stroke="#fca5a5" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  stanceDefensive: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" fill="#2563eb" stroke="#bfdbfe" stroke-width="1.4"/></svg>`,
  stanceStand: `<svg viewBox="0 0 24 24" fill="none"><rect x="6" y="4" width="12" height="16" rx="2" fill="#d97706" stroke="#fde68a" stroke-width="1.4"/><path d="M9 12h6" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  stanceNoAttack: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" stroke="#94a3b8" stroke-width="2"/><path d="M6.5 17.5l11-11" stroke="#f87171" stroke-width="2"/></svg>`,
  formLine: `<svg viewBox="0 0 24 24" fill="none"><circle cx="5" cy="9" r="2" fill="#f6e2a1"/><circle cx="10" cy="9" r="2" fill="#f6e2a1"/><circle cx="15" cy="9" r="2" fill="#f6e2a1"/><circle cx="20" cy="9" r="2" fill="#f6e2a1"/><circle cx="5" cy="15" r="2" fill="#c8a24b"/><circle cx="10" cy="15" r="2" fill="#c8a24b"/><circle cx="15" cy="15" r="2" fill="#c8a24b"/><circle cx="20" cy="15" r="2" fill="#c8a24b"/></svg>`,
  formBox: `<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="5" width="14" height="14" stroke="#f6e2a1" stroke-width="2"/><circle cx="12" cy="12" r="2.5" fill="#60a5fa"/></svg>`,
  formStaggered: `<svg viewBox="0 0 24 24" fill="none"><circle cx="5" cy="7" r="2" fill="#f6e2a1"/><circle cx="13" cy="7" r="2" fill="#f6e2a1"/><circle cx="9" cy="12" r="2" fill="#f6e2a1"/><circle cx="18" cy="12" r="2" fill="#f6e2a1"/><circle cx="5" cy="17" r="2" fill="#f6e2a1"/><circle cx="14" cy="17" r="2" fill="#f6e2a1"/></svg>`,
  formFlank: `<svg viewBox="0 0 24 24" fill="none"><circle cx="5" cy="8" r="2" fill="#f6e2a1"/><circle cx="8" cy="12" r="2" fill="#f6e2a1"/><circle cx="5" cy="16" r="2" fill="#f6e2a1"/><circle cx="19" cy="8" r="2" fill="#f6e2a1"/><circle cx="16" cy="12" r="2" fill="#f6e2a1"/><circle cx="19" cy="16" r="2" fill="#f6e2a1"/></svg>`,
  autoReseed: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3" stroke="#86efac" stroke-width="2" stroke-linecap="round"/><path d="M18 3v4h-4M6 21v-4h4" stroke="#86efac" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  lockClosed: `<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="10" width="14" height="10" rx="2" fill="#c8a24b" stroke="#fff3c4" stroke-width="1.3"/><path d="M8 10V7a4 4 0 018 0v3" stroke="#fff3c4" stroke-width="2"/></svg>`,
  lockOpen: `<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="10" width="14" height="10" rx="2" fill="#78716c" stroke="#e7e5e4" stroke-width="1.3"/><path d="M8 10V7a4 4 0 017.5-1.8" stroke="#e7e5e4" stroke-width="2" stroke-linecap="round"/></svg>`,
  skull: `<svg viewBox="0 0 24 24" fill="none"><path d="M6 10a6 6 0 1112 0c0 2.5-1.2 4-2 4.8V18H8v-3.2C7.2 14 6 12.5 6 10z" fill="#fca5a5" stroke="#7f1d1d" stroke-width="1.3"/><circle cx="9.5" cy="10.5" r="1.4" fill="#450a0a"/><circle cx="14.5" cy="10.5" r="1.4" fill="#450a0a"/><path d="M10 18v-2M12 18v-2M14 18v-2" stroke="#7f1d1d" stroke-width="1.3"/></svg>`,
  inspect3d: `<svg viewBox="0 0 24 24" fill="none"><circle cx="10.5" cy="10.5" r="5.5" stroke="#ffe8a3" stroke-width="2"/><path d="M15 15l4.5 4.5" stroke="#ffe8a3" stroke-width="2.2" stroke-linecap="round"/><path d="M8.5 10.5h4M10.5 8.5v4" stroke="#ffe8a3" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  abilityShieldWall: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l8 3v6.5c0 4.6-3.3 7.6-8 9.2-4.7-1.6-8-4.6-8-9.2V6l8-3z" fill="#2563eb" stroke="#e0f2fe" stroke-width="1.6"/><path d="M12 6.5v11.5M7.5 11.5h9" stroke="#fef08a" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  abilityCleave: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 16c4-9 12-10 16-4-3 1-7 2-11 7" stroke="#fde047" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 19l8-8" stroke="#e2e8f0" stroke-width="2" stroke-linecap="round"/></svg>`,
  abilityBrace: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 20L19 5M15 5h4v4M9 20l10-10" stroke="#93c5fd" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 13l7 7" stroke="#f5c842" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  abilityVolley: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 18c4-9 9-12 15-10" stroke="#fde047" stroke-width="2" stroke-linecap="round"/><path d="M4 13c5-6 10-7 15-4" stroke="#f8fafc" stroke-width="1.8" stroke-linecap="round"/><path d="M16 5l3 3-3 2" stroke="#fde047" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  abilitySpur: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 17l7-9 4 4 5-7" stroke="#fde047" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 5h5v5" stroke="#fb923c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  abilityHustle: `<svg viewBox="0 0 24 24" fill="none"><path d="M5 16h9M7 11h11M10 6h9" stroke="#86efac" stroke-width="2.2" stroke-linecap="round"/><path d="M16 8l3 3-3 3" stroke="#fde047" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  abilityKick: `<svg viewBox="0 0 24 24" fill="none"><circle cx="7" cy="6.2" r="2.3" fill="#f3c79b" stroke="#3a2412" stroke-width=".9"/><path d="M7.6 9.2l3.6 4.4 8.8-1.2M11 13.4l8.4 1.6M7.6 9.6L4 13" stroke="#ffe08a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M2 17.5h5M3.5 20.5h7" stroke="#8fd8ff" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  heroDown: `<svg viewBox="0 0 24 24" fill="none"><path d="M3 19v-5c2-3 6-3.4 9-3l4-4 4 2-2 3 .5 7M7 19v-4M14.5 19v-4" stroke="#e2a95a" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 2v5M6.6 5L9 7.6 11.4 5" stroke="#fff0c2" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  heroUp: `<svg viewBox="0 0 24 24" fill="none"><path d="M3 19v-5c2-3 6-3.4 9-3l4-4 4 2-2 3 .5 7M7 19v-4M14.5 19v-4" stroke="#e2a95a" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 8V3M6.6 5.2L9 2.6l2.4 2.6" stroke="#9ff0c4" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  heroVoice: `<svg viewBox="0 0 24 24" fill="none"><path d="M3 10v4h3.4L12 18.4V5.6L6.4 10z" fill="#ffdc82" stroke="#4b3310" stroke-width="1.1" stroke-linejoin="round"/><path d="M15 9.2c1.6 1.5 1.6 4.1 0 5.6M17.8 6.6c3.2 3 3.2 7.8 0 10.8" stroke="#95eaff" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  abilityChant: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4" fill="#ffe680" stroke="#fff7d6" stroke-width="1.4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" stroke="#e9d5ff" stroke-width="1.7" stroke-linecap="round"/></svg>`,
};

function formatResourceShortfall(cost: ResourceCost, resources: ResourceBag): string {
  const missing: string[] = [];
  if (cost.food && resources.food < cost.food) missing.push(`${cost.food} Food`);
  if (cost.wood && resources.wood < cost.wood) missing.push(`${cost.wood} Wood`);
  if (cost.gold && resources.gold < cost.gold) missing.push(`${cost.gold} Gold`);
  if (cost.stone && resources.stone < cost.stone) missing.push(`${cost.stone} Stone`);
  return missing.join(', ');
}

function capitalize(str: string): string {
  return str.length > 0 ? str[0].toUpperCase() + str.slice(1) : str;
}

function formatStance(stance: UnitStance): string {
  switch (stance) {
    case 'aggressive':
      return 'Aggressive';
    case 'defensive':
      return 'Defensive';
    case 'stand_ground':
      return 'Stand Ground';
    case 'no_attack':
      return 'No Attack';
  }
}

function formatOrderState(orderType: UnitEntity['order']['type']): string {
  switch (orderType) {
    case 'idle':
      return 'Idle';
    case 'move':
      return 'Moving';
    case 'attack_move':
      return 'Attack-Moving';
    case 'attack_unit':
    case 'attack_building':
      return 'Attacking';
    case 'attack_ground':
      return 'Bombarding';
    case 'gather':
      return 'Gathering';
    case 'return_resource':
      return 'Returning Resources';
    case 'build':
      return 'Constructing';
    case 'repair':
      return 'Repairing';
    case 'garrison':
      return 'Garrisoning';
    case 'visit':
      return 'Yolda';
    case 'heal':
      return 'Healing';
    case 'convert':
      return 'Converting';
    case 'pickup_relic':
    case 'deposit_relic':
      return 'Carrying Relic';
    case 'patrol':
      return 'Patrolling';
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
