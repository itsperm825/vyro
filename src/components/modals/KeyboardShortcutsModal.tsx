import { X } from "lucide-react";
import { useEditorStore } from "../../store/useEditorStore";

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "Space", action: "Play / Pause" },
  { keys: "← / →", action: "Previous / Next Frame" },
  { keys: "Shift + ← / →", action: "Step ±10 Frames" },
  { keys: "Home / End", action: "Jump to Start / End" },
  { keys: "Ctrl + S", action: "Save Project" },
  { keys: "Ctrl + Z", action: "Undo" },
  { keys: "Ctrl + Y / Ctrl + Shift + Z", action: "Redo" },
  { keys: "Ctrl + C", action: "Copy Selected Clip(s)" },
  { keys: "Ctrl + X", action: "Cut Selected Clip(s)" },
  { keys: "Ctrl + V", action: "Paste at Playhead" },
  { keys: "Ctrl + D", action: "Duplicate Selected Clip(s)" },
  { keys: "Ctrl + A", action: "Select All Clips" },
  { keys: "Ctrl + B / S", action: "Split at Playhead" },
  { keys: "Del / Backspace", action: "Delete Selected Clip(s)" },
  { keys: "Shift + Del", action: "Ripple Delete" },
  { keys: "M", action: "Add Timeline Marker" },
  { keys: "N", action: "Toggle Snapping" },
  { keys: "Ctrl + Mouse Wheel", action: "Cursor-Centered Timeline Zoom" },
  { keys: "Shift + Mouse Wheel", action: "Horizontal Timeline Scroll" },
  { keys: "+ / -", action: "Zoom Timeline In / Out" },
];

export function KeyboardShortcutsModal() {
  const activeModal = useEditorStore((s) => s.activeModal);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);

  if (activeModal !== "shortcuts") return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg bg-[#12161d] border border-zinc-800 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-100">
            Keyboard Shortcuts
          </h3>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            aria-label="Close shortcuts dialog"
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 max-h-[65vh] overflow-y-auto divide-y divide-zinc-800/60 text-xs">
          {SHORTCUTS.map((item) => (
            <div
              key={item.keys}
              className="py-2 px-1 flex items-center justify-between gap-4"
            >
              <span className="text-zinc-300">{item.action}</span>
              <kbd className="font-mono text-[10px] px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-sky-300 shrink-0">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
