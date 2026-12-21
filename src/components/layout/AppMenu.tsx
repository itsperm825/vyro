import { ChevronDown, Menu } from "lucide-react";
import { useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime } from "../../lib/tauri";
import { useEditorStore } from "../../store/useEditorStore";
import { ContextMenu, type ContextMenuEntry } from "../menus/ContextMenu";

export function AppMenu() {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [openPos, setOpenPos] = useState<{ x: number; y: number } | null>(null);

  const buildEntries = (): ContextMenuEntry[] => {
    const s = useEditorStore.getState();
    const hasSelection = s.selectedClipIds.length > 0;
    const hasClipboard = s.clipboardClips.length > 0;

    return [
      {
        type: "item",
        id: "file",
        label: "File",
        children: [
          {
            type: "item",
            id: "file-new",
            label: "New Project",
            onSelect: () => void s.createNewProject(),
          },
          {
            type: "item",
            id: "file-open",
            label: "Open Project…",
            onSelect: () => void s.openProjectViaDialog(),
          },
          {
            type: "item",
            id: "file-save",
            label: "Save",
            shortcut: "Ctrl+S",
            onSelect: () => void s.saveCurrentProject({ force: true }),
          },
          {
            type: "item",
            id: "file-save-as",
            label: "Save As New Copy",
            onSelect: () => void s.saveAsProject(),
          },
          { type: "separator", id: "sep-f1" },
          {
            type: "item",
            id: "file-import",
            label: "Import Media…",
            onSelect: () => void s.importViaDialog(),
          },
          {
            type: "item",
            id: "file-export",
            label: "Export Video…",
            onSelect: () => s.setActiveModal("export"),
          },
        ],
      },
      {
        type: "item",
        id: "edit",
        label: "Edit",
        children: [
          {
            type: "item",
            id: "edit-undo",
            label: "Undo",
            shortcut: "Ctrl+Z",
            disabled: s.historyPast.length === 0,
            onSelect: () => s.undo(),
          },
          {
            type: "item",
            id: "edit-redo",
            label: "Redo",
            shortcut: "Ctrl+Y",
            disabled: s.historyFuture.length === 0,
            onSelect: () => s.redo(),
          },
          { type: "separator", id: "sep-e1" },
          {
            type: "item",
            id: "edit-copy",
            label: "Copy",
            shortcut: "Ctrl+C",
            disabled: !hasSelection,
            onSelect: () => s.copySelectedClips(),
          },
          {
            type: "item",
            id: "edit-cut",
            label: "Cut",
            shortcut: "Ctrl+X",
            disabled: !hasSelection,
            onSelect: () => s.cutSelectedClips(),
          },
          {
            type: "item",
            id: "edit-paste",
            label: "Paste at Playhead",
            shortcut: "Ctrl+V",
            disabled: !hasClipboard,
            onSelect: () => s.pasteClipsAtPlayhead(),
          },
          {
            type: "item",
            id: "edit-dup",
            label: "Duplicate",
            shortcut: "Ctrl+D",
            disabled: !hasSelection,
            onSelect: () => s.duplicateSelectedClips(),
          },
          {
            type: "item",
            id: "edit-del",
            label: "Delete",
            shortcut: "Del",
            disabled: !hasSelection,
            onSelect: () => s.deleteSelectedClips(),
          },
          { type: "separator", id: "sep-e2" },
          {
            type: "item",
            id: "edit-all",
            label: "Select All",
            shortcut: "Ctrl+A",
            disabled: s.clips.length === 0,
            onSelect: () => s.selectAllClips(),
          },
          {
            type: "item",
            id: "edit-none",
            label: "Deselect",
            disabled: !hasSelection,
            onSelect: () => s.clearClipSelection(),
          },
        ],
      },
      {
        type: "item",
        id: "view",
        label: "View",
        children: [
          {
            type: "item",
            id: "view-zin",
            label: "Timeline Zoom In",
            shortcut: "+",
            onSelect: () => s.setPixelsPerSecond(s.pixelsPerSecond + 20),
          },
          {
            type: "item",
            id: "view-zout",
            label: "Timeline Zoom Out",
            shortcut: "-",
            onSelect: () => s.setPixelsPerSecond(s.pixelsPerSecond - 20),
          },
          {
            type: "item",
            id: "view-fit",
            label: "Fit Timeline",
            onSelect: () => s.fitTimelineToView(Math.max(400, window.innerWidth - 200)),
          },
          { type: "separator", id: "sep-v1" },
          {
            type: "item",
            id: "view-res-full",
            label: "Preview: Full",
            checked: s.previewResolution === "full",
            onSelect: () => s.setPreviewResolution("full"),
          },
          {
            type: "item",
            id: "view-res-half",
            label: "Preview: 1/2 Res",
            checked: s.previewResolution === "half",
            onSelect: () => s.setPreviewResolution("half"),
          },
          {
            type: "item",
            id: "view-res-qtr",
            label: "Preview: 1/4 Res",
            checked: s.previewResolution === "quarter",
            onSelect: () => s.setPreviewResolution("quarter"),
          },
          { type: "separator", id: "sep-v2" },
          {
            type: "item",
            id: "view-left",
            label: "Media Browser",
            checked: s.showLeftPanel,
            onSelect: () => s.toggleLeftPanel(),
          },
          {
            type: "item",
            id: "view-insp",
            label: "Inspector",
            checked: s.showInspector,
            onSelect: () => s.toggleInspector(),
          },
          {
            type: "item",
            id: "view-safe",
            label: "Safe Area Guides",
            checked: s.showSafeAreas,
            onSelect: () => s.toggleSafeAreas(),
          },
        ],
      },
      {
        type: "item",
        id: "layout",
        label: "Layout",
        children: [
          {
            type: "item",
            id: "layout-reset",
            label: "Reset Workspace Layout",
            onSelect: () => s.resetLayout(),
          },
          {
            type: "item",
            id: "layout-save",
            label: "Save Workspace Layout",
            onSelect: () => s.saveWorkspaceLayout(),
          },
          {
            type: "item",
            id: "layout-restore",
            label: "Restore Workspace Layout",
            onSelect: () => s.restoreWorkspaceLayout(),
          },
        ],
      },
      {
        type: "item",
        id: "help",
        label: "Help",
        children: [
          {
            type: "item",
            id: "help-shortcuts",
            label: "Keyboard Shortcuts",
            onSelect: () => s.setActiveModal("shortcuts"),
          },
          {
            type: "item",
            id: "help-diag",
            label: "Diagnostics",
            onSelect: () => s.setActiveModal("diagnostics"),
          },
          {
            type: "item",
            id: "help-about",
            label: "About VYRO",
            onSelect: () => s.setActiveModal("about"),
          },
        ],
      },
      { type: "separator", id: "sep-app" },
      {
        type: "item",
        id: "app-settings",
        label: "Settings & Diagnostics",
        onSelect: () => s.setActiveModal("diagnostics"),
      },
      {
        type: "item",
        id: "app-home",
        label: "Back to Home",
        onSelect: () => void s.requestReturnHome(),
      },
      {
        type: "item",
        id: "app-quit",
        label: "Quit VYRO",
        danger: true,
        onSelect: () => {
          if (isTauriRuntime()) {
            void getCurrentWindow().close();
          } else {
            void s.requestReturnHome();
          }
        },
      },
    ];
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          if (openPos) {
            setOpenPos(null);
            return;
          }
          const rect = btnRef.current?.getBoundingClientRect();
          setOpenPos({
            x: rect ? rect.left : 12,
            y: rect ? rect.bottom + 4 : 44,
          });
        }}
        aria-label="Application Menu"
        className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs border transition-colors cursor-pointer ${
          openPos
            ? "bg-zinc-800 border-zinc-600 text-zinc-100"
            : "bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300"
        }`}
      >
        <Menu className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Menu</span>
        <ChevronDown className="w-3 h-3 opacity-70" />
      </button>

      {openPos && (
        <ContextMenu
          x={openPos.x}
          y={openPos.y}
          entries={buildEntries()}
          onClose={() => setOpenPos(null)}
        />
      )}
    </>
  );
}
