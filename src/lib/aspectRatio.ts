import type { AspectRatio, CustomAspectRatio } from "../types/editor";

export const ASPECT_RATIO_OPTIONS: {
  id: AspectRatio;
  label: string;
  ratio: number; // width / height
}[] = [
  { id: "original", label: "Original", ratio: 16 / 9 },
  { id: "custom", label: "Custom", ratio: 16 / 9 },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "2.35:1", label: "2.35:1", ratio: 2.35 },
  { id: "2:1", label: "2:1", ratio: 2 },
  { id: "1.85:1", label: "1.85:1", ratio: 1.85 },
  { id: "9:16", label: "9:16", ratio: 9 / 16 },
  { id: "3:4", label: "3:4", ratio: 3 / 4 },
  { id: "4:5", label: "4:5", ratio: 4 / 5 },
  { id: "1:1", label: "1:1", ratio: 1 },
];

export function resolveAspectRatioValue(
  aspectRatio: AspectRatio,
  custom?: CustomAspectRatio,
  sourceWidth?: number | null,
  sourceHeight?: number | null
): number {
  if (aspectRatio === "original" && sourceWidth && sourceHeight && sourceHeight > 0) {
    return sourceWidth / sourceHeight;
  }
  if (aspectRatio === "custom" && custom && custom.width > 0 && custom.height > 0) {
    return custom.width / custom.height;
  }
  const found = ASPECT_RATIO_OPTIONS.find((o) => o.id === aspectRatio);
  return found ? found.ratio : 16 / 9;
}

/**
 * Computes encoder-compatible even dimensions from a nominal vertical/short-edge resolution
 * and the authoritative aspect ratio.
 */
export function computeDimensionsForAspect(
  aspectRatio: AspectRatio,
  nominalHeight: number,
  custom?: CustomAspectRatio,
  sourceWidth?: number | null,
  sourceHeight?: number | null
): { width: number; height: number } {
  const ratio = resolveAspectRatioValue(
    aspectRatio,
    custom,
    sourceWidth,
    sourceHeight
  );
  const even = (n: number) => Math.max(16, Math.round(n / 2) * 2);

  if (ratio >= 1) {
    const height = even(nominalHeight);
    const width = even(height * ratio);
    return { width, height };
  }
  // Portrait: nominalHeight acts as the short edge so 1080p vertical == 1080×1920
  const width = even(nominalHeight);
  const height = even(width / ratio);
  return { width, height };
}

export function estimateVideoBitrateMbps(
  width: number,
  height: number,
  fps: number,
  codec: "h264" | "h265",
  mode: "recommended" | "lower" | "higher" | "custom",
  customMbps: number
): number {
  if (mode === "custom") return Math.max(0.5, Math.min(200, customMbps));
  const pixels = width * height;
  const baseFactor = codec === "h265" ? 0.65 : 1.0;
  const fpsFactor = fps >= 50 ? 1.45 : fps >= 29 ? 1.0 : 0.85;
  let baseMbps = 10;
  if (pixels <= 854 * 480 * 1.1) baseMbps = 3.5;
  else if (pixels <= 1280 * 720 * 1.1) baseMbps = 6;
  else if (pixels <= 1920 * 1080 * 1.1) baseMbps = 12;
  else if (pixels <= 2560 * 1440 * 1.1) baseMbps = 22;
  else baseMbps = 40;

  const mult = mode === "lower" ? 0.65 : mode === "higher" ? 1.55 : 1.0;
  return Math.max(0.5, Math.round(baseMbps * baseFactor * fpsFactor * mult * 10) / 10);
}
