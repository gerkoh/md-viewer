const MAX_PATHS_PER_PARSE_REQUEST = 1024;

export function sanitizeIncomingPaths(paths) {
  if (!Array.isArray(paths)) return [];
  const unique = [];
  const seen = new Set();

  for (const rawPath of paths) {
    if (unique.length >= MAX_PATHS_PER_PARSE_REQUEST) break;
    if (typeof rawPath !== "string") continue;

    const path = rawPath.trim();
    if (!path || seen.has(path)) continue;
    seen.add(path);
    unique.push(path);
  }

  return unique;
}

export function getDocPath(doc) {
  return typeof doc?.path === "string" ? doc.path : "";
}

export function filterUniqueDocs(docs, existingPaths = []) {
  if (!Array.isArray(docs) || docs.length === 0) return [];
  const loadedPaths = new Set(existingPaths.filter(Boolean));
  const nextDocs = [];

  for (const doc of docs) {
    const path = getDocPath(doc);
    if (path && loadedPaths.has(path)) continue;
    if (path) loadedPaths.add(path);
    nextDocs.push(doc);
  }

  return nextDocs;
}
