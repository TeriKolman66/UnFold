// #TeriKolman66
use serde::Serialize;
use std::{
    fs,
    io::{Read, Write},
    path::Path,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{path::BaseDirectory, Manager};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PythonResult {
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
    timed_out: bool,
}

#[tauri::command]
fn run_python(code: String) -> Result<PythonResult, String> {
    if code.len() > 65_536 {
        return Err("Python file is too large to run (64 KB limit).".into());
    }
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let folder = std::env::temp_dir().join(format!("unfold-python-{}-{nonce}", std::process::id()));
    fs::create_dir(&folder).map_err(|error| error.to_string())?;
    let script = folder.join("script.py");
    let output = folder.join("stdout.txt");
    let errors = folder.join("stderr.txt");
    let result = (|| {
        fs::write(&script, code).map_err(|error| error.to_string())?;
        let start =
            |program: &str, launcher: bool| -> Result<std::process::Child, std::io::Error> {
                let mut command = Command::new(program);
                if launcher {
                    command.arg("-3");
                }
                command
                    .args(["-I", "-S", "-B"])
                    .arg(&script)
                    .current_dir(&folder)
                    .stdin(Stdio::null())
                    .stdout(Stdio::from(fs::File::create(&output)?))
                    .stderr(Stdio::from(fs::File::create(&errors)?));
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    command.creation_flags(0x08000000);
                }
                command.spawn()
            };
        let mut child = start("py", true)
            .or_else(|_| start("python", false))
            .map_err(|_| "Python 3 was not found. Install Python, then try again.".to_string())?;
        let deadline = Instant::now() + Duration::from_secs(5);
        let (status, timed_out) = loop {
            if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
                break (status, false);
            }
            if Instant::now() >= deadline {
                let _ = child.kill();
                break (child.wait().map_err(|error| error.to_string())?, true);
            }
            thread::sleep(Duration::from_millis(30));
        };
        let read_limited = |path: &std::path::Path| -> Result<String, String> {
            let mut bytes = Vec::new();
            fs::File::open(path)
                .map_err(|error| error.to_string())?
                .take(32_769)
                .read_to_end(&mut bytes)
                .map_err(|error| error.to_string())?;
            let truncated = bytes.len() > 32_768;
            bytes.truncate(32_768);
            Ok(format!(
                "{}{}",
                String::from_utf8_lossy(&bytes),
                if truncated {
                    "\n…output truncated"
                } else {
                    ""
                }
            ))
        };
        Ok(PythonResult {
            stdout: read_limited(&output)?,
            stderr: read_limited(&errors)?,
            exit_code: status.code(),
            timed_out,
        })
    })();
    let _ = fs::remove_dir_all(&folder);
    result
}

#[tauri::command]
fn telegram_request(
    app: tauri::AppHandle,
    request: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let body = serde_json::to_vec(&request).map_err(|error| error.to_string())?;
    if body.len() > 100_000 {
        return Err("Telegram request is too large".into());
    }
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let folder =
        std::env::temp_dir().join(format!("unfold-telegram-{}-{nonce}", std::process::id()));
    fs::create_dir(&folder).map_err(|error| error.to_string())?;
    let result = (|| {
        let script = folder.join("bridge.py");
        let output = folder.join("output.json");
        let errors = folder.join("errors.txt");
        fs::write(&script, include_str!("../../scripts/telegram_bridge.py"))
            .map_err(|error| error.to_string())?;
        let start = |program: &Path,
                     launcher: bool,
                     python_script: bool|
         -> Result<std::process::Child, std::io::Error> {
            let mut command = Command::new(program);
            if launcher {
                command.arg("-3");
            }
            if python_script {
                command.arg("-I").arg(&script);
            }
            command
                .current_dir(&folder)
                .stdin(Stdio::piped())
                .stdout(Stdio::from(fs::File::create(&output)?))
                .stderr(Stdio::from(fs::File::create(&errors)?));
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }
            command.spawn()
        };
        let bundled = app
            .path()
            .resolve(
                "telegram-worker/unfold-telegram.exe",
                BaseDirectory::Resource,
            )
            .ok()
            .filter(|path| path.is_file());
        let mut child = if let Some(path) = bundled.as_deref() {
            start(path, false, false)
        } else {
            start(Path::new("py"), true, true).or_else(|_| start(Path::new("python"), false, true))
        }
        .map_err(|_| {
            "Telegram worker is unavailable. Build the worker or install Python 3 and Telethon."
                .to_string()
        })?;
        child
            .stdin
            .take()
            .ok_or("Telegram input unavailable")?
            .write_all(&body)
            .map_err(|error| error.to_string())?;
        let deadline = Instant::now() + Duration::from_secs(60);
        loop {
            if child
                .try_wait()
                .map_err(|error| error.to_string())?
                .is_some()
            {
                break;
            }
            if Instant::now() >= deadline {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Telegram request timed out".into());
            }
            thread::sleep(Duration::from_millis(50));
        }
        let mut bytes = Vec::new();
        fs::File::open(&output)
            .map_err(|error| error.to_string())?
            .take(4_000_001)
            .read_to_end(&mut bytes)
            .map_err(|error| error.to_string())?;
        if bytes.len() > 4_000_000 {
            return Err("Telegram output is too large".into());
        }
        serde_json::from_slice(&bytes)
            .map_err(|_| "Telegram process failed; check Python and Telethon installation".into())
    })();
    let _ = fs::remove_dir_all(&folder);
    result
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_persisted_scope::init())
        .invoke_handler(tauri::generate_handler![run_python, telegram_request])
        .run(tauri::generate_context!())
        .expect("error while running Unfold");
}
