# VYRO — Phase 2C Performance Report

**Date:** 2026-12-23  
**Branch:** `develop/phase-2`  
**Hardware:** Intel Core i7-13620H • Intel UHD Graphics • 15.74 GB RAM • Windows 11 Pro

## Accepted Prior Native Desktop Results (User Confirmed)
- **Phase 2B Proxy Pipeline:** **6/6 PASS**
- **Background Export Navigation & Project Lock (`bdb810b`):** **9/9 PASS**

## Phase 2C Automated Verification
- `SeekScheduler` coalescing, exact final target preservation, stale callback rejection, true LRU eviction, and `protectedKeys` active-decoder protection verified in `src/lib/seekScheduler.test.ts` (**4/4 PASS**).
- Per-decoder `SeekScheduler` is now fully wired inside `PreviewViewport.tsx` (`seekSchedulersRef`, `activeVisualIdsRef`, `activeAudioIdsRef`, `latestRenderTicksRef`), including cancellation on Proxy/Original source switch, eviction, unmount, and seek exceptions.
- Bounded audio LRU pool prevents unbounded `<audio>` element accumulation on long multi-track sessions.
- Full listener teardown (`onerror`/`onseeked`/`onloadeddata`) prevents memory/handler leaks during eviction.

## Pending Live Native WebView2 Benchmarks (`PENDING USER RUN`)
Proposed targets (at least 25% lower median GUI seek latency, at least 20% lower p95 GUI seek latency) remain **`PENDING USER RUN`** because interactive WebView2 frame-stepping/scrubbing measurements cannot be captured from this headless shell. Enable `localStorage.setItem("vyro_perf_debug", "1")` in DevTools to collect real `gui_seek_ms` median/p95 samples on `vyro.exe`.
