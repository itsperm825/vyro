import { pixelsToTicks, TICKS_PER_SECOND, ticksToPixels } from "./timebase";

// 0.05 px/s fits ~5.5 hours in 1000px and ~10 hours in 1800px
export const MIN_TIMELINE_PPS = 0.05;
export const MAX_TIMELINE_PPS = 400;

const NICE_TICK_INTERVALS_SEC = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200,
] as const;

export function roundTimelinePps(pps: number): number {
  const clamped = Math.max(MIN_TIMELINE_PPS, Math.min(MAX_TIMELINE_PPS, pps));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Computes the exact zoom level (`px/s`) that fits `durationTicks` horizontally
 * inside `viewportWidthPx` (with comfortable right margin).
 */
export function computeFitTimelinePps(
  durationTicks: number,
  viewportWidthPx: number
): number {
  const usableWidthPx = Math.max(200, viewportWidthPx - 80);
  const seconds = Math.max(10, durationTicks / TICKS_PER_SECOND);
  return roundTimelinePps(usableWidthPx / seconds);
}

/**
 * Picks a readable ruler tick interval so labels stay spaced >= ~72px apart
 * even when zoomed out to multi-hour timelines.
 */
export function computeTickStepSeconds(pixelsPerSecond: number): number {
  const safePps = Math.max(MIN_TIMELINE_PPS, pixelsPerSecond);
  for (const step of NICE_TICK_INTERVALS_SEC) {
    if (step * safePps >= 72) return step;
  }
  return NICE_TICK_INTERVALS_SEC[NICE_TICK_INTERVALS_SEC.length - 1];
}

export function formatRulerLabel(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatPpsLabel(pps: number): string {
  if (pps < 1) return `${pps.toFixed(2)}px/s`;
  if (pps < 10) return `${pps.toFixed(1)}px/s`;
  return `${Math.round(pps)}px/s`;
}

export function ppsToSliderValue(
  pps: number,
  minPps = MIN_TIMELINE_PPS,
  maxPps = MAX_TIMELINE_PPS
): number {
  const safeMin = Math.max(0.001, minPps);
  const clamped = Math.max(safeMin, Math.min(maxPps, pps));
  const ratio = Math.log(clamped / safeMin) / Math.log(maxPps / safeMin);
  return Math.round(ratio * 1000);
}

export function sliderValueToPps(
  value: number,
  minPps = MIN_TIMELINE_PPS,
  maxPps = MAX_TIMELINE_PPS
): number {
  const safeMin = Math.max(0.001, minPps);
  const ratio = Math.max(0, Math.min(1, value / 1000));
  return roundTimelinePps(safeMin * Math.pow(maxPps / safeMin, ratio));
}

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
  /** Optional minimum zoom floor override. */
  minPps?: number;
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
  const {
    currentPps,
    deltaY,
    scrollLeft,
    pointerOffsetInViewport,
    headerWidthPx,
    minPps = MIN_TIMELINE_PPS,
  } = params;

  const lanePointerX = Math.max(0, pointerOffsetInViewport - headerWidthPx);
  const currentLaneX = Math.max(0, scrollLeft + lanePointerX);
  const anchorTicks = pixelsToTicks(currentLaneX, currentPps);

  // Multiplicative zoom feels consistent from 0.05 px/s (hours) to 400 px/s (frames)
  const zoomFactor = deltaY < 0 ? 1.18 : 1 / 1.18;
  const rawNextPps = Math.round(currentPps * zoomFactor * 1000) / 1000;
  let nextPps = Math.max(minPps, Math.min(MAX_TIMELINE_PPS, rawNextPps));

  // Ensure a measurable step when zooming isn't already clamped at min/max
  if (nextPps === currentPps) {
    if (deltaY < 0 && currentPps < MAX_TIMELINE_PPS) {
      nextPps = Math.min(MAX_TIMELINE_PPS, currentPps + 0.01);
    }
    if (deltaY > 0 && currentPps > minPps) {
      nextPps = Math.max(minPps, currentPps - 0.01);
    }
  }

  const nextLaneX = ticksToPixels(anchorTicks, nextPps);
  const nextScrollLeft = Math.max(0, Math.round(nextLaneX - lanePointerX));

  return {
    nextPps,
    nextScrollLeft,
    anchorTicks,
  };
}

/**
 * Single authoritative pointer -> canonical tick transformation shared by
 * ruler scrubbing, playhead dragging, and click-to-seek.
 * Always clamps to non-negative timeline coordinates.
 */
export function computeTimelinePointerTicks(params: {
  clientX: number;
  containerLeft: number;
  scrollLeft: number;
  headerWidthPx: number;
  pixelsPerSecond: number;
}): number {
  const { clientX, containerLeft, scrollLeft, headerWidthPx, pixelsPerSecond } =
    params;
  const laneX = Math.max(0, clientX - containerLeft + scrollLeft - headerWidthPx);
  return Math.max(0, pixelsToTicks(laneX, pixelsPerSecond));
}

/**
 * Returns horizontal scroll delta (px per animation frame) while dragging the playhead
 * near the left (sticky header boundary) or right viewport edges.
 */
export function computeEdgeAutoScrollDelta(params: {
  clientX: number;
  containerLeft: number;
  containerRight: number;
  headerWidthPx: number;
  edgeZonePx?: number;
  maxSpeedPx?: number;
}): number {
  const {
    clientX,
    containerLeft,
    containerRight,
    headerWidthPx,
    edgeZonePx = 40,
    maxSpeedPx = 28,
  } = params;
  const laneLeftEdge = containerLeft + headerWidthPx;
  if (clientX < laneLeftEdge + edgeZonePx) {
    const depth = Math.min(1, (laneLeftEdge + edgeZonePx - clientX) / (edgeZonePx * 2));
    return -Math.max(2, Math.round(depth * maxSpeedPx));
  }
  if (clientX > containerRight - edgeZonePx) {
    const depth = Math.min(1, (clientX - (containerRight - edgeZonePx)) / (edgeZonePx * 2));
    return Math.max(2, Math.round(depth * maxSpeedPx));
  }
  return 0;
}
