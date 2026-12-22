# VYRO — Phase 1 Final Validation Report

**Date:** 2026-12-23  
**Accepted Timeline Baseline:** `bc7e0e6` (User manual desktop acceptance: **14/14 PASS**)  
**Proposed Release Version:** `v0.1.0` *(tag NOT created yet — awaiting user confirmation of remaining native export checks)*  
**Target Hardware:** Intel Core i7-13620H • Intel UHD Graphics • 16 GB RAM • Windows 11 • SSD

---

## 1. Phase 1A–1G Status

| Phase | Scope | Status |
| :--- | :--- | :--- |
| **1A** | Tauri 2 + React + TS + Tailwind + Zustand shell, official VYRO branding | **Accepted** |
| **1B** | Canonical rational timebase (`35,280,000 ticks/s`), FFprobe metadata, thumbnails, waveform cache | **Accepted** |
| **1C** | Multi-track timeline, dynamic tracks, zoom, locking, toolbar, Magnet, Linkage, Snapping, Preview Axis | **Accepted (14/14 PASS on `bc7e0e6`)** |
| **1D** | Local HTTP Range media server (`206`), QSV/x264 fallback, playback & playhead sync | **Accepted (user desktop test)** |
| **1E** | Atomic `.vyro.json` save, revision guard, `.bak` crash recovery, `X` close autosave, multi-timeline | **Accepted (user desktop test)** |
| **1F** | Two-column Export Workspace (Video/Audio/GIF/Cover), decimal MB/GB formatter, isolated preview | **Automated PASS — awaiting final native export sign-off** |
| **1G** | End-to-end integration matrix, FFprobe output verification, performance baseline | **Automated PASS — awaiting user approval for `v0.1.0` tag** |

---

## 2. User-Verified Native Desktop Acceptance (`bc7e0e6`)

**Final Timeline Regression Acceptance: 14/14 PASS**
- [x] Playhead returns to `00:00:00:00`
- [x] Playhead does not overlap track headers
- [x] Left and right edge auto-scrolling
- [x] Timeline Magnet for video
- [x] Timeline Magnet for images
- [x] Timeline Magnet for audio
- [x] Magnet during trimming (`Q`/`W`)
- [x] Magnet OFF leaves intentional gap
- [x] Linkage (`Ctrl+Click` → `Link Selected Clips` → `Linkage` ON)
- [x] Auto Snapping (`N`, zoom-independent `14 px`)
- [x] Preview Axis (`S`, does not move main playhead)
- [x] Follow Playhead
- [x] Right-aligned toolbar (2 flex groups)
- [x] Undo/Redo

---

## 3. Real FFmpeg / FFprobe Export Matrix (2026-12-23)

Executed against `D:\VyroDev\cache\temp\vyro-validation-media\scene_main_30fps.mp4` into disposable temp folder `D:\VyroDev\cache\temp\phase1g-verify\` (cleaned up after verification):

| Scenario | Result | Elapsed | Output Size | FFprobe Evidence |
| :--- | :-: | --: | --: | :--- |
| `H264_MP4_QSV_720p` | **PASS** | 2,270 ms | 1,664,444 B | `h264 1280×720 30/1` + `aac`, `3.000s` |
| `H264_MP4_CPU_1080p` | **PASS** | 1,449 ms | 2,451,869 B | `h264 1920×1080 30/1` + `aac`, `3.000s` |
| `HEVC_MP4_QSV_1080p` | **PASS** | 1,745 ms | 2,019,384 B | `hevc 1920×1080 30/1` + `aac`, `3.000s` |
| `H264_MOV_Portrait_9x16` | **PASS** | 728 ms | 211,806 B | `h264 720×1280 30/1` + `aac`, `3.000s` |
| `H264_MP4_Square_1x1` | **PASS** | 577 ms | 208,504 B | `h264 720×720 30/1` + `aac`, `3.000s` |
| `H264_MP4_QSV_4K` | **PASS** | 2,231 ms | 3,171,032 B | `h264 3840×2160 30/1` + `aac`, `2.000s` |
| `AUDIO_MP3` (192k, 48kHz) | **PASS** | 105 ms | 73,197 B | `mp3`, `3.000s` |
| `AUDIO_WAV` (pcm_s16le) | **PASS** | 74 ms | 288,078 B | `pcm_s16le`, `3.000s` |
| `AUDIO_AAC` (192k, 48kHz) | **PASS** | 135 ms | 71,542 B | `aac`, `3.242s` *(ADTS frame padding)* |
| `AUDIO_FLAC` (48kHz) | **PASS** | 171 ms | 175,316 B | `flac`, `3.000s` |
| `GIF_320p_15fps` (palettegen/use) | **PASS** | 1,038 ms | 230,157 B | `gif 320×180 15/1`, no audio, `2.000s` |
| `UNICODE_SPACES_PATH` | **PASS** | 519 ms | 654,086 B | `h264 1280×720 30/1` + `aac`, `2.000s` |

---

## 4. Remaining Checks Awaiting Native User Sign-Off (Gate for `v0.1.0` Tag)

- [ ] Export Workspace interactive checks: `Back to Home` during export, cancellation cleanup, completion view playback of exported video, Cover JPG/PNG export.
- [ ] Full Scenario A (create → import → edit → save → close → relaunch → reopen → export) with real user footage.
- [ ] Confirm decimal file size display (no `~`, truncated GB) inside the live `ExportModal`.

## 5. Known Limitations & Deferred Features

- **Frontend bundle chunk warning**: `dist/assets/index-*.js` ~533 kB (> 500 kB Vite warning; code-splitting deferred to Phase 2).
- **ADTS AAC raw container padding**: `AUDIO_AAC` reported `3.242s` for a `3.000s` input (typical raw ADTS headerless AAC stream estimation in `ffprobe`).
- **Magnetic drag-and-insert**: Timeline Magnet covers Delete, Cut, `Trim Left` (`Q`), and `Trim Right` (`W`); magnetic insert-push during mouse drop is deferred.
- **Deferred Roadmap**: Phase 2 (performance/proxy/cache/code-splitting) and Phase 3 (Video/Speed/Animation/Adjust/Advanced Inspector/Text/AI).
