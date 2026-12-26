import { SIM_DT, type BuildingEntity, type UnitEntity } from '../core/types';
import { UNITS } from './GameData';
import type { GameEngine } from './GameEngine';

// One simulation clock for the palm, contact, sound, and the victim's fall.
export const SLAP_HIT = 16;
export const SLAP_CYCLE = 30;
export const FALL_TICKS = 18;

export function slapReady(engine: GameEngine, unit: UnitEntity, target: UnitEntity | BuildingEntity): boolean {
  const tick = engine.tick;
  const targetId = target.id;
  const distance = target.kind === 'unit' ? Math.hypot(target.x - unit.x, target.y - unit.y) : undefined;
  if (!unit.slap || unit.slap.targetId !== targetId) {
    // Stand-ground normally only checks its surroundings intermittently.
    // Track this target every tick until it leaves reach or the hand lands.
    if (unit.stance === 'stand_ground' && unit.order.targetEntityId !== targetId) {
      unit.order = { type: target.kind === 'building' ? 'attack_building' : 'attack_unit', targetEntityId: targetId };
    }
    unit.slap = { targetId, start: tick, landed: false, distance };
    // Only a fresh windup plays the voice. A save resumed halfway through stays in sync.
    engine.emitSound('slap_voice', unit.x, unit.y, 1);
    return false;
  }
  if (unit.slap.landed || tick - unit.slap.start < SLAP_HIT) return false;
  unit.slap.distance = distance;
  unit.slap.landed = true;
  return true;
}

export function slapRecovery(reload: number): number {
  return Math.max((SLAP_CYCLE - SLAP_HIT) * SIM_DT, reload - SLAP_HIT * SIM_DT);
}

export function slapImpact(engine: GameEngine, attacker: UnitEntity, target: UnitEntity): void {
  engine.emitSound('slap', target.x, target.y, 0.96);
  const def = UNITS[target.type];
  if (target.hp <= 0 || target.leap || def.category === 'siege' || target.type === 'trade_cart') return;
  const mounted = def.armorClasses.includes('cavalry') || def.armorClasses.includes('cavalry_archer');
  const dir = attacker.facing - 0.55;
  const distance = mounted ? 0.21 : 0.58;
  target.shove = { dx: Math.cos(dir) * distance, dy: Math.sin(dir) * distance, ticks: 6 };
  target.slap = undefined;
  if (!mounted) {
    target.knockedDownAt = engine.tick;
    target.stunUntil = Math.max(target.stunUntil ?? 0, engine.tick + FALL_TICKS);
  }
}
