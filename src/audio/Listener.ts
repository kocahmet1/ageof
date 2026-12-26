// What the camera can hear: samples the visible ground, fires and fighting.
import type { CameraViewport, IGameEngine } from '../core/contracts';
import type { SceneSound } from './Soundscape';

export function listen(
  engine: IGameEngine, view: CameraViewport,
  sky: { hour: number; night: number; rain: number; wind: number }
): SceneSound {
  const me = engine.humanPlayerId;
  // Screen edges run diagonally over the tiles, so walk a diamond.
  const reach = Math.max(4, (view.maxTileX - view.minTileX) * 0.24);
  let water = 0, forest = 0, n = 0;
  for (let i = -3; i <= 3; i++) for (let j = -2; j <= 2; j++) {
    const a = i / 3 * reach, b = j / 2 * reach;
    const x = Math.floor(view.centerTileX + a + b), y = Math.floor(view.centerTileY - a + b);
    if (engine.getTileVisibility(me, x, y) === 0) continue;
    const t = engine.getTile(x, y)?.terrain;
    n++;
    if (t === 'shallow_water' || t === 'deep_water') water++;
    if (t === 'forest_floor') forest++;
  }
  const nearLimit = reach * 2.2;
  const cx = view.centerTileX;
  const cy = view.centerTileY;
  let fire = 0, fights = 0, urban = 0;
  for (const b of engine.buildings.values()) {
    if (!b.constructed) continue;
    if (Math.abs(b.tileX - cx) + Math.abs(b.tileY - cy) >= nearLimit) continue;
    if (b.hp < b.maxHp * 0.55) fire++;
    if (engine.players[b.ownerId]?.civ === 'turkiye') {
      urban += b.type === 'avm' || b.type === 'town_center' ? 1.8 : 1;
    }
    if (fire >= 3 && urban >= 6) break;
  }
  for (const u of engine.units.values()) {
    if (
      engine.tick - u.lastDamagedTick < 70 &&
      Math.abs(u.x - cx) + Math.abs(u.y - cy) < nearLimit &&
      engine.getTileVisibility(me, Math.floor(u.x), Math.floor(u.y)) === 2
    ) {
      fights += u.npc ? 0.35 : 1;
      if (fights >= 9) break;
    }
  }
  const count = Math.max(1, n);
  return {
    ...sky, water: water / count, forest: forest / count,
    fire: Math.min(1, fire / 3), battle: Math.min(1, fights / 9),
    close: Math.max(0, Math.min(1, (view.zoom - 0.6) / 1.4)),
    urban: Math.min(1, urban / 6),
  };
}
