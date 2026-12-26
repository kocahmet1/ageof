import { Assets, CanvasSource, Container, Sprite, Texture } from 'pixi.js';
import type { BuildingEntity, ResourceNodeEntity } from '../core/types';
import { hash } from './GroundMaterial';

function rotorTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=384;
  const c=canvas.getContext('2d')!;
  c.translate(192,192);
  const line=(x:number,y:number,u:number,v:number,w:number,ink:string)=>{
    c.lineWidth=w;c.strokeStyle=ink;
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
  };
  for(let i=0;i<4;i++){
    c.rotate(Math.PI/2);
    const g=c.createLinearGradient(0,0,34,0);
    g.addColorStop(0,'#ad8650');g.addColorStop(.23,'#fae4ae');
    g.addColorStop(.58,'#fff4ca');g.addColorStop(1,'#c4a36c');
    c.fillStyle=g;c.strokeStyle='#674326';c.lineWidth=2;
    c.beginPath();c.moveTo(2,-56);c.lineTo(23,-56);
    c.quadraticCurveTo(24,-110,33,-171);c.lineTo(2,-174);c.closePath();c.fill();c.stroke();
    for(let k=0;k<8;k++){
      const v=-57-16*k;
      line(-5,v,26+1.43*k,v+2,2.7,'#7e5128a9');
      line(2,v-2,22+1.43*k,v,1.55,'#fff2d4cc');
    }
    line(9,-58,10,-172,1.7,'#8b6b4688');
    line(1,-22,29,-157,1.8,'#79512b');
    line(0,0,0,-180,10,'#412414');
    line(-1,0,-1,-180,6,'#865224');
    line(-3,0,-3,-180,2,'#dfbb7d');
  }
  for(const [r,ink] of [[19,'#331c11'],[15,'#a47239'],[10,'#53301a'],[6,'#e8bf73']] as const){
    c.fillStyle=ink;c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.fill();
  }
  return new Texture({source:new CanvasSource({resource:canvas})});
}

export class VillageArt {
  private readonly trees:Texture[]=[];
  private readonly towers:Texture[]=[];
  private readonly rotors=new WeakMap<Sprite,Container>();
  private blade?:Texture;

  async load() {
    await Promise.all(['woodland','tower'].flatMap((name,i)=>
      Array.from({length:i===0?6:2},async (_,k)=>{
        const url=(i===0?'assets/countryside/':'assets/architecture/')+name+k+'.webp';
        try {
          (i===0?this.trees:this.towers)[k]=await Assets.load<Texture>(url);
        } catch {
          // The original local sprites remain usable if an asset is missing.
        }
      })
    ));
  }

  tree(r:ResourceNodeEntity):Texture|undefined {
    const k=hash(r.tileX,r.tileY,r.id*11);
    switch(r.type) {
      case 'tree_oak': return this.trees[k<.46?0:k<.69?1:2];
      case 'tree_pine': return this.trees[k<.56?3:4];
      case 'tree_palm': return this.trees[5];
    }
  }

  mill(eastern:boolean) { return this.towers[eastern?1:0]; }

  animate(b:BuildingEntity,body:Sprite,eastern:boolean,t:number) {
    const parent=body.parent;
    if(!parent || !body.visible || !b.constructed)return;
    if(b.type==='mill' && this.mill(eastern)){
      let hub=this.rotors.get(body);
      if(!hub){
        hub=new Container();
        const rotor=new Sprite(this.blade??=rotorTexture());
        const shade=new Sprite(this.blade);
        shade.tint=0x27170d;shade.alpha=.33;
        shade.position.set(6,8);
        shade.anchor.set(.5);rotor.anchor.set(.5);
        hub.addChild(shade,rotor);
        parent.addChildAt(hub,parent.getChildIndex(body)+1);
        this.rotors.set(body,hub);
      }
      const h=body.height;
      hub.position.set((eastern?-.018:.004)*h,body.y+((eastern?.453:.443)-body.anchor.y)*h);
      hub.scale.set(h*.83/384,h*.74/384);
      hub.skew.x=-.09;
      const theta=t*.74+.14*Math.sin(.74*t+b.id)+b.id;
      for (const sp of hub.children)sp.rotation=theta;
    }
  }

  destroy(){
    this.blade?.destroy(true);
  }
}
