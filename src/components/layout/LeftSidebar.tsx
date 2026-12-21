import { Activity, Film, Layers, Music } from "lucide-react";
import { useEditorStore } from "../../store/useEditorStore";
import type { SidebarSection } from "../../types/editor";

const NAV_ITEMS: { id: SidebarSection; label: string; icon: typeof Film }[] = [
  { id: "media", label: "Media", icon: Film },
  { id: "audio", label: "Audio", icon: Music },
  { id: "tracks", label: "Tracks", icon: Layers },
  { id: "diagnostics", label: "System", icon: Activity },
];

export function LeftSidebar() {
  const activeSidebar = useEditorStore((s) => s.activeSidebar);
  const showLeftPanel = useEditorStore((s) => s.showLeftPanel);
  const setActiveSidebar = useEditorStore((s) => s.setActiveSidebar);

  return (
    <aside className="w-14 shrink-0 bg-[#0e1116] border-r border-zinc-800/90 flex flex-col items-center py-2.5 gap-1.5">
      {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
        const active = showLeftPanel && activeSidebar === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setActiveSidebar(id)}
            className={`w-11 py-2 rounded-md flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors cursor-pointer ${
              active
                ? "bg-sky-500/15 text-sky-300 border border-sky-500/40"
                : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 border border-transparent"
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        );
      })}
    </aside>
  );
}
