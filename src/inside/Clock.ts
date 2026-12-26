// The hour as the people live it, and stretches of time that every visit to a place finds unchanged.
import { hourAt, DAY_LENGTH_SECONDS, type DaylightMode } from '../sim/DayCycle';
import { dice, lerp } from './math';

const wrap = (h: number) => ((h % 24) + 24) % 24;
/** With the sky held at one time of day, life still goes round, within hours that suit that sky. */
export function lifeHour(tick: number, mode: DaylightMode): number {
  if (mode === 'cycle') return hourAt(tick);
  const f = tick / 20 / DAY_LENGTH_SECONDS;
  const [a, b] = mode === 'day' ? [9, 17.5] : mode === 'golden' ? [16.5, 19.6] : [19.8, 23.6];
  return wrap(a + ((f * 14) % (b - a)));
}

export interface Span { n: number; start: number; end: number }
/**
 * Endless row of stays of uneven length with gaps between them, the same whenever one asks.
 * Returns the stay that covers t, or null in a gap.
 */
export function stay(t: number, every: number, full: number, ...key: number[]): Span | null {
  const shift = dice(73, ...key), at = (n: number) => (n + shift + 0.42 * dice(n, 71, ...key)) * every;
  let n = Math.floor(t / every - shift);
  if (t < at(n)) n--;
  const start = at(n), next = at(n + 1), end = lerp(start, next, Math.min(0.985, full + (dice(n, 72, ...key) - 0.5) * 0.3));
  return t < end ? { n: n + 64, start, end } : null; // never below zero, so it can pick from lists
}
