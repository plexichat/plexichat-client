/**
 * Toast manager with actions (undo / retry), auto-dismiss and stacking.
 *
 * Each toast is a real DOM node in a stack container. Auto-dismiss timers are
 * cleared on manual dismiss, on action click and on manager destruction, so no
 * timer outlives its toast. Newest toasts appear last; the stack is capped.
 */
import { attachDismissControl, unregisterDismissibleToast } from './toast-dismiss.js';

/**
 * @param {object} [options]
 * @param {HTMLElement|null} [options.container=null] - Existing stack container.
 * @param {number} [options.maxToasts=5] - Maximum simultaneous toasts.
 * @param {number} [options.defaultDuration=5000] - Default auto-dismiss delay in ms.
 * @returns {object} Manager with show/dismiss/dismissAll/destroy/size.
 */
export function createToastManager(options = {}) {
    const { container = null, maxToasts = 5, defaultDuration = 5000 } = options;
    const limit = Math.max(1, Number(maxToasts) || 5);
    const defaultMs = Math.max(0, Number(defaultDuration) || 0);

    let root = container;
    let ownsRoot = false;
    const toasts = new Map();
    let nextId = 0;

    function ensureRoot() {
        if (root) return root;
        root = document.getElementById('toast-container');
        if (!root) {
            root = document.createElement('div');
            root.id = 'toast-container';
            root.className = 'toast-container';
            root.setAttribute('aria-label', 'Notifications');
            document.body.appendChild(root);
            ownsRoot = true;
        }
        return root;
    }

    function dismiss(id) {
        const entry = toasts.get(id);
        if (!entry) return false;
        toasts.delete(id);
        unregisterDismissibleToast(entry.element);
        if (entry.timer !== null) clearTimeout(entry.timer);
        if (entry.cleanup) entry.cleanup();
        if (entry.element.parentNode) entry.element.parentNode.removeChild(entry.element);
        return true;
    }

    function show(options = {}) {
        const {
            message = '',
            type = 'info',
            actionLabel = '',
            onAction = null,
            duration = defaultMs,
        } = options;
        const messageText = String(message);
        const typeText = String(type);
        const actionText = String(actionLabel || '');
        const durationMs = Math.max(0, Number(duration) || 0);
        // Retry loops and gateway bursts can re-show the identical action
        // toast (same message, type and action label). Every other toast
        // surface (ui/toast.js, settings/utils.js, toast-center.js) collapses
        // a live duplicate; this manager did not, so each repeat stacked
        // another live-region node and re-announced it, assertively for
        // errors. Collapse onto the live entry instead: adopt the newest
        // callback/duration, restart its clock (respecting hover/focus
        // pause) and, for polite toasts only, flip a zero-width space so the
        // live region re-announces the repeat instead of staying silent.
        // Error floods stay deduped and silent, matching ui/toast.js.
        const duplicate = Array.from(toasts.values()).find(
            (entry) => entry.message === messageText
                && entry.type === typeText
                && entry.actionLabel === actionText,
        );
        if (duplicate) {
            duplicate.onAction = typeof onAction === 'function' ? onAction : null;
            duplicate.ms = durationMs;
            if (duplicate.type !== 'error') {
                duplicate.announceFlip = !duplicate.announceFlip;
                duplicate.text.textContent =
                    `${duplicate.message}${duplicate.announceFlip ? '\u200b' : ''}`;
            }
            if (duplicate.restartTimer) duplicate.restartTimer();
            return duplicate.handle;
        }
        const id = ++nextId;
        // Only errors interrupt screen-reader users. Warnings are advisory and
        // stay polite/status, matching ui/toast.js, settings/utils.js and
        // toast-center.js; an assertive warning pre-empts whatever the user is
        // currently hearing for a routine, non-blocking message.
        const isUrgent = type === 'error';

        const element = document.createElement('div');
        element.className = `toast pcx-toast pcx-toast--${type}`;
        element.setAttribute('role', isUrgent ? 'alert' : 'status');
        element.setAttribute('aria-live', isUrgent ? 'assertive' : 'polite');

        const text = document.createElement('span');
        text.className = 'pcx-toast-message';
        text.textContent = String(message);
        element.appendChild(text);

        let cleanup = null;
        if (actionLabel) {
            const action = document.createElement('button');
            action.type = 'button';
            action.className = 'pcx-toast-action';
            action.textContent = actionLabel;
            // UX-53: the visible label also sits inside the toast's live
            // region, so give the control a stable explicit accessible name.
            // Screen readers can then find Retry / Undo / View as a named
            // button without depending on live-region text.
            action.setAttribute('aria-label', String(actionLabel));
            const onClick = () => {
                // Read the live entry's callback so a deduped repeat's newest
                // onAction (adopted above) is the one that fires.
                const current = toasts.get(id);
                if (current && typeof current.onAction === 'function') current.onAction(id);
                dismiss(id);
            };
            action.addEventListener('click', onClick);
            cleanup = () => action.removeEventListener('click', onClick);
            element.appendChild(action);
        }

        attachDismissControl(element, () => dismiss(id));

        ensureRoot().appendChild(element);

        const entry = {
            element, text, timer: null, cleanup,
            message: messageText, type: typeText, actionLabel: actionText,
            onAction: typeof onAction === 'function' ? onAction : null,
            ms: durationMs, announceFlip: false, restartTimer: null, handle: null,
            paused: false,
        };
        // Pause the auto-dismiss clock while the toast is hovered or contains
        // focus, matching ui/toast.js and toast-center.js. Without this the
        // action toast vanished on a fixed timer even while a pointer user was
        // reading it or a keyboard user was tabbing toward Undo / Retry, and
        // the dismissal removed the focused node. Track the two sources
        // separately so mouseleave does not resume the clock while focus is
        // still inside (or vice versa); resume with a fresh full delay.
        let focusInside = false;
        let pointerInside = false;
        const clearTimer = () => {
            if (entry.timer !== null) clearTimeout(entry.timer);
            entry.timer = null;
        };
        const scheduleTimer = () => {
            clearTimer();
            if (entry.ms > 0) entry.timer = setTimeout(() => dismiss(id), entry.ms);
        };
        const refreshPause = () => {
            const paused = focusInside || pointerInside;
            entry.paused = paused;
            if (paused) clearTimer();
            else scheduleTimer();
        };
        // A deduped repeat re-enters refreshPause, so it restarts the clock
        // from the latest hit without arming a timer under hover/focus.
        entry.restartTimer = () => refreshPause();
        const onMouseEnter = () => { pointerInside = true; refreshPause(); };
        const onMouseLeave = () => { pointerInside = false; refreshPause(); };
        const onFocusIn = () => { focusInside = true; refreshPause(); };
        const onFocusOut = (event) => {
            if (event.relatedTarget && element.contains(event.relatedTarget)) return;
            focusInside = false;
            refreshPause();
        };
        element.addEventListener('mouseenter', onMouseEnter);
        element.addEventListener('mouseleave', onMouseLeave);
        element.addEventListener('focusin', onFocusIn);
        element.addEventListener('focusout', onFocusOut);
        const actionCleanup = cleanup;
        entry.cleanup = () => {
            if (actionCleanup) actionCleanup();
            element.removeEventListener('mouseenter', onMouseEnter);
            element.removeEventListener('mouseleave', onMouseLeave);
            element.removeEventListener('focusin', onFocusIn);
            element.removeEventListener('focusout', onFocusOut);
        };
        toasts.set(id, entry);
        scheduleTimer();

        // A toast the user is hovering or that contains focus has its clock
        // paused; evicting it would hide the message mid-read and strand
        // keyboard focus on <body> (WCAG 2.2.1 / 2.4.3). Skip interactive
        // entries (and stale disconnected ones are never protected), so
        // overflow is bounded by the interaction sources and drains when
        // they end.
        while (toasts.size > limit) {
            let victimId;
            for (const [candidateId, candidate] of toasts) {
                if (candidateId === id) continue;
                if (candidate.paused && candidate.element.isConnected) continue;
                victimId = candidateId;
                break;
            }
            if (victimId === undefined) break;
            dismiss(victimId);
        }

        const handle = {
            id,
            element,
            dismiss: () => dismiss(id),
            update(nextMessage) {
                // Keep the dedupe key in sync with the renamed message.
                entry.message = String(nextMessage);
                entry.announceFlip = false;
                text.textContent = entry.message;
            },
        };
        entry.handle = handle;
        return handle;
    }

    function dismissAll() {
        Array.from(toasts.keys()).forEach(dismiss);
    }

    function destroy() {
        dismissAll();
        if (ownsRoot && root && root.parentNode) root.parentNode.removeChild(root);
        root = null;
        ownsRoot = false;
    }

    return {
        show,
        dismiss,
        dismissAll,
        destroy,
        get size() { return toasts.size; },
    };
}

let sharedManager = null;
function getSharedManager() {
    if (!sharedManager) sharedManager = createToastManager();
    return sharedManager;
}

/** Show an action toast through a lazily-created shared manager. */
export function showActionToast(options = {}) {
    return getSharedManager().show(options);
}

/** Dismiss every toast in the shared manager. */
export function dismissAllToasts() {
    if (sharedManager) sharedManager.dismissAll();
}
