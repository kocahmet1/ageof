import { CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { WorldRect } from './TerrainRenderer';
import { hash } from './GroundMaterial';

// World-space drifting cumulus shadows. Bake the penumbra once and translate
// a sparse lattice instead of filtering the entire framebuffer every frame.
function cloud(salt:number): Texture {
  const canvas=document.createElement('canvas');
  canvas.width=512;
  canvas.height=288;
  const ctx=canvas.getContext('2d')!;
  ctx.translate(256,144);
  ctx.scale(1,.53);
  const rand=(i:number)=>hash(i,173,salt);
  for(let i=0;i<47;i++){
    const t=rand(i)*Math.PI*2;
    const d=rand(i+71)*146;
    const x=d*Math.cos(t),y=d*Math.sin(t)*.74;
    const r=Math.min(248-d,40+rand(i+242)*111);
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,'rgba(17,38,60,.38)');
    g.addColorStop(.52,'rgba(20,38,69,.21)');
    g.addColorStop(1,'rgba(26,47,83,0)');
    ctx.fillStyle=g;
    ctx.fillRect(x-r,y-r,r*2,r*2);
  }
  return new Texture({source:new CanvasSource({resource:canvas})});
}

export class Sunlight {
  readonly layer=new Container();
  readonly ground=new Container();
  private readonly shade = new Container<Sprite>();
  private readonly wings = new Graphics();
  private readonly shadows = new Graphics();
  private readonly clouds: Texture[]=[];
  private readonly reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  constructor() {
    this.layer.addChild(this.shade,this.wings);
    this.ground.addChild(this.shadows);
  }

  update(time:number,view:WorldRect,seed:number,sky:{night:number;weather:{cloud:number;wind:number}}) {
    if(!this.clouds.length) this.clouds.push(cloud(22), cloud(81), cloud(124));
    const t=this.reduced ? 0 : time;
    // An overcast sky has no separate shadows, and moonlight throws faint ones.
    const density=(1-.6*sky.night)*(.75+.9*sky.weather.cloud)*(1-Math.max(0,sky.weather.cloud-.62)*2.2);
    const x0=t*12, y0=t*2;
    let n=0;
    for(let j=Math.floor((view.minY-y0-425)/635);j<=Math.ceil((view.maxY-y0+425)/635);j++){
      for(let i=Math.floor((view.minX-x0-675)/1080);i<=Math.ceil((view.maxX-x0+675)/1080);i++){
        const x=i*1080+x0+(hash(i,j,seed)-.5)*370;
        const y=j*635+y0+(hash(i,j,seed+31)-.5)*270;
        if(x+666<view.minX || x-666>view.maxX || y+405<view.minY || y-405>view.maxY)continue;
        let sp=this.shade.children[n++];
        if(!sp){
          sp=new Sprite();
          this.shade.addChild(sp);
          sp.anchor.set(.5);
        }
        sp.texture=this.clouds[Math.floor(hash(i,j,seed+18)*3)];
        sp.visible=true;
        sp.alpha=(.2+hash(j,i,42)*.11)*density;
        sp.position.set(x,y);
        sp.rotation=(hash(i,j,22)-.5)*.49;
        sp.scale.set(1.78+.79*hash(j,i,333));
      }
    }
    for(let i=n;i<this.shade.children.length;i++) this.shade.children[i].visible=false;
    this.wings.clear();
    this.shadows.clear();
    if(this.reduced || sky.night>.5)return;
    // Small flocks alternate between active flight and gliding. The outer
    // primaries trail the shoulder stroke and the shadows track altitude.
    const bank=t*.59;
    for(let j=Math.floor(view.minY/880)-1;j<=Math.ceil(view.maxY/880);j++){
      const baseX=t*85+hash(j,33,seed)*1650;
      const i0=Math.floor((view.minX-baseX-160)/2850);
      for(let i=i0;i<=i0+3;i++){
        const leadX=baseX+i*2850;
        if(leadX<view.minX-45 || leadX>view.maxX+140)continue;
        const leadY=(j+.44)*880+Math.sin(bank*.47+j)*124;
        for(let k=0;k<4;k++){
          const x=leadX-k*31+6*Math.sin(bank+k);
          const y=leadY+(k%2?1:-1)*k*11+5*Math.cos(bank+k*3);
          if(y<view.minY-160 || y>view.maxY+15)continue;
          const phase=t*15+k*11;
          const beat=.52+.48*Math.sin(bank*1.8+k);
          const flap=Math.sin(phase)*beat, tip=Math.sin(phase-.66)*beat;
          const h=99+16*Math.cos(bank+k);
          // Seen from above and a little behind: a slim body, a fanned tail and
          // two long wings that arch at the wrist and trail at the tip.
          const g=1.62,sx=x+h*.52,sy=y+h*1.19;
          this.shadows.ellipse(sx,sy,3.5*g,1.3*g).ellipse(sx-1.5*g,sy,1.7*g,4.6*g).fill({color:0x15222c,alpha:.15});
          for(const sign of [-1,1]){
            const wrist=y+g*(sign*4.1-flap*2.6),end=y+g*(sign*9.2-tip*5.2);
            this.wings.moveTo(x+2.1*g,y)
              .quadraticCurveTo(x+3.1*g,(y+wrist)/2-.6*g,x+2.3*g,wrist)
              .quadraticCurveTo(x+.6*g,(wrist+end)/2,x-3.4*g,end)
              .quadraticCurveTo(x-2.4*g,(wrist+end)/2+.4*g,x-1.7*g,wrist)
              .quadraticCurveTo(x-1.9*g,(y+wrist)/2,x-2.3*g,y).closePath()
              .fill({color:sign<0?0x57544c:0x34332f,alpha:.96});
            this.wings.moveTo(x+2.2*g,(y+wrist)/2).lineTo(x+2.1*g,wrist).lineTo(x-1.2*g,(wrist+end)/2)
              .stroke({color:0xf3dfb8,width:.5*g,alpha:sign<0?.42:.16});
          }
          this.wings.poly([x-2.5*g,y-.7*g,x-5.7*g,y-1.7*g,x-5.1*g,y,x-5.7*g,y+1.7*g,x-2.5*g,y+.7*g]).fill(0x2f2e2a);
          this.wings.ellipse(x,y,3.7*g,1.15*g).fill(0x3d3b35).circle(x+3.7*g,y-.1*g,1.05*g).fill(0x4a473f);
        }
      }
    }
  }
  destroy(){
    this.layer.destroy({children:true});
    this.ground.destroy({children:true});
    for(const t of this.clouds)t.destroy(true);
  }
}
