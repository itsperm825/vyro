import { describe, expect, it } from "vitest";
import {
  clampTicks,
  convertPtsToProjectFrame,
  convertRationalToTicks,
  formatDurationShort,
  formatTimecode,
  formatTimecodeMs,
  framesToTicks,
  pixelsToTicks,
  snapTicksToFrame,
  TICKS_PER_SECOND,
  ticksPerFrame,
  ticksToFrames,
  ticksToMicros,
  ticksToPixels,
} from "./timebase";
import type { FpsTimebase } from "../types/editor";

describe("canonical rational tick timebase (integer + NTSC + arbitrary PTS)", () => {
  it("uses exact integer ticks per frame for 24, 30, 60 and NTSC 23.976, 29.97, 59.94", () => {
    const rates: [FpsTimebase, number][] = [
      [23.976, 1_471_470],
      [24, 1_470_000],
      [29.97, 1_177_176],
      [30, 1_176_000],
      [59.94, 588_588],
      [60, 588_000],
    ];
    for (const [fps, expected] of rates) {
      expect(Number.isInteger(ticksPerFrame(fps))).toBe(true);
      expect(ticksPerFrame(fps)).toBe(expected);
    }
  });

  it("accumulates ZERO rounding drift across 1 hour at 24/30/60 and 24,000 frames at 24000/1001", () => {
    for (const fps of [24, 30, 60] as FpsTimebase[]) {
      const step = ticksPerFrame(fps);
      const totalSeconds = 3600;
      const totalFrames = fps * totalSeconds;
      let pos = 0;
      for (let i = 0; i < totalFrames; i++) pos += step;
      expect(pos).toBe(totalSeconds * TICKS_PER_SECOND);
      expect(ticksToFrames(pos, fps)).toBe(totalFrames);
      expect(formatTimecode(pos, fps)).toBe("01:00:00:00");
      expect(ticksToMicros(pos)).toBe(totalSeconds * 1_000_000);
    }

    // Exact NTSC check: 24,000 frames at 24000/1001 fps == exactly 1,001 seconds
    const ntsc23Step = ticksPerFrame(23.976);
    let pos23 = 0;
    for (let i = 0; i < 24_000; i++) pos23 += ntsc23Step;
    expect(pos23).toBe(1001 * TICKS_PER_SECOND);

    // Exact NTSC check: 30,000 frames at 30000/1001 fps == exactly 1,001 seconds
    const ntsc29Step = ticksPerFrame(29.97);
    let pos29 = 0;
    for (let i = 0; i < 30_000; i++) pos29 += ntsc29Step;
    expect(pos29).toBe(1001 * TICKS_PER_SECOND);
  });

  it("converts arbitrary source PTS rational timebases safely via BigInt without drift", () => {
    expect(convertRationalToTicks(90_000, 1, 90_000)).toBe(TICKS_PER_SECOND);
    expect(convertRationalToTicks(12_800, 1, 12_800)).toBe(TICKS_PER_SECOND);
    expect(convertRationalToTicks(15_360, 1, 15_360)).toBe(TICKS_PER_SECOND);
    expect(convertRationalToTicks(1001, 1, 24_000)).toBe(1_471_470);
    expect(convertRationalToTicks(1001, 1, 30_000)).toBe(1_177_176);
    expect(convertRationalToTicks(1001, 1, 60_000)).toBe(588_588);

    // Non-dividing prime timebase 1/7777 over 3 hours: exact second boundaries, <= 0.5 tick error
    const primeDen = 7777;
    for (const sec of [1, 60, 3600, 10800]) {
      expect(convertRationalToTicks(sec * primeDen, 1, primeDen)).toBe(
        sec * TICKS_PER_SECOND
      );
    }
    for (let k = 0; k < 500; k++) {
      const got = convertRationalToTicks(k, 1, primeDen);
      const exact = (k * TICKS_PER_SECOND) / primeDen;
      expect(Math.abs(got - exact)).toBeLessThanOrEqual(0.5);
    }

    // Halfway rounding policy check (ties away from zero)
    expect(convertRationalToTicks(1, 1, 2 * TICKS_PER_SECOND)).toBe(1);
    expect(convertRationalToTicks(-1, 1, 2 * TICKS_PER_SECOND)).toBe(-1);

    // Cross-timebase NTSC 60000/1001 source -> 24fps project frame
    expect(convertPtsToProjectFrame(60_000_000, 1, 60_000, 24)).toBe(24_000);
  });

  it("snaps arbitrary ticks cleanly to exact frame boundaries", () => {
    expect(snapTicksToFrame(ticksPerFrame(24) + 100, 24)).toBe(1_470_000);
    expect(snapTicksToFrame(framesToTicks(30, 30), 30)).toBe(TICKS_PER_SECOND);
  });

  it("clamps negative and out-of-range ticks", () => {
    expect(clampTicks(-500, 10 * TICKS_PER_SECOND)).toBe(0);
    expect(clampTicks(20 * TICKS_PER_SECOND, 10 * TICKS_PER_SECOND)).toBe(
      10 * TICKS_PER_SECOND
    );
  });

  it("converts between ticks and pixels consistently", () => {
    expect(ticksToPixels(2 * TICKS_PER_SECOND, 40)).toBe(80);
    expect(pixelsToTicks(80, 40)).toBe(2 * TICKS_PER_SECOND);
    expect(pixelsToTicks(80, 0)).toBe(0);
  });

  it("formats media durations cleanly", () => {
    expect(formatDurationShort(0)).toBe("00:00");
    expect(formatDurationShort(65.4)).toBe("01:05");
    expect(formatDurationShort(3661)).toBe("1:01:01");
  });

  it("formats millisecond timecode HH:MM:SS.mmm accurately with rollover and NTSC frame rates", () => {
    expect(formatTimecodeMs(0)).toBe("00:00:00.000");
    expect(formatTimecodeMs(-5000)).toBe("00:00:00.000");
    // 1 millisecond = 35,280 exact ticks
    expect(formatTimecodeMs(7 * 35_280)).toBe("00:00:00.007");
    expect(formatTimecodeMs(42 * 35_280)).toBe("00:00:00.042");
    // Second, minute, and hour rollovers
    expect(formatTimecodeMs(59 * TICKS_PER_SECOND + 999 * 35_280)).toBe("00:00:59.999");
    expect(formatTimecodeMs(60 * TICKS_PER_SECOND)).toBe("00:01:00.000");
    expect(formatTimecodeMs(3661 * TICKS_PER_SECOND + 250 * 35_280)).toBe("01:01:01.250");
    // Fractional NTSC frame steps
    expect(formatTimecodeMs(ticksPerFrame(23.976))).toBe("00:00:00.042");
    expect(formatTimecodeMs(ticksPerFrame(29.97))).toBe("00:00:00.033");
    expect(formatTimecodeMs(1000 * ticksPerFrame(29.97))).toBe("00:00:33.367");
    expect(formatTimecodeMs(ticksPerFrame(59.94))).toBe("00:00:00.017");
  });
});
