// Reasons to leave home: a few finds in the wild, mirrored between the two
// sides so neither is favored. The first soldier to reach one claims it.
import type { AgeId, Discovery, DiscoveryKind, MatchConfig, TileData, UnitTypeId } from '../core/types';
import { SeededRNG } from '../core/rng';
import type { GameEngine } from './GameEngine';

const REACH = 1.6;
const PAIRS: Record<MatchConfig['mapSize'], number> = { tiny: 2, small: 3, medium: 4, large: 5, huge: 6 };
const KINDS: DiscoveryKind[] = ['caravan', 'camp', 'shrine', 'watchpost'];

export const DISCOVERY_NAMES: Record<DiscoveryKind, string> = {
  caravan: 'Abandoned caravan',
  camp: 'Mercenary camp',
  shrine: 'Wayside shrine',
  watchpost: 'Old watchpost',
};
export const DISCOVERY_HINTS: Record<DiscoveryKind, string> = {
  caravan: 'supplies for the taking',
  camp: 'a soldier looking for a banner',
  shrine: 'healing and courage for those who stop',
  watchpost: 'a long view over the country',
};

export function placeDiscoveries(
  config: MatchConfig, tiles: TileData[], width: number, height: number,
  homes: Array<{ x: number; y: number }>, taken: (x: number, y: number) => boolean
): Discovery[] {
  const rng = new SeededRNG((config.seed ^ 0x51ed270b) >>> 0);
  const found: Discovery[] = [];
  const cx = homes.reduce((s, h) => s + h.x, 0) / homes.length, cy = homes.reduce((s, h) => s + h.y, 0) / homes.length;
  const open = (x: number, y: number) => {
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const a = Math.floor(x) + i, b = Math.floor(y) + j;
      if (a < 3 || b < 3 || a >= width - 3 || b >= height - 3 || taken(a, b)) return false;
      if (tiles[b * width + a].terrain.endsWith('water')) return false;
    }
    return homes.every(h => Math.hypot(x - h.x, y - h.y) > 15) &&
      found.every(d => Math.hypot(x - d.x, y - d.y) > 9);
  };
  const near = (x: number, y: number) => {
    for (let r = 0; r <= 5; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) === r && open(x + i, y + j)) return { x: x + i, y: y + j };
    }
    return null;
  };
  const kinds = rng.shuffle([...KINDS, ...KINDS]);
  for (let n = 0; n < PAIRS[config.mapSize]; n++) {
    for (let tries = 0; tries < 60; tries++) {
      const x = Math.floor(rng.range(4, width - 4)) + 0.5, y = Math.floor(rng.range(4, height - 4)) + 0.5;
      if (Math.hypot(x - cx, y - cy) < 6 || !open(x, y)) continue;
      const kind = kinds[n];
      found.push({ id: found.length + 1, kind, x, y, claimedBy: null, claimedTick: 0 });
      const twin = near(Math.floor(2 * cx - x) + 0.5, Math.floor(2 * cy - y) + 0.5);
      if (!twin) { found.pop(); continue; }
      found.push({ id: found.length + 1, kind, x: twin.x, y: twin.y, claimedBy: null, claimedTick: 0 });
      break;
    }
  }
  return found;
}

const MERCENARY: Record<AgeId, [UnitTypeId, UnitTypeId]> = {
  0: ['militia', 'spearman'],
  1: ['man_at_arms', 'archer'],
  2: ['knight', 'crossbowman'],
  3: ['cavalier', 'arbalester'],
};

export function updateDiscoveries(engine: GameEngine): void {
  if (engine.tick % 5 !== 0) return;
  const me = engine.humanPlayerId;
  for (const d of engine.discoveries) {
    if (d.claimedBy !== null) continue;
    if (!d.spotted && engine.getTileVisibility(me, Math.floor(d.x), Math.floor(d.y)) === 2) {
      d.spotted = true;
      if (engine.tick > 40) {
        engine.addAlert(`${DISCOVERY_NAMES[d.kind]} spotted: ${DISCOVERY_HINTS[d.kind]}.`, 'info', d.x, d.y);
      }
    }
    for (const u of engine.units.values()) {
      if (u.npc || u.ownerId < 0 || u.garrisonedInId !== null || Math.abs(u.x - d.x) > REACH || Math.hypot(u.x - d.x, u.y - d.y) > REACH) continue;
      d.claimedBy = u.ownerId;
      d.claimedTick = engine.tick;
      reward(engine, d, u.ownerId);
      break;
    }
  }
}

function reward(engine: GameEngine, d: Discovery, owner: number): void {
  const player = engine.players[owner];
  const mine = owner === engine.humanPlayerId;
  let text = '';
  switch (d.kind) {
    case 'caravan': {
      const amount = 75 + 50 * player.age;
      const extra = d.id % 4 < 2 ? 'gold' : 'stone';
      player.resources.food += amount;
      player.resources.wood += amount;
      player.resources[extra] += Math.round(amount * 0.6);
      text = `+${amount} food and wood, +${Math.round(amount * 0.6)} ${extra}`;
      break;
    }
    case 'camp': {
      const type = MERCENARY[player.age][d.id % 4 < 2 ? 0 : 1];
      const count = player.age === 0 ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const spot = engine.findSafeSpawnNear(d.x + 0.9 - i * 1.8, d.y + 0.9);
        const u = engine.spawnUnit(owner, type, spot.x, spot.y);
        if (u) u.idleSinceTick = engine.tick;
      }
      text = count === 1 ? 'A mercenary joins you' : `${count} mercenaries join you`;
      break;
    }
    case 'shrine': {
      let blessed = 0;
      for (const u of engine.units.values()) {
        if (u.ownerId !== owner || u.garrisonedInId !== null || Math.hypot(u.x - d.x, u.y - d.y) > 6) continue;
        u.hp = u.maxHp;
        // Enough for the next rank, never past the top one.
        const kills = u.kills ?? 0;
        if (u.type !== 'villager') u.kills = kills < 2 ? 2 : kills < 5 ? 5 : Math.max(kills, 10);
        engine.addEffect('heal_spark', u.x, u.y, '#ffe9a3', undefined, 24);
        blessed++;
      }
      text = blessed === 1 ? 'Healed and inspired' : `${blessed} healed and inspired`;
      break;
    }
    case 'watchpost':
      engine.fogOfWar.revealCircle(owner, d.x, d.y, 19);
      text = 'The country is revealed';
      break;
  }
  if (mine || engine.getTileVisibility(engine.humanPlayerId, Math.floor(d.x), Math.floor(d.y)) === 2) {
    engine.addEffect('veteran_up', d.x, d.y, '#ffe08a', mine ? text : undefined, 44);
    engine.emitSound(mine ? 'relic_pickup' : 'ui_click', d.x, d.y, 0.8);
  }
  if (mine) engine.addAlert(`${DISCOVERY_NAMES[d.kind]}: ${text}.`, 'info', d.x, d.y);
}
