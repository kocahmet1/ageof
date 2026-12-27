// The view from close by: opens a place, follows the worker into it, takes the player's orders there.
import type { IGameEngine } from '../core/contracts';
import type { UnitEntity } from '../core/types';
import type { PlaceKind, TownPlace } from '../town/Places';
import type { DaylightMode } from '../sim/DayCycle';
import { graphics } from '../render/GraphicsSettings';
import { Stage, type Light } from './Stage';
import { Street } from './Street';
import { WalkCamera, walkStep } from './Walk';
import { Wardrobe } from './People';
import { Place, Props, type Seat, type Stand } from './Place';
import { Actor, Live } from './Live';
import { familyOf, indoors, workerPerson } from './Folk';
import { lifeHour } from './Clock';
import { CHILD_WELCOME, ELDER_WELCOME, GUEST_WELCOME, WELCOME } from './Talk';
import { Television } from './Tv';
import { Murmur } from './Murmur';
import { clamp, dice, lerp, norm, smooth, turn, type V3 } from './math';
import type { Act, Moment2 } from './Scenes';
import { pick as choose } from './Folk';

export interface Sky { hour: number; night: number }
export interface InsideHooks {
  /** The worker has walked out of the door. */
  onLeft(unitId: number): void;
  /** Back to the map; the worker stays where he is. */
  onClosed(street?: { x: number; y: number }): void;
  daylight(): DaylightMode;
  volume(): number;
}
type Target =
  | { kind: 'person'; a: Actor; at: V3; label: string }
  | { kind: 'seat'; s: Seat; at: V3; label: string }
  | { kind: 'stand'; s: Stand; at: V3; label: string }
  | { kind: 'floor'; at: V3; label: string }
  | { kind: 'door'; at: V3; label: string };

const BASE = './assets/inside';
const WALLS: V3[] = [[1, 1, 1], [0.9, 0.99, 0.93], [1.02, 0.93, 0.84], [0.88, 0.94, 1.03], [1.02, 0.9, 0.86], [0.97, 0.97, 0.88]];
const CLOTHS: V3[] = [[1, 1, 1], [0.55, 0.72, 0.8], [0.95, 0.62, 0.5], [0.6, 0.72, 0.5], [0.78, 0.6, 0.72], [0.9, 0.78, 0.5]];
const DRAPES: V3[] = [[1, 1, 1], [0.5, 1.3, 1.35], [1.5, 1.45, 1.2], [0.75, 1.5, 0.9], [1.25, 0.9, 1.6]];
/** Ali'nin, Turgut'un, Hüseyin'in. */
export const ofName = (n: string): string => { const v = [...n.toLocaleLowerCase('tr')].filter((c) => 'aıoueiöü'.includes(c)).pop() ?? 'e', e = 'aı'.includes(v) ? 'ın' : 'ou'.includes(v) ? 'un' : 'ei'.includes(v) ? 'in' : 'ün'; return `${n}'${/[aıoueiöü]$/i.test(n) ? 'n' : ''}${e}`; };
const hash = (s: string) => { let h = 11; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) % 1000003; return h; };

export class InsideView {
  private readonly root = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly veil = document.createElement('div');
  private readonly bubbles = document.createElement('div');
  private readonly bar = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly tip = document.createElement('div');
  private readonly score = document.createElement('div');
  private readonly note = document.createElement('div');
  private opened = 0;
  private stage: Stage | null = null;
  private loadingPeople?: Promise<Wardrobe>;
  private loadingProps?: Promise<Props>;
  private props: Props | null = null;
  private wardrobe: Wardrobe | null = null;
  private place: Place | null = null;
  private live: Live | null = null;
  private town: TownPlace | null = null;
  private engine: IGameEngine | null = null;
  private unitId: number | null = null;
  private family = '';
  private guest = false;
  private kids = false;
  private readonly tv = new Television();
  private readonly murmur = new Murmur();
  private readonly pov = new WalkCamera();
  private firstPerson = false;
  private readonly controls = document.createElement('div');
  private district: Street | null = null;
  private street: Street | null = null;
  private yaw = 0; private pitch = 0.4; private dist = 6;
  private wantDist = 6;
  /** Where the camera drifts by itself, until the player takes it. */
  private drift: { yaw: number; pitch: number } | null = null;
  private at: V3 = [0, 0, 0.9];
  private eye: V3 = [0, 0, 2];
  private clock = 0;
  private scale = 1;
  private slow = 0; private frames = 0;
  private opening = 0;
  private drag: { x: number; y: number; moved: boolean; id: number } | null = null;
  private hover: { x: number; y: number } | null = null;
  private target: Target | null = null;
  private barState = '';
  private runs: Array<() => void> = [];
  private said = '';
  private closing = false;
  /** Where each worker was when the player last looked away. */
  private readonly left = new Map<number, { place: string; spot: string | null; act: Act; x: number; y: number }>();
  /** A picture has been drawn, so the map behind need not be. */
  covering = false;
  isOpen = false;
  lastError = '';

  constructor(host: HTMLElement, private readonly hooks: InsideHooks) {
    this.root.className = 'inside'; this.canvas.className = 'inside-canvas'; this.veil.className = 'inside-veil'; this.bubbles.className = 'inside-bubbles'; this.bar.className = 'inside-bar'; this.title.className = 'inside-title'; this.tip.className = 'inside-tip'; this.score.className = 'inside-score'; this.score.style.display = 'none';
    this.note.className = 'inside-note'; this.note.setAttribute('role', 'status');
    this.controls.className = 'inside-controls';
    this.controls.textContent = 'WASD  Yürü   ·   Sürükle  Bak   ·   Shift  Hızlan';
    this.root.append(this.canvas, this.controls, this.bubbles, this.score, this.note, this.title, this.bar, this.tip, this.veil);
    host.append(this.root);
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect(); this.hover = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      const d = this.drag; if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 6) return;
      d.moved = true; this.drift = null; d.x = e.clientX; d.y = e.clientY;
      if (this.firstPerson) { this.pov.look(dx, dy); return; }
      this.yaw -= dx * 0.0062; this.pitch = clamp(this.pitch + dy * 0.0048, 0.04, 1.3);
    });
    const up = (e: PointerEvent) => { const d = this.drag; this.drag = null; if (!this.street && d && !d.moved && e.type === 'pointerup') this.click(e); };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { this.hover = null; });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!e.deltaY || !this.covering || this.closing) return;
      if (this.street) { if (e.deltaY > 0) this.close(); return; }
      if (this.firstPerson) { if (e.deltaY > 0) this.toggleView(); return; }
      if (this.wantDist <= 1.25 && e.deltaY < 0) this.toggleView();
      else this.wantDist = clamp(this.wantDist * (e.deltaY < 0 ? 1 / 1.13 : 1.13), 1.25, this.place?.d.outdoor ? 15 : 9.5);
    }, { passive: false });
    window.addEventListener('blur', () => { this.keys.clear(); this.drag = null; });
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); }, true);
  }
  private readonly keys = new Set<string>();
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen || (e.target instanceof HTMLElement && /INPUT|TEXTAREA/.test(e.target.tagName))) return;
    if (e.code === 'F2') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat && this.street) this.close();
      return;
    }
    if (/^F\d+$/.test(e.key) || e.ctrlKey || e.metaKey) return;
    e.stopImmediatePropagation(); e.preventDefault();
    this.keys.add(e.code);
    if (e.key === 'Escape') this.close();
    if (e.code === 'KeyF' && !e.repeat) this.toggleView();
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

  private async tools(): Promise<void> {
    const gl = this.getStage().gl;
    const [, props] = await Promise.all([this.people(), this.loadingProps ??= Props.load(gl, BASE)
      .catch(e => { this.loadingProps = undefined; throw e; })]);
    this.props = props;
  }
  /** Fetches what every place needs, ahead of time. */
  async prepare(): Promise<void> { try { await this.tools(); } catch (e) { this.lastError = String(e); } }

  static fileFor(kind: PlaceKind, type: string, key: number): string {
    if (kind !== 'ev') return kind;
    const v = key % 2 ? 'b' : 'a';
    return type.startsWith('apartman') ? `ev_apt${v}` : `ev_konak${v}`;
  }

  private begin(engine: IGameEngine, name: string): void {
    this.isOpen = true; this.closing = false; this.covering = false; this.engine = engine;
    this.firstPerson = false; this.street = null; this.hover = this.drag = null; this.keys.clear();
    this.opened = engine.tick; this.canvas.style.cursor = "default";
    this.opening = this.slow = this.frames = 0; this.scale = 1; this.lastError = '';
    this.root.classList.add('on'); this.root.classList.remove('pov');
    this.veil.classList.remove('clear'); this.veil.textContent = name;
    this.bar.replaceChildren(); this.barState = ''; this.title.replaceChildren(); this.note.textContent = '';
    this.score.style.display = 'none'; this.score.textContent = '';
  }

  async openStreet(engine: IGameEngine, tx: number, ty: number): Promise<boolean> {
    if (this.isOpen || !engine.config.townOrigin) return false;
    this.begin(engine, 'Sokak görünümü');
    this.unitId = null; this.town = null;
    try {
      const stage = this.getStage();
      const [, street] = await Promise.all([this.people(), this.district ?? Street.load(stage.gl)]);
      this.district = street;
      if (this.closing || !this.isOpen) return false;
      street.start(engine, stage, this.pov, tx, ty);
      this.street = street;
      this.firstPerson = true;
      this.root.classList.add('pov');
      this.title.append(Object.assign(document.createElement('b'), { textContent: 'Sokak görünümü' }),
        Object.assign(document.createElement('span'), { className: 'inside-hour' }));
      const back = document.createElement('button');
      back.textContent = 'Haritaya dön'; back.className = 'map'; back.onclick = () => this.close();
      this.bar.append(back);
      return true;
    } catch (e) {
      this.lastError = String(e); console.error('Street view:', e);
      this.isOpen = false; this.root.classList.remove('on');
      return false;
    }
  }

  async open(engine: IGameEngine, town: TownPlace, unitId: number | null): Promise<boolean> {
    if (this.isOpen) return false;
    this.begin(engine, town.name);
    this.town = town; this.unitId = unitId;
    try {
      await this.tools();
      if (this.closing || !this.isOpen) return false;
      const b = engine.buildings.get(town.buildingId), u = unitId === null ? undefined : engine.units.get(unitId);
      // whose home is it?
      this.family = ''; this.guest = false;
      if (town.kind === 'ev') {
        const host = u?.homeId === town.buildingId ? u : [...engine.units.values()].filter((o) => o.homeId === town.buildingId && o.ownerId === engine.humanPlayerId).sort((p, q) => p.id - q.id)[0];
        this.family = `${engine.config.seed}/${town.buildingId}/${host ? host.id : 'x'}`; this.guest = Boolean(u) && host !== u;
      }
      const key = hash(this.family || town.id), file = InsideView.fileFor(town.kind, b?.type ?? '', key), stage = this.stage!;
      this.place?.dispose();
      const room = await Place.load(stage, BASE, file, this.props!, (navigator as { deviceMemory?: number }).deviceMemory !== undefined && (navigator as { deviceMemory?: number }).deviceMemory! <= 2);
      if (this.closing || !this.isOpen) { room.dispose(); return false; }
      this.place = room;
      stage.swap.fill(1);
      if (town.kind === 'ev') { stage.swap.set(choose(WALLS, key, 1), 3); stage.swap.set(choose(CLOTHS, key, 2), 6); stage.swap.set(choose(DRAPES, key, 3), 9); }
      const d = this.place.d;
      this.live = new Live(this.place, stage, this.props!, this.wardrobe!, () => this.scene());
      this.kids = town.kind === 'ev' && familyOf(this.family).children.length > 0;
      this.yaw = d.cam.yaw; this.pitch = d.cam.pitch; this.dist = this.wantDist = d.cam.dist;
      this.drift = null; if (u) { this.dist = this.wantDist = Math.min(d.cam.dist, d.outdoor ? 7 : 5); this.pitch = d.cam.pitch * 0.8; }
      this.at = d.outdoor ? [0, 0, 0.9] : [d.size[0] / 2, d.size[1] / 2, 0.9];
      this.clock = engine.tick / 20; this.opened = engine.tick; this.note.textContent = '';
      this.relight(true);
      this.live.tick(this.clock); this.live.update(this.clock, 0.001);
      if (u) this.bringIn(u);
      this.murmur.start(this.hooks.volume());
      this.heading();
      return true;
    } catch (e) {
      this.lastError = String(e); console.error('Close-up view:', e);
      this.isOpen = false; this.root.classList.remove('on');
      return false;
    }
  }

  private scene(): Moment2 {
    const engine = this.engine!, mode = this.hooks.daylight(), me = this.live?.me;
    const taken = new Set<string>(); if (me?.seat) taken.add(me.seat.id); if (me?.stand && !me.inGame) taken.add(me.stand.id); if (this.aimSpot) taken.add(this.aimSpot);
    return { d: this.place!.d, kind: this.town!.kind, key: this.town!.id, seed: engine.config.seed ?? 1, t: this.clock, hour: (t) => lifeHour(t * 20, mode), family: this.family || undefined, taken };
  }
  private aimSpot: string | null = null;

  private heading(): void {
    const t = this.town!, me = this.live?.me, who = t.kind !== 'ev' ? t.name : this.guest || !me ? 'Ev' : `${ofName(me.who.name)} evi`;
    this.title.replaceChildren(Object.assign(document.createElement('b'), { textContent: who }), Object.assign(document.createElement('span'), { className: 'inside-hour' }));
  }

  // ------------------------------------------------------------------ the worker comes in
  private bringIn(u: UnitEntity): void {
    const live = this.live!, d = this.place!.d, kind = this.town!.kind, he = workerPerson(u.id), me = live.add(kind === 'ev' ? { ...he, look: { ...he.look, shoes: indoors(he.seed) } } : he, kind === 'ev' || kind === 'kahve' || kind === 'kafe'), was = this.left.get(u.id), t = this.clock;
    me.own = true; live.me = me;
    const back = was?.place === this.town!.id ? was : null, spot = back?.spot, free = spot && !live.actors.some((a) => a !== me && (a.seat?.id === spot || a.stand?.id === spot));
    if (back && (free || !spot)) {
      if (spot) { const s = live.seatOf(spot); me.seat = s ?? null; me.stand = s ? null : live.standOf(spot) ?? null; const p = s ?? me.stand; if (p) { me.x = p.p[0]; me.y = p.p[1]; me.yaw = p.yaw; } me.doing = { who: me.who, spot, act: back.act, since: t }; this.joinTable(me); }
      else { me.x = back.x; me.y = back.y; }
      live.update(t, 0.001);
      return;
    }
    me.x = d.door.out[0]; me.y = d.door.out[1]; me.yaw = d.door.yaw; me.set('walk', { speed: me.pace }); me.snap();
    const inX = d.door.in[0] + Math.cos(d.door.yaw) * 0.9, inY = d.door.in[1] + Math.sin(d.door.yaw) * 0.9, to = this.place!.near(inX, inY);
    me.path = [[d.door.in[0], d.door.in[1]], to];
    me.arrive = () => this.welcome();
  }

  private welcome(): void {
    const live = this.live!, me = live.me!, kind = this.town!.kind, t = this.clock, here = live.actors.filter((a) => a !== me && !a.leaving && a.doing?.act !== 'sleep');
    const greet = (a: Actor, text: string, wait: number, wave = true) => live.after(wait, () => { if (a.gone) return; live.say(a, text, live.now); live.lookAt(a, me.head(), live.now, 3); if (wave) live.gesture(a, 'wave', live.now, 1.8); });
    if (kind === 'ev') {
      const wife = here.find((a) => a.who.key.endsWith('/w')), kids = here.filter((a) => a.child), elder = here.find((a) => a.who.key.endsWith('/e'));
      if (this.guest) { const h = wife ?? elder; if (h) greet(h, choose(GUEST_WELCOME, Math.floor(t)), 0.3); live.after(1.6, () => live.gesture(me, 'salute', live.now)); return; }
      if (kids[0]) {
        // the smallest runs to the door
        const k = kids[kids.length - 1], c = Math.cos(me.yaw), s = Math.sin(me.yaw); greet(k, choose(CHILD_WELCOME, Math.floor(t), k.who.seed), 0.2, false);
        const spot = k.doing?.spot, stop = this.place!.near(me.x + c * 0.75, me.y + s * 0.75);
        k.own = true; live.walkTo(k, stop, () => { k.slide = { x0: k.x, y0: k.y, a0: k.yaw, x1: k.x, y1: k.y, a1: Math.atan2(me.y - k.y, me.x - k.x), t: 0, T: 0.3 }; live.gesture(k, 'cheer', live.now, 1.6); live.lookAt(me, k.head(), live.now, 2.4); live.after(2.2, () => { k.own = false; if (spot && k.doing) live.goSpot(k, k.doing.spot); }); });
        live.after(8, () => { k.own = false; });
      }
      if (wife) greet(wife, choose(WELCOME.ev, Math.floor(t * 3)), kids[0] ? 1.7 : 0.4);
      if (elder) greet(elder, choose(ELDER_WELCOME, Math.floor(t * 5)), 3.2, false);
      if (!wife && !kids[0] && !elder) live.after(0.6, () => live.say(me, t % 2 > 1 ? 'Kimse yok mu?' : 'Uyumuşlar...', live.now));
      return;
    }
    const host = live.actors.find((a) => a.doing?.act === 'waiter') ?? live.keeper() ?? here.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
    const hello = choose(WELCOME[kind], Math.floor(t * 2));
    if (host) { greet(host, hello, 0.3, kind !== 'pazar'); if (kind === 'kahve') live.after(1.7, () => { live.say(me, hello.startsWith('Selam') ? 'Aleykümselam!' : 'Selamünaleyküm!', live.now); live.gesture(me, 'salute', live.now); for (const a of here.slice(0, 3)) live.lookAt(a, me.head(), live.now, 1.8); }); }
    else live.after(0.5, () => live.say(me, 'Kimse yok.', live.now));
  }

  /** Sits with those who are at the table already. */
  private joinTable(me: Actor): void {
    const live = this.live!, i = me.seat?.table; if (!me.doing) return;
    const o = live.actors.find((a) => a !== me && !a.leaving && (i !== undefined ? a.seat?.table === i : me.seat?.style === 'sofa' && a.seat?.style === 'sofa') && a.doing?.group);
    if (o) { me.doing.group = o.doing!.group; me.doing.topic = o.doing!.topic; if (['okey', 'kart'].includes(o.doing!.act) && live.actors.filter((a) => a.doing?.group === o.doing!.group && a.doing?.act === o.doing!.act).length < 4) me.doing.act = o.doing!.act; }
  }

  /** Turns the view round to his face once he has settled. */
  private face(yaw: number, off: number): void {
    if (this.firstPerson) { this.pov.yaw = yaw; this.pov.pitch = 0.13; return; }
    const all = [off, -off, off + 0.45, -off - 0.45].map((q) => yaw + Math.PI + q), best = all.reduce((p, q) => (Math.abs(turn(this.yaw, q)) < Math.abs(turn(this.yaw, p)) ? q : p));
    this.drift = { yaw: best, pitch: 0.3 }; this.wantDist = Math.min(this.wantDist, 3.7);
  }

  // ------------------------------------------------------------------ orders
  private doing(act: Act, spot: string): void { const me = this.live!.me!; me.doing = { who: me.who, spot, act, since: this.clock, bags: me.doing?.bags }; }
  sit(s: Seat, act?: Act): void {
    const live = this.live!, me = live.me; if (!me) return;
    this.outOfGame(me); this.aimSpot = s.id;
    const kind = this.town!.kind, tb = s.table !== undefined ? this.place!.d.tables[s.table] : undefined;
    const a: Act = act ?? (s.style === 'bed' ? 'sleep' : s.style === 'sofa' ? 'sofa' : tb && (kind === 'kahve' || kind === 'bahce') ? 'tea' : tb && kind === 'kafe' ? 'coffee' : 'sit');
    const settle = () => { this.aimSpot = null; if (me.seat !== s) return; this.face(s.yaw, a === 'sleep' ? 1.1 : 0.62); this.doing(a, s.id); this.joinTable(me); if ((a === 'tea' || a === 'coffee') && me.tea !== 1 && tb && kind !== 'ev') live.after(0.9, () => { live.say(me, a === 'coffee' ? 'Bir latte alabilir miyim?' : 'Bir çay lütfen.', live.now); live.order(me, a === 'coffee' ? 'latte' : 'cay'); }); };
    if (me.seat === s) settle(); else { me.doing = null; live.goSpot(me, s.id, settle); }
    this.barState = '';
  }
  stand(s: Stand, act?: Act, then?: () => void): void {
    const live = this.live!, me = live.me; if (!me) return;
    this.outOfGame(me);
    if (s.role === 'player' || s.role === 'keeper' || s.role === 'freethrow') { this.play(); return; }
    this.aimSpot = s.id;
    const map: Record<string, Act> = { browse: 'browse', counterfront: 'pay', stove: 'warm', window: 'stand', tv: 'watchTV', talk: 'stand', cook: 'cook', wash: 'wash', prep: 'prep', dust: 'dust', floor: 'floorPlay', tvfloor: 'sit', watch: 'look', wall: 'stand', shelf: 'browse', queue: 'stand', oven: 'oven' };
    me.doing = null;
    live.goSpot(me, s.id, () => { this.aimSpot = null; this.doing(act ?? map[s.role] ?? 'stand', s.id); then?.(); });
    this.barState = '';
  }
  walk(x: number, y: number): void {
    const live = this.live!, me = live.me; if (!me) return;
    this.outOfGame(me); this.aimSpot = null; me.doing = null; live.walkTo(me, this.place!.near(x, y)); this.wantDist = Math.max(this.wantDist, 4.4); this.barState = '';
  }
  talkTo(a: Actor): void {
    const live = this.live!, me = live.me; if (!me || a === me) return;
    const kind = this.town!.kind, set = kind === 'ev' ? (this.guest ? 'misafir' : a.child ? 'cocuk' : a.who.key.endsWith('/e') ? 'yasli' : 'es') : kind === 'kahve' || kind === 'bahce' ? 'kahve' : kind === 'kafe' ? 'kafe' : kind === 'saha' || kind === 'halisaha' ? 'saha' : kind === 'pazar' ? 'pazar' : a.doing?.act === 'counter' ? 'dukkan' : 'musteri';
    const begin = () => { const n = live.now; if (!me.seat) me.slide = { x0: me.x, y0: me.y, a0: me.yaw, x1: me.x, y1: me.y, a1: Math.atan2(a.y - me.y, a.x - me.x), t: 0, T: 0.35 }; live.chat(me, a, set, n); };
    if (me.seat && me.seat.table !== undefined && a.seat?.table === me.seat.table) { begin(); return; }
    if (Math.hypot(a.x - me.x, a.y - me.y) < 1.5 && !me.seat) { begin(); return; }
    this.outOfGame(me); me.doing = null; this.aimSpot = null;
    let best: [number, number] | null = null, bd = 1e9;
    for (let i = 0; i < 18; i++) for (const r of [0.85, 1.15]) { const q = (i / 18) * Math.PI * 2, x = a.x + Math.cos(q) * r, y = a.y + Math.sin(q) * r, c = this.place!.cell(x, y); if (c < 0 || !this.place!.free[c]) continue; const d = Math.hypot(x - me.x, y - me.y) + Math.abs(turn(a.yaw, q)) * 0.8 + r; if (d < bd) { bd = d; best = [x, y]; } }
    live.walkTo(me, best ?? this.place!.near(a.x, a.y), begin); this.barState = '';
  }
  private play(): void { const live = this.live!, me = live.me; if (!me || !live.game) return; if (me.inGame) { live.game.favour = me; return; } const go = () => { me.doing = { who: me.who, spot: '', act: 'play', since: this.clock }; me.seat = null; live.game!.join(me, 0, true); live.game!.favour = me; live.say(me, 'Ben de varım!', live.now); this.barState = ''; }; if (me.seat) live.walkTo(me, this.place!.near(me.x, me.y), go); else go(); }
  private outOfGame(me: Actor): void { if (me.inGame) { this.live!.game?.drop(me); me.set('idle'); } if (me.doing && !me.seat) me.doing = null; }

  /** Out through the door, then back to the map. */
  exit(): void {
    const live = this.live, me = live?.me; if (!live || !me || this.closing) { this.close(); return; }
    this.outOfGame(me); this.aimSpot = null;
    live.say(me, this.town!.kind === 'ev' ? (this.guest ? 'Bana müsaade.' : 'Ben çıkıyorum!') : 'Hadi kolay gelsin.', live.now);
    live.leave(me, () => { live.me = null; const id = this.unitId!; this.left.delete(id); this.close(true); this.hooks.onLeft(id); });
    this.barState = '';
  }
  close(gone = false): void {
    if (!this.isOpen || this.closing) return;
    this.closing = true;
    const lastTile = this.street?.tile(this.pov);
    const me = this.live?.me;
    if (!gone && me && this.unitId !== null) this.left.set(this.unitId, { place: this.town!.id, spot: me.seat?.id ?? (me.stand && !me.inGame ? me.stand.id : null), act: me.doing?.act === 'play' ? 'stand' : me.doing?.act ?? 'stand', x: me.x, y: me.y });
    this.veil.textContent = ''; this.veil.classList.remove('clear'); this.murmur.stop();
    window.setTimeout(() => {
      this.covering = false; this.isOpen = false; this.closing = false; this.live = null; this.aimSpot = null;
      this.place?.dispose(); this.place = null; this.street = null; this.tags.clear(); this.keys.clear(); this.root.classList.remove('on'); this.bubbles.replaceChildren(); this.tip.style.opacity = '0'; this.hooks.onClosed(lastTile);
    }, 280);
  }

  // ------------------------------------------------------------------ every frame
  update(dt: number, sky: Sky, paused: boolean): void {
    const live = this.live, stage = this.stage, engine = this.engine;
    if (!this.isOpen || !stage || !engine) return;
    if (this.street) {
      if (this.closing) return;
      this.street.update(engine, stage, this.wardrobe!, this.pov, this.keys, dt, sky.hour, sky.night, this.light);
      this.render(stage, dt);
      this.status(sky.hour);
      return;
    }
    if (!live || !this.place) return;
    if (!this.closing) {
      const target = engine.tick / 20, step = paused ? 0 : Math.min(0.1, dt) * clamp(engine.gameSpeed, 0.5, 2);
      // the clock runs smoothly between the steps of the game
      this.clock += step; if (Math.abs(target - this.clock) > 0.6) this.clock = target; else this.clock += (target - this.clock) * 0.05;
      const u = this.unitId === null ? undefined : engine.units.get(this.unitId);
      if (this.unitId !== null && (!u || (!u.visit?.inside && live.me && !live.me.leaving))) { this.close(); return; }
      if (this.firstPerson) this.steer(live, this.place, dt, step);
      live.mix = this.mix; live.tick(this.clock); live.update(this.clock, Math.max(1e-4, step));
      this.sky = sky; this.relight(false);
      if (this.place.d.tv && this.tv.draw(this.clock, lifeHour(this.clock * 20, this.hooks.daylight()), this.kids, hash(this.town!.id))) stage.show(this.tv.canvas);
      if (this.tv.goalAt > this.clock - 0.2 && this.town!.kind === 'kahve') { this.tv.goalAt -= 1; for (const a of live.actors) if (!a.own && a.doing?.act !== 'waiter' && dice(a.who.seed, 4) > 0.4) live.gesture(a, a.seat ? 'clapping' : 'cheer', this.clock, 2.4); const a = live.actors.find((q) => !q.own); if (a) live.say(a, 'GOOOL!', this.clock); }
    }
    if (this.firstPerson) {
      const me = live.me;
      if (me) {
        const head = me.head();
        this.pov.move(head[0], head[1], dt);
        this.pov.z = lerp(this.pov.z, head[2] + 0.06 * me.body.look.size, 1 - Math.exp(-dt * 11));
      }
    } else this.camera(dt);
    this.render(stage, dt);
    this.overlay(live);
    let talkers = 0; for (const a of live.actors) if (this.clock < a.talkUntil) talkers++;
    this.murmur.update(paused ? 0 : Math.min(5, talkers + (live.actors.length > 8 ? 2 : 0)));
    for (const n of live.noises.splice(0)) this.murmur.play(n.kind, clamp(1.6 / (1 + Math.hypot(n.at[0] - this.at[0], n.at[1] - this.at[1]) * 0.45)));
  }
  private render(stage: Stage, dt: number): void {
    const r = this.root.getBoundingClientRect(); this.pace(dt, r.width * r.height);
    stage.resize(r.width, r.height, this.scale);
    const quality = graphics.current.quality;
    const enhance = quality !== 'low' && (quality !== 'auto' || this.scale >= .7);
    if (this.firstPerson) {
      const lens = this.pov.lens();
      this.eye = lens.eye; this.at = lens.at;
      stage.draw({ ...lens, viewer: this.live?.me?.body }, this.light, this.street ?? undefined, enhance);
    } else stage.draw({ eye: this.eye, at: this.at, fov: this.fov }, this.light, undefined, enhance);
    this.opening++;
    if (this.opening === 3) { this.covering = true; this.veil.classList.add('clear'); }
  }

  private get fov(): number { return this.firstPerson ? 1.04 : 0.74; }

  private toggleView(): void {
    const live = this.live, place = this.place;
    if (!live || !place || this.closing) return;
    this.firstPerson = !this.firstPerson;
    this.root.classList.toggle('pov', this.firstPerson);
    this.drift = null; this.barState = '';
    const me = live.me;
    if (!this.firstPerson) {
      if (me) me.manualSpeed = 0;
      this.pitch = .28; this.yaw = this.pov.yaw;
      this.dist = this.wantDist = me ? 2.6 : place.d.cam.dist;
      this.at = me ? [me.x, me.y, me.seat ? .95 : me.height * .78] :
        place.d.outdoor ? [0,0,.9] : [place.d.size[0]*.5,place.d.size[1]*.5,.9];
    } else if (me) {
      const head = me.head();
      this.pov.start(head[0],head[1],me.yaw,head[2] + .06 * me.body.look.size);
    } else {
      const door = place.d.door;
      const [x,y] = place.near(...door.in);
      this.pov.start(x,y,door.yaw);
    }
  }

  private steer(live: Live, place: Place, dt: number, step: number): void {
    const cam = this.pov, me = live.me;
    cam.turn(this.keys, dt);
    if (me) me.manualSpeed = 0;
    if (me?.leaving || me?.inGame || me?.slide || (me && !step)) return;
    if (!this.keys.has('KeyW') && !this.keys.has('KeyA') && !this.keys.has('KeyS') && !this.keys.has('KeyD')) return;
    const x = me?.x ?? cam.x, y = me?.y ?? cam.y;
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const speed = fast ? 2.65 : 1.36;
    const free = (px: number, py: number) => {
      if (!place.free[place.cell(px,py)]) return false;
      return live.actors.every(a => a === me || a.hidden || a.gone ||
        Math.hypot(px-a.x,py-a.y) >= Math.min(.43,Math.hypot(x-a.x,y-a.y)));
    };
    const [nx,ny] = walkStep(x,y,cam.yaw,this.keys,speed*(me ? step : dt),free);
    if (!me) { cam.move(nx,ny,dt); return; }
    if (me.seat || me.stand) {
      const out = me.seat?.out ?? me.stand?.way ?? place.near(x,y);
      this.walk(...out); return;
    }
    // Let the entrance animation finish before taking control outside the nav grid.
    if (!place.free[place.cell(x,y)]) return;
    me.path.length = 0; me.wait = 0; me.arrive = null; me.doing = null; this.aimSpot = null;
    if (nx === x && ny === y) return;
    me.yaw += turn(me.yaw,Math.atan2(ny-y,nx-x)) * (1-Math.exp(-step*15));
    me.x = nx; me.y = ny;
    me.manualSpeed = Math.hypot(nx-x,ny-y)/step;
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

  private mix: [number, number] = [1, 0.3];
  private sky: Sky = { hour: 12, night: 0 };
  private lit: [number, number] = [-1, -1];
  private light: Light = { key: [0, 0, 1, 0], color: [1, 1, 1], soft: 3, strength: 1, reach: 9, day: 1, night: 0, exposure: 1, grade: [1, 1, 1], glow: 2, sky: [0.02, 0.025, 0.03] };
  private relight(now: boolean): void {
    const d = this.place!.d, { hour, night } = this.sky, out = d.outdoor, L = this.light, lamps = smooth(0.12, 0.55, night), sun = 1 - smooth(0.1, 0.5, night), low = 1 - smooth(0.12, 0.8, Math.sin((clamp((hour - 5.5) / 14)) * Math.PI));
    const dayAmount = Math.max(0.0, 1 - night * 1.02) ** 1.4;
    this.mix = [d.mix.day[0] * dayAmount, lerp(d.mix.day[1], d.mix.night[1], lamps)];
    L.day = this.mix[0]; L.night = this.mix[1];
    if (night < 0.5) { const k = d.key.day, w: V3 = [lerp(1, 1.08, low), lerp(1, 0.74, low), lerp(1, 0.46, low)], e = sun * lerp(1, 0.8, low); L.key = [...norm([k.dir![0], k.dir![1], k.dir![2] * lerp(1, 0.55, low)]), 0]; L.color = [k.col[0] * w[0] * e, k.col[1] * w[1] * e, k.col[2] * w[2] * e]; L.strength = 1; L.soft = out ? 2.2 : 3; }
    else { const k = d.key.night, e = smooth(0.5, 0.8, night); L.key = [...k.pos!, 1]; L.color = [k.col[0] * e, k.col[1] * e, k.col[2] * e]; L.reach = k.reach ?? 9; L.soft = 5; }
    L.exposure = out ? lerp(0.56, 1.1, night) : lerp(0.98, 1.12, night);
    const warm = low * (1 - night), w2 = out ? 1 : 0.5;
    L.grade = [lerp(1, 1.1, warm * w2), lerp(1, 0.97, warm * w2), lerp(1, 0.93, Math.max(warm, night * 0.8)) * lerp(1, 0.84, warm * w2)];
    L.glow = lerp(2.2, 3.6, night);
    const s = this.stage!.outside, e = Math.max(0.045, dayAmount); s.light = [1.05 * e * lerp(1, 1.06, low), 1.05 * e * lerp(1, 0.9, low), Math.max(0.1 * 1.2, 1.05 * e * lerp(1, 0.78, low))];
    if (this.live && (now || Math.abs(this.lit[0] - this.mix[0]) + Math.abs(this.lit[1] - this.mix[1]) > 0.04)) { this.live.mix = this.mix; this.live.relight(); this.lit = [...this.mix]; }
  }

  private camera(dt: number): void {
    const d = this.place!.d, me = this.live!.me, k = 1 - Math.exp(-dt * 3.4);
    const turnBy = (this.keys.has('ArrowLeft') || this.keys.has('KeyA') ? 1 : 0) - (this.keys.has('ArrowRight') || this.keys.has('KeyD') ? 1 : 0), tilt = (this.keys.has('ArrowUp') || this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('ArrowDown') || this.keys.has('KeyS') ? 1 : 0);
    if (turnBy || tilt) this.drift = null;
    if (this.drift) { const q = 1 - Math.exp(-dt * 1.5), a = turn(this.yaw, this.drift.yaw); this.yaw += a * q; this.pitch += (this.drift.pitch - this.pitch) * q; if (Math.abs(a) < 0.01) this.drift = null; }
    this.yaw += turnBy * dt * 1.5; this.pitch = clamp(this.pitch + tilt * dt * 0.8, 0.04, 1.3);
    this.dist += (this.wantDist - this.dist) * (1 - Math.exp(-dt * 7));
    // stay with him, but keep the room in the picture
    const mid: V3 = d.outdoor ? [0, 0, 0.9] : [d.size[0] / 2, d.size[1] / 2, 0.9], w = clamp((this.dist - 2.2) / 7) * (d.outdoor ? 0.12 : 0.5), z = me ? (me.seat ? 0.92 : me.doing?.act === 'floorPlay' ? 0.5 : me.height * 0.72) : 0.9;
    const to: V3 = me ? [lerp(me.x, mid[0], w), lerp(me.y, mid[1], w), z] : mid;
    for (let i = 0; i < 3; i++) this.at[i] += (to[i] - this.at[i]) * k;
    const c = Math.cos(this.pitch), ez = Math.max(0.25, this.at[2] + Math.sin(this.pitch) * this.dist);
    this.eye = [this.at[0] - Math.cos(this.yaw) * c * this.dist, this.at[1] - Math.sin(this.yaw) * c * this.dist, ez];
  }

  // ------------------------------------------------------------------ pointing
  private find(x: number, y: number): Target | null {
    const live = this.live, place = this.place, stage = this.stage; if (!live || !place || !stage) return null;
    const o = this.eye, d = stage.ray({ eye: this.eye, at: this.at, fov: this.fov }, x, y); let best: Target | null = null, bt = 1e9;
    /** upright post: distance along the ray, or infinity */
    const post = (cx: number, cy: number, r: number, z0: number, z1: number): number => {
      const a = d[0] * d[0] + d[1] * d[1], ox = o[0] - cx, oy = o[1] - cy, b = ox * d[0] + oy * d[1], c = ox * ox + oy * oy - r * r, q = b * b - a * c; if (q < 0 || a < 1e-6) return Infinity;
      const s = Math.sqrt(q); for (const t of [(-b - s) / a, (-b + s) / a]) if (t > 0.1) { const z = o[2] + d[2] * t; if (z > z0 && z < z1) return t; }
      const top = (z1 - o[2]) / d[2]; if (top > 0 && Math.hypot(o[0] + d[0] * top - cx, o[1] + d[1] * top - cy) < r) return top; return Infinity;
    };
    const kind = this.town!.kind, D = place.d;
    for (const a of live.actors) { if (a === live.me || a.gone || a.hidden) continue; const lying = a.motion === 'sleep' || a.motion === 'lieTV', h = a.head(), t = post((a.x + h[0]) / 2, (a.y + h[1]) / 2, lying ? 0.45 : 0.3, 0.1, h[2] + 0.18); if (t < bt) { bt = t; best = { kind: 'person', a, at: [h[0], h[1], h[2] + 0.2], label: a.doing?.act === 'sleep' ? `${a.who.name} uyuyor` : `Konuş: ${kind === 'ev' && !this.guest ? (a.who.key.endsWith('/w') ? a.who.name : a.who.key.endsWith('/e') ? (a.who.female ? 'Anne' : 'Baba') : a.who.name) : a.who.call}` }; } }
    if (!live.me) return best;
    for (const s of D.seats) { if (live.actors.some((a) => a.seat === s && a !== live.me)) continue; const t = post(s.p[0], s.p[1], s.style === 'bed' ? 0.6 : 0.3, 0.15, s.h + (s.chair ? 0.42 : 0.25)); if (t < bt - 0.05) { bt = t; best = { kind: 'seat', s, at: [s.p[0], s.p[1], s.h + 0.25], label: live.me.seat === s ? '' : s.style === 'bed' ? 'Uzan, biraz uyu' : s.style === 'sofa' && D.tv ? 'Otur, televizyon izle' : 'Buraya otur' }; } }
    for (const s of D.stands) {
      if (live.actors.some((a) => a.stand === s && a !== live.me) || ['seller', 'counter', 'counterfront2'].includes(s.role)) continue;
      const names: Record<string, string> = { browse: kind === 'pazar' || kind === 'manav' ? 'Tezgâha bak' : kind === 'kafe' ? 'Göz at' : 'Raflara bak', counterfront: kind === 'kahve' || kind === 'bahce' ? 'Ocağa git' : kind === 'kafe' ? 'Sipariş ver' : 'Kasaya git', stove: 'Sobada ısın', window: 'Dışarı bak', tv: 'Ayakta maç izle', cook: 'Yemeğe bak', wash: 'Bulaşığa yardım et', prep: 'Mutfakta yardım et', dust: 'Toz al', floor: 'Çocuklarla oyna', tvfloor: 'Yere otur', player: 'Oyuna katıl', keeper: 'Oyuna katıl', freethrow: 'Şut at', watch: 'Kenardan izle', wall: 'Burada dur', shelf: 'Ekmeklere bak' };
      if (!names[s.role] || (kind !== 'ev' && (s.role === 'cook' || s.role === 'wash'))) continue;
      const fx = s.p[0] + Math.cos(s.yaw) * 0.45, fy = s.p[1] + Math.sin(s.yaw) * 0.45, t = post(fx, fy, 0.42, 0, s.role === 'floor' || s.role === 'tvfloor' ? 0.25 : 1.25); if (t < bt - 0.05) { bt = t; best = { kind: 'stand', s, at: [fx, fy, 1.2], label: names[s.role] }; }
    }
    { const [x0, y0] = D.door.in, t = post((x0 + D.door.out[0]) / 2, (y0 + D.door.out[1]) / 2, 0.55, 0, 2.05); if (t < bt) { bt = t; best = { kind: 'door', at: [x0, y0, 1.6], label: 'Dışarı çık' }; } }
    if (d[2] < -0.01) { const t = -o[2] / d[2], fx = o[0] + d[0] * t, fy = o[1] + d[1] * t; if (t < bt && fx > D.bounds[0][0] && fx < D.bounds[1][0] && fy > D.bounds[0][1] && fy < D.bounds[1][1]) best = { kind: 'floor', at: [fx, fy, 0], label: '' }; }
    return best;
  }
  private click(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect(), t = this.find((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height), live = this.live;
    if (!t || !live?.me || live.me.leaving) return;
    if (t.kind === 'person') this.talkTo(t.a); else if (t.kind === 'seat') this.sit(t.s); else if (t.kind === 'stand') { if (t.s.role === 'counterfront') this.counter(t.s); else this.stand(t.s); } else if (t.kind === 'door') this.exit(); else { this.walk(t.at[0], t.at[1]); this.mark(e.clientX - r.left, e.clientY - r.top); }
  }
  private mark(x: number, y: number): void { const m = document.createElement('i'); m.className = 'inside-mark'; m.style.left = `${x}px`; m.style.top = `${y}px`; this.root.append(m); window.setTimeout(() => m.remove(), 650); }

  /** Goes to the counter and gets what one gets there. */
  counter(s: Stand, what?: string): void {
    const live = this.live!, kind = this.town!.kind;
    const wish = what ?? (kind === 'firin' ? 'İki ekmek alayım.' : kind === 'bakkal' ? 'Bunları alayım, bir de ekmek.' : kind === 'manav' ? 'İki kilo domates lütfen.' : kind === 'kafe' ? 'Bir filtre kahve lütfen.' : 'Bir çay alayım.');
    this.stand(s, 'stand', () => {
      const me = live.me!, k = live.keeper(); live.say(me, wish, live.now); if (!k) return;
      live.lookAt(me, k.head(), live.now, 5); live.lookAt(k, me.head(), live.now, 4);
      live.after(1.9, () => { live.say(k, kind === 'kafe' ? 'Hemen hazırlıyorum.' : 'Buyur, afiyet olsun.', live.now); live.gesture(k, 'hand2', live.now, 1.7); live.gesture(me, 'hand2', live.now, 1.7); });
      live.after(3.6, () => { if (kind === 'firin' || kind === 'bakkal' || kind === 'manav') { if (me.doing) me.doing.bags = true; me.held = 'poset'; } live.say(me, kind === 'kahve' || kind === 'kafe' || kind === 'bahce' ? 'Eline sağlık.' : 'Bereket versin.', live.now); this.barState = ''; });
    });
  }

  // ------------------------------------------------------------------ what is written over the picture
  private readonly tags = new Map<Actor, HTMLDivElement>();
  private overlay(live: Live): void {
    const st = this.stage!, r = this.root.getBoundingClientRect(), W = r.width, H = r.height;
    for (const [a, el] of this.tags) if (!live.bubbles.some((b) => b.who === a)) { el.remove(); this.tags.delete(a); }
    for (const b of live.bubbles) {
      let el = this.tags.get(b.who); if (!el) { el = document.createElement('div'); el.className = 'inside-bubble'; this.bubbles.append(el); this.tags.set(b.who, el); }
      if (el.textContent !== b.text) { el.textContent = b.text; el.classList.toggle('me', b.who === live.me); }
      const h = b.who.head(), [x, y, front] = st.project([h[0], h[1], h[2] + 0.24]); el.style.display = front && x > -0.05 && x < 1.05 && y > -0.05 && y < 1.02 ? '' : 'none';
      const half = (el.offsetWidth / 2 + 10) / W;
      el.style.transform = `translate(-50%,-100%) translate(${(clamp(x, half, 1 - half) * W).toFixed(1)}px,${(clamp(y, 0.09, 0.95) * H).toFixed(1)}px)`; el.style.opacity = String(Math.min(1, (b.until - this.clock) * 4, (this.clock - b.since) * 6 + 0.2));
    }
    this.status(lifeHour(this.clock * 20, this.hooks.daylight()));
    this.point(live, W, H);
  }
  private status(h: number): void {
    // what happens in the town meanwhile and cannot wait
    let word = ''; const news = this.engine!.alerts; for (let i = news.length - 1; i >= 0 && !word; i--) { const n = news[i]; if (n.tick <= this.opened || this.engine!.tick - n.tick > 160) break; if (n.kind === 'danger' || n.kind === 'warning' || n.kind === 'victory') word = n.message; }
    if (this.note.textContent !== word) this.note.textContent = word;
    const hour = this.title.querySelector('.inside-hour');
    const label = String(Math.floor(h)).padStart(2,'0') + ':' + String(Math.floor(h%1*6)*10).padStart(2,'0');
    if (hour && hour.textContent !== label) hour.textContent = label;
  }
  private point(live: Live, W: number, H: number): void {
    // what a click would do
    this.target = this.hover && !this.drag?.moved && !this.closing ? this.find(this.hover.x, this.hover.y) : null;
    const t = this.target; this.canvas.style.cursor = this.drag?.moved ? 'grabbing' : t && t.kind !== 'floor' && t.label ? 'pointer' : 'default';
    if (t && t.label && this.hover) { if (this.tip.textContent !== t.label) this.tip.textContent = t.label; this.tip.style.opacity = '1'; this.tip.style.transform = `translate(${(this.hover.x * W + 16).toFixed(0)}px,${(this.hover.y * H + 14).toFixed(0)}px)`; } else this.tip.style.opacity = '0';
    const sc = live.game?.score() ?? ''; if (this.score.textContent !== sc) { this.score.textContent = sc; this.score.style.display = sc ? '' : 'none'; }
    this.buttons(live);
  }

  private buttons(live: Live): void {
    const me = live.me, kind = this.town!.kind, d = this.place!.d, s = me?.seat, tb = s?.table !== undefined ? d.tables[s.table] : undefined, act = me?.doing?.act, state = `${kind}|${s?.id}|${me?.stand?.id}|${act}|${me?.tea}|${me?.inGame}|${me?.leaving}|${Boolean(me)}|${live.actors.length > 1}`;
    if (state === this.barState) return;
    this.barState = state;
    const list: Array<[string, () => void, string?]> = [], set = (a: Act) => () => { if (!me) return; if (me.seat) { this.doing(a, me.seat.id); if (a === 'tea' || a === 'sofa' || a === 'sit') this.joinTable(me); } this.barState = ''; };
    const freeSeat = (f: (q: Seat) => boolean) => d.seats.filter((q) => f(q) && !live.actors.some((a) => a.seat === q)).sort((a, b) => Math.hypot(a.p[0] - me!.x, a.p[1] - me!.y) - Math.hypot(b.p[0] - me!.x, b.p[1] - me!.y))[0];
    const stand = (role: string) => d.stands.filter((q) => q.role === role && !live.actors.some((a) => a.stand === q && a !== me)).sort((a, b) => Math.hypot(a.p[0] - me!.x, a.p[1] - me!.y) - Math.hypot(b.p[0] - me!.x, b.p[1] - me!.y))[0];
    const seat = (text: string, f: (q: Seat) => boolean, a?: Act) => { const q = freeSeat(f); if (q) list.push([text, () => { const n = freeSeat(f); if (n) this.sit(n, a); }]); };
    if (me && !me.leaving) {
      if (kind === 'kahve' || kind === 'bahce' || kind === 'kafe') {
        if (s && tb) {
          if (me.tea !== 1) list.push([kind === 'kafe' ? 'Kahve söyle' : 'Çay söyle', () => { live.say(me, kind === 'kafe' ? 'Bir kahve daha lütfen.' : me.tea === 2 ? 'Tazeler misin?' : 'Bir çay lütfen.', live.now); live.order(me, kind === 'kafe' ? 'latte' : 'cay'); set(kind === 'kafe' ? 'coffee' : 'tea')(); }]);
          if (kind === 'kahve') list.push(['Türk kahvesi', () => { live.say(me, 'Bir orta kahve.', live.now); live.order(me, 'kahve_fincan'); set('tea')(); }]);
          if (kind === 'kafe') list.push(['Pasta ye', set('cake')]); if (kind === 'bahce') list.push(['Bir şeyler ye', set('eat')]);
          if (act !== 'okey' && act !== 'kart') list.push([kind === 'kafe' ? 'Kitap oku' : 'Gazete oku', set(kind === 'kafe' ? 'read' : 'paper')], ['Telefona bak', set('phone')]);
        } else { seat('Boş masaya otur', (q) => q.table !== undefined && !live.actors.some((a) => a.seat?.table === q.table)); if (!list.length) seat('Bir masaya otur', (q) => q.table !== undefined); if (kind === 'kafe') seat('Koltuğa otur', (q) => q.style === 'sofa'); if (kind !== 'kafe') { const q = freeSeat((x) => x.table !== undefined && live.actors.some((a) => a.seat?.table === x.table && a.doing?.act === 'okey')); if (q) list.push(['Okeye dördüncü ol', () => this.sit(q)]); } if (kind === 'kahve') list.push(['Televizyona bak', () => { const q = stand('tv'); if (q) this.stand(q); }]); }
      } else if (kind === 'ev') {
        if (act === 'sleep') list.push(['Kalk', () => { const q = stand('talk'); if (q) this.walk(q.p[0], q.p[1]); }]);
        else {
          if (s?.style !== 'sofa') seat('Televizyon izle', (q) => q.style === 'sofa');
          const wife = live.actors.find((a) => a.who.key.endsWith('/w') && !a.leaving && a.doing?.act !== 'sleep');
          if (s && me.tea !== 1 && act !== 'eat') list.push(['Çay iste', () => this.bring('cay')]);
          if (tb?.kind === 'yemek' ? act !== 'eat' : true) list.push([wife && !this.guest ? 'Yemek iste' : 'Yemek ye', () => { const q = tb?.kind === 'yemek' ? s : freeSeat((x) => x.table !== undefined && d.tables[x.table].kind === 'yemek'); if (q) { if (wife && !this.guest) live.say(me, 'Yemekte ne var?', live.now); this.sit(q, 'eat'); if (wife && !this.guest) live.after(1.8, () => live.say(wife, choose(['Mercimek çorbası, pilav, salata.', 'Kuru fasulye pilav yaptım.', 'Sevdiğinden yaptım, otur hadi.'], Math.floor(live.now)), live.now)); } }]);
          if (live.actors.some((a) => a.child) && act !== 'floorPlay') list.push(['Çocuklarla oyna', () => { const q = stand('floor'); if (q) this.stand(q, 'floorPlay'); }]);
          if (wife && !this.guest) list.push([`${wife.who.name} ile konuş`, () => this.talkTo(wife)]);
          const bed = freeSeat((q) => q.style === 'bed'); if (bed && !this.guest) list.push(['Uzan, uyu', () => this.sit(bed)]);
        }
      } else if (kind === 'bakkal' || kind === 'firin' || kind === 'manav') {
        const pay = d.stands.find((q) => q.role === 'counterfront')!; list.push([kind === 'firin' ? 'Ekmek al' : kind === 'manav' ? 'Sebze al' : 'Alışveriş yap', () => this.counter(pay)]); if (kind !== 'firin') list.push([kind === 'manav' ? 'Tezgâhlara bak' : 'Raflara bak', () => { const q = stand('browse'); if (q) this.stand(q); }]); const k = live.keeper(); if (k) list.push(['Esnafla konuş', () => this.talkTo(k)]);
      } else if (kind === 'pazar') { list.push(['Tezgâhlara bak', () => { const q = d.stands.filter((x) => x.role === 'browse' && x !== me.stand && !live.actors.some((a) => a.stand === x)); const n = q[Math.floor(dice(Math.floor(this.clock * 7)) * q.length)]; if (n) this.stand(n); }], ...(live.actors.some((a) => a.doing?.act === 'seller') ? [['Pazarlık et', () => { const k = live.actors.filter((a) => a.doing?.act === 'seller').sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0]; if (k) this.talkTo(k); }] as [string, () => void]] : [])); }
      else { list.push([kind === 'saha' ? (me.inGame ? 'Topu iste' : 'Şut at') : me.inGame ? 'Pas iste' : 'Maça katıl', () => { if (me.inGame) live.say(me, 'Bana at, bana!', live.now, 1.4); this.play(); this.barState = ''; }]); if (me.inGame) list.push(['Oyundan çık', () => { this.outOfGame(me); me.doing = null; this.barState = ''; }]); seat('Banka otur, izle', (q) => q.style === 'bench'); }
      if (s && act !== 'sleep') list.push(['Ayağa kalk', () => { const o = s.out ?? [me.x, me.y]; this.walk(o[0], o[1]); }]);
      list.push([kind === 'saha' || kind === 'halisaha' || kind === 'pazar' || kind === 'bahce' ? 'Buradan ayrıl' : 'Dışarı çık', () => this.exit(), 'out']);
    }
    list.push([this.firstPerson ? 'Dış kamera · F' : 'Göz hizası · F', () => this.toggleView()]);
    list.push(['Haritaya dön', () => this.close(), 'map']);
    // the buttons stay put while they say the same, so that no click is lost
    this.runs = list.map((q) => q[1]);
    const said = list.map((q) => q[0]).join('|');
    if (said === this.said && this.bar.childElementCount === list.length) return;
    this.said = said;
    this.bar.replaceChildren(...list.map(([text, , cls], i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (cls) b.className = cls; b.addEventListener('click', (e) => { e.stopPropagation(); this.runs[i]?.(); b.blur(); }); return b; }));
  }

  /** His wife (or whoever is up) brings a glass from the kitchen. */
  private bring(drink: string): void {
    const live = this.live!, me = live.me!, w = live.actors.find((a) => a.who.key.endsWith('/w') && !a.leaving && !a.own && a.doing?.act !== 'sleep'), stove = this.place!.d.stands.find((s) => s.role === 'cook');
    live.say(me, 'Bir çay var mı?', live.now);
    if (!w || !stove) { live.after(3, () => { me.tea = 1; me.teaAt = live.now; this.doing('tea', me.seat?.id ?? ''); this.joinTable(me); }); return; }
    live.after(1.5, () => live.say(w, 'Hemen getiriyorum.', live.now)); w.own = true;
    const seat = me.seat;
    live.goSpot(w, stove.id, () => { live.gesture(w, 'hand2', live.now, 1.5); live.after(1.4, () => { w.held = drink; const o = seat?.out ?? [me.x, me.y]; live.walkTo(w, [o[0], o[1]], () => { live.gesture(w, 'hand2', live.now, 1.6); live.after(0.8, () => { w.held = null; if (me.seat === seat && seat) { me.tea = 1; me.teaAt = live.now; me.drink = drink; this.doing('tea', seat.id); this.joinTable(me); live.say(me, 'Eline sağlık.', live.now); } }); live.after(2, () => { w.own = false; if (w.doing) live.goSpot(w, w.doing.spot); }); }); }); });
    live.after(25, () => { w.own = false; });
  }
}
