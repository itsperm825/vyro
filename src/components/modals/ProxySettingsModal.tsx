import { listen } from "@tauri-apps/api/event";
import { FolderOpen, Layers, X } from "lucide-react";
import { useEffect } from "react";
import {
  chooseExportDirectoryDialog,
  isTauriRuntime,
  type ProxyProgressEvent,
} from "../../lib/tauri";
import { useEditorStore } from "../../store/useEditorStore";
import type { PlaybackSourceMode } from "../../types/editor";

const PROXY_RES_OPTIONS: (360 | 540 | 720 | 1080)[] = [360, 540, 720, 1080];

export function ProxySettingsModal() {
  const activeModal = useEditorStore((s) => s.activeModal);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);

  const proxyEnabled = useEditorStore((s) => s.proxyEnabled);
  const setProxyEnabled = useEditorStore((s) => s.setProxyEnabled);
  const playbackSourceMode = useEditorStore((s) => s.playbackSourceMode);
  const setPlaybackSourceMode = useEditorStore((s) => s.setPlaybackSourceMode);
  const proxyResolution = useEditorStore((s) => s.proxyResolution);
  const setProxyResolution = useEditorStore((s) => s.setProxyResolution);
  const proxyEncoder = useEditorStore((s) => s.proxyEncoder);
  const setProxyEncoder = useEditorStore((s) => s.setProxyEncoder);
  const proxyOutputDir = useEditorStore((s) => s.proxyOutputDir);
  const setProxyOutputDir = useEditorStore((s) => s.setProxyOutputDir);
  const proxyAutoGenerate = useEditorStore((s) => s.proxyAutoGenerate);
  const setProxyAutoGenerate = useEditorStore((s) => s.setProxyAutoGenerate);
  const lowMemoryMode = useEditorStore((s) => s.lowMemoryMode);
  const setLowMemoryMode = useEditorStore((s) => s.setLowMemoryMode);
  const proxyQueue = useEditorStore((s) => s.proxyQueue);
  const setProxyProgress = useEditorStore((s) => s.setProxyProgress);

  // Listen globally for real FFmpeg proxy progress events (even when modal is closed)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<ProxyProgressEvent>("proxy:progress", (ev) => {
      if (ev.payload.assetId) {
        setProxyProgress(ev.payload.assetId, ev.payload.percent);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [setProxyProgress]);

  if (activeModal !== "proxy") return null;

  const handleBrowse = async () => {
    try {
      const picked = await chooseExportDirectoryDialog();
      if (picked) setProxyOutputDir(picked);
    } catch {}
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setActiveModal(null)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl bg-[#12161d] border border-zinc-800 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Layers className="w-4 h-4 text-[#28B8DD]" />
            Proxy Media Settings
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            aria-label="Close proxy settings"
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-zinc-200 font-medium">Enable Proxy Media</span>
            <input
              type="checkbox"
              checked={proxyEnabled}
              onChange={(e) => setProxyEnabled(e.target.checked)}
              className="accent-[#28B8DD] cursor-pointer"
            />
          </label>

          <div className="grid grid-cols-3 items-center gap-2">
            <span className="text-zinc-400">Playback Mode</span>
            <select
              value={playbackSourceMode}
              onChange={(e) =>
                setPlaybackSourceMode(e.target.value as PlaybackSourceMode)
              }
              className="col-span-2 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 text-zinc-200 outline-none"
            >
              <option value="auto">Auto (Use Ready Proxy)</option>
              <option value="proxy">Proxy (Fallback to Original)</option>
              <option value="original">Original Source Only</option>
            </select>
          </div>

          <div className="grid grid-cols-3 items-center gap-2">
            <span className="text-zinc-400">Resolution</span>
            <select
              value={proxyResolution}
              onChange={(e) =>
                setProxyResolution(
                  Number(e.target.value) as 360 | 540 | 720 | 1080
                )
              }
              className="col-span-2 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 font-mono text-zinc-200 outline-none"
            >
              {PROXY_RES_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r}p {r === 720 ? "(Default)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 items-center gap-2">
            <span className="text-zinc-400">Encoder</span>
            <select
              value={proxyEncoder}
              onChange={(e) =>
                setProxyEncoder(e.target.value as "auto" | "qsv" | "cpu")
              }
              className="col-span-2 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 text-zinc-200 outline-none"
            >
              <option value="auto">Auto (Intel QSV → CPU fallback)</option>
              <option value="qsv">Intel QSV Hardware</option>
              <option value="cpu">CPU Software (libx264)</option>
            </select>
          </div>

          <div className="space-y-1">
            <span className="text-zinc-400 block">Storage Location</span>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={proxyOutputDir}
                onChange={(e) => setProxyOutputDir(e.target.value)}
                className="flex-1 min-w-0 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 font-mono text-[10px] text-zinc-200 outline-none"
              />
              <button
                type="button"
                onClick={() => void handleBrowse()}
                title="Choose proxy cache directory"
                className="px-2 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <label className="flex items-center justify-between cursor-pointer pt-1">
            <span className="text-zinc-300">Auto-generate on import (video)</span>
            <input
              type="checkbox"
              checked={proxyAutoGenerate}
              onChange={(e) => setProxyAutoGenerate(e.target.checked)}
              className="accent-[#28B8DD] cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-zinc-300">Low RAM Mode (1 concurrent job)</span>
            <input
              type="checkbox"
              checked={lowMemoryMode}
              onChange={(e) => setLowMemoryMode(e.target.checked)}
              className="accent-[#28B8DD] cursor-pointer"
            />
          </label>

          <div className="pt-2 border-t border-zinc-800/80 text-[10px] text-zinc-500 space-y-1">
            <div>
              Changes apply to subsequent proxy jobs. Existing proxies are not
              deleted or regenerated automatically.
            </div>
            <div>
              Final Video, Audio, GIF, and Cover exports{" "}
              <strong className="text-zinc-300">always use original media</strong>.
            </div>
            {proxyQueue.length > 0 && (
              <div className="font-mono text-[#28B8DD]">
                Queued jobs: {proxyQueue.length}
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-2.5 border-t border-zinc-800 flex justify-end bg-[#0e1116]">
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="px-3.5 py-1.5 rounded text-xs bg-[#103447] hover:bg-[#15455e] border border-[#28B8DD]/50 text-[#28B8DD] font-medium cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
