use crate::media::{import_media_batch, MediaAsset};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const ASSET_REGISTRY_SCHEMA_VERSION: u32 = 1;

static REGISTRY_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn reg_lock() -> &'static Mutex<()> {
    REGISTRY_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetMetadataEntry {
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub library_kind: Option<String>, // "stock_video" | "music" | "sfx" | "vyro_sound" | "local"
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub creator: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub license_name: Option<String>,
    #[serde(default = "default_not_checked")]
    pub license_status: String, // "verified" | "unknown" | "potential_match" | "not_checked"
    #[serde(default)]
    pub bpm: Option<u32>,
    #[serde(default)]
    pub mood: Option<String>,
    #[serde(default)]
    pub collection_id: Option<String>,
}

fn default_not_checked() -> String {
    "not_checked".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrandAssetEntry {
    pub id: String,
    pub kind: String, // "logo" | "font" | "color" | "media"
    pub name: String,
    pub value: String, // local file path or hex color code
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetCollection {
    pub id: String,
    pub name: String,
    pub asset_ids: Vec<String>,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetRegistryData {
    #[serde(default = "default_schema")]
    pub schema_version: u32,
    #[serde(default)]
    pub favorites: Vec<String>,
    #[serde(default)]
    pub asset_meta: HashMap<String, AssetMetadataEntry>,
    #[serde(default)]
    pub brand_assets: Vec<BrandAssetEntry>,
    #[serde(default)]
    pub collections: Vec<AssetCollection>,
    #[serde(default)]
    pub custom_music_categories: Vec<String>,
    #[serde(default)]
    pub custom_sfx_categories: Vec<String>,
}

fn default_schema() -> u32 {
    ASSET_REGISTRY_SCHEMA_VERSION
}

impl Default for AssetRegistryData {
    fn default() -> Self {
        Self {
            schema_version: ASSET_REGISTRY_SCHEMA_VERSION,
            favorites: Vec::new(),
            asset_meta: HashMap::new(),
            brand_assets: Vec::new(),
            collections: Vec::new(),
            custom_music_categories: Vec::new(),
            custom_sfx_categories: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceEntry {
    pub name: String,
    pub file_path: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
    pub kind: String,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn default_library_dir() -> PathBuf {
    let preferred = PathBuf::from(r"D:\VyroDev\media\library");
    if fs::create_dir_all(&preferred).is_ok() {
        return preferred;
    }
    let fallback = std::env::temp_dir().join("vyro-library");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

fn registry_file_in(dir: &Path) -> PathBuf {
    dir.join("asset-registry.json")
}

pub fn load_registry_in(dir: &Path) -> AssetRegistryData {
    let path = registry_file_in(dir);
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(data) = serde_json::from_str::<AssetRegistryData>(&raw) {
            return data;
        }
    }
    AssetRegistryData::default()
}

pub fn save_registry_in(dir: &Path, mut data: AssetRegistryData) -> Result<AssetRegistryData, String> {
    let _guard = reg_lock()
        .lock()
        .map_err(|_| "Asset registry lock poisoned.".to_string())?;
    fs::create_dir_all(dir).map_err(|e| format!("Cannot create library dir: {e}"))?;
    data.schema_version = ASSET_REGISTRY_SCHEMA_VERSION;

    let target = registry_file_in(dir);
    let tmp = dir.join(format!(".asset-registry.tmp.{}.json", now_ms()));
    let json = serde_json::to_string_pretty(&data)
        .map_err(|e| format!("Failed to serialize asset registry: {e}"))?;

    {
        let mut f = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp)
            .map_err(|e| format!("Failed to open temp registry: {e}"))?;
        f.write_all(json.as_bytes())
            .map_err(|e| format!("Failed to write temp registry: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Failed to flush temp registry: {e}"))?;
    }

    if fs::rename(&tmp, &target).is_err() {
        if target.exists() {
            let _ = fs::remove_file(&target);
        }
        fs::rename(&tmp, &target).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!("Failed to finalize asset registry save: {e}")
        })?;
    }

    Ok(data)
}

fn ensure_space_dir(sub: &str) -> PathBuf {
    let preferred = PathBuf::from(r"D:\VyroDev\media").join(sub);
    if fs::create_dir_all(&preferred).is_ok() {
        return preferred;
    }
    let fallback = std::env::temp_dir().join("vyro-media").join(sub);
    let _ = fs::create_dir_all(&fallback);
    fallback
}

pub fn list_space_entries(space_kind: &str) -> Vec<SpaceEntry> {
    let (dir, only_ext) = match space_kind {
        "projects" => (ensure_space_dir("projects"), Some(".vyro.json")),
        "backups" => (ensure_space_dir("projects"), Some(".bak")),
        "exports" => (ensure_space_dir("exports"), None),
        "shared" => (ensure_space_dir("shared"), None),
        _ => (ensure_space_dir("library"), None),
    };

    let Ok(rd) = fs::read_dir(&dir) else {
        return Vec::new();
    };

    let mut entries = Vec::new();
    for item in rd.flatten() {
        let path = item.path();
        if !path.is_file() {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        if let Some(ext) = only_ext {
            if !name.to_ascii_lowercase().ends_with(ext) {
                continue;
            }
        }
        let meta = match item.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        entries.push(SpaceEntry {
            name,
            file_path: path.to_string_lossy().to_string(),
            size_bytes: meta.len(),
            modified_ms,
            kind: space_kind.to_string(),
        });
    }

    entries.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    entries
}

pub fn extract_audio_to_library(
    video_path: &str,
    low_memory_mode: bool,
) -> Result<MediaAsset, String> {
    let src = Path::new(video_path);
    if !src.exists() {
        return Err(format!("Source video does not exist: {video_path}"));
    }

    let out_dir = ensure_space_dir("extracted");
    let stem = src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("extracted")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(48)
        .collect::<String>();
    let out_path = out_dir.join(format!("{stem}_audio_{}.m4a", now_ms() % 1_000_000));
    let out_str = out_path.to_string_lossy().to_string();

    let ffmpeg = if Path::new(r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe").exists() {
        r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe"
    } else {
        "ffmpeg"
    };

    let mut cmd = Command::new(ffmpeg);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let status = cmd
        .args([
            "-y",
            "-i",
            video_path,
            "-vn",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            &out_str,
        ])
        .status()
        .map_err(|e| format!("Failed to invoke FFmpeg for audio extraction: {e}"))?;

    if !status.success() || !out_path.exists() {
        return Err("FFmpeg could not extract an audio track from this video.".into());
    }

    let res = import_media_batch(vec![out_str], low_memory_mode)?;
    if let Some(asset) = res.imported.into_iter().next() {
        Ok(asset)
    } else if let Some(err) = res.failed.into_iter().next() {
        Err(format!("Extracted audio could not be indexed: {}", err.reason))
    } else {
        Err("Audio extraction produced no readable output.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asset_registry_persists_favorites_metadata_brand_assets_and_collections() {
        let dir = std::env::temp_dir().join(format!("vyro_asset_reg_test_{}", now_ms()));
        let _ = fs::remove_dir_all(&dir);

        let mut data = AssetRegistryData::default();
        data.favorites.push("asset_1".into());
        data.asset_meta.insert(
            "asset_1".into(),
            AssetMetadataEntry {
                category: Some("Vlog".into()),
                library_kind: Some("music".into()),
                tags: vec!["upbeat".into()],
                creator: Some("VYRO Studio".into()),
                source: Some("Local License File".into()),
                license_name: Some("CC-BY 4.0".into()),
                license_status: "verified".into(),
                bpm: Some(120),
                mood: Some("Bright".into()),
                collection_id: Some("col_1".into()),
            },
        );
        data.brand_assets.push(BrandAssetEntry {
            id: "br_1".into(),
            kind: "color".into(),
            name: "VYRO Cyan".into(),
            value: "#0ea5e9".into(),
            created_at_ms: 1,
        });
        data.collections.push(AssetCollection {
            id: "col_1".into(),
            name: "Intro Pack".into(),
            asset_ids: vec!["asset_1".into()],
            created_at_ms: 1,
        });

        save_registry_in(&dir, data).unwrap();
        let reloaded = load_registry_in(&dir);

        assert_eq!(reloaded.favorites, vec!["asset_1"]);
        assert_eq!(
            reloaded.asset_meta.get("asset_1").unwrap().license_status,
            "verified"
        );
        assert_eq!(reloaded.asset_meta.get("asset_1").unwrap().bpm, Some(120));
        assert_eq!(reloaded.brand_assets[0].value, "#0ea5e9");
        assert_eq!(reloaded.collections[0].name, "Intro Pack");

        let _ = fs::remove_dir_all(&dir);
    }
}
