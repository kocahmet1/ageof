// Ball games in the school yard: everybody runs, passes, shoots and fetches by simple rules.
import type { Actor, Live } from './Live';
import { add, clamp, dice, lerp, place as put, turn, wander, type V3 } from './math';

export interface Game {
  readonly ball: V3;
  join(a: Actor, team: number, placed: boolean): void;
  drop(a: Actor): void;
  update(t: number, dt: number): void;
  /** For the board at the edge of the picture. */
  score(): string | null;
  /** The player's man gets the ball next. */
  favour: Actor | null;
}
interface Player { a: Actor; team: number; keeper: boolean; tx: number; ty: number; until: number; home: [number, number] }

abstract class BallGame implements Game {
  readonly ball: V3 = [0, 0, 0.12];
  protected v: V3 = [0, 0, 0];
  protected holder: Player | null = null;
  protected readonly men: Player[] = [];
  protected spin = 0;
  favour: Actor | null = null;
  constructor(protected readonly live: Live, protected readonly r: number, protected readonly prop: string) {}
  join(a: Actor, team: number, placed: boolean): void {
    if (this.men.some((m) => m.a === a)) return;
    const s = a.stand ?? (a.doing ? this.live.standOf(a.doing.spot) : undefined), home: [number, number] = s ? [s.p[0], s.p[1]] : [a.x, a.y];
    const add_ = () => { a.inGame = true; a.stand = null; this.men.push({ a, team, keeper: s?.role === 'keeper', tx: home[0], ty: home[1], until: 0, home }); };
    if (placed || a === this.live.me) add_(); else { const old = a.arrive; a.arrive = () => { void old; add_(); }; }
  }
  drop(a: Actor): void { const i = this.men.findIndex((m) => m.a === a); if (i >= 0) { if (this.holder === this.men[i]) this.holder = null; this.men.splice(i, 1); } a.inGame = false; }
  abstract update(t: number, dt: number): void;
  abstract score(): string | null;
  protected run(m: Player, x: number, y: number, speed: number, dt: number, face?: number): boolean {
    const a = m.a, d = Math.hypot(x - a.x, y - a.y);
    if (d < 0.12) { a.yaw += turn(a.yaw, face ?? a.yaw) * (1 - Math.exp(-dt * 7)); return true; }
    // keep out of each other's way
    let ox = 0, oy = 0; for (const o of this.men) if (o !== m) { const q = Math.hypot(o.a.x - a.x, o.a.y - a.y); if (q < 0.7 && q > 0.01) { ox += ((a.x - o.a.x) / q) * (0.7 - q); oy += ((a.y - o.a.y) / q) * (0.7 - q); } }
    const v = Math.min(speed * (a.child ? 0.85 : 1), 0.8 + d * 2.2);
    this.live.step(a, x + ox * 2, y + oy * 2, v, dt);
    a.set('walk', { speed: v }, 0.25); a.extra.speed = v;
    return false;
  }
  protected toBall(a: Actor): number { return Math.atan2(this.ball[1] - a.y, this.ball[0] - a.x); }
  /** Free flight, bounces, rolling. */
  protected fall(dt: number, limit: [number, number]): void {
    const b = this.ball, v = this.v;
    v[2] -= 9.8 * dt;
    for (let i = 0; i < 3; i++) b[i] += v[i] * dt;
    if (b[2] < this.r) { b[2] = this.r; if (v[2] < -0.7) { this.live.noises.push({ kind: 'ball', at: [...b] }); v[2] *= -0.68; } else v[2] = 0; const k = Math.exp(-dt * (this.prop === 'top_futbol' ? 0.75 : 0.9)); v[0] *= k; v[1] *= k; }
    for (const i of [0, 1]) if (Math.abs(b[i]) > limit[i]) { b[i] = Math.sign(b[i]) * limit[i]; v[i] *= -0.45; }
    this.spin += Math.hypot(v[0], v[1]) * dt / this.r;
  }
  protected draw(): void { const a = Math.atan2(this.v[1], this.v[0]), m = put(this.ball, a), c = Math.cos(this.spin), s = Math.sin(this.spin); const x = [m[0], m[1], m[2]], z = [m[8], m[9], m[10]]; for (let i = 0; i < 3; i++) { m[i] = x[i] * c - z[i] * s; m[8 + i] = x[i] * s + z[i] * c; } this.live.show(this.prop, m); }
}

export class Basket extends BallGame {
  private phase: 'loose' | 'dribble' | 'shoot' | 'fly' = 'loose';
  private flight: { from: V3; to: V3; t: number; T: number; h: number; made: boolean } | null = null;
  private last: Player | null = null;
  private readonly points = [0, 0];
  private shots = 0;
  constructor(live: Live, private readonly hoop: V3) { super(live, 0.12, 'top_basket'); this.ball[0] = 4; }
  score(): string | null { return this.men.length > 1 ? `Kırmızı ${this.points[0]} – ${this.points[1]} Mavi` : null; }

  override update(t: number, dt: number): void {
    const H = this.hoop, men = this.men;
    if (this.holder && !men.includes(this.holder)) { this.holder = null; this.phase = 'loose'; }
    if (!men.length) { this.phase = this.phase === 'fly' ? 'fly' : 'loose'; }
    const h = this.holder;
    if (this.phase === 'dribble' && h) {
      const a = h.a, there = Math.hypot(h.tx - a.x, h.ty - a.y) < 0.25, v = there ? 0 : a.child ? 1.9 : 2.5;
      this.live.step(a, h.tx, h.ty, v, dt, there ? Math.atan2(H[1] - a.y, H[0] - a.x) : undefined);
      a.set('dribble', { speed: v }, 0.25); a.extra.speed = v;
      // the ball goes up and down beside his hand
      const hand = a.body.skeleton.world(15, [a.x, a.y, 0], a.yaw), f = Math.max(0, a.ret), z = lerp(this.r, Math.max(0.4, hand[2] - 0.13), f), was = this.ball[2];
      this.ball[0] = hand[0] + Math.cos(a.yaw) * 0.09; this.ball[1] = hand[1] + Math.sin(a.yaw) * 0.09; this.ball[2] = z; if (was > this.r + 0.05 && z <= this.r + 0.05) this.live.noises.push({ kind: 'ball', at: [...this.ball] });
      if (there && t > h.until) { this.phase = 'shoot'; a.set('shoot', {}, 0.15); a.mt = 0; }
    } else if (this.phase === 'shoot' && h) {
      const a = h.a; a.yaw += turn(a.yaw, Math.atan2(H[1] - a.y, H[0] - a.x)) * (1 - Math.exp(-dt * 12));
      const l = a.body.skeleton.world(8, [a.x, a.y, 0], a.yaw), r = a.body.skeleton.world(15, [a.x, a.y, 0], a.yaw), c = Math.cos(a.yaw), s = Math.sin(a.yaw);
      this.ball[0] = (l[0] + r[0]) / 2 + c * 0.13; this.ball[1] = (l[1] + r[1]) / 2 + s * 0.13; this.ball[2] = (l[2] + r[2]) / 2 + 0.10;
      if (a.mt > 0.95) {
        const d = Math.hypot(H[0] - a.x, H[1] - a.y), made = dice(Math.floor(t * 13), this.shots++, 3) < clamp(0.78 - d * 0.06, 0.25, 0.7) + (a === this.live.me ? 0.15 : 0), e = made ? 0 : 0.27, q = dice(this.shots, 9) * 6.28;
        this.flight = { from: [...this.ball], to: [H[0] + Math.cos(q) * e, H[1] + Math.sin(q) * e, H[2] + 0.02], t: 0, T: 0.62 + d * 0.075, h: 0.75 + d * 0.16, made }; this.phase = 'fly'; this.last = h; this.holder = null; h.until = t + 0.8;
      }
    } else if (this.phase === 'fly' && this.flight) {
      const f = this.flight; f.t += dt; const k = Math.min(1, f.t / f.T); for (let i = 0; i < 3; i++) this.ball[i] = lerp(f.from[i], f.to[i], k); this.ball[2] += 4 * f.h * k * (1 - k); this.spin -= dt * 9;
      if (k >= 1) {
        const dx = (f.to[0] - f.from[0]) / f.T, dy = (f.to[1] - f.from[1]) / f.T; this.phase = 'loose'; this.flight = null; this.live.noises.push({ kind: f.made ? 'net' : 'ball', at: [...this.ball] });
        if (f.made) {
          this.v = [dx * 0.12, dy * 0.12, -2.4]; if (this.last) { this.points[this.last.team] += 2; const s = this.last.a, me = this.live.me; if (dice(this.shots, 4) > 0.45 || s === me) this.live.say(s === me ? this.men.find((m) => m.a !== me)?.a ?? s : s, s === me ? 'Güzel şut!' : 'Evet!', t, 1.8); }
        } else { const q = dice(this.shots, 6) * 2 - 1; this.v = [-dx * 0.35 - 1.2 * Math.abs(q), q * 2.2, 1.7]; }
      }
    } else this.fall(dt, [12, 8.4]);
    // loose ball: the nearest runs for it; the one who shot rests a moment
    let chaser: Player | null = null;
    if (this.phase === 'loose' && men.length) {
      const f = this.favour && men.find((m) => m.a === this.favour); let bd = 1e9;
      if (f) chaser = f; else for (const m of men) { const d = Math.hypot(m.a.x - this.ball[0], m.a.y - this.ball[1]) + (m === this.last && men.length > 1 ? 4 : 0); if (d < bd) { bd = d; chaser = m; } }
      if (chaser) {
        const a = chaser.a, lead = 0.35;
        this.run(chaser, this.ball[0] + this.v[0] * lead, this.ball[1] + this.v[1] * lead, 3.6, dt);
        if (Math.hypot(a.x - this.ball[0], a.y - this.ball[1]) < 0.6 && this.ball[2] < 1.5) {
          this.holder = chaser; this.phase = 'dribble'; if (this.favour === a) this.favour = null;
          const r = 1.6 + dice(this.shots, a.who.seed) * (a.child ? 3.2 : 5.2), q = Math.PI + (dice(this.shots, a.who.seed, 2) - 0.5) * 2.3; chaser.tx = clamp(this.hoop[0] + Math.cos(q) * r, 0.5, 10.4); chaser.ty = clamp(Math.sin(q) * r, -6, 6); chaser.until = t + 1.2 + dice(this.shots, 8) * 1.6;
        }
      }
    }
    for (const m of men) {
      if (m === this.holder || m === chaser) continue;
      const a = m.a;
      if (a.motion === 'shoot' && a.mt < 1.6) continue;
      if (this.phase === 'dribble' && this.holder && m.team !== this.holder.team && Math.hypot(a.x - this.holder.a.x, a.y - this.holder.a.y) < 4.5 && men.filter((o) => o.team === m.team && o !== m).every((o) => Math.hypot(o.a.x - this.holder!.a.x, o.a.y - this.holder!.a.y) >= Math.hypot(a.x - this.holder!.a.x, a.y - this.holder!.a.y))) {
        // stands between him and the ring
        const o = this.holder.a, d = Math.hypot(this.hoop[0] - o.x, this.hoop[1] - o.y) || 1, x = o.x + ((this.hoop[0] - o.x) / d) * 1.15, y = o.y + ((this.hoop[1] - o.y) / d) * 1.15;
        if (Math.hypot(x - a.x, y - a.y) > 0.5) this.run(m, x, y, 3, dt); else { a.set('guard', {}, 0.3); a.yaw += turn(a.yaw, this.toBall(a)) * (1 - Math.exp(-dt * 8)); }
        continue;
      }
      if (t > m.until + 3) { m.until = t + dice(Math.floor(t), a.who.seed) * 3; const r = 2 + dice(Math.floor(t), a.who.seed, 5) * 4.4, q = Math.PI + (dice(Math.floor(t), a.who.seed, 6) - 0.5) * 2.7; m.tx = clamp(this.hoop[0] + Math.cos(q) * r, 0.5, 10.3); m.ty = clamp(Math.sin(q) * r, -6, 6); }
      if (this.run(m, m.tx, m.ty, 2, dt, this.toBall(a))) a.set(dice(Math.floor(t / 6), a.who.seed) > 0.5 ? 'guard' : 'idle', {}, 0.35);
      this.live.lookAt(a, this.ball, t, 1);
    }
    this.draw();
  }
}

export class Football extends BallGame {
  private kickAt = -1;
  private aim: { to: Player | null; goal: number; v: V3 } | null = null;
  private receiver: Player | null = null;
  private pressure = 0;
  private readonly goalsMade = [0, 0];
  private pause = 0;
  private n = 0;
  constructor(live: Live, private readonly goals: Array<[number, number]>, private readonly half: [number, number]) { super(live, 0.11, 'top_futbol'); }
  score(): string | null { return this.men.length > 3 ? `Kırmızı ${this.goalsMade[0]} – ${this.goalsMade[1]} Mavi` : null; }
  /** Team 0 plays towards larger y. */
  private enemyGoal(team: number): [number, number] { return this.goals[team === 0 ? 1 : 0]; }

  override update(t: number, dt: number): void {
    const b = this.ball, men = this.men, W = this.half[0], L = this.half[1];
    if (this.holder && !men.includes(this.holder)) this.holder = null;
    if (this.receiver && !men.includes(this.receiver)) this.receiver = null;
    if (men.length < 2) { this.fall(dt, [W + 0.5, L + 1.2]); this.draw(); return; }
    this.pause -= dt;
    if (this.pause > 0) {
      for (const m of men) if (m.a.motion !== 'cheer') this.run(m, m.home[0] * 0.8, m.home[1] * 0.8, 1.7, dt, this.toBall(m.a)) && m.a.set('idle');
      this.fall(dt, [W + 0.5, L + 0.9]); this.draw();
      if (this.pause <= 0.6) { b[0] = b[1] = 0; b[2] = this.r; this.v = [0, 0, 0]; for (const m of men) if (m.a.motion === 'cheer') m.a.set('idle'); }
      return;
    }
    const h = this.holder;
    if (h) {
      const a = h.a, g = this.enemyGoal(h.team), dg = Math.hypot(g[0] - a.x, g[1] - a.y);
      if (this.aim) {
        // the kick itself: the foot meets the ball at 0.45 s
        a.yaw += turn(a.yaw, Math.atan2(this.aim.v[1], this.aim.v[0])) * (1 - Math.exp(-dt * 14));
        if (a.mt >= 0.45) { this.v = [...this.aim.v]; b[2] = this.r + 0.02; this.receiver = this.aim.to; this.live.noises.push({ kind: 'ball', at: [...b] }); this.holder = null; h.until = t + 1.1; this.aim = null; this.kickAt = t; }
      } else {
        const foe = men.filter((m) => m.team !== h.team && !m.keeper).map((m) => ({ m, d: Math.hypot(m.a.x - a.x, m.a.y - a.y) })).sort((p, q) => p.d - q.d)[0], side = foe && foe.d < 2.2 ? Math.sign(a.x - foe.m.a.x || 1) * 1.6 : 0;
        this.run(h, clamp(a.x + side + (g[0] - a.x) * 0.25, -W + 0.4, W - 0.4), a.y + Math.sign(g[1] - a.y) * 3, h.keeper ? 1.4 : 3.1, dt);
        const c = Math.cos(a.yaw), s = Math.sin(a.yaw), roll = 0.42 + 0.14 * Math.sin(t * 6); b[0] += (a.x + c * roll - b[0]) * Math.min(1, dt * 14); b[1] += (a.y + s * roll - b[1]) * Math.min(1, dt * 14); b[2] = this.r; this.spin += 3 * dt / this.r; this.v = [c * 3, s * 3, 0];
        this.pressure = foe && foe.d < 0.95 ? this.pressure + dt : 0;
        if (this.pressure > 0.7 && foe) { this.pressure = 0; if (dice(this.n++, 5) > 0.45) { this.holder = foe.m; foe.m.until = t + 1 + dice(this.n, 6); this.favour = this.favour === foe.m.a ? null : this.favour; } }
        else if (t > h.until || (h.keeper && t > h.until - 1)) {
          this.n++;
          const shot = dg < 8.5 && dice(this.n, 1) > 0.25;
          if (shot) { const x = g[0] + (dice(this.n, 2) - 0.5) * 2.9, d = Math.hypot(x - b[0], g[1] - b[1]) || 1, sp = 11 + dice(this.n, 3) * 4; this.aim = { to: null, goal: h.team, v: [((x - b[0]) / d) * sp, ((g[1] - b[1]) / d) * sp, 1.2 + dice(this.n, 4) * 2.6] }; }
          else {
            const fav = this.favour && men.find((m) => m.a === this.favour && m.team === h.team && m !== h), mates = men.filter((m) => m.team === h.team && m !== h && !m.keeper), to = fav ?? mates[Math.floor(dice(this.n, 7) * mates.length)];
            if (to) { const lead = 0.5, x = to.a.x, y = to.a.y + Math.sign(g[1]) * lead, d = Math.hypot(x - b[0], y - b[1]) || 1, sp = 3.2 + d * 0.95; this.aim = { to, goal: -1, v: [((x - b[0]) / d) * sp, ((y - b[1]) / d) * sp, 0.4] }; }
          }
          if (this.aim) { a.set('kick', {}, 0.12); a.mt = 0; }
        }
      }
    } else {
      this.fall(dt, [W + 0.35, L + 0.95]);
      for (const team of [0, 1]) {
        const g = this.enemyGoal(team), over = Math.abs(b[1]) > L && Math.sign(b[1]) === Math.sign(g[1]);
        if (!over) continue;
        const keeper = men.find((m) => m.keeper && m.team !== team), saved = keeper && dice(this.n, 8) > 0.5;
        if (Math.abs(b[0]) < 1.55 && b[2] < 2 && !saved && t - this.kickAt < 4) {
          this.goalsMade[team]++; this.pause = 4.2; this.v = [this.v[0] * 0.1, this.v[1] * 0.1, 0]; this.live.noises.push({ kind: 'net', at: [...b] }, { kind: 'laugh', at: [...b] });
          for (const m of men) if (m.team === team) m.a.set('cheer', {}, 0.2); const who = men.find((m) => m.team === team && !m.keeper); if (who) this.live.say(who.a, 'GOOOL!', t, 2.4); this.receiver = null; return;
        }
        if (keeper) { this.holder = keeper; keeper.until = t + 1.6; b[1] = Math.sign(g[1]) * (L - 0.8); if (saved && t - this.kickAt < 3) this.live.say(keeper.a, 'Aldım!', t, 1.5); }
      }
      // who gets it first
      let best: Player | null = this.receiver, bd = 1e9;
      if (!best || t - this.kickAt > 2.2) { best = null; for (const m of men) { const d = Math.hypot(m.a.x - b[0], m.a.y - b[1]) + (m.until > t ? 3 : 0) + (m.keeper && Math.abs(b[1]) < L - 4 ? 50 : 0); if (d < bd) { bd = d; best = m; } } }
      if (best) { this.receiver = best; this.run(best, b[0] + this.v[0] * 0.25, b[1] + this.v[1] * 0.25, 4.3, dt); }
      for (const m of men) if (m.until < t && b[2] < 0.7 && Math.hypot(m.a.x - b[0], m.a.y - b[1]) < 0.62) { this.holder = m; this.receiver = null; m.until = t + 0.9 + dice(this.n, m.a.who.seed) * 1.7; if (this.favour === m.a) this.favour = null; break; }
    }
    const near = this.holder && men.filter((m) => m.team !== this.holder!.team && !m.keeper).sort((p, q) => Math.hypot(p.a.x - b[0], p.a.y - b[1]) - Math.hypot(q.a.x - b[0], q.a.y - b[1]))[0];
    for (const m of men) {
      if (m === this.holder || m === this.receiver) continue;
      const a = m.a;
      if (a.motion === 'kick' && a.mt < 1) continue;
      if (m.keeper) { const y = Math.sign(m.home[1]) * (L - 0.7), x = clamp(b[0] * 0.45, -1.3, 1.3); if (this.run(m, x, y, 2.4, dt, this.toBall(a))) a.set('guard', {}, 0.3); continue; }
      if (m === near) { const o = this.holder!.a; this.run(m, o.x + Math.cos(o.yaw) * 0.5, o.y + Math.sin(o.yaw) * 0.5, 3.35, dt); continue; }
      const hx = clamp(m.home[0] * 1.15 + b[0] * 0.25 + wander(t * 0.25, a.who.seed) * 1.6, -W + 0.5, W - 0.5), hy = clamp(m.home[1] * 0.62 + b[1] * 0.55 + wander(t * 0.21, a.who.seed + 9) * 2, -L + 2.5, L - 2.5), d = Math.hypot(hx - a.x, hy - a.y);
      if (d > 0.7 || a.motion === 'walk') { if (this.run(m, hx, hy, d > 3 ? 3.4 : 2, dt, this.toBall(a)) || d < 0.3) a.set('idle', {}, 0.35); } else a.yaw += turn(a.yaw, this.toBall(a)) * (1 - Math.exp(-dt * 5));
      this.live.lookAt(a, add(b, [0, 0, 0]), t, 1);
    }
    this.draw();
  }
}
