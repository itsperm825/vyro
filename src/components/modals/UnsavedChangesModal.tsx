import { AlertTriangle, FolderDown, RefreshCw } from "lucide-react";
import { useEditorStore } from "../../store/useEditorStore";

export function UnsavedChangesModal() {
  const saveFailureOpen = useEditorStore((s) => s.saveFailureModalOpen);
  const unsavedOpen = useEditorStore((s) => s.unsavedModalOpen);
  const projectName = useEditorStore((s) => s.projectName);
  const lastSaveError = useEditorStore((s) => s.lastSaveError);
  const savingProject = useEditorStore((s) => s.savingProject);
  const retrySaveAndContinue = useEditorStore((s) => s.retrySaveAndContinue);
  const saveAsAndContinue = useEditorStore((s) => s.saveAsAndContinue);
  const cancelSaveFailureModal = useEditorStore(
    (s) => s.cancelSaveFailureModal
  );
  const confirmSaveAndGoHome = useEditorStore((s) => s.confirmSaveAndGoHome);
  const confirmDiscardAndGoHome = useEditorStore(
    (s) => s.confirmDiscardAndGoHome
  );
  const cancelReturnHome = useEditorStore((s) => s.cancelReturnHome);

  if (saveFailureOpen) {
    return (
      <div
        className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={cancelSaveFailureModal}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-lg bg-[#12161d] border border-red-800/70 shadow-2xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2.5 text-red-300 text-sm font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Unable to Save Project
          </div>

          <p className="text-xs text-zinc-300 leading-relaxed">
            VYRO could not automatically save{" "}
            <span className="font-semibold text-zinc-100">"{projectName}"</span>.
            Your edits are still safely preserved in the editor.
          </p>

          {lastSaveError && (
            <div className="p-2.5 rounded bg-red-950/40 border border-red-900/60 text-[11px] font-mono text-red-200 break-words">
              {lastSaveError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={cancelSaveFailureModal}
              className="px-3 py-1.5 rounded text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingProject}
              onClick={() => void saveAsAndContinue()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 disabled:opacity-50 cursor-pointer"
            >
              <FolderDown className="w-3.5 h-3.5" />
              Save As…
            </button>
            <button
              type="button"
              disabled={savingProject}
              onClick={() => void retrySaveAndContinue()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded text-xs bg-sky-600 hover:bg-sky-500 text-white font-medium disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${savingProject ? "animate-spin" : ""}`}
              />
              {savingProject ? "Saving..." : "Retry"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!unsavedOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={cancelReturnHome}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg bg-[#12161d] border border-zinc-700 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-center gap-2.5 text-amber-300 text-sm font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Unsaved Changes
        </div>

        <p className="text-xs text-zinc-300 leading-relaxed">
          You have unsaved changes in{" "}
          <span className="font-semibold text-zinc-100">"{projectName}"</span>.
          Do you want to save before returning to the VYRO homepage?
        </p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={cancelReturnHome}
            className="px-3 py-1.5 rounded text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirmDiscardAndGoHome}
            className="px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-red-950/80 border border-zinc-700 hover:border-red-700/60 text-zinc-200 hover:text-red-200 cursor-pointer"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={savingProject}
            onClick={() => void confirmSaveAndGoHome()}
            className="px-3.5 py-1.5 rounded text-xs bg-sky-600 hover:bg-sky-500 text-white font-medium disabled:opacity-50 cursor-pointer"
          >
            {savingProject ? "Saving..." : "Save & Return"}
          </button>
        </div>
      </div>
    </div>
  );
}
