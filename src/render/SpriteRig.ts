// Modular PixiJS v8 Sprite Preloader, Multi-Direction Sheet Slicer,
// Procedural Motion Rig, and Authentic Isometric Medieval Vector Fallbacks.

import { Assets, Graphics, Rectangle, Texture } from 'pixi.js';
import type {
  ArchStyle,
  BuildingTypeId,
  ResourceNodeType,
  UnitAnimState,
  UnitTypeId,
} from '../core/types';
import {
  BUILDING_SPRITE_MANIFEST,
  RESOURCE_SPRITE_MANIFEST,
  RUBBLE_SPRITE_URLS,
  SPECIAL_UNIT_SPRITE_URLS,
  UNIT_SPRITE_MANIFEST,
  type SpecialUnitSpriteKey,
  type SpriteAnimationTrack,
  type SpriteRigEntry,
} from '../assets/SpriteManifest';

export type RubbleKind = 'castle' | 'building' | 'wall';
import {
  HALF_TILE_H,
  HALF_TILE_W,
  getDirectionIndex,
  getScreenFacingVector,
  shouldMirrorHorizontal,
} from './IsoMath';

export type { ArchStyle };

export interface UnitTextureResult {
  texture: Texture | null;
  flipX: boolean;
  entry: SpriteRigEntry;
}

export interface StaticTextureResult {
  texture: Texture | null;
  entry: SpriteRigEntry;
}

export interface ProceduralTransform {
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
}

// ============================================================================
// Color & Isometric Vector Primitives (strict PixiJS v8 Graphics API)
// ============================================================================

const OUTLINE_DARK = 0x1e1812;
const OUTLINE_SOFT = 0x2a2118;

function parseColor(color: string | number): number {
  if (typeof color === 'number' && Number.isFinite(color)) {
    return color & 0xffffff;
  }
  if (typeof color === 'string') {
    const cleaned = color.trim().replace(/^#|^0x/i, '');
    const parsed = Number.parseInt(cleaned, 16);
    if (Number.isFinite(parsed)) {
      return parsed & 0xffffff;
    }
  }
  return 0x2b6cb0;
}

function shadeColor(color: number, factor: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((color >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((color >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((color & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

function blendColor(c1: number, c2: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const r = Math.round(((c1 >> 16) & 0xff) * (1 - k) + ((c2 >> 16) & 0xff) * k);
  const g = Math.round(((c1 >> 8) & 0xff) * (1 - k) + ((c2 >> 8) & 0xff) * k);
  const b = Math.round((c1 & 0xff) * (1 - k) + (c2 & 0xff) * k);
  return (r << 16) | (g << 8) | b;
}

/** Convert local tile offsets (du, dv) relative to center (cx, cy) into 2:1 isometric screen coords. */
function isoOffset(cx: number, cy: number, du: number, dv: number, z = 0): [number, number] {
  return [cx + (du - dv) * HALF_TILE_W, cy + (du + dv) * HALF_TILE_H - z];
}

/** Draw an isometric flat diamond centered at (cx, cy) with tile half-extents (hu, hv). */
function drawIsoDiamond(
  g: Graphics,
  cx: number,
  cy: number,
  hu: number,
  hv: number,
  fillColor: number,
  alpha = 1,
  strokeColor?: number,
  strokeWidth = 1.2,
  z = 0
): void {
  const [nx, ny] = isoOffset(cx, cy, -hu, -hv, z);
  const [ex, ey] = isoOffset(cx, cy, hu, -hv, z);
  const [sx, sy] = isoOffset(cx, cy, hu, hv, z);
  const [wx, wy] = isoOffset(cx, cy, -hu, hv, z);
  g.poly([nx, ny, ex, ey, sx, sy, wx, wy]).fill({ color: fillColor, alpha });
  if (strokeColor !== undefined) {
    g.stroke({ width: strokeWidth, color: strokeColor, alpha: Math.min(1, alpha + 0.15) });
  }
}

/**
 * Draw a 3D isometric box prism whose base diamond is centered at (cx, cy) with
 * tile half-extents (hu, hv), rising from `baseZ` by `height` pixels.
 * Directional lighting: West-facing (front-left) wall is sunlit; East-facing (front-right) wall is shaded.
 */
function drawIsoBox(
  g: Graphics,
  cx: number,
  cy: number,
  hu: number,
  hv: number,
  height: number,
  topColor: number,
  leftColor: number,
  rightColor: number,
  baseZ = 0,
  strokeColor = OUTLINE_DARK
): void {
  const [bnx, bny] = isoOffset(cx, cy, -hu, -hv, baseZ);
  const [bex, bey] = isoOffset(cx, cy, hu, -hv, baseZ);
  const [bsx, bsy] = isoOffset(cx, cy, hu, hv, baseZ);
  const [bwx, bwy] = isoOffset(cx, cy, -hu, hv, baseZ);

  const tnx = bnx;
  const tny = bny - height;
  const tex = bex;
  const tey = bey - height;
  const tsx = bsx;
  const tsy = bsy - height;
  const twx = bwx;
  const twy = bwy - height;

  // Front-left face (SW wall, sunlit)
  g.poly([bwx, bwy, bsx, bsy, tsx, tsy, twx, twy])
    .fill(leftColor)
    .stroke({ width: 1.1, color: strokeColor, alpha: 0.72 });

  // Front-right face (SE wall, shaded)
  g.poly([bsx, bsy, bex, bey, tex, tey, tsx, tsy])
    .fill(rightColor)
    .stroke({ width: 1.1, color: strokeColor, alpha: 0.78 });

  // Roof / top face
  g.poly([tnx, tny, tex, tey, tsx, tsy, twx, twy])
    .fill(topColor)
    .stroke({ width: 1.1, color: strokeColor, alpha: 0.65 });
}

/** Draw an isometric gabled/pitched medieval roof atop a box of extents (hu, hv) at elevation baseZ. */
function drawIsoPitchedRoof(
  g: Graphics,
  cx: number,
  cy: number,
  hu: number,
  hv: number,
  baseZ: number,
  ridgeH: number,
  roofLit: number,
  roofShade: number,
  gableColor: number,
  ridgeAlongU = true
): void {
  const ov = 0.06; // subtle medieval roof eave overhang
  const eu = hu + ov;
  const ev = hv + ov;

  const [nx, ny] = isoOffset(cx, cy, -eu, -ev, baseZ);
  const [ex, ey] = isoOffset(cx, cy, eu, -ev, baseZ);
  const [sx, sy] = isoOffset(cx, cy, eu, ev, baseZ);
  const [wx, wy] = isoOffset(cx, cy, -eu, ev, baseZ);

  if (ridgeAlongU) {
    // Ridge runs from (-eu, 0) to (+eu, 0)
    const [r1x, r1y] = isoOffset(cx, cy, -eu, 0, baseZ + ridgeH);
    const [r2x, r2y] = isoOffset(cx, cy, eu, 0, baseZ + ridgeH);

    // Back-right slope (visible upper slope facing NE)
    g.poly([nx, ny, ex, ey, r2x, r2y, r1x, r1y])
      .fill(roofShade)
      .stroke({ width: 1.1, color: OUTLINE_DARK, alpha: 0.75 });

    // Front-left slope (facing SW, sunlit)
    g.poly([wx, wy, sx, sy, r2x, r2y, r1x, r1y])
      .fill(roofLit)
      .stroke({ width: 1.2, color: OUTLINE_DARK, alpha: 0.8 });

    // Front-right gable triangle (facing SE)
    g.poly([sx, sy, ex, ey, r2x, r2y])
      .fill(gableColor)
      .stroke({ width: 1.1, color: OUTLINE_DARK, alpha: 0.78 });

    // Ridge beam highlight
    g.moveTo(r1x, r1y)
      .lineTo(r2x, r2y)
      .stroke({ width: 1.8, color: shadeColor(roofLit, 1.22), alpha: 0.85, cap: 'round' });
  } else {
    // Ridge runs from (0, -ev) to (0, +ev)
    const [r1x, r1y] = isoOffset(cx, cy, 0, -ev, baseZ + ridgeH);
    const [r2x, r2y] = isoOffset(cx, cy, 0, ev, baseZ + ridgeH);

    // Back-left slope
    g.poly([nx, ny, wx, wy, r2x, r2y, r1x, r1y])
      .fill(roofLit)
      .stroke({ width: 1.1, color: OUTLINE_DARK, alpha: 0.75 });

    // Front-right slope
    g.poly([ex, ey, sx, sy, r2x, r2y, r1x, r1y])
      .fill(roofShade)
      .stroke({ width: 1.2, color: OUTLINE_DARK, alpha: 0.8 });

    // Front-left gable triangle
    g.poly([wx, wy, sx, sy, r2x, r2y])
      .fill(gableColor)
      .stroke({ width: 1.1, color: OUTLINE_DARK, alpha: 0.78 });

    g.moveTo(r1x, r1y)
      .lineTo(r2x, r2y)
      .stroke({ width: 1.8, color: shadeColor(roofLit, 1.2), alpha: 0.85, cap: 'round' });
  }
}

/** Draw an isometric pointed/pyramid spire roof (for keeps, monasteries, watch towers). */
function drawIsoPyramidRoof(
  g: Graphics,
  cx: number,
  cy: number,
  hu: number,
  hv: number,
  baseZ: number,
  peakH: number,
  litColor: number,
  shadeColorHex: number
): void {
  const [ex, ey] = isoOffset(cx, cy, hu, -hv, baseZ);
  const [sx, sy] = isoOffset(cx, cy, hu, hv, baseZ);
  const [wx, wy] = isoOffset(cx, cy, -hu, hv, baseZ);
  const [px, py] = isoOffset(cx, cy, 0, 0, baseZ + peakH);

  // Front-left facet
  g.poly([wx, wy, sx, sy, px, py])
    .fill(litColor)
    .stroke({ width: 1.1, color: OUTLINE_DARK, alpha: 0.8 });
  // Front-right facet
  g.poly([sx, sy, ex, ey, px, py])
    .fill(shadeColorHex)
    .stroke({ width: 1.1, color: OUTLINE_DARK, alpha: 0.82 });
}

/** Draw a Middle-Eastern ribbed/onion dome with specular highlight and golden finial. */
function drawIsoDome(
  g: Graphics,
  cx: number,
  cy: number,
  radius: number,
  domeColor: number,
  finialColor = 0xe8c15a
): void {
  // Drum collar
  g.ellipse(cx, cy, radius * 1.02, radius * 0.44)
    .fill(shadeColor(domeColor, 0.72))
    .stroke({ width: 1.1, color: OUTLINE_DARK, alpha: 0.7 });

  // Main dome bulb
  g.circle(cx, cy - radius * 0.32, radius * 0.94)
    .fill(domeColor)
    .stroke({ width: 1.2, color: OUTLINE_DARK, alpha: 0.78 });

  // Pointed crown cap
  g.poly([
    cx - radius * 0.45,
    cy - radius * 0.95,
    cx,
    cy - radius * 1.48,
    cx + radius * 0.45,
    cy - radius * 0.95,
  ])
    .fill(domeColor)
    .stroke({ width: 0.8, color: OUTLINE_DARK, alpha: 0.45 });

  // Sunlit crescent highlight on upper-left
  g.ellipse(cx - radius * 0.3, cy - radius * 0.56, radius * 0.3, radius * 0.45)
    .fill({ color: shadeColor(domeColor, 1.32), alpha: 0.42 });

  // Golden spire & crescent orb
  const spireTop = cy - radius * 1.88;
  g.moveTo(cx, cy - radius * 1.42)
    .lineTo(cx, spireTop)
    .stroke({ width: 1.8, color: finialColor, cap: 'round' });
  g.circle(cx, spireTop, Math.max(2, radius * 0.14)).fill(finialColor);
}

/** Draw medieval stone crenelations along the front two edges of a parapet. */
function drawIsoBattlements(
  g: Graphics,
  cx: number,
  cy: number,
  hu: number,
  hv: number,
  wallZ: number,
  merlonH: number,
  litColor: number,
  shadeColorHex: number,
  count = 3
): void {
  const step = 1 / count;
  const mh = Math.min(hu, hv) * 0.22;
  // Front-left edge (v = +hv, u varies from -hu to +hu)
  for (let i = 0; i < count; i++) {
    const t = -hu + (i + 0.5) * (2 * hu * step);
    const [mx, my] = isoOffset(cx, cy, t, hv - mh * 0.6, 0);
    drawIsoBox(g, mx, my, mh, mh * 0.6, merlonH, shadeColor(litColor, 1.08), litColor, shadeColorHex, wallZ);
  }
  // Front-right edge (u = +hu, v varies from -hv to +hv)
  for (let i = 0; i < count - 1; i++) {
    const t = -hv + (i + 0.5) * (2 * hv * step);
    const [mx, my] = isoOffset(cx, cy, hu - mh * 0.6, t, 0);
    drawIsoBox(g, mx, my, mh * 0.6, mh, merlonH, shadeColor(litColor, 1.05), litColor, shadeColorHex, wallZ);
  }
}

/** Draw a fluttering team-colored heraldic pennant flag on a timber/iron mast. */
function drawTeamBanner(
  g: Graphics,
  x: number,
  y: number,
  poleH: number,
  teamColor: number,
  flagLen = 15,
  flagH = 8
): void {
  const topY = y - poleH;
  g.moveTo(x, y)
    .lineTo(x, topY)
    .stroke({ width: 1.8, color: 0x4b3824, cap: 'round' });

  // Swallowtail heraldic pennant
  g.poly([
    x + 1,
    topY + 1,
    x + flagLen,
    topY + flagH * 0.25,
    x + flagLen * 0.72,
    topY + flagH * 0.55,
    x + flagLen,
    topY + flagH * 0.85,
    x + 1,
    topY + flagH,
  ])
    .fill(teamColor)
    .stroke({ width: 0.9, color: OUTLINE_DARK, alpha: 0.75 });

  // Gold heraldic trim stripe
  g.moveTo(x + 2, topY + flagH * 0.5)
    .lineTo(x + flagLen * 0.64, topY + flagH * 0.52)
    .stroke({ width: 1.2, color: 0xf4d37a, alpha: 0.85 });

  // Finial knob
  g.circle(x, topY, 1.8).fill(0xe6c15a);
}

/** Draw dark recessed arched doorway on an isometric wall face. */
function drawArchedDoor(
  g: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  frameColor = 0x4a3520
): void {
  g.roundRect(x - w * 0.5, y - h, w, h, w * 0.45)
    .fill(0x221710)
    .stroke({ width: 1.2, color: frameColor });
}

// ============================================================================
// Procedural Motion Rig (Single-Frame Sprite Life & Kinetic Feedback)
// ============================================================================

/**
 * Compute subtle, authentic AoE2-feeling procedural animation transforms
 * (walk stride bob, cavalry gallop sway, attack lunge, villager chop/mine swing,
 * siege recoil, death collapse) when rendering single-frame sprites.
 */
export function computeProceduralTransform(
  style: SpriteRigEntry['proceduralStyle'],
  animState: UnitAnimState,
  animTime: number,
  facingRad: number
): ProceduralTransform {
  // Jumps are only ever drawn by the articulated hero.
  if (animState === 'leap') return { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, rotation: 0 };
  const t = Number.isFinite(animTime) ? Math.max(0, animTime) : 0;
  const dir = getScreenFacingVector(facingRad);
  const faceSign = shouldMirrorHorizontal(facingRad) ? -1 : 1;

  if (style === 'building') {
    return { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, rotation: 0 };
  }

  if (style === 'resource') {
    // Gentle breeze sway for trees & foliage
    const sway = Math.sin(t * 1.35) * 0.012;
    return { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, rotation: sway };
  }

  // Death collapse across all mobile entities
  if (animState === 'die') {
    const p = Math.min(1, t / 0.65);
    const ease = p * p;
    if (style === 'siege') {
      return {
        offsetX: 0,
        offsetY: ease * 6,
        scaleX: 1 + ease * 0.12,
        scaleY: 1 - ease * 0.38,
        rotation: faceSign * ease * 0.22,
      };
    }
    return {
      offsetX: faceSign * ease * 4,
      offsetY: ease * 9,
      scaleX: 1 + ease * 0.08,
      scaleY: 1 - ease * 0.24,
      rotation: faceSign * ease * 1.18,
    };
  }

  if (style === 'humanoid') {
    switch (animState) {
      case 'idle': {
        const breath = Math.sin(t * 2.3);
        return {
          offsetX: 0,
          offsetY: 0,
          scaleX: 1 - breath * 0.008,
          scaleY: 1 + breath * 0.015,
          rotation: 0,
        };
      }
      case 'walk': {
        const cycle = t * 11.0;
        const hop = Math.abs(Math.sin(cycle));
        const stride = Math.sin(cycle);
        return {
          offsetX: 0,
          offsetY: -hop * 3.4,
          scaleX: 1 - hop * 0.02 + 0.01,
          scaleY: 1 + hop * 0.03 - 0.015,
          rotation: stride * 0.055,
        };
      }
      case 'attack': {
        // Energetic wind-up + explosive forward lunge (+4.5..5.5px along facing) & decisive -0.24 -> +0.26 rad weapon swing
        const phase = (t * 1.7) % 1;
        let lunge = 0;
        let rotRad = 0;
        if (phase < 0.28) {
          const u = phase / 0.28;
          const ease = Math.sin(u * Math.PI * 0.5);
          lunge = -ease * 0.34;
          rotRad = -0.24 * ease;
        } else if (phase < 0.46) {
          const u = (phase - 0.28) / 0.18;
          // Crisp snap across impact peak
          const snap = Math.sin(u * Math.PI * 0.5);
          lunge = -0.34 + snap * 1.34;
          rotRad = -0.24 + snap * 0.50; // snaps cleanly from -0.24 rad to +0.26 rad!
        } else {
          const u = (phase - 0.46) / 0.54;
          const decay = (1 - u) * (1 - u);
          lunge = decay;
          rotRad = 0.26 * decay;
        }
        const fwd = Math.max(0, lunge);
        const back = Math.max(0, -lunge);
        return {
          offsetX: dir.x * lunge * 5.2,
          offsetY: dir.y * lunge * 2.5 - fwd * 2.0 - back * 0.8,
          scaleX: 1 + fwd * 0.075 - back * 0.025,
          scaleY: 1 - fwd * 0.048 + back * 0.035,
          rotation: faceSign * rotRad,
        };
      }
      case 'gather': {
        // Overhead chop / pickaxe swing rhythm
        const phase = (t * 1.75) % 1;
        let swing = 0;
        if (phase < 0.42) {
          swing = -Math.sin((phase / 0.42) * Math.PI * 0.5) * 0.65;
        } else if (phase < 0.58) {
          const u = (phase - 0.42) / 0.16;
          swing = -0.65 + u * 1.65;
        } else {
          const u = (phase - 0.58) / 0.42;
          swing = (1 - u) * (1 - u);
        }
        const down = Math.max(0, swing);
        const up = Math.max(0, -swing);
        return {
          offsetX: dir.x * swing * 3.4,
          offsetY: dir.y * swing * 1.4 - up * 2.2 + down * 1.4,
          scaleX: 1 + down * 0.04,
          scaleY: 1 + up * 0.035 - down * 0.048,
          rotation: faceSign * swing * 0.17,
        };
      }
      case 'build': {
        // Brisk hammering rhythm
        const phase = (t * 2.55) % 1;
        let hit = 0;
        if (phase < 0.38) {
          hit = -Math.sin((phase / 0.38) * Math.PI * 0.5) * 0.55;
        } else if (phase < 0.54) {
          const u = (phase - 0.38) / 0.16;
          hit = -0.55 + u * 1.55;
        } else {
          const u = (phase - 0.54) / 0.46;
          hit = (1 - u) * (1 - u);
        }
        const strike = Math.max(0, hit);
        return {
          offsetX: dir.x * hit * 2.5,
          offsetY: -Math.max(0, -hit) * 1.9 + strike * 1.2,
          scaleX: 1 + strike * 0.03,
          scaleY: 1 - strike * 0.038,
          rotation: faceSign * hit * 0.135,
        };
      }
    }
  }

  if (style === 'cavalry') {
    switch (animState) {
      case 'idle': {
        const breath = Math.sin(t * 1.9);
        return {
          offsetX: 0,
          offsetY: -Math.max(0, breath) * 0.5,
          scaleX: 1 - breath * 0.007,
          scaleY: 1 + breath * 0.014,
          rotation: Math.sin(t * 1.05) * 0.012,
        };
      }
      case 'walk': {
        // Rhythmic 3-beat gallop rise and pitch sway
        const cycle = t * 10.2;
        const lift = Math.pow(Math.max(0, Math.sin(cycle)), 1.35);
        const pitch = Math.cos(cycle);
        return {
          offsetX: dir.x * pitch * 1.6,
          offsetY: -lift * 5.2,
          scaleX: 1 + lift * 0.038,
          scaleY: 1 - lift * 0.025 + 0.01,
          rotation: faceSign * pitch * 0.072,
        };
      }
      case 'attack':
      case 'gather':
      case 'build': {
        // Rearing warhorse charge: dramatic foreleg lift -> explosive forward surge & lance/sword strike pitch
        const phase = (t * 1.5) % 1;
        let rear = 0;
        let surge = 0;
        let rotRad = 0;
        if (phase < 0.34) {
          const u = phase / 0.34;
          rear = Math.sin(u * Math.PI * 0.5);
          surge = -rear * 0.28;
          rotRad = -rear * 0.23; // horse rears back!
        } else if (phase < 0.54) {
          const u = (phase - 0.34) / 0.20;
          const snap = Math.sin(u * Math.PI * 0.5);
          rear = 1 - snap;
          surge = -0.28 + snap * 1.28;
          rotRad = -0.23 + snap * 0.46; // snaps forward to +0.23 rad lance/sword strike!
        } else {
          const u = (phase - 0.54) / 0.46;
          const decay = (1 - u) * (1 - u);
          surge = decay;
          rotRad = 0.23 * decay;
        }
        const fwd = Math.max(0, surge);
        return {
          offsetX: dir.x * surge * 8.2,
          offsetY: dir.y * surge * 3.4 - rear * 7.8 - fwd * 1.8,
          scaleX: 1 + fwd * 0.08 - rear * 0.03,
          scaleY: 1 + rear * 0.068 - fwd * 0.04,
          rotation: faceSign * rotRad,
        };
      }
    }
  }

  if (style === 'siege') {
    switch (animState) {
      case 'idle': {
        const settle = Math.sin(t * 1.2);
        return {
          offsetX: 0,
          offsetY: 0,
          scaleX: 1,
          scaleY: 1 + settle * 0.005,
          rotation: 0,
        };
      }
      case 'walk': {
        // Heavy timber wheel rumble and creaking frame sway
        const rumble = Math.sin(t * 14.0);
        const rock = Math.sin(t * 5.0);
        return {
          offsetX: 0,
          offsetY: -Math.abs(rumble) * 1.4,
          scaleX: 1 - rumble * 0.008,
          scaleY: 1 + rumble * 0.012,
          rotation: rock * 0.024,
        };
      }
      case 'attack':
      case 'gather':
      case 'build': {
        // Sharp backward cannon/catapult recoil kickback + horizontal impact squash, then smooth roll-back into battery
        const phase = (t * 0.92) % 1;
        let load = 0;
        let recoil = 0;
        let squash = 0;
        let kickPitch = 0;
        if (phase < 0.18) {
          // Brief aim/brace tension before firing
          load = Math.sin((phase / 0.18) * Math.PI * 0.5);
        } else if (phase < 0.29) {
          // Explosive backward recoil kickback!
          const u = (phase - 0.18) / 0.11;
          const kick = Math.sin(u * Math.PI * 0.5);
          load = 1 - kick;
          recoil = kick;
          squash = kick;
          kickPitch = kick;
        } else if (phase < 0.44) {
          // Heavy timber carriage rocks & settles after kick
          const u = (phase - 0.29) / 0.15;
          recoil = 1.0 - u * 0.18;
          squash = (1 - u) * (1 - u) * 0.9;
          kickPitch = (1 - u) * Math.cos(u * Math.PI * 1.2);
        } else {
          // Smoothly rolls forward back into firing position
          const u = (phase - 0.44) / 0.56;
          const easeRoll = 1 - (3 * u * u - 2 * u * u * u);
          recoil = 0.82 * easeRoll;
          squash = 0;
          kickPitch = -Math.sin(u * Math.PI) * 0.12;
        }
        return {
          offsetX: -dir.x * recoil * 10.2 + dir.x * load * 1.5,
          offsetY: -dir.y * recoil * 4.4 - Math.max(0, kickPitch) * 2.5,
          scaleX: 1 + load * 0.02 - squash * 0.13,
          scaleY: 1 - load * 0.025 + squash * 0.10,
          rotation: faceSign * (load * 0.025 - kickPitch * 0.14),
        };
      }
    }
  }

  // style === 'animal' (sheep, boar)
  switch (animState) {
    case 'idle': {
      const graze = Math.max(0, Math.sin(t * 1.7));
      return {
        offsetX: dir.x * graze * 0.8,
        offsetY: graze * 1.1,
        scaleX: 1 + graze * 0.02,
        scaleY: 1 - graze * 0.02,
        rotation: faceSign * graze * 0.055,
      };
    }
    case 'walk': {
      const cycle = t * 12.0;
      const hop = Math.abs(Math.sin(cycle));
      return {
        offsetX: 0,
        offsetY: -hop * 3.0,
        scaleX: 1 - hop * 0.02,
        scaleY: 1 + hop * 0.025,
        rotation: Math.sin(cycle) * 0.06,
      };
    }
    case 'attack':
    case 'gather':
    case 'build': {
      const phase = (t * 1.8) % 1;
      const lunge = phase < 0.35 ? -0.35 * (phase / 0.35) : Math.sin(((phase - 0.35) / 0.65) * Math.PI);
      return {
        offsetX: dir.x * lunge * 5.0,
        offsetY: dir.y * lunge * 2.2 - Math.max(0, lunge) * 1.4,
        scaleX: 1 + Math.max(0, lunge) * 0.05,
        scaleY: 1 - Math.max(0, lunge) * 0.03,
        rotation: faceSign * lunge * 0.14,
      };
    }
  }
}

// ============================================================================
// Procedural Isometric Vector Fallbacks — Units
// ============================================================================

function drawHumanoidBase(
  g: Graphics,
  teamColor: number,
  opts: {
    scale: number;
    armorColor: number;
    tunicColor: number;
    helmColor?: number;
    hoodColor?: number;
    plume?: boolean;
    cape?: boolean;
    shield?: 'none' | 'buckler' | 'kite' | 'heater';
    weapon:
      | 'tool'
      | 'staff'
      | 'sword'
      | 'greatsword'
      | 'pike'
      | 'halberd'
      | 'bow'
      | 'longbow'
      | 'crossbow'
      | 'javelin'
      | 'hand_cannon';
  }
): void {
  const s = opts.scale;
  const teamDark = shadeColor(teamColor, 0.72);
  const teamLight = shadeColor(teamColor, 1.2);

  // Crisp subtle ground contact shadow
  g.ellipse(0, 0, 11 * s, 5.5 * s).fill({ color: 0x000000, alpha: 0.28 });

  // Flowing cloak behind torso if enabled
  if (opts.cape) {
    g.poly([-6 * s, -27 * s, -12 * s, -9 * s, -3 * s, -6 * s, 2 * s, -25 * s])
      .fill(teamDark)
      .stroke({ width: 1, color: OUTLINE_DARK, alpha: 0.7 });
  }

  // Boots / legs
  g.roundRect(-5.5 * s, -11 * s, 4.2 * s, 10.5 * s, 1.5 * s)
    .fill(0x3f2d1e)
    .stroke({ width: 0.9, color: OUTLINE_DARK });
  g.roundRect(1.3 * s, -10.5 * s, 4.2 * s, 10 * s, 1.5 * s)
    .fill(0x4f3825)
    .stroke({ width: 0.9, color: OUTLINE_DARK });

  // Torso tunic / cuirass
  g.poly([
    -7 * s, -27 * s,
    7 * s, -27 * s,
    8.2 * s, -11 * s,
    -8.2 * s, -11 * s,
  ])
    .fill(opts.tunicColor)
    .stroke({ width: 1.1, color: OUTLINE_DARK });

  // Armor breastplate / team tabard overlay
  g.poly([
    -5.8 * s, -26.5 * s,
    5.8 * s, -26.5 * s,
    5.2 * s, -14 * s,
    -5.2 * s, -14 * s,
  ])
    .fill(opts.armorColor)
    .stroke({ width: 0.9, color: OUTLINE_DARK, alpha: 0.65 });

  // Team sash / surcoat tabard stripe
  g.poly([
    -3.2 * s, -26 * s,
    3.2 * s, -26 * s,
    4.2 * s, -10.5 * s,
    -4.2 * s, -10.5 * s,
  ]).fill(teamColor);

  // Leather belt
  g.rect(-7.4 * s, -16 * s, 14.8 * s, 2.4 * s).fill(0x472f1c);

  // Head
  g.circle(0, -32.5 * s, 5.2 * s)
    .fill(0xe4bc96)
    .stroke({ width: 1, color: OUTLINE_DARK });

  // Helmet or Hood
  if (opts.helmColor !== undefined) {
    g.poly([
      -6.2 * s, -32.5 * s,
      -5.4 * s, -38.5 * s,
      0, -40.5 * s,
      5.4 * s, -38.5 * s,
      6.2 * s, -32.5 * s,
    ])
      .fill(opts.helmColor)
      .stroke({ width: 1, color: OUTLINE_DARK });
    // Specular helm glint
    g.moveTo(-2.5 * s, -37.5 * s)
      .lineTo(0.5 * s, -39 * s)
      .stroke({ width: 1.4, color: 0xffffff, alpha: 0.55, cap: 'round' });
    if (opts.plume) {
      g.poly([
        0, -40 * s,
        -4 * s, -47 * s,
        3 * s, -45.5 * s,
        4.5 * s, -40.5 * s,
      ])
        .fill(teamLight)
        .stroke({ width: 0.9, color: OUTLINE_DARK });
    }
  } else if (opts.hoodColor !== undefined) {
    g.poly([
      -6.5 * s, -30 * s,
      -5.5 * s, -38 * s,
      0, -39.5 * s,
      5.5 * s, -37.5 * s,
      5.8 * s, -31.5 * s,
    ])
      .fill(opts.hoodColor)
      .stroke({ width: 1, color: OUTLINE_DARK });
  }

  // Weapon (drawn on right/front hand)
  switch (opts.weapon) {
    case 'tool': {
      g.moveTo(6 * s, -16 * s)
        .lineTo(13 * s, -32 * s)
        .stroke({ width: 2.2 * s, color: 0x6f4a2a, cap: 'round' });
      g.poly([10 * s, -34 * s, 16 * s, -31 * s, 14.5 * s, -27.5 * s, 10.5 * s, -30 * s])
        .fill(0x9ea8b2)
        .stroke({ width: 0.9, color: OUTLINE_DARK });
      break;
    }
    case 'staff': {
      g.moveTo(8.5 * s, -2 * s)
        .lineTo(9.5 * s, -42 * s)
        .stroke({ width: 2.2 * s, color: 0x80572a, cap: 'round' });
      g.circle(9.5 * s, -44 * s, 3.2 * s)
        .fill(0xf1c75b)
        .stroke({ width: 0.9, color: OUTLINE_DARK });
      g.moveTo(6.5 * s, -44 * s)
        .lineTo(12.5 * s, -44 * s)
        .stroke({ width: 1.5 * s, color: 0xf1c75b });
      break;
    }
    case 'sword': {
      g.moveTo(7 * s, -20 * s)
        .lineTo(18 * s, -33 * s)
        .stroke({ width: 2.5 * s, color: 0xd8e0e8, cap: 'round' });
      g.moveTo(5.5 * s, -22 * s)
        .lineTo(10.5 * s, -18 * s)
        .stroke({ width: 2.2 * s, color: 0xd4a442, cap: 'round' });
      break;
    }
    case 'greatsword': {
      g.moveTo(5 * s, -19 * s)
        .lineTo(22 * s, -42 * s)
        .stroke({ width: 3.4 * s, color: 0xe6edf4, cap: 'round' });
      g.moveTo(3 * s, -22 * s)
        .lineTo(10.5 * s, -16.5 * s)
        .stroke({ width: 2.8 * s, color: 0xe8bd52, cap: 'round' });
      break;
    }
    case 'pike': {
      g.moveTo(5 * s, -4 * s)
        .lineTo(17 * s, -54 * s)
        .stroke({ width: 2.1 * s, color: 0x6f4b28, cap: 'round' });
      g.poly([16 * s, -53 * s, 19.5 * s, -61 * s, 19.5 * s, -51.5 * s])
        .fill(0xdce4ec)
        .stroke({ width: 0.9, color: OUTLINE_DARK });
      break;
    }
    case 'halberd': {
      g.moveTo(5 * s, -4 * s)
        .lineTo(17 * s, -56 * s)
        .stroke({ width: 2.3 * s, color: 0x664324, cap: 'round' });
      // Axe blade + spike
      g.poly([15.5 * s, -52 * s, 23 * s, -56 * s, 22 * s, -46 * s, 15.5 * s, -47 * s])
        .fill(0xe1e8ef)
        .stroke({ width: 0.9, color: OUTLINE_DARK });
      g.poly([16 * s, -55 * s, 18.5 * s, -63 * s, 19 * s, -55 * s])
        .fill(0xe1e8ef)
        .stroke({ width: 0.9, color: OUTLINE_DARK });
      break;
    }
    case 'bow': {
      // Quiver on back
      g.rect(-9.5 * s, -29 * s, 3.6 * s, 10 * s)
        .fill(0x6e4826)
        .stroke({ width: 0.8, color: OUTLINE_DARK });
      // Curved bow stave
      g.moveTo(7 * s, -36 * s)
        .quadraticCurveTo(17 * s, -23 * s, 7 * s, -12 * s)
        .stroke({ width: 2.2 * s, color: 0x875628, cap: 'round' });
      // Bowstring
      g.moveTo(7 * s, -35 * s)
        .lineTo(7 * s, -13 * s)
        .stroke({ width: 0.9, color: 0xe6decb, alpha: 0.85 });
      break;
    }
    case 'longbow': {
      g.rect(-9.5 * s, -30 * s, 3.8 * s, 11 * s)
        .fill(0x5e3c1e)
        .stroke({ width: 0.8, color: OUTLINE_DARK });
      // Iconic tall English yew longbow taller than the archer
      g.moveTo(8 * s, -46 * s)
        .quadraticCurveTo(19 * s, -24 * s, 8 * s, -4 * s)
        .stroke({ width: 2.5 * s, color: 0x9c652d, cap: 'round' });
      g.moveTo(8 * s, -45 * s)
        .lineTo(8 * s, -5 * s)
        .stroke({ width: 0.9, color: 0xefe8d8, alpha: 0.9 });
      break;
    }
    case 'crossbow': {
      // Horizontal stock + steel prod
      g.moveTo(4 * s, -22 * s)
        .lineTo(17 * s, -20 * s)
        .stroke({ width: 2.6 * s, color: 0x5c3c20, cap: 'round' });
      g.moveTo(13 * s, -28 * s)
        .quadraticCurveTo(18 * s, -21 * s, 13 * s, -14 * s)
        .stroke({ width: 2.2 * s, color: 0xa4b0bc, cap: 'round' });
      break;
    }
    case 'javelin': {
      g.moveTo(-4 * s, -29 * s)
        .lineTo(22 * s, -39 * s)
        .stroke({ width: 1.9 * s, color: 0x7b522c, cap: 'round' });
      g.poly([20 * s, -40 * s, 26 * s, -41 * s, 21 * s, -37 * s]).fill(0xd0d8e0);
      break;
    }
    case 'hand_cannon': {
      // Leather gunpowder bandolier sash & brass powder flask
      g.moveTo(-5.5 * s, -26 * s)
        .lineTo(5.5 * s, -14 * s)
        .stroke({ width: 2.0 * s, color: 0x3f2a18 });
      g.circle(-5.5 * s, -13.5 * s, 2.5 * s)
        .fill(0xc49538)
        .stroke({ width: 0.8, color: OUTLINE_DARK });
      // Heavy oak arquebus/hand-culverin stock
      g.moveTo(-2 * s, -19 * s)
        .lineTo(10 * s, -21.5 * s)
        .stroke({ width: 3.2 * s, color: 0x623d1e, cap: 'round' });
      // Gleaming cast-iron / bronze hand-cannon barrel with flared muzzle
      g.moveTo(6 * s, -21 * s)
        .lineTo(23 * s, -25.5 * s)
        .stroke({ width: 3.6 * s, color: 0x3b4249, cap: 'round' });
      g.moveTo(7 * s, -21.8 * s)
        .lineTo(22 * s, -26 * s)
        .stroke({ width: 1.1 * s, color: 0xa6b2be, alpha: 0.85, cap: 'round' });
      // Brass barrel reinforcement rings & flared muzzle lip
      g.circle(13.5 * s, -23 * s, 2.1 * s).fill(0xd4a644);
      g.circle(23.5 * s, -25.6 * s, 2.5 * s)
        .fill(0x2b3036)
        .stroke({ width: 1.1 * s, color: 0xd4a644 });
      // Glowing slow-match ember cord
      g.circle(9.5 * s, -24.5 * s, 1.8 * s).fill(0xff7722);
      g.circle(9.5 * s, -24.5 * s, 0.9 * s).fill(0xfff099);
      break;
    }
  }

  // Shield (front-left forearm)
  if (opts.shield === 'buckler') {
    g.circle(-7.5 * s, -19 * s, 5.8 * s)
      .fill(teamColor)
      .stroke({ width: 1.4, color: 0x9aa4ae });
    g.circle(-7.5 * s, -19 * s, 1.8 * s).fill(0xe4c25e);
  } else if (opts.shield === 'kite') {
    g.poly([
      -12 * s, -25 * s,
      -4 * s, -25 * s,
      -4.5 * s, -16 * s,
      -8 * s, -10.5 * s,
      -11.5 * s, -16 * s,
    ])
      .fill(teamColor)
      .stroke({ width: 1.4, color: 0xc2ccd6 });
    g.moveTo(-8 * s, -24 * s)
      .lineTo(-8 * s, -12.5 * s)
      .stroke({ width: 1.3, color: 0xf4d47c });
  } else if (opts.shield === 'heater') {
    g.poly([
      -13 * s, -26 * s,
      -3.5 * s, -26 * s,
      -4 * s, -17 * s,
      -8.2 * s, -12 * s,
      -12.5 * s, -17 * s,
    ])
      .fill(teamColor)
      .stroke({ width: 1.6, color: 0xe6c15a });
    g.circle(-8.2 * s, -20 * s, 2.2 * s).fill(0xf7dc84);
  }
}

function drawCavalryBase(
  g: Graphics,
  teamColor: number,
  opts: {
    scale: number;
    mount: 'horse' | 'camel';
    mountColor: number;
    barding: 'none' | 'light' | 'heavy';
    riderArmor: number;
    turban?: boolean;
    plume?: boolean;
    weapon: 'lance' | 'sword' | 'bow' | 'scimitar';
  }
): void {
  const s = opts.scale;
  const mountDark = shadeColor(opts.mountColor, 0.72);
  const teamDark = shadeColor(teamColor, 0.75);

  // Ground shadow
  g.ellipse(0, 0, 18 * s, 8.5 * s).fill({ color: 0x000000, alpha: 0.3 });

  // Mount legs (4 slender legs)
  const legXs = [-11, -5, 5, 11];
  for (let i = 0; i < legXs.length; i++) {
    const lx = legXs[i] * s;
    const h = opts.mount === 'camel' ? 18 * s : 14 * s;
    g.moveTo(lx, -h)
      .lineTo(lx + (i % 2 === 0 ? -1.5 : 1.5) * s, -1 * s)
      .stroke({ width: 2.8 * s, color: i % 2 === 0 ? mountDark : opts.mountColor, cap: 'round' });
  }

  // Mount body
  const bodyY = opts.mount === 'camel' ? -22 * s : -19 * s;
  g.ellipse(0, bodyY, 15 * s, 7.5 * s)
    .fill(opts.mountColor)
    .stroke({ width: 1.2, color: OUTLINE_DARK });

  if (opts.mount === 'camel') {
    // Camel hump + curved S-neck
    g.ellipse(-1 * s, bodyY - 5.5 * s, 6.8 * s, 5.2 * s)
      .fill(opts.mountColor)
      .stroke({ width: 1, color: OUTLINE_DARK });
    g.poly([
      9 * s, bodyY - 2 * s,
      15 * s, bodyY - 6 * s,
      18.5 * s, bodyY - 16 * s,
      23 * s, bodyY - 14.5 * s,
      21 * s, bodyY - 10 * s,
      16 * s, bodyY - 1 * s,
      11 * s, bodyY + 3 * s,
    ])
      .fill(opts.mountColor)
      .stroke({ width: 1.1, color: OUTLINE_DARK });
  } else {
    // Horse neck, head & tail
    g.poly([
      -13 * s, bodyY - 1 * s,
      -19 * s, bodyY + 6 * s,
      -16.5 * s, bodyY + 8 * s,
      -12 * s, bodyY + 2 * s,
    ]).fill(mountDark);
    g.poly([
      9 * s, bodyY - 3 * s,
      15.5 * s, bodyY - 15 * s,
      21.5 * s, bodyY - 11.5 * s,
      19.5 * s, bodyY - 8 * s,
      14.5 * s, bodyY - 8 * s,
      12 * s, bodyY + 2 * s,
    ])
      .fill(opts.mountColor)
      .stroke({ width: 1.1, color: OUTLINE_DARK });
  }

  // Saddlecloth / barding in team colors
  if (opts.barding === 'heavy') {
    g.poly([
      -14 * s, bodyY - 4 * s,
      14 * s, bodyY - 4 * s,
      15 * s, bodyY + 8.5 * s,
      -15 * s, bodyY + 8.5 * s,
    ])
      .fill(teamColor)
      .stroke({ width: 1.3, color: 0xe6c15a });
    // Horizontal armor plate band
    g.moveTo(-13.5 * s, bodyY + 1 * s)
      .lineTo(13.5 * s, bodyY + 1 * s)
      .stroke({ width: 2.2 * s, color: 0xbac4ce });
  } else if (opts.barding === 'light') {
    g.poly([
      -9 * s, bodyY - 5 * s,
      9 * s, bodyY - 5 * s,
      10 * s, bodyY + 5 * s,
      -10 * s, bodyY + 5 * s,
    ])
      .fill(teamColor)
      .stroke({ width: 1, color: OUTLINE_DARK });
  } else {
    g.roundRect(-6 * s, bodyY - 5 * s, 12 * s, 7 * s, 2 * s)
      .fill(teamDark)
      .stroke({ width: 0.9, color: OUTLINE_DARK });
  }

  // Rider torso & head
  const ry = bodyY - 7 * s;
  g.poly([-5.5 * s, ry - 14 * s, 5.5 * s, ry - 14 * s, 6 * s, ry + 1 * s, -6 * s, ry + 1 * s])
    .fill(opts.riderArmor)
    .stroke({ width: 1.1, color: OUTLINE_DARK });
  g.rect(-2.5 * s, ry - 13.5 * s, 5 * s, 13 * s).fill(teamColor);

  g.circle(0, ry - 19 * s, 4.5 * s)
    .fill(0xe4bc96)
    .stroke({ width: 1, color: OUTLINE_DARK });

  if (opts.turban) {
    g.ellipse(0, ry - 22 * s, 5.8 * s, 4.2 * s)
      .fill(0xf2ece0)
      .stroke({ width: 1, color: OUTLINE_DARK });
    g.ellipse(0, ry - 22.5 * s, 3.2 * s, 2.2 * s).fill(teamColor);
  } else {
    g.poly([
      -5.2 * s, ry - 19.5 * s,
      -4.5 * s, ry - 24.5 * s,
      0, ry - 26.5 * s,
      4.5 * s, ry - 24.5 * s,
      5.2 * s, ry - 19.5 * s,
    ])
      .fill(opts.riderArmor)
      .stroke({ width: 1, color: OUTLINE_DARK });
  }

  if (opts.plume) {
    g.poly([0, ry - 26 * s, -5 * s, ry - 32 * s, 2.5 * s, ry - 30.5 * s, 3.5 * s, ry - 26 * s])
      .fill(shadeColor(teamColor, 1.25))
      .stroke({ width: 0.8, color: OUTLINE_DARK });
  }

  // Rider weapon
  if (opts.weapon === 'lance') {
    g.moveTo(-4 * s, ry - 5 * s)
      .lineTo(25 * s, ry - 28 * s)
      .stroke({ width: 2.3 * s, color: 0x704a26, cap: 'round' });
    g.poly([22 * s, ry - 26 * s, 28 * s, ry - 31 * s, 24.5 * s, ry - 24 * s]).fill(0xe0e8f0);
    // Small lance pennant
    g.poly([15 * s, ry - 20 * s, 20 * s, ry - 17 * s, 14 * s, ry - 15 * s]).fill(teamColor);
  } else if (opts.weapon === 'sword') {
    g.moveTo(5 * s, ry - 8 * s)
      .lineTo(18 * s, ry - 22 * s)
      .stroke({ width: 2.4 * s, color: 0xe2eaf2, cap: 'round' });
  } else if (opts.weapon === 'bow') {
    g.moveTo(7 * s, ry - 22 * s)
      .quadraticCurveTo(16 * s, ry - 11 * s, 7 * s, ry - 2 * s)
      .stroke({ width: 2.1 * s, color: 0x8d5a2b, cap: 'round' });
    g.moveTo(7 * s, ry - 21 * s)
      .lineTo(7 * s, ry - 3 * s)
      .stroke({ width: 0.9, color: 0xefe7d6 });
  } else if (opts.weapon === 'scimitar') {
    g.moveTo(5 * s, ry - 10 * s)
      .quadraticCurveTo(17 * s, ry - 17 * s, 13 * s, ry - 29 * s)
      .stroke({ width: 2.8 * s, color: 0xf0f4f8, cap: 'round' });
  }
}

function drawSiegeFallback(
  g: Graphics,
  unitType:
    | 'trade_cart'
    | 'battering_ram'
    | 'capped_ram'
    | 'mangonel'
    | 'onager'
    | 'scorpion'
    | 'bombard_cannon'
    | 'trebuchet',
  teamColor: number
): void {
  const wood = 0x7e552e;
  const woodDark = 0x56381c;
  const woodLight = 0x9f6f3f;
  const iron = 0x5c6670;

  if (unitType === 'trade_cart') {
    g.ellipse(0, 0, 22, 10).fill({ color: 0x000000, alpha: 0.28 });
    // Cart chassis
    drawIsoBox(g, -4, -6, 0.34, 0.22, 11, woodLight, wood, woodDark);
    // Arched team-colored canvas cover
    g.roundRect(-18, -32, 24, 16, 8)
      .fill(0xece2cc)
      .stroke({ width: 1.2, color: OUTLINE_DARK });
    g.rect(-12, -31.5, 12, 15).fill(teamColor);
    // Spoked wooden wheels
    g.circle(-10, -5, 7).fill(woodDark).stroke({ width: 2, color: woodLight });
    g.circle(4, -2, 7).fill(woodDark).stroke({ width: 2, color: woodLight });
    // Draft horse/donkey shafts ahead
    g.moveTo(8, -10).lineTo(22, -6).stroke({ width: 2, color: woodDark });
    g.ellipse(19, -11, 7, 4.5).fill(0x8c6745).stroke({ width: 1, color: OUTLINE_DARK });
    return;
  }

  if (unitType === 'battering_ram' || unitType === 'capped_ram') {
    const capped = unitType === 'capped_ram';
    g.ellipse(0, 0, 28, 13).fill({ color: 0x000000, alpha: 0.32 });
    // Heavy wheels
    g.circle(-14, -4, 6.5).fill(woodDark).stroke({ width: 2, color: iron });
    g.circle(10, -1, 6.5).fill(woodDark).stroke({ width: 2, color: iron });
    // Protective A-frame roofed shed
    const roofLit = capped ? 0x7a8590 : woodLight;
    const roofShade = capped ? 0x515b64 : woodDark;
    drawIsoBox(g, 0, -4, 0.44, 0.26, 12, roofLit, wood, woodDark);
    drawIsoPitchedRoof(g, 0, -4, 0.44, 0.26, 12, 15, roofLit, roofShade, capped ? 0x626c76 : wood, true);
    // Protruding iron-capped ram head
    g.moveTo(14, -12).lineTo(29, -6).stroke({ width: 5.5, color: woodDark, cap: 'round' });
    g.circle(29, -6, 4.2).fill(0x9ca8b4).stroke({ width: 1.2, color: OUTLINE_DARK });
    // Team shields mounted on flank
    g.circle(-6, -10, 4.5).fill(teamColor).stroke({ width: 1.2, color: 0xe2c060 });
    g.circle(5, -7, 4.5).fill(teamColor).stroke({ width: 1.2, color: 0xe2c060 });
    return;
  }

  if (unitType === 'mangonel' || unitType === 'onager') {
    const heavy = unitType === 'onager';
    const sc = heavy ? 1.08 : 1.0;
    g.ellipse(0, 0, 26 * sc, 12 * sc).fill({ color: 0x000000, alpha: 0.32 });
    // Timber frame & wheels
    drawIsoBox(g, 0, -4, 0.38 * sc, 0.28 * sc, 10 * sc, woodLight, wood, woodDark);
    g.circle(-13 * sc, -4, 6.5 * sc).fill(woodDark).stroke({ width: 2, color: heavy ? iron : woodLight });
    g.circle(11 * sc, 0, 6.5 * sc).fill(woodDark).stroke({ width: 2, color: heavy ? iron : woodLight });
    // Vertical cross-frame uprights
    g.moveTo(-4 * sc, -13 * sc).lineTo(-4 * sc, -34 * sc).stroke({ width: 3.4 * sc, color: woodDark });
    g.moveTo(8 * sc, -11 * sc).lineTo(8 * sc, -32 * sc).stroke({ width: 3.4 * sc, color: wood });
    g.moveTo(-6 * sc, -32 * sc).lineTo(10 * sc, -30 * sc).stroke({ width: 3.6 * sc, color: heavy ? iron : woodLight });
    // Throwing arm + boulder cup
    g.moveTo(2 * sc, -16 * sc).lineTo(-16 * sc, -42 * sc).stroke({ width: 3.2 * sc, color: woodLight, cap: 'round' });
    g.circle(-17 * sc, -43 * sc, 5.2 * sc).fill(0x889199).stroke({ width: 1.1, color: OUTLINE_DARK });
    drawTeamBanner(g, 8 * sc, -30 * sc, 14, teamColor, 11, 6);
    return;
  }

  if (unitType === 'scorpion') {
    g.ellipse(0, 0, 22, 10).fill({ color: 0x000000, alpha: 0.3 });
    g.circle(-10, -4, 6).fill(woodDark).stroke({ width: 1.8, color: woodLight });
    g.circle(8, -1, 6).fill(woodDark).stroke({ width: 1.8, color: woodLight });
    // Torsion ballista chassis
    drawIsoBox(g, 0, -5, 0.32, 0.18, 9, woodLight, wood, woodDark);
    // Horizontal bow arms
    g.moveTo(4, -23).lineTo(22, -13).stroke({ width: 3, color: woodDark, cap: 'round' });
    g.moveTo(4, -23).lineTo(-10, -14).stroke({ width: 2.4, color: 0xe6dec8 });
    g.moveTo(22, -13).lineTo(-10, -14).stroke({ width: 1.3, color: 0xe6dec8 });
    // Heavy iron bolt
    g.moveTo(-10, -14).lineTo(24, -19).stroke({ width: 2.4, color: 0xd0d8e0, cap: 'round' });
    g.poly([22, -21, 28, -20, 23, -17]).fill(0xeaf0f6);
    g.rect(-6, -15, 8, 5).fill(teamColor);
    return;
  }

  if (unitType === 'bombard_cannon') {
    // Authentic Imperial Age Bombard Cannon — heavy wheeled oak gun carriage & gleaming bronze/iron barrel
    g.ellipse(0, 1, 28, 13).fill({ color: 0x000000, alpha: 0.34 });

    // Rear spoked iron-rimmed artillery wheel (behind carriage)
    g.circle(-7, -14, 9.5)
      .fill(0x3a2818)
      .stroke({ width: 2.5, color: 0x4b535c });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.moveTo(-7, -14)
        .lineTo(-7 + Math.cos(a) * 8.5, -14 + Math.sin(a) * 8.5)
        .stroke({ width: 1.3, color: wood });
    }

    // Heavy oak gun carriage trail beams & iron trail spade
    g.poly([-26, -3, -18, -9, 10, -15, 13, -8, -16, 1, -26, 2])
      .fill(wood)
      .stroke({ width: 1.3, color: OUTLINE_DARK });
    g.poly([-27, -2, -23, -3, -22, 3, -28, 2])
      .fill(iron)
      .stroke({ width: 1.0, color: OUTLINE_DARK });
    drawIsoBox(g, 0, -5, 0.34, 0.2, 9, woodLight, wood, woodDark);

    // Massive cast-iron & brass-hooped bombard barrel angled forward-upward
    g.poly([-14, -22, 23, -34, 26, -24, -12, -13])
      .fill(0x2f353c)
      .stroke({ width: 1.5, color: OUTLINE_DARK });
    // Specular metallic highlight ridge along top of barrel
    g.moveTo(-11, -20.5)
      .lineTo(22, -31.5)
      .stroke({ width: 2.4, color: 0x8f9ca8, alpha: 0.85, cap: 'round' });
    // Ornate golden-brass reinforcement hoops around barrel
    for (const frac of [0.18, 0.52, 0.84]) {
      const bx = -13 + 37 * frac;
      const by = -18 - 11.5 * frac;
      g.moveTo(bx - 1.5, by - 5.2)
        .lineTo(bx + 1.5, by + 5.2)
        .stroke({ width: 2.6, color: 0xd9aa44, cap: 'round' });
    }
    // Breech cascabel knob
    g.circle(-16, -17, 3.6)
      .fill(0xc49532)
      .stroke({ width: 1.1, color: OUTLINE_DARK });
    // Flared cannon muzzle & dark bore
    g.ellipse(25, -29, 3.6, 5.8)
      .fill(0x16191d)
      .stroke({ width: 2.0, color: 0xd9aa44 });

    // Foreground spoked heavy artillery wheel
    g.circle(3, -7, 11)
      .fill(0x4a311c)
      .stroke({ width: 2.8, color: 0x56606b });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      g.moveTo(3, -7)
        .lineTo(3 + Math.cos(a) * 10, -7 + Math.sin(a) * 10)
        .stroke({ width: 1.7, color: woodLight });
    }
    g.circle(3, -7, 3.2)
      .fill(0xc99c3c)
      .stroke({ width: 1.1, color: OUTLINE_DARK });

    // Stacked iron cannonballs + team heraldic carriage shield & pennant
    g.circle(-16, -1, 3.0).fill(0x23272c).stroke({ width: 0.8, color: 0x778492 });
    g.circle(-11, 0, 3.0).fill(0x23272c).stroke({ width: 0.8, color: 0x778492 });
    g.circle(-13.5, -4, 3.0).fill(0x2d333a).stroke({ width: 0.8, color: 0x8d9aa8 });
    g.poly([-8, -14, -1, -14, -1.5, -9, -4.5, -6, -7.5, -9])
      .fill(teamColor)
      .stroke({ width: 1.0, color: 0xf2d178 });
    drawTeamBanner(g, -11, -18, 17, teamColor, 13, 7);
    return;
  }

  // Trebuchet — iconic towering A-frame medieval siege engine
  g.ellipse(0, 0, 34, 15).fill({ color: 0x000000, alpha: 0.34 });
  // Base timber runners
  drawIsoBox(g, 0, -2, 0.56, 0.34, 6, woodLight, wood, woodDark);
  // Towering A-frame trusses
  g.moveTo(-22, -6).lineTo(0, -54).lineTo(20, -4).stroke({ width: 4, color: woodDark, join: 'round' });
  g.moveTo(-14, -4).lineTo(0, -54).lineTo(12, -2).stroke({ width: 3, color: woodLight, join: 'round' });
  // Heavy hanging counterweight basket
  g.poly([-9, -30, 5, -30, 7, -14, -11, -14])
    .fill(0x6d675f)
    .stroke({ width: 1.5, color: woodDark });
  // Long diagonal throwing arm soaring high
  g.moveTo(-8, -32).lineTo(22, -78).stroke({ width: 3.8, color: woodLight, cap: 'round' });
  // Sling rope & stone
  g.moveTo(22, -78).lineTo(28, -58).stroke({ width: 1.3, color: 0xdccfae });
  g.circle(28, -56, 4.5).fill(0x8b949e).stroke({ width: 1, color: OUTLINE_DARK });
  drawTeamBanner(g, 0, -54, 18, teamColor, 14, 7);
}

/**
 * Create a crisp, recognizable PixiJS v8 isometric vector fallback Graphic for any `UnitTypeId`.
 * Origin `(0, 0)` is the unit's ground foot contact point.
 */
export function createFallbackUnitGraphic(
  unitType: UnitTypeId,
  teamColorHex: string | number
): Graphics {
  const g = new Graphics();
  const team = parseColor(teamColorHex);

  switch (unitType) {
    case 'villager':
      drawHumanoidBase(g, team, {
        scale: 0.94,
        armorColor: 0x8f7458,
        tunicColor: 0x9b8266,
        hoodColor: 0x7b5f42,
        shield: 'none',
        weapon: 'tool',
      });
      break;
    case 'monk':
      drawHumanoidBase(g, team, {
        scale: 0.98,
        armorColor: 0x6c4c34,
        tunicColor: 0x5c3e29,
        hoodColor: 0x62432c,
        cape: true,
        shield: 'none',
        weapon: 'staff',
      });
      break;
    case 'trade_cart':
    case 'battering_ram':
    case 'capped_ram':
    case 'mangonel':
    case 'onager':
    case 'scorpion':
    case 'bombard_cannon':
    case 'trebuchet':
      drawSiegeFallback(g, unitType, team);
      break;
    case 'hand_cannoneer':
      drawHumanoidBase(g, team, {
        scale: 1.04,
        armorColor: 0x737d87,
        tunicColor: 0x4c433b,
        helmColor: 0x9aa6b2,
        plume: true,
        cape: false,
        shield: 'none',
        weapon: 'hand_cannon',
      });
      break;
    case 'militia':
      drawHumanoidBase(g, team, {
        scale: 0.96,
        armorColor: 0x7c6852,
        tunicColor: 0x6f5a44,
        helmColor: 0x7b838b,
        shield: 'buckler',
        weapon: 'sword',
      });
      break;
    case 'man_at_arms':
      drawHumanoidBase(g, team, {
        scale: 1.0,
        armorColor: 0x8e98a2,
        tunicColor: 0x6a5c4e,
        helmColor: 0x9aa4ae,
        shield: 'kite',
        weapon: 'sword',
      });
      break;
    case 'long_swordsman':
      drawHumanoidBase(g, team, {
        scale: 1.05,
        armorColor: 0xa4aeb8,
        tunicColor: 0x5c646c,
        helmColor: 0xb2bcc6,
        shield: 'kite',
        weapon: 'sword',
      });
      break;
    case 'two_handed_swordsman':
      drawHumanoidBase(g, team, {
        scale: 1.1,
        armorColor: 0xb6c0ca,
        tunicColor: 0x525a62,
        helmColor: 0xc4ced8,
        cape: true,
        shield: 'none',
        weapon: 'greatsword',
      });
      break;
    case 'champion':
      drawHumanoidBase(g, team, {
        scale: 1.14,
        armorColor: 0xc8d2dc,
        tunicColor: 0x4b535c,
        helmColor: 0xd8e2ec,
        plume: true,
        cape: true,
        shield: 'heater',
        weapon: 'greatsword',
      });
      break;
    case 'spearman':
      drawHumanoidBase(g, team, {
        scale: 0.96,
        armorColor: 0x83725e,
        tunicColor: 0x6e5d4a,
        helmColor: 0x8f99a3,
        shield: 'none',
        weapon: 'pike',
      });
      break;
    case 'pikeman':
      drawHumanoidBase(g, team, {
        scale: 1.02,
        armorColor: 0x9ea8b2,
        tunicColor: 0x626b73,
        helmColor: 0xb0bac4,
        shield: 'none',
        weapon: 'pike',
      });
      break;
    case 'halberdier':
      drawHumanoidBase(g, team, {
        scale: 1.08,
        armorColor: 0xb8c2cc,
        tunicColor: 0x545d66,
        helmColor: 0xc8d2dc,
        plume: true,
        shield: 'none',
        weapon: 'halberd',
      });
      break;
    case 'archer':
      drawHumanoidBase(g, team, {
        scale: 0.96,
        armorColor: 0x64784d,
        tunicColor: 0x556740,
        hoodColor: 0x54683e,
        shield: 'none',
        weapon: 'bow',
      });
      break;
    case 'crossbowman':
      drawHumanoidBase(g, team, {
        scale: 1.0,
        armorColor: 0x7d8a7e,
        tunicColor: 0x5c695e,
        helmColor: 0x9ba5af,
        shield: 'none',
        weapon: 'crossbow',
      });
      break;
    case 'arbalester':
      drawHumanoidBase(g, team, {
        scale: 1.06,
        armorColor: 0x9ca8b4,
        tunicColor: 0x55606a,
        helmColor: 0xbac4ce,
        plume: true,
        shield: 'none',
        weapon: 'crossbow',
      });
      break;
    case 'skirmisher':
      drawHumanoidBase(g, team, {
        scale: 0.96,
        armorColor: 0x826f55,
        tunicColor: 0x6f5c43,
        helmColor: 0x878f98,
        shield: 'buckler',
        weapon: 'javelin',
      });
      break;
    case 'elite_skirmisher':
      drawHumanoidBase(g, team, {
        scale: 1.03,
        armorColor: 0x9ba5af,
        tunicColor: 0x655a4c,
        helmColor: 0xb4bec8,
        plume: true,
        shield: 'kite',
        weapon: 'javelin',
      });
      break;
    case 'longbowman':
      drawHumanoidBase(g, team, {
        scale: 1.04,
        armorColor: 0x476a43,
        tunicColor: 0x3b5938,
        hoodColor: 0x3a5c36,
        cape: true,
        shield: 'none',
        weapon: 'longbow',
      });
      break;
    case 'elite_longbowman':
      drawHumanoidBase(g, team, {
        scale: 1.1,
        armorColor: 0x537a4e,
        tunicColor: 0x3e5e3a,
        helmColor: 0xaab4be,
        plume: true,
        cape: true,
        shield: 'none',
        weapon: 'longbow',
      });
      break;
    case 'scout_cavalry':
      drawCavalryBase(g, team, {
        scale: 0.96,
        mount: 'horse',
        mountColor: 0x8d5f39,
        barding: 'none',
        riderArmor: 0x7b6955,
        weapon: 'sword',
      });
      break;
    case 'light_cavalry':
      drawCavalryBase(g, team, {
        scale: 1.02,
        mount: 'horse',
        mountColor: 0x7c5030,
        barding: 'light',
        riderArmor: 0x9da7b1,
        plume: true,
        weapon: 'sword',
      });
      break;
    case 'knight':
      drawCavalryBase(g, team, {
        scale: 1.08,
        mount: 'horse',
        mountColor: 0x6c462b,
        barding: 'heavy',
        riderArmor: 0xbac4ce,
        plume: true,
        weapon: 'lance',
      });
      break;
    case 'cavalier':
      drawCavalryBase(g, team, {
        scale: 1.15,
        mount: 'horse',
        mountColor: 0x54351e,
        barding: 'heavy',
        riderArmor: 0xd4dee8,
        plume: true,
        weapon: 'lance',
      });
      break;
    case 'cavalry_archer':
      drawCavalryBase(g, team, {
        scale: 1.0,
        mount: 'horse',
        mountColor: 0x9c6e44,
        barding: 'light',
        riderArmor: 0x7e6d57,
        weapon: 'bow',
      });
      break;
    case 'heavy_cavalry_archer':
      drawCavalryBase(g, team, {
        scale: 1.08,
        mount: 'horse',
        mountColor: 0x865934,
        barding: 'light',
        riderArmor: 0xa8b2bc,
        plume: true,
        weapon: 'bow',
      });
      break;
    case 'camel_rider':
      drawCavalryBase(g, team, {
        scale: 1.05,
        mount: 'camel',
        mountColor: 0xc29e68,
        barding: 'light',
        riderArmor: 0x99876d,
        turban: true,
        weapon: 'lance',
      });
      break;
    case 'heavy_camel_rider':
      drawCavalryBase(g, team, {
        scale: 1.12,
        mount: 'camel',
        mountColor: 0xb8925a,
        barding: 'heavy',
        riderArmor: 0xb8c0c8,
        turban: true,
        weapon: 'lance',
      });
      break;
    case 'mameluke':
      drawCavalryBase(g, team, {
        scale: 1.12,
        mount: 'camel',
        mountColor: 0xc8a46c,
        barding: 'heavy',
        riderArmor: 0xc8b27c,
        turban: true,
        plume: true,
        weapon: 'scimitar',
      });
      break;
    case 'elite_mameluke':
      drawCavalryBase(g, team, {
        scale: 1.18,
        mount: 'camel',
        mountColor: 0xd2ae74,
        barding: 'heavy',
        riderArmor: 0xe2cc86,
        turban: true,
        plume: true,
        weapon: 'scimitar',
      });
      break;
  }

  return g;
}

// ============================================================================
// Procedural Isometric Vector Fallbacks — Buildings
// ============================================================================

interface ArchPalette {
  plaza: number;
  wallTop: number;
  wallLit: number;
  wallShade: number;
  stoneTop: number;
  stoneLit: number;
  stoneShade: number;
  roofLit: number;
  roofShade: number;
  timber: number;
  dome: number;
}

function getArchPalette(arch: ArchStyle, teamColor: number): ArchPalette {
  if (arch === 'middle_east') {
    return {
      plaza: 0xc8b087,
      wallTop: 0xdfd0b2,
      wallLit: 0xd9c29c,
      wallShade: 0xb59a72,
      stoneTop: 0xd1bd98,
      stoneLit: 0xc7af86,
      stoneShade: 0x9e855f,
      roofLit: blendColor(0xc98b4b, teamColor, 0.25),
      roofShade: blendColor(0x9a6331, teamColor, 0.25),
      timber: 0x6f4b28,
      dome: blendColor(0xdeb962, teamColor, 0.22),
    };
  }
  return {
    plaza: 0x9d9484,
    wallTop: 0xd9d2c4,
    wallLit: 0xd8cdb8,
    wallShade: 0xb2a58f,
    stoneTop: 0xaab1b8,
    stoneLit: 0x959da5,
    stoneShade: 0x6f7780,
    roofLit: blendColor(0x9c4d35, teamColor, 0.22),
    roofShade: blendColor(0x6e3222, teamColor, 0.22),
    timber: 0x5c3c22,
    dome: blendColor(0x647a91, teamColor, 0.3),
  };
}

/**
 * Create an attractive, authentic PixiJS v8 isometric medieval fallback Graphic for any `BuildingTypeId`.
 * Origin `(0, 0)` is the isometric center of the `size x size` tile footprint diamond.
 */
export function createFallbackBuildingGraphic(
  buildingType: BuildingTypeId,
  arch: ArchStyle,
  size: number,
  teamColorHex: string | number
): Graphics {
  const g = new Graphics();
  const team = parseColor(teamColorHex);
  const teamLit = shadeColor(team, 1.15);
  const teamShade = shadeColor(team, 0.72);
  const pal = getArchPalette(arch, team);
  const half = Math.max(0.5, size * 0.5);
  const isEast = arch === 'middle_east';

  // Special ground-level or wall buildings skip standard heavy stone plaza
  if (buildingType === 'farm') {
    // Fertile plowed loam diamond
    drawIsoDiamond(g, 0, 0, half * 0.94, half * 0.94, 0x6b4c2d, 1, 0x4b341c, 1.4);
    drawIsoDiamond(g, 0, 0, half * 0.86, half * 0.86, 0x5a3e23, 1);

    // Alternating golden wheat & green sprout furrows along the isometric diagonal
    const rows = 7;
    for (let i = 0; i < rows; i++) {
      const frac = -0.76 + (i / (rows - 1)) * 1.52;
      const u = frac * half;
      const [x1, y1] = isoOffset(0, 0, u, -half * 0.78);
      const [x2, y2] = isoOffset(0, 0, u, half * 0.78);
      g.moveTo(x1, y1)
        .lineTo(x2, y2)
        .stroke({ width: 5.5, color: i % 2 === 0 ? 0xc29e3f : 0x7b983b, alpha: 0.88, cap: 'round' });
      g.moveTo(x1, y1 - 1.5)
        .lineTo(x2, y2 - 1.5)
        .stroke({ width: 2.2, color: i % 2 === 0 ? 0xe4c661 : 0x9bb851, alpha: 0.75, cap: 'round' });
    }

    // Perimeter corner fence posts
    const corners: [number, number][] = [
      isoOffset(0, 0, -half * 0.88, -half * 0.88),
      isoOffset(0, 0, half * 0.88, -half * 0.88),
      isoOffset(0, 0, half * 0.88, half * 0.88),
      isoOffset(0, 0, -half * 0.88, half * 0.88),
    ];
    for (const [px, py] of corners) {
      g.moveTo(px, py).lineTo(px, py - 9).stroke({ width: 2.6, color: 0x6b4724, cap: 'round' });
    }
    return g;
  }

  if (buildingType === 'palisade_wall') {
    // Earth berm base
    drawIsoDiamond(g, 0, 0, 0.44, 0.44, 0x5b4a33, 0.75);
    // Row of sharpened wooden palisade logs
    const posts = 6;
    for (let i = 0; i < posts; i++) {
      const t = -0.36 + (i / (posts - 1)) * 0.72;
      const [px, py] = isoOffset(0, 0, t, 0);
      const h = 28 + (i % 2) * 3;
      g.poly([px - 4, py, px - 4, py - h + 6, px, py - h, px + 4, py - h + 6, px + 4, py])
        .fill(i % 2 === 0 ? 0x8a5d32 : 0x764e29)
        .stroke({ width: 1, color: OUTLINE_DARK });
    }
    // Horizontal lashed crossbeam
    const [lx1, ly1] = isoOffset(0, 0, -0.4, 0, 14);
    const [lx2, ly2] = isoOffset(0, 0, 0.4, 0, 14);
    g.moveTo(lx1, ly1).lineTo(lx2, ly2).stroke({ width: 3.5, color: 0x593a1d });
    return g;
  }

  if (buildingType === 'stone_wall') {
    drawIsoDiamond(g, 0, 0, 0.48, 0.48, 0x000000, 0.24);
    drawIsoBox(g, 0, 0, 0.45, 0.45, 34, pal.stoneTop, pal.stoneLit, pal.stoneShade);
    drawIsoBattlements(g, 0, 0, 0.45, 0.45, 34, 7, pal.stoneLit, pal.stoneShade, 2);
    // Small team crest on front-left face
    const [fx, fy] = isoOffset(0, 0, 0, 0.46, 17);
    g.circle(fx, fy, 4.5).fill(team).stroke({ width: 1, color: 0xe6c462 });
    return g;
  }

  if (buildingType === 'outpost') {
    drawIsoDiamond(g, 0, 0, 0.42, 0.42, 0x000000, 0.26);
    // Four tall splayed timber tripod legs
    const [nx, ny] = isoOffset(0, 0, -0.25, -0.25);
    const [ex, ey] = isoOffset(0, 0, 0.25, -0.25);
    const [sx, sy] = isoOffset(0, 0, 0.25, 0.25);
    const [wx, wy] = isoOffset(0, 0, -0.25, 0.25);
    const deckZ = 48;
    g.moveTo(nx, ny).lineTo(nx * 0.55, ny - deckZ).stroke({ width: 2.6, color: 0x56381c });
    g.moveTo(ex, ey).lineTo(ex * 0.55, ey - deckZ).stroke({ width: 2.8, color: 0x6d4724 });
    g.moveTo(wx, wy).lineTo(wx * 0.55, wy - deckZ).stroke({ width: 2.8, color: 0x7e552e });
    g.moveTo(sx, sy).lineTo(sx * 0.55, sy - deckZ).stroke({ width: 3.0, color: 0x8a5e34 });
    // Cross-bracing
    g.moveTo(wx * 0.8, wy - 16).lineTo(sx * 0.7, sy - 34).stroke({ width: 1.5, color: 0x624020 });
    g.moveTo(sx * 0.8, sy - 16).lineTo(ex * 0.7, ey - 34).stroke({ width: 1.5, color: 0x57371a });
    // Crow's-nest deck
    drawIsoBox(g, 0, 0, 0.24, 0.24, 11, 0x9c6e3e, 0x855a30, 0x644222, deckZ);
    drawTeamBanner(g, 0, -deckZ - 11, 18, team, 13, 7);
    return g;
  }

  // Ground shadow + paved foundation diamond for regular buildings
  drawIsoDiamond(g, 0, 4, half * 0.98, half * 0.98, 0x000000, 0.24);
  drawIsoDiamond(g, 0, 0, half * 0.94, half * 0.94, pal.plaza, 0.92, OUTLINE_SOFT, 1.2);

  switch (buildingType) {
    case 'watch_tower':
    case 'guard_tower':
    case 'keep': {
      const tier = buildingType === 'watch_tower' ? 0 : buildingType === 'guard_tower' ? 1 : 2;
      const shaftH = 56 + tier * 16;
      const baseExt = 0.36 + tier * 0.04;
      // Plinth + tall stone shaft
      drawIsoBox(g, 0, 0, baseExt + 0.06, baseExt + 0.06, 12, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      drawIsoBox(g, 0, 0, baseExt, baseExt, shaftH, pal.stoneTop, pal.stoneLit, pal.stoneShade, 12);
      // Corbeled overhanging gallery
      const galleryZ = 12 + shaftH;
      drawIsoBox(
        g,
        0,
        0,
        baseExt + 0.06,
        baseExt + 0.06,
        11,
        pal.stoneTop,
        shadeColor(pal.stoneLit, 1.05),
        pal.stoneShade,
        galleryZ
      );
      drawIsoBattlements(g, 0, 0, baseExt + 0.06, baseExt + 0.06, galleryZ + 11, 6, pal.stoneLit, pal.stoneShade, 3);
      // Arrow slits
      const [slx, sly] = isoOffset(0, 0, 0, baseExt + 0.01, 36 + tier * 8);
      const [srx, sry] = isoOffset(0, 0, baseExt + 0.01, 0, 36 + tier * 8);
      g.rect(slx - 1.5, sly - 7, 3, 12).fill(0x1f1914);
      g.rect(srx - 1.5, sry - 7, 3, 12).fill(0x1a1510);

      if (tier >= 2) {
        if (isEast) {
          drawIsoDome(g, 0, -galleryZ - 14, 15, pal.dome);
        } else {
          drawIsoPyramidRoof(g, 0, 0, baseExt + 0.02, baseExt + 0.02, galleryZ + 11, 24, teamLit, teamShade);
        }
      }
      drawTeamBanner(g, 0, -galleryZ - (tier >= 2 ? 32 : 13), 18, team, 14, 7);
      break;
    }

    case 'bombard_tower': {
      // Imposing thick-walled Imperial Bombard Tower crowned with a heavy brass-ringed cannon turret
      const baseExt = 0.46;
      const shaftH = 78;
      // Heavy sloped stone plinth
      drawIsoBox(g, 0, 0, baseExt + 0.08, baseExt + 0.08, 16, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      // Thick fortified lower & upper masonry shaft with dark iron-bolted collar band
      drawIsoBox(g, 0, 0, baseExt, baseExt, shaftH, pal.stoneTop, pal.stoneLit, pal.stoneShade, 16);
      drawIsoBox(
        g,
        0,
        0,
        baseExt + 0.03,
        baseExt + 0.03,
        6,
        0x525a62,
        0x5e6770,
        0x3b4249,
        16 + shaftH * 0.52
      );
      // Wide corbeled artillery gallery parapet
      const galleryZ = 16 + shaftH;
      drawIsoBox(
        g,
        0,
        0,
        baseExt + 0.08,
        baseExt + 0.08,
        13,
        pal.stoneTop,
        shadeColor(pal.stoneLit, 1.08),
        pal.stoneShade,
        galleryZ
      );
      drawIsoBattlements(g, 0, 0, baseExt + 0.08, baseExt + 0.08, galleryZ + 13, 7, pal.stoneLit, pal.stoneShade, 3);

      // Fortified armored turret cap & brass cupola
      if (isEast) {
        drawIsoDome(g, 0, -galleryZ - 16, 17, 0xd8a846, 0xfff0a8);
      } else {
        drawIsoPyramidRoof(g, 0, 0, baseExt + 0.02, baseExt + 0.02, galleryZ + 13, 24, 0x4b5868, 0x313a45);
      }

      // Prominent mounted heavy bronze/iron bombard cannon jutting out from the gun deck
      const gunY = -galleryZ - 12;
      g.poly([2, gunY - 4, 28, gunY - 12, 30, gunY - 4, 4, gunY + 4])
        .fill(0x2c3238)
        .stroke({ width: 1.4, color: OUTLINE_DARK });
      g.moveTo(5, gunY - 2.5)
        .lineTo(27, gunY - 9.5)
        .stroke({ width: 2.0, color: 0x9aa6b4, alpha: 0.85, cap: 'round' });
      g.moveTo(15, gunY - 8.5)
        .lineTo(17, gunY + 0.5)
        .stroke({ width: 2.4, color: 0xdca83e });
      g.ellipse(29, gunY - 8, 3.0, 4.6)
        .fill(0x14171a)
        .stroke({ width: 1.6, color: 0xdca83e });

      // Heraldic team shield & gun-ports on tower faces
      const [slx, sly] = isoOffset(0, 0, 0, baseExt + 0.02, 42);
      const [srx, sry] = isoOffset(0, 0, baseExt + 0.02, 0, 42);
      g.poly([slx - 5, sly - 6, slx + 5, sly - 6, slx + 4.5, sly + 1, slx, sly + 6, slx - 4.5, sly + 1])
        .fill(team)
        .stroke({ width: 1.2, color: 0xf0cc6a });
      g.circle(srx, sry, 3.4).fill(0x1b1713).stroke({ width: 1.0, color: 0x5c636b });

      drawTeamBanner(g, -4, -galleryZ - (isEast ? 38 : 34), 20, team, 16, 8);
      break;
    }

    case 'gate': {
      // Twin fortified gatehouse towers with recessed portcullis span
      const span = Math.max(0.45, half * 0.85);
      const [ltx, lty] = isoOffset(0, 0, -span * 0.55, 0);
      const [rtx, rty] = isoOffset(0, 0, span * 0.55, 0);
      // Central arched bridge wall
      drawIsoBox(g, 0, 0, span * 0.52, 0.32, 34, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      // Recessed portcullis archway
      const [ax, ay] = isoOffset(0, 0, 0, 0.33);
      drawArchedDoor(g, ax, ay, 22, 24, 0x3b2c1d);
      // Iron portcullis lattice bars
      for (let bx = -7; bx <= 7; bx += 4.5) {
        g.moveTo(ax + bx, ay - 22).lineTo(ax + bx, ay - 2).stroke({ width: 1.2, color: 0x6f7982 });
      }
      // Twin flanking towers
      drawIsoBox(g, ltx, lty, 0.3, 0.36, 48, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      drawIsoBattlements(g, ltx, lty, 0.3, 0.36, 48, 6, pal.stoneLit, pal.stoneShade, 2);
      drawIsoBox(g, rtx, rty, 0.3, 0.36, 48, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      drawIsoBattlements(g, rtx, rty, 0.3, 0.36, 48, 6, pal.stoneLit, pal.stoneShade, 2);
      drawTeamBanner(g, ltx, lty - 54, 15, team, 12, 6);
      drawTeamBanner(g, rtx, rty - 54, 15, team, 12, 6);
      break;
    }

    case 'house': {
      if (isEast) {
        drawIsoBox(g, 0, 0, half * 0.74, half * 0.72, 34, pal.wallTop, pal.wallLit, pal.wallShade);
        drawIsoBox(g, 0, 0, half * 0.74, half * 0.72, 5, pal.wallTop, pal.wallShade, shadeColor(pal.wallShade, 0.85), 34);
        // Draped team-colored awning/tapestry on front-left wall
        const [ax, ay] = isoOffset(0, 0, 0, half * 0.73, 24);
        g.poly([ax - 12, ay - 4, ax + 12, ay + 6, ax + 12, ay + 14, ax - 12, ay + 4])
          .fill(team)
          .stroke({ width: 0.9, color: OUTLINE_DARK });
        const [dx, dy] = isoOffset(0, 0, half * 0.73, 0.05);
        drawArchedDoor(g, dx, dy, 10, 15);
      } else {
        // Half-timbered medieval house with steep pitched roof
        drawIsoBox(g, 0, 0, half * 0.72, half * 0.66, 30, pal.wallTop, pal.wallLit, pal.wallShade);
        drawIsoPitchedRoof(g, 0, 0, half * 0.72, half * 0.66, 30, 24, pal.roofLit, pal.roofShade, pal.wallLit, true);
        // Stone chimney
        const [cx, cy] = isoOffset(0, 0, -half * 0.35, -half * 0.25);
        drawIsoBox(g, cx, cy, 0.14, 0.14, 18, pal.stoneTop, pal.stoneLit, pal.stoneShade, 44);
        // Door & team-color shutter
        const [dx, dy] = isoOffset(0, 0, 0, half * 0.67);
        drawArchedDoor(g, dx, dy, 10, 14);
        const [sx, sy] = isoOffset(0, 0, half * 0.67, 0, 14);
        g.rect(sx - 5, sy - 6, 10, 8).fill(team).stroke({ width: 1, color: pal.timber });
      }
      break;
    }

    case 'mill': {
      // Tapered mill tower with iconic 4 windmill sails
      drawIsoBox(g, 0, 0, half * 0.56, half * 0.56, 38, pal.wallTop, pal.wallLit, pal.wallShade);
      if (isEast) {
        drawIsoDome(g, 0, -40, 17, pal.dome);
      } else {
        drawIsoPyramidRoof(g, 0, 0, half * 0.6, half * 0.6, 38, 22, pal.roofLit, pal.roofShade);
      }
      // 4 iconic crossed lattice windmill sails mounted on front-left facade
      const [hubX, hubY] = isoOffset(0, 0, -0.1, half * 0.58, 34);
      const arms: [number, number][] = [
        [-22, -26],
        [22, 26],
        [24, -18],
        [-24, 18],
      ];
      for (const [ax, ay] of arms) {
        g.moveTo(hubX, hubY)
          .lineTo(hubX + ax, hubY + ay)
          .stroke({ width: 2.6, color: pal.timber, cap: 'round' });
        g.poly([
          hubX + ax * 0.28,
          hubY + ay * 0.28,
          hubX + ax * 0.95,
          hubY + ay * 0.95,
          hubX + ax * 0.95 - ay * 0.22,
          hubY + ay * 0.95 + ax * 0.22,
          hubX + ax * 0.28 - ay * 0.22,
          hubY + ay * 0.28 + ax * 0.22,
        ])
          .fill({ color: 0xeee5cf, alpha: 0.9 })
          .stroke({ width: 0.9, color: pal.timber });
      }
      g.circle(hubX, hubY, 3.5).fill(team).stroke({ width: 1, color: OUTLINE_DARK });
      break;
    }

    case 'lumber_camp': {
      // Open-sided timber lean-to shed + stacked oak logs
      drawIsoBox(g, -10, -6, half * 0.58, half * 0.44, 22, 0x8e6236, 0x764f2a, 0x5a3b1e);
      drawIsoPitchedRoof(g, -10, -6, half * 0.62, half * 0.48, 22, 16, 0x9b6d3f, 0x714c28, 0x624020, true);
      // Stacked cut logs in front yard
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3 - row; col++) {
          const lx = 10 + col * 8 + row * 4;
          const ly = 6 - row * 5;
          g.ellipse(lx, ly, 4.2, 3.4)
            .fill(0xc99c62)
            .stroke({ width: 1.4, color: 0x5c3c1e });
        }
      }
      drawTeamBanner(g, -20, -40, 16, team, 12, 6);
      break;
    }

    case 'mining_camp': {
      // Ore-sorting shed + shimmering ore pile + anvil/minecart
      drawIsoBox(g, -12, -8, half * 0.56, half * 0.46, 22, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      drawIsoPitchedRoof(g, -12, -8, half * 0.6, half * 0.5, 22, 15, 0x7e6d5a, 0x594c3e, pal.stoneLit, false);
      // Heaped metallic ore rocks
      g.poly([6, 12, 18, -2, 34, 6, 24, 16]).fill(0x7c858e).stroke({ width: 1.1, color: OUTLINE_DARK });
      g.poly([12, 8, 20, 1, 25, 6]).fill(0xf0c74c);
      g.poly([22, 9, 28, 6, 26, 12]).fill(0xd6dfe6);
      drawTeamBanner(g, -16, -40, 16, team, 12, 6);
      break;
    }

    case 'town_center': {
      // Grand civic courtyard with main hall, colonnade awning & central spire/dome
      const [h1x, h1y] = isoOffset(0, 0, -half * 0.34, -half * 0.34);
      const [h2x, h2y] = isoOffset(0, 0, half * 0.34, -half * 0.36);
      const [h3x, h3y] = isoOffset(0, 0, -half * 0.36, half * 0.34);

      // Rear-left main civic keep hall
      drawIsoBox(g, h1x, h1y, half * 0.5, half * 0.44, 52, pal.wallTop, pal.wallLit, pal.wallShade);
      // Rear-right wing
      drawIsoBox(g, h2x, h2y, half * 0.44, half * 0.38, 38, pal.wallTop, pal.wallLit, pal.wallShade);
      // Front-left colonnade hall
      drawIsoBox(g, h3x, h3y, half * 0.36, half * 0.44, 34, pal.wallTop, pal.wallLit, pal.wallShade);

      if (isEast) {
        drawIsoDome(g, h1x, h1y - 54, 24, pal.dome);
        drawIsoDome(g, h2x, h2y - 40, 15, teamLit);
      } else {
        drawIsoPitchedRoof(g, h1x, h1y, half * 0.5, half * 0.44, 52, 28, teamLit, teamShade, pal.wallLit, true);
        drawIsoPitchedRoof(g, h2x, h2y, half * 0.44, half * 0.38, 38, 20, pal.roofLit, pal.roofShade, pal.wallLit, false);
        drawIsoPitchedRoof(g, h3x, h3y, half * 0.36, half * 0.44, 34, 18, pal.roofLit, pal.roofShade, pal.wallLit, true);
        // Civic bell tower rising above main hall
        drawIsoBox(g, h1x, h1y, 0.24, 0.24, 32, pal.stoneTop, pal.stoneLit, pal.stoneShade, 72);
        drawIsoPyramidRoof(g, h1x, h1y, 0.26, 0.26, 104, 24, teamLit, teamShade);
      }

      // Open front courtyard canopy & town bell stand
      const [cx, cy] = isoOffset(0, 0, half * 0.28, half * 0.3);
      drawIsoBox(g, cx, cy, 0.28, 0.28, 18, teamLit, team, teamShade);
      drawTeamBanner(g, h1x, h1y - (isEast ? 92 : 124), 22, team, 17, 9);
      drawTeamBanner(g, cx, cy - 18, 16, team, 12, 6);
      break;
    }

    case 'barracks': {
      // Fortified infantry hall + front sparring yard
      const [hx, hy] = isoOffset(0, 0, -half * 0.2, -half * 0.2);
      drawIsoBox(g, hx, hy, half * 0.66, half * 0.56, 38, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      if (isEast) {
        drawIsoBattlements(g, hx, hy, half * 0.66, half * 0.56, 38, 8, pal.stoneLit, pal.stoneShade, 3);
        drawIsoDome(g, hx, hy - 42, 16, team);
      } else {
        drawIsoPitchedRoof(g, hx, hy, half * 0.66, half * 0.56, 38, 24, pal.roofLit, pal.roofShade, pal.wallLit, true);
      }
      // Front-right doorway & hanging team shields
      const [dx, dy] = isoOffset(hx, hy, 0, half * 0.57);
      drawArchedDoor(g, dx, dy, 13, 18);
      g.circle(dx - 16, dy - 16, 6).fill(team).stroke({ width: 1.2, color: 0xe6c360 });
      g.circle(dx + 16, dy - 8, 6).fill(team).stroke({ width: 1.2, color: 0xe6c360 });
      drawTeamBanner(g, hx, hy - 62, 20, team, 15, 8);
      break;
    }

    case 'archery_range': {
      // Shooting pavilion at rear + iconic archery bullseye targets in front yard
      const [px, py] = isoOffset(0, 0, -half * 0.28, -half * 0.28);
      drawIsoBox(g, px, py, half * 0.64, half * 0.42, 30, pal.wallTop, pal.wallLit, pal.wallShade);
      drawIsoPitchedRoof(g, px, py, half * 0.68, half * 0.46, 30, 18, teamLit, teamShade, pal.wallLit, true);
      // 3 crisp bullseye targets on wooden easels
      const targets: [number, number][] = [
        isoOffset(0, 0, half * 0.28, half * 0.02),
        isoOffset(0, 0, half * 0.14, half * 0.34),
        isoOffset(0, 0, half * 0.44, half * 0.34),
      ];
      for (const [tx, ty] of targets) {
        g.moveTo(tx - 5, ty).lineTo(tx, ty - 14).lineTo(tx + 5, ty).stroke({ width: 1.6, color: pal.timber });
        g.circle(tx, ty - 13, 6.5).fill(0xf3efe4).stroke({ width: 1, color: OUTLINE_DARK });
        g.circle(tx, ty - 13, 4.3).fill(0x2d6cb4);
        g.circle(tx, ty - 13, 2.2).fill(0xd0342c);
      }
      drawTeamBanner(g, px, py - 48, 18, team, 14, 7);
      break;
    }

    case 'stable': {
      // Timber horse barn + straw-floored fenced corral
      const [bx, by] = isoOffset(0, 0, -half * 0.26, -half * 0.24);
      drawIsoBox(g, bx, by, half * 0.62, half * 0.46, 32, pal.wallTop, 0x9b7247, 0x765432);
      drawIsoPitchedRoof(g, bx, by, half * 0.66, half * 0.5, 32, 22, pal.roofLit, pal.roofShade, 0x8e663d, true);
      // Golden straw paddock in front-right
      const [cx, cy] = isoOffset(0, 0, half * 0.22, half * 0.26);
      drawIsoDiamond(g, cx, cy, half * 0.48, half * 0.44, 0xc7a758, 0.88, pal.timber, 2.2);
      // Draped team-color saddle cloth on corral fence
      g.poly([cx - 8, cy + 4, cx + 6, cy + 11, cx + 6, cy + 20, cx - 8, cy + 13])
        .fill(team)
        .stroke({ width: 1, color: OUTLINE_DARK });
      drawTeamBanner(g, bx, by - 54, 18, team, 14, 7);
      break;
    }

    case 'blacksmith': {
      // Stone forge hall + glowing hearth furnace + iron anvil
      const [fx, fy] = isoOffset(0, 0, -half * 0.16, -half * 0.22);
      drawIsoBox(g, fx, fy, half * 0.6, half * 0.54, 34, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      drawIsoPitchedRoof(g, fx, fy, half * 0.62, half * 0.56, 34, 20, 0x5c534b, 0x3e3832, pal.stoneLit, false);
      // Heavy stone chimney stack
      const [chx, chy] = isoOffset(fx, fy, -half * 0.26, -half * 0.22);
      drawIsoBox(g, chx, chy, 0.22, 0.22, 26, pal.stoneTop, pal.stoneLit, pal.stoneShade, 44);
      // Glowing open-air forge hearth
      const [hx, hy] = isoOffset(0, 0, half * 0.34, half * 0.28);
      drawIsoBox(g, hx, hy, 0.28, 0.24, 13, 0x5d564f, 0x706961, 0x4f4943);
      g.ellipse(hx, hy - 14, 9, 5).fill(0xff6b1a);
      g.ellipse(hx, hy - 14.5, 5, 2.8).fill(0xffdd66);
      // Iron anvil next to forge
      g.poly([hx - 24, hy + 2, hx - 12, hy + 2, hx - 14, hy + 8, hx - 22, hy + 8])
        .fill(0x3a4046)
        .stroke({ width: 1, color: OUTLINE_DARK });
      drawTeamBanner(g, fx + 10, fy - 52, 16, team, 13, 7);
      break;
    }

    case 'market': {
      // Bustling market square with striped merchant stalls
      const stalls: Array<{ u: number; v: number; color: number }> = [
        { u: -half * 0.38, v: -half * 0.34, color: team },
        { u: half * 0.32, v: -half * 0.36, color: 0xc97b2c },
        { u: -half * 0.36, v: half * 0.32, color: 0x9b3a3a },
        { u: half * 0.32, v: half * 0.3, color: teamLit },
      ];
      for (const st of stalls) {
        const [sx, sy] = isoOffset(0, 0, st.u, st.v);
        drawIsoBox(g, sx, sy, 0.42, 0.36, 16, 0xa87d4b, 0x8d6338, 0x6b4a27);
        drawIsoPitchedRoof(g, sx, sy, 0.48, 0.42, 16, 14, st.color, shadeColor(st.color, 0.72), 0xe8ddc2, true);
      }
      // Central pavilion / fountain / goods crate cluster
      if (isEast) {
        drawIsoBox(g, 0, 0, 0.36, 0.36, 26, pal.wallTop, pal.wallLit, pal.wallShade);
        drawIsoDome(g, 0, -28, 16, pal.dome);
      } else {
        drawIsoBox(g, 0, 0, 0.34, 0.34, 24, pal.stoneTop, pal.stoneLit, pal.stoneShade);
        drawIsoPyramidRoof(g, 0, 0, 0.38, 0.38, 24, 18, teamLit, teamShade);
      }
      drawTeamBanner(g, 0, -48, 20, team, 16, 8);
      break;
    }

    case 'monastery': {
      if (isEast) {
        // Grand mosque with turquoise/gold ribbed dome & twin slender minarets
        drawIsoBox(g, 0, 0, half * 0.68, half * 0.64, 38, pal.wallTop, pal.wallLit, pal.wallShade);
        drawIsoDome(g, 0, -40, 26, blendColor(0x3a9699, pal.dome, 0.45));
        const [m1x, m1y] = isoOffset(0, 0, -half * 0.56, -half * 0.5);
        const [m2x, m2y] = isoOffset(0, 0, half * 0.56, -half * 0.5);
        drawIsoBox(g, m1x, m1y, 0.16, 0.16, 72, pal.wallTop, pal.wallLit, pal.wallShade);
        drawIsoDome(g, m1x, m1y - 74, 8, 0xe8c35c);
        drawIsoBox(g, m2x, m2y, 0.16, 0.16, 72, pal.wallTop, pal.wallLit, pal.wallShade);
        drawIsoDome(g, m2x, m2y - 74, 8, 0xe8c35c);
      } else {
        // Gothic stone abbey nave + soaring bell steeple with golden cross
        drawIsoBox(g, 0, 4, half * 0.68, half * 0.52, 42, pal.stoneTop, pal.stoneLit, pal.stoneShade);
        drawIsoPitchedRoof(g, 0, 4, half * 0.7, half * 0.54, 42, 26, 0x556474, 0x3b4652, pal.stoneLit, true);
        const [tx, ty] = isoOffset(0, 0, -half * 0.25, -half * 0.15);
        drawIsoBox(g, tx, ty, 0.28, 0.28, 66, pal.stoneTop, pal.stoneLit, pal.stoneShade);
        drawIsoPyramidRoof(g, tx, ty, 0.3, 0.3, 66, 36, teamLit, teamShade);
        // Golden abbey cross
        g.moveTo(tx, ty - 102).lineTo(tx, ty - 116).stroke({ width: 2.2, color: 0xf4cf62 });
        g.moveTo(tx - 5, ty - 111).lineTo(tx + 5, ty - 111).stroke({ width: 2.2, color: 0xf4cf62 });
      }
      const [dx, dy] = isoOffset(0, 4, 0, half * 0.53);
      drawArchedDoor(g, dx, dy, 13, 20, 0xd8b962);
      break;
    }

    case 'siege_workshop': {
      // Heavy industrial timber hall with roof hoist + giant spoked siege wheel outside
      const [hx, hy] = isoOffset(0, 0, -half * 0.15, -half * 0.18);
      drawIsoBox(g, hx, hy, half * 0.66, half * 0.54, 38, 0x8b6239, 0x7a542f, 0x5b3d20);
      drawIsoPitchedRoof(g, hx, hy, half * 0.7, half * 0.58, 38, 22, 0x6c4c2f, 0x4c341f, 0x7c5530, true);
      // Roof timber crane boom
      g.moveTo(hx + 8, hy - 54).lineTo(hx + 34, hy - 64).stroke({ width: 3.4, color: 0x5d3d1f });
      g.moveTo(hx + 32, hy - 63).lineTo(hx + 32, hy - 44).stroke({ width: 1.4, color: 0xc8c0a8 });
      // Giant spoked wheel leaning against front-right yard
      const [wx, wy] = isoOffset(0, 0, half * 0.42, half * 0.38);
      g.circle(wx, wy - 10, 12).fill(0x52361c).stroke({ width: 3, color: 0x8e6236 });
      g.circle(wx, wy - 10, 3).fill(0x9ea8b2);
      drawTeamBanner(g, hx - 12, hy - 60, 18, team, 14, 7);
      break;
    }

    case 'university': {
      // Scholarly cloistered academy with observatory dome / tower
      drawIsoBox(g, 0, 0, half * 0.72, half * 0.66, 38, pal.wallTop, pal.wallLit, pal.wallShade);
      if (isEast) {
        drawIsoBox(g, 0, 0, half * 0.42, half * 0.42, 22, pal.wallTop, pal.wallLit, pal.wallShade, 38);
        drawIsoDome(g, 0, -62, 22, teamLit);
      } else {
        drawIsoPitchedRoof(g, 0, 0, half * 0.74, half * 0.68, 38, 20, 0x4d6075, 0x364556, pal.wallLit, true);
        // Scholar's observatory turret
        const [ox, oy] = isoOffset(0, 0, -half * 0.25, -half * 0.2);
        drawIsoBox(g, ox, oy, 0.28, 0.28, 30, pal.stoneTop, pal.stoneLit, pal.stoneShade, 48);
        drawIsoDome(g, ox, oy - 80, 14, teamLit);
      }
      drawTeamBanner(g, 20, -56, 18, team, 14, 7);
      break;
    }

    case 'castle': {
      // Massive medieval fortress: curtain walls, 4 corner bastion towers, central donjon keep
      const wExt = half * 0.82;
      drawIsoBox(g, 0, 0, wExt, wExt, 42, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      drawIsoBattlements(g, 0, 0, wExt, wExt, 42, 7, pal.stoneLit, pal.stoneShade, 4);

      // Portcullis front gate
      const [gx, gy] = isoOffset(0, 0, 0, wExt + 0.02);
      drawArchedDoor(g, gx, gy, 18, 24, 0x4c3a28);

      // Four thick corner towers (back first, then sides, then front)
      const cOff = wExt - 0.14;
      const cornerCoords: [number, number][] = [
        isoOffset(0, 0, -cOff, -cOff),
        isoOffset(0, 0, cOff, -cOff),
        isoOffset(0, 0, -cOff, cOff),
        isoOffset(0, 0, cOff, cOff),
      ];
      // Back tower
      drawIsoBox(g, cornerCoords[0][0], cornerCoords[0][1], 0.34, 0.34, 74, pal.stoneTop, pal.stoneLit, pal.stoneShade);
      drawIsoBattlements(g, cornerCoords[0][0], cornerCoords[0][1], 0.34, 0.34, 74, 7, pal.stoneLit, pal.stoneShade, 2);

      // Towering central keep donjon
      drawIsoBox(g, 0, -6, half * 0.44, half * 0.44, 96, pal.stoneTop, shadeColor(pal.stoneLit, 1.06), pal.stoneShade);
      drawIsoBattlements(g, 0, -6, half * 0.44, half * 0.44, 96, 8, pal.stoneLit, pal.stoneShade, 3);
      if (isEast) {
        drawIsoDome(g, 0, -108, 26, pal.dome);
      } else {
        drawIsoPyramidRoof(g, 0, -6, half * 0.44, half * 0.44, 102, 34, teamLit, teamShade);
      }

      // Remaining 3 foreground corner towers
      for (let i = 1; i < cornerCoords.length; i++) {
        const [tx, ty] = cornerCoords[i];
        drawIsoBox(g, tx, ty, 0.34, 0.34, 68, pal.stoneTop, pal.stoneLit, pal.stoneShade);
        drawIsoBattlements(g, tx, ty, 0.34, 0.34, 68, 7, pal.stoneLit, pal.stoneShade, 2);
        if (!isEast) {
          drawIsoPyramidRoof(g, tx, ty, 0.32, 0.32, 74, 18, teamLit, teamShade);
        }
      }

      drawTeamBanner(g, 0, isEast ? -144 : -134, 24, team, 19, 10);
      drawTeamBanner(g, cornerCoords[1][0], cornerCoords[1][1] - (isEast ? 76 : 92), 16, team, 13, 7);
      drawTeamBanner(g, cornerCoords[2][0], cornerCoords[2][1] - (isEast ? 76 : 92), 16, team, 13, 7);
      break;
    }

    case 'wonder': {
      // Monumental awe-inspiring Wonder!
      drawIsoBox(g, 0, 0, half * 0.88, half * 0.88, 16, 0xe4d9c0, 0xd4c5a8, 0xb2a080);
      if (isEast) {
        // Great Spiral Minaret & Golden Sanctuary Dome
        drawIsoBox(g, 0, 0, half * 0.72, half * 0.72, 34, pal.wallTop, pal.wallLit, pal.wallShade, 16);
        // Tiered spiral limestone tower
        const tiers = 5;
        for (let i = 0; i < tiers; i++) {
          const r = (half * 0.56) * (1 - i * 0.14);
          drawIsoBox(g, 0, 0, r, r, 18, 0xebd9b0, 0xdec48f, 0xba9d66, 50 + i * 18);
        }
        drawIsoDome(g, 0, -142, 22, 0xf2cb5c, 0xfff0a8);
      } else {
        // Soaring Gothic Golden Cathedral
        drawIsoBox(g, 0, 0, half * 0.76, half * 0.62, 46, pal.stoneTop, 0xc9cfd6, 0x9aa3ad, 16);
        drawIsoPitchedRoof(g, 0, 0, half * 0.76, half * 0.62, 62, 30, teamLit, teamShade, 0xd8dee4, true);
        drawIsoBox(g, 0, 0, half * 0.36, half * 0.36, 58, 0xdce2e8, 0xc6cdd6, 0x96a0ab, 66);
        drawIsoPyramidRoof(g, 0, 0, half * 0.38, half * 0.38, 124, 54, 0xf0ca5a, 0xc89a2c);
      }
      // Ceremonial banners at front corners
      const [b1x, b1y] = isoOffset(0, 0, -half * 0.76, half * 0.76, 16);
      const [b2x, b2y] = isoOffset(0, 0, half * 0.76, half * 0.76, 16);
      drawTeamBanner(g, b1x, b1y, 26, team, 16, 8);
      drawTeamBanner(g, b2x, b2y, 26, team, 16, 8);
      break;
    }
  }

  return g;
}

// ============================================================================
// Procedural Isometric Vector Fallbacks — Resources
// ============================================================================

/**
 * Create a crisp, rich PixiJS v8 isometric vector fallback Graphic for any `ResourceNodeType`.
 * Origin `(0, 0)` is the ground contact center point.
 */
export function createFallbackResourceGraphic(resourceType: ResourceNodeType): Graphics {
  const g = new Graphics();

  switch (resourceType) {
    case 'tree_oak': {
      g.ellipse(2, 1, 22, 11).fill({ color: 0x000000, alpha: 0.28 });
      // Flared oak trunk
      g.poly([-6, 1, -4, -30, 4, -30, 7, 1])
        .fill(0x634124)
        .stroke({ width: 1.2, color: OUTLINE_DARK });
      // Shaded canopy base
      g.circle(-12, -38, 16).fill(0x2d5426);
      g.circle(13, -37, 15).fill(0x284c22);
      g.circle(0, -45, 20).fill(0x3a6b2d).stroke({ width: 1.2, color: 0x1e3817, alpha: 0.75 });
      // Mid foliage puffs
      g.circle(-11, -48, 14).fill(0x4b8236);
      g.circle(10, -47, 13).fill(0x3e712e);
      g.circle(0, -58, 16).fill(0x558f3d);
      // Sun-dappled crown highlights
      g.circle(-6, -61, 9).fill({ color: 0x76b04f, alpha: 0.85 });
      g.circle(5, -55, 6.5).fill({ color: 0x6ca447, alpha: 0.75 });
      break;
    }

    case 'tree_pine': {
      g.ellipse(1, 1, 18, 9).fill({ color: 0x000000, alpha: 0.28 });
      // Slender reddish pine trunk
      g.poly([-4, 1, -3, -24, 3, -24, 4.5, 1])
        .fill(0x5c3720)
        .stroke({ width: 1.1, color: OUTLINE_DARK });
      // 4 stacked conical evergreen needle tiers
      const tiers = [
        { y: -18, w: 22, h: 24, c: 0x22472b },
        { y: -34, w: 18, h: 24, c: 0x2a5634 },
        { y: -50, w: 14, h: 23, c: 0x33663d },
        { y: -64, w: 9.5, h: 20, c: 0x417a4a },
      ];
      for (const tier of tiers) {
        g.poly([0, tier.y - tier.h, tier.w, tier.y, 0, tier.y + 5, -tier.w, tier.y])
          .fill(tier.c)
          .stroke({ width: 1, color: 0x162f1c, alpha: 0.8 });
        // Sunlit left needle slope highlight
        g.poly([0, tier.y - tier.h, 0, tier.y + 4, -tier.w * 0.82, tier.y])
          .fill({ color: 0x6ea66c, alpha: 0.26 });
      }
      break;
    }

    case 'tree_palm': {
      g.ellipse(2, 1, 18, 8.5).fill({ color: 0x000000, alpha: 0.26 });
      // Gracefully curved ringed palm trunk
      g.moveTo(0, 0)
        .quadraticCurveTo(-8, -30, 5, -62)
        .stroke({ width: 7, color: 0x8e6b43, cap: 'round' });
      g.moveTo(0, 0)
        .quadraticCurveTo(-8, -30, 5, -62)
        .stroke({ width: 2.5, color: 0xb18a5b, cap: 'round' });
      // Radiating crown of 6 tropical palm fronds
      const crownX = 5;
      const crownY = -62;
      const fronds: [number, number, number, number][] = [
        [-26, -12, -14, -22],
        [-28, 6, -16, -6],
        [28, -10, 15, -20],
        [30, 8, 17, -4],
        [-6, -26, -2, -20],
        [10, 18, 10, 6],
      ];
      for (const [ex, ey, cx, cy] of fronds) {
        g.moveTo(crownX, crownY)
          .quadraticCurveTo(crownX + cx, crownY + cy, crownX + ex, crownY + ey)
          .stroke({ width: 5.5, color: 0x4a7d31, cap: 'round' });
        g.moveTo(crownX, crownY)
          .quadraticCurveTo(crownX + cx, crownY + cy, crownX + ex * 0.85, crownY + ey * 0.85)
          .stroke({ width: 2.2, color: 0x76a844, cap: 'round' });
      }
      // Small coconut cluster
      g.circle(crownX - 2, crownY + 4, 2.8).fill(0x5d3d1e);
      g.circle(crownX + 3, crownY + 4, 2.8).fill(0x6c4824);
      break;
    }

    case 'berry_bush': {
      g.ellipse(0, 1, 19, 9).fill({ color: 0x000000, alpha: 0.26 });
      // Layered leafy bramble mounds
      g.circle(-10, -10, 11).fill(0x2e5e26).stroke({ width: 1, color: 0x1c3a17 });
      g.circle(10, -9, 10.5).fill(0x2a5522).stroke({ width: 1, color: 0x1c3a17 });
      g.circle(0, -16, 13).fill(0x3f7832).stroke({ width: 1.1, color: 0x1f401a });
      g.circle(-4, -19, 7).fill({ color: 0x5d9946, alpha: 0.7 });
      // Vibrant crimson berry clusters
      const berries: [number, number][] = [
        [-11, -13], [-7, -8], [-2, -21], [4, -17], [11, -12], [6, -7], [-5, -15], [1, -11],
      ];
      for (const [bx, by] of berries) {
        g.circle(bx, by, 2.4).fill(0xc92534);
        g.circle(bx - 0.7, by - 0.7, 0.9).fill(0xff808c);
      }
      break;
    }

    case 'gold_mine': {
      g.ellipse(0, 2, 26, 12).fill({ color: 0x000000, alpha: 0.3 });
      // Jagged warm stone crags
      g.poly([-24, 2, -16, -22, -2, -28, 14, -20, 24, 0, 8, 9, -12, 8])
        .fill(0x7c6a52)
        .stroke({ width: 1.3, color: OUTLINE_DARK });
      // Sunlit rock facets
      g.poly([-22, 0, -15, -20, -2, -26, -6, -4])
        .fill(0x9a8568);
      // Gleaming metallic gold ore veins
      g.poly([-12, -14, -3, -24, 5, -16, -4, -6])
        .fill(0xf2c230)
        .stroke({ width: 1, color: 0x8f620a });
      g.poly([4, -14, 14, -18, 19, -4, 8, -2])
        .fill(0xe4ae22)
        .stroke({ width: 1, color: 0x8f620a });
      g.poly([-16, -4, -8, -8, -4, 3, -14, 4])
        .fill(0xf7d252);
      // Bright specular gold glints
      g.poly([-5, -19, -1, -22, 1, -17]).fill(0xfff4b0);
      g.poly([10, -13, 14, -15, 13, -9]).fill(0xfff4b0);
      break;
    }

    case 'stone_mine': {
      g.ellipse(0, 2, 26, 12).fill({ color: 0x000000, alpha: 0.3 });
      // Faceted limestone/granite quarry boulders
      g.poly([-24, 2, -18, -19, -4, -27, 13, -22, 24, -1, 11, 9, -10, 8])
        .fill(0x88939e)
        .stroke({ width: 1.3, color: OUTLINE_DARK });
      // Chiseled sunlit top-left planes
      g.poly([-18, -18, -4, -26, 4, -14, -12, -6])
        .fill(0xc4cdd6)
        .stroke({ width: 0.9, color: 0x5c6670 });
      g.poly([4, -14, 13, -21, 22, -2, 8, 4])
        .fill(0x9ca7b2)
        .stroke({ width: 0.9, color: 0x5c6670 });
      g.poly([-22, 1, -12, -6, -4, 6, -16, 6])
        .fill(0xb2bcc6);
      break;
    }

    case 'sheep': {
      g.ellipse(0, 0, 12, 6).fill({ color: 0x000000, alpha: 0.24 });
      // Little dark legs
      g.moveTo(-6, -6).lineTo(-6, -1).stroke({ width: 2.2, color: 0x3b3732, cap: 'round' });
      g.moveTo(-1, -5).lineTo(-1, 0).stroke({ width: 2.2, color: 0x3b3732, cap: 'round' });
      g.moveTo(4, -5).lineTo(4, 0).stroke({ width: 2.2, color: 0x3b3732, cap: 'round' });
      // Fluffy cream wool body
      g.ellipse(-1, -11, 10.5, 7.2)
        .fill(0xf2eee2)
        .stroke({ width: 1.1, color: 0x6f685c });
      g.circle(-5, -13, 5.2).fill(0xfaf7ee);
      g.circle(2, -14, 5.2).fill(0xfaf7ee);
      // Dark sheep head & ears
      g.ellipse(9.5, -12.5, 4.2, 3.4)
        .fill(0x3f3a34)
        .stroke({ width: 0.9, color: OUTLINE_DARK });
      g.ellipse(7, -15, 2.2, 1.3).fill(0x3f3a34);
      break;
    }

    case 'boar': {
      g.ellipse(0, 0, 14, 6.5).fill({ color: 0x000000, alpha: 0.28 });
      // Stocky legs
      g.moveTo(-7, -7).lineTo(-8, -1).stroke({ width: 2.5, color: 0x3b281c, cap: 'round' });
      g.moveTo(5, -6).lineTo(6, -1).stroke({ width: 2.5, color: 0x3b281c, cap: 'round' });
      // Bristled wild boar body
      g.ellipse(-1, -12, 12.5, 8)
        .fill(0x5e412c)
        .stroke({ width: 1.2, color: OUTLINE_DARK });
      // Dorsal bristle ridge
      g.poly([-10, -18, 0, -22, 9, -18, 2, -16])
        .fill(0x3f2a1b);
      // Snout & gleaming curved ivory tusks
      g.ellipse(11, -11, 4.8, 3.6)
        .fill(0x4d3422)
        .stroke({ width: 1, color: OUTLINE_DARK });
      g.moveTo(13, -10)
        .quadraticCurveTo(18, -11, 17, -16)
        .stroke({ width: 2.2, color: 0xf7f2df, cap: 'round' });
      break;
    }

    case 'relic': {
      // Radiant holy halo on ground & behind chest
      g.ellipse(0, 0, 15, 7.5).fill({ color: 0xffd75e, alpha: 0.28 });
      g.circle(0, -16, 15).fill({ color: 0xffe484, alpha: 0.22 });
      // Stone pedestal plinth
      drawIsoBox(g, 0, 0, 0.16, 0.16, 6, 0xc2c8ce, 0xa2aab2, 0x7b838c);
      // Golden medieval reliquary chest & cross finial
      drawIsoBox(g, 0, 0, 0.14, 0.11, 12, 0xffe27a, 0xf2c23c, 0xc5911a, 6);
      drawIsoPitchedRoof(g, 0, 0, 0.14, 0.11, 18, 7, 0xffec9c, 0xd8a328, 0xf0be3a, true);
      g.moveTo(0, -25).lineTo(0, -34).stroke({ width: 2, color: 0xfff3b8, cap: 'round' });
      g.moveTo(-3.5, -30).lineTo(3.5, -30).stroke({ width: 2, color: 0xfff3b8, cap: 'round' });
      break;
    }
  }

  return g;
}

// ============================================================================
// Procedural Isometric Vector Fallbacks — Crumbling Building & Castle Rubble
// ============================================================================

/**
 * Create a crisp, authentic PixiJS v8 isometric medieval crumbling rubble ruins fallback Graphic.
 * Origin `(0, 0)` is the isometric center of the destroyed building footprint.
 */
export function createFallbackRubbleGraphic(
  kind: RubbleKind,
  size: number,
  arch: ArchStyle = 'west_europe'
): Graphics {
  const g = new Graphics();
  const half = Math.max(0.5, size * 0.5);
  const isEast = arch === 'middle_east';

  const ashBase = 0x2c251f;
  const scorchInner = 0x1b1612;
  const stoneLight = isEast ? 0xc2ab86 : 0x9aa2aa;
  const stoneMid = isEast ? 0x9c8664 : 0x767f88;
  const stoneDark = isEast ? 0x6f5d44 : 0x4f575f;
  const timberDark = 0x472e19;
  const timberLight = 0x734b28;

  // 1. Charred isometric ground scorch & crushed foundation diamond
  drawIsoDiamond(g, 0, 2, half * 0.96, half * 0.96, ashBase, 0.84, 0x191410, 1.3);
  drawIsoDiamond(g, 0, 1, half * 0.72, half * 0.72, scorchInner, 0.72);

  // 2. Scattered masonry gravel & shattered stone blocks across the diamond
  const blockCount = kind === 'castle' ? 18 : kind === 'building' ? 12 : 7;
  for (let i = 0; i < blockCount; i++) {
    // Deterministic pseudo-random layout so rubble looks organic and stable
    const seedA = Math.sin(i * 12.9898 + size * 7.13) * 43758.5453;
    const seedB = Math.sin(i * 78.233 + size * 3.71) * 24634.6345;
    const fx = (seedA - Math.floor(seedA)) * 1.4 - 0.7;
    const fy = (seedB - Math.floor(seedB)) * 1.4 - 0.7;
    const [bx, by] = isoOffset(0, 0, fx * half * 0.85, fy * half * 0.85);
    const r = (kind === 'castle' ? 5.5 : 4.2) + ((i * 7) % 5);
    const col = i % 3 === 0 ? stoneLight : i % 3 === 1 ? stoneMid : stoneDark;
    g.poly([
      bx - r,
      by + r * 0.25,
      bx - r * 0.35,
      by - r * 0.65,
      bx + r * 0.7,
      by - r * 0.45,
      bx + r,
      by + r * 0.3,
      bx + r * 0.1,
      by + r * 0.65,
    ])
      .fill(col)
      .stroke({ width: 1.0, color: OUTLINE_DARK, alpha: 0.8 });
  }

  // 3. Jagged broken stone wall/tower stubs (extra monumental for destroyed Castles/Wonders)
  if (kind === 'castle') {
    const [p1x, p1y] = isoOffset(0, 0, -half * 0.42, -half * 0.28);
    const [p2x, p2y] = isoOffset(0, 0, half * 0.34, -half * 0.32);
    const [p3x, p3y] = isoOffset(0, 0, -half * 0.18, half * 0.22);
    drawIsoBox(g, p1x, p1y, 0.24, 0.22, 18, stoneLight, stoneMid, stoneDark);
    drawIsoBox(g, p2x, p2y, 0.22, 0.2, 13, stoneLight, stoneMid, stoneDark);
    drawIsoBox(g, p3x, p3y, 0.28, 0.18, 10, stoneMid, stoneDark, 0x3a3f46);
  } else if (kind === 'building') {
    const [p1x, p1y] = isoOffset(0, 0, -half * 0.26, -half * 0.22);
    drawIsoBox(g, p1x, p1y, 0.22, 0.18, 11, stoneLight, stoneMid, stoneDark);
  } else {
    drawIsoBox(g, -4, -1, 0.18, 0.16, 8, stoneLight, stoneMid, stoneDark);
  }

  // 4. Splintered charred oak roof beams crisscrossed over the ruins
  const span = Math.max(14, half * 28);
  g.moveTo(-span * 0.62, 5)
    .lineTo(span * 0.48, -11)
    .stroke({ width: 3.4, color: timberDark, cap: 'round' });
  g.moveTo(-span * 0.58, 4.5)
    .lineTo(span * 0.44, -10.5)
    .stroke({ width: 1.4, color: timberLight, cap: 'round' });

  g.moveTo(-span * 0.24, -12)
    .lineTo(span * 0.58, 7)
    .stroke({ width: 3.0, color: 0x352212, cap: 'round' });

  // 5. Faint glowing red-orange smoldering ember pockets deep in the ruins
  g.ellipse(-span * 0.12, -2, 6, 3).fill({ color: 0xff5a12, alpha: 0.45 });
  g.ellipse(-span * 0.12, -2, 2.8, 1.4).fill({ color: 0xffc648, alpha: 0.72 });
  if (kind !== 'wall') {
    g.ellipse(span * 0.22, 3, 5, 2.5).fill({ color: 0xe8480e, alpha: 0.4 });
    g.ellipse(span * 0.22, 3, 2.2, 1.1).fill({ color: 0xffb838, alpha: 0.65 });
  }

  return g;
}

// ============================================================================
// SpriteRigLibrary — Asset Preloader, Sheet Slicer & Fallback Factory
// ============================================================================

export class SpriteRigLibrary {
  private readonly textures = new Map<string, Texture>();
  private readonly failedUrls = new Set<string>();
  private readonly slicedSheets = new Map<string, Texture[][]>();
  private preloadPromise: Promise<void> | null = null;
  private loaded = false;

  /** Whether `preloadAll` has finished at least once. */
  public isLoaded(): boolean {
    return this.loaded;
  }

  /** Collect every unique image URL referenced across all three manifests. */
  private collectAllManifestUrls(): string[] {
    const urls = new Set<string>();

    const registerEntry = (entry: SpriteRigEntry): void => {
      if (entry.baseUrl) urls.add(entry.baseUrl);
      if (entry.teamMaskUrl) urls.add(entry.teamMaskUrl);
      if (entry.archVariants) {
        for (const variantUrl of Object.values(entry.archVariants)) {
          if (variantUrl) urls.add(variantUrl);
        }
      }
      if (entry.animations) {
        for (const track of Object.values(entry.animations)) {
          if (track?.sheetUrl) urls.add(track.sheetUrl);
        }
      }
    };

    for (const entry of Object.values(UNIT_SPRITE_MANIFEST)) registerEntry(entry);
    for (const entry of Object.values(BUILDING_SPRITE_MANIFEST)) registerEntry(entry);
    for (const entry of Object.values(RESOURCE_SPRITE_MANIFEST)) registerEntry(entry);
    for (const url of Object.values(RUBBLE_SPRITE_URLS)) {
      if (url) urls.add(url);
    }
    for (const url of Object.values(SPECIAL_UNIT_SPRITE_URLS)) {
      if (url) urls.add(url);
    }

    return Array.from(urls);
  }

  /**
   * Gracefully preload all unique sprite textures referenced across
   * `UNIT_SPRITE_MANIFEST`, `BUILDING_SPRITE_MANIFEST`, and `RESOURCE_SPRITE_MANIFEST`
   * using PixiJS v8 `Assets.load`.
   *
   * Missing or unreadable PNGs are caught silently and marked unavailable so
   * procedural fallbacks render cleanly without crashing.
   */
  public async preloadAll(onProgress?: (p: number) => void): Promise<void> {
    if (this.loaded) {
      onProgress?.(1);
      return;
    }
    if (this.preloadPromise) {
      await this.preloadPromise;
      onProgress?.(1);
      return;
    }

    this.preloadPromise = this.runPreload(onProgress);
    await this.preloadPromise;
  }

  private async runPreload(onProgress?: (p: number) => void): Promise<void> {
    const urls = this.collectAllManifestUrls();
    const total = urls.length;
    if (total === 0) {
      this.loaded = true;
      onProgress?.(1);
      return;
    }

    let completed = 0;
    let cursor = 0;
    const concurrency = 8;

    const loadOne = async (url: string): Promise<void> => {
      if (this.textures.has(url) || this.failedUrls.has(url)) {
        return;
      }
      try {
        const asset = await Assets.load<Texture>(url);
        if (
          asset instanceof Texture &&
          asset.source &&
          asset.width > 0 &&
          asset.height > 0
        ) {
          this.textures.set(url, asset);
        } else {
          this.failedUrls.add(url);
        }
      } catch {
        this.failedUrls.add(url);
      }
    };

    const worker = async (): Promise<void> => {
      while (cursor < total) {
        const idx = cursor++;
        const url = urls[idx];
        await loadOne(url);
        completed++;
        onProgress?.(Math.min(1, completed / total));
      }
    };

    const workers: Promise<void>[] = [];
    for (let i = 0; i < Math.min(concurrency, total); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    // Pre-slice any configured animation tracks whose sprite sheets successfully loaded
    for (const entry of Object.values(UNIT_SPRITE_MANIFEST)) {
      if (!entry.animations) continue;
      for (const track of Object.values(entry.animations)) {
        if (!track) continue;
        const baseTex = this.textures.get(track.sheetUrl);
        if (baseTex) {
          this.getOrSliceSheet(baseTex, track);
        }
      }
    }

    this.loaded = true;
    onProgress?.(1);
  }

  /**
   * Manually register a loaded Texture for a given URL (useful for runtime hot-swapping or tests).
   */
  public registerTexture(url: string, texture: Texture): void {
    this.failedUrls.delete(url);
    this.textures.set(url, texture);
  }

  /**
   * Slice a multi-direction / multi-frame sprite sheet into a cached 2D grid `[directionRow][frameCol]`
   * using PixiJS v8 `new Texture({ source: baseTex.source, frame: new Rectangle(...) })`.
   */
  private getOrSliceSheet(baseTex: Texture, track: SpriteAnimationTrack): Texture[][] | null {
    const cols = Math.max(1, Math.floor(track.frames));
    const rows = track.directions;
    const key = `${track.sheetUrl}|${rows}|${cols}`;

    const existing = this.slicedSheets.get(key);
    if (existing) {
      return existing;
    }

    const originX = baseTex.frame.x;
    const originY = baseTex.frame.y;
    const frameW = Math.floor(baseTex.frame.width / cols);
    const frameH = Math.floor(baseTex.frame.height / rows);

    if (frameW < 1 || frameH < 1) {
      return null;
    }

    const grid: Texture[][] = [];
    for (let row = 0; row < rows; row++) {
      const rowFrames: Texture[] = [];
      for (let col = 0; col < cols; col++) {
        const rect = new Rectangle(
          originX + col * frameW,
          originY + row * frameH,
          frameW,
          frameH
        );
        rowFrames.push(new Texture({ source: baseTex.source, frame: rect }));
      }
      grid.push(rowFrames);
    }

    this.slicedSheets.set(key, grid);
    return grid;
  }

  /** Returns true if a loaded multi-frame / multi-direction animation sheet exists for this unit & state. */
  public hasAnimatedTrack(unitType: UnitTypeId, animState: UnitAnimState): boolean {
    const entry = UNIT_SPRITE_MANIFEST[unitType];
    const track = entry.animations?.[animState];
    return Boolean(track && this.textures.has(track.sheetUrl));
  }

  /** Retrieve an optional team-color mask Texture if configured and loaded. */
  public getTeamMaskTexture(entry: SpriteRigEntry): Texture | null {
    if (!entry.teamMaskUrl) return null;
    return this.textures.get(entry.teamMaskUrl) ?? null;
  }

  /**
   * Resolve the best available Texture and horizontal mirror flag for a unit given
   * its animation state, elapsed state time, and facing angle in radians.
   *
   * Automatically uses sliced directional sprite sheets when configured and loaded;
   * otherwise falls back to the static isometric `baseUrl` texture (or `null` for vector fallback).
   */
  public getUnitTexture(
    unitType: UnitTypeId,
    animState: UnitAnimState,
    animTime: number,
    facingRad: number,
    options?: { arch?: ArchStyle; specialKey?: SpecialUnitSpriteKey }
  ): UnitTextureResult {
    const entry = UNIT_SPRITE_MANIFEST[unitType];
    const track = entry.animations?.[animState];

    if (track) {
      const baseTex = this.textures.get(track.sheetUrl);
      if (baseTex) {
        const grid = this.getOrSliceSheet(baseTex, track);
        if (grid && grid.length > 0) {
          const cols = Math.max(1, Math.floor(track.frames));
          const safeTime = Number.isFinite(animTime) ? Math.max(0, animTime) : 0;
          const fps = Math.max(0.01, track.fps);
          const rawFrame = Math.floor(safeTime * fps);
          const loop = track.loop ?? animState !== 'die';
          const frameIdx = loop ? rawFrame % cols : Math.min(rawFrame, cols - 1);

          let rowIdx = 0;
          let flipX = false;

          if (track.directions === 1) {
            rowIdx = 0;
            flipX = track.mirrorLeft === false ? false : shouldMirrorHorizontal(facingRad);
          } else if (track.mirrorLeft === true) {
            flipX = shouldMirrorHorizontal(facingRad);
            // Reflect tile-space angle across the isometric North-South vertical axis (pi/4)
            const effectiveFacing = flipX ? Math.PI * 0.5 - facingRad : facingRad;
            rowIdx = getDirectionIndex(effectiveFacing, track.directions);
          } else {
            flipX = false;
            rowIdx = getDirectionIndex(facingRad, track.directions);
          }

          const frameTex = grid[rowIdx]?.[frameIdx] ?? null;
          if (frameTex) {
            return { texture: frameTex, flipX, entry };
          }
        }
      }
    }

    if (options?.specialKey) {
      const specUrl = SPECIAL_UNIT_SPRITE_URLS[options.specialKey];
      const specTex = specUrl ? this.textures.get(specUrl) : undefined;
      if (specTex) {
        return {
          texture: specTex,
          flipX: shouldMirrorHorizontal(facingRad),
          entry,
        };
      }
    }

    const archUrl = options?.arch ? entry.archVariants?.[options.arch] : undefined;
    const baseTex = (archUrl ? this.textures.get(archUrl) : undefined) ?? this.textures.get(entry.baseUrl) ?? null;
    return {
      texture: baseTex,
      flipX: shouldMirrorHorizontal(facingRad),
      entry,
    };
  }

  /**
   * Resolve the architecture-appropriate Texture for a building, gracefully falling back
   * from `archVariants[arch]` -> `baseUrl` -> `null` (triggering procedural vector fallback).
   */
  public getBuildingTexture(
    buildingType: BuildingTypeId,
    arch: ArchStyle
  ): StaticTextureResult {
    const entry = BUILDING_SPRITE_MANIFEST[buildingType];
    const variantUrl = entry.archVariants?.[arch];
    const texture =
      (variantUrl ? this.textures.get(variantUrl) : undefined) ??
      this.textures.get(entry.baseUrl) ??
      null;
    return { texture, entry };
  }

  /**
   * Resolve the Texture for a map resource node (`null` triggers procedural vector fallback).
   */
  public getResourceTexture(resourceType: ResourceNodeType): StaticTextureResult {
    const entry = RESOURCE_SPRITE_MANIFEST[resourceType];
    const texture = this.textures.get(entry.baseUrl) ?? null;
    return { texture, entry };
  }

  /**
   * Resolve the preloaded crumbling rubble ruins Texture (`castle`, `building`, or `wall`),
   * returning `null` when unavailable so the procedural stone/timber pile fallback renders cleanly.
   */
  public getRubbleTexture(kind: RubbleKind): Texture | null {
    const url = RUBBLE_SPRITE_URLS[kind];
    return url ? (this.textures.get(url) ?? null) : null;
  }

  /** Create an attractive PixiJS v8 isometric crumbling stone/timber rubble pile fallback Graphic. */
  public createFallbackRubbleGraphic(
    kind: RubbleKind,
    size: number,
    arch: ArchStyle = 'west_europe'
  ): Graphics {
    return createFallbackRubbleGraphic(kind, size, arch);
  }

  /** Compute crisp procedural animation transform for single-frame sprites. */
  public computeProceduralTransform(
    style: SpriteRigEntry['proceduralStyle'],
    animState: UnitAnimState,
    animTime: number,
    facingRad: number
  ): ProceduralTransform {
    return computeProceduralTransform(style, animState, animTime, facingRad);
  }

  /** Create an attractive PixiJS v8 isometric medieval vector fallback Graphic for a unit. */
  public createFallbackUnitGraphic(
    unitType: UnitTypeId,
    teamColorHex: string | number
  ): Graphics {
    return createFallbackUnitGraphic(unitType, teamColorHex);
  }

  /** Create an attractive PixiJS v8 isometric medieval vector fallback Graphic for a building. */
  public createFallbackBuildingGraphic(
    buildingType: BuildingTypeId,
    arch: ArchStyle,
    size: number,
    teamColorHex: string | number
  ): Graphics {
    return createFallbackBuildingGraphic(buildingType, arch, size, teamColorHex);
  }

  /** Create an attractive PixiJS v8 isometric medieval vector fallback Graphic for a resource node. */
  public createFallbackResourceGraphic(resourceType: ResourceNodeType): Graphics {
    return createFallbackResourceGraphic(resourceType);
  }

  /** Destroy cached sub-frame textures (preserving shared base sources owned by Assets). */
  public dispose(): void {
    for (const grid of this.slicedSheets.values()) {
      for (const row of grid) {
        for (const tex of row) {
          tex.destroy(false);
        }
      }
    }
    this.slicedSheets.clear();
    this.textures.clear();
    this.failedUrls.clear();
    this.preloadPromise = null;
    this.loaded = false;
  }
}
