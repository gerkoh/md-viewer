function hasTransferType(types, wanted) {
  if (!types) return false;
  if (typeof types.includes === "function") return types.includes(wanted);
  if (typeof types.contains === "function") return types.contains(wanted);
  return Array.from(types).includes(wanted);
}

function isExternalDrag(e) {
  return !!e.dataTransfer && hasTransferType(e.dataTransfer.types, "Files");
}

function toFileSystemPath(value) {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  if (!raw) return "";

  if (/^file:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.protocol !== "file:") return "";

      const decodedPath = decodeURIComponent(url.pathname || "");
      if (/^[A-Za-z]:/.test(decodedPath.slice(1))) return decodedPath.slice(1);
      return decodedPath;
    } catch {
      return "";
    }
  }

  return raw;
}

function splitTextPaths(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) return [];
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map(toFileSystemPath)
    .filter(Boolean);
}

function extractDropPaths(e) {
  const fromFiles = Array.from(e?.dataTransfer?.files ?? [])
    .map((file) => (typeof file?.path === "string" ? file.path : ""))
    .filter(Boolean);

  const fromUriList = splitTextPaths(e?.dataTransfer?.getData?.("text/uri-list"));
  const fromPlainText = splitTextPaths(e?.dataTransfer?.getData?.("text/plain"));

  return Array.from(new Set([...fromFiles, ...fromUriList, ...fromPlainText]));
}

/**
 * Handles external file drops into the app, supporting both the native Tauri
 * drag-drop API and the HTML5 fallback.
 *
 * @param {object} options
 * @param {HTMLElement} options.dropzone - Overlay element shown during drag.
 * @param {(paths: string[]) => Promise<void>} options.onDroppedPaths - Called with resolved file paths.
 */
export function createExternalDropController({ dropzone, onDroppedPaths }) {
  let externalDragCount = 0;

  function setDropzoneVisible(visible) {
    dropzone.classList.toggle("hidden", !visible);
  }

  async function handleDroppedPaths(paths) {
    const normalized = Array.from(new Set(
      (paths ?? [])
        .map(toFileSystemPath)
        .filter(Boolean),
    ));
    if (normalized.length > 0) await onDroppedPaths(normalized);
  }

  function handleDragEnter(e) {
    if (!isExternalDrag(e)) return;
    e.preventDefault();
    externalDragCount++;
    if (externalDragCount === 1) setDropzoneVisible(true);
  }

  function handleDragLeave(e) {
    if (!isExternalDrag(e)) return;
    e.preventDefault();
    externalDragCount--;
    if (externalDragCount <= 0) {
      externalDragCount = 0;
      setDropzoneVisible(false);
    }
  }

  function handleDragOver(e) {
    if (!isExternalDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }

  async function handleDrop(e) {
    if (!isExternalDrag(e)) return;
    e.preventDefault();
    externalDragCount = 0;
    setDropzoneVisible(false);

    await handleDroppedPaths(extractDropPaths(e));
  }

  function registerHtml5DropHandlers() {
    document.addEventListener("dragenter", handleDragEnter);
    document.addEventListener("dragleave", handleDragLeave);
    document.addEventListener("dragover", handleDragOver);
    document.addEventListener("drop", handleDrop);
  }

  function setup() {
    const getCurrentWebview = window.__TAURI__?.webview?.getCurrentWebview;
    if (typeof getCurrentWebview !== "function") {
      registerHtml5DropHandlers();
      return;
    }

    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        const payload = event?.payload;
        if (!payload) return;

        if (payload.type === "enter" || payload.type === "over") {
          setDropzoneVisible(true);
          return;
        }

        if (payload.type === "leave") {
          externalDragCount = 0;
          setDropzoneVisible(false);
          return;
        }

        if (payload.type === "drop") {
          externalDragCount = 0;
          setDropzoneVisible(false);
          await handleDroppedPaths(payload.paths ?? []);
        }
      })
      .catch((err) => {
        console.warn("Tauri file drop listener failed, using HTML5 fallback:", err);
        registerHtml5DropHandlers();
      });
  }

  return { setup };
}
