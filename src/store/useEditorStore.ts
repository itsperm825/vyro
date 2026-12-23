import { create } from "zustand";
import {
  clampTicks,
  snapTicksToFrame,
  TICKS_PER_SECOND,
  ticksPerFrame,
} from "../lib/timebase";
import {
  computeTimelineDurationTicks,
  deleteClips,
  detachAudioClip,
  duplicateClips,
  isClipEffectivelyLocked,
  moveClips,
  pasteClipsAtTicks,
  placeMediaClip,
  rippleDeleteClips,
  splitClipsAtPlayhead,
  trimClipEnd,
  trimClipStart,
} from "../lib/timelineEngine";
import { getContentEndTicks } from "../lib/playbackEngine";
import {
  cancelProxyGeneration,
  clearThumbnailCache,
  createProjectFile,
  deleteProjectFile,
  extractAudioFromVideo,
  fetchAssetRegistry,
  generateProxyMedia,
  removeProxyFile,
  fetchCacheStats,
  fetchRecentProjects,
  fetchSystemDiagnostics,
  importMediaFiles,
  isTauriRuntime,
  loadProjectFile,
  openMediaDialog,
  openProjectDialog,
  persistAssetRegistry,
  removeRecentProject,
  renameProjectFile,
  saveProjectDialog,
  saveProjectFile,
} from "../lib/tauri";
import { resolveLicenseStatus } from "../config/mediaAudioCategories";
import {
  computeFitTimelinePps,
  MAX_TIMELINE_PPS,
  MIN_TIMELINE_PPS,
  roundTimelinePps,
} from "../lib/timelineZoom";
import type {
  AppView,
  AspectRatio,
  AssetCollection,
  AssetMetadataEntry,
  AssetRegistryData,
  BrandAssetEntry,
  CacheStats,
  CustomAspectRatio,
  EditingProfile,
  FpsTimebase,
  ImportError,
  InspectorTab,
  MediaAsset,
  MediaFilter,
  MediaSortKey,
  PersistedTimelineSequence,
  PlacementPolicy,
  PlaybackSourceMode,
  PlaybackTelemetry,
  PreviewResolution,
  ProjectCoverSettings,
  ProjectFileData,
  ProjectSummary,
  SaveStatus,
  SidebarSection,
  SystemDiagnostics,
  TimelineClip,
  TimelineMarker,
  TimelineNotice,
  TimelineSequence,
  TimelineSnapshot,
  Track,
  TrackKind,
  WorkspaceLayout,
} from "../types/editor";

const LAYOUT_STORAGE_KEY = "vyro.workspace.layout.v1";
const PROXY_SETTINGS_KEY = "vyro.proxy.settings.v1";
const DEFAULT_PROXY_OUTPUT_DIR = "D:\\VyroDev\\cache\\proxies";

interface PersistedProxySettings {
  proxyEnabled: boolean;
  proxyAutoGenerate: boolean;
  proxyResolution: 360 | 540 | 720 | 1080;
  proxyEncoder: "auto" | "qsv" | "cpu";
  proxyOutputDir: string;
  playbackSourceMode: PlaybackSourceMode;
  lowMemoryMode: boolean;
}

const DEFAULT_PROXY_SETTINGS: PersistedProxySettings = {
  proxyEnabled: true,
  proxyAutoGenerate: false,
  proxyResolution: 720,
  proxyEncoder: "auto",
  proxyOutputDir: DEFAULT_PROXY_OUTPUT_DIR,
  playbackSourceMode: "auto",
  lowMemoryMode: true,
};

export function loadProxySettings(): PersistedProxySettings {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(PROXY_SETTINGS_KEY)
        : null;
    if (!raw) return { ...DEFAULT_PROXY_SETTINGS };
    const p = JSON.parse(raw) as Partial<PersistedProxySettings>;
    const validRes = [360, 540, 720, 1080].includes(Number(p.proxyResolution))
      ? (Number(p.proxyResolution) as 360 | 540 | 720 | 1080)
      : DEFAULT_PROXY_SETTINGS.proxyResolution;
    const validEnc =
      p.proxyEncoder === "auto" || p.proxyEncoder === "qsv" || p.proxyEncoder === "cpu"
        ? p.proxyEncoder
        : DEFAULT_PROXY_SETTINGS.proxyEncoder;
    const validMode =
      p.playbackSourceMode === "auto" ||
      p.playbackSourceMode === "proxy" ||
      p.playbackSourceMode === "original"
        ? p.playbackSourceMode
        : DEFAULT_PROXY_SETTINGS.playbackSourceMode;
    const dir =
      typeof p.proxyOutputDir === "string" && p.proxyOutputDir.trim().length > 0
        ? p.proxyOutputDir.trim()
        : DEFAULT_PROXY_OUTPUT_DIR;
    return {
      proxyEnabled:
        typeof p.proxyEnabled === "boolean"
          ? p.proxyEnabled
          : DEFAULT_PROXY_SETTINGS.proxyEnabled,
      proxyAutoGenerate:
        typeof p.proxyAutoGenerate === "boolean"
          ? p.proxyAutoGenerate
          : DEFAULT_PROXY_SETTINGS.proxyAutoGenerate,
      proxyResolution: validRes,
      proxyEncoder: validEnc,
      proxyOutputDir: dir,
      playbackSourceMode: validMode,
      lowMemoryMode:
        typeof p.lowMemoryMode === "boolean"
          ? p.lowMemoryMode
          : DEFAULT_PROXY_SETTINGS.lowMemoryMode,
    };
  } catch {
    return { ...DEFAULT_PROXY_SETTINGS };
  }
}

function saveProxySettings(settings: PersistedProxySettings): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PROXY_SETTINGS_KEY, JSON.stringify(settings));
    }
  } catch {}
}

/**
 * Determines whether a newly imported asset should automatically enqueue proxy generation.
 * Skips audio, images, and small H.264 clips that already decode cheaply at or below target height.
 */
export function shouldAutoGenerateProxy(
  asset: Pick<MediaAsset, "mediaType" | "hasVideo" | "height" | "isVfr" | "videoCodec">,
  targetHeight: number
): boolean {
  if (asset.mediaType !== "video" || !asset.hasVideo) return false;
  if (asset.isVfr) return true;
  const codec = (asset.videoCodec ?? "").toLowerCase();
  if (
    codec.includes("hevc") ||
    codec.includes("h265") ||
    codec.includes("av1") ||
    codec.includes("vp9")
  ) {
    return true;
  }
  return (asset.height ?? 0) > targetHeight;
}

const initialProxySettings = loadProxySettings();
const SAVED_LAYOUT_STORAGE_KEY = "vyro.workspace.savedLayout.v1";

export const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayout = {
  mediaPanelWidth: 420,
  inspectorPanelWidth: 288,
  timelineHeight: 280,
  showLeftPanel: true,
  showInspector: true,
};

const MIN_MONITOR_WIDTH_PX = 340;
const MIN_MEDIA_EXPANDED_PX = 360;
const MIN_MEDIA_COLLAPSED_PX = 240;
const MIN_INSPECTOR_PX = 240;

function getViewportWidth(): number {
  return typeof window !== "undefined" && window.innerWidth > 0
    ? window.innerWidth
    : 1366;
}

export function clampMediaPanelWidth(
  w: number,
  secondaryCollapsed: boolean,
  inspectorVisible: boolean,
  inspectorWidth: number,
  viewportWidth = getViewportWidth()
): number {
  const minW = secondaryCollapsed ? MIN_MEDIA_COLLAPSED_PX : MIN_MEDIA_EXPANDED_PX;
  const reservedInspector = inspectorVisible ? inspectorWidth : 0;
  const maxW = Math.max(minW, Math.min(860, viewportWidth - reservedInspector - MIN_MONITOR_WIDTH_PX));
  return Math.max(minW, Math.min(maxW, Math.round(w)));
}

export function clampInspectorPanelWidth(
  w: number,
  mediaVisible: boolean,
  mediaWidth: number,
  viewportWidth = getViewportWidth()
): number {
  const reservedMedia = mediaVisible ? mediaWidth : 0;
  const maxW = Math.max(
    MIN_INSPECTOR_PX,
    Math.min(540, viewportWidth - reservedMedia - MIN_MONITOR_WIDTH_PX)
  );
  return Math.max(MIN_INSPECTOR_PX, Math.min(maxW, Math.round(w)));
}

function clampPanelWidth(w: number): number {
  return Math.max(240, Math.min(860, Math.round(w)));
}

function clampTimelineHeight(h: number): number {
  return Math.max(160, Math.min(560, Math.round(h)));
}

function loadLayoutFromStorage(key: string): WorkspaceLayout | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkspaceLayout>;
    return {
      mediaPanelWidth: clampPanelWidth(
        parsed.mediaPanelWidth ?? DEFAULT_WORKSPACE_LAYOUT.mediaPanelWidth
      ),
      inspectorPanelWidth: clampPanelWidth(
        parsed.inspectorPanelWidth ?? DEFAULT_WORKSPACE_LAYOUT.inspectorPanelWidth
      ),
      timelineHeight: clampTimelineHeight(
        parsed.timelineHeight ?? DEFAULT_WORKSPACE_LAYOUT.timelineHeight
      ),
      showLeftPanel:
        typeof parsed.showLeftPanel === "boolean"
          ? parsed.showLeftPanel
          : DEFAULT_WORKSPACE_LAYOUT.showLeftPanel,
      showInspector:
        typeof parsed.showInspector === "boolean"
          ? parsed.showInspector
          : DEFAULT_WORKSPACE_LAYOUT.showInspector,
    };
  } catch {
    return null;
  }
}

function persistLayoutToStorage(key: string, layout: WorkspaceLayout) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(layout));
  } catch {
    // Ignore storage quota errors
  }
}

const initialLayout =
  loadLayoutFromStorage(LAYOUT_STORAGE_KEY) ?? DEFAULT_WORKSPACE_LAYOUT;

const MAX_HISTORY_ENTRIES = 100;
const BASE_TIMELINE_DURATION_TICKS = 60 * TICKS_PER_SECOND;
const TIMELINE_TAIL_PADDING_TICKS = 15 * TICKS_PER_SECOND;
let trackIdSeq = 1;
let timelineSeqCounter = 2;

function createDefaultTracks(): Track[] {
  return [
    { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
    { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
    { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
    { id: "a2", name: "A2", kind: "audio", muted: false, solo: false, locked: false, visible: true },
  ];
}

function makeDefaultTimeline(id = "tl_1", name = "Timeline 01"): TimelineSequence {
  return {
    id,
    name,
    tracks: createDefaultTracks(),
    clips: [],
    markers: [],
    playheadTicks: 0,
    durationTicks: BASE_TIMELINE_DURATION_TICKS,
    pixelsPerSecond: 40,
    selectedTrackId: "v1",
    selectedClipIds: [],
    historyPast: [],
    historyFuture: [],
  };
}

function syncActiveIntoTimelines(s: EditorState): TimelineSequence[] {
  const activeEntry: TimelineSequence = {
    id: s.activeTimelineId,
    name:
      s.timelines.find((t) => t.id === s.activeTimelineId)?.name ??
      "Timeline 01",
    tracks: s.tracks,
    clips: s.clips,
    markers: s.markers,
    playheadTicks: s.playheadTicks,
    durationTicks: s.durationTicks,
    pixelsPerSecond: s.pixelsPerSecond,
    selectedTrackId: s.selectedTrackId,
    selectedClipIds: s.selectedClipIds,
    historyPast: s.historyPast,
    historyFuture: s.historyFuture,
  };
  const exists = s.timelines.some((t) => t.id === s.activeTimelineId);
  return exists
    ? s.timelines.map((t) => (t.id === s.activeTimelineId ? activeEntry : t))
    : [...s.timelines, activeEntry];
}

function nextTimelineLabel(timelines: TimelineSequence[]): string {
  let maxN = timelines.length;
  for (const t of timelines) {
    const m = t.name.match(/^Timeline\s+(\d+)$/i);
    if (m) {
      const n = Number(m[1]);
      if (n >= maxN) maxN = n;
    }
  }
  return `Timeline ${String(maxN + 1).padStart(2, "0")}`;
}

// Process-wide frontend save queue to serialize concurrent autosave/manual saves
let serializedSaveChain: Promise<boolean> = Promise.resolve(true);
function enqueueSave(task: () => Promise<boolean>): Promise<boolean> {
  const next = serializedSaveChain.then(task, task);
  serializedSaveChain = next.catch(() => false);
  return next;
}

function nextTrackName(tracks: Track[], kind: TrackKind): string {
  const prefix = kind === "video" ? "V" : "A";
  let maxNum = 0;
  for (const t of tracks) {
    if (t.kind !== kind) continue;
    const match = t.name.match(/^[VA](\d+)$/i);
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}${maxNum + 1}`;
}

function nextUniqueTrackId(tracks: Track[], kind: TrackKind): string {
  const prefix = kind === "video" ? "v" : "a";
  const used = new Set(tracks.map((t) => t.id));
  while (used.has(`${prefix}_${trackIdSeq}`)) {
    trackIdSeq += 1;
  }
  const id = `${prefix}_${trackIdSeq}`;
  trackIdSeq += 1;
  return id;
}

function makeSnapshot(state: {
  clips: TimelineClip[];
  selectedClipIds: string[];
  markers: TimelineMarker[];
}): TimelineSnapshot {
  return {
    clips: state.clips.map((c) => ({ ...c })),
    selectedClipIds: [...state.selectedClipIds],
    markers: state.markers.map((m) => ({ ...m })),
  };
}

function pushHistory(
  past: TimelineSnapshot[],
  snapshot: TimelineSnapshot
): TimelineSnapshot[] {
  const next = [...past, snapshot];
  return next.length > MAX_HISTORY_ENTRIES
    ? next.slice(next.length - MAX_HISTORY_ENTRIES)
    : next;
}

function computeNextDuration(clips: TimelineClip[]): number {
  const maxEnd = computeTimelineDurationTicks(clips, BASE_TIMELINE_DURATION_TICKS);
  return maxEnd > BASE_TIMELINE_DURATION_TICKS
    ? maxEnd + TIMELINE_TAIL_PADDING_TICKS
    : BASE_TIMELINE_DURATION_TICKS;
}

export interface ActiveExportJob {
  jobId: string;
  projectId: string;
  projectPath: string;
  projectName: string;
  timelineId: string;
  timelineName: string;
  status: "running" | "completed" | "failed" | "cancelled";
  percent: number;
  outputType: string;
  encoder: string;
  elapsedMs: number;
  fps: number;
  speed: string;
  outputs: {
    outputType: string;
    outputPath: string;
    encoderUsed: string;
    usedCpuFallback: boolean;
    fileSizeBytes: number;
    durationSeconds?: number;
  }[];
  error: string | null;
}

export interface EditorState {
  // App navigation & project dashboard state
  view: AppView;
  currentProjectId: string | null;
  currentProjectPath: string | null;
  currentProjectCreatedAtMs: number;
  projectRevision: number;
  lastSavedRevision: number;
  hasUnsavedChanges: boolean;
  savingProject: boolean;
  saveStatus: SaveStatus;
  lastSaveError: string | null;
  saveFailureModalOpen: boolean;
  pendingNavigationAfterSave: "home" | "open_dialog" | "new_project" | null;
  activeBackgroundJobs: number;
  unsavedModalOpen: boolean;
  recentProjects: ProjectSummary[];
  recentProjectsLoading: boolean;
  homeNotice: TimelineNotice | null;

  // Project configuration
  projectName: string;
  aspectRatio: AspectRatio;
  customAspectRatio: CustomAspectRatio;
  coverSettings: ProjectCoverSettings;
  fps: FpsTimebase;
  editingProfile: EditingProfile;
  lowMemoryMode: boolean;
  activeExportBanner: {
    timelineName: string;
    percent: number;
    outputType: string;
    encoder: string;
  } | null;
  exportJob: ActiveExportJob | null;

  // Workspace layout state
  activeSidebar: SidebarSection;
  inspectorTab: InspectorTab;
  mediaViewMode: "grid" | "list";
  mediaSearch: string;
  mediaFilter: MediaFilter;
  mediaSortBy: MediaSortKey;
  secondarySidebarCollapsed: boolean;
  assetRegistry: AssetRegistryData;
  extractingAudioAssetId: string | null;
  showLeftPanel: boolean;
  showInspector: boolean;
  showSafeAreas: boolean;
  mediaPanelWidth: number;
  inspectorPanelWidth: number;
  timelineHeight: number;
  activeModal: "about" | "diagnostics" | "shortcuts" | "export" | "proxy" | null;
  clipboardClips: TimelineClip[];

  // Media Library state (Phase 1B — non-destructive references)
  mediaAssets: MediaAsset[];
  selectedMediaId: string | null;
  importingMedia: boolean;
  importErrors: ImportError[];
  cacheStats: CacheStats | null;

  // Multi-timeline / sequence state (active timeline is mirrored in top-level fields below)
  timelines: TimelineSequence[];
  activeTimelineId: string;

  // Canonical rational tick timeline state (35,280,000 ticks/sec)
  playheadTicks: number;
  durationTicks: number;
  pixelsPerSecond: number;
  isPlaying: boolean;
  previewResolution: PreviewResolution;
  proxyEnabled: boolean;
  playbackSourceMode: PlaybackSourceMode;
  proxyResolution: 360 | 540 | 720 | 1080;
  proxyEncoder: "auto" | "qsv" | "cpu";
  proxyOutputDir: string;
  proxyAutoGenerate: boolean;
  proxyQueue: string[];
  proxyActiveAssetId: string | null;
  proxyProgress: Record<string, number>;
  playbackTelemetry: PlaybackTelemetry | null;
  snappingEnabled: boolean;
  mainTrackMagnet: boolean;
  linkageEnabled: boolean;
  previewAxisEnabled: boolean;
  hoverPreviewTicks: number | null;
  exportCoverRequested: boolean;
  autoScrollPlayhead: boolean;
  snapGuideTicks: number | null;
  tracks: Track[];
  selectedTrackId: string | null;
  clips: TimelineClip[];
  selectedClipIds: string[];
  markers: TimelineMarker[];
  timelineNotice: TimelineNotice | null;

  // Undo / Redo stacks
  historyPast: TimelineSnapshot[];
  historyFuture: TimelineSnapshot[];

  // Live hardware diagnostics from Rust backend
  diagnostics: SystemDiagnostics | null;
  diagnosticsLoading: boolean;
  diagnosticsError: string | null;

  // Project dashboard & navigation actions
  setView: (view: AppView) => void;
  dismissHomeNotice: () => void;
  loadRecentProjects: () => Promise<void>;
  createNewProject: (options?: {
    name?: string;
    aspectRatio?: AspectRatio;
    fps?: FpsTimebase;
    editingProfile?: EditingProfile;
  }) => Promise<boolean>;
  openProjectByPath: (filePath: string) => Promise<boolean>;
  openProjectViaDialog: () => Promise<boolean>;
  saveCurrentProject: (options?: {
    silent?: boolean;
    force?: boolean;
    targetPath?: string;
  }) => Promise<boolean>;
  renameProject: (filePath: string, newName: string) => Promise<boolean>;
  removeFromRecent: (filePath: string) => Promise<void>;
  deleteProjectPermanently: (filePath: string) => Promise<boolean>;
  requestReturnHome: () => Promise<boolean>;
  retrySaveAndContinue: () => Promise<boolean>;
  saveAsAndContinue: () => Promise<boolean>;
  cancelSaveFailureModal: () => void;
  setActiveBackgroundJobs: (count: number) => void;
  confirmSaveAndGoHome: () => Promise<void>;
  confirmDiscardAndGoHome: () => void;
  cancelReturnHome: () => void;

  // Project & layout actions
  setProjectName: (name: string) => void;
  setAspectRatio: (ratio: AspectRatio) => void;
  setCustomAspectRatio: (ratio: CustomAspectRatio) => void;
  setCoverSettings: (settings: ProjectCoverSettings) => void;
  setActiveExportBanner: (
    banner: {
      timelineName: string;
      percent: number;
      outputType: string;
      encoder: string;
    } | null
  ) => void;
  startExportJob: (job: ActiveExportJob) => void;
  updateExportJobProgress: (ev: {
    percent: number;
    outputType: string;
    encoder: string;
    elapsedMs: number;
    fps: number;
    speed: string;
  }) => void;
  completeExportJob: (
    outputs: ActiveExportJob["outputs"],
    elapsedMs: number
  ) => void;
  failExportJob: (error: string, cancelled?: boolean) => void;
  clearExportJob: () => void;
  setFps: (fps: FpsTimebase) => void;
  setEditingProfile: (profile: EditingProfile) => void;
  setLowMemoryMode: (enabled: boolean) => void;
  setActiveSidebar: (section: SidebarSection) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setMediaViewMode: (mode: "grid" | "list") => void;
  setMediaSearch: (query: string) => void;
  setMediaFilter: (filter: MediaFilter) => void;
  setMediaSortBy: (sort: MediaSortKey) => void;
  toggleSecondarySidebar: () => void;
  loadAssetRegistry: () => Promise<void>;
  toggleAssetFavorite: (assetId: string) => void;
  updateAssetMetadata: (assetId: string, patch: Partial<AssetMetadataEntry>) => void;
  addBrandAsset: (entry: Omit<BrandAssetEntry, "id" | "createdAtMs">) => void;
  removeBrandAsset: (id: string) => void;
  createAssetCollection: (name: string) => void;
  toggleAssetInCollection: (collectionId: string, assetId: string) => void;
  addCustomCategory: (kind: "music" | "sfx", name: string) => void;
  extractAudioFromAsset: (assetId: string) => Promise<boolean>;
  toggleLeftPanel: () => void;
  toggleInspector: () => void;
  toggleSafeAreas: () => void;
  setMediaPanelWidth: (width: number) => void;
  setInspectorPanelWidth: (width: number) => void;
  setTimelineHeight: (height: number) => void;
  saveWorkspaceLayout: () => void;
  restoreWorkspaceLayout: () => void;
  resetLayout: () => void;
  setActiveModal: (modal: "about" | "diagnostics" | "shortcuts" | "export" | "proxy" | null) => void;
  copySelectedClips: () => number;
  cutSelectedClips: () => number;
  pasteClipsAtPlayhead: () => number;
  selectAllClips: () => void;
  toggleLockSelectedClips: () => void;
  toggleEnableSelectedClips: () => void;
  toggleMuteSelectedClips: () => void;
  setSelectedClipsVolume: (volume: number) => void;
  detachAudioFromSelectedClip: () => boolean;
  fitTimelineToView: (viewportWidthPx: number) => void;
  saveAsProject: () => Promise<boolean>;

  // Media Library actions
  importViaDialog: () => Promise<void>;
  importMediaPaths: (paths: string[]) => Promise<void>;
  addImportedAssets: (assets: MediaAsset[], errors?: ImportError[]) => void;
  selectMedia: (id: string | null) => void;
  removeMediaAsset: (id: string) => void;
  dismissImportErrors: () => void;
  refreshCacheStats: () => Promise<void>;
  clearMediaCache: () => Promise<void>;

  // Multi-timeline sequence actions
  addTimeline: (name?: string) => string;
  switchTimeline: (timelineId: string) => void;
  renameTimeline: (timelineId: string, newName: string) => void;
  duplicateTimeline: (timelineId: string) => string | null;
  deleteTimeline: (timelineId: string) => boolean;

  // Timeline navigation & track actions
  setPlayheadTicks: (ticks: number) => void;
  setPlayheadTicksLive: (ticks: number) => void;
  stepPlayheadFrames: (deltaFrames: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlayback: () => void;
  stopPlayback: () => void;
  jumpToContentEnd: () => void;
  setPreviewResolution: (res: PreviewResolution) => void;
  setProxyEnabled: (enabled: boolean) => void;
  setPlaybackSourceMode: (mode: PlaybackSourceMode) => void;
  setProxyResolution: (res: 360 | 540 | 720 | 1080) => void;
  setProxyEncoder: (enc: "auto" | "qsv" | "cpu") => void;
  setProxyOutputDir: (dir: string) => void;
  setProxyAutoGenerate: (enabled: boolean) => void;
  setProxyProgress: (assetId: string, percent: number) => void;
  generateAssetProxy: (assetId: string) => Promise<void>;
  cancelAssetProxy: () => Promise<void>;
  removeAssetProxy: (assetId: string) => Promise<void>;
  setPlaybackTelemetry: (telemetry: PlaybackTelemetry | null) => void;
  setPixelsPerSecond: (pps: number) => void;
  toggleSnapping: () => void;
  toggleMainTrackMagnet: () => void;
  toggleLinkage: () => void;
  togglePreviewAxis: () => void;
  setHoverPreviewTicks: (ticks: number | null) => void;
  openCoverEditor: () => void;
  clearCoverEditorRequest: () => void;
  toggleAutoScrollPlayhead: () => void;
  setSnapGuideTicks: (ticks: number | null) => void;
  selectTrack: (trackId: string) => void;
  addTrack: (kind: TrackKind) => void;
  toggleTrackMute: (trackId: string) => void;
  toggleTrackSolo: (trackId: string) => void;
  toggleTrackLock: (trackId: string) => void;
  toggleTrackVisible: (trackId: string) => void;

  // Timeline clip editing actions (all non-destructive with Undo/Redo)
  selectClip: (clipId: string, multi?: boolean) => void;
  clearClipSelection: () => void;
  dismissTimelineNotice: () => void;
  placeAssetOnTimeline: (
    assetId: string,
    options?: {
      trackId?: string;
      startTicks?: number;
      policy?: PlacementPolicy;
    }
  ) => boolean;
  moveSelectedClips: (
    deltaTicks: number,
    options?: { targetTrackId?: string; recordHistory?: boolean; baseSnapshot?: TimelineSnapshot }
  ) => void;
  trimClipStartAt: (
    clipId: string,
    newStartTicks: number,
    options?: { recordHistory?: boolean; baseSnapshot?: TimelineSnapshot }
  ) => void;
  trimClipEndAt: (
    clipId: string,
    newEndTicks: number,
    options?: { recordHistory?: boolean; baseSnapshot?: TimelineSnapshot }
  ) => void;
  commitHistorySnapshot: (beforeSnapshot: TimelineSnapshot) => void;
  splitAtPlayhead: () => number;
  deleteSelectedClips: () => void;
  rippleDeleteSelectedClips: () => void;
  duplicateSelectedClips: () => void;
  addMarkerAtPlayhead: (label?: string) => void;
  renameMarker: (markerId: string, label: string) => void;
  removeMarker: (markerId: string) => void;
  trimLeftToPlayhead: () => void;
  trimRightToPlayhead: () => void;
  linkSelectedClips: () => void;
  unlinkSelectedClips: () => void;
  undo: () => void;
  redo: () => void;

  // Backend diagnostics
  refreshDiagnostics: () => Promise<void>;
}

const INITIAL_TRACKS: Track[] = [
  { id: "v2", name: "V2", kind: "video", muted: false, solo: false, locked: false, visible: true },
  { id: "v1", name: "V1", kind: "video", muted: false, solo: false, locked: false, visible: true },
  { id: "a1", name: "A1", kind: "audio", muted: false, solo: false, locked: false, visible: true },
  { id: "a2", name: "A2", kind: "audio", muted: false, solo: false, locked: false, visible: true },
];

export const useEditorStore = create<EditorState>((rawSet, get) => {
  // Automatically bump monotonic projectRevision whenever an edit marks hasUnsavedChanges: true
  const set: typeof rawSet = (partial, replace) => {
    rawSet((prev) => {
      const next = typeof partial === "function" ? partial(prev) : partial;
      if (
        next &&
        typeof next === "object" &&
        (next as Partial<EditorState>).hasUnsavedChanges === true &&
        (next as Partial<EditorState>).projectRevision === undefined
      ) {
        return {
          ...next,
          projectRevision: prev.projectRevision + 1,
          saveStatus:
            (next as Partial<EditorState>).saveStatus ??
            (prev.saveStatus === "saved" ? "idle" : prev.saveStatus),
        };
      }
      return next;
    }, replace as never);
  };

  return {
  view: "home",
  currentProjectId: null,
  currentProjectPath: null,
  currentProjectCreatedAtMs: 0,
  projectRevision: 1,
  lastSavedRevision: 1,
  hasUnsavedChanges: false,
  savingProject: false,
  saveStatus: "idle",
  lastSaveError: null,
  saveFailureModalOpen: false,
  pendingNavigationAfterSave: null,
  activeBackgroundJobs: 0,
  unsavedModalOpen: false,
  recentProjects: [],
  recentProjectsLoading: false,
  homeNotice: null,

  projectName: "Untitled Project",
  aspectRatio: "16:9",
  customAspectRatio: { width: 16, height: 9 },
  coverSettings: {
    mode: "frame",
    frameTicks: 0,
    imagePath: null,
    cropX: 0,
    cropY: 0,
    zoom: 1,
  },
  fps: 30,
  editingProfile: "performance",
  lowMemoryMode: true,
  activeExportBanner: null,
  exportJob: null,

  activeSidebar: "media",
  inspectorTab: "project",
  mediaViewMode: "grid",
  mediaSearch: "",
  mediaFilter: "all",
  mediaSortBy: "name",
  secondarySidebarCollapsed: false,
  assetRegistry: {
    schemaVersion: 1,
    favorites: [],
    assetMeta: {},
    brandAssets: [],
    collections: [],
    customMusicCategories: [],
    customSfxCategories: [],
  },
  extractingAudioAssetId: null,
  showLeftPanel: initialLayout.showLeftPanel,
  showInspector: initialLayout.showInspector,
  showSafeAreas: false,
  mediaPanelWidth: initialLayout.mediaPanelWidth,
  inspectorPanelWidth: initialLayout.inspectorPanelWidth,
  timelineHeight: initialLayout.timelineHeight,
  activeModal: null,
  clipboardClips: [],

  mediaAssets: [],
  selectedMediaId: null,
  importingMedia: false,
  importErrors: [],
  cacheStats: null,

  timelines: [makeDefaultTimeline("tl_1", "Timeline 01")],
  activeTimelineId: "tl_1",

  playheadTicks: 0,
  durationTicks: BASE_TIMELINE_DURATION_TICKS,
  pixelsPerSecond: 40,
  isPlaying: false,
  previewResolution: "half",
  proxyEnabled: initialProxySettings.proxyEnabled,
  playbackSourceMode: initialProxySettings.playbackSourceMode,
  proxyResolution: initialProxySettings.proxyResolution,
  proxyEncoder: initialProxySettings.proxyEncoder,
  proxyOutputDir: initialProxySettings.proxyOutputDir,
  proxyAutoGenerate: initialProxySettings.proxyAutoGenerate,
  proxyQueue: [],
  proxyActiveAssetId: null,
  proxyProgress: {},
  playbackTelemetry: null,
  snappingEnabled: true,
  mainTrackMagnet: false,
  linkageEnabled: true,
  previewAxisEnabled: false,
  hoverPreviewTicks: null,
  exportCoverRequested: false,
  autoScrollPlayhead: true,
  snapGuideTicks: null,
  tracks: INITIAL_TRACKS,
  selectedTrackId: "v1",
  clips: [],
  selectedClipIds: [],
  markers: [],
  timelineNotice: null,

  historyPast: [],
  historyFuture: [],

  diagnostics: null,
  diagnosticsLoading: false,
  diagnosticsError: null,

  setView: (view) => set({ view }),
  dismissHomeNotice: () => set({ homeNotice: null }),

  loadRecentProjects: async () => {
    set({ recentProjectsLoading: true });
    try {
      const recentProjects = await fetchRecentProjects();
      set({ recentProjects, recentProjectsLoading: false });
    } catch (err) {
      set({
        recentProjectsLoading: false,
        homeNotice: {
          kind: "warning",
          message:
            err instanceof Error
              ? err.message
              : "Failed to load recent projects.",
        },
      });
    }
  },

  createNewProject: async (options) => {
    const state = get();
    if (state.view === "editor") {
      if (state.activeBackgroundJobs > 0) {
        set({
          timelineNotice: {
            kind: "warning",
            message:
              "Cannot switch projects while an export or AI job is running.",
          },
        });
        return false;
      }
      if (state.hasUnsavedChanges) {
        const savedOk = await get().saveCurrentProject({ silent: true });
        if (!savedOk) {
          set({
            saveFailureModalOpen: true,
            pendingNavigationAfterSave: "new_project",
          });
          return false;
        }
      }
    }

    const name = options?.name?.trim() || "Untitled Project";
    const aspectRatio = options?.aspectRatio ?? "16:9";
    const fps = options?.fps ?? 30;
    const editingProfile = options?.editingProfile ?? "performance";
    const lowMemoryMode = state.lowMemoryMode;

    if (isTauriRuntime()) {
      try {
        const created = await createProjectFile({
          name,
          aspectRatio,
          fps,
          editingProfile,
          lowMemoryMode,
        });
        const rev = created.revision ?? 1;
        const firstTl: TimelineSequence = {
          id: "tl_1",
          name: "Timeline 01",
          tracks: created.tracks,
          clips: [],
          markers: [],
          playheadTicks: 0,
          durationTicks: BASE_TIMELINE_DURATION_TICKS,
          pixelsPerSecond: 40,
          selectedTrackId: "v1",
          selectedClipIds: [],
          historyPast: [],
          historyFuture: [],
        };
        set({
          view: "editor",
          currentProjectId: created.id,
          currentProjectPath: created.filePath,
          currentProjectCreatedAtMs: created.createdAtMs,
          projectRevision: rev,
          lastSavedRevision: rev,
          projectName: created.name,
          aspectRatio: created.aspectRatio,
          fps: created.fps,
          editingProfile: created.editingProfile,
          lowMemoryMode: created.lowMemoryMode,
          timelines: [firstTl],
          activeTimelineId: firstTl.id,
          tracks: created.tracks,
          mediaAssets: [],
          selectedMediaId: null,
          clips: [],
          selectedClipIds: [],
          markers: [],
          playheadTicks: 0,
          durationTicks: BASE_TIMELINE_DURATION_TICKS,
          pixelsPerSecond: 40,
          selectedTrackId: "v1",
          historyPast: [],
          historyFuture: [],
          timelineNotice: null,
          importErrors: [],
          hasUnsavedChanges: false,
          saveStatus: "saved",
          lastSaveError: null,
          saveFailureModalOpen: false,
          pendingNavigationAfterSave: null,
          unsavedModalOpen: false,
          homeNotice: null,
        });
        void get().loadRecentProjects();
        return true;
      } catch (err) {
        set({
          homeNotice: {
            kind: "warning",
            message:
              err instanceof Error
                ? err.message
                : "Failed to create project file.",
          },
        });
        return false;
      }
    }

    // Plain-browser fallback for unit tests / preview
    const memTracks = INITIAL_TRACKS.map((t) => ({ ...t }));
    const memTl: TimelineSequence = {
      id: "tl_1",
      name: "Timeline 01",
      tracks: memTracks,
      clips: [],
      markers: [],
      playheadTicks: 0,
      durationTicks: BASE_TIMELINE_DURATION_TICKS,
      pixelsPerSecond: 40,
      selectedTrackId: "v1",
      selectedClipIds: [],
      historyPast: [],
      historyFuture: [],
    };
    set({
      view: "editor",
      currentProjectId: `proj_mem_${Date.now()}`,
      currentProjectPath: null,
      currentProjectCreatedAtMs: Date.now(),
      projectRevision: 1,
      lastSavedRevision: 1,
      projectName: name,
      aspectRatio,
      fps,
      editingProfile,
      timelines: [memTl],
      activeTimelineId: memTl.id,
      tracks: memTracks,
      mediaAssets: [],
      selectedMediaId: null,
      clips: [],
      selectedClipIds: [],
      markers: [],
      playheadTicks: 0,
      durationTicks: BASE_TIMELINE_DURATION_TICKS,
      pixelsPerSecond: 40,
      selectedTrackId: "v1",
      historyPast: [],
      historyFuture: [],
      timelineNotice: null,
      importErrors: [],
      hasUnsavedChanges: false,
      saveStatus: "saved",
      lastSaveError: null,
      saveFailureModalOpen: false,
      pendingNavigationAfterSave: null,
      unsavedModalOpen: false,
      homeNotice: null,
    });
    return true;
  },

  openProjectByPath: async (filePath) => {
    const state = get();
    // Temporary export-related project lock: reopen active export modal instead of editor
    if (
      state.exportJob &&
      state.exportJob.status === "running" &&
      state.exportJob.projectPath &&
      state.exportJob.projectPath.toLowerCase() === filePath.toLowerCase()
    ) {
      set({ activeModal: "export" });
      return false;
    }
    if (state.view === "editor" && state.hasUnsavedChanges) {
      const savedOk = await get().saveCurrentProject({ silent: true });
      if (!savedOk) {
        set({
          saveFailureModalOpen: true,
          pendingNavigationAfterSave: "open_dialog",
        });
        return false;
      }
    }
    try {
      const data = await loadProjectFile(filePath);
      const fallbackTracks =
        data.tracks.length > 0
          ? data.tracks
          : INITIAL_TRACKS.map((t) => ({ ...t }));
      const rev = data.revision ?? 1;

      // Migrate legacy single-timeline project files safely into default Timeline 01
      const loadedTimelines: TimelineSequence[] =
        data.timelines && data.timelines.length > 0
          ? data.timelines.map((tl, idx) => {
              const tlTracks =
                tl.tracks && tl.tracks.length > 0
                  ? tl.tracks
                  : INITIAL_TRACKS.map((t) => ({ ...t }));
              const tlClips = tl.clips ?? [];
              return {
                id: tl.id || `tl_${idx + 1}`,
                name: tl.name || `Timeline ${String(idx + 1).padStart(2, "0")}`,
                tracks: tlTracks,
                clips: tlClips,
                markers: tl.markers ?? [],
                playheadTicks: tl.playheadTicks ?? 0,
                durationTicks: computeNextDuration(tlClips),
                pixelsPerSecond: Math.max(
                  MIN_TIMELINE_PPS,
                  Math.min(MAX_TIMELINE_PPS, tl.pixelsPerSecond || 40)
                ),
                selectedTrackId: tlTracks[0]?.id ?? null,
                selectedClipIds: [],
                historyPast: [],
                historyFuture: [],
              };
            })
          : [
              {
                id: "tl_1",
                name: "Timeline 01",
                tracks: fallbackTracks,
                clips: data.clips ?? [],
                markers: data.markers ?? [],
                playheadTicks: data.playheadTicks ?? 0,
                durationTicks: computeNextDuration(data.clips ?? []),
                pixelsPerSecond: Math.max(
                  MIN_TIMELINE_PPS,
                  Math.min(MAX_TIMELINE_PPS, data.pixelsPerSecond || 40)
                ),
                selectedTrackId: fallbackTracks[0]?.id ?? null,
                selectedClipIds: [],
                historyPast: [],
                historyFuture: [],
              },
            ];

      const activeTl =
        loadedTimelines.find((t) => t.id === data.activeTimelineId) ??
        loadedTimelines[0];

      set({
        view: "editor",
        isPlaying: false,
        currentProjectId: data.id,
        currentProjectPath: data.filePath,
        currentProjectCreatedAtMs: data.createdAtMs,
        projectRevision: rev,
        lastSavedRevision: rev,
        projectName: data.name,
        aspectRatio: data.aspectRatio,
        fps: data.fps,
        editingProfile: data.editingProfile,
        lowMemoryMode: data.lowMemoryMode,
        timelines: loadedTimelines,
        activeTimelineId: activeTl.id,
        playheadTicks: activeTl.playheadTicks,
        pixelsPerSecond: activeTl.pixelsPerSecond,
        tracks: activeTl.tracks,
        selectedTrackId: activeTl.selectedTrackId,
        mediaAssets: data.mediaAssets ?? [],
        selectedMediaId: data.mediaAssets?.[0]?.id ?? null,
        clips: activeTl.clips,
        selectedClipIds: [],
        markers: activeTl.markers,
        durationTicks: activeTl.durationTicks,
        historyPast: [],
        historyFuture: [],
        timelineNotice: data.recoveredFromBackup
          ? {
              kind: "warning",
              message:
                "Project was automatically recovered from the latest valid backup snapshot.",
            }
          : null,
        importErrors: [],
        hasUnsavedChanges: false,
        saveStatus: "saved",
        lastSaveError: null,
        saveFailureModalOpen: false,
        pendingNavigationAfterSave: null,
        unsavedModalOpen: false,
        homeNotice: null,
      });
      void get().loadRecentProjects();
      return true;
    } catch (err) {
      set({
        homeNotice: {
          kind: "warning",
          message:
            err instanceof Error
              ? err.message
              : "Project file could not be opened.",
        },
      });
      void get().loadRecentProjects();
      return false;
    }
  },

  openProjectViaDialog: async () => {
    const state = get();
    if (state.view === "editor") {
      if (state.activeBackgroundJobs > 0) {
        set({
          timelineNotice: {
            kind: "warning",
            message:
              "Cannot open another project while an export or AI job is running.",
          },
        });
        return false;
      }
      if (state.hasUnsavedChanges) {
        const savedOk = await get().saveCurrentProject({ silent: true });
        if (!savedOk) {
          set({
            saveFailureModalOpen: true,
            pendingNavigationAfterSave: "open_dialog",
          });
          return false;
        }
      }
    }
    try {
      const path = await openProjectDialog();
      if (!path) return false;
      return get().openProjectByPath(path);
    } catch (err) {
      set({
        homeNotice: {
          kind: "warning",
          message:
            err instanceof Error
              ? err.message
              : "Failed to open project dialog.",
        },
      });
      return false;
    }
  },

  saveCurrentProject: async (options) => {
    return enqueueSave(async () => {
      const state = get();
      const targetPath = options?.targetPath ?? state.currentProjectPath ?? "";

      // Skip redundant disk writes when already saved at this revision
      if (
        !options?.force &&
        !options?.targetPath &&
        targetPath !== "" &&
        state.projectRevision === state.lastSavedRevision &&
        !state.hasUnsavedChanges
      ) {
        set({ saveStatus: "saved" });
        return true;
      }

      const targetRevision = Math.max(1, state.projectRevision);
      const firstThumb =
        state.mediaAssets.find((a) => a.thumbnailPath)?.thumbnailPath ?? null;
      const syncedTimelines = syncActiveIntoTimelines(state);
      const persistedTimelines: PersistedTimelineSequence[] = syncedTimelines.map(
        (tl) => ({
          id: tl.id,
          name: tl.name,
          tracks: tl.tracks,
          clips: tl.clips,
          markers: tl.markers,
          playheadTicks: tl.playheadTicks,
          pixelsPerSecond: tl.pixelsPerSecond,
        })
      );
      const payload: ProjectFileData = {
        schemaVersion: 1,
        revision: targetRevision,
        id: state.currentProjectId ?? `proj_${Date.now()}`,
        name: state.projectName.trim() || "Untitled Project",
        filePath: targetPath,
        aspectRatio: state.aspectRatio,
        fps: state.fps,
        editingProfile: state.editingProfile,
        lowMemoryMode: state.lowMemoryMode,
        playheadTicks: state.playheadTicks,
        pixelsPerSecond: state.pixelsPerSecond,
        tracks: state.tracks,
        mediaAssets: state.mediaAssets,
        clips: state.clips,
        markers: state.markers,
        activeTimelineId: state.activeTimelineId,
        timelines: persistedTimelines,
        thumbnailPath: firstThumb,
        createdAtMs: state.currentProjectCreatedAtMs || Date.now(),
        updatedAtMs: Date.now(),
      };

      if (!isTauriRuntime()) {
        const latest = get();
        const stillDirty = latest.projectRevision > targetRevision;
        set({
          savingProject: false,
          lastSavedRevision: targetRevision,
          hasUnsavedChanges: stillDirty,
          saveStatus: stillDirty ? "idle" : "saved",
          lastSaveError: null,
        });
        return true;
      }

      set({ savingProject: true, saveStatus: "saving", lastSaveError: null });
      try {
        const saved = await saveProjectFile(payload);
        const latest = get();
        const stillDirty = latest.projectRevision > targetRevision;
        set({
          savingProject: false,
          currentProjectId: saved.id,
          currentProjectPath: saved.filePath,
          currentProjectCreatedAtMs: saved.createdAtMs,
          lastSavedRevision: targetRevision,
          hasUnsavedChanges: stillDirty,
          saveStatus: stillDirty ? "idle" : "saved",
          lastSaveError: null,
          ...(options?.silent
            ? {}
            : {
                timelineNotice: {
                  kind: "info",
                  message: `Saved project "${saved.name}".`,
                },
              }),
        });
        void get().loadRecentProjects();
        return true;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to save project.";
        set({
          savingProject: false,
          saveStatus: "failed",
          lastSaveError: msg,
          hasUnsavedChanges: true,
          timelineNotice: {
            kind: "warning",
            message: `Save failed: ${msg}`,
          },
        });
        return false;
      }
    });
  },

  renameProject: async (filePath, newName) => {
    try {
      const summary = await renameProjectFile(filePath, newName);
      set((state) => ({
        projectName:
          state.currentProjectPath?.toLowerCase() === filePath.toLowerCase()
            ? summary.name
            : state.projectName,
        homeNotice: {
          kind: "info",
          message: `Renamed project to "${summary.name}".`,
        },
      }));
      await get().loadRecentProjects();
      return true;
    } catch (err) {
      set({
        homeNotice: {
          kind: "warning",
          message:
            err instanceof Error ? err.message : "Failed to rename project.",
        },
      });
      return false;
    }
  },

  removeFromRecent: async (filePath) => {
    await removeRecentProject(filePath);
    await get().loadRecentProjects();
  },

  deleteProjectPermanently: async (filePath) => {
    try {
      await deleteProjectFile(filePath);
      set({
        homeNotice: {
          kind: "info",
          message: "Project file permanently deleted.",
        },
      });
      await get().loadRecentProjects();
      return true;
    } catch (err) {
      set({
        homeNotice: {
          kind: "warning",
          message:
            err instanceof Error ? err.message : "Failed to delete project.",
        },
      });
      return false;
    }
  },

  requestReturnHome: async () => {
    set({ isPlaying: false });
    const state = get();
    // Allow safe navigation to Homepage during background FFmpeg export;
    // only block if some unrelated non-export background job is running.
    const exportIsRunning = state.exportJob?.status === "running";
    if (state.activeBackgroundJobs > 0 && !exportIsRunning) {
      set({
        timelineNotice: {
          kind: "warning",
          message:
            "Cannot leave editor while an export or AI processing job is active.",
        },
      });
      return false;
    }

    // Automatically save before returning to homepage (no confirmation dialog when save succeeds)
    const shouldSave =
      state.hasUnsavedChanges ||
      !state.currentProjectPath ||
      state.projectRevision > state.lastSavedRevision;

    if (shouldSave) {
      const ok = await get().saveCurrentProject({ silent: true });
      if (!ok) {
        set({
          saveFailureModalOpen: true,
          pendingNavigationAfterSave: "home",
        });
        return false;
      }
    }

    set({
      view: "home",
      selectedClipIds: [],
      unsavedModalOpen: false,
      saveFailureModalOpen: false,
      pendingNavigationAfterSave: null,
      timelineNotice: null,
      playbackTelemetry: null,
    });
    void get().loadRecentProjects();
    return true;
  },

  retrySaveAndContinue: async () => {
    const pending = get().pendingNavigationAfterSave;
    const ok = await get().saveCurrentProject({ force: true, silent: true });
    if (!ok) return false;

    set({ saveFailureModalOpen: false, pendingNavigationAfterSave: null });
    if (pending === "home") {
      set({
        view: "home",
        selectedClipIds: [],
        timelineNotice: null,
        playbackTelemetry: null,
      });
      void get().loadRecentProjects();
    } else if (pending === "open_dialog") {
      await get().openProjectViaDialog();
    } else if (pending === "new_project") {
      await get().createNewProject();
    }
    return true;
  },

  saveAsAndContinue: async () => {
    const pending = get().pendingNavigationAfterSave;
    const ok = await get().saveAsProject();
    if (!ok) return false;

    set({ saveFailureModalOpen: false, pendingNavigationAfterSave: null });
    if (pending === "home") {
      set({
        view: "home",
        selectedClipIds: [],
        timelineNotice: null,
        playbackTelemetry: null,
      });
      void get().loadRecentProjects();
    } else if (pending === "open_dialog") {
      await get().openProjectViaDialog();
    } else if (pending === "new_project") {
      await get().createNewProject();
    }
    return true;
  },

  cancelSaveFailureModal: () =>
    set({
      saveFailureModalOpen: false,
      pendingNavigationAfterSave: null,
    }),

  setActiveBackgroundJobs: (count) =>
    set({ activeBackgroundJobs: Math.max(0, Math.floor(count)) }),

  confirmSaveAndGoHome: async () => {
    const ok = await get().saveCurrentProject({ force: true });
    if (ok) {
      set({ view: "home", unsavedModalOpen: false, saveFailureModalOpen: false });
      void get().loadRecentProjects();
    }
  },

  confirmDiscardAndGoHome: () => {
    set({
      view: "home",
      unsavedModalOpen: false,
      saveFailureModalOpen: false,
      pendingNavigationAfterSave: null,
      hasUnsavedChanges: false,
      timelineNotice: null,
    });
    void get().loadRecentProjects();
  },

  cancelReturnHome: () =>
    set({ unsavedModalOpen: false, saveFailureModalOpen: false }),

  setProjectName: (name) => set({ projectName: name, hasUnsavedChanges: true }),
  setAspectRatio: (aspectRatio) =>
    set({ aspectRatio, hasUnsavedChanges: true }),
  setCustomAspectRatio: (customAspectRatio) =>
    set({ customAspectRatio, aspectRatio: "custom", hasUnsavedChanges: true }),
  setCoverSettings: (coverSettings) =>
    set({ coverSettings, hasUnsavedChanges: true }),
  setActiveExportBanner: (activeExportBanner) => set({ activeExportBanner }),
  startExportJob: (exportJob) =>
    set({
      exportJob,
      activeBackgroundJobs: 1,
      activeExportBanner: {
        timelineName: exportJob.timelineName,
        percent: exportJob.percent,
        outputType: exportJob.outputType,
        encoder: exportJob.encoder,
      },
    }),
  updateExportJobProgress: (ev) =>
    set((state) => {
      if (!state.exportJob || state.exportJob.status !== "running") return state;
      return {
        exportJob: {
          ...state.exportJob,
          percent: ev.percent,
          outputType: ev.outputType,
          encoder: ev.encoder,
          elapsedMs: ev.elapsedMs,
          fps: ev.fps,
          speed: ev.speed,
        },
        activeExportBanner: {
          timelineName: state.exportJob.timelineName,
          percent: ev.percent,
          outputType: ev.outputType,
          encoder: ev.encoder,
        },
      };
    }),
  completeExportJob: (outputs, elapsedMs) =>
    set((state) => ({
      activeBackgroundJobs: 0,
      activeExportBanner: null,
      exportJob: state.exportJob
        ? {
            ...state.exportJob,
            status: "completed",
            percent: 100,
            elapsedMs,
            outputs,
            error: null,
          }
        : null,
    })),
  failExportJob: (error, cancelled = false) =>
    set((state) => ({
      activeBackgroundJobs: 0,
      activeExportBanner: null,
      exportJob: state.exportJob
        ? {
            ...state.exportJob,
            status: cancelled ? "cancelled" : "failed",
            error: cancelled ? null : error,
          }
        : null,
    })),
  clearExportJob: () => set({ exportJob: null, activeExportBanner: null }),
  setFps: (fps) =>
    set((state) => ({
      fps,
      playheadTicks: snapTicksToFrame(state.playheadTicks, fps),
      hasUnsavedChanges: true,
    })),
  setEditingProfile: (editingProfile) =>
    set({ editingProfile, hasUnsavedChanges: true }),
  setLowMemoryMode: (lowMemoryMode) => set({ lowMemoryMode }),
  setActiveSidebar: (activeSidebar) => set({ activeSidebar, showLeftPanel: true }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab, showInspector: true }),
  setMediaViewMode: (mediaViewMode) => set({ mediaViewMode }),
  setMediaSearch: (mediaSearch) => set({ mediaSearch }),
  setMediaFilter: (mediaFilter) => set({ mediaFilter }),
  setMediaSortBy: (mediaSortBy) => set({ mediaSortBy }),
  toggleSecondarySidebar: () =>
    set((s) => {
      const nextCollapsed = !s.secondarySidebarCollapsed;
      const clampedMedia = clampMediaPanelWidth(
        s.mediaPanelWidth,
        nextCollapsed,
        s.showInspector,
        s.inspectorPanelWidth
      );
      return {
        secondarySidebarCollapsed: nextCollapsed,
        mediaPanelWidth: clampedMedia,
      };
    }),

  loadAssetRegistry: async () => {
    try {
      const data = await fetchAssetRegistry();
      set({ assetRegistry: data });
    } catch {
      // Non-fatal; defaults remain usable
    }
  },

  toggleAssetFavorite: (assetId) => {
    const reg = get().assetRegistry;
    const exists = reg.favorites.includes(assetId);
    const next: AssetRegistryData = {
      ...reg,
      favorites: exists
        ? reg.favorites.filter((id) => id !== assetId)
        : [...reg.favorites, assetId],
    };
    set({ assetRegistry: next });
    void persistAssetRegistry(next).catch(() => {});
  },

  updateAssetMetadata: (assetId, patch) => {
    const reg = get().assetRegistry;
    const prev: AssetMetadataEntry = reg.assetMeta[assetId] ?? {
      tags: [],
      licenseStatus: "not_checked",
    };
    const merged: AssetMetadataEntry = { ...prev, ...patch };
    merged.licenseStatus = resolveLicenseStatus(
      merged.licenseStatus,
      merged.licenseName,
      merged.source
    );
    const next: AssetRegistryData = {
      ...reg,
      assetMeta: { ...reg.assetMeta, [assetId]: merged },
    };
    set({ assetRegistry: next });
    void persistAssetRegistry(next).catch(() => {});
  },

  addBrandAsset: (entry) => {
    const reg = get().assetRegistry;
    const item: BrandAssetEntry = {
      ...entry,
      id: `br_${Date.now().toString(36)}_${reg.brandAssets.length + 1}`,
      createdAtMs: Date.now(),
    };
    const next: AssetRegistryData = {
      ...reg,
      brandAssets: [item, ...reg.brandAssets],
    };
    set({ assetRegistry: next });
    void persistAssetRegistry(next).catch(() => {});
  },

  removeBrandAsset: (id) => {
    const reg = get().assetRegistry;
    const next: AssetRegistryData = {
      ...reg,
      brandAssets: reg.brandAssets.filter((b) => b.id !== id),
    };
    set({ assetRegistry: next });
    void persistAssetRegistry(next).catch(() => {});
  },

  createAssetCollection: (name) => {
    const clean = name.trim();
    if (!clean) return;
    const reg = get().assetRegistry;
    const col: AssetCollection = {
      id: `col_${Date.now().toString(36)}_${reg.collections.length + 1}`,
      name: clean,
      assetIds: [],
      createdAtMs: Date.now(),
    };
    const next: AssetRegistryData = {
      ...reg,
      collections: [col, ...reg.collections],
    };
    set({ assetRegistry: next });
    void persistAssetRegistry(next).catch(() => {});
  },

  toggleAssetInCollection: (collectionId, assetId) => {
    const reg = get().assetRegistry;
    const next: AssetRegistryData = {
      ...reg,
      collections: reg.collections.map((c) => {
        if (c.id !== collectionId) return c;
        const has = c.assetIds.includes(assetId);
        return {
          ...c,
          assetIds: has
            ? c.assetIds.filter((id) => id !== assetId)
            : [...c.assetIds, assetId],
        };
      }),
    };
    set({ assetRegistry: next });
    void persistAssetRegistry(next).catch(() => {});
  },

  addCustomCategory: (kind, name) => {
    const clean = name.trim();
    if (!clean) return;
    const reg = get().assetRegistry;
    if (kind === "music") {
      if (reg.customMusicCategories.includes(clean)) return;
      const next = {
        ...reg,
        customMusicCategories: [...reg.customMusicCategories, clean],
      };
      set({ assetRegistry: next });
      void persistAssetRegistry(next).catch(() => {});
    } else {
      if (reg.customSfxCategories.includes(clean)) return;
      const next = {
        ...reg,
        customSfxCategories: [...reg.customSfxCategories, clean],
      };
      set({ assetRegistry: next });
      void persistAssetRegistry(next).catch(() => {});
    }
  },

  extractAudioFromAsset: async (assetId) => {
    const state = get();
    const asset = state.mediaAssets.find((a) => a.id === assetId);
    if (!asset || !asset.hasAudio) return false;
    set({ extractingAudioAssetId: assetId });
    try {
      const extracted = await extractAudioFromVideo(
        asset.filePath,
        state.lowMemoryMode
      );
      get().addImportedAssets([extracted]);
      set({
        extractingAudioAssetId: null,
        timelineNotice: {
          kind: "info",
          message: `Extracted audio "${extracted.fileName}" to Media Library.`,
        },
      });
      return true;
    } catch (err) {
      set({
        extractingAudioAssetId: null,
        timelineNotice: {
          kind: "warning",
          message:
            err instanceof Error ? err.message : "Audio extraction failed.",
        },
      });
      return false;
    }
  },
  toggleLeftPanel: () =>
    set((s) => {
      const next = !s.showLeftPanel;
      persistLayoutToStorage(LAYOUT_STORAGE_KEY, {
        mediaPanelWidth: s.mediaPanelWidth,
        inspectorPanelWidth: s.inspectorPanelWidth,
        timelineHeight: s.timelineHeight,
        showLeftPanel: next,
        showInspector: s.showInspector,
      });
      return { showLeftPanel: next };
    }),
  toggleInspector: () =>
    set((s) => {
      const next = !s.showInspector;
      persistLayoutToStorage(LAYOUT_STORAGE_KEY, {
        mediaPanelWidth: s.mediaPanelWidth,
        inspectorPanelWidth: s.inspectorPanelWidth,
        timelineHeight: s.timelineHeight,
        showLeftPanel: s.showLeftPanel,
        showInspector: next,
      });
      return { showInspector: next };
    }),
  toggleSafeAreas: () => set((s) => ({ showSafeAreas: !s.showSafeAreas })),
  setMediaPanelWidth: (width) =>
    set((s) => {
      const clamped = clampMediaPanelWidth(
        width,
        s.secondarySidebarCollapsed,
        s.showInspector,
        s.inspectorPanelWidth
      );
      persistLayoutToStorage(LAYOUT_STORAGE_KEY, {
        mediaPanelWidth: clamped,
        inspectorPanelWidth: s.inspectorPanelWidth,
        timelineHeight: s.timelineHeight,
        showLeftPanel: s.showLeftPanel,
        showInspector: s.showInspector,
      });
      return { mediaPanelWidth: clamped };
    }),
  setInspectorPanelWidth: (width) =>
    set((s) => {
      const clamped = clampInspectorPanelWidth(
        width,
        s.showLeftPanel,
        s.mediaPanelWidth
      );
      persistLayoutToStorage(LAYOUT_STORAGE_KEY, {
        mediaPanelWidth: s.mediaPanelWidth,
        inspectorPanelWidth: clamped,
        timelineHeight: s.timelineHeight,
        showLeftPanel: s.showLeftPanel,
        showInspector: s.showInspector,
      });
      return { inspectorPanelWidth: clamped };
    }),
  setTimelineHeight: (height) =>
    set((s) => {
      const clamped = clampTimelineHeight(height);
      persistLayoutToStorage(LAYOUT_STORAGE_KEY, {
        mediaPanelWidth: s.mediaPanelWidth,
        inspectorPanelWidth: s.inspectorPanelWidth,
        timelineHeight: clamped,
        showLeftPanel: s.showLeftPanel,
        showInspector: s.showInspector,
      });
      return { timelineHeight: clamped };
    }),
  saveWorkspaceLayout: () => {
    const s = get();
    persistLayoutToStorage(SAVED_LAYOUT_STORAGE_KEY, {
      mediaPanelWidth: s.mediaPanelWidth,
      inspectorPanelWidth: s.inspectorPanelWidth,
      timelineHeight: s.timelineHeight,
      showLeftPanel: s.showLeftPanel,
      showInspector: s.showInspector,
    });
    set({
      timelineNotice: { kind: "info", message: "Workspace layout saved." },
    });
  },
  restoreWorkspaceLayout: () => {
    const saved = loadLayoutFromStorage(SAVED_LAYOUT_STORAGE_KEY);
    if (!saved) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "No saved workspace layout found.",
        },
      });
      return;
    }
    persistLayoutToStorage(LAYOUT_STORAGE_KEY, saved);
    set({
      ...saved,
      timelineNotice: { kind: "info", message: "Workspace layout restored." },
    });
  },
  resetLayout: () => {
    persistLayoutToStorage(LAYOUT_STORAGE_KEY, DEFAULT_WORKSPACE_LAYOUT);
    set({
      ...DEFAULT_WORKSPACE_LAYOUT,
      activeSidebar: "media",
      inspectorTab: "project",
      pixelsPerSecond: 40,
      timelineNotice: { kind: "info", message: "Workspace layout reset." },
    });
  },
  setActiveModal: (activeModal) => set({ activeModal }),

  copySelectedClips: () => {
    const s = get();
    if (s.selectedClipIds.length === 0) return 0;
    const idSet = new Set(s.selectedClipIds);
    const copied = s.clips.filter((c) => idSet.has(c.id)).map((c) => ({ ...c }));
    set({
      clipboardClips: copied,
      timelineNotice: {
        kind: "info",
        message: `Copied ${copied.length} clip${copied.length > 1 ? "s" : ""}.`,
      },
    });
    return copied.length;
  },

  cutSelectedClips: () => {
    const s = get();
    if (s.selectedClipIds.length === 0) return 0;
    const idSet = new Set(s.selectedClipIds);
    const eligible = s.clips.filter(
      (c) => idSet.has(c.id) && !isClipEffectivelyLocked(c, s.tracks)
    );
    if (eligible.length === 0) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "Cannot cut locked clip(s) or clip(s) on locked track.",
        },
      });
      return 0;
    }
    const before = makeSnapshot(s);
    const eligibleIds = eligible.map((c) => c.id);
    const nextClips = s.mainTrackMagnet
      ? rippleDeleteClips(s.clips, s.tracks, eligibleIds)
      : deleteClips(s.clips, s.tracks, eligibleIds);
    set({
      clipboardClips: eligible.map((c) => ({ ...c })),
      clips: nextClips,
      selectedClipIds: [],
      inspectorTab: s.inspectorTab === "media" ? "project" : s.inspectorTab,
      durationTicks: computeNextDuration(nextClips),
      hasUnsavedChanges: true,
      historyPast: pushHistory(s.historyPast, before),
      historyFuture: [],
      timelineNotice: {
        kind: "info",
        message: `Cut ${eligible.length} clip${eligible.length > 1 ? "s" : ""}.`,
      },
    });
    return eligible.length;
  },

  pasteClipsAtPlayhead: () => {
    const s = get();
    if (s.clipboardClips.length === 0) return 0;
    const res = pasteClipsAtTicks(
      s.clips,
      s.tracks,
      s.clipboardClips,
      s.playheadTicks,
      s.fps
    );
    if (res.pastedIds.length === 0) return 0;
    const before = makeSnapshot(s);
    set({
      clips: res.clips,
      selectedClipIds: res.pastedIds,
      durationTicks: computeNextDuration(res.clips),
      hasUnsavedChanges: true,
      historyPast: pushHistory(s.historyPast, before),
      historyFuture: [],
      timelineNotice: res.notice
        ? { kind: res.autoAdjusted ? "warning" : "info", message: res.notice }
        : {
            kind: "info",
            message: `Pasted ${res.pastedIds.length} clip${res.pastedIds.length > 1 ? "s" : ""}.`,
          },
    });
    return res.pastedIds.length;
  },

  selectAllClips: () =>
    set((s) => ({
      selectedClipIds: s.clips.map((c) => c.id),
    })),

  toggleLockSelectedClips: () => {
    const s = get();
    if (s.selectedClipIds.length === 0) return;
    const idSet = new Set(s.selectedClipIds);
    const selected = s.clips.filter((c) => idSet.has(c.id));
    if (selected.length === 0) return;
    const shouldLock = selected.some((c) => !c.locked);
    const before = makeSnapshot(s);
    set({
      clips: s.clips.map((c) =>
        idSet.has(c.id) ? { ...c, locked: shouldLock } : c
      ),
      hasUnsavedChanges: true,
      historyPast: pushHistory(s.historyPast, before),
      historyFuture: [],
      timelineNotice: {
        kind: "info",
        message: shouldLock
          ? `Locked ${selected.length} clip${selected.length > 1 ? "s" : ""}.`
          : `Unlocked ${selected.length} clip${selected.length > 1 ? "s" : ""}.`,
      },
    });
  },

  toggleEnableSelectedClips: () => {
    const s = get();
    if (s.selectedClipIds.length === 0) return;
    const idSet = new Set(s.selectedClipIds);
    const unlockedIds = new Set(
      s.clips
        .filter((c) => idSet.has(c.id) && !isClipEffectivelyLocked(c, s.tracks))
        .map((c) => c.id)
    );
    if (unlockedIds.size === 0) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "Cannot enable/disable locked clip(s).",
        },
      });
      return;
    }
    const shouldEnable = s.clips.some(
      (c) => unlockedIds.has(c.id) && c.enabled === false
    );
    const before = makeSnapshot(s);
    set({
      clips: s.clips.map((c) =>
        unlockedIds.has(c.id) ? { ...c, enabled: shouldEnable } : c
      ),
      hasUnsavedChanges: true,
      historyPast: pushHistory(s.historyPast, before),
      historyFuture: [],
    });
  },

  toggleMuteSelectedClips: () => {
    const s = get();
    if (s.selectedClipIds.length === 0) return;
    const idSet = new Set(s.selectedClipIds);
    const unlockedIds = new Set(
      s.clips
        .filter((c) => idSet.has(c.id) && !isClipEffectivelyLocked(c, s.tracks))
        .map((c) => c.id)
    );
    if (unlockedIds.size === 0) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "Cannot mute/unmute locked clip(s).",
        },
      });
      return;
    }
    const shouldMute = s.clips.some((c) => unlockedIds.has(c.id) && !c.muted);
    const before = makeSnapshot(s);
    set({
      clips: s.clips.map((c) =>
        unlockedIds.has(c.id) ? { ...c, muted: shouldMute } : c
      ),
      hasUnsavedChanges: true,
      historyPast: pushHistory(s.historyPast, before),
      historyFuture: [],
    });
  },

  setSelectedClipsVolume: (volume) => {
    const s = get();
    if (s.selectedClipIds.length === 0) return;
    const clamped = Math.max(0, Math.min(1, Math.round(volume * 100) / 100));
    const idSet = new Set(s.selectedClipIds);
    const unlockedIds = new Set(
      s.clips
        .filter((c) => idSet.has(c.id) && !isClipEffectivelyLocked(c, s.tracks))
        .map((c) => c.id)
    );
    if (unlockedIds.size === 0) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "Cannot adjust volume on locked clip(s).",
        },
      });
      return;
    }
    const before = makeSnapshot(s);
    set({
      clips: s.clips.map((c) =>
        unlockedIds.has(c.id) ? { ...c, volume: clamped } : c
      ),
      hasUnsavedChanges: true,
      historyPast: pushHistory(s.historyPast, before),
      historyFuture: [],
    });
  },

  detachAudioFromSelectedClip: () => {
    const s = get();
    if (s.selectedClipIds.length !== 1) return false;
    const clip = s.clips.find((c) => c.id === s.selectedClipIds[0]);
    if (!clip) return false;
    const asset = s.mediaAssets.find((a) => a.id === clip.assetId);
    const res = detachAudioClip(
      s.clips,
      s.tracks,
      clip.id,
      Boolean(asset?.hasAudio),
      s.fps
    );
    if (!res.audioClipId) {
      set({
        timelineNotice: res.notice
          ? { kind: "warning", message: res.notice }
          : null,
      });
      return false;
    }
    const before = makeSnapshot(s);
    set({
      clips: res.clips,
      selectedClipIds: [res.audioClipId],
      durationTicks: computeNextDuration(res.clips),
      hasUnsavedChanges: true,
      historyPast: pushHistory(s.historyPast, before),
      historyFuture: [],
      timelineNotice: res.notice
        ? { kind: "info", message: res.notice }
        : null,
    });
    return true;
  },

  fitTimelineToView: (viewportWidthPx) => {
    const s = get();
    const contentEnd = getContentEndTicks(s.clips);
    set({ pixelsPerSecond: computeFitTimelinePps(contentEnd, viewportWidthPx) });
  },

  saveAsProject: async () => {
    const s = get();
    if (isTauriRuntime()) {
      try {
        const chosenPath = await saveProjectDialog(
          s.projectName.trim() || "Untitled Project"
        );
        if (!chosenPath) return false;
        return get().saveCurrentProject({ force: true, targetPath: chosenPath });
      } catch {
        return false;
      }
    }
    return get().saveCurrentProject({ force: true });
  },

  addImportedAssets: (assets, errors = []) =>
    set((state) => {
      const existingByPath = new Map(
        state.mediaAssets.map((a) => [a.filePath.toLowerCase(), a])
      );
      for (const asset of assets) {
        existingByPath.set(asset.filePath.toLowerCase(), asset);
      }
      const merged = Array.from(existingByPath.values());
      const nextSelected =
        assets.length > 0 ? assets[0].id : state.selectedMediaId;
      return {
        mediaAssets: merged,
        selectedMediaId: nextSelected,
        inspectorTab: assets.length > 0 ? "media" : state.inspectorTab,
        importErrors: errors,
        hasUnsavedChanges: assets.length > 0 ? true : state.hasUnsavedChanges,
      };
    }),

  importViaDialog: async () => {
    try {
      const paths = await openMediaDialog();
      if (paths.length === 0) return;
      await get().importMediaPaths(paths);
    } catch (err) {
      set({
        importErrors: [
          {
            filePath: "",
            fileName: "File Dialog",
            reason: err instanceof Error ? err.message : String(err),
          },
        ],
      });
    }
  },

  importMediaPaths: async (paths) => {
    if (paths.length === 0 || get().importingMedia) return;
    set({ importingMedia: true, importErrors: [] });
    try {
      const result = await importMediaFiles(paths, get().lowMemoryMode);
      get().addImportedAssets(result.imported, result.failed);
      set({ importingMedia: false });
      void get().refreshCacheStats();
      // Non-blocking background Auto Generate for eligible newly imported video assets
      const after = get();
      if (after.proxyEnabled && after.proxyAutoGenerate) {
        for (const asset of result.imported) {
          if (shouldAutoGenerateProxy(asset, after.proxyResolution)) {
            void get().generateAssetProxy(asset.id);
          }
        }
      }
    } catch (err) {
      set({
        importingMedia: false,
        importErrors: [
          {
            filePath: "",
            fileName: "Media Import",
            reason: err instanceof Error ? err.message : String(err),
          },
        ],
      });
    }
  },

  selectMedia: (selectedMediaId) =>
    set((state) => ({
      selectedMediaId,
      inspectorTab: selectedMediaId ? "media" : state.inspectorTab,
    })),

  removeMediaAsset: (id) =>
    set((state) => ({
      mediaAssets: state.mediaAssets.filter((a) => a.id !== id),
      selectedMediaId: state.selectedMediaId === id ? null : state.selectedMediaId,
    })),

  dismissImportErrors: () => set({ importErrors: [] }),

  refreshCacheStats: async () => {
    try {
      const cacheStats = await fetchCacheStats();
      set({ cacheStats });
    } catch {
      // Non-fatal in browser preview mode
    }
  },

  clearMediaCache: async () => {
    try {
      await clearThumbnailCache();
      await get().refreshCacheStats();
    } catch {
      // Non-fatal
    }
  },

  addTimeline: (name) => {
    const s = get();
    const synced = syncActiveIntoTimelines(s);
    const id = `tl_${Date.now().toString(36)}_${timelineSeqCounter++}`;
    const label = name?.trim() || nextTimelineLabel(synced);
    const created = makeDefaultTimeline(id, label);
    set({
      isPlaying: false,
      timelines: [...synced, created],
      activeTimelineId: created.id,
      tracks: created.tracks,
      clips: created.clips,
      markers: created.markers,
      playheadTicks: 0,
      durationTicks: created.durationTicks,
      pixelsPerSecond: created.pixelsPerSecond,
      selectedTrackId: created.selectedTrackId,
      selectedClipIds: [],
      historyPast: [],
      historyFuture: [],
      snapGuideTicks: null,
      inspectorTab: s.inspectorTab === "media" ? "project" : s.inspectorTab,
      hasUnsavedChanges: true,
    });
    return id;
  },

  switchTimeline: (timelineId) => {
    const s = get();
    if (timelineId === s.activeTimelineId) return;
    const synced = syncActiveIntoTimelines(s);
    const target = synced.find((t) => t.id === timelineId);
    if (!target) return;
    set({
      isPlaying: false,
      timelines: synced,
      activeTimelineId: target.id,
      tracks: target.tracks,
      clips: target.clips,
      markers: target.markers,
      playheadTicks: target.playheadTicks,
      durationTicks: target.durationTicks,
      pixelsPerSecond: target.pixelsPerSecond,
      selectedTrackId: target.selectedTrackId,
      selectedClipIds: target.selectedClipIds,
      historyPast: target.historyPast,
      historyFuture: target.historyFuture,
      snapGuideTicks: null,
      playbackTelemetry: null,
      inspectorTab:
        target.selectedClipIds.length === 0 && s.inspectorTab === "media"
          ? "project"
          : s.inspectorTab,
    });
  },

  renameTimeline: (timelineId, newName) => {
    const clean = newName.trim();
    if (!clean) return;
    set((s) => ({
      timelines: syncActiveIntoTimelines(s).map((t) =>
        t.id === timelineId ? { ...t, name: clean } : t
      ),
      hasUnsavedChanges: true,
    }));
  },

  duplicateTimeline: (timelineId) => {
    const s = get();
    const synced = syncActiveIntoTimelines(s);
    const src = synced.find((t) => t.id === timelineId);
    if (!src) return null;
    const id = `tl_${Date.now().toString(36)}_${timelineSeqCounter++}`;
    const clonedClips = src.clips.map((c, i) => ({
      ...c,
      id: `clip_${id}_${i}`,
    }));
    const clonedMarkers = src.markers.map((m, i) => ({
      ...m,
      id: `mk_${id}_${i}`,
    }));
    const dup: TimelineSequence = {
      id,
      name: `${src.name} Copy`,
      tracks: src.tracks.map((t) => ({ ...t })),
      clips: clonedClips,
      markers: clonedMarkers,
      playheadTicks: src.playheadTicks,
      durationTicks: src.durationTicks,
      pixelsPerSecond: src.pixelsPerSecond,
      selectedTrackId: src.selectedTrackId,
      selectedClipIds: [],
      historyPast: [],
      historyFuture: [],
    };
    set({
      isPlaying: false,
      timelines: [...synced, dup],
      activeTimelineId: dup.id,
      tracks: dup.tracks,
      clips: dup.clips,
      markers: dup.markers,
      playheadTicks: dup.playheadTicks,
      durationTicks: dup.durationTicks,
      pixelsPerSecond: dup.pixelsPerSecond,
      selectedTrackId: dup.selectedTrackId,
      selectedClipIds: [],
      historyPast: [],
      historyFuture: [],
      snapGuideTicks: null,
      hasUnsavedChanges: true,
    });
    return id;
  },

  deleteTimeline: (timelineId) => {
    const s = get();
    const synced = syncActiveIntoTimelines(s);
    if (synced.length <= 1) return false;
    const idx = synced.findIndex((t) => t.id === timelineId);
    if (idx === -1) return false;
    const remaining = synced.filter((t) => t.id !== timelineId);
    const nextActive =
      timelineId === s.activeTimelineId
        ? remaining[Math.max(0, idx - 1)]
        : remaining.find((t) => t.id === s.activeTimelineId) ?? remaining[0];
    set({
      isPlaying: false,
      timelines: remaining,
      activeTimelineId: nextActive.id,
      tracks: nextActive.tracks,
      clips: nextActive.clips,
      markers: nextActive.markers,
      playheadTicks: nextActive.playheadTicks,
      durationTicks: nextActive.durationTicks,
      pixelsPerSecond: nextActive.pixelsPerSecond,
      selectedTrackId: nextActive.selectedTrackId,
      selectedClipIds: nextActive.selectedClipIds,
      historyPast: nextActive.historyPast,
      historyFuture: nextActive.historyFuture,
      snapGuideTicks: null,
      hasUnsavedChanges: true,
    });
    return true;
  },

  setPlayheadTicks: (ticks) =>
    set((state) => ({
      playheadTicks: clampTicks(
        snapTicksToFrame(ticks, state.fps),
        state.durationTicks
      ),
    })),

  setPlayheadTicksLive: (ticks) =>
    set((state) => ({
      playheadTicks: clampTicks(Math.round(ticks), state.durationTicks),
    })),

  stepPlayheadFrames: (deltaFrames) =>
    set((state) => {
      const next = state.playheadTicks + deltaFrames * ticksPerFrame(state.fps);
      return {
        isPlaying: false,
        playheadTicks: clampTicks(
          snapTicksToFrame(next, state.fps),
          state.durationTicks
        ),
      };
    }),

  setIsPlaying: (isPlaying) =>
    set((state) => ({
      isPlaying,
      playheadTicks: isPlaying
        ? state.playheadTicks
        : clampTicks(snapTicksToFrame(state.playheadTicks, state.fps), state.durationTicks),
    })),

  togglePlayback: () => {
    const state = get();
    const contentEnd = getContentEndTicks(state.clips);
    if (contentEnd <= 0) {
      set({ isPlaying: false });
      return;
    }
    if (!state.isPlaying && state.playheadTicks >= contentEnd) {
      set({ playheadTicks: 0, isPlaying: true });
    } else {
      set({ isPlaying: !state.isPlaying });
    }
  },

  stopPlayback: () => set({ isPlaying: false, playheadTicks: 0 }),

  jumpToContentEnd: () =>
    set((state) => ({
      isPlaying: false,
      playheadTicks: getContentEndTicks(state.clips),
    })),

  setPreviewResolution: (previewResolution) => set({ previewResolution }),

  setProxyEnabled: (proxyEnabled) =>
    set((s) => {
      const nextMode = proxyEnabled ? s.playbackSourceMode : ("original" as const);
      saveProxySettings({
        proxyEnabled,
        proxyAutoGenerate: s.proxyAutoGenerate,
        proxyResolution: s.proxyResolution,
        proxyEncoder: s.proxyEncoder,
        proxyOutputDir: s.proxyOutputDir,
        playbackSourceMode: nextMode,
        lowMemoryMode: s.lowMemoryMode,
      });
      return { proxyEnabled, playbackSourceMode: nextMode };
    }),

  setPlaybackSourceMode: (playbackSourceMode) =>
    set((s) => {
      saveProxySettings({
        proxyEnabled: s.proxyEnabled,
        proxyAutoGenerate: s.proxyAutoGenerate,
        proxyResolution: s.proxyResolution,
        proxyEncoder: s.proxyEncoder,
        proxyOutputDir: s.proxyOutputDir,
        playbackSourceMode,
        lowMemoryMode: s.lowMemoryMode,
      });
      return { playbackSourceMode };
    }),

  setProxyResolution: (proxyResolution) =>
    set((s) => {
      saveProxySettings({
        proxyEnabled: s.proxyEnabled,
        proxyAutoGenerate: s.proxyAutoGenerate,
        proxyResolution,
        proxyEncoder: s.proxyEncoder,
        proxyOutputDir: s.proxyOutputDir,
        playbackSourceMode: s.playbackSourceMode,
        lowMemoryMode: s.lowMemoryMode,
      });
      return { proxyResolution };
    }),

  setProxyEncoder: (proxyEncoder) =>
    set((s) => {
      saveProxySettings({
        proxyEnabled: s.proxyEnabled,
        proxyAutoGenerate: s.proxyAutoGenerate,
        proxyResolution: s.proxyResolution,
        proxyEncoder,
        proxyOutputDir: s.proxyOutputDir,
        playbackSourceMode: s.playbackSourceMode,
        lowMemoryMode: s.lowMemoryMode,
      });
      return { proxyEncoder };
    }),

  setProxyOutputDir: (proxyOutputDir) =>
    set((s) => {
      const clean = proxyOutputDir.trim() || DEFAULT_PROXY_OUTPUT_DIR;
      saveProxySettings({
        proxyEnabled: s.proxyEnabled,
        proxyAutoGenerate: s.proxyAutoGenerate,
        proxyResolution: s.proxyResolution,
        proxyEncoder: s.proxyEncoder,
        proxyOutputDir: clean,
        playbackSourceMode: s.playbackSourceMode,
        lowMemoryMode: s.lowMemoryMode,
      });
      return { proxyOutputDir: clean };
    }),

  setProxyAutoGenerate: (proxyAutoGenerate) =>
    set((s) => {
      saveProxySettings({
        proxyEnabled: s.proxyEnabled,
        proxyAutoGenerate,
        proxyResolution: s.proxyResolution,
        proxyEncoder: s.proxyEncoder,
        proxyOutputDir: s.proxyOutputDir,
        playbackSourceMode: s.playbackSourceMode,
        lowMemoryMode: s.lowMemoryMode,
      });
      return { proxyAutoGenerate };
    }),

  setProxyProgress: (assetId, percent) =>
    set((state) => ({
      proxyProgress: { ...state.proxyProgress, [assetId]: percent },
    })),

  generateAssetProxy: async (assetId) => {
    const s = get();
    const asset = s.mediaAssets.find((a) => a.id === assetId);
    if (!asset || asset.mediaType !== "video") return;
    // Prevent duplicate jobs targeting the same asset ID OR source file path
    const normPath = asset.filePath.toLowerCase();
    const activeAsset = s.proxyActiveAssetId
      ? s.mediaAssets.find((a) => a.id === s.proxyActiveAssetId)
      : null;
    if (activeAsset?.filePath.toLowerCase() === normPath || s.proxyActiveAssetId === assetId) {
      return;
    }
    const alreadyQueued = s.proxyQueue.some((qid) => {
      if (qid === assetId) return true;
      const qa = s.mediaAssets.find((a) => a.id === qid);
      return qa?.filePath.toLowerCase() === normPath;
    });
    if (alreadyQueued) return;

    // Bounded single-job FIFO queue (Low RAM Mode strictly enforces 1 concurrent FFmpeg job)
    if (s.proxyActiveAssetId !== null) {
      set((state) => ({
        proxyQueue: [...state.proxyQueue, assetId],
        mediaAssets: state.mediaAssets.map((a) =>
          a.id === assetId ? { ...a, proxyStatus: "queued", proxyError: null } : a
        ),
      }));
      return;
    }

    set((state) => ({
      proxyActiveAssetId: assetId,
      proxyProgress: { ...state.proxyProgress, [assetId]: 0 },
      mediaAssets: state.mediaAssets.map((a) =>
        a.id === assetId ? { ...a, proxyStatus: "generating", proxyError: null } : a
      ),
      timelineNotice: {
        kind: "info",
        message: `Generating ${state.proxyResolution}p proxy for "${asset.fileName}"…`,
      },
    }));

    try {
      const res = await generateProxyMedia({
        assetId,
        sourcePath: asset.filePath,
        targetHeight: s.proxyResolution,
        encoderMode: s.proxyEncoder,
        outputDir: s.proxyOutputDir,
      });
      set((state) => ({
        proxyActiveAssetId: null,
        mediaAssets: state.mediaAssets.map((a) =>
          a.id === assetId
            ? {
                ...a,
                proxyPath: res.proxyPath,
                proxyStatus: "ready",
                proxyResolution: res.targetHeight as 360 | 540 | 720 | 1080,
                proxyError: null,
              }
            : a
        ),
        hasUnsavedChanges: true,
        timelineNotice: {
          kind: "info",
          message: res.reusedExisting
            ? `Reused existing ${res.targetHeight}p proxy for "${asset.fileName}".`
            : `Proxy ready (${res.targetHeight}p, ${res.encoderUsed}${res.usedCpuFallback ? " fallback" : ""}) for "${asset.fileName}".`,
        },
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const cancelled = msg.toLowerCase().includes("cancel");
      set((state) => ({
        proxyActiveAssetId: null,
        mediaAssets: state.mediaAssets.map((a) =>
          a.id === assetId
            ? {
                ...a,
                proxyStatus: cancelled ? "cancelled" : "failed",
                proxyError: cancelled ? null : msg,
              }
            : a
        ),
        timelineNotice: {
          kind: cancelled ? "info" : "warning",
          message: cancelled
            ? `Proxy generation cancelled for "${asset.fileName}".`
            : `Proxy failed: ${msg}`,
        },
      }));
    }

    // Drain next queued proxy job sequentially
    const nextId = get().proxyQueue[0];
    if (nextId) {
      set((state) => ({ proxyQueue: state.proxyQueue.slice(1) }));
      void get().generateAssetProxy(nextId);
    }
  },

  cancelAssetProxy: async () => {
    await cancelProxyGeneration();
  },

  removeAssetProxy: async (assetId) => {
    const asset = get().mediaAssets.find((a) => a.id === assetId);
    if (!asset?.proxyPath) return;
    try {
      await removeProxyFile(asset.proxyPath, get().proxyOutputDir);
      set((state) => ({
        mediaAssets: state.mediaAssets.map((a) =>
          a.id === assetId
            ? { ...a, proxyPath: null, proxyStatus: "none", proxyResolution: null, proxyError: null }
            : a
        ),
        hasUnsavedChanges: true,
        timelineNotice: {
          kind: "info",
          message: `Removed proxy for "${asset.fileName}" (original media untouched).`,
        },
      }));
    } catch (err) {
      set({
        timelineNotice: {
          kind: "warning",
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  },

  setPlaybackTelemetry: (playbackTelemetry) => set({ playbackTelemetry }),

  setPixelsPerSecond: (pps) =>
    set({
      pixelsPerSecond: roundTimelinePps(pps),
    }),

  toggleSnapping: () =>
    set((s) => ({
      snappingEnabled: !s.snappingEnabled,
      snapGuideTicks: null,
    })),

  toggleMainTrackMagnet: () =>
    set((s) => ({
      mainTrackMagnet: !s.mainTrackMagnet,
      timelineNotice: {
        kind: "info",
        message: !s.mainTrackMagnet
          ? "Timeline Magnet enabled (edits close gaps on the edited track)."
          : "Timeline Magnet disabled (intentional gaps allowed).",
      },
    })),

  toggleLinkage: () =>
    set((s) => ({
      linkageEnabled: !s.linkageEnabled,
    })),

  togglePreviewAxis: () =>
    set((s) => ({
      previewAxisEnabled: !s.previewAxisEnabled,
      hoverPreviewTicks: null,
    })),

  setHoverPreviewTicks: (ticks) => set({ hoverPreviewTicks: ticks }),

  openCoverEditor: () =>
    set({
      exportCoverRequested: true,
      activeModal: "export",
    }),

  clearCoverEditorRequest: () => set({ exportCoverRequested: false }),

  toggleAutoScrollPlayhead: () =>
    set((s) => ({
      autoScrollPlayhead: !s.autoScrollPlayhead,
    })),

  setSnapGuideTicks: (snapGuideTicks) => set({ snapGuideTicks }),

  selectTrack: (selectedTrackId) => set({ selectedTrackId }),

  addTrack: (kind) =>
    set((state) => {
      const newTrack: Track = {
        id: nextUniqueTrackId(state.tracks, kind),
        name: nextTrackName(state.tracks, kind),
        kind,
        muted: false,
        solo: false,
        locked: false,
        visible: true,
      };

      const tracks =
        kind === "video"
          ? [newTrack, ...state.tracks]
          : [...state.tracks, newTrack];

      return { tracks, selectedTrackId: newTrack.id, hasUnsavedChanges: true };
    }),

  toggleTrackMute: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, muted: !t.muted } : t
      ),
      hasUnsavedChanges: true,
    })),

  toggleTrackSolo: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, solo: !t.solo } : t
      ),
      hasUnsavedChanges: true,
    })),

  toggleTrackLock: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, locked: !t.locked } : t
      ),
      hasUnsavedChanges: true,
    })),

  toggleTrackVisible: (trackId) =>
    set((state) => ({
      tracks: state.tracks.map((t) =>
        t.id === trackId ? { ...t, visible: !t.visible } : t
      ),
      hasUnsavedChanges: true,
    })),

  selectClip: (clipId, multi = false) =>
    set((state) => {
      if (multi) {
        const exists = state.selectedClipIds.includes(clipId);
        const nextIds = exists
          ? state.selectedClipIds.filter((id) => id !== clipId)
          : [...state.selectedClipIds, clipId];
        return {
          selectedClipIds: nextIds,
          inspectorTab:
            nextIds.length === 0 && state.inspectorTab === "media"
              ? "project"
              : state.inspectorTab,
        };
      }
      const clip = state.clips.find((c) => c.id === clipId);
      return {
        selectedClipIds: [clipId],
        selectedTrackId: clip?.trackId ?? state.selectedTrackId,
        inspectorTab: "media",
      };
    }),

  clearClipSelection: () =>
    set((state) => ({
      selectedClipIds: [],
      inspectorTab:
        state.inspectorTab === "media" ? "project" : state.inspectorTab,
    })),

  dismissTimelineNotice: () => set({ timelineNotice: null }),

  placeAssetOnTimeline: (assetId, options) => {
    const state = get();
    const asset = state.mediaAssets.find((a) => a.id === assetId);
    if (!asset) return false;

    const snapThresholdTicks = Math.round(
      (10 / Math.max(10, state.pixelsPerSecond)) * TICKS_PER_SECOND
    );

    const placed = placeMediaClip(
      state.clips,
      state.tracks,
      asset,
      state.fps,
      {
        ...options,
        snap:
          options?.startTicks !== undefined
            ? {
                enabled: state.snappingEnabled,
                thresholdTicks: snapThresholdTicks,
                playheadTicks: state.playheadTicks,
                markers: state.markers,
              }
            : undefined,
      }
    );
    if (!placed) return false;

    if (placed.rejectedOverlap || !placed.placedClip) {
      set({
        timelineNotice: placed.notice
          ? { kind: "warning", message: placed.notice }
          : null,
      });
      return false;
    }

    const before = makeSnapshot(state);
    set({
      clips: placed.clips,
      selectedClipIds: [placed.placedClip.id],
      selectedTrackId: placed.placedClip.trackId,
      durationTicks: computeNextDuration(placed.clips),
      timelineNotice: placed.notice
        ? {
            kind: placed.autoAdjusted ? "warning" : "info",
            message: placed.notice,
          }
        : null,
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
    return true;
  },

  moveSelectedClips: (deltaTicks, options) => {
    const state = get();
    const baseClips = options?.baseSnapshot?.clips ?? state.clips;
    const ids =
      options?.baseSnapshot?.selectedClipIds ?? state.selectedClipIds;
    if (ids.length === 0) return;

    // Expand move target to explicit linked partners when Linkage is enabled
    let effectiveIds = ids;
    if (state.linkageEnabled) {
      const groupIds = new Set(
        baseClips
          .filter((c) => ids.includes(c.id) && c.linkGroupId)
          .map((c) => c.linkGroupId as string)
      );
      if (groupIds.size > 0) {
        const linked = baseClips.filter(
          (c) => c.linkGroupId && groupIds.has(c.linkGroupId)
        );
        const anyLinkedLocked = linked.some((c) =>
          isClipEffectivelyLocked(c, state.tracks)
        );
        if (anyLinkedLocked) {
          set({
            timelineNotice: {
              kind: "warning",
              message: "Cannot move linked clips: one or more linked clips/tracks are locked.",
            },
          });
          return;
        }
        effectiveIds = Array.from(new Set([...ids, ...linked.map((c) => c.id)]));
      }
    }

    const snapThresholdTicks = Math.round(
      (14 / Math.max(0.05, state.pixelsPerSecond)) * TICKS_PER_SECOND
    );

    const moved = moveClips(baseClips, state.tracks, effectiveIds, deltaTicks, state.fps, {
      targetTrackId: options?.targetTrackId,
      snap: {
        enabled: state.snappingEnabled,
        thresholdTicks: snapThresholdTicks,
        playheadTicks: state.playheadTicks,
        markers: state.markers,
      },
    });

    const record = options?.recordHistory ?? true;
    set({
      clips: moved.clips,
      snapGuideTicks: moved.snapGuideTicks,
      durationTicks: computeNextDuration(moved.clips),
      timelineNotice: moved.notice
        ? { kind: "warning", message: moved.notice }
        : null,
      ...(record
        ? {
            historyPast: pushHistory(
              state.historyPast,
              options?.baseSnapshot ?? makeSnapshot(state)
            ),
            historyFuture: [],
          }
        : {}),
    });
  },

  trimClipStartAt: (clipId, newStartTicks, options) => {
    const state = get();
    const baseClips = options?.baseSnapshot?.clips ?? state.clips;
    const snapThresholdTicks = Math.round(
      (14 / Math.max(0.05, state.pixelsPerSecond)) * TICKS_PER_SECOND
    );

    const trimmed = trimClipStart(
      baseClips,
      state.tracks,
      clipId,
      newStartTicks,
      state.fps,
      {
        enabled: state.snappingEnabled,
        thresholdTicks: snapThresholdTicks,
        playheadTicks: state.playheadTicks,
        markers: state.markers,
      }
    );

    const record = options?.recordHistory ?? true;
    set({
      clips: trimmed.clips,
      snapGuideTicks: trimmed.snapGuideTicks,
      durationTicks: computeNextDuration(trimmed.clips),
      timelineNotice: trimmed.overlapPrevented
        ? {
            kind: "warning",
            message: "Trim clamped at adjacent clip boundary to prevent overlap.",
          }
        : null,
      ...(record
        ? {
            historyPast: pushHistory(
              state.historyPast,
              options?.baseSnapshot ?? makeSnapshot(state)
            ),
            historyFuture: [],
          }
        : {}),
    });
  },

  trimClipEndAt: (clipId, newEndTicks, options) => {
    const state = get();
    const baseClips = options?.baseSnapshot?.clips ?? state.clips;
    const snapThresholdTicks = Math.round(
      (14 / Math.max(0.05, state.pixelsPerSecond)) * TICKS_PER_SECOND
    );

    const trimmed = trimClipEnd(
      baseClips,
      state.tracks,
      clipId,
      newEndTicks,
      state.fps,
      {
        enabled: state.snappingEnabled,
        thresholdTicks: snapThresholdTicks,
        playheadTicks: state.playheadTicks,
        markers: state.markers,
      }
    );

    const record = options?.recordHistory ?? true;
    set({
      clips: trimmed.clips,
      snapGuideTicks: trimmed.snapGuideTicks,
      durationTicks: computeNextDuration(trimmed.clips),
      timelineNotice: trimmed.overlapPrevented
        ? {
            kind: "warning",
            message: "Trim clamped at adjacent clip boundary to prevent overlap.",
          }
        : null,
      ...(record
        ? {
            historyPast: pushHistory(
              state.historyPast,
              options?.baseSnapshot ?? makeSnapshot(state)
            ),
            historyFuture: [],
          }
        : {}),
    });
  },

  commitHistorySnapshot: (beforeSnapshot) =>
    set((state) => ({
      historyPast: pushHistory(state.historyPast, beforeSnapshot),
      historyFuture: [],
      snapGuideTicks: null,
      hasUnsavedChanges: true,
    })),

  splitAtPlayhead: () => {
    const state = get();
    const res = splitClipsAtPlayhead(
      state.clips,
      state.tracks,
      state.playheadTicks,
      state.selectedClipIds,
      state.fps
    );
    if (res.splitCount === 0) return 0;

    const before = makeSnapshot(state);
    set({
      clips: res.clips,
      selectedClipIds: res.newSelectedIds,
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
    return res.splitCount;
  },

  deleteSelectedClips: () => {
    const state = get();
    if (state.selectedClipIds.length === 0) return;

    // When Timeline Magnet is ON, deleting clips closes gaps on each deleted clip's
    // own track (video, image, or audio) without shifting unrelated tracks.
    const nextClips = state.mainTrackMagnet
      ? rippleDeleteClips(state.clips, state.tracks, state.selectedClipIds)
      : deleteClips(state.clips, state.tracks, state.selectedClipIds);

    if (nextClips.length === state.clips.length) return;

    const before = makeSnapshot(state);
    set({
      clips: nextClips,
      selectedClipIds: [],
      inspectorTab:
        state.inspectorTab === "media" ? "project" : state.inspectorTab,
      durationTicks: computeNextDuration(nextClips),
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
  },

  rippleDeleteSelectedClips: () => {
    const state = get();
    if (state.selectedClipIds.length === 0) return;
    const nextClips = rippleDeleteClips(
      state.clips,
      state.tracks,
      state.selectedClipIds
    );
    if (nextClips.length === state.clips.length) return;

    const before = makeSnapshot(state);
    set({
      clips: nextClips,
      selectedClipIds: [],
      inspectorTab:
        state.inspectorTab === "media" ? "project" : state.inspectorTab,
      durationTicks: computeNextDuration(nextClips),
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
  },

  duplicateSelectedClips: () => {
    const state = get();
    if (state.selectedClipIds.length === 0) return;
    const res = duplicateClips(
      state.clips,
      state.tracks,
      state.selectedClipIds,
      state.fps
    );
    if (res.duplicatedIds.length === 0) return;

    const before = makeSnapshot(state);
    set({
      clips: res.clips,
      selectedClipIds: res.duplicatedIds,
      durationTicks: computeNextDuration(res.clips),
      timelineNotice: res.notice
        ? { kind: "info", message: res.notice }
        : null,
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
  },

  addMarkerAtPlayhead: (label) => {
    const state = get();
    const ticks = snapTicksToFrame(state.playheadTicks, state.fps);
    const before = makeSnapshot(state);
    const marker: TimelineMarker = {
      id: `mk_${Date.now().toString(36)}_${state.markers.length + 1}`,
      ticks,
      label: label ?? `M${state.markers.length + 1}`,
      color: "#f59e0b",
    };
    set({
      markers: [...state.markers, marker],
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
  },

  renameMarker: (markerId, label) => {
    const state = get();
    const clean = label.trim();
    if (!clean) return;
    const existing = state.markers.find((m) => m.id === markerId);
    if (!existing || existing.label === clean) return;
    const before = makeSnapshot(state);
    set({
      markers: state.markers.map((m) =>
        m.id === markerId ? { ...m, label: clean } : m
      ),
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
  },

  removeMarker: (markerId) => {
    const state = get();
    if (!state.markers.some((m) => m.id === markerId)) return;
    const before = makeSnapshot(state);
    set({
      markers: state.markers.filter((m) => m.id !== markerId),
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
  },

  trimLeftToPlayhead: () => {
    const state = get();
    const targetTicks = snapTicksToFrame(state.playheadTicks, state.fps);
    const candidates = state.clips.filter(
      (c) =>
        targetTicks > c.startTicks &&
        targetTicks < c.startTicks + c.durationTicks &&
        (state.selectedClipIds.length === 0 ||
          state.selectedClipIds.includes(c.id))
    );
    if (candidates.length === 0) return;
    const unlocked = candidates.filter(
      (c) => !isClipEffectivelyLocked(c, state.tracks)
    );
    if (unlocked.length === 0) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "Cannot trim left: target clip or track is locked.",
        },
      });
      return;
    }

    const before = makeSnapshot(state);
    let nextClips = state.clips;
    for (const c of unlocked) {
      const oldStart = c.startTicks;
      const res = trimClipStart(nextClips, state.tracks, c.id, targetTicks, state.fps, {
        enabled: false,
        thresholdTicks: 0,
        playheadTicks: targetTicks,
        markers: [],
      });
      nextClips = res.clips;
      if (state.mainTrackMagnet) {
        const updated = nextClips.find((x) => x.id === c.id);
        const shift = updated ? updated.startTicks - oldStart : 0;
        if (shift > 0) {
          const blockedByLock = nextClips.some(
            (x) =>
              x.trackId === c.trackId &&
              x.startTicks >= oldStart &&
              isClipEffectivelyLocked(x, state.tracks)
          );
          if (!blockedByLock) {
            nextClips = nextClips.map((x) =>
              x.trackId === c.trackId && x.startTicks >= oldStart
                ? { ...x, startTicks: Math.max(0, x.startTicks - shift) }
                : x
            );
          }
        }
      }
    }
    set({
      clips: nextClips,
      durationTicks: computeNextDuration(nextClips),
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
  },

  trimRightToPlayhead: () => {
    const state = get();
    const targetTicks = snapTicksToFrame(state.playheadTicks, state.fps);
    const candidates = state.clips.filter(
      (c) =>
        targetTicks > c.startTicks &&
        targetTicks < c.startTicks + c.durationTicks &&
        (state.selectedClipIds.length === 0 ||
          state.selectedClipIds.includes(c.id))
    );
    if (candidates.length === 0) return;
    const unlocked = candidates.filter(
      (c) => !isClipEffectivelyLocked(c, state.tracks)
    );
    if (unlocked.length === 0) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "Cannot trim right: target clip or track is locked.",
        },
      });
      return;
    }

    const before = makeSnapshot(state);
    let nextClips = state.clips;
    for (const c of unlocked) {
      const oldEnd = c.startTicks + c.durationTicks;
      const res = trimClipEnd(nextClips, state.tracks, c.id, targetTicks, state.fps, {
        enabled: false,
        thresholdTicks: 0,
        playheadTicks: targetTicks,
        markers: [],
      });
      nextClips = res.clips;
      if (state.mainTrackMagnet) {
        const updated = nextClips.find((x) => x.id === c.id);
        const newEnd = updated ? updated.startTicks + updated.durationTicks : oldEnd;
        const shift = oldEnd - newEnd;
        if (shift > 0) {
          const blockedByLock = nextClips.some(
            (x) =>
              x.trackId === c.trackId &&
              x.startTicks >= oldEnd &&
              isClipEffectivelyLocked(x, state.tracks)
          );
          if (!blockedByLock) {
            nextClips = nextClips.map((x) =>
              x.trackId === c.trackId && x.startTicks >= oldEnd
                ? { ...x, startTicks: Math.max(0, x.startTicks - shift) }
                : x
            );
          }
        }
      }
    }
    set({
      clips: nextClips,
      durationTicks: computeNextDuration(nextClips),
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
    });
  },

  linkSelectedClips: () => {
    const state = get();
    if (state.selectedClipIds.length < 2) return;
    const selected = state.clips.filter((c) =>
      state.selectedClipIds.includes(c.id)
    );
    if (selected.some((c) => isClipEffectivelyLocked(c, state.tracks))) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "Cannot link clips: one or more selected clips/tracks are locked.",
        },
      });
      return;
    }
    const groupId = `lnk_${Date.now().toString(36)}`;
    const before = makeSnapshot(state);
    set({
      clips: state.clips.map((c) =>
        state.selectedClipIds.includes(c.id)
          ? { ...c, linkGroupId: groupId }
          : c
      ),
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
      timelineNotice: {
        kind: "info",
        message: `Linked ${selected.length} clips together.`,
      },
    });
  },

  unlinkSelectedClips: () => {
    const state = get();
    const linkedSelected = state.clips.filter(
      (c) => state.selectedClipIds.includes(c.id) && c.linkGroupId
    );
    if (linkedSelected.length === 0) return;
    if (linkedSelected.some((c) => isClipEffectivelyLocked(c, state.tracks))) {
      set({
        timelineNotice: {
          kind: "warning",
          message: "Cannot unlink clips: one or more selected clips/tracks are locked.",
        },
      });
      return;
    }
    const before = makeSnapshot(state);
    set({
      clips: state.clips.map((c) =>
        state.selectedClipIds.includes(c.id)
          ? { ...c, linkGroupId: null }
          : c
      ),
      historyPast: pushHistory(state.historyPast, before),
      historyFuture: [],
      hasUnsavedChanges: true,
      timelineNotice: {
        kind: "info",
        message: `Unlinked ${linkedSelected.length} clip(s).`,
      },
    });
  },

  undo: () =>
    set((state) => {
      if (state.historyPast.length === 0) return state;
      const previous = state.historyPast[state.historyPast.length - 1];
      const current = makeSnapshot(state);
      return {
        clips: previous.clips,
        selectedClipIds: previous.selectedClipIds,
        markers: previous.markers,
        durationTicks: computeNextDuration(previous.clips),
        historyPast: state.historyPast.slice(0, -1),
        historyFuture: [current, ...state.historyFuture].slice(
          0,
          MAX_HISTORY_ENTRIES
        ),
        snapGuideTicks: null,
        hasUnsavedChanges: true,
      };
    }),

  redo: () =>
    set((state) => {
      if (state.historyFuture.length === 0) return state;
      const next = state.historyFuture[0];
      const current = makeSnapshot(state);
      return {
        clips: next.clips,
        selectedClipIds: next.selectedClipIds,
        markers: next.markers,
        durationTicks: computeNextDuration(next.clips),
        historyPast: pushHistory(state.historyPast, current),
        historyFuture: state.historyFuture.slice(1),
        snapGuideTicks: null,
        hasUnsavedChanges: true,
      };
    }),

  refreshDiagnostics: async () => {
    if (get().diagnosticsLoading) return;
    set({ diagnosticsLoading: true, diagnosticsError: null });
    try {
      const diagnostics = await fetchSystemDiagnostics();
      set({
        diagnostics,
        diagnosticsLoading: false,
        lowMemoryMode: diagnostics.recommendedLowMemoryMode
          ? true
          : get().lowMemoryMode,
      });
      void get().refreshCacheStats();
    } catch (err) {
      set({
        diagnosticsLoading: false,
        diagnosticsError: err instanceof Error ? err.message : String(err),
      });
    }
  },
};
});
