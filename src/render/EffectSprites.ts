import { Assets, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { Stamp } from './BattleEffects';

const SIDE = 160;
class Pool extends Container<Sprite> {
  used = 0;
  previous = 0;
  begin() { this.used = 0; }
  finish() {
    for (let i=this.used; i<this.previous; i++) this.children[i].visible = false;
    this.previous = this.used;
  }
}

// Three contiguous batches, each using one atlas and one blend mode. Reuse
// sprites across frames and cap the amount of overdraw in huge battles.
export class EffectSprites {
  readonly ground = new Pool();
  readonly air = new Pool();
  readonly light = new Pool();
  private readonly frames: Texture[] = [];
  /** Soft glows also throw real light on their surroundings. */
  onGlow: ((x: number, y: number, w: number, h: number, alpha: number, tint: number) => void) | null = null;

  async load() {
    const sheet = await Assets.load<Texture>('assets/effects/atmosphere.webp');
    for(let i=0; i<96; i++) {
      this.frames.push(new Texture({
        source: sheet.source,
        frame: new Rectangle(i%8*SIDE, (i>>3)*SIDE, SIDE, SIDE)
      }));
    }
  }

  begin() { this.ground.begin(); this.air.begin(); this.light.begin(); }
  finish() { this.ground.finish(); this.air.finish(); this.light.finish(); }
  destroy() { for(const f of this.frames) f.destroy(false); this.frames.length=0; }

  readonly draw: Stamp = (layer,frame,x,y,w,h,alpha,tint=0xffffff,angle=0,ax=.5,ay=.5) => {
    const pool = this[layer];
    if (layer === 'light' && frame === 80 && alpha > .05) this.onGlow?.(x, y, w, h, alpha, tint);
    if (alpha < .007 || pool.used >= (layer==='air'?1500:layer==='ground'?1200:600)) return;
    const tex = this.frames[frame];
    if (!tex) return;
    let sprite = pool.children[pool.used++];
    if (!sprite) {
      sprite = pool.addChild(new Sprite(tex));
      if (layer==='light') sprite.blendMode='add';
    }
    sprite.visible=true;
    sprite.texture=tex;
    sprite.anchor.set(ax,ay);
    sprite.position.set(x,y);
    sprite.scale.set(w/SIDE,h/SIDE);
    sprite.rotation=angle;
    sprite.alpha=Math.min(1,alpha);
    sprite.tint=tint;
  };
}
