# VYRO — Phase 1A Technical Documentation

## 1. Architecture (Modular Monolith)
VYRO is structured as a local-first Tauri 2 desktop application with strict module boundaries:

- `src/config/brand.ts` & `src-tauri/src/brand.rs`: Single source of truth for **VYRO** identity, tagline (*Create Without Limits.*), version, and logo placeholder state.
- `src/lib/timebase.ts`: Deterministic integer microsecond (`1s = 1,000,000 µs`) timebase math for playhead and timeline operations to prevent floating-point drift.
- `src/store/useEditorStore.ts`: Zustand store holding workspace layout, project settings, deterministic timeline state, and live native hardware diagnostics.
- `src-tauri/src/hardware.rs`: Runtime probe for CPU, RAM, GPU driver, storage volumes, and FFmpeg/QSV encoders (never guessed from device names).
- `src/components/`:
  - `layout/TopBar.tsx`, `layout/LeftSidebar.tsx`
  - `media/MediaBrowser.tsx`
  - `preview/PreviewViewport.tsx`
  - `inspector/InspectorPanel.tsx`
  - `timeline/TimelinePanel.tsx`
  - `modals/WorkspaceModals.tsx`

## 2. Key Technical Decisions
- **No Fake Controls**: Only functional controls are present in Phase 1A (project settings, live hardware probe, safe-area guides, aspect ratio/FPS switching, track management, deterministic playhead scrubbing & zoom).
- **Logo Policy**: `src-tauri/icons/icon.ico` and the `[LOGO]` badge are temporary technical build placeholders only; awaiting the user's official VYRO logo asset.
- **Low Memory Mode**: Enabled by default on systems with <= 16 GB RAM; Cargo builds remain capped at `CARGO_BUILD_JOBS=4` with caches directed to `D:\VyroDev\cache`.
