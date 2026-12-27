// A close view still obeys the town's back-to-front cuts. Share one material
// across the cuts, and sample the whole building through each one so that
// relief and reflections meet exactly at the seams.
import { GlProgram, Mesh, MeshGeometry, Shader, Texture, UniformGroup, type Container, type Sprite, type TextureSource } from 'pixi.js';
import { FACADE_FRAG, QUAD_VERT } from './Shaders';
import type { Sky } from './Sky';
import type { Art } from './TownArt';

export class TownFacade {
  private readonly pieces: Mesh<MeshGeometry, Shader>[];
  private readonly shader: Shader;
  private readonly light = new Float32Array(3);

  constructor(art: Art, scene: Container, strips: Sprite[], sky: Sky, noise: TextureSource) {
    const source = strips[0].texture.source;
    const glass = art.glows()?.[0].source ?? Texture.WHITE.source;
    const windowUV = new Float32Array(4);
    if (art.data.glow) {
      const [, x, y, w, h] = art.data.glow;
      windowUV.set([x / glass.width, y / glass.height, w / glass.width, h / glass.height]);
    }
    const width = source.width * art.scale, height = source.height * art.scale;
    const material = new UniformGroup({
      uWindowUV: { value: windowUV, type: 'vec4<f32>' },
      uRect: { value: new Float32Array([art.left, art.top, width, height]), type: 'vec4<f32>' },
      uLight: { value: this.light, type: 'vec3<f32>' },
      uLandmark: { value: art.name === 'fiskiye' ? 1 : art.name === 'saat' ? 2 : 0, type: 'f32' },
    });
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: QUAD_VERT, fragment: FACADE_FRAG, name: 'town-facade' }),
      resources: { material, sky: sky.uniforms, uArt: source, uGlass: glass, uNoise: noise },
    });
    this.pieces = strips.map((s) => {
      const f = s.texture.frame, a = f.x / source.width, b = (f.x + f.width) / source.width;
      const geometry = new MeshGeometry({ uvs: new Float32Array([a, 0, b, 0, b, 1, a, 1]) });
      const mesh = new Mesh({ geometry, shader: this.shader });
      mesh.scale.set(s.width, s.height);
      mesh.position.copyFrom(s.position);
      mesh.zIndex = s.zIndex;
      scene.addChild(mesh);
      return mesh;
    });
  }

  update(zoom: number, night: number, hour: number, tint: number): void {
    this.light[0] = zoom;
    this.light[1] = night;
    this.light[2] = hour;
    for (const piece of this.pieces) piece.tint = tint;
  }

  destroy(): void {
    for (const mesh of this.pieces) {
      const geometry = mesh.geometry;
      mesh.destroy();
      geometry.destroy();
    }
    this.shader.destroy();
  }
}
