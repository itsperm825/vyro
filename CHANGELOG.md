# Changelog

All notable changes to **VYRO** (*Create Without Limits.*) are documented here.

## [0.1.0] — 2026-12-23 (Stable Core Editing Foundation — Phase 1 Closed)

Officially accepted by the user on native Windows 11 desktop (`bc7e0e6` code baseline, `ebdae7e` validation checkpoint).
- **Automated Verification**: Vitest **53/53 PASS**, Cargo **21/21 PASS**, FFmpeg/FFprobe export matrix **12/12 PASS**.
- **User Acceptance**: Final Timeline Regression **14/14 PASS**, Final Manual Acceptance **14/14 PASS** (Export Workspace, decimal file size formatting, end-to-end editing workflow).
- **Scope**: Phases 1A–1G complete (shell & branding, rational timebase `35,280,000 ticks/s`, media import/FFprobe/cache, multi-track timeline + Magnet/Linkage/Snapping/Preview Axis, HTTP Range streaming playback + QSV/x264 fallback, atomic JSON persistence/autosave/crash recovery/multi-timeline, two-column Export Workspace Video/Audio/GIF/Cover).

### Added (Phase 2C — `develop/phase-2`)
- **Decoder Pooling & Seek Optimization**: Added `src/lib/seekScheduler.ts` (`SeekScheduler` + `lruTouch`/`lruEvictOldest` with `protectedKeys`), wired per-decoder `SeekScheduler` directly into `PreviewViewport.tsx` (coalescing rapid seeks, chaining to the exact latest target via `latestRenderTicksRef`, cancelling on source switch/eviction/unmount/error), upgraded `videoPoolRef` to true LRU (`6` Low RAM / `14` default), bounded previously unbounded `audioPoolRef` (`4` / `8`), added full event-listener cleanup on eviction, and wired opt-in `gui_seek_ms` telemetry.
- Recorded user native acceptance: Phase 2B **6/6 PASS** and Background Export Navigation & Project Lock **9/9 PASS**.

### Fixed (Background Export Navigation & Project Lock — `develop/phase-2`)
- Fixed `Back to Home` during active export (previously hid `ExportModal` while `requestReturnHome` rejected navigation due to `activeBackgroundJobs > 0`, trapping the user in the editor).
- Moved `exportJob` state to Zustand and mounted `<ExportModal />` + global `export:progress` listener once at app root (`App.tsx`), surviving Homepage/Editor transitions and modal close/reopen.
- Added compact cyan circular SVG progress ring (with live `%` and emerald completion check) on the exporting project card in `HomePage.tsx`, plus temporary export project lock (`Exporting` + lock icon; clicking reopens the active/completed Export Modal instead of the editor).

### Added (Phase 2B Final Functional Completion — `develop/phase-2`)
- **Persistent Proxy Settings & Automatic Import Generation**:
  - Persisted `proxyEnabled`, `proxyAutoGenerate`, `proxyResolution`, `proxyEncoder`, `proxyOutputDir`, `playbackSourceMode`, and `lowMemoryMode` in `localStorage` (`vyro.proxy.settings.v1`) with strict value validation and safe defaults.
  - Wired `proxyAutoGenerate` into `importMediaPaths` using `shouldAutoGenerateProxy` (enqueues `> targetHeight`, VFR, or HEVC/AV1/VP9 videos non-blockingly; skips audio, images, and cheap H.264 clips).
  - Deduplicated proxy queue by both `assetId` and normalized source `filePath`.
  - Verified FFprobe compatibility matrix across CFR + audio, Portrait `1080×1920`, Rotated 90° metadata, and Non-square SAR `16:15`.

### Added (Phase 2B Completion — `develop/phase-2`)
- **Proxy Settings Modal, Real Progress & Canonical-Path Guard**:
  - Added `ProxySettingsModal.tsx` (Enable/Disable, `Auto | Proxy | Original`, `360p/540p/720p/1080p`, `Auto/QSV/CPU`, configurable storage directory, Auto-generate on import, Low RAM Mode 1-job queue).
  - Added real FFmpeg `-progress pipe:1` (`proxy:progress` event) + bounded single-job FIFO queue preventing duplicate jobs for the same asset.
  - Added real Media Browser proxy status badges (`PRX 720p`, `GEN xx%`, `QUEUED`, `FAILED`) and dynamic resolution/retry context-menu labels.
  - Hardened `remove_proxy_file_safe` with `fs::canonicalize` check rejecting any `prx_*.mp4` file outside the approved proxy directory (verified by unit test).

### Added (Phase 2B — `develop/phase-2`)
- **Offline Proxy Media Pipeline**: `src-tauri/src/proxy.rs` (short-GOP H.264 `360p/540p/720p/1080p`, QSV with `libx264` fallback, atomic publication + `ffprobe` validation, cancellation, reuse, safe removal guard), `Auto | Proxy | Original` Program Monitor selector, and Media Browser context-menu actions (`Generate/Regenerate/Cancel/Remove Proxy`). Export and cover generation always use original source media.
- Verified real FFmpeg seek speedup: `1080p30_longgop` `108 → 44 ms` (-59.3%), `4k30_h264` `247 → 47 ms` (-81.0%), `4k30_hevc` `495 → 51 ms` (-89.7%).

### Verified
- **Phase 1G Automated Integration & FFprobe Matrix** (following user **14/14 PASS** timeline acceptance on `bc7e0e6`):
  - Vitest **53/53 PASS**, `tsc && vite build` **PASS**, Cargo **21/21 PASS**, and **12/12** real FFmpeg/FFprobe export scenarios (H.264/HEVC, MP4/MOV, QSV/CPU, 720p/1080p/4K, portrait/square, MP3/WAV/AAC/FLAC, GIF 320p15, Unicode/spaces path).
  - Added `docs/PHASE-1-FINAL-VALIDATION.md` and `docs/PHASE-2-BASELINE.md`.

### Fixed
- **Phase 1 Final Functional Regression Correction** (baseline `c9ba587`, following user manual test **8 PASS / 6 FAIL**):
  - **Playhead edge auto-scroll**: Fixed root cause where `startRulerScrub` captured the pointer on the playhead `<div>`, which unmounted as soon as `playheadInViewport` turned `false`, firing `pointercancel` and killing auto-scroll. Now captures on the persistent `scrollRef.current` container with `40 px` edge zones (`28 px/frame` max speed).
  - **Timeline Magnet delete/cut**: Routed `cutSelectedClips` through `rippleDeleteClips` when Magnet is ON; fixed `rippleDeleteClips` to never shift locked clips or shift across a locked blocker on the same track.
  - **Linkage**: Added `Link Selected Clips` / `Unlink Clip(s)` directly to the clip right-click context menu and kept the left-toolbar `Link/Unlink` button always visible (clearly distinct from the right-toolbar global `Linkage` toggle).
  - **Auto Snapping**: Fixed `moveClips` to check start & end edges across **all** moved/linked clips (picking the closest target instead of only `movable[0]`) and increased zoom-independent snap tolerance from `10 px` to `14 px`.

### Fixed
- **Critical Timeline Interaction & Magnetic Editing Bug Fix** (baseline `8eaeb10`):
  - Playhead drag now uses authoritative `computeTimelinePointerTicks` + `computeEdgeAutoScrollDelta` (`src/lib/timelineZoom.ts`): dragging near/into the sticky track header auto-scrolls smoothly back to `00:00:00:00`, right-edge drag auto-scrolls forward, and auto-scroll cleans up on `pointerup`, `pointercancel`, `window` `blur`, and unmount.
  - Playhead, snap guide, and Preview Axis lines are now clipped strictly to the lane viewport (`playheadX >= viewport.left && playheadX <= viewport.left + laneViewportWidth`), preventing any visual overlap with the sticky track header or toolbar.
  - Extended **Timeline Magnet** (renamed tooltip from *Main Track Magnet*) to close gaps on **all eligible video, image, and audio tracks** on delete, Trim Left (`Q`), and Trim Right (`W`), respecting locks and leaving unrelated tracks untouched.
  - Reorganized timeline toolbar into one horizontal flex row with two groups: **Left** (`Undo`, `Redo`, `Split`, `Trim Left`, `Trim Right`, `Duplicate`, `Delete`, `Ripple Del`, `Lock`, `Link`/`Unlink`, `Marker`, `+V`, `+A`) and **Right** (`ml-auto`: `Timeline Magnet`, `Auto Snapping`, `Linkage`, `Preview Axis`, `Follow`, `Fit`, `Zoom Out`, slider, `Zoom In`).

### Added
- **Advanced Timeline Interaction, Main Track & Editing Toolbar**:
  - Draggable playhead from both diamond head and full vertical line with transparent `12 px` hit area, `cursor-ew-resize`, reliable pointer capture (`pointerup`/`pointercancel` cleanup), and click-to-seek on empty lanes.
  - Main Track (`v1`) empty-state placeholder (accepts dropped video/image, disappears once populated) and `Cover` action beside `V1` connected directly to authoritative `coverSettings` in Export Workspace.
  - Toolbar upgrades with monochrome `Split` (`Ctrl+B`), `Trim Left` (`Q`), `Trim Right` (`W`), inline double-click marker rename (undoable), explicit `Link`/`Unlink`, and **two distinct custom SVG icons** for **Main Track Magnet** (`P`, two clip blocks + inward arrows) and **Auto Snapping** (`N`, two clip blocks + vertical alignment guide), plus **Linkage** (`` ` ``/`~`), **Preview Axis** (`S`, dashed cyan hover line synced with Program Monitor without moving the real playhead), and zoom-independent snapping threshold.
  - Recorded deferred tools (Voiceover recording, Crop, Mirror, Rotate, AI Edit, Enhance Quality, Auto Adjust, Remove Background) in `MASTER-FEATURE-CHECKLIST.md` without fake buttons.

### Fixed
- **Export Preview Performance & File Size Formatting Correction**:
  - Root cause of Export preview stuttering: `ExportModal` called `setPreviewTicks` every rAF frame and slammed `v.currentTime` back into `<video>` when drift exceeded `0.12s`, while high-frequency `export:progress` events re-rendered the entire modal and preview competed with FFmpeg QSV encoding.
  - Extracted memoized `ExportPreviewPlayer` (native video clock during playback, guarded `seekSignal` explicit seeks, kept `<video>` mounted to avoid decoder reinit, unmuted audio respecting track/clip mute/solo/volume, dynamic composition aspect ratio, and automatic playback of completed exported video) and memoized `ExportProgressPanel` (isolated `export:progress` listener with 250 ms throttled banner updates).
  - Auto-pauses preview playback when export starts to reduce GPU/decoder contention (users can still manually resume).
  - Added shared decimal file size utility `src/lib/fileSize.ts` (`1 GB = 1000 MB`, MB with 1 decimal, GB with 2 decimals truncated rather than rounded so `1635.3 MB` → `1.63 GB`, no `~` symbol) applied consistently to `Est. Video`, `Est. Audio`, `Est. GIF`, `Est. Total`, and actual exported file sizes.

### Fixed
- **Timeline Zoom & Track Visibility Correction** (baseline `b939610`):
  - Extended timeline zoom-out floor from `10 px/s` to `0.05 px/s` (multi-hour timelines) with logarithmic zoom slider, proportional `- / +` stepping, dynamic `computeFitTimelinePps`, **Fit** button, visible-only dynamic ruler intervals (`1s`–`2h` formatted as `s`/`m:ss`/`h:mm:ss`), and fractional `pixels_per_second: f64` project persistence (backward-compatible with legacy integer JSON).
  - Fixed unnecessarily dark video thumbnails by rendering normal and locked clip thumbnails at full `opacity-100` on neutral `bg-zinc-900` instead of `opacity-45`/`opacity-30` over tinted backgrounds; selected clips now use a cyan outline (`#28B8DD`).
  - Added hidden video track visual feedback (`opacity-35` on thumbnail, background, and label when `!track.visible`) while preserving the existing diagonal hatch overlay and lock icon on locked tracks so locked+hidden displays both indicators simultaneously.
  - Fixed hidden video tracks muting their embedded audio: `playbackEngine.ts` and `export.rs` now keep audio independent of `track.visible`, honoring mute and solo rules only.
  - Added `width >= 10` guard on `AudioWaveformSvg` at extreme zoom-out.

### Added
- **Phase 1F Export Workspace Enhancement**:
  - Two-column `ExportModal` with timeline preview, `Edit Cover` (JPG/PNG export via FFmpeg), approximate file-size estimates, `Export to` directory picker, Video (`480p–4K`, `H.264/H.265`, `MP4/MOV`, `23.976–60 fps`, bitrate presets + custom Mbps, Advanced QSV/CPU selector), independent Audio (`MP3/WAV/AAC/FLAC`), independent GIF (`240p–640p`, `10–30 fps`, `palettegen`/`paletteuse`, no audio), and background export status banner on Homepage.
- **Program Monitor Final Correction**:
  - Popovers for **Playback Quality** (`Full`/`High`/`Medium`/`Low`), **Zoom** (`10%–400%` slider + Fit/Reset), and **Aspect Ratio** (11 presets incl. `Original` & validated `Custom`).
  - **True Fullscreen Video Playback** via native Tauri fullscreen with auto-hiding floating playback controller (`Space`, `←/→`, `Esc`).
  - Recorded permanent Mandatory Functional Implementation Policy in `docs/DEVELOPMENT-POLICY.md`.

### Added
- **Phase 1F — FFmpeg MP4 Export Engine**:
  - Active-timeline multi-track MP4 H.264/AAC export (`src-tauri/src/export.rs`, `ExportModal.tsx`, `TopBar` Export button, `File → Export Video…`).
  - Intel QSV (`h264_qsv`) hardware encoding with automatic CPU (`libx264`) fallback, resolution (`720p`/`1080p`/`4K`), FPS, quality (`Draft`/`Standard`/`High`), live progress events, cancellation, source-file overwrite protection, and close-guard integration.

### Fixed
- **Preview Flickering During Frame Stepping & Scrubbing**: Retained the last valid rendered `<canvas>` frame in `PreviewViewport.tsx` while WebView2 finishes decoding async seeks, eliminating black flashes on Left/Right Arrow presses and scrubbing. Empty timeline gaps still render solid black immediately.

### Accepted
- **Phase 1D & 1E Manual Desktop Acceptance PASSED** (2026-12-21): 30s+ video playback, A/V sync, playhead sync, Play/Pause/Scrubbing, Multi-Timeline switching, autosave + close-to-homepage, and project reopening with edits preserved.

### Fixed
- **Critical Playback & Playhead Synchronization Fix**:
  - Replaced `asset://` video streaming with a local authenticated Rust HTTP/1.1 Range streaming server (`src-tauri/src/media_server.rs` on `127.0.0.1:0` with `206 Partial Content` and CORS headers), fixing WebView2 playback failures on large MP4s and filenames containing `..` (e.g. `1. Lampu Mati dan MC masuk..mp4`).
  - Added automatic FFmpeg H.264/AAC preview proxy fallback (`generate_preview_fallback`, Intel QSV with `libx264` CPU fallback) for codecs WebView2 cannot decode natively.
  - Fixed the 60Hz/144Hz playhead trap where `setPlayheadTicks` snapped `< 0.5 frame` deltas back to `0` on every animation frame; replaced with one authoritative wall-clock playback timer (`originWallMs + originTicks`) driving `setPlayheadTicksLive` smoothly without drift.
  - Added optional timeline `Follow` (auto-scroll) toggle keeping the red playhead in view during playback.
- **Multi-Timeline / Multi-Sequence Editing**:
  - Added horizontal Timeline Tab Bar above the timeline toolbar (`Timeline 01`, `+`, switch, rename, duplicate, delete with explicit confirmation).
  - Independent per-timeline tracks, clips, markers, playhead, selection, Undo/Redo history, zoom, and duration with shared project Media Library, persisted in `.vyro.json` with automatic migration for existing single-timeline projects.
- **Media & Audio Workspace — Stage A**:
  - Added compact horizontal `Media | Audio` navigation with collapsible secondary sidebar.
  - Added unified local asset registry (`src-tauri/src/asset_library.rs` → `D:\VyroDev\media\library\asset-registry.json`) for favorites, metadata, Brand Assets (color/logo/font/media), Collections, and custom Music/SFX categories.
  - Added Media sorting (`Name`, `Dur`, `Size`, `Type`), Favorites, Brand Assets, local Spaces (`Projects`, `Exports`, `Collections`, `Shared`, `Backups`), and 14-category Stock Video view.
  - Added Audio Workspace (`AudioWorkspace.tsx`) with local audio preview, real waveform, Music (26+ extensible categories), SFX (16 categories), VYRO Sound, real FFmpeg audio extraction (`extract_audio_from_video`), and metadata-based License Checker (`License Verified` requires both `licenseName` and `source`).

## [0.2.0-alpha.2] — Phase 1E (Automatic Project Lifecycle, Autosave & Crash Recovery)
### Added
- Contextual native window close (`X` button) interception:
  - Inside the editor: automatically saves the project, waits for completion, returns to the VYRO Homepage, refreshes Recent Projects, and releases playback/media resources.
  - On the homepage: closes VYRO normally.
  - On save failure: keeps the editor open with project state preserved and presents **Retry**, **Save As…**, and **Cancel** recovery options.
- Automatic project saving:
  - Debounced autosave (2.5s after edits settle), periodic 30s autosave when dirty, autosave before returning home / opening another project / creating a new project, plus manual `Ctrl+S`.
  - Serialized frontend save queue + monotonic `projectRevision` tracking (skips redundant disk writes and rejects stale revisions).
  - Minimal save status indicator (`Saving...`, `Saved`, `Save failed`) in the editor Top Bar.
  - Active background job guard (`activeBackgroundJobs`) preventing unsafe exits during future export/AI tasks.
- Safe Rust persistence (`src-tauri/src/projects.rs`):
  - Process-wide I/O mutex, atomic temp-file + `sync_all` replacement, `.bak` recovery snapshots, and automatic crash recovery on load if a primary `.vyro.json` file is corrupted or truncated.
  - Timeline duration badge on Homepage Recent Projects cards.

## [0.2.0-alpha.1] — Phase 1D (Preview & Playback Engine)
### Added
- Real multi-track Program Monitor preview and playback engine (`src/lib/playbackEngine.ts`, `PreviewViewport.tsx`):
  - Play/Pause (`Spacebar`), Stop, Previous/Next Frame, Jump to Start, Jump to Content End.
  - Real video, image, and multi-track audio playback via Tauri asset protocol (Windows Media Foundation hardware decode / QSV where supported, automatic software fallback).
  - Exact canonical rational timebase (`35,280,000 ticks/s`) source-in/source-out mapping honoring splits and trims without playing full source files.
  - Layer ordering (upper video tracks composite over lower tracks), track visibility, and track mute/solo handling (including embedded video audio).
  - Black frame on timeline gaps and automatic pause at actual timeline content end.
  - Functional preview resolution selector (`Full`, `1/2`, `1/4`) scaling actual canvas compositing buffer dimensions.
  - Low Memory Mode media element pool cap and cleanup on Stop/Pause/Home/unmount.
  - Real-time playback FPS / dropped-frame telemetry and runtime logging to `D:\VyroDev\logs\vyro-startup.log`.
- Log rotation (2 MB cap → `vyro-startup.log.1`) in `src-tauri/src/startup_log.rs`.
- Phase 1E persistence, autosave, and crash recovery specification (`docs/PHASE-1E-PERSISTENCE-SPEC.md`).
- Contextual right-side Inspector extension (`InspectorPanel.tsx`):
  - Automatically shows Project/Details/Hardware/Layout when no clip is selected and switches back to Project when a clip is deselected or deleted.
  - Shows clip-type contextual controls (`Video`, `Audio`, `Image`) with real Lock/Unlock, Enable/Disable, Mute/Unmute, Audio Volume (`0–100%`, wired to `PreviewViewport` playback audio with Undo/Redo and lock enforcement), and Detach Audio.
  - Added `Details` tab reporting actual implemented project settings (name, file path, aspect ratio, resolution, FPS, color space, 8-bit canvas pipeline status, reference-only media policy, layer order, proxy status) with a Modify Project Settings action.
- Master feature roadmap & extensible per-clip property schema (`docs/MASTER-FEATURE-CHECKLIST.md`, `src/types/editor.ts`) for Phase 3+ Speed, Animation, Color Adjustment, and local AI Tools.

### Known Limitations
- Complex real-time GPU shader effects, transitions, and native real-time 4K/8K playback are not guaranteed without proxy generation (planned for Phase 2–3).
- H.265/HEVC preview decode inside WebView2 depends on the installed Windows HEVC Video Extension / hardware driver support.

## [0.1.0-alpha.3] — Phase 1C Refinements, Homepage & Official Branding
### Added
- Cursor-centered `Ctrl + Mouse Wheel` timeline zoom (`[10, 400] px/s`), `Shift + Wheel` horizontal scroll, and plain wheel vertical track scrolling.
- Virtualized dynamic video/audio tracks with collision-free monotonic IDs and unified atomic vertical scroll sync.
- VYRO Homepage / Project Dashboard with local `.vyro.json` project creation, save/load, rename, open location, remove from recent (non-destructive), confirmed delete, missing-file flagging, and unsaved-changes navigation guard.
- Official VYRO logo integrated across Homepage, Editor Top Bar, About dialog, and Windows multi-resolution app icons (`icon.ico`, `32x32.png`, `128x128.png`, `128x128@2x.png`).
- Persistent startup logging and panic hook (`D:\VyroDev\logs\vyro-startup.log`).

### Fixed
- Fixed release build compilation error where debug validation commands were gated with `#[cfg(debug_assertions)]` while referenced in `tauri::generate_handler!`.
- Fixed non-overlapping clip placement, move, trim, and duplicate policies with clear UI feedback.
- Upgraded VFR detection to multi-window PTS sampling (start, middle, end) with B-frame reordering support.

## [0.1.0-alpha.2] — Phase 1B (Media Library & Rational Timebase)
### Added
- Native multi-select media import, FFprobe metadata inspection, FFmpeg thumbnail caching, real PCM audio waveform extraction, and grid/list Media Browser with search & type filters.
- Upgraded canonical rational tick timebase (`35,280,000 ticks/s`) supporting integer and NTSC frame rates (`23.976`, `29.97`, `59.94`) with exact `i128`/`BigInt` conversion.

## [0.1.0-alpha.1] — Phase 1A (UI Foundation)
### Added
- Tauri 2 + React + TypeScript + Tailwind CSS + Zustand desktop shell with dark workspace layout, live hardware diagnostics probe, and Low Memory Mode toggle.
