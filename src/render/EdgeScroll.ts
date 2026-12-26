// Pure viewport edge-scroll direction & intensity math for RTS camera panning.
// Supports moving the pointer toward AND past any of the 4 screen edges (left, right, up, down)
// while avoiding accidental scrolling when clicking centered HUD buttons.

export interface EdgeScrollInput {
  pointerX: number;
  pointerY: number;
  viewWidth: number;
  viewHeight: number;
  overInteractiveHud: boolean;
  outEdgeX: -1 | 0 | 1;
  outEdgeY: -1 | 0 | 1;
}

export interface EdgeScrollVector {
  x: number; // -1..1
  y: number; // -1..1
}

export const EDGE_MARGIN_CANVAS_X = 32;
export const EDGE_MARGIN_CANVAS_Y = 26;
export const EDGE_MARGIN_HUD_BUTTON_PX = 12;
export const EDGE_EXIT_CORNER_PX = 84;

function edgeIntensity(distFromEdge: number, margin: number): number {
  if (distFromEdge >= margin) return 0;
  if (distFromEdge <= 0) return 1;
  // Smooth ramp from 0.35 at outer edge of margin to 1.0 right at the screen border
  const t = 1 - distFromEdge / margin;
  return 0.35 + 0.65 * t;
}

/**
 * Determines which screen edge(s) the cursor exited from when leaving the browser viewport.
 * Handles both out-of-bounds coordinates (<= 0 or >= size) and fast mouse flicks whose last
 * reported mouseleave coordinates sit slightly inside the viewport border.
 */
export function detectViewportExitEdge(
  clientX: number,
  clientY: number,
  rectLeft: number,
  rectTop: number,
  rectRight: number,
  rectBottom: number
): { outEdgeX: -1 | 0 | 1; outEdgeY: -1 | 0 | 1 } {
  const dLeft = clientX - rectLeft;
  const dRight = rectRight - clientX;
  const dTop = clientY - rectTop;
  const dBottom = rectBottom - clientY;

  let outEdgeX: -1 | 0 | 1 = 0;
  let outEdgeY: -1 | 0 | 1 = 0;

  if (dLeft <= 2) outEdgeX = -1;
  else if (dRight <= 2) outEdgeX = 1;

  if (dTop <= 2) outEdgeY = -1;
  else if (dBottom <= 2) outEdgeY = 1;

  // Fast mouse exit: pick the nearest border (plus secondary border if exiting near a corner)
  if (outEdgeX === 0 && outEdgeY === 0) {
    const minH = Math.min(dLeft, dRight);
    const minV = Math.min(dTop, dBottom);

    if (minH <= minV) {
      outEdgeX = dLeft <= dRight ? -1 : 1;
      if (minV <= EDGE_EXIT_CORNER_PX) {
        outEdgeY = dTop <= dBottom ? -1 : 1;
      }
    } else {
      outEdgeY = dTop <= dBottom ? -1 : 1;
      if (minH <= EDGE_EXIT_CORNER_PX) {
        outEdgeX = dLeft <= dRight ? -1 : 1;
      }
    }
  } else {
    // Also catch corner exits where one axis crossed <= 2 and the other is right beside the edge
    if (outEdgeX === 0) {
      if (dLeft <= EDGE_EXIT_CORNER_PX) outEdgeX = -1;
      else if (dRight <= EDGE_EXIT_CORNER_PX) outEdgeX = 1;
    }
    if (outEdgeY === 0) {
      if (dTop <= EDGE_EXIT_CORNER_PX) outEdgeY = -1;
      else if (dBottom <= EDGE_EXIT_CORNER_PX) outEdgeY = 1;
    }
  }

  return { outEdgeX, outEdgeY };
}

/**
 * Computes normalized edge-scroll vector `(x, y)` in `[-1, 1]` for the current pointer state.
 */
export function computeEdgeScrollVector(input: EdgeScrollInput): EdgeScrollVector {
  let ex = 0;
  let ey = 0;

  if (input.outEdgeX !== 0 || input.outEdgeY !== 0) {
    ex = input.outEdgeX;
    ey = input.outEdgeY;
  } else {
    const marginX = input.overInteractiveHud ? EDGE_MARGIN_HUD_BUTTON_PX : EDGE_MARGIN_CANVAS_X;
    const marginY = input.overInteractiveHud ? EDGE_MARGIN_HUD_BUTTON_PX : EDGE_MARGIN_CANVAS_Y;

    const dLeft = input.pointerX;
    const dRight = input.viewWidth - input.pointerX;
    const dTop = input.pointerY;
    const dBottom = input.viewHeight - input.pointerY;

    if (dLeft < marginX) {
      ex = -edgeIntensity(dLeft, marginX);
    } else if (dRight < marginX) {
      ex = edgeIntensity(dRight, marginX);
    }

    if (dTop < marginY) {
      ey = -edgeIntensity(dTop, marginY);
    } else if (dBottom < marginY) {
      ey = edgeIntensity(dBottom, marginY);
    }
  }

  const len = Math.hypot(ex, ey);
  if (len > 1) {
    ex /= len;
    ey /= len;
  }

  return { x: ex, y: ey };
}
