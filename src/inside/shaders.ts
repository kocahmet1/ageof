import { SHADOWS } from './Shadows';
// Shaders of the close-up view. Rooms carry light that was worked out beforehand; sun, lamps' shadows and people are live.

export const LIGHT = /* glsl */ `
uniform vec3 uEye;
uniform float uFirstPerson;
uniform vec4 uKey;            // direction to the sun (w = 0) or position of the lamp (w = 1)
uniform vec3 uKeyCol;
uniform mat4 uKeyMat;
uniform vec4 uKeyMap;         // texel, softness, strength of shadow, lamp reach
uniform float uExposure;
uniform vec3 uGrade;
uniform vec4 uWalls[5];        // the room's walls and ceiling: inward normal, distance
float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
// what comes right before the camera dissolves, so that nobody's back fills the picture
void clearView(vec3 p, float a, float b){ if (uFirstPerson > 0.5) return; if (smoothstep(a, b, length(uEye - p)) < grain(gl_FragCoord.xy) * 0.98 + 0.01) discard; }
// sunlight does not creep round the corner where a wall meets the next
float corner(vec3 p){ float s = 1.0; if (uKey.w < 0.5) for (int i = 0; i < 5; i++) if (dot(uWalls[i].xyz, uKey.xyz) < -0.05) { float d = dot(uWalls[i].xyz, p) - uWalls[i].w; if (d > -0.004) s *= smoothstep(0.04, 0.075, d); } return s; }
vec3 keyDir(vec3 p){ return uKey.w > 0.5 ? normalize(uKey.xyz - p) : uKey.xyz; }
float keyFall(vec3 p){ if (uKey.w < 0.5) return 1.0; vec3 d = uKey.xyz - p; float r2 = dot(d, d); return 1.0 / (0.35 + r2) * (1.0 - smoothstep(0.3, 1.0, r2 / (uKeyMap.w * uKeyMap.w))); }
${SHADOWS}
vec3 finish(vec3 c){
  c *= uExposure * uGrade;
  c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  float l = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(vec3(l), c, 1.03);
  return c + (grain(gl_FragCoord.xy + 17.0) - 0.5) / 255.0;
}
`;

// ---------------------------------------------------------------- rooms
export const ROOM_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aNor; layout(location=2) in vec2 aUV;
layout(location=3) in vec4 aTint; layout(location=4) in vec4 aDay; layout(location=5) in vec4 aNight;
uniform mat4 uView, uModel; uniform float uBaked, uBase; uniform vec3 uSwap[4];
out vec3 vP, vN, vDay, vNight, vSwap; out vec2 vUV; out vec4 vTint; flat out float vLayer;
void main(){ vec4 p = uModel * vec4(aPos, 1.0); vP = p.xyz; vN = mat3(uModel) * aNor.xyz; vSwap = uSwap[int(aNor.w * 127.0 + 0.5)]; vUV = aUV; vTint = aTint;
  // the texture layer rides in the alpha of the daylight, the gloss in the alpha of the tint
  vLayer = floor(aDay.a * 255.0 + 0.5); if (vLayer < 200.0) vLayer += uBase; vDay = uBaked > 0.5 ? aDay.rgb * aDay.rgb * 4.0 : aDay.rgb; vNight = aNight.rgb * aNight.rgb * 4.0; gl_Position = uView * p; }`;

export const ROOM_FS = /* glsl */ `#version 300 es
precision highp float; precision highp sampler2DArray; precision highp int;
in vec3 vP, vN, vDay, vNight, vSwap; in vec2 vUV; in vec4 vTint; flat in float vLayer; out vec4 oC;
${LIGHT}
uniform sampler2DArray uTex, uHeight; uniform sampler2D uPano; uniform vec4 uPanoAt; uniform vec3 uPanoLight; uniform float uPanoYaw; uniform sampler2D uScreen; uniform sampler2D uUnder; uniform vec4 uUnderBox;
uniform vec2 uMix;           // how much daylight, how much lamplight
uniform vec3 uProbe[6]; uniform float uBaked, uGlow, uAlpha, uNear; uniform vec3 uWash;
uniform float uPick;
vec3 probe(vec3 n){ vec3 q = n * n; return q.x * (n.x > 0.0 ? uProbe[0] : uProbe[1]) + q.y * (n.y > 0.0 ? uProbe[2] : uProbe[3]) + q.z * (n.z > 0.0 ? uProbe[4] : uProbe[5]); }
void main(){
  if (vP.z > 0.25) clearView(vP, 0.35 + uNear, 0.95 + uNear * 1.3);
  int layer = int(vLayer + 0.5); vec3 n = normalize(vN), v = normalize(uEye - vP);
  if (layer == 251) { // the town outside: a picture taken all round, laid on the ground and on a far wall
    vec3 q; if (uPanoAt.w < 0.5) q = normalize(vP - vec3(uPanoAt.xy, uPanoAt.z)); // out of doors the picture lies on ground and house fronts
    else { vec3 d = -v; vec2 o = uEye.xy - uPanoAt.xy; float a = dot(d.xy, d.xy), b = dot(o, d.xy), c = dot(o, o) - uPanoAt.w * uPanoAt.w; float t = (-b + sqrt(max(b * b - a * c, 0.0))) / max(a, 1e-5); q = normalize(vec3(o, uEye.z - uPanoAt.z) + d * t); }
    float az = atan(-q.y, q.x) + uPanoYaw, el = asin(q.z); vec2 w = vec2(az / 6.2831853, 1.0 - (0.593412 - el) / 0.977384); vec2 gx = dFdx(w), gy = dFdy(w); gx.x -= floor(gx.x + 0.5); gy.x -= floor(gy.x + 0.5);
    vec3 s = textureGrad(uPano, vec2(w.x, clamp(w.y, 0.004, 0.996)), gx, gy).rgb; s = pow(pow(s, vec3(2.2)) * uPanoLight * uGrade, vec3(1.0 / 2.2)); oC = vec4(s + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0); return; }
  vec4 t = vec4(1.0, 1.0, 1.0, 0.5); if (layer < 200) { vec3 q = vec3(vUV, vLayer); t = vec4(texture(uTex, q).rgb, texture(uHeight, q).r); } float glow = 0.0;
  if (layer == 255) { // the television
    vec3 s = texture(uScreen, vUV).rgb; float fr = pow(1.0 - max(dot(n, v), 0.0), 5.0); vec3 c = s * s * 1.35 + 0.05 * fr; oC = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0); return; }
  if (layer == 253) { t = vec4(1.0, 1.0, 1.0, 0.5); glow = 1.0; }
  if (layer == 252) { t = vec4(1.0, 1.0, 1.0, 0.5); }
  vec3 al = t.rgb * t.rgb * vTint.rgb * vTint.rgb * uWash * vSwap; float gloss = vTint.a;
  // Relief from the height map, fading before the distant mip levels.
  { vec3 dx = dFdx(vP), dy = dFdy(vP); float h = t.a * 0.0056; float hx = dFdx(h), hy = dFdy(h); vec3 r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1); vec3 g = sign(det) * (hx * r1 + hy * r2); float ad = abs(det); if (ad > 1e-12) n = normalize(ad * n - g * (1. - smoothstep(2.0, 9.0, length(uEye - vP)))); }
  vec3 amb = uBaked > 0.5 ? vDay * uMix.x + vNight * uMix.y : probe(n) * vDay.r;
  // people and chairs darken the floor beneath them
  if (uBaked > 0.5 && vN.z > 0.7) { vec2 c = (vP.xy - uUnderBox.xy) * uUnderBox.zw; float o = 0.0; float a = grain(gl_FragCoord.xy) * 6.2832; for (int i = 0; i < 8; i++) { float k = sqrt((float(i) + 0.5) / 8.0) * 0.26, q = float(i) * 2.39996 + a; float d = texture(uUnder, c + vec2(cos(q), sin(q)) * k * uUnderBox.zw).r; float hgt = d * 2.2 - vP.z; o += hgt > -0.03 ? exp(-max(hgt, 0.0) * 3.6) : 0.0; } amb *= 1.0 - 0.62 * o / 8.0; }
  vec3 L = keyDir(vP); float nl = max(dot(n, L), 0.0); float sh = nl > 0.0 ? shadowAt(vP, normalize(vN)) * (uBaked > 0.5 ? corner(vP) : 1.0) : 0.0; vec3 key = uKeyCol * nl * sh * keyFall(vP);
  vec3 c = al * (amb + key);
  float f0 = 0.04 + 0.10 * gloss * gloss, rough = mix(0.85, 0.16, gloss); vec3 h = normalize(L + v); float nh = max(dot(n, h), 0.0), a2 = rough * rough * rough * rough; float D = a2 / (3.14159 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0)); float F = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0);
  c += min(D, 12.0) * F * 0.25 * key;
  float fr = f0 + (1.0 - f0) * pow(1.0 - max(dot(n, v), 0.0), 5.0); vec3 r = reflect(-v, n); vec3 env = amb * (0.55 + 0.75 * smoothstep(-0.2, 0.9, r.z)); c += env * fr * gloss * (0.6 + 0.6 * t.r);
  c += al * glow * uGlow;
  float alpha = 1.0;
  if (layer == 252) { alpha = clamp(0.055 + fr * 1.5, 0.0, 0.85); c = al * 0.35 * amb + env * fr * 2.0 + min(D, 14.0) * F * 0.25 * key; }
  oC = vec4(finish(c), alpha * uAlpha);
}`;

// ---------------------------------------------------------------- people
export const MAN_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aMA; layout(location=2) in vec3 aNor; layout(location=3) in vec2 aUV; layout(location=4) in uvec4 aB; layout(location=5) in vec4 aW;
uniform mat4 uView; uniform vec4 uBone[81]; uniform vec4 uFace; // eye height, head size, blink, jaw
uniform vec4 uPat[16];
uniform vec3 uKind;                                              // child, woman, smile
out vec3 vP, vN, vR; out vec2 vUV; flat out float vM; out float vAO, vJaw;
void main(){
  vec3 p = aPos * 1e-4, n = aNor; vM = aMA.x; vAO = aMA.y / 255.0; vUV = aUV * 1e-4; vR = p; vJaw = 0.0;
  if (vM == 1.0 || vM == 2.0 || vM == 3.0 || vM == 15.0) {
    // Sculpt in head space so blinking, talking and the beard follow the same landmarks.
    vec3 h = (p - vec3(0.0, 0.0, uFace.x)) / uFace.y;
    float ch = uKind.x, fe = uKind.y, y = abs(h.y), z = h.z;
    if (vM == 3.0) {
      vec3 centre = vec3(0.0655 + 0.002 * ch, sign(aUV.x) * 0.0318 * uPat[1].x, 0.0);
      float a = uFace.z * 0.86, k = cos(a), s = sin(a);
      mat3 blink = mat3(k,0,-s, 0,1,0, s,0,k);
      h = centre + blink * (h - centre);
      n = blink * n;
    }
    float front = smoothstep(0.018, 0.055, h.x);
    float muzzle = front * (1.0 - smoothstep(0.018, 0.048, y));
    float eyelids = (1.0 - smoothstep(0.008, 0.023, abs(z))) * smoothstep(0.010, 0.025, y);
    h.x -= 0.004 * front * eyelids;
    if (vM == 2.0 || vM == 3.0) h.z *= 0.86;
    if (vM == 1.0 || vM == 15.0) {
      float mz = (-0.0675 + 0.006 * ch) / (1.0 + 0.17 * ch + 0.035 * fe);
      float chin = (1.0 - smoothstep(mz - 0.037, mz - 0.007, z)) * front;
      h.x -= chin * 0.006 + 0.22 * max(0.0, h.x - 0.084);
      h.x += muzzle * 0.0033 * (1.0 - smoothstep(0.0, 0.018, abs(z - mz)));
      h.z += 0.004 * chin;
      // Soften the lower eyelid and cheek. The aperture contracts towards its centre.
      h.z -= h.z * 0.22 * front * eyelids;
      h.x += 0.0025 * front * exp(-pow(abs(z + 0.035) * 48.0, 2.0)) * smoothstep(0.020, 0.051, y);
      h.y *= 1.0 + 0.066 * front * exp(-pow(abs(z + 0.064) * 31.0, 2.0));
      // Let the corner of each lip follow the cheek. Only the lower lip travels with the jaw.
      float edge = z - mz - 0.0035 * smoothstep(0.005, 0.026, y);
      float lower = 1.0 - smoothstep(-0.0014, 0.0014, edge);
      float jaw = lower * front * smoothstep(-0.148, -0.109, z);
      h.x -= 0.004 * jaw * uFace.w;
      h.z -= 0.012 * jaw * uFace.w;
      float cheek = front * exp(-pow(abs(y - 0.028) * 73.0, 2.0) - pow(abs(z - mz - 0.009) * 47.0, 2.0));
      h.y += sign(h.y) * 0.003 * cheek * uKind.z;
      h.z += 0.005 * cheek * uKind.z;
      vJaw = jaw;
      if (vM == 15.0 && uPat[4].x > 0.0) {
        // Fit the common beard mesh over fuller cheeks.
        h.xy *= vec2(1.045, 1.085);
        h.z -= chin * 0.003;
      }
    }
    p = h * uFace.y + vec3(0.0, 0.0, uFace.x);
  }
  vec4 q = vec4(p, 1.0); vec4 a = vec4(0.0), b = vec4(0.0), c = vec4(0.0);
  for (int i = 0; i < 4; i++) { int k = int(aB[i]) * 3; float w = aW[i]; a += uBone[k] * w; b += uBone[k + 1] * w; c += uBone[k + 2] * w; }
  vP = vec3(dot(a, q), dot(b, q), dot(c, q)); vN = vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n)); gl_Position = uView * vec4(vP, 1.0); }`;

export const MAN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vP, vN, vR; in vec2 vUV; flat in float vM; in float vAO, vJaw; out vec4 oC;
${LIGHT}
uniform vec4 uFace; uniform vec3 uKind; uniform vec3 uProbe[6];
uniform vec3 uPal[16]; uniform vec4 uPat[16]; uniform vec3 uPal2[16]; // colour; pattern, scale, gloss, strength; second colour
uniform vec4 uGaze;       // where the eyes look (yaw, pitch), iris darkness, tired
uniform vec4 uPaint;      // stubble, brows, lips, age
uniform vec3 uHair;
uniform sampler2D uSkin, uCloth;
uniform float uFade;
uniform float uArmorFlash;
vec3 probe(vec3 n){ vec3 q = n * n; return q.x * (n.x > 0.0 ? uProbe[0] : uProbe[1]) + q.y * (n.y > 0.0 ? uProbe[2] : uProbe[3]) + q.z * (n.z > 0.0 ? uProbe[4] : uProbe[5]); }
float lineD(float a, float w){ return smoothstep(w, 0.0, abs(a)); }
void bump(inout vec3 n, float h){ vec3 dx = dFdx(vP), dy = dFdy(vP); float hx = dFdx(h), hy = dFdy(h); vec3 r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1), ad = abs(det); if (ad > 1e-13) n = normalize(ad * n - sign(det) * (hx * r1 + hy * r2)); }
// Soft regions in rest coordinates, independent of body motion.
float spot(vec2 p, vec2 radius){
  vec2 q = p / radius;
  return exp(-dot(q, q));
}
float ridge(float d, float width){ return 1.0 - smoothstep(0.0, width, abs(d)); }

void complexion(inout vec3 al, inout float h, inout float gloss, vec3 face, float fine){
  float age = uPaint.w, ch = uKind.x, fe = uKind.y;
  vec4 detail = uPat[1];
  float front = smoothstep(0.024, 0.052, face.x);
  float z = face.z * (1.0 + (0.17 * ch + 0.035 * fe) * (1.0 - smoothstep(-0.035, 0.004, face.z)));
  float y = abs(face.y);
  vec2 cheek = vec2(y, z);
  float flush = spot(cheek - vec2(0.043, -0.032), vec2(0.023, 0.020)) * front;
  float nose = smoothstep(0.077, 0.093, face.x) * ridge(z + 0.031, 0.036);
  float ear = smoothstep(0.066, 0.078, y) * ridge(z, 0.054);
  float variation = noise(face * 95.0) - 0.5;
  al *= mix(vec3(1.0), vec3(1.12, 0.77, 0.73), (flush * (0.7 + ch * 0.2) + nose + ear) * (0.85 + variation * 0.5));
  gloss += nose * 0.14 + front * ridge(y, 0.031) * ridge(z - 0.032, 0.035) * 0.06;
  al *= 1.0 - 0.22 * ridge(z + 0.048, 0.009) * ridge(y, 0.020) * front;
  float marks = smoothstep(0.73, 0.92, noise(face * 355.0));
  al *= 1.0 - marks * fine * (0.045 + 0.085 * age + 0.04 * flush);

  // The warm, thin skin of the eye socket, lid crease, lashes and arched brows.
  vec2 eye = cheek - vec2(0.0318 * detail.x, 0.0);
  float u = eye.x / (0.01475 * (1.0 + 0.06 * ch));
  float up = (0.0039 + 0.0009 * fe + 0.0014 * ch) * detail.y * (1.0 - 0.20 * detail.w)
           * max(0.0, 1.0 - pow(abs(u + 0.12), 2.3)) + 0.001 * u;
  float span = (1.0 - smoothstep(0.78, 1.22, abs(u))) * front;
  float orbit = spot(eye, vec2(0.022, 0.014)) * front;
  // Project only high-frequency scan detail in rest space. Fade it out
  // over features which move independently, including the eyelids and lips.
  vec2 uv = vec2(.5 + face.y*2.5, .297 - z*2.5);
  vec3 skin = texture(uSkin, uv).rgb;
  float mask = front * (1.-smoothstep(.050,.071,y)) * (1.-smoothstep(.073,.10,abs(z)))
             * (1.-orbit) * (1.-spot(cheek-vec2(0.,-.063),vec2(.035,.017)));
  float pores = mask * (.77 + .46*age - .45*ch);
  al *= 1. + clamp(skin.r-.502,-.23,.22) * pores * 1.24;
  h += (skin.g-.502) * pores * .00090;
  gloss += (skin.b-.31) * mask * .32;
  float lid = ridge(eye.y - up - 0.0005, 0.0021) * span;
  float fold = ridge(eye.y - up - 0.0042, 0.002) * span;
  float pouch = ridge(eye.y + 0.013 - 0.003 * u * u, 0.003) * span;
  al *= mix(vec3(1.0), vec3(.84,.72,.67), orbit * (0.9 + 0.35 * uGaze.w));
  al *= 1.0 - 0.22 * fold - (0.12 + 0.26 * age) * pouch;
  al = mix(al, vec3(0.021, 0.011, 0.008), lid * (.52 + .29 * fe));
  float arc = (y - 0.010) / 0.040;
  float by = 0.016 + 0.003 * (fe + ch) + 0.005 * sin(arc * 3.6) - 0.0018 * arc;
  float thickness = mix(0.0059, 0.0016, smoothstep(0.24, 1.0, arc)) * uPaint.y;
  float strands = noise(vec3(face.y * 1200.0 - z * 1050.0 * sign(face.y), z * 210.0, 1.0));
  float brow = ridge(z - by + (strands - 0.5) * 0.002, thickness)
             * smoothstep(-0.02, 0.10, arc) * (1.0 - smoothstep(0.94, 1.04, arc)) * front;
  vec3 darkHair = uHair * uHair * (1.0 - 0.73 * age);
  al = mix(al, darkHair, brow * (0.85 + 0.3 * (strands - 0.5) * fine));
  h += brow * 0.00030 - fold * 0.00023;

  // Soft furrows and smile lines, most pronounced on older faces.
  float forehead = ridge(z - 0.047, 0.021) * ridge(y, 0.057) * front;
  float wrinkles = ridge(sin(z * 340.0 + 0.55 * sin(face.y * 110.0) + variation), 0.58) * forehead;
  float crease = ridge(y - 0.020 + (z + 0.04) * 0.46, 0.0031) * ridge(z + 0.057, 0.024) * front;
  float furrows = age * wrinkles + (0.15 + age + 0.5 * uKind.z) * crease;
  al *= 1.0 - 0.17 * furrows;
  h -= 0.0009 * furrows;

  // Cupid's bow, darker upper lip and moist line just below the mouth.
  float mz = -0.0675 + 0.006 * ch;
  float x = y / (0.026 - 0.0015 * fe);
  float line = z - mz - 0.0035 * smoothstep(0.005, 0.026, y);
  float fullness = (0.63 + 0.37 * detail.z) * (1.0 + 0.14 * fe - 0.14 * age);
  float top = (0.0083 - 0.002 * ridge(x, 0.26)) * fullness;
  float bottom = 0.0095 * fullness;
  float width = 1.0 - smoothstep(0.88, 1.09, x);
  float lips = smoothstep(-0.0015, 0.0018, max(0.0, 1.0 - x*x) * (line > 0.0 ? top : bottom) - abs(line)) * front * width;
  float seam = ridge(line - 0.0004, 0.0022 + uFace.w * 0.0016) * front * width;
  vec3 lip = mix(al * vec3(0.94, 0.62, 0.68), uPal2[0], uPaint.z);
  al = mix(al, lip * mix(1.1, 0.66, smoothstep(-0.001, 0.002, line)), lips);
  float opening = 4.0 * vJaw * (1.0 - vJaw) * width * smoothstep(0.12, 0.58, uFace.w) * ridge(line, 0.006);
  al = mix(al, vec3(0.050, 0.018, 0.014), max(0.74 * seam, opening));
  gloss = mix(gloss, 0.56, lips * ridge(line + 0.0045, 0.005));
  h += (sin(face.y * 4300.0) * 0.00006 * fine + 0.0005) * lips;

  // The same roots show through full beards, wherever the cheek is fuller than the hair mesh.
  float lower = smoothstep(0.0, 0.018, -0.046 - z + 0.029 * smoothstep(0.026, 0.065, y));
  lower *= smoothstep(-0.139, -0.106, z) * smoothstep(-0.018, 0.015, face.x);
  lower *= smoothstep(0.009, 0.034, y + max(0.0, -z - 0.068) * 2.0);
  float moustache = ridge(z + 0.055 + y * 0.12, 0.011) * front * ridge(y, 0.042);
  float beard = max(lower, moustache) * (1.0 - lips);
  float stubble = noise(face * vec3(710.0, 1050.0, 650.0));
  float density = beard * uPaint.x * (0.47 + 0.29 * (stubble - 0.5) * fine);
  al = mix(al, al * vec3(0.30, 0.39, 0.43) + darkHair * 0.37, density);
  al = mix(al, darkHair, beard * 0.85 * uPat[4].x);
}

vec3 eyeColor(vec3 e){
  float side = sign(vUV.x);
  vec3 center = vec3(0.0655 + 0.002 * uKind.x, side * 0.0318 * uPat[1].x, 0.0);
  vec3 axis = normalize(e - center);
  vec3 gaze = vec3(cos(uGaze.y) * cos(uGaze.x), cos(uGaze.y) * sin(uGaze.x), sin(uGaze.y));
  float angle = acos(clamp(dot(axis, gaze), -1.0, 1.0));
  float radius = angle / (0.457 + 0.03 * uKind.x);
  float azimuth = atan(axis.z - gaze.z, axis.y - gaze.y);
  float fibre = noise(vec3(cos(azimuth) * 26.0, sin(azimuth) * 26.0, radius * 2.0));
  vec3 iris = uPal[2] * (1.08 + fibre + 0.54 * smoothstep(0.33, 0.55, radius));
  iris *= 1.0 - 0.64 * smoothstep(0.81, 1.01, radius);
  iris = mix(vec3(0.002), iris, smoothstep(.33, .41, radius));
  vec3 sclera = mix(vec3(.60,.55,.49), vec3(.42,.27,.24), smoothstep(0.59, 1.0, abs(axis.y)));
  vec3 eye = mix(iris, sclera, smoothstep(0.96, 1.06, radius));
  // The upper lid casts a soft occlusion down onto the iris.
  return eye * mix(1.0, 0.56, smoothstep(-0.08, 0.38, axis.z));
}

void hair(inout vec3 al, inout float h, inout float gloss, float fine, bool beard){
  float top = smoothstep(0.025, 0.10, vR.z - uFace.x);
  vec2 uv = vUV;
  if (beard) uv.x = vR.y + sign(vR.y) * vR.z * 0.33;
  uv.x += 0.011 * noise(vec3(uv * vec2(45.0, 24.0), 1.0));
  float lock = noise(vec3(uv * vec2(143.0, 20.0), 8.0));
  float strand = noise(vec3(uv * vec2(1020.0, 60.0), 9.0));
  float crown = vR.x * 0.55 + vR.y * 0.80 + 0.009 * noise(vR * 30.0);
  lock = mix(lock, noise(vec3(crown * 124.0, vR.x * 24.0, 8.0)), top);
  strand = mix(strand, noise(vec3(crown * 945.0, vR.x * 67.0, 1.0)), top);
  float grey = uPat[4].w * mix(0.50, smoothstep(0.26, 0.74, strand), fine);
  al = mix(uHair * uHair, vec3(0.51, 0.49, 0.46), grey);
  al *= (0.54 + 1.03 * lock + 1.12 * (strand - 0.5) * fine) * (beard ? 0.8 : 1.0);
  gloss = .32 + .19*lock + .11*strand;
  al += vec3(.007,.006,.005) * strand;
  h += 0.00038 * lock + 0.00044 * strand * fine;
}

// The main folds are in the mesh. Add smaller compression folds and stitched seams
// in the garment's rest space so they follow the elbows, waist and knees.
void tailoring(int m, inout vec3 al, inout float h, float px){
  if (m != 5 && m != 6 && m != 7 && m != 12) return;
  vec4 body = uPat[2];
  float y = abs(vR.y), z = vR.z;
  bool leg = m == 7, sleeve = !leg && vUV.x > 0.95;
  float along = sleeve ? vUV.y : z;
  float bunch, seam = 0.0, thread = 0.0;
  if (leg) {
    bunch = ridge(z - body.y, 0.145) + 0.85 * ridge(z - 0.13, 0.107);
    float side = vR.x + 0.008;
    seam = ridge(side, 0.0055) * smoothstep(0.117, 0.144, y);
    thread = ridge(abs(side) - 0.003, 0.0013) * seam;
  } else if (sleeve) {
    float end = body.z + body.w;
    bunch = ridge(along - body.z, 0.137) + 0.85 * ridge(along - end + 0.066, 0.080);
    seam = ridge(along - end + 0.054, 0.005);
    thread = ridge(along - end + 0.047, 0.0013);
  } else {
    bunch = ridge(z - body.x - 0.114, 0.17) * (0.26 + 0.57 * smoothstep(0.02, 0.14, y));
    seam = ridge(vR.x, 0.006) * smoothstep(0.109, 0.136, y);
  }
  float ripple = noise(vR * vec3(19.0, 12.0, 11.0));
  float folds = noise(vec3(vUV.x * 11.0, along * 39.0 + 2.4 * ripple, vR.y * 9.0));
  float crease = ridge(folds - 0.51, 0.21) * bunch;
  float detail = 1.0 - smoothstep(0.003, 0.010, px);
  float stitch = thread * detail * smoothstep(0.12, 0.38, fract((sleeve ? vUV.x : z) * 206.0));
  al *= (0.91 + 0.16 * ripple) * (1.0 - 0.29 * crease - 0.23 * seam) + 0.52 * stitch;
  h += (0.0014 * (seam + stitch) - 0.0027 * crease) * (0.48 + 0.52 * detail);
}

// cloth: colour and relief of one pattern
vec3 cloth(int m, inout float h, inout float gloss){
  vec3 c = uPal[m], d = uPal2[m]; vec4 k = uPat[m]; k.w = abs(k.w); vec2 u = vUV; int t = int(k.x + 0.5); float s = k.y, far = smoothstep(1.2, 5.0, length(uEye - vP)); gloss = k.z; vec3 r = vR;
  vec2 fw = fwidth(u); float px = max(fw.x, fw.y); float weave = noise(vec3(u * 900.0, 1.0));
  // Collapse yarn to its mean once the weave is smaller than a screen pixel.
  float thread = 1.0 - smoothstep(0.0007, 0.0025, px);
  if (t < 14 || t > 16) {
    vec3 yarn = texture(uCloth,u*2.35).rgb;
    float threadTone = (t == 2 ? yarn.g : yarn.r) - .502;
    c *= 1. + 1.19*threadTone;
    h += (.00015*weave + .00047*(yarn.b-.5))*thread + threadTone*.00068;
    gloss *= .85 + .24*yarn.b;
    c *= 0.94 + 0.10 * noise(r * 14.0) + 0.09 * (weave - 0.5) * thread;
  }
  if (t == 1) { float a = u.x * 210.0 * s, b = u.y * 170.0 * s; float v = abs(fract(a) - 0.5); float kn = 0.5 + 0.5 * cos(6.2832 * (b + v * 1.1)); float g = smoothstep(0.0, 0.28, v); far = max(far, smoothstep(0.22, 0.69, px * 210.0 * s)); h += (kn * 0.5 + g * 0.6) * 0.0011 * (1.0 - far); c *= mix(0.72 + 0.34 * kn * g, 0.93, far); }
  else if (t == 2) { far = max(far, smoothstep(0.001, 0.0025, px)); float tw = 0.5 + 0.5 * sin((u.x + u.y) * 2600.0); c *= mix(0.86 + 0.22 * tw * noise(vec3(u * 420.0, 3.0)), 0.97, far); float wear = smoothstep(0.35, 0.8, noise(r * vec3(9.0, 11.0, 5.0))) * smoothstep(0.02, 0.09, r.x); c = mix(c, c * 1.5 + 0.03, wear * 0.45); h += tw * 0.0002 * (1.0 - far); }
  else if (t == 3) { float a = fract(u.x * 60.0 * s), q = px * 60.0 * s; float w = mix(0.26, smoothstep(0.30 - q * 0.5, 0.36 + q * 0.5, a) * smoothstep(0.62 + q * 0.5, 0.56 - q * 0.5, a), smoothstep(0.6, 0.25, q)); c = mix(c, d, w * k.w); }
  else if (t == 4) { vec2 a = fract(u * 14.0 * s), b = fract(u * 14.0 * s + 0.22); vec2 w = smoothstep(vec2(0.0), vec2(0.02), a) * smoothstep(vec2(0.42), vec2(0.40), a); vec2 l = smoothstep(vec2(0.05), vec2(0.02), abs(b - 0.5)); c = mix(c, d, (w.x * 0.5 + w.y * 0.5) * k.w); c = mix(c, vec3(0.8, 0.78, 0.7), (l.x + l.y) * 0.22); }
  else if (t == 5) { float fine = smoothstep(0.55, 0.2, px * 22.0 * s); vec3 c0 = c; vec2 g = u * 22.0 * s; g.y += r.x * 6.0; vec2 i = floor(g), f = fract(g) - 0.5; float z = hash(vec3(i, 7.0)); f += (vec2(z, hash(vec3(i, 9.0))) - 0.5) * 0.35; float an = atan(f.y, f.x), R = length(f); float pet = smoothstep(0.03, 0.0, R - 0.26 - 0.09 * cos(an * 5.0 + z * 9.0)); vec3 col = mix(d, d.gbr, step(0.6, z)); c = mix(c, col, pet * k.w); c = mix(c, vec3(0.9, 0.75, 0.2), smoothstep(0.09, 0.06, R) * k.w); float le = smoothstep(0.03, 0.0, length((f - vec2(0.30, 0.28)) * vec2(1.0, 2.2)) - 0.12); c = mix(c, vec3(0.16, 0.32, 0.14), le * k.w * 0.8); c = mix(mix(c0, mix(d, d.gbr, 0.4), 0.34 * k.w), c, fine); }
  else if (t == 6) { float a = 0.5 + 0.5 * cos(u.x * 1500.0 * s); c *= mix(0.70 + 0.42 * a, 0.92, far); h += a * 0.0007 * (1.0 - far); }
  else if (t == 7) { // high-visibility vest: two bands round the body, two over the shoulders
    float z = r.z; float b1 = max(lineD(z - 1.10, 0.028), lineD(z - 1.235, 0.028)), sd = lineD(abs(r.y) - 0.098, 0.026) * step(1.235, z); float b = smoothstep(0.0, 0.12, max(b1, sd)); float ed = max(max(lineD(z - 1.10, 0.047), lineD(z - 1.235, 0.047)), lineD(abs(r.y) - 0.098, 0.040) * step(1.235, z)); c = mix(c, d, smoothstep(0.0, 0.1, ed) * 0.9); c = mix(c, vec3(0.62, 0.64, 0.66), b); if (b > 0.5) gloss = 0.75; float zip = smoothstep(0.004, 0.002, abs(abs(r.y) - 0.020)) * step(0.0, r.x); c *= 1.0 - 0.5 * zip; }
  else if (t == 8) { float fine = smoothstep(0.5, 0.2, px * 17.0 * s); float z = r.z * 26.0 * s; float a = fract(u.x * 17.0 * s) - 0.5; float b = fract(z) - 0.5; float dia = smoothstep(0.05, 0.0, abs(a) + abs(b) * 0.9 - 0.33); float band = step(1.5, mod(floor(z), 4.0)); float kn = 0.5 + 0.5 * cos(u.y * 1100.0); c = mix(c, d, mix(0.2, dia, fine) * band * k.w); c *= mix(0.86 + 0.2 * kn, 0.96, far); h += kn * 0.0007 * (1.0 - far); }
  else if (t == 9) { float w = px * 34.0 * s, fine = smoothstep(0.55, 0.2, w); vec2 g = u * 34.0 * s; g.x += 0.5 * mod(floor(g.y), 2.0); vec2 f = fract(g) - 0.5; c = mix(c, d, mix(0.14, smoothstep(0.24 + w * 0.5, 0.18 - w * 0.5, length(f)), fine) * k.w); }
  else if (t == 10) { float z = r.z; float b = smoothstep(0.012, 0.008, abs(abs(r.y) - 0.118)) ; c = mix(c, d, max(b, smoothstep(0.045, 0.040, abs(z - s)))); }
  else if (t == 11) { h += noise(r * 300.0) * 0.0003; c *= 0.85 + 0.25 * noise(r * 60.0); }
  else if (t == 12) { float b = step(0.5, fract(r.z * 11.0 * s)); c = mix(c, d, b * k.w); }
  else if (t == 13) { // Stitched diamonds on a padded gambeson.
    vec2 q = abs(fract(vec2(u.x + u.y, u.x - u.y) * 14.0) - .5);
    float puff = smoothstep(.0, .23, min(q.x, q.y));
    float detail = 1. - smoothstep(.005, .023, px);
    c *= mix(.91, .57 + .48 * puff, detail);
    h += .003 * puff * detail;
  }
  else if (t == 14) { // Staggered rows of mail, fading to their mean beyond pixel resolution.
    vec2 q = u * vec2(64., 90.);
    q.x += .5 * mod(floor(q.y), 2.);
    float ring = 1. - smoothstep(.055, .17, abs(length(fract(q) - .5) - .34));
    float detail = 1. - smoothstep(.001, .007, px);
    c *= mix(.49, .14 + .76 * ring, detail);
    h += .0016 * ring * detail;
  }
  else if (t == 15) { // Small overlapping plates with a raised rim and rivet.
    vec2 q = fract(u * vec2(25., 21.)) - .5;
    float edge = max(abs(q.x), abs(q.y + .14 * q.x * q.x));
    float rim = smoothstep(.34, .45, edge);
    float pin = 1. - smoothstep(.045, .085, length(q - vec2(0., .22)));
    float detail = 1. - smoothstep(.004, .016, px);
    c *= mix(.83, .91 + .28 * q.y - .53 * rim + .72 * pin, detail);
    h += .002 * (pin - rim + q.y) * detail;
  }
  else if (t == 16) { // Brushed metal
    c *= .85 + .13 * noise(r * vec3(85., 85., 400.));
  }
  else if (t == 17) { // Olive, earth and sand patches stay fixed to the moving uniform.
    float camo = noise(r * vec3(19., 19., 31.)) + .42 * noise(r * 69.);
    c = mix(c, d, smoothstep(.62, .68, camo));
    c = mix(c, vec3(.33, .27, .146), smoothstep(.88, .93, camo));
  }
  if (t < 14 || t > 16) tailoring(m, c, h, px);
  return c;
}
void main(){
  clearView(vP, 0.45, 1.0);
  int m = int(vM + 0.5); vec3 n = normalize(vN), v = normalize(uEye - vP); if (dot(n, v) < -0.35) n = -n; vec3 al; float gloss = 0.1, h = 0.0, sss = 0.0, ao = vAO, spk = 0.0;
  vec3 e = (vR - vec3(0.0, 0.0, uFace.x)) / uFace.y;
  float fine = 1.0 - smoothstep(0.0009, 0.0036, length(fwidth(vR)));
  if (m <= 1 || m == 3) {
    sss = 1.0;
    gloss = .49;
    al = uPal[0] * (0.92 + 0.14 * noise(vR * 33.0));
    al *= mix(vec3(1.0), vec3(1.06, 0.89, 0.85), noise(vR * 128.0) * fine);
    h += noise(vR * 870.0) * 0.000085 * fine;
    al = mix(al,vec3(dot(al,vec3(.26,.63,.11))),.13) * vec3(.88,.975,1.06);
    if (m == 1 || m == 3) complexion(al, h, gloss, e, fine);
  } else if (m == 2) {
    al = eyeColor(e);
    ao = max(.84,ao);
    gloss = 1.0;
    spk = 1.0;
  } else if (m == 4 || m == 15) {
    hair(al, h, gloss, fine, m == 15);
  } else {
    al = cloth(m, h, gloss);
    if (m == 6 || m == 11 || m == 13) al = mix(al, vec3(1., .85, .72), clamp(uArmorFlash, 0., .75));
    // buttons and the edge of a shirt front
    if ((m == 5 && uPat[5].w < 0.0) || (m == 6 && uPat[6].w < 0.0)) { if (vR.x > 0.0) { float y = vR.y; al *= 1.0 - 0.35 * smoothstep(0.0022, 0.0008, abs(abs(y - 0.0) - 0.0155)); float z = fract(vR.z / 0.086) - 0.5; float b = length(vec2(y, z * 0.086)); al = mix(al, uPal2[m] * 1.0, smoothstep(0.0060, 0.0050, b)); h += smoothstep(0.0065, 0.0045, b) * 0.0010; } }
  }
  if (m == 1) {
    // At the edges of tightly folded surfaces the material covers small
    // cavities. Prevent those vertices reading as holes in the eyes and mouth.
    float face = smoothstep(0.045, 0.067, e.x);
    ao = mix(ao, max(ao, 0.58), face);
    n = normalize(mix(n, v, face * 0.28 * (1.0 - smoothstep(0.0, 0.4, dot(v,n)))));
  }
  if (h != 0.0) { vec3 g = n; bump(g, h); n = normalize(mix(n, g, 1.-smoothstep(2.5, 5.5, length(uEye - vP)))); }
  vec3 amb = probe(n); vec3 L = keyDir(vP); float nl = dot(n, L); float fall = keyFall(vP), sh = nl > -0.25 ? shadowAt(vP, normalize(vN)) : 0.0;
  vec3 key = uKeyCol * fall * sh; vec3 dif = key * max(nl, 0.0); if (sss > 0.0) { float w = max(nl + 0.28, 0.0) / 1.28; dif = key * mix(vec3(max(nl, 0.0)), vec3(w), vec3(0.62, 0.30, 0.22)); amb = mix(amb, amb * vec3(1.06, 0.98, 0.96), 0.7); }
  vec3 aoc = sss > 0.0 ? mix(vec3(ao), pow(vec3(ao), vec3(0.62, 0.92, 1.0)), 0.8) : vec3(ao);
  vec3 c = al * (amb * aoc + dif * mix(1.0, ao, 0.35));
  float rough = mix(0.9, 0.18, gloss), a2 = rough * rough * rough * rough; vec3 hv = normalize(L + v); float nh = max(dot(n, hv), 0.0); float D = a2 / (3.14159 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0)); float F = 0.04 + 0.96 * pow(1.0 - max(dot(hv, v), 0.0), 5.0); c += min(D, 16.0) * F * 0.25 * dif * ao;
  float fr = pow(1.0 - max(dot(n, v), 0.0), 4.0); vec3 rr = reflect(-v, n); c += probe(rr) * (0.03 + 0.24 * fr) * (0.25 + 0.75 * gloss) * ao; if (m > 4) c += al * probe(-v) * fr * 0.30 * ao; // soft edge of cloth
  if (m == 4 || m == 15) {
    // A stretched reflection along the local direction of the hair.
    vec3 tangent = cross(n, vec3(.18,.9,.12));
    tangent *= inversesqrt(max(dot(tangent,tangent),.0001));
    float lobe = dot(hv,tangent) - .11;
    c += (key*.026*max(0.,nl) + amb*.053) * exp(-lobe*lobe*16.) * gloss * ao;
  }
  // Polished surfaces reflect the dark ground, bright horizon and cooler sky.
  float surface = uPat[m].x;
  if (m > 4 && m < 15 && (surface == 15.0 || surface == 16.0)) {
    float sky = smoothstep(-.07, .12, rr.z);
    float rim = 1.0 - smoothstep(.0, .22, abs(rr.z - .16));
    vec3 env = probe(rr) * mix(vec3(.065, .05, .044), vec3(.25, .32, .42), sky);
    env += probe(rr) * (rim * .78 + fr * .38);
    float sheen = pow(nh, 34.) * .76 + pow(nh, 180.) * 1.6;
    c = .16 * c + al * (env + key * sheen) * ao;
  }
  if (spk > 0.0) {
    // A broad reflection of the sky and a small catchlight from the window.
    float reflection = smoothstep(0.4, 0.95, rr.z);
    vec3 glint = normalize(vec3(0.0, 0.0, 0.17) + v + L * 0.30);
    float aperture = dot(rr, glint);
    c += uProbe[4] * (0.067 * reflection + .15 * smoothstep(.92,.991,aperture)
          + .91 * smoothstep(.977,.997,aperture));
  }
  oC = vec4(finish(c), uFade);
}`;

/** Depth only, for the shadow of the key light. */
export const DEPTH_ROOM_VS = /* glsl */ `#version 300 es
precision highp float; layout(location=0) in vec3 aPos; layout(location=4) in vec4 aDay; uniform mat4 uView, uModel; flat out float vL; out float vZ;
void main(){ vL = floor(aDay.a * 255.0 + 0.5); vec4 p = uModel * vec4(aPos, 1.0); vZ = p.z; gl_Position = uView * p; }`;
export const DEPTH_MAN_VS = /* glsl */ `#version 300 es
precision highp float; layout(location=0) in vec3 aPos; layout(location=4) in uvec4 aB; layout(location=5) in vec4 aW; uniform mat4 uView; uniform vec4 uBone[81]; flat out float vL; out float vZ;
void main(){ vec4 q = vec4(aPos * 1e-4, 1.0); vec3 p = vec3(0.0); for (int i = 0; i < 4; i++) { int k = int(aB[i]) * 3; p += aW[i] * vec3(dot(uBone[k], q), dot(uBone[k + 1], q), dot(uBone[k + 2], q)); } vL = 0.0; vZ = p.z; gl_Position = uView * vec4(p, 1.0); }`;
export const DEPTH_FS = /* glsl */ `#version 300 es
precision highp float; flat in float vL; in float vZ; out vec4 o; void main(){ if (vL >= 251.0 && vL <= 253.0) discard; o = vec4(clamp(vZ / 2.2, 0.0, 1.0), 0.0, 0.0, 1.0); }`;
