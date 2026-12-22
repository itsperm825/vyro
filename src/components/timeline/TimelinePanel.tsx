import {
  AlertTriangle,
  BookmarkPlus,
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Info,
  Link2,
  Lock,
  Maximize2,
  Plus,
  Redo2,
  ScanLine,
  Scissors,
  Trash2,
  Undo2,
  Unlock,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { resolveAssetUrl, revealProjectLocation } from "../../lib/tauri";
import {
  formatDurationShort,
  formatTimecode,
  pixelsToTicks,
  TICKS_PER_SECOND,
  ticksToPixels,
} from "../../lib/timebase";
import { isClipEffectivelyLocked } from "../../lib/timelineEngine";
import {
  computeCursorCenteredZoom,
  computeEdgeAutoScrollDelta,
  computeTimelinePointerTicks,
  computeTickStepSeconds,
  formatRulerLabel,
  MAX_TIMELINE_PPS,
  MIN_TIMELINE_PPS,
  ppsToSliderValue,
  sliderValueToPps,
} from "../../lib/timelineZoom";
import { useEditorStore } from "../../store/useEditorStore";
import type { TimelineClip, TimelineSnapshot, Track } from "../../types/editor";
import { ContextMenu, type ContextMenuEntry } from "../menus/ContextMenu";

const TRACK_HEADER_WIDTH_PX = 160;
const TRACK_ROW_HEIGHT_PX = 48;
const RULER_HEIGHT_PX = 28;
const VERTICAL_OVERSCAN_ROWS = 2;

/** Distinct icon for Main Track Magnet: two clip blocks with inward-facing gap-closing arrows. */
function MainTrackMagnetIcon({ className = "w-3.5 h-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="1.5" y="3.5" width="3.5" height="9" rx="0.8" />
      <rect x="11" y="3.5" width="3.5" height="9" rx="0.8" />
      <path d="M5.5 8h1.8m-1.1-1.3L7.5 8l-1.3 1.3" />
      <path d="M10.5 8H8.7m1.1-1.3L8.5 8l1.3 1.3" />
    </svg>
  );
}

/** Distinct icon for Auto Snapping: two clip blocks with a vertical alignment guide. */
function AutoSnappingIcon({ className = "w-3.5 h-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M8 1.5v13" strokeDasharray="2 1.8" />
      <rect x="1.5" y="4" width="4.5" height="8" rx="0.8" />
      <rect x="10" y="4" width="4.5" height="8" rx="0.8" />
    </svg>
  );
}

function TrimLeftIcon({ className = "w-3.5 h-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M6 2.5v11" />
      <path d="M13 4.5H8.5v7H13" />
      <path d="M4 8H1.8m1.4-1.5L1.7 8l1.5 1.5" />
    </svg>
  );
}

function TrimRightIcon({ className = "w-3.5 h-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M10 2.5v11" />
      <path d="M3 4.5h4.5v7H3" />
      <path d="M12 8h2.2m-1.4-1.5 1.5 1.5-1.5 1.5" />
    </svg>
  );
}

function AudioWaveformSvg({ clip }: { clip: TimelineClip }) {
  const peaks = clip.waveformPeaks;
  if (!peaks || peaks.length === 0 || clip.sourceDurationTicks <= 0) {
    return null;
  }

  const startFrac = Math.max(
    0,
    Math.min(1, clip.sourceInTicks / clip.sourceDurationTicks)
  );
  const endFrac = Math.max(
    startFrac,
    Math.min(
      1,
      (clip.sourceInTicks + clip.durationTicks) / clip.sourceDurationTicks
    )
  );
  const startIdx = Math.floor(startFrac * peaks.length);
  const endIdx = Math.max(startIdx + 1, Math.ceil(endFrac * peaks.length));
  const slice = peaks.slice(startIdx, endIdx);
  if (slice.length === 0) return null;

  return (
    <svg
      viewBox={`0 0 ${slice.length} 24`}
      preserveAspectRatio="none"
      className="absolute inset-x-0 bottom-0.5 h-6 w-full pointer-events-none opacity-80"
    >
      {slice.map((amp, i) => {
        const h = Math.max(1.2, amp * 22);
        return (
          <rect
            key={i}
            x={i}
            y={24 - h}
            width={0.78}
            height={h}
            fill="rgb(52 211 153 / 0.85)"
          />
        );
      })}
    </svg>
  );
}

export function TimelinePanel() {
  const tracks = useEditorStore((s) => s.tracks);
  const selectedTrackId = useEditorStore((s) => s.selectedTrackId);
  const selectTrack = useEditorStore((s) => s.selectTrack);
  const addTrack = useEditorStore((s) => s.addTrack);
  const toggleTrackMute = useEditorStore((s) => s.toggleTrackMute);
  const toggleTrackSolo = useEditorStore((s) => s.toggleTrackSolo);
  const toggleTrackLock = useEditorStore((s) => s.toggleTrackLock);
  const toggleTrackVisible = useEditorStore((s) => s.toggleTrackVisible);

  const clips = useEditorStore((s) => s.clips);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const selectClip = useEditorStore((s) => s.selectClip);
  const clearClipSelection = useEditorStore((s) => s.clearClipSelection);
  const placeAssetOnTimeline = useEditorStore((s) => s.placeAssetOnTimeline);
  const moveSelectedClips = useEditorStore((s) => s.moveSelectedClips);
  const trimClipStartAt = useEditorStore((s) => s.trimClipStartAt);
  const trimClipEndAt = useEditorStore((s) => s.trimClipEndAt);
  const commitHistorySnapshot = useEditorStore((s) => s.commitHistorySnapshot);
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const deleteSelectedClips = useEditorStore((s) => s.deleteSelectedClips);
  const rippleDeleteSelectedClips = useEditorStore(
    (s) => s.rippleDeleteSelectedClips
  );
  const duplicateSelectedClips = useEditorStore(
    (s) => s.duplicateSelectedClips
  );

  const timelineNotice = useEditorStore((s) => s.timelineNotice);
  const dismissTimelineNotice = useEditorStore((s) => s.dismissTimelineNotice);

  const markers = useEditorStore((s) => s.markers);
  const addMarkerAtPlayhead = useEditorStore((s) => s.addMarkerAtPlayhead);
  const renameMarker = useEditorStore((s) => s.renameMarker);
  const removeMarker = useEditorStore((s) => s.removeMarker);
  const trimLeftToPlayhead = useEditorStore((s) => s.trimLeftToPlayhead);
  const trimRightToPlayhead = useEditorStore((s) => s.trimRightToPlayhead);
  const linkSelectedClips = useEditorStore((s) => s.linkSelectedClips);
  const unlinkSelectedClips = useEditorStore((s) => s.unlinkSelectedClips);

  const playheadTicks = useEditorStore((s) => s.playheadTicks);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const autoScrollPlayhead = useEditorStore((s) => s.autoScrollPlayhead);
  const toggleAutoScrollPlayhead = useEditorStore(
    (s) => s.toggleAutoScrollPlayhead
  );
  const durationTicks = useEditorStore((s) => s.durationTicks);
  const setPlayheadTicks = useEditorStore((s) => s.setPlayheadTicks);
  const pixelsPerSecond = useEditorStore((s) => s.pixelsPerSecond);
  const setPixelsPerSecond = useEditorStore((s) => s.setPixelsPerSecond);
  const fitTimelineToView = useEditorStore((s) => s.fitTimelineToView);
  const snappingEnabled = useEditorStore((s) => s.snappingEnabled);
  const toggleSnapping = useEditorStore((s) => s.toggleSnapping);
  const mainTrackMagnet = useEditorStore((s) => s.mainTrackMagnet);
  const toggleMainTrackMagnet = useEditorStore((s) => s.toggleMainTrackMagnet);
  const linkageEnabled = useEditorStore((s) => s.linkageEnabled);
  const toggleLinkage = useEditorStore((s) => s.toggleLinkage);
  const previewAxisEnabled = useEditorStore((s) => s.previewAxisEnabled);
  const togglePreviewAxis = useEditorStore((s) => s.togglePreviewAxis);
  const hoverPreviewTicks = useEditorStore((s) => s.hoverPreviewTicks);
  const setHoverPreviewTicks = useEditorStore((s) => s.setHoverPreviewTicks);
  const openCoverEditor = useEditorStore((s) => s.openCoverEditor);
  const snapGuideTicks = useEditorStore((s) => s.snapGuideTicks);
  const setSnapGuideTicks = useEditorStore((s) => s.setSnapGuideTicks);
  const fps = useEditorStore((s) => s.fps);
  const timelineHeight = useEditorStore((s) => s.timelineHeight);
  const canUndo = useEditorStore((s) => s.historyPast.length > 0);
  const canRedo = useEditorStore((s) => s.historyFuture.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const toggleLockSelectedClips = useEditorStore(
    (s) => s.toggleLockSelectedClips
  );
  const copySelectedClips = useEditorStore((s) => s.copySelectedClips);
  const cutSelectedClips = useEditorStore((s) => s.cutSelectedClips);
  const pasteClipsAtPlayhead = useEditorStore((s) => s.pasteClipsAtPlayhead);
  const toggleEnableSelectedClips = useEditorStore(
    (s) => s.toggleEnableSelectedClips
  );
  const toggleMuteSelectedClips = useEditorStore(
    (s) => s.toggleMuteSelectedClips
  );
  const detachAudioFromSelectedClip = useEditorStore(
    (s) => s.detachAudioFromSelectedClip
  );
  const clipboardClips = useEditorStore((s) => s.clipboardClips);
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const timelines = useEditorStore((s) => s.timelines);
  const activeTimelineId = useEditorStore((s) => s.activeTimelineId);
  const addTimeline = useEditorStore((s) => s.addTimeline);
  const switchTimeline = useEditorStore((s) => s.switchTimeline);
  const renameTimeline = useEditorStore((s) => s.renameTimeline);
  const duplicateTimeline = useEditorStore((s) => s.duplicateTimeline);
  const deleteTimeline = useEditorStore((s) => s.deleteTimeline);

  const [renamingTlId, setRenamingTlId] = useState<string | null>(null);
  const [renameTlDraft, setRenameTlDraft] = useState("");
  const [confirmDeleteTl, setConfirmDeleteTl] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    entries: ContextMenuEntry[];
  } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingScrollLeftRef = useRef<number | null>(null);
  const [viewport, setViewport] = useState({
    left: 0,
    top: 0,
    width: 1200,
    height: 240,
  });
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let rafId = 0;
    const sync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        setViewport({
          left: el.scrollLeft,
          top: el.scrollTop,
          width: el.clientWidth || 1200,
          height: el.clientHeight || 240,
        });
      });
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    el.addEventListener("scroll", sync, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      el.removeEventListener("scroll", sync);
    };
  }, []);

  // Apply compensated scrollLeft immediately after a cursor-centered zoom renders
  useEffect(() => {
    if (pendingScrollLeftRef.current === null) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollLeft = pendingScrollLeftRef.current;
      setViewport((prev) => ({ ...prev, left: el.scrollLeft }));
    }
    pendingScrollLeftRef.current = null;
  }, [pixelsPerSecond]);

  // Professional wheel behavior:
  // - Ctrl/Meta + Wheel: cursor-centered timeline zoom (prevents WebView2 page zoom)
  // - Shift + Wheel: horizontal scrolling
  // - Plain Wheel: native vertical track scrolling
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();

        const rect = el.getBoundingClientRect();
        const pointerOffsetInViewport = e.clientX - rect.left;
        const currentPps = useEditorStore.getState().pixelsPerSecond;
        const res = computeCursorCenteredZoom({
          currentPps,
          deltaY: e.deltaY,
          scrollLeft: el.scrollLeft,
          pointerOffsetInViewport,
          headerWidthPx: TRACK_HEADER_WIDTH_PX,
        });

        pendingScrollLeftRef.current = res.nextScrollLeft;
        if (res.nextPps === currentPps) {
          el.scrollLeft = res.nextScrollLeft;
          pendingScrollLeftRef.current = null;
        } else {
          useEditorStore.getState().setPixelsPerSecond(res.nextPps);
        }
        return;
      }

      if (e.shiftKey) {
        e.preventDefault();
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        el.scrollLeft += delta;
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const totalSeconds = Math.ceil(durationTicks / TICKS_PER_SECOND);
  const timelineWidthPx = Math.max(
    800,
    Math.ceil(ticksToPixels(durationTicks, pixelsPerSecond))
  );
  const playheadX = ticksToPixels(playheadTicks, pixelsPerSecond);

  // Optional auto-scroll: keep red playhead visible in viewport during active playback
  useEffect(() => {
    if (!isPlaying || !autoScrollPlayhead) return;
    const el = scrollRef.current;
    if (!el) return;
    const visibleLaneWidth = Math.max(120, el.clientWidth - TRACK_HEADER_WIDTH_PX);
    if (
      playheadX > el.scrollLeft + visibleLaneWidth - 40 ||
      playheadX < el.scrollLeft
    ) {
      el.scrollLeft = Math.max(0, playheadX - 60);
    }
  }, [isPlaying, autoScrollPlayhead, playheadX]);
  const snapGuideX =
    snapGuideTicks !== null
      ? ticksToPixels(snapGuideTicks, pixelsPerSecond)
      : null;
  const tickStepSeconds = computeTickStepSeconds(pixelsPerSecond);

  // Viewport culling window (+300px horizontal overscan, +2 rows vertical overscan)
  const visibleMinPx = Math.max(0, viewport.left - 300);
  const visibleMaxPx = viewport.left + viewport.width + 300;
  const tracksScrollTop = Math.max(0, viewport.top - RULER_HEIGHT_PX);
  const visibleTrackAreaHeight = Math.max(120, viewport.height - RULER_HEIGHT_PX);
  const startTrackIdx = Math.max(
    0,
    Math.floor(tracksScrollTop / TRACK_ROW_HEIGHT_PX) - VERTICAL_OVERSCAN_ROWS
  );
  const endTrackIdx = Math.min(
    tracks.length,
    Math.ceil((tracksScrollTop + visibleTrackAreaHeight) / TRACK_ROW_HEIGHT_PX) +
      VERTICAL_OVERSCAN_ROWS
  );
  const topSpacerHeight = startTrackIdx * TRACK_ROW_HEIGHT_PX;
  const bottomSpacerHeight = Math.max(
    0,
    (tracks.length - endTrackIdx) * TRACK_ROW_HEIGHT_PX
  );
  const visibleTracks = tracks.slice(startTrackIdx, endTrackIdx);

  const clientXToTicks = (clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return computeTimelinePointerTicks({
      clientX,
      containerLeft: rect.left,
      scrollLeft: el.scrollLeft,
      headerWidthPx: TRACK_HEADER_WIDTH_PX,
      pixelsPerSecond,
    });
  };

  const scrubCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      scrubCleanupRef.current?.();
    };
  }, []);

  const startRulerScrub = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    scrubCleanupRef.current?.();

    const pointerId = e.pointerId;
    const el = scrollRef.current;
    // Capture pointer on the persistent scroll container (NEVER the playhead div,
    // which unmounts when scrolled out of view and would fire pointercancel!).
    const captureTarget: HTMLElement = el ?? e.currentTarget;
    let latestClientX = e.clientX;
    let autoScrollRaf: number | null = null;
    let active = true;

    try {
      captureTarget.setPointerCapture(pointerId);
    } catch {}

    const seekFromLatest = () => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const rect = scroller.getBoundingClientRect();
      const pps = useEditorStore.getState().pixelsPerSecond;
      const ticks = computeTimelinePointerTicks({
        clientX: latestClientX,
        containerLeft: rect.left,
        scrollLeft: scroller.scrollLeft,
        headerWidthPx: TRACK_HEADER_WIDTH_PX,
        pixelsPerSecond: pps,
      });
      useEditorStore.getState().setPlayheadTicks(ticks);
    };

    seekFromLatest();

    const tickAutoScroll = () => {
      if (!active || !el) return;
      const rect = el.getBoundingClientRect();
      const delta = computeEdgeAutoScrollDelta({
        clientX: latestClientX,
        containerLeft: rect.left,
        containerRight: rect.right,
        headerWidthPx: TRACK_HEADER_WIDTH_PX,
      });
      if (delta !== 0) {
        const nextScroll = Math.max(0, el.scrollLeft + delta);
        if (nextScroll !== el.scrollLeft) {
          el.scrollLeft = nextScroll;
          seekFromLatest();
        } else if (delta < 0) {
          // Reached scrollLeft === 0 -> guarantee exact 00:00:00:00 when pulling into header
          seekFromLatest();
        }
      }
      autoScrollRaf = window.requestAnimationFrame(tickAutoScroll);
    };
    autoScrollRaf = window.requestAnimationFrame(tickAutoScroll);

    const onMove = (ev: PointerEvent) => {
      latestClientX = ev.clientX;
      seekFromLatest();
    };

    const finish = () => {
      if (!active) return;
      active = false;
      if (autoScrollRaf !== null) {
        window.cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = null;
      }
      try {
        if (captureTarget.hasPointerCapture(pointerId)) {
          captureTarget.releasePointerCapture(pointerId);
        }
      } catch {}
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
      scrubCleanupRef.current = null;
    };

    scrubCleanupRef.current = finish;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
  };

  const [renamingMarkerId, setRenamingMarkerId] = useState<string | null>(null);
  const [renameMarkerDraft, setRenameMarkerDraft] = useState("");
  const hoverRafRef = useRef<number | null>(null);

  const handleLanePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!previewAxisEnabled || isPlaying) return;
    const clientX = e.clientX;
    if (hoverRafRef.current !== null) return;
    hoverRafRef.current = window.requestAnimationFrame(() => {
      hoverRafRef.current = null;
      setHoverPreviewTicks(clientXToTicks(clientX));
    });
  };

  const handleLanePointerLeave = () => {
    if (hoverRafRef.current !== null) {
      window.cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    if (hoverPreviewTicks !== null) setHoverPreviewTicks(null);
  };

  const mainTrackId =
    tracks.find((t) => t.id === "v1")?.id ??
    tracks.find((t) => t.kind === "video")?.id ??
    null;
  const hoverPreviewX =
    previewAxisEnabled && hoverPreviewTicks !== null
      ? ticksToPixels(hoverPreviewTicks, pixelsPerSecond)
      : null;
  const laneViewportWidth = Math.max(0, viewport.width - TRACK_HEADER_WIDTH_PX);
  const playheadInViewport =
    playheadX >= viewport.left && playheadX <= viewport.left + laneViewportWidth;
  const snapGuideInViewport =
    snapGuideX !== null &&
    snapGuideX >= viewport.left &&
    snapGuideX <= viewport.left + laneViewportWidth;
  const hoverPreviewInViewport =
    hoverPreviewX !== null &&
    hoverPreviewX >= viewport.left &&
    hoverPreviewX <= viewport.left + laneViewportWidth;

  const captureSnapshot = (): TimelineSnapshot => {
    const s = useEditorStore.getState();
    return {
      clips: s.clips.map((c) => ({ ...c })),
      selectedClipIds: [...s.selectedClipIds],
      markers: s.markers.map((m) => ({ ...m })),
    };
  };

  const startClipDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    clip: TimelineClip
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    const multi = e.ctrlKey || e.metaKey || e.shiftKey;
    const alreadySelected = selectedClipIds.includes(clip.id);
    if (!alreadySelected || multi) {
      selectClip(clip.id, multi);
    }

    if (isClipEffectivelyLocked(clip, tracks)) {
      if (!multi) {
        setPlayheadTicks(clientXToTicks(e.clientX));
      }
      return;
    }

    const startX = e.clientX;
    const before = captureSnapshot();
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;

      const deltaTicks = pixelsToTicks(dx, pixelsPerSecond);
      const hitEl = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest("[data-track-id]") as HTMLElement | null;
      const hoveredTrackId = hitEl?.dataset.trackId;

      moveSelectedClips(deltaTicks, {
        targetTrackId: hoveredTrackId,
        recordHistory: false,
        baseSnapshot: before,
      });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (moved) {
        commitHistorySnapshot(before);
      } else {
        setSnapGuideTicks(null);
        // Plain click on a video/audio/image clip moves playhead to clicked position
        if (!multi) {
          setPlayheadTicks(clientXToTicks(ev.clientX));
        }
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const startClipTrim = (
    e: React.PointerEvent<HTMLDivElement>,
    clip: TimelineClip,
    edge: "start" | "end"
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    selectClip(clip.id, false);
    if (isClipEffectivelyLocked(clip, tracks)) {
      return;
    }
    const startX = e.clientX;
    const before = captureSnapshot();
    const initialEdgeTicks =
      edge === "start" ? clip.startTicks : clip.startTicks + clip.durationTicks;
    let changed = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!changed && Math.abs(dx) < 2) return;
      changed = true;
      const targetTicks = initialEdgeTicks + pixelsToTicks(dx, pixelsPerSecond);
      if (edge === "start") {
        trimClipStartAt(clip.id, targetTicks, {
          recordHistory: false,
          baseSnapshot: before,
        });
      } else {
        trimClipEndAt(clip.id, targetTicks, {
          recordHistory: false,
          baseSnapshot: before,
        });
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (changed) {
        commitHistorySnapshot(before);
      } else {
        setSnapGuideTicks(null);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const selectedClips = clips.filter((c) => selectedClipIds.includes(c.id));
  const anySelectedLinked = selectedClips.some((c) => Boolean(c.linkGroupId));
  const hasSelection = selectedClips.length > 0;
  const anySelectedUnlocked = selectedClips.some(
    (c) => !isClipEffectivelyLocked(c, tracks)
  );
  const allSelectedLocked =
    hasSelection && selectedClips.every((c) => Boolean(c.locked));

  const openClipContextMenu = (e: React.MouseEvent, clip: TimelineClip) => {
    e.preventDefault();
    e.stopPropagation();
    const isAlreadySelected = selectedClipIds.includes(clip.id);
    if (!isAlreadySelected) {
      selectClip(clip.id, false);
    }

    const curState = useEditorStore.getState();
    const targetIds = isAlreadySelected ? curState.selectedClipIds : [clip.id];
    const targetClips = curState.clips.filter((c) => targetIds.includes(c.id));
    const single = targetClips.length === 1 ? targetClips[0] : null;
    const lockedAll = targetClips.every((c) => Boolean(c.locked));
    const effectivelyLockedAll = targetClips.every((c) =>
      isClipEffectivelyLocked(c, curState.tracks)
    );
    const asset = single
      ? curState.mediaAssets.find((a) => a.id === single.assetId)
      : undefined;

    const entries: ContextMenuEntry[] = [
      {
        type: "item",
        id: "c-copy",
        label: "Copy",
        shortcut: "Ctrl+C",
        onSelect: () => copySelectedClips(),
      },
      {
        type: "item",
        id: "c-cut",
        label: "Cut",
        shortcut: "Ctrl+X",
        disabled: effectivelyLockedAll,
        onSelect: () => cutSelectedClips(),
      },
      {
        type: "item",
        id: "c-paste",
        label: "Paste at Playhead",
        shortcut: "Ctrl+V",
        disabled: curState.clipboardClips.length === 0,
        onSelect: () => pasteClipsAtPlayhead(),
      },
      {
        type: "item",
        id: "c-dup",
        label: "Duplicate",
        shortcut: "Ctrl+D",
        disabled: effectivelyLockedAll,
        onSelect: () => duplicateSelectedClips(),
      },
      { type: "separator", id: "c-sep1" },
      {
        type: "item",
        id: "c-split",
        label: "Split at Playhead",
        shortcut: "Ctrl+B",
        disabled: effectivelyLockedAll,
        onSelect: () => splitAtPlayhead(),
      },
      {
        type: "item",
        id: "c-del",
        label: "Delete",
        shortcut: "Del",
        disabled: effectivelyLockedAll,
        onSelect: () => deleteSelectedClips(),
      },
      {
        type: "item",
        id: "c-rdel",
        label: "Ripple Delete",
        shortcut: "Shift+Del",
        disabled: effectivelyLockedAll,
        onSelect: () => rippleDeleteSelectedClips(),
      },
      { type: "separator", id: "c-sep2" },
      {
        type: "item",
        id: "c-lock",
        label: lockedAll ? "Unlock Clip" : "Lock Clip",
        onSelect: () => toggleLockSelectedClips(),
      },
      {
        type: "item",
        id: "c-link",
        label: targetClips.some((c) => Boolean(c.linkGroupId))
          ? "Unlink Clip(s)"
          : "Link Selected Clips",
        disabled:
          effectivelyLockedAll ||
          (targetClips.length < 2 &&
            !targetClips.some((c) => Boolean(c.linkGroupId))),
        onSelect: () => {
          if (targetClips.some((c) => Boolean(c.linkGroupId))) {
            unlinkSelectedClips();
          } else {
            linkSelectedClips();
          }
        },
      },
      {
        type: "item",
        id: "c-enable",
        label: targetClips.some((c) => c.enabled === false)
          ? "Enable Clip"
          : "Disable Clip",
        disabled: effectivelyLockedAll,
        onSelect: () => toggleEnableSelectedClips(),
      },
    ];

    if (single && (single.mediaType === "video" || single.mediaType === "audio")) {
      entries.push({
        type: "item",
        id: "c-mute",
        label: single.muted ? "Unmute Audio" : "Mute Audio",
        disabled: effectivelyLockedAll,
        onSelect: () => toggleMuteSelectedClips(),
      });
    }

    if (single && single.mediaType === "video" && asset?.hasAudio) {
      entries.push({
        type: "item",
        id: "c-detach",
        label: "Detach Audio",
        disabled: effectivelyLockedAll,
        onSelect: () => detachAudioFromSelectedClip(),
      });
    }

    if (asset) {
      entries.push({ type: "separator", id: "c-sep3" });
      entries.push({
        type: "item",
        id: "c-reveal",
        label: "Open File Location",
        onSelect: () => void revealProjectLocation(asset.filePath).catch(() => {}),
      });
    }

    setCtxMenu({ x: e.clientX, y: e.clientY, entries });
  };

  const openTrackHeaderContextMenu = (e: React.MouseEvent, track: Track) => {
    e.preventDefault();
    e.stopPropagation();
    selectTrack(track.id);
    const entries: ContextMenuEntry[] = [
      {
        type: "item",
        id: "t-mute",
        label: track.muted ? "Unmute Track" : "Mute Track",
        onSelect: () => toggleTrackMute(track.id),
      },
      {
        type: "item",
        id: "t-solo",
        label: track.solo ? "Disable Solo" : "Solo Track",
        onSelect: () => toggleTrackSolo(track.id),
      },
      ...(track.kind === "video"
        ? ([
            {
              type: "item",
              id: "t-vis",
              label: track.visible ? "Hide Track" : "Show Track",
              onSelect: () => toggleTrackVisible(track.id),
            },
          ] as ContextMenuEntry[])
        : []),
      {
        type: "item",
        id: "t-lock",
        label: track.locked ? "Unlock Track" : "Lock Track",
        onSelect: () => toggleTrackLock(track.id),
      },
      { type: "separator", id: "t-sep1" },
      {
        type: "item",
        id: "t-add-v",
        label: "Add Video Track",
        onSelect: () => addTrack("video"),
      },
      {
        type: "item",
        id: "t-add-a",
        label: "Add Audio Track",
        onSelect: () => addTrack("audio"),
      },
    ];
    setCtxMenu({ x: e.clientX, y: e.clientY, entries });
  };

  const openEmptyLaneContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const entries: ContextMenuEntry[] = [
      {
        type: "item",
        id: "e-paste",
        label: "Paste at Playhead",
        shortcut: "Ctrl+V",
        disabled: clipboardClips.length === 0,
        onSelect: () => pasteClipsAtPlayhead(),
      },
      {
        type: "item",
        id: "e-marker",
        label: "Add Marker at Playhead",
        shortcut: "M",
        onSelect: () => addMarkerAtPlayhead(),
      },
      { type: "separator", id: "e-sep1" },
      {
        type: "item",
        id: "e-add-v",
        label: "Add Video Track",
        onSelect: () => addTrack("video"),
      },
      {
        type: "item",
        id: "e-add-a",
        label: "Add Audio Track",
        onSelect: () => addTrack("audio"),
      },
      { type: "separator", id: "e-sep2" },
      {
        type: "item",
        id: "e-snap",
        label: "Magnetic Snapping",
        shortcut: "N",
        checked: snappingEnabled,
        onSelect: () => toggleSnapping(),
      },
      {
        type: "item",
        id: "e-all",
        label: "Select All Clips",
        shortcut: "Ctrl+A",
        disabled: clips.length === 0,
        onSelect: () => useEditorStore.getState().selectAllClips(),
      },
    ];
    setCtxMenu({ x: e.clientX, y: e.clientY, entries });
  };

  // Unused warning guard for mediaAssets subscription in context menus
  void mediaAssets;

  return (
    <section
      style={{ height: `${timelineHeight}px` }}
      onContextMenu={(e) => e.preventDefault()}
      className="shrink-0 bg-[#101318] border-t border-zinc-800/90 flex flex-col min-h-0"
    >
      {/* Multi-Timeline Tab Bar */}
      <div className="h-7 shrink-0 px-2 border-b border-zinc-800/80 bg-[#0d1016] flex items-center gap-1 overflow-x-auto">
        {timelines.map((tl) => {
          const isActive = tl.id === activeTimelineId;
          const isRenaming = renamingTlId === tl.id;
          return (
            <div
              key={tl.id}
              onClick={() => {
                if (!isRenaming) switchTimeline(tl.id);
              }}
              onDoubleClick={() => {
                setRenamingTlId(tl.id);
                setRenameTlDraft(tl.name);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setCtxMenu({
                  x: e.clientX,
                  y: e.clientY,
                  entries: [
                    {
                      type: "item",
                      id: "tl-rename",
                      label: "Rename Timeline",
                      onSelect: () => {
                        setRenamingTlId(tl.id);
                        setRenameTlDraft(tl.name);
                      },
                    },
                    {
                      type: "item",
                      id: "tl-dup",
                      label: "Duplicate Timeline",
                      onSelect: () => {
                        duplicateTimeline(tl.id);
                      },
                    },
                    { type: "separator", id: "tl-sep" },
                    {
                      type: "item",
                      id: "tl-del",
                      label: "Delete Timeline…",
                      danger: true,
                      disabled: timelines.length <= 1,
                      onSelect: () =>
                        setConfirmDeleteTl({ id: tl.id, name: tl.name }),
                    },
                  ],
                });
              }}
              className={`group shrink-0 inline-flex items-center gap-1.5 h-6 px-2.5 rounded-t text-[11px] border-b-2 transition-colors cursor-pointer select-none ${
                isActive
                  ? "bg-[#151a22] border-sky-400 text-zinc-100 font-medium"
                  : "bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60"
              }`}
              title="Click to switch • Double-click to rename • Right-click for options"
            >
              {isRenaming ? (
                <input
                  type="text"
                  value={renameTlDraft}
                  autoFocus
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setRenameTlDraft(e.target.value)}
                  onBlur={() => {
                    if (renameTlDraft.trim()) {
                      renameTimeline(tl.id, renameTlDraft.trim());
                    }
                    setRenamingTlId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      if (renameTlDraft.trim()) {
                        renameTimeline(tl.id, renameTlDraft.trim());
                      }
                      setRenamingTlId(null);
                    } else if (e.key === "Escape") {
                      setRenamingTlId(null);
                    }
                  }}
                  className="w-24 bg-[#0b0d10] border border-sky-500 rounded px-1 py-0 text-[11px] text-zinc-100 outline-none"
                />
              ) : (
                <span className="max-w-[140px] truncate">{tl.name}</span>
              )}

              {timelines.length > 1 && !isRenaming && (
                <button
                  type="button"
                  aria-label={`Delete ${tl.name}`}
                  title={`Delete ${tl.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteTl({ id: tl.id, name: tl.name });
                  }}
                  className="p-0.5 rounded opacity-0 group-hover:opacity-100 hover:bg-zinc-700/70 text-zinc-400 hover:text-red-300 cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => addTimeline()}
          aria-label="Add Timeline"
          title="Add New Timeline"
          className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-sky-300 cursor-pointer ml-0.5"
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>

      {/* Quick Editing Toolbar */}
      <div className="h-9 shrink-0 px-3 border-b border-zinc-800/80 bg-[#13171e] flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <span className="h-4 w-px bg-zinc-800 mx-0.5" />

          <button
            type="button"
            onClick={() => splitAtPlayhead()}
            title="Split clip at playhead (Ctrl+B)"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Split</span>
          </button>

          <button
            type="button"
            onClick={trimLeftToPlayhead}
            title="Trim Left to Playhead (Q)"
            aria-label="Trim Left"
            className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
          >
            <TrimLeftIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={trimRightToPlayhead}
            title="Trim Right to Playhead (W)"
            aria-label="Trim Right"
            className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
          >
            <TrimRightIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={duplicateSelectedClips}
            disabled={!hasSelection || !anySelectedUnlocked}
            title="Duplicate selected clip (Ctrl+D)"
            aria-label="Duplicate"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={deleteSelectedClips}
            disabled={!hasSelection || !anySelectedUnlocked}
            title="Delete selected clip (Del)"
            aria-label="Delete"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-zinc-300" />
          </button>

          <button
            type="button"
            onClick={rippleDeleteSelectedClips}
            disabled={!hasSelection || !anySelectedUnlocked}
            title="Ripple delete selected clip (Shift+Del)"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="text-[10px] font-medium">Ripple Del</span>
          </button>

          <button
            type="button"
            onClick={toggleLockSelectedClips}
            disabled={!hasSelection}
            title={
              allSelectedLocked
                ? "Unlock selected clip(s)"
                : "Lock selected clip(s)"
            }
            aria-label={allSelectedLocked ? "Unlock selection" : "Lock selection"}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] border transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer ${
              allSelectedLocked
                ? "bg-amber-500/20 border-amber-500/50 text-amber-300"
                : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-200"
            }`}
          >
            {allSelectedLocked ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <Unlock className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            disabled={
              !hasSelection ||
              (!anySelectedLinked && selectedClipIds.length < 2)
            }
            onClick={anySelectedLinked ? unlinkSelectedClips : linkSelectedClips}
            title={
              anySelectedLinked
                ? "Unlink selected clip(s)"
                : selectedClipIds.length >= 2
                ? "Link selected clips together"
                : "Select 2+ clips (Ctrl+Click) to link"
            }
            aria-label={anySelectedLinked ? "Unlink clips" : "Link clips"}
            className={`p-1 rounded border transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer ${
              anySelectedLinked
                ? "bg-[#103447] border-[#28B8DD]/50 text-[#28B8DD]"
                : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-200"
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => addMarkerAtPlayhead()}
            title="Add timeline marker at playhead (M)"
            aria-label="Add Marker"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => addTrack("video")}
            title="Add video track"
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-sky-300 cursor-pointer"
          >
            <Plus className="w-3 h-3" /> V
          </button>
          <button
            type="button"
            onClick={() => addTrack("audio")}
            title="Add audio track"
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-emerald-300 cursor-pointer"
          >
            <Plus className="w-3 h-3" /> A
          </button>

          {timelineNotice && (
            <div
              role="status"
              data-testid="timeline-notice"
              className={`ml-1 inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] border ${
                timelineNotice.kind === "warning"
                  ? "bg-amber-950/60 border-amber-700/60 text-amber-200"
                  : "bg-sky-950/60 border-sky-700/60 text-sky-200"
              }`}
            >
              {timelineNotice.kind === "warning" ? (
                <AlertTriangle className="w-3 h-3 shrink-0 text-amber-400" />
              ) : (
                <Info className="w-3 h-3 shrink-0 text-sky-400" />
              )}
              <span className="max-w-[260px] truncate">
                {timelineNotice.message}
              </span>
              <button
                type="button"
                onClick={dismissTimelineNotice}
                aria-label="Dismiss placement notice"
                className="p-0.5 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {/* Right group: Magnet, Snapping, Linkage, Preview Axis, Follow, Fit & Zoom */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          <button
            type="button"
            onClick={toggleMainTrackMagnet}
            title="Timeline Magnet: close gaps on edited video, image, and audio tracks (P)"
            aria-label="Timeline Magnet"
            aria-pressed={mainTrackMagnet}
            className={`p-1 rounded border transition-colors cursor-pointer ${
              mainTrackMagnet
                ? "bg-[#103447] border-[#28B8DD]/60 text-[#28B8DD]"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <MainTrackMagnetIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleSnapping}
            title="Auto Snapping: align clips to edges, markers, and playhead (N)"
            aria-label="Auto Snapping"
            aria-pressed={snappingEnabled}
            className={`p-1 rounded border transition-colors cursor-pointer ${
              snappingEnabled
                ? "bg-[#103447] border-[#28B8DD]/60 text-[#28B8DD]"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <AutoSnappingIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleLinkage}
            title="Linkage: move explicitly linked clips together (~)"
            aria-label="Linkage"
            aria-pressed={linkageEnabled}
            className={`p-1 rounded border transition-colors cursor-pointer ${
              linkageEnabled
                ? "bg-[#103447] border-[#28B8DD]/60 text-[#28B8DD]"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={togglePreviewAxis}
            title="Preview Axis: hover-preview timeline without moving playhead (S)"
            aria-label="Preview Axis"
            aria-pressed={previewAxisEnabled}
            className={`p-1 rounded border transition-colors cursor-pointer ${
              previewAxisEnabled
                ? "bg-[#103447] border-[#28B8DD]/60 text-[#28B8DD]"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <ScanLine className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleAutoScrollPlayhead}
            title="Follow Playhead: auto-scroll timeline during playback"
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] border transition-colors cursor-pointer ${
              autoScrollPlayhead
                ? "bg-[#103447] border-[#28B8DD]/60 text-[#28B8DD]"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span className="text-[10px] font-medium">Follow</span>
          </button>

          <span className="h-4 w-px bg-zinc-800 mx-0.5" />

          <button
            type="button"
            onClick={() => {
              const width = Math.max(
                200,
                (scrollRef.current?.clientWidth ?? 1000) - TRACK_HEADER_WIDTH_PX
              );
              fitTimelineToView(width);
              if (scrollRef.current) scrollRef.current.scrollLeft = 0;
            }}
            aria-label="Fit timeline"
            title="Fit entire timeline to view (Shift+Z)"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit</span>
          </button>

          <button
            type="button"
            onClick={() => setPixelsPerSecond(pixelsPerSecond / 1.25)}
            aria-label="Zoom out timeline"
            title="Zoom out timeline"
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            aria-label="Timeline zoom"
            min={0}
            max={1000}
            step={1}
            value={ppsToSliderValue(pixelsPerSecond, MIN_TIMELINE_PPS, MAX_TIMELINE_PPS)}
            onChange={(e) =>
              setPixelsPerSecond(
                sliderValueToPps(Number(e.target.value), MIN_TIMELINE_PPS, MAX_TIMELINE_PPS)
              )
            }
            className="w-20 sm:w-24 accent-sky-500 cursor-pointer"
          />
          <button
            type="button"
            onClick={() => setPixelsPerSecond(pixelsPerSecond * 1.25)}
            aria-label="Zoom in timeline"
            title="Zoom in timeline"
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Unified scroll container: guarantees 100% atomic vertical scroll sync between Track Headers & Track Lanes */}
      <div
        ref={scrollRef}
        data-timeline-scroll="true"
        className="flex-1 min-h-0 overflow-auto relative bg-[#0c0f14]"
      >
        <div
          style={{ width: `${TRACK_HEADER_WIDTH_PX + timelineWidthPx}px` }}
          className="relative min-h-full"
        >
          {/* Sticky Top Row: Top-Left Corner + Scrubbable Time Ruler */}
          <div className="h-7 sticky top-0 z-30 flex">
            <div className="w-40 shrink-0 sticky left-0 z-40 border-r border-b border-zinc-800/90 bg-[#12161c] px-2.5 flex items-center text-[10px] font-mono text-zinc-500">
              {fps} FPS • Rational Tick
            </div>

            <div
              role="slider"
              aria-label="Timeline playhead ruler"
              aria-valuemin={0}
              aria-valuemax={durationTicks}
              aria-valuenow={playheadTicks}
              tabIndex={0}
              style={{ width: `${timelineWidthPx}px` }}
              onPointerDown={startRulerScrub}
              className="h-7 shrink-0 border-b border-zinc-800/90 bg-[#12161d] relative cursor-ew-resize"
            >
              {(() => {
                const firstIdx = Math.max(
                  0,
                  Math.floor(visibleMinPx / (tickStepSeconds * pixelsPerSecond))
                );
                const lastIdx = Math.min(
                  Math.floor(totalSeconds / tickStepSeconds),
                  Math.ceil(visibleMaxPx / (tickStepSeconds * pixelsPerSecond))
                );
                const ticks: React.ReactNode[] = [];
                for (let idx = firstIdx; idx <= lastIdx; idx++) {
                  const sec = idx * tickStepSeconds;
                  const left = sec * pixelsPerSecond;
                  ticks.push(
                    <div
                      key={sec}
                      style={{ left: `${left}px` }}
                      className="absolute top-0 bottom-0 border-l border-zinc-800 pl-1 text-[10px] font-mono text-zinc-500 flex items-end pb-0.5 pointer-events-none whitespace-nowrap"
                    >
                      {formatRulerLabel(sec)}
                    </div>
                  );
                }
                return ticks;
              })()}

              {markers.map((m) => {
                const mx = ticksToPixels(m.ticks, pixelsPerSecond);
                return renamingMarkerId === m.id ? (
                  <input
                    key={m.id}
                    type="text"
                    autoFocus
                    value={renameMarkerDraft}
                    style={{ left: `${mx}px` }}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameMarkerDraft(e.target.value)}
                    onBlur={() => {
                      if (renameMarkerDraft.trim()) {
                        renameMarker(m.id, renameMarkerDraft.trim());
                      }
                      setRenamingMarkerId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        if (renameMarkerDraft.trim()) {
                          renameMarker(m.id, renameMarkerDraft.trim());
                        }
                        setRenamingMarkerId(null);
                      } else if (e.key === "Escape") {
                        setRenamingMarkerId(null);
                      }
                    }}
                    className="absolute top-0.5 -ml-2 z-40 w-24 px-1 py-0 text-[10px] bg-zinc-950 border border-[#28B8DD] rounded text-zinc-100 outline-none"
                  />
                ) : (
                  <button
                    key={m.id}
                    type="button"
                    style={{ left: `${mx}px` }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setPlayheadTicks(m.ticks);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setRenamingMarkerId(m.id);
                      setRenameMarkerDraft(m.label);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      removeMarker(m.id);
                    }}
                    title={`${m.label} (${formatTimecode(m.ticks, fps)}) — Double-click to rename, right-click to remove`}
                    className="absolute top-1 -ml-1.5 w-3 h-3 rotate-45 bg-amber-400 border border-amber-950 hover:scale-110 transition-transform cursor-pointer z-20"
                  />
                );
              })}

              {/* Playhead head diamond pinned inside sticky ruler (hidden outside lane viewport) */}
              {playheadInViewport && (
                <div
                  style={{ left: `${playheadX}px` }}
                  onPointerDown={startRulerScrub}
                  title="Drag to scrub playhead"
                  className="absolute top-0 bottom-0 w-3 -ml-[5.5px] flex flex-col items-center cursor-ew-resize z-30"
                >
                  <div className="w-2.5 h-2.5 bg-rose-500 rotate-45 -mt-0.5 pointer-events-none" />
                  <div className="w-px flex-1 bg-rose-500 pointer-events-none" />
                </div>
              )}
            </div>
          </div>

          {/* Unified Virtualized Track Rows: Left Sticky Track Header + Right Virtualized Track Lane */}
          <div>
            {topSpacerHeight > 0 && (
              <div style={{ height: `${topSpacerHeight}px` }} aria-hidden="true" />
            )}
            {visibleTracks.map((track) => {
              const selected = track.id === selectedTrackId;
              const trackClips = clips.filter((c) => {
                if (c.trackId !== track.id) return false;
                const left = ticksToPixels(c.startTicks, pixelsPerSecond);
                const right =
                  left + ticksToPixels(c.durationTicks, pixelsPerSecond);
                return right >= visibleMinPx && left <= visibleMaxPx;
              });

              const isDropTarget = dragOverTrackId === track.id;

              return (
                <div
                  key={track.id}
                  data-track-row={track.id}
                  className="h-12 flex border-b border-zinc-800/50"
                >
                  {/* Left Track Header (sticky left-0 inside same row -> impossible to desync vertically) */}
                  <div
                    data-track-header={track.id}
                    onClick={() => selectTrack(track.id)}
                    onContextMenu={(e) => openTrackHeaderContextMenu(e, track)}
                    className={`w-40 shrink-0 sticky left-0 z-20 border-r border-zinc-800/90 px-2 flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                      selected
                        ? "bg-[#1c222d]"
                        : "bg-[#12161c] hover:bg-[#161b23]"
                    }`}
                  >
                    <div className="flex items-center gap-1 min-w-0">
                      <span
                        className={`text-xs font-mono font-semibold ${
                          track.kind === "video"
                            ? "text-sky-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {track.name}
                      </span>
                      {track.id === mainTrackId && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCoverEditor();
                          }}
                          title="Edit timeline cover frame (synced with Export)"
                          aria-label="Edit Cover"
                          className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[9px] text-zinc-400 hover:text-[#28B8DD] cursor-pointer"
                        >
                          <ImageIcon className="w-2.5 h-2.5" />
                          <span>Cover</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrackMute(track.id);
                        }}
                        title={track.muted ? "Unmute track" : "Mute track"}
                        className={`p-1 rounded cursor-pointer ${
                          track.muted
                            ? "bg-red-500/20 text-red-300"
                            : "text-zinc-500 hover:text-zinc-200"
                        }`}
                      >
                        {track.muted ? (
                          <VolumeX className="w-3 h-3" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrackSolo(track.id);
                        }}
                        title={track.solo ? "Disable solo" : "Solo track"}
                        className={`px-1 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                          track.solo
                            ? "bg-amber-500/25 text-amber-300"
                            : "text-zinc-500 hover:text-zinc-200"
                        }`}
                      >
                        S
                      </button>

                      {track.kind === "video" && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleTrackVisible(track.id);
                          }}
                          title={track.visible ? "Hide track" : "Show track"}
                          className={`p-1 rounded cursor-pointer ${
                            !track.visible
                              ? "bg-zinc-800 text-zinc-400"
                              : "text-zinc-500 hover:text-zinc-200"
                          }`}
                        >
                          {track.visible ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <EyeOff className="w-3 h-3" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrackLock(track.id);
                        }}
                        title={track.locked ? "Unlock track" : "Lock track"}
                        className={`p-1 rounded cursor-pointer ${
                          track.locked
                            ? "bg-amber-500/20 text-amber-300"
                            : "text-zinc-500 hover:text-zinc-200"
                        }`}
                      >
                        {track.locked ? (
                          <Lock className="w-3 h-3" />
                        ) : (
                          <Unlock className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Right Track Lane */}
                  <div
                    data-track-id={track.id}
                    style={{ width: `${timelineWidthPx}px` }}
                    onPointerDown={(e) => {
                      if (e.button !== 0 || e.target !== e.currentTarget) return;
                      clearClipSelection();
                      setPlayheadTicks(clientXToTicks(e.clientX));
                    }}
                    onPointerMove={handleLanePointerMove}
                    onPointerLeave={handleLanePointerLeave}
                    onContextMenu={openEmptyLaneContextMenu}
                    onDragOver={(e) => {
                      if (
                        e.dataTransfer.types.includes("application/x-vyro-asset")
                      ) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "copy";
                        setDragOverTrackId(track.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverTrackId === track.id) {
                        setDragOverTrackId(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverTrackId(null);
                      const assetId = e.dataTransfer.getData(
                        "application/x-vyro-asset"
                      );
                      if (!assetId) return;
                      const dropTicks = clientXToTicks(e.clientX);
                      placeAssetOnTimeline(assetId, {
                        trackId: track.id,
                        startTicks: dropTicks,
                      });
                    }}
                    className={`h-12 shrink-0 relative transition-colors ${
                      isDropTarget
                        ? "bg-sky-500/15"
                        : track.locked
                        ? "bg-zinc-900/60"
                        : selected
                        ? "bg-zinc-900/35"
                        : "bg-transparent"
                    }`}
                  >
                    {track.id === mainTrackId &&
                      !clips.some((c) => c.trackId === track.id) && (
                        <div className="pointer-events-none absolute inset-y-1.5 left-2 right-2 max-w-[420px] rounded border border-dashed border-zinc-700/80 bg-zinc-900/35 flex items-center justify-center px-3 text-[10px] text-zinc-500">
                          Drop video or image here to start Main Track
                        </div>
                      )}
                    {trackClips.map((clip) => {
                      const left = ticksToPixels(
                        clip.startTicks,
                        pixelsPerSecond
                      );
                      const width = Math.max(
                        18,
                        ticksToPixels(clip.durationTicks, pixelsPerSecond)
                      );
                      const isClipSelected = selectedClipIds.includes(clip.id);
                      const thumbUrl = resolveAssetUrl(clip.thumbnailPath);
                      const isAudio = clip.mediaType === "audio";
                      const durationSec = clip.durationTicks / TICKS_PER_SECOND;
                      const isLocked = isClipEffectivelyLocked(clip, tracks);
                      const isDisabled = clip.enabled === false;
                      const isTrackHidden =
                        track.kind === "video" && !track.visible;

                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${left}px`, width: `${width}px` }}
                          onPointerDown={(e) => startClipDrag(e, clip)}
                          onClick={(e) => e.stopPropagation()}
                          onContextMenu={(e) => openClipContextMenu(e, clip)}
                          data-track-hidden={isTrackHidden ? "true" : "false"}
                          className={`group absolute top-1 bottom-1 rounded overflow-hidden select-none border ${
                            isLocked ? "cursor-not-allowed" : "cursor-grab active:cursor-grabbing"
                          } ${
                            isAudio
                              ? "bg-emerald-950/75 border-emerald-700/70"
                              : isTrackHidden
                              ? "bg-zinc-950/40 border-sky-900/40"
                              : thumbUrl
                              ? "bg-zinc-900 border-sky-700/70"
                              : "bg-sky-950/75 border-sky-700/70"
                          } ${isDisabled ? "opacity-45 grayscale" : ""} ${
                            isClipSelected
                              ? "ring-2 ring-[#28B8DD] border-[#28B8DD] z-10"
                              : ""
                          }`}
                        >
                          {!isAudio && thumbUrl && (
                            <div
                              style={{
                                backgroundImage: `url("${thumbUrl}")`,
                                backgroundRepeat: "repeat-x",
                                backgroundSize: "auto 100%",
                              }}
                              className={`absolute inset-0 pointer-events-none ${
                                isTrackHidden ? "opacity-35" : "opacity-100"
                              }`}
                            />
                          )}

                          {isAudio && width >= 10 && <AudioWaveformSvg clip={clip} />}

                          {/* Editor-only diagonal hatch overlay for locked clips */}
                          {isLocked && (
                            <div
                              style={{
                                backgroundImage:
                                  "repeating-linear-gradient(135deg, rgba(251,191,36,0.16) 0px, rgba(251,191,36,0.16) 4px, transparent 4px, transparent 10px)",
                              }}
                              className="absolute inset-0 pointer-events-none z-10"
                            />
                          )}

                          <div
                            className={`relative z-10 px-2 pt-0.5 flex items-center justify-between gap-1 text-[10px] leading-tight pointer-events-none ${
                              isTrackHidden ? "opacity-35" : ""
                            }`}
                          >
                            <span className="font-medium text-zinc-100 truncate drop-shadow flex items-center gap-1">
                              {isLocked && (
                                <Lock className="w-2.5 h-2.5 text-amber-300 shrink-0" />
                              )}
                              {clip.linkGroupId && (
                                <Link2 className="w-2.5 h-2.5 text-[#28B8DD] shrink-0" />
                              )}
                              {clip.muted && (
                                <VolumeX className="w-2.5 h-2.5 text-red-300 shrink-0" />
                              )}
                              {clip.name}
                            </span>
                            {width > 64 && (
                              <span className="font-mono text-[9px] text-zinc-200/90 shrink-0 bg-black/50 px-1 rounded">
                                {formatDurationShort(durationSec)}
                              </span>
                            )}
                          </div>

                          {clip.isVfr && width > 48 && (
                            <span className="absolute bottom-0.5 left-1.5 z-10 px-1 rounded bg-amber-500/80 text-[8px] font-mono font-bold text-zinc-950 pointer-events-none">
                              VFR
                            </span>
                          )}

                          <div
                            onPointerDown={(e) =>
                              startClipTrim(e, clip, "start")
                            }
                            title="Drag to trim clip start"
                            className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 z-10"
                          />

                          <div
                            onPointerDown={(e) => startClipTrim(e, clip, "end")}
                            title="Drag to trim clip end"
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 z-10"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {bottomSpacerHeight > 0 && (
              <div style={{ height: `${bottomSpacerHeight}px` }} aria-hidden="true" />
            )}
          </div>

          {/* Magnetic snap guide line across track lanes (clipped to lane viewport) */}
          {snapGuideInViewport && snapGuideX !== null && (
            <div
              style={{ left: `${TRACK_HEADER_WIDTH_PX + snapGuideX}px` }}
              className="pointer-events-none absolute top-7 bottom-0 w-px bg-amber-400/90 z-15"
            />
          )}

          {/* Preview Axis hover guide (clipped to lane viewport, separate from red playhead) */}
          {hoverPreviewInViewport && hoverPreviewX !== null && (
            <div
              style={{ left: `${TRACK_HEADER_WIDTH_PX + hoverPreviewX}px` }}
              className="pointer-events-none absolute top-7 bottom-0 w-px border-l border-dashed border-[#28B8DD]/85 z-15"
            />
          )}

          {/* Vertical playhead line across track lanes (clipped to lane viewport so it never overlaps sticky headers) */}
          {playheadInViewport && (
            <div
              style={{ left: `${TRACK_HEADER_WIDTH_PX + playheadX}px` }}
              onPointerDown={startRulerScrub}
              data-testid="playhead-drag-line"
              title="Drag to scrub playhead"
              className="absolute top-7 bottom-0 w-3 -ml-[5.5px] flex justify-center cursor-ew-resize z-15"
            >
              <div className="w-px h-full bg-rose-500 pointer-events-none" />
            </div>
          )}
        </div>
      </div>

      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          entries={ctxMenu.entries}
          onClose={() => setCtxMenu(null)}
        />
      )}

      {confirmDeleteTl && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteTl(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-lg bg-[#12161d] border border-red-800/70 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-red-300 text-sm font-semibold">
              <AlertTriangle className="w-4 h-4" />
              Delete Timeline?
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Delete{" "}
              <span className="font-semibold text-zinc-100">
                "{confirmDeleteTl.name}"
              </span>{" "}
              and its track arrangement? Project media files in the Media Library
              will not be deleted.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteTl(null)}
                className="px-3 py-1.5 rounded text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteTimeline(confirmDeleteTl.id);
                  setConfirmDeleteTl(null);
                }}
                className="px-3 py-1.5 rounded text-xs bg-red-600 hover:bg-red-500 text-white font-medium cursor-pointer"
              >
                Delete Timeline
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
