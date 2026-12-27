// Street-level rendering shares the visit camera, people, depth passes and GL context.
// All models are local to their anchor. The map Y axis runs south, WebGL Y north.
import type { IGameEngine } from '../core/contracts';
import { sunHeightAt } from '../sim/DayCycle';
import { METRES_PER_TILE as M, TOWN_SKINS, wallJoints } from '../town/Town';
import { passerBy, person, workerPerson } from './Folk';
import { Actor } from './Live';
import { Program, unpack, type GL } from './gl';
import { clamp, cross, lerp, mul, norm, sub, turn, type M4, type V3 } from './math';
import type { Wardrobe } from './People';
import type { Lens, Light, Stage } from './Stage';
import { SKY_FS, SKY_VS, STREET_FS, STREET_VS } from './StreetShaders';
import { nearestGround, walkStep, WalkCamera } from './Walk';

type Model = [first: number, vertices: number, radius: number, height: number];
type Instance = [key: string, x: number, y: number, scale: number];
type Block = [left: number, bottom: number, right: number, top: number];
type Guest = [x: number, y: number, yaw: number, kind: string, seated: boolean];
interface District {
  models: Record<string, Model>;
  instances: Instance[];
  parts: Record<string, Instance[]>;
  guests: Record<string, Guest[]>;
  footprints: Record<string, [number, number]>;
}

const BASE = './assets/inside/street';
const DEPTH = `#version 300 es
precision highp float;
void main() {}`;

async function texture(gl: GL, name: string): Promise<WebGLTexture> {
  const res = await fetch(name);
  if (!res.ok) throw Error(name);
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  gl.generateMipmap(gl.TEXTURE_2D);
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  bmp.close();
  return tex;
}

export class Street {
  private readonly sky: Program;
  private readonly city: Program;
  private readonly depth: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly district: District;
  private readonly mask: Uint8Array;
  private readonly lights = new Float32Array(8 * 3);
  private readonly lamps: V3[] = [];
  private readonly buildings: Instance[] = [];
  private readonly blocks: Block[] = [];
  private readonly guests: { place: Guest; seat: number; actor?: Actor }[] = [];
  private staticGuests = 0;
  private readonly people = new Map<number, Actor>();
  private at = { x: 0, y: 0 };
  private nextSurvey = 0;
  private time = 0;
  private night = 0;
  private hour = 0;

  static async load(gl: GL): Promise<Street> {
    const [buf, ground, signs, surface] = await Promise.all([
      unpack(BASE + '/town.bin.gz'), texture(gl, BASE + '/ground.webp'),
      texture(gl, BASE + '/signs.webp'), texture(gl, './assets/inside/tex/beton.webp'),
    ]);
    return new Street(gl, buf, [ground, signs, surface]);
  }

  private constructor(private gl: GL, buf: ArrayBuffer, private textures: WebGLTexture[]) {
    this.sky = new Program(gl, SKY_VS, SKY_FS);
    this.city = new Program(gl, STREET_VS, STREET_FS);
    this.depth = new Program(gl, STREET_VS, DEPTH);
    const n = new DataView(buf).getUint32(0, true);
    this.district = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    for (const prop of this.district.instances) {
      const [key, x, y] = prop;
      if (key.startsWith('globelamp')) this.lamps.push([x,y,3.55]);
      if (key.startsWith('lamp_')) {
        const angle = Number(key.slice(5)) * Math.PI / 180;
        this.lamps.push([x + Math.cos(angle)*1.57,y - Math.sin(angle)*1.57,6.15]);
      }
      this.populate(prop);
    }
    this.staticGuests = this.guests.length;
    this.mask = new Uint8Array(buf, 4 + n, 3000 * 3000 / 8).slice();
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(buf, 4 + n + this.mask.length), gl.STATIC_DRAW);
    const attr = (id: number, size: number, type: number, offset: number) => {
      gl.enableVertexAttribArray(id);
      gl.vertexAttribPointer(id, size, type, type !== gl.SHORT, 20, offset);
    };
    attr(0, 3, gl.SHORT, 0); attr(1, 2, gl.SHORT, 6); attr(2, 4, gl.UNSIGNED_BYTE, 10);
    attr(3, 2, gl.UNSIGNED_BYTE, 14); attr(4, 3, gl.BYTE, 16);
    gl.bindVertexArray(null);
  }

  private x(tile: number): number { return (tile - this.at.x) * M - 150; }
  private y(tile: number): number { return 150 - (tile - this.at.y) * M; }
  tile(cam: WalkCamera) { return { x: this.at.x + (cam.x + 150) / M, y: this.at.y + (150 - cam.y) / M }; }

  private populate([key, x, y, scale]: Instance): void {
    for (const [dx, dy, yaw, kind, sit] of this.district.guests[key] ?? []) {
      const seat = key === 'tea_0' || key === 'tea_3' ? .45 : .43;
      this.guests.push({ place: [x + dx*scale, y + dy*scale, yaw, kind, sit], seat });
    }
  }

  private survey(engine: IGameEngine): void {
    this.buildings.length = this.blocks.length = 0;
    const seated = new Map(this.guests.slice(this.staticGuests).map(({ place, actor }) => [place.join(), actor]));
    this.guests.length = this.staticGuests;
    const wallTiles = new Set<number>();
    for (const b of engine.buildings.values()) {
      if (b.type !== 'stone_wall' && b.type !== 'gate' && b.type !== 'nobet_kulesi') continue;
      for (let j = 0; j < b.sizeY; j++) for (let i = 0; i < b.size; i++) wallTiles.add((b.tileY + j)*4096 + b.tileX + i);
    }
    for (const b of engine.buildings.values()) {
      if (!b.skin || !b.constructed || b.ownerId !== engine.humanPlayerId) continue;
      const x = this.x(b.tileX + b.size / 2 + (b.offX ?? 0)), y = this.y(b.tileY + b.sizeY / 2 + (b.offY ?? 0));
      const skin = TOWN_SKINS[b.skin];
      if (b.skin === 'kapi' || b.skin === 'duvar') {
        for (const key of wallJoints(b, wallTiles)) this.buildings.push([key, x, y, 1]);
        if (b.skin === 'kapi' && b.gateOpen) continue;
      }
      if (this.district.models[b.skin]) this.buildings.push([b.skin, x, y, 1]);
      for (const [key, dx, dy, scale] of this.district.parts[b.skin] ?? []) {
        const u = x + dx, v = y + dy;
        const prop: Instance = [key, u, v, scale];
        this.buildings.push(prop);
        this.populate(prop);
        if (key.startsWith('tea_')) this.blocks.push([u-1.14,v-1.14,u+1.14,v+1.14]);
        else if (key.startsWith('stall_')) this.blocks.push([u-1.94,v-1.55,u+1.94,v+1.55]);
        else if (key === 'kiosk') this.blocks.push([u-.35,v-2.75,u+3.35,v+.35]);
        else this.blocks.push([u-.42,v-.42,u+.42,v+.42]);
      }
      if (!skin || skin.open) continue;
      const size = this.district.footprints[b.skin];
      const w = size ? size[0]/M : b.size * .5, h = size ? size[1]/M : b.sizeY * .5;
      for (const [l,t,r,d] of skin.parts ?? [[-w,-h,w,h]]) {
        this.blocks.push([x+l*M-.42,y-d*M-.42,x+r*M+.42,y-t*M+.42]);
      }
    }
    for (let i = this.staticGuests; i < this.guests.length; i++) {
      this.guests[i].actor = seated.get(this.guests[i].place.join());
    }
    this.nextSurvey = engine.tick + 10;
  }

  private free = (x: number, y: number): boolean => {
    if (Math.abs(x) > 127 || Math.abs(y) > 108 || (x > 93 && (y < -28 || y > -16))) return false;
    const cell = Math.floor((150-y)*10)*3000 + Math.floor((x+150)*10);
    if (this.mask[cell >> 3] & (128 >> (cell & 7))) return false;
    for (const { place: [a,b,,,sit] } of this.guests) {
      if (!sit && (x-a)**2 + (y-b)**2 < .21) return false;
    }
    for (const b of this.blocks) if (x > b[0] && y > b[1] && x < b[2] && y < b[3]) return false;
    return true;
  };

  start(engine: IGameEngine, stage: Stage, cam: WalkCamera, tx: number, ty: number): void {
    this.at = engine.config.townOrigin!;
    this.survey(engine);
    this.people.clear();
    for (const guest of this.guests) guest.actor = undefined;
    stage.room = null; stage.things.length = stage.people.length = 0; stage.planes.fill(0);
    const x = this.x(tx), y = this.y(ty);
    const target = this.blocks.find(([l,b,r,t]) => x > l && x < r && y > b && y < t);
    const [a,b] = nearestGround(x, y, (u,v) => {
      if (target && Math.max(target[0]-u, target[1]-v, u-target[2], v-target[3]) < 4.2) return false;
      return this.free(u,v);
    }) ?? [-1,-9];
    // Face the point that was zoomed into. Stand back from the fountain in the square.
    if ((Math.hypot(x+1,y-3) < 5 || Math.hypot(x+31.5,y-3) < 7) && this.free(1.6,-9)) {
      cam.start(1.6,-9,1.98);
      cam.pitch = -.075;
    }
    else cam.start(a,b,Math.hypot(a-x,b-y) > 1.5 ? Math.atan2(y-b,x-a) : Math.PI*.75);
  }

  update(engine: IGameEngine, stage: Stage, wardrobe: Wardrobe, cam: WalkCamera, keys: Set<string>,
         dt: number, hour: number, night: number, light: Light): void {
    if (engine.tick >= this.nextSurvey) {
      this.survey(engine);
      const ground = nearestGround(cam.x, cam.y, this.free);
      if (ground) [cam.x, cam.y] = ground;
    }
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4 : 1.75;
    cam.turn(keys, dt);
    cam.move(...walkStep(cam.x, cam.y, cam.yaw, keys, speed * dt, this.free), dt);
    const step = engine.paused ? 0 : dt * engine.gameSpeed;
    this.time = engine.tick / 20; this.night = night; this.hour = hour;
    if (night > .01) {
      const distance = ([x,y]: V3) => (x-cam.x)**2 + (y-cam.y)**2;
      this.lamps.sort((a,b) => distance(a) - distance(b));
      for (let i=0; i<8; i++) this.lights.set(this.lamps[i], i*3);
    }
    const h = sunHeightAt(hour), warm = (1 - h) ** 2;
    const dir = norm([-.92 + (hour-11)*.16,-.62,.15+.97*h]);
    light.key = [...dir, 0];
    light.color = [lerp(1.64,.086,night), lerp(1.43-.52*warm,.11,night),lerp(1.14-.74*warm,.22,night)];
    light.soft = 1.48; light.strength = 1;
    light.exposure = lerp(.625,.89,night);
    light.grade = [1.03,.99,.96];
    // Centre the shadow frustum on the viewer, in steps to reduce shimmer.
    const cx = Math.round(cam.x), cy = Math.round(cam.y);
    stage.bounds = { min: [cx-19,cy-19,-1], max: [cx+19,cy+19,20] };
    stage.people.length = 0;
    const seen = new Set<number>();
    for (const u of engine.units.values()) {
      if (u.hp <= 0 || u.garrisonedInId !== null || u.visit?.inside || (!u.npc && u.type !== 'villager')) continue;
      if ((u.npc?.factionId ?? u.ownerId) !== engine.humanPlayerId) continue;
      const x = this.x(u.x), y = this.y(u.y);
      const d = Math.hypot(x-cam.x, y-cam.y);
      if (d > 44) continue;
      let a = this.people.get(u.id);
      if (!a) {
        const role = u.npc?.role;
        const p = role ? passerBy('town',u.id,role === 'pitch' ? 'players' : role === 'yard' ? 'kids' : 'mixed') : workerPerson(u.id);
        a = new Actor(p, wardrobe, false);
        a.x = x; a.y = y; a.yaw = -u.facing;
        this.people.set(u.id, a);
      }
      seen.add(u.id);
      const k = 1 - Math.exp(-step*18);
      const v = Math.hypot(u.vx,u.vy)*M;
      a.x = lerp(a.x,x,k); a.y = lerp(a.y,y,k);
      a.yaw += turn(a.yaw,-u.facing)*(1-Math.exp(-step*8));
      a.set(v > .04 ? 'walk' : 'idle', { speed: v }, .25);
      a.act(this.time, step);
      this.drawPerson(stage, a, d);
    }
    for (const id of this.people.keys()) if (!seen.has(id)) this.people.delete(id);
    this.guests.forEach((spot, i) => {
      const [x, y, yaw, kind, seated] = spot.place;
      const d = Math.hypot(x-cam.x, y-cam.y);
      if (d > 36) return;
      if (!spot.actor) {
        const age = kind === 'amca' || kind === 'teyze' ? 61 + i%13 : 26 + i%26;
        const who = person('street/' + i, kind === 'teyze', age, seated ? 'citizen' : 'seller');
        const a = spot.actor = new Actor(who, wardrobe, false);
        a.x = x; a.y = y; a.yaw = yaw;
        if (seated) a.set('sit', { seat: spot.seat, table: .73, edge: .32 });
        else a.set('talkStand');
      }
      const a = spot.actor;
      if (d < 2.6) {
        a.gaze = [cam.x, cam.y, cam.z]; a.gazeUntil = this.time + .4;
      }
      if ((this.time + a.who.seed) % 11 < 2) a.talkUntil = this.time + .25;
      a.act(this.time, step);
      this.drawPerson(stage, a, d, 36);
    });
  }

  private drawPerson(stage: Stage, a: Actor, d: number, far = 44): void {
    for (let j = 0; j < 6; j++) {
      const sky = j === 4 ? 1.45 : j === 5 ? .52 : 1;
      a.body.probe[j*3] = lerp(.37,.077,this.night)*sky;
      a.body.probe[j*3+1] = lerp(.398,.10,this.night)*sky;
      a.body.probe[j*3+2] = lerp(.46,.155,this.night)*sky;
    }
    if (this.night > .01) {
      for (let i=0; i<24; i+=3) {
        const dist = (a.x-this.lights[i])**2 + (a.y-this.lights[i+1])**2 + (this.lights[i+2]-1.2)**2;
        const light = 1.8 * this.night / (2+dist);
        for (let j=0; j<15; j+=3) {
          a.body.probe[j] += light; a.body.probe[j+1] += light*.63; a.body.probe[j+2] += light*.3;
        }
      }
    }
    a.body.fade = clamp((d-.16)*4)*clamp((far-d)/6);
    if (a.body.fade > 0) stage.people.push(a.body);
  }

  shadow(view: M4, eye: V3): void {
    this.models(this.depth.use().m4('uView', view), eye);
  }

  draw(common: (p: Program) => Program, lens: Lens, aspect: number): void {
    const gl = this.gl;
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    const f = norm(sub(lens.at, lens.eye)), right = norm(cross(f, [0,0,1])), t = Math.tan(lens.fov/2);
    common(this.sky).v3('uForward', f).v3('uRight',mul(right,t*aspect)).v3('uUp',mul(cross(right,f),t))
      .f('uNight',this.night).f('uTime',this.time);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES,0,3);
    gl.enable(gl.DEPTH_TEST);
    this.textures.forEach((tex,i) => {
      gl.activeTexture(gl.TEXTURE6+i);
      gl.bindTexture(gl.TEXTURE_2D,tex);
    });
    gl.activeTexture(gl.TEXTURE0);
    const p = common(this.city).i('uRoad',6).i('uSigns',7).i('uSurface',8).f('uNight',this.night).f('uHour',this.hour).v3s('uLampPos[0]',this.lights);
    this.models(p, lens.eye, norm(sub(lens.at,lens.eye)), Math.cos(Math.atan(t*Math.hypot(1,aspect))));
  }

  private models(p: Program, eye: V3, f?: V3, cosine=0): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    p.f('uTime',this.time);
    if (f) {
      p.v4('uAt',[0,0,0,0]);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    const draw = ([key,x,y,s]: Instance) => {
      const [first,n,r,h] = this.district.models[key];
      const dx=x-eye[0], dy=y-eye[1], dz=h*s*.5-eye[2], d=Math.hypot(dx,dy);
      if (d-r*s > (f ? 116 : 36)) return;
      if (d > 66 && h < 10 && n > 5000) return;
      if (d > 45 && h < 3) return;
      if (f && dx*f[0]+dy*f[1]+dz*f[2] + Math.hypot(r,h*.5)*s < cosine*Math.hypot(d,dz)) return;
      if (d>52 && r<1 && h<2) return;
      const feature = key === 'fiskiye' ? 1 : key === 'saat' ? 2 : key.includes('lamp') ? 3 : key.startsWith('car') ? 4 : 0;
      p.v4('uAt',[x,y,s,feature]);
      gl.drawArrays(gl.TRIANGLES,first,n);
    };
    this.district.instances.forEach(draw);
    this.buildings.forEach(draw);
    gl.bindVertexArray(null);
  }
}
