import {
  Activity,
  Cpu,
  Download,
  Home,
  Info,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { BRAND } from "../../config/brand";
import { useEditorStore } from "../../store/useEditorStore";
import { AppMenu } from "./AppMenu";

export function TopBar() {
  const projectName = useEditorStore((s) => s.projectName);
  const setProjectName = useEditorStore((s) => s.setProjectName);
  const lowMemoryMode = useEditorStore((s) => s.lowMemoryMode);
  const setLowMemoryMode = useEditorStore((s) => s.setLowMemoryMode);
  const showLeftPanel = useEditorStore((s) => s.showLeftPanel);
  const showInspector = useEditorStore((s) => s.showInspector);
  const toggleLeftPanel = useEditorStore((s) => s.toggleLeftPanel);
  const toggleInspector = useEditorStore((s) => s.toggleInspector);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);
  const diagnostics = useEditorStore((s) => s.diagnostics);
  const canUndo = useEditorStore((s) => s.historyPast.length > 0);
  const canRedo = useEditorStore((s) => s.historyFuture.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const hasUnsavedChanges = useEditorStore((s) => s.hasUnsavedChanges);
  const savingProject = useEditorStore((s) => s.savingProject);
  const saveStatus = useEditorStore((s) => s.saveStatus);
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject);
  const requestReturnHome = useEditorStore((s) => s.requestReturnHome);

  const ffmpegReady = diagnostics?.ffmpeg.available ?? false;

  return (
    <header className="h-12 shrink-0 bg-[#101318] border-b border-zinc-800/90 px-3 flex items-center justify-between gap-3">
      {/* Brand identity */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => setActiveModal("about")}
          title={`${BRAND.name} — ${BRAND.tagline}`}
          className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-zinc-800/70 transition-colors cursor-pointer"
        >
          {BRAND.logoAssetPath ? (
            <img
              src={BRAND.logoAssetPath}
              alt={BRAND.name}
              className="h-6 w-6 object-contain"
            />
          ) : (
            <span
              className="h-6 px-1.5 rounded border border-dashed border-zinc-600 bg-zinc-900 text-[10px] font-mono text-zinc-400 flex items-center justify-center tracking-tight"
              title={BRAND.logoPlaceholderNotice}
            >
              LOGO
            </span>
          )}
          <span className="text-sm font-semibold tracking-[0.14em] text-zinc-100">
            {BRAND.name}
          </span>
        </button>

        <AppMenu />

        <button
          type="button"
          onClick={() => void requestReturnHome()}
          aria-label="Return to Homepage"
          title="Autosave & Return to VYRO Homepage"
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 transition-colors cursor-pointer"
        >
          <Home className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Home</span>
        </button>

        <span className="h-4 w-px bg-zinc-800" />

        <div className="relative flex items-center">
          <input
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            aria-label="Project name"
            className="bg-transparent hover:bg-zinc-900/90 focus:bg-zinc-900 border border-transparent focus:border-zinc-700 rounded px-2 py-1 text-xs font-medium text-zinc-200 outline-none w-36 sm:w-52 transition-colors"
          />
          {hasUnsavedChanges && (
            <span
              title="Unsaved changes"
              className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0 -ml-1"
            />
          )}
        </div>

        <button
          type="button"
          onClick={() => void saveCurrentProject({ force: true })}
          disabled={savingProject}
          aria-label="Save project (Ctrl+S)"
          title="Save project (Ctrl+S)"
          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
            hasUnsavedChanges
              ? "bg-sky-600/25 hover:bg-sky-600/40 border-sky-500/50 text-sky-200"
              : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Save</span>
        </button>

        {saveStatus === "saving" && (
          <span
            role="status"
            className="text-[11px] text-sky-300 font-medium whitespace-nowrap"
          >
            Saving...
          </span>
        )}
        {saveStatus === "saved" && !hasUnsavedChanges && (
          <span
            role="status"
            className="text-[11px] text-zinc-500 whitespace-nowrap"
          >
            Saved
          </span>
        )}
        {saveStatus === "failed" && (
          <button
            type="button"
            onClick={() =>
              useEditorStore.setState({ saveFailureModalOpen: true })
            }
            className="text-[11px] text-red-300 hover:text-red-200 underline underline-offset-2 whitespace-nowrap cursor-pointer"
            title="Click for save recovery options"
          >
            Save failed
          </button>
        )}

        <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-emerald-950/60 border border-emerald-800/50 px-2 py-0.5 text-[11px] text-emerald-300">
          <ShieldCheck className="w-3 h-3" />
          Offline
        </span>
      </div>

      {/* Right workspace controls (100% functional) */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={undo}
          disabled={!canUndo}
          aria-label="Undo (Ctrl+Z)"
          title="Undo (Ctrl+Z)"
          className="p-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={redo}
          disabled={!canRedo}
          aria-label="Redo (Ctrl+Y)"
          title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
          className="p-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <span className="h-4 w-px bg-zinc-800 mx-0.5" />
        <button
          type="button"
          onClick={() => setLowMemoryMode(!lowMemoryMode)}
          className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium border transition-colors cursor-pointer ${
            lowMemoryMode
              ? "bg-amber-950/50 border-amber-700/60 text-amber-200 hover:bg-amber-950/80"
              : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
          }`}
          title="Toggle Low Memory Mode (recommended for 16 GB RAM)"
        >
          <Cpu className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            Low RAM: {lowMemoryMode ? "ON" : "OFF"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("diagnostics")}
          className="inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 transition-colors cursor-pointer"
          title="Open Hardware & FFmpeg Diagnostics"
        >
          <Activity
            className={`w-3.5 h-3.5 ${
              ffmpegReady ? "text-emerald-400" : "text-zinc-400"
            }`}
          />
          <span className="hidden sm:inline">Diagnostics</span>
        </button>

        <span className="h-4 w-px bg-zinc-800 mx-0.5" />

        <button
          type="button"
          onClick={toggleLeftPanel}
          aria-label="Toggle Left Browser"
          title="Toggle Left Browser"
          className={`p-1.5 rounded border transition-colors cursor-pointer ${
            showLeftPanel
              ? "bg-zinc-800 border-zinc-700 text-zinc-100"
              : "bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300"
          }`}
        >
          <PanelLeft className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={toggleInspector}
          aria-label="Toggle Right Inspector"
          title="Toggle Right Inspector"
          className={`p-1.5 rounded border transition-colors cursor-pointer ${
            showInspector
              ? "bg-zinc-800 border-zinc-700 text-zinc-100"
              : "bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-zinc-300"
          }`}
        >
          <PanelRight className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("export")}
          className="inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer"
          title="Export active timeline to MP4 (H.264 / AAC)"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Export</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveModal("about")}
          aria-label="About VYRO"
          title="About VYRO"
          className="p-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 transition-colors cursor-pointer"
        >
          <Info className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
