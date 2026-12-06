/**
 * Roving tabindex for single-choice poll options (role="radio").
 *
 * renderPoll() used `isSelected || index === 0 ? "0" : "-1"`: once a viewer
 * voted for a non-first option, both index 0 and the chosen option stayed in
 * the tab order (two tab stops). Deriving the sole tab stop from the selected
 * index keeps exactly one option focusable on render and on the arrow-key
 * selection path that follows a change-vote re-render.
 *
 * Pure scalar helpers with no DOM access, so they are testable with plain
 * object stubs (no happy-dom DOM deep-diff).
 */

/**
 * Index of the poll's sole tab stop.
 * @param {number} count number of options
 * @param {number} selectedIndex selected option index, or -1 when none selected
 * @returns {number} target index, or -1 for an empty group
 */
export function pollOptionTabStop(count, selectedIndex = -1) {
  const total = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (!total) return -1;
  return Number.isFinite(selectedIndex) && selectedIndex >= 0 && selectedIndex < total
    ? Math.trunc(selectedIndex)
    : 0;
}

/**
 * Write tabindex on every option so exactly one survives a re-render.
 * Works on DOM options (setAttribute) and plain stubs (tabIndex property).
 * @param {Array<Object>} options
 * @param {number} selectedIndex
 * @returns {number} index that received the tab stop (-1 when empty)
 */
export function applyPollOptionTabindex(options, selectedIndex = -1) {
  const list = Array.isArray(options) ? options : [];
  const target = pollOptionTabStop(list.length, selectedIndex);
  list.forEach((option, index) => {
    if (!option || typeof option !== 'object') return;
    const value = index === target ? '0' : '-1';
    if (typeof option.setAttribute === 'function') option.setAttribute('tabindex', value);
    else option.tabIndex = Number(value);
  });
  return target;
}
