# VYRO — Phase 2C Decoder Pooling & Seeking Architecture

**Branch:** `develop/phase-2`  
**Accepted Baseline:** `bdb810b` (Phase 2B **6/6 PASS**, Background Export Navigation **9/9 PASS**)

## 1. Key Upgrades
- **True LRU Decoder Pools (`PreviewViewport.tsx` + `src/lib/seekScheduler.ts`)**:
  - Upgraded `videoPoolRef` (`maxVideos = lowMemoryMode ? 6 : 14`) from FIFO to true LRU via `lruTouch` / `lruEvictOldest` so actively scrubbed clips are never evicted prematurely.
  - Bounded previously unbounded `audioPoolRef` (`maxAudios = lowMemoryMode ? 4 : 8`) with true LRU eviction.
  - `lruEvictOldest` accepts `protectedKeys?: Set<K>` so actively visible/audible decoders (`activeVisualIdsRef` / `activeAudioIdsRef`) are never evicted during multi-layer compositions.
  - Evicted decoders explicitly clear `onerror`, `onseeked`, and `onloadeddata` handlers and cancel/remove their `SeekScheduler` before `pause()`, `removeAttribute("src")`, and `load()`.
- **Authoritative Per-Decoder `SeekScheduler` Integration (`PreviewViewport.tsx` + `src/lib/seekScheduler.ts`)**:
  - Every paused/scrubbing/frame-step video seek in `renderFrameAt` routes through a per-clip `SeekScheduler` (`seekSchedulersRef`).
  - Coalesces rapid intermediate seeks into a single in-flight seek + latest pending exact target, preserving the exact final target.
  - Rejects stale async `onseeked` callbacks via monotonic generation IDs; chained coalesced completions paint against `latestRenderTicksRef.current` so the final frame is never dropped by a stale closure.
  - Cancels in-flight seeks on `v.src` switches (Proxy/Original), clip cleanup, unmount, or `currentTime` assignment exceptions so subsequent seeks are never blocked.
  - Tracks real `requests`, `dispatched`, `coalesced`, `completed`, and `staleRejected` counters.
- **Export Preview Note**:
  - `ExportPreviewPlayer` (`ExportModal.tsx`) uses its own native `<video>` clock + guarded `seekSignal` and does not instantiate a competing `SeekScheduler`.
- **Opt-In Seek Telemetry (`PreviewViewport.tsx` → `perfTelemetry.ts`)**:
  - Records real `gui_seek_ms` samples whenever `localStorage.getItem("vyro_perf_debug") === "1"` (zero overhead when off).
