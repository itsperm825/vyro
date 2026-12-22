import { formatTimecode, snapTicksToFrame, ticksPerFrame } from "./timebase";
import type {
  FpsTimebase,
  MediaAsset,
  MediaType,
  PlacementPolicy,
  TimelineClip,
  TimelineMarker,
  Track,
  TrackKind,
} from "../types/editor";

let clipSeq = 1;
export function nextClipId(prefix = "clip"): string {
  clipSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${clipSeq}`;
}

export function isTrackCompatible(
  mediaType: MediaType,
  trackKind: TrackKind
): boolean {
  if (mediaType === "audio") return trackKind === "audio";
  return trackKind === "video";
}

export function findDefaultTrackForMedia(
  tracks: Track[],
  mediaType: MediaType
): Track | null {
  const compatible = tracks.filter(
    (t) => !t.locked && isTrackCompatible(mediaType, t.kind)
  );
  if (compatible.length === 0) return null;
  return mediaType === "audio"
    ? compatible[0]
    : compatible[compatible.length - 1];
}

export function intervalsOverlap(
  startA: number,
  endA: number,
  startB: number,
  endB: number
): boolean {
  return startA < endB && startB < endA;
}

export function hasTrackOverlap(
  clips: TimelineClip[],
  trackId: string,
  startTicks: number,
  durationTicks: number,
  excludeIds?: Set<string>
): boolean {
  const endTicks = startTicks + durationTicks;
  for (const c of clips) {
    if (c.trackId !== trackId) continue;
    if (excludeIds?.has(c.id)) continue;
    if (
      intervalsOverlap(
        startTicks,
        endTicks,
        c.startTicks,
        c.startTicks + c.durationTicks
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the nearest non-overlapping frame-aligned start position on `trackId`
 * that fits `durationTicks` without modifying any existing clip.
 */
export function findNearestFreeSlot(
  clips: TimelineClip[],
  trackId: string,
  requestedStartTicks: number,
  durationTicks: number,
  fps: FpsTimebase,
  excludeIds?: Set<string>
): number {
  const desired = Math.max(0, snapTicksToFrame(requestedStartTicks, fps));
  const trackClips = clips
    .filter((c) => c.trackId === trackId && !excludeIds?.has(c.id))
    .sort((a, b) => a.startTicks - b.startTicks);

  if (trackClips.length === 0) return desired;

  // Merge contiguous/overlapping occupied spans on this track
  const occupied: { start: number; end: number }[] = [];
  for (const c of trackClips) {
    const s = c.startTicks;
    const e = c.startTicks + c.durationTicks;
    const last = occupied[occupied.length - 1];
    if (last && s <= last.end) {
      last.end = Math.max(last.end, e);
    } else {
      occupied.push({ start: s, end: e });
    }
  }

  // Build free gaps: [0, occ[0].start], between occupied spans, and [occ[last].end, +Inf)
  const candidates: number[] = [];

  if (occupied[0].start >= durationTicks) {
    const maxStart = snapTicksToFrame(occupied[0].start - durationTicks, fps);
    candidates.push(Math.min(desired, Math.max(0, maxStart)));
  }

  for (let i = 0; i < occupied.length - 1; i++) {
    const gapStart = snapTicksToFrame(occupied[i].end, fps);
    const gapEnd = occupied[i + 1].start;
    if (gapEnd - gapStart >= durationTicks) {
      const maxStart = snapTicksToFrame(gapEnd - durationTicks, fps);
      const clamped = Math.max(gapStart, Math.min(maxStart, desired));
      candidates.push(clamped);
    }
  }

  const tailStart = snapTicksToFrame(occupied[occupied.length - 1].end, fps);
  candidates.push(Math.max(tailStart, desired));

  let best = candidates[candidates.length - 1];
  let bestDist = Math.abs(best - desired);

  for (const cand of candidates) {
    const dist = Math.abs(cand - desired);
    // Prefer closer slot; on exact tie prefer forward (>= desired)
    if (dist < bestDist || (dist === bestDist && cand >= desired)) {
      best = cand;
      bestDist = dist;
    }
  }

  return best;
}

/**
 * Applies explicit overwrite on `trackId` over `[startTicks, startTicks + durationTicks)`:
 * removes completely covered clips, trims partially covered edges, or splits a spanning clip.
 * Never invoked unless `policy === "overwrite"` is explicitly requested.
 */
function overwriteTrackRange(
  clips: TimelineClip[],
  trackId: string,
  startTicks: number,
  durationTicks: number,
  fps: FpsTimebase
): TimelineClip[] {
  const endTicks = startTicks + durationTicks;
  const minFrame = ticksPerFrame(fps);
  const result: TimelineClip[] = [];

  // Check if any clip overlapped by the overwrite range is locked -> abort overwrite safely
  for (const c of clips) {
    if (c.trackId !== trackId) continue;
    if (
      c.locked &&
      intervalsOverlap(
        startTicks,
        endTicks,
        c.startTicks,
        c.startTicks + c.durationTicks
      )
    ) {
      return clips;
    }
  }

  for (const c of clips) {
    if (c.trackId !== trackId) {
      result.push(c);
      continue;
    }
    const cStart = c.startTicks;
    const cEnd = c.startTicks + c.durationTicks;
    if (!intervalsOverlap(startTicks, endTicks, cStart, cEnd)) {
      result.push(c);
      continue;
    }

    // Left surviving fragment
    const leftDur = startTicks - cStart;
    if (leftDur >= minFrame) {
      result.push({
        ...c,
        durationTicks: leftDur,
      });
    }

    // Right surviving fragment
    const rightDur = cEnd - endTicks;
    if (rightDur >= minFrame) {
      const cutIn = endTicks - cStart;
      result.push({
        ...c,
        id: leftDur >= minFrame ? nextClipId("clip") : c.id,
        startTicks: endTicks,
        durationTicks: rightDur,
        sourceInTicks: c.mediaType === "image" ? 0 : c.sourceInTicks + cutIn,
      });
    }
  }

  return result;
}

export interface SnapOptions {
  enabled: boolean;
  thresholdTicks: number;
  playheadTicks: number;
  markers: TimelineMarker[];
  excludeClipIds?: Set<string>;
}

export interface SnapResult {
  snappedTicks: number;
  snapGuideTicks: number | null;
}

export function computeSnapTicks(
  candidateTicks: number,
  clips: TimelineClip[],
  options: SnapOptions
): SnapResult {
  if (!options.enabled || options.thresholdTicks <= 0) {
    return { snappedTicks: Math.max(0, candidateTicks), snapGuideTicks: null };
  }

  const targets: number[] = [0, options.playheadTicks];
  for (const m of options.markers) {
    targets.push(m.ticks);
  }
  for (const c of clips) {
    if (options.excludeClipIds?.has(c.id)) continue;
    targets.push(c.startTicks, c.startTicks + c.durationTicks);
  }

  let bestTarget: number | null = null;
  let bestDist = options.thresholdTicks + 1;

  for (const target of targets) {
    const dist = Math.abs(candidateTicks - target);
    if (dist <= options.thresholdTicks && dist < bestDist) {
      bestDist = dist;
      bestTarget = target;
    }
  }

  if (bestTarget !== null) {
    return { snappedTicks: Math.max(0, bestTarget), snapGuideTicks: bestTarget };
  }
  return { snappedTicks: Math.max(0, candidateTicks), snapGuideTicks: null };
}

export function getTrackEndTicks(clips: TimelineClip[], trackId: string): number {
  let end = 0;
  for (const c of clips) {
    if (c.trackId === trackId) {
      const clipEnd = c.startTicks + c.durationTicks;
      if (clipEnd > end) end = clipEnd;
    }
  }
  return end;
}

export interface PlaceClipResult {
  clips: TimelineClip[];
  placedClip: TimelineClip | null;
  autoAdjusted: boolean;
  rejectedOverlap: boolean;
  requestedStartTicks: number;
  notice: string | null;
}

export function placeMediaClip(
  clips: TimelineClip[],
  tracks: Track[],
  asset: MediaAsset,
  fps: FpsTimebase,
  options?: {
    trackId?: string;
    startTicks?: number;
    policy?: PlacementPolicy;
    snap?: SnapOptions;
  }
): PlaceClipResult | null {
  const targetTrack = options?.trackId
    ? tracks.find((t) => t.id === options.trackId) ?? null
    : findDefaultTrackForMedia(tracks, asset.mediaType);

  if (!targetTrack || targetTrack.locked) return null;
  if (!isTrackCompatible(asset.mediaType, targetTrack.kind)) return null;

  const minFrame = ticksPerFrame(fps);
  const sourceDurationTicks = Math.max(
    minFrame,
    snapTicksToFrame(asset.durationTicks, fps)
  );

  const policy: PlacementPolicy = options?.policy ?? "nearest_free";
  const rawStart =
    options?.startTicks !== undefined
      ? options.startTicks
      : getTrackEndTicks(clips, targetTrack.id);

  let desiredStart = Math.max(0, snapTicksToFrame(rawStart, fps));
  if (options?.startTicks !== undefined && options?.snap?.enabled) {
    const snapped = computeSnapTicks(desiredStart, clips, options.snap);
    desiredStart = Math.max(0, snapTicksToFrame(snapped.snappedTicks, fps));
  }

  let baseClips = clips;
  let finalStart = desiredStart;
  let autoAdjusted = false;
  let notice: string | null = null;

  const overlaps = hasTrackOverlap(
    clips,
    targetTrack.id,
    desiredStart,
    sourceDurationTicks
  );

  if (overlaps) {
    if (policy === "reject") {
      return {
        clips,
        placedClip: null,
        autoAdjusted: false,
        rejectedOverlap: true,
        requestedStartTicks: desiredStart,
        notice: `Position ${formatTimecode(desiredStart, fps)} on ${targetTrack.name} is occupied.`,
      };
    }

    if (policy === "overwrite") {
      const nextAfterOvr = overwriteTrackRange(
        clips,
        targetTrack.id,
        desiredStart,
        sourceDurationTicks,
        fps
      );
      if (nextAfterOvr === clips) {
        return {
          clips,
          placedClip: null,
          autoAdjusted: false,
          rejectedOverlap: true,
          requestedStartTicks: desiredStart,
          notice: `Cannot overwrite locked clip at ${formatTimecode(desiredStart, fps)} on ${targetTrack.name}.`,
        };
      }
      baseClips = nextAfterOvr;
      notice = `Overwrote occupied range at ${formatTimecode(desiredStart, fps)} on ${targetTrack.name}.`;
    } else {
      finalStart = findNearestFreeSlot(
        clips,
        targetTrack.id,
        desiredStart,
        sourceDurationTicks,
        fps
      );
      autoAdjusted = finalStart !== desiredStart;
      if (autoAdjusted) {
        notice = `Position ${formatTimecode(desiredStart, fps)} on ${targetTrack.name} occupied — auto-placed at nearest free slot ${formatTimecode(finalStart, fps)}.`;
      }
    }
  }

  const placedClip: TimelineClip = {
    id: nextClipId("clip"),
    assetId: asset.id,
    trackId: targetTrack.id,
    name: asset.fileName,
    mediaType: asset.mediaType,
    startTicks: finalStart,
    durationTicks: sourceDurationTicks,
    sourceInTicks: 0,
    sourceDurationTicks,
    thumbnailPath: asset.thumbnailPath,
    waveformPeaks: asset.waveformPeaks,
    isVfr: asset.isVfr,
  };

  return {
    clips: [...baseClips, placedClip],
    placedClip,
    autoAdjusted,
    rejectedOverlap: false,
    requestedStartTicks: desiredStart,
    notice,
  };
}

export function moveClips(
  clips: TimelineClip[],
  tracks: Track[],
  clipIds: string[],
  deltaTicks: number,
  fps: FpsTimebase,
  options?: {
    targetTrackId?: string;
    snap?: SnapOptions;
  }
): {
  clips: TimelineClip[];
  snapGuideTicks: number | null;
  overlapPrevented: boolean;
  notice: string | null;
} {
  if (clipIds.length === 0) {
    return { clips, snapGuideTicks: null, overlapPrevented: false, notice: null };
  }

  const idSet = new Set(clipIds);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  const movable = clips.filter((c) => {
    if (!idSet.has(c.id)) return false;
    if (c.locked) return false;
    const tr = trackMap.get(c.trackId);
    return tr && !tr.locked;
  });
  if (movable.length === 0) {
    const anyLocked = clips.some(
      (c) => idSet.has(c.id) && (c.locked || trackMap.get(c.trackId)?.locked)
    );
    return {
      clips,
      snapGuideTicks: null,
      overlapPrevented: false,
      notice: anyLocked ? "Cannot move locked clip or locked track." : null,
    };
  }

  const minStart = Math.min(...movable.map((c) => c.startTicks));
  let effectiveDelta = snapTicksToFrame(deltaTicks, fps);
  if (minStart + effectiveDelta < 0) {
    effectiveDelta = -minStart;
  }

  const movableIds = new Set(movable.map((c) => c.id));
  let snapGuideTicks: number | null = null;

  if (options?.snap?.enabled) {
    const snapOpts: SnapOptions = {
      ...options.snap,
      excludeClipIds: movableIds,
    };
    let bestDist = options.snap.thresholdTicks + 1;
    let bestDelta = effectiveDelta;
    let bestGuide: number | null = null;

    for (const m of movable) {
      const startSnap = computeSnapTicks(
        m.startTicks + effectiveDelta,
        clips,
        snapOpts
      );
      if (startSnap.snapGuideTicks !== null) {
        const d = Math.abs(startSnap.snappedTicks - (m.startTicks + effectiveDelta));
        if (d < bestDist) {
          bestDist = d;
          bestDelta = startSnap.snappedTicks - m.startTicks;
          bestGuide = startSnap.snapGuideTicks;
        }
      }
      const endSnap = computeSnapTicks(
        m.startTicks + m.durationTicks + effectiveDelta,
        clips,
        snapOpts
      );
      if (endSnap.snapGuideTicks !== null) {
        const d = Math.abs(
          endSnap.snappedTicks - (m.startTicks + m.durationTicks + effectiveDelta)
        );
        if (d < bestDist) {
          bestDist = d;
          bestDelta = endSnap.snappedTicks - (m.startTicks + m.durationTicks);
          bestGuide = endSnap.snapGuideTicks;
        }
      }
    }

    if (bestGuide !== null) {
      effectiveDelta = bestDelta;
      snapGuideTicks = bestGuide;
    }

    if (minStart + effectiveDelta < 0) {
      effectiveDelta = -minStart;
    }
  }

  const targetTrack = options?.targetTrackId
    ? trackMap.get(options.targetTrackId)
    : undefined;

  let overlapPrevented = false;
  let notice: string | null = null;

  if (movable.length === 1) {
    const single = movable[0];
    const nextTrack =
      targetTrack &&
      !targetTrack.locked &&
      isTrackCompatible(single.mediaType, targetTrack.kind)
        ? targetTrack
        : trackMap.get(single.trackId)!;

    const desiredStart = Math.max(
      0,
      snapTicksToFrame(single.startTicks + effectiveDelta, fps)
    );
    let safeStart = desiredStart;

    if (
      hasTrackOverlap(
        clips,
        nextTrack.id,
        desiredStart,
        single.durationTicks,
        movableIds
      )
    ) {
      safeStart = findNearestFreeSlot(
        clips,
        nextTrack.id,
        desiredStart,
        single.durationTicks,
        fps,
        movableIds
      );
      overlapPrevented = safeStart !== desiredStart;
      if (overlapPrevented) {
        notice = `Overlap prevented on ${nextTrack.name} — placed at nearest free slot ${formatTimecode(safeStart, fps)}.`;
      }
    }

    const nextClips = clips.map((c) =>
      c.id === single.id
        ? { ...c, trackId: nextTrack.id, startTicks: safeStart }
        : c
    );
    return { clips: nextClips, snapGuideTicks, overlapPrevented, notice };
  }

  // Multi-clip move: verify non-overlap across all moved clips simultaneously
  const deltaFitsAll = (candidateDelta: number): boolean => {
    if (minStart + candidateDelta < 0) return false;
    for (const m of movable) {
      const s = snapTicksToFrame(m.startTicks + candidateDelta, fps);
      if (hasTrackOverlap(clips, m.trackId, s, m.durationTicks, movableIds)) {
        return false;
      }
    }
    return true;
  };

  if (!deltaFitsAll(effectiveDelta)) {
    overlapPrevented = true;
    const candidateDeltas = new Set<number>([0]);
    for (const m of movable) {
      for (const s of clips) {
        if (s.trackId !== m.trackId || movableIds.has(s.id)) continue;
        // Align moved clip right after stationary clip or right before stationary clip
        candidateDeltas.add(
          snapTicksToFrame(s.startTicks + s.durationTicks - m.startTicks, fps)
        );
        candidateDeltas.add(
          snapTicksToFrame(
            s.startTicks - (m.startTicks + m.durationTicks),
            fps
          )
        );
      }
    }

    let bestDelta = 0;
    let bestDist = Number.MAX_SAFE_INTEGER;
    for (const cand of candidateDeltas) {
      if (!deltaFitsAll(cand)) continue;
      const dist = Math.abs(cand - effectiveDelta);
      if (dist < bestDist) {
        bestDist = dist;
        bestDelta = cand;
      }
    }
    effectiveDelta = bestDelta;
    notice = "Overlap prevented during multi-clip move — aligned to nearest free gap.";
  }

  const nextClips = clips.map((c) => {
    if (!movableIds.has(c.id)) return c;
    return {
      ...c,
      startTicks: Math.max(0, snapTicksToFrame(c.startTicks + effectiveDelta, fps)),
    };
  });

  return { clips: nextClips, snapGuideTicks, overlapPrevented, notice };
}

export function trimClipStart(
  clips: TimelineClip[],
  tracks: Track[],
  clipId: string,
  requestedStartTicks: number,
  fps: FpsTimebase,
  snap?: SnapOptions
): {
  clips: TimelineClip[];
  snapGuideTicks: number | null;
  overlapPrevented: boolean;
} {
  const clip = clips.find((c) => c.id === clipId);
  if (!clip) return { clips, snapGuideTicks: null, overlapPrevented: false };
  const track = tracks.find((t) => t.id === clip.trackId);
  if (!track || track.locked || clip.locked) {
    return { clips, snapGuideTicks: null, overlapPrevented: false };
  }

  const minFrame = ticksPerFrame(fps);
  let targetStart = snapTicksToFrame(requestedStartTicks, fps);
  let snapGuideTicks: number | null = null;

  if (snap?.enabled) {
    const res = computeSnapTicks(targetStart, clips, {
      ...snap,
      excludeClipIds: new Set([clipId]),
    });
    targetStart = snapTicksToFrame(res.snappedTicks, fps);
    snapGuideTicks = res.snapGuideTicks;
  }

  // Prevent trimming backward over an earlier neighbor on the same track
  let prevNeighborEnd = 0;
  for (const other of clips) {
    if (other.id === clipId || other.trackId !== clip.trackId) continue;
    const otherEnd = other.startTicks + other.durationTicks;
    if (otherEnd <= clip.startTicks && otherEnd > prevNeighborEnd) {
      prevNeighborEnd = otherEnd;
    }
  }

  const clipEnd = clip.startTicks + clip.durationTicks;
  const maxStart = clipEnd - minFrame;
  const sourceMinStart =
    clip.mediaType === "image"
      ? 0
      : Math.max(0, clip.startTicks - clip.sourceInTicks);
  const minStart = Math.max(sourceMinStart, prevNeighborEnd);
  const overlapPrevented = targetStart < prevNeighborEnd && prevNeighborEnd > sourceMinStart;

  const clampedStart = Math.max(minStart, Math.min(maxStart, targetStart));
  const delta = clampedStart - clip.startTicks;
  if (delta === 0) {
    return { clips, snapGuideTicks, overlapPrevented };
  }

  const nextClips = clips.map((c) =>
    c.id === clipId
      ? {
          ...c,
          startTicks: clampedStart,
          durationTicks: c.durationTicks - delta,
          sourceInTicks:
            c.mediaType === "image" ? 0 : Math.max(0, c.sourceInTicks + delta),
        }
      : c
  );

  return { clips: nextClips, snapGuideTicks, overlapPrevented };
}

export function trimClipEnd(
  clips: TimelineClip[],
  tracks: Track[],
  clipId: string,
  requestedEndTicks: number,
  fps: FpsTimebase,
  snap?: SnapOptions
): {
  clips: TimelineClip[];
  snapGuideTicks: number | null;
  overlapPrevented: boolean;
} {
  const clip = clips.find((c) => c.id === clipId);
  if (!clip) return { clips, snapGuideTicks: null, overlapPrevented: false };
  const track = tracks.find((t) => t.id === clip.trackId);
  if (!track || track.locked || clip.locked) {
    return { clips, snapGuideTicks: null, overlapPrevented: false };
  }

  const minFrame = ticksPerFrame(fps);
  let targetEnd = snapTicksToFrame(requestedEndTicks, fps);
  let snapGuideTicks: number | null = null;

  if (snap?.enabled) {
    const res = computeSnapTicks(targetEnd, clips, {
      ...snap,
      excludeClipIds: new Set([clipId]),
    });
    targetEnd = snapTicksToFrame(res.snappedTicks, fps);
    snapGuideTicks = res.snapGuideTicks;
  }

  const clipEnd = clip.startTicks + clip.durationTicks;
  let nextNeighborStart = Number.MAX_SAFE_INTEGER;
  for (const other of clips) {
    if (other.id === clipId || other.trackId !== clip.trackId) continue;
    if (other.startTicks >= clipEnd && other.startTicks < nextNeighborStart) {
      nextNeighborStart = other.startTicks;
    }
  }

  const minEnd = clip.startTicks + minFrame;
  const sourceMaxEnd =
    clip.mediaType === "image"
      ? Number.MAX_SAFE_INTEGER
      : clip.startTicks + (clip.sourceDurationTicks - clip.sourceInTicks);
  const maxEnd = Math.min(sourceMaxEnd, nextNeighborStart);
  const overlapPrevented = targetEnd > nextNeighborStart && nextNeighborStart < sourceMaxEnd;

  const clampedEnd = Math.max(minEnd, Math.min(maxEnd, targetEnd));
  const newDuration = clampedEnd - clip.startTicks;
  if (newDuration === clip.durationTicks) {
    return { clips, snapGuideTicks, overlapPrevented };
  }

  const nextClips = clips.map((c) =>
    c.id === clipId ? { ...c, durationTicks: newDuration } : c
  );
  return { clips: nextClips, snapGuideTicks, overlapPrevented };
}

export function splitClipsAtPlayhead(
  clips: TimelineClip[],
  tracks: Track[],
  playheadTicks: number,
  selectedClipIds: string[],
  fps: FpsTimebase
): { clips: TimelineClip[]; newSelectedIds: string[]; splitCount: number } {
  const splitPoint = snapTicksToFrame(playheadTicks, fps);
  const minFrame = ticksPerFrame(fps);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const selectedSet = new Set(selectedClipIds);

  const nextClips: TimelineClip[] = [];
  const newSelectedIds: string[] = [];
  let splitCount = 0;

  for (const clip of clips) {
    const track = trackMap.get(clip.trackId);
    const eligible =
      track &&
      !track.locked &&
      !clip.locked &&
      (selectedSet.size === 0 || selectedSet.has(clip.id));

    const leftDur = splitPoint - clip.startTicks;
    const rightDur = clip.startTicks + clip.durationTicks - splitPoint;

    if (eligible && leftDur >= minFrame && rightDur >= minFrame) {
      const leftClip: TimelineClip = {
        ...clip,
        durationTicks: leftDur,
      };
      const rightClip: TimelineClip = {
        ...clip,
        id: nextClipId("clip"),
        startTicks: splitPoint,
        durationTicks: rightDur,
        sourceInTicks:
          clip.mediaType === "image" ? 0 : clip.sourceInTicks + leftDur,
      };
      nextClips.push(leftClip, rightClip);
      newSelectedIds.push(rightClip.id);
      splitCount += 1;
    } else {
      nextClips.push(clip);
    }
  }

  return {
    clips: nextClips,
    newSelectedIds: splitCount > 0 ? newSelectedIds : selectedClipIds,
    splitCount,
  };
}

export function deleteClips(
  clips: TimelineClip[],
  tracks: Track[],
  clipIds: string[]
): TimelineClip[] {
  if (clipIds.length === 0) return clips;
  const idSet = new Set(clipIds);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  return clips.filter((c) => {
    if (!idSet.has(c.id)) return true;
    if (c.locked) return true;
    const tr = trackMap.get(c.trackId);
    return tr?.locked ?? false;
  });
}

export function rippleDeleteClips(
  clips: TimelineClip[],
  tracks: Track[],
  clipIds: string[]
): TimelineClip[] {
  if (clipIds.length === 0) return clips;
  const idSet = new Set(clipIds);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  const deletedByTrack = new Map<string, { start: number; duration: number }[]>();
  const remaining: TimelineClip[] = [];

  for (const c of clips) {
    const tr = trackMap.get(c.trackId);
    if (idSet.has(c.id) && tr && !tr.locked && !c.locked) {
      const list = deletedByTrack.get(c.trackId) ?? [];
      list.push({ start: c.startTicks, duration: c.durationTicks });
      deletedByTrack.set(c.trackId, list);
    } else {
      remaining.push(c);
    }
  }

  if (deletedByTrack.size === 0) return clips;

  return remaining.map((c) => {
    const spans = deletedByTrack.get(c.trackId);
    if (!spans) return c;
    const tr = trackMap.get(c.trackId);
    if (!tr || tr.locked || c.locked) return c;
    let shift = 0;
    for (const s of spans) {
      if (s.start < c.startTicks) {
        // Do not shift clips across a locked clip on the same track
        const blockedByLock = remaining.some(
          (other) =>
            other.trackId === c.trackId &&
            (other.locked || trackMap.get(other.trackId)?.locked) &&
            other.startTicks >= s.start &&
            other.startTicks < c.startTicks
        );
        if (!blockedByLock) {
          shift += s.duration;
        }
      }
    }
    return shift > 0
      ? { ...c, startTicks: Math.max(0, c.startTicks - shift) }
      : c;
  });
}

export function duplicateClips(
  clips: TimelineClip[],
  tracks: Track[],
  clipIds: string[],
  fps: FpsTimebase
): {
  clips: TimelineClip[];
  duplicatedIds: string[];
  autoAdjusted: boolean;
  notice: string | null;
} {
  if (clipIds.length === 0) {
    return { clips, duplicatedIds: [], autoAdjusted: false, notice: null };
  }
  const idSet = new Set(clipIds);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  const toDup = clips
    .filter((c) => {
      if (!idSet.has(c.id)) return false;
      const tr = trackMap.get(c.trackId);
      return tr && !tr.locked && !c.locked;
    })
    .sort((a, b) => a.startTicks - b.startTicks);

  if (toDup.length === 0) {
    return { clips, duplicatedIds: [], autoAdjusted: false, notice: null };
  }

  let working = [...clips];
  const duplicatedIds: string[] = [];
  let autoAdjusted = false;
  let notice: string | null = null;

  for (const c of toDup) {
    const desiredStart = snapTicksToFrame(c.startTicks + c.durationTicks, fps);
    const safeStart = findNearestFreeSlot(
      working,
      c.trackId,
      desiredStart,
      c.durationTicks,
      fps
    );
    if (safeStart !== desiredStart) {
      autoAdjusted = true;
      const trName = trackMap.get(c.trackId)?.name ?? c.trackId;
      notice = `Duplicate placed at nearest free slot ${formatTimecode(safeStart, fps)} on ${trName} to avoid overlap.`;
    }
    const copy: TimelineClip = {
      ...c,
      id: nextClipId("clip"),
      startTicks: safeStart,
    };
    working = [...working, copy];
    duplicatedIds.push(copy.id);
  }

  return {
    clips: working,
    duplicatedIds,
    autoAdjusted,
    notice,
  };
}

export function computeTimelineDurationTicks(
  clips: TimelineClip[],
  minDurationTicks: number
): number {
  let maxEnd = minDurationTicks;
  for (const c of clips) {
    const end = c.startTicks + c.durationTicks;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

export function isClipEffectivelyLocked(
  clip: TimelineClip,
  tracks: Track[]
): boolean {
  if (clip.locked) return true;
  const tr = tracks.find((t) => t.id === clip.trackId);
  return tr?.locked ?? false;
}

export function pasteClipsAtTicks(
  existingClips: TimelineClip[],
  tracks: Track[],
  clipboard: TimelineClip[],
  targetStartTicks: number,
  fps: FpsTimebase
): {
  clips: TimelineClip[];
  pastedIds: string[];
  autoAdjusted: boolean;
  notice: string | null;
} {
  if (clipboard.length === 0) {
    return { clips: existingClips, pastedIds: [], autoAdjusted: false, notice: null };
  }
  const minStart = Math.min(...clipboard.map((c) => c.startTicks));
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  let working = [...existingClips];
  const pastedIds: string[] = [];
  let autoAdjusted = false;
  let notice: string | null = null;

  for (const src of clipboard) {
    const offset = src.startTicks - minStart;
    const desiredStart = Math.max(0, snapTicksToFrame(targetStartTicks + offset, fps));
    let targetTrack = trackMap.get(src.trackId);
    if (
      !targetTrack ||
      targetTrack.locked ||
      !isTrackCompatible(src.mediaType, targetTrack.kind)
    ) {
      targetTrack = findDefaultTrackForMedia(tracks, src.mediaType) ?? undefined;
    }
    if (!targetTrack) continue;

    const safeStart = findNearestFreeSlot(
      working,
      targetTrack.id,
      desiredStart,
      src.durationTicks,
      fps
    );
    if (safeStart !== desiredStart) {
      autoAdjusted = true;
      notice = `Pasted at nearest free slot ${formatTimecode(safeStart, fps)} on ${targetTrack.name} to avoid overlap.`;
    }
    const pasted: TimelineClip = {
      ...src,
      id: nextClipId("clip"),
      trackId: targetTrack.id,
      startTicks: safeStart,
      locked: false,
    };
    working = [...working, pasted];
    pastedIds.push(pasted.id);
  }

  return { clips: working, pastedIds, autoAdjusted, notice };
}

export function detachAudioClip(
  clips: TimelineClip[],
  tracks: Track[],
  videoClipId: string,
  assetHasAudio: boolean,
  fps: FpsTimebase
): { clips: TimelineClip[]; audioClipId: string | null; notice: string | null } {
  const videoClip = clips.find((c) => c.id === videoClipId);
  if (!videoClip || videoClip.mediaType !== "video") {
    return { clips, audioClipId: null, notice: "Select a video clip to detach audio." };
  }
  if (isClipEffectivelyLocked(videoClip, tracks)) {
    return { clips, audioClipId: null, notice: "Cannot detach audio from a locked clip." };
  }
  if (!assetHasAudio) {
    return { clips, audioClipId: null, notice: "Selected video has no audio stream." };
  }
  const targetAudioTrack = findDefaultTrackForMedia(tracks, "audio");
  if (!targetAudioTrack) {
    return { clips, audioClipId: null, notice: "No unlocked audio track available." };
  }

  const startTicks = findNearestFreeSlot(
    clips,
    targetAudioTrack.id,
    videoClip.startTicks,
    videoClip.durationTicks,
    fps
  );
  const audioClip: TimelineClip = {
    ...videoClip,
    id: nextClipId("aud"),
    trackId: targetAudioTrack.id,
    mediaType: "audio",
    name: `${videoClip.name} (Audio)`,
    startTicks,
    thumbnailPath: null,
    locked: false,
    muted: false,
  };

  const nextClips = clips
    .map((c) => (c.id === videoClipId ? { ...c, muted: true } : c))
    .concat(audioClip);

  return {
    clips: nextClips,
    audioClipId: audioClip.id,
    notice: `Audio detached to ${targetAudioTrack.name}; original video clip audio muted.`,
  };
}
