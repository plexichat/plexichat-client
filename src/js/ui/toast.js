/**
 * Show a toast notification
 * @param {string} message - Message to display
 * @param {string} [type='info'] - Toast type: 'info', 'success', 'error', 'warning'
 */

// `type` is interpolated into the toast's class list, so it must come from a
// fixed allowlist. An untrusted value containing spaces could otherwise tack
// arbitrary classes onto the live region (UI redressing) and desync aria-live.
const TOAST_TYPES = new Set(['info', 'success', 'error', 'warning']);

export function showToast(message, type = 'info') {
    const safeType = TOAST_TYPES.has(type) ? type : 'info';

    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${safeType}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', safeType === 'error' ? 'assertive' : 'polite');
    // The message is always a text node; never route it through an HTML sink.
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

if (typeof window !== 'undefined') {
    // Legacy callers reach this helper through `window.showToast`. A plain
    // assignment is a clobberable escape bridge: any other script on the page
    // can overwrite it and silently capture every message routed through it,
    // including error text that can carry tokens, ids or URLs. Publish a
    // read-only accessor with a no-op setter instead, so replacement attempts
    // are ignored without throwing in strict-mode modules (a competing module
    // that assigns to `window.showToast` keeps working, but cannot hijack it).
    try {
        Object.defineProperty(window, 'showToast', {
            configurable: false,
            enumerable: true,
            get: () => showToast,
            set: () => { /* intentionally ignore clobber attempts */ },
        });
    } catch {
        // A non-configurable global already exists; leave it rather than break
        // module evaluation. There is nothing this module can safely replace.
    }
}
