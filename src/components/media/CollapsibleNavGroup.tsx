import { ChevronDown, ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";

export function CollapsibleNavGroup({
  label,
  defaultOpen = true,
  hasActiveChild = false,
  children,
}: {
  label: string;
  defaultOpen?: boolean;
  hasActiveChild?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold tracking-wide transition-colors cursor-pointer select-none ${
          hasActiveChild
            ? "bg-[#26343D] hover:bg-[#2d3d47] text-zinc-100"
            : "bg-[#20242B] hover:bg-[#292E37] text-zinc-200"
        }`}
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
        )}
        <span className="whitespace-nowrap truncate">{label}</span>
      </button>
      {open && <div className="pl-3 pr-0.5 space-y-0.5">{children}</div>}
    </div>
  );
}
