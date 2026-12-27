import { Container, DOMAdapter, Mesh, Texture, TextureSource, type ICanvas } from 'pixi.js';
import { afterEach, expect, it, vi } from 'vitest';
import { Sky } from '../src/render/Sky';
import { Art, TownArt } from '../src/render/TownArt';
import { TownPiece } from '../src/render/TownPiece';

afterEach(() => vi.restoreAllMocks());

it('keeps the same depth cuts as a building streams in, zooms out, or leaves the screen', () => {
  // Pixi probes canvas precision on first use. No GL context is needed for the display list.
  vi.spyOn(DOMAdapter.get(), 'createCanvas').mockReturnValue({ getContext: () => null } as unknown as ICanvas);
  const scene = new Container(), sky = new Sky(), art = new TownArt();
  const far = new TextureSource({ width: 192, height: 120 });
  const near = new TextureSource({ width: 768, height: 480 });
  art.far.push(far);
  const building = new Art('test', {
    o: [-192, -200], r: [[-3, -1, 3, 1]], far: [0, 0, 0, 192, 120, 0.5], file: ['test.webp', 768, 480, 2],
  }, art);
  const piece = new TownPiece(building, scene, new Container(), 8, 10, -96, 432);
  const draw = (zoom: number) => piece.finish(zoom, 0, sky, Texture.WHITE.source);
  const meshes = () => scene.children.filter(c => c instanceof Mesh);

  piece.show(true);
  draw(3);
  expect(meshes()).toHaveLength(0);
  building.use(near, [0, 0, 0, 768, 480, 2]);
  piece.syncVersion();
  draw(3);
  const close = meshes();
  expect(close.length).toBeGreaterThan(1);
  expect(close.map(m => [m.x, m.y, m.width, m.height, m.zIndex]))
    .toEqual(piece.strips.map(s => [s.x, s.y, s.width, s.height, s.zIndex]));
  expect(piece.strips.every(s => !s.visible)).toBe(true);
  draw(4);
  expect(meshes()[0]).toBe(close[0]);
  draw(1);
  expect(close.every(m => m.destroyed)).toBe(true);
  expect(piece.strips.every(s => s.visible)).toBe(true);
  draw(3);
  piece.show(false);
  expect(scene.children).toHaveLength(0);
  expect(near.destroyed).toBe(false);
  piece.destroy();
  near.destroy();
  far.destroy();
});
