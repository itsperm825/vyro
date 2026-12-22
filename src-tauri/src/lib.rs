pub mod asset_library;
pub mod brand;
pub mod export;
pub mod hardware;
pub mod media;
pub mod media_server;
pub mod projects;
pub mod proxy;
pub mod startup_log;
pub mod timebase;

use brand::{get_brand, BrandIdentity};
use hardware::{collect_diagnostics, SystemDiagnostics};
use tauri::{Emitter, Manager};
use media::{clear_cache, get_cache_stats, import_media_batch, CacheStats, ImportMediaResult};
use projects::{
    create_project_in, default_projects_dir, delete_project_in, list_recent_projects_in,
    load_project_in, remove_recent_in, rename_project_in, reveal_project_location, save_project_in,
    ProjectFileData, ProjectSummary,
};

#[tauri::command]
fn get_brand_identity() -> BrandIdentity {
    get_brand()
}

#[tauri::command]
fn get_system_diagnostics() -> Result<SystemDiagnostics, String> {
    Ok(collect_diagnostics())
}

#[tauri::command]
async fn import_media_files(
    paths: Vec<String>,
    low_memory_mode: bool,
) -> Result<ImportMediaResult, String> {
    tauri::async_runtime::spawn_blocking(move || import_media_batch(paths, low_memory_mode))
        .await
        .map_err(|e| format!("Media import task failed: {e}"))?
}

#[tauri::command]
fn get_thumbnail_cache_stats() -> CacheStats {
    get_cache_stats()
}

#[tauri::command]
fn clear_thumbnail_cache() -> Result<usize, String> {
    clear_cache()
}

#[tauri::command]
fn list_recent_projects() -> Vec<ProjectSummary> {
    list_recent_projects_in(&default_projects_dir())
}

#[tauri::command]
fn create_project_file(
    name: String,
    aspect_ratio: String,
    fps: f64,
    editing_profile: String,
    low_memory_mode: bool,
) -> Result<ProjectFileData, String> {
    create_project_in(
        &default_projects_dir(),
        name,
        aspect_ratio,
        fps,
        editing_profile,
        low_memory_mode,
    )
}

#[tauri::command]
fn save_project_file(data: ProjectFileData) -> Result<ProjectFileData, String> {
    save_project_in(&default_projects_dir(), data)
}

#[tauri::command]
fn load_project_file(file_path: String) -> Result<ProjectFileData, String> {
    load_project_in(&default_projects_dir(), &file_path)
}

#[tauri::command]
fn rename_project_file(file_path: String, new_name: String) -> Result<ProjectSummary, String> {
    rename_project_in(&default_projects_dir(), &file_path, &new_name)
}

#[tauri::command]
fn remove_recent_project(file_path: String) -> Result<(), String> {
    remove_recent_in(&default_projects_dir(), &file_path)
}

#[tauri::command]
fn delete_project_file(file_path: String) -> Result<(), String> {
    delete_project_in(&default_projects_dir(), &file_path)
}

#[tauri::command]
fn open_project_location(file_path: String) -> Result<(), String> {
    reveal_project_location(&file_path)
}

#[tauri::command]
fn register_media_stream_url(file_path: String) -> Result<String, String> {
    media_server::register_media_file(&file_path)
}

#[tauri::command]
async fn generate_preview_fallback(file_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        media_server::generate_preview_fallback_file(&file_path)
    })
    .await
    .map_err(|e| format!("Preview fallback task failed: {e}"))?
}

#[tauri::command]
fn load_asset_registry() -> asset_library::AssetRegistryData {
    asset_library::load_registry_in(&asset_library::default_library_dir())
}

#[tauri::command]
fn save_asset_registry(
    data: asset_library::AssetRegistryData,
) -> Result<asset_library::AssetRegistryData, String> {
    asset_library::save_registry_in(&asset_library::default_library_dir(), data)
}

#[tauri::command]
fn list_space_entries(space_kind: String) -> Vec<asset_library::SpaceEntry> {
    asset_library::list_space_entries(&space_kind)
}

#[tauri::command]
async fn extract_audio_from_video(
    video_path: String,
    low_memory_mode: bool,
) -> Result<media::MediaAsset, String> {
    tauri::async_runtime::spawn_blocking(move || {
        asset_library::extract_audio_to_library(&video_path, low_memory_mode)
    })
    .await
    .map_err(|e| format!("Audio extraction task failed: {e}"))?
}

#[tauri::command]
async fn export_timeline_video(
    app: tauri::AppHandle,
    request: export::ExportRequest,
) -> Result<export::ExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        export::execute_export(request, |progress| {
            let _ = app.emit("export:progress", progress);
        })
    })
    .await
    .map_err(|e| format!("Export task panicked: {e}"))?
}

#[tauri::command]
fn cancel_timeline_export() {
    export::cancel_active_export();
}

#[tauri::command]
async fn export_cover_frame(
    source_path: String,
    seek_seconds: f64,
    output_path: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        export::export_cover_image(&source_path, seek_seconds, &output_path)
    })
    .await
    .map_err(|e| format!("Cover export task panicked: {e}"))?
}

#[tauri::command]
async fn generate_proxy_media(
    app: tauri::AppHandle,
    request: proxy::ProxyRequest,
) -> Result<proxy::ProxyResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut emit_progress = |ev: proxy::ProxyProgressEvent| {
            let _ = app.emit("proxy:progress", ev);
        };
        proxy::generate_proxy_with_progress(request, &mut emit_progress)
    })
    .await
    .map_err(|e| format!("Proxy task failed: {e}"))?
}

#[tauri::command]
fn cancel_proxy_generation() {
    proxy::cancel_active_proxy();
}

#[tauri::command]
fn remove_proxy_file(proxy_path: String, allowed_dir: Option<String>) -> Result<(), String> {
    proxy::remove_proxy_file_safe(&proxy_path, allowed_dir.as_deref())
}

#[tauri::command]
fn log_frontend_event(stage: String, message: String) {
    startup_log::log_line(&format!("FE:{stage}"), &message);
}

#[tauri::command]
fn get_dev_validation_stage() -> Option<String> {
    if cfg!(debug_assertions) {
        std::env::var("VYRO_VALIDATE_STAGE").ok().filter(|s| !s.is_empty())
    } else {
        None
    }
}

#[tauri::command]
fn write_dev_validation_report(json: String) -> Result<(), String> {
    if cfg!(debug_assertions) {
        std::fs::write(r"D:\VyroDev\cache\temp\phase1c-validation-report.json", json)
            .map_err(|e| format!("Failed writing validation report: {e}"))
    } else {
        let _ = json;
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    startup_log::install_panic_hook();
    let cwd = std::env::current_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "<unknown>".into());
    let mode = if cfg!(debug_assertions) { "debug (devUrl)" } else { "release (embedded dist)" };
    startup_log::log_line("BOOT", &format!("Starting VYRO {} | mode={mode} | cwd={cwd}", brand::APP_VERSION));

    let ffmpeg_exists = std::path::Path::new(r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe").exists();
    let ffprobe_exists = std::path::Path::new(r"D:\VyroDev\tools\ffmpeg\bin\ffprobe.exe").exists();
    startup_log::log_line(
        "MEDIA",
        &format!("ffmpeg_exists={ffmpeg_exists}, ffprobe_exists={ffprobe_exists}"),
    );

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            startup_log::log_line(
                "TAURI",
                &format!(
                    "setup() OK | product={} | windows={}",
                    app.package_info().name,
                    app.webview_windows().len()
                ),
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_brand_identity,
            get_system_diagnostics,
            import_media_files,
            get_thumbnail_cache_stats,
            clear_thumbnail_cache,
            list_recent_projects,
            create_project_file,
            save_project_file,
            load_project_file,
            rename_project_file,
            remove_recent_project,
            delete_project_file,
            open_project_location,
            register_media_stream_url,
            generate_preview_fallback,
            load_asset_registry,
            save_asset_registry,
            list_space_entries,
            extract_audio_from_video,
            export_timeline_video,
            cancel_timeline_export,
            export_cover_frame,
            generate_proxy_media,
            cancel_proxy_generation,
            remove_proxy_file,
            log_frontend_event,
            get_dev_validation_stage,
            write_dev_validation_report
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        startup_log::log_line("FATAL", &format!("Tauri run failed: {err}"));
        std::process::exit(1);
    }
    startup_log::log_line("EXIT", "VYRO exited normally");
}
