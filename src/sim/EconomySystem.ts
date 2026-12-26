// Authentic Age of Empires II Economy System:
// Villager gathering, farming + auto-reseed, sheep capture, drop-off + auto-retarget,
// multi-villager construction formula, building/siege repair, and Market commodity trading.
// Pure TypeScript with zero DOM or rendering imports.

import type {
  BuildingEntity,
  CivId,
  PlayerState,
  ResourceNodeEntity,
  ResourceNodeType,
  ResourceType,
  UnitEntity,
} from '../core/types';
import { BUILDINGS, RESOURCE_NODE_DATA, UNITS } from './GameData';
import type { GameEngine } from './GameEngine';
import { hasTech } from './ProductionSystem';

const FARM_BASE_GATHER_RATE = 0.36;
const FARM_BASE_FOOD = 175;
const FARM_RESEED_WOOD_COST = 60;
const SHEEP_CAPTURE_RADIUS = 3.5;
const AUTO_RETARGET_RADIUS = 8.0;
const AUTO_BUILD_NEXT_RADIUS = 28.0;

// Tight AoE2:DE-style work distances (villager clearance is 0.24; perimeter slots sit at 0.27)
const BUILD_WALK_REACH = 0.36;
const BUILD_WORK_REACH = 0.58;
const BLOCKED_SITE_FALLBACK_REACH = 1.25;
const GATHER_EDGE_WALK_REACH = 0.36;
const GATHER_EDGE_WORK_REACH = 0.54;
const GATHER_OPEN_WALK_REACH = 0.62;
const GATHER_OPEN_WORK_REACH = 0.80;
const DROPOFF_WALK_REACH = 0.42;
const DROPOFF_WORK_REACH = 0.65;
const FARM_WORK_SPOT_REACH = 0.36;

/** Authentic AoE2 Market fee: Saracens pay 5%, Türkiye pays 15%, standard civs pay 30%. */
export function getMarketFee(civ: CivId): number {
  if (civ === 'saracens') return 0.05;
  if (civ === 'turkiye') return 0.15;
  return 0.3;
}

/** Authentic AoE2 multi-villager construction speed multiplier: 1 + (n - 1) / 3. */
export function getBuildSpeedMultiplier(numBuilders: number): number {
  const n = Math.max(1, numBuilders);
  return 1 + (n - 1) / 3;
}

/** Authentic AoE2 max food for a newly seeded farm based on Mill upgrades. */
export function getFarmMaxFood(player: PlayerState): number {
  let food = FARM_BASE_FOOD;
  if (hasTech(player, 'horse_collar')) food += 75;
  if (hasTech(player, 'heavy_plow')) food += 125;
  if (hasTech(player, 'crop_rotation')) food += 175;
  return food;
}

/** Authentic AoE2 villager carry capacity after Wheelbarrow, Hand Cart, and Heavy Plow. */
export function getVillagerCarryCapacity(player: PlayerState, isFarmer = false): number {
  let cap = 10;
  if (hasTech(player, 'wheelbarrow')) cap += 3;
  if (hasTech(player, 'hand_cart')) cap += 7;
  if (isFarmer && hasTech(player, 'heavy_plow')) cap += 1;
  return cap;
}

/** Authentic AoE2 villager gather rate (resources/sec) for a resource node type or farm. */
export function getVillagerGatherRate(
  player: PlayerState,
  source: ResourceNodeType | 'farm'
): number {
  let rate =
    source === 'farm'
      ? FARM_BASE_GATHER_RATE
      : RESOURCE_NODE_DATA[source].baseGatherRate;

  // Wood upgrades
  if (source === 'tree_oak' || source === 'tree_pine' || source === 'tree_palm') {
    if (hasTech(player, 'double_bit_axe')) rate *= 1.2;
    if (hasTech(player, 'bow_saw')) rate *= 1.2;
    if (hasTech(player, 'two_man_saw')) rate *= 1.1;
  }

  // Gold upgrades
  if (source === 'gold_mine') {
    if (hasTech(player, 'gold_mining')) rate *= 1.15;
    if (hasTech(player, 'gold_shaft_mining')) rate *= 1.15;
  }

  // Stone upgrades
  if (source === 'stone_mine') {
    if (hasTech(player, 'stone_mining')) rate *= 1.15;
    if (hasTech(player, 'stone_shaft_mining')) rate *= 1.15;
  }

  // Britons civ bonus: Shepherds work 25% faster
  if (source === 'sheep' && player.civ === 'britons') {
    rate *= 1.25;
  }

  return rate;
}

export class EconomySystem {
  // Fractional repair cost accumulators per player so smooth repair never stalls or overcharges
  private readonly repairWoodAccum = new Map<number, number>();
  private readonly repairStoneAccum = new Map<number, number>();
  private readonly activeBuilders = new Map<number, UnitEntity[]>();

  /** Executes a Market buy/sell of 100 units with dynamic global pricing and civ fee. */
  executeMarketTrade(
    engine: GameEngine,
    playerId: number,
    action: 'buy' | 'sell',
    resource: 'food' | 'wood' | 'stone'
  ): boolean {
    const player = engine.players[playerId];
    if (!player || player.defeated) return false;

    // Must own at least one constructed Market (or AVM for Türkiye)
    let hasMarket = false;
    for (const b of engine.buildings.values()) {
      if (b.ownerId === playerId && b.constructed && (b.type === 'market' || BUILDINGS[b.type].isMarket)) {
        hasMarket = true;
        break;
      }
    }
    if (!hasMarket) return false;

    const fee = getMarketFee(player.civ);
    const basePrice = engine.marketPrices[resource];

    if (action === 'buy') {
      const goldCost = Math.max(1, Math.round(basePrice * (1 + fee)));
      if (player.resources.gold < goldCost) return false;
      player.resources.gold -= goldCost;
      player.resources[resource] += 100;
      engine.marketPrices[resource] = Math.min(400, basePrice + 3);
      return true;
    } else {
      if (player.resources[resource] < 100) return false;
      const goldEarned = Math.max(1, Math.round(basePrice * (1 - fee)));
      player.resources[resource] -= 100;
      player.resources.gold += goldEarned;
      player.stats.goldCollected += goldEarned;
      engine.marketPrices[resource] = Math.max(20, basePrice - 3);
      return true;
    }
  }

  update(engine: GameEngine, dt: number): void {
    // 1. Sheep capture & ownership transfer
    this.updateSheepCapture(engine);

    // 2. Active builders map: buildingId -> list of villagers currently hammering within range
    const activeBuilders = this.activeBuilders;
    activeBuilders.clear();

    // 3. Process every non-garrisoned villager's economic orders
    for (const unit of engine.units.values()) {
      if (unit.garrisonedInId !== null || unit.knockedDownAt !== undefined) continue;
      if (unit.type !== 'villager') continue;

      switch (unit.order.type) {
        case 'gather':
          this.updateGatherOrder(engine, unit, dt);
          break;
        case 'return_resource':
          this.updateReturnResourceOrder(engine, unit);
          break;
        case 'build':
          this.updateBuildOrder(engine, unit, activeBuilders);
          break;
        case 'repair':
          this.updateRepairOrder(engine, unit, dt);
          break;
        default:
          break;
      }
    }

    // 4. Advance construction progress once per building using authentic AoE2 builder formula
    this.advanceConstruction(engine, activeBuilders, dt);
  }

  private updateSheepCapture(engine: GameEngine): void {
    const captureSq = SHEEP_CAPTURE_RADIUS * SHEEP_CAPTURE_RADIUS;
    const guardSq = 5.0 * 5.0;

    for (const res of engine.sheepNodes) {
      if (res.depleted) continue;
      if ((res.hp ?? 0) <= 0) continue; // already slaughtered carcass

      if (res.ownerId === -1) {
        // Neutral sheep: convert to closest unit within 3.5 tiles (spatial-grid query)
        let closestOwner = -1;
        let closestDistSq = captureSq;

        engine.forEachUnitInRadius(res.x, res.y, SHEEP_CAPTURE_RADIUS, (unit) => {
          if (unit.npc || unit.ownerId < 0) return;
          const dx = unit.x - res.x;
          const dy = unit.y - res.y;
          const dSq = dx * dx + dy * dy;
          if (dSq <= closestDistSq) {
            closestDistSq = dSq;
            closestOwner = unit.ownerId;
          }
        });

        if (closestOwner !== -1) {
          res.ownerId = closestOwner;
        }
      } else {
        // Owned sheep: can be stolen if enemy unit is within 3.5 tiles and NO friendly unit within 5 tiles
        let friendlyNear = false;
        let stealerOwner = -1;
        let stealerDistSq = captureSq;

        engine.forEachUnitInRadius(res.x, res.y, 5.0, (unit) => {
          if (friendlyNear || unit.npc || unit.ownerId < 0) return;
          const dx = unit.x - res.x;
          const dy = unit.y - res.y;
          const dSq = dx * dx + dy * dy;
          if (unit.ownerId === res.ownerId) {
            if (dSq <= guardSq) {
              friendlyNear = true;
            }
          } else if (dSq <= stealerDistSq) {
            stealerDistSq = dSq;
            stealerOwner = unit.ownerId;
          }
        });

        if (!friendlyNear && stealerOwner !== -1) {
          res.ownerId = stealerOwner;
        }
      }
    }
  }

  private updateGatherOrder(engine: GameEngine, unit: UnitEntity, dt: number): void {
    const player = engine.players[unit.ownerId];
    if (!player) return;

    const targetId = unit.order.targetEntityId;

    // Check if target is a Farm building
    if (targetId !== undefined) {
      const targetBuilding = engine.buildings.get(targetId);
      if (targetBuilding && BUILDINGS[targetBuilding.type].isFarm) {
        this.updateFarmGathering(engine, unit, player, targetBuilding, dt);
        return;
      }
    }

    // Otherwise target is a ResourceNodeEntity
    let node = targetId !== undefined ? engine.resources.get(targetId) : undefined;
    if (!node || node.depleted || node.amount <= 0 || node.resourceType === 'relic') {
      // If villager is already carrying something, drop it off first and remember fallback resourceType
      const fallback = unit.order.resourceFallbackType ?? unit.carryType ?? undefined;
      if (unit.carryAmount >= 1 && unit.carryType) {
        unit.order = {
          type: 'return_resource',
          targetX: unit.order.targetX ?? unit.x,
          targetY: unit.order.targetY ?? unit.y,
          resourceFallbackType: fallback,
        };
        this.pathToNearestDropOff(engine, unit);
        return;
      }

      // Search for nearest remaining node of same resourceType within 8 tiles
      if (fallback) {
        const replacement = this.findNearestResourceNode(
          engine,
          unit.order.targetX ?? unit.x,
          unit.order.targetY ?? unit.y,
          fallback,
          AUTO_RETARGET_RADIUS,
          unit.ownerId
        );
        if (replacement) {
          node = replacement;
          unit.order = {
            type: 'gather',
            targetEntityId: replacement.id,
            targetX: replacement.x,
            targetY: replacement.y,
            resourceFallbackType: fallback,
          };
          const { point: approach } = engine.findApproachPointForResource(unit, replacement);
          engine.computeUnitPath(unit, approach.x, approach.y);
        } else {
          unit.order = { type: 'idle' };
          unit.path = [];
          unit.animState = 'idle';
          return;
        }
      } else {
        unit.order = { type: 'idle' };
        unit.path = [];
        unit.animState = 'idle';
        return;
      }
    }

    const resType = node.resourceType as ResourceType;
    unit.order.resourceFallbackType = resType;
    unit.order.targetX = node.x;
    unit.order.targetY = node.y;

    const dx = node.x - unit.x;
    const dy = node.y - unit.y;
    const dist = Math.hypot(dx, dy);

    // Hemmed in by walls or by other workers? Reach a little further, and if
    // that is not enough, leave this one and find other work of the same kind.
    if (!unit.stall) {
      unit.stall = { id: node.id, best: dist, time: 0 };
    } else if (unit.stall.id !== node.id || dist < unit.stall.best - 0.12) {
      unit.stall.id = node.id;
      unit.stall.best = dist;
      unit.stall.time = 0;
    } else {
      unit.stall.time += dt;
    }
    const stretch = unit.stall.time > 2.5 && dist < 2.2;
    if (unit.stall.time > 9 && unit.animState !== 'gather' && unit.animState !== 'attack') {
      unit.stall = undefined;
      const other = this.findNearestResourceNode(engine, unit.x, unit.y, resType, AUTO_RETARGET_RADIUS, unit.ownerId, true, node.id);
      if (other) {
        engine.assignGatherOrder(unit, other.id);
        return;
      }
    }

    // Handle living Wild Boar: villager must hunt/kill it first (triggering Boar aggro!)
    if (node.type === 'boar' && (node.hp ?? 0) > 0) {
      const huntRange = 1.85;
      if (dist > huntRange) {
        if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
          engine.computeUnitPath(unit, node.x, node.y);
        }
        return;
      }

      unit.path = [];
      unit.pathIndex = 0;
      unit.facing = Math.atan2(dy, dx);
      unit.animState = 'attack';

      if (unit.attackCooldown <= 0) {
        const huntDmg = 5;
        node.hp = Math.max(0, (node.hp ?? 75) - huntDmg);
        node.aggroTargetId = unit.id; // Wild Boar charges back!
        unit.attackCooldown = 1.6;
        engine.addEffect('hit_spark', node.x, node.y, '#f87171', undefined, 8);
        engine.emitSound('bow_shot', unit.x, unit.y, 0.5);

        if (node.hp <= 0) {
          node.aggroTargetId = null;
          node.vx = 0;
          node.vy = 0;
          engine.addEffect('blood', node.x, node.y, '#dc2626', undefined, 16);
        }
      }
      return;
    }

    // Handle living Sheep: slaughter upon arrival
    if (node.type === 'sheep' && (node.hp ?? 0) > 0) {
      if (dist > 0.85 && !stretch) {
        if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
          engine.computeUnitPath(unit, node.x, node.y);
        }
        return;
      }
      node.hp = 0;
      node.ownerId = unit.ownerId;
      node.vx = 0;
      node.vy = 0;
    }

    // Walk right up to the resource edge before swinging axe/pickaxe (or close to carcass)
    const blocks = RESOURCE_NODE_DATA[node.type].blocksMovement;
    const walking = unit.pathIndex < unit.path.length;
    const workDist = blocks
      ? engine.distToRectEdge(unit.x, unit.y, node.tileX, node.tileY, 1)
      : dist;
    const walkReach = blocks ? GATHER_EDGE_WALK_REACH : GATHER_OPEN_WALK_REACH;
    const stopReach = blocks ? GATHER_EDGE_WORK_REACH : GATHER_OPEN_WORK_REACH;

    if (!(stretch && !blocks) && (workDist > stopReach || (workDist > walkReach && walking))) {
      if (!walking) {
        const { point: approach, accessible } = engine.findApproachPointForResource(unit, node);
        const distToApproach = Math.hypot(approach.x - unit.x, approach.y - unit.y);
        if (!accessible) {
          // Clicked resource is surrounded (e.g. interior forest tree): retarget nearest accessible node of same type
          const replacement = this.findNearestResourceNode(
            engine,
            distToApproach <= 0.65 ? unit.x : node.x,
            distToApproach <= 0.65 ? unit.y : node.y,
            resType,
            AUTO_RETARGET_RADIUS,
            unit.ownerId,
            true,
            node.id
          );
          if (replacement) {
            node = replacement;
            unit.order.targetEntityId = replacement.id;
            unit.order.targetX = replacement.x;
            unit.order.targetY = replacement.y;
            const nextApp = engine.findApproachPointForResource(unit, replacement);
            engine.computeUnitPath(unit, nextApp.point.x, nextApp.point.y);
            return;
          }
        }
        if (distToApproach <= 0.35 && workDist <= BLOCKED_SITE_FALLBACK_REACH) {
          // Already at closest standable spot on a blocked cluster — harvest rather than stall
        } else {
          engine.computeUnitPath(unit, approach.x, approach.y);
          return;
        }
      } else {
        return;
      }
    }

    // In range: harvest resource
    unit.path = [];
    unit.pathIndex = 0;
    unit.facing = Math.atan2(dy, dx);
    unit.animState = 'gather';

    // Switching resource types resets carried load
    if (unit.carryType !== null && unit.carryType !== resType) {
      unit.carryAmount = 0;
    }
    unit.carryType = resType;

    const carryCap = getVillagerCarryCapacity(player, false);
    const rate = getVillagerGatherRate(player, node.type);
    const spaceLeft = Math.max(0, carryCap - unit.carryAmount);
    const harvested = Math.min(rate * dt, node.amount, spaceLeft);

    node.amount -= harvested;
    unit.carryAmount += harvested;
    unit.gatherTimer += dt;

    // Periodic ambient gather sound
    if (unit.gatherTimer >= 1.4) {
      unit.gatherTimer = 0;
      if (unit.ownerId === engine.humanPlayerId) {
        if (resType === 'wood') {
          engine.emitSound('chop', unit.x, unit.y, 0.35);
        } else if (resType === 'gold' || resType === 'stone') {
          engine.emitSound('mine', unit.x, unit.y, 0.35);
        } else {
          engine.emitSound('farm', unit.x, unit.y, 0.25);
        }
      }
    }

    // Deplete node if exhausted
    if (node.amount <= 0.001) {
      node.amount = 0;
      if (RESOURCE_NODE_DATA[node.type].blocksMovement) {
        engine.pathfinder.setBlocked(node.tileX, node.tileY, 0);
      }
      engine.removeResourceNode(node);
    }

    // Return to drop-off once full or node depleted
    if (unit.carryAmount >= carryCap - 0.01 || (node.depleted && unit.carryAmount >= 0.5)) {
      unit.order = {
        type: 'return_resource',
        targetEntityId: node.depleted ? undefined : node.id,
        targetX: node.x,
        targetY: node.y,
        resourceFallbackType: resType,
      };
      this.pathToNearestDropOff(engine, unit);
    }
  }

  private updateFarmGathering(
    engine: GameEngine,
    unit: UnitEntity,
    player: PlayerState,
    farm: BuildingEntity,
    dt: number
  ): void {
    // If farm isn't built yet, assist construction first
    if (!farm.constructed) {
      const spot = engine.findFarmWorkPointForUnit(unit, farm);
      unit.order = {
        type: 'build',
        targetEntityId: farm.id,
        targetX: spot.x,
        targetY: spot.y,
      };
      engine.computeUnitPath(unit, spot.x, spot.y);
      return;
    }

    const cx = farm.tileX + farm.size * 0.5;
    const cy = farm.tileY + farm.sizeY * 0.5;
    let spotX = unit.order.targetX ?? cx;
    let spotY = unit.order.targetY ?? cy;
    const minX = farm.tileX + 0.45;
    const maxX = farm.tileX + farm.size - 0.45;
    const minY = farm.tileY + 0.45;
    const maxY = farm.tileY + farm.sizeY - 0.45;
    if (
      spotX < minX ||
      spotX > maxX ||
      spotY < minY ||
      spotY > maxY ||
      Math.hypot(spotX - cx, spotY - cy) < 0.1
    ) {
      const spot = engine.findFarmWorkPointForUnit(unit, farm);
      spotX = spot.x;
      spotY = spot.y;
      unit.order.targetX = spotX;
      unit.order.targetY = spotY;
    }

    const dist = Math.hypot(spotX - unit.x, spotY - unit.y);
    if (dist > FARM_WORK_SPOT_REACH) {
      if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
        engine.computeUnitPath(unit, spotX, spotY);
      }
      return;
    }

    unit.path = [];
    unit.pathIndex = 0;
    unit.facing = Math.atan2(cy - unit.y, cx - unit.x);
    unit.animState = 'gather';

    if (unit.carryType !== null && unit.carryType !== 'food') {
      unit.carryAmount = 0;
    }
    unit.carryType = 'food';

    const foodLeft = farm.farmFoodRemaining ?? 0;
    const carryCap = getVillagerCarryCapacity(player, true);
    const rate = getVillagerGatherRate(player, 'farm');
    const prevCarry = unit.carryAmount;
    const spaceLeft = Math.max(0, carryCap - unit.carryAmount);
    const harvested = Math.min(rate * dt, foodLeft, spaceLeft);

    farm.farmFoodRemaining = Math.max(0, foodLeft - harvested);
    unit.carryAmount += harvested;
    unit.gatherTimer += dt;

    if (unit.gatherTimer >= 1.6) {
      unit.gatherTimer = 0;
      if (unit.ownerId === engine.humanPlayerId) {
        engine.emitSound('farm', unit.x, unit.y, 0.25);
      }
    }

    // Handle farm depletion & auto-reseed
    let farmRemoved = false;
    if ((farm.farmFoodRemaining ?? 0) <= 0.001) {
      if (player.autoReseedFarms && player.resources.wood >= FARM_RESEED_WOOD_COST) {
        player.resources.wood -= FARM_RESEED_WOOD_COST;
        farm.farmFoodRemaining = getFarmMaxFood(player);
        farm.hp = farm.maxHp;
        engine.addEffect('dust', cx, cy, '#a3e635', 'Reseeded', 22);
      } else {
        engine.removeBuilding(farm.id, false);
        farmRemoved = true;
      }
    }

    if (unit.carryAmount >= carryCap - 0.01 || (farmRemoved && unit.carryAmount >= 0.5)) {
      unit.order = {
        type: 'return_resource',
        targetEntityId: farmRemoved ? undefined : farm.id,
        targetX: cx,
        targetY: cy,
        resourceFallbackType: 'food',
      };
      this.pathToNearestDropOff(engine, unit);
    } else if (farmRemoved) {
      unit.order = { type: 'idle' };
      unit.animState = 'idle';
    } else if (Math.floor(prevCarry / 4) !== Math.floor(unit.carryAmount / 4)) {
      // Periodically step to another furrow inside the plot like AoE2 farmers
      const spots = engine.getFarmWorkPoints(farm);
      let curIdx = 0;
      let bestSq = Infinity;
      for (let i = 0; i < spots.length; i++) {
        const dSq = (spots[i].x - spotX) ** 2 + (spots[i].y - spotY) ** 2;
        if (dSq < bestSq) {
          bestSq = dSq;
          curIdx = i;
        }
      }
      const nextSpot = spots[(curIdx + 1) % spots.length];
      unit.order.targetX = nextSpot.x;
      unit.order.targetY = nextSpot.y;
      engine.computeUnitPath(unit, nextSpot.x, nextSpot.y);
    }
  }

  private updateReturnResourceOrder(engine: GameEngine, unit: UnitEntity): void {
    const player = engine.players[unit.ownerId];
    if (!player) return;

    if (!unit.carryType || unit.carryAmount <= 0.01) {
      this.resumeGatheringAfterDropOff(engine, unit);
      return;
    }

    const dropOff = this.findNearestDropOff(engine, unit.ownerId, unit.x, unit.y, unit.carryType);
    if (!dropOff) {
      unit.order = { type: 'idle' };
      unit.path = [];
      unit.animState = 'idle';
      return;
    }

    const edgeDist = engine.distToBuildingEdge(unit.x, unit.y, dropOff);
    const walking = unit.pathIndex < unit.path.length;
    if (edgeDist > DROPOFF_WORK_REACH || (edgeDist > DROPOFF_WALK_REACH && walking)) {
      if (!walking) {
        const pt = engine.findApproachPointForBuilding(unit.x, unit.y, dropOff, unit);
        if (Math.hypot(pt.x - unit.x, pt.y - unit.y) > 0.35 || edgeDist > BLOCKED_SITE_FALLBACK_REACH) {
          engine.computeUnitPath(unit, pt.x, pt.y);
          return;
        }
      } else {
        return;
      }
    }

    // Deposit carried resources
    const amount = Math.max(1, Math.round(unit.carryAmount));
    const rType = unit.carryType;
    player.resources[rType] += amount;

    if (rType === 'food') player.stats.foodCollected += amount;
    else if (rType === 'wood') player.stats.woodCollected += amount;
    else if (rType === 'gold') player.stats.goldCollected += amount;
    else if (rType === 'stone') player.stats.stoneCollected += amount;

    const dropColor =
      rType === 'food'
        ? '#f87171'
        : rType === 'wood'
          ? '#a16207'
          : rType === 'gold'
            ? '#facc15'
            : '#cbd5e1';
    engine.addEffect('resource_dropoff', unit.x, unit.y, dropColor, `+${amount}`, 22);

    unit.carryAmount = 0;
    unit.path = [];
    unit.pathIndex = 0;

    this.resumeGatheringAfterDropOff(engine, unit);
  }

  private resumeGatheringAfterDropOff(engine: GameEngine, unit: UnitEntity): void {
    const savedTargetId = unit.order.targetEntityId;
    const fallbackType = unit.order.resourceFallbackType ?? unit.carryType ?? undefined;
    const lastX = unit.order.targetX ?? unit.x;
    const lastY = unit.order.targetY ?? unit.y;

    // 1. Return to the exact same farm if still alive
    if (savedTargetId !== undefined) {
      const farm = engine.buildings.get(savedTargetId);
      if (farm && BUILDINGS[farm.type].isFarm) {
        const spot = engine.findFarmWorkPointForUnit(unit, farm);
        unit.order = {
          type: 'gather',
          targetEntityId: farm.id,
          targetX: spot.x,
          targetY: spot.y,
          resourceFallbackType: 'food',
        };
        engine.computeUnitPath(unit, spot.x, spot.y);
        return;
      }

      // 2. Return to the exact same resource node if not depleted
      const node = engine.resources.get(savedTargetId);
      if (node && !node.depleted && node.amount > 0) {
        unit.order = {
          type: 'gather',
          targetEntityId: node.id,
          targetX: node.x,
          targetY: node.y,
          resourceFallbackType: node.resourceType as ResourceType,
        };
        const { point: approach } = engine.findApproachPointForResource(unit, node);
        engine.computeUnitPath(unit, approach.x, approach.y);
        return;
      }
    }

    // 3. Auto-retarget nearest remaining node of same resourceType within 8 tiles
    if (fallbackType) {
      const nextNode = this.findNearestResourceNode(
        engine,
        lastX,
        lastY,
        fallbackType,
        AUTO_RETARGET_RADIUS,
        unit.ownerId
      );
      if (nextNode) {
        unit.order = {
          type: 'gather',
          targetEntityId: nextNode.id,
          targetX: nextNode.x,
          targetY: nextNode.y,
          resourceFallbackType: fallbackType,
        };
        const { point: approach } = engine.findApproachPointForResource(unit, nextNode);
        engine.computeUnitPath(unit, approach.x, approach.y);
        return;
      }
    }

    unit.order = { type: 'idle' };
    unit.animState = 'idle';
  }

  private updateBuildOrder(
    engine: GameEngine,
    unit: UnitEntity,
    activeBuilders: Map<number, UnitEntity[]>
  ): void {
    const targetId = unit.order.targetEntityId;
    if (targetId === undefined) {
      unit.order = { type: 'idle' };
      return;
    }

    const building = engine.buildings.get(targetId);
    if (!building || building.ownerId !== unit.ownerId) {
      unit.order = { type: 'idle' };
      unit.path = [];
      unit.animState = 'idle';
      return;
    }

    if (building.constructed) {
      // Building already finished — seamlessly continue onto nearby unfinished buildings first
      if (this.assignNextUnfinishedBuilding(engine, unit, building.id)) {
        return;
      }
      if (BUILDINGS[building.type].isFarm) {
        engine.assignGatherOrder(unit, building.id);
      } else {
        unit.order = { type: 'idle' };
        unit.animState = 'idle';
      }
      return;
    }

    const bx = building.tileX + building.size * 0.5;
    const by = building.tileY + building.sizeY * 0.5;

    if (BUILDINGS[building.type].isFarm) {
      let spotX = unit.order.targetX ?? bx;
      let spotY = unit.order.targetY ?? by;
      const minX = building.tileX + 0.45;
      const maxX = building.tileX + building.size - 0.45;
      const minY = building.tileY + 0.45;
      const maxY = building.tileY + building.sizeY - 0.45;
      if (spotX < minX || spotX > maxX || spotY < minY || spotY > maxY) {
        const spot = engine.findFarmWorkPointForUnit(unit, building);
        spotX = spot.x;
        spotY = spot.y;
        unit.order.targetX = spotX;
        unit.order.targetY = spotY;
      }
      if (Math.hypot(spotX - unit.x, spotY - unit.y) > 0.42) {
        if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
          engine.computeUnitPath(unit, spotX, spotY);
        }
        return;
      }
      unit.path = [];
      unit.pathIndex = 0;
      unit.facing = Math.atan2(by - unit.y, bx - unit.x);
      unit.animState = 'build';
    } else {
      const edgeDist = engine.distToBuildingEdge(unit.x, unit.y, building);
      const walking = unit.pathIndex < unit.path.length;
      // Walk right up to the foundation perimeter before swinging.
      if (edgeDist > BUILD_WORK_REACH || (edgeDist > BUILD_WALK_REACH && walking)) {
        if (!walking) {
          const pt = engine.findApproachPointForBuilding(unit.x, unit.y, building, unit);
          if (Math.hypot(pt.x - unit.x, pt.y - unit.y) > 0.35 || edgeDist > BLOCKED_SITE_FALLBACK_REACH) {
            engine.computeUnitPath(unit, pt.x, pt.y);
            return;
          }
        } else {
          return;
        }
      }

      // Actively building
      unit.path = [];
      unit.pathIndex = 0;
      const nearX = Math.max(building.tileX, Math.min(building.tileX + building.size, unit.x));
      const nearY = Math.max(building.tileY, Math.min(building.tileY + building.sizeY, unit.y));
      unit.facing = edgeDist > 0.01 ? Math.atan2(nearY - unit.y, nearX - unit.x) : Math.atan2(by - unit.y, bx - unit.x);
      unit.animState = 'build';
    }

    let list = activeBuilders.get(building.id);
    if (!list) {
      list = [];
      activeBuilders.set(building.id, list);
    }
    list.push(unit);
  }

  private advanceConstruction(
    engine: GameEngine,
    activeBuilders: Map<number, UnitEntity[]>,
    dt: number
  ): void {
    for (const [buildingId, builders] of activeBuilders.entries()) {
      const building = engine.buildings.get(buildingId);
      if (!building || building.constructed || builders.length === 0) continue;

      const player = engine.players[building.ownerId];
      if (!player) continue;

      const def = BUILDINGS[building.type];
      const speedMult = getBuildSpeedMultiplier(builders.length);
      const progressDelta = (speedMult * dt) / Math.max(1, def.buildTime);

      const prevProgress = building.buildProgress;
      building.buildProgress = Math.min(1, building.buildProgress + progressDelta);
      const hpGain = (building.buildProgress - prevProgress) * building.maxHp;
      building.hp = Math.min(building.maxHp, building.hp + hpGain);

      // Periodic hammer sound
      if (engine.tick % 16 === 0 && building.ownerId === engine.humanPlayerId) {
        engine.emitSound(
          'build_hammer',
          building.tileX + building.size * 0.5,
          building.tileY + building.sizeY * 0.5,
          0.35
        );
      }

      if (building.buildProgress >= 1) {
        building.buildProgress = 1;
        building.constructed = true;
        building.hp = Math.min(building.maxHp, Math.max(building.hp, Math.round(building.maxHp * 0.1)));
        player.stats.buildingsBuilt++;

        if (def.isFarm) {
          building.farmFoodRemaining = getFarmMaxFood(player);
        }

        if (building.type === 'gate' && !building.gateLocked) {
          engine.blockBuilding(building, 2);
        }

        if (building.type === 'wonder') {
          player.wonderBuiltTick = engine.tick;
          engine.addAlert(
            `${player.name} has constructed a Wonder! Wonder Victory in 200 seconds!`,
            'warning',
            building.tileX + building.size * 0.5,
            building.tileY + building.sizeY * 0.5
          );
        }

        engine.recalculatePlayerPop(player.id);

        const cx = building.tileX + building.size * 0.5;
        const cy = building.tileY + building.sizeY * 0.5;
        engine.addEffect('build_complete', cx, cy, '#fde047', `${def.name} complete`, 30);
        if (building.ownerId === engine.humanPlayerId) {
          engine.emitSound('build_complete', cx, cy, 0.75);
        }

        // Transition builders automatically to nearby unfinished buildings or productive work
        for (let i = 0; i < builders.length; i++) {
          const v = builders[i];
          if (v.queued?.length) {
            v.order = { type: 'idle' };
            v.animState = 'idle';
            continue;
          }
          if (this.assignNextUnfinishedBuilding(engine, v, building.id)) {
            continue;
          }
          if (def.isFarm && i === 0) {
            engine.assignGatherOrder(v, building.id);
          } else if (def.dropOffFor && def.dropOffFor.length > 0 && building.type !== 'town_center') {
            const nearest = this.findNearestDropOffResource(
              engine,
              cx,
              cy,
              def.dropOffFor,
              7.0,
              player.id
            );
            if (nearest) {
              engine.assignGatherOrder(v, nearest.id);
            } else {
              v.order = { type: 'idle' };
              v.animState = 'idle';
            }
          } else {
            v.order = { type: 'idle' };
            v.animState = 'idle';
          }
        }
      }
    }
  }

  private updateRepairOrder(engine: GameEngine, unit: UnitEntity, dt: number): void {
    const player = engine.players[unit.ownerId];
    const targetId = unit.order.targetEntityId;
    if (!player || targetId === undefined) {
      unit.order = { type: 'idle' };
      return;
    }

    // Repair target can be a friendly Building or friendly Siege unit
    const bldg = engine.buildings.get(targetId);
    if (bldg && bldg.ownerId === unit.ownerId) {
      if (!bldg.constructed) {
        unit.order = {
          type: 'build',
          targetEntityId: bldg.id,
          targetX: bldg.tileX + bldg.size * 0.5,
          targetY: bldg.tileY + bldg.sizeY * 0.5,
        };
        return;
      }
      if (bldg.hp >= bldg.maxHp) {
        unit.order = { type: 'idle' };
        unit.animState = 'idle';
        return;
      }

      const edgeDist = engine.distToBuildingEdge(unit.x, unit.y, bldg);
      const walking = unit.pathIndex < unit.path.length;
      if (edgeDist > BUILD_WORK_REACH || (edgeDist > BUILD_WALK_REACH && walking)) {
        if (!walking) {
          const pt = engine.findApproachPointForBuilding(unit.x, unit.y, bldg, unit);
          if (Math.hypot(pt.x - unit.x, pt.y - unit.y) > 0.35 || edgeDist > BLOCKED_SITE_FALLBACK_REACH) {
            engine.computeUnitPath(unit, pt.x, pt.y);
            return;
          }
        } else {
          return;
        }
      }

      unit.path = [];
      unit.pathIndex = 0;
      const bx = bldg.tileX + bldg.size * 0.5;
      const by = bldg.tileY + bldg.sizeY * 0.5;
      const nearX = Math.max(bldg.tileX, Math.min(bldg.tileX + bldg.size, unit.x));
      const nearY = Math.max(bldg.tileY, Math.min(bldg.tileY + bldg.sizeY, unit.y));
      unit.facing = edgeDist > 0.01 ? Math.atan2(nearY - unit.y, nearX - unit.x) : Math.atan2(by - unit.y, bx - unit.x);
      unit.animState = 'build';

      const def = BUILDINGS[bldg.type];
      const healPerSec = Math.max(12, bldg.maxHp / (Math.max(10, def.buildTime) * 1.5));
      const hpToHeal = Math.min(bldg.maxHp - bldg.hp, healPerSec * dt);
      const frac = hpToHeal / Math.max(1, bldg.maxHp);

      // Repairing 100% HP costs 50% of building's wood/stone cost
      const woodCost = (def.cost.wood ?? 0) * 0.5 * frac;
      const stoneCost = (def.cost.stone ?? 0) * 0.5 * frac;

      if (!this.consumeRepairCost(player, woodCost, stoneCost)) {
        unit.order = { type: 'idle' };
        unit.animState = 'idle';
        return;
      }

      bldg.hp = Math.min(bldg.maxHp, bldg.hp + hpToHeal);
      if (engine.tick % 20 === 0 && unit.ownerId === engine.humanPlayerId) {
        engine.emitSound('build_hammer', bx, by, 0.3);
      }
      return;
    }

    const siege = engine.units.get(targetId);
    if (siege && siege.ownerId === unit.ownerId && UNITS[siege.type].category === 'siege') {
      if (siege.hp >= siege.maxHp) {
        unit.order = { type: 'idle' };
        unit.animState = 'idle';
        return;
      }

      const dist = Math.hypot(siege.x - unit.x, siege.y - unit.y);
      const walking = unit.pathIndex < unit.path.length;
      if (dist > 1.08 || (dist > 0.92 && walking)) {
        if (!walking) {
          engine.computeUnitPath(unit, siege.x, siege.y);
        }
        return;
      }

      unit.path = [];
      unit.pathIndex = 0;
      unit.facing = Math.atan2(siege.y - unit.y, siege.x - unit.x);
      unit.animState = 'build';

      const def = UNITS[siege.type];
      const hpToHeal = Math.min(siege.maxHp - siege.hp, 15 * dt);
      const frac = hpToHeal / Math.max(1, siege.maxHp);
      const woodCost = (def.cost.wood ?? 100) * 0.5 * frac;

      if (!this.consumeRepairCost(player, woodCost, 0)) {
        unit.order = { type: 'idle' };
        unit.animState = 'idle';
        return;
      }

      siege.hp = Math.min(siege.maxHp, siege.hp + hpToHeal);
      return;
    }

    unit.order = { type: 'idle' };
    unit.animState = 'idle';
  }

  private consumeRepairCost(player: PlayerState, woodFrac: number, stoneFrac: number): boolean {
    if (woodFrac > 0 && player.resources.wood <= 0) return false;
    if (stoneFrac > 0 && player.resources.stone <= 0) return false;

    const prevW = (this.repairWoodAccum.get(player.id) ?? 0) + woodFrac;
    const prevS = (this.repairStoneAccum.get(player.id) ?? 0) + stoneFrac;

    const wholeW = Math.floor(prevW);
    const wholeS = Math.floor(prevS);

    if (wholeW > player.resources.wood || wholeS > player.resources.stone) {
      return false;
    }

    player.resources.wood -= wholeW;
    player.resources.stone -= wholeS;
    this.repairWoodAccum.set(player.id, prevW - wholeW);
    this.repairStoneAccum.set(player.id, prevS - wholeS);
    return true;
  }

  findNearestDropOff(
    engine: GameEngine,
    playerId: number,
    x: number,
    y: number,
    resourceType: ResourceType
  ): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestDist = Infinity;

    for (const b of engine.dropOffBuildings) {
      if (b.ownerId !== playerId || !b.constructed) continue;
      const def = BUILDINGS[b.type];
      if (!def.dropOffFor || !def.dropOffFor.includes(resourceType)) continue;
      const d = engine.distToBuildingEdge(x, y, b);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }

    return best;
  }

  pathToNearestDropOff(engine: GameEngine, unit: UnitEntity): void {
    if (!unit.carryType) return;
    const dropOff = this.findNearestDropOff(engine, unit.ownerId, unit.x, unit.y, unit.carryType);
    if (!dropOff) return;
    const pt = engine.findApproachPointForBuilding(unit.x, unit.y, dropOff, unit);
    engine.computeUnitPath(unit, pt.x, pt.y);
  }

  findNearestResourceNode(
    engine: GameEngine,
    x: number,
    y: number,
    resourceType: ResourceType,
    maxRadius: number,
    playerId: number,
    requireAccessible = false,
    excludeId?: number
  ): ResourceNodeEntity | null {
    const team = engine.players[playerId]?.team ?? -1;
    let bestAccessible: ResourceNodeEntity | null = null;
    let bestAccessibleDistSq = maxRadius * maxRadius;
    let bestAny: ResourceNodeEntity | null = null;
    let bestAnyDistSq = maxRadius * maxRadius;

    // Expanding spatial-bucket search avoids scanning 15,000 map resources on every retarget
    const rings = maxRadius > 32 ? [14, 32, maxRadius] : maxRadius > 14 ? [14, maxRadius] : [maxRadius];
    for (let ri = 0; ri < rings.length; ri++) {
      const r = rings[ri];
      const limitSq = Math.min(r * r, bestAnyDistSq);
      engine.forEachResourceInRadius(x, y, r, resourceType, (node) => {
        if (excludeId !== undefined && node.id === excludeId) return;
        // Avoid auto-retargeting onto dangerous living boars or another player's sheep
        if (node.type === 'boar' && (node.hp ?? 0) > 0) return;
        if (node.type === 'sheep' && node.ownerId !== -1 && node.ownerId !== playerId) return;

        const dx = node.x - x;
        const dy = node.y - y;
        const dSq = dx * dx + dy * dy;
        if (dSq >= bestAnyDistSq && dSq >= bestAccessibleDistSq) return;
        if (dSq > limitSq && dSq >= bestAccessibleDistSq) return;

        const accessible = engine.isResourceNodeAccessible(node, 0.24, team);
        if (accessible && dSq < bestAccessibleDistSq) {
          bestAccessibleDistSq = dSq;
          bestAccessible = node;
        }
        if (!requireAccessible && dSq < bestAnyDistSq) {
          bestAnyDistSq = dSq;
          bestAny = node;
        }
      });
      if (bestAccessible) return bestAccessible;
    }

    return bestAccessible ?? (requireAccessible ? null : bestAny);
  }

  private findNearestUnfinishedBuilding(
    engine: GameEngine,
    playerId: number,
    x: number,
    y: number,
    maxRadius: number,
    excludeId?: number
  ): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestDist = maxRadius;

    for (const b of engine.buildings.values()) {
      if (b.ownerId !== playerId || b.constructed || b.hp <= 0) continue;
      if (excludeId !== undefined && b.id === excludeId) continue;
      const d = engine.distToBuildingEdge(x, y, b);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }

    return best;
  }

  private assignNextUnfinishedBuilding(
    engine: GameEngine,
    unit: UnitEntity,
    excludeId?: number
  ): boolean {
    const next = this.findNearestUnfinishedBuilding(
      engine,
      unit.ownerId,
      unit.x,
      unit.y,
      AUTO_BUILD_NEXT_RADIUS,
      excludeId
    );
    if (!next) return false;

    const pt = engine.findApproachPointForBuilding(unit.x, unit.y, next, unit);
    unit.order = {
      type: 'build',
      targetEntityId: next.id,
      targetX: BUILDINGS[next.type].isFarm ? pt.x : next.tileX + next.size * 0.5,
      targetY: BUILDINGS[next.type].isFarm ? pt.y : next.tileY + next.sizeY * 0.5,
    };
    engine.computeUnitPath(unit, pt.x, pt.y);
    return true;
  }

  private findNearestDropOffResource(
    engine: GameEngine,
    x: number,
    y: number,
    acceptedTypes: ResourceType[],
    maxRadius: number,
    playerId: number
  ): ResourceNodeEntity | null {
    for (const rType of acceptedTypes) {
      const node = this.findNearestResourceNode(engine, x, y, rType, maxRadius, playerId);
      if (node) return node;
    }
    return null;
  }
}
