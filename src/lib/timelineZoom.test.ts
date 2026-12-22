import { describe, expect, it } from "vitest";
import { pixelsToTicks, TICKS_PER_SECOND, ticksToPixels } from "./timebase";
import {
  computeCursorCenteredZoom,
  computeEdgeAutoScrollDelta,
  computeFitTimelinePps,
  computeTickStepSeconds,
  computeTimelinePointerTicks,
  formatPpsLabel,
  formatRulerLabel,
  MAX_TIMELINE_PPS,
  MIN_TIMELINE_PPS,
  ppsToSliderValue,
  sliderValueToPps,
} from "./timelineZoom";

describe("timelineZoom (extended range, fit, ruler & cursor-centered zoom)", () => {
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

  it("supports fractional zoom smoothly below 10 px/s for long timelines", () => {
    const zoomedOut = computeCursorCenteredZoom({
      currentPps: 0.5,
      deltaY: 100,
      scrollLeft: 200,
      pointerOffsetInViewport: 560,
      headerWidthPx: 160,
    });
    expect(zoomedOut.nextPps).toBeGreaterThan(MIN_TIMELINE_PPS);
    expect(zoomedOut.nextPps).toBeLessThan(0.5);

    const zoomedIn = computeCursorCenteredZoom({
      currentPps: zoomedOut.nextPps,
      deltaY: -100,
      scrollLeft: zoomedOut.nextScrollLeft,
      pointerOffsetInViewport: 560,
      headerWidthPx: 160,
    });
    expect(zoomedIn.nextPps).toBeGreaterThan(zoomedOut.nextPps);
  });

  it("computes Fit zoom for 30s, 10m, and 1h+ timelines", () => {
    const viewportW = 1080; // usable = 1000px
    const pps30s = computeFitTimelinePps(30 * TICKS_PER_SECOND, viewportW);
    expect(pps30s).toBeCloseTo(1000 / 30, 2);

    const pps10m = computeFitTimelinePps(600 * TICKS_PER_SECOND, viewportW);
    expect(pps10m).toBeCloseTo(1000 / 600, 2);

    const pps1h = computeFitTimelinePps(3600 * TICKS_PER_SECOND, viewportW);
    expect(pps1h).toBeGreaterThanOrEqual(MIN_TIMELINE_PPS);
    expect(pps1h).toBeCloseTo(1000 / 3600, 2);

    const pps3h = computeFitTimelinePps(10800 * TICKS_PER_SECOND, viewportW);
    expect(pps3h).toBeGreaterThanOrEqual(MIN_TIMELINE_PPS);
    expect(pps3h).toBeLessThan(pps1h);
  });

  it("picks spaced ruler intervals and formats labels across hours", () => {
    expect(computeTickStepSeconds(100)).toBe(1);
    expect(computeTickStepSeconds(10)).toBe(10);
    expect(computeTickStepSeconds(0.2)).toBeGreaterThanOrEqual(300);
    expect(computeTickStepSeconds(MIN_TIMELINE_PPS)).toBeGreaterThanOrEqual(1800);

    expect(formatRulerLabel(0)).toBe("0s");
    expect(formatRulerLabel(45)).toBe("45s");
    expect(formatRulerLabel(90)).toBe("1:30");
    expect(formatRulerLabel(3661)).toBe("1:01:01");

    expect(formatPpsLabel(0.25)).toBe("0.25px/s");
    expect(formatPpsLabel(2.5)).toBe("2.5px/s");
    expect(formatPpsLabel(40)).toBe("40px/s");
  });

  it("round-trips logarithmic zoom slider values across the full range", () => {
    for (const pps of [MIN_TIMELINE_PPS, 0.25, 1, 10, 40, 120, MAX_TIMELINE_PPS]) {
      const sliderVal = ppsToSliderValue(pps);
      const back = sliderValueToPps(sliderVal);
      expect(Math.abs(back - pps) / pps).toBeLessThan(0.02);
    }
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

  it("maps pointer coordinates accurately and clamps to time zero across scroll offsets", () => {
    // Scrolled 400px right, pointer at exact sticky header right edge -> 400px = 10s at 40px/s
    expect(
      computeTimelinePointerTicks({
        clientX: 160,
        containerLeft: 0,
        scrollLeft: 400,
        headerWidthPx: 160,
        pixelsPerSecond: 40,
      })
    ).toBe(10 * TICKS_PER_SECOND);

    // At scrollLeft 0, dragging inside sticky header clamps strictly to 0
    expect(
      computeTimelinePointerTicks({
        clientX: 20,
        containerLeft: 0,
        scrollLeft: 0,
        headerWidthPx: 160,
        pixelsPerSecond: 40,
      })
    ).toBe(0);
  });

  it("triggers left/right edge auto-scroll during playhead drag and stops inside viewport", () => {
    expect(
      computeEdgeAutoScrollDelta({
        clientX: 150, // inside sticky header
        containerLeft: 0,
        containerRight: 1000,
        headerWidthPx: 160,
      })
    ).toBeLessThan(0);

    expect(
      computeEdgeAutoScrollDelta({
        clientX: 995, // near right viewport edge
        containerLeft: 0,
        containerRight: 1000,
        headerWidthPx: 160,
      })
    ).toBeGreaterThan(0);

    expect(
      computeEdgeAutoScrollDelta({
        clientX: 500, // center of lane
        containerLeft: 0,
        containerRight: 1000,
        headerWidthPx: 160,
      })
    ).toBe(0);
  });
});
