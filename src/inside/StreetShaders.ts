import { LIGHT } from './shaders';
import { LANDMARKS } from '../render/Shaders';

export const STREET_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in vec4 aColor;
layout(location=3) in vec2 aStyle;
layout(location=4) in vec3 aNormal;
uniform mat4 uView;
uniform vec4 uAt; // xy anchor, scale, feature (1 fountain, 2 clock, 3 lamp, 4 car)
uniform float uTime;
out vec3 vP, vN, vAlbedo;
out vec2 vUV;
flat out vec2 vStyle;
flat out int vMat;
void main() {
  vN = aNormal; vAlbedo = aColor.rgb * aColor.rgb; vStyle = aStyle;
  vMat = int(aColor.a * 255.0 + 0.5);
  vUV = aUV / ((vMat == 12 || vMat == 25) ? 32000.0 : 256.0);
  vP = aPos * (0.002 * uAt.z) + vec3(uAt.xy,0);
  if (uAt.z == 0.0) {
    vMat = 5;
    vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    vP = vec3(corner * 420.0 - 210.0, -0.005);
  } else if (uAt.w == 1.0 && vMat == 15) {
    // Keep each end of a jet fixed while the pressure varies.
    float r = length(aPos.xy) * .002;
    float q = clamp(r < 1. ? r / .75 : (3.52 - r) / 1.9, 0., 1.);
    vP.z += .17 * q * (1. - q) * sin(uTime * 3.7 + dot(vP.xy,vec2(.8,.4)) - q * 3.);
  } else if (vMat == 8 || vMat == 25) {
    float breeze = sin(1.7*uTime + dot(vP.xy,vec2(0.7,0.3))) + 0.47*sin(3.6*uTime-vP.x*2.3);
    vP.y += breeze * (vMat == 8 ? 0.006 * min(vP.z, 6.0) : 0.058 * abs(aPos.x * 0.002));
  }
  gl_Position = uView * vec4(vP, 1.);
}`;

const SKY = /* glsl */ `
uniform float uNight, uTime;
vec3 sky(vec3 ray) {
  float above = max(0.0, ray.z);
  float facing = max(0.0,dot(ray,uKey.xyz));
  vec3 haze = mix(vec3(0.87,1.07,1.29),vec3(1.38,0.75,0.39),pow(facing,6.) * (1.0-uKey.z));
  vec3 zenith = vec3(.049,.167,.395);
  vec3 sky = mix(haze,zenith,1.-exp(-above*4.1));
  sky += vec3(1.0,0.83,0.64) * (0.22 * pow(facing,7.) + 0.88 * pow(facing,120.) + 8. * pow(facing,1900.));
  return mix(sky, mix(vec3(.024,.039,.075),vec3(.006,.010,.025),above),uNight);
}`;

export const SKY_VS = /* glsl */ `#version 300 es
precision highp float;
uniform vec3 uForward, uRight, uUp;
out vec3 vRay;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1.;
  vRay = uForward + p.x*uRight + p.y*uUp;
  gl_Position = vec4(p,1.,1.);
}`;

export const SKY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vRay;
out vec4 color;
${LIGHT}
${SKY}
void main(){
  vec3 ray = normalize(vRay);
  vec3 c = sky(ray);
  // Thin cloud layers and overlapping slopes above the plain.
  vec3 p = vec3(ray.xy / max(0.06,ray.z+.04) * vec2(2.3,3.8) + uTime*.005,1.3);
  float cloud = 0., density = .46;
  for (int i=0; i<7; i++) {
    cloud += density * noise(p);
    p.xy = mat2(1.86,1.13,-1.13,1.86)*p.xy + vec2(1.7,-4.6);
    density *= .54;
  }
  float cover = smoothstep(.51,.69,cloud) * smoothstep(.018,.23,ray.z);
  vec3 vapor = mix(vec3(.78,.89,1.04),vec3(2.3,2.17,2.03),smoothstep(.48,.65,cloud));
  c = mix(c,vapor,cover*(1.-uNight));
  for(int i=0;i<3;i++) {
    vec3 q = vec3(ray.xy,float(i)*11.);
    float ridge = noise(q*7.)*.091 + noise(q*23.)*.026 + noise(q*65.)*.007 + noise(q*220.)*.0024;
    ridge *= 1.28 - float(i)*.28;
    c = mix(c,c*vec3(.56,.62,.70),1.-smoothstep(ridge-.0015,ridge+.001,ray.z));
  }
  color = vec4(finish(c),1.);
}`;

// Material numbers are defined by scripts/town/geo.py. Distances are metres.
export const STREET_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec3 vP, vN, vAlbedo;
in vec2 vUV;
flat in vec2 vStyle;
flat in int vMat;
out vec4 color;
uniform sampler2D uSigns, uRoad, uSurface;
uniform vec4 uAt;
uniform float uHour;
uniform vec3 uLampPos[8];
${LIGHT}
${SKY}
${LANDMARKS}
// Small stamped plates. The last digits vary with the parking location.
vec3 plate(vec2 q) {
  if (min(q.x, 1.-q.x)<.015 || min(q.y,1.-q.y)<.05) return vec3(.026);
  if (q.x < .09) return vec3(.007,.035,.32);
  const int glyphs[12] = int[12](31599,11415,29671,29647,23497,31183,31215,29257,31727,31695,23533,29842);
  float col = (q.x-.12)*10.;
  if (col<0. || col>=8. || q.y < .16 || q.y>.84) return vec3(.82);
  int i = int(col);
  int digit = i==0 ? 0 : i==1 ? 6 : i==2 ? 10 : i==3 ? 11 : int(hash(vec3(uAt.xy,col-fract(col)))*10.);
  ivec2 pixel = ivec2(fract(col)*4.,(1.-q.y-.16)*7.35);
  bool mark = pixel.x < 3 && ((glyphs[digit] >> (14-pixel.y*3-pixel.x)) & 1) == 1;
  return vec3(mark ? .02 : .82);
}
float seam(vec2 uv) {
  vec2 w = max(fwidth(uv),vec2(.002)), f = abs(fract(uv+.5)-.5);
  vec2 j = (1.-smoothstep(vec2(.008),.016+w,f)) * (1.-smoothstep(vec2(.05),vec2(.23),w));
  return max(j.x,j.y);
}
void main() {
  vec3 v = normalize(uEye-vP), L = uKey.xyz;
  float d = distance(uEye,vP);
  vec3 dx = dFdx(vP), dy = dFdy(vP), n = normalize(cross(dx,dy));
  if (dot(vN,vN) > .1) {
    vec3 g = normalize(vN);
    n = vMat == 8 ? normalize(g + n*.39) : (dot(v,g)>0. ? g : -g);
  }
  vec3 base = vAlbedo, glow = vec3(0.);
  float gloss = .025, ao = .72 + .28 * smoothstep(-.75,.5,n.z);
  float seed = vStyle.y;
  vec2 uv = vUV;
  vec2 wall = vec2(dot(vP.xy, abs(n.yx)),vP.z);
  vec3 refl = reflect(-v,n);
  float relief = 0.;
  if (vMat == 5) {
    vec2 xy = vP.xy*vec2(1,-1);
    vec2 road = xy/300.+.5;
    base = texture(uRoad,clamp(road,.001,.999)).rgb;
    if(max(abs(xy.x),abs(xy.y)) > 149.5) base = vec3(.44,.48,.31);
    bool paved = xy.x > -40. && xy.x < 26. && xy.y > -35. && xy.y < 15.2;
    vec3 detail = texture(uSurface,xy*.53).rgb;
    float aggregate = texture(uSurface,xy*4.13).r;
    float underfoot = 1.-smoothstep(5.,22.,d);
    float stone = hash(vec3(floor(xy*2.5),7.));
    float weathering = noise(vec3(xy*1.17,1.));
    float staining = noise(vec3(xy*.42,3.));
    base *= (.91 + .115*weathering + .075*staining);
    base *= 1. + underfoot * (.53*(aggregate-.5) + (paved ? .12*(stone-.5) : .14*(weathering-.5)));
    if (!paved && max(abs(xy.y-22.)-4.15,abs(xy.x)-128.) < 0.) {
      float tyre = abs(abs(xy.y-22.)-2.12);
      base *= .88+.12*smoothstep(.07,.26,abs(tyre-.78));
    }
    float mortar = paved ? seam(xy * 2.5) : 0.;
    base *= base * (.66 + .62*detail.r - .32*mortar);
    relief = .009 * detail.r + .002*aggregate - mortar*.0038 + .001*stone;
    gloss = paved ? .095 : .035;
  } else if (vMat == 12 || vMat == 25) {
    vec3 sign = texture(uSigns,uv).rgb;
    if (uAt.w == 2.) {
      vec2 q = vP.xy - uAt.xy;
      vec2 dial = vec2(abs(q.x) > abs(q.y) ? q.y : q.x, vP.z - 10.26);
      sign = clockFace(sign, dial, vec3(.975,.957,.89), uHour, clamp(.48 * max(length(dx),length(dy)), .003, .05));
    }
    base = sign*sign;
    if (vMat == 25) {
      float fold = 7.*vP.x + 1.9*vP.z - uTime*3.6;
      base *= .83 + .13*sin(fold) + .06*sin(2.4*fold);
      relief = sin(fold)*.032;
    }
    glow = base*uNight*.15;
  } else if (vMat == 6) {
    float folds = sin(uv.x*38. + 2.*noise(vec3(uv*vec2(3.,.6),seed)));
    float curtain = vStyle.x * smoothstep(.035,.13,abs(fract(uv.x*.65+seed)-.5));
    base = mix(vec3(.012,.02,.027),base*(.37+.15*folds),curtain);
    vec3 reflection = sky(refl);
    float facing = smoothstep(-.04,.12,refl.z-.11*noise(refl*17.));
    reflection *= mix(.08,.64,facing);
    glow = reflection * (.15 + .47 * pow(1.-abs(dot(n,v)),4.));
    glow += uNight * step(.52,seed) * vec3(1.65,.81,.26) * (.56+curtain*(.35+.15*folds));
    if (uAt.w == 4.) {
      float horizon = smoothstep(-.15,.18,refl.z-.21*noise(refl*7.));
      glow = sky(refl) * (.09+.34*pow(1.-abs(dot(v,n)),3.)) * (.28+horizon*.72);
      base = vec3(.013,.019,.022);
    }
    gloss = .62;
    ao *= .53;
  } else if (vMat == 8) {
    // Rounded leaf silhouette, with the light shining through the canopy.
    float x = abs(uv.x-.5);
    float span = sqrt(max(.0,uv.y*(1.-uv.y))) * (.81-.49*uv.y);
    float cuts = .023 * sin(uv.y*66. + seed*12.);
    float blade = min(span+cuts,.48*(1.-uv.y));
    if (x > mix(blade,.5*(1.-uv.y),smoothstep(7.,25.,d))) discard;
    float ribs = smoothstep(.83,.97,cos((uv.y-x*.72)*47.));
    base *= (.59 + .51*seed) * (1. + .17*ribs + .34*exp(-x*95.));
    n = normalize(n + vec3(.13*sign(uv.x-.5),.09*sin(uv.y*4.),0));
    ao = .55+.45*smoothstep(-.6,.9,n.z);
    glow = base * max(0.,dot(-n,L)) * uKeyCol * .26;
  } else if (vMat == 14) {
    vec2 q = vP.xy - uAt.xy;
    vec2 wave = texture(uSurface, q*.46 + vec2(.07,-.11)*uTime).rg
              - texture(uSurface, q*.35 + vec2(-.08,.038)*uTime).rg;
    float foam = 0.;
    if (uAt.w == 1.) {
      vec2 delta = nozzle(q, 0.);
      float radius = length(delta);
      float ripple = sin(radius*41. - uTime*13.5 + wave.x*3.) * exp(-radius*4.3);
      wave += .26 * ripple * delta / max(.01, radius);
      foam = exp(-radius*9.) * (.53 + .47*sin(uTime*11. + radius*24.));
    }
    n = normalize(vec3(wave,1.));
    float fresnel = .07 + .45*pow(1.-max(0.,dot(n,v)),4.);
    base = vec3(.023,.12,.135) + foam*.46; gloss = .69;
    glow = sky(reflect(-v,n)) * fresnel;
  } else if (uAt.w == 1. && vMat == 15) {
    float r = length(vP.xy - uAt.xy);
    float flow = r < 1. ? r/.75 : (3.52-r)/1.9;
    float spray = noise(vec3(vP.xy*11.,(flow-uTime*1.12)*16.));
    base = vec3(.36,.53,.58)*(.45+spray);
    glow = sky(refl)*(.14+.59*spray);
    gloss = .71;
  } else if (vMat == 26) {
    base = mix(plate(uv), vec3(.58), smoothstep(4.,14.,d));
    gloss = .13;
  } else if (vMat == 27) {
    float r = length(uv), angle = atan(uv.y,uv.x);
    float slots = smoothstep(.29,.47,cos(10.*angle))*step(.27,r)*step(r,.53);
    float studs = smoothstep(.53,.80,cos(5.*angle))*step(.12,r)*step(r,.21);
    float rim = (1.-smoothstep(.58,.63,r))*(1.-.92*slots-.63*studs);
    base = mix(vec3(.013),vec3(.39,.41,.44),rim);
    relief = .023 * rim + .006*sin(46.*r) + .002*cos(78.*angle);
    gloss = .015 + .31*rim;
    glow = sky(refl)*.07*rim;
  } else if (vMat == 21) {
    float crack = noise(vec3(uv*vec2(26.,3.),seed));
    float grain = noise(vec3(uv*vec2(110.,17.),seed));
    base *= (.28 + .62*smoothstep(.27,.71,crack) + .55*grain);
    relief = .018*crack + .005*grain;
  } else if (vMat == 9) {
    float plank = fract(uv.x*5.7), fibers = noise(vec3(uv*vec2(70.,4.),seed));
    base *= .58 + .45*fibers + .18*step(.036,plank);
    relief = fibers*.002; gloss = .076;
  } else if (vMat == 20 || vMat == 7 || vMat == 16 || vMat == 18) {
    if (vMat == 7 && uAt.w == 4.) {
      float dust = texture(uSurface,wall*vec2(1.8,1.)).r;
      base = mix(base, vec3(.22,.16,.096), (1.-smoothstep(.23,.83,vP.z))*.47*dust);
    }
    gloss = vMat == 7 ? .32 : .19;
    glow = sky(refl) * gloss * (.08 + .32*max(0.,refl.z));
  } else {
    vec2 q = abs(n.z) > .6 ? vP.xy : wall;
    vec3 plaster = texture(uSurface,q*.46).rgb;
    float weather = noise(vec3(q*vec2(1.65,.32),seed));
    float aged = 1.-smoothstep(.08,.75+weather*.45,vP.z);
    float fleck = texture(uSurface,q*2.6).r;
    float streak = noise(vec3(q*vec2(7.,.52),seed));
    base *= (.53+.34*weather+.47*plaster.r+.13*fleck)*(1.-.39*aged);
    base *= 1.-.24*smoothstep(.54,.97,streak)*(.37+weather);
    if (vMat == 1 || vMat == 24) {
      float drip = exp(-fract(-vP.z/2.86)*7.) * streak;
      base *= 1.-.21*drip;
    }
    relief = plaster.r*.008 + .0014*fleck;
    if(vMat == 2 || vMat == 17 || vMat == 3 || vMat == 11) {
      vec2 g = q*(vMat == 11 ? vec2(1.65,3.2) : vec2(3.6,8.5));
      g.x += mod(floor(g.y),2.)*.5;
      float mortar = seam(g);
      base *= 1.-.32*mortar;
      relief -= mortar*.003;
    }
    if (uAt.w == 3. && vP.z > 2. && base.r > .46) glow += uNight*vec3(4.,2.1,.64);
  }
  vec3 N = n;
  if (relief != 0. && d < 16.) {
    vec3 tx = cross(dy,n), ty = cross(n,dx);
    float det = dot(dx,tx);
    vec3 gradient = tx*dFdx(relief) + ty*dFdy(relief);
    n = normalize(n - gradient * (1.-smoothstep(6.,16.,d)) / (sign(det)*max(1e-11,abs(det)) + 1e-14));
  }
  float sh = shadowAt(vP,N);
  float fade = smoothstep(20.,31.,d);
  sh = mix(sh,.74,fade);
  vec3 ambient = mix(vec3(.183,.236,.342),vec3(.039,.066,.132),uNight) * ao;
  ambient += vec3(.124,.086,.053)*(1.-uNight)*max(0.,1.-n.z);
  float ndl = max(0.,dot(n,L));
  vec3 sun = uKeyCol * ndl * sh;
  vec3 c = base * (ambient + sun) + glow;
  c += sun * gloss * pow(max(0.,dot(reflect(-L,n),v)),18.+120.*gloss)*1.32;
  if (uNight > .01) {
    for (int i=0; i<8; i++) {
      vec3 delta = uLampPos[i]-vP;
      float r2 = dot(delta,delta);
      vec3 light = delta*inversesqrt(max(.001,r2));
      float strength = uNight * (1.-smoothstep(36.,165.,r2)) * (6.3/(2.+r2));
      float spec = pow(max(0.,dot(reflect(-light,n),v)),22.);
      c += (base * max(0.,dot(n,light)) + spec*gloss) * vec3(1.,.55,.22)*strength;
    }
  }
  float air = 1.-exp(-.00185*d-.000026*d*d);
  c = mix(c,sky(-v)*.69,air);
  color = vec4(finish(c),1.);
}`;
