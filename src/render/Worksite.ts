import { Assets, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { assemble, courseLine, footprint, rigging, type Part, type Place, type Site } from './WorksitePlan';
import { workshopAtlas } from './WorkshopAtlas';

export class Workshop {
  private frames = new Map<Part, Texture>();

  async load() {
    const sheet = await Assets.load<Texture>('assets/architecture/workshop.webp');
    for(const key of Object.keys(workshopAtlas) as Part[]) {
      const [x,y,w,h,ax,ay]=workshopAtlas[key];
      this.frames.set(key,new Texture({source:sheet.source,frame:new Rectangle(x,y,w,h),
        defaultAnchor:{x:ax/w,y:ay/h}}));
    }
  }

  get(key:Part) { return this.frames.get(key)!; }
  destroy() {
    for(const f of this.frames.values()) f.destroy(false);
    this.frames.clear();
  }
}

// Only unfinished buildings need extra layers. The permanent silhouette
// occludes the rear framing, with the near galleries outside its stencil.
export class Worksite {
  private readonly shade = new Container<Sprite>();
  private readonly rear = new Container<Sprite>();
  private readonly front = new Container<Sprite>();
  private readonly clip = new Graphics();
  private readonly detail = new Graphics();
  private count = [0,0,0];
  private lastCourse = -1;
  private lastTime = -1;
  private tick = -1;
  private clock = 0;
  private height = 0;
  private modernMode = false;

  constructor(private workshop: Workshop, private body: Sprite) {
    const parent=body.parent!;
    parent.addChildAt(this.shade,parent.getChildIndex(body));
    parent.addChildAt(this.rear,parent.getChildIndex(body));
    parent.addChildAt(this.front,parent.getChildIndex(body)+1);
    parent.addChildAt(this.detail,parent.getChildIndex(this.front)+1);
    parent.addChild(this.clip);
    body.mask = this.clip;
  }

  private readonly place: Place = (front,key,x,y,scale,opacity,rotation=0,tint=0xffffff) => {
    const group=front?this.front:this.rear;
    const frame=this.workshop.get(key);
    const index=this.count[front?1:0]++;
    const s=group.children[index] ?? group.addChild(new Sprite(frame));
    s.visible=true;
    s.texture=frame;
    s.anchor.copyFrom(frame.defaultAnchor!);
    s.position.set(x,y);
    s.scale.set(scale/3);
    s.alpha=opacity;
    if (this.modernMode) {
      // Shift warm medieval oak scaffolding into galvanized steel gray for modern Türkiye builds
      const r = Math.min(255, Math.round(((tint >> 16) & 255) * 0.72));
      const g = Math.min(255, Math.round(((tint >> 8) & 255) * 0.77));
      const b = Math.min(255, Math.round((tint & 255) * 0.84));
      s.tint = (r << 16) | (g << 8) | b;
    } else {
      s.tint=tint;
    }
    s.rotation=rotation;
    this.height=Math.max(this.height,s.anchor.y*s.height-y);
    // Only members that sit on the ground cast an individual contact shadow.
    if(key==='derrick' || key==='cart' || key==='cask' || key==='pile' ||
        key.startsWith('logs') || key.startsWith('rope') || key==='boards') {
      const i=this.count[2]++;
      const shadow=this.shade.children[i] ?? this.shade.addChild(new Sprite(frame));
      shadow.visible=true;
      shadow.texture=frame;
      shadow.anchor.copyFrom(s.anchor);
      shadow.position.set(x+2,y+1);
      shadow.tint=0x1f180e;
      shadow.alpha=opacity*.49;
      shadow.skew.x=1.14;
      shadow.scale.set(scale/3,-scale*.72/3);
    }
  };

  update(site:Site,p:number,time:number,crew:number,team:number,modern=false):number {
    this.modernMode = modern;
    const dt=Math.min(.15,Math.max(0,time-this.lastTime));
    if(this.lastTime>=0 && crew) this.clock+=dt*(1+Math.min(crew-1,4)*.09);
    this.lastTime=time;
    const tick=Math.floor(this.clock*24);
    const course=Math.floor(p*440)+(p>.185?1:0);
    if(course===this.lastCourse && this.tick===tick) return this.height;
    this.tick=tick;
    if(course!==this.lastCourse) {
      this.lastCourse=course;
      this.clip.clear();
      if(p>.185) {
        const edge=courseLine(site,p);
        const x=site.width*.5+2;
        if(p>=.958) this.clip.rect(-x,site.bottom-site.height-1,2*x,site.height+3).fill(0xffffff);
        else this.clip.poly([...edge,x,site.bottom+2,-x,site.bottom+2]).fill(0xffffff);
      }
    }
    const {radius,offset,scale} = footprint(site);
    this.count.fill(0);
    this.height=Math.max(12,radius*.5-offset,site.height*Math.max(0,(p-.185)/.773)-site.bottom);
    assemble(site,p,this.clock,this.place);
    for (const [i,group] of [this.rear,this.front,this.shade].entries()) {
      for(let k=this.count[i]; k<group.children.length; k++) group.children[k].visible=false;
    }
    const g=this.detail.clear();
    const rig=rigging(site,p,this.clock);
    if (rig) {
      const {alpha,a,x,y,tipX,tipY,loadX,loadY}=rig;
      g.moveTo(tipX,tipY).lineTo(loadX,loadY)
        .moveTo(x-6*a,y-11*a).lineTo(x-a,y-63*a)
        .stroke({width:1.12*a,color:modern?0x3a434d:0x342010,alpha});
      g.moveTo(tipX-.44,tipY).lineTo(loadX-.44,loadY)
        .stroke({width:.57*a,color:modern?0xd4dde6:0xffdf9e,alpha});
    }
    if (p<.986) {
      const x=radius*.88, y=offset+radius*.072, z=y-25*scale;
      g.moveTo(x,y).lineTo(x,z).stroke({width:2.25*scale,color:modern?0x66707a:0x452718});
      g.moveTo(x-.55,y).lineTo(x-.55,z).stroke({width:.7*scale,color:modern?0xdce4ec:0xeeb571});
      const wave=1.35*Math.sin(time*4+site.seed);
      g.poly([x,z,x+9,z+wave,x+15,z+2+wave,x+12,z+5,x+15,z+8+wave,x,z+7])
        .fill(team).stroke({width:.8,color:modern?0x2b323a:0x3d2919});
      g.moveTo(x+1,z+1).lineTo(x+11,z+1.9+wave).stroke({width:.85,color:modern?0xffffff:0xf2d784});
    }
    return this.height;
  }

  destroy() {
    this.body.mask=null;
    this.shade.destroy({children:true});
    this.rear.destroy({children:true});
    this.front.destroy({children:true});
    this.detail.destroy();
    this.clip.destroy();
  }
}
