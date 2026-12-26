import { CanvasSource, Container, Sprite, Texture } from 'pixi.js';
import type { TileData } from '../core/types';
import { DENSITY, PAD, hash } from './GroundMaterial';
import { SUN_BEARING } from './HeightField';
import { HALF_TILE_H, HALF_TILE_W } from './IsoMath';

type Ctx = CanvasRenderingContext2D;
function stone(ctx:Ctx,x:number,y:number,r:number,shade:number) {
  ctx.fillStyle='rgba(34,30,18,.39)';
  ctx.beginPath();ctx.ellipse(x+.6*r,y+.25*r,1.29*r,.51*r,0,0,2*Math.PI);ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x-r,y);ctx.lineTo(x-r*.51,y-r*.79);
  ctx.lineTo(x+.46*r,y-r*.8);ctx.lineTo(x+r,y-r*.15);
  ctx.lineTo(x+.42*r,y+.31*r);ctx.lineTo(x-.31*r,y+.35*r);ctx.closePath();
  ctx.fillStyle=['#807253','#7e725e','#665f4b'][shade];ctx.fill();
  ctx.fillStyle=['#c4af83','#afa07d','#a69876'][shade];
  ctx.beginPath();ctx.moveTo(x-r,y);ctx.lineTo(x-r*.51,y-r*.79);
  ctx.lineTo(x+.46*r,y-r*.8);ctx.lineTo(x+.66*r,y-r*.33);
  ctx.lineTo(x-.21*r,y+.03*r);ctx.fill();
  ctx.fillStyle='#e3ce9c';ctx.fillRect(x-.53*r,y-.85*r,r*.72,.61);
}

// Small scattered herb patches. Each leaf uses a dark base and a single
// twisted plane facing the light. Bright flowers only occur within a cluster.
function herbs(ctx:Ctx,x:number,y:number,k:number,size:number,bloom:number) {
  ctx.fillStyle='rgba(28,36,13,.32)';
  ctx.beginPath();ctx.ellipse(x+size*2,y,5*size,1.73*size,0,0,Math.PI*2);ctx.fill();
  for(let i=0;i<12;i++){
    const lean=(hash(k,i,1)-.44)*11*size;
    const h=(2+hash(i,k,3)*6)*size;
    const ox=x+(hash(k,i,5)-.5)*4.6*size;
    const topX=ox+lean, topY=y-h+Math.abs(lean)*.31;
    ctx.fillStyle=['#364422','#556724','#5e762a','#787f2e'][i&3];
    ctx.beginPath();ctx.moveTo(ox-.86*size,y);ctx.lineTo(topX,topY);
    ctx.lineTo(ox+1.08*size,y);ctx.fill();
    ctx.fillStyle=i%3===0?'#d4bd5f':'#afbb50';
    ctx.beginPath();ctx.moveTo(ox,y-.45);ctx.lineTo(topX,topY);
    ctx.lineTo(ox-.69*size,y-h*.31);ctx.fill();
    if(bloom && i%4===0){
      ctx.fillStyle=bloom===1?'#fff4be':bloom===2?'#ffcf4a':'#d54822';
      ctx.fillRect(topX-size,topY-1.2*size,size*2.1,size*1.72);
      ctx.fillStyle=bloom===3?'#6b291a':'#ce8831';ctx.fillRect(topX-.25,topY,.99,.81);
    }
  }
}

export function scatter(ctx:Ctx, tx:number,ty:number, w:number,h:number, seed:number, tile:(x:number,y:number)=>TileData) {
  ctx.save();
  // Bake upright objects into the oblique map texture with the inverse basis.
  ctx.setTransform(.5,-.5,1,1,PAD,PAD);
  for(let j=-1;j<=h;j++)for(let i=-1;i<=w;i++){
    const x=i+tx,y=j+ty;
    const t=tile(x,y).terrain;
    if (
      t.endsWith('water') ||
      t === 'farm_soil' ||
      t === 'asphalt' ||
      t === 'parke_tasi' ||
      t === 'meydan_tasi' ||
      t === 'wheat_field' ||
      t === 'sunflower_field' ||
      t === 'plowed_field' ||
      t === 'concrete_yard' ||
      t === 'turf_pitch' ||
      t === 'rail_bed'
    ) continue;
    const id=hash(x,y,seed)*0x7fffffff|0;
    const vegetation=t.startsWith('grass')||t==='forest_floor';
    const a=(i+hash(x,y,id))*DENSITY, b=(j+hash(y,x,id+74))*DENSITY;
    const cx=a-b, cy=(a+b)/2;
    if (vegetation && hash(x,y,44) < .13) {
      const f=hash(x,y,id+213);
      const bloom=f>.9?3:f>.77?2:f>.6?1:0;
      for(let n=0;n<3+(id%6);n++) {
        const size=.45+hash(n,id,932)*.79;
        herbs(ctx,cx+(hash(n,id,65)-.5)*32,cy+(hash(id,n,293)-.5)*14,id+n,size,bloom);
      }
    } else if (t==='road' || hash(x,y,id+83)<(vegetation?.1:.42)) {
      for(let n=0;n<3+id%5;n++){
        const r=.55+hash(id,n,630)**2*3.3;
        stone(ctx,cx+(hash(id,n,817)-.5)*28, cy+(hash(n,id,491)-.5)*13,r,n%3);
      }
    }
  }
  ctx.restore();
}

/** Soft wind-scoured ground and worn stone around the base of the walls.
 * Shared locally between same-size buildings, independent of their sprite art. */
export class Courtyards {
  private textures = new Map<number,Texture>();
  get(size:number, grand:boolean, urban = false):Texture {
    const key = size+(grand?10:0)+(urban?100:0);
    let tex=this.textures.get(key);
    if(tex)return tex;
    const radius=48*size;
    const canvas=document.createElement('canvas');
    canvas.width=radius*4;canvas.height=radius*2;
    const ctx=canvas.getContext('2d')!;
    ctx.setTransform(1.5,0,0,1.5,canvas.width/2,canvas.height/2);
    const rand=(i:number,s:number)=>hash(i,key,s);

    if (urban) {
      // Contemporary Anatolian kilit taşı / concrete sidewalk courtyard apron
      const hw = radius * 0.84;
      const hh = hw * 0.5;
      // Soft feather beneath curb into surrounding grass
      ctx.save();
      ctx.scale(1, 0.5);
      const padG = ctx.createRadialGradient(0, 0, hw * 0.45, 0, 0, hw * 1.16);
      padG.addColorStop(0, 'rgba(130, 128, 122, 0.78)');
      padG.addColorStop(0.75, 'rgba(118, 116, 108, 0.46)');
      padG.addColorStop(1, 'rgba(102, 104, 92, 0)');
      ctx.fillStyle = padG;
      ctx.fillRect(-hw * 1.2, -hw * 1.2, hw * 2.4, hw * 2.4);
      ctx.restore();

      // Main isometric concrete sidewalk pad
      ctx.beginPath();
      ctx.moveTo(0, -hh);
      ctx.lineTo(hw, 0);
      ctx.lineTo(0, hh);
      ctx.lineTo(-hw, 0);
      ctx.closePath();
      ctx.fillStyle = grand ? '#c8c3b6' : '#b7b4ac';
      ctx.globalAlpha = 0.94;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#737470';
      ctx.stroke();

      // Subtle interlocking kilit taşı pavers along isometric grid lines
      ctx.save();
      ctx.clip();
      const step = 11;
      const tilePalette = grand
        ? ['#d3cec0', '#c7c1b3', '#bdb7a8', '#cfc8b8']
        : ['#c2bfb7', '#b5b2aa', '#aaa79f', '#c7b8ab'];
      for (let u = -18; u <= 18; u++) {
        for (let v = -18; v <= 18; v++) {
          const px = (u - v) * step;
          const py = (u + v) * step * 0.5;
          if (Math.abs(px) > hw + 14 || Math.abs(py) > hh + 8) continue;
          const n = ((u * 31 + v * 17) & 3);
          ctx.fillStyle = tilePalette[n];
          ctx.globalAlpha = 0.72;
          ctx.beginPath();
          ctx.moveTo(px, py - step * 0.45);
          ctx.lineTo(px + step * 0.9, py);
          ctx.lineTo(px, py + step * 0.45);
          ctx.lineTo(px - step * 0.9, py);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(72, 70, 66, 0.28)';
          ctx.lineWidth = 0.65;
          ctx.stroke();
        }
      }

      // Red-and-white / stone Anatolian curb accents along the outer diamond rim
      const curbSegs = Math.max(8, size * 5);
      const edges: Array<[number, number, number, number]> = [
        [-hw, 0, 0, hh],
        [0, hh, hw, 0],
        [hw, 0, 0, -hh],
        [0, -hh, -hw, 0],
      ];
      for (const [x0, y0, x1, y1] of edges) {
        for (let s = 0; s < curbSegs; s++) {
          const t0 = s / curbSegs;
          const t1 = (s + 0.88) / curbSegs;
          ctx.beginPath();
          ctx.moveTo(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0);
          ctx.lineTo(x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1);
          ctx.lineWidth = 2.4;
          ctx.globalAlpha = 0.82;
          ctx.strokeStyle = grand
            ? s % 2 === 0 ? '#e8e4da' : '#b8423a'
            : s % 2 === 0 ? '#dcdad2' : '#858580';
          ctx.stroke();
        }
      }

      // Fine concrete speckle & subtle joint wear
      for (let i = 0; i < size * 240; i++) {
        const a = rand(i, 41) * Math.PI * 2;
        const r = hw * Math.sqrt(rand(i, 67)) * 0.9;
        ctx.globalAlpha = 0.14 + rand(i, 19) * 0.16;
        ctx.fillStyle = i % 3 === 0 ? '#edeae2' : '#6b6a65';
        ctx.fillRect(r * Math.cos(a), r * 0.5 * Math.sin(a), 1.4, 0.9);
      }
      ctx.restore();

      tex = new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: 'linear' }) });
      this.textures.set(key, tex);
      return tex;
    }
    const earth=['#6f4829','#905934','#b9844a','#b6925f','#edd198','#8c7950'];
    const dust=(x:number,y:number,r:number,alpha:number)=>{
      ctx.save();ctx.translate(x,y);ctx.scale(1,.48);
      const g=ctx.createRadialGradient(0,0,0,0,0,r);
      g.addColorStop(0,'#d1a36d');g.addColorStop(.61,'#b38653');g.addColorStop(1,'rgba(158,126,70,0)');
      ctx.globalAlpha=alpha;ctx.fillStyle=g;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
    };
    dust(0,0,radius*.97,.63);
    for(let i=0;i<37;i++) {
      const d=rand(i,14)*Math.PI*2;
      const r = radius * (.47 + .41*rand(i,16));
      dust(Math.cos(d)*r,Math.sin(d)*r*.5,radius*(.09+.28*rand(i,12)),.26);
    }
    for(let i=0;i<size*950;i++){
      const angle=rand(i,31)*Math.PI*2, r=radius*Math.sqrt(rand(i,62));
      const x=r*Math.cos(angle),y=.5*r*Math.sin(angle);
      ctx.globalAlpha=(1-(r/radius)**4)*(.21+rand(i,23)*.56);
      ctx.fillStyle=earth[i%6];
      ctx.fillRect(x,y,.5+2.8*rand(i,63),.47+.95*rand(i,3));
    }
    ctx.globalAlpha=1;
    for(let i=0;i<26*size;i++){
      const angle=rand(i,972)*Math.PI*2, r=radius*(.64+.4*rand(i,47));
      const x=r*Math.cos(angle),y=.5*r*Math.sin(angle);
      if(i%7===0)herbs(ctx,x,y,key*74+i,.43+rand(i,72)*.68,0);
      else stone(ctx,x,y,.58+rand(i,6)**2*2.6,i%3);
    }
    if(grand){
      for(const side of [-1,1])for(let i=0;i<10;i++)for(let j=0;j<6;j++){
        if(rand(i+j*12,23)<i*.09)continue;
        const x=side*(radius*.31+i*6-(j-2)*5), y=radius*.257+i*3+(j-2)*2.5;
        ctx.globalAlpha=.87-i*.061;
        ctx.fillStyle='#6e5743';
        ctx.beginPath();ctx.moveTo(x-5.5,y);ctx.lineTo(x,y-2.75);ctx.lineTo(x+5.5,y);ctx.lineTo(x,y+2.75);ctx.fill();
        ctx.fillStyle=['#ba9d74','#b39a7a','#9e8566','#d0b587'][(rand(i,j)*4)|0];
        ctx.beginPath();ctx.moveTo(x-5,y-.6);ctx.lineTo(x,y-3.12);ctx.lineTo(x+5,y-.6);ctx.lineTo(x,y+1.9);ctx.fill();
      }
    }
    tex=new Texture({source:new CanvasSource({resource:canvas,scaleMode:'linear'})});
    this.textures.set(key,tex);
    return tex;
  }
  destroy() {
    for(const tex of this.textures.values())tex.destroy(true);
    this.textures.clear();
  }
}

/** Silhouettes of everything that stands, laid along the ground away from the
 * light. They are drawn solid into one mask, so a forest or a crowded street
 * casts a single even shade instead of stacking darker and darker. */
export class CastShadows extends Container<Sprite> {
  private used = 0;
  /** Shadow length per unit of height. Long at dawn, short at noon. */
  length = 0.8;
  private fall = fallLine();
  /** Call when a match with another sun begins. */
  turn(): void { this.fall = fallLine(); }

  /** `lift` is how far off the ground the body is, in pixels: its shadow falls that much further away. */
  project(body: Sprite, x: number, y: number, tree = false, building = false, built = 1, lift = 0) {
    let shadow = this.children[this.used++];
    if (!shadow) {
      shadow = new Sprite();
      shadow.tint = 0;
      this.addChild(shadow);
    }
    const { skew, reach: far } = this.fall, reach = far * this.length;
    shadow.visible = true;
    shadow.texture = body.texture;
    shadow.anchor.copyFrom(body.anchor);
    shadow.skew.x = skew;
    if (building) {
      shadow.position.set(x + body.width * .034, y + body.y * .46);
      shadow.alpha = .94 * Math.min(1, built * 2);
      shadow.scale.set(body.scale.x * .96, -body.scale.y * reach * 1.04 * built);
      return;
    }
    shadow.position.set(x + Math.sin(skew) * reach * lift, y + Math.cos(skew) * reach * lift);
    shadow.alpha = tree ? .74 : .86;
    shadow.scale.set(body.scale.x * (tree ? .9 : .98), -body.scale.y * reach * (tree ? .92 : 1));
  }

  finish() {
    for (let i = this.used; i < this.children.length; i++) {
      const shadow = this.children[i];
      if (!shadow.visible) break;
      shadow.visible = false;
      shadow.texture = Texture.EMPTY;
    }
    this.used = 0;
  }
}

// One pixel of height lands this far away on level ground, per unit of length.
const PER_HEIGHT = 1 / 58.8;
/** Where a body's shadow points on screen, for the light of this match. */
function fallLine(): { skew: number; reach: number } {
  const x = (SUN_BEARING[0] - SUN_BEARING[1]) * HALF_TILE_W * PER_HEIGHT, y = (SUN_BEARING[0] + SUN_BEARING[1]) * HALF_TILE_H * PER_HEIGHT;
  return { skew: Math.atan2(x, y), reach: Math.hypot(x, y) };
}

/** The outline a solid block sweeps over the ground, in tile space. */
export function sweptBlock(x: number, y: number, size: number, height: number, length: number): number[] {
  const inset = size > 1 ? .16 : .04, a = x + inset, b = y + inset, s = size - inset * 2;
  const d = height * PER_HEIGHT * length, dx = SUN_BEARING[0] * d, dy = SUN_BEARING[1] * d;
  return [a, b, a + s, b, a + s + dx, b + dy, a + s + dx, b + s + dy, a + dx, b + s + dy, a, b + s];
}
