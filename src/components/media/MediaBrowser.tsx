import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Film,
  FolderPlus,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Video,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { STOCK_VIDEO_CATEGORIES } from "../../config/mediaAudioCategories";
import { resolveAssetUrl, revealProjectLocation } from "../../lib/tauri";
import { formatDurationShort } from "../../lib/timebase";
import { useEditorStore } from "../../store/useEditorStore";
import type { MediaAsset, MediaFilter, MediaSortKey } from "../../types/editor";
import { ContextMenu, type ContextMenuEntry } from "../menus/ContextMenu";
import { AudioWorkspace } from "./AudioWorkspace";
import { CollapsibleNavGroup } from "./CollapsibleNavGroup";
import {
  BrandAssetsView,
  SpacesView,
  StockVideoView,
} from "./MediaWorkspaceViews";

type MediaSubSection =
  | "import_local"
  | "import_timeline"
  | "import_subprojects"
  | "yours_favorites"
  | "yours_presets"
  | "yours_brand"
  | "generate_image"
  | "generate_video"
  | "generate_dialogue"
  | "spaces_projects"
  | "spaces_exports"
  | "spaces_collections"
  | "spaces_shared"
  | "spaces_backups"
  | "stock_video";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function resolutionBadge(asset: MediaAsset): string | null {
  if (!asset.width || !asset.height) return null;
  if (asset.height >= 4320) return "8K";
  if (asset.height >= 2160) return "4K";
  if (asset.height >= 1440) return "1440p";
  if (asset.height >= 1080) return "1080p";
  if (asset.height >= 720) return "720p";
  return `${asset.width}x${asset.height}`;
}

const FILTER_OPTIONS: { id: MediaFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "video", label: "Video" },
  { id: "audio", label: "Audio" },
  { id: "image", label: "Image" },
];

export function MediaBrowser() {
  const activeSidebar = useEditorStore((s) => s.activeSidebar);
  const setActiveSidebar = useEditorStore((s) => s.setActiveSidebar);
  const secondarySidebarCollapsed = useEditorStore(
    (s) => s.secondarySidebarCollapsed
  );
  const toggleSecondarySidebar = useEditorStore(
    (s) => s.toggleSecondarySidebar
  );
  const mediaViewMode = useEditorStore((s) => s.mediaViewMode);
  const setMediaViewMode = useEditorStore((s) => s.setMediaViewMode);
  const mediaSearch = useEditorStore((s) => s.mediaSearch);
  const setMediaSearch = useEditorStore((s) => s.setMediaSearch);
  const mediaFilter = useEditorStore((s) => s.mediaFilter);
  const setMediaFilter = useEditorStore((s) => s.setMediaFilter);
  const mediaSortBy = useEditorStore((s) => s.mediaSortBy);
  const setMediaSortBy = useEditorStore((s) => s.setMediaSortBy);
  const favorites = useEditorStore((s) => s.assetRegistry.favorites);
  const toggleAssetFavorite = useEditorStore((s) => s.toggleAssetFavorite);
  const [mediaSub, setMediaSub] = useState<MediaSubSection>("import_local");
  const [stockCategory, setStockCategory] = useState<string>("All");
  const mediaPanelWidth = useEditorStore((s) => s.mediaPanelWidth);
  const [subWidth, setSubWidth] = useState(156);
  const categoryBarRef = useRef<HTMLDivElement>(null);
  const [canScrollCat, setCanScrollCat] = useState({ left: false, right: false });

  useEffect(() => {
    const el = categoryBarRef.current;
    if (!el) return;
    const sync = () => {
      setCanScrollCat({
        left: el.scrollLeft > 2,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
      });
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    el.addEventListener("scroll", sync, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", sync);
    };
  }, [mediaPanelWidth, secondarySidebarCollapsed]);

  const startSubResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = subWidth;
    const onMove = (ev: PointerEvent) => {
      setSubWidth(
        Math.max(128, Math.min(230, Math.round(startW + (ev.clientX - startX))))
      );
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const selectedMediaId = useEditorStore((s) => s.selectedMediaId);
  const selectMedia = useEditorStore((s) => s.selectMedia);
  const generateAssetProxy = useEditorStore((s) => s.generateAssetProxy);
  const cancelAssetProxy = useEditorStore((s) => s.cancelAssetProxy);
  const removeAssetProxy = useEditorStore((s) => s.removeAssetProxy);
  const proxyResolution = useEditorStore((s) => s.proxyResolution);
  const proxyProgress = useEditorStore((s) => s.proxyProgress);
  const removeMediaAsset = useEditorStore((s) => s.removeMediaAsset);
  const importingMedia = useEditorStore((s) => s.importingMedia);
  const importErrors = useEditorStore((s) => s.importErrors);
  const dismissImportErrors = useEditorStore((s) => s.dismissImportErrors);
  const importViaDialog = useEditorStore((s) => s.importViaDialog);
  const placeAssetOnTimeline = useEditorStore((s) => s.placeAssetOnTimeline);
  const clips = useEditorStore((s) => s.clips);
  const usedAssetIds = new Set(clips.map((c) => c.assetId));

  const tracks = useEditorStore((s) => s.tracks);
  const selectedTrackId = useEditorStore((s) => s.selectedTrackId);
  const selectTrack = useEditorStore((s) => s.selectTrack);
  const addTrack = useEditorStore((s) => s.addTrack);
  const diagnostics = useEditorStore((s) => s.diagnostics);
  const diagnosticsLoading = useEditorStore((s) => s.diagnosticsLoading);
  const diagnosticsError = useEditorStore((s) => s.diagnosticsError);
  const refreshDiagnostics = useEditorStore((s) => s.refreshDiagnostics);

  const [assetMenu, setAssetMenu] = useState<{
    x: number;
    y: number;
    asset: MediaAsset;
  } | null>(null);

  const query = mediaSearch.trim().toLowerCase();
  const filteredAssets = mediaAssets
    .filter((asset) => {
      if (mediaSub === "yours_favorites" && !favorites.includes(asset.id)) {
        return false;
      }
      const matchesType =
        mediaFilter === "all" || asset.mediaType === mediaFilter;
      const matchesSearch =
        !query ||
        asset.fileName.toLowerCase().includes(query) ||
        (asset.videoCodec?.toLowerCase().includes(query) ?? false) ||
        (asset.audioCodec?.toLowerCase().includes(query) ?? false);
      return matchesType && matchesSearch;
    })
    .sort((a, b) => {
      if (mediaSortBy === "duration") return b.durationSeconds - a.durationSeconds;
      if (mediaSortBy === "size") return b.fileSizeBytes - a.fileSizeBytes;
      if (mediaSortBy === "type") return a.mediaType.localeCompare(b.mediaType);
      return a.fileName.localeCompare(b.fileName);
    });

  const navBtnClass = (active: boolean) =>
    `w-full text-left px-2.5 py-1 rounded-md text-[11px] font-normal leading-snug transition-colors cursor-pointer ${
      active
        ? "bg-[#103447] text-[#28B8DD]"
        : "text-zinc-400 hover:text-zinc-200 hover:bg-[#20242B]/80"
    }`;

  const buildAssetMenuEntries = (asset: MediaAsset): ContextMenuEntry[] => {
    const entries: ContextMenuEntry[] = [
      {
        type: "item",
        id: "m-add",
        label: "Add to Timeline",
        onSelect: () => placeAssetOnTimeline(asset.id),
      },
    ];
    if (asset.mediaType === "video") {
      if (asset.proxyStatus === "generating") {
        entries.push({
          type: "item",
          id: "m-proxy-cancel",
          label: "Cancel Proxy Generation",
          onSelect: () => void cancelAssetProxy(),
        });
      } else {
        entries.push({
          type: "item",
          id: "m-proxy-gen",
          label:
            asset.proxyStatus === "ready"
              ? `Regenerate Proxy (${proxyResolution}p)`
              : asset.proxyStatus === "failed"
              ? `Retry Proxy (${proxyResolution}p)`
              : `Generate Proxy (${proxyResolution}p)`,
          onSelect: () => void generateAssetProxy(asset.id),
        });
      }
      if (asset.proxyPath) {
        entries.push({
          type: "item",
          id: "m-proxy-del",
          label: "Remove Proxy (Keep Original)",
          onSelect: () => void removeAssetProxy(asset.id),
        });
      }
    }
    entries.push(
      {
        type: "item",
        id: "m-reveal",
        label: "Open File Location",
        onSelect: () => void revealProjectLocation(asset.filePath).catch(() => {}),
      },
      { type: "separator", id: "m-sep" },
      {
        type: "item",
        id: "m-remove",
        label: "Remove from Project Library",
        danger: true,
        onSelect: () => removeMediaAsset(asset.id),
      }
    );
    return entries;
  };

  return (
    <section
      style={{ width: `${mediaPanelWidth}px` }}
      onContextMenu={(e) => e.preventDefault()}
      className="shrink-0 bg-[#12161c] border-r border-zinc-800/90 flex flex-col min-h-0"
    >
      {/* Single horizontal category navigation bar (Media | Audio) + overflow arrows + sidebar toggle */}
      <div className="h-9 shrink-0 px-1.5 border-b border-zinc-800/90 bg-[#0d1016] flex items-center gap-1">
        {canScrollCat.left && (
          <button
            type="button"
            aria-label="Scroll categories left"
            onClick={() =>
              categoryBarRef.current?.scrollBy({ left: -90, behavior: "smooth" })
            }
            className="p-0.5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        )}

        <div
          ref={categoryBarRef}
          className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            onClick={() => setActiveSidebar("media")}
            className={`shrink-0 px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
              activeSidebar !== "audio"
                ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                : "text-zinc-400 hover:text-zinc-200 border border-transparent"
            }`}
          >
            Media
          </button>
          <button
            type="button"
            onClick={() => setActiveSidebar("audio")}
            className={`shrink-0 px-2.5 py-1 rounded text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
              activeSidebar === "audio"
                ? "bg-sky-500/20 text-sky-300 border border-sky-500/40"
                : "text-zinc-400 hover:text-zinc-200 border border-transparent"
            }`}
          >
            Audio
          </button>
        </div>

        {canScrollCat.right && (
          <button
            type="button"
            aria-label="Scroll categories right"
            onClick={() =>
              categoryBarRef.current?.scrollBy({ left: 90, behavior: "smooth" })
            }
            className="p-0.5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={toggleSecondarySidebar}
          title={
            secondarySidebarCollapsed
              ? "Expand category sidebar"
              : "Collapse category sidebar"
          }
          aria-label="Toggle category sidebar"
          className="p-1 rounded text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/70 shrink-0 cursor-pointer"
        >
          {secondarySidebarCollapsed ? (
            <PanelLeftOpen className="w-3.5 h-3.5" />
          ) : (
            <PanelLeftClose className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {activeSidebar === "audio" && <AudioWorkspace />}

      {activeSidebar !== "audio" && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {!secondarySidebarCollapsed && (
            <>
              <nav
                style={{ width: `${subWidth}px` }}
                className="shrink-0 bg-[#0e1116] overflow-y-auto py-2 px-1 space-y-2"
              >
                <CollapsibleNavGroup
                  label="Import"
                  hasActiveChild={
                    mediaSub === "import_local" ||
                    mediaSub === "import_timeline" ||
                    mediaSub === "import_subprojects"
                  }
                >
                  <button
                    type="button"
                    onClick={() => setMediaSub("import_local")}
                    className={navBtnClass(mediaSub === "import_local")}
                  >
                    Media
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("import_timeline")}
                    className={navBtnClass(mediaSub === "import_timeline")}
                  >
                    Timeline
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("import_subprojects")}
                    className={navBtnClass(mediaSub === "import_subprojects")}
                  >
                    Subprojects
                  </button>
                </CollapsibleNavGroup>

                <CollapsibleNavGroup
                  label="Yours"
                  hasActiveChild={
                    mediaSub === "yours_favorites" ||
                    mediaSub === "yours_presets" ||
                    mediaSub === "yours_brand"
                  }
                >
                  <button
                    type="button"
                    onClick={() => setMediaSub("yours_favorites")}
                    className={navBtnClass(mediaSub === "yours_favorites")}
                  >
                    Favorites
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("yours_presets")}
                    className={navBtnClass(mediaSub === "yours_presets")}
                  >
                    My Presets
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("yours_brand")}
                    className={navBtnClass(mediaSub === "yours_brand")}
                  >
                    Brand Assets
                  </button>
                </CollapsibleNavGroup>

                <CollapsibleNavGroup
                  label="Generate"
                  defaultOpen={false}
                  hasActiveChild={
                    mediaSub === "generate_image" ||
                    mediaSub === "generate_video" ||
                    mediaSub === "generate_dialogue"
                  }
                >
                  <button
                    type="button"
                    onClick={() => setMediaSub("generate_image")}
                    className={navBtnClass(mediaSub === "generate_image")}
                  >
                    AI Image
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("generate_video")}
                    className={navBtnClass(mediaSub === "generate_video")}
                  >
                    AI Video
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("generate_dialogue")}
                    className={navBtnClass(mediaSub === "generate_dialogue")}
                  >
                    AI Dialogue Scene
                  </button>
                </CollapsibleNavGroup>

                <CollapsibleNavGroup
                  label="Spaces"
                  hasActiveChild={
                    mediaSub === "spaces_projects" ||
                    mediaSub === "spaces_exports" ||
                    mediaSub === "spaces_collections" ||
                    mediaSub === "spaces_shared" ||
                    mediaSub === "spaces_backups"
                  }
                >
                  <button
                    type="button"
                    onClick={() => setMediaSub("spaces_projects")}
                    className={navBtnClass(mediaSub === "spaces_projects")}
                  >
                    Projects
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("spaces_exports")}
                    className={navBtnClass(mediaSub === "spaces_exports")}
                  >
                    Exports
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("spaces_collections")}
                    className={navBtnClass(mediaSub === "spaces_collections")}
                  >
                    Collections
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("spaces_shared")}
                    className={navBtnClass(mediaSub === "spaces_shared")}
                  >
                    Shared Assets
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaSub("spaces_backups")}
                    className={navBtnClass(mediaSub === "spaces_backups")}
                  >
                    Backups
                  </button>
                </CollapsibleNavGroup>

                <CollapsibleNavGroup
                  label="Library"
                  defaultOpen={false}
                  hasActiveChild={mediaSub === "stock_video"}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMediaSub("stock_video");
                      setStockCategory("All");
                    }}
                    className={navBtnClass(
                      mediaSub === "stock_video" && stockCategory === "All"
                    )}
                  >
                    All Stock Video
                  </button>
                  {STOCK_VIDEO_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setMediaSub("stock_video");
                        setStockCategory(cat);
                      }}
                      className={navBtnClass(
                        mediaSub === "stock_video" && stockCategory === cat
                      )}
                    >
                      {cat}
                    </button>
                  ))}
                </CollapsibleNavGroup>
              </nav>

              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Media Sidebar"
                onPointerDown={startSubResize}
                className="w-1 shrink-0 cursor-col-resize bg-zinc-800/70 hover:bg-sky-500/60 transition-colors"
              />
            </>
          )}

          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
            {mediaSub === "yours_brand" ? (
              <BrandAssetsView />
            ) : mediaSub === "spaces_projects" ? (
              <SpacesView spaceKind="projects" />
            ) : mediaSub === "spaces_exports" ? (
              <SpacesView spaceKind="exports" />
            ) : mediaSub === "spaces_collections" ? (
              <SpacesView spaceKind="collections" />
            ) : mediaSub === "spaces_shared" ? (
              <SpacesView spaceKind="shared" />
            ) : mediaSub === "spaces_backups" ? (
              <SpacesView spaceKind="backups" />
            ) : mediaSub === "stock_video" ? (
              <StockVideoView category={stockCategory} />
            ) : mediaSub === "import_timeline" ? (
              <div className="p-3 text-[11px] text-zinc-400 space-y-1.5">
                <div className="font-semibold text-zinc-200">
                  Timeline Import (Stage C)
                </div>
                <p className="text-zinc-500 leading-relaxed">
                  XML, FCPXML, and AAF sequence import will be enabled once
                  each format parser is implemented and validated.
                </p>
              </div>
            ) : mediaSub === "import_subprojects" ? (
              <div className="p-3 text-[11px] text-zinc-400 space-y-1.5">
                <div className="font-semibold text-zinc-200">
                  Subprojects & Compound Clips (Stage C)
                </div>
                <p className="text-zinc-500 leading-relaxed">
                  Use the multi-timeline tabs below for independent sequences in
                  this milestone. Reusable compound clips are planned for Stage C.
                </p>
              </div>
            ) : mediaSub === "yours_presets" ? (
              <div className="p-3 text-[11px] text-zinc-400 space-y-1.5">
                <div className="font-semibold text-zinc-200">
                  My Presets (Phase 3)
                </div>
                <p className="text-zinc-500 leading-relaxed">
                  Local JSON preset storage for Speed, Animation, and Color
                  Adjustment groups will populate here in Phase 3.
                </p>
              </div>
            ) : mediaSub === "generate_image" ||
              mediaSub === "generate_video" ||
              mediaSub === "generate_dialogue" ? (
              <div className="p-3 text-[11px] text-zinc-400 space-y-1.5">
                <div className="font-semibold text-zinc-200">
                  Local AI Generation (Stage C)
                </div>
                <p className="text-zinc-500 leading-relaxed">
                  Planned for AI Image, AI Video, and AI Dialogue Scene with
                  local model benchmarking for Intel UHD Graphics + 16 GB RAM.
                  No fake generation is exposed.
                </p>
              </div>
            ) : (
        <>
          {/* Header + Import button */}
          <div className="px-2.5 py-2 border-b border-zinc-800/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300 truncate">
                {mediaSub === "yours_favorites" ? "Favorites" : "Local Media"}
              </h2>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
                {filteredAssets.length}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <select
                aria-label="Sort media"
                value={mediaSortBy}
                onChange={(e) => setMediaSortBy(e.target.value as MediaSortKey)}
                className="bg-[#0c0f13] border border-zinc-800 rounded px-1 py-0.5 text-[10px] text-zinc-300 outline-none cursor-pointer"
              >
                <option value="name">Name</option>
                <option value="duration">Dur</option>
                <option value="size">Size</option>
                <option value="type">Type</option>
              </select>
              <button
                type="button"
                onClick={() => void importViaDialog()}
                disabled={importingMedia}
                className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 disabled:opacity-50 transition-colors cursor-pointer"
                title="Import video, audio, or image files (non-destructive)"
              >
                {importingMedia ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Plus className="w-3 h-3" />
                )}
                <span>{importingMedia ? "Importing..." : "Import"}</span>
              </button>

              <button
                type="button"
                onClick={() => setMediaViewMode("grid")}
                aria-label="Grid view"
                className={`p-1 rounded cursor-pointer ${
                  mediaViewMode === "grid"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setMediaViewMode("list")}
                aria-label="List view"
                className={`p-1 rounded cursor-pointer ${
                  mediaViewMode === "list"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Search + Type Filter Pills */}
          <div className="p-2.5 border-b border-zinc-800/60 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={mediaSearch}
                onChange={(e) => setMediaSearch(e.target.value)}
                placeholder="Search name or codec..."
                className="w-full bg-[#0c0f13] border border-zinc-800 focus:border-zinc-600 rounded pl-8 pr-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 outline-none"
              />
            </div>

            <div className="flex items-center gap-1">
              {FILTER_OPTIONS.map((opt) => {
                const count =
                  opt.id === "all"
                    ? mediaAssets.length
                    : mediaAssets.filter((a) => a.mediaType === opt.id).length;
                const active = mediaFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMediaFilter(opt.id)}
                    className={`flex-1 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-zinc-800 text-zinc-100 border border-zinc-700"
                        : "text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900 border border-transparent"
                    }`}
                  >
                    {opt.label}
                    {count > 0 && (
                      <span className="ml-1 text-[10px] font-mono text-zinc-400">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Import Errors Banner */}
          {importErrors.length > 0 && (
            <div className="mx-2.5 mt-2 p-2.5 rounded bg-red-950/50 border border-red-800/60 text-[11px] text-red-200 space-y-1">
              <div className="flex items-center justify-between gap-2 font-medium">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-400" />
                  {importErrors.length} file gagal diimpor
                </span>
                <button
                  type="button"
                  onClick={dismissImportErrors}
                  aria-label="Dismiss import errors"
                  className="p-0.5 rounded hover:bg-red-900/60 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-1 text-[10px] text-red-300/90">
                {importErrors.map((err, i) => (
                  <div key={i} className="leading-snug">
                    <span className="font-mono font-semibold">{err.fileName}:</span>{" "}
                    {err.reason}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Media List / Grid or Empty Import Dropzone */}
          <div className="flex-1 min-h-0 overflow-y-auto p-2.5">
            {filteredAssets.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center gap-3 px-3">
                {mediaSub === "yours_favorites" ? (
                  <div className="w-full py-10 px-4 rounded-lg border border-dashed border-zinc-800 bg-[#0d1015] flex flex-col items-center gap-2">
                    <Star className="w-6 h-6 text-zinc-600" />
                    <span className="text-xs font-medium text-zinc-300">
                      No favorite media yet
                    </span>
                    <span className="text-[11px] text-zinc-500 leading-relaxed max-w-[210px]">
                      Click the star icon on any imported media item to pin it
                      here for quick access.
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void importViaDialog()}
                    disabled={importingMedia}
                    className="w-full py-8 px-4 rounded-lg border border-dashed border-zinc-700 hover:border-sky-500/60 bg-[#0d1015] hover:bg-[#101620] transition-colors flex flex-col items-center gap-2 cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-sky-400">
                      {importingMedia ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <FolderPlus className="w-5 h-5" />
                      )}
                    </div>
                    <span className="text-xs font-medium text-zinc-200">
                      {mediaAssets.length === 0
                        ? "Import Local Media"
                        : "No matching media"}
                    </span>
                    <span className="text-[11px] text-zinc-500 leading-relaxed max-w-[200px]">
                      {mediaAssets.length === 0
                        ? "Video, audio, or images. Original files are never modified."
                        : "Try clearing search or switching the media filter."}
                    </span>
                  </button>
                )}
              </div>
            ) : mediaViewMode === "grid" ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-2">
                {filteredAssets.map((asset) => {
                  const selected = asset.id === selectedMediaId;
                  const thumbUrl = resolveAssetUrl(asset.thumbnailPath);
                  const res = resolutionBadge(asset);
                  const inTimeline = usedAssetIds.has(asset.id);

                  return (
                    <div
                      key={asset.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-vyro-asset", asset.id);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => selectMedia(asset.id)}
                      onDoubleClick={() => placeAssetOnTimeline(asset.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        selectMedia(asset.id);
                        setAssetMenu({ x: e.clientX, y: e.clientY, asset });
                      }}
                      className={`group rounded-md overflow-hidden border transition-colors cursor-grab active:cursor-grabbing bg-[#0c0f14] ${
                        selected
                          ? "border-sky-500 ring-1 ring-sky-500/40"
                          : "border-zinc-800/90 hover:border-zinc-700"
                      }`}
                    >
                      <div className="aspect-video relative bg-[#07090d] flex items-center justify-center overflow-hidden">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={asset.fileName}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : asset.mediaType === "audio" ? (
                          <div className="flex flex-col items-center gap-1 text-emerald-400/80">
                            <Music className="w-6 h-6" />
                            <span className="text-[9px] font-mono uppercase">
                              {asset.audioCodec ?? "audio"}
                            </span>
                          </div>
                        ) : asset.mediaType === "image" ? (
                          <ImageIcon className="w-6 h-6 text-violet-400/80" />
                        ) : (
                          <Film className="w-6 h-6 text-sky-400/80" />
                        )}

                        {res && (
                          <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-black/75 text-[9px] font-mono text-zinc-200">
                            {res}
                          </span>
                        )}

                        {inTimeline && (
                          <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-sky-500/80 text-[9px] font-semibold text-white">
                            Added
                          </span>
                        )}

                        <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[9px] font-mono text-zinc-100">
                          {formatDurationShort(asset.durationSeconds)}
                        </span>

                        {asset.mediaType === "video" &&
                          asset.proxyStatus &&
                          asset.proxyStatus !== "none" && (
                            <span
                              title={asset.proxyError ?? `Proxy status: ${asset.proxyStatus}`}
                              className={`absolute top-1 left-1 px-1 py-0.5 rounded text-[8px] font-mono font-bold leading-none ${
                                asset.proxyStatus === "ready"
                                  ? "bg-[#103447]/95 text-[#28B8DD] border border-[#28B8DD]/40"
                                  : asset.proxyStatus === "generating"
                                  ? "bg-sky-950/95 text-sky-300 border border-sky-700/60"
                                  : asset.proxyStatus === "failed"
                                  ? "bg-red-950/95 text-red-300 border border-red-700/60"
                                  : "bg-zinc-900/90 text-zinc-400 border border-zinc-700/60"
                              }`}
                            >
                              {asset.proxyStatus === "ready"
                                ? `PRX ${asset.proxyResolution ?? 720}p`
                                : asset.proxyStatus === "generating"
                                ? `GEN ${Math.round(proxyProgress[asset.id] ?? 0)}%`
                                : asset.proxyStatus.toUpperCase()}
                            </span>
                          )}

                        <div className="absolute top-1 right-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleAssetFavorite(asset.id);
                            }}
                            title={
                              favorites.includes(asset.id)
                                ? "Remove from Favorites"
                                : "Add to Favorites"
                            }
                            aria-label={`Favorite ${asset.fileName}`}
                            className={`p-1 rounded bg-black/80 cursor-pointer ${
                              favorites.includes(asset.id)
                                ? "text-amber-400"
                                : "text-zinc-300 hover:text-amber-300"
                            }`}
                          >
                            <Star
                              className={`w-3 h-3 ${favorites.includes(asset.id) ? "fill-current" : ""}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              placeAssetOnTimeline(asset.id);
                            }}
                            title="Add to timeline"
                            aria-label={`Add ${asset.fileName} to timeline`}
                            className="p-1 rounded bg-sky-500/90 hover:bg-sky-400 text-zinc-950 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeMediaAsset(asset.id);
                            }}
                            title="Remove from project library (keeps original file)"
                            aria-label={`Remove ${asset.fileName}`}
                            className="p-1 rounded bg-black/80 text-zinc-300 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="px-2 py-1.5">
                        <div
                          className="text-[11px] font-medium text-zinc-200 truncate"
                          title={asset.fileName}
                        >
                          {asset.fileName}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 flex items-center justify-between">
                          <span className="uppercase">{asset.mediaType}</span>
                          <span>{formatFileSize(asset.fileSizeBytes)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1">
                {filteredAssets.map((asset) => {
                  const selected = asset.id === selectedMediaId;
                  const thumbUrl = resolveAssetUrl(asset.thumbnailPath);
                  return (
                    <div
                      key={asset.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-vyro-asset", asset.id);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => selectMedia(asset.id)}
                      onDoubleClick={() => placeAssetOnTimeline(asset.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        selectMedia(asset.id);
                        setAssetMenu({ x: e.clientX, y: e.clientY, asset });
                      }}
                      className={`group flex items-center gap-2 p-1.5 rounded border transition-colors cursor-grab active:cursor-grabbing ${
                        selected
                          ? "bg-zinc-800/90 border-sky-500/70"
                          : "bg-[#0c0f14] border-zinc-800/80 hover:border-zinc-700"
                      }`}
                    >
                      <div className="w-12 h-8 shrink-0 rounded bg-[#07090d] overflow-hidden flex items-center justify-center">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={asset.fileName}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : asset.mediaType === "audio" ? (
                          <Music className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Film className="w-3.5 h-3.5 text-sky-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div
                          className="text-[11px] font-medium text-zinc-200 truncate"
                          title={asset.fileName}
                        >
                          {asset.fileName}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500">
                          {formatDurationShort(asset.durationSeconds)} •{" "}
                          {resolutionBadge(asset) ?? asset.mediaType.toUpperCase()} •{" "}
                          {formatFileSize(asset.fileSizeBytes)}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          placeAssetOnTimeline(asset.id);
                        }}
                        title="Add to timeline"
                        className="p-1 rounded text-sky-400 hover:bg-sky-500/20 opacity-0 group-hover:opacity-100 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeMediaAsset(asset.id);
                        }}
                        title="Remove from project library"
                        className="p-1 rounded text-zinc-500 hover:text-red-300 opacity-0 group-hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
            )}
          </div>
        </div>
      )}

      {activeSidebar === "tracks" && (
        <>
          <div className="px-3 py-2.5 border-b border-zinc-800/80 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Track Manager
            </h2>
            <span className="text-[11px] font-mono text-zinc-500">
              {tracks.length} tracks
            </span>
          </div>

          <div className="p-2.5 border-b border-zinc-800/60 flex gap-2">
            <button
              type="button"
              onClick={() => addTrack("video")}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 px-2 py-1.5 text-xs font-medium text-sky-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Video
            </button>
            <button
              type="button"
              onClick={() => addTrack("audio")}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 px-2 py-1.5 text-xs font-medium text-emerald-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Audio
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {tracks.map((track) => (
              <button
                key={track.id}
                type="button"
                onClick={() => selectTrack(track.id)}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded text-xs border transition-colors cursor-pointer ${
                  selectedTrackId === track.id
                    ? "bg-zinc-800/90 border-zinc-700 text-zinc-100"
                    : "bg-zinc-900/50 border-zinc-800/70 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span className="flex items-center gap-2 font-medium">
                  {track.kind === "video" ? (
                    <Video className="w-3.5 h-3.5 text-sky-400" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  {track.name}
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  {[
                    track.muted ? "M" : null,
                    track.solo ? "S" : null,
                    track.locked ? "L" : null,
                    track.kind === "video" && !track.visible ? "H" : null,
                  ]
                    .filter(Boolean)
                    .join(" ") || "OK"}
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {activeSidebar === "diagnostics" && (
        <>
          <div className="px-3 py-2.5 border-b border-zinc-800/80 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              System Probe
            </h2>
            <button
              type="button"
              onClick={() => void refreshDiagnostics()}
              disabled={diagnosticsLoading}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 disabled:opacity-50 cursor-pointer"
              title="Re-probe hardware and FFmpeg"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${diagnosticsLoading ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            {diagnosticsError && (
              <div className="p-2.5 rounded bg-red-950/50 border border-red-800/60 text-red-200 text-[11px]">
                {diagnosticsError}
              </div>
            )}

            {diagnostics ? (
              <>
                <div className="p-2.5 rounded bg-[#0c0f13] border border-zinc-800/80 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    CPU & Memory
                  </div>
                  <div className="text-zinc-200 font-medium leading-snug">
                    {diagnostics.cpuBrand}
                  </div>
                  <div className="text-zinc-400 font-mono text-[11px]">
                    {diagnostics.physicalCores}C / {diagnostics.logicalThreads}T •{" "}
                    {(diagnostics.availableRamMb / 1024).toFixed(1)} /{" "}
                    {(diagnostics.totalRamMb / 1024).toFixed(1)} GB free
                  </div>
                </div>

                <div className="p-2.5 rounded bg-[#0c0f13] border border-zinc-800/80 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    FFmpeg & Encoders
                  </div>
                  <div className="text-zinc-200 font-mono text-[11px]">
                    {diagnostics.ffmpeg.available ? "FFmpeg Ready" : "Not Found"}
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {diagnostics.ffmpeg.hasH264Qsv && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-950/70 border border-sky-800/60 text-[10px] font-mono text-sky-300">
                        h264_qsv
                      </span>
                    )}
                    {diagnostics.ffmpeg.hasHevcQsv && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-950/70 border border-sky-800/60 text-[10px] font-mono text-sky-300">
                        hevc_qsv
                      </span>
                    )}
                    {diagnostics.ffmpeg.hasLibx264 && (
                      <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-mono text-zinc-300">
                        libx264
                      </span>
                    )}
                    {diagnostics.ffmpeg.hasLibx265 && (
                      <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-mono text-zinc-300">
                        libx265
                      </span>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <p className="text-zinc-500 text-[11px]">
                {diagnosticsLoading
                  ? "Probing hardware..."
                  : "Click refresh to inspect local hardware."}
              </p>
            )}
          </div>
        </>
      )}

      {assetMenu && (
        <ContextMenu
          x={assetMenu.x}
          y={assetMenu.y}
          entries={buildAssetMenuEntries(assetMenu.asset)}
          onClose={() => setAssetMenu(null)}
        />
      )}
    </section>
  );
}
