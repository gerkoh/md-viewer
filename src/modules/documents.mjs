import { toDocLabel } from "./doc-label.mjs";
import { classifyLinkHref } from "./link-policy.mjs";
import { findActiveIndexByScrollTop } from "./active-index.mjs";

const OPENABLE_URL_RE = /^(https?:|mailto:|tel:)/i;

function openExternalUrl(url) {
  if (!OPENABLE_URL_RE.test(url)) return;

  const openUrl = window.__TAURI__?.opener?.openUrl;
  if (typeof openUrl === "function") {
    openUrl(url).catch((err) => {
      console.warn("Failed to open external URL:", err);
    });
    return;
  }

  if (typeof window.open === "function") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Manages document rendering, scroll-based active tracking, anchor/external
 * link handling, and the mini-nav dot indicator.
 *
 * @param {object} options
 * @param {object} options.state - Shared app state (`docs`, `activeIndex`).
 * @param {HTMLElement} options.content - Scrollable content container.
 * @param {HTMLElement} options.docnav - Mini-nav dot container.
 * @param {(index: number) => void} options.onActiveRequest - Called when the active document changes.
 */
export function createDocumentsController({
  state,
  content,
  docnav,
  onActiveRequest,
}) {
  let cachedArticles = [];
  let cachedArticleTops = [];
  let articleTopRefreshTick = false;
  let scrollTick = false;

  const emptyState = content.querySelector("#empty-state");

  function createDocArticle(doc, index) {
    const article = document.createElement("article");
    article.className = "doc-article";
    article.id = `doc-${index}`;
    article.dataset.index = String(index);

    const header = document.createElement("div");
    header.className = "doc-header";
    header.textContent = doc.name;

    const body = document.createElement("div");
    body.className = "doc-body";
    body.innerHTML = doc.html;

    article.appendChild(header);
    article.appendChild(body);
    return article;
  }

  function getActiveArticleIndex() {
    if (cachedArticles.length === 0) return -1;
    if (cachedArticleTops.length !== cachedArticles.length) refreshArticleTops();
    return findActiveIndexByScrollTop(cachedArticleTops, content.scrollTop);
  }

  function refreshArticleTops() {
    cachedArticleTops = cachedArticles.map((article) => article.offsetTop);
  }

  function updateActiveFromScroll() {
    const activeIdx = getActiveArticleIndex();
    if (activeIdx < 0) return;

    if (activeIdx !== state.activeIndex) {
      onActiveRequest(activeIdx);
    }
  }

  function queueArticleTopRefresh() {
    if (articleTopRefreshTick) return;
    articleTopRefreshTick = true;
    requestAnimationFrame(() => {
      refreshArticleTops();
      updateActiveFromScroll();
      articleTopRefreshTick = false;
    });
  }

  function lazyLoadImages(root = content) {
    let hasCompleteImages = false;

    root.querySelectorAll("img:not([loading])").forEach((img) => {
      img.loading = "lazy";
    });
    root.querySelectorAll("img:not([data-article-top-watch])").forEach((img) => {
      img.dataset.articleTopWatch = "1";
      if (img.complete) {
        hasCompleteImages = true;
        return;
      }
      img.addEventListener("load", queueArticleTopRefresh, { once: true, passive: true });
    });

    if (hasCompleteImages) queueArticleTopRefresh();
  }

  function prepareRenderedContent(root = content) {
    root.querySelectorAll(".doc-body a[href]").forEach((link) => {
      const href = (link.getAttribute("href") ?? "").trim();
      if (classifyLinkHref(href) === "external") {
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");
      }
    });

    root.querySelectorAll(".doc-body img").forEach((img) => {
      img.decoding = "async";
    });
  }

  function buildNav() {
    docnav.textContent = "";

    if (state.docs.length < 2) {
      docnav.classList.remove("visible");
      return;
    }

    docnav.classList.add("visible");
    const fragment = document.createDocumentFragment();

    state.docs.forEach((doc, i) => {
      const dot = document.createElement("div");
      dot.className = "nav-indicator";
      if (i === state.activeIndex) dot.classList.add("active");
      dot.dataset.index = i;

      const tooltip = document.createElement("span");
      tooltip.className = "nav-tooltip";
      tooltip.textContent = toDocLabel(doc.name);
      dot.appendChild(tooltip);
      fragment.appendChild(dot);
    });

    docnav.appendChild(fragment);
  }

  function renderDocuments() {
    if (state.docs.length === 0) {
      // Remove any rendered articles but keep the original #empty-state node
      content.querySelectorAll(".doc-article, .doc-separator").forEach((el) => el.remove());
      if (emptyState) emptyState.style.display = "";
      cachedArticles = [];
      cachedArticleTops = [];
      buildNav();
      return;
    }

    if (emptyState) emptyState.style.display = "none";
    // Remove only rendered articles (not #empty-state)
    content.querySelectorAll(".doc-article, .doc-separator").forEach((el) => el.remove());
    const fragment = document.createDocumentFragment();

    state.docs.forEach((doc, i) => {
      if (i > 0) {
        const sep = document.createElement("hr");
        sep.className = "doc-separator";
        fragment.appendChild(sep);
      }
      fragment.appendChild(createDocArticle(doc, i));
    });

    content.appendChild(fragment);
    cachedArticles = Array.from(content.querySelectorAll(".doc-article"));
    refreshArticleTops();
    prepareRenderedContent();
    lazyLoadImages();
    queueArticleTopRefresh();
    buildNav();
  }

  function appendDocuments(docs, startIndex) {
    if (docs.length === 0) return;

    if (state.docs.length === docs.length || cachedArticles.length === 0) {
      renderDocuments();
      return;
    }

    const fragment = document.createDocumentFragment();
    const appendedArticles = [];

    docs.forEach((doc, offset) => {
      const sep = document.createElement("hr");
      sep.className = "doc-separator";
      fragment.appendChild(sep);

      const article = createDocArticle(doc, startIndex + offset);
      appendedArticles.push(article);
      fragment.appendChild(article);
    });

    prepareRenderedContent(fragment);
    lazyLoadImages(fragment);
    content.appendChild(fragment);

    cachedArticles.push(...appendedArticles);
    refreshArticleTops();
    queueArticleTopRefresh();
    buildNav();
  }

  function updateDocumentsByPath(nextByPath) {
    if (!(nextByPath instanceof Map) || nextByPath.size === 0) return false;
    if (cachedArticles.length === 0) return false;

    let hasUpdates = false;

    state.docs.forEach((doc, index) => {
      const path = typeof doc?.path === "string" ? doc.path : "";
      if (!path) return;

      const replacement = nextByPath.get(path);
      if (!replacement) return;

      const article = cachedArticles[index] || document.getElementById(`doc-${index}`);
      if (!article) return;

      const header = article.querySelector(".doc-header");
      const body = article.querySelector(".doc-body");
      if (!body) return;

      if (header) header.textContent = replacement.name;
      body.innerHTML = replacement.html;
      prepareRenderedContent(article);
      lazyLoadImages(article);
      hasUpdates = true;
    });

    if (!hasUpdates) return false;
    buildNav();
    queueArticleTopRefresh();
    return true;
  }

  function setNavActive(prev, index) {
    const dots = docnav.children;
    if (prev >= 0 && prev < dots.length) dots[prev].classList.remove("active");
    if (index >= 0 && index < dots.length) dots[index].classList.add("active");
  }

  function scrollToDoc(index) {
    refreshArticleTops();
    const el = cachedArticles[index] || document.getElementById(`doc-${index}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function onDocNavClick(e) {
    const dot = e.target.closest(".nav-indicator");
    if (!dot) return;
    const index = Number.parseInt(dot.dataset.index, 10);
    if (!Number.isInteger(index) || index < 0) return;
    scrollToDoc(index);
    onActiveRequest(index);
  }

  function onContentClick(e) {
    const link = e.target.closest(".doc-body a[href]");
    if (!link) return;

    const href = (link.getAttribute("href") ?? "").trim();
    if (!href) return;

    const linkType = classifyLinkHref(href);
    if (linkType === "anchor") {
      e.preventDefault();
      const targetId = href.slice(1);
      const article = link.closest(".doc-article");
      const escaped = CSS.escape(targetId);
      const target =
        article?.querySelector(`#${escaped}`) ||
        content.querySelector(`#${escaped}`);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    }

    e.preventDefault();
    openExternalUrl(href);
  }

  function onScroll() {
    if (!scrollTick) {
      scrollTick = true;
      requestAnimationFrame(() => {
        updateActiveFromScroll();
        scrollTick = false;
      });
    }
  }

  function bind() {
    docnav.addEventListener("click", onDocNavClick);
    content.addEventListener("scroll", onScroll, { passive: true });
    content.addEventListener("click", onContentClick);
    window.addEventListener("resize", queueArticleTopRefresh, { passive: true });
  }

  return {
    renderDocuments,
    appendDocuments,
    updateDocumentsByPath,
    setNavActive,
    scrollToDoc,
    bind,
  };
}
