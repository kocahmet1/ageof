import { SHADOWS } from './Shadows';
import { SKY_LIGHT, SURFACE_DETAIL, REFLECTIONS } from './Exterior';
// WebGL2 shaders for the continuous 3D city view: atmospheric sky dome, 26 procedural
// Anatolian town materials, textured 16-tile town ground, flowing stream water, and shadow depth.

const COMMON = /* glsl */ `
float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float hash2(vec2 p){ p = fract(p * vec2(0.3183099, 0.3678794) + 0.1); p *= 17.0; return fract(p.x * p.y * (p.x + p.y)); }
float vnoise(vec2 x){
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
             mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * vnoise(p); p = p * 2.03 + vec2(17.1, 31.7); a *= 0.5; }
  return v;
}
vec3 tonemap(vec3 c, float exposure, vec3 grade){
  c *= exposure * grade;
  c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  c = mix(vec3(l), c, 1.04);
  return c + (grain(gl_FragCoord.xy + 17.0) - 0.5) / 255.0;
}
`;

const CITY_LIGHT = /* glsl */ `
uniform vec3 uEye;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform mat4 uKeyMat;
uniform vec4 uKeyMap;         // invShadowSize, softness, strength, unused
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform vec3 uGroundAmb;
uniform vec3 uFogCol;
uniform float uFogDensity;
uniform float uNight;
uniform float uExposure;
uniform vec3 uGrade;
uniform vec4 uLamps[12];      // xyz = world pos, w = radius
uniform vec3 uLampCol[12];    // rgb intensity
uniform int uLampCount;

vec3 hemiAmbient(vec3 n){
  float up = n.z * 0.5 + 0.5;
  vec3 sky = mix(uSkyHor, uSkyTop, pow(max(n.z, 0.0), 0.65));
  return mix(uGroundAmb, sky, smoothstep(0.0, 1.0, up));
}

${SHADOWS}
vec3 streetLamps(vec3 p, vec3 n){
  if (uNight < 0.04 || uLampCount <= 0) return vec3(0.0);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    if (i >= uLampCount) break;
    vec3 d = uLamps[i].xyz - p;
    float r = uLamps[i].w;
    float d2 = dot(d, d);
    if (d2 > r * r) continue;
    float dist = sqrt(d2);
    vec3 L = d / max(dist, 0.001);
    float ndl = max(dot(n, L), 0.14);
    float att = smoothstep(r, r * 0.15, dist) / (1.0 + d2 * 0.11);
    sum += uLampCol[i] * (ndl * att);
  }
  return sum * uNight;
}

vec3 applyFog(vec3 col, vec3 p){
  float dist = length(p - uEye);
  float f = 1.0 - exp(-dist * dist * uFogDensity * uFogDensity);
  float heightFade = exp(-max(p.z, 0.0) * 0.025);
  return mix(col, uFogCol, clamp(f * (0.45 + 0.55 * heightFade), 0.0, 0.94));
}
`;

// ------------------------------------------------------------------ Sky Dome
export const TOWN_SKY_VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vNdc;
void main(){
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vNdc = pos;
  gl_Position = vec4(pos, 0.9999, 1.0);
}`;

export const TOWN_SKY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 oC;
${COMMON}
uniform vec3 uCamF, uCamR, uCamU;
uniform float uTanHalf, uAspect, uTime, uNight, uWarm, uExposure;
uniform vec3 uSunDir, uSkyTop, uSkyHor, uGroundAmb, uGrade;
${SKY_LIGHT}

void main(){
  vec3 d = normalize(uCamF + uCamR * (vNdc.x * uTanHalf * uAspect) + uCamU * (vNdc.y * uTanHalf));
  vec3 c = mix(uSkyHor,sky(d,uSunDir),smoothstep(-.04,.145,d.z));
  c = mix(c,uGroundAmb*.75,1.-smoothstep(-.23,0.,d.z));

  // Stars & moon at night
  if (uNight > 0.28 && d.z > 0.04) {
    float nAmt = smoothstep(0.28, 0.82, uNight);
    vec2 sp = vec2(atan(d.y, d.x), asin(clamp(d.z, -1.0, 1.0))) * 150.0;
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    float h = hash2(cell);
    if (h > 0.987) {
      float tw = 0.65 + 0.35 * sin(uTime * 2.5 + h * 190.0);
      float star = smoothstep(0.26, 0.02, length(f)) * smoothstep(0.04, 0.28, d.z);
      c += vec3(0.85, 0.90, 1.0) * star * tw * nAmt * 1.6;
    }
    vec3 moonDir = normalize(vec3(-0.42, 0.55, 0.68));
    float ma = dot(d, moonDir);
    c += vec3(0.45, 0.55, 0.75) * (0.25 * pow(max(ma, 0.0), 32.0) + 1.8 * smoothstep(0.9985, 0.9993, ma)) * nAmt;
  }

  oC = vec4(tonemap(c, uExposure, uGrade), 1.0);
}`;

// ------------------------------------------------------------------ 3D Town Meshes (Static & Instanced)
export const TOWN_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNor;     // xyz normal, w wind-sway
layout(location=2) in vec2 aUV;
layout(location=3) in vec4 aCol;     // rgb sRGB, a par
layout(location=4) in vec4 aMeta;    // x mat/255, y seed, z ao, w lit
layout(location=5) in vec4 aInstPos; // xyz translation, w scale
layout(location=6) in vec2 aInstRot; // x yawRad, y clipZ (>0 clips above clipZ for construction)

uniform mat4 uView;
uniform float uTime;

out vec3 vP, vN;
out vec2 vUV;
out vec4 vCol;
out vec4 vMeta;
flat out float vClipZ;

void main(){
  float yaw = aInstRot.x;
  float cy = cos(yaw), sy = sin(yaw);
  float sc = aInstPos.w;
  vec3 lp = aPos * sc;
  vec3 wp = vec3(lp.x * cy - lp.y * sy, lp.x * sy + lp.y * cy, lp.z) + aInstPos.xyz;
  // Gentle breeze on leaves, flags and tall grass
  float sway = max(aNor.w, 0.0);
  if (sway > 0.05) {
    float ph = uTime * 2.1 + wp.x * 0.45 + wp.y * 0.37 + wp.z * 0.3;
    wp.x += sin(ph) * 0.045 * sway;
    wp.y += cos(ph * 0.83 + 1.1) * 0.035 * sway;
  }
  // The fountain jets use the fabric material in the source mesh.
  if (int(aMeta.x * 255. + .5) == 15 && length(aInstPos.xy-vec2(-1.,-3.)) < .5) {
    float r = length(lp.xy);
    float q = clamp(r < 1. ? r/.75 : (3.52-r)/1.9,0.,1.);
    wp.z += .17*q*(1.-q)*sin(uTime*3.7 + wp.x*.8 + wp.y*.4 - q*3.);
  }
  vec3 wn = vec3(aNor.x * cy - aNor.y * sy, aNor.x * sy + aNor.y * cy, aNor.z);
  vP = wp;
  vN = wn;
  vUV = aUV;
  vCol = aCol;
  vMeta = aMeta;
  vClipZ = aInstRot.y;
  gl_Position = uView * vec4(wp, 1.0);
}`;

export const TOWN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vP, vN;
in vec2 vUV;
in vec4 vCol;
in vec4 vMeta;
flat in float vClipZ;
out vec4 oC;

${COMMON}
${CITY_LIGHT}

${SKY_LIGHT}
${REFLECTIONS}
${SURFACE_DETAIL}
uniform sampler2D uAtlas;
uniform float uTime;

void main(){
  if (vClipZ > 0.0 && vP.z > vClipZ) discard;
  int mat = int(vMeta.x * 255.0 + 0.5);
  vec3 n = normalize(vN);
  // Fix inward-wound geo.py box faces and double-sided thin surfaces; keep canopy spherical normals on LEAF (8)
  if (!gl_FrontFacing && mat != 8) n = -n;
  vec3 ng = n;
  vec3 v = normalize(uEye - vP);
  float dist = length(uEye - vP);
  float near = 1.-smoothstep(12.,55.,dist);

  vec3 c = vCol.rgb * vCol.rgb;
  float par = vCol.a;
  float sd = vMeta.y;
  float ao = vMeta.z;
  float lit = vMeta.w;
  vec2 uv = vUV;
  vec3 dx = dFdx(vP), dy = dFdy(vP);

  float F0 = 0.03;
  float rough = 0.78;
  float trans = 0.0;
  vec3 emissive = vec3(0.0);

  if (mat == 12 || mat == 25) {
    // TEX (shop/civic signs, clock face) & FLAGM (Turkish flags)
    vec3 t = texture(uAtlas, uv).rgb;
    c = t * t;
    if (mat == 25) trans = 0.35;
    else { F0 = 0.04; rough = 0.45; }
  } else if (mat == 1 || mat == 24) {
    // PLASTER & SMOOTHPL
    if (near > 0.01) {
      vec2 p = uv + vec2(sd * 37.0, 0.0);
      float f1 = vnoise(p * 0.45) - 0.5;
      float sp = vnoise(p * 11.0) - 0.5;
      float st = smoothstep(0.45, 0.85, vnoise(vec2(p.x * 2.4, p.y * 0.14)));
      vec3 weathered = c * (1.0 + 0.26 * par * f1 + 0.08 * sp * (0.4 + par));
      weathered = mix(weathered, weathered * vec3(0.55, 0.51, 0.45), st * par * 0.55);
      float damp = exp(-max(vP.z, 0.0) / 0.55) * (0.35 + 0.65 * vnoise(vec2(p.x * 1.4, p.y * 2.0)));
      weathered = mix(weathered, vec3(0.14, 0.12, 0.09), damp * (0.18 + 0.35 * par));
      c = mix(c, weathered, near);
    }
  } else if (mat == 2 || mat == 17) {
    // BRICK (2) & BRIQ (17)
    float bw = (mat == 2) ? 0.30 : 0.40;
    float rv = uv.y / 0.20 + sd * 7.0;
    float iv = floor(rv), fv = rv - iv;
    float ru = uv.x / bw + 0.5 * mod(iv, 2.0) + sd * 23.0;
    float iu = floor(ru), fu = ru - iu;
    float hh = hash2(vec2(iu, iv) + sd * 13.0);
    vec3 b = c * (0.74 + 0.46 * hh);
    float mortar = (fv < 0.11 || fu < 0.06) ? 1.0 : 0.0;
    vec3 mc = (mat == 2) ? vec3(0.42, 0.39, 0.35) : c * 0.62;
    c = mix(c * 0.88, mix(b, mc, mortar), near);
  } else if (mat == 3) {
    // TILE (Anatolian terracotta roof tiles)
    float ru = (uv.x + sd * 29.0) / 0.25;
    float rv = uv.y / 0.38;
    float iu = floor(ru), iv = floor(rv);
    float fu = fract(ru), fv = fract(rv);
    float hh = hash2(vec2(iu, iv) + sd * 19.0);
    vec3 tc = c * (0.76 + 0.46 * hh);
    float wave = 0.62 + 0.38 * sin(fu * 6.2831853);
    float stepShadow = 0.65 + 0.35 * smoothstep(1.0, 0.82, fv);
    tc *= wave * stepShadow;
    float moss = smoothstep(0.55, 0.85, vnoise(uv * 0.6 + sd * 41.0));
    tc = mix(tc, vec3(0.09, 0.075, 0.05), moss * par * 0.5);
    c = mix(c * 0.78, tc, near);
  } else if (mat == 4) {
    // CONC
    if (near > 0.01) {
      vec2 p = uv + vec2(sd * 53.0, 0.0);
      float f = vnoise(p * 0.7) - 0.5;
      float g = vnoise(p * 12.0) - 0.5;
      float seam = step(fract(uv.y / 0.55), 0.04) * 0.12;
      c = mix(c, c * (1.0 + 0.34 * f * (0.5 + par) + 0.10 * g) * (1.0 - seam), near);
    }
  } else if (mat == 6) {
    // GLASS (windows with curtains, sky reflections & warm night glow)
    vec3 dk = vec3(0.022, 0.030, 0.038);
    if (par > 0.02) {
      float parallax = dot(v.xy,vec2(n.y,-n.x))*.13/max(.26,abs(dot(n,v)));
      float fold = .63 + .22*sin((uv.x-parallax)*34. + vnoise(uv*2.5)*3.);
      c = mix(dk, c * fold * 0.72, par * 0.75);
    } else {
      c = dk;
    }
    F0 = 0.10;
    rough = 0.12;
    if (lit > 0.1 && uNight > 0.05) {
      float fold = 0.76 + 0.24 * sin(uv.x * 22.0 + sd * 19.0);
      float nGlow = smoothstep(0.08, 0.62, uNight) * lit;
      vec3 warmWin = mix(vec3(1.0, 0.70, 0.32), vec3(1.0, 0.86, 0.58), sd);
      emissive += warmWin * nGlow * (0.65 + 0.55 * fold);
    }
  } else if (mat == 7) {
    // PAINT (cars, doors, trim)
    F0 = 0.06;
    rough = 0.18;
    float dust = vnoise(vP.xy * 2.2 + sd * 31.0);
    c = mix(c, vec3(0.24, 0.21, 0.17), par * 0.22 * dust);
  } else if (mat == 8 || mat == 19 || mat == 23) {
    if (mat == 8) {
      float x = abs(uv.x-.5);
      float edge = sqrt(max(0.,uv.y*(1.-uv.y))) * (.85-.51*uv.y) + .027*sin(uv.y*58.+sd*6.);
      if (x > mix(edge,.5*(1.-uv.y),smoothstep(7.,36.,dist))) discard;
      c *= (.48 + .34*sd) * (1.+.32*exp(-x*115.) + .13*smoothstep(.89,.99,cos((uv.y-x*.66)*55.)));
      n = normalize(n + vec3(.15*sign(uv.x-.5),.08*sin(uv.y*4.),0.));
      ao *= .5+.5*smoothstep(-.5,.95,n.z);
    }
    // LEAF (8), GRASS (19), STRAW (23)
    float var = 0.80 + 0.38 * hash2(floor(vP.xy * 4.0) + sd * 27.0);
    c *= mix(1.0, var, 0.55);
    trans = 0.34;
    rough = 0.88;
  } else if (mat == 9) {
    // WOOD
    float pw = par > 0.01 ? par : 0.16;
    float ru = uv.x / pw + sd * 21.0;
    float iu = floor(ru), fu = fract(ru);
    float hh = hash2(vec2(iu, 3.0) + sd * 7.0);
    float g = vnoise(vec2(uv.x * 24.0, uv.y * 1.6 + hh * 20.0));
    vec3 w = c * (0.72 + 0.45 * hh) * (0.84 + 0.30 * g);
    if (fu < 0.08) w *= 0.45;
    c = mix(c * 0.88, w, near);
  } else if (mat == 10) {
    // CORR (corrugated sheet metal)
    float ph = uv.x / 0.22 * 6.2831853;
    c *= mix(1.0, 0.82 + 0.18 * sin(ph), near);
    float rust = smoothstep(0.62 - 0.22 * par, 0.82 - 0.22 * par, vnoise(uv * 1.1 + sd * 41.0)) * min(1.0, par * 1.4);
    c = mix(c, vec3(0.22, 0.085, 0.035), rust * near);
    F0 = 0.05;
    rough = 0.34;
  } else if (mat == 11 || mat == 13) {
    // STONE & RUBBLE
    float rv = uv.y / 0.36 + sd * 3.0;
    float iv = floor(rv), fv = fract(rv);
    float ru = uv.x / 0.68 + hash2(vec2(3.0, iv) + sd * 11.0);
    float iu = floor(ru), fu = fract(ru);
    float hh = hash2(vec2(iu, iv) + sd * 17.0);
    vec3 st = c * (0.80 + 0.36 * hh) * (0.90 + 0.18 * vnoise(uv * 3.2));
    if (fv < 0.06 || fu < 0.04) st *= 0.56;
    c = mix(c * 0.9, st, near);
  } else if (mat == 14) {
    vec2 xy = vP.xy;
    float ripple = vnoise(xy*4.3+uTime*vec2(.85,.36))-.5;
    float wave = vnoise(xy*8.1-uTime*vec2(.73,1.2))-.5;
    n = normalize(vec3(.18*ripple, .16*wave, 1.));
    ng = vec3(0.,0.,1.);
    rough = .16;
    c = vec3(.021,.115,.128) * (.88+.45*wave);
  } else if (mat == 15 && length(vP.xy-vec2(-1.,-3.)) < 4.) {
    float r = length(vP.xy-vec2(-1.,-3.));
    float flow = r < 1. ? r/.75 : (3.52-r)/1.9;
    float spray = vnoise(vec2(11.*vP.x, (flow-uTime*1.12)*16.));
    c = vec3(.24,.45,.51)*(.42+spray);
    emissive = sky(reflect(-v,n),uSunDir)*(.17+.43*spray);
    rough = .24;
  } else if (mat == 15) {
    // FABRIC (striped market awnings & laundry)
    if (par > 0.01) {
      float k = floor(uv.x / par + 100.0);
      if (mod(k, 2.0) > 0.5) c = vec3(0.80, 0.79, 0.75);
    }
    trans = 0.28;
  } else if (mat == 16) {
    // LEAD (mosque domes)
    float fu = fract(uv.x), fv = fract(uv.y);
    float seam = (fu < 0.09) ? 0.68 : (fu < 0.17 ? 1.16 : 1.0);
    if (fv < 0.06) seam *= 0.78;
    c *= mix(1.0, seam, near);
    F0 = 0.07;
    rough = 0.30;
  } else if (mat == 18) {
    // SOLAR
    float fu = fract(uv.x / 0.11);
    c = (fu < 0.12) ? vec3(0.06, 0.07, 0.09) : vec3(0.014, 0.022, 0.052);
    F0 = 0.12;
    rough = 0.16;
  } else if (mat == 20) {
    // METAL
    F0 = 0.22;
    rough = 0.24;
  } else if (mat == 21) {
    // BARK
    c *= mix(1.0, 0.66 + 0.62 * vnoise(vec2(uv.x * 8.0, uv.y * 2.0 + sd * 17.0)), near);
  }

  // Non-glass emissive fixtures (streetlamp globes, floodlights, vehicle headlights/taillights)
  if (mat != 6 && lit > 0.1 && uNight > 0.05) {
    float e = smoothstep(0.06, 0.45, uNight) * lit;
    emissive += max(c, vec3(0.85, 0.72, 0.42)) * e * 3.8;
  }

  if (near > .01 && (mat == 1 || mat == 2 || mat == 3 || mat == 4 || mat == 9 ||
      mat == 11 || mat == 13 || mat == 17 || mat == 21 || mat == 24)) {
    vec2 wall = vec2(dot(vP.xy,abs(n.yx)),vP.z);
    vec2 q = abs(n.z) > .6 ? vP.xy : wall;
    bool roof = mat == 3 && abs(n.z) > .45;
    vec3 cover = roof ? vec3(q*.47,6.) : mat == 21 ? vec3(uv*vec2(.97,.63),5.) :
      mat == 9 ? vec3(uv*vec2(.79,1.15),4.) : (mat == 11 || mat == 13) ? vec3(q*.31,7.) :
      (mat == 1 || mat == 24) ? vec3(q*.54,2.) : vec3(q*.44,3.);
    float gloss = 1.-rough;
    detail(cover,dx,dy,c,n,gloss,(roof || mat == 9 || mat == 21 ? .86 : .60)*near,near*.86);
    rough = clamp(1.-gloss,.27,.97);
    float damp = 1.-smoothstep(.025,.44+.35*vnoise(wall),vP.z);
    c *= 1.-damp*.28;
  }

  // Construction top cut highlight
  if (vClipZ > 0.0 && vP.z > vClipZ - 0.14) {
    c = mix(c, vec3(0.45, 0.42, 0.38), 0.7);
  }

  // Lighting: sun + real-time shadow map + hemisphere sky ambient + streetlamps + Fresnel specular
  float ndl = dot(n, uSunDir);
  float sh = (ndl > 0.0 || trans > 0.0) ? shadowAt(vP, ng) : 0.0;
  vec3 sunDiff = uSunCol * max(ndl, 0.0) * sh;
  if (trans > 0.0) {
    // Warm sunlit translucency through leaves, flags, and market awnings
    sunDiff += uSunCol * max(-ndl, 0.0) * trans * (0.45 + 0.55 * sh);
  }
  vec3 amb = hemiAmbient(n) * ao * mix(.73,1.,uNight);
  vec3 lampLight = streetLamps(vP, n);
  vec3 col = c * (amb + sunDiff + lampLight);

  // GGX-style specular highlight + sky reflection
  vec3 h = normalize(uSunDir + v);
  float nh = max(dot(n, h), 0.0);
  float a2 = rough * rough * rough * rough;
  float D = a2 / (3.14159265 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  float F = F0 + (1.0 - F0) * pow(1.0 - max(dot(h, v), 0.0), 5.0);
  col += min(D, 14.0) * F * 0.25 * uSunCol * max(ndl, 0.0) * sh;

  float fr = F0 + (1.0 - F0) * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 refl = reflect(-v, n);
  vec3 env = mix(uGroundAmb, mix(uSkyHor, uSkyTop, pow(max(refl.z, 0.0), 0.6)), smoothstep(-0.1, 0.2, refl.z));
  if (mat == 6 || mat == 7 || mat == 18 || mat == 20 || mat == 14) {
    vec3 r = refl;
    if (mat == 14) {
      r.xy += .09*vec2(sin(vP.y*18.+uTime),sin(vP.x*15.-uTime*2.));
      col *= .70;
      fr = .11 + .82*fr;
      rough = .17;
    }
    env = reflected(normalize(r),vP.z,1.+rough*5.,uSunDir);
    if (mat == 6) fr += .09;
  }
  col += env * fr * (1.0 - rough) * .85;
  col += emissive;

  col = applyFog(col, vP);
  oC = vec4(tonemap(col, uExposure, uGrade), 1.0);
}`;

// ------------------------------------------------------------------ 3D Ground (16-tile g_i_j.webp + Meadow Skirt)
export const TOWN_GROUND_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
uniform mat4 uView;
out vec3 vP, vN;
void main(){
  vP = aPos;
  vN = aNor;
  gl_Position = uView * vec4(aPos, 1.0);
}`;

export const TOWN_GROUND_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec3 vP, vN;
out vec4 oC;

${COMMON}
${CITY_LIGHT}

${SURFACE_DETAIL}
uniform sampler2DArray uGround; // 16 layers = 4x4 of g_i_j.webp covering [-150, +149.2]m
uniform sampler2D uMeadow;      // m_grass.webp for countryside skirt beyond [-150, +149.2]m
uniform vec4 uCars[6];          // xy = headlight pos, zw = forward dir (night pools)
uniform int uCarCount;

void main(){
  vec3 n = normalize(vN);
  vec2 g = (vP.xy + 150.0) / 74.8; // 34 tiles * 2.2m = 74.8m per block
  vec2 dgx = dFdx(g), dgy = dFdy(g);

  // Countryside grass outside the 136x136 tile town plan
  vec3 meadow = texture(uMeadow, vP.xy * 0.042).rgb;
  meadow = pow(meadow, vec3(2.2));
  // Subtle large-scale Anatolian field variation outside town
  float patchN = fbm2(vP.xy * 0.015 + 3.7);
  meadow *= mix(vec3(0.86, 0.90, 0.78), vec3(1.12, 1.05, 0.86), patchN);

  vec3 al = meadow;
  // Blend town baked ground seamlessly over a 4m border
  float rim = min(min(vP.x + 150.0, 149.2 - vP.x), min(vP.y + 150.0, 149.2 - vP.y));
  if (rim > -1.0) {
    vec2 cell = clamp(floor(g), vec2(0.0), vec2(3.0));
    vec2 uv = clamp(g - cell, vec2(0.0005), vec2(0.9995));
    float layer = cell.y * 4.0 + cell.x;
    vec3 townG = textureGrad(uGround, vec3(uv, layer), dgx, dgy).rgb;
    townG = pow(townG, vec3(2.2));
    al = mix(meadow, townG, smoothstep(0.0, 4.5, rim));
  }

  vec3 ng = n;
  vec2 xy = vP.xy;
  bool paved = xy.x > -40. && xy.x < 26. && xy.y > -35. && xy.y < 15.2;
  bool asphalt = abs(xy.y-22.) < 4.18 || abs(xy.x-32.) < 3.46 ||
                   abs(xy.x+46.)<2.34 || abs(xy.y+39.)<2.28;
  vec3 surface = paved ? vec3(xy*.25,0.) : asphalt ? vec3(xy/5.8,1.) : vec3(xy/3.4,3.);
  float gloss = paved ? .11 : .055;
  detail(surface,dFdx(vP),dFdy(vP),al,n,gloss,paved ? .92 : .72,.92);
  al *= .84 + .11*vnoise(xy*.74) + .08*vnoise(xy*.21);

  // Darken wet stream bed slightly where terrain dips below z = -0.15
  if (vP.z < -0.08) {
    al *= mix(1.0, 0.55, smoothstep(-0.08, -0.75, vP.z));
  }

  // Baked g_i_j already has moderate daytime brightness (~0.6-0.9); keep albedo balanced with live sun+shadows
  float ndl = max(dot(n, uSunDir), 0.0);
  float sh = shadowAt(vP, ng);
  vec3 amb = hemiAmbient(n)*.67;
  vec3 lampLight = streetLamps(vP, n);

  // Moving car headlights on the road at night
  if (uNight > 0.08 && uCarCount > 0) {
    for (int i = 0; i < 6; i++) {
      if (i >= uCarCount) break;
      vec2 toP = vP.xy - uCars[i].xy;
      float fwd = dot(toP, uCars[i].zw);
      if (fwd > 0.0 && fwd < 16.0) {
        float side = abs(toP.x * uCars[i].w - toP.y * uCars[i].z);
        float cone = smoothstep(1.2 + fwd * 0.28, 0.3, side) * smoothstep(16.0, 1.0, fwd);
        lampLight += vec3(1.1, 0.98, 0.76) * cone * 0.9 * uNight;
      }
    }
  }

  vec3 col = al * (amb * 0.95 + uSunCol * ndl * sh * 0.72 + lampLight);
  col = applyFog(col, vP);
  oC = vec4(tonemap(col, uExposure, uGrade), 1.0);
}`;

// ------------------------------------------------------------------ Flowing Stream Water
export const TOWN_WATER_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uView;
out vec3 vP;
void main(){
  vP = aPos;
  gl_Position = uView * vec4(aPos, 1.0);
}`;

export const TOWN_WATER_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vP;
out vec4 oC;
${COMMON}
${CITY_LIGHT}
${SKY_LIGHT}
${REFLECTIONS}
uniform float uTime;

void main(){
  vec2 p = vP.xy;
  float a1 = vnoise(vec2(p.x * 1.4 + uTime * 0.55, p.y * 2.1 - uTime * 0.85));
  float a2 = vnoise(vec2(p.x * 3.8 - uTime * 0.9, p.y * 4.2 - uTime * 1.3));
  vec3 n = normalize(vec3((a1 - 0.5) * 0.22 + (a2 - 0.5) * 0.16, (a2 - 0.5) * 0.22 - (a1 - 0.5) * 0.15, 1.0));
  vec3 v = normalize(uEye - vP);
  float fr = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 base = mix(vec3(0.04, 0.075, 0.07), vec3(0.09, 0.13, 0.10), a1);
  vec3 refl = reflect(-v, n);
  vec3 skyR = reflected(refl,vP.z,2.4,uSunDir);
  vec3 h = normalize(uSunDir + v);
  float spec = pow(max(dot(n, h), 0.0), 180.0) * 1.8 * (1.0 - uNight);
  vec3 col = mix(base * (hemiAmbient(n) + uSunCol * 0.35), skyR, clamp(fr * 1.15, 0.12, 0.88)) + uSunCol * spec;
  col = applyFog(col, vP);
  oC = vec4(tonemap(col, uExposure, uGrade), 0.86);
}`;

// ------------------------------------------------------------------ Shadow Depth Pass for Town Meshes
export const TOWN_DEPTH_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=5) in vec4 aInstPos;
layout(location=6) in vec2 aInstRot;
uniform mat4 uView;
out float vZ;
flat out float vClipZ;
void main(){
  float yaw = aInstRot.x, cy = cos(yaw), sy = sin(yaw), sc = aInstPos.w;
  vec3 lp = aPos * sc;
  vec3 wp = vec3(lp.x * cy - lp.y * sy, lp.x * sy + lp.y * cy, lp.z) + aInstPos.xyz;
  vZ = wp.z;
  vClipZ = aInstRot.y;
  gl_Position = uView * vec4(wp, 1.0);
}`;

export const TOWN_DEPTH_FS = /* glsl */ `#version 300 es
precision highp float;
in float vZ;
flat in float vClipZ;
out vec4 o;
void main(){
  if (vClipZ > 0.0 && vZ > vClipZ) discard;
  o = vec4(1.0, 0.0, 0.0, 1.0);
}`;
