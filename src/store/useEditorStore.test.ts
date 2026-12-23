import { beforeEach, describe, expect, it, vi } from "vitest";
import * as tauriBridge from "../lib/tauri";
import { TICKS_PER_SECOND } from "../lib/timebase";
import type { MediaAsset } from "../types/editor";
import { useEditorStore } from "./useEditorStore";

const SAMPLE_VIDEO: MediaAsset = {
  id: "vid1",
  fileName: "intro_clip.mp4",
  filePath: "D:\\Videos\\intro_clip.mp4",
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
  thumbnailPath: "D:\\VyroDev\\media\\cache\\thumbnails\\vid1.jpg",
  thumbnailCached: false,
  waveformPeaks: [0.2, 0.7, 0.4],
  isVfr: false,
};

const SAMPLE_AUDIO: MediaAsset = {
  ...SAMPLE_VIDEO,
  id: "aud1",
  fileName: "bgm.wav",
  filePath: "D:\\Audio\\bgm.wav",
  mediaType: "audio",
  hasVideo: false,
  width: null,
  height: null,
};

describe("useEditorStore", () => {
  beforeEach(() => {
    useEditorStore.setState({
      projectName: "Untitled Project",
      aspectRatio: "16:9",
      fps: 30,
      playheadTicks: 0,
      pixelsPerSecond: 40,
      showLeftPanel: true,
      showInspector: true,
      showSafeAreas: false,
      mediaAssets: [],
      selectedMediaId: null,
      importErrors: [],
      mediaFilter: "all",
      mediaSearch: "",
      clips: [],
      selectedClipIds: [],
      markers: [],
      timelineNotice: null,
      historyPast: [],
      historyFuture: [],
    });
  });

  it("updates project name, aspect ratio, and fps", () => {
    const s = useEditorStore.getState();
    s.setProjectName("VYRO Demo");
    s.setAspectRatio("9:16");
    s.setFps(60);

    const next = useEditorStore.getState();
    expect(next.projectName).toBe("VYRO Demo");
    expect(next.aspectRatio).toBe("9:16");
    expect(next.fps).toBe(60);
  });

  it("steps playhead by exact integer ticks without drift at 24/30/60 FPS", () => {
    const s = useEditorStore.getState();
    s.stepPlayheadFrames(-5);
    expect(useEditorStore.getState().playheadTicks).toBe(0);

    s.stepPlayheadFrames(30);
    expect(useEditorStore.getState().playheadTicks).toBe(TICKS_PER_SECOND);

    s.setFps(24);
    s.setPlayheadTicks(0);
    for (let i = 0; i < 24; i++) {
      useEditorStore.getState().stepPlayheadFrames(1);
    }
    expect(useEditorStore.getState().playheadTicks).toBe(TICKS_PER_SECOND);
  });

  it("deduplicates imported media by path and supports non-destructive removal", () => {
    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO]);
    s.addImportedAssets([SAMPLE_VIDEO]); // duplicate path
    expect(useEditorStore.getState().mediaAssets.length).toBe(1);
    expect(useEditorStore.getState().selectedMediaId).toBe("vid1");

    useEditorStore.getState().removeMediaAsset("vid1");
    expect(useEditorStore.getState().mediaAssets.length).toBe(0);
    expect(useEditorStore.getState().selectedMediaId).toBeNull();
  });

  it("adds video/audio tracks and toggles track controls", () => {
    const beforeCount = useEditorStore.getState().tracks.length;
    useEditorStore.getState().addTrack("video");
    const tracks = useEditorStore.getState().tracks;
    expect(tracks.length).toBe(beforeCount + 1);

    const added = tracks[0];
    expect(added.kind).toBe("video");
    useEditorStore.getState().toggleTrackMute(added.id);
    useEditorStore.getState().toggleTrackLock(added.id);
    useEditorStore.getState().toggleTrackVisible(added.id);

    const updated = useEditorStore.getState().tracks[0];
    expect(updated.muted).toBe(true);
    expect(updated.locked).toBe(true);
    expect(updated.visible).toBe(false);
  });

  it("supports end-to-end multi-track editing workflow with undo and redo", () => {
    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO, SAMPLE_AUDIO]);

    // 1. Place video on V1, second video on V2, audio on A1
    expect(s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 0 })).toBe(true);
    expect(s.placeAssetOnTimeline("vid1", { trackId: "v2", startTicks: 2 * TICKS_PER_SECOND })).toBe(true);
    expect(s.placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 0 })).toBe(true);
    expect(useEditorStore.getState().clips.length).toBe(3);

    // 2. Split V1 clip at 4s
    const v1Clip = useEditorStore.getState().clips.find((c) => c.trackId === "v1")!;
    useEditorStore.getState().selectClip(v1Clip.id);
    useEditorStore.getState().setPlayheadTicks(4 * TICKS_PER_SECOND);
    expect(useEditorStore.getState().splitAtPlayhead()).toBe(1);
    expect(useEditorStore.getState().clips.length).toBe(4);

    // 3. Undo split -> back to 3 clips; Redo split -> 4 clips again
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().clips.length).toBe(3);
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().clips.length).toBe(4);

    // 4. Add marker & ripple delete selected clip -> undo restores it
    useEditorStore.getState().addMarkerAtPlayhead("Cut");
    expect(useEditorStore.getState().markers.length).toBe(1);
    useEditorStore.getState().rippleDeleteSelectedClips();
    expect(useEditorStore.getState().clips.length).toBe(3);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().clips.length).toBe(4);
  });

  it("auto-places onto nearest free slot with notice on overlap and supports undo/redo", () => {
    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO]);

    // First placement at 0s..10s on V1
    expect(s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 0 })).toBe(
      true
    );
    expect(useEditorStore.getState().timelineNotice).toBeNull();

    // Second placement requested at occupied 2s on V1 -> auto-placed at 10s with warning notice
    expect(
      useEditorStore
        .getState()
        .placeAssetOnTimeline("vid1", {
          trackId: "v1",
          startTicks: 2 * TICKS_PER_SECOND,
        })
    ).toBe(true);

    const afterSecond = useEditorStore.getState();
    expect(afterSecond.clips.length).toBe(2);
    expect(afterSecond.clips[0].startTicks).toBe(0);
    expect(afterSecond.clips[1].startTicks).toBe(10 * TICKS_PER_SECOND);
    expect(afterSecond.timelineNotice?.message).toContain("auto-placed");

    // Undo removes the auto-placed second clip; Redo restores it at 10s
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().clips.length).toBe(1);
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().clips.length).toBe(2);
    expect(useEditorStore.getState().clips[1].startTicks).toBe(
      10 * TICKS_PER_SECOND
    );
  });

  it("supports dynamically adding >4 video tracks and >4 audio tracks with unique stable IDs and clip placement", () => {
    useEditorStore.setState({
      tracks: [
        { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
        { id: "a2", name: "A2", kind: "audio", muted: false, solo: false, locked: false, visible: true },
      ],
    });
    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO, SAMPLE_AUDIO]);

    // Start with 2V + 2A; add 5 more video tracks (total 7V) and 5 more audio tracks (total 7A)
    for (let i = 0; i < 5; i++) {
      useEditorStore.getState().addTrack("video");
      useEditorStore.getState().addTrack("audio");
    }

    const tracks = useEditorStore.getState().tracks;
    const videoTracks = tracks.filter((t) => t.kind === "video");
    const audioTracks = tracks.filter((t) => t.kind === "audio");
    expect(videoTracks.length).toBe(7);
    expect(audioTracks.length).toBe(7);

    // Every track ID must be strictly unique even when created inside the same millisecond
    const uniqueIds = new Set(tracks.map((t) => t.id));
    expect(uniqueIds.size).toBe(tracks.length);

    // Place clips on the newly created top video track (V7) and bottom audio track (A7)
    const topV = videoTracks[0];
    const bottomA = audioTracks[audioTracks.length - 1];
    expect(topV.name).toBe("V7");
    expect(bottomA.name).toBe("A7");
    expect(
      useEditorStore
        .getState()
        .placeAssetOnTimeline("vid1", { trackId: topV.id, startTicks: 0 })
    ).toBe(true);
    expect(
      useEditorStore
        .getState()
        .placeAssetOnTimeline("aud1", { trackId: bottomA.id, startTicks: 0 })
    ).toBe(true);

    // Toggle states and verify persistence in store
    useEditorStore.getState().toggleTrackMute(bottomA.id);
    useEditorStore.getState().toggleTrackVisible(topV.id);
    const updatedTracks = useEditorStore.getState().tracks;
    expect(updatedTracks.find((t) => t.id === bottomA.id)?.muted).toBe(true);
    expect(updatedTracks.find((t) => t.id === topV.id)?.visible).toBe(false);
  });

  it("handles homepage project creation, automatic save on return home, active job guard, and save-failure recovery", async () => {
    useEditorStore.setState({
      view: "home",
      hasUnsavedChanges: false,
      unsavedModalOpen: false,
      saveFailureModalOpen: false,
      activeBackgroundJobs: 0,
    });
    const created = await useEditorStore.getState().createNewProject({
      name: "Dashboard Test",
      aspectRatio: "16:9",
      fps: 30,
    });
    expect(created).toBe(true);
    expect(useEditorStore.getState().view).toBe("editor");
    expect(useEditorStore.getState().projectName).toBe("Dashboard Test");
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(false);

    // Making an edit bumps revision and marks unsaved
    const revBefore = useEditorStore.getState().projectRevision;
    useEditorStore.getState().addTrack("video");
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(true);
    expect(useEditorStore.getState().projectRevision).toBe(revBefore + 1);

    // Active export/AI job blocks leaving the editor safely
    useEditorStore.getState().setActiveBackgroundJobs(1);
    expect(await useEditorStore.getState().requestReturnHome()).toBe(false);
    expect(useEditorStore.getState().view).toBe("editor");
    useEditorStore.getState().setActiveBackgroundJobs(0);

    // Returning home autosaves cleanly and goes straight to Homepage without a prompt
    expect(await useEditorStore.getState().requestReturnHome()).toBe(true);
    expect(useEditorStore.getState().view).toBe("home");
    expect(useEditorStore.getState().hasUnsavedChanges).toBe(false);
    expect(useEditorStore.getState().saveStatus).toBe("saved");

    // Simulate a save failure inside Tauri runtime -> keeps editor open and opens recovery modal
    useEditorStore.setState({
      view: "editor",
      hasUnsavedChanges: true,
      projectRevision: 5,
      lastSavedRevision: 4,
      currentProjectPath: "D:\\VyroDev\\media\\projects\\fail.vyro.json",
    });
    const runtimeSpy = vi
      .spyOn(tauriBridge, "isTauriRuntime")
      .mockReturnValue(true);
    const saveSpy = vi
      .spyOn(tauriBridge, "saveProjectFile")
      .mockRejectedValueOnce(new Error("Disk full"));

    expect(await useEditorStore.getState().requestReturnHome()).toBe(false);
    expect(useEditorStore.getState().view).toBe("editor");
    expect(useEditorStore.getState().saveStatus).toBe("failed");
    expect(useEditorStore.getState().saveFailureModalOpen).toBe(true);
    expect(useEditorStore.getState().lastSaveError).toContain("Disk full");

    // Retry succeeds -> saves and completes pending return to Homepage
    saveSpy.mockResolvedValueOnce({
      schemaVersion: 1,
      revision: 5,
      id: "proj_retry",
      name: "Dashboard Test",
      filePath: "D:\\VyroDev\\media\\projects\\fail.vyro.json",
      aspectRatio: "16:9",
      fps: 30,
      editingProfile: "performance",
      lowMemoryMode: true,
      playheadTicks: 0,
      pixelsPerSecond: 40,
      tracks: [],
      mediaAssets: [],
      clips: [],
      markers: [],
      thumbnailPath: null,
      createdAtMs: 1,
      updatedAtMs: 2,
    });
    const recentSpy = vi
      .spyOn(tauriBridge, "fetchRecentProjects")
      .mockResolvedValue([]);

    expect(await useEditorStore.getState().retrySaveAndContinue()).toBe(true);
    expect(useEditorStore.getState().view).toBe("home");
    expect(useEditorStore.getState().saveFailureModalOpen).toBe(false);
    expect(useEditorStore.getState().saveStatus).toBe("saved");

    runtimeSpy.mockRestore();
    saveSpy.mockRestore();
    recentSpy.mockRestore();
  });

  it("supports copy/cut/paste, clip lock toggle, detach audio, and layout resize without Undo/Redo pollution", () => {
    useEditorStore.setState({
      tracks: [
        { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
      ],
      clips: [],
      selectedClipIds: [],
      clipboardClips: [],
      historyPast: [],
      historyFuture: [],
      hasUnsavedChanges: false,
    });

    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO]);
    s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 0 });
    const v1ClipId = useEditorStore.getState().clips[0].id;

    // Copy & Paste at playhead (12s)
    useEditorStore.getState().selectClip(v1ClipId);
    expect(useEditorStore.getState().copySelectedClips()).toBe(1);
    useEditorStore.getState().setPlayheadTicks(12 * TICKS_PER_SECOND);
    expect(useEditorStore.getState().pasteClipsAtPlayhead()).toBe(1);
    expect(useEditorStore.getState().clips.length).toBe(2);

    // Lock pasted clip -> Cut rejects it; Unlock -> Cut succeeds
    useEditorStore.getState().toggleLockSelectedClips();
    expect(useEditorStore.getState().cutSelectedClips()).toBe(0);
    useEditorStore.getState().toggleLockSelectedClips();
    expect(useEditorStore.getState().cutSelectedClips()).toBe(1);
    expect(useEditorStore.getState().clips.length).toBe(1);

    // Detach audio from V1 video clip -> creates audio clip on A1 & mutes V1 clip
    useEditorStore.getState().selectClip(v1ClipId);
    expect(useEditorStore.getState().detachAudioFromSelectedClip()).toBe(true);
    const clipsAfterDetach = useEditorStore.getState().clips;
    expect(clipsAfterDetach.length).toBe(2);
    expect(clipsAfterDetach.find((c) => c.id === v1ClipId)?.muted).toBe(true);
    expect(clipsAfterDetach.some((c) => c.mediaType === "audio" && c.trackId === "a1")).toBe(true);

    // Resizing panels must NOT create Undo/Redo entries
    const pastLenBefore = useEditorStore.getState().historyPast.length;
    useEditorStore.getState().setMediaPanelWidth(360);
    useEditorStore.getState().setInspectorPanelWidth(320);
    useEditorStore.getState().setTimelineHeight(400);
    expect(useEditorStore.getState().mediaPanelWidth).toBe(360);
    expect(useEditorStore.getState().inspectorPanelWidth).toBe(320);
    expect(useEditorStore.getState().timelineHeight).toBe(400);
    expect(useEditorStore.getState().historyPast.length).toBe(pastLenBefore);

    // Reset layout restores defaults cleanly
    useEditorStore.getState().resetLayout();
    expect(useEditorStore.getState().mediaPanelWidth).toBe(420);
    expect(useEditorStore.getState().inspectorPanelWidth).toBe(288);
    expect(useEditorStore.getState().timelineHeight).toBe(280);
  });

  it("clamps media and inspector panel widths relative to available window width", async () => {
    const { clampMediaPanelWidth, clampInspectorPanelWidth } = await import(
      "./useEditorStore"
    );
    // At 1366px with Inspector 288px open, monitor reserves >=340px -> max Media = 738px
    expect(clampMediaPanelWidth(999, false, true, 288, 1366)).toBe(738);
    // Expanded secondary sidebar enforces 360px minimum; collapsed allows 240px
    expect(clampMediaPanelWidth(120, false, true, 288, 1366)).toBe(360);
    expect(clampMediaPanelWidth(120, true, true, 288, 1366)).toBe(240);
    // Inspector stays within [240, max] leaving >=340px for Program Monitor
    expect(clampInspectorPanelWidth(100, true, 420, 1366)).toBe(240);
    expect(clampInspectorPanelWidth(900, true, 600, 1280)).toBe(340);
  });

  it("switches Inspector to clip context on selection, returns to project on deselect/delete, and enforces clip volume with lock & undo/redo", () => {
    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_AUDIO]);
    s.placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 0 });
    const clipId = useEditorStore.getState().clips[0].id;

    // Selecting clip activates clip tab ("media"); clearing returns to "project"
    useEditorStore.getState().selectClip(clipId);
    expect(useEditorStore.getState().inspectorTab).toBe("media");
    useEditorStore.getState().clearClipSelection();
    expect(useEditorStore.getState().inspectorTab).toBe("project");

    // Re-select and adjust volume (clamped to [0, 1]), verify Undo/Redo
    useEditorStore.getState().selectClip(clipId);
    useEditorStore.getState().setSelectedClipsVolume(0.45);
    expect(useEditorStore.getState().clips[0].volume).toBe(0.45);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().clips[0].volume).toBeUndefined();
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().clips[0].volume).toBe(0.45);

    // Locked clip rejects volume edits
    useEditorStore.getState().toggleLockSelectedClips();
    useEditorStore.getState().setSelectedClipsVolume(0.9);
    expect(useEditorStore.getState().clips[0].volume).toBe(0.45);
    expect(useEditorStore.getState().timelineNotice?.kind).toBe("warning");

    // Unlock and delete -> automatically returns Inspector to project context
    useEditorStore.getState().toggleLockSelectedClips();
    useEditorStore.getState().deleteSelectedClips();
    expect(useEditorStore.getState().clips.length).toBe(0);
    expect(useEditorStore.getState().inspectorTab).toBe("project");
  });

  it("advances playhead smoothly with setPlayheadTicksLive without snapping back to 0 at 60Hz+ refresh rates", () => {
    useEditorStore.setState({ fps: 30, playheadTicks: 0 });
    // Simulate 16ms rAF ticks (~564,480 ticks < half of 30fps frame 1,176,000)
    const tickStep = Math.round((16 * TICKS_PER_SECOND) / 1000);
    for (let i = 1; i <= 10; i++) {
      useEditorStore.getState().setPlayheadTicksLive(i * tickStep);
    }
    expect(useEditorStore.getState().playheadTicks).toBe(10 * tickStep);
    expect(useEditorStore.getState().playheadTicks).toBeGreaterThan(0);

    // Pausing snaps cleanly to exact 30fps frame boundary
    useEditorStore.getState().setIsPlaying(false);
    expect(useEditorStore.getState().playheadTicks % (TICKS_PER_SECOND / 30)).toBe(0);
  });

  it("supports multi-timeline creation, independent state isolation, rename, duplicate, and confirmed delete", () => {
    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO, SAMPLE_AUDIO]);
    s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 0 });
    expect(useEditorStore.getState().clips.length).toBe(1);
    const tl1Id = useEditorStore.getState().activeTimelineId;

    // Create Timeline 02 -> empty independent workspace, shared Media Library
    const tl2Id = useEditorStore.getState().addTimeline();
    expect(useEditorStore.getState().timelines.length).toBe(2);
    expect(useEditorStore.getState().activeTimelineId).toBe(tl2Id);
    expect(useEditorStore.getState().clips.length).toBe(0);
    expect(useEditorStore.getState().mediaAssets.length).toBe(2);

    // Place different clip on Timeline 02 & rename it
    useEditorStore.getState().placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 0 });
    useEditorStore.getState().renameTimeline(tl2Id, "B-Roll Cut");
    expect(useEditorStore.getState().clips.length).toBe(1);
    expect(useEditorStore.getState().clips[0].mediaType).toBe("audio");

    // Switch back to Timeline 01 -> original video clip intact, no leak from Timeline 02
    useEditorStore.getState().switchTimeline(tl1Id);
    expect(useEditorStore.getState().clips.length).toBe(1);
    expect(useEditorStore.getState().clips[0].mediaType).toBe("video");

    // Duplicate Timeline 01 -> creates independent copy with fresh clip IDs
    const dupId = useEditorStore.getState().duplicateTimeline(tl1Id);
    expect(dupId).toBeTruthy();
    expect(useEditorStore.getState().timelines.length).toBe(3);
    expect(useEditorStore.getState().clips.length).toBe(1);

    // Delete duplicated timeline -> remaining 2 timelines intact
    expect(useEditorStore.getState().deleteTimeline(dupId!)).toBe(true);
    expect(useEditorStore.getState().timelines.length).toBe(2);
  });

  it("manages local asset favorites, brand assets, collections, custom categories, and honest license verification", () => {
    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_AUDIO]);

    // Toggle favorite
    s.toggleAssetFavorite("aud1");
    expect(useEditorStore.getState().assetRegistry.favorites).toContain("aud1");
    useEditorStore.getState().toggleAssetFavorite("aud1");
    expect(useEditorStore.getState().assetRegistry.favorites).not.toContain("aud1");

    // Honest license check: cannot mark verified without BOTH licenseName and source
    useEditorStore.getState().updateAssetMetadata("aud1", {
      licenseStatus: "verified",
      libraryKind: "music",
      category: "Vlog",
    });
    expect(
      useEditorStore.getState().assetRegistry.assetMeta["aud1"].licenseStatus
    ).toBe("unknown");

    // Providing both licenseName and source allows verified status
    useEditorStore.getState().updateAssetMetadata("aud1", {
      licenseStatus: "verified",
      licenseName: "CC-BY 4.0",
      source: "VYRO Sound Local Archive",
    });
    expect(
      useEditorStore.getState().assetRegistry.assetMeta["aud1"].licenseStatus
    ).toBe("verified");

    // Brand assets & collections & custom category
    useEditorStore.getState().addBrandAsset({
      kind: "color",
      name: "VYRO Blue",
      value: "#0ea5e9",
    });
    expect(useEditorStore.getState().assetRegistry.brandAssets.length).toBe(1);

    useEditorStore.getState().createAssetCollection("Favorites Pack");
    const colId = useEditorStore.getState().assetRegistry.collections[0].id;
    useEditorStore.getState().toggleAssetInCollection(colId, "aud1");
    expect(
      useEditorStore.getState().assetRegistry.collections[0].assetIds
    ).toContain("aud1");

    useEditorStore.getState().addCustomCategory("music", "Lo-Fi");
    expect(
      useEditorStore.getState().assetRegistry.customMusicCategories
    ).toContain("Lo-Fi");
  });

  it("supports Main Track Magnet, explicit Linkage, Trim Left/Right, Marker rename, and Preview Axis", () => {
    useEditorStore.setState({
      tracks: [
        { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
      ],
      clips: [],
      markers: [],
      selectedClipIds: [],
      historyPast: [],
      historyFuture: [],
      mainTrackMagnet: false,
      linkageEnabled: true,
      previewAxisEnabled: false,
      hoverPreviewTicks: null,
      snappingEnabled: false,
      playheadTicks: 0,
    });

    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO, SAMPLE_AUDIO]);
    // Place two clips on Main Track (v1): [0..10s] and [10..20s], plus an independent audio clip on a1 [10..18s]
    s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 0 });
    s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 10 * TICKS_PER_SECOND });
    s.placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 10 * TICKS_PER_SECOND });

    const [c1, c2, a1] = useEditorStore.getState().clips;

    // 1. Main Track Magnet ON: deleting c1 closes gap on v1 ONLY (a1 stays at 10s!)
    useEditorStore.getState().toggleMainTrackMagnet();
    useEditorStore.getState().selectClip(c1.id);
    useEditorStore.getState().deleteSelectedClips();
    const afterMagDel = useEditorStore.getState().clips;
    expect(afterMagDel.find((c) => c.id === c2.id)?.startTicks).toBe(0);
    expect(afterMagDel.find((c) => c.id === a1.id)?.startTicks).toBe(10 * TICKS_PER_SECOND);
    // Undo restores gap and deleted clip
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().clips.length).toBe(3);

    // 2. Main Track Magnet OFF: deleting c1 preserves intentional gap (c2 stays at 10s)
    useEditorStore.getState().toggleMainTrackMagnet();
    useEditorStore.getState().selectClip(c1.id);
    useEditorStore.getState().deleteSelectedClips();
    expect(useEditorStore.getState().clips.find((c) => c.id === c2.id)?.startTicks).toBe(
      10 * TICKS_PER_SECOND
    );
    useEditorStore.getState().undo();

    // 3. Explicit Linkage: link c2 and a1 -> moving c2 moves a1 by exact same deltaTicks
    useEditorStore.getState().selectClip(c2.id, false);
    useEditorStore.getState().selectClip(a1.id, true);
    useEditorStore.getState().linkSelectedClips();
    expect(useEditorStore.getState().clips.find((c) => c.id === c2.id)?.linkGroupId).toBeTruthy();

    useEditorStore.getState().selectClip(c2.id, false);
    useEditorStore.getState().moveSelectedClips(2 * TICKS_PER_SECOND);
    expect(useEditorStore.getState().clips.find((c) => c.id === c2.id)?.startTicks).toBe(
      12 * TICKS_PER_SECOND
    );
    expect(useEditorStore.getState().clips.find((c) => c.id === a1.id)?.startTicks).toBe(
      12 * TICKS_PER_SECOND
    );

    // Linkage OFF moves c2 independently
    useEditorStore.getState().toggleLinkage();
    useEditorStore.getState().moveSelectedClips(1 * TICKS_PER_SECOND);
    expect(useEditorStore.getState().clips.find((c) => c.id === c2.id)?.startTicks).toBe(
      13 * TICKS_PER_SECOND
    );
    expect(useEditorStore.getState().clips.find((c) => c.id === a1.id)?.startTicks).toBe(
      12 * TICKS_PER_SECOND
    );

    // 4. Trim Left (Q) and Trim Right (W)
    useEditorStore.getState().selectClip(c1.id, false);
    useEditorStore.getState().setPlayheadTicks(2 * TICKS_PER_SECOND);
    useEditorStore.getState().trimLeftToPlayhead();
    expect(useEditorStore.getState().clips.find((c) => c.id === c1.id)?.startTicks).toBe(
      2 * TICKS_PER_SECOND
    );
    useEditorStore.getState().setPlayheadTicks(7 * TICKS_PER_SECOND);
    useEditorStore.getState().trimRightToPlayhead();
    expect(useEditorStore.getState().clips.find((c) => c.id === c1.id)?.durationTicks).toBe(
      5 * TICKS_PER_SECOND
    );

    // 5. Marker rename + Undo/Redo
    useEditorStore.getState().addMarkerAtPlayhead("Intro");
    const mk = useEditorStore.getState().markers[0];
    useEditorStore.getState().renameMarker(mk.id, "Hook Start");
    expect(useEditorStore.getState().markers[0].label).toBe("Hook Start");
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().markers[0].label).toBe("Intro");

    // 6. Preview Axis never mutates real playheadTicks
    const realPlayhead = useEditorStore.getState().playheadTicks;
    useEditorStore.getState().togglePreviewAxis();
    useEditorStore.getState().setHoverPreviewTicks(4 * TICKS_PER_SECOND);
    expect(useEditorStore.getState().playheadTicks).toBe(realPlayhead);
    expect(useEditorStore.getState().hoverPreviewTicks).toBe(4 * TICKS_PER_SECOND);
  });

  it("applies Timeline Magnet on V2 and A1 (delete + trim) and rejects locked linked moves atomically", () => {
    useEditorStore.setState({
      tracks: [
        { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
      ],
      clips: [],
      markers: [],
      selectedClipIds: [],
      historyPast: [],
      historyFuture: [],
      mainTrackMagnet: true,
      linkageEnabled: true,
      snappingEnabled: false,
      playheadTicks: 0,
    });

    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO, SAMPLE_AUDIO]);
    // Place two clips on V2: [0..10s] and [10..20s], and two audio clips on A1: [0..10s] and [10..20s]
    s.placeAssetOnTimeline("vid1", { trackId: "v2", startTicks: 0 });
    s.placeAssetOnTimeline("vid1", { trackId: "v2", startTicks: 10 * TICKS_PER_SECOND });
    s.placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 0 });
    s.placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 10 * TICKS_PER_SECOND });

    const [v2a, v2b, a1a, a1b] = useEditorStore.getState().clips;

    // Delete first clip on V2 with Magnet ON -> V2 second clip shifts to 0s; A1 is untouched
    useEditorStore.getState().selectClip(v2a.id, false);
    useEditorStore.getState().deleteSelectedClips();
    expect(useEditorStore.getState().clips.find((c) => c.id === v2b.id)?.startTicks).toBe(0);
    expect(useEditorStore.getState().clips.find((c) => c.id === a1a.id)?.startTicks).toBe(0);
    expect(useEditorStore.getState().clips.find((c) => c.id === a1b.id)?.startTicks).toBe(
      10 * TICKS_PER_SECOND
    );

    // Trim Right on first clip on A1 at 5s with Magnet ON -> A1 second clip shifts left by 5s (to 5s)
    useEditorStore.getState().selectClip(a1a.id, false);
    useEditorStore.getState().setPlayheadTicks(5 * TICKS_PER_SECOND);
    useEditorStore.getState().trimRightToPlayhead();
    expect(useEditorStore.getState().clips.find((c) => c.id === a1b.id)?.startTicks).toBe(
      5 * TICKS_PER_SECOND
    );

    // Link v2b and a1b, lock a1b -> moving v2b is rejected atomically (neither moves!)
    useEditorStore.getState().selectClip(v2b.id, false);
    useEditorStore.getState().selectClip(a1b.id, true);
    useEditorStore.getState().linkSelectedClips();
    useEditorStore.getState().selectClip(a1b.id, false);
    useEditorStore.getState().toggleLockSelectedClips();

    useEditorStore.getState().selectClip(v2b.id, false);
    useEditorStore.getState().moveSelectedClips(2 * TICKS_PER_SECOND);
    expect(useEditorStore.getState().clips.find((c) => c.id === v2b.id)?.startTicks).toBe(0);
    expect(useEditorStore.getState().clips.find((c) => c.id === a1b.id)?.startTicks).toBe(
      5 * TICKS_PER_SECOND
    );
  });

  it("closes gaps with Timeline Magnet ON for video, image, and audio delete/cut while preserving locks and snapping", () => {
    const SAMPLE_IMAGE: MediaAsset = {
      ...SAMPLE_VIDEO,
      id: "img1",
      fileName: "slide.png",
      filePath: "D:\\Media\\slide.png",
      mediaType: "image",
      durationTicks: 5 * TICKS_PER_SECOND,
      durationSeconds: 5,
      hasAudio: false,
    };

    useEditorStore.setState({
      tracks: [
        { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
        { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
      ],
      clips: [],
      markers: [],
      selectedClipIds: [],
      historyPast: [],
      historyFuture: [],
      mainTrackMagnet: true,
      linkageEnabled: true,
      snappingEnabled: true,
      pixelsPerSecond: 40,
      playheadTicks: 15 * TICKS_PER_SECOND,
    });

    const s = useEditorStore.getState();
    s.addImportedAssets([SAMPLE_VIDEO, SAMPLE_IMAGE, SAMPLE_AUDIO]);

    // V1 (video): 3 clips [0..10], [10..20], [20..30]
    s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 0 });
    s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 10 * TICKS_PER_SECOND });
    s.placeAssetOnTimeline("vid1", { trackId: "v1", startTicks: 20 * TICKS_PER_SECOND });

    // V2 (image): 3 clips [0..5], [5..10], [10..15]
    s.placeAssetOnTimeline("img1", { trackId: "v2", startTicks: 0 });
    s.placeAssetOnTimeline("img1", { trackId: "v2", startTicks: 5 * TICKS_PER_SECOND });
    s.placeAssetOnTimeline("img1", { trackId: "v2", startTicks: 10 * TICKS_PER_SECOND });

    // A1 (audio): 3 clips [0..10], [10..20], [20..30]
    s.placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 0 });
    s.placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 10 * TICKS_PER_SECOND });
    s.placeAssetOnTimeline("aud1", { trackId: "a1", startTicks: 20 * TICKS_PER_SECOND });

    const all = useEditorStore.getState().clips;
    const v1Mid = all.filter((c) => c.trackId === "v1")[1];
    const v1Last = all.filter((c) => c.trackId === "v1")[2];
    const v2Mid = all.filter((c) => c.trackId === "v2")[1];
    const v2Last = all.filter((c) => c.trackId === "v2")[2];
    const a1Mid = all.filter((c) => c.trackId === "a1")[1];
    const a1Last = all.filter((c) => c.trackId === "a1")[2];

    // Delete middle video clip -> v1Last shifts 20s -> 10s
    useEditorStore.getState().selectClip(v1Mid.id, false);
    useEditorStore.getState().deleteSelectedClips();
    expect(useEditorStore.getState().clips.find((c) => c.id === v1Last.id)?.startTicks).toBe(
      10 * TICKS_PER_SECOND
    );

    // Cut middle image clip -> v2Last shifts 10s -> 5s (cutSelectedClips now honors Magnet!)
    useEditorStore.getState().selectClip(v2Mid.id, false);
    expect(useEditorStore.getState().cutSelectedClips()).toBe(1);
    expect(useEditorStore.getState().clips.find((c) => c.id === v2Last.id)?.startTicks).toBe(
      5 * TICKS_PER_SECOND
    );

    // Delete middle audio clip -> a1Last shifts 20s -> 10s
    useEditorStore.getState().selectClip(a1Mid.id, false);
    useEditorStore.getState().deleteSelectedClips();
    expect(useEditorStore.getState().clips.find((c) => c.id === a1Last.id)?.startTicks).toBe(
      10 * TICKS_PER_SECOND
    );

    // Auto Snapping snaps clip start within 14px screen tolerance to playhead (15s)
    useEditorStore.getState().setPlayheadTicks(15 * TICKS_PER_SECOND);
    useEditorStore.getState().selectClip(v1Last.id, false);
    useEditorStore.getState().moveSelectedClips(Math.round(4.8 * TICKS_PER_SECOND));
    expect(useEditorStore.getState().clips.find((c) => c.id === v1Last.id)?.startTicks).toBe(
      15 * TICKS_PER_SECOND
    );
    expect(useEditorStore.getState().snapGuideTicks).toBe(15 * TICKS_PER_SECOND);
  });

  it("evaluates proxy auto-generation eligibility and validates persisted proxy settings", async () => {
    const { shouldAutoGenerateProxy, loadProxySettings } = await import("./useEditorStore");

    // Eligible: 1080p > 720p, VFR, HEVC
    expect(
      shouldAutoGenerateProxy(
        { mediaType: "video", hasVideo: true, height: 1080, isVfr: false, videoCodec: "h264" },
        720
      )
    ).toBe(true);
    expect(
      shouldAutoGenerateProxy(
        { mediaType: "video", hasVideo: true, height: 480, isVfr: true, videoCodec: "h264" },
        720
      )
    ).toBe(true);
    expect(
      shouldAutoGenerateProxy(
        { mediaType: "video", hasVideo: true, height: 720, isVfr: false, videoCodec: "hevc" },
        720
      )
    ).toBe(true);

    // Not eligible: audio, image, cheap 480p CFR H.264
    expect(
      shouldAutoGenerateProxy(
        { mediaType: "audio", hasVideo: false, height: null, isVfr: false, videoCodec: null },
        720
      )
    ).toBe(false);
    expect(
      shouldAutoGenerateProxy(
        { mediaType: "video", hasVideo: true, height: 480, isVfr: false, videoCodec: "h264" },
        720
      )
    ).toBe(false);

    // Safe defaults returned in non-browser environment
    const defaults = loadProxySettings();
    expect(defaults.proxyResolution).toBe(720);
    expect(defaults.proxyEncoder).toBe("auto");
    expect(defaults.playbackSourceMode).toBe("auto");
  });

  it("allows safe Back to Home during active export, locks exporting project, and restores access on finish/cancel", async () => {
    useEditorStore.setState({
      view: "editor",
      activeModal: "export",
      currentProjectId: "proj_exp_1",
      currentProjectPath: "D:\\VyroDev\\projects\\demo.vyro.json",
      hasUnsavedChanges: false,
      activeBackgroundJobs: 0,
      exportJob: null,
    });

    // 1. Start active export job
    useEditorStore.getState().startExportJob({
      jobId: "exp_test_1",
      projectId: "proj_exp_1",
      projectPath: "D:\\VyroDev\\projects\\demo.vyro.json",
      projectName: "Demo",
      timelineId: "tl_1",
      timelineName: "Timeline 01",
      status: "running",
      percent: 12,
      outputType: "video",
      encoder: "h264_qsv",
      elapsedMs: 1000,
      fps: 60,
      speed: "2.0x",
      outputs: [],
      error: null,
    });
    expect(useEditorStore.getState().activeBackgroundJobs).toBe(1);

    // 2. Back to Home succeeds while export continues running
    const wentHome = await useEditorStore.getState().requestReturnHome();
    expect(wentHome).toBe(true);
    expect(useEditorStore.getState().view).toBe("home");
    expect(useEditorStore.getState().exportJob?.status).toBe("running");

    // 3. Progress continues updating while on Homepage
    useEditorStore.getState().updateExportJobProgress({
      percent: 58.4,
      outputType: "video",
      encoder: "h264_qsv",
      elapsedMs: 4200,
      fps: 72,
      speed: "2.4x",
    });
    expect(useEditorStore.getState().exportJob?.percent).toBe(58.4);

    // 4. Attempting to open the exporting project reopens Export Modal instead of editor
    useEditorStore.setState({ activeModal: null });
    const opened = await useEditorStore
      .getState()
      .openProjectByPath("D:\\VyroDev\\projects\\demo.vyro.json");
    expect(opened).toBe(false);
    expect(useEditorStore.getState().view).toBe("home");
    expect(useEditorStore.getState().activeModal).toBe("export");

    // 5. Completing export clears lock and preserves completion state for modal view
    useEditorStore.getState().completeExportJob([], 8000);
    expect(useEditorStore.getState().activeBackgroundJobs).toBe(0);
    expect(useEditorStore.getState().exportJob?.status).toBe("completed");
    useEditorStore.getState().clearExportJob();
    expect(useEditorStore.getState().exportJob).toBeNull();
  });
});
