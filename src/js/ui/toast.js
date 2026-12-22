/**
 * Show a toast notification
 * @param {string} message - Message to display
 * @param {string} [type='info'] - Toast type: 'info', 'success', 'error', 'warning'
 */
import { attachDismissControl, unregisterDismissibleToast } from './toast-dismiss.js';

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

// Each tracked entry carries its key and timers alongside the node. The key is
// the message string the caller supplied (no translation of our own), and the
// set is only the toasts currently on screen, so dedupe holds no per-account
// state that could survive a same-tab account switch.
const liveToasts = [];

// Error messages can carry tokens, ids or URLs, and are announced assertively.
// A blanket 3s lifetime removes them before screen-reader users finish hearing
// them (WCAG 2.2.1 Timing Adjustable), so keep errors on screen much longer.
const DEFAULT_DURATION = 3000;
const ERROR_DURATION = 8000;

function dismissEntry(entry) {
    const idx = liveToasts.indexOf(entry);
    if (idx === -1) return false;
    liveToasts.splice(idx, 1);
    if (entry.timer !== null) clearTimeout(entry.timer);
    if (entry.fadeTimer !== null) clearTimeout(entry.fadeTimer);
    unregisterDismissibleToast(entry.element);
    entry.element.style.opacity = '0';
    entry.fadeTimer = setTimeout(() => entry.element.remove(), 300);
    return true;
}

function scheduleDismiss(entry) {
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.timer = null;
    // A toast that the user is interacting with must not vanish out from under
    // them: auto-dismissing while the close button has focus strands keyboard
    // focus on a removed node and hides the message mid-read (WCAG 2.2.1).
    // toast-center.js already pauses its timer on hover/focus; the canonical
    // one-shot helper must do the same. A dedupe repeat re-enters here, so the
    // paused guard also keeps a refreshed duplicate from arming a live timer.
    if (entry.paused) return;
    const lifetime = entry.type === 'error' ? ERROR_DURATION : DEFAULT_DURATION;
    entry.timer = setTimeout(() => dismissEntry(entry), lifetime);
}

export function showToast(message, type = 'info') {
    const safeType = TOAST_TYPES.has(type) ? type : 'info';

    // Retry loops and event bursts can surface the same failure many times in
    // quick succession. Every call used to append another assertive node, so
    // up to MAX_LIVE_TOASTS copies of one message stacked on screen and screen
    // readers re-announced the identical error. Collapse a live duplicate and
    // restart its timer so the message stays readable from the latest hit.
    const duplicate = liveToasts.find(
        (entry) => entry.message === message && entry.type === safeType,
    );
    if (duplicate) {
        // A second action on the same copy button produces the same message.
        // A live region speaks only when its text changes, so a bare timer
        // restart is a silent no-op for screen readers. Toggle a zero-width
        // space to force a fresh, polite re-announcement without stacking
        // another node. Error floods stay deduped and silent (this dedupe was
        // introduced to stop identical assertive errors repeating).
        if (safeType !== 'error' && duplicate.messageEl) {
            duplicate.announceFlip = !duplicate.announceFlip;
            duplicate.messageEl.textContent = `${duplicate.message}${duplicate.announceFlip ? '\u200b' : ''}`;
        }
        scheduleDismiss(duplicate);
        return;
    }

    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    // Retire the oldest toasts before adding a new one. Only toasts created
    // here are tracked, so a coexisting manager's nodes are left untouched.
    // A toast the user is interacting with is never evicted: hover/focus has
    // already paused its clock (and may hold keyboard focus on its close
    // button), so removing it would hide the message mid-read and strand
    // focus on <body> (WCAG 2.2.1 / 2.4.3). At most one toast is hovered and
    // one focused, so the temporary overflow is bounded and drains once the
    // interaction ends. Entries whose node a page teardown already removed are
    // stale, not protected, and are evicted first.
    while (liveToasts.length >= MAX_LIVE_TOASTS) {
        const idx = liveToasts.findIndex(
            (entry) => !entry.paused || !entry.element.isConnected,
        );
        if (idx === -1) break;
        const [oldest] = liveToasts.splice(idx, 1);
        if (oldest.timer !== null) clearTimeout(oldest.timer);
        if (oldest.fadeTimer !== null) clearTimeout(oldest.fadeTimer);
        unregisterDismissibleToast(oldest.element);
        oldest.element.remove();
    }

    const toast = document.createElement('div');
    toast.className = `toast ${safeType}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', safeType === 'error' ? 'assertive' : 'polite');
    // The message is always a text node; never route it through an HTML sink.
    // The close button is empty (its glyph is CSS-only), so the toast's
    // textContent stays exactly the message that was announced.
    const messageEl = document.createElement('span');
    messageEl.className = 'pcx-toast-message';
    messageEl.textContent = message;
    toast.appendChild(messageEl);
    const entry = {
        element: toast, messageEl, message, type: safeType,
        paused: false, timer: null, fadeTimer: null,
    };
    attachDismissControl(toast, () => dismissEntry(entry));

    // Pause the auto-dismiss clock while the toast is hovered or contains
    // focus, and resume it only once both are gone. Tracking the two sources
    // separately avoids resuming on mouseleave while the keyboard user is
    // still on the close button (or vice versa).
    let focusInside = false;
    let pointerInside = false;
    const refreshPause = () => {
        const shouldPause = focusInside || pointerInside;
        if (entry.paused === shouldPause) return;
        entry.paused = shouldPause;
        if (shouldPause) {
            if (entry.timer !== null) clearTimeout(entry.timer);
            entry.timer = null;
        } else {
            scheduleDismiss(entry);
        }
    };
    toast.addEventListener('focusin', () => { focusInside = true; refreshPause(); });
    toast.addEventListener('focusout', (event) => {
        if (event.relatedTarget && toast.contains(event.relatedTarget)) return;
        focusInside = false;
        refreshPause();
    });
    toast.addEventListener('mouseenter', () => { pointerInside = true; refreshPause(); });
    toast.addEventListener('mouseleave', () => { pointerInside = false; refreshPause(); });

    liveToasts.push(entry);
    container.appendChild(toast);
    scheduleDismiss(entry);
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
