// Procedural Web Audio RTS Sound & Medieval Soundtrack Engine
// Zero external audio files required — works immediately offline with tactile medieval synthesis,
// spatial distance attenuation + subtle isometric panning, cooldown throttling, and an optional
// Dorian/Aeolian medieval ambient soundtrack inspired by classic Age of Empires II.

import type { ISoundEngine } from '../core/contracts';
import type { SoundEvent, SoundEventName } from '../core/types';
import { battleCry } from './BattleCry';
import { Soundscape, type SceneSound } from './Soundscape';

interface SoundPolicy {
  cooldownMs: number;
  maxDist: number;
  spatial: boolean;
  priority: 'critical' | 'ui' | 'world';
  baseGain: number;
}

interface FluteNote {
  step: number; // 0..7 within the bar (eighth-note grid)
  midi: number;
  durSteps: number;
  vel?: number;
}

interface MusicBar {
  chord: readonly number[]; // MIDI notes for medieval lute arpeggio (low -> high)
  drone?: readonly [number, number]; // optional soft low fifth drone MIDI notes
  flute: readonly FluteNote[];
  drumPattern: 'none' | 'gentle' | 'dance' | 'caravan';
  luteStyle: 'arpeggio' | 'strum' | 'sparse';
}

const SOUND_POLICIES: Record<SoundEventName, SoundPolicy> = {
  select_villager: { cooldownMs: 55, maxDist: 40, spatial: false, priority: 'ui', baseGain: 0.36 },
  select_military: { cooldownMs: 55, maxDist: 40, spatial: false, priority: 'ui', baseGain: 0.38 },
  select_building: { cooldownMs: 60, maxDist: 40, spatial: false, priority: 'ui', baseGain: 0.4 },
  move_order: { cooldownMs: 60, maxDist: 40, spatial: false, priority: 'ui', baseGain: 0.38 },
  attack_order: { cooldownMs: 70, maxDist: 40, spatial: false, priority: 'ui', baseGain: 0.44 },
  chop: { cooldownMs: 95, maxDist: 26, spatial: true, priority: 'world', baseGain: 0.36 },
  mine: { cooldownMs: 115, maxDist: 26, spatial: true, priority: 'world', baseGain: 0.32 },
  farm: { cooldownMs: 145, maxDist: 24, spatial: true, priority: 'world', baseGain: 0.3 },
  build_hammer: { cooldownMs: 105, maxDist: 28, spatial: true, priority: 'world', baseGain: 0.36 },
  build_complete: { cooldownMs: 200, maxDist: 48, spatial: false, priority: 'ui', baseGain: 0.5 },
  sword_hit: { cooldownMs: 75, maxDist: 28, spatial: true, priority: 'world', baseGain: 0.36 },
  bow_shot: { cooldownMs: 65, maxDist: 28, spatial: true, priority: 'world', baseGain: 0.32 },
  siege_fire: { cooldownMs: 170, maxDist: 38, spatial: true, priority: 'world', baseGain: 0.52 },
  siege_impact: { cooldownMs: 135, maxDist: 42, spatial: true, priority: 'world', baseGain: 0.62 },
  cannon_fire: { cooldownMs: 145, maxDist: 48, spatial: true, priority: 'world', baseGain: 0.58 },
  cannon_impact: { cooldownMs: 120, maxDist: 48, spatial: true, priority: 'world', baseGain: 0.6 },
  musket_fire: { cooldownMs: 55, maxDist: 34, spatial: true, priority: 'world', baseGain: 0.4 },
  ram_hit: { cooldownMs: 130, maxDist: 36, spatial: true, priority: 'world', baseGain: 0.56 },
  unit_death: { cooldownMs: 110, maxDist: 28, spatial: true, priority: 'world', baseGain: 0.34 },
  building_collapse: { cooldownMs: 260, maxDist: 44, spatial: true, priority: 'world', baseGain: 0.65 },
  castle_crumble: { cooldownMs: 650, maxDist: 64, spatial: true, priority: 'critical', baseGain: 0.72 },
  age_up: { cooldownMs: 1500, maxDist: 100, spatial: false, priority: 'critical', baseGain: 0.64 },
  train_complete: { cooldownMs: 180, maxDist: 48, spatial: false, priority: 'ui', baseGain: 0.44 },
  tech_complete: { cooldownMs: 240, maxDist: 100, spatial: false, priority: 'critical', baseGain: 0.52 },
  under_attack: { cooldownMs: 7000, maxDist: 100, spatial: false, priority: 'critical', baseGain: 0.58 },
  horn_horn: { cooldownMs: 4500, maxDist: 52, spatial: true, priority: 'critical', baseGain: 0.56 },
  convert: { cooldownMs: 320, maxDist: 44, spatial: true, priority: 'critical', baseGain: 0.52 },
  relic_pickup: { cooldownMs: 320, maxDist: 48, spatial: false, priority: 'critical', baseGain: 0.52 },
  error: { cooldownMs: 180, maxDist: 100, spatial: false, priority: 'ui', baseGain: 0.4 },
  ui_click: { cooldownMs: 35, maxDist: 100, spatial: false, priority: 'ui', baseGain: 0.34 },
  victory: { cooldownMs: 3000, maxDist: 100, spatial: false, priority: 'critical', baseGain: 0.66 },
  defeat: { cooldownMs: 3000, maxDist: 100, spatial: false, priority: 'critical', baseGain: 0.62 },
  hero_cry: { cooldownMs: 1200, maxDist: 46, spatial: true, priority: 'critical', baseGain: 0.95 },
  slap_voice: { cooldownMs: 270, maxDist: 32, spatial: true, priority: 'critical', baseGain: 0.96 },
  slap: { cooldownMs: 65, maxDist: 32, spatial: true, priority: 'critical', baseGain: 0.85 },
  hero_kick: { cooldownMs: 120, maxDist: 34, spatial: true, priority: 'critical', baseGain: 0.72 },
  horse_call: { cooldownMs: 900, maxDist: 60, spatial: false, priority: 'critical', baseGain: 0.4 },
  rifle_fire: { cooldownMs: 55, maxDist: 36, spatial: true, priority: 'world', baseGain: 0.36 },
  mg_burst: { cooldownMs: 42, maxDist: 38, spatial: true, priority: 'world', baseGain: 0.34 },
};

const MUSIC_TARGET_GAIN = 0.24;
const MUSIC_EIGHTH_SEC = 60 / 92 / 2; // 92 BPM -> ~0.326s per eighth note
const MUSIC_LOOKAHEAD_SEC = 0.24;
const MAX_CONCURRENT_WORLD_VOICES = 22;

// 32-bar Medieval Dorian / Aeolian ambient score (8 eighth-notes per bar)
const MEDIEVAL_SCORE: readonly MusicBar[] = [
  // === Section A: Shire & Timber (D Dorian, pastoral) ===
  {
    chord: [50, 57, 62, 65], // Dm
    flute: [
      { step: 0, midi: 69, durSteps: 3, vel: 0.72 },
      { step: 3, midi: 67, durSteps: 1, vel: 0.62 },
      { step: 4, midi: 65, durSteps: 2, vel: 0.68 },
      { step: 6, midi: 64, durSteps: 2, vel: 0.6 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [48, 55, 60, 64], // C
    flute: [
      { step: 0, midi: 67, durSteps: 4, vel: 0.7 },
      { step: 4, midi: 64, durSteps: 2, vel: 0.58 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [50, 57, 62, 69], // Dm
    flute: [
      { step: 0, midi: 65, durSteps: 2, vel: 0.66 },
      { step: 2, midi: 69, durSteps: 2, vel: 0.74 },
      { step: 4, midi: 74, durSteps: 3, vel: 0.78 },
      { step: 7, midi: 72, durSteps: 1, vel: 0.64 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [43, 50, 59, 62], // G (Dorian major IV)
    flute: [
      { step: 0, midi: 71, durSteps: 4, vel: 0.72 },
      { step: 4, midi: 69, durSteps: 2, vel: 0.6 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [50, 57, 65, 69], // Dm
    drone: [38, 45],
    flute: [
      { step: 0, midi: 69, durSteps: 2, vel: 0.7 },
      { step: 2, midi: 72, durSteps: 2, vel: 0.74 },
      { step: 4, midi: 71, durSteps: 2, vel: 0.68 },
      { step: 6, midi: 69, durSteps: 2, vel: 0.64 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [48, 55, 64, 67], // C
    flute: [
      { step: 0, midi: 67, durSteps: 3, vel: 0.68 },
      { step: 3, midi: 65, durSteps: 1, vel: 0.6 },
      { step: 4, midi: 64, durSteps: 4, vel: 0.62 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [45, 52, 60, 67], // Am7
    flute: [
      { step: 0, midi: 64, durSteps: 2, vel: 0.62 },
      { step: 2, midi: 67, durSteps: 2, vel: 0.68 },
      { step: 4, midi: 69, durSteps: 2, vel: 0.7 },
      { step: 6, midi: 67, durSteps: 1, vel: 0.6 },
      { step: 7, midi: 64, durSteps: 1, vel: 0.56 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [50, 57, 62, 69], // Dm cadence
    flute: [{ step: 0, midi: 62, durSteps: 6, vel: 0.66 }],
    drumPattern: 'none',
    luteStyle: 'sparse',
  },

  // === Section B: Market & Guild (D Dorian, warm medieval lilt) ===
  {
    chord: [50, 57, 62, 65], // Dm
    drone: [38, 45],
    flute: [
      { step: 0, midi: 74, durSteps: 2, vel: 0.76 },
      { step: 2, midi: 72, durSteps: 1, vel: 0.66 },
      { step: 3, midi: 69, durSteps: 1, vel: 0.64 },
      { step: 4, midi: 74, durSteps: 2, vel: 0.74 },
      { step: 6, midi: 72, durSteps: 2, vel: 0.68 },
    ],
    drumPattern: 'dance',
    luteStyle: 'strum',
  },
  {
    chord: [43, 50, 55, 59], // G
    flute: [
      { step: 0, midi: 71, durSteps: 2, vel: 0.72 },
      { step: 2, midi: 69, durSteps: 1, vel: 0.64 },
      { step: 3, midi: 67, durSteps: 1, vel: 0.62 },
      { step: 4, midi: 71, durSteps: 4, vel: 0.7 },
    ],
    drumPattern: 'dance',
    luteStyle: 'strum',
  },
  {
    chord: [48, 55, 60, 64], // C
    flute: [
      { step: 0, midi: 72, durSteps: 2, vel: 0.74 },
      { step: 2, midi: 71, durSteps: 1, vel: 0.66 },
      { step: 3, midi: 67, durSteps: 1, vel: 0.64 },
      { step: 4, midi: 64, durSteps: 2, vel: 0.64 },
      { step: 6, midi: 67, durSteps: 2, vel: 0.68 },
    ],
    drumPattern: 'dance',
    luteStyle: 'strum',
  },
  {
    chord: [50, 57, 62, 65], // Dm
    flute: [{ step: 0, midi: 69, durSteps: 6, vel: 0.72 }],
    drumPattern: 'dance',
    luteStyle: 'arpeggio',
  },
  {
    chord: [41, 48, 53, 57], // F
    drone: [41, 48],
    flute: [
      { step: 0, midi: 72, durSteps: 3, vel: 0.76 },
      { step: 3, midi: 74, durSteps: 1, vel: 0.72 },
      { step: 4, midi: 72, durSteps: 2, vel: 0.7 },
      { step: 6, midi: 69, durSteps: 2, vel: 0.66 },
    ],
    drumPattern: 'dance',
    luteStyle: 'strum',
  },
  {
    chord: [48, 55, 60, 64], // C
    flute: [
      { step: 0, midi: 67, durSteps: 2, vel: 0.68 },
      { step: 2, midi: 69, durSteps: 2, vel: 0.7 },
      { step: 4, midi: 67, durSteps: 2, vel: 0.66 },
      { step: 6, midi: 64, durSteps: 2, vel: 0.6 },
    ],
    drumPattern: 'dance',
    luteStyle: 'strum',
  },
  {
    chord: [43, 50, 59, 62], // G
    flute: [
      { step: 0, midi: 67, durSteps: 2, vel: 0.68 },
      { step: 2, midi: 71, durSteps: 2, vel: 0.74 },
      { step: 4, midi: 74, durSteps: 2, vel: 0.78 },
      { step: 6, midi: 72, durSteps: 1, vel: 0.68 },
      { step: 7, midi: 71, durSteps: 1, vel: 0.64 },
    ],
    drumPattern: 'dance',
    luteStyle: 'arpeggio',
  },
  {
    chord: [45, 52, 57, 62], // A sus4 -> Dm feel
    flute: [{ step: 0, midi: 69, durSteps: 5, vel: 0.68 }],
    drumPattern: 'gentle',
    luteStyle: 'sparse',
  },

  // === Section C: Caravan & Keep (D Aeolian with Bb, noble & evocative) ===
  {
    chord: [50, 57, 62, 65], // Dm
    drone: [38, 45],
    flute: [
      { step: 0, midi: 69, durSteps: 4, vel: 0.72 },
      { step: 4, midi: 67, durSteps: 2, vel: 0.64 },
      { step: 6, midi: 65, durSteps: 2, vel: 0.62 },
    ],
    drumPattern: 'caravan',
    luteStyle: 'arpeggio',
  },
  {
    chord: [46, 53, 58, 62], // Bb (Aeolian flat-VI)
    flute: [
      { step: 0, midi: 65, durSteps: 2, vel: 0.68 },
      { step: 2, midi: 67, durSteps: 1, vel: 0.64 },
      { step: 3, midi: 65, durSteps: 1, vel: 0.6 },
      { step: 4, midi: 62, durSteps: 4, vel: 0.66 },
    ],
    drumPattern: 'caravan',
    luteStyle: 'arpeggio',
  },
  {
    chord: [48, 55, 60, 64], // C
    flute: [
      { step: 0, midi: 64, durSteps: 2, vel: 0.64 },
      { step: 2, midi: 67, durSteps: 2, vel: 0.7 },
      { step: 4, midi: 72, durSteps: 2, vel: 0.74 },
      { step: 6, midi: 70, durSteps: 1, vel: 0.66 },
      { step: 7, midi: 67, durSteps: 1, vel: 0.62 },
    ],
    drumPattern: 'caravan',
    luteStyle: 'arpeggio',
  },
  {
    chord: [50, 57, 62, 69], // Dm
    flute: [{ step: 0, midi: 69, durSteps: 6, vel: 0.7 }],
    drumPattern: 'caravan',
    luteStyle: 'arpeggio',
  },
  {
    chord: [43, 50, 55, 58], // Gm
    drone: [43, 50],
    flute: [
      { step: 0, midi: 70, durSteps: 3, vel: 0.74 },
      { step: 3, midi: 69, durSteps: 1, vel: 0.66 },
      { step: 4, midi: 67, durSteps: 2, vel: 0.66 },
      { step: 6, midi: 65, durSteps: 2, vel: 0.62 },
    ],
    drumPattern: 'caravan',
    luteStyle: 'arpeggio',
  },
  {
    chord: [46, 53, 62, 65], // Bb
    flute: [
      { step: 0, midi: 62, durSteps: 2, vel: 0.64 },
      { step: 2, midi: 65, durSteps: 2, vel: 0.7 },
      { step: 4, midi: 70, durSteps: 4, vel: 0.74 },
    ],
    drumPattern: 'caravan',
    luteStyle: 'arpeggio',
  },
  {
    chord: [48, 55, 64, 67], // C
    flute: [
      { step: 0, midi: 72, durSteps: 2, vel: 0.72 },
      { step: 2, midi: 70, durSteps: 2, vel: 0.68 },
      { step: 4, midi: 69, durSteps: 2, vel: 0.66 },
      { step: 6, midi: 67, durSteps: 2, vel: 0.62 },
    ],
    drumPattern: 'caravan',
    luteStyle: 'arpeggio',
  },
  {
    chord: [50, 57, 62, 69], // Dm
    flute: [
      { step: 0, midi: 65, durSteps: 2, vel: 0.66 },
      { step: 2, midi: 64, durSteps: 2, vel: 0.62 },
      { step: 4, midi: 62, durSteps: 4, vel: 0.64 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'sparse',
  },

  // === Section D: Quiet Hearth (Contemplative breath & gentle return) ===
  {
    chord: [50, 57, 62, 64], // Dm add9
    flute: [],
    drumPattern: 'none',
    luteStyle: 'sparse',
  },
  {
    chord: [48, 55, 62, 64], // C add9
    flute: [],
    drumPattern: 'none',
    luteStyle: 'sparse',
  },
  {
    chord: [46, 53, 60, 62], // Bb maj9
    drone: [38, 45],
    flute: [
      { step: 2, midi: 65, durSteps: 2, vel: 0.6 },
      { step: 4, midi: 69, durSteps: 4, vel: 0.64 },
    ],
    drumPattern: 'none',
    luteStyle: 'sparse',
  },
  {
    chord: [45, 52, 57, 64], // A5
    flute: [
      { step: 0, midi: 67, durSteps: 2, vel: 0.6 },
      { step: 2, midi: 64, durSteps: 4, vel: 0.58 },
    ],
    drumPattern: 'none',
    luteStyle: 'sparse',
  },
  {
    chord: [50, 57, 62, 65], // Dm
    flute: [
      { step: 0, midi: 65, durSteps: 2, vel: 0.62 },
      { step: 2, midi: 67, durSteps: 2, vel: 0.66 },
      { step: 4, midi: 69, durSteps: 4, vel: 0.68 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [48, 55, 60, 64], // C
    flute: [
      { step: 0, midi: 67, durSteps: 3, vel: 0.64 },
      { step: 3, midi: 65, durSteps: 1, vel: 0.58 },
      { step: 4, midi: 64, durSteps: 4, vel: 0.58 },
    ],
    drumPattern: 'gentle',
    luteStyle: 'arpeggio',
  },
  {
    chord: [50, 57, 62, 69], // Dm
    flute: [{ step: 0, midi: 62, durSteps: 6, vel: 0.6 }],
    drumPattern: 'gentle',
    luteStyle: 'sparse',
  },
  {
    chord: [50, 57, 62, 69], // Open ringing D fifths
    flute: [],
    drumPattern: 'none',
    luteStyle: 'sparse',
  },
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

interface AudioContextGlobal {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

export class SoundEngine implements ISoundEngine {
  public unlocked = false;
  public muted = false;
  public musicEnabled = true;

  public ambienceEnabled = true;
  private scape: Soundscape | null = null;
  /** Fighting in view. Drums come in as it rises. */
  private tension = 0;

  private _masterVolume = 0.72;
  private disposed = false;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicReverbGate: GainNode | null = null;
  private reverbInput: GainNode | null = null;
  private graphNodes: AudioNode[] = [];

  private readonly slapVoices = new Map<number, AudioBuffer>();
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;
  private softClipCurve: Float32Array<ArrayBuffer> | null = null;

  private lastPlayedMs = new Map<SoundEventName, number>();
  private activeWorldVoiceEnds: number[] = [];

  // Medieval soundtrack scheduler state
  private musicStepIndex = 0; // 0 .. MEDIEVAL_SCORE.length * 8 - 1
  private musicLoopCount = 0;
  private nextMusicStepTime = 0;

  // Auto-unlock gesture listener reference
  private boundGestureUnlock: (() => void) | null = null;
  private listenersAttached = false;

  constructor() {
    this.attachGestureUnlockListeners();
    if (typeof OfflineAudioContext !== 'undefined') void this.loadSlapVoices();
  }

  // The two faster edits are time-compressed offline to preserve the recorded pitch.
  // Decode all three before the first fight so playback needs no network round trip.
  private async loadSlapVoices(): Promise<void> {
    const decoder = new OfflineAudioContext(1, 1, 24000);
    const recordings = [[1, 'tokatci'], [1.5, 'tokatci-150'], [2, 'tokatci-200']] as const;
    await Promise.all(recordings.map(async ([speed, name]) => {
      try {
        const response = await fetch(`assets/voice/${name}.wav`);
        if (!response.ok) return;
        const clip = await decoder.decodeAudioData(await response.arrayBuffer());
        if (!this.disposed) this.slapVoices.set(speed, clip);
      } catch { /* Leave the impact sound available if this asset cannot be decoded. */ }
    }));
  }

  public get masterVolume(): number {
    return this._masterVolume;
  }

  public set masterVolume(value: number) {
    this._masterVolume = clamp(Number.isFinite(value) ? value : 0.72, 0, 1);
    this.applyMasterGain(0.025);
  }

  public unlock(): void {
    if (this.disposed) return;

    if (!this.ctx) {
      const AudioCtxCtor = this.resolveAudioContextCtor();
      if (!AudioCtxCtor) return;
      try {
        this.ctx = new AudioCtxCtor();
        this.setupAudioGraph(this.ctx);
        this.ctx.onstatechange = () => {
          if (!this.ctx || this.disposed) return;
          if (this.ctx.state === 'running') {
            this.onContextRunning();
          }
        };
      } catch {
        this.ctx = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx
        .resume()
        .then(() => {
          if (this.ctx && !this.disposed && this.ctx.state === 'running') {
            this.onContextRunning();
          }
        })
        .catch(() => {
          // Will retry on next user interaction
        });
    } else if (this.ctx.state === 'running') {
      this.onContextRunning();
    }
  }

  public setMuted(muted: boolean): void {
    if (this.disposed) return;
    this.muted = muted;
    this.applyMasterGain(0.03);
    this.applyMusicGain(muted ? 0.14 : 0.45);
    if (!muted && this.musicEnabled && this.ctx && this.ctx.state === 'running') {
      this.nextMusicStepTime = Math.max(this.nextMusicStepTime, this.ctx.currentTime + 0.08);
    }
  }

  public setMusicEnabled(enabled: boolean): void {
    if (this.disposed) return;
    this.musicEnabled = enabled;
    this.applyMusicGain(enabled ? 0.55 : 0.18);
    if (enabled && !this.muted && this.ctx && this.ctx.state === 'running') {
      this.nextMusicStepTime = this.ctx.currentTime + 0.1;
    }
  }

  public setAmbienceEnabled(enabled: boolean): void {
    this.ambienceEnabled = enabled;
    this.scape?.setEnabled(enabled);
  }

  /** Tell the soundscape what the camera sees. Null fades the outdoors away. */
  public setScene(scene: SceneSound | null): void {
    if (this.ctx?.state !== 'running') return;
    this.scape?.follow(scene);
    // Tension rises fast and drains slowly, so the drums do not stutter.
    const target = scene?.battle ?? 0;
    this.tension += (target - this.tension) * (target > this.tension ? 0.3 : 0.04);
  }

  public thunder(): void {
    if (this.ctx?.state === 'running' && !this.muted) this.scape?.thunder();
  }

  public update(_dt: number): void {
    if (this.disposed || !this.ctx || this.ctx.state !== 'running') return;
    if (!this.muted) this.scape?.update();
    if (!this.musicEnabled || this.muted) return;

    const now = this.ctx.currentTime;
    // Prevent catch-up note bursts after tab switches, pauses, or long frames
    if (this.nextMusicStepTime < now - 0.08) {
      this.nextMusicStepTime = now + 0.06;
    }

    const horizon = now + MUSIC_LOOKAHEAD_SEC;
    let guard = 0;
    while (this.nextMusicStepTime < horizon && guard < 8) {
      this.scheduleMusicStep(this.musicStepIndex, this.nextMusicStepTime);
      this.nextMusicStepTime += MUSIC_EIGHTH_SEC;
      this.musicStepIndex += 1;
      if (this.musicStepIndex >= MEDIEVAL_SCORE.length * 8) {
        this.musicStepIndex = 0;
        this.musicLoopCount += 1;
      }
      guard += 1;
    }
  }

  public play(event: SoundEvent, cameraTileX?: number, cameraTileY?: number, gameSpeed = 1): void {
    if (this.disposed || this.muted) return;
    if (!this.ctx || this.ctx.state !== 'running' || !this.sfxBus) return;

    const policy = SOUND_POLICIES[event.sound];
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lastMs = this.lastPlayedMs.get(event.sound) ?? -Infinity;
    const elapsedMs = nowMs - lastMs;
    if (elapsedMs < policy.cooldownMs) return;

    // Spatial distance attenuation (world SFX) & subtle isometric stereo panning
    let spatialGain = 1;
    let pan = 0;
    if (
      event.x !== undefined &&
      event.y !== undefined &&
      cameraTileX !== undefined &&
      cameraTileY !== undefined
    ) {
      const dx = event.x - cameraTileX;
      const dy = event.y - cameraTileY;
      if (policy.spatial) {
        const dist = Math.hypot(dx, dy);
        const nearRadius = 6;
        if (dist > nearRadius) {
          const span = Math.max(1, policy.maxDist - nearRadius);
          const norm = (dist - nearRadius) / span;
          if (norm >= 1) return;
          spatialGain = Math.pow(1 - norm, 1.75);
        }
        if (spatialGain < 0.035) return;
      }
      // 2:1 isometric screen horizontal axis corresponds to (dx - dy)
      pan = clamp((dx - dy) / 22, -0.68, 0.68);
    }

    // Voice polyphony protection for busy battles / woodlines
    const nowAudio = this.ctx.currentTime;
    this.pruneActiveWorldVoices(nowAudio);
    if (policy.priority === 'world' && this.activeWorldVoiceEnds.length >= MAX_CONCURRENT_WORLD_VOICES) {
      return;
    }

    // Gentle density softening when an action repeats near its cooldown limit
    const densityScale =
      policy.priority === 'world' && elapsedMs < policy.cooldownMs * 2.2 ? 0.86 : 1.0;

    const eventVol = event.volume !== undefined ? clamp(event.volume, 0, 1.5) : 1;
    const finalGain = clamp(policy.baseGain * eventVol * spatialGain * densityScale, 0, 1.2);
    if (finalGain < 0.01) return;

    this.lastPlayedMs.set(event.sound, nowMs);

    const estDuration = this.triggerSound(event.sound, nowAudio, finalGain, pan, gameSpeed);
    if (policy.priority === 'world') {
      this.activeWorldVoiceEnds.push(nowAudio + estDuration);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unlocked = false;
    this.detachGestureUnlockListeners();
    this.scape?.destroy();
    this.scape = null;
    this.lastPlayedMs.clear();
    this.slapVoices.clear();
    this.activeWorldVoiceEnds.length = 0;

    for (const node of this.graphNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }
    this.graphNodes.length = 0;

    if (this.ctx) {
      this.ctx.onstatechange = null;
      const ctxToClose = this.ctx;
      this.ctx = null;
      if (ctxToClose.state !== 'closed') {
        void ctxToClose.close().catch(() => {
          // Ignore close errors in restricted environments
        });
      }
    }

    this.masterGain = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.musicReverbGate = null;
    this.reverbInput = null;
    this.whiteNoiseBuffer = null;
    this.pinkNoiseBuffer = null;
    this.brownNoiseBuffer = null;
    this.softClipCurve = null;
  }

  // =========================================================================
  // Audio Graph & Lifecycle Setup
  // =========================================================================

  private resolveAudioContextCtor(): typeof AudioContext | null {
    const scope = globalThis as unknown as AudioContextGlobal;
    return scope.AudioContext ?? scope.webkitAudioContext ?? null;
  }

  private attachGestureUnlockListeners(): void {
    if (typeof window === 'undefined' || this.listenersAttached) return;
    this.boundGestureUnlock = () => {
      this.unlock();
    };
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    window.addEventListener('pointerdown', this.boundGestureUnlock, opts);
    window.addEventListener('keydown', this.boundGestureUnlock, opts);
    window.addEventListener('touchstart', this.boundGestureUnlock, opts);
    this.listenersAttached = true;
  }

  private detachGestureUnlockListeners(): void {
    if (typeof window === 'undefined' || !this.listenersAttached || !this.boundGestureUnlock) return;
    const opts: AddEventListenerOptions = { capture: true };
    window.removeEventListener('pointerdown', this.boundGestureUnlock, opts);
    window.removeEventListener('keydown', this.boundGestureUnlock, opts);
    window.removeEventListener('touchstart', this.boundGestureUnlock, opts);
    this.listenersAttached = false;
    this.boundGestureUnlock = null;
  }

  private setupAudioGraph(ctx: AudioContext): void {
    // Master safety compressor / glue limiter
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -9;
    compressor.knee.value = 14;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.14;
    compressor.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this._masterVolume;
    masterGain.connect(compressor);
    this.masterGain = masterGain;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.96;
    sfxBus.connect(masterGain);
    this.sfxBus = sfxBus;

    const musicBus = ctx.createGain();
    musicBus.gain.value = 0.0001; // Fades in gracefully once running
    musicBus.connect(masterGain);
    this.musicBus = musicBus;

    // Warm procedural stone-hall reverb send (for horns, chimes, chants, music)
    const reverbInput = ctx.createGain();
    reverbInput.gain.value = 1.0;

    const reverbNode = ctx.createConvolver();
    reverbNode.buffer = this.createMedievalHallImpulse(ctx, 1.35);

    const reverbFilter = ctx.createBiquadFilter();
    reverbFilter.type = 'lowpass';
    reverbFilter.frequency.value = 2600;

    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.24;

    reverbInput.connect(reverbNode);
    reverbNode.connect(reverbFilter);
    reverbFilter.connect(reverbReturn);
    reverbReturn.connect(masterGain);

    // Separate music reverb gate so toggling music fades both dry & wet tails cleanly
    const musicReverbGate = ctx.createGain();
    musicReverbGate.gain.value = 0.0001;
    musicReverbGate.connect(reverbInput);

    this.musicReverbGate = musicReverbGate;
    this.reverbInput = reverbInput;
    this.graphNodes = [
      compressor,
      masterGain,
      sfxBus,
      musicBus,
      reverbInput,
      reverbNode,
      reverbFilter,
      reverbReturn,
      musicReverbGate,
    ];

    // Reusable noise buffers & soft-saturation transfer curve (zero runtime allocations!)
    // 3.2s length keeps 2.5s fortress collapses completely click-free without wraparound seams
    this.whiteNoiseBuffer = this.createWhiteNoiseBuffer(ctx, 3.2);
    this.pinkNoiseBuffer = this.createPinkNoiseBuffer(ctx, 3.2);
    this.brownNoiseBuffer = this.createBrownNoiseBuffer(ctx, 3.2);
    this.softClipCurve = this.createSoftClipCurve(1.65);
    this.scape = new Soundscape(ctx, masterGain, reverbInput);
    this.scape.setEnabled(this.ambienceEnabled);
  }

  private onContextRunning(): void {
    if (!this.ctx || this.disposed) return;
    if (!this.unlocked) {
      this.unlocked = true;
      this.detachGestureUnlockListeners();
      this.nextMusicStepTime = this.ctx.currentTime + 0.15;
    }
    this.applyMasterGain(0.03);
    this.applyMusicGain(0.85);
  }

  private applyMasterGain(timeConstant: number): void {
    if (!this.ctx || !this.masterGain || this.ctx.state === 'closed') return;
    const now = this.ctx.currentTime;
    const target = this.muted ? 0 : this._masterVolume;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, timeConstant);
  }

  private applyMusicGain(timeConstant: number): void {
    if (!this.ctx || !this.musicBus || this.ctx.state === 'closed') return;
    const now = this.ctx.currentTime;
    const target = this.musicEnabled && !this.muted ? MUSIC_TARGET_GAIN : 0;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setTargetAtTime(target, now, timeConstant);
    if (this.musicReverbGate) {
      this.musicReverbGate.gain.cancelScheduledValues(now);
      this.musicReverbGate.gain.setTargetAtTime(target, now, timeConstant);
    }
  }

  private pruneActiveWorldVoices(now: number): void {
    let writeIdx = 0;
    for (let i = 0; i < this.activeWorldVoiceEnds.length; i++) {
      const end = this.activeWorldVoiceEnds[i];
      if (end > now) {
        this.activeWorldVoiceEnds[writeIdx++] = end;
      }
    }
    this.activeWorldVoiceEnds.length = writeIdx;
  }

  // =========================================================================
  // Pre-Generated Buffers (White, Pink, Brown Noise + Medieval Hall Reverb)
  // =========================================================================

  private createWhiteNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Paul Kellet 7-pole pink noise approximation
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private createBrownNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.024 * white) / 1.024;
      data[i] = clamp(last * 3.4, -1, 1);
    }
    return buffer;
  }

  private createMedievalHallImpulse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const progress = i / length;
        // Fast pre-delay swell + warm stone decay
        const env = (i < 350 ? i / 350 : 1) * Math.pow(1 - progress, 2.75);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.65 + white * 0.35;
        data[i] = lp * env * 0.55;
      }
    }
    return impulse;
  }

  private createSoftClipCurve(drive = 1.65): Float32Array<ArrayBuffer> {
    // Odd sample count guarantees exact 0.0 center sample (zero DC offset)
    const samples = 1025;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const norm = Math.tanh(drive);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  // =========================================================================
  // Voice Routing & Synthesis Building Blocks
  // =========================================================================

  private createWarmDrive(dest: AudioNode, driveGain = 1.25): AudioNode {
    const ctx = this.ctx!;
    if (!this.softClipCurve || typeof ctx.createWaveShaper !== 'function') {
      return dest;
    }
    const input = ctx.createGain();
    input.gain.value = driveGain;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.softClipCurve;
    shaper.oversample = '2x';

    input.connect(shaper);
    shaper.connect(dest);
    return input;
  }

  private createVoiceOutput(
    gainValue: number,
    pan: number,
    reverbSend = 0,
    bus: 'sfx' | 'music' = 'sfx',
  ): GainNode {
    const ctx = this.ctx!;
    const voiceGain = ctx.createGain();
    voiceGain.gain.value = gainValue;

    const targetBus = bus === 'music' ? this.musicBus! : this.sfxBus!;

    if (Math.abs(pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -0.85, 0.85);
      voiceGain.connect(panner);
      panner.connect(targetBus);
    } else {
      voiceGain.connect(targetBus);
    }

    if (reverbSend > 0) {
      const wetTarget = bus === 'music' ? this.musicReverbGate : this.reverbInput;
      if (wetTarget) {
        const sendGain = ctx.createGain();
        sendGain.gain.value = reverbSend;
        voiceGain.connect(sendGain);
        sendGain.connect(wetTarget);
      }
    }

    return voiceGain;
  }

  private playNoiseBurst(
    dest: AudioNode,
    kind: 'white' | 'pink' | 'brown',
    startTime: number,
    duration: number,
    peakGain: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q = 1.2,
    attackSec = 0.004,
  ): void {
    const ctx = this.ctx!;
    const buf =
      kind === 'white'
        ? this.whiteNoiseBuffer
        : kind === 'pink'
          ? this.pinkNoiseBuffer
          : this.brownNoiseBuffer;
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (duration + 0.06 >= buf.duration) {
      src.loop = true;
    }
    const maxOffset = Math.max(0.01, buf.duration - Math.min(duration, buf.duration - 0.1) - 0.05);
    const offset = Math.random() * maxOffset;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(25, freqStart), startTime);
    if (Math.abs(freqEnd - freqStart) > 1) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), startTime + duration);
    }

    const env = ctx.createGain();
    const atk = Math.min(attackSec, duration * 0.4);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);

    src.start(startTime, offset, duration + 0.02);
    src.stop(startTime + duration + 0.025);
  }

  private playTone(
    dest: AudioNode,
    type: OscillatorType,
    startTime: number,
    duration: number,
    freqStart: number,
    freqEnd: number,
    peakGain: number,
    attackSec = 0.005,
    lowpassHz?: number,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    if (Math.abs(freqEnd - freqStart) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    }

    const env = ctx.createGain();
    const atk = Math.min(attackSec, duration * 0.4);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    if (lowpassHz !== undefined) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(lowpassHz, startTime);
      osc.connect(lp);
      lp.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  private playBrassNote(
    dest: AudioNode,
    startTime: number,
    duration: number,
    freq: number,
    peakGain: number,
    brightness = 1800,
    scoopSemitones = 0,
  ): void {
    const ctx = this.ctx!;
    const detunes = [-5.5, 0, 5.5];
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(Math.max(260, brightness * 0.35), startTime);
    filter.frequency.linearRampToValueAtTime(brightness, startTime + Math.min(0.09, duration * 0.3));
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(320, brightness * 0.55),
      startTime + duration,
    );

    const env = ctx.createGain();
    const safePeak = Math.max(0.0002, peakGain);
    const atk = Math.min(0.055, duration * 0.25);
    const relStart = startTime + Math.max(atk + 0.01, duration * 0.72);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(safePeak, startTime + atk);
    env.gain.linearRampToValueAtTime(safePeak * 0.88, relStart);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + 0.08);

    filter.connect(env);
    env.connect(dest);

    const startFreq = scoopSemitones !== 0 ? freq * Math.pow(2, scoopSemitones / 12) : freq;
    for (let i = 0; i < detunes.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i === 1 ? 'triangle' : 'sawtooth';
      osc.detune.value = detunes[i];
      osc.frequency.setValueAtTime(startFreq, startTime);
      if (scoopSemitones !== 0) {
        osc.frequency.exponentialRampToValueAtTime(freq, startTime + Math.min(0.07, duration * 0.25));
      }
      const subGain = ctx.createGain();
      subGain.gain.value = i === 1 ? 0.45 : 0.28;
      osc.connect(subGain);
      subGain.connect(filter);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.11);
    }
  }

  private playHarpPluck(
    dest: AudioNode,
    startTime: number,
    freq: number,
    duration: number,
    peakGain: number,
    warmthHz = 2400,
  ): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(Math.min(6000, Math.max(freq * 4, warmthHz)), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(320, freq * 1.4), startTime + duration);

    const env = ctx.createGain();
    const safePeak = Math.max(0.0002, peakGain);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(safePeak, startTime + 0.006);
    env.gain.exponentialRampToValueAtTime(Math.max(0.00015, safePeak * 0.35), startTime + duration * 0.25);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    filter.connect(env);
    env.connect(dest);

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, startTime);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, startTime);
    const h2Gain = ctx.createGain();
    h2Gain.gain.value = 0.26;

    osc1.connect(filter);
    osc2.connect(h2Gain);
    h2Gain.connect(filter);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + duration + 0.03);
    osc2.stop(startTime + duration + 0.03);
  }

  private playBellTone(
    dest: AudioNode,
    startTime: number,
    freq: number,
    duration: number,
    peakGain: number,
  ): void {
    // Classic warm bronze bell partials
    this.playTone(dest, 'sine', startTime, duration, freq, freq, peakGain * 0.72, 0.003);
    this.playTone(dest, 'sine', startTime, duration * 0.68, freq * 2.0, freq * 2.0, peakGain * 0.26, 0.003);
    this.playTone(dest, 'sine', startTime, duration * 0.32, freq * 2.756, freq * 2.756, peakGain * 0.14, 0.002);
    this.playTone(dest, 'triangle', startTime, duration * 0.16, freq * 4.02, freq * 4.02, peakGain * 0.09, 0.002);
  }

  // =========================================================================
  // All 32 Procedural Medieval RTS Sound Effects (Exhaustive Dispatch)
  // =========================================================================

  private triggerSound(sound: SoundEventName, t: number, gain: number, pan: number, gameSpeed: number): number {
    switch (sound) {
      case 'select_villager':
        return this.sfxSelectVillager(t, gain, pan);
      case 'select_military':
        return this.sfxSelectMilitary(t, gain, pan);
      case 'select_building':
        return this.sfxSelectBuilding(t, gain, pan);
      case 'move_order':
        return this.sfxMoveOrder(t, gain, pan);
      case 'attack_order':
        return this.sfxAttackOrder(t, gain, pan);
      case 'chop':
        return this.sfxChop(t, gain, pan);
      case 'mine':
        return this.sfxMine(t, gain, pan);
      case 'farm':
        return this.sfxFarm(t, gain, pan);
      case 'build_hammer':
        return this.sfxBuildHammer(t, gain, pan);
      case 'build_complete':
        return this.sfxBuildComplete(t, gain, pan);
      case 'sword_hit':
        return this.sfxSwordHit(t, gain, pan);
      case 'bow_shot':
        return this.sfxBowShot(t, gain, pan);
      case 'siege_fire':
        return this.sfxSiegeFire(t, gain, pan);
      case 'siege_impact':
        return this.sfxSiegeImpact(t, gain, pan);
      case 'cannon_fire':
        return this.sfxCannonFire(t, gain, pan);
      case 'cannon_impact':
        return this.sfxCannonImpact(t, gain, pan);
      case 'musket_fire':
        return this.sfxMusketFire(t, gain, pan);
      case 'rifle_fire':
        return this.sfxRifleFire(t, gain, pan, false);
      case 'mg_burst':
        return this.sfxRifleFire(t, gain, pan, true);
      case 'ram_hit':
        return this.sfxRamHit(t, gain, pan);
      case 'unit_death':
        return this.sfxUnitDeath(t, gain, pan);
      case 'building_collapse':
        return this.sfxBuildingCollapse(t, gain, pan);
      case 'castle_crumble':
        return this.sfxCastleCrumble(t, gain, pan);
      case 'age_up':
        return this.sfxAgeUp(t, gain);
      case 'train_complete':
        return this.sfxTrainComplete(t, gain, pan);
      case 'tech_complete':
        return this.sfxTechComplete(t, gain);
      case 'under_attack':
        return this.sfxUnderAttack(t, gain);
      case 'horn_horn':
        return this.sfxWarHorn(t, gain, pan);
      case 'convert':
        return this.sfxConvert(t, gain, pan);
      case 'relic_pickup':
        return this.sfxRelicPickup(t, gain, pan);
      case 'error':
        return this.sfxError(t, gain);
      case 'ui_click':
        return this.sfxUiClick(t, gain);
      case 'victory':
        return this.sfxVictory(t, gain);
      case 'defeat':
        return this.sfxDefeat(t, gain);
      case 'hero_cry':
        return this.sfxHeroCry(t, gain, pan);
      case 'slap_voice': {
        const clip = this.slapVoices.get(gameSpeed) ?? this.slapVoices.get(1);
        if (!clip) return 0;
        const voice = this.ctx!.createBufferSource();
        voice.buffer = clip;
        if (!this.slapVoices.has(gameSpeed)) voice.playbackRate.value = gameSpeed;
        voice.connect(this.createVoiceOutput(gain, pan, 0.055));
        voice.start(t);
        return clip.duration / voice.playbackRate.value;
      }
      case 'slap':
        return this.sfxSlap(t, gain, pan);
      case 'hero_kick':
        return this.sfxHeroKick(t, gain, pan);
      case 'horse_call':
        return this.sfxHorseCall(t, gain, pan);
      default: {
        const _exhaustive: never = sound;
        return _exhaustive;
      }
    }
  }

  /** The player's own recording if there is one. */
  private sfxHeroCry(t: number, gain: number, pan: number): number {
    const ctx = this.ctx!, clip = battleCry.clip;
    if (clip) {
      const out = this.createVoiceOutput(gain * clip.boost, pan, 0.16);
      const voice = ctx.createBufferSource();
      voice.buffer = clip.buffer;
      voice.connect(out);
      voice.start(t, clip.start, clip.length);
      return clip.length;
    }
    if (battleCry.speak(gain * this._masterVolume * 1.3)) return 1;
    return this.sfxWarHorn(t, gain * 0.8, pan);
  }

  private sfxSlap(t: number, gain: number, pan: number): number {
    // Broad palm impact followed a few milliseconds later by the fingers.
    const out = this.createVoiceOutput(gain, pan, 0.13);
    this.playNoiseBurst(out, 'white', t, 0.056, 0.96, 'bandpass', 3900, 1400, 0.82, 0.001);
    this.playNoiseBurst(out, 'pink', t + 0.006, 0.105, 0.89, 'bandpass', 1520, 540, 1.3, 0.001);
    this.playNoiseBurst(out, 'white', t + 0.012, 0.043, 0.49, 'highpass', 2700, 1300, 0.72, 0.001);
    this.playTone(out, 'sine', t, 0.11, 295, 108, 0.61, 0.002);
    return 0.13;
  }

  /** A low thump, a slap of leather and the breath going out. */
  private sfxHeroKick(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.12);
    this.playTone(out, 'sine', t, 0.26, 168, 42, 0.95, 0.002);
    this.playNoiseBurst(out, 'pink', t, 0.09, 0.75, 'lowpass', 2600, 420, 0.8, 0.001);
    this.playNoiseBurst(out, 'white', t + 0.004, 0.05, 0.3, 'bandpass', 1500, 700, 1.4, 0.001);
    this.playNoiseBurst(out, 'brown', t + 0.05, 0.3, 0.42, 'lowpass', 520, 130, 0.7, 0.01);
    return 0.36;
  }

  /** A whistle through the teeth, and an answer from the horse. */
  private sfxHorseCall(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.24);
    this.playTone(out, 'sine', t, 0.17, 1750, 2650, 0.34, 0.02);
    this.playTone(out, 'sine', t + 0.17, 0.32, 2650, 1550, 0.36, 0.01);
    const ctx = this.ctx!, start = t + 0.62, long = 1.05;
    const neigh = ctx.createOscillator(), shake = ctx.createOscillator(), depth = ctx.createGain();
    const throat = ctx.createBiquadFilter(), env = ctx.createGain();
    neigh.type = 'sawtooth';
    neigh.frequency.setValueAtTime(620, start);
    neigh.frequency.linearRampToValueAtTime(1080, start + 0.16);
    neigh.frequency.exponentialRampToValueAtTime(360, start + long);
    shake.frequency.setValueAtTime(15, start);
    shake.frequency.linearRampToValueAtTime(9, start + long);
    depth.gain.value = 130;
    shake.connect(depth);
    depth.connect(neigh.frequency);
    throat.type = 'bandpass';
    throat.frequency.value = 1350;
    throat.Q.value = 0.9;
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(0.3, start + 0.07);
    env.gain.exponentialRampToValueAtTime(0.0001, start + long);
    neigh.connect(throat);
    throat.connect(env);
    env.connect(out);
    for (const osc of [neigh, shake]) {
      osc.start(start);
      osc.stop(start + long + 0.05);
    }
    this.playNoiseBurst(out, 'pink', start + 0.02, 0.9, 0.09, 'bandpass', 2200, 900, 1.1, 0.05);
    return 1.7;
  }

  private sfxSelectVillager(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.45, 0.08);
    const pitch = randRange(0.95, 1.06);
    // Soft parchment flick + warm hollow oak acknowledgment
    this.playNoiseBurst(out, 'pink', t, 0.045, 0.34, 'bandpass', 1850 * pitch, 1300, 2.0, 0.003);
    this.playTone(out, 'triangle', t + 0.008, 0.075, 310 * pitch, 392 * pitch, 0.42, 0.005, 1450);
    this.playTone(out, 'sine', t, 0.055, 220 * pitch, 175 * pitch, 0.25, 0.003);
    return 0.1;
  }

  private sfxSelectMilitary(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.45, 0.12);
    const pitch = randRange(0.94, 1.07);
    // Crisp gauntleted hilt thump + subtle damped steel shimmer
    this.playTone(out, 'sine', t, 0.055, 165 * pitch, 102 * pitch, 0.44, 0.003);
    this.playTone(out, 'sine', t + 0.006, 0.075, 1480 * pitch, 1420 * pitch, 0.18, 0.002);
    this.playTone(out, 'triangle', t + 0.006, 0.06, 2290 * pitch, 2180 * pitch, 0.12, 0.002, 3400);
    this.playNoiseBurst(out, 'white', t + 0.004, 0.055, 0.2, 'bandpass', 2800 * pitch, 1900, 3.5, 0.002);
    return 0.1;
  }

  private sfxSelectBuilding(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.4, 0.14);
    const pitch = randRange(0.96, 1.04);
    // Solid carved timber & stone knock
    this.playTone(out, 'triangle', t, 0.09, 196 * pitch, 142 * pitch, 0.48, 0.004, 900);
    this.playTone(out, 'sine', t + 0.01, 0.12, 293.66 * pitch, 290 * pitch, 0.26, 0.006);
    this.playNoiseBurst(out, 'pink', t, 0.032, 0.28, 'bandpass', 880, 620, 2.2, 0.002);
    return 0.14;
  }

  private sfxMoveOrder(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.4, 0.06);
    const pitch = randRange(0.96, 1.05);
    // Tactile map-tap / marching confirmation thud
    this.playTone(out, 'sine', t, 0.06, 152 * pitch, 86 * pitch, 0.52, 0.003);
    this.playNoiseBurst(out, 'pink', t, 0.028, 0.26, 'bandpass', 1500, 950, 2.0, 0.002);
    this.playTone(out, 'triangle', t + 0.025, 0.065, 294 * pitch, 415 * pitch, 0.22, 0.004, 1200);
    return 0.1;
  }

  private sfxAttackOrder(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.4, 0.24);
    const pitch = randRange(0.97, 1.03);
    // Short urgent brass fifth sting + crisp steel edge
    this.playBrassNote(out, t, 0.18, 293.66 * pitch, 0.34, 1850, -1);
    this.playBrassNote(out, t + 0.015, 0.19, 440 * pitch, 0.26, 2000, 0);
    this.playNoiseBurst(out, 'white', t, 0.042, 0.22, 'bandpass', 3000, 2100, 3.2, 0.002);
    this.playTone(out, 'sine', t, 0.07, 150, 78, 0.36, 0.003);
    return 0.24;
  }

  private sfxChop(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.05);
    const pitch = randRange(0.88, 1.13);
    // Crisp bark split + hollow oak thump + wooden resonance
    this.playNoiseBurst(out, 'pink', t, 0.044, 0.56, 'bandpass', 1180 * pitch, 680 * pitch, 2.6, 0.002);
    this.playTone(out, 'sine', t, 0.068, 198 * pitch, 88 * pitch, 0.54, 0.002);
    this.playTone(out, 'triangle', t + 0.004, 0.052, 430 * pitch, 320 * pitch, 0.24, 0.002, 1100);
    return 0.09;
  }

  private sfxMine(t: number, gain: number, pan: number): number {
    const ctx = this.ctx!;
    const out = this.createVoiceOutput(gain, pan, 0.12);
    const pitch = randRange(0.88, 1.15);

    // Metallic 2-operator FM pickaxe ring (inharmonic ratio 2.76)
    const carrierFreq = 1680 * pitch;
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(carrierFreq * 2.76, t);

    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(1150, t);
    modGain.gain.exponentialRampToValueAtTime(22, t + 0.09);

    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(carrierFreq, t);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2250 * pitch, t);
    bp.Q.value = 1.1;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.42, t + 0.0025);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(bp);
    bp.connect(env);
    env.connect(out);

    mod.start(t);
    carrier.start(t);
    mod.stop(t + 0.16);
    carrier.stop(t + 0.16);

    // Gritty stone chip transient
    this.playNoiseBurst(out, 'white', t, 0.032, 0.28, 'bandpass', 3300 * pitch, 1900, 2.4, 0.002);
    this.playTone(out, 'sine', t, 0.045, 210 * pitch, 115 * pitch, 0.22, 0.002);
    return 0.16;
  }

  private sfxFarm(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.04);
    const pitch = randRange(0.9, 1.12);
    // Soft hoe-into-soil scrape + earthy dirt rustle
    this.playNoiseBurst(out, 'pink', t, 0.115, 0.44, 'bandpass', 690 * pitch, 410 * pitch, 1.3, 0.012);
    this.playNoiseBurst(out, 'pink', t + 0.018, 0.09, 0.18, 'bandpass', 2100 * pitch, 1300, 1.6, 0.01);
    this.playTone(out, 'sine', t, 0.058, 128 * pitch, 74 * pitch, 0.34, 0.006);
    return 0.13;
  }

  private sfxBuildHammer(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.08);
    const pitch = randRange(0.9, 1.12);
    // Crisp wooden mallet / peg strike
    this.playNoiseBurst(out, 'white', t, 0.02, 0.42, 'bandpass', 2150 * pitch, 1450, 3.2, 0.0015);
    this.playTone(out, 'sine', t, 0.062, 520 * pitch, 430 * pitch, 0.44, 0.002);
    this.playTone(out, 'triangle', t, 0.048, 795 * pitch, 650 * pitch, 0.24, 0.002, 1900);
    this.playTone(out, 'sine', t, 0.045, 165 * pitch, 102 * pitch, 0.3, 0.002);
    return 0.08;
  }

  private sfxBuildComplete(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.5, 0.32);
    // Solid settling timber thud + warm D major open harp chord
    this.playTone(out, 'sine', t, 0.11, 138, 74, 0.45, 0.004);
    this.playNoiseBurst(out, 'pink', t, 0.05, 0.28, 'lowpass', 720, 340, 1.0, 0.004);

    const notes = [62, 69, 74, 78]; // D4, A4, D5, F#5
    for (let i = 0; i < notes.length; i++) {
      this.playHarpPluck(out, t + 0.03 + i * 0.055, midiToFreq(notes[i]), 0.65, 0.32 - i * 0.03, 2800);
    }
    this.playBellTone(out, t + 0.2, midiToFreq(74), 0.72, 0.2);
    return 0.95;
  }

  private sfxSwordHit(t: number, gain: number, pan: number): number {
    const ctx = this.ctx!;
    const out = this.createVoiceOutput(gain, pan, 0.1);
    const pitch = randRange(0.84, 1.18);

    // Short metallic FM blade clash
    const cFreq = 1260 * pitch;
    const mod = ctx.createOscillator();
    mod.type = 'triangle';
    mod.frequency.setValueAtTime(cFreq * 2.41, t);

    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(1450, t);
    modGain.gain.exponentialRampToValueAtTime(30, t + 0.065);

    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(cFreq, t);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(900, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.38, t + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.088);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(hp);
    hp.connect(env);
    env.connect(out);

    mod.start(t);
    carrier.start(t);
    mod.stop(t + 0.1);
    carrier.stop(t + 0.1);

    // Steel ring + tight combat impact
    this.playNoiseBurst(out, 'white', t, 0.065, 0.34, 'bandpass', 3100 * pitch, 2200 * pitch, 4.2, 0.002);
    this.playNoiseBurst(out, 'white', t + 0.008, 0.055, 0.2, 'bandpass', 4700 * pitch, 3400, 3.8, 0.002);
    this.playTone(out, 'sine', t, 0.044, 175 * pitch, 92 * pitch, 0.34, 0.002);
    return 0.11;
  }

  private sfxBowShot(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.06);
    const pitch = randRange(0.9, 1.12);
    // Plucked taut bowstring twang
    this.playTone(out, 'triangle', t, 0.075, 255 * pitch, 132 * pitch, 0.42, 0.002, 1150);
    this.playTone(out, 'sine', t, 0.06, 195 * pitch, 118 * pitch, 0.28, 0.002);
    this.playNoiseBurst(out, 'pink', t, 0.022, 0.24, 'bandpass', 950 * pitch, 650, 2.0, 0.0015);
    // High arrow-through-air whoosh
    this.playNoiseBurst(out, 'white', t + 0.012, 0.115, 0.34, 'bandpass', 3500 * pitch, 1350 * pitch, 2.8, 0.008);
    return 0.14;
  }

  private sfxSiegeFire(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.22);
    const pitch = randRange(0.92, 1.08);
    // Heavy torsion timber groan
    this.playTone(out, 'sawtooth', t, 0.16, 84 * pitch, 116 * pitch, 0.28, 0.015, 420);
    this.playNoiseBurst(out, 'pink', t, 0.14, 0.32, 'bandpass', 480 * pitch, 310, 2.5, 0.01);
    // Counterweight snap + massive air launch whoosh
    this.playTone(out, 'sine', t + 0.07, 0.15, 118 * pitch, 46 * pitch, 0.56, 0.004);
    this.playNoiseBurst(out, 'brown', t + 0.06, 0.31, 0.55, 'bandpass', 380, 920, 1.2, 0.025);
    this.playNoiseBurst(out, 'pink', t + 0.11, 0.24, 0.36, 'bandpass', 980 * pitch, 280, 1.5, 0.015);
    return 0.4;
  }

  private sfxSiegeImpact(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.32);
    const pitch = randRange(0.9, 1.1);
    // Deep boulder earth-slam
    this.playTone(out, 'sine', t, 0.36, 98 * pitch, 32 * pitch, 0.72, 0.004);
    this.playTone(out, 'triangle', t, 0.22, 145 * pitch, 52 * pitch, 0.36, 0.003, 320);
    // Heavy low-pass stone rumble
    this.playNoiseBurst(out, 'brown', t, 0.56, 0.76, 'lowpass', 920 * pitch, 130, 0.9, 0.006);
    this.playNoiseBurst(out, 'pink', t, 0.34, 0.42, 'lowpass', 1450 * pitch, 260, 1.1, 0.004);
    // Scattered rubble cracks
    this.playNoiseBurst(out, 'pink', t + 0.045, 0.07, 0.28, 'bandpass', 1650 * pitch, 900, 2.2, 0.003);
    this.playNoiseBurst(out, 'pink', t + 0.125, 0.08, 0.22, 'bandpass', 1320 * pitch, 720, 2.0, 0.003);
    return 0.6;
  }

  private sfxCannonFire(t: number, gain: number, pan: number): number {
    const ctx = this.ctx!;
    // Generous medieval hall/valley reverb send for thunderous outdoor bombard echo
    const out = this.createVoiceOutput(gain, pan, 0.56);
    const drive = this.createWarmDrive(out, 1.35);
    const pitch = randRange(0.92, 1.07);

    // 1. Deep sub-bass pressure thump (two-stage concussive sweep: 68Hz -> 34Hz -> 24Hz)
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(68 * pitch, t);
    subOsc.frequency.exponentialRampToValueAtTime(34 * pitch, t + 0.095);
    subOsc.frequency.exponentialRampToValueAtTime(Math.max(20, 24 * pitch), t + 0.44);

    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, t);
    subEnv.gain.linearRampToValueAtTime(0.82, t + 0.003);
    subEnv.gain.exponentialRampToValueAtTime(0.34, t + 0.15);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);

    subOsc.connect(subEnv);
    subEnv.connect(out);
    subOsc.start(t);
    subOsc.stop(t + 0.51);

    // Upper-sub harmonic punch so thunder translates cleanly on smaller speakers
    this.playTone(drive, 'triangle', t, 0.24, 136 * pitch, 48 * pitch, 0.34, 0.0025, 340);

    // 2. Razor-sharp gunpowder ignition crack (bandpass transient burst + supersonic flash)
    this.playNoiseBurst(drive, 'white', t, 0.042, 0.68, 'bandpass', 2750 * pitch, 920 * pitch, 1.5, 0.0012);
    this.playNoiseBurst(drive, 'white', t + 0.004, 0.09, 0.34, 'bandpass', 4300 * pitch, 1550 * pitch, 1.15, 0.002);
    this.playTone(drive, 'triangle', t, 0.026, 940 * pitch, 280 * pitch, 0.22, 0.0012, 2600);

    // 3. Mid-low cast-bronze bombard barrel resonance boom
    this.playTone(drive, 'sawtooth', t + 0.003, 0.27, 148 * pitch, 72 * pitch, 0.36, 0.004, 440);
    this.playNoiseBurst(drive, 'pink', t + 0.002, 0.28, 0.46, 'bandpass', 235 * pitch, 118 * pitch, 2.7, 0.004);
    this.playNoiseBurst(drive, 'pink', t, 0.38, 0.56, 'lowpass', 1050 * pitch, 165, 1.4, 0.003);

    // 4. Rich reverberant echo tail (shockwave roll + battlefield valley reflections)
    this.playNoiseBurst(out, 'brown', t + 0.02, 1.12, 0.52, 'lowpass', 580 * pitch, 92, 0.85, 0.028);
    this.playNoiseBurst(out, 'pink', t + 0.165, 0.68, 0.22, 'lowpass', 620 * pitch, 145, 0.75, 0.045);
    this.playNoiseBurst(out, 'brown', t + 0.36, 0.88, 0.2, 'lowpass', 320 * pitch, 82, 0.7, 0.08);
    return 1.35;
  }

  private sfxCannonImpact(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.42);
    const drive = this.createWarmDrive(out, 1.3);
    const pitch = randRange(0.88, 1.12);

    // 1. Heavy sub-bass detonation thud
    this.playTone(out, 'sine', t, 0.38, 94 * pitch, Math.max(22, 26 * pitch), 0.78, 0.0025);
    this.playTone(drive, 'triangle', t, 0.22, 152 * pitch, 44 * pitch, 0.38, 0.003, 360);
    this.playNoiseBurst(drive, 'brown', t, 0.66, 0.68, 'lowpass', 880 * pitch, 115, 0.95, 0.004);

    // 2. Sharp stone-shattering mid-high masonry crunch
    this.playNoiseBurst(drive, 'white', t, 0.075, 0.56, 'bandpass', 2950 * pitch, 1080 * pitch, 1.5, 0.0015);
    this.playNoiseBurst(drive, 'pink', t + 0.005, 0.25, 0.52, 'bandpass', 1620 * pitch, 460 * pitch, 1.3, 0.003);
    this.playTone(drive, 'triangle', t, 0.058, 780 * pitch, 240 * pitch, 0.24, 0.0015, 1950);

    // 3. Cascading shattered stone chunks & scattering gravel micro-clicks
    const chunkDelays = [0.045, 0.115, 0.195];
    for (let i = 0; i < chunkDelays.length; i++) {
      const dt = chunkDelays[i] + randRange(-0.008, 0.012);
      const decay = 1 - i * 0.24;
      this.playTone(out, 'sine', t + dt, 0.065, (148 - i * 20) * pitch, 54 * pitch, 0.24 * decay, 0.002);
      this.playNoiseBurst(
        out,
        'pink',
        t + dt,
        0.055,
        0.28 * decay,
        'bandpass',
        (1780 - i * 240) * pitch,
        680,
        2.5,
        0.002,
      );
    }

    const gravelDelays = [0.24, 0.31, 0.39, 0.47, 0.57];
    for (let i = 0; i < gravelDelays.length; i++) {
      const dt = gravelDelays[i] + randRange(-0.014, 0.014);
      const gPitch = randRange(0.82, 1.25);
      this.playNoiseBurst(
        out,
        'white',
        t + dt,
        randRange(0.018, 0.032),
        0.2 - i * 0.028,
        'bandpass',
        3450 * gPitch,
        1850 * gPitch,
        3.8,
        0.0012,
      );
    }

    // Settling stone-dust scatter tail
    this.playNoiseBurst(out, 'pink', t + 0.11, 0.54, 0.18, 'bandpass', 1150 * pitch, 380, 0.9, 0.045);
    return 0.76;
  }

  private sfxMusketFire(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.24);
    const drive = this.createWarmDrive(out, 1.25);
    const pitch = randRange(0.88, 1.15);

    // 1. Punchy high-mid arquebus snap transient (razor-tight black-powder crack)
    this.playNoiseBurst(drive, 'white', t, 0.032, 0.72, 'bandpass', 3150 * pitch, 1280 * pitch, 1.85, 0.001);
    this.playNoiseBurst(drive, 'white', t, 0.018, 0.4, 'highpass', 2450 * pitch, 1650 * pitch, 1.1, 0.001);

    // Tight breech / wooden stock recoil pop (lean low-end so musket volleys stay crisp)
    this.playTone(drive, 'sine', t, 0.052, 238 * pitch, 86 * pitch, 0.48, 0.0015);
    this.playTone(drive, 'triangle', t, 0.032, 560 * pitch, 205 * pitch, 0.26, 0.0015, 1750);

    // 2. Short airy black-powder smoke puff + brief outdoor acoustic tail
    this.playNoiseBurst(out, 'pink', t + 0.006, 0.145, 0.42, 'bandpass', 1480 * pitch, 520 * pitch, 1.2, 0.004);
    this.playNoiseBurst(out, 'pink', t + 0.026, 0.21, 0.2, 'lowpass', 1080 * pitch, 260, 0.85, 0.012);
    return 0.28;
  }

  private sfxRifleFire(t: number, gain: number, pan: number, heavy: boolean): number {
    const out = this.createVoiceOutput(gain, pan, 0.18);
    const drive = this.createWarmDrive(out, 1.3);
    const shots = heavy ? 2 : 1;
    for (let i = 0; i < shots; i++) {
      const st = t + i * 0.068;
      const pitch = randRange(0.92, 1.12);
      // Crisp supersonic crack + metallic bolt snap
      this.playNoiseBurst(drive, 'white', st, 0.022, 0.65, 'bandpass', 3600 * pitch, 1450 * pitch, 2.0, 0.0008);
      this.playTone(drive, 'sine', st, 0.036, (heavy ? 185 : 225) * pitch, 72 * pitch, 0.42, 0.001);
      this.playNoiseBurst(out, 'pink', st + 0.004, 0.095, 0.28, 'bandpass', 1750 * pitch, 620 * pitch, 1.1, 0.003);
    }
    return heavy ? 0.24 : 0.16;
  }

  private sfxRamHit(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.22);
    const drive = this.createWarmDrive(out, 1.2);
    const pitch = randRange(0.9, 1.1);

    // 1. Deep hollow oak log resonant thud
    this.playTone(out, 'sine', t, 0.26, 98 * pitch, 40 * pitch, 0.72, 0.003);
    this.playTone(drive, 'triangle', t, 0.19, 174 * pitch, 118 * pitch, 0.46, 0.003, 520);
    this.playTone(out, 'sine', t + 0.003, 0.115, 292 * pitch, 224 * pitch, 0.24, 0.003);
    this.playNoiseBurst(drive, 'brown', t, 0.24, 0.54, 'lowpass', 560 * pitch, 125, 1.2, 0.004);

    // 2. Heavy timber groan & splintering wood crack cascade
    this.playTone(out, 'sawtooth', t + 0.006, 0.145, 128 * pitch, 92 * pitch, 0.18, 0.014, 420);
    this.playNoiseBurst(out, 'pink', t + 0.008, 0.135, 0.3, 'bandpass', 790 * pitch, 420 * pitch, 3.2, 0.008);
    this.playNoiseBurst(drive, 'white', t + 0.004, 0.048, 0.46, 'bandpass', 2250 * pitch, 980 * pitch, 2.6, 0.0015);
    this.playNoiseBurst(out, 'pink', t + 0.032, 0.04, 0.3, 'bandpass', 1680 * pitch, 740, 3.2, 0.002);
    this.playNoiseBurst(out, 'white', t + 0.068, 0.032, 0.24, 'bandpass', 2650 * pitch, 1200, 3.8, 0.0015);
    this.playNoiseBurst(out, 'pink', t + 0.115, 0.045, 0.18, 'bandpass', 1340 * pitch, 580, 3.0, 0.002);

    // Subtle iron-capped ram head clunk
    this.playTone(out, 'triangle', t, 0.055, 415 * pitch, 285 * pitch, 0.16, 0.002, 1100);
    return 0.38;
  }

  private sfxUnitDeath(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.14);
    const pitch = randRange(0.88, 1.12);
    // Subdued warrior fall thump + muffled gear + solemn low breath formant
    this.playTone(out, 'sine', t, 0.14, 142 * pitch, 56 * pitch, 0.48, 0.004);
    this.playNoiseBurst(out, 'pink', t + 0.015, 0.14, 0.26, 'bandpass', 1350 * pitch, 640, 1.8, 0.008);
    // Soft vowel-filtered groan ("uhh")
    this.playTone(out, 'triangle', t, 0.18, 205 * pitch, 132 * pitch, 0.2, 0.015, 620);
    return 0.2;
  }

  private sfxBuildingCollapse(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan, 0.36);
    // Initial structural beam snap
    this.playTone(out, 'sine', t, 0.24, 118, 42, 0.62, 0.004);
    this.playNoiseBurst(out, 'pink', t, 0.14, 0.52, 'bandpass', 1250, 480, 1.8, 0.004);
    // Rolling masonry & timber crumble
    this.playNoiseBurst(out, 'brown', t + 0.03, 1.1, 0.78, 'lowpass', 780, 120, 0.85, 0.02);
    this.playNoiseBurst(out, 'pink', t + 0.08, 0.85, 0.38, 'bandpass', 620, 220, 1.1, 0.02);

    // Staggered collapsing beams & boulders
    const debrisTimes = [0.09, 0.22, 0.38, 0.56, 0.78];
    for (let i = 0; i < debrisTimes.length; i++) {
      const dt = debrisTimes[i];
      const decay = 1 - i * 0.14;
      this.playTone(out, 'sine', t + dt, 0.16, 105 - i * 8, 38, 0.38 * decay, 0.004);
      this.playNoiseBurst(
        out,
        'pink',
        t + dt,
        0.13,
        0.34 * decay,
        'bandpass',
        1150 - i * 110,
        420,
        1.7,
        0.004,
      );
    }
    return 1.2;
  }

  private sfxCastleCrumble(t: number, gain: number, pan: number): number {
    const ctx = this.ctx!;
    // Wide cinematic stereo presence + stone-hall reverb tail for falling fortresses
    const out = this.createVoiceOutput(gain, pan * 0.72, 0.5);
    const drive = this.createWarmDrive(out, 1.25);
    const pitch = randRange(0.95, 1.05);

    // Stage 1 (t+0.00s .. t+0.35s): Initial catastrophic masonry fracture crack
    this.playNoiseBurst(drive, 'white', t, 0.1, 0.56, 'bandpass', 2450 * pitch, 740 * pitch, 1.6, 0.002);
    this.playNoiseBurst(drive, 'pink', t + 0.01, 0.28, 0.56, 'bandpass', 1280 * pitch, 340 * pitch, 1.35, 0.004);
    this.playTone(out, 'sine', t, 0.38, 96 * pitch, 30 * pitch, 0.66, 0.004);
    this.playNoiseBurst(drive, 'white', t + 0.075, 0.06, 0.34, 'bandpass', 1880 * pitch, 820 * pitch, 2.8, 0.002);

    // Stage 2 (t+0.04s .. t+2.45s): Deep rolling seismic low-frequency rumble (brownNoise + sub-oscillator swell)
    this.playNoiseBurst(out, 'brown', t + 0.04, 2.38, 0.76, 'lowpass', 540 * pitch, 88, 0.85, 0.2);
    this.playNoiseBurst(drive, 'brown', t + 0.15, 1.95, 0.48, 'bandpass', 265 * pitch, 82, 1.15, 0.24);

    const seismicLp = ctx.createBiquadFilter();
    seismicLp.type = 'lowpass';
    seismicLp.frequency.setValueAtTime(145, t + 0.04);
    seismicLp.frequency.exponentialRampToValueAtTime(68, t + 2.4);

    const seismicEnv = ctx.createGain();
    seismicEnv.gain.setValueAtTime(0.0001, t + 0.04);
    seismicEnv.gain.linearRampToValueAtTime(0.46, t + 0.56);
    seismicEnv.gain.linearRampToValueAtTime(0.38, t + 1.35);
    seismicEnv.gain.exponentialRampToValueAtTime(0.0001, t + 2.42);

    seismicLp.connect(seismicEnv);
    seismicEnv.connect(out);

    const subA = ctx.createOscillator();
    subA.type = 'sine';
    subA.frequency.setValueAtTime(46 * pitch, t + 0.04);
    subA.frequency.exponentialRampToValueAtTime(25 * pitch, t + 2.42);
    subA.connect(seismicLp);
    subA.start(t + 0.04);
    subA.stop(t + 2.46);

    const subB = ctx.createOscillator();
    subB.type = 'triangle';
    subB.frequency.setValueAtTime(63 * pitch, t + 0.04);
    subB.frequency.exponentialRampToValueAtTime(34 * pitch, t + 2.42);
    const subBGain = ctx.createGain();
    subBGain.gain.value = 0.42;
    subB.connect(subBGain);
    subBGain.connect(seismicLp);
    subB.start(t + 0.04);
    subB.stop(t + 2.46);

    // Stage 3 (t+0.20s .. t+1.80s): Staggered tumbling stone boulder impact cascades
    const boulderCascade: readonly { delay: number; weight: number; shear?: boolean }[] = [
      { delay: 0.2, weight: 0.68 },
      { delay: 0.36, weight: 0.82 },
      { delay: 0.54, weight: 1.0, shear: true },
      { delay: 0.74, weight: 0.92 },
      { delay: 0.94, weight: 0.96, shear: true },
      { delay: 1.16, weight: 0.78 },
      { delay: 1.38, weight: 0.62 },
      { delay: 1.58, weight: 0.48 },
      { delay: 1.78, weight: 0.36 },
    ];
    for (let i = 0; i < boulderCascade.length; i++) {
      const hit = boulderCascade[i];
      const dt = Math.max(0.18, hit.delay + randRange(-0.024, 0.024));
      const w = hit.weight;
      const bPitch = pitch * randRange(0.88, 1.12);

      this.playTone(
        out,
        'sine',
        t + dt,
        0.2 + w * 0.1,
        (86 - i * 2.5) * bPitch,
        Math.max(21, 26 * bPitch),
        0.44 * w,
        0.004,
      );
      this.playNoiseBurst(
        drive,
        'pink',
        t + dt,
        0.13 + w * 0.08,
        0.38 * w,
        'bandpass',
        (1180 - i * 55) * bPitch,
        Math.max(170, (360 - i * 16) * bPitch),
        1.55,
        0.004,
      );
      if (hit.shear) {
        this.playNoiseBurst(drive, 'white', t + dt, 0.068, 0.34 * w, 'bandpass', 2250 * bPitch, 860, 2.0, 0.002);
      }
    }

    // Stage 4 (t+0.86s .. t+2.50s): Settling dust & gravel avalanche + final pebble clicks
    this.playNoiseBurst(out, 'pink', t + 0.86, 1.62, 0.36, 'bandpass', 980 * pitch, 260 * pitch, 0.85, 0.3);
    this.playNoiseBurst(out, 'white', t + 1.12, 1.34, 0.16, 'bandpass', 2750 * pitch, 920 * pitch, 1.25, 0.24);

    const settleClicks = [1.66, 1.85, 2.04, 2.21, 2.37];
    for (let i = 0; i < settleClicks.length; i++) {
      const dt = settleClicks[i] + randRange(-0.025, 0.025);
      const cPitch = randRange(0.84, 1.24);
      this.playNoiseBurst(
        out,
        'white',
        t + dt,
        randRange(0.02, 0.036),
        0.14 - i * 0.024,
        'bandpass',
        3200 * cPitch,
        1750 * cPitch,
        3.8,
        0.0015,
      );
    }

    return 2.55;
  }

  private sfxAgeUp(t: number, gain: number): number {
    const out = this.createVoiceOutput(gain, 0, 0.45);
    // Iconic medieval triumphant brass/horn fifths fanfare + timpani + cathedral bell!
    // Deep timpani roll & boom
    this.playTone(out, 'sine', t, 0.36, 98, 68, 0.52, 0.006);
    this.playTone(out, 'sine', t + 0.32, 0.24, 110, 73.4, 0.44, 0.005);
    this.playTone(out, 'sine', t + 0.78, 0.65, 112, 73.4, 0.6, 0.006);

    // Majestic low brass pedal (D3 + A3)
    this.playBrassNote(out, t + 0.02, 1.85, midiToFreq(50), 0.28, 1200, 0);
    this.playBrassNote(out, t + 0.02, 1.85, midiToFreq(57), 0.22, 1300, 0);

    // Heroic heraldic melody: D4 -> A4 -> D5 -> E5 -> F#5 -> A5!
    const fanfare: readonly { time: number; midi: number; dur: number; vel: number }[] = [
      { time: 0.04, midi: 62, dur: 0.26, vel: 0.34 }, // D4
      { time: 0.28, midi: 69, dur: 0.24, vel: 0.38 }, // A4
      { time: 0.5, midi: 74, dur: 0.28, vel: 0.42 }, // D5
      { time: 0.78, midi: 78, dur: 1.15, vel: 0.42 }, // F#5 climax
      { time: 0.78, midi: 81, dur: 1.18, vel: 0.32 }, // A5 fifth crown
      { time: 0.78, midi: 74, dur: 1.15, vel: 0.34 }, // D5 power chord
    ];
    for (const note of fanfare) {
      this.playBrassNote(out, t + note.time, note.dur, midiToFreq(note.midi), note.vel, 2250, 0);
    }

    // Ringing cathedral bell shimmer on the climax chord
    this.playBellTone(out, t + 0.78, midiToFreq(74), 1.5, 0.22);
    this.playBellTone(out, t + 0.84, midiToFreq(81), 1.45, 0.16);
    return 2.1;
  }

  private sfxTrainComplete(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.45, 0.28);
    // Classic warm rising fourth chime (A4 -> D5)
    this.playHarpPluck(out, t, midiToFreq(69), 0.42, 0.36, 2600);
    this.playBellTone(out, t, midiToFreq(69), 0.38, 0.2);
    this.playHarpPluck(out, t + 0.085, midiToFreq(74), 0.62, 0.42, 3000);
    this.playBellTone(out, t + 0.085, midiToFreq(74), 0.58, 0.24);
    return 0.72;
  }

  private sfxTechComplete(t: number, gain: number): number {
    const out = this.createVoiceOutput(gain, 0, 0.38);
    // Bright scholar harp arpeggio (D4 -> F#4 -> A4 -> D5 -> E5 -> F#5) + chime
    const arp = [62, 66, 69, 74, 76, 78];
    for (let i = 0; i < arp.length; i++) {
      const start = t + i * 0.062;
      this.playHarpPluck(out, start, midiToFreq(arp[i]), 0.72, 0.34, 3200);
    }
    this.playBellTone(out, t + 0.34, midiToFreq(78), 1.05, 0.24);
    this.playBellTone(out, t + 0.37, midiToFreq(74), 1.0, 0.18);
    return 1.35;
  }

  private sfxUnderAttack(t: number, gain: number): number {
    const out = this.createVoiceOutput(gain, 0, 0.4);
    // Classic AoE2 urgent two-note war horn warning call (F4 -> D4 minor urgency) + distant war drum
    this.playTone(out, 'sine', t, 0.22, 102, 58, 0.42, 0.005);
    this.playTone(out, 'sine', t + 0.28, 0.32, 95, 54, 0.46, 0.005);

    // Note 1: Urgent F4 blast (scoops up sharply)
    this.playBrassNote(out, t + 0.01, 0.27, midiToFreq(65), 0.42, 1950, -1.5);
    this.playBrassNote(out, t + 0.01, 0.27, midiToFreq(53), 0.22, 1100, -1);

    // Note 2: Urgent sustained D4 warning call with low A3 dark fifth
    this.playBrassNote(out, t + 0.31, 0.58, midiToFreq(62), 0.46, 1750, 0.5);
    this.playBrassNote(out, t + 0.31, 0.58, midiToFreq(57), 0.26, 1200, 0);
    this.playNoiseBurst(out, 'pink', t + 0.01, 0.12, 0.14, 'bandpass', 1200, 800, 1.8, 0.01);
    return 1.05;
  }

  private sfxWarHorn(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.5, 0.42);
    // Classic bold rising medieval war horn call (A3 -> D4 + A4 fifth!)
    this.playBrassNote(out, t, 0.3, midiToFreq(57), 0.4, 1550, -1.5);
    this.playBrassNote(out, t + 0.31, 0.66, midiToFreq(62), 0.48, 2050, -0.8);
    this.playBrassNote(out, t + 0.33, 0.64, midiToFreq(69), 0.26, 1850, 0);
    this.playNoiseBurst(out, 'pink', t, 0.1, 0.14, 'bandpass', 1000, 720, 1.8, 0.01);
    return 1.1;
  }

  private sfxConvert(t: number, gain: number, pan: number): number {
    const ctx = this.ctx!;
    const out = this.createVoiceOutput(gain, pan * 0.5, 0.52);

    // Mystical medieval monk choral harmonic shimmer (dual vowel formants + fifth glide)
    const glideVoices: readonly { from: number; to: number; vol: number }[] = [
      { from: midiToFreq(62), to: midiToFreq(66), vol: 0.26 }, // D4 -> F#4
      { from: midiToFreq(69), to: midiToFreq(73), vol: 0.22 }, // A4 -> C#5
      { from: midiToFreq(74), to: midiToFreq(78), vol: 0.16 }, // D5 -> F#5
    ];

    // Gentle mystical vibrato LFO
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.4;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 11; // subtle cents vibrato
    lfo.connect(lfoGain);
    lfo.start(t);
    lfo.stop(t + 1.25);

    for (const v of glideVoices) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(v.from, t);
      osc.frequency.exponentialRampToValueAtTime(v.to, t + 0.52);
      osc.frequency.exponentialRampToValueAtTime(v.from * 1.122, t + 0.95); // settles on E/B/E glow
      lfoGain.connect(osc.detune);

      // Parallel choral formant filters ("oo" / "ah")
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(480, t);
      f1.frequency.linearRampToValueAtTime(680, t + 0.55);
      f1.Q.value = 3.2;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(980, t);
      f2.frequency.linearRampToValueAtTime(1420, t + 0.55);
      f2.Q.value = 3.8;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(v.vol, t + 0.16);
      env.gain.linearRampToValueAtTime(v.vol * 0.85, t + 0.65);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);

      osc.connect(f1);
      osc.connect(f2);
      f1.connect(env);
      f2.connect(env);
      env.connect(out);

      osc.start(t);
      osc.stop(t + 1.2);
    }

    // Sacred shimmering bell harmonics
    this.playBellTone(out, t + 0.12, midiToFreq(81), 1.0, 0.16);
    this.playBellTone(out, t + 0.34, midiToFreq(86), 0.95, 0.14);
    return 1.25;
  }

  private sfxRelicPickup(t: number, gain: number, pan: number): number {
    const out = this.createVoiceOutput(gain, pan * 0.45, 0.48);
    // Sacred golden sanctuary bell chime
    this.playBellTone(out, t, midiToFreq(74), 1.3, 0.32); // D5
    this.playBellTone(out, t + 0.08, midiToFreq(81), 1.35, 0.38); // A5
    this.playBellTone(out, t + 0.17, midiToFreq(86), 1.25, 0.24); // D6 golden shimmer
    this.playHarpPluck(out, t + 0.03, midiToFreq(69), 0.85, 0.22, 3200);
    return 1.5;
  }

  private sfxError(t: number, gain: number): number {
    const out = this.createVoiceOutput(gain, 0, 0.04);
    // Subtle muted low woodblock double-knock (firm, never harsh)
    this.playTone(out, 'triangle', t, 0.075, 205, 168, 0.42, 0.003, 640);
    this.playTone(out, 'triangle', t + 0.085, 0.095, 164, 134, 0.44, 0.003, 580);
    this.playNoiseBurst(out, 'pink', t, 0.025, 0.16, 'bandpass', 520, 360, 2.0, 0.002);
    return 0.2;
  }

  private sfxUiClick(t: number, gain: number): number {
    const out = this.createVoiceOutput(gain, 0, 0);
    const pitch = randRange(0.96, 1.05);
    // Crisp tactile carved-wood / parchment UI click
    this.playNoiseBurst(out, 'pink', t, 0.022, 0.34, 'bandpass', 1950 * pitch, 1250, 2.4, 0.0015);
    this.playTone(out, 'sine', t, 0.024, 620 * pitch, 370 * pitch, 0.3, 0.0015);
    return 0.04;
  }

  private sfxVictory(t: number, gain: number): number {
    const out = this.createVoiceOutput(gain, 0, 0.5);
    // Glorious medieval triumph fanfare in D Major
    const melody: readonly { time: number; midi: number; dur: number; vel: number }[] = [
      { time: 0.0, midi: 62, dur: 0.2, vel: 0.34 }, // D4
      { time: 0.18, midi: 66, dur: 0.2, vel: 0.36 }, // F#4
      { time: 0.36, midi: 69, dur: 0.22, vel: 0.38 }, // A4
      { time: 0.56, midi: 74, dur: 0.42, vel: 0.42 }, // D5
      { time: 0.98, midi: 73, dur: 0.18, vel: 0.36 }, // C#5
      { time: 1.16, midi: 74, dur: 0.2, vel: 0.4 }, // D5
      { time: 1.36, midi: 76, dur: 0.22, vel: 0.42 }, // E5
      { time: 1.58, midi: 78, dur: 1.45, vel: 0.44 }, // F#5 glorious climax
    ];

    for (const n of melody) {
      this.playBrassNote(out, t + n.time, n.dur, midiToFreq(n.midi), n.vel, 2350, 0);
    }

    // Grand sustaining chord at t + 1.58s (D3 + A3 + D4 + A4 + D5)
    const chord = [50, 57, 62, 69, 74];
    for (let i = 0; i < chord.length; i++) {
      this.playBrassNote(out, t + 1.58, 1.5, midiToFreq(chord[i]), 0.24, 1750, 0);
      this.playHarpPluck(out, t + 1.56 + i * 0.05, midiToFreq(chord[i] + 12), 1.2, 0.22, 3400);
    }

    // Timpani celebration + cathedral bells
    this.playTone(out, 'sine', t, 0.3, 102, 73.4, 0.48, 0.005);
    this.playTone(out, 'sine', t + 0.56, 0.35, 110, 73.4, 0.5, 0.005);
    this.playTone(out, 'sine', t + 1.58, 0.7, 112, 73.4, 0.6, 0.005);
    this.playBellTone(out, t + 1.58, midiToFreq(74), 1.65, 0.22);
    this.playBellTone(out, t + 1.68, midiToFreq(81), 1.6, 0.18);
    return 3.2;
  }

  private sfxDefeat(t: number, gain: number): number {
    const out = this.createVoiceOutput(gain, 0, 0.52);
    // Solemn medieval elegy in D Aeolian
    // Low hollow drone + muffled drum pulse
    this.playBrassNote(out, t, 2.55, midiToFreq(50), 0.2, 720, 0);
    this.playTone(out, 'sine', t, 0.55, 86, 52, 0.44, 0.01);
    this.playTone(out, 'sine', t + 1.25, 0.75, 82, 48, 0.42, 0.01);

    const elegy: readonly { time: number; midi: number; dur: number; vel: number }[] = [
      { time: 0.05, midi: 62, dur: 0.42, vel: 0.34 }, // D4
      { time: 0.48, midi: 60, dur: 0.4, vel: 0.32 }, // C4
      { time: 0.9, midi: 58, dur: 0.44, vel: 0.32 }, // Bb3
      { time: 1.35, midi: 57, dur: 0.45, vel: 0.3 }, // A3
      { time: 1.82, midi: 53, dur: 0.38, vel: 0.26 }, // F3
      { time: 2.18, midi: 50, dur: 0.85, vel: 0.3 }, // D3 solemn rest
    ];
    for (const n of elegy) {
      this.playBrassNote(out, t + n.time, n.dur, midiToFreq(n.midi), n.vel, 1120, 0);
    }

    // Quiet sorrowful lute echoes
    this.playHarpPluck(out, t + 0.05, midiToFreq(50), 1.1, 0.24, 1500);
    this.playHarpPluck(out, t + 0.9, midiToFreq(46), 1.1, 0.22, 1400);
    this.playHarpPluck(out, t + 2.18, midiToFreq(50), 1.35, 0.24, 1300);
    return 3.1;
  }

  // =========================================================================
  // Built-In Optional Medieval Ambient Soundtrack (Dorian / Aeolian Loop)
  // =========================================================================

  private scheduleMusicStep(globalStep: number, time: number): void {
    if (!this.ctx || !this.musicBus) return;

    const barIdx = Math.floor(globalStep / 8) % MEDIEVAL_SCORE.length;
    const step = globalStep % 8;
    const bar = MEDIEVAL_SCORE[barIdx];

    // 1. Medieval Lute / Harp accompaniment
    this.scheduleLuteStep(bar, step, time);

    // 2. Soft Wooden Medieval Flute melody (gentle variation on alternating loops)
    const restFluteThisBar = this.musicLoopCount % 2 === 1 && (barIdx === 5 || barIdx === 10);
    if (!restFluteThisBar) {
      for (const note of bar.flute) {
        if (note.step === step) {
          const vel = (note.vel ?? 0.66) * randRange(0.92, 1.06);
          const durSec = note.durSteps * MUSIC_EIGHTH_SEC * 0.96;
          this.playMedievalFluteNote(time, midiToFreq(note.midi), durSec, vel * 0.3);
        }
      }
    }

    // 3. Gentle Frame Drum / Bodhrán pulse
    this.scheduleFrameDrumStep(bar.drumPattern, step, time);

    // War drums answer the fighting on screen
    if (this.tension > 0.12) this.scheduleWarDrums(step, barIdx, time, Math.min(1, this.tension * 1.35));

    // 4. Warm Bowed Fifth Drone on section swells
    if (step === 0 && bar.drone) {
      this.playMedievalDrone(time, bar.drone, MUSIC_EIGHTH_SEC * 15.5, 0.12);
    }
  }

  private scheduleWarDrums(step: number, bar: number, time: number, force: number): void {
    const beat = [1, 0, 0.42, 0.72, 0.9, 0, 0.62, bar % 2 ? 0.55 : 0][step] * force;
    if (beat < 0.05) return;
    const out = this.createVoiceOutput(1, step % 2 ? 0.16 : -0.12, 0.3, 'music');
    this.playTone(out, 'sine', time, 0.34, 84, 44, beat * 0.62, 0.004, 210);
    this.playNoiseBurst(out, 'brown', time, 0.1, beat * 0.42, 'lowpass', 420, 120, 0.8, 0.003);
    if (step === 0 && bar % 4 === 0 && force > 0.45) this.playMedievalDrone(time, [38, 45], MUSIC_EIGHTH_SEC * 15, 0.1 * force);
  }

  private scheduleLuteStep(bar: MusicBar, step: number, time: number): void {
    const chord = bar.chord;
    const cLen = chord.length;
    if (cLen === 0) return;

    if (bar.luteStyle === 'sparse') {
      if (step !== 0 && step !== 4 && !(step === 6 && cLen >= 3)) return;
      const luteOut = this.createVoiceOutput(1, -0.18, 0.28, 'music');
      if (step === 0) {
        // Gentle rolled open medieval chord
        for (let i = 0; i < cLen; i++) {
          this.playHarpPluck(
            luteOut,
            time + i * 0.036,
            midiToFreq(chord[i]),
            1.65,
            (0.24 - i * 0.025) * randRange(0.92, 1.06),
            1800,
          );
        }
      } else if (step === 4) {
        this.playHarpPluck(luteOut, time, midiToFreq(chord[1 % cLen]), 1.15, 0.16, 1550);
      } else if (step === 6 && cLen >= 3) {
        this.playHarpPluck(luteOut, time, midiToFreq(chord[2]), 1.0, 0.14, 1500);
      }
      return;
    }

    if (bar.luteStyle === 'strum') {
      if (step !== 0 && step !== 2 && step !== 4 && step !== 5 && step !== 6) return;
      const luteOut = this.createVoiceOutput(1, -0.18, 0.28, 'music');
      if (step === 0) {
        for (let i = 0; i < cLen; i++) {
          this.playHarpPluck(
            luteOut,
            time + i * 0.022,
            midiToFreq(chord[i]),
            1.1,
            (0.22 - i * 0.02) * randRange(0.92, 1.06),
            2000,
          );
        }
      } else if (step === 2 || step === 4 || step === 6) {
        const idx = step === 2 ? 2 : step === 4 ? 1 : 3;
        this.playHarpPluck(
          luteOut,
          time,
          midiToFreq(chord[idx % cLen]),
          0.78,
          0.16 * randRange(0.9, 1.08),
          1750,
        );
      } else if (step === 5) {
        this.playHarpPluck(luteOut, time, midiToFreq(chord[0]), 0.72, 0.13, 1400);
      }
      return;
    }

    // 'arpeggio': flowing medieval lute pattern (0, 1, 2, 1, 3, 2, 1, 2)
    if (step === 3 && this.musicLoopCount % 2 === 1) return;
    const luteOut = this.createVoiceOutput(1, -0.18, 0.28, 'music');
    const pattern = [0, 1, 2, 1, 3, 2, 1, 2];
    const noteMidi = chord[pattern[step] % cLen];
    const accent = step === 0 ? 0.24 : step === 4 ? 0.2 : 0.145;
    this.playHarpPluck(
      luteOut,
      time,
      midiToFreq(noteMidi),
      step === 0 ? 1.25 : 0.88,
      accent * randRange(0.9, 1.08),
      1850,
    );
  }

  private playMedievalFluteNote(
    startTime: number,
    freq: number,
    duration: number,
    peakGain: number,
  ): void {
    const ctx = this.ctx!;
    const out = this.createVoiceOutput(1, 0.16, 0.36, 'music');

    // Warm wooden recorder/flute tone (fundamental + gentle airy 2nd harmonic + soft breath)
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    const h2 = ctx.createOscillator();
    h2.type = 'triangle';
    h2.frequency.setValueAtTime(freq * 2, startTime);
    const h2Gain = ctx.createGain();
    h2Gain.gain.value = 0.085;

    // Gentle delayed medieval vibrato for sustained notes
    if (duration > 0.42) {
      const vib = ctx.createOscillator();
      vib.frequency.value = 4.7;
      const vibDepth = ctx.createGain();
      vibDepth.gain.setValueAtTime(0, startTime);
      vibDepth.gain.linearRampToValueAtTime(7.5, startTime + Math.min(0.32, duration * 0.45));
      vib.connect(vibDepth);
      vibDepth.connect(osc.detune);
      vibDepth.connect(h2.detune);
      vib.start(startTime);
      vib.stop(startTime + duration + 0.08);
    }

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(3200, freq * 3.2), startTime);

    const env = ctx.createGain();
    const safePeak = Math.max(0.0002, peakGain);
    const atk = Math.min(0.085, duration * 0.3);
    const rel = Math.min(0.14, duration * 0.35);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(safePeak, startTime + atk);
    env.gain.linearRampToValueAtTime(safePeak * 0.86, startTime + Math.max(atk + 0.01, duration - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + 0.04);

    osc.connect(lp);
    h2.connect(h2Gain);
    h2Gain.connect(lp);
    lp.connect(env);
    env.connect(out);

    osc.start(startTime);
    h2.start(startTime);
    osc.stop(startTime + duration + 0.06);
    h2.stop(startTime + duration + 0.06);

    // Subtle wooden breath whisper on note onset
    this.playNoiseBurst(
      out,
      'pink',
      startTime,
      Math.min(0.14, duration * 0.4),
      peakGain * 0.16,
      'bandpass',
      freq * 1.8,
      freq * 1.4,
      2.8,
      0.02,
    );
  }

  private scheduleFrameDrumStep(
    pattern: MusicBar['drumPattern'],
    step: number,
    time: number,
  ): void {
    if (pattern === 'none') return;

    let hit: 'dum' | 'tak' | null = null;
    let vel = 0;
    if (pattern === 'gentle') {
      if (step === 0) {
        hit = 'dum';
        vel = 0.75;
      } else if (step === 4) {
        hit = 'tak';
        vel = 0.55;
      } else if (step === 6) {
        hit = 'tak';
        vel = 0.32;
      }
    } else if (pattern === 'dance') {
      if (step === 0) {
        hit = 'dum';
        vel = 0.88;
      } else if (step === 2) {
        hit = 'tak';
        vel = 0.58;
      } else if (step === 4) {
        hit = 'dum';
        vel = 0.65;
      } else if (step === 5) {
        hit = 'tak';
        vel = 0.45;
      } else if (step === 7) {
        hit = 'tak';
        vel = 0.38;
      }
    } else if (pattern === 'caravan') {
      if (step === 0) {
        hit = 'dum';
        vel = 0.9;
      } else if (step === 3) {
        hit = 'dum';
        vel = 0.55;
      } else if (step === 4) {
        hit = 'tak';
        vel = 0.68;
      } else if (step === 6) {
        hit = 'tak';
        vel = 0.35;
      }
    }

    if (!hit) return;

    const out = this.createVoiceOutput(1, 0.04, 0.14, 'music');
    if (hit === 'dum') {
      this.playTone(out, 'sine', time, 0.2, 98, 62, vel * 0.34, 0.006, 260);
      this.playNoiseBurst(out, 'pink', time, 0.04, vel * 0.1, 'lowpass', 320, 140, 1.0, 0.004);
    } else {
      this.playNoiseBurst(out, 'pink', time, 0.045, vel * 0.14, 'bandpass', 760, 480, 2.2, 0.003);
      this.playTone(out, 'triangle', time, 0.055, 225, 165, vel * 0.1, 0.003, 620);
    }
  }

  private playMedievalDrone(
    startTime: number,
    midiPair: readonly [number, number],
    duration: number,
    peakGain: number,
  ): void {
    const ctx = this.ctx!;
    const out = this.createVoiceOutput(1, 0, 0.25, 'music');

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, startTime);

    const env = ctx.createGain();
    const safePeak = Math.max(0.0002, peakGain);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(safePeak, startTime + 1.4);
    env.gain.linearRampToValueAtTime(safePeak * 0.85, startTime + Math.max(1.5, duration - 1.5));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    lp.connect(env);
    env.connect(out);

    for (let i = 0; i < midiPair.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(midiPair[i]), startTime);
      osc.detune.value = i === 0 ? -3 : 3;
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 0.6 : 0.4;
      osc.connect(g);
      g.connect(lp);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.05);
    }
  }
}
