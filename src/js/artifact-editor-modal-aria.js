/**
 * Visibility / ARIA sync for the retained artifact-editor dialog node.
 *
 * The editor reuses a single modal element across openings: ensureModal()
 * bails out when the node already exists. closeEditor() hid that retained
 * node and stamped `aria-hidden="true"` on it, but openEditor() only removed
 * the CSS `hidden` class. After the first close the reopened dialog stayed
 * aria-hidden, so assistive tech announced none of its dialog semantics,
 * title or status. Both paths now go through this one helper so the visual
 * state and the ARIA state cannot drift apart on a retained node.
 */

/**
 * Apply the modal's visibility state (CSS class + aria-hidden + inert) from one flag.
 *
 * @param {{classList?: {add?: Function, remove?: Function}, setAttribute?: Function, removeAttribute?: Function}|null|undefined} modal
 * @param {boolean} hidden whether the dialog is currently hidden
 * @returns {'true'|null} the exact aria-hidden value written ('true' when
 *   hidden, null when the attribute is removed on show)
 */
export function setEditorModalHidden(modal, hidden) {
    if (!modal) return null;
    const method = hidden ? 'add' : 'remove';
    if (modal.classList && typeof modal.classList[method] === 'function') {
        modal.classList[method]('hidden');
    }
    if (hidden) {
        if (typeof modal.setAttribute === 'function') {
            modal.setAttribute('aria-hidden', 'true');
            // The retained dialog keeps its buttons, select and editor mounted
            // across openings. aria-hidden alone does not pull those controls
            // out of the tab order, so inert the whole subtree while hidden --
            // the same guard the other dialog helpers use on background nodes.
            modal.setAttribute('inert', '');
        }
        return 'true';
    }
    if (typeof modal.removeAttribute === 'function') {
        modal.removeAttribute('aria-hidden');
        modal.removeAttribute('inert');
    }
    return null;
}
