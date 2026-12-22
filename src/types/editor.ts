export type AppView = "home" | "editor";
export type AspectRatio =
  | "original"
  | "custom"
  | "16:9"
  | "4:3"
  | "2.35:1"
  | "2:1"
  | "1.85:1"
  | "9:16"
  | "3:4"
  | "4:5"
  | "1:1";
export type PreviewResolution = "full" | "high" | "half" | "quarter";

export interface CustomAspectRatio {
  width: number;
  height: number;
}

export interface ProjectCoverSettings {
  mode: "frame" | "image";
  frameTicks: number;
  imagePath: string | null;
  cropX: number; // -1..1 normalized offset
  cropY: number; // -1..1 normalized offset
  zoom: number;  // 1..3
}
export type FpsTimebase = 23.976 | 24 | 29.97 | 30 | 59.94 | 60;
export type EditingProfile = "performance" | "professional" | "high_res";
export type SidebarSection = "media" | "audio" | "tracks" | "diagnostics";
export type MediaSortKey = "name" | "duration" | "size" | "type";
export type LicenseStatus =
  | "verified"
  | "unknown"
  | "potential_match"
  | "not_checked";
export type AssetLibraryKind =
  | "local"
  | "stock_video"
  | "music"
  | "sfx"
  | "vyro_sound";

export interface AssetMetadataEntry {
  category?: string;
  libraryKind?: AssetLibraryKind;
  tags: string[];
  creator?: string;
  source?: string;
  licenseName?: string;
  licenseStatus: LicenseStatus;
  bpm?: number;
  mood?: string;
  collectionId?: string;
}

export interface BrandAssetEntry {
  id: string;
  kind: "logo" | "font" | "color" | "media";
  name: string;
  value: string;
  createdAtMs: number;
}

export interface AssetCollection {
  id: string;
  name: string;
  assetIds: string[];
  createdAtMs: number;
}

export interface AssetRegistryData {
  schemaVersion: number;
  favorites: string[];
  assetMeta: Record<string, AssetMetadataEntry>;
  brandAssets: BrandAssetEntry[];
  collections: AssetCollection[];
  customMusicCategories: string[];
  customSfxCategories: string[];
}

export interface SpaceEntry {
  name: string;
  filePath: string;
  sizeBytes: number;
  modifiedMs: number;
  kind: string;
}
export type InspectorTab = "media" | "project" | "details" | "hardware" | "layout";
export type TrackKind = "video" | "audio";
export type MediaType = "video" | "audio" | "image";
export type MediaFilter = "all" | MediaType;

export interface RationalTimebase {
  num: number;
  den: number;
}

export interface Track {
  id: string;
  name: string;
  kind: TrackKind;
  muted: boolean;
  solo: boolean;
  locked: boolean;
  visible: boolean;
}

export interface MediaAsset {
  id: string;
  fileName: string;
  filePath: string;
  mediaType: MediaType;
  durationTicks: number;
  durationSeconds: number;
  width: number | null;
  height: number | null;
  fpsNum: number | null;
  fpsDen: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  sampleRate: number | null;
  audioChannels: number | null;
  bitrate: number | null;
  fileSizeBytes: number;
  hasVideo: boolean;
  hasAudio: boolean;
  thumbnailPath: string | null;
  thumbnailCached: boolean;
  waveformPeaks: number[] | null;
  isVfr: boolean;
  /** Optional Phase 2B proxy metadata (never replaces authoritative `filePath` for export). */
  proxyPath?: string | null;
  proxyStatus?: "none" | "queued" | "generating" | "ready" | "failed" | "cancelled" | "stale";
  proxyResolution?: 360 | 540 | 720 | 1080 | null;
  proxyError?: string | null;
}

export type PlaybackSourceMode = "auto" | "proxy" | "original";

export interface TimelineClip {
  id: string;
  assetId: string;
  trackId: string;
  name: string;
  mediaType: MediaType;
  /** Position on the project timeline in canonical ticks (35,280,000 ticks/sec). */
  startTicks: number;
  /** Visible duration on the project timeline in canonical ticks. */
  durationTicks: number;
  /** Non-destructive trim-in offset into the source media in canonical ticks. */
  sourceInTicks: number;
  /** Total source media duration in canonical ticks. */
  sourceDurationTicks: number;
  thumbnailPath: string | null;
  waveformPeaks: number[] | null;
  isVfr: boolean;
  /** Editor-only lock: rejects edit operations without affecting playback. */
  locked?: boolean;
  /** Optional explicit clip linkage group ID (persisted with project). */
  linkGroupId?: string | null;
  /** Non-destructive visibility/playback toggle (default true). */
  enabled?: boolean;
  /** Clip-level audio mute toggle (default false). */
  muted?: boolean;
  /** Clip-level linear audio gain in [0, 1] (default 1.0). */
  volume?: number;
  /** Extensible Phase 3+ property containers (persisted when present, ignored when undefined). */
  speed?: ClipSpeedConfig;
  transform?: ClipTransformConfig;
  animation?: ClipAnimationConfig;
  colorAdjustment?: ClipColorAdjustmentConfig;
}

export interface ClipSpeedConfig {
  mode: "standard" | "curve";
  rate: number;
  preservePitch: boolean;
}

export interface ClipTransformConfig {
  scaleX: number;
  scaleY: number;
  positionX: number;
  positionY: number;
  rotationDeg: number;
  opacity: number;
}

export interface ClipAnimationConfig {
  inPresetId?: string | null;
  inDurationTicks?: number;
  outPresetId?: string | null;
  outDurationTicks?: number;
  comboPresetId?: string | null;
}

export interface ClipColorAdjustmentConfig {
  presetId?: string | null;
  lutPath?: string | null;
  lutIntensity?: number;
}

export interface WorkspaceLayout {
  mediaPanelWidth: number;
  inspectorPanelWidth: number;
  timelineHeight: number;
  showLeftPanel: boolean;
  showInspector: boolean;
}

export interface TimelineMarker {
  id: string;
  ticks: number;
  label: string;
  color: string;
}

export type PlacementPolicy = "nearest_free" | "reject" | "overwrite";

export interface TimelineNotice {
  kind: "info" | "warning";
  message: string;
}

export interface PlaybackTelemetry {
  actualFps: number;
  droppedFrames: number;
  seekLatencyMs: number;
  bufferWidth: number;
  bufferHeight: number;
  activeDecoders: number;
  hardwareHint: string;
}

export interface TimelineSnapshot {
  clips: TimelineClip[];
  selectedClipIds: string[];
  markers: TimelineMarker[];
}

export interface TimelineSequence {
  id: string;
  name: string;
  tracks: Track[];
  clips: TimelineClip[];
  markers: TimelineMarker[];
  playheadTicks: number;
  durationTicks: number;
  pixelsPerSecond: number;
  selectedTrackId: string | null;
  selectedClipIds: string[];
  historyPast: TimelineSnapshot[];
  historyFuture: TimelineSnapshot[];
}

export interface PersistedTimelineSequence {
  id: string;
  name: string;
  tracks: Track[];
  clips: TimelineClip[];
  markers: TimelineMarker[];
  playheadTicks: number;
  pixelsPerSecond: number;
}

export interface ImportError {
  filePath: string;
  fileName: string;
  reason: string;
}

export interface ImportMediaResult {
  imported: MediaAsset[];
  failed: ImportError[];
  cacheDir: string;
}

export interface CacheStats {
  cacheDir: string;
  fileCount: number;
  totalBytes: number;
}

export interface BrandIdentity {
  name: string;
  tagline: string;
  version: string;
  logoPlaceholderActive: boolean;
  offlineFirst: boolean;
}

export interface DiskReport {
  mountPoint: string;
  totalGb: number;
  freeGb: number;
}

export interface GpuReport {
  name: string;
  driverVersion: string;
}

export interface FfmpegReport {
  available: boolean;
  path: string | null;
  version: string | null;
  hwaccels: string[];
  hasH264Qsv: boolean;
  hasHevcQsv: boolean;
  hasLibx264: boolean;
  hasLibx265: boolean;
  error: string | null;
}

export type SaveStatus = "idle" | "saving" | "saved" | "failed";

export interface ProjectSummary {
  id: string;
  name: string;
  filePath: string;
  thumbnailPath: string | null;
  aspectRatio: AspectRatio;
  resolutionLabel: string;
  fps: FpsTimebase;
  timelineDurationTicks?: number;
  lastModifiedMs: number;
  exists: boolean;
}

export interface ProjectFileData {
  schemaVersion: number;
  revision?: number;
  recoveredFromBackup?: boolean;
  id: string;
  name: string;
  filePath: string;
  aspectRatio: AspectRatio;
  fps: FpsTimebase;
  editingProfile: EditingProfile;
  lowMemoryMode: boolean;
  playheadTicks: number;
  pixelsPerSecond: number;
  tracks: Track[];
  mediaAssets: MediaAsset[];
  clips: TimelineClip[];
  markers: TimelineMarker[];
  activeTimelineId?: string;
  timelines?: PersistedTimelineSequence[];
  thumbnailPath: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SystemDiagnostics {
  cpuBrand: string;
  physicalCores: number;
  logicalThreads: number;
  totalRamMb: number;
  availableRamMb: number;
  recommendedLowMemoryMode: boolean;
  gpus: GpuReport[];
  disks: DiskReport[];
  ffmpeg: FfmpegReport;
}
