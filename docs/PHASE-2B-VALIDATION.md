# VYRO — Phase 2B Validation Report

**Date:** 2026-12-23  
**Branch:** `develop/phase-2`  
**Target:** Median proxy seek latency `< 80 ms` for demanding sources (FFmpeg benchmark) — **PASS (44–51 ms)**.

## Original vs. `720p` Short-GOP Proxy Seek Latency (`-g 15 -bf 0`)

5 random seek points per file (`0.5s, 1.5s, 2.5s, 3.2s, 3.7s`), `h264_qsv` proxy encode:

| Source Profile | Proxy Gen Time | Source Median Seek | Proxy Median Seek | Improvement |
| :--- | --: | --: | --: | --: |
| `1080p30_longgop` (GOP 300) | `815 ms` | `108 ms` | **`44 ms`** | **59.3% faster** |
| `4k30_h264` (GOP 60) | `887 ms` | `247 ms` | **`47 ms`** | **81.0% faster** |
| `4k30_hevc` (GOP 60) | `1,409 ms` | `495 ms` | **`51 ms`** | **89.7% faster** |

## Safety & Compatibility Verified
- Atomic `.part.mp4` → `.mp4` publication with `ffprobe` stream + duration validation.
- Reuse of valid cached proxies verified in `proxy::tests::generates_reuses_validates_and_safely_removes_real_short_gop_proxy`.
- `remove_proxy_file_safe` deletes only `prx_*.mp4` cache files and never touches original source media.
- `ExportModal.tsx` and cover export continue reading `asset.filePath` directly — proxy paths never enter the export graph.
- `resolvePlaybackMediaPath` always falls back cleanly to original media when no validated proxy is ready.

## Proxy Compatibility Matrix (FFprobe Verified 2026-12-23)

| Case | Source | Proxy (`720p` short-GOP QSV) | Preserved? |
| :--- | :--- | :--- | :-: |
| `CFR_1080p30_audio` | `1920×1080` DAR `16:9` + audio, `3.000s` | `1280×720` DAR `16:9` + audio, `3.000s` | **YES** |
| `Portrait_1080x1920` | `1080×1920` DAR `9:16`, `3.000s` | `406×720` DAR `9:16`, `3.000s` | **YES** |
| `Rotated_90_meta` | `1280×720` DAR `16:9`, `3.000s` | `1280×720` DAR `16:9`, `3.000s` | **YES** (no upscale) |
| `NonSquare_SAR_16_15` | `720×576` SAR `16:15` DAR `4:3`, `3.000s` | `720×576` SAR `16:15` DAR `4:3`, `3.000s` | **YES** |

## Pending Live Native GUI Checks
- Interactive switching `Auto` / `Proxy` / `Original` inside live WebView2 Program Monitor during playback on real 4K/long-GOP footage.
- Total process-tree RAM (`vyro` + `msedgewebview2` + FFmpeg) during concurrent editing + proxy generation.
