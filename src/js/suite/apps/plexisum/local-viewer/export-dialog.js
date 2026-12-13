/**
 * PlexiSum export dialog: choose a format (CSV / XLSX / native .plexisum) and
 * a scope (active sheet or the whole workbook), then download the result.
 *
 * DOM-only so it can be driven by happy-dom in CI; the actual transport lives
 * in the caller's ``onExport`` callback.
 */

import { safeDownloadFilename } from '../../../shared/download-filename.js';
import { inertDialogSiblings } from '../../../../ui/dialog-inert.js';

export const EXPORT_FORMATS = [
    { value: 'csv', label: 'CSV (.csv)', hint: 'Plain text, one sheet per file.' },
    { value: 'xlsx', label: 'Excel workbook (.xlsx)', hint: 'Keeps cell types and formulas.' },
    { value: 'plexisum', label: 'PlexiSum file (.plexisum)', hint: 'Full workbook, editable offline.' },
];

export const EXPORT_SCOPES = [
    { value: 'sheet', label: 'Active sheet only' },
    { value: 'workbook', label: 'All sheets (whole workbook)' },
];

/** Merge receiver used by tests and happy-dom, which may lack Blob/URL. */
export function downloadBlob(blob, filename, doc = globalThis.document) {
    const url = URL.createObjectURL(blob);
    const anchor = doc.createElement('a');
    anchor.href = url;
    // `filename` may originate from an API response or a workbook title. Bound
    // it here so every blob download through this helper gets a safe basename.
    anchor.download = safeDownloadFilename(filename, 'workbook');
    doc.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
}

function radioGroup(doc, { name, legend, options, selected, onchange }) {
    const fieldset = doc.createElement('fieldset');
    fieldset.className = 'plexisum-export-group';
    const caption = doc.createElement('legend');
    caption.textContent = legend;
    fieldset.appendChild(caption);
    for (const option of options) {
        const label = doc.createElement('label');
        label.className = 'plexisum-export-option';
        const input = doc.createElement('input');
        input.type = 'radio';
        input.name = name;
        input.value = option.value;
        input.checked = option.value === selected;
        if (onchange) input.addEventListener('change', () => onchange(option.value));
        label.appendChild(input);
        const text = doc.createElement('span');
        text.className = 'plexisum-export-option-label';
        text.textContent = option.label;
        label.appendChild(text);
        if (option.hint) {
            const hint = doc.createElement('small');
            hint.textContent = option.hint;
            label.appendChild(hint);
        }
        fieldset.appendChild(label);
    }
    return fieldset;
}

/**
 * Build the export dialog. The caller appends it to the document and removes
 * it from the ``onDone`` callback (or via the returned ``close()``).
 *
 * @param {Object} options
 * @param {Array} [options.sheets] - [{id, name}] used for the scope summary
 * @param {string} [options.activeSheetName]
 * @param {string} [options.title] - workbook title, used for the default name
 * @param {string} [options.format] - preselected format
 * @param {Function} [options.onExport] - receives {format, scope, filename}
 * @param {Function} [options.onCancel]
 * @param {Function} [options.onDone] - always called after confirm/cancel
 * @param {Document} [options.doc] - document to build into (defaults to globalThis.document)
 * @returns {HTMLElement} a focusable ``role=dialog`` panel
 */
export function renderExportDialog({
    sheets = [],
    activeSheetName = 'active sheet',
    title = 'workbook',
    format = 'csv',
    onExport,
    onCancel,
    onDone,
    doc = globalThis.document,
} = {}) {
    const overlay = doc.createElement('div');
    overlay.className = 'plexisum-export-overlay';
    const panel = doc.createElement('div');
    panel.className = 'plexisum-export-dialog';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'plexisum-export-heading');
    panel.tabIndex = -1;

    const heading = doc.createElement('h2');
    heading.id = 'plexisum-export-heading';
    heading.textContent = 'Export workbook';
    const subtitle = doc.createElement('p');
    subtitle.className = 'plexisum-export-subtitle';
    subtitle.textContent = `${title} · ${sheets.length || 1} sheet${sheets.length === 1 ? '' : 's'}`;
    panel.append(heading, subtitle);

    let selectedFormat = EXPORT_FORMATS.some((f) => f.value === format) ? format : 'csv';
    let selectedScope = 'sheet';

    function updateFilename() {
        const extension = selectedFormat === 'plexisum' ? 'plexisum' : selectedFormat;
        filenameInput.value = `${String(title || 'workbook').replace(/[^\w.\- ]+/g, '_').trim() || 'workbook'}.${extension}`;
        const scopeNote = selectedScope === 'sheet'
            ? `Exports ${activeSheetName}.`
            : `Exports ${sheets.length || 1} sheets.`;
        summary.textContent = `${EXPORT_FORMATS.find((f) => f.value === selectedFormat)?.label || selectedFormat} · ${scopeNote}`;
        workbookRadio.disabled = selectedFormat === 'plexisum';
        workbookOption.disabled = workbookRadio.disabled;
        // Stamp the scope label beside the radio it disables (the CSS
        // keys the dimmed/not-allowed cue on this class, not a :has() scan).
        const workbookLabel = workbookRadio.closest?.('label') || workbookRadio.parentElement;
        workbookLabel?.classList?.toggle?.('plexisum-export-option-disabled', workbookRadio.disabled === true);
    }

    panel.appendChild(radioGroup(doc, {
        name: 'plexisum-export-format',
        legend: 'Format',
        options: EXPORT_FORMATS,
        selected: selectedFormat,
        onchange: (value) => { selectedFormat = value; updateFilename(); },
    }));

    const sheetOption = { value: 'sheet', label: `${EXPORT_SCOPES[0].label} — ${activeSheetName}` };
    const workbookOption = { value: 'workbook', label: EXPORT_SCOPES[1].label };
    panel.appendChild(radioGroup(doc, {
        name: 'plexisum-export-scope',
        legend: 'Scope',
        options: [sheetOption, workbookOption],
        selected: selectedScope,
        onchange: (value) => { selectedScope = value; updateFilename(); },
    }));
    // CSV concatenates per-sheet API responses; XLSX exports the whole
    // workbook in one call. The native .plexisum file is always workbook-wide,
    // so the scope choice is disabled there.
    const workbookRadio = panel.querySelector('input[name="plexisum-export-scope"][value="workbook"]');

    const filenameLabel = doc.createElement('label');
    filenameLabel.className = 'plexisum-export-filename';
    filenameLabel.textContent = 'File name';
    const filenameInput = doc.createElement('input');
    filenameInput.type = 'text';
    filenameInput.setAttribute('aria-label', 'Export file name');
    filenameLabel.appendChild(filenameInput);
    panel.appendChild(filenameLabel);

    const summary = doc.createElement('p');
    summary.className = 'plexisum-export-summary';
    summary.setAttribute('role', 'status');
    summary.setAttribute('aria-live', 'polite');
    panel.appendChild(summary);

    const footer = doc.createElement('div');
    footer.className = 'plexisum-export-footer';
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = 'Cancel';
    const confirm = doc.createElement('button');
    confirm.type = 'button';
    confirm.className = 'btn btn-primary';
    confirm.textContent = 'Export';
    confirm.dataset.autofocus = 'true';
    footer.append(cancel, confirm);
    panel.appendChild(footer);
    overlay.appendChild(panel);

    let settled = false;
    let restoreInert = () => {};
    // Remember the control that opened the dialog so dismissing it does not
    // drop keyboard focus to <body>. The caller appends `overlay` after this
    // factory returns, so capture the opener here, before deferred autofocus.
    const opener = doc.activeElement || null;
    function finish(exporting) {
        if (settled) return;
        settled = true;
        // Release the background inert state on every close path (Cancel,
        // Export, Escape) before focus returns to the opener. The shared
        // setter's restore is idempotent; the reset guard keeps repeated
        // finish() calls a no-op as well.
        restoreInert();
        restoreInert = () => {};
        overlay.remove();
        if (opener && typeof opener.focus === 'function' && opener.isConnected !== false) {
            opener.focus();
        }
        if (exporting) {
            onExport?.({
                format: selectedFormat,
                scope: selectedScope,
                filename: filenameInput.value.trim(),
            });
        } else {
            onCancel?.();
        }
        onDone?.();
    }
    cancel.addEventListener('click', () => finish(false));
    confirm.addEventListener('click', () => finish(true));
    overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            finish(false);
        }
    });
    updateFilename();
    // Callers append `overlay` synchronously after this factory returns, so
    // this microtask runs once the dialog is attached. Move focus into the
    // dialog before inerting its siblings: inerting first would strand the
    // still-focused opener inside inert + aria-hidden content.
    Promise.resolve().then(() => {
        if (settled) return;
        panel.querySelector('[data-autofocus]')?.focus?.();
        restoreInert = inertDialogSiblings(overlay);
    });
    return overlay;
}
