/**
 * Show a toast notification
 * @param {string} message - Message to display
 * @param {string} [type='info'] - Toast type: 'info', 'success', 'error', 'warning'
 */

// `type` is interpolated into the toast's class list, so it must come from a
// fixed allowlist. An untrusted value containing spaces could otherwise tack
// arbitrary classes onto the live region (UI redressing) and desync aria-live.
const TOAST_TYPES = new Set(['info', 'success', 'error', 'warning']);

// Every gateway event or burst of API errors can route through this helper.
// Without a cap, a flood appended an unbounded number of live nodes to the
// shared container (each surviving ~3.3s), growing the DOM until the browser
// stalled. Keep only the newest few one-shot toasts, matching the caps the
// promise-backed managers already enforce.
const MAX_LIVE_TOASTS = 8;
const liveToasts = [];

// Error messages can carry tokens, ids or URLs, and are announced assertively.
// A blanket 3s lifetime removes them before screen-reader users finish hearing
// them (WCAG 2.2.1 Timing Adjustable), so keep errors on screen much longer.
const DEFAULT_DURATION = 3000;
const ERROR_DURATION = 8000;

export function showToast(message, type = 'info') {
    const safeType = TOAST_TYPES.has(type) ? type : 'info';

    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    // Retire the oldest toasts before adding a new one. Only toasts created
    // here are tracked, so a coexisting manager's nodes are left untouched.
    while (liveToasts.length >= MAX_LIVE_TOASTS) {
        const oldest = liveToasts.shift();
        if (oldest) oldest.remove();
    }

    const toast = document.createElement('div');
    toast.className = `toast ${safeType}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', safeType === 'error' ? 'assertive' : 'polite');
    // The message is always a text node; never route it through an HTML sink.
    toast.textContent = message;
    liveToasts.push(toast);
    container.appendChild(toast);

    const lifetime = safeType === 'error' ? ERROR_DURATION : DEFAULT_DURATION;
    setTimeout(() => {
        const idx = liveToasts.indexOf(toast);
        if (idx !== -1) liveToasts.splice(idx, 1);
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, lifetime);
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
