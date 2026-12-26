// The camera's film. The world is drawn once, lit by a small map of lamplight
// over the color of the sky, then finished with glow, weather and grading.
import {
  CanvasSource, Container, Geometry, GlProgram, Graphics, Mesh, RenderTexture, Shader, Sprite, State, Texture, UniformGroup,
  type Renderer, type TextureSource,
} from 'pixi.js';
import type { Tier } from './GraphicsSettings';
import { BLUR_FRAG, BRIGHT_FRAG, FINISH_FRAG, QUAD_VERT, SHADOW_FRAG } from './Shaders';
import type { Sky } from './Sky';
import type { WorldRect } from './TerrainRenderer';

type Quad = Mesh<Geometry, Shader>;
const MAX_LAMPS = 260;

function glowTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 16; i++) {
    const r = i / 16;
    g.addColorStop(r, `rgba(255,255,255,${(1 - r * r) ** 2 / (1 + 5 * r * r)})`);
  }
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return new Texture({ source: new CanvasSource({ resource: canvas }) });
}

export class Lighting {
  /** Holds the silhouettes that fall on the ground. Rendered apart, blended once. */
  readonly shadowWorld = new Container();
  /** Solid bodies of buildings, swept along the light. */
  readonly volumes = new Graphics();
  /** Placed in the world between the ground and the figures. */
  readonly shadowOverlay: Quad;

  private readonly shadowRoot = new Container();
  private readonly lampRoot = new Container();
  private readonly lampWorld = new Container<Sprite>();
  private readonly glow = glowTexture();
  private lamps = 0;

  private readonly stage = new Container();
  private readonly quad: Geometry;
  private readonly finishQuad: Quad;
  private readonly brightQuad: Quad;
  private readonly blurQuad: Quad;
  private readonly blurRoot = new Container();
  private readonly brightRoot = new Container();

  private scene: RenderTexture | null = null;
  private light: RenderTexture | null = null;
  private mask: RenderTexture | null = null;
  private bloomA: RenderTexture | null = null;
  private bloomB: RenderTexture | null = null;

  private readonly finish = new UniformGroup({
    uSize: { value: new Float32Array(2), type: 'vec2<f32>' },
    uCamera: { value: new Float32Array(2), type: 'vec2<f32>' },
    uZoom: { value: 1, type: 'f32' },
    uTime: { value: 0, type: 'f32' },
    uGlow: { value: 0.5, type: 'f32' },
    uNight: { value: 0, type: 'f32' },
    uGolden: { value: 0, type: 'f32' },
    uRain: { value: 0, type: 'f32' },
    uWind: { value: 0, type: 'f32' },
    uFlash: { value: 0, type: 'f32' },
    uVignette: { value: 0.27, type: 'f32' },
    uRich: { value: 1, type: 'f32' },
  });
  private readonly bright = new UniformGroup({
    uTexel: { value: new Float32Array(2), type: 'vec2<f32>' },
    uFloor: { value: 0.8, type: 'f32' },
  });
  private readonly blur = new UniformGroup({ uStep: { value: new Float32Array(2), type: 'vec2<f32>' } });
  private readonly shadow = new UniformGroup({
    uTexel: { value: new Float32Array(2), type: 'vec2<f32>' },
    uInk: { value: new Float32Array(4), type: 'vec4<f32>' },
    uSoft: { value: 1, type: 'f32' },
  });

  constructor(private readonly renderer: Renderer, noise: TextureSource) {
    const blank = Texture.WHITE.source;
    const square = () => new Geometry({
      attributes: { aPosition: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), aUV: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]) },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    this.quad = square();
    const pass = (name: string, fragment: string, resources: Record<string, unknown>, blend = false): Quad => {
      const state = State.for2d();
      state.blend = blend;
      return new Mesh({
        geometry: this.quad,
        shader: new Shader({ glProgram: GlProgram.from({ vertex: QUAD_VERT, fragment, name }), resources }),
        state,
      });
    };
    this.finishQuad = pass('finish', FINISH_FRAG, { finish: this.finish, uScene: blank, uLight: blank, uBloom: blank, uNoise: noise });
    this.brightQuad = pass('bright', BRIGHT_FRAG, { bright: this.bright, uScene: blank, uLight: blank });
    this.blurQuad = pass('blur', BLUR_FRAG, { blur: this.blur, uScene: blank });
    this.shadowOverlay = pass('shadow', SHADOW_FRAG, { shadow: this.shadow, uMask: blank }, true);
    this.stage.addChild(this.finishQuad);
    this.brightRoot.addChild(this.brightQuad);
    this.blurRoot.addChild(this.blurQuad);
    this.shadowRoot.addChild(this.shadowWorld);
    this.shadowWorld.addChild(this.volumes);
    this.lampRoot.addChild(this.lampWorld);
  }

  resize(width: number, height: number, resolution: number, tier: Tier): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const res = Math.max(0.5, resolution);
    const old = [this.scene, this.light, this.mask, this.bloomA, this.bloomB];
    const make = (scale: number) => RenderTexture.create({ width: w, height: h, resolution: scale, antialias: false, scaleMode: 'linear' });
    this.scene = make(res);
    this.light = make(0.25);
    this.mask = make(res * tier.shadow);
    this.bloomA = tier.bloom ? make(0.25) : null;
    this.bloomB = tier.bloom ? make(0.25) : null;
    for (const q of [this.finishQuad, this.brightQuad, this.blurQuad]) q.scale.set(w, h);
    this.finish.uniforms.uSize.set([w, h]);
    this.bright.uniforms.uTexel.set([1.1 / w, 1.1 / h]);
    this.shadow.uniforms.uTexel.set([1 / w, 1 / h]);
    // Always fall back to Texture.WHITE (valid 1x1 buffer) rather than Texture.EMPTY (null resource)
    const set = (q: Quad, o: Record<string, RenderTexture | null>) => {
      for (const [k, t] of Object.entries(o)) q.shader!.resources[k] = (t ?? Texture.WHITE).source;
    };
    set(this.finishQuad, { uScene: this.scene, uLight: this.light, uBloom: this.bloomA });
    set(this.brightQuad, { uScene: this.scene, uLight: this.light });
    set(this.shadowOverlay, { uMask: this.mask });
    set(this.blurQuad, { uScene: null });
    for (const t of old) t?.destroy(true);
  }

  begin(): void {
    this.lamps = 0;
    this.volumes.clear();
  }

  /** A pool of light, in world pixels. `strength` 1 roughly doubles the daylight. */
  lamp(x: number, y: number, rx: number, ry: number, color: number, strength: number): void {
    if (strength < 0.01 || this.lamps >= MAX_LAMPS) return;
    let s = this.lampWorld.children[this.lamps++];
    if (!s) {
      s = new Sprite(this.glow);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      this.lampWorld.addChild(s);
    }
    s.visible = true;
    s.position.set(x, y);
    s.scale.set(rx / 64, ry / 64);
    s.tint = color;
    s.alpha = Math.min(1, strength);
  }

  render(world: Container, root: Container, sky: Sky, view: WorldRect, tier: Tier, camera: { x: number; y: number; zoom: number }): void {
    const { renderer } = this;
    if (!this.scene || !this.light || !this.mask) return;
    for (let i = this.lamps; i < this.lampWorld.children.length; i++) this.lampWorld.children[i].visible = false;

    // Shadows first: the ground reads them while the world is drawn.
    for (const c of [this.shadowWorld, this.lampWorld]) {
      c.position.copyFrom(world.position);
      c.scale.copyFrom(world.scale);
    }
    renderer.render({ container: this.shadowRoot, target: this.mask, clear: true, clearColor: [0, 0, 0, 0] });
    this.shadow.uniforms.uInk.set(sky.shadowInk);
    this.shadow.uniforms.uSoft = Math.max(1, camera.zoom * (1 + 0.6 * sky.shadowLength));
    this.shadowOverlay.position.set(-world.position.x / world.scale.x, -world.position.y / world.scale.y);
    this.shadowOverlay.scale.set((view.maxX - view.minX), (view.maxY - view.minY));

    renderer.render({ container: root, target: this.scene, clear: true, clearColor: [0.035, 0.052, 0.07, 1] });

    const a = sky.ambient;
    renderer.render({ container: this.lampRoot, target: this.light, clear: true, clearColor: [a[0] / 2, a[1] / 2, a[2] / 2, 1] });

    if (tier.bloom && this.bloomA && this.bloomB) {
      this.bright.uniforms.uFloor = 0.82 - 0.24 * sky.night;
      renderer.render({ container: this.brightRoot, target: this.bloomA, clear: true, clearColor: [0, 0, 0, 1] });
      const w = this.finish.uniforms.uSize[0], h = this.finish.uniforms.uSize[1];
      for (let i = 0; i < tier.bloom; i++) {
        const reach = 4 * (1 + i * 1.6);
        this.smear(this.bloomA, this.bloomB, reach / w, 0);
        this.smear(this.bloomB, this.bloomA, 0, reach / h);
      }
    }
    const u = this.finish.uniforms;
    u.uCamera.set([camera.x, camera.y]);
    u.uZoom = camera.zoom;
    u.uTime = sky.time;
    u.uGlow = tier.bloom ? 0.4 + 0.34 * sky.night + 0.16 * sky.golden : 0;
    u.uNight = sky.night;
    u.uGolden = sky.golden;
    u.uRain = sky.weather.rain;
    u.uWind = sky.weather.wind;
    u.uFlash = sky.flash;
    renderer.render({ container: this.stage, clear: true });
  }

  private smear(from: RenderTexture, to: RenderTexture, x: number, y: number): void {
    this.blurQuad.shader!.resources.uScene = from.source;
    this.blur.uniforms.uStep.set([x, y]);
    this.renderer.render({ container: this.blurRoot, target: to, clear: true, clearColor: [0, 0, 0, 1] });
  }

  destroy(): void {
    for (const t of [this.scene, this.light, this.mask, this.bloomA, this.bloomB]) t?.destroy(true);
    this.shadowRoot.destroy({ children: true });
    this.lampRoot.destroy({ children: true });
    this.stage.destroy({ children: true });
    this.brightRoot.destroy({ children: true });
    this.blurRoot.destroy({ children: true });
    this.glow.destroy(true);
  }
}
