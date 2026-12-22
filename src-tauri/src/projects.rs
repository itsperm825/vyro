use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

pub const PROJECT_SCHEMA_VERSION: u32 = 1;

static PROJECT_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn io_lock() -> &'static Mutex<()> {
    PROJECT_IO_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTrack {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub muted: bool,
    pub solo: bool,
    pub locked: bool,
    pub visible: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub name: String,
    pub file_path: String,
    pub thumbnail_path: Option<String>,
    pub aspect_ratio: String,
    pub resolution_label: String,
    pub fps: f64,
    #[serde(default)]
    pub timeline_duration_ticks: i64,
    pub last_modified_ms: u64,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileData {
    pub schema_version: u32,
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub recovered_from_backup: bool,
    pub id: String,
    pub name: String,
    pub file_path: String,
    pub aspect_ratio: String,
    pub fps: f64,
    pub editing_profile: String,
    pub low_memory_mode: bool,
    pub playhead_ticks: i64,
    pub pixels_per_second: f64,
    pub tracks: Vec<ProjectTrack>,
    pub media_assets: Vec<serde_json::Value>,
    pub clips: Vec<serde_json::Value>,
    pub markers: Vec<serde_json::Value>,
    #[serde(default)]
    pub active_timeline_id: Option<String>,
    #[serde(default)]
    pub timelines: Vec<serde_json::Value>,
    pub thumbnail_path: Option<String>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct RegistryStore {
    projects: Vec<ProjectSummary>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn default_projects_dir() -> PathBuf {
    let preferred = PathBuf::from(r"D:\VyroDev\media\projects");
    if fs::create_dir_all(&preferred).is_ok() {
        return preferred;
    }
    let fallback = std::env::temp_dir().join("vyro-projects");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

fn registry_path_in(base_dir: &Path) -> PathBuf {
    base_dir.join("recent-projects.json")
}

fn slugify(name: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "project".to_string()
    } else {
        trimmed.chars().take(40).collect()
    }
}

pub fn resolution_label_for(aspect_ratio: &str, editing_profile: &str) -> String {
    let base_height = match editing_profile {
        "high_res" => 4320,
        "professional" => 2160,
        _ => 1080,
    };
    match aspect_ratio {
        "9:16" => format!("{}×{}", (base_height * 9) / 16, base_height),
        "1:1" => format!("{}×{}", base_height, base_height),
        "4:5" => format!("{}×{}", (base_height * 4) / 5, base_height),
        _ => format!("{}×{}", (base_height * 16) / 9, base_height),
    }
}

fn backup_path_for(target: &Path) -> PathBuf {
    let mut os = target.as_os_str().to_os_string();
    os.push(".bak");
    PathBuf::from(os)
}

/// Atomically writes `content` to `target` using a temp file + `sync_all`,
/// preserving a `.bak` recovery snapshot of the previous valid file.
fn write_atomic_with_backup(target: &Path, content: &str, keep_backup: bool) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| format!("Invalid target path: {}", target.display()))?;
    fs::create_dir_all(parent)
        .map_err(|e| format!("Cannot create directory {}: {e}", parent.display()))?;

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let tmp_name = format!(
        ".{}.tmp.{pid}.{nanos}",
        target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("vyro")
    );
    let tmp_path = parent.join(tmp_name);

    // 1. Write & flush to temp file first so target is never partially written
    {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
            .map_err(|e| format!("Failed to create temporary file: {e}"))?;
        file.write_all(content.as_bytes())
            .map_err(|e| format!("Failed to write temporary file: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("Failed to flush temporary file: {e}"))?;
    }

    // 2. Snapshot previous valid file to `.bak` before replacing
    let bak_path = backup_path_for(target);
    let had_existing = target.exists();
    if keep_backup && had_existing {
        let _ = fs::copy(target, &bak_path);
    }

    // 3. Replace target atomically (Windows requires removing existing dest before rename)
    if let Err(_first_err) = fs::rename(&tmp_path, target) {
        if target.exists() {
            fs::remove_file(target).map_err(|e| {
                let _ = fs::remove_file(&tmp_path);
                format!("Failed to replace existing file: {e}")
            })?;
        }
        if let Err(rename_err) = fs::rename(&tmp_path, target) {
            // Roll back from backup if rename failed after removing target
            if keep_backup && bak_path.exists() {
                let _ = fs::copy(&bak_path, target);
            }
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to finalize atomic save: {rename_err}"));
        }
    }

    Ok(())
}

fn compute_timeline_duration_ticks(clips: &[serde_json::Value]) -> i64 {
    let mut max_end: i64 = 0;
    for clip in clips {
        let start = clip.get("startTicks").and_then(|v| v.as_i64()).unwrap_or(0);
        let dur = clip.get("durationTicks").and_then(|v| v.as_i64()).unwrap_or(0);
        let end = start.saturating_add(dur);
        if end > max_end {
            max_end = end;
        }
    }
    max_end
}

fn load_registry(base_dir: &Path) -> RegistryStore {
    let path = registry_path_in(base_dir);
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(store) = serde_json::from_str::<RegistryStore>(&raw) {
            return store;
        }
    }
    let bak = backup_path_for(&path);
    if let Ok(raw) = fs::read_to_string(&bak) {
        if let Ok(store) = serde_json::from_str::<RegistryStore>(&raw) {
            return store;
        }
    }
    RegistryStore::default()
}

fn save_registry(base_dir: &Path, store: &RegistryStore) -> Result<(), String> {
    fs::create_dir_all(base_dir).map_err(|e| format!("Cannot create projects directory: {e}"))?;
    let path = registry_path_in(base_dir);
    let json = serde_json::to_string_pretty(store)
        .map_err(|e| format!("Failed to serialize recent projects registry: {e}"))?;
    write_atomic_with_backup(&path, &json, true)
        .map_err(|e| format!("Failed to write recent projects registry: {e}"))
}

fn upsert_registry_entry(base_dir: &Path, summary: ProjectSummary) -> Result<(), String> {
    let mut store = load_registry(base_dir);
    store
        .projects
        .retain(|p| p.id != summary.id && !p.file_path.eq_ignore_ascii_case(&summary.file_path));
    store.projects.insert(0, summary);
    store.projects.truncate(50);
    save_registry(base_dir, &store)
}

fn summary_from_data(data: &ProjectFileData) -> ProjectSummary {
    ProjectSummary {
        id: data.id.clone(),
        name: data.name.clone(),
        file_path: data.file_path.clone(),
        thumbnail_path: data.thumbnail_path.clone(),
        aspect_ratio: data.aspect_ratio.clone(),
        resolution_label: resolution_label_for(&data.aspect_ratio, &data.editing_profile),
        fps: data.fps,
        timeline_duration_ticks: compute_timeline_duration_ticks(&data.clips),
        last_modified_ms: data.updated_at_ms,
        exists: Path::new(&data.file_path).exists(),
    }
}

pub fn list_recent_projects_in(base_dir: &Path) -> Vec<ProjectSummary> {
    let mut store = load_registry(base_dir);
    for p in &mut store.projects {
        p.exists = Path::new(&p.file_path).exists();
    }
    store
        .projects
        .sort_by(|a, b| b.last_modified_ms.cmp(&a.last_modified_ms));
    store.projects
}

pub fn create_project_in(
    base_dir: &Path,
    name: String,
    aspect_ratio: String,
    fps: f64,
    editing_profile: String,
    low_memory_mode: bool,
) -> Result<ProjectFileData, String> {
    fs::create_dir_all(base_dir).map_err(|e| format!("Cannot create projects directory: {e}"))?;
    let ts = now_ms();
    let clean_name = if name.trim().is_empty() {
        "Untitled Project".to_string()
    } else {
        name.trim().to_string()
    };
    let id = format!("proj_{ts}_{}", (ts % 997) + 1);
    let file_name = format!("{}-{}.vyro.json", slugify(&clean_name), &id[id.len().saturating_sub(6)..]);
    let file_path = base_dir.join(file_name);

    let data = ProjectFileData {
        schema_version: PROJECT_SCHEMA_VERSION,
        revision: 1,
        recovered_from_backup: false,
        id,
        name: clean_name,
        file_path: file_path.to_string_lossy().to_string(),
        aspect_ratio,
        fps,
        editing_profile,
        low_memory_mode,
        playhead_ticks: 0,
        pixels_per_second: 40.0,
        tracks: vec![
            ProjectTrack {
                id: "v2".into(),
                name: "V2".into(),
                kind: "video".into(),
                muted: false,
                solo: false,
                locked: false,
                visible: true,
            },
            ProjectTrack {
                id: "v1".into(),
                name: "V1".into(),
                kind: "video".into(),
                muted: false,
                solo: false,
                locked: false,
                visible: true,
            },
            ProjectTrack {
                id: "a1".into(),
                name: "A1".into(),
                kind: "audio".into(),
                muted: false,
                solo: false,
                locked: false,
                visible: true,
            },
            ProjectTrack {
                id: "a2".into(),
                name: "A2".into(),
                kind: "audio".into(),
                muted: false,
                solo: false,
                locked: false,
                visible: true,
            },
        ],
        media_assets: vec![],
        clips: vec![],
        markers: vec![],
        active_timeline_id: Some("tl_1".into()),
        timelines: vec![],
        thumbnail_path: None,
        created_at_ms: ts,
        updated_at_ms: ts,
    };

    save_project_in(base_dir, data)
}

pub fn save_project_in(base_dir: &Path, mut data: ProjectFileData) -> Result<ProjectFileData, String> {
    let _guard = io_lock()
        .lock()
        .map_err(|_| "Project save lock poisoned.".to_string())?;

    let target = if data.file_path.trim().is_empty() {
        fs::create_dir_all(base_dir).map_err(|e| format!("Cannot create projects directory: {e}"))?;
        let ts = now_ms();
        let file_name = format!("{}-{}.vyro.json", slugify(&data.name), ts % 100_000);
        base_dir.join(file_name)
    } else {
        let p = PathBuf::from(&data.file_path);
        if let Some(parent) = p.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Cannot create project parent directory: {e}"))?;
        }
        p
    };

    // Guard against stale revisions overwriting newer saved edits
    if target.exists() && data.revision > 0 {
        if let Ok(existing_raw) = fs::read_to_string(&target) {
            if let Ok(existing) = serde_json::from_str::<ProjectFileData>(&existing_raw) {
                if existing.id == data.id && existing.revision > data.revision {
                    return Err(format!(
                        "Stale save rejected: incoming revision {} is older than saved revision {}.",
                        data.revision, existing.revision
                    ));
                }
            }
        }
    }

    data.schema_version = PROJECT_SCHEMA_VERSION;
    if data.revision == 0 {
        data.revision = 1;
    }
    data.recovered_from_backup = false;
    data.updated_at_ms = now_ms();
    if data.created_at_ms == 0 {
        data.created_at_ms = data.updated_at_ms;
    }
    data.file_path = target.to_string_lossy().to_string();

    let json = serde_json::to_string_pretty(&data)
        .map_err(|e| format!("Failed to serialize project: {e}"))?;
    write_atomic_with_backup(&target, &json, true)
        .map_err(|e| format!("Failed to save project file: {e}"))?;

    let summary = summary_from_data(&data);
    upsert_registry_entry(base_dir, summary)?;
    Ok(data)
}

pub fn load_project_in(base_dir: &Path, file_path: &str) -> Result<ProjectFileData, String> {
    let _guard = io_lock()
        .lock()
        .map_err(|_| "Project load lock poisoned.".to_string())?;

    let path = Path::new(file_path);
    let bak_path = backup_path_for(path);

    let mut recovered = false;
    let primary_result: Result<ProjectFileData, String> = if path.exists() {
        fs::read_to_string(path)
            .map_err(|e| format!("Cannot read project file: {e}"))
            .and_then(|raw| {
                serde_json::from_str::<ProjectFileData>(&raw)
                    .map_err(|e| format!("Invalid VYRO project file: {e}"))
            })
    } else {
        Err(format!("Project file not found: {file_path}"))
    };

    let mut data = match primary_result {
        Ok(parsed) => parsed,
        Err(primary_err) => {
            if bak_path.exists() {
                let bak_raw = fs::read_to_string(&bak_path).map_err(|e| {
                    format!("{primary_err}; backup recovery also unreadable: {e}")
                })?;
                let parsed_bak = serde_json::from_str::<ProjectFileData>(&bak_raw).map_err(|e| {
                    format!("{primary_err}; backup recovery also corrupted: {e}")
                })?;
                // Restore primary file atomically from verified backup
                let _ = write_atomic_with_backup(path, &bak_raw, false);
                crate::startup_log::log_line(
                    "RECOVERY",
                    &format!("Recovered project {} from backup snapshot {}", file_path, bak_path.display()),
                );
                recovered = true;
                parsed_bak
            } else {
                return Err(primary_err);
            }
        }
    };

    data.file_path = file_path.to_string();
    data.recovered_from_backup = recovered;

    let summary = summary_from_data(&data);
    upsert_registry_entry(base_dir, summary)?;
    Ok(data)
}

pub fn rename_project_in(
    base_dir: &Path,
    file_path: &str,
    new_name: &str,
) -> Result<ProjectSummary, String> {
    let clean = new_name.trim();
    if clean.is_empty() {
        return Err("Project name cannot be empty.".into());
    }
    let mut data = load_project_in(base_dir, file_path)?;
    data.name = clean.to_string();
    let saved = save_project_in(base_dir, data)?;
    Ok(summary_from_data(&saved))
}

/// Removes project from recent history ONLY. Never deletes the actual `.vyro.json` file.
pub fn remove_recent_in(base_dir: &Path, file_path: &str) -> Result<(), String> {
    let mut store = load_registry(base_dir);
    store
        .projects
        .retain(|p| !p.file_path.eq_ignore_ascii_case(file_path));
    save_registry(base_dir, &store)
}

/// Permanently deletes the project file (and its `.bak` recovery snapshot) from disk.
pub fn delete_project_in(base_dir: &Path, file_path: &str) -> Result<(), String> {
    let _guard = io_lock()
        .lock()
        .map_err(|_| "Project delete lock poisoned.".to_string())?;
    let path = Path::new(file_path);
    if path.exists() {
        fs::remove_file(path).map_err(|e| format!("Failed to delete project file: {e}"))?;
    }
    let bak = backup_path_for(path);
    if bak.exists() {
        let _ = fs::remove_file(&bak);
    }
    remove_recent_in(base_dir, file_path)
}

pub fn reveal_project_location(file_path: &str) -> Result<(), String> {
    let path = Path::new(file_path);
    if !path.exists() {
        if let Some(parent) = path.parent() {
            if parent.exists() {
                #[cfg(target_os = "windows")]
                {
                    Command::new("explorer")
                        .arg(parent)
                        .spawn()
                        .map_err(|e| format!("Failed to open folder: {e}"))?;
                    return Ok(());
                }
            }
        }
        return Err(format!("Project location does not exist: {file_path}"));
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(format!("/select,{}", path.to_string_lossy()))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Open location is only supported on Windows in this build.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_test_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vyro_proj_test_{name}_{}", now_ms()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn create_save_load_preserves_dynamic_tracks_and_persists_recent_registry() {
        let dir = temp_test_dir("lifecycle");
        let mut created =
            create_project_in(&dir, "My Edit".into(), "16:9".into(), 30.0, "performance".into(), true)
                .unwrap();

        // Add 6 video tracks and 5 audio tracks dynamically
        for i in 3..=6 {
            created.tracks.insert(
                0,
                ProjectTrack {
                    id: format!("v_{i}"),
                    name: format!("V{i}"),
                    kind: "video".into(),
                    muted: i == 4,
                    solo: false,
                    locked: i == 5,
                    visible: i != 6,
                },
            );
        }
        for i in 3..=5 {
            created.tracks.push(ProjectTrack {
                id: format!("a_{i}"),
                name: format!("A{i}"),
                kind: "audio".into(),
                muted: i == 5,
                solo: i == 3,
                locked: false,
                visible: true,
            });
        }

        let saved = save_project_in(&dir, created).unwrap();
        let reloaded = load_project_in(&dir, &saved.file_path).unwrap();
        assert_eq!(reloaded.tracks.len(), 11);
        assert_eq!(reloaded.tracks.iter().filter(|t| t.kind == "video").count(), 6);
        assert_eq!(reloaded.tracks.iter().filter(|t| t.kind == "audio").count(), 5);
        assert!(reloaded.tracks.iter().find(|t| t.id == "v_4").unwrap().muted);
        assert!(reloaded.tracks.iter().find(|t| t.id == "v_5").unwrap().locked);
        assert!(!reloaded.tracks.iter().find(|t| t.id == "v_6").unwrap().visible);
        assert!(reloaded.tracks.iter().find(|t| t.id == "a_3").unwrap().solo);

        let recent = list_recent_projects_in(&dir);
        assert_eq!(recent.len(), 1);
        assert_eq!(recent[0].name, "My Edit");
        assert!(recent[0].exists);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn remove_from_recent_keeps_file_and_missing_file_is_flagged() {
        let dir = temp_test_dir("remove_missing");
        let created =
            create_project_in(&dir, "Keep Me".into(), "9:16".into(), 24.0, "professional".into(), false)
                .unwrap();
        let path = created.file_path.clone();

        remove_recent_in(&dir, &path).unwrap();
        assert!(list_recent_projects_in(&dir).is_empty());
        assert!(Path::new(&path).exists(), "remove_recent must never delete project file");

        // Re-open adds it back to recent
        let _ = load_project_in(&dir, &path).unwrap();
        assert_eq!(list_recent_projects_in(&dir).len(), 1);

        // Simulate moved/missing file
        fs::remove_file(&path).unwrap();
        let recent = list_recent_projects_in(&dir);
        assert_eq!(recent.len(), 1);
        assert!(!recent[0].exists);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_and_delete_project_work_explicitly() {
        let dir = temp_test_dir("rename_delete");
        let created =
            create_project_in(&dir, "Old Name".into(), "1:1".into(), 60.0, "performance".into(), true)
                .unwrap();
        let path = created.file_path.clone();

        let renamed = rename_project_in(&dir, &path, "New Name").unwrap();
        assert_eq!(renamed.name, "New Name");
        assert_eq!(list_recent_projects_in(&dir)[0].name, "New Name");

        delete_project_in(&dir, &path).unwrap();
        assert!(!Path::new(&path).exists());
        assert!(list_recent_projects_in(&dir).is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn atomic_save_rejects_stale_revisions_and_tracks_timeline_duration() {
        let dir = temp_test_dir("revision_duration");
        let mut proj =
            create_project_in(&dir, "Rev Test".into(), "16:9".into(), 30.0, "performance".into(), true)
                .unwrap();
        assert_eq!(proj.revision, 1);

        // Save revision 2 with a 10-second clip (352,800,000 ticks)
        proj.revision = 2;
        proj.clips.push(serde_json::json!({
            "id": "c1",
            "startTicks": 35_280_000_i64,
            "durationTicks": 352_800_000_i64
        }));
        let saved_v2 = save_project_in(&dir, proj.clone()).unwrap();
        assert_eq!(saved_v2.revision, 2);

        let recent = list_recent_projects_in(&dir);
        assert_eq!(recent[0].timeline_duration_ticks, 388_080_000);

        // Stale revision 1 must be rejected so older saves cannot overwrite newer edits
        let mut stale = saved_v2.clone();
        stale.revision = 1;
        let err = save_project_in(&dir, stale).unwrap_err();
        assert!(err.contains("Stale save rejected"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn crash_recovery_restores_valid_backup_when_primary_is_corrupted() {
        let dir = temp_test_dir("crash_recovery");
        let mut proj =
            create_project_in(&dir, "Recovery Test".into(), "16:9".into(), 30.0, "performance".into(), true)
                .unwrap();

        // Save revision 2 (creates .bak of rev 1), then revision 3 (creates .bak of rev 2)
        proj.revision = 2;
        proj.name = "Valid Rev 2".into();
        let saved_v2 = save_project_in(&dir, proj).unwrap();

        let mut rev3 = saved_v2.clone();
        rev3.revision = 3;
        rev3.name = "Valid Rev 3".into();
        let saved_v3 = save_project_in(&dir, rev3).unwrap();

        // Simulate power loss / truncated write corrupting the primary file
        fs::write(&saved_v3.file_path, "{ \"corrupted_json\": ").unwrap();

        // Loading must recover automatically from `.bak` (Valid Rev 2) and repair primary file
        let recovered = load_project_in(&dir, &saved_v3.file_path).unwrap();
        assert!(recovered.recovered_from_backup);
        assert_eq!(recovered.name, "Valid Rev 2");
        assert_eq!(recovered.revision, 2);

        // Subsequent load succeeds cleanly without backup fallback
        let clean = load_project_in(&dir, &saved_v3.file_path).unwrap();
        assert!(!clean.recovered_from_backup);
        assert_eq!(clean.name, "Valid Rev 2");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rapid_sequential_saves_never_corrupt_project_file() {
        let dir = temp_test_dir("rapid_saves");
        let mut proj =
            create_project_in(&dir, "Rapid Edit".into(), "16:9".into(), 60.0, "performance".into(), true)
                .unwrap();
        for rev in 2..=15 {
            proj.revision = rev;
            proj.playhead_ticks = (rev as i64) * 588_000;
            proj = save_project_in(&dir, proj).unwrap();
        }
        let reloaded = load_project_in(&dir, &proj.file_path).unwrap();
        assert_eq!(reloaded.revision, 15);
        assert_eq!(reloaded.playhead_ticks, 15 * 588_000);
        assert!(!reloaded.recovered_from_backup);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn pixels_per_second_preserves_fractional_and_legacy_integer_json() {
        let dir = temp_test_dir("fractional_pps");
        let mut proj =
            create_project_in(&dir, "Long Timeline".into(), "16:9".into(), 30.0, "balanced".into(), true)
                .unwrap();
        proj.revision = 2;
        proj.pixels_per_second = 0.25;
        let saved = save_project_in(&dir, proj).unwrap();
        let reloaded = load_project_in(&dir, &saved.file_path).unwrap();
        assert!((reloaded.pixels_per_second - 0.25).abs() < 1e-6);

        // Legacy integer JSON must still deserialize cleanly
        let raw = fs::read_to_string(&saved.file_path).unwrap();
        let legacy = raw.replace("0.25", "40");
        fs::write(&saved.file_path, legacy).unwrap();
        let legacy_loaded = load_project_in(&dir, &saved.file_path).unwrap();
        assert!((legacy_loaded.pixels_per_second - 40.0).abs() < 1e-6);

        let _ = fs::remove_dir_all(&dir);
    }
}
