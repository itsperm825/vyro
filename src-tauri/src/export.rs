use crate::timebase::TICKS_PER_SECOND;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

static EXPORT_CANCEL: AtomicBool = AtomicBool::new(false);
static ACTIVE_FFMPEG_PID: OnceLock<Mutex<Option<u32>>> = OnceLock::new();

fn active_pid_slot() -> &'static Mutex<Option<u32>> {
    ACTIVE_FFMPEG_PID.get_or_init(|| Mutex::new(None))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportTrack {
    pub id: String,
    pub kind: String,
    pub muted: bool,
    pub solo: bool,
    pub visible: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportAsset {
    pub id: String,
    pub file_path: String,
    pub media_type: String,
    pub has_audio: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportClip {
    pub id: String,
    pub asset_id: String,
    pub track_id: String,
    pub media_type: String,
    pub start_ticks: i64,
    pub duration_ticks: i64,
    pub source_in_ticks: i64,
    pub enabled: Option<bool>,
    pub muted: Option<bool>,
    pub volume: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportVideoOptions {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub codec: String,        // "h264" | "h265"
    pub format: String,       // "mp4" | "mov"
    pub bitrate_mbps: f64,    // target bitrate for video
    pub encoder_mode: String, // "auto" | "qsv" | "cpu"
    pub quality: String,      // "lower" | "recommended" | "higher" | "custom"
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportAudioOptions {
    pub output_path: String,
    pub format: String,       // "mp3" | "wav" | "aac" | "flac"
    pub bitrate_kbps: u32,    // 128, 192, 256, 320
    pub sample_rate: u32,     // 44100, 48000
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportGifOptions {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub timeline_name: Option<String>,
    pub video: Option<ExportVideoOptions>,
    pub audio: Option<ExportAudioOptions>,
    pub gif: Option<ExportGifOptions>,
    pub tracks: Vec<ExportTrack>,
    pub clips: Vec<ExportClip>,
    pub assets: Vec<ExportAsset>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportProgressEvent {
    pub percent: f64,
    pub out_time_seconds: f64,
    pub fps: f64,
    pub speed: String,
    pub encoder: String,
    pub output_type: String, // "video" | "audio" | "gif"
    pub stage: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOutputArtifact {
    pub output_type: String,
    pub output_path: String,
    pub encoder_used: String,
    pub used_cpu_fallback: bool,
    pub file_size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub outputs: Vec<ExportOutputArtifact>,
    pub duration_seconds: f64,
    pub elapsed_ms: u64,
}

fn find_ffmpeg() -> String {
    let preferred = r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe";
    if Path::new(preferred).exists() {
        preferred.to_string()
    } else {
        "ffmpeg".to_string()
    }
}

pub fn cancel_active_export() {
    EXPORT_CANCEL.store(true, Ordering::SeqCst);
    if let Ok(mut slot) = active_pid_slot().lock() {
        if let Some(pid) = slot.take() {
            #[cfg(target_os = "windows")]
            {
                let mut cmd = Command::new("taskkill");
                cmd.creation_flags(CREATE_NO_WINDOW);
                let _ = cmd.args(["/F", "/PID", &pid.to_string(), "/T"]).status();
            }
            #[cfg(not(target_os = "windows"))]
            {
                let _ = Command::new("kill").args(["-9", &pid.to_string()]).status();
            }
        }
    }
}

fn ticks_to_sec(ticks: i64) -> f64 {
    (ticks.max(0) as f64) / (TICKS_PER_SECOND as f64)
}

fn compute_content_end_ticks(clips: &[ExportClip]) -> i64 {
    clips
        .iter()
        .filter(|c| c.enabled != Some(false))
        .map(|c| c.start_ticks.saturating_add(c.duration_ticks))
        .max()
        .unwrap_or(0)
}

fn guard_source_overwrite(output_path: &str, assets: &[ExportAsset]) -> Result<(), String> {
    let out_lower = output_path.to_ascii_lowercase();
    for asset in assets {
        if asset.file_path.to_ascii_lowercase() == out_lower {
            return Err(format!(
                "Export output path cannot overwrite original source media file: {}",
                asset.file_path
            ));
        }
    }
    Ok(())
}

fn ensure_parent_dir(path: &str) -> Result<(), String> {
    let p = PathBuf::from(path);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Cannot create export output folder: {e}"))?;
    }
    Ok(())
}

fn collect_visual_clips<'a>(
    tracks: &'a [ExportTrack],
    clips: &'a [ExportClip],
) -> Vec<&'a ExportClip> {
    let mut visual = Vec::new();
    for track in tracks.iter().rev() {
        if track.kind != "video" || !track.visible {
            continue;
        }
        let mut tc: Vec<&ExportClip> = clips
            .iter()
            .filter(|c| {
                c.track_id == track.id
                    && c.enabled != Some(false)
                    && (c.media_type == "video" || c.media_type == "image")
                    && c.duration_ticks > 0
            })
            .collect();
        tc.sort_by_key(|c| c.start_ticks);
        visual.extend(tc);
    }
    visual
}

fn collect_audio_clips<'a>(
    tracks: &'a [ExportTrack],
    clips: &'a [ExportClip],
    asset_map: &HashMap<&str, &ExportAsset>,
) -> Vec<&'a ExportClip> {
    let track_map: HashMap<&str, &ExportTrack> =
        tracks.iter().map(|t| (t.id.as_str(), t)).collect();
    let any_solo = tracks.iter().any(|t| t.solo);
    let mut out = Vec::new();
    for clip in clips {
        if clip.enabled == Some(false) || clip.muted == Some(true) || clip.duration_ticks <= 0 {
            continue;
        }
        let Some(track) = track_map.get(clip.track_id.as_str()) else {
            continue;
        };
        if track.muted || (any_solo && !track.solo) {
            continue;
        }
        if track.kind == "video" && !track.visible {
            continue;
        }
        let Some(asset) = asset_map.get(clip.asset_id.as_str()) else {
            continue;
        };
        if clip.media_type == "audio" || (clip.media_type == "video" && asset.has_audio) {
            out.push(clip);
        }
    }
    out
}

fn append_clip_inputs<'a>(
    args: &mut Vec<String>,
    clips_to_add: &[&'a ExportClip],
    asset_map: &HashMap<&str, &ExportAsset>,
    input_idx: &mut HashMap<&'a str, usize>,
    next_idx: &mut usize,
) -> Result<(), String> {
    for clip in clips_to_add {
        if input_idx.contains_key(clip.id.as_str()) {
            continue;
        }
        let asset = asset_map
            .get(clip.asset_id.as_str())
            .ok_or_else(|| format!("Missing media asset for clip {}", clip.id))?;
        if !Path::new(&asset.file_path).exists() {
            return Err(format!("Source file missing on disk: {}", asset.file_path));
        }
        let dur_s = ticks_to_sec(clip.duration_ticks);
        if clip.media_type == "image" {
            args.extend(["-loop".into(), "1".into(), "-t".into(), format!("{dur_s:.6}"), "-i".into(), asset.file_path.clone()]);
        } else {
            let in_s = ticks_to_sec(clip.source_in_ticks);
            args.extend([
                "-ss".into(),
                format!("{in_s:.6}"),
                "-t".into(),
                format!("{dur_s:.6}"),
                "-i".into(),
                asset.file_path.clone(),
            ]);
        }
        input_idx.insert(clip.id.as_str(), *next_idx);
        *next_idx += 1;
    }
    Ok(())
}

fn build_video_args(
    req: &ExportRequest,
    opts: &ExportVideoOptions,
    encoder: &str,
) -> Result<(Vec<String>, f64), String> {
    let total_dur_s = ticks_to_sec(compute_content_end_ticks(&req.clips));
    if total_dur_s <= 0.0 {
        return Err("Active timeline has no enabled clips to export.".into());
    }
    guard_source_overwrite(&opts.output_path, &req.assets)?;

    let width = (opts.width.max(16) / 2) * 2;
    let height = (opts.height.max(16) / 2) * 2;
    let fps = opts.fps.clamp(1.0, 120.0);
    let asset_map: HashMap<&str, &ExportAsset> =
        req.assets.iter().map(|a| (a.id.as_str(), a)).collect();
    let visual = collect_visual_clips(&req.tracks, &req.clips);
    let audio = collect_audio_clips(&req.tracks, &req.clips, &asset_map);

    let mut args = vec![
        "-y".into(),
        "-hide_banner".into(),
        "-f".into(),
        "lavfi".into(),
        "-i".into(),
        format!("color=c=black:s={width}x{height}:r={fps:.6}:d={total_dur_s:.6}"),
    ];
    let mut input_idx: HashMap<&str, usize> = HashMap::new();
    let mut next_idx = 1;
    let combined: Vec<&ExportClip> = visual.iter().chain(audio.iter()).copied().collect();
    append_clip_inputs(&mut args, &combined, &asset_map, &mut input_idx, &mut next_idx)?;

    let mut filter_parts = Vec::new();
    let mut cur_v = "[0:v]".to_string();
    for (i, clip) in visual.iter().enumerate() {
        let idx = input_idx[clip.id.as_str()];
        let s = ticks_to_sec(clip.start_ticks);
        let e = ticks_to_sec(clip.start_ticks.saturating_add(clip.duration_ticks));
        filter_parts.push(format!(
            "[{idx}:v]fps={fps:.6},scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p,setpts=PTS-STARTPTS+{s:.6}/TB[v{i}]"
        ));
        filter_parts.push(format!(
            "{cur_v}[v{i}]overlay=x=0:y=0:eof_action=pass:enable='between(t,{s:.6},{e:.6})'[ov{i}]"
        ));
        cur_v = format!("[ov{i}]");
    }
    let final_fmt = if encoder.ends_with("_qsv") { "nv12" } else { "yuv420p" };
    filter_parts.push(format!("{cur_v}format={final_fmt}[vout]"));

    let a_lbl = build_audio_mix_filter(&audio, &input_idx, total_dur_s, 48000, &mut filter_parts);

    args.extend([
        "-filter_complex".into(),
        filter_parts.join(";"),
        "-map".into(),
        "[vout]".into(),
        "-map".into(),
        a_lbl,
        "-t".into(),
        format!("{total_dur_s:.6}"),
        "-c:v".into(),
        encoder.into(),
    ]);

    let target_kbps = (opts.bitrate_mbps.clamp(0.5, 200.0) * 1000.0).round() as u32;
    if encoder.ends_with("_qsv") {
        args.extend(["-preset".into(), "medium".into()]);
        if opts.quality == "custom" {
            args.extend([
                "-b:v".into(),
                format!("{target_kbps}k"),
                "-maxrate".into(),
                format!("{}k", (target_kbps as f64 * 1.35) as u32),
            ]);
        } else {
            let gq = match opts.quality.as_str() {
                "higher" => "19",
                "lower" => "28",
                _ => "23",
            };
            args.extend(["-global_quality".into(), gq.into()]);
        }
    } else {
        let preset = match opts.quality.as_str() {
            "higher" => "medium",
            "lower" => "veryfast",
            _ => "fast",
        };
        args.extend(["-preset".into(), preset.into(), "-pix_fmt".into(), "yuv420p".into()]);
        if opts.quality == "custom" {
            args.extend([
                "-b:v".into(),
                format!("{target_kbps}k"),
                "-maxrate".into(),
                format!("{}k", (target_kbps as f64 * 1.35) as u32),
                "-bufsize".into(),
                format!("{}k", target_kbps * 2),
            ]);
        } else {
            let crf = match opts.quality.as_str() {
                "higher" => "18",
                "lower" => "27",
                _ => "21",
            };
            args.extend(["-crf".into(), crf.into()]);
        }
    }

    if encoder == "libx265" || encoder == "hevc_qsv" {
        args.extend(["-tag:v".into(), "hvc1".into()]);
    }

    let a_br = if opts.quality == "higher" { "256k" } else if opts.quality == "lower" { "128k" } else { "192k" };
    args.extend(["-c:a".into(), "aac".into(), "-b:a".into(), a_br.into(), "-ar".into(), "48000".into(), "-ac".into(), "2".into()]);
    if opts.format.eq_ignore_ascii_case("mp4") || opts.format.eq_ignore_ascii_case("mov") {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    args.extend(["-progress".into(), "pipe:1".into(), "-nostats".into(), opts.output_path.clone()]);
    Ok((args, total_dur_s))
}

fn build_audio_mix_filter(
    audio: &[&ExportClip],
    input_idx: &HashMap<&str, usize>,
    total_dur_s: f64,
    sample_rate: u32,
    filter_parts: &mut Vec<String>,
) -> String {
    if audio.is_empty() {
        filter_parts.push(format!(
            "anullsrc=channel_layout=stereo:sample_rate={sample_rate},atrim=0:{total_dur_s:.6}[aout]"
        ));
        return "[aout]".to_string();
    }
    let mut labels = Vec::new();
    for (i, clip) in audio.iter().enumerate() {
        let idx = input_idx[clip.id.as_str()];
        let delay_ms = (ticks_to_sec(clip.start_ticks) * 1000.0).round() as u64;
        let vol = clip.volume.unwrap_or(1.0).clamp(0.0, 2.0);
        filter_parts.push(format!(
            "[{idx}:a]aresample={sample_rate},aformat=channel_layouts=stereo,volume={vol:.3},adelay={delay_ms}|{delay_ms},asetpts=PTS-STARTPTS[a{i}]"
        ));
        labels.push(format!("[a{i}]"));
    }
    if labels.len() == 1 {
        filter_parts.push(format!(
            "{}apad=whole_dur={total_dur_s:.6},atrim=0:{total_dur_s:.6}[aout]",
            labels[0]
        ));
    } else {
        filter_parts.push(format!(
            "{}amix=inputs={}:normalize=0:dropout_transition=0,apad=whole_dur={total_dur_s:.6},atrim=0:{total_dur_s:.6}[aout]",
            labels.join(""),
            labels.len()
        ));
    }
    "[aout]".to_string()
}

fn build_audio_only_args(
    req: &ExportRequest,
    opts: &ExportAudioOptions,
) -> Result<(Vec<String>, f64), String> {
    let total_dur_s = ticks_to_sec(compute_content_end_ticks(&req.clips));
    if total_dur_s <= 0.0 {
        return Err("Active timeline has no enabled clips to export.".into());
    }
    guard_source_overwrite(&opts.output_path, &req.assets)?;

    let asset_map: HashMap<&str, &ExportAsset> =
        req.assets.iter().map(|a| (a.id.as_str(), a)).collect();
    let audio = collect_audio_clips(&req.tracks, &req.clips, &asset_map);
    let sr = if opts.sample_rate == 44100 { 44100 } else { 48000 };

    let mut args = vec!["-y".into(), "-hide_banner".into()];
    let mut input_idx: HashMap<&str, usize> = HashMap::new();
    let mut next_idx = 0;
    append_clip_inputs(&mut args, &audio, &asset_map, &mut input_idx, &mut next_idx)?;

    let mut filter_parts = Vec::new();
    let a_lbl = build_audio_mix_filter(&audio, &input_idx, total_dur_s, sr, &mut filter_parts);
    args.extend([
        "-filter_complex".into(),
        filter_parts.join(";"),
        "-map".into(),
        a_lbl,
        "-vn".into(),
        "-t".into(),
        format!("{total_dur_s:.6}"),
        "-ar".into(),
        sr.to_string(),
        "-ac".into(),
        "2".into(),
    ]);

    let br = opts.bitrate_kbps.clamp(64, 320);
    match opts.format.to_ascii_lowercase().as_str() {
        "mp3" => args.extend(["-c:a".into(), "libmp3lame".into(), "-b:a".into(), format!("{br}k")]),
        "wav" => args.extend(["-c:a".into(), "pcm_s16le".into()]),
        "flac" => args.extend(["-c:a".into(), "flac".into()]),
        _ => args.extend(["-c:a".into(), "aac".into(), "-b:a".into(), format!("{br}k")]),
    }

    args.extend(["-progress".into(), "pipe:1".into(), "-nostats".into(), opts.output_path.clone()]);
    Ok((args, total_dur_s))
}

fn build_gif_args(
    req: &ExportRequest,
    opts: &ExportGifOptions,
) -> Result<(Vec<String>, f64), String> {
    let total_dur_s = ticks_to_sec(compute_content_end_ticks(&req.clips));
    if total_dur_s <= 0.0 {
        return Err("Active timeline has no enabled clips to export.".into());
    }
    guard_source_overwrite(&opts.output_path, &req.assets)?;

    let width = (opts.width.max(16) / 2) * 2;
    let height = (opts.height.max(16) / 2) * 2;
    let fps = opts.fps.clamp(5.0, 30.0);
    let asset_map: HashMap<&str, &ExportAsset> =
        req.assets.iter().map(|a| (a.id.as_str(), a)).collect();
    let visual = collect_visual_clips(&req.tracks, &req.clips);

    let mut args = vec![
        "-y".into(),
        "-hide_banner".into(),
        "-f".into(),
        "lavfi".into(),
        "-i".into(),
        format!("color=c=black:s={width}x{height}:r={fps:.6}:d={total_dur_s:.6}"),
    ];
    let mut input_idx: HashMap<&str, usize> = HashMap::new();
    let mut next_idx = 1;
    append_clip_inputs(&mut args, &visual, &asset_map, &mut input_idx, &mut next_idx)?;

    let mut filter_parts = Vec::new();
    let mut cur_v = "[0:v]".to_string();
    for (i, clip) in visual.iter().enumerate() {
        let idx = input_idx[clip.id.as_str()];
        let s = ticks_to_sec(clip.start_ticks);
        let e = ticks_to_sec(clip.start_ticks.saturating_add(clip.duration_ticks));
        filter_parts.push(format!(
            "[{idx}:v]fps={fps:.6},scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,setpts=PTS-STARTPTS+{s:.6}/TB[gv{i}]"
        ));
        filter_parts.push(format!(
            "{cur_v}[gv{i}]overlay=x=0:y=0:eof_action=pass:enable='between(t,{s:.6},{e:.6})'[gov{i}]"
        ));
        cur_v = format!("[gov{i}]");
    }

    // Two-stage FFmpeg palettegen + paletteuse inside a single filtergraph for high-color GIFs
    filter_parts.push(format!(
        "{cur_v}split[g0][g1];[g0]palettegen=stats_mode=diff[pal];[g1][pal]paletteuse=dither=bayer:bayer_scale=5[gifout]"
    ));

    args.extend([
        "-filter_complex".into(),
        filter_parts.join(";"),
        "-map".into(),
        "[gifout]".into(),
        "-an".into(),
        "-loop".into(),
        "0".into(),
        "-t".into(),
        format!("{total_dur_s:.6}"),
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        opts.output_path.clone(),
    ]);
    Ok((args, total_dur_s))
}

fn run_ffmpeg_once<F>(
    ffmpeg: &str,
    args: &[String],
    total_dur_s: f64,
    encoder: &str,
    output_type: &str,
    started: Instant,
    on_progress: &F,
) -> Result<(), String>
where
    F: Fn(ExportProgressEvent),
{
    let mut cmd = Command::new(ffmpeg);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to launch FFmpeg: {e}"))?;

    if let Ok(mut slot) = active_pid_slot().lock() {
        *slot = Some(child.id());
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let mut last_fps = 0.0_f64;
    let mut last_speed = String::from("0x");
    let mut last_out_s = 0.0_f64;

    if let Some(out) = stdout {
        for line in BufReader::new(out).lines().map_while(Result::ok) {
            if EXPORT_CANCEL.load(Ordering::SeqCst) {
                break;
            }
            if let Some(v) = line.strip_prefix("out_time_us=") {
                if let Ok(us) = v.trim().parse::<i64>() {
                    last_out_s = (us.max(0) as f64) / 1_000_000.0;
                }
            } else if let Some(v) = line.strip_prefix("fps=") {
                if let Ok(f) = v.trim().parse::<f64>() {
                    last_fps = f;
                }
            } else if let Some(v) = line.strip_prefix("speed=") {
                last_speed = v.trim().to_string();
            } else if line.trim() == "progress=continue" || line.trim() == "progress=end" {
                let pct = if line.trim() == "progress=end" {
                    100.0
                } else if total_dur_s > 0.0 {
                    ((last_out_s / total_dur_s) * 100.0).clamp(0.0, 99.9)
                } else {
                    0.0
                };
                on_progress(ExportProgressEvent {
                    percent: pct,
                    out_time_seconds: last_out_s,
                    fps: last_fps,
                    speed: last_speed.clone(),
                    encoder: encoder.to_string(),
                    output_type: output_type.to_string(),
                    stage: "encoding".into(),
                    elapsed_ms: started.elapsed().as_millis() as u64,
                });
            }
        }
    }

    let status = child
        .wait()
        .map_err(|e| format!("Failed waiting for FFmpeg: {e}"))?;
    if let Ok(mut slot) = active_pid_slot().lock() {
        *slot = None;
    }

    if EXPORT_CANCEL.load(Ordering::SeqCst) {
        return Err("Export cancelled by user.".into());
    }
    if !status.success() {
        let mut err_text = String::new();
        if let Some(mut se) = stderr {
            let _ = se.read_to_string(&mut err_text);
        }
        let tail: String = err_text
            .lines()
            .rev()
            .take(5)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join(" | ");
        return Err(format!("FFmpeg ({encoder}) failed: {tail}"));
    }
    Ok(())
}

pub fn execute_export<F>(req: ExportRequest, on_progress: F) -> Result<ExportResult, String>
where
    F: Fn(ExportProgressEvent),
{
    if req.video.is_none() && req.audio.is_none() && req.gif.is_none() {
        return Err("Select at least one output type (Video, Audio, or GIF).".into());
    }

    EXPORT_CANCEL.store(false, Ordering::SeqCst);
    let started = Instant::now();
    let total_dur_s = ticks_to_sec(compute_content_end_ticks(&req.clips));
    let ffmpeg = find_ffmpeg();
    let mut outputs = Vec::new();

    if let Some(ref vopts) = req.video {
        ensure_parent_dir(&vopts.output_path)?;
        let is_hevc = vopts.codec.eq_ignore_ascii_case("h265");
        let encoders: Vec<(&str, bool)> = match vopts.encoder_mode.as_str() {
            "cpu" => vec![(if is_hevc { "libx265" } else { "libx264" }, false)],
            "qsv" => vec![(if is_hevc { "hevc_qsv" } else { "h264_qsv" }, false)],
            _ => vec![
                (if is_hevc { "hevc_qsv" } else { "h264_qsv" }, false),
                (if is_hevc { "libx265" } else { "libx264" }, true),
            ],
        };

        let mut last_err = String::new();
        let mut ok_artifact: Option<ExportOutputArtifact> = None;
        for (enc, is_fb) in encoders {
            let (args, dur) = build_video_args(&req, vopts, enc)?;
            match run_ffmpeg_once(&ffmpeg, &args, dur, enc, "video", started, &on_progress) {
                Ok(()) => {
                    let size = fs::metadata(&vopts.output_path).map(|m| m.len()).unwrap_or(0);
                    ok_artifact = Some(ExportOutputArtifact {
                        output_type: "video".into(),
                        output_path: vopts.output_path.clone(),
                        encoder_used: enc.into(),
                        used_cpu_fallback: is_fb,
                        file_size_bytes: size,
                    });
                    break;
                }
                Err(e) => {
                    let _ = fs::remove_file(&vopts.output_path);
                    if EXPORT_CANCEL.load(Ordering::SeqCst) {
                        return Err("Export cancelled by user.".into());
                    }
                    last_err = e;
                }
            }
        }
        outputs.push(ok_artifact.ok_or(last_err)?);
    }

    if let Some(ref aopts) = req.audio {
        ensure_parent_dir(&aopts.output_path)?;
        let (args, dur) = build_audio_only_args(&req, aopts)?;
        if let Err(e) = run_ffmpeg_once(&ffmpeg, &args, dur, &aopts.format, "audio", started, &on_progress) {
            let _ = fs::remove_file(&aopts.output_path);
            return Err(e);
        }
        let size = fs::metadata(&aopts.output_path).map(|m| m.len()).unwrap_or(0);
        outputs.push(ExportOutputArtifact {
            output_type: "audio".into(),
            output_path: aopts.output_path.clone(),
            encoder_used: aopts.format.clone(),
            used_cpu_fallback: false,
            file_size_bytes: size,
        });
    }

    if let Some(ref gopts) = req.gif {
        ensure_parent_dir(&gopts.output_path)?;
        let (args, dur) = build_gif_args(&req, gopts)?;
        if let Err(e) = run_ffmpeg_once(&ffmpeg, &args, dur, "gif_palette", "gif", started, &on_progress) {
            let _ = fs::remove_file(&gopts.output_path);
            return Err(e);
        }
        let size = fs::metadata(&gopts.output_path).map(|m| m.len()).unwrap_or(0);
        outputs.push(ExportOutputArtifact {
            output_type: "gif".into(),
            output_path: gopts.output_path.clone(),
            encoder_used: "gif (palettegen)".into(),
            used_cpu_fallback: false,
            file_size_bytes: size,
        });
    }

    let elapsed_ms = started.elapsed().as_millis() as u64;
    crate::startup_log::log_line(
        "EXPORT",
        &format!("Completed {} output(s) in {elapsed_ms}ms", outputs.len()),
    );
    Ok(ExportResult {
        outputs,
        duration_seconds: total_dur_s,
        elapsed_ms,
    })
}

pub fn export_cover_image(
    source_path: &str,
    seek_seconds: f64,
    output_path: &str,
) -> Result<String, String> {
    if !Path::new(source_path).exists() {
        return Err(format!("Cover source file not found: {source_path}"));
    }
    ensure_parent_dir(output_path)?;
    let ffmpeg = find_ffmpeg();
    let mut cmd = Command::new(ffmpeg);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let status = cmd
        .args([
            "-y",
            "-ss",
            &format!("{:.3}", seek_seconds.max(0.0)),
            "-i",
            source_path,
            "-frames:v",
            "1",
            "-q:v",
            "2",
            output_path,
        ])
        .status()
        .map_err(|e| format!("Failed to invoke FFmpeg for cover export: {e}"))?;
    if !status.success() || !Path::new(output_path).exists() {
        return Err("Failed to export cover image.".into());
    }
    Ok(output_path.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_overwriting_source_media_file() {
        let req = ExportRequest {
            timeline_name: Some("Timeline 01".into()),
            video: Some(ExportVideoOptions {
                output_path: r"D:\Videos\source.mp4".into(),
                width: 1280,
                height: 720,
                fps: 30.0,
                codec: "h264".into(),
                format: "mp4".into(),
                bitrate_mbps: 6.0,
                encoder_mode: "cpu".into(),
                quality: "recommended".into(),
            }),
            audio: None,
            gif: None,
            tracks: vec![ExportTrack {
                id: "v1".into(),
                kind: "video".into(),
                muted: false,
                solo: false,
                visible: true,
            }],
            clips: vec![ExportClip {
                id: "c1".into(),
                asset_id: "a1".into(),
                track_id: "v1".into(),
                media_type: "video".into(),
                start_ticks: 0,
                duration_ticks: TICKS_PER_SECOND * 2,
                source_in_ticks: 0,
                enabled: Some(true),
                muted: Some(false),
                volume: Some(1.0),
            }],
            assets: vec![ExportAsset {
                id: "a1".into(),
                file_path: r"D:\Videos\source.mp4".into(),
                media_type: "video".into(),
                has_audio: true,
            }],
        };

        let err = build_video_args(&req, req.video.as_ref().unwrap(), "libx264").unwrap_err();
        assert!(err.contains("cannot overwrite"));
    }

    #[test]
    fn exports_video_audio_and_gif_together_and_verifies_with_ffprobe() {
        let src_vid = PathBuf::from(r"D:\VyroDev\cache\temp\vyro-validation-media\scene_main_30fps.mp4");
        let src_aud = PathBuf::from(r"D:\VyroDev\cache\temp\vyro-validation-media\voice_dynamic.wav");
        if !src_vid.exists() || !src_aud.exists() {
            return;
        }
        let out_dir = PathBuf::from(r"D:\VyroDev\media\exports");
        let _ = fs::create_dir_all(&out_dir);
        let vid_out = out_dir.join("phase1f-v2-video.mp4");
        let aud_out = out_dir.join("phase1f-v2-audio.wav");
        let gif_out = out_dir.join("phase1f-v2-anim.gif");
        let _ = fs::remove_file(&vid_out);
        let _ = fs::remove_file(&aud_out);
        let _ = fs::remove_file(&gif_out);

        let req = ExportRequest {
            timeline_name: Some("Timeline 01".into()),
            video: Some(ExportVideoOptions {
                output_path: vid_out.to_string_lossy().to_string(),
                width: 1280,
                height: 720,
                fps: 30.0,
                codec: "h264".into(),
                format: "mp4".into(),
                bitrate_mbps: 6.0,
                encoder_mode: "auto".into(),
                quality: "recommended".into(),
            }),
            audio: Some(ExportAudioOptions {
                output_path: aud_out.to_string_lossy().to_string(),
                format: "wav".into(),
                bitrate_kbps: 192,
                sample_rate: 48000,
            }),
            gif: Some(ExportGifOptions {
                output_path: gif_out.to_string_lossy().to_string(),
                width: 426,
                height: 240,
                fps: 15.0,
            }),
            tracks: vec![
                ExportTrack { id: "v1".into(), kind: "video".into(), muted: false, solo: false, visible: true },
                ExportTrack { id: "a1".into(), kind: "audio".into(), muted: false, solo: false, visible: true },
            ],
            clips: vec![
                ExportClip {
                    id: "c_v1".into(),
                    asset_id: "vid1".into(),
                    track_id: "v1".into(),
                    media_type: "video".into(),
                    start_ticks: 0,
                    duration_ticks: TICKS_PER_SECOND * 2,
                    source_in_ticks: TICKS_PER_SECOND,
                    enabled: Some(true),
                    muted: Some(false),
                    volume: Some(0.8),
                },
                ExportClip {
                    id: "c_a1".into(),
                    asset_id: "aud1".into(),
                    track_id: "a1".into(),
                    media_type: "audio".into(),
                    start_ticks: TICKS_PER_SECOND,
                    duration_ticks: TICKS_PER_SECOND * 2,
                    source_in_ticks: 0,
                    enabled: Some(true),
                    muted: Some(false),
                    volume: Some(0.9),
                },
            ],
            assets: vec![
                ExportAsset { id: "vid1".into(), file_path: src_vid.to_string_lossy().to_string(), media_type: "video".into(), has_audio: true },
                ExportAsset { id: "aud1".into(), file_path: src_aud.to_string_lossy().to_string(), media_type: "audio".into(), has_audio: true },
            ],
        };

        let res = execute_export(req, |_| {}).unwrap();
        assert_eq!(res.outputs.len(), 3);
        assert!(vid_out.exists() && aud_out.exists() && gif_out.exists());

        let ffprobe = r"D:\VyroDev\tools\ffmpeg\bin\ffprobe.exe";
        let probe_gif = Command::new(ffprobe)
            .args(["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height", "-of", "json", &gif_out.to_string_lossy()])
            .output()
            .unwrap();
        let gif_json: serde_json::Value = serde_json::from_slice(&probe_gif.stdout).unwrap();
        let gif_streams = gif_json["streams"].as_array().unwrap();
        assert!(gif_streams.iter().all(|s| s["codec_type"] != "audio"), "GIF must not contain audio");
        assert!(gif_streams.iter().any(|s| s["codec_name"] == "gif"));
    }
}
