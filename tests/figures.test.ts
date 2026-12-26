import { describe, it, expect } from 'vitest';
import { Model, gold, iron } from '../src/render/Model';
import { figure } from '../src/render/Figure';
import { engine, actionAt } from '../src/render/Engines';
import { flightAt } from '../src/render/Flight';
import { tileToScreen } from '../src/render/IsoMath';
import type { ActorPose } from '../src/render/ActorPose';

const base:ActorPose={type:'bombard_cannon',state:'attack',facing:0,team:0x2b6cb0,phase:.38,variant:0,job:null,cargo:null};
function paint(p:ActorPose,siege:boolean) {
  const m=new Model(240,220,156,2,p.facing);
  if(siege)engine(m,p);else figure(m,p);
  const pixels=m.finish();
  let n=0,x=999,y=999,r=0,b=0;
  for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]){
    const px=i/4%240,py=Math.floor(i/960);
    x=Math.min(x,px);y=Math.min(y,py);r=Math.max(r,px);b=Math.max(b,py);
    n++;
  }
  return {n,x,y,r,b};
}

describe('articulated model rasterization',()=>{
  it('keeps the front surface independent of draw order',()=>{
    function sample(reverse:boolean){
      const model=new Model(80,80,40,2,Math.PI/4);
      for(const d of reverse?[-1,1]:[1,-1])model.orb([d*4,0,d*2],2.6,2.6,2.6,d>0?gold:iron);
      return model.finish().slice(4*(40*80+40),4*(40*80+41));
    }
    const first=sample(true);
    expect(first[3]).toBe(255);
    expect(first).toEqual(sample(false));
  });
  it('renders moving crews and infantry from all sides with clear margins',()=>{
    for(const type of ['bombard_cannon','pikeman','champion','villager','longbowman','hand_cannoneer'] as const){
      for(const facing of [-.78,0,1.57,3.13]){
        const r=paint({...base,type,facing,job:type==='villager'?'wood':null},type==='bombard_cannon');
        expect(r.n).toBeGreaterThan(400);
        expect(Math.min(r.x,r.y,239-r.r,219-r.b)).toBeGreaterThan(0);
      }
    }
  });
  it('recoils after firing then returns to battery and has a separate loading stroke',()=>{
    expect(actionAt({...base,phase:.34}).kick).toBe(0);
    expect(actionAt({...base,phase:.401}).kick).toBe(1);
    expect(actionAt({...base,phase:.78})).toMatchObject({kick:0,reload:1});
    expect(actionAt({...base,state:'idle'}).kick).toBe(0);
    expect(paint({...base,phase:.401},true)).not.toEqual(paint({...base,phase:.2},true));
  });
  it('launches at muzzle height and touches down at the simulation target',()=>{
    const p={type:'cannonball' as const,startX:0,startY:0,targetX:10,targetY:0,totalDist:10,
      speed:7,progress:0,arcHeight:1.4};
    const a=flightAt(p,1,false);
    expect(tileToScreen(a.x,a.y,0).x).toBeCloseTo(34*Math.SQRT1_2);
    expect(a.height).toBeCloseTo(21.67);
    const mid={...p,progress:.5};
    expect(flightAt(mid,0,false).x).toBeLessThan(flightAt(mid,.5,false).x);
    expect(flightAt({...p,progress:1},1,false)).toEqual({x:10,y:0,height:0,arc:0});
  });
});
