# VYRO — Master Feature Checklist & Processing Roadmap

This document tracks the long-term editing, effects, color, animation, and contextual Inspector specifications for **VYRO** (*Create Without Limits.*) across development milestones.

> **Engineering Standard**: No feature may be exposed as a completed UI control until its underlying engine, Undo/Redo, lock enforcement, and project persistence are genuinely implemented and verified.

---

## 1. Contextual Dynamic Inspector

### Selection Context Behavior
- [x] **No clip selected** (and automatically when deselected/deleted): Mutually exclusive project-level Inspector with **exactly two primary tabs** (`Project` and `Details`). Clip controls hidden. `Media` properties live inside clip tabs; `Hardware` lives in Diagnostics; `Layout` lives in Top Bar / Menu.
- [x] **Video clip selected**: Mutually exclusive tabs (`Video`, disabled `Speed`, `Animation`, `Adjust`, `AI Stylize`) + `Video` subtabs (`Basic`, disabled `Remove BG`, `Mask`, `Retouch`). `Basic` has timing, Lock/Unlock, Enable/Disable, Mute, real Audio Volume (when source has audio), Detach Audio, and FFprobe metadata.
- [x] **Audio clip selected**: Mutually exclusive tabs (`Audio`, disabled `Speed`, `Voice Effects`) with timing, Lock/Unlock, Enable/Disable, Mute, real Audio Volume (`0–100%`), and FFprobe metadata.
- [x] **Image clip selected**: Mutually exclusive tabs (`Image`, disabled `Animation`, `Adjust`) with timing, Lock/Unlock, Enable/Disable, and FFprobe metadata.
- [ ] **Text clip selected** *(Phase 2–3)*: Typography, style, and animation controls when text engine is implemented.
- [x] **Details Tab**: Actual Project Name, Project File Location, Aspect Ratio, Resolution, Frame Rate, Color Space, Floating-Point Processing status, Original Media Storage policy, Layer Arrangement, Proxy status, and inline **Modify Project Settings** editor.

### Project-Wide Global Tools *(Phase 3+ / AI Milestones)*
All project-wide operations must respect locked clips/tracks, support Undo/Redo, and preview affected clips before applying:
- [ ] Smart Suggestions / Analyze Project *(local-only)*
- [ ] Automatic Color Correction
- [ ] Color Consistency across clips
- [ ] Audio Loudness Normalization (LUFS target)
- [ ] Voice Enhancement *(local-only)*
- [ ] Video Quality Enhancement *(local-only)*
- [ ] Face Retouch *(local-only)*

---

## 2. Speed Engine *(Phase 3+)*

### Standard Speed
- [ ] Constant playback speed (numeric input + slider)
- [ ] Original vs. resulting duration display & direct duration editing
- [ ] Change audio pitch toggle & pitch preservation (WSOLA/phase vocoder)
- [ ] Smooth slow-motion using verified frame interpolation methods *(Advanced Phase)*
- [ ] Reset

### Speed Curves
- [ ] `None` and `Custom` modes with interactive curve editor (add/move/delete control points, smooth interpolation)
- [ ] Original speed ramp presets (montage, acceleration, deceleration, cinematic)
- [ ] Deterministic rational time mapping (`35,280,000 ticks/s`) synchronizing source timestamps, timeline positions, and audio without floating-point drift
- [ ] Anti-overlap enforcement when clip duration changes (never silently move unrelated clips)

### Velocity Effects
- [ ] Extensible original velocity effect library: `Flash`, `Blur Shake`, `Fade Blur`, `Retro Zoom`, `Rainbow`, plus user-created effects
- [ ] Independent intensity, duration, and temporal speed synchronization controls

---

## 3. Animation Engine *(Phase 3+)*

- [ ] **In**: Fade, Zoom, Slide, Rotate, Blur, Flash, Glitch, Mask Reveal
- [ ] **Out**: Fade, Zoom, Slide, Rotate, Blur, Flash, Glitch, Mask Exit
- [ ] **Combo**: Pulse, Bounce, Pendulum, Pan, Spin, Wobble, Camera Motion, 3D Rotation *(Advanced Phase for 3D)*
- [ ] Keyframe-based transform & opacity evaluator, easing functions, duration/intensity controls
- [ ] Safe clamping/composition rules when In/Out/Combo durations overlap or exceed clip duration
- [ ] Search, categories, favorites, custom preset saving, reset/remove, original animated previews

---

## 4. Adjustment Engine *(Phase 3+)*

### Color Processing Order & Color-Space Policy
1. Source decode to linear/working color space (explicit Rec.709 / sRGB handling; float pipeline in Phase 3)
2. Basic Lightness & Color (Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Brilliance, Temperature, Tint, Saturation)
3. LUT application (with optional Skin Tone Protection)
4. HSL 8-band selective grading (Red, Orange, Yellow, Green, Cyan, Blue, Purple, Magenta — independent Hue/Saturation/Lightness with smooth band falloff & eyedropper)
5. RGB / Luma Curves (independent Luma, Red, Green, Blue control points + handles + safe monotonic interpolation)
6. Color Wheels (Shadows, Midtones, Highlights, Offset — 2D wheels, RGB numeric values, luminance, global intensity)
7. Finishing Effects (Sharpen, Clarity, Particles, Fade, Vignette)
8. Adjustment Mask compositing (limits color adjustments only; separate from Video Alpha Masks)

### Adjustment Mask *(Phase 3+)*
- [ ] Shapes: Linear / Split, Filmstrip, Circle, Rectangle, Text, Brush, Pen / Custom Path
- [ ] Properties: Position X/Y, Rotation, Width/Height, Feather, Round Corners, Invert, multiple masks, combination operations, keyframes
- [ ] Keep Adjustment Masks strictly separate from Video Masks

### Local Automatic Color Tools *(Advanced Phase)*
- [ ] Auto Adjust, Color Match (frame or reference image), Automatic Color Correction with intensity controls — strictly offline/local

---

## 5. Preset Management *(Phase 3+)*
- [ ] Save as Preset, Load, Rename, Delete, Reset (versioned local JSON definitions)
- [ ] Apply to Selected Compatible Clips & Apply to All Compatible Clips (explicit scope, respects locked clips/tracks, Undo/Redo)

---

## 6. Multi-Timeline / Multi-Sequence Editing *(Phase 1D–1E)*
- [x] Timeline tab bar above timeline toolbar (`Timeline 01`, `+` Add Timeline, switch, rename, duplicate, delete with explicit confirmation, horizontal scrolling)
- [x] Independent per-timeline tracks, clips, markers, playhead position, selection, Undo/Redo history, zoom, and duration
- [x] Shared project-level Media Library across all timelines
- [x] Safe playback pause & resource release when switching timelines
- [x] Multi-timeline persistence in `.vyro.json` + automatic migration of legacy single-timeline projects into `Timeline 01`
- [x] Active timeline independent export *(Phase 1F — pending user acceptance)*
- [x] Extended multi-hour timeline zoom (`0.05–400 px/s`), logarithmic zoom slider, Fit Timeline button, dynamic ruler ticks (`1s`–`2h`), fractional `pixels_per_second` persistence
- [x] Full-brightness normal & locked video thumbnails (`opacity-100`), cyan selection border (`#28B8DD`), and hidden video track dimming (`opacity-35`) while preserving diagonal lock hatch + lock icon
- [x] Draggable playhead (12 px hit strip + pointer capture), Main Track (`v1`) empty placeholder + `Cover` trigger, `Trim Left` (`Q`) / `Trim Right` (`W`), inline Marker rename, Main Track Magnet (`P`) + Auto Snapping (`N`) with distinct custom SVG icons, explicit Linkage (`~`), and Preview Axis (`S`)
- [x] **Phase 1C Final Timeline Regression Acceptance (`bc7e0e6`)**: **14/14 PASS** verified manually on native Windows desktop (playhead to zero, no header overlap, edge auto-scroll, Magnet video/image/audio/trim/OFF, Linkage, Auto Snapping, Preview Axis, Follow Playhead, right-aligned toolbar, Undo/Redo)
- [x] **Phase 1F/1G Final Native Export Sign-Off**: Automated FFmpeg/FFprobe matrix **12/12 PASS** + **user-confirmed Final Manual Acceptance 14/14 PASS** (Export Workspace, decimal file size formatting, end-to-end workflow) — **Phase 1 Closed as `v0.1.0`**
- [ ] **Deferred Toolbar Tools (Phase 2–3+)**: Voiceover real microphone recording, Crop, Mirror, Rotate, AI Edit, Enhance Quality, Auto Adjust, Remove Background *(not exposed as enabled buttons until engines are ready)*

---

## 7. Media & Audio Workspace Roadmap *(Scheduled after Playback & Multi-Timeline Verification)*

### Stage A — Workspace Foundation *(Implemented)*
- [x] Compact horizontal category navigation (`Media`, `Audio`) with collapsible secondary sidebar
- [x] Local Media & Audio libraries with search, filter, sort, favorites, preview, waveform, and drag-and-drop
- [x] Extract audio from video (real FFmpeg command `extract_audio_from_video`)
- [x] Local Brand Assets (logos, fonts, brand colors, reusable media) & Local Spaces (`Projects`, `Exports`, `Collections`, `Shared Assets`, `Project Backups`)
- [x] Unified local asset registry (`D:\VyroDev\media\library\asset-registry.json`) with category, tag, source, creator, BPM, mood, and honest license metadata (`License Verified` requires both `licenseName` and `source`)
- [x] Extensible Music (26+ categories), Sound Effects (16 categories), and Stock Video (14 categories) metadata-driven filtering + custom user categories

### Stage B — Asset Ecosystem *(Phase 2–3)*
- [ ] Appropriately licensed offline Stock Video packs (14 categories)
- [ ] VYRO Sound original locally managed Music (26+ extensible categories) & Sound Effects (16 categories) libraries
- [ ] Layered Copyright & License Checker (local audio fingerprint / Chromaprint evaluation, metadata inspection, usage report: `License Verified`, `Unknown License`, `Potential Copyright Match`, `Not Checked`)

### Stage C — Advanced Engines *(Phase 3+ / AI Milestones)*
- [ ] Timeline interoperability (XML, FCPXML, AAF — enabled only after validated parsers)
- [ ] Subprojects & Compound Clips
- [ ] Local offline AI Image / Video / Dialogue / Audio generation (benchmarked for Intel UHD + 16 GB RAM)
- [ ] Optional future cloud synchronization

---

## 8. Milestone Scheduling

| Milestone | Scope |
| :--- | :--- |
| **Phase 1D (Accepted — Verified)** | Stable multi-track preview & playback, local HTTP Range server + QSV/x264 proxy fallback, playhead sync + Follow, strict contextual Inspector. |
| **Phase 1E (Accepted — Verified)** | Atomic save, revision guard, `.bak` crash recovery, autosave, native `X` close-to-Homepage, multi-timeline persistence. |
| **Phase 1F (In Progress)** | FFmpeg MP4 H.264/AAC export (Intel QSV + CPU fallback, settings, progress, cancel). |
| **Phase 1G (Blocked on 1F)** | Full end-to-end integration test with real footage & standalone foundation release. |
| **Phase 2** | Proxy workflow, media management enhancements, audio mixer, text/title engine. |
| **Phase 3** | Standard Speed, Speed Curves, Keyframe Engine, Animation Presets, Velocity Effects, Basic/HSL/Curves/Color Wheels, Adjustment Masks, Local Preset Registry. |
| **Advanced Phases** | High-quality frame interpolation, local AI color correction & matching, 3D motion/animation, intelligent masking & tracking, project-wide AI tools. |
