import { describe, expect, it } from "vitest";
import { TICKS_PER_SECOND } from "./timebase";
import {
  advancePlayheadTicks,
  computeClipSourceTimeSeconds,
  getActiveAudioSources,
  getActiveVisualLayers,
  getContentEndTicks,
  getPreviewBufferDimensions,
  resolvePlaybackMediaPath,
} from "./playbackEngine";
import type { MediaAsset, TimelineClip, Track } from "../types/editor";

const TRACKS: Track[] = [
  { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
  { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
  { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
  { id: "a2", name: "A2", kind: "audio", muted: false, solo: false, locked: false, visible: true },
];

const VIDEO_ASSET: MediaAsset = {
  id: "v1_asset",
  fileName: "main.mp4",
  filePath: "D:\\Media\\main.mp4",
  mediaType: "video",
  durationTicks: 10 * TICKS_PER_SECOND,
  durationSeconds: 10,
  width: 1920,
  height: 1080,
  fpsNum: 30,
  fpsDen: 1,
  videoCodec: "h264",
  audioCodec: "aac",
  sampleRate: 48000,
  audioChannels: 2,
  bitrate: 8_000_000,
  fileSizeBytes: 10_000_000,
  hasVideo: true,
  hasAudio: true,
  thumbnailPath: null,
  thumbnailCached: false,
  waveformPeaks: null,
  isVfr: false,
};

const AUDIO_ASSET: MediaAsset = {
  ...VIDEO_ASSET,
  id: "a1_asset",
  fileName: "bgm.wav",
  filePath: "D:\\Media\\bgm.wav",
  mediaType: "audio",
  hasVideo: false,
  hasAudio: true,
};

const V1_CLIP: TimelineClip = {
  id: "c_v1",
  assetId: "v1_asset",
  trackId: "v1",
  name: "main.mp4",
  mediaType: "video",
  startTicks: 2 * TICKS_PER_SECOND,
  durationTicks: 5 * TICKS_PER_SECOND,
  sourceInTicks: 3 * TICKS_PER_SECOND, // trimmed: plays source [3s..8s]
  sourceDurationTicks: 10 * TICKS_PER_SECOND,
  thumbnailPath: null,
  waveformPeaks: null,
  isVfr: false,
};

const V2_CLIP: TimelineClip = {
  ...V1_CLIP,
  id: "c_v2",
  trackId: "v2",
  startTicks: 4 * TICKS_PER_SECOND,
  durationTicks: 4 * TICKS_PER_SECOND,
  sourceInTicks: 0,
};

const A1_CLIP: TimelineClip = {
  id: "c_a1",
  assetId: "a1_asset",
  trackId: "a1",
  name: "bgm.wav",
  mediaType: "audio",
  startTicks: 0,
  durationTicks: 9 * TICKS_PER_SECOND,
  sourceInTicks: 0,
  sourceDurationTicks: 10 * TICKS_PER_SECOND,
  thumbnailPath: null,
  waveformPeaks: null,
  isVfr: false,
};

describe("playbackEngine (timeline-based multi-track playback)", () => {
  it("computes actual content end instead of minimum ruler width", () => {
    expect(getContentEndTicks([])).toBe(0);
    expect(getContentEndTicks([V1_CLIP, V2_CLIP, A1_CLIP])).toBe(
      9 * TICKS_PER_SECOND
    );
  });

  it("maps source-in and trim accurately without playing outside clip bounds", () => {
    expect(computeClipSourceTimeSeconds(V1_CLIP, 2 * TICKS_PER_SECOND)).toBe(3);
    expect(computeClipSourceTimeSeconds(V1_CLIP, 4 * TICKS_PER_SECOND)).toBe(5);
    expect(computeClipSourceTimeSeconds(V1_CLIP, 7 * TICKS_PER_SECOND)).toBe(8);
    expect(computeClipSourceTimeSeconds(V1_CLIP, 99 * TICKS_PER_SECOND)).toBe(8);
  });

  it("orders active visual layers bottom-to-top (V1 then V2) and honors visibility", () => {
    // At 5s, both V1 and V2 overlap
    const layers = getActiveVisualLayers(
      [V1_CLIP, V2_CLIP],
      TRACKS,
      5 * TICKS_PER_SECOND
    );
    expect(layers.map((l) => l.clip.id)).toEqual(["c_v1", "c_v2"]);

    // In gap at 1s, no visual layers -> black frame
    expect(getActiveVisualLayers([V1_CLIP, V2_CLIP], TRACKS, 1 * TICKS_PER_SECOND)).toEqual([]);

    // Hiding V2 removes it from compositing while keeping its audio independent
    const v2Hidden = TRACKS.map((t) =>
      t.id === "v2" ? { ...t, visible: false } : t
    );
    const afterHide = getActiveVisualLayers(
      [V1_CLIP, V2_CLIP],
      v2Hidden,
      5 * TICKS_PER_SECOND
    );
    expect(afterHide.map((l) => l.clip.id)).toEqual(["c_v1"]);
    expect(
      getActiveAudioSources([V1_CLIP, V2_CLIP], v2Hidden, [VIDEO_ASSET], 5 * TICKS_PER_SECOND).map(
        (s) => s.clip.id
      )
    ).toEqual(["c_v1", "c_v2"]);
  });

  it("honors mute and solo across audio tracks and embedded video audio", () => {
    const assets = [VIDEO_ASSET, AUDIO_ASSET];
    const allAt5s = getActiveAudioSources(
      [V1_CLIP, V2_CLIP, A1_CLIP],
      TRACKS,
      assets,
      5 * TICKS_PER_SECOND
    );
    expect(allAt5s.length).toBe(3);

    const mutedA1 = TRACKS.map((t) =>
      t.id === "a1" ? { ...t, muted: true } : t
    );
    expect(
      getActiveAudioSources([V1_CLIP, V2_CLIP, A1_CLIP], mutedA1, assets, 5 * TICKS_PER_SECOND).map(
        (s) => s.clip.id
      )
    ).not.toContain("c_a1");

    const soloA1 = TRACKS.map((t) =>
      t.id === "a1" ? { ...t, solo: true } : t
    );
    expect(
      getActiveAudioSources([V1_CLIP, V2_CLIP, A1_CLIP], soloA1, assets, 5 * TICKS_PER_SECOND).map(
        (s) => s.clip.id
      )
    ).toEqual(["c_a1"]);
  });

  it("scales preview buffer resolution genuinely for Full, 1/2, and 1/4", () => {
    const full = getPreviewBufferDimensions("16:9", "performance", "full");
    const half = getPreviewBufferDimensions("16:9", "performance", "half");
    const quarter = getPreviewBufferDimensions("16:9", "performance", "quarter");

    expect(full.width).toBe(1920);
    expect(full.height).toBe(1080);
    expect(half.width).toBe(960);
    expect(half.height).toBe(540);
    expect(quarter.width).toBe(480);
    expect(quarter.height).toBe(270);
  });

  it("advances playhead in integer canonical ticks and stops at actual content end", () => {
    const step = advancePlayheadTicks(0, 500, 2 * TICKS_PER_SECOND);
    expect(step.reachedEnd).toBe(false);
    expect(step.nextTicks).toBe(TICKS_PER_SECOND / 2);

    const end = advancePlayheadTicks(
      Math.round(1.8 * TICKS_PER_SECOND),
      500,
      2 * TICKS_PER_SECOND
    );
    expect(end.reachedEnd).toBe(true);
    expect(end.nextTicks).toBe(2 * TICKS_PER_SECOND);
  });

  it("keeps locked clips playing normally while skipping disabled or clip-muted items", () => {
    const lockedV1 = { ...V1_CLIP, locked: true };
    const disabledV2 = { ...V2_CLIP, enabled: false };
    const mutedAudio = { ...A1_CLIP, muted: true };

    const layers = getActiveVisualLayers(
      [lockedV1, disabledV2],
      TRACKS,
      5 * TICKS_PER_SECOND
    );
    expect(layers.map((l) => l.clip.id)).toEqual(["c_v1"]);

    const audio = getActiveAudioSources(
      [lockedV1, disabledV2, mutedAudio],
      TRACKS,
      [VIDEO_ASSET, AUDIO_ASSET],
      5 * TICKS_PER_SECOND
    );
    // Only lockedV1 plays audio (disabledV2 & mutedAudio are excluded)
    expect(audio.map((a) => a.clip.id)).toEqual(["c_v1"]);
  });

  it("resolves proxy playback paths safely and always falls back to original media", () => {
    const withProxy = {
      filePath: "D:\\Media\\4k.mp4",
      proxyPath: "D:\\VyroDev\\cache\\proxies\\prx_720_abc.mp4",
      proxyStatus: "ready" as const,
    };
    const withoutProxy = {
      filePath: "D:\\Media\\4k.mp4",
      proxyPath: null,
      proxyStatus: "none" as const,
    };

    expect(resolvePlaybackMediaPath(withProxy, "auto")).toEqual({
      path: withProxy.proxyPath,
      usingProxy: true,
      fallbackToOriginal: false,
    });
    expect(resolvePlaybackMediaPath(withProxy, "proxy").usingProxy).toBe(true);
    expect(resolvePlaybackMediaPath(withProxy, "original")).toEqual({
      path: withProxy.filePath,
      usingProxy: false,
      fallbackToOriginal: false,
    });
    expect(resolvePlaybackMediaPath(withoutProxy, "proxy")).toEqual({
      path: withoutProxy.filePath,
      usingProxy: false,
      fallbackToOriginal: true,
    });
    expect(resolvePlaybackMediaPath(withoutProxy, "auto")).toEqual({
      path: withoutProxy.filePath,
      usingProxy: false,
      fallbackToOriginal: false,
    });
  });
});
