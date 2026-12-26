import { describe, it, expect } from 'vitest';
import { burn, chimney, dustWave, impact, muzzle, type Stamp } from '../src/render/BattleEffects';
import { fracture, fall } from '../src/render/Fracture';

describe('Building destruction', () => {
  it('partitions the whole facade and keeps every triangle inside the source', () => {
    for (const [w,h] of [[55,65],[266,260],[150,218]]) {
      const pieces = fracture(w,h,.8,15,31);
      expect(pieces.length).toBeGreaterThan(9);
      expect(pieces.length).toBeLessThanOrEqual(49);
      let total = 0;
      for (const {points} of pieces) {
        expect(points.length).toBeGreaterThanOrEqual(3);
        for (let i=0;i<points.length;i++) {
          const p=points[i], q=points[(i+1)%points.length];
          expect(Math.min(p.x,p.y,1-p.x,1-p.y)).toBeGreaterThanOrEqual(-1e-8);
          total += (p.x*q.y-p.y*q.x)*.5;
        }
      }
      expect(total).toBeCloseTo(1,7);
    }
  });

  it('staggered pieces accelerate, land and clear before the dust settles', () => {
    const pieces = fracture(260,260,.8,40,72);
    const halfway = pieces.map(p=>fall(p,.4).y);
    expect(Math.min(...halfway)).toBe(0);
    expect(Math.max(...halfway)).toBeGreaterThan(1);
    for (const p of pieces) {
      expect(fall(p,0)).toMatchObject({y:0,alpha:1,shade:0});
      expect(fall(p,p.delay+p.travel*.5).y).toBeCloseTo(p.drop*.25,6);
      expect(fall(p,p.delay+p.travel).y).toBeCloseTo(p.drop,6);
      expect(fall(p,2.6).alpha).toBe(0);
    }
  });
});

describe('Siege effects on the game clock', () => {
  function sample(time: number) {
    const stamps: Parameters<Stamp>[]=[];
    const draw: Stamp = (...p) => { stamps.push(p); };
    burn(draw,120,260,236,220,time,121,.89);
    chimney(draw,52,184,time,15,true);
    muzzle(draw,0,0,.3,time,1,false,14);
    muzzle(draw,0,0,-2,time,.7,true,1);
    impact(draw,200,210,time,1.5);
    dustWave(draw,100,120,91,time/2.3,13);
    return stamps;
  }

  it('uses finite atlas coordinates and repeats the exact same frame when paused', () => {
    expect(sample(.572)).toEqual(sample(.572));
    for(let i=0;i<=90;i++){
      const stamps=sample(i/32);
      expect(stamps.every(([,frame,x,y,w,h,a])=>
        Number.isInteger(frame)&&frame>=0&&frame<96&&Number.isFinite(x+y+w+h+a)
        && w>0&&h>0&&a>=0&&a<=1)).toBe(true);
    }
  });

  it('separates the flash from the longer, directional smoke plume', () => {
    function shot(t: number, angle: number) {
      const stamps: Parameters<Stamp>[]=[];
      muzzle((...p)=>stamps.push(p),0,0,angle,t,1,false,82);
      return stamps;
    }
    expect(shot(0,0).some(s=>s[1]===83)).toBe(true);
    expect(shot(.4,0).every(s=>s[1]<48)).toBe(true);
    expect(shot(.4,0)[0][2]).toBeGreaterThan(30);
    expect(shot(.4,Math.PI)[0][2]).toBeLessThan(-30);
    expect(shot(2.26,0)).toHaveLength(0);
  });

  it('keeps existing soot aloft while the flames die down', () => {
    const frames = (cooling: number, burningFor=4) => {
      const layers: number[]=[];
      burn((_,frame)=>layers.push(frame),0,0,255,260,4,33,.88,cooling,burningFor);
      return layers;
    };
    expect(frames(0,0)).toEqual([]);
    expect(frames(0).some(i=>i>=48&&i<80)).toBe(true);
    expect(frames(.77).length).toBeGreaterThan(0);
    expect(frames(.77).every(i=>i<48)).toBe(true);
    expect(frames(3)).toEqual([]);
  });

  it('distinguishes an ordinary rock strike from hot ordnance', () => {
    const frames: number[]=[];
    impact((_,frame)=>frames.push(frame),10,10,.11,1.15,true);
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every(f=>f<48)).toBe(true);
    impact((_,frame)=>frames.push(frame),10,10,.11,1.45);
    expect(frames.some(f=>f>=48)).toBe(true);
  });
});
