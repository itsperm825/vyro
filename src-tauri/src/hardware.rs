use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;
use sysinfo::{Disks, System};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskReport {
    pub mount_point: String,
    pub total_gb: f64,
    pub free_gb: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuReport {
    pub name: String,
    pub driver_version: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegReport {
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub hwaccels: Vec<String>,
    pub has_h264_qsv: bool,
    pub has_hevc_qsv: bool,
    pub has_libx264: bool,
    pub has_libx265: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemDiagnostics {
    pub cpu_brand: String,
    pub physical_cores: usize,
    pub logical_threads: usize,
    pub total_ram_mb: u64,
    pub available_ram_mb: u64,
    pub recommended_low_memory_mode: bool,
    pub gpus: Vec<GpuReport>,
    pub disks: Vec<DiskReport>,
    pub ffmpeg: FfmpegReport,
}

fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn find_ffmpeg_binary() -> Option<PathBuf> {
    if hidden_command("ffmpeg")
        .arg("-version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return Some(PathBuf::from("ffmpeg"));
    }

    let fallback = PathBuf::from(r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe");
    if fallback.exists() {
        return Some(fallback);
    }

    None
}

fn probe_ffmpeg() -> FfmpegReport {
    let Some(bin) = find_ffmpeg_binary() else {
        return FfmpegReport {
            available: false,
            path: None,
            version: None,
            hwaccels: vec![],
            has_h264_qsv: false,
            has_hevc_qsv: false,
            has_libx264: false,
            has_libx265: false,
            error: Some("FFmpeg binary not found in PATH or D:\\VyroDev\\tools\\ffmpeg\\bin".into()),
        };
    };

    let bin_str = bin.to_string_lossy().to_string();

    let version = hidden_command(&bin_str)
        .arg("-version")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .and_then(|s| s.lines().next().map(|l| l.trim().to_string()));

    let hwaccels = hidden_command(&bin_str)
        .args(["-hide_banner", "-hwaccels"])
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| {
            s.lines()
                .skip(1)
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(String::from)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let encoders_out = hidden_command(&bin_str)
        .args(["-hide_banner", "-encoders"])
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .unwrap_or_default();

    FfmpegReport {
        available: version.is_some(),
        path: Some(bin_str),
        version,
        hwaccels,
        has_h264_qsv: encoders_out.contains("h264_qsv"),
        has_hevc_qsv: encoders_out.contains("hevc_qsv"),
        has_libx264: encoders_out.contains("libx264"),
        has_libx265: encoders_out.contains("libx265"),
        error: None,
    }
}

#[cfg(target_os = "windows")]
fn probe_gpus() -> Vec<GpuReport> {
    let output = hidden_command("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | ForEach-Object { \"$($_.Name)|$($_.DriverVersion)\" }",
        ])
        .output();

    let Ok(out) = output else {
        return vec![];
    };
    if !out.status.success() {
        return vec![];
    }

    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let mut parts = trimmed.splitn(2, '|');
            let name = parts.next()?.trim().to_string();
            let driver_version = parts.next().unwrap_or("unknown").trim().to_string();
            if name.is_empty() {
                None
            } else {
                Some(GpuReport {
                    name,
                    driver_version,
                })
            }
        })
        .collect()
}

#[cfg(not(target_os = "windows"))]
fn probe_gpus() -> Vec<GpuReport> {
    vec![]
}

pub fn collect_diagnostics() -> SystemDiagnostics {
    let mut sys = System::new_all();
    sys.refresh_memory();
    sys.refresh_cpu_all();

    let cpu_brand = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unknown CPU".into());

    let physical_cores = sys.physical_core_count().unwrap_or(0);
    let logical_threads = sys.cpus().len();
    let total_ram_mb = sys.total_memory() / (1024 * 1024);
    let available_ram_mb = sys.available_memory() / (1024 * 1024);
    let recommended_low_memory_mode = total_ram_mb <= 17_000;

    let disks = Disks::new_with_refreshed_list()
        .list()
        .iter()
        .map(|d| {
            let total_gb = (d.total_space() as f64) / 1_073_741_824.0;
            let free_gb = (d.available_space() as f64) / 1_073_741_824.0;
            DiskReport {
                mount_point: d.mount_point().to_string_lossy().to_string(),
                total_gb: (total_gb * 100.0).round() / 100.0,
                free_gb: (free_gb * 100.0).round() / 100.0,
            }
        })
        .collect();

    SystemDiagnostics {
        cpu_brand,
        physical_cores,
        logical_threads,
        total_ram_mb,
        available_ram_mb,
        recommended_low_memory_mode,
        gpus: probe_gpus(),
        disks,
        ffmpeg: probe_ffmpeg(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diagnostics_reports_non_empty_cpu_and_memory() {
        let diag = collect_diagnostics();
        assert!(!diag.cpu_brand.is_empty());
        assert!(diag.logical_threads > 0);
        assert!(diag.total_ram_mb > 0);
    }
}
