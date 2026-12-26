import { describe, it, expect } from 'vitest';
import { GameEngine } from '../src/sim/GameEngine';
import { BUILDINGS } from '../src/sim/GameData';
import { nearestIdle, constructionStatus } from '../src/sim/Construction';
import { assemble, courseLine, rigging, type Site, type Part } from '../src/render/WorksitePlan';
import { workshopAtlas } from '../src/render/WorkshopAtlas';
import { BUILDING_SPRITE_MANIFEST } from '../src/assets/SpriteManifest';
import type { BuildingTypeId } from '../src/core/types';

const base: Site={type:'barracks',width:202,height:176,bottom:69,size:3,seed:23};

describe('Village construction',()=>{
  it('fits the static atlas and builds every type from ground level',()=>{
    for(const [x,y,w,h] of Object.values(workshopAtlas)){
      expect(x+w).toBeLessThan(1024);
      expect(y+h).toBeLessThan(576);
    }
    for(const type of Object.keys(BUILDINGS) as BuildingTypeId[]) {
      if(type==='farm') continue;
      const {size}=BUILDINGS[type];
      const height=BUILDING_SPRITE_MANIFEST[type].displayHeight;
      const site={...base,type,size,width:68*size,height,bottom:height*.22+10*size};
      const low=courseLine(site,.2);
      const high=courseLine(site,.957);
      expect(high.every((value,i)=>Number.isFinite(value) && (i%2===0 || value<low[i]))).toBe(true);
      for(const p of [0,.13,.31,.5,.73,.9,1]){
        const parts:Part[]=[];
        assemble(site,p,p*7,(_,part,x,y,s,a)=>{
          if(!workshopAtlas[part] || !Number.isFinite(x+y+s+a) || s<=0 || a<=0 || a>1)
            throw Error(type+' invalid part '+part);
          parts.push(part);
        });
        if(!p)expect(parts.every(n=>n.startsWith('rope'))).toBe(true);
        if(p===1)expect(parts).toHaveLength(0);
      }
    }
  });

  it('hoists material only on large active sites, with a repeatable pose',()=>{
    const start=rigging(base,.5,0)!;
    expect(start).toEqual(rigging(base,.5,0));
    const heights=Array.from({length:48},(_,i)=>rigging(base,.5,i/10)!.loadY);
    expect(Math.max(...heights)-Math.min(...heights)).toBeGreaterThan(30);
    expect(rigging({...base,size:2},.5,2)).toBeUndefined();
    expect(rigging(base,.98,2)).toBeUndefined();
  });

  it('calls only idle villagers and tracks an interrupted project through completion',()=>{
    const engine=new GameEngine({seed:1337,mapType:'arabia',mapSize:'tiny',
      victoryMode:'standard',startingResources:'10k',maxPop:200,
      playerCiv:'britons',playerColor:0,aiCiv:'saracens',aiColor:1,aiDifficulty:'moderate'});
    const tc=[...engine.buildings.values()].find(b=>b.type==='town_center'&&b.ownerId===0)!;
    const first=engine.getIdleVillagers(0)[0];
    let placed=false;
    for(let y=-5;y<=5&&!placed;y++)for(let x=-5;x<=5&&!placed;x++){
      const tileX=tc.tileX+x,tileY=tc.tileY+y;
      if(engine.canPlaceBuilding(0,'house',tileX,tileY))placed=engine.issueCommand({
        type:'build_place',playerId:0,villagerIds:[first.id],buildingType:'house',tileX,tileY});
    }
    expect(placed).toBe(true);
    const house=engine.buildings.get(first.order.targetEntityId!)!;
    const ids=nearestIdle([...engine.units.values()],house,3);
    expect(ids.length).toBe(2);
    expect(ids).not.toContain(first.id);
    engine.issueCommand({type:'stop',playerId:0,unitIds:[first.id]});
    expect(constructionStatus(house,engine.units.values())).toBe('Needs a builder');
    expect(engine.issueCommand({type:'build_assist',playerId:0,buildingId:house.id,villagerIds:ids})).toBe(true);
    let sawCrew=false;
    for(let i=0;i<1400&&!house.constructed;i++){
      engine.step();
      if(constructionStatus(house,engine.units.values()).includes('2 builders'))sawCrew=true;
    }
    expect(sawCrew).toBe(true);
    expect(house.constructed).toBe(true);
  });
});
