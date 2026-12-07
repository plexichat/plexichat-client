/**
 * PlexiStash in-app dialogs.
 *
 * Replaces the blocking ``window.prompt`` / ``window.confirm`` calls that used
 * to drive rename and delete. Renaming is an inline, keyboard-friendly editor;
 * delete is a non-destructive confirmation that clearly states the item moves
 * to trash and can be restored, never silently destroying bytes.
 */

import { attachFocusTrap, focusFirst } from './focus-trap.js';
import { inertDialogSiblings } from '../../../ui/dialog-inert.js';
import { flagFieldError, clearFieldError } from '../../../app/form-field-errors.js';

function icon(name) {
    const node = document.createElement('i');
    const safe = String(name || 'file').replace(/^ph-/, '');
    node.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'file'}`;
    node.setAttribute('aria-hidden', 'true');
    return node;
}

function button(label, iconName, variant = '') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${variant || 'btn-secondary'} btn-sm plexistash-dialog-btn`;
    btn.append(icon(iconName), document.createTextNode(` ${label}`));
    return btn;
}

/**
 * Build an inline rename editor. Enter (or the Save button) commits a trimmed,
 * non-empty name; Escape (or Cancel) aborts. The input is selected on creation
 * so the control is immediately usable from a keyboard.
 *
 * @param {{value?: string, label?: string, maxLength?: number,
 *   onCommit?: (name: string) => void|Promise<void>,
 *   onCancel?: () => void}} [options]
 * @returns {HTMLFormElement}
 */
export function createInlineRename({
    value = '',
    label = 'File name',
    maxLength = 255,
    onCommit,
    onCancel,
} = {}) {
    const form = document.createElement('form');
    form.className = 'plexistash-inline-rename';
    form.setAttribute('role', 'group');
    form.setAttribute('aria-label', label);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-input plexistash-inline-rename-input';
    input.id = 'plexistash-file-rename-input';
    input.value = String(value ?? '');
    input.maxLength = Math.max(1, Number(maxLength) || 255);
    input.setAttribute('aria-label', label);
    input.setAttribute('aria-invalid', 'false');
    input.autocomplete = 'off';

    const save = button('Save', 'check', 'btn-primary');
    save.type = 'submit';
    const cancel = button('Cancel', 'x');

    const hint = document.createElement('span');
    hint.id = 'plexistash-file-rename-error';
    hint.className = 'plexistash-inline-rename-hint';
    hint.setAttribute('role', 'status');
    hint.setAttribute('aria-live', 'polite');

    form.append(input, save, cancel, hint);

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = input.value.trim();
        if (!name) {
            // Route the visible reason through the shared field-error
            // helper: flag aria-invalid, link it via aria-describedby,
            // announce it as an assertive alert, focus the editor and
            // clear everything on the first correction. This was a
            // polite, unlinked hint that screen-reader users could miss.
            flagFieldError(input.id, hint.id, 'Enter a name before saving.');
            return;
        }
        clearFieldError(input.id, hint.id);
        input.setAttribute('aria-invalid', 'false');
        hint.textContent = '';
        void onCommit?.(name);
    });
    cancel.addEventListener('click', () => {
        clearFieldError(input.id, hint.id);
        input.setAttribute('aria-invalid', 'false');
        hint.textContent = '';
        onCancel?.();
    });
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onCancel?.();
        }
    });
    // Select the existing name so typing replaces it rather than appending.
    Promise.resolve().then(() => {
        if (!document.contains(form)) return;
        input.focus();
        input.select?.();
    });
    return form;
}

/**
 * Build (but do not attach) a non-destructive delete confirmation dialog.
 *
 * The default action is "Move to trash" — the server keeps the item restorable
 * via ``restoreStashItem``. The dialog is an ``alertdialog`` with a focus trap
 * and returns a handle whose ``close`` detaches the trap and removes the node.
 *
 * @param {{itemName?: string, count?: number, detail?: string,
 *   onConfirm?: () => void|Promise<void>, onCancel?: () => void,
 *   confirmLabel?: string}} [options]
 * @returns {{element: HTMLElement, close: () => void, confirm: () => void}}
 */
export function createDeleteDialog({
    itemName = '',
    count = 1,
    detail = '',
    onConfirm,
    onCancel,
    confirmLabel = '',
} = {}) {
    const total = Math.max(1, Number(count) || 1);
    const plural = total === 1 ? 'item' : `${total} items`;
    const label = confirmLabel || (total === 1 ? 'Move to trash' : `Move ${plural} to trash`);

    const overlay = document.createElement('div');
    overlay.className = 'plexistash-dialog-overlay';
    overlay.setAttribute('role', 'presentation');

    const dialog = document.createElement('div');
    dialog.className = 'plexistash-dialog plexistash-delete-dialog';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Delete confirmation');

    const head = document.createElement('div');
    head.className = 'plexistash-dialog-head';
    const headIcon = icon('trash');
    headIcon.classList.add('plexistash-dialog-head-icon');
    const heading = document.createElement('strong');
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '2');
    heading.textContent = `Move ${total === 1 ? 'this item' : plural} to trash?`;
    head.append(headIcon, heading);

    const body = document.createElement('div');
    body.className = 'plexistash-dialog-body';
    const message = document.createElement('p');
    message.textContent = itemName
        ? `“${itemName}” will be moved to trash. You (or an administrator) can restore it later from trash — its contents are kept.`
        : `The selected ${plural} will be moved to trash. You (or an administrator) can restore ${total === 1 ? 'it' : 'them'} later from trash — contents are kept.`;
    body.appendChild(message);
    if (detail) {
        const extra = document.createElement('p');
        extra.className = 'plexistash-dialog-detail';
        extra.textContent = detail;
        body.appendChild(extra);
    }

    const actions = document.createElement('div');
    actions.className = 'plexistash-dialog-actions';
    const cancel = button('Cancel', 'x');
    const confirm = button(label, 'trash', 'btn-danger');
    actions.append(cancel, confirm);

    dialog.append(head, body, actions);
    overlay.appendChild(dialog);

    let detachTrap = () => {};
    let restoreInert = () => {};
    let closed = false;
    let opener = null;

    function close() {
        if (closed) return;
        closed = true;
        detachTrap();
        restoreInert();
        overlay.remove();
        // Removing the focused dialog drops keyboard focus to <body>. Hand it
        // back to the control that opened the dialog, if it is still connected.
        const previous = opener;
        opener = null;
        if (previous && previous.isConnected !== false &&
            typeof previous.focus === 'function' &&
            (typeof document.contains !== 'function' || document.contains(previous))) {
            previous.focus();
        }
    }
    function cancelFlow() {
        close();
        onCancel?.();
    }
    function confirmFlow() {
        close();
        void onConfirm?.();
    }

    cancel.addEventListener('click', cancelFlow);
    confirm.addEventListener('click', confirmFlow);
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) cancelFlow();
    });
    detachTrap = attachFocusTrap(dialog, { onEscape: cancelFlow });

    return {
        element: overlay,
        close,
        confirm: confirmFlow,
        focus: () => {
            // Capture the opener before focus moves into the dialog so Escape,
            // Cancel, confirm and backdrop dismissal can restore it. A re-open
            // while the dialog holds focus keeps the original opener.
            const active = typeof document !== 'undefined' ? document.activeElement : null;
            if (!opener && active && active !== document.body &&
                active !== document.documentElement &&
                !overlay.contains(active) &&
                typeof active.focus === 'function') {
                opener = active;
            }
            focusFirst(dialog);
        },
        activateInert: () => { restoreInert = inertDialogSiblings(overlay); },
    };
}

/**
 * Open the delete confirmation in ``container`` (defaults to document.body)
 * and move focus into it. Returns the same handle as {@link createDeleteDialog}.
 * @param {object} options
 * @param {HTMLElement} [container]
 */
export function openDeleteDialog(options = {}, container = null) {
    const handle = createDeleteDialog(options);
    const host = container || (typeof document !== 'undefined' ? document.body : null);
    host?.appendChild(handle.element);
    handle.focus();
    handle.activateInert();
    return handle;
}
