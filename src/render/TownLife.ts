// The traffic of the Anatolian town: road vehicles, the passing train, and the Halı Saha
// football. Living people (strollers, schoolchildren, pitch players, medieval townsfolk) are
// now simulated in NpcSystem inside GameEngine.units so they respond to danger and can be killed.
import { Container, Graphics, Sprite } from 'pixi.js';
import type { IGameEngine } from '../core/contracts';
import { TOWN_PLAN } from '../town/Town';
import type { ActorFrames } from './ActorFrames';
import { getIsoDepth, tileToScreen } from './IsoMath';
import type { CastShadows } from './Landscape';
import type { WorldRect } from './TerrainRenderer';
import type { TownArt } from './TownArt';
import { CAR_ROUTES } from '../town/streets';

type Lamp = (x: number, y: number, rx: number, ry: number, color: number, strength: number) => void;
type Pt = readonly [number, number];

/** Metres of the plan to tiles. */
const M = 1 / 2.2, T = (v: number) => (v + 150) * M;
const CARS = 10;

interface Car {
  body: Sprite;
  shade: Sprite;
  kind: string;
  route: Pt[];
  at: number;
  leg: number;
  speed: number;
  stuck: number;
  x: number;
  y: number;
  angle: number;
}

class Dice {
  constructor(private s: number) {}
  next(): number {
    this.s = (Math.imul(this.s ^ (this.s >>> 15), 0x2c1b3c6d) + 0x297a2d39) | 0;
    const t = Math.imul(this.s ^ (this.s >>> 12), 0x297a2d39);
    return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
  }
}

export class TownLife {
  private cars: Car[] = [];
  private train: Array<{ body: Sprite; shade: Sprite; back: number }> = [];
  private trainAt = -400;
  private ballGraphic: Graphics | null = null;
  private readonly dice = new Dice(20261);
  private engine: IGameEngine | null = null;
  private ox = 0;
  private oy = 0;
  private peopleX = new Float32Array(256);
  private peopleY = new Float32Array(256);

  constructor(
    private readonly art: TownArt,
    private readonly scene: Container,
    private readonly shadows: Container,
    _actors: ActorFrames
  ) {}

  attach(engine: IGameEngine): void {
    this.clear();
    this.engine = engine;
    const at = engine.config.townOrigin;
    this.ox = at?.x ?? 0;
    this.oy = at?.y ?? 0;
  }

  private populate(): void {
    const d = this.dice;
    const W = this.engine!.mapWidth;
    const H = this.engine!.mapHeight;
    // Dynamically stretch highway exit endpoints (-203 / +251 m) to the actual map edges
    // so traffic runs cleanly across both 208x208 Şehir İnşası and 320x320 Post-Imperial battle maps.
    const mapCoordX = (mx: number): number =>
      mx <= -200 ? -this.ox - 6 : mx >= 250 ? W - this.ox + 6 : T(mx);
    const mapCoordY = (my: number): number =>
      my <= -200 ? -this.oy - 6 : my >= 250 ? H - this.oy + 6 : T(my);

    for (let i = 0; i < CARS; i++) {
      const route = CAR_ROUTES[i % CAR_ROUTES.length].map(([x, y]): Pt => [mapCoordX(x), mapCoordY(y)]);
      const kind = ['car0', 'car9', 'car8', 'car2', 'tractor', 'car11', 'car6', 'bus', 'car1', 'car5', 'car10', 'car13'][i % 12];
      const car: Car = {
        body: new Sprite(),
        shade: new Sprite(),
        kind,
        route,
        at: 0,
        leg: 0,
        speed: 0,
        stuck: 0,
        x: 0,
        y: 0,
        angle: 0,
      };
      this.send(car, d.next());
      this.cars.push(car);
    }
    for (const [i, name] of ['loco', 'vagon_0', 'vagon_1', 'vagon_3'].entries()) {
      const a = this.art.get(name);
      if (!a) continue;
      const body = new Sprite(a.picture()), shade = new Sprite(a.shade?.texture);
      body.scale.set(a.scale);
      if (a.shade) shade.scale.set(a.shade.scale);
      this.train.push({ body, shade, back: i === 0 ? 0 : 6.1 + (i - 1) * 5.65 });
    }
  }

  private send(car: Car, share: number): void {
    // Skip ahead along the route so the first cars are already in town.
    let total = 0;
    const r = car.route, lengths = r.slice(1).map((p, i) => Math.hypot(p[0] - r[i][0], p[1] - r[i][1]));
    for (const l of lengths) total += l;
    let left = total * share;
    car.leg = 0;
    while (car.leg < lengths.length - 1 && left > lengths[car.leg]) left -= lengths[car.leg++];
    car.at = left;
    car.speed = 2.6;
    car.angle = Math.atan2(r[car.leg + 1][1] - r[car.leg][1], r[car.leg + 1][0] - r[car.leg][0]);
  }

  update(view: WorldRect, dt: number, night: number, _cast: CastShadows, lamp: Lamp): void {
    if (!this.engine?.config.townOrigin || !this.art.ready) return;
    if (!this.cars.length) this.populate();
    this.drive(view, dt, night, lamp);
    this.runTrain(view, dt);
    this.drawBall(view);
  }

  /** The Halı Saha football, drawn on the pitch from the simulation's townBall state. */
  get football(): { x: number; y: number } | null {
    const b = this.engine?.townBall;
    return b ? tileToScreen(b.x, b.y) : null;
  }

  private drawBall(view: WorldRect): void {
    const b = this.engine?.townBall;
    if (!b || !this.engine) {
      if (this.ballGraphic) this.ballGraphic.visible = false;
      return;
    }
    const p = tileToScreen(b.x, b.y);
    const vis = this.engine.getTileVisibility(this.engine.humanPlayerId, Math.floor(b.x), Math.floor(b.y)) === 2;
    const on = vis && p.x > view.minX - 24 && p.x < view.maxX + 24 && p.y > view.minY - 24 && p.y < view.maxY + 24;
    if (!on) {
      if (this.ballGraphic) this.ballGraphic.visible = false;
      return;
    }
    if (!this.ballGraphic) {
      const g = new Graphics();
      g.ellipse(0, 1.8, 3.2, 1.6).fill({ color: 0x0b0b0d, alpha: 0.4 });
      g.circle(0, 0, 2.5).fill(0xf8fafc).stroke({ width: 0.8, color: 0x1e293b, alpha: 0.9 });
      this.scene.addChild(g);
      this.ballGraphic = g;
    }
    this.ballGraphic.visible = true;
    this.ballGraphic.position.set(p.x, p.y - 2.2);
    this.ballGraphic.zIndex = getIsoDepth(b.x, b.y, 0.18);
  }

  // --- Traffic -----------------------------------------------------------

  private drive(view: WorldRect, dt: number, night: number, lamp: Lamp): void {
    const engine = this.engine!;
    const humanId = engine.humanPlayerId;
    const W = engine.mapWidth;
    const H = engine.mapHeight;

    // Cars yield to all living people on the roads (workers, soldiers, and living town NPCs)
    let peopleCount = 0;
    if (dt > 0) {
      for (const u of engine.units.values()) {
        if (u.garrisonedInId === null && u.hp > 0 && u.npc?.role !== 'yard' && u.npc?.role !== 'pitch') {
          if (peopleCount >= this.peopleX.length) {
            const nextLen = this.peopleX.length * 2;
            const nx = new Float32Array(nextLen);
            const ny = new Float32Array(nextLen);
            nx.set(this.peopleX);
            ny.set(this.peopleY);
            this.peopleX = nx;
            this.peopleY = ny;
          }
          this.peopleX[peopleCount] = u.x - this.ox;
          this.peopleY[peopleCount] = u.y - this.oy;
          peopleCount++;
        }
      }
    }

    const pxArr = this.peopleX;
    const pyArr = this.peopleY;

    for (const c of this.cars) {
      const r = c.route, a = r[c.leg], b = r[c.leg + 1];
      const l = Math.max(0.01, Math.hypot(b[0] - a[0], b[1] - a[1]));
      const dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l;
      c.x = a[0] + dx * c.at;
      c.y = a[1] + dy * c.at;
      const top = c.kind === 'tractor' ? 1.7 : c.kind === 'bus' ? 2.7 : 3.3;
      const long = c.kind === 'tractor' ? 3.6 : c.kind === 'bus' ? 3.4 : 2.1;
      if (dt > 0) {
        let room = Infinity;
        for (let pi = 0; pi < peopleCount; pi++) {
          const px = pxArr[pi] - c.x;
          const py = pyArr[pi] - c.y;
          const f = px * dx + py * dy;
          if (f > 0.2 && Math.abs(px * dy - py * dx) < 0.75) {
            const d = f - 0.6;
            if (d < room) room = d;
          }
        }
        for (let oi = 0; oi < this.cars.length; oi++) {
          const o = this.cars[oi];
          if (o !== c && Math.cos(o.angle - c.angle) > -0.5) {
            const px = o.x - c.x;
            const py = o.y - c.y;
            const f = px * dx + py * dy;
            if (f > 0.2 && Math.abs(px * dy - py * dx) < 0.6) {
              const d = f - 1.1;
              if (d < room) room = d;
            }
          }
        }
        const n = r[c.leg + 2];
        const bend = n && Math.abs(Math.atan2(n[1] - b[1], n[0] - b[0]) - Math.atan2(dy, dx)) > 0.3
          ? 1.1 + (l - c.at) * 0.7
          : Infinity;
        const goal = c.stuck > 5 ? top * 0.5 : Math.max(0, Math.min(top, bend, (room - long / 2) * 1.6));
        c.stuck = goal < 0.1 ? c.stuck + dt : Math.max(0, c.stuck - dt * (c.stuck > 5 ? 2.5 : 9));
        c.speed += Math.max(-9 * dt, Math.min(2.4 * dt, goal - c.speed));
        c.at += c.speed * dt;
        if (c.at >= l) {
          c.at -= l;
          if (++c.leg >= r.length - 1) {
            this.send(c, 0);
            continue;
          }
        }
        const want = Math.atan2(dy, dx);
        const turn = Math.atan2(Math.sin(want - c.angle), Math.cos(want - c.angle));
        c.angle += turn * Math.min(1, dt * 5);
      }
      const tx = this.ox + c.x, ty = this.oy + c.y;
      const p = tileToScreen(tx, ty);
      const inMap = tx >= 0 && ty >= 0 && tx < W && ty < H;
      const vis = inMap && engine.getTileVisibility(humanId, Math.floor(tx), Math.floor(ty)) === 2;
      const on = vis && p.x > view.minX - 160 && p.x < view.maxX + 160 && p.y > view.minY - 80 && p.y < view.maxY + 130;
      if (!on) {
        c.body.removeFromParent();
        c.shade.removeFromParent();
        continue;
      }
      const q = ((Math.round(c.angle / (Math.PI / 4)) % 8) + 8) % 8;
      const art = this.art.get(`${c.kind}_${q}`);
      if (!art) continue;
      this.show(c, art, p.x, p.y, tx + ty);
      if (night > 0.1) {
        const hx = Math.cos(c.angle) * 3, hy = Math.sin(c.angle) * 3;
        const h = tileToScreen(tx + hx, ty + hy);
        lamp(h.x, h.y - 6, 170, 95, 0xfff0c4, 0.6 * night);
      }
    }
  }

  private show(
    o: { body: Sprite; shade: Sprite },
    art: NonNullable<ReturnType<TownArt['get']>>,
    x: number,
    y: number,
    depth: number
  ): void {
    o.body.texture = art.picture();
    o.body.scale.set(art.scale);
    o.body.position.set(x + art.left, y + art.top);
    o.body.zIndex = depth;
    if (!o.body.parent) this.scene.addChild(o.body);
    if (!art.shade) return;
    o.shade.texture = art.shade.texture;
    o.shade.scale.set(art.shade.scale);
    o.shade.position.set(x + art.shade.x, y + art.shade.y);
    if (!o.shade.parent) this.shadows.addChild(o.shade);
  }

  private runTrain(view: WorldRect, dt: number): void {
    const engine = this.engine!;
    const humanId = engine.humanPlayerId;
    this.trainAt += dt * 4.4;
    const W = engine.mapWidth;
    if (this.trainAt > W + 200) this.trainAt = -30;
    if (this.trainAt < -30 && this.trainAt > -390) this.trainAt = -30;
    for (const [i, c] of this.train.entries()) {
      const tx = this.trainAt - c.back, ty = this.oy + (-113.6 + 150) * M, p = tileToScreen(tx, ty);
      const vis = tx >= 0 && tx < W && engine.getTileVisibility(humanId, Math.floor(tx), Math.floor(ty)) === 2;
      const on = vis && p.x > view.minX - 340 && p.x < view.maxX + 340 && p.y > view.minY - 200 && p.y < view.maxY + 260;
      if (!on) {
        c.body.removeFromParent();
        c.shade.removeFromParent();
        continue;
      }
      const art = this.art.get(['loco', 'vagon_0', 'vagon_1', 'vagon_3'][i]);
      if (art) this.show(c, art, p.x, p.y, tx + ty);
    }
  }

  clear(): void {
    for (const c of [...this.cars, ...this.train]) {
      c.body.destroy();
      c.shade.destroy();
    }
    this.ballGraphic?.destroy();
    this.ballGraphic = null;
    this.cars = [];
    this.train = [];
    this.trainAt = -400;
  }
}

export const TOWN_TILES = TOWN_PLAN.size;
