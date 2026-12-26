// Turns the clock and the weather into light: one set of numbers shared by
// the ground, the water, the grass, the shadows and the final picture.
import { UniformGroup } from 'pixi.js';
import type { MatchConfig } from '../core/types';
import { SIM_TICKS_PER_SECOND } from '../core/types';
import { hourAt, nightAt, sunHeightAt, weatherAt, type Weather } from '../sim/DayCycle';
import { SUN_BEARING } from './HeightField';

export type RGB = [number, number, number];

// hour, light over the whole scene, what still water mirrors
const HOURS: ReadonlyArray<readonly [number, RGB, RGB]> = [
  [0, [0.37, 0.47, 0.76], [0.1, 0.16, 0.29]],
  [4.4, [0.38, 0.47, 0.75], [0.12, 0.18, 0.31]],
  [5.7, [0.66, 0.6, 0.77], [0.5, 0.42, 0.52]],
  [6.7, [1.0, 0.83, 0.74], [0.93, 0.68, 0.55]],
  [8.4, [1.07, 0.985, 0.89], [0.72, 0.8, 0.86]],
  [12, [1.07, 1.04, 0.985], [0.6, 0.76, 0.87]],
  [15.8, [1.08, 1.0, 0.88], [0.68, 0.77, 0.82]],
  [17.7, [1.13, 0.9, 0.67], [0.97, 0.72, 0.46]],
  [19.1, [0.93, 0.68, 0.62], [0.86, 0.47, 0.4]],
  [20.3, [0.52, 0.51, 0.74], [0.3, 0.27, 0.44]],
  [21.6, [0.37, 0.47, 0.76], [0.12, 0.17, 0.31]],
  [24, [0.37, 0.47, 0.76], [0.1, 0.16, 0.29]],
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Sky {
  hour = 9;
  night = 0;
  golden = 0;
  sunTan = 1;
  /** Length of a shadow per unit of height. */
  shadowLength = 0.8;
  /** Multiplier over the finished scene before any lamps. */
  ambient: RGB = [1, 1, 1];
  mistColor: RGB = [0.7, 0.75, 0.8];
  shadowInk: [number, number, number, number] = [0.05, 0.06, 0.12, 0.45];
  weather: Weather = { rain: 0, wet: 0, cloud: 0.2, wind: 0.3, mist: 0 };
  /** Lightning, 0..1 */
  flash = 0;
  private bolt = 0;
  /** Set for one frame when lightning strikes, so thunder can follow. */
  struck = false;

  /** The town's shadows are painted for one height of the sun. */
  town = false;

  readonly uniforms = new UniformGroup({
    uTime: { value: 0, type: 'f32' },
    uSun: { value: new Float32Array([-0.7, -0.12, 0.7]), type: 'vec3<f32>' },
    uSunTan: { value: 1, type: 'f32' },
    uSunColor: { value: new Float32Array([0.6, 0.56, 0.46]), type: 'vec3<f32>' },
    uSkyColor: { value: new Float32Array([0.4, 0.44, 0.54]), type: 'vec3<f32>' },
    uReflect: { value: new Float32Array([0.6, 0.75, 0.85]), type: 'vec3<f32>' },
    uWet: { value: 0, type: 'f32' },
    uRain: { value: 0, type: 'f32' },
    uWind: { value: 0.3, type: 'f32' },
    uClose: { value: 0, type: 'f32' },
    uBrook: { value: 0, type: 'f32' },
    uLandScale: { value: new Float32Array(4), type: 'vec4<f32>' },
  });

  update(config: MatchConfig, tick: number, dt: number, weatherOn: boolean, zoom: number): void {
    const hour = (this.hour = hourAt(tick, config.daylight ?? 'cycle'));
    const dry = weatherAt(config.seed, 0);
    const w = (this.weather = weatherOn ? weatherAt(config.seed, tick) : { ...dry, rain: 0, wet: 0, mist: 0 });
    const height = sunHeightAt(hour);
    this.uniforms.uniforms.uBrook = this.town ? 1 : 0;
    this.night = nightAt(hour);
    this.golden = clamp01(1 - Math.abs(hour - 17.9) / 1.7) + clamp01(1 - Math.abs(hour - 6.9) / 1.3);
    this.golden *= 1 - Math.min(1, w.cloud * 0.9);
    this.sunTan = this.town ? 0.9 : 0.36 + 0.98 * height;
    this.shadowLength = Math.min(1.9, 0.98 / this.sunTan);

    let k = 0;
    while (k < HOURS.length - 2 && hour >= HOURS[k + 1][0]) k++;
    const f = (hour - HOURS[k][0]) / (HOURS[k + 1][0] - HOURS[k][0]);
    const grey = clamp01(w.cloud * 0.35 + w.rain * 0.75);
    let light = mix3(HOURS[k][1], HOURS[k + 1][1], f);
    const flat = (light[0] + light[1] + light[2]) / 3;
    light = mix3(light, [flat * 0.86, flat * 0.93, flat * 1.02], grey * 0.8);
    const dim = 1 - 0.2 * w.rain;
    this.ambient = [light[0] * dim, light[1] * dim, light[2] * dim];
    const mirror = mix3(HOURS[k][2], HOURS[k + 1][2], f);

    // How much of the light comes straight from the sun or moon.
    const direct = mix(mix(0.6, 0.38, this.night), 0.17, grey);
    const cool: RGB = [1 - direct * 1.07, 1 - direct, 1 - direct * 0.86];
    // The composite multiplies by the ambient color, so mirror it back out.
    const u = this.uniforms.uniforms;
    u.uTime = (u.uTime + dt * (0.8 + 0.5 * w.wind)) % 4096;
    const n = 1 / Math.hypot(1, this.sunTan);
    u.uSun[0] = -SUN_BEARING[0] * n;
    u.uSun[1] = -SUN_BEARING[1] * n;
    u.uSun[2] = this.sunTan * n;
    u.uSunTan = this.sunTan;
    for (let i = 0; i < 3; i++) {
      u.uSkyColor[i] = cool[i];
      u.uSunColor[i] = 1 - cool[i];
      u.uReflect[i] = mirror[i] / Math.max(0.3, this.ambient[i]) * (1 - 0.25 * grey);
    }
    u.uWet = w.wet;
    u.uRain = w.rain;
    u.uWind = w.wind;
    u.uClose = clamp01((zoom - 0.9) / 1.5);
    this.shadowInk = [0.035 + 0.02 * this.night, 0.045, 0.1, mix(0.56, 0.36, this.night) * (1 - 0.68 * grey)];
    this.mistColor = [0.66 + 0.14 * this.golden, 0.7, 0.75 - 0.08 * this.golden];

    this.struck = false;
    if (dt > 0 && w.rain > 0.72 && Math.random() < dt * 0.055) {
      this.bolt = 1;
      this.struck = true;
    }
    this.bolt = Math.max(0, this.bolt - dt * 2.4);
    this.flash = this.bolt > 0 ? this.bolt * (0.45 + 0.55 * Math.abs(Math.sin(this.bolt * 17))) : 0;
  }

  /** Clock used by the animated shaders, in seconds. */
  get time(): number { return this.uniforms.uniforms.uTime as number; }
}

export const SKY_TICKS = SIM_TICKS_PER_SECOND;
