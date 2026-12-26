import { describe, expect, it } from 'vitest';
import type { ActorPose } from '../src/render/ActorPose';
import { cavalry } from '../src/render/CavalryModel';
import { figure } from '../src/render/Figure';
import { Model } from '../src/render/Model';
import { HERO, HERO_FOOT } from '../src/sim/GameData';

const hero: ActorPose = {
  type: HERO_FOOT, state: 'idle', facing: Math.PI / 4, team: 0x2359ab,
  phase: 0, variant: 0, job: null, cargo: null,
};

function draw(model: Model, pose: ActorPose) {
  if (pose.type === HERO) cavalry(model, pose);
  else figure(model, pose);
}

describe('Poyraz Alp artwork', () => {
  it('keeps the ivory jacket and crimson sash visible from both sides on a blue team', () => {
    for (const type of [HERO_FOOT, HERO]) {
      for (const facing of [Math.PI / 4, Math.PI * 1.25]) {
        const model = new Model(280, 248, 188, 2, facing);
        draw(model, { ...hero, facing, type });
        const rgba = model.finish();
        let red = 0, ivory = 0;
        for (let i = 0; i < rgba.length; i += 4) {
          if (rgba[i + 3] < 200) continue;
          const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
          if (r > 90 && r > g * 3 && r > b * 2) red++;
          if (Math.min(r, g, b) > 140 && r - b < 45) ivory++;
        }
        expect(red).toBeGreaterThan(15);
        expect(ivory).toBeGreaterThan(80);
      }
    }
  });

  it('resets the portrait camera before reusing a model for another unit', () => {
    const args = [190, 178, 143, 2, hero.facing] as const;
    const model = new Model(...args);
    model.setElevation(0.1);
    draw(model, hero);
    model.finish();
    model.reset(...args);
    const other = { ...hero, type: 'champion' as const };
    const fresh = new Model(...args);
    draw(model, other);
    draw(fresh, other);
    model.finish();
    fresh.finish();
    expect(model.pixels.every((v, i) => v === fresh.pixels[i])).toBe(true);
  });
});
