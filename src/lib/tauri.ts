import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  AssetRegistryData,
  BrandIdentity,
  CacheStats,
  ImportMediaResult,
  MediaAsset,
  ProjectFileData,
  ProjectSummary,
  SpaceEntry,
  SystemDiagnostics,
} from "../types/editor";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function resolveAssetUrl(localPath: string | null): string | null {
  if (!localPath) return null;
  if (!isTauriRuntime()) return null;
  return convertFileSrc(localPath);
}

const mediaStreamUrlCache = new Map<string, string>();

export async function resolveMediaStreamUrl(
  localPath: string
): Promise<string | null> {
  if (!localPath || !isTauriRuntime()) return null;
  const cached = mediaStreamUrlCache.get(localPath);
  if (cached) return cached;
  const url = await invoke<string>("register_media_stream_url", {
    filePath: localPath,
  });
  mediaStreamUrlCache.set(localPath, url);
  return url;
}

export async function generatePreviewFallbackUrl(
  localPath: string
): Promise<string | null> {
  if (!localPath || !isTauriRuntime()) return null;
  const url = await invoke<string>("generate_preview_fallback", {
    filePath: localPath,
  });
  mediaStreamUrlCache.set(localPath, url);
  return url;
}

export async function fetchBrandIdentity(): Promise<BrandIdentity | null> {
  if (!isTauriRuntime()) return null;
  return invoke<BrandIdentity>("get_brand_identity");
}

export async function fetchSystemDiagnostics(): Promise<SystemDiagnostics> {
  if (!isTauriRuntime()) {
    throw new Error(
      "Tauri native runtime is not active (running in plain browser mode)."
    );
  }
  return invoke<SystemDiagnostics>("get_system_diagnostics");
}

export async function openMediaDialog(): Promise<string[]> {
  if (!isTauriRuntime()) {
    throw new Error("Native file dialog requires the VYRO desktop runtime.");
  }
  const selected = await open({
    title: "Import Media — VYRO",
    multiple: true,
    filters: [
      {
        name: "Supported Media",
        extensions: [
          "mp4",
          "mov",
          "mkv",
          "avi",
          "webm",
          "m4v",
          "mts",
          "ts",
          "mp3",
          "wav",
          "aac",
          "flac",
          "ogg",
          "m4a",
          "png",
          "jpg",
          "jpeg",
          "webp",
          "bmp",
          "gif",
        ],
      },
      {
        name: "All Files",
        extensions: ["*"],
      },
    ],
  });

  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function importMediaFiles(
  paths: string[],
  lowMemoryMode: boolean
): Promise<ImportMediaResult> {
  if (!isTauriRuntime()) {
    throw new Error("Media import requires the VYRO desktop runtime.");
  }
  return invoke<ImportMediaResult>("import_media_files", {
    paths,
    lowMemoryMode,
  });
}

export async function fetchCacheStats(): Promise<CacheStats> {
  if (!isTauriRuntime()) {
    throw new Error("Cache stats require the VYRO desktop runtime.");
  }
  return invoke<CacheStats>("get_thumbnail_cache_stats");
}

export async function clearThumbnailCache(): Promise<number> {
  if (!isTauriRuntime()) {
    throw new Error("Clearing cache requires the VYRO desktop runtime.");
  }
  return invoke<number>("clear_thumbnail_cache");
}

export async function openProjectDialog(): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error("Opening a project requires the VYRO desktop runtime.");
  }
  const selected = await open({
    title: "Open VYRO Project",
    multiple: false,
    filters: [
      {
        name: "VYRO Project",
        extensions: ["json", "vyro.json"],
      },
      {
        name: "All Files",
        extensions: ["*"],
      },
    ],
  });
  if (!selected) return null;
  return Array.isArray(selected) ? selected[0] ?? null : selected;
}

export async function saveProjectDialog(
  defaultFileName: string
): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error("Save As requires the VYRO desktop runtime.");
  }
  const cleanName = defaultFileName.endsWith(".vyro.json")
    ? defaultFileName
    : `${defaultFileName}.vyro.json`;
  const selected = await save({
    title: "Save VYRO Project As",
    defaultPath: cleanName,
    filters: [
      {
        name: "VYRO Project",
        extensions: ["vyro.json", "json"],
      },
    ],
  });
  return selected ?? null;
}

export async function fetchRecentProjects(): Promise<ProjectSummary[]> {
  if (!isTauriRuntime()) return [];
  return invoke<ProjectSummary[]>("list_recent_projects");
}

export async function createProjectFile(params: {
  name: string;
  aspectRatio: string;
  fps: number;
  editingProfile: string;
  lowMemoryMode: boolean;
}): Promise<ProjectFileData> {
  if (!isTauriRuntime()) {
    throw new Error("Creating projects requires the VYRO desktop runtime.");
  }
  return invoke<ProjectFileData>("create_project_file", params);
}

export async function saveProjectFile(
  data: ProjectFileData
): Promise<ProjectFileData> {
  if (!isTauriRuntime()) {
    throw new Error("Saving projects requires the VYRO desktop runtime.");
  }
  return invoke<ProjectFileData>("save_project_file", { data });
}

export async function loadProjectFile(
  filePath: string
): Promise<ProjectFileData> {
  if (!isTauriRuntime()) {
    throw new Error("Loading projects requires the VYRO desktop runtime.");
  }
  return invoke<ProjectFileData>("load_project_file", { filePath });
}

export async function renameProjectFile(
  filePath: string,
  newName: string
): Promise<ProjectSummary> {
  if (!isTauriRuntime()) {
    throw new Error("Renaming projects requires the VYRO desktop runtime.");
  }
  return invoke<ProjectSummary>("rename_project_file", { filePath, newName });
}

export async function removeRecentProject(filePath: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("remove_recent_project", { filePath });
}

export async function deleteProjectFile(filePath: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("Deleting projects requires the VYRO desktop runtime.");
  }
  return invoke<void>("delete_project_file", { filePath });
}

export async function revealProjectLocation(filePath: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("Open location requires the VYRO desktop runtime.");
  }
  return invoke<void>("open_project_location", { filePath });
}

export async function fetchAssetRegistry(): Promise<AssetRegistryData> {
  if (!isTauriRuntime()) {
    return {
      schemaVersion: 1,
      favorites: [],
      assetMeta: {},
      brandAssets: [],
      collections: [],
      customMusicCategories: [],
      customSfxCategories: [],
    };
  }
  return invoke<AssetRegistryData>("load_asset_registry");
}

export async function persistAssetRegistry(
  data: AssetRegistryData
): Promise<AssetRegistryData> {
  if (!isTauriRuntime()) return data;
  return invoke<AssetRegistryData>("save_asset_registry", { data });
}

export async function fetchSpaceEntries(
  spaceKind: string
): Promise<SpaceEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SpaceEntry[]>("list_space_entries", { spaceKind });
}

export async function extractAudioFromVideo(
  videoPath: string,
  lowMemoryMode: boolean
): Promise<MediaAsset> {
  if (!isTauriRuntime()) {
    throw new Error("Audio extraction requires the VYRO desktop runtime.");
  }
  return invoke<MediaAsset>("extract_audio_from_video", {
    videoPath,
    lowMemoryMode,
  });
}

export interface ExportProgressEvent {
  percent: number;
  outTimeSeconds: number;
  fps: number;
  speed: string;
  encoder: string;
  outputType: "video" | "audio" | "gif";
  stage: string;
  elapsedMs: number;
}

export interface ExportOutputArtifact {
  outputType: string;
  outputPath: string;
  encoderUsed: string;
  usedCpuFallback: boolean;
  fileSizeBytes: number;
}

export interface ExportResult {
  outputs: ExportOutputArtifact[];
  durationSeconds: number;
  elapsedMs: number;
}

export async function chooseExportDirectoryDialog(): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error("Folder dialog requires the VYRO desktop runtime.");
  }
  const selected = await open({
    title: "Select Export Destination Folder — VYRO",
    directory: true,
    multiple: false,
  });
  if (!selected) return null;
  return Array.isArray(selected) ? selected[0] ?? null : selected;
}

export async function chooseExportPathDialog(
  defaultFileName: string
): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error("Export dialog requires the VYRO desktop runtime.");
  }
  const clean = defaultFileName.endsWith(".mp4")
    ? defaultFileName
    : `${defaultFileName}.mp4`;
  const selected = await save({
    title: "Export Video — VYRO",
    defaultPath: `D:\\VyroDev\\media\\exports\\${clean}`,
    filters: [{ name: "MP4 Video (H.264 / AAC)", extensions: ["mp4", "mov"] }],
  });
  return selected ?? null;
}

export async function startTimelineExport(request: {
  timelineName?: string;
  video?: {
    outputPath: string;
    width: number;
    height: number;
    fps: number;
    codec: "h264" | "h265";
    format: "mp4" | "mov";
    bitrateMbps: number;
    encoderMode: "auto" | "qsv" | "cpu";
    quality: "lower" | "recommended" | "higher" | "custom";
  } | null;
  audio?: {
    outputPath: string;
    format: "mp3" | "wav" | "aac" | "flac";
    bitrateKbps: number;
    sampleRate: number;
  } | null;
  gif?: {
    outputPath: string;
    width: number;
    height: number;
    fps: number;
  } | null;
  tracks: { id: string; kind: string; muted: boolean; solo: boolean; visible: boolean }[];
  clips: {
    id: string;
    assetId: string;
    trackId: string;
    mediaType: string;
    startTicks: number;
    durationTicks: number;
    sourceInTicks: number;
    enabled?: boolean;
    muted?: boolean;
    volume?: number;
  }[];
  assets: { id: string; filePath: string; mediaType: string; hasAudio: boolean }[];
}): Promise<ExportResult> {
  if (!isTauriRuntime()) {
    throw new Error("Export requires the VYRO desktop runtime.");
  }
  return invoke<ExportResult>("export_timeline_video", { request });
}

export async function exportCoverFrame(params: {
  sourcePath: string;
  seekSeconds: number;
  outputPath: string;
}): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("Cover export requires the VYRO desktop runtime.");
  }
  return invoke<string>("export_cover_frame", params);
}

export async function cancelTimelineExport(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("cancel_timeline_export");
}

export interface ProxyResult {
  proxyKey: string;
  proxyPath: string;
  targetHeight: number;
  encoderUsed: string;
  usedCpuFallback: boolean;
  reusedExisting: boolean;
  fileSizeBytes: number;
  durationSeconds: number;
  elapsedMs: number;
}

export interface ProxyProgressEvent {
  assetId: string;
  percent: number;
  encoder: string;
  elapsedMs: number;
}

export async function generateProxyMedia(request: {
  assetId?: string;
  sourcePath: string;
  targetHeight: 360 | 540 | 720 | 1080;
  encoderMode: "auto" | "qsv" | "cpu";
  outputDir?: string | null;
}): Promise<ProxyResult> {
  if (!isTauriRuntime()) {
    throw new Error("Proxy generation requires the VYRO desktop runtime.");
  }
  return invoke<ProxyResult>("generate_proxy_media", { request });
}

export async function cancelProxyGeneration(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("cancel_proxy_generation");
}

export async function removeProxyFile(
  proxyPath: string,
  allowedDir?: string | null
): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("remove_proxy_file", {
    proxyPath,
    allowedDir: allowedDir ?? null,
  });
}
