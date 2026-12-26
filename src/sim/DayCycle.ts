// One clock for the sky. The simulation reads it for how far a soldier can see,
// the renderer for the sun and the sound engine for birds and crickets.
// Pure functions of the tick, so saves, replays and pauses need no extra state.

export type DaylightMode = 'cycle' | 'day' | 'golden' | 'night';

/** A full day lasts this long at normal speed. Night is kept short on purpose. */
export const DAY_LENGTH_SECONDS = 750;
const DAYTIME_SHARE = 0.72; // share of the cycle spent between dawn and dusk
const DAWN = 5.5;
const DUSK = 19.5;
const FIRST_HOUR = 8.5;
const TICKS_PER_SECOND = 20;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function phaseOfHour(hour: number): number {
  const h = (hour - DAWN + 24) % 24;
  const day = DUSK - DAWN;
  return h <= day
    ? (h / day) * DAYTIME_SHARE
    : DAYTIME_SHARE + ((h - day) / (24 - day)) * (1 - DAYTIME_SHARE);
}

/** Hour on the clock (0..24). Daylight passes slowly and darkness quickly. */
export function hourAt(tick: number, mode: DaylightMode = 'cycle'): number {
  if (mode === 'day') return 11;
  if (mode === 'golden') return 18.1;
  if (mode === 'night') return 0.5;
  const p = (phaseOfHour(FIRST_HOUR) + tick / TICKS_PER_SECOND / DAY_LENGTH_SECONDS) % 1;
  const day = DUSK - DAWN;
  const h = p < DAYTIME_SHARE
    ? (p / DAYTIME_SHARE) * day
    : day + ((p - DAYTIME_SHARE) / (1 - DAYTIME_SHARE)) * (24 - day);
  return (DAWN + h) % 24;
}

/** 0 in daylight, 1 in the dead of night, with a soft dusk and dawn. */
export function nightAt(hour: number): number {
  return hour > 12 ? smooth(18.7, 21.2, hour) : 1 - smooth(4.4, 6.6, hour);
}

/** 0 at the horizon, 1 at noon. The moon rides a similar low arc at night. */
export function sunHeightAt(hour: number): number {
  if (hour > DAWN && hour < DUSK) return Math.sin(((hour - DAWN) / (DUSK - DAWN)) * Math.PI);
  const h = (hour - DUSK + 24) % 24;
  return 0.62 * Math.sin((h / (24 - (DUSK - DAWN))) * Math.PI);
}

/** Darkness costs a scout about a quarter of his sight. Buildings keep torches lit. */
export function sightAtNight(los: number, night: number): number {
  return Math.max(3, los * (1 - 0.27 * clamp01(night)));
}

export function clockLabel(hour: number): string {
  if (hour < 4.6 || hour >= 21) return 'Night';
  if (hour < 7) return 'Dawn';
  if (hour < 11) return 'Morning';
  if (hour < 14) return 'Midday';
  if (hour < 17.4) return 'Afternoon';
  return 'Dusk';
}

export interface Weather {
  /** 0 dry .. 1 downpour */
  rain: number;
  /** Rainwater still lying on the ground after a shower */
  wet: number;
  /** 0 clear .. 1 overcast */
  cloud: number;
  /** 0 still .. 1 gale */
  wind: number;
  /** Low mist in the early morning and after rain */
  mist: number;
}

const FRONT_SECONDS = 160;
function roll(seed: number, n: number): number {
  let h = Math.imul(n ^ 0x5f356495, 0x1f123bb5) ^ seed;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const showery = (seed: number, front: number) =>
  // Every match opens dry, and no two showers run together.
  front >= 2 && roll(seed, front) < 0.3 && roll(seed, front - 1) >= 0.3;

/** Weather fronts roll in from the match seed. The same match sees the same sky. */
export function weatherAt(seed: number, tick: number): Weather {
  const t = tick / TICKS_PER_SECOND / FRONT_SECONDS;
  const front = Math.floor(t);
  const f = t - front;
  let rain = 0;
  let wet = 0;
  let cloud = 0.14 + 0.3 * (roll(seed, front + 500) * (1 - f) + roll(seed, front + 501) * f);
  if (showery(seed, front)) {
    const strength = 0.55 + 0.45 * roll(seed, front + 90);
    rain = strength * smooth(0.12, 0.3, f) * (1 - smooth(0.78, 0.95, f));
    wet = Math.max(rain, smooth(0.14, 0.42, f));
    cloud = Math.max(cloud, smooth(0, 0.2, f) * (1 - 0.6 * smooth(0.9, 1, f)));
  } else if (showery(seed, front - 1)) {
    wet = 1 - smooth(0.02, 0.6, f);
    cloud = Math.max(cloud, 0.4 * (1 - smooth(0, 0.35, f)));
  } else if (showery(seed, front + 1)) {
    cloud = Math.max(cloud, 0.45 * smooth(0.7, 1, f));
  }
  const hour = hourAt(tick);
  const morning = smooth(4.2, 5.6, hour) * (1 - smooth(7.2, 9.4, hour));
  return {
    rain,
    wet,
    cloud,
    wind: clamp01(0.3 + 0.25 * Math.sin(t * 5.1 + seed) + 0.55 * rain),
    mist: clamp01(Math.max(morning * (0.5 + 0.5 * roll(seed, front + 7)), wet * (1 - rain) * 0.5)),
  };
}
