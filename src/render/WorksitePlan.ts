import type { BuildingTypeId } from '../core/types';
import type { workshopAtlas } from './WorkshopAtlas';

export type Part = keyof typeof workshopAtlas;
export type Place = (front: boolean, part: Part, x: number, y: number, scale: number,
  alpha: number, angle?: number, tint?: number) => void;
export interface Site {
  type: BuildingTypeId;
  seed: number;
  size: number;
  width: number;
  height: number;
  bottom: number;
}

const clamp = (a: number) => Math.min(1,Math.max(0,a));
const smooth = (a: number) => (a=clamp(a),a*a*(3-2*a));
const noise = (seed: number) => {
  const a = Math.sin(seed*59.467)*19406.13;
  return a-Math.floor(a);
};

export function footprint(site: Site) {
  const wall = site.type==='stone_wall' || site.type==='palisade_wall' || site.type==='gate';
  const narrow = site.size===1 && !wall;
  const keep = site.type==='castle' || site.type==='wonder';
  const shed = site.type==='mining_camp'||site.type==='lumber_camp'||site.type==='archery_range';
  const minRadius = wall || site.size === 1 ? site.size * 27 : site.size * 39;
  const radius = Math.min(46 * site.size, Math.max(minRadius, site.width * 0.49));
  const count = Math.max(2,Math.round(radius/29));
  const scale = radius/count/28;
  // The near corner sits on the bottom of the sprite, not at the centre
  // of the buildable tiles. This also aligns the small towers and mills.
  const offset = site.bottom-radius*.5;
  const levels = wall ? 1 : Math.max(1,Math.min(narrow?5:4,Math.round(site.height*(shed?.26:.43)/(scale*28))));
  return {wall,narrow,keep,shed,radius,count,scale,offset,levels};
}

// Stagger courses along both faces and follow the front corner in projection.
// The texture remains at its finished scale from the first stone to the ridge.
export function courseLine(site: Site, p: number): number[] {
  const {height:h,width:w,seed,bottom}=site;
  const edges: number[] = [];
  const count = Math.ceil(w/8), step=(w+2)/count;
  const t=clamp((p-.185)/.773);
  const corner = Math.min(.48,h/w*.6);
  for (let i=0;i<count;i++) {
    const x=-w*.5-1+i*step;
    const drift = .044*Math.sin((i+.5)*.62+seed)+.042*(noise(seed*33+i)-.5);
    const slope = Math.abs(x+step*.5)*corner;
    const lift = h*t + h*drift*Math.sin(t*Math.PI) + slope*(1-t);
    const y=bottom-Math.floor(lift/3.6)*3.6-4*t;
    edges.push(x,y,x+step,y);
  }
  return edges;
}

export function rigging(site: Site, p: number, work: number) {
  const {width, height, size, seed}=site;
  if(size<3 || p<.12 || p>=.946) return;
  const alpha=smooth((p-.12)/.036)*smooth((.946-p)/.04);
  const x=-width*.413, y=site.bottom-width*.177;
  const a=Math.max(.86,Math.min(1.36,height/154));
  const phase=work*.243+noise(seed);
  const cycle=phase-Math.floor(phase);
  const raised=smooth((cycle-.048)/.388)-smooth((cycle-.57)/.35);
  const angle=.058*Math.sin(phase*11.9)+.018*Math.sin(phase*28);
  const length=(54-raised*(31+11*smooth((p-.24)*2.5)))*a;
  const tipX=x+31*a, tipY=y-64.5*a;
  return {x,y,a,alpha,tipX,tipY,angle,raised,
    loadX:tipX+Math.sin(angle)*length,loadY:tipY+Math.cos(angle)*length};
}

// Components fit a 28-pixel bay. Every stage follows actual build progress.
// work is accumulated only while builders are active, including on resumption.
export function assemble(site: Site, p: number, work: number, draw: Place) {
  const {scale:s,count:n,radius:r,offset:dy,levels,keep,shed,wall,narrow}=footprint(site);
  const {seed} = site;
  const bay = r/n;
  const life = (start:number,end:number,ramp=.025) =>
    smooth((p-start)/ramp)*smooth((end-p)/ramp);
  const lay = (front:boolean,part:Part,x:number,y:number,k:number,alpha:number,
    up=0,angle=0,tint=0xffffff) => {
    if(alpha>.004) draw(front,part,x,y-up,k,alpha,angle,tint);
  };

  for(let row=0;row<n;row++)for(let col=0;col<n;col++){
    const q=noise(seed+row*73+col);
    const x=(row-col)*bay,y=dy+(row+col+1-n)*bay*.5;
    const a=life(.021+(row+col)*.057/n+q*.038,.81+q*.105);
    lay(false,shed?'planks':'paver',x,y,s,a,2*(1-a),q>.5?Math.PI:0,q>.42?0xb4a181:0xa8937b);
  }

  // Clockwise contour. Draw near posts on their own layer, with the
  // interior timbers and rear walls occluded by the growing facade.
  for(const near of [false,true])for(let j=0;j<n;j++)for(const side of [-1,1]){
    const x=side*((near?r:0)+(near?-1:1)*(j+.5)*bay);
    const y=dy+(j+.5-(near?0:n))*bay*.5;
    const q=noise(seed+17*j+side*9+(near?55:0));
    const right = (side===1)!==near;
    const piece = (name:'course'|'frame'|'deck'|'rope'|'ladder'|'truss') =>
      (name+(right?'R':'L')) as Part;
    const stake = (.63+.37*smooth(p*40))*(1-smooth((p-.09-q*.058)*15));
    lay(near,piece('rope'),x,y,s,stake);
    const footing = life(.038+q*.082,near?.36+q*.14:.841+.031*q,.027);
    lay(near,piece('course'),x,y,s,footing,3*(1-footing));
    if (!near && !wall) {
      for(let i=0;i<levels;i++){
        const start=.12+.09*q+i*.31/levels;
        const a=life(start,.91-.023*i+.01*q,.037);
        lay(false,piece(keep?'course':'frame'),x,y,s,a,s*(7+i*28+10*(1-a)));
        if (keep) for(let k=1;k<3;k++)
          lay(false,piece('course'),x,y,s,a,s*(7+i*28+9.15*k+10*(1-a)));
      }
      const rafters=life(.438+.111*q,.771+.034*q,.044);
      if(!keep&&!narrow&&j>0) lay(false,piece('truss'),x,y,s,rafters,s*(7+28*levels));
    }
    if(near){
      const outerX=x+side*3*s, outerY=y+1.5*s;
      // Leave an entrance and vary which bays carry the upper galleries.
      const entrance=j===n-1 && side===1 && !narrow;
      const first=life(.12+q*.086,.436+.058*q,.045);
      if(!entrance&&!wall)lay(true,piece('frame'),x,y,s,first,7*s,0,0xbca485);
      for(let level=0;level<levels;level++){
        const ladderBay=side===1 && j===Math.floor((n-1)*.5);
        const skip=(j===0 && side===-1) || (q<.28+level*.085 && !ladderBay);
        if (entrance || (n>=3 && skip)) continue;
        const k=level/levels;
        const from=.216+.079*q+.255*k;
        const end=.972-.049*q-.107*k;
        const a=life(from,end,.042);
        const lift=level*23*s;
        lay(true,piece('deck'),outerX,outerY,s,a,lift+(1-a)*6*s);
      }
      if (levels>=2 && j===Math.floor((n-1)*.5) && side===1 && !entrance){
        const a=life(.38,.815,.036);
        lay(true,piece('ladder'),outerX+9*s,outerY+5*s,s,a,0,(1-a)*.21);
      }
    }
  }

  if(!wall){
    const k=Math.min(1.1,s*.99);
    lay(true,'logsR',r*.66,dy+r*.22,k,life(.002,.68,.059));
    if(!narrow) {
      lay(true,'boards',r*.39,dy+r*.386,k,life(.016,.81,.042));
      lay(true,'pile',-r*.565,dy+r*.309,k,life(.004,.584,.045));
      lay(true,'cart',-r*.28,dy+r*.474,k,life(.089,.914,.05));
      lay(true,'cask',r*.155,dy+r*.532,k,life(.045,.975,.033));
    }
  }
  const rig=rigging(site,p,work);
  if(rig){
    const {x,y,a,alpha,loadX,loadY,angle,raised}=rig;
    lay(true,'derrick',x,y,a,alpha);
    lay(true,'drum',x-6*a,y-11*a,a,alpha,0,raised*6.4);
    lay(true,'sling',loadX,loadY,a,alpha,0,angle);
  }
}
