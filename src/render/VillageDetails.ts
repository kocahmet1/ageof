import type { ArchStyle, BuildingTypeId } from '../core/types';
import { flame, type Stamp } from './BattleEffects';

type Sockets = Partial<Record<BuildingTypeId, readonly [number, number][]>>;
interface UrbanLamp {
  u: number;
  v: number;
  color: number;
  scale?: number;
  always?: boolean;
}

// Coordinates are relative to each source silhouette. Keep the light in
// the openings even when changing zoom or the underlying sprite resolution.
const western: Sockets = {
  town_center: [[.486, .621], [.586, .61], [.679, .803], [.758, .352]],
  barracks: [[.313, .584], [.635, .533]],
  house: [[.347, .742], [.587, .649]],
  castle: [[.672, .798], [.752, .798]],
  market: [[.315, .549], [.798, .475]],
  stable: [[.545, .603]],
};
const eastern: Sockets = {
  town_center: [[.679, .709], [.779, .712], [.433, .56]],
  castle: [[.683, .688], [.807, .681]],
  blacksmith: [[.451, .682]],
};

// Contemporary Anatolian warm apartment windows, shopfronts, glowing red Eczane signs,
// AVM glass atrium, mosque şerefe uplights, and guard tower searchlights.
const turkish: Partial<Record<BuildingTypeId, readonly UrbanLamp[]>> = {
  town_center: [
    { u: 0.42, v: 0.34, color: 0xd8ecff, scale: 0.9 },
    { u: 0.56, v: 0.38, color: 0xffe4a0, scale: 1.25 },
    { u: 0.54, v: 0.51, color: 0xffd27a, scale: 1.35, always: true }, // Main glass canopy entrance
    { u: 0.67, v: 0.48, color: 0xd8ecff, scale: 0.95 },
    { u: 0.82, v: 0.47, color: 0xffd076, scale: 0.9 },
    { u: 0.18, v: 0.50, color: 0xffb84d, scale: 0.85 }, // Civic plaza streetlamp
    { u: 0.57, v: 0.77, color: 0xffb84d, scale: 0.85 }, // Front plaza streetlamp
  ],
  mustakil_ev: [
    { u: 0.49, v: 0.53, color: 0xffc864, scale: 0.95 },
    { u: 0.30, v: 0.51, color: 0xffbe55, scale: 0.85 },
    { u: 0.70, v: 0.49, color: 0xffd175, scale: 0.85 },
  ],
  apartman_eski: [
    { u: 0.28, v: 0.45, color: 0xffcb66, scale: 0.78 },
    { u: 0.40, v: 0.53, color: 0xffd584, scale: 0.82 },
    { u: 0.62, v: 0.47, color: 0xb7dcff, scale: 0.75 }, // TV blue glow in living room
    { u: 0.74, v: 0.43, color: 0xffc760, scale: 0.78 },
    { u: 0.36, v: 0.67, color: 0xffd072, scale: 0.8 },
    { u: 0.60, v: 0.62, color: 0xffcb6a, scale: 0.82 },
    { u: 0.41, v: 0.80, color: 0xffe199, scale: 1.15, always: true }, // Corner bakkal shop window
    { u: 0.60, v: 0.78, color: 0xffbe52, scale: 1.1, always: true }, // Awning shop display
  ],
  apartman_orta: [
    { u: 0.30, v: 0.38, color: 0xffcc6a, scale: 0.72 },
    { u: 0.42, v: 0.45, color: 0xffd785, scale: 0.75 },
    { u: 0.66, v: 0.40, color: 0xb4daff, scale: 0.72 },
    { u: 0.32, v: 0.52, color: 0xffc55e, scale: 0.72 },
    { u: 0.58, v: 0.56, color: 0xffd37d, scale: 0.75 },
    { u: 0.74, v: 0.51, color: 0xffc966, scale: 0.72 },
    { u: 0.34, v: 0.64, color: 0xffe09c, scale: 0.75 },
    { u: 0.66, v: 0.66, color: 0xffcb66, scale: 0.75 },
    { u: 0.43, v: 0.79, color: 0xffcf72, scale: 1.15, always: true }, // Bakery storefront
    { u: 0.58, v: 0.79, color: 0xffe39c, scale: 1.15, always: true }, // Corner shop
    { u: 0.77, v: 0.71, color: 0xff3b3b, scale: 1.0, always: true },  // Iconic red Eczane sign!
  ],
  apartman_modern: [
    { u: 0.31, v: 0.26, color: 0xffd685, scale: 0.68 },
    { u: 0.68, v: 0.29, color: 0xbfe0ff, scale: 0.68 },
    { u: 0.36, v: 0.36, color: 0xffcb68, scale: 0.7 },
    { u: 0.62, v: 0.39, color: 0xffd88a, scale: 0.7 },
    { u: 0.29, v: 0.46, color: 0xb6dbff, scale: 0.68 },
    { u: 0.71, v: 0.49, color: 0xffcc68, scale: 0.7 },
    { u: 0.38, v: 0.57, color: 0xffd584, scale: 0.72 },
    { u: 0.63, v: 0.60, color: 0xffc85e, scale: 0.7 },
    { u: 0.32, v: 0.68, color: 0xffe09a, scale: 0.7 },
    { u: 0.70, v: 0.70, color: 0xffcf70, scale: 0.72 },
    { u: 0.36, v: 0.84, color: 0xffe7aa, scale: 1.15, always: true }, // Modern glass lobby
    { u: 0.64, v: 0.84, color: 0xffe29e, scale: 0.95, always: true },
  ],
  esnaf_dukkani: [
    { u: 0.31, v: 0.64, color: 0xffcd68, scale: 1.18, always: true }, // Fırın bread window
    { u: 0.42, v: 0.69, color: 0xffdc8c, scale: 1.15, always: true },
    { u: 0.68, v: 0.63, color: 0xffb94c, scale: 1.15, always: true }, // Çay ocağı glow
    { u: 0.77, v: 0.59, color: 0xffca64, scale: 0.95, always: true },
  ],
  is_merkezi: [
    { u: 0.34, v: 0.41, color: 0xcbe6ff, scale: 0.9 },
    { u: 0.65, v: 0.42, color: 0xffe099, scale: 0.9 },
    { u: 0.38, v: 0.56, color: 0xd4ebff, scale: 0.95 },
    { u: 0.62, v: 0.57, color: 0xcce4ff, scale: 0.95 },
    { u: 0.50, v: 0.74, color: 0xfff0c2, scale: 1.3, always: true }, // Bright lobby arcade
  ],
  avm: [
    { u: 0.50, v: 0.52, color: 0xffdc8a, scale: 1.55, always: true }, // Curved glass atrium
    { u: 0.42, v: 0.58, color: 0xffcb66, scale: 1.25, always: true },
    { u: 0.58, v: 0.58, color: 0xffcb66, scale: 1.25, always: true },
    { u: 0.50, v: 0.68, color: 0xfff0c2, scale: 1.45, always: true }, // Main plaza entrance
    { u: 0.24, v: 0.58, color: 0xffb84d, scale: 0.95 },
    { u: 0.76, v: 0.58, color: 0xffb84d, scale: 0.95 },
  ],
  mahalle_camii: [
    { u: 0.48, v: 0.53, color: 0xffe4a0, scale: 1.0 },
    { u: 0.57, v: 0.58, color: 0xffd578, scale: 1.0 },
    { u: 0.66, v: 0.62, color: 0xffd06e, scale: 0.95 },
    { u: 0.70, v: 0.28, color: 0xfff2c6, scale: 0.85, always: true }, // Minaret şerefe ring light
  ],
  cay_bahcesi: [
    { u: 0.45, v: 0.56, color: 0xffc966, scale: 1.05 }, // Tea kiosk lantern
    { u: 0.58, v: 0.66, color: 0xffb94c, scale: 0.9 },
  ],
  sanayi_atolyesi: [
    { u: 0.42, v: 0.63, color: 0xffe4a3, scale: 1.2 }, // Open garage bay workshop light
    { u: 0.60, v: 0.60, color: 0xcbe8ff, scale: 0.95 },
  ],
  karakol: [
    { u: 0.44, v: 0.52, color: 0xffe5a6, scale: 0.9 },
    { u: 0.58, v: 0.52, color: 0xd9ecff, scale: 0.9 },
    { u: 0.48, v: 0.72, color: 0xffd072, scale: 1.05, always: true }, // Gate sentry booth
  ],
  nobet_kulesi: [
    { u: 0.50, v: 0.30, color: 0xfff8dc, scale: 1.35, always: true }, // Guard tower searchlight!
  ],
  hukumet_konagi: [
    { u: 0.36, v: 0.44, color: 0xffe29c, scale: 0.95 },
    { u: 0.50, v: 0.48, color: 0xffd578, scale: 1.25, always: true }, // Grand portico columns
    { u: 0.65, v: 0.45, color: 0xffe29c, scale: 0.95 },
    { u: 0.78, v: 0.54, color: 0xffcf6a, scale: 0.85 },
  ],
  ilkokul: [
    { u: 0.30, v: 0.54, color: 0xffe096, scale: 0.85 },
    { u: 0.46, v: 0.62, color: 0xffd170, scale: 1.05, always: true }, // School entrance
    { u: 0.62, v: 0.68, color: 0xffe096, scale: 0.85 },
  ],
  pazar_yeri: [
    { u: 0.34, v: 0.52, color: 0xffd676, scale: 1.15, always: true },
    { u: 0.52, v: 0.58, color: 0xffe299, scale: 1.25, always: true },
    { u: 0.66, v: 0.48, color: 0xffcb66, scale: 1.1, always: true },
  ],
  tren_istasyonu: [
    { u: 0.48, v: 0.62, color: 0xffe298, scale: 1.1, always: true },
    { u: 0.66, v: 0.56, color: 0xffcc68, scale: 0.9 },
  ],
  saat_kulesi: [
    { u: 0.50, v: 0.28, color: 0xfff4c6, scale: 1.05, always: true }, // Illuminated clock face
  ],
  konak_ev: [
    { u: 0.38, v: 0.50, color: 0xffcb64, scale: 0.85 },
    { u: 0.62, v: 0.54, color: 0xffd57a, scale: 0.85 },
  ],
  apartman_carsi: [
    { u: 0.32, v: 0.38, color: 0xffd172, scale: 0.75 },
    { u: 0.66, v: 0.42, color: 0xb7dcff, scale: 0.72 },
    { u: 0.42, v: 0.56, color: 0xffcc68, scale: 0.78 },
    { u: 0.40, v: 0.80, color: 0xffe29a, scale: 1.15, always: true },
    { u: 0.62, v: 0.78, color: 0xffca64, scale: 1.15, always: true },
  ],
};

export function hearths(
  draw: Stamp,
  type: BuildingTypeId,
  arch: ArchStyle,
  x: number,
  top: number,
  w: number,
  h: number,
  time: number,
  id: number,
  night = 0
) {
  if (arch === 'anatolia_modern') {
    const lamps = turkish[type];
    if (!lamps) return;
    const duskBoost = Math.max(0, Math.min(1, (night - 0.04) / 0.36));
    const k = Math.min(1.28, h / 165);
    for (let idx = 0; idx < lamps.length; idx++) {
      const lamp = lamps[idx];
      // Some residential windows stay unlit in a realistic varied pattern per building
      if (!lamp.always) {
        const litHash = Math.sin(id * 127.1 + idx * 311.7) * 43758.5453;
        const frac = litHash - Math.floor(litHash);
        if (frac < 0.24) continue;
      }
      const visibility = lamp.always ? 0.28 + 0.72 * duskBoost : duskBoost;
      if (visibility < 0.04) continue;
      const isTv = lamp.color === 0xb7dcff || lamp.color === 0xb4daff || lamp.color === 0xbfe0ff || lamp.color === 0xb6dbff;
      const pulse = isTv
        ? 0.82 + 0.18 * Math.sin(time * 9.5 + idx * 5 + id)
        : 0.94 + 0.06 * Math.sin(time * 3.1 + idx * 7 + id);
      const px = x + (lamp.u - 0.5) * w;
      const py = top + lamp.v * h;
      const sc = (lamp.scale ?? 0.9) * k;
      draw('light', 80, px, py, 24 * sc, 26 * sc, 0.54 * visibility * pulse, lamp.color);
      draw('light', 81, px, py, 8 * sc, 11 * sc, 0.92 * visibility * pulse, lamp.color);
    }
    return;
  }

  const east = arch === 'middle_east';
  const lamps = (east ? eastern : western)[type];
  if (lamps) for (const [u, v] of lamps) {
    const px = x + (u - .5) * w, py = top + v * h;
    const a = .8 + .12 * Math.sin(time * 12 + u * 43 + id) + .06 * Math.sin(time * 18 + id);
    const k = Math.min(1.17, h / 156);
    draw('light', 80, px, py, 28 * k, 33 * k, .58 * a, 0xff8c22);
    draw('light', 81, px, py, 8 * k, 14 * k, a, 0xffcd69);
  }
  if (type === 'blacksmith') {
    const px = x + w * (east ? .104 : .108), py = top + h * (east ? .334 : .639);
    const t = time * 1.24 + id;
    flame(draw, px, py, 12, t, .92);
    draw('light', 80, px, py - 3, 44, 37, .48 + .16 * Math.sin(t * 11), 0xff7e13);
    for (let i = 0; i < 4; i++) {
      const u = (time * .84 + i / 4) % 1;
      draw('light', 81, px + Math.sin(i * 4 + u * 6) * 4, py - 6 - 26 * u, 4, 6, (1 - u) * .84, 0xffad3e);
    }
  }
}

// Ripple the fabric in short strips. Both edges travel with the same fold
// while the free end lags the mast. Tint the lee of each fold separately.
export type Cloth = (points: number[], color: number, alpha?: number) => void;

/** Rippling red Turkish flag (Ay-Yıldız) for Belediye, Karakol, and Nöbet Kulesi. */
export function turkishFlag(
  poly: Cloth,
  type: BuildingTypeId,
  w: number,
  h: number,
  top: number,
  size: number,
  time: number,
  id: number
) {
  let u = 0.5, v = 0.14;
  if (type === 'town_center') { u = 0.56; v = 0.36; }
  else if (type === 'karakol') { u = 0.48; v = 0.14; }
  else if (type === 'nobet_kulesi') { u = 0.56; v = 0.12; }

  const x = (u - 0.5) * w;
  const y = top + v * h;
  const hoist = size >= 4 ? 14 : size >= 3 ? 12 : 9.5;
  const length = hoist * 1.56;
  const head = y - hoist * 2.15;

  // Metallic silver/white flagpole with brass finial
  poly([x - 1.0, y, x - 1.0, head - 2, x + 1.0, head - 2, x + 1.0, y], 0x7a8088);
  poly([x - 0.6, y, x - 0.6, head - 2, x + 0.1, head - 2, x + 0.1, y], 0xe2e6ec);
  poly([x - 1.7, head - 1.4, x, head - 4.8, x + 1.7, head - 1.4, x, head + 0.4], 0xf2c95c);

  const phase = time * 4.1 + id * 1.7;
  const fold = (k: number) => Math.sin(phase - 6.5 * k) + 0.3 * Math.sin(phase * 1.7 - 12 * k);
  const pt = (k: number, z: number): [number, number] => {
    const wave = fold(k);
    return [
      x + 0.6 + length * k * (0.95 + 0.04 * wave),
      head + hoist * (z + 0.08 * k + 0.14 * wave * k),
    ];
  };

  const redBase = 0xe30a17;
  const shade = (v: number) =>
    [16, 8, 0].reduce(
      (c, n) => c | (Math.round(Math.min(255, ((redBase >> n) & 255) * v + Math.max(0, v - 1) * 70)) << n),
      0
    );

  const n = 12;
  for (let j = 0; j < n; j++) {
    const a = j / n;
    const b = (j + 1) / n;
    const col = shade(0.92 + 0.22 * fold((a + b) * 0.5 + 0.18));
    poly([...pt(a, 0), ...pt(b, 0), ...pt(b, 1), ...pt(a, 1)], col);
  }

  // Crisp white crescent (Hilal) approximated via outer + inner red bite polygons
  const ring = (cx: number, cy: number, rx: number, ry: number, col: number) => {
    const pts: number[] = [];
    for (let s = 0; s < 10; s++) {
      const ang = (s / 10) * Math.PI * 2;
      const [px, py] = pt(cx + Math.cos(ang) * rx, cy + Math.sin(ang) * ry);
      pts.push(px, py);
    }
    poly(pts, col);
  };
  ring(0.36, 0.5, 0.12, 0.23, 0xffffff);
  ring(0.405, 0.5, 0.095, 0.18, shade(0.96 + 0.16 * fold(0.42)));
  // White star (Yıldız)
  ring(0.56, 0.5, 0.052, 0.10, 0xffffff);

  return { x, head };
}

export function standard(
  poly: Cloth,
  type: BuildingTypeId,
  east: boolean,
  w: number,
  h: number,
  top: number,
  size: number,
  team: number,
  time: number,
  id: number
) {
  let u = .48, v = .13;
  if (type === 'town_center') { u = east ? .65 : .756; v = east ? .137 : .096; }
  if (type === 'barracks') { u = .448; v = .09; }
  if (type === 'stable' || type === 'house' || type === 'lumber_camp') { u = .43; v = .18; }
  if (type === 'castle') { u = east ? .51 : .493; v = .095; }
  if (type === 'blacksmith') { u = east ? .342 : .407; v = east ? .25 : .195; }
  const x = (u - .5) * w, y = top + v * h;
  const small = size < 3;
  const hoist = small ? 9 : size === 3 ? 12 : 15;
  const length = hoist * 1.89;
  const head = y - hoist * 1.91;
  poly([x - 1.12, y, x - 1.12, head - 3, x + 1.13, head - 3, x + 1.13, y], 0x4d2f16);
  poly([x - .85, y, x - .85, head - 3, x - .02, head - 3, x - .02, y], 0xd8bd86);
  poly([x - 2, head - 1.5, x, head - 6, x + 2, head - 1.5, x, head + .1], 0xf7c651);
  const phase = time * 4.28 + id * 1.63;
  const fold = (k: number) => Math.sin(phase - 7 * k) + .33 * Math.sin(phase * 1.72 - 13 * k);
  function point(k: number, z: number) {
    const wave = fold(k);
    return [x + .5 + length * k * (.945 + .044 * wave), head + hoist * (z + .099 * k + .16 * wave * k + .078 * Math.sin(k * 3))];
  }
  const tint = (v: number) => [16, 8, 0].reduce((c, n) => c | (Math.round(Math.min(255, ((team >> n) & 255) * v + Math.max(0, v - 1) * 92)) << n), 0);
  const n = 13;
  for (let j = 0; j < n; j++) {
    const a = j / n, b = (j + 1) / n;
    const notch = (v: number) => Math.max(0, (v - .693) * 1.625);
    const color = tint(.91 + .24 * fold((a + b) / 2 + .204));
    const strip = (y0: number, y1: number, y2: number, y3: number, col: number) =>
      poly([...point(a, y0), ...point(b, y1), ...point(b, y2), ...point(a, y3)], col);
    const cutA = notch(a), cutB = notch(b);
    if (!cutB) strip(0, 0, 1, 1, color);
    else {
      strip(0, 0, .5 - cutB, .5 - cutA, color);
      strip(.5 + cutA, .5 + cutB, 1, 1, color);
    }
    strip(0, 0, .061, .061, 0xf5d590);
    strip(.938, .938, 1, 1, 0xd7ac61);
  }
  poly([...point(.19, .51), ...point(.31, .143), ...point(.43, .51), ...point(.31, .856)], 0xffe1a0);
  poly([...point(.26, .515), ...point(.31, .337), ...point(.36, .515), ...point(.31, .697)], team);
  return { x, head };
}
