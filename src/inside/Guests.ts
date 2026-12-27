// People attached to café tables and market stalls. These are scenery, and
// never enter the unit list used for orders, hits or conversation targets.
import { person } from './Folk';
import { Actor } from './Live';
import type { V3 } from './math';
import type { Wardrobe } from './People';

export type Guest = [x: number, y: number, yaw: number, kind: string, seated: boolean];

export function guest(wardrobe: Wardrobe, id: string, seed: number, place: Guest, seat: number): Actor {
  const [x, y, yaw, kind, seated] = place;
  const age = kind === 'amca' || kind === 'teyze' ? 61 + seed % 13 : 26 + seed % 26;
  const who = person(id, kind === 'teyze', age, seated ? 'citizen' : 'seller');
  const a = new Actor(who, wardrobe, false);
  a.x = x; a.y = y; a.yaw = yaw;
  if (seated) a.set('sit', { seat, table: .73, edge: .32 });
  else a.set('talkStand');
  a.snap();
  return a;
}

export function animateGuest(a: Actor, distance: number, eye: V3, time: number, dt: number): void {
  if (distance < 2.6) {
    a.gaze = eye; a.gazeUntil = time + .4;
  }
  if ((time + a.who.seed) % 11 < 2) a.talkUntil = time + .25;
  a.act(time, dt);
}
