<p align="center">
  <img src="src/assets/vyro-logo-mark.png" alt="VYRO Logo" width="96" />
</p>

<h1 align="center">VYRO</h1>
<p align="center"><strong>Create Without Limits.</strong></p>
<p align="center">
  Offline-first Windows 11 desktop video editor built with Tauri 2, React 19, TypeScript, Tailwind CSS v4, Zustand, Rust, and FFmpeg / FFprobe.
</p>

<p align="center">
  <strong>Stable Release:</strong> <code>v0.1.0</code> (Phase 1 Complete) &bull;
  <strong>Active Branch:</strong> <code>develop/phase-2</code> (Phase 2A&ndash;2C)
</p>

---

## Screenshots (Native Windows 11 Desktop)

### Homepage & Project Launcher
![VYRO Homepage](docs/screenshots/01-homepage.png)

### Media Import & Contextual Workspace
![VYRO Media Import](docs/screenshots/03-media-imported.png)

### Multi-Track Timeline, Frame-Exact Split & Inspector
![VYRO Timeline Split and Preview](docs/screenshots/06-split.png)

### Export Workspace (H.264 / Intel QSV Completed)
![VYRO Export Complete](docs/screenshots/07-export-complete.png)

---

## Core Capabilities

### Phase 1 Foundation (`v0.1.0`)
- **Non-destructive editing** with canonical rational timebase (`35,280,000 ticks/s`), integer/NTSC/VFR handling.
- **Media Import & Local Library**: FFprobe metadata, cached thumbnails & PCM waveforms, search/filter/sort, Brand Assets, local Spaces, honest license metadata.
- **Multi-Track Timeline**: dynamic video/audio tracks, drag-and-drop, split (`Ctrl+B`), trim (`Q`/`W` & mouse), ripple delete, clip/track locking, Undo/Redo, multi-timeline tabs, extended multi-hour zoom (`0.05–400 px/s`) + Fit (`Shift+Z`), draggable playhead with edge auto-scrolling & viewport clipping, **Timeline Magnet** (`P`), **Auto Snapping** (`N`), **Linkage** (`~`), **Preview Axis** (`S`), **Follow Playhead**, inline Marker rename (`M`).
- **Playback & Preview**: local HTTP/1.1 Range media server (`206`), automatic Intel QSV / `libx264` preview fallback, frame-retained seeking, monitor zoom/pan/aspect-ratio/fullscreen.
- **Project Lifecycle**: atomic `.vyro.json` saves, revision guard, `.bak` crash recovery, autosave, close-to-Homepage guard.
- **Export Workspace**: two-column UI, Video (`480p–4K`, `H.264/H.265`, `MP4/MOV`, QSV/CPU fallback), independent Audio (`MP3/WAV/AAC/FLAC`), independent GIF (`240p–640p`, palettegen/paletteuse), Cover JPG/PNG export, decimal MB/GB size formatting.

### Phase 2 Progress (`develop/phase-2`)
- **Phase 2A — Performance Baseline**: Hardware & FFmpeg benchmark suite + zero-overhead opt-in `perfTelemetry.ts`.
- **Phase 2B — Offline Proxy Media Pipeline**: Short-GOP H.264 proxies (`360p–1080p`), Intel QSV / `libx264` fallback, real FFmpeg progress queue, persistent settings, auto-generate on import, `Auto | Proxy | Original` toggle (**6/6 native acceptance PASS**).
- **Background Export Navigation & Project Lock**: App-level persistent `exportJob`, safe `Back to Home` during export, Homepage circular progress ring, temporary project editing lock (**9/9 native acceptance PASS**).
- **Phase 2C — Decoder Pooling & Seeking Optimization**: Per-decoder `SeekScheduler` integrated in `PreviewViewport.tsx`, `protectedKeys` true LRU video/audio decoder pools, listener teardown, opt-in `gui_seek_ms` telemetry (live WebView2 before/after metrics pending user run).

## Hardware Target & External Dependencies
- **Target Hardware:** Intel Core i7-13620H, Intel UHD Graphics, 16 GB RAM, SSD, Windows 11 Pro.
- **Required Runtime Tools:** Microsoft Edge WebView2 Runtime (built into Windows 11), `ffmpeg.exe` & `ffprobe.exe` (installed at `D:\VyroDev\tools\ffmpeg\bin`).

## Build & Run (PowerShell)
```powershell
npm.cmd test                           # Frontend unit tests (Vitest)
npm.cmd run build                      # TypeScript check + Vite production build
cargo test --manifest-path src-tauri/Cargo.toml  # Rust backend tests
npm.cmd run tauri dev                  # Development
npm.cmd run tauri -- build --no-bundle # Standalone release
```
Release executable: `D:\VyroDev\cache\target\release\vyro.exe`  
Stable `v0.1.0` backup: `D:\VyroDev\releases\v0.1.0\`

## Documentation Index

| Document | Description |
| :--- | :--- |
| [CHANGELOG.md](CHANGELOG.md) | Release and milestone history |
| [docs/PHASE-STATUS.md](docs/PHASE-STATUS.md) | Current phase status & verification matrix |
| [docs/DEVELOPMENT-LOG.md](docs/DEVELOPMENT-LOG.md) | Chronological development & checkpoint log |
| [docs/DEVELOPMENT-POLICY.md](docs/DEVELOPMENT-POLICY.md) | Permanent functional implementation & verification policy |
| [docs/MASTER-FEATURE-CHECKLIST.md](docs/MASTER-FEATURE-CHECKLIST.md) | Master feature roadmap & status |
| [docs/PHASE-1-FINAL-VALIDATION.md](docs/PHASE-1-FINAL-VALIDATION.md) | Phase 1 final validation & acceptance results |
| [docs/PHASE-1A-ARCHITECTURE.md](docs/PHASE-1A-ARCHITECTURE.md) | Core architecture overview |
| [docs/PHASE-1E-PERSISTENCE-SPEC.md](docs/PHASE-1E-PERSISTENCE-SPEC.md) | Atomic save, autosave & crash recovery spec |
| [docs/PHASE-2-BASELINE.md](docs/PHASE-2-BASELINE.md) | Phase 2 entry baseline |
| [docs/PHASE-2-IMPLEMENTATION-PLAN.md](docs/PHASE-2-IMPLEMENTATION-PLAN.md) | Phase 2 milestone plan |
| [docs/PHASE-2A-BENCHMARK-REPORT.md](docs/PHASE-2A-BENCHMARK-REPORT.md) | Hardware & FFmpeg benchmark baseline |
| [docs/PERFORMANCE-MEASUREMENT-METHODOLOGY.md](docs/PERFORMANCE-MEASUREMENT-METHODOLOGY.md) | Benchmarking methodology |
| [docs/PHASE-2B-PROXY-ARCHITECTURE.md](docs/PHASE-2B-PROXY-ARCHITECTURE.md) | Offline proxy media pipeline architecture |
| [docs/PHASE-2B-VALIDATION.md](docs/PHASE-2B-VALIDATION.md) | Proxy compatibility & validation results |
| [docs/PHASE-2C-DECODER-ARCHITECTURE.md](docs/PHASE-2C-DECODER-ARCHITECTURE.md) | Decoder pooling & `SeekScheduler` architecture |
| [docs/PHASE-2C-PERFORMANCE-REPORT.md](docs/PHASE-2C-PERFORMANCE-REPORT.md) | Phase 2C verification & pending GUI benchmarks |
