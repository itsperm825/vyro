import { describe, expect, it } from "vitest";
import { TICKS_PER_SECOND, ticksPerFrame } from "./timebase";
import {
  computeSnapTicks,
  deleteClips,
  duplicateClips,
  hasTrackOverlap,
  moveClips,
  placeMediaClip,
  rippleDeleteClips,
  splitClipsAtPlayhead,
  trimClipEnd,
  trimClipStart,
} from "./timelineEngine";
import type { MediaAsset, TimelineMarker, Track } from "../types/editor";

const TRACKS: Track[] = [
  { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
  { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
  { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
  { id: "a2", name: "A2", kind: "audio", muted: false, solo: false, locked: true, visible: true },
];

const VIDEO_ASSET: MediaAsset = {
  id: "v_asset",
  fileName: "scene_a.mp4",
  filePath: "D:\\Media\\scene_a.mp4",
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
  waveformPeaks: [0.1, 0.5, 0.8],
  isVfr: false,
};

const SHORT_VIDEO_ASSET: MediaAsset = {
  ...VIDEO_ASSET,
  id: "v_short",
  fileName: "short_3s.mp4",
  durationTicks: 3 * TICKS_PER_SECOND,
  durationSeconds: 3,
};

const AUDIO_ASSET: MediaAsset = {
  ...VIDEO_ASSET,
  id: "a_asset",
  fileName: "voice.wav",
  filePath: "D:\\Media\\voice.wav",
  mediaType: "audio",
  hasVideo: false,
  width: null,
  height: null,
};

const IMAGE_ASSET: MediaAsset = {
  ...VIDEO_ASSET,
  id: "img_asset",
  fileName: "title.png",
  filePath: "D:\\Media\\title.png",
  mediaType: "image",
  durationTicks: 5 * TICKS_PER_SECOND,
  durationSeconds: 5,
  hasAudio: false,
  waveformPeaks: null,
};

describe("timelineEngine (canonical rational ticks & safe non-overlapping policy)", () => {
  it("places video on V1/V2, audio on A1, and rejects incompatible or locked tracks", () => {
    const p1 = placeMediaClip([], TRACKS, VIDEO_ASSET, 30);
    expect(p1).not.toBeNull();
    expect(p1!.placedClip!.trackId).toBe("v1");
    expect(p1!.placedClip!.startTicks).toBe(0);

    const p2 = placeMediaClip(p1!.clips, TRACKS, VIDEO_ASSET, 30, {
      trackId: "v2",
      startTicks: 2 * TICKS_PER_SECOND,
    });
    expect(p2!.placedClip!.trackId).toBe("v2");

    const pAudio = placeMediaClip(p2!.clips, TRACKS, AUDIO_ASSET, 30);
    expect(pAudio!.placedClip!.trackId).toBe("a1");

    expect(placeMediaClip([], TRACKS, VIDEO_ASSET, 30, { trackId: "a1" })).toBeNull();
    expect(placeMediaClip([], TRACKS, AUDIO_ASSET, 30, { trackId: "a2" })).toBeNull();
  });

  it("prevents accidental overlap on placement without moving existing clips, and supports reject & explicit overwrite", () => {
    // Place clip A at [0s..10s] and clip B at [14s..24s] on V1 (leaving a 4s gap [10s..14s])
    const pA = placeMediaClip([], TRACKS, VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 0,
    })!;
    const pB = placeMediaClip(pA.clips, TRACKS, VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 14 * TICKS_PER_SECOND,
    })!;

    // 1. Default policy (nearest_free): drop 3s clip at occupied 8s -> fits into [10s..14s] gap at 10s, A & B untouched!
    const pGap = placeMediaClip(pB.clips, TRACKS, SHORT_VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 8 * TICKS_PER_SECOND,
    })!;
    expect(pGap.autoAdjusted).toBe(true);
    expect(pGap.notice).toContain("auto-placed");
    expect(pGap.placedClip!.startTicks).toBe(10 * TICKS_PER_SECOND);
    // Stationary clips A & B never moved
    expect(pGap.clips.find((c) => c.id === pA.placedClip!.id)!.startTicks).toBe(0);
    expect(pGap.clips.find((c) => c.id === pB.placedClip!.id)!.startTicks).toBe(
      14 * TICKS_PER_SECOND
    );

    // 2. Drop 10s clip at occupied 2s when [10s..14s] gap is too narrow (4s < 10s) -> lands at 24s tail!
    const pTail = placeMediaClip(pB.clips, TRACKS, VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 2 * TICKS_PER_SECOND,
    })!;
    expect(pTail.autoAdjusted).toBe(true);
    expect(pTail.placedClip!.startTicks).toBe(24 * TICKS_PER_SECOND);

    // 3. Policy "reject": refuses occupied placement without modifying clips
    const pRej = placeMediaClip(pB.clips, TRACKS, SHORT_VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 2 * TICKS_PER_SECOND,
      policy: "reject",
    })!;
    expect(pRej.rejectedOverlap).toBe(true);
    expect(pRej.placedClip).toBeNull();
    expect(pRej.clips.length).toBe(2);

    // 4. Explicit policy "overwrite": splits underlying clip A [0..10s] around [3..6s]
    const pOvr = placeMediaClip(pA.clips, TRACKS, SHORT_VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 3 * TICKS_PER_SECOND,
      policy: "overwrite",
    })!;
    expect(pOvr.clips.length).toBe(3); // [0..3s], [6..10s], and overwritten [3..6s]
    for (const c of pOvr.clips) {
      expect(
        hasTrackOverlap(pOvr.clips, "v1", c.startTicks, c.durationTicks, new Set([c.id]))
      ).toBe(false);
    }
  });

  it("moves clips across time and tracks without overlapping stationary clips", () => {
    const p1 = placeMediaClip([], TRACKS, VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 0,
    })!;
    const p2 = placeMediaClip(p1.clips, TRACKS, SHORT_VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 12 * TICKS_PER_SECOND,
    })!;

    // Try moving p2 (at 12s, dur 3s) backward by -8s -> desired 4s (inside p1 [0..10s])
    // Safe move places p2 right at p1's end (10s) and never moves p1!
    const moved = moveClips(
      p2.clips,
      TRACKS,
      [p2.placedClip!.id],
      -8 * TICKS_PER_SECOND,
      30
    );
    expect(moved.overlapPrevented).toBe(true);
    expect(moved.notice).toContain("Overlap prevented");
    const c1 = moved.clips.find((c) => c.id === p1.placedClip!.id)!;
    const c2 = moved.clips.find((c) => c.id === p2.placedClip!.id)!;
    expect(c1.startTicks).toBe(0);
    expect(c2.startTicks).toBe(10 * TICKS_PER_SECOND);

    // Move p2 onto empty track V2 at 0s
    const movedTrack = moveClips(
      moved.clips,
      TRACKS,
      [c2.id],
      -15 * TICKS_PER_SECOND,
      30,
      { targetTrackId: "v2" }
    );
    const c2OnV2 = movedTrack.clips.find((c) => c.id === c2.id)!;
    expect(c2OnV2.trackId).toBe("v2");
    expect(c2OnV2.startTicks).toBe(0);
  });

  it("splits clip at playhead with exact sourceInTicks continuity and rejects edge slivers", () => {
    const p = placeMediaClip([], TRACKS, VIDEO_ASSET, 30)!;
    const splitPoint = 4 * TICKS_PER_SECOND;
    const res = splitClipsAtPlayhead(
      p.clips,
      TRACKS,
      splitPoint,
      [p.placedClip!.id],
      30
    );

    expect(res.splitCount).toBe(1);
    expect(res.clips.length).toBe(2);
    expect(res.clips[0].durationTicks).toBe(4 * TICKS_PER_SECOND);
    expect(res.clips[1].startTicks).toBe(4 * TICKS_PER_SECOND);
    expect(res.clips[1].durationTicks).toBe(6 * TICKS_PER_SECOND);
    expect(res.clips[1].sourceInTicks).toBe(4 * TICKS_PER_SECOND);

    const edge = splitClipsAtPlayhead(p.clips, TRACKS, 0, [p.placedClip!.id], 30);
    expect(edge.splitCount).toBe(0);
  });

  it("trims start and end non-destructively within source and neighbor boundaries", () => {
    const p = placeMediaClip([], TRACKS, VIDEO_ASSET, 30)!;
    const id = p.placedClip!.id;

    const tStart = trimClipStart(p.clips, TRACKS, id, 2 * TICKS_PER_SECOND, 30);
    expect(tStart.clips[0].startTicks).toBe(2 * TICKS_PER_SECOND);
    expect(tStart.clips[0].sourceInTicks).toBe(2 * TICKS_PER_SECOND);
    expect(tStart.clips[0].durationTicks).toBe(8 * TICKS_PER_SECOND);

    const tEndOver = trimClipEnd(
      tStart.clips,
      TRACKS,
      id,
      15 * TICKS_PER_SECOND,
      30
    );
    expect(tEndOver.clips[0].durationTicks).toBe(8 * TICKS_PER_SECOND);

    const tEndMin = trimClipEnd(
      tStart.clips,
      TRACKS,
      id,
      2 * TICKS_PER_SECOND,
      30
    );
    expect(tEndMin.clips[0].durationTicks).toBe(ticksPerFrame(30));

    // Image clip clamps against right neighbor when trimming end
    const pImg = placeMediaClip([], TRACKS, IMAGE_ASSET, 30, {
      trackId: "v1",
      startTicks: 0,
    })!;
    const pNeighbor = placeMediaClip(pImg.clips, TRACKS, SHORT_VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 7 * TICKS_PER_SECOND,
    })!;
    const tImgBlocked = trimClipEnd(
      pNeighbor.clips,
      TRACKS,
      pImg.placedClip!.id,
      12 * TICKS_PER_SECOND,
      30
    );
    expect(tImgBlocked.overlapPrevented).toBe(true);
    expect(
      tImgBlocked.clips.find((c) => c.id === pImg.placedClip!.id)!.durationTicks
    ).toBe(7 * TICKS_PER_SECOND);
  });

  it("snaps to clip edges, playhead, and timeline markers", () => {
    const p = placeMediaClip([], TRACKS, VIDEO_ASSET, 30)!;
    const markers: TimelineMarker[] = [
      { id: "m1", ticks: 7 * TICKS_PER_SECOND, label: "Beat", color: "#f59e0b" },
    ];
    const threshold = Math.round(0.2 * TICKS_PER_SECOND);

    const snapEnd = computeSnapTicks(
      Math.round(9.9 * TICKS_PER_SECOND),
      p.clips,
      {
        enabled: true,
        thresholdTicks: threshold,
        playheadTicks: 3 * TICKS_PER_SECOND,
        markers,
      }
    );
    expect(snapEnd.snappedTicks).toBe(10 * TICKS_PER_SECOND);

    const snapMarker = computeSnapTicks(
      Math.round(7.1 * TICKS_PER_SECOND),
      p.clips,
      {
        enabled: true,
        thresholdTicks: threshold,
        playheadTicks: 3 * TICKS_PER_SECOND,
        markers,
      }
    );
    expect(snapMarker.snappedTicks).toBe(7 * TICKS_PER_SECOND);

    const snapPlayhead = computeSnapTicks(
      Math.round(2.95 * TICKS_PER_SECOND),
      p.clips,
      {
        enabled: true,
        thresholdTicks: threshold,
        playheadTicks: 3 * TICKS_PER_SECOND,
        markers,
      }
    );
    expect(snapPlayhead.snappedTicks).toBe(3 * TICKS_PER_SECOND);
  });

  it("duplicates without overlapping right neighbors, deletes, and ripple-deletes accurately", () => {
    const p1 = placeMediaClip([], TRACKS, SHORT_VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 0,
    })!;
    const p2 = placeMediaClip(p1.clips, TRACKS, SHORT_VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 3 * TICKS_PER_SECOND,
    })!;

    // Duplicating p1 ([0..3s]) when [3..6s] is occupied places copy cleanly at 6s!
    const dup = duplicateClips(p2.clips, TRACKS, [p1.placedClip!.id], 30);
    expect(dup.clips.length).toBe(3);
    expect(dup.autoAdjusted).toBe(true);
    const copy = dup.clips.find((c) => c.id === dup.duplicatedIds[0])!;
    expect(copy.startTicks).toBe(6 * TICKS_PER_SECOND);

    const rippled = rippleDeleteClips(dup.clips, TRACKS, [p1.placedClip!.id]);
    expect(rippled.length).toBe(2);
    expect(rippled.find((c) => c.id === p2.placedClip!.id)!.startTicks).toBe(0);
    expect(rippled.find((c) => c.id === copy.id)!.startTicks).toBe(
      3 * TICKS_PER_SECOND
    );

    const afterDel = deleteClips(
      rippled,
      TRACKS,
      rippled.map((c) => c.id)
    );
    expect(afterDel.length).toBe(0);
  });

  it("enforces clip-level locking against move, trim, split, delete, ripple delete, duplicate, and overwrite", () => {
    const placed = placeMediaClip([], TRACKS, VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 2 * TICKS_PER_SECOND,
    })!;
    const lockedClips = placed.clips.map((c) => ({ ...c, locked: true }));
    const id = lockedClips[0].id;

    // Move rejected
    const mv = moveClips(lockedClips, TRACKS, [id], 3 * TICKS_PER_SECOND, 30);
    expect(mv.clips[0].startTicks).toBe(2 * TICKS_PER_SECOND);
    expect(mv.notice).toContain("locked");

    // Trim start & end rejected
    expect(
      trimClipStart(lockedClips, TRACKS, id, 4 * TICKS_PER_SECOND, 30).clips[0].startTicks
    ).toBe(2 * TICKS_PER_SECOND);
    expect(
      trimClipEnd(lockedClips, TRACKS, id, 6 * TICKS_PER_SECOND, 30).clips[0].durationTicks
    ).toBe(10 * TICKS_PER_SECOND);

    // Split rejected
    expect(
      splitClipsAtPlayhead(lockedClips, TRACKS, 5 * TICKS_PER_SECOND, [id], 30).splitCount
    ).toBe(0);

    // Delete & Ripple Delete & Duplicate rejected
    expect(deleteClips(lockedClips, TRACKS, [id]).length).toBe(1);
    expect(rippleDeleteClips(lockedClips, TRACKS, [id]).length).toBe(1);
    expect(duplicateClips(lockedClips, TRACKS, [id], 30).duplicatedIds.length).toBe(0);

    // Overwrite rejected
    const ovr = placeMediaClip(lockedClips, TRACKS, SHORT_VIDEO_ASSET, 30, {
      trackId: "v1",
      startTicks: 3 * TICKS_PER_SECOND,
      policy: "overwrite",
    })!;
    expect(ovr.rejectedOverlap).toBe(true);
    expect(ovr.clips.length).toBe(1);
  });
});
