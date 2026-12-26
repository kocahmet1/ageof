import type { UnitEntity, UnitTypeId } from '../core/types';
import { isAbilityActive } from './Tactics';

const CHARGE_LENGTH = 2.25;
const BRACE_SECONDS = .65;

export function isLancer(type: UnitTypeId): boolean {
  return type === 'scout_cavalry' || type === 'light_cavalry' ||
    type === 'knight' || type === 'cavalier';
}

export function isPike(type: UnitTypeId): boolean {
  return type === 'spearman' || type === 'pikeman' || type === 'halberdier';
}

export function charging(u: UnitEntity) {
  return (u.chargeRun ?? 0) >= CHARGE_LENGTH;
}

export function braced(u: UnitEntity) {
  return u.stance === 'stand_ground' && (u.braceTime ?? 0) >= BRACE_SECONDS;
}

/** Advance from actual travel rather than requested speed. A blocked horse
 * cannot charge. Compare against the initial bearing to reject curved runs. */
export function advanceMomentum(u: UnitEntity, dt: number, tick = -1): void {
  if (isPike(u.type)) {
    const holding = u.stance === 'stand_ground' && u.garrisonedInId === null &&
      Math.hypot(u.vx, u.vy) < .13 && (u.order.type === 'idle' || u.order.type === 'attack_unit');
    u.braceTime = holding ? Math.min(BRACE_SECONDS, (u.braceTime ?? 0) + dt) : 0;
  }
  if (!isLancer(u.type)) return;
  const running = u.garrisonedInId === null && u.stance !== 'stand_ground' &&
    (u.order.type === 'attack_unit' || u.order.type === 'attack_move') &&
    u.attackCooldown <= 0 && Math.hypot(u.vx,u.vy) > .86;
  if (!running) {
    u.chargeRun = 0;
    return;
  }
  const heading = Math.atan2(u.vy,u.vx);
  if (!u.chargeRun || u.chargeBearing === undefined || Math.cos(heading - u.chargeBearing) < .84) {
    u.chargeBearing = heading;
    u.chargeRun = 0;
  }
  const stepDist = Math.hypot(u.x - u.prevX, u.y - u.prevY);
  const accel = tick >= 0 && isAbilityActive(u, tick, 'spur_charge') ? 2.0 : 1.0;
  u.chargeRun = Math.min(CHARGE_LENGTH, u.chargeRun + stepDist * accel);
}

export function resolveImpact(attacker: UnitEntity, defender: UnitEntity, base: number) {
  const hit = charging(attacker) && isLancer(attacker.type) &&
    Math.cos(attacker.facing - (attacker.chargeBearing ?? attacker.facing)) > .78;
  if (!hit) return { kind: null, damage: base, recoil: 0 };
  const stopped = isPike(defender.type) && braced(defender) &&
    Math.cos(defender.facing - attacker.facing) < -.42;
  if (stopped) {
    return { kind: 'brace' as const, damage: Math.max(1, Math.round(base*.45)), recoil: 8 };
  }
  const heavy = attacker.type === 'knight' || attacker.type === 'cavalier';
  return { kind: 'charge' as const, damage: base + (heavy ? 9 : 5), recoil: 0 };
}
