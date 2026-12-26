// Chained orders. Shift-click hands a unit its next task without dropping the
// current one, using the very same commands a direct click would send.
import type { GameCommand, UnitEntity } from '../core/types';

/** Commands that tell units to go and do something. */
export type UnitCommand = Extract<GameCommand, { type:
  'move' | 'attack' | 'attack_ground' | 'gather' | 'patrol' | 'garrison' | 'build_assist' | 'repair' |
  'pickup_relic' | 'deposit_relic' | 'heal' | 'convert' }>;

export const MAX_QUEUED = 12;

const QUEUEABLE: ReadonlySet<string> = new Set([
  'move', 'attack', 'attack_ground', 'gather', 'patrol', 'garrison', 'build_assist', 'repair',
  'pickup_relic', 'deposit_relic', 'heal', 'convert',
]);
const REPLACES_PLAN: ReadonlySet<string> = new Set([...QUEUEABLE, 'stop', 'build_place', 'build_wall_line']);

export function isUnitCommand(cmd: GameCommand): cmd is UnitCommand {
  return QUEUEABLE.has(cmd.type);
}

/** Units a command speaks to, whatever its field is called. */
export function commandUnitIds(cmd: GameCommand): number[] {
  if ('unitIds' in cmd) return cmd.unitIds;
  if ('villagerIds' in cmd) return cmd.villagerIds;
  if ('monkIds' in cmd) return cmd.monkIds;
  return [];
}

/** The same command addressed to one unit. */
export function commandFor(cmd: UnitCommand, id: number): UnitCommand {
  if ('unitIds' in cmd) return { ...cmd, unitIds: [id] };
  if ('villagerIds' in cmd) return { ...cmd, villagerIds: [id] };
  return { ...cmd, monkIds: [id] };
}

/** A direct order cancels whatever was planned before it. */
export function replacesPlan(cmd: GameCommand): boolean {
  if (!REPLACES_PLAN.has(cmd.type)) return false;
  return !('queue' in cmd && cmd.queue);
}

/** Gathering, patrols and ground bombardment never finish on their own, so a queued order takes over at once. */
export function canTakeOrderNow(u: UnitEntity): boolean {
  if (u.queued?.length) return false;
  const t = u.order.type;
  return (
    t === 'idle' ||
    t === 'gather' ||
    t === 'return_resource' ||
    t === 'patrol' ||
    t === 'attack_ground'
  );
}
