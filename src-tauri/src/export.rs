use crate::timebase::TICKS_PER_SECOND;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader};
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
pub struct ExportRequest {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub encoder_mode: String, // "auto" | "qsv" | "cpu"
    pub quality: String,      // "draft" | "standard" | "high"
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
    pub stage: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub output_path: String,
    pub encoder_used: String,
    pub used_cpu_fallback: bool,
    pub duration_seconds: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub file_size_bytes: u64,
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

fn build_ffmpeg_args(
    req: &ExportRequest,
    encoder: &str,
) -> Result<(Vec<String>, f64), String> {
    let content_end_ticks = compute_content_end_ticks(&req.clips);
    if content_end_ticks <= 0 {
        return Err("Active timeline has no enabled clips to export.".into());
    }

    let width = (req.width.max(16) / 2) * 2;
    let height = (req.height.max(16) / 2) * 2;
    let fps = req.fps.clamp(1.0, 120.0);
    let total_dur_s = ticks_to_sec(content_end_ticks);

    let asset_map: HashMap<&str, &ExportAsset> =
        req.assets.iter().map(|a| (a.id.as_str(), a)).collect();
    let track_map: HashMap<&str, &ExportTrack> =
        req.tracks.iter().map(|t| (t.id.as_str(), t)).collect();
    let any_solo = req.tracks.iter().any(|t| t.solo);

    // Guard: never overwrite any original source media file
    let out_lower = req.output_path.to_ascii_lowercase();
    for asset in &req.assets {
        if asset.file_path.to_ascii_lowercase() == out_lower {
            return Err(
                "Export output path cannot overwrite an original source media file.".into(),
            );
        }
    }

    // Collect visual clips ordered bottom-to-top (tracks stored top-to-bottom: V2, V1, A1, A2)
    let mut visual_clips: Vec<&ExportClip> = Vec::new();
    for track in req.tracks.iter().rev() {
        if track.kind != "video" || !track.visible {
            continue;
        }
        let mut tc: Vec<&ExportClip> = req
            .clips
            .iter()
            .filter(|c| {
                c.track_id == track.id
                    && c.enabled != Some(false)
                    && (c.media_type == "video" || c.media_type == "image")
                    && c.duration_ticks > 0
            })
            .collect();
        tc.sort_by_key(|c| c.start_ticks);
        visual_clips.extend(tc);
    }

    // Collect audible clips honoring track mute/solo/visibility and clip mute/volume
    let mut audio_clips: Vec<&ExportClip> = Vec::new();
    for clip in &req.clips {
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
        let audible =
            clip.media_type == "audio" || (clip.media_type == "video" && asset.has_audio);
        if audible {
            audio_clips.push(clip);
        }
    }

    let mut args: Vec<String> = vec!["-y".into(), "-hide_banner".into()];
    let mut input_idx_for_clip: HashMap<&str, usize> = HashMap::new();
    let mut next_input_idx: usize = 0;

    // Input 0: solid black base canvas (renders timeline gaps accurately as black)
    args.push("-f".into());
    args.push("lavfi".into());
    args.push("-i".into());
    args.push(format!(
        "color=c=black:s={width}x{height}:r={fps:.6}:d={total_dur_s:.6}"
    ));
    next_input_idx += 1;

    // Register inputs for every visual & audio clip (reuse input index if same clip appears in both)
    for clip in visual_clips.iter().chain(audio_clips.iter()) {
        if input_idx_for_clip.contains_key(clip.id.as_str()) {
            continue;
        }
        let asset = asset_map
            .get(clip.asset_id.as_str())
            .ok_or_else(|| format!("Missing media asset for clip {}", clip.id))?;
        if !Path::new(&asset.file_path).exists() {
            return Err(format!("Source file missing on disk: {}", asset.file_path));
        }

        if clip.media_type == "image" {
            let dur_s = ticks_to_sec(clip.duration_ticks);
            args.push("-loop".into());
            args.push("1".into());
            args.push("-t".into());
            args.push(format!("{dur_s:.6}"));
            args.push("-i".into());
            args.push(asset.file_path.clone());
        } else {
            let in_s = ticks_to_sec(clip.source_in_ticks);
            let dur_s = ticks_to_sec(clip.duration_ticks);
            args.push("-ss".into());
            args.push(format!("{in_s:.6}"));
            args.push("-t".into());
            args.push(format!("{dur_s:.6}"));
            args.push("-i".into());
            args.push(asset.file_path.clone());
        }
        input_idx_for_clip.insert(clip.id.as_str(), next_input_idx);
        next_input_idx += 1;
    }

    let mut filter_parts: Vec<String> = Vec::new();
    let mut current_v = "[0:v]".to_string();

    for (i, clip) in visual_clips.iter().enumerate() {
        let in_idx = input_idx_for_clip[clip.id.as_str()];
        let start_s = ticks_to_sec(clip.start_ticks);
        let end_s = ticks_to_sec(clip.start_ticks.saturating_add(clip.duration_ticks));
        let v_lbl = format!("v{i}");
        let ov_lbl = format!("ov{i}");

        filter_parts.push(format!(
            "[{in_idx}:v]fps={fps:.6},scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p,setpts=PTS-STARTPTS+{start_s:.6}/TB[{v_lbl}]"
        ));
        filter_parts.push(format!(
            "{current_v}[{v_lbl}]overlay=x=0:y=0:eof_action=pass:enable='between(t,{start_s:.6},{end_s:.6})'[{ov_lbl}]"
        ));
        current_v = format!("[{ov_lbl}]");
    }

    // Ensure final video format matches encoder expectation
    let final_v_fmt = if encoder == "h264_qsv" { "nv12" } else { "yuv420p" };
    filter_parts.push(format!("{current_v}format={final_v_fmt}[vout]"));

    let a_out_label = if audio_clips.is_empty() {
        // Silent stereo track so output MP4 always has a valid AAC audio stream
        filter_parts.push(format!(
            "anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:{total_dur_s:.6}[aout]"
        ));
        "[aout]".to_string()
    } else {
        let mut labels: Vec<String> = Vec::new();
        for (i, clip) in audio_clips.iter().enumerate() {
            let in_idx = input_idx_for_clip[clip.id.as_str()];
            let delay_ms = (ticks_to_sec(clip.start_ticks) * 1000.0).round() as u64;
            let vol = clip.volume.unwrap_or(1.0).clamp(0.0, 2.0);
            let lbl = format!("a{i}");
            filter_parts.push(format!(
                "[{in_idx}:a]aresample=48000,aformat=channel_layouts=stereo,volume={vol:.3},adelay={delay_ms}|{delay_ms},asetpts=PTS-STARTPTS[{lbl}]"
            ));
            labels.push(format!("[{lbl}]"));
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
    };

    args.push("-filter_complex".into());
    args.push(filter_parts.join(";"));
    args.push("-map".into());
    args.push("[vout]".into());
    args.push("-map".into());
    args.push(a_out_label);
    args.push("-t".into());
    args.push(format!("{total_dur_s:.6}"));

    if encoder == "h264_qsv" {
        let gq = match req.quality.as_str() {
            "high" => "19",
            "draft" => "28",
            _ => "23",
        };
        args.extend([
            "-c:v".into(),
            "h264_qsv".into(),
            "-preset".into(),
            "medium".into(),
            "-global_quality".into(),
            gq.into(),
        ]);
    } else {
        let (preset, crf) = match req.quality.as_str() {
            "high" => ("medium", "18"),
            "draft" => ("veryfast", "26"),
            _ => ("fast", "21"),
        };
        args.extend([
            "-c:v".into(),
            "libx264".into(),
            "-preset".into(),
            preset.into(),
            "-crf".into(),
            crf.into(),
            "-pix_fmt".into(),
            "yuv420p".into(),
        ]);
    }

    let audio_br = match req.quality.as_str() {
        "high" => "256k",
        "draft" => "128k",
        _ => "192k",
    };
    args.extend([
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        audio_br.into(),
        "-ar".into(),
        "48000".into(),
        "-ac".into(),
        "2".into(),
        "-movflags".into(),
        "+faststart".into(),
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        req.output_path.clone(),
    ]);

    Ok((args, total_dur_s))
}

fn run_ffmpeg_once<F>(
    ffmpeg: &str,
    args: &[String],
    total_dur_s: f64,
    encoder: &str,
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

    let pid = child.id();
    if let Ok(mut slot) = active_pid_slot().lock() {
        *slot = Some(pid);
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let mut last_fps = 0.0_f64;
    let mut last_speed = String::from("0x");
    let mut last_out_s = 0.0_f64;

    if let Some(out) = stdout {
        let reader = BufReader::new(out);
        for line in reader.lines().map_while(Result::ok) {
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
                let pct = if total_dur_s > 0.0 {
                    ((last_out_s / total_dur_s) * 100.0).clamp(0.0, 99.9)
                } else {
                    0.0
                };
                on_progress(ExportProgressEvent {
                    percent: if line.trim() == "progress=end" {
                        100.0
                    } else {
                        pct
                    },
                    out_time_seconds: last_out_s,
                    fps: last_fps,
                    speed: last_speed.clone(),
                    encoder: encoder.to_string(),
                    stage: "encoding".into(),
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
            use std::io::Read;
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
    EXPORT_CANCEL.store(false, Ordering::SeqCst);
    let started = Instant::now();

    let out_path = PathBuf::from(&req.output_path);
    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Cannot create export output folder: {e}"))?;
    }

    let ffmpeg = find_ffmpeg();
    let encoders: Vec<(&str, bool)> = match req.encoder_mode.as_str() {
        "cpu" => vec![("libx264", false)],
        "qsv" => vec![("h264_qsv", false)],
        _ => vec![("h264_qsv", false), ("libx264", true)],
    };

    let mut last_err = String::new();
    for (encoder, is_fallback) in encoders {
        if EXPORT_CANCEL.load(Ordering::SeqCst) {
            let _ = fs::remove_file(&out_path);
            return Err("Export cancelled by user.".into());
        }

        if is_fallback {
            crate::startup_log::log_line(
                "EXPORT",
                &format!("QSV failed ({last_err}); falling back to CPU libx264"),
            );
        }

        let (args, total_dur_s) = build_ffmpeg_args(&req, encoder)?;
        on_progress(ExportProgressEvent {
            percent: 0.0,
            out_time_seconds: 0.0,
            fps: 0.0,
            speed: "0x".into(),
            encoder: encoder.to_string(),
            stage: if is_fallback {
                "fallback_encoding".into()
            } else {
                "starting".into()
            },
        });

        match run_ffmpeg_once(&ffmpeg, &args, total_dur_s, encoder, &on_progress) {
            Ok(()) => {
                let meta = fs::metadata(&out_path)
                    .map_err(|e| format!("Export finished but output missing: {e}"))?;
                let elapsed_ms = started.elapsed().as_millis() as u64;
                crate::startup_log::log_line(
                    "EXPORT",
                    &format!(
                        "Export OK | path={} | encoder={encoder} | fallback={is_fallback} | bytes={} | ms={elapsed_ms}",
                        req.output_path,
                        meta.len()
                    ),
                );
                return Ok(ExportResult {
                    output_path: req.output_path,
                    encoder_used: encoder.to_string(),
                    used_cpu_fallback: is_fallback,
                    duration_seconds: total_dur_s,
                    width: (req.width.max(16) / 2) * 2,
                    height: (req.height.max(16) / 2) * 2,
                    fps: req.fps.clamp(1.0, 120.0),
                    file_size_bytes: meta.len(),
                    elapsed_ms,
                });
            }
            Err(err) => {
                let _ = fs::remove_file(&out_path);
                if EXPORT_CANCEL.load(Ordering::SeqCst) {
                    return Err("Export cancelled by user.".into());
                }
                last_err = err;
            }
        }
    }

    Err(last_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_overwriting_source_media_file() {
        let req = ExportRequest {
            output_path: r"D:\Videos\source.mp4".into(),
            width: 1280,
            height: 720,
            fps: 30.0,
            encoder_mode: "cpu".into(),
            quality: "draft".into(),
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

        let err = build_ffmpeg_args(&req, "libx264").unwrap_err();
        assert!(err.contains("cannot overwrite"));
    }

    #[test]
    fn exports_real_trimmed_multitrack_mp4_and_verifies_with_ffprobe() {
        let src_vid = PathBuf::from(r"D:\VyroDev\cache\temp\vyro-validation-media\scene_main_30fps.mp4");
        let src_aud = PathBuf::from(r"D:\VyroDev\cache\temp\vyro-validation-media\voice_dynamic.wav");
        if !src_vid.exists() || !src_aud.exists() {
            return; // Skip if synthetic validation media isn't present
        }

        let out_dir = PathBuf::from(r"D:\VyroDev\media\exports");
        let _ = fs::create_dir_all(&out_dir);
        let out_path = out_dir.join("phase1f-autotest.mp4");
        let _ = fs::remove_file(&out_path);

        let req = ExportRequest {
            output_path: out_path.to_string_lossy().to_string(),
            width: 1280,
            height: 720,
            fps: 30.0,
            encoder_mode: "auto".into(),
            quality: "draft".into(),
            tracks: vec![
                ExportTrack {
                    id: "v1".into(),
                    kind: "video".into(),
                    muted: false,
                    solo: false,
                    visible: true,
                },
                ExportTrack {
                    id: "a1".into(),
                    kind: "audio".into(),
                    muted: false,
                    solo: false,
                    visible: true,
                },
            ],
            clips: vec![
                ExportClip {
                    id: "c_v1".into(),
                    asset_id: "vid1".into(),
                    track_id: "v1".into(),
                    media_type: "video".into(),
                    start_ticks: 0,
                    duration_ticks: TICKS_PER_SECOND * 3,
                    source_in_ticks: TICKS_PER_SECOND, // trimmed start at 1s
                    enabled: Some(true),
                    muted: Some(false),
                    volume: Some(0.8),
                },
                ExportClip {
                    id: "c_a1".into(),
                    asset_id: "aud1".into(),
                    track_id: "a1".into(),
                    media_type: "audio".into(),
                    start_ticks: TICKS_PER_SECOND, // offset 1s -> ends at 4s
                    duration_ticks: TICKS_PER_SECOND * 3,
                    source_in_ticks: 0,
                    enabled: Some(true),
                    muted: Some(false),
                    volume: Some(0.9),
                },
            ],
            assets: vec![
                ExportAsset {
                    id: "vid1".into(),
                    file_path: src_vid.to_string_lossy().to_string(),
                    media_type: "video".into(),
                    has_audio: true,
                },
                ExportAsset {
                    id: "aud1".into(),
                    file_path: src_aud.to_string_lossy().to_string(),
                    media_type: "audio".into(),
                    has_audio: true,
                },
            ],
        };

        let result = execute_export(req, |_| {}).unwrap();
        assert!(out_path.exists());
        assert!(result.file_size_bytes > 5_000);
        assert_eq!(result.width, 1280);
        assert_eq!(result.height, 720);

        // Verify actual output metadata via FFprobe
        let ffprobe = r"D:\VyroDev\tools\ffmpeg\bin\ffprobe.exe";
        let probe = Command::new(ffprobe)
            .args([
                "-v",
                "error",
                "-show_entries",
                "format=duration:stream=codec_type,codec_name,width,height,r_frame_rate",
                "-of",
                "json",
                &result.output_path,
            ])
            .output()
            .unwrap();
        assert!(probe.status.success());
        let json: serde_json::Value = serde_json::from_slice(&probe.stdout).unwrap();
        let dur: f64 = json["format"]["duration"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        assert!(
            (dur - 4.0).abs() < 0.25,
            "Expected ~4.0s output duration, got {dur}s"
        );
        let streams = json["streams"].as_array().unwrap();
        assert!(streams.iter().any(|s| s["codec_name"] == "h264" && s["width"] == 1280 && s["height"] == 720));
        assert!(streams.iter().any(|s| s["codec_name"] == "aac"));
    }
}
