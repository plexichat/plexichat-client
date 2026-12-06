/**
 * Roving tabindex for the PlexiScribe proofing panel's misspelling spans.
 *
 * scan() rebuilt one focusable span per occurrence, so a document with N
 * misspellings produced N tab stops. setCurrent() then moved the `current`
 * class without retargeting the stop, so Tab never reached the occurrence
 * the panel claimed was active. Both paths now derive the sole stop from the
 * active index; the first occurrence stands in while nothing is active yet.
 *
 * Pure scalar helpers with no DOM access, so they are testable with plain
 * object stubs (no happy-dom DOM deep-diff).
 */

/**
 * Index of the group's sole tab stop.
 * @param {number} count number of occurrence spans
 * @param {number} activeIndex active occurrence, or -1 when none is active
 * @returns {number} target index, or -1 for an empty group
 */
export function proofingTabStop(count, activeIndex = -1) {
  const total = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (!total) return -1;
  return Number.isFinite(activeIndex) && activeIndex >= 0 && activeIndex < total
    ? Math.trunc(activeIndex)
    : 0;
}

/**
 * Write tabIndex on every occurrence span so exactly one survives a rebuild.
 * @param {Array<{tabIndex?: number}>} spans plain stubs or DOM spans
 * @param {number} activeIndex
 * @returns {number} index that received tabIndex 0 (-1 when empty)
 */
export function applyProofingRovingTabindex(spans, activeIndex = -1) {
  const list = Array.isArray(spans) ? spans : [];
  const target = proofingTabStop(list.length, activeIndex);
  list.forEach((span, index) => {
    if (span && typeof span === 'object') span.tabIndex = index === target ? 0 : -1;
  });
  return target;
}
