/**
 * Listens for file-system change events from the Rust backend and debounces
 * them into batched re-parse requests for live-reload.
 *
 * @param {object} options
 * @param {string} options.eventName - Tauri event name for changed paths.
 * @param {Function} options.listen - Tauri `listen` function.
 * @param {(paths: string[]) => string[]} options.normalizePaths - Deduplicates/trims paths.
 * @param {() => string[]} options.getLoadedDocPaths - Returns currently loaded file paths.
 * @param {(paths: string[]) => Promise<void>} options.watchLoadedPaths - Syncs the backend watcher.
 * @param {(paths: string[]) => Promise<void>} options.onChangedPaths - Called with changed paths to re-parse.
 * @param {(context: string, error: unknown) => void} [options.onError] - Error handler.
 */
export function createLiveReloadController({
  eventName,
  listen,
  normalizePaths,
  getLoadedDocPaths,
  watchLoadedPaths,
  onChangedPaths,
  onError = (context, error) => {
    console.warn(`${context}:`, error);
  },
}) {
  let pendingPaths = new Set();
  let inFlight = false;
  let listenerBound = false;

  async function flushPending() {
    if (inFlight || pendingPaths.size === 0) return;
    inFlight = true;

    try {
      const paths = Array.from(pendingPaths);
      pendingPaths = new Set();
      await onChangedPaths(paths);
    } catch (e) {
      onError("live-reload flush failed", e);
    } finally {
      inFlight = false;
      if (pendingPaths.size > 0) {
        void flushPending();
      }
    }
  }

  function enqueue(paths) {
    for (const path of normalizePaths(paths)) {
      pendingPaths.add(path);
    }
    void flushPending();
  }

  async function syncWatchedPaths() {
    try {
      await watchLoadedPaths(getLoadedDocPaths());
    } catch (e) {
      onError("watch_loaded_paths failed", e);
    }
  }

  async function setup() {
    await syncWatchedPaths();
    if (listenerBound || typeof listen !== "function") return;

    try {
      await listen(eventName, (event) => {
        const paths = event?.payload?.paths ?? [];
        enqueue(paths);
      });
      listenerBound = true;
    } catch (e) {
      onError("Live-reload listener failed", e);
    }
  }

  return {
    setup,
    syncWatchedPaths,
  };
}
