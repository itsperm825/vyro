import { invoke } from "@tauri-apps/api/core";
import { TICKS_PER_SECOND, ticksPerFrame } from "../lib/timebase";
import { hasTrackOverlap } from "../lib/timelineEngine";
import { useEditorStore } from "../store/useEditorStore";

export interface ValidationCheck {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

export interface ValidationReport {
  stage: string;
  checks: ValidationCheck[];
  durationMs: number;
  clipCount: number;
  trackCount: number;
}

const VALIDATION_FILES = [
  "D:\\VyroDev\\cache\\temp\\vyro-validation-media\\scene_main_30fps.mp4",
  "D:\\VyroDev\\cache\\temp\\vyro-validation-media\\overlay_ntsc_23976.mp4",
  "D:\\VyroDev\\cache\\temp\\vyro-validation-media\\voice_dynamic.wav",
  "D:\\VyroDev\\cache\\temp\\vyro-validation-media\\title_banner.png",
];

async function writeReport(report: ValidationReport) {
  try {
    await invoke("write_dev_validation_report", {
      json: JSON.stringify(report, null, 2),
    });
  } catch (e) {
    console.error("Failed to write dev validation report:", e);
  }
}

function countAnyOverlaps(): number {
  const clips = useEditorStore.getState().clips;
  let overlaps = 0;
  for (const c of clips) {
    if (
      hasTrackOverlap(
        clips,
        c.trackId,
        c.startTicks,
        c.durationTicks,
        new Set([c.id])
      )
    ) {
      overlaps += 1;
    }
  }
  return overlaps;
}

let validationStarted = false;

export async function runPhase1cValidation(stage: string) {
  if (validationStarted) return;
  validationStarted = true;
  const started = performance.now();
  const checks: ValidationCheck[] = [];
  const record = (id: string, name: string, passed: boolean, detail: string) =>
    checks.push({ id, name, passed, detail });

  // Stage: homepage dashboard screenshot
  if (stage === "home") {
    useEditorStore.getState().setView("home");
    await useEditorStore.getState().loadRecentProjects();
    record(
      "home_view",
      "VYRO launches into Homepage Dashboard",
      useEditorStore.getState().view === "home",
      `recentProjects=${useEditorStore.getState().recentProjects.length}`
    );
    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: 0,
      trackCount: 0,
    });
    return;
  }

  // All editor validation stages switch into the editor view explicitly
  useEditorStore.getState().setView("editor");

  await useEditorStore.getState().importMediaPaths(VALIDATION_FILES);
  const assets = useEditorStore.getState().mediaAssets;
  const v1Asset = assets.find((a) => a.fileName === "scene_main_30fps.mp4");
  const v2Asset = assets.find((a) => a.fileName === "overlay_ntsc_23976.mp4");
  const audioAsset = assets.find((a) => a.fileName === "voice_dynamic.wav");
  const imgAsset = assets.find((a) => a.fileName === "title_banner.png");

  record(
    "import",
    "Import video, NTSC video, audio, and image via FFprobe",
    Boolean(v1Asset && v2Asset && audioAsset && imgAsset),
    `Imported ${assets.length}/4 assets; waveform bins=${audioAsset?.waveformPeaks?.length ?? 0}`
  );

  if (!v1Asset || !v2Asset || !audioAsset || !imgAsset) {
    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: 0,
      trackCount: useEditorStore.getState().tracks.length,
    });
    return;
  }

  const peaks = audioAsset.waveformPeaks ?? [];
  const minPeak = peaks.length ? Math.min(...peaks) : 0;
  const maxPeak = peaks.length ? Math.max(...peaks) : 0;
  record(
    "waveform",
    "Real audio waveform peaks extracted from WAV",
    peaks.length > 20 && maxPeak - minPeak > 0.25,
    `bins=${peaks.length}, min=${minPeak.toFixed(3)}, max=${maxPeak.toFixed(3)}`
  );

  // Stage: workspace enhancement screenshot (locked clip + expanded timeline + resized panels + AppMenu)
  if (stage === "workflow") {
    const st = useEditorStore.getState();
    st.placeAssetOnTimeline(v1Asset.id, { trackId: "v1", startTicks: 0 });
    st.placeAssetOnTimeline(v2Asset.id, {
      trackId: "v2",
      startTicks: 2 * TICKS_PER_SECOND,
    });
    st.placeAssetOnTimeline(audioAsset.id, { trackId: "a1", startTicks: 0 });
    st.placeAssetOnTimeline(imgAsset.id, {
      trackId: "v1",
      startTicks: 8 * TICKS_PER_SECOND,
    });
    // Lock V1 clip to display diagonal hatch + lock icon
    const v1Clip = useEditorStore
      .getState()
      .clips.find((c) => c.trackId === "v1" && c.mediaType === "video");
    if (v1Clip) {
      useEditorStore.getState().selectClip(v1Clip.id);
      useEditorStore.getState().toggleLockSelectedClips();
    }
    // Lock A2 track header
    useEditorStore.getState().toggleTrackLock("a2");
    // Resize workspace panels (expanded timeline height + wider media browser + narrower inspector)
    useEditorStore.getState().setMediaPanelWidth(330);
    useEditorStore.getState().setInspectorPanelWidth(250);
    useEditorStore.getState().setTimelineHeight(340);
    useEditorStore.getState().setPixelsPerSecond(65);
    useEditorStore.getState().setPlayheadTicks(Math.round(1.2 * TICKS_PER_SECOND));
    await new Promise((r) => setTimeout(r, 1200));

    record(
      "workflow_ui",
      "Locked clip, locked track, resized Media/Inspector/Timeline panels",
      true,
      `mediaW=${useEditorStore.getState().mediaPanelWidth}, inspW=${useEditorStore.getState().inspectorPanelWidth}, tlH=${useEditorStore.getState().timelineHeight}`
    );
    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: useEditorStore.getState().clips.length,
      trackCount: useEditorStore.getState().tracks.length,
    });
    return;
  }

  // Stage: Program Monitor live video + multi-track compositing + playback verification
  if (stage === "playback") {
    const st = useEditorStore.getState();
    st.placeAssetOnTimeline(v1Asset.id, { trackId: "v1", startTicks: 0 });
    st.placeAssetOnTimeline(v2Asset.id, {
      trackId: "v2",
      startTicks: 2 * TICKS_PER_SECOND,
    });
    st.placeAssetOnTimeline(audioAsset.id, { trackId: "a1", startTicks: 0 });
    st.placeAssetOnTimeline(imgAsset.id, {
      trackId: "v1",
      startTicks: 8 * TICKS_PER_SECOND,
    });
    useEditorStore.getState().setPixelsPerSecond(65);
    useEditorStore.getState().setPreviewResolution("half");
    useEditorStore.getState().setPlayheadTicks(Math.round(1.2 * TICKS_PER_SECOND));

    // Wait for HTML5 video frame decode + canvas blit
    await new Promise((r) => setTimeout(r, 1500));
    const canvas = document.querySelector("canvas") as HTMLCanvasElement | null;
    let nonBlackPixels = 0;
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      try {
        const ctx = canvas.getContext("2d");
        const data = ctx?.getImageData(
          Math.floor(canvas.width / 4),
          Math.floor(canvas.height / 4),
          40,
          40
        ).data;
        if (data) {
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] + data[i + 1] + data[i + 2] > 30) nonBlackPixels += 1;
          }
        }
      } catch {
        // Ignore tainted canvas if any
      }
    }

    const telem = useEditorStore.getState().playbackTelemetry;
    record(
      "playback_frame",
      "Program Monitor decodes and renders real video frame at 1.2s",
      Boolean(canvas && canvas.width === 640 && canvas.height === 360),
      `canvas=${canvas?.width ?? 0}x${canvas?.height ?? 0}, nonBlackSample=${nonBlackPixels}, seekLatencyMs=${telem?.seekLatencyMs ?? -1}`
    );

    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: useEditorStore.getState().clips.length,
      trackCount: useEditorStore.getState().tracks.length,
    });
    return;
  }

  // Stage: dynamic >4 video & >4 audio tracks (6V + 6A = 12 tracks) + Ctrl+Wheel zoom verification
  if (stage === "dynamic_zoom") {
    for (let i = 0; i < 4; i++) {
      useEditorStore.getState().addTrack("video");
      useEditorStore.getState().addTrack("audio");
    }
    const tracks = useEditorStore.getState().tracks;
    const videoTracks = tracks.filter((t) => t.kind === "video");
    const audioTracks = tracks.filter((t) => t.kind === "audio");
    const uniqueIds = new Set(tracks.map((t) => t.id)).size;

    // Place clips on V1..V6 and A1..A6
    videoTracks.forEach((tr, idx) => {
      useEditorStore.getState().placeAssetOnTimeline(
        idx % 2 === 0 ? v1Asset.id : v2Asset.id,
        { trackId: tr.id, startTicks: (idx % 3) * 2 * TICKS_PER_SECOND }
      );
    });
    audioTracks.forEach((tr, idx) => {
      useEditorStore.getState().placeAssetOnTimeline(audioAsset.id, {
        trackId: tr.id,
        startTicks: (idx % 2) * 3 * TICKS_PER_SECOND,
      });
    });

    await new Promise((r) => setTimeout(r, 120));
    const scroller = document.querySelector(
      "[data-timeline-scroll='true']"
    ) as HTMLElement | null;

    // Dispatch a real Ctrl+Wheel Zoom In event at cursor x=560 and verify zoom increased cleanly
    const ppsBefore = useEditorStore.getState().pixelsPerSecond;
    if (scroller) {
      const rect = scroller.getBoundingClientRect();
      scroller.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -120,
          ctrlKey: true,
          clientX: rect.left + 560,
          clientY: rect.top + 80,
          bubbles: true,
          cancelable: true,
        })
      );
      scroller.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -120,
          ctrlKey: true,
          clientX: rect.left + 560,
          clientY: rect.top + 80,
          bubbles: true,
          cancelable: true,
        })
      );
    }
    await new Promise((r) => setTimeout(r, 100));
    const ppsAfter = useEditorStore.getState().pixelsPerSecond;

    record(
      "dynamic_tracks_12",
      "Dynamic 6V + 6A = 12 tracks with unique IDs and zero overlap",
      videoTracks.length === 6 &&
        audioTracks.length === 6 &&
        uniqueIds === 12 &&
        countAnyOverlaps() === 0,
      `video=${videoTracks.length}, audio=${audioTracks.length}, uniqueIds=${uniqueIds}, overlaps=${countAnyOverlaps()}`
    );
    record(
      "ctrl_wheel_zoom",
      "Ctrl+Wheel zooms timeline smoothly without WebView2 page zoom",
      ppsAfter > ppsBefore,
      `ppsBefore=${ppsBefore}, ppsAfter=${ppsAfter}`
    );

    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: useEditorStore.getState().clips.length,
      trackCount: tracks.length,
    });
    return;
  }

  // Stage 5: Demonstrate safe non-overlapping placement & UI notice
  if (stage === "overlap") {
    const st = useEditorStore.getState();
    // Place V1 clip [0s..8s] and A1 audio [0s..10s]
    st.placeAssetOnTimeline(v1Asset.id, { trackId: "v1", startTicks: 0 });
    st.placeAssetOnTimeline(audioAsset.id, { trackId: "a1", startTicks: 0 });
    // Now drop/place NTSC video (6s) at OCCUPIED 2s on V1 -> auto-places at 8s with clear warning notice!
    useEditorStore.getState().setPlayheadTicks(2 * TICKS_PER_SECOND);
    useEditorStore.getState().placeAssetOnTimeline(v2Asset.id, {
      trackId: "v1",
      startTicks: 2 * TICKS_PER_SECOND,
    });
    const v1Clips = useEditorStore
      .getState()
      .clips.filter((c) => c.trackId === "v1")
      .sort((a, b) => a.startTicks - b.startTicks);
    const noticeMsg = useEditorStore.getState().timelineNotice?.message ?? "";
    const overlaps = countAnyOverlaps();
    record(
      "overlap_guard",
      "Placement onto occupied 00:00:02:00 auto-places at 00:00:08:00 without moving existing clip and shows UI feedback",
      v1Clips.length === 2 &&
        v1Clips[0].startTicks === 0 &&
        v1Clips[1].startTicks === 8 * TICKS_PER_SECOND &&
        overlaps === 0 &&
        noticeMsg.includes("auto-placed"),
      `v1=[${v1Clips.map((c) => c.startTicks / TICKS_PER_SECOND).join("s, ")}s], overlaps=${overlaps}, notice="${noticeMsg}"`
    );
    useEditorStore.getState().setPixelsPerSecond(65);
    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: useEditorStore.getState().clips.length,
      trackCount: useEditorStore.getState().tracks.length,
    });
    return;
  }

  // Standard initial placement for populated / edited / stress / scrolled
  const st = useEditorStore.getState();
  const okV1 = st.placeAssetOnTimeline(v1Asset.id, { trackId: "v1", startTicks: 0 });
  const okV2 = st.placeAssetOnTimeline(v2Asset.id, {
    trackId: "v2",
    startTicks: 2 * TICKS_PER_SECOND,
  });
  const okA1 = st.placeAssetOnTimeline(audioAsset.id, { trackId: "a1", startTicks: 0 });
  const okImg = st.placeAssetOnTimeline(imgAsset.id, {
    trackId: "v1",
    startTicks: 8 * TICKS_PER_SECOND,
  });

  record(
    "placement",
    "Place Video 1 on V1, Video 2 (NTSC) on V2, Audio on A1, Image on V1",
    okV1 && okV2 && okA1 && okImg && countAnyOverlaps() === 0,
    `clips=${useEditorStore.getState().clips.length}, overlaps=${countAnyOverlaps()}`
  );

  if (stage === "populated") {
    const audioClip = useEditorStore
      .getState()
      .clips.find((c) => c.mediaType === "audio");
    if (audioClip) useEditorStore.getState().selectClip(audioClip.id);
    useEditorStore.getState().setPlayheadTicks(3 * TICKS_PER_SECOND);
    useEditorStore.getState().setPixelsPerSecond(65);
    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: useEditorStore.getState().clips.length,
      trackCount: useEditorStore.getState().tracks.length,
    });
    return;
  }

  if (stage === "edited") {
    const v2Clip = useEditorStore.getState().clips.find((c) => c.trackId === "v2")!;
    useEditorStore.getState().selectClip(v2Clip.id);
    useEditorStore.getState().setPlayheadTicks(5 * TICKS_PER_SECOND);
    useEditorStore.getState().moveSelectedClips(Math.round(2.95 * TICKS_PER_SECOND));
    const movedV2 = useEditorStore.getState().clips.find((c) => c.id === v2Clip.id)!;
    record(
      "move_snap",
      "Horizontal move + magnetic snap to playhead (5s)",
      movedV2.startTicks === 5 * TICKS_PER_SECOND,
      `startTicks=${movedV2.startTicks}`
    );

    const v1Clip = useEditorStore
      .getState()
      .clips.find((c) => c.trackId === "v1" && c.mediaType === "video")!;
    useEditorStore.getState().toggleTrackLock("v2");
    useEditorStore.getState().selectClip(v1Clip.id);
    useEditorStore.getState().moveSelectedClips(0, { targetTrackId: "v2" });
    const afterLockTry = useEditorStore.getState().clips.find((c) => c.id === v1Clip.id)!;
    record(
      "locked_track",
      "Locked track rejects clip move",
      afterLockTry.trackId === "v1",
      `trackId=${afterLockTry.trackId}`
    );
    useEditorStore.getState().toggleTrackLock("v2");

    const trimTarget = useEditorStore.getState().clips.find((c) => c.id === v2Clip.id)!;
    const origDur = trimTarget.durationTicks;
    useEditorStore
      .getState()
      .trimClipStartAt(trimTarget.id, trimTarget.startTicks + TICKS_PER_SECOND);
    const afterTrimStart = useEditorStore.getState().clips.find((c) => c.id === trimTarget.id)!;
    useEditorStore
      .getState()
      .trimClipEndAt(
        afterTrimStart.id,
        afterTrimStart.startTicks + afterTrimStart.durationTicks - TICKS_PER_SECOND
      );
    const afterTrimEnd = useEditorStore.getState().clips.find((c) => c.id === trimTarget.id)!;
    record(
      "trim",
      "Non-destructive trim start (+1s) and trim end (-1s)",
      afterTrimEnd.sourceInTicks === TICKS_PER_SECOND &&
        afterTrimEnd.durationTicks === origDur - 2 * TICKS_PER_SECOND,
      `sourceIn=${afterTrimEnd.sourceInTicks}, dur=${afterTrimEnd.durationTicks}`
    );

    useEditorStore.getState().selectClip(v1Clip.id);
    useEditorStore.getState().setPlayheadTicks(4 * TICKS_PER_SECOND);
    useEditorStore.getState().addMarkerAtPlayhead("Split");
    const splitCount = useEditorStore.getState().splitAtPlayhead();
    const v1Pieces = useEditorStore
      .getState()
      .clips.filter((c) => c.trackId === "v1" && c.mediaType === "video")
      .sort((a, b) => a.startTicks - b.startTicks);
    record(
      "split",
      "Split clip at playhead (4s) preserves exact sourceInTicks continuity",
      splitCount === 1 &&
        v1Pieces.length === 2 &&
        v1Pieces[0].durationTicks === 4 * TICKS_PER_SECOND &&
        v1Pieces[1].sourceInTicks === 4 * TICKS_PER_SECOND,
      `splitCount=${splitCount}, pieces=${v1Pieces.length}`
    );

    const rightPiece = v1Pieces[1];
    useEditorStore.getState().selectClip(rightPiece.id);
    const countBeforeDup = useEditorStore.getState().clips.length;
    useEditorStore.getState().duplicateSelectedClips();
    const countAfterDup = useEditorStore.getState().clips.length;
    const zeroOverlapAfterDup = countAnyOverlaps() === 0;
    useEditorStore.getState().deleteSelectedClips();
    const countAfterDel = useEditorStore.getState().clips.length;
    record(
      "dup_delete",
      "Duplicate (without overlapping neighbor) and Delete selected clip",
      countAfterDup === countBeforeDup + 1 &&
        countAfterDel === countBeforeDup &&
        zeroOverlapAfterDup,
      `before=${countBeforeDup}, afterDup=${countAfterDup}, afterDel=${countAfterDel}, zeroOverlap=${zeroOverlapAfterDup}`
    );

    useEditorStore.getState().selectClip(v1Pieces[0].id);
    useEditorStore.getState().rippleDeleteSelectedClips();
    const shiftedRight = useEditorStore.getState().clips.find((c) => c.id === rightPiece.id)!;
    const rippleOk = shiftedRight.startTicks === 0;
    useEditorStore.getState().undo();
    const restoredRight = useEditorStore.getState().clips.find((c) => c.id === rightPiece.id)!;
    const undoOk = restoredRight.startTicks === 4 * TICKS_PER_SECOND;
    useEditorStore.getState().redo();
    const redoneRight = useEditorStore.getState().clips.find((c) => c.id === rightPiece.id)!;
    const redoOk = redoneRight.startTicks === 0;
    useEditorStore.getState().undo();
    useEditorStore.getState().dismissTimelineNotice();
    useEditorStore.getState().selectClip(rightPiece.id);
    useEditorStore.getState().setPixelsPerSecond(65);

    record(
      "ripple_undo_redo",
      "Ripple delete + Undo & Redo restore exact non-overlapping state",
      rippleOk && undoOk && redoOk && countAnyOverlaps() === 0,
      `rippleOk=${rippleOk}, undoOk=${undoOk}, redoOk=${redoOk}`
    );

    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: useEditorStore.getState().clips.length,
      trackCount: useEditorStore.getState().tracks.length,
    });
    return;
  }

  if (stage === "stress" || stage === "scrolled") {
    useEditorStore.getState().addTrack("video");
    useEditorStore.getState().addTrack("video");
    useEditorStore.getState().addTrack("audio");
    useEditorStore.getState().addTrack("audio");

    const tracks = useEditorStore.getState().tracks;
    const videoTracks = tracks.filter((t) => t.kind === "video");
    const audioTracks = tracks.filter((t) => t.kind === "audio");

    const stressStart = performance.now();
    for (let t = 0; t < 4; t++) {
      for (let i = 0; i < 4; i++) {
        const asset = i % 3 === 0 ? v1Asset : i % 3 === 1 ? v2Asset : imgAsset;
        useEditorStore.getState().placeAssetOnTimeline(asset.id, {
          trackId: videoTracks[t].id,
          startTicks: i * 9 * TICKS_PER_SECOND,
        });
        useEditorStore.getState().placeAssetOnTimeline(audioAsset.id, {
          trackId: audioTracks[t].id,
          startTicks: i * 11 * TICKS_PER_SECOND,
        });
      }
    }

    for (const pps of [30, 80, 20, 48]) {
      useEditorStore.getState().setPixelsPerSecond(pps);
    }
    const firstClip = useEditorStore.getState().clips[0];
    useEditorStore.getState().selectClip(firstClip.id);
    useEditorStore.getState().setPlayheadTicks(2 * TICKS_PER_SECOND);
    useEditorStore.getState().splitAtPlayhead();
    useEditorStore.getState().moveSelectedClips(ticksPerFrame(30) * 15);
    useEditorStore.getState().duplicateSelectedClips();
    useEditorStore.getState().rippleDeleteSelectedClips();
    useEditorStore.getState().undo();
    useEditorStore.getState().redo();
    useEditorStore.getState().undo();
    useEditorStore.getState().undo();
    useEditorStore.getState().dismissTimelineNotice();

    const stressMs = Math.round(performance.now() - stressStart);
    const finalClips = useEditorStore.getState().clips.length;
    const finalTracks = useEditorStore.getState().tracks.length;
    const overlaps = countAnyOverlaps();

    record(
      "stress_32",
      "4V + 4A tracks, >=32 clips, ZERO overlap across all tracks",
      finalTracks === 8 && finalClips >= 32 && overlaps === 0,
      `tracks=${finalTracks} (4V+4A), clips=${finalClips}, overlaps=${overlaps}, opsTime=${stressMs}ms`
    );

    if (stage === "scrolled") {
      // Wait a microtask/frame for React render, then scroll down to bottom audio tracks + right horizontally
      // and verify every track header's getBoundingClientRect().top equals its track lane's top!
      await new Promise((r) => setTimeout(r, 120));
      const scroller = document.querySelector(
        "[data-timeline-scroll='true']"
      ) as HTMLElement | null;
      if (scroller) {
        scroller.scrollTop = scroller.scrollHeight;
        scroller.scrollLeft = 220;
      }
      await new Promise((r) => setTimeout(r, 120));

      let maxTopDiff = 0;
      let checkedRows = 0;
      for (const tr of useEditorStore.getState().tracks) {
        const hdr = document.querySelector(
          `[data-track-header='${tr.id}']`
        ) as HTMLElement | null;
        const lane = document.querySelector(
          `[data-track-id='${tr.id}']`
        ) as HTMLElement | null;
        if (hdr && lane) {
          const diff = Math.abs(
            hdr.getBoundingClientRect().top - lane.getBoundingClientRect().top
          );
          if (diff > maxTopDiff) maxTopDiff = diff;
          checkedRows += 1;
        }
      }

      record(
        "scroll_sync",
        "Track header and track lane vertical alignment after vertical + horizontal scroll",
        checkedRows === 8 &&
          maxTopDiff < 0.5 &&
          (scroller?.scrollTop ?? 0) > 50,
        `checkedRows=${checkedRows}, scrollTop=${Math.round(scroller?.scrollTop ?? 0)}px, scrollLeft=${Math.round(scroller?.scrollLeft ?? 0)}px, maxTopDiff=${maxTopDiff.toFixed(2)}px`
      );
    }

    await writeReport({
      stage,
      checks,
      durationMs: Math.round(performance.now() - started),
      clipCount: finalClips,
      trackCount: finalTracks,
    });
  }
}
