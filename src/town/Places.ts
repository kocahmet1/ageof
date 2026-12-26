// Places a worker can be sent into: what is on the ground floor of which house, and the pitches beside the school.
// Everything is worked out from the buildings that stand, so houses a player puts up count too.
import type { BuildingEntity, UnitEntity } from '../core/types';
import { METRES_PER_TILE } from './Town';

export type PlaceKind = 'ev' | 'kahve' | 'kafe' | 'bakkal' | 'firin' | 'manav' | 'bahce' | 'pazar' | 'saha' | 'halisaha';

export interface TownPlace {
  /** "<building>:<kind>" */
  id: string;
  kind: PlaceKind;
  buildingId: number;
  name: string;
  /** Where one goes in, in tiles. */
  x: number;
  y: number;
  /** Middle of the place, and half its extent when it lies in the open. */
  cx: number;
  cy: number;
  half?: readonly [number, number];
  /** Under a roof: whoever goes in is out of sight on the map. */
  indoors: boolean;
}

export const PLACE_NAMES: Record<PlaceKind, string> = {
  ev: 'Ev', kahve: 'Kıraathane', kafe: 'Kafe', bakkal: 'Bakkal', firin: 'Ekmek Fırını', manav: 'Manav',
  bahce: 'Çay Bahçesi', pazar: 'Pazar Yeri', saha: 'Basketbol Sahası', halisaha: 'Halı Saha',
};

const M = 1 / METRES_PER_TILE;
type Spot = readonly [kind: PlaceKind, along: number, name?: string];
/** Shops along the street front (towards larger y) of a model, metres from its middle. */
const FRONTS: Record<string, readonly Spot[]> = {
  esnaf_dukkani_71: [['bakkal', -6.8], ['manav', -2.3], ['firin', 2.3]],
  konak_ev_47: [['kahve', -1.6]],
  konak_ev_21: [['kafe', 0]],
  avm: [['kafe', 0]],
  ishani: [['kafe', 0]],
  apartman_orta_9: [['bakkal', -4.1]],
  apartman_orta_41: [['firin', -4]],
};
/** Shops on the side towards larger x. */
const SIDES: Record<string, readonly Spot[]> = {
  apartman_carsi_52: [['kahve', -3.6, 'Çay Ocağı']],
  apartman_carsi_15: [['manav', 0]],
  apartman_orta_9: [['kahve', 2.6]],
  apartman_orta_41: [['kafe', 2.7, 'Pastane']],
};
const HOMES = new Set(['mustakil_ev', 'konak_ev', 'apartman_eski', 'apartman_carsi', 'apartman_orta', 'apartman_modern']);
/** Pitches beside the school, from the corner of its plot in tiles, with half their size, and how far off the middle the gate is. */
const YARDS: ReadonlyArray<readonly [PlaceKind, number, number, number, number, number]> = [
  ['saha', 4.91, 10.57, 5, 3.07, 0],
  ['halisaha', -5.43, 7.27, 2.75, 6.27, -4],
];

export const isHome = (b: BuildingEntity): boolean => b.constructed && HOMES.has(b.type);

const cache = new WeakMap<BuildingEntity, readonly TownPlace[]>();
export function placesOf(b: BuildingEntity): readonly TownPlace[] {
  if (!b.constructed || !b.skin) return [];
  const known = cache.get(b);
  if (known) return known;
  const list: TownPlace[] = [];
  const mx = b.tileX + b.size * 0.5 + (b.offX ?? 0), my = b.tileY + b.sizeY * 0.5 + (b.offY ?? 0);
  const add = (kind: PlaceKind, x: number, y: number, more: Partial<TownPlace> = {}) =>
    list.push({ id: `${b.id}:${kind}`, kind, buildingId: b.id, name: PLACE_NAMES[kind], x, y, cx: x, cy: y, indoors: true, ...more });
  const south = b.tileY + b.sizeY + 0.35, east = b.tileX + b.size + 0.35;
  for (const [kind, along, name] of FRONTS[b.skin] ?? []) add(kind, mx + along * M, south, name ? { name } : {});
  for (const [kind, along, name] of SIDES[b.skin] ?? []) add(kind, east, my + along * M, name ? { name } : {});
  if (HOMES.has(b.type)) add('ev', mx + (FRONTS[b.skin] ? b.size * (b.type.startsWith('apartman') ? 0.05 : 0.36) : 0), south);
  if (b.type === 'cay_bahcesi') add('bahce', mx, my, { indoors: false, half: [b.size * 0.5, b.sizeY * 0.5] });
  if (b.type === 'pazar_yeri') add('pazar', mx, my, { indoors: false, half: [b.size * 0.5, b.sizeY * 0.5] });
  if (b.skin === 'okul' && b.offX !== undefined) for (const [kind, x, y, hx, hy, gate] of YARDS) add(kind, b.tileX + x + gate, b.tileY + y, { cx: b.tileX + x, indoors: false, half: [hx, hy] });
  cache.set(b, list);
  return list;
}

export function findPlace(buildings: { get(id: number): BuildingEntity | undefined }, id: string): TownPlace | undefined {
  const b = buildings.get(Number.parseInt(id, 10));
  return b ? placesOf(b).find((p) => p.id === id) : undefined;
}

/** The place in the open at this spot of the map, if there is one. */
export function openPlaceAt(buildings: Iterable<BuildingEntity>, x: number, y: number): TownPlace | undefined {
  for (const b of buildings) {
    if (b.type !== 'ilkokul' && b.type !== 'cay_bahcesi' && b.type !== 'pazar_yeri') continue;
    for (const p of placesOf(b)) if (p.half && Math.abs(x - p.cx) <= p.half[0] && Math.abs(y - p.cy) <= p.half[1]) return p;
  }
  return undefined;
}

/** Which house a worker lives in. The first answer is kept, so he always goes home to the same family. */
export function pickHome(buildings: Iterable<BuildingEntity>, units: Iterable<UnitEntity>, u: UnitEntity): BuildingEntity | undefined {
  const homes = [...buildings].filter((b) => b.ownerId === u.ownerId && isHome(b) && placesOf(b).some((p) => p.kind === 'ev')).sort((a, b) => a.id - b.id);
  if (!homes.length) return undefined;
  const mine = homes.find((b) => b.id === u.homeId);
  if (mine) return mine;
  const taken = new Map<number, number>();
  for (const o of units) if (o.homeId !== undefined && o.id !== u.id) taken.set(o.homeId, (taken.get(o.homeId) ?? 0) + 1);
  // small houses hold one family, blocks of flats several
  const room = (b: BuildingEntity) => (b.type.startsWith('apartman') ? 3 : 1) - (taken.get(b.id) ?? 0);
  let best = homes[0], score = -Infinity;
  for (const b of homes) {
    const far = Math.hypot(b.tileX + b.size / 2 - u.x, b.tileY + b.sizeY / 2 - u.y);
    const s = Math.min(1, room(b)) * 1000 - far + ((Math.imul(b.id * 31 + u.id, 2654435761) >>> 0) / 4294967296) * 30;
    if (s > score) { score = s; best = b; }
  }
  return best;
}
