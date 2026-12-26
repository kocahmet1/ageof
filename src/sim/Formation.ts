import type { FormationType, UnitEntity, Vec2 } from '../core/types';
import { UNITS } from './GameData';
import { computeFormationOffsets } from './Pathfinding';

export interface Frontage { facing: number; span: number }

function combatRank(unit: UnitEntity): number {
  const def = UNITS[unit.type];
  if (def.armorClasses.includes('spearman')) return 0;
  if (def.category === 'siege' || unit.type === 'monk' || unit.type === 'villager') return 3;
  return def.range > 2 ? 2 : 1;
}

// A drawn line specifies its width and outward normal. Center any partial
// rear rank instead of leaving the last soldiers stranded at the flank.
function drawnRanks(count: number, spacing: number, front: Frontage): Vec2[] {
  const across = Math.min(count, Math.max(Math.ceil(Math.sqrt(count) * .65),
    1 + Math.round(front.span / spacing)));
  const gap = Math.min(spacing * 1.55, Math.max(spacing, front.span / Math.max(1, across-1)));
  const c = Math.cos(front.facing), s = Math.sin(front.facing);
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / across);
    const inRow = Math.min(across, count - row * across);
    const lateral = (i % across - (inRow - 1) / 2) * gap;
    const depth = -row * spacing;
    return { x: depth*c - lateral*s, y: depth*s + lateral*c };
  });
}

/** Keep a small buffer for steering in single-tile gates and forest paths. */
export function navigationRadius(unit: UnitEntity): number {
  return Math.min(0.4, UNITS[unit.type].radius * 0.8);
}

/**
 * Lay out the destination in the direction of travel, retaining the group's
 * lateral ordering. Unit IDs break ties so drag-selection order has no effect.
 */
export function formationTargets(
  units: UnitEntity[],
  x: number,
  y: number,
  shape: FormationType,
  width: number,
  height: number,
  canStand: (x: number, y: number, radius: number) => boolean,
  front?: Frontage
): Vec2[] {
  if (units.length === 0) return [];
  if (units.length === 1 && !front) return [{ x, y }];
  units.sort((a, b) => a.id - b.id);
  const cx = units.reduce((sum, u) => sum + u.x, 0) / units.length;
  const cy = units.reduce((sum, u) => sum + u.y, 0) / units.length;
  const heading = front?.facing ?? Math.atan2(y - cy, x - cx);
  const radius = Math.max(...units.map(navigationRadius));
  const spacing = Math.max(1.05, ...units.map(u => UNITS[u.type].radius * 2.5));
  const slots = front ? drawnRanks(units.length, spacing, front) : computeFormationOffsets(units.length, shape, heading, spacing);

  // Move the entire formation back onto the map instead of compressing an
  // outer rank into a single coordinate. Center incomplete ranks on the click.
  function center(axis: 'x' | 'y', target: number, limit: number): void {
    const offsets = slots.map(p => p[axis]);
    const mean = offsets.reduce((a, b) => a + b, 0) / slots.length;
    const origin = Math.max(0.5 - Math.min(...offsets),
      Math.min(limit - 0.5 - Math.max(...offsets), target - mean));
    for (const p of slots) p[axis] += origin;
  }
  center('x', x, width);
  center('y', y, height);

  // Reserve clear slots first. Give displaced units distinct nearby positions
  // instead of sending a whole rank to the same side of a tree or building.
  const reserved = slots.filter(p => canStand(p.x, p.y, radius));
  const gapSq = (spacing * 0.84) ** 2;
  if (reserved.length < slots.length) {
    for (const slot of slots) {
      if (canStand(slot.x, slot.y, radius)) continue;
      let best: Vec2 | undefined;
      let distance = Infinity;
      for (let r = 0; r <= 8 && r - 0.5 < Math.sqrt(distance); r++) {
        for (let j = -r; j <= r; j++) {
          for (let i = -r; i <= r; i++) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
            const px = Math.floor(slot.x) + i + 0.5;
            const py = Math.floor(slot.y) + j + 0.5;
            const d = (px - slot.x) ** 2 + (py - slot.y) ** 2;
            if (d >= distance || !canStand(px, py, radius)) continue;
            if (reserved.some(p => (p.x - px) ** 2 + (p.y - py) ** 2 < gapSq)) continue;
            distance = d;
            best = { x: px, y: py };
          }
        }
      }
      if (best) {
        slot.x = best.x;
        slot.y = best.y;
        reserved.push(slot);
      }
    }
  }

  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const byFile = (a: Vec2, b: Vec2): number =>
    (a.y - b.y) * cos - (a.x - b.x) * sin;
  if (front) {
    // Sort by depth *after* obstacle displacement. Keep the chosen roles in
    // their own ranks during the path-shortening swaps below.
    slots.sort((a,b) => {
      const depth = (b.x-a.x)*cos + (b.y-a.y)*sin;
      return Math.abs(depth) > 1e-6 ? depth : byFile(a,b);
    });
    units.sort((a,b) => combatRank(a) - combatRank(b) || byFile(a,b));
  } else {
    slots.sort(byFile);
    units.sort(byFile);
  }

  // Pairwise swaps reduce total squared travel in multi-rank groups. Bound
  // the pass count so large armies never run an unbounded assignment search.
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        if (front && combatRank(units[i]) !== combatRank(units[j])) continue;
        const dot = (units[i].x - units[j].x) * (slots[i].x - slots[j].x)
          + (units[i].y - units[j].y) * (slots[i].y - slots[j].y);
        if (dot < -1e-6) {
          [slots[i], slots[j]] = [slots[j], slots[i]];
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return slots;
}
