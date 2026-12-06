/**
 * Form dialogs for PlexiScribe ribbon commands that previously used
 * ``window.prompt``. Built on the shared accessible dialog primitive
 * (``ui/dialog.js``) so every prompt is labelled, focus-trapped, Escape-
 * dismissible and restores focus to the ribbon button that opened it.
 *
 * Every helper resolves to ``null`` when the user cancels, or to a validated
 * value object/string when the user confirms.
 */
import { createDialog } from '../ui/dialog.js';
import { flagFieldError, clearFieldError } from '../app/form-field-errors.js';

let nextFieldId = 0;
let nextDialogId = 0;

/**
 * Open a small validated form dialog.
 *
 * @param {object} options
 * @param {string} options.title
 * @param {string} [options.description]
 * @param {Array<object>} [options.fields] Field descriptors.
 * @param {string} [options.confirmLabel]
 * @param {(values: object, fail: (msg: string) => false) => *} [options.validate]
 *   Return the value to resolve with, ``false`` to keep the dialog open, or a
 *   parsed object. ``fail(msg)`` shows an inline error and returns ``false``.
 * @returns {Promise<*>} Resolved value, or ``null`` on cancel/escape/backdrop.
 */
export function openFormDialog(options) {
    const {
        title,
        description = '',
        fields = [],
        confirmLabel = 'OK',
        validate = null,
    } = options || {};

    return new Promise((resolve) => {
        let settled = false;
        let dialog;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
            if (dialog && dialog.isOpen) dialog.close();
        };

        dialog = createDialog({
            title: title || '',
            description,
            className: 'plexiscribe-form-dialog',
            closeOnBackdrop: false,
            onClose: () => finish(null),
        });

        const form = document.createElement('form');
        form.className = 'plexiscribe-form-grid';
        form.noValidate = true;

        const inputs = {};
        fields.forEach((field) => {
            const row = document.createElement('div');
            row.className = 'plexiscribe-form-row';

            const id = 'plexiscribe-form-field-' + (++nextFieldId);
            const label = document.createElement('label');
            label.className = 'plexiscribe-form-label';
            label.htmlFor = id;
            label.textContent = field.label || field.name;

            let input;
            if (field.multiline) {
                input = document.createElement('textarea');
                input.rows = field.rows || 6;
            } else {
                input = document.createElement('input');
                input.type = field.type || 'text';
                if (field.min != null) input.min = String(field.min);
                if (field.max != null) input.max = String(field.max);
                if (field.step != null) input.step = String(field.step);
            }
            input.id = id;
            input.name = field.name;
            input.className = 'plexiscribe-form-input';
            input.value = field.value == null ? '' : String(field.value);
            if (field.placeholder) input.placeholder = field.placeholder;
            if (field.required) {
                input.required = true;
                input.setAttribute('aria-required', 'true');
            }
            if (field.help) {
                input.setAttribute('aria-describedby', id + '-help');
            }
            inputs[field.name] = input;
            row.appendChild(label);
            row.appendChild(input);
            if (field.help) {
                const help = document.createElement('div');
                help.id = id + '-help';
                help.className = 'plexiscribe-form-help';
                help.textContent = field.help;
                row.appendChild(help);
            }
            form.appendChild(row);
        });

        const errorEl = document.createElement('div');
        const errorId = 'plexiscribe-form-error-' + (++nextDialogId);
        errorEl.id = errorId;
        errorEl.className = 'plexiscribe-form-error';
        errorEl.setAttribute('role', 'alert');
        errorEl.setAttribute('aria-live', 'assertive');
        form.appendChild(errorEl);

        const actions = document.createElement('div');
        actions.className = 'plexiscribe-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'ribbon-btn';
        cancel.textContent = 'Cancel';
        cancel.addEventListener('click', () => finish(null));
        const confirm = document.createElement('button');
        confirm.type = 'submit';
        confirm.className = 'ribbon-btn';
        confirm.textContent = confirmLabel;
        actions.append(cancel, confirm);
        form.appendChild(actions);

        const fail = (message, fieldName) => {
            const text = message || 'Please check your input.';
            const input = fieldName && inputs[fieldName];
            // Route the visible inline error through the shared field-error
            // helper: flag the offending control with aria-invalid, link the
            // alert to it via aria-describedby, move focus there, and clear
            // the state on the first correction. Validators that do not name
            // a field keep the previous form-level message behaviour.
            if (!input || !flagFieldError(input.id, errorId, text)) {
                errorEl.textContent = text;
            }
            return false;
        };

        form.addEventListener('submit', (event) => {
            event.preventDefault();
            // A fresh validation pass must not leave a previous field flagged.
            Object.keys(inputs).forEach((name) => clearFieldError(inputs[name].id, errorId));
            errorEl.textContent = '';
            const values = {};
            Object.keys(inputs).forEach((name) => {
                values[name] = inputs[name].value;
            });
            const result = typeof validate === 'function' ? validate(values, fail) : values;
            if (result === false || result == null) return;
            finish(result === true ? values : result);
        });

        dialog.body.appendChild(form);
        dialog.open();
    });
}

/** Ask for plain text to paste (clipboard-read fallback). */
export function promptPasteText() {
    return openFormDialog({
        title: 'Paste text',
        description: 'Enter plain text to insert at the cursor. Line breaks are preserved.',
        fields: [{
            name: 'text',
            label: 'Text',
            multiline: true,
            rows: 8,
            required: true,
        }],
        confirmLabel: 'Insert',
        validate: (v, fail) => (v.text || '').trim() ? v.text : fail('Enter some text to insert.', 'text'),
    });
}

/** Ask for a comment body (replaces the old window.prompt). */
export function promptCommentText(context = '') {
    return openFormDialog({
        title: 'Add comment',
        description: context
            ? 'Commenting on selected text: “' + String(context).slice(0, 120) + '”'
            : 'Add a comment anchored to the current selection.',
        fields: [{
            name: 'body',
            label: 'Comment',
            multiline: true,
            rows: 5,
            required: true,
        }],
        confirmLabel: 'Add comment',
        validate: (v, fail) => {
            const body = String(v.body || '').trim().slice(0, 2000);
            return body ? body : fail('Enter a comment.', 'body');
        },
    });
}

/** Ask for a link URL and optional display text. */
export function promptLink(defaults = {}) {
    return openFormDialog({
        title: 'Insert link',
        fields: [
            { name: 'url', label: 'URL', value: defaults.url || '', placeholder: 'https://example.com' },
            { name: 'text', label: 'Display text (optional)', value: defaults.text || '' },
        ],
        confirmLabel: 'Insert link',
        validate: (v, fail) => {
            const url = String(v.url || '').trim();
            if (!url) return fail('Enter a URL.', 'url');
            if (!/^https?:\/\//i.test(url) && !/^\//i.test(url) && !/^mailto:/i.test(url)) {
                return fail('Only http, https, mailto, and relative paths are allowed.', 'url');
            }
            return { url, text: String(v.text || '') };
        },
    });
}

/** Ask for an image URL and caption. */
export function promptImage(defaults = {}) {
    return openFormDialog({
        title: 'Insert image',
        fields: [
            { name: 'url', label: 'Image URL', value: defaults.url || '', placeholder: 'https://example.com/photo.png' },
            { name: 'caption', label: 'Caption (optional)', value: defaults.caption || '' },
        ],
        confirmLabel: 'Insert image',
        validate: (v, fail) => {
            const url = String(v.url || '').trim();
            if (!url) return fail('Enter an image URL.', 'url');
            if (!/^https?:\/\//i.test(url) && !/^\//i.test(url) && !/^data:image\//i.test(url)) {
                return fail('Use an http(s), relative, or data:image URL.', 'url');
            }
            return { url, caption: String(v.caption || '') };
        },
    });
}

/** Ask for a table size. */
export function promptTable(defaults = {}) {
    return openFormDialog({
        title: 'Insert table',
        fields: [
            { name: 'cols', label: 'Columns (1–12)', type: 'number', value: defaults.cols || 3, min: 1, max: 12, required: true },
            { name: 'rows', label: 'Rows (1–20)', type: 'number', value: defaults.rows || 3, min: 1, max: 20, required: true },
        ],
        confirmLabel: 'Insert table',
        validate: (v, fail) => {
            const cols = parseInt(v.cols, 10);
            const rows = parseInt(v.rows, 10);
            if (!Number.isFinite(cols) || cols < 1 || cols > 12) return fail('Columns must be between 1 and 12.', 'cols');
            if (!Number.isFinite(rows) || rows < 1 || rows > 20) return fail('Rows must be between 1 and 20.', 'rows');
            return { cols, rows };
        },
    });
}

/** Ask for a column count (1–4). */
export function promptColumns() {
    return openFormDialog({
        title: 'Columns',
        description: 'Set how many columns the document body is laid out in.',
        fields: [{
            name: 'columns',
            label: 'Number of columns (1–4)',
            type: 'number',
            value: 1,
            min: 1,
            max: 4,
            required: true,
        }],
        confirmLabel: 'Apply',
        validate: (v, fail) => {
            let n = parseInt(v.columns, 10);
            if (!Number.isFinite(n)) n = 1;
            return Math.max(1, Math.min(4, n));
        },
    });
}

/** Ask for a page margin size in millimetres. */
export function promptMargins(current = 20) {
    return openFormDialog({
        title: 'Page margins',
        fields: [{
            name: 'margins',
            label: 'Margins (mm, 0–50)',
            type: 'number',
            value: current,
            min: 0,
            max: 50,
            step: 1,
            required: true,
        }],
        confirmLabel: 'Apply',
        validate: (v, fail) => {
            let n = parseFloat(v.margins);
            if (!Number.isFinite(n)) return fail('Enter a number of millimetres.', 'margins');
            n = Math.max(0, Math.min(50, n));
            return n;
        },
    });
}
