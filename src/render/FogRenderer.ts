// Fog of war as weather. Unexplored land lies under slow night cloud, land out
// of sight under a cool veil, and both edges drift and curl instead of
// following the tile grid. The simulation's three states stay exact.
import { BufferImageSource, Container, Geometry, GlProgram, Mesh, Shader, State, UniformGroup, type TextureSource } from 'pixi.js';
import type { IGameEngine } from '../core/contracts';
import { HALF_TILE_H, HALF_TILE_W, screenToTile, tileToScreen } from './IsoMath';
import { FOG_FRAG, QUAD_VERT } from './Shaders';
import type { Sky } from './Sky';

const SUB_RES = 1; // 1 sample per tile (4x smaller/faster on 320x320; shader curls & filters smoothly)
const EDGE = 3; // tiles sampled past the border, for hills that rise above it
const BEYOND = 34; // tiles of cloud drawn past the border
const EASE_PER_SECOND = 5.5;
const SETTLE_UPLOAD_INTERVAL = 1 / 20; // Cap fog GPU uploads to 20 Hz instead of 60 Hz

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class FogRenderer {
  public readonly container = new Container();

  private readonly look = new UniformGroup({
    uSpan: { value: new Float32Array(4), type: 'vec4<f32>' },
    uSeenSpan: { value: new Float32Array(4), type: 'vec4<f32>' },
    uMap: { value: new Float32Array(2), type: 'vec2<f32>' },
    uTime: { value: 0, type: 'f32' },
    uMist: { value: 0, type: 'f32' },
    uMistColor: { value: new Float32Array(3), type: 'vec3<f32>' },
  });
  private readonly program = GlProgram.from({ vertex: QUAD_VERT, fragment: FOG_FRAG, name: 'fog' });
  private mesh: Mesh<Geometry, Shader> | null = null;
  private source: BufferImageSource | null = null;
  private data: Uint8Array = new Uint8Array(0);

  private engine: IGameEngine | null = null;
  private getElevation: ((tx: number, ty: number) => number) | null = null;
  private w = 0;
  private h = 0;

  // Fog sample -> tile underneath it on screen, so hills never misalign.
  private lookup: Int32Array = new Int32Array(0);
  private raw: Uint8Array = new Uint8Array(0);
  private blurTemp: Float32Array = new Float32Array(0);
  private hidden: Float32Array = new Float32Array(0);
  private veiled: Float32Array = new Float32Array(0);
  private hiddenNow: Float32Array = new Float32Array(0);
  private veiledNow: Float32Array = new Float32Array(0);
  private easing = false;
  private settleAccum = 0;
  private lastFogVersion = -1;
  private lastPlayerId = -1;

  constructor(private readonly noise: TextureSource) {
    this.container.label = 'fogLayer';
  }

  public attachEngine(engine: IGameEngine, getElevation?: (tx: number, ty: number) => number): void {
    this.engine = engine;
    this.getElevation = getElevation ?? null;
    this.lastFogVersion = -1;
    this.lastPlayerId = -1;
    this.rebuild();
    this.sample();
    this.settle(1);
  }

  /** Force a full refresh on the next frame. */
  public invalidate(): void {
    this.lastFogVersion = -1;
  }

  /** Sample only when the simulation's visibility changed, then ease toward it. */
  public update(dt: number, sky: Sky): void {
    const engine = this.engine;
    if (!engine || !this.source) return;
    const u = this.look.uniforms;
    u.uTime = sky.time;
    u.uMist = sky.weather.mist;
    u.uMistColor.set(sky.mistColor);
    const player = engine.humanPlayerId, version = engine.getFogVersion(player);
    if (version !== this.lastFogVersion || player !== this.lastPlayerId) {
      this.lastFogVersion = version;
      this.lastPlayerId = player;
      this.sample();
      this.settleAccum = SETTLE_UPLOAD_INTERVAL;
    }
    if (this.easing) {
      this.settleAccum += dt;
      if (this.settleAccum >= SETTLE_UPLOAD_INTERVAL) {
        const stepDt = this.settleAccum;
        this.settleAccum = 0;
        this.settle(1 - Math.exp(-stepDt * EASE_PER_SECOND));
      }
    }
  }

  private sample(): void {
    const { engine, lookup, raw, blurTemp, w, h } = this;
    if (!engine) return;
    const grid = engine.getFogGrid(engine.humanPlayerId);
    for (let i = 0; i < raw.length; i++) raw[i] = grid[lookup[i]];
    // Flat zero-allocation 5-tap binomial blur in each direction (no per-sample closures!)
    const soften = (out: Float32Array, threshold: number) => {
      const w1 = w - 1;
      const h1 = h - 1;
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const v0 = raw[row + (x > 1 ? x - 2 : 0)] < threshold ? 1 : 0;
          const v1 = raw[row + (x > 0 ? x - 1 : 0)] < threshold ? 1 : 0;
          const v2 = raw[row + x] < threshold ? 1 : 0;
          const v3 = raw[row + (x < w1 ? x + 1 : w1)] < threshold ? 1 : 0;
          const v4 = raw[row + (x + 2 <= w1 ? x + 2 : w1)] < threshold ? 1 : 0;
          blurTemp[row + x] = (v0 + v4 + 4 * (v1 + v3) + 6 * v2) * 0.0625;
        }
      }
      for (let y = 0; y < h; y++) {
        const r0 = (y > 1 ? y - 2 : 0) * w;
        const r1 = (y > 0 ? y - 1 : 0) * w;
        const r2 = y * w;
        const r3 = (y < h1 ? y + 1 : h1) * w;
        const r4 = (y + 2 <= h1 ? y + 2 : h1) * w;
        for (let x = 0; x < w; x++) {
          out[r2 + x] =
            (blurTemp[r0 + x] + blurTemp[r4 + x] + 4 * (blurTemp[r1 + x] + blurTemp[r3 + x]) + 6 * blurTemp[r2 + x]) *
            0.0625;
        }
      }
    };
    soften(this.hidden, 1); // v === 0
    soften(this.veiled, 2); // v < 2
    this.easing = true;
  }

  private settle(k: number): void {
    const { hidden, veiled, hiddenNow, veiledNow, data } = this;
    let moving = false;
    for (let i = 0; i < hidden.length; i++) {
      const a = hidden[i] - hiddenNow[i], b = veiled[i] - veiledNow[i];
      if (a > 0.004 || a < -0.004 || b > 0.004 || b < -0.004) moving = true;
      hiddenNow[i] += a * k;
      veiledNow[i] += b * k;
      data[i * 4] = hiddenNow[i] * 255;
      data[i * 4 + 1] = veiledNow[i] * 255;
    }
    this.easing = moving && k < 1;
    this.source!.update();
  }

  private rebuild(): void {
    this.dispose();
    const { mapWidth: W, mapHeight: H } = this.engine!;
    const w = (this.w = (W + EDGE * 2) * SUB_RES), h = (this.h = (H + EDGE * 2) * SUB_RES);
    const n = w * h;
    this.lookup = new Int32Array(n);
    this.raw = new Uint8Array(n);
    this.blurTemp = new Float32Array(n);
    this.hidden = new Float32Array(n);
    this.veiled = new Float32Array(n);
    this.hiddenNow = new Float32Array(n).fill(1);
    this.veiledNow = new Float32Array(n).fill(1);
    this.data = new Uint8Array(n * 4).fill(255);
    const elevation = this.getElevation;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / SUB_RES - EDGE, v = (j + 0.5) / SUB_RES - EDGE;
      const at = elevation ? screenToTile((u - v) * HALF_TILE_W, (u + v) * HALF_TILE_H, elevation) : { x: u, y: v };
      this.lookup[j * w + i] = clamp(Math.floor(at.y), 0, H - 1) * W + clamp(Math.floor(at.x), 0, W - 1);
    }
    this.source = new BufferImageSource({
      resource: this.data, width: w, height: h, format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha', scaleMode: 'linear', addressMode: 'clamp-to-edge',
    });
    const corners = [[-BEYOND, -BEYOND], [W + BEYOND, -BEYOND], [W + BEYOND, H + BEYOND], [-BEYOND, H + BEYOND]];
    const geometry = new Geometry({
      attributes: {
        aPosition: new Float32Array(corners.flatMap(([x, y]) => { const p = tileToScreen(x, y); return [p.x, p.y]; })),
        aUV: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const u = this.look.uniforms;
    u.uSpan.set([W + BEYOND * 2, H + BEYOND * 2, -BEYOND, -BEYOND]);
    u.uSeenSpan.set([1 / (W + EDGE * 2), 1 / (H + EDGE * 2), EDGE / (W + EDGE * 2), EDGE / (H + EDGE * 2)]);
    u.uMap.set([W, H]);
    this.mesh = new Mesh({
      geometry,
      shader: new Shader({ glProgram: this.program, resources: { look: this.look, uSeen: this.source, uNoise: this.noise } }),
      state: State.for2d(),
    });
    this.container.addChild(this.mesh);
  }

  private dispose(): void {
    if (this.mesh) {
      const { geometry, shader } = this.mesh;
      this.mesh.destroy();
      geometry.destroy(true);
      shader?.destroy();
    }
    this.source?.destroy();
    this.mesh = null;
    this.source = null;
  }

  public destroy(): void {
    this.dispose();
    this.container.destroy({ children: true });
    this.engine = null;
    this.getElevation = null;
  }
}
