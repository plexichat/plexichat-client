/**
 * Accessible dialog service.
 *
 * A small, framework-free primitive for modal dialogs. It owns the behaviours
 * that make a modal actually usable with a keyboard and a screen reader: a
 * labelled `role="dialog"` with `aria-modal`, a focus trap, Escape dismissal,
 * and focus restoration to the element that opened the dialog. The page behind
 * the topmost dialog is inerted through the shared ``ui/dialog-inert.js``
 * setter, so screen readers cannot reach content the user cannot see.
 *
 * Dialogs form an explicit stack. Only the topmost dialog reacts to Escape /
 * Tab, the underlying dialogs are marked `inert` + `aria-hidden`, depth is
 * exposed for CSS stacking, and focus is restored back through the stack when
 * a nested dialog closes. Closing a dialog also closes any dialogs opened on
 * top of it so the stack can never be left in a dangling state.
 *
 * Every listener added on `open()` is removed on `close()`, so a dialog can be
 * opened and closed repeatedly without leaking document-level key handlers.
 */

import { inertDialogSiblings } from './dialog-inert.js';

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

function isFocusable(el) {
    if (!el || el.disabled) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.closest('[hidden]')) return false;
    if (el.closest('[aria-hidden="true"]')) return false;
    if (el.closest('[inert]')) return false;
    return true;
}

function getFocusable(root) {
    return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isFocusable);
}

function refreshDepths() {
    openDialogs.forEach((dialog, index) => {
        dialog.depth = index + 1;
        dialog.element.dataset.pcxDialogDepth = String(index + 1);
        dialog.element.style.setProperty('--pcx-dialog-depth', String(index));
    });
}

function setAncestorHidden(dialog, hidden) {
    if (!dialog || !dialog.element) return;
    if (hidden) {
        if (dialog.element.dataset.pcxAncestorHidden === 'true') return;
        dialog.element.dataset.pcxAncestorHidden = 'true';
        dialog.element.setAttribute('inert', '');
        dialog.element.setAttribute('aria-hidden', 'true');
    } else {
        if (dialog.element.dataset.pcxAncestorHidden !== 'true') return;
        delete dialog.element.dataset.pcxAncestorHidden;
        dialog.element.removeAttribute('inert');
        dialog.element.removeAttribute('aria-hidden');
    }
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
 * @param {boolean} [options.closeOnEscape=true] - Close on the Escape key.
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

    let restoreBackgroundInert = () => {};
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
        depth: 0,
        parentDialog: null,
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

        if (event.key === 'Escape') {
            if (!closeOnEscape) return;
            event.preventDefault();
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
        handle.parentDialog = openDialogs[openDialogs.length - 1] || null;
        document.body.appendChild(element);
        openDialogs.push(handle);
        document.addEventListener('keydown', onKeyDown, true);
        backdrop.addEventListener('click', onBackdropClick);
        if (closeButton) closeButton.addEventListener('click', onCloseButtonClick);
        handle.isOpen = true;
        refreshDepths();

        // Move focus into the new dialog before hiding anything behind it, so
        // no inert / aria-hidden ancestor ever contains the active element.
        focus();
        restoreBackgroundInert = inertDialogSiblings(element);
        if (handle.parentDialog && handle.parentDialog.isOpen) {
            setAncestorHidden(handle.parentDialog, true);
        }
        return handle;
    }

    function close(result) {
        if (!handle.isOpen) return;

        // Close anything opened on top of this dialog first. Each child restores
        // focus into its own parent, so unwinding top-down keeps focus coherent.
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

        refreshDepths();

        // Release the background inert state on every close path, before focus
        // returns to the opener so no focused node is left inert. The shared
        // setter's restore is idempotent; the no-op assignment guards re-entry.
        restoreBackgroundInert();
        restoreBackgroundInert = () => {};
        const parent = handle.parentDialog;
        if (parent && parent.isOpen) setAncestorHidden(parent, false);

        // Restore focus to the opener when possible; if the opener was inside a
        // dialog that has since closed, fall back to the nearest open ancestor.
        let target = handle.previouslyFocused;
        if (!target || !document.contains(target) || !isFocusable(target)) {
            const ancestor = (parent && parent.isOpen) ? parent : getActiveDialog();
            target = ancestor ? (getFocusable(ancestor.element)[0] || ancestor.element) : null;
        }
        if (target && document.contains(target) && typeof target.focus === 'function') {
            target.focus();
        }

        handle.previouslyFocused = null;
        handle.parentDialog = null;
        handle.depth = 0;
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

/** @returns {object[]} A snapshot of the open dialog stack, bottom to top. */
export function getDialogStack() {
    return openDialogs.slice();
}

/** Close the topmost open dialog. @param {*} result */
export function closeActiveDialog(result) {
    const active = getActiveDialog();
    if (active) active.close(result);
    return Boolean(active);
}

/**
 * Reusable confirm-with-input flow built on the dialog service.
 *
 * Combines the semantics of `showConfirm` (explicit Confirm / Cancel actions)
 * with a single validated text field. Invalid submissions keep the dialog open,
 * flag the field with `aria-invalid` and announce the reason in a live region.
 * Escaping, cancelling or dismissing resolves with `{ confirmed: false }`.
 *
 * @param {object} [options]
 * @param {string} [options.title='Please confirm'] - Dialog title.
 * @param {string} [options.message=''] - Description shown under the title.
 * @param {string} [options.label=''] - Field label (falls back to the title, visually hidden when equal).
 * @param {string} [options.value=''] - Initial field value.
 * @param {string} [options.placeholder=''] - Field placeholder.
 * @param {string} [options.inputType='text'] - Input `type`.
 * @param {string} [options.confirmLabel='Confirm'] - Accept button text.
 * @param {string} [options.cancelLabel='Cancel'] - Cancel button text.
 * @param {boolean} [options.required=false] - Reject empty values.
 * @param {Function|null} [options.validate=null] - `(value) => string|false|null`; a string is the error message.
 * @param {Function|null} [options.transform=null] - Map the accepted raw string before resolving.
 * @param {string} [options.className=''] - Extra dialog class.
 * @returns {Promise<{confirmed: boolean, value: *}>} Resolution also carries a `.dialog` handle.
 */
export function confirmWithInput(options = {}) {
    const {
        title = 'Please confirm',
        message = '',
        label = '',
        value = '',
        placeholder = '',
        inputType = 'text',
        confirmLabel = 'Confirm',
        cancelLabel = 'Cancel',
        required = false,
        validate = null,
        transform = null,
        className = '',
    } = options;

    const form = document.createElement('form');
    form.className = 'pcx-dialog-input-form';
    const fieldId = `pcx-confirm-input-${++nextDialogId}`;
    const errorId = `${fieldId}-error`;
    const hintId = `${fieldId}-hint`;

    const labelEl = document.createElement('label');
    labelEl.className = 'pcx-dialog-input-label';
    labelEl.htmlFor = fieldId;
    const visibleLabel = label || title;
    labelEl.textContent = visibleLabel;
    if (!label) labelEl.classList.add('pcx-sr-only');

    const input = document.createElement('input');
    input.id = fieldId;
    input.className = 'pcx-dialog-input';
    input.type = inputType;
    input.value = value == null ? '' : String(value);
    if (placeholder) input.placeholder = String(placeholder);
    if (required) {
        input.required = true;
        input.setAttribute('aria-required', 'true');
    }
    input.setAttribute('aria-describedby', `${errorId} ${hintId}`);

    const hint = document.createElement('span');
    hint.id = hintId;
    hint.className = 'pcx-sr-only';
    hint.textContent = required ? 'This field is required.' : 'Type a value to continue.';

    const errorEl = document.createElement('div');
    errorEl.id = errorId;
    errorEl.className = 'pcx-dialog-input-error';
    errorEl.setAttribute('role', 'alert');
    // role=alert is implicitly assertive; an explicit polite aria-live would
    // override that and downgrade a validation failure to a status message.
    errorEl.setAttribute('aria-live', 'assertive');

    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'btn btn-secondary pcx-dialog-input-cancel';
    cancelButton.textContent = cancelLabel;

    const submitButton = document.createElement('button');
    submitButton.type = 'submit';
    submitButton.className = 'btn btn-primary pcx-dialog-input-accept';
    submitButton.textContent = confirmLabel;

    form.append(labelEl, input, hint, errorEl);
    let pending = false;

    const dialog = createDialog({
        title,
        description: message,
        content: form,
        className: `pcx-confirm-input ${className}`.trim(),
        initialFocus: input,
        onClose: () => {
            form.removeEventListener('submit', onSubmit);
            cancelButton.removeEventListener('click', onCancel);
            input.removeEventListener('input', onInput);
        },
    });
    dialog.footer.append(cancelButton, submitButton);

    function showError(messageText) {
        errorEl.textContent = messageText;
        input.setAttribute('aria-invalid', 'true');
    }

    function clearError() {
        errorEl.textContent = '';
        input.removeAttribute('aria-invalid');
    }

    async function onSubmit(event) {
        if (event) event.preventDefault();
        if (pending || !dialog.isOpen) return;
        pending = true;
        submitButton.disabled = true;
        clearError();

        const raw = input.value;
        let errorMessage = null;
        if (required && !raw.trim()) errorMessage = 'This field is required.';
        if (!errorMessage && typeof validate === 'function') {
            try {
                const result = await validate(raw);
                if (typeof result === 'string' && result) errorMessage = result;
                else if (result === false) errorMessage = 'Invalid value';
            } catch (error) {
                errorMessage = (error && error.message) || 'Invalid value';
            }
        }

        pending = false;
        submitButton.disabled = false;
        if (!dialog.isOpen) return;

        if (errorMessage) {
            showError(errorMessage);
            input.focus();
            return;
        }

        let accepted = raw;
        if (typeof transform === 'function') {
            try {
                accepted = transform(raw);
            } catch (error) {
                showError((error && error.message) || 'Invalid value');
                input.focus();
                return;
            }
        }
        dialog.close({ confirmed: true, value: accepted });
    }

    function onCancel() {
        dialog.close({ confirmed: false, value: null });
    }

    function onInput() {
        if (input.getAttribute('aria-invalid') === 'true') clearError();
    }

    form.addEventListener('submit', onSubmit);
    cancelButton.addEventListener('click', onCancel);
    input.addEventListener('input', onInput);
    dialog.open();

    const result = dialog.closed.then((answer) => (
        answer && answer.confirmed === true
            ? answer
            : { confirmed: false, value: null }
    ));
    result.dialog = dialog;
    return result;
}
