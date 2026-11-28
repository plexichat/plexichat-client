/**
 * Roving tabindex for the message-search scope segmented control.
 *
 * showSearchModal() builds three native <button> chips, so all three were in
 * the Tab order; the click and reset handlers moved the `.active` class (and
 * aria-pressed) without re-deriving the tab stop, leaving multiple/stale tab
 * stops. Deriving the sole stop from the active scope keeps exactly one chip
 * in the tab order on render, selection and reset.
 *
 * Pure scalar helpers with no DOM access, so they are testable with plain
 * object stubs (scalar/attribute assertions only, no happy-dom DOM deep-diff).
 */

/**
 * Index of the group's sole tab stop.
 * @param {Array<string|undefined>} scopes scope ids in render order
 * @param {string} activeScope scope id of the active chip
 * @returns {number} target index, or -1 for an empty group
 */
export function scopeTabStop(scopes, activeScope) {
  const list = Array.isArray(scopes) ? scopes : [];
  if (!list.length) return -1;
  const at = list.indexOf(activeScope);
  return at >= 0 ? at : 0;
}

/** tabIndex for one chip from its active flag. */
export function scopeTabIndex(isActive) {
  return isActive ? 0 : -1;
}

/**
 * Write tabIndex on every chip so exactly one survives a re-render/selection.
 * @param {Array<{dataset?:{scope?:string},tabIndex?:number}>} chips plain stubs or DOM nodes
 * @param {string} activeScope scope id of the active chip
 * @returns {number} index that received tabIndex 0 (-1 when empty)
 */
export function applyScopeRovingTabindex(chips, activeScope) {
  const list = Array.from(chips || []);
  const scopes = list.map((chip) => (chip && chip.dataset ? chip.dataset.scope : undefined));
  const target = scopeTabStop(scopes, activeScope);
  list.forEach((chip, index) => {
    if (chip && typeof chip === 'object') {
      chip.tabIndex = scopeTabIndex(index === target);
    }
  });
  return target;
}
