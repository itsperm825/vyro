# VYRO — Create Without Limits.

**Version:** `v0.1.0` (Stable Core Editing Foundation — Phase 1 Complete)  
**Platform:** Windows 11 x64 (offline-first desktop video editor)  
**Stack:** Tauri 2 • React 19 • TypeScript • Tailwind CSS v4 • Zustand • Rust • FFmpeg / FFprobe

## Core Capabilities (`v0.1.0`)
- **Non-destructive editing** with canonical rational timebase (`35,280,000 ticks/s`), integer/NTSC/VFR handling.
- **Media Import & Local Library**: FFprobe metadata, cached thumbnails & PCM waveforms, search/filter/sort, Brand Assets, local Spaces, honest license checker metadata.
- **Multi-Track Timeline**: dynamic video/audio tracks, drag-and-drop, split (`Ctrl+B`), trim (`Q`/`W` & mouse), ripple delete, clip/track locking, Undo/Redo, multi-timeline tabs, extended multi-hour zoom (`0.05–400 px/s`) + Fit (`Shift+Z`), draggable playhead with edge auto-scrolling & viewport clipping, **Timeline Magnet** (`P`), **Auto Snapping** (`N`), **Linkage** (`~`), **Preview Axis** (`S`), **Follow Playhead**, inline Marker rename (`M`).
- **Playback & Preview**: local HTTP/1.1 Range media server (`206`), automatic Intel QSV / `libx264` preview fallback, frame-retained seeking, monitor zoom/pan/aspect-ratio/fullscreen.
- **Project Lifecycle**: atomic `.vyro.json` saves, revision guard, `.bak` crash recovery, autosave, close-to-Homepage guard.
- **Export Workspace**: two-column UI, Video (`480p–4K`, `H.264/H.265`, `MP4/MOV`, QSV/CPU fallback), independent Audio (`MP3/WAV/AAC/FLAC`), independent GIF (`240p–640p`, palettegen/paletteuse), Cover JPG/PNG export, decimal MB/GB size formatting (no `~`, truncated GB).

## Hardware Target & External Dependencies
- **Target Hardware:** Intel Core i7-13620H, Intel UHD Graphics, 16 GB RAM, SSD, Windows 11 Pro.
- **Required Runtime Tools:** Microsoft Edge WebView2 Runtime (built into Windows 11), `ffmpeg.exe` & `ffprobe.exe` (installed at `D:\VyroDev\tools\ffmpeg\bin`).

## Build & Run (PowerShell)
```powershell
npm.cmd run tauri dev                  # Development
npm.cmd run tauri -- build --no-bundle # Standalone release
```
Release executable: `D:\VyroDev\cache\target\release\vyro.exe`  
Stable `v0.1.0` backup: `D:\VyroDev\releases\v0.1.0\`

## Project Recovery & Documentation
- Autosave writes atomically to `.vyro.json` with a rolling `.bak` recovery snapshot.
- See `docs/PHASE-STATUS.md`, `docs/PHASE-1-FINAL-VALIDATION.md`, `docs/PHASE-2-BASELINE.md`, `docs/PHASE-2-IMPLEMENTATION-PLAN.md`, `docs/MASTER-FEATURE-CHECKLIST.md`, and `CHANGELOG.md`.
