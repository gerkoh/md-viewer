use std::collections::HashSet;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use rayon::prelude::*;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;

use crate::parser::{parse_file, ParsedDocument};

const ALLOWED_EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "mkd"];
const MAX_INPUT_PATHS: usize = 1024;
const MAX_TOTAL_MARKDOWN_BYTES: u64 = 128 * 1024 * 1024;
const MAX_PENDING_OPEN_PATHS: usize = 2048;
const DOC_PATHS_CHANGED_EVENT: &str = "doc-paths-changed";

#[derive(Debug, Clone)]
struct ValidatedPath {
    canonical: PathBuf,
    size_bytes: u64,
}

/// Thread-safe queue for file paths received via Finder open-with before the
/// webview is ready to consume them.
#[derive(Default)]
pub struct PendingOpenPaths(Mutex<Vec<String>>);

/// Manages a `notify` file-system watcher that tracks currently loaded
/// documents and emits change events to the frontend for live-reload.
#[derive(Default)]
pub struct LoadedFileWatcher(Mutex<LoadedFileWatcherInner>);

#[derive(Default)]
struct LoadedFileWatcherInner {
    watcher: Option<RecommendedWatcher>,
    watched: HashSet<PathBuf>,
}

impl PendingOpenPaths {
    /// Appends `paths` to the pending queue, deduplicating against already-queued
    /// entries. Returns the subset that was actually enqueued.
    pub fn enqueue_paths(&self, paths: Vec<String>) -> Vec<String> {
        if paths.is_empty() {
            return vec![];
        }

        let mut guard = self.0.lock().unwrap_or_else(|poison| poison.into_inner());
        let mut seen: HashSet<String> = guard.iter().cloned().collect();
        let mut queued = Vec::new();

        for raw in paths {
            let path = raw.trim();
            if path.is_empty() {
                continue;
            }

            if guard.len() >= MAX_PENDING_OPEN_PATHS {
                break;
            }

            let owned = path.to_string();
            if seen.insert(owned.clone()) {
                guard.push(owned.clone());
                queued.push(owned);
            }
        }

        queued
    }

    /// Drains and returns all queued paths, leaving the queue empty.
    pub fn take_all(&self) -> Vec<String> {
        let mut guard = self.0.lock().unwrap_or_else(|poison| poison.into_inner());
        std::mem::take(&mut *guard)
    }
}

#[derive(Debug, Clone, Serialize)]
struct ChangedPathsPayload {
    paths: Vec<String>,
}

impl LoadedFileWatcher {
    /// Reconciles the set of watched paths with `paths`: starts watching new
    /// entries, stops watching removed ones, and returns any warnings.
    pub fn sync_paths(&self, app: &AppHandle, paths: Vec<String>) -> Vec<String> {
        let (desired_paths, mut warnings) = collect_watchable_paths(paths);
        let mut guard = self.0.lock().unwrap_or_else(|poison| poison.into_inner());

        if guard.watcher.is_none() {
            match build_watcher(app.clone()) {
                Ok(watcher) => guard.watcher = Some(watcher),
                Err(e) => {
                    warnings.push(format!("File watcher unavailable: {}", e));
                    return warnings;
                }
            }
        }

        let current_paths = guard.watched.clone();
        let Some(watcher) = guard.watcher.as_mut() else {
            warnings.push("File watcher unavailable".into());
            return warnings;
        };
        for path in current_paths.difference(&desired_paths) {
            if let Err(e) = watcher.unwatch(path) {
                warnings.push(format!(
                    "Failed to stop watching '{}': {}",
                    path.display(),
                    e
                ));
            }
        }

        let mut next_watched = HashSet::new();
        for path in desired_paths {
            if current_paths.contains(&path) {
                next_watched.insert(path);
                continue;
            }

            match watcher.watch(&path, RecursiveMode::NonRecursive) {
                Ok(_) => {
                    next_watched.insert(path);
                }
                Err(e) => {
                    warnings.push(format!("Failed to watch '{}': {}", path.display(), e));
                }
            }
        }

        guard.watched = next_watched;
        warnings
    }
}

/// Result returned by parse commands, containing successfully parsed documents
/// and any non-fatal warnings encountered during validation or parsing.
#[derive(Debug, Clone, Serialize)]
pub struct ParseResult {
    pub docs: Vec<ParsedDocument>,
    pub warnings: Vec<String>,
}

fn build_watcher(app: AppHandle) -> Result<RecommendedWatcher, notify::Error> {
    notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        let Ok(event) = result else {
            return;
        };

        match event.kind {
            EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_) | EventKind::Any => {
            }
            _ => return,
        }

        emit_changed_paths(&app, event.paths);
    })
}

fn emit_changed_paths(app: &AppHandle, raw_paths: Vec<PathBuf>) {
    let mut unique = Vec::new();
    let mut seen = HashSet::new();

    for path in raw_paths {
        if !is_allowed_markdown_ext(&path) {
            continue;
        }

        let path_str = path.to_string_lossy().to_string();
        if path_str.is_empty() || !seen.insert(path_str.clone()) {
            continue;
        }
        unique.push(path_str);
    }

    if unique.is_empty() {
        return;
    }

    let _ = app.emit_to(
        "main",
        DOC_PATHS_CHANGED_EVENT,
        ChangedPathsPayload { paths: unique },
    );
}

#[tauri::command]
pub fn take_pending_open_paths(state: State<'_, PendingOpenPaths>) -> Vec<String> {
    state.take_all()
}

#[tauri::command]
pub fn watch_loaded_paths(
    app: AppHandle,
    state: State<'_, LoadedFileWatcher>,
    paths: Vec<String>,
) -> Vec<String> {
    state.sync_paths(&app, paths)
}

#[tauri::command]
pub async fn open_files(app: AppHandle) -> Result<ParseResult, String> {
    let files = app
        .dialog()
        .file()
        .set_title("Open Markdown Files")
        .add_filter("Markdown", ALLOWED_EXTENSIONS)
        .blocking_pick_files();

    let paths: Vec<PathBuf> = match files {
        Some(file_paths) => file_paths
            .iter()
            .filter_map(|fp| fp.as_path().map(|p| p.to_path_buf()))
            .collect(),
        None => {
            return Ok(ParseResult {
                docs: vec![],
                warnings: vec![],
            })
        }
    };

    let (validated, warnings) = collect_validated_paths(paths.iter().map(PathBuf::as_path));
    if validated.is_empty() {
        return Ok(ParseResult {
            docs: vec![],
            warnings,
        });
    }

    let mut result = parse_paths_inner(&validated)?;
    result.warnings.extend(warnings);
    Ok(result)
}

#[tauri::command]
pub async fn parse_paths(paths: Vec<String>) -> Result<ParseResult, String> {
    if paths.is_empty() {
        return Ok(ParseResult {
            docs: vec![],
            warnings: vec![],
        });
    }

    let (validated, warnings) = collect_validated_paths(paths.iter().map(Path::new));
    if validated.is_empty() {
        return Ok(ParseResult {
            docs: vec![],
            warnings,
        });
    }

    let mut result = parse_paths_inner(&validated)?;
    result.warnings.extend(warnings);
    Ok(result)
}

fn collect_validated_paths<'a>(
    paths: impl IntoIterator<Item = &'a Path>,
) -> (Vec<PathBuf>, Vec<String>) {
    let mut validated = Vec::new();
    let mut warnings = Vec::new();
    let mut seen = HashSet::new();
    let mut total_bytes: u64 = 0;
    for (index, raw) in paths.into_iter().enumerate() {
        if index >= MAX_INPUT_PATHS {
            warnings.push(format!(
                "Skipped remaining files: max {} paths per import",
                MAX_INPUT_PATHS
            ));
            break;
        }

        match validate_markdown_path(raw) {
            Ok(candidate) => {
                if !seen.insert(candidate.canonical.clone()) {
                    warnings.push(format!("Skipped duplicate '{}'", raw.display()));
                    continue;
                }

                if total_bytes.saturating_add(candidate.size_bytes) > MAX_TOTAL_MARKDOWN_BYTES {
                    warnings.push(format!(
                        "Skipped '{}': total selected markdown exceeds {} MiB",
                        raw.display(),
                        MAX_TOTAL_MARKDOWN_BYTES / (1024 * 1024)
                    ));
                    continue;
                }

                total_bytes = total_bytes.saturating_add(candidate.size_bytes);
                validated.push(candidate.canonical);
            }
            Err(msg) => warnings.push(msg),
        }
    }

    (validated, warnings)
}

fn validate_markdown_path(path: &Path) -> Result<ValidatedPath, String> {
    let canonical = path
        .canonicalize()
        .map_err(|e| format!("Cannot resolve path '{}': {}", path.display(), e))?;

    let metadata = canonical
        .metadata()
        .map_err(|e| format!("Cannot read metadata for '{}': {}", path.display(), e))?;
    if !metadata.is_file() {
        return Err(format!(
            "Rejected '{}': path is not a regular file",
            path.display()
        ));
    }

    if !is_allowed_markdown_ext(&canonical) {
        return Err(format!(
            "Rejected '{}': not a markdown file (.md, .markdown, .mdown, .mkd)",
            path.display()
        ));
    }

    Ok(ValidatedPath {
        canonical,
        size_bytes: metadata.len(),
    })
}

fn collect_watchable_paths(paths: Vec<String>) -> (HashSet<PathBuf>, Vec<String>) {
    let (unique, warnings) = collect_markdown_paths(paths, true);
    (unique.into_iter().collect(), warnings)
}

fn collect_markdown_paths(
    paths: Vec<String>,
    require_existing_file: bool,
) -> (Vec<PathBuf>, Vec<String>) {
    let mut unique = Vec::new();
    let mut warnings = Vec::new();
    let mut seen = HashSet::new();

    for (index, raw) in paths.into_iter().enumerate() {
        if index >= MAX_INPUT_PATHS {
            warnings.push(format!(
                "Skipped remaining files: max {} paths per import",
                MAX_INPUT_PATHS
            ));
            break;
        }

        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }

        let path = PathBuf::from(trimmed);
        if !is_allowed_markdown_ext(&path) {
            warnings.push(format!(
                "Skipped '{}': not a markdown file (.md, .markdown, .mdown, .mkd)",
                path.display()
            ));
            continue;
        }

        if require_existing_file && !path.is_file() {
            warnings.push(format!(
                "Skipped '{}': path is not a regular file",
                path.display()
            ));
            continue;
        }

        if seen.insert(path.clone()) {
            unique.push(path);
        }
    }

    (unique, warnings)
}

fn is_allowed_markdown_ext(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(OsStr::to_str)
        .map(str::to_lowercase)
        .unwrap_or_default();
    ALLOWED_EXTENSIONS.contains(&ext.as_str())
}

fn parse_paths_inner(paths: &[PathBuf]) -> Result<ParseResult, String> {
    let mut sorted: Vec<PathBuf> = paths.to_vec();
    sorted.sort_by(|a, b| {
        natord::compare(
            &a.file_name().unwrap_or_default().to_string_lossy(),
            &b.file_name().unwrap_or_default().to_string_lossy(),
        )
    });

    let results: Vec<Result<ParsedDocument, String>> = sorted
        .par_iter()
        .map(|path| parse_file(path.as_path()))
        .collect();

    let mut docs = Vec::with_capacity(sorted.len());
    let mut warnings = Vec::new();

    for (result, path) in results.into_iter().zip(&sorted) {
        match result {
            Ok(doc) => docs.push(doc),
            Err(e) => warnings.push(format!("Skipped '{}': {}", path.display(), e)),
        }
    }

    Ok(ParseResult { docs, warnings })
}

#[cfg(test)]
mod tests {
    use super::{
        collect_markdown_paths, collect_watchable_paths, is_allowed_markdown_ext,
        MAX_INPUT_PATHS,
    };
    use std::path::Path;

    #[test]
    fn markdown_extension_filter_accepts_supported_exts() {
        assert!(is_allowed_markdown_ext(Path::new("/tmp/a.md")));
        assert!(is_allowed_markdown_ext(Path::new("/tmp/a.markdown")));
        assert!(is_allowed_markdown_ext(Path::new("/tmp/a.mdown")));
        assert!(is_allowed_markdown_ext(Path::new("/tmp/a.mkd")));
        assert!(!is_allowed_markdown_ext(Path::new("/tmp/a.txt")));
    }

    #[test]
    fn loaded_probe_path_collection_deduplicates_and_validates() {
        let (paths, warnings) = collect_markdown_paths(vec![
            "/tmp/a.md".into(),
            "/tmp/a.md".into(),
            "/tmp/a.txt".into(),
            " ".into(),
            "/tmp/b.markdown".into(),
        ], false);

        let collected: Vec<String> = paths
            .into_iter()
            .map(|path| path.to_string_lossy().to_string())
            .collect();

        assert_eq!(collected, vec!["/tmp/a.md", "/tmp/b.markdown"]);
        assert_eq!(warnings.len(), 1);
        assert!(warnings[0].contains("not a markdown file"));
    }

    #[test]
    fn loaded_probe_path_collection_enforces_path_limit() {
        let mut many = Vec::new();
        for i in 0..(MAX_INPUT_PATHS + 2) {
            many.push(format!("/tmp/{}.md", i));
        }

        let (paths, warnings) = collect_markdown_paths(many, false);
        assert_eq!(paths.len(), MAX_INPUT_PATHS);
        assert_eq!(warnings.len(), 1);
        assert!(warnings[0].contains("max"));
    }

    #[test]
    fn watchable_path_collection_rejects_non_files() {
        let (paths, warnings) = collect_watchable_paths(vec![
            "/tmp/a.md".into(),
            "/tmp/does-not-exist.md".into(),
            "/tmp/a.txt".into(),
        ]);

        assert!(paths.iter().all(|path| path.extension().is_some()));
        assert!(!warnings.is_empty());
    }
}
