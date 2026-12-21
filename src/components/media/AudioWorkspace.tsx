import {
  CheckCircle2,
  FolderPlus,
  HelpCircle,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Search,
  ShieldAlert,
  Star,
  Volume2,
  Waves,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_MUSIC_CATEGORIES,
  DEFAULT_SFX_CATEGORIES,
  LICENSE_STATUS_LABEL,
} from "../../config/mediaAudioCategories";
import { resolveAssetUrl, resolveMediaStreamUrl } from "../../lib/tauri";
import { formatDurationShort } from "../../lib/timebase";
import { useEditorStore } from "../../store/useEditorStore";
import type { LicenseStatus, MediaAsset } from "../../types/editor";
import { CollapsibleNavGroup } from "./CollapsibleNavGroup";

type AudioSection =
  | "import_local"
  | "import_extract"
  | "yours_favorites"
  | "generate"
  | "music_library"
  | "sfx_library"
  | "license_checker";

type FavAudioTab = "music" | "sfx" | "vyro_sound";

export function AudioWorkspace() {
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const importViaDialog = useEditorStore((s) => s.importViaDialog);
  const importingMedia = useEditorStore((s) => s.importingMedia);
  const placeAssetOnTimeline = useEditorStore((s) => s.placeAssetOnTimeline);
  const secondarySidebarCollapsed = useEditorStore(
    (s) => s.secondarySidebarCollapsed
  );
  const assetRegistry = useEditorStore((s) => s.assetRegistry);
  const toggleAssetFavorite = useEditorStore((s) => s.toggleAssetFavorite);
  const updateAssetMetadata = useEditorStore((s) => s.updateAssetMetadata);
  const addCustomCategory = useEditorStore((s) => s.addCustomCategory);
  const extractAudioFromAsset = useEditorStore((s) => s.extractAudioFromAsset);
  const extractingAudioAssetId = useEditorStore(
    (s) => s.extractingAudioAssetId
  );

  const [subWidth, setSubWidth] = useState(156);
  const [section, setSection] = useState<AudioSection>("import_local");
  const [favTab, setFavTab] = useState<FavAudioTab>("music");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "duration">("name");
  const [newCategoryDraft, setNewCategoryDraft] = useState("");
  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
        audioRef.current = null;
      }
    };
  }, []);

  const startSubResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = subWidth;
    const onMove = (ev: PointerEvent) => {
      setSubWidth(Math.max(128, Math.min(230, Math.round(startW + (ev.clientX - startX)))));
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

  const togglePreview = async (asset: MediaAsset) => {
    if (previewId === asset.id) {
      audioRef.current?.pause();
      setPreviewId(null);
      return;
    }
    try {
      const url =
        (await resolveMediaStreamUrl(asset.filePath).catch(() => null)) ??
        resolveAssetUrl(asset.filePath);
      if (!url) return;
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.onended = () => setPreviewId(null);
      }
      audioRef.current.pause();
      audioRef.current.src = url;
      await audioRef.current.play();
      setPreviewId(asset.id);
    } catch {
      setPreviewId(null);
    }
  };

  const audioAssets = mediaAssets.filter((a) => a.mediaType === "audio");
  const videoWithAudio = mediaAssets.filter(
    (a) => a.mediaType === "video" && a.hasAudio
  );

  const musicCategories = [
    ...DEFAULT_MUSIC_CATEGORIES,
    ...assetRegistry.customMusicCategories,
  ];
  const sfxCategories = [
    ...DEFAULT_SFX_CATEGORIES,
    ...assetRegistry.customSfxCategories,
  ];

  const q = search.trim().toLowerCase();
  const matchesQuery = (asset: MediaAsset) => {
    if (!q) return true;
    const meta = assetRegistry.assetMeta[asset.id];
    return (
      asset.fileName.toLowerCase().includes(q) ||
      (meta?.creator?.toLowerCase().includes(q) ?? false) ||
      (meta?.category?.toLowerCase().includes(q) ?? false) ||
      (meta?.mood?.toLowerCase().includes(q) ?? false)
    );
  };

  const shownAudio = audioAssets
    .filter((a) => {
      if (!matchesQuery(a)) return false;
      const meta = assetRegistry.assetMeta[a.id];
      const isFav = assetRegistry.favorites.includes(a.id);
      if (section === "yours_favorites") {
        if (!isFav) return false;
        if (favTab === "vyro_sound") return meta?.libraryKind === "vyro_sound";
        return meta?.libraryKind === favTab;
      }
      if (section === "music_library") {
        return (
          meta?.libraryKind === "music" &&
          (selectedCategory === "All" || meta?.category === selectedCategory)
        );
      }
      if (section === "sfx_library") {
        return (
          meta?.libraryKind === "sfx" &&
          (selectedCategory === "All" || meta?.category === selectedCategory)
        );
      }
      return true;
    })
    .sort((a, b) =>
      sortBy === "duration"
        ? b.durationSeconds - a.durationSeconds
        : a.fileName.localeCompare(b.fileName)
    );

  const navBtnClass = (active: boolean) =>
    `w-full text-left px-2.5 py-1 rounded-md text-[11px] font-normal leading-snug transition-colors cursor-pointer ${
      active
        ? "bg-[#103447] text-[#28B8DD]"
        : "text-zinc-400 hover:text-zinc-200 hover:bg-[#20242B]/80"
    }`;

  const renderAudioRow = (asset: MediaAsset) => {
    const meta = assetRegistry.assetMeta[asset.id];
    const isFav = assetRegistry.favorites.includes(asset.id);
    const isPlaying = previewId === asset.id;
    const status: LicenseStatus = meta?.licenseStatus ?? "not_checked";

    return (
      <div
        key={asset.id}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("application/x-vyro-asset", asset.id);
          e.dataTransfer.effectAllowed = "copy";
        }}
        className="p-2 rounded bg-[#0c0f14] border border-zinc-800/80 hover:border-zinc-700 space-y-1.5"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void togglePreview(asset)}
            aria-label={isPlaying ? "Pause preview" : "Preview audio"}
            className={`w-6 h-6 shrink-0 rounded flex items-center justify-center cursor-pointer ${
              isPlaying
                ? "bg-sky-500 text-zinc-950"
                : "bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-emerald-400"
            }`}
          >
            {isPlaying ? (
              <Pause className="w-3 h-3 fill-current" />
            ) : (
              <Play className="w-3 h-3 fill-current ml-0.5" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div
              className="text-[11px] font-medium text-zinc-200 truncate"
              title={asset.fileName}
            >
              {asset.fileName}
            </div>
            <div className="text-[10px] font-mono text-zinc-500 flex items-center gap-1.5 truncate">
              <span>{formatDurationShort(asset.durationSeconds)}</span>
              {meta?.category && <span>• {meta.category}</span>}
              {meta?.bpm ? <span>• {meta.bpm} BPM</span> : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => toggleAssetFavorite(asset.id)}
            aria-label={isFav ? "Remove favorite" : "Add favorite"}
            className={`p-1 rounded cursor-pointer ${
              isFav ? "text-amber-400" : "text-zinc-600 hover:text-zinc-300"
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${isFav ? "fill-current" : ""}`} />
          </button>

          <button
            type="button"
            onClick={() => placeAssetOnTimeline(asset.id)}
            title="Add to timeline"
            className="p-1 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {asset.waveformPeaks && asset.waveformPeaks.length > 0 && (
          <svg
            viewBox={`0 0 ${Math.min(64, asset.waveformPeaks.length)} 14`}
            preserveAspectRatio="none"
            className="w-full h-3 opacity-75"
          >
            {asset.waveformPeaks.slice(0, 64).map((p, i) => {
              const h = Math.max(1, p * 12);
              return (
                <rect
                  key={i}
                  x={i}
                  y={(14 - h) / 2}
                  width={0.72}
                  height={h}
                  fill="rgb(52 211 153 / 0.85)"
                />
              );
            })}
          </svg>
        )}

        <div className="flex items-center justify-between text-[10px]">
          <span
            className={`inline-flex items-center gap-1 ${
              status === "verified"
                ? "text-emerald-400"
                : status === "potential_match"
                  ? "text-red-300"
                  : status === "unknown"
                    ? "text-amber-300"
                    : "text-zinc-500"
            }`}
          >
            {status === "verified" ? (
              <CheckCircle2 className="w-3 h-3" />
            ) : status === "potential_match" ? (
              <ShieldAlert className="w-3 h-3" />
            ) : (
              <HelpCircle className="w-3 h-3" />
            )}
            {LICENSE_STATUS_LABEL[status]}
          </span>
          <button
            type="button"
            onClick={() =>
              setEditingMetaId(editingMetaId === asset.id ? null : asset.id)
            }
            className="text-zinc-400 hover:text-sky-300 cursor-pointer"
          >
            {editingMetaId === asset.id ? "Done" : "Metadata"}
          </button>
        </div>

        {editingMetaId === asset.id && (
          <div className="pt-2 border-t border-zinc-800/80 space-y-1.5 text-[10px]">
            <div className="grid grid-cols-2 gap-1">
              <select
                value={meta?.libraryKind ?? "local"}
                onChange={(e) =>
                  updateAssetMetadata(asset.id, {
                    libraryKind: e.target.value as
                      | "local"
                      | "music"
                      | "sfx"
                      | "vyro_sound",
                  })
                }
                className="bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
              >
                <option value="local">Local Audio</option>
                <option value="music">Music</option>
                <option value="sfx">Sound Effects</option>
                <option value="vyro_sound">VYRO Sound</option>
              </select>
              <select
                value={meta?.licenseStatus ?? "not_checked"}
                onChange={(e) =>
                  updateAssetMetadata(asset.id, {
                    licenseStatus: e.target.value as LicenseStatus,
                  })
                }
                className="bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
              >
                <option value="not_checked">Not Checked</option>
                <option value="unknown">Unknown License</option>
                <option value="verified">License Verified</option>
                <option value="potential_match">Potential Match</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Category (e.g. Vlog, Swooshes)"
              value={meta?.category ?? ""}
              onChange={(e) =>
                updateAssetMetadata(asset.id, { category: e.target.value })
              }
              className="w-full bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
            />
            <div className="grid grid-cols-2 gap-1">
              <input
                type="text"
                placeholder="Creator"
                value={meta?.creator ?? ""}
                onChange={(e) =>
                  updateAssetMetadata(asset.id, { creator: e.target.value })
                }
                className="bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
              />
              <input
                type="number"
                placeholder="BPM"
                value={meta?.bpm ?? ""}
                onChange={(e) =>
                  updateAssetMetadata(asset.id, {
                    bpm: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
                className="bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
              />
            </div>
            <input
              type="text"
              placeholder="Source / File reference (required for Verified)"
              value={meta?.source ?? ""}
              onChange={(e) =>
                updateAssetMetadata(asset.id, { source: e.target.value })
              }
              className="w-full bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
            />
            <input
              type="text"
              placeholder="License name (e.g. CC-BY 4.0, Own Work)"
              value={meta?.licenseName ?? ""}
              onChange={(e) =>
                updateAssetMetadata(asset.id, { licenseName: e.target.value })
              }
              className="w-full bg-[#090c10] border border-zinc-800 rounded px-1.5 py-1 text-zinc-200 outline-none"
            />
          </div>
        )}
      </div>
    );
  };

  return (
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
                section === "import_local" || section === "import_extract"
              }
            >
              <button
                type="button"
                onClick={() => setSection("import_local")}
                className={navBtnClass(section === "import_local")}
              >
                Local Audio
              </button>
              <button
                type="button"
                onClick={() => setSection("import_extract")}
                className={navBtnClass(section === "import_extract")}
              >
                Extract Audio
              </button>
            </CollapsibleNavGroup>

            <CollapsibleNavGroup
              label="Yours"
              hasActiveChild={section === "yours_favorites"}
            >
              <button
                type="button"
                onClick={() => setSection("yours_favorites")}
                className={navBtnClass(section === "yours_favorites")}
              >
                Favorites
              </button>
            </CollapsibleNavGroup>

            <CollapsibleNavGroup
              label="Generate"
              defaultOpen={false}
              hasActiveChild={section === "generate"}
            >
              <button
                type="button"
                onClick={() => setSection("generate")}
                className={navBtnClass(section === "generate")}
              >
                Audio Generator
              </button>
            </CollapsibleNavGroup>

            <CollapsibleNavGroup
              label="Music"
              defaultOpen={false}
              hasActiveChild={section === "music_library"}
            >
              <button
                type="button"
                onClick={() => {
                  setSection("music_library");
                  setSelectedCategory("All");
                }}
                className={navBtnClass(
                  section === "music_library" && selectedCategory === "All"
                )}
              >
                All Music
              </button>
              {musicCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSection("music_library");
                    setSelectedCategory(cat);
                  }}
                  className={navBtnClass(
                    section === "music_library" && selectedCategory === cat
                  )}
                >
                  {cat}
                </button>
              ))}
            </CollapsibleNavGroup>

            <CollapsibleNavGroup
              label="Sound Effects"
              defaultOpen={false}
              hasActiveChild={section === "sfx_library"}
            >
              <button
                type="button"
                onClick={() => {
                  setSection("sfx_library");
                  setSelectedCategory("All");
                }}
                className={navBtnClass(
                  section === "sfx_library" && selectedCategory === "All"
                )}
              >
                All Sound Effects
              </button>
              {sfxCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSection("sfx_library");
                    setSelectedCategory(cat);
                  }}
                  className={navBtnClass(
                    section === "sfx_library" && selectedCategory === cat
                  )}
                >
                  {cat}
                </button>
              ))}
            </CollapsibleNavGroup>

            <CollapsibleNavGroup
              label="Copyright"
              hasActiveChild={section === "license_checker"}
            >
              <button
                type="button"
                onClick={() => setSection("license_checker")}
                className={navBtnClass(section === "license_checker")}
              >
                License Checker
              </button>
            </CollapsibleNavGroup>
          </nav>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Audio Sidebar"
            onPointerDown={startSubResize}
            className="w-1 shrink-0 cursor-col-resize bg-zinc-800/70 hover:bg-sky-500/60 transition-colors"
          />
        </>
      )}

      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {section === "import_extract" ? (
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            <div className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5">
              <Waves className="w-3.5 h-3.5 text-emerald-400" />
              Extract Audio from Video
            </div>
            {videoWithAudio.length === 0 ? (
              <div className="py-10 px-4 rounded-lg border border-dashed border-zinc-800 bg-[#0d1015] text-[11px] text-zinc-500 text-center">
                Import a video with an audio stream first to extract its audio
                track via FFmpeg.
              </div>
            ) : (
              videoWithAudio.map((v) => {
                const busy = extractingAudioAssetId === v.id;
                return (
                  <div
                    key={v.id}
                    className="p-2.5 rounded bg-[#0c0f14] border border-zinc-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-zinc-200 truncate">
                        {v.fileName}
                      </div>
                      <div className="text-[10px] font-mono text-zinc-500">
                        {v.audioCodec ?? "audio"} • {v.sampleRate ?? "?"} Hz
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void extractAudioFromAsset(v.id)}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-500/40 text-[10px] font-medium text-sky-200 disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Volume2 className="w-3 h-3" />
                      )}
                      {busy ? "Extracting..." : "Extract"}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : section === "generate" ? (
          <div className="flex-1 overflow-y-auto p-3 text-[11px]">
            <div className="p-3.5 rounded-lg bg-[#0c0f14] border border-zinc-800 space-y-1.5">
              <div className="font-semibold text-zinc-200">
                Audio Generator (Planned — Stage C)
              </div>
              <p className="text-zinc-500 leading-relaxed">
                Reserved for offline Text to Music, Text to Sound Effects, Local
                TTS, Ambient Sound, Video to Audio, and Authorized Reference
                Voice after local model benchmarking for Intel UHD Graphics and
                16 GB RAM.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Compact Toolbar above content area */}
            <div className="p-2.5 border-b border-zinc-800/70 space-y-2">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search title, creator, mood..."
                    className="w-full bg-[#0c0f13] border border-zinc-800 focus:border-zinc-600 rounded pl-6 pr-2 py-1 text-[11px] text-zinc-200 outline-none"
                  />
                </div>
                <select
                  aria-label="Sort audio"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as "name" | "duration")
                  }
                  className="bg-[#0c0f13] border border-zinc-800 rounded px-1.5 py-1 text-[10px] text-zinc-300 outline-none cursor-pointer"
                >
                  <option value="name">Name</option>
                  <option value="duration">Duration</option>
                </select>
                <button
                  type="button"
                  disabled={importingMedia}
                  onClick={() => void importViaDialog()}
                  className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-500/40 text-[10px] font-medium text-sky-200 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Import
                </button>
              </div>

              {section === "yours_favorites" && (
                <div className="flex items-center gap-1 border-b border-zinc-800/60 pb-1">
                  {(
                    [
                      { id: "music", label: "Music" },
                      { id: "sfx", label: "Sound Effects" },
                      { id: "vyro_sound", label: "VYRO Sound" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setFavTab(t.id)}
                      className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        favTab === t.id
                          ? "bg-zinc-800 text-sky-300 border border-zinc-700"
                          : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}

              {(section === "music_library" || section === "sfx_library") && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-zinc-400 truncate flex-1">
                    {section === "music_library" ? "Music" : "Sound Effects"}:{" "}
                    <span className="text-zinc-200 font-medium">
                      {selectedCategory}
                    </span>
                  </span>
                  <input
                    type="text"
                    value={newCategoryDraft}
                    onChange={(e) => setNewCategoryDraft(e.target.value)}
                    placeholder="New category..."
                    className="w-28 bg-[#0c0f13] border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] text-zinc-200 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newCategoryDraft.trim()) return;
                      addCustomCategory(
                        section === "music_library" ? "music" : "sfx",
                        newCategoryDraft
                      );
                      setNewCategoryDraft("");
                    }}
                    className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              )}

              {section === "license_checker" && (
                <div className="text-[10px] text-zinc-400 leading-snug bg-zinc-900/60 border border-zinc-800 rounded px-2 py-1.5">
                  Metadata-based license inspection (Chromaprint fingerprinting
                  planned for Stage B). Never marks audio copyright-free without
                  verified license + source metadata.
                </div>
              )}
            </div>

            {/* Content Area with Contextual Empty States */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
              {shownAudio.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-2 border border-dashed border-zinc-800 rounded-lg bg-[#0d1015]">
                  {section === "yours_favorites" ? (
                    <>
                      <Star className="w-6 h-6 mx-auto text-zinc-600" />
                      <div className="text-xs font-medium text-zinc-300">
                        No favorite{" "}
                        {favTab === "sfx"
                          ? "Sound Effects"
                          : favTab === "vyro_sound"
                            ? "VYRO Sound"
                            : "Music"}{" "}
                        yet
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        Star imported audio assets and assign their library type
                        in Metadata to organize them here.
                      </p>
                    </>
                  ) : (
                    <>
                      <Music className="w-6 h-6 mx-auto text-zinc-600" />
                      <div className="text-xs font-medium text-zinc-300">
                        {section === "import_local"
                          ? "No local audio imported"
                          : `No local assets in "${selectedCategory}"`}
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        Import local audio files or extract audio from an
                        imported video clip.
                      </p>
                      <button
                        type="button"
                        onClick={() => void importViaDialog()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" /> Import Audio
                      </button>
                    </>
                  )}
                </div>
              ) : (
                shownAudio.map(renderAudioRow)
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
