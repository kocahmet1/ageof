// Procedural WebGL2 3D combat renderer: bone-attached medieval & modern weapons, shields,
// helmets, armor, articulated horses/camels, animated siege engines, flying 3D projectiles,
// and real-time battle VFX (trails, muzzle flashes, slashes, explosions, smoke & fire).
import { Program, type GL } from './gl';
import { clamp, euler, frame, m3mul, m3t, m4, m4mul, norm, place, sub, type M3, type M4, type V3 } from './math';
import type { TownAtmosphere } from './TownStage';

// ------------------------------------------------------------------ Hand / Arm rest frame alignment
const AA = (40 * Math.PI) / 180;
/** Rest-pose hand frame in Skeleton.ts: multiplying skeleton.rot[HAN_L/R] by this yields grip space (+X fingers, +Y palm, +Z thumb-up on right hand). */
export const HAND_REST_L: M3 = frame([0, Math.sin(AA), -Math.cos(AA)], [0, -Math.cos(AA), -Math.sin(AA)]);
export const HAND_REST_R: M3 = frame([0, -Math.sin(AA), -Math.cos(AA)], [0, Math.cos(AA), -Math.sin(AA)]);
/** Left-hand frame with +X forward along fingers, +Z pointing UP (for upright bows). */
export const HAND_REST_L_UP: M3 = m3mul(HAND_REST_L, [1, 0, 0, 0, -1, 0, 0, 0, -1]);

export type CombatMeshId =
  | 'club'
  | 'sword'
  | 'greatsword'
  | 'scimitar'
  | 'spear'
  | 'halberd'
  | 'bow'
  | 'longbow'
  | 'crossbow'
  | 'javelin'
  | 'rifle'
  | 'mg'
  | 'hand_cannon'
  | 'staff'
  | 'pickaxe'
  | 'round_shield'
  | 'kite_shield'
  | 'buckler'
  | 'kettle'
  | 'great_helm'
  | 'spiked_helm'
  | 'turban'
  | 'modern_helm'
  | 'kalpak'
  | 'plate'
  | 'mail'
  | 'tactical'
  | 'quiver'
  | 'cape'
  | 'backpack'
  | 'horse_body'
  | 'horse_barded_body'
  | 'horse_leg'
  | 'camel_body'
  | 'camel_leg'
  | 'ram_body'
  | 'capped_ram_body'
  | 'ram_log'
  | 'mangonel_body'
  | 'mangonel_arm'
  | 'scorpion_body'
  | 'cannon_carriage'
  | 'cannon_barrel'
  | 'trebuchet_frame'
  | 'trebuchet_arm'
  | 'trebuchet_weight'
  | 'cart_body'
  | 'arrow'
  | 'fire_arrow'
  | 'bolt'
  | 'proj_javelin'
  | 'boulder'
  | 'cannonball'
  | 'bullet'
  | 'proj_scimitar';

export interface CombatDrawItem {
  mesh: CombatMeshId;
  model: M4;
  teamColor: V3;
  flash?: number;
  castShadow?: boolean;
}

export interface CombatVfxQuad {
  kind: 'billboard' | 'streak';
  x: number;
  y: number;
  z: number;
  /** End point for streak ribbons; unused for billboards. */
  x2?: number;
  y2?: number;
  z2?: number;
  size: number;
  color: V3;
  alpha: number;
  additive?: boolean;
}

interface MeshSpan {
  first: number;
  count: number;
}

// ------------------------------------------------------------------ Shaders
const COMBAT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec3 aCol;
layout(location=3) in vec3 aMat; // x: metallic/gloss, y: teamTint, z: emissive

uniform mat4 uView;
uniform mat4 uModel;
uniform mat4 uKeyMat;

out vec3 vW;
out vec3 vN;
out vec3 vCol;
out vec3 vMat;
out vec4 vKey;

void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(uModel) * aNorm);
  vCol = aCol;
  vMat = aMat;
  vKey = uKeyMat * w;
  gl_Position = uView * w;
}
`;

const COMBAT_FS = `#version 300 es
precision highp float;
in vec3 vW;
in vec3 vN;
in vec3 vCol;
in vec3 vMat;
in vec4 vKey;

uniform vec3 uEye;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec4 uKeyMap;
uniform sampler2D uShadow;
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform vec3 uGroundAmb;
uniform vec3 uFogCol;
uniform float uFogDensity;
uniform float uNight;
uniform float uExposure;
uniform vec3 uGrade;
uniform vec4 uLamps[12];
uniform vec3 uLampCol[12];
uniform int uLampCount;
uniform vec3 uTeamCol;
uniform float uFlash;

out vec4 O;

float shadowAt(vec4 kl, float ndl) {
  vec3 p = kl.xyz / kl.w * 0.5 + 0.5;
  if (p.x <= 0.01 || p.x >= 0.99 || p.y <= 0.01 || p.y >= 0.99 || p.z >= 1.0) return 1.0;
  float bias = max(0.0014, 0.004 * (1.0 - ndl));
  float px = uKeyMap.x * uKeyMap.y;
  float s = 0.0;
  s += p.z - bias < texture(uShadow, p.xy + vec2(-px, -px)).r ? 1.0 : 0.0;
  s += p.z - bias < texture(uShadow, p.xy + vec2( px, -px)).r ? 1.0 : 0.0;
  s += p.z - bias < texture(uShadow, p.xy + vec2(-px,  px)).r ? 1.0 : 0.0;
  s += p.z - bias < texture(uShadow, p.xy + vec2( px,  px)).r ? 1.0 : 0.0;
  return mix(1.0, s * 0.25, uKeyMap.z);
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(uEye - vW);

  vec3 base = mix(vCol, vCol * uTeamCol, vMat.y);
  base = mix(base, vec3(1.0, 0.85, 0.72), clamp(uFlash, 0.0, 0.75));
  float gloss = vMat.x;
  float emis = vMat.z;

  float ndl = max(0.0, dot(n, uSunDir));
  float sh = ndl > 0.005 ? shadowAt(vKey, ndl) : 0.0;
  vec3 hemi = mix(uGroundAmb * 0.9, mix(uSkyHor, uSkyTop, clamp(n.z * 0.5 + 0.5, 0.0, 1.0)), clamp(n.z * 0.5 + 0.5, 0.0, 1.0));
  vec3 col = base * (hemi * 0.9 + uSunCol * ndl * sh * 1.15);

  // Specular highlight for steel blades, helmets, plate armor, bronze cannons
  vec3 H = normalize(uSunDir + V);
  float sp = pow(max(0.0, dot(n, H)), mix(14.0, 68.0, gloss)) * gloss * sh * (0.25 + 0.75 * ndl);
  col += uSunCol * sp * mix(vec3(1.0), base, gloss * 0.45);
  col += uSkyHor * pow(1.0 - max(0.0, dot(n, V)), 3.0) * gloss * 0.22;

  // Streetlamps at night
  if (uNight > 0.04) {
    for (int i = 0; i < 12; i++) {
      if (i >= uLampCount) break;
      vec3 d = uLamps[i].xyz - vW;
      float r = uLamps[i].w;
      float d2 = dot(d, d);
      if (d2 < r * r) {
        float dist = sqrt(d2);
        vec3 ld = d / max(0.01, dist);
        float att = (1.0 - dist / r) / (1.0 + d2 * 0.14);
        col += base * uLampCol[i] * (0.35 + 0.65 * max(0.0, dot(n, ld))) * att * uNight * 1.3;
      }
    }
  }

  col += base * emis * 2.4;

  float dist = length(vW - uEye);
  float fog = 1.0 - exp(-dist * uFogDensity);
  col = mix(col, uFogCol, clamp(fog, 0.0, 0.85));

  col = aces(col * uExposure) * uGrade;
  O = vec4(pow(max(col, 0.0), vec3(1.0 / 2.2)), 1.0);
}
`;

const COMBAT_DEPTH_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uView;
uniform mat4 uModel;
void main() {
  gl_Position = uView * uModel * vec4(aPos, 1.0);
}
`;

const COMBAT_DEPTH_FS = `#version 300 es
precision highp float;
void main() {}
`;

const VFX_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUv;
layout(location=2) in vec4 aCol;
uniform mat4 uView;
out vec2 vUv;
out vec4 vCol;
void main() {
  vUv = aUv;
  vCol = aCol;
  gl_Position = uView * vec4(aPos, 1.0);
}
`;

const VFX_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vCol;
out vec4 O;
void main() {
  // Soft radial orb when vUv.y >= 0; ribbon streak when vUv.y < 0
  float a = vCol.a;
  if (vUv.y >= 0.0) {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float falloff = (1.0 - r2);
    a *= falloff * falloff;
  } else {
    float across = abs(vUv.x * 2.0 - 1.0);
    float along = clamp(-vUv.y, 0.0, 1.0);
    a *= (1.0 - across * across) * along;
  }
  if (a < 0.01) discard;
  O = vec4(vCol.rgb, a);
}
`;

// ------------------------------------------------------------------ Procedural Mesh Builder
const V_FLOATS = 12; // px,py,pz, nx,ny,nz, r,g,b, gloss, teamTint, emissive

class Builder {
  verts: number[] = [];
  idx: number[] = [];

  private pushV(p: V3, n: V3, col: V3, gloss: number, team: number, emis: number): number {
    const id = this.verts.length / V_FLOATS;
    this.verts.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], gloss, team, emis);
    return id;
  }

  tri(a: V3, b: V3, c: V3, col: V3, gloss = 0.2, team = 0, emis = 0): void {
    const e1 = sub(b, a);
    const e2 = sub(c, a);
    const n = norm([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
    const i0 = this.pushV(a, n, col, gloss, team, emis);
    const i1 = this.pushV(b, n, col, gloss, team, emis);
    const i2 = this.pushV(c, n, col, gloss, team, emis);
    this.idx.push(i0, i1, i2);
  }

  quad(a: V3, b: V3, c: V3, d: V3, col: V3, gloss = 0.2, team = 0, emis = 0): void {
    const e1 = sub(b, a);
    const e2 = sub(c, a);
    const n = norm([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
    const i0 = this.pushV(a, n, col, gloss, team, emis);
    const i1 = this.pushV(b, n, col, gloss, team, emis);
    const i2 = this.pushV(c, n, col, gloss, team, emis);
    const i3 = this.pushV(d, n, col, gloss, team, emis);
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  /** Axis-aligned box from (cx-hx, cy-hy, cz-hz) to (cx+hx, cy+hy, cz+hz). */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: V3, gloss = 0.2, team = 0, emis = 0): void {
    const x0 = cx - sx * 0.5, x1 = cx + sx * 0.5;
    const y0 = cy - sy * 0.5, y1 = cy + sy * 0.5;
    const z0 = cz - sz * 0.5, z1 = cz + sz * 0.5;
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], col, gloss, team, emis);
    this.quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], col, gloss, team, emis);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], col, gloss, team, emis);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1], col, gloss, team, emis);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, gloss, team, emis);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], col, gloss, team, emis);
  }

  /** Tapered cylinder along Z from (cx, cy, z0) to (cx, cy, z1). */
  cylZ(cx: number, cy: number, z0: number, z1: number, r0: number, r1: number, segs: number, col: V3, gloss = 0.2, team = 0, emis = 0): void {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p00: V3 = [cx + c0 * r0, cy + s0 * r0, z0];
      const p10: V3 = [cx + c1 * r0, cy + s1 * r0, z0];
      const p11: V3 = [cx + c1 * r1, cy + s1 * r1, z1];
      const p01: V3 = [cx + c0 * r1, cy + s0 * r1, z1];
      if (r0 > 1e-4 && r1 > 1e-4) {
        this.quad(p00, p10, p11, p01, col, gloss, team, emis);
      } else if (r0 > 1e-4) {
        this.tri(p00, p10, [cx, cy, z1], col, gloss, team, emis);
      } else {
        this.tri([cx, cy, z0], p11, p01, col, gloss, team, emis);
      }
      if (r1 > 1e-4) this.tri([cx, cy, z1], p01, p11, col, gloss, team, emis);
      if (r0 > 1e-4) this.tri([cx, cy, z0], p10, p00, col, gloss, team, emis);
    }
  }

  /** Tapered cylinder along X from (x0, cy, cz) to (x1, cy, cz). */
  cylX(x0: number, x1: number, cy: number, cz: number, r0: number, r1: number, segs: number, col: V3, gloss = 0.2, team = 0, emis = 0): void {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p00: V3 = [x0, cy + c0 * r0, cz + s0 * r0];
      const p10: V3 = [x0, cy + c1 * r0, cz + s1 * r0];
      const p11: V3 = [x1, cy + c1 * r1, cz + s1 * r1];
      const p01: V3 = [x1, cy + c0 * r1, cz + s0 * r1];
      if (r0 > 1e-4 && r1 > 1e-4) this.quad(p00, p01, p11, p10, col, gloss, team, emis);
      else if (r0 > 1e-4) this.tri(p00, [x1, cy, cz], p10, col, gloss, team, emis);
      else this.tri([x0, cy, cz], p01, p11, col, gloss, team, emis);
      if (r1 > 1e-4) this.tri([x1, cy, cz], p11, p01, col, gloss, team, emis);
      if (r0 > 1e-4) this.tri([x0, cy, cz], p00, p10, col, gloss, team, emis);
    }
  }

  /** Tapered cylinder along Y (wheels, axles, crossbars). */
  cylY(cx: number, y0: number, y1: number, cz: number, r0: number, r1: number, segs: number, col: V3, gloss = 0.2, team = 0, emis = 0): void {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p00: V3 = [cx + c0 * r0, y0, cz + s0 * r0];
      const p10: V3 = [cx + c1 * r0, y0, cz + s1 * r0];
      const p11: V3 = [cx + c1 * r1, y1, cz + s1 * r1];
      const p01: V3 = [cx + c0 * r1, y1, cz + s0 * r1];
      this.quad(p00, p10, p11, p01, col, gloss, team, emis);
      this.tri([cx, y1, cz], p01, p11, col, gloss, team, emis);
      this.tri([cx, y0, cz], p10, p00, col, gloss, team, emis);
    }
  }

  /** Ellipsoid / sphere with smooth vertex normals. */
  ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, uSeg: number, vSeg: number, col: V3, gloss = 0.2, team = 0, emis = 0): void {
    const start = this.verts.length / V_FLOATS;
    for (let v = 0; v <= vSeg; v++) {
      const phi = (v / vSeg) * Math.PI;
      const sp = Math.sin(phi), cp = Math.cos(phi);
      for (let u = 0; u <= uSeg; u++) {
        const th = (u / uSeg) * Math.PI * 2;
        const ct = Math.cos(th), st = Math.sin(th);
        const nx = sp * ct, ny = sp * st, nz = cp;
        this.pushV([cx + nx * rx, cy + ny * ry, cz + nz * rz], norm([nx / rx, ny / ry, nz / rz]), col, gloss, team, emis);
      }
    }
    const stride = uSeg + 1;
    for (let v = 0; v < vSeg; v++) {
      for (let u = 0; u < uSeg; u++) {
        const a = start + v * stride + u;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        this.idx.push(a, c, b, b, c, d);
      }
    }
  }

  /** Spoked siege / cart wheel facing Y axis. */
  wheel(cx: number, cy: number, cz: number, r: number, thick: number, wood: V3, iron: V3): void {
    this.cylY(cx, cy - thick * 0.5, cy + thick * 0.5, cz, r, r, 12, wood, 0.14);
    this.cylY(cx, cy - thick * 0.56, cy + thick * 0.56, cz, r * 0.24, r * 0.24, 8, iron, 0.65);
  }
}

// Palette helpers (linear-ish sRGB)
const WOOD: V3 = [0.42, 0.26, 0.13];
const DARK_WOOD: V3 = [0.27, 0.16, 0.08];
const LEATHER: V3 = [0.34, 0.2, 0.11];
const STEEL: V3 = [0.72, 0.76, 0.82];
const DARK_STEEL: V3 = [0.34, 0.37, 0.42];
const GUNMETAL: V3 = [0.16, 0.18, 0.2];
const GOLD: V3 = [0.88, 0.72, 0.26];
const BRONZE: V3 = [0.68, 0.49, 0.22];
const WHITE: V3 = [0.95, 0.94, 0.91];
const OLIVE: V3 = [0.24, 0.31, 0.21];
const HORSE_BAY: V3 = [0.38, 0.21, 0.11];
const HORSE_MANE: V3 = [0.12, 0.08, 0.06];
const CAMEL_TAN: V3 = [0.64, 0.48, 0.29];
const STONE: V3 = [0.46, 0.44, 0.4];
const FLAME: V3 = [1.0, 0.52, 0.1];

function buildAllCombatMeshes(): { verts: Float32Array; indices: Uint32Array; spans: Record<CombatMeshId, MeshSpan> } {
  const b = new Builder();
  const spans = {} as Record<CombatMeshId, MeshSpan>;
  const make = (id: CombatMeshId, fn: () => void) => {
    const first = b.idx.length;
    fn();
    spans[id] = { first, count: b.idx.length - first };
  };

  // ---------------- Melee & Polearm Weapons (Right-hand grip: hilt at origin, blade along +Z!)
  make('club', () => {
    b.cylZ(0, 0, -0.14, 0.62, 0.022, 0.056, 8, WOOD, 0.14);
    b.cylZ(0, 0, 0.42, 0.58, 0.058, 0.062, 8, DARK_STEEL, 0.6);
  });

  make('sword', () => {
    b.cylZ(0, 0, -0.14, 0.07, 0.018, 0.019, 6, LEATHER, 0.22); // grip
    b.ellipsoid(0, 0, -0.15, 0.028, 0.028, 0.026, 6, 4, GOLD, 0.75); // pommel
    b.box(0, 0, 0.08, 0.032, 0.22, 0.024, GOLD, 0.72); // crossguard
    b.box(0, 0, 0.48, 0.014, 0.058, 0.76, STEEL, 0.88); // blade
    b.cylZ(0, 0, 0.86, 1.0, 0.026, 0.002, 4, STEEL, 0.9); // tip
  });

  make('greatsword', () => {
    b.cylZ(0, 0, -0.24, 0.08, 0.02, 0.021, 6, LEATHER, 0.2);
    b.ellipsoid(0, 0, -0.26, 0.034, 0.034, 0.032, 6, 4, GOLD, 0.8);
    b.box(0, 0, 0.09, 0.036, 0.30, 0.03, GOLD, 0.78);
    b.box(0, 0, 0.62, 0.018, 0.074, 1.02, STEEL, 0.9);
    b.cylZ(0, 0, 1.13, 1.32, 0.034, 0.002, 4, STEEL, 0.92);
  });

  make('scimitar', () => {
    b.cylZ(0, 0, -0.14, 0.06, 0.018, 0.019, 6, LEATHER, 0.22);
    b.box(0, 0, 0.07, 0.03, 0.18, 0.022, GOLD, 0.78);
    // Segmented curved blade curving slightly forward (+X)
    b.box(0.01, 0, 0.26, 0.055, 0.015, 0.34, STEEL, 0.88);
    b.box(0.055, 0, 0.56, 0.064, 0.014, 0.32, STEEL, 0.9);
    b.box(0.13, 0, 0.82, 0.05, 0.012, 0.24, STEEL, 0.92);
  });

  make('spear', () => {
    b.cylZ(0, 0, -0.82, 1.55, 0.019, 0.017, 6, WOOD, 0.14);
    b.cylZ(0, 0, 1.55, 1.98, 0.028, 0.002, 6, STEEL, 0.88);
    // Small team pennant just below spearhead
    b.box(-0.08, 0, 1.40, 0.18, 0.012, 0.12, WHITE, 0.12, 1.0);
  });

  make('halberd', () => {
    b.cylZ(0, 0, -0.82, 1.62, 0.021, 0.019, 6, DARK_WOOD, 0.15);
    b.cylZ(0, 0, 1.62, 2.08, 0.026, 0.002, 6, STEEL, 0.9); // top spike
    b.box(0.14, 0, 1.52, 0.26, 0.016, 0.26, STEEL, 0.88); // axe blade
    b.box(-0.11, 0, 1.56, 0.16, 0.016, 0.07, DARK_STEEL, 0.8); // back hook
    b.box(0, 0, 1.32, 0.06, 0.06, 0.10, WHITE, 0.15, 1.0); // tassel
  });

  make('staff', () => {
    b.cylZ(0, 0, -0.92, 1.12, 0.02, 0.022, 6, DARK_WOOD, 0.18);
    b.ellipsoid(0, 0, 1.18, 0.055, 0.055, 0.065, 8, 6, GOLD, 0.85, 0, 0.15);
    b.box(0, 0, 1.18, 0.022, 0.18, 0.024, GOLD, 0.85);
  });

  make('pickaxe', () => {
    b.cylZ(0, 0, -0.15, 0.65, 0.019, 0.02, 6, WOOD, 0.15);
    b.box(0.06, 0, 0.62, 0.34, 0.036, 0.044, DARK_STEEL, 0.72);
  });

  // ---------------- Ranged Weapons
  // Bows (Left hand UP frame: +X forward toward target, +Z vertical bow limbs)
  make('bow', () => {
    b.box(0.02, 0, 0, 0.032, 0.03, 0.28, LEATHER, 0.25);
    b.box(0.0, 0, 0.30, 0.026, 0.024, 0.36, WOOD, 0.2);
    b.box(0.0, 0, -0.30, 0.026, 0.024, 0.36, WOOD, 0.2);
    b.box(-0.07, 0, 0.56, 0.022, 0.02, 0.26, WOOD, 0.22);
    b.box(-0.07, 0, -0.56, 0.022, 0.02, 0.26, WOOD, 0.22);
    // Bowstring
    b.cylZ(-0.14, 0, -0.66, 0.66, 0.005, 0.005, 4, WHITE, 0.05);
  });

  make('longbow', () => {
    b.box(0.02, 0, 0, 0.034, 0.032, 0.34, LEATHER, 0.25);
    b.box(-0.01, 0, 0.42, 0.028, 0.026, 0.54, WOOD, 0.2);
    b.box(-0.01, 0, -0.42, 0.028, 0.026, 0.54, WOOD, 0.2);
    b.box(-0.08, 0, 0.78, 0.022, 0.02, 0.32, WOOD, 0.2);
    b.box(-0.08, 0, -0.78, 0.022, 0.02, 0.32, WOOD, 0.2);
    b.cylZ(-0.15, 0, -0.92, 0.92, 0.005, 0.005, 4, WHITE, 0.05);
  });

  // Forward-pointing ranged weapons (Right hand grip: +X straight forward along barrel!)
  make('crossbow', () => {
    b.box(0.24, 0, 0.03, 0.72, 0.055, 0.06, DARK_WOOD, 0.2);
    b.box(0.52, 0, 0.04, 0.045, 0.68, 0.032, STEEL, 0.8);
    b.cylY(0.32, -0.32, 0.32, 0.04, 0.005, 0.005, 4, WHITE, 0.05);
    b.cylX(0.18, 0.62, 0, 0.072, 0.008, 0.004, 5, STEEL, 0.85);
  });

  make('javelin', () => {
    b.cylX(-0.75, 0.85, 0, 0.02, 0.014, 0.012, 6, WOOD, 0.14);
    b.cylX(0.85, 1.15, 0, 0.02, 0.02, 0.002, 5, STEEL, 0.88);
  });

  make('rifle', () => {
    b.box(-0.18, 0, 0.01, 0.34, 0.044, 0.10, DARK_WOOD, 0.22); // stock
    b.box(0.18, 0, 0.04, 0.42, 0.048, 0.08, GUNMETAL, 0.55); // receiver
    b.box(0.16, 0, -0.08, 0.065, 0.032, 0.18, GUNMETAL, 0.45); // magazine
    b.cylX(0.38, 0.96, 0, 0.055, 0.016, 0.014, 6, GUNMETAL, 0.65); // barrel
    b.box(0.42, 0, 0.04, 0.28, 0.042, 0.055, OLIVE, 0.15); // handguard
  });

  make('mg', () => {
    b.box(-0.18, 0, 0.02, 0.32, 0.056, 0.11, GUNMETAL, 0.45);
    b.box(0.24, 0, 0.05, 0.56, 0.085, 0.12, GUNMETAL, 0.58); // heavy body
    b.box(0.18, -0.09, -0.02, 0.16, 0.10, 0.16, OLIVE, 0.2); // ammo box
    b.cylX(0.50, 1.14, 0, 0.06, 0.024, 0.02, 8, DARK_STEEL, 0.72); // heavy barrel
    b.box(0.88, -0.08, -0.14, 0.02, 0.02, 0.32, GUNMETAL, 0.5); // bipod legs
    b.box(0.88, 0.08, -0.14, 0.02, 0.02, 0.32, GUNMETAL, 0.5);
  });

  make('hand_cannon', () => {
    b.cylX(-0.22, 0.36, 0, 0.02, 0.026, 0.028, 6, DARK_WOOD, 0.18);
    b.cylX(0.32, 0.88, 0, 0.04, 0.044, 0.052, 8, BRONZE, 0.75);
  });

  // ---------------- Shields (attached to B.HAN_L or B.FAR_L; face outward on -Y / +X)
  make('round_shield', () => {
    b.cylY(0.02, -0.04, 0.02, 0, 0.33, 0.33, 14, WHITE, 0.25, 1.0);
    b.cylY(0.02, -0.05, 0.03, 0, 0.35, 0.35, 14, DARK_STEEL, 0.72); // rim (slightly behind)
    b.cylY(0.02, -0.055, -0.035, 0, 0.31, 0.31, 14, WHITE, 0.22, 1.0); // painted front face
    b.ellipsoid(0.02, -0.075, 0, 0.09, 0.04, 0.09, 8, 5, STEEL, 0.88); // steel boss
  });

  make('buckler', () => {
    b.cylY(0.02, -0.04, 0.02, 0, 0.22, 0.22, 12, DARK_STEEL, 0.78);
    b.cylY(0.02, -0.048, -0.03, 0, 0.18, 0.18, 12, WHITE, 0.3, 1.0);
    b.ellipsoid(0.02, -0.06, 0, 0.06, 0.03, 0.06, 8, 5, GOLD, 0.82);
  });

  make('kite_shield', () => {
    b.box(0.02, -0.04, 0.04, 0.44, 0.036, 0.56, DARK_STEEL, 0.68);
    b.box(0.02, -0.055, 0.04, 0.38, 0.02, 0.50, WHITE, 0.28, 1.0);
    // Pointed lower kite tip
    b.tri([-0.19, -0.068, -0.22], [0.23, -0.068, -0.22], [0.02, -0.068, -0.48], WHITE, 0.28, 1.0);
    b.tri([0.23, -0.02, -0.22], [-0.19, -0.02, -0.22], [0.02, -0.02, -0.48], DARK_STEEL, 0.68);
    // Gold emblem bar
    b.box(0.02, -0.07, 0.04, 0.07, 0.012, 0.44, GOLD, 0.82);
    b.box(0.02, -0.07, 0.12, 0.32, 0.012, 0.07, GOLD, 0.82);
  });

  // ---------------- Helmets (attached to B.HEAD)
  make('kettle', () => {
    b.ellipsoid(0.005, 0, 0.11, 0.118, 0.106, 0.10, 12, 7, STEEL, 0.82);
    b.cylZ(0.005, 0, 0.085, 0.105, 0.165, 0.125, 14, DARK_STEEL, 0.78);
  });

  make('great_helm', () => {
    b.cylZ(0.01, 0, 0.01, 0.20, 0.118, 0.112, 12, STEEL, 0.88);
    b.ellipsoid(0.01, 0, 0.20, 0.112, 0.108, 0.04, 10, 5, STEEL, 0.88);
    b.box(0.118, 0, 0.11, 0.022, 0.15, 0.022, GUNMETAL, 0.4); // visor slit
    b.box(0.118, 0, 0.10, 0.024, 0.024, 0.16, GOLD, 0.85); // gold cross bar
    // Vivid team plume!
    b.ellipsoid(-0.02, 0, 0.26, 0.11, 0.038, 0.07, 8, 5, WHITE, 0.18, 1.0);
  });

  make('spiked_helm', () => {
    b.ellipsoid(0.005, 0, 0.11, 0.115, 0.105, 0.105, 12, 7, STEEL, 0.85);
    b.cylZ(0.005, 0, 0.20, 0.30, 0.025, 0.003, 6, GOLD, 0.88);
    b.cylZ(0.005, 0, 0.07, 0.10, 0.122, 0.122, 12, WHITE, 0.25, 1.0);
  });

  make('turban', () => {
    b.ellipsoid(0.0, 0, 0.135, 0.145, 0.14, 0.095, 12, 7, WHITE, 0.12, 0.65);
    b.ellipsoid(0.02, 0, 0.16, 0.11, 0.10, 0.07, 10, 6, WHITE, 0.1);
    b.ellipsoid(0.135, 0, 0.145, 0.026, 0.026, 0.036, 6, 4, GOLD, 0.88);
  });

  make('modern_helm', () => {
    b.ellipsoid(0.0, 0, 0.115, 0.126, 0.118, 0.102, 12, 7, OLIVE, 0.16);
    b.box(0.08, 0, 0.095, 0.09, 0.16, 0.032, OLIVE, 0.16); // front lip
    b.box(0.115, 0, 0.125, 0.03, 0.14, 0.038, GUNMETAL, 0.55); // tactical goggles band
  });

  make('kalpak', () => {
    b.cylZ(0.0, 0, 0.085, 0.22, 0.115, 0.108, 12, [0.16, 0.12, 0.1], 0.08);
    b.ellipsoid(0.0, 0, 0.22, 0.105, 0.10, 0.03, 10, 4, WHITE, 0.2, 1.0);
  });

  // ---------------- Chest Armor & Back Props (attached to B.CHEST)
  make('plate', () => {
    b.box(0.02, 0, 0.10, 0.24, 0.34, 0.30, STEEL, 0.84); // cuirass
    b.ellipsoid(0.0, 0.22, 0.22, 0.095, 0.08, 0.085, 8, 5, STEEL, 0.88); // L pauldron
    b.ellipsoid(0.0, -0.22, 0.22, 0.095, 0.08, 0.085, 8, 5, STEEL, 0.88); // R pauldron
    b.box(0.145, 0, 0.08, 0.02, 0.14, 0.26, WHITE, 0.22, 1.0); // team surcoat panel
  });

  make('mail', () => {
    b.ellipsoid(0.0, 0.21, 0.22, 0.08, 0.068, 0.072, 8, 5, DARK_STEEL, 0.65);
    b.ellipsoid(0.0, -0.21, 0.22, 0.08, 0.068, 0.072, 8, 5, DARK_STEEL, 0.65);
    b.box(0.132, 0, 0.08, 0.02, 0.16, 0.22, WHITE, 0.2, 1.0);
  });

  make('tactical', () => {
    b.box(0.02, 0, 0.09, 0.24, 0.33, 0.28, OLIVE, 0.12);
    b.box(0.142, -0.07, 0.02, 0.04, 0.07, 0.11, [0.19, 0.24, 0.16], 0.1); // mag pouches
    b.box(0.142, 0.07, 0.02, 0.04, 0.07, 0.11, [0.19, 0.24, 0.16], 0.1);
  });

  make('quiver', () => {
    b.cylZ(-0.15, -0.06, -0.08, 0.28, 0.046, 0.056, 8, LEATHER, 0.22);
    // Feathered arrow fletchings sticking out
    b.cylZ(-0.15, -0.08, 0.28, 0.40, 0.008, 0.008, 4, WHITE, 0.1);
    b.cylZ(-0.13, -0.04, 0.28, 0.41, 0.008, 0.008, 4, WHITE, 0.1, 1.0);
    b.cylZ(-0.17, -0.05, 0.28, 0.39, 0.008, 0.008, 4, WHITE, 0.1);
  });

  make('cape', () => {
    b.quad([-0.14, -0.20, 0.24], [-0.14, 0.20, 0.24], [-0.28, 0.28, -0.58], [-0.28, -0.28, -0.58], WHITE, 0.12, 1.0);
    b.quad([-0.14, 0.20, 0.24], [-0.14, -0.20, 0.24], [-0.28, -0.28, -0.58], [-0.28, 0.28, -0.58], WHITE, 0.12, 0.85);
  });

  make('backpack', () => {
    b.box(-0.18, 0, 0.09, 0.14, 0.26, 0.32, [0.22, 0.27, 0.18], 0.12);
    b.box(-0.255, 0, 0.04, 0.04, 0.20, 0.16, [0.18, 0.22, 0.15], 0.12);
  });

  // ---------------- Articulated Mounts (+X forward, origin at ground Z=0)
  const buildHorse = (armored: boolean) => {
    // Muscular barrel torso
    b.ellipsoid(0.0, 0, 1.16, 0.82, 0.34, 0.36, 12, 8, HORSE_BAY, 0.22);
    // Neck + head + ears + mane
    b.box(0.68, 0, 1.50, 0.32, 0.22, 0.56, HORSE_BAY, 0.22);
    b.ellipsoid(0.92, 0, 1.74, 0.28, 0.14, 0.15, 10, 6, HORSE_BAY, 0.22); // head/muzzle
    b.cylZ(0.76, 0.08, 1.84, 1.97, 0.028, 0.006, 5, HORSE_BAY, 0.2); // L ear
    b.cylZ(0.76, -0.08, 1.84, 1.97, 0.028, 0.006, 5, HORSE_BAY, 0.2); // R ear
    b.box(0.55, 0, 1.56, 0.12, 0.08, 0.52, HORSE_MANE, 0.12); // mane
    b.box(-0.84, 0, 0.96, 0.14, 0.10, 0.62, HORSE_MANE, 0.12); // tail
    // Saddle & team-colored caparison blanket
    b.box(-0.02, 0, 1.48, 0.54, 0.44, 0.14, LEATHER, 0.28);
    b.box(0.0, 0, 1.06, 1.24, 0.72, 0.48, WHITE, 0.16, 1.0);
    if (armored) {
      // Steel chamfron on forehead + heavy barding breast & rear armor
      b.box(0.95, 0, 1.78, 0.30, 0.18, 0.18, STEEL, 0.88);
      b.ellipsoid(0.58, 0, 1.18, 0.36, 0.38, 0.34, 10, 6, STEEL, 0.85);
      b.ellipsoid(-0.56, 0, 1.18, 0.34, 0.38, 0.34, 10, 6, STEEL, 0.85);
      b.box(0.0, 0, 0.74, 1.44, 0.76, 0.30, WHITE, 0.2, 1.0); // long skirt
    }
  };
  make('horse_body', () => buildHorse(false));
  make('horse_barded_body', () => buildHorse(true));
  make('horse_leg', () => {
    // Pivot at hip z=0, leg hangs down to z=-0.95
    b.cylZ(0, 0, -0.84, 0.04, 0.055, 0.095, 7, HORSE_BAY, 0.22);
    b.cylZ(0, 0, -0.96, -0.84, 0.068, 0.058, 7, HORSE_MANE, 0.35); // hoof
  });

  make('camel_body', () => {
    b.ellipsoid(0.0, 0, 1.26, 0.78, 0.33, 0.36, 12, 8, CAMEL_TAN, 0.12);
    b.ellipsoid(0.0, 0, 1.66, 0.34, 0.24, 0.26, 10, 6, CAMEL_TAN, 0.12); // hump
    b.box(0.76, 0, 1.46, 0.24, 0.18, 0.62, CAMEL_TAN, 0.12); // neck
    b.ellipsoid(0.98, 0, 1.82, 0.24, 0.14, 0.14, 10, 6, CAMEL_TAN, 0.12); // head
    b.box(-0.78, 0, 1.05, 0.10, 0.08, 0.44, DARK_WOOD, 0.1); // tail
    b.box(0.0, 0, 1.38, 0.86, 0.72, 0.42, WHITE, 0.14, 1.0); // colorful blanket
  });
  make('camel_leg', () => {
    b.cylZ(0, 0, -1.02, 0.04, 0.05, 0.088, 7, CAMEL_TAN, 0.12);
    b.cylZ(0, 0, -1.10, -1.02, 0.072, 0.056, 7, LEATHER, 0.2);
  });

  // ---------------- Animated 3D Siege Engines & Cart
  const buildRam = (capped: boolean) => {
    const roofCol: V3 = capped ? DARK_STEEL : WOOD;
    const roofGloss = capped ? 0.75 : 0.16;
    // Heavy wheeled chassis
    b.box(0, 0, 0.56, 2.8, 1.35, 0.20, DARK_WOOD, 0.14);
    b.wheel(0.95, 0.76, 0.44, 0.44, 0.14, WOOD, DARK_STEEL);
    b.wheel(0.95, -0.76, 0.44, 0.44, 0.14, WOOD, DARK_STEEL);
    b.wheel(-0.95, 0.76, 0.44, 0.44, 0.14, WOOD, DARK_STEEL);
    b.wheel(-0.95, -0.76, 0.44, 0.44, 0.14, WOOD, DARK_STEEL);
    // Side walls & pitched A-roof shelter
    b.box(0, 0.66, 1.05, 2.6, 0.12, 0.90, DARK_WOOD, 0.15);
    b.box(0, -0.66, 1.05, 2.6, 0.12, 0.90, DARK_WOOD, 0.15);
    b.quad([-1.42, 0.82, 1.38], [1.42, 0.82, 1.38], [1.42, 0, 2.15], [-1.42, 0, 2.15], roofCol, roofGloss);
    b.quad([1.42, -0.82, 1.38], [-1.42, -0.82, 1.38], [-1.42, 0, 2.15], [1.42, 0, 2.15], roofCol, roofGloss);
    // Team banner strips on flanks
    b.box(0, 0.74, 1.15, 1.7, 0.04, 0.34, WHITE, 0.15, 1.0);
    b.box(0, -0.74, 1.15, 1.7, 0.04, 0.34, WHITE, 0.15, 1.0);
  };
  make('ram_body', () => buildRam(false));
  make('capped_ram_body', () => buildRam(true));
  make('ram_log', () => {
    b.cylX(-1.1, 1.45, 0, 0.92, 0.20, 0.22, 10, WOOD, 0.15);
    b.ellipsoid(1.58, 0, 0.92, 0.32, 0.25, 0.26, 8, 6, DARK_STEEL, 0.82); // iron ram head
  });

  make('mangonel_body', () => {
    b.box(0, 0, 0.56, 2.5, 1.45, 0.24, DARK_WOOD, 0.15);
    b.wheel(0.85, 0.80, 0.44, 0.44, 0.14, WOOD, DARK_STEEL);
    b.wheel(0.85, -0.80, 0.44, 0.44, 0.14, WOOD, DARK_STEEL);
    b.wheel(-0.85, 0.80, 0.44, 0.44, 0.14, WOOD, DARK_STEEL);
    b.wheel(-0.85, -0.80, 0.44, 0.44, 0.14, WOOD, DARK_STEEL);
    // Upright stop posts & heavy crossbar
    b.box(0.45, 0.62, 1.35, 0.20, 0.18, 1.45, WOOD, 0.15);
    b.box(0.45, -0.62, 1.35, 0.20, 0.18, 1.45, WOOD, 0.15);
    b.box(0.45, 0, 1.98, 0.24, 1.50, 0.22, DARK_WOOD, 0.16);
    b.box(0.45, 0, 2.02, 0.26, 0.60, 0.24, WHITE, 0.15, 1.0); // team trim
  });
  make('mangonel_arm', () => {
    // Pivot at (0,0,0), extends back/up along -X/+Z
    b.box(-0.75, 0, 0.65, 1.75, 0.14, 0.14, WOOD, 0.18);
    b.ellipsoid(-1.55, 0, 0.72, 0.28, 0.28, 0.20, 8, 6, DARK_WOOD, 0.2);
    b.ellipsoid(-1.55, 0, 0.86, 0.22, 0.22, 0.22, 8, 5, STONE, 0.12); // loaded boulder
  });

  make('scorpion_body', () => {
    b.box(0, 0, 0.62, 2.1, 0.70, 0.22, DARK_WOOD, 0.16);
    b.wheel(0.25, 0.56, 0.42, 0.42, 0.12, WOOD, DARK_STEEL);
    b.wheel(0.25, -0.56, 0.42, 0.42, 0.12, WOOD, DARK_STEEL);
    b.box(0.15, 0, 0.98, 1.85, 0.22, 0.18, WOOD, 0.16); // rail
    b.box(0.85, 0, 1.02, 0.18, 2.05, 0.14, DARK_WOOD, 0.18); // bow prod
    b.cylX(-0.2, 1.45, 0, 1.12, 0.032, 0.008, 6, STEEL, 0.85); // giant iron bolt
    b.box(-0.4, 0, 0.82, 0.55, 0.48, 0.28, WHITE, 0.15, 1.0);
  });

  make('cannon_carriage', () => {
    b.box(-0.22, 0, 0.64, 2.1, 0.68, 0.24, DARK_WOOD, 0.16);
    b.wheel(0.35, 0.54, 0.52, 0.52, 0.14, WOOD, DARK_STEEL);
    b.wheel(0.35, -0.54, 0.52, 0.52, 0.14, WOOD, DARK_STEEL);
    b.box(-0.9, 0, 0.42, 0.6, 0.52, 0.24, WHITE, 0.15, 1.0);
  });
  make('cannon_barrel', () => {
    b.cylX(-0.65, 1.55, 0, 1.06, 0.24, 0.17, 12, BRONZE, 0.82);
    b.cylX(1.42, 1.58, 0, 1.06, 0.21, 0.21, 12, GOLD, 0.85); // muzzle ring
    b.cylX(-0.72, -0.58, 0, 1.06, 0.26, 0.26, 10, BRONZE, 0.82);
  });

  make('trebuchet_frame', () => {
    // Broad timber base + towering A-frame (height ~4.4m)
    b.box(0, 0, 0.24, 4.2, 2.6, 0.34, DARK_WOOD, 0.15);
    b.box(0, 1.05, 2.0, 0.36, 0.26, 3.6, WOOD, 0.15);
    b.box(0, -1.05, 2.0, 0.36, 0.26, 3.6, WOOD, 0.15);
    b.box(0.85, 1.05, 1.65, 0.24, 0.22, 3.1, DARK_WOOD, 0.15);
    b.box(-0.85, 1.05, 1.65, 0.24, 0.22, 3.1, DARK_WOOD, 0.15);
    b.box(0.85, -1.05, 1.65, 0.24, 0.22, 3.1, DARK_WOOD, 0.15);
    b.box(-0.85, -1.05, 1.65, 0.24, 0.22, 3.1, DARK_WOOD, 0.15);
    b.cylY(0, -1.25, 1.25, 3.72, 0.14, 0.14, 8, DARK_STEEL, 0.7); // main axle
    // Large team banner flags on sides
    b.box(0, 1.22, 1.45, 1.4, 0.05, 1.1, WHITE, 0.15, 1.0);
    b.box(0, -1.22, 1.45, 1.4, 0.05, 1.1, WHITE, 0.15, 1.0);
  });
  make('trebuchet_arm', () => {
    // Pivot at (0,0,0), short front + long throwing tail
    b.box(-1.2, 0, 0, 5.2, 0.24, 0.26, WOOD, 0.16);
    b.box(-3.75, 0, -0.25, 0.35, 0.35, 0.45, LEATHER, 0.2); // sling pouch
  });
  make('trebuchet_weight', () => {
    b.box(0, 0, -0.75, 1.1, 1.15, 1.1, STONE, 0.14);
    b.box(0, 0, -0.75, 1.18, 1.22, 0.20, DARK_WOOD, 0.16);
  });

  make('cart_body', () => {
    b.box(0, 0, 0.72, 2.0, 1.25, 0.56, WOOD, 0.16);
    b.wheel(0, 0.72, 0.46, 0.46, 0.12, WOOD, DARK_STEEL);
    b.wheel(0, -0.72, 0.46, 0.46, 0.12, WOOD, DARK_STEEL);
    b.ellipsoid(0, 0, 1.25, 0.98, 0.64, 0.46, 10, 6, WHITE, 0.14, 1.0); // team awning
  });

  // ---------------- 3D Projectiles (+X along flight direction!)
  make('arrow', () => {
    b.cylX(-0.42, 0.38, 0, 0, 0.012, 0.010, 5, WOOD, 0.14);
    b.cylX(0.38, 0.52, 0, 0, 0.024, 0.002, 4, STEEL, 0.9);
    b.box(-0.38, 0, 0, 0.14, 0.08, 0.008, WHITE, 0.1, 0.4);
    b.box(-0.38, 0, 0, 0.14, 0.008, 0.08, WHITE, 0.1, 0.4);
  });

  make('fire_arrow', () => {
    b.cylX(-0.42, 0.38, 0, 0, 0.012, 0.010, 5, DARK_WOOD, 0.14);
    b.ellipsoid(0.42, 0, 0, 0.085, 0.055, 0.055, 6, 4, FLAME, 0.1, 0, 1.2);
    b.box(-0.38, 0, 0, 0.14, 0.08, 0.008, WHITE, 0.1);
  });

  make('bolt', () => {
    b.cylX(-0.26, 0.28, 0, 0, 0.015, 0.014, 5, DARK_WOOD, 0.15);
    b.cylX(0.28, 0.40, 0, 0, 0.026, 0.002, 4, STEEL, 0.9);
  });

  make('proj_javelin', () => {
    b.cylX(-0.70, 0.68, 0, 0, 0.018, 0.015, 6, WOOD, 0.14);
    b.cylX(0.68, 0.96, 0, 0, 0.028, 0.002, 5, STEEL, 0.9);
  });

  make('boulder', () => {
    b.ellipsoid(0, 0, 0, 0.34, 0.30, 0.32, 8, 6, STONE, 0.12);
    b.ellipsoid(0.08, 0.04, 0.06, 0.22, 0.20, 0.22, 6, 4, FLAME, 0.1, 0, 0.55); // burning pitch accent
  });

  make('cannonball', () => {
    b.ellipsoid(0, 0, 0, 0.16, 0.16, 0.16, 8, 6, GUNMETAL, 0.72);
  });

  make('bullet', () => {
    b.cylX(-0.45, 0.22, 0, 0, 0.016, 0.024, 5, [1.0, 0.9, 0.45], 0.2, 0, 1.6);
  });

  make('proj_scimitar', () => {
    b.box(0, 0, 0, 0.45, 0.02, 0.09, STEEL, 0.92);
    b.box(-0.24, 0, 0, 0.14, 0.03, 0.04, GOLD, 0.8);
  });

  return {
    verts: new Float32Array(b.verts),
    indices: new Uint32Array(b.idx),
    spans,
  };
}

/** Helper to construct a 4x4 transform at (x, y, z) rotated by yaw & pitch (and optional roll). */
export function makeCombatTransform(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, scale = 1): M4 {
  if (Math.abs(pitch) < 1e-4 && Math.abs(roll) < 1e-4) {
    return place([x, y, z], yaw, scale);
  }
  // Note: euler(pitch, roll, yaw) has +pitch tilting forward-down, so negate pitch for +pitch = nose UP!
  const r = euler(-pitch, roll, yaw);
  const m = m4();
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < 3; i++) {
      m[c * 4 + i] = r[c * 3 + i] * scale;
    }
  }
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

/** Composes a local offset & Euler rotation onto a parent world 4x4 matrix. */
export function childTransform(parent: M4, ox: number, oy: number, oz: number, pitch = 0, roll = 0, yaw = 0): M4 {
  const local = makeCombatTransform(ox, oy, oz, yaw, pitch, roll, 1);
  return m4mul(parent, local);
}

/**
 * Builds a right-handed 4x4 world transform anchored to the 1st-person camera eye:
 * local +X points straight forward (camF), +Y points left (-camR), +Z points up (camU).
 * This matches CombatRenderer's weapon axes (+X gun barrels/bows, +Z melee blades).
 */
export function buildViewmodelTransform(
  eye: V3,
  camF: V3,
  camR: V3,
  camU: V3,
  fwd: number,
  right: number,
  up: number,
  pitchOff = 0,
  yawOff = 0,
  rollOff = 0,
  scale = 1,
): M4 {
  const base = m4();
  // Column 0 = +X = camF
  base[0] = camF[0]; base[1] = camF[1]; base[2] = camF[2];
  // Column 1 = +Y = -camR
  base[4] = -camR[0]; base[5] = -camR[1]; base[6] = -camR[2];
  // Column 2 = +Z = camU
  base[8] = camU[0]; base[9] = camU[1]; base[10] = camU[2];
  // Translation in camera basis
  base[12] = eye[0] + camF[0] * fwd + camR[0] * right + camU[0] * up;
  base[13] = eye[1] + camF[1] * fwd + camR[1] * right + camU[1] * up;
  base[14] = eye[2] + camF[2] * fwd + camR[2] * right + camU[2] * up;

  if (Math.abs(pitchOff) < 1e-4 && Math.abs(yawOff) < 1e-4 && Math.abs(rollOff) < 1e-4 && Math.abs(scale - 1) < 1e-4) {
    return base;
  }
  const local = makeCombatTransform(0, 0, 0, yawOff, pitchOff, rollOff, scale);
  return m4mul(base, local);
}

const MAX_VFX_QUADS = 768;
const VFX_FLOATS_PER_VERT = 9; // x,y,z, u,v, r,g,b,a

export class CombatRenderer {
  private readonly prog: Program;
  private readonly pDepth: Program;
  private readonly pVfx: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly ibo: WebGLBuffer;
  private readonly spans: Record<CombatMeshId, MeshSpan>;

  private readonly vfxVao: WebGLVertexArrayObject;
  private readonly vfxVbo: WebGLBuffer;
  private readonly vfxBuf = new Float32Array(MAX_VFX_QUADS * 6 * VFX_FLOATS_PER_VERT);

  readonly items: CombatDrawItem[] = [];
  readonly vfx: CombatVfxQuad[] = [];

  constructor(private readonly gl: GL) {
    this.prog = new Program(gl, COMBAT_VS, COMBAT_FS);
    this.pDepth = new Program(gl, COMBAT_DEPTH_VS, COMBAT_DEPTH_FS);
    this.pVfx = new Program(gl, VFX_VS, VFX_FS);

    const built = buildAllCombatMeshes();
    this.spans = built.spans;

    this.vao = gl.createVertexArray()!;
    this.vbo = gl.createBuffer()!;
    this.ibo = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, built.verts, gl.STATIC_DRAW);
    const stride = V_FLOATS * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 36);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, built.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.vfxVao = gl.createVertexArray()!;
    this.vfxVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.vfxVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vfxVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.vfxBuf.byteLength, gl.DYNAMIC_DRAW);
    const vs = VFX_FLOATS_PER_VERT * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, vs, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, vs, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, vs, 20);
    gl.bindVertexArray(null);
  }

  clearFrame(): void {
    this.items.length = 0;
    this.vfx.length = 0;
  }

  /** Renders shadow-casting combat meshes (horses, siege engines, shields, weapons) into the shadow map. */
  drawDepth(km: M4): void {
    if (!this.items.length) return;
    const gl = this.gl;
    this.pDepth.use().m4('uView', km);
    gl.bindVertexArray(this.vao);
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (it.castShadow === false) continue;
      const sp = this.spans[it.mesh];
      if (!sp || !sp.count) continue;
      this.pDepth.m4('uModel', it.model);
      gl.drawElements(gl.TRIANGLES, sp.count, gl.UNSIGNED_INT, sp.first * 4);
    }
    gl.bindVertexArray(null);
  }

  /** Renders all opaque 3D combat props, mounts, siege engines, and projectiles. */
  drawOpaque(
    viewProj: M4,
    eye: V3,
    km: M4,
    shadowSize: number,
    atmo: TownAtmosphere,
    lampPosBuf: Float32Array,
    lampColBuf: Float32Array,
    lampCount: number,
  ): void {
    if (!this.items.length) return;
    const gl = this.gl;
    gl.disable(gl.CULL_FACE);
    this.prog
      .use()
      .m4('uView', viewProj)
      .v3('uEye', eye)
      .v3('uSunDir', atmo.sunDir)
      .v3('uSunCol', atmo.sunCol)
      .m4('uKeyMat', km)
      .v4('uKeyMap', [1 / shadowSize, 2.2, atmo.peopleLight.strength, 0])
      .i('uShadow', 0)
      .v3('uSkyTop', atmo.skyTop)
      .v3('uSkyHor', atmo.skyHor)
      .v3('uGroundAmb', atmo.groundAmb)
      .v3('uFogCol', atmo.fogCol)
      .f('uFogDensity', atmo.fogDensity)
      .f('uNight', atmo.night)
      .f('uExposure', atmo.exposure)
      .v3('uGrade', atmo.grade)
      .v4s('uLamps[0]', lampPosBuf)
      .v3s('uLampCol[0]', lampColBuf)
      .i('uLampCount', lampCount);

    gl.bindVertexArray(this.vao);
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const sp = this.spans[it.mesh];
      if (!sp || !sp.count) continue;
      this.prog.m4('uModel', it.model).v3('uTeamCol', it.teamColor).f('uFlash', it.flash ?? 0);
      gl.drawElements(gl.TRIANGLES, sp.count, gl.UNSIGNED_INT, sp.first * 4);
    }
    gl.bindVertexArray(null);
  }

  /** Renders translucent & additive 3D combat VFX (projectile streaks, muzzle flashes, explosions, smoke & fire). */
  drawVfx(viewProj: M4, camR: V3, camU: V3, eye: V3): void {
    if (!this.vfx.length) return;
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    this.pVfx.use().m4('uView', viewProj);
    gl.bindVertexArray(this.vfxVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vfxVbo);

    for (const additivePass of [false, true]) {
      let qCount = 0;
      let o = 0;
      const buf = this.vfxBuf;
      const pushVert = (x: number, y: number, z: number, u: number, v: number, c: V3, a: number) => {
        buf[o++] = x; buf[o++] = y; buf[o++] = z;
        buf[o++] = u; buf[o++] = v;
        buf[o++] = c[0]; buf[o++] = c[1]; buf[o++] = c[2]; buf[o++] = a;
      };

      for (let i = 0; i < this.vfx.length && qCount < MAX_VFX_QUADS; i++) {
        const q = this.vfx[i];
        if (Boolean(q.additive) !== additivePass) continue;
        const a = clamp(q.alpha, 0, 1);
        if (a <= 0.01) continue;

        if (q.kind === 'streak' && q.x2 !== undefined && q.y2 !== undefined && q.z2 !== undefined) {
          const sx = q.x2 - q.x, sy = q.y2 - q.y, sz = q.z2 - q.z;
          const vx = eye[0] - (q.x + q.x2) * 0.5;
          const vy = eye[1] - (q.y + q.y2) * 0.5;
          const vz = eye[2] - (q.z + q.z2) * 0.5;
          let sideX = sy * vz - sz * vy;
          let sideY = sz * vx - sx * vz;
          let sideZ = sx * vy - sy * vx;
          const sl = Math.hypot(sideX, sideY, sideZ);
          if (sl < 1e-4) continue;
          const w = (q.size * 0.5) / sl;
          sideX *= w; sideY *= w; sideZ *= w;
          // Tail (x,y,z, fade=0.05) -> Head (x2,y2,z2, fade=1.0)
          pushVert(q.x - sideX, q.y - sideY, q.z - sideZ, 0, -0.05, q.color, a);
          pushVert(q.x + sideX, q.y + sideY, q.z + sideZ, 1, -0.05, q.color, a);
          pushVert(q.x2 + sideX, q.y2 + sideY, q.z2 + sideZ, 1, -1.0, q.color, a);
          pushVert(q.x - sideX, q.y - sideY, q.z - sideZ, 0, -0.05, q.color, a);
          pushVert(q.x2 + sideX, q.y2 + sideY, q.z2 + sideZ, 1, -1.0, q.color, a);
          pushVert(q.x2 - sideX, q.y2 - sideY, q.z2 - sideZ, 0, -1.0, q.color, a);
          qCount++;
        } else {
          const r = q.size * 0.5;
          const rx = camR[0] * r, ry = camR[1] * r, rz = camR[2] * r;
          const ux = camU[0] * r, uy = camU[1] * r, uz = camU[2] * r;
          pushVert(q.x - rx - ux, q.y - ry - uy, q.z - rz - uz, 0, 0, q.color, a);
          pushVert(q.x + rx - ux, q.y + ry - uy, q.z + rz - uz, 1, 0, q.color, a);
          pushVert(q.x + rx + ux, q.y + ry + uy, q.z + rz + uz, 1, 1, q.color, a);
          pushVert(q.x - rx - ux, q.y - ry - uy, q.z - rz - uz, 0, 0, q.color, a);
          pushVert(q.x + rx + ux, q.y + ry + uy, q.z + rz + uz, 1, 1, q.color, a);
          pushVert(q.x - rx + ux, q.y - ry + uy, q.z - rz + uz, 0, 1, q.color, a);
          qCount++;
        }
      }

      if (qCount > 0) {
        gl.blendFunc(gl.SRC_ALPHA, additivePass ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf.subarray(0, qCount * 6 * VFX_FLOATS_PER_VERT));
        gl.drawArrays(gl.TRIANGLES, 0, qCount * 6);
      }
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.vbo);
    gl.deleteBuffer(this.ibo);
    gl.deleteVertexArray(this.vfxVao);
    gl.deleteBuffer(this.vfxVbo);
  }
}

export { m3t };
