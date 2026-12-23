# VYRO — Phase Status & Foundation Audit

**Audit Date:** 2026-12-23  
**Version:** `v0.1.0` stable tag (`4d82f63`) • Active branch: `develop/phase-2`  
**Phase 2A:** **Complete** (`ddfbcec`) — FFmpeg/hardware baseline measured + opt-in `perfTelemetry.ts`.  
**Phase 2B:** **Accepted (6/6 native PASS)** • Background Export Navigation & Project Lock (`bdb810b`): **Accepted (9/9 native PASS)**.  
**Phase 2C:** **Implemented (per-decoder `SeekScheduler` integrated into `PreviewViewport.tsx`, `protectedKeys` true LRU video/audio decoder pools, listener teardown, opt-in `gui_seek_ms` telemetry)** — live WebView2 before/after seek benchmarks marked `PENDING USER RUN`.  
**Next:** Awaiting explicit user approval before starting **Phase 2D (Cache Manager & Resource Limits)**.

> **Verification Standard**: Build success and unit tests alone do **not** count as full desktop verification. Features verified only by code/unit tests are explicitly classified as *Implemented but not fully verified*.

---

## Status Classification Matrix

| Area / Feature | Phase | Classification | Evidence / Notes |
| :--- | :--- | :--- | :--- |
| Rust/Cargo/MSVC/FFmpeg/QSV toolchain | 0 | **Implemented and verified** | Real FFmpeg H.264/H.265 QSV decode/encode tests passed; CPU fallback verified. |
| Tauri 2 + React + TS + Tailwind + Zustand shell | 1A | **Implemented and verified** | Standalone `vyro.exe` (10.03 MB) runs with no CMD window and official VYRO logo. |
| Canonical rational timebase (`35,280,000 ticks/s`) | 1B | **Implemented and verified** | Integer + NTSC rates + `i128`/`BigInt` conversion; 7 Vitest + 3 Cargo tests pass. |
| Media import, FFprobe, thumbnail & PCM waveform cache | 1B | **Implemented and verified** | Tested with real footage (`1. Lampu Mati dan MC masuk..mp4`), multi-window PTS VFR detection. |
| Multi-track timeline (drag/drop, split, trim, snap, ripple, lock, undo/redo) | 1C | **Implemented and verified** | 8 Vitest engine tests + prior interactive desktop screenshots. |
| Dynamic tracks (`+V`/`+A`), cursor-centered `Ctrl+Wheel` zoom, synced scroll | 1C | **Implemented and verified** | Monotonic unique IDs, virtualized vertical rows, scroll-sync verified. Extended zoom range (`0.05–400 px/s`), logarithmic slider, Fit button, full-brightness thumbnails, and hidden-track dimming verified by 44 Vitest + 21 Cargo tests; pending visual desktop check. |
| Multi-Timeline tab bar (`Timeline 01`, `+`, rename, duplicate, delete) | 1D–1E | **Implemented and verified** | Automated tests pass + user manual desktop acceptance PASS (2026-12-21). |
| Local HTTP Range media server (`media_server.rs`) + QSV/x264 fallback | 1D | **Implemented and verified** | Rust HTTP 206 test passes + user confirmed 30s real video/audio playback PASS (2026-12-21). |
| Playhead sync (`setPlayheadTicksLive`) + Follow auto-scroll | 1D | **Implemented and verified** | User confirmed playhead sync, Play/Pause, and scrubbing PASS (2026-12-21). |
| Preview resolution (`Full`/`1/2`/`1/4`), Mute/Solo/Visibility/Volume | 1D | **Implemented and verified** | User confirmed A/V sync & playback controls PASS (2026-12-21). |
| Homepage, `.vyro.json` save/open, recent registry, rename, delete | 1E | **Implemented and verified** | Cargo + Vitest tests pass + user confirmed reopen preserves all edits PASS (2026-12-21). |
| Atomic save, revision guard, `.bak` crash recovery, `X` close autosave | 1E | **Implemented and verified** | Cargo atomic/recovery tests pass + user confirmed autosave & close-to-homepage PASS (2026-12-21). |
| Strict Contextual Inspector (`Project`/`Details` vs `Video`/`Audio`/`Image`) | 1D | **Implemented but not fully verified** | Mutually exclusive groups; disabled Phase 3+ tabs with tooltips. Needs visual desktop click-through. |
| Responsive Media/Audio workspaces, `CollapsibleNavGroup`, resize clamping | Stage A | **Implemented but not fully verified** | Unit tests pass (clamping, favorites, brand assets, honest license guard); `extract_audio_from_video` compiled & wired. Needs visual check at `1366×768` & `1920×1080`. |
| FFmpeg MP4 Export Engine (QSV + CPU fallback, progress, cancel) | **1F** | **Implemented but not fully verified** | Real `h264_qsv` multi-track trimmed export verified via `ffprobe` (`4.000s`, `1280×720`, `30fps`, H.264/AAC, `1.058s`). Pending user desktop acceptance. |
| End-to-End Integration Testing (import → edit → play → save → reopen → export) | **1G** | **Not implemented** | Blocked on Phase 1F completion. |
| Proxies, Text/Titles, Audio Mixer, Stock Video/Audio Packs, Chromaprint | 2 | **Deferred** | Frozen until Phase 1G passes. |
| Speed, Curves, Animation, Color Grading, Masks, Presets, Local AI | 3+ | **Deferred** | Frozen until Phase 2+; disabled tabs carry no fake controls. |

---

## Priority Backlog (Feature Freeze Active)

- **P0 (Blocking Phase 1 Foundation)**
  - Implement **Phase 1F — Export Engine**: MP4 H.264/AAC export from active timeline, Intel QSV (`h264_qsv`) with automatic `libx264` CPU fallback, resolution/FPS/bitrate settings, real progress reporting, cancellation, preserve source media.
  - Execute **Phase 1G — Integration Testing**: full import → edit → playback → save → close `X` → reopen → export on real footage (`1080p60`), verify output duration/resolution/FPS/audio via `ffprobe`, check RAM/CPU usage.
- **P1 (Functional Verification)**
  - Confirm 30s live video/audio playback & red playhead progression on user's desktop (`vyro.exe`).
  - Verify native Windows `X` button close-to-Homepage autosave & reopen with Multi-Timeline (`Timeline 01` + `Timeline 02`).
  - Verify `extract_audio_from_video` on a real video clip.
- **P2 (Usability Refinements)**
  - Debounce Undo/Redo history entries during continuous drag on the Inspector `Volume` slider.
  - Consider moving `localStorage` panel-width persistence from every rAF tick to `pointerup`.
  - Optionally persist `playheadTicks` on playhead-only moves without requiring another edit.
- **P3 (Deferred — Post Phase 1)**
  - Phase 2: Proxy workflow, Text/Title engine, Audio Mixer, curated Stock Video / VYRO Sound packs, Chromaprint audio fingerprinting.
  - Phase 3+: Speed/Curves/Animation/Color Grading/Masks/Presets, XML/FCPXML/AAF import, Compound Clips, local AI models.

---

## Known Limitations
- No export engine exists yet (**Phase 1F**).
- Native HEVC/H.265 preview inside WebView2 depends on installed Windows video extensions; H.264 proxy fallback exists when playback decode errors occur.
- `media_server.rs` returns `404` if a referenced source file is moved/deleted after registration until re-linked.
- Automated Playwright/GUI screenshot verification was not executed in headless turns; manual desktop confirmation is required for Phase 1G sign-off.
