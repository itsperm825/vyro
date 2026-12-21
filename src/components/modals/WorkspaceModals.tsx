import { RefreshCw, ShieldCheck, X } from "lucide-react";
import { BRAND } from "../../config/brand";
import { useEditorStore } from "../../store/useEditorStore";

export function WorkspaceModals() {
  const activeModal = useEditorStore((s) => s.activeModal);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);
  const diagnostics = useEditorStore((s) => s.diagnostics);
  const diagnosticsLoading = useEditorStore((s) => s.diagnosticsLoading);
  const diagnosticsError = useEditorStore((s) => s.diagnosticsError);
  const refreshDiagnostics = useEditorStore((s) => s.refreshDiagnostics);

  if (activeModal !== "about" && activeModal !== "diagnostics") return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        className="w-full max-w-lg rounded-lg bg-[#12161d] border border-zinc-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-100">
            {activeModal === "about"
              ? `About ${BRAND.name}`
              : "Hardware & FFmpeg Diagnostics"}
          </h3>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            aria-label="Close modal"
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {activeModal === "about" ? (
          <div className="p-5 space-y-4 text-xs">
            <div className="flex items-center gap-3">
              {BRAND.logoAssetPath ? (
                <img
                  src={BRAND.logoAssetPath}
                  alt={BRAND.name}
                  className="w-12 h-12 object-contain"
                />
              ) : (
                <div className="w-12 h-12 rounded-lg border border-dashed border-zinc-600 bg-zinc-900 flex items-center justify-center font-mono text-[10px] text-zinc-400">
                  LOGO
                </div>
              )}
              <div>
                <div className="text-lg font-bold tracking-[0.16em] text-zinc-100">
                  {BRAND.name}
                </div>
                <div className="text-zinc-400">{BRAND.tagline}</div>
                <div className="text-[11px] font-mono text-zinc-500 mt-0.5">
                  v{BRAND.version} • {BRAND.phaseLabel}
                </div>
              </div>
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-950/60 border border-emerald-800/50 px-2.5 py-1 text-[11px] text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              {BRAND.offlineStatusLabel}
            </div>

            {!BRAND.logoAssetPath && (
              <div className="p-2.5 rounded bg-amber-950/40 border border-amber-800/50 text-amber-200 text-[11px]">
                {BRAND.logoPlaceholderNotice}
              </div>
            )}

            <p className="text-[11px] text-zinc-500 leading-relaxed">
              {BRAND.trademarkNotice}
            </p>
          </div>
        ) : (
          <div className="p-4 space-y-3 text-xs max-h-[70vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">
                Live runtime probe from native Rust backend
              </span>
              <button
                type="button"
                onClick={() => void refreshDiagnostics()}
                disabled={diagnosticsLoading}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3 h-3 ${diagnosticsLoading ? "animate-spin" : ""}`}
                />
                Re-probe
              </button>
            </div>

            {diagnosticsError && (
              <div className="p-2.5 rounded bg-red-950/50 border border-red-800/60 text-red-200">
                {diagnosticsError}
              </div>
            )}

            {diagnostics && (
              <div className="space-y-2.5">
                <div className="p-3 rounded bg-[#0c0f13] border border-zinc-800 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    Processor & Memory
                  </div>
                  <div className="text-zinc-100 font-medium">
                    {diagnostics.cpuBrand}
                  </div>
                  <div className="font-mono text-zinc-400">
                    {diagnostics.physicalCores} cores /{" "}
                    {diagnostics.logicalThreads} threads • RAM{" "}
                    {(diagnostics.availableRamMb / 1024).toFixed(2)} GB free /{" "}
                    {(diagnostics.totalRamMb / 1024).toFixed(2)} GB total
                  </div>
                </div>

                <div className="p-3 rounded bg-[#0c0f13] border border-zinc-800 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    Graphics Adapter
                  </div>
                  {diagnostics.gpus.length > 0 ? (
                    diagnostics.gpus.map((gpu, i) => (
                      <div key={i} className="text-zinc-200">
                        {gpu.name} — Driver{" "}
                        <span className="font-mono text-zinc-400">
                          {gpu.driverVersion}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-zinc-500">No GPU adapter reported</div>
                  )}
                </div>

                <div className="p-3 rounded bg-[#0c0f13] border border-zinc-800 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    FFmpeg Engine
                  </div>
                  <div className="font-mono text-zinc-200 break-all">
                    {diagnostics.ffmpeg.version ?? "FFmpeg unavailable"}
                  </div>
                  <div className="text-zinc-400 font-mono text-[11px]">
                    HWAccels: {diagnostics.ffmpeg.hwaccels.join(", ") || "none"}
                  </div>
                  <div className="text-zinc-400 font-mono text-[11px]">
                    Encoders: h264_qsv=
                    {String(diagnostics.ffmpeg.hasH264Qsv)}, hevc_qsv=
                    {String(diagnostics.ffmpeg.hasHevcQsv)}, libx264=
                    {String(diagnostics.ffmpeg.hasLibx264)}, libx265=
                    {String(diagnostics.ffmpeg.hasLibx265)}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
