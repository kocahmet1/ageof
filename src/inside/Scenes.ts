// Who is in a place at a given moment, and what they are at. Nothing runs while nobody looks: the answer is worked
// out from the time alone, so a place goes on living between two visits and is never found twice in the same state.
import type { PlaceKind } from '../town/Places';
import type { PlaceData, Stand } from './Place';
import { familyOf, passerBy, person, pick, type Person } from './Folk';
import { stay } from './Clock';
import { clamp, dice, smooth } from './math';

export type Act =
  | 'okey' | 'kart' | 'tavla' | 'tea' | 'coffee' | 'paper' | 'phone' | 'laptop' | 'eat' | 'cake' | 'sit' | 'lean' | 'sofa' | 'write' | 'laugh' | 'read'
  | 'stand' | 'talk' | 'watchTV' | 'browse' | 'counter' | 'knead' | 'cook' | 'wash' | 'prep' | 'dust' | 'oven' | 'seller' | 'queue' | 'pay' | 'look' | 'warm'
  | 'sleep' | 'floorPlay' | 'lieTV' | 'waiter' | 'play' | 'cheer' | 'stroll';
export interface Doing {
  who: Person;
  /** Seat or standing place. */
  spot: string;
  act: Act;
  since: number;
  /** People who belong together talk to each other. */
  group?: string;
  /** Mood of the talk, for what is said. */
  topic?: string;
  bags?: boolean;
  team?: number;
}
export interface Moment2 {
  d: PlaceData; kind: PlaceKind; key: string; seed: number;
  /** Seconds the town has lived, and the hour at any second. */
  t: number;
  hour: (t: number) => number;
  /** Family that lives here (homes), and whether the worker himself has a family on the pitch. */
  family?: string;
  /** Seats taken by those the player directs. */
  taken: ReadonlySet<string>;
}

const bell = (h: number, a: number, b: number, c: number, d: number) => smooth(a, b, h) * (1 - smooth(c, d, h));
/** How full a place is, 0..1, by the hour. */
export function crowd(kind: PlaceKind, h: number): number {
  switch (kind) {
    case 'kahve': return clamp(0.6 * bell(h, 6, 8, 23, 24) + 0.16 * bell(h, 9.5, 12, 23, 24) + 0.24 * bell(h, 16, 19.5, 22, 23.5));
    case 'kafe': return clamp(0.55 * bell(h, 7.4, 9, 22, 23.6) + 0.35 * bell(h, 12, 15, 21, 23));
    case 'bakkal': return clamp(0.75 * bell(h, 6.5, 7.5, 9, 11) + 0.6 * bell(h, 8, 11, 21, 23) + 0.35 * bell(h, 16, 18, 19.5, 21));
    case 'firin': return clamp(0.95 * bell(h, 5.5, 6.8, 9, 11) + 0.5 * bell(h, 8, 11, 19, 21) + 0.5 * bell(h, 16, 17.5, 19.2, 20.5));
    case 'manav': return clamp(0.65 * bell(h, 7.5, 9.5, 18.5, 20.5) + 0.3 * bell(h, 15.5, 17, 18.5, 20));
    case 'pazar': return clamp(0.95 * bell(h, 7, 9, 16.5, 19));
    case 'bahce': return clamp(0.55 * bell(h, 8, 10, 23, 24) + 0.4 * bell(h, 15, 18, 22, 23.5));
    case 'saha': return clamp(0.98 * bell(h, 7, 8.6, 21, 22.8));
    case 'halisaha': return clamp(0.98 * bell(h, 7.2, 8.8, 22.8, 24));
    default: return 1;
  }
}
/** Is anybody serving? */
export const open = (kind: PlaceKind, h: number): boolean => kind === 'kahve' || kind === 'bahce' ? h > 6.5 || h < 0.8 : kind === 'pazar' ? h > 6.8 && h < 19.3 : kind === 'firin' ? h > 5 && h < 21 : h > 7 && h < 23.2;

const str = (s: string): number => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 99991; return h; };

export function doings(m: Moment2): Doing[] {
  const { d, kind, t } = m, out: Doing[] = [], K = str(m.key), S = m.seed % 9973, used = new Set<string>(m.taken);
  const put = (x: Doing) => { if (used.has(x.spot)) return false; used.add(x.spot); out.push(x); return true; };
  /** A few regulars out of the circle that keeps this table. */
  const circle = (pool: string, size: number, n: number, count: number, who: Parameters<typeof passerBy>[2]): Person[] => {
    const a = Math.floor(dice(K, S, n, str(pool), 1) * size), step = pick([1, 3, 5, 7], K, n, str(pool), 2);
    return Array.from({ length: count }, (_, i) => passerBy(`${m.key}/${pool}`, (a + i * step) % size, who));
  };
  const live = (a: number, full: number, ...key: number[]) => stay(t, a, full, K, S, ...key);
  const staff = (key: string, female: boolean, age: number, role: Person['role'], spot: string, act: Act) => { const shift = m.hour(t) < 15 ? 0 : 1; put({ who: person(`${m.key}/${key}${shift}`, female, age + shift * 9, role), spot, act, since: 0 }); };
  /** People drop in and go home as the hours pass; each has his own idea of when it is time. */
  const full = crowd(kind, m.hour(t));

  if (kind === 'kahve' || kind === 'bahce') {
    const garden = kind === 'bahce';
    if (open(kind, m.hour(t))) { staff('garson', false, garden ? 24 : 33, 'waiter', 'garson', 'waiter'); staff('ocak', false, 55, 'keeper', 'ocak', garden ? 'counter' : 'cook'); }
    d.tables.forEach((tb, i) => {
      const game = tb.kind === 'okey' || tb.kind === 'kagit', sp = live(game ? 400 : 250, game ? 0.82 : 0.76, i);
      if (!sp || dice(K, S, i, sp.n, 3) > full * (game ? 1.2 : 1.05)) return;
      const q = (a: number) => dice(K, S, i, sp.n, a), seats = tb.seats, g = `t${i}/${sp.n}`;
      if (game) {
        const what: Act = tb.kind === 'kagit' ? pick(['kart', 'kart', 'tavla'], K, sp.n, i) : pick(['okey', 'okey', 'okey', 'tavla', 'kart'], K, sp.n, i), need = what === 'tavla' ? 2 : what === 'okey' && q(4) > 0.8 ? 3 : 4;
        const who = circle(`t${i}`, 11, sp.n, 5, garden ? 'elders' : 'men').map((p, k) => (p.female ? passerBy(`${m.key}/x${i}/${k}`, p.seed % 7, 'men') : p));
        const order = what === 'tavla' ? [0, 2, 1] : [0, 1, 2, 3], from = Math.floor(q(5) * 4);
        for (let k = 0; k < need; k++) put({ who: who[k], spot: seats[(order[k] + from) % seats.length], act: what, since: sp.start, group: g, topic: 'oyun' });
        if (what === 'tavla' && q(6) > 0.35) put({ who: who[3], spot: seats[(1 + from) % seats.length], act: 'look', since: sp.start, group: g, topic: 'oyun' });
        return;
      }
      const fam = garden && q(7) > 0.55 && seats.length > 2, count = Math.min(seats.length, fam ? 2 + Math.floor(q(8) * 2.4) : pick([1, 2, 2, 3, 3, 2], K, sp.n, i, 9));
      const who = fam ? [passerBy(`${m.key}/f${i}`, sp.n % 6, 'mixed'), passerBy(`${m.key}/g${i}`, sp.n % 7, 'mixed'), passerBy(`${m.key}/k${i}`, sp.n % 5, 'kids'), passerBy(`${m.key}/k${i}`, (sp.n + 2) % 5, 'kids')] : circle(`c${i}`, 12, sp.n, count, garden ? 'mixed' : 'men');
      const from = Math.floor(q(10) * seats.length), dir = seats.length === 4 && count === 2 && q(11) > 0.5 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const block = Math.floor((t - sp.start) / 48 + dice(k, i)), r = dice(K, sp.n, i, k, block);
        const act: Act = who[k].age < 13 ? (r > 0.5 ? 'eat' : 'sit') : count === 1 ? (r < 0.45 ? 'paper' : r < 0.72 ? 'tea' : r < 0.88 ? 'phone' : 'sit') : garden && m.hour(sp.start) < 11.5 && r < 0.6 ? 'eat' : r < 0.6 ? 'tea' : r < 0.78 ? 'lean' : r < 0.9 ? 'sit' : 'phone';
        put({ who: who[k], spot: seats[(from + k * dir) % seats.length], act, since: sp.start, group: count > 1 ? g : undefined, topic: fam ? 'aile' : 'sohbet' });
      }
    });
    d.seats.filter((s) => s.style === 'bench').forEach((s, i) => {
      const sp = live(310, 0.6, 40 + i);
      if (!sp || dice(K, sp.n, i, 41) > full * 0.75) return;
      const r = dice(K, sp.n, i, Math.floor((t - sp.start) / 70), 42);
      put({ who: passerBy(`${m.key}/b${i}`, sp.n % 9, garden ? 'elders' : 'men'), spot: s.id, act: r < 0.4 ? (garden ? 'sit' : 'sofa') : r < 0.65 ? 'paper' : r < 0.85 ? 'phone' : 'sit', since: sp.start });
    });
    for (const [i, id] of (garden ? ['salon', 'agac'] : ['televizyon', 'soba', 'pencere', 'bar']).entries()) {
      const sp = live(230, 0.32, 60 + i);
      if (sp && dice(K, sp.n, i, 61) < full * 0.9) put({ who: passerBy(`${m.key}/s${i}`, sp.n % 8, garden ? 'mixed' : 'men'), spot: id, act: id === 'televizyon' ? 'watchTV' : id === 'soba' ? 'warm' : id === 'bar' ? 'talk' : 'stand', since: sp.start });
    }
    return out;
  }

  if (kind === 'kafe') {
    if (open(kind, m.hour(t))) { staff('kasa', true, 24, 'barista', 'kasa', 'counter'); staff('barista', false, 26, 'barista', 'barista', 'prep'); }
    const parties = [...d.tables.filter((q) => q.kind === 'kafe').map((q) => q.seats), d.seats.filter((s) => s.style === 'sofa').slice(0, 3).map((s) => s.id), d.seats.filter((s) => s.style === 'sofa').slice(3).map((s) => s.id)];
    parties.forEach((seats, i) => {
      const sp = live(280, 0.78, i);
      if (!sp || dice(K, S, i, sp.n, 3) > full * 1.05) return;
      const count = Math.min(seats.length, pick([1, 1, 2, 2, 3], K, sp.n, i)), who = circle(`p${i}`, 13, sp.n, count, 'young'), from = Math.floor(dice(K, sp.n, i, 5) * seats.length), low = i >= parties.length - 2;
      for (let k = 0; k < count; k++) {
        const r = dice(K, sp.n, i, k, Math.floor((t - sp.start) / 55 + dice(k, i)));
        const act: Act = low ? (r < 0.4 ? 'sofa' : r < 0.7 ? 'phone' : r < 0.85 ? 'read' : 'laugh') : count === 1 ? (dice(K, sp.n, i, 7) > 0.45 ? (r < 0.75 ? 'laptop' : 'coffee') : r < 0.4 ? 'phone' : r < 0.75 ? 'coffee' : 'read') : r < 0.42 ? 'coffee' : r < 0.62 ? 'lean' : r < 0.78 ? 'cake' : r < 0.9 ? 'phone' : 'sit';
        put({ who: who[k], spot: seats[(from + k) % seats.length], act, since: sp.start, group: count > 1 ? `p${i}/${sp.n}` : undefined, topic: 'genc' });
      }
    });
    for (let i = 0; i < 3; i++) {
      const sp = live(75, 0.45, 80 + i);
      if (!sp || dice(K, sp.n, i, 81) > full * 0.8) continue;
      const f = (t - sp.start) / (sp.end - sp.start);
      put({ who: passerBy(`${m.key}/q${i}`, sp.n % 12, 'young'), spot: f < 0.45 ? 'siparis' : (['vitrin', 'cam', 'kitaplik'] as const)[i], act: f < 0.45 ? 'pay' : 'browse', since: sp.start });
    }
    return out;
  }

  if (kind === 'bakkal' || kind === 'manav' || kind === 'firin') {
    const isOpen = open(kind, m.hour(t));
    if (isOpen) staff('kasa', false, kind === 'manav' ? 41 : 47, 'keeper', 'kasa', 'counter');
    if (kind === 'firin' && isOpen) { staff('usta', false, 39, 'keeper', 'usta', 'knead'); if (dice(K, Math.floor(t / 40), 9) > 0.45) staff('firinci', false, 28, 'keeper', 'firinci', 'oven'); }
    const shelves = d.stands.filter((s) => s.role === 'browse').map((s) => s.id), pay = d.stands.find((s) => s.role === 'counterfront')!.id, wait = d.stands.filter((s) => s.role === 'queue').map((s) => s.id);
    const lanes = kind === 'firin' ? 4 : 5;
    const come: Array<{ sp: { n: number; start: number; end: number }; i: number }> = [];
    for (let i = 0; i < lanes; i++) {
      const sp = live(kind === 'firin' ? 60 : 96, 0.66, i);
      if (sp && dice(K, S, sp.n, i, 3) < full) come.push({ sp, i });
    }
    // first come, first served
    come.sort((a, b) => a.sp.start - b.sp.start);
    for (const { sp, i } of come) {
      const who = passerBy(`${m.key}/m${i}`, sp.n % 14, i === 3 ? 'kids' : 'mixed'), f = (t - sp.start) / (sp.end - sp.start), own = shelves.filter((_, k) => k % lanes === i || (k + 2) % lanes === i);
      if (kind === 'firin') { if (!put({ who, spot: pay, act: 'pay', since: sp.start })) wait.some((w) => put({ who, spot: w, act: 'queue', since: sp.start })); continue; }
      if (f > 0.7 && put({ who, spot: pay, act: 'pay', since: sp.start, bags: true })) continue;
      const step = Math.floor(Math.min(f, 0.69) / 0.24), list = own.length ? own : shelves;
      for (let k = 0; k < list.length + 1; k++) if (put({ who, spot: list[(step + sp.n + k) % list.length], act: 'browse', since: sp.start, bags: f > 0.5 })) break;
    }
    const sp = live(170, 0.4, 30);
    if (sp && isOpen && dice(K, sp.n, 31) > 0.4 && d.stands.some((s) => s.id === 'sohbet')) put({ who: passerBy(`${m.key}/z`, sp.n % 7, 'elders'), spot: 'sohbet', act: 'talk', since: sp.start, group: 'esnaf', topic: 'esnaf' });
    if (kind === 'bakkal') { const s2 = live(120, 0.35, 33); if (s2 && isOpen && dice(K, s2.n, 34) > 0.5) put({ who: passerBy(`${m.key}/d`, s2.n % 6, 'kids'), spot: 'dondurma', act: 'browse', since: s2.start }); }
    return out;
  }

  if (kind === 'pazar') {
    const h = m.hour(t), sellers = d.stands.filter((s) => s.role === 'seller'), day = Math.floor(t / 750);
    sellers.forEach((s, i) => { if (h > 6.4 + dice(i, day) && h < 18.6 + dice(i, day, 2)) put({ who: person(`${m.key}/satici${i}`, dice(i, K) > 0.6, 30 + Math.floor(dice(i, K, 2) * 35), 'seller'), spot: s.id, act: 'seller', since: 0 }); });
    const fronts = d.stands.filter((s) => s.role === 'browse').map((s) => s.id);
    for (let i = 0; i < 13; i++) {
      const sp = live(150, 0.72, i);
      if (!sp || dice(K, S, sp.n, i, 3) > full) continue;
      const step = Math.floor((t - sp.start) / (17 + 9 * dice(sp.n, i))), who = passerBy(`${m.key}/m${i}`, sp.n % 13, i % 6 === 5 ? 'kids' : 'mixed'), at = (n: number) => Math.floor(dice(K, sp.n, i, n, 6) * fronts.length);
      for (let k = 0; k < 6; k++) if (put({ who, spot: fronts[(at(step) + k * 5) % fronts.length], act: 'browse', since: sp.start, bags: step > 1 })) break;
    }
    for (const [i, s] of d.stands.filter((q) => q.role === 'talk').entries()) { const sp = live(190, 0.5, 50 + i); if (sp && dice(K, sp.n, i, 51) < full) put({ who: passerBy(`${m.key}/o${i}`, sp.n % 9, 'mixed'), spot: s.id, act: 'talk', since: sp.start, topic: 'pazar' }); }
    return out;
  }

  if (kind === 'saha' || kind === 'halisaha') {
    const ball = kind === 'halisaha', sp = live(ball ? 520 : 420, 0.9, 1), players = d.stands.filter((s: Stand) => s.role === 'player' || s.role === 'keeper');
    if (sp && dice(K, S, sp.n, 2) < full * 1.15) {
      const young = !ball && dice(K, sp.n, 5) > 0.55, n = ball ? players.length : 3 + Math.floor(dice(K, sp.n, 4) * 3.6);
      players.slice(0, n).forEach((s, i) => {
        const p = young ? passerBy(`${m.key}/k`, (sp.n * 5 + i) % 23, 'kids') : passerBy(`${m.key}/y`, (sp.n * 7 + i) % 31, 'players');
        const team = (s as Stand & { team?: number }).team ?? i % 2, look = { ...p.look };
        if (look.outfit.endsWith('jersey')) { look.top = { color: team ? 0x2858a8 : 0xc8282e, pattern: 10, scale: 1.2, second: 0xf5f5f5 }; if (s.role === 'keeper') look.top = { color: team ? 0xe0a020 : 0x3a9a5a, pattern: 0 }; }
        put({ who: { ...p, look }, spot: s.id, act: 'play', since: sp.start, group: 'mac', topic: 'oyuncu', team });
      });
    }
    d.seats.forEach((s, i) => { const q = live(240, 0.6, 20 + i); if (q && dice(K, q.n, i, 21) < full * 0.5) put({ who: passerBy(`${m.key}/w${i}`, q.n % 8, i % 3 === 0 ? 'young' : i % 3 === 1 ? 'kids' : 'mixed'), spot: s.id, act: dice(K, q.n, i, Math.floor(t / 50)) > 0.7 ? 'phone' : 'sit', since: q.start, group: `bank${Math.floor(i / 3)}`, topic: 'mac' }); });
    d.stands.filter((s) => s.role === 'watch').forEach((s, i) => { const q = live(260, 0.5, 40 + i); if (q && dice(K, q.n, i, 41) < full * 0.7) put({ who: passerBy(`${m.key}/v${i}`, q.n % 7, 'mixed'), spot: s.id, act: 'look', since: q.start, topic: 'mac' }); });
    return out;
  }

  // ---------------------------------------------------------------- at home
  const f = familyOf(m.family ?? m.key), h = m.hour(t), day = Math.floor(t / 750), dining = d.tables.find((q) => q.kind === 'yemek')!, sofas = d.seats.filter((s) => s.style === 'sofa').map((s) => s.id), has = (id: string) => d.stands.some((s) => s.id === id) || d.seats.some((s) => s.id === id);
  const deskT = d.tables.find((q) => q.kind === 'ders'), weekend = (day + 5) % 7 >= 5, meal = (h > 7.2 && h < 8.1) || (h > 12.6 && h < 13.4) || (h > 19 && h < 20.1);
  const take = (who: Person, spots: string[], act: Act, since: number, group = 'aile') => spots.some((s) => has(s) && put({ who, spot: s, act, since, group, topic: 'ev' }));
  const block = (i: number, len: number) => { const n = Math.floor(t / len + dice(K, i)); return { n, since: (n - dice(K, i)) * len }; };
  const sofaFrom = (n: number) => sofas.map((_, i) => sofas[(i * 2 + n) % sofas.length]).concat(sofas);
  // the children first: they are quicker
  f.children.forEach((c, i) => {
    const b = block(10 + i, 95), r = dice(K, S, b.n, i, 1);
    if (h >= 21.6 || h < 7) { if (i === f.children.length - 1) take(c, ['yatak'], 'sleep', b.since); return; } // the others sleep in their own room
    if (!weekend && c.age >= 6 && h > 8.3 && h < 13.2) return; // at school
    if (h > 15.2 && h < 17.8 && dice(K, day, i, 2) > 0.68) return; // outside with friends
    if (meal && take(c, dining.seats, 'eat', b.since)) return;
    if (deskT && c.age >= 7 && r < 0.26 && h > 14 && h < 21 && take(c, deskT.seats, 'write', b.since)) return;
    if (r < 0.52 && take(c, i % 2 ? ['hali2', 'hali1'] : ['hali1', 'hali2'], 'floorPlay', b.since)) return;
    if (r < 0.72 && take(c, ['hali3'], 'lieTV', b.since)) return;
    if (!take(c, sofaFrom(i + 1), r > 0.9 ? 'phone' : 'sofa', b.since)) take(c, ['hali2', 'hali1', 'salon'], 'floorPlay', b.since);
  });
  if (h < 23.3 && h > 6.4) {
    const b = block(1, 110), r = dice(K, S, b.n, 7), w = f.wife, beforeMeal = (h > 11.4 && h <= 12.6) || (h > 17.3 && h <= 19) || (h > 6.4 && h <= 7.2);
    if (meal && take(w, dining.seats, 'eat', b.since)) { /* at the table */ }
    else if (beforeMeal) take(w, r < 0.6 ? ['ocak', 'tezgah'] : r < 0.85 ? ['tezgah', 'evye'] : ['evye', 'ocak'], r < 0.6 ? 'cook' : r < 0.85 ? 'prep' : 'wash', b.since);
    else if (h > 20.1) { if (r < 0.25) take(w, ['evye'], 'wash', b.since); else take(w, sofaFrom(b.n % 3), r < 0.6 ? 'tea' : r < 0.85 ? 'sofa' : 'phone', b.since); }
    else if (r < 0.2) take(w, ['evye'], 'wash', b.since);
    else if (r < 0.36) take(w, ['vitrin', 'salon'], 'dust', b.since);
    else if (r < 0.5) take(w, ['tezgah'], 'prep', b.since);
    else if (r < 0.62) take(w, dining.seats, 'tea', b.since);
    else take(w, sofaFrom(b.n % 3), r < 0.8 ? 'tea' : r < 0.92 ? 'phone' : 'sofa', b.since);
  }
  if (f.elder && h > 6 && h < 22.4) {
    const b = block(3, 140), r = dice(K, S, b.n, 8);
    if (!(meal && take(f.elder, dining.seats, 'eat', b.since))) { if (!(r < 0.18 && has('soba') && take(f.elder, ['soba'], 'warm', b.since))) take(f.elder, sofaFrom(0), r < 0.45 ? 'sofa' : r < 0.75 ? 'tea' : r < 0.9 ? 'paper' : 'sit', b.since); }
  }
  return out;
}
