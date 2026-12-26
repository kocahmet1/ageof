// The little WebGL that the close-up view needs.
export type GL = WebGL2RenderingContext;

export class Program {
  readonly id: WebGLProgram;
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  constructor(readonly gl: GL, vs: string, fs: string) {
    const make = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const a = make(gl.VERTEX_SHADER, vs), b = make(gl.FRAGMENT_SHADER, fs);
    this.id = gl.createProgram()!;
    gl.attachShader(this.id, a);
    gl.attachShader(this.id, b);
    gl.linkProgram(this.id);
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(a)}${gl.getShaderInfoLog(b)}${gl.getProgramInfoLog(this.id)}`);
    gl.deleteShader(a);
    gl.deleteShader(b);
  }
  u(name: string): WebGLUniformLocation | null {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.id, name));
    return this.at.get(name)!;
  }
  use(): this { this.gl.useProgram(this.id); return this; }
  f(n: string, x: number): this { this.gl.uniform1f(this.u(n), x); return this; }
  i(n: string, x: number): this { this.gl.uniform1i(this.u(n), x); return this; }
  v2(n: string, x: number, y: number): this { this.gl.uniform2f(this.u(n), x, y); return this; }
  v3(n: string, v: ArrayLike<number>): this { this.gl.uniform3f(this.u(n), v[0], v[1], v[2]); return this; }
  v4(n: string, v: ArrayLike<number>): this { this.gl.uniform4f(this.u(n), v[0], v[1], v[2], v[3]); return this; }
  v3s(n: string, v: Float32Array): this { this.gl.uniform3fv(this.u(n), v); return this; }
  v4s(n: string, v: Float32Array): this { this.gl.uniform4fv(this.u(n), v); return this; }
  m4(n: string, m: Float32Array): this { this.gl.uniformMatrix4fv(this.u(n), false, m); return this; }
}

/** Fetches a gzipped file and unpacks it. */
export async function unpack(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const raw = new Uint8Array(await res.arrayBuffer());
  // Some servers undo the gzip on the way.
  if (raw[0] !== 0x1f || raw[1] !== 0x8b) return raw.buffer as ArrayBuffer;
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
