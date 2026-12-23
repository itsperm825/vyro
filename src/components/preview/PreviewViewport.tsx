import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BRAND } from "../../config/brand";
import { resolveAspectRatioValue } from "../../lib/aspectRatio";
import {
  getActiveAudioSources,
  getActiveVisualLayers,
  getContentEndTicks,
  getPreviewBufferDimensions,
  resolvePlaybackMediaPath,
} from "../../lib/playbackEngine";
import {
  isPerfTelemetryEnabled,
  recordPerfSample,
} from "../../lib/perfTelemetry";
import {
  lruEvictOldest,
  lruTouch,
  SeekScheduler,
} from "../../lib/seekScheduler";
import {
  generatePreviewFallbackUrl,
  isTauriRuntime,
  resolveAssetUrl,
  resolveMediaStreamUrl,
} from "../../lib/tauri";
import { formatTimecode, TICKS_PER_SECOND } from "../../lib/timebase";
import { useEditorStore } from "../../store/useEditorStore";
import {
  AspectRatioPopover,
  QualityPopover,
  ZoomPopover,
} from "./MonitorPopovers";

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
  const customAspectRatio = useEditorStore((s) => s.customAspectRatio);
  const fps = useEditorStore((s) => s.fps);
  const editingProfile = useEditorStore((s) => s.editingProfile);
  const lowMemoryMode = useEditorStore((s) => s.lowMemoryMode);
  const previewResolution = useEditorStore((s) => s.previewResolution);
  const playheadTicks = useEditorStore((s) => s.playheadTicks);
  const hoverPreviewTicks = useEditorStore((s) => s.hoverPreviewTicks);
  const previewAxisEnabled = useEditorStore((s) => s.previewAxisEnabled);
  const setPlayheadTicks = useEditorStore((s) => s.setPlayheadTicks);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const togglePlayback = useEditorStore((s) => s.togglePlayback);
  const showSafeAreas = useEditorStore((s) => s.showSafeAreas);
  const clips = useEditorStore((s) => s.clips);
  const tracks = useEditorStore((s) => s.tracks);
  const mediaAssets = useEditorStore((s) => s.mediaAssets);
  const timelines = useEditorStore((s) => s.timelines);
  const activeTimelineId = useEditorStore((s) => s.activeTimelineId);
  const playbackTelemetry = useEditorStore((s) => s.playbackTelemetry);
  const setPlaybackTelemetry = useEditorStore((s) => s.setPlaybackTelemetry);
  const playbackSourceMode = useEditorStore((s) => s.playbackSourceMode);
  const setPlaybackSourceMode = useEditorStore((s) => s.setPlaybackSourceMode);
  const setActiveModal = useEditorStore((s) => s.setActiveModal);

  const activeTimelineName =
    timelines.find((t) => t.id === activeTimelineId)?.name ?? "Timeline 01";

  const monitorRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [viewerZoomPct, setViewerZoomPct] = useState<number | "fit">("fit");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fsControlsVisible, setFsControlsVisible] = useState(true);
  const fsHideTimerRef = useRef<number | null>(null);

  const numericZoom = viewerZoomPct === "fit" ? 1 : viewerZoomPct / 100;
  const numericAspect = resolveAspectRatioValue(aspectRatio, customAspectRatio);

  const bumpFsControls = () => {
    setFsControlsVisible(true);
    if (fsHideTimerRef.current) window.clearTimeout(fsHideTimerRef.current);
    fsHideTimerRef.current = window.setTimeout(() => {
      setFsControlsVisible(false);
    }, 2500);
  };

  const enterFullscreen = async () => {
    setIsFullscreen(true);
    bumpFsControls();
    if (isTauriRuntime()) {
      await getCurrentWindow().setFullscreen(true).catch(() => {});
    } else {
      await monitorRef.current?.requestFullscreen?.().catch(() => {});
    }
  };

  const exitFullscreen = async () => {
    setIsFullscreen(false);
    setFsControlsVisible(true);
    if (fsHideTimerRef.current) window.clearTimeout(fsHideTimerRef.current);
    if (isTauriRuntime()) {
      await getCurrentWindow().setFullscreen(false).catch(() => {});
    } else if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      bumpFsControls();
      if (e.key === "Escape") {
        e.preventDefault();
        void exitFullscreen();
      }
    };
    const onMove = () => bumpFsControls();
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousemove", onMove);
      if (fsHideTimerRef.current) window.clearTimeout(fsHideTimerRef.current);
    };
  }, [isFullscreen]);

  const toggleFullscreen = () => {
    if (isFullscreen) void exitFullscreen();
    else void enterFullscreen();
  };

  // Cursor-centered Ctrl+Wheel viewer zoom (CSS transform only — never resets decoders)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      setViewerZoomPct((prev) => {
        const cur = prev === "fit" ? 100 : prev;
        const next = Math.max(
          25,
          Math.min(400, Math.round(cur * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
        );
        return next;
      });
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, []);

  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (viewerZoomPct === "fit" && e.button !== 1) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...pan };
    const onMove = (ev: PointerEvent) => {
      setPan({ x: origin.x + (ev.clientX - startX), y: origin.y + (ev.clientY - startY) });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "grabbing";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const videoPoolRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioPoolRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const imagePoolRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const seekSchedulersRef = useRef<Map<string, SeekScheduler>>(new Map());
  const activeVisualIdsRef = useRef<Set<string>>(new Set());
  const activeAudioIdsRef = useRef<Set<string>>(new Set());
  const latestRenderTicksRef = useRef<number>(0);

  const getSeekScheduler = (clipId: string): SeekScheduler => {
    let s = seekSchedulersRef.current.get(clipId);
    if (!s) {
      s = new SeekScheduler();
      seekSchedulersRef.current.set(clipId, s);
    }
    return s;
  };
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
    const missing: string[] = [];
    for (const a of mediaAssets) {
      if (a.filePath && !streamUrlMapRef.current.has(a.filePath)) {
        missing.push(a.filePath);
      }
      if (
        a.proxyStatus === "ready" &&
        a.proxyPath &&
        !streamUrlMapRef.current.has(a.proxyPath)
      ) {
        missing.push(a.proxyPath);
      }
    }
    if (missing.length === 0) return;

    void Promise.all(
      missing.map(async (targetPath) => {
        try {
          const url = await resolveMediaStreamUrl(targetPath);
          if (url && !cancelled) {
            streamUrlMapRef.current.set(targetPath, url);
          }
        } catch (err) {
          logPlayback("STREAM_REG_ERR", `${targetPath}: ${String(err)}`);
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
    const asset = mediaAssets.find((a) => a.filePath === filePath);
    const effectivePath = asset
      ? resolvePlaybackMediaPath(asset, playbackSourceMode).path
      : filePath;
    return streamUrlMapRef.current.get(effectivePath) ?? resolveAssetUrl(effectivePath);
  };

  const contentEndTicks = getContentEndTicks(clips);
  const bufferDims = getPreviewBufferDimensions(
    aspectRatio,
    editingProfile,
    previewResolution,
    customAspectRatio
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
      seekSchedulersRef.current.forEach((s) => s.cancel());
      seekSchedulersRef.current.clear();
    };
  }, []);

  // Ensure media pool stays bounded in Low Memory Mode
  useEffect(() => {
    const activeIds = new Set(clips.map((c) => c.id));
    videoPoolRef.current.forEach((v, id) => {
      if (!activeIds.has(id)) {
        v.onerror = null;
        v.onseeked = null;
        v.onloadeddata = null;
        v.pause();
        v.removeAttribute("src");
        v.load();
        videoPoolRef.current.delete(id);
        seekSchedulersRef.current.get(id)?.cancel();
        seekSchedulersRef.current.delete(id);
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
      // True LRU cap protecting currently active visual layers from eviction
      const maxVideos = lowMemoryMode ? 6 : 14;
      lruEvictOldest(
        videoPoolRef.current,
        maxVideos,
        (evictedId, old) => {
          old.onerror = null;
          old.onseeked = null;
          old.onloadeddata = null;
          old.pause();
          old.removeAttribute("src");
          old.load();
          seekSchedulersRef.current.get(evictedId)?.cancel();
          seekSchedulersRef.current.delete(evictedId);
        },
        activeVisualIdsRef.current
      );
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
      // Proxy/Original switch invalidates any in-flight seek safely
      seekSchedulersRef.current.get(clipId)?.cancel();
      v.src = srcUrl;
      v.load();
    }
    // Promote accessed video decoder to MRU position
    lruTouch(videoPoolRef.current, clipId, v);
    return v;
  };

  const getAudioEl = (clipId: string, srcUrl: string): HTMLAudioElement => {
    let a = audioPoolRef.current.get(clipId);
    if (!a) {
      // Bounded LRU audio pool protecting currently active audio layers
      const maxAudios = lowMemoryMode ? 4 : 8;
      lruEvictOldest(
        audioPoolRef.current,
        maxAudios,
        (_id, old) => {
          old.onerror = null;
          old.pause();
          old.removeAttribute("src");
          old.load();
        },
        activeAudioIdsRef.current
      );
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
    lruTouch(audioPoolRef.current, clipId, a);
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
    activeVisualIdsRef.current = new Set(visualLayers.map((l) => l.clip.id));
    activeAudioIdsRef.current = activeAudioIds;
    latestRenderTicksRef.current = ticks;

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

    const paintAllLayersIfReady = (requireSeekGen = true) => {
      if (!canvasRef.current) return;
      if (requireSeekGen && seekGenRef.current !== seekGen) return;
      const curState = useEditorStore.getState();
      const curTicks = requireSeekGen ? ticks : latestRenderTicksRef.current;
      const curLayers = getActiveVisualLayers(curState.clips, curState.tracks, curTicks);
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

      // Paused / Scrubbing / Frame-step: route through authoritative per-decoder SeekScheduler
      const sched = getSeekScheduler(layer.clip.id);
      const targetTicks = Math.max(0, Math.round(layer.sourceTimeSeconds * TICKS_PER_SECOND));
      const seekStart = performance.now();

      const dispatchSeek = (ticks: number, gen: number) => {
        const sec = ticks / TICKS_PER_SECOND;
        v.dataset.seekGen = String(gen);
        v.onseeked = () => {
          const outcome = sched.complete(gen);
          if (outcome.stale) return;
          if (outcome.nextTarget !== null && outcome.nextGeneration !== null) {
            dispatchSeek(outcome.nextTarget, outcome.nextGeneration);
            return;
          }
          const latency = Math.round(performance.now() - seekStart);
          if (isPerfTelemetryEnabled()) {
            recordPerfSample("gui_seek_ms", latency);
          }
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
          paintAllLayersIfReady(false);
        };
        try {
          v.currentTime = sec;
        } catch {
          sched.cancel();
        }
      };

      v.onloadeddata = () => {
        if (seekGenRef.current !== seekGen) return;
        if (Math.abs(v.currentTime - layer.sourceTimeSeconds) > 0.025) {
          const req = sched.request(targetTicks);
          if (req.dispatch) {
            dispatchSeek(req.targetTicks, req.generation);
          }
        } else {
          paintAllLayersIfReady();
        }
      };

      const drift = Math.abs(v.currentTime - layer.sourceTimeSeconds);
      if (drift > 0.025 && v.readyState >= 1) {
        const req = sched.request(targetTicks);
        if (req.dispatch) {
          dispatchSeek(req.targetTicks, req.generation);
        }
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
    const displayTicks =
      !isPlaying && previewAxisEnabled && hoverPreviewTicks !== null
        ? hoverPreviewTicks
        : playheadTicks;
    renderFrameAt(displayTicks, false, seekGenRef.current);
  }, [
    playheadTicks,
    hoverPreviewTicks,
    previewAxisEnabled,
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
    <section
      ref={monitorRef}
      className={
        isFullscreen
          ? `fixed inset-0 z-[100] bg-black flex flex-col ${!fsControlsVisible ? "cursor-none" : ""}`
          : "flex-1 min-w-0 min-h-0 bg-[#0b0d10] flex flex-col"
      }
    >
      {/* Compact Monitor Header: Active Timeline Name (hidden in true fullscreen) */}
      {!isFullscreen && (
        <div className="h-8 shrink-0 px-3 border-b border-zinc-800/80 bg-[#0f1217] flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[11px] text-zinc-300 truncate">
            {activeTimelineName}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const order = ["auto", "proxy", "original"] as const;
                const next = order[(order.indexOf(playbackSourceMode) + 1) % order.length];
                setPlaybackSourceMode(next);
              }}
              title={`Playback source: ${playbackSourceMode.toUpperCase()} (click to cycle Auto / Proxy / Original; Export always uses Original)`}
              className={`px-1.5 py-0.5 rounded border text-[9px] font-mono uppercase cursor-pointer ${
                playbackSourceMode === "proxy"
                  ? "bg-[#103447] border-[#28B8DD]/60 text-[#28B8DD]"
                  : playbackSourceMode === "original"
                  ? "bg-zinc-900 border-zinc-700 text-zinc-200"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {playbackSourceMode}
            </button>
            <button
              type="button"
              onClick={() => setActiveModal("proxy")}
              title="Open Proxy Media Settings"
              aria-label="Proxy Media Settings"
              className="px-1.5 py-0.5 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-[9px] text-zinc-400 hover:text-[#28B8DD] cursor-pointer"
            >
              ⚙
            </button>
            <span className="font-mono text-[10px] text-zinc-500">
              {bufferDims.width}×{bufferDims.height}
              {isPlaying && playbackTelemetry
                ? ` • ${playbackTelemetry.actualFps} fps`
                : ""}
              {playbackTelemetry && playbackTelemetry.droppedFrames > 0
                ? ` • drop ${playbackTelemetry.droppedFrames}`
                : ""}
            </span>
          </div>
        </div>
      )}

      {/* Responsive monitor canvas stage (supports viewer-only Zoom & Pan) */}
      <div
        ref={stageRef}
        onPointerDown={startPan}
        onDoubleClick={() => {
          setViewerZoomPct("fit");
          setPan({ x: 0, y: 0 });
        }}
        className={`flex-1 min-h-0 ${isFullscreen ? "p-0" : "p-3"} flex items-center justify-center overflow-hidden relative ${
          !isFullscreen && viewerZoomPct !== "fit" ? "cursor-grab" : ""
        }`}
      >
        <div
          style={{
            aspectRatio: `${numericAspect}`,
            transform: isFullscreen
              ? "none"
              : `translate(${pan.x}px, ${pan.y}px) scale(${numericZoom})`,
            transformOrigin: "center center",
          }}
          className={`relative bg-[#000000] max-w-full max-h-full w-auto h-full flex items-center justify-center overflow-hidden ${
            isFullscreen ? "" : "border border-zinc-800 rounded-sm shadow-2xl"
          }`}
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
            <div className="text-center px-6 py-8 space-y-1.5">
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

          {showSafeAreas && !isFullscreen && (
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

        {/* Minimal Floating Playback Controller in True Fullscreen */}
        {isFullscreen && fsControlsVisible && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[min(92vw,680px)] px-4 py-2.5 rounded-xl bg-black/80 border border-zinc-700/70 backdrop-blur-md flex items-center gap-3 shadow-2xl">
            <button
              type="button"
              onClick={togglePlayback}
              disabled={!hasContent}
              aria-label={isPlaying ? "Pause" : "Play"}
              className="p-2 rounded-full bg-sky-500 hover:bg-sky-400 text-zinc-950 cursor-pointer shrink-0"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <span className="font-mono text-xs text-sky-300 shrink-0">
              {formatTimecode(playheadTicks, fps)}
            </span>
            <input
              type="range"
              aria-label="Fullscreen seek"
              min={0}
              max={Math.max(1, contentEndTicks)}
              value={Math.min(playheadTicks, Math.max(1, contentEndTicks))}
              onChange={(e) => setPlayheadTicks(Number(e.target.value))}
              className="flex-1 accent-sky-500 cursor-pointer"
            />
            <span className="font-mono text-xs text-zinc-400 shrink-0">
              {formatTimecode(contentEndTicks, fps)}
            </span>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Exit Fullscreen"
              title="Exit Fullscreen (Esc)"
              className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer shrink-0"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Simplified Bottom Transport & Viewer Popover Bar (hidden in true fullscreen) */}
      {!isFullscreen && (
        <div className="h-10 shrink-0 px-3 border-t border-zinc-800/80 bg-[#0f1217] flex items-center justify-between gap-2">
          <div className="font-mono text-[11px] shrink-0 whitespace-nowrap">
            <span className="text-sky-300">
              {formatTimecode(playheadTicks, fps)}
            </span>
            <span className="text-zinc-600 mx-1">/</span>
            <span className="text-zinc-500">
              {formatTimecode(contentEndTicks, fps)}
            </span>
          </div>

          <div className="flex items-center justify-center shrink-0">
            <button
              type="button"
              onClick={togglePlayback}
              disabled={!hasContent}
              aria-label={isPlaying ? "Pause (Space)" : "Play (Space)"}
              title={isPlaying ? "Pause (Space)" : "Play (Space)"}
              className="p-1.5 rounded-full bg-sky-500 hover:bg-sky-400 text-zinc-950 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <QualityPopover />
            <ZoomPopover
              zoomPct={viewerZoomPct}
              onZoomChange={(pct) => setViewerZoomPct(pct)}
              onFit={() => {
                setViewerZoomPct("fit");
                setPan({ x: 0, y: 0 });
              }}
            />
            <AspectRatioPopover />
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Fullscreen Preview"
              title="True Fullscreen Video Playback"
              className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-zinc-100 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
