/**
 * Returns true when the platform primary modifier key is held.
 * (⌘ on macOS, Ctrl elsewhere.)
 *
 * @param {KeyboardEvent} e
 * @returns {boolean}
 */
export function isPrimaryModifierPressed(e) {
  return e.metaKey || e.ctrlKey;
}
