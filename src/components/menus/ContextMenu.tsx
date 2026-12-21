import { ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type ContextMenuEntry =
  | { type: "separator"; id: string }
  | {
      type: "item";
      id: string;
      label: string;
      shortcut?: string;
      disabled?: boolean;
      danger?: boolean;
      checked?: boolean;
      onSelect?: () => void;
      children?: ContextMenuEntry[];
    };

interface ContextMenuProps {
  x: number;
  y: number;
  entries: ContextMenuEntry[];
  onClose: () => void;
}

export function ContextMenu({ x, y, entries, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [hoveredSubId, setHoveredSubId] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const selectableIndices = entries
    .map((e, i) => (e.type === "item" && !e.disabled ? i : -1))
    .filter((i) => i >= 0);

  // Clamp position within window viewport boundaries
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    setPos({
      left: Math.min(Math.max(8, x), maxLeft),
      top: Math.min(Math.max(8, y), maxTop),
    });
  }, [x, y, entries]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown" && selectableIndices.length > 0) {
        e.preventDefault();
        const cur = selectableIndices.indexOf(activeIndex);
        setActiveIndex(selectableIndices[(cur + 1) % selectableIndices.length]);
      } else if (e.key === "ArrowUp" && selectableIndices.length > 0) {
        e.preventDefault();
        const cur = selectableIndices.indexOf(activeIndex);
        setActiveIndex(
          selectableIndices[
            (cur - 1 + selectableIndices.length) % selectableIndices.length
          ]
        );
      } else if (e.key === "Enter" && activeIndex >= 0) {
        const item = entries[activeIndex];
        if (item?.type === "item" && !item.disabled && item.onSelect) {
          e.preventDefault();
          item.onSelect();
          onClose();
        }
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeIndex, entries, onClose, selectableIndices]);

  return (
    <div
      ref={menuRef}
      role="menu"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[100] min-w-[216px] rounded-md bg-[#161b22] border border-zinc-700/90 shadow-2xl py-1 text-xs text-zinc-200 select-none"
    >
      {entries.map((entry, idx) => {
        if (entry.type === "separator") {
          return (
            <div
              key={entry.id}
              className="my-1 border-t border-zinc-800/90"
            />
          );
        }

        const hasChildren = Boolean(entry.children && entry.children.length > 0);
        const isHighlighted = activeIndex === idx || hoveredSubId === entry.id;
        const openLeft = pos.left + 430 > window.innerWidth;

        return (
          <div
            key={entry.id}
            className="relative"
            onMouseEnter={() => {
              setActiveIndex(entry.disabled ? -1 : idx);
              setHoveredSubId(hasChildren ? entry.id : null);
            }}
            onMouseLeave={() => {
              if (hasChildren) setHoveredSubId(null);
            }}
          >
            <button
              type="button"
              role="menuitem"
              disabled={entry.disabled}
              onClick={() => {
                if (entry.disabled || hasChildren) return;
                entry.onSelect?.();
                onClose();
              }}
              className={`w-full px-3 py-1.5 flex items-center justify-between gap-4 text-left transition-colors ${
                entry.disabled
                  ? "text-zinc-500 cursor-not-allowed"
                  : entry.danger
                  ? isHighlighted
                    ? "bg-red-600/25 text-red-200 cursor-pointer"
                    : "text-red-300 cursor-pointer"
                  : isHighlighted
                  ? "bg-sky-500/20 text-zinc-50 cursor-pointer"
                  : "text-zinc-200 cursor-pointer"
              }`}
            >
              <span className="truncate flex items-center gap-1.5">
                {entry.checked !== undefined && (
                  <span className="w-3 text-[10px] font-mono text-sky-400">
                    {entry.checked ? "✓" : ""}
                  </span>
                )}
                {entry.label}
              </span>
              <span className="flex items-center gap-1 shrink-0">
                {entry.shortcut && (
                  <span className="text-[10px] font-mono text-zinc-500">
                    {entry.shortcut}
                  </span>
                )}
                {hasChildren && <ChevronRight className="w-3 h-3 text-zinc-500" />}
              </span>
            </button>

            {hasChildren && hoveredSubId === entry.id && (
              <div
                style={
                  openLeft
                    ? { right: "100%", top: -4 }
                    : { left: "100%", top: -4 }
                }
                className="absolute z-[101] min-w-[190px] rounded-md bg-[#161b22] border border-zinc-700/90 shadow-2xl py-1"
              >
                {entry.children!.map((sub) => {
                  if (sub.type === "separator") {
                    return (
                      <div
                        key={sub.id}
                        className="my-1 border-t border-zinc-800/90"
                      />
                    );
                  }
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="menuitem"
                      disabled={sub.disabled}
                      onClick={() => {
                        if (sub.disabled) return;
                        sub.onSelect?.();
                        onClose();
                      }}
                      className={`w-full px-3 py-1.5 flex items-center justify-between gap-3 text-left transition-colors ${
                        sub.disabled
                          ? "text-zinc-500 cursor-not-allowed"
                          : "hover:bg-sky-500/20 text-zinc-200 hover:text-zinc-50 cursor-pointer"
                      }`}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        {sub.checked !== undefined && (
                          <span className="w-3 text-[10px] font-mono text-sky-400">
                            {sub.checked ? "✓" : ""}
                          </span>
                        )}
                        {sub.label}
                      </span>
                      {sub.shortcut && (
                        <span className="text-[10px] font-mono text-zinc-500">
                          {sub.shortcut}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
