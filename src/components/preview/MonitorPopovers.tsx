import { Check, Minus, Plus, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ASPECT_RATIO_OPTIONS } from "../../lib/aspectRatio";
import { useEditorStore } from "../../store/useEditorStore";
import type { AspectRatio, PreviewResolution } from "../../types/editor";

function useClickOutside(
  ref: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
  open: boolean
) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [ref, onClose, open]);
}

const QUALITY_OPTIONS: {
  id: PreviewResolution;
  label: string;
  desc: string;
}[] = [
  { id: "full", label: "Full", desc: "100% render scale • Crispest" },
  { id: "high", label: "High", desc: "75% render scale • Balanced" },
  { id: "half", label: "Medium", desc: "50% render scale • Smooth" },
  { id: "quarter", label: "Low", desc: "25% render scale • Fastest" },
];

export function QualityPopover() {
  const previewResolution = useEditorStore((s) => s.previewResolution);
  const setPreviewResolution = useEditorStore((s) => s.setPreviewResolution);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useClickOutside(wrapRef, () => setOpen(false), open);

  const cur = QUALITY_OPTIONS.find((q) => q.id === previewResolution) ?? QUALITY_OPTIONS[0];

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Playback Quality"
        title="Preview playback quality (never affects export)"
        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
      >
        <SlidersHorizontal className="w-3 h-3 text-sky-400" />
        <span>{cur.label}</span>
      </button>
      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-52 rounded-lg bg-[#141820] border border-zinc-700/80 shadow-2xl p-1.5 z-50 space-y-0.5">
          <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
            Playback Quality
          </div>
          {QUALITY_OPTIONS.map((opt) => {
            const active = opt.id === previewResolution;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPreviewResolution(opt.id);
                  setOpen(false);
                }}
                className={`w-full text-left px-2 py-1.5 rounded flex items-center justify-between gap-2 cursor-pointer ${
                  active
                    ? "bg-[#103447] text-[#28B8DD]"
                    : "text-zinc-200 hover:bg-zinc-800/80"
                }`}
              >
                <div>
                  <div className="text-[11px] font-medium">{opt.label}</div>
                  <div className="text-[9px] text-zinc-400">{opt.desc}</div>
                </div>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ZoomPopover({
  zoomPct,
  onZoomChange,
  onFit,
}: {
  zoomPct: number | "fit";
  onZoomChange: (pct: number) => void;
  onFit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useClickOutside(wrapRef, () => setOpen(false), open);
  const numVal = zoomPct === "fit" ? 100 : zoomPct;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Monitor Zoom"
        title="Viewer zoom (does not affect export or clip scale)"
        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-mono bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
      >
        <Search className="w-3 h-3 text-zinc-400" />
        <span>{zoomPct === "fit" ? "Fit" : `${zoomPct}%`}</span>
      </button>
      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-56 rounded-lg bg-[#141820] border border-zinc-700/80 shadow-2xl p-2.5 z-50 space-y-2.5">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
            <span>Viewer Zoom</span>
            <span className="font-mono text-sky-300">
              {zoomPct === "fit" ? "Fit" : `${zoomPct}%`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onZoomChange(Math.max(10, numVal - 15))}
              className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
              aria-label="Zoom out"
            >
              <Minus className="w-3 h-3" />
            </button>
            <input
              type="range"
              min={10}
              max={400}
              step={5}
              value={numVal}
              onChange={(e) => onZoomChange(Number(e.target.value))}
              className="flex-1 accent-sky-500 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => onZoomChange(Math.min(400, numVal + 15))}
              className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
              aria-label="Zoom in"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                onFit();
                setOpen(false);
              }}
              className="flex-1 px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] text-zinc-200 cursor-pointer"
            >
              Fit to View
            </button>
            <button
              type="button"
              onClick={() => {
                onFit();
                setOpen(false);
              }}
              className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[10px] text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" /> Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AspectRatioPopover() {
  const aspectRatio = useEditorStore((s) => s.aspectRatio);
  const customAspectRatio = useEditorStore((s) => s.customAspectRatio);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const setCustomAspectRatio = useEditorStore((s) => s.setCustomAspectRatio);
  const [open, setOpen] = useState(false);
  const [cw, setCw] = useState(String(customAspectRatio.width));
  const [ch, setCh] = useState(String(customAspectRatio.height));
  const wrapRef = useRef<HTMLDivElement>(null);
  useClickOutside(wrapRef, () => setOpen(false), open);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Aspect Ratio"
        title="Composition aspect ratio (synced with project & export)"
        className="rounded px-2 py-0.5 text-[10px] font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
      >
        {aspectRatio === "custom"
          ? `${customAspectRatio.width}:${customAspectRatio.height}`
          : aspectRatio === "original"
            ? "Ratio"
            : aspectRatio}
      </button>
      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-60 rounded-lg bg-[#141820] border border-zinc-700/80 shadow-2xl p-2 z-50 space-y-2">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold px-1">
            Aspect Ratio
          </div>
          <div className="grid grid-cols-3 gap-1">
            {ASPECT_RATIO_OPTIONS.map((opt) => {
              const active = opt.id === aspectRatio;
              const bw = opt.ratio >= 1 ? 18 : Math.max(8, Math.round(14 * opt.ratio));
              const bh = opt.ratio >= 1 ? Math.max(7, Math.round(18 / opt.ratio)) : 14;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setAspectRatio(opt.id as AspectRatio);
                    if (opt.id !== "custom") setOpen(false);
                  }}
                  className={`flex flex-col items-center gap-1 py-1.5 px-1 rounded border text-[10px] cursor-pointer ${
                    active
                      ? "bg-[#103447] border-sky-500/50 text-[#28B8DD]"
                      : "bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  <span
                    className="border border-current rounded-[1px]"
                    style={{ width: `${bw}px`, height: `${bh}px` }}
                  />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
          <div className="pt-1.5 border-t border-zinc-800 flex items-center gap-1 text-[10px]">
            <input
              type="number"
              min={1}
              max={100}
              value={cw}
              onChange={(e) => setCw(e.target.value)}
              className="w-12 bg-[#0c0f13] border border-zinc-800 rounded px-1.5 py-0.5 font-mono text-zinc-200 outline-none"
              aria-label="Custom width ratio"
            />
            <span className="text-zinc-500">:</span>
            <input
              type="number"
              min={1}
              max={100}
              value={ch}
              onChange={(e) => setCh(e.target.value)}
              className="w-12 bg-[#0c0f13] border border-zinc-800 rounded px-1.5 py-0.5 font-mono text-zinc-200 outline-none"
              aria-label="Custom height ratio"
            />
            <button
              type="button"
              onClick={() => {
                const w = Number(cw);
                const h = Number(ch);
                if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
                  setCustomAspectRatio({ width: Math.round(w), height: Math.round(h) });
                  setOpen(false);
                }
              }}
              className="flex-1 px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium cursor-pointer"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
