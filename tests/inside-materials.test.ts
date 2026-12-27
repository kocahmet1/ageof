import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { animateGuest, guest } from '../src/inside/Guests';
import { Wardrobe, type BodyKind } from '../src/inside/People';
import { nearShadowMatrix } from '../src/inside/Shadows';
import { readRest } from '../src/inside/Skeleton';
import { computeTownAtmosphere, type Town3DHeader, type TownStage } from '../src/inside/TownStage';
import type { Stage } from '../src/inside/Stage';
import { CityLive } from '../src/inside/CityLive';
import { CityCollider, decodeNavBitmap } from '../src/inside/cityMath';
import { GameEngine } from '../src/sim/GameEngine';
import { norm } from '../src/inside/math';

function metadata(name: string) {
  const bin = gunzipSync(readFileSync('public/assets/inside/' + name + '.bin.gz'));
  const size = new DataView(bin.buffer, bin.byteOffset).getUint32(0, true);
  return JSON.parse(new TextDecoder().decode(bin.subarray(4, 4 + size)));
}

function wardrobe() {
  const actors = new Wardrobe();
  const { rest } = metadata('people');
  for (const k of ['man','woman','child'] as BodyKind[]) actors.rest[k] = readRest(rest[k]);
  return actors;
}

describe('street-level graphics', () => {
  it('ships both material arrays in matching, independently mipmapped layers', () => {
    // These files are packed by sharp as opaque VP8 WebPs. The arrays must have
    // one contiguous square per layer for a single texImage3D upload.
    function dimensions(name: string) {
      const b = readFileSync('public/assets/inside/materials/' + name + '.webp');
      const header = new DataView(b.buffer, b.byteOffset);
      expect(new TextDecoder().decode(b.subarray(8, 16))).toBe('WEBPVP8 ');
      expect(header.getUint32(4, true) + 8).toBe(b.byteLength);
      return [header.getUint16(26, true) & 16383, header.getUint16(28, true) & 16383];
    }
    for (const name of ['albedo', 'normal']) expect(dimensions(name)).toEqual([768, 768 * 8]);
    for (const name of ['day', 'dusk']) expect(dimensions(name)).toEqual([2048, 512]);
    expect(dimensions('skin')).toEqual([1024, 1024]);
    expect(dimensions('cloth')).toEqual([512, 512]);
  });

  it('keeps the near shadow projection aligned to whole texels for arbitrary sun angles', () => {
    for (const dir of [[1,-2,.25],[.5,.4,.8],[0,0,1]] as const) {
      const m = nearShadowMatrix([29.31, -12.7, 1.6], [30, -12, 1.4], norm([...dir]), 1536);
      for (let i = 0; i < 2; i++) {
        const projected = m[i+12]*768;
        expect(projected).toBeCloseTo(Math.round(projected), 3);
        expect(Math.abs(m[i]*29.31 - m[i+4]*12.7 + m[i+8]*1.6 + m[i+12])).toBeLessThan(.5);
      }
    }
  });

  it('renders patrons for actual tea tables and market stalls without adding simulation units', () => {
    const town: Town3DHeader = metadata('town3d');
    const actors = wardrobe();
    const poses = new Set<string>();
    for (const [name, guests] of Object.entries(town.guests)) {
      expect(town.libs[name].count).toBeGreaterThan(0);
      for (const [i, place] of guests.entries()) {
        const a = guest(actors, name + i, i, place, .43);
        animateGuest(a, 2, [0, 2, 1.64], 3, .04);
        expect(a.body.pos.slice(0,2)).toEqual(place.slice(0,2));
        expect(a.body.skeleton.rows.every(Number.isFinite)).toBe(true);
        expect(a.motion).toBe(name.startsWith('tea_') ? 'sit' : 'talkStand');
        poses.add(a.motion);
      }
    }
    expect(poses).toEqual(new Set(['sit', 'talkStand']));
  });

  it('keeps the player rig, defense order and recovery in sync when switching views', () => {
    const engine = new GameEngine({
      seed: 2026, mapType: 'arabia', mapSize: 'small', victoryMode: 'standard',
      startingResources: '10k', startingAge: 3, postImperial: true, preset: 'free_build',
      peaceful: false, maxPop: 200, playerCiv: 'turkiye', playerColor: 1,
      aiCiv: 'britons', aiColor: 0, aiDifficulty: 'standard', hero: false, tokatci: false,
    });
    const header: Town3DHeader = metadata('town3d');
    const collider = new CityCollider(decodeNavBitmap(header.nav), header.stream);
    // Collect the real draw lists without requiring a browser in Vitest.
    const combat = {
      items: [], vfx: [],
      clearFrame() { this.items.length = this.vfx.length = 0; },
    };
    const town = { header, collider, combat } as unknown as TownStage;
    const stage = { people: [] } as unknown as Stage;
    const worker = [...engine.units.values()].find(u => u.ownerId === engine.humanPlayerId && u.type === 'villager')!;
    const enemy = [...engine.units.values()].find(u => u.ownerId === 1 && u.type === 'villager')!;
    const city = new CityLive(town, stage, wardrobe(), engine, engine.config.townOrigin!, 1.6, 9, 0, worker.id);
    const light = computeTownAtmosphere(11, 0);
    city.drive(1, 0, false, .05);
    expect(city.workerTile()).toEqual([worker.x, worker.y]);
    enemy.x = worker.x + 1;
    enemy.y = worker.y;
    city.update(1, .05, light, true);
    expect(stage.people).not.toContain(city.me.body);
    expect(city.selfDefend(enemy.id)).toBe(true);
    expect(worker.order).toMatchObject({ type: 'attack_unit', targetEntityId: enemy.id });
    city.update(1.05, .05, light, false);
    expect(stage.people).toContain(city.me.body);
    expect(city.me.motion).toBe('toolSwing');
    expect(combat.items.length).toBeGreaterThan(0);
    worker.hp = 0;
    city.drive(0, 0, false, .05);
    city.update(1.1, .05, light, true);
    expect(city.myDead).toBe(true);
    expect(city.me.motion).toBe('dieFall');
    expect(stage.people).toContain(city.me.body);
    expect(city.switchToNearestAliveVillager()).toBe(true);
    expect(city.unitId).not.toBe(worker.id);
    expect(city.myDead).toBe(false);
  });
});
