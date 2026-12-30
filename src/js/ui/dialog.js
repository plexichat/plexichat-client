/**
 * Accessible dialog service.
 *
 * A small, framework-free primitive for modal dialogs. It owns the four
 * behaviours that make a modal actually usable with a keyboard and a screen
 * reader: a labelled `role="dialog"` with `aria-modal`, a focus trap, Escape
 * dismissal, and focus restoration to the element that opened the dialog.
 *
 * Every listener added on `open()` is removed on `close()`, so a dialog can be
 * opened and closed repeatedly without leaking document-level key handlers.
 */

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Only the topmost dialog reacts to Escape / Tab, matching user expectation
// for stacked dialogs (a prompt opened from another dialog, for example).
const openDialogs = [];
let nextDialogId = 0;

// Inline `display: none` hides a control just as effectively as the hidden
// attribute, but focus() on it is a no-op in real browsers. Closing a dialog
// whose opener was hidden this way used to leave keyboard focus on <body>, and
// the Tab trap could wrap onto an invisible control. Walk ancestors so a
// control inside an inline-hidden panel is excluded as well.
function isHiddenByDisplay(el) {
    for (let node = el; node; node = node.parentElement) {
        if (node.style && node.style.display === 'none') return true;
    }
    return false;
}

function isFocusable(el) {
    if (!el || el.disabled) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.closest('[hidden]')) return false;
    if (el.closest('[aria-hidden="true"]')) return false;
    if (el.closest('[inert]')) return false;
    if (isHiddenByDisplay(el)) return false;
    return true;
}

function getFocusable(root) {
    return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isFocusable);
}

// Mirror the modal service: mark exactly the body siblings we disable so we
// can restore them on close without disturbing anything else. Stacked dialogs
// are body children too, so only the top dialog stays interactive. The prior
// inert / aria-hidden state is remembered per element because a lower layer
// (the shared modal stack) may have hidden the same content first: closing the
// dialog must not hand the page back to the user while that modal is open.
const DIALOG_INERT_MARKER = 'data-dialog-inerted';
const DIALOG_PRIOR_INERT = 'data-dialog-prior-inert';
const DIALOG_PRIOR_ARIA_HIDDEN = 'data-dialog-prior-aria-hidden';

function syncInertState() {
    document.querySelectorAll(`[${DIALOG_INERT_MARKER}]`).forEach((el) => {
        if (el.getAttribute(DIALOG_PRIOR_INERT) !== '1') el.removeAttribute('inert');
        const priorAriaHidden = el.getAttribute(DIALOG_PRIOR_ARIA_HIDDEN);
        if (priorAriaHidden === null || priorAriaHidden === '') el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', priorAriaHidden);
        el.removeAttribute(DIALOG_PRIOR_INERT);
        el.removeAttribute(DIALOG_PRIOR_ARIA_HIDDEN);
        el.removeAttribute(DIALOG_INERT_MARKER);
    });
    const top = openDialogs[openDialogs.length - 1];
    if (!top || top.element.parentElement !== document.body) return;
    Array.from(document.body.children).forEach((el) => {
        if (el === top.element) return;
        el.setAttribute(DIALOG_PRIOR_INERT, el.hasAttribute('inert') ? '1' : '0');
        el.setAttribute(DIALOG_PRIOR_ARIA_HIDDEN, el.getAttribute('aria-hidden') ?? '');
        el.setAttribute('inert', '');
        el.setAttribute('aria-hidden', 'true');
        el.setAttribute(DIALOG_INERT_MARKER, '');
    });
}

/**
 * Create (but do not open) an accessible dialog.
 *
 * @param {object} [options]
 * @param {string} [options.title=''] - Visible, accessible dialog title.
 * @param {string} [options.description=''] - Optional description, linked via aria-describedby.
 * @param {Node|string|null} [options.content=null] - Body content. Strings are set as text (never HTML).
 * @param {string} [options.className=''] - Extra class on the dialog root.
 * @param {boolean} [options.closeOnBackdrop=true] - Close when the backdrop is clicked.
 * @param {boolean} [options.closeOnEscape=true] - Close on the Escape key. When
 *   false the dialog still consumes Escape (so it cannot dismiss a layer below);
 *   `onEscape` receives the consumed key instead.
 * @param {Function|null} [options.onEscape=null] - Called with the keydown event
 *   when Escape is pressed while closeOnEscape is false.
 * @param {boolean} [options.showCloseButton=true] - Render a header close (×) button.
 * @param {Node|null} [options.initialFocus=null] - Element to focus on open.
 * @param {Function|null} [options.onClose=null] - Called with the close result.
 * @returns {object} Dialog handle.
 */
export function createDialog(options = {}) {
    const {
        title = '',
        description = '',
        content = null,
        className = '',
        closeOnBackdrop = true,
        closeOnEscape = true,
        onEscape = null,
        showCloseButton = true,
        initialFocus = null,
        onClose = null,
    } = options;

    const id = `pcx-dialog-${++nextDialogId}`;
    const titleId = `${id}-title`;
    const descriptionId = `${id}-description`;

    const element = document.createElement('div');
    element.id = id;
    element.className = `pcx-dialog ${className}`.trim();
    element.setAttribute('role', 'dialog');
    element.setAttribute('aria-modal', 'true');
    element.setAttribute('aria-labelledby', titleId);
    element.setAttribute('tabindex', '-1');
    if (description) element.setAttribute('aria-describedby', descriptionId);

    const backdrop = document.createElement('div');
    backdrop.className = 'pcx-dialog-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');

    const panel = document.createElement('div');
    panel.className = 'pcx-dialog-panel';

    const header = document.createElement('div');
    header.className = 'pcx-dialog-header';

    const heading = document.createElement('h2');
    heading.id = titleId;
    heading.className = 'pcx-dialog-title';
    heading.textContent = title;
    header.appendChild(heading);

    let closeButton = null;
    if (showCloseButton) {
        closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'pcx-dialog-close';
        closeButton.setAttribute('aria-label', 'Close dialog');
        closeButton.textContent = '\u00d7';
        header.appendChild(closeButton);
    }

    const body = document.createElement('div');
    body.className = 'pcx-dialog-body';
    if (description) {
        const descriptionEl = document.createElement('p');
        descriptionEl.id = descriptionId;
        descriptionEl.className = 'pcx-dialog-description';
        descriptionEl.textContent = description;
        body.appendChild(descriptionEl);
    }
    if (content && typeof content.nodeType === 'number' && typeof content.appendChild === 'function') {
        body.appendChild(content);
    } else if (content != null && content !== '') {
        const text = document.createElement('div');
        text.className = 'pcx-dialog-content';
        text.textContent = String(content);
        body.appendChild(text);
    }

    const footer = document.createElement('div');
    footer.className = 'pcx-dialog-footer';

    panel.append(header, body, footer);
    element.append(backdrop, panel);

    let resolveClosed;
    const closed = new Promise((resolve) => {
        resolveClosed = resolve;
    });

    const handle = {
        id,
        element,
        backdrop,
        panel,
        header,
        body,
        footer,
        heading,
        closeButton,
        closed,
        isOpen: false,
        previouslyFocused: null,
        open,
        close,
        destroy: () => close(undefined),
        focus,
    };

    function focus() {
        const target = initialFocus || getFocusable(element)[0] || element;
        if (target && typeof target.focus === 'function') target.focus();
    }

    function onKeyDown(event) {
        if (openDialogs[openDialogs.length - 1] !== handle) return;
        // A higher layer (for example a modal from ui/modal.js) inerted this
        // dialog and owns keyboard interaction now. Handling the key here
        // would swallow Tab into an inert subtree and could close this dialog
        // while the layer above stays open.
        if (element.closest('[inert]') || element.closest('[aria-hidden="true"]')) return;

        if (event.key === 'Escape') {
            // The topmost dialog owns Escape even when it refuses to close.
            // Consume the key so an outer handler (e.g. the shared modal stack)
            // does not dismiss the dialog behind this one on the same press.
            event.preventDefault();
            event.stopPropagation();
            if (!closeOnEscape) {
                // Not dismissible, but a dialog that manages Escape itself
                // (the command palette) still gets the consumed key.
                if (typeof onEscape === 'function') onEscape(event);
                return;
            }
            close(undefined);
            return;
        }

        if (event.key !== 'Tab') return;
        const focusables = getFocusable(element);
        if (focusables.length === 0) {
            event.preventDefault();
            element.focus();
            return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        const inside = active && element.contains(active);
        if (event.shiftKey && (active === first || !inside)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (active === last || !inside)) {
            event.preventDefault();
            first.focus();
        }
    }

    function onBackdropClick(event) {
        if (event.target === backdrop && closeOnBackdrop) close(undefined);
    }

    function onCloseButtonClick() {
        close(undefined);
    }

    function open() {
        if (handle.isOpen) return handle;
        handle.previouslyFocused = document.activeElement;
        document.body.appendChild(element);
        openDialogs.push(handle);
        document.addEventListener('keydown', onKeyDown, true);
        backdrop.addEventListener('click', onBackdropClick);
        if (closeButton) closeButton.addEventListener('click', onCloseButtonClick);
        handle.isOpen = true;
        syncInertState();
        focus();
        return handle;
    }

    function close(result) {
        if (!handle.isOpen) return;

        // Closing a dialog also closes every dialog opened on top of it. Each
        // descendant restores focus into its own opener (often a control inside
        // this dialog), so unwinding from the top down keeps focus coherent and
        // never leaves a dangling dialog on screen.
        const startIndex = openDialogs.indexOf(handle);
        if (startIndex !== -1) {
            for (let i = openDialogs.length - 1; i > startIndex; i -= 1) {
                openDialogs[i].close(undefined);
            }
        }
        if (!handle.isOpen) return;

        handle.isOpen = false;
        const index = openDialogs.indexOf(handle);
        if (index !== -1) openDialogs.splice(index, 1);
        document.removeEventListener('keydown', onKeyDown, true);
        backdrop.removeEventListener('click', onBackdropClick);
        if (closeButton) closeButton.removeEventListener('click', onCloseButtonClick);
        if (element.parentNode) element.parentNode.removeChild(element);
        syncInertState();

        // Restore focus to the opener when it is still a live, focusable node.
        // A nested dialog's opener often lives in the parent dialog's body, which
        // may be re-rendered or disabled while this dialog is open. In that case
        // fall back into the parent (now the topmost open dialog) so focus never
        // lands on <body> behind a still-open dialog.
        const previous = handle.previouslyFocused;
        let target = previous;
        if (!target || !document.contains(target) || !isFocusable(target)) {
            const parent = getActiveDialog();
            target = parent ? (getFocusable(parent.element)[0] || parent.element) : null;
        }
        if (target && document.contains(target) && typeof target.focus === 'function') {
            target.focus();
        }
        handle.previouslyFocused = null;
        resolveClosed(result);
        if (typeof onClose === 'function') onClose(result);
    }

    return handle;
}

/**
 * Create and immediately open a dialog.
 * @param {object} [options] - Same options as createDialog.
 * @returns {object} The open dialog handle.
 */
export function openDialog(options = {}) {
    return createDialog(options).open();
}

/** @returns {object|null} The currently topmost open dialog, if any. */
export function getActiveDialog() {
    return openDialogs[openDialogs.length - 1] || null;
}

/** Close the topmost open dialog. @param {*} result */
export function closeActiveDialog(result) {
    const active = getActiveDialog();
    if (active) active.close(result);
    return Boolean(active);
}
