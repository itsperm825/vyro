# VYRO — Phase 2C Decoder Pooling & Seeking Architecture

**Branch:** `develop/phase-2`  
**Accepted Baseline:** `bdb810b` (Phase 2B **6/6 PASS**, Background Export Navigation **9/9 PASS**)

## 1. Key Upgrades
- **True LRU Decoder Pools (`PreviewViewport.tsx` + `src/lib/seekScheduler.ts`)**:
  - Upgraded `videoPoolRef` (`maxVideos = lowMemoryMode ? 6 : 14`) from FIFO to true LRU via `lruTouch` / `lruEvictOldest` so actively scrubbed clips are never evicted prematurely.
  - Bounded previously unbounded `audioPoolRef` (`maxAudios = lowMemoryMode ? 4 : 8`) with true LRU eviction.
  - Evicted decoders explicitly clear `onerror`, `onseeked`, and `onloadeddata` handlers before `pause()`, `removeAttribute("src")`, and `load()`.
- **Authoritative `SeekScheduler` (`src/lib/seekScheduler.ts`)**:
  - Coalesces rapid intermediate seeks into a single in-flight seek + latest pending exact target.
  - Rejects stale async callbacks via monotonic generation IDs.
  - Tracks real `requests`, `dispatched`, `coalesced`, `completed`, and `staleRejected` counters.
- **Opt-In Seek Telemetry (`PreviewViewport.tsx` → `perfTelemetry.ts`)**:
  - Records real `gui_seek_ms` samples whenever `localStorage.getItem("vyro_perf_debug") === "1"` (zero overhead when off).
