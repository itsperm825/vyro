# VYRO — Mandatory Functional Implementation Policy (Permanent Standard)

This policy applies to every current and future VYRO development phase.

1. **No Placeholder Functionality** — No decorative/dummy buttons, mock functionality, fake progress indicators, hardcoded success messages, simulated backend ops, or settings with no real effect.
2. **Complete Functional Integration** — Every implemented feature must connect to real application logic, state management, processing engine, and backend with proper validation and error handling.
3. **Definition of Done** — UI + engine + backend integration + validation/errors + real output matching settings + passing automated tests + verified native desktop interaction + zero regressions.
4. **Unsupported or Incomplete Features** — Clearly disable or hide, document technical limitation in `MASTER-FEATURE-CHECKLIST.md`, and never classify as completed.
5. **Real Verification** — Build/unit tests/screenshots alone are insufficient. Inspect real FFmpeg export files with `ffprobe` (duration, resolution, codec, container, FPS, audio/no-audio).
6. **Honest Status Classification** — Always use: *Implemented and verified*, *Implemented but not fully verified*, *Partially implemented*, *Not implemented*, or *Deferred*.
