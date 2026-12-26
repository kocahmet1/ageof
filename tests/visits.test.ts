import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { MatchConfig } from '../src/core/types';
import { GameEngine } from '../src/sim/GameEngine';
import { placesOf, type PlaceKind, type TownPlace } from '../src/town/Places';
import { doings, type Moment2 } from '../src/inside/Scenes';
import { lifeHour, stay } from '../src/inside/Clock';
import { familyOf, workerPerson } from '../src/inside/Folk';
import type { PlaceData } from '../src/inside/Place';

const config: MatchConfig = {
  seed: 2026, mapType: 'arabia', mapSize: 'small', victoryMode: 'standard', startingResources: '10k', startingAge: 3, postImperial: true, preset: 'free_build',
  peaceful: true, maxPop: 200, playerCiv: 'turkiye', playerColor: 1, aiCiv: 'britons', aiColor: 0, aiDifficulty: 'standard', hero: false, tokatci: false,
};
const KINDS: PlaceKind[] = ['ev', 'kahve', 'kafe', 'bakkal', 'firin', 'manav', 'bahce', 'pazar', 'saha', 'halisaha'];
const all = (e: GameEngine): TownPlace[] => [...e.buildings.values()].filter((b) => b.ownerId === 0).flatMap((b) => placesOf(b));
const worker = (e: GameEngine, n = 0) => [...e.units.values()].filter((u) => u.ownerId === 0 && u.type === 'villager')[n];
const run = (e: GameEngine, secs: number, until = () => false) => { for (let i = 0; i < secs * 20 && !until(); i++) e.step(); };
const send = (e: GameEngine, unitId: number, place: string, hurry = false) => e.issueCommand({ type: 'visit', playerId: 0, unitId, place, hurry });

function room(file: string): PlaceData {
  const b = gunzipSync(readFileSync(`public/assets/inside/${file}.bin.gz`)), n = new DataView(b.buffer, b.byteOffset).getUint32(0, true);
  return JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))) as PlaceData;
}

describe('going into the places of the town', () => {
  it('has every kind of place from the start', () => {
    const kinds = new Set(all(new GameEngine(config)).map((p) => p.kind));
    for (const k of KINDS) expect(kinds.has(k)).toBe(true);
  });

  it('walks to the door, goes in, and comes out in front of it', () => {
    const e = new GameEngine(config), u = worker(e);
    for (const kind of KINDS) {
      const p = all(e).filter((q) => q.kind === kind).sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
      expect(send(e, u.id, p.id)).toBe(true);
      run(e, 150, () => Boolean(u.visit?.inside));
      expect(`${kind} ${u.visit?.place} ${u.visit?.inside}`).toBe(`${kind} ${p.id} true`);
      expect(u.garrisonedInId).toBe(p.indoors ? p.buildingId : null);
      expect(e.issueCommand({ type: 'leave_place', playerId: 0, unitId: u.id })).toBe(true);
      expect(u.visit).toBeUndefined();
      expect(u.garrisonedInId).toBeNull();
      expect(Math.hypot(u.x - p.x, u.y - p.y)).toBeLessThan(4);
      expect(e.buildings.get(p.buildingId)!.garrisonedUnitIds.includes(u.id)).toBe(false);
    }
  });

  it('goes home to the same family every time, and not everybody to one house', () => {
    const e = new GameEngine(config), a = worker(e, 0), b = worker(e, 1);
    send(e, a.id, 'home', true); send(e, b.id, 'home', true);
    const first = a.visit!.place;
    expect(a.homeId === b.homeId).toBe(false);
    e.issueCommand({ type: 'leave_place', playerId: 0, unitId: a.id });
    run(e, 5);
    send(e, a.id, 'home', true);
    expect(a.visit!.place).toBe(first);
    const f = familyOf(`${config.seed}/${a.homeId}/${a.id}`), g = familyOf(`${config.seed}/${a.homeId}/${a.id}`);
    expect(f.wife.name).toBe(g.wife.name);
    expect(f.children.length).toBeGreaterThan(0);
    expect(workerPerson(a.id).name).toBe(workerPerson(a.id).name);
  });

  it('forgets the visit when he gets another order on the way', () => {
    const e = new GameEngine(config), u = worker(e), p = all(e).find((q) => q.kind === 'pazar')!;
    send(e, u.id, p.id);
    run(e, 0.5);
    e.issueCommand({ type: 'move', playerId: 0, unitIds: [u.id], x: u.x + 2, y: u.y });
    run(e, 1);
    expect(u.visit).toBeUndefined();
  });

  it('survives saving, and the loss of the building', () => {
    const e = new GameEngine(config), u = worker(e), p = all(e).find((q) => q.kind === 'kahve')!;
    send(e, u.id, p.id, true);
    const again = GameEngine.deserialize(e.serialize()), v = again.units.get(u.id)!;
    expect(v.visit).toEqual({ place: p.id, inside: true, since: u.visit!.since });
    expect(v.garrisonedInId).toBe(p.buildingId);
    again.removeBuilding(p.buildingId, true);
    run(again, 1);
    expect(again.buildings.has(p.buildingId)).toBe(false);
    expect(again.units.get(u.id)?.garrisonedInId ?? null).toBeNull();
    expect(again.units.get(u.id)?.visit).toBeUndefined();
  });

  it('refuses soldiers, strangers and places that do not exist', () => {
    const e = new GameEngine(config), u = worker(e), soldier = [...e.units.values()].find((q) => q.ownerId === 0 && q.type !== 'villager')!, p = all(e).find((q) => q.kind === 'kafe')!;
    expect(send(e, soldier.id, p.id)).toBe(false);
    expect(send(e, u.id, '999999:kafe')).toBe(false);
    expect(e.issueCommand({ type: 'visit', playerId: 1, unitId: u.id, place: p.id })).toBe(false);
  });
});

describe('life inside', () => {
  const files: Array<[PlaceKind, string]> = [['ev', 'ev_apta'], ['ev', 'ev_aptb'], ['ev', 'ev_konaka'], ['ev', 'ev_konakb'], ...KINDS.slice(1).map((k): [PlaceKind, string] => [k, k])];
  const moment = (d: PlaceData, kind: PlaceKind, t: number, seed = 5): Moment2 => ({ d, kind, key: `${700 + seed}:${kind}`, seed, t, hour: (q) => lifeHour(q * 20, 'cycle'), family: kind === 'ev' ? `${seed}/7/1` : undefined, taken: new Set() });

  it('puts everybody on a seat or a spot that is there, one person on each, all through the day', () => {
    for (const [kind, file] of files) {
      const d = room(file), spots = new Set([...d.seats.map((s) => s.id), ...d.stands.map((s) => s.id)]);
      for (let t = 0; t < 2300; t += 13) {
        const list = doings(moment(d, kind, t));
        for (const w of list) expect(spots.has(w.spot), `${file} ${w.spot}`).toBe(true);
        expect(new Set(list.map((w) => w.spot)).size).toBe(list.length);
        expect(new Set(list.map((w) => w.who.key)).size, `${file} at ${t}: somebody twice`).toBe(list.length);
      }
    }
  });

  it('is never the same scene again, yet the same whenever one looks at the same moment', () => {
    const show = (m: Moment2) => doings(m).map((w) => `${w.who.key}@${w.spot}:${w.act}`).sort().join();
    for (const [kind, file] of files) {
      const d = room(file), seen = new Set<string>();
      for (let t = 60; t < 440; t += 90) seen.add(show(moment(d, kind, t)));
      expect(seen.size, file).toBeGreaterThanOrEqual(4);
      expect(show(moment(d, kind, 333))).toBe(show(moment(d, kind, 333)));
    }
  });

  it('keeps stays in order without overlap', () => {
    let last = -Infinity;
    for (let t = 0; t < 9000; t += 7) { const s = stay(t, 200, 0.8, 3, 4); if (!s) continue; expect(s.start).toBeLessThanOrEqual(t); expect(s.end).toBeGreaterThan(t); if (s.start !== last) { expect(s.start).toBeGreaterThan(last); last = s.start; } }
  });
});
