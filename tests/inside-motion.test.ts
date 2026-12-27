import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { workerPerson } from '../src/inside/Folk';
import { Actor } from '../src/inside/Live';
import { advanceGait, sit, walk, type Moment } from '../src/inside/Motions';
import { Wardrobe, type BodyKind } from '../src/inside/People';
import { B, P, Skeleton, readRest } from '../src/inside/Skeleton';

// Test the actual joint proportions without needing a graphics context.
function loadRigs() {
  const data = gunzipSync(readFileSync('public/assets/inside/people.bin.gz'));
  const n = new DataView(data.buffer, data.byteOffset).getUint32(0, true);
  const { rest } = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + n)));
  const wardrobe = new Wardrobe();
  for (const kind of ['man', 'woman', 'child'] as BodyKind[]) wardrobe.rest[kind] = readRest(rest[kind]);
  return wardrobe;
}

const rigs = loadRigs();

describe('close-up movement', () => {
  it.each(['man', 'woman', 'child'] as const)('plants the %s rig on the floor at walking and running speeds', (kind) => {
    const rest = rigs.rest[kind], size = kind === 'child' ? 0.85 : 1.04;
    const rig = new Skeleton(rest, size), pose = new Float32Array(P.SIZE);
    for (const speed of [0.9, 1.2, 2.3, 3.8]) {
      const m: Moment = { rest, size, t: 0, speed, seed: 5 };
      const { stance, stride } = advanceGait(m, 0, 0);
      const sample = (phase: number) => {
        const x = phase * stride * size;
        m.gait = advanceGait(m, 0, x);
        walk(pose, m);
        rig.solve(pose, [x, 0, 0], 0);
        return rig.world(B.FOO_L, [x, 0, 0], 0);
      };
      const start = sample(stance * 0.16), end = sample(stance * 0.60);
      expect(start[2]).toBeCloseTo(rest.ankle * size, 5);
      expect(end[2]).toBeCloseTo(start[2], 5);
      expect(end[0]).toBeCloseTo(start[0], 5);
      // The heel rises while the toe is still grounded, then the shoe clears the floor.
      const off = sample(stance);
      expect(off[2]).toBeGreaterThan(end[2]);
      expect(rig.at[B.TOE_L][2]).toBeCloseTo(rest.joints[B.TOE_L][2], 4);
      expect(sample((1 + stance) / 2)[2]).toBeGreaterThan(start[2] + 0.02);
      expect(rig.rows.every(Number.isFinite)).toBe(true);
    }
  });

  it('advances the stride by distance even after a sudden change in pace', () => {
    const actor = new Actor(workerPerson(42), rigs, false);
    actor.set('walk', { speed: 1.2 });
    actor.act(0, 0.001);
    expect(actor.pose[P.FOOT_L + 2]).toBeGreaterThan(0.06);
    const phase = actor.ret;
    actor.set('walk', { speed: 3.4 });
    actor.act(0.03, 0.03);
    expect(actor.ret).toBe(phase);
    actor.x += 0.1;
    actor.act(0.06, 0.03);
    const advance = (actor.ret - phase + 1) % 1;
    expect(advance).toBeGreaterThan(0.03);
    expect(advance).toBeLessThan(0.10);
  });

  it('lets adults reach the floor while a small child’s feet dangle on the same seat', () => {
    for (const kind of ['man', 'woman', 'child'] as const) {
      const rest = rigs.rest[kind], size = kind === 'child' ? 0.85 : 1;
      const rig = new Skeleton(rest, size), pose = new Float32Array(P.SIZE);
      sit(pose, { rest, size, t: 1, seed: 5, seat: 0.468 });
      rig.solve(pose, [0, 0, 0], 0);
      const gap = rig.at[B.FOO_R][2] - rest.ankle;
      if (kind === 'child') expect(gap).toBeGreaterThan(0.1);
      else expect(gap).toBeCloseTo(0, 5);
    }
  });
});
