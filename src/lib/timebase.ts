import type { FpsTimebase, RationalTimebase } from "../types/editor";

/**
 * Canonical timeline tick rate: 35,280,000 integer ticks per second.
 *
 * Exact integer divisor (zero remainder) for:
 * - Integer FPS: 24 (1,470,000), 25 (1,411,200), 30 (1,176,000), 60 (588,000)
 * - NTSC fractional FPS: 24000/1001 (1,471,470), 30000/1001 (1,177,176), 60000/1001 (588,588)
 * - Audio sample rates: 44.1 kHz (800), 48 kHz (735)
 * - Container clocks: 90 kHz MPEG-TS PTS (392), 1 kHz Matroska (35,280)
 *
 * For arbitrary source timebases, `convertRationalToTicks` performs exact BigInt
 * rational conversion without floating-point accumulation.
 */
export const TICKS_PER_SECOND = 35_280_000;

export const STANDARD_TIMEBASES: Record<FpsTimebase, RationalTimebase> = {
  23.976: { num: 1001, den: 24_000 },
  24: { num: 1, den: 24 },
  29.97: { num: 1001, den: 30_000 },
  30: { num: 1, den: 30 },
  59.94: { num: 1001, den: 60_000 },
  60: { num: 1, den: 60 },
};

export function timebaseFromFps(fps: FpsTimebase): RationalTimebase {
  return STANDARD_TIMEBASES[fps];
}

export function ticksPerFrame(fps: FpsTimebase): number {
  const tb = STANDARD_TIMEBASES[fps];
  return (TICKS_PER_SECOND * tb.num) / tb.den;
}

/**
 * Safe BigInt rational conversion from any source PTS (pts * srcNum / srcDen seconds)
 * into canonical timeline ticks.
 *
 * Rounding Policy:
 * - Closed-form half-away-from-zero rounding directly from integer `pts`:
 *   `round((pts * srcNum * TICKS_PER_SECOND) / srcDen)`.
 * - Maximum quantization error is strictly `<= 0.5` tick (~14.17 ns) with zero
 *   cumulative drift across arbitrary durations and non-dividing timebases.
 */
export function convertRationalToTicks(
  pts: number,
  srcNum: number,
  srcDen: number
): number {
  if (srcNum <= 0 || srcDen <= 0 || !Number.isFinite(pts)) return 0;
  const num = BigInt(Math.trunc(pts)) * BigInt(srcNum) * BigInt(TICKS_PER_SECOND);
  const den = BigInt(srcDen);
  const half = den / 2n;
  const rounded = num >= 0n ? (num + half) / den : (num - half) / den;
  return Number(rounded);
}

/**
 * Converts a source timestamp (`pts` in `srcNum/srcDen`) directly to a project frame index
 * in the target `fps` timebase using exact BigInt cross-multiplication and half-away-from-zero rounding.
 */
export function convertPtsToProjectFrame(
  pts: number,
  srcNum: number,
  srcDen: number,
  fps: FpsTimebase
): number {
  if (srcNum <= 0 || srcDen <= 0 || !Number.isFinite(pts)) return 0;
  const dstTb = STANDARD_TIMEBASES[fps];
  const num = BigInt(Math.trunc(pts)) * BigInt(srcNum) * BigInt(dstTb.den);
  const den = BigInt(srcDen) * BigInt(dstTb.num);
  const half = den / 2n;
  const rounded = num >= 0n ? (num + half) / den : (num - half) / den;
  return Number(rounded);
}

export function framesToTicks(frames: number, fps: FpsTimebase): number {
  return Math.trunc(frames) * ticksPerFrame(fps);
}

export function ticksToFrames(ticks: number, fps: FpsTimebase): number {
  return Math.floor(Math.max(0, Math.trunc(ticks)) / ticksPerFrame(fps));
}

export function clampTicks(ticks: number, maxTicks: number): number {
  const safe = Math.round(ticks);
  if (safe < 0) return 0;
  if (safe > maxTicks) return maxTicks;
  return safe;
}

export function snapTicksToFrame(ticks: number, fps: FpsTimebase): number {
  const step = ticksPerFrame(fps);
  return Math.round(ticks / step) * step;
}

/** Derived representation only — do not store microseconds as canonical edit positions. */
export function ticksToMicros(ticks: number): number {
  return Number((BigInt(Math.trunc(ticks)) * 1_000_000n) / BigInt(TICKS_PER_SECOND));
}

export function nominalFpsInt(fps: FpsTimebase): number {
  return Math.round(fps);
}

export function formatTimecode(ticks: number, fps: FpsTimebase): string {
  const totalFrames = ticksToFrames(ticks, fps);
  const nominal = nominalFpsInt(fps);
  const frames = totalFrames % nominal;
  const totalSeconds = Math.floor(totalFrames / nominal);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);

  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`;
}

/**
 * Formats canonical rational ticks (`35,280,000 ticks/s`) as `HH:MM:SS.mmm`
 * using exact integer BigInt math (half-up rounding to nearest millisecond) to avoid float drift.
 */
export function formatTimecodeMs(ticks: number): string {
  const safeTicks = BigInt(Math.max(0, Math.round(ticks)));
  const tps = BigInt(TICKS_PER_SECOND);
  const totalMs = (safeTicks * 1000n + tps / 2n) / tps;

  const ms = Number(totalMs % 1000n);
  const totalSeconds = totalMs / 1000n;
  const seconds = Number(totalSeconds % 60n);
  const totalMinutes = totalSeconds / 60n;
  const minutes = Number(totalMinutes % 60n);
  const hours = Number(totalMinutes / 60n);

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(n).padStart(3, "0");
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}.${pad3(ms)}`;
}

export function formatDurationShort(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function ticksToPixels(ticks: number, pixelsPerSecond: number): number {
  return (ticks / TICKS_PER_SECOND) * pixelsPerSecond;
}

export function pixelsToTicks(pixels: number, pixelsPerSecond: number): number {
  if (pixelsPerSecond <= 0) return 0;
  return Math.round((pixels / pixelsPerSecond) * TICKS_PER_SECOND);
}
