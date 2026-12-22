# VYRO — Phase 2A Benchmark Report

**Date:** 2026-12-23  
**Branch:** `develop/phase-2` (from clean `v0.1.0` / `4d82f63`; backup SHA-256 verified match)  
**Machine-Readable Results:** [phase2a-benchmark-results.json](./phase2a-benchmark-results.json)  
**Hardware:** `13th Gen Intel(R) Core(TM) i7-13620H` • `15.74 GB` RAM • `Intel(R) UHD Graphics` • `Microsoft Windows 11 Pro` • Power Scheme: `Balanced`

---

## 1. Verified Hardware QSV Capabilities (Runtime Tested)
- **HWAccels listed:** `cuda`, `vaapi`, `dxva2`, `qsv`, `d3d11va`, `opencl`, `vulkan`, `d3d12va`, `amf`.
- **QSV Encoders:** `h264_qsv`, `hevc_qsv`, `av1_qsv`, `vp9_qsv`, `mpeg2_qsv`, `mjpeg_qsv`.
- **QSV Decoders:** `h264_qsv`, `hevc_qsv`, `av1_qsv`, `vp9_qsv`, `vp8_qsv`, `vc1_qsv`, `mpeg2_qsv`, `mjpeg_qsv`, `vvc_qsv`.
- **Runtime Confirmed:** Both `h264_qsv` and `hevc_qsv` encode **and** decode succeeded in live FFmpeg tests (including 4K and 1s 8K HEVC).

---

## 2. Measured FFmpeg Codec Benchmarks (Synthetic `testsrc`)

| Profile | Resolution / FPS / GOP | Encode (`ms` / `x` RT) | SW Decode (`ms` / FPS) | QSV Decode (`ms` / FPS) | Mid-File Seek (`ms`) | File Size |
| :--- | :--- | --: | --: | --: | --: | --: |
| `720p30_h264` | `1280×720` @ 30, GOP 60 (5s) | `871 ms` (`5.74×`) | `105 ms` (`1428.6`) | `496 ms` (`302.4`) | **`65 ms`** | `316,658 B` |
| `1080p30_h264` | `1920×1080` @ 30, GOP 60 (5s) | `998 ms` (`5.01×`) | `145 ms` (`1034.5`) | `548 ms` (`273.7`) | `99 ms` | `324,553 B` |
| `1080p60_h264` | `1920×1080` @ 60, GOP 120 (5s) | `1,613 ms` (`3.10×`) | `203 ms` (`1477.8`) | `890 ms` (`337.1`) | `91 ms` | `587,010 B` |
| `1080p30_longgop` | `1920×1080` @ 30, GOP 300 (10s) | `1,371 ms` (`7.29×`) | `209 ms` (`1435.4`) | `777 ms` (`386.1`) | **`145 ms`** | `1,771,260 B` |
| `1080p30_hevc` | `1920×1080` @ 30, GOP 60 (5s) | `1,025 ms` (`4.88×`) | `286 ms` (`524.5`) | `459 ms` (`326.8`) | `125 ms` | `175,148 B` |
| `4k30_h264` | `3840×2160` @ 30, GOP 60 (4s) | `2,076 ms` (`1.93×`) | `373 ms` (`321.7`) | `811 ms` (`148.0`) | `98 ms` | `616,172 B` |
| `4k30_hevc` | `3840×2160` @ 30, GOP 60 (4s) | `2,612 ms` (`1.53×`) | `881 ms` (`136.2`) | `894 ms` (`134.2`) | **`206 ms`** | `247,421 B` |
| **`8K_FEASIBILITY`** | `7680×4320` @ 24 (1s, `hevc_qsv`) | `3,039 ms` (`0.33×`) | — | `892 ms` (`26.9`) | — | `108,636 B` |

---

## 3. Key Bottleneck Findings (Evidence-Based)

1. **Long-GOP & 4K HEVC random seek cost**:
   - `4k30_hevc` mid-file seek (`206 ms`) is **3.17× slower** than `720p30_h264` (`65 ms`).
   - `1080p30_longgop` (GOP 300) seek (`145 ms`) is **1.46× slower** than `1080p30_h264` (GOP 60, `99 ms`).
   - **Implication:** Proxy media (`720p` short-GOP H.264) directly removes the biggest seeking & scrubbing bottleneck on real-world long-GOP / 4K HEVC footage.
2. **QSV session init overhead on short clips**:
   - On 4–5s clips, `qsvDecodeMs` (`459–894 ms`) is dominated by ~400 ms Intel Media SDK init overhead, making SW decode faster for tiny probes (`105–209 ms`), while QSV shines for **sustained 1080p/4K encoding and decoding**.
3. **8K is NOT realtime-capable for editing**:
   - `hevc_qsv` encoded 1s of 8K in `3,039 ms` (**0.33× realtime**). 8K must remain proxy-only / feasibility-limited on this hardware.
4. **Static Code Bottlenecks Observed**:
   - Main frontend JS chunk is **`533.11 kB`** (> 500 kB Vite warning) — lazy-loading `ExportModal` and `AudioWorkspace` will cut startup parse time in Phase 2E.
   - No disk/memory LRU cache eviction yet for thumbnails/waveforms/proxies (scheduled for Phase 2D).

---

## 4. Pending Live GUI Measurements (Non-Interactive Shell Limitation)

The following WebView2 interactive metrics cannot be captured from a headless shell and are marked **`PENDING USER RUN`**:
- Scenario A/B/C/G: Actual presented WebView2 FPS, dropped frames, and A/V sync on real 1080p30/1080p60/4K footage.
- Scenario D/E: Interactive keyboard frame-step & continuous scrub p50/p95 latency (use opt-in `localStorage.setItem("vyro_perf_debug", "1")` from [PERFORMANCE-MEASUREMENT-METHODOLOGY.md](./PERFORMANCE-MEASUREMENT-METHODOLOGY.md)).
- Process-tree RAM (VYRO host + all `msedgewebview2.exe` children + FFmpeg subprocesses) & GPU engine utilization over 30-minute editing sessions.

---

## 5. Recommended Phase 2B Architecture & Acceptance Targets

- **Recommended Phase 2B (`Proxy Media Pipeline`):**
  - Generate `720p` H.264 short-GOP (`-g 15` or `-g 30`) proxy files using `h264_qsv` (with automatic `libx264` fallback) stored in `D:\VyroDev\cache\proxies\`.
  - Allow instant toggle between **Proxy** and **Original** in Program Monitor; **Export always reads original full-resolution media**.
  - Cap background proxy generation to 1 concurrent FFmpeg job in `Low RAM Mode`.
- **Proposed Acceptance Targets (vs. Baseline):**
  - *Required:* `720p` proxy seek latency `< 80 ms` median on long-GOP/4K HEVC sources (down from `145–206 ms`).
  - *Required:* Zero regressions on Phase 1 `v0.1.0` tests (Vitest, Cargo, FFmpeg matrix, 14/14 timeline checks).
  - *Required:* Export output quality & resolution unaffected by proxy playback state.
  - *Aspirational:* Main JS chunk `< 500 kB`, bounded WebView2 process-tree RAM across 10+ open/close project cycles.
