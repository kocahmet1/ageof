// Deterministic Age of Empires II Random Map Script (RMS) generator.
// Supports Arabia, Black Forest, and Gold Rush with smooth multi-level elevation hills,
// guaranteed fair AoE2 starting resources per player, and 5 balanced neutral Relics.
// Pure TypeScript with zero DOM or rendering imports.

import { TOWN_PLAN, TOWN_SKINS, isTownMatch, isTurkishPostImperialBattle, townMapSizeFor } from '../town/Town';
import { SeededRNG } from '../core/rng';
import {
  MAP_SIZE_TILES,
  type MatchConfig,
  type ResourceNodeEntity,
  type ResourceNodeType,
  type ResourceType,
  type TerrainType,
  type TileData,
} from '../core/types';

export interface SpawnLocation {
  playerId: number;
  tcTileX: number;
  tcTileY: number;
}

export interface GeneratedMap {
  width: number;
  height: number;
  tiles: TileData[];
  spawns: SpawnLocation[];
  initialResources: ResourceNodeEntity[];
}

interface InternalSpawn {
  playerId: number;
  tcTileX: number;
  tcTileY: number;
  cx: number;
  cy: number;
}

class ValueNoise2D {
  private readonly perm: Uint8Array;
  private readonly values: Float32Array;

  constructor(rng: SeededRNG) {
    const p = new Array<number>(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    rng.shuffle(p);
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];

    this.values = new Float32Array(256);
    for (let i = 0; i < 256; i++) this.values[i] = rng.next();
  }

  private hash(ix: number, iy: number): number {
    return this.values[this.perm[(this.perm[ix & 255] + (iy & 255)) & 255]];
  }

  sample(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);

    const v00 = this.hash(ix, iy);
    const v10 = this.hash(ix + 1, iy);
    const v01 = this.hash(ix, iy + 1);
    const v11 = this.hash(ix + 1, iy + 1);

    const nx0 = v00 + (v10 - v00) * ux;
    const nx1 = v01 + (v11 - v01) * ux;
    return nx0 + (nx1 - nx0) * uy;
  }

  fbm(x: number, y: number, octaves = 4, persistence = 0.5, lacunarity = 2.0): number {
    let total = 0;
    let amplitude = 1;
    let frequency = 1;
    let maxVal = 0;
    for (let o = 0; o < octaves; o++) {
      total += this.sample(x * frequency, y * frequency) * amplitude;
      maxVal += amplitude;
      amplitude *= persistence;
      frequency *= lacunarity;
    }
    return total / maxVal;
  }
}

const RESOURCE_TYPE_MAP: Record<ResourceNodeType, ResourceType | 'relic'> = {
  tree_oak: 'wood',
  tree_pine: 'wood',
  tree_palm: 'wood',
  berry_bush: 'food',
  gold_mine: 'gold',
  stone_mine: 'stone',
  sheep: 'food',
  boar: 'food',
  relic: 'relic',
};

const CARDINAL_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function dist(x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Generates a complete deterministic AoE2 map for the given MatchConfig.
 */
export function generateMap(config: MatchConfig): GeneratedMap {
  const rng = new SeededRNG(config.seed);
  const town = isTownMatch(config);
  const townBattle = isTurkishPostImperialBattle(config);
  const size = Math.max(MAP_SIZE_TILES[config.mapSize], townMapSizeFor(config));
  const width = size;
  const height = size;
  const totalTiles = width * height;

  const elevNoise = new ValueNoise2D(rng);
  const biomeNoise = new ValueNoise2D(rng);
  const detailNoise = new ValueNoise2D(rng);

  const centerX = width * 0.5;
  const centerY = height * 0.5;

  // --- 1. Determine Fair Player Spawn Locations ---
  const baseAngle = rng.range(0, Math.PI * 2);
  const spawnDist =
    size <= 72 ? 17.5 : Math.min(size * 0.31, size * 0.5 - 18.5);

  // The Türkiye town is one plan of its own, with open country on every side and
  // more of it toward the neighbour in the far corner. In Post-Imperial battles on
  // the 320x320 map, place Türkiye in the NW quadrant and give the rival a full
  // comparable Post-Imperial city site in the SE quadrant with a broad battlefield between.
  const townOwnerId = town ? (config.playerCiv === 'turkiye' ? 0 : 1) : -1;
  const rivalId = townOwnerId === 0 ? 1 : 0;
  const planX = townBattle ? 16 : Math.floor((size - TOWN_PLAN.size) * 0.36);
  const planY = planX;
  const hallX = planX + TOWN_PLAN.hall[1], hallY = planY + TOWN_PLAN.hall[2];
  const { w: hallW, h: hallH } = TOWN_SKINS.belediye!;
  const rivalTcX = townBattle ? width - 72 : width - 20;
  const rivalTcY = townBattle ? height - 72 : height - 20;
  const rivalIsTurkiye = (rivalId === 0 ? config.playerCiv : config.aiCiv) === 'turkiye';
  const rivalCx = rivalTcX + (rivalIsTurkiye ? hallW / 2 : 2);
  const rivalCy = rivalTcY + (rivalIsTurkiye ? hallH / 2 : 2);
  /** Tiles between a spot and the town plan, 0 inside it. */
  const fromTown = (x: number, y: number): number => !town ? Infinity : Math.hypot(
    Math.max(planX - x, 0, x - planX - TOWN_PLAN.size), Math.max(planY - y, 0, y - planY - TOWN_PLAN.size));

  const spawns: InternalSpawn[] =
    town
      ? [0, 1].map((playerId) =>
          playerId === townOwnerId
            ? { playerId, tcTileX: hallX, tcTileY: hallY, cx: hallX + hallW / 2, cy: hallY + hallH / 2 }
            : { playerId, tcTileX: rivalTcX, tcTileY: rivalTcY, cx: rivalCx, cy: rivalCy }
        )
      : config.mapType === 'anadolu' && (config.peaceful || config.preset === 'free_build')
      ? [
          {
            playerId: 0,
            tcTileX: clamp(Math.floor(centerX - 6), 24, width - 28),
            tcTileY: clamp(Math.floor(centerY - 6), 24, height - 28),
            cx: clamp(Math.floor(centerX - 6), 24, width - 28) + 2,
            cy: clamp(Math.floor(centerY - 6), 24, height - 28) + 2,
          },
          {
            playerId: 1,
            tcTileX: clamp(width - 18, 14, width - 18),
            tcTileY: clamp(height - 18, 14, height - 18),
            cx: clamp(width - 18, 14, width - 18) + 2,
            cy: clamp(height - 18, 14, height - 18) + 2,
          },
        ]
      : [0, 1].map((playerId) => {
          const angle = baseAngle + playerId * Math.PI;
          const rawCx = centerX + Math.cos(angle) * spawnDist;
          const rawCy = centerY + Math.sin(angle) * spawnDist;
          const tcTileX = clamp(Math.floor(rawCx - 2), 14, width - 18);
          const tcTileY = clamp(Math.floor(rawCy - 2), 14, height - 18);
          return {
            playerId,
            tcTileX,
            tcTileY,
            cx: tcTileX + 2,
            cy: tcTileY + 2,
          };
        });

  // --- 2. Base Terrain & Smooth Multi-Level Elevation (0..3) ---
  const tiles: TileData[] = new Array(totalTiles);
  const elevations = new Uint8Array(totalTiles);
  const craterRadius = Math.round(size * 0.155);

  // Black Forest open clearing & carved path mask (1 = open clearing/path, 0 = dense forest)
  const bfOpenMask = new Uint8Array(totalTiles);
  const bfRoadMask = new Uint8Array(totalTiles);
  const bfNeutralAnchors: Array<{ x: number; y: number }> = [];

  if (config.mapType === 'black_forest') {
    carveBlackForestLayout(
      width,
      height,
      spawns,
      rng,
      biomeNoise,
      bfOpenMask,
      bfRoadMask,
      bfNeutralAnchors
    );
    if (town) {
      for (let y = Math.max(2, planY - 4); y < Math.min(height - 2, planY + TOWN_PLAN.size + 4); y++) {
        for (let x = Math.max(2, planX - 4); x < Math.min(width - 2, planX + TOWN_PLAN.size + 4); x++) {
          bfOpenMask[y * width + x] = 1;
        }
      }
    }
    if (townBattle) {
      markDisc(bfOpenMask, width, height, rivalCx, rivalCy, 44, 1);
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;

      // Nearest TC clearing distance
      let minTcDist = Infinity;
      for (let s = 0; s < spawns.length; s++) {
        const d = dist(x + 0.5, y + 0.5, spawns[s].cx, spawns[s].cy);
        if (d < minTcDist) minTcDist = d;
      }

      // Contrast-stretched fbm elevation noise in [0, 1]
      const rawElev = elevNoise.fbm(x / 18, y / 18, 4, 0.52, 2.0);
      const stretchedElev = clamp((rawElev - 0.24) / 0.52, 0, 1);
      const biomeVal = biomeNoise.fbm(x / 16, y / 16, 3, 0.5, 2.0);
      const detailVal = detailNoise.sample(x / 6, y / 6);

      // Smooth flatten factor: 0 inside radius 10, ramps to 1 at radius 15
      const flattenFactor = smoothstep(10, 15, minTcDist);

      let elevLevel = 0;
      let terrain: TerrainType = 'grass';

      if (config.mapType === 'anadolu') {
        // Broad flat central Anatolian plain (Konya / Kütahya plateau) surrounded by
        // rectangular patchwork wheat fields, sunflower fields, plowed farmland & gentle outer hills
        const townFlat = town ? 1 : smoothstep(24, 38, dist(x + 0.5, y + 0.5, spawns[0].cx, spawns[0].cy));
        const hVal = stretchedElev * townFlat * flattenFactor;
        if (hVal >= 0.84) elevLevel = 2;
        else if (hVal >= 0.62) elevLevel = 1;
        else elevLevel = 0;

        const parcelW = 16;
        const parcelH = 14;
        const px = Math.floor(x / parcelW);
        const py = Math.floor(y / parcelH);
        const lx = x - px * parcelW;
        const ly = y - py * parcelH;
        const isBorder = lx === 0 || ly === 0;
        const dx0 = x - spawns[0].cx;
        const dy0 = y - spawns[0].cy;

        // Guarantee iconic sunflower parcel on SE edge & golden wheat fields on W/SW/NW edges
        if (isBorder) {
          terrain = detailVal < 0.35 ? 'dirt' : 'grass';
        } else if (town) {
          const parcelHash = Math.abs(Math.sin(px * 127.1 + py * 311.7 + config.seed * 0.13) * 43758.5453) % 1;
          terrain = parcelHash < 0.36 ? 'wheat_field' : parcelHash < 0.5 ? 'sunflower_field' : parcelHash < 0.66 ? 'plowed_field' : 'grass';
        } else if (dx0 >= 12 && dy0 >= 8 && dx0 <= 32 && dy0 <= 26) {
          terrain = 'sunflower_field';
        } else if (dx0 <= -10 && dy0 >= -6 && dy0 <= 24) {
          terrain = 'wheat_field';
        } else if (dx0 >= -12 && dx0 <= 12 && dy0 <= -14 && dy0 >= -30) {
          terrain = 'wheat_field';
        } else {
          const parcelHash = Math.abs(Math.sin(px * 127.1 + py * 311.7 + config.seed * 0.13) * 43758.5453) % 1;
          if (parcelHash < 0.48) terrain = 'wheat_field';
          else if (parcelHash < 0.68) terrain = 'sunflower_field';
          else if (parcelHash < 0.84) terrain = 'plowed_field';
          else terrain = biomeVal > 0.55 ? 'grass_dark' : 'grass';
        }
      } else if (config.mapType === 'arabia' || config.mapType === 'riverlands') {
        const hVal = stretchedElev * flattenFactor;
        if (hVal >= 0.82) elevLevel = 3;
        else if (hVal >= 0.64) elevLevel = 2;
        else if (hVal >= 0.44) elevLevel = 1;
        else elevLevel = 0;

        if (config.mapType === 'riverlands') {
          // A green valley. Bare earth only on the high ground.
          terrain = biomeVal > 0.5 ? 'grass_dark' : hVal > 0.7 && detailVal < 0.4 ? 'dirt' : 'grass';
        } else if (biomeVal < 0.34 && minTcDist > 7) {
          terrain = detailVal < 0.45 ? 'sand' : 'dirt';
        } else if (biomeVal > 0.62) {
          terrain = 'grass_dark';
        } else if (detailVal < 0.22 && minTcDist > 6) {
          terrain = 'dirt';
        } else {
          terrain = 'grass';
        }
      } else if (config.mapType === 'black_forest') {
        const hVal = stretchedElev * flattenFactor;
        if (hVal >= 0.88) elevLevel = 3;
        else if (hVal >= 0.72) elevLevel = 2;
        else if (hVal >= 0.52) elevLevel = 1;
        else elevLevel = 0;

        if (bfOpenMask[idx] === 0) {
          terrain = 'forest_floor';
        } else if (bfRoadMask[idx] === 1) {
          terrain = detailVal < 0.55 ? 'road' : 'dirt';
        } else {
          terrain = biomeVal > 0.52 ? 'grass_dark' : 'grass';
        }
      } else {
        // 'gold_rush'
        const dCenter = dist(x + 0.5, y + 0.5, centerX, centerY);
        const edgeJitter = (biomeVal - 0.5) * 4.5;
        const effectiveCraterDist = dCenter + edgeJitter;

        if (effectiveCraterDist <= craterRadius) {
          // Sandy central hill crater: raised rim (2..3) and elevated golden bowl (1..2)
          const normR = dCenter / Math.max(1, craterRadius);
          if (normR >= 0.55 && normR <= 0.92) {
            elevLevel = stretchedElev > 0.65 ? 3 : 2;
          } else if (normR < 0.55) {
            elevLevel = stretchedElev > 0.72 ? 2 : 1;
          } else {
            elevLevel = 1;
          }
          terrain = detailVal < 0.7 ? 'sand' : 'dirt';
        } else if (effectiveCraterDist <= craterRadius + 4.5) {
          elevLevel = effectiveCraterDist <= craterRadius + 2.2 ? 1 : 0;
          terrain = detailVal < 0.55 ? 'dirt' : 'grass';
        } else {
          const hVal = stretchedElev * flattenFactor;
          if (hVal >= 0.85) elevLevel = 2;
          else if (hVal >= 0.58) elevLevel = 1;
          else elevLevel = 0;
          terrain = biomeVal > 0.55 ? 'grass_dark' : 'grass';
        }

        // Guarantee clean flat TC clearing inside radius 10
        if (minTcDist <= 10) {
          elevLevel = 0;
          if (terrain === 'sand') terrain = 'grass';
        }
      }

      // Hills keep their distance from the town (and from the rival Post-Imperial city).
      if (town) elevLevel = Math.min(elevLevel, Math.max(0, Math.floor((fromTown(x, y) - 4) / 5)));
      if (townBattle) {
        const dRival = dist(x + 0.5, y + 0.5, rivalCx, rivalCy);
        elevLevel = Math.min(elevLevel, Math.max(0, Math.floor((dRival - 38) / 5)));
      }

      // Strictly enforce flat elevation inside radius 10 of every TC
      if (minTcDist <= 10) {
        elevLevel = 0;
      }

      elevations[idx] = elevLevel;
      tiles[idx] = {
        terrain,
        elevation: elevLevel,
        variant: rng.int(0, 3),
      };
    }
  }

  // Optional small corner oasis pond on larger Arabia maps (strictly outside spawns & center)
  if (config.mapType === 'arabia' && size >= 96) {
    placeCornerOasisPonds(width, height, tiles, elevations, spawns, rng);
  }

  const fords = config.mapType === 'riverlands' ? carveRiver(width, height, tiles, elevations, spawns, rng) : [];

  // On Anadolu maps, carve a gentle shallow irrigation creek along the SE meadow border
  if (config.mapType === 'anadolu' && !town) {
    const sp0 = spawns[0];
    for (let step = -8; step <= 26; step++) {
      const cxCreek = Math.round(sp0.tcTileX + 18 + step * 0.65);
      const cyCreek = Math.round(sp0.tcTileY + 18 - step * 0.55 + Math.sin(step * 0.25) * 1.4);
      // Keep the creek neatly outside the town blocks
      if (dist(cxCreek, cyCreek, sp0.cx, sp0.cy) < 17) continue;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const tx = cxCreek + ox;
          const ty = cyCreek + oy;
          if (tx < 2 || ty < 2 || tx >= width - 2 || ty >= height - 2) continue;
          const idx = ty * width + tx;
          if (ox === 0 && oy === 0) {
            tiles[idx].terrain = 'shallow_water';
            elevations[idx] = 0;
          } else if (tiles[idx].terrain !== 'shallow_water') {
            tiles[idx].terrain = 'grass';
            elevations[idx] = 0;
          }
        }
      }
    }
  }

  // Smooth elevation transitions so adjacent tiles never differ by more than 1 level
  smoothElevationGrid(width, height, elevations, spawns);
  for (let i = 0; i < totalTiles; i++) {
    tiles[i].elevation = elevations[i];
  }

  // --- 3. Occupancy & Protection Masks ---
  // occupied: 1 = cannot place any resource here (water, TC footprint, or already has a resource)
  // protectedClear: 1 = keep free of dense forest / woodlines so starting resources stay accessible
  const occupied = new Uint8Array(totalTiles);
  const protectedClear = new Uint8Array(totalTiles);

  // Mark water tiles as occupied
  for (let i = 0; i < totalTiles; i++) {
    if (tiles[i].terrain === 'shallow_water' || tiles[i].terrain === 'deep_water') {
      occupied[i] = 1;
      protectedClear[i] = 1;
    }
  }

  // Keep the approaches to every ford open.
  for (const f of fords) {
    markDisc(occupied, width, height, f.x, f.y, 4.6, 1);
    markDisc(protectedClear, width, height, f.x, f.y, 6, 1);
  }

  // Reserve TC footprints (4x4) + generous walkway ring around every TC
  for (const sp of spawns) {
    for (let dy = -2; dy < 6; dy++) {
      for (let dx = -2; dx < 6; dx++) {
        const tx = sp.tcTileX + dx;
        const ty = sp.tcTileY + dy;
        if (tx >= 0 && ty >= 0 && tx < width && ty < height) {
          occupied[ty * width + tx] = 1;
          protectedClear[ty * width + tx] = 1;
        }
      }
    }
    // Keep inner radius free of large woodlines (generous 21-tile town plateau on Anadolu,
    // and 32-tile rival city build plateau in Turkish Post-Imperial battles!)
    const clearR =
      townBattle && sp.playerId === rivalId
        ? 33
        : config.mapType === 'anadolu' && sp.playerId === 0
          ? 21
          : 9.5;
    markDisc(protectedClear, width, height, sp.cx, sp.cy, clearR, 1);
  }

  if (town) {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (fromTown(x + 0.5, y + 0.5) > 3) continue;
      occupied[y * width + x] = 1;
      protectedClear[y * width + x] = 1;
    }
  }

  const initialResources: ResourceNodeEntity[] = [];
  let nextResourceId = 1;

  const isTileFree = (tx: number, ty: number, margin = 2): boolean => {
    if (tx < margin || ty < margin || tx >= width - margin || ty >= height - margin) {
      return false;
    }
    return occupied[ty * width + tx] === 0;
  };

  const addResourceNode = (
    tx: number,
    ty: number,
    type: ResourceNodeType,
    amount: number,
    protectRadius = 1.6
  ): ResourceNodeEntity => {
    const idx = ty * width + tx;
    occupied[idx] = 1;
    if (protectRadius > 0) {
      markDisc(protectedClear, width, height, tx + 0.5, ty + 0.5, protectRadius, 1);
    }

    const node: ResourceNodeEntity = {
      kind: 'resource',
      id: nextResourceId++,
      type,
      resourceType: RESOURCE_TYPE_MAP[type],
      x: tx + 0.5,
      y: ty + 0.5,
      tileX: tx,
      tileY: ty,
      amount,
      maxAmount: amount,
      ownerId: -1,
      depleted: false,
      variant: rng.int(0, 3),
    };

    if (type === 'sheep') {
      node.hp = 7;
      node.maxHp = 7;
      node.vx = 0;
      node.vy = 0;
    } else if (type === 'boar') {
      node.hp = 75;
      node.maxHp = 75;
      node.vx = 0;
      node.vy = 0;
      node.aggroTargetId = null;
    }

    initialResources.push(node);
    return node;
  };

  const tryPlaceCluster = (
    anchorX: number,
    anchorY: number,
    count: number,
    type: ResourceNodeType,
    amount: number,
    margin = 2,
    protectRadius = 1.8
  ): Array<{ x: number; y: number }> | null => {
    if (!isTileFree(anchorX, anchorY, margin)) return null;

    const chosen: Array<{ x: number; y: number }> = [{ x: anchorX, y: anchorY }];
    const chosenSet = new Set<number>([anchorY * width + anchorX]);
    const maxSpreadSq = Math.pow(Math.sqrt(count) * 0.95 + 0.65, 2);

    let attempts = 0;
    while (chosen.length < count && attempts < 80) {
      attempts++;
      // Prefer expanding from the anchor first so clusters stay compact like authentic AoE2 piles
      const base =
        attempts < 20 ? chosen[0] : chosen[rng.int(0, chosen.length - 1)];
      const dirIdx = rng.int(0, 3);
      for (let k = 0; k < 4 && chosen.length < count; k++) {
        const [dx, dy] = CARDINAL_DIRS[(dirIdx + k) & 3];
        const nx = base.x + dx;
        const ny = base.y + dy;
        const spreadSq = (nx - anchorX) * (nx - anchorX) + (ny - anchorY) * (ny - anchorY);
        if (attempts < 50 && spreadSq > maxSpreadSq) continue;
        const nIdx = ny * width + nx;
        if (!chosenSet.has(nIdx) && isTileFree(nx, ny, margin)) {
          chosenSet.add(nIdx);
          chosen.push({ x: nx, y: ny });
          break;
        }
      }
    }

    if (chosen.length < count) return null;

    for (const pt of chosen) {
      addResourceNode(pt.x, pt.y, type, amount, protectRadius);
    }
    return chosen;
  };

  const placeClusterInRing = (
    originX: number,
    originY: number,
    minR: number,
    maxR: number,
    preferredAngle: number,
    count: number,
    type: ResourceNodeType,
    amount: number,
    avoidCenterRadius = 0
  ): Array<{ x: number; y: number }> | null => {
    // First search near preferredAngle, then widen across full 360 degrees
    for (let attempt = 0; attempt < 96; attempt++) {
      const spread = attempt < 24 ? 0.55 : Math.PI;
      const angle = preferredAngle + rng.range(-spread, spread);
      const r =
        attempt < 64
          ? rng.range(minR, maxR)
          : rng.range(Math.max(4.5, minR - 1.5), maxR + 2);
      const tx = Math.floor(originX + Math.cos(angle) * r);
      const ty = Math.floor(originY + Math.sin(angle) * r);

      if (
        avoidCenterRadius > 0 &&
        dist(tx + 0.5, ty + 0.5, centerX, centerY) < avoidCenterRadius
      ) {
        continue;
      }

      const placed = tryPlaceCluster(tx, ty, count, type, amount, 2, 1.8);
      if (placed) return placed;
    }
    return null;
  };

  // --- 4. Guaranteed Fair AoE2 Starting Resources for EVERY Player ---
  const stragglerTreeType: ResourceNodeType =
    config.mapType === 'black_forest' ? 'tree_pine' : 'tree_oak';
  const avoidCraterR = config.mapType === 'gold_rush' ? craterRadius + 2 : 0;

  for (const sp of spawns) {
    if (town && sp.playerId === townOwnerId) continue; // the plan has its own woods and ore
    const rivalCityRing = townBattle && sp.playerId === rivalId;
    const startAngle = rng.range(0, Math.PI * 2);

    // Helper to ensure Black Forest clearings connect to any starting resource placed near the edge
    const ensureConnectedInBF = (pts: Array<{ x: number; y: number }> | null): void => {
      if (config.mapType !== 'black_forest' || !pts || pts.length === 0) return;
      const avgX = pts.reduce((acc, p) => acc + p.x + 0.5, 0) / pts.length;
      const avgY = pts.reduce((acc, p) => acc + p.y + 0.5, 0) / pts.length;
      carveDiscOnTiles(bfOpenMask, tiles, width, height, avgX, avgY, 3.2);
      carveSegmentOnTiles(bfOpenMask, tiles, width, height, sp.cx, sp.cy, avgX, avgY, 2.0);
    };

    // (a) 4 Straggler Trees around TC (distance 4..6, or outside the rival's prebuilt city core)
    if (!rivalCityRing) {
      for (let k = 0; k < 4; k++) {
        const angle = startAngle + (k * Math.PI) / 2 + rng.range(-0.35, 0.35);
        let placed = false;
        for (let tries = 0; tries < 40 && !placed; tries++) {
          const a = angle + (tries === 0 ? 0 : rng.range(-0.6, 0.6));
          const r = tries < 24 ? rng.range(4.6, 5.9) : rng.range(4.5, 6.4);
          const tx = Math.floor(sp.cx + Math.cos(a) * r);
          const ty = Math.floor(sp.cy + Math.sin(a) * r);
          if (isTileFree(tx, ty, 2)) {
            addResourceNode(tx, ty, stragglerTreeType, 100, 0.5);
            placed = true;
          }
        }
      }
    }

    // Build shuffled sector angles for inner & outer starting clusters so nothing crowds
    const innerSectors = rng.shuffle([0, 1, 2]).map((s) => startAngle + (s * Math.PI * 2) / 3);
    const outerSectors = rng
      .shuffle([0, 1, 2, 3, 4, 5])
      .map((s) => startAngle + Math.PI / 6 + (s * Math.PI * 2) / 6);
    const ringShift = rivalCityRing ? 24 : 0;

    // (b) 4 Sheep near TC (or at the rival city outskirts)
    const nearSheep = placeClusterInRing(
      sp.cx,
      sp.cy,
      5.2 + ringShift,
      6.3 + ringShift,
      innerSectors[0],
      4,
      'sheep',
      100,
      0
    );
    ensureConnectedInBF(nearSheep);

    // (c) 1 Forage Berry patch (6 bushes)
    const berries = placeClusterInRing(
      sp.cx,
      sp.cy,
      7.2 + ringShift,
      9.0 + ringShift,
      innerSectors[1],
      6,
      'berry_bush',
      125,
      0
    );
    ensureConnectedInBF(berries);

    // (d) 1 Main Gold Mine cluster (7 tiles)
    const mainGold = placeClusterInRing(
      sp.cx,
      sp.cy,
      8.2 + ringShift,
      10.8 + ringShift,
      innerSectors[2],
      7,
      'gold_mine',
      800,
      avoidCraterR * 0.75
    );
    ensureConnectedInBF(mainGold);

    // (e) 1 Secondary Gold cluster (4 tiles)
    const secGold = placeClusterInRing(
      sp.cx,
      sp.cy,
      11.5 + ringShift,
      15.5 + ringShift,
      outerSectors[0],
      4,
      'gold_mine',
      800,
      avoidCraterR
    );
    ensureConnectedInBF(secGold);

    // (f) 1 Main Stone cluster (5 tiles)
    const mainStone = placeClusterInRing(
      sp.cx,
      sp.cy,
      11.5 + ringShift,
      15.5 + ringShift,
      outerSectors[1],
      5,
      'stone_mine',
      350,
      avoidCraterR
    );
    ensureConnectedInBF(mainStone);

    // (g) 2 Wild Boars
    const boar1 = placeClusterInRing(
      sp.cx,
      sp.cy,
      11.2 + ringShift,
      14.6 + ringShift,
      outerSectors[2],
      1,
      'boar',
      340,
      avoidCraterR * 0.8
    );
    ensureConnectedInBF(boar1);

    const boar2 = placeClusterInRing(
      sp.cx,
      sp.cy,
      11.2 + ringShift,
      14.6 + ringShift,
      outerSectors[3],
      1,
      'boar',
      340,
      avoidCraterR * 0.8
    );
    ensureConnectedInBF(boar2);

    // (h) 4 more Sheep slightly further out, split into 2 flocks of 2
    const farSheep1 = placeClusterInRing(
      sp.cx,
      sp.cy,
      12.2 + ringShift,
      15.6 + ringShift,
      outerSectors[4],
      2,
      'sheep',
      100,
      avoidCraterR * 0.7
    );
    ensureConnectedInBF(farSheep1);

    const farSheep2 = placeClusterInRing(
      sp.cx,
      sp.cy,
      12.2 + ringShift,
      15.6 + ringShift,
      outerSectors[5],
      2,
      'sheep',
      100,
      avoidCraterR * 0.7
    );
    ensureConnectedInBF(farSheep2);
  }

  // --- 5. Map-Specific Neutral Resources, Gold Crater, & Forests ---
  const placeWoodline = (
    anchorX: number,
    anchorY: number,
    treeCount: number,
    treeType: ResourceNodeType
  ): number => {
    if (
      anchorX < 2 ||
      anchorY < 2 ||
      anchorX >= width - 2 ||
      anchorY >= height - 2
    ) {
      return 0;
    }
    const startIdx = anchorY * width + anchorX;
    if (occupied[startIdx] !== 0 || protectedClear[startIdx] !== 0) return 0;

    const placed: Array<{ x: number; y: number }> = [{ x: anchorX, y: anchorY }];
    const visited = new Set<number>([startIdx]);

    let attempts = 0;
    while (placed.length < treeCount && attempts < treeCount * 10) {
      attempts++;
      const base = placed[rng.int(0, placed.length - 1)];
      const [dx, dy] = CARDINAL_DIRS[rng.int(0, 3)];
      const nx = base.x + dx;
      const ny = base.y + dy;
      if (nx < 1 || ny < 1 || nx >= width - 1 || ny >= height - 1) continue;
      const nIdx = ny * width + nx;
      if (visited.has(nIdx)) continue;
      if (occupied[nIdx] !== 0 || protectedClear[nIdx] !== 0) continue;
      visited.add(nIdx);
      placed.push({ x: nx, y: ny });
    }

    if (placed.length < Math.min(6, treeCount)) return 0;

    for (const pt of placed) {
      const idx = pt.y * width + pt.x;
      if (tiles[idx].terrain !== 'sand') {
        tiles[idx].terrain = 'forest_floor';
      }
      addResourceNode(pt.x, pt.y, treeType, 100, 0);
    }
    return placed.length;
  };

  if (config.mapType === 'arabia' || config.mapType === 'riverlands' || config.mapType === 'anadolu') {
    // 3 medium woodlines near each player's base (or ringing the rival city outskirts)
    for (const sp of spawns) {
      const rivalWood = townBattle && sp.playerId === rivalId;
      const wStart = rng.range(0, Math.PI * 2);
      const countWoodlines = rivalWood ? 4 : 3;
      for (let w = 0; w < countWoodlines; w++) {
        const sectorAngle = wStart + (w * Math.PI * 2) / countWoodlines;
        for (let tries = 0; tries < 28; tries++) {
          const a = sectorAngle + rng.range(-0.5, 0.5);
          const r = rivalWood ? rng.range(35.0, 44.0) : rng.range(12.5, 18.5);
          const tx = Math.floor(sp.cx + Math.cos(a) * r);
          const ty = Math.floor(sp.cy + Math.sin(a) * r);
          const count = rng.int(14, 22);
          const tType: ResourceNodeType =
            tx >= 0 && ty >= 0 && tx < width && ty < height && tiles[ty * width + tx].terrain === 'sand'
              ? 'tree_palm'
              : rng.next() < 0.65
                ? 'tree_oak'
                : 'tree_pine';
          if (placeWoodline(tx, ty, count, tType) > 0) break;
        }
      }
    }

    // Neutral woodlines across the open map (keeping center clear for raids; area-aware on large battlefields)
    const neutralForestCount = townBattle
      ? Math.max(24, Math.round((size * size) / 2200))
      : Math.max(8, Math.round(size / 8));
    for (let f = 0; f < neutralForestCount; f++) {
      for (let tries = 0; tries < 24; tries++) {
        const tx = rng.int(4, width - 5);
        const ty = rng.int(4, height - 5);
        // Keep central arena relatively open
        if (dist(tx + 0.5, ty + 0.5, centerX, centerY) < size * 0.1) continue;
        const count = rng.int(16, 28);
        const tType: ResourceNodeType =
          tiles[ty * width + tx].terrain === 'sand'
            ? 'tree_palm'
            : rng.next() < 0.6
              ? 'tree_oak'
              : 'tree_pine';
        if (placeWoodline(tx, ty, count, tType) > 0) break;
      }
    }

    // Extra neutral Gold & Stone clusters across map
    const extraGoldCount = townBattle
      ? Math.max(10, Math.round((size * size) / 6800))
      : Math.max(4, Math.round(size / 22));
    for (let i = 0; i < extraGoldCount; i++) {
      placeNeutralResource(
        width,
        height,
        spawns,
        rng,
        15,
        4,
        'gold_mine',
        800,
        tryPlaceCluster
      );
    }
    const extraStoneCount = townBattle
      ? Math.max(8, Math.round((size * size) / 8600))
      : Math.max(3, Math.round(size / 26));
    for (let i = 0; i < extraStoneCount; i++) {
      placeNeutralResource(
        width,
        height,
        spawns,
        rng,
        15,
        4,
        'stone_mine',
        350,
        tryPlaceCluster
      );
    }
  } else if (config.mapType === 'black_forest') {
    // Place neutral Gold & Stone in the carved mid-path clearings before planting dense forest
    for (const anchor of bfNeutralAnchors) {
      placeClusterInRing(
        anchor.x,
        anchor.y,
        1.5,
        4.2,
        rng.range(0, Math.PI * 2),
        4,
        'gold_mine',
        800,
        0
      );
      placeClusterInRing(
        anchor.x,
        anchor.y,
        2.0,
        4.6,
        rng.range(0, Math.PI * 2),
        3,
        'stone_mine',
        350,
        0
      );
    }

    // Reserve Relic anchor pockets before planting dense forest so relics stay on carved clearings
    for (const anchor of bfNeutralAnchors) {
      markDisc(protectedClear, width, height, anchor.x, anchor.y, 2.2, 1);
    }

    // Fill all remaining non-carved forest tiles with dense pine/oak trees.
    // On giant 320x320 battle maps, thin deep interior tiles (keeping borders solid) to cap entity count cleanly.
    const thinDeepForest = size >= 240;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;
        if (bfOpenMask[idx] === 1) continue;
        if (occupied[idx] !== 0 || protectedClear[idx] !== 0) continue;
        tiles[idx].terrain = 'forest_floor';
        if (thinDeepForest) {
          // Keep 3-tile dense perimeter along carved corridors; checkerboard interior stays impassable yet fast
          const nearOpen =
            bfOpenMask[(y - 1) * width + x] === 1 ||
            bfOpenMask[(y + 1) * width + x] === 1 ||
            bfOpenMask[y * width + (x - 1)] === 1 ||
            bfOpenMask[y * width + (x + 1)] === 1;
          if (!nearOpen && ((x + y) & 1) === 1) continue;
        }
        const tType: ResourceNodeType = rng.next() < 0.72 ? 'tree_pine' : 'tree_oak';
        addResourceNode(x, y, tType, 100, 0);
      }
    }
  } else {
    // 'gold_rush'
    // Pack the sandy central hill crater with rich Gold Mines & guarding Wild Boars
    const craterClusters = Math.max(6, Math.round(size / 13));
    const craterAngleStart = rng.range(0, Math.PI * 2);

    // Center heart gold cluster
    tryPlaceCluster(
      Math.floor(centerX),
      Math.floor(centerY),
      6,
      'gold_mine',
      1000,
      3,
      1.6
    );

    // Ring of rich gold clusters around the crater bowl
    for (let c = 0; c < craterClusters; c++) {
      const targetAngle = craterAngleStart + (c * Math.PI * 2) / craterClusters;
      for (let tries = 0; tries < 32; tries++) {
        const a = targetAngle + rng.range(-0.35, 0.35);
        const r = rng.range(3.2, Math.max(4.5, craterRadius - 2.2));
        const tx = Math.floor(centerX + Math.cos(a) * r);
        const ty = Math.floor(centerY + Math.sin(a) * r);
        if (tryPlaceCluster(tx, ty, rng.int(5, 6), 'gold_mine', 1000, 3, 1.5)) {
          break;
        }
      }
    }

    // Guarding Wild Boars inside the central crater
    const guardBoars = size >= 120 ? 6 : 4;
    for (let b = 0; b < guardBoars; b++) {
      const bAngle = craterAngleStart + ((b + 0.5) * Math.PI * 2) / guardBoars;
      for (let tries = 0; tries < 24; tries++) {
        const a = bAngle + rng.range(-0.4, 0.4);
        const r = rng.range(2.5, Math.max(4, craterRadius - 1.5));
        const tx = Math.floor(centerX + Math.cos(a) * r);
        const ty = Math.floor(centerY + Math.sin(a) * r);
        if (isTileFree(tx, ty, 3)) {
          addResourceNode(tx, ty, 'boar', 340, 1.0);
          break;
        }
      }
    }

    // Sparse palm trees decorating the desert crater rim
    const rimPalms = Math.max(6, Math.round(craterRadius * 0.7));
    for (let p = 0; p < rimPalms; p++) {
      const a = (p * Math.PI * 2) / rimPalms + rng.range(-0.2, 0.2);
      const r = craterRadius + rng.range(-1.0, 1.5);
      const tx = Math.floor(centerX + Math.cos(a) * r);
      const ty = Math.floor(centerY + Math.sin(a) * r);
      if (isTileFree(tx, ty, 3) && protectedClear[ty * width + tx] === 0) {
        addResourceNode(tx, ty, 'tree_palm', 100, 0);
      }
    }

    // Lush outer ring woodlines near players & perimeter
    for (const sp of spawns) {
      const rivalWood = townBattle && sp.playerId === rivalId;
      const wStart = rng.range(0, Math.PI * 2);
      const countWoodlines = rivalWood ? 4 : 3;
      for (let w = 0; w < countWoodlines; w++) {
        const sectorAngle = wStart + (w * Math.PI * 2) / countWoodlines;
        for (let tries = 0; tries < 28; tries++) {
          const a = sectorAngle + rng.range(-0.45, 0.45);
          const r = rivalWood ? rng.range(35.0, 44.0) : rng.range(12.5, 18.0);
          const tx = Math.floor(sp.cx + Math.cos(a) * r);
          const ty = Math.floor(sp.cy + Math.sin(a) * r);
          if (dist(tx + 0.5, ty + 0.5, centerX, centerY) < craterRadius + 4) continue;
          if (placeWoodline(tx, ty, rng.int(14, 22), 'tree_oak') > 0) break;
        }
      }
    }

    const outerForestCount = townBattle
      ? Math.max(20, Math.round((size * size) / 2600))
      : Math.max(8, Math.round(size / 8));
    for (let f = 0; f < outerForestCount; f++) {
      for (let tries = 0; tries < 24; tries++) {
        const tx = rng.int(4, width - 5);
        const ty = rng.int(4, height - 5);
        if (dist(tx + 0.5, ty + 0.5, centerX, centerY) < craterRadius + 5) continue;
        const tType: ResourceNodeType = rng.next() < 0.7 ? 'tree_oak' : 'tree_pine';
        if (placeWoodline(tx, ty, rng.int(16, 26), tType) > 0) break;
      }
    }

    // Neutral outer Stone clusters
    const outerStones = Math.max(3, Math.round(size / 26));
    for (let i = 0; i < outerStones; i++) {
      for (let tries = 0; tries < 32; tries++) {
        const tx = rng.int(6, width - 7);
        const ty = rng.int(6, height - 7);
        if (dist(tx + 0.5, ty + 0.5, centerX, centerY) < craterRadius + 4) continue;
        let farEnough = true;
        for (const sp of spawns) {
          if (dist(tx + 0.5, ty + 0.5, sp.cx, sp.cy) < 14) farEnough = false;
        }
        if (!farEnough) continue;
        if (tryPlaceCluster(tx, ty, 4, 'stone_mine', 350, 3, 1.5)) break;
      }
    }
  }

  // --- 6. Place 5 Balanced Neutral Relics ---
  placeBalancedRelics(
    width,
    height,
    config,
    spawns,
    bfNeutralAnchors,
    bfOpenMask,
    occupied,
    tiles,
    rng,
    addResourceNode
  );

  return {
    width,
    height,
    tiles,
    spawns: spawns.map((s) => ({
      playerId: s.playerId,
      tcTileX: s.tcTileX,
      tcTileY: s.tcTileY,
    })),
    initialResources,
  };
}

function markDisc(
  mask: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  value: number
): void {
  const rCeil = Math.ceil(radius);
  const rSq = radius * radius;
  const minX = Math.max(0, Math.floor(cx - rCeil));
  const maxX = Math.min(width - 1, Math.floor(cx + rCeil));
  const minY = Math.max(0, Math.floor(cy - rCeil));
  const maxY = Math.min(height - 1, Math.floor(cy + rCeil));

  for (let y = minY; y <= maxY; y++) {
    const dy = y + 0.5 - cy;
    const dySq = dy * dy;
    const row = y * width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx + dySq <= rSq) {
        mask[row + x] = value;
      }
    }
  }
}

function carveDiscOnTiles(
  openMask: Uint8Array,
  tiles: TileData[],
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number
): void {
  const rCeil = Math.ceil(radius);
  const rSq = radius * radius;
  const minX = Math.max(1, Math.floor(cx - rCeil));
  const maxX = Math.min(width - 2, Math.floor(cx + rCeil));
  const minY = Math.max(1, Math.floor(cy - rCeil));
  const maxY = Math.min(height - 2, Math.floor(cy + rCeil));

  for (let y = minY; y <= maxY; y++) {
    const dy = y + 0.5 - cy;
    const dySq = dy * dy;
    const row = y * width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx + dySq <= rSq) {
        const idx = row + x;
        openMask[idx] = 1;
        if (tiles[idx].terrain === 'forest_floor') {
          tiles[idx].terrain = 'grass';
        }
      }
    }
  }
}

function carveSegmentOnTiles(
  openMask: Uint8Array,
  tiles: TileData[],
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  halfWidth: number
): void {
  const steps = Math.max(1, Math.ceil(dist(x0, y0, x1, y1) * 1.5));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + (y1 - y0) * t;
    carveDiscOnTiles(openMask, tiles, width, height, px, py, halfWidth);
  }
}

function carveBlackForestLayout(
  width: number,
  height: number,
  spawns: InternalSpawn[],
  rng: SeededRNG,
  noise: ValueNoise2D,
  openMask: Uint8Array,
  roadMask: Uint8Array,
  neutralAnchors: Array<{ x: number; y: number }>
): void {
  const size = width;
  const baseClearingR = clamp(Math.round(size * 0.165), 13, 18);

  // Organic clearing around each player TC
  for (const sp of spawns) {
    const bound = baseClearingR + 4;
    const minX = Math.max(2, Math.floor(sp.cx - bound));
    const maxX = Math.min(width - 3, Math.floor(sp.cx + bound));
    const minY = Math.max(2, Math.floor(sp.cy - bound));
    const maxY = Math.min(height - 3, Math.floor(sp.cy + bound));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d = dist(x + 0.5, y + 0.5, sp.cx, sp.cy);
        const n = (noise.fbm(x / 10, y / 10, 2) - 0.5) * 4.5;
        if (d <= baseClearingR + n) {
          openMask[y * width + x] = 1;
        }
      }
    }
  }

  // Axis & perpendicular vectors between Player 0 and Player 1
  const s0 = spawns[0];
  const s1 = spawns[1];
  const midX = (s0.cx + s1.cx) * 0.5;
  const midY = (s0.cy + s1.cy) * 0.5;
  const dx = s1.cx - s0.cx;
  const dy = s1.cy - s0.cy;
  const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
  const px = -dy / len;
  const py = dx / len;

  const carveQuadraticPath = (
    ctrlX: number,
    ctrlY: number,
    halfWidth: number,
    roadHalfWidth: number
  ): void => {
    const steps = Math.max(48, Math.ceil(len * 2.5));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      const qx = omt * omt * s0.cx + 2 * omt * t * ctrlX + t * t * s1.cx;
      const qy = omt * omt * s0.cy + 2 * omt * t * ctrlY + t * t * s1.cy;
      const wobble = (noise.sample(qx / 7, qy / 7) - 0.5) * 1.4;
      const wx = clamp(qx + px * wobble, 3, width - 4);
      const wy = clamp(qy + py * wobble, 3, height - 4);

      markDisc(openMask, width, height, wx, wy, halfWidth, 1);
      markDisc(roadMask, width, height, wx, wy, roadHalfWidth, 1);
    }
  };

  // Path 1: Central winding corridor (main battlefield choke)
  const centerBend = rng.range(-0.1, 0.1) * size;
  const c0x = clamp(midX + px * centerBend, 8, width - 9);
  const c0y = clamp(midY + py * centerBend, 8, height - 9);
  carveQuadraticPath(c0x, c0y, 2.1, 1.0);
  markDisc(openMask, width, height, (s0.cx + 2 * c0x + s1.cx) * 0.25, (s0.cy + 2 * c0y + s1.cy) * 0.25, 4.5, 1);
  neutralAnchors.push({
    x: (s0.cx + 2 * c0x + s1.cx) * 0.25,
    y: (s0.cy + 2 * c0y + s1.cy) * 0.25,
  });

  // Path 2 & Path 3: Twin flank winding narrow chokepoints with mid-path treasure clearings
  const flankOffset = clamp(size * 0.34, 16, size * 0.42);
  for (const side of [1, -1] as const) {
    const ctrlX = clamp(midX + px * flankOffset * side, 6, width - 7);
    const ctrlY = clamp(midY + py * flankOffset * side, 6, height - 7);
    carveQuadraticPath(ctrlX, ctrlY, 1.75, 0.85);

    const midPtX = clamp((s0.cx + 2 * ctrlX + s1.cx) * 0.25, 7, width - 8);
    const midPtY = clamp((s0.cy + 2 * ctrlY + s1.cy) * 0.25, 7, height - 8);
    markDisc(openMask, width, height, midPtX, midPtY, 5.2, 1);
    neutralAnchors.push({ x: midPtX, y: midPtY });
  }
}

function smoothElevationGrid(
  width: number,
  height: number,
  elevations: Uint8Array,
  spawns: InternalSpawn[]
): void {
  const next = new Uint8Array(elevations.length);

  // Precompute TC flat mask (radius 10)
  const flatMask = new Uint8Array(elevations.length);
  for (const sp of spawns) {
    markDisc(flatMask, width, height, sp.cx, sp.cy, 10.0, 1);
  }

  // Three relaxation passes guarantee max difference <= 1 between any 8-adjacent tiles
  for (let pass = 0; pass < 3; pass++) {
    next.set(elevations);
    for (let y = 0; y < height; y++) {
      const yMin = y > 0 ? y - 1 : 0;
      const yMax = y < height - 1 ? y + 1 : height - 1;
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (flatMask[idx] === 1) {
          next[idx] = 0;
          continue;
        }
        const cur = elevations[idx];
        if (cur === 0) continue;

        let minNeighbor = cur;
        const xMin = x > 0 ? x - 1 : 0;
        const xMax = x < width - 1 ? x + 1 : width - 1;
        for (let ny = yMin; ny <= yMax; ny++) {
          const row = ny * width;
          for (let nx = xMin; nx <= xMax; nx++) {
            const v = elevations[row + nx];
            if (v < minNeighbor) minNeighbor = v;
          }
        }
        if (cur > minNeighbor + 1) {
          next[idx] = minNeighbor + 1;
        }
      }
    }
    elevations.set(next);
  }
}

/** A winding river between the two sides, crossed only at its fords. It is
 * drawn as an odd function around the center, so both banks are the same. */
function carveRiver(
  width: number,
  height: number,
  tiles: TileData[],
  elevations: Uint8Array,
  spawns: InternalSpawn[],
  rng: SeededRNG
): Array<{ x: number; y: number }> {
  const [a, b] = spawns;
  const mx = (a.cx + b.cx) / 2, my = (a.cy + b.cy) / 2;
  const len = Math.hypot(b.cx - a.cx, b.cy - a.cy);
  const ux = (b.cx - a.cx) / len, uy = (b.cy - a.cy) / len;
  const sway = rng.range(2.2, 4.2) * (rng.next() < 0.5 ? -1 : 1), ripple = rng.range(0.7, 1.4);
  const bend = (s: number) => sway * Math.sin(s * 0.13) + ripple * Math.sin(s * 0.41);
  const gap = width * rng.range(0.27, 0.32);
  const crossings = [-gap, 0, gap];
  const at = (s: number, d: number) => ({ x: mx - uy * s + ux * d, y: my + ux * s + uy * d });

  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const rx = x + 0.5 - mx, ry = y + 0.5 - my;
    const s = -uy * rx + ux * ry, d = Math.abs(ux * rx + uy * ry - bend(s));
    if (d > 9) continue;
    const i = y * width + x;
    const deep = 1.75 + 0.45 * Math.cos(s * 0.29);
    const toFord = Math.min(...crossings.map(f => Math.abs(s - f)));
    const ford = toFord < 2.7;
    if (d < deep) tiles[i].terrain = ford ? 'shallow_water' : 'deep_water';
    else if (d < deep + 1.25) tiles[i].terrain = 'shallow_water';
    else if (d < deep + (ford ? 3.9 : 2.1)) tiles[i].terrain = ford && toFord < 1.7 ? 'dirt' : 'sand';
    if (d < deep + 3) elevations[i] = 0;
  }
  return crossings.map(f => at(f, bend(f)));
}

function placeCornerOasisPonds(
  width: number,
  height: number,
  tiles: TileData[],
  elevations: Uint8Array,
  spawns: InternalSpawn[],
  rng: SeededRNG
): void {
  const candidates = rng.shuffle([
    { x: 10, y: 10 },
    { x: width - 11, y: 10 },
    { x: 10, y: height - 11 },
    { x: width - 11, y: height - 11 },
  ]);

  let placed = 0;
  for (const corner of candidates) {
    if (placed >= 2) break;
    let safe = true;
    for (const sp of spawns) {
      if (dist(corner.x, corner.y, sp.cx, sp.cy) < 22) {
        safe = false;
        break;
      }
    }
    if (!safe) continue;

    const pondR = rng.range(3.2, 4.4);
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        const tx = corner.x + dx;
        const ty = corner.y + dy;
        if (tx < 2 || ty < 2 || tx >= width - 2 || ty >= height - 2) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        const idx = ty * width + tx;
        if (d <= pondR - 1.5) {
          tiles[idx].terrain = 'deep_water';
          tiles[idx].elevation = 0;
          elevations[idx] = 0;
        } else if (d <= pondR) {
          tiles[idx].terrain = 'shallow_water';
          tiles[idx].elevation = 0;
          elevations[idx] = 0;
        } else if (d <= pondR + 1.4) {
          tiles[idx].terrain = 'sand';
        }
      }
    }
    placed++;
  }
}

function placeNeutralResource(
  width: number,
  height: number,
  spawns: InternalSpawn[],
  rng: SeededRNG,
  minTcDist: number,
  count: number,
  type: ResourceNodeType,
  amount: number,
  tryPlaceCluster: (
    anchorX: number,
    anchorY: number,
    count: number,
    type: ResourceNodeType,
    amount: number,
    margin?: number,
    protectRadius?: number
  ) => Array<{ x: number; y: number }> | null
): void {
  for (let tries = 0; tries < 40; tries++) {
    const tx = rng.int(5, width - 6);
    const ty = rng.int(5, height - 6);
    let ok = true;
    for (const sp of spawns) {
      if (dist(tx + 0.5, ty + 0.5, sp.cx, sp.cy) < minTcDist) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (tryPlaceCluster(tx, ty, count, type, amount, 3, 1.5)) return;
  }
}

function placeBalancedRelics(
  width: number,
  height: number,
  config: MatchConfig,
  spawns: InternalSpawn[],
  bfNeutralAnchors: Array<{ x: number; y: number }>,
  bfOpenMask: Uint8Array,
  occupied: Uint8Array,
  tiles: TileData[],
  rng: SeededRNG,
  addResourceNode: (
    tx: number,
    ty: number,
    type: ResourceNodeType,
    amount: number,
    protectRadius?: number
  ) => ResourceNodeEntity
): void {
  const s0 = spawns[0];
  const s1 = spawns[1];
  const midX = (s0.cx + s1.cx) * 0.5;
  const midY = (s0.cy + s1.cy) * 0.5;
  const dx = s1.cx - s0.cx;
  const dy = s1.cy - s0.cy;
  const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
  const ax = dx / len;
  const ay = dy / len;
  const px = -ay;
  const py = ax;

  const flank1 = width * 0.24;
  const flank2 = width * 0.34;
  const bias = len * 0.14;

  let targetSpots: Array<{ x: number; y: number }>;
  if (config.mapType === 'black_forest' && bfNeutralAnchors.length >= 3) {
    // Place all 5 relics on carved neutral corridors/clearings so monks can always reach them
    const [centerClearing, flankA, flankB] = bfNeutralAnchors;
    targetSpots = [
      { x: centerClearing.x, y: centerClearing.y },
      { x: flankA.x, y: flankA.y },
      { x: flankB.x, y: flankB.y },
      { x: flankA.x * 0.65 + s0.cx * 0.35, y: flankA.y * 0.65 + s0.cy * 0.35 },
      { x: flankB.x * 0.65 + s1.cx * 0.35, y: flankB.y * 0.65 + s1.cy * 0.35 },
    ];
  } else {
    targetSpots = [
      { x: midX, y: midY },
      { x: midX + px * flank1, y: midY + py * flank1 },
      { x: midX - px * flank1, y: midY - py * flank1 },
      { x: midX + px * flank2 - ax * bias, y: midY + py * flank2 - ay * bias },
      { x: midX - px * flank2 + ax * bias, y: midY - py * flank2 + ay * bias },
    ];
  }

  const placedRelics: Array<{ x: number; y: number }> = [];

  for (const spot of targetSpots) {
    const baseTx = clamp(Math.floor(spot.x), 4, width - 5);
    const baseTy = clamp(Math.floor(spot.y), 4, height - 5);
    let chosenX = -1;
    let chosenY = -1;

    // Expanding ring search for an open, dry, non-occupied tile
    outer: for (let r = 0; r <= 18; r++) {
      for (let ry = -r; ry <= r; ry++) {
        for (let rx = -r; rx <= r; rx++) {
          if (Math.abs(rx) !== r && Math.abs(ry) !== r) continue;
          const tx = baseTx + rx;
          const ty = baseTy + ry;
          if (tx < 3 || ty < 3 || tx >= width - 3 || ty >= height - 3) continue;
          const idx = ty * width + tx;
          if (occupied[idx] !== 0) continue;
          if (
            tiles[idx].terrain === 'shallow_water' ||
            tiles[idx].terrain === 'deep_water'
          ) {
            continue;
          }
          if (config.mapType === 'black_forest' && bfOpenMask[idx] === 0) continue;

          // Keep fair distance from TCs and other relics
          let tooClose = false;
          for (const sp of spawns) {
            if (dist(tx + 0.5, ty + 0.5, sp.cx, sp.cy) < 12) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;
          for (const prev of placedRelics) {
            if (dist(tx + 0.5, ty + 0.5, prev.x, prev.y) < 8) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;

          chosenX = tx;
          chosenY = ty;
          break outer;
        }
      }
    }

    // Ultra-safe fallback if tight map constrained distance check
    if (chosenX === -1) {
      for (let tries = 0; tries < 200; tries++) {
        const tx = rng.int(4, width - 5);
        const ty = rng.int(4, height - 5);
        const idx = ty * width + tx;
        if (occupied[idx] !== 0) continue;
        if (
          tiles[idx].terrain === 'shallow_water' ||
          tiles[idx].terrain === 'deep_water'
        ) {
          continue;
        }
        if (config.mapType === 'black_forest' && bfOpenMask[idx] === 0) continue;
        chosenX = tx;
        chosenY = ty;
        break;
      }
    }

    if (chosenX !== -1) {
      addResourceNode(chosenX, chosenY, 'relic', 1, 1.0);
      placedRelics.push({ x: chosenX + 0.5, y: chosenY + 0.5 });
    }
  }
}
