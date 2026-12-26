import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/sim/GameEngine';
import { formationTargets } from '../src/sim/Formation';
import { advanceMomentum, braced, charging, resolveImpact } from '../src/sim/Momentum';
import type { MatchConfig } from '../src/core/types';
import { SIM_DT } from '../src/core/types';

const config:MatchConfig={
  seed:173, mapType:'arabia', mapSize:'tiny', victoryMode:'standard',
  startingResources:'standard', maxPop:200, playerCiv:'britons', playerColor:0,
  aiCiv:'saracens', aiColor:1, aiDifficulty:'moderate'
};

describe('drawn ranks',()=>{
  it('screens archers even with reversed heading and a blocked slot',()=>{
    const game=new GameEngine(config);
    const men=[...game.units.values()].slice(0,6).map((u,i)=>({...u,type:i<3?'archer' as const:'pikeman' as const}));
    for (const facing of [0,Math.PI]){
      const open=(x:number,y:number)=>Math.hypot(x-30.525,y-30)>.3;
      const goals=formationTargets(men,30,30,'line',60,60,open,{facing,span:2.1});
      expect(goals.every(g=>open(g.x,g.y))).toBe(true);
      const depth=goals.map(g=>g.x*Math.cos(facing));
      expect(Math.min(...depth.slice(0,3))).toBeGreaterThan(Math.max(...depth.slice(3)));
      expect(men[0].type).toBe('pikeman');
      expect(new Set(goals.map(p=>p.x+' '+p.y)).size).toBe(men.length);
    }
  });
  it('passes facing to the actual movement order, survives a save and turns on arrival',()=>{
    const game=new GameEngine(config);
    const v=[...game.units.values()].find(u=>u.type==='villager')!;
    let x=5,y=5;
    for(;x<game.mapWidth-5;x++)if(game.isTilePassable(x,y) && game.isTilePassable(x+1,y))break;
    v.x=x+.5; v.y=y+.5;
    const cmd={type:'move' as const,unitIds:[v.id],playerId:v.ownerId,x:x+1.5,y:v.y};
    expect(game.issueCommand({...cmd,front:{span:-1,facing:NaN}})).toBe(false);
    expect(game.issueCommand({...cmd,front:{span:2,facing:1.52}})).toBe(true);
    const resumed=GameEngine.deserialize(game.serialize());
    for(let i=0;i<35;i++)resumed.step();
    const u=resumed.units.get(v.id)!;
    expect(u.order.type).toBe('idle');
    expect(u.facing).toBeCloseTo(1.52,2);
  });
});

describe('lance and pike',()=>{
  it('requires forward travel, loses momentum on a turn and preserves readiness in saves',()=>{
    const e=new GameEngine(config);
    const rider=e.spawnUnit(0,'knight',4,4)!;
    rider.order={type:'attack_unit',targetEntityId:20};
    rider.vx=1.5;rider.vy=0;rider.attackCooldown=0;
    rider.prevX=rider.x;rider.prevY=rider.y;
    for(let i=0;i<38;i++)advanceMomentum(rider,SIM_DT);
    expect(charging(rider)).toBe(false);
    for(let i=0;i<36;i++) {
      rider.prevX=rider.x;
      rider.x+=rider.vx*SIM_DT;
      advanceMomentum(rider,SIM_DT);
    }
    expect(charging(rider)).toBe(true);
    expect(charging(GameEngine.deserialize(e.serialize()).units.get(rider.id)!)).toBe(true);
    rider.vx=0; rider.vy=1.5;
    advanceMomentum(rider,SIM_DT);
    expect(charging(rider)).toBe(false);
  });

  it('rewards approaching the flank, while planted pikes counter a frontal charge',()=>{
    const e=new GameEngine(config);
    const knight=e.spawnUnit(0,'knight',20,20)!;
    const pike=e.spawnUnit(1,'pikeman',21,20)!;
    knight.chargeRun=2.25; knight.facing=knight.chargeBearing=0;
    pike.stance='stand_ground'; pike.facing=Math.PI;
    for(let i=0;i<14;i++)advanceMomentum(pike,SIM_DT);
    expect(braced(pike)).toBe(true);
    expect(resolveImpact(knight,pike,10)).toEqual({kind:'brace',damage:5,recoil:8});
    pike.facing=0;
    expect(resolveImpact(knight,pike,10)).toEqual({kind:'charge',damage:19,recoil:0});
    pike.vx=.6;
    advanceMomentum(pike,SIM_DT);
    expect(braced(pike)).toBe(false);
  });

  it.each(['pikeman','man_at_arms'] as const)('resolves one impact against %s in a live encounter',(type)=>{
    const e=new GameEngine(config);
    let x=5,y=9;
    for(;x<e.mapWidth-10;x++)if(Array.from({length:8},(_,j)=>e.isTilePassable(x+j,y)).every(Boolean))break;
    const rider=e.spawnUnit(0,'knight',x+.5,y+.5)!;
    const enemy=e.spawnUnit(1,type,x+6.5,y+.5)!;
    enemy.stance=type==='pikeman'?'stand_ground':'no_attack';
    enemy.facing=Math.PI;
    rider.stance='aggressive';
    expect(e.issueCommand({type:'attack',targetId:enemy.id,unitIds:[rider.id],playerId:0})).toBe(true);
    for(let i=0;i<95 && enemy.hp===enemy.maxHp;i++)e.step();
    const impacts=e.effects.filter(f=>f.type==='charge'||f.type==='brace');
    expect(impacts.map(f=>f.type)).toEqual([type==='pikeman'?'brace':'charge']);
    if(type==='pikeman')expect(rider.hp).toBeLessThanOrEqual(rider.maxHp-8);
    expect(rider.attackCooldown).toBeGreaterThan(0);
    expect(charging(rider)).toBe(false);
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
  });
});
