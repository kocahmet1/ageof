import type { PlayerState, UnitEntity } from '../core/types';
import type { ActorPose } from '../render/ActorPose';
import type { HelmStyle } from '../render/ArmorParts';
import { riderLook } from '../render/CavalryModel';
import { resolveLook } from '../render/Figure';
import {
  MAT_STEEL, MAT_IRON, MAT_GOLD, MAT_MAIL, MAT_LAMELLAR, MAT_LEATHER, MAT_QUILTED,
  chainmail, darkLeather, gold, ivory, leather, polishedSteel, steel, tanLeather,
} from '../render/Model';
import { getVeterancyRank, getVisualArmorTier } from '../sim/Tactics';
import type { Cloth, Look } from './People';

export interface Uniform {
  cut: 'tunic' | 'kaftan' | 'plate' | 'lamellar' | 'robe' | 'fatigues' | 'alp' | 'tokatci';
  helm: HelmStyle;
  mounted?: boolean;
  tabard?: boolean;
  cape?: boolean;
  disc?: boolean;
  bandolier?: boolean;
  greaves?: boolean;
  mantle?: boolean;
  pauldrons?: boolean;
}

// The high byte of a strategy model pigment identifies the surface, the low three give its dye.
function fabric(ink: number): Cloth {
  const color = ink & 0xffffff;
  switch (ink >>> 24) {
    case MAT_IRON: case MAT_STEEL: case MAT_GOLD: return { color, pattern: 16, gloss: 0.78 };
    case MAT_MAIL: return { color, pattern: 14, gloss: 0.57 };
    case MAT_LAMELLAR: return { color, pattern: 15, gloss: 0.65 };
    case MAT_QUILTED: return { color, pattern: 13 };
    case MAT_LEATHER: return { color, pattern: 11, gloss: 0.28 };
    default: return { color };
  }
}

function headCover(helm: HelmStyle, team: number): Cloth {
  switch (helm) {
    case 'hood_yeoman': return { color: 0x455134 };
    case 'desert_hood': case 'imam_turban': case 'headwrap_villager': return fabric(ivory);
    case 'turban_aigrette': case 'litham_turban': return { color: team };
    case 'kevlar_helmet': return { color: 0x515939, pattern: 17, second: 0x343720 };
    case 'palace_helm': return fabric(gold);
    default: return fabric(steel);
  }
}

/** The base mesh supplies hands, sleeves, trousers and feet. The skinned uniform supplies
 * the outer silhouette. Its palette is shared by nearby, distant and directly controlled bodies. */
export function soldierLook(base: Look, u: UnitEntity, owner: PlayerState | undefined, team: number, mounted: boolean): Look {
  const pose: ActorPose = {
    type: u.type, team, civ: owner?.civ, state: 'idle', phase: 0, facing: 0, variant: 0, job: null, cargo: null,
    veterancy: getVeterancyRank(u.kills), armorTier: Math.ceil(getVisualArmorTier(owner, u.type) / 2),
  };
  const look: Look = {
    ...base, outfit: 'm_shirt', wear: [], top: fabric(chainmail), top2: fabric(steel),
    bottom: fabric(darkLeather), shoes: fabric(darkLeather), extra: { color: team },
    trim: gold & 0xffffff, scarf: { color: team }, cap: fabric(steel),
  };
  if (u.type === 'tokatci') {
    const striped = { color: 0xb82c17, pattern: 3, second: 0xffad41, strength: 0.72, scale: 0.38 };
    return { ...look, uniform: { cut: 'tokatci', helm: 'bare_head' }, size: 1.12, outfit: 'm_tee',
      hair: 'm_curly', wear: ['mo_full'], top: striped, top2: striped, bottom: { color: 0x382c28 } };
  }
  if (u.type === 'poyraz_alp' || u.type === 'poyraz_alp_foot') {
    return { ...look, uniform: { cut: 'alp', helm: 'bare_head', mounted }, size: 1.08,
      hair: 'm_curly', wear: ['mo_full'], top: { color: 0xfff8ee }, top2: { color: 0xfff8ee },
      scarf: { color: 0xf2072c }, bottom: { color: 0x181b24 }, trim: 0x392d46 };
  }
  if (mounted) {
    const r = riderLook(pose);
    const metal = r.cuirassInk >>> 24;
    const cut = metal === MAT_LAMELLAR ? 'lamellar' : metal === MAT_STEEL ? 'plate'
      : owner?.civ === 'saracens' || r.helmStyle === 'litham_turban' ? 'kaftan' : 'tunic';
    look.uniform = {
      cut, mounted, helm: r.helmStyle, cape: r.drawCape, disc: r.mirrorDisc !== 'none',
      mantle: r.drawMantle || r.capeFur, greaves: r.heavy, pauldrons: r.heavy || r.pauldronStyle === 'mail',
    };
    look.top = fabric(r.heavy ? chainmail : r.cuirassInk);
    look.top2 = fabric(r.cuirassInk);
    look.bottom = fabric(r.legInk);
    look.trim = r.trim & 0xffffff;
    look.scarf = fabric(r.heavy ? polishedSteel : tanLeather);
  } else {
    const f = resolveLook(pose);
    const modern = f.helm === 'kevlar_helmet';
    const cut = modern ? 'fatigues' : f.monk ? 'robe' : f.skirt === 'faulds' ? 'plate'
      : f.torsoInk >>> 24 === MAT_LAMELLAR ? 'lamellar' : f.skirt === 'kaftan' ? 'kaftan' : 'tunic';
    look.uniform = {
      cut, helm: f.helm, tabard: f.chestTabard, cape: f.cape, disc: f.mirrorDisc,
      bandolier: f.bandolier, mantle: f.mantle || f.capeFur, greaves: f.kneePlate,
      pauldrons: f.heavyPlate || f.pauldron === 'mail' || f.pauldron === 'lamellar',
    };
    look.top = fabric(f.upperArmInk);
    look.top2 = fabric(f.torsoInk);
    look.bottom = fabric(f.thighInk);
    look.shoes = fabric(f.bootInk);
    look.scarf = fabric(f.forearmInk);
    look.trim = f.trim & 0xffffff;
    if (modern) {
      look.top = { ...look.top, pattern: 17, second: 0x343a25 };
      look.bottom = { ...look.bottom, pattern: 17, second: 0x40482d };
      look.top2 = { color: 0x3c442e };
      look.scarf = { color: 0x272d1d };
      look.trim = 0x92936e;
    } else if (f.monk) {
      look.scarf = fabric(ivory);
    } else if (f.forearmInk === f.skin) {
      look.scarf = fabric(leather);
    }
  }
  const helm = look.uniform.helm;
  look.cap = headCover(helm, team);
  if (helm !== 'bare_head') look.hair = 'm_bald';
  if (helm === 'litham_turban' || helm === 'kevlar_helmet' || helm === 'armet_plumed' || helm === 'great_helm') look.stubble = 0;
  else if (u.type === 'monk' || owner?.civ === 'saracens') look.wear = [u.type === 'monk' ? 'be_full' : 'be_short'];
  return look;
}
