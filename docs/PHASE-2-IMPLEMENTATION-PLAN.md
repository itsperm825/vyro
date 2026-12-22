# VYRO — Phase 2 Implementation Plan (Performance, Proxies & Cache)

**Status:** Planning only — **do NOT begin implementation until explicitly approved by the user.**  
**Baseline:** `v0.1.0` (Phase 1 Closed)  
**Target Hardware:** Intel Core i7-13620H • Intel UHD Graphics • 16 GB RAM • SSD • Windows 11 Pro

---

## Objectives
Deliver smooth, predictable playback, seeking, and timeline responsiveness on long-duration 1080p60/4K timelines within 16 GB RAM and integrated Intel UHD Graphics — without adding Phase 3 creative/AI bloat.

## Milestone Sequence

### 2A — Profiling & Reproducible Benchmarks
- Add lightweight dev-only benchmark harness capturing cold startup, seek latency (p50/p95), playback FPS, dropped frames, total WebView2 + FFmpeg working set RAM, and CPU/GPU utilization.
- Establish repeatable test timelines: `10m 1080p30`, `10m 1080p60`, `2m 4K30`, and `30+ clip multi-track`.
- *Unmeasured metrics stay marked `PENDING BENCHMARK` until actually recorded.*

### 2B — Proxy Media Pipeline
- Optional automatic/manual proxy generation (`720p` or `540p` H.264 intra/short-GOP via `h264_qsv` with `libx264` fallback) stored under `D:\VyroDev\cache\proxies\`.
- Seamless playback switch between **Original** and **Proxy** while guaranteeing **Export always reads original full-resolution media**.
- Background job queue capped to protect RAM/CPU on i7-13620H + 16 GB RAM.

### 2C — Decoder Scheduling & Seek Optimization
- Pool & cap active `<video>` decoders (`Low RAM Mode` default cap), pre-warm next clip across cut boundaries, and cancel superseded seeks deterministically.
- Evaluate `requestVideoFrameCallback` + canvas reuse to eliminate redundant copies.

### 2D — Frame, Thumbnail & Waveform Caching
- Add disk/memory LRU limits, eviction policies, integrity checks, and a Settings **Cache Manager** (view usage, clear unused proxies/thumbnails/waveforms safely without touching original media or projects).

### 2E — Timeline & Bundle Optimization
- Frontend code-splitting (`manualChunks` / lazy-load `ExportModal`, `AudioWorkspace`, diagnostics) to clear Vite's `> 500 kB` chunk warning.
- Tune timeline thumbnail strip virtualization & waveform downsampling for multi-hour zoom levels.

### 2F — 1080p / 4K / 8K Feasibility & Export Performance
- Benchmark concurrent decode + QSV export, document realistic real-time thresholds for 1080p, 4K, and 8K (no unverified claims).
- Measure export throughput and regression-test all 12 FFmpeg/FFprobe scenarios.

### 2G — Regression Checkpoint & Phase 2 Acceptance
- Re-run Vitest, Cargo, FFprobe matrix, and native desktop 14-point timeline + export acceptance suite before starting **Phase 3** (Video/Speed/Animation/Adjust/Advanced Inspector/Text/AI).

## Measurable Acceptance Criteria
- Seek latency p95 measured & improved over Phase 1 baseline *(value pending 2A benchmark)*.
- Total app + WebView2 RAM stays bounded during repeated timeline switching & 30m editing session (no unbounded leak).
- Main frontend bundle `< 500 kB` per chunk (zero Vite size warning).
- Zero regressions across Phase 1 `v0.1.0` automated & manual acceptance gates.
