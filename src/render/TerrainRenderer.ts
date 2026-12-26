// A sunlit, elevation-aware surface with a bounded working set.
import { BufferImageSource, Container, Geometry, GlProgram, Mesh, Shader, State, Texture, UniformGroup } from 'pixi.js';
import { scatter } from './Landscape';
import { DENSITY, PAD, buildGroundColorGrid, paintGround, setFields } from './GroundMaterial';
import type { IGameEngine } from '../core/contracts';
import type { TerrainType, TileData, Vec2 } from '../core/types';
import { HeightField, MARGIN, SUB, type Pad } from './HeightField';
import { ELEV_H, HALF_TILE_H, HALF_TILE_W, tileToScreen } from './IsoMath';
import { Meadow } from './Meadow';
import { noiseSource } from './Noise';
import { GROUND_FRAG, GROUND_VERT } from './Shaders';
import type { Sky } from './Sky';
import { TownGround } from './TownGround';
import { WearMap } from './WearMap';
import { TOWN_PLAN } from '../town/Town';

const PAVED: TileData = { terrain: 'road', elevation: 0, variant: 0 };
const CHUNK_SIZE = 12;
const CACHE_SIZE = 180;
const MAX_SYNC_CHUNKS_PER_FRAME = 3;
/** Mesh steps per tile. The baked land map carries the finer relief. */
const STEPS = 2;
/** Paint patches this far ahead of the camera, one per frame. */
const AHEAD = 620;
/** Time given to that painting in any one frame. */
const PAINT_MS = 2.5;
const PAINT_ROWS = 24;

const TERRAIN_CODE: Record<TerrainType, number> = {
  grass: 0,
  grass_dark: 1,
  dirt: 2,
  sand: 3,
  forest_floor: 4,
  shallow_water: 5,
  deep_water: 6,
  farm_soil: 7,
  road: 8,
  asphalt: 9,
  parke_tasi: 10,
  meydan_tasi: 11,
  wheat_field: 12,
  sunflower_field: 13,
  plowed_field: 14,
  concrete_yard: 15,
  turf_pitch: 16,
  rail_bed: 17,
};

type LandMesh = Mesh<Geometry, Shader>;

/** A patch being painted a few rows at a time. */
interface PaintJob {
  chunk: TerrainChunk;
  pixels: ImageData;
  color: Float32Array | null;
  row: number;
  paint: Uint8ClampedArray | null;
}

interface TerrainChunk {
  txStart: number;
  tyStart: number;
  txEnd: number;
  tyEnd: number;
  mesh: LandMesh | null;
  grass: LandMesh | null;
  paint: BufferImageSource | null;
  lastSeen: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  dirty: boolean;
  /** Painted at half detail, for the view from afar. */
  soft: boolean;
}

export interface WorldRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class TerrainRenderer {
  public readonly container = new Container();
  /** Standing plants, drawn over the ground but under every shadow and figure. */
  public readonly meadowContainer = new Container();
  /** 0 hides the plants, 1 is a full meadow. Applies to patches painted from now on. */
  public grassDensity = 1;
  /** Set when the camera is so far out that half the detail will do. */
  public distant = false;
  readonly town = new TownGround();

  private readonly chunkContainer = new Container();
  private readonly meadow = new Meadow();
  readonly noise = noiseSource();
  private readonly program = GlProgram.from({ vertex: GROUND_VERT, fragment: GROUND_FRAG, name: 'ground' });
  private readonly state = State.for2d();

  private engine: IGameEngine | null = null;
  private mapWidth = 0;
  private mapHeight = 0;
  private field: HeightField | null = null;
  private wear: WearMap | null = null;
  private landMap: BufferImageSource | null = null;
  private cachedTerrainCodes: Uint8Array = new Uint8Array(0);
  private chunks: TerrainChunk[] = [];
  private chunksX = 0;
  private chunksY = 0;
  private frame = 0;
  private canvas: HTMLCanvasElement | null = null;
  private job: PaintJob | null = null;

  constructor(private readonly sky: Sky) {
    this.container.label = 'terrainLayer';
    this.chunkContainer.label = 'terrainChunks';
    this.meadowContainer.label = 'meadowLayer';
    this.container.addChild(this.chunkContainer);
  }

  public attachEngine(engine: IGameEngine): void {
    this.engine = engine;
    this.mapWidth = engine.mapWidth;
    this.mapHeight = engine.mapHeight;
    this.rebuildAll();
  }

  /** Establish bounds up front. Defer texture allocation until the first view. */
  public rebuildAll(): void {
    this.clearChunks();
    if (!this.engine || !this.mapWidth || !this.mapHeight) return;
    this.wear?.destroy();
    this.landMap?.destroy();
    const field = (this.field = new HeightField(this.engine.tiles, this.mapWidth, this.mapHeight, this.engine.config.seed));
    this.wear = new WearMap(field);
    const pads = this.wear.update(this.engine, 1);
    if (pads) field.level(pads);
    this.landMap = new BufferImageSource({
      resource: field.baked, width: field.w, height: field.h, format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha', scaleMode: 'linear', addressMode: 'clamp-to-edge',
    });
    const scale = this.sky.uniforms.uniforms.uLandScale as Float32Array;
    scale[0] = SUB / field.w;
    scale[1] = SUB / field.h;
    scale[2] = (MARGIN * SUB + 0.5) / field.w;
    scale[3] = (MARGIN * SUB + 0.5) / field.h;

    this.cachedTerrainCodes = Uint8Array.from(this.engine.tiles, t => TERRAIN_CODE[t.terrain]);
    // One extra ring of patches continues the scenery under the misty border.
    this.chunksX = Math.ceil(this.mapWidth / CHUNK_SIZE) + 2;
    this.chunksY = Math.ceil(this.mapHeight / CHUNK_SIZE) + 2;
    for (let cy = 0; cy < this.chunksY; cy++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        const span = (c: number, count: number, size: number): [number, number] => {
          const last = count - 1;
          const a = c === 0 ? -MARGIN : c === last ? size : (c - 1) * CHUNK_SIZE;
          const b = c === 0 ? 0 : c === last ? size + MARGIN : Math.min(size, c * CHUNK_SIZE);
          return [a, b];
        };
        const [txStart, txEnd] = span(cx, this.chunksX, this.mapWidth);
        const [tyStart, tyEnd] = span(cy, this.chunksY, this.mapHeight);
        this.chunks.push({
          txStart, tyStart, txEnd, tyEnd, mesh: null, grass: null, paint: null, lastSeen: -1,
          minX: (txStart - tyEnd) * HALF_TILE_W, maxX: (txEnd - tyStart) * HALF_TILE_W,
          minY: (txStart + tyStart) * HALF_TILE_H - 3.4 * ELEV_H,
          maxY: (txEnd + tyEnd) * HALF_TILE_H + ELEV_H,
          dirty: true,
          soft: false,
        });
      }
    }
  }

  private chunkAt(x: number, y: number): TerrainChunk | undefined {
    const cx = x < 0 ? 0 : x >= this.mapWidth ? this.chunksX - 1 : Math.floor(x / CHUNK_SIZE) + 1;
    const cy = y < 0 ? 0 : y >= this.mapHeight ? this.chunksY - 1 : Math.floor(y / CHUNK_SIZE) + 1;
    return this.chunks[cy * this.chunksX + cx];
  }

  /** Neighbors sample one another for edge blending, including diagonal corners. */
  public markTileDirty(x: number, y: number): void {
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const c = this.chunkAt(x + i, y + j);
      if (c) c.dirty = true;
    }
  }

  /** Height at a tile corner. Hills are rounded, and level under buildings. */
  public getVertexElevation(vx: number, vy: number): number {
    return this.getElevationAt(vx, vy);
  }

  /** Smooth height at fractional tile coordinates. Entities, shadows, selection
   * rings and mouse picking all read this one surface. */
  public getElevationAt(tx: number, ty: number): number {
    return this.field ? this.field.at(tx, ty) : 0;
  }

  /**
   * Return the exact 4 world screen-space diamond corners [N, E, S, W] for tile (tx, ty),
   * lifted by smooth vertex elevations.
   */
  public getTileCornerScreenPoints(tx: number, ty: number): [Vec2, Vec2, Vec2, Vec2] {
    return [
      tileToScreen(tx, ty, this.getElevationAt(tx, ty)),
      tileToScreen(tx + 1, ty, this.getElevationAt(tx + 1, ty)),
      tileToScreen(tx + 1, ty + 1, this.getElevationAt(tx + 1, ty + 1)),
      tileToScreen(tx, ty + 1, this.getElevationAt(tx, ty + 1)),
    ];
  }

  /** World pixel bounds of the entire isometric map diamond (for camera clamping). */
  public getMapScreenBounds(): WorldRect {
    const W = Math.max(1, this.mapWidth);
    const H = Math.max(1, this.mapHeight);
    return {
      minX: -H * HALF_TILE_W,
      maxX: W * HALF_TILE_W,
      minY: -3 * ELEV_H,
      maxY: (W + H) * HALF_TILE_H + 36,
    };
  }

  public update(dt: number, viewport: WorldRect): void {
    if (!this.engine || !this.field || !this.wear) return;
    const pads = this.wear.update(this.engine, dt);
    if (pads) this.level(pads);

    const visible: TerrainChunk[] = [];
    const cached: TerrainChunk[] = [];
    const { tiles, mapWidth } = this.engine;
    this.frame++;
    const minX = viewport.minX - 96, maxX = viewport.maxX + 96;
    const minY = viewport.minY - 64, maxY = viewport.maxY + 64;
    let next: TerrainChunk | null = null, nearest = AHEAD;
    // Check the halo as well, before painting any patch. Otherwise an edge
    // changed while off screen could be stale for a frame when panning back.
    for (const c of this.chunks) {
      // Coming closer: repaint in full, one patch at a time.
      if (c.soft && !this.distant) c.dirty = true;
      const away = Math.max(minX - c.maxX, c.minX - maxX, minY - c.maxY, c.minY - maxY);
      if (away > 0) {
        if (c.mesh) {
          c.mesh.visible = false;
          if (c.grass) c.grass.visible = false;
          if (away > AHEAD) cached.push(c);
          else c.lastSeen = this.frame;
        }
        if ((!c.mesh || c.dirty) && away < nearest) { nearest = away; next = c; }
        continue;
      }
      visible.push(c);
      c.lastSeen = this.frame;
      for (let y = Math.max(0, c.tyStart-1); y <= Math.min(this.mapHeight-1, c.tyEnd); y++) {
        for (let x = Math.max(0, c.txStart-1); x <= Math.min(mapWidth-1, c.txEnd); x++) {
          const i = y * mapWidth + x;
          const code = TERRAIN_CODE[tiles[i].terrain];
          if (code !== this.cachedTerrainCodes[i]) {
            this.cachedTerrainCodes[i] = code;
            this.markTileDirty(x, y);
          }
        }
      }
    }
    const limit = Math.max(4, CACHE_SIZE - visible.length);
    if (cached.length > limit) {
      cached.sort((a,b) => b.lastSeen - a.lastSeen);
      for (let i = limit; i < cached.length; i++) this.release(cached[i]);
    }
    let syncBuilt = 0;
    for (const c of visible) {
      if (!c.mesh || c.dirty) {
        // Budget synchronous chunk builds per frame so minimap jumps / zoom-outs never freeze
        if (!c.mesh && syncBuilt < MAX_SYNC_CHUNKS_PER_FRAME) {
          this.buildChunk(c);
          syncBuilt++;
        } else if (nearest > 0) {
          nearest = 0;
          next = c;
        }
      }
      if (c.mesh) c.mesh.visible = true;
      if (c.grass) c.grass.visible = true;
    }
    // Stay ahead of the camera so scrolling never waits for paint.
    if (syncBuilt === 0 && (next || this.job)) {
      this.job ??= this.startJob(next!);
      const job = this.job, end = performance.now() + PAINT_MS;
      do { if (this.advance(job)) { this.job = null; break; } } while (performance.now() < end);
      if (!this.job && !visible.includes(job.chunk)) {
        if (job.chunk.mesh) job.chunk.mesh.visible = false;
        if (job.chunk.grass) job.chunk.grass.visible = false;
      }
    }
  }

  /** Buildings came or went: reshape the ground around them without repainting it. */
  private level(pads: Pad[]): void {
    const moved = this.field!.level(pads);
    if (!moved.length) return;
    this.landMap!.update();
    for (const c of this.chunks) {
      if (!c.mesh) continue;
      if (!moved.some(r => r.x0 < c.txEnd && r.x1 > c.txStart && r.y0 < c.tyEnd && r.y1 > c.tyStart)) continue;
      const g = c.mesh.geometry;
      this.shape(c, g.getBuffer('aPosition').data as Float32Array, g.getBuffer('aNormal').data as Float32Array);
      g.getBuffer('aPosition').update();
      g.getBuffer('aNormal').update();
      if (!c.grass) continue;
      const roots = c.grass.geometry.getBuffer('aPosition'), where = c.grass.geometry.getBuffer('aTile').data as Float32Array;
      const data = roots.data as Float32Array;
      for (let i = 0; i < data.length; i += 8) {
        const p = tileToScreen(where[i], where[i + 1], this.field!.at(where[i], where[i + 1]));
        for (let k = 0; k < 8; k += 2) { data[i + k] = p.x; data[i + k + 1] = p.y; }
      }
      roots.update();
    }
  }

  private shape(c: TerrainChunk, vertices: Float32Array, normals: Float32Array): void {
    const w = (c.txEnd - c.txStart) * STEPS, h = (c.tyEnd - c.tyStart) * STEPS;
    const n: [number, number, number] = [0, 0, 1];
    for (let j = 0, k = 0; j <= h; j++) for (let i = 0; i <= w; i++, k++) {
      const x = c.txStart + i / STEPS, y = c.tyStart + j / STEPS;
      const p = tileToScreen(x, y, this.field!.at(x, y));
      vertices[k * 2] = p.x;
      vertices[k * 2 + 1] = p.y;
      this.field!.normal(x, y, n);
      normals[k * 3] = n[0]; normals[k * 3 + 1] = n[1]; normals[k * 3 + 2] = n[2];
    }
  }

  private readonly tile = (x: number, y: number): TileData =>
    this.engine!.tiles[clamp(y, 0, this.mapHeight - 1) * this.mapWidth + clamp(x, 0, this.mapWidth - 1)];

  /** Inside the town the painted ground has its own weeds; wild growth starts where the streets end. */
  private readonly meadowTile = (x: number, y: number): TileData => {
    const t = this.tile(x, y), at = this.engine!.config.townOrigin;
    if (!at || !this.town.ready || (t.terrain !== 'grass' && t.terrain !== 'dirt')) return t;
    const px = x - at.x, py = y - at.y, n = TOWN_PLAN.size;
    if (px < 0 || py < 0 || px >= n || py >= n || TOWN_PLAN.wild(px, py)) return t;
    return PAVED;
  };

  private buildChunk(c: TerrainChunk): void {
    if (this.job?.chunk === c) this.job = null;
    const job = this.startJob(c);
    while (!this.advance(job));
  }

  private startJob(chunk: TerrainChunk): PaintJob {
    chunk.dirty = false;
    const w = (chunk.txEnd - chunk.txStart) * DENSITY + PAD * 2, h = (chunk.tyEnd - chunk.tyStart) * DENSITY + PAD * 2;
    return { chunk, pixels: new ImageData(w, h), color: null, row: 0, paint: null };
  }

  /** One small step of work. Returns true once the patch is on the map. */
  private advance(job: PaintJob): boolean {
    const { chunk: c, pixels } = job, { config, tiles } = this.engine!;
    const w = c.txEnd - c.txStart, h = c.tyEnd - c.tyStart;
    const planned = this.town.covers(c.txStart, c.tyStart, c.txEnd, c.tyEnd);
    if (planned) job.row = pixels.height;
    if (job.row < pixels.height) {
      setFields(this.town.ready && config.townOrigin ? this.town.fields : null);
      job.color ??= buildGroundColorGrid(c.txStart, c.tyStart, w, h, tiles, this.mapWidth, this.mapHeight, config.seed);
      paintGround(pixels.data, c.txStart, c.tyStart, w, h, tiles, this.mapWidth, this.mapHeight, config.seed, job.row, job.row + PAINT_ROWS, job.color);
      job.row += PAINT_ROWS;
      return false;
    }
    if (!job.paint) {
      job.paint = planned ? pixels.data : this.dress(c, pixels);
      this.town.overlay(job.paint, c.txStart, c.tyStart, w, h, planned);
      return false;
    }
    this.raise(c, job.paint, pixels.width, pixels.height);
    return true;
  }

  /** Stones and herbs are drawn with the canvas, which cannot carry the water
   * depth in its alpha, so that is set aside and put back. */
  private dress(c: TerrainChunk, pixels: ImageData): Uint8ClampedArray {
    const cw = pixels.width, ch = pixels.height, data = pixels.data;
    const canvas = (this.canvas ??= document.createElement('canvas'));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
    const depth = new Uint8Array(cw * ch);
    for (let i = 0; i < depth.length; i++) { depth[i] = data[i * 4 + 3]; data[i * 4 + 3] = 255; }
    ctx.putImageData(pixels, 0, 0);
    scatter(ctx, c.txStart, c.tyStart, c.txEnd - c.txStart, c.tyEnd - c.tyStart, this.engine!.config.seed, this.tile);
    const paint = ctx.getImageData(0, 0, cw, ch).data;
    for (let i = 0; i < depth.length; i++) paint[i * 4 + 3] = depth[i];
    return paint;
  }

  private raise(c: TerrainChunk, paint: Uint8ClampedArray, cw: number, ch: number): void {
    const { config } = this.engine!;
    const w = c.txEnd - c.txStart, h = c.tyEnd - c.tyStart;
    const mw = w * STEPS, mh = h * STEPS, count = (mw + 1) * (mh + 1);
    const vertices = new Float32Array(count * 2), normals = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2), where = new Float32Array(count * 2);
    const indices = new Uint32Array(mw * mh * 6);
    this.shape(c, vertices, normals);
    for (let j = 0, k = 0, o = 0; j <= mh; j++) for (let i = 0; i <= mw; i++, k++) {
      uvs[2 * k] = (PAD + i / STEPS * DENSITY) / cw;
      uvs[2 * k + 1] = (PAD + j / STEPS * DENSITY) / ch;
      where[2 * k] = c.txStart + i / STEPS;
      where[2 * k + 1] = c.tyStart + j / STEPS;
      if (i === mw || j === mh) continue;
      indices[o++] = k; indices[o++] = k + 1; indices[o++] = k + mw + 2;
      indices[o++] = k; indices[o++] = k + mw + 2; indices[o++] = k + mw + 1;
    }
    this.release(c);
    c.soft = this.distant;
    let pixels = new Uint8Array(paint.buffer, paint.byteOffset, paint.length), pw = cw, ph = ch;
    if (c.soft) {
      pw = cw >> 1; ph = ch >> 1;
      const half = new Uint8Array(pw * ph * 4), row = cw * 4;
      for (let j = 0, o = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
        const p = j * 2 * row + i * 8;
        for (let k = 0; k < 4; k++) half[o++] = (pixels[p + k] + pixels[p + 4 + k] + pixels[p + row + k] + pixels[p + row + 4 + k]) >> 2;
      }
      pixels = half;
    }
    const source = (c.paint = new BufferImageSource({
      resource: pixels, width: pw, height: ph, format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha', scaleMode: 'linear', addressMode: 'clamp-to-edge',
      autoGenerateMipmaps: true, mipmapFilter: 'linear',
    }));
    const land = this.landMap!, wear = this.wear!.source, noise = this.noise;
    c.mesh = new Mesh({
      geometry: new Geometry({
        attributes: { aPosition: vertices, aUV: uvs, aTile: where, aNormal: { buffer: normals, format: 'float32x3' } },
        indexBuffer: indices,
      }),
      shader: new Shader({
        glProgram: this.program,
        resources: {
          sky: this.sky.uniforms,
          patch: new UniformGroup({ uTexel: { value: new Float32Array([1 / cw, 1 / ch]), type: 'vec2<f32>' } }),
          uGround: source, uLand: land, uWear: wear, uNoise: noise,
        },
      }),
      state: this.state,
    });
    this.chunkContainer.addChild(c.mesh);
    if (this.grassDensity > 0 && !c.soft) {
      c.grass = this.meadow.build(c.txStart, c.tyStart, w, h, paint, cw, this.meadowTile, this.field!, config.seed, this.grassDensity,
        this.sky.uniforms, land, wear, noise);
      if (c.grass) this.meadowContainer.addChild(c.grass);
    }
  }

  /** Repaint visible patches, for example after the plant density changes. */
  public repaint(): void {
    for (const c of this.chunks) c.dirty = true;
  }

  public setGrassOpacity(v: number): void {
    this.meadow.opacity = v;
    this.meadowContainer.visible = v > 0.01;
  }

  private release(c: TerrainChunk): void {
    if (this.job?.chunk === c) this.job = null;
    for (const mesh of [c.mesh, c.grass]) {
      if (!mesh) continue;
      const { geometry, shader } = mesh;
      if (mesh === c.mesh && shader) shader.resources.uGround = Texture.WHITE.source;
      mesh.destroy();
      geometry.destroy(true);
      shader?.destroy();
    }
    c.paint?.destroy();
    c.mesh = c.grass = c.paint = null;
  }

  private clearChunks(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      this.release(this.chunks[i]);
    }
    this.chunks.length = 0;
    this.job = null;
  }

  public destroy(): void {
    this.clearChunks();
    this.wear?.destroy();
    this.landMap?.destroy();
    this.noise.destroy();
    this.meadow.destroy();
    this.container.destroy({ children: true });
    this.meadowContainer.destroy({ children: true });
    this.engine = null;
  }
}
