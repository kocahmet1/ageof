// Player choices about picture and sound. Stored on this device, never in a save.
export type Quality = 'auto' | 'high' | 'medium' | 'low';
export interface GraphicsChoices {
  quality: Quality;
  weather: boolean;
  shake: boolean;
  ambience: boolean;
  volume: number;
}
export interface Tier {
  resolution: number;
  shadow: number;
  bloom: number;
  grass: number;
  critters: boolean;
}

const KEY = 'aoe2-graphics-v1';
const DEFAULTS: GraphicsChoices = { quality: 'auto', weather: true, shake: true, ambience: true, volume: 0.72 };

export const TIERS: Record<'high' | 'medium' | 'low', Tier> = {
  high: { resolution: 2, shadow: 0.5, bloom: 2, grass: 1, critters: true },
  medium: { resolution: 1.25, shadow: 0.5, bloom: 1, grass: 0.6, critters: true },
  low: { resolution: 1, shadow: 0.4, bloom: 0, grass: 0, critters: false },
};

class Graphics {
  private value: GraphicsChoices = { ...DEFAULTS };
  private readonly listeners = new Set<() => void>();

  constructor() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.value = { ...DEFAULTS, ...JSON.parse(raw) };
    } catch {
      // Private windows and tests have no storage. The defaults work.
    }
  }

  get current(): Readonly<GraphicsChoices> { return this.value; }

  set(change: Partial<GraphicsChoices>): void {
    this.value = { ...this.value, ...change };
    try { localStorage.setItem(KEY, JSON.stringify(this.value)); } catch { /* keep for this visit */ }
    for (const f of this.listeners) f();
  }

  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
}

export const graphics = new Graphics();

/** In 'auto', step down when the frame rate stays poor and never flap back up. */
export class Pacer {
  private slow = 0;
  private level: 'high' | 'medium' | 'low' = 'high';
  private average = 1 / 60;

  get tier(): 'high' | 'medium' | 'low' {
    const q = graphics.current.quality;
    return q === 'auto' ? this.level : q;
  }

  /** Returns true when the tier just changed. */
  sample(dt: number): boolean {
    // Ignore hitches from loading or a hidden tab.
    if (graphics.current.quality !== 'auto' || dt <= 0 || dt >= 0.099) return false;
    this.average += (dt - this.average) * 0.05;
    this.slow = this.average > 1 / 37 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow < 3.5 || this.level === 'low') return false;
    this.level = this.level === 'high' ? 'medium' : 'low';
    this.slow = 0;
    this.average = 1 / 60;
    return true;
  }
}
