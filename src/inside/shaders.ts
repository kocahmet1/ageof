// Shaders of the close-up view. Rooms carry light that was worked out beforehand; sun, lamps' shadows and people are live.

const LIGHT = /* glsl */ `
uniform vec3 uEye;
uniform vec4 uKey;            // direction to the sun (w = 0) or position of the lamp (w = 1)
uniform vec3 uKeyCol;
uniform mat4 uKeyMat;
uniform vec4 uKeyMap;         // texel, softness, strength of shadow, lamp reach
uniform highp sampler2DShadow uShadow;
uniform float uExposure;
uniform vec3 uGrade;
uniform vec4 uWalls[5];        // the room's walls and ceiling: inward normal, distance
float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
// what comes right before the camera dissolves, so that nobody's back fills the picture
void clearView(vec3 p, float a, float b){ if (smoothstep(a, b, length(uEye - p)) < grain(gl_FragCoord.xy) * 0.98 + 0.01) discard; }
// sunlight does not creep round the corner where a wall meets the next
float corner(vec3 p){ float s = 1.0; if (uKey.w < 0.5) for (int i = 0; i < 5; i++) if (dot(uWalls[i].xyz, uKey.xyz) < -0.05) { float d = dot(uWalls[i].xyz, p) - uWalls[i].w; if (d > -0.004) s *= smoothstep(0.04, 0.075, d); } return s; }
vec3 keyDir(vec3 p){ return uKey.w > 0.5 ? normalize(uKey.xyz - p) : uKey.xyz; }
float keyFall(vec3 p){ if (uKey.w < 0.5) return 1.0; vec3 d = uKey.xyz - p; float r2 = dot(d, d); return 1.0 / (0.35 + r2) * smoothstep(1.0, 0.3, r2 / (uKeyMap.w * uKeyMap.w)); }
float shadowAt(vec3 p, vec3 n){
  if (uKeyMap.z < 0.01) return 1.0;
  vec4 q = uKeyMat * vec4(p + n * 0.022, 1.0); vec3 c = q.xyz / q.w * 0.5 + 0.5;
  if (c.z >= 1.0 || c.x <= 0.0 || c.y <= 0.0 || c.x >= 1.0 || c.y >= 1.0) return 1.0;
  float a = grain(gl_FragCoord.xy) * 6.2832, s = 0.0; vec2 r = vec2(cos(a), sin(a));
  for (int i = 0; i < 10; i++) { float k = sqrt((float(i) + 0.5) / 10.0), t = float(i) * 2.39996; vec2 o = vec2(cos(t), sin(t)) * k; o = vec2(o.x * r.x - o.y * r.y, o.x * r.y + o.y * r.x);
    s += texture(uShadow, vec3(c.xy + o * uKeyMap.x * uKeyMap.y, c.z - 0.0012)); }
  return mix(1.0, s / 10.0, uKeyMap.z);
}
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
  // relief from the height kept in the texture's alpha
  { vec3 dx = dFdx(vP), dy = dFdy(vP); float h = t.a * 0.0042; float hx = dFdx(h), hy = dFdy(h); vec3 r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1); vec3 g = sign(det) * (hx * r1 + hy * r2); float ad = abs(det); if (ad > 1e-12) n = normalize(ad * n - g * smoothstep(9.0, 2.0, length(uEye - vP)) * 0.8); }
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
uniform vec3 uKind;                                              // child, woman, smile
out vec3 vP, vN, vR; out vec2 vUV; flat out float vM; out float vAO, vJaw;
void main(){
  vec3 p = aPos * 1e-4, n = aNor; vM = aMA.x; vAO = aMA.y / 255.0; vUV = aUV * 1e-4; vR = p; vJaw = 0.0;
  if (vM == 3.0) { // eyelid, turning about the eye
    vec3 c = vec3(0.0655 + 0.002 * uKind.x, sign(aUV.x) * 0.0318, 0.0) * uFace.y + vec3(0.0, 0.0, uFace.x); float a = uFace.z * 0.86, k = cos(a), s = sin(a); vec3 q = p - c; p = c + vec3(k * q.x + s * q.z, q.y, -s * q.x + k * q.z); n = vec3(k * n.x + s * n.z, n.y, -s * n.x + k * n.z); }
  if (vM == 1.0 || vM == 15.0) { // the jaw opens, the corners of the mouth lift
    vec3 h = (p - vec3(0.0, 0.0, uFace.x)) / uFace.y; float mz = -0.0679 + 0.012 * uKind.x + 0.002 * uKind.y;
    float front = smoothstep(0.012, 0.055, h.x), w = smoothstep(mz + 0.0012, mz - 0.0012, h.z) * front * smoothstep(-0.135, -0.105, h.z); vJaw = front * smoothstep(0.024, 0.016, abs(h.y)) * step(0.06, h.x) * (1.0 - abs(2.0 * smoothstep(mz + 0.0012, mz - 0.0012, h.z) - 1.0));
    p.z -= w * uFace.w * 0.013 * uFace.y; p.x -= w * uFace.w * 0.004 * uFace.y;
    vec2 c = vec2(abs(h.y) - 0.026, h.z - mz - 0.004); float g = exp(-dot(c, c) / 0.00022) * front; p.z += g * uKind.z * 0.0040; p.y += sign(h.y) * g * uKind.z * 0.0022; }
  vec4 q = vec4(p, 1.0); vec3 r0 = vec3(0.0), r1 = vec3(0.0); vec4 a = vec4(0.0), b = vec4(0.0), c = vec4(0.0);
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
uniform float uFade;
uniform float uArmorFlash;
vec3 probe(vec3 n){ vec3 q = n * n; return q.x * (n.x > 0.0 ? uProbe[0] : uProbe[1]) + q.y * (n.y > 0.0 ? uProbe[2] : uProbe[3]) + q.z * (n.z > 0.0 ? uProbe[4] : uProbe[5]); }
float lineD(float a, float w){ return smoothstep(w, 0.0, abs(a)); }
void bump(inout vec3 n, float h){ vec3 dx = dFdx(vP), dy = dFdy(vP); float hx = dFdx(h), hy = dFdy(h); vec3 r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1), ad = abs(det); if (ad > 1e-13) n = normalize(ad * n - sign(det) * (hx * r1 + hy * r2)); }
// cloth: colour and relief of one pattern
vec3 cloth(int m, inout float h, inout float gloss){
  vec3 c = uPal[m], d = uPal2[m]; vec4 k = uPat[m]; k.w = abs(k.w); vec2 u = vUV; int t = int(k.x + 0.5); float s = k.y, far = smoothstep(1.2, 5.0, length(uEye - vP)); gloss = k.z; vec3 r = vR;
  vec2 fw = fwidth(u); float px = max(fw.x, fw.y); float weave = noise(vec3(u * 900.0, 1.0)); h += weave * 0.00022 * (1.0 - far);
  c *= 0.94 + 0.10 * noise(r * 14.0) + 0.05 * (weave - 0.5) * (1.0 - far);
  if (t == 1) { float a = u.x * 210.0 * s, b = u.y * 170.0 * s; float v = abs(fract(a) - 0.5); float kn = 0.5 + 0.5 * cos(6.2832 * (b + v * 1.1)); float g = smoothstep(0.0, 0.28, v) ; h += (kn * 0.5 + g * 0.6) * 0.0011 * (1.0 - far); c *= mix(0.72 + 0.34 * kn * g, 0.93, far); }
  else if (t == 2) { float tw = 0.5 + 0.5 * sin((u.x + u.y) * 2600.0); c *= mix(0.86 + 0.22 * tw * noise(vec3(u * 420.0, 3.0)), 0.97, far); float wear = smoothstep(0.35, 0.8, noise(r * vec3(9.0, 11.0, 5.0))) * smoothstep(0.02, 0.09, r.x); c = mix(c, c * 1.5 + 0.03, wear * 0.45); h += tw * 0.0002 * (1.0 - far); }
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
  return c;
}
void main(){
  clearView(vP, 0.45, 1.0);
  int m = int(vM + 0.5); vec3 n = normalize(vN), v = normalize(uEye - vP); if (dot(n, v) < -0.35) n = -n; vec3 al; float gloss = 0.1, h = 0.0, sss = 0.0, ao = vAO, spk = 0.0;
  vec3 e = (vR - vec3(0.0, 0.0, uFace.x)) / uFace.y;
  if (m <= 1 || m == 3) {
    al = uPal[0]; sss = 1.0; gloss = 0.36; float d = length(uEye - vP), fine = smoothstep(4.0, 1.0, d);
    al *= 0.95 + 0.09 * noise(vR * 38.0); al *= mix(vec3(1.0), vec3(1.05, 0.95, 0.92), noise(vR * 120.0) * 0.7 * fine); h += noise(vR * 950.0) * 0.00010 * fine;
    if (m == 1 || m == 3) {
      float ay = abs(e.y), ch = uKind.x, fe = uKind.y; float lo = smoothstep(0.004, -0.035, e.z); vec3 q = vec3(e.x, ay, e.z * (1.0 + (0.17 * ch + 0.035 * fe) * lo)); // features as on a grown man
      float front = smoothstep(0.03, 0.055, e.x);
      float red = exp(-dot((q - vec3(0.055, 0.041, -0.030)) * vec3(18.0, 32.0, 32.0), (q - vec3(0.055, 0.041, -0.030)) * vec3(18.0, 32.0, 32.0))) * 0.8 + exp(-dot((q - vec3(0.100, 0.0, -0.034)) * 45.0, (q - vec3(0.100, 0.0, -0.034)) * 45.0)) + smoothstep(0.070, 0.082, ay) * 0.7; al *= mix(vec3(1.0), vec3(1.10, 0.86, 0.83), red * (0.55 + 0.35 * ch));
      // eyes: a little darker round them, a line where the lashes are
      vec2 ey = q.yz - vec2(0.0318, 0.0); float ue = ey.x / 0.01475; float up = (0.0039 + 0.0009 * fe + 0.0014 * ch) * (1.0 - 0.2 * uPaint.w) * max(0.0, 1.0 - pow(abs(ue + 0.12), 2.3)) + 0.001 * ue, lw = -(0.0040 + 0.0008 * ch) * max(0.0, 1.0 - pow(abs(ue - 0.10), 2.2)) + 0.001 * ue; float near = smoothstep(0.020, 0.013, length(ey)) * step(0.055, e.x);
      al *= 1.0 - 0.20 * exp(-dot(ey * vec2(48.0, 75.0), ey * vec2(48.0, 75.0))) * front * (0.6 + 0.6 * uGaze.w);
      if (m == 1) { float la = smoothstep(0.0017, 0.0002, abs(ey.y - up - 0.0006)) * smoothstep(1.35, 1.0, abs(ue)) * near; al = mix(al, vec3(0.03, 0.022, 0.02), la * (0.62 + 0.36 * fe)); float lb = smoothstep(0.0011, 0.0001, abs(ey.y - lw + 0.0002)) * smoothstep(1.2, 0.9, abs(ue)) * near; al = mix(al, vec3(0.20, 0.10, 0.08), lb * 0.5); }
      else { float ed = smoothstep(0.30, 0.42, atan(e.z, e.x - 0.0655)); al *= 0.93; (void)0; }
      // brows, drawn hair by hair
      float by = clamp((ay - 0.011) / 0.037, 0.0, 1.0), bz = 0.0186 + 0.0025 * (fe + ch) + 0.0022 * smoothstep(0.0, 0.55, by) + 0.0022 * (1.0 - by) - 0.0085 * smoothstep(0.55, 1.0, by); float bt = mix(0.0062, 0.0020, smoothstep(0.25, 1.0, by)) * uPaint.y; float st = noise(vec3(e.y * 850.0 + q.z * 520.0 * sign(e.y), q.z * 260.0 - ay * 260.0, 2.0));
      float bw = smoothstep(bt, bt * 0.35, abs(q.z - bz) + (st - 0.5) * 0.0022) * smoothstep(-0.03, 0.10, (ay - 0.011) / 0.037) * smoothstep(1.12, 0.96, (ay - 0.011) / 0.037) * step(0.035, e.x); al = mix(al, uHair * uHair * 0.9 + 0.004, bw * (0.55 + 0.42 * st) * min(1.0, uPaint.y * 1.1));
      // lips
      float mz = -0.0675, ly = q.y / 0.0262; float corner = 0.0040 * ly * ly; float topL = 0.0078 * pow(max(0.0, 1.0 - ly * ly), 0.7) - 0.0016 * exp(-q.y * q.y / 0.000012), bot = -0.0108 * pow(max(0.0, 1.0 - pow(q.y / 0.0235, 2.0)), 0.6); float z = q.z - mz - corner; float lp = smoothstep(-0.0011, 0.0007, topL - z) * smoothstep(-0.0011, 0.0007, z - bot) * step(0.055, e.x) * smoothstep(1.02, 0.92, ly);
      vec3 lipc = mix(al * vec3(1.02, 0.66, 0.62), uPal2[0], uPaint.z); al = mix(al, lipc, lp * (0.62 + 0.3 * uPaint.z)); gloss = mix(gloss, 0.55, lp); h += sin(e.y * 5200.0) * 0.00006 * lp * fine; al *= 1.0 - 0.75 * smoothstep(0.0014, 0.0002, abs(z)) * smoothstep(1.02, 0.85, ly) * step(0.055, e.x);
      al = mix(al, vec3(0.05, 0.012, 0.012), smoothstep(0.15, 0.6, vJaw) * smoothstep(0.05, 0.3, uFace.w));
      // stubble
      float jaw = smoothstep(-0.030, -0.050, q.z + 0.35 * max(0.0, 0.055 - e.x) * 0.0) * smoothstep(-0.150, -0.105, q.z) * smoothstep(-0.018, 0.012, e.x); jaw = max(jaw * smoothstep(0.012, 0.030, ay + max(0.0, -q.z - 0.050) * 1.4), smoothstep(-0.048, -0.053, q.z) * smoothstep(-0.066, -0.060, q.z) * smoothstep(0.036, 0.028, ay) * front); jaw = max(jaw, smoothstep(0.02, -0.03, q.z) * smoothstep(0.062, 0.068, ay) * smoothstep(-0.004, 0.006, e.x) * smoothstep(0.030, 0.018, e.x)); jaw *= 1.0 - lp;
      float dots = noise(vR * 1500.0); al = mix(al, al * vec3(0.42, 0.46, 0.52) + uHair * 0.02, jaw * uPaint.x * (0.55 + 0.6 * dots * fine + 0.2 * (1.0 - fine)));
      // scalp under thin hair
    }
  } else if (m == 2) {
    float sd = vUV.x > 0.0 ? 1.0 : -1.0; vec3 c = vec3(0.0655 + 0.002 * uKind.x, sd * 0.0318, 0.0); vec3 q = normalize(e - c); vec3 g = vec3(cos(uGaze.y) * cos(uGaze.x), cos(uGaze.y) * sin(uGaze.x), sin(uGaze.y)); float a = acos(clamp(dot(q, g), -1.0, 1.0)); float ir = 0.555 + 0.04 * uKind.x;
    float an = atan(q.z - g.z, q.y - g.y); vec3 iris = uPal[2] * (0.55 + 0.7 * noise(vec3(cos(an) * 9.0, sin(an) * 9.0, a * 12.0)) + 0.5 * smoothstep(0.20, 0.36, a)); al = vec3(0.70, 0.67, 0.64) * (1.0 - 0.18 * smoothstep(0.5, 1.2, a)); al = mix(al, vec3(0.62, 0.40, 0.36), smoothstep(0.9, 1.3, a) * 0.4); al = mix(iris * (1.0 - 0.75 * smoothstep(ir - 0.10, ir, a)), al, smoothstep(ir - 0.03, ir + 0.03, a)); al = mix(vec3(0.006), al, smoothstep(0.20, 0.235, a)); gloss = 1.0; ao *= 0.72 + 0.28 * smoothstep(0.0055, -0.004, e.z); spk = 1.0; h = 0.0;
  } else if (m == 4 || m == 15) {
    float st = noise(vec3(vUV * vec2(700.0, 60.0), 1.0)) * 0.6 + noise(vec3(vR.xy * 900.0, vR.z * 120.0)) * 0.4; al = uHair * uHair * (0.55 + 0.9 * st); if (m == 15) al *= 0.9; if (uPat[4].w > 0.0) al = mix(al, vec3(0.55), uPat[4].w * smoothstep(0.35, 0.75, noise(vR * 420.0) * 0.5 + st * 0.5)); gloss = 0.42; h += st * 0.0006; ao = mix(ao, ao * ao, 0.35);
  } else {
    al = cloth(m, h, gloss);
    if (m == 6 || m == 11 || m == 13) al = mix(al, vec3(1., .85, .72), clamp(uArmorFlash, 0., .75));
    // buttons and the edge of a shirt front
    if ((m == 5 && uPat[5].w < 0.0) || (m == 6 && uPat[6].w < 0.0)) { if (vR.x > 0.0) { float y = vR.y; al *= 1.0 - 0.35 * smoothstep(0.0022, 0.0008, abs(abs(y - 0.0) - 0.0155)); float z = fract(vR.z / 0.086) - 0.5; float b = length(vec2(y, z * 0.086)); al = mix(al, uPal2[m] * 1.0, smoothstep(0.0060, 0.0050, b)); h += smoothstep(0.0065, 0.0045, b) * 0.0010; } }
  }
  if (h != 0.0) { vec3 g = n; bump(g, h); n = normalize(mix(n, g, smoothstep(5.5, 2.5, length(uEye - vP)))); }
  vec3 amb = probe(n); vec3 L = keyDir(vP); float nl = dot(n, L); float fall = keyFall(vP), sh = nl > -0.25 ? shadowAt(vP, normalize(vN)) : 0.0;
  vec3 key = uKeyCol * fall * sh; vec3 dif = key * max(nl, 0.0); if (sss > 0.0) { float w = max(nl + 0.28, 0.0) / 1.28; dif = key * mix(vec3(max(nl, 0.0)), vec3(w), vec3(0.62, 0.30, 0.22)); amb = mix(amb, amb * vec3(1.06, 0.98, 0.96), 0.7); }
  vec3 aoc = sss > 0.0 ? mix(vec3(ao), pow(vec3(ao), vec3(0.62, 0.92, 1.0)), 0.8) : vec3(ao);
  vec3 c = al * (amb * aoc + dif * mix(1.0, ao, 0.35));
  float rough = mix(0.9, 0.18, gloss), a2 = rough * rough * rough * rough; vec3 hv = normalize(L + v); float nh = max(dot(n, hv), 0.0); float D = a2 / (3.14159 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0)); float F = 0.04 + 0.96 * pow(1.0 - max(dot(hv, v), 0.0), 5.0); c += min(D, 16.0) * F * 0.25 * dif * ao;
  float fr = pow(1.0 - max(dot(n, v), 0.0), 4.0); vec3 rr = reflect(-v, n); c += probe(rr) * (0.03 + 0.24 * fr) * (0.25 + 0.75 * gloss) * ao; if (m > 4) c += al * probe(-v) * fr * 0.30 * ao; // soft edge of cloth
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
  if (spk > 0.0) { vec3 up = normalize(vec3(0.0, 0.0, 1.0) + v * 0.9); c += uProbe[4] * smoothstep(0.965, 0.985, dot(rr, up)) * 1.2; }
  oC = vec4(finish(c), uFade);
}`.replace('(void)0;', '');

/** Depth only, for the shadow of the key light. */
export const DEPTH_ROOM_VS = /* glsl */ `#version 300 es
precision highp float; layout(location=0) in vec3 aPos; layout(location=4) in vec4 aDay; uniform mat4 uView, uModel; flat out float vL; out float vZ;
void main(){ vL = floor(aDay.a * 255.0 + 0.5); vec4 p = uModel * vec4(aPos, 1.0); vZ = p.z; gl_Position = uView * p; }`;
export const DEPTH_MAN_VS = /* glsl */ `#version 300 es
precision highp float; layout(location=0) in vec3 aPos; layout(location=4) in uvec4 aB; layout(location=5) in vec4 aW; uniform mat4 uView; uniform vec4 uBone[81]; flat out float vL; out float vZ;
void main(){ vec4 q = vec4(aPos * 1e-4, 1.0); vec3 p = vec3(0.0); for (int i = 0; i < 4; i++) { int k = int(aB[i]) * 3; p += aW[i] * vec3(dot(uBone[k], q), dot(uBone[k + 1], q), dot(uBone[k + 2], q)); } vL = 0.0; vZ = p.z; gl_Position = uView * vec4(p, 1.0); }`;
export const DEPTH_FS = /* glsl */ `#version 300 es
precision highp float; flat in float vL; in float vZ; out vec4 o; void main(){ if (vL >= 251.0 && vL <= 253.0) discard; o = vec4(clamp(vZ / 2.2, 0.0, 1.0), 0.0, 0.0, 1.0); }`;
