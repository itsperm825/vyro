import {
  Activity,
  AlertTriangle,
  Check,
  Clock,
  Cpu,
  Edit3,
  Film,
  FolderOpen,
  FolderSearch,
  Info,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { BRAND } from "../../config/brand";
import { resolveAssetUrl, revealProjectLocation } from "../../lib/tauri";
import { formatDurationShort, TICKS_PER_SECOND } from "../../lib/timebase";
import { useEditorStore } from "../../store/useEditorStore";
import type { ProjectSummary } from "../../types/editor";

function formatModifiedDate(ms: number): string {
  if (!ms) return "Unknown";
  try {
    return new Date(ms).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Unknown";
  }
}

export function HomePage() {
  const recentProjects = useEditorStore((s) => s.recentProjects);
  const recentProjectsLoading = useEditorStore((s) => s.recentProjectsLoading);
  const loadRecentProjects = useEditorStore((s) => s.loadRecentProjects);
  const createNewProject = useEditorStore((s) => s.createNewProject);
  const openProjectByPath = useEditorStore((s) => s.openProjectByPath);
  const openProjectViaDialog = useEditorStore((s) => s.openProjectViaDialog);
  const renameProject = useEditorStore((s) => s.renameProject);
  const removeFromRecent = useEditorStore((s) => s.removeFromRecent);
  const deleteProjectPermanently = useEditorStore(
    (s) => s.deleteProjectPermanently
  );
  const lowMemoryMode = useEditorStore((s) => s.lowMemoryMode);
  const setLowMemoryMode = useEditorStore((s) => s.setLowMemoryMode);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);
  const diagnostics = useEditorStore((s) => s.diagnostics);
  const homeNotice = useEditorStore((s) => s.homeNotice);
  const dismissHomeNotice = useEditorStore((s) => s.dismissHomeNotice);
  const activeExportBanner = useEditorStore((s) => s.activeExportBanner);
  const exportJob = useEditorStore((s) => s.exportJob);

  const [search, setSearch] = useState("");
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<ProjectSummary | null>(
    null
  );
  const [locationError, setLocationError] = useState<string | null>(null);

  useEffect(() => {
    void loadRecentProjects();
  }, [loadRecentProjects]);

  const q = search.trim().toLowerCase();
  const filtered = recentProjects.filter(
    (p) =>
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.filePath.toLowerCase().includes(q) ||
      p.resolutionLabel.toLowerCase().includes(q)
  );

  const handleReveal = async (project: ProjectSummary) => {
    setLocationError(null);
    try {
      await revealProjectLocation(project.filePath);
    } catch (err) {
      setLocationError(
        err instanceof Error ? err.message : "Could not open project location."
      );
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renaming || !renameDraft.trim()) return;
    const ok = await renameProject(renaming.filePath, renameDraft.trim());
    if (ok) {
      setRenaming(null);
      setRenameDraft("");
    }
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDelete) return;
    const ok = await deleteProjectPermanently(confirmDelete.filePath);
    if (ok) {
      setConfirmDelete(null);
    }
  };

  const ffmpegReady = diagnostics?.ffmpeg.available ?? false;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0d10] text-zinc-100 overflow-hidden">
      {/* Header */}
      <header className="h-14 shrink-0 bg-[#101318] border-b border-zinc-800/90 px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {BRAND.logoAssetPath ? (
            <img
              src={BRAND.logoAssetPath}
              alt={BRAND.name}
              className="h-7 w-7 object-contain"
            />
          ) : (
            <span
              className="h-7 px-2 rounded border border-dashed border-zinc-600 bg-zinc-900 text-[10px] font-mono text-zinc-400 flex items-center justify-center tracking-tight"
              title={BRAND.logoPlaceholderNotice}
            >
              LOGO
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-bold tracking-[0.18em] text-zinc-100">
                {BRAND.name}
              </span>
              <span className="hidden sm:inline text-xs text-zinc-500">
                {BRAND.tagline}
              </span>
            </div>
          </div>
          <span className="ml-2 hidden md:inline-flex items-center gap-1.5 rounded-full bg-emerald-950/60 border border-emerald-800/50 px-2.5 py-0.5 text-[11px] text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            {BRAND.offlineStatusLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLowMemoryMode(!lowMemoryMode)}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
              lowMemoryMode
                ? "bg-amber-950/50 border-amber-700/60 text-amber-200 hover:bg-amber-950/80"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
            title="Toggle Low Memory Mode"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              Low RAM: {lowMemoryMode ? "ON" : "OFF"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveModal("diagnostics")}
            className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 transition-colors cursor-pointer"
          >
            <Activity
              className={`w-3.5 h-3.5 ${
                ffmpegReady ? "text-emerald-400" : "text-zinc-400"
              }`}
            />
            <span className="hidden sm:inline">Settings & Diagnostics</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveModal("about")}
            aria-label="About VYRO"
            className="p-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 transition-colors cursor-pointer"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-y-auto px-6 py-7 max-w-6xl w-full mx-auto space-y-7">
        {/* Running Background Export Status */}
        {activeExportBanner && (
          <div
            role="status"
            className="px-3.5 py-2.5 rounded-lg border border-sky-700/60 bg-sky-950/50 text-xs flex items-center justify-between gap-3"
          >
            <div className="space-y-0.5 min-w-0">
              <div className="text-sky-200 font-medium">
                Exporting "{activeExportBanner.timelineName}" (
                {activeExportBanner.outputType.toUpperCase()} •{" "}
                {activeExportBanner.encoder})
              </div>
              <div className="h-1.5 w-64 max-w-full rounded bg-zinc-900 overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all"
                  style={{ width: `${Math.min(100, activeExportBanner.percent)}%` }}
                />
              </div>
            </div>
            <span className="font-mono text-sky-300 shrink-0">
              {activeExportBanner.percent.toFixed(1)}%
            </span>
          </div>
        )}

        {/* Notices */}
        {(homeNotice || locationError) && (
          <div
            role="status"
            className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
              locationError || homeNotice?.kind === "warning"
                ? "bg-amber-950/50 border-amber-700/60 text-amber-200"
                : "bg-sky-950/50 border-sky-700/60 text-sky-200"
            }`}
          >
            <span className="flex items-center gap-2">
              {locationError || homeNotice?.kind === "warning" ? (
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              ) : (
                <Info className="w-4 h-4 shrink-0 text-sky-400" />
              )}
              <span>{locationError ?? homeNotice?.message}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setLocationError(null);
                dismissHomeNotice();
              }}
              aria-label="Dismiss notice"
              className="p-1 rounded hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Primary Action Hero */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => void createNewProject()}
            className="md:col-span-2 group rounded-xl p-6 text-left bg-gradient-to-br from-sky-600/20 via-[#111722] to-[#101318] border border-sky-500/40 hover:border-sky-400/70 transition-all cursor-pointer flex items-center justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-sky-300 text-xs font-semibold uppercase tracking-wider">
                <Plus className="w-4 h-4" />
                Start Editing
              </div>
              <h1 className="text-xl font-semibold text-zinc-50">
                Create New Project
              </h1>
              <p className="text-xs text-zinc-400">
                Open a local, non-destructive multi-track timeline on your
                device. No cloud upload or account required.
              </p>
            </div>
            <div className="h-12 w-12 shrink-0 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300 group-hover:scale-105 transition-transform">
              <Plus className="w-6 h-6" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => void openProjectViaDialog()}
            className="group rounded-xl p-6 text-left bg-[#12161d] hover:bg-[#161b24] border border-zinc-800 hover:border-zinc-700 transition-all cursor-pointer flex flex-col justify-between gap-4"
          >
            <div className="h-10 w-10 rounded-lg bg-zinc-900 border border-zinc-700/80 flex items-center justify-center text-zinc-300 group-hover:text-zinc-100">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-zinc-100">
                Open Existing Project
              </h2>
              <p className="text-xs text-zinc-500">
                Browse local <span className="font-mono">.vyro.json</span>{" "}
                project files.
              </p>
            </div>
          </button>
        </section>

        {/* Recent Projects */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
                Recent Projects
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
                {recentProjects.length}
              </span>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects..."
                aria-label="Search recent projects"
                className="w-full bg-[#101318] border border-zinc-800 focus:border-zinc-600 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 outline-none"
              />
            </div>
          </div>

          {recentProjectsLoading && recentProjects.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              Loading recent projects...
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-[#0f1217] py-14 px-6 text-center space-y-2.5">
              <div className="w-11 h-11 mx-auto rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500">
                <Film className="w-5 h-5" />
              </div>
              <div className="text-sm font-medium text-zinc-300">
                {recentProjects.length === 0
                  ? "No recent projects yet"
                  : `No projects matching "${search.trim()}"`}
              </div>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                {recentProjects.length === 0
                  ? "Create a new project or open an existing local VYRO project file to get started."
                  : "Try clearing the search query."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map((project) => {
                const thumbUrl = resolveAssetUrl(project.thumbnailPath);
                const matchedJob =
                  exportJob &&
                  (exportJob.status === "running" ||
                    exportJob.status === "completed") &&
                  (exportJob.projectId === project.id ||
                    (exportJob.projectPath &&
                      exportJob.projectPath.toLowerCase() ===
                        project.filePath.toLowerCase()))
                    ? exportJob
                    : null;
                const isExportLocked = matchedJob?.status === "running";
                const ringPct = matchedJob
                  ? Math.min(100, Math.max(0, Math.round(matchedJob.percent)))
                  : 0;
                const ringCircumference = 2 * Math.PI * 16;
                const ringDashOffset =
                  ringCircumference * (1 - ringPct / 100);

                return (
                  <div
                    key={project.id}
                    onClick={() => {
                      if (matchedJob) {
                        setActiveModal("export");
                        return;
                      }
                      if (project.exists) {
                        void openProjectByPath(project.filePath);
                      } else {
                        setLocationError(
                          `Project file missing or moved: ${project.filePath}`
                        );
                      }
                    }}
                    onDoubleClick={() => {
                      if (matchedJob) {
                        setActiveModal("export");
                        return;
                      }
                      if (project.exists) {
                        void openProjectByPath(project.filePath);
                      }
                    }}
                    className={`group rounded-xl overflow-hidden border transition-all cursor-pointer flex flex-col bg-[#12161d] ${
                      isExportLocked
                        ? "border-[#28B8DD]/70 hover:border-[#28B8DD]"
                        : project.exists
                        ? "border-zinc-800/90 hover:border-sky-500/60"
                        : "border-amber-800/60 opacity-85 hover:border-amber-600/80"
                    }`}
                  >
                    {/* Thumbnail */}
                    <div className="aspect-video relative bg-[#090c10] flex items-center justify-center overflow-hidden">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={project.name}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-8 h-8 text-zinc-700" />
                      )}

                      {isExportLocked ? (
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#103447]/95 border border-[#28B8DD]/60 text-[10px] font-medium text-[#28B8DD]">
                          <Lock className="w-2.5 h-2.5" />
                          Exporting
                        </span>
                      ) : (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/75 border border-zinc-700/60 text-[10px] font-mono text-zinc-200">
                          {project.resolutionLabel} • {project.fps} fps
                        </span>
                      )}

                      {matchedJob ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveModal("export");
                          }}
                          title={
                            matchedJob.status === "completed"
                              ? "Export complete — click to view output"
                              : `Exporting ${matchedJob.outputType.toUpperCase()} (${matchedJob.encoder}) — ${ringPct}% (click to reopen)`
                          }
                          aria-label={
                            matchedJob.status === "completed"
                              ? "Open completed export"
                              : `Reopen export progress (${ringPct}%)`
                          }
                          className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-black/85 hover:bg-black flex items-center justify-center cursor-pointer shadow-lg border border-zinc-800/90"
                        >
                          <svg
                            viewBox="0 0 40 40"
                            className="w-10 h-10 -rotate-90"
                          >
                            <circle
                              cx="20"
                              cy="20"
                              r="16"
                              fill="none"
                              stroke="rgba(255,255,255,0.14)"
                              strokeWidth="3"
                            />
                            <circle
                              cx="20"
                              cy="20"
                              r="16"
                              fill="none"
                              stroke={
                                matchedJob.status === "completed"
                                  ? "#34d399"
                                  : "#28B8DD"
                              }
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeDasharray={ringCircumference}
                              strokeDashoffset={
                                matchedJob.status === "completed"
                                  ? 0
                                  : ringDashOffset
                              }
                            />
                          </svg>
                          <span
                            className={`absolute text-[9px] font-mono font-bold ${
                              matchedJob.status === "completed"
                                ? "text-emerald-300"
                                : "text-[#28B8DD]"
                            }`}
                          >
                            {matchedJob.status === "completed" ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              `${ringPct}%`
                            )}
                          </span>
                        </button>
                      ) : (
                        <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 border border-zinc-700/60 text-[10px] font-mono text-zinc-200">
                          {formatDurationShort(
                            (project.timelineDurationTicks ?? 0) /
                              TICKS_PER_SECOND
                          )}
                        </span>
                      )}

                      {!project.exists && (
                        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-950/90 border border-amber-600/60 text-[10px] font-medium text-amber-200">
                          <AlertTriangle className="w-3 h-3" />
                          File Missing
                        </span>
                      )}
                    </div>

                    {/* Metadata + actions */}
                    <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                      <div className="space-y-1">
                        <div
                          className="text-sm font-medium text-zinc-100 truncate"
                          title={project.name}
                        >
                          {project.name}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{formatModifiedDate(project.lastModifiedMs)}</span>
                        </div>
                      </div>

                      <div
                        className="pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleReveal(project)}
                            title="Open project location"
                            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                          >
                            <FolderSearch className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={!project.exists}
                            onClick={() => {
                              setRenaming(project);
                              setRenameDraft(project.name);
                            }}
                            title="Rename project"
                            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 disabled:opacity-35 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              void removeFromRecent(project.filePath)
                            }
                            title="Remove from recent history (keeps file on disk)"
                            className="px-2 py-1 rounded text-[10px] font-medium text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(project)}
                            title="Permanently delete project file"
                            className="p-1.5 rounded hover:bg-red-950/70 text-zinc-500 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Rename Modal */}
      {renaming && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRenaming(null)}
        >
          <form
            onSubmit={(e) => void handleRenameSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-lg bg-[#12161d] border border-zinc-800 shadow-2xl p-4 space-y-3"
          >
            <h3 className="text-sm font-semibold text-zinc-100">
              Rename Project
            </h3>
            <input
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              autoFocus
              className="w-full bg-[#0c0f13] border border-zinc-700 focus:border-sky-500 rounded px-3 py-1.5 text-xs text-zinc-100 outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRenaming(null)}
                className="px-3 py-1.5 rounded text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!renameDraft.trim()}
                className="px-3 py-1.5 rounded text-xs bg-sky-600 hover:bg-sky-500 text-white font-medium disabled:opacity-40 cursor-pointer"
              >
                Rename
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-lg bg-[#12161d] border border-red-800/70 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-red-300 text-sm font-semibold">
              <AlertTriangle className="w-4 h-4" />
              Delete Project Permanently?
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              This will permanently delete the project file{" "}
              <span className="font-semibold text-zinc-100">
                "{confirmDelete.name}"
              </span>{" "}
              from disk. Original imported video/audio files will never be
              deleted.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3 py-1.5 rounded text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteConfirm()}
                className="px-3 py-1.5 rounded text-xs bg-red-600 hover:bg-red-500 text-white font-medium cursor-pointer"
              >
                Delete File
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
