# VYRO — Project Schema Versioning, Autosave & Crash Recovery Spec (Phase 1E)

## 1. Current Schema (`schemaVersion: 1`)
Stored as local UTF-8 JSON (`*.vyro.json`) in `D:\VyroDev\media\projects\`:

- `schemaVersion` (`u32`): Currently `1`. Future breaking changes must increment this field and provide an explicit migration function (`v1 -> v2`, etc.) before loading.
- `id`, `name`, `filePath`, `thumbnailPath`
- `aspectRatio`, `fps`, `editingProfile`, `lowMemoryMode`
- `playheadTicks` (`i64`, canonical `35,280,000 ticks/s`), `pixelsPerSecond`
- `tracks[]`: Ordered top-to-bottom (`id`, `name`, `kind`, `muted`, `solo`, `locked`, `visible`)
- `mediaAssets[]`: Non-destructive references to original source files + FFprobe metadata
- `clips[]`: Non-destructive edit decisions (`startTicks`, `durationTicks`, `sourceInTicks`, `sourceDurationTicks`)
- `markers[]`: Timeline markers in canonical ticks
- `createdAtMs`, `updatedAtMs`

## 2. Planned Phase 1E Requirements
1. **Atomic Save**: Write to `<project>.vyro.json.tmp`, flush, and atomically rename over the destination to prevent corruption on power loss.
2. **Periodic Autosave**: Save recovery snapshot to `D:\VyroDev\media\projects\.autosave\<projectId>.recovery.json` on a configurable interval (e.g., 30s) only when `hasUnsavedChanges === true`.
3. **Crash Recovery**:
   - On startup, check `.autosave\` for recovery files newer than their corresponding saved project file.
   - Prompt the user to **Restore**, **Discard**, or **Compare** timestamps — never overwrite the saved project silently.
4. **Schema Migration**: Maintain deterministic pure migration tests in `src-tauri/src/projects.rs` for every version bump.
5. **Missing Media Relinking**: Preserve project state when source files move and provide a relink dialog without deleting clip decisions.
