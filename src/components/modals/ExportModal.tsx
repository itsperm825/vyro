import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  X,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  computeDimensionsForAspect,
  estimateVideoBitrateMbps,
} from "../../lib/aspectRatio";
import {
  formatFileSizeFromBytes,
  formatFileSizeFromMb,
} from "../../lib/fileSize";
import {
  getActiveVisualLayers,
  getContentEndTicks,
} from "../../lib/playbackEngine";
import {
  cancelTimelineExport,
  chooseExportDirectoryDialog,
  exportCoverFrame,
  isTauriRuntime,
  resolveAssetUrl,
  resolveMediaStreamUrl,
  revealProjectLocation,
  startTimelineExport,
  type ExportProgressEvent,
  type ExportResult,
} from "../../lib/tauri";
import { formatTimecode, TICKS_PER_SECOND } from "../../lib/timebase";
import { useEditorStore } from "../../store/useEditorStore";
import type { FpsTimebase, MediaAsset, TimelineClip, Track } from "../../types/editor";

const VIDEO_RES_OPTIONS = [
  { id: 480, label: "480p" },
  { id: 720, label: "720p" },
  { id: 1080, label: "1080p" },
  { id: 1440, label: "2K (1440p)" },
  { id: 2160, label: "4K (2160p)" },
] as const;

const VIDEO_FPS_OPTIONS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;
const GIF_RES_OPTIONS = [240, 320, 480, 640] as const;
const GIF_FPS_OPTIONS = [10, 15, 20, 24, 30] as const;

/**
 * Isolated progress panel so high-frequency FFmpeg `export:progress` events
 * never re-render the video preview or form controls inside ExportModal.
 */
const ExportProgressPanel = memo(function ExportProgressPanel({
  activeTimelineName,
  setActiveExportBanner,
}: {
  activeTimelineName: string;
  setActiveExportBanner: (
    banner: {
      timelineName: string;
      percent: number;
      outputType: string;
      encoder: string;
    } | null
  ) => void;
}) {
  const [progress, setProgress] = useState<ExportProgressEvent | null>(null);
  const lastBannerUpdateRef = useRef(0);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<ExportProgressEvent>("export:progress", (ev) => {
      setProgress(ev.payload);
      const now = performance.now();
      if (now - lastBannerUpdateRef.current >= 250 || ev.payload.percent >= 100) {
        lastBannerUpdateRef.current = now;
        setActiveExportBanner({
          timelineName: activeTimelineName,
          percent: ev.payload.percent,
          outputType: ev.payload.outputType,
          encoder: ev.payload.encoder,
        });
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [activeTimelineName, setActiveExportBanner]);

  if (!progress) {
    return (
      <div className="p-2.5 rounded bg-[#0c0f13] border border-sky-800/60 flex items-center gap-2 text-[11px] text-sky-300">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        Preparing export…
      </div>
    );
  }

  const etaSeconds =
    progress.percent > 1 && progress.percent < 100
      ? Math.max(
          0,
          Math.round(
            ((progress.elapsedMs / 1000) * (100 - progress.percent)) /
              progress.percent
          )
        )
      : null;

  return (
    <div className="p-2.5 rounded bg-[#0c0f13] border border-sky-800/60 space-y-1.5">
      <div className="flex justify-between text-[11px]">
        <span className="text-sky-300 font-medium inline-flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Exporting {progress.outputType.toUpperCase()} ({progress.encoder})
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
        <span>
          Elapsed {(progress.elapsedMs / 1000).toFixed(1)}s
          {etaSeconds !== null ? ` • ETA ${etaSeconds}s` : ""}
        </span>
        <span>
          {progress.fps.toFixed(1)} fps • {progress.speed}
        </span>
      </div>
    </div>
  );
});

/**
 * Isolated preview player using native video clock during playback and
 * guarded seeking during scrubbing so rapid inputs or export progress events
 * never stutter or repeatedly re-seek the decoder.
 */
const ExportPreviewPlayer = memo(function ExportPreviewPlayer({
  clips,
  tracks,
  mediaAssets,
  contentEndTicks,
  fps,
  aspectWidth,
  aspectHeight,
  previewTicks,
  seekSignal,
  previewPlaying,
  exportedPreviewPath,
  onClearExportedPreview,
  onPreviewTicksChange,
  onUserScrub,
  onPreviewPlayingChange,
  onToggleEditCover,
  onActiveAssetChange,
}: {
  clips: TimelineClip[];
  tracks: Track[];
  mediaAssets: MediaAsset[];
  contentEndTicks: number;
  fps: FpsTimebase;
  aspectWidth: number;
  aspectHeight: number;
  previewTicks: number;
  seekSignal: number;
  previewPlaying: boolean;
  exportedPreviewPath: string | null;
  onClearExportedPreview: () => void;
  onPreviewTicksChange: (ticks: number) => void;
  onUserScrub: (ticks: number) => void;
  onPreviewPlayingChange: (playing: boolean) => void;
  onToggleEditCover: () => void;
  onActiveAssetChange: (asset: MediaAsset | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const seekGenRef = useRef(0);
  const hasContent = contentEndTicks > 0;

  const firstVisualLayer = useMemo(() => {
    const layers = getActiveVisualLayers(clips, tracks, previewTicks);
    return layers[layers.length - 1] ?? null;
  }, [clips, tracks, previewTicks]);

  const previewAsset = firstVisualLayer
    ? mediaAssets.find((a) => a.id === firstVisualLayer.clip.assetId) ?? null
    : null;

  useEffect(() => {
    onActiveAssetChange(previewAsset);
  }, [previewAsset, onActiveAssetChange]);

  const activeSourcePath = exportedPreviewPath ?? previewAsset?.filePath ?? null;
  const activeIsImage = !exportedPreviewPath && previewAsset?.mediaType === "image";
  const activeIsVideo = Boolean(exportedPreviewPath || previewAsset?.mediaType === "video");

  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [exportedDurationSec, setExportedDurationSec] = useState(0);

  useEffect(() => {
    if (!activeSourcePath) {
      setStreamUrl(null);
      loadedUrlRef.current = null;
      return;
    }
    let alive = true;
    void resolveMediaStreamUrl(activeSourcePath)
      .catch(() => resolveAssetUrl(activeSourcePath))
      .then((url) => {
        if (!alive) return;
        setStreamUrl((prev) => (prev === url ? prev : url));
      });
    return () => {
      alive = false;
    };
  }, [activeSourcePath]);

  // Honor track/clip mute & volume for embedded audio sync
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (exportedPreviewPath) {
      v.muted = false;
      v.volume = 1;
      return;
    }
    if (!firstVisualLayer) {
      v.muted = true;
      return;
    }
    const track = tracks.find((t) => t.id === firstVisualLayer.clip.trackId);
    const anySolo = tracks.some((t) => t.solo);
    const isMuted =
      Boolean(firstVisualLayer.clip.muted) ||
      Boolean(track?.muted) ||
      (anySolo && !track?.solo);
    v.muted = isMuted;
    v.volume = Math.max(0, Math.min(1, firstVisualLayer.clip.volume ?? 1));
  }, [exportedPreviewPath, firstVisualLayer?.clip.id, firstVisualLayer?.clip.muted, firstVisualLayer?.clip.volume, firstVisualLayer?.clip.trackId, tracks]);

  // Perform guarded explicit seeks (scrubbing, cover frame change, clip switch)
  const lastSeekSignalRef = useRef(seekSignal);
  const lastClipIdRef = useRef<string | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeIsVideo || !streamUrl) return;
    const isExplicitSeek = seekSignal !== lastSeekSignalRef.current;
    const clipId = exportedPreviewPath ? "__exported__" : firstVisualLayer?.clip.id ?? null;
    const isClipSwitch = clipId !== lastClipIdRef.current;
    const isUrlChanged = loadedUrlRef.current !== streamUrl;

    if (!isExplicitSeek && !isClipSwitch && !isUrlChanged) {
      return;
    }

    lastSeekSignalRef.current = seekSignal;
    lastClipIdRef.current = clipId;
    loadedUrlRef.current = streamUrl;

    const targetTime = exportedPreviewPath
      ? previewTicks / TICKS_PER_SECOND
      : firstVisualLayer?.sourceTimeSeconds ?? 0;

    if (Math.abs(v.currentTime - targetTime) < 0.015 && !isUrlChanged) {
      return;
    }

    const gen = ++seekGenRef.current;
    const applySeek = () => {
      if (gen !== seekGenRef.current) return;
      try {
        v.currentTime = Math.max(0, targetTime);
      } catch {
        // Decoder not ready yet; loadedmetadata will retry
      }
    };

    if (v.readyState >= 1) {
      applySeek();
    } else {
      v.addEventListener("loadedmetadata", applySeek, { once: true });
    }
  }, [streamUrl, activeIsVideo, exportedPreviewPath, firstVisualLayer?.clip.id, firstVisualLayer?.sourceTimeSeconds, seekSignal, previewTicks]);

  // Drive native video play/pause and sync timeline ticks FROM video clock
  useEffect(() => {
    const v = videoRef.current;
    if (!previewPlaying) {
      v?.pause();
      return;
    }

    if (activeIsVideo && v && streamUrl) {
      void v.play().catch(() => {});
      let raf = 0;
      const syncFromVideo = () => {
        if (!videoRef.current) return;
        const curSec = videoRef.current.currentTime;
        if (exportedPreviewPath) {
          const nextTicks = Math.round(curSec * TICKS_PER_SECOND);
          if (videoRef.current.ended) {
            onPreviewTicksChange(0);
            onPreviewPlayingChange(false);
            return;
          }
          onPreviewTicksChange(nextTicks);
        } else if (firstVisualLayer) {
          const relSec = Math.max(
            0,
            curSec - firstVisualLayer.clip.sourceInTicks / TICKS_PER_SECOND
          );
          const nextTicks =
            firstVisualLayer.clip.startTicks +
            Math.round(relSec * TICKS_PER_SECOND);
          const clipEnd =
            firstVisualLayer.clip.startTicks +
            firstVisualLayer.clip.durationTicks;
          if (nextTicks >= contentEndTicks) {
            onPreviewTicksChange(0);
            onPreviewPlayingChange(false);
            return;
          }
          onPreviewTicksChange(Math.min(nextTicks, clipEnd));
        }
        raf = window.requestAnimationFrame(syncFromVideo);
      };
      raf = window.requestAnimationFrame(syncFromVideo);
      return () => window.cancelAnimationFrame(raf);
    }

    // Fallback wall-clock advance for image clips / gaps
    const startWall = performance.now();
    const startTicks = previewTicks;
    let raf = 0;
    const step = (now: number) => {
      const next =
        startTicks + Math.round(((now - startWall) * TICKS_PER_SECOND) / 1000);
      if (next >= contentEndTicks) {
        onPreviewTicksChange(0);
        onPreviewPlayingChange(false);
        return;
      }
      onPreviewTicksChange(next);
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [previewPlaying, activeIsVideo, streamUrl, exportedPreviewPath, contentEndTicks, firstVisualLayer?.clip.id, onPreviewTicksChange, onPreviewPlayingChange]);

  const maxTicks = exportedPreviewPath
    ? Math.max(1, Math.round(exportedDurationSec * TICKS_PER_SECOND) || contentEndTicks)
    : Math.max(1, contentEndTicks);

  return (
    <>
      <div className="w-full rounded-md border border-zinc-800 bg-black overflow-hidden relative flex items-center justify-center max-h-[260px]">
        <div
          style={{
            aspectRatio: `${Math.max(1, aspectWidth)} / ${Math.max(1, aspectHeight)}`,
          }}
          className="relative w-full max-h-[260px] flex items-center justify-center bg-black"
        >
          {/* Keep <video> mounted when possible to avoid decoder reinitialization */}
          <video
            ref={videoRef}
            src={activeIsVideo && streamUrl ? streamUrl : undefined}
            playsInline
            preload="auto"
            onLoadedMetadata={(e) => {
              if (exportedPreviewPath) {
                setExportedDurationSec(e.currentTarget.duration || 0);
              }
            }}
            className={`w-full h-full object-contain ${
              activeIsVideo && streamUrl ? "block" : "hidden"
            }`}
          />
          {activeIsImage && streamUrl && (
            <img
              src={streamUrl}
              alt={previewAsset?.fileName ?? "Preview"}
              className="w-full h-full object-contain"
            />
          )}
          {!streamUrl && (
            <span className="text-[11px] text-zinc-500">
              {hasContent ? "Black frame (gap)" : "No clips on timeline"}
            </span>
          )}
        </div>

        {exportedPreviewPath ? (
          <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2">
            <span className="px-2 py-0.5 rounded bg-emerald-950/90 border border-emerald-700/70 text-[10px] text-emerald-300 font-medium">
              Exported Output
            </span>
            <button
              type="button"
              onClick={onClearExportedPreview}
              className="px-2 py-0.5 rounded bg-black/80 hover:bg-black border border-zinc-700 text-[10px] text-zinc-200 cursor-pointer"
            >
              Timeline Preview
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onToggleEditCover}
            className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-1 rounded bg-black/75 hover:bg-black border border-zinc-700 text-[10px] text-zinc-200 cursor-pointer"
          >
            <ImageIcon className="w-3 h-3 text-sky-400" />
            Edit Cover
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!hasContent && !exportedPreviewPath}
          onClick={() => onPreviewPlayingChange(!previewPlaying)}
          aria-label={previewPlaying ? "Pause preview" : "Play preview"}
          className="p-1.5 rounded-full bg-sky-500 hover:bg-sky-400 text-zinc-950 disabled:opacity-35 cursor-pointer"
        >
          {previewPlaying ? (
            <Pause className="w-3 h-3 fill-current" />
          ) : (
            <Play className="w-3 h-3 fill-current ml-0.5" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={maxTicks}
          value={Math.min(previewTicks, maxTicks)}
          onChange={(e) => onUserScrub(Number(e.target.value))}
          className="flex-1 accent-sky-500 cursor-pointer"
        />
        <span className="font-mono text-[10px] text-zinc-400 shrink-0">
          {formatTimecode(previewTicks, fps)}
        </span>
      </div>
    </>
  );
});

export function ExportModal() {
  const activeModal = useEditorStore((s) => s.activeModal);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);
  const projectName = useEditorStore((s) => s.projectName);
  const aspectRatio = useEditorStore((s) => s.aspectRatio);
  const customAspectRatio = useEditorStore((s) => s.customAspectRatio);
  const fps = useEditorStore((s) => s.fps);
  const tracks = useEditorStore((s) => s.tracks);
  const clips = useEditorStore((s) => s.clips);
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const timelines = useEditorStore((s) => s.timelines);
  const activeTimelineId = useEditorStore((s) => s.activeTimelineId);
  const coverSettings = useEditorStore((s) => s.coverSettings);
  const setCoverSettings = useEditorStore((s) => s.setCoverSettings);
  const exportCoverRequested = useEditorStore((s) => s.exportCoverRequested);
  const clearCoverEditorRequest = useEditorStore((s) => s.clearCoverEditorRequest);
  const setActiveBackgroundJobs = useEditorStore((s) => s.setActiveBackgroundJobs);
  const setActiveExportBanner = useEditorStore((s) => s.setActiveExportBanner);
  const requestReturnHome = useEditorStore((s) => s.requestReturnHome);

  const activeTimelineName =
    timelines.find((t) => t.id === activeTimelineId)?.name ?? "Timeline 01";
  const contentEndTicks = getContentEndTicks(clips);
  const totalSeconds = contentEndTicks / TICKS_PER_SECOND;

  const defaultBase = useMemo(
    () =>
      `${projectName}-${activeTimelineName}`
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 56) || "vyro-export",
    [projectName, activeTimelineName]
  );

  // Destination
  const [fileName, setFileName] = useState(defaultBase);
  const [destDir, setDestDir] = useState("D:\\VyroDev\\media\\exports");

  // Video output settings
  const [exportVideo, setExportVideo] = useState(true);
  const [videoHeight, setVideoHeight] = useState<number>(1080);
  const [bitrateMode, setBitrateMode] = useState<
    "recommended" | "lower" | "higher" | "custom"
  >("recommended");
  const [customMbps, setCustomMbps] = useState(12);
  const [codec, setCodec] = useState<"h264" | "h265">("h264");
  const [format, setFormat] = useState<"mp4" | "mov">("mp4");
  const [outFps, setOutFps] = useState<number>(fps);
  const [encoderMode, setEncoderMode] = useState<"auto" | "qsv" | "cpu">("auto");
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Audio-only output settings
  const [exportAudio, setExportAudio] = useState(false);
  const [audioFormat, setAudioFormat] = useState<"mp3" | "wav" | "aac" | "flac">("mp3");
  const [audioBitrateKbps, setAudioBitrateKbps] = useState(192);
  const [audioSampleRate, setAudioSampleRate] = useState(48000);

  // GIF output settings
  const [exportGif, setExportGif] = useState(false);
  const [gifHeight, setGifHeight] = useState(320);
  const [gifFps, setGifFps] = useState(15);

  // Preview & Cover editor state
  const [previewTicks, setPreviewTicks] = useState(0);
  const [seekSignal, setSeekSignal] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [activePreviewAsset, setActivePreviewAsset] = useState<MediaAsset | null>(null);
  const [exportedPreviewPath, setExportedPreviewPath] = useState<string | null>(null);
  const [editCoverOpen, setEditCoverOpen] = useState(false);
  const [coverStatus, setCoverStatus] = useState<string | null>(null);

  // Export job state
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backgrounded, setBackgrounded] = useState(false);

  const handleUserScrub = useCallback((ticks: number) => {
    setPreviewTicks(ticks);
    setSeekSignal((s) => s + 1);
  }, []);

  const handleToggleEditCover = useCallback(() => {
    setEditCoverOpen((o) => !o);
    setCoverSettings({
      ...coverSettings,
      frameTicks: previewTicks,
    });
  }, [coverSettings, previewTicks, setCoverSettings]);

  const handleClearExportedPreview = useCallback(() => {
    setExportedPreviewPath(null);
    setPreviewPlaying(false);
    setPreviewTicks(0);
    setSeekSignal((s) => s + 1);
  }, []);

  useEffect(() => {
    if (activeModal === "export" && !exporting) {
      setFileName(defaultBase);
      setOutFps(fps);
      setError(null);
      setResult(null);
      setPreviewTicks(0);
      setSeekSignal((s) => s + 1);
      setPreviewPlaying(false);
      setExportedPreviewPath(null);
      setBackgrounded(false);
      setCoverStatus(null);
      if (exportCoverRequested) {
        setEditCoverOpen(true);
        clearCoverEditorRequest();
      }
    }
  }, [activeModal, defaultBase, fps, exporting, exportCoverRequested, clearCoverEditorRequest]);

  if (activeModal !== "export" || backgrounded) return null;

  const videoDims = computeDimensionsForAspect(
    aspectRatio,
    videoHeight,
    customAspectRatio
  );
  const gifDims = computeDimensionsForAspect(
    aspectRatio,
    gifHeight,
    customAspectRatio
  );
  const effectiveBitrateMbps = estimateVideoBitrateMbps(
    videoDims.width,
    videoDims.height,
    outFps,
    codec,
    bitrateMode,
    customMbps
  );
  const estVideoMb =
    totalSeconds > 0
      ? ((effectiveBitrateMbps + 0.192) * totalSeconds) / 8
      : 0;
  const estAudioMb =
    totalSeconds > 0
      ? audioFormat === "wav"
        ? (audioSampleRate * 4 * totalSeconds) / (1024 * 1024)
        : audioFormat === "flac"
          ? (audioSampleRate * 2.2 * totalSeconds) / (1024 * 1024)
          : (audioBitrateKbps * totalSeconds) / (8 * 1024)
      : 0;
  const estGifMb =
    totalSeconds > 0
      ? ((gifDims.width * gifDims.height * gifFps * 0.12) * totalSeconds) /
        (8 * 1024 * 1024)
      : 0;

  const safeName = fileName.trim() || defaultBase;
  const videoPath = `${destDir}\\${safeName}.${format}`;
  const audioPath = `${destDir}\\${safeName}.${audioFormat}`;
  const gifPath = `${destDir}\\${safeName}.gif`;
  const hasContent = contentEndTicks > 0;
  const anySelected = exportVideo || exportAudio || exportGif;
  const selectedCount =
    (exportVideo ? 1 : 0) + (exportAudio ? 1 : 0) + (exportGif ? 1 : 0);
  const estTotalMb =
    (exportVideo ? estVideoMb : 0) +
    (exportAudio ? estAudioMb : 0) +
    (exportGif ? estGifMb : 0);

  const handleBrowseDir = async () => {
    try {
      const picked = await chooseExportDirectoryDialog();
      if (picked) setDestDir(picked);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportCover = async (ext: "jpg" | "png") => {
    if (!activePreviewAsset) return;
    const out = `${destDir}\\${safeName}-cover.${ext}`;
    try {
      await exportCoverFrame({
        sourcePath: activePreviewAsset.filePath,
        seekSeconds: coverSettings.frameTicks / TICKS_PER_SECOND,
        outputPath: out,
      });
      setCoverStatus(`Saved cover: ${out}`);
    } catch (err) {
      setCoverStatus(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStartExport = async () => {
    if (!hasContent || !anySelected || exporting) return;
    // Pause preview by default to avoid GPU/decoder contention with FFmpeg
    setPreviewPlaying(false);
    setExportedPreviewPath(null);
    setExporting(true);
    setError(null);
    setResult(null);
    setActiveBackgroundJobs(1);

    const req = {
      timelineName: activeTimelineName,
      video: exportVideo
        ? {
            outputPath: videoPath,
            width: videoDims.width,
            height: videoDims.height,
            fps: outFps,
            codec,
            format,
            bitrateMbps: effectiveBitrateMbps,
            encoderMode,
            quality: bitrateMode,
          }
        : null,
      audio: exportAudio
        ? {
            outputPath: audioPath,
            format: audioFormat,
            bitrateKbps: audioBitrateKbps,
            sampleRate: audioSampleRate,
          }
        : null,
      gif: exportGif
        ? {
            outputPath: gifPath,
            width: gifDims.width,
            height: gifDims.height,
            fps: gifFps,
          }
        : null,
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
    };

    try {
      const res = await startTimelineExport(req);
      setResult(res);
      setActiveExportBanner(null);
      const completedVideo = res.outputs.find((o) => o.outputType === "video");
      if (completedVideo) {
        setExportedPreviewPath(completedVideo.outputPath);
        setPreviewTicks(0);
        setSeekSignal((s) => s + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setActiveExportBanner(null);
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
        className="w-full max-w-4xl max-h-[90vh] rounded-xl bg-[#12161d] border border-zinc-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between shrink-0">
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

        {/* Two-Column Body */}
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-0 divide-y md:divide-y-0 md:divide-x divide-zinc-800">
          {/* LEFT: Preview + Cover + Timeline Summary */}
          <div className="md:col-span-5 p-4 space-y-3 bg-[#0e1116]">
            <ExportPreviewPlayer
              clips={clips}
              tracks={tracks}
              mediaAssets={mediaAssets}
              contentEndTicks={contentEndTicks}
              fps={fps}
              aspectWidth={videoDims.width}
              aspectHeight={videoDims.height}
              previewTicks={previewTicks}
              seekSignal={seekSignal}
              previewPlaying={previewPlaying}
              exportedPreviewPath={exportedPreviewPath}
              onClearExportedPreview={handleClearExportedPreview}
              onPreviewTicksChange={setPreviewTicks}
              onUserScrub={handleUserScrub}
              onPreviewPlayingChange={setPreviewPlaying}
              onToggleEditCover={handleToggleEditCover}
              onActiveAssetChange={setActivePreviewAsset}
            />

            {editCoverOpen && (
              <div className="p-2.5 rounded bg-[#141820] border border-zinc-700 space-y-2 text-[11px]">
                <div className="flex items-center justify-between font-medium text-zinc-200">
                  <span>Cover Frame</span>
                  <span className="font-mono text-[10px] text-sky-300">
                    {formatTimecode(coverSettings.frameTicks, fps)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, contentEndTicks)}
                  value={Math.min(coverSettings.frameTicks, Math.max(1, contentEndTicks))}
                  onChange={(e) => {
                    const t = Number(e.target.value);
                    setCoverSettings({ ...coverSettings, frameTicks: t });
                    handleUserScrub(t);
                  }}
                  className="w-full accent-sky-500 cursor-pointer"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!activePreviewAsset}
                    onClick={() => void handleExportCover("jpg")}
                    className="flex-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-40 cursor-pointer"
                  >
                    Save JPG
                  </button>
                  <button
                    type="button"
                    disabled={!activePreviewAsset}
                    onClick={() => void handleExportCover("png")}
                    className="flex-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-40 cursor-pointer"
                  >
                    Save PNG
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCoverSettings({
                        mode: "frame",
                        frameTicks: 0,
                        imagePath: null,
                        cropX: 0,
                        cropY: 0,
                        zoom: 1,
                      })
                    }
                    className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-400 cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
                {coverStatus && (
                  <div className="text-[10px] font-mono text-emerald-300 break-all">
                    {coverStatus}
                  </div>
                )}
              </div>
            )}

            <div className="p-2.5 rounded bg-[#12161d] border border-zinc-800/80 space-y-1 text-[11px] font-mono">
              <div className="flex justify-between">
                <span className="text-zinc-500 font-sans">Timeline</span>
                <span className="text-zinc-200">{activeTimelineName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500 font-sans">Duration</span>
                <span className="text-zinc-200">
                  {formatTimecode(contentEndTicks, fps)}
                </span>
              </div>
              {exportVideo && (
                <div
                  className="flex justify-between"
                  title="Approximate estimated output size based on duration, resolution, frame rate, codec, and bitrate."
                >
                  <span className="text-zinc-500 font-sans">Est. Video</span>
                  <span className="text-sky-300">
                    {formatFileSizeFromMb(estVideoMb)}
                  </span>
                </div>
              )}
              {exportAudio && (
                <div
                  className="flex justify-between"
                  title="Approximate estimated audio-only output size based on format, bitrate/sample rate, and duration."
                >
                  <span className="text-zinc-500 font-sans">Est. Audio</span>
                  <span className="text-emerald-300">
                    {formatFileSizeFromMb(estAudioMb)}
                  </span>
                </div>
              )}
              {exportGif && (
                <div
                  className="flex justify-between"
                  title="Approximate estimated GIF output size; actual size varies with frame complexity and palette."
                >
                  <span className="text-zinc-500 font-sans">Est. GIF</span>
                  <span className="text-amber-300">
                    {formatFileSizeFromMb(estGifMb)}
                  </span>
                </div>
              )}
              {selectedCount > 1 && (
                <div
                  className="flex justify-between pt-1 mt-1 border-t border-zinc-800/80"
                  title="Combined approximate estimate across all selected export outputs."
                >
                  <span className="text-zinc-400 font-sans font-medium">Est. Total</span>
                  <span className="text-zinc-100 font-medium">
                    {formatFileSizeFromMb(estTotalMb)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: Name, Export to, Video, Audio, GIF */}
          <div className="md:col-span-7 p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="block text-[11px] text-zinc-400">Name</label>
                <input
                  type="text"
                  disabled={exporting}
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="w-full bg-[#0c0f13] border border-zinc-800 rounded px-2.5 py-1.5 text-zinc-200 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] text-zinc-400">
                  Export to
                </label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    disabled={exporting}
                    value={destDir}
                    onChange={(e) => setDestDir(e.target.value)}
                    className="flex-1 min-w-0 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1.5 font-mono text-[10px] text-zinc-200 outline-none"
                  />
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleBrowseDir()}
                    className="px-2 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
                    title="Choose destination folder"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Export Video */}
            <div className="rounded-lg border border-zinc-800 bg-[#0e1116] p-3 space-y-2">
              <label className="flex items-center gap-2 font-semibold text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={exporting}
                  checked={exportVideo}
                  onChange={(e) => setExportVideo(e.target.checked)}
                  className="accent-sky-500 cursor-pointer"
                />
                Video
                <span className="ml-auto font-mono text-[10px] text-zinc-500">
                  {videoDims.width}×{videoDims.height}
                </span>
              </label>

              {exportVideo && (
                <div className="space-y-2 pt-1 text-[11px]">
                  <div className="grid grid-cols-3 items-center gap-2">
                    <span className="text-zinc-400">Resolution</span>
                    <select
                      disabled={exporting}
                      value={videoHeight}
                      onChange={(e) => setVideoHeight(Number(e.target.value))}
                      className="col-span-2 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 text-zinc-200 outline-none"
                    >
                      {VIDEO_RES_OPTIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-3 items-center gap-2">
                    <span className="text-zinc-400">Bit rate</span>
                    <div className="col-span-2 flex gap-1.5">
                      <select
                        disabled={exporting}
                        value={bitrateMode}
                        onChange={(e) =>
                          setBitrateMode(
                            e.target.value as
                              | "recommended"
                              | "lower"
                              | "higher"
                              | "custom"
                          )
                        }
                        className="flex-1 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 text-zinc-200 outline-none"
                      >
                        <option value="recommended">Recommended ({effectiveBitrateMbps} Mbps)</option>
                        <option value="lower">Lower</option>
                        <option value="higher">Higher</option>
                        <option value="custom">Custom</option>
                      </select>
                      {bitrateMode === "custom" && (
                        <input
                          type="number"
                          min={0.5}
                          max={200}
                          step={0.5}
                          value={customMbps}
                          onChange={(e) => setCustomMbps(Number(e.target.value))}
                          className="w-20 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 font-mono text-zinc-200 outline-none"
                          aria-label="Custom bitrate Mbps"
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 items-center gap-2">
                    <span className="text-zinc-400">Codec</span>
                    <select
                      disabled={exporting}
                      value={codec}
                      onChange={(e) => setCodec(e.target.value as "h264" | "h265")}
                      className="col-span-2 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 text-zinc-200 outline-none"
                    >
                      <option value="h264">H.264</option>
                      <option value="h265">H.265 / HEVC</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-3 items-center gap-2">
                    <span className="text-zinc-400">Format</span>
                    <select
                      disabled={exporting}
                      value={format}
                      onChange={(e) => setFormat(e.target.value as "mp4" | "mov")}
                      className="col-span-2 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 uppercase text-zinc-200 outline-none"
                    >
                      <option value="mp4">MP4</option>
                      <option value="mov">MOV</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-3 items-center gap-2">
                    <span className="text-zinc-400">Frame rate</span>
                    <select
                      disabled={exporting}
                      value={outFps}
                      onChange={(e) => setOutFps(Number(e.target.value))}
                      className="col-span-2 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 font-mono text-zinc-200 outline-none"
                    >
                      {VIDEO_FPS_OPTIONS.map((f) => (
                        <option key={f} value={f}>
                          {f} fps
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-3 items-center gap-2 opacity-60">
                    <span className="text-zinc-400">Optical flow</span>
                    <span
                      className="col-span-2 px-2 py-1 rounded bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-500"
                      title="Motion-interpolated optical flow is deferred until a dedicated engine is implemented."
                    >
                      Off (Unavailable in Phase 1F)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowAdvanced((s) => !s)}
                    className="inline-flex items-center gap-1 text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer pt-0.5"
                  >
                    {showAdvanced ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                    Advanced Settings (Encoder)
                  </button>

                  {showAdvanced && (
                    <div className="grid grid-cols-3 items-center gap-2 pt-1">
                      <span className="text-zinc-400">Encoder</span>
                      <select
                        disabled={exporting}
                        value={encoderMode}
                        onChange={(e) =>
                          setEncoderMode(e.target.value as "auto" | "qsv" | "cpu")
                        }
                        className="col-span-2 bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 text-zinc-200 outline-none"
                      >
                        <option value="auto">Auto (Intel QSV → CPU fallback)</option>
                        <option value="qsv">Intel QSV Hardware</option>
                        <option value="cpu">CPU Software</option>
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Export Audio */}
            <div className="rounded-lg border border-zinc-800 bg-[#0e1116] p-3 space-y-2">
              <label className="flex items-center gap-2 font-semibold text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={exporting}
                  checked={exportAudio}
                  onChange={(e) => setExportAudio(e.target.checked)}
                  className="accent-sky-500 cursor-pointer"
                />
                Audio
              </label>
              {exportAudio && (
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <select
                    value={audioFormat}
                    onChange={(e) =>
                      setAudioFormat(
                        e.target.value as "mp3" | "wav" | "aac" | "flac"
                      )
                    }
                    className="bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 uppercase text-zinc-200"
                  >
                    <option value="mp3">MP3</option>
                    <option value="wav">WAV</option>
                    <option value="aac">AAC</option>
                    <option value="flac">FLAC</option>
                  </select>
                  <select
                    disabled={audioFormat === "wav" || audioFormat === "flac"}
                    value={audioBitrateKbps}
                    onChange={(e) => setAudioBitrateKbps(Number(e.target.value))}
                    className="bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 font-mono text-zinc-200 disabled:opacity-40"
                  >
                    <option value={128}>128 kbps</option>
                    <option value={192}>192 kbps</option>
                    <option value={256}>256 kbps</option>
                    <option value={320}>320 kbps</option>
                  </select>
                  <select
                    value={audioSampleRate}
                    onChange={(e) => setAudioSampleRate(Number(e.target.value))}
                    className="bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 font-mono text-zinc-200"
                  >
                    <option value={44100}>44.1 kHz</option>
                    <option value={48000}>48 kHz</option>
                  </select>
                </div>
              )}
            </div>

            {/* Export GIF */}
            <div className="rounded-lg border border-zinc-800 bg-[#0e1116] p-3 space-y-2">
              <label className="flex items-center gap-2 font-semibold text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={exporting}
                  checked={exportGif}
                  onChange={(e) => setExportGif(e.target.checked)}
                  className="accent-sky-500 cursor-pointer"
                />
                GIF
                <span className="ml-auto font-mono text-[10px] text-zinc-500">
                  {gifDims.width}×{gifDims.height} • No audio
                </span>
              </label>
              {exportGif && (
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <select
                    value={gifHeight}
                    onChange={(e) => setGifHeight(Number(e.target.value))}
                    className="bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 text-zinc-200"
                  >
                    {GIF_RES_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}p
                      </option>
                    ))}
                  </select>
                  <select
                    value={gifFps}
                    onChange={(e) => setGifFps(Number(e.target.value))}
                    className="bg-[#0c0f13] border border-zinc-800 rounded px-2 py-1 font-mono text-zinc-200"
                  >
                    {GIF_FPS_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f} fps
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {exporting && (
              <ExportProgressPanel
                activeTimelineName={activeTimelineName}
                setActiveExportBanner={setActiveExportBanner}
              />
            )}

            {error && (
              <div className="p-2.5 rounded bg-red-950/50 border border-red-800/60 text-red-200 text-[11px] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {result && (
              <div className="p-3 rounded bg-emerald-950/40 border border-emerald-700/60 space-y-2 text-[11px]">
                <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  Export Complete ({(result.elapsedMs / 1000).toFixed(1)}s)
                </div>
                {result.outputs.map((o) => (
                  <div
                    key={o.outputPath}
                    className="flex items-center justify-between gap-2 font-mono text-[10px] text-zinc-300"
                  >
                    <span className="truncate">
                      [{o.outputType.toUpperCase()}] {o.encoderUsed}
                      {o.usedCpuFallback ? " (CPU fallback)" : ""} •{" "}
                      {formatFileSizeFromBytes(o.fileSizeBytes)}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {o.outputType === "video" && (
                        <button
                          type="button"
                          onClick={() => {
                            setExportedPreviewPath(o.outputPath);
                            setPreviewTicks(0);
                            setSeekSignal((s) => s + 1);
                            setPreviewPlaying(true);
                          }}
                          className="px-2 py-0.5 rounded bg-sky-950/70 hover:bg-sky-900 border border-sky-700/70 text-sky-200 cursor-pointer"
                        >
                          Play
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void revealProjectLocation(o.outputPath).catch(() => {})
                        }
                        className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 cursor-pointer"
                      >
                        Open
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-zinc-800 flex items-center justify-end gap-2 shrink-0 bg-[#0e1116]">
          {exporting ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setBackgrounded(true);
                  void requestReturnHome();
                }}
                className="px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 cursor-pointer"
              >
                Back to Home
              </button>
              <button
                type="button"
                onClick={() => void cancelTimelineExport()}
                className="px-3.5 py-1.5 rounded text-xs bg-red-600 hover:bg-red-500 text-white font-medium cursor-pointer"
              >
                Cancel
              </button>
            </>
          ) : result ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setActiveModal(null);
                  void requestReturnHome();
                }}
                className="px-3 py-1.5 rounded text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 cursor-pointer"
              >
                Back to Home
              </button>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="px-3.5 py-1.5 rounded text-xs bg-sky-600 hover:bg-sky-500 text-white font-medium cursor-pointer"
              >
                Return to Editor
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="px-3 py-1.5 rounded text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!hasContent || !anySelected}
                onClick={() => void handleStartExport()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded text-xs bg-sky-600 hover:bg-sky-500 text-white font-medium disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
