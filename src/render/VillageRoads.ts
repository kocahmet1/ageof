import { CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { IGameEngine } from '../core/contracts';
import type { BuildingEntity, Vec2 } from '../core/types';
import { hash } from './GroundMaterial';
import { tileToScreen } from './IsoMath';
import type { TerrainRenderer, WorldRect } from './TerrainRenderer';

interface Site extends Vec2 { b: BuildingEntity }
interface MedievalRoad { a: Site; b: Site; key: string; points: Vec2[] }

/** A straight tile-aligned asphalt street segment strictly on asphalt tiles (never crossing buildings). */
export interface UrbanStreetSegment {
  key: string;
  axis: 'x' | 'y';
  /** Centerline coordinates in tile space */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Width in tiles (1 or 2) */
  widthTiles: number;
}

function traceMedieval(a: Site, b: Site, engine: IGameEngine): Vec2[] {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  if (length < 0.01) return [];
  const points: Vec2[] = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30, curve = Math.sin(t * Math.PI) * .26 * Math.sin(t * 4 + a.b.id);
    const x = a.x + dx * t - dy * curve / length, y = a.y + dy * t + dx * curve / length;
    const tile = engine.getTile(Math.floor(x), Math.floor(y));
    if (!tile || tile.terrain.endsWith('water') || tile.terrain === 'farm_soil') return [];
    points.push({ x, y });
  }
  return points;
}

/** Medieval villages connect nearby completed buildings with dusty S-curve dirt trails.
 * Türkiye towns use native asphalt & parke_tasi tiles instead. */
export function villageRoads(engine: IGameEngine): MedievalRoad[] {
  const sites: Site[] = [], roads: MedievalRoad[] = [];
  for (const b of engine.buildings.values()) {
    if (!b.constructed || b.size < 2 || b.type === 'farm' || b.type === 'gate') continue;
    if (engine.players[b.ownerId]?.civ === 'turkiye') continue;
    const x = b.tileX + b.size * .5, y = b.tileY + b.sizeY * .5;
    if (b.ownerId !== engine.humanPlayerId && engine.getTileVisibility(engine.humanPlayerId, Math.floor(x), Math.floor(y)) < 2) continue;
    sites.push({ b, x, y });
  }
  sites.sort((a, b) => a.b.id - b.b.id);
  for (let i = 1; i < sites.length; i++) {
    const a = sites[i];
    let best = 10, road: MedievalRoad | undefined;
    for (let j = 0; j < i; j++) {
      const b = sites[j];
      if (a.b.ownerId !== b.b.ownerId) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d >= best || d === 0) continue;
      const points = traceMedieval(a, b, engine);
      if (!points.length) continue;
      best = d;
      road = { a, b, points, key: a.b.id + '-' + b.b.id };
    }
    if (road) roads.push(road);
  }
  return roads;
}

/** Scan native `asphalt` tiles into clean, straight driving corridors (strictly outside buildings). */
export function scanUrbanAsphaltStreets(engine: IGameEngine): UrbanStreetSegment[] {
  const W = engine.mapWidth;
  const H = engine.mapHeight;
  const humanId = engine.humanPlayerId;

  const occupied = new Uint8Array(W * H);
  for (const b of engine.buildings.values()) {
    if (b.type === 'gate') continue;
    for (let dy = 0; dy < b.sizeY; dy++) {
      for (let dx = 0; dx < b.size; dx++) {
        const bx = b.tileX + dx;
        const by = b.tileY + dy;
        if (bx >= 0 && by >= 0 && bx < W && by < H) occupied[by * W + bx] = 1;
      }
    }
  }

  const isAsphalt = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const idx = y * W + x;
    if (occupied[idx] || engine.tiles[idx].terrain !== 'asphalt') return false;
    return engine.getTileVisibility(humanId, x, y) >= 1;
  };

  const segments: UrbanStreetSegment[] = [];

  // 1. Horizontal (X-axis) 2-tile-wide asphalt boulevards: rows (y, y+1) both asphalt
  const usedHoriz = new Uint8Array(W * H);
  for (let y = 0; y < H - 1; y++) {
    let x = 0;
    while (x < W) {
      if (isAsphalt(x, y) && isAsphalt(x, y + 1) && !usedHoriz[y * W + x]) {
        const startX = x;
        while (x < W && isAsphalt(x, y) && isAsphalt(x, y + 1) && !usedHoriz[y * W + x]) {
          x++;
        }
        if (x - startX >= 4) {
          for (let rx = startX; rx < x; rx++) {
            usedHoriz[y * W + rx] = 1;
            usedHoriz[(y + 1) * W + rx] = 1;
          }
          segments.push({
            key: `hx_${startX}_${x}_${y}`,
            axis: 'x',
            x0: startX + 0.4,
            y0: y + 1.0,
            x1: x - 0.4,
            y1: y + 1.0,
            widthTiles: 2,
          });
        }
      } else {
        x++;
      }
    }
  }

  // 2. Vertical (Y-axis) 2-tile-wide asphalt boulevards: cols (x, x+1) both asphalt
  const usedVert = new Uint8Array(W * H);
  for (let x = 0; x < W - 1; x++) {
    let y = 0;
    while (y < H) {
      if (isAsphalt(x, y) && isAsphalt(x + 1, y) && !usedVert[y * W + x]) {
        const startY = y;
        while (y < H && isAsphalt(x, y) && isAsphalt(x + 1, y) && !usedVert[y * W + x]) {
          y++;
        }
        if (y - startY >= 4) {
          for (let ry = startY; ry < y; ry++) {
            usedVert[ry * W + x] = 1;
            usedVert[ry * W + x + 1] = 1;
          }
          segments.push({
            key: `vy_${x}_${startY}_${y}`,
            axis: 'y',
            x0: x + 1.0,
            y0: startY + 0.4,
            x1: x + 1.0,
            y1: y - 0.4,
            widthTiles: 2,
          });
        }
      } else {
        y++;
      }
    }
  }

  return segments;
}

function paveMedieval(road: MedievalRoad, terrain: TerrainRenderer): Sprite {
  const points = road.points.map(p => tileToScreen(p.x, p.y, terrain.getElevationAt(p.x, p.y)));
  const lastIdx = points.length - 1;
  const ox = Math.floor(Math.min(...points.map(p => p.x))) - 34;
  const oy = Math.floor(Math.min(...points.map(p => p.y))) - 32;
  const cnv = document.createElement('canvas');
  cnv.width = Math.ceil(Math.max(...points.map(p => p.x))) - ox + 34;
  cnv.height = Math.ceil(Math.max(...points.map(p => p.y))) - oy + 32;
  const ctx = cnv.getContext('2d')!;
  ctx.translate(-ox, -oy);
  const size = road.a.b.size >= 3 && road.b.b.size >= 3 ? 1.15 : .89;
  const seed = road.a.b.id;
  const rand = (n: number, k: number) => hash(n, k, seed);
  const point = (i: number, offset: number) => {
    const a = points[Math.min(lastIdx - 1, Math.floor(i))], b = points[Math.min(lastIdx, Math.floor(i) + 1)];
    const dx = b.x - a.x, dy = (b.y - a.y) * 2, len = Math.hypot(dx, dy) || 1;
    return { x: a.x + dx * (i % 1) - dy * offset / len, y: a.y + dy * (i % 1) * .5 + dx * offset / len * .5 };
  };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [w, ink, x] of [[38, '#ad8b5430', 0], [30, '#b6976475', 0], [21, '#caac79a8', 0],
  [2.2, '#6e513e60', -6.5], [2.2, '#79543460', 6.5], [1.4, '#e7cc97b0', -4.8], [1.4, '#dec1889d', 8.2]] as const) {
    ctx.beginPath();
    for (let i = 0; i < lastIdx; i += .25) {
      const p = point(i, x * size + Math.sin(i * .68) * 1.2);
      ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = ink; ctx.lineWidth = w * size * .79; ctx.stroke();
  }
  const stone = ['#95765d', '#bd9d70', '#ffdfab', '#9c805b', '#d3ba8b', '#61523b'];
  const density = Math.hypot(road.a.x - road.b.x, road.a.y - road.b.y) * 320;
  for (let n = 0; n < density; n++) {
    const off = (rand(n, 17) - .5) * 45 * size;
    const p = point(rand(n, 9) * (lastIdx - 0.01), off);
    const r = rand(n, 3) ** 4 * 2.25 + .46;
    ctx.globalAlpha = (.24 + .62 * rand(n, 8)) * (1 - (Math.abs(off) / (23 * size)) ** 3);
    ctx.fillStyle = stone[n % 6];
    ctx.fillRect(p.x - r, p.y, r * 2, r * .83);
    if (r > 1.7) {
      ctx.fillStyle = '#fae3ae';
      ctx.fillRect(p.x - r, p.y - .56, r * 1.4, .68);
    }
  }
  const sprite = new Sprite(new Texture({ source: new CanvasSource({ resource: cnv }) }));
  sprite.position.set(ox, oy);
  return sprite;
}

export class VillageRoadLayer {
  readonly layer = new Container();
  private readonly markings = new Graphics();
  private segments = new Map<string, Sprite>();
  private tick = -100;
  private routes: MedievalRoad[] = [];
  private urbanStreets: UrbanStreetSegment[] = [];
  private lastMarkSig = '';
  private engine?: IGameEngine;

  constructor() {
    this.layer.addChild(this.markings);
  }

  getUrbanStreets(): readonly UrbanStreetSegment[] {
    return this.urbanStreets;
  }

  private redrawUrbanMarkings(engine: IGameEngine, terrain: TerrainRenderer): void {
    const g = this.markings;
    g.clear();
    const W = engine.mapWidth;
    const H = engine.mapHeight;
    const humanId = engine.humanPlayerId;

    const isAsphalt = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < W && y < H &&
      engine.tiles[y * W + x].terrain === 'asphalt' &&
      engine.getTileVisibility(humanId, x, y) >= 1;

    const pt = (tx: number, ty: number) => tileToScreen(tx, ty, terrain.getElevationAt(tx, ty));

    // 1. Crisp Turkish red-and-white / stone curb borders along every asphalt-to-non-asphalt edge
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!isAsphalt(x, y)) continue;
        const edges: Array<[number, number, number, number, number, number]> = [
          [0, -1, x, y, x + 1, y],
          [0, 1, x, y + 1, x + 1, y + 1],
          [-1, 0, x, y, x, y + 1],
          [1, 0, x + 1, y, x + 1, y + 1],
        ];
        for (const [nx, ny, x0, y0, x1, y1] of edges) {
          if (isAsphalt(x + nx, y + ny)) continue;
          // Draw 2 alternating curb stones per tile edge (red/white near town square, gray/white elsewhere)
          for (let half = 0; half < 2; half++) {
            const t0 = half * 0.5;
            const t1 = t0 + 0.46;
            const p0 = pt(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0);
            const p1 = pt(x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1);
            const col = ((x + y + half) & 1) === 0 ? 0xe7e3da : 0xbd4239;
            g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y).stroke({ width: 2.8, color: 0x3b3d42, alpha: 0.72 });
            g.moveTo(p0.x, p0.y - 0.7).lineTo(p1.x, p1.y - 0.7).stroke({ width: 2.1, color: col, alpha: 0.88 });
          }
        }
      }
    }

        // 2. Dashed white center lane lines & zebra crosswalks at intersections along every 2-tile asphalt street
    for (const seg of this.urbanStreets) {
      if (seg.axis === 'x') {
        const cy = seg.y0;
        const minX = Math.ceil(seg.x0);
        const maxX = Math.floor(seg.x1);
        for (let tx = minX; tx < maxX; tx++) {
          const inIntersection =
            isAsphalt(tx, Math.floor(cy - 1.5)) || isAsphalt(tx, Math.floor(cy + 1.5));
          const approachingIntersection =
            !inIntersection &&
            (isAsphalt(tx + 1, Math.floor(cy - 1.5)) ||
              isAsphalt(tx + 1, Math.floor(cy + 1.5)) ||
              isAsphalt(tx - 1, Math.floor(cy - 1.5)) ||
              isAsphalt(tx - 1, Math.floor(cy + 1.5)));

          if (approachingIntersection) {
            for (let s = -3; s <= 3; s++) {
              const sy = cy + s * 0.24;
              const a = pt(tx + 0.18, sy);
              const b = pt(tx + 0.82, sy);
              g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2.6, color: 0xf4f1e6, alpha: 0.84 });
            }
          } else if (!inIntersection) {
            const a = pt(tx + 0.16, cy);
            const b = pt(tx + 0.68, cy);
            g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1.8, color: 0xf0ede2, alpha: 0.78 });
          }
        }
      } else {
        const cx = seg.x0;
        const minY = Math.ceil(seg.y0);
        const maxY = Math.floor(seg.y1);
        for (let ty = minY; ty < maxY; ty++) {
          const inIntersection =
            isAsphalt(Math.floor(cx - 1.5), ty) || isAsphalt(Math.floor(cx + 1.5), ty);
          const approachingIntersection =
            !inIntersection &&
            (isAsphalt(Math.floor(cx - 1.5), ty + 1) ||
              isAsphalt(Math.floor(cx + 1.5), ty + 1) ||
              isAsphalt(Math.floor(cx - 1.5), ty - 1) ||
              isAsphalt(Math.floor(cx + 1.5), ty - 1));

          if (approachingIntersection) {
            for (let s = -3; s <= 3; s++) {
              const sx = cx + s * 0.24;
              const a = pt(sx, ty + 0.18);
              const b = pt(sx, ty + 0.82);
              g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2.6, color: 0xf4f1e6, alpha: 0.84 });
            }
          } else if (!inIntersection) {
            const a = pt(cx, ty + 0.16);
            const b = pt(cx, ty + 0.68);
            g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 1.8, color: 0xf0ede2, alpha: 0.78 });
          }
        }
      }
    }

    // 3. TCDD Railway Track: wooden sleepers + twin gleaming metallic steel rails across rail_bed tiles
    const isTerrain = (x: number, y: number, kind: string): boolean =>
      x >= 0 && y >= 0 && x < W && y < H &&
      engine.tiles[y * W + x].terrain === kind &&
      engine.getTileVisibility(humanId, x, y) >= 1;

    for (let y = 0; y < H - 1; y++) {
      let x = 0;
      while (x < W) {
        if (isTerrain(x, y, 'rail_bed') && isTerrain(x, y + 1, 'rail_bed')) {
          const sx0 = x;
          while (x < W && isTerrain(x, y, 'rail_bed') && isTerrain(x, y + 1, 'rail_bed')) x++;
          const cy = y + 1.0;
          // Wooden railway sleepers (travers)
          for (let rx = sx0 + 0.15; rx < x - 0.1; rx += 0.36) {
            const a = pt(rx, cy - 0.56);
            const b = pt(rx, cy + 0.56);
            g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2.6, color: 0x4b3828, alpha: 0.9 });
          }
          // Twin steel rails
          for (const off of [-0.34, 0.34]) {
            const a = pt(sx0, cy + off);
            const b = pt(x, cy + off);
            g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2.4, color: 0x363b42, alpha: 0.95 });
            g.moveTo(a.x, a.y - 0.7).lineTo(b.x, b.y - 0.7).stroke({ width: 1.2, color: 0xd6dde6, alpha: 0.95 });
          }
        } else {
          x++;
        }
      }
    }

    // 4. Halı Saha emerald football pitch markings (white touchlines, halfway line, center circle, penalty boxes)
    let pitchMinX = W, pitchMaxX = -1, pitchMinY = H, pitchMaxY = -1;
    let yardMinX = W, yardMaxX = -1, yardMinY = H, yardMaxY = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (isTerrain(x, y, 'turf_pitch')) {
          if (x < pitchMinX) pitchMinX = x;
          if (x > pitchMaxX) pitchMaxX = x;
          if (y < pitchMinY) pitchMinY = y;
          if (y > pitchMaxY) pitchMaxY = y;
        } else if (isTerrain(x, y, 'concrete_yard')) {
          if (x < yardMinX) yardMinX = x;
          if (x > yardMaxX) yardMaxX = x;
          if (y < yardMinY) yardMinY = y;
          if (y > yardMaxY) yardMaxY = y;
        }
      }
    }

    const drawIsoRect = (x0: number, y0: number, x1: number, y1: number, color: number, width = 1.6, alpha = 0.88) => {
      const p0 = pt(x0, y0), p1 = pt(x1, y0), p2 = pt(x1, y1), p3 = pt(x0, y1);
      g.moveTo(p0.x, p0.y)
        .lineTo(p1.x, p1.y)
        .lineTo(p2.x, p2.y)
        .lineTo(p3.x, p3.y)
        .lineTo(p0.x, p0.y)
        .stroke({ width, color, alpha });
    };

    if (pitchMaxX - pitchMinX >= 2 && pitchMaxY - pitchMinY >= 2) {
      const x0 = pitchMinX + 0.22;
      const x1 = pitchMaxX + 0.78;
      const y0 = pitchMinY + 0.22;
      const y1 = pitchMaxY + 0.78;
      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5;
      // Perimeter green fence base + crisp white field boundary
      drawIsoRect(pitchMinX + 0.05, pitchMinY + 0.05, pitchMaxX + 0.95, pitchMaxY + 0.95, 0x265e32, 2.6, 0.9);
      drawIsoRect(x0, y0, x1, y1, 0xf7f9f5, 1.8, 0.92);
      // Halfway line
      const ha = pt(mx, y0), hb = pt(mx, y1);
      g.moveTo(ha.x, ha.y).lineTo(hb.x, hb.y).stroke({ width: 1.6, color: 0xf7f9f5, alpha: 0.92 });
      // Center circle (iso-projected 16-segment loop using moveTo + lineTo — zero arc artifacts!)
      const cr = 0.72;
      for (let s = 0; s <= 16; s++) {
        const ang = (s / 16) * Math.PI * 2;
        const cp = pt(mx + Math.cos(ang) * cr, my + Math.sin(ang) * cr);
        if (s === 0) g.moveTo(cp.x, cp.y);
        else g.lineTo(cp.x, cp.y);
      }
      g.stroke({ width: 1.6, color: 0xf7f9f5, alpha: 0.92 });
      // Penalty boxes & goal mouths on both ends
      drawIsoRect(x0, my - 0.9, x0 + 0.9, my + 0.9, 0xf7f9f5, 1.5, 0.9);
      drawIsoRect(x1 - 0.9, my - 0.9, x1, my + 0.9, 0xf7f9f5, 1.5, 0.9);
      // Mini 3D white goal frames
      for (const gx of [x0, x1]) {
        const ga = pt(gx, my - 0.45);
        const gb = pt(gx, my + 0.45);
        g.moveTo(ga.x, ga.y).lineTo(ga.x, ga.y - 9).lineTo(gb.x, gb.y - 9).lineTo(gb.x, gb.y)
          .stroke({ width: 2.0, color: 0xffffff, alpha: 0.95 });
      }
    }

    // 5. Schoolyard Basketball Court markings on concrete_yard
    if (yardMaxX - yardMinX >= 2 && yardMaxY - yardMinY >= 2) {
      const bx0 = yardMinX + 0.45;
      const bx1 = yardMaxX + 0.55;
      const by0 = yardMinY + 0.45;
      const by1 = yardMinY + Math.min(3.2, yardMaxY - yardMinY + 0.55);
      const bmx = (bx0 + bx1) * 0.5;
      const bmy = (by0 + by1) * 0.5;
      drawIsoRect(bx0, by0, bx1, by1, 0xf4f6f8, 1.5, 0.85);
      const ca = pt(bmx, by0), cb = pt(bmx, by1);
      g.moveTo(ca.x, ca.y).lineTo(cb.x, cb.y).stroke({ width: 1.4, color: 0xf4f6f8, alpha: 0.85 });
      for (let s = 0; s <= 14; s++) {
        const ang = (s / 14) * Math.PI * 2;
        const cp = pt(bmx + Math.cos(ang) * 0.48, bmy + Math.sin(ang) * 0.48);
        if (s === 0) g.moveTo(cp.x, cp.y);
        else g.lineTo(cp.x, cp.y);
      }
      g.stroke({ width: 1.4, color: 0xf4f6f8, alpha: 0.85 });
      // Basketball backboard hoops on both baselines
      for (const hx of [bx0 - 0.08, bx1 + 0.08]) {
        const hp = pt(hx, bmy);
        g.moveTo(hp.x, hp.y).lineTo(hp.x, hp.y - 13).stroke({ width: 1.8, color: 0x3b424c, alpha: 0.9 });
        g.moveTo(hp.x - 3.5, hp.y - 13).lineTo(hp.x + 3.5, hp.y - 13).stroke({ width: 2.6, color: 0xf8fafc, alpha: 0.95 });
        g.moveTo(hp.x - 1.5, hp.y - 11.5).lineTo(hp.x + 1.5, hp.y - 11.5).stroke({ width: 1.4, color: 0xd9532f, alpha: 0.95 });
      }
    }
  }

  private lastRoadBldgSig = '';

  update(e: IGameEngine, terrain: TerrainRenderer, view: WorldRect) {
    if (this.engine !== e) {
      this.clear();
      this.engine = e;
    }
    if (e.tick - this.tick >= 20 || e.tick < this.tick) {
      // Only recompute medieval village roads when non-Turkish constructed buildings actually change
      let bCount = 0;
      let bHash = 0;
      for (const b of e.buildings.values()) {
        if (!b.constructed || b.size < 2 || b.type === 'farm' || b.type === 'gate') continue;
        if (e.players[b.ownerId]?.civ === 'turkiye') continue;
        bCount++;
        bHash = (bHash * 31 + b.id) | 0;
      }
      const roadSig = `${bCount}|${bHash}`;
      if (roadSig !== this.lastRoadBldgSig) {
        this.lastRoadBldgSig = roadSig;
        this.routes = villageRoads(e);
        // Drop cached sprites only for routes that no longer exist
        const liveKeys = new Set(this.routes.map((r) => r.key));
        for (const [key, sp] of this.segments) {
          if (!liveKeys.has(key)) {
            sp.destroy({ texture: true, textureSource: true });
            this.segments.delete(key);
          }
        }
      }
      if (e.config.townOrigin) {
        // TownGround already provides baked streets & markings for the Anatolian district town;
        // keep VillageRoads focused on medieval dirt trails for rival cities on the same map.
        if (this.lastMarkSig !== '') {
          this.lastMarkSig = '';
          this.markings.clear();
        }
      } else {
        this.urbanStreets = scanUrbanAsphaltStreets(e);
        let urbanTileCount = 0;
        for (let i = 0; i < e.tiles.length; i++) {
          const t = e.tiles[i].terrain;
          if (t === 'asphalt' || t === 'rail_bed' || t === 'turf_pitch' || t === 'concrete_yard') {
            urbanTileCount++;
          }
        }
        const sig = `${urbanTileCount}|${this.urbanStreets.map(s => s.key).join('|')}`;
        if (sig !== this.lastMarkSig) {
          this.lastMarkSig = sig;
          this.redrawUrbanMarkings(e, terrain);
        }
      }
      this.tick = e.tick;
    }

    // Toggle visibility of cached road segments instead of destroying & re-baking canvases on every pan!
    // Budget new canvas bakes to 3/frame so panning into the rival city stays silky smooth.
    let bakedThisFrame = 0;
    for (const r of this.routes) {
      const a = tileToScreen(r.a.x, r.a.y, 0), b = tileToScreen(r.b.x, r.b.y, 0);
      const on = !(
        Math.max(a.x, b.x) < view.minX - 100 ||
        Math.min(a.x, b.x) > view.maxX + 100 ||
        Math.max(a.y, b.y) < view.minY - 100 ||
        Math.min(a.y, b.y) > view.maxY + 150
      );
      const existing = this.segments.get(r.key);
      if (existing) {
        existing.visible = on;
      } else if (on && bakedThisFrame < 3) {
        const sprite = paveMedieval(r, terrain);
        this.layer.addChildAt(sprite, 0);
        this.segments.set(r.key, sprite);
        bakedThisFrame++;
      }
    }
  }

  clear() {
    for (const sp of this.segments.values()) sp.destroy({ texture: true, textureSource: true });
    this.segments.clear();
    this.markings.clear();
    this.routes = [];
    this.urbanStreets = [];
    this.lastMarkSig = '';
    this.lastRoadBldgSig = '';
    this.tick = -100;
  }
}
