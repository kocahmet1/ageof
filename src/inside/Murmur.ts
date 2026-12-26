// Small sounds of a room, made on the spot: voices one cannot make out, glasses, tiles, a bouncing ball.
export class Murmur {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private voices: Array<{ gain: GainNode; band: BiquadFilterNode; next: number }> = [];
  private noise!: AudioBuffer;
  start(volume: number): void {
    try {
      this.ctx ??= new AudioContext();
      const c = this.ctx;
      void c.resume();
      if (!this.out) {
        this.out = c.createGain(); this.out.gain.value = 0; this.out.connect(c.destination);
        this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
        const d = this.noise.getChannelData(0); let b = 0;
        for (let i = 0; i < d.length; i++) { b = b * 0.96 + (Math.random() * 2 - 1) * 0.28; d[i] = b; }
        for (let i = 0; i < 5; i++) {
          // a voice: a buzz with two moving formants
          const osc = c.createOscillator(), n = c.createBufferSource(), band = c.createBiquadFilter(), gain = c.createGain(), mix = c.createGain();
          osc.type = 'sawtooth'; osc.frequency.value = 95 + i * 27; n.buffer = this.noise; n.loop = true; band.type = 'bandpass'; band.frequency.value = 480; band.Q.value = 3; gain.gain.value = 0; mix.gain.value = 0.25;
          osc.connect(mix); mix.connect(band); n.connect(band); band.connect(gain); gain.connect(this.out); osc.start(); n.start(0, i * 0.5);
          this.voices.push({ gain, band, next: 0 });
        }
      }
      this.out.gain.setTargetAtTime(volume * 0.5, c.currentTime, 0.6);
    } catch { this.ctx = null; }
  }
  stop(): void { if (this.ctx) this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25); }
  /** talkers: how many are speaking within earshot, 0..5. */
  update(talkers: number): void {
    const c = this.ctx; if (!c) return;
    this.voices.forEach((v, i) => {
      if (c.currentTime < v.next) return;
      const on = i < talkers && Math.random() > 0.18;
      v.next = c.currentTime + 0.09 + Math.random() * 0.17;
      v.gain.gain.setTargetAtTime(on ? 0.05 + Math.random() * 0.09 : 0, c.currentTime, 0.035);
      v.band.frequency.setTargetAtTime(320 + Math.random() * 900, c.currentTime, 0.04);
    });
  }
  play(kind: 'glass' | 'ball' | 'tile' | 'laugh' | 'door' | 'net', loud: number): void {
    const c = this.ctx; if (!c || loud < 0.03) return;
    const t = c.currentTime, g = c.createGain(); g.connect(this.out);
    const tone = (f: number, a: number, len: number, type: OscillatorType = 'sine', to = f) => { const o = c.createOscillator(), q = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + len); q.gain.setValueAtTime(a * loud, t); q.gain.exponentialRampToValueAtTime(0.0004, t + len); o.connect(q); q.connect(g); o.start(t); o.stop(t + len + 0.02); };
    const hiss = (f: number, a: number, len: number) => { const n = c.createBufferSource(), b = c.createBiquadFilter(), q = c.createGain(); n.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 1.2; q.gain.setValueAtTime(a * loud, t); q.gain.exponentialRampToValueAtTime(0.0004, t + len); n.connect(b); b.connect(q); q.connect(g); n.start(t, Math.random() * 2); n.stop(t + len + 0.02); };
    if (kind === 'glass') { tone(3150, 0.13, 0.22); tone(5230, 0.07, 0.16); } else if (kind === 'tile') { hiss(2600, 0.5, 0.05); tone(1900, 0.05, 0.04, 'triangle'); }
    else if (kind === 'ball') { tone(125, 0.5, 0.13, 'sine', 62); hiss(700, 0.35, 0.06); } else if (kind === 'net') hiss(3400, 0.7, 0.24); else if (kind === 'door') { tone(1318, 0.07, 0.5); tone(1046, 0.05, 0.7); }
    else for (let i = 0; i < 4; i++) hiss(620 + i * 90, 0.22, 0.12 + i * 0.09);
  }
}
