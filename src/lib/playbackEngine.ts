import { TICKS_PER_SECOND } from "./timebase";
import { computeDimensionsForAspect } from "./aspectRatio";
import type {
  AspectRatio,
  CustomAspectRatio,
  EditingProfile,
  MediaAsset,
  PlaybackSourceMode,
  PreviewResolution,
  TimelineClip,
  Track,
} from "../types/editor";

export interface ActiveLayer {
  clip: TimelineClip;
  track: Track;
  sourceTimeSeconds: number;
  layerOrder: number;
}

export interface ActiveAudioSource {
  clip: TimelineClip;
  track: Track;
  filePath: string;
  sourceTimeSeconds: number;
}

/**
 * Returns the exact tick position where actual timeline content ends.
 * Returns 0 when the timeline has no clips (does NOT return the 60s minimum ruler width).
 */
export function getContentEndTicks(clips: TimelineClip[]): number {
  let maxEnd = 0;
  for (const c of clips) {
    const end = c.startTicks + c.durationTicks;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

/**
 * Converts a playhead tick inside `clip` into the exact source media timestamp (seconds),
 * clamped strictly to the clip's trimmed `[sourceIn, sourceIn + duration]` window.
 */
export function computeClipSourceTimeSeconds(
  clip: TimelineClip,
  playheadTicks: number
): number {
  const offsetTicks = Math.max(
    0,
    Math.min(clip.durationTicks, playheadTicks - clip.startTicks)
  );
  const sourceTicks = clip.mediaType === "image" ? 0 : clip.sourceInTicks + offsetTicks;
  const maxSourceTicks =
    clip.mediaType === "image"
      ? 0
      : Math.min(clip.sourceDurationTicks, clip.sourceInTicks + clip.durationTicks);
  const clampedTicks = Math.max(0, Math.min(maxSourceTicks, sourceTicks));
  return clampedTicks / TICKS_PER_SECOND;
}

export function isClipActiveAt(clip: TimelineClip, playheadTicks: number): boolean {
  return (
    playheadTicks >= clip.startTicks &&
    playheadTicks < clip.startTicks + clip.durationTicks
  );
}

/**
 * Returns active visual clips (video/image) at `playheadTicks`, ordered bottom-to-top
 * so higher tracks (e.g. V2) composite over lower tracks (e.g. V1).
 * Tracks are stored top-to-bottom in `tracks` (`[V2, V1, A1, A2]`).
 */
/**
 * Selects the playback media path for preview only (never used for final export).
 * Export and final cover generation must always read `asset.filePath` directly.
 */
export function resolvePlaybackMediaPath(
  asset: Pick<MediaAsset, "filePath" | "proxyPath" | "proxyStatus">,
  mode: PlaybackSourceMode
): { path: string; usingProxy: boolean; fallbackToOriginal: boolean } {
  if (mode === "original") {
    return { path: asset.filePath, usingProxy: false, fallbackToOriginal: false };
  }
  const hasReadyProxy =
    asset.proxyStatus === "ready" && Boolean(asset.proxyPath && asset.proxyPath.trim());
  if (hasReadyProxy) {
    return { path: asset.proxyPath!, usingProxy: true, fallbackToOriginal: false };
  }
  return {
    path: asset.filePath,
    usingProxy: false,
    fallbackToOriginal: mode === "proxy",
  };
}

export function getActiveVisualLayers(
  clips: TimelineClip[],
  tracks: Track[],
  playheadTicks: number
): ActiveLayer[] {
  const layers: ActiveLayer[] = [];
  // Iterate from bottom track upward so V1 renders first and V2 composites on top
  let order = 0;
  for (let i = tracks.length - 1; i >= 0; i--) {
    const track = tracks[i];
    if (track.kind !== "video" || !track.visible) continue;
    for (const clip of clips) {
      if (clip.trackId !== track.id) continue;
      if (clip.enabled === false) continue;
      if (clip.mediaType !== "video" && clip.mediaType !== "image") continue;
      if (!isClipActiveAt(clip, playheadTicks)) continue;
      layers.push({
        clip,
        track,
        sourceTimeSeconds: computeClipSourceTimeSeconds(clip, playheadTicks),
        layerOrder: order,
      });
      order += 1;
    }
  }
  return layers;
}

/**
 * Returns active audible sources at `playheadTicks`, honoring track mute & solo rules.
 * Includes both dedicated audio track clips and video clips that contain embedded audio.
 */
export function getActiveAudioSources(
  clips: TimelineClip[],
  tracks: Track[],
  mediaAssets: MediaAsset[],
  playheadTicks: number
): ActiveAudioSource[] {
  const assetMap = new Map(mediaAssets.map((a) => [a.id, a]));
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const anySoloed = tracks.some((t) => t.solo);

  const sources: ActiveAudioSource[] = [];
  for (const clip of clips) {
    if (!isClipActiveAt(clip, playheadTicks)) continue;
    if (clip.enabled === false || clip.muted === true) continue;
    const track = trackMap.get(clip.trackId);
    if (!track) continue;

    // Video visibility affects visuals only; audio follows mute/solo rules independently
    if (track.muted) continue;
    if (anySoloed && !track.solo) continue;

    const asset = assetMap.get(clip.assetId);
    if (!asset) continue;
    const isAudible =
      clip.mediaType === "audio" || (clip.mediaType === "video" && asset.hasAudio);
    if (!isAudible) continue;

    sources.push({
      clip,
      track,
      filePath: asset.filePath,
      sourceTimeSeconds: computeClipSourceTimeSeconds(clip, playheadTicks),
    });
  }
  return sources;
}

/**
 * Computes the actual backing `<canvas>` buffer resolution for Full / 1/2 / 1/4 preview modes.
 */
export function getPreviewBufferDimensions(
  aspectRatio: AspectRatio,
  _editingProfile: EditingProfile,
  resolution: PreviewResolution,
  customAspectRatio?: CustomAspectRatio
): { width: number; height: number; scale: number } {
  const scale =
    resolution === "full"
      ? 1
      : resolution === "high"
        ? 0.75
        : resolution === "half"
          ? 0.5
          : 0.25;
  // Base 1080p so Full is true 100%, High 75%, Medium 50%, Low 25%
  const dims = computeDimensionsForAspect(
    aspectRatio,
    1080 * scale,
    customAspectRatio
  );
  return { width: dims.width, height: dims.height, scale };
}

/**
 * Advances playhead in integer canonical ticks from elapsed wall-clock milliseconds,
 * stopping cleanly at `contentEndTicks`.
 */
export function advancePlayheadTicks(
  currentTicks: number,
  deltaMs: number,
  contentEndTicks: number
): { nextTicks: number; reachedEnd: boolean } {
  if (contentEndTicks <= 0) {
    return { nextTicks: currentTicks, reachedEnd: true };
  }
  const deltaTicks = Math.round((Math.max(0, deltaMs) * TICKS_PER_SECOND) / 1000);
  const next = currentTicks + deltaTicks;
  if (next >= contentEndTicks) {
    return { nextTicks: contentEndTicks, reachedEnd: true };
  }
  return { nextTicks: next, reachedEnd: false };
}
