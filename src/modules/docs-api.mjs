function logWarnings(prefix, warnings) {
  if (Array.isArray(warnings) && warnings.length > 0) {
    console.warn(`${prefix} warnings:`, warnings);
  }
}

/**
 * Thin wrapper around Tauri `invoke` calls for document-related commands.
 * Logs backend warnings to the console automatically.
 *
 * @param {object} options
 * @param {Function} options.invoke - Tauri `invoke` function.
 */
export function createDocsApi({ invoke }) {
  async function openFiles() {
    const result = await invoke("open_files");
    logWarnings("open_files", result?.warnings);
    return result;
  }

  async function parsePaths(paths, context = "parse_paths") {
    const result = await invoke("parse_paths", { paths });
    logWarnings(context, result?.warnings);
    return result;
  }

  async function takePendingOpenPaths() {
    return invoke("take_pending_open_paths");
  }

  async function watchLoadedPaths(paths) {
    const warnings = await invoke("watch_loaded_paths", { paths });
    logWarnings("watch_loaded_paths", warnings);
    return warnings;
  }

  return {
    openFiles,
    parsePaths,
    takePendingOpenPaths,
    watchLoadedPaths,
  };
}
