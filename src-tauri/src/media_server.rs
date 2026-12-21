use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

struct MediaServerState {
    port: u16,
    token: String,
    id_to_path: HashMap<String, PathBuf>,
    path_to_id: HashMap<String, String>,
    next_id: u64,
}

static SERVER_STATE: OnceLock<Mutex<MediaServerState>> = OnceLock::new();

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        Some("avi") => "video/x-msvideo",
        Some("ts") | Some("mts") => "video/mp2t",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("aac") | Some("m4a") => "audio/mp4",
        Some("flac") => "audio/flac",
        Some("ogg") => "audio/ogg",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("bmp") => "image/bmp",
        _ => "application/octet-stream",
    }
}

fn ensure_server_started() -> Result<&'static Mutex<MediaServerState>, String> {
    if let Some(lock) = SERVER_STATE.get() {
        return Ok(lock);
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to bind local media streaming server: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to inspect media server address: {e}"))?
        .port();

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(1);
    let token = format!("{:x}_{:x}", std::process::id(), nanos);

    let state = MediaServerState {
        port,
        token,
        id_to_path: HashMap::new(),
        path_to_id: HashMap::new(),
        next_id: 1,
    };

    let _ = SERVER_STATE.set(Mutex::new(state));
    crate::startup_log::log_line(
        "MEDIA_SERVER",
        &format!("Started local HTTP Range media server on 127.0.0.1:{port}"),
    );

    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            thread::spawn(move || {
                let _ = handle_connection(stream);
            });
        }
    });

    SERVER_STATE
        .get()
        .ok_or_else(|| "Media server failed to initialize".to_string())
}

pub fn register_media_file(file_path: &str) -> Result<String, String> {
    let path = PathBuf::from(file_path);
    if !path.exists() {
        return Err(format!("Media file does not exist: {file_path}"));
    }

    let lock = ensure_server_started()?;
    let mut state = lock
        .lock()
        .map_err(|_| "Media server lock poisoned".to_string())?;

    let key = file_path.to_ascii_lowercase();
    let id = if let Some(existing) = state.path_to_id.get(&key) {
        existing.clone()
    } else {
        let new_id = format!("m{}", state.next_id);
        state.next_id += 1;
        state.path_to_id.insert(key, new_id.clone());
        state.id_to_path.insert(new_id.clone(), path);
        new_id
    };

    Ok(format!(
        "http://127.0.0.1:{}/media/{}?t={}",
        state.port, id, state.token
    ))
}

fn parse_range_header(range_val: &str, file_len: u64) -> Option<(u64, u64)> {
    let spec = range_val.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;

    if file_len == 0 {
        return None;
    }

    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = file_len.saturating_sub(suffix);
        return Some((start, file_len - 1));
    }

    let start: u64 = start_s.parse().ok()?;
    if start >= file_len {
        return None;
    }
    let end = if end_s.is_empty() {
        file_len - 1
    } else {
        end_s.parse::<u64>().ok()?.min(file_len - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

fn handle_connection(mut stream: TcpStream) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }

    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return Ok(());
    }
    let method = parts[0];
    let target = parts[1];

    let mut range_header: Option<String> = None;
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line)?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
            }
        }
    }

    if method == "OPTIONS" {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range\r\nConnection: close\r\n\r\n";
        stream.write_all(resp.as_bytes())?;
        return Ok(());
    }

    if method != "GET" && method != "HEAD" {
        stream.write_all(b"HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n")?;
        return Ok(());
    }

    let (path_part, query_part) = target.split_once('?').unwrap_or((target, ""));
    let id = match path_part.strip_prefix("/media/") {
        Some(v) if !v.is_empty() => v,
        _ => {
            stream.write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n")?;
            return Ok(());
        }
    };

    let provided_token = query_part
        .split('&')
        .find_map(|pair| pair.strip_prefix("t="))
        .unwrap_or("");

    let file_path = {
        let Some(lock) = SERVER_STATE.get() else {
            return Ok(());
        };
        let Ok(state) = lock.lock() else {
            return Ok(());
        };
        if provided_token != state.token {
            stream.write_all(b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")?;
            return Ok(());
        }
        match state.id_to_path.get(id) {
            Some(p) => p.clone(),
            None => {
                stream.write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n")?;
                return Ok(());
            }
        }
    };

    let mut file = match File::open(&file_path) {
        Ok(f) => f,
        Err(_) => {
            stream.write_all(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n")?;
            return Ok(());
        }
    };
    let file_len = file.metadata()?.len();
    let mime = mime_for_path(&file_path);

    if let Some(ref rng) = range_header {
        if let Some((start, end)) = parse_range_header(rng, file_len) {
            let chunk_len = end - start + 1;
            let header = format!(
                "HTTP/1.1 206 Partial Content\r\n\
                 Content-Type: {mime}\r\n\
                 Content-Length: {chunk_len}\r\n\
                 Content-Range: bytes {start}-{end}/{file_len}\r\n\
                 Accept-Ranges: bytes\r\n\
                 Access-Control-Allow-Origin: *\r\n\
                 Cache-Control: no-store\r\n\
                 Connection: close\r\n\r\n"
            );
            stream.write_all(header.as_bytes())?;
            if method == "GET" {
                file.seek(SeekFrom::Start(start))?;
                let mut limited = file.take(chunk_len);
                let _ = std::io::copy(&mut limited, &mut stream);
            }
            let _ = stream.flush();
            let _ = stream.shutdown(Shutdown::Write);
            return Ok(());
        } else {
            let header = format!(
                "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{file_len}\r\nConnection: close\r\n\r\n"
            );
            stream.write_all(header.as_bytes())?;
            let _ = stream.flush();
            let _ = stream.shutdown(Shutdown::Write);
            return Ok(());
        }
    }

    let header = format!(
        "HTTP/1.1 200 OK\r\n\
         Content-Type: {mime}\r\n\
         Content-Length: {file_len}\r\n\
         Accept-Ranges: bytes\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Cache-Control: no-store\r\n\
         Connection: close\r\n\r\n"
    );
    stream.write_all(header.as_bytes())?;
    if method == "GET" {
        let _ = std::io::copy(&mut file, &mut stream);
    }
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
    Ok(())
}

/// Functional playback fallback: transcodes an unsupported video codec (e.g. MKV/HEVC/ProRes)
/// into a lightweight H.264/AAC MP4 preview proxy in `D:\VyroDev\media\cache\proxies\`
/// using Intel QSV (`h264_qsv`) with automatic CPU (`libx264`) fallback.
pub fn generate_preview_fallback_file(file_path: &str) -> Result<String, String> {
    let src = Path::new(file_path);
    if !src.exists() {
        return Err(format!("Source file not found: {file_path}"));
    }

    let proxy_dir = PathBuf::from(r"D:\VyroDev\media\cache\proxies");
    let dir = if fs::create_dir_all(&proxy_dir).is_ok() {
        proxy_dir
    } else {
        let fb = std::env::temp_dir().join("vyro-proxies");
        let _ = fs::create_dir_all(&fb);
        fb
    };

    // Deterministic cache key based on path + file size
    let size = fs::metadata(src).map(|m| m.len()).unwrap_or(0);
    let mut hash: u64 = 14695981039346656037;
    for b in file_path.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(1099511628211);
    }
    hash ^= size;
    let out_path = dir.join(format!("preview_{hash:016x}.mp4"));
    if out_path.exists() && fs::metadata(&out_path).map(|m| m.len() > 1024).unwrap_or(false) {
        return register_media_file(&out_path.to_string_lossy());
    }

    let ffmpeg = if Path::new(r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe").exists() {
        r"D:\VyroDev\tools\ffmpeg\bin\ffmpeg.exe"
    } else {
        "ffmpeg"
    };

    let out_str = out_path.to_string_lossy().to_string();

    // Try Intel QSV first, then CPU libx264 fallback
    let qsv_status = Command::new(ffmpeg)
        .args([
            "-y",
            "-i",
            file_path,
            "-vf",
            "scale=-2:min(720\\,ih)",
            "-c:v",
            "h264_qsv",
            "-preset",
            "veryfast",
            "-global_quality",
            "26",
            "-pix_fmt",
            "nv12",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            &out_str,
        ])
        .status();

    let qsv_ok = qsv_status.map(|s| s.success()).unwrap_or(false)
        && fs::metadata(&out_path).map(|m| m.len() > 1024).unwrap_or(false);

    if !qsv_ok {
        crate::startup_log::log_line(
            "PLAYBACK_FALLBACK",
            &format!("QSV preview transcode unavailable for {file_path}, falling back to libx264"),
        );
        let cpu_status = Command::new(ffmpeg)
            .args([
                "-y",
                "-i",
                file_path,
                "-vf",
                "scale=-2:min(720\\,ih)",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-crf",
                "25",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                &out_str,
            ])
            .status()
            .map_err(|e| format!("FFmpeg fallback transcode failed to launch: {e}"))?;

        if !cpu_status.success() {
            return Err("FFmpeg fallback preview transcode failed.".into());
        }
    }

    register_media_file(&out_str)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn streams_local_file_with_http_206_range_and_double_dot_filename() {
        let dir = std::env::temp_dir().join("vyro_media_srv_test");
        let _ = fs::create_dir_all(&dir);
        let path = dir.join("1. Test Video..mp4");
        fs::write(&path, b"0123456789ABCDEF").unwrap();

        let url = register_media_file(&path.to_string_lossy()).unwrap();
        assert!(url.starts_with("http://127.0.0.1:"));

        // Parse port & path from URL and issue a real HTTP Range request
        let without_scheme = url.strip_prefix("http://").unwrap();
        let (addr, req_path) = without_scheme.split_once('/').unwrap();
        let mut sock = TcpStream::connect(addr).unwrap();
        let req = format!(
            "GET /{req_path} HTTP/1.1\r\nHost: {addr}\r\nRange: bytes=4-9\r\nConnection: close\r\n\r\n"
        );
        sock.write_all(req.as_bytes()).unwrap();
        let mut resp = String::new();
        sock.read_to_string(&mut resp).unwrap();

        assert!(resp.starts_with("HTTP/1.1 206 Partial Content"));
        assert!(resp.contains("Content-Range: bytes 4-9/16"));
        assert!(resp.ends_with("456789"));

        let _ = fs::remove_file(&path);
    }
}
