// Fast grid-based A* Pathfinder with zero-GC binary min-heap, strict diagonal
// corner-cutting prevention, line-of-sight path smoothing, and AoE2 formations.
// Pure TypeScript with zero DOM or rendering imports.

import type { FormationType, Vec2 } from '../core/types';

export type TileBlockState = 0 | 1 | 2; // 0 = passable, 1 = static obstacle, 2 = gate

export interface FindPathOptions {
  maxIterations?: number;
  allowGates?: boolean;
  smooth?: boolean;
  /** Half-width swept along the path, in tiles. Keep narrow passages usable. */
  clearance?: number;
}

const SQRT2 = Math.SQRT2;
const OCTILE_DIFF = SQRT2 - 2;
const TIE_BREAK = 1.001;

// 8-directional neighbor deltas: 4 cardinal + 4 diagonal
const DIR_X = [1, -1, 0, 0, 1, 1, -1, -1] as const;
const DIR_Y = [0, 0, 1, -1, 1, -1, 1, -1] as const;
const DIR_COST = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2] as const;

export class Pathfinder {
  readonly width: number;
  readonly height: number;
  private readonly size: number;
  private readonly blocked: Uint8Array;

  // Reusable flat typed arrays for zero-GC A* searches
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly parent: Int32Array;
  private readonly visitedStamp: Uint32Array;
  private readonly closedStamp: Uint32Array;
  private readonly heapNodes: Int32Array;
  private readonly heapPos: Int32Array;
  private heapSize = 0;
  private searchCounter = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.blocked = new Uint8Array(this.size);

    this.gScore = new Float32Array(this.size);
    this.fScore = new Float32Array(this.size);
    this.parent = new Int32Array(this.size);
    this.visitedStamp = new Uint32Array(this.size);
    this.closedStamp = new Uint32Array(this.size);
    this.heapNodes = new Int32Array(this.size);
    this.heapPos = new Int32Array(this.size);
    this.heapPos.fill(-1);
  }

  /** Returns the underlying blocked grid (0 = passable, 1 = obstacle, 2 = gate). */
  getGrid(): Uint8Array {
    return this.blocked;
  }

  /** Clears all blocked tiles back to passable (0). */
  clear(): void {
    this.blocked.fill(0);
  }

  /** Sets a single tile's blocked state. */
  setBlocked(tx: number, ty: number, value: TileBlockState): void {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return;
    this.blocked[ty * this.width + tx] = value;
  }

  /** Gets a single tile's blocked state (1 if out of bounds). */
  getBlocked(tx: number, ty: number): TileBlockState {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return 1;
    return this.blocked[ty * this.width + tx] as TileBlockState;
  }

  /** Marks a building footprint of sizeX by sizeY tiles. */
  setRectBlocked(tileX: number, tileY: number, sizeX: number, value: TileBlockState, sizeY = sizeX): void {
    const xEnd = Math.min(this.width, tileX + sizeX);
    const yEnd = Math.min(this.height, tileY + sizeY);
    const xStart = Math.max(0, tileX);
    const yStart = Math.max(0, tileY);
    for (let y = yStart; y < yEnd; y++) {
      const row = y * this.width;
      for (let x = xStart; x < xEnd; x++) {
        this.blocked[row + x] = value;
      }
    }
  }

  /** Returns true if tile (tx, ty) is within bounds and passable. */
  isPassable(tx: number, ty: number, allowGates = true): boolean {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return false;
    const v = this.blocked[ty * this.width + tx];
    return v === 0 || (allowGates && v === 2);
  }

  /**
   * Finds the nearest passable tile to (tx, ty) within maxRadius.
   * When multiple passable tiles share the same Chebyshev ring, chooses the one
   * closest to (preferX, preferY) if provided, otherwise closest to (tx, ty).
   */
  findNearestPassableTile(
    tx: number,
    ty: number,
    maxRadius = 12,
    allowGates = true,
    preferX?: number,
    preferY?: number
  ): Vec2 | null {
    const cx = Math.max(0, Math.min(this.width - 1, Math.floor(tx)));
    const cy = Math.max(0, Math.min(this.height - 1, Math.floor(ty)));
    if (this.isPassable(cx, cy, allowGates)) {
      return { x: cx, y: cy };
    }

    const px = preferX !== undefined ? preferX : cx;
    const py = preferY !== undefined ? preferY : cy;

    for (let r = 1; r <= maxRadius; r++) {
      let bestX = -1;
      let bestY = -1;
      let bestDistSq = Infinity;

      const minX = Math.max(0, cx - r);
      const maxX = Math.min(this.width - 1, cx + r);
      const minY = Math.max(0, cy - r);
      const maxY = Math.min(this.height - 1, cy + r);

      const evaluate = (x: number, y: number): void => {
        if (!this.isPassable(x, y, allowGates)) return;
        const dx = x - px;
        const dy = y - py;
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestX = x;
          bestY = y;
        }
      };

      // Top and bottom rows of ring
      if (cy - r >= 0) {
        for (let x = minX; x <= maxX; x++) evaluate(x, cy - r);
      }
      if (cy + r < this.height) {
        for (let x = minX; x <= maxX; x++) evaluate(x, cy + r);
      }
      // Left and right columns (excluding corners already tested)
      const innerMinY = Math.max(0, cy - r + 1);
      const innerMaxY = Math.min(this.height - 1, cy + r - 1);
      if (cx - r >= 0) {
        for (let y = innerMinY; y <= innerMaxY; y++) evaluate(cx - r, y);
      }
      if (cx + r < this.width) {
        for (let y = innerMinY; y <= innerMaxY; y++) evaluate(cx + r, y);
      }

      if (bestX !== -1) {
        return { x: bestX, y: bestY };
      }
    }

    return null;
  }

  /**
   * Computes a path from world coordinates (startX, startY) to (endX, endY).
   * Uses octile A*, prevents diagonal corner-cutting, enforces a max node expansion
   * budget with closest-node fallback, and applies line-of-sight smoothing.
   */
  findPath(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    options?: FindPathOptions
  ): Vec2[] {
    const maxIterations = options?.maxIterations ?? 2500;
    const allowGates = options?.allowGates ?? true;
    const smooth = options?.smooth ?? true;

    const clearance = Math.max(0, Math.min(0.45, options?.clearance ?? 0));
    const margin = Math.max(0.15, clearance);
    let clampedEndX = Math.max(margin, Math.min(this.width - margin, endX));
    let clampedEndY = Math.max(margin, Math.min(this.height - margin, endY));

    let sx = Math.max(0, Math.min(this.width - 1, Math.floor(startX)));
    let sy = Math.max(0, Math.min(this.height - 1, Math.floor(startY)));
    let gx = Math.max(0, Math.min(this.width - 1, Math.floor(clampedEndX)));
    let gy = Math.max(0, Math.min(this.height - 1, Math.floor(clampedEndY)));

    // If start tile is currently blocked, nudge to nearest passable tile
    if (!this.isPassable(sx, sy, allowGates)) {
      const snappedStart = this.findNearestPassableTile(sx, sy, 4, allowGates, gx, gy);
      if (!snappedStart) return [];
      sx = snappedStart.x;
      sy = snappedStart.y;
    }

    // If goal tile is blocked, aim for nearest passable tile biased toward start
    let exactEnd = true;
    if (!this.isPassable(gx, gy, allowGates)) {
      exactEnd = false;
      const snappedGoal = this.findNearestPassableTile(gx, gy, 10, allowGates, sx, sy);
      if (snappedGoal) {
        gx = snappedGoal.x;
        gy = snappedGoal.y;
      }
    }

    // A click just outside a wall must leave room for the unit's footprint.
    if (exactEnd && !this.canStand(clampedEndX, clampedEndY, clearance, allowGates)) {
      const insetX = Math.max(gx + clearance + 0.001, Math.min(gx + 0.999 - clearance, clampedEndX));
      const insetY = Math.max(gy + clearance + 0.001, Math.min(gy + 0.999 - clearance, clampedEndY));
      // Preserve the free coordinate when a click only clips one wall.
      const shiftX = this.canStand(insetX, clampedEndY, clearance, allowGates);
      const shiftY = this.canStand(clampedEndX, insetY, clearance, allowGates);
      if (shiftX && (!shiftY || Math.abs(insetX-clampedEndX) <= Math.abs(insetY-clampedEndY))) {
        clampedEndX = insetX;
      } else if (shiftY) {
        clampedEndY = insetY;
      } else {
        clampedEndX = insetX;
        clampedEndY = insetY;
      }
    }
    const goalX = exactEnd ? clampedEndX : gx + 0.5;
    const goalY = exactEnd ? clampedEndY : gy + 0.5;
    const startClear = this.canStand(startX, startY, clearance, allowGates);
    // Skip the search entirely for unobstructed moves.
    if (smooth && startClear && this.canStand(goalX, goalY, clearance, allowGates) &&
        this.canTraverse(startX, startY, goalX, goalY, clearance, allowGates)) {
      return [{ x: goalX, y: goalY }];
    }

    // Already on goal tile
    if (sx === gx && sy === gy) {
      return [{ x: goalX, y: goalY }];
    }

    // Advance monotonic search stamp (wrap cleanly if ever exhausted)
    this.searchCounter = (this.searchCounter + 1) >>> 0;
    if (this.searchCounter === 0) {
      this.visitedStamp.fill(0);
      this.closedStamp.fill(0);
      this.searchCounter = 1;
    }
    const sid = this.searchCounter;
    this.heapSize = 0;

    const w = this.width;
    const h = this.height;
    const startIdx = sy * w + sx;
    const goalIdx = gy * w + gx;

    const startH = octileHeuristic(sx, sy, gx, gy);
    this.visitedStamp[startIdx] = sid;
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = startH * TIE_BREAK;
    this.parent[startIdx] = -1;
    this.heapPush(startIdx);

    let bestNode = startIdx;
    let bestH = startH;
    let found = false;
    let iterations = 0;

    while (this.heapSize > 0 && iterations < maxIterations) {
      iterations++;
      const cur = this.heapPop();
      if (cur === goalIdx) {
        found = true;
        break;
      }

      this.closedStamp[cur] = sid;
      const cx = cur % w;
      const cy = (cur - cx) / w;

      const curH = octileHeuristic(cx, cy, gx, gy);
      if (curH < bestH) {
        bestH = curH;
        bestNode = cur;
      }

      const curG = this.gScore[cur];

      for (let d = 0; d < 8; d++) {
        const dx = DIR_X[d];
        const dy = DIR_Y[d];
        const nx = cx + dx;
        const ny = cy + dy;

        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (this.closedStamp[nIdx] === sid) continue;

        const blockVal = this.blocked[nIdx];
        if (blockVal === 1 || (blockVal === 2 && !allowGates)) continue;

        // Strict diagonal corner-cutting prevention: both cardinal neighbors must be passable
        if (d >= 4) {
          const b1 = this.blocked[cy * w + nx];
          const b2 = this.blocked[ny * w + cx];
          if (
            b1 === 1 ||
            b2 === 1 ||
            (!allowGates && (b1 === 2 || b2 === 2))
          ) {
            continue;
          }
        }

        const tentativeG = curG + DIR_COST[d];
        if (this.visitedStamp[nIdx] !== sid) {
          this.visitedStamp[nIdx] = sid;
          this.parent[nIdx] = cur;
          this.gScore[nIdx] = tentativeG;
          this.fScore[nIdx] = tentativeG + octileHeuristic(nx, ny, gx, gy) * TIE_BREAK;
          this.heapPush(nIdx);
        } else if (tentativeG < this.gScore[nIdx]) {
          this.parent[nIdx] = cur;
          this.gScore[nIdx] = tentativeG;
          this.fScore[nIdx] = tentativeG + octileHeuristic(nx, ny, gx, gy) * TIE_BREAK;
          const pos = this.heapPos[nIdx];
          if (pos >= 0 && pos < this.heapSize && this.heapNodes[pos] === nIdx) {
            this.siftUp(pos);
          } else {
            this.heapPush(nIdx);
          }
        }
      }
    }

    const endNode = found ? goalIdx : bestNode;
    if (endNode === startIdx) {
      return [];
    }

    // Reconstruct tile path from start to endNode
    const rawTiles: Vec2[] = [];
    let trace = endNode;
    let guard = 0;
    while (trace !== -1 && guard++ <= this.size) {
      const tx = trace % w;
      const ty = (trace - tx) / w;
      rawTiles.push({ x: tx + 0.5, y: ty + 0.5 });
      if (trace === startIdx) break;
      trace = this.parent[trace];
    }
    rawTiles.reverse();

    if (rawTiles.length <= 1) {
      return [];
    }

    // Smooth with the actual endpoints. Substituting a fractional destination
    // after smoothing can move a long segment across a previously avoided wall.
    if (startClear) rawTiles[0] = { x: startX, y: startY };
    if (found) rawTiles[rawTiles.length - 1] = { x: goalX, y: goalY };
    const points = smooth ? this.smoothTilePath(rawTiles, allowGates, clearance) : rawTiles;
    return startClear ? points.slice(1) : points;
  }

  canStand(x: number, y: number, radius: number, allowGates = true): boolean {
    const left = Math.floor(x - radius);
    const right = Math.floor(x + radius);
    const top = Math.floor(y - radius);
    const bottom = Math.floor(y + radius);
    return this.isPassable(left, top, allowGates) &&
      this.isPassable(right, top, allowGates) &&
      this.isPassable(left, bottom, allowGates) &&
      this.isPassable(right, bottom, allowGates);
  }

  // The two outer corners sweep the edges of a corridor narrower than one tile.
  // End caps are checked separately with canStand; internal waypoints are centers.
  canTraverse(
    x0: number, y0: number, x1: number, y1: number, radius: number, allowGates: boolean
  ): boolean {
    if (!radius) return this.rayClear(x0, y0, x1, y1, allowGates);
    const ry = (x1 - x0) * (y1 - y0) > 0 ? -radius : radius;
    return this.rayClear(x0 + radius, y0 + ry, x1 + radius, y1 + ry, allowGates) &&
      this.rayClear(x0 - radius, y0 - ry, x1 - radius, y1 - ry, allowGates);
  }

  /**
   * Checks obstacle-free line of sight between two tile centers using supercover
   * DDA grid traversal so smoothed segments never clip obstacle corners.
   */
  hasLineOfSight(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    allowGates = true
  ): boolean {
    return this.rayClear(x0 + 0.5, y0 + 0.5, x1 + 0.5, y1 + 0.5, allowGates);
  }

  private rayClear(x0: number, y0: number, x1: number, y1: number, allowGates: boolean): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;

    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    let cx = Math.floor(x0);
    let cy = Math.floor(y0);
    const endX = Math.floor(x1);
    const endY = Math.floor(y1);
    if (!this.isPassable(cx, cy, allowGates)) return false;
    let tMaxX = dx ? Math.abs(cx + (dx > 0 ? 1 : 0) - x0) * tDeltaX : Infinity;
    let tMaxY = dy ? Math.abs(cy + (dy > 0 ? 1 : 0) - y0) * tDeltaY : Infinity;
    while (cx !== endX || cy !== endY) {
      if (cx !== endX && cy !== endY && Math.abs(tMaxX - tMaxY) < 1e-9) {
        if (!this.isPassable(cx + stepX, cy, allowGates)) return false;
        if (!this.isPassable(cx, cy + stepY, allowGates)) return false;
        cx += stepX;
        cy += stepY;
        tMaxX += tDeltaX;
        tMaxY += tDeltaY;
        if (!this.isPassable(cx, cy, allowGates)) return false;
      } else if (cy === endY || (cx !== endX && tMaxX < tMaxY)) {
        cx += stepX;
        tMaxX += tDeltaX;
        if (!this.isPassable(cx, cy, allowGates)) return false;
      } else {
        cy += stepY;
        tMaxY += tDeltaY;
        if (!this.isPassable(cx, cy, allowGates)) return false;
      }
    }

    return true;
  }

  private smoothTilePath(rawTiles: Vec2[], allowGates: boolean, clearance: number): Vec2[] {
    const len = rawTiles.length;
    if (len <= 2) return rawTiles;

    const smoothed: Vec2[] = [rawTiles[0]];
    let anchorIdx = 0;

    while (anchorIdx < len - 1) {
      let furthest = anchorIdx + 1;
      const lastIdx = len - 1;
      // Fast-path straight unobstructed long paths in one raycast before capping lookahead
      if (
        lastIdx > anchorIdx + 24 &&
        this.canTraverse(
          rawTiles[anchorIdx].x,
          rawTiles[anchorIdx].y,
          rawTiles[lastIdx].x,
          rawTiles[lastIdx].y,
          clearance,
          allowGates
        )
      ) {
        smoothed.push(rawTiles[lastIdx]);
        break;
      }

      const maxLook = Math.min(lastIdx, anchorIdx + 24);
      for (let i = maxLook; i > anchorIdx + 1; i--) {
        if (
          this.canTraverse(
            rawTiles[anchorIdx].x,
            rawTiles[anchorIdx].y,
            rawTiles[i].x,
            rawTiles[i].y,
            clearance,
            allowGates
          )
        ) {
          furthest = i;
          break;
        }
      }
      smoothed.push(rawTiles[furthest]);
      anchorIdx = furthest;
    }

    return smoothed;
  }

  private heapPush(node: number): void {
    const pos = this.heapSize++;
    this.heapNodes[pos] = node;
    this.heapPos[node] = pos;
    this.siftUp(pos);
  }

  private heapPop(): number {
    const top = this.heapNodes[0];
    this.heapPos[top] = -1;
    const lastIdx = --this.heapSize;
    if (lastIdx > 0) {
      const lastNode = this.heapNodes[lastIdx];
      this.heapNodes[0] = lastNode;
      this.heapPos[lastNode] = 0;
      this.siftDown(0);
    }
    return top;
  }

  private siftUp(pos: number): void {
    const nodes = this.heapNodes;
    const positions = this.heapPos;
    const f = this.fScore;
    const node = nodes[pos];
    const nodeF = f[node];

    while (pos > 0) {
      const parentPos = (pos - 1) >> 1;
      const parentNode = nodes[parentPos];
      if (nodeF >= f[parentNode]) break;
      nodes[pos] = parentNode;
      positions[parentNode] = pos;
      pos = parentPos;
    }

    nodes[pos] = node;
    positions[node] = pos;
  }

  private siftDown(pos: number): void {
    const nodes = this.heapNodes;
    const positions = this.heapPos;
    const f = this.fScore;
    const size = this.heapSize;
    const node = nodes[pos];
    const nodeF = f[node];
    const half = size >> 1;

    while (pos < half) {
      let childPos = (pos << 1) + 1;
      let childNode = nodes[childPos];
      let childF = f[childNode];

      const rightPos = childPos + 1;
      if (rightPos < size) {
        const rightNode = nodes[rightPos];
        const rightF = f[rightNode];
        if (rightF < childF) {
          childPos = rightPos;
          childNode = rightNode;
          childF = rightF;
        }
      }

      if (nodeF <= childF) break;
      nodes[pos] = childNode;
      positions[childNode] = pos;
      pos = childPos;
    }

    nodes[pos] = node;
    positions[node] = pos;
  }
}

function octileHeuristic(x0: number, y0: number, x1: number, y1: number): number {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  return dx + dy + OCTILE_DIFF * (dx < dy ? dx : dy);
}

/**
 * Computes relative world-space formation offsets for `count` units oriented along `headingRad`.
 * Supports authentic AoE2 formations: 'line', 'box', 'staggered', and 'flank'.
 */
export function computeFormationOffsets(
  count: number,
  formation: FormationType,
  headingRad: number,
  spacing = 1.0
): Vec2[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: 0, y: 0 }];

  const cos = Math.cos(headingRad);
  const sin = Math.sin(headingRad);
  // Forward axis: (cos, sin); Right axis: (-sin, cos)
  const toWorld = (forward: number, right: number): Vec2 => ({
    x: forward * cos - right * sin,
    y: forward * sin + right * cos,
  });

  const offsets: Vec2[] = [];

  switch (formation) {
    case 'line': {
      const cols = Math.min(count, Math.max(4, Math.ceil(Math.sqrt(count * 3))));
      const rows = Math.ceil(count / cols);
      for (let i = 0; i < count; i++) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const unitsInRow = row === rows - 1 ? count - row * cols : cols;
        const right = (col - (unitsInRow - 1) * 0.5) * spacing;
        const forward = ((rows - 1) * 0.5 - row) * spacing;
        offsets.push(toWorld(forward, right));
      }
      break;
    }

    case 'box': {
      // Compact square formation filled perimeter-first to protect inner support units
      const side = Math.ceil(Math.sqrt(count));
      const half = (side - 1) * 0.5;
      const boxSpacing = spacing * 0.92;
      const slots: Array<{ forward: number; right: number; layer: number }> = [];

      for (let r = 0; r < side; r++) {
        for (let c = 0; c < side; c++) {
          const layer = Math.min(r, c, side - 1 - r, side - 1 - c);
          slots.push({
            forward: (half - r) * boxSpacing,
            right: (c - half) * boxSpacing,
            layer,
          });
        }
      }

      // Outer perimeter first (layer 0), then inner layers
      slots.sort((a, b) => a.layer - b.layer);
      for (let i = 0; i < count; i++) {
        offsets.push(toWorld(slots[i].forward, slots[i].right));
      }
      break;
    }

    case 'staggered': {
      // Loose anti-Mangonel checkerboard formation with wider spacing
      const wideSpacing = spacing * 1.55;
      const cols = Math.min(count, Math.max(3, Math.ceil(Math.sqrt(count * 2.2))));
      const rows = Math.ceil(count / cols);
      for (let i = 0; i < count; i++) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const unitsInRow = row === rows - 1 ? count - row * cols : cols;
        const staggerShift = (row % 2 === 0 ? -0.25 : 0.25) * wideSpacing;
        const right = (col - (unitsInRow - 1) * 0.5) * wideSpacing + staggerShift;
        const forward = ((rows - 1) * 0.5 - row) * (wideSpacing * 0.9);
        offsets.push(toWorld(forward, right));
      }
      break;
    }

    case 'flank': {
      // Split into left and right wings with a clear central dodge corridor
      const leftCount = Math.ceil(count / 2);
      const rightCount = count - leftCount;
      const wingGap = Math.max(2.6, Math.min(5.0, Math.sqrt(count) * 0.9)) * spacing;

      const buildWing = (wingCount: number, sideSign: -1 | 1): void => {
        if (wingCount <= 0) return;
        const cols = Math.min(wingCount, Math.max(2, Math.ceil(Math.sqrt(wingCount * 1.5))));
        const rows = Math.ceil(wingCount / cols);
        const wingHalfWidth = ((cols - 1) * 0.5) * spacing;
        const wingCenterRight = sideSign * (wingGap * 0.5 + wingHalfWidth);

        for (let i = 0; i < wingCount; i++) {
          const row = Math.floor(i / cols);
          const col = i % cols;
          const unitsInRow = row === rows - 1 ? wingCount - row * cols : cols;
          const localRight = (col - (unitsInRow - 1) * 0.5) * spacing;
          const forward = ((rows - 1) * 0.5 - row) * spacing;
          offsets.push(toWorld(forward, wingCenterRight + localRight));
        }
      };

      buildWing(leftCount, -1);
      buildWing(rightCount, 1);
      break;
    }
  }

  return offsets;
}
