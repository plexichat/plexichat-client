/**
 * Deferred stylesheet loader.
 *
 * The popover/dialog CSS is not in entry-main.css, so it is not part of the
 * render-blocking stylesheet. Vite turns this dynamic import into a separate
 * hashed CSS asset that is fetched only when this promise is created. Loading
 * at idle time means the styles are in place well before a user can open a
 * picker or dialog, while a caller can await loadDeferredStyles() if it needs
 * them immediately.
 */

let pending = null;

export function loadDeferredStyles() {
    if (!pending) {
        pending = import('../css/entry-deferred.css').catch((error) => {
            pending = null; // allow a retry after a transient network failure
            throw error;
        });
    }
    return pending;
}

function schedule() {
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => { loadDeferredStyles(); }, { timeout: 1500 });
    } else {
        window.setTimeout(() => { loadDeferredStyles(); }, 0);
    }
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', schedule, { once: true });
    } else {
        schedule();
    }
}

window.PlexiDeferredStyles = { load: loadDeferredStyles };
