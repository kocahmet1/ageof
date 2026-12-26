import { SIM_DT, type ProjectileEntity } from '../core/types';
import { HALF_TILE_W } from './IsoMath';

type Flight = Pick<ProjectileEntity, 'type'|'targetX'|'targetY'|'startX'|'startY'|'progress'|'speed'|'totalDist'|'arcHeight'>;

/** Interpolate on the same tick boundary as the actor sprites. Shift only
 * the rendered path, so a muzzle offset never changes range or damage. */
export function flightAt(p:Flight,alpha:number,fromBuilding:boolean) {
  const t=Math.max(0,p.progress-(1-alpha)*p.speed*SIM_DT/Math.max(.1,p.totalDist));
  const range=Math.max(.001,p.totalDist);
  const offset=fromBuilding?22:p.type==='cannonball'?34:p.type==='musket_ball'?29:
    p.type==='scimitar'||p.type==='javelin'?12:p.type==='boulder'||p.type==='trebuchet_rock'?4:18;
  const launch=fromBuilding?(p.type==='cannonball'?92:72):p.type==='cannonball'?21.67:
    p.type==='musket_ball'?35:p.type==='trebuchet_rock'?81:p.type==='boulder'?43:32;
  const start=Math.min(.67,offset/(Math.SQRT2*HALF_TILE_W*range));
  const u=start+(1-start)*t;
  return {x:p.startX+(p.targetX-p.startX)*u,y:p.startY+(p.targetY-p.startY)*u,
    height:launch*(1-t),arc:4*p.arcHeight*t*(1-t)};
}
