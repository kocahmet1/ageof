// Shared Wall-Line Drag Computation & Automatic Gate Orientation Detection.
// Pure TypeScript with zero DOM or PixiJS imports so simulation, renderer, and tests share identical math.

import type { BuildingEntity, GateOrientation } from '../core/types';
import { HALF_TILE_H, HALF_TILE_W } from '../render/IsoMath';

export interface TileCoord {
  tileX: number;
  tileY: number;
}

const MAX_WALL_LINE_TILES = 64;

// The 8 clean wall directions in tile space and their exact 2:1 isometric screen vectors:
// - Cardinal tile axes (1,0) & (0,1) => NW-SE and NE-SW isometric straight walls
// - Diagonal tile axes (1,1) & (1,-1) => N-S vertical and E-W horizontal screen walls
const WALL_DIRECTIONS: ReadonlyArray<{
  stepX: number;
  stepY: number;
  screenX: number;
  screenY: number;
  screenLenSq: number;
  screenLen: number;
}> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
].map(([stepX, stepY]) => {
  const screenX = (stepX - stepY) * HALF_TILE_W;
  const screenY = (stepX + stepY) * HALF_TILE_H;
  const screenLenSq = screenX * screenX + screenY * screenY;
  return {
    stepX,
    stepY,
    screenX,
    screenY,
    screenLenSq,
    screenLen: Math.sqrt(screenLenSq),
  };
});

/**
 * Computes a crisp 8-way isometric straight wall line from `(startX, startY)` toward `(endX, endY)`.
 * Snaps cleanly in 2:1 isometric screen space to the closest of the 8 orientations
 * (NW–SE, NE–SW, horizontal E–W, or vertical N–S) so dragged walls stay straight with no kinks.
 */
export function computeWallLineTiles(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  mapWidth?: number,
  mapHeight?: number,
  maxTiles = MAX_WALL_LINE_TILES
): TileCoord[] {
  const x0 = Math.floor(startX);
  const y0 = Math.floor(startY);
  const x1 = Math.floor(endX);
  const y1 = Math.floor(endY);

  const inBounds = (tx: number, ty: number): boolean => {
    if (mapWidth !== undefined && (tx < 1 || tx >= mapWidth - 1)) return false;
    if (mapHeight !== undefined && (ty < 1 || ty >= mapHeight - 1)) return false;
    return true;
  };

  const dx = x1 - x0;
  const dy = y1 - y0;
  if (dx === 0 && dy === 0) {
    return inBounds(x0, y0) ? [{ tileX: x0, tileY: y0 }] : [];
  }

  const deltaScreenX = (dx - dy) * HALF_TILE_W;
  const deltaScreenY = (dx + dy) * HALF_TILE_H;
  const deltaScreenLen = Math.hypot(deltaScreenX, deltaScreenY);

  if (deltaScreenLen < 1e-6) {
    return inBounds(x0, y0) ? [{ tileX: x0, tileY: y0 }] : [];
  }

  let bestDir = WALL_DIRECTIONS[0];
  let bestCos = -Infinity;

  for (let i = 0; i < WALL_DIRECTIONS.length; i++) {
    const dir = WALL_DIRECTIONS[i];
    const dot = deltaScreenX * dir.screenX + deltaScreenY * dir.screenY;
    const cos = dot / (deltaScreenLen * dir.screenLen);
    if (cos > bestCos) {
      bestCos = cos;
      bestDir = dir;
    }
  }

  const stepLenSq = bestDir.stepX * bestDir.stepX + bestDir.stepY * bestDir.stepY;
  const projectedSteps = Math.round((dx * bestDir.stepX + dy * bestDir.stepY) / stepLenSq);
  const steps = Math.max(0, Math.min(maxTiles - 1, projectedSteps));

  const out: TileCoord[] = [];
  for (let i = 0; i <= steps; i++) {
    const tx = x0 + bestDir.stepX * i;
    const ty = y0 + bestDir.stepY * i;
    if (!inBounds(tx, ty)) break;
    out.push({ tileX: tx, tileY: ty });
  }
  return out;
}

function isWallLikeBuilding(b: BuildingEntity): boolean {
  return (
    b.type === 'stone_wall' ||
    b.type === 'palisade_wall' ||
    b.type === 'gate' ||
    b.type === 'watch_tower' ||
    b.type === 'guard_tower' ||
    b.type === 'keep' ||
    b.type === 'bombard_tower'
  );
}

function isPureWallBuilding(b: BuildingEntity): boolean {
  return b.type === 'stone_wall' || b.type === 'palisade_wall' || b.type === 'gate';
}

/**
 * Automatically detects the ideal Gate orientation (`'ne_sw'` vs `'nw_se'`) for a `size × size`
 * gate placed at `(tileX, tileY)` based on adjacent walls, openings between walls, or existing
 * straight wall tiles underneath the footprint.
 *
 * Orientation convention (matching `gate.png` / `gate_east.png` in 2:1 isometric projection):
 * - `'ne_sw'`: wall spans along the `ty` axis (NE <-> SW on screen); units pass NW <-> SE.
 * - `'nw_se'`: wall spans along the `tx` axis (NW <-> SE on screen); units pass NE <-> SW.
 */
export function detectGateOrientation(
  buildings: Iterable<BuildingEntity>,
  tileX: number,
  tileY: number,
  size = 2,
  fallback: GateOrientation = 'ne_sw'
): GateOrientation {
  let scoreNwSe = 0; // Wall runs along X axis (walls on x = tileX-1 / tileX+size)
  let scoreNeSw = 0; // Wall runs along Y axis (walls on y = tileY-1 / tileY+size)

  let hasNwSide = false;
  let hasSeSide = false;
  let hasNeSide = false;
  let hasSwSide = false;

  const insideWallXs = new Set<number>();
  const insideWallYs = new Set<number>();
  let insideWallCount = 0;

  for (const b of buildings) {
    if (b.hp <= 0 || !isWallLikeBuilding(b)) continue;

    const pureWall = isPureWallBuilding(b);
    const nearWeight = pureWall ? 5 : 2;
    const farWeight = pureWall ? 2 : 1;

    for (let by = b.tileY; by < b.tileY + b.sizeY; by++) {
      for (let bx = b.tileX; bx < b.tileX + b.size; bx++) {
        const withinX = bx >= tileX && bx < tileX + size;
        const withinY = by >= tileY && by < tileY + size;

        // Walls directly underneath the gate footprint (when replacing an existing wall segment)
        if (withinX && withinY && (b.type === 'stone_wall' || b.type === 'palisade_wall')) {
          insideWallXs.add(bx);
          insideWallYs.add(by);
          insideWallCount++;
          continue;
        }

        // NW / SE sides -> wall running along X axis => 'nw_se'
        if (withinY) {
          if (bx === tileX - 1) {
            scoreNwSe += nearWeight;
            if (pureWall) hasNwSide = true;
          } else if (bx === tileX + size) {
            scoreNwSe += nearWeight;
            if (pureWall) hasSeSide = true;
          } else if (bx === tileX - 2 || bx === tileX + size + 1) {
            scoreNwSe += farWeight;
          }
        }

        // NE / SW sides -> wall running along Y axis => 'ne_sw'
        if (withinX) {
          if (by === tileY - 1) {
            scoreNeSw += nearWeight;
            if (pureWall) hasNeSide = true;
          } else if (by === tileY + size) {
            scoreNeSw += nearWeight;
            if (pureWall) hasSwSide = true;
          } else if (by === tileY - 2 || by === tileY + size + 1) {
            scoreNeSw += farWeight;
          }
        }
      }
    }
  }

  // Strong bonus when bridging an actual gap with walls on BOTH opposite sides
  if (hasNwSide && hasSeSide) scoreNwSe += 8;
  if (hasNeSide && hasSwSide) scoreNeSw += 8;

  // Strong signal if placing directly onto a straight wall line underneath the footprint
  if (insideWallCount >= 2) {
    if (insideWallXs.size > insideWallYs.size) {
      scoreNwSe += 9;
    } else if (insideWallYs.size > insideWallXs.size) {
      scoreNeSw += 9;
    }
  }

  if (scoreNwSe > scoreNeSw) return 'nw_se';
  if (scoreNeSw > scoreNwSe) return 'ne_sw';
  return fallback;
}
