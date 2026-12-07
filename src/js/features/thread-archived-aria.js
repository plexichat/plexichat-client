/**
 * aria-pressed sync for the threads pane archived/active filter toggle.
 *
 * The "Show archived" / "Show active" button changes which thread list is
 * mounted, but its applied selection lived only in the reused element's
 * dataset and label. Assistive tech therefore announced the same static
 * button for both filters, and the state went stale whenever the pane was
 * closed and reopened. This DOM-only helper keeps `aria-pressed` in lockstep
 * with the applied filter on every paint path. It performs no DOM traversal
 * and has no happy-dom dependency, so the state can be asserted with scalar
 * attribute checks.
 */

/**
 * Write `aria-pressed` on the archived filter toggle and return the exact
 * string written.
 *
 * @param {{setAttribute?: Function}} [button] Toggle element (mockable).
 * @param {boolean} archived Whether the archived list is currently shown.
 * @returns {'true'|'false'} The applied ARIA value.
 */
export function setArchivedPressed(button, archived) {
    const value = archived ? 'true' : 'false';
    if (button && typeof button.setAttribute === 'function') {
        button.setAttribute('aria-pressed', value);
    }
    return value;
}
