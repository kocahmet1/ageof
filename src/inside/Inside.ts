// The close-up 3D view: seamlessly spans the continuous 3D Anatolian city streets (FPS / 3rd-person)
// and every enterable interior room & yard, with WASD/Arrow movement, mouse look, wheel zoom,
// and direct FPS soldier aiming & combat.
import type { IGameEngine } from '../core/contracts';
import type { UnitEntity } from '../core/types';
import type { PlaceKind, TownPlace } from '../town/Places';
import { METRES_PER_TILE } from '../town/Town';
import type { DaylightMode } from '../sim/DayCycle';
import { Stage, type Light } from './Stage';
import { Wardrobe } from './People';
import { Place, Props, type Seat, type Stand } from './Place';
import { Actor, Live } from './Live';
import { familyOf, indoors, workerPerson } from './Folk';
import { lifeHour } from './Clock';
import { CHILD_WELCOME, ELDER_WELCOME, GUEST_WELCOME, WELCOME } from './Talk';
import { Television } from './Tv';
import { Murmur } from './Murmur';
import { clamp, cross, dice, lerp, norm, smooth, sub, turn, type V3 } from './math';
import type { Act, Moment2 } from './Scenes';
import { pick as choose } from './Folk';
import { TownStage, computeTownAtmosphere } from './TownStage';
import { CityLive, districtName, type NearbyCityPerson } from './CityLive';
import { buildingCityAnchor, tileToCity, type CityDoor } from './cityMath';
import { buildViewmodelTransform, type CombatMeshId } from './CombatRenderer';

import { graphics } from '../render/GraphicsSettings';
import { Street } from './Street';
import { WalkCamera, walkStep } from './Walk';

export interface Sky { hour: number; night: number }
export interface ClosedLocation {
  tileX: number;
  tileY: number;
  unitId: number | null;
  fromZoomOut?: boolean;
}
export interface InsideHooks {
  /** The worker has walked out of an interior door. */
  onLeft(unitId: number): void;
  /** The worker stepped into a building door from the 3D city street. */
  onEntered?(place: TownPlace, unitId: number): void;
  /** Back to the RTS map; reports where the player/worker ended up. */
  onClosed(at?: ClosedLocation): void;
  daylight(): DaylightMode;
  volume(): number;
}
type Target =
  | {
      kind: 'person';
      a: Actor;
      at: V3;
      label: string;
      unitId?: number;
      friendlyVillager?: boolean;
      friendlyControllable?: boolean;
      hostile?: boolean;
    }
  | { kind: 'seat'; s: Seat; at: V3; label: string }
  | { kind: 'stand'; s: Stand; at: V3; label: string }
  | { kind: 'floor'; at: V3; label: string }
  | { kind: 'door'; at: V3; label: string; cityDoor?: CityDoor };

interface AimHit {
  x: number;
  y: number;
  z: number;
  dist: number;
  targetId: number | null;
  targetKind: 'unit' | 'building' | 'ground';
  label: string;
  hp: number;
  maxHp: number;
  isHostile: boolean;
}

const BASE = './assets/inside';
const WALLS: V3[] = [[1, 1, 1], [0.9, 0.99, 0.93], [1.02, 0.93, 0.84], [0.88, 0.94, 1.03], [1.02, 0.9, 0.86], [0.97, 0.97, 0.88]];
const CLOTHS: V3[] = [[1, 1, 1], [0.55, 0.72, 0.8], [0.95, 0.62, 0.5], [0.6, 0.72, 0.5], [0.78, 0.6, 0.72], [0.9, 0.78, 0.5]];
const DRAPES: V3[] = [[1, 1, 1], [0.5, 1.3, 1.35], [1.5, 1.45, 1.2], [0.75, 1.5, 0.9], [1.25, 0.9, 1.6]];
const DOOR_ICON: Record<PlaceKind, string> = {
  ev: '🏠', kahve: '☕', kafe: '🧁', bakkal: '🛒', firin: '🥖', manav: '🍅', bahce: '🌳', pazar: '🧺', saha: '🏀', halisaha: '⚽',
};
const DOOR_ACTION: Record<PlaceKind, string> = {
  ev: 'Eve gir', kahve: 'Kıraathaneye gir', kafe: 'Kafeye gir', bakkal: 'Bakkala gir',
  firin: 'Fırına gir', manav: 'Manava gir', bahce: 'Çay Bahçesine otur',
  pazar: 'Pazar tezgâhlarına bak', saha: 'Basketbol oyna', halisaha: 'Halı Saha maçına katıl',
};
const HINT_VILLAGER = 'WASD / Oklar: Yürü · Shift: Koş · Fare: Bak · Tekerlek: 1. Şahıs / Harita · E: Etkileş · Tab: Asker · F: Kamera · G: Yardım Çağır';
const HINT_SOLDIER = 'WASD: Hareket · Sol Tık / Boşluk: Ateş / Vur · Sağ Tık / Q: Nişan (ADS) · Tab: Asker Değiştir · F: 1./3. Şahıs · G: Birlik Çağır';

/** Ali'nin, Turgut'un, Hüseyin'in. */
export const ofName = (n: string): string => {
  const v = [...n.toLocaleLowerCase('tr')].filter((c) => 'aıoueiöü'.includes(c)).pop() ?? 'e';
  const e = 'aı'.includes(v) ? 'ın' : 'ou'.includes(v) ? 'un' : 'ei'.includes(v) ? 'in' : 'ün';
  return `${n}'${/[aıoueiöü]$/i.test(n) ? 'n' : ''}${e}`;
};
const hash = (s: string) => { let h = 11; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) % 1000003; return h; };

export class InsideView {
  private readonly root = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly veil = document.createElement('div');
  private readonly bubbles = document.createElement('div');
  private readonly pins = document.createElement('div');
  private readonly unitTagBox = document.createElement('div');
  private readonly hitOverlay = document.createElement('div');
  private readonly hpBox = document.createElement('div');
  private readonly bar = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly tip = document.createElement('div');
  private readonly score = document.createElement('div');
  private readonly note = document.createElement('div');
  private readonly reticle = document.createElement('div');
  private readonly hitMark = document.createElement('div');
  private readonly aimInfo = document.createElement('div');
  private readonly prompt = document.createElement('div');
  private readonly hint = document.createElement('div');

  private opened = 0;
  private stage: Stage | null = null;
  private props: Props | null = null;
  private wardrobe: Wardrobe | null = null;
  private townStage: TownStage | null = null;
  private townLoading: Promise<TownStage> | null = null;
  private place: Place | null = null;
  private live: Live | null = null;
  private city: CityLive | null = null;
  private town: TownPlace | null = null;
  private engine: IGameEngine | null = null;
  private unitId: number | null = null;
  private family = '';
  private guest = false;
  private kids = false;
  private readonly tv = new Television();
  private readonly murmur = new Murmur();

  private yaw = 0;
  private pitch = 0.28;
  private dist = 4.2;
  private wantDist = 4.2;
  private lastThirdDist = 3.8;
  /** Where the camera drifts by itself, until the player takes it. */
  private drift: { yaw: number; pitch: number; dist?: number } | null = null;
  private at: V3 = [0, 0, 1.3];
  private eye: V3 = [0, 0, 2];
  private clock = 0;
  private scale = 1;
  private slow = 0;
  private frames = 0;
  private opening = 0;
  private drag: { x: number; y: number; moved: boolean; id: number; btn: number } | null = null;
  private hover: { x: number; y: number } | null = null;
  private target: Target | null = null;
  private barState = '';
  private hpState = '';
  private runs: Array<() => void> = [];
  private said = '';
  private closing = false;
  private switching = false;
  private locked = false;
  private zoomOutCharge = 0;
  private doorPushTime = 0;
  private cityDistrict = '';
  private handledDeath = false;

  // Direct soldier FPS firing & ADS state
  private firing = false;
  private ads = false;
  private adsBlend = 0;
  private recoilPitch = 0;
  private lastAimInfoText = '';

  /** Where each worker was when the player last looked away. */
  private readonly left = new Map<number, { place: string; spot: string | null; act: Act; x: number; y: number }>();

  private loadingPeople?: Promise<Wardrobe>;
  private loadingProps?: Promise<Props>;
  private readonly pov = new WalkCamera();
  private observingRoom = false;
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private get cameraMotion(): boolean { return graphics.current.shake && !this.reduceMotion.matches; }
  private district: Street | null = null;
  private street: Street | null = null;
  /** Room or yard, live city, or free street exploration. */
  mode: 'place' | 'city' | 'street' = 'place';
  /** A picture has been drawn, so the map behind need not be. */
  covering = false;
  isOpen = false;
  lastError = '';

  private readonly keys = new Set<string>();
  private readonly tags = new Map<Actor, HTMLDivElement>();
  private readonly doorPins = new Map<string, HTMLButtonElement>();
  private readonly unitTagEls = new Map<number, { el: HTMLDivElement; fill: HTMLSpanElement; name: HTMLSpanElement }>();

  constructor(host: HTMLElement, private readonly hooks: InsideHooks) {
    this.root.className = 'inside';
    this.canvas.className = 'inside-canvas';
    this.veil.className = 'inside-veil';
    this.bubbles.className = 'inside-bubbles';
    this.pins.className = 'inside-pins';
    this.unitTagBox.className = 'inside-unit-tags';
    this.hitOverlay.className = 'inside-hit';
    this.hpBox.className = 'inside-hp';
    this.bar.className = 'inside-bar';
    this.title.className = 'inside-title';
    this.tip.className = 'inside-tip';
    this.score.className = 'inside-score';
    this.score.style.display = 'none';
    this.note.className = 'inside-note';
    this.note.setAttribute('role', 'status');

    // Reticle with 4 tactical crosshair ticks + center dot
    this.reticle.className = 'inside-reticle';
    for (const cls of ['t', 'b', 'l', 'r', 'dot']) {
      const s = document.createElement('i');
      s.className = `ret-${cls}`;
      this.reticle.append(s);
    }
    this.hitMark.className = 'inside-hitmark';
    this.aimInfo.className = 'inside-aim-info';

    this.prompt.className = 'inside-prompt';
    this.hint.className = 'inside-hint';
    this.hint.textContent = HINT_VILLAGER;

    const dock = document.createElement('div');
    dock.className = 'inside-dock';
    dock.append(this.prompt, this.bar);

    this.root.append(
      this.canvas,
      Object.assign(document.createElement('div'), {
        className: 'inside-controls', textContent: 'WASD  Yürü   ·   Sürükle  Bak   ·   Shift  Hızlan',
      }),
      this.unitTagBox,
      this.pins,
      this.bubbles,
      this.hitOverlay,
      this.reticle,
      this.hitMark,
      this.aimInfo,
      this.score,
      this.note,
      this.title,
      this.hpBox,
      dock,
      this.hint,
      this.tip,
      this.veil,
    );
    host.append(this.root);

    const c = this.canvas;
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) {
        this.firing = false;
        this.ads = false;
      }
      this.barState = '';
    });

    c.addEventListener('pointerdown', (e) => {
      if (this.locked) {
        if (this.mode === 'city' && this.city?.isSoldier && !this.city.myDead) {
          if (e.button === 0) {
            this.firing = true;
            this.fireSoldierAt(0.5, 0.5);
          } else if (e.button === 2) {
            this.ads = true;
          }
          return;
        }
        if (e.button === 0) this.interactPrimary();
        else if (e.button === 2) this.unlockPointer();
        return;
      }
      if (this.mode === 'city' && this.city?.isSoldier && !this.city.myDead && e.button === 2 && this.isFirstPerson) {
        this.ads = true;
      }
      this.drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, btn: e.button };
      c.setPointerCapture(e.pointerId);
    });

    c.addEventListener('pointermove', (e) => {
      if (this.locked) {
        this.drift = null;
        const sens = lerp(1.0, 0.58, this.adsBlend);
        this.yaw -= e.movementX * 0.0024 * sens;
        const minP = this.isFirstPerson ? -1.05 : -0.32;
        const maxP = this.isFirstPerson ? 1.15 : 1.28;
        this.pitch = clamp(this.pitch + e.movementY * 0.0021 * sens, minP, maxP);
        return;
      }
      const r = c.getBoundingClientRect();
      this.hover = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 5) return;
      d.moved = true;
      this.drift = null;
      d.x = e.clientX;
      d.y = e.clientY;
      if (this.street) { this.pov.look(dx, dy); return; }
      const sens = lerp(1.0, 0.62, this.adsBlend);
      this.yaw -= dx * 0.0056 * sens;
      const minP = this.isFirstPerson ? -1.05 : -0.32;
      const maxP = this.isFirstPerson ? 1.15 : 1.28;
      this.pitch = clamp(this.pitch + dy * 0.0044 * sens, minP, maxP);
    });

    const up = (e: PointerEvent) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2) this.ads = false;
      const d = this.drag;
      this.drag = null;
      if (this.mode !== 'street' && d && !d.moved && e.type === 'pointerup' && d.btn === 0) this.click(e);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { this.hover = null; });
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.drift = null;
        if (this.closing || !this.covering || !e.deltaY) return;
        if (this.mode === 'street') { if (e.deltaY > 0) this.close(); return; }
        const zoomIn = e.deltaY < 0;
        const maxD = this.mode === 'city' ? 12.5 : this.place?.d.outdoor ? 15 : 9.5;
        if (zoomIn) {
          this.zoomOutCharge = 0;
          if (this.wantDist > 0) {
            const next = this.wantDist / 1.16;
            if (next < 1.18) {
              this.lastThirdDist = Math.max(2.4, this.wantDist);
              this.wantDist = 0; // Seamless transition into First-Person FPS!
            } else {
              this.wantDist = next;
            }
          }
        } else {
          if (this.wantDist === 0) {
            this.wantDist = 1.9;
            this.pitch = clamp(this.pitch, -0.25, 1.2);
          } else if (this.wantDist >= maxD - 0.15 && this.mode === 'city') {
            this.zoomOutCharge++;
            if (this.zoomOutCharge >= 2) {
              this.zoomOutCharge = 0;
              this.close(false, true);
              return;
            }
          } else {
            this.zoomOutCharge = 0;
            this.wantDist = Math.min(maxD, this.wantDist * 1.16);
          }
        }
        this.barState = '';
      },
      { passive: false },
    );

    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener(
      'keyup',
      (e) => {
        this.keys.delete(e.code);
        if (e.code === 'Space') this.firing = false;
        if (e.code === 'KeyQ') this.ads = false;
      },
      true,
    );
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.drag = null;
      this.firing = false;
      this.ads = false;
    });
  }

  get isFirstPerson(): boolean {
    return this.mode === 'street' || this.wantDist < 0.05 && this.dist < 0.55;
  }

  get inCity(): boolean {
    return this.isOpen && this.mode === 'city';
  }

  /** Live RTS tile position for spatial combat audio while walking the 3D city. */
  listenerTile(): [number, number] | null {
    if (!this.isOpen) return null;
    if (this.street) { const {x, y} = this.street.tile(this.pov); return [x, y]; }
    if (this.mode === 'city' && this.city) return this.city.workerTile();
    if (this.town) return [this.town.cx, this.town.cy];
    return null;
  }

  private lockPointer(): void {
    try {
      const p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Pointer lock unavailable in headless/restricted environments; drag-look remains active.
    }
  }

  private unlockPointer(): void {
    try {
      if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
    } catch {
      // Ignore
    }
  }

  private toggleFirstPerson(): void {
    if (this.mode === 'city' && this.city?.myDead) return;
    this.drift = null;
    if (this.wantDist === 0) {
      this.wantDist = Math.max(2.6, this.lastThirdDist);
      this.pitch = clamp(this.pitch, -0.25, 1.15);
    } else {
      this.lastThirdDist = Math.max(2.6, this.wantDist);
      this.wantDist = 0;
    }
    this.barState = '';
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen || (e.target instanceof HTMLElement && /INPUT|TEXTAREA/.test(e.target.tagName))) return;
    if (this.mode === 'street') {
      if (e.ctrlKey || e.metaKey || (/^F\d+$/.test(e.key) && e.code !== 'F2')) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (!e.repeat && (e.key === 'Escape' || e.code === 'F2')) this.close();
      else this.keys.add(e.code);
      return;
    }
    if (/^F\d+$/.test(e.key) || e.ctrlKey || e.metaKey) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const fresh = !this.keys.has(e.code);
    this.keys.add(e.code);
    if (!fresh) return;

    if (e.key === 'Escape') {
      if (this.locked) {
        this.unlockPointer();
      } else {
        this.close();
      }
      return;
    }
    if (e.code === 'KeyF' || e.code === 'KeyV') {
      this.toggleFirstPerson();
      return;
    }
    if (e.code === 'Space' && this.mode === 'city' && this.city && !this.city.myDead) {
      if (this.city.isSoldier) {
        this.firing = true;
        this.fireSoldierAt(0.5, 0.5);
      } else {
        this.city.selfDefend();
      }
      return;
    }
    if (e.code === 'KeyQ' && this.mode === 'city' && this.city?.isSoldier && !this.city.myDead) {
      this.ads = true;
      return;
    }
    if (e.code === 'Tab' && this.mode === 'city' && this.city) {
      if (this.city.cycleFriendlyUnit(true)) {
        this.onUnitSwitched();
      }
      return;
    }
    if (e.code === 'KeyE') {
      this.interactPrimary();
      return;
    }
    if (e.code === 'KeyG' && this.mode === 'city' && this.city && !this.city.myDead) {
      this.city.callHelp();
      return;
    }
    if (e.code === 'KeyR' && this.mode === 'city' && this.city) {
      if (this.city.myDead) {
        if (this.city.switchToNearestAliveFriendly(this.city.isSoldier)) {
          this.onUnitSwitched();
        }
        return;
      }
      const near = this.city.nearestPerson(this.yaw, 4.8);
      if (near?.isFriendlyControllable) {
        this.city.bindUnit(near.unitId, true);
        this.onUnitSwitched();
      }
    }
  };

  private getStage(): Stage {
    return this.stage ??= new Stage(this.canvas, graphics.current.quality === 'low' ? 1024 : 2048);
  }

  private async people(): Promise<void> {
    const gl = this.getStage().gl;
    // A worker can arrive before preloading finishes. Share that request.
    this.wardrobe = await (this.loadingPeople ??= Wardrobe.load(gl, `${BASE}/people.bin.gz`)
      .catch(e => { this.loadingPeople = undefined; throw e; }));
  }

  private onUnitSwitched(): void {
    const city = this.city;
    if (!city) return;
    this.unitId = city.unitId;
    this.yaw = city.me.yaw;
    this.handledDeath = false;
    this.firing = false;
    this.ads = false;
    this.adsBlend = 0;
    this.recoilPitch = 0;
    this.hint.textContent = city.isSoldier ? HINT_SOLDIER : HINT_VILLAGER;
    this.heading();
    this.barState = '';
    this.hpState = '';
  }

  private async tools(): Promise<void> {
    const gl = this.getStage().gl;
    const [, props] = await Promise.all([this.people(), this.loadingProps ??= Props.load(gl, BASE)
      .catch(e => { this.loadingProps = undefined; throw e; })]);
    this.props = props;
  }

  private async ensureTownStage(): Promise<TownStage> {
    await this.tools();
    if (this.townStage) return this.townStage;
    const lowMem =
      (navigator as { deviceMemory?: number }).deviceMemory !== undefined &&
      (navigator as { deviceMemory?: number }).deviceMemory! <= 2;
    this.townLoading ??= TownStage.load(this.stage!, BASE, lowMem).then((ts) => {
      this.townStage = ts;
      return ts;
    });
    try { return await this.townLoading; }
    finally { this.townLoading = null; }
  }

  /** Fetches shared close-up assets ahead of time. */
  async prepare(): Promise<void> {
    try {
      await this.tools();
    } catch (e) {
      this.lastError = String(e);
    }
  }

  static fileFor(kind: PlaceKind, type: string, key: number): string {
    if (kind !== 'ev') return kind;
    const v = key % 2 ? 'b' : 'a';
    return type.startsWith('apartman') ? `ev_apt${v}` : `ev_konak${v}`;
  }

  async openStreet(engine: IGameEngine, tx: number, ty: number): Promise<boolean> {
    if (this.isOpen || !engine.config.townOrigin) return false;
    this.mode = 'street';
    this.isOpen = true; this.closing = false; this.covering = false; this.engine = engine;
    this.hover = this.drag = null; this.keys.clear(); this.clearOverlays();
    this.opened = engine.tick; this.canvas.style.cursor = 'default';
    this.opening = this.slow = this.frames = 0; this.scale = 1; this.lastError = '';
    this.root.classList.add('on', 'pov');
    this.veil.classList.remove('clear'); this.veil.textContent = 'Sokak görünümü';
    this.bar.replaceChildren(); this.barState = ''; this.title.replaceChildren(); this.note.textContent = '';
    this.score.style.display = 'none'; this.score.textContent = '';
    this.unitId = null; this.town = null;
    try {
      const stage = this.getStage();
      const [, street] = await Promise.all([this.people(), this.district ?? Street.load(stage.gl)]);
      this.district = street;
      if (this.closing || !this.isOpen) return false;
      street.start(engine, stage, this.pov, tx, ty);
      this.street = street;
      this.title.append(Object.assign(document.createElement('b'), { textContent: 'Sokak görünümü' }),
        Object.assign(document.createElement('span'), { className: 'inside-hour' }));
      const back = document.createElement('button');
      back.textContent = 'Haritaya dön'; back.className = 'map'; back.onclick = () => this.close();
      this.bar.append(back);
      return true;
    } catch (e) {
      this.lastError = String(e); console.error('Street view:', e);
      this.isOpen = false; this.root.classList.remove('on', 'pov');
      return false;
    }
  }

  // ------------------------------------------------------------------ Open 3D Continuous City
  async openCity(
    engine: IGameEngine,
    tileX: number,
    tileY: number,
    unitId: number | null,
    opts: { fromIso?: boolean; yaw?: number; keepCamera?: boolean; firstPerson?: boolean } = {},
  ): Promise<boolean> {
    if (!engine.config.townOrigin) return false;
    if (this.isOpen && !this.switching) return false;
    const origin = engine.config.townOrigin;
    const wasSwitching = this.switching;

    this.isOpen = true;
    this.closing = false;
    this.mode = 'city';
    this.lastError = '';
    this.covering = false;
    this.engine = engine;
    this.unitId = unitId;
    this.town = null;
    this.live = null;
    this.place?.dispose();
    this.place = null;
    this.firing = false;
    this.ads = false;
    this.adsBlend = 0;
    this.recoilPitch = 0;
    this.clearOverlays();

    this.root.classList.add('on');
    this.veil.classList.remove('clear');
    this.veil.textContent = wasSwitching ? '' : 'Anadolu İlçesi';
    this.bar.replaceChildren();
    this.barState = '';
    this.score.style.display = 'none';
    this.opening = 0;
    this.zoomOutCharge = 0;

    try {
      const ts = await this.ensureTownStage();
      if (!this.isOpen || this.closing || this.mode !== 'city') return false;

      const u = unitId !== null ? engine.units.get(unitId) : undefined;
      const useUnitPos = !opts.keepCamera && Boolean(u && u.hp > 0 && u.garrisonedInId === null);
      const startTileX = useUnitPos ? u!.x : tileX;
      const startTileY = useUnitPos ? u!.y : tileY;
      const [sx, sy] = tileToCity(startTileX, startTileY, origin);
      const startYaw = opts.yaw ?? (useUnitPos && u && u.type !== 'villager' && Number.isFinite(u.facing) ? u.facing : opts.fromIso ? -Math.PI * 0.75 : 0);

      this.city = new CityLive(ts, this.stage!, this.wardrobe!, engine, origin, sx, sy, startYaw, u ? u.id : null);
      this.unitId = this.city.unitId;
      this.clock = engine.tick / 20;
      this.opened = engine.tick;
      this.note.textContent = '';
      this.hint.textContent = this.city.isSoldier ? HINT_SOLDIER : HINT_VILLAGER;

      if (opts.keepCamera) {
        this.yaw = startYaw;
        this.pitch = this.wantDist === 0 ? 0.06 : 0.22;
        this.dist = this.wantDist;
        this.drift = null;
      } else if (this.city.isSoldier || opts.firstPerson) {
        // Swoop directly into 1st-person FPS eyes with 3D weapon & crosshair ready!
        this.yaw = this.city.me.yaw;
        this.pitch = 0.04;
        this.dist = opts.fromIso ? 4.2 : 0;
        this.wantDist = 0;
        this.drift = null;
      } else if (opts.fromIso) {
        // Match the RTS isometric view angle initially, then smoothly swoop down behind the worker!
        this.yaw = -Math.PI * 0.75;
        this.pitch = 0.52;
        this.dist = 9.5;
        this.wantDist = 3.8;
        this.drift = { yaw: this.yaw, pitch: 0.20, dist: 3.8 };
      } else {
        this.yaw = startYaw;
        this.pitch = 0.18;
        this.dist = this.wantDist = 3.6;
        this.drift = null;
      }

      const me = this.city.me;
      this.at = [me.x, me.y, me.z + this.city.meEyeHeight * 0.85];
      this.cityDistrict = districtName(me.x, me.y);
      this.heading();
      this.murmur.start(this.hooks.volume() * 0.55);
      this.switching = false;
      return true;
    } catch (e) {
      this.lastError = String(e);
      console.error('3D City view:', e);
      this.isOpen = false;
      this.switching = false;
      this.root.classList.remove('on');
      return false;
    }
  }

  // ------------------------------------------------------------------ Open Interior / Yard Place
  async open(engine: IGameEngine, town: TownPlace, unitId: number | null, roam = false): Promise<boolean> {
    if (this.isOpen && !this.switching) return false;
    const keepCamera = this.switching;
    const prevFirstPerson = this.wantDist === 0;

    this.isOpen = true;
    this.closing = false;
    this.mode = 'place';
    this.lastError = '';
    this.covering = false;
    this.engine = engine;
    this.town = town;
    this.unitId = unitId;
    this.city = null;
    this.clearOverlays();

    this.root.classList.add('on');
    this.veil.classList.remove('clear');
    this.veil.textContent = town.name;
    this.bar.replaceChildren();
    this.barState = '';
    this.title.replaceChildren();
    this.opening = 0;
    this.doorPushTime = 0;

    try {
      await this.tools();
      const b = engine.buildings.get(town.buildingId);
      const u = unitId === null ? undefined : engine.units.get(unitId);
      this.family = '';
      this.guest = false;
      if (town.kind === 'ev') {
        const host =
          u?.homeId === town.buildingId
            ? u
            : [...engine.units.values()]
                .filter((o) => o.homeId === town.buildingId && o.ownerId === engine.humanPlayerId)
                .sort((p, q) => p.id - q.id)[0];
        this.family = `${engine.config.seed}/${town.buildingId}/${host ? host.id : 'x'}`;
        this.guest = Boolean(u) && host !== u;
      }
      const key = hash(this.family || town.id);
      const file = InsideView.fileFor(town.kind, b?.type ?? '', key);
      const stage = this.stage!;
      this.place?.dispose();
      const room = await Place.load(
        stage,
        BASE,
        file,
        this.props!,
        (navigator as { deviceMemory?: number }).deviceMemory !== undefined &&
          (navigator as { deviceMemory?: number }).deviceMemory! <= 2,
      );
      if (!this.isOpen || this.closing || this.mode !== 'place') { room.dispose(); return false; }
      this.place = room;
      this.observingRoom = false;
      stage.swap.fill(1);
      if (town.kind === 'ev') {
        stage.swap.set(choose(WALLS, key, 1), 3);
        stage.swap.set(choose(CLOTHS, key, 2), 6);
        stage.swap.set(choose(DRAPES, key, 3), 9);
      }
      const d = this.place.d;
      this.live = new Live(this.place, stage, this.props!, this.wardrobe!, () => this.scene());
      this.kids = town.kind === 'ev' && familyOf(this.family).children.length > 0;
      this.yaw = keepCamera ? d.door.yaw : d.cam.yaw;
      this.pitch = prevFirstPerson && keepCamera ? 0.08 : d.cam.pitch;
      this.dist = this.wantDist = prevFirstPerson && keepCamera ? 0 : d.cam.dist;
      this.drift = null;
      if ((u || roam) && !(prevFirstPerson && keepCamera)) {
        this.dist = this.wantDist = Math.min(d.cam.dist, d.outdoor ? 6.5 : 4.6);
        this.pitch = d.cam.pitch * 0.78;
      }
      this.at = d.outdoor ? [0, 0, 0.9] : [d.size[0] / 2, d.size[1] / 2, 0.9];
      this.clock = engine.tick / 20;
      this.opened = engine.tick;
      this.note.textContent = '';
      this.relight(true);
      this.live.tick(this.clock);
      this.live.update(this.clock, 0.001);
      if (u) this.bringIn(u);
      else if (roam) this.bringInRoamer();
      this.murmur.start(this.hooks.volume());
      this.heading();
      this.switching = false;
      return true;
    } catch (e) {
      this.lastError = String(e);
      console.error('Close-up view:', e);
      this.isOpen = false;
      this.switching = false;
      this.root.classList.remove('on');
      return false;
    }
  }

  private clearOverlays(): void {
    for (const el of this.tags.values()) el.remove();
    this.tags.clear();
    for (const el of this.doorPins.values()) el.remove();
    this.doorPins.clear();
    for (const rec of this.unitTagEls.values()) rec.el.remove();
    this.unitTagEls.clear();
    this.hitOverlay.style.opacity = '0';
    this.hpBox.classList.remove('on');
    this.hpBox.replaceChildren();
    this.hpState = '';
    this.handledDeath = false;
    this.reticle.classList.remove('on', 'combat', 'ads');
    this.hitMark.style.opacity = '0';
    this.aimInfo.textContent = '';
    this.aimInfo.classList.remove('on', 'hostile', 'ally');
    this.lastAimInfoText = '';
    this.prompt.textContent = '';
    this.prompt.classList.remove('on');
    this.tip.style.opacity = '0';
  }

  private scene(): Moment2 {
    const engine = this.engine!;
    const mode = this.hooks.daylight();
    const me = this.live?.me;
    const taken = new Set<string>();
    if (me?.seat) taken.add(me.seat.id);
    if (me?.stand && !me.inGame) taken.add(me.stand.id);
    if (this.aimSpot) taken.add(this.aimSpot);
    return {
      d: this.place!.d,
      kind: this.town!.kind,
      key: this.town!.id,
      seed: engine.config.seed ?? 1,
      t: this.clock,
      hour: (t) => lifeHour(t * 20, mode),
      family: this.family || undefined,
      taken,
    };
  }
  private aimSpot: string | null = null;

  private heading(): void {
    if (this.mode === 'city') {
      const city = this.city;
      const me = city?.me;
      const who = this.cityDistrict || 'Anadolu İlçesi';
      const sub =
        city && this.unitId !== null && me
          ? city.isSoldier
            ? ` · ${city.meSpec.displayName}`
            : ` · ${me.who.name}`
          : '';
      this.title.replaceChildren(
        Object.assign(document.createElement('b'), { textContent: who }),
        Object.assign(document.createElement('span'), { className: 'inside-hour' }),
        ...(sub ? [Object.assign(document.createElement('span'), { className: 'inside-sub', textContent: sub })] : []),
      );
      return;
    }
    const t = this.town!;
    const me = this.live?.me;
    const who = t.kind !== 'ev' ? t.name : this.guest || !me ? 'Ev' : `${ofName(me.who.name)} evi`;
    this.title.replaceChildren(
      Object.assign(document.createElement('b'), { textContent: who }),
      Object.assign(document.createElement('span'), { className: 'inside-hour' }),
    );
  }

  // ------------------------------------------------------------------ Seamless City <-> Place transitions
  private async enterPlaceFromCity(door: CityDoor): Promise<void> {
    if (this.switching || !this.engine || !this.city || this.city.isSoldier) return;
    this.switching = true;
    const engine = this.engine;
    const uid = this.city.unitId;
    this.city.releaseControl();
    if (uid !== null) {
      this.hooks.onEntered?.(door.place, uid);
    }
    const ok = await this.open(engine, door.place, uid, true);
    if (!ok) this.switching = false;
  }

  private async stepOutToCity(): Promise<void> {
    if (this.switching || !this.engine || !this.town) return;
    const engine = this.engine;
    const town = this.town;
    const uid = this.unitId;
    if (!engine.config.townOrigin) {
      if (uid !== null) this.hooks.onLeft(uid);
      this.close(true);
      return;
    }
    this.switching = true;
    if (uid !== null) {
      this.left.delete(uid);
      this.hooks.onLeft(uid);
    }
    const b = engine.buildings.get(town.buildingId);
    const origin = engine.config.townOrigin;
    const [dx, dy] = tileToCity(town.x, town.y, origin);
    let outYaw = Math.PI * 0.5;
    if (b) {
      const [bx, by] = tileToCity(b.tileX + b.size * 0.5 + (b.offX ?? 0), b.tileY + b.sizeY * 0.5 + (b.offY ?? 0), origin);
      if (Math.hypot(dx - bx, dy - by) > 0.2) outYaw = Math.atan2(dy - by, dx - bx);
    }
    // Step ~1m outward onto the sidewalk facing away from the door
    const outTileX = town.x + Math.cos(outYaw) * 0.45;
    const outTileY = town.y + Math.sin(outYaw) * 0.45;
    const ok = await this.openCity(engine, outTileX, outTileY, uid, { yaw: outYaw, keepCamera: true });
    if (!ok) this.switching = false;
  }

  // ------------------------------------------------------------------ the worker comes in
  private bringIn(u: UnitEntity): void {
    const live = this.live!, d = this.place!.d, kind = this.town!.kind;
    const he = workerPerson(u.id);
    const me = live.add(kind === 'ev' ? { ...he, look: { ...he.look, shoes: indoors(he.seed) } } : he, kind === 'ev' || kind === 'kahve' || kind === 'kafe');
    me.own = true;
    live.me = me;
    const was = this.left.get(u.id), t = this.clock;
    const back = was?.place === this.town!.id ? was : null, spot = back?.spot;
    const free = spot && !live.actors.some((a) => a !== me && (a.seat?.id === spot || a.stand?.id === spot));
    if (back && (free || !spot)) {
      if (spot) {
        const s = live.seatOf(spot);
        me.seat = s ?? null;
        me.stand = s ? null : live.standOf(spot) ?? null;
        const p = s ?? me.stand;
        if (p) { me.x = p.p[0]; me.y = p.p[1]; me.yaw = p.yaw; }
        me.doing = { who: me.who, spot, act: back.act, since: t };
        this.joinTable(me);
      } else {
        me.x = back.x;
        me.y = back.y;
      }
      live.update(t, 0.001);
      return;
    }
    this.walkThroughDoor(me, d);
  }

  private bringInRoamer(): void {
    const live = this.live!, d = this.place!.d, kind = this.town!.kind;
    const he = workerPerson(1001);
    const me = live.add(kind === 'ev' ? { ...he, look: { ...he.look, shoes: indoors(he.seed) } } : he, kind === 'ev' || kind === 'kahve' || kind === 'kafe');
    me.own = true;
    live.me = me;
    this.walkThroughDoor(me, d);
  }

  private walkThroughDoor(me: Actor, d: Place['d']): void {
    me.x = d.door.out[0];
    me.y = d.door.out[1];
    me.yaw = d.door.yaw;
    me.set('walk', { speed: me.pace });
    me.snap();
    const inX = d.door.in[0] + Math.cos(d.door.yaw) * 0.9;
    const inY = d.door.in[1] + Math.sin(d.door.yaw) * 0.9;
    const to = this.place!.near(inX, inY);
    me.path = [[d.door.in[0], d.door.in[1]], to];
    me.arrive = () => this.welcome();
  }

  private welcome(): void {
    const live = this.live!, me = live.me!, kind = this.town!.kind, t = this.clock;
    const here = live.actors.filter((a) => a !== me && !a.leaving && a.doing?.act !== 'sleep');
    const greet = (a: Actor, text: string, wait: number, wave = true) =>
      live.after(wait, () => {
        if (a.gone) return;
        live.say(a, text, live.now);
        live.lookAt(a, me.head(), live.now, 3);
        if (wave) live.gesture(a, 'wave', live.now, 1.8);
      });
    if (kind === 'ev') {
      const wife = here.find((a) => a.who.key.endsWith('/w'));
      const kids = here.filter((a) => a.child);
      const elder = here.find((a) => a.who.key.endsWith('/e'));
      if (this.guest) {
        const h = wife ?? elder;
        if (h) greet(h, choose(GUEST_WELCOME, Math.floor(t)), 0.3);
        live.after(1.6, () => live.gesture(me, 'salute', live.now));
        return;
      }
      if (kids[0]) {
        const k = kids[kids.length - 1], c = Math.cos(me.yaw), s = Math.sin(me.yaw);
        greet(k, choose(CHILD_WELCOME, Math.floor(t), k.who.seed), 0.2, false);
        const spot = k.doing?.spot, stop = this.place!.near(me.x + c * 0.75, me.y + s * 0.75);
        k.own = true;
        live.walkTo(k, stop, () => {
          k.slide = { x0: k.x, y0: k.y, a0: k.yaw, x1: k.x, y1: k.y, a1: Math.atan2(me.y - k.y, me.x - k.x), t: 0, T: 0.3 };
          live.gesture(k, 'cheer', live.now, 1.6);
          live.lookAt(me, k.head(), live.now, 2.4);
          live.after(2.2, () => { k.own = false; if (spot && k.doing) live.goSpot(k, k.doing.spot); });
        });
        live.after(8, () => { k.own = false; });
      }
      if (wife) greet(wife, choose(WELCOME.ev, Math.floor(t * 3)), kids[0] ? 1.7 : 0.4);
      if (elder) greet(elder, choose(ELDER_WELCOME, Math.floor(t * 5)), 3.2, false);
      if (!wife && !kids[0] && !elder) live.after(0.6, () => live.say(me, t % 2 > 1 ? 'Kimse yok mu?' : 'Uyumuşlar...', live.now));
      return;
    }
    const host =
      live.actors.find((a) => a.doing?.act === 'waiter') ??
      live.keeper() ??
      here.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
    const hello = choose(WELCOME[kind], Math.floor(t * 2));
    if (host) {
      greet(host, hello, 0.3, kind !== 'pazar');
      if (kind === 'kahve') {
        live.after(1.7, () => {
          live.say(me, hello.startsWith('Selam') ? 'Aleykümselam!' : 'Selamünaleyküm!', live.now);
          live.gesture(me, 'salute', live.now);
          for (const a of here.slice(0, 3)) live.lookAt(a, me.head(), live.now, 1.8);
        });
      }
    } else {
      live.after(0.5, () => live.say(me, 'Kimse yok.', live.now));
    }
  }

  private joinTable(me: Actor): void {
    const live = this.live!, i = me.seat?.table;
    if (!me.doing) return;
    const o = live.actors.find(
      (a) => a !== me && !a.leaving && (i !== undefined ? a.seat?.table === i : me.seat?.style === 'sofa' && a.seat?.style === 'sofa') && a.doing?.group,
    );
    if (o) {
      me.doing.group = o.doing!.group;
      me.doing.topic = o.doing!.topic;
      if (['okey', 'kart'].includes(o.doing!.act) && live.actors.filter((a) => a.doing?.group === o.doing!.group && a.doing?.act === o.doing!.act).length < 4) {
        me.doing.act = o.doing!.act;
      }
    }
  }

  private face(yaw: number, off: number): void {
    if (this.wantDist === 0) return;
    const all = [off, -off, off + 0.45, -off - 0.45].map((q) => yaw + Math.PI + q);
    const best = all.reduce((p, q) => (Math.abs(turn(this.yaw, q)) < Math.abs(turn(this.yaw, p)) ? q : p));
    this.drift = { yaw: best, pitch: 0.3 };
    this.wantDist = Math.min(this.wantDist, 3.7);
  }

  // ------------------------------------------------------------------ orders inside a place
  private doing(act: Act, spot: string): void {
    const me = this.live!.me!;
    me.doing = { who: me.who, spot, act, since: this.clock, bags: me.doing?.bags };
  }
  sit(s: Seat, act?: Act): void {
    const live = this.live!, me = live.me;
    if (!me) return;
    this.outOfGame(me);
    this.aimSpot = s.id;
    const kind = this.town!.kind, tb = s.table !== undefined ? this.place!.d.tables[s.table] : undefined;
    const a: Act = act ?? (s.style === 'bed' ? 'sleep' : s.style === 'sofa' ? 'sofa' : tb && (kind === 'kahve' || kind === 'bahce') ? 'tea' : tb && kind === 'kafe' ? 'coffee' : 'sit');
    const settle = () => {
      this.aimSpot = null;
      if (me.seat !== s) return;
      this.face(s.yaw, a === 'sleep' ? 1.1 : 0.62);
      this.doing(a, s.id);
      this.joinTable(me);
      if ((a === 'tea' || a === 'coffee') && me.tea !== 1 && tb && kind !== 'ev') {
        live.after(0.9, () => {
          live.say(me, a === 'coffee' ? 'Bir latte alabilir miyim?' : 'Bir çay lütfen.', live.now);
          live.order(me, a === 'coffee' ? 'latte' : 'cay');
        });
      }
    };
    if (me.seat === s) settle();
    else { me.doing = null; live.goSpot(me, s.id, settle); }
    this.barState = '';
  }
  stand(s: Stand, act?: Act, then?: () => void): void {
    const live = this.live!, me = live.me;
    if (!me) return;
    this.outOfGame(me);
    if (s.role === 'player' || s.role === 'keeper' || s.role === 'freethrow') { this.play(); return; }
    this.aimSpot = s.id;
    const map: Record<string, Act> = { browse: 'browse', counterfront: 'pay', stove: 'warm', window: 'stand', tv: 'watchTV', talk: 'stand', cook: 'cook', wash: 'wash', prep: 'prep', dust: 'dust', floor: 'floorPlay', tvfloor: 'sit', watch: 'look', wall: 'stand', shelf: 'browse', queue: 'stand', oven: 'oven' };
    me.doing = null;
    live.goSpot(me, s.id, () => { this.aimSpot = null; this.doing(act ?? map[s.role] ?? 'stand', s.id); then?.(); });
    this.barState = '';
  }
  walk(x: number, y: number): void {
    const live = this.live!, me = live.me;
    if (!me) return;
    this.outOfGame(me);
    this.aimSpot = null;
    me.doing = null;
    live.walkTo(me, this.place!.near(x, y));
    if (this.wantDist > 0) this.wantDist = Math.max(this.wantDist, 4.4);
    this.barState = '';
  }
  talkTo(a: Actor): void {
    const live = this.live!, me = live.me;
    if (!me || a === me) return;
    const kind = this.town!.kind;
    const set = kind === 'ev' ? (this.guest ? 'misafir' : a.child ? 'cocuk' : a.who.key.endsWith('/e') ? 'yasli' : 'es') : kind === 'kahve' || kind === 'bahce' ? 'kahve' : kind === 'kafe' ? 'kafe' : kind === 'saha' || kind === 'halisaha' ? 'saha' : kind === 'pazar' ? 'pazar' : a.doing?.act === 'counter' ? 'dukkan' : 'musteri';
    const begin = () => {
      const n = live.now;
      if (!me.seat) me.slide = { x0: me.x, y0: me.y, a0: me.yaw, x1: me.x, y1: me.y, a1: Math.atan2(a.y - me.y, a.x - me.x), t: 0, T: 0.35 };
      live.chat(me, a, set, n);
    };
    if (me.seat && me.seat.table !== undefined && a.seat?.table === me.seat.table) { begin(); return; }
    if (Math.hypot(a.x - me.x, a.y - me.y) < 1.8 && !me.seat) { begin(); return; }
    this.outOfGame(me);
    me.doing = null;
    this.aimSpot = null;
    let best: [number, number] | null = null, bd = 1e9;
    for (let i = 0; i < 18; i++) {
      for (const r of [0.85, 1.15]) {
        const q = (i / 18) * Math.PI * 2, x = a.x + Math.cos(q) * r, y = a.y + Math.sin(q) * r, c = this.place!.cell(x, y);
        if (c < 0 || !this.place!.free[c]) continue;
        const d = Math.hypot(x - me.x, y - me.y) + Math.abs(turn(a.yaw, q)) * 0.8 + r;
        if (d < bd) { bd = d; best = [x, y]; }
      }
    }
    live.walkTo(me, best ?? this.place!.near(a.x, a.y), begin);
    this.barState = '';
  }
  private play(): void {
    const live = this.live!, me = live.me;
    if (!me || !live.game) return;
    if (me.inGame) { live.game.favour = me; return; }
    const go = () => {
      me.doing = { who: me.who, spot: '', act: 'play', since: this.clock };
      me.seat = null;
      live.game!.join(me, 0, true);
      live.game!.favour = me;
      live.say(me, 'Ben de varım!', live.now);
      this.barState = '';
    };
    if (me.seat) live.walkTo(me, this.place!.near(me.x, me.y), go);
    else go();
  }
  private outOfGame(me: Actor): void {
    if (me.inGame) { this.live!.game?.drop(me); me.set('idle'); }
    if (me.doing && !me.seat) me.doing = null;
  }

  /** Out through the door: steps straight into the 3D city street when in a Turkish town! */
  exit(): void {
    const live = this.live, me = live?.me;
    if (!live || !me || this.closing || this.switching) { this.close(); return; }
    this.outOfGame(me);
    this.aimSpot = null;
    live.say(me, this.town!.kind === 'ev' ? (this.guest ? 'Bana müsaade.' : 'Ben çıkıyorum!') : 'Hadi kolay gelsin.', live.now);
    live.leave(me, () => {
      live.me = null;
      if (this.engine?.config.townOrigin) {
        void this.stepOutToCity();
      } else {
        const id = this.unitId;
        if (id !== null) this.left.delete(id);
        this.close(true);
        if (id !== null) this.hooks.onLeft(id);
      }
    });
    this.barState = '';
  }

  close(gone = false, fromZoomOut = false): void {
    if (!this.isOpen || this.closing) return;
    this.closing = true;
    this.firing = false;
    this.ads = false;
    this.unlockPointer();
    let closedAt: ClosedLocation | undefined;
    if (this.street) {
      const { x, y } = this.street.tile(this.pov);
      closedAt = { tileX: x, tileY: y, unitId: null };
    } else if (this.mode === 'city' && this.city) {
      const [tileX, tileY] = this.city.workerTile();
      closedAt = { tileX, tileY, unitId: this.city.unitId, fromZoomOut };
      this.city.releaseControl();
    } else if (this.town) {
      closedAt = { tileX: this.town.cx, tileY: this.town.cy, unitId: this.unitId, fromZoomOut };
    }

    const me = this.live?.me;
    if (!gone && this.mode === 'place' && me && this.unitId !== null && this.town) {
      this.left.set(this.unitId, {
        place: this.town.id,
        spot: me.seat?.id ?? (me.stand && !me.inGame ? me.stand.id : null),
        act: me.doing?.act === 'play' ? 'stand' : me.doing?.act ?? 'stand',
        x: me.x,
        y: me.y,
      });
    }
    this.veil.textContent = '';
    this.veil.classList.remove('clear');
    this.murmur.stop();
    window.setTimeout(() => {
      this.covering = false;
      this.isOpen = false;
      this.closing = false;
      this.switching = false;
      this.live = null;
      this.city = this.street = null;
      this.root.classList.remove('pov');
      this.keys.clear();
      this.aimSpot = null;
      this.place?.dispose();
      this.place = null;
      this.root.classList.remove('on');
      this.clearOverlays();
      this.hooks.onClosed(closedAt);
    }, fromZoomOut ? 170 : 260);
  }

  // ------------------------------------------------------------------ Direct WASD / Arrow Worker Drive
  private moveInput(): { mx: number; my: number; sprint: boolean } {
    const fwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const left = (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) - (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    if (!fwd && !left) return { mx: 0, my: 0, sprint };
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    // Forward is (cos(yaw), sin(yaw)); Left is (-sin(yaw), cos(yaw)) in right-handed Z-up
    return { mx: fwd * cy - left * sy, my: fwd * sy + left * cy, sprint };
  }

  private driveInPlace(dt: number): void {
    const live = this.live, place = this.place, me = live?.me;
    if (!live || !place || !me || me.leaving) return;
    me.manualSpeed = 0;
    const { mx, my, sprint } = this.moveInput();
    const mag = Math.hypot(mx, my);
    if (mag < 1e-3) {
      this.doorPushTime = Math.max(0, this.doorPushTime - dt * 3);
      if (!me.path.length && !me.slide && !me.seat && !me.inGame && me.motion === 'walk') {
        me.set('idle', {}, 0.28);
      }
      return;
    }

    // Direct manual control cancels any seated pose / click path
    this.drift = null;
    this.outOfGame(me);
    this.aimSpot = null;
    me.path = [];
    me.arrive = null;
    me.slide = null;
    me.stand = null;
    if (me.seat) {
      const out = me.seat.out ?? place.near(me.x, me.y);
      me.x = out[0];
      me.y = out[1];
      me.seat = null;
      me.doing = null;
      me.tea = 0;
      this.barState = '';
    }

    const nx = mx / mag, ny = my / mag;
    const speed = sprint ? 2.65 : 1.55;
    const steps = Math.max(1, Math.ceil((speed * dt) / 0.08));
    const sx = (nx * speed * dt) / steps;
    const sy = (ny * speed * dt) / steps;
    let cx = me.x, cy = me.y;
    const ok = (x: number, y: number) => {
      const c = place.cell(x, y);
      return c >= 0 && place.free[c] === 1;
    };
    for (let i = 0; i < steps; i++) {
      if (ok(cx + sx, cy + sy)) { cx += sx; cy += sy; }
      else if (ok(cx + sx, cy)) cx += sx;
      else if (ok(cx, cy + sy)) cy += sy;
    }
    const moved = Math.hypot(cx - me.x, cy - me.y);
    me.x = cx;
    me.y = cy;
    const wantYaw = Math.atan2(ny, nx);
    me.yaw += turn(me.yaw, wantYaw) * (1 - Math.exp(-dt * 12));
    if (moved > 1e-4) {
      const spd = clamp(moved / Math.max(1e-4, dt), 0.9, 3.2);
      me.set('walk', { speed: spd }, 0.16);
      me.extra.speed = me.manualSpeed = spd;
    } else {
      me.set('idle', {}, 0.25);
    }

    // Walking directly into the exit door threshold steps out onto the 3D city street
    const dIn = place.d.door.in;
    const dOut = place.d.door.out;
    const distDoor = Math.hypot(me.x - dIn[0], me.y - dIn[1]);
    const outDx = dOut[0] - dIn[0], outDy = dOut[1] - dIn[1];
    const pushingOut = nx * outDx + ny * outDy > 0.25 * Math.hypot(outDx, outDy);
    if (distDoor < 0.78 && pushingOut) {
      this.doorPushTime += dt;
      if (this.doorPushTime > 0.26) {
        this.doorPushTime = 0;
        if (this.engine?.config.townOrigin) void this.stepOutToCity();
        else this.exit();
      }
    } else {
      this.doorPushTime = Math.max(0, this.doorPushTime - dt * 2);
    }
  }

  // ------------------------------------------------------------------ every frame
  update(dt: number, sky: Sky, paused: boolean): void {
    const stage = this.stage, engine = this.engine;
    if (!this.isOpen || !stage || !engine) return;

    if ((this.mode === 'city' && !this.city) || (this.mode === 'place' && !this.live) ||
        (this.mode === 'street' && !this.street)) return;
    const r = this.root.getBoundingClientRect();
    this.pace(dt, r.width * r.height);
    stage.resize(r.width, r.height, this.scale);

    if (this.street) {
      if (this.closing) return;
      this.street.update(engine, stage, this.wardrobe!, this.pov, this.keys, dt, sky.hour, sky.night, this.light);
      stage.draw(this.pov.lens(), this.light, this.street, this.enhance);
      this.syncAlertsAndClock(sky.hour);
    } else if (this.mode === 'city') {
      this.updateCity(dt, sky, paused);
    } else {
      this.updatePlace(dt, sky, paused);
    }

    this.opening++;
    if (this.opening === 3) {
      this.covering = true;
      this.veil.classList.add('clear');
    }
  }

  private updateCity(dt: number, sky: Sky, paused: boolean): void {
    const city = this.city, ts = this.townStage, engine = this.engine;
    if (!city || !ts || !engine) return;
    const step = paused ? 0 : Math.min(0.08, dt);

    if (!this.closing && !this.switching) {
      const target = engine.tick / 20;
      const simStep = paused ? 0 : Math.min(0.1, dt) * clamp(engine.gameSpeed, 0.5, 2);
      this.clock += simStep;
      if (Math.abs(target - this.clock) > 0.6) this.clock = target;
      else this.clock += (target - this.clock) * 0.05;

      const { mx, my, sprint } = this.moveInput();
      if (mx || my) this.drift = null;
      city.drive(mx, my, sprint && !this.ads, Math.min(0.08, dt), city.isSoldier ? this.yaw : undefined);
    }

    this.cameraCity(dt);
    if (!this.closing && !this.switching && !paused && this.firing && city.isSoldier && !city.myDead && city.meCooldown <= 0.001) {
      this.fireSoldierAt(0.5, 0.5);
    }
    const atmo = computeTownAtmosphere(sky.hour, sky.night);
    city.update(this.clock, Math.max(1e-4, step), atmo, this.isFirstPerson);
    if (this.isFirstPerson && !city.myDead) {
      this.pushFirstPersonViewmodel(city);
    }
    ts.draw(
      {
        eye: this.eye,
        at: this.at,
        fov: this.cityFov,
        firstPerson: this.isFirstPerson,
        viewer: this.isFirstPerson && !city.myDead ? city.me.body : undefined,
      },
      atmo,
      this.clock,
      engine,
      city.origin,
      city.traffic,
      this.enhance,
    );
    this.overlayCity(city);
    this.murmur.update(paused ? 0 : 1.4);
  }

  private updatePlace(dt: number, sky: Sky, paused: boolean): void {
    const live = this.live, stage = this.stage, engine = this.engine;
    if (!live || !stage || !engine || !this.place) return;
    if (!this.closing && !this.switching) {
      const target = engine.tick / 20;
      const step = paused ? 0 : Math.min(0.1, dt) * clamp(engine.gameSpeed, 0.5, 2);
      this.clock += step;
      if (Math.abs(target - this.clock) > 0.6) this.clock = target;
      else this.clock += (target - this.clock) * 0.05;
      const u = this.unitId === null ? undefined : engine.units.get(this.unitId);
      if (this.unitId !== null && (!u || (!u.visit?.inside && live.me && !live.me.leaving))) {
        this.close();
        return;
      }
      this.driveInPlace(Math.min(0.08, dt));
      live.mix = this.mix;
      live.tick(this.clock);
      live.update(this.clock, Math.max(1e-4, step));
      this.sky = sky;
      this.relight(false);
      if (this.place.d.tv && this.tv.draw(this.clock, lifeHour(this.clock * 20, this.hooks.daylight()), this.kids, hash(this.town!.id))) {
        stage.show(this.tv.canvas);
      }
      if (this.tv.goalAt > this.clock - 0.2 && this.town!.kind === 'kahve') {
        this.tv.goalAt -= 1;
        for (const a of live.actors) {
          if (!a.own && a.doing?.act !== 'waiter' && dice(a.who.seed, 4) > 0.4) live.gesture(a, a.seat ? 'clapping' : 'cheer', this.clock, 2.4);
        }
        const a = live.actors.find((q) => !q.own);
        if (a) live.say(a, 'GOOOL!', this.clock);
      }
    }
    this.cameraPlace(dt);
    stage.draw({ eye: this.eye, at: this.at, fov: this.isFirstPerson ? 0.92 : this.fov,
      firstPerson: this.isFirstPerson, viewer: this.isFirstPerson ? live.me?.body : undefined },
      this.light, undefined, this.enhance);
    this.overlayPlace(live);
    let talkers = 0;
    for (const a of live.actors) if (this.clock < a.talkUntil) talkers++;
    this.murmur.update(paused ? 0 : Math.min(5, talkers + (live.actors.length > 8 ? 2 : 0)));
    for (const n of live.noises.splice(0)) {
      this.murmur.play(n.kind, clamp(1.6 / (1 + Math.hypot(n.at[0] - this.at[0], n.at[1] - this.at[1]) * 0.45)));
    }
  }

  private readonly fov = 0.74;
  private get cityFov(): number {
    return this.isFirstPerson ? lerp(0.96, 0.56, this.adsBlend) : lerp(0.80, 0.58, this.adsBlend);
  }

  /** Coarser pictures on slow machines. */
  private pace(dt: number, area: number): void {
    const quality = graphics.current.quality;
    const maximum = quality === 'low' ? 1 : quality === 'medium' ? 1.25 : 1.5;
    const budget = quality === 'low' ? 1.1e6 : quality === 'medium' ? 2.1e6 : 3.4e6;
    const best = Math.min(window.devicePixelRatio || 1, maximum, Math.sqrt(budget / Math.max(1, area)));
    if (quality !== 'auto' || this.opening < 4) { this.scale = best; return; }
    this.scale = Math.min(this.scale, best);
    this.slow += dt; this.frames++;
    if (this.frames < 40) return;
    const ms = (this.slow / this.frames) * 1000; this.slow = this.frames = 0;
    if (ms > 27) this.scale = Math.min(best, Math.max(0.5, this.scale * 0.86)); else if (ms < 17.5 && this.scale < best) this.scale = Math.min(best, this.scale * 1.06);
  }

  private get enhance(): boolean {
    const q = graphics.current.quality;
    return q !== 'low' && (q !== 'auto' || this.scale >= .7);
  }

  private mix: [number, number] = [1, 0.3];
  private sky: Sky = { hour: 12, night: 0 };
  private lit: [number, number] = [-1, -1];
  private light: Light = { key: [0, 0, 1, 0], color: [1, 1, 1], soft: 3, strength: 1, reach: 9, day: 1, night: 0, exposure: 1, grade: [1, 1, 1], glow: 2, sky: [0.02, 0.025, 0.03] };

  private relight(now: boolean): void {
    const d = this.place!.d, { hour, night } = this.sky, out = d.outdoor, L = this.light;
    const lamps = smooth(0.12, 0.55, night), sun = 1 - smooth(0.1, 0.5, night);
    const low = 1 - smooth(0.12, 0.8, Math.sin(clamp((hour - 5.5) / 14) * Math.PI));
    const dayAmount = Math.max(0.0, 1 - night * 1.02) ** 1.4;
    this.mix = [d.mix.day[0] * dayAmount, lerp(d.mix.day[1], d.mix.night[1], lamps)];
    L.day = this.mix[0];
    L.night = this.mix[1];
    if (night < 0.5) {
      const k = d.key.day, w: V3 = [lerp(1, 1.08, low), lerp(1, 0.74, low), lerp(1, 0.46, low)], e = sun * lerp(1, 0.8, low);
      L.key = [...norm([k.dir![0], k.dir![1], k.dir![2] * lerp(1, 0.55, low)]), 0];
      L.color = [k.col[0] * w[0] * e, k.col[1] * w[1] * e, k.col[2] * w[2] * e];
      L.strength = 1;
      L.soft = out ? 2.2 : 3;
    } else {
      const k = d.key.night, e = smooth(0.5, 0.8, night);
      L.key = [...k.pos!, 1];
      L.color = [k.col[0] * e, k.col[1] * e, k.col[2] * e];
      L.reach = k.reach ?? 9;
      L.soft = 5;
    }
    L.exposure = out ? lerp(0.56, 1.1, night) : lerp(0.98, 1.12, night);
    const warm = low * (1 - night), w2 = out ? 1 : 0.5;
    L.grade = [lerp(1, 1.1, warm * w2), lerp(1, 0.97, warm * w2), lerp(1, 0.93, Math.max(warm, night * 0.8)) * lerp(1, 0.84, warm * w2)];
    L.glow = lerp(2.2, 3.6, night);
    const s = this.stage!.outside, e = Math.max(0.045, dayAmount);
    s.light = [1.05 * e * lerp(1, 1.06, low), 1.05 * e * lerp(1, 0.9, low), Math.max(0.1 * 1.2, 1.05 * e * lerp(1, 0.78, low))];
    if (this.live && (now || Math.abs(this.lit[0] - this.mix[0]) + Math.abs(this.lit[1] - this.mix[1]) > 0.04)) {
      this.live.mix = this.mix;
      this.live.relight();
      this.lit = [...this.mix];
    }
  }

  private cameraCity(dt: number): void {
    const city = this.city!, ts = this.townStage!, me = city.me;
    const wantAds = this.ads && city.isSoldier && !city.myDead ? 1 : 0;
    this.adsBlend += (wantAds - this.adsBlend) * (1 - Math.exp(-dt * 12));
    this.recoilPitch = Math.max(0, this.recoilPitch - dt * 2.4);

    if (this.drift) {
      const q = 1 - Math.exp(-dt * 4.0);
      const da = turn(this.yaw, this.drift.yaw);
      this.yaw += da * q;
      this.pitch += (this.drift.pitch - this.pitch) * q;
      if (Math.abs(da) < 0.01 && Math.abs(this.drift.pitch - this.pitch) < 0.015) this.drift = null;
    }
    if (city.myDead && !this.handledDeath) {
      this.handledDeath = true;
      this.firing = false;
      this.ads = false;
      this.unlockPointer();
      if (this.wantDist < 3.6) this.wantDist = 4.5;
      this.pitch = Math.max(this.pitch, 0.36);
      this.barState = '';
    }

    this.dist += (this.wantDist - this.dist) * (1 - Math.exp(-dt * 9));
    if (this.wantDist === 0 && this.dist < 0.08) this.dist = 0;

    const shake = this.cameraMotion ? city.cameraShake : 0;
    const shX = shake > 0.01 ? Math.sin(this.clock * 43) * shake * 0.14 : 0;
    const shY = shake > 0.01 ? Math.cos(this.clock * 51) * shake * 0.14 : 0;
    const shZ = shake > 0.01 ? Math.sin(this.clock * 67) * shake * 0.10 : 0;
    const effPitch = clamp(this.pitch - this.recoilPitch, -1.12, 1.15);

    if (this.isFirstPerson && !city.myDead) {
      const eyeH = city.meEyeHeight;
      const moveAmt = clamp(city.meMoveSpeed / 4.2, 0, 1) * lerp(1, 0.3, this.adsBlend);
      const bob = this.cameraMotion && moveAmt > 0.05 ? Math.sin(this.clock * (city.isMounted ? 7.0 : 8.5)) * (city.isMounted ? 0.045 : 0.03) * moveAmt : 0;
      const ex = me.x + Math.cos(this.yaw) * (city.isMounted ? 0.18 : 0.08) + shX;
      const ey = me.y + Math.sin(this.yaw) * (city.isMounted ? 0.18 : 0.08) + shY;
      const ez = me.z + eyeH + bob + shZ;
      this.eye = [ex, ey, ez];
      const cp = Math.cos(effPitch);
      this.at = [ex + Math.cos(this.yaw) * cp * 4, ey + Math.sin(this.yaw) * cp * 4, ez - Math.sin(effPitch) * 4];
      return;
    }

    const k = 1 - Math.exp(-dt * 9.5);
    // Slight over-the-shoulder right offset when aiming in 3rd-person as a soldier
    const shoulder = city.isSoldier && !city.myDead ? lerp(0.32, 0.55, this.adsBlend) : 0;
    const rx = Math.sin(this.yaw) * shoulder;
    const ry = -Math.cos(this.yaw) * shoulder;
    const target: V3 = [
      me.x + rx,
      me.y + ry,
      me.z + (city.myDead ? 0.45 : city.meEyeHeight * 0.85),
    ];
    for (let i = 0; i < 3; i++) this.at[i] += (target[i] - this.at[i]) * k;
    const cp = Math.cos(effPitch);
    const rawEye: V3 = [
      this.at[0] - Math.cos(this.yaw) * cp * this.dist + shX,
      this.at[1] - Math.sin(this.yaw) * cp * this.dist + shY,
      this.at[2] + Math.sin(effPitch) * this.dist + shZ,
    ];
    this.eye = ts.collider.clampCameraArm(this.at, rawEye, city.engine, city.origin);
  }

  /** Renders the soldier's 3D weapon & offhand shield in 1st-person camera space with walk bob, ADS sights, recoil, and slash sweep! */
  private pushFirstPersonViewmodel(city: CityLive): void {
    const ts = this.townStage;
    if (!ts) return;
    const spec = city.meSpec;
    const weaponR: CombatMeshId | 'none' =
      spec.weaponR !== 'none' ? spec.weaponR : !city.isSoldier && city.meAttackAge < 0.72 ? 'pickaxe' : 'none';
    const weaponL = spec.weaponL;
    if (weaponR === 'none' && weaponL === 'none') return;

    const camF = norm(sub(this.at, this.eye));
    let camR = cross(camF, [0, 0, 1]);
    if (Math.hypot(camR[0], camR[1], camR[2]) < 1e-4) camR = cross(camF, [1, 0, 0]);
    camR = norm(camR);
    const camU = cross(camR, camF);

    const ads = this.adsBlend;
    const rec = city.recoil;
    const moveAmt = clamp(city.meMoveSpeed / 4.2, 0, 1) * lerp(1, 0.25, ads);
    const bobPh = this.clock * (city.isMounted ? 7.0 : 8.5);
    const bobR = Math.sin(bobPh) * 0.016 * moveAmt;
    const bobU = Math.abs(Math.cos(bobPh)) * 0.018 * moveAmt;

    const activeAtkDur = Math.min(0.62, Math.max(0.28, city.meReloadDur * 0.78));
    const atkT = city.meAttackAge < activeAtkDur ? clamp(city.meAttackAge / activeAtkDur, 0, 1) : 1;
    const swing = atkT < 1 ? Math.sin(atkT * Math.PI) : 0;
    const items = ts.combat.items;
    const team = city.meTeamColor;

    // 1. Right-hand weapon (firearm, crossbow, javelin, sword, spear, halberd, staff, pickaxe)
    if (weaponR === 'rifle' || weaponR === 'mg' || weaponR === 'hand_cannon' || weaponR === 'crossbow') {
      const isMg = weaponR === 'mg';
      const fwd = lerp(0.42, 0.34, ads) - rec * (isMg ? 0.055 : 0.078);
      const right = lerp(isMg ? 0.24 : 0.21, 0.012, ads) + bobR;
      const up = lerp(isMg ? -0.24 : -0.21, weaponR === 'crossbow' ? -0.12 : -0.142, ads) - bobU + rec * 0.012;
      const pitch = lerp(0.02, 0, ads) + rec * (isMg ? 0.08 : 0.14);
      const yaw = lerp(0.03, 0, ads);
      const scale = isMg ? 0.70 : 0.78;
      items.push({
        mesh: weaponR,
        model: buildViewmodelTransform(this.eye, camF, camR, camU, fwd, right, up, pitch, yaw, 0, scale),
        teamColor: team,
        castShadow: false,
      });
    } else if (weaponR === 'javelin') {
      const fwd = lerp(0.32, 0.26, ads) + swing * 0.38 - rec * 0.06;
      const right = lerp(0.24, 0.14, ads) + bobR;
      const up = lerp(-0.08, -0.05, ads) - bobU;
      const pitch = -0.05 + swing * 0.16;
      items.push({
        mesh: 'javelin',
        model: buildViewmodelTransform(this.eye, camF, camR, camU, fwd, right, up, pitch, 0.05, 0, 0.72),
        teamColor: team,
        castShadow: false,
      });
    } else if (weaponR !== 'none') {
      const isPolearm = weaponR === 'spear' || weaponR === 'halberd';
      const isHeavy = weaponR === 'greatsword' || weaponR === 'staff';
      const scale = isPolearm || weaponR === 'staff' ? 0.54 : isHeavy ? 0.62 : 0.76;
      if (isPolearm) {
        // Polearm thrusts cleanly forward along crosshair
        const fwd = 0.44 + swing * 0.44;
        const right = 0.25 - swing * 0.08 + bobR;
        const up = -0.34 - bobU;
        const pitch = lerp(-0.48, -1.32, swing);
        items.push({
          mesh: weaponR,
          model: buildViewmodelTransform(this.eye, camF, camR, camU, fwd, right, up, pitch, 0.12, -0.1, scale),
          teamColor: team,
          castShadow: false,
        });
      } else {
        // Sword / Scimitar / Club / Staff / Pickaxe sweeps diagonally down-left across the screen!
        const fwd = 0.48 + swing * 0.22;
        const right = 0.26 - swing * 0.44 + bobR;
        const up = -0.35 + Math.sin(atkT * Math.PI * 2) * (atkT < 1 ? 0.09 : 0) - bobU;
        const pitch = -0.34 - swing * 1.12;
        const yaw = 0.14 + swing * 0.82;
        const roll = -0.16 + swing * 0.62;
        items.push({
          mesh: weaponR,
          model: buildViewmodelTransform(this.eye, camF, camR, camU, fwd, right, up, pitch, yaw, roll, scale),
          teamColor: team,
          castShadow: false,
        });
      }
    }

    // 2. Left-hand Bow (+ notched 3D arrow!) OR Offhand Shield
    if (weaponL === 'bow' || weaponL === 'longbow') {
      const isLong = weaponL === 'longbow';
      const fwd = lerp(0.50, 0.42, ads) - rec * 0.04;
      const right = lerp(-0.18, -0.06, ads) + bobR * 0.8;
      const up = lerp(-0.12, -0.08, ads) - bobU * 0.8;
      const roll = lerp(0.24, 0.10, ads);
      const scale = isLong ? 0.56 : 0.68;
      items.push({
        mesh: weaponL,
        model: buildViewmodelTransform(this.eye, camF, camR, camU, fwd, right, up, 0, 0.04, roll, scale),
        teamColor: team,
        castShadow: false,
      });
      // Show notched 3D arrow whenever ready / drawing!
      if (city.meCooldown <= city.meReloadDur * 0.65) {
        const pull = lerp(0.06, 0.14, ads);
        items.push({
          mesh: 'arrow',
          model: buildViewmodelTransform(this.eye, camF, camR, camU, fwd + 0.04 - pull, right + 0.04, up + 0.015, 0, 0.02, 0, 0.72),
          teamColor: team,
          castShadow: false,
        });
      }
    } else if (weaponL !== 'none') {
      // Offhand shield (round_shield / kite_shield / buckler) raised tighter on ADS guard!
      const fwd = lerp(0.46, 0.42, ads);
      const right = lerp(-0.35, -0.22, ads) - bobR * 0.6;
      const up = lerp(-0.28, -0.16, ads) - bobU * 0.6;
      const yaw = Math.PI * 0.5 - lerp(0.36, 0.15, ads);
      items.push({
        mesh: weaponL,
        model: buildViewmodelTransform(this.eye, camF, camR, camU, fwd, right, up, 0.05, yaw, 0, 0.65),
        teamColor: team,
        castShadow: false,
      });
    }
  }

  /** Raycasts from the 3D FPS crosshair against hostile units, siege, buildings, and ground (or injured allies for Monk). */
  private raycastAim(sx: number, sy: number): AimHit {
    const city = this.city!;
    const stage = this.stage!;
    const o = this.eye;
    const d = stage.ray({ eye: this.eye, at: this.at, fov: this.cityFov }, sx, sy);

    let bestT = 132;
    let bestHit: AimHit | null = null;

    const hitCyl = (cx: number, cy: number, r: number, z0: number, z1: number): number => {
      const a = d[0] * d[0] + d[1] * d[1];
      const ox = o[0] - cx, oy = o[1] - cy;
      const b = ox * d[0] + oy * d[1];
      const c = ox * ox + oy * oy - r * r;
      const q = b * b - a * c;
      if (q < 0 || a < 1e-6) return Infinity;
      const s = Math.sqrt(q);
      for (const t of [(-b - s) / a, (-b + s) / a]) {
        if (t > 0.35) {
          const z = o[2] + d[2] * t;
          if (z >= z0 && z <= z1) return t;
        }
      }
      return Infinity;
    };

    const hitBox = (cx: number, cy: number, hx: number, hy: number, z0: number, z1: number): number => {
      let tmin = 0.4, tmax = bestT;
      const axes: Array<[number, number, number, number]> = [
        [o[0], d[0], cx - hx, cx + hx],
        [o[1], d[1], cy - hy, cy + hy],
        [o[2], d[2], z0, z1],
      ];
      for (let i = 0; i < 3; i++) {
        const [orig, dir, lo, hi] = axes[i];
        if (Math.abs(dir) < 1e-6) {
          if (orig < lo || orig > hi) return Infinity;
        } else {
          let t1 = (lo - orig) / dir;
          let t2 = (hi - orig) / dir;
          if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) return Infinity;
        }
      }
      return tmin;
    };

    // 1. Human & mounted units (generous hitbox so leading moving targets feels great!)
    for (const n of city.npcs.values()) {
      const wantHeal = city.meIsMonk && !n.isHostile && n.hp < n.maxHp;
      if (!n.isHostile && !wantHeal) continue;
      const r = n.spec.kind === 'mounted' ? 0.92 : 0.62;
      const z1 = n.actor.z + (n.spec.kind === 'mounted' ? 2.75 : 2.05);
      const t = hitCyl(n.actor.x, n.actor.y, r, n.actor.z - 0.1, z1);
      if (t < bestT) {
        bestT = t;
        bestHit = {
          x: n.actor.x,
          y: n.actor.y,
          z: n.actor.z + (n.spec.kind === 'mounted' ? 1.65 : 1.15),
          dist: Math.hypot(n.actor.x - city.me.x, n.actor.y - city.me.y),
          targetId: n.unitId,
          targetKind: 'unit',
          label: n.spec.displayName,
          hp: n.hp,
          maxHp: n.maxHp,
          isHostile: n.isHostile,
        };
      }
    }

    // 2. Hostile siege engines
    if (!city.meIsMonk) {
      for (const s of city.sieges.values()) {
        if (!s.isHostile) continue;
        const t = hitCyl(s.x, s.y, 1.75, s.z - 0.1, s.z + 3.8);
        if (t < bestT) {
          bestT = t;
          bestHit = {
            x: s.x,
            y: s.y,
            z: s.z + 1.2,
            dist: Math.hypot(s.x - city.me.x, s.y - city.me.y),
            targetId: s.unitId,
            targetKind: 'unit',
            label: s.spec.displayName,
            hp: s.hp,
            maxHp: s.maxHp,
            isHostile: true,
          };
        }
      }

      // 3. Hostile buildings
      const humanTeam = city.engine.players[city.engine.humanPlayerId]?.team ?? 0;
      for (const b of city.engine.buildings.values()) {
        if (b.hp <= 0) continue;
        const owner = city.engine.players[b.ownerId];
        if (!owner || owner.team === humanTeam) continue;
        const [bx, by] = buildingCityAnchor(b, city.origin);
        if ((bx - city.me.x) ** 2 + (by - city.me.y) ** 2 > 130 * 130) continue;
        const hx = Math.max(1.2, b.size * METRES_PER_TILE * 0.45);
        const hy = Math.max(1.2, b.sizeY * METRES_PER_TILE * 0.45);
        const t = hitBox(bx, by, hx, hy, city.me.z - 1, city.me.z + 6.5);
        if (t < bestT) {
          bestT = t;
          bestHit = {
            x: o[0] + d[0] * t,
            y: o[1] + d[1] * t,
            z: o[2] + d[2] * t,
            dist: Math.hypot(bx - city.me.x, by - city.me.y),
            targetId: b.id,
            targetKind: 'building',
            label: b.type.replace(/_/g, ' '),
            hp: b.hp,
            maxHp: b.maxHp,
            isHostile: true,
          };
        }
      }
    }

    if (bestHit) return bestHit;

    // 4. Fallback: ground plane intersection along the crosshair ray
    let gt = 60;
    if (d[2] < -0.015) {
      gt = clamp((city.me.z - o[2]) / d[2], 1.5, 115);
    }
    const gx = o[0] + d[0] * gt;
    const gy = o[1] + d[1] * gt;
    return {
      x: gx,
      y: gy,
      z: city.me.z,
      dist: Math.hypot(gx - city.me.x, gy - city.me.y),
      targetId: null,
      targetKind: 'ground',
      label: '',
      hp: 0,
      maxHp: 0,
      isHostile: false,
    };
  }

  /** Fires / swings / heals directly at screen coordinate (sx, sy) along the 3D aim ray. */
  private fireSoldierAt(sx: number, sy: number): void {
    const city = this.city;
    if (!city || city.myDead || !city.isSoldier || !this.stage) return;
    const hit = this.raycastAim(sx, sy);
    const aimYaw = Math.atan2(hit.y - city.me.y, hit.x - city.me.x);
    const res = city.fireDirect(hit.x, hit.y, hit.z, hit.targetId, hit.targetKind, aimYaw);
    if (res.fired && res.kind === 'ranged') {
      const w = city.meSpec.weaponR;
      const kick = w === 'hand_cannon' ? 0.045 : w === 'rifle' ? 0.026 : w === 'mg' ? 0.015 : 0.01;
      this.recoilPitch = Math.min(0.14, this.recoilPitch + kick * lerp(1, 0.55, this.adsBlend));
    }
  }

  private cameraPlace(dt: number): void {
    const place = this.place!, live = this.live!, d = place.d, me = live.me;
    if (this.drift) {
      const q = 1 - Math.exp(-dt * 1.5), a = turn(this.yaw, this.drift.yaw);
      this.yaw += a * q;
      this.pitch += (this.drift.pitch - this.pitch) * q;
      if (Math.abs(a) < 0.01) this.drift = null;
    }
    this.dist += (this.wantDist - this.dist) * (1 - Math.exp(-dt * 8));
    if (this.wantDist === 0 && this.dist < 0.08) this.dist = 0;

    // “İçeri bak” opens the room without a worker. Walk the navigation grid
    // independently so the camera never collapses onto its own orbit target.
    if (this.isFirstPerson && !me) {
      const cam = this.pov;
      if (!this.observingRoom) {
        cam.start(...place.near(...d.door.in), d.door.yaw);
        this.yaw = cam.yaw;
        this.pitch = cam.pitch;
        this.observingRoom = true;
      }
      cam.yaw = this.yaw;
      cam.pitch = this.pitch;
      cam.turn(this.keys, dt);
      this.yaw = cam.yaw;
      this.pitch = cam.pitch;
      const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.65 : 1.36;
      const [x, y] = walkStep(cam.x, cam.y, cam.yaw, this.keys, speed * Math.min(dt, 0.08), (x, y) =>
        place.free[place.cell(x, y)] === 1 && live.actors.every(a =>
          a.hidden || a.gone || Math.hypot(x - a.x, y - a.y) >= Math.min(0.43, Math.hypot(cam.x - a.x, cam.y - a.y))));
      cam.move(x, y, dt);
      const lens = cam.lens();
      this.eye = lens.eye;
      this.at = lens.at;
      return;
    }
    this.observingRoom = false;
    if (this.isFirstPerson && me) {
      const eyeH = me.seat ? 1.18 : me.doing?.act === 'floorPlay' ? 0.68 : me.height;
      const bob = this.cameraMotion && me.motion === 'walk' ? Math.sin(me.mt * 7.5) * 0.025 : 0;
      const ex = me.x + Math.cos(this.yaw) * 0.06;
      const ey = me.y + Math.sin(this.yaw) * 0.06;
      const ez = me.z + eyeH + bob;
      this.eye = [ex, ey, ez];
      const cp = Math.cos(this.pitch);
      this.at = [ex + Math.cos(this.yaw) * cp * 4, ey + Math.sin(this.yaw) * cp * 4, ez - Math.sin(this.pitch) * 4];
      return;
    }

    const k = 1 - Math.exp(-dt * 4.8);
    const mid: V3 = d.outdoor ? [0, 0, 0.9] : [d.size[0] / 2, d.size[1] / 2, 0.9];
    const w = clamp((this.dist - 2.2) / 7) * (d.outdoor ? 0.12 : 0.42);
    const z = me ? (me.seat ? 0.92 : me.doing?.act === 'floorPlay' ? 0.5 : me.height * 0.72) : 0.9;
    const to: V3 = me ? [lerp(me.x, mid[0], w), lerp(me.y, mid[1], w), z] : mid;
    for (let i = 0; i < 3; i++) this.at[i] += (to[i] - this.at[i]) * k;
    const c = Math.cos(this.pitch);
    const ez = Math.max(0.25, this.at[2] + Math.sin(this.pitch) * this.dist);
    this.eye = [this.at[0] - Math.cos(this.yaw) * c * this.dist, this.at[1] - Math.sin(this.yaw) * c * this.dist, ez];
  }

  // ------------------------------------------------------------------ pointing & interaction
  private findInCity(x: number, y: number): Target | null {
    const city = this.city, stage = this.stage;
    if (!city || !stage) return null;
    const o = this.eye, d = stage.ray({ eye: this.eye, at: this.at, fov: this.cityFov }, x, y);
    let best: Target | null = null, bt = city.isSoldier ? 95 : 18;
    const post = (cx: number, cy: number, r: number, z0: number, z1: number): number => {
      const a = d[0] * d[0] + d[1] * d[1], ox = o[0] - cx, oy = o[1] - cy;
      const b = ox * d[0] + oy * d[1], c = ox * ox + oy * oy - r * r, q = b * b - a * c;
      if (q < 0 || a < 1e-6) return Infinity;
      const s = Math.sqrt(q);
      for (const t of [(-b - s) / a, (-b + s) / a]) {
        if (t > 0.15) { const z = o[2] + d[2] * t; if (z > z0 && z < z1) return t; }
      }
      return Infinity;
    };

    for (const n of city.npcs.values()) {
      const h = n.actor.head();
      const hitZ1 = n.spec.kind === 'mounted' ? h[2] + 0.35 : h[2] + 0.25;
      const t = post(n.actor.x, n.actor.y, n.spec.kind === 'mounted' ? 0.72 : 0.48, n.actor.z, hitZ1);
      if (t < bt) {
        bt = t;
        const hpLabel = `${Math.ceil(n.hp)}/${Math.ceil(n.maxHp)}`;
        best = {
          kind: 'person',
          a: n.actor,
          at: [h[0], h[1], hitZ1],
          label: n.isHostile
            ? `🎯 ${n.spec.displayName} (${hpLabel} HP)`
            : n.isFriendlyControllable
              ? n.isFriendlyVillager
                ? `👷 ${n.actor.who.name} (R: Kontrol et)`
                : `🪖 ${n.spec.displayName} (${hpLabel} HP · R: Kontrol et)`
              : n.isCombat
                ? `🛡️ ${n.spec.displayName} (${hpLabel} HP)`
                : `Konuş: ${n.actor.who.call}`,
          unitId: n.unitId,
          friendlyVillager: n.isFriendlyVillager,
          friendlyControllable: n.isFriendlyControllable,
          hostile: n.isHostile,
        };
      }
    }
    if (!city.isSoldier) {
      for (const dr of city.doors) {
        if (Math.hypot(dr.x - city.me.x, dr.y - city.me.y) > 16) continue;
        const t = post(dr.x, dr.y, 0.85, 0, 2.5);
        if (t < bt) {
          bt = t;
          best = {
            kind: 'door',
            at: [dr.x, dr.y, 1.5],
            label: `${DOOR_ICON[dr.place.kind]} ${DOOR_ACTION[dr.place.kind]} (${dr.place.name})`,
            cityDoor: dr,
          };
        }
      }
    }
    return best;
  }

  private findInPlace(x: number, y: number): Target | null {
    const live = this.live, place = this.place, stage = this.stage;
    if (!live || !place || !stage) return null;
    const o = this.eye, d = stage.ray({ eye: this.eye, at: this.at, fov: this.isFirstPerson ? 0.92 : this.fov }, x, y);
    let best: Target | null = null, bt = 1e9;
    const post = (cx: number, cy: number, r: number, z0: number, z1: number): number => {
      const a = d[0] * d[0] + d[1] * d[1], ox = o[0] - cx, oy = o[1] - cy, b = ox * d[0] + oy * d[1], c = ox * ox + oy * oy - r * r, q = b * b - a * c;
      if (q < 0 || a < 1e-6) return Infinity;
      const s = Math.sqrt(q);
      for (const t of [(-b - s) / a, (-b + s) / a]) if (t > 0.1) { const z = o[2] + d[2] * t; if (z > z0 && z < z1) return t; }
      const top = (z1 - o[2]) / d[2];
      if (top > 0 && Math.hypot(o[0] + d[0] * top - cx, o[1] + d[1] * top - cy) < r) return top;
      return Infinity;
    };
    const kind = this.town!.kind, D = place.d;
    for (const a of live.actors) {
      if (a === live.me || a.gone || a.hidden) continue;
      const lying = a.motion === 'sleep' || a.motion === 'lieTV', h = a.head();
      const t = post((a.x + h[0]) / 2, (a.y + h[1]) / 2, lying ? 0.45 : 0.3, 0.1, h[2] + 0.18);
      if (t < bt) {
        bt = t;
        best = {
          kind: 'person',
          a,
          at: [h[0], h[1], h[2] + 0.2],
          label: a.doing?.act === 'sleep' ? `${a.who.name} uyuyor` : `Konuş: ${kind === 'ev' && !this.guest ? (a.who.key.endsWith('/w') ? a.who.name : a.who.key.endsWith('/e') ? (a.who.female ? 'Anne' : 'Baba') : a.who.name) : a.who.call}`,
        };
      }
    }
    if (!live.me) return best;
    for (const s of D.seats) {
      if (live.actors.some((a) => a.seat === s && a !== live.me)) continue;
      const t = post(s.p[0], s.p[1], s.style === 'bed' ? 0.6 : 0.3, 0.15, s.h + (s.chair ? 0.42 : 0.25));
      if (t < bt - 0.05) {
        bt = t;
        best = { kind: 'seat', s, at: [s.p[0], s.p[1], s.h + 0.25], label: live.me.seat === s ? '' : s.style === 'bed' ? 'Uzan, biraz uyu' : s.style === 'sofa' && D.tv ? 'Otur, televizyon izle' : 'Buraya otur' };
      }
    }
    for (const s of D.stands) {
      if (live.actors.some((a) => a.stand === s && a !== live.me) || ['seller', 'counter', 'counterfront2'].includes(s.role)) continue;
      const names: Record<string, string> = { browse: kind === 'pazar' || kind === 'manav' ? 'Tezgâha bak' : kind === 'kafe' ? 'Göz at' : 'Raflara bak', counterfront: kind === 'kahve' || kind === 'bahce' ? 'Ocağa git' : kind === 'kafe' ? 'Sipariş ver' : 'Kasaya git', stove: 'Sobada ısın', window: 'Dışarı bak', tv: 'Ayakta maç izle', cook: 'Yemeğe bak', wash: 'Bulaşığa yardım et', prep: 'Mutfakta yardım et', dust: 'Toz al', floor: 'Çocuklarla oyna', tvfloor: 'Yere otur', player: 'Oyuna katıl', keeper: 'Oyuna katıl', freethrow: 'Şut at', watch: 'Kenardan izle', wall: 'Burada dur', shelf: 'Ekmeklere bak' };
      if (!names[s.role] || (kind !== 'ev' && (s.role === 'cook' || s.role === 'wash'))) continue;
      const fx = s.p[0] + Math.cos(s.yaw) * 0.45, fy = s.p[1] + Math.sin(s.yaw) * 0.45;
      const t = post(fx, fy, 0.42, 0, s.role === 'floor' || s.role === 'tvfloor' ? 0.25 : 1.25);
      if (t < bt - 0.05) { bt = t; best = { kind: 'stand', s, at: [fx, fy, 1.2], label: names[s.role] }; }
    }
    {
      const [x0, y0] = D.door.in;
      const t = post((x0 + D.door.out[0]) / 2, (y0 + D.door.out[1]) / 2, 0.55, 0, 2.05);
      if (t < bt) { bt = t; best = { kind: 'door', at: [x0, y0, 1.6], label: 'Sokağa çık' }; }
    }
    if (d[2] < -0.01) {
      const t = -o[2] / d[2], fx = o[0] + d[0] * t, fy = o[1] + d[1] * t;
      if (t < bt && fx > D.bounds[0][0] && fx < D.bounds[1][0] && fy > D.bounds[0][1] && fy < D.bounds[1][1]) {
        best = { kind: 'floor', at: [fx, fy, 0], label: '' };
      }
    }
    return best;
  }

  private interactPrimary(): void {
    if (this.closing || this.switching) return;
    if (this.mode === 'city' && this.city) {
      if (this.city.myDead) return;
      if (this.city.isSoldier) {
        // [E] as a soldier chats with nearby friendly townsfolk/allies or fires at aimed enemy
        const nearP = this.city.nearestPerson(this.yaw, 4.0);
        if (nearP && !nearP.isHostile) {
          this.city.chatWith(nearP.actor);
          return;
        }
        this.fireSoldierAt(0.5, 0.5);
        return;
      }
      // Check center crosshair target first when locked (villager)
      if (this.locked) {
        const aim = this.findInCity(0.5, 0.5);
        if (aim?.kind === 'door' && aim.cityDoor && Math.hypot(aim.cityDoor.x - this.city.me.x, aim.cityDoor.y - this.city.me.y) < 7.5) {
          void this.enterPlaceFromCity(aim.cityDoor);
          return;
        }
        if (aim?.kind === 'person' && Math.hypot(aim.a.x - this.city.me.x, aim.a.y - this.city.me.y) < 5.5) {
          if (aim.hostile) this.city.selfDefend(aim.unitId);
          else this.city.chatWith(aim.a);
          return;
        }
      }
      const door = this.city.nearestDoor(this.yaw, 4.4);
      if (door) { void this.enterPlaceFromCity(door); return; }
      const person = this.city.nearestPerson(this.yaw, 3.8);
      if (person) {
        if (person.isHostile) this.city.selfDefend(person.unitId);
        else this.city.chatWith(person.actor);
        return;
      }
      return;
    }

    // Place mode [E] interaction
    const live = this.live, place = this.place, me = live?.me;
    if (!live || !place || !me || me.leaving) return;
    const aim = this.locked ? this.findInPlace(0.5, 0.5) : null;
    if (aim && aim.kind !== 'floor') {
      this.applyPlaceTarget(aim);
      return;
    }
    const [dx, dy] = place.d.door.in;
    if (Math.hypot(me.x - dx, me.y - dy) < 2.2) {
      this.exit();
      return;
    }
    let bestP: Actor | null = null, bestD = 2.6;
    for (const a of live.actors) {
      if (a === me || a.gone || a.hidden) continue;
      const d = Math.hypot(a.x - me.x, a.y - me.y);
      if (d < bestD) { bestD = d; bestP = a; }
    }
    if (bestP) { this.talkTo(bestP); return; }
    let bestS: Seat | null = null, bestSD = 2.0;
    for (const s of place.d.seats) {
      if (live.actors.some((a) => a.seat === s)) continue;
      const d = Math.hypot(s.p[0] - me.x, s.p[1] - me.y);
      if (d < bestSD) { bestSD = d; bestS = s; }
    }
    if (bestS) this.sit(bestS);
  }

  private applyPlaceTarget(t: Target): void {
    if (t.kind === 'person') this.talkTo(t.a);
    else if (t.kind === 'seat') this.sit(t.s);
    else if (t.kind === 'stand') { if (t.s.role === 'counterfront') this.counter(t.s); else this.stand(t.s); }
    else if (t.kind === 'door') this.exit();
  }

  private click(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    const sx = (e.clientX - r.left) / r.width;
    const sy = (e.clientY - r.top) / r.height;

    if (this.mode === 'city' && this.city) {
      if (this.city.myDead) return;
      if (this.city.isSoldier) {
        // Unlocked soldier left-click fires straight at the clicked enemy/point!
        this.fireSoldierAt(sx, sy);
        return;
      }
      const t = this.findInCity(sx, sy);
      if (t?.kind === 'door' && t.cityDoor) {
        void this.enterPlaceFromCity(t.cityDoor);
        return;
      }
      if (t?.kind === 'person') {
        if (t.hostile) this.city.selfDefend(t.unitId);
        else this.city.chatWith(t.a);
        return;
      }
      // Clicking open space in the 3D city locks mouse for immediate FPS mouse-look!
      this.lockPointer();
      return;
    }

    const t = this.findInPlace(sx, sy), live = this.live;
    if (!t || !live?.me || live.me.leaving) {
      if (this.isFirstPerson) this.lockPointer();
      return;
    }
    if (t.kind === 'floor') {
      if (this.isFirstPerson) {
        this.lockPointer();
      } else {
        this.walk(t.at[0], t.at[1]);
        this.mark(e.clientX - r.left, e.clientY - r.top);
      }
    } else {
      this.applyPlaceTarget(t);
    }
  }

  private mark(x: number, y: number): void {
    const m = document.createElement('i');
    m.className = 'inside-mark';
    m.style.left = `${x}px`;
    m.style.top = `${y}px`;
    this.root.append(m);
    window.setTimeout(() => m.remove(), 650);
  }

  counter(s: Stand, what?: string): void {
    const live = this.live!, kind = this.town!.kind;
    const wish = what ?? (kind === 'firin' ? 'İki ekmek alayım.' : kind === 'bakkal' ? 'Bunları alayım, bir de ekmek.' : kind === 'manav' ? 'İki kilo domates lütfen.' : kind === 'kafe' ? 'Bir filtre kahve lütfen.' : 'Bir çay alayım.');
    this.stand(s, 'stand', () => {
      const me = live.me!, k = live.keeper();
      live.say(me, wish, live.now);
      if (!k) return;
      live.lookAt(me, k.head(), live.now, 5);
      live.lookAt(k, me.head(), live.now, 4);
      live.after(1.9, () => {
        live.say(k, kind === 'kafe' ? 'Hemen hazırlıyorum.' : 'Buyur, afiyet olsun.', live.now);
        live.gesture(k, 'hand2', live.now, 1.7);
        live.gesture(me, 'hand2', live.now, 1.7);
      });
      live.after(3.6, () => {
        if (kind === 'firin' || kind === 'bakkal' || kind === 'manav') { if (me.doing) me.doing.bags = true; me.held = 'poset'; }
        live.say(me, kind === 'kahve' || kind === 'kafe' || kind === 'bahce' ? 'Eline sağlık.' : 'Bereket versin.', live.now);
        this.barState = '';
      });
    });
  }

  // ------------------------------------------------------------------ Overlays: City Mode
  private overlayCity(city: CityLive): void {
    const st = this.stage!, r = this.root.getBoundingClientRect(), W = r.width, H = r.height;

    // Update dynamic district name in top-left badge
    const distName = districtName(city.me.x, city.me.y);
    if (distName !== this.cityDistrict) {
      this.cityDistrict = distName;
      this.heading();
    }

    // Speech bubbles
    this.syncBubbles(city.bubbles, city.me, W, H);

    // Tactical soldier crosshair + hitmarker + aimed target readout
    const showCombatReticle = city.isSoldier && !city.myDead;
    const showReticle = (showCombatReticle || this.locked) && this.isOpen;
    this.reticle.classList.toggle('on', showReticle);
    this.reticle.classList.toggle('combat', showCombatReticle);
    this.reticle.classList.toggle('ads', showCombatReticle && this.adsBlend > 0.35);
    if (showCombatReticle) {
      const gap = Math.round(lerp(7, 3, this.adsBlend) + city.recoil * 9);
      this.reticle.style.setProperty('--gap', `${gap}px`);
      const aim = this.raycastAim(0.5, 0.5);
      const hasTarget = aim.targetId !== null && aim.label !== '';
      this.reticle.classList.toggle('target-hostile', hasTarget && aim.isHostile);
      this.reticle.classList.toggle('target-ally', hasTarget && !aim.isHostile);
      const infoText = hasTarget
        ? `${aim.isHostile ? '⚔️' : '💚'} ${aim.label} · ${Math.ceil(aim.hp)}/${Math.ceil(aim.maxHp)} HP · ${Math.round(aim.dist)}m`
        : '';
      if (infoText !== this.lastAimInfoText) {
        this.lastAimInfoText = infoText;
        this.aimInfo.textContent = infoText;
        this.aimInfo.classList.toggle('on', infoText !== '');
        this.aimInfo.classList.toggle('hostile', hasTarget && aim.isHostile);
        this.aimInfo.classList.toggle('ally', hasTarget && !aim.isHostile);
      }
    } else if (this.lastAimInfoText !== '') {
      this.lastAimInfoText = '';
      this.aimInfo.textContent = '';
      this.aimInfo.classList.remove('on', 'hostile', 'ally');
      this.reticle.classList.remove('target-hostile', 'target-ally');
    }

    // Hitmarker X flash on hit (white/crimson) or kill (gold!)
    const hm = clamp(city.hitMarker, 0, 1);
    if (hm > 0.02) {
      this.hitMark.style.opacity = hm.toFixed(2);
      this.hitMark.classList.toggle('kill', city.hitMarkerKill);
      const sc = 0.85 + hm * 0.35;
      this.hitMark.style.transform = `translate(-50%,-50%) scale(${sc.toFixed(2)})`;
    } else if (this.hitMark.style.opacity !== '0') {
      this.hitMark.style.opacity = '0';
    }

    // Floating combat HP plates on nearby enemies & actively fighting / wounded soldiers
    const activeTags = new Set<number>();
    for (let i = 0; i < city.overheadTags.length; i++) {
      const tg = city.overheadTags[i];
      const [px, py, front] = st.project([tg.x, tg.y, tg.z]);
      if (!front || px < 0.02 || px > 0.98 || py < 0.04 || py > 0.92) continue;
      activeTags.add(tg.id);
      let rec = this.unitTagEls.get(tg.id);
      if (!rec) {
        const el = document.createElement('div');
        el.className = `inside-utag${tg.isHostile ? ' hostile' : ''}`;
        const head = document.createElement('div');
        head.className = 'inside-utag-head';
        const dot = document.createElement('i');
        dot.style.background = tg.teamHex;
        const name = document.createElement('span');
        name.textContent = tg.name;
        head.append(dot, name);
        const bar = document.createElement('div');
        bar.className = 'inside-utag-bar';
        const fill = document.createElement('span');
        bar.append(fill);
        el.append(head, bar);
        this.unitTagBox.append(el);
        rec = { el, fill, name };
        this.unitTagEls.set(tg.id, rec);
      }
      const pct = clamp(tg.maxHp > 0 ? (tg.hp / tg.maxHp) * 100 : 100, 0, 100);
      rec.fill.style.width = `${pct.toFixed(0)}%`;
      rec.fill.style.background = tg.isHostile ? '#ef4444' : pct < 40 ? '#f59e0b' : '#22c55e';
      rec.el.classList.toggle('attacking', tg.attacking);
      rec.el.style.transform = `translate(-50%,-100%) translate(${(px * W).toFixed(1)}px,${(py * H).toFixed(1)}px)`;
    }
    for (const [id, rec] of this.unitTagEls) {
      if (!activeTags.has(id)) {
        rec.el.remove();
        this.unitTagEls.delete(id);
      }
    }

    // Crimson directional hit vignette when controlled unit takes damage
    const vAlpha = clamp(city.myHitVignette, 0, 1);
    if (vAlpha > 0.01) {
      const rel = turn(this.yaw, city.myHitWorldYaw);
      const sx = clamp(50 - Math.sin(rel) * 35, 15, 85);
      const sy = clamp(50 - Math.cos(rel) * 28, 18, 82);
      this.hitOverlay.style.opacity = vAlpha.toFixed(2);
      this.hitOverlay.style.background = `radial-gradient(circle at ${sx.toFixed(0)}% ${sy.toFixed(0)}%, transparent 38%, rgba(195,24,24,0.72) 100%)`;
    } else if (this.hitOverlay.style.opacity !== '0') {
      this.hitOverlay.style.opacity = '0';
    }

    // Player survival / Soldier tactical combat card (bottom-left)
    const showHp = city.unitId !== null || city.myDead || city.nearbyHostileCount > 0;
    const readyPct = city.meReloadDur > 0 ? Math.round(clamp(1 - city.meCooldown / city.meReloadDur, 0, 1) * 100) : 100;
    const roleLabel = city.isSoldier ? city.meSpec.displayName : city.me.who.name;
    const hpKey = `${showHp ? 1 : 0}|${city.isSoldier ? 1 : 0}|${Math.ceil(city.myHp)}/${Math.ceil(city.myMaxHp)}|${city.myDead ? 1 : 0}|${city.nearbyHostileCount}|${roleLabel}|${city.meKills}|${Math.round(readyPct / 5)}`;
    if (hpKey !== this.hpState) {
      this.hpState = hpKey;
      this.hpBox.classList.toggle('on', showHp);
      this.hpBox.classList.toggle('soldier', city.isSoldier);
      if (showHp) {
        const pct = clamp(city.myMaxHp > 0 ? (city.myHp / city.myMaxHp) * 100 : 0, 0, 100);
        const col = city.myDead ? '#991b1b' : pct > 55 ? '#22c55e' : pct > 28 ? '#f59e0b' : '#ef4444';
        const icon = city.myDead
          ? '☠️'
          : !city.isSoldier
            ? '👷'
            : city.meIsMonk
              ? '⛑️'
              : city.isMounted
                ? '🐎'
                : city.meIsRanged
                  ? '🎯'
                  : '⚔️';
        const row = document.createElement('div');
        row.className = 'inside-hp-row';
        const who = document.createElement('b');
        who.textContent = city.myDead ? `☠️ ${roleLabel} düştü!` : `${icon} ${roleLabel}`;
        const num = document.createElement('span');
        num.textContent = `${Math.ceil(city.myHp)} / ${Math.ceil(city.myMaxHp)}`;
        row.append(who, num);

        const track = document.createElement('div');
        track.className = 'inside-hp-track';
        const bar = document.createElement('div');
        bar.className = 'inside-hp-fill';
        bar.style.width = `${pct.toFixed(0)}%`;
        bar.style.background = col;
        track.append(bar);

        const nodes: HTMLElement[] = [row, track];

        if (city.isSoldier && !city.myDead) {
          const statRow = document.createElement('div');
          statRow.className = 'inside-weapon-row';
          const wLabel = document.createElement('span');
          const modeIcon = city.meIsMonk ? '✨ Şifa' : city.meIsRanged ? `🎯 Menzil ${Math.round(city.meWeaponRangeM)}m` : '⚔️ Yakın';
          wLabel.textContent = `${modeIcon} · ATK ${city.meAttackStat}`;
          const killBadge = document.createElement('b');
          killBadge.className = 'inside-kills';
          killBadge.textContent = `🏅 ${city.meKills}`;
          statRow.append(wLabel, killBadge);

          const cdTrack = document.createElement('div');
          cdTrack.className = 'inside-cd-track';
          const cdFill = document.createElement('div');
          cdFill.className = 'inside-cd-fill';
          cdFill.style.width = `${readyPct}%`;
          cdFill.classList.toggle('ready', readyPct >= 98);
          cdTrack.append(cdFill);
          nodes.push(statRow, cdTrack);
        }

        if (city.nearbyHostileCount > 0) {
          const alert = document.createElement('div');
          alert.className = 'inside-alert-pill';
          alert.textContent = `⚔️ Yakında düşman: ${city.nearbyHostileCount}`;
          nodes.push(alert);
        }
        this.hpBox.replaceChildren(...nodes);
      } else {
        this.hpBox.replaceChildren();
      }
    }

    // Floating markers on nearby enterable doors (only for villagers; keep combat view clean for soldiers!)
    const activePins = new Set<string>();
    if (!city.myDead && !city.isSoldier) {
      for (const d of city.doors) {
        const dist = Math.hypot(d.x - city.me.x, d.y - city.me.y);
        if (dist > 14 || (!d.place.indoors && dist > 10)) continue;
        const [px, py, front] = st.project([d.x, d.y, 2.35]);
        if (!front || px < 0.04 || px > 0.96 || py < 0.06 || py > 0.90) continue;
        activePins.add(d.place.id);
        let pin = this.doorPins.get(d.place.id);
        if (!pin) {
          pin = document.createElement('button');
          pin.type = 'button';
          pin.className = 'inside-door-pin';
          pin.textContent = `${DOOR_ICON[d.place.kind]} ${d.place.name}`;
          pin.addEventListener('click', (ev) => {
            ev.stopPropagation();
            void this.enterPlaceFromCity(d);
          });
          this.pins.append(pin);
          this.doorPins.set(d.place.id, pin);
        }
        pin.style.transform = `translate(-50%,-100%) translate(${(px * W).toFixed(1)}px,${(py * H).toFixed(1)}px)`;
        pin.style.opacity = String(clamp(1.25 - dist / 14, 0.25, 0.96));
      }
    }
    for (const [id, el] of this.doorPins) {
      if (!activePins.has(id)) { el.remove(); this.doorPins.delete(id); }
    }

    // Contextual interaction prompt
    const nearDoor = !city.isSoldier ? city.nearestDoor(this.yaw, 4.4) : null;
    const nearPerson = !nearDoor ? city.nearestPerson(this.yaw, 4.2) : null;
    let pText = '';
    if (city.myDead) {
      pText = city.isSoldier
        ? 'Asker savaşta düştü · [R] Başka askere geç  ·  [Esc] Haritaya dön'
        : 'İşçi savaşta düştü · [R] Başka işçiye geç  ·  [Esc] Haritaya dön';
    } else if (nearDoor) {
      pText = `[E] ${DOOR_ICON[nearDoor.place.kind]} ${DOOR_ACTION[nearDoor.place.kind]} (${nearDoor.place.name})`;
    } else if (nearPerson) {
      if (nearPerson.isHostile) {
        pText = city.isSoldier
          ? `[Sol Tık / Boşluk] ⚔️ Saldır: ${nearPerson.displayName}`
          : `[E] ⛏️ Savun: ${nearPerson.displayName}  ·  [G] Asker çağır`;
      } else if (nearPerson.isFriendlyControllable) {
        pText = nearPerson.isFriendlyVillager
          ? `[E] Konuş: ${nearPerson.actor.who.name}  ·  [R] Kontrolü devral`
          : `[R] 🪖 ${nearPerson.displayName} kontrolünü devral  ·  [E] Selamla`;
      } else {
        pText = `[E] Konuş: ${nearPerson.actor.who.call}`;
      }
    } else if (this.zoomOutCharge > 0) {
      pText = 'Haritaya dönmek için tekerleği bir kez daha geriye kaydırın';
    }
    if (this.prompt.textContent !== pText) {
      this.prompt.textContent = pText;
      this.prompt.classList.toggle('on', pText !== '');
    }

    // Alerts, hover tooltip, clock
    this.syncAlertsAndClock();
    this.target = !this.locked && this.hover && !this.drag?.moved && !this.closing ? this.findInCity(this.hover.x, this.hover.y) : null;
    const t = this.target;
    this.canvas.style.cursor = this.locked ? 'none' : this.drag?.moved ? 'grabbing' : t && t.label && !city.isSoldier ? 'pointer' : 'crosshair';
    if (!this.locked && t && t.label && this.hover) {
      if (this.tip.textContent !== t.label) this.tip.textContent = t.label;
      this.tip.style.opacity = '1';
      this.tip.style.transform = `translate(${(this.hover.x * W + 16).toFixed(0)}px,${(this.hover.y * H + 14).toFixed(0)}px)`;
    } else {
      this.tip.style.opacity = '0';
    }

    this.buttonsCity(city, nearDoor, nearPerson);
  }

  private buttonsCity(
    city: CityLive,
    nearDoor: CityDoor | null,
    nearPerson: NearbyCityPerson | null,
  ): void {
    const wantFp = this.wantDist < 0.05;
    const hasEnemy = city.nearbyHostileCount > 0 ? 1 : 0;
    const state = `city|${city.isSoldier ? 1 : 0}|${city.myDead ? 1 : 0}|${hasEnemy}|${wantFp ? 1 : 0}|${this.locked ? 1 : 0}|${nearDoor?.place.id ?? ''}|${nearPerson?.unitId ?? ''}|${city.unitId ?? ''}`;
    if (state === this.barState) return;
    this.barState = state;
    const list: Array<[string, () => void, string?]> = [];
    if (city.myDead) {
      list.push([
        city.isSoldier ? '🪖 Başka askere geç (R)' : '👷 Başka işçiye geç (R)',
        () => {
          if (city.switchToNearestAliveFriendly(city.isSoldier)) {
            this.onUnitSwitched();
          }
        },
        'enter',
      ]);
      list.push(['🗺️ Haritaya dön', () => this.close(), 'map']);
      this.renderBar(list);
      return;
    }
    if (nearDoor) {
      list.push([`${DOOR_ICON[nearDoor.place.kind]} ${DOOR_ACTION[nearDoor.place.kind]} (E)`, () => void this.enterPlaceFromCity(nearDoor), 'enter']);
    }
    if (nearPerson) {
      if (nearPerson.isHostile) {
        if (city.isSoldier) {
          list.push([`🎯 Saldır: ${nearPerson.displayName}`, () => this.fireSoldierAt(0.5, 0.5), 'danger']);
        } else {
          list.push([`⛏️ Savun: ${nearPerson.displayName} (E)`, () => city.selfDefend(nearPerson.unitId), 'danger']);
        }
      } else {
        if (!city.isSoldier) {
          list.push([`💬 Konuş: ${nearPerson.actor.who.name}`, () => city.chatWith(nearPerson.actor)]);
        }
        if (nearPerson.isFriendlyControllable) {
          const takeLabel = nearPerson.isFriendlyVillager
            ? `👷 ${nearPerson.actor.who.name}'i kontrol et (R)`
            : `🪖 ${nearPerson.displayName} kontrol et (R)`;
          list.push([
            takeLabel,
            () => {
              city.bindUnit(nearPerson.unitId, true);
              this.onUnitSwitched();
            },
            'enter',
          ]);
        }
      }
    }
    list.push([
      city.isSoldier ? '🔄 Asker Değiştir (Tab)' : '🪖 Askere Geç (Tab)',
      () => {
        if (city.cycleFriendlyUnit(true)) {
          this.onUnitSwitched();
        }
      },
    ]);
    if (hasEnemy || city.isSoldier) {
      list.push([city.isSoldier ? '📣 Birlik Çağır (G)' : '📣 Yardım çağır (G)', () => city.callHelp(), 'help']);
    }
    list.push([wantFp ? '🎥 3. Şahıs (F)' : '👁️ 1. Şahıs FPS (F)', () => this.toggleFirstPerson()]);
    if (!this.locked) {
      list.push(['🎯 FPS Fare Kilidi', () => this.lockPointer()]);
    }
    list.push(['🗺️ Haritaya dön', () => this.close(), 'map']);
    this.renderBar(list);
  }

  // ------------------------------------------------------------------ Overlays: Place Mode
  private overlayPlace(live: Live): void {
    const r = this.root.getBoundingClientRect(), W = r.width, H = r.height;
    this.reticle.classList.toggle('on', this.locked && this.isOpen);
    this.reticle.classList.remove('combat', 'ads', 'target-hostile', 'target-ally');
    this.syncBubbles(live.bubbles, live.me, W, H);
    this.syncAlertsAndClock();

    // Contextual prompt near exit door or nearby person in Place mode
    let pText = '';
    const me = live.me;
    if (me && !me.leaving && this.place) {
      const [dx, dy] = this.place.d.door.in;
      if (Math.hypot(me.x - dx, me.y - dy) < 2.0) {
        pText = this.engine?.config.townOrigin ? '[E] Sokağa çık' : '[E] Dışarı çık';
      }
    }
    if (this.prompt.textContent !== pText) {
      this.prompt.textContent = pText;
      this.prompt.classList.toggle('on', pText !== '');
    }

    this.target = !this.locked && this.hover && !this.drag?.moved && !this.closing ? this.findInPlace(this.hover.x, this.hover.y) : null;
    const t = this.target;
    this.canvas.style.cursor = this.locked ? 'none' : this.drag?.moved ? 'grabbing' : t && t.kind !== 'floor' && t.label ? 'pointer' : 'default';
    if (!this.locked && t && t.label && this.hover) {
      if (this.tip.textContent !== t.label) this.tip.textContent = t.label;
      this.tip.style.opacity = '1';
      this.tip.style.transform = `translate(${(this.hover.x * W + 16).toFixed(0)}px,${(this.hover.y * H + 14).toFixed(0)}px)`;
    } else {
      this.tip.style.opacity = '0';
    }

    const sc = live.game?.score() ?? '';
    if (this.score.textContent !== sc) {
      this.score.textContent = sc;
      this.score.style.display = sc ? '' : 'none';
    }
    this.buttonsPlace(live);
  }

  private syncBubbles(bubbles: ReadonlyArray<{ who: Actor; text: string; since: number; until: number }>, me: Actor | null, W: number, H: number): void {
    const st = this.stage!;
    for (const [a, el] of this.tags) {
      if (!bubbles.some((b) => b.who === a)) { el.remove(); this.tags.delete(a); }
    }
    for (const b of bubbles) {
      let el = this.tags.get(b.who);
      if (!el) {
        el = document.createElement('div');
        el.className = 'inside-bubble';
        this.bubbles.append(el);
        this.tags.set(b.who, el);
      }
      if (el.textContent !== b.text) {
        el.textContent = b.text;
        el.classList.toggle('me', b.who === me);
      }
      const h = b.who.head();
      const [x, y, front] = st.project([h[0], h[1], h[2] + 0.24]);
      el.style.display = front && x > -0.05 && x < 1.05 && y > -0.05 && y < 1.02 ? '' : 'none';
      const half = (el.offsetWidth / 2 + 10) / Math.max(1, W);
      el.style.transform = `translate(-50%,-100%) translate(${(clamp(x, half, 1 - half) * W).toFixed(1)}px,${(clamp(y, 0.09, 0.95) * H).toFixed(1)}px)`;
      el.style.opacity = String(Math.min(1, (b.until - this.clock) * 4, (this.clock - b.since) * 6 + 0.2));
    }
  }

  private syncAlertsAndClock(hourOverride?: number): void {
    let word = '';
    const news = this.engine!.alerts;
    for (let i = news.length - 1; i >= 0 && !word; i--) {
      const n = news[i];
      if (n.tick <= this.opened || this.engine!.tick - n.tick > 160) break;
      if (n.kind === 'danger' || n.kind === 'warning' || n.kind === 'victory') word = n.message;
    }
    if (this.note.textContent !== word) this.note.textContent = word;
    const h = hourOverride ?? lifeHour(this.clock * 20, this.hooks.daylight());
    const label = `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 6) * 10).padStart(2, '0')}`;
    const hour = this.title.querySelector('.inside-hour');
    if (hour && hour.textContent !== label) hour.textContent = label;
  }

  private buttonsPlace(live: Live): void {
    const me = live.me, kind = this.town!.kind, d = this.place!.d, s = me?.seat;
    const tb = s?.table !== undefined ? d.tables[s.table] : undefined, act = me?.doing?.act;
    const wantFp = this.wantDist < 0.05;
    const state = `place|${kind}|${s?.id}|${me?.stand?.id}|${act}|${me?.tea}|${me?.inGame}|${me?.leaving}|${Boolean(me)}|${live.actors.length > 1}|${wantFp ? 1 : 0}`;
    if (state === this.barState) return;
    this.barState = state;
    const list: Array<[string, () => void, string?]> = [];
    const set = (a: Act) => () => { if (!me) return; if (me.seat) { this.doing(a, me.seat.id); if (a === 'tea' || a === 'sofa' || a === 'sit') this.joinTable(me); } this.barState = ''; };
    const freeSeat = (f: (q: Seat) => boolean) => d.seats.filter((q) => f(q) && !live.actors.some((a) => a.seat === q)).sort((a, b) => Math.hypot(a.p[0] - me!.x, a.p[1] - me!.y) - Math.hypot(b.p[0] - me!.x, b.p[1] - me!.y))[0];
    const stand = (role: string) => d.stands.filter((q) => q.role === role && !live.actors.some((a) => a.stand === q && a !== me)).sort((a, b) => Math.hypot(a.p[0] - me!.x, a.p[1] - me!.y) - Math.hypot(b.p[0] - me!.x, b.p[1] - me!.y))[0];
    const seat = (text: string, f: (q: Seat) => boolean, a?: Act) => { const q = freeSeat(f); if (q) list.push([text, () => { const n = freeSeat(f); if (n) this.sit(n, a); }]); };

    if (me && !me.leaving) {
      if (kind === 'kahve' || kind === 'bahce' || kind === 'kafe') {
        if (s && tb) {
          if (me.tea !== 1) list.push([kind === 'kafe' ? 'Kahve söyle' : 'Çay söyle', () => { live.say(me, kind === 'kafe' ? 'Bir kahve daha lütfen.' : me.tea === 2 ? 'Tazeler misin?' : 'Bir çay lütfen.', live.now); live.order(me, kind === 'kafe' ? 'latte' : 'cay'); set(kind === 'kafe' ? 'coffee' : 'tea')(); }]);
          if (kind === 'kahve') list.push(['Türk kahvesi', () => { live.say(me, 'Bir orta kahve.', live.now); live.order(me, 'kahve_fincan'); set('tea')(); }]);
          if (kind === 'kafe') list.push(['Pasta ye', set('cake')]);
          if (kind === 'bahce') list.push(['Bir şeyler ye', set('eat')]);
          if (act !== 'okey' && act !== 'kart') list.push([kind === 'kafe' ? 'Kitap oku' : 'Gazete oku', set(kind === 'kafe' ? 'read' : 'paper')], ['Telefona bak', set('phone')]);
        } else {
          seat('Boş masaya otur', (q) => q.table !== undefined && !live.actors.some((a) => a.seat?.table === q.table));
          if (!list.length) seat('Bir masaya otur', (q) => q.table !== undefined);
          if (kind === 'kafe') seat('Koltuğa otur', (q) => q.style === 'sofa');
          if (kind !== 'kafe') { const q = freeSeat((x) => x.table !== undefined && live.actors.some((a) => a.seat?.table === x.table && a.doing?.act === 'okey')); if (q) list.push(['Okeye dördüncü ol', () => this.sit(q)]); }
          if (kind === 'kahve') list.push(['Televizyona bak', () => { const q = stand('tv'); if (q) this.stand(q); }]);
        }
      } else if (kind === 'ev') {
        if (act === 'sleep') list.push(['Kalk', () => { const q = stand('talk'); if (q) this.walk(q.p[0], q.p[1]); }]);
        else {
          if (s?.style !== 'sofa') seat('Televizyon izle', (q) => q.style === 'sofa');
          const wife = live.actors.find((a) => a.who.key.endsWith('/w') && !a.leaving && a.doing?.act !== 'sleep');
          if (s && me.tea !== 1 && act !== 'eat') list.push(['Çay iste', () => this.bring('cay')]);
          if (tb?.kind === 'yemek' ? act !== 'eat' : true) list.push([wife && !this.guest ? 'Yemek iste' : 'Yemek ye', () => { const q = tb?.kind === 'yemek' ? s : freeSeat((x) => x.table !== undefined && d.tables[x.table].kind === 'yemek'); if (q) { if (wife && !this.guest) live.say(me, 'Yemekte ne var?', live.now); this.sit(q, 'eat'); if (wife && !this.guest) live.after(1.8, () => live.say(wife, choose(['Mercimek çorbası, pilav, salata.', 'Kuru fasulye pilav yaptım.', 'Sevdiğinden yaptım, otur hadi.'], Math.floor(live.now)), live.now)); } }]);
          if (live.actors.some((a) => a.child) && act !== 'floorPlay') list.push(['Çocuklarla oyna', () => { const q = stand('floor'); if (q) this.stand(q, 'floorPlay'); }]);
          if (wife && !this.guest) list.push([`${wife.who.name} ile konuş`, () => this.talkTo(wife)]);
          const bed = freeSeat((q) => q.style === 'bed');
          if (bed && !this.guest) list.push(['Uzan, uyu', () => this.sit(bed)]);
        }
      } else if (kind === 'bakkal' || kind === 'firin' || kind === 'manav') {
        const pay = d.stands.find((q) => q.role === 'counterfront')!;
        list.push([kind === 'firin' ? 'Ekmek al' : kind === 'manav' ? 'Sebze al' : 'Alışveriş yap', () => this.counter(pay)]);
        if (kind !== 'firin') list.push([kind === 'manav' ? 'Tezgâhlara bak' : 'Raflara bak', () => { const q = stand('browse'); if (q) this.stand(q); }]);
        const k = live.keeper();
        if (k) list.push(['Esnafla konuş', () => this.talkTo(k)]);
      } else if (kind === 'pazar') {
        list.push(
          ['Tezgâhlara bak', () => { const q = d.stands.filter((x) => x.role === 'browse' && x !== me.stand && !live.actors.some((a) => a.stand === x)); const n = q[Math.floor(dice(Math.floor(this.clock * 7)) * q.length)]; if (n) this.stand(n); }],
          ...(live.actors.some((a) => a.doing?.act === 'seller')
            ? [['Pazarlık et', () => { const k = live.actors.filter((a) => a.doing?.act === 'seller').sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0]; if (k) this.talkTo(k); }] as [string, () => void]]
            : []),
        );
      } else {
        list.push([kind === 'saha' ? (me.inGame ? 'Topu iste' : 'Şut at') : me.inGame ? 'Pas iste' : 'Maça katıl', () => { if (me.inGame) live.say(me, 'Bana at, bana!', live.now, 1.4); this.play(); this.barState = ''; }]);
        if (me.inGame) list.push(['Oyundan çık', () => { this.outOfGame(me); me.doing = null; this.barState = ''; }]);
        seat('Banka otur, izle', (q) => q.style === 'bench');
      }
      if (s && act !== 'sleep') list.push(['Ayağa kalk', () => { const o = s.out ?? [me.x, me.y]; this.walk(o[0], o[1]); }]);
      list.push([wantFp ? '🎥 3. Şahıs (F)' : '👁️ 1. Şahıs (F)', () => this.toggleFirstPerson()]);
      const outLabel = this.engine?.config.townOrigin ? 'Sokağa çık' : (kind === 'saha' || kind === 'halisaha' || kind === 'pazar' || kind === 'bahce' ? 'Buradan ayrıl' : 'Dışarı çık');
      list.push([outLabel, () => this.exit(), 'out']);
    }
    list.push(['Haritaya dön', () => this.close(), 'map']);
    this.renderBar(list);
  }

  private renderBar(list: Array<[string, () => void, string?]>): void {
    this.runs = list.map((q) => q[1]);
    const said = list.map((q) => q[0]).join('|');
    if (said === this.said && this.bar.childElementCount === list.length) return;
    this.said = said;
    this.bar.replaceChildren(
      ...list.map(([text, , cls], i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        if (cls) b.className = cls;
        b.addEventListener('click', (e) => { e.stopPropagation(); this.runs[i]?.(); b.blur(); });
        return b;
      }),
    );
  }

  /** His wife (or whoever is up) brings a glass from the kitchen. */
  private bring(drink: string): void {
    const live = this.live!, me = live.me!;
    const w = live.actors.find((a) => a.who.key.endsWith('/w') && !a.leaving && !a.own && a.doing?.act !== 'sleep');
    const stove = this.place!.d.stands.find((s) => s.role === 'cook');
    live.say(me, 'Bir çay var mı?', live.now);
    if (!w || !stove) {
      live.after(3, () => { me.tea = 1; me.teaAt = live.now; this.doing('tea', me.seat?.id ?? ''); this.joinTable(me); });
      return;
    }
    live.after(1.5, () => live.say(w, 'Hemen getiriyorum.', live.now));
    w.own = true;
    const seat = me.seat;
    live.goSpot(w, stove.id, () => {
      live.gesture(w, 'hand2', live.now, 1.5);
      live.after(1.4, () => {
        w.held = drink;
        const o = seat?.out ?? [me.x, me.y];
        live.walkTo(w, [o[0], o[1]], () => {
          live.gesture(w, 'hand2', live.now, 1.6);
          live.after(0.8, () => {
            w.held = null;
            if (me.seat === seat && seat) {
              me.tea = 1;
              me.teaAt = live.now;
              me.drink = drink;
              this.doing('tea', seat.id);
              this.joinTable(me);
              live.say(me, 'Eline sağlık.', live.now);
            }
          });
          live.after(2, () => { w.own = false; if (w.doing) live.goSpot(w, w.doing.spot); });
        });
      });
    });
    live.after(25, () => { w.own = false; });
  }
}
