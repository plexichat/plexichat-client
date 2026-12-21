/**
 * Shared accessible modal helper for PlexiSum's UI phases.
 *
 * Kept dependency-free so every dialog (import mapping, export, search,
 * shortcuts, offline queue) behaves the same way: labelled dialog role,
 * focus trap, Escape handling, and focus restoration to the invoking control.
 * The helper is DOM-only so unit tests can drive it with happy-dom.
 */

import { inertDialogSiblings } from '../../../../ui/dialog-inert.js';
import { createOverlayLayer } from '../../../shared/overlay-stack.js';

let dialogSeq = 0;

const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * @param {Object} options
 * @param {string} options.title
 * @param {Document} [options.doc]
 * @param {string} [options.className] override the base class name
 * @param {Function} [options.onEscape] called when Escape is pressed
 * @returns {{overlay: HTMLElement, panel: HTMLElement, body: HTMLElement,
 *   footer: HTMLElement, heading: HTMLElement, open: Function, close: Function,
 *   addButton: Function, focusFirst: Function}}
 */
export function createDialog({
    title = '',
    doc,
    className = 'plexisum-dialog',
    onEscape,
} = {}) {
    const docRef = doc || globalThis.document;
    if (!docRef) throw new Error('createDialog needs a document');

    dialogSeq += 1;
    const overlay = docRef.createElement('div');
    overlay.className = `${className}-overlay`;
    overlay.dataset.plexisumDialog = 'true';

    const panel = docRef.createElement('div');
    panel.className = className;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');

    const heading = docRef.createElement('h2');
    heading.className = `${className}-title`;
    heading.id = `${className}-title-${dialogSeq}`;
    heading.textContent = title;
    panel.setAttribute('aria-labelledby', heading.id);

    const body = docRef.createElement('div');
    body.className = `${className}-body`;
    const footer = docRef.createElement('div');
    footer.className = `${className}-footer`;
    panel.append(heading, body, footer);
    overlay.appendChild(panel);

    let previousFocus = null;
    let opened = false;
    let restoreInert = () => {};
    // Nested PlexiSum dialogs stack; the shared suite overlay stack keeps
    // Escape with the topmost one (and yields it to a suite palette above).
    const layer = createOverlayLayer(`${className}-${dialogSeq}`);

    function focusable() {
        return Array.from(panel.querySelectorAll(FOCUSABLE))
            .filter((el) => !el.hidden && el.getAttribute('aria-hidden') !== 'true');
    }

    function focusFirst() {
        const preferred = panel.querySelector('[data-autofocus]');
        const target = preferred && preferred.focus ? preferred : focusable()[0];
        target?.focus?.();
    }

    function onKeydown(event) {
        // Only the topmost overlay arbitrates keys; a suite palette opened
        // above this dialog owns Escape and Tab.
        if (!layer.isTop()) return;
        if (event.key === 'Escape') {
            if (!layer.claimEscape(event)) return;
            event.stopPropagation();
            onEscape?.();
        } else if (event.key === 'Tab') {
            const items = focusable();
            if (!items.length) {
                event.preventDefault();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const active = docRef.activeElement;
            // A re-render detaches the focused control and drops focus to
            // <body>; !panel.contains(active) pulls it back into the live dialog.
            if (event.shiftKey && (active === first || !panel.contains(active))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
                event.preventDefault();
                first.focus();
            }
        }
    }

    function open() {
        if (opened) return;
        previousFocus = docRef.activeElement || null;
        (docRef.body || docRef.documentElement).appendChild(overlay);
        layer.open();
        // Listen on the document, not just the overlay: when a re-render
        // detaches the focused control the browser moves focus to <body>, so
        // the Tab keydown is dispatched there and would never reach an
        // overlay-scoped listener.
        docRef.addEventListener('keydown', onKeydown);
        opened = true;
        // Move focus into the dialog before hiding the page behind it. The
        // opener is a sibling of the overlay, so inerting first would leave
        // the still-focused opener inside inert + aria-hidden content.
        focusFirst();
        restoreInert = inertDialogSiblings(overlay);
    }

    function close() {
        if (!opened) return;
        layer.close();
        docRef.removeEventListener('keydown', onKeydown);
        restoreInert();
        restoreInert = () => {};
        overlay.remove();
        opened = false;
        if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected !== false) {
            previousFocus.focus();
        }
        previousFocus = null;
    }

    function addButton(label, {
        kind = 'secondary',
        onClick,
        autofocus = false,
        ariaLabel,
    } = {}) {
        const button = docRef.createElement('button');
        button.type = 'button';
        button.className = `btn btn-${kind}`;
        button.textContent = label;
        if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
        if (autofocus) button.dataset.autofocus = 'true';
        if (typeof onClick === 'function') button.addEventListener('click', onClick);
        footer.appendChild(button);
        return button;
    }

    return { overlay, panel, body, footer, heading, open, close, addButton, focusFirst };
}

/**
 * Move focus into the first dialog currently in the document. Used by the
 * shortcut registry when a dialog is re-opened from a keyboard command.
 */
export function focusOpenDialog(doc = globalThis.document) {
    const panel = doc?.querySelector?.('[data-plexisum-dialog] [role="dialog"]');
    if (!panel) return false;
    const target = panel.querySelector('[data-autofocus]')
        || panel.querySelector(FOCUSABLE);
    target?.focus?.();
    return Boolean(target);
}
