export function getDropTargetFromRows(rows, clientY, srcIndex) {
  if (!Number.isFinite(clientY)) return null;

  let best = null;

  for (let visualIndex = 0; visualIndex < rows.length; visualIndex++) {
    if (visualIndex === srcIndex) continue;

    const row = rows[visualIndex];
    const top = Number(row.top);
    const bottom = Number(row.bottom);
    if (!Number.isFinite(top) || !Number.isFinite(bottom)) continue;

    const mid = top + (bottom - top) / 2;
    const position = clientY < mid ? "above" : "below";
    const lineY = position === "above" ? top : bottom;
    const distance = Math.abs(clientY - lineY);
    const containsY = clientY >= top && clientY <= bottom;

    if (
      !best
      || distance < best.distance
      || (distance === best.distance && containsY && !best.containsY)
      || (distance === best.distance && containsY === best.containsY && lineY > best.lineY)
    ) {
      best = { el: row.el, position, distance, lineY, containsY };
    }
  }

  return best ? { el: best.el, position: best.position } : null;
}

export function getDropTargetFromElements(elements, clientY, srcIndex) {
  const rows = Array.from(elements).map((el) => {
    const rect = el.getBoundingClientRect();
    return { el, top: rect.top, bottom: rect.bottom };
  });
  return getDropTargetFromRows(rows, clientY, srcIndex);
}

export function getInsertIndexFromDropTarget(target) {
  if (!target?.el) return null;
  const rawIndex = target.el.dataset.index;
  if (typeof rawIndex !== "string" || !/^\d+$/.test(rawIndex)) return null;
  const targetIndex = Number(rawIndex);
  return target.position === "above" ? targetIndex : targetIndex + 1;
}
