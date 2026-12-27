// Türkiye starts as a whole district town, built to the size of its people:
// one tile is 2.2 metres, so a worker stands as tall against a door as he should.
// This file holds the rules; the pictures live in render/TownArt.ts.
import type { BuildingEntity, BuildingTypeId, CivId, MatchConfig, TerrainType } from '../core/types';
import { isPeacefulConfig, isPostImperialConfig } from '../sim/GameData';
import { PLAN_BUILDINGS, PLAN_CATALOG, PLAN_NODES, PLAN_SIZE, PLAN_SKINS, PLAN_TERRAIN, PLAN_WALLS } from './plan';

export const METRES_PER_TILE = 2.2;

export interface TownSkin {
  type: BuildingTypeId;
  w: number;
  h: number;
  /** Rectangles of the model that touch the ground, in tiles around its anchor. The whole plot when absent. */
  parts?: ReadonlyArray<readonly [number, number, number, number]>;
  /** Middle of the plot seen from the model's anchor. */
  at?: readonly [number, number];
  /** People walk through it: a market, a tea garden. */
  open?: boolean;
}

export const TOWN_SKINS = PLAN_SKINS as unknown as Record<string, TownSkin | undefined>;
const CATALOG = PLAN_CATALOG as unknown as Partial<Record<BuildingTypeId, readonly string[]>>;

const LETTERS: Record<string, TerrainType> = {
  g: 'grass', G: 'grass', d: 'dirt', D: 'dirt', a: 'asphalt', p: 'parke_tasi', k: 'parke_tasi', m: 'meydan_tasi', w: 'wheat_field',
  l: 'plowed_field', s: 'sunflower_field', r: 'rail_bed', c: 'concrete_yard', t: 'turf_pitch', '~': 'shallow_water',
};

const middle = (line: readonly string[]): number => Math.round((line.indexOf('~') + line.lastIndexOf('~')) / 2);

export const TOWN_PLAN = {
  size: PLAN_SIZE,
  terrain: (x: number, y: number): TerrainType => LETTERS[PLAN_TERRAIN[y][x]],
  /** Open ground from edge to edge, where weeds may stand. */
  wild: (x: number, y: number): boolean => PLAN_TERRAIN[y][x] === 'G' || PLAN_TERRAIN[y][x] === 'D',
  buildings: PLAN_BUILDINGS,
  walls: PLAN_WALLS,
  nodes: PLAN_NODES,
  /** Row where the stream enters from the east, column where it leaves to the south. */
  streamEnds: [middle(PLAN_TERRAIN.map((r) => r[PLAN_SIZE - 1])), middle([...PLAN_TERRAIN[PLAN_SIZE - 1]])] as const,
  /** The town hall, from which the plan is laid out. */
  hall: PLAN_BUILDINGS.find((b) => b[0] === 'belediye')!,
};

/** The town needs open country around it, so its maps start at this size. */
export const TOWN_MAP_SIZE = 208;

/** Larger battlefield when Türkiye enters a Post-Imperial match against a comparable rival city. */
export const TOWN_BATTLE_MAP_SIZE = 320;

/** True when a non-peaceful Post-Imperial skirmish features Türkiye (both sides start with full cities and no soldiers). */
export const isTurkishPostImperialBattle = (config: MatchConfig): boolean =>
  (config.playerCiv === 'turkiye' || config.aiCiv === 'turkiye') &&
  isPostImperialConfig(config) &&
  !isPeacefulConfig(config) &&
  config.preset !== 'imperial_siege';

/** True when the district town plan is laid out on this map. */
export const isTownMatch = (config: MatchConfig): boolean =>
  config.playerCiv === 'turkiye' || (isTurkishPostImperialBattle(config) && config.aiCiv === 'turkiye');

/** Minimum map dimension required for the Türkiye town (larger when battling a rival Post-Imperial city). */
export const townMapSizeFor = (config: MatchConfig): number =>
  isTurkishPostImperialBattle(config)
    ? TOWN_BATTLE_MAP_SIZE
    : isTownMatch(config)
      ? TOWN_MAP_SIZE
      : 0;

/** Models a player of this civilization can put up for a building, all on the same plot. */
export function skinsFor(type: BuildingTypeId, civ: CivId | undefined): readonly string[] {
  return civ === 'turkiye' ? CATALOG[type] ?? [] : [];
}

/** Plot of a building, in tiles. */
export function plotOf(type: BuildingTypeId, civ: CivId | undefined, size: number): { w: number; h: number } {
  const skin = TOWN_SKINS[skinsFor(type, civ)[0] ?? ''];
  return skin ? { w: skin.w, h: skin.h } : { w: size, h: size };
}

/** The model the next building of this type gets, so that a street of them varies. */
export function nextSkin(buildings: Iterable<BuildingEntity>, type: BuildingTypeId, owner: number, civ: CivId | undefined): string | undefined {
  const names = skinsFor(type, civ);
  if (!names.length) return undefined;
  let count = 0;
  for (const b of buildings) if (b.type === type && b.ownerId === owner) count++;
  return names[count % names.length];
}

/** Where a model stands on its plot when a player builds it. */
export function skinOffset(name: string): { x: number; y: number } {
  const at = TOWN_SKINS[name]?.at;
  return at ? { x: -at[0], y: -at[1] } : { x: 0, y: 0 };
}

/** Does the model fill this spot of its plot? */
export function skinCovers(b: BuildingEntity, skin: TownSkin, x: number, y: number): boolean {
  if (!skin.parts) return true;
  const dx = x - (b.tileX + b.size * 0.5 + (b.offX ?? 0)), dy = y - (b.tileY + b.sizeY * 0.5 + (b.offY ?? 0));
  return skin.parts.some((p) => dx > p[0] - 0.1 && dx < p[2] + 0.1 && dy > p[1] - 0.1 && dy < p[3] + 0.1);
}

/** Walls join their neighbours; a gate shows its barrier up or down. */
export function wallJoints(b: BuildingEntity, wallTiles: ReadonlySet<number>): string[] {
  if (b.skin === 'kapi') return [`kapi_${b.gateOrientation === 'nw_se' ? 'x' : 'y'}${b.gateOpen ? 1 : 0}`];
  const at = (x: number, y: number) => wallTiles.has(y * 4096 + x), { tileX: x, tileY: y } = b;
  const px = at(x + 1, y), nx = at(x - 1, y), py = at(x, y + 1), ny = at(x, y - 1), out: string[] = [];
  if (px) out.push('dvr_px');
  if (nx) out.push('dvr_nx');
  if (py) out.push('dvr_py');
  if (ny) out.push('dvr_ny');
  if (!out.length) return ['dvr_px', 'dvr_nx'];
  if (!((px && nx && !py && !ny) || (py && ny && !px && !nx))) out.push('dvr_post');
  return out;
}
