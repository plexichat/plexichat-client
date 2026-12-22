/**
 * Promise-backed toast manager with progress toasts, priority stacking and
 * screen-reader announcements.
 *
 * Designed as a standalone shared primitive so apps can create isolated
 * managers (each with its own container) in addition to the default singleton.
 * Toasts carry a numeric priority; when the container is full the
 * lowest-priority (then oldest) toast is dismissed to make room. A dedicated
 * live region announces messages without relying on the visual toast nodes.
 */
import { attachDismissControl, unregisterDismissibleToast } from './toast-dismiss.js';

export const TOAST_PRIORITY = Object.freeze({ low: 0, normal: 1, high: 2, critical: 3 });
const DEFAULT_MAX_VISIBLE = 4;
const DEFAULT_DURATION = 4000;

function getContainer(doc) {
    let container = doc.getElementById('toast-container');
    if (!container) {
        container = doc.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        doc.body.appendChild(container);
    }
    return container;
}

function getAnnouncer(doc) {
    let announcer = doc.getElementById('toast-announcer');
    if (!announcer) {
        announcer = doc.createElement('div');
        announcer.id = 'toast-announcer';
        announcer.className = 'pcx-sr-only pcx-toast-announcer';
        announcer.setAttribute('role', 'status');
        announcer.setAttribute('aria-live', 'polite');
        announcer.setAttribute('aria-atomic', 'true');
        doc.body.appendChild(announcer);
    }
    return announcer;
}

/**
 * Create a toast manager.
 * @param {object} [options]
 * @param {Document} [options.doc]
 * @param {HTMLElement} [options.container]
 * @param {number} [options.maxVisible=4]
 * @returns {object} Manager with show/success/info/warning/error/promise/progress/dismiss/clear.
 */
export function createToastManager(options = {}) {
    const doc = options.doc || document;
    const container = options.container || getContainer(doc);
    const announcer = options.announcer || getAnnouncer(doc);
    const maxVisible = Math.max(1, Number(options.maxVisible) || DEFAULT_MAX_VISIBLE);
    let sequence = 0;
    let announceFlip = false;
    // One live region serves every toast surface. A single failed action can
    // reach it twice in a tick -- promise() announces the rejection and rethrows
    // into a caller catch that calls error() with the same text, or a retry loop
    // repeats the same failure. Re-announcing identical assertive text storms
    // assistive tech, so collapse repeats inside a short window. Polite repeats
    // (a second "Copied!" / "Saved") still re-announce: that is wanted feedback.
    const ERROR_ANNOUNCE_DEDUPE_MS = 2000;
    let lastErrorAnnouncement = null;
    const toasts = new Map();

    function announce(message, assertive = false) {
        const text = message || '';
        // An intervening polite message opens a fresh window for the same text.
        if (!assertive) lastErrorAnnouncement = null;
        const now = Date.now();
        if (assertive && lastErrorAnnouncement
            && lastErrorAnnouncement.message === text
            && now - lastErrorAnnouncement.at < ERROR_ANNOUNCE_DEDUPE_MS) {
            // Same failure already announced for this action. The visual toast
            // is still created/updated above; only the duplicate live-region
            // write is dropped, so no legitimate feedback disappears.
            return;
        }
        announcer.setAttribute('role', assertive ? 'alert' : 'status');
        announcer.setAttribute('aria-live', assertive ? 'assertive' : 'polite');
        // Alternating a zero-width space forces assistive tech to re-announce
        // identical consecutive messages.
        announceFlip = !announceFlip;
        announcer.textContent = `${text}${announceFlip ? '\u200b' : ''}`;
        if (assertive) lastErrorAnnouncement = { message: text, at: now };
    }

    function reflow() {
        const ordered = Array.from(toasts.values())
            .filter((toast) => !toast.dismissing)
            .sort((a, b) => (b.priority - a.priority) || (a.sequence - b.sequence));
        // Re-appending an already-mounted node is a remove + insert, which
        // blurs any focused control inside it (the close button) and can make
        // assistive tech re-announce the toast. Only move a node when its
        // position is actually wrong: a burst or dismissal that keeps the
        // order then leaves every live toast -- and its focus -- untouched.
        ordered.forEach((toast, index) => {
            const current = container.children[index];
            if (current !== toast.element) {
                container.insertBefore(toast.element, current || null);
            }
        });
    }

    function makeTimer(toast, duration) {
        if (toast.timer) clearTimeout(toast.timer);
        toast.timer = null;
        if (toast.dismissing) return; // a dismissed toast is never re-armed
        const ms = Number(duration);
        if (!Number.isFinite(ms) || ms <= 0) return; // 0 / Infinity = sticky
        toast.timer = setTimeout(() => {
            dismiss(toast.id);
        }, ms);
    }

    function dismiss(id, result) {
        const toast = toasts.get(id);
        if (!toast || toast.dismissing) return false;
        toast.dismissing = true;
        unregisterDismissibleToast(toast.element);
        if (toast.timer) clearTimeout(toast.timer);
        toast.element.classList.add('is-leaving');
        toast.element.setAttribute('aria-hidden', 'true');
        // Remove immediately in tests/headless and after the CSS fade in browsers.
        const reduceMotion = doc.defaultView && doc.defaultView.matchMedia
            && doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduceMotion) toast.element.remove();
        else setTimeout(() => toast.element.remove(), 200);
        toasts.delete(id);
        reflow();
        if (typeof toast.resolveDone === 'function') toast.resolveDone(result);
        return true;
    }

    function enforceLimit(incoming) {
        const active = Array.from(toasts.values()).filter((toast) => !toast.dismissing);
        if (active.length <= maxVisible) return;
        // A toast the user is hovering or that contains focus has its clock
        // paused; evicting it would hide the message mid-read and strand
        // keyboard focus on <body> (WCAG 2.2.1 / 2.4.3). Skip interactive
        // entries (disconnected ones are stale and never protected), so
        // overflow is bounded by the interaction sources and drains when
        // they end.
        const candidates = active
            .filter((toast) => !toast.paused || !toast.element.isConnected)
            .sort((a, b) => (a.priority - b.priority) || (a.sequence - b.sequence));
        let remaining = active.length;
        for (const toast of candidates) {
            if (remaining <= maxVisible) break;
            if (toast === incoming && candidates.length > 1) continue;
            dismiss(toast.id);
            remaining -= 1;
        }
    }

    function setType(toast, type) {
        toast.type = type;
        toast.element.className = `toast pcx-toast pcx-toast--${type}`;
        // The visual node is deliberately not a live region: #toast-announcer
        // is the single announcement path. A role=status/alert or aria-live
        // here would make assistive tech announce every message twice.
        toast.element.removeAttribute('role');
        toast.element.removeAttribute('aria-live');
        toast.element.removeAttribute('aria-atomic');
    }

    function show(message, options = {}) {
        const id = options.id || `pcx-toast-${++sequence}`;
        const existing = toasts.get(id);
        if (existing) {
            update(existing, message, options.type);
            if (options.duration !== undefined) makeTimer(existing, options.duration);
            // A re-show (e.g. a second copy confirmation on the same id) used
            // to refresh the visual node and timer but never touched the
            // dedicated #toast-announcer, so the repeat was silent for screen
            // readers. Route it through the same announce path as a new toast.
            announce(existing.message, existing.type === 'error');
            return handle(existing);
        }

        const priority = typeof options.priority === 'number'
            ? options.priority
            : (TOAST_PRIORITY[options.priority] ?? TOAST_PRIORITY.normal);
        const element = doc.createElement('div');
        const toast = {
            id,
            sequence: ++sequence,
            priority,
            type: 'info',
            element,
            timer: null,
            dismissing: false,
            paused: false,
            done: null,
            resolveDone: null,
        };

        const messageEl = doc.createElement('span');
        messageEl.className = 'pcx-toast-message';
        element.appendChild(messageEl);

        const progressWrap = doc.createElement('div');
        progressWrap.className = 'pcx-toast-progress';
        progressWrap.hidden = true;
        const progressBar = doc.createElement('div');
        progressBar.className = 'pcx-toast-progress-bar';
        progressWrap.appendChild(progressBar);
        element.appendChild(progressWrap);
        toast.messageEl = messageEl;
        toast.progressWrap = progressWrap;
        toast.progressBar = progressBar;

        // Pause the auto-dismiss clock while the toast is hovered or contains
        // focus, tracking the two sources separately: mouseleave must not
        // resume the clock while a keyboard user is still inside the toast (or
        // vice versa), or the focused node is removed mid-interaction
        // (WCAG 2.2.1). Resume with a fresh full delay.
        let focusInside = false;
        let pointerInside = false;
        const pauseTimer = () => {
            toast.paused = true;
            if (toast.timer) clearTimeout(toast.timer);
            toast.timer = null;
        };
        const resumeTimer = () => {
            if (focusInside || pointerInside) {
                pauseTimer();
            } else {
                toast.paused = false;
                makeTimer(toast, options.duration ?? DEFAULT_DURATION);
            }
        };
        element.addEventListener('mouseenter', () => { pointerInside = true; pauseTimer(); });
        element.addEventListener('mouseleave', () => { pointerInside = false; resumeTimer(); });
        element.addEventListener('focusin', () => { focusInside = true; pauseTimer(); });
        element.addEventListener('focusout', (event) => {
            if (event.relatedTarget && element.contains(event.relatedTarget)) return;
            focusInside = false;
            resumeTimer();
        });

        // Keyboard-reachable close button plus the shared Escape handler.
        // Role/aria-live, the announcer and the auto-dismiss timer are unchanged
        // by this control; dismiss() above clears the timer as it always has.
        attachDismissControl(element, () => dismiss(id));

        toast.done = new Promise((resolve) => { toast.resolveDone = resolve; });
        toasts.set(id, toast);
        setType(toast, options.type || 'info');
        update(toast, message);
        reflow();
        enforceLimit(toast);
        makeTimer(toast, options.duration ?? DEFAULT_DURATION);
        announce(message, toast.type === 'error');
        return handle(toast);
    }

    function update(toast, message, type) {
        if (message !== undefined && message !== null) {
            toast.messageEl.textContent = String(message);
            toast.message = String(message);
        }
        if (type && type !== toast.type) setType(toast, type);
    }

    function handle(toast) {
        return {
            id: toast.id,
            element: toast.element,
            done: toast.done,
            get message() { return toast.message; },
            update(message, type) {
                update(toast, message, type);
                announce(toast.message, toast.type === 'error');
                return this;
            },
            dismiss(result) {
                dismiss(toast.id, result);
                return this;
            },
        };
    }

    function shortcut(type) {
        return (message, options = {}) => show(message, { ...options, type });
    }

    /**
     * Track a promise with a single toast. Resolves/rejects with the original
     * outcome while updating the toast text; the returned promise has a
     * `.toast` handle attached.
     */
    function promise(target, messages = {}) {
        const pendingText = typeof messages.pending === 'function'
            ? messages.pending()
            : (messages.pending || 'Working…');
        const active = show(pendingText, {
            duration: 0,
            type: 'info',
            ...(messages.options || {}),
        });
        const settleDuration = messages.duration ?? DEFAULT_DURATION;
        const wrapped = Promise.resolve(target).then(
            (result) => {
                const text = typeof messages.success === 'function'
                    ? messages.success(result)
                    : (messages.success || 'Done');
                active.update(text, 'success');
                active.dismiss(settleDuration);
                return result;
            },
            (error) => {
                const text = typeof messages.error === 'function'
                    ? messages.error(error)
                    : (messages.error || 'Something went wrong');
                active.update(text, 'error');
                active.dismiss(settleDuration);
                throw error;
            },
        );
        wrapped.toast = active;
        return wrapped;
    }

    /** Create a progress toast with a 0–100 progressbar and finish/fail helpers. */
    function progress(options = {}) {
        const active = show(options.message ?? 'Working…', {
            duration: 0,
            type: 'progress',
            ...(options.toastOptions || {}),
        });
        const toast = toasts.get(active.id);
        toast.progressWrap.hidden = false;
        toast.progressBar.setAttribute('role', 'progressbar');
        toast.progressBar.setAttribute('aria-label', 'Progress');
        toast.progressBar.setAttribute('aria-valuemin', '0');
        toast.progressBar.setAttribute('aria-valuemax', '100');

        const base = handle(toast);
        function setProgress(value, message) {
            const pct = Math.max(0, Math.min(100, Number(value) || 0));
            toast.progressBar.style.width = `${pct}%`;
            toast.progressBar.setAttribute('aria-valuenow', String(pct));
            toast.progressBar.setAttribute('aria-valuetext', `${pct}%`);
            if (message !== undefined) base.update(message);
            return base;
        }
        setProgress(options.value ?? 0);
        base.setProgress = setProgress;
        base.finish = (message, settle = DEFAULT_DURATION) => {
            setProgress(100, message);
            base.update(message ?? toast.message, 'success');
            base.dismiss(settle);
            return base;
        };
        base.fail = (message, settle = DEFAULT_DURATION * 1.5) => {
            base.update(message ?? toast.message, 'error');
            base.dismiss(settle);
            return base;
        };
        return base;
    }

    function clear() {
        for (const id of Array.from(toasts.keys())) dismiss(id);
    }

    return {
        element: container,
        announcer,
        show,
        success: shortcut('success'),
        info: shortcut('info'),
        warning: shortcut('warning'),
        error: shortcut('error'),
        promise,
        progress,
        dismiss,
        clear,
        getToasts: () => Array.from(toasts.values()).map((t) => t.id),
        destroy: clear,
    };
}

/** Default shared manager. */
export const toast = createToastManager();

/** Backwards-compatible one-shot helper (now returns a handle). */
export function showToast(message, type = 'info') {
    return toast.show(message, { type });
}

if (typeof window !== 'undefined') {
    window.showToast = showToast;
    window.toast = toast;
}
