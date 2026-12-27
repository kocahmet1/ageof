import { Container, Sprite, type TextureSource } from 'pixi.js';
import type { Sky } from './Sky';
import type { Art } from './TownArt';
import { TownFacade } from './TownFacade';

/** One model standing in the world: its strips, its shadow and its lit windows. */
export class TownPiece {
  readonly strips: Sprite[] = [];
  private readonly glows: Sprite[] = [];
  private facade: TownFacade | null = null;
  readonly shade: Sprite | null;
  private version = -1;
  private shown = false;

  constructor(
    readonly art: Art, private readonly scene: Container, private readonly shadows: Container,
    readonly tx: number, readonly ty: number, readonly x: number, readonly y: number,
    readonly scale = 1, private readonly bias = 0
  ) {
    const s = art.shade;
    if (s) {
      this.shade = new Sprite(s.texture);
      this.shade.position.set(x + s.x * scale, y + s.y * scale);
      this.shade.scale.set(s.scale * scale);
    } else this.shade = null;
  }

  private rebuild(): void {
    this.releaseFacade();
    const cuts = this.art.strips(), k = this.art.scale * this.scale;
    this.version = this.art.version;
    while (this.strips.length > cuts.length) this.strips.pop()!.destroy();
    cuts.forEach((c, i) => {
      const s = (this.strips[i] ??= new Sprite());
      s.texture = c.texture;
      s.scale.set(k);
      s.position.set(this.x + c.x * this.scale, this.y + this.art.top * this.scale);
      s.zIndex = this.tx + this.ty + c.depth * this.scale + this.bias;
      if (this.shown && !s.parent) this.scene.addChild(s);
    });
    for (const g of this.glows) g.destroy();
    this.glows.length = 0;
  }

  /** Ensures any visible piece swaps onto the latest Art textures before old ones are unloaded. */
  syncVersion(): void {
    if (this.shown && this.version !== this.art.version) this.rebuild();
  }

  show(on: boolean): void {
    if (on && this.version !== this.art.version) this.rebuild();
    if (on === this.shown) return;
    this.shown = on;
    if (on) {
      if (this.strips.length) this.scene.addChild(...this.strips);
      if (this.shade) this.shadows.addChild(this.shade);
    } else {
      this.releaseFacade();
      for (const s of this.strips) s.removeFromParent();
      for (const g of this.glows) g.removeFromParent();
      this.shade?.removeFromParent();
    }
  }

  get visible(): boolean { return this.shown; }

  /** Only the full-size building files have a whole texture to themselves.
   * Keep the batched sprites while streaming or looking at the town from afar. */
  finish(zoom: number, night: number, sky: Sky, noise: TextureSource): void {
    if (zoom > 1.35 && this.art.data.file && this.art.scale < 1) {
      if (!this.facade) {
        this.lights(0);
        this.facade = new TownFacade(this.art, this.scene, this.strips, sky, noise);
        for (const s of this.strips) s.visible = false;
      }
      this.facade.update(zoom, night, sky.hour, this.strips[0].tint);
    } else {
      this.releaseFacade();
      this.lights(night);
    }
  }

  private releaseFacade(): void {
    if (!this.facade) return;
    this.facade.destroy();
    this.facade = null;
    for (const s of this.strips) s.visible = true;
  }

  /** Lights behind the windows, 0 by day. */
  private lights(amount: number): void {
    if (amount < 0.03 || !this.shown) {
      for (const g of this.glows) g.visible = false;
      return;
    }
    if (!this.glows.length) {
      const t = this.art.glows(), g = this.art.data.glow;
      if (!t || !g) return;
      this.strips.forEach((s, i) => {
        const l = new Sprite(t[i]);
        l.blendMode = 'add';
        l.tint = 0xffc46a;
        l.scale.set(this.scale / g[5]);
        l.position.copyFrom(s.position);
        l.zIndex = s.zIndex + 0.001;
        this.glows.push(l);
        this.scene.addChild(l);
      });
    }
    for (const g of this.glows) { g.visible = true; g.alpha = Math.min(1, amount * 1.15); if (!g.parent) this.scene.addChild(g); }
  }

  tint(color: number): void { for (const s of this.strips) s.tint = color; }
  alpha(a: number): void { for (const s of this.strips) s.alpha = a; }

  destroy(): void {
    this.show(false);
    for (const s of this.strips) s.destroy();
    for (const g of this.glows) g.destroy();
    this.shade?.destroy();
    this.strips.length = this.glows.length = 0;
  }
}
