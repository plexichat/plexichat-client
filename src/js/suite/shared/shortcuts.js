/**
 * Discoverable keyboard-shortcut cheatsheet for the PlexiSuite shell.
 *
 * The catalogue is data so the overlay, the help command and any future
 * documentation surface stay in sync. Activation is kept separate from the
 * shell so the trigger rules can be unit-tested.
 */

import { inertDialogSiblings } from '../../ui/dialog-inert.js';
import { createOverlayLayer } from './overlay-stack.js';
import {
    registerHistoryDismiss,
    unregisterHistoryDismiss,
} from '../../ui/history-dismiss.js';

// ---- Focus return ---------------------------------------------------------
//
// The shortcut overlay is a dialog: dismissing it must never strand keyboard
// focus on <body>. Its sibling command palette validates the opener and falls
// back to a live control; apply the same guard here.

const FOCUS_RETURN_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * True only when the node is actually rendered. The attribute checks below
 * cannot see an ancestor hidden by CSS: the settings menu, for example, is
 * closed with the `hidden` class immediately after its "Keyboard shortcuts"
 * item opens this overlay, so the remembered opener still looks focusable.
 * Calling focus() on a display:none node is a silent no-op and focus falls
 * to <body>. Ask the platform about the node's rendered visibility, and keep
 * the previous attribute-only behaviour for plain stubs that model neither.
 */
function isRendered(node) {
    if (typeof node.checkVisibility === 'function') {
        return node.checkVisibility({ checkVisibilityCSS: true });
    }
    if (typeof node.getClientRects === 'function') {
        return node.getClientRects().length > 0;
    }
    return true;
}

/** True only for a still-connected, visible programmatic focus target. */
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
    if (!isRendered(node)) return false;
    return true;
}

/** First still-connected visible body control outside the closing overlay. */
function firstVisibleBodyControl(doc, exclude) {
    if (!doc || !doc.body || typeof doc.body.querySelectorAll !== 'function') return null;
    const nodes = Array.from(doc.body.querySelectorAll(FOCUS_RETURN_SELECTOR));
    return nodes.find((node) => {
        if (exclude && typeof exclude.contains === 'function' && exclude.contains(node)) return false;
        return isFocusReturnTarget(node, doc);
    }) || null;
}

/**
 * Resolve where focus lands when the shortcut overlay is dismissed. A
 * re-render can detach or hide the opener while the overlay is open; handing
 * focus to that stale node strands keyboard users on <body>. In that case fall
 * back to the first still-connected visible control in the document body,
 * excluding the overlay itself. Mirrors the sibling command palette.
 *
 * @param {HTMLElement|null} opener
 * @param {Document|null} doc
 * @param {HTMLElement|null} [container] closing overlay, excluded from fallback
 * @returns {HTMLElement|null}
 */
export function resolveShortcutFocusTarget(opener, doc, container = null) {
    if (isFocusReturnTarget(opener, doc)) return opener;
    return firstVisibleBodyControl(doc, container);
}

export const SUITE_SHORTCUTS = Object.freeze([
    { id: 'palette', keys: 'Ctrl / Cmd + K', label: 'Open the command palette', group: 'Global' },
    { id: 'help', keys: '?', label: 'Show keyboard shortcuts', group: 'Global' },
    { id: 'dismiss', keys: 'Esc', label: 'Close a palette, menu or overlay', group: 'Global' },
    { id: 'rail', keys: '↑ / ↓', label: 'Move between apps in the rail', group: 'Navigation' },
    { id: 'ribbon', keys: '← / →', label: 'Move between ribbon commands', group: 'Navigation' },
    { id: 'search-clear', keys: 'Esc', label: 'Clear the global search', group: 'Search' },
]);

/**
 * True for the standalone `?` key, ignoring chords and typing targets.
 * Shift+/ is accepted for layouts that require the modifier.
 */
export function isHelpShortcut(event) {
    if (!event || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key === '?') return true;
    return event.key === '/' && Boolean(event.shiftKey);
}

/** True when a key event originated in an editable control. */
export function isTypingTarget(target) {
    if (!target || typeof target.closest !== 'function') return false;
    if (target.closest('input, textarea, select')) return true;
    const editable = target.closest('[contenteditable]');
    return Boolean(editable) && editable.getAttribute('contenteditable') !== 'false';
}

/** @returns {{group: string, items: object[]}[]} preserving catalogue order */
export function groupShortcuts(shortcuts = SUITE_SHORTCUTS) {
    const groups = new Map();
    for (const shortcut of shortcuts || []) {
        const key = shortcut.group || 'General';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(shortcut);
    }
    return [...groups].map(([group, items]) => ({ group, items }));
}

/**
 * Build the `?` overlay inside `root`.
 *
 * @param {{root: HTMLElement, doc?: Document, shortcuts?: object[]}} options
 */
export function createShortcutOverlay({
    root,
    doc = typeof document !== 'undefined' ? document : null,
    shortcuts = SUITE_SHORTCUTS,
} = {}) {
    const empty = { open() {}, close() {}, toggle() {}, isOpen: () => false };
    if (!root || !doc) return empty;

    // One layer in the shared suite overlay stack: Escape closes the
    // cheatsheet only while it is the topmost surface.
    const layer = createOverlayLayer('suite-shortcuts-overlay');

    let isOpen = false;
    let previousFocus = null;
    let restoreInert = () => {};

    root.classList.add('suite-shortcuts-overlay');
    root.classList.add('hidden');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Keyboard shortcuts');

    const panel = doc.createElement('div');
    panel.className = 'suite-shortcuts-panel';
    // The panel is a height-bounded scroll viewport whose shortcut rows
    // have no focusable descendants. Make it a focusable, named region so
    // keyboard and AT users can scroll to off-screen shortcuts.
    panel.setAttribute('tabindex', '0');
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Keyboard shortcuts');
    const head = doc.createElement('div');
    head.className = 'suite-shortcuts-head';
    const title = doc.createElement('h2');
    title.textContent = 'Keyboard shortcuts';
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'suite-shortcuts-close';
    close.setAttribute('aria-label', 'Close keyboard shortcuts');
    close.textContent = '×';
    head.append(title, close);
    panel.appendChild(head);

    for (const { group, items } of groupShortcuts(shortcuts)) {
        const section = doc.createElement('section');
        section.className = 'suite-shortcuts-group';
        section.setAttribute('aria-label', `${group} shortcuts`);
        const heading = doc.createElement('h3');
        heading.textContent = group;
        section.appendChild(heading);
        const list = doc.createElement('dl');
        for (const shortcut of items) {
            const key = doc.createElement('dt');
            const kbd = doc.createElement('kbd');
            kbd.textContent = shortcut.keys;
            key.appendChild(kbd);
            const description = doc.createElement('dd');
            description.textContent = shortcut.label;
            list.append(key, description);
        }
        section.appendChild(list);
        panel.appendChild(section);
    }
    root.appendChild(panel);

    const doClose = (restoreFocus = false) => {
        if (!isOpen) return;
        isOpen = false;
        layer.close();
        // Drop the Back guard on every close path (Escape, close button,
        // backdrop, toggle): its marker entry is popped without replaying
        // navigation. On a Back dismissal the guard has already cleared the
        // registry, so this is a no-op there.
        unregisterHistoryDismiss('suite-shortcuts-overlay');
        root.classList.add('hidden');
        // Release the page behind the overlay on every dismissal path.
        // The handle is reset so a repeated close can never double-restore.
        restoreInert();
        restoreInert = () => {};
        if (restoreFocus) {
            // Validate the opener: a detached / disabled / inert / hidden node
            // cannot receive focus. Fall back to a still-connected visible
            // control outside this overlay instead of dropping focus to <body>.
            const target = resolveShortcutFocusTarget(previousFocus, doc, root);
            previousFocus = null;
            if (target && typeof target.focus === 'function') target.focus();
        } else {
            previousFocus = null;
        }
    };
    const doOpen = () => {
        if (isOpen) return;
        isOpen = true;
        layer.open();
        previousFocus = doc.activeElement || null;
        root.classList.remove('hidden');
        // Arm the Back guard on reveal: Back closes the overlay (restoring
        // focus like Escape, via doClose(true)) instead of replaying the
        // suite hash route underneath it. doClose unregisters.
        registerHistoryDismiss('suite-shortcuts-overlay', () => doClose(true));
        close.focus();
        // Move focus into the dialog before hiding the page behind it.
        // The opener is a sibling of this overlay, so inerting first would
        // leave the still-focused opener inside inert + aria-hidden content.
        restoreInert = inertDialogSiblings(root);
    };

    close.addEventListener('click', () => doClose(true));
    root.addEventListener('mousedown', (event) => {
        if (event.target === root) doClose(true);
    });
    root.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        if (!layer.claimEscape(event)) return;
        doClose(true);
    });

    return {
        open: doOpen,
        close: doClose,
        toggle: () => (isOpen ? doClose(true) : doOpen()),
        isOpen: () => isOpen,
    };
}
