// WebGL2 3D city renderer: loads town3d.bin.gz, town_atlas.webp, and the 16 existing
// town ground tiles, and renders the full Turkish town with dynamic buildings, instanced
// foliage/furniture/traffic/train, real-time shadows, day/night sky, streetlamps, and people.
import type { IGameEngine } from '../core/contracts';
import type { BuildingEntity } from '../core/types';
import { Program, unpack, type GL } from './gl';
import {
  TOWN_DEPTH_FS,
  TOWN_DEPTH_VS,
  TOWN_FS,
  TOWN_GROUND_FS,
  TOWN_GROUND_VS,
  TOWN_SKY_FS,
  TOWN_SKY_VS,
  TOWN_VS,
  TOWN_WATER_FS,
  TOWN_WATER_VS,
} from './townShaders';
import {
  add,
  clamp,
  cross,
  lerp,
  lookAt,
  m4mul,
  mix3,
  mul,
  norm,
  ortho,
  perspective,
  smooth,
  sub,
  type M4,
  type V3,
} from './math';
import type { Lens, Light, Stage } from './Stage';
import {
  CityCollider,
  buildingCityAnchor,
  cityGroundZ,
  decodeNavBitmap,
  fillOutdoorProbe,
  type CityTraffic,
  type TownOrigin,
} from './cityMath';
import { animateGuest, guest, type Guest } from './Guests';
import type { Actor } from './Live';
import { Exterior } from './Exterior';
import { CombatRenderer } from './CombatRenderer';

export interface MeshSpan {
  first: number;
  count: number;
  min: V3;
  max: V3;
}

export interface BuildingMeshSpan extends MeshSpan {
  parts?: Array<[string, number, number, number, number]>;
}

export interface ChunkSpan extends MeshSpan {
  id: string;
}

export interface Town3DHeader {
  v: number;
  i: number;
  buildings: Record<string, BuildingMeshSpan>;
  chunks: ChunkSpan[];
  libs: Record<string, MeshSpan>;
  guests: Record<string, Guest[]>;
  insts: Array<[string, number, number, number, number, number, string?]>;
  lamps: Array<[number, number, number, number, number, number, number]>;
  stream: Array<[number, number]>;
  nav: { x0: number; y0: number; s: number; w: number; h: number; b: string };
}

export interface TownAtmosphere {
  sunDir: V3;
  sunCol: V3;
  skyTop: V3;
  skyHor: V3;
  groundAmb: V3;
  fogCol: V3;
  fogDensity: number;
  night: number;
  warm: number;
  exposure: number;
  grade: V3;
  peopleLight: Light;
}

interface DrawBatch {
  first: number;
  count: number;
  instStart: number;
  instCount: number;
  cx: number;
  cy: number;
  radius: number;
  castShadow: boolean;
  nearCount?: number;
}

const TOWN_STRIDE = 32;
const INST_FLOATS = 6; // tx, ty, tz, scale, yaw, clipZ
const MAX_INSTANCES = 4096;

async function loadBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return createImageBitmap(await res.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
    imageOrientation: 'none',
  });
}

/** Computes realistic Anatolian daylight / sunset / night sky and lighting parameters. */
export function computeTownAtmosphere(hour: number, night: number): TownAtmosphere {
  // Sun travels east -> south-east (high noon) -> west across the town
  const dayT = clamp((hour - 5.5) / 14.0, 0, 1);
  const el = Math.max(0.08, Math.sin(dayT * Math.PI) * 0.86); // up to ~49 deg
  const az = lerp(-1.1, 2.55, dayT);
  const sunDir: V3 = night > 0.55
    ? norm([-0.42, 0.55, 0.68]) // cool moonlight direction
    : norm([Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)]);

  const low = 1 - smooth(0.14, 0.72, Math.sin(dayT * Math.PI));
  const warm = low * (1 - night);
  const dayAmt = Math.pow(Math.max(0, 1 - night * 1.05), 1.35);

  const daySun: V3 = [lerp(1.67, 1.96, warm), lerp(1.49, 1.04, warm), lerp(1.26, .62, warm)];
  const moonCol: V3 = [0.16, 0.22, 0.34];
  const sunCol: V3 = mix3(mul(daySun, dayAmt), moonCol, smooth(0.45, 0.85, night));

  const skyTopDay: V3 = mix3([0.22, 0.44, 0.82], [0.28, 0.30, 0.52], warm);
  const skyHorDay: V3 = mix3([0.76, 0.84, 0.90], [1.05, 0.62, 0.38], warm);
  const skyTopNight: V3 = [0.015, 0.026, 0.058];
  const skyHorNight: V3 = [0.048, 0.056, 0.088];

  const skyTop = mix3(skyTopDay, skyTopNight, smooth(0.05, 0.78, night));
  const skyHor = mix3(skyHorDay, skyHorNight, smooth(0.05, 0.78, night));
  const groundAmb = mix3(
    mix3([0.28, 0.26, 0.21], [0.30, 0.20, 0.14], warm),
    [0.032, 0.036, 0.050],
    smooth(0.05, 0.78, night),
  );
  const fogCol = mix3(skyHor, [0.038, 0.045, 0.072], smooth(0.1, 0.8, night));
  const fogDensity = lerp(0.0034, 0.0052, night);
  const exposure = lerp(0.76, 1.18, night);
  const grade: V3 = [
    lerp(1.0, 1.08, warm),
    lerp(1.0, 0.98, warm),
    lerp(1.0, 0.90, Math.max(warm * 0.9, night * 0.4)),
  ];

  const peopleLight: Light = {
    key: [sunDir[0], sunDir[1], sunDir[2], 0],
    color: [sunCol[0] * 0.9, sunCol[1] * 0.9, sunCol[2] * 0.9],
    soft: 2.4,
    strength: night > 0.6 ? 0.45 : 0.92,
    reach: 16,
    day: dayAmt,
    night,
    exposure,
    grade,
    glow: lerp(2.0, 3.6, night),
    sky: fogCol,
  };

  return { sunDir, sunCol, skyTop, skyHor, groundAmb, fogCol, fogDensity, night, warm, exposure, grade, peopleLight };
}

export class TownStage {
  readonly gl: GL;
  readonly header: Town3DHeader;
  readonly collider: CityCollider;
  readonly combat: CombatRenderer;

  private readonly pSky: Program;
  private readonly pTown: Program;
  private readonly pGround: Program;
  private readonly pWater: Program;
  private readonly pDepth: Program;

  private readonly townVao: WebGLVertexArrayObject;
  private readonly townVbo: WebGLBuffer;
  private readonly townIbo: WebGLBuffer;
  private readonly instVbo: WebGLBuffer;
  private readonly instData = new Float32Array(MAX_INSTANCES * INST_FLOATS);

  private readonly groundVao: WebGLVertexArrayObject;
  private readonly groundCount: number;
  private readonly waterVao: WebGLVertexArrayObject;
  private readonly waterCount: number;
  private readonly skyVao: WebGLVertexArrayObject;

  private readonly atlasTex: WebGLTexture;
  private readonly groundTex: WebGLTexture;
  private readonly meadowTex: WebGLTexture;

  private readonly staticInstsByLib = new Map<string, Array<{ x: number; y: number; z: number; yaw: number; s: number; tag?: string }>>();
  private readonly lampPosBuf = new Float32Array(12 * 4);
  private readonly lampColBuf = new Float32Array(12 * 3);
  private readonly patrons = new Map<string, Actor>();
  private guestTime = 0;
  private readonly carHeadBuf = new Float32Array(6 * 4);

  private constructor(
    private readonly stage: Stage,
    header: Town3DHeader,
    verts: Uint8Array,
    indices: Uint32Array,
    atlasTex: WebGLTexture,
    groundTex: WebGLTexture,
    meadowTex: WebGLTexture,
    private readonly exterior: Exterior,
  ) {
    const gl = stage.gl;
    this.gl = gl;
    this.header = header;
    this.collider = new CityCollider(decodeNavBitmap(header.nav), header.stream);
    this.combat = new CombatRenderer(gl);
    this.atlasTex = atlasTex;
    this.groundTex = groundTex;
    this.meadowTex = meadowTex;

    this.pSky = new Program(gl, TOWN_SKY_VS, TOWN_SKY_FS);
    this.pTown = new Program(gl, TOWN_VS, TOWN_FS);
    this.pGround = new Program(gl, TOWN_GROUND_VS, TOWN_GROUND_FS);
    this.pWater = new Program(gl, TOWN_WATER_VS, TOWN_WATER_FS);
    this.pDepth = new Program(gl, TOWN_DEPTH_VS, TOWN_DEPTH_FS);

    // Combined VAO for all 3D buildings, chunks, and instanced library props
    this.townVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.townVao);
    this.townVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.townVbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

    const attr = (i: number, n: number, t: number, normFlag: boolean, o: number) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, t, normFlag, TOWN_STRIDE, o);
    };
    attr(0, 3, gl.FLOAT, false, 0);
    attr(1, 4, gl.BYTE, true, 12);
    attr(2, 2, gl.FLOAT, false, 16);
    attr(3, 4, gl.UNSIGNED_BYTE, true, 24);
    attr(4, 4, gl.UNSIGNED_BYTE, true, 28);

    this.instVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.instData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, INST_FLOATS * 4, 0);
    gl.vertexAttribDivisor(5, 1);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 2, gl.FLOAT, false, INST_FLOATS * 4, 16);
    gl.vertexAttribDivisor(6, 1);

    this.townIbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.townIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    // Adaptive ground mesh + stream water ribbon + empty VAO for procedural sky
    const gr = this.buildGroundMesh(header.stream);
    this.groundVao = gr.vao;
    this.groundCount = gr.count;
    const wt = this.buildWaterMesh(header.stream);
    this.waterVao = wt.vao;
    this.waterCount = wt.count;
    this.skyVao = gl.createVertexArray()!;

    // Pre-group static prop instances by library key for hardware-instanced rendering
    for (const rec of header.insts) {
      const [lib, x, y, z, yaw, s, tag] = rec;
      let arr = this.staticInstsByLib.get(lib);
      if (!arr) {
        arr = [];
        this.staticInstsByLib.set(lib, arr);
      }
      arr.push({ x, y, z, yaw, s, tag });
    }
  }

  static async load(stage: Stage, base = './assets/inside', lowMem = false): Promise<TownStage> {
    const gl = stage.gl;
    const groundNames: string[] = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) groundNames.push(`./assets/town/ground/g_${i}_${j}.webp`);

    const [buf, atlasImg, meadowImg, groundImgs, exterior] = await Promise.all([
      unpack(`${base}/town3d.bin.gz`),
      loadBitmap(`${base}/town_atlas.webp`),
      loadBitmap('./assets/town/ground/m_grass.webp'),
      Promise.all(groundNames.map(loadBitmap)),
      Exterior.load(gl),
    ]);

    const headerLen = new DataView(buf).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headerLen))) as Town3DHeader;
    const vo = 4 + headerLen;
    const io = vo + header.v * TOWN_STRIDE;
    const verts = new Uint8Array(buf, vo, header.v * TOWN_STRIDE);
    const indices = new Uint32Array(buf, io, header.i);

    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');

    // Sign atlas texture (no Y flip)
    const atlasTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasImg);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    atlasImg.close();

    // Seamless meadow texture for countryside beyond the town
    const meadowTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, meadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, meadowImg);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    meadowImg.close();

    // 16-layer TEXTURE_2D_ARRAY for the 4x4 baked ground tiles g_i_j.webp
    const tileSz = lowMem ? 512 : 1024;
    const levels = Math.floor(Math.log2(tileSz)) + 1;
    const groundTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, groundTex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, tileSz, tileSz, 16);
    const scratch = document.createElement('canvas');
    scratch.width = scratch.height = tileSz;
    const ctx = scratch.getContext('2d')!;
    for (let k = 0; k < 16; k++) {
      ctx.drawImage(groundImgs[k], 0, 0, tileSz, tileSz);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, tileSz, tileSz, 1, gl.RGBA, gl.UNSIGNED_BYTE, scratch);
      groundImgs[k].close();
    }
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);

    return new TownStage(stage, header, verts, indices, atlasTex, groundTex, meadowTex, exterior);
  }

  /** Builds a ground mesh: fine resolution along the depressed stream corridor, coarse elsewhere. */
  private buildGroundMesh(stream: ReadonlyArray<readonly [number, number]>): { vao: WebGLVertexArrayObject; count: number } {
    const gl = this.gl;
    // Non-uniform X coordinates: coarse countryside -> town -> dense stream corridor -> coarse east
    const xs: number[] = [];
    for (let x = -420; x < -150; x += 30) xs.push(x);
    for (let x = -150; x < 84; x += 6) xs.push(x);
    for (let x = 84; x <= 148; x += 2) xs.push(x);
    for (let x = 160; x <= 420; x += 26) xs.push(x);

    const ys: number[] = [];
    for (let y = -420; y < -150; y += 30) ys.push(y);
    for (let y = -150; y <= 150; y += 4) ys.push(y);
    for (let y = 170; y <= 420; y += 25) ys.push(y);

    const nx = xs.length;
    const ny = ys.length;
    const verts = new Float32Array(nx * ny * 6);
    for (let j = 0; j < ny; j++) {
      const y = ys[j];
      for (let i = 0; i < nx; i++) {
        const x = xs[i];
        const z = cityGroundZ(x, y, stream);
        const zx0 = cityGroundZ(x - 0.5, y, stream);
        const zx1 = cityGroundZ(x + 0.5, y, stream);
        const zy0 = cityGroundZ(x, y - 0.5, stream);
        const zy1 = cityGroundZ(x, y + 0.5, stream);
        const n = norm([zx0 - zx1, zy0 - zy1, 1.0]);
        const o = (j * nx + i) * 6;
        verts[o] = x;
        verts[o + 1] = y;
        verts[o + 2] = z;
        verts[o + 3] = n[0];
        verts[o + 4] = n[1];
        verts[o + 5] = n[2];
      }
    }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
    let p = 0;
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        const b = a + 1;
        const c = a + nx + 1;
        const d = a + nx;
        idx[p++] = a; idx[p++] = b; idx[p++] = c;
        idx[p++] = a; idx[p++] = c; idx[p++] = d;
      }
    }

    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    const ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  /** Builds a smooth water surface ribbon along the stream polyline at z = -0.62m. */
  private buildWaterMesh(stream: ReadonlyArray<readonly [number, number]>): { vao: WebGLVertexArrayObject; count: number } {
    const gl = this.gl;
    const n = stream.length;
    const verts = new Float32Array(n * 2 * 3);
    const halfW = 5.4;
    for (let i = 0; i < n; i++) {
      const prev = stream[Math.max(0, i - 1)];
      const next = stream[Math.min(n - 1, i + 1)];
      const tx = next[0] - prev[0];
      const ty = next[1] - prev[1];
      const l = Math.hypot(tx, ty) || 1;
      const nx = -ty / l;
      const ny = tx / l;
      const [x, y] = stream[i];
      const o = i * 6;
      verts[o] = x - nx * halfW; verts[o + 1] = y - ny * halfW; verts[o + 2] = -0.62;
      verts[o + 3] = x + nx * halfW; verts[o + 4] = y + ny * halfW; verts[o + 5] = -0.62;
    }
    const idx = new Uint32Array(Math.max(0, n - 1) * 6);
    let p = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      idx[p++] = a; idx[p++] = a + 1; idx[p++] = a + 3;
      idx[p++] = a; idx[p++] = a + 3; idx[p++] = a + 2;
    }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    const ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  /** Renders the entire 3D Turkish city, dynamic buildings, live traffic/train, and skeletal people. */
  draw(
    lens: Lens,
    atmo: TownAtmosphere,
    timeSec: number,
    engine: IGameEngine,
    origin: TownOrigin,
    traffic: CityTraffic,
    enhance = true,
  ): void {
    const gl = this.gl;
    const W = this.stage.canvas.width;
    const H = this.stage.canvas.height;
    this.stage.width = W;
    this.stage.height = H;

    const aspect = W / Math.max(1, H);
    const viewProj = m4mul(perspective(lens.fov, aspect, 0.06, 520), lookAt(lens.eye, lens.at));
    this.stage.view = viewProj;

    // Camera basis for frustum culling and sky dome
    const camF = norm(sub(lens.at, lens.eye));
    let camR = cross(camF, [0, 0, 1]);
    if (Math.hypot(camR[0], camR[1], camR[2]) < 1e-4) camR = cross(camF, [1, 0, 0]);
    camR = norm(camR);
    const camU = cross(camR, camF);
    const tanHalf = Math.tan(lens.fov * 0.5);
    const horizF = norm([camF[0], camF[1], 0]);

    const visible = (cx: number, cy: number, r: number, maxDist = 280): boolean => {
      const dx = cx - lens.eye[0];
      const dy = cy - lens.eye[1];
      const d2 = dx * dx + dy * dy;
      if (d2 > (maxDist + r) * (maxDist + r)) return false;
      if (d2 < (r + 14) * (r + 14)) return true;
      const fwd = dx * horizF[0] + dy * horizF[1];
      return fwd > -r - 12;
    };

    // Assemble draw batches + instance buffer for this frame
    const batches: DrawBatch[] = [];
    let instCursor = 0;
    const pushInst = (tx: number, ty: number, tz: number, sc: number, yaw: number, clipZ = 0): boolean => {
      if (instCursor >= MAX_INSTANCES) return false;
      const o = instCursor * INST_FLOATS;
      this.instData[o] = tx;
      this.instData[o + 1] = ty;
      this.instData[o + 2] = tz;
      this.instData[o + 3] = sc;
      this.instData[o + 4] = yaw;
      this.instData[o + 5] = clipZ;
      instCursor++;
      return true;
    };

    // 1. Static town chunks (fences, garden walls, landmarks, bridge sides, playground, wires, etc.)
    for (const ch of this.header.chunks) {
      const cx = (ch.min[0] + ch.max[0]) * 0.5;
      const cy = (ch.min[1] + ch.max[1]) * 0.5;
      const r = Math.hypot(ch.max[0] - ch.min[0], ch.max[1] - ch.min[1]) * 0.5 + 4;
      if (!visible(cx, cy, r, 260)) continue;
      const start = instCursor;
      if (!pushInst(0, 0, 0, 1, 0, 0)) break;
      batches.push({ first: ch.first, count: ch.count, instStart: start, instCount: 1, cx, cy, radius: r, castShadow: true });
    }

    // 2. Dynamic buildings from engine.buildings (handles starting town, player-built, and destroyed buildings!)
    let marketAlive = false;
    const wallTiles = new Set<string>();
    const dynLibLists = new Map<string, Array<[number, number, number, number, number, number]>>();
    const addDynLib = (lib: string, tx: number, ty: number, tz: number, sc: number, yaw: number, clipZ = 0) => {
      let arr = dynLibLists.get(lib);
      if (!arr) {
        arr = [];
        dynLibLists.set(lib, arr);
      }
      arr.push([tx, ty, tz, sc, yaw, clipZ]);
    };

    // Track modular Turkish walls for neighbor connectivity
    for (const b of engine.buildings.values()) {
      if (b.hp <= 0) continue;
      if (b.skin === 'pazar') marketAlive = true;
      if (b.skin === 'duvar' || b.skin === 'kapi' || b.skin === 'nobetkulesi') {
        for (let dy = 0; dy < b.sizeY; dy++) {
          for (let dx = 0; dx < b.size; dx++) wallTiles.add(`${b.tileX + dx},${b.tileY + dy}`);
        }
      }
    }

    for (const b of engine.buildings.values()) {
      if (b.hp <= 0 || !b.skin) continue;
      const [bx, by] = buildingCityAnchor(b, origin);

      if (b.skin === 'duvar') {
        if (!visible(bx, by, 4, 220)) continue;
        const x = b.tileX, y = b.tileY;
        const px = wallTiles.has(`${x + 1},${y}`), nx = wallTiles.has(`${x - 1},${y}`);
        const py = wallTiles.has(`${x},${y + 1}`), ny = wallTiles.has(`${x},${y - 1}`);
        const clip = b.constructed ? 0 : Math.max(0.35, 3.1 * b.buildProgress);
        if (px) addDynLib('dvr_px', bx, by, 0, 1, 0, clip);
        if (nx) addDynLib('dvr_nx', bx, by, 0, 1, 0, clip);
        if (py) addDynLib('dvr_py', bx, by, 0, 1, 0, clip);
        if (ny) addDynLib('dvr_ny', bx, by, 0, 1, 0, clip);
        if (!(px && nx && !py && !ny) && !(py && ny && !px && !nx)) addDynLib('dvr_post', bx, by, 0, 1, 0, clip);
        continue;
      }

      if (b.skin === 'kapi') {
        if (!visible(bx, by, 6, 220)) continue;
        const axis = b.gateOrientation === 'ne_sw' ? 'y' : 'x';
        const open = b.gateOpen ? 1 : 0;
        const clip = b.constructed ? 0 : Math.max(0.4, 4.8 * b.buildProgress);
        addDynLib(`kapi_${axis}${open}`, bx, by, 0, 1, 0, clip);
        continue;
      }

      const span = this.header.buildings[b.skin];
      if (!span) continue;
      const r = Math.hypot(span.max[0] - span.min[0], span.max[1] - span.min[1]) * 0.5 + 4;
      if (!visible(bx, by, r, 300)) continue;
      const clipZ = b.constructed ? 0 : Math.max(0.45, span.max[2] * clamp(b.buildProgress, 0.08, 1));

      if (span.count > 0) {
        const start = instCursor;
        if (pushInst(bx, by, 0, 1, 0, clipZ)) {
          batches.push({ first: span.first, count: span.count, instStart: start, instCount: 1, cx: bx, cy: by, radius: r, castShadow: true });
        }
      }
      if (span.parts) {
        const shown = b.constructed ? span.parts.length : Math.ceil(span.parts.length * b.buildProgress);
        for (let pi = 0; pi < shown; pi++) {
          const [lib, dx, dy, yaw, sc] = span.parts[pi];
          addDynLib(lib, bx + dx, by + dy, 0, sc, yaw, 0);
        }
      }
    }

    // 3. Moving road traffic & passing freight train
    let carHeadCount = 0;
    for (const c of traffic.cars) {
      if (!visible(c.x, c.y, 6, 240)) continue;
      addDynLib(c.kind, c.x, c.y, 0.02, 1, c.yaw, 0);
      if (atmo.night > 0.08 && carHeadCount < 6 && Math.hypot(c.x - lens.eye[0], c.y - lens.eye[1]) < 95) {
        const o = carHeadCount * 4;
        const fx = Math.cos(c.yaw), fy = Math.sin(c.yaw);
        this.carHeadBuf[o] = c.x + fx * 2.1;
        this.carHeadBuf[o + 1] = c.y + fy * 2.1;
        this.carHeadBuf[o + 2] = fx;
        this.carHeadBuf[o + 3] = fy;
        carHeadCount++;
      }
    }
    for (const tr of traffic.trainCars()) {
      if (visible(tr.x, tr.y, 12, 290)) {
        addDynLib(tr.lib, tr.x, tr.y, 0.05, 1, tr.yaw, 0);
      }
    }

    // Animate only the seats belonging to visible, currently placed props.
    const unitCount = this.stage.people.length;
    const wardrobe = lens.viewer?.wardrobe ?? this.stage.people[0]?.wardrobe;
    const present = new Set<string>();
    const step = clamp(timeSec - this.guestTime, 0, .10);
    this.guestTime = timeSec;
    const populate = (lib: string, x: number, y: number, z: number, scale: number, yaw: number) => {
      const seats = this.header.guests[lib];
      if (!seats || !wardrobe || Math.hypot(x-lens.eye[0], y-lens.eye[1]) > 32) return;
      const c = Math.cos(yaw)*scale, s = Math.sin(yaw)*scale;
      const height = lib === 'tea_0' || lib === 'tea_3' ? .45 : .43;
      seats.forEach(([dx, dy, angle, kind, sit], i) => {
        const id = `${lib}/${x}/${y}/${i}`;
        const px = x + c*dx - s*dy, py = y + s*dx + c*dy;
        const distance = Math.hypot(px-lens.eye[0], py-lens.eye[1]);
        if (distance > 31) return;
        present.add(id);
        let a = this.patrons.get(id);
        if (!a) {
          a = guest(wardrobe, id, Math.abs(Math.round(px*100+py*31)), [px,py,yaw+angle,kind,sit], height);
          a.z = z;
          this.patrons.set(id, a);
        }
        animateGuest(a, distance, lens.eye, timeSec, step);
        fillOutdoorProbe(a.body.probe, atmo.skyTop, atmo.skyHor, atmo.groundAmb, atmo.night, px, py, this.header.lamps);
        a.body.fade = clamp((31-distance)/5);
        this.stage.people.push(a.body);
      });
    };

    // 4. Hardware-instanced library props (trees, bushes, lamps, parked cars, market stalls, benches, etc.)
    for (const [libKey, span] of Object.entries(this.header.libs)) {
      const statics = this.staticInstsByLib.get(libKey);
      const dyns = dynLibLists.get(libKey);
      if (!statics?.length && !dyns?.length) continue;

      const isSmall = libKey.startsWith('tavuk') || libKey.startsWith('bush') || libKey.startsWith('flower') || libKey.startsWith('pit');
      const maxD = isSmall ? 115 : 260;
      const start = instCursor;
      let count = 0;
      let sumX = 0, sumY = 0;

      if (statics) {
        for (let i = 0; i < statics.length; i++) {
          const st = statics[i];
          if (st.tag === 'pazar' && !marketAlive) continue;
          if (!visible(st.x, st.y, 6, maxD)) continue;
          if (!pushInst(st.x, st.y, st.z, st.s, st.yaw, 0)) break;
          populate(libKey, st.x, st.y, st.z, st.s, st.yaw);
          sumX += st.x; sumY += st.y; count++;
        }
      }
      if (dyns) {
        for (let i = 0; i < dyns.length; i++) {
          const q = dyns[i];
          if (!pushInst(q[0], q[1], q[2], q[3], q[4], q[5])) break;
          populate(libKey, q[0], q[1], q[2], q[3], q[4]);
          sumX += q[0]; sumY += q[1]; count++;
        }
      }
      if (count > 0) {
        batches.push({
          first: span.first,
          count: span.count,
          instStart: start,
          instCount: count,
          cx: sumX / count,
          cy: sumY / count,
          radius: 140,
          castShadow: !isSmall,
        });
      }
    }

    for (const id of this.patrons.keys()) if (!present.has(id)) this.patrons.delete(id);

    // Group nearby instances at the front for the tight shadow pass. Each
    // instance still appears exactly once in the full camera and far passes.
    if (enhance) {
      for (const b of batches) {
        if (!b.castShadow || b.instCount < 2) continue;
        let count = 0;
        for (let i = 0; i < b.instCount; i++) {
          const src = (b.instStart + i) * INST_FLOATS;
          if (Math.hypot(this.instData[src]-lens.eye[0], this.instData[src+1]-lens.eye[1]) > 18) continue;
          const dst = (b.instStart + count++) * INST_FLOATS;
          if (src === dst) continue;
          for (let j = 0; j < INST_FLOATS; j++) {
            const tmp = this.instData[src+j];
            this.instData[src+j] = this.instData[dst+j];
            this.instData[dst+j] = tmp;
          }
        }
        b.nearCount = count;
      }
    }

    // Upload all frame instance transforms in ONE GPU transfer
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    if (instCursor > 0) {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instData.subarray(0, instCursor * INST_FLOATS));
    }

    // Select nearest 12 streetlamps for night lighting
    let lampCount = 0;
    if (atmo.night > 0.04 && this.header.lamps.length > 0) {
      const sorted = this.header.lamps
        .map((l) => ({ l, d2: (l[0] - lens.at[0]) ** 2 + (l[1] - lens.at[1]) ** 2 }))
        .sort((a, b) => a.d2 - b.d2);
      lampCount = Math.min(12, sorted.length);
      for (let i = 0; i < lampCount; i++) {
        const L = sorted[i].l;
        this.lampPosBuf[i * 4] = L[0];
        this.lampPosBuf[i * 4 + 1] = L[1];
        this.lampPosBuf[i * 4 + 2] = L[2];
        this.lampPosBuf[i * 4 + 3] = L[3];
        this.lampColBuf[i * 3] = L[4] * 1.35;
        this.lampColBuf[i * 3 + 1] = L[5] * 1.35;
        this.lampColBuf[i * 3 + 2] = L[6] * 1.35;
      }
    }

    // ------------------------------------------------------------------ Pass 1: Shadow Map
    const shadow = this.stage.shadowTarget;
    const shadowR = 58;
    // Snap shadow center to texel grid to prevent shimmering while walking!
    const texelWorld = (shadowR * 2) / shadow.size;
    const scx = Math.round((lens.at[0] + horizF[0] * 18) / texelWorld) * texelWorld;
    const scy = Math.round((lens.at[1] + horizF[1] * 18) / texelWorld) * texelWorld;
    const shadowCenter: V3 = [scx, scy, 0];
    const km = m4mul(ortho(shadowR, shadowR, 1, shadowR * 4.2), lookAt(add(shadowCenter, mul(atmo.sunDir, shadowR * 2.1)), shadowCenter));

    gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.fb);
    gl.viewport(0, 0, shadow.size, shadow.size);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    if (lens.viewer) this.stage.people.push(lens.viewer);
    const drawCasters = (view: M4, near: boolean) => {
      this.pDepth.use().m4('uView', view);
      gl.bindVertexArray(this.townVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
      for (let i = 0; i < batches.length; i++) {
        const b = batches[i];
        if (!b.castShadow) continue;
        const count = near ? b.nearCount ?? b.instCount : b.instCount;
        if (!count) continue;
        if (near ? Math.hypot(b.cx-lens.eye[0], b.cy-lens.eye[1]) > 14 + b.radius :
            Math.hypot(b.cx-scx, b.cy-scy) > shadowR + b.radius) continue;
        const off = b.instStart * INST_FLOATS * 4;
        gl.vertexAttribPointer(5, 4, gl.FLOAT, false, INST_FLOATS * 4, off);
        gl.vertexAttribPointer(6, 2, gl.FLOAT, false, INST_FLOATS * 4, off + 16);
        gl.drawElementsInstanced(gl.TRIANGLES, b.count, gl.UNSIGNED_INT, b.first * 4, count);
      }
      this.combat.drawDepth(view);
    };
    if (atmo.peopleLight.strength > .05) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.6, 3);
      drawCasters(km, false);
      this.stage.drawPeopleDepth(km);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    this.stage.nearShadows(lens, atmo.peopleLight, enhance, view => drawCasters(view, true));

    // ------------------------------------------------------------------ Pass 2: Main Framebuffer
    this.stage.beginScene(enhance);
    gl.viewport(0, 0, W, H);
    gl.clearColor(atmo.fogCol[0], atmo.fogCol[1], atmo.fogCol[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 2a. Sky Dome
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    this.exterior.bind();
    this.exterior.uniforms(this.pSky.use())
      .v3('uCamF', camF)
      .v3('uCamR', camR)
      .v3('uCamU', camU)
      .f('uTanHalf', tanHalf)
      .f('uAspect', aspect)
      .f('uTime', timeSec)
      .f('uNight', atmo.night)
      .f('uWarm', atmo.warm)
      .f('uExposure', atmo.exposure)
      .v3('uSunDir', atmo.sunDir)
      .v3('uSkyTop', atmo.skyTop)
      .v3('uSkyHor', atmo.skyHor)
      .v3('uGroundAmb', atmo.groundAmb)
      .v3('uGrade', atmo.grade);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    // Bind textures shared by Ground, Town, and Water
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadow.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.groundTex);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.meadowTex);

    const setCityLight = (p: Program) =>
      this.stage.bindShadows(this.exterior.uniforms(p.use()))
        .m4('uView', viewProj)
        .v3('uEye', lens.eye)
        .v3('uSunDir', atmo.sunDir)
        .v3('uSunCol', atmo.sunCol)
        .m4('uKeyMat', km)
        .v4('uKeyMap', [1 / shadow.size, 2.2, atmo.peopleLight.strength, 0])
        .i('uShadow', 0)
        .v3('uSkyTop', atmo.skyTop)
        .v3('uSkyHor', atmo.skyHor)
        .v3('uGroundAmb', atmo.groundAmb)
        .v3('uFogCol', atmo.fogCol)
        .f('uFogDensity', atmo.fogDensity)
        .f('uNight', atmo.night)
        .f('uExposure', atmo.exposure)
        .v3('uGrade', atmo.grade)
        .v4s('uLamps[0]', this.lampPosBuf)
        .v3s('uLampCol[0]', this.lampColBuf)
        .i('uLampCount', lampCount);

    // 2b. Town Ground (16-tile g_i_j.webp + countryside skirt)
    gl.disable(gl.CULL_FACE);
    setCityLight(this.pGround)
      .i('uGround', 2)
      .i('uMeadow', 3)
      .v4s('uCars[0]', this.carHeadBuf)
      .i('uCarCount', carHeadCount);
    gl.bindVertexArray(this.groundVao);
    gl.drawElements(gl.TRIANGLES, this.groundCount, gl.UNSIGNED_INT, 0);

    // 2c. 3D Buildings, Landmarks, Fences, Trees, Stalls, Lamps, Vehicles & Train
    setCityLight(this.pTown).i('uAtlas', 1).f('uTime', timeSec);
    gl.bindVertexArray(this.townVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instVbo);
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i];
      const off = b.instStart * INST_FLOATS * 4;
      gl.vertexAttribPointer(5, 4, gl.FLOAT, false, INST_FLOATS * 4, off);
      gl.vertexAttribPointer(6, 2, gl.FLOAT, false, INST_FLOATS * 4, off + 16);
      gl.drawElementsInstanced(gl.TRIANGLES, b.count, gl.UNSIGNED_INT, b.first * 4, b.instCount);
    }

    // 2d. Live 3D Skeletal People (Player worker + villagers, townsfolk, friendly & enemy armies)
    this.stage.drawPeople(lens, atmo.peopleLight, km);
    this.stage.people.length = unitCount;

    // 2d+. 3D Weapons, Shields, Helmets, Armor, Mounts, Siege Engines & Projectiles
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadow.tex);
    this.combat.drawOpaque(viewProj, lens.eye, km, shadow.size, atmo, this.lampPosBuf, this.lampColBuf, lampCount);

    // 2e. Animated Flowing Stream Water
    if (this.waterCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      setCityLight(this.pWater).f('uTime', timeSec);
      gl.bindVertexArray(this.waterVao);
      gl.drawElements(gl.TRIANGLES, this.waterCount, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // 2f. 3D Battle VFX (projectile streaks, muzzle flashes, slashes, explosions, smoke & fire)
    this.combat.drawVfx(viewProj, camR, camU, lens.eye);

    gl.bindVertexArray(null);
    if (enhance) this.stage.finishScene(lens, true, .12, 520);
  }

  dispose(): void {
    const gl = this.gl;
    this.combat.dispose();
    gl.deleteVertexArray(this.townVao);
    gl.deleteBuffer(this.townVbo);
    gl.deleteBuffer(this.townIbo);
    gl.deleteBuffer(this.instVbo);
    gl.deleteVertexArray(this.groundVao);
    gl.deleteVertexArray(this.waterVao);
    gl.deleteVertexArray(this.skyVao);
    gl.deleteTexture(this.atlasTex);
    gl.deleteTexture(this.groundTex);
    gl.deleteTexture(this.meadowTex);
  }
}

/** Suppresses unused-import lint if BuildingEntity type is needed externally. */
export type TownBuildingRef = BuildingEntity;
