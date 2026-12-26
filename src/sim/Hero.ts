// Poyraz Alp. Three arrows to a draw from the saddle, two hops and a double kick on foot,
// and a horse that comes when he whistles. Pure simulation: no DOM, no rendering.
import { SIM_TICKS_PER_SECOND, type HeroLeap, type UnitEntity, type UnitTypeId } from '../core/types';
import { calculateDamage, type CombatSystem } from './CombatSystem';
import { HERO, HERO_FOOT, UNITS, isHero } from './GameData';
import type { GameEngine } from './GameEngine';
import { KICK, LEAP_LAND, LEAP_SPRING } from './LeapBeats';
import { resolveUnitStats } from './ProductionSystem';
import { getUnitAbilityDef, getVeterancyInfo } from './Tactics';

/** Two hops and a jump cover this much ground, in tiles. A man is about one tile tall. */
export const KICK_REACH = 3.6;
/** Told to kick someone further off than that, he closes in first. */
export const RUN_UP = 9;
/** One hop, and the jump he likes to finish with. A man who backs off can stretch it a little. */
const HOP = 0.75;
const JUMP = 1.1;
const JUMP_MOST = 1.8;
/** Riding on "pursue", he goes for whoever gets this close to the horse. */
const CROWDED = 2.4;
/** He comes down this far short of his victim, so it is the boots that arrive. */
const STAND_OFF = 0.72;
const THROWN_WITHIN = 1.4;
const MOUNT_REACH = 1.5;
const FOLLOW_FAR = 5;
const FOLLOW_NEAR = 2.3;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export interface VolleyAim {
  unit: UnitEntity;
  /** Sideways nudge in tiles, so arrows sharing a mark still land apart. */
  spreadX: number;
  spreadY: number;
  loft: number;
}

/** Three arrows, three men if there are three. A lone enemy gets them all. */
export function volleyAims(engine: GameEngine, hero: UnitEntity, target: UnitEntity): VolleyAim[] {
  const team = engine.players[hero.ownerId]?.team;
  const reach = resolveUnitStats(engine.players[hero.ownerId], hero.type).range + 1.2;
  const near: { unit: UnitEntity; d: number }[] = [];
  engine.forEachUnitInRadius(target.x, target.y, 2.4, (u) => {
    if (u.id === target.id || engine.getUnitTeam(u) === team) return;
    const d = Math.hypot(u.x - target.x, u.y - target.y);
    if (d <= 2.4 && Math.hypot(u.x - hero.x, u.y - hero.y) <= reach) near.push({ unit: u, d });
  });
  near.sort((a, b) => a.d - b.d || a.unit.id - b.unit.id);
  const angle = Math.atan2(target.y - hero.y, target.x - hero.x);
  return [0, -1, 1].map((side, i) => {
    const other = i > 0 ? near[i - 1]?.unit : undefined;
    const apart = other ? 0 : side * 0.24;
    return { unit: other ?? target, spreadX: -Math.sin(angle) * apart, spreadY: Math.cos(angle) * apart, loft: 1 + side * 0.32 };
  });
}

/** His name for it. Loud, and it floats over his head too. */
export function shout(engine: GameEngine, hero: UnitEntity): void {
  hero.cryTick = engine.tick;
  const old = engine.effects.findIndex(
    (e) => e.type === 'hero_cry' && (e.unitId !== undefined ? e.unitId === hero.id : e.ownerId === hero.ownerId)
  );
  if (old >= 0) engine.effects.splice(old, 1);
  engine.emitSound('hero_cry', hero.x, hero.y, 1);
  engine.addEffect('hero_cry', hero.x, hero.y, '#ffe7a0', 'Savulun!', 30, { ownerId: hero.ownerId, unitId: hero.id });
}

/** Same man, same wounds, other footing. */
function become(engine: GameEngine, hero: UnitEntity, type: UnitTypeId): void {
  const base = resolveUnitStats(engine.players[hero.ownerId], type).hp;
  const share = hero.hp / Math.max(1, hero.maxHp);
  hero.type = type;
  hero.maxHp = base + Math.round(base * getVeterancyInfo(hero.kills).hpBonusPct);
  hero.hp = clamp(Math.round(hero.maxHp * share), 1, hero.maxHp);
}

function spring(engine: GameEngine, hero: UnitEntity, kind: HeroLeap['kind'], toX: number, toY: number, targetId?: number): void {
  const mounted = hero.type === HERO;
  const duration = kind === 'kick' ? KICK.end : kind === 'vault' ? 0.8 : 0.6;
  if (mounted) {
    hero.steed = { x: hero.x, y: hero.y, prevX: hero.x, prevY: hero.y, facing: hero.facing, called: false, path: [], pathIndex: 0 };
    become(engine, hero, HERO_FOOT);
  }
  hero.leap = { kind, fromX: hero.x, fromY: hero.y, toX, toY, time: 0, duration, mounted, targetId };
  hero.path = [];
  hero.pathIndex = 0;
  hero.animState = 'leap';
  hero.animTime = 0;
}

export function kickReady(hero: UnitEntity): boolean {
  return !hero.leap && (hero.abilityCooldown ?? 0) <= 0 && hero.garrisonedInId === null;
}

/** Where both boots can come down on a man. Usually just short of him. With a wall in the way, tight against him or past him. */
function landingBy(engine: GameEngine, hero: UnitEntity, target: UnitEntity, most: number): { x: number; y: number } | null {
  const d = Math.hypot(target.x - hero.x, target.y - hero.y), a = Math.atan2(target.y - hero.y, target.x - hero.x);
  for (const short of [STAND_OFF, 0.45, 0.2, -0.3, -0.7]) {
    const run = Math.min(most, Math.max(0, d - short)), x = hero.x + Math.cos(a) * run, y = hero.y + Math.sin(a) * run;
    if (engine.canStand(hero, x, y)) return { x, y };
  }
  return null;
}

/** On the ground between hops: look at the man again and pick the next spot. */
function aim(engine: GameEngine, hero: UnitEntity, l: HeroLeap): void {
  const hop = l.hop ?? 0;
  l.fromX = l.toX = hero.x;
  l.fromY = l.toY = hero.y;
  let target = engine.units.get(l.targetId ?? -1);
  if (!target || target.hp <= 0 || target.garrisonedInId !== null) {
    target = kickTarget(engine, hero, KICK_REACH) ?? undefined;
    l.targetId = target?.id;
  }
  if (!target) return;
  hero.facing = Math.atan2(target.y - hero.y, target.x - hero.x);
  if (hop === 2) {
    const spot = landingBy(engine, hero, target, JUMP_MOST);
    if (spot) { l.toX = spot.x; l.toY = spot.y; }
    return;
  }
  // Two even hops leave him a good jump away. Close up they are short ones.
  const ground = Math.max(0, Math.hypot(target.x - hero.x, target.y - hero.y) - STAND_OFF);
  const run = clamp(Math.max((ground - JUMP) / (2 - hop), ground * 0.22), 0, HOP);
  const x = hero.x + Math.cos(hero.facing) * run, y = hero.y + Math.sin(hero.facing) * run;
  if (engine.canStand(hero, x, y)) { l.toX = x; l.toY = y; }
}

/** On his own feet: shout, hop, hop, and both boots. */
function startKick(engine: GameEngine, hero: UnitEntity, target: UnitEntity): void {
  spring(engine, hero, 'kick', hero.x, hero.y, target.id);
  aim(engine, hero, hero.leap!);
  hero.abilityActiveUntil = engine.tick + Math.ceil(KICK.end * SIM_TICKS_PER_SECOND);
  shout(engine, hero);
}

/** Go for a man with the double kick, getting off the horse first. False if there is nowhere to come down. */
export function flyingKick(engine: GameEngine, hero: UnitEntity, target: UnitEntity): boolean {
  if (!kickReady(hero)) return false;
  const d = Math.hypot(target.x - hero.x, target.y - hero.y);
  if (d > KICK_REACH + 0.3 || !landingBy(engine, hero, target, KICK_REACH)) return false;
  hero.rush = undefined;
  hero.abilityKind = 'flying_kick';
  hero.abilityCooldown = getUnitAbilityDef(hero.type)!.cooldownSec;
  hero.facing = Math.atan2(target.y - hero.y, target.x - hero.x);
  if (hero.type === HERO) {
    dismount(engine, hero, [1.05, -1.05, Math.PI / 2, -Math.PI / 2, 2.3, -2.3], target.id);
    hero.abilityActiveUntil = engine.tick + Math.ceil(hero.leap!.duration * SIM_TICKS_PER_SECOND);
  } else {
    startKick(engine, hero, target);
  }
  return true;
}

/** Swing down on whichever side is clear, or if none is, where the horse stands. */
function dismount(engine: GameEngine, hero: UnitEntity, sides: readonly number[], targetId?: number): void {
  let toX = hero.x, toY = hero.y;
  for (const turn of sides) {
    const x = hero.x + Math.cos(hero.facing + turn) * 0.85, y = hero.y + Math.sin(hero.facing + turn) * 0.85;
    if (engine.canStand(hero, x, y)) { toX = x; toY = y; break; }
  }
  spring(engine, hero, 'hop', toX, toY, targetId);
}

/** Whoever he is fighting if in reach, otherwise the nearest enemy. */
export function kickTarget(engine: GameEngine, hero: UnitEntity, reach = KICK_REACH): UnitEntity | null {
  const team = engine.players[hero.ownerId]?.team;
  const marked = hero.order.type === 'attack_unit' ? engine.units.get(hero.order.targetEntityId ?? -1) : undefined;
  if (marked && marked.garrisonedInId === null && engine.getUnitTeam(marked) !== team &&
    Math.hypot(marked.x - hero.x, marked.y - hero.y) <= reach) return marked;
  let best: UnitEntity | null = null, bestD = reach;
  engine.forEachUnitInRadius(hero.x, hero.y, reach, (u) => {
    if (engine.getUnitTeam(u) === team) return;
    const d = Math.hypot(u.x - hero.x, u.y - hero.y);
    if (d < bestD || (d === bestD && best !== null && u.id < best.id)) { best = u; bestD = d; }
  });
  return best;
}

/** The player's [V]. Someone further off gets a run-up first. */
export function kickOnCommand(engine: GameEngine, hero: UnitEntity): boolean {
  const target = kickReady(hero) ? kickTarget(engine, hero, RUN_UP) : null;
  if (!target) return false;
  if (flyingKick(engine, hero, target)) return true;
  hero.order = { type: 'attack_unit', targetEntityId: target.id };
  hero.rush = { targetId: target.id, until: engine.tick + 7 * SIM_TICKS_PER_SECOND };
  engine.computeUnitPath(hero, target.x, target.y);
  return true;
}

/** Closing in for a kick he was told to make. Any other order ends it. */
function rushing(engine: GameEngine, hero: UnitEntity): boolean {
  const r = hero.rush;
  if (!r) return false;
  const target = engine.units.get(r.targetId);
  if (!target || target.garrisonedInId !== null || engine.tick > r.until || !kickReady(hero) ||
    hero.order.type !== 'attack_unit' || hero.order.targetEntityId !== r.targetId) {
    hero.rush = undefined;
    return false;
  }
  if (Math.hypot(target.x - hero.x, target.y - hero.y) <= KICK_REACH - 0.4 && flyingKick(engine, hero, target)) return true;
  if (hero.pathIndex >= hero.path.length || (engine.tick + hero.id) % 8 === 0) engine.computeUnitPath(hero, target.x, target.y);
  return true;
}

/** The player's [T]: off the horse, or whistle for it. A second whistle sends it back to grazing. */
export function toggleSaddle(engine: GameEngine, hero: UnitEntity): boolean {
  if (hero.leap || hero.garrisonedInId !== null) return false;
  hero.rush = undefined;
  if (hero.type === HERO) {
    const near = kickReady(hero) ? kickTarget(engine, hero, KICK_REACH) : null;
    if (near && flyingKick(engine, hero, near)) return true;
    // Nobody to kick, so he just gets down.
    hero.order = { type: 'idle' };
    dismount(engine, hero, [Math.PI / 2, -Math.PI / 2, Math.PI, 0]);
    return true;
  }
  hero.steed ??= { x: hero.x, y: hero.y, prevX: hero.x, prevY: hero.y, facing: hero.facing, called: false, path: [], pathIndex: 0 };
  hero.steed.called = !hero.steed.called;
  if (hero.steed.called) engine.emitSound('horse_call', hero.x, hero.y, 0.9);
  return true;
}

/** Movement phase: carry him through the air. The ground passes only while he is off it. */
export function flyLeap(hero: UnitEntity, dt: number): void {
  const l = hero.leap!, hop = l.hop ?? 0;
  l.time = Math.min(l.duration, l.time + dt);
  const [off, on] = l.kind === 'kick' ? [KICK.off[hop], KICK.on[hop]] : [LEAP_SPRING * l.duration, LEAP_LAND * l.duration];
  const s = clamp((l.time - off) / (on - off), 0, 1);
  hero.x = l.fromX + (l.toX - l.fromX) * s;
  hero.y = l.fromY + (l.toY - l.fromY) * s;
  hero.animState = 'leap';
}

/** Movement phase: the horse grazes, keeps up at a distance, or gallops in when called. */
export function moveSteed(engine: GameEngine, hero: UnitEntity, dt: number): void {
  const s = hero.steed!;
  s.prevX = s.x;
  s.prevY = s.y;
  const d = Math.hypot(hero.x - s.x, hero.y - s.y);
  const stop = s.called ? MOUNT_REACH * 0.8 : FOLLOW_NEAR;
  if (hero.garrisonedInId !== null || hero.leap || d <= stop) {
    s.path = [];
    s.pathIndex = 0;
    return;
  }
  const moving = s.pathIndex < s.path.length;
  if ((moving || s.called || d > FOLLOW_FAR) && (!moving || (engine.tick + hero.id) % 10 === 0)) {
    s.path = engine.pathfinder.findPath(s.x, s.y, hero.x, hero.y, { maxIterations: 2200, clearance: 0.3, allowGates: true, smooth: true });
    s.pathIndex = 0;
  }
  let step = (s.called ? 3.5 : 2.1) * dt;
  while (step > 0 && s.pathIndex < s.path.length) {
    const p = s.path[s.pathIndex], dx = p.x - s.x, dy = p.y - s.y, left = Math.hypot(dx, dy);
    if (left > 0.02) s.facing = Math.atan2(dy, dx);
    if (left <= step) {
      s.x = p.x;
      s.y = p.y;
      s.pathIndex++;
    } else {
      s.x += (dx / left) * step;
      s.y += (dy / left) * step;
    }
    step -= left;
  }
}

/** Pick up the march a unit was on before it was thrown or jumped. */
function marchOn(engine: GameEngine, u: UnitEntity): void {
  const o = u.order;
  u.path = [];
  u.pathIndex = 0;
  if ((o.type !== 'move' && o.type !== 'attack_move' && o.type !== 'patrol') || o.targetX === undefined || o.targetY === undefined) return;
  engine.computeUnitPath(u, o.targetX, o.targetY);
  if (!u.path.length && o.type !== 'patrol') {
    u.order = { type: 'idle' };
    u.idleSinceTick = engine.tick;
  }
}

/** Movement phase: thrown men slide until something stops them. */
export function slide(engine: GameEngine, u: UnitEntity): void {
  const s = u.shove!;
  const x = u.x + s.dx / s.ticks, y = u.y + s.dy / s.ticks;
  const blocked = !engine.canStand(u, x, y);
  if (!blocked) {
    u.x = x;
    u.y = y;
    s.dx -= s.dx / s.ticks;
    s.dy -= s.dy / s.ticks;
  }
  if (--s.ticks <= 0 || blocked) {
    u.shove = undefined;
    marchOn(engine, u);
  }
}

function connect(engine: GameEngine, combat: CombatSystem, hero: UnitEntity, l: HeroLeap): void {
  const player = engine.players[hero.ownerId];
  const force = resolveUnitStats(player, HERO_FOOT).attack * 2 + 6 + getVeterancyInfo(hero.kills).attackBonus;
  const x = hero.x + Math.cos(hero.facing) * 0.6, y = hero.y + Math.sin(hero.facing) * 0.6;
  const hit: UnitEntity[] = [];
  engine.forEachUnitInRadius(x, y, THROWN_WITHIN + 0.4, (u) => {
    if (engine.getUnitTeam(u) === player.team) return;
    if (u.id === l.targetId || Math.hypot(u.x - x, u.y - y) <= THROWN_WITHIN) hit.push(u);
  });
  for (const u of hit) {
    const def = UNITS[u.type], marked = u.id === l.targetId;
    const defFactionId = u.npc ? u.npc.factionId : u.ownerId;
    const armor = engine.getResolvedUnitStats(defFactionId, u.type).meleeArmor + getVeterancyInfo(u.kills).armorBonus;
    const damage = calculateDamage(marked ? force : force * 0.5, armor, {}, def.armorClasses,
      engine.getElevationAt(hero.x, hero.y), engine.getElevationAt(u.x, u.y));
    if (def.category !== 'siege') {
      const away = Math.atan2(u.y - hero.y, u.x - hero.x) || hero.facing;
      const far = (marked ? 1.35 : 0.85) * (def.category === 'cavalry' ? 0.6 : 1);
      u.shove = { dx: Math.cos(away) * far, dy: Math.sin(away) * far, ticks: 6 };
      u.stunUntil = engine.tick + 28;
      u.attackCooldown = Math.max(u.attackCooldown, 0.9);
    }
    combat.applyDamageToUnit(engine, u, damage, hero.ownerId, hero.id);
  }
  engine.addEffect('kick_impact', x, y, '#ffd98a', undefined, 14, { angle: hero.facing, size: hit.length > 1 ? 1.5 : 1.15 });
  engine.emitSound('hero_kick', x, y, 0.9);
}

function touchDown(engine: GameEngine, hero: UnitEntity, l: HeroLeap): void {
  hero.leap = undefined;
  hero.animState = 'idle';
  hero.homeX = hero.x;
  hero.homeY = hero.y;
  if (l.kind === 'vault' && hero.steed) {
    hero.x = hero.prevX = hero.steed.x;
    hero.y = hero.prevY = hero.steed.y;
    hero.facing = hero.steed.facing;
    hero.steed = undefined;
    become(engine, hero, HERO);
    hero.attackCooldown = Math.max(hero.attackCooldown, 0.35);
  } else if (l.kind === 'kick') {
    // Straight into the next man, unless he was told to go elsewhere meanwhile.
    hero.attackCooldown = 0.12;
    const target = engine.units.get(l.targetId ?? -1);
    if (target && (hero.order.type === 'idle' || hero.order.type === 'attack_unit')) {
      hero.order = { ...hero.order, type: 'attack_unit', targetEntityId: target.id };
    }
  }
  marchOn(engine, hero);
}

/** Combat phase. True while he is in the air and can do nothing else. */
export function updateHero(engine: GameEngine, combat: CombatSystem, hero: UnitEntity): boolean {
  if (!isHero(hero.type)) return false;
  if (hero.hp < hero.maxHp && engine.tick % 20 === 0 && engine.tick - hero.lastDamagedTick > 8 * SIM_TICKS_PER_SECOND) {
    hero.hp = Math.min(hero.maxHp, hero.hp + 1 + (engine.players[hero.ownerId]?.age ?? 0) * 0.5);
  }
  const l = hero.leap;
  if (l) {
    const now = l.time + 1e-6;
    if (l.kind === 'kick') {
      const hop = l.hop ?? 0;
      if (hop < 2 && now >= KICK.on[hop]) {
        l.hop = hop + 1;
        aim(engine, hero, l);
      } else if (hop === 2 && !l.struck && now >= KICK.on[2]) {
        l.struck = true;
        connect(engine, combat, hero, l);
      }
    }
    // Off the horse to kick somebody: the crouch he lands in is the crouch he hops from.
    const next = l.kind === 'hop' && l.targetId !== undefined && now >= l.duration * LEAP_LAND ? engine.units.get(l.targetId) : undefined;
    if (next && next.garrisonedInId === null) startKick(engine, hero, next);
    else if (now >= l.duration) touchDown(engine, hero, l);
    return true;
  }
  if (rushing(engine, hero)) return true;
  if (hero.steed?.called && Math.hypot(hero.steed.x - hero.x, hero.steed.y - hero.y) <= MOUNT_REACH) {
    spring(engine, hero, 'vault', hero.steed.x, hero.steed.y);
    return true;
  }
  // Left to himself he kicks whenever he can: at a crowd round his horse, or to close with a man on foot.
  const riding = hero.type === HERO, order = hero.order.type;
  const free = order === 'idle' || order === 'attack_unit' || order === 'attack_move' || order === 'patrol';
  const willing = hero.stance === 'aggressive' || (!riding && hero.stance === 'defensive');
  if (free && willing && !hero.steed?.called && kickReady(hero) && (engine.tick + hero.id) % 3 === 0) {
    const target = kickTarget(engine, hero, riding ? CROWDED : KICK_REACH);
    if (target && flyingKick(engine, hero, target)) return true;
  }
  return false;
}
