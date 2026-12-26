import { mobileEngine, wheelRadius } from './Engines';
import { charging, braced } from '../sim/Momentum';
import {
  getVeterancyRank,
  getVisualArmorTier,
  getVisualWeaponTier,
  isAbilityActive,
  isInspired,
} from '../sim/Tactics';
import { isHero } from '../sim/GameData';
import { FALL_TICKS, SLAP_CYCLE } from '../sim/Slap';
import type { IGameEngine } from '../core/contracts';
import { SIM_DT, type CivId, type UnitEntity } from '../core/types';
import type { ResourceType, UnitAnimState, UnitTypeId } from '../core/types';

/** Quantized, shareable pose for the articulated 3D actors. Angles are in map space. */
export interface ActorPose {
  type: UnitTypeId;
  state: UnitAnimState;
  facing: number;
  phase: number;
  team: number;
  job: ResourceType | 'farm' | 'build' | 'repair' | 'hunt' | null;
  cargo: ResourceType | null;
  variant: number;
  tactic?: 'charge' | 'brace' | 'shield_wall' | 'cleave' | 'volley';
  packed?: boolean;
  civ?: CivId;
  /** Clothes of someone who lives in the town and takes no orders. */
  townsfolk?: number;
  armorTier?: number;
  weaponTier?: number;
  veterancy?: number;
  combo?: number;
  carryingRelic?: boolean;
  inspired?: boolean;
  recoil?: number;
  knockdown?: boolean;
  slapStep?: number;
  /** Which jump the hero is in. */
  leap?: 'kick' | 'hop' | 'vault';
  /** The hero's horse, waiting for him. */
  riderless?: boolean;
}

const TAU = 2 * Math.PI;
export const DIRECTION_COUNT = 12;
const DIR_STEP = TAU / DIRECTION_COUNT;

/** Quantize any facing angle in radians to the shared actor direction lattice. */
export function quantizeFacing(angle: number): number {
  return (((Math.round(angle / DIR_STEP) % DIRECTION_COUNT) + DIRECTION_COUNT) % DIRECTION_COUNT) * DIR_STEP;
}

export interface Motion {
  x: number;
  y: number;
  time: number;
  facing: number;
  stride: number;
  state: ActorPose['state'];
  start: number;
}

function jobOf(u: UnitEntity, engine: IGameEngine): ActorPose['job'] {
  if (u.type !== 'villager') return null;
  if (u.order.type === 'build' || u.order.type === 'repair') return u.order.type;
  if (u.order.type !== 'gather') return null;
  const id = u.order.targetEntityId;
  if (id !== undefined) {
    if (engine.buildings.get(id)?.type === 'farm') return 'farm';
    const r = engine.resources.get(id);
    if (r?.type === 'boar' && u.animState !== 'gather') return 'hunt';
    if (r && r.resourceType !== 'relic') return r.resourceType;
  }
  return u.order.resourceFallbackType ?? null;
}

/** How far through his jump the hero is, between two ticks. */
export function leapPhase(u: UnitEntity, alpha: number): number {
  const l = u.leap!;
  return Math.max(0, Math.min(0.999, (l.time + (alpha - 1) * SIM_DT) / l.duration));
}

/** Only presentation state lives here. Pausing, speed changes and replays
 * use the simulation clock, independent of the display refresh rate. */
export function poseAt(
  u: UnitEntity,
  engine: IGameEngine,
  m: Motion,
  x: number,
  y: number,
  alpha: number,
  mounted: boolean,
  team: number,
  scale: number,
  detail: 'battlefield' | 'portrait' = 'battlefield'
): ActorPose {
  const time = (engine.tick + alpha) * SIM_DT;
  const dt = time - m.time;
  const dx = x - m.x;
  const dy = y - m.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  const snap = dt < 0 || dt > 0.28 || distance > 0.62;
  const speedSq = u.vx * u.vx + u.vy * u.vy;
  const falling = u.knockedDownAt !== undefined && !u.leap && !mounted && !mobileEngine(u.type);
  const slapping = u.slap && (!u.slap.landed || u.animState !== 'walk');
  let state: UnitAnimState = u.animState;
  if (falling) state = 'die';
  else if (slapping) state = 'attack';
  else if (u.leap) state = 'leap';
  else if ((u.type === 'tokatci' && state === 'attack') ||
    (state === 'walk' && speedSq < 0.000625) || state === 'leap') state = 'idle';
  const hero = isHero(u.type);
  if (snap || m.state !== state) {
    m.start = time;
    m.state = state;
  }
  const delta = Math.atan2(Math.sin(u.facing - m.facing), Math.cos(u.facing - m.facing));
  const turn = Math.max(0, dt) * (mounted ? 13 : 20);
  m.facing = snap ? u.facing : m.facing + Math.min(turn, Math.max(-turn, delta));
  const siege = mobileEngine(u.type);
  const job = jobOf(u, engine);
  const cargo = u.carryAmount > 0 && (state === 'walk' || state === 'idle') ? u.carryType : null;
  const player = engine.getUnitFactionPlayer(u);
  const civ: CivId = player?.civ ?? 'britons';

  let phase = 0;
  switch (state) {
    case 'walk': {
      const length = siege
        ? (TAU * wheelRadius(u.type)) / (48 * Math.SQRT2)
        : mounted
          ? u.type === 'camel_rider' ||
            u.type === 'heavy_camel_rider' ||
            u.type === 'mameluke' ||
            u.type === 'elite_mameluke'
            ? 1.1
            : 0.98
          : hero
            ? 0.73
            : 0.51;
      if (!snap) m.stride = (m.stride + distance / (length * scale)) % 1;
      phase = m.stride;
      break;
    }
    case 'gather':
      // Tools make contact on the gather sound, halfway through the stroke.
      phase = 0.5 + (u.gatherTimer + alpha * SIM_DT) / (job === 'farm' ? 0.8 : 0.7);
      break;
    case 'build':
      // Stagger the crew while keeping a consistent hammer cadence.
      phase = (time - m.start) / 0.8 + (u.id % 7) / 7;
      break;
    case 'leap':
      phase = leapPhase(u, alpha);
      break;
    case 'die': {
      if (falling) {
        // Reuse the articulated fall, pause briefly on the floor, then stand up.
        const elapsed = engine.tick - u.knockedDownAt! + alpha;
        phase = Math.min(0.97, elapsed / 8, (FALL_TICKS - elapsed) / 7);
      }
      break;
    }
    case 'attack': {
      if (u.slap) {
        phase = Math.min(0.999, (engine.tick - u.slap.start + alpha) / SLAP_CYCLE);
        break;
      }
      const statOwnerId = u.npc ? u.npc.factionId : u.ownerId;
      const period = engine.getResolvedUnitStats(statOwnerId, u.type).reloadTime;
      phase =
        u.attackCooldown > 0 && period > 0
          ? 0.36 + (period - u.attackCooldown + alpha * SIM_DT) / period
          : (time - m.start) / 1.18;
      break;
    }
    default:
      // Richer 5.2s idle cycle (offset per unit ID) so troops scan, breathe, and inspect blades naturally.
      phase = time / (mounted ? 4.4 : 5.2) + (u.id % 13) / 13;
  }
  m.time = time;
  m.x = x;
  m.y = y;

  const isSpokeWrapSiege =
    siege && state === 'walk' && u.type !== 'bombard_cannon' && u.type !== 'trade_cart';
  if (siege && state === 'idle') phase = 0;
  if (isSpokeWrapSiege) {
    phase = phase % 0.125;
  }

  let tactic: ActorPose['tactic'];
  if (charging(u) || (u.chargeUntil ?? -1) > engine.tick || isAbilityActive(u, engine.tick, 'spur_charge')) {
    tactic = 'charge';
  } else if (braced(u) || isAbilityActive(u, engine.tick, 'brace_wall')) {
    tactic = 'brace';
  } else if (isAbilityActive(u, engine.tick, 'shield_wall')) {
    tactic = 'shield_wall';
  } else if (isAbilityActive(u, engine.tick, 'cleave')) {
    tactic = 'cleave';
  } else if (isAbilityActive(u, engine.tick, 'volley_fire')) {
    tactic = 'volley';
  }

  const isNpc = Boolean(u.npc);
  const isPortrait = detail === 'portrait';
  const frames = slapping && !falling ? SLAP_CYCLE : isPortrait
    ? siege && state === 'attack'
      ? 48
      : state === 'idle'
        ? 16
        : state === 'walk'
          ? siege
            ? 40
            : 20
          : u.leap?.kind === 'kick'
            ? 33
            : 24
    : isNpc
      ? state === 'walk'
        ? 6
        : 2
    : siege && state === 'attack'
      ? 16
      : state === 'idle'
        ? 8
        : state === 'walk'
          ? isSpokeWrapSiege
            ? 32 // wraps at 0.125 -> only 4 distinct wheel phases
            : 12
          : u.leap?.kind === 'kick'
            ? 33
            : hero
              ? 20
              : 12;

  const armorTier = isNpc ? 0 : Math.min(2, Math.floor((getVisualArmorTier(player, u.type) + 1) / 2));
  const weaponTier = isNpc ? 0 : Math.min(2, Math.floor((getVisualWeaponTier(player, u.type) + 1) / 2));
  const rawVet = isNpc ? 0 : getVeterancyRank(u.kills);
  // On the battlefield, collapse 4 veterancy tiers into 2 model tiers (standard vs gilded elite)
  // while UnitPortrait shows full tier and EntityRenderer displays all 3 golden star badges.
  const veterancy = isPortrait ? rawVet : rawVet >= 2 ? 2 : 0;
  // Combo & recoil multiply the pose cache by 6x on battlefield sprites; keep them in portrait
  // showcase and render battlefield recoil cleanly via sprite knockback nudge + hit flash tint.
  const combo = (isPortrait || hero) && state === 'attack' ? (u.attackCount ?? 0) % 3 : 0;
  const recoil = isPortrait && (u.hitRecoil ?? 0) > 0.08 ? 1 : 0;

  return {
    type: u.type,
    state,
    team: isNpc ? 0 : team,
    job,
    cargo,
    packed: u.type === 'trebuchet' && u.packed,
    variant: u.type === 'villager' ? u.id % 3 : 0,
    tactic,
    civ,
    townsfolk: u.npc?.style,
    armorTier,
    weaponTier,
    veterancy,
    combo,
    carryingRelic: u.carryingRelic || undefined,
    inspired: isPortrait ? isInspired(u, engine.tick) || undefined : undefined,
    recoil: recoil || undefined,
    knockdown: falling || undefined,
    // Convert ground distance to model space, leaving room for the palm and cheek.
    // Keep the step fixed after impact, even as the opponent slides away.
    slapStep: slapping && u.slap?.distance !== undefined
      ? Math.max(0, Math.min(14, Math.round(u.slap.distance * 48 * Math.SQRT2 / scale - 32)))
      : undefined,
    leap: u.leap?.kind,
    facing: isNpc && !isPortrait
      ? ((((Math.round(m.facing / (Math.PI / 4)) % 8) + 8) % 8) * (Math.PI / 4))
      : quantizeFacing(m.facing),
    phase: (((Math.floor(phase * frames) % frames) + frames) % frames) / frames,
  };
}
