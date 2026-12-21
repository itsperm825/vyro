use crate::timebase::{convert_rational_to_ticks, seconds_to_ticks, TICKS_PER_SECOND};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const VIDEO_EXTS: &[&str] = &["mp4", "mov", "mkv", "avi", "webm", "m4v", "mts", "ts"];
const AUDIO_EXTS: &[&str] = &["mp3", "wav", "aac", "flac", "ogg", "m4a", "wma"];
const IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "webp", "bmp", "gif"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaAsset {
    pub id: String,
    pub file_name: String,
    pub file_path: String,
    pub media_type: String,
    pub duration_ticks: i64,
    pub duration_seconds: f64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps_num: Option<i64>,
    pub fps_den: Option<i64>,
    pub video_codec: Option<String>,
    pub audio_codec: Option<String>,
    pub sample_rate: Option<u32>,
    pub audio_channels: Option<u32>,
    pub bitrate: Option<u64>,
    pub file_size_bytes: u64,
    pub has_video: bool,
    pub has_audio: bool,
    pub thumbnail_path: Option<String>,
    pub thumbnail_cached: bool,
    pub waveform_peaks: Option<Vec<f32>>,
    pub is_vfr: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportError {
    pub file_path: String,
    pub file_name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportMediaResult {
    pub imported: Vec<MediaAsset>,
    pub failed: Vec<ImportError>,
    pub cache_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub cache_dir: String,
    pub file_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Deserialize)]
struct FfprobeOutput {
    streams: Option<Vec<FfprobeStream>>,
    format: Option<FfprobeFormat>,
}

#[derive(Debug, Deserialize)]
struct FfprobeStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    avg_frame_rate: Option<String>,
    r_frame_rate: Option<String>,
    time_base: Option<String>,
    sample_rate: Option<String>,
    channels: Option<u32>,
    duration: Option<String>,
}

#[derive(Debug, Deserialize)]
struct FfprobeFormat {
    duration: Option<String>,
    bit_rate: Option<String>,
    format_name: Option<String>,
}

fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn find_tool(name: &str, fallback_path: &str) -> Option<String> {
    if hidden_command(name)
        .arg("-version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return Some(name.to_string());
    }
    if Path::new(fallback_path).exists() {
        return Some(fallback_path.to_string());
    }
    None
}

fn find_ffprobe() -> Option<String> {
    find_tool("ffprobe", r"D:\VyroDev\tools\ffmpeg\bin\ffprobe.exe")
}

fn find_ffmpeg() -> Option<String> {
    find_tool("ffmpeg", r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe")
}

pub fn thumbnail_cache_dir() -> PathBuf {
    let preferred = PathBuf::from(r"D:\VyroDev\media\cache\thumbnails");
    if fs::create_dir_all(&preferred).is_ok() {
        return preferred;
    }
    let fallback = std::env::temp_dir().join("vyro-thumbnails");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

pub fn waveform_cache_dir() -> PathBuf {
    let preferred = PathBuf::from(r"D:\VyroDev\media\cache\waveforms");
    if fs::create_dir_all(&preferred).is_ok() {
        return preferred;
    }
    let fallback = std::env::temp_dir().join("vyro-waveforms");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

/// Extracts real normalized audio amplitude peaks (0.0..=1.0) using FFmpeg PCM pipe.
/// Never synthesizes fake waveform data; returns None if extraction fails.
fn extract_waveform_peaks(
    ffmpeg: &str,
    src_path: &Path,
    cache_file: &Path,
    low_memory_mode: bool,
) -> Option<Vec<f32>> {
    if cache_file.exists() {
        if let Ok(raw) = fs::read_to_string(cache_file) {
            if let Ok(peaks) = serde_json::from_str::<Vec<f32>>(&raw) {
                if !peaks.is_empty() {
                    return Some(peaks);
                }
            }
        }
    }

    let threads = if low_memory_mode { "2" } else { "4" };
    let src = src_path.to_string_lossy().to_string();
    let output = hidden_command(ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-threads",
            threads,
            "-i",
            &src,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "4000",
            "-f",
            "s16le",
            "pipe:1",
        ])
        .output()
        .ok()?;

    if !output.status.success() || output.stdout.len() < 2 {
        return None;
    }

    let sample_count = output.stdout.len() / 2;
    let bin_count = sample_count.min(160).max(1);
    let samples_per_bin = (sample_count / bin_count).max(1);

    let mut peaks = Vec::with_capacity(bin_count);
    for bin in 0..bin_count {
        let start = bin * samples_per_bin;
        let end = if bin + 1 == bin_count {
            sample_count
        } else {
            ((bin + 1) * samples_per_bin).min(sample_count)
        };

        let mut max_abs: i32 = 0;
        for idx in start..end {
            let byte_idx = idx * 2;
            let sample = i16::from_le_bytes([output.stdout[byte_idx], output.stdout[byte_idx + 1]]);
            let abs = (sample as i32).abs();
            if abs > max_abs {
                max_abs = abs;
            }
        }
        let norm = ((max_abs as f32) / 32768.0).clamp(0.0, 1.0);
        peaks.push((norm * 1000.0).round() / 1000.0);
    }

    if let Ok(json) = serde_json::to_string(&peaks) {
        let _ = fs::write(cache_file, json);
    }
    Some(peaks)
}

/// Deterministic 64-bit FNV-1a hash (no extra crate required).
fn fnv1a_64_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in input.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn parse_rational(raw: Option<&str>) -> Option<(i64, i64)> {
    let s = raw?.trim();
    if s.is_empty() || s == "0/0" {
        return None;
    }
    let mut parts = s.split('/');
    let num: i64 = parts.next()?.parse().ok()?;
    let den: i64 = parts.next().unwrap_or("1").parse().ok()?;
    if num > 0 && den > 0 {
        Some((num, den))
    } else {
        None
    }
}

fn classify_extension(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_string_lossy().to_ascii_lowercase();
    if VIDEO_EXTS.contains(&ext.as_str()) {
        Some("video")
    } else if AUDIO_EXTS.contains(&ext.as_str()) {
        Some("audio")
    } else if IMAGE_EXTS.contains(&ext.as_str()) {
        Some("image")
    } else {
        None
    }
}

fn generate_thumbnail(
    ffmpeg: &str,
    src_path: &Path,
    dest_path: &Path,
    media_type: &str,
    duration_seconds: f64,
    low_memory_mode: bool,
) -> bool {
    let threads = if low_memory_mode { "2" } else { "4" };
    let src = src_path.to_string_lossy().to_string();
    let dst = dest_path.to_string_lossy().to_string();

    if media_type == "image" {
        let status = hidden_command(ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-threads",
                threads,
                "-i",
                &src,
                "-vf",
                "scale=320:-2:flags=fast_bilinear",
                "-frames:v",
                "1",
                "-q:v",
                "6",
                &dst,
            ])
            .status();
        return status.map(|s| s.success()).unwrap_or(false)
            && dest_path.metadata().map(|m| m.len() > 0).unwrap_or(false);
    }

    // Video thumbnail: try seeking to 10% (clamped to 0.2s..3.0s), fallback to frame 0
    let seek_secs = if duration_seconds > 1.0 {
        (duration_seconds * 0.1).clamp(0.2, 3.0)
    } else {
        0.0
    };

    let try_extract = |seek: f64| -> bool {
        let mut cmd = hidden_command(ffmpeg);
        cmd.args(["-y", "-hide_banner", "-loglevel", "error", "-threads", threads]);
        if seek > 0.0 {
            cmd.args(["-ss", &format!("{seek:.2}")]);
        }
        cmd.args([
            "-i",
            &src,
            "-vf",
            "scale=320:-2:flags=fast_bilinear",
            "-frames:v",
            "1",
            "-q:v",
            "6",
            &dst,
        ]);
        cmd.status().map(|s| s.success()).unwrap_or(false)
            && dest_path.metadata().map(|m| m.len() > 0).unwrap_or(false)
    };

    try_extract(seek_secs) || (seek_secs > 0.0 && try_extract(0.0))
}

/// Pure VFR analyzer over one or more windows of integer packet PTS values (converted to canonical ticks).
///
/// - Handles non-monotonic B-frame decode order by sorting PTS within each contiguous window.
/// - Deduplicates identical timestamps and filters invalid/corrupt negative steps.
/// - Splits seek jumps between multi-interval windows (`gap > median_delta * 6`) so multi-region
///   sampling (start, middle, end) never confuses an interval jump with a VFR frame delay.
pub fn analyze_pts_windows_for_vfr(raw_window_ticks: &[Vec<i64>]) -> Option<bool> {
    let mut all_deltas: Vec<i64> = Vec::new();
    let mut window_medians: Vec<i64> = Vec::new();
    // Minimum meaningful frame step: ~1/1000s (1000 fps ceiling) to ignore duplicate/mux jitter
    let min_valid_step = TICKS_PER_SECOND / 1_000;
    // Ignore <= 2ms container timestamp quantization jitter (e.g. Matroska 1/1000 timebase at 60/120fps)
    let min_abs_vfr_diff = ((TICKS_PER_SECOND * 2) / 1_000) as f64;

    for window in raw_window_ticks {
        if window.len() < 4 {
            continue;
        }
        let mut sorted = window.clone();
        sorted.sort_unstable();
        sorted.dedup();
        if sorted.len() < 4 {
            continue;
        }

        let raw_steps: Vec<i64> = sorted
            .windows(2)
            .map(|w| w[1] - w[0])
            .filter(|&d| d >= min_valid_step)
            .collect();
        if raw_steps.len() < 3 {
            continue;
        }

        let mut med_buf = raw_steps.clone();
        med_buf.sort_unstable();
        let median = med_buf[med_buf.len() / 2];
        let seek_gap_cutoff = median.saturating_mul(6);

        let mut clean_window_deltas: Vec<i64> = raw_steps
            .into_iter()
            .filter(|&d| d <= seek_gap_cutoff)
            .collect();

        if clean_window_deltas.len() >= 3 {
            clean_window_deltas.sort_unstable();
            window_medians.push(clean_window_deltas[clean_window_deltas.len() / 2]);
            all_deltas.extend(clean_window_deltas);
        }
    }

    if all_deltas.len() < 3 {
        return None;
    }

    // 1. Inter-window median comparison (immune to high-FPS regions producing more packets/sec than low-FPS regions)
    if window_medians.len() >= 2 {
        window_medians.sort_unstable();
        let min_med = window_medians[0] as f64;
        let max_med = window_medians[window_medians.len() - 1] as f64;
        let med_diff = max_med - min_med;
        if med_diff > min_abs_vfr_diff && (med_diff / min_med.max(1.0)) > 0.12 {
            return Some(true);
        }
    }

    // 2. Intra-file 2nd..98th percentile spread (resists isolated 1-packet mux anomalies while catching short VFR bursts)
    all_deltas.sort_unstable();
    let (low_d, high_d) = if all_deltas.len() >= 25 {
        let lo = all_deltas[all_deltas.len() / 50] as f64;
        let hi = all_deltas[(all_deltas.len() * 49) / 50] as f64;
        (lo, hi)
    } else {
        (
            all_deltas[0] as f64,
            all_deltas[all_deltas.len() - 1] as f64,
        )
    };

    let abs_diff = high_d - low_d;
    let spread = abs_diff / low_d.max(1.0);
    Some(abs_diff > min_abs_vfr_diff && spread > 0.15)
}

/// Samples packet presentation timestamps (PTS) across start, middle, and end of the video
/// in a single bounded `ffprobe` demux-only pass (no video frame decoding), converting
/// source integer `pts` via the stream's rational `time_base` (with `pts_time` fallback).
///
/// Uses absolute end timestamps (`start%end`) in `-read_intervals` on files > 30s and buckets
/// packets strictly into the requested `[start, end]` windows so backward keyframe seeks on
/// long-GOP streams never bias window density or miss the target region.
fn detect_vfr_from_pts(
    ffprobe: &str,
    path_str: &str,
    duration_seconds: f64,
    stream_tb: Option<(i64, i64)>,
) -> Option<bool> {
    let target_ranges_sec: Option<[(f64, f64); 3]> = if duration_seconds > 30.0 {
        let mid = duration_seconds * 0.5;
        let end = (duration_seconds - 3.0).max(mid + 3.0);
        Some([(0.0, 2.5), (mid, mid + 2.5), (end, end + 2.5)])
    } else if duration_seconds > 6.0 {
        let third = duration_seconds / 3.0;
        Some([
            (0.0, third),
            (third, third * 2.0),
            (third * 2.0, duration_seconds + 1.0),
        ])
    } else {
        None
    };

    let mut cmd = hidden_command(ffprobe);
    cmd.args([
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "packet=pts,pts_time",
    ]);
    if duration_seconds > 30.0 {
        if let Some(r) = target_ranges_sec {
            let iv = format!(
                "{:.2}%{:.2},{:.2}%{:.2},{:.2}%{:.2}",
                r[0].0, r[0].1, r[1].0, r[1].1, r[2].0, r[2].1
            );
            cmd.args(["-read_intervals", &iv]);
        }
    }
    cmd.args(["-of", "csv=p=0", path_str]);

    let output = cmd.output().ok()?;

    if !output.status.success() {
        return None;
    }

    let mut ticks_list: Vec<i64> = Vec::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut cols = trimmed.split(',');
        let pts_col = cols.next().unwrap_or("").trim();
        let pts_time_col = cols.next().unwrap_or("").trim();

        let tick_opt =
            if let (Some((tb_num, tb_den)), Ok(pts_int)) = (stream_tb, pts_col.parse::<i64>()) {
                convert_rational_to_ticks(pts_int, tb_num, tb_den)
            } else if let Ok(sec) = pts_time_col
                .parse::<f64>()
                .or_else(|_| pts_col.parse::<f64>())
            {
                if sec.is_finite() {
                    Some((sec * (TICKS_PER_SECOND as f64)).round() as i64)
                } else {
                    None
                }
            } else {
                None
            };

        if let Some(t) = tick_opt {
            ticks_list.push(t);
        }
    }

    if ticks_list.len() < 4 {
        return None;
    }

    let windows: Vec<Vec<i64>> = if let Some(ranges) = target_ranges_sec {
        ranges
            .iter()
            .map(|&(s, e)| {
                let lo = (s * (TICKS_PER_SECOND as f64)).round() as i64;
                let hi = (e * (TICKS_PER_SECOND as f64)).round() as i64;
                ticks_list
                    .iter()
                    .copied()
                    .filter(|&t| t >= lo && t <= hi)
                    .collect::<Vec<i64>>()
            })
            .filter(|w| w.len() >= 4)
            .collect()
    } else {
        vec![ticks_list]
    };

    analyze_pts_windows_for_vfr(&windows)
}

fn inspect_single_file(
    path_str: &str,
    ffprobe: &str,
    ffmpeg: Option<&str>,
    cache_dir: &Path,
    low_memory_mode: bool,
) -> Result<MediaAsset, ImportError> {
    let path = Path::new(path_str);
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path_str.to_string());

    let make_err = |reason: String| ImportError {
        file_path: path_str.to_string(),
        file_name: file_name.clone(),
        reason,
    };

    if !path.exists() || !path.is_file() {
        return Err(make_err("File does not exist or is not readable.".into()));
    }

    let Some(ext_kind) = classify_extension(path) else {
        return Err(make_err(
            "Unsupported file format. Supported: MP4, MOV, MKV, AVI, WebM, MP3, WAV, AAC, FLAC, PNG, JPG, WebP."
                .into(),
        ));
    };

    let meta = fs::metadata(path).map_err(|e| make_err(format!("Cannot read file metadata: {e}")))?;
    let file_size_bytes = meta.len();
    if file_size_bytes == 0 {
        return Err(make_err("File is empty (0 bytes) or corrupted.".into()));
    }

    let mtime_secs = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let output = hidden_command(ffprobe)
        .args([
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            path_str,
        ])
        .output()
        .map_err(|e| make_err(format!("Failed to run ffprobe: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let detail = if stderr.is_empty() {
            "File appears corrupted or unreadable by FFprobe.".to_string()
        } else {
            format!("FFprobe rejected file: {stderr}")
        };
        return Err(make_err(detail));
    }

    let parsed: FfprobeOutput = serde_json::from_slice(&output.stdout)
        .map_err(|e| make_err(format!("Invalid FFprobe JSON output: {e}")))?;

    let streams = parsed.streams.unwrap_or_default();
    if streams.is_empty() {
        return Err(make_err("No playable video, audio, or image streams found.".into()));
    }

    let video_stream = streams
        .iter()
        .find(|s| s.codec_type.as_deref() == Some("video"));
    let audio_stream = streams
        .iter()
        .find(|s| s.codec_type.as_deref() == Some("audio"));

    let has_video = video_stream.is_some();
    let has_audio = audio_stream.is_some();

    if !has_video && !has_audio {
        return Err(make_err("File contains neither video nor audio streams.".into()));
    }

    // Refine media type based on actual streams + extension
    let format_name = parsed
        .format
        .as_ref()
        .and_then(|f| f.format_name.as_deref())
        .unwrap_or("");
    let media_type = if ext_kind == "image" || format_name.contains("image2") || format_name.contains("_pipe") {
        "image"
    } else if has_video {
        "video"
    } else {
        "audio"
    };

    let raw_duration = parsed
        .format
        .as_ref()
        .and_then(|f| f.duration.as_deref())
        .or_else(|| video_stream.and_then(|s| s.duration.as_deref()))
        .or_else(|| audio_stream.and_then(|s| s.duration.as_deref()))
        .and_then(|d| d.parse::<f64>().ok())
        .filter(|d| d.is_finite() && *d >= 0.0);

    let (duration_seconds, duration_ticks) = if media_type == "image" {
        (5.0, 5 * TICKS_PER_SECOND)
    } else {
        let secs = raw_duration.unwrap_or(0.0);
        (secs, seconds_to_ticks(secs))
    };

    let (fps_num, fps_den, is_vfr) = if media_type == "video" {
        let avg = video_stream.and_then(|s| parse_rational(s.avg_frame_rate.as_deref()));
        let real = video_stream.and_then(|s| parse_rational(s.r_frame_rate.as_deref()));
        let stream_tb = video_stream.and_then(|s| parse_rational(s.time_base.as_deref()));
        let header_vfr = match (avg, real) {
            (Some((an, ad)), Some((rn, rd))) => {
                let a = (an as f64) / (ad as f64);
                let r = (rn as f64) / (rd as f64);
                (a - r).abs() / r.max(1.0) > 0.015
            }
            _ => false,
        };
        let pts_vfr = detect_vfr_from_pts(ffprobe, path_str, duration_seconds, stream_tb)
            .unwrap_or(false);
        let chosen = avg.or(real);
        match chosen {
            Some((n, d)) => (Some(n), Some(d), header_vfr || pts_vfr),
            None => (None, None, header_vfr || pts_vfr),
        }
    } else {
        (None, None, false)
    };

    let id = fnv1a_64_hex(&format!("{path_str}|{file_size_bytes}|{mtime_secs}"));

    // Thumbnail generation & disk cache (skipped for audio-only assets)
    let mut thumbnail_path: Option<String> = None;
    let mut thumbnail_cached = false;

    if media_type == "video" || media_type == "image" {
        let thumb_file = cache_dir.join(format!("{id}.jpg"));
        if thumb_file.exists() && thumb_file.metadata().map(|m| m.len() > 0).unwrap_or(false) {
            thumbnail_path = Some(thumb_file.to_string_lossy().to_string());
            thumbnail_cached = true;
        } else if let Some(ff) = ffmpeg {
            if generate_thumbnail(ff, path, &thumb_file, media_type, duration_seconds, low_memory_mode) {
                thumbnail_path = Some(thumb_file.to_string_lossy().to_string());
            }
        }
    }

    // Real audio waveform peaks extraction & cache (only when audio stream exists)
    let waveform_peaks = if has_audio {
        ffmpeg.and_then(|ff| {
            let wf_file = waveform_cache_dir().join(format!("{id}.json"));
            extract_waveform_peaks(ff, path, &wf_file, low_memory_mode)
        })
    } else {
        None
    };

    Ok(MediaAsset {
        id,
        file_name,
        file_path: path_str.to_string(),
        media_type: media_type.to_string(),
        duration_ticks,
        duration_seconds,
        width: video_stream.and_then(|s| s.width),
        height: video_stream.and_then(|s| s.height),
        fps_num,
        fps_den,
        video_codec: video_stream.and_then(|s| s.codec_name.clone()),
        audio_codec: audio_stream.and_then(|s| s.codec_name.clone()),
        sample_rate: audio_stream
            .and_then(|s| s.sample_rate.as_deref())
            .and_then(|r| r.parse::<u32>().ok()),
        audio_channels: audio_stream.and_then(|s| s.channels),
        bitrate: parsed
            .format
            .as_ref()
            .and_then(|f| f.bit_rate.as_deref())
            .and_then(|b| b.parse::<u64>().ok()),
        file_size_bytes,
        has_video,
        has_audio,
        thumbnail_path,
        thumbnail_cached,
        waveform_peaks,
        is_vfr,
    })
}

pub fn import_media_batch(paths: Vec<String>, low_memory_mode: bool) -> Result<ImportMediaResult, String> {
    let ffprobe = find_ffprobe()
        .ok_or_else(|| "FFprobe not found. Ensure FFmpeg is installed in PATH or D:\\VyroDev\\tools\\ffmpeg\\bin.".to_string())?;
    let ffmpeg = find_ffmpeg();
    let cache_dir = thumbnail_cache_dir();

    let mut imported = Vec::new();
    let mut failed = Vec::new();

    // Sequential processing preserves Low Memory Mode and prevents disk/RAM spikes.
    for p in paths {
        match inspect_single_file(&p, &ffprobe, ffmpeg.as_deref(), &cache_dir, low_memory_mode) {
            Ok(asset) => imported.push(asset),
            Err(err) => failed.push(err),
        }
    }

    Ok(ImportMediaResult {
        imported,
        failed,
        cache_dir: cache_dir.to_string_lossy().to_string(),
    })
}

pub fn get_cache_stats() -> CacheStats {
    let dir = thumbnail_cache_dir();
    let mut file_count = 0usize;
    let mut total_bytes = 0u64;

    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    file_count += 1;
                    total_bytes += meta.len();
                }
            }
        }
    }

    CacheStats {
        cache_dir: dir.to_string_lossy().to_string(),
        file_count,
        total_bytes,
    }
}

pub fn clear_cache() -> Result<usize, String> {
    let dir = thumbnail_cache_dir();
    let mut removed = 0usize;
    let entries = fs::read_dir(&dir).map_err(|e| format!("Cannot read cache dir: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() && fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unsupported_missing_and_corrupted_files_cleanly() {
        let tmp = std::env::temp_dir().join("vyro_media_unit_test");
        let _ = fs::create_dir_all(&tmp);

        let bad_txt = tmp.join("notes.txt");
        let corrupt_mp4 = tmp.join("corrupt.mp4");
        let missing_mp4 = tmp.join("does_not_exist.mp4");
        fs::write(&bad_txt, b"plain text").unwrap();
        fs::write(&corrupt_mp4, b"not a real mp4 header").unwrap();

        let res = import_media_batch(
            vec![
                bad_txt.to_string_lossy().to_string(),
                corrupt_mp4.to_string_lossy().to_string(),
                missing_mp4.to_string_lossy().to_string(),
            ],
            true,
        )
        .expect("batch import should not crash");

        assert!(res.imported.is_empty());
        assert_eq!(res.failed.len(), 3);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn imports_real_video_extracts_metadata_and_caches_thumbnail() {
        let Some(ffmpeg) = find_ffmpeg() else {
            return;
        };
        let tmp = std::env::temp_dir().join("vyro_media_valid_test");
        let _ = fs::create_dir_all(&tmp);
        let sample = tmp.join("sample_1080p.mp4");

        let status = hidden_command(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=640x360:rate=30:duration=2",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=2",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                sample.to_str().unwrap(),
            ])
            .status()
            .expect("ffmpeg sample generation failed");
        assert!(status.success());

        // First import: generates thumbnail
        let first = import_media_batch(vec![sample.to_string_lossy().to_string()], true)
            .expect("first import failed");
        assert_eq!(first.imported.len(), 1);
        assert!(first.failed.is_empty());
        let asset = &first.imported[0];
        assert_eq!(asset.media_type, "video");
        assert_eq!(asset.width, Some(640));
        assert_eq!(asset.height, Some(360));
        assert!(asset.has_video && asset.has_audio);
        assert!(asset.duration_ticks > 0);
        let thumb = asset.thumbnail_path.as_ref().expect("thumbnail should be generated");
        assert!(Path::new(thumb).exists());
        let peaks = asset.waveform_peaks.as_ref().expect("audio waveform peaks should be extracted");
        assert!(!peaks.is_empty());
        assert!(peaks.iter().any(|&p| p > 0.1), "440Hz sine wave should have non-zero amplitude");

        // Second import: hits thumbnail cache
        let second = import_media_batch(vec![sample.to_string_lossy().to_string()], true)
            .expect("second import failed");
        assert_eq!(second.imported.len(), 1);
        assert!(second.imported[0].thumbnail_cached);

        // Clean up test sample & its cached thumbnail/waveform
        let _ = fs::remove_file(thumb);
        let _ = fs::remove_file(waveform_cache_dir().join(format!("{}.json", asset.id)));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn vfr_analyzer_handles_out_of_order_bframes_and_multi_window_vfr() {
        // 1. Out-of-order B-frames in NTSC 30000/1001 (step = 1,177,176 ticks): CFR -> false
        let step = 1_177_176_i64;
        // Decode order: I(0), P(3), B(1), B(2), P(6), B(4), B(5), P(9), B(7), B(8)
        let bframe_decode_order = vec![
            0,
            3 * step,
            1 * step,
            2 * step,
            6 * step,
            4 * step,
            5 * step,
            9 * step,
            7 * step,
            8 * step,
        ];
        assert_eq!(
            analyze_pts_windows_for_vfr(&[bframe_decode_order]),
            Some(false),
            "Out-of-order CFR B-frames must not be misclassified as VFR"
        );

        // 2. Multi-window sampling: start window is CFR 30fps, middle window drops to 15fps -> VFR (true)
        let start_cfr: Vec<i64> = (0..25).map(|i| i * 1_176_000).collect();
        let mid_15fps: Vec<i64> = (0..25)
            .map(|i| 5 * TICKS_PER_SECOND + i * (2 * 1_176_000))
            .collect();
        let end_cfr: Vec<i64> = (0..25)
            .map(|i| 9 * TICKS_PER_SECOND + i * 1_176_000)
            .collect();
        assert_eq!(
            analyze_pts_windows_for_vfr(&[start_cfr.clone(), mid_15fps, end_cfr.clone()]),
            Some(true),
            "Mid-video frame-rate drop must be detected via multi-window PTS sampling"
        );

        // 3. Multi-window CFR across start, middle, end (with large seek gaps between windows) -> CFR (false)
        let mid_cfr: Vec<i64> = (0..25)
            .map(|i| 5 * TICKS_PER_SECOND + i * 1_176_000)
            .collect();
        assert_eq!(
            analyze_pts_windows_for_vfr(&[start_cfr, mid_cfr, end_cfr]),
            Some(false),
            "Multi-window seek gaps on a pure CFR file must not falsely trigger VFR"
        );

        // 4. Matroska 1/1000ms quantized 60fps CFR (alternating 16ms and 17ms) -> must remain CFR (false)
        let mkv_60fps_cfr: Vec<i64> = (0..60)
            .map(|i| {
                let ms = ((i as f64) * 1000.0 / 60.0).round() as i64;
                convert_rational_to_ticks(ms, 1, 1_000).unwrap()
            })
            .collect();
        assert_eq!(
            analyze_pts_windows_for_vfr(&[mkv_60fps_cfr]),
            Some(false),
            "Matroska 1ms-quantized 60fps CFR must not false-positive as VFR"
        );
    }

    #[test]
    fn detects_real_mid_file_vfr_video_across_short_and_long_durations() {
        let Some(ffmpeg) = find_ffmpeg() else {
            return;
        };
        let tmp = std::env::temp_dir().join("vyro_vfr_mid_test");
        let _ = fs::create_dir_all(&tmp);

        // Test a 36-second long-GOP video (>30s threshold so time-bounded multi-interval sampling is exercised!):
        // Start [0..15s] is 30fps, Middle [15..25s] drops to 10fps, End [25..36s] returns to 30fps!
        let vfr_mkv = tmp.join("long_mid_drop_vfr.mkv");
        let status = hidden_command(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=navy:s=160x90:r=30:d=15",
                "-f",
                "lavfi",
                "-i",
                "color=c=darkred:s=160x90:r=10:d=10",
                "-f",
                "lavfi",
                "-i",
                "color=c=darkgreen:s=160x90:r=30:d=11",
                "-filter_complex",
                "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]",
                "-map",
                "[v]",
                "-fps_mode",
                "vfr",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-pix_fmt",
                "yuv420p",
                vfr_mkv.to_str().unwrap(),
            ])
            .status()
            .expect("ffmpeg vfr test clip generation failed");
        assert!(status.success());

        let res = import_media_batch(vec![vfr_mkv.to_string_lossy().to_string()], true)
            .expect("vfr import failed");
        assert_eq!(res.imported.len(), 1);
        let asset = &res.imported[0];
        assert!(
            asset.is_vfr,
            "36s video with mid-file 10fps VFR drop must be detected as is_vfr=true"
        );

        if let Some(ref thumb) = asset.thumbnail_path {
            let _ = fs::remove_file(thumb);
        }
        let _ = fs::remove_dir_all(&tmp);
    }
}
