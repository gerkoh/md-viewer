mod commands;
mod highlight;
mod parser;

use std::path::PathBuf;

use commands::{
    open_files, parse_paths, take_pending_open_paths,
    watch_loaded_paths, LoadedFileWatcher, PendingOpenPaths,
};
use serde::Serialize;
use tauri::{Emitter, Manager, RunEvent};

const FINDER_OPEN_EVENT: &str = "finder-open-paths";

#[derive(Debug, Clone, Serialize)]
struct FinderOpenPayload {
    paths: Vec<String>,
}

fn should_skip_open_arg(raw: &str) -> bool {
    raw.starts_with("-psn_") || raw.starts_with("--")
}

fn collect_paths_from_arg_strings<'a>(args: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut paths = Vec::new();

    for raw in args {
        if should_skip_open_arg(raw) {
            continue;
        }

        let path = PathBuf::from(raw);
        if path.is_file() {
            paths.push(path.to_string_lossy().to_string());
        }
    }

    paths
}

fn collect_startup_file_paths() -> Vec<String> {
    let args: Vec<String> = std::env::args_os()
        .skip(1)
        .map(|arg| arg.to_string_lossy().to_string())
        .collect();
    collect_paths_from_arg_strings(args.iter().map(String::as_str))
}

fn queue_and_emit_open_paths(app: &tauri::AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }

    let queued = app.state::<PendingOpenPaths>().enqueue_paths(paths);
    if queued.is_empty() {
        return;
    }

    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
    }

    let _ = app.emit_to(
        "main",
        FINDER_OPEN_EVENT,
        FinderOpenPayload { paths: queued },
    );
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(PendingOpenPaths::default())
        .manage(LoadedFileWatcher::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // Finder launches a second app process on file open if no single-instance
            // forwarding is configured. Forward those file paths into the existing window.
            let paths = collect_paths_from_arg_strings(argv.iter().skip(1).map(String::as_str));
            queue_and_emit_open_paths(app, paths);
        }))
        .invoke_handler(tauri::generate_handler![
            open_files,
            parse_paths,
            watch_loaded_paths,
            take_pending_open_paths
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| match event {
        RunEvent::Ready => {
            queue_and_emit_open_paths(app_handle, collect_startup_file_paths());
        }
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        RunEvent::Opened { urls } => {
            let paths = urls
                .into_iter()
                .filter(|url| url.scheme() == "file")
                .filter_map(|url| url.to_file_path().ok())
                .filter(|path| path.is_file())
                .map(|path| path.to_string_lossy().to_string())
                .collect();

            queue_and_emit_open_paths(app_handle, paths);
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::{collect_paths_from_arg_strings, should_skip_open_arg};

    #[test]
    fn skips_macos_process_and_long_flags() {
        assert!(should_skip_open_arg("-psn_0_12345"));
        assert!(should_skip_open_arg("--verbose"));
        assert!(!should_skip_open_arg("notes.md"));
    }

    #[test]
    fn collects_only_existing_file_paths() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time before unix epoch")
            .as_nanos();
        let file_path = std::env::temp_dir().join(format!("md-viewer-test-{}.md", stamp));
        fs::write(&file_path, "# test").expect("write temp file");

        let file_str = file_path.to_string_lossy().to_string();
        let collected = collect_paths_from_arg_strings([
            "--ignored",
            "-psn_0_1234",
            file_str.as_str(),
            "/path/that/does/not/exist.md",
        ]);

        assert_eq!(collected, vec![file_str.clone()]);
        let _ = fs::remove_file(file_path);
    }
}
