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
 * The restore is idempotent and refuses to focus a stale (detached) opener or
 * one still marked inert / aria-hidden.
 *
 * @returns {() => void}
 */
export function captureFocusReturn() {
    const doc = typeof document !== 'undefined' ? document : null;
    const opener = doc ? doc.activeElement : null;
    let restored = false;
    return () => {
        if (restored) return;
        restored = true;
        if (!opener || typeof opener.focus !== 'function') return;
        if (doc && opener === doc.body) return;
        if (doc && typeof doc.contains === 'function' && !doc.contains(opener)) return;
        if (opener.hasAttribute?.('inert') || opener.getAttribute?.('aria-hidden') === 'true') return;
        opener.focus();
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
