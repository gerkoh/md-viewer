export function applyReorderState(docs, activeIndex, fromIndex, insertAt) {
  const len = Array.isArray(docs) ? docs.length : 0;
  if (!Number.isInteger(fromIndex) || fromIndex < 0 || fromIndex >= len) {
    return { moved: false, docs, activeIndex };
  }
  if (!Number.isInteger(insertAt)) {
    return { moved: false, docs, activeIndex };
  }

  const boundedInsertAt = Math.min(len, Math.max(0, insertAt));
  if (boundedInsertAt === fromIndex || boundedInsertAt === fromIndex + 1) {
    return { moved: false, docs, activeIndex };
  }

  const nextDocs = docs.slice();
  const [movedDoc] = nextDocs.splice(fromIndex, 1);

  let toIndex = boundedInsertAt;
  if (toIndex > fromIndex) toIndex--;
  nextDocs.splice(toIndex, 0, movedDoc);

  let nextActiveIndex = activeIndex;
  if (activeIndex === fromIndex) {
    nextActiveIndex = toIndex;
  } else if (fromIndex < activeIndex && toIndex >= activeIndex) {
    nextActiveIndex = activeIndex - 1;
  } else if (fromIndex > activeIndex && toIndex <= activeIndex) {
    nextActiveIndex = activeIndex + 1;
  }

  return { moved: true, docs: nextDocs, activeIndex: nextActiveIndex };
}
