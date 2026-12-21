import { describe, expect, it } from "vitest";
import { pixelsToTicks, ticksToPixels } from "./timebase";
import {
  computeCursorCenteredZoom,
  MAX_TIMELINE_PPS,
  MIN_TIMELINE_PPS,
} from "./timelineZoom";

describe("timelineZoom (Ctrl + Mouse Wheel cursor-centered zoom)", () => {
  it("zooms in on negative deltaY and zooms out on positive deltaY", () => {
    const zoomIn = computeCursorCenteredZoom({
      currentPps: 50,
      deltaY: -100,
      scrollLeft: 200,
      pointerOffsetInViewport: 560,
      headerWidthPx: 160,
    });
    expect(zoomIn.nextPps).toBeGreaterThan(50);

    const zoomOut = computeCursorCenteredZoom({
      currentPps: 50,
      deltaY: 100,
      scrollLeft: 200,
      pointerOffsetInViewport: 560,
      headerWidthPx: 160,
    });
    expect(zoomOut.nextPps).toBeLessThan(50);
  });

  it("preserves the exact time position underneath the mouse cursor when zooming", () => {
    const headerWidthPx = 160;
    const pointerOffsetInViewport = 560; // 400px into the track lane
    const lanePointerX = pointerOffsetInViewport - headerWidthPx;
    const currentPps = 60;
    const scrollLeft = 300; // lane X under cursor = 700px

    const beforeTicks = pixelsToTicks(scrollLeft + lanePointerX, currentPps);
    const zoomedIn = computeCursorCenteredZoom({
      currentPps,
      deltaY: -100,
      scrollLeft,
      pointerOffsetInViewport,
      headerWidthPx,
    });

    expect(zoomedIn.anchorTicks).toBe(beforeTicks);
    const afterLaneX = ticksToPixels(beforeTicks, zoomedIn.nextPps);
    const resultingPointerLaneX = afterLaneX - zoomedIn.nextScrollLeft;
    // Allow <= 1px integer scrollLeft rounding
    expect(Math.abs(resultingPointerLaneX - lanePointerX)).toBeLessThanOrEqual(1);

    // Zoom back out and verify cursor anchor stays aligned
    const zoomedOut = computeCursorCenteredZoom({
      currentPps: zoomedIn.nextPps,
      deltaY: 100,
      scrollLeft: zoomedIn.nextScrollLeft,
      pointerOffsetInViewport,
      headerWidthPx,
    });
    const afterOutLaneX = ticksToPixels(zoomedOut.anchorTicks, zoomedOut.nextPps);
    expect(Math.abs(afterOutLaneX - zoomedOut.nextScrollLeft - lanePointerX)).toBeLessThanOrEqual(1);
  });

  it("clamps zoom level within [MIN_TIMELINE_PPS, MAX_TIMELINE_PPS] and never yields negative scrollLeft", () => {
    const clampedMin = computeCursorCenteredZoom({
      currentPps: MIN_TIMELINE_PPS,
      deltaY: 100,
      scrollLeft: 0,
      pointerOffsetInViewport: 180,
      headerWidthPx: 160,
    });
    expect(clampedMin.nextPps).toBe(MIN_TIMELINE_PPS);
    expect(clampedMin.nextScrollLeft).toBeGreaterThanOrEqual(0);

    const clampedMax = computeCursorCenteredZoom({
      currentPps: MAX_TIMELINE_PPS,
      deltaY: -100,
      scrollLeft: 100,
      pointerOffsetInViewport: 400,
      headerWidthPx: 160,
    });
    expect(clampedMax.nextPps).toBe(MAX_TIMELINE_PPS);
    expect(clampedMax.nextScrollLeft).toBeGreaterThanOrEqual(0);
  });
});
