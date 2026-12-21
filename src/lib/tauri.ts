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
