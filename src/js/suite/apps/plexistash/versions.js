/**
 * PlexiStash version history helpers: side-by-side comparison and a guarded,
 * explicit restore confirmation.
 *
 * Restore never mutates bytes locally. The caller injects the restore API call
 * (which is permission-checked and server-authoritative) and this module only
 * collects an unambiguous confirmation first.
 */

import { attachFocusTrap, focusFirst, captureFocusReturn } from './focus-trap.js';
import { inertDialogSiblings } from '../../../ui/dialog-inert.js';
import { getDateTimeFormatter } from '../../../ui/format.js';

// Every version row formats its created_at cell with a bare
// Date.prototype.toLocaleString(), which allocates a fresh Intl.DateTimeFormat
// on each call -- one construction per cell, per render. The label is a pure
// function of the instant plus the runtime locale, so reuse ui/format.js's
// bounded formatter cache. Only the immutable formatter is shared: each row's
// own timestamp is still passed to .format(), so no cell can show another's value.
const VERSION_DATE_FORMAT_KIND = 'plexistash-version-date';
// ECMA-402 ToDateTimeOptions("date", "any"): a bare toLocaleString() fills in
// these seven fields as "numeric", keeping output byte-identical in every locale.
const VERSION_DATE_FORMAT_OPTIONS = Object.freeze({
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
});

const COMPARED_FIELDS = [
    ['Version', 'id'],
    ['Content type', 'content_type'],
    ['Size', 'size_bytes'],
    ['Created', 'created_at'],
    ['Author', 'author'],
    ['Checksum', 'checksum'],
];

function displayValue(key, value) {
    if (value === undefined || value === null || value === '') return '—';
    if (key === 'created_at' || key === 'createdAt') {
        const date = new Date(Number(value));
        return Number.isNaN(date.getTime())
            ? String(value)
            : getDateTimeFormatter(VERSION_DATE_FORMAT_KIND, VERSION_DATE_FORMAT_OPTIONS).format(date);
    }
    if (key === 'size_bytes' || key === 'size') {
        const n = Number(value);
        if (!Number.isFinite(n)) return String(value);
        return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
    }
    return String(value);
}

/**
 * Build a field-by-field comparison of two version records.
 * @param {object} before
 * @param {object} after
 * @returns {Array<{field:string,key:string,before:string,after:string,changed:boolean}>}
 */
import { createQuickRestoreButton } from './quick-restore.js';

export function buildVersionComparison(before = {}, after = {}) {
    return COMPARED_FIELDS.map(([field, key]) => {
        const left = displayValue(key, before[key] ?? before[key.replace('_bytes', '')]);
        const right = displayValue(key, after[key] ?? after[key.replace('_bytes', '')]);
        return { field, key, before: left, after: right, changed: left !== right };
    });
}

/**
 * A comparison value that reads as a plain quantity -- the formatted Size
 * values ("512 B", "1.5 KB"), numeric ids or counts -- gets `.is-numeric` on
 * its cell so CSS can right-align it with tabular figures. Text fields
 * (author, checksum, content type, formatted dates) keep the table's
 * committed left alignment.
 */
const NUMERIC_DISPLAY = /^[-+]?[\d,]+(?:\.\d+)?(?:\s*(?:B|KB|MB|GB|TB))?$/;

function isNumericDisplay(value) {
    return NUMERIC_DISPLAY.test(String(value == null ? '' : value).trim());
}

/**
 * Render a side-by-side comparison table for two versions.
 * @param {{before?: object, after?: object, beforeLabel?: string, afterLabel?: string}} options
 * @returns {HTMLElement}
 */
export function renderVersionCompare({
    before = {},
    after = {},
    beforeLabel = 'Older version',
    afterLabel = 'Newer version',
} = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'plexistash-version-compare';
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Version comparison');

    const table = document.createElement('table');
    table.className = 'plexistash-version-compare-table';
    table.setAttribute('aria-label', 'Version comparison');
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const text of ['Field', beforeLabel, afterLabel]) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = text;
        headRow.appendChild(th);
    }
    head.appendChild(headRow);
    table.appendChild(head);

    const body = document.createElement('tbody');
    for (const row of buildVersionComparison(before, after)) {
        const tr = document.createElement('tr');
        if (row.changed) tr.className = 'is-changed';
        const label = document.createElement('th');
        label.scope = 'row';
        label.textContent = row.field;
        const left = document.createElement('td');
        left.textContent = row.before;
        if (isNumericDisplay(row.before)) left.classList.add('is-numeric');
        const right = document.createElement('td');
        right.textContent = row.after;
        if (isNumericDisplay(row.after)) right.classList.add('is-numeric');
        tr.append(label, left, right);
        body.appendChild(tr);
    }
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
}

/**
 * Build an accessible restore confirmation dialog. The action is deliberately
 * explicit: the dialog names the target version and requires confirmation.
 *
 * @param {{version?: object, itemName?: string, onConfirm?: Function, onCancel?: Function}} options
 * @returns {{element: HTMLElement, close: Function, focus: Function}}
 */
export function createRestoreDialog({
    version = {},
    itemName = '',
    onConfirm,
    onCancel,
} = {}) {
    const overlay = document.createElement('div');
    overlay.className = 'plexistash-dialog-overlay plexistash-restore-overlay';
    overlay.setAttribute('role', 'presentation');

    const dialog = document.createElement('div');
    dialog.className = 'plexistash-dialog plexistash-restore-dialog';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Restore version confirmation');

    const heading = document.createElement('strong');
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '2');
    heading.textContent = 'Restore this version?';
    const message = document.createElement('p');
    const stamp = displayValue('created_at', version.created_at);
    message.textContent = `“${itemName || 'This item'}” will be restored to the version from ${stamp}. `
        + 'The current contents stay in version history, so this can be undone.';

    const actions = document.createElement('div');
    actions.className = 'plexistash-dialog-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary btn-sm';
    cancel.textContent = 'Cancel';
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'btn btn-primary btn-sm plexistash-restore-confirm';
    confirm.textContent = 'Restore version';

    dialog.append(heading, message, actions);
    actions.append(cancel, confirm);
    overlay.appendChild(dialog);

    let detach = () => {};
    let restoreInert = () => {};
    let restoreFocus = () => {};
    let focusCaptured = false;
    let closed = false;
    function close() {
        if (closed) return;
        closed = true;
        detach();
        restoreInert();
        overlay.remove();
        // Removing the focused overlay drops keyboard focus to <body>. Hand it
        // back to the opener captured on open; the shared helper skips a stale
        // opener and falls back to a still-visible control. Idempotent on every
        // dismissal path (Escape, Cancel, confirm and backdrop).
        restoreFocus();
    }
    cancel.addEventListener('click', () => { close(); onCancel?.(); });
    confirm.addEventListener('click', () => { close(); void onConfirm?.(version); });
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) { close(); onCancel?.(); }
    });
    detach = attachFocusTrap(dialog, { onEscape: () => { close(); onCancel?.(); } });
    return {
        element: overlay,
        close,
        focus: () => {
            // Capture the opener BEFORE focus moves into the dialog. The shared
            // helper validates it on close (connected, visible, not disabled or
            // inert) and falls back to a still-visible control when it is stale,
            // so no dismissal path strands keyboard focus on <body>.
            if (!focusCaptured) {
                restoreFocus = captureFocusReturn();
                focusCaptured = true;
            }
            focusFirst(dialog);
            if (overlay.parentElement) {
                restoreInert();
                restoreInert = inertDialogSiblings(overlay);
            }
        },
    };
}

/**
 * Render the version list with compare selection and a one-click Restore action
 * that asks for confirmation before calling `onRestore`.
 *
 * @param {{versions?: Array, currentVersionId?: string|number,
 *   onRestore?: Function, onCompare?: Function}} options
 * @returns {HTMLElement}
 */
export function createVersionHistory({
    versions = [],
    currentVersionId = null,
    onRestore,
    onQuickRestore,
    onCompare,
} = {}) {
    const root = document.createElement('div');
    root.className = 'plexistash-version-history';
    const list = versions.slice().sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0));

    for (const version of list) {
        const entry = document.createElement('div');
        entry.className = 'plexistash-version-entry';
        entry.dataset.versionId = String(version.id);

        const select = document.createElement('input');
        select.type = 'checkbox';
        select.className = 'plexistash-version-select';
        select.setAttribute('aria-label', `Select version ${version.id} for comparison`);

        const meta = document.createElement('span');
        meta.className = 'plexistash-version-meta';
        meta.textContent = `${displayValue('content_type', version.content_type)} · ${displayValue('size_bytes', version.size_bytes)} · ${displayValue('created_at', version.created_at)}`;

        if (String(version.id) === String(currentVersionId)) {
            const current = document.createElement('span');
            current.className = 'plexistash-version-current';
            current.textContent = 'Current';
            meta.appendChild(current);
        }

        const restore = document.createElement('button');
        restore.type = 'button';
        restore.className = 'btn btn-secondary btn-sm plexistash-version-restore';
        restore.textContent = 'Restore';
        restore.setAttribute('aria-label', `Restore version ${version.id}`);
        restore.disabled = String(version.id) === String(currentVersionId);
        restore.addEventListener('click', () => {
            const handle = createRestoreDialog({
                version,
                onConfirm: (v) => onRestore?.(v),
            });
            document.body.appendChild(handle.element);
            handle.focus();
        });

        const quick = createQuickRestoreButton({
            version,
            disabled: String(version.id) === String(currentVersionId),
            onRestore: onQuickRestore || onRestore,
        });
        entry.append(select, meta, quick, restore);
        root.appendChild(entry);
    }

    const compare = document.createElement('button');
    compare.type = 'button';
    compare.className = 'btn btn-secondary btn-sm plexistash-version-compare-btn';
    compare.textContent = 'Compare selected versions';
    compare.addEventListener('click', () => {
        const picked = Array.from(root.querySelectorAll('.plexistash-version-select:checked'))
            .map((box) => box.closest('.plexistash-version-entry')?.dataset.versionId);
        const found = picked
            .map((id) => list.find((v) => String(v.id) === String(id)))
            .filter(Boolean);
        if (found.length === 2) {
            onCompare?.(found[0], found[1]);
        }
    });
    root.appendChild(compare);
    return root;
}
