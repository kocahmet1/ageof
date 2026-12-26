import type { BuildingEntity, UnitEntity } from '../core/types';
import { BUILDINGS } from './GameData';
import { getBuildSpeedMultiplier } from './EconomySystem';

/** Resolve again on click. A villager may have received a different order
 * since the command grid was painted. Break equidistant ties by ID. */
export function nearestIdle(available: UnitEntity[], b: BuildingEntity, count: number) {
  const x=b.tileX+b.size*.5, y=b.tileY+b.sizeY*.5;
  const d=(u:UnitEntity)=>(u.x-x)**2+(u.y-y)**2;
  return available.filter(u=>u.hp>0 && u.ownerId===b.ownerId && u.type==='villager' &&
    u.order.type==='idle' && u.garrisonedInId===null)
    .sort((a,b)=>d(a)-d(b)||a.id-b.id).slice(0,count).map(u=>u.id);
}

export function constructionStatus(b: BuildingEntity, units: Iterable<UnitEntity>) {
  let working=0, approaching=0;
  for (const u of units) {
    if(u.order.type!=='build' || u.order.targetEntityId!==b.id || u.ownerId!==b.ownerId ||
      u.hp<=0 || u.garrisonedInId!==null) continue;
    if(u.animState==='build') working++;
    else approaching++;
  }
  const p=b.buildProgress;
  const stage=p<.05?'Layout':p<.19?'Footings':p<.47?'Framing':p<.77?'Walls':p<.94?'Roof':'Finishing';
  const seconds=working ? Math.ceil((1-p)*BUILDINGS[b.type].buildTime/getBuildSpeedMultiplier(working)) : 0;
  if (!working) return approaching ? 'Builders on the way' : 'Needs a builder';
  const name = b.type==='farm' ? 'Tilling' : b.type.endsWith('_wall') ? 'Building' : stage;
  return name+' · '+working+(working===1?' builder':' builders')+' · '+seconds+'s';
}
