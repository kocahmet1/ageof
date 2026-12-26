import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/sim/GameEngine';
import type { MatchConfig, TileData, Vec2 } from '../src/core/types';
import { DENSITY, PAD, paintGround } from '../src/render/GroundMaterial';
import { poseAt, type Motion } from '../src/render/ActorPose';
import { Pathfinder } from '../src/sim/Pathfinding';
import { formationTargets } from '../src/sim/Formation';

const config: MatchConfig = {
  seed:1337, mapType:'arabia', mapSize:'tiny', victoryMode:'standard',
  startingResources:'standard', maxPop:200, playerCiv:'britons', playerColor:0,
  aiCiv:'saracens', aiColor:1, aiDifficulty:'moderate'
};

describe('terrain sampling', () => {
  it('samples identical overlapping pixels across patch boundaries on slopes and mixed shorelines', () => {
    const tiles = Array.from({length:48},(_,i):TileData => ({
      terrain: (['grass','sand','shallow_water','dirt'] as const)[i%4],
      elevation:(i*3)%4, variant:0
    }));
    const size = 3*DENSITY + PAD*2;
    const draw = (x:number,y:number) => {
      const data = new Uint8ClampedArray(size*size*4);
      paintGround(data,x,y,3,3,tiles,8,6,config.seed);
      return data;
    };
    const left=draw(0,0), right=draw(3,0), below=draw(0,3);
    for (let y=0;y<size;y++){
      const end=(y+1)*size*4;
      expect(left.slice(end-8*PAD,end)).toEqual(right.slice(y*size*4,y*size*4+8*PAD));
    }
    expect(left.slice(-8*PAD*size)).toEqual(below.slice(0,8*PAD*size));
  });
});

describe('movement in formation', () => {
  it('keeps units in lateral order independent of drag direction and moves ranks away from obstacles',()=>{
    const engine=new GameEngine(config);
    const group=[...engine.units.values()].filter(u=>u.ownerId===0);
    const shape=group.map((u,i)=>({...u,x:8,y:9.5+i}));
    function arrange(units:typeof group) {
      const targets=formationTargets(units,18,11,'line',30,30,(x,y)=>Math.floor(y)!==10);
      return units.map((u,i)=>({id:u.id,...targets[i]}));
    }
    const a=arrange(shape.slice()), b=arrange(shape.slice().reverse());
    expect(a).toEqual(b);
    expect(a.every(t=>Math.floor(t.y)!==10)).toBe(true);
    expect(new Set(a.map(t=>[t.x,t.y].join('/'))).size).toBe(group.length);
    expect(a.map(t=>t.id)).toEqual(shape.map(t=>t.id));
  });

  it('keeps swept corners clear around a wall, including a fractional goal',()=>{
    const grid=new Pathfinder(20,20);
    grid.setRectBlocked(8,6,4,1);
    let here: Vec2={x:2.7,y:7.1};
    const path=grid.findPath(here.x,here.y,12.05,8.8,{clearance:.30});
    expect(path.length).toBeGreaterThan(1);
    for(const next of path){
      for(let i=0;i<=100;i++) {
        const t=i/100;
        expect(grid.canStand(here.x*(1-t)+next.x*t,here.y*(1-t)+next.y*t,.30)).toBe(true);
      }
      here=next;
    }
    expect(here.x).toBeGreaterThan(12.3);
    expect(here.y).toBeCloseTo(8.8);
  });

  it('paces a mixed formation and drops the speed limit when a rider is sent alone',()=>{
    const game=new GameEngine(config);
    const units=[...game.units.values()].filter(u=>u.ownerId===0);
    const rider=units.find(u=>u.type==='scout_cavalry')!;
    const command={type:'move' as const,playerId:0,x:33,y:33,unitIds:units.map(u=>u.id)};
    expect(game.issueCommand(command)).toBe(true);
    const pace=game.getResolvedUnitStats(0,'villager').speed;
    expect(rider.order.formationSpeed).toBeCloseTo(pace);
    const saved=GameEngine.deserialize(game.serialize());
    expect(saved.units.get(rider.id)?.order.formationSpeed).toBeCloseTo(pace);
    for(let i=0;i<15;i++){
      game.step();
      expect(Math.hypot(rider.vx,rider.vy)).toBeLessThanOrEqual(pace+1e-6);
    }
    game.issueCommand({...command,unitIds:[rider.id]});
    expect(rider.order.formationSpeed).toBeUndefined();
  });
});

describe('articulated animation', () => {
  function actor() {
    const game = new GameEngine(config);
    const unit = [...game.units.values()].find(u => u.ownerId===0 && u.type==='villager')!;
    unit.facing = 0;
    const motion: Motion = {
      x:unit.x, y:unit.y, time:0, facing:0, stride:0, state:'idle', start:0
    };
    const pose = (dx:number, alpha:number) =>
      poseAt(unit,game,motion,unit.x+dx,unit.y,alpha,false,0x2288ff,1);
    return { game, unit, motion, pose };
  }

  it('advances a planted foot by distance independent of display frame rate', () => {
    const a=actor(), b=actor();
    for(const {unit} of [a,b]){
      unit.animState='walk';
      unit.vx=.9;
    }
    for(let i=1;i<8;i++) a.pose(.132*i/8,i/8);
    const final=a.pose(.132,1);
    expect(final.phase).toBeCloseTo(.25);
    expect(final).toEqual(b.pose(.132,1));
    expect(a.pose(.132,1)).toEqual(final);
    a.unit.vx=0;
    expect(a.pose(.132,1).state).toBe('idle');
  });

  it('turns over the nearest angle and avoids running through a teleport', () => {
    const {unit,pose,motion}=actor();
    unit.animState='walk';
    unit.vx=-.8;
    unit.facing=-Math.PI+.12;
    motion.facing=Math.PI-.12;
    pose(0,.5);
    expect(motion.facing).toBeGreaterThan(Math.PI-.12);
    unit.facing=.49;
    const p=pose(5,.75);
    expect(p.phase).toBe(0);
    expect(motion.facing).toBe(unit.facing);
  });

  it('aligns tools and weapons with the simulation and shows cargo on the trip home',()=>{
    const {unit,game,pose}=actor();
    unit.order={type:'gather',resourceFallbackType:'wood'};
    unit.animState='gather';
    unit.gatherTimer=0;
    expect(pose(0,0)).toMatchObject({job:'wood', phase:.5});
    unit.gatherTimer=.7;
    expect(pose(0,0).phase).toBe(.5);
    unit.carryType='wood';
    unit.carryAmount=8;
    unit.animState='walk';
    unit.vx=.8;
    expect(pose(0,.1).cargo).toBe('wood');
    unit.animState='attack';
    unit.attackCooldown=game.getResolvedUnitStats(unit.ownerId,unit.type).reloadTime;
    const release=pose(0,0);
    expect(release.cargo).toBeNull();
    expect(release.phase).toBeCloseTo(.36,1);
  });
});
