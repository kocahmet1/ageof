// Both town views use the same calibrated material maps on one WebGL context.
import { texture, type GL, type Program } from './gl';

const cache = new WeakMap<GL, Promise<Exterior>>();

export class Exterior {
  private constructor(private gl: GL, private maps: WebGLTexture[]) {}

  static load(gl: GL): Promise<Exterior> {
    const loaded = cache.get(gl);
    if (loaded) return loaded;
    const base = './assets/inside/materials/';
    const task = Promise.all([
      texture(gl, base + 'day.webp'), texture(gl, base + 'dusk.webp'),
      texture(gl, base + 'albedo.webp', 8), texture(gl, base + 'normal.webp', 8),
      texture(gl, './assets/inside/pano/cadde.webp'),
    ]).then(maps => new Exterior(gl, maps)).catch(e => { cache.delete(gl); throw e; });
    cache.set(gl, task);
    return task;
  }

  bind(): void {
    const gl = this.gl;
    this.maps.forEach((map, i) => {
      gl.activeTexture(gl.TEXTURE9 + i);
      gl.bindTexture(i === 2 || i === 3 ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, map);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  uniforms(p: Program): Program {
    return p.i('uDaySky', 9).i('uDuskSky', 10).i('uColour', 11).i('uNormal', 12).i('uTown', 13);
  }
}

export const SKY_LIGHT = /* glsl */ `
uniform sampler2D uDaySky, uDuskSky;
float daylight(vec3 sunDir) { return smoothstep(.11,.61,sunDir.z); }
// Each environment is the upper hemisphere. Rotate its sun to the light
// direction and warp elevation around it, keeping the horizon fixed.
vec3 sky(vec3 ray, vec3 sunDir) {
  float el = asin(clamp(ray.z,0.,1.)) * .63661977;
  float sun = clamp(asin(clamp(sunDir.z,0.,1.))*.63661977,.035,.96);
  float longitude = (atan(ray.y,ray.x)-atan(sunDir.y,sunDir.x))*.15915494;
  vec2 src = vec2(.5332,.06836);
  vec2 h = el < sun ? src*(el/sun) : mix(src,vec2(1.),(el-sun)/(1.-sun));
  vec2 y = clamp(1.-h,.003,.997);
  vec3 day = textureLod(uDaySky,vec2(.59473+longitude,y.x),0.).rgb;
  vec3 late = textureLod(uDuskSky,vec2(.59961+longitude,y.y),0.).rgb;
  vec3 radiance = (exp2(mix(late,day,daylight(sunDir))*6.)-1.)*.25;
  float sunDisc = max(0.,dot(ray,sunDir));
  radiance += vec3(1.,.77,.54)*(.32*pow(sunDisc,130.)+7.*pow(sunDisc,8200.));
  vec3 night = vec3(.004,.009,.022) + radiance*vec3(.018,.034,.075);
  return mix(radiance,night,uNight);
}
`;

export const SURFACE_DETAIL = /* glsl */ `
uniform highp sampler2DArray uColour, uNormal;
// Cotangent frame from the actual projection, including flipped map axes.
void detail(vec3 map, vec3 dx, vec3 dy, inout vec3 albedo, inout vec3 n,
            inout float gloss, float colourStrength, float depth) {
  vec3 tint = texture(uColour,map).rgb*2.;
  vec3 sampleN = texture(uNormal,map).rgb;
  albedo *= mix(vec3(1.),clamp(tint*tint,vec3(.23),vec3(1.9)),colourStrength);
  gloss *= clamp(1.75 - sampleN.b*1.55,.28,1.32);
  vec3 a = cross(dy,n), b = cross(n,dx);
  vec2 u = dFdx(map.xy), v = dFdy(map.xy);
  vec3 x = a*u.x+b*v.x, y = a*u.y+b*v.y;
  float scale = inversesqrt(max(1.e-18,max(dot(x,x),dot(y,y))));
  vec2 slope = (sampleN.xy - vec2(.502))*vec2(2.,-2.);
  n = normalize(n + (x*slope.x + y*slope.y)*scale*depth);
}

`;

export const REFLECTIONS = /* glsl */ `
uniform sampler2D uTown;
// Project reflections onto the same cylindrical street panorama as the windows
// in the rooms. Rough surfaces sample a lower resolution of the surroundings.
vec3 reflected(vec3 r, float height, float mip, vec3 sunDir) {
  float az = atan(-r.y,r.x)*.15915494;
  float el = asin(clamp(r.z,-1.,1.)) + (height-1.6)*.02;
  vec2 coords = vec2(az, clamp(.607-1.023*el,.012,.988));
  vec3 street = textureLod(uTown,coords,mip).rgb;
  street *= street * mix(vec3(.83,.81,.77),vec3(.032,.054,.125),uNight);
  return mix(street,sky(r,sunDir),smoothstep(.19,.47,el));
}

`;
