import { describe, expect, it } from 'vitest';
import { computeEdgeScrollVector, detectViewportExitEdge } from '../src/render/EdgeScroll';

describe('viewport edge scrolling', () => {
  const W = 1280;
  const H = 720;

  it('does not scroll when pointer rests in the interior or centered on a HUD button', () => {
    expect(
      computeEdgeScrollVector({
        pointerX: 640,
        pointerY: 360,
        viewWidth: W,
        viewHeight: H,
        overInteractiveHud: false,
        outEdgeX: 0,
        outEdgeY: 0,
      }),
    ).toEqual({ x: 0, y: 0 });

    // Hovering center of a top-bar button (y = 22) should not accidentally scroll upward
    expect(
      computeEdgeScrollVector({
        pointerX: 640,
        pointerY: 22,
        viewWidth: W,
        viewHeight: H,
        overInteractiveHud: true,
        outEdgeX: 0,
        outEdgeY: 0,
      }),
    ).toEqual({ x: 0, y: 0 });
  });

  it('scrolls smoothly in all 4 directions when approaching screen edges (including over HUD edges)', () => {
    const left = computeEdgeScrollVector({
      pointerX: 4,
      pointerY: 360,
      viewWidth: W,
      viewHeight: H,
      overInteractiveHud: false,
      outEdgeX: 0,
      outEdgeY: 0,
    });
    expect(left.x).toBeLessThan(-0.8);
    expect(left.y).toBe(0);

    const right = computeEdgeScrollVector({
      pointerX: W - 4,
      pointerY: 360,
      viewWidth: W,
      viewHeight: H,
      overInteractiveHud: false,
      outEdgeX: 0,
      outEdgeY: 0,
    });
    expect(right.x).toBeGreaterThan(0.8);
    expect(right.y).toBe(0);

    // Top edge scrolls UP even over the top HUD bar
    const up = computeEdgeScrollVector({
      pointerX: 640,
      pointerY: 2,
      viewWidth: W,
      viewHeight: H,
      overInteractiveHud: true,
      outEdgeX: 0,
      outEdgeY: 0,
    });
    expect(up.x).toBe(0);
    expect(up.y).toBeLessThan(-0.8);

    // Bottom edge scrolls DOWN even over the bottom HUD panel
    const down = computeEdgeScrollVector({
      pointerX: 640,
      pointerY: H - 2,
      viewWidth: W,
      viewHeight: H,
      overInteractiveHud: true,
      outEdgeX: 0,
      outEdgeY: 0,
    });
    expect(down.x).toBe(0);
    expect(down.y).toBeGreaterThan(0.8);
  });

  it('continues scrolling at full speed when pointer moves past any viewport edge or corner', () => {
    expect(detectViewportExitEdge(-6, 360, 0, 0, W, H)).toEqual({ outEdgeX: -1, outEdgeY: 0 });
    expect(detectViewportExitEdge(W + 8, 360, 0, 0, W, H)).toEqual({ outEdgeX: 1, outEdgeY: 0 });
    expect(detectViewportExitEdge(640, -5, 0, 0, W, H)).toEqual({ outEdgeX: 0, outEdgeY: -1 });
    expect(detectViewportExitEdge(640, H + 5, 0, 0, W, H)).toEqual({ outEdgeX: 0, outEdgeY: 1 });

    // Fast flick exiting near the right border with last coordinate slightly inside still scrolls right
    expect(detectViewportExitEdge(W - 30, 360, 0, 0, W, H)).toEqual({ outEdgeX: 1, outEdgeY: 0 });

    // Diagonal corner exit normalizes speed to unit length
    const cornerExit = detectViewportExitEdge(W + 4, -4, 0, 0, W, H);
    expect(cornerExit).toEqual({ outEdgeX: 1, outEdgeY: -1 });

    const vec = computeEdgeScrollVector({
      pointerX: W,
      pointerY: 0,
      viewWidth: W,
      viewHeight: H,
      overInteractiveHud: false,
      outEdgeX: cornerExit.outEdgeX,
      outEdgeY: cornerExit.outEdgeY,
    });
    expect(vec.x).toBeCloseTo(Math.SQRT1_2, 5);
    expect(vec.y).toBeCloseTo(-Math.SQRT1_2, 5);
  });
});
