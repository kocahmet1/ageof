import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/sim/GameEngine';
import { advanceMomentum, braced, charging } from '../src/sim/Momentum';
import {
  getUnitAbilityDef,
  getVeterancyInfo,
  getVeterancyRank,
  getVisualArmorTier,
  getVisualWeaponTier,
  isAbilityActive,
  isInspired,
  isStunned,
  resolveDirectionalCombat,
} from '../src/sim/Tactics';
import { SIM_DT, type MatchConfig } from '../src/core/types';

const config: MatchConfig = {
  seed: 311,
  mapType: 'arabia',
  mapSize: 'tiny',
  victoryMode: 'standard',
  startingResources: 'high',
  maxPop: 200,
  playerCiv: 'britons',
  playerColor: 0,
  aiCiv: 'saracens',
  aiColor: 1,
  aiDifficulty: 'moderate',
};

describe('character combat tactics, abilities, and veterancy', () => {
  it('rewards rear/flank attacks (+20%) and deflects frontal pierce hits on shielded warriors', () => {
    const e = new GameEngine(config);
    const champ = e.spawnUnit(0, 'champion', 20, 20)!;
    champ.facing = 0; // facing +x

    // Rear attack from -x (behind defender)
    const flank = resolveDirectionalCombat(18, 20, champ, 10, 'melee', e.tick);
    expect(flank).toEqual({ damage: 12, kind: 'flank' });

    // Frontal pierce arrow from +x
    const frontalArrow = resolveDirectionalCombat(24, 20, champ, 6, 'pierce', e.tick);
    expect(frontalArrow).toEqual({ damage: 5, kind: 'shield_block' });

    // Shield Wall active absorbs heavy frontal strikes (-3)
    expect(e.issueCommand({ type: 'use_ability', playerId: 0, unitIds: [champ.id] })).toBe(true);
    expect(isAbilityActive(champ, e.tick, 'shield_wall')).toBe(true);
    const blocked = resolveDirectionalCombat(21, 20, champ, 10, 'melee', e.tick);
    expect(blocked).toEqual({ damage: 7, kind: 'shield_block' });
  });

  it('activates archetype tactical abilities via use_ability and persists them across serialization', () => {
    const e = new GameEngine(config);
    const pike = e.spawnUnit(0, 'halberdier', 15, 15)!;
    const archer = e.spawnUnit(0, 'longbowman', 16, 15)!;
    const knight = e.spawnUnit(0, 'knight', 17, 15)!;
    const monk = e.spawnUnit(0, 'monk', 15, 16)!;
    const v = e.spawnUnit(0, 'villager', 14, 15)!;

    expect(getUnitAbilityDef('halberdier')?.kind).toBe('brace_wall');
    expect(getUnitAbilityDef('longbowman')?.kind).toBe('volley_fire');
    expect(getUnitAbilityDef('knight')?.kind).toBe('spur_charge');
    expect(getUnitAbilityDef('monk')?.kind).toBe('fervor');
    expect(getUnitAbilityDef('villager')?.kind).toBe('hustle');

    expect(
      e.issueCommand({
        type: 'use_ability',
        playerId: 0,
        unitIds: [pike.id, archer.id, knight.id, monk.id, v.id],
      })
    ).toBe(true);

    // Pike Wall instantly sets Stand Ground & braced state
    expect(pike.stance).toBe('stand_ground');
    expect(braced(pike)).toBe(true);
    expect(isAbilityActive(archer, e.tick, 'volley_fire')).toBe(true);
    expect(isAbilityActive(knight, e.tick, 'spur_charge')).toBe(true);
    expect(isAbilityActive(v, e.tick, 'hustle')).toBe(true);
    // Monk Battle Chant inspires nearby allied units
    expect(isInspired(pike, e.tick)).toBe(true);
    expect(isInspired(archer, e.tick)).toBe(true);

    // Round-trip save/load preserves ability & inspiration state
    const restored = GameEngine.deserialize(e.serialize());
    expect(isAbilityActive(restored.units.get(archer.id)!, restored.tick, 'volley_fire')).toBe(true);
    expect(isInspired(restored.units.get(pike.id)!, restored.tick)).toBe(true);

    // Cannot re-trigger while on cooldown
    expect(e.issueCommand({ type: 'use_ability', playerId: 0, unitIds: [archer.id] })).toBe(false);
  });

  it('accelerates cavalry lance charge buildup 2x during Spur Charge', () => {
    const e = new GameEngine(config);
    const rider = e.spawnUnit(0, 'knight', 10, 10)!;
    rider.order = { type: 'attack_unit', targetEntityId: 999 };
    rider.vx = 1.5;
    rider.vy = 0;
    rider.attackCooldown = 0;

    expect(e.issueCommand({ type: 'use_ability', playerId: 0, unitIds: [rider.id] })).toBe(true);
    for (let i = 0; i < 16; i++) {
      rider.prevX = rider.x;
      rider.x += rider.vx * SIM_DT;
      advanceMomentum(rider, SIM_DT, e.tick);
    }
    // 16 ticks * 0.075 * 2.0 = 2.4 >= 2.25 CHARGE_LENGTH (half the normal distance!)
    expect(charging(rider)).toBe(true);
  });

  it('staggers charging cavalry impaled on braced pikes and executes Sweeping Cleave splash', () => {
    const e = new GameEngine(config);
    let x = 6;
    const y = 10;
    for (; x < e.mapWidth - 12; x++) {
      if (Array.from({ length: 8 }, (_, j) => e.isTilePassable(x + j, y)).every(Boolean)) break;
    }

    // Braced pike staggers charging knight
    const knight = e.spawnUnit(0, 'knight', x + 0.5, y + 0.5)!;
    const pike = e.spawnUnit(1, 'pikeman', x + 5.5, y + 0.5)!;
    pike.stance = 'stand_ground';
    pike.facing = Math.PI;
    e.issueCommand({ type: 'attack', playerId: 0, unitIds: [knight.id], targetId: pike.id });
    for (let i = 0; i < 90 && !isStunned(knight, e.tick); i++) e.step();
    expect(isStunned(knight, e.tick)).toBe(true);

    // Sweeping Cleave hits adjacent frontal enemies
    const ths = e.spawnUnit(0, 'two_handed_swordsman', x + 1, y + 3)!;
    const foe1 = e.spawnUnit(1, 'militia', x + 1.6, y + 3)!;
    const foe2 = e.spawnUnit(1, 'militia', x + 1.55, y + 3.55)!;
    foe1.stance = 'no_attack';
    foe2.stance = 'no_attack';
    ths.facing = 0;
    e.issueCommand({ type: 'use_ability', playerId: 0, unitIds: [ths.id] });
    e.issueCommand({ type: 'attack', playerId: 0, unitIds: [ths.id], targetId: foe1.id });
    for (let i = 0; i < 20 && foe2.hp === foe2.maxHp; i++) e.step();
    expect(foe1.hp).toBeLessThan(foe1.maxHp);
    expect(foe2.hp).toBeLessThan(foe2.maxHp);
  });

  it('tracks kills and promotes veterans with maxHp boost and Blacksmith visual tiers', () => {
    expect(getVeterancyRank(0)).toBe(0);
    expect(getVeterancyRank(2)).toBe(1);
    expect(getVeterancyRank(5)).toBe(2);
    expect(getVeterancyRank(10)).toBe(3);
    expect(getVeterancyInfo(10)).toMatchObject({ rank: 3, label: 'Heroic', attackBonus: 2, armorBonus: 1 });

    const e = new GameEngine(config);
    const champ = e.spawnUnit(0, 'champion', 20, 20)!;
    const startMaxHp = champ.maxHp;
    champ.kills = 1; // 1 kill away from Veteran rank 1

    const weakFoe = e.spawnUnit(1, 'villager', 20.5, 20)!;
    weakFoe.hp = 1;
    weakFoe.stance = 'no_attack';

    e.issueCommand({ type: 'attack', playerId: 0, unitIds: [champ.id], targetId: weakFoe.id });
    for (let i = 0; i < 15 && e.units.has(weakFoe.id); i++) e.step();

    expect(champ.kills).toBe(2);
    expect(champ.maxHp).toBeGreaterThan(startMaxHp);
    expect(e.effects.some((ef) => ef.type === 'veteran_up')).toBe(true);

    // Blacksmith visual tiers reflect researched upgrades
    const p0 = e.players[0];
    expect(getVisualArmorTier(p0, 'champion')).toBe(0);
    p0.researchedTechs.push('plate_mail_armor', 'blast_furnace');
    expect(getVisualArmorTier(p0, 'champion')).toBe(3);
    expect(getVisualWeaponTier(p0, 'champion')).toBe(3);
  });
});
