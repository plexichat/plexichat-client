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
                if (typeof onAction === 'function') onAction(id);
                dismiss(id);
            };
            action.addEventListener('click', onClick);
            cleanup = () => action.removeEventListener('click', onClick);
            element.appendChild(action);
        }

        attachDismissControl(element, () => dismiss(id));

        ensureRoot().appendChild(element);

        const ms = Math.max(0, Number(duration) || 0);
        const entry = { element, timer: null, cleanup };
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
            if (ms > 0) entry.timer = setTimeout(() => dismiss(id), ms);
        };
        const refreshPause = () => {
            if (focusInside || pointerInside) clearTimer();
            else scheduleTimer();
        };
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

        while (toasts.size > limit) {
            const oldest = toasts.keys().next().value;
            if (oldest === id) break;
            dismiss(oldest);
        }

        return {
            id,
            element,
            dismiss: () => dismiss(id),
            update(nextMessage) {
                text.textContent = String(nextMessage);
            },
        };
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
