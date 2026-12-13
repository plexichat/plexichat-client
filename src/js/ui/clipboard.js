/**
 * Plexichat UI Utilities - Clipboard
 */

/**
 * Legacy copy path for non-secure contexts.
 *
 * `navigator.clipboard.writeText` rejects on a non-secure origin (plain http
 * on a LAN address, which is how many self-hosted instances are reached) and
 * is missing in older browsers. `document.execCommand('copy')` is deprecated
 * but still works there, so use it as a last resort before reporting failure.
 *
 * @param {string} value - Text to copy
 * @returns {boolean} Whether the copy succeeded
 */
function copyViaExecCommand(value) {
    if (
        typeof document === 'undefined'
        || typeof document.execCommand !== 'function'
    ) {
        return false;
    }
    // `select()` moves focus into the temporary textarea, and removing it then
    // drops focus to <body>: the keyboard user loses their place in the menu or
    // button that invoked the copy. Remember the focused element so it can be
    // restored however the copy ends.
    const previousFocus = document.activeElement;
    let textarea = null;
    try {
        textarea = document.createElement('textarea');
        textarea.value = value;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        return document.execCommand('copy') === true;
    } catch {
        return false;
    } finally {
        // A throwing execCommand used to skip the removal, leaving an
        // invisible, focused textarea at the end of <body> that swallowed the
        // user's next keystrokes. Always tear it down.
        if (textarea) textarea.remove();
        if (
            previousFocus
            && typeof previousFocus.focus === 'function'
            && document.contains(previousFocus)
        ) {
            previousFocus.focus();
        }
    }
}

/**
 * Copy text to the clipboard and report the outcome honestly.
 *
 * `navigator.clipboard.writeText` returns a promise that rejects in several
 * ordinary situations: a non-secure origin (plain http on a LAN address, which
 * is how most self-hosted Plexichat instances are reached), a denied
 * permission, or a document that is not focused. Roughly a dozen call sites
 * fired the promise without awaiting it and then unconditionally showed a
 * "Copied!" toast, so the UI claimed success for a copy that never happened.
 *
 * @param {string} text - Text to copy
 * @param {string} [successMessage] - Toast text on success; omit to stay silent
 * @param {string} [errorMessage] - Toast text on failure; omit for the default
 * @returns {Promise<boolean>} Whether the copy succeeded
 */
export async function copyToClipboard(text, successMessage, errorMessage) {
    const value = String(text ?? '');
    let copied = false;

    if (
        typeof navigator !== 'undefined'
        && navigator.clipboard
        && typeof navigator.clipboard.writeText === 'function'
    ) {
        try {
            await navigator.clipboard.writeText(value);
            copied = true;
        } catch (err) {
            console.warn('Clipboard write failed, trying the legacy fallback:', err);
        }
    }

    if (!copied) {
        copied = copyViaExecCommand(value);
    }

    if (copied) {
        if (successMessage && typeof window.showToast === 'function') {
            window.showToast(successMessage, 'success');
        }
        return true;
    }

    // The Async Clipboard API requires a secure context. Say so, rather than
    // reporting a copy that did not happen.
    const insecure = typeof window !== 'undefined' && window.isSecureContext === false;
    const message = errorMessage
        || (insecure
            ? 'Clipboard blocked: copy requires HTTPS'
            : 'Failed to copy to clipboard');
    if (typeof window.showToast === 'function') {
        window.showToast(message, 'error');
    }
    return false;
}
