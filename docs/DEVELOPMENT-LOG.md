# VYRO — Development Log

Chronological record of verified milestones and recoverable checkpoints.

## 2026-12-23 — Phase 2C Final SeekScheduler Integration (`develop/phase-2`)
- Wired per-decoder `SeekScheduler` (`seekSchedulersRef`) directly into `PreviewViewport.tsx`'s paused/scrubbing/frame-step seek path: coalesces intermediate seeks, immediately dispatches `nextTarget`, paints against `latestRenderTicksRef` on chained completions (fixing a stale-closure drop when rapid seeks coalesce), and cancels on source switch/eviction/unmount/exception.
- Added `protectedKeys` guard to `lruEvictOldest` (`src/lib/seekScheduler.ts`) wired to `activeVisualIdsRef` and `activeAudioIdsRef` so active layers are never evicted during multi-layer compositions.
- Added unit test for protected LRU eviction in `src/lib/seekScheduler.test.ts`. Live WebView2 seek-latency comparisons remain `PENDING USER RUN`. Stopped before Phase 2D awaiting user approval.

## 2026-12-23 — Phase 2C Decoder Pooling & Seeking Optimization (`develop/phase-2`)
- Recorded user native acceptance: Phase 2B (**6/6 PASS**) and Background Export Navigation & Project Lock on `bdb810b` (**9/9 PASS**).
- Added `src/lib/seekScheduler.ts` (+ `seekScheduler.test.ts`): `SeekScheduler` coalescing/stale-rejection state machine and `lruTouch`/`lruEvictOldest` helpers.
- Upgraded `PreviewViewport.tsx`: true LRU eviction on `videoPoolRef` (`6/14`) and newly bounded `audioPoolRef` (`4/8`), full listener cleanup on eviction, and opt-in `gui_seek_ms` telemetry recording.
- Created `docs/PHASE-2C-DECODER-ARCHITECTURE.md` and `docs/PHASE-2C-PERFORMANCE-REPORT.md`. Stopped before Phase 2D awaiting user approval.

## 2026-12-23 — Background Export Navigation & Project Lock Correction (`develop/phase-2`)
- **Root Cause**: `ExportModal` hid itself (`setBackgrounded(true)`) and called `requestReturnHome()`, which blocked navigation when `activeBackgroundJobs > 0`. In addition, `<ExportModal />` was duplicated inside the `home` and `editor` branches, losing local job state on unmount.
- **Fix**: Moved `exportJob` to app-level Zustand store (`useEditorStore.ts`), mounted `<ExportModal />` + global `export:progress` listener once at `App.tsx` root, allowed safe `Back to Home` during active export while keeping FFmpeg running, added circular cyan progress ring + temporary project lock on `HomePage.tsx`, and redirected clicks on the exporting project back to `ExportModal`.
- Stopped before Phase 2C — awaiting user native desktop verification.

## 2026-12-23 — Phase 2B Final Functional Completion (`develop/phase-2`)
- Implemented `loadProxySettings` / `saveProxySettings` (`vyro.proxy.settings.v1`) with validation and safe defaults; never restores obsolete active/queued job states.
- Wired `proxyAutoGenerate` into `importMediaPaths` via `shouldAutoGenerateProxy` (eligible: `height > targetHeight`, VFR, or HEVC/AV1/VP9; skips audio/image/small H.264) and added source-path queue deduplication.
- Verified FFprobe compatibility matrix: `CFR_1080p30_audio`, `Portrait_1080x1920`, `Rotated_90_meta`, and `NonSquare_SAR_16_15` all preserved duration, audio, DAR, and SAR cleanly.
- Stopped before Phase 2C — awaiting user native desktop acceptance.

## 2026-12-23 — Phase 2B Proxy Pipeline Completion & Security Audit (`develop/phase-2`)
- Hardened `src-tauri/src/proxy.rs` `remove_proxy_file_safe` with `fs::canonicalize` directory containment check (rejects spoofed `prx_*.mp4` outside approved proxy dir; verified in Rust unit test).
- Added real FFmpeg `-progress pipe:1` streaming (`proxy:progress` event), bounded single-job FIFO queue preventing duplicate jobs (`useEditorStore.ts`), `ProxySettingsModal.tsx` (opened from `⚙` in Program Monitor header), and real proxy status badges in `MediaBrowser.tsx`.
- Stopped before Phase 2C — awaiting user native desktop acceptance.

## 2026-12-23 — Phase 2B Proxy Media Pipeline (`develop/phase-2`)
- Added `src-tauri/src/proxy.rs` (`PROXY_SCHEMA_VERSION = 1`): deterministic key (`fnv1a64`), short-GOP H.264 (`-g 15 -bf 0`), `360p/540p/720p/1080p` no-upscale filter, `h264_qsv` with automatic `libx264` fallback, atomic `.part.mp4` → `.mp4` publication with `ffprobe` validation, cancellation (`taskkill`), safe removal guard (`prx_*.mp4`), and proxy reuse.
- Added `resolvePlaybackMediaPath` (`src/lib/playbackEngine.ts`), store proxy actions (`useEditorStore.ts`), `Auto | Proxy | Original` monitor toggle (`PreviewViewport.tsx`), and `Generate/Regenerate/Cancel/Remove Proxy` context-menu actions (`MediaBrowser.tsx`). Export & cover generation always read original `asset.filePath`.
- Measured real original vs. `720p` proxy median seek latency: `1080p30_longgop` `108 → 44 ms` (-59.3%), `4k30_h264` `247 → 47 ms` (-81.0%), `4k30_hevc` `495 → 51 ms` (-89.7%).
- Created `docs/PHASE-2B-PROXY-ARCHITECTURE.md` and `docs/PHASE-2B-VALIDATION.md`. Stopped before Phase 2C.

## 2026-12-23 — Phase 2A Performance Profiling & Benchmark Baseline (`develop/phase-2`)
- Verified clean `v0.1.0` (`4d82f63`) and backup SHA-256 match (`D:\VyroDev\releases\v0.1.0\`). Created branch `develop/phase-2`.
- Probed live hardware & FFmpeg capabilities: `i7-13620H`, `15.74 GB` RAM, `Intel UHD Graphics`, Windows 11 Pro (`Balanced`). Runtime-verified both `h264_qsv` and `hevc_qsv` encode **and** decode.
- Measured real FFmpeg decode/seek/encode matrix saved to `docs/phase2a-benchmark-results.json`:
  - `720p30_h264`: seek `65 ms` vs `1080p30_longgop (GOP 300)`: `145 ms` (+46%) vs `4k30_hevc`: `206 ms` (3.17× slower).
  - Controlled `8K` 1s `hevc_qsv` encode: `3,039 ms` (`0.33×` realtime — proxy-only).
- Added zero-overhead opt-in telemetry `src/lib/perfTelemetry.ts` (+ `perfTelemetry.test.ts`).
- Created `docs/PHASE-2A-BENCHMARK-REPORT.md` and `docs/PERFORMANCE-MEASUREMENT-METHODOLOGY.md`. Stopped before Phase 2B awaiting user approval.

## 2026-12-23 — VYRO `v0.1.0` Official Phase 1 Closure & Stable Foundation Release
- User confirmed final native Windows desktop acceptance (**14/14 PASS**, including interactive Export Workspace, decimal file size formatting, and end-to-end editing workflow) on top of accepted timeline baseline `bc7e0e6` (**14/14 PASS**).
- Synchronized version metadata to `0.1.0` in `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.
- Finalized `README.md`, `CHANGELOG.md`, `docs/PHASE-STATUS.md`, `docs/MASTER-FEATURE-CHECKLIST.md`, `docs/PHASE-1-FINAL-VALIDATION.md`, and created `docs/PHASE-2-IMPLEMENTATION-PLAN.md`.
- Tagged `v0.1.0` (*VYRO v0.1.0 — Stable Core Editing Foundation*) and archived independent stable backup under `D:\VyroDev\releases\v0.1.0\`.
- Stopped before Phase 2 implementation — awaiting explicit user approval.

## 2026-12-23 — Phase 1G Integration Verification & Timeline Acceptance (`bc7e0e6` 14/14 PASS)
- **User Acceptance Recorded**: Standalone Windows release at `bc7e0e6` passed **14/14** Final Timeline Regression checks (playhead return to zero, no header overlap, left/right edge auto-scroll, Magnet video/image/audio/trim/OFF, Linkage, Auto Snapping, Preview Axis, Follow Playhead, right-aligned toolbar, Undo/Redo).
- **Automated Regression Suite**: Vitest **53/53 PASS** (`2.28s`), `tsc && vite build` **PASS** (`5.82s`), Cargo **21/21 PASS** (`3.73s`).
- **Real FFmpeg/FFprobe Matrix**: **12/12 PASS** (`14s`) covering H.264 QSV 720p, H.264 CPU 1080p, HEVC QSV 1080p, H.264 MOV Portrait 9:16, H.264 MP4 Square 1:1, H.264 QSV 4K, MP3, WAV, AAC, FLAC, palette-generated GIF 320p15 (no audio), and Unicode/spaces output path.
- Created `docs/PHASE-1-FINAL-VALIDATION.md` and `docs/PHASE-2-BASELINE.md`. Held off on creating release tag `v0.1.0` until user signs off on remaining interactive export checks.

## 2026-12-22 — Phase 1 Final Functional Regression Correction (8 PASS / 6 FAIL on `c9ba587`)
- Recorded user desktop acceptance results on `c9ba587`: **8 PASS** (return to zero, no track-header overlap, Magnet trim, Magnet OFF, Preview Axis, Follow, right-aligned toolbar, Undo/Redo) and **6 FAIL** (edge auto-scroll, Magnet delete video/image/audio, Linkage, Auto Snapping).
- **Root Causes & Fixes**:
  - *Playhead edge auto-scroll* (`TimelinePanel.tsx`, `timelineZoom.ts`): Pointer capture was attached to the playhead DOM node, which unmounted when scrolled out of view and immediately fired `pointercancel`. Switched capture to persistent `scrollRef.current` and widened edge zone to `40 px`.
  - *Timeline Magnet delete/cut* (`useEditorStore.ts`, `timelineEngine.ts`): `cutSelectedClips` bypassed Magnet (`deleteClips`), and `rippleDeleteClips` did not protect locked clips after the deleted span. Both fixed.
  - *Linkage* (`TimelinePanel.tsx`): Added `Link/Unlink` to clip right-click context menu and kept the toolbar `Link/Unlink` button always visible (distinct from global `Linkage` toggle `~`).
  - *Auto Snapping* (`timelineEngine.ts`, `useEditorStore.ts`): `moveClips` now checks start/end edges of **all** movable/linked clips (closest snap target), and screen-pixel tolerance was raised from `10 px` to `14 px`.

## 2026-12-22 — Critical Timeline Interaction & Magnetic Editing Bug Fix
- **Playhead Left Boundary & Auto-Scroll (`timelineZoom.ts`, `TimelinePanel.tsx`)**:
  - Root cause: playhead rendered inside the scrollable inner container without lane-viewport clipping, and dragging near/into the sticky header did not auto-scroll `scrollLeft` left toward zero.
  - Fixed with `computeTimelinePointerTicks`, `computeEdgeAutoScrollDelta` (left/right `28 px` edge auto-scroll loop cleaned up on `pointerup`/`pointercancel`/`blur`/unmount), and strict lane-viewport clipping on playhead, snap guide, and Preview Axis overlays.
- **General Timeline Magnet (`useEditorStore.ts`)**: Extended Magnet from `v1`-only deletes to all eligible video, image, and audio tracks on delete, Trim Left (`Q`), and Trim Right (`W`), honoring locks and keeping unrelated tracks untouched. Tooltip renamed to **Timeline Magnet**.
- **Toolbar Layout (`TimelinePanel.tsx`)**: Reorganized into two flex groups within one horizontal bar (Left editing + `+V`/`+A`; Right `ml-auto` toggles + `Fit`/Zoom). Removed redundant toolbar timecode text.

## 2026-12-22 — Advanced Timeline Interaction, Main Track & Editing Toolbar
- **Playhead Interaction (`TimelinePanel.tsx`)**: Added transparent `12 px` hit strip along the full vertical playhead line and diamond head, `cursor-ew-resize`, reliable pointer capture (`pointerup`/`pointercancel`), and click-to-seek on empty track lanes.
- **Main Track & Cover (`TimelinePanel.tsx`, `ExportModal.tsx`, `useEditorStore.ts`)**: Added minimal empty-state placeholder on `v1` (disappears when populated) and `Cover` button wired to `openCoverEditor()` → existing `ExportModal` Edit Cover flow (single authoritative `coverSettings`).
- **Toolbar, Magnet, Snapping, Linkage & Preview Axis (`TimelinePanel.tsx`, `useEditorStore.ts`, `PreviewViewport.tsx`, `App.tsx`)**:
  - Added distinct custom SVG icons: `MainTrackMagnetIcon` (two clip blocks with inward gap-closing arrows) and `AutoSnappingIcon` (two clip blocks with dashed vertical alignment guide). Active state `#28B8DD`, independent states.
  - Added `Trim Left` (`Q`), `Trim Right` (`W`), `Main Track Magnet` (`P` — closes gaps on `v1` only on delete without shifting independent audio/overlay tracks), explicit `Link`/`Unlink` (`linkGroupId`) + `Linkage` (`~`), `Preview Axis` (`S` — hover-preview without mutating `playheadTicks`), and undoable double-click marker rename.
  - Updated shortcuts in `App.tsx` (moved `S` from Split to Preview Axis; `Ctrl+B` remains Split; added `P`, `N`, `` ` ``/`~`, `Q`, `W`, `Shift+Z`).

## 2026-12-22 — Export Preview Performance & File Size Formatting Correction
- **Root Causes Identified in `ExportModal.tsx`**:
  1. Playback fought the native `<video>` decoder by calling `setPreviewTicks` every rAF frame and re-assigning `v.currentTime` whenever drift exceeded `0.12s`.
  2. `export:progress` events updated root `ExportModal` state, re-rendering the entire modal and preview on every FFmpeg tick.
  3. Preview stayed playing when export began, competing with Intel QSV encoding on the same GPU.
  4. Preview used hardcoded `aspect-video` and muted audio; file sizes used `~` prefixes and binary MiB for actual output.
- **Fixes Applied**:
  - Extracted memoized `ExportProgressPanel` (isolated progress subscription, throttled global banner updates every 250 ms) and memoized `ExportPreviewPlayer` (native video clock, guarded `seekSignal` explicit seeks, persistent `<video>` element, audio sync respecting mute/solo/volume, dynamic composition aspect ratio, and post-export playback of the actual exported video).
  - Auto-pauses preview when export starts (manual resume remains available).
  - Added `src/lib/fileSize.ts` (decimal units `1 GB = 1000 MB`, MB 1 decimal, GB 2 decimals truncated, no `~`) with unit tests (`src/lib/fileSize.test.ts`).

## 2026-12-22 — Timeline Zoom & Track Visibility Correction
- **Extended Timeline Zoom Range (`timelineZoom.ts`, `useEditorStore.ts`, `TimelinePanel.tsx`, `projects.rs`)**:
  - Lowered `MIN_TIMELINE_PPS` from `10` to `0.05` px/s (fits ~5.5+ hours in 1000px) with fractional precision (`roundTimelinePps`, 3 decimals) and multiplicative cursor-centered zoom / `- / +` buttons.
  - Added logarithmic zoom slider (`ppsToSliderValue` / `sliderValueToPps`), **Fit** button wired to `fitTimelineToView` / `computeFitTimelinePps`, and visible-range-only ruler rendering with dynamic `computeTickStepSeconds` (`1s`–`2h`) and `formatRulerLabel`.
  - Changed `ProjectFile.pixels_per_second` from `i32` to `f64` (verified backward-compatible with legacy integer JSON).
- **Thumbnail Brightness & Hidden Track Feedback (`TimelinePanel.tsx`)**:
  - Removed the `opacity-45` / `opacity-30` darkening on video thumbnails (now `opacity-100` on neutral `bg-zinc-900` for both normal and locked tracks). Selected clips use `#28B8DD` cyan outline.
  - Hidden video tracks (`!track.visible`) dim thumbnail and clip label to `opacity-35` while preserving the existing diagonal lock hatch overlay and lock icon above it so locked+hidden displays both states simultaneously.
- **Verification**: Vitest **44/44 PASS**, `tsc && vite build` **PASS** (5.46s), Cargo **21/21 PASS** (3.67s).

## 2026-12-21 — Phase 1F Export Enhancement & Program Monitor Final Correction
- **Export Workspace (`ExportModal.tsx` + `src-tauri/src/export.rs`)**:
  - Two-column layout: live timeline preview + `Edit Cover` (frame selection + real FFmpeg JPG/PNG export) + duration & approximate per-output file size estimates on left; `Name`, `Export to` directory picker, Video (`480p`–`4K`, `Recommended/Lower/Higher/Custom` bitrate, `H.264/H.265`, `MP4/MOV`, `23.976–60 fps`, Optical flow honestly unavailable, Advanced QSV/CPU selector), independent Audio-only (`MP3/WAV/AAC/FLAC`, bitrate, sample rate), and independent GIF (`240p–640p`, `10–30 fps`, FFmpeg `palettegen`/`paletteuse`, no audio) on right.
  - Background export status banner on `HomePage.tsx` when navigating Home during export.
- **Program Monitor (`PreviewViewport.tsx` + `MonitorPopovers.tsx`)**:
  - Compact popovers for **Playback Quality** (`Full 100%`, `High 75%`, `Medium 50%`, `Low 25%`), **Zoom** (`10%–400%` slider + Fit/Reset + Ctrl+Wheel + pan), and **Aspect Ratio** (11 presets incl. `Original` & validated `Custom` W:H).
  - **True Fullscreen Video Playback** via Tauri `setFullscreen(true)` hiding all panels with auto-hiding floating playback controller (`Play/Pause`, `HH:MM:SS:FF`, seek slider, Exit).
  - Preserved `HH:MM:SS:FF` 2-digit frame timecode & seek flicker prevention fix.
- Created `docs/DEVELOPMENT-POLICY.md` recording the permanent Mandatory Functional Implementation Policy.

## 2026-12-21 — Preview Flickering Fix (Frame Stepping & Scrubbing)
- **Root Cause**: `renderFrameAt()` in `PreviewViewport.tsx` unconditionally cleared the `<canvas>` to solid black (`fillRect`) on every playhead step before WebView2's `<video>` element finished decoding the async seek (`seeking === true` / `readyState < 2`), causing a brief black flash during Left/Right Arrow stepping and scrubbing.
- **Fix**: Retain the last valid rendered frame on the canvas while any active layer is still seeking/decoding; only clear & swap once all active visual layers are ready (`!seeking && readyState >= 2`), or when `visualLayers.length === 0` (genuinely empty timeline gap). Guarded all async `onseeked`/`onloadeddata` callbacks with `seekGenRef` to discard outdated seeks during rapid key repeat.

## 2026-12-21 — Phase 1F Implemented (FFmpeg Export Engine)
- Added `src-tauri/src/export.rs` with multi-track video/image/audio FFmpeg `filter_complex`, gap black canvas, trim/volume/mute/solo/visibility support, Intel QSV (`h264_qsv`) with automatic CPU (`libx264`) fallback, `-progress pipe:1` event streaming, `taskkill` cancellation, and source-media overwrite guard.
- Added `ExportModal.tsx` (TopBar `Export` + `File → Export Video…`), connected to `activeBackgroundJobs` close guard.
- Automated test `exports_real_trimmed_multitrack_mp4_and_verifies_with_ffprobe` PASSED: `D:\VyroDev\media\exports\phase1f-autotest.mp4` (`1280×720`, `30/1 fps`, `4.000s`, H.264/AAC, `837,728 bytes`, **QSV `1.058s`**).
- Waiting for user acceptance before proceeding to Phase 1G.

## 2026-12-21 — Phase 1D & 1E Accepted (User Manual Desktop Verification)
- All 7 manual acceptance checks PASSED on native Windows desktop:
  1. Video playback for ≥30 seconds.
  2. Audio and video synchronization.
  3. Playhead synchronization.
  4. Play, Pause, and Scrubbing.
  5. Multi-Timeline switching.
  6. Autosave and close-to-homepage behavior.
  7. Project reopening with all edits preserved.
- Checkpoint committed as accepted Phase 1D–1E foundation prior to implementing Phase 1F (Export Engine).

## 2026-12-21 — Phase 1 Development Audit & Feature Freeze
- Audited all `src/`, `src-tauri/src/`, `docs/`, automated tests (**39 Vitest / 18 Cargo**), and standalone release (`D:\VyroDev\cache\target\release\vyro.exe`, `10.03 MB`).
- Confirmed workspace was not yet under Git version control; initialized local Git repository with `.gitignore` excluding build outputs, caches, and user media/projects, and recorded Feature Freeze checkpoint commit.
- Created `docs/PHASE-STATUS.md` and `docs/DEVELOPMENT-LOG.md`. Updated `docs/MASTER-FEATURE-CHECKLIST.md`.
- **Feature Freeze declared**: no new Phase 2/3 features until **Phase 1F (Export Engine)** and **Phase 1G (Integration Testing)** are completed and verified.

## 2026-12-21 — UI & Workspace Refinements (Pre-Freeze)
- **Strict Contextual Inspector**: mutually exclusive tab groups (`Project`/`Details` vs `Video`/`Audio`/`Image`); removed `Media`/`Hardware`/`Layout` from primary tabs; inline `Modify Project Settings` editor; disabled Phase 3+ tabs with tooltips.
- **Responsive Media & Audio Workspaces**: single horizontal `Media | Audio` bar with scroll overflow arrows, window-relative min/max panel clamping (`360px` expanded / `240px` collapsed; reserves `>=340px` for Program Monitor), rAF-throttled splitters, `repeat(auto-fill, minmax(136px, 1fr))` responsive grid.
- **CollapsibleNavGroup Visual Hierarchy**: parent `#20242B` / hover `#292E37` / active `#26343D`, child active `#103447` + `#28B8DD`.

## 2026-12-21 — Phase 1D Playback Fix, Multi-Timeline & Media/Audio Stage A
- Added loopback HTTP/1.1 Range media server (`src-tauri/src/media_server.rs`) supporting `206 Partial Content`, filenames with `..`, and automatic FFmpeg H.264/AAC preview proxy fallback (`h264_qsv` / `libx264`).
- Fixed 60Hz+ playhead snap-to-zero bug with authoritative wall-clock timer + `setPlayheadTicksLive` and `Follow` auto-scroll toggle.
- Implemented Multi-Timeline tab bar (`Timeline 01`, `+`, switch, rename, duplicate, confirmed delete) with legacy single-timeline migration.
- Implemented Stage A unified local asset registry (`src-tauri/src/asset_library.rs`), FFmpeg `extract_audio_from_video`, Brand Assets, local Spaces, 14 Stock Video / 26+ Music / 16+ SFX categories, and honest metadata-based license checker.

## 2026-12-21 — Phase 1E Automatic Project Lifecycle, Autosave & Crash Recovery
- Intercepted native window close (`X` button) to autosave & return to Homepage from the editor, or exit cleanly from the Homepage.
- Added monotonic `projectRevision`, serialized save queue, 2.5s debounced + 30s periodic autosave, save status indicator, and recovery modal (`Retry`, `Save As…`, `Cancel`).
- Hardened `src-tauri/src/projects.rs` with `PROJECT_IO_LOCK`, atomic temp-file + `sync_all` replacement, `.bak` snapshots, stale-revision rejection, and automatic crash recovery.

## Prior Milestones
- **Phase 0**: Verified Rust `1.100.1`, MSVC `19.44.35230`, Windows SDK `10.0.26100.0`, FFmpeg/FFprobe `9.1-full_build`, Intel QSV H.264/H.265 PASS, CPU fallback PASS.
- **Phase 1A–1C**: Tauri 2 shell, official VYRO logo, rational `35,280,000 ticks/s` timebase, media import & waveform/thumbnail cache, multi-track non-overlapping timeline engine, Homepage dashboard, startup logger with rotation.
