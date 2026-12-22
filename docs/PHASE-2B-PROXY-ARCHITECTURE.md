# VYRO — Phase 2B Proxy Media Architecture

**Branch:** `develop/phase-2`  
**Storage Default:** `D:\VyroDev\cache\proxies\`  
**Schema Version:** `PROXY_SCHEMA_VERSION = 1`

## 1. Proxy Identity & Atomic Publication
- Deterministic key (`src-tauri/src/proxy.rs`): `prx_<height>_<fnv1a64(normalizedPath|size|mtimeMs|height|v1)>`.
- Encodes to `<key>.part.mp4`, validates with `ffprobe` (video stream present + duration within `±0.75s` of source), then atomically renames to `<key>.mp4`.
- Incomplete `.part.mp4` files are removed on failure or cancellation (`taskkill /F /PID <pid> /T`).
- `remove_proxy_file_safe` refuses to delete any file not matching `prx_*.mp4`, guaranteeing original media is never deleted.

## 2. Encoding Profile (Seek-Optimized)
- Supported heights: `360p`, `540p`, `720p` (default), `1080p` — **never upscales** source media (`scale='if(gt(ih,H),-2,trunc(iw/2)*2)':'if(gt(ih,H),H,trunc(ih/2)*2)'`).
- Short GOP: `-g 15 -keyint_min 15 -bf 0 -movflags +faststart`.
- Encoder selection: `auto` (`h264_qsv` → automatic `libx264 -preset veryfast -crf 26` CPU fallback), `qsv`, or `cpu`.
- Audio: `aac 128k` preserved for sync.

## 3. Playback Source Isolation & Export Safety
- `resolvePlaybackMediaPath(asset, mode)` in `src/lib/playbackEngine.ts` selects proxy paths **for preview only** (`auto`, `proxy`, `original`), always falling back cleanly to `asset.filePath` if no validated proxy exists.
- **`ExportModal.tsx` and Cover generation always read `asset.filePath` directly** — proxy paths never enter the export graph.
