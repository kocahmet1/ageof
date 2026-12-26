// The people of the town, close up: names, ages, faces, clothes. A person is worked out from his key and is
// therefore the same every time one meets him.
import type { Cloth, Look } from './People';
import { dice } from './math';

export type Role = 'citizen' | 'worker' | 'waiter' | 'keeper' | 'barista' | 'player' | 'home' | 'pupil' | 'seller';
export interface Person { key: string; seed: number; female: boolean; age: number; name: string; look: Look; role: Role; /** What somebody younger calls him or her. */ call: string }

const MEN = ['Ahmet', 'Mehmet', 'Mustafa', 'Ali', 'Hüseyin', 'Hasan', 'İbrahim', 'İsmail', 'Osman', 'Yusuf', 'Murat', 'Ömer', 'Ramazan', 'Halil', 'Süleyman', 'Abdullah', 'Recep', 'Salih', 'Kemal', 'Orhan', 'Cemal', 'Bekir', 'Şükrü', 'Rıza', 'Veli', 'Hakan', 'Serkan', 'Fatih', 'Yaşar', 'Cengiz', 'Turgut', 'Nuri', 'Zeki', 'İlhan', 'Erol', 'Selim'];
const LADS = ['Emre', 'Burak', 'Can', 'Onur', 'Kaan', 'Umut', 'Barış', 'Eren', 'Berk', 'Oğuz', 'Tolga', 'Furkan', 'Enes', 'Batuhan', 'Yiğit', 'Mert'];
const WOMEN = ['Fatma', 'Ayşe', 'Emine', 'Hatice', 'Zeynep', 'Elif', 'Meryem', 'Şerife', 'Sultan', 'Hanife', 'Havva', 'Zehra', 'Hülya', 'Sevim', 'Gülsüm', 'Nurcan', 'Songül', 'Yasemin', 'Filiz', 'Aysel', 'Dilek', 'Özlem', 'Sevgi', 'Nermin', 'Leyla', 'Perihan'];
const GIRLS = ['Merve', 'Esra', 'Büşra', 'Selin', 'Ece', 'Derya', 'Gizem', 'Melis', 'İrem', 'Ceren', 'Pınar', 'Duygu'];
const BOYS = ['Yusuf', 'Eymen', 'Ömer', 'Mustafa', 'Ali', 'Kerem', 'Emir', 'Arda', 'Çınar', 'Efe', 'Tuna', 'Deniz', 'Ege', 'Atlas'];
const DAUGHTERS = ['Zeynep', 'Elif', 'Defne', 'Asya', 'Nehir', 'Azra', 'Eylül', 'Ela', 'Duru', 'Nil', 'Masal', 'Ada'];

const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) % 1000003; };
export const pick = <T>(list: readonly T[], ...key: number[]): T => list[Math.min(list.length - 1, Math.floor(dice(...key) * list.length))];

const SKIN = [0xe0b294, 0xd6a486, 0xcf9a7a, 0xc99272, 0xbd8566, 0xb27a5c];
const HAIR = [0x1c1410, 0x241812, 0x2a1c14, 0x3a2416, 0x4a2c1a, 0x5c3a20];
const EYES = [0x3a2416, 0x4a2f1c, 0x5a3a20, 0x4a4428, 0x3f5a4a, 0x46607a];
const c = (color: number, more: Partial<Cloth> = {}): Cloth => ({ color, ...more });
const SHIRTS = [0x9db4cf, 0xe6e2d6, 0xd8d2c0, 0xb8c4a8, 0xc9a79a, 0x7f93a8, 0xf0ece2, 0xa8b8c8];
const WOOL = [0x3f5d4c, 0x5f4a3c, 0x44506a, 0x7a3a34, 0x6a6458, 0x2f3a44, 0x8a6a40, 0x54603c];
const TROUSERS = [0x3a3f4a, 0x4a4640, 0x2f3440, 0x54504a, 0x5a4a3a, 0x3f4a44, 0x26282e];
const JACKETS = [0x4a4038, 0x3a3e46, 0x54504a, 0x5a4636, 0x3c4238];
const DENIM = [0x3d5578, 0x2d3f5e, 0x4a6488, 0x2a3444];
const LEATHER = [0x2a1d16, 0x3a2a20, 0x1e1a18, 0x4a3222];
const FLOWERS: Array<[number, number]> = [[0x7a4560, 0xe8c0b0], [0x3f5468, 0xe0d2b0], [0x5a6a50, 0xd8c89a], [0x6a3a34, 0xe8c890], [0x4a3a5a, 0xd8b8d0], [0x2f4a4a, 0xe0b0a0]];
const SCARVES: Array<[number, number]> = [[0xe8dcc8, 0xc04a5a], [0xf0ead8, 0x4a7a9a], [0x6a3a44, 0xe0c090], [0x33506a, 0xe8d8b0], [0xd8c8a8, 0x7a5a3a], [0x4a6a52, 0xf0e0b0]];
const PLAIN = [0xb9a08a, 0x8a6a74, 0x50606e, 0xd8ccbc, 0x6a7a6a, 0x3a3438, 0xa88a6a];
const BRIGHT = [0xd84a3a, 0x3a7ab0, 0xe0a030, 0x4a8a5a, 0x8a5aa0, 0xe07090, 0x40a0a0, 0xf0ece4];

/** Shoes stay at the door: slippers or socks. */
export const indoors = (seed: number): Cloth => { const col = pick([0xb8a894, 0x6a5a6e, 0x4a5a6a, 0x8a4a48, 0xd2ccc0, 0x5a5650], seed, 90); return { color: col, second: col, gloss: 0.02, pattern: 1 }; };

/** clothes: what he or she wears just here; the face never changes. */
export function person(key: string, female: boolean, age: number, role: Role = 'citizen', given?: string): Person {
  const s = hash(key), d = (n: number) => dice(s, n), p = <T>(l: readonly T[], n: number) => pick(l, s, n);
  const child = age < 13, old = age >= 58, young = age < 28, hot = role === 'player';
  const name = given ?? (child ? p(female ? DAUGHTERS : BOYS, 1) : p(female ? (young ? GIRLS : WOMEN) : young ? LADS : MEN, 1));
  const call = child ? name : female ? (old ? `${name} Teyze` : `${name} Hanım`) : old ? `${name} Amca` : young ? name : `${name} Abi`;
  const base = { skin: p(SKIN, 2), hairColor: p(HAIR, 3), eyes: p(EYES, 4), grey: 0 };
  const denim = c(p(DENIM, 5), { pattern: 2 }), wool = c(p(TROUSERS, 6)), trainers = c(p([0xe8e8e8, 0x30343c, 0x9a3a34, 0x3a5a8a], 7), { second: 0xf0f0f0 }), shoes = c(p(LEATHER, 8), { gloss: 0.5 });
  let look: Look;
  if (child) {
    const size = 0.78 + 0.036 * (age - 4), top = c(p(BRIGHT, 9), { pattern: p([0, 9, 12, 12, 0, 5], 10), second: p([0xf0e8d8, 0xffffff, 0x2a3a5a, 0xf4d060], 11), scale: 1.2 });
    const home = role === 'home', outfit = role === 'pupil' ? 'c_school' : hot ? 'c_jersey' : home && d(12) > 0.45 ? 'c_pyjama' : female ? p(['c_dress', 'c_dress', 'c_sweat', 'c_tee'], 13) : p(['c_tee', 'c_sweat'], 13);
    look = { ...base, body: 'child', size, headScale: Math.pow(size, -0.55), outfit, head: female ? 'hc3' : p(['hc1', 'hc2'], 14), hair: female ? p(['g_long', 'g_tails', 'g_tails'], 15) : p(['c_boy', 'c_crop', 'c_boy'], 15), brows: female ? 0.45 : 0.6, lipstick: female ? 0.12 : 0, top, top2: c(0xf4f4f4), bottom: denim, shoes: trainers, extra: c(0xf2efe8), trim: p([0xe04060, 0x3a6ab0, 0xe0a030], 16) };
    if (role === 'pupil') { look.top = c(0x2b3a66, { pattern: 1 }); look.bottom = c(0x5e6470); }
    if (hot) { look.top = c(p([0xc8282e, 0x2858a8, 0xe0a020], 17), { pattern: 10, scale: 1.12, second: 0xf5f5f5 }); look.bottom = c(0xf0f0f0); }
  } else if (female) {
    const covered = d(20) < (old ? 0.85 : young ? 0.35 : 0.55), fl = p(FLOWERS, 21), sc = p(SCARVES, 22);
    const out = role === 'barista' ? 'w_apron' : role === 'home' ? (d(23) > 0.35 ? 'w_home' : 'w_dress') : old ? 'w_dress' : covered ? p(['w_coat', 'w_dress', 'w_coat'], 24) : p(['w_blouse', 'w_blouse', 'w_dress'], 24);
    const uncovered = role === 'home' && !old; // among her own
    look = { ...base, body: 'woman', size: 0.955 + d(26) * 0.07, outfit: out, head: old ? 'hw3' : p(['hw1', 'hw2', 'hw4'], 27), hair: undefined, wear: covered && !uncovered ? [out === 'w_coat' || young ? 'w_hijab' : 'w_scarf'] : [], brows: 0.7, lipstick: old ? 0.1 : 0.2 + d(28) * 0.4, age: old ? 0.85 : age > 42 ? 0.35 : 0, top: c(fl[0], { pattern: 5, scale: 2 + d(29), second: fl[1], strength: 0.6 }), top2: c(p([0x8a7d6a, 0x5a5048, 0x6a3a3a, 0x3f4a5a], 30), { pattern: 1 }), bottom: c(p([0x333338, 0x4a3a44, 0x2c3440], 31)), shoes: c(p(LEATHER, 32)), extra: c(0x6b5a50), scarf: c(sc[0], { pattern: d(33) > 0.4 ? 5 : 0, scale: 1.8, second: sc[1], strength: 0.8 }) };
    if (out === 'w_blouse' || out === 'w_apron') { look.top = c(p([0xf0ece4, 0xc8b0b0, 0x9ab0b8, 0xe0c890, 0x6a7a8a], 34), { pattern: p([0, 0, 1, 3], 35), second: 0xffffff }); look.bottom = denim; look.shoes = trainers; look.extra = c(p([0x2f4a3a, 0x5a3a30, 0x33363c], 36)); }
    if (out === 'w_coat') { look.top = c(p([0x6d7f8c, 0x7a6a5a, 0x4a5a52, 0x5a4a5a, 0x8a7a6a], 37)); look.scarf = c(p(PLAIN, 38)); }
    if (out === 'w_home') look.bottom = c(p([0x4a3a44, 0x3a4a5a, 0x5a4030], 39), { pattern: 5, scale: 2, second: fl[1], strength: 0.6 });
    if (!look.wear!.length) look.hair = old ? 'w_bun' : p(['w_long', 'w_pony', 'w_bob', 'w_long', 'w_bun'], 40);
    if (!covered && d(41) > 0.8) look.wear!.push('w_glasses');
  } else {
    const wear: string[] = [], heavy = d(50) > (old ? 0.4 : age > 36 ? 0.55 : 0.85), k = heavy ? 'h_' : 'm_';
    const top = c(p(SHIRTS, 51), { pattern: p([3, 4, 0, 0, 3], 52), second: p([0xf4f2ec, 0x5a6a80, 0x9a4a44], 53), buttons: true, strength: 0.7 });
    let out = role === 'waiter' || role === 'keeper' || role === 'barista' ? `${k}apron` : old ? p([`${k}jacket`, `${k}vest`, `${k}jacket`, `${k}knit`], 54) : young ? p(['m_hoodie', 'm_tee', 'm_shirt', 'm_knit'], 54) : p([`${k}shirt`, `${k}knit`, `${k}jacket`, `${k}vest`, `${k}shirt`], 54);
    if (role === 'worker') out = 'm_worker';
    if (hot) out = 'm_jersey';
    if (role === 'seller' && !old) out = p([`${k}apron`, `${k}vest`, `${k}shirt`], 55);
    look = { ...base, body: 'man', size: 0.965 + d(56) * 0.075, outfit: out, head: old ? p(['hm5', 'hm6'], 57) : young ? p(['hm7', 'hm1'], 57) : p(['hm1', 'hm2', 'hm3', 'hm4'], 57), hair: old ? p(['m_bald', 'm_recede', 'm_bald', 'm_short'], 58) : young ? p(['m_short', 'm_curly', 'm_crop'], 58) : p(['m_short', 'm_recede', 'm_crop', 'm_short'], 58), wear, stubble: old ? 0.25 : young ? 0.15 + d(59) * 0.3 : 0.4 + d(59) * 0.35, brows: old ? 1.2 : 1.05, age: old ? 0.75 + d(60) * 0.25 : age > 42 ? 0.35 : 0, top, top2: c(p([0xe8e4d8, 0xd8dce0, 0xe8dcc0], 61), { buttons: true }), bottom: young && out !== 'm_jersey' ? denim : wool, shoes: young || hot ? trainers : shoes };
    if (old) { look.grey = 0.55 + d(62) * 0.4; look.hairColor = d(62) > 0.4 ? 0xb8b4ac : 0x6a6660; }
    else if (age > 42) look.grey = 0.25;
    if (out.endsWith('vest') || out.endsWith('knit')) look.top = c(p(WOOL, 63), out.endsWith('vest') && d(64) > 0.4 ? { pattern: 8, second: p([0xb59a6a, 0xd8ccb0, 0x9a5a4a], 65) } : { pattern: 1 });
    if (out.endsWith('jacket')) look.top = c(p(JACKETS, 66), { pattern: d(67) > 0.5 ? 6 : 0, scale: 0.8 });
    if (out.endsWith('apron')) { look.top = c(p([0xf0eee8, 0xe0e4e8, 0xd8dcd0], 68), { buttons: true }); look.extra = c(role === 'waiter' ? p([0x7a1f24, 0x2f4a3a, 0x26282e], 69) : p([0x2f4a3a, 0x3a5a7a, 0xe8e4da, 0x7a1f24], 69)); }
    if (out === 'm_hoodie') look.top = c(p([0x70757d, 0x3a4a5a, 0x6a3a34, 0x4a5a44, 0x2a2c30], 70));
    if (out === 'm_tee') look.top = c(p(BRIGHT, 71), { pattern: p([0, 0, 12], 72), second: 0xf0ece4 });
    if (role === 'worker') { look.top = c(p([0x4d6a8a, 0x55606a, 0x6a5a4a], 73)); look.bottom = c(0x3b4a5e, { pattern: 2 }); look.shoes = c(0x7a5534); look.extra = c(0xf0701c, { pattern: 7, second: 0xe0e83a, gloss: 0.2 }); look.cap = c(0xf2c21a, { gloss: 0.7 }); wear.push('cap_helmet'); }
    // Moustaches are still about, above all in the kıraathane.
    const m = d(74);
    if (!young) { if (m < (old ? 0.55 : 0.34)) wear.push('mo_full'); else if (m < (old ? 0.68 : 0.5)) wear.push('mo_thin'); else if (m < (old ? 0.82 : 0.6)) wear.push(old && d(75) > 0.5 ? 'be_full' : 'be_short'); } else if (m < 0.25) wear.push('be_short');
    if (old && d(76) > 0.45) { const cap = d(76) > 0.62 ? 'cap_flat' : 'cap_knit'; wear.push(cap); look.cap = c(p([0x5a5248, 0x3a3c40, 0x4a4030, 0x6a6a64], 77), cap === 'cap_flat' ? { pattern: 4, second: 0x3a352e } : { pattern: 1 }); }
    if (role === 'keeper' && d(78) > 0.75) { wear.push('cap_ball'); look.cap = c(p([0x9a2a2a, 0x2a4a7a, 0x3a3a3a], 79)); }
    if (d(80) > (old ? 0.55 : 0.88)) wear.push('m_glasses');
  }
  if (role === 'home') look.shoes = indoors(s);
  return { key, seed: s % 997, female, age, name, look, role, call };
}

/** One face from the many that come by here. */
export function passerBy(pool: string, i: number, kind: 'mixed' | 'men' | 'young' | 'kids' | 'elders' | 'players' = 'mixed'): Person {
  const key = `${pool}#${i}`, s = hash(key), d = (n: number) => dice(s, n, 5);
  if (kind === 'kids') return person(key, d(1) > 0.6, 7 + Math.floor(d(2) * 6));
  if (kind === 'players') return person(key, false, 15 + Math.floor(d(2) * 20), 'player');
  if (kind === 'young') return person(key, d(1) > 0.5, 17 + Math.floor(d(2) * 20));
  if (kind === 'men') return person(key, false, 32 + Math.floor(d(2) * 46));
  if (kind === 'elders') return person(key, d(1) > 0.6, 60 + Math.floor(d(2) * 20));
  return person(key, d(1) > 0.48, 20 + Math.floor(d(2) * 55));
}

export interface Family { wife: Person; children: Person[]; elder?: Person }
/** The people at home, always the same ones for the same worker. */
export function familyOf(seedKey: string): Family {
  const s = hash(`aile${seedKey}`), d = (n: number) => dice(s, n, 9), n = 1 + Math.floor(d(1) * 2.75), names = new Set<string>();
  const children: Person[] = [];
  for (let i = 0; i < n; i++) {
    const girl = d(10 + i) > 0.5, age = Math.max(4, Math.min(12, 11 - i * 3 - Math.floor(d(20 + i) * 2)));
    let q = 0, name: string;
    do name = pick(girl ? DAUGHTERS : BOYS, s, 30 + i, q++); while (names.has(name));
    names.add(name);
    children.push(person(`${seedKey}/c${i}`, girl, age, 'home', name));
  }
  return { wife: person(`${seedKey}/w`, true, 28 + Math.floor(d(2) * 12), 'home'), children, elder: d(3) > 0.55 ? person(`${seedKey}/e`, d(4) > 0.35, 64 + Math.floor(d(5) * 12), 'home') : undefined };
}
export const workerPerson = (unitId: number): Person => person(`isci${unitId}`, false, 30 + (hash(`y${unitId}`) % 16), 'worker');
