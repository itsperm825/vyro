use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Instant, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const PROXY_SCHEMA_VERSION: u32 = 1;
const DEFAULT_PROXY_DIR: &str = r"D:\VyroDev\cache\proxies";

static ACTIVE_PROXY_PID: AtomicU32 = AtomicU32::new(0);
static PROXY_CANCEL_FLAG: AtomicBool = AtomicBool::new(false);

fn ffmpeg_path() -> &'static str {
    let p = r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe";
    if Path::new(p).exists() { p } else { "ffmpeg" }
}

fn ffprobe_path() -> &'static str {
    let p = r"D:\VyroDev\tools\ffmpeg\bin\ffprobe.exe";
    if Path::new(p).exists() { p } else { "ffprobe" }
}

pub fn default_proxy_dir() -> PathBuf {
    let p = PathBuf::from(DEFAULT_PROXY_DIR);
    let _ = fs::create_dir_all(&p);
    p
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyProgressEvent {
    pub asset_id: String,
    pub percent: f64,
    pub encoder: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyRequest {
    pub asset_id: Option<String>,
    pub source_path: String,
    pub target_height: u32,
    pub encoder_mode: String, // "auto" | "qsv" | "cpu"
    pub output_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyResult {
    pub proxy_key: String,
    pub proxy_path: String,
    pub target_height: u32,
    pub encoder_used: String,
    pub used_cpu_fallback: bool,
    pub reused_existing: bool,
    pub file_size_bytes: u64,
    pub duration_seconds: f64,
    pub elapsed_ms: u64,
}

fn fnv1a_64_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

/// Deterministic identity derived from source path, size, mtime, target height, and schema version.
pub fn compute_proxy_key(source_path: &Path, target_height: u32) -> Result<String, String> {
    let meta = fs::metadata(source_path)
        .map_err(|e| format!("Source media not accessible ({}): {e}", source_path.display()))?;
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let norm = source_path.to_string_lossy().to_lowercase();
    let payload = format!("{norm}|{}|{mtime_ms}|{target_height}|v{PROXY_SCHEMA_VERSION}", meta.len());
    Ok(format!("prx_{}_{}", target_height, fnv1a_64_hex(&payload)))
}

fn validate_target_height(h: u32) -> Result<u32, String> {
    match h {
        360 | 540 | 720 | 1080 => Ok(h),
        _ => Err(format!("Unsupported proxy resolution: {h}p (expected 360, 540, 720, or 1080)")),
    }
}

/// Probes duration in seconds and confirms at least one video stream exists.
fn probe_video_duration(path: &Path) -> Result<f64, String> {
    let mut cmd = Command::new(ffprobe_path());
    cmd.args([
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "format=duration:stream=codec_name",
        "-of",
        "json",
    ])
    .arg(path)
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd.output().map_err(|e| format!("ffprobe failed: {e}"))?;
    if !out.status.success() {
        return Err("ffprobe could not read media streams".into());
    }
    let json: serde_json::Value =
        serde_json::from_slice(&out.stdout).map_err(|e| format!("ffprobe JSON error: {e}"))?;
    let streams = json.get("streams").and_then(|v| v.as_array());
    if streams.map(|s| s.is_empty()).unwrap_or(true) {
        return Err("No valid video stream found".into());
    }
    let dur = json
        .get("format")
        .and_then(|f| f.get("duration"))
        .and_then(|d| d.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);
    if dur <= 0.0 {
        return Err("Invalid media duration (<= 0s)".into());
    }
    Ok(dur)
}

pub fn cancel_active_proxy() {
    PROXY_CANCEL_FLAG.store(true, Ordering::SeqCst);
    let pid = ACTIVE_PROXY_PID.swap(0, Ordering::SeqCst);
    if pid > 0 {
        #[cfg(windows)]
        {
            let mut cmd = Command::new("taskkill");
            cmd.args(["/F", "/PID", &pid.to_string(), "/T"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW);
            let _ = cmd.status();
        }
    }
}

pub fn remove_proxy_file_safe(proxy_path: &str, allowed_dir: Option<&str>) -> Result<(), String> {
    let p = Path::new(proxy_path);
    if !p.exists() {
        return Ok(());
    }
    // Canonical path safety check: target MUST reside inside the approved proxy directory
    // AND match the managed `prx_*.mp4` naming convention.
    let base_dir = allowed_dir
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_proxy_dir);
    let canon_dir = fs::canonicalize(&base_dir)
        .map_err(|e| format!("Approved proxy directory inaccessible: {e}"))?;
    let canon_file = fs::canonicalize(p)
        .map_err(|e| format!("Proxy path inaccessible: {e}"))?;
    if !canon_file.starts_with(&canon_dir) {
        return Err("Refusing to remove file outside the approved proxy directory".into());
    }
    let fname = canon_file.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if !fname.starts_with("prx_") || !fname.ends_with(".mp4") {
        return Err("Refusing to remove file that is not a managed VYRO proxy file".into());
    }
    fs::remove_file(&canon_file).map_err(|e| format!("Failed to remove proxy file: {e}"))
}

fn run_proxy_encode<F>(
    source: &Path,
    temp_out: &Path,
    target_height: u32,
    use_qsv: bool,
    source_dur_sec: f64,
    asset_id: &str,
    start: Instant,
    on_progress: &mut F,
) -> Result<(), String>
where
    F: FnMut(ProxyProgressEvent),
{
    if PROXY_CANCEL_FLAG.load(Ordering::SeqCst) {
        return Err("Proxy generation cancelled".into());
    }
    let scale_filter = format!(
        "scale='if(gt(ih,{target_height}),-2,trunc(iw/2)*2)':'if(gt(ih,{target_height}),{target_height},trunc(ih/2)*2)'"
    );
    let bitrate = match target_height {
        360 => "1200k",
        540 => "2000k",
        720 => "3500k",
        _ => "6000k",
    };
    let encoder_label = if use_qsv { "h264_qsv" } else { "libx264" };

    let mut cmd = Command::new(ffmpeg_path());
    cmd.args(["-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-i"])
        .arg(source)
        .args(["-vf", &scale_filter, "-g", "15", "-keyint_min", "15", "-bf", "0"]);

    if use_qsv {
        cmd.args(["-c:v", "h264_qsv", "-b:v", bitrate, "-pix_fmt", "nv12"]);
    } else {
        cmd.args([
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "26",
            "-pix_fmt",
            "yuv420p",
        ]);
    }

    cmd.args(["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"])
        .arg(temp_out)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn FFmpeg for proxy: {e}"))?;
    ACTIVE_PROXY_PID.store(child.id(), Ordering::SeqCst);

    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            if PROXY_CANCEL_FLAG.load(Ordering::SeqCst) {
                break;
            }
            if let Some(val) = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms=")) {
                if let Ok(us) = val.trim().parse::<f64>() {
                    let sec = us / 1_000_000.0;
                    let pct = if source_dur_sec > 0.0 {
                        (sec / source_dur_sec * 100.0).clamp(0.0, 99.5)
                    } else {
                        0.0
                    };
                    on_progress(ProxyProgressEvent {
                        asset_id: asset_id.to_string(),
                        percent: pct,
                        encoder: encoder_label.to_string(),
                        elapsed_ms: start.elapsed().as_millis() as u64,
                    });
                }
            }
        }
    }

    let output = child.wait_with_output();
    ACTIVE_PROXY_PID.store(0, Ordering::SeqCst);

    if PROXY_CANCEL_FLAG.load(Ordering::SeqCst) {
        let _ = fs::remove_file(temp_out);
        return Err("Proxy generation cancelled".into());
    }

    let out = output.map_err(|e| format!("FFmpeg wait failed: {e}"))?;
    if !out.status.success() {
        let _ = fs::remove_file(temp_out);
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("FFmpeg proxy encode failed: {}", err.trim()));
    }
    on_progress(ProxyProgressEvent {
        asset_id: asset_id.to_string(),
        percent: 100.0,
        encoder: encoder_label.to_string(),
        elapsed_ms: start.elapsed().as_millis() as u64,
    });
    Ok(())
}

pub fn generate_proxy_sync(req: ProxyRequest) -> Result<ProxyResult, String> {
    let mut noop = |_ev: ProxyProgressEvent| {};
    generate_proxy_with_progress(req, &mut noop)
}

pub fn generate_proxy_with_progress<F>(
    req: ProxyRequest,
    on_progress: &mut F,
) -> Result<ProxyResult, String>
where
    F: FnMut(ProxyProgressEvent),
{
    let start = Instant::now();
    PROXY_CANCEL_FLAG.store(false, Ordering::SeqCst);
    let asset_id = req.asset_id.clone().unwrap_or_default();

    let target_height = validate_target_height(req.target_height)?;
    let source = PathBuf::from(&req.source_path);
    if !source.exists() {
        return Err(format!("Source media missing: {}", req.source_path));
    }

    let source_dur = probe_video_duration(&source)?;
    let key = compute_proxy_key(&source, target_height)?;
    let out_dir = req
        .output_dir
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_proxy_dir);
    fs::create_dir_all(&out_dir).map_err(|e| format!("Failed to create proxy dir: {e}"))?;

    let final_path = out_dir.join(format!("{key}.mp4"));
    if final_path == source {
        return Err("Proxy output path cannot overwrite source media".into());
    }

    // Reuse valid existing proxy if integrity & duration match
    if final_path.exists() {
        if let (Ok(meta), Ok(p_dur)) = (fs::metadata(&final_path), probe_video_duration(&final_path)) {
            if meta.len() > 0 && (p_dur - source_dur).abs() <= 0.5 {
                return Ok(ProxyResult {
                    proxy_key: key,
                    proxy_path: final_path.to_string_lossy().to_string(),
                    target_height,
                    encoder_used: "cached".into(),
                    used_cpu_fallback: false,
                    reused_existing: true,
                    file_size_bytes: meta.len(),
                    duration_seconds: p_dur,
                    elapsed_ms: start.elapsed().as_millis() as u64,
                });
            }
        }
        // Stale or corrupted proxy -> remove before regenerating
        let _ = fs::remove_file(&final_path);
    }

    let temp_path = out_dir.join(format!("{key}.part.mp4"));
    let _ = fs::remove_file(&temp_path);

    let want_qsv = req.encoder_mode != "cpu";
    let mut used_cpu_fallback = false;
    let encoder_used: String;

    if want_qsv {
        match run_proxy_encode(
            &source,
            &temp_path,
            target_height,
            true,
            source_dur,
            &asset_id,
            start,
            on_progress,
        ) {
            Ok(()) => {
                encoder_used = "h264_qsv".into();
            }
            Err(e) if req.encoder_mode == "auto" && !PROXY_CANCEL_FLAG.load(Ordering::SeqCst) => {
                let _ = e;
                used_cpu_fallback = true;
                run_proxy_encode(
                    &source,
                    &temp_path,
                    target_height,
                    false,
                    source_dur,
                    &asset_id,
                    start,
                    on_progress,
                )?;
                encoder_used = "libx264".into();
            }
            Err(e) => return Err(e),
        }
    } else {
        run_proxy_encode(
            &source,
            &temp_path,
            target_height,
            false,
            source_dur,
            &asset_id,
            start,
            on_progress,
        )?;
        encoder_used = "libx264".into();
    }

    // Validate temp file before atomic publication
    let proxy_dur = probe_video_duration(&temp_path).map_err(|e| {
        let _ = fs::remove_file(&temp_path);
        format!("Generated proxy failed validation: {e}")
    })?;
    if (proxy_dur - source_dur).abs() > 0.75 {
        let _ = fs::remove_file(&temp_path);
        return Err(format!(
            "Proxy duration mismatch (source={source_dur:.2}s, proxy={proxy_dur:.2}s)"
        ));
    }

    fs::rename(&temp_path, &final_path).map_err(|e| {
        let _ = fs::remove_file(&temp_path);
        format!("Failed to publish proxy atomically: {e}")
    })?;

    let size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
    Ok(ProxyResult {
        proxy_key: key,
        proxy_path: final_path.to_string_lossy().to_string(),
        target_height,
        encoder_used,
        used_cpu_fallback,
        reused_existing: false,
        file_size_bytes: size,
        duration_seconds: proxy_dur,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_reuses_validates_and_safely_removes_real_short_gop_proxy() {
        let src = PathBuf::from(r"D:\VyroDev\cache\temp\vyro-validation-media\scene_main_30fps.mp4");
        if !src.exists() {
            return;
        }
        let temp_dir = std::env::temp_dir().join(format!("vyro_proxy_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let req = ProxyRequest {
            asset_id: Some("test_asset".into()),
            source_path: src.to_string_lossy().to_string(),
            target_height: 720,
            encoder_mode: "auto".into(),
            output_dir: Some(temp_dir.to_string_lossy().to_string()),
        };

        // 1. Real proxy generation
        let first = generate_proxy_sync(req.clone()).expect("proxy generation should succeed");
        assert!(Path::new(&first.proxy_path).exists());
        assert!(first.file_size_bytes > 0);
        assert!(!first.reused_existing);
        assert!(first.duration_seconds > 0.0);

        // 2. Reuse valid existing proxy
        let second = generate_proxy_sync(req).expect("proxy reuse should succeed");
        assert!(second.reused_existing);
        assert_eq!(second.proxy_key, first.proxy_key);

        // 3. Canonical-path guard refuses deleting a prx_*.mp4 OUTSIDE the approved directory
        let outside_dir = std::env::temp_dir().join(format!("vyro_outside_{}", std::process::id()));
        fs::create_dir_all(&outside_dir).unwrap();
        let spoof = outside_dir.join("prx_720_spoof.mp4");
        fs::write(&spoof, b"not-managed").unwrap();
        assert!(remove_proxy_file_safe(
            &spoof.to_string_lossy(),
            Some(&temp_dir.to_string_lossy())
        )
        .is_err());
        assert!(spoof.exists());
        let _ = fs::remove_dir_all(&outside_dir);

        // 4. Safe removal deletes managed proxy inside approved dir ONLY and never touches source
        remove_proxy_file_safe(&first.proxy_path, Some(&temp_dir.to_string_lossy()))
            .expect("safe remove should succeed");
        assert!(!Path::new(&first.proxy_path).exists());
        assert!(src.exists());

        // 5. Guard refuses deleting non-proxy files
        assert!(remove_proxy_file_safe(&src.to_string_lossy(), Some(&temp_dir.to_string_lossy())).is_err());

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
