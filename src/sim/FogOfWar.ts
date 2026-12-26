// 3-state Fog of War (0 = unexplored, 1 = explored shroud, 2 = visible)
// with precomputed horizontal circle scanline spans, same-tile vision deduplication,
// zero-alloc single-pass updates, per-player change-version tracking, and RLE serialization.
// Pure TypeScript with zero DOM or rendering imports.

export type FogState = 0 | 1 | 2;

export interface VisionSource {
  x: number;
  y: number;
  los: number;
}

export interface SerializedFogOfWar {
  width: number;
  height: number;
  grids: Record<string, string>;
  versions: Record<string, number>;
}

const MAX_PRECOMPUTED_RADIUS = 24;

// Packed [dy, dxMin, dxMax, ...] horizontal scanline span tables per integer radius 0..24
const CIRCLE_SPANS: Int16Array[] = buildCircleSpanTables(MAX_PRECOMPUTED_RADIUS);

function buildCircleSpanTables(maxRadius: number): Int16Array[] {
  const tables: Int16Array[] = new Array(maxRadius + 1);
  for (let r = 0; r <= maxRadius; r++) {
    tables[r] = computeCircleSpans(r);
  }
  return tables;
}

function computeCircleSpans(radius: number): Int16Array {
  const r = Math.max(0, Math.round(radius));
  const limitSq = (r + 0.35) * (r + 0.35);
  const spans: number[] = [];
  for (let dy = -r; dy <= r; dy++) {
    const rem = limitSq - dy * dy;
    if (rem < 0) continue;
    const maxDx = Math.floor(Math.sqrt(rem));
    spans.push(dy, -maxDx, maxDx);
  }
  return Int16Array.from(spans);
}

function getCircleSpans(radius: number): Int16Array {
  const r = Math.max(0, Math.round(radius));
  if (r <= MAX_PRECOMPUTED_RADIUS) {
    return CIRCLE_SPANS[r];
  }
  return computeCircleSpans(r);
}

function encodeRLE(grid: Uint8Array): string {
  const len = grid.length;
  if (len === 0) return '';
  const parts: string[] = [];
  let current = grid[0];
  let count = 1;
  for (let i = 1; i < len; i++) {
    const v = grid[i];
    if (v === current) {
      count++;
    } else {
      parts.push(`${current}:${count}`);
      current = v;
      count = 1;
    }
  }
  parts.push(`${current}:${count}`);
  return parts.join(',');
}

function decodeRLE(encoded: string, expectedLength: number): Uint8Array {
  const grid = new Uint8Array(expectedLength);
  if (!encoded) return grid;
  const parts = encoded.split(',');
  let offset = 0;
  for (let i = 0; i < parts.length && offset < expectedLength; i++) {
    const sep = parts[i].indexOf(':');
    if (sep === -1) continue;
    const val = Number(parts[i].slice(0, sep)) & 0xff;
    const count = Number(parts[i].slice(sep + 1));
    if (!Number.isFinite(count) || count <= 0) continue;
    const end = Math.min(expectedLength, offset + count);
    grid.fill(val, offset, end);
    offset = end;
  }
  return grid;
}

export class FogOfWar {
  readonly width: number;
  readonly height: number;
  private readonly size: number;
  private readonly grids = new Map<number, Uint8Array>();
  private readonly versions = new Map<number, number>();
  // Scratch deduplication table so bunched-up armies on overlapping tiles only stamp max LOS once
  private readonly maxLosAtTile: Uint8Array;
  private readonly dirtyCenters: Int32Array;

  constructor(width: number, height: number, playerIds: readonly number[] = [0, 1]) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.maxLosAtTile = new Uint8Array(this.size);
    this.dirtyCenters = new Int32Array(this.size);

    for (const pid of playerIds) {
      this.ensurePlayer(pid);
    }
  }

  private ensurePlayer(playerId: number): Uint8Array {
    let grid = this.grids.get(playerId);
    if (!grid) {
      grid = new Uint8Array(this.size);
      this.grids.set(playerId, grid);
      this.versions.set(playerId, 0);
    }
    return grid;
  }

  /**
   * Updates visibility for a player from the current tick's vision sources.
   * Previously visible tiles outside all circles are demoted 2 -> 1 (shroud).
   * Increments the player's fog version ONLY if at least one tile actually changed.
   * Returns true if visibility changed.
   */
  updateVisibility(playerId: number, visionSources: ReadonlyArray<VisionSource>): boolean {
    const grid = this.ensurePlayer(playerId);
    const w = this.width;
    const h = this.height;
    let changed = false;

    // Deduplicate vision sources sharing the same tile (keep max LOS + 1 so 0 means empty)
    const maxLos = this.maxLosAtTile;
    const centers = this.dirtyCenters;
    let uniqueCount = 0;

    for (let s = 0; s < visionSources.length; s++) {
      const src = visionSources[s];
      const los = Math.round(src.los);
      if (los < 0) continue;
      const cx = Math.floor(src.x);
      const cy = Math.floor(src.y);
      if (cx >= 0 && cy >= 0 && cx < w && cy < h) {
        const cIdx = cy * w + cx;
        const encoded = Math.min(255, los + 1);
        const prev = maxLos[cIdx];
        if (prev === 0) {
          centers[uniqueCount++] = cIdx;
          maxLos[cIdx] = encoded;
        } else if (encoded > prev) {
          maxLos[cIdx] = encoded;
        }
      } else {
        // Rare out-of-bounds center whose circle still overlaps map edges
        changed = this.stampCircle(grid, cx, cy, los) || changed;
      }
    }

    // Pass 1: Stamp unique deduplicated vision circles via pre-clamped horizontal scanline spans
    for (let u = 0; u < uniqueCount; u++) {
      const cIdx = centers[u];
      const los = maxLos[cIdx] - 1;
      maxLos[cIdx] = 0;
      const cx = cIdx % w;
      const cy = (cIdx - cx) / w;
      if (this.stampCircle(grid, cx, cy, los)) {
        changed = true;
      }
    }

    // Pass 2: Normalize temporary states in one linear sweep:
    //   2 -> 1 (lost vision -> changed = true)
    //   3 -> 2 (remained visible)
    //   4 -> 2 (newly visible)
    for (let i = 0; i < this.size; i++) {
      const v = grid[i];
      if (v === 2) {
        grid[i] = 1;
        changed = true;
      } else if (v === 3 || v === 4) {
        grid[i] = 2;
      }
    }

    if (changed) {
      this.versions.set(playerId, (this.versions.get(playerId) ?? 0) + 1);
    }

    return changed;
  }

  private stampCircle(grid: Uint8Array, cx: number, cy: number, los: number): boolean {
    const w = this.width;
    const h = this.height;
    const spans = getCircleSpans(los);
    let changed = false;

    for (let i = 0; i < spans.length; i += 3) {
      const ty = cy + spans[i];
      if (ty < 0 || ty >= h) continue;
      let xStart = cx + spans[i + 1];
      let xEnd = cx + spans[i + 2];
      if (xEnd < 0 || xStart >= w) continue;
      if (xStart < 0) xStart = 0;
      if (xEnd >= w) xEnd = w - 1;

      const row = ty * w;
      for (let idx = row + xStart, end = row + xEnd; idx <= end; idx++) {
        const cur = grid[idx];
        if (cur === 2) {
          grid[idx] = 3;
        } else if (cur < 2) {
          grid[idx] = 4;
          changed = true;
        }
      }
    }
    return changed;
  }

  /** Queries fog state for a player at integer tile (tx, ty). Out-of-bounds returns 0. */
  getVisibility(playerId: number, tx: number, ty: number): FogState {
    if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return 0;
    const grid = this.grids.get(playerId);
    if (!grid) return 0;
    return grid[ty * this.width + tx] as FogState;
  }

  /** Returns the raw per-player Uint8Array fog grid (length = width * height). */
  getGrid(playerId: number): Uint8Array {
    return this.ensurePlayer(playerId);
  }

  /** Returns the monotonic change counter for a player's fog grid. */
  getVersion(playerId: number): number {
    this.ensurePlayer(playerId);
    return this.versions.get(playerId) ?? 0;
  }

  /** Marks every tile on the map as currently visible (2) for the player. */
  revealAll(playerId: number): void {
    const grid = this.ensurePlayer(playerId);
    let changed = false;
    for (let i = 0; i < this.size; i++) {
      if (grid[i] !== 2) {
        grid[i] = 2;
        changed = true;
      }
    }
    if (changed) {
      this.versions.set(playerId, (this.versions.get(playerId) ?? 0) + 1);
    }
  }

  /** Marks all unexplored (0) tiles as explored shroud (1), preserving visible (2) tiles. */
  exploreAll(playerId: number): void {
    const grid = this.ensurePlayer(playerId);
    let changed = false;
    for (let i = 0; i < this.size; i++) {
      if (grid[i] === 0) {
        grid[i] = 1;
        changed = true;
      }
    }
    if (changed) {
      this.versions.set(playerId, (this.versions.get(playerId) ?? 0) + 1);
    }
  }

  /** Reveals a circular region around (x, y) as visible (2) without demoting other tiles. */
  revealCircle(playerId: number, x: number, y: number, radius: number): void {
    const grid = this.ensurePlayer(playerId);
    const w = this.width;
    const h = this.height;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const spans = getCircleSpans(radius);
    let changed = false;

    for (let i = 0; i < spans.length; i += 3) {
      const ty = cy + spans[i];
      if (ty < 0 || ty >= h) continue;
      let xStart = cx + spans[i + 1];
      let xEnd = cx + spans[i + 2];
      if (xEnd < 0 || xStart >= w) continue;
      if (xStart < 0) xStart = 0;
      if (xEnd >= w) xEnd = w - 1;

      const row = ty * w;
      for (let idx = row + xStart, end = row + xEnd; idx <= end; idx++) {
        if (grid[idx] !== 2) {
          grid[idx] = 2;
          changed = true;
        }
      }
    }

    if (changed) {
      this.versions.set(playerId, (this.versions.get(playerId) ?? 0) + 1);
    }
  }

  /** Serializes all per-player fog grids into a compact JSON-friendly RLE structure. */
  serialize(): SerializedFogOfWar {
    const grids: Record<string, string> = {};
    const versions: Record<string, number> = {};
    for (const [pid, grid] of this.grids.entries()) {
      const key = String(pid);
      grids[key] = encodeRLE(grid);
      versions[key] = this.versions.get(pid) ?? 0;
    }
    return {
      width: this.width,
      height: this.height,
      grids,
      versions,
    };
  }

  /** Restores fog grids and version counters from serialized data. */
  deserialize(data: SerializedFogOfWar): void {
    if (data.width !== this.width || data.height !== this.height) {
      throw new Error(
        `FogOfWar dimension mismatch: expected ${this.width}x${this.height}, got ${data.width}x${data.height}`
      );
    }
    this.grids.clear();
    this.versions.clear();
    for (const key of Object.keys(data.grids)) {
      const pid = Number(key);
      if (!Number.isFinite(pid)) continue;
      this.grids.set(pid, decodeRLE(data.grids[key], this.size));
      this.versions.set(pid, data.versions[key] ?? 0);
    }
  }

  /** Creates a new FogOfWar instance from serialized data. */
  static fromSerialized(data: SerializedFogOfWar): FogOfWar {
    const fog = new FogOfWar(data.width, data.height, []);
    fog.deserialize(data);
    return fog;
  }
}
