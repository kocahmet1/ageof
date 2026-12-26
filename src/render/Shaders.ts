// All GLSL in one place. Colors stay in the display space the art was painted
// in: light is a multiplier around 1, so noon looks like the original paint.

const HEAD = `#version 300 es
precision highp float;
`;

const MESH = `
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
vec4 place(vec2 p) {
  return vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(p, 1.0)).xy, 0.0, 1.0);
}
`;

const SKY = `
uniform float uTime;
uniform vec3 uSun;       // toward the sun, tile space
uniform float uSunTan;   // tangent of its height above the horizon
uniform vec3 uSunColor;  // direct light on level ground
uniform vec3 uSkyColor;  // light from everywhere else
uniform vec3 uReflect;   // what still water mirrors
uniform float uWet;
uniform float uRain;
uniform float uWind;
uniform float uClose;    // 0 far away .. 1 right up close
uniform float uBrook;    // 1 where the water is a muddy village stream
uniform vec4 uLandScale; // tile -> land map: xy scale, zw offset
uniform sampler2D uLand;
uniform sampler2D uWear;
uniform sampler2D uNoise;
vec2 landUV(vec2 tile) { return tile * uLandScale.xy + uLandScale.zw; }
float sunSeen(float horizon) {
  return 1.0 - smoothstep(uSunTan * 0.78, uSunTan * 1.12, horizon * 1.275);
}
`;

export const GROUND_VERT = HEAD + MESH + `
in vec2 aPosition;
in vec2 aUV;
in vec2 aTile;
in vec3 aNormal;
out vec2 vUV;
out vec2 vTile;
out vec3 vNormal;
void main() {
  gl_Position = place(aPosition);
  vUV = aUV;
  vTile = aTile;
  vNormal = aNormal;
}`;

export const GROUND_FRAG = HEAD + SKY + `
in vec2 vUV;
in vec2 vTile;
in vec3 vNormal;
out vec4 finalColor;
uniform sampler2D uGround;
uniform vec2 uTexel;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.56, 0.14)); }

void main() {
  vec2 at = landUV(vTile);
  vec4 land = texture(uLand, at);
  vec4 wear = texture(uWear, at);
  vec4 slow = texture(uNoise, vTile * 0.083);
  vec4 grain = texture(uNoise, vTile * 1.37);
  vec4 paint = texture(uGround, vUV);
  vec3 albedo = paint.rgb;
  float water = 1.0 - paint.a;
  vec3 N = normalize(vNormal);

  // Brush strokes become tiny ridges that catch the current sun.
  vec2 step = uTexel * 1.6 * vec2(0.985, 0.174);
  float ridge = lum(texture(uGround, vUV + step).rgb) - lum(texture(uGround, vUV - step).rgb);

  // Broad drifts of dry and lush growth break up the evenness.
  float drift = slow.b - 0.5;
  albedo *= 1.0 + vec3(0.1, 0.04, -0.06) * drift * 1.6 * (1.0 - water);
  float close = texture(uNoise, vTile * 5.3).a - 0.5;
  albedo *= 1.0 + close * 0.42 * uClose * (1.0 - water);

  // Feet and wheels wear the grass to bare earth.
  float worn = smoothstep(0.2, 0.68, wear.r + (grain.b - 0.5) * 0.44) * (1.0 - smoothstep(0.05, 0.2, water));
  vec3 earth = mix(vec3(0.52, 0.405, 0.265), vec3(0.67, 0.55, 0.375), grain.a) * (0.72 + 0.62 * lum(albedo));
  albedo = mix(albedo, earth, worn * 0.8);

  // Banks shed their turf and show the ribs of the hill.
  float steep = smoothstep(0.03, 0.085, 1.0 - N.z + (grain.b - 0.5) * 0.035 + (slow.b - 0.5) * 0.02) * (1.0 - smoothstep(0.02, 0.1, water));
  float strata = texture(uNoise, vec2(vTile.x * 0.21 + vTile.y * 0.13, land.a * 7.0)).b;
  vec3 rock = mix(vec3(0.37, 0.33, 0.255), vec3(0.72, 0.65, 0.51), clamp(strata * 0.75 + (grain.a - 0.5) * 1.1 + 0.1, 0.0, 1.0));
  float outcrop = smoothstep(0.5, 0.66, texture(uNoise, vTile * 0.29).b + (grain.a - 0.5) * 0.35);
  albedo = mix(albedo * (1.0 - 0.1 * steep), rock, steep * (0.1 + 0.72 * outcrop));

  // Gravel, cracks and clods keep bare soil from looking airbrushed.
  float soil = smoothstep(0.02, 0.2, albedo.r - albedo.g) * (1.0 - water);
  float clod = texture(uNoise, vTile * 0.61).b, chip = texture(uNoise, vTile * 3.1).a;
  albedo *= 1.0 + soil * ((clod - 0.5) * 0.46 + (chip - 0.5) * 0.3 - smoothstep(0.06, 0.0, abs(grain.b - 0.5)) * 0.13);

  float facing = clamp(max(dot(N, uSun), 0.0) / uSun.z, 0.0, 1.9);
  // Exaggerate the turn of the land a little, as a painter would.
  facing = clamp(1.0 + (facing - 1.0) * 1.2, 0.34, 1.9);
  float seen = sunSeen(land.r);
  float open = mix(0.62, 1.0, smoothstep(0.06, 0.48, land.g)) * (0.84 + 0.32 * land.g);
  open *= 1.0 - 0.16 * steep * smoothstep(-0.05, 0.3, N.x + N.y);
  open *= 1.0 - wear.g * 0.62;
  vec3 light = uSkyColor * open + uSunColor * facing * seen * (1.0 - wear.g * 0.3);
  // The lip of a hill catches the light.
  light *= 1.0 + 0.2 * smoothstep(0.56, 0.82, land.g);
  light *= 1.0 + ridge * (0.75 + 0.55 * uClose) * seen;
  vec3 color = albedo * light;

  // Rain darkens the soil and lies in the hollows.
  float basin = texture(uNoise, vTile * 0.37).b;
  float puddle = smoothstep(0.62, 0.7, basin * 0.7 + slow.b * 0.3 + (0.5 - land.g) * 0.4 + (soil + worn) * 0.07 - 0.055)
    * smoothstep(0.985, 0.998, N.z) * uWet;
  color *= 1.0 - 0.25 * uWet * (1.0 - water);
  vec2 ring = (texture(uNoise, vTile * 2.6 + vec2(uTime * 0.31, -uTime * 0.27)).rg - 0.5) * uRain;
  color = mix(color, uReflect * (0.84 + ring.x * 1.6), puddle * (0.24 + 0.3 * soil));
  color *= 1.0 - 0.3 * uWet * smoothstep(0.55, 0.63, basin * 0.7 + slow.b * 0.3) * (1.0 - puddle) * soil;

  float body = smoothstep(0.03, 0.17, water);
  if (body > 0.0) {
    vec2 a = texture(uNoise, vTile * 0.19 + vec2(0.011, 0.006) * uTime).rg;
    vec2 b = texture(uNoise, vTile * 0.43 + vec2(-0.014, 0.017) * uTime).rg;
    vec2 swell = (a + b - 1.0) * (1.0 + 0.7 * uWind) + ring * 1.5;
    vec3 bed = texture(uGround, vUV + swell * uTexel * 5.0).rgb * mix(vec3(1.0), vec3(1.06, 0.9, 0.66), uBrook);
    float deep = smoothstep(0.12, 0.92, land.b + (slow.b - 0.5) * 0.24);
    vec3 depth = mix(bed * vec3(0.74, 1.0, 0.98), mix(vec3(0.045, 0.2, 0.255), vec3(0.17, 0.2, 0.115), uBrook), 0.18 + 0.64 * deep);
    vec3 W = normalize(vec3(swell * 0.62, 1.0));
    vec3 V = vec3(0.6124, 0.6124, 0.5);
    float skyward = 0.13 + 0.62 * pow(1.0 - max(dot(W, V), 0.0), 2.4);
    vec3 H = normalize(uSun + V);
    float glint = pow(max(dot(W, H), 0.0), 190.0) * seen;
    vec3 pond = mix(depth * (uSkyColor + uSunColor * seen), uReflect, skyward);
    pond += uSunColor * glint * 1.5;
    // Small waves break against the bank.
    float lap = sin(water * 34.0 - uTime * 1.35 + slow.b * 21.0) * 0.5 + 0.5;
    float rim = smoothstep(0.05, 0.13, water) * (1.0 - smoothstep(0.16, 0.44, water));
    float foam = rim * smoothstep(0.6, 0.98, lap + (grain.b - 0.5) * 0.7);
    foam = max(foam, (1.0 - smoothstep(0.045, 0.1, abs(water - 0.11))) * (0.35 + 0.65 * grain.a));
    pond = mix(pond, vec3(0.93, 0.965, 0.94) * (uSkyColor + uSunColor * seen), foam * (0.62 - 0.36 * uBrook));
    color = mix(color, pond, body);
  }
  finalColor = vec4(color, 1.0);
}`;

export const GRASS_VERT = HEAD + MESH + SKY + `
in vec2 aPosition; // root, world pixels
in vec2 aReach;    // corner relative to the root
in vec2 aUV;
in vec2 aTile;
in vec4 aTint;     // color of the ground below, a = how much the art takes it
in vec2 aSway;     // phase, lean at this corner
out vec2 vUV;
out vec4 vTint;
out vec3 vLight;
void main() {
  vec2 at = landUV(aTile);
  vec4 land = texture(uLand, at);
  vec4 wear = texture(uWear, at);
  float size = 1.0 - smoothstep(0.12, 0.5, max(wear.b, wear.r * 0.95));
  float gust = texture(uNoise, aTile * 0.045 - vec2(0.045, 0.012) * uTime).b;
  float lean = (gust - 0.32) * (1.1 + 1.9 * uWind) * 5.2 + sin(uTime * (2.3 + uWind * 1.6) + aSway.x) * (0.55 + 0.7 * uWind);
  vec2 p = aPosition + aReach * size;
  p.x += lean * aSway.y * size;
  p.y += abs(lean) * 0.16 * aSway.y * size;
  gl_Position = place(p);
  if (size < 0.03) gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  vUV = aUV;
  vTint = aTint;
  float open = mix(0.6, 1.0, smoothstep(0.12, 0.5, land.g)) * (1.0 - wear.g * 0.5);
  vec2 ahead = vec2(0.985, 0.174) * uLandScale.xy * 0.6;
  float rise = texture(uLand, at + ahead).a - texture(uLand, at - ahead).a;
  float facing = clamp(1.0 + rise * 4.6, 0.3, 1.5);
  vLight = (uSkyColor * open + uSunColor * facing * sunSeen(land.r) * (0.94 + 0.3 * gust * aSway.y)) * (1.0 - 0.2 * uWet);
}`;

export const GRASS_FRAG = HEAD + `
in vec2 vUV;
in vec4 vTint;
in vec3 vLight;
out vec4 finalColor;
uniform sampler2D uBlades;
uniform float uOpacity;
void main() {
  vec4 c = texture(uBlades, vUV);
  // Blades carry the hue of the ground they grow from.
  vec3 own = c.rgb;
  vec3 tinted = c.rgb * vTint.rgb * 1.72;
  finalColor = vec4(mix(own, tinted, vTint.a) * vLight, c.a) * uOpacity;
}`;

export const QUAD_VERT = HEAD + MESH + `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
void main() { gl_Position = place(aPosition); vUV = aUV; }`;

/** Silhouettes were drawn solid at half size. Blend them once, with a penumbra. */
export const SHADOW_FRAG = HEAD + `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uMask;
uniform vec2 uTexel;
uniform vec4 uInk;
uniform float uSoft;
void main() {
  float s = texture(uMask, vUV).a * 0.25;
  vec2 d = uTexel * uSoft;
  s += (texture(uMask, vUV + d * vec2(1.0, 0.45)).a + texture(uMask, vUV - d * vec2(1.0, 0.45)).a
    + texture(uMask, vUV + d * vec2(-0.45, 0.8)).a + texture(uMask, vUV - d * vec2(-0.45, 0.8)).a) * 0.125;
  s += (texture(uMask, vUV + d * vec2(2.1, 0.0)).a + texture(uMask, vUV - d * vec2(2.1, 0.0)).a
    + texture(uMask, vUV + d * vec2(0.0, 1.5)).a + texture(uMask, vUV - d * vec2(0.0, 1.5)).a) * 0.0625;
  float a = s * uInk.a;
  finalColor = vec4(uInk.rgb * a, a);
}`;

export const FOG_FRAG = HEAD + `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uSeen;  // R unexplored, G out of sight
uniform sampler2D uNoise;
uniform vec4 uSpan;       // uv -> tile: xy scale, zw offset
uniform vec4 uSeenSpan;   // tile -> visibility map
uniform vec2 uMap;        // playable tiles
uniform float uTime;
uniform float uMist;
uniform vec3 uMistColor;
void main() {
  vec2 tile = vUV * uSpan.xy + uSpan.zw;
  vec2 drift = vec2(0.006, -0.0025) * uTime;
  vec4 a = texture(uNoise, tile * 0.047 + drift);
  vec4 b = texture(uNoise, tile * 0.128 - drift * 1.7 + a.rg * 0.05);
  float cloud = a.b * 0.62 + b.b * 0.38;
  // Let the edge curl like mist rather than follow the tile grid.
  vec2 curl = (vec2(a.b, b.b) - 0.5) * 1.9;
  vec2 seen = texture(uSeen, (tile + curl) * uSeenSpan.xy + uSeenSpan.zw).rg;
  vec2 outside = max(-tile, tile - uMap);
  float past = max(max(outside.x, outside.y), 0.0);
  float rim = smoothstep(0.0, 6.2, past + (cloud - 0.5) * 2.6 * min(past, 1.0));
  float dark = smoothstep(0.08, 0.9, seen.r + (cloud - 0.5) * 1.5 * seen.r * (1.0 - seen.r));
  dark = max(dark, rim);
  float shroud = seen.g * (0.47 + 0.09 * (cloud - 0.5));
  vec3 night = mix(vec3(0.018, 0.028, 0.041), vec3(0.092, 0.122, 0.152), smoothstep(0.38, 0.86, cloud));
  float alpha = max(dark * 0.985, shroud);
  vec3 color = mix(vec3(0.035, 0.05, 0.075), night, dark);
  // Ground mist pools over the land that can be seen.
  float bank = uMist * smoothstep(0.46, 0.82, cloud) * (1.0 - dark) * 0.52;
  color = mix(color, uMistColor, bank / max(alpha + bank * (1.0 - alpha), 0.001));
  alpha += bank * (1.0 - alpha);
  finalColor = vec4(color * alpha, alpha);
}`;

export const BRIGHT_FRAG = HEAD + `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uScene;
uniform sampler2D uLight;
uniform vec2 uTexel;
uniform float uFloor;
void main() {
  vec3 c = (texture(uScene, vUV + uTexel * vec2(1.0, 1.0)).rgb + texture(uScene, vUV + uTexel * vec2(-1.0, 1.0)).rgb
    + texture(uScene, vUV + uTexel * vec2(1.0, -1.0)).rgb + texture(uScene, vUV + uTexel * vec2(-1.0, -1.0)).rgb) * 0.25;
  c *= texture(uLight, vUV).rgb * 2.0;
  float peak = max(c.r, max(c.g, c.b));
  finalColor = vec4(c * smoothstep(uFloor, uFloor + 0.34, peak), 1.0);
}`;

export const BLUR_FRAG = HEAD + `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uScene;
uniform vec2 uStep;
void main() {
  vec3 c = texture(uScene, vUV).rgb * 0.227;
  c += (texture(uScene, vUV + uStep * 1.385).rgb + texture(uScene, vUV - uStep * 1.385).rgb) * 0.3162;
  c += (texture(uScene, vUV + uStep * 3.231).rgb + texture(uScene, vUV - uStep * 3.231).rgb) * 0.0703;
  finalColor = vec4(c, 1.0);
}`;

export const FINISH_FRAG = HEAD + `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uScene;
uniform sampler2D uLight;
uniform sampler2D uBloom;
uniform sampler2D uNoise;
uniform vec2 uSize;
uniform vec2 uCamera;
uniform float uZoom;
uniform float uTime;
uniform float uGlow;
uniform float uNight;
uniform float uGolden;
uniform float uRain;
uniform float uWind;
uniform float uFlash;
uniform float uVignette;
uniform float uRich;
float drops(vec2 p, float n, float speed, float seed) {
  p.x += p.y * (0.1 + 0.16 * uWind);
  vec2 cell = vec2(floor(p.x * n), 0.0);
  float r = fract(sin(cell.x * 91.7 + seed) * 43758.5);
  float y = fract(p.y * (1.1 + r * 0.7) - uTime * speed * (0.8 + 0.5 * r) + r * 17.0);
  float x = abs(fract(p.x * n) - 0.5);
  return smoothstep(0.16, 0.0, x) * smoothstep(0.0, 0.03, y) * smoothstep(0.17, 0.05, y) * step(0.42, r);
}
void main() {
  vec3 scene = texture(uScene, vUV).rgb;
  vec3 light = texture(uLight, vUV).rgb * 2.0;
  // Painted flames and lit windows keep their own glow after dark.
  float ember = uNight * smoothstep(0.46, 0.78, scene.r - scene.b) * smoothstep(0.84, 0.99, scene.r);
  vec3 c = scene * mix(light, max(light, vec3(1.02, 0.96, 0.9)), ember);
  // Lamps saturate like film instead of clipping to white.
  c = c / (1.0 + max(vec3(0.0), c - 0.74) * 0.95) * 1.05;
  c += texture(uBloom, vUV).rgb * uGlow;

  // Low sun rakes across the valley in soft shafts.
  vec2 world = uCamera + (vUV - 0.5) * uSize / uZoom;
  float ray = texture(uNoise, vec2(dot(world, vec2(0.00062, -0.00091)) + uTime * 0.0016, uTime * 0.0011)).b;
  c += vec3(1.0, 0.68, 0.34) * smoothstep(0.52, 0.86, ray) * uGolden * 0.105 * (1.0 - vUV.y * 0.45);

  if (uRain > 0.01) {
    vec2 p = vec2(vUV.x * uSize.x / uSize.y, vUV.y);
    float fall = drops(p, 74.0, 2.5, 1.0) * 0.5 + drops(p * 1.3, 58.0, 1.9, 7.0) * 0.7 + drops(p * 0.62, 66.0, 3.2, 3.0);
    c = mix(c, vec3(0.7, 0.77, 0.83) * (0.3 + 0.62 * dot(light, vec3(0.33))), clamp(fall * 0.2 * uRain, 0.0, 0.5));
  }
  c += c * uFlash * 0.85 + vec3(0.42, 0.5, 0.62) * uFlash * 0.17;

  // Finish: a gentle film curve, cool shadows and warm lights.
  float l = dot(c, vec3(0.28, 0.6, 0.12));
  c = mix(vec3(l), c, 1.0 + 0.13 * uRich);
  vec3 curve = clamp(c, 0.0, 1.0);
  curve = curve * curve * (3.0 - 2.0 * curve);
  c = mix(c, curve, 0.27 * uRich);
  c += (mix(vec3(-0.008, 0.002, 0.02), vec3(0.021, 0.007, -0.015), smoothstep(0.1, 0.75, l))) * uRich;
  c = mix(c, 1.0 - exp(-(c - 0.78) / 0.22) * 0.22, step(vec3(0.78), c));
  vec2 q = vUV - 0.5;
  c *= 1.0 - uVignette * smoothstep(0.16, 0.62, dot(q, q) * 1.25);
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - 0.5) / 255.0;
  finalColor = vec4(c, 1.0);
}`;
