import type { GL } from './gl';
import { add, lookAt, m4mul, mul, norm, ortho, sub, type M4, type V3 } from './math';

export function shadowMap(gl: GL, size: number) {
  const tex = gl.createTexture()!, fb = gl.createFramebuffer()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.NONE]);
  return { fb, tex, size };
}

// Quantize in the light's axes. Snapping only in world X/Y makes sub-pixel
// details shimmer when walking diagonally or looking down at a table.
export function nearShadowMatrix(eye: V3, at: V3, sun: V3, size: number): M4 {
  const mid = add(eye, mul(norm(sub(at, eye)), 1.8));
  const matrix = m4mul(ortho(6, 6, .1, 44), lookAt(add(mid, mul(sun, 32)), mid));
  for (const i of [12, 13]) matrix[i] = Math.round(matrix[i] * size / 2) * 2 / size;
  return matrix;
}

// Main and close-up shadow maps share the same comparison sampler state.
// The wide map retains distant occluders, including rooftops at sunset.
export const SHADOWS = /* glsl */ `
uniform highp sampler2DShadow uShadow, uNearShadow;
uniform float uNearStep;
uniform mat4 uNearMat;

float shadowAt(vec3 p, vec3 n){
  if (uKeyMap.z < .01) return 1.;
  vec4 q = uKeyMat * vec4(p + n * .019, 1.);
  vec3 c = q.xyz/q.w * .5 + .5;
  vec3 border = min(c,1.-c);
  float edge = smoothstep(.002,.043,min(min(border.x,border.y),border.z));
  float wide = 1.;
  if (edge > 0.) {
    float a = grain(gl_FragCoord.xy)*6.2831853;
    vec2 dir = vec2(cos(a),sin(a));
    float sum = 0.;
    for (int i=0; i<8; i++) {
      vec2 delta = dir * sqrt((float(i)+.5)/8.) * uKeyMap.x*uKeyMap.y;
      sum += texture(uShadow,vec3(c.xy+delta,c.z-.00049));
      dir = mat2(-.73737,.67549,-.67549,-.73737)*dir;
    }
    wide = mix(1.,sum*.125,edge);
  }
  if (uNearStep > 0.) {
    vec3 uv = (uNearMat*vec4(p+n*.0045,1.)).xyz*.5+.5;
    vec3 d = min(uv,1.-uv);
    float weight = smoothstep(.01,.14,min(min(d.x,d.y),d.z));
    if (weight > 0.) {
      uv.z -= .000057;
      vec3 off = vec3(.69*uNearStep,.69*uNearStep,0.);
      float local = .25*(texture(uNearShadow,uv+off) + texture(uNearShadow,uv-off)
                    + texture(uNearShadow,uv+vec3(-off.x,off.y,0.))
                    + texture(uNearShadow,uv+vec3(off.x,-off.y,0.)));
      wide = mix(wide,min(local,wide),weight);
    }
  }
  return mix(1.,wide,uKeyMap.z);
}
`;
