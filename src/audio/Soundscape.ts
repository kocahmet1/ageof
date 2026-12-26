// The sound of the place: wind, water, rain, birds by day, crickets by night.
// All of it is synthesized, follows the camera, and stays under the action.

export interface SceneSound {
  /** 0 day .. 1 night */
  night: number;
  hour: number;
  rain: number;
  wind: number;
  /** Shares of the view, 0..1 */
  water: number;
  forest: number;
  /** Burning buildings in view, 0..1 */
  fire: number;
  /** How hard people are fighting in view, 0..1 */
  battle: number;
  /** Closer cameras hear more of the small sounds. */
  close: number;
  /** Visible contemporary Turkish town density, 0..1 */
  urban?: number;
}

const QUIET: SceneSound = { night: 0, hour: 10, rain: 0, wind: 0.2, water: 0, forest: 0, fire: 0, battle: 0, close: 0.5, urban: 0 };
const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface Bed { gain: GainNode; filter: BiquadFilterNode; source: AudioBufferSourceNode }

export class Soundscape {
  private readonly bus: GainNode;
  private readonly far: GainNode;
  private readonly wind: Bed;
  private readonly leaves: Bed;
  private readonly water: Bed;
  private readonly drizzle: Bed;
  private readonly downpour: Bed;
  private readonly blaze: Bed;
  private readonly city: Bed;
  private scene: SceneSound = QUIET;
  private nextBird = 0;
  private nextCricket = 0;
  private nextNight = 0;
  private nextCrackle = 0;
  private nextDrop = 0;
  private nextUrban = 0;
  private readonly noise: AudioBuffer;
  private on = true;

  constructor(private readonly ctx: AudioContext, out: AudioNode, reverb: AudioNode) {
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.0001;
    this.bus.connect(out);
    // Calls across a valley arrive soft and wet.
    this.far = ctx.createGain();
    this.far.gain.value = 1;
    const send = ctx.createGain();
    send.gain.value = 0.55;
    this.far.connect(this.bus);
    this.far.connect(send);
    send.connect(reverb);
    this.noise = this.seamless(5, 0);
    const soft = this.seamless(6, 0.93);
    this.wind = this.bed(soft, 'bandpass', 320, 0.55);
    this.leaves = this.bed(this.noise, 'highpass', 2600, 0.4);
    this.water = this.bed(soft, 'bandpass', 780, 0.8);
    this.drizzle = this.bed(this.noise, 'highpass', 1900, 0.3);
    this.downpour = this.bed(soft, 'lowpass', 900, 0.2);
    this.blaze = this.bed(soft, 'lowpass', 420, 0.5);
    this.city = this.bed(soft, 'bandpass', 185, 0.45);
    const now = ctx.currentTime;
    this.nextBird = now + 1.5;
    this.nextCricket = now + 1;
    this.nextNight = now + 9;
    this.nextUrban = now + 2.5;
  }

  /** Noise whose end folds into its start. `damp` rolls off the top. */
  private seamless(seconds: number, damp: number): AudioBuffer {
    const rate = this.ctx.sampleRate, n = Math.floor(rate * seconds), fold = Math.floor(rate * 0.5);
    const raw = new Float32Array(n + fold);
    let last = 0, peak = 0;
    for (let i = 0; i < raw.length; i++) {
      last = last * damp + (Math.random() * 2 - 1) * (1 - damp);
      raw[i] = last;
      peak = Math.max(peak, Math.abs(last));
    }
    const buffer = this.ctx.createBuffer(1, n, rate), data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const k = i < fold ? i / fold : 1;
      data[i] = (raw[i] * Math.sqrt(k) + (i < fold ? raw[n + i] * Math.sqrt(1 - k) : 0)) / peak * 0.9;
    }
    return buffer;
  }

  private bed(buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number): Bed {
    const source = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus);
    source.start(0, Math.random() * buffer.duration);
    return { gain, filter, source };
  }

  setEnabled(on: boolean): void { this.on = on; }

  /** Call a few times a second with what the camera can see. */
  follow(scene: SceneSound | null): void {
    const now = this.ctx.currentTime;
    this.bus.gain.setTargetAtTime(scene && this.on ? 1 : 0, now, 0.6);
    if (!scene) return;
    this.scene = scene;
    const { night, rain, wind, water, forest, fire, close, battle, urban = 0 } = scene;
    const hush = 1 - 0.55 * battle;
    // Gusts swell and die instead of holding one note.
    const gust = 0.62 + 0.38 * Math.sin(now * 0.31) * Math.sin(now * 0.13 + 1.7);
    this.level(this.wind, (0.05 + 0.17 * wind) * gust * hush * (1 - urban * 0.4));
    this.wind.filter.frequency.setTargetAtTime(230 + 330 * wind * gust + 60 * night, now, 1.2);
    this.level(this.leaves, (0.0035 + 0.03 * forest) * (0.3 + wind) * gust * hush);
    this.level(this.water, 0.2 * Math.min(1, water * 2.4) * (0.6 + 0.4 * close) * hush);
    this.water.filter.frequency.setTargetAtTime(700 + 210 * Math.sin(now * 0.9) + 130 * Math.sin(now * 2.3), now, 0.4);
    this.level(this.drizzle, 0.062 * rain);
    this.level(this.downpour, 0.2 * rain * rain);
    this.level(this.blaze, 0.24 * fire);
    // Warm muffled Anatolian town murmur (quieter after midnight)
    const cityDay = 1 - 0.58 * night;
    this.level(this.city, 0.085 * urban * cityDay * (0.65 + 0.35 * close) * hush);
    this.city.filter.frequency.setTargetAtTime(165 + 85 * cityDay + 30 * Math.sin(now * 0.45), now, 0.9);
  }

  private level(b: Bed, v: number): void { b.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.7); }

  /** Schedule the next small calls just ahead of time. */
  update(): void {
    if (!this.on) return;
    const now = this.ctx.currentTime, ahead = now + 0.25;
    const { night, rain, forest, water, fire, battle, hour } = this.scene;
    if (this.nextBird < ahead) {
      const chorus = hour > 4.8 && hour < 8 ? 2.3 : 1;
      const quiet = night > 0.3 || rain > 0.35 || battle > 0.5;
      if (!quiet && Math.random() < 0.32 + 0.6 * forest) this.bird(Math.max(now, this.nextBird) + rand(0, 0.3), water);
      this.nextBird = Math.max(now, this.nextBird) + rand(0.9, 4.2) / chorus;
    }
    if (this.nextCricket < ahead) {
      if (night > 0.35 && rain < 0.2) this.cricket(Math.max(now, this.nextCricket), night);
      this.nextCricket = Math.max(now, this.nextCricket) + rand(0.28, 0.75);
    }
    if (this.nextNight < ahead) {
      if (night > 0.7 && rain < 0.4 && battle < 0.4) (Math.random() < 0.72 ? this.owl(now + 0.1) : this.howl(now + 0.1));
      else if (water > 0.12 && night > 0.4) this.frog(now + 0.1);
      this.nextNight = now + rand(9, 24);
    }
    if (this.nextCrackle < ahead) {
      if (fire > 0.03) this.tick(Math.max(now, this.nextCrackle), rand(900, 3600), 0.055 * fire * rand(0.4, 1), 0.02);
      this.nextCrackle = Math.max(now, this.nextCrackle) + rand(0.03, 0.2);
    }
    if (this.nextDrop < ahead) {
      if (rain > 0.1) this.tick(Math.max(now, this.nextDrop), rand(1500, 4200), 0.012 * rain * rand(0.4, 1), 0.012);
      this.nextDrop = Math.max(now, this.nextDrop) + rand(0.02, 0.09);
    }
    const urban = this.scene.urban ?? 0;
    if (this.nextUrban < ahead) {
      if (urban > 0.12 && battle < 0.45) {
        const pick = Math.random();
        if (pick < 0.55) {
          this.carPass(now + rand(0.05, 0.3), urban * (1 - 0.45 * night));
        } else if (pick < 0.78 && night < 0.55) {
          this.softHorn(now + rand(0.05, 0.25), urban);
        } else if (night < 0.4) {
          // Gentle neighborhood tea-glass clink / sparrow flutter
          this.tick(now + 0.1, rand(3400, 5200), 0.009 * urban, 0.035);
          this.tick(now + 0.24, rand(3600, 5400), 0.007 * urban, 0.03);
        }
      }
      this.nextUrban = now + rand(3.2, 8.5) / Math.max(0.45, urban);
    }
  }

  /** Soft muffled passing car / dolmuş tire & engine whoosh. */
  private carPass(t: number, strength: number): void {
    const pan = rand(-0.75, 0.75);
    const v = this.voice(pan, this.bus);
    v.gain.gain.value = 1;
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    src.buffer = this.wind.source.buffer;
    src.loop = true;
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    const dur = rand(1.4, 2.5);
    filter.frequency.setValueAtTime(160, t);
    filter.frequency.exponentialRampToValueAtTime(340, t + dur * 0.45);
    filter.frequency.exponentialRampToValueAtTime(135, t + dur);
    const peak = 0.042 * strength;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + dur * 0.42);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(v.gain);
    src.start(t, Math.random() * 3);
    src.stop(t + dur + 0.05);
    v.end(t + dur + 0.2);
  }

  /** Distant, friendly Turkish double-tap traffic horn. */
  private softHorn(t: number, strength: number): void {
    const v = this.voice(rand(-0.85, 0.85), this.far);
    v.gain.gain.value = 1;
    const base = rand(395, 465);
    const peak = 0.011 * strength;
    for (const [off, len] of [[0, 0.11], [0.16, 0.14]] as const) {
      this.whistle(v.gain, t + off, base, base * 0.99, len, peak, 'triangle', 0.5);
      this.whistle(v.gain, t + off, base * 1.25, base * 1.24, len, peak * 0.7, 'sine', 0.5);
    }
    v.end(t + 0.6);
  }

  private voice(pan: number, dest: AudioNode = this.far): { gain: GainNode; end: (t: number) => void } {
    const gain = this.ctx.createGain(), panner = this.ctx.createStereoPanner();
    gain.gain.value = 0;
    panner.pan.value = pan;
    gain.connect(panner);
    panner.connect(dest);
    return { gain, end: t => { window.setTimeout(() => panner.disconnect(), Math.max(0, (t - this.ctx.currentTime) * 1000 + 250)); } };
  }

  /** One whistled syllable that slides between two pitches. */
  private whistle(out: GainNode, t: number, from: number, to: number, length: number, peak: number, type: OscillatorType = 'sine', bend = 0.5): void {
    const osc = this.ctx.createOscillator(), env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(from + (to - from) * 1.1, t + length * bend);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + Math.min(0.02, length * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0008, t + length);
    osc.connect(env);
    env.connect(out);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  private bird(t: number, water: number): void {
    const v = this.voice(rand(-0.85, 0.85)), loud = rand(0.010, 0.034);
    v.gain.gain.value = 1;
    let end = t;
    const kind = Math.random();
    if (water > 0.25 && kind < 0.2) {
      // A gull over the river.
      for (let i = 0; i < 3; i++) { this.whistle(v.gain, end, 1350, 980, 0.24, loud * 0.8, 'triangle', 0.3); end += 0.3; }
    } else if (kind < 0.36) {
      // Two-note song, repeated like a creaking gate.
      const high = rand(4300, 5200), low = high * 0.78, n = 2 + Math.floor(rand(0, 4));
      for (let i = 0; i < n; i++) {
        this.whistle(v.gain, end, high, high * 0.98, 0.11, loud); this.whistle(v.gain, end + 0.14, low, low * 0.98, 0.12, loud);
        end += 0.32;
      }
    } else if (kind < 0.62) {
      // A rising warble ending in a trill.
      const base = rand(2700, 3700);
      for (let i = 0; i < 4; i++) { this.whistle(v.gain, end, base * rand(0.86, 1.16), base * rand(0.9, 1.36), rand(0.07, 0.16), loud); end += rand(0.1, 0.19); }
      for (let i = 0; i < 9; i++) { this.whistle(v.gain, end, base * 1.42, base * 1.18, 0.042, loud * (1 - i * 0.07)); end += 0.052; }
    } else if (kind < 0.8) {
      // Thin chirps from the hedge.
      const p = rand(5200, 6600), n = 2 + Math.floor(rand(0, 5));
      for (let i = 0; i < n; i++) { this.whistle(v.gain, end, p, p * 0.72, 0.055, loud * 0.8); end += rand(0.09, 0.26); }
    } else if (kind < 0.92) {
      // Wood dove.
      for (const [d, f, l] of [[0, 1, 0.26], [0.36, 1.13, 0.46], [0.94, 1, 0.24], [1.24, 0.98, 0.24]]) {
        this.whistle(v.gain, t + d, 430 * f, 405 * f, l, loud * 1.25, 'sine', 0.4);
        end = t + d + l;
      }
    } else {
      // Cuckoo, far off.
      for (let i = 0; i < 3; i++) { this.whistle(v.gain, end, 690, 684, 0.15, loud * 1.1); this.whistle(v.gain, end + 0.27, 560, 552, 0.24, loud * 1.1); end += 1.05; }
    }
    v.end(end + 0.5);
  }

  private cricket(t: number, night: number): void {
    const v = this.voice(rand(-0.95, 0.95), this.bus);
    v.gain.gain.value = 1;
    const pitch = rand(4100, 4900), loud = rand(0.003, 0.0095) * night;
    let end = t;
    for (let i = 0; i < 3 + Math.floor(rand(0, 3)); i++) { this.whistle(v.gain, end, pitch, pitch * 0.995, 0.034, loud, 'triangle'); end += 0.047; }
    v.end(end);
  }

  private owl(t: number): void {
    const v = this.voice(rand(-0.7, 0.7)), f = rand(330, 390);
    v.gain.gain.value = 1;
    for (const [d, l] of [[0, 0.5], [0.95, 0.17], [1.2, 0.17], [1.45, 0.75]]) this.whistle(v.gain, t + d, f, f * 0.95, l, 0.034, 'sine', 0.35);
    v.end(t + 3);
  }

  private howl(t: number): void {
    const v = this.voice(rand(-0.8, 0.8));
    v.gain.gain.value = 1;
    this.whistle(v.gain, t, 270, 455, 1.0, 0.012, 'triangle', 0.8);
    this.whistle(v.gain, t + 0.75, 460, 330, 2.0, 0.015, 'triangle', 0.65);
    v.end(t + 4);
  }

  private frog(t: number): void {
    const v = this.voice(rand(-0.6, 0.6), this.bus);
    v.gain.gain.value = 1;
    let end = t;
    for (let i = 0; i < 7; i++) { this.whistle(v.gain, end, 640, 410, 0.07, 0.011, 'square'); end += rand(0.14, 0.21); }
    v.end(end);
  }

  private tick(t: number, frequency: number, peak: number, length: number): void {
    const src = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), env = this.ctx.createGain();
    src.buffer = this.noise;
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = 3;
    env.gain.setValueAtTime(peak * 6, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.bus);
    src.start(t, Math.random() * 4, length + 0.02);
  }

  /** The flash comes first, the rumble a moment later. */
  thunder(): void {
    if (!this.on) return;
    const t = this.ctx.currentTime + rand(0.35, 1.6);
    const src = this.ctx.createBufferSource(), low = this.ctx.createBiquadFilter(), env = this.ctx.createGain();
    src.buffer = this.wind.source.buffer;
    src.loop = true;
    low.type = 'lowpass';
    low.frequency.setValueAtTime(900, t);
    low.frequency.exponentialRampToValueAtTime(75, t + 3.4);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.75, t + 0.05);
    for (let i = 1; i < 6; i++) env.gain.linearRampToValueAtTime(rand(0.16, 0.6) * (1 - i / 7), t + i * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0005, t + 5);
    src.connect(low);
    low.connect(env);
    env.connect(this.far);
    src.start(t);
    src.stop(t + 5.1);
  }

  destroy(): void {
    for (const b of [this.wind, this.leaves, this.water, this.drizzle, this.downpour, this.blaze, this.city]) {
      try { b.source.stop(); } catch { /* already stopped */ }
      b.gain.disconnect();
    }
    this.bus.disconnect();
    this.far.disconnect();
  }
}
