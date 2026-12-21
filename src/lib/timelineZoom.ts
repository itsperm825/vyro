import { pixelsToTicks, ticksToPixels } from "./timebase";

export const MIN_TIMELINE_PPS = 10;
export const MAX_TIMELINE_PPS = 400;

export interface CursorZoomParams {
  currentPps: number;
  /** Positive deltaY = wheel down (zoom out), negative deltaY = wheel up (zoom in). */
  deltaY: number;
  /** Current horizontal scroll offset of the timeline scroll container (px). */
  scrollLeft: number;
  /** Mouse pointer X coordinate relative to the scroll container's left edge (px). */
  pointerOffsetInViewport: number;
  /** Width of the sticky left track header column (px). */
  headerWidthPx: number;
}

export interface CursorZoomResult {
  nextPps: number;
  nextScrollLeft: number;
  anchorTicks: number;
}

/**
 * Computes a new timeline zoom level (`pixelsPerSecond`) and compensated `scrollLeft`
 * so the exact canonical tick position underneath the mouse pointer remains stationary.
 */
export function computeCursorCenteredZoom(
  params: CursorZoomParams
): CursorZoomResult {
  const { currentPps, deltaY, scrollLeft, pointerOffsetInViewport, headerWidthPx } =
    params;

  const lanePointerX = Math.max(0, pointerOffsetInViewport - headerWidthPx);
  const currentLaneX = Math.max(0, scrollLeft + lanePointerX);
  const anchorTicks = pixelsToTicks(currentLaneX, currentPps);

  // Multiplicative zoom feels consistent across narrow (10 px/s) and wide (400 px/s) scales
  const zoomFactor = deltaY < 0 ? 1.18 : 1 / 1.18;
  const rawNextPps = Math.round(currentPps * zoomFactor);
  let nextPps = Math.max(MIN_TIMELINE_PPS, Math.min(MAX_TIMELINE_PPS, rawNextPps));

  // Ensure at least 1 px/s step when zooming isn't already clamped at min/max
  if (nextPps === currentPps) {
    if (deltaY < 0 && currentPps < MAX_TIMELINE_PPS) nextPps = currentPps + 1;
    if (deltaY > 0 && currentPps > MIN_TIMELINE_PPS) nextPps = currentPps - 1;
  }

  const nextLaneX = ticksToPixels(anchorTicks, nextPps);
  const nextScrollLeft = Math.max(0, Math.round(nextLaneX - lanePointerX));

  return {
    nextPps,
    nextScrollLeft,
    anchorTicks,
  };
}
