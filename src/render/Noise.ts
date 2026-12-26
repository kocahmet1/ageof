import { BufferImageSource } from 'pixi.js';
import { hash } from './GroundMaterial';

const SIDE = 256;
const at = (x: number, y: number) => (x & 255) + ((y & 255) << 8);
const ease = (t: number) => t * t * (3 - 2 * t);

/** One seamless texture feeds water, wind, mist, puddles and close-up grain.
 * RG a surface normal, B rolling height, A fine flecks. */
export function noiseSource(): BufferImageSource {
  const height = new Float32Array(SIDE * SIDE), fleck = new Float32Array(SIDE * SIDE);
  const layer = (out: Float32Array, cell: number, amount: number, salt: number) => {
    const n = SIDE / cell;
    for (let y = 0; y < SIDE; y++) {
      const j = Math.floor(y / cell), v = ease(y / cell - j);
      for (let x = 0; x < SIDE; x++) {
        const i = Math.floor(x / cell), u = ease(x / cell - i);
        const p = (a: number, b: number) => hash((i + a) % n, (j + b) % n, salt);
        out[y * SIDE + x] += amount * ((p(0, 0) * (1 - u) + p(1, 0) * u) * (1 - v) +
          (p(0, 1) * (1 - u) + p(1, 1) * u) * v);
      }
    }
  };
  layer(height, 64, 0.44, 11); layer(height, 32, 0.27, 12);
  layer(height, 16, 0.16, 13); layer(height, 8, 0.09, 14); layer(height, 4, 0.04, 15);
  layer(fleck, 8, 0.3, 21); layer(fleck, 4, 0.35, 22); layer(fleck, 2, 0.35, 23);
  let lo = 1, hi = 0;
  for (const v of height) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const data = new Uint8Array(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const k = at(x, y);
    data[k * 4] = Math.max(0, Math.min(255, 127.5 + (height[at(x - 1, y)] - height[at(x + 1, y)]) * 1500));
    data[k * 4 + 1] = Math.max(0, Math.min(255, 127.5 + (height[at(x, y - 1)] - height[at(x, y + 1)]) * 1500));
    data[k * 4 + 2] = (height[k] - lo) / (hi - lo) * 255;
    data[k * 4 + 3] = fleck[k] * 255;
  }
  return new BufferImageSource({
    resource: data, width: SIDE, height: SIDE, format: 'rgba8unorm',
    alphaMode: 'no-premultiply-alpha', addressMode: 'repeat', scaleMode: 'linear',
    autoGenerateMipmaps: true, mipmapFilter: 'linear',
  });
}
