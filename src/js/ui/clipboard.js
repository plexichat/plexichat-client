/**
 * Plexichat UI Utilities - Clipboard
 */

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
 * @returns {Promise<boolean>} Whether the copy succeeded
 */
export async function copyToClipboard(text, successMessage) {
    const value = String(text ?? '');

    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        if (typeof window.showToast === 'function') {
            window.showToast('Clipboard unavailable in this context', 'error');
        }
        return false;
    }

    try {
        await navigator.clipboard.writeText(value);
        if (successMessage && typeof window.showToast === 'function') {
            window.showToast(successMessage, 'success');
        }
        return true;
    } catch (err) {
        // The Async Clipboard API requires a secure context. Say so, rather than
        // reporting a copy that did not happen.
        const insecure = typeof window !== 'undefined' && window.isSecureContext === false;
        const message = insecure
            ? 'Clipboard blocked: copy requires HTTPS'
            : 'Failed to copy to clipboard';
        if (typeof window.showToast === 'function') {
            window.showToast(message, 'error');
        }
        console.warn('Clipboard write failed:', err);
        return false;
    }
}