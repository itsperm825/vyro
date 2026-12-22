# VYRO — Phase 2 Performance Baseline & Roadmap

**Recorded:** 2026-12-23 (Post `bc7e0e6` Timeline Acceptance)  
**Hardware:** Intel Core i7-13620H • Intel UHD Graphics • 16 GB RAM • Windows 11 • SSD

---

## 1. Measured Phase 1 Baselines

| Metric | Measured Value | Source |
| :--- | :--- | :--- |
| Cold startup (`BOOT` → `FE:READY`) | **~0.59 s** | `D:\VyroDev\logs\vyro-startup.log` (`1797939634696` → `1797939635288`) |
| Standalone release binary size | **~10.39 MB** (`10,895,872 B`) | `D:\VyroDev\cache\target\release\vyro.exe` |
| Frontend Vitest suite (6 files, 53 tests) | **~0.8–2.3 s** | `npm.cmd test` |
| Vite production build | **~2.1–7.1 s** (`533.11 kB` main JS) | `npm.cmd run build` |
| H.264 720p30 QSV export (3s clip) | **2.27 s** *(incl. QSV session init)* | Phase 1G FFmpeg matrix |
| H.264 1080p30 CPU (`libx264 veryfast`, 3s) | **1.45 s** | Phase 1G FFmpeg matrix |
| HEVC 1080p30 QSV export (3s clip) | **1.75 s** | Phase 1G FFmpeg matrix |
| H.264 4K30 QSV export (2s clip) | **2.23 s** | Phase 1G FFmpeg matrix |
| Audio-only export (3s WAV / MP3 / AAC / FLAC) | **0.07–0.17 s** | Phase 1G FFmpeg matrix |
| GIF 320p15 (`palettegen`/`paletteuse`, 2s) | **1.04 s** | Phase 1G FFmpeg matrix |

---

## 2. Approved Roadmap (Post Phase 1 Sign-Off)

### Phase 2 — Performance Optimization, Proxy Media & Cache Management
- Proxy media generation & automatic playback switching (`Low RAM Mode` friendly, QSV-accelerated).
- Decode buffer & thumbnail/waveform cache limits, eviction policy, and manual cache cleanup UI.
- Frontend code-splitting (`manualChunks` / dynamic imports) to clear the `> 500 kB` Vite warning.
- Extended live telemetry benchmarks (total WebView2 + FFmpeg RAM, dropped frames, seek latency on 10m+ 1080p60/4K timelines).
- Text/Titles basics & Audio Mixer (as approved in backlog).

### Phase 3 — Advanced Inspector, Transforms & Color
- Video transforms (Crop, Mirror, Rotate, Scale/Position, Blend/Opacity).
- Speed Engine (Constant, Curves, pitch preservation).
- Animation Engine (In, Out, Combo presets & keyframes).
- Adjustment Engine (Basic, HSL, Curves, Color Wheels, Adjustment Masks, LUTs).
- Voiceover real microphone recording & advanced Audio/FX/Transitions/Captions.
- Local AI tools (AI Stylize, Enhance Quality, Auto Adjust, Remove Background) gated by Intel UHD + 16 GB RAM benchmarks.
