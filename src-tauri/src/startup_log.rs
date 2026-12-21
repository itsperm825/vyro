use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024; // 2 MB cap per log file

pub fn logs_dir() -> PathBuf {
    let preferred = PathBuf::from(r"D:\VyroDev\logs");
    if fs::create_dir_all(&preferred).is_ok() {
        return preferred;
    }
    let fallback = std::env::temp_dir().join("vyro-logs");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

pub fn log_file_path() -> PathBuf {
    logs_dir().join("vyro-startup.log")
}

fn rotate_if_needed(path: &PathBuf) {
    if let Ok(meta) = fs::metadata(path) {
        if meta.len() >= MAX_LOG_BYTES {
            let backup = path.with_extension("log.1");
            let _ = fs::remove_file(&backup);
            let _ = fs::rename(path, &backup);
        }
    }
}

fn timestamp_epoch_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

pub fn log_line(stage: &str, message: &str) {
    let line = format!("[{}][{}] {}\n", timestamp_epoch_ms(), stage, message);
    let path = log_file_path();
    rotate_if_needed(&path);
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = file.write_all(line.as_bytes());
        let _ = file.flush();
    }
    eprint!("{line}");
}

pub fn install_panic_hook() {
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log_line("PANIC", &format!("{info}"));
        prev(info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_log_writes_to_logs_directory() {
        log_line("TEST", "startup logger check");
        let path = log_file_path();
        assert!(path.exists());
        let content = fs::read_to_string(&path).unwrap_or_default();
        assert!(content.contains("startup logger check"));
    }
}
