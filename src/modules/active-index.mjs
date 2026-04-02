export function findActiveIndexByScrollTop(articleTops, scrollTop, tolerancePx = 2) {
  if (!Array.isArray(articleTops) || articleTops.length === 0) return -1;

  const y = (Number.isFinite(scrollTop) ? scrollTop : 0) + tolerancePx;
  let lo = 0;
  let hi = articleTops.length - 1;
  let active = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const top = articleTops[mid];
    if (!Number.isFinite(top)) {
      hi = mid - 1;
      continue;
    }

    if (top <= y) {
      active = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return active;
}
