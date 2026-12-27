// The place while somebody is looking: people walk in, sit down, are served, talk, play, get up and leave.
import { Body, type Wardrobe } from './People';
import { advanceGait, MOTIONS, type Moment, type MotionName } from './Motions';
import { B, P } from './Skeleton';
import { add, clamp, cross, dice, fromM3, lerp, norm, place as put, smooth, sub, turn, type M3, type M4, type V3 } from './math';
import type { Place, Props, Seat, Stand, Table } from './Place';
import type { Stage, Thing } from './Stage';
import { doings, type Act, type Doing, type Moment2 } from './Scenes';
import { pick, type Person } from './Folk';
import { CHATS, SELLERS, TALK, THANKS } from './Talk';
import { Basket, Football, type Game } from './Games';

const POSE = 80;
type XY = [number, number];
interface Slide { x0: number; y0: number; a0: number; x1: number; y1: number; a1: number; t: number; T: number; chair?: 'sit' | 'rise'; done?: () => void }

export class Actor {
  readonly body: Body;
  readonly pose = new Float32Array(POSE);
  private readonly from = new Float32Array(POSE);
  private readonly to = new Float32Array(POSE);
  private blend = 1;
  private blendT = 0.45;
  private posed = false;
  private phase: number;
  private gaitSpeed = 0;
  private turning = 0;
  motion: MotionName = 'idle';
  /** Seconds in this motion; what the motion reports (a glass in the hand...). */
  mt = 0;
  ret = 0;
  extra: Partial<Moment> = {};
  x = 0; y = 0; yaw = 0; z = 0;
  doing: Doing | null = null;
  seat: Seat | null = null;
  stand: Stand | null = null;
  path: XY[] = [];
  arrive: (() => void) | null = null;
  slide: Slide | null = null;
  pace = 1.15;
  /** Actual speed in metres per second when directly steering this actor. */
  manualSpeed = 0;
  leaving = false;
  gone = false;
  /** Glass before him: none, full, empty. */
  tea: 0 | 1 | 2 = 0;
  teaAt = 0;
  drink = 'cay';
  talkUntil = -1;
  gaze: V3 | null = null;
  gazeUntil = -1;
  private look: [number, number] = [0, 0];
  carry: Moment['carry'] = null;
  /** Something he does for a moment on top of what he is at. */
  gesture: { motion: MotionName; until: number } | null = null;
  /** Directed by the player, or by a ball game. */
  own = false;
  inGame = false;
  held: string | null = null;
  wait = 0;
  /** Still on the other side of the door. */
  hidden = false;

  constructor(readonly who: Person, wardrobe: Wardrobe, bareheaded: boolean) {
    this.body = new Body(wardrobe, who.look);
    this.phase = dice(who.seed, 1);
    this.body.wear(wardrobe, bareheaded ? ['cap_helmet', 'cap_ball'] : []);
    this.pace = (who.age < 13 ? 1.55 : who.age > 60 ? 0.88 : 1.16) * (0.94 + dice(who.seed, 6) * 0.14);
  }
  get child(): boolean { return this.who.age < 13; }
  get height(): number { return this.body.skeleton.rest.eye * this.body.look.size; }
  head(): V3 { const h = this.body.skeleton.world(B.HEAD, [this.x, this.y, this.z], this.yaw); return h; }

  set(motion: MotionName, extra: Partial<Moment> = {}, blendT = 0.45): void {
    this.extra = extra;
    if (motion === this.motion) return;
    this.from.set(this.pose);
    this.blend = 0; this.blendT = blendT;
    this.motion = motion;
    const resetZero =
      motion === 'shoot' || motion === 'kick' || motion === 'wave' || motion === 'salute' || motion === 'hand2' ||
      motion === 'dieFall' || motion === 'hitFlinch' || motion === 'slash' || motion === 'thrust' || motion === 'bowDraw' ||
      motion === 'crossbowAim' || motion === 'javelinThrow' || motion === 'rifleFire' || motion === 'mgFire' ||
      motion === 'slapStrike' || motion === 'rideSlash' || motion === 'rideBow' || motion === 'toolSwing';
    this.mt = resetZero ? 0 : dice(this.who.seed, 91) * 40;
  }
  restartMotion(): void { this.mt = 0; }
  snap(): void { this.blend = 1; }

  /** Where he looks, as angles from straight ahead. */
  private aim(t: number, dt: number): void {
    let a = 0, b = 0;
    if (this.gaze && t < this.gazeUntil) {
      const h = this.head(), d = sub(this.gaze, h), L = Math.hypot(d[0], d[1]);
      a = turn(this.yaw, Math.atan2(d[1], d[0])); b = Math.atan2(d[2], Math.max(0.3, L));
      if (Math.abs(a) > 1.9) a = 0;
      a = clamp(a, -1.2, 1.2); b = clamp(b, -0.6, 0.45);
    }
    const k = 1 - Math.exp(-dt * 4.5);
    this.look[0] += (a - this.look[0]) * k; this.look[1] += (b - this.look[1]) * k;
  }

  act(t: number, dt: number): void {
    this.aim(t, dt);
    this.mt += dt;
    if (this.gesture && t > this.gesture.until) this.gesture = null;
    const m: Moment = { rest: this.body.skeleton.rest, size: this.body.look.size, t: this.mt, time: t, seed: this.who.seed, look: [this.look[0], this.look[1]], talking: t < this.talkUntil, carry: this.carry, ...this.extra };
    if (this.motion === 'walk' || this.motion === 'dribble') {
      // Accumulate distance, never elapsed time × current speed. Changing pace or
      // yielding to a passerby must not skip to a different point in the stride.
      const distance = this.posed ? Math.hypot(this.x - this.body.pos[0], this.y - this.body.pos[1]) : 0;
      const spin = this.posed && dt > 0 ? turn(this.body.yaw, this.yaw) / dt : 0;
      const k = 1 - Math.exp(-dt * 10), speed = m.speed ?? this.pace;
      this.gaitSpeed = this.gaitSpeed ? lerp(this.gaitSpeed, speed, k) : speed;
      this.turning = lerp(this.turning, clamp(spin, -5, 5), k);
      m.gait = advanceGait({ ...m, speed: this.gaitSpeed }, this.phase, distance);
      this.phase = m.gait.phase; m.turning = this.turning;
      if (!m.carry && (this.doing?.bags || this.held === 'poset')) m.carry = 'bag';
    } else {
      this.gaitSpeed = this.turning = 0;
    }
    this.ret = MOTIONS[this.motion](this.to, m);
    // There is no previous pose to blend from when a place first opens.
    if (!this.posed) { this.snap(); this.posed = true; }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendT);
      const k = smooth(0, 1, this.blend);
      for (let i = 0; i < POSE; i++) this.pose[i] = lerp(this.from[i], this.to[i], k);
    } else this.pose.set(this.to);
    if (this.slide?.chair) {
      // Bring the weight over the feet when leaving or settling onto a seat.
      const f = this.slide.t / this.slide.T;
      const lean = Math.sin(Math.PI * (this.slide.chair === 'sit' ? smooth(0.3, 1, f) : smooth(0, 0.72, f)));
      this.pose[P.HIP_R] += 0.20 * lean; this.pose[P.SPINE] += 0.15 * lean;
      this.pose[P.NECK] -= 0.16 * lean;
    }
    this.body.pos = [this.x, this.y, this.z]; this.body.yaw = this.yaw;
    this.body.apply(this.pose);
  }
}

export interface Bubble { who: Actor; text: string; until: number; since: number }
interface Group { list: Actor[]; speaker: number; until: number; topic: string }

export class Live {
  readonly actors: Actor[] = [];
  me: Actor | null = null;
  readonly bubbles: Bubble[] = [];
  private readonly statics: Thing[] = [];
  private readonly chairs = new Map<string, { thing: Thing; seat: Seat; push: number }>();
  private readonly pool: Thing[] = [];
  private used = 0;
  private syncAt = -1;
  private groups = new Map<string, Group>();
  private waiterState = { step: 0, until: 0, table: -1 };
  private wants = new Set<Actor>();
  game: Game | null = null;
  /** Rises when tea glasses clink, a ball bounces, people laugh: for the sounds. */
  readonly noises: Array<{ kind: 'glass' | 'ball' | 'tile' | 'laugh' | 'door' | 'net'; at: V3 }> = [];
  mix: [number, number] = [1, 0];

  constructor(readonly place: Place, readonly stage: Stage, readonly props: Props, readonly wardrobe: Wardrobe, readonly scene: () => Moment2) {
    const d = place.d;
    stage.things.length = 0; stage.people.length = 0;
    for (const q of d.items) this.statics.push(this.thing(q.prop, put(q.p, q.yaw, q.s ?? 1), q.p));
    for (const s of d.seats) if (s.chair) this.chairs.set(s.id, { thing: this.thing(s.chair, put(s.p, s.yaw), [s.p[0], s.p[1], 0.2]), seat: s, push: 0.17 });
    if (d.extra?.hoop) this.game = new Basket(this, d.extra.hoop as V3);
    if (d.extra?.goals) this.game = new Football(this, d.extra.goals as XY[], d.extra.half as XY);
  }
  get indoors(): boolean { return !this.place.d.outdoor; }
  seatOf(id: string): Seat | undefined { return this.place.d.seats.find((s) => s.id === id); }
  standOf(id: string): Stand | undefined { return this.place.d.stands.find((s) => s.id === id); }

  private thing(prop: string, model: M4, at: V3): Thing {
    const mesh = this.props.mesh.get(prop);
    if (!mesh) throw new Error(`no such thing: ${prop}`);
    const probe = new Float32Array(18);
    this.place.probe([at[0], at[1], at[2] - 0.4], this.mix[0], this.mix[1], probe);
    return { mesh, model, probe };
  }
  /** Something that is there for this one picture. */
  show(prop: string, model: M4): void {
    const mesh = this.props.mesh.get(prop);
    if (!mesh) return;
    let t = this.pool[this.used];
    if (!t) { t = { mesh, model, probe: new Float32Array(18) }; this.pool.push(t); }
    t.mesh = mesh; t.model = model; this.used++;
    this.place.probe([model[12], model[13], model[14] - 0.6], this.mix[0], this.mix[1], t.probe!);
    this.stage.things.push(t);
  }

  say(a: Actor, text: string, t: number, secs = 1.5 + text.length * 0.055): void {
    const old = this.bubbles.findIndex((b) => b.who === a);
    if (old >= 0) this.bubbles.splice(old, 1);
    this.bubbles.push({ who: a, text, since: t, until: t + secs });
    a.talkUntil = Math.max(a.talkUntil, t + secs * 0.85);
  }
  gesture(a: Actor, motion: MotionName, t: number, secs = 1.9): void { if (a.inGame) return; a.gesture = { motion, until: t + secs }; }
  lookAt(a: Actor, at: V3, t: number, secs = 2): void { a.gaze = at; a.gazeUntil = t + secs; }

  // ------------------------------------------------------------------ coming and going
  add(who: Person, bareheaded = false): Actor { const a = new Actor(who, this.wardrobe, bareheaded); this.actors.push(a); return a; }

  private spotFree(id: string, but: Actor): boolean { return !this.actors.some((a) => a !== but && !a.leaving && (a.seat?.id === id || a.stand?.id === id)); }

  /** Children sit nearer the edge, or their legs would end in the cushion. */
  sitting(a: Actor, s: Seat | Stand): XY { const f = a.child && 'style' in s && s.style !== 'bed' ? (s.style === 'sofa' ? 0.17 : 0.09) : 0; return [s.p[0] + Math.cos(s.yaw) * f, s.p[1] + Math.sin(s.yaw) * f]; }

  /** Everybody straight to his place: what one finds on opening the door. */
  private settle(a: Actor, spot: string, t: number): void {
    const s = this.seatOf(spot), q = this.standOf(spot);
    a.seat = s ?? null; a.stand = q ?? null; a.path = []; a.slide = null; a.arrive = null;
    const at = s ?? q;
    if (at) { [a.x, a.y] = this.sitting(a, at); a.yaw = at.yaw; }
    if (s) { const c = this.chairs.get(s.id); if (c) c.push = 0; }
    a.mt = (t % 500) + a.who.seed * 0.7;
  }

  walkTo(a: Actor, to: XY, then?: () => void): void {
    const go = () => { a.path = this.place.path([a.x, a.y], to); a.arrive = then ?? null; };
    if (a.seat) this.rise(a, go); else { a.stand = null; go(); }
  }
  private rise(a: Actor, then: () => void): void {
    const s = a.seat!, out = s.out ?? this.place.near(a.x, a.y);
    a.path = []; a.arrive = null;
    a.set('idle', {}, s.style === 'bed' ? 1 : 0.62);
    a.slide = { x0: a.x, y0: a.y, a0: a.yaw, x1: out[0], y1: out[1], a1: Math.atan2(out[1] - a.y, out[0] - a.x), t: 0, T: s.style === 'bed' ? 1.1 : 0.85, chair: s.style === 'bed' ? undefined : 'rise', done: () => { a.seat = null; then(); } };
    a.tea = 0; a.held = null;
  }
  /** Walk there, then sit down or stand as the spot asks. */
  goSpot(a: Actor, spot: string, then?: () => void): void {
    const s = this.seatOf(spot), q = this.standOf(spot);
    if ((s && a.seat === s) || (q && a.stand === q)) { then?.(); return; }
    const way = s ? s.out ?? [s.p[0], s.p[1]] : q ? q.way ?? [q.p[0], q.p[1]] : null;
    if (!way) return;
    this.walkTo(a, way as XY, () => {
      if (!this.spotFree(spot, a)) { a.wait = 1.5; a.arrive = () => this.goSpot(a, spot, then); return; }
      const at = (s ?? q)!;
      if (s) a.seat = s; else a.stand = q!;
      const [x1, y1] = this.sitting(a, at);
      a.slide = { x0: a.x, y0: a.y, a0: a.yaw, x1, y1, a1: at.yaw, t: 0, T: s ? 0.95 : 0.45, chair: s && s.style !== 'bed' ? 'sit' : undefined, done: then };
      if (s?.table !== undefined) a.teaAt = 0;
    });
  }

  private sync(t: number, first: boolean): void {
    let behind = 0; // one after the other through the door
    const plan = doings(this.scene()), have = new Map(this.actors.filter((a) => a !== this.me && !a.leaving).map((a) => [a.who.key, a]));
    for (const w of plan) {
      let a = have.get(w.who.key);
      have.delete(w.who.key);
      if (!a) {
        if (this.actors.some((q) => q.leaving && q.who.key === w.who.key)) continue;
        a = this.add(w.who);
        a.doing = w;
        if (first) { this.settle(a, w.spot, t); if (a.seat?.table !== undefined) { const r = dice(a.who.seed, Math.floor(w.since)); a.tea = r < 0.6 ? 1 : r < 0.85 ? 2 : 0; a.teaAt = t - r * 50; } }
        else {
          const o = this.place.d.door;
          a.x = o.out[0]; a.y = o.out[1]; a.yaw = o.yaw; a.hidden = true; a.wait = 0.05 + behind++ * 1.15;
          const me = a;
          a.arrive = () => { me.hidden = false; this.noises.push({ kind: 'door', at: [me.x, me.y, 1] }); me.set('walk', { speed: me.pace }); me.snap(); me.path = [[o.in[0], o.in[1]]]; me.arrive = () => this.goSpot(me, me.doing?.spot ?? w.spot); };
          if (w.act === 'play') { a.hidden = false; a.wait = 0; a.arrive = null; a.x += (dice(a.who.seed, 1) - 0.5) * 3; a.y += (dice(a.who.seed, 2) - 0.5) * 0.8; a.set('walk', { speed: a.pace }); a.snap(); a.path = [this.place.near(o.in[0] + (a.x - o.out[0]) * 0.4, o.in[1] + (a.y - o.out[1]))]; }
        }
        if (w.act === 'play') this.game?.join(a, w.team ?? 0, first);
      } else {
        const was = a.doing;
        a.doing = w;
        if (!a.own && !a.hidden && was?.spot !== w.spot && w.act !== 'play' && w.act !== 'waiter') { const me = a; this.goSpot(me, w.spot); }
      }
    }
    for (const a of have.values()) if (!a.own) this.leave(a);
    // who sits with whom
    const g = new Map<string, Group>();
    for (const a of this.actors) {
      if (a.leaving || a.hidden || !a.doing?.group || a.path.length) continue;
      const k = a.doing.group, old = g.get(k) ?? { list: [], speaker: this.groups.get(k)?.speaker ?? 0, until: this.groups.get(k)?.until ?? 0, topic: a.doing.topic ?? 'sohbet' };
      old.list.push(a); g.set(k, old);
    }
    this.groups = g;
  }
  leave(a: Actor, then?: () => void): void {
    if (a.hidden) { a.gone = true; then?.(); return; }
    a.leaving = true; a.doing = null; a.inGame = false; this.game?.drop(a);
    const o = this.place.d.door;
    this.walkTo(a, [o.in[0], o.in[1]], () => { a.path = [[o.out[0], o.out[1]]]; this.noises.push({ kind: 'door', at: [o.in[0], o.in[1], 1] }); a.arrive = () => { a.gone = true; then?.(); }; });
  }

  // ------------------------------------------------------------------ one step in time
  update(t: number, dt: number): void {
    this.stage.things.length = 0; this.used = 0;
    if (this.syncAt >= 0 && Math.abs(t - this.syncAt) > 6) { // nobody looked for a while: life has gone on
      for (let i = this.actors.length - 1; i >= 0; i--) { const a = this.actors[i]; if (!a.own && a !== this.me) { this.game?.drop(a); a.gone = true; this.actors.splice(i, 1); } }
      this.bubbles.length = 0; this.waiterState = { step: 0, until: 0, table: -1 }; this.syncAt = -1;
    }
    if (this.syncAt < 0) { this.sync(t, true); this.syncAt = t; } else if (Math.abs(t - this.syncAt) > 0.5) { this.sync(t, false); this.syncAt = t; }
    this.talk(t);
    this.serve(t);
    this.game?.update(t, dt);
    const manual = this.me && this.me.manualSpeed > 0 && !this.me.seat && !this.me.slide && !this.me.inGame && !this.me.leaving ? this.me : null;
    for (const a of this.actors) {
      if (a === manual) a.set('walk', { speed: a.manualSpeed }, 0.18);
      else this.move(a, t, dt);
    }
    for (let i = this.actors.length - 1; i >= 0; i--) if (this.actors[i].gone) this.actors.splice(i, 1);
    for (let i = this.bubbles.length - 1; i >= 0; i--) if (t > this.bubbles[i].until || this.bubbles[i].who.gone) this.bubbles.splice(i, 1);
    this.stage.people.length = 0;
    for (const a of this.actors) {
      if (a.hidden) continue;
      if (a !== manual && !a.path.length && !a.slide && !a.inGame) this.perform(a, t);
      a.act(t, dt);
      this.place.probe([a.x, a.y, 0], this.mix[0], this.mix[1], a.body.probe);
      this.stage.people.push(a.body);
      this.belongings(a, t);
    }
    this.tables(t);
    for (const s of this.statics) this.stage.things.push(s);
    for (const c of this.chairs.values()) {
      const taken = this.actors.some((a) => a.seat === c.seat), to = taken ? 0 : 0.17;
      if (Math.abs(to - c.push) > 1e-3) { c.push += clamp(to - c.push, -dt * 0.5, dt * 0.5); }
      c.thing.model = put([c.seat.p[0] + Math.cos(c.seat.yaw) * c.push, c.seat.p[1] + Math.sin(c.seat.yaw) * c.push, 0], c.seat.yaw);
      this.stage.things.push(c.thing);
    }
  }
  /** After the light has changed. */
  relight(): void { for (const s of [...this.statics, ...[...this.chairs.values()].map((c) => c.thing)]) this.place.probe([s.model[12], s.model[13], s.model[14] - 0.4], this.mix[0], this.mix[1], s.probe!); }

  /** Steps toward a point; true once there. */
  step(a: Actor, x: number, y: number, speed: number, dt: number, face?: number): boolean {
    const dx = x - a.x, dy = y - a.y, d = Math.hypot(dx, dy), s = Math.min(d, speed * dt);
    if (d > 1e-4) { a.x += (dx / d) * s; a.y += (dy / d) * s; }
    const want = face ?? (d > 0.05 ? Math.atan2(dy, dx) : a.yaw);
    a.yaw += turn(a.yaw, want) * (1 - Math.exp(-dt * 9));
    return d <= speed * dt + 0.02;
  }
  private move(a: Actor, t: number, dt: number): void {
    if (a.slide) {
      const s = a.slide; s.t += dt;
      const f = s.t / s.T, sit = s.chair === 'sit', rise = s.chair === 'rise';
      const k = smooth(rise ? 0.32 : 0, sit ? 0.78 : 1, f);
      a.x = lerp(s.x0, s.x1, k); a.y = lerp(s.y0, s.y1, k);
      a.yaw = s.a0 + turn(s.a0, s.a1) * smooth(rise ? 0.4 : 0, sit ? 0.6 : 1, f);
      if (a.seat && !rise && (sit ? f >= 0.45 : !s.done || a.motion === 'walk')) this.perform(a, t);
      else if (a.motion === 'walk') a.set('idle', {}, 0.35);
      if (s.t >= s.T) { a.slide = null; s.done?.(); }
      return;
    }
    if (a.wait > 0) { a.wait -= dt; if (a.motion === 'walk') a.set('idle'); if (a.wait <= 0) { const f = a.arrive; a.arrive = null; f?.(); } return; }
    if (!a.path.length) return;
    // give way to somebody just in front
    let speed = a.pace * (a.leaving && a.child ? 1.1 : 1);
    const [px, py] = a.path[0], dir = Math.atan2(py - a.y, px - a.x);
    for (const o of this.actors) {
      if (o === a || o.gone) continue;
      const dx = o.x - a.x, dy = o.y - a.y, d = Math.hypot(dx, dy);
      if (d < 0.62 && Math.abs(turn(dir, Math.atan2(dy, dx))) < 0.8 && o.path.length && o.who.seed > a.who.seed) speed *= 0.25;
      else if (d < 0.42 && Math.abs(turn(dir, Math.atan2(dy, dx))) < 1.2) { const s = turn(dir, Math.atan2(dy, dx)) > 0 ? -1 : 1, nx = a.x + Math.cos(dir + (s * Math.PI) / 2) * dt * 0.5, ny = a.y + Math.sin(dir + (s * Math.PI) / 2) * dt * 0.5, c = this.place.cell(nx, ny); if (c >= 0 && this.place.free[c]) { a.x = nx; a.y = ny; } }
    }
    // Rotate into tight corners before striding out. Ease up at the final destination.
    speed *= 1 - 0.85 * smooth(0.45, 2.6, Math.abs(turn(a.yaw, dir)));
    if (a.path.length === 1) speed = Math.min(speed, Math.sqrt(6 * Math.hypot(px - a.x, py - a.y)));
    a.set('walk', { speed }, 0.22);
    if (this.step(a, px, py, speed, dt)) {
      a.path.shift();
      if (!a.path.length) { const f = a.arrive; a.arrive = null; if (f) f(); if (!a.path.length && !a.slide) a.set('idle', {}, 0.35); }
    }
  }

  private table(a: Actor): Table | undefined { return a.seat?.table !== undefined ? this.place.d.tables[a.seat.table] : undefined; }

  /** Chooses the motion that goes with what somebody is at. */
  private perform(a: Actor, t: number): void {
    const s = a.seat, q = a.stand, act: Act = a.doing?.act ?? (s ? 'sit' : 'stand'), tb = this.table(a), size = a.body.look.size;
    a.held = null;
    if (a.gesture) { a.set(a.gesture.motion, s ? { seat: s.h, table: tb?.p[2], edge: s.edge } : {}, 0.3); return; }
    if (s) {
      const at = { seat: s.h, table: tb?.p[2], edge: s.edge ?? 0.28 }, glass: V3 | undefined = tb && [((s.edge ?? 0.28) + 0.14) / size, -0.17 / size, tb.p[2] / size];
      const lounging = s.style === 'sofa' || s.style === 'bench';
      switch (act) {
        case 'okey': case 'kart': case 'tavla': if (a.tea === 1 && dice(Math.floor(t / 11 + a.who.seed), a.who.seed) > 0.72) a.set('tea', { ...at, thing: glass }); else a.set('okey', at); return;
        case 'tea': case 'coffee': if (tb ? a.tea === 1 : lounging) a.set('tea', { ...at, thing: glass ?? [0.34, -0.17, s.h + 0.16] }); else a.set(tb ? 'lean' : 'sofa', at); return;
        case 'lean': a.set(tb ? 'lean' : 'sit', at); return;
        case 'paper': a.set('paper', at); return;
        case 'phone': a.set('phone', at); return;
        case 'read': a.set('phone', at); return;
        case 'laptop': a.set('laptop', at); return;
        case 'write': a.set('write', at); return;
        case 'eat': case 'cake': a.set('eat', at); return;
        case 'laugh': a.set(Math.sin(t * 0.7 + a.who.seed) > 0.2 ? 'laugh' : 'sofa', { seat: s.h }); return;
        case 'sleep': a.set('sleep', { seat: s.h }, 1); return;
        case 'cheer': a.set('clapping', { seat: s.h }); return;
        default: a.set(lounging && s.style === 'sofa' ? 'sofa' : 'sit', s.style === 'sofa' ? { seat: s.h } : at);
      }
      return;
    }
    const at = { table: q?.table, edge: q?.edge }, rest: MotionName = a.child ? 'idle' : pick(['idle', 'behindBack', 'armsCrossed', 'idle'], a.who.seed, Math.floor(t / 37));
    switch (act) {
      case 'browse': a.set('browse', { thing: q?.thing ? [q.thing[0] / size, q.thing[1] / size, q.thing[2] / size] : undefined }); break;
      case 'counter': { const c = this.customer(a); if (c) this.lookAt(a, c.head(), t, 1); a.set('counter', at); break; }
      case 'pay': { const k = this.keeper(); if (k) this.lookAt(a, k.head(), t, 1); a.set(Math.floor(t * 0.35 + a.who.seed) % 3 === 0 ? 'hand2' : 'idle'); break; }
      case 'knead': case 'prep': case 'wash': a.set('wipe', at); break;
      case 'dust': a.set('wipe', { table: 1.15, edge: 0.3 }); break;
      case 'cook': a.set('cook', at); break;
      case 'oven': a.set('cook', { table: 0.86, edge: 0.34 }); break;
      case 'warm': a.set('counter', { table: 0.9, edge: 0.26 }); break;
      case 'seller': a.set(dice(Math.floor(t / 9 + a.who.seed), a.who.seed) > 0.5 ? 'callOut' : 'counter', at); break;
      case 'talk': a.set('talkStand'); break;
      case 'watchTV': case 'look': a.set(rest); if (this.place.d.tv && act === 'watchTV') this.lookAt(a, this.place.d.tv, t, 1); else if (this.game) this.lookAt(a, this.game.ball, t, 1); break;
      case 'floorPlay': a.set('floorPlay', {}, 0.8); break;
      case 'lieTV': a.set('lieTV', {}, 1); break;
      case 'cheer': a.set('cheer'); break;
      case 'waiter': if (!a.carry) a.set(rest); else a.set('stand'); break;
      default: a.set(rest);
    }
  }
  private customer(a: Actor): Actor | undefined { return this.actors.find((o) => o !== a && !o.path.length && (o.stand?.role === 'counterfront' || (o === this.me && Math.hypot(o.x - a.x, o.y - a.y) < 2.2))); }
  keeper(): Actor | undefined { return this.actors.find((o) => !o.leaving && (o.doing?.act === 'counter' || o.stand?.role === 'cook')); }

  // ------------------------------------------------------------------ talk
  private talk(t: number): void {
    const tv = this.place.d.tv, me = this.me;
    for (const g of this.groups.values()) {
      if (g.list.length < 2) continue;
      if (t > g.until) {
        const quiet = (a: Actor) => ['paper', 'phone', 'sleep', 'laptop', 'read', 'write'].includes(a.doing?.act ?? '');
        g.speaker = Math.floor(dice(Math.floor(t * 10), g.list.length, g.list[0].who.seed) * g.list.length); g.until = t + 2.6 + dice(Math.floor(t * 7), 3) * 4.5;
        const s = g.list[g.speaker];
        if (s && !quiet(s) && !s.gesture) {
          s.talkUntil = g.until - 0.8;
          const near = !me || Math.hypot(s.x - me.x, s.y - me.y) < 4.5;
          if (this.bubbles.length < (near ? 3 : 1) && dice(Math.floor(t * 5), s.who.seed) < (near ? 0.5 : 0.22)) this.say(s, pick((s.child ? TALK[`${g.topic}_c`] : undefined) ?? TALK[g.topic] ?? TALK.sohbet, Math.floor(t * 3), s.who.seed), t);
          if (dice(Math.floor(t * 11), 5) > 0.86) this.noises.push({ kind: 'laugh', at: [s.x, s.y, 1.2] });
        }
      }
      const s = g.list[g.speaker] ?? g.list[0], watching = tv && this.place.d.name === 'Ev';
      for (const a of g.list) {
        if (a.own || t < a.gazeUntil - 0.3) continue;
        const act = a.doing?.act;
        if (act === 'eat' || act === 'okey' || act === 'kart' || act === 'tavla' || act === 'paper' || act === 'phone' || act === 'laptop' || act === 'write' || act === 'read' || act === 'floorPlay') { if (a !== s && dice(Math.floor(t / 3), a.who.seed) > 0.6) this.lookAt(a, s.head(), t, 1.4); continue; }
        if (watching && (act === 'sofa' || act === 'tea' || act === 'sit') && dice(Math.floor(t / 6), a.who.seed) > 0.35) this.lookAt(a, tv!, t, 1);
        else { const o = a === s ? g.list[(g.speaker + 1 + Math.floor(t / 4) % (g.list.length - 1)) % g.list.length] : s; if (o !== a) this.lookAt(a, o.head(), t, 1); }
      }
    }
    if (tv) for (const a of this.actors) if (!a.doing?.group && a.seat && t > a.gazeUntil - 0.3 && (a.doing?.act === 'sofa' || a.doing?.act === 'sit' || a.doing?.act === 'tea') && dice(Math.floor(t / 9), a.who.seed) > 0.3) this.lookAt(a, tv, t, 1);
    for (const a of this.actors) if (a.doing?.act === 'seller' && a.motion === 'callOut' && a.ret === 1 && this.bubbles.length < 3 && dice(Math.floor(t / 4), a.who.seed) > 0.62 && !this.bubbles.some((b) => b.who === a)) this.say(a, pick(SELLERS, Math.floor(t / 5), a.who.seed), t, 2.2);
  }

  /** The two exchange a few words. */
  chat(a: Actor, b: Actor, set: string, t: number): void {
    const [q, r] = pick(CHATS[set] ?? CHATS.musteri, Math.floor(t * 2), b.who.seed);
    this.lookAt(a, b.head(), t, 6); this.lookAt(b, a.head(), t, 6);
    this.say(a, q, t);
    this.after(1.7 + q.length * 0.045, () => { const n = this.now; this.say(b, r, n); this.lookAt(b, a.head(), n, 3); });
  }
  private readonly later: Array<{ at: number; f: () => void }> = [];
  now = 0;
  after(secs: number, f: () => void): void { this.later.push({ at: this.now + secs, f }); }
  tick(t: number): void { this.now = t; for (let i = this.later.length - 1; i >= 0; i--) if (t >= this.later[i].at) { const f = this.later[i].f; this.later.splice(i, 1); f(); } }

  // ------------------------------------------------------------------ the waiter
  /** Somebody asked for a glass. */
  order(a: Actor, drink = 'cay'): void { a.drink = drink; a.tea = 0; this.wants.add(a); }
  private serve(t: number): void {
    const w = this.actors.find((a) => a.doing?.act === 'waiter' && !a.leaving), st = this.waiterState;
    for (const a of this.actors) if (a.tea === 1 && t - a.teaAt > 75 + dice(a.who.seed, 5) * 60) { a.tea = 2; a.teaAt = t; }
    if (!w) { for (const a of this.wants) { this.wants.delete(a); this.after(4, () => { a.tea = 1; a.teaAt = this.now; }); } return; }
    if (w.path.length || w.slide || w.gesture) return;
    if (st.step === 0) {
      if (t < st.until) return;
      const need = new Map<number, number>();
      for (const a of this.actors) if (a.seat?.table !== undefined && !a.path.length && !a.child && (this.wants.has(a) || (!a.own && a.tea !== 1 && t - a.teaAt > 25 && ['okey', 'kart', 'tavla', 'tea', 'sit', 'lean', 'paper'].includes(a.doing?.act ?? '')))) need.set(a.seat.table, (need.get(a.seat.table) ?? 0) + (this.wants.has(a) ? 10 : 1));
      let best = -1, n = 0;
      for (const [k, v] of need) if (v > n) { n = v; best = k; }
      if (best < 0) { st.until = t + 3; return; }
      st.table = best; st.step = 1;
      this.goSpot(w, 'garson', () => { w.gesture = { motion: 'hand2', until: this.now + 1.4 }; this.after(1.2, () => { w.carry = 'tray'; }); });
    } else if (st.step === 1) {
      if (!w.carry) return;
      const T = this.place.d.tables[st.table]; let to: XY | null = null, bd = 1e9;
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, x = T.p[0] + Math.cos(a) * (T.w / 2 + 0.62), y = T.p[1] + Math.sin(a) * (T.w / 2 + 0.62), c = this.place.cell(x, y); if (c < 0 || !this.place.free[c]) continue; let d = Math.hypot(x - w.x, y - w.y) * 0.5; for (const o of this.actors) if (o !== w && !o.path.length) d += Math.max(0, 0.85 - Math.hypot(o.x - x, o.y - y)) * 9; /* not right behind somebody's back */ if (d < bd) { bd = d; to = [x, y]; } }
      st.step = 2;
      this.walkTo(w, to ?? this.place.near(T.p[0], T.p[1]), () => { w.slide = { x0: w.x, y0: w.y, a0: w.yaw, x1: w.x, y1: w.y, a1: Math.atan2(T.p[1] - w.y, T.p[0] - w.x), t: 0, T: 0.4 }; });
    } else if (st.step === 2) {
      const at = this.actors.filter((a) => a.seat?.table === st.table && !a.child && a.tea !== 1 && (!a.own || this.wants.has(a)));
      if (at.length) {
        const a = at[0]; w.gesture = { motion: 'hand2', until: t + 1.3 };
        this.after(0.7, () => { a.tea = 1; a.teaAt = this.now; this.noises.push({ kind: 'glass', at: [a.x, a.y, 0.8] }); if (this.wants.delete(a)) { this.say(w, 'Afiyet olsun.', this.now); this.after(1.4, () => this.say(a, pick(THANKS, Math.floor(this.now), 3), this.now)); } });
        return;
      }
      st.step = 3; w.carry = null; w.carry = 'tray';
      this.goSpot(w, 'garson', () => { w.carry = null; st.step = 0; st.until = this.now + 5 + dice(Math.floor(this.now), 8) * 9; });
      if (w.stand?.id === 'garson') { w.carry = null; st.step = 0; st.until = t + 6; }
    }
  }

  // ------------------------------------------------------------------ things in hands and on tables
  private grip(a: Actor, side: number, forward = 0): V3 {
    const o = side > 0 ? 0 : 7, r: V3 = [a.x, a.y, a.z], f = a.body.skeleton.world(B.FI2_L + o, r, a.yaw), h = a.body.skeleton.world(B.THU_L + o, r, a.yaw), w = a.body.skeleton.world(B.HAN_L + o, r, a.yaw), m: V3 = [(f[0] + h[0]) / 2, (f[1] + h[1]) / 2, (f[2] + h[2]) / 2];
    return add(m, [(m[0] - w[0]) * forward, (m[1] - w[1]) * forward, (m[2] - w[2]) * forward]);
  }
  private facing(at: V3, toward: V3): M4 { const x = norm(sub(at, toward)), y = norm(cross([0, 0, 1], x)), z = cross(x, y); return fromM3([...x, ...y, ...z] as unknown as M3, at); }
  private onTable(a: Actor, prop: string, ahead: number, side: number, turnBy = 0, sc = 1): void {
    const s = a.seat!, T = this.table(a)!, f = (s.edge ?? 0.28) + ahead, c = Math.cos(s.yaw), q = Math.sin(s.yaw);
    this.show(prop, put([s.p[0] + c * f - q * side, s.p[1] + q * f + c * side, T.p[2]], s.yaw + turnBy, sc));
  }
  private belongings(a: Actor, t: number): void {
    const act = a.doing?.act, seated = a.seat && !a.slide, tb = seated ? this.table(a) : undefined;
    if (a.carry === 'tray') {
      const h = a.body.skeleton.world(B.HAN_L, [a.x, a.y, 0], a.yaw), at: V3 = [h[0] + Math.cos(a.yaw) * 0.10, h[1] + Math.sin(a.yaw) * 0.10, h[2] + 0.035]; this.show(this.waiterState.step < 3 ? 'tepsi_dolu' : 'tepsi', put(at, a.yaw)); return;
    }
    if (a.motion === 'phone') { const p = this.grip(a, -1, 0.15); this.show(act === 'read' ? 'kitap' : 'telefon', act === 'read' ? put([p[0], p[1], p[2] + 0.02], a.yaw + Math.PI) : this.facing(p, a.head())); }
    else if (a.motion === 'paper') { const l = this.grip(a, 1), r = this.grip(a, -1); this.show('gazete', put([(l[0] + r[0]) / 2 + Math.cos(a.yaw) * 0.02, (l[1] + r[1]) / 2 + Math.sin(a.yaw) * 0.02, (l[2] + r[2]) / 2 - 0.12], a.yaw)); }
    else if (a.motion === 'cook') this.show('kepce', put(add(this.grip(a, -1), [0, 0, -0.20]), a.yaw));
    else if (a.motion === 'wipe' && (act === 'wash' || act === 'dust' || act === 'prep')) { const h = this.grip(a, -1); this.show(act === 'prep' ? 'domates' : 'bez', put([h[0], h[1], h[2] - 0.03], t * 0.5)); }
    else if (a.motion === 'browse' && a.ret) { const g = this.grip(a, a.ret, 0.3), k = this.place.d.name; this.show(k === 'Manav' || k === 'Pazar Yeri' ? pick(['domates', 'elma', 'elma'], a.who.seed, Math.floor(t / 7)) : k === 'Kafe' ? 'kitap' : k === 'Ekmek Fırını' ? 'simit' : 'paket_cay', put([g[0], g[1], g[2] - 0.05], a.yaw)); }
    if ((a.motion === 'walk' || a.motion === 'idle' || a.motion === 'stand') && (a.doing?.bags || a.held === 'poset' || (a.leaving && this.place.d.stands.some((s) => s.role === 'counterfront') && this.place.d.name !== 'Kafe' && this.place.d.name !== 'Kıraathane'))) this.show('poset', put(this.grip(a, -1), a.yaw));
    if (!tb || !a.seat || a.child && act !== 'eat' && act !== 'write') { if (seated && !tb && a.motion === 'tea') { if (a.ret) this.show('cay_bardak', put(add(this.grip(a, -1), [0, 0, -0.035]), a.yaw)); } return; }
    // his place at the table
    const drink = act === 'coffee' || a.drink !== 'cay' ? (a.drink !== 'cay' ? a.drink : a.who.seed % 2 ? 'latte' : 'kahve_fincan') : 'cay';
    if (act === 'laptop') this.onTable(a, 'laptop', 0.17, 0);
    if (act === 'write') { this.onTable(a, 'defter', 0.12, 0); this.show('kalem', put(this.grip(a, -1), a.yaw)); }
    if (act === 'eat') { this.onTable(a, tb.kind === 'yemek' ? (Math.floor(t / 90) % 2 ? 'yemek' : 'corba') : a.child ? 'tost' : 'yemek', 0.15, 0); if (tb.kind === 'yemek') this.onTable(a, 'su', 0.26, 0.15); }
    if (act === 'cake') this.onTable(a, 'pasta', 0.13, -0.03, 1);
    if (a.tea && act !== 'eat') {
      const hand = a.motion === 'tea' && a.ret;
      if (hand) { const p = add(this.grip(a, -1), [0, 0, -0.035]); this.show(drink === 'cay' ? 'cay_bardak' : drink, put(p, a.yaw)); if (drink === 'cay') this.onTable(a, 'tabak_cay', 0.14, -0.17); } else this.onTable(a, a.tea === 2 && drink === 'cay' ? 'cay_bos' : drink, 0.14, -0.17, a.who.seed);
    }
    if (act === 'okey') this.onTable(a, 'istaka', 0.045, 0); else if (act === 'kart') { const l = this.grip(a, 1); this.show('kartlar', put([l[0], l[1], l[2] - 0.03], a.yaw)); }
  }
  private tables(t: number): void {
    this.place.d.tables.forEach((T, i) => {
      const at = this.actors.filter((a) => a.seat?.table === i && !a.slide), act = at.find((a) => ['okey', 'kart', 'tavla'].includes(a.doing?.act ?? ''))?.doing?.act;
      if (act) this.show(act === 'okey' ? 'okey_orta' : act === 'kart' ? 'kart_orta' : 'tavla', put(T.p, T.r * Math.PI / 180 + (act === 'okey' ? 0.4 : 0), act === 'okey' ? 0.72 : 1));
      else if (T.kind === 'yemek' && at.some((a) => a.doing?.act === 'eat')) { this.show('salata', put([T.p[0], T.p[1] + 0.05, T.p[2]], 0)); this.show('ekmek_dilim', put([T.p[0] - 0.28, T.p[1] - 0.02, T.p[2]], 0.6)); this.show('tencere', put([T.p[0] + 0.32, T.p[1] + 0.02, T.p[2]], 0.3)); }
      if (act === 'okey' && dice(Math.floor(t * 1.3), i, 4) > 0.93) this.noises.push({ kind: 'tile', at: T.p });
    });
    // spare glasses of those who are playing, and tables just left
  }
  /** Bone positions are needed for the pictures' pose array. */
  static readonly BLINK = P.BLINK;
}
