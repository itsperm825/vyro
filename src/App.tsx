import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { HomePage } from "./components/home/HomePage";
import { InspectorPanel } from "./components/inspector/InspectorPanel";
import { TopBar } from "./components/layout/TopBar";
import { MediaBrowser } from "./components/media/MediaBrowser";
import { ExportModal } from "./components/modals/ExportModal";
import { KeyboardShortcutsModal } from "./components/modals/KeyboardShortcutsModal";
import { ProxySettingsModal } from "./components/modals/ProxySettingsModal";
import { UnsavedChangesModal } from "./components/modals/UnsavedChangesModal";
import { WorkspaceModals } from "./components/modals/WorkspaceModals";
import { PreviewViewport } from "./components/preview/PreviewViewport";
import { TimelinePanel } from "./components/timeline/TimelinePanel";
import { BRAND } from "./config/brand";
import { isTauriRuntime, type ExportProgressEvent } from "./lib/tauri";
import { useEditorStore } from "./store/useEditorStore";

class WorkspaceErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("VYRO UI ErrorBoundary caught:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="h-screen w-screen bg-[#0b0d10] text-zinc-100 flex items-center justify-center p-6">
          <div className="max-w-md rounded-lg bg-[#12161d] border border-red-800/70 p-5 space-y-2">
            <h1 className="text-sm font-semibold text-red-300">
              {BRAND.name} encountered an unexpected UI error
            </h1>
            <p className="text-xs font-mono text-zinc-400">
              {this.state.error.message}
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const view = useEditorStore((s) => s.view);
  const projectRevision = useEditorStore((s) => s.projectRevision);
  const hasUnsavedChanges = useEditorStore((s) => s.hasUnsavedChanges);
  const showLeftPanel = useEditorStore((s) => s.showLeftPanel);
  const showInspector = useEditorStore((s) => s.showInspector);
  const refreshDiagnostics = useEditorStore((s) => s.refreshDiagnostics);
  const loadAssetRegistry = useEditorStore((s) => s.loadAssetRegistry);
  const importMediaPaths = useEditorStore((s) => s.importMediaPaths);
  const [osDragOver, setOsDragOver] = useState(false);

  useEffect(() => {
    void refreshDiagnostics();
    void loadAssetRegistry();
    if (import.meta.env.DEV && isTauriRuntime()) {
      void import("@tauri-apps/api/core").then(async ({ invoke }) => {
        try {
          const stage = await invoke<string | null>("get_dev_validation_stage");
          if (stage) {
            const mod = await import("./dev/phase1cValidation");
            await mod.runPhase1cValidation(stage);
          }
        } catch {
          // Ignore outside debug builds
        }
      });
    }
  }, [refreshDiagnostics, loadAssetRegistry]);

  // Intercept native Windows close button (X):
  // - Inside Editor: prevent app exit, autosave project, and return to Homepage
  // - On Homepage: close VYRO normally
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    let active = true;

    void getCurrentWindow()
      .onCloseRequested((event) => {
        if (!active) return;
        const store = useEditorStore.getState();
        if (store.view === "editor") {
          event.preventDefault();
          void store.requestReturnHome();
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Debounced autosave (2.5s after edits settle) while inside the editor
  useEffect(() => {
    if (view !== "editor" || !hasUnsavedChanges) return;
    const timer = window.setTimeout(() => {
      const store = useEditorStore.getState();
      if (store.view === "editor" && store.hasUnsavedChanges) {
        void store.saveCurrentProject({ silent: true });
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [view, projectRevision, hasUnsavedChanges]);

  // Periodic autosave every 30 seconds when unsaved changes exist
  useEffect(() => {
    if (view !== "editor") return;
    const interval = window.setInterval(() => {
      const store = useEditorStore.getState();
      if (store.view === "editor" && store.hasUnsavedChanges) {
        void store.saveCurrentProject({ silent: true });
      }
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [view]);

  // Native OS drag-and-drop from Windows Explorer via Tauri 2 webview event (editor view only)
  useEffect(() => {
    if (!isTauriRuntime() || view !== "editor") return;
    let unlisten: (() => void) | undefined;
    let active = true;

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (!active) return;
        const payload = event.payload;
        if (payload.type === "over" || payload.type === "enter") {
          setOsDragOver(true);
        } else if (payload.type === "leave") {
          setOsDragOver(false);
        } else if (payload.type === "drop") {
          setOsDragOver(false);
          if (payload.paths.length > 0) {
            void importMediaPaths(payload.paths);
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [importMediaPaths, view]);

  // Global desktop video editor keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const store = useEditorStore.getState();
      if (store.view !== "editor") return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        store.togglePlayback();
      } else if (ctrl && key === "s") {
        e.preventDefault();
        void store.saveCurrentProject();
      } else if (ctrl && key === "c") {
        e.preventDefault();
        store.copySelectedClips();
      } else if (ctrl && key === "x") {
        e.preventDefault();
        store.cutSelectedClips();
      } else if (ctrl && key === "v") {
        e.preventDefault();
        store.pasteClipsAtPlayhead();
      } else if (ctrl && key === "a") {
        e.preventDefault();
        store.selectAllClips();
      } else if (ctrl && key === "z" && !e.shiftKey) {
        e.preventDefault();
        store.undo();
      } else if ((ctrl && key === "y") || (ctrl && key === "z" && e.shiftKey)) {
        e.preventDefault();
        store.redo();
      } else if (ctrl && key === "b") {
        e.preventDefault();
        store.splitAtPlayhead();
      } else if (!ctrl && key === "q") {
        e.preventDefault();
        store.trimLeftToPlayhead();
      } else if (!ctrl && key === "w") {
        e.preventDefault();
        store.trimRightToPlayhead();
      } else if (!ctrl && key === "p") {
        e.preventDefault();
        store.toggleMainTrackMagnet();
      } else if (!ctrl && key === "s") {
        e.preventDefault();
        store.togglePreviewAxis();
      } else if (!ctrl && (e.key === "`" || e.key === "~")) {
        e.preventDefault();
        store.toggleLinkage();
      } else if (!ctrl && e.shiftKey && key === "z") {
        e.preventDefault();
        const scroller = document.querySelector("[data-timeline-scroll='true']") as HTMLElement | null;
        const w = Math.max(200, (scroller?.clientWidth ?? 1000) - 160);
        store.fitTimelineToView(w);
        if (scroller) scroller.scrollLeft = 0;
      } else if (ctrl && key === "d") {
        e.preventDefault();
        store.duplicateSelectedClips();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (e.shiftKey) {
          store.rippleDeleteSelectedClips();
        } else {
          store.deleteSelectedClips();
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        store.stepPlayheadFrames(e.shiftKey ? -10 : -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        store.stepPlayheadFrames(e.shiftKey ? 10 : 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        store.setPlayheadTicks(0);
      } else if (e.key === "End") {
        e.preventDefault();
        store.setPlayheadTicks(store.durationTicks);
      } else if (!ctrl && key === "m") {
        e.preventDefault();
        store.addMarkerAtPlayhead();
      } else if (!ctrl && key === "n") {
        e.preventDefault();
        store.toggleSnapping();
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        store.setPixelsPerSecond(store.pixelsPerSecond * 1.25);
      } else if (e.key === "-") {
        e.preventDefault();
        store.setPixelsPerSecond(store.pixelsPerSecond / 1.25);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Global export:progress listener so progress stays live even when modal is closed or on Homepage
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<ExportProgressEvent>("export:progress", (ev) => {
      useEditorStore.getState().updateExportJobProgress(ev.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Re-clamp panel widths safely whenever the desktop window is resized
  useEffect(() => {
    const onResize = () => {
      const s = useEditorStore.getState();
      if (s.showLeftPanel) {
        s.setMediaPanelWidth(s.mediaPanelWidth);
      }
      if (s.showInspector) {
        s.setInspectorPanelWidth(s.inspectorPanelWidth);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const startVerticalResize = (
    e: React.PointerEvent<HTMLDivElement>,
    side: "left" | "right"
  ) => {
    e.preventDefault();
    const startX = e.clientX;
    const store = useEditorStore.getState();
    const startWidth =
      side === "left" ? store.mediaPanelWidth : store.inspectorPanelWidth;
    let rafId = 0;
    let latestDx = 0;

    const onMove = (ev: PointerEvent) => {
      latestDx = ev.clientX - startX;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (side === "left") {
          store.setMediaPanelWidth(startWidth + latestDx);
        } else {
          store.setInspectorPanelWidth(startWidth - latestDx);
        }
      });
    };
    const onUp = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startHorizontalResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const store = useEditorStore.getState();
    const startHeight = store.timelineHeight;
    let rafId = 0;
    let latestDy = 0;

    const onMove = (ev: PointerEvent) => {
      latestDy = startY - ev.clientY;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        store.setTimelineHeight(startHeight + latestDy);
      });
    };
    const onUp = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "row-resize";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <WorkspaceErrorBoundary>
      {view === "home" ? (
        <HomePage />
      ) : (
        <div className="h-screen w-screen flex flex-col bg-[#0b0d10] text-zinc-100 overflow-hidden relative">
          <TopBar />

          <main className="flex-1 min-h-0 flex overflow-hidden">
            {showLeftPanel && (
              <>
                <MediaBrowser />
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize Media Browser"
                  onPointerDown={(e) => startVerticalResize(e, "left")}
                  className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-sky-500/60 active:bg-sky-500 transition-colors z-30"
                />
              </>
            )}
            <PreviewViewport />
            {showInspector && (
              <>
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize Inspector"
                  onPointerDown={(e) => startVerticalResize(e, "right")}
                  className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-sky-500/60 active:bg-sky-500 transition-colors z-30"
                />
                <InspectorPanel />
              </>
            )}
          </main>

          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize Timeline"
            onPointerDown={startHorizontalResize}
            className="h-1 shrink-0 cursor-row-resize bg-transparent hover:bg-sky-500/60 active:bg-sky-500 transition-colors z-30"
          />
          <TimelinePanel />
          <UnsavedChangesModal />

          {osDragOver && (
            <div className="pointer-events-none fixed inset-0 z-50 bg-sky-950/50 border-2 border-dashed border-sky-400 flex items-center justify-center">
              <div className="rounded-lg bg-[#101318]/95 border border-sky-500/60 px-6 py-4 text-center shadow-2xl">
                <div className="text-sm font-semibold text-sky-200">
                  Drop Media Files into VYRO
                </div>
                <div className="text-xs text-zinc-400 mt-1">
                  Video, audio, and images will be imported non-destructively.
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      <WorkspaceModals />
      <ExportModal />
      <ProxySettingsModal />
      <KeyboardShortcutsModal />
    </WorkspaceErrorBoundary>
  );
}

export default App;
