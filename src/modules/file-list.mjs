import {
  getDropTargetFromElements,
  getInsertIndexFromDropTarget,
} from "./reorder-logic.mjs";
import { applyReorderState } from "./reorder-state.mjs";
import { toDocLabel } from "./doc-label.mjs";

const MD_ICON_SVG = `<svg class="file-icon" width="16" height="16" viewBox="0 0 16 16" fill="none">
  <path d="M4 1.5h5.586a1 1 0 01.707.293l2.414 2.414a1 1 0 01.293.707V13.5a1 1 0 01-1 1H4a1 1 0 01-1-1v-11a1 1 0 011-1z" stroke="currentColor" stroke-width="1"/>
  <path d="M5.5 8.5l1.5 2 1.5-2M10 8.5v3" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const fileIconTemplate = document.createElement("template");
fileIconTemplate.innerHTML = MD_ICON_SVG.trim();

function parseItemIndex(item) {
  const index = Number.parseInt(item?.dataset?.index ?? "", 10);
  return Number.isInteger(index) && index >= 0 ? index : null;
}

/**
 * Manages the sidebar file list: rendering, selection, removal, drag-to-reorder,
 * and the clear-all action.
 *
 * @param {object} options
 * @param {object} options.state - Shared app state (`docs`, `activeIndex`).
 * @param {HTMLElement} options.fileList - `<ul>` element for file items.
 * @param {HTMLElement} options.fileCount - Badge element showing the file count.
 * @param {HTMLElement} options.sidebarEmpty - Empty-state placeholder element.
 * @param {HTMLElement} options.clearAllButton - Button that clears all files.
 * @param {(prev: number, index: number) => void} options.setNavActive - Updates the doc-nav indicator.
 * @param {(index: number) => void} options.onOpenAtIndex - Called when a file is selected.
 * @param {() => void} options.onDocsChanged - Called after docs are removed or reordered.
 */
export function createFileListController({
  state,
  fileList,
  fileCount,
  sidebarEmpty,
  clearAllButton,
  setNavActive,
  onOpenAtIndex,
  onDocsChanged,
}) {
  function renderFileList() {
    const hasFiles = state.docs.length > 0;
    sidebarEmpty.classList.toggle("hidden", hasFiles);
    fileCount.textContent = hasFiles ? state.docs.length : "";
    if (clearAllButton) clearAllButton.disabled = !hasFiles;

    const fragment = document.createDocumentFragment();

    state.docs.forEach((doc, i) => {
      const li = document.createElement("li");
      li.className = "file-item";
      if (i === state.activeIndex) li.classList.add("active");
      li.dataset.index = String(i);

      const icon = fileIconTemplate.content.firstElementChild?.cloneNode(true);
      if (icon) li.appendChild(icon);

      const name = document.createElement("span");
      name.className = "file-name";
      name.title = doc.name;
      name.textContent = toDocLabel(doc.name);
      li.appendChild(name);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "file-remove";
      removeBtn.title = "Remove";
      removeBtn.setAttribute("aria-label", "Remove file");
      removeBtn.textContent = "×";
      li.appendChild(removeBtn);

      fragment.appendChild(li);
    });

    fileList.textContent = "";
    fileList.appendChild(fragment);
  }

  function setActiveFile(index) {
    if (index === state.activeIndex) return;
    const prev = state.activeIndex;
    state.activeIndex = index;

    const items = fileList.children;
    if (prev >= 0 && prev < items.length) items[prev].classList.remove("active");
    if (index >= 0 && index < items.length) items[index].classList.add("active");

    setNavActive(prev, index);
  }

  function removeDoc(index) {
    state.docs.splice(index, 1);
    if (state.docs.length === 0) {
      state.activeIndex = -1;
    } else if (state.activeIndex >= state.docs.length) {
      state.activeIndex = state.docs.length - 1;
    } else if (state.activeIndex > index) {
      state.activeIndex--;
    }
    onDocsChanged();
  }

  function clearAllDocs() {
    if (state.docs.length === 0) return;
    state.docs = [];
    state.activeIndex = -1;
    onDocsChanged();
  }

  function onFileListClick(e) {
    const removeBtn = e.target.closest(".file-remove");
    if (removeBtn) {
      e.stopPropagation();
      const item = removeBtn.closest(".file-item");
      const index = parseItemIndex(item);
      if (index !== null) removeDoc(index);
      return;
    }

    const item = e.target.closest(".file-item");
    if (item) {
      const index = parseItemIndex(item);
      if (index === null) return;
      setActiveFile(index);
      onOpenAtIndex(index);
    }
  }

  function onReorderPointerDown(e) {
    const item = e.target.closest(".file-item");
    if (!item || e.target.closest(".file-remove") || e.button !== 0) return;

    const index = parseItemIndex(item);
    if (index === null) return;
    const startY = e.clientY;
    let lastY = startY;
    let lastX = e.clientX;
    let dragging = false;
    let dropTarget = null;
    let dropClassEl = null;
    let dropClassName = "";

    const updateDropIndicator = (target) => {
      const nextEl = target?.el ?? null;
      const nextClassName = target ? (target.position === "above" ? "drop-above" : "drop-below") : "";

      if (dropClassEl === nextEl && dropClassName === nextClassName) {
        dropTarget = target;
        return;
      }

      if (dropClassEl) {
        dropClassEl.classList.remove("drop-above", "drop-below");
      }

      dropClassEl = nextEl;
      dropClassName = nextClassName;
      if (dropClassEl) {
        dropClassEl.classList.add(dropClassName);
      }
      dropTarget = target;
    };

    const cleanup = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onCancel);
      item.classList.remove("dragging");
      fileList.classList.remove("reordering");
      document.body.classList.remove("dragging-reorder");
      updateDropIndicator(null);
    };

    const onMove = (ev) => {
      lastY = ev.clientY;
      lastX = ev.clientX;

      if (!dragging && Math.abs(lastY - startY) > 4) {
        dragging = true;
        item.classList.add("dragging");
        fileList.classList.add("reordering");
        document.body.classList.add("dragging-reorder");
      }
      if (!dragging) return;

      ev.preventDefault();
      updateDropIndicator(getDropTarget(lastX, lastY, index));
    };

    const onUp = (ev) => {
      const wasDragging = dragging;
      const releaseX = Number.isFinite(ev?.clientX) ? ev.clientX : lastX;
      const releaseY = Number.isFinite(ev?.clientY) ? ev.clientY : lastY;
      const target = wasDragging
        ? getDropTarget(releaseX, releaseY, index) ?? dropTarget
        : dropTarget;
      cleanup();

      if (!wasDragging) return;

      if (target) {
        const insertAt = getInsertIndexFromDropTarget(target);
        if (insertAt === null) return;

        const result = applyReorderState(state.docs, state.activeIndex, index, insertAt);
        if (!result.moved) return;

        state.docs = result.docs;
        state.activeIndex = result.activeIndex;
        onDocsChanged();
      }
    };

    const onCancel = () => {
      cleanup();
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onCancel);
  }

  function getDropTarget(clientX, clientY, srcIndex) {
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      const hoveredItem = document.elementFromPoint(clientX, clientY)?.closest?.(".file-item");
      if (hoveredItem && hoveredItem.parentElement === fileList) {
        const hoveredIndex = parseItemIndex(hoveredItem);
        if (hoveredIndex !== null) {
          if (hoveredIndex === srcIndex) {
            return getDropTargetNearSource(clientY, srcIndex);
          }
          const rect = hoveredItem.getBoundingClientRect();
          const mid = rect.top + rect.height / 2;
          return {
            el: hoveredItem,
            position: clientY < mid ? "above" : "below",
          };
        }
      }
    }

    return getDropTargetFromElements(fileList.children, clientY, srcIndex);
  }

  function getDropTargetNearSource(clientY, srcIndex) {
    const srcItem = fileList.children[srcIndex];
    if (!srcItem) return null;

    const rect = srcItem.getBoundingClientRect();
    const mid = rect.top + rect.height / 2;

    if (clientY < mid) {
      const prev = fileList.children[srcIndex - 1];
      if (prev) return { el: prev, position: "below" };
      const next = fileList.children[srcIndex + 1];
      return next ? { el: next, position: "above" } : null;
    }

    const next = fileList.children[srcIndex + 1];
    if (next) return { el: next, position: "above" };
    const prev = fileList.children[srcIndex - 1];
    return prev ? { el: prev, position: "below" } : null;
  }

  function bind() {
    fileList.addEventListener("click", onFileListClick);
    fileList.addEventListener("pointerdown", onReorderPointerDown);
    clearAllButton?.addEventListener("click", clearAllDocs);
  }

  return {
    bind,
    renderFileList,
    setActiveFile,
    clearAllDocs,
  };
}
