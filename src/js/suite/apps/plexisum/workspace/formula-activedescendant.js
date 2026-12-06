/**
 * Mirror the highlighted formula-suggestion option onto the combobox input's
 * `aria-activedescendant`.
 *
 * The formula bar used to synthesize the id from the active index
 * (`plexisum-formula-suggest-${active}`) and write it unconditionally. When the
 * rendered options and the cached suggestion state drifted apart - a filter
 * re-render with fewer rows, a listbox detached by a surrounding re-render, or
 * an arrow key arriving after teardown - that string named an option that was
 * not in the document, so assistive tech tracked a phantom row. Resolve the id
 * from an option actually present in the current listbox instead, and clear the
 * attribute whenever no such option exists.
 *
 * @param {{setAttribute?:Function, removeAttribute?:Function}|null} input
 * @param {{querySelectorAll?:Function}|null} list Current suggestion listbox.
 * @param {number} activeIndex Highlighted row index.
 * @returns {string|null} The id applied, or null when the attribute was cleared.
 */
export function syncFormulaActiveDescendant(input, list, activeIndex) {
    if (!input || typeof input.setAttribute !== 'function') return null;
    const options = list && typeof list.querySelectorAll === 'function'
        ? Array.from(list.querySelectorAll('[role="option"]'))
        : [];
    const index = Number.isFinite(activeIndex) ? activeIndex : 0;
    const active = options[index];
    if (active && active.id) {
        input.setAttribute('aria-activedescendant', active.id);
        return active.id;
    }
    if (typeof input.removeAttribute === 'function') {
        input.removeAttribute('aria-activedescendant');
    }
    return null;
}

export default { syncFormulaActiveDescendant };
