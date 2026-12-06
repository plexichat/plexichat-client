
import {
    createSumSnapshot,
    deleteSumWorkbook,
    downloadSumWorkbookFile,
    applySumOperation,
    exportSumCsv,
    exportSumXlsx,
    getSumViewport,
    getSumWorkbook,
    importSumCsv,
    importSumXlsx,
    listSumSnapshots,
    uploadSumWorkbookFile,
} from '../../../../api/sum.js';
import { buildCellDiff, createAuditTrail, renderConflictResolver } from '../workspace-conflict.js';
import { downloadBlob, renderExportDialog } from '../local-viewer/export-dialog.js';
import { safeDownloadFilename } from '../../../shared/download-filename.js';

// ── Import mapping wizard ────────────────────────────────────────────────────
//
// CSV/XLSX imports used to push raw text straight at the server with no chance
// to inspect how each column would be interpreted. A single "00123" part code
// silently became 123, a "yes/no" flag became text, and a bad number poisoned a
// whole computed column. The wizard below detects a type per column, previews
// the normalized rows, lists every correction it would make, and lets the user
// override any column before the (re-serialized) rows are imported.

export const IMPORT_COLUMN_TYPES = ['text', 'number', 'date', 'boolean', 'formula'];

// Strict numeric text (the same shape the filter/value helpers accept). Number()
// alone would happily read "0x10" or "  " as a number, which is not what an
// import should do.
const IMPORT_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const IMPORT_DATE_PATTERNS = [
    /^\d{4}-\d{1,2}-\d{1,2}(?:[T ].*)?$/,
    /^\d{1,2}\/\d{1,2}\/\d{2,4}$/,
    /^\d{1,2}-\d{1,2}-\d{2,4}$/,
];
const IMPORT_BOOLEAN = new Set(['true', 'false', 'yes', 'no', 'y', 'n', 't', 'f']);

/**
 * Parse delimiter-separated text into a rectangular-ish array of raw strings.
 * Handles RFC-4180 quoting: doubled quotes, commas/newlines inside quotes,
 * CRLF and a leading UTF-8 BOM. All cells stay strings; typing happens next.
 * @param {string} text
 * @param {string} [delimiter]
 * @returns {Array<Array<string>>}
 */
export function parseDelimited(text, delimiter = ',') {
    const input = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    const d = delimiter && String(delimiter).length ? String(delimiter)[0] : ',';
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < input.length; i += 1) {
        const ch = input[i];
        if (quoted) {
            if (ch === '"') {
                if (input[i + 1] === '"') {
                    field += '"';
                    i += 1;
                } else {
                    quoted = false;
                }
            } else {
                field += ch;
            }
        } else if (ch === '"') {
            quoted = true;
        } else if (ch === d) {
            row.push(field);
            field = '';
        } else if (ch === '\n') {
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else if (ch === '\r') {
            if (input[i + 1] !== '\n') {
                row.push(field);
                rows.push(row);
                row = [];
                field = '';
            }
        } else {
            field += ch;
        }
    }
    if (field.length || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

/**
 * Infer the dominant type of one column from its sample values.
 * @param {Array} values
 * @returns {{type: string, confidence: number, counts: Object}}
 */
export function detectColumnType(values) {
    const samples = (Array.isArray(values) ? values : [])
        .map((value) => String(value == null ? '' : value).trim())
        .filter((value) => value !== '');
    const counts = { text: 0, number: 0, date: 0, boolean: 0, formula: 0 };
    for (const value of samples) {
        if (value.startsWith('=')) counts.formula += 1;
        else if (IMPORT_NUMBER.test(value.replace(/,/g, ''))) counts.number += 1;
        else if (IMPORT_BOOLEAN.has(value.toLowerCase())) counts.boolean += 1;
        else if (IMPORT_DATE_PATTERNS.some((re) => re.test(value)) && !Number.isNaN(Date.parse(value))) counts.date += 1;
        else counts.text += 1;
    }
    if (!samples.length) return { type: 'text', confidence: 0, counts };
    let type = 'text';
    let best = counts.text;
    for (const candidate of IMPORT_COLUMN_TYPES) {
        if (candidate !== 'text' && counts[candidate] > best) {
            type = candidate;
            best = counts[candidate];
        }
    }
    return { type, confidence: best / samples.length, counts };
}

/** Build one profile (name, sample, detected type) per column. */
export function buildColumnProfiles(rows, { headerRow = true, sample = 300 } = {}) {
    const grid = Array.isArray(rows) ? rows : [];
    let width = 0;
    for (const row of grid) width = Math.max(width, Array.isArray(row) ? row.length : 0);
    const dataRows = (headerRow ? grid.slice(1) : grid).slice(0, sample);
    const profiles = [];
    for (let column = 0; column < width; column += 1) {
        const values = dataRows.map((row) => (row && row[column] != null ? row[column] : ''));
        const detection = detectColumnType(values);
        profiles.push({
            index: column,
            header: headerRow && grid.length
                ? String(grid[0] && grid[0][column] != null ? grid[0][column] : `Column ${column + 1}`)
                : `Column ${column + 1}`,
            sample: values.slice(0, 5).map((value) => String(value)),
            type: detection.type,
            confidence: detection.confidence,
            counts: detection.counts,
        });
    }
    return profiles;
}

/** Merge user overrides with detected defaults into a full mapping. */
export function normalizeMapping(rows, mapping, headerRow = true) {
    return buildColumnProfiles(rows, { headerRow }).map((profile) => {
        const override = Array.isArray(mapping) ? mapping[profile.index] : null;
        const type = override && IMPORT_COLUMN_TYPES.includes(override.type)
            ? override.type
            : profile.type;
        return {
            index: profile.index,
            name: override && override.name != null ? String(override.name) : profile.header,
            type,
            enabled: !override || override.enabled !== false,
        };
    });
}

/**
 * Coerce one raw value to a target type.
 * @returns {{value: *, corrected: boolean, severity: ?string, reason: ?string}}
 */
function coerceImportValue(value, type) {
    const raw = String(value == null ? '' : value).trim();
    if (raw === '') return { value: null, corrected: false, severity: null, reason: null };
    if (type === 'number') {
        const cleaned = raw.replace(/,/g, '');
        if (!IMPORT_NUMBER.test(cleaned)) {
            return { value: null, corrected: true, severity: 'error', reason: `“${raw}” is not a number — it will be left blank` };
        }
        const num = Number(cleaned);
        if (!Number.isFinite(num)) {
            return { value: null, corrected: true, severity: 'error', reason: `“${raw}” is not a finite number` };
        }
        return { value: num, corrected: false, severity: null, reason: null };
    }
    if (type === 'boolean') {
        const word = raw.toLowerCase();
        if (['true', 'yes', 'y', 't', '1'].includes(word)) return { value: true, corrected: false, severity: null, reason: null };
        if (['false', 'no', 'n', 'f', '0'].includes(word)) return { value: false, corrected: false, severity: null, reason: null };
        return { value: null, corrected: true, severity: 'error', reason: `“${raw}” is not a boolean — it will be left blank` };
    }
    if (type === 'date') {
        if (!IMPORT_DATE_PATTERNS.some((re) => re.test(raw)) || Number.isNaN(Date.parse(raw))) {
            return { value: null, corrected: true, severity: 'error', reason: `“${raw}” is not a date — it will be left blank` };
        }
        return { value: raw, corrected: false, severity: null, reason: null };
    }
    if (type === 'formula') {
        if (raw.startsWith('=')) return { value: raw, corrected: false, severity: null, reason: null };
        return { value: `=${raw}`, corrected: true, severity: 'info', reason: 'Added the missing “=” prefix' };
    }
    return { value: raw, corrected: false, severity: null, reason: null };
}

/** Every correction the mapping would make, with a suggested correction value. */
export function validateMapping(rows, mapping, { headerRow = true } = {}) {
    const columns = normalizeMapping(rows, mapping, headerRow);
    const grid = Array.isArray(rows) ? rows : [];
    const errors = [];
    for (let row = headerRow ? 1 : 0; row < grid.length; row += 1) {
        for (const column of columns) {
            if (!column.enabled) continue;
            const raw = grid[row] && grid[row][column.index] != null ? grid[row][column.index] : '';
            const result = coerceImportValue(raw, column.type);
            if (result.corrected) {
                errors.push({
                    row,
                    column: column.index,
                    value: String(raw),
                    type: column.type,
                    message: result.reason,
                    severity: result.severity,
                    correction: result.value,
                });
            }
        }
    }
    return errors;
}

/**
 * Apply a mapping to the raw rows, producing import-ready text rows and a
 * correction log. Invalid cells become blank; formula cells gain a missing
 * “=”. The caller re-serializes ``rows`` and hands them to the CSV endpoint,
 * so the server stays authoritative.
 */
export function applyMapping(rows, mapping, { headerRow = true, errors = null } = {}) {
    const columns = normalizeMapping(rows, mapping, headerRow);
    const grid = Array.isArray(rows) ? rows : [];
    const issues = Array.isArray(errors) ? errors : validateMapping(rows, mapping, { headerRow });
    const corrections = issues.map((issue) => ({
        row: issue.row,
        column: issue.column,
        from: issue.value,
        to: issue.correction,
        message: issue.message,
        severity: issue.severity,
    }));
    const blanks = new Map(
        issues.filter((issue) => issue.severity === 'error')
            .map((issue) => [`${issue.row}:${issue.column}`, issue.correction]),
    );
    const outRows = [];
    if (headerRow && grid.length) {
        outRows.push(columns.map((column) => (column.enabled ? (column.name || `Column ${column.index + 1}`) : '')));
    }
    for (let row = headerRow ? 1 : 0; row < grid.length; row += 1) {
        const out = [];
        for (const column of columns) {
            if (!column.enabled) {
                out.push('');
                continue;
            }
            const raw = grid[row] && grid[row][column.index] != null ? grid[row][column.index] : '';
            const blank = blanks.get(`${row}:${column.index}`);
            if (blank !== undefined) {
                out.push(blank == null ? '' : blank);
                continue;
            }
            const value = coerceImportValue(raw, column.type).value;
            out.push(value == null ? '' : value);
        }
        outRows.push(out);
    }
    return {
        rows: outRows,
        headers: columns.map((column) => column.name),
        mapping: columns,
        corrections,
    };
}

/** Serialize normalized rows back to delimiter-separated text. */
export function serializeDelimited(rows, delimiter = ',') {
    const d = delimiter && String(delimiter).length ? String(delimiter)[0] : ',';
    return (Array.isArray(rows) ? rows : []).map((row) => (Array.isArray(row) ? row : [])
        .map((value) => {
            const text = value == null ? '' : String(value);
            return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(d)).join('\r\n');
}

/**
 * Build the interactive mapping wizard. Pure helpers drive every computation;
 * this function only owns DOM wiring so it is happy-dom testable.
 *
 * @param {Object} options
 * @param {Array<Array<string>>} options.rows - raw parsed rows
 * @param {boolean} [options.headerRow] - whether row 0 is a header
 * @param {Array} [options.mapping] - initial column overrides
 * @param {Function} [options.onApply] - receives the applyMapping() result
 * @param {Function} [options.onCancel]
 * @returns {HTMLElement} overlay element (append it to the DOM to show it)
 */
export function renderImportWizard({ rows = [], headerRow = true, mapping = null, onApply, onCancel } = {}) {
    let currentHeader = headerRow !== false;
    let currentMapping = normalizeMapping(rows, mapping, currentHeader);

    const overlay = document.createElement('div');
    overlay.className = 'plexisum-import-wizard';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Map imported columns');

    const dialog = document.createElement('div');
    dialog.className = 'piw-dialog';
    overlay.appendChild(dialog);

    const heading = document.createElement('div');
    heading.className = 'piw-heading';
    const title = document.createElement('h2');
    // Link the dialog's name to its visible heading rather than relying only
    // on a detached aria-label. Give the heading a stable id (generating one
    // when absent) and keep the aria-label as a safe fallback, mirroring the
    // shared openModal() naming helper in ui/modal.js.
    title.id = 'piw-import-title';
    overlay.setAttribute('aria-labelledby', title.id);
    title.textContent = 'Map imported columns';
    const subtitle = document.createElement('p');
    subtitle.className = 'piw-subtitle';
    subtitle.textContent = 'Review how each column is read before importing.';
    heading.append(title, subtitle);
    dialog.appendChild(heading);

    const controls = document.createElement('label');
    controls.className = 'piw-header-toggle';
    const headerCheck = document.createElement('input');
    headerCheck.type = 'checkbox';
    headerCheck.checked = currentHeader;
    headerCheck.className = 'piw-header-checkbox';
    headerCheck.addEventListener('change', () => {
        currentHeader = headerCheck.checked;
        currentMapping = normalizeMapping(rows, currentMapping, currentHeader);
        refresh();
    });
    controls.append(headerCheck, document.createTextNode(' First row is a header'));
    dialog.appendChild(controls);

    const columnsEl = document.createElement('div');
    columnsEl.className = 'piw-columns';
    dialog.appendChild(columnsEl);

    const previewWrap = document.createElement('div');
    previewWrap.className = 'piw-preview';
    dialog.appendChild(previewWrap);

    const errorsEl = document.createElement('div');
    errorsEl.className = 'piw-errors';
    errorsEl.setAttribute('aria-live', 'polite');
    dialog.appendChild(errorsEl);

    const footer = document.createElement('div');
    footer.className = 'piw-footer';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary btn-sm piw-cancel';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => {
        overlay.remove();
        onCancel?.();
    });
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'btn btn-primary btn-sm piw-apply';
    apply.textContent = 'Import with this mapping';
    apply.addEventListener('click', () => {
        const result = applyMapping(rows, currentMapping, { headerRow: currentHeader });
        overlay.remove();
        onApply?.(result);
    });
    footer.append(cancel, apply);
    dialog.appendChild(footer);

    function refresh() {
        // Column pickers
        columnsEl.innerHTML = '';
        const profiles = buildColumnProfiles(rows, { headerRow: currentHeader });
        for (const column of currentMapping) {
            const card = document.createElement('div');
            card.className = 'piw-column-card';
            const name = document.createElement('label');
            name.className = 'piw-column-name';
            name.textContent = column.name;
            const nameInput = document.createElement('input');
            nameInput.type = 'text';
            nameInput.className = 'piw-column-name-input';
            nameInput.value = column.name;
            nameInput.setAttribute('aria-label', `Name for column ${column.index + 1}`);
            nameInput.addEventListener('input', () => {
                column.name = nameInput.value;
                name.textContent = nameInput.value || `Column ${column.index + 1}`;
            });
            const select = document.createElement('select');
            select.className = 'piw-column-type';
            select.setAttribute('aria-label', `Type for column ${column.index + 1}`);
            for (const type of IMPORT_COLUMN_TYPES) {
                const option = document.createElement('option');
                option.value = type;
                option.textContent = type;
                if (type === column.type) option.selected = true;
                select.appendChild(option);
            }
            select.addEventListener('change', () => {
                column.type = select.value;
                refresh();
            });
            const badge = document.createElement('span');
            badge.className = 'piw-confidence';
            const detected = profiles.find((profile) => profile.index === column.index);
            badge.textContent = detected ? `${Math.round(detected.confidence * 100)}% detected` : 'detected';
            card.append(name, nameInput, select, badge);
            columnsEl.appendChild(card);
        }

        // Preview of the first nine source rows after coercion.
        const errors = validateMapping(rows, currentMapping, { headerRow: currentHeader });
        const preview = applyMapping(rows.slice(0, 9), currentMapping, { headerRow: currentHeader, errors });
        const table = document.createElement('table');
        table.className = 'piw-preview-table';
        const thead = document.createElement('thead');
        const headRow = document.createElement('tr');
        for (const header of preview.headers) {
            const th = document.createElement('th');
            th.scope = 'col';
            th.textContent = header;
            headRow.appendChild(th);
        }
        thead.appendChild(headRow);
        table.appendChild(thead);
        const tbody = document.createElement('tbody');
        const offset = currentHeader ? 1 : 0;
        preview.rows.slice(offset).forEach((row, rowIndex) => {
            const tr = document.createElement('tr');
            row.forEach((value, columnIndex) => {
                const td = document.createElement('td');
                td.textContent = value == null ? '' : String(value);
                const issue = errors.find((item) => item.row === rowIndex + offset && item.column === columnIndex);
                if (issue) {
                    td.classList.add('is-error');
                    td.title = issue.message;
                }
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        previewWrap.innerHTML = '';
        const caption = document.createElement('div');
        caption.className = 'piw-preview-caption';
        caption.textContent = 'Preview';
        previewWrap.append(caption, table);

        // Correction list with a one-click "treat this column as text" fix.
        errorsEl.innerHTML = '';
        const errorCaption = document.createElement('div');
        errorCaption.className = 'piw-error-caption';
        errorCaption.textContent = errors.length
            ? `${errors.length} cell${errors.length === 1 ? '' : 's'} will be corrected`
            : 'No corrections needed';
        errorsEl.appendChild(errorCaption);
        for (const error of errors.slice(0, 50)) {
            const item = document.createElement('div');
            item.className = `piw-error-item is-${error.severity || 'info'}`;
            const message = document.createElement('span');
            message.textContent = `Row ${error.row + 1}, ${currentMapping[error.column]?.name || `column ${error.column + 1}`}: ${error.message}`;
            const fix = document.createElement('button');
            fix.type = 'button';
            fix.className = 'btn btn-secondary btn-sm piw-error-fix';
            fix.textContent = 'Use text';
            fix.setAttribute('aria-label', `Treat column ${error.column + 1} as text`);
            fix.addEventListener('click', () => {
                currentMapping[error.column].type = 'text';
                refresh();
            });
            item.append(message, fix);
            errorsEl.appendChild(item);
        }
    }

    refresh();
    return overlay;
}

export function installIo(ctx) {
        const { onBack, state, api, toolbar } = ctx;

    // A single entry point for format + scope selection. The existing direct
    // CSV/XLSX buttons stay functional for power users and tests; this button
    // is the discoverable path that opens the dialog.
    if (toolbar && typeof toolbar.appendChild === 'function') {
        const exportBtn = document.createElement('button');
        exportBtn.type = 'button';
        exportBtn.className = 'btn btn-secondary btn-sm plexisum-export-dialog-btn';
        exportBtn.textContent = 'Export…';
        exportBtn.setAttribute('aria-label', 'Choose export format and scope');
        exportBtn.addEventListener('click', () => openExportDialog());
        toolbar.appendChild(exportBtn);
    }

    async function exportCsv() {
        api.setBusy(true, 'Exporting CSV...');
        const result = await exportSumCsv(state.workbookId, state.activeSheetId);
        api.setBusy(false);
        if (result?.error) {
            api.setStatus(result.error.message || 'Could not export CSV', 'error');
            window.showToast(`Could not export CSV: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        const blob = new Blob([result.content || ''], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = safeDownloadFilename(
            result.filename || `sheet-${state.activeSheetId}.csv`,
            'sheet.csv',
        );
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        api.setStatus('CSV exported', 'success');
        window.showToast('CSV exported', 'success');
    }

    /**
     * Send CSV text to the server with the existing single 409 revision retry.
     * Both the raw fallback and the wizard's normalized output share this path
     * so conflict handling stays identical.
     */
    async function importCsvContent(content, { corrections = 0 } = {}) {
        api.setBusy(true, 'Importing CSV...');
        try {
            let result = await importSumCsv(
                state.workbookId,
                state.activeSheetId,
                content,
                state.revision,
            );
            if (result?.error && Number(result.error.code) === 409) {
                const fresh = await getSumWorkbook(state.workbookId);
                if (!fresh?.error) {
                    state.revision = Number(fresh.current_revision) || state.revision;
                    result = await importSumCsv(
                        state.workbookId,
                        state.activeSheetId,
                        content,
                        state.revision,
                    );
                }
            }
            if (result?.error) {
                api.setStatus(result.error.message || 'Could not import CSV', 'error');
                window.showToast(`Could not import CSV: ${result.error.message || 'request failed'}`, 'error');
                if (Number(result.error.code) === 409) {
                    api.openConflictResolver('The CSV import conflicted with another editor’s changes and was not applied. Reload the server copy and try again.');
                }
                return;
            }
            state.revision = Number(result.revision) || state.revision;
            const note = corrections ? ` (${corrections} cell${corrections === 1 ? '' : 's'} corrected)` : '';
            window.showToast(`Imported ${result.cells || 0} cells${note}`, 'success');
            await api.loadViewport();
        } catch (error) {
            api.setStatus(error.message || 'Could not import CSV', 'error');
            window.showToast(`Could not import CSV: ${error.message || 'request failed'}`, 'error');
        } finally {
            api.setBusy(false);
        }
    }

    async function importCsv() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.csv,text/csv';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            const content = await file.text();
            const rows = parseDelimited(content);
            if (!rows.length) {
                await importCsvContent(content);
                return;
            }
            const wizard = renderImportWizard({
                rows,
                headerRow: true,
                onApply: (result) => void importCsvContent(serializeDelimited(result.rows), {
                    corrections: result.corrections.length,
                }),
            });
            document.body.appendChild(wizard);
            // The toolbar "Import CSV" / "Import XLSX" controls that lead here
            // sit far from this body-appended dialog in tab order. Move focus
            // into the wizard on open so keyboard users can reach and dismiss
            // it without a long Tab tour back through the toolbar.
            wizard.querySelector('.piw-header-checkbox')?.focus?.();
        });
        fileInput.click();
    }

    async function exportXlsx(sheetId = state.activeSheetId) {
        api.setBusy(true, 'Exporting XLSX...');
        const result = await exportSumXlsx(state.workbookId, sheetId);
        api.setBusy(false);
        if (result?.error) {
            api.setStatus(result.error.message || 'Could not export XLSX', 'error');
            window.showToast(`Could not export XLSX: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        try {
            const binary = atob(String(result.content || ''));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            const blob = new Blob([bytes], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = safeDownloadFilename(
                result.filename || `${state.title || 'workbook'}.xlsx`,
                'workbook.xlsx',
            );
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            api.setStatus('XLSX could not be decoded', 'error');
            window.showToast(`XLSX could not be decoded: ${error.message || 'unknown error'}`, 'error');
            return;
        }
        api.setStatus('XLSX exported', 'success');
        window.showToast('XLSX exported', 'success');
    }

    /** Download one sheet's CSV, used by the all-sheets export path. */
    async function fetchCsv(sheetId) {
        const result = await exportSumCsv(state.workbookId, sheetId);
        if (result?.error) throw new Error(result.error.message || 'Could not export CSV');
        return result.content || '';
    }

    async function exportAllSheetsCsv(filename) {
        api.setBusy(true, 'Exporting all sheets...');
        try {
            const sheets = Array.isArray(state.sheets) ? state.sheets : [];
            const parts = [];
            for (const sheet of sheets) {
                const content = await fetchCsv(sheet.id);
                parts.push(`# Sheet: ${sheet.name || sheet.id}\n${content.trim()}`);
            }
            const blob = new Blob([parts.join('\n\n')], { type: 'text/csv;charset=utf-8' });
            downloadBlob(blob, filename || `${state.title || 'workbook'}-all-sheets.csv`);
            api.setStatus(`Exported ${parts.length} sheets as CSV`, 'success');
            window.showToast(`Exported ${parts.length} sheets as CSV`, 'success');
        } catch (error) {
            api.setStatus(error.message || 'Could not export sheets', 'error');
            window.showToast(`Could not export sheets: ${error.message || 'request failed'}`, 'error');
        } finally {
            api.setBusy(false);
        }
    }

    /** Apply the choices made in the export dialog. */
    async function applyExportOptions({ format, scope, filename }) {
        if (format === 'plexisum') {
            await downloadWorkbookFile();
            return;
        }
        if (format === 'xlsx') {
            // A null sheet id asks the server for the whole workbook.
            await exportXlsx(scope === 'workbook' ? null : state.activeSheetId);
            return;
        }
        if (scope === 'workbook') {
            await exportAllSheetsCsv(filename);
            return;
        }
        await exportCsv();
    }

    function openExportDialog() {
        const active = (state.sheets || []).find((sheet) => String(sheet.id) === String(state.activeSheetId));
        const dialog = renderExportDialog({
            sheets: state.sheets || [],
            activeSheetName: active?.name || `sheet ${state.activeSheetId}`,
            title: state.title || 'workbook',
            onExport: (options) => void applyExportOptions(options),
            onCancel: () => api.setStatus('Export cancelled', 'info'),
        });
        document.body.appendChild(dialog);
    }

    function importXlsx() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            api.setBusy(true, 'Importing XLSX...');
            try {
                const buffer = await file.arrayBuffer();
                const bytes = new Uint8Array(buffer);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const base64 = btoa(binary);
                let result = await importSumXlsx(state.workbookId, state.activeSheetId, base64, state.revision);
                if (result?.error && result.error.code === 409) {
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        result = await importSumXlsx(state.workbookId, state.activeSheetId, base64, state.revision);
                    }
                }
                if (result?.error) {
                    api.setStatus(result.error.message || 'Could not import XLSX', 'error');
                    window.showToast(`Could not import XLSX: ${result.error.message || 'request failed'}`, 'error');
                    if (Number(result.error.code) === 409) {
                        api.openConflictResolver('The XLSX import conflicted with another editor\u2019s changes and was not applied. Reload the server copy and try again.');
                    }
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                window.showToast(`Imported ${result.cells || 0} cells from XLSX`, 'success');
                await api.loadViewport();
            } catch (error) {
                api.setStatus(error.message || 'Could not import XLSX', 'error');
                window.showToast(`Could not import XLSX: ${error.message || 'request failed'}`, 'error');
            } finally {
                api.setBusy(false);
            }
        });
        fileInput.click();
    }

    async function downloadWorkbookFile() {
        api.setBusy(true, 'Downloading workbook...');
        const result = await downloadSumWorkbookFile(state.workbookId);
        api.setBusy(false);
        if (result?.error) {
            api.setStatus(result.error.message || 'Could not download workbook', 'error');
            window.showToast(`Could not download workbook: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        try {
            const binary = atob(String(result.content || ''));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            const blob = new Blob([bytes], { type: 'application/octet-stream' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = safeDownloadFilename(
                result.filename || `${state.title || 'workbook'}.plexisum`,
                'workbook.plexisum',
            );
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            api.setStatus('Workbook file could not be decoded', 'error');
            window.showToast(`Workbook file could not be decoded: ${error.message || 'unknown error'}`, 'error');
            return;
        }
        api.setStatus('Workbook downloaded', 'success');
        window.showToast('Workbook downloaded', 'success');
    }

    function uploadWorkbookFile() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.plexisum,application/octet-stream';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            api.setBusy(true, 'Uploading workbook...');
            try {
                const buffer = await file.arrayBuffer();
                const bytes = new Uint8Array(buffer);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const base64 = btoa(binary);
                let result = await uploadSumWorkbookFile(state.workbookId, base64, state.revision);
                if (result?.error && result.error.code === 409) {
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        result = await uploadSumWorkbookFile(state.workbookId, base64, state.revision);
                    }
                }
                if (result?.error) {
                    api.setStatus(result.error.message || 'Could not upload workbook', 'error');
                    window.showToast(`Could not upload workbook: ${result.error.message || 'request failed'}`, 'error');
                    if (Number(result.error.code) === 409) {
                        api.openConflictResolver('The workbook upload conflicted with another editor\u2019s changes and was not applied. Reload the server copy and try again.');
                    }
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                window.showToast('Workbook uploaded', 'success');
                await api.loadViewport();
            } catch (error) {
                api.setStatus(error.message || 'Could not upload workbook', 'error');
                window.showToast(`Could not upload workbook: ${error.message || 'request failed'}`, 'error');
            } finally {
                api.setBusy(false);
            }
        });
        fileInput.click();
    }

    function deleteWorkbook() {
        if (!window.confirm(`Delete workbook "${state.title}"? This can be restored later.`)) return;
        api.setBusy(true, 'Deleting workbook...');
        void (async () => {
            const result = await deleteSumWorkbook(state.workbookId);
            api.setBusy(false);
            if (result?.error) {
                api.setStatus(result.error.message || 'Could not delete workbook', 'error');
                window.showToast(`Could not delete workbook: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            window.showToast('Workbook deleted', 'success');
            if (typeof onBack === 'function') onBack();
        })();
    }

    async function takeSnapshot() {
        api.setBusy(true, 'Creating snapshot...');
        const result = await createSumSnapshot(state.workbookId);
        api.setBusy(false);
        if (result?.error) {
            api.setStatus(result.error.message || 'Could not create snapshot', 'error');
            window.showToast(`Could not create snapshot: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast(`Snapshot created at revision ${result.revision || state.revision}`, 'success');
        api.setStatus(`Snapshot created at revision ${result.revision || state.revision}`, 'success');
        await api.loadSnapshots();
    }

    async function loadSnapshots() {
        const result = await listSumSnapshots(state.workbookId);
        if (!result?.error) {
            state.snapshots = Array.isArray(result.items) ? result.items : [];
        }
    }


    /**
     * Surface a write conflict with the actual cell data when it is available:
     * fetch the authoritative viewport, diff it against the optimistic local
     * grid, and let the user accept a value cell by cell. Falls back to the
     * simple banner when no per-cell difference can be shown (or the fetch
     * fails), so conflict surfacing never disappears entirely.
     */
    async function openConflictResolver(message) {
        let serverCells = [];
        try {
            const viewport = await getSumViewport(state.workbookId, state.activeSheetId, {
                rowStart: 0,
                rowEnd: 500,
                columnStart: 0,
                columnEnd: 50,
            });
            if (!viewport?.error && Array.isArray(viewport.cells)) serverCells = viewport.cells;
        } catch {
            // Best-effort: a failed read still surfaces the plain banner.
        }
        const localCells = [];
        for (const [key, cell] of state.cells) {
            if (!cell) continue;
            const coords = typeof api.parseCellKey === 'function'
                ? api.parseCellKey(key)
                : { row: Math.floor(Number(key) / 16384), column: Number(key) % 16384 };
            localCells.push({ row: coords.row, column: coords.column, ...cell });
        }
        const conflicts = buildCellDiff(localCells, serverCells);
        if (!conflicts.length) {
            api.surfaceConflict(message);
            return;
        }
        const audit = createAuditTrail({ actor: `user-${window.AppState?.currentUser?.id ?? 'local'}` });
        const resolver = renderConflictResolver({
            conflicts,
            audit,
            onCancel: () => api.surfaceConflict(message),
            onResolve: async (decisions) => {
                api.setBusy(true, 'Applying conflict resolution...');
                try {
                    const byKey = new Map(conflicts.map((conflict) => [conflict.key, conflict]));
                    const cells = [];
                    for (const decision of decisions) {
                        if (decision.choice !== 'local') continue; // server values land with the reload
                        const conflict = byKey.get(decision.key);
                        if (!conflict?.local) continue;
                        cells.push({
                            row: conflict.row,
                            column: conflict.column,
                            value_type: conflict.local.value_type || 'blank',
                            value: conflict.local.value ?? null,
                            formula: conflict.local.formula ?? null,
                            style: conflict.local.style ?? null,
                        });
                    }
                    if (cells.length) {
                        const result = await applySumOperation(state.workbookId, state.activeSheetId, {
                            operation_id: `conflict-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
                            operation_type: 'set_cell',
                            base_revision: state.revision,
                            cells,
                        });
                        if (result?.error) {
                            window.showToast(`Could not apply resolution: ${result.error.message || 'request failed'}`, 'error');
                            api.surfaceConflict(message);
                            return;
                        }
                        state.revision = Number(result.revision) || state.revision;
                    }
                    window.showToast(`Resolved ${decisions.length} conflict${decisions.length === 1 ? '' : 's'}`, 'success');
                    await api.loadViewport();
                } catch (error) {
                    window.showToast(`Could not apply resolution: ${error.message || 'request failed'}`, 'error');
                } finally {
                    api.setBusy(false);
                }
            },
        });
        document.body.appendChild(resolver);
    }

    Object.assign(api, { exportCsv, importCsv, exportXlsx, importXlsx, downloadWorkbookFile, uploadWorkbookFile, deleteWorkbook, takeSnapshot, loadSnapshots, openConflictResolver, openExportDialog, applyExportOptions, exportAllSheetsCsv });
}
