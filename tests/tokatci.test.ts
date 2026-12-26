import { describe, expect, it } from 'vitest';
import type { MatchConfig, UnitTypeId } from '../src/core/types';
import { GameEngine } from '../src/sim/GameEngine';
import { HERO, isHero } from '../src/sim/GameData';
import { FALL_TICKS, SLAP_CYCLE, SLAP_HIT } from '../src/sim/Slap';
import { poseAt, type Motion } from '../src/render/ActorPose';
import { Model } from '../src/render/Model';
import { figure } from '../src/render/Figure';
import { UNIT_SPRITE_MANIFEST } from '../src/assets/SpriteManifest';

const config: MatchConfig = {
  seed: 4242, mapType: 'arabia', mapSize: 'tiny', victoryMode: 'conquest', startingResources: '10k', startingAge: 0,
  maxPop: 200, playerCiv: 'britons', playerColor: 0, aiCiv: 'saracens', aiColor: 1, aiDifficulty: 'standard',
};
function step(e: GameEngine, ticks: number) {
  for (let i = 0; i < ticks; i++) e.step();
}
function duel(distance = 0.71, opponent: UnitTypeId = 'militia') {
  const e = new GameEngine(config);
  (e as unknown as { aiController: { update(): void } }).aiController.update = () => {};
  for (const t of e.tiles) { t.terrain = 'grass'; t.elevation = 0; }
  for (let y = 30; y < 45; y++) for (let x = 30; x < 45; x++) e.pathfinder.setBlocked(x, y, 0);
  const man = e.spawnUnit(0, 'tokatci', 36, 36)!;
  const foe = e.spawnUnit(1, opponent, 36 + distance, 36)!;
  man.stance = foe.stance = 'no_attack';
  foe.hp = foe.maxHp = 300;
  e.issueCommand({ type: 'attack', playerId: 0, unitIds: [man.id], targetId: foe.id });
  return { e, man, foe };
}

describe('Tokatçı', () => {
  it('is a separate foot-only character who can be trained in multiples at the Town Center', () => {
    const e = new GameEngine({ ...config, tokatci: true, hero: true });
    (e as unknown as { aiController: { update(): void } }).aiController.update = () => {};
    const men = [...e.units.values()].filter(u => u.type === 'tokatci');
    expect(men).toHaveLength(1);
    const man = men[0];
    expect(man.ownerId).toBe(0);
    expect(e.players[0].pop).toBeLessThanOrEqual(e.players[0].popCap);
    expect([...e.units.values()].filter(u => isHero(u.type))).toHaveLength(1);
    expect(UNIT_SPRITE_MANIFEST[man.type].proceduralStyle).toBe('humanoid');
    expect(e.issueCommand({ type: 'hero_mount', playerId: 0, unitIds: [man.id] })).toBe(false);
    expect(e.issueCommand({ type: 'use_ability', playerId: 0, unitIds: [man.id] })).toBe(false);
    expect(man.type).toBe('tokatci');
    expect(man.steed).toBeUndefined();
    const tc = [...e.buildings.values()].find(b => b.ownerId === 0 && b.type === 'town_center')!;
    // Classic start starts at pop === popCap until a house is built, just like any other soldier.
    expect(e.canTrainUnit(0, tc.id, 'tokatci').ok).toBe(false);
    // Build houses for population headroom and verify multiple Tokatçıs can be queued while one is already alive.
    e.createBuildingEntity(0, 'house', 4, 4, true);
    e.createBuildingEntity(0, 'house', 7, 4, true);
    expect(e.canTrainUnit(0, tc.id, 'tokatci').ok).toBe(true);
    expect(e.issueCommand({ type: 'train', playerId: 0, buildingId: tc.id, unitType: 'tokatci' })).toBe(true);
    expect(e.canTrainUnit(0, tc.id, 'tokatci').ok).toBe(true);
    expect(e.issueCommand({ type: 'train', playerId: 0, buildingId: tc.id, unitType: 'tokatci' })).toBe(true);
    expect(tc.queue.filter(q => q.kind === 'unit' && q.id === 'tokatci')).toHaveLength(2);
    // Poyraz Alp still requires Feudal Age in Dark Age, then can also be trained in multiples.
    expect(e.canTrainUnit(0, tc.id, HERO).ok).toBe(false);
    e.players[0].age = 1;
    expect(e.canTrainUnit(0, tc.id, HERO).ok).toBe(true);
    expect(e.issueCommand({ type: 'train', playerId: 0, buildingId: tc.id, unitType: HERO })).toBe(true);
    expect(e.canTrainUnit(0, tc.id, HERO).ok).toBe(true);
    // Finish the queued training and confirm multiple Tokatçıs and Poyraz Alps exist together.
    for (let i = 0; i < 3000 && tc.queue.length > 0; i++) e.step();
    expect([...e.units.values()].filter(u => u.ownerId === 0 && u.type === 'tokatci')).toHaveLength(3);
    expect([...e.units.values()].filter(u => u.ownerId === 0 && isHero(u.type))).toHaveLength(2);
  });

  it('voices each fresh windup exactly once, before the impact on that swing', () => {
    const { e, man } = duel();
    const events: [string, number][] = [];
    for (let i = 0; i < 65; i++) {
      e.step();
      for (const s of e.drainSoundEvents()) {
        if (s.sound === 'slap_voice' || s.sound === 'slap') events.push([s.sound, e.tick]);
        if (s.sound === 'slap_voice') expect([s.x, s.y]).toEqual([man.x, man.y]);
      }
    }
    expect(events.map(([name]) => name)).toEqual(['slap_voice', 'slap', 'slap_voice', 'slap']);
    expect(events[1][1] - events[0][1]).toBe(SLAP_HIT);
    expect(events[3][1] - events[2][1]).toBe(SLAP_HIT);
  });

  it('lands one open-hand hit at the contact frame, then the opponent falls and gets up', () => {
    const { e, man, foe } = duel();
    const motion: Motion = { x: man.x, y: man.y, facing: 0, stride: 0, time: -1, state: 'idle', start: 0 };
    const read = (u: typeof man) => poseAt(u, e, motion, u.x, u.y, 0, false, 0, 1);
    step(e, SLAP_HIT);
    expect(foe.hp).toBe(300);
    expect(man.slap?.landed).toBe(false);
    expect(read(man).phase).toBeCloseTo((SLAP_HIT - 1) / SLAP_CYCLE);
    e.drainSoundEvents();
    e.step();
    expect(read(man).phase).toBeCloseTo(SLAP_HIT / SLAP_CYCLE);
    const hp = foe.hp;
    expect(hp).toBeLessThan(300);
    expect(man.attackCount).toBe(1);
    const sounds = e.drainSoundEvents().map(s => s.sound);
    expect(sounds.filter(s => s === 'slap')).toHaveLength(1);
    expect(sounds).not.toContain('sword_hit');
    const before = foe.x;
    step(e, 8);
    expect(foe.x).toBeGreaterThan(before);
    expect(read(foe).state).toBe('die');
    expect(read(foe).phase).toBeGreaterThan(0.8);
    step(e, FALL_TICKS - 8);
    expect(read(foe).state).not.toBe('die');
    expect(foe.hp).toBe(hp);
    step(e, 38);
    expect(foe.hp).toBeLessThan(hp);
    expect(man.type).toBe('tokatci');
  });

  it('cancels the swing if stopped or if the opponent escapes', () => {
    for (const stop of [false, true]) {
      const { e, man, foe } = duel();
      step(e, 12);
      if (stop) e.issueCommand({ type: 'stop', playerId: 0, unitIds: [man.id] });
      else foe.x += 4;
      step(e, 12);
      expect(foe.hp).toBe(300);
      expect(man.slap).toBeUndefined();
      expect(e.drainSoundEvents().some(s => s.sound === 'slap')).toBe(false);
    }
  });

  it('closes to hand range and resumes a saved windup without hitting twice', () => {
    const { e, man, foe } = duel(4.6);
    for (let i = 0; i < 120 && !man.slap; i++) e.step();
    expect(man.slap).toBeDefined();
    step(e, 6);
    const copy = GameEngine.deserialize(e.serialize());
    for (const g of [copy, e]) {
      g.drainSoundEvents();
      step(g, SLAP_HIT - 6 + 3);
      expect(g.units.get(foe.id)!.hp).toBeLessThan(300);
      const sounds = g.drainSoundEvents().map(s => s.sound);
      expect(sounds.filter(s => s === 'slap')).toHaveLength(1);
      expect(sounds).not.toContain('slap_voice');
    }
    expect(copy.units.get(foe.id)!.hp).toBe(foe.hp);
  });

  it('keeps the red striped shirt on through every action and team color', () => {
    for (const [state, phase] of [['idle', 0], ['walk', 0.25], ['attack', 0.18], ['attack', SLAP_HIT / SLAP_CYCLE],
      ['attack', 0.67], ['die', 0.83]] as const) {
      for (const facing of [Math.PI / 4, Math.PI * 1.25]) {
        const model = new Model(272, 240, 168, 2, facing);
        figure(model, { type: 'tokatci', facing, state, phase, team: facing < 1 ? 0x0055df : 0x28ac46,
          variant: 0, job: null, cargo: null });
        const pixels = model.finish();
        let red = 0, gold = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
          if (pixels[i + 3] < 160 || r < 80) continue;
          if (r > 2.5 * g && r > 3 * b) red++;
          if (r > g && g > b * 1.5 && g > 77) gold++;
        }
        expect(red).toBeGreaterThan(90);
        expect(gold).toBeGreaterThan(12);
      }
    }
  });

  it('does not topple an entire horse or siege engine', () => {
    for (const type of ['knight', 'battering_ram'] as const) {
      const { e, foe } = duel(0.83, type);
      step(e, 24);
      expect(foe.hp).toBeLessThan(300);
      expect(foe.knockedDownAt).toBeUndefined();
    }
  });
});
