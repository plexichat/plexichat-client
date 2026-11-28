/**
 * Focus/selection preservation across an `innerHTML` rebuild.
 *
 * Several suite builder panels repaint a host with `innerHTML = ''` on a state
 * change. Sibling controls that are only read (selects, buttons) can be
 * rebuilt harmlessly, but a text input in the same host loses both focus and
 * its caret when its node is replaced mid-typing. This helper captures the
 * live text control before the rebuild and restores focus plus the exact
 * selection on the freshly built node afterwards.
 *
 * Controls opt in with `data-rebuild-key`: a stable identity that survives the
 * rebuild (e.g. `pivot-filter-value-2`). A control without the key is never
 * restored, so adding this helper cannot yank focus to an unrelated field.
 * The API takes its document/root explicitly so it can be unit-tested with
 * plain stubs, without happy-dom.
 */

/**
 * Capture the focused text control's identity and selection.
 *
 * @param {Document|{activeElement: any, body?: any, documentElement?: any}} [doc]
 * @returns {{key: string|null, tagName: string, start: number|null, end: number|null, value: string|null}|null}
 */
export function captureRebuildFocus(doc = globalThis.document) {
    const active = doc && doc.activeElement;
    if (!active || active === doc.body || active === doc.documentElement) return null;
    const rawKey = typeof active.getAttribute === 'function'
        ? active.getAttribute('data-rebuild-key') : null;
    const key = typeof rawKey === 'string' && rawKey ? rawKey : null;
    const start = Number.isFinite(active.selectionStart) ? active.selectionStart : null;
    const end = Number.isFinite(active.selectionEnd) ? active.selectionEnd : null;
    const value = typeof active.value === 'string' ? active.value : null;
    return { key, tagName: String(active.tagName || '').toLowerCase(), start, end, value };
}

/**
 * Restore focus and selection to the rebuilt node carrying `key`.
 *
 * Returns true only when a matching, focusable node was found and focused.
 * The saved selection is clamped to the new node's value length so a rebuild
 * that shortened the text cannot leave an out-of-range selection behind.
 *
 * @param {object|null} snapshot value from captureRebuildFocus
 * @param {Document|{activeElement: any}} [doc]
 * @param {{querySelectorAll: Function}|null} [root] rebuilt host
 * @returns {boolean}
 */
export function restoreRebuildFocus(snapshot, doc = globalThis.document, root = null) {
    if (!snapshot || !snapshot.key || !root || typeof root.querySelectorAll !== 'function') {
        return false;
    }
    const candidates = Array.from(root.querySelectorAll('[data-rebuild-key]') || []);
    const next = candidates.find((node) => (
        node && typeof node.getAttribute === 'function'
        && node.getAttribute('data-rebuild-key') === snapshot.key
    ));
    if (!next || typeof next.focus !== 'function') return false;
    next.focus();
    if (doc && doc.activeElement !== next) return false;
    if (snapshot.start !== null && typeof next.setSelectionRange === 'function') {
        const length = typeof next.value === 'string' ? next.value.length : snapshot.start;
        const start = Math.min(snapshot.start, length);
        const end = snapshot.end === null ? start : Math.min(snapshot.end, length);
        next.setSelectionRange(start, Math.max(start, end));
    }
    return true;
}

/**
 * Run `rebuild` and restore a captured text selection across it.
 *
 * @param {{querySelectorAll: Function}|null} root rebuilt host
 * @param {Function} rebuild
 * @param {Document|{activeElement: any}} [doc]
 * @returns {any} whatever `rebuild` returned
 */
export function withRebuildFocus(root, rebuild, doc = globalThis.document) {
    const snapshot = captureRebuildFocus(doc);
    const result = rebuild();
    restoreRebuildFocus(snapshot, doc, root);
    return result;
}
