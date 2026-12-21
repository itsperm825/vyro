import { invoke } from "@tauri-apps/api/core";
import {
  ChevronLeft,
  ChevronRight,
  Frame,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BRAND } from "../../config/brand";
import {
  getActiveAudioSources,
  getActiveVisualLayers,
  getContentEndTicks,
  getPreviewBufferDimensions,
} from "../../lib/playbackEngine";
import {
  generatePreviewFallbackUrl,
  isTauriRuntime,
  resolveAssetUrl,
  resolveMediaStreamUrl,
} from "../../lib/tauri";
import { formatTimecode, TICKS_PER_SECOND } from "../../lib/timebase";
import { useEditorStore } from "../../store/useEditorStore";
import type {
  AspectRatio,
  FpsTimebase,
  PreviewResolution,
} from "../../types/editor";

const ASPECT_CLASSES: Record<AspectRatio, string> = {
  "16:9": "aspect-video max-w-[720px] w-full",
  "9:16": "aspect-[9/16] h-full max-h-[360px]",
  "1:1": "aspect-square h-full max-h-[360px]",
  "4:5": "aspect-[4/5] h-full max-h-[360px]",
};

function drawContainFit(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
) {
  if (srcW <= 0 || srcH <= 0) return;
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = (dstW - drawW) / 2;
  const dy = (dstH - drawH) / 2;
  ctx.drawImage(source, dx, dy, drawW, drawH);
}

function logPlayback(stage: string, message: string) {
  if (!isTauriRuntime()) return;
  void invoke("log_frontend_event", {
    stage: `PLAYBACK:${stage}`,
    message,
  }).catch(() => {});
}

export function PreviewViewport() {
  const aspectRatio = useEditorStore((s) => s.aspectRatio);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const fps = useEditorStore((s) => s.fps);
  const setFps = useEditorStore((s) => s.setFps);
  const editingProfile = useEditorStore((s) => s.editingProfile);
  const lowMemoryMode = useEditorStore((s) => s.lowMemoryMode);
  const previewResolution = useEditorStore((s) => s.previewResolution);
  const setPreviewResolution = useEditorStore((s) => s.setPreviewResolution);
  const playheadTicks = useEditorStore((s) => s.playheadTicks);
  const setPlayheadTicks = useEditorStore((s) => s.setPlayheadTicks);
  const stepPlayheadFrames = useEditorStore((s) => s.stepPlayheadFrames);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const togglePlayback = useEditorStore((s) => s.togglePlayback);
  const stopPlayback = useEditorStore((s) => s.stopPlayback);
  const jumpToContentEnd = useEditorStore((s) => s.jumpToContentEnd);
  const showSafeAreas = useEditorStore((s) => s.showSafeAreas);
  const toggleSafeAreas = useEditorStore((s) => s.toggleSafeAreas);
  const clips = useEditorStore((s) => s.clips);
  const tracks = useEditorStore((s) => s.tracks);
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const playbackTelemetry = useEditorStore((s) => s.playbackTelemetry);
  const setPlaybackTelemetry = useEditorStore((s) => s.setPlaybackTelemetry);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoPoolRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioPoolRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const imagePoolRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const streamUrlMapRef = useRef<Map<string, string>>(new Map());
  const fallbackAttemptedRef = useRef<Set<string>>(new Set());
  const seekGenRef = useRef<number>(0);
  const [streamReadyRev, setStreamReadyRev] = useState(0);
  const [decoderError, setDecoderError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  // Register local media files with the Rust HTTP Range streaming server
  // so WebView2 gets full 206 Partial Content seeking even for paths containing `..` or large MP4s.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    const missing = mediaAssets.filter(
      (a) => a.filePath && !streamUrlMapRef.current.has(a.filePath)
    );
    if (missing.length === 0) return;

    void Promise.all(
      missing.map(async (asset) => {
        try {
          const url = await resolveMediaStreamUrl(asset.filePath);
          if (url && !cancelled) {
            streamUrlMapRef.current.set(asset.filePath, url);
          }
        } catch (err) {
          logPlayback("STREAM_REG_ERR", `${asset.filePath}: ${String(err)}`);
        }
      })
    ).then(() => {
      if (!cancelled) {
        setStreamReadyRev((r) => r + 1);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [mediaAssets]);

  const getMediaUrl = (filePath: string): string | null => {
    return streamUrlMapRef.current.get(filePath) ?? resolveAssetUrl(filePath);
  };

  const contentEndTicks = getContentEndTicks(clips);
  const bufferDims = getPreviewBufferDimensions(
    aspectRatio,
    editingProfile,
    previewResolution
  );
  const hasContent = clips.length > 0;

  // Pause & release all media element buffers on unmount
  useEffect(() => {
    const videos = videoPoolRef.current;
    const audios = audioPoolRef.current;
    const images = imagePoolRef.current;
    return () => {
      videos.forEach((v) => {
        v.pause();
        v.removeAttribute("src");
        v.load();
      });
      audios.forEach((a) => {
        a.pause();
        a.removeAttribute("src");
        a.load();
      });
      videos.clear();
      audios.clear();
      images.clear();
    };
  }, []);

  // Ensure media pool stays bounded in Low Memory Mode
  useEffect(() => {
    const activeIds = new Set(clips.map((c) => c.id));
    videoPoolRef.current.forEach((v, id) => {
      if (!activeIds.has(id)) {
        v.pause();
        v.removeAttribute("src");
        v.load();
        videoPoolRef.current.delete(id);
      }
    });
    audioPoolRef.current.forEach((a, id) => {
      if (!activeIds.has(id)) {
        a.pause();
        a.removeAttribute("src");
        a.load();
        audioPoolRef.current.delete(id);
      }
    });
    imagePoolRef.current.forEach((_, id) => {
      if (!activeIds.has(id)) {
        imagePoolRef.current.delete(id);
      }
    });
  }, [clips]);

  // Helper to get or create a pooled <video> element for a clip
  const getVideoEl = (
    clipId: string,
    filePath: string,
    srcUrl: string
  ): HTMLVideoElement => {
    let v = videoPoolRef.current.get(clipId);
    if (!v) {
      // Low Memory Mode cap: prune idle videos if pool grows too large
      const maxVideos = lowMemoryMode ? 6 : 14;
      if (videoPoolRef.current.size >= maxVideos) {
        const firstKey = videoPoolRef.current.keys().next().value;
        if (firstKey) {
          const old = videoPoolRef.current.get(firstKey);
          old?.pause();
          old?.removeAttribute("src");
          old?.load();
          videoPoolRef.current.delete(firstKey);
        }
      }
      v = document.createElement("video");
      v.crossOrigin = "anonymous";
      v.preload = "auto";
      v.playsInline = true;
      v.src = srcUrl;
      v.onerror = () => {
        const errText = v?.error?.message || `code=${v?.error?.code ?? "unknown"}`;
        logPlayback("DECODE_ERR", `clip=${clipId} src=${srcUrl} err=${errText}`);
        if (isTauriRuntime() && !fallbackAttemptedRef.current.has(filePath)) {
          fallbackAttemptedRef.current.add(filePath);
          setFallbackNotice("Generating compatible H.264 preview fallback...");
          void generatePreviewFallbackUrl(filePath)
            .then((proxyUrl) => {
              setFallbackNotice(null);
              if (proxyUrl) {
                streamUrlMapRef.current.set(filePath, proxyUrl);
                if (v) {
                  v.src = proxyUrl;
                  v.load();
                }
                setDecoderError(null);
                setStreamReadyRev((r) => r + 1);
                logPlayback("FALLBACK_OK", `clip=${clipId} proxy=${proxyUrl}`);
              }
            })
            .catch((fbErr) => {
              setFallbackNotice(null);
              const msg = `Decoder failed for clip ${clipId} (${errText}); fallback failed: ${String(fbErr)}`;
              setDecoderError(msg);
              logPlayback("FALLBACK_ERR", msg);
            });
        } else {
          setDecoderError(`Decoder failed for clip ${clipId} (${errText})`);
        }
      };
      videoPoolRef.current.set(clipId, v);
      logPlayback("INIT_VIDEO", `clip=${clipId} buf=${bufferDims.width}x${bufferDims.height}`);
    } else if (v.src !== srcUrl) {
      v.src = srcUrl;
      v.load();
    }
    return v;
  };

  const getAudioEl = (clipId: string, srcUrl: string): HTMLAudioElement => {
    let a = audioPoolRef.current.get(clipId);
    if (!a) {
      a = document.createElement("audio");
      a.crossOrigin = "anonymous";
      a.preload = "auto";
      a.src = srcUrl;
      a.onerror = () => {
        logPlayback("AUDIO_ERR", `Audio decode error for clip ${clipId}`);
      };
      audioPoolRef.current.set(clipId, a);
    } else if (a.src !== srcUrl) {
      a.src = srcUrl;
      a.load();
    }
    return a;
  };

  const getImageEl = (clipId: string, srcUrl: string): HTMLImageElement => {
    let img = imagePoolRef.current.get(clipId);
    if (!img) {
      img = new Image();
      img.crossOrigin = "anonymous";
      img.src = srcUrl;
      imagePoolRef.current.set(clipId, img);
    } else if (img.src !== srcUrl) {
      img.src = srcUrl;
    }
    return img;
  };

  // Render a single composited frame at `ticks` onto the sized preview <canvas>
  const renderFrameAt = (ticks: number, playing: boolean, seekGen: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const state = useEditorStore.getState();
    const assetMap = new Map(state.mediaAssets.map((a) => [a.id, a]));
    const visualLayers = getActiveVisualLayers(state.clips, state.tracks, ticks);
    const activeAudio = getActiveAudioSources(
      state.clips,
      state.tracks,
      state.mediaAssets,
      ticks
    );
    const activeAudioIds = new Set(activeAudio.map((s) => s.clip.id));
    const activeVideoIds = new Set(
      visualLayers.filter((l) => l.clip.mediaType === "video").map((l) => l.clip.id)
    );

    // Pause inactive audio/video elements immediately so no stale audio leaks
    videoPoolRef.current.forEach((v, id) => {
      if (!activeVideoIds.has(id) || !playing) {
        if (!v.paused) v.pause();
      }
      v.muted = !activeAudioIds.has(id);
    });
    audioPoolRef.current.forEach((a, id) => {
      if (!activeAudioIds.has(id) || !playing) {
        if (!a.paused) a.pause();
      }
    });

    // Only clear the canvas to black when the playhead is on a genuinely empty timeline gap.
    // While clips are active, retain the last valid rendered frame until the new frame finishes decoding
    // so rapid arrow-key frame stepping and scrubbing never flash black.
    if (visualLayers.length === 0) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    const canCompositeAllLayersNow = () => {
      if (visualLayers.length === 0) return true;
      return visualLayers.every((layer) => {
        const asset = assetMap.get(layer.clip.assetId);
        if (!asset) return false;
        if (layer.clip.mediaType === "image") {
          const imgEl = imagePoolRef.current.get(layer.clip.id);
          return Boolean(imgEl && imgEl.complete && imgEl.naturalWidth > 0);
        }
        const vidEl = videoPoolRef.current.get(layer.clip.id);
        return Boolean(
          vidEl &&
            vidEl.readyState >= 2 &&
            !vidEl.seeking &&
            Math.abs(vidEl.currentTime - layer.sourceTimeSeconds) <= (playing ? 0.35 : 0.04)
        );
      });
    };

    const paintAllLayersIfReady = () => {
      if (!canvasRef.current || seekGenRef.current !== seekGen) return;
      const curState = useEditorStore.getState();
      const curLayers = getActiveVisualLayers(curState.clips, curState.tracks, ticks);
      const curAssetMap = new Map(curState.mediaAssets.map((a) => [a.id, a]));
      if (curLayers.length === 0) {
        const c2 = canvasRef.current.getContext("2d");
        if (c2) {
          c2.fillStyle = "#000000";
          c2.fillRect(0, 0, canvas.width, canvas.height);
        }
        return;
      }

      const allReady = curLayers.every((l) => {
        if (!curAssetMap.get(l.clip.assetId)) return false;
        if (l.clip.mediaType === "image") {
          const imgEl = imagePoolRef.current.get(l.clip.id);
          return Boolean(imgEl && imgEl.complete && imgEl.naturalWidth > 0);
        }
        const vidEl = videoPoolRef.current.get(l.clip.id);
        return Boolean(vidEl && vidEl.readyState >= 2 && !vidEl.seeking);
      });
      if (!allReady) return;

      const c2 = canvasRef.current.getContext("2d");
      if (!c2) return;
      c2.fillStyle = "#000000";
      c2.fillRect(0, 0, canvas.width, canvas.height);
      for (const l of curLayers) {
        if (l.clip.mediaType === "image") {
          const imgEl = imagePoolRef.current.get(l.clip.id);
          if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
            drawContainFit(c2, imgEl, imgEl.naturalWidth, imgEl.naturalHeight, canvas.width, canvas.height);
          }
        } else {
          const vidEl = videoPoolRef.current.get(l.clip.id);
          if (vidEl && vidEl.readyState >= 2) {
            drawContainFit(c2, vidEl, vidEl.videoWidth, vidEl.videoHeight, canvas.width, canvas.height);
          }
        }
      }
    };

    // Prepare/seek all active visual layers without wiping the currently displayed frame
    for (const layer of visualLayers) {
      const asset = assetMap.get(layer.clip.assetId);
      if (!asset) continue;
      const srcUrl = getMediaUrl(asset.filePath);
      if (!srcUrl) continue;

      if (layer.clip.mediaType === "image") {
        const img = getImageEl(layer.clip.id, srcUrl);
        if (!img.complete || img.naturalWidth === 0) {
          img.onload = () => {
            paintAllLayersIfReady();
          };
        }
        continue;
      }

      const v = getVideoEl(layer.clip.id, asset.filePath, srcUrl);
      v.muted = !activeAudioIds.has(layer.clip.id);
      v.volume = Math.max(0, Math.min(1, layer.clip.volume ?? 1));

      if (playing) {
        // Active playback: let HTMLVideoElement decode smoothly; only re-seek if drift exceeds 0.25s
        const drift = Math.abs(v.currentTime - layer.sourceTimeSeconds);
        if (v.paused) {
          if (v.readyState >= 2) {
            if (drift > 0.08) {
              try {
                v.currentTime = layer.sourceTimeSeconds;
              } catch {}
            }
            void v.play().catch((err) => {
              logPlayback("VIDEO_PLAY_ERR", String(err));
            });
          } else {
            v.oncanplay = () => {
              v.oncanplay = null;
              if (!useEditorStore.getState().isPlaying) return;
              try {
                v.currentTime = layer.sourceTimeSeconds;
              } catch {}
              void v.play().catch((err) => {
                logPlayback("VIDEO_PLAY_ERR", String(err));
              });
            };
          }
        } else if (drift > 0.25 && v.readyState >= 2) {
          try {
            v.currentTime = layer.sourceTimeSeconds;
          } catch {}
        }
        continue;
      }

      // Paused / Scrubbing / Frame-step: seek accurately and repaint ONLY once the frame lands
      const seekStart = performance.now();
      v.onseeked = () => {
        if (seekGenRef.current !== seekGen) return;
        const latency = Math.round(performance.now() - seekStart);
        const cur = useEditorStore.getState().playbackTelemetry;
        setPlaybackTelemetry({
          actualFps: cur?.actualFps ?? 0,
          droppedFrames: cur?.droppedFrames ?? 0,
          seekLatencyMs: latency,
          bufferWidth: canvas.width,
          bufferHeight: canvas.height,
          activeDecoders: videoPoolRef.current.size,
          hardwareHint: "Local HTTP Range + WebView2 D3D11/QSV",
        });
        paintAllLayersIfReady();
      };

      v.onloadeddata = () => {
        if (seekGenRef.current !== seekGen) return;
        if (Math.abs(v.currentTime - layer.sourceTimeSeconds) > 0.025) {
          try {
            v.currentTime = layer.sourceTimeSeconds;
          } catch {}
        } else {
          paintAllLayersIfReady();
        }
      };

      const drift = Math.abs(v.currentTime - layer.sourceTimeSeconds);
      if (drift > 0.025 && v.readyState >= 1) {
        try {
          v.currentTime = layer.sourceTimeSeconds;
        } catch {}
      }
    }

    // Immediate composite if every active layer is already decoded and ready (zero black flash)
    if (visualLayers.length > 0 && canCompositeAllLayersNow()) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (const layer of visualLayers) {
        if (layer.clip.mediaType === "image") {
          const imgEl = imagePoolRef.current.get(layer.clip.id);
          if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
            drawContainFit(ctx, imgEl, imgEl.naturalWidth, imgEl.naturalHeight, canvas.width, canvas.height);
          }
        } else {
          const vidEl = videoPoolRef.current.get(layer.clip.id);
          if (vidEl && vidEl.readyState >= 2) {
            drawContainFit(ctx, vidEl, vidEl.videoWidth, vidEl.videoHeight, canvas.width, canvas.height);
          }
        }
      }
    }

    // Sync dedicated audio track clips
    for (const src of activeAudio) {
      if (src.clip.mediaType !== "audio") continue;
      const srcUrl = getMediaUrl(src.filePath);
      if (!srcUrl) continue;
      const a = getAudioEl(src.clip.id, srcUrl);
      a.volume = Math.max(0, Math.min(1, src.clip.volume ?? 1));
      const drift = Math.abs(a.currentTime - src.sourceTimeSeconds);
      if (drift > (playing ? 0.25 : 0.04) && a.readyState >= 1) {
        try {
          a.currentTime = src.sourceTimeSeconds;
        } catch {}
      }
      if (playing && a.paused) {
        if (a.readyState >= 2) {
          void a.play().catch((err) => {
            logPlayback("AUDIO_PLAY_ERR", String(err));
          });
        } else {
          a.oncanplay = () => {
            a.oncanplay = null;
            if (!useEditorStore.getState().isPlaying) return;
            try {
              a.currentTime = src.sourceTimeSeconds;
            } catch {}
            void a.play().catch((err) => {
              logPlayback("AUDIO_PLAY_ERR", String(err));
            });
          };
        }
      }
    }
  };

  // Repaint frame on scrubbing, track visibility/mute/solo changes, resolution change, or clip edits
  useEffect(() => {
    if (isPlaying) return;
    seekGenRef.current += 1;
    setDecoderError(null);
    renderFrameAt(playheadTicks, false, seekGenRef.current);
  }, [
    playheadTicks,
    clips,
    tracks,
    mediaAssets,
    previewResolution,
    aspectRatio,
    editingProfile,
    isPlaying,
    streamReadyRev,
  ]);

  // Single authoritative wall-clock playback loop driving canonical rational ticks
  // without floating-point accumulation or frame-snap trap on 60Hz/144Hz displays.
  useEffect(() => {
    if (!isPlaying) {
      videoPoolRef.current.forEach((v) => v.pause());
      audioPoolRef.current.forEach((a) => a.pause());
      return;
    }

    let rafId = 0;
    let originWallMs = performance.now();
    let originTicks = useEditorStore.getState().playheadTicks;
    let lastCommittedTicks = originTicks;
    let lastFrameTs = originWallMs;
    let fpsCounterStart = originWallMs;
    let frameCount = 0;
    let droppedFrames = 0;
    const targetFrameMs = 1000 / Math.max(1, fps);

    const tick = (now: number) => {
      const frameDeltaMs = now - lastFrameTs;
      lastFrameTs = now;
      if (frameDeltaMs > targetFrameMs * 1.8) {
        droppedFrames += 1;
      }
      frameCount += 1;

      const state = useEditorStore.getState();
      // Detect external scrub/jump while playing and re-anchor authoritative clock
      if (Math.abs(state.playheadTicks - lastCommittedTicks) > TICKS_PER_SECOND / 4) {
        originTicks = state.playheadTicks;
        originWallMs = now;
      }

      const endTicks = getContentEndTicks(state.clips);
      const elapsedMs = Math.max(0, now - originWallMs);
      const exactTicks =
        originTicks + Math.round((elapsedMs * TICKS_PER_SECOND) / 1000);
      const reachedEnd = endTicks <= 0 || exactTicks >= endTicks;
      const nextTicks = reachedEnd ? Math.max(0, endTicks) : exactTicks;

      lastCommittedTicks = nextTicks;
      state.setPlayheadTicksLive(nextTicks);
      seekGenRef.current += 1;
      renderFrameAt(nextTicks, !reachedEnd, seekGenRef.current);

      if (now - fpsCounterStart >= 500) {
        const elapsedSec = (now - fpsCounterStart) / 1000;
        setPlaybackTelemetry({
          actualFps: Math.round((frameCount / elapsedSec) * 10) / 10,
          droppedFrames,
          seekLatencyMs: state.playbackTelemetry?.seekLatencyMs ?? 0,
          bufferWidth: bufferDims.width,
          bufferHeight: bufferDims.height,
          activeDecoders: videoPoolRef.current.size,
          hardwareHint: "Local HTTP Range + WebView2 D3D11/QSV",
        });
        fpsCounterStart = now;
        frameCount = 0;
      }

      if (reachedEnd) {
        setIsPlaying(false);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      videoPoolRef.current.forEach((v) => v.pause());
      audioPoolRef.current.forEach((a) => a.pause());
    };
  }, [isPlaying, fps, bufferDims.width, bufferDims.height, setIsPlaying]);

  return (
    <section className="flex-1 min-w-0 min-h-0 bg-[#0b0d10] flex flex-col">
      {/* Preview top toolbar */}
      <div className="h-9 shrink-0 px-3 border-b border-zinc-800/80 bg-[#0f1217] flex items-center justify-between gap-2 text-xs overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-semibold uppercase tracking-wider text-[11px] text-zinc-400">
            Program Monitor
          </span>
          {playbackTelemetry && (
            <span className="hidden xl:inline font-mono text-[10px] text-zinc-500">
              {playbackTelemetry.bufferWidth}×{playbackTelemetry.bufferHeight}
              {isPlaying ? ` • ${playbackTelemetry.actualFps} fps` : ""}
              {playbackTelemetry.droppedFrames > 0
                ? ` • drop ${playbackTelemetry.droppedFrames}`
                : ""}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <select
            aria-label="Preview Resolution"
            value={previewResolution}
            onChange={(e) =>
              setPreviewResolution(e.target.value as PreviewResolution)
            }
            className="bg-zinc-900 border border-zinc-800 rounded px-2 py-0.5 text-[11px] font-mono text-zinc-200 outline-none cursor-pointer"
            title="Preview decoding/compositing resolution"
          >
            <option value="full">Full</option>
            <option value="half">1/2 Res</option>
            <option value="quarter">1/4 Res</option>
          </select>

          <select
            aria-label="Aspect Ratio"
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
            className="bg-zinc-900 border border-zinc-800 rounded px-2 py-0.5 text-[11px] text-zinc-200 outline-none cursor-pointer"
          >
            <option value="16:9">16:9 Landscape</option>
            <option value="9:16">9:16 Vertical</option>
            <option value="1:1">1:1 Square</option>
            <option value="4:5">4:5 Social</option>
          </select>

          <select
            aria-label="Timeline FPS"
            value={fps}
            onChange={(e) => setFps(Number(e.target.value) as FpsTimebase)}
            className="bg-zinc-900 border border-zinc-800 rounded px-2 py-0.5 text-[11px] font-mono text-zinc-200 outline-none cursor-pointer"
          >
            <option value={23.976}>23.976 fps</option>
            <option value={24}>24 fps</option>
            <option value={29.97}>29.97 fps</option>
            <option value={30}>30 fps</option>
            <option value={59.94}>59.94 fps</option>
            <option value={60}>60 fps</option>
          </select>

          <button
            type="button"
            onClick={toggleSafeAreas}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] border transition-colors cursor-pointer ${
              showSafeAreas
                ? "bg-sky-500/15 border-sky-500/40 text-sky-300"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
            title="Toggle action-safe & title-safe guides"
          >
            <Frame className="w-3 h-3" />
            <span className="hidden md:inline">Safe</span>
          </button>
        </div>
      </div>

      {/* Responsive monitor canvas */}
      <div className="flex-1 min-h-0 p-4 flex items-center justify-center overflow-hidden">
        <div
          className={`${ASPECT_CLASSES[aspectRatio]} relative bg-[#000000] border border-zinc-800 rounded-sm shadow-2xl flex items-center justify-center overflow-hidden transition-all`}
        >
          <canvas
            ref={canvasRef}
            width={bufferDims.width}
            height={bufferDims.height}
            className={`w-full h-full object-contain ${
              hasContent ? "block" : "hidden"
            }`}
          />

          {!hasContent && (
            <div className="text-center px-4 space-y-1.5">
              <div className="text-xs font-semibold tracking-[0.2em] text-zinc-400">
                {BRAND.name}
              </div>
              <div className="text-[11px] text-zinc-500">{BRAND.tagline}</div>
              <div className="text-[10px] font-mono text-zinc-600 pt-1">
                {aspectRatio} • {fps} fps • Add media to timeline to preview
              </div>
            </div>
          )}

          {fallbackNotice && (
            <div className="absolute bottom-2 inset-x-2 px-2.5 py-1.5 rounded bg-sky-950/90 border border-sky-700/70 text-[11px] text-sky-200 font-mono">
              {fallbackNotice}
            </div>
          )}

          {decoderError && (
            <div className="absolute bottom-2 inset-x-2 px-2.5 py-1.5 rounded bg-red-950/90 border border-red-700/70 text-[11px] text-red-200 font-mono">
              {decoderError}
            </div>
          )}

          {showSafeAreas && (
            <>
              <div
                aria-label="Action safe overlay"
                className="pointer-events-none absolute inset-[5%] border border-dashed border-sky-400/50"
              />
              <div
                aria-label="Title safe overlay"
                className="pointer-events-none absolute inset-[10%] border border-dashed border-amber-400/40"
              />
            </>
          )}
        </div>
      </div>

      {/* Real playback transport bar */}
      <div className="h-10 shrink-0 px-3 border-t border-zinc-800/80 bg-[#0f1217] flex items-center justify-between gap-2">
        <div className="font-mono text-xs text-sky-300 tracking-wider">
          {formatTimecode(playheadTicks, fps)}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setPlayheadTicks(0);
            }}
            aria-label="Jump to start"
            title="Jump to start (Home)"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => stepPlayheadFrames(-1)}
            aria-label="Previous frame"
            title="Step -1 frame (←)"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={togglePlayback}
            disabled={!hasContent}
            aria-label={isPlaying ? "Pause (Space)" : "Play (Space)"}
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
            className="p-1.5 mx-0.5 rounded-full bg-sky-500 hover:bg-sky-400 text-zinc-950 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={stopPlayback}
            disabled={!hasContent}
            aria-label="Stop"
            title="Stop and return to start"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <Square className="w-3 h-3 fill-current" />
          </button>

          <button
            type="button"
            onClick={() => stepPlayheadFrames(1)}
            aria-label="Next frame"
            title="Step +1 frame (→)"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={jumpToContentEnd}
            disabled={!hasContent}
            aria-label="Jump to content end"
            title="Jump to end of content"
            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="font-mono text-xs text-zinc-500 tracking-wider">
          {formatTimecode(contentEndTicks, fps)}
        </div>
      </div>
    </section>
  );
}
