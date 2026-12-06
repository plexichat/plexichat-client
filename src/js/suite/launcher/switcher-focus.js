/**
 * Focus-return resolution for the launcher switcher popover.
 *
 * The switcher captures whatever had focus when it opened and hands focus back
 * when Escape, an outside click or a route change closes it. A route change can
 * detach or hide the opener while the popover is still open, so a bare
 * `previous.focus()` on that stale node drops keyboard and screen-reader users
 * on <body>. Mirror the launcher card-menu helper: validate the opener with the
 * full focus-return guard set, then fall back to a deterministic still-connected
 * visible control.
 *
 * Pure and import-safe: it operates on plain stubs and has no side-effect
 * imports, so the guard matrix is unit-testable in node without a DOM.
 */

const FOCUS_RETURN_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * True only when a node is still a real, visible programmatic focus target.
 * A detached node, <body>/<html>, a disabled control or a node hidden by
 * inert / aria-hidden / the hidden attribute / display:none cannot be focused
 * meaningfully and would strand the user.
 *
 * @param {*} node
 * @param {*} doc
 * @returns {boolean}
 */
function isFocusReturnTarget(node, doc) {
    if (!node || typeof node.focus !== 'function') return false;
    if (node.isConnected === false) return false;
    if (!doc) return true;
    if (node === doc.body || node === doc.documentElement) return false;
    if (typeof doc.contains === 'function' && !doc.contains(node)) return false;
    if (typeof node.disabled === 'boolean' && node.disabled) return false;
    if (typeof node.hasAttribute === 'function' && node.hasAttribute('inert')) return false;
    if (typeof node.closest === 'function' && node.closest('[inert]')) return false;
    if (typeof node.getAttribute === 'function' && node.getAttribute('aria-hidden') === 'true') return false;
    if (typeof node.closest === 'function' && node.closest('[aria-hidden="true"]')) return false;
    if (typeof node.hasAttribute === 'function' && node.hasAttribute('hidden')) return false;
    if (typeof node.closest === 'function' && node.closest('[hidden]')) return false;
    if (node.style && node.style.display === 'none') return false;
    return true;
}

/**
 * First still-connected visible body control outside the closing switcher.
 * Computed at restore time so a freshly re-rendered page can supply the target.
 */
function firstVisibleBodyControl(doc, exclude) {
    if (!doc || !doc.body || typeof doc.body.querySelectorAll !== 'function') return null;
    const nodes = Array.from(doc.body.querySelectorAll(FOCUS_RETURN_SELECTOR));
    return nodes.find((node) => {
        if (exclude && typeof exclude.contains === 'function' && exclude.contains(node)) return false;
        return isFocusReturnTarget(node, doc);
    }) || null;
}

/**
 * Resolve where focus should land when the switcher is dismissed.
 *
 * Prefer the captured opener while it is still live and visible. If a route
 * change detached, disabled, inerted or hid it, use the explicit `fallback`
 * (the switcher button) when that is still focusable, otherwise the first
 * visible control in the document body, excluding the switcher itself. When
 * neither is usable, return null so the caller focuses nothing rather than
 * dropping focus on <body> or a stale node.
 *
 * @param {HTMLElement|null} opener - control focused when the switcher opened
 * @param {Document|null} doc
 * @param {HTMLElement|null} [fallback] - deterministic switcher-button fallback
 * @param {HTMLElement|null} [exclude] - closing switcher, excluded from the default
 * @returns {HTMLElement|null}
 */
export function resolveSwitcherFocusTarget(opener, doc, fallback = null, exclude = null) {
    if (isFocusReturnTarget(opener, doc)) return opener;
    if (isFocusReturnTarget(fallback, doc)) return fallback;
    return firstVisibleBodyControl(doc, exclude);
}
