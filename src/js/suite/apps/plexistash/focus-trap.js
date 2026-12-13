/**
 * Small, dependency-free focus trap for PlexiStash's in-app dialogs.
 *
 * The shared ``src/js/ui/modal.js`` helper is built around globally registered
 * ``#id`` modals and ``window.closeModal``; Stash dialogs are created ad hoc
 * (share matrix, delete confirmation, inline rename) and must be testable in
 * isolation. This helper keeps the Tab cycle and Escape handling local to a
 * single container without touching the global modal stack.
 */

/** Elements that can receive keyboard focus inside a dialog. */
export const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Return the focusable descendants of ``root`` in DOM order, skipping hidden
 * / inert nodes. Extracted so callers can inspect the trap order in tests.
 * @param {HTMLElement} root
 * @returns {HTMLElement[]}
 */
export function getFocusable(root) {
    if (!root?.querySelectorAll) return [];
    return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
        if (el.disabled) return false;
        if (el.getAttribute('aria-hidden') === 'true') return false;
        // A control under an aria-hidden ancestor is removed from the
        // accessibility tree even when the control itself carries no marker,
        // so the trap must never land on it (same guard as
        // isFocusReturnTarget below and ui/dialog-stack.js).
        if (el.closest?.('[aria-hidden="true"]')) return false;
        if (el.closest('[hidden]') || el.closest('[inert]')) return false;
        // happy-dom has no layout; treat "no explicit hidden ancestor" as
        // focusable there. Browsers additionally check offsetParent.
        if (typeof el.offsetParent === 'undefined') return true;
        return el.offsetParent !== null || el === document.activeElement;
    });
}

/**
 * Attach a keydown focus trap to ``root``. Escape invokes ``onEscape`` and Tab
 * cycles between the first and last focusable descendants.
 *
 * @param {HTMLElement} root
 * @param {{onEscape?: () => void}} [options]
 * @returns {() => void} detach function (idempotent)
 */
export function attachFocusTrap(root, { onEscape } = {}) {
    if (!root) return () => {};
    if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1');

    function onKeydown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onEscape?.();
            return;
        }
        if (event.key !== 'Tab') return;
        const focusables = getFocusable(root);
        if (!focusables.length) {
            event.preventDefault();
            root.focus();
            return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        const inside = Boolean(active && root.contains(active));
        if (event.shiftKey) {
            if (!inside || active === first) {
                event.preventDefault();
                last.focus();
            }
        } else if (!inside || active === last) {
            event.preventDefault();
            first.focus();
        }
    }

    root.addEventListener('keydown', onKeydown);
    let detached = false;
    return () => {
        if (detached) return;
        detached = true;
        root.removeEventListener('keydown', onKeydown);
    };
}

/**
 * True only when `node` is still a real, visible programmatic focus target.
 *
 * An opener can be detached by a re-render while a dialog is open, or hidden
 * with `aria-hidden`, `[hidden]`, `inert` or `style.display = 'none'`. Calling
 * focus() on such a node is a no-op (the browser leaves / moves focus to
 * <body>) or parks keyboard focus on an element no screen reader announces.
 * Checking all of those conditions in one place keeps every restore path
 * consistent; layout checks are skipped when the environment reports none so
 * headless DOM implementations stay deterministic.
 */
function isFocusReturnTarget(node, doc) {
    if (!node || typeof node.focus !== 'function') return false;
    if (node.isConnected === false) return false;
    if (!doc) return true;
    if (node === doc.body || node === doc.documentElement) return false;
    if (typeof doc.contains === 'function' && !doc.contains(node)) return false;
    if (typeof node.disabled === 'boolean' && node.disabled) return false;
    if (node.hasAttribute?.('inert') || node.closest?.('[inert]')) return false;
    if (node.getAttribute?.('aria-hidden') === 'true' || node.closest?.('[aria-hidden="true"]')) return false;
    if (node.hasAttribute?.('hidden') || node.closest?.('[hidden]')) return false;
    if (node.style?.display === 'none') return false;
    return true;
}

/**
 * Deterministic last resort when the captured opener is no longer usable:
 * the first still-visible focusable control in the document body. This is a
 * real, announced control rather than <body>, and it is computed at restore
 * time so a freshly re-rendered page can supply the target.
 */
function defaultFocusFallback(doc) {
    if (!doc || typeof doc.body?.querySelectorAll !== 'function') return null;
    const nodes = Array.from(doc.body.querySelectorAll(FOCUSABLE_SELECTOR));
    return nodes.find((node) => isFocusReturnTarget(node, doc)) || null;
}

/**
 * Capture the element focused before an ad-hoc dialog opened so closing the
 * dialog can hand keyboard focus back to its opener.
 *
 * The PlexiStash viewer moves focus into the dialog on open and traps Tab
 * inside it, but dismissal used to remove the focused node along with the
 * overlay: activeElement fell back to <body> and keyboard / screen-reader
 * users were stranded at the top of the page. Capture the opener BEFORE focus
 * moves in, then call the returned function on every close path (Escape, close
 * button, overlay click).
 *
 * The restore is idempotent. A stale opener (detached, aria-hidden, inert or
 * display:none) is never focused: focus goes to `fallback` when one is given,
 * otherwise to the first visible control in the document body. When neither
 * is usable nothing is focused, so focus never lands on <body> or an invisible
 * node through this helper.
 *
 * @param {HTMLElement|null} [fallback] - optional stable focus target
 * @returns {() => void}
 */
export function captureFocusReturn(fallback = null) {
    const doc = typeof document !== 'undefined' ? document : null;
    const opener = doc ? doc.activeElement : null;
    let restored = false;
    return () => {
        if (restored) return;
        restored = true;
        let target;
        if (isFocusReturnTarget(opener, doc)) {
            target = opener;
        } else if (isFocusReturnTarget(fallback, doc)) {
            target = fallback;
        } else {
            target = defaultFocusFallback(doc);
        }
        if (target && typeof target.focus === 'function') target.focus();
    };
}

/**
 * Move focus to the first focusable control in ``root`` (or the root itself).
 * @param {HTMLElement} root
 */
export function focusFirst(root) {
    if (!root) return;
    const first = getFocusable(root)[0];
    if (first) first.focus();
    else root.focus();
}
