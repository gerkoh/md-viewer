import { createPreferencesController } from "./modules/preferences.mjs";
import { createDocumentsController } from "./modules/documents.mjs";
import { createFileListController } from "./modules/file-list.mjs";
import { createExternalDropController } from "./modules/external-drop.mjs";
import { createDocsApi } from "./modules/docs-api.mjs";
import { createLiveReloadController } from "./modules/live-reload.mjs";
import { isPrimaryModifierPressed } from "./modules/keyboard.mjs";
import {
  sanitizeIncomingPaths,
  getDocPath,
  filterUniqueDocs,
} from "./modules/docs-ingest.mjs";

const { invoke } = window.__TAURI__.core;
const listen = window.__TAURI__?.event?.listen;
const FINDER_OPEN_EVENT = "finder-open-paths";
const DOC_PATHS_CHANGED_EVENT = "doc-paths-changed";

const state = {
  docs: [],
  activeIndex: -1,
  sidebarOpen: true,
  theme: "light",
  zoom: 1,
};

const $ = (sel) => document.querySelector(sel);
const sidebar = $("#sidebar");
const fileList = $("#file-list");
const fileCount = $("#file-count");
const sidebarEmpty = $("#sidebar-empty");
const content = $("#content");
const docnav = $("#docnav");
const dropzone = $("#dropzone");
const btnOpen = $("#btn-open");
const btnClear = $("#btn-clear");
const btnOpenEmpty = $("#btn-open-empty");
const themeSwitcher = $("#theme-switcher");

const docsApi = createDocsApi({ invoke });

function getLoadedDocPaths() {
  return sanitizeIncomingPaths(state.docs.map(getDocPath));
}

async function applyChangedDocs(paths) {
  const changedPaths = sanitizeIncomingPaths(paths);
  if (changedPaths.length === 0) return;

  try {
    const result = await docsApi.parsePaths(changedPaths, "parse_paths (live-reload)");

    const nextByPath = new Map();
    for (const doc of result.docs ?? []) {
      const path = getDocPath(doc);
      if (path) nextByPath.set(path, doc);
    }
    if (nextByPath.size === 0) return;

    let hasChange = false;
    state.docs = state.docs.map((existingDoc) => {
      const path = getDocPath(existingDoc);
      const replacement = nextByPath.get(path);
      if (!replacement) return existingDoc;
      hasChange = true;
      return replacement;
    });
    if (!hasChange) return;

    const previousScrollTop = content.scrollTop;
    const patched = documentsController.updateDocumentsByPath(nextByPath);
    if (!patched) {
      renderAll({ resetScroll: false });
    }
    content.scrollTop = previousScrollTop;
  } catch (e) {
    console.warn("auto-reload parse_paths failed:", e);
  }
}

function toggleSidebar(forceState) {
  const shouldOpen = forceState !== undefined ? forceState : !state.sidebarOpen;
  state.sidebarOpen = shouldOpen;
  sidebar.classList.toggle("collapsed", !shouldOpen);
}

let fileListController = null;

const documentsController = createDocumentsController({
  state,
  content,
  docnav,
  onActiveRequest: (index) => {
    fileListController?.setActiveFile(index);
  },
});

function renderAll({ resetScroll = true } = {}) {
  fileListController.renderFileList();
  documentsController.renderDocuments();
  if (resetScroll) content.scrollTop = 0;
}

function setDocs(docs) {
  state.docs = docs;
  state.activeIndex = docs.length > 0 ? 0 : -1;
}

function appendDocsToUI(docsToAdd) {
  if (docsToAdd.length === 0) return;
  if (state.docs.length === 0) {
    setDocs(docsToAdd);
    renderAll();
    return;
  }

  const startIndex = state.docs.length;
  state.docs.push(...docsToAdd);
  fileListController.renderFileList();
  documentsController.appendDocuments(docsToAdd, startIndex);
}

async function syncWatchedPaths() {
  await liveReloadController.syncWatchedPaths();
}

const liveReloadController = createLiveReloadController({
  eventName: DOC_PATHS_CHANGED_EVENT,
  listen,
  normalizePaths: sanitizeIncomingPaths,
  getLoadedDocPaths,
  watchLoadedPaths: docsApi.watchLoadedPaths,
  onChangedPaths: applyChangedDocs,
  onError: (context, error) => {
    console.warn(context, error);
  },
});

fileListController = createFileListController({
  state,
  fileList,
  fileCount,
  sidebarEmpty,
  clearAllButton: btnClear,
  setNavActive: documentsController.setNavActive,
  onOpenAtIndex: (index) => {
    documentsController.scrollToDoc(index);
  },
  onDocsChanged: () => {
    renderAll();
    void syncWatchedPaths();
  },
});

const preferencesController = createPreferencesController({ state, themeSwitcher });

async function openFiles() {
  try {
    const result = await docsApi.openFiles();
    if (result.docs?.length > 0) {
      const uniqueDocs = filterUniqueDocs(result.docs);
      if (uniqueDocs.length === 0) return;

      setDocs(uniqueDocs);
      renderAll();
      await syncWatchedPaths();
    }
  } catch (e) {
    console.error("open_files failed:", e);
  }
}

async function addPaths(paths) {
  const normalizedPaths = sanitizeIncomingPaths(paths);
  if (normalizedPaths.length === 0) return;

  try {
    const result = await docsApi.parsePaths(normalizedPaths);
    if (result.docs?.length > 0) {
      const docsToAdd = filterUniqueDocs(result.docs, getLoadedDocPaths());
      if (docsToAdd.length === 0) return;

      appendDocsToUI(docsToAdd);
      await syncWatchedPaths();
    }
  } catch (e) {
    console.error("parse_paths failed:", e);
  }
}

async function consumePendingFinderOpenPaths(seedPaths = []) {
  let queuedPaths = [];

  try {
    const pending = await docsApi.takePendingOpenPaths();
    queuedPaths = Array.isArray(pending) ? pending : [];
  } catch (e) {
    console.warn("take_pending_open_paths failed:", e);
  }

  const merged = [...(Array.isArray(seedPaths) ? seedPaths : []), ...queuedPaths];
  if (merged.length > 0) {
    await addPaths(merged);
  }
}

async function setupFinderOpenHandlers() {
  await consumePendingFinderOpenPaths();

  if (typeof listen !== "function") return;

  try {
    await listen(FINDER_OPEN_EVENT, async (event) => {
      const paths = event?.payload?.paths ?? [];
      await consumePendingFinderOpenPaths(paths);
    });
  } catch (e) {
    console.warn("Finder open listener failed:", e);
  }
}

const externalDropController = createExternalDropController({
  dropzone,
  onDroppedPaths: addPaths,
});

function handleKeydown(e) {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const primary = isPrimaryModifierPressed(e);

  if (preferencesController.handleZoomShortcut(e)) return;

  if (primary && !e.shiftKey && !e.altKey && key === "o") {
    e.preventDefault();
    openFiles();
    return;
  }

  if (primary && !e.shiftKey && !e.altKey && key === "b") {
    e.preventDefault();
    toggleSidebar();
    return;
  }

  if (state.docs.length < 2) return;

  if (primary && !e.shiftKey && !e.altKey && e.key === "ArrowDown") {
    e.preventDefault();
    const next = Math.min(state.activeIndex + 1, state.docs.length - 1);
    documentsController.scrollToDoc(next);
    fileListController.setActiveFile(next);
  } else if (primary && !e.shiftKey && !e.altKey && e.key === "ArrowUp") {
    e.preventDefault();
    const prev = Math.max(state.activeIndex - 1, 0);
    documentsController.scrollToDoc(prev);
    fileListController.setActiveFile(prev);
  }
}

async function init() {
  btnOpen.addEventListener("click", openFiles);
  btnOpenEmpty.addEventListener("click", openFiles);
  themeSwitcher.addEventListener("click", preferencesController.handleThemeClick);
  document.addEventListener("keydown", handleKeydown);

  fileListController.bind();
  documentsController.bind();
  externalDropController.setup();

  preferencesController.init();
  fileListController.renderFileList();
  await setupFinderOpenHandlers();
  await liveReloadController.setup();
}

init();
