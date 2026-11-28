/**
 * Every modal/side panel the workspace opens: formatting rules, validation,
 * comments, filters, charts, pivots, sparklines, named ranges, scenarios, goal
 * seek, solver, data tables, print layout, versions, sharing and ranges.
 *
 * The panels are large enough to live in their own phase modules; this module
 * installs the shared in-app dialog primitives first, then the phase panels so
 * every panel can reach them through ``api``.
 *
 * The stable src/js/ui barrel exposes openModal/closeModal for static,
 * id-based modals and a toast, but no programmatic prompt/confirm/cell-picker
 * widget. The helpers below give panels the same in-app experience without
 * window.prompt/confirm: ARIA dialogs with a focus trap, Escape-to-cancel,
 * backdrop dismissal and focus restoration to the control that opened them.
 */

import { cellAddress, columnLabel, parseCellAddress } from './helpers.js';
import { installFormattingPanels } from './panels-formatting.js';
import { installViewPanels } from './panels-views.js';
import { installFeaturePanels } from './panels-features.js';
import { installDataPanels } from './panels-data.js';
import { installSharingPanels } from './panels-sharing.js';
import { inertDialogSiblings } from '../../../../ui/dialog-inert.js';

const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

let dialogTitleSeq = 0;
let promptFieldSeq = 0;

/** Keep Tab/Shift+Tab inside the dialog and let Escape route to its cancel hook. */
export function trapFocus(dialog) {
    const focusables = () => Array.from(dialog.querySelectorAll(FOCUSABLE)).filter((el) => (
        !el.disabled && el.getAttribute('aria-hidden') !== 'true'
    ));
    const onKeydown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (typeof dialog.__onCancel === 'function') dialog.__onCancel();
            return;
        }
        if (event.key !== 'Tab') return;
        const items = focusables();
        if (!items.length) {
            event.preventDefault();
            dialog.focus();
            return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        const inside = active && dialog.contains(active);
        if (event.shiftKey && (!inside || active === first)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (!inside || active === last)) {
            event.preventDefault();
            first.focus();
        }
    };
    dialog.addEventListener('keydown', onKeydown);
    return () => dialog.removeEventListener('keydown', onKeydown);
}

function createDialog(ctx, { title, label, className = '' }) {
    const opener = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'plexisum-dialog-backdrop';
    const dialog = document.createElement('div');
    dialog.className = `plexisum-dialog${className ? ` ${className}` : ''}`;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', label || title || 'Dialog');
    dialog.setAttribute('tabindex', '-1');

    const head = document.createElement('div');
    head.className = 'plexisum-dialog-head';
    const heading = document.createElement('strong');
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '2');
    heading.id = `plexisum-dialog-title-${++dialogTitleSeq}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    heading.textContent = title || '';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon-btn plexisum-dialog-close';
    close.setAttribute('aria-label', 'Close dialog');
    close.textContent = '×';
    head.append(heading, close);

    const body = document.createElement('div');
    body.className = 'plexisum-dialog-body';
    const actions = document.createElement('div');
    actions.className = 'plexisum-dialog-actions';
    dialog.append(head, body, actions);
    backdrop.appendChild(dialog);
    (ctx.root || document.body).appendChild(backdrop);

    const releaseTrap = trapFocus(dialog);
    // The opener is a sibling of the backdrop. Inerting the page before focus
    // enters the dialog drops the focused opener to <body> and strands keyboard
    // users in hidden content. Callers activate the shared setter once their
    // initial focus target is focused; closeDialog restores it exactly once.
    let restoreInert = () => {};
    let inertActivated = false;
    const activateInert = () => {
        if (inertActivated) return;
        inertActivated = true;
        restoreInert = inertDialogSiblings(backdrop);
    };
    let closed = false;
    const closeDialog = () => {
        if (closed) return;
        closed = true;
        releaseTrap();
        restoreInert();
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
    close.addEventListener('click', () => dialog.__onCancel?.());
    backdrop.addEventListener('mousedown', (event) => {
        if (event.target === backdrop) dialog.__onCancel?.();
    });

    return { backdrop, dialog, body, actions, closeDialog, activateInert, setCancel: (fn) => { dialog.__onCancel = fn; } };
}

function addActions(view, { confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false, onConfirm, onCancel }) {
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary btn-sm';
    cancel.textContent = cancelLabel;
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = danger ? 'btn btn-danger btn-sm' : 'btn btn-primary btn-sm';
    confirm.textContent = confirmLabel;
    cancel.addEventListener('click', onCancel);
    confirm.addEventListener('click', onConfirm);
    view.actions.append(cancel, confirm);
    return { cancel, confirm };
}

/** In-app replacement for window.prompt. Resolves to the input text or null. */
export function showPrompt(ctx, options = {}) {
    const {
        title = 'Enter a value', message = '', value = '', placeholder = '',
        inputType = 'text', confirmLabel = 'OK', cancelLabel = 'Cancel', validate = null,
    } = options;
    const fieldId = `plexisum-prompt-input-${++promptFieldSeq}`;
    const errorId = `${fieldId}-error`;
    return new Promise((resolve) => {
        const view = createDialog(ctx, { title, label: title, className: 'plexisum-dialog-prompt' });
        if (message) {
            const note = document.createElement('p');
            note.className = 'plexisum-dialog-message';
            note.textContent = message;
            view.body.appendChild(note);
        }
        const input = document.createElement('input');
        input.type = inputType;
        input.className = 'plexisum-dialog-input';
        input.value = value == null ? '' : String(value);
        if (placeholder) input.placeholder = placeholder;
        input.setAttribute('aria-label', title);
        input.id = fieldId;
        // WCAG 3.3.1 / 3.3.2: the inline reason must be part of the
        // control's accessible description, not just a nearby alert node.
        input.setAttribute('aria-describedby', errorId);
        view.body.appendChild(input);
        const error = document.createElement('p');
        error.className = 'plexisum-dialog-error';
        error.id = errorId;
        error.setAttribute('role', 'alert');
        error.setAttribute('aria-live', 'assertive');
        view.body.appendChild(error);

        let settled = false;
        // A rejected value stays flagged until the user edits it. Clearing
        // on input (without re-validating) avoids a fresh error on every
        // keystroke, matching the shared ui/prompt.js dialog.
        const clearPromptError = () => {
            error.textContent = '';
            input.removeAttribute('aria-invalid');
        };
        input.addEventListener('input', () => {
            if (input.getAttribute('aria-invalid') === 'true') clearPromptError();
        });
        const finish = (result) => {
            if (settled) return;
            settled = true;
            view.closeDialog();
            resolve(result);
        };
        const submit = () => {
            clearPromptError();
            const text = input.value;
            const problem = typeof validate === 'function' ? validate(text) : null;
            if (problem) {
                error.textContent = String(problem);
                input.setAttribute('aria-invalid', 'true');
                input.focus();
                return;
            }
            finish(text);
        };
        view.setCancel(() => finish(null));
        addActions(view, { confirmLabel, cancelLabel, onConfirm: submit, onCancel: () => finish(null) });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                submit();
            }
        });
        input.focus();
        input.select?.();
        view.activateInert();
    });
}

/** In-app replacement for window.confirm. Resolves to a boolean. */
export function showConfirm(ctx, options = {}) {
    const { title = 'Confirm', message = '', confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false } = options;
    return new Promise((resolve) => {
        const view = createDialog(ctx, { title, label: title, className: 'plexisum-dialog-confirm' });
        if (message) {
            const note = document.createElement('p');
            note.className = 'plexisum-dialog-message';
            note.textContent = message;
            view.body.appendChild(note);
        }
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            view.closeDialog();
            resolve(result);
        };
        view.setCancel(() => finish(false));
        const { cancel } = addActions(view, {
            confirmLabel, cancelLabel, danger,
            onConfirm: () => finish(true),
            onCancel: () => finish(false),
        });
        // Keep the safe action focused on open. A danger confirm button uses
        // .btn-danger (not .btn-primary), so querying for .btn-primary left
        // focus outside the dialog; Enter must never accept a destructive
        // dialog by accident.
        cancel.focus();
        view.activateInert();
    });
}

/**
 * On-grid cell picker: a bounded grid of clickable cells plus an address field.
 * Resolves to an A1 address string or null. Used instead of a raw prompt when
 * the user must point at a cell on the sheet.
 */
export function showCellPicker(ctx, options = {}) {
    const {
        title = 'Choose cell', message = '', value = 'A1',
        columns = 10, rows = 8, confirmLabel = 'Use cell', cancelLabel = 'Cancel',
    } = options;
    return new Promise((resolve) => {
        const view = createDialog(ctx, { title, label: title, className: 'plexisum-dialog-cellpicker' });
        if (message) {
            const note = document.createElement('p');
            note.className = 'plexisum-dialog-message';
            note.textContent = message;
            view.body.appendChild(note);
        }
        const field = document.createElement('input');
        field.type = 'text';
        field.className = 'plexisum-dialog-input plexisum-cellpicker-address';
        field.value = value || 'A1';
        field.setAttribute('aria-label', 'Cell address');
        view.body.appendChild(field);

        const grid = document.createElement('div');
        grid.className = 'plexisum-cellpicker-grid';
        grid.setAttribute('role', 'grid');
        const corner = document.createElement('span');
        corner.className = 'plexisum-cellpicker-corner';
        grid.appendChild(corner);
        for (let c = 0; c < columns; c += 1) {
            const label = document.createElement('span');
            label.className = 'plexisum-cellpicker-col';
            label.textContent = columnLabel(c);
            grid.appendChild(label);
        }
        for (let r = 0; r < rows; r += 1) {
            const label = document.createElement('span');
            label.className = 'plexisum-cellpicker-row';
            label.textContent = String(r + 1);
            grid.appendChild(label);
            for (let c = 0; c < columns; c += 1) {
                const cell = document.createElement('button');
                cell.type = 'button';
                cell.className = 'plexisum-cellpicker-cell';
                cell.textContent = cellAddress(r, c);
                cell.setAttribute('aria-label', `Cell ${cellAddress(r, c)}`);
                cell.setAttribute('role', 'gridcell');
                cell.setAttribute('aria-selected', 'false');
                cell.dataset.address = `${r}:${c}`;
                cell.addEventListener('click', () => {
                    field.value = cell.dataset.address ? cellAddress(Number(cell.dataset.address.split(':')[0]), Number(cell.dataset.address.split(':')[1])) : '';
                    grid.querySelectorAll('.plexisum-cellpicker-cell').forEach((btn) => {
                        const selected = btn === cell;
                        btn.classList.toggle('is-selected', selected);
                        btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
                        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
                    });
                });
                grid.appendChild(cell);
            }
        }
        view.body.appendChild(grid);
        const highlight = parseCellAddress(field.value);
        if (highlight) {
            const target = grid.querySelector(`[data-address="${highlight.row}:${highlight.column}"]`);
            if (target) target.click();
        }

        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            view.closeDialog();
            resolve(result);
        };
        const submit = () => {
            const address = parseCellAddress(field.value);
            if (!address) {
                field.focus();
                return;
            }
            finish(cellAddress(address.row, address.column));
        };
        view.setCancel(() => finish(null));
        addActions(view, { confirmLabel, cancelLabel, onConfirm: submit, onCancel: () => finish(null) });
        field.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                submit();
            }
        });
        field.focus();
        field.select?.();
        view.activateInert();
    });
}

export function installPanels(ctx) {
    const { api } = ctx;
    // Bind the workspace context so panels call api.showPrompt(options) and
    // friends rather than having to pass ctx on every call.
    Object.assign(api, {
        showPrompt: (options) => showPrompt(ctx, options),
        showConfirm: (options) => showConfirm(ctx, options),
        showCellPicker: (options) => showCellPicker(ctx, options),
        trapFocus,
    });
    installFormattingPanels(ctx);
    installViewPanels(ctx);
    installFeaturePanels(ctx);
    installDataPanels(ctx);
    installSharingPanels(ctx);
}
