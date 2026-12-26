// True 2:1 Age of Empires II Isometric Projection & Directional Math

import type { Vec2 } from '../core/types';

/** Full tile diamond width in world pixels at 1.0 zoom */
export const TILE_W = 96;
/** Full tile diamond height in world pixels at 1.0 zoom (exact 2:1 isometric ratio) */
export const TILE_H = 48;
/** Half tile width (horizontal step per tile axis) */
export const HALF_TILE_W = TILE_W / 2;
/** Half tile height (vertical step per tile axis) */
export const HALF_TILE_H = TILE_H / 2;
/** Vertical pixel lift per integer elevation level (0..3) */
export const ELEV_H = 38;

const TAU = Math.PI * 2;
const MIRROR_EPSILON = 1e-4;

/**
 * Project continuous tile-space coordinates (tx, ty) and elevation (0..3)
 * into 2:1 isometric world pixel coordinates.
 *
 * Tile axes:
 * - +tx goes South-East (+x, +y on screen)
 * - +ty goes South-West (-x, +y on screen)
 * - +elevation lifts straight up (-y on screen)
 */
export function tileToScreen(tx: number, ty: number, elevation = 0): Vec2 {
  return {
    x: (tx - ty) * HALF_TILE_W,
    y: (tx + ty) * HALF_TILE_H - elevation * ELEV_H,
  };
}

/**
 * Invert 2:1 isometric world pixel coordinates (wx, wy) back to continuous tile coordinates.
 *
 * When `getElevation` is provided, runs iterative elevation refinement (at least 2 steps,
 * early-exiting once elevation converges, capped at 3 steps for 3-tier hills) so clicking
 * on elevated plateaus and hill slopes accurately selects the exact tile under the cursor.
 */
export function screenToTile(
  wx: number,
  wy: number,
  getElevation?: (tx: number, ty: number) => number
): Vec2 {
  const a = wx / HALF_TILE_W;
  const b0 = wy / HALF_TILE_H;
  let tx = (a + b0) * 0.5;
  let ty = (b0 - a) * 0.5;

  if (getElevation) {
    let prevElev = 0;
    for (let step = 0; step < 3; step++) {
      const elev = getElevation(tx, ty);
      if (!Number.isFinite(elev) || Math.abs(elev - prevElev) < 1e-4) {
        break;
      }
      prevElev = elev;
      const bAdj = (wy + elev * ELEV_H) / HALF_TILE_H;
      tx = (a + bAdj) * 0.5;
      ty = (bAdj - a) * 0.5;
    }
  }

  return { x: tx, y: ty };
}

/**
 * Painter's algorithm depth key for clean isometric back-to-front Y-sorting.
 * Larger `tx + ty` values are closer to the camera (drawn on top).
 */
export function getIsoDepth(tx: number, ty: number, bias = 0): number {
  return tx + ty + bias;
}

/**
 * Quantize a tile-space facing angle in radians into a sprite-sheet row index `0..(numDirections - 1)`.
 *
 * Convention matches `UnitEntity.facing` and `SpriteAnimationTrack`:
 * - `0` radians = `+x` in tile space = South-East (front-right in isometric view) => index `0`.
 * - Angles increase clockwise on screen: SE -> S -> SW -> W -> NW -> N -> NE -> E.
 */
export function getDirectionIndex(
  facingRad: number,
  numDirections: 1 | 4 | 8 | 16
): number {
  if (numDirections === 1 || !Number.isFinite(facingRad)) {
    return 0;
  }
  const normalized = ((facingRad % TAU) + TAU) % TAU;
  const sector = TAU / numDirections;
  return Math.floor((normalized + sector * 0.5) / sector) % numDirections;
}

/**
 * Determine whether a base South-East-facing isometric sprite should be horizontally mirrored
 * for the given tile-space facing angle `facingRad`.
 *
 * In 2:1 isometric projection, screen horizontal movement is proportional to
 * `vx - vy = cos(facingRad) - sin(facingRad)`. Negative values face left (SW / W / NW).
 */
export function shouldMirrorHorizontal(facingRad: number): boolean {
  if (!Number.isFinite(facingRad)) {
    return false;
  }
  const screenDx = Math.cos(facingRad) - Math.sin(facingRad);
  return screenDx < -MIRROR_EPSILON;
}

/**
 * Return the unit screen-space direction vector corresponding to a tile-space facing angle.
 * Useful for directional weapon lunges, knockback, siege recoil, and projectile offsets.
 */
export function getScreenFacingVector(facingRad: number): Vec2 {
  if (!Number.isFinite(facingRad)) {
    return { x: 0.89442719, y: 0.4472136 }; // Default SE (2:1 normalized)
  }
  const vx = Math.cos(facingRad);
  const vy = Math.sin(facingRad);
  const sx = (vx - vy) * HALF_TILE_W;
  const sy = (vx + vy) * HALF_TILE_H;
  const len = Math.hypot(sx, sy);
  if (len < 1e-6) {
    return { x: 0.89442719, y: 0.4472136 };
  }
  return { x: sx / len, y: sy / len };
}

/**
 * Return the four screen-space diamond corner points (top, right, bottom, left)
 * of the unit tile `(tx, ty)` at a given uniform elevation.
 */
export function getTileDiamondPoints(
  tx: number,
  ty: number,
  elevation = 0
): [Vec2, Vec2, Vec2, Vec2] {
  const top = tileToScreen(tx, ty, elevation);
  return [
    top,
    { x: top.x + HALF_TILE_W, y: top.y + HALF_TILE_H },
    { x: top.x, y: top.y + TILE_H },
    { x: top.x - HALF_TILE_W, y: top.y + HALF_TILE_H },
  ];
}
