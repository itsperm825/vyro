import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderOpen,
  Loader2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  cancelTimelineExport,
  chooseExportPathDialog,
  isTauriRuntime,
  revealProjectLocation,
  startTimelineExport,
  type ExportProgressEvent,
  type ExportResult,
} from "../../lib/tauri";
import { getContentEndTicks } from "../../lib/playbackEngine";
import { formatDurationShort, TICKS_PER_SECOND } from "../../lib/timebase";
import { useEditorStore } from "../../store/useEditorStore";

function resolutionFor(
  aspectRatio: string,
  preset: "720p" | "1080p" | "4k"
): { width: number; height: number } {
  const baseH = preset === "4k" ? 2160 : preset === "720p" ? 720 : 1080;
  let w = Math.round((baseH * 16) / 9);
  if (aspectRatio === "9:16") w = Math.round((baseH * 9) / 16);
  else if (aspectRatio === "1:1") w = baseH;
  else if (aspectRatio === "4:5") w = Math.round((baseH * 4) / 5);
  else if (aspectRatio === "4:3") w = Math.round((baseH * 4) / 3);
  else if (aspectRatio === "21:9") w = Math.round((baseH * 21) / 9);
  return { width: Math.round(w / 2) * 2, height: Math.round(baseH / 2) * 2 };
}

export function ExportModal() {
  const activeModal = useEditorStore((s) => s.activeModal);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);
  const projectName = useEditorStore((s) => s.projectName);
  const aspectRatio = useEditorStore((s) => s.aspectRatio);
  const fps = useEditorStore((s) => s.fps);
  const tracks = useEditorStore((s) => s.tracks);
  const clips = useEditorStore((s) => s.clips);
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const timelines = useEditorStore((s) => s.timelines);
  const activeTimelineId = useEditorStore((s) => s.activeTimelineId);
  const setActiveBackgroundJobs = useEditorStore(
    (s) => s.setActiveBackgroundJobs
  );

  const activeTimelineName =
    timelines.find((t) => t.id === activeTimelineId)?.name ?? "Timeline 01";
  const contentEndTicks = getContentEndTicks(clips);

  const safeBase = `${projectName}-${activeTimelineName}`
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 56) || "vyro-export";

  const [preset, setPreset] = useState<"720p" | "1080p" | "4k">("1080p");
  const [outFps, setOutFps] = useState<number>(fps);
  const [encoderMode, setEncoderMode] = useState<"auto" | "qsv" | "cpu">(
    "auto"
  );
  const [quality, setQuality] = useState<"draft" | "standard" | "high">(
    "standard"
  );
  const [outputPath, setOutputPath] = useState(
    `D:\\VyroDev\\media\\exports\\${safeBase}.mp4`
  );
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgressEvent | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeModal === "export") {
      setOutFps(fps);
      setOutputPath(`D:\\VyroDev\\media\\exports\\${safeBase}.mp4`);
      setError(null);
      setResult(null);
      setProgress(null);
    }
  }, [activeModal, fps, safeBase]);

  useEffect(() => {
    if (!isTauriRuntime() || activeModal !== "export") return;
    let unlisten: (() => void) | undefined;
    void listen<ExportProgressEvent>("export:progress", (ev) => {
      setProgress(ev.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [activeModal]);

  if (activeModal !== "export") return null;

  const dims = resolutionFor(aspectRatio, preset);
  const hasContent = contentEndTicks > 0;

  const handleBrowse = async () => {
    try {
      const picked = await chooseExportPathDialog(`${safeBase}.mp4`);
      if (picked) setOutputPath(picked);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExport = async () => {
    if (!hasContent || exporting) return;
    setExporting(true);
    setError(null);
    setResult(null);
    setProgress({
      percent: 0,
      outTimeSeconds: 0,
      fps: 0,
      speed: "0x",
      encoder: encoderMode === "cpu" ? "libx264" : "h264_qsv",
      stage: "starting",
    });
    setActiveBackgroundJobs(1);
    try {
      const res = await startTimelineExport({
        outputPath,
        width: dims.width,
        height: dims.height,
        fps: outFps,
        encoderMode,
        quality,
        tracks: tracks.map((t) => ({
          id: t.id,
          kind: t.kind,
          muted: t.muted,
          solo: t.solo,
          visible: t.visible,
        })),
        clips: clips.map((c) => ({
          id: c.id,
          assetId: c.assetId,
          trackId: c.trackId,
          mediaType: c.mediaType,
          startTicks: c.startTicks,
          durationTicks: c.durationTicks,
          sourceInTicks: c.sourceInTicks,
          enabled: c.enabled,
          muted: c.muted,
          volume: c.volume,
        })),
        assets: mediaAssets.map((a) => ({
          id: a.id,
          filePath: a.filePath,
          mediaType: a.mediaType,
          hasAudio: a.hasAudio,
        })),
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
      setActiveBackgroundJobs(0);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => {
        if (!exporting) setActiveModal(null);
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-lg bg-[#12161d] border border-zinc-800 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Download className="w-4 h-4 text-sky-400" />
            Export — {activeTimelineName}
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={() => setActiveModal(null)}
            aria-label="Close export modal"
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          {!hasContent && (
            <div className="p-2.5 rounded bg-amber-950/50 border border-amber-700/60 text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Active timeline has no enabled clips to export.
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-[11px] text-zinc-400">
              Output File (MP4 H.264 / AAC)
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                disabled={exporting}
                value={outputPath}
                onChange={(e) => setOutputPath(e.target.value)}
                className="flex-1 bg-[#0c0f13] border border-zinc-800 rounded px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 outline-none"
              />
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleBrowse()}
                className="px-2.5 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer"
              >
                Browse
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">
                Resolution ({aspectRatio})
              </label>
              <select
                disabled={exporting}
                value={preset}
                onChange={(e) =>
                  setPreset(e.target.value as "720p" | "1080p" | "4k")
                }
                className="w-full bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 text-zinc-200 outline-none"
              >
                <option value="720p">720p HD</option>
                <option value="1080p">1080p Full HD</option>
                <option value="4k">4K UHD</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">
                Frame Rate
              </label>
              <select
                disabled={exporting}
                value={outFps}
                onChange={(e) => setOutFps(Number(e.target.value))}
                className="w-full bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 font-mono text-zinc-200 outline-none"
              >
                <option value={24}>24 fps</option>
                <option value={29.97}>29.97 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">Encoder</label>
              <select
                disabled={exporting}
                value={encoderMode}
                onChange={(e) =>
                  setEncoderMode(e.target.value as "auto" | "qsv" | "cpu")
                }
                className="w-full bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 text-zinc-200 outline-none"
              >
                <option value="auto">Auto (Intel QSV → CPU fallback)</option>
                <option value="qsv">Intel QSV (h264_qsv)</option>
                <option value="cpu">CPU (libx264)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-zinc-400">Quality</label>
              <select
                disabled={exporting}
                value={quality}
                onChange={(e) =>
                  setQuality(e.target.value as "draft" | "standard" | "high")
                }
                className="w-full bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 text-zinc-200 outline-none"
              >
                <option value="draft">Draft (Fast)</option>
                <option value="standard">Standard (Balanced)</option>
                <option value="high">High (Crisp)</option>
              </select>
            </div>
          </div>

          <div className="px-2.5 py-2 rounded bg-[#0c0f13] border border-zinc-800/80 flex items-center justify-between font-mono text-[11px] text-zinc-400">
            <span>
              {dims.width}×{dims.height} • {outFps} fps • H.264/AAC
            </span>
            <span>
              Duration: {formatDurationShort(contentEndTicks / TICKS_PER_SECOND)}
            </span>
          </div>

          {exporting && progress && (
            <div className="space-y-1.5 p-2.5 rounded bg-[#0c0f13] border border-sky-800/60">
              <div className="flex justify-between text-[11px]">
                <span className="text-sky-300 font-medium inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {progress.stage === "fallback_encoding"
                    ? "Fallback CPU encoding..."
                    : `Encoding (${progress.encoder})...`}
                </span>
                <span className="font-mono text-zinc-200">
                  {progress.percent.toFixed(1)}%
                </span>
              </div>
              <div className="h-2 rounded bg-zinc-900 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${Math.min(100, progress.percent)}%` }}
                />
              </div>
              <div className="flex justify-between font-mono text-[10px] text-zinc-500">
                <span>{progress.fps.toFixed(1)} fps</span>
                <span>Speed {progress.speed}</span>
              </div>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded bg-red-950/50 border border-red-800/60 text-red-200 text-[11px] break-words">
              {error}
            </div>
          )}

          {result && (
            <div className="p-3 rounded bg-emerald-950/40 border border-emerald-700/60 space-y-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                Export Complete
              </div>
              <div className="font-mono text-[10px] text-zinc-300">
                {result.encoderUsed}
                {result.usedCpuFallback ? " (CPU fallback)" : ""} •{" "}
                {(result.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB •{" "}
                {(result.elapsedMs / 1000).toFixed(1)}s
              </div>
              <button
                type="button"
                onClick={() =>
                  void revealProjectLocation(result.outputPath).catch(() => {})
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" /> Open Output Location
              </button>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            {exporting ? (
              <button
                type="button"
                onClick={() => void cancelTimelineExport()}
                className="px-3.5 py-1.5 rounded text-xs bg-red-600 hover:bg-red-500 text-white font-medium cursor-pointer"
              >
                Cancel Export
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-3 py-1.5 rounded text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={!hasContent}
                  onClick={() => void handleExport()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded text-xs bg-sky-600 hover:bg-sky-500 text-white font-medium disabled:opacity-40 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export MP4
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
