import { nearShadowMatrix, shadowMap } from './Shadows';
// Draws one place seen from close by: the room, its things and its people.
import { Program, type GL } from './gl';
import { DEPTH_FS, DEPTH_MAN_VS, DEPTH_ROOM_VS, MAN_FS, MAN_VS, ROOM_FS, ROOM_VS } from './shaders';
import { add, dot, lookAt, m4, m4mul, mul, norm, ortho, perspective, sub, type M4, type V3 } from './math';
import { Optics, NEAR, FAR } from './Optics';
import type { Street } from './Street';
import type { Body } from './People';

export interface Mesh { vao: WebGLVertexArrayObject; count: number; first: number; glass?: { first: number; count: number }; /** Things along a wall, drawn only when that wall is looked at from inside: first, count, which wall. */ groups?: Array<[number, number, number]>; panes?: Array<[number, number, number]>; walls?: Array<[number, number, number, number]> }
export interface Thing { mesh: Mesh; model: M4; wash?: V3; glow?: number; alpha?: number; probe?: Float32Array; shadow?: boolean; hidden?: boolean }
export interface Light {
  /** Direction to the sun (last 0) or the place of the lamp (last 1). */
  key: [number, number, number, number];
  color: V3;
  soft: number;
  strength: number;
  reach: number;
  /** Shares of baked daylight and lamplight. */
  day: number;
  night: number;
  exposure: number;
  grade: V3;
  glow: number;
  sky: V3;
}
export interface Lens { eye: V3; at: V3; fov: number; firstPerson?: boolean; viewer?: Body }

export const ROOM_STRIDE = 36;
export function roomMesh(gl: GL, verts: ArrayBufferView, index: Uint32Array | Uint16Array, solid = index.length): Mesh {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  const at = (i: number, n: number, t: number, norm: boolean, o: number) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, norm, ROOM_STRIDE, o); };
  at(0, 3, gl.FLOAT, false, 0); at(1, 4, gl.BYTE, true, 12); at(2, 2, gl.FLOAT, false, 16); at(3, 4, gl.UNSIGNED_BYTE, true, 24); at(4, 4, gl.UNSIGNED_BYTE, true, 28); at(5, 4, gl.UNSIGNED_BYTE, true, 32);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index instanceof Uint32Array ? index : new Uint32Array(index), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, first: 0, count: solid, glass: solid < index.length ? { first: solid, count: index.length - solid } : undefined };
}

const NONE = new Float32Array(18);
export class Stage {
  readonly gl: GL;
  readonly things: Thing[] = [];
  readonly people: Body[] = [];
  room: Mesh | null = null;
  /** Ground plan of what can be seen, for shadows: middle and half size. */
  bounds: { min: V3; max: V3 } = { min: [-4, -4, 0], max: [4, 4, 3] };
  textures: WebGLTexture | null = null;
  heights: WebGLTexture | null = null;
  pano: WebGLTexture | null = null;
  /** Layer where the textures of loose things begin. */
  base = 0;
  /** Colours that differ from one home to the next. */
  readonly swap = new Float32Array(12).fill(1);
  outside: { at: [number, number, number, number]; yaw: number; light: V3 } = { at: [0, 0, 1.9, 14], yaw: 0, light: [1, 1, 1] };
  screen: WebGLTexture;
  /** Walls and ceiling as planes, for the edges of the sunlight. */
  readonly planes = new Float32Array(20);
  view: M4 = m4();
  private optics?: Optics;
  private readonly pRoom: Program;
  private readonly pMan: Program;
  private readonly dRoom: Program;
  private readonly dMan: Program;
  private readonly shadow: ReturnType<typeof shadowMap>;
  private closeMap?: ReturnType<typeof shadowMap>;
  private closeView?: M4;
  private readonly under: { fb: WebGLFramebuffer; tex: WebGLTexture; size: number };
  width = 1; height = 1;

  constructor(readonly canvas: HTMLCanvasElement, shadowSize = 2048) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser has no WebGL 2');
    this.gl = gl;
    this.pRoom = new Program(gl, ROOM_VS, ROOM_FS);
    this.pMan = new Program(gl, MAN_VS, MAN_FS);
    this.dRoom = new Program(gl, DEPTH_ROOM_VS, DEPTH_FS);
    this.dMan = new Program(gl, DEPTH_MAN_VS, DEPTH_FS);
    this.shadow = shadowMap(gl, shadowSize);
    // how low people and chairs hang over the floor
    const t2 = gl.createTexture()!, f2 = gl.createFramebuffer()!, rb = gl.createRenderbuffer(), n = 512;
    gl.bindTexture(gl.TEXTURE_2D, t2);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, n, n);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f2);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t2, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, n, n);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    this.under = { fb: f2, tex: t2, size: n };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.screen = this.plain([20, 24, 30, 255]);
    const flat = () => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 128])); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR); return t; };
    this.textures = flat(); this.heights = flat(); this.pano = this.plain([150, 170, 190, 255]);
  }

  private plain(c: number[]): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(c));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** What the television, or anything else with a picture, shows. */
  show(picture: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.screen);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  resize(cssW: number, cssH: number, scale: number): void {
    const w = Math.max(2, Math.round(cssW * scale)), h = Math.max(2, Math.round(cssH * scale));
    if (w === this.canvas.width && h === this.canvas.height) return;
    this.canvas.width = w; this.canvas.height = h;
  }

  private keyMatrix(l: Light): M4 {
    const { min, max } = this.bounds, mid: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    if (l.key[3] > 0.5) return m4mul(perspective(2.55, 1, 0.12, 14), lookAt([l.key[0], l.key[1], l.key[2]], [l.key[0], l.key[1], 0], [0, 1, 0]));
    const d = norm([l.key[0], l.key[1], l.key[2]]), R = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
    return m4mul(ortho(R, R, 0.1, R * 4), lookAt(add(mid, mul(d, R * 2)), mid));
  }

  draw(lens: Lens, light: Light, street?: Street, enhance = true): void {
    const gl = this.gl, W = this.canvas.width, H = this.canvas.height;
    this.width = W; this.height = H;
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    // 1. shadow map
    const km = this.keyMatrix(light);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fb);
    gl.viewport(0, 0, this.shadow.size, this.shadow.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    if (light.strength > 0.01) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.6, 3);
      gl.disable(gl.CULL_FACE);
      this.depth(km, true, false);
      street?.shadow(km, lens.eye);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    this.nearShadows(lens, light, Boolean(street && enhance), view => street!.shadow(view, lens.eye, true));
    // 2. seen from under the floor: what stands close above it
    const { min, max } = this.bounds, cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2, hx = (max[0] - min[0]) / 2 + 0.4, hy = (max[1] - min[1]) / 2 + 0.4;
    if (!street) {
      const up = m4();
      up[0] = 1 / hx; up[5] = 1 / hy; up[10] = 1 / 1.2; up[12] = -cx / hx; up[13] = -cy / hy; up[14] = -1 / 1.2;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.under.fb);
      gl.viewport(0, 0, this.under.size, this.under.size);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.depth(up, false, true);
    }
    // 3. the picture
    this.beginScene(enhance);
    gl.viewport(0, 0, W, H);
    gl.clearColor(light.sky[0], light.sky[1], light.sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.view = m4mul(perspective(lens.fov, W / H, NEAR, FAR), lookAt(lens.eye, lens.at));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadow.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, street ? null : this.textures);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.screen);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.under.tex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, street ? null : this.heights);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, street ? null : this.pano);
    gl.activeTexture(gl.TEXTURE0);
    const common = (p: Program) => this.bindShadows(p.use()).m4('uView', this.view).v3('uEye', lens.eye).f('uFirstPerson', lens.firstPerson ? 1 : 0).v4('uKey', light.key).v3('uKeyCol', light.color).m4('uKeyMat', km)
      .v4('uKeyMap', [1 / this.shadow.size, light.soft, light.strength, light.reach]).i('uShadow', 0).v4s('uWalls[0]', this.planes).f('uExposure', light.exposure).v3('uGrade', light.grade);
    street?.draw(common, lens, W / H);
    const r = common(this.pRoom).i('uTex', 1).i('uScreen', 2).i('uUnder', 3).v4('uUnderBox', [cx - hx, cy - hy, 0.5 / hx, 0.5 / hy]).v2('uMix', light.day, light.night)
      .i('uHeight', 4).i('uPano', 5).v4('uPanoAt', this.outside.at).f('uPanoYaw', this.outside.yaw).v3('uPanoLight', this.outside.light).v3s('uSwap[0]', this.swap);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    const thing = (t: Thing, glass: boolean) => {
      const part = glass ? t.mesh.glass : t.mesh;
      if (!part || t.hidden) return;
      r.m4('uModel', t.model).f('uBaked', 0).f('uBase', this.base).f('uGlow', t.glow ?? light.glow).f('uAlpha', t.alpha ?? 1).v3('uWash', t.wash ?? [1, 1, 1]).v3s('uProbe[0]', t.probe ?? NONE);
      gl.bindVertexArray(t.mesh.vao);
      gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, part.first * 4);
    };
    if (this.room) {
      r.m4('uModel', m4()).f('uBaked', 1).f('uBase', 0).f('uGlow', light.glow).f('uAlpha', 1).v3('uWash', [1, 1, 1]).v3s('uProbe[0]', NONE);
      gl.bindVertexArray(this.room.vao);
      if (!this.room.groups) gl.drawElements(gl.TRIANGLES, this.room.count, gl.UNSIGNED_INT, 0);
      else for (const [first, count, wall] of this.room.groups) if (this.shows(wall, lens.eye, lens.firstPerson)) { r.f('uNear', wall === 5 ? 1.3 : 0); gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4); } // lampshades stay out of the way
      r.f('uNear', 0);
    }
    for (const t of this.things) thing(t, false);
    gl.disable(gl.CULL_FACE);
    this.renderPeople(lens, common(this.pMan));
    // 4. glass, last
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    r.use();
    if (this.room?.glass) {
      r.m4('uModel', m4()).f('uBaked', 1).f('uBase', 0).f('uAlpha', 1).v3('uWash', [1, 1, 1]);
      gl.bindVertexArray(this.room.vao);
      for (const [first, count, wall] of this.room.panes ?? [[this.room.glass.first, this.room.glass.count, 0] as [number, number, number]]) if (this.shows(wall, lens.eye, lens.firstPerson)) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
    }
    for (const t of this.things) thing(t, true);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    if (enhance) this.finishScene(lens, Boolean(street));
  }

  beginScene(enhance: boolean): void {
    if (enhance) (this.optics ??= new Optics(this.gl)).begin(this.width, this.height);
    else this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }

  finishScene(lens: Lens, outside: boolean, near = NEAR, far = FAR): void {
    this.optics?.finish(lens.fov, outside, !!lens.firstPerson, near, far);
  }

  /** Is this wall, with all that hangs on it, seen from its front? */
  shows(wall: number, eye: V3, firstPerson = false): boolean {
    const w = wall ? this.room?.walls?.[wall - 1] : undefined;
    return !w || w[0] * eye[0] + w[1] * eye[1] + w[2] * eye[2] - w[3] > (firstPerson ? 0 : 0.45);
  }

  private depth(view: M4, room: boolean, low: boolean): void {
    const gl = this.gl, r = this.dRoom.use().m4('uView', view);
    if (room && this.room) {
      r.m4('uModel', m4());
      gl.bindVertexArray(this.room.vao);
      gl.drawElements(gl.TRIANGLES, this.room.count, gl.UNSIGNED_INT, 0);
    }
    for (const t of this.things) {
      if (t.hidden || t.shadow === false || (low && t.model[14] > 0.6)) continue;
      r.m4('uModel', t.model);
      gl.bindVertexArray(t.mesh.vao);
      gl.drawElements(gl.TRIANGLES, t.mesh.count, gl.UNSIGNED_INT, 0);
    }
    this.drawPeopleDepth(view);
  }

  nearShadows(lens: Lens, light: Light, enabled: boolean, draw: (view: M4) => void): void {
    const gl = this.gl;
    this.closeView = undefined;
    if (enabled && light.strength > .05 && light.key[3] === 0) {
      const map = this.closeMap ??= shadowMap(gl, 1536);
      const [x,y,z] = light.key;
      this.closeView = nearShadowMatrix(lens.eye, lens.at, [x,y,z], map.size);
      gl.bindFramebuffer(gl.FRAMEBUFFER, map.fb);
      gl.viewport(0, 0, map.size, map.size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.25, 2);
      draw(this.closeView);
      this.drawPeopleDepth(this.closeView, lens.eye);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, this.closeView ? this.closeMap!.tex : this.shadow.tex);
    gl.activeTexture(gl.TEXTURE0);
  }

  bindShadows(p: Program): Program {
    if (this.closeView) p.m4('uNearMat', this.closeView);
    return p.i('uNearShadow', 15).f('uNearStep', this.closeView ? 1 / this.closeMap!.size : 0);
  }

  /** Exposes the shared shadow framebuffer for the 3D city renderer. */
  get shadowTarget(): { fb: WebGLFramebuffer; tex: WebGLTexture; size: number } {
    return this.shadow;
  }

  /** Renders all actors in stage.people into the currently bound depth shadow framebuffer. */
  drawPeopleDepth(view: M4, eye?: V3): void {
    const gl = this.gl;
    const m = this.dMan.use().m4('uView', view);
    for (const b of this.people) {
      const d = eye ? Math.hypot(b.pos[0]-eye[0], b.pos[1]-eye[1]) : Infinity;
      if (eye && d > 12) continue;
      m.v4s('uBone[0]', b.skeleton.rows);
      for (const q of d < 6 ? b.parts : b.light) { gl.bindVertexArray(q.vao); gl.drawElements(gl.TRIANGLES, q.count, gl.UNSIGNED_SHORT, 0); }
    }
    gl.bindVertexArray(null);
  }

  /** Renders all actors in stage.people with the full skeletal PBR shader against the active shadow map. */
  drawPeople(lens: Lens, light: Light, km: M4): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadow.tex);
    gl.disable(gl.CULL_FACE);
    this.planes.fill(0);
    const m = this.bindShadows(this.pMan.use()).m4('uView', this.view).v3('uEye', lens.eye).v4('uKey', light.key).v3('uKeyCol', light.color).m4('uKeyMat', km)
      .v4('uKeyMap', [1 / this.shadow.size, light.soft, light.strength, light.reach]).i('uShadow', 0).v4s('uWalls[0]', this.planes).f('uExposure', light.exposure).v3('uGrade', light.grade);
    m.f('uFirstPerson', lens.firstPerson ? 1 : 0);
    this.renderPeople(lens, m);
    gl.bindVertexArray(null);
  }

  private renderPeople(lens: Lens, m: Program): void {
    const gl = this.gl;
    if (this.people.length) {
      const { skin, cloth } = this.people[0].wardrobe;
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, skin);
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, cloth);
      gl.activeTexture(gl.TEXTURE0);
    }
    m.i('uSkin', 6).i('uCloth', 7);
    const forward = norm(sub(lens.at, lens.eye)), half = Math.tan(lens.fov / 2);
    const cosine = Math.cos(Math.atan(half * Math.hypot(1, this.width / this.height)));
    for (const b of this.people) {
      if (b === lens.viewer) continue; // Still casts a shadow in first person.
      const delta = sub(b.pos, lens.eye);
      delta[2] += 1;
      const dist = Math.hypot(...delta);
      // Keep the full shadow pass, even for people behind the camera.
      if (dot(forward, delta) + 1.7 < cosine * dist) continue;
      const s = b.skeleton, k = b.look, far = dist * half > 7.5;
      b.kind[2] = b.smile;
      m.f('uArmorFlash', b.armorFlash);
      m.v4s('uBone[0]', s.rows).v4('uFace', [s.rest.eye, s.rest.headSize, b.blink, b.jaw]).v3('uKind', b.kind).v3s('uProbe[0]', b.probe).v3s('uPal[0]', b.pal).v4s('uPat[0]', b.pat).v3s('uPal2[0]', b.pal2)
        .v4('uGaze', [b.gaze[0], b.gaze[1], 1, b.tired]).v4('uPaint', [k.stubble ?? 0, k.brows ?? 1, k.lipstick ?? 0, k.age ?? 0]).v3('uHair', b.hair).f('uFade', b.fade);
      if (b.fade < 0.99) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
      for (const q of far ? b.light : b.parts) { gl.bindVertexArray(q.vao); gl.drawElements(gl.TRIANGLES, q.count, gl.UNSIGNED_SHORT, 0); }
      if (b.fade < 0.99) gl.disable(gl.BLEND);
    }
  }

  /** Where a point of the place lies on the canvas, 0..1 from the top left, and whether it is in front. */
  project(p: V3): [number, number, boolean] {
    const v = this.view, w = v[3] * p[0] + v[7] * p[1] + v[11] * p[2] + v[15];
    const x = (v[0] * p[0] + v[4] * p[1] + v[8] * p[2] + v[12]) / w, y = (v[1] * p[0] + v[5] * p[1] + v[9] * p[2] + v[13]) / w;
    return [x * 0.5 + 0.5, 0.5 - y * 0.5, w > 0];
  }

  /** The line of sight through a point of the canvas (0..1). */
  ray(lens: Lens, x: number, y: number): V3 {
    const f = norm(sub(lens.at, lens.eye)), a = this.canvas.width / this.canvas.height, t = Math.tan(lens.fov / 2);
    const rl = Math.hypot(f[1], f[0]) || 1, rv: V3 = [f[1] / rl, -f[0] / rl, 0];
    const u: V3 = [rv[1] * f[2] - 0 * f[1], 0 * f[0] - rv[0] * f[2], rv[0] * f[1] - rv[1] * f[0]];
    const sx = (x * 2 - 1) * t * a, sy = (1 - y * 2) * t;
    return norm([f[0] + rv[0] * sx + u[0] * sy, f[1] + rv[1] * sx + u[1] * sy, f[2] + rv[2] * sx + u[2] * sy]);
  }
}
