/** What-if analysis: named ranges, scenarios, goal seek, solver, data tables, print layout. */

import { cellAddress, columnLabel, createIcon, displayValue, filterOperatorOptionsHtml, parseCellAddress } from './helpers.js';
import { deleteSumFeature, listSumFeatures, sortSumRange } from '../../../../api/sum.js';
import { validateNamedRange, validateScenario } from '../presets.js';
import { goalSeek, minimize } from '../solver.js';
import { oneVariableDataTable, twoVariableDataTable, parseValueList } from '../datatables.js';
import { openSafePrintWindow } from '../../../../ui/safe-popup.js';
import { clearFieldError, flagFieldError } from '../../../../app/form-field-errors.js';
// HTML escaping here must come from the statically imported, immutable helper.
// The old code read the mutable `window.escapeHtml` bridge, which DOM
// clobbering or another script can replace with an identity function; both the
// sort/filter header <option>s and the print document (written into a
// same-origin popup via document.write) embed untrusted, shared-sheet content,
// so a clobbered bridge turns either sink into stored XSS.
import { escapeHtml } from '../../../../ui/sanitize.js';

/** True when a single cell value satisfies one filter criterion. */
export function filterMatches(value, criterion) {
    const operator = criterion?.operator;
    const text = value == null ? '' : String(value);
    const needle = String(criterion?.value ?? '');
    if (operator === 'is_empty') return text.trim() === '';
    if (operator === 'is_not_empty') return text.trim() !== '';
    if (operator === 'contains') return text.toLowerCase().includes(needle.toLowerCase());
    if (operator === 'not_contains') return !text.toLowerCase().includes(needle.toLowerCase());
    const number = Number(text);
    const target = Number(needle);
    const numeric = text.trim() !== '' && needle.trim() !== ''
        && Number.isFinite(number) && Number.isFinite(target);
    if (operator === 'eq') return numeric ? number === target : text === needle;
    if (operator === 'neq') return numeric ? number !== target : text !== needle;
    if (!numeric) return false;
    if (operator === 'gt') return number > target;
    if (operator === 'gte') return number >= target;
    if (operator === 'lt') return number < target;
    if (operator === 'lte') return number <= target;
    // Unknown operators do not remove rows from the preview.
    return true;
}

/**
 * Apply a filter/sort configuration to a header-first grid without mutating
 * the source. Used for the builder's live preview; the authoritative filter
 * and sort still run on the server when Apply is pressed.
 */
export function buildSortFilterPreview(grid, config = {}) {
    const source = Array.isArray(grid) ? grid : [];
    const headers = source.length ? source[0] : [];
    const data = source.slice(1);
    const filters = Array.isArray(config.filters) ? config.filters : [];
    const sorts = Array.isArray(config.sorts) ? config.sorts : [];
    const rows = data.filter((row) => filters.every((criterion) => (
        filterMatches(row[Number(criterion.column)], criterion)
    )));
    if (sorts.length) {
        rows.sort((rowA, rowB) => {
            for (const sort of sorts) {
                const column = Number(sort.column);
                const left = rowA[column];
                const right = rowB[column];
                const leftNumber = Number(left);
                const rightNumber = Number(right);
                const numeric = left !== '' && right !== ''
                    && Number.isFinite(leftNumber) && Number.isFinite(rightNumber);
                let order = numeric
                    ? leftNumber - rightNumber
                    : String(left ?? '').localeCompare(String(right ?? ''));
                if (sort.direction === 'desc') order = -order;
                if (order !== 0) return order;
            }
            return 0;
        });
    }
    return { headers, rows, total: data.length, hidden: data.length - rows.length };
}


/**
 * Split a header-first grid into print pages. Pages are ordered top-to-bottom,
 * then left-to-right; each new row band can repeat the header row. Hidden
 * rows/columns are removed by the caller before this runs.
 */
export function paginateGrid(grid, options = {}) {
    const rowsPerPage = Math.max(1, Math.floor(Number(options.rowsPerPage) || 20));
    const colsPerPage = Math.max(1, Math.floor(Number(options.colsPerPage) || 8));
    const source = Array.isArray(grid) ? grid : [];
    const rowCount = source.length;
    const colCount = source.reduce((max, row) => Math.max(max, row.length), 0);
    const pages = [];
    for (let rowStart = 0; rowStart < rowCount; rowStart += rowsPerPage) {
        for (let colStart = 0; colStart < colCount; colStart += colsPerPage) {
            const rows = [];
            const repeat = Boolean(options.headerRow) && rowStart > 0 && source.length > 0;
            if (repeat) rows.push(source[0].slice(colStart, colStart + colsPerPage));
            // A repeated header consumes one of the band's row slots.
            const bandRows = repeat ? Math.max(1, rowsPerPage - 1) : rowsPerPage;
            for (let r = rowStart; r < Math.min(rowStart + bandRows, rowCount); r += 1) {
                rows.push(source[r].slice(colStart, colStart + colsPerPage));
            }
            pages.push({ rows, rowStart, colStart });
        }
    }
    return { pages, pageCount: pages.length };
}

/** Clamp a user-entered print scale to a sane, whole-number percentage. */
export function clampPrintScale(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 100;
    return Math.max(10, Math.min(200, Math.round(number)));
}

/**
 * Build the standalone print document. The caller supplies only pages that
 * were derived from the bounded used range, so neither the DOM nor the PDF
 * pipeline ever sees an unbounded sheet.
 */
export function buildPrintDocument({
    title = '', pageSize = 'A4', orientation = 'portrait', marginMm = 0,
    scale = 100, header = '', pages = [], footerFor = () => '',
} = {}) {
    // Never route escaping through `window.escapeHtml`: that bridge is
    // replaceable at runtime, and these strings are written verbatim into a
    // fresh same-origin document with document.write(). A clobbered identity
    // function would let a shared cell/header/title inject live markup there.
    const esc = (value) => escapeHtml(value == null ? '' : value);
    // Page setup is interpolated into a <style> block in that same document.
    // Restrict it to the values the print form can actually produce so a
    // crafted `</style>`/CSS payload can never break out of the stylesheet.
    const PRINT_PAGE_SIZES = new Set(['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid']);
    const safeSize = PRINT_PAGE_SIZES.has(String(pageSize)) ? String(pageSize) : 'A4';
    const safeOrientation = orientation === 'landscape' ? 'landscape' : 'portrait';
    const rawMargin = Number(marginMm);
    const safeMargin = Number.isFinite(rawMargin)
        ? Math.max(0, Math.min(100, rawMargin))
        : 0;
    const safeScale = clampPrintScale(scale);
    const sections = pages.map((page, index) => `
            <section class="print-page" aria-label="Print page ${index + 1}">
                <header>${esc(header || title)}</header>
                <table aria-label="Print table">${page.rows.map((row, rowIndex) => `<tr>${row.map((value) => rowIndex === 0 ? `<th scope="col">${esc(value == null ? '' : value)}</th>` : `<td>${esc(value == null ? '' : value)}</td>`).join('')}</tr>`).join('')}</table>
                <footer>${esc(footerFor(index + 1))}</footer>
            </section>`).join('');
    return `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page { size: ${safeSize} ${safeOrientation}; margin: ${safeMargin}mm; }
body { font-family: system-ui, sans-serif; margin: 0; }
.print-page { break-after: page; page-break-after: always; padding: 4mm; }
.print-page:last-child { break-after: auto; page-break-after: auto; }
.print-scale { transform: scale(${safeScale / 100}); transform-origin: top left; width: ${10000 / safeScale}%; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #d1d5db; padding: 4px 6px; font-size: 12px; white-space: pre; }
header, footer { font-size: 11px; color: #555; padding: 4px 0; }
</style></head><body><main><div class="print-scale">${sections}</div></main>
<script>window.onload = function () { window.print(); }</script>
</body></html>`;
}

// Validation failures in the named-range and scenario forms used to be
// toast-only: the offending control was never flagged, had no linked message
// and kept focus on the Add/Capture button. Route field-mappable failures
// through the shared form-field-errors helper (flag + aria-describedby +
// assertive alert + focus + clear on correction); keep the toast for parity.
// Ids are unique per panel instance because several data panels can be open.
let nextDataFormId = 0;
function dataFormIds(prefix) {
    nextDataFormId += 1;
    const suffix = nextDataFormId;
    return {
        name: `plexisum-${prefix}-name-${suffix}`,
        range: `plexisum-${prefix}-range-${suffix}`,
        error: `plexisum-${prefix}-error-${suffix}`,
    };
}

function addFormError(form, id) {
    const error = document.createElement('small');
    error.id = id;
    error.className = 'plexisum-grant-form-error';
    form.appendChild(error);
    return error;
}

export function installDataPanels(ctx) {
    const { state, api } = ctx;

    function openDataHubPanel() {
    const { body } = api.makePanel('Data tools');
    const actions = [
        { label: 'Goal Seek', icon: 'target', hint: 'Find the input that makes a formula reach a target value.', open: api.openGoalSeekPanel },
        { label: 'Solver', icon: 'function', hint: 'Minimize or maximize a formula by changing several input cells.', open: api.openSolverPanel },
        { label: 'Data Table', icon: 'table', hint: 'One- or two-variable what-if table.', open: api.openDataTablePanel },
        { label: 'Sort & Filter', icon: 'sort', hint: 'Build sort and filter criteria with a live preview.', open: () => void api.openSortFilterPanel() },
        { label: 'Scenarios', icon: 'stack', hint: 'Save and switch between what-if cell snapshots.', open: () => void api.openScenariosPanel() },
        { label: 'Named Ranges', icon: 'tag', hint: 'Name a range and use it in formulas.', open: () => void api.openNamedRangesPanel() },
        { label: 'Print Layout', icon: 'printer', hint: 'Paper size, orientation, margins, and print preview.', open: api.openPrintPanel },
    ];
    const grid = document.createElement('div');
    grid.className = 'plexisum-datahub-grid';
    for (const action of actions) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisum-datahub-card';
        const icon = createIcon(action.icon);
        const name = document.createElement('strong');
        name.textContent = action.label;
        const hint = document.createElement('span');
        hint.textContent = action.hint;
        card.append(icon, name, hint);
        card.addEventListener('click', () => {
            const open = action.open;
            if (typeof open === 'function') open();
        });
        grid.appendChild(card);
    }
    body.appendChild(grid);
    }

    async function openNamedRangesPanel() {
    const { body } = api.makePanel('Named ranges');
    const form = document.createElement('div');
    form.className = 'plexisum-grant-form';
    const name = document.createElement('input');
    name.type = 'text';
    name.placeholder = 'Name (e.g. Sales)';
    name.setAttribute('aria-label', 'Named range name');
    const range = document.createElement('input');
    range.type = 'text';
    range.placeholder = 'Range (e.g. A1:B10)';
    range.setAttribute('aria-label', 'Named range reference');
    const ids = dataFormIds('named-range');
    name.id = ids.name;
    range.id = ids.range;
    addFormError(form, ids.error);
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn btn-primary btn-sm';
    add.textContent = 'Add';
    add.addEventListener('click', async () => {
        const validated = validateNamedRange(name.value, range.value);
        if (validated.error) {
            const offendingId = validated.error.startsWith('Names must') ? ids.name : ids.range;
            flagFieldError(offendingId, ids.error, validated.error);
            window.showToast(validated.error, 'warning');
            return;
        }
        clearFieldError(ids.name, ids.error);
        clearFieldError(ids.range, ids.error);
        await api.saveFeature('named_range', { name: validated.name, range: validated.range });
        name.value = '';
        range.value = '';
        await api.refreshNamedRanges();
        api.renderNamedRangeList(list);
    });
    form.append(name, range, add);
    body.appendChild(form);
    const list = document.createElement('ul');
    list.className = 'plexisum-grant-list';
    body.appendChild(list);
    api.renderNamedRangeList(list);
    }

    async function renderNamedRangeList(list) {
    list.innerHTML = '';
    const result = await listSumFeatures(state.workbookId);
    const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
    const named = features.filter((f) => f.feature_type === 'named_range');
    if (!named.length) {
        const empty = document.createElement('li');
        empty.textContent = 'No named ranges yet.';
        list.appendChild(empty);
        return;
    }
    for (const feature of named) {
        const item = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${feature.definition?.name || '?'} → ${feature.definition?.range || '?'}`;
        item.appendChild(label);
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-danger btn-sm';
        del.textContent = 'Delete';
        del.addEventListener('click', async () => {
            const res = await deleteSumFeature(state.workbookId, feature.id);
            if (res?.error) {
                window.showToast(`Could not delete: ${res.error.message || 'request failed'}`, 'error');
                return;
            }
            window.showToast('Named range deleted', 'success');
            await api.refreshNamedRanges();
            api.renderNamedRangeList(list);
        });
        item.appendChild(del);
        list.appendChild(item);
    }
    }

    async function openScenariosPanel() {
    const { body } = api.makePanel('Scenarios');
    const form = document.createElement('div');
    form.className = 'plexisum-grant-form';
    const name = document.createElement('input');
    name.type = 'text';
    name.placeholder = 'Scenario name';
    name.setAttribute('aria-label', 'Scenario name');
    const ids = dataFormIds('scenario');
    name.id = ids.name;
    addFormError(form, ids.error);
    const capture = document.createElement('button');
    capture.type = 'button';
    capture.className = 'btn btn-primary btn-sm';
    capture.textContent = 'Capture selection';
    capture.addEventListener('click', async () => {
    const { data, rowStart, columnStart } = api.readRangeData();
        const cells = [];
        for (let r = 0; r < data.length; r += 1) {
            for (let c = 0; c < data[r].length; c += 1) {
                const value = data[r][c];
                if (value === '') continue;
                cells.push({ row: rowStart + r, column: columnStart + c, value });
            }
        }
        const validated = validateScenario(name.value, cells);
        if (validated.error) {
            // A bad name maps to a control; selection-level failures (no cells,
            // too many cells) have no single control to flag.
            if (validated.error.startsWith('Scenario name')) {
                flagFieldError(ids.name, ids.error, validated.error);
            }
            window.showToast(validated.error, 'warning');
            return;
        }
        clearFieldError(ids.name, ids.error);
        await api.saveFeature('scenario', { name: validated.name, cells: validated.cells });
        name.value = '';
        api.renderScenarioList(list);
    });
    form.append(name, capture);
    body.appendChild(form);
    const list = document.createElement('ul');
    list.className = 'plexisum-grant-list';
    body.appendChild(list);
    api.renderScenarioList(list);
    }

    async function renderScenarioList(list) {
    list.innerHTML = '';
    const result = await listSumFeatures(state.workbookId);
    const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
    const scenarios = features.filter((f) => f.feature_type === 'scenario');
    if (!scenarios.length) {
        const empty = document.createElement('li');
        empty.textContent = 'No scenarios yet. Select input cells and capture them.';
        list.appendChild(empty);
        return;
    }
    for (const feature of scenarios) {
        const item = document.createElement('li');
        const label = document.createElement('span');
        const cells = feature.definition?.cells || [];
        label.textContent = `${feature.definition?.name || '?'} · ${cells.length} cell${cells.length === 1 ? '' : 's'}`;
        item.appendChild(label);
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'btn btn-secondary btn-sm';
        apply.textContent = 'Apply';
        apply.addEventListener('click', async () => {
            await api.applyCellValues(cells);
            window.showToast(`Scenario "${feature.definition?.name}" applied`, 'success');
        });
        item.appendChild(apply);
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-danger btn-sm';
        del.textContent = 'Delete';
        del.addEventListener('click', async () => {
            const res = await deleteSumFeature(state.workbookId, feature.id);
            if (res?.error) {
                window.showToast(`Could not delete: ${res.error.message || 'request failed'}`, 'error');
                return;
            }
            window.showToast('Scenario deleted', 'success');
            api.renderScenarioList(list);
        });
        item.appendChild(del);
        list.appendChild(item);
    }
    }

    function openGoalSeekPanel() {
    const { body } = api.makePanel('Goal Seek');
    const setCell = document.createElement('input');
    setCell.type = 'text';
    setCell.placeholder = 'Set cell (formula)';
    setCell.setAttribute('aria-label', 'Set cell');
    setCell.value = cellAddress(state.selectedRow, state.selectedColumn);
    const toValue = document.createElement('input');
    toValue.type = 'number';
    toValue.step = 'any';
    toValue.placeholder = 'To value';
    toValue.setAttribute('aria-label', 'Target value');
    toValue.value = '0';
    const byCell = document.createElement('input');
    byCell.type = 'text';
    byCell.placeholder = 'By changing cell';
    byCell.setAttribute('aria-label', 'By changing cell');
    const run = document.createElement('button');
    run.type = 'button';
    run.className = 'btn btn-primary btn-sm';
    run.textContent = 'Goal Seek';
    const stage = document.createElement('div');
    stage.className = 'plexisum-solver-stage';
    // The stage is rewritten with a failure reason or a computed result on
    // every run. Keep ONE polite status region mounted before the first run
    // so AT hears each outcome; the writes below compare text first so an
    // identical re-run cannot re-announce stale copy.
    const outcome = document.createElement('p');
    outcome.className = 'plexisum-panel-hint';
    outcome.setAttribute('role', 'status');
    outcome.setAttribute('aria-live', 'polite');
    outcome.setAttribute('aria-atomic', 'true');
    stage.appendChild(outcome);
    body.append(setCell, toValue, byCell, run, stage);

    let lastResult = null;
    run.addEventListener('click', () => {
        const targetInfo = api.formulaAtAddress(setCell.value);
        if (targetInfo.error) {
            window.showToast(targetInfo.error, 'warning');
            return;
        }
        const inputAddr = parseCellAddress(byCell.value);
        if (!inputAddr) {
            window.showToast('Enter a valid "by changing cell" address.', 'warning');
            return;
        }
        const inputKey = api.cellKey(inputAddr.row, inputAddr.column);
        const current = state.cells.get(inputKey);
        const guess = Number(displayValue(current));
        const fn = (x) => api.evaluateFormulaWithSubstitutions(
            targetInfo.formula,
            new Map([[inputKey, x]]),
        );
        const result = goalSeek({
            fn,
            target: Number(toValue.value),
            guess: Number.isFinite(guess) ? guess : 0,
        });
        if (result.error) {
            stage.replaceChildren(outcome);
            if (outcome.textContent !== result.error) outcome.textContent = result.error;
            lastResult = null;
            return;
        }
        lastResult = { ...result, inputRow: inputAddr.row, inputColumn: inputAddr.column };
        stage.replaceChildren(outcome);
        const summaryText = `${byCell.value} → ${Number(result.value).toPrecision(12)} · result ${Number(result.residual + Number(toValue.value)).toPrecision(12)} · ${result.iterations} iteration${result.iterations === 1 ? '' : 's'}`;
        if (outcome.textContent !== summaryText) outcome.textContent = summaryText;
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'btn btn-secondary btn-sm';
        apply.textContent = 'Apply value';
        apply.addEventListener('click', () => {
            void api.commitCell(lastResult.inputRow, lastResult.inputColumn, String(lastResult.value));
        });
        stage.appendChild(apply);
    });
    }

    function openSolverPanel() {
    const { body } = api.makePanel('Solver');
    const objectiveCell = document.createElement('input');
    objectiveCell.type = 'text';
    objectiveCell.placeholder = 'Objective cell (formula)';
    objectiveCell.setAttribute('aria-label', 'Objective cell');
    objectiveCell.value = cellAddress(state.selectedRow, state.selectedColumn);
    const direction = document.createElement('select');
    direction.setAttribute('aria-label', 'Optimize direction');
    direction.innerHTML = '<option value="min">Minimize</option><option value="max">Maximize</option>';
    const variables = document.createElement('input');
    variables.type = 'text';
    variables.placeholder = 'Variable cells (comma separated, e.g. B1, B2)';
    variables.setAttribute('aria-label', 'Variable cells');
    const lower = document.createElement('input');
    lower.type = 'text';
    lower.placeholder = 'Lower bounds (optional, comma separated)';
    lower.setAttribute('aria-label', 'Lower bounds');
    const upper = document.createElement('input');
    upper.type = 'text';
    upper.placeholder = 'Upper bounds (optional, comma separated)';
    upper.setAttribute('aria-label', 'Upper bounds');
    const run = document.createElement('button');
    run.type = 'button';
    run.className = 'btn btn-primary btn-sm';
    run.textContent = 'Solve';
    const stage = document.createElement('div');
    stage.className = 'plexisum-solver-stage';
    // The stage is rewritten with a failure reason or a computed result on
    // every run. Keep ONE polite status region mounted before the first run
    // so AT hears each outcome; the writes below compare text first so an
    // identical re-run cannot re-announce stale copy.
    const outcome = document.createElement('p');
    outcome.className = 'plexisum-panel-hint';
    outcome.setAttribute('role', 'status');
    outcome.setAttribute('aria-live', 'polite');
    outcome.setAttribute('aria-atomic', 'true');
    stage.appendChild(outcome);
    body.append(objectiveCell, direction, variables, lower, upper, run, stage);

    let lastResult = null;
    run.addEventListener('click', () => {
        const targetInfo = api.formulaAtAddress(objectiveCell.value);
        if (targetInfo.error) {
            window.showToast(targetInfo.error, 'warning');
            return;
        }
        const variableAddrs = variables.value.split(',').map((v) => v.trim()).filter(Boolean).map(parseCellAddress);
        if (!variableAddrs.length || variableAddrs.some((a) => !a)) {
            window.showToast('Enter at least one valid variable cell.', 'warning');
            return;
        }
        const keys = variableAddrs.map((a) => api.cellKey(a.row, a.column));
        const parseBounds = (text) => {
            const vals = text.split(',').map((v) => Number(v.trim())).filter((v) => Number.isFinite(v));
            return vals.length === keys.length ? vals : undefined;
        };
        const maximize = direction.value === 'max';
        const evaluateAt = (x) => {
            const subs = new Map(keys.map((key, i) => [key, x[i]]));
            const value = Number(api.evaluateFormulaWithSubstitutions(targetInfo.formula, subs));
            return maximize ? -value : value;
        };
        const initial = keys.map((key) => {
            const cell = state.cells.get(key);
            const value = Number(displayValue(cell));
            return Number.isFinite(value) ? value : 0;
        });
        const result = minimize({
            objective: evaluateAt,
            initial,
            lower: parseBounds(lower.value),
            upper: parseBounds(upper.value),
        });
        if (result.error) {
            stage.replaceChildren(outcome);
            if (outcome.textContent !== result.error) outcome.textContent = result.error;
            return;
        }
        lastResult = { ...result, variableAddrs, maximize };
        stage.replaceChildren(outcome);
        const best = maximize ? -result.value : result.value;
        const summaryText = `${maximize ? 'Maximum' : 'Minimum'} ${Number(best).toPrecision(12)} after ${result.iterations} iteration${result.iterations === 1 ? '' : 's'}`;
        if (outcome.textContent !== summaryText) outcome.textContent = summaryText;
        const list = document.createElement('ul');
        list.className = 'plexisum-grant-list';
        result.point.forEach((value, i) => {
            const item = document.createElement('li');
            item.textContent = `${variables.value.split(',').map((v) => v.trim())[i]} = ${Number(value).toPrecision(12)}`;
            list.appendChild(item);
        });
        stage.appendChild(list);
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'btn btn-secondary btn-sm';
        apply.textContent = 'Apply values';
        apply.addEventListener('click', () => {
            const cells = lastResult.variableAddrs.map((addr, i) => ({
                row: addr.row,
                column: addr.column,
                value: lastResult.point[i],
            }));
            void api.applyCellValues(cells, { literal: true });
        });
        stage.appendChild(apply);
    });
    }

    function openDataTablePanel() {
    const { body } = api.makePanel('Data table');
    const mode = document.createElement('select');
    mode.setAttribute('aria-label', 'Data table type');
    mode.innerHTML = '<option value="one">One variable</option><option value="two">Two variables</option>';
    const formulaCell = document.createElement('input');
    formulaCell.type = 'text';
    formulaCell.placeholder = 'Formula cell';
    formulaCell.setAttribute('aria-label', 'Formula cell');
    formulaCell.value = cellAddress(state.selectedRow, state.selectedColumn);
    const inputCell = document.createElement('input');
    inputCell.type = 'text';
    inputCell.placeholder = 'Input cell';
    inputCell.setAttribute('aria-label', 'Input cell');
    const rowInput = document.createElement('input');
    rowInput.type = 'text';
    rowInput.placeholder = 'Row input cell';
    rowInput.setAttribute('aria-label', 'Row input cell');
    const colInput = document.createElement('input');
    colInput.type = 'text';
    colInput.placeholder = 'Column input cell';
    colInput.setAttribute('aria-label', 'Column input cell');
    const values = document.createElement('textarea');
    values.placeholder = 'Values (comma or line separated)';
    values.setAttribute('aria-label', 'Input values');
    const run = document.createElement('button');
    run.type = 'button';
    run.className = 'btn btn-primary btn-sm';
    run.textContent = 'Compute';
    const stage = document.createElement('div');
    stage.className = 'plexisum-data-table-stage';
    // The stage is rewritten with a failure reason or a computed result on
    // every run. Keep ONE polite status region mounted before the first run
    // so AT hears each outcome; the writes below compare text first so an
    // identical re-run cannot re-announce stale copy.
    const outcome = document.createElement('p');
    outcome.className = 'plexisum-panel-hint';
    outcome.setAttribute('role', 'status');
    outcome.setAttribute('aria-live', 'polite');
    outcome.setAttribute('aria-atomic', 'true');
    stage.appendChild(outcome);
    body.append(mode, formulaCell, inputCell, rowInput, colInput, values, run, stage);

    const syncVisibility = () => {
        const two = mode.value === 'two';
        inputCell.style.display = two ? 'none' : '';
        rowInput.style.display = two ? '' : 'none';
        colInput.style.display = two ? '' : 'none';
    };
    mode.addEventListener('change', syncVisibility);
    syncVisibility();

    let _lastGrid = null;
    run.addEventListener('click', () => {
        const targetInfo = api.formulaAtAddress(formulaCell.value);
        if (targetInfo.error) {
            window.showToast(targetInfo.error, 'warning');
            return;
        }
        const valueList = parseValueList(values.value);
        if (!valueList.length) {
            window.showToast('Enter at least one numeric value.', 'warning');
            return;
        }
        let result;
        if (mode.value === 'one') {
            const addr = parseCellAddress(inputCell.value);
            if (!addr) {
                window.showToast('Enter a valid input cell.', 'warning');
                return;
            }
            const key = api.cellKey(addr.row, addr.column);
            result = oneVariableDataTable({
                formula: targetInfo.formula,
                inputCell: inputCell.value,
                values: valueList,
                evaluate: (value) => api.evaluateFormulaWithSubstitutions(
                    targetInfo.formula,
                    new Map([[key, value]]),
                ),
            });
        } else {
            const rowAddr = parseCellAddress(rowInput.value);
            const colAddr = parseCellAddress(colInput.value);
            if (!rowAddr || !colAddr) {
                window.showToast('Enter valid row and column input cells.', 'warning');
                return;
            }
            const rowKey = api.cellKey(rowAddr.row, rowAddr.column);
            const colKey = api.cellKey(colAddr.row, colAddr.column);
            result = twoVariableDataTable({
                formula: targetInfo.formula,
                rowInput: rowInput.value,
                rowValues: valueList,
                columnInput: colInput.value,
                columnValues: valueList,
                evaluate: (rowValue, colValue) => api.evaluateFormulaWithSubstitutions(
                    targetInfo.formula,
                    new Map([[rowKey, rowValue], [colKey, colValue]]),
                ),
            });
        }
        if (result.error) {
            stage.replaceChildren(outcome);
            if (outcome.textContent !== result.error) outcome.textContent = result.error;
    _lastGrid = null;
            return;
        }
        const grid = result.headers ? [result.headers, ...result.rows] : result.rows;
        _lastGrid = grid;
        outcome.textContent = '';
        stage.replaceChildren(outcome, api.renderTable(grid));
        const insert = document.createElement('button');
        insert.type = 'button';
        insert.className = 'btn btn-secondary btn-sm';
        insert.textContent = 'Insert results at…';
        insert.addEventListener('click', async () => {
            // Pick the anchor on the grid instead of through a blocking
            // window.prompt. The picker returns a validated A1 address (or
            // null when cancelled), so no separate parse/toast path is needed.
            const topLeft = await api.showCellPicker({
                title: 'Insert results at…',
                message: 'Choose the top-left cell for the computed table.',
                value: cellAddress(targetInfo.row + 1, targetInfo.column),
                confirmLabel: 'Insert here',
            });
            if (!topLeft) return;
            const anchor = parseCellAddress(topLeft);
            if (!anchor) {
                window.showToast('Enter a valid cell address.', 'warning');
                return;
            }
            const cells = [];
            for (let r = 0; r < grid.length; r += 1) {
                for (let c = 0; c < grid[r].length; c += 1) {
                    cells.push({ row: anchor.row + r, column: anchor.column + c, value: grid[r][c] });
                }
            }
            void api.applyCellValues(cells, { literal: true });
        });
        stage.appendChild(insert);
    });
    }

    function openSortFilterPanel() {
    const { body } = api.makePanel('Sort & filter');
    const { data } = api.readRangeData();
    const source = data.length ? data : [[]];
    const headers = source[0].map((header, index) => String(header || columnLabel(index)));
    const builder = {
        filters: (Array.isArray(state.filters) ? state.filters : []).map((f) => ({ ...f })),
        sorts: [],
    };

    const hint = document.createElement('p');
    hint.className = 'plexisum-panel-hint';
    hint.textContent = 'Criteria are previewed locally, then applied to the sheet on the server.';
    body.appendChild(hint);

    const columnOptions = () => headers
        .map((header, index) => `<option value="${index}">${columnLabel(index)} — ${escapeHtml(header)}</option>`)
        .join('');

    // Filter builder -------------------------------------------------------
    const filterForm = document.createElement('div');
    filterForm.className = 'plexisum-builder-form';
    filterForm.innerHTML = `
        <select class="sf-filter-column" aria-label="Filter column">${columnOptions()}</select>
        <select class="sf-filter-operator" aria-label="Filter operator">
            ${filterOperatorOptionsHtml()}
        </select>
        <input class="sf-filter-value" type="text" placeholder="Match value" aria-label="Filter value">
        <button type="button" class="btn btn-secondary btn-sm sf-filter-add">Add filter</button>
    `;
    body.appendChild(filterForm);
    const filterList = document.createElement('div');
    filterList.className = 'plexisum-builder-criteria';
    body.appendChild(filterList);

    // Sort builder ---------------------------------------------------------
    const sortForm = document.createElement('div');
    sortForm.className = 'plexisum-builder-form';
    sortForm.innerHTML = `
        <select class="sf-sort-column" aria-label="Sort column">${columnOptions()}</select>
        <select class="sf-sort-direction" aria-label="Sort direction">
            <option value="asc">Ascending</option><option value="desc">Descending</option>
        </select>
        <button type="button" class="btn btn-secondary btn-sm sf-sort-add">Add sort</button>
    `;
    body.appendChild(sortForm);
    const sortList = document.createElement('div');
    sortList.className = 'plexisum-builder-criteria';
    body.appendChild(sortList);

    const summary = document.createElement('p');
    summary.className = 'plexisum-panel-hint';
    // "N of M rows shown" is a dynamic filter result count rewritten on every
    // filter/sort edit. Keep it as ONE polite status region mounted before
    // editing begins so AT observes each count change; the guard below stops
    // an identical preview from re-announcing stale text.
    summary.setAttribute('role', 'status');
    summary.setAttribute('aria-live', 'polite');
    summary.setAttribute('aria-atomic', 'true');
    body.appendChild(summary);
    const preview = document.createElement('div');
    preview.className = 'plexisum-builder-preview plexisum-pivot-stage';
    preview.setAttribute('tabindex', '0');
    preview.setAttribute('role', 'region');
    preview.setAttribute('aria-label', 'Sort and filter preview');
    body.appendChild(preview);

    const render = () => {
        filterList.innerHTML = '';
        builder.filters.forEach((criterion, index) => {
            const chip = document.createElement('span');
            chip.className = 'plexisum-builder-chip';
            chip.textContent = api.filterDescription(criterion);
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'icon-btn';
            // UX-45: name the concrete criterion, not a positional index,
            // so a screen-reader user knows which filter this removes.
            remove.setAttribute('aria-label', `Remove filter ${api.filterDescription(criterion)}`);
            remove.textContent = '×';
            remove.addEventListener('click', () => {
                const focusIndex = Math.min(index, builder.filters.length - 2);
                builder.filters.splice(index, 1);
                render();
                // render() replaces every chip node, including this button,
                // so explicitly restore focus to the neighbouring Remove
                // button (or Add filter once the last chip is gone).
                (filterList.querySelectorAll('button')[focusIndex]
                    || filterForm.querySelector('.sf-filter-add')).focus();
            });
            chip.appendChild(remove);
            filterList.appendChild(chip);
        });
        if (!builder.filters.length) {
            const empty = document.createElement('span');
            empty.className = 'plexisum-panel-empty';
            empty.textContent = 'No filters — all rows are shown.';
            filterList.appendChild(empty);
        }

        sortList.innerHTML = '';
        builder.sorts.forEach((sort, index) => {
            const chip = document.createElement('span');
            chip.className = 'plexisum-builder-chip';
            chip.textContent = `${columnLabel(sort.column)} ${sort.direction === 'desc' ? '↓' : '↑'}`;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'icon-btn';
            // UX-45: name the concrete sort; restore focus after the
            // re-render replaces the button that was just activated.
            remove.setAttribute('aria-label', `Remove sort ${columnLabel(sort.column)} ${sort.direction === 'desc' ? 'descending' : 'ascending'}`);
            remove.textContent = '×';
            remove.addEventListener('click', () => {
                const focusIndex = Math.min(index, builder.sorts.length - 2);
                builder.sorts.splice(index, 1);
                render();
                (sortList.querySelectorAll('button')[focusIndex]
                    || sortForm.querySelector('.sf-sort-add')).focus();
            });
            chip.appendChild(remove);
            sortList.appendChild(chip);
        });
        if (!builder.sorts.length) {
            const empty = document.createElement('span');
            empty.className = 'plexisum-panel-empty';
            empty.textContent = 'No sorts — original row order is kept.';
            sortList.appendChild(empty);
        }

        const result = buildSortFilterPreview(source, builder);
        const summaryText = `${result.rows.length} of ${result.total} rows shown${result.hidden ? ` · ${result.hidden} hidden` : ''}.`;
        if (summary.textContent !== summaryText) summary.textContent = summaryText;
        preview.replaceChildren(api.renderTable([result.headers, ...result.rows]));
    };

    filterForm.querySelector('.sf-filter-add').addEventListener('click', () => {
        const column = Number(filterForm.querySelector('.sf-filter-column').value);
        const operator = filterForm.querySelector('.sf-filter-operator').value;
        let value = filterForm.querySelector('.sf-filter-value').value;
        if (['gt', 'gte', 'lt', 'lte'].includes(operator) && value.trim() !== '' && Number.isFinite(Number(value))) {
            value = Number(value);
        }
        builder.filters = builder.filters
            .filter((c) => !(Number(c.column) === column && c.operator === operator))
            .concat({ column, operator, value });
        render();
    });
    sortForm.querySelector('.sf-sort-add').addEventListener('click', () => {
        const column = Number(sortForm.querySelector('.sf-sort-column').value);
        const direction = sortForm.querySelector('.sf-sort-direction').value;
        builder.sorts = builder.sorts.filter((s) => Number(s.column) !== column).concat({ column, direction });
        render();
    });

    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'btn btn-primary btn-sm';
    apply.textContent = 'Apply to sheet';
    apply.addEventListener('click', async () => {
        state.filters = builder.filters.map((f) => ({ ...f }));
        let error = null;
        if (builder.sorts.length) {
            const bounds = api.usedRange();
            for (let i = builder.sorts.length - 1; i >= 0; i -= 1) {
                const sort = builder.sorts[i];
                const result = await sortSumRange(state.workbookId, state.activeSheetId, {
                    column: sort.column,
                    start_row: bounds.minRow,
                    end_row: bounds.maxRow + 1,
                    direction: sort.direction,
                    base_revision: state.revision,
                });
                if (result?.error) {
                    error = result.error.message || 'request failed';
                    break;
                }
            }
        }
        if (error) {
            window.showToast(`Could not sort range: ${error}`, 'error');
            return;
        }
        api.setStatus('Sort & filter applied', 'success');
        await api.loadViewport();
    });
    body.appendChild(apply);
    render();
    }

    function openPrintPanel() {
    const { body } = api.makePanel('Print layout');
    const form = document.createElement('div');
    form.className = 'plexisum-grant-form';
    const size = document.createElement('select');
    size.setAttribute('aria-label', 'Paper size');
    size.innerHTML = ['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid']
        .map((s) => `<option value="${s}"${s === 'A4' ? ' selected' : ''}>${s}</option>`)
        .join('');
    const orientation = document.createElement('select');
    orientation.setAttribute('aria-label', 'Orientation');
    orientation.innerHTML = '<option value="portrait">Portrait</option><option value="landscape">Landscape</option>';
    const margins = document.createElement('input');
    margins.type = 'number';
    margins.min = '0';
    margins.value = '15';
    margins.setAttribute('aria-label', 'Margins (mm)');
    const scaleInput = document.createElement('input');
    scaleInput.type = 'number';
    scaleInput.min = '10';
    scaleInput.max = '200';
    scaleInput.value = '100';
    scaleInput.setAttribute('aria-label', 'Scale');
    const rowsPerPage = document.createElement('input');
    rowsPerPage.type = 'number';
    rowsPerPage.min = '1';
    rowsPerPage.value = '20';
    rowsPerPage.setAttribute('aria-label', 'Rows per page');
    const colsPerPage = document.createElement('input');
    colsPerPage.type = 'number';
    colsPerPage.min = '1';
    colsPerPage.value = '8';
    colsPerPage.setAttribute('aria-label', 'Columns per page');
    const headerText = document.createElement('input');
    headerText.type = 'text';
    headerText.placeholder = 'Page header';
    headerText.setAttribute('aria-label', 'Page header');
    const footerText = document.createElement('input');
    footerText.type = 'text';
    footerText.placeholder = 'Page footer (use {page} and {pages})';
    footerText.setAttribute('aria-label', 'Page footer');
    form.append(size, orientation, margins, scaleInput, rowsPerPage, colsPerPage, headerText, footerText);
    body.appendChild(form);

    const nav = document.createElement('div');
    nav.className = 'plexisum-print-nav';
    body.appendChild(nav);
    const preview = document.createElement('div');
    preview.className = 'plexisum-print-preview';
    // The print preview is a height-bounded scroll viewport (overflow:auto;
    // max-height:280px). Off-screen page content is reachable only by
    // scrolling, so make the region keyboard-focusable and give it an
    // accessible name for assistive tech.
    preview.setAttribute('tabindex', '0');
    preview.setAttribute('role', 'region');
    preview.setAttribute('aria-label', 'Print preview');
    body.appendChild(preview);

    const hiddenRows = state.hiddenRows instanceof Set ? state.hiddenRows : new Set();
    const hiddenColumns = state.hiddenColumns instanceof Set ? state.hiddenColumns : new Set();
    const buildGrid = () => {
        const { minRow, maxRow, minCol, maxCol } = api.usedRange();
        const grid = [];
        for (let r = minRow; r <= maxRow; r += 1) {
            if (hiddenRows.has(r)) continue;
            const row = [];
            for (let c = minCol; c <= maxCol; c += 1) {
                if (hiddenColumns.has(c)) continue;
                const cell = state.cells.get(api.cellKey(r, c));
                row.push(cell ? displayValue(cell) : '');
            }
            grid.push(row);
        }
        return grid;
    };

    let pages = [];
    let pageIndex = 0;
    const footerFor = (number) => String(footerText.value || '')
        .replaceAll('{page}', String(number))
        .replaceAll('{pages}', String(pages.length));

    const makeNavButton = (label, ariaLabel, action) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary btn-sm';
        button.textContent = label;
        button.setAttribute('aria-label', ariaLabel);
        button.addEventListener('click', () => { action(); renderPage(); });
        return button;
    };
    const firstBtn = makeNavButton('«', 'First page', () => { pageIndex = 0; });
    const prevBtn = makeNavButton('‹', 'Previous page', () => { pageIndex -= 1; });
    const nextBtn = makeNavButton('›', 'Next page', () => { pageIndex += 1; });
    const lastBtn = makeNavButton('»', 'Last page', () => { pageIndex = pages.length - 1; });
    const pageLabel = document.createElement('strong');
    pageLabel.className = 'plexisum-print-page-label';
    pageLabel.setAttribute('aria-live', 'polite');
    nav.append(firstBtn, prevBtn, pageLabel, nextBtn, lastBtn);

    const renderPage = () => {
        const atStart = pageIndex === 0;
        const atEnd = pageIndex >= pages.length - 1;
        firstBtn.disabled = atStart;
        prevBtn.disabled = atStart;
        nextBtn.disabled = atEnd;
        lastBtn.disabled = atEnd;
        pageLabel.textContent = pages.length
            ? `Page ${pageIndex + 1} of ${pages.length}`
            : 'Page 0 of 0';

        preview.innerHTML = '';
        if (!pages.length) {
            const empty = document.createElement('p');
            empty.className = 'plexisum-panel-empty';
            empty.textContent = 'Nothing to print in the used range.';
            preview.appendChild(empty);
            return;
        }
        const sheet = document.createElement('div');
        sheet.className = 'plexisum-print-sheet';
        const head = document.createElement('div');
        head.className = 'plexisum-print-header';
        head.textContent = headerText.value || state.title;
        const foot = document.createElement('div');
        foot.className = 'plexisum-print-footer';
        foot.textContent = footerFor(pageIndex + 1);
        sheet.append(head, api.renderTable(pages[pageIndex].rows), foot);
        preview.appendChild(sheet);
    };

    const recompute = () => {
        const result = paginateGrid(buildGrid(), {
            rowsPerPage: rowsPerPage.value,
            colsPerPage: colsPerPage.value,
            headerRow: true,
        });
        pages = result.pages;
        if (pageIndex >= pages.length) pageIndex = Math.max(0, pages.length - 1);
        renderPage();
    };
    // recompute() re-runs the data-table engine; coalesce input events but keep
    // change (discrete commits) immediate.
    let recomputeTimer = null;
    const scheduleRecompute = () => {
        clearTimeout(recomputeTimer);
        recomputeTimer = setTimeout(recompute, 120);
    };
    form.addEventListener('input', scheduleRecompute);
    form.addEventListener('change', recompute);
    recompute();

    const print = document.createElement('button');
    print.type = 'button';
    print.className = 'btn btn-primary btn-sm';
    print.textContent = 'Print';
    print.addEventListener('click', () => {
        const pageSize = size.value;
        const orient = orientation.value;
        const marginMm = Number(margins.value) || 0;
        const documentHtml = buildPrintDocument({
            title: state.title,
            pageSize,
            orientation: orient,
            marginMm,
            scale: scaleInput.value,
            header: headerText.value || state.title,
            pages,
            footerFor,
        });
        const printWindow = openSafePrintWindow();
        if (!printWindow) {
            window.showToast('Pop-up blocked; allow pop-ups to print.', 'warning');
            return;
        }
        printWindow.document.write(documentHtml);
        printWindow.document.close();
    });

    const exportPdf = document.createElement('button');
    exportPdf.type = 'button';
    exportPdf.className = 'btn btn-secondary btn-sm';
    exportPdf.textContent = 'Export to PDF';
    exportPdf.setAttribute('aria-label', 'Export to PDF');
    exportPdf.addEventListener('click', () => {
        // The browser print pipeline renders the bounded, paginated used range;
        // choosing "Save as PDF" there produces the exported document.
        print.click();
        api.setStatus('Print dialog opened — choose Save as PDF', 'success');
    });
    body.append(print, exportPdf);
    }
    Object.assign(api, { openDataHubPanel, openNamedRangesPanel, renderNamedRangeList, openScenariosPanel, renderScenarioList, openGoalSeekPanel, openSolverPanel, openDataTablePanel, openSortFilterPanel, openPrintPanel });
}
