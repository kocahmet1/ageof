// Deep Character Tactics, Veterancy, Directional Combat & Visual Upgrade Progression.
// Pure simulation module with zero DOM or rendering imports.

import type { PlayerState, UnitAbilityKind, UnitEntity, UnitTypeId } from '../core/types';
import { UNITS } from './GameData';

export interface UnitAbilityDef {
  kind: UnitAbilityKind;
  name: string;
  shortLabel: string;
  hotkey: string;
  durationSec: number;
  cooldownSec: number;
  description: string;
}

export interface VeterancyInfo {
  rank: 0 | 1 | 2 | 3;
  label: string;
  stars: string;
  attackBonus: number;
  armorBonus: number;
  reloadMult: number;
  hpBonusPct: number;
}

const ABILITIES: Record<UnitAbilityKind, UnitAbilityDef> = {
  shield_wall: {
    kind: 'shield_wall',
    name: 'Shield Wall',
    shortLabel: 'Shield Wall',
    hotkey: 'V',
    durationSec: 6.0,
    cooldownSec: 22.0,
    description:
      'Lock shields high for 6s: +3 melee & pierce armor and frontal deflection, at -25% movement speed.',
  },
  cleave: {
    kind: 'cleave',
    name: 'Sweeping Cleave',
    shortLabel: 'Cleave',
    hotkey: 'V',
    durationSec: 6.0,
    cooldownSec: 20.0,
    description:
      'Empowers heavy two-handed strokes for 6s: strikes deal 45% cleave damage to adjacent frontal foes.',
  },
  brace_wall: {
    kind: 'brace_wall',
    name: 'Set Pike Wall',
    shortLabel: 'Pike Wall',
    hotkey: 'V',
    durationSec: 7.0,
    cooldownSec: 16.0,
    description:
      'Plants pikes instantly in Stand Ground posture, stopping frontal cavalry charges and staggering riders.',
  },
  volley_fire: {
    kind: 'volley_fire',
    name: 'Volley Fire',
    shortLabel: 'Volley',
    hotkey: 'V',
    durationSec: 5.0,
    cooldownSec: 24.0,
    description:
      'Disciplined rapid salvo for 5s: +28% firing rate with synchronized high-arc arrow/bolt volleys.',
  },
  spur_charge: {
    kind: 'spur_charge',
    name: 'Spur Charge',
    shortLabel: 'Spur',
    hotkey: 'V',
    durationSec: 4.0,
    cooldownSec: 22.0,
    description:
      'Spurs mounts forward for 4s: +22% speed and 2x faster lance charge buildup.',
  },
  hustle: {
    kind: 'hustle',
    name: 'Emergency Hustle',
    shortLabel: 'Hustle',
    hotkey: 'V',
    durationSec: 4.5,
    cooldownSec: 26.0,
    description:
      'Sprint burst for 4.5s (+25% speed) to escape raiders or rush urgent construction.',
  },
  flying_kick: {
    kind: 'flying_kick',
    name: 'Savulun! Flying Kick',
    shortLabel: 'Savulun!',
    hotkey: 'V',
    durationSec: 1.0,
    cooldownSec: 7.0,
    description:
      'He goes for the nearest enemy, getting off his horse if he is riding: a shout, two quick hops and a kick with both feet. The victim and everyone close by are thrown back and staggered.',
  },
  fervor: {
    kind: 'fervor',
    name: 'Battle Chant',
    shortLabel: 'Chant',
    hotkey: 'V',
    durationSec: 7.0,
    cooldownSec: 24.0,
    description:
      'Inspires nearby allied troops within 5 tiles for 7s, granting +12% attack speed and +10% movement speed.',
  },
};

export function getUnitAbilityDef(type: UnitTypeId): UnitAbilityDef | null {
  switch (type) {
    case 'militia':
    case 'man_at_arms':
    case 'long_swordsman':
    case 'champion':
      return ABILITIES.shield_wall;
    case 'two_handed_swordsman':
      return ABILITIES.cleave;
    case 'spearman':
    case 'pikeman':
    case 'halberdier':
      return ABILITIES.brace_wall;
    case 'archer':
    case 'crossbowman':
    case 'arbalester':
    case 'skirmisher':
    case 'elite_skirmisher':
    case 'longbowman':
    case 'elite_longbowman':
    case 'hand_cannoneer':
    case 'piyade':
    case 'makineli_tufekci':
      return ABILITIES.volley_fire;
    case 'scout_cavalry':
    case 'light_cavalry':
    case 'knight':
    case 'cavalier':
    case 'camel_rider':
    case 'heavy_camel_rider':
    case 'mameluke':
    case 'elite_mameluke':
    case 'cavalry_archer':
    case 'heavy_cavalry_archer':
      return ABILITIES.spur_charge;
    case 'villager':
      return ABILITIES.hustle;
    case 'monk':
      return ABILITIES.fervor;
    case 'poyraz_alp':
    case 'poyraz_alp_foot':
      return ABILITIES.flying_kick;
    default:
      return null;
  }
}

export function isAbilityActive(
  unit: UnitEntity,
  tick: number,
  kind?: UnitAbilityKind
): boolean {
  if ((unit.abilityActiveUntil ?? 0) <= tick) return false;
  if (kind && unit.abilityKind !== kind) return false;
  return true;
}

export function isInspired(unit: UnitEntity, tick: number): boolean {
  return (unit.inspiredUntil ?? 0) > tick;
}

export function isStunned(unit: UnitEntity, tick: number): boolean {
  return (unit.stunUntil ?? 0) > tick;
}

export function hasShield(type: UnitTypeId): boolean {
  return (
    type === 'militia' ||
    type === 'man_at_arms' ||
    type === 'long_swordsman' ||
    type === 'champion' ||
    type === 'skirmisher' ||
    type === 'elite_skirmisher' ||
    type === 'knight' ||
    type === 'cavalier' ||
    type === 'camel_rider' ||
    type === 'heavy_camel_rider' ||
    type === 'mameluke' ||
    type === 'elite_mameluke'
  );
}

export function getVeterancyRank(kills = 0): 0 | 1 | 2 | 3 {
  if (kills >= 10) return 3;
  if (kills >= 5) return 2;
  if (kills >= 2) return 1;
  return 0;
}

const VETERANCY_TIERS: readonly VeterancyInfo[] = [
  Object.freeze({
    rank: 0,
    label: '',
    stars: '',
    attackBonus: 0,
    armorBonus: 0,
    reloadMult: 1,
    hpBonusPct: 0,
  }),
  Object.freeze({
    rank: 1,
    label: 'Veteran',
    stars: '★',
    attackBonus: 0,
    armorBonus: 0,
    reloadMult: 0.94,
    hpBonusPct: 0.08,
  }),
  Object.freeze({
    rank: 2,
    label: 'Elite',
    stars: '★★',
    attackBonus: 1,
    armorBonus: 0,
    reloadMult: 0.92,
    hpBonusPct: 0.14,
  }),
  Object.freeze({
    rank: 3,
    label: 'Heroic',
    stars: '★★★',
    attackBonus: 2,
    armorBonus: 1,
    reloadMult: 0.88,
    hpBonusPct: 0.2,
  }),
];

export function getVeterancyInfo(kills = 0): VeterancyInfo {
  return VETERANCY_TIERS[getVeterancyRank(kills)];
}

/**
 * Evaluate directional flanking and frontal shield deflection without altering
 * core cavalry charge / pike brace math in Momentum.ts.
 */
export function resolveDirectionalCombat(
  attackerX: number,
  attackerY: number,
  defender: UnitEntity,
  baseDamage: number,
  attackType: 'melee' | 'pierce',
  tick: number,
  isChargeOrBrace = false
): { damage: number; kind: 'flank' | 'shield_block' | null } {
  const cat = UNITS[defender.type].category;
  if (cat === 'siege' || cat === 'trade') {
    return { damage: baseDamage, kind: null };
  }

  const incomingAngle = Math.atan2(attackerY - defender.y, attackerX - defender.x);
  const frontDot = Math.cos(incomingAngle - defender.facing);
  const wallUp = isAbilityActive(defender, tick, 'shield_wall');

  // Flanking & rear strikes (> ~110 deg off facing) deal +20% bonus damage
  if (!isChargeOrBrace && !wallUp && frontDot < -0.35 && baseDamage >= 2) {
    return {
      damage: Math.max(1, Math.round(baseDamage * 1.2)),
      kind: 'flank',
    };
  }

  // Frontal Shield Wall absorbs heavy punishment
  if (wallUp && frontDot > 0.2) {
    const reduced = Math.max(1, baseDamage - 3);
    return {
      damage: reduced,
      kind: reduced < baseDamage ? 'shield_block' : null,
    };
  }

  // Natural frontal shield deflection against incoming pierce projectiles
  if (attackType === 'pierce' && hasShield(defender.type) && frontDot > 0.45 && baseDamage > 1) {
    return {
      damage: Math.max(1, baseDamage - 1),
      kind: 'shield_block',
    };
  }

  return { damage: baseDamage, kind: null };
}

/** Returns 0..3 armor visual progression tier from Blacksmith techs. */
export function getVisualArmorTier(
  player: PlayerState | undefined,
  type: UnitTypeId
): 0 | 1 | 2 | 3 {
  if (!player) return 0;
  const researched = player.researchedTechs;
  const cat = UNITS[type].category;
  if (cat === 'infantry') {
    if (researched.includes('plate_mail_armor')) return 3;
    if (researched.includes('chain_mail_armor')) return 2;
    if (researched.includes('scale_mail_armor')) return 1;
  } else if (cat === 'cavalry') {
    if (researched.includes('plate_barding_armor')) return 3;
    if (researched.includes('chain_barding_armor')) return 2;
    if (researched.includes('scale_barding_armor')) return 1;
  } else if (cat === 'archer') {
    if (researched.includes('ring_archer_armor')) return 3;
    if (researched.includes('leather_archer_armor')) return 2;
    if (researched.includes('padded_archer_armor')) return 1;
  } else if (type === 'villager') {
    if (researched.includes('loom')) return 1;
  }
  return 0;
}

/** Returns 0..3 weapon visual progression tier from Blacksmith techs. */
export function getVisualWeaponTier(
  player: PlayerState | undefined,
  type: UnitTypeId
): 0 | 1 | 2 | 3 {
  if (!player) return 0;
  const researched = player.researchedTechs;
  const cat = UNITS[type].category;
  if (cat === 'infantry' || cat === 'cavalry') {
    if (researched.includes('blast_furnace')) return 3;
    if (researched.includes('iron_casting')) return 2;
    if (researched.includes('forging')) return 1;
  } else if (cat === 'archer') {
    if (researched.includes('bracer')) return 3;
    if (researched.includes('bodkin_arrow')) return 2;
    if (researched.includes('fletching')) return 1;
  }
  return 0;
}
