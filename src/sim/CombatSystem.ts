// Authentic Age of Empires II Combat System:
// Armor classes & bonus damage, +25%/-25% elevation damage, Ballistics lead targeting,
// Chemistry fire arrows, Mangonel/Onager/Warwolf splash, Trebuchet pack/unpack,
// Building defensive volleys + Murder Holes, Monk healing/conversion/relics,
// Unit AI stances, and Wild Boar aggro.
// Pure TypeScript with zero DOM or rendering imports.

import { advanceMomentum, resolveImpact, braced } from './Momentum';
import {
  getVeterancyInfo,
  getVeterancyRank,
  isAbilityActive,
  isInspired,
  resolveDirectionalCombat,
} from './Tactics';
import { alertNpcDanger } from './NpcSystem';

/** Target priority tier: 0 = armed military, 1 = villagers/monks/trade, 2 = unarmed town NPCs. */
function targetThreatTier(u: UnitEntity): number {
  if (u.npc) return 2;
  if (u.type === 'villager' || u.type === 'monk' || u.type === 'trade_cart') return 1;
  return 0;
}
import type {
  ArmorClass,
  BuildingEntity,
  BuildingTypeId,
  PlayerState,
  ProjectileEntity,
  ResourceNodeEntity,
  UnitEntity,
} from '../core/types';
import { BUILDINGS, HERO, UNITS, canAttackGround, isHero } from './GameData';
import type { GameEngine } from './GameEngine';
import { shout, updateHero, volleyAims } from './Hero';
import { FALL_TICKS, SLAP_CYCLE, SLAP_HIT, slapImpact, slapReady, slapRecovery } from './Slap';
import {
  getEffectiveBonusDamage,
  hasTech,
  resolveBuildingStats,
  resolveUnitStats,
} from './ProductionSystem';

const TREBUCHET_PACK_TIME = 5.0; // seconds to pack or unpack
const DEFENSIVE_LEASH_DISTANCE = 8.0; // tiles from homeX/homeY
const BOAR_SPEED = 1.15; // tiles/sec
const BOAR_ATTACK_DAMAGE = 7;
const BOAR_ATTACK_RELOAD = 1.8;
const BOAR_LEASH_DISTANCE = 14.0;
const MONK_HEAL_RATE = 2.5; // HP/sec
const MONK_HEAL_RANGE = 4.0;
const MONK_BASE_FAITH_REGEN = 4.0; // faith/sec (25s full recharge; +50% with Illumination)
const MONK_BASE_CONVERT_RATE = 18.0; // progress/sec (~5.5s conversion)

const UNCONVERTIBLE_BUILDINGS: ReadonlySet<BuildingTypeId> = new Set([
  'town_center',
  'castle',
  'monastery',
  'mahalle_camii',
  'wonder',
  'farm',
  'palisade_wall',
  'stone_wall',
  'gate',
]);

/**
 * Authentic Age of Empires II damage calculation:
 *   baseDmg  = max(0, attackerAttack - defenderArmor)
 *   bonusDmg = sum over defenderArmorClasses of max(0, attackerBonusDamage[cls] ?? 0)
 *   elevMult = 1.25 (attacker higher), 0.75 (attacker lower), 1.0 (equal)
 *   final    = max(1, round((baseDmg + bonusDmg) * elevMult))
 */
export function calculateDamage(
  attackerAttack: number,
  defenderArmor: number,
  attackerBonusDamage: Partial<Record<ArmorClass, number>>,
  defenderArmorClasses: readonly ArmorClass[],
  attackerElevation: number,
  defenderElevation: number
): number {
  const baseDmg = Math.max(0, attackerAttack - defenderArmor);
  let bonusDmg = 0;
  for (let i = 0; i < defenderArmorClasses.length; i++) {
    const cls = defenderArmorClasses[i];
    const b = attackerBonusDamage[cls];
    if (b !== undefined && b > 0) {
      bonusDmg += b;
    }
  }

  let elevMult = 1.0;
  if (attackerElevation > defenderElevation) {
    elevMult = 1.25;
  } else if (attackerElevation < defenderElevation) {
    elevMult = 0.75;
  }

  return Math.max(1, Math.round((baseDmg + bonusDmg) * elevMult));
}

export class CombatSystem {
  private readonly boarCooldowns = new Map<number, number>();

  update(engine: GameEngine, dt: number): void {
    // Evaluate stance before resolving any strikes. A rider must see the
    // same bracing state regardless of entity insertion order.
    for (const u of engine.units.values()) advanceMomentum(u, dt, engine.tick);
    // 1. Update Trebuchet pack/unpack timers, Monk faith, unit combat orders & stances
    for (const unit of engine.units.values()) {
      if (unit.hitFlashTimer > 0) {
        unit.hitFlashTimer = Math.max(0, unit.hitFlashTimer - dt);
      }
      if (unit.attackCooldown > 0) {
        unit.attackCooldown = Math.max(0, unit.attackCooldown - dt);
      }
      if ((unit.abilityCooldown ?? 0) > 0) {
        unit.abilityCooldown = Math.max(0, (unit.abilityCooldown ?? 0) - dt);
      }
      if ((unit.hitRecoil ?? 0) > 0) {
        unit.hitRecoil = Math.max(0, (unit.hitRecoil ?? 0) - dt);
      }

      if (unit.garrisonedInId !== null) continue;

      if (unit.knockedDownAt !== undefined) {
        if (engine.tick - unit.knockedDownAt < FALL_TICKS) continue;
        unit.knockedDownAt = undefined;
      }
      if (unit.slap) {
        const { targetId, start, landed } = unit.slap;
        // Stay planted through the follow-through before pursuing a knocked-back
        // enemy. A new order can still interrupt the recovery.
        if (landed && unit.order.targetEntityId === targetId && engine.tick - start < SLAP_HIT + 7) continue;
        if (unit.shove || engine.tick - start >= SLAP_CYCLE ||
            (!landed && (unit.order.targetEntityId !== targetId ||
              (unit.order.type !== 'attack_unit' && unit.order.type !== 'attack_building')))) {
          unit.slap = undefined;
        }
      }

      let finishedPacking = false;
      if (unit.type === 'trebuchet') {
        finishedPacking = this.updateTrebuchetPacking(unit, dt);
      }

      if (unit.id === engine.directControlUnitId) {
        continue;
      }

      if (unit.type === 'monk') {
        this.updateMonk(engine, unit, dt);
        continue;
      }

      this.updateUnitCombat(engine, unit, dt, finishedPacking);
    }

    // 2. Update defensive building arrow volleys (TC, Towers, Castles) & building hit flash
    this.updateBuildingDefense(engine, dt);

    // 3. Update in-flight parabolic projectiles & resolve impacts / splash
    this.updateProjectiles(engine, dt);

    // 4. Update Wild Boar aggro & melee retaliation
    this.updateWildBoars(engine, dt);
  }

  // --- Trebuchet Pack / Unpack ---
  private updateTrebuchetPacking(unit: UnitEntity, dt: number): boolean {
    if (unit.packed === undefined) {
      unit.packed = true;
    }
    if ((unit.packTimer ?? 0) > 0) {
      unit.packTimer = Math.max(0, (unit.packTimer ?? 0) - dt);
      unit.path = [];
      unit.pathIndex = 0;
      unit.animState = 'build';
      if (unit.packTimer <= 0) {
        unit.packTimer = 0;
        unit.packed = !unit.packed;
        unit.animState = 'idle';
        return true;
      }
    }
    return false;
  }

  startTrebuchetTogglePack(unit: UnitEntity): void {
    if (unit.type !== 'trebuchet') return;
    if (unit.packed === undefined) unit.packed = true;
    if ((unit.packTimer ?? 0) > 0) return; // already transitioning
    unit.packTimer = TREBUCHET_PACK_TIME;
    unit.path = [];
    unit.pathIndex = 0;
  }

  // --- Monk Mechanics: Faith, Healing, Conversion, Relics ---
  private updateMonk(engine: GameEngine, unit: UnitEntity, dt: number): void {
    const player = engine.players[unit.ownerId];
    if (!player) return;

    // Recharge Faith
    if (unit.faith < 100) {
      const regenRate = hasTech(player, 'illumination')
        ? MONK_BASE_FAITH_REGEN * 1.5
        : MONK_BASE_FAITH_REGEN;
      unit.faith = Math.min(100, unit.faith + regenRate * dt);
    }

    switch (unit.order.type) {
      case 'pickup_relic':
        this.updateMonkPickupRelic(engine, unit);
        return;
      case 'deposit_relic':
        this.updateMonkDepositRelic(engine, unit);
        return;
      case 'heal':
        this.updateMonkHeal(engine, unit, dt);
        return;
      case 'convert':
        this.updateMonkConvert(engine, unit, player, dt);
        return;
      case 'idle': {
        unit.conversionProgress = 0;
        // Auto-heal injured nearby friendly non-siege unit within 4.5 tiles
        if (engine.tick % 5 === 0) {
          const injured = this.findNearestInjuredAlly(engine, unit, 4.5);
          if (injured) {
            unit.order = {
              type: 'heal',
              targetEntityId: injured.id,
              targetX: injured.x,
              targetY: injured.y,
            };
          }
        }
        return;
      }
      default:
        unit.conversionProgress = 0;
        return;
    }
  }

  private updateMonkPickupRelic(engine: GameEngine, unit: UnitEntity): void {
    if (unit.carryingRelic) {
      this.sendMonkToNearestMonastery(engine, unit);
      return;
    }

    const relicId = unit.order.targetEntityId;
    const relic = relicId !== undefined ? engine.resources.get(relicId) : undefined;
    if (!relic || relic.depleted || relic.type !== 'relic') {
      unit.order = { type: 'idle' };
      unit.path = [];
      return;
    }

    const dist = Math.hypot(relic.x - unit.x, relic.y - unit.y);
    if (dist > 1.25) {
      if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
        engine.computeUnitPath(unit, relic.x, relic.y);
      }
      return;
    }

    // Pick up relic
    engine.removeResourceNode(relic);
    unit.carryingRelic = true;
    unit.path = [];
    unit.pathIndex = 0;
    engine.emitSound('relic_pickup', unit.x, unit.y, 0.85);
    engine.addEffect('convert_flash', unit.x, unit.y, '#facc15', 'Relic', 24);

    // Automatically deliver to nearest Monastery
    this.sendMonkToNearestMonastery(engine, unit);
  }

  private sendMonkToNearestMonastery(engine: GameEngine, unit: UnitEntity): void {
    let best: BuildingEntity | null = null;
    let bestDist = Infinity;

    for (const b of engine.buildings.values()) {
      if (b.ownerId !== unit.ownerId || !b.constructed || b.type !== 'monastery') continue;
      const d = engine.distToBuildingEdge(unit.x, unit.y, b);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }

    if (best) {
      unit.order = {
        type: 'deposit_relic',
        targetEntityId: best.id,
        targetX: best.tileX + best.size * 0.5,
        targetY: best.tileY + best.sizeY * 0.5,
      };
      const pt = engine.findApproachPointForBuilding(unit.x, unit.y, best);
      engine.computeUnitPath(unit, pt.x, pt.y);
    } else {
      unit.order = { type: 'idle' };
    }
  }

  private updateMonkDepositRelic(engine: GameEngine, unit: UnitEntity): void {
    if (!unit.carryingRelic) {
      unit.order = { type: 'idle' };
      return;
    }

    const bldgId = unit.order.targetEntityId;
    const monastery = bldgId !== undefined ? engine.buildings.get(bldgId) : undefined;
    if (!monastery || monastery.ownerId !== unit.ownerId || !monastery.constructed || monastery.type !== 'monastery') {
      this.sendMonkToNearestMonastery(engine, unit);
      return;
    }

    const edgeDist = engine.distToBuildingEdge(unit.x, unit.y, monastery);
    if (edgeDist > 1.4) {
      if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
        const pt = engine.findApproachPointForBuilding(unit.x, unit.y, monastery);
        engine.computeUnitPath(unit, pt.x, pt.y);
      }
      return;
    }

    unit.carryingRelic = false;
    monastery.relicsGarrisoned++;
    engine.recalculatePlayerRelics(unit.ownerId);

    const mx = monastery.tileX + monastery.size * 0.5;
    const my = monastery.tileY + monastery.sizeY * 0.5;
    engine.emitSound('relic_pickup', mx, my, 0.9);
    engine.addEffect('resource_dropoff', mx, my, '#facc15', 'Relic Garrisoned!', 35);
    engine.addAlert(
      `${engine.players[unit.ownerId].name} garrisoned a Relic!`,
      'info',
      mx,
      my
    );

    unit.order = { type: 'idle' };
    unit.path = [];
    unit.animState = 'idle';
  }

  private updateMonkHeal(engine: GameEngine, unit: UnitEntity, dt: number): void {
    const targetId = unit.order.targetEntityId;
    const target = targetId !== undefined ? engine.units.get(targetId) : undefined;
    if (
      !target ||
      target.garrisonedInId !== null ||
      target.ownerId !== unit.ownerId ||
      target.hp >= target.maxHp ||
      UNITS[target.type].category === 'siege'
    ) {
      unit.order = { type: 'idle' };
      unit.path = [];
      unit.animState = 'idle';
      return;
    }

    const dist = Math.hypot(target.x - unit.x, target.y - unit.y);
    if (dist > MONK_HEAL_RANGE) {
      if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
        engine.computeUnitPath(unit, target.x, target.y);
      }
      return;
    }

    unit.path = [];
    unit.pathIndex = 0;
    unit.facing = Math.atan2(target.y - unit.y, target.x - unit.x);
    unit.animState = 'attack';
    target.hp = Math.min(target.maxHp, target.hp + MONK_HEAL_RATE * dt);
    target.inspiredUntil = Math.max(target.inspiredUntil ?? 0, engine.tick + 40);

    if (engine.tick % 12 === 0) {
      engine.addEffect('heal_spark', target.x, target.y, '#4ade80', undefined, 12);
    }
  }

  private updateMonkConvert(
    engine: GameEngine,
    unit: UnitEntity,
    player: PlayerState,
    dt: number
  ): void {
    const targetId = unit.order.targetEntityId;
    if (targetId === undefined) {
      unit.order = { type: 'idle' };
      unit.conversionProgress = 0;
      return;
    }

    const resolved = resolveUnitStats(player, unit.type);
    const hasRedemption = hasTech(player, 'redemption');

    // Case A: Converting an enemy Unit
    const targetUnit = engine.units.get(targetId);
    if (targetUnit && targetUnit.garrisonedInId === null) {
      if (targetUnit.npc) {
        unit.order = { type: 'idle' };
        unit.conversionProgress = 0;
        return;
      }
      const targetPlayer = engine.players[targetUnit.ownerId];
      if (!targetPlayer || targetPlayer.team === player.team) {
        unit.order = { type: 'idle' };
        unit.conversionProgress = 0;
        return;
      }

      const targetDef = UNITS[targetUnit.type];
      // Nobody talks a hero into changing sides.
      if (isHero(targetUnit.type)) {
        unit.order = { type: 'idle' };
        unit.conversionProgress = 0;
        return;
      }
      // Siege units require Redemption to convert
      if (targetDef.category === 'siege' && !hasRedemption) {
        unit.order = { type: 'idle' };
        unit.conversionProgress = 0;
        return;
      }

      const convertRange = targetDef.category === 'siege' ? 1.5 : resolved.range;
      const dist = Math.hypot(targetUnit.x - unit.x, targetUnit.y - unit.y);
      if (dist > convertRange) {
        unit.conversionProgress = Math.max(0, unit.conversionProgress - 10 * dt);
        const pathEmpty = unit.path.length === 0 || unit.pathIndex >= unit.path.length;
        if (pathEmpty) {
          engine.computeUnitPath(unit, targetUnit.x, targetUnit.y);
        } else if ((engine.tick + unit.id) % 12 === 0) {
          const dest = unit.path[unit.path.length - 1];
          const dx = dest.x - targetUnit.x;
          const dy = dest.y - targetUnit.y;
          if (dx * dx + dy * dy > 0.72) {
            engine.computeUnitPath(unit, targetUnit.x, targetUnit.y);
          }
        }
        return;
      }

      unit.path = [];
      unit.pathIndex = 0;
      unit.facing = Math.atan2(targetUnit.y - unit.y, targetUnit.x - unit.x);

      // Wait until faith is full before channeling
      if (unit.faith < 100) {
        unit.animState = 'idle';
        return;
      }

      unit.animState = 'attack';
      // Scout Cavalry & Light Cavalry resist conversion
      const resistMult =
        targetUnit.type === 'scout_cavalry' || targetUnit.type === 'light_cavalry'
          ? 0.5
          : 1.0;
      unit.conversionProgress += MONK_BASE_CONVERT_RATE * resistMult * dt;

      if (engine.tick % 10 === 0) {
        engine.addEffect('convert_flash', targetUnit.x, targetUnit.y, '#c084fc', undefined, 10);
      }

      if (unit.conversionProgress >= 100) {
        const oldOwnerId = targetUnit.ownerId;
        targetUnit.ownerId = unit.ownerId;
        targetUnit.order = { type: 'idle' };
        targetUnit.path = [];
        targetUnit.pathIndex = 0;
        targetUnit.homeX = targetUnit.x;
        targetUnit.homeY = targetUnit.y;
        targetUnit.conversionProgress = 0;

        unit.conversionProgress = 0;
        unit.faith = 0;
        unit.order = { type: 'idle' };
        unit.animState = 'idle';

        engine.recalculatePlayerPop(oldOwnerId);
        engine.recalculatePlayerPop(unit.ownerId);

        engine.emitSound('convert', targetUnit.x, targetUnit.y, 0.9);
        engine.addEffect('convert_flash', targetUnit.x, targetUnit.y, '#a855f7', 'Converted!', 30);

        if (oldOwnerId === engine.humanPlayerId) {
          engine.addAlert(
            `One of your ${targetDef.name}s was converted!`,
            'danger',
            targetUnit.x,
            targetUnit.y
          );
        }
      }
      return;
    }

    // Case B: Converting an enemy Building (requires Redemption)
    const targetBldg = engine.buildings.get(targetId);
    if (targetBldg && hasRedemption) {
      const targetPlayer = engine.players[targetBldg.ownerId];
      if (
        !targetPlayer ||
        targetPlayer.team === player.team ||
        !targetBldg.constructed ||
        UNCONVERTIBLE_BUILDINGS.has(targetBldg.type)
      ) {
        unit.order = { type: 'idle' };
        unit.conversionProgress = 0;
        return;
      }

      const edgeDist = engine.distToBuildingEdge(unit.x, unit.y, targetBldg);
      if (edgeDist > 1.55) {
        unit.conversionProgress = Math.max(0, unit.conversionProgress - 10 * dt);
        if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
          const pt = engine.findApproachPointForBuilding(unit.x, unit.y, targetBldg);
          engine.computeUnitPath(unit, pt.x, pt.y);
        }
        return;
      }

      unit.path = [];
      unit.pathIndex = 0;
      const bx = targetBldg.tileX + targetBldg.size * 0.5;
      const by = targetBldg.tileY + targetBldg.sizeY * 0.5;
      unit.facing = Math.atan2(by - unit.y, bx - unit.x);

      if (unit.faith < 100) {
        unit.animState = 'idle';
        return;
      }

      unit.animState = 'attack';
      unit.conversionProgress += MONK_BASE_CONVERT_RATE * 0.75 * dt;

      if (engine.tick % 10 === 0) {
        engine.addEffect('convert_flash', bx, by, '#c084fc', undefined, 10);
      }

      if (unit.conversionProgress >= 100) {
        const oldOwnerId = targetBldg.ownerId;
        // Cancel any queued items from previous owner
        targetBldg.queue = [];
        targetBldg.ownerId = unit.ownerId;

        unit.conversionProgress = 0;
        unit.faith = 0;
        unit.order = { type: 'idle' };
        unit.animState = 'idle';

        engine.recalculatePlayerPop(oldOwnerId);
        engine.recalculatePlayerPop(unit.ownerId);

        engine.emitSound('convert', bx, by, 0.9);
        engine.addEffect('convert_flash', bx, by, '#a855f7', 'Converted!', 35);

        if (oldOwnerId === engine.humanPlayerId) {
          engine.addAlert(
            `Your ${BUILDINGS[targetBldg.type].name} was converted!`,
            'danger',
            bx,
            by
          );
        }
      }
      return;
    }

    unit.order = { type: 'idle' };
    unit.conversionProgress = 0;
  }

  private findNearestInjuredAlly(
    engine: GameEngine,
    monk: UnitEntity,
    radius: number
  ): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestDistSq = radius * radius;
    const mx = monk.x;
    const my = monk.y;

    engine.forEachUnitInRadius(mx, my, radius, (u) => {
      if (u.id === monk.id) return;
      if (u.ownerId !== monk.ownerId) return;
      if (u.hp >= u.maxHp) return;
      if (UNITS[u.type].category === 'siege') return;

      const dx = u.x - mx;
      const dy = u.y - my;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq || (dSq === bestDistSq && best !== null && u.id < best.id)) {
        bestDistSq = dSq;
        best = u;
      }
    });
    return best;
  }

  // --- Standard Military / Villager Combat & AI Stances ---
  private updateUnitCombat(
    engine: GameEngine,
    unit: UnitEntity,
    dt: number,
    finishedPacking = false
  ): void {
    const player = engine.players[unit.ownerId];
    if (!player) return;

    const def = UNITS[unit.type];
    if (def.attack <= 0) return;
    if (unit.shove || updateHero(engine, this, unit)) return;

    // Trebuchet mid-pack/unpack cannot attack or move
    if (unit.type === 'trebuchet' && (unit.packTimer ?? 0) > 0) {
      return;
    }

    // Defensive stance leash: return to homeX/homeY if pulled > 8 tiles away while chasing
    if (
      unit.stance === 'defensive' &&
      (unit.order.type === 'attack_unit' || unit.order.type === 'attack_building')
    ) {
      const distHome = Math.hypot(unit.x - unit.homeX, unit.y - unit.homeY);
      if (distHome > DEFENSIVE_LEASH_DISTANCE) {
        unit.order = {
          type: 'move',
          targetX: unit.homeX,
          targetY: unit.homeY,
        };
        engine.computeUnitPath(unit, unit.homeX, unit.homeY);
        return;
      }
    }

    // Explicit unit/building/ground attack orders
    if (unit.order.type === 'attack_unit') {
      this.executeAttackUnit(engine, unit, player);
      return;
    }

    if (unit.order.type === 'attack_building') {
      this.executeAttackBuilding(engine, unit, player);
      return;
    }

    if (unit.order.type === 'attack_ground') {
      this.executeAttackGround(engine, unit, player, finishedPacking);
      return;
    }

    // Villagers do not auto-aggro enemies when idle/moving
    if (unit.type === 'villager') return;

    // Stance 'no_attack' never auto-acquires
    if (unit.stance === 'no_attack') return;

    // Auto-acquire enemies during idle, attack_move, or patrol (staggered by unit.id)
    if (
      unit.order.type === 'idle' ||
      unit.order.type === 'attack_move' ||
      unit.order.type === 'patrol'
    ) {
      const scanInterval = unit.order.type === 'idle' ? 5 : 4;
      if ((engine.tick + unit.id) % scanInterval !== 0) return;

      const resolved = resolveUnitStats(player, unit.type);
      const scanRange =
        unit.stance === 'stand_ground'
          ? resolved.range + (def.projectileType === 'none' ? def.radius + .6 : 0)
          : unit.stance === 'defensive'
            ? Math.min(resolved.los, 6.5)
            : Math.max(resolved.los, resolved.range) + 1.0;

      // Packed trebuchet only auto-acquires when idle if unpacked or within attack_move
      if (unit.type === 'trebuchet' && unit.packed && unit.order.type === 'idle') {
        return;
      }

      // Battering Rams / Capped Rams prioritize nearby enemy buildings over mobile units
      const preferBuilding =
        unit.type === 'battering_ram' || unit.type === 'capped_ram';
      if (preferBuilding) {
        const targetBldgFirst = this.findNearestEnemyBuilding(
          engine,
          unit,
          player.team,
          scanRange,
          resolved.minRange
        );
        if (targetBldgFirst) {
          if (unit.stance === 'stand_ground') {
            this.tryStrikeBuilding(engine, unit, player, targetBldgFirst);
          } else {
            unit.order = {
              type: 'attack_building',
              targetEntityId: targetBldgFirst.id,
              targetX: unit.order.targetX,
              targetY: unit.order.targetY,
              patrolOriginX: unit.order.patrolOriginX,
              patrolOriginY: unit.order.patrolOriginY,
            };
          }
          return;
        }
      }

      const targetUnit = this.findNearestEnemyUnit(
        engine,
        unit,
        player.team,
        scanRange,
        resolved.minRange
      );
      if (targetUnit) {
        if (unit.stance === 'stand_ground') {
          if (def.projectileType === 'none' &&
            Math.hypot(unit.x-targetUnit.x,unit.y-targetUnit.y) > resolved.range + def.radius + UNITS[targetUnit.type].radius) return;
          this.tryStrikeUnit(engine, unit, player, targetUnit);
        } else {
          // If attack_move or patrol, engage target directly (or remember attack_move destination)
          unit.order = {
            type: 'attack_unit',
            targetEntityId: targetUnit.id,
            targetX: unit.order.targetX,
            targetY: unit.order.targetY,
            patrolOriginX: unit.order.patrolOriginX,
            patrolOriginY: unit.order.patrolOriginY,
          };
        }
        return;
      }

      // If no enemy units, scan for enemy buildings (skip if Ram already scanned buildings above)
      if (!preferBuilding) {
        const targetBldg = this.findNearestEnemyBuilding(
          engine,
          unit,
          player.team,
          scanRange,
          resolved.minRange
        );
        if (targetBldg) {
          if (unit.stance === 'stand_ground') {
            this.tryStrikeBuilding(engine, unit, player, targetBldg);
          } else {
            unit.order = {
              type: 'attack_building',
              targetEntityId: targetBldg.id,
              targetX: unit.order.targetX,
              targetY: unit.order.targetY,
              patrolOriginX: unit.order.patrolOriginX,
              patrolOriginY: unit.order.patrolOriginY,
            };
          }
        }
      }
    }

    void dt;
  }

  private executeAttackUnit(
    engine: GameEngine,
    unit: UnitEntity,
    player: PlayerState
  ): void {
    const targetId = unit.order.targetEntityId;
    const target = targetId !== undefined ? engine.units.get(targetId) : undefined;

    if (
      !target ||
      target.garrisonedInId !== null ||
      engine.getUnitTeam(target) === player.team
    ) {
      this.resumeAfterTargetLost(engine, unit);
      return;
    }

    const resolved = resolveUnitStats(player, unit.type);
    const dx = target.x - unit.x;
    const dy = target.y - unit.y;
    const dist = Math.hypot(dx, dy);
    const effectiveReach = resolved.range + UNITS[unit.type].radius + UNITS[target.type].radius;
    if (dist > effectiveReach && unit.slap && !unit.slap.landed) unit.slap = undefined;

    // Stand ground: attack only if in range
    if (unit.stance === 'stand_ground') {
      if (dist <= effectiveReach && dist >= resolved.minRange) {
        this.tryStrikeUnit(engine, unit, player, target);
      } else {
        unit.order = { type: 'idle' };
        unit.animState = 'idle';
      }
      return;
    }

    // Trebuchet pack/unpack handling
    if (unit.type === 'trebuchet') {
      if (dist <= resolved.range && dist >= resolved.minRange) {
        unit.path = [];
        unit.pathIndex = 0;
        if (unit.packed) {
          this.startTrebuchetTogglePack(unit);
          return;
        }
        this.tryStrikeUnit(engine, unit, player, target);
        return;
      } else {
        // Out of range: pack up if unpacked, then move closer
        if (!unit.packed) {
          this.startTrebuchetTogglePack(unit);
          return;
        }
        const pathEmpty = unit.path.length === 0 || unit.pathIndex >= unit.path.length;
        if (pathEmpty) {
          engine.computeUnitPath(unit, target.x, target.y);
        } else if ((engine.tick + unit.id) % 16 === 0) {
          const dest = unit.path[unit.path.length - 1];
          const ddx = dest.x - target.x;
          const ddy = dest.y - target.y;
          if (ddx * ddx + ddy * ddy > 1.0) {
            engine.computeUnitPath(unit, target.x, target.y);
          }
        }
        return;
      }
    }

    // Too close for minRange (e.g. Skirmisher / Mangonel): hold or back off slightly
    if (resolved.minRange > 0 && dist < resolved.minRange) {
      unit.animState = 'idle';
      // Try finding another valid target within [minRange, range]
      const alt = this.findNearestEnemyUnit(
        engine,
        unit,
        player.team,
        resolved.range,
        resolved.minRange
      );
      if (alt) {
        unit.order.targetEntityId = alt.id;
      }
      return;
    }

    if (dist > effectiveReach) {
      // Staggered repath toward moving target (skip A* if target stayed near current path endpoint!)
      const pathEmpty = unit.path.length === 0 || unit.pathIndex >= unit.path.length;
      if (pathEmpty) {
        engine.computeUnitPath(unit, target.x, target.y);
      } else if ((engine.tick + unit.id) % 10 === 0) {
        const dest = unit.path[unit.path.length - 1];
        const ddx = dest.x - target.x;
        const ddy = dest.y - target.y;
        if (ddx * ddx + ddy * ddy > 0.72) {
          engine.computeUnitPath(unit, target.x, target.y);
        }
      }
      return;
    }

    // In attack range!
    unit.path = [];
    unit.pathIndex = 0;
    this.tryStrikeUnit(engine, unit, player, target);
  }

  private executeAttackBuilding(
    engine: GameEngine,
    unit: UnitEntity,
    player: PlayerState
  ): void {
    const targetId = unit.order.targetEntityId;
    const bldg = targetId !== undefined ? engine.buildings.get(targetId) : undefined;

    if (!bldg || engine.players[bldg.ownerId]?.team === player.team) {
      this.resumeAfterTargetLost(engine, unit);
      return;
    }

    const resolved = resolveUnitStats(player, unit.type);
    const edgeDist = engine.distToBuildingEdge(unit.x, unit.y, bldg);
    const reach = resolved.range + UNITS[unit.type].radius + 0.2;
    if (edgeDist > reach && unit.slap && !unit.slap.landed) unit.slap = undefined;

    if (unit.stance === 'stand_ground') {
      if (edgeDist <= reach && edgeDist >= resolved.minRange) {
        this.tryStrikeBuilding(engine, unit, player, bldg);
      } else {
        unit.order = { type: 'idle' };
        unit.animState = 'idle';
      }
      return;
    }

    // Trebuchet pack/unpack handling
    if (unit.type === 'trebuchet') {
      if (edgeDist <= resolved.range && edgeDist >= resolved.minRange) {
        unit.path = [];
        unit.pathIndex = 0;
        if (unit.packed) {
          this.startTrebuchetTogglePack(unit);
          return;
        }
        this.tryStrikeBuilding(engine, unit, player, bldg);
        return;
      } else {
        if (!unit.packed) {
          this.startTrebuchetTogglePack(unit);
          return;
        }
        if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
          const pt = engine.findApproachPointForBuilding(unit.x, unit.y, bldg, unit);
          engine.computeUnitPath(unit, pt.x, pt.y);
        }
        return;
      }
    }

    if (resolved.minRange > 0 && edgeDist < resolved.minRange) {
      unit.animState = 'idle';
      return;
    }

    if (edgeDist > reach) {
      if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
        const pt = engine.findApproachPointForBuilding(unit.x, unit.y, bldg);
        engine.computeUnitPath(unit, pt.x, pt.y);
      }
      return;
    }

    unit.path = [];
    unit.pathIndex = 0;
    this.tryStrikeBuilding(engine, unit, player, bldg);
  }

  private executeAttackGround(
    engine: GameEngine,
    unit: UnitEntity,
    player: PlayerState,
    forceRepath = false
  ): void {
    const targetX = unit.order.targetX;
    const targetY = unit.order.targetY;
    if (!canAttackGround(unit.type) || targetX === undefined || targetY === undefined) {
      unit.order = { type: 'idle' };
      unit.path = [];
      unit.pathIndex = 0;
      unit.animState = 'idle';
      return;
    }

    const resolved = resolveUnitStats(player, unit.type);
    const dist = Math.hypot(targetX - unit.x, targetY - unit.y);
    const inRange = dist <= resolved.range && dist >= resolved.minRange;

    if (unit.stance === 'stand_ground') {
      if (inRange) {
        unit.path = [];
        unit.pathIndex = 0;
        if (unit.type === 'trebuchet' && unit.packed !== false) {
          this.startTrebuchetTogglePack(unit);
          return;
        }
        this.tryStrikeGround(engine, unit, player, targetX, targetY);
      } else {
        unit.order = { type: 'idle' };
        unit.path = [];
        unit.pathIndex = 0;
        unit.animState = 'idle';
      }
      return;
    }

    if (inRange) {
      unit.path = [];
      unit.pathIndex = 0;
      if (unit.type === 'trebuchet' && unit.packed !== false) {
        this.startTrebuchetTogglePack(unit);
        return;
      }
      this.tryStrikeGround(engine, unit, player, targetX, targetY);
      return;
    }

    // Reposition into valid firing band (packing first if unpacked Trebuchet)
    if (unit.type === 'trebuchet' && unit.packed === false) {
      this.startTrebuchetTogglePack(unit);
      return;
    }

    const pathEmpty = unit.path.length === 0 || unit.pathIndex >= unit.path.length;
    if (pathEmpty && (forceRepath || (engine.tick + unit.id) % 12 === 0)) {
      if (dist > resolved.range) {
        engine.computeUnitPath(unit, targetX, targetY);
      } else {
        const stand = engine.findAttackGroundBackoffPoint(
          unit,
          targetX,
          targetY,
          resolved.minRange,
          resolved.range
        );
        if (stand) {
          engine.computeUnitPath(unit, stand.x, stand.y);
        }
      }
    }

    if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
      unit.animState = 'idle';
    }
  }

  private tryStrikeGround(
    engine: GameEngine,
    attacker: UnitEntity,
    attackerPlayer: PlayerState,
    targetX: number,
    targetY: number
  ): void {
    attacker.facing = Math.atan2(targetY - attacker.y, targetX - attacker.x);
    attacker.animState = 'attack';

    if (attacker.attackCooldown > 0) return;

    const resolved = resolveUnitStats(attackerPlayer, attacker.type);
    const attVet = getVeterancyInfo(attacker.kills);
    const bonusDmg = getEffectiveBonusDamage(attackerPlayer, attacker.type, resolved.attack);
    let reload = resolved.reloadTime * attVet.reloadMult;
    if (isInspired(attacker, engine.tick)) {
      reload *= 0.88;
    }
    attacker.attackCooldown = reload;
    attacker.attackCount = (attacker.attackCount ?? 0) + 1;

    const attackerElev = engine.getElevationAt(attacker.x, attacker.y);
    this.spawnUnitProjectile(
      engine,
      attacker,
      attackerPlayer,
      targetX,
      targetY,
      null,
      0,
      0,
      resolved.attack + attVet.attackBonus,
      resolved.attackType,
      bonusDmg,
      attackerElev,
      false
    );
  }

  private resumeAfterTargetLost(engine: GameEngine, unit: UnitEntity): void {
    if (unit.slap && !unit.slap.landed) unit.slap = undefined;
    const resumeX = unit.order.targetX;
    const resumeY = unit.order.targetY;
    if (
      unit.order.patrolOriginX !== undefined &&
      unit.order.patrolOriginY !== undefined &&
      resumeX !== undefined &&
      resumeY !== undefined
    ) {
      unit.order = {
        type: 'patrol',
        targetX: resumeX,
        targetY: resumeY,
        patrolOriginX: unit.order.patrolOriginX,
        patrolOriginY: unit.order.patrolOriginY,
      };
      engine.computeUnitPath(unit, resumeX, resumeY);
      return;
    }
    if (resumeX !== undefined && resumeY !== undefined) {
      const d = Math.hypot(resumeX - unit.x, resumeY - unit.y);
      if (d > 2.5) {
        unit.order = {
          type: 'attack_move',
          targetX: resumeX,
          targetY: resumeY,
        };
        engine.computeUnitPath(unit, resumeX, resumeY);
        return;
      }
    }
    unit.order = { type: 'idle' };
    unit.path = [];
    unit.animState = 'idle';
  }

  private tryStrikeUnit(
    engine: GameEngine,
    attacker: UnitEntity,
    attackerPlayer: PlayerState,
    defender: UnitEntity
  ): void {
    const direction = Math.atan2(defender.y - attacker.y, defender.x - attacker.x);
    if (braced(attacker) && Math.cos(direction-attacker.facing)<.42) attacker.braceTime = 0;
    attacker.facing = direction;
    attacker.animState = 'attack';

    if (attacker.attackCooldown > 0) return;
    if (attacker.type === 'tokatci' && !slapReady(engine, attacker, defender)) return;

    const def = UNITS[attacker.type];
    const resolved = resolveUnitStats(attackerPlayer, attacker.type);
    const attVet = getVeterancyInfo(attacker.kills);
    const bonusDmg = getEffectiveBonusDamage(attackerPlayer, attacker.type, resolved.attack);
    let reload = resolved.reloadTime * attVet.reloadMult;
    if (isAbilityActive(attacker, engine.tick, 'volley_fire')) {
      reload *= 0.74;
    }
    if (isInspired(attacker, engine.tick)) {
      reload *= 0.88;
    }
    attacker.attackCooldown = attacker.type === 'tokatci' ? slapRecovery(reload) : reload;
    attacker.attackCount = (attacker.attackCount ?? 0) + 1;

    const attackerElev = engine.getElevationAt(attacker.x, attacker.y);

    if (attacker.type === HERO) {
      // Three arrows on one string, each with a man's name on it.
      if (engine.tick - (attacker.cryTick ?? -9999) > 400) shout(engine, attacker);
      for (const aim of volleyAims(engine, attacker, defender)) {
        this.spawnUnitProjectile(
          engine,
          attacker,
          attackerPlayer,
          aim.unit.x + aim.spreadX,
          aim.unit.y + aim.spreadY,
          aim.unit.id,
          aim.unit.vx,
          aim.unit.vy,
          resolved.attack + attVet.attackBonus,
          resolved.attackType,
          bonusDmg,
          attackerElev,
          false,
          aim.loft
        );
      }
    } else if (def.projectileType && def.projectileType !== 'none') {
      // Ranged projectile attack
      this.spawnUnitProjectile(
        engine,
        attacker,
        attackerPlayer,
        defender.x,
        defender.y,
        defender.id,
        defender.vx,
        defender.vy,
        resolved.attack + attVet.attackBonus,
        resolved.attackType,
        bonusDmg,
        attackerElev,
        false
      );
    } else {
      // Immediate melee hit
      const defFactionId = defender.npc ? defender.npc.factionId : defender.ownerId;
      const defStats = engine.getResolvedUnitStats(defFactionId, defender.type);
      const defVet = getVeterancyInfo(defender.kills);
      const armor =
        (resolved.attackType === 'melee' ? defStats.meleeArmor : defStats.pierceArmor) +
        defVet.armorBonus;
      const defenderElev = engine.getElevationAt(defender.x, defender.y);

      const dmg = calculateDamage(
        resolved.attack + attVet.attackBonus,
        armor,
        bonusDmg,
        UNITS[defender.type].armorClasses,
        attackerElev,
        defenderElev
      );

      const impact = resolveImpact(attacker, defender, dmg);
      attacker.chargeRun = 0;
      if (impact.kind) {
        const blocked = impact.kind === 'brace';
        attacker.chargeUntil = engine.tick + 8;
        engine.addEffect(impact.kind, defender.x, defender.y,
          blocked ? '#92e8ff' : '#ffda84', blocked ? 'Braced' : 'Charge', 16,
          {angle: attacker.facing, size: blocked ? .96 : 1.35});
        if (blocked) {
          attacker.attackCooldown += .55;
          attacker.stunUntil = engine.tick + 20;
          attacker.hitRecoil = 0.35;
        }
      }
      const dir = resolveDirectionalCombat(
        attacker.x,
        attacker.y,
        defender,
        impact.damage,
        resolved.attackType,
        engine.tick,
        impact.kind !== null
      );
      if (dir.kind === 'flank') {
        engine.addEffect('flank', defender.x, defender.y, '#fb923c', 'Flank!', 18, {
          angle: attacker.facing,
        });
      } else if (dir.kind === 'shield_block') {
        engine.addEffect('shield_block', defender.x, defender.y, '#bae6fd', undefined, 14, {
          angle: defender.facing,
        });
      }
      this.applyDamageToUnit(engine, defender, dir.damage, attacker.ownerId, attacker.id);
      if (attacker.type === 'tokatci') {
        slapImpact(engine, attacker, defender);
        return;
      }
      if (impact.recoil) this.applyDamageToUnit(engine, attacker, impact.recoil, defender.ownerId, defender.id);
      if (isAbilityActive(attacker, engine.tick, 'cleave')) {
        const cleaveDmg = Math.max(1, Math.round(dir.damage * 0.45));
        let cleaved = 0;
        engine.forEachUnitInRadius(attacker.x, attacker.y, 1.3, (other) => {
          if (cleaved >= 2) return;
          if (other.id === defender.id || other.id === attacker.id) return;
          if (engine.getUnitTeam(other) === attackerPlayer.team) return;
          const dx = other.x - attacker.x;
          const dy = other.y - attacker.y;
          if (dx * dx + dy * dy > 1.25 * 1.25) return;
          const angle = Math.atan2(dy, dx);
          if (Math.cos(angle - attacker.facing) <= 0.1) return;
          this.applyDamageToUnit(engine, other, cleaveDmg, attacker.ownerId, attacker.id);
          cleaved++;
        });
        engine.addEffect('cleave', attacker.x, attacker.y, '#fbbf24', undefined, 14, {
          angle: attacker.facing,
          size: 1.3,
        });
      }
      if (attacker.type === 'battering_ram' || attacker.type === 'capped_ram') {
        engine.addEffect('ram_smash', defender.x, defender.y, '#d6d3d1', undefined, 14, {
          angle: attacker.facing,
          size: 1.2,
        });
        engine.emitSound('ram_hit', defender.x, defender.y, 0.7);
      } else {
        engine.emitSound('sword_hit', defender.x, defender.y, 0.45);
        engine.addEffect('melee_slash', defender.x, defender.y, '#fef08a', undefined, 10, {
          angle: attacker.facing,
        });
        engine.addEffect('hit_spark', defender.x, defender.y, '#fca5a5', undefined, 8);
      }
    }
  }

  private tryStrikeBuilding(
    engine: GameEngine,
    attacker: UnitEntity,
    attackerPlayer: PlayerState,
    building: BuildingEntity
  ): void {
    const bx = building.tileX + building.size * 0.5;
    const by = building.tileY + building.sizeY * 0.5;
    attacker.facing = Math.atan2(by - attacker.y, bx - attacker.x);
    attacker.animState = 'attack';

    if (attacker.attackCooldown > 0) return;
    if (attacker.type === 'tokatci' && !slapReady(engine, attacker, building)) return;

    const def = UNITS[attacker.type];
    const resolved = resolveUnitStats(attackerPlayer, attacker.type);
    const bonusDmg = getEffectiveBonusDamage(attackerPlayer, attacker.type, resolved.attack);

    // Garrisoned infantry inside Battering Ram / Capped Ram grant +10 building bonus each!
    if (
      (attacker.type === 'battering_ram' || attacker.type === 'capped_ram') &&
      attacker.garrisonedUnitIds.length > 0
    ) {
      bonusDmg.building = (bonusDmg.building ?? 0) + attacker.garrisonedUnitIds.length * 10;
    }

    attacker.attackCooldown = attacker.type === 'tokatci' ? slapRecovery(resolved.reloadTime) : resolved.reloadTime;
    const attackerElev = engine.getElevationAt(attacker.x, attacker.y);

    if (def.projectileType && def.projectileType !== 'none') {
      const across = attacker.facing + Math.PI / 2;
      for (const side of attacker.type === HERO ? [0, -1, 1] : [0]) {
        this.spawnUnitProjectile(
          engine,
          attacker,
          attackerPlayer,
          bx + Math.cos(across) * side * 0.5,
          by + Math.sin(across) * side * 0.5,
          building.id,
          0,
          0,
          resolved.attack,
          resolved.attackType,
          bonusDmg,
          attackerElev,
          true,
          1 + side * 0.25
        );
      }
    } else {
      const defPlayer = engine.players[building.ownerId];
      const bStats = resolveBuildingStats(defPlayer, building.type);
      const armor =
        resolved.attackType === 'melee' ? bStats.meleeArmor : bStats.pierceArmor;
      const defenderElev = engine.getElevationAt(bx, by);

      const dmg = calculateDamage(
        resolved.attack,
        armor,
        bonusDmg,
        BUILDINGS[building.type].armorClasses,
        attackerElev,
        defenderElev
      );

      this.applyDamageToBuilding(engine, building, dmg, attacker.ownerId);

      // Capped Ram splash damage against adjacent enemy buildings
      if (def.splashRadius && def.splashRadius > 0) {
        for (const other of engine.buildings.values()) {
          if (other.id === building.id) continue;
          if (engine.players[other.ownerId]?.team === attackerPlayer.team) continue;
          if (engine.distToBuildingEdge(bx, by, other) <= def.splashRadius + building.size * 0.5) {
            this.applyDamageToBuilding(
              engine,
              other,
              Math.max(1, Math.round(dmg * 0.5)),
              attacker.ownerId
            );
          }
        }
      }

      const hitX = Math.max(building.tileX, Math.min(building.tileX + building.size, attacker.x));
      const hitY = Math.max(building.tileY, Math.min(building.tileY + building.sizeY, attacker.y));

      if (attacker.type === 'battering_ram' || attacker.type === 'capped_ram') {
        engine.addEffect('ram_smash', hitX, hitY, '#d6d3d1', undefined, 14, {
          angle: attacker.facing,
          size: 1.2,
        });
        engine.emitSound('ram_hit', hitX, hitY, 0.75);
        engine.addEffect('dust', hitX, hitY, '#d6d3d1', undefined, 12);
      } else {
        if (attacker.type === 'tokatci') {
          engine.emitSound('slap', hitX, hitY, 0.65);
          engine.addEffect('dust', hitX, hitY, '#d6d3d1', undefined, 10);
          return;
        }
        engine.emitSound('sword_hit', hitX, hitY, 0.5);
        engine.addEffect('melee_slash', hitX, hitY, '#fef08a', undefined, 10, {
          angle: attacker.facing,
        });
        engine.addEffect('hit_spark', hitX, hitY, '#fca5a5', undefined, 8);
        engine.addEffect('dust', hitX, hitY, '#d6d3d1', undefined, 10);
      }
    }
  }

  private spawnUnitProjectile(
    engine: GameEngine,
    attacker: UnitEntity,
    player: PlayerState,
    rawTargetX: number,
    rawTargetY: number,
    targetEntityId: number | null,
    targetVx: number,
    targetVy: number,
    damage: number,
    attackType: 'melee' | 'pierce',
    bonusDamage: Partial<Record<ArmorClass, number>>,
    sourceElevation: number,
    isTargetBuilding: boolean,
    loft = 1,
    directAim = false
  ): void {
    const def = UNITS[attacker.type];
    const speed = def.projectileSpeed ?? 10;

    let aimX = rawTargetX;
    let aimY = rawTargetY;

    // Ballistics: predictive lead targeting for archers (not Mangonel/Trebuchet; direct FPS aim uses player's crosshair directly)
    if (
      !directAim &&
      !isTargetBuilding &&
      (hasTech(player, 'ballistics') || attacker.type === HERO) &&
      def.category === 'archer' &&
      (targetVx !== 0 || targetVy !== 0)
    ) {
      const dist = Math.hypot(rawTargetX - attacker.x, rawTargetY - attacker.y);
      const flightTime = dist / Math.max(1, speed);
      aimX = Math.max(0.5, Math.min(engine.mapWidth - 0.5, rawTargetX + targetVx * flightTime));
      aimY = Math.max(0.5, Math.min(engine.mapHeight - 0.5, rawTargetY + targetVy * flightTime));
    }

    // Accuracy jitter (direct player crosshair aim has full manual accuracy)
    let accuracy = directAim ? 1.0 : (def.accuracy ?? 1.0);
    if (def.category === 'archer' && hasTech(player, 'thumb_ring')) {
      accuracy = 1.0;
    }
    if (attacker.type === 'trebuchet' && hasTech(player, 'warwolf')) {
      accuracy = 1.0;
    }
    if (isTargetBuilding) {
      accuracy = Math.max(accuracy, attacker.type === 'trebuchet' ? 0.85 : 0.96);
    }

    if (accuracy < 1.0 && engine.rng.next() > accuracy) {
      const dist = Math.hypot(aimX - attacker.x, aimY - attacker.y);
      const jitterAngle = engine.rng.range(0, Math.PI * 2);
      const jitterMag = engine.rng.range(0.45, Math.min(1.5, 0.45 + dist * 0.09));
      aimX = Math.max(0.5, Math.min(engine.mapWidth - 0.5, aimX + Math.cos(jitterAngle) * jitterMag));
      aimY = Math.max(0.5, Math.min(engine.mapHeight - 0.5, aimY + Math.sin(jitterAngle) * jitterMag));
    }

    // Determine visual projectile type (Chemistry turns arrows into fire_arrow!)
    let projType: ProjectileEntity['type'] =
      def.projectileType && def.projectileType !== 'none'
        ? def.projectileType
        : 'arrow';
    if (projType === 'arrow' && hasTech(player, 'chemistry')) {
      projType = 'fire_arrow';
    }

    // Splash radius (Warwolf gives Trebuchets 1.5-tile blast splash!)
    let splashRadius = def.splashRadius ?? 0;
    if (attacker.type === 'trebuchet' && hasTech(player, 'warwolf')) {
      splashRadius = 1.5;
    }

    const totalDist = Math.max(0.2, Math.hypot(aimX - attacker.x, aimY - attacker.y));
    const fireAngle = Math.atan2(aimY - attacker.y, aimX - attacker.x);
    const arcHeight =
      projType === 'trebuchet_rock'
        ? Math.min(5.5, totalDist * 0.34)
        : projType === 'boulder'
          ? Math.min(3.5, totalDist * 0.32)
          : projType === 'cannonball'
            ? Math.min(2.0, totalDist * 0.14)
            : projType === 'bullet'
              ? Math.min(0.16, totalDist * 0.015)
              : projType === 'musket_ball'
                ? Math.min(0.4, totalDist * 0.03)
                : projType === 'bolt' || projType === 'scimitar'
                  ? Math.min(0.8, totalDist * 0.08)
                  : Math.min(2.4, totalDist * 0.22);

    const proj: ProjectileEntity = {
      id: engine.allocateId(),
      ownerId: attacker.ownerId,
      sourceId: attacker.id,
      type: projType,
      startX: attacker.x,
      startY: attacker.y,
      x: attacker.x,
      y: attacker.y,
      z: 0.4,
      targetX: aimX,
      targetY: aimY,
      targetEntityId,
      speed,
      progress: 0,
      totalDist,
      damage,
      attackType,
      bonusDamage,
      splashRadius,
      sourceElevation,
      arcHeight: arcHeight * loft,
    };

    engine.projectiles.set(proj.id, proj);

    if (projType === 'cannonball') {
      engine.addEffect('cannon_blast', attacker.x, attacker.y, '#fb923c', undefined, 14, {
        angle: fireAngle,
        size: 1.3,
        ownerId: attacker.ownerId,
      });
      engine.emitSound('cannon_fire', attacker.x, attacker.y, 0.8);
    } else if (projType === 'bullet') {
      engine.addEffect('musket_flash', attacker.x, attacker.y, '#fef08a', undefined, 5, {
        angle: fireAngle,
        ownerId: attacker.ownerId,
      });
      engine.emitSound(
        attacker.type === 'makineli_tufekci' ? 'mg_burst' : 'rifle_fire',
        attacker.x,
        attacker.y,
        0.52
      );
    } else if (projType === 'musket_ball') {
      engine.addEffect('musket_flash', attacker.x, attacker.y, '#fde047', undefined, 8, {
        angle: fireAngle,
        ownerId: attacker.ownerId,
      });
      engine.emitSound('musket_fire', attacker.x, attacker.y, 0.6);
    } else if (projType === 'boulder' || projType === 'trebuchet_rock') {
      engine.emitSound('siege_fire', attacker.x, attacker.y, 0.65);
    } else {
      engine.emitSound('bow_shot', attacker.x, attacker.y, 0.45);
    }
  }

  // --- Defensive Building Arrow Volleys (TC, Towers, Castles) ---
  private readonly defenseIdleUntil = new Map<number, number>();

  private updateBuildingDefense(engine: GameEngine, dt: number): void {
    // Lightweight pass for hit flash decay & garrison healing across all buildings
    for (const b of engine.buildings.values()) {
      if (b.hitFlashTimer > 0) {
        b.hitFlashTimer = Math.max(0, b.hitFlashTimer - dt);
      }
      if (b.constructed && b.garrisonedUnitIds.length > 0) {
        const healRate = b.type === 'castle' ? 2.0 : 1.0;
        for (const uid of b.garrisonedUnitIds) {
          const u = engine.units.get(uid);
          if (u && u.hp < u.maxHp) {
            u.hp = Math.min(u.maxHp, u.hp + healRate * dt);
          }
        }
      }
    }

    // Combat scanning only over tracked defensive buildings (~10-30 vs 150+)
    for (const b of engine.defensiveBuildings) {
      if (!b.constructed) continue;

      if (b.attackCooldown > 0) {
        b.attackCooldown = Math.max(0, b.attackCooldown - dt);
        continue;
      }
      const nextScan = this.defenseIdleUntil.get(b.id);
      if (nextScan !== undefined && engine.tick < nextScan) continue;

      const player = engine.players[b.ownerId];
      if (!player || player.defeated) continue;

      const bStats = resolveBuildingStats(player, b.type);
      if (bStats.attack <= 0 || bStats.range <= 0) continue;

      // Calculate projectile count per volley
      const isBombardTower = b.type === 'bombard_tower';
      const isModernGuardTower = b.type === 'nobet_kulesi';
      const isModernGarrison = b.type === 'karakol';
      const isTurkishGunDefense =
        isModernGuardTower ||
        isModernGarrison ||
        (b.type === 'town_center' && player.civ === 'turkiye');
      let arrowCount = 0;
      if (isBombardTower) {
        arrowCount = 1;
      } else if (isModernGuardTower) {
        arrowCount = 1 + Math.min(2, Math.floor(b.garrisonedUnitIds.length / 2));
      } else if (isModernGarrison) {
        arrowCount = 1 + Math.min(3, b.garrisonedUnitIds.length);
      } else if (b.type === 'town_center') {
        // TC fires ONLY when garrisoned!
        arrowCount = Math.min(10, b.garrisonedUnitIds.length);
      } else if (
        b.type === 'watch_tower' ||
        b.type === 'guard_tower' ||
        b.type === 'keep'
      ) {
        let garrisonBonus = 0;
        for (const uid of b.garrisonedUnitIds) {
          const gu = engine.units.get(uid);
          if (gu && (gu.type === 'villager' || UNITS[gu.type].category === 'archer')) {
            garrisonBonus++;
          }
        }
        arrowCount = 1 + Math.min(4, garrisonBonus);
      } else if (b.type === 'castle') {
        let extra = 0;
        for (const uid of b.garrisonedUnitIds) {
          const gu = engine.units.get(uid);
          if (!gu) continue;
          if (gu.type === 'villager' || UNITS[gu.type].category === 'archer') {
            extra += 1;
          } else {
            extra += 0.5;
          }
        }
        arrowCount = 5 + Math.min(15, Math.floor(extra));
      }

      if (arrowCount <= 0) continue;

      const bx = b.tileX + b.size * 0.5;
      const by = b.tileY + b.sizeY * 0.5;

      // Find highest-priority nearest enemy unit within [minRange, range] measured from building edge
      let target: UnitEntity | null = null;
      let bestTier = 3;
      let bestDist = Infinity;

      engine.forEachUnitInRadius(bx, by, bStats.range + b.size * 0.72, (u) => {
        if (engine.getUnitTeam(u) === player.team) return;

        const edgeDist = engine.distToBuildingEdge(u.x, u.y, b);
        if (edgeDist > bStats.range) return;
        if (bStats.minRange > 0 && edgeDist < bStats.minRange) return;

        const tier = targetThreatTier(u);
        if (
          tier < bestTier ||
          (tier === bestTier &&
            (edgeDist < bestDist || (edgeDist === bestDist && target !== null && u.id < target.id)))
        ) {
          bestTier = tier;
          bestDist = edgeDist;
          target = u;
        }
      });

      const resolvedTarget = target as UnitEntity | null;
      if (!resolvedTarget) {
        // Stagger idle scans (3 ticks = 150ms) so 30 quiet towers don't spam spatial queries at 20Hz
        this.defenseIdleUntil.set(b.id, engine.tick + 3);
        continue;
      }
      this.defenseIdleUntil.delete(b.id);

      b.attackCooldown = bStats.reloadTime;
      const sourceElev = engine.getElevationAt(bx, by);
      const hasBallistics = hasTech(player, 'ballistics');

      if (isBombardTower) {
        const cannonSpeed = 11.0;
        let aimX = resolvedTarget.x;
        let aimY = resolvedTarget.y;
        if (hasBallistics && (resolvedTarget.vx !== 0 || resolvedTarget.vy !== 0)) {
          const dist = Math.hypot(aimX - bx, aimY - by);
          const ft = dist / cannonSpeed;
          aimX = Math.max(0.5, Math.min(engine.mapWidth - 0.5, aimX + resolvedTarget.vx * ft));
          aimY = Math.max(0.5, Math.min(engine.mapHeight - 0.5, aimY + resolvedTarget.vy * ft));
        }

        const totalDist = Math.max(0.3, Math.hypot(aimX - bx, aimY - by));
        const fireAngle = Math.atan2(aimY - by, aimX - bx);

        const proj: ProjectileEntity = {
          id: engine.allocateId(),
          ownerId: b.ownerId,
          sourceId: b.id,
          type: 'cannonball',
          startX: bx,
          startY: by,
          x: bx,
          y: by,
          z: 1.5,
          targetX: aimX,
          targetY: aimY,
          targetEntityId: resolvedTarget.id,
          speed: cannonSpeed,
          progress: 0,
          totalDist,
          damage: bStats.attack,
          attackType: 'pierce',
          bonusDamage: {},
          splashRadius: 0.45,
          sourceElevation: sourceElev,
          arcHeight: Math.min(1.8, totalDist * 0.14),
        };

        engine.projectiles.set(proj.id, proj);
        engine.addEffect('cannon_blast', bx, by, '#fb923c', undefined, 14, {
          angle: fireAngle,
          size: 1.3,
        });
        engine.emitSound('cannon_fire', bx, by, 0.8);
        continue;
      }

      const speed = isTurkishGunDefense ? 26.0 : 11.5;
      const projType: ProjectileEntity['type'] = isTurkishGunDefense
        ? 'bullet'
        : hasTech(player, 'chemistry')
          ? 'fire_arrow'
          : 'arrow';

      // Cap distinct visual arrows at 10 while scaling damage cleanly if >10 arrows
      const visualVolley = Math.min(arrowCount, 10);
      const dmgPerArrow =
        arrowCount > 10
          ? Math.round((bStats.attack * arrowCount) / visualVolley)
          : bStats.attack;

      for (let i = 0; i < visualVolley; i++) {
        let aimX = resolvedTarget.x;
        let aimY = resolvedTarget.y;

        if (hasBallistics && (resolvedTarget.vx !== 0 || resolvedTarget.vy !== 0)) {
          const dist = Math.hypot(aimX - bx, aimY - by);
          const ft = dist / speed;
          aimX = Math.max(0.5, Math.min(engine.mapWidth - 0.5, aimX + resolvedTarget.vx * ft));
          aimY = Math.max(0.5, Math.min(engine.mapHeight - 0.5, aimY + resolvedTarget.vy * ft));
        }

        // Slight natural spread for multi-arrow volleys (primary arrow dead-on)
        const spreadX = i === 0 ? 0 : engine.rng.range(-0.35, 0.35);
        const spreadY = i === 0 ? 0 : engine.rng.range(-0.35, 0.35);
        const startOffX = i === 0 ? 0 : engine.rng.range(-0.3, 0.3);
        const startOffY = i === 0 ? 0 : engine.rng.range(-0.3, 0.3);

        const fx = aimX + spreadX;
        const fy = aimY + spreadY;
        const totalDist = Math.max(0.3, Math.hypot(fx - (bx + startOffX), fy - (by + startOffY)));

        const proj: ProjectileEntity = {
          id: engine.allocateId(),
          ownerId: b.ownerId,
          sourceId: b.id,
          type: projType,
          startX: bx + startOffX,
          startY: by + startOffY,
          x: bx + startOffX,
          y: by + startOffY,
          z: isModernGuardTower ? 1.7 : 1.4,
          targetX: fx,
          targetY: fy,
          targetEntityId: resolvedTarget.id,
          speed,
          progress: 0,
          totalDist,
          damage: dmgPerArrow,
          attackType: 'pierce',
          bonusDamage: b.type === 'castle' ? { camel: 0 } : {},
          splashRadius: 0,
          sourceElevation: sourceElev,
          arcHeight: isTurkishGunDefense
            ? Math.min(0.22, totalDist * 0.02)
            : Math.min(2.8, totalDist * 0.24),
        };

        engine.projectiles.set(proj.id, proj);
      }

      if (isTurkishGunDefense) {
        const fireAngle = Math.atan2(resolvedTarget.y - by, resolvedTarget.x - bx);
        engine.addEffect('musket_flash', bx, by, '#fef08a', undefined, 5, {
          angle: fireAngle,
          ownerId: b.ownerId,
        });
        engine.emitSound(isModernGuardTower ? 'mg_burst' : 'rifle_fire', bx, by, 0.52);
      } else {
        engine.emitSound('bow_shot', bx, by, 0.5);
      }
    }
  }

  // --- Parabolic Projectile Flight & Impact Resolution ---
  private updateProjectiles(engine: GameEngine, dt: number): void {
    const toRemove: number[] = [];

    for (const proj of engine.projectiles.values()) {
      const step = (proj.speed * dt) / Math.max(0.1, proj.totalDist);
      proj.progress = Math.min(1, proj.progress + step);
      proj.x = proj.startX + (proj.targetX - proj.startX) * proj.progress;
      proj.y = proj.startY + (proj.targetY - proj.startY) * proj.progress;
      proj.z = 4 * proj.arcHeight * proj.progress * (1 - proj.progress);

      if (proj.progress >= 1) {
        this.resolveProjectileImpact(engine, proj);
        toRemove.push(proj.id);
      }
    }

    for (let i = 0; i < toRemove.length; i++) {
      engine.projectiles.delete(toRemove[i]);
    }
  }

  private emitProjectileImpactFx(engine: GameEngine, proj: ProjectileEntity): void {
    if (proj.type === 'cannonball') {
      engine.addEffect('cannon_impact', proj.targetX, proj.targetY, '#f97316', undefined, 26, {
        size: 1.45,
        ownerId: proj.ownerId,
      });
      engine.emitSound('cannon_impact', proj.targetX, proj.targetY, 0.85);
    } else if (proj.type === 'trebuchet_rock' || proj.type === 'boulder') {
      engine.addEffect('cannon_impact', proj.targetX, proj.targetY, '#f97316', undefined, 28, {
        entityType: proj.type,
        size: proj.type === 'trebuchet_rock' ? 1.8 : 1.15,
        ownerId: proj.ownerId,
      });
      engine.emitSound('siege_impact', proj.targetX, proj.targetY, 0.8);
    } else if (proj.type === 'bolt') {
      engine.addEffect('dust', proj.targetX, proj.targetY, '#d6d3d1', undefined, 12, {
        ownerId: proj.ownerId,
      });
      engine.addEffect('hit_spark', proj.targetX, proj.targetY, '#fef08a', undefined, 8, {
        ownerId: proj.ownerId,
      });
    }
  }

  private resolveProjectileImpact(engine: GameEngine, proj: ProjectileEntity): void {
    const attackerTeam = engine.players[proj.ownerId]?.team ?? -1;

    if (proj.splashRadius > 0) {
      // Area-of-effect impact (Bombard Cannon, Bombard Tower, Mangonel, Onager, Scorpion, Trebuchet)
      this.emitProjectileImpactFx(engine, proj);

      const r = proj.splashRadius;

      engine.forEachUnitInRadius(proj.targetX, proj.targetY, r + 0.8, (u) => {
        if (engine.getUnitTeam(u) === attackerTeam) return;

        const hitR = r + UNITS[u.type].radius * 0.4;
        const dx = u.x - proj.targetX;
        const dy = u.y - proj.targetY;
        const dSq = dx * dx + dy * dy;
        if (dSq > hitR * hitR) return;

        const d = Math.sqrt(dSq);
        const normDist = Math.min(1, d / Math.max(0.1, r));
        const falloff = u.id === proj.targetEntityId ? 1.0 : Math.max(0.35, 1 - 0.55 * normDist);
        const defFactionId = u.npc ? u.npc.factionId : u.ownerId;
        const defStats = engine.getResolvedUnitStats(defFactionId, u.type);
        const defVet = getVeterancyInfo(u.kills);
        const armor =
          (proj.attackType === 'melee' ? defStats.meleeArmor : defStats.pierceArmor) +
          defVet.armorBonus;
        const defElev = engine.getElevationAt(u.x, u.y);

        const fullDmg = calculateDamage(
          proj.damage,
          armor,
          proj.bonusDamage,
          UNITS[u.type].armorClasses,
          proj.sourceElevation,
          defElev
        );
        const dmg = Math.max(1, Math.round(fullDmg * falloff));
        this.applyDamageToUnit(engine, u, dmg, proj.ownerId, proj.sourceId);
      });

      for (const b of engine.buildings.values()) {
        if (engine.players[b.ownerId]?.team === attackerTeam) continue;
        if (
          b.id !== proj.targetEntityId &&
          (proj.targetX < b.tileX - r ||
            proj.targetX > b.tileX + b.size + r ||
            proj.targetY < b.tileY - r ||
            proj.targetY > b.tileY + b.sizeY + r)
        ) {
          continue;
        }
        const edgeDist = engine.distToBuildingEdge(proj.targetX, proj.targetY, b);
        if (edgeDist > r && b.id !== proj.targetEntityId) continue;

        const falloff = b.id === proj.targetEntityId || edgeDist <= 0.15 ? 1.0 : 0.6;
        const defPlayer = engine.players[b.ownerId];
        const bStats = resolveBuildingStats(defPlayer, b.type);
        const armor = proj.attackType === 'melee' ? bStats.meleeArmor : bStats.pierceArmor;
        const defElev = engine.getElevationAt(
          b.tileX + b.size * 0.5,
          b.tileY + b.sizeY * 0.5
        );

        const fullDmg = calculateDamage(
          proj.damage,
          armor,
          proj.bonusDamage,
          BUILDINGS[b.type].armorClasses,
          proj.sourceElevation,
          defElev
        );
        const dmg = Math.max(1, Math.round(fullDmg * falloff));
        this.applyDamageToBuilding(engine, b, dmg, proj.ownerId);
      }
      return;
    }

    // Single-target impact
    const isHeavyImpact =
      proj.type === 'cannonball' || proj.type === 'trebuchet_rock' || proj.type === 'boulder';
    if (isHeavyImpact) {
      this.emitProjectileImpactFx(engine, proj);
    }

    if (proj.targetEntityId !== null) {
      const targetUnit = engine.units.get(proj.targetEntityId);
      if (
        targetUnit &&
        targetUnit.garrisonedInId === null &&
        engine.getUnitTeam(targetUnit) !== attackerTeam
      ) {
        const hitDist = Math.hypot(targetUnit.x - proj.targetX, targetUnit.y - proj.targetY);
        if (hitDist <= 0.95) {
          const defFactionId = targetUnit.npc ? targetUnit.npc.factionId : targetUnit.ownerId;
          const defStats = engine.getResolvedUnitStats(defFactionId, targetUnit.type);
          const defVet = getVeterancyInfo(targetUnit.kills);
          const armor =
            (proj.attackType === 'melee' ? defStats.meleeArmor : defStats.pierceArmor) +
            defVet.armorBonus;
          const defElev = engine.getElevationAt(targetUnit.x, targetUnit.y);

          const rawDmg = calculateDamage(
            proj.damage,
            armor,
            proj.bonusDamage,
            UNITS[targetUnit.type].armorClasses,
            proj.sourceElevation,
            defElev
          );
          const dir = resolveDirectionalCombat(
            proj.startX,
            proj.startY,
            targetUnit,
            rawDmg,
            proj.attackType,
            engine.tick
          );
          if (dir.kind === 'flank') {
            engine.addEffect('flank', targetUnit.x, targetUnit.y, '#fb923c', 'Flank!', 18, {
              angle: Math.atan2(proj.targetY - proj.startY, proj.targetX - proj.startX),
            });
          } else if (dir.kind === 'shield_block') {
            engine.addEffect('shield_block', targetUnit.x, targetUnit.y, '#bae6fd', undefined, 14, {
              angle: targetUnit.facing,
            });
          }
          this.applyDamageToUnit(engine, targetUnit, dir.damage, proj.ownerId, proj.sourceId);
          if (!isHeavyImpact) {
            engine.addEffect('hit_spark', targetUnit.x, targetUnit.y, '#fef08a', undefined, 6);
          }
          return;
        }
      }

      const targetBldg = engine.buildings.get(proj.targetEntityId);
      if (targetBldg && engine.players[targetBldg.ownerId]?.team !== attackerTeam) {
        const edgeDist = engine.distToBuildingEdge(proj.targetX, proj.targetY, targetBldg);
        if (edgeDist <= 1.2) {
          const defPlayer = engine.players[targetBldg.ownerId];
          const bStats = resolveBuildingStats(defPlayer, targetBldg.type);
          const armor =
            proj.attackType === 'melee' ? bStats.meleeArmor : bStats.pierceArmor;
          const defElev = engine.getElevationAt(
            targetBldg.tileX + targetBldg.size * 0.5,
            targetBldg.tileY + targetBldg.sizeY * 0.5
          );

          const dmg = calculateDamage(
            proj.damage,
            armor,
            proj.bonusDamage,
            BUILDINGS[targetBldg.type].armorClasses,
            proj.sourceElevation,
            defElev
          );
          this.applyDamageToBuilding(engine, targetBldg, dmg, proj.ownerId);
          if (!isHeavyImpact) {
            engine.addEffect('hit_spark', proj.targetX, proj.targetY, '#fef08a', undefined, 6);
          }
          return;
        }
      }
    }

    // Stray projectile check: if primary target dodged, check if another enemy stands on impact point
    let hitStray = false;
    engine.forEachUnitInRadius(proj.targetX, proj.targetY, 0.55, (u) => {
      if (hitStray) return;
      if (engine.getUnitTeam(u) === attackerTeam) return;
      const dx = u.x - proj.targetX;
      const dy = u.y - proj.targetY;
      if (dx * dx + dy * dy <= 0.48 * 0.48) {
        hitStray = true;
        const defFactionId = u.npc ? u.npc.factionId : u.ownerId;
        const defStats = engine.getResolvedUnitStats(defFactionId, u.type);
        const defVet = getVeterancyInfo(u.kills);
        const armor =
          (proj.attackType === 'melee' ? defStats.meleeArmor : defStats.pierceArmor) +
          defVet.armorBonus;
        const defElev = engine.getElevationAt(u.x, u.y);

        const rawDmg = calculateDamage(
          proj.damage,
          armor,
          proj.bonusDamage,
          UNITS[u.type].armorClasses,
          proj.sourceElevation,
          defElev
        );
        const dir = resolveDirectionalCombat(
          proj.startX,
          proj.startY,
          u,
          rawDmg,
          proj.attackType,
          engine.tick
        );
        if (dir.kind === 'flank') {
          engine.addEffect('flank', u.x, u.y, '#fb923c', 'Flank!', 18, {
            angle: Math.atan2(proj.targetY - proj.startY, proj.targetX - proj.startX),
          });
        } else if (dir.kind === 'shield_block') {
          engine.addEffect('shield_block', u.x, u.y, '#bae6fd', undefined, 14, {
            angle: u.facing,
          });
        }
        this.applyDamageToUnit(engine, u, dir.damage, proj.ownerId, proj.sourceId);
      }
    });
  }

  // --- Damage Application Helpers ---
  applyDamageToUnit(
    engine: GameEngine,
    target: UnitEntity,
    damage: number,
    attackerOwnerId: number,
    attackerEntityId?: number
  ): void {
    if (!engine.units.has(target.id)) return;

    target.hp -= damage;
    target.lastDamagedTick = engine.tick;
    target.hitFlashTimer = 0.22;
    target.hitRecoil = Math.max(target.hitRecoil ?? 0, damage >= 8 ? 0.3 : 0.18);

    const targetFactionId = target.npc ? target.npc.factionId : target.ownerId;
    if (targetFactionId === engine.humanPlayerId) {
      engine.notifyUnderAttack(target.x, target.y);
    }

    // Panicking town civilians scatter when hit or when comrades/neighbors are attacked nearby
    const attackerUnit = attackerEntityId !== undefined ? engine.units.get(attackerEntityId) : undefined;
    const threatX = attackerUnit ? attackerUnit.x : target.x + 1;
    const threatY = attackerUnit ? attackerUnit.y : target.y + 1;
    if (target.npc) {
      alertNpcDanger(engine, target.npc.factionId, target.x, target.y, threatX, threatY, 8.0);
    } else if (targetFactionId >= 0) {
      alertNpcDanger(engine, targetFactionId, target.x, target.y, threatX, threatY, 6.0);
    }

    // Idle military units on aggressive/defensive retaliate when attacked
    if (
      !target.npc &&
      target.order.type === 'idle' &&
      target.type !== 'villager' &&
      target.type !== 'monk' &&
      target.stance !== 'no_attack' &&
      target.stance !== 'stand_ground' &&
      attackerEntityId !== undefined
    ) {
      if (attackerUnit && engine.getUnitTeam(attackerUnit) !== engine.getUnitTeam(target)) {
        target.order = {
          type: 'attack_unit',
          targetEntityId: attackerUnit.id,
        };
      }
    }

    if (target.hp <= 0) {
      target.hp = 0;
      if (!target.npc && attackerEntityId !== undefined) {
        const killer = engine.units.get(attackerEntityId);
        if (
          killer &&
          killer.id !== target.id &&
          engine.getUnitTeam(killer) !== engine.getUnitTeam(target)
        ) {
          const oldRank = getVeterancyRank(killer.kills);
          const oldInfo = getVeterancyInfo(killer.kills);
          killer.kills = (killer.kills ?? 0) + 1;
          const newRank = getVeterancyRank(killer.kills);
          if (newRank > oldRank) {
            const newInfo = getVeterancyInfo(killer.kills);
            const killerPlayer = engine.players[killer.ownerId];
            const baseMaxHp = killerPlayer
              ? resolveUnitStats(killerPlayer, killer.type).hp
              : killer.maxHp;
            const hpDelta = Math.max(
              1,
              Math.round(baseMaxHp * (newInfo.hpBonusPct - oldInfo.hpBonusPct))
            );
            killer.maxHp += hpDelta;
            killer.hp = Math.min(killer.maxHp, killer.hp + hpDelta);
            engine.addEffect(
              'veteran_up',
              killer.x,
              killer.y,
              '#fde047',
              `${newInfo.label} ${newInfo.stars}`,
              34
            );
          }
        }
      }
      engine.killUnit(target.id, attackerOwnerId);
    }
  }

  applyDamageToBuilding(
    engine: GameEngine,
    building: BuildingEntity,
    damage: number,
    attackerOwnerId: number
  ): void {
    if (!engine.buildings.has(building.id)) return;

    building.hp -= damage;
    building.lastDamagedTick = engine.tick;
    building.hitFlashTimer = 0.22;

    const bx = building.tileX + building.size * 0.5;
    const by = building.tileY + building.sizeY * 0.5;

    if (building.ownerId === engine.humanPlayerId) {
      engine.notifyUnderAttack(bx, by);
    }

    if (building.hp <= 0) {
      building.hp = 0;
      engine.removeBuilding(building.id, true, attackerOwnerId);
    }
  }

  // --- Wild Boar Aggro & Retaliation ---
  private updateWildBoars(engine: GameEngine, dt: number): void {
    for (const res of engine.boarNodes) {
      if (res.depleted) continue;
      if ((res.hp ?? 0) <= 0) continue;

      const cd = Math.max(0, (this.boarCooldowns.get(res.id) ?? 0) - dt);
      this.boarCooldowns.set(res.id, cd);

      const targetId = res.aggroTargetId;
      if (targetId === null || targetId === undefined) {
        res.vx = 0;
        res.vy = 0;
        continue;
      }

      const target = engine.units.get(targetId);
      if (!target || target.garrisonedInId !== null) {
        res.aggroTargetId = null;
        res.vx = 0;
        res.vy = 0;
        continue;
      }

      const dx = target.x - res.x;
      const dy = target.y - res.y;
      const dist = Math.hypot(dx, dy);

      // Outrun! Boar loses aggro
      if (dist > BOAR_LEASH_DISTANCE) {
        res.aggroTargetId = null;
        res.vx = 0;
        res.vy = 0;
        continue;
      }

      if (dist > 0.9) {
        const inv = 1 / Math.max(0.001, dist);
        const step = Math.min(dist - 0.75, BOAR_SPEED * dt);
        const nx = res.x + dx * inv * step;
        const ny = res.y + dy * inv * step;
        if (engine.isTilePassable(Math.floor(nx), Math.floor(ny))) {
          res.vx = dx * inv * BOAR_SPEED;
          res.vy = dy * inv * BOAR_SPEED;
          res.x = nx;
          res.y = ny;
          res.tileX = Math.floor(nx);
          res.tileY = Math.floor(ny);
        } else {
          res.vx = 0;
          res.vy = 0;
        }
      } else {
        res.vx = 0;
        res.vy = 0;
        if (cd <= 0) {
          this.boarCooldowns.set(res.id, BOAR_ATTACK_RELOAD);
          const defFactionId = target.npc ? target.npc.factionId : target.ownerId;
          const defStats = engine.getResolvedUnitStats(defFactionId, target.type);
          const dmg = calculateDamage(
            BOAR_ATTACK_DAMAGE,
            defStats.meleeArmor,
            {},
            UNITS[target.type].armorClasses,
            engine.getElevationAt(res.x, res.y),
            engine.getElevationAt(target.x, target.y)
          );
          this.applyDamageToUnit(engine, target, dmg, -1);
          engine.emitSound('sword_hit', target.x, target.y, 0.45);
          engine.addEffect('blood', target.x, target.y, '#ef4444', undefined, 10);
        }
      }
    }
  }

  // --- Target Acquisition Queries ---
  private findNearestEnemyUnit(
    engine: GameEngine,
    unit: UnitEntity,
    myTeam: number,
    maxRange: number,
    minRange: number
  ): UnitEntity | null {
    let best: UnitEntity | null = null;
    let bestTier = 3;
    let bestDistSq = maxRange * maxRange;
    const maxRangeSq = maxRange * maxRange;
    const minRangeSq = minRange > 0 ? minRange * minRange : 0;
    const ux = unit.x;
    const uy = unit.y;

    engine.forEachUnitInRadius(ux, uy, maxRange, (other) => {
      if (engine.getUnitTeam(other) === myTeam) return;
      const dx = other.x - ux;
      const dy = other.y - uy;
      const dSq = dx * dx + dy * dy;
      if (dSq > maxRangeSq || dSq < minRangeSq) return;

      const tier = targetThreatTier(other);
      if (tier > bestTier) return;
      if (tier < bestTier || dSq < bestDistSq || best === null || (dSq === bestDistSq && other.id < best.id)) {
        bestTier = tier;
        bestDistSq = dSq;
        best = other;
      }
    });

    return best;
  }

  private findNearestEnemyBuilding(
    engine: GameEngine,
    unit: UnitEntity,
    myTeam: number,
    maxRange: number,
    minRange: number
  ): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestScore = Infinity;
    const ux = unit.x;
    const uy = unit.y;

    for (const b of engine.buildings.values()) {
      if (engine.players[b.ownerId]?.team === myTeam) continue;
      if (
        ux < b.tileX - maxRange ||
        ux > b.tileX + b.size + maxRange ||
        uy < b.tileY - maxRange ||
        uy > b.tileY + b.sizeY + maxRange
      ) {
        continue;
      }
      // Ignore farms unless nothing else
      const d = engine.distToBuildingEdge(ux, uy, b);
      if (d > maxRange || d < minRange) continue;

      const penalty = BUILDINGS[b.type].isFarm ? 6 : 0;
      const score = d + penalty;
      if (score < bestScore) {
        bestScore = score;
        best = b;
      }
    }

    return best;
  }

  /** Helper called when a player issues an explicit attack command against a Wild Boar. */
  handleAttackBoar(engine: GameEngine, unit: UnitEntity, boar: ResourceNodeEntity): void {
    if (unit.type === 'villager') {
      engine.assignGatherOrder(unit, boar.id);
      return;
    }
    // Military unit attacking boar: walk over and hunt it down
    unit.order = {
      type: 'move',
      targetX: boar.x,
      targetY: boar.y,
    };
    engine.computeUnitPath(unit, boar.x, boar.y);
  }

  /**
   * Executes a direct player-aimed FPS ranged shot, melee strike, or monk heal for a
   * friendly human unit using the real RTS combat stats, armor, projectiles, effects & sounds.
   */
  performDirectFpsAttack(
    engine: GameEngine,
    unitId: number,
    aimTileX: number,
    aimTileY: number,
    targetEntityId: number | null,
    targetKind: 'unit' | 'building' | 'ground',
  ): import('../core/contracts').DirectFpsActionResult {
    const miss = (cooldown = 0): import('../core/contracts').DirectFpsActionResult => ({
      fired: false,
      kind: 'none',
      hit: false,
      killed: false,
      damage: 0,
      cooldown,
      targetId: null,
    });
    const attacker = engine.units.get(unitId);
    if (
      !attacker ||
      attacker.hp <= 0 ||
      attacker.ownerId !== engine.humanPlayerId ||
      attacker.garrisonedInId !== null
    ) {
      return miss(0);
    }
    if (attacker.attackCooldown > 0) {
      return miss(attacker.attackCooldown);
    }

    const attackerPlayer = engine.players[attacker.ownerId];
    if (!attackerPlayer) return miss(0);

    const def = UNITS[attacker.type];
    const resolved = resolveUnitStats(attackerPlayer, attacker.type);
    const attVet = getVeterancyInfo(attacker.kills);
    const bonusDmg = getEffectiveBonusDamage(attackerPlayer, attacker.type, resolved.attack);
    let reload = Math.max(0.18, resolved.reloadTime * attVet.reloadMult);
    if (isAbilityActive(attacker, engine.tick, 'volley_fire')) reload *= 0.74;
    if (isInspired(attacker, engine.tick)) reload *= 0.88;

    const dxAim = aimTileX - attacker.x;
    const dyAim = aimTileY - attacker.y;
    const aimDist = Math.hypot(dxAim, dyAim);
    const facing = aimDist > 1e-4 ? Math.atan2(dyAim, dxAim) : attacker.facing;
    attacker.facing = facing;
    attacker.animState = 'attack';

    // 1. Monk: heal aimed injured ally in range
    if (attacker.type === 'monk') {
      const healRange = Math.max(5.5, resolved.range);
      let ally: UnitEntity | null = null;
      if (targetKind === 'unit' && targetEntityId !== null) {
        const cand = engine.units.get(targetEntityId);
        if (cand && cand.id !== attacker.id && cand.hp > 0 && cand.hp < cand.maxHp && engine.getUnitTeam(cand) === attackerPlayer.team && Math.hypot(cand.x - attacker.x, cand.y - attacker.y) <= healRange + 1) {
          ally = cand;
        }
      }
      if (!ally) {
        let bestD = healRange;
        for (const u of engine.units.values()) {
          if (u.id === attacker.id || u.hp <= 0 || u.hp >= u.maxHp || u.garrisonedInId !== null) continue;
          if (engine.getUnitTeam(u) !== attackerPlayer.team) continue;
          const d = Math.hypot(u.x - attacker.x, u.y - attacker.y);
          if (d < bestD) { bestD = d; ally = u; }
        }
      }
      attacker.attackCooldown = 0.65;
      attacker.attackCount = (attacker.attackCount ?? 0) + 1;
      if (ally) {
        ally.hp = Math.min(ally.maxHp, ally.hp + 8);
        engine.addEffect('heal_spark', ally.x, ally.y, '#4ade80', '+8', 14);
        return { fired: true, kind: 'heal', hit: true, killed: false, damage: 8, cooldown: attacker.attackCooldown, targetId: ally.id };
      }
      return { fired: true, kind: 'heal', hit: false, killed: false, damage: 0, cooldown: attacker.attackCooldown, targetId: null };
    }

    const attackerElev = engine.getElevationAt(attacker.x, attacker.y);

    // 2. Ranged units (Piyade, Makineli Tüfekçi, Archers, Crossbowmen, Skirmishers, Hand Cannoneers, Horse Archers, Poyraz Alp, Mamelukes)
    if (def.projectileType && def.projectileType !== 'none') {
      const maxRange = Math.max(5.5, resolved.range * 1.2);
      let tx = aimTileX;
      let ty = aimTileY;
      let lockId: number | null = null;
      let isBldg = false;
      let targetVx = 0;
      let targetVy = 0;

      if (targetKind === 'unit' && targetEntityId !== null) {
        const tu = engine.units.get(targetEntityId);
        if (tu && tu.hp > 0 && tu.garrisonedInId === null && engine.getUnitTeam(tu) !== attackerPlayer.team) {
          const d = Math.hypot(tu.x - attacker.x, tu.y - attacker.y);
          if (d <= maxRange + 1.5) {
            tx = tu.x;
            ty = tu.y;
            lockId = tu.id;
            targetVx = tu.vx;
            targetVy = tu.vy;
          }
        }
      } else if (targetKind === 'building' && targetEntityId !== null) {
        const tb = engine.buildings.get(targetEntityId);
        if (tb && tb.hp > 0 && engine.players[tb.ownerId]?.team !== attackerPlayer.team) {
          const d = engine.distToBuildingEdge(attacker.x, attacker.y, tb);
          if (d <= maxRange + 1.5) {
            lockId = tb.id;
            isBldg = true;
          }
        }
      }

      // Clamp free-aim shots to weapon's maximum effective range along aim direction
      const shotDx = tx - attacker.x;
      const shotDy = ty - attacker.y;
      const shotDist = Math.hypot(shotDx, shotDy);
      if (shotDist < 0.6) {
        tx = attacker.x + Math.cos(facing) * Math.min(8, maxRange);
        ty = attacker.y + Math.sin(facing) * Math.min(8, maxRange);
      } else if (shotDist > maxRange) {
        tx = attacker.x + (shotDx / shotDist) * maxRange;
        ty = attacker.y + (shotDy / shotDist) * maxRange;
      }
      tx = Math.max(0.5, Math.min(engine.mapWidth - 0.5, tx));
      ty = Math.max(0.5, Math.min(engine.mapHeight - 0.5, ty));

      attacker.attackCooldown = reload;
      attacker.attackCount = (attacker.attackCount ?? 0) + 1;

      if (attacker.type === HERO) {
        // Poyraz Alp iconic 3-arrow fan volley straight along player's crosshair!
        const across = facing + Math.PI / 2;
        for (const side of [0, -0.55, 0.55]) {
          this.spawnUnitProjectile(
            engine,
            attacker,
            attackerPlayer,
            Math.max(0.5, Math.min(engine.mapWidth - 0.5, tx + Math.cos(across) * side)),
            Math.max(0.5, Math.min(engine.mapHeight - 0.5, ty + Math.sin(across) * side)),
            side === 0 ? lockId : null,
            side === 0 ? targetVx : 0,
            side === 0 ? targetVy : 0,
            resolved.attack + attVet.attackBonus,
            resolved.attackType,
            bonusDmg,
            attackerElev,
            isBldg,
            1,
            true,
          );
        }
      } else {
        this.spawnUnitProjectile(
          engine,
          attacker,
          attackerPlayer,
          tx,
          ty,
          lockId,
          targetVx,
          targetVy,
          resolved.attack + attVet.attackBonus,
          resolved.attackType,
          bonusDmg,
          attackerElev,
          isBldg,
          1,
          true,
        );
      }
      return {
        fired: true,
        kind: 'ranged',
        hit: lockId !== null,
        killed: false,
        damage: resolved.attack + attVet.attackBonus,
        cooldown: reload,
        targetId: lockId,
      };
    }

    // 3. Melee units (Swordsmen, Pikemen, Halberdiers, Knights, Cavaliers, Camels, Tokatçı, Villagers)
    attacker.attackCooldown = attacker.type === 'tokatci' ? slapRecovery(reload) : reload;
    attacker.attackCount = (attacker.attackCount ?? 0) + 1;
    const reach = Math.max(1.55, resolved.range + 0.65);

    const strikeBuilding = (targetBldg: BuildingEntity) => {
      const bStats = resolveBuildingStats(engine.players[targetBldg.ownerId], targetBldg.type);
      const armor = resolved.attackType === 'melee' ? bStats.meleeArmor : bStats.pierceArmor;
      const bCx = targetBldg.tileX + targetBldg.size * 0.5;
      const bCy = targetBldg.tileY + targetBldg.sizeY * 0.5;
      const dmg = calculateDamage(
        resolved.attack + attVet.attackBonus,
        armor,
        bonusDmg,
        BUILDINGS[targetBldg.type].armorClasses,
        attackerElev,
        engine.getElevationAt(bCx, bCy),
      );
      this.applyDamageToBuilding(engine, targetBldg, dmg, attacker.ownerId);
      engine.emitSound('sword_hit', bCx, bCy, 0.5);
      engine.addEffect('hit_spark', attacker.x + Math.cos(facing) * 0.8, attacker.y + Math.sin(facing) * 0.8, '#fef08a', undefined, 8);
      return {
        fired: true,
        kind: 'melee' as const,
        hit: true,
        killed: !engine.buildings.has(targetBldg.id) || targetBldg.hp <= 0,
        damage: dmg,
        cooldown: attacker.attackCooldown,
        targetId: targetBldg.id,
      };
    };

    // If the player explicitly aimed directly at a hostile building within melee reach, strike it!
    if (targetKind === 'building' && targetEntityId !== null) {
      const b = engine.buildings.get(targetEntityId);
      if (b && b.hp > 0 && engine.players[b.ownerId]?.team !== attackerPlayer.team && engine.distToBuildingEdge(attacker.x, attacker.y, b) <= reach + 0.5) {
        return strikeBuilding(b);
      }
    }

    // Find best hostile unit inside forward strike cone (preferring explicitly aimed target)
    let defender: UnitEntity | null = null;
    if (targetKind === 'unit' && targetEntityId !== null) {
      const cand = engine.units.get(targetEntityId);
      if (cand && cand.hp > 0 && cand.garrisonedInId === null && engine.getUnitTeam(cand) !== attackerPlayer.team) {
        if (Math.hypot(cand.x - attacker.x, cand.y - attacker.y) <= reach + 0.45) {
          defender = cand;
        }
      }
    }
    if (!defender) {
      let bestScore = Infinity;
      engine.forEachUnitInRadius(attacker.x, attacker.y, reach + 0.35, (u) => {
        if (u.id === attacker.id || u.hp <= 0 || u.garrisonedInId !== null) return;
        if (engine.getUnitTeam(u) === attackerPlayer.team) return;
        const dx = u.x - attacker.x;
        const dy = u.y - attacker.y;
        const d = Math.hypot(dx, dy);
        if (d > reach) return;
        const align = d > 0.15 ? Math.cos(Math.atan2(dy, dx) - facing) : 1;
        if (align < 0.25 && d > 0.9) return;
        const score = d - align * 0.6;
        if (score < bestScore) {
          bestScore = score;
          defender = u;
        }
      });
    }

    if (defender) {
      const defFactionId = defender.npc ? defender.npc.factionId : defender.ownerId;
      const defStats = engine.getResolvedUnitStats(defFactionId, defender.type);
      const defVet = getVeterancyInfo(defender.kills);
      const armor = (resolved.attackType === 'melee' ? defStats.meleeArmor : defStats.pierceArmor) + defVet.armorBonus;
      const defenderElev = engine.getElevationAt(defender.x, defender.y);
      const dmg = calculateDamage(
        resolved.attack + attVet.attackBonus,
        armor,
        bonusDmg,
        UNITS[defender.type].armorClasses,
        attackerElev,
        defenderElev,
      );
      const dir = resolveDirectionalCombat(attacker.x, attacker.y, defender, dmg, resolved.attackType, engine.tick, false);
      const wasAlive = defender.hp > 0;
      this.applyDamageToUnit(engine, defender, dir.damage, attacker.ownerId, attacker.id);
      if (attacker.type === 'tokatci') {
        slapImpact(engine, attacker, defender);
      } else {
        engine.emitSound('sword_hit', defender.x, defender.y, 0.55);
        engine.addEffect('melee_slash', defender.x, defender.y, '#fef08a', undefined, 10, { angle: facing });
        engine.addEffect('hit_spark', defender.x, defender.y, '#fca5a5', undefined, 8);
      }
      return {
        fired: true,
        kind: 'melee',
        hit: true,
        killed: wasAlive && (!engine.units.has(defender.id) || defender.hp <= 0),
        damage: dir.damage,
        cooldown: attacker.attackCooldown,
        targetId: defender.id,
      };
    }

    // Fallback: check any hostile building in melee reach
    for (const b of engine.buildings.values()) {
      if (b.hp <= 0 || engine.players[b.ownerId]?.team === attackerPlayer.team) continue;
      if (engine.distToBuildingEdge(attacker.x, attacker.y, b) <= reach + 0.25) {
        return strikeBuilding(b);
      }
    }

    // Swing at open air (still plays slash animation & swoosh feel)
    engine.emitSound('sword_hit', attacker.x, attacker.y, 0.22);
    return {
      fired: true,
      kind: 'melee',
      hit: false,
      killed: false,
      damage: 0,
      cooldown: attacker.attackCooldown,
      targetId: null,
    };
  }
}
