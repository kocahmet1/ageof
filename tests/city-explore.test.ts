import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { MatchConfig, ProjectileEntity, UnitEntity, UnitTypeId } from '../src/core/types';
import { GameEngine } from '../src/sim/GameEngine';
import { UNITS } from '../src/sim/GameData';
import type { PlaceKind } from '../src/town/Places';
import {
  CityCollider,
  CityTraffic,
  buildingCityAnchor,
  cityGroundZ,
  cityToTile,
  decodeNavBitmap,
  fillOutdoorProbe,
  findCityDoors,
  isInsideCityTiles,
  tileToCity,
} from '../src/inside/cityMath';
import { districtName } from '../src/inside/CityLive';
import { buildCombatPerson, getUnitVisualSpec, projectilePose3D } from '../src/inside/combatProfiles';
import { MOTIONS, type MotionName } from '../src/inside/Motions';
import { readRest, Skeleton } from '../src/inside/Skeleton';

const config: MatchConfig = {
  seed: 2026,
  mapType: 'arabia',
  mapSize: 'small',
  victoryMode: 'standard',
  startingResources: '10k',
  startingAge: 3,
  postImperial: true,
  preset: 'free_build',
  peaceful: true,
  maxPop: 200,
  playerCiv: 'turkiye',
  playerColor: 1,
  aiCiv: 'britons',
  aiColor: 0,
  aiDifficulty: 'standard',
  hero: false,
  tokatci: false,
};

interface Town3DHeaderStub {
  v: number;
  i: number;
  buildings: Record<string, { first: number; count: number; min: number[]; max: number[] }>;
  chunks: Array<{ id: string; first: number; count: number }>;
  libs: Record<string, { first: number; count: number }>;
  insts: Array<[string, number, number, number, number, number, string?]>;
  lamps: number[][];
  stream: Array<[number, number]>;
  nav: { x0: number; y0: number; s: number; w: number; h: number; b: string };
}

function loadTownHeader(): { header: Town3DHeaderStub; binLen: number } {
  const buf = gunzipSync(readFileSync('public/assets/inside/town3d.bin.gz'));
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const headerLen = view.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + headerLen))) as Town3DHeaderStub;
  const binOff = (4 + headerLen + 3) & ~3;
  return { header, binLen: buf.byteLength - binOff };
}

describe('3D continuous city exploration', () => {
  const { header, binLen } = loadTownHeader();
  const nav = decodeNavBitmap(header.nav);

  it('exports a valid town3d.bin.gz bundle with buildings, chunks, libs, lamps, stream, and nav bitmap', () => {
    expect(header.v).toBeGreaterThan(500_000);
    expect(header.i).toBeGreaterThan(800_000);
    expect(Object.keys(header.buildings).length).toBeGreaterThanOrEqual(55);
    expect(header.chunks.length).toBeGreaterThanOrEqual(15);
    expect(Object.keys(header.libs).length).toBeGreaterThanOrEqual(60);
    expect(header.insts.length).toBeGreaterThanOrEqual(500);
    expect(header.lamps.length).toBeGreaterThanOrEqual(25);
    expect(header.stream.length).toBeGreaterThanOrEqual(8);
    expect(nav.w).toBe(600);
    expect(nav.h).toBe(600);
    expect(nav.blocked.length).toBe(360_000);
    expect(binLen).toBeGreaterThan(5_000_000);
    // Ensure key vehicle/train models exist in library
    for (const k of ['car0', 'bus', 'tractor', 'loco', 'vagon_0']) {
      expect(header.libs[k], `missing library model ${k}`).toBeDefined();
    }
  });

  it('round-trips RTS tile <-> 3D city metre coordinates and computes stream/bridge elevations', () => {
    const origin = { x: 25, y: 25 };
    for (const [tx, ty] of [
      [25, 25],
      [93, 93],
      [110.5, 80.25],
      [161, 161],
    ]) {
      const [mx, my] = tileToCity(tx, ty, origin);
      const [rx, ry] = cityToTile(mx, my, origin);
      expect(rx).toBeCloseTo(tx, 6);
      expect(ry).toBeCloseTo(ty, 6);
    }

    expect(isInsideCityTiles(93, 93, origin)).toBe(true);
    expect(isInsideCityTiles(5, 5, origin)).toBe(false);
    expect(isInsideCityTiles(93, 93, undefined)).toBe(false);

    // Town center is flat at z=0, Atatürk Caddesi bridge is at z=0.03, stream bed dips to ~-1.25
    expect(cityGroundZ(0, 0, header.stream)).toBe(0);
    expect(cityGroundZ(103, 22, header.stream)).toBeCloseTo(0.03, 4);
    const streamMid = header.stream[Math.floor(header.stream.length / 2)];
    expect(cityGroundZ(streamMid[0], streamMid[1], header.stream)).toBeLessThan(-1.0);
  });

  it('lets the player walk across all open districts, slide along solid buildings, and reflects live building changes', () => {
    const engine = new GameEngine(config);
    const origin = engine.config.townOrigin!;
    expect(origin).toBeDefined();
    const collider = new CityCollider(nav, header.stream);

    // All major open landmarks should be unobstructed
    const openSpots: Array<[string, number, number]> = [
      ['Cumhuriyet Meydanı', 0, 8],
      ['Atatürk Caddesi', 0, 22],
      ['İstasyon Caddesi', 32, 0],
      ['Dere Köprüsü', 103, 22],
      ['Pazar Alanı', 58, 52],
      ['Çay Bahçesi', 16, 48],
      ['İlkokul Avlusu', -8, -56],
      ['Halı Saha', 15, -60],
      ['Cami Avlusu', -2, 47],
      ['Tren İstasyonu', 32, -96],
    ];
    for (const [label, mx, my] of openSpots) {
      expect(collider.isBlocked(mx, my, 0.32, engine, origin), `${label} (${mx},${my}) should be walkable`).toBe(false);
    }

    // Solid building center (Belediye / Town Center) should be blocked and snap cleanly to street
    const tc = [...engine.buildings.values()].find((b) => b.skin === 'belediye')!;
    expect(tc).toBeDefined();
    const [tcx, tcy] = buildingCityAnchor(tc, origin);
    expect(collider.isPointBlocked(tcx, tcy, engine, origin)).toBe(true);
    const [safeX, safeY] = collider.findWalkableNear(tcx, tcy, engine, origin);
    expect(collider.isBlocked(safeX, safeY, 0.32, engine, origin)).toBe(false);
    expect(Math.hypot(safeX - tcx, safeY - tcy)).toBeGreaterThan(2);

    // Walking diagonally into a building wall should slide along the wall instead of penetrating
    const [slidX, slidY] = collider.moveWithSlide(safeX, safeY, tcx - safeX, tcy - safeY, 0.34, engine, origin);
    expect(collider.isBlocked(slidX, slidY, 0.34, engine, origin)).toBe(false);

    // Deep stream water away from the bridge is blocked
    expect(collider.isPointBlocked(header.stream[1][0], header.stream[1][1], engine, origin)).toBe(true);

    // Destroying a solid building frees its interior for walking
    const house = [...engine.buildings.values()].find((b) => b.skin === 'konak' || b.skin === 'apartman')!;
    const [hx, hy] = buildingCityAnchor(house, origin);
    expect(collider.isPointBlocked(hx, hy, engine, origin)).toBe(true);
    engine.removeBuilding(house.id, true);
    expect(collider.isPointBlocked(hx, hy, engine, origin)).toBe(false);

    // Third-person camera arm avoids dipping below ground or behind a solid building wall
    const clamped = collider.clampCameraArm([safeX, safeY, 1.4], [tcx, tcy, 1.8], engine, origin);
    expect(Math.hypot(clamped[0] - safeX, clamped[1] - safeY)).toBeLessThan(Math.hypot(tcx - safeX, tcy - safeY));
    expect(clamped[2]).toBeGreaterThan(0.2);
  });

  it('discovers enterable city doors for every PlaceKind with valid outward orientation', () => {
    const engine = new GameEngine(config);
    const origin = engine.config.townOrigin!;
    const doors = findCityDoors(engine, origin);
    expect(doors.length).toBeGreaterThan(15);

    const kinds = new Set<PlaceKind>(doors.map((d) => d.place.kind));
    for (const k of ['ev', 'kahve', 'kafe', 'bakkal', 'firin', 'manav', 'bahce', 'pazar', 'saha', 'halisaha'] as PlaceKind[]) {
      expect(kinds.has(k), `missing city door for ${k}`).toBe(true);
    }
    for (const d of doors) {
      expect(Number.isFinite(d.x) && Number.isFinite(d.y)).toBe(true);
      expect(Number.isFinite(d.outYaw)).toBe(true);
    }
  });

  it('simulates road traffic that moves along routes, yields to pedestrians, and runs the passing train', () => {
    const traffic = new CityTraffic();
    traffic.update(0.1, []);
    expect(traffic.cars.length).toBe(10);

    const c0 = traffic.cars[0];
    const x0 = c0.x;
    const y0 = c0.y;
    for (let i = 0; i < 20; i++) traffic.update(0.1, []);
    expect(Math.hypot(c0.x - x0, c0.y - y0)).toBeGreaterThan(1.5);

    // Place a pedestrian directly in front of c0; car should decelerate and yield
    const aheadX = c0.x + Math.cos(c0.yaw) * 3.0;
    const aheadY = c0.y + Math.sin(c0.yaw) * 3.0;
    const speedBefore = c0.speed;
    for (let i = 0; i < 15; i++) traffic.update(0.05, [[aheadX, aheadY]]);
    expect(c0.speed).toBeLessThan(speedBefore * 0.5);

    // Train eventually enters the visible town corridor with 4 cars
    traffic.trainX = 20;
    const cars = traffic.trainCars();
    expect(cars.length).toBe(4);
    expect(cars[0].lib).toBe('loco');
  });

  it('maps Turkish neighborhood names and computes outdoor lighting probes for day and night', () => {
    expect(districtName(0, 0)).toBe('Cumhuriyet Meydanı');
    expect(districtName(0, 22)).toBe('Atatürk Caddesi');
    expect(districtName(103, 22)).toBe('Dere Köprüsü');
    expect(districtName(58, 52)).toBe('Pazar Yeri');
    expect(districtName(32, -96)).toBe('Tren İstasyonu');

    const dayProbe = new Float32Array(18);
    const nightProbe = new Float32Array(18);
    const lamp = header.lamps[0];
    fillOutdoorProbe(dayProbe, [0.5, 0.7, 0.95], [0.85, 0.9, 0.96], [0.4, 0.38, 0.32], 0, lamp[0], lamp[1], header.lamps);
    fillOutdoorProbe(nightProbe, [0.05, 0.08, 0.16], [0.08, 0.1, 0.18], [0.04, 0.04, 0.06], 1, lamp[0], lamp[1], header.lamps);
    // Warm streetlamp raises red channel near lamp at night
    expect(nightProbe[0]).toBeGreaterThan(0.15);
    // Daytime zenith (+Z) is brighter than nighttime zenith
    expect(dayProbe[14]).toBeGreaterThan(nightProbe[14]);
  });

  it('provides distinct 3D visual specs and team-colored looks for every RTS unit type', () => {
    const engine = new GameEngine(config);
    const enemyPlayer = engine.players[1];
    const unitTypes = Object.keys(UNITS) as UnitTypeId[];
    expect(unitTypes.length).toBeGreaterThanOrEqual(40);

    for (const type of unitTypes) {
      const spec = getUnitVisualSpec(type);
      expect(spec.displayName.length, `displayName for ${type}`).toBeGreaterThan(0);
      expect(MOTIONS[spec.attackMotion], `attackMotion for ${type}`).toBeTypeOf('function');
      if (spec.kind === 'mounted') expect(spec.mount).not.toBe('none');
      if (spec.kind === 'siege' || spec.kind === 'cart') expect(spec.siege).not.toBe('none');

      const dummy = { id: 42, ownerId: 1, type, hp: 100, maxHp: 100 } as UnitEntity;
      const person = buildCombatPerson(dummy, enemyPlayer);
      expect(person.look.outfit.length).toBeGreaterThan(0);
      expect(person.look.top.color).toBeTypeOf('number');
    }
  });

  it('evaluates all procedural combat, riding, flinch, and death IK motions without NaNs', () => {
    const raw = gunzipSync(readFileSync('public/assets/inside/people.bin.gz'));
    const hLen = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + hLen))) as { rest: { man: number[] } };
    const rest = readRest(head.rest.man);
    const skel = new Skeleton(rest, 1.0, 1.0);
    const pose = new Float32Array(80);

    const combatMotions: MotionName[] = [
      'slash', 'thrust', 'bowDraw', 'crossbowAim', 'javelinThrow',
      'rifleFire', 'mgFire', 'staffCast', 'toolSwing', 'slapStrike',
      'rideIdle', 'rideSlash', 'rideBow', 'hitFlinch', 'dieFall',
    ];
    for (const name of combatMotions) {
      for (const phase of [0.0, 0.35, 0.65, 1.0]) {
        MOTIONS[name](pose, { rest, size: 1, t: phase * 1.2, seed: 7, speed: 3.5, phase, mountZ: 1.48 });
        skel.solve(pose, [0, 0, 0], 0.4);
        for (let i = 0; i < skel.rows.length; i++) {
          expect(Number.isFinite(skel.rows[i]), `${name}@${phase} bone row ${i}`).toBe(true);
        }
      }
    }
  });

  it('computes 3D ballistic projectile arcs and velocity pitch for arrows, bullets, and boulders', () => {
    const origin = { x: 25, y: 25 };
    const makeProj = (type: ProjectileEntity['type'], progress: number, arcHeight: number): ProjectileEntity => ({
      id: 1,
      ownerId: 1,
      sourceId: 2,
      type,
      startX: 90,
      startY: 90,
      x: 90 + 10 * progress,
      y: 90,
      z: 4 * arcHeight * progress * (1 - progress),
      targetX: 100,
      targetY: 90,
      targetEntityId: 3,
      speed: 14,
      progress,
      totalDist: 10,
      damage: 8,
      attackType: 'pierce',
      bonusDamage: {},
      splashRadius: 0,
      sourceElevation: 0,
      arcHeight,
    });

    const launch = projectilePose3D(makeProj('arrow', 0.05, 1.6), origin, header.stream);
    const apex = projectilePose3D(makeProj('arrow', 0.5, 1.6), origin, header.stream);
    const impact = projectilePose3D(makeProj('arrow', 0.95, 1.6), origin, header.stream);
    expect(apex.z).toBeGreaterThan(launch.z + 1.5);
    expect(apex.z).toBeGreaterThan(impact.z + 1.5);
    expect(launch.pitch).toBeGreaterThan(0.15);
    expect(impact.pitch).toBeLessThan(-0.15);
    expect(launch.yaw).toBeCloseTo(0, 4);

    // Bullets stay flatter than trebuchet boulders
    const bulletMid = projectilePose3D(makeProj('bullet', 0.5, 0.2), origin, header.stream);
    const rockMid = projectilePose3D(makeProj('trebuchet_rock', 0.5, 4.0), origin, header.stream, 4.6);
    expect(rockMid.z).toBeGreaterThan(bulletMid.z + 6);
  });
});
