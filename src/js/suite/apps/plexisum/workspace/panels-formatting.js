/** Formatting rules, freeze panes, sorting, auto-fit and data validation panels. */

import { cellAddress, displayValue, parseCellAddress } from './helpers.js';
import { deleteSumConditionalFormat, deleteSumValidation, listSumConditionalFormats, listSumValidations, setSumConditionalFormat, setSumFreeze, setSumValidation, sortSumRange } from '../../../../api/sum.js';
import { estimateCellWidth } from '../dynamic-format.js';
import { flagFieldError, clearFieldError } from '../../../../app/form-field-errors.js';


/** Mirror the grid engine's conditional-format matcher for live previews. */
export function conditionalRuleMatches(rule, value, duplicateCounts) {
    const type = rule?.rule_type || 'cell_value';
    const criteria = rule?.criteria || {};
    if (type === 'blank') return value == null || String(value) === '';
    if (type === 'duplicate') {
        if (value == null || String(value) === '') return false;
        return (duplicateCounts?.get(String(value)) || 0) > 1;
    }
    if (type === 'text_contains') {
        return value != null
            && String(value).toLowerCase().includes(String(criteria.text ?? '').toLowerCase());
    }
    if (type === 'cell_value') {
        const number = Number(value);
        const target = Number(criteria.value);
        if (!Number.isFinite(number) || !Number.isFinite(target)) return false;
        const operator = criteria.operator || 'gt';
        if (operator === 'gt') return number > target;
        if (operator === 'gte') return number >= target;
        if (operator === 'lt') return number < target;
        if (operator === 'lte') return number <= target;
        if (operator === 'eq') return number === target;
        if (operator === 'neq') return number !== target;
    }
    return false;
}

/**
 * Evaluate a rule against a header-free value grid. Returns a grid of
 * { value, matched } cells plus the total match count for the preview pane.
 */
export function buildConditionalPreview(grid, rule) {
    const counts = new Map();
    for (const row of (Array.isArray(grid) ? grid : [])) {
        for (const value of row) {
            const key = value == null ? '' : String(value);
            if (key === '') continue;
            counts.set(key, (counts.get(key) || 0) + 1);
        }
    }
    let matched = 0;
    const cells = (Array.isArray(grid) ? grid : []).map((row) => row.map((value) => {
        const hit = conditionalRuleMatches(rule, value, counts);
        if (hit) matched += 1;
        return { value, matched: hit };
    }));
    return { cells, matched };
}

/**
 * Build the conditional-format preview table. The preview grid is header-free
 * by design, so there are no <th> cells to scope. A visually hidden <caption>
 * still supplies the table association assistive tech needs without changing
 * the rendered grid; the existing aria-label is retained as well.
 *
 * @param {Array<Array<{value: *, matched: boolean}>>} cells
 * @param {string} fillColor
 * @param {Document} [doc]
 * @returns {HTMLTableElement}
 */
export function buildConditionalFormatPreviewTable(cells, fillColor, doc = document) {
    const table = doc.createElement('table');
    table.className = 'plexisum-data-table plexisum-cf-preview-table';
    table.setAttribute('aria-label', 'Conditional formatting preview');
    const caption = doc.createElement('caption');
    caption.className = 'plexisum-sr-only';
    caption.textContent = 'Conditional formatting preview';
    table.appendChild(caption);
    for (const row of (Array.isArray(cells) ? cells : [])) {
        const tr = doc.createElement('tr');
        for (const cell of row) {
            const td = doc.createElement('td');
            td.textContent = cell.value == null ? '' : String(cell.value);
            if (cell.matched) {
                td.classList.add('is-cf-match');
                td.style.backgroundColor = fillColor;
            }
            tr.appendChild(td);
        }
        table.appendChild(tr);
    }
    return table;
}

/** Human-readable one-line description of a conditional-format rule. */
export function summarizeConditionalRule(rule) {
    const criteria = rule?.criteria || {};
    const type = rule?.rule_type || 'cell_value';
    let condition;
    if (type === 'text_contains') condition = `contains “${criteria.text ?? ''}”`;
    else if (type === 'blank') condition = 'is blank';
    else if (type === 'duplicate') condition = 'is a duplicate';
    else condition = `${criteria.operator || 'gt'} ${criteria.value ?? ''}`;
    const range = `${cellAddress(Number(rule?.row_start) || 0, Number(rule?.column_start) || 0)}:${cellAddress(Math.max(0, Number(rule?.row_end || 1) - 1), Math.max(0, Number(rule?.column_end || 1) - 1))}`;
    const color = rule?.style?.fill?.color;
    return `${type.replace(/_/g, ' ')} · ${condition} · ${range}${color ? ` · ${color}` : ''}`;
}

/** Move a rule one slot up (-1) or down (+1); returns a new list. */
export function reorderRules(rules, id, delta) {
    const list = Array.isArray(rules) ? [...rules] : [];
    const index = list.findIndex((rule) => String(rule.id) === String(id));
    const target = index + delta;
    if (index < 0 || target < 0 || target >= list.length) return list;
    [list[index], list[target]] = [list[target], list[index]];
    return list;
}


/** Evaluate a candidate value against a validation rule's criteria. */
export function evaluateValidation(type, criteria = {}, value) {
    const raw = value == null ? '' : String(value);
    if (raw.trim() === '') return { valid: true, message: 'Blank values are allowed.' };
    const fail = (message) => ({ valid: false, message });
    const pass = (message) => ({ valid: true, message });
    if (type === 'list') {
        const allowed = Array.isArray(criteria.allowed) ? criteria.allowed : [];
        return allowed.some((entry) => String(entry).toLowerCase() === raw.toLowerCase())
            ? pass('Value is in the allowed list.')
            : fail('Value is not one of the allowed entries.');
    }
    if (type === 'length') {
        const length = raw.length;
        if (criteria.min != null && length < Number(criteria.min)) return fail(`Use at least ${criteria.min} characters.`);
        if (criteria.max != null && length > Number(criteria.max)) return fail(`Use at most ${criteria.max} characters.`);
        return pass('Text length is within bounds.');
    }
    if (type === 'date') {
        const parsed = Date.parse(raw);
        if (!Number.isFinite(parsed)) return fail('Enter a valid date.');
        if (criteria.after != null && parsed < Number(criteria.after)) return fail('Date is before the allowed range.');
        if (criteria.before != null && parsed > Number(criteria.before)) return fail('Date is after the allowed range.');
        return pass('Date is within bounds.');
    }
    const number = Number(raw);
    if (!Number.isFinite(number)) return fail('Enter a number.');
    if (type === 'whole' && !Number.isInteger(number)) return fail('A whole number is required.');
    if (criteria.min != null && number < Number(criteria.min)) return fail(`Value must be at least ${criteria.min}.`);
    if (criteria.max != null && number > Number(criteria.max)) return fail(`Value must be at most ${criteria.max}.`);
    return pass('Number is within bounds.');
}

/** Parse a dropdown/enum constraint from newline- or comma-separated text. */
export function parseEnumValues(text) {
    const seen = new Set();
    const values = [];
    for (const part of String(text || '').split(/[\n,]/)) {
        const value = part.trim();
        const key = value.toLowerCase();
        if (value && !seen.has(key)) {
            seen.add(key);
            values.push(value);
        }
    }
    return values;
}

/** Inline builder problems that would make a validation rule meaningless. */
export function validationFormIssues({ type, criteria = {}, rangeText = '' }) {
    const issues = [];
    if (!/^[A-Z]+[0-9]+(:([A-Z]+[0-9]+))?$/i.test(String(rangeText || '').trim())) {
        issues.push('Enter a valid range such as A1:C20.');
    }
    if (type === 'list') {
        const allowed = Array.isArray(criteria.allowed) ? criteria.allowed : [];
        if (allowed.length < 2) issues.push('A dropdown needs at least two allowed values.');
        else if (allowed.length > 50) issues.push('A dropdown supports at most 50 values.');
    }
    if (criteria.min != null && criteria.max != null
        && Number.isFinite(Number(criteria.min)) && Number.isFinite(Number(criteria.max))
        && Number(criteria.min) > Number(criteria.max)) {
        issues.push('The minimum must not exceed the maximum.');
    }
    if (criteria.min != null && !Number.isFinite(Number(criteria.min))) issues.push('The minimum must be a number.');
    if (criteria.max != null && !Number.isFinite(Number(criteria.max))) issues.push('The maximum must be a number.');
    return issues;
}

export function installFormattingPanels(ctx) {
    const { state, root, api } = ctx;

    async function openFormatRulesPanel() {
            if (state.formatRulesPanel && document.contains(state.formatRulesPanel)) {
                state.formatRulesPanel.remove();
                state.formatRulesPanel = null;
                return;
            }
            const panel = document.createElement('div');
            panel.className = 'plexisum-panel';
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-label', 'Conditional formatting rules');
            panel.innerHTML = `
                <div class="plexisum-panel-head">
                    <strong role="heading" aria-level="2">Conditional formatting</strong>
                    <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
                </div>
                <div class="plexisum-panel-body">
                    <div class="plexisum-format-rules-list"></div>
                    <hr>
                    <div class="plexisum-format-rules-form">
                        <label>Rule type
                            <select class="cf-rule-type">
                                <option value="cell_value">Cell value</option>
                                <option value="text_contains">Text contains</option>
                                <option value="blank">Is blank</option>
                                <option value="duplicate">Duplicate values</option>
                            </select>
                        </label>
                        <label>Range
                            <input class="cf-range" placeholder="A1:C20" value="A1:C20">
                        </label>
                        <label>Operator
                            <select class="cf-operator">
                                <option value="gt">&gt;</option>
                                <option value="gte">≥</option>
                                <option value="lt">&lt;</option>
                                <option value="lte">≤</option>
                                <option value="eq">=</option>
                                <option value="neq">≠</option>
                            </select>
                        </label>
                        <label>Value <input class="cf-value" type="text"></label>
                        <label>Text <input class="cf-text" type="text" placeholder="substring"></label>
                        <label>Fill color <input class="cf-fill" type="color" value="#ffd7a7"></label>
                        <button type="button" class="btn btn-primary btn-sm cf-add">Add rule</button>
                        <button type="button" class="btn btn-secondary btn-sm cf-cancel-edit" hidden>Cancel edit</button>
                    </div>
                </div>
            `;
            const close = panel.querySelector('.plexisum-panel-close');
            close.addEventListener('click', () => {
                panel.remove();
                state.formatRulesPanel = null;
            });
            root.appendChild(panel);
            // The "Format rules" toolbar button opens this panel by click,
            // but focus stayed on the trigger: keyboard users could not reach
            // the Close control or any rule field without a long Tab tour of
            // the workspace. Land focus on Close as soon as the panel opens.
            close.focus?.();
            state.formatRulesPanel = panel;

            const listEl = panel.querySelector('.plexisum-format-rules-list');
            const ruleType = panel.querySelector('.cf-rule-type');
            const operator = panel.querySelector('.cf-operator');
            const valueInput = panel.querySelector('.cf-value');
            const textInput = panel.querySelector('.cf-text');
            const fillInput = panel.querySelector('.cf-fill');
            const rangeInput = panel.querySelector('.cf-range');

            // Live preview: re-evaluate the rule against the cells in the
            // chosen range every time the builder changes.
            const body = panel.querySelector('.plexisum-panel-body');
            const previewHeading = document.createElement('p');
            previewHeading.className = 'plexisum-panel-hint';
            // "N matching cells in the preview range" is a dynamic result
            // count rewritten on every rule/range edit. Keep it as ONE
            // polite status region mounted before editing begins, so AT
            // observes each count change. The guard below stops an identical
            // repaint from re-announcing stale text.
            previewHeading.setAttribute('role', 'status');
            previewHeading.setAttribute('aria-live', 'polite');
            previewHeading.setAttribute('aria-atomic', 'true');
            body.appendChild(previewHeading);
            const preview = document.createElement('div');
            preview.className = 'plexisum-cf-preview';
            preview.setAttribute('tabindex', '0');
            preview.setAttribute('role', 'region');
            preview.setAttribute('aria-label', 'Conditional format preview');
            body.appendChild(preview);
            const renderPreview = () => {
                const parts = String(rangeInput.value || '').split(':');
                const start = parseCellAddress(parts[0]) || { row: 0, column: 0 };
                const end = parseCellAddress(parts[1] || parts[0]) || start;
                const rowStart = Math.min(start.row, end.row);
                const colStart = Math.min(start.column, end.column);
                // Preview the part of the range the sheet actually has: the
                // default A1:C20 must not draw eleven empty rows of a 2x2
                // sheet, which reads as a broken preview.
                let lastRow = rowStart - 1;
                let lastCol = colStart - 1;
                for (const key of state.cells.keys()) {
                    // `cellKey()` packs a cell as row * 16384 + column, so the
                    // key is a number, not "row:column". Splitting it on ':'
                    // read the row as the whole number and the column as NaN,
                    // which made the used range zero columns wide: the preview
                    // table rendered empty rows and reported "0 matching
                    // cells" for every rule in the real workspace.
                    const coords = typeof api.parseCellKey === 'function'
                        ? api.parseCellKey(key)
                        : (() => {
                            const [row, column] = String(key).split(':').map(Number);
                            return { row, column };
                        })();
                    if (Number.isFinite(coords?.row)) lastRow = Math.max(lastRow, coords.row);
                    if (Number.isFinite(coords?.column)) lastCol = Math.max(lastCol, coords.column);
                }
                const rowEnd = Math.min(Math.max(start.row, end.row), rowStart + 11, lastRow);
                const colEnd = Math.min(Math.max(start.column, end.column), colStart + 7, lastCol);
                const grid = [];
                for (let r = rowStart; r <= rowEnd; r += 1) {
                    const row = [];
                    for (let c = colStart; c <= colEnd; c += 1) {
                        const cell = state.cells.get(api.cellKey(r, c));
                        row.push(cell ? displayValue(cell) : '');
                    }
                    grid.push(row);
                }
                // Keep the preview focused on the populated part of the range:
                // drop trailing fully-blank rows instead of showing an empty grid.
                while (grid.length > 1 && grid[grid.length - 1].every((value) => value === '')) grid.pop();
                const type = ruleType.value;
                const rule = {
                    rule_type: type,
                    criteria: type === 'text_contains'
                        ? { text: textInput.value }
                        : { operator: operator.value, value: Number(valueInput.value) },
                };
                const result = buildConditionalPreview(grid, rule);
                const matchText = `${result.matched} matching cell${result.matched === 1 ? '' : 's'} in the preview range.`;
                if (previewHeading.textContent !== matchText) previewHeading.textContent = matchText;
                preview.innerHTML = '';
                preview.appendChild(buildConditionalFormatPreviewTable(result.cells, fillInput.value));
            };
            const form = panel.querySelector('.plexisum-format-rules-form');
            // renderPreview() re-reads the grid and repaints the sample; coalesce
            // input events, but keep change (discrete commits) immediate.
            let previewTimer = null;
            const schedulePreview = () => {
                clearTimeout(previewTimer);
                previewTimer = setTimeout(renderPreview, 100);
            };
            form.addEventListener('input', schedulePreview);
            form.addEventListener('change', renderPreview);

            // Refresh the rule list from the server so the panel always shows the
            // authoritative set (including rules added by collaborators).
            void (async () => {
                const result = await listSumConditionalFormats(state.workbookId, state.activeSheetId);
                if (!result?.error) {
                    state.conditionalFormats = Array.isArray(result.items) ? result.items : state.conditionalFormats;
                }
                renderRules();
            })();

            let editingId = null;
            const addButton = panel.querySelector('.cf-add');
            const cancelEdit = panel.querySelector('.cf-cancel-edit');
            const resetForm = () => {
                editingId = null;
                addButton.textContent = 'Add rule';
                cancelEdit.hidden = true;
                ruleType.value = 'cell_value';
                operator.value = 'gt';
                valueInput.value = '';
                textInput.value = '';
                fillInput.value = '#ffd7a7';
                rangeInput.value = 'A1:C20';
                typeToggle();
                renderPreview();
            };
            const loadRuleIntoForm = (rule) => {
                editingId = rule.id;
                addButton.textContent = 'Update rule';
                cancelEdit.hidden = false;
                ruleType.value = rule.rule_type || 'cell_value';
                operator.value = rule.criteria?.operator || 'gt';
                valueInput.value = rule.criteria?.value ?? '';
                textInput.value = rule.criteria?.text ?? '';
                fillInput.value = rule.style?.fill?.color || '#ffd7a7';
                rangeInput.value = `${cellAddress(Number(rule.row_start) || 0, Number(rule.column_start) || 0)}:${cellAddress(Math.max(0, Number(rule.row_end || 1) - 1), Math.max(0, Number(rule.column_end || 1) - 1))}`;
                typeToggle();
                renderPreview();
                ruleType.focus?.();
            };
            cancelEdit.addEventListener('click', resetForm);

            const renderRules = () => {
                listEl.innerHTML = '';
                listEl.setAttribute('role', 'list');
                const rules = state.conditionalFormats || [];
                if (!rules.length) {
                    const empty = document.createElement('p');
                    empty.className = 'plexisum-panel-empty';
                    empty.textContent = 'No conditional-format rules yet.';
                    listEl.appendChild(empty);
                }
                rules.forEach((rule, index) => {
                    const rowEl = document.createElement('div');
                    rowEl.className = 'plexisum-format-rule-row';
                    rowEl.setAttribute('role', 'listitem');
                    rowEl.dataset.ruleId = String(rule.id);
                    if (String(rule.id) === String(editingId)) rowEl.classList.add('is-editing');
                    const label = document.createElement('span');
                    label.className = 'plexisum-format-rule-label';
                    label.textContent = summarizeConditionalRule(rule);
                    if (rule.style?.fill?.color) {
                        rowEl.style.borderLeft = `4px solid ${rule.style.fill.color}`;
                    }
                    const controls = document.createElement('span');
                    controls.className = 'plexisum-format-rule-actions';
                    const action = (text, ariaLabel, className, handler) => {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = className;
                        button.textContent = text;
                        button.setAttribute('aria-label', ariaLabel);
                        button.addEventListener('click', handler);
                        return button;
                    };
                    const move = async (delta) => {
                        state.conditionalFormats = reorderRules(state.conditionalFormats, rule.id, delta);
                        renderRules();
                        await api.loadViewport();
                        api.setStatus('Conditional format priority updated', 'success');
                    };
                    controls.append(
                        action('↑', `Move rule ${index + 1} up`, 'btn btn-secondary btn-sm', () => void move(-1)),
                        action('↓', `Move rule ${index + 1} down`, 'btn btn-secondary btn-sm', () => void move(1)),
                        action('Edit', `Edit rule ${index + 1}`, 'btn btn-secondary btn-sm', () => loadRuleIntoForm(rule)),
                        action('Delete', `Delete rule ${index + 1}`, 'btn btn-danger btn-sm', async () => {
                            const result = await deleteSumConditionalFormat(
                                state.workbookId,
                                state.activeSheetId,
                                rule.id,
                            );
                            if (result?.error) {
                                window.showToast(`Could not delete rule: ${result.error.message || 'request failed'}`, 'error');
                                return;
                            }
                            state.conditionalFormats = state.conditionalFormats.filter((r) => String(r.id) !== String(rule.id));
                            if (String(editingId) === String(rule.id)) resetForm();
                            renderRules();
                            await api.loadViewport();
                        }),
                    );
                    rowEl.append(label, controls);
                    listEl.appendChild(rowEl);
                });
            };
            renderRules();
            renderPreview();

            const typeToggle = () => {
                const type = ruleType.value;
                operator.style.display = type === 'cell_value' ? '' : 'none';
                valueInput.style.display = type === 'cell_value' ? '' : 'none';
                textInput.style.display = type === 'text_contains' ? '' : 'none';
            };
            ruleType.addEventListener('change', typeToggle);
            typeToggle();

            addButton.addEventListener('click', async () => {
                const type = ruleType.value;
                const parts = String(rangeInput.value || '').split(':');
                const start = parseCellAddress(parts[0]) || { row: 0, column: 0 };
                const end = parseCellAddress(parts[1] || parts[0]) || start;
                const criteria = type === 'text_contains'
                    ? { text: textInput.value.trim() }
                    : { operator: operator.value, value: Number(valueInput.value) };
                const style = { fill: { color: fillInput.value } };
                const payload = {
                    rule_type: type,
                    row_start: Math.min(start.row, end.row),
                    row_end: Math.max(start.row, end.row) + 1,
                    column_start: Math.min(start.column, end.column),
                    column_end: Math.max(start.column, end.column) + 1,
                    criteria,
                    style,
                };
                const wasEditing = editingId != null;
                if (wasEditing) payload.id = editingId;
                const result = await setSumConditionalFormat(
                    state.workbookId,
                    state.activeSheetId,
                    payload,
                );
                if (result?.error) {
                    window.showToast(`Could not ${wasEditing ? 'update' : 'add'} rule: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                state.conditionalFormats = state.conditionalFormats.filter((r) => String(r.id) !== String(result.id));
                state.conditionalFormats.push(result);
                resetForm();
                renderRules();
                await api.loadViewport();
                api.setStatus(wasEditing ? 'Conditional format rule updated' : 'Conditional format rule added', 'success');
            });
        }

    async function toggleFreeze() {
            if (!state.canEdit) return;
            const current = state.freeze || { freeze_rows: 0, freeze_columns: 0 };
            const rangeStartRow = Number(state.selectedRange?.startRow);
            const rangeStartColumn = Number(state.selectedRange?.startColumn);
            const anchorRow = Number.isFinite(rangeStartRow) ? rangeStartRow : state.selectedRow;
            const anchorColumn = Number.isFinite(rangeStartColumn) ? rangeStartColumn : state.selectedColumn;
            const alreadyFrozen = (
                Number(current.freeze_rows) === anchorRow
                && Number(current.freeze_columns) === anchorColumn
            );
            const freezeRows = alreadyFrozen ? 0 : anchorRow;
            const freezeColumns = alreadyFrozen ? 0 : anchorColumn;
            const result = await setSumFreeze(
                state.workbookId,
                state.activeSheetId,
                freezeRows,
                freezeColumns,
            );
            if (result?.error) {
                window.showToast(`Could not update freeze panes: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            // Normalize the flat SumFreezeResponse into the viewport's nested
            // ``{freeze: {freeze_rows, freeze_columns}}`` shape so the rest of
            // the workspace reads one form consistently.
            state.freeze = {
                freeze_rows: Number(result.freeze_rows) || 0,
                freeze_columns: Number(result.freeze_columns) || 0,
            };
            await api.loadViewport();
            // Freezing repaints the sheet from the authoritative snapshot and
            // the frozen pane starts at the origin; the pre-freeze anchor is no
            // longer the active cell the panels should describe.
            api.selectCell(0, 0);
            api.setStatus(alreadyFrozen ? 'Freeze panes cleared' : `Frozen at ${cellAddress(anchorRow, anchorColumn)}`, 'success');
        }

    async function sortSelection(direction) {
            if (!state.canEdit) return;
            const range = state.selectedRange;
            if (!range) {
                window.showToast('Select a range to sort first', 'warning');
                return;
            }
            // A single-cell selection sorts nothing; the backend needs at least
            // two rows to reorder. Surface it instead of firing a no-op write.
            if (Number(range.endRow) <= Number(range.startRow)) {
                window.showToast('Select at least two rows to sort', 'warning');
                return;
            }
            const result = await sortSumRange(state.workbookId, state.activeSheetId, {
                column: Number(range.startColumn),
                start_row: Number(range.startRow),
                end_row: Math.max(Number(range.endRow) + 1, Number(range.startRow) + 1),
                direction: direction === 'desc' ? 'desc' : 'asc',
                base_revision: state.revision,
            });
            if (result?.error) {
                window.showToast(`Could not sort range: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            await api.loadViewport();
            api.setStatus(`Range sorted ${direction === 'desc' ? 'descending' : 'ascending'}`, 'success');
        }

    async function autoFitColumns() {
            if (!state.canEdit) {
                window.showToast('This workbook is view-only', 'warning');
                return;
            }
            // Measure every column that has any visible cell in the loaded grid.
            const widths = new Map(); // column -> recommended width (chars)
            for (const [key, cell] of state.cells) {
                const { row, column } = api.parseCellKey(key);
                if (Number.isNaN(row) || Number.isNaN(column)) continue;
                if (cell.value_type === 'blank' && cell.value == null) continue;
                const value = cell.value_type === 'formula' ? (cell.computed ?? cell.value) : cell.value;
                if (value == null || value === '') continue;
                const width = estimateCellWidth(value, cell.style || {});
                const current = widths.get(column) || 0;
                widths.set(column, Math.max(current, width));
            }
            if (!widths.size) {
                window.showToast('Nothing to auto-fit yet', 'warning');
                return;
            }
            // Ask the renderer to apply column widths; Univer exposes a
            // setColumnWidths bridge for this. Fall back to a status message so
            // the button stays useful even when the renderer lacks the bridge.
            let applied = false;
            if (state.univerHandle && typeof state.univerHandle.setColumnWidths === 'function') {
                const widthsPayload = Array.from(widths.entries()).map(([column, width]) => ({
                    column,
                    width: Math.min(Math.round(width * 8), 400),
                }));
                const ok = state.univerHandle.setColumnWidths(widthsPayload);
                if (ok !== false) {
                    applied = true;
                    api.setStatus(`Auto-fit ${widths.size} column${widths.size === 1 ? '' : 's'}`, 'success');
                }
            }
            if (!applied) {
                api.setStatus(`Auto-fit measured ${widths.size} column${widths.size === 1 ? '' : 's'} (renderer resize pending)`, 'success');
            }
        }

    async function openValidationPanel() {
            if (state.validationPanel && document.contains(state.validationPanel)) {
                state.validationPanel.remove();
                state.validationPanel = null;
                return;
            }
            const panel = document.createElement('div');
            panel.className = 'plexisum-panel';
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-label', 'Data validation rules');
            panel.innerHTML = `
                <div class="plexisum-panel-head">
                    <strong role="heading" aria-level="2">Data validation</strong>
                    <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
                </div>
                <div class="plexisum-panel-body">
                    <div class="plexisum-validation-list"></div>
                    <hr>
                    <div class="plexisum-validation-form">
                        <label>Rule type
                            <select class="val-rule-type">
                                <option value="whole">Whole number</option>
                                <option value="decimal">Decimal</option>
                                <option value="list">Dropdown list (enum)</option>
                                <option value="length">Text length</option>
                                <option value="date">Date</option>
                            </select>
                        </label>
                        <label>Range
                            <input class="val-range" placeholder="A1:C20" value="A1:C20">
                        </label>
                        <label>Operator
                            <select class="val-operator">
                                <option value="between">between</option>
                                <option value="gt">&gt;</option>
                                <option value="gte">≥</option>
                                <option value="lt">&lt;</option>
                                <option value="lte">≤</option>
                                <option value="eq">=</option>
                                <option value="neq">≠</option>
                            </select>
                        </label>
                        <label>Min <input class="val-min" type="text"></label>
                        <label>Max <input class="val-max" type="text"></label>
                        <label>Allowed values <input class="val-list" type="text" placeholder="a, b, c"></label>
                        <label>Dropdown values (one per line)
                            <textarea class="val-enum" rows="4" aria-label="Dropdown values" placeholder="Yes / No / Maybe"></textarea>
                        </label>
                        <label>Message <input class="val-message" type="text" placeholder="Error prompt (optional)"></label>
                        <div class="plexisum-val-form-error" role="alert" aria-live="assertive"></div>
                        <button type="button" class="btn btn-primary btn-sm val-add">Add rule</button>
                    </div>
                </div>
            `;
            const close = panel.querySelector('.plexisum-panel-close');
            close.addEventListener('click', () => {
                panel.remove();
                state.validationPanel = null;
            });
            root.appendChild(panel);
            // The "Validation" toolbar button opens this panel by click,
            // but focus stayed on the trigger: keyboard users could not reach
            // the Close control or any validation field without a long Tab
            // tour of the workspace. Land focus on Close as soon as it opens.
            close.focus?.();
            state.validationPanel = panel;

            const listEl = panel.querySelector('.plexisum-validation-list');
            const ruleType = panel.querySelector('.val-rule-type');
            const operator = panel.querySelector('.val-operator');
            const minInput = panel.querySelector('.val-min');
            const maxInput = panel.querySelector('.val-max');
            const listInput = panel.querySelector('.val-list');
            const enumInput = panel.querySelector('.val-enum');
            const formError = panel.querySelector('.plexisum-val-form-error');
            const messageInput = panel.querySelector('.val-message');
            const rangeInput = panel.querySelector('.val-range');
            const VAL_ERROR_ID = 'plexisum-val-form-error';
            formError.id = VAL_ERROR_ID;
            rangeInput.id = 'val-range';
            minInput.id = 'val-min';
            maxInput.id = 'val-max';
            listInput.id = 'val-list';
            enumInput.id = 'val-enum';
            const VAL_FIELD_IDS = ['val-range', 'val-min', 'val-max', 'val-list', 'val-enum'];
            const clearFormFieldErrors = () => {
                for (const fieldId of VAL_FIELD_IDS) clearFieldError(fieldId, VAL_ERROR_ID);
            };
            // The builder error is announced in `formError`; point it at the
            // control that produced the first problem via the shared helper's
            // aria-invalid + aria-describedby + focus contract.
            const issueFieldId = (issue) => {
                if (/valid range/.test(issue)) return 'val-range';
                if (/at least two|at most 50/.test(issue)) return enumInput.value.trim() ? 'val-enum' : 'val-list';
                if (/minimum/.test(issue)) return 'val-min';
                if (/maximum/.test(issue)) return 'val-max';
                return 'val-range';
            };

            // Live validation builder: the "test value" is checked against the
            // rule currently described by the form without saving anything.
            const body = panel.querySelector('.plexisum-panel-body');
            const preview = document.createElement('div');
            preview.className = 'plexisum-val-preview';
            preview.setAttribute('tabindex', '0');
            preview.setAttribute('role', 'region');
            preview.setAttribute('aria-label', 'Validation preview');
            const testLabel = document.createElement('label');
            testLabel.className = 'plexisum-val-test';
            testLabel.textContent = 'Test value ';
            const testInput = document.createElement('input');
            testInput.type = 'text';
            testInput.setAttribute('aria-label', 'Test value for validation rule');
            testInput.placeholder = 'Try a value';
            testLabel.appendChild(testInput);
            const result = document.createElement('div');
            result.className = 'plexisum-val-result';
            result.id = 'plexisum-val-test-result';
            result.setAttribute('role', 'status');
            preview.append(testLabel, result);
            body.appendChild(preview);

            const readCriteria = () => {
                const type = ruleType.value;
                if (type === 'list') {
                    const enumValues = parseEnumValues(enumInput.value);
                    const allowed = enumValues.length
                        ? enumValues
                        : String(listInput.value || '').split(',').map((s) => s.trim()).filter(Boolean);
                    return { allowed };
                }
                if (type === 'length') {
                    const criteria = {};
                    if (minInput.value !== '') criteria.min = Number(minInput.value);
                    if (maxInput.value !== '' && operator.value === 'between') criteria.max = Number(maxInput.value);
                    return criteria;
                }
                if (type === 'date') {
                    const criteria = {};
                    if (minInput.value !== '') criteria.after = Number(minInput.value);
                    if (maxInput.value !== '' && operator.value === 'between') criteria.before = Number(maxInput.value);
                    return criteria;
                }
                const criteria = {};
                if (minInput.value !== '') criteria.min = Number(minInput.value);
                if (maxInput.value !== '' && operator.value === 'between') criteria.max = Number(maxInput.value);
                return criteria;
            };
            const renderFormError = () => {
                const issues = validationFormIssues({
                    type: ruleType.value,
                    criteria: readCriteria(),
                    rangeText: rangeInput.value,
                });
                formError.textContent = issues.join(' ');
                formError.classList.toggle('has-issues', issues.length > 0);
                if (!issues.length) clearFormFieldErrors();
                return issues;
            };
            const renderResult = () => {
                const outcome = evaluateValidation(ruleType.value, readCriteria(), testInput.value);
                result.textContent = outcome.message;
                result.classList.toggle('is-valid', outcome.valid);
                result.classList.toggle('is-invalid', !outcome.valid);
                testInput.setAttribute('aria-invalid', outcome.valid ? 'false' : 'true');
                // A rejected preview value used to be flagged invalid while
                // its visible reason stayed in an unassociated status node.
                // Make the reason part of the input's accessible description
                // while it fails, and drop the link once it passes. Keep any
                // caller-supplied description tokens intact.
                const description = (testInput.getAttribute('aria-describedby') || '')
                    .split(/\s+/)
                    .filter((token) => token && token !== result.id);
                if (!outcome.valid) description.push(result.id);
                if (description.length) testInput.setAttribute('aria-describedby', description.join(' '));
                else testInput.removeAttribute('aria-describedby');
                renderFormError();
            };
            const form = panel.querySelector('.plexisum-validation-form');
            form.addEventListener('input', renderResult);
            form.addEventListener('change', renderResult);
            testInput.addEventListener('input', renderResult);
            renderResult();

            const refresh = async () => {
                const result = await listSumValidations(state.workbookId, state.activeSheetId);
                if (result?.error) {
                    // Server error messages can echo author-controlled text (e.g.
                    // validation rule messages); render as text, never HTML.
                    const errorEl = document.createElement('div');
                    errorEl.className = 'plexisum-panel-error';
                    errorEl.setAttribute('role', 'alert');
                    errorEl.setAttribute('aria-live', 'assertive');
                    errorEl.textContent = result.error.message || 'Could not load validations';
                    listEl.innerHTML = '';
                    listEl.appendChild(errorEl);
                    return;
                }
                state.validations = Array.isArray(result.items) ? result.items : [];
                listEl.innerHTML = '';
                if (!state.validations.length) {
                    const empty = document.createElement('div');
                    empty.className = 'plexisum-panel-empty';
                    empty.textContent = 'No validation rules yet.';
                    listEl.appendChild(empty);
                    return;
                }
                state.validations.forEach((rule) => {
                    const rowEl = document.createElement('div');
                    rowEl.className = 'plexisum-validation-rule-row';
                    const summary = rule.rule_type === 'list'
                        ? `dropdown (${(rule.criteria?.allowed || []).length} values)`
                        : `${rule.rule_type} ${rule.criteria?.min ?? ''}${rule.criteria?.max != null ? `–${rule.criteria.max}` : ''}`.trim();
                    rowEl.textContent = `${summary} @ ${cellAddress(Number(rule.row_start), Number(rule.column_start))}:${cellAddress(Math.max(0, Number(rule.row_end) - 1), Math.max(0, Number(rule.column_end) - 1))}`;
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'btn btn-danger btn-sm';
                    remove.textContent = 'Delete';
                    remove.addEventListener('click', async () => {
                        const del = await deleteSumValidation(state.workbookId, state.activeSheetId, rule.id);
                        if (del?.error) {
                            window.showToast(`Could not delete validation: ${del.error.message || 'request failed'}`, 'error');
                            return;
                        }
                        await refresh();
                        await api.loadViewport();
                        api.setStatus('Validation rule removed', 'success');
                    });
                    rowEl.appendChild(remove);
                    listEl.appendChild(rowEl);
                });
            };
            void refresh();

            const typeToggle = () => {
                const type = ruleType.value;
                const numeric = type === 'whole' || type === 'decimal' || type === 'length' || type === 'date';
                operator.style.display = numeric ? '' : 'none';
                minInput.parentElement.style.display = numeric ? '' : 'none';
                maxInput.parentElement.style.display = (numeric && operator.value === 'between') ? '' : 'none';
                listInput.parentElement.style.display = type === 'list' ? '' : 'none';
                enumInput.parentElement.style.display = type === 'list' ? '' : 'none';
            };
            ruleType.addEventListener('change', typeToggle);
            operator.addEventListener('change', typeToggle);
            typeToggle();

            panel.querySelector('.val-add').addEventListener('click', async () => {
                const type = ruleType.value;
                const parts = String(rangeInput.value || '').split(':');
                const start = parseCellAddress(parts[0]) || { row: 0, column: 0 };
                const end = parseCellAddress(parts[1] || parts[0]) || start;
                const criteria = readCriteria();
                const issues = validationFormIssues({ type, criteria, rangeText: rangeInput.value });
                if (issues.length) {
                    formError.textContent = issues.join(' ');
                    formError.classList.add('has-issues');
                    flagFieldError(issueFieldId(issues[0]), VAL_ERROR_ID, issues.join(' '));
                    return;
                }
                const payload = {
                    rule_type: type,
                    row_start: Math.min(start.row, end.row),
                    row_end: Math.max(start.row, end.row) + 1,
                    column_start: Math.min(start.column, end.column),
                    column_end: Math.max(start.column, end.column) + 1,
                    criteria,
                    allow_blank: true,
                    message: messageInput.value.trim() || null,
                };
                const result = await setSumValidation(state.workbookId, state.activeSheetId, payload);
                if (result?.error) {
                    window.showToast(`Could not add validation: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                await refresh();
                renderFormError();
                await api.loadViewport();
                api.setStatus('Validation rule added', 'success');
            });
        }

    Object.assign(api, { openFormatRulesPanel, toggleFreeze, sortSelection, autoFitColumns, openValidationPanel });
}
