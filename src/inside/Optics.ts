// Local contact shadows from the visible geometry. Sample the depth of the
// finished frame so props, foreground figures and walls can occlude each other.
import { Program, type GL } from './gl';

export const NEAR = 0.08;
export const FAR = 260;

const VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 uv;
flat out float focus;
uniform highp sampler2D uDepth;
uniform vec2 uProjection;
float diopters(vec2 p) {
  return (1. - textureLod(uDepth,p,0.).r * uProjection.y) / uProjection.x;
}
void main() {
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  // Median in diopters keeps a single thin foreground edge from taking focus.
  float a = diopters(vec2(.47,.5)), b = diopters(vec2(.5)), c = diopters(vec2(.53,.5));
  focus = clamp(max(min(a,b),min(c,max(a,b))),0.,2.45);
  gl_Position = vec4(2.*uv-1.,0.,1.);
}`;

const FS = /* glsl */ `#version 300 es
precision highp float;
uniform highp sampler2D uDepth;
uniform sampler2D uScene;
uniform vec2 uHalf;
uniform float uStrength, uAperture;
uniform vec2 uProjection;
flat in float focus;
in vec2 uv;
out vec4 frag;

vec3 viewPos(vec2 p) {
  float z = textureLod(uDepth,p,0.).r;
  float dist = uProjection.x / (1. - z * uProjection.y);
  return vec3((p*2.-1.)*uHalf,-1.) * dist;
}

float visibility(vec3 p, vec2 px) {
  if (-p.z > 64.) return 1.;
  // One-sided tangents keep background samples from tilting the normal at silhouettes.
  vec3 l = p-viewPos(uv-vec2(px.x,0)), r = viewPos(uv+vec2(px.x,0))-p;
  vec3 b = p-viewPos(uv-vec2(0,px.y)), t = viewPos(uv+vec2(0,px.y))-p;
  vec3 normal = normalize(cross(abs(l.z)<abs(r.z) ? l : r, abs(b.z)<abs(t.z) ? b : t));
  float pixelSize = -p.z * 2. * uHalf.y * px.y;
  float radius = min(.85, .16 - p.z*.043);
  float size = clamp(radius/pixelSize,4.,56.);
  float sum = 0.;
  // Spiral in screen pixels, weighted by distance in view space.
  float a = fract(dot(floor(gl_FragCoord.xy),vec2(.754878,.56984))) * 6.283;
  vec2 dir = vec2(cos(a),sin(a));
  for(int i=0; i<14; i++) {
    float f = (float(i)+.5)/14.;
    vec2 delta = round(dir*(1.55+size*f*f));
    vec3 d = viewPos(uv+px*delta)-p;
    float len = max(length(d),.00001);
    sum += max(0.,(dot(normal,d)-.25*pixelSize)/len-.07) * (1.-smoothstep(.08,1.,len/radius));
    dir = mat2(-.73737,.67549,-.67549,-.73737)*dir;
  }
  return 1.-uStrength*min(.49,sum*(1.65/14.));
}

void main() {
  vec2 px = 1. / vec2(textureSize(uScene,0));
  vec3 c = texture(uScene,uv).rgb;
  vec3 blur = textureLod(uScene,uv,1.45).rgb;
  vec3 broad = textureLod(uScene,uv,4.3).rgb;
  vec3 p = viewPos(uv);
  // Only focus on near subjects. Keep the view clear during normal traversal.
  float coc = uAperture * smoothstep(.42,.95,focus) * max(0.,focus + 1./p.z - .22);
  float defocus = smoothstep(.0002,.0026,coc);
  vec3 soft = textureLod(uScene,uv,clamp(log2(1. + coc/px.y),0.,3.25)).rgb;
  c += clamp((c-blur)*.095 + (c-broad)*.045,vec3(-.028),vec3(.028));
  float ao = visibility(p,px);
  c *= vec3(ao,ao,sqrt(ao)*.28+ao*.72);
  c = mix(c,soft,defocus);
  vec3 bright = max(vec3(0.),broad-.68);
  c += bright*.115;
  // Preserve highlight detail while giving midtones more separation.
  c = clamp(c,0.,1.);
  c = mix(c, c*c*(3.-2.*c), .14);
  vec2 q = uv-.5;
  c *= 1.025 - .32*dot(q,q);
  frag = vec4(c,1.);
}`;

export class Optics {
  private readonly program: Program;
  private readonly target: WebGLFramebuffer;
  private readonly depth: WebGLTexture;
  private readonly color: WebGLTexture;
  private readonly msaa?: { fb: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer; samples: number };
  private width = 0;
  private height = 0;
  private enabled = true;
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private gl: GL) {
    this.program = new Program(gl, VS, FS);
    this.target = gl.createFramebuffer()!;
    this.color = gl.createTexture()!;
    this.depth = gl.createTexture()!;
    const samples = (format: number) => Array.from<number>(gl.getInternalformatParameter(gl.RENDERBUFFER,format,gl.SAMPLES));
    const depth = samples(gl.DEPTH_COMPONENT24);
    const available = samples(gl.RGBA8).filter(n => n > 1 && n <= 4 && depth.includes(n));
    if (available.length) {
      this.msaa = { fb: gl.createFramebuffer()!, color: gl.createRenderbuffer()!, depth: gl.createRenderbuffer()!, samples: Math.min(...available) };
    }
  }

  begin(w: number, h: number): void {
    const gl = this.gl;
    const ms = w*h <= 2200000 ? this.msaa : undefined;
    if (w !== this.width || h !== this.height) {
      this.width = w; this.height = h;
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.target);
      const attach = (tex: WebGLTexture, point: number, internal: number, fmt: number, type: number, filter: number) => {
        gl.bindTexture(gl.TEXTURE_2D,tex);
        gl.texImage2D(gl.TEXTURE_2D,0,internal,w,h,0,fmt,type,null);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);
        for (const side of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,side,gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,point,gl.TEXTURE_2D,tex,0);
      };
      attach(this.color,gl.COLOR_ATTACHMENT0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,gl.LINEAR);
      attach(this.depth,gl.DEPTH_ATTACHMENT,gl.DEPTH_COMPONENT24,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,gl.NEAREST);
      this.enabled = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (ms) {
        gl.bindFramebuffer(gl.FRAMEBUFFER,ms.fb);
        const buffer = (b: WebGLRenderbuffer, point: number, fmt: number) => {
          gl.bindRenderbuffer(gl.RENDERBUFFER,b);
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER,ms.samples,fmt,w,h);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER,point,gl.RENDERBUFFER,b);
        };
        buffer(ms.color,gl.COLOR_ATTACHMENT0,gl.RGBA8);
        buffer(ms.depth,gl.DEPTH_ATTACHMENT,gl.DEPTH_COMPONENT24);
        this.enabled &&= gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.enabled ? ms?.fb ?? this.target : null);
  }

  finish(fov: number, street: boolean, firstPerson: boolean, near: number, far: number): void {
    if (!this.enabled) return;
    const gl = this.gl, w = this.width, h = this.height;
    if (w*h <= 2200000 && this.msaa) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.target);
      gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT,gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,this.depth);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,this.color);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    const t = Math.tan(fov*.5);
    this.program.use().i('uScene',0).i('uDepth',1).v2('uHalf',t*w/h,t).f('uStrength',street ? .93 : .69)
      .v2('uProjection',near,1-near/far).f('uAperture',firstPerson && !this.reduceMotion.matches ? .004 : 0);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
}
