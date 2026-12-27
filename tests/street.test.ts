import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { nearestGround, WalkCamera, walkStep } from '../src/inside/Walk';
import { TOWN_SKINS } from '../src/town/Town';

describe('first-person controls', () => {
  const step = (keys: string[], yaw = 0) => walkStep(0, 0, yaw, new Set(keys), 2, () => true);

  it('uses camera-relative movement and normalizes diagonals', () => {
    expect(step(['KeyW'], Math.PI / 2)[1]).toBeCloseTo(2);
    expect(step(['KeyD'], Math.PI / 2)[0]).toBeCloseTo(2);
    expect(step(['KeyA'])[1]).toBeCloseTo(2);
    expect(Math.hypot(...step(['KeyS', 'KeyD']))).toBeCloseTo(2);
    expect(step(['KeyA', 'KeyD'])).toEqual([0, 0]);
  });

  it('slides along a narrow obstacle even on a long frame', () => {
    const [x, y] = walkStep(0, 0, 0, new Set(['KeyW', 'KeyA']), 3, x => x < .5 || x > .6);
    expect(x).toBeLessThan(.5);
    expect(x).toBeGreaterThan(.46);
    expect(y).toBeCloseTo(3 / Math.SQRT2);
  });

  it('preserves open starting points and searches outside obstructed ones', () => {
    const free = (x: number) => x > 5;
    expect(nearestGround(6, 3, free)).toEqual([6, 3]);
    expect(nearestGround(2, 3, free)?.[0]).toBeGreaterThan(5);
    expect(nearestGround(2, 3, () => false)).toBeNull();
  });

  it('limits vertical look and resets the view on reentry', () => {
    const cam = new WalkCamera();
    cam.start(2, 1, 0);
    cam.look(125, 5000);
    expect(cam.yaw).toBeCloseTo(-.5);
    expect(cam.pitch).toBeLessThan(Math.PI / 2);
    expect(cam.lens().at[2]).toBeLessThan(1.64);
    cam.move(3, 2, .05);
    cam.start(3, 1, Math.PI);
    expect(cam.lens().eye).toEqual([3, 1, 1.64]);
    expect(cam.lens().at[0]).toBeLessThan(3);
  });
});

describe('street geometry export', () => {
  const data = gunzipSync(readFileSync('public/assets/inside/street/town.bin.gz'));
  const n = new DataView(data.buffer, data.byteOffset).getUint32(0, true);
  const { models, instances, guests, footprints, parts } = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + n)));
  const mask = data.subarray(4 + n, 4 + n + 3000 * 3000 / 8);

  it('covers every building and shared prop with valid triangles', () => {
    for (const key of Object.keys(TOWN_SKINS)) {
      if (key === 'duvar' || key === 'kapi') continue;
      expect(models[key] ?? parts[key], key).toBeDefined();
      for (const [prop] of parts[key] ?? []) expect(models[prop], prop).toBeDefined();
      expect(footprints[key], key).toHaveLength(2);
    }
    for (const key of ['dvr_nx', 'dvr_ny', 'dvr_px', 'dvr_py', 'dvr_post', 'kapi_x0', 'kapi_x1', 'kapi_y0', 'kapi_y1']) {
      expect(models[key], key).toBeDefined();
    }
    for (const [key] of instances) expect(models[key], key).toBeDefined();
    let next = 0;
    for (const key of Object.keys(models)) {
      const [first, count] = models[key];
      expect(first).toBe(next);
      expect(count).toBeGreaterThan(0);
      expect(count % 3).toBe(0);
      next += count;
    }
    expect(data.length).toBe(4 + n + mask.length + 20 * next);
  });

  it('keeps the square entrance walkable and includes chairs and stall attendants', () => {
    const blocked = (x: number, y: number) => {
      const cell = Math.floor((150 - y) * 10) * 3000 + Math.floor((150 + x) * 10);
      return Boolean(mask[cell >> 3] & (128 >> (cell & 7)));
    };
    expect(blocked(1.6, -9)).toBe(false);
    const bench = instances.find(([key]: string[]) => key.startsWith('bench_'));
    expect(blocked(bench[1], bench[2])).toBe(true);
    const seats = Object.values(guests).flat() as [number, number, number, string, boolean][];
    expect(seats.some(([, , , , sits]) => sits)).toBe(true);
    expect(seats.some(([, , , , sits]) => !sits)).toBe(true);
  });
});
