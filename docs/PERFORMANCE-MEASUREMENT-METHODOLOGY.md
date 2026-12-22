# VYRO — Performance Measurement Methodology

Reproducible procedure for measuring VYRO performance before and after Phase 2 optimizations (zero external telemetry, 100% local).

## 1. Environment Recording
Before running any benchmark, record:
- Power mode (`powercfg /getactivescheme`, recommend AC power + Balanced or High Performance consistently).
- Background heavy apps closed.
- Git commit / branch (`git rev-parse --short HEAD`).

## 2. Opt-In Frontend Telemetry (`src/lib/perfTelemetry.ts`)
Disabled by default (zero overhead). To enable in DevTools inside `vyro.exe`:
```js
localStorage.setItem("vyro_perf_debug", "1");
```
To disable:
```js
localStorage.removeItem("vyro_perf_debug");
```
Collects strictly local `count`, `medianMs`, `p95Ms`, and `maxMs` in memory (capped at 240 samples/metric).

## 3. Process-Tree Memory Measurement (Windows PowerShell)
Always measure **VYRO host + all WebView2 child processes + FFmpeg/FFprobe subprocesses** (note: shared memory pages may be double-counted across WebView2 working sets; compare `PrivateMemorySize64` alongside `WorkingSet64`):
```powershell
Get-Process vyro, msedgewebview2, ffmpeg, ffprobe -ErrorAction SilentlyContinue |
  Group-Object ProcessName |
  Select-Object Name, Count,
    @{N='WorkingSetMB';E={[math]::Round(($_.Group | Measure-Object WorkingSet64 -Sum).Sum / 1MB, 1)}},
    @{N='PrivateMB';E={[math]::Round(($_.Group | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB, 1)}} |
  Format-Table -AutoSize
```

## 4. Reproducible FFmpeg Codec Matrix
Benchmark script writes disposable synthetic clips into `D:\VyroDev\cache\temp\phase2a-bench\`, measures:
1. Encode wall-clock time (`ms`) and realtime multiplier (`duration / elapsed`).
2. Software decode wall-clock time (`-f null -`) and FPS.
3. Hardware QSV decode wall-clock time (`-hwaccel qsv -c:v <codec>_qsv -f null -`) and FPS.
4. Mid-file single-frame seek latency (`-ss <mid> -frames:v 1 -f null -`).
5. Cleans up temp media after writing JSON output to `docs/phase2a-benchmark-results.json`.
