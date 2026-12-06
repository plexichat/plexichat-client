/** Comment threads, the sheet menu and column filters (with load-more). */

import { FILTER_OPERATORS, cellAddress, columnLabel, filterOperatorOptionsHtml } from './helpers.js';
import { addSumComment, deleteSumComment, deleteSumSheet, listSumComments, renameSumSheet, resolveSumComment, setSumFreeze } from '../../../../api/sum.js';
import { MAX_COLUMNS, MAX_ROWS, parseCellAddress } from './helpers.js';
import { flagFieldError, clearFieldError } from '../../../../app/form-field-errors.js';

/** Normalise an inline rename; empty and unchanged names are not submitted. */
export function normalizeSheetName(raw, current = '') {
    const name = String(raw ?? '').trim();
    if (!name) return { ok: false, reason: 'Sheet name cannot be empty.' };
    if (name === String(current ?? '').trim()) return { ok: false, reason: null };
    return { ok: true, name };
}

/**
 * Rename a sheet inline on its tab instead of through window.prompt. Enter or
 * blur commits, Escape cancels, focus returns to the tab and a failed save
 * restores the original label. When no tab element exists (e.g. a headless
 * render) the accessible api.showPrompt dialog is used as a fallback.
 *
 * @param {object} ctx - workspace context ({ state, root, api })
 * @param {object} sheet - the sheet being renamed
 * @param {object} [deps] - injectable rename function for tests
 */
export async function beginInlineSheetRename(ctx, sheet, { rename = renameSumSheet } = {}) {
    const { state, root, api } = ctx;
    const original = sheet.name || 'Sheet';
    const commitName = async (name) => {
        const result = await rename(state.workbookId, sheet.id, name);
        if (result?.error) {
            window.showToast(`Could not rename sheet: ${result.error.message || 'request failed'}`, 'error');
            return false;
        }
        const index = state.sheets.findIndex((candidate) => String(candidate.id) === String(sheet.id));
        if (index >= 0) state.sheets[index].name = name;
        api.setStatus('Sheet renamed', 'success');
        api.renderSheetTabs();
        return true;
    };

    const tabs = Array.from((root || document).querySelectorAll('.plexisum-sheet-tab'));
    const index = state.sheets.findIndex((candidate) => String(candidate.id) === String(sheet.id));
    const tab = index >= 0 ? tabs[index] : null;
    if (!tab) {
        const name = await api.showPrompt({
            title: 'Rename sheet', message: 'Enter a new name for the sheet.', value: original,
        });
        if (name == null) return false;
        const validated = normalizeSheetName(name, original);
        if (!validated.ok) {
            if (validated.reason) window.showToast(validated.reason, 'warning');
            return false;
        }
        return commitName(validated.name);
    }

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'plexisum-inline-rename';
    input.id = `plexisum-inline-sheet-rename-${sheet.id}`;
    input.value = original;
    input.setAttribute('aria-label', 'Rename sheet');
    // A rejected name used to be announced only as a toast: keep a visible,
    // assertive inline error tied to the editor so the failing field is
    // identified in text (WCAG 3.3.1 / 3.3.2 / 4.1.3).
    const errorId = `${input.id}-error`;
    const errorEl = document.createElement('small');
    errorEl.id = errorId;
    errorEl.className = 'plexisum-inline-rename-error';
    errorEl.setAttribute('role', 'alert');
    tab.classList.add('is-renaming');
    tab.style.display = 'none';
    tab.parentNode.insertBefore(input, tab);
    input.parentNode.insertBefore(errorEl, input.nextSibling);
    input.focus();
    input.select?.();

    return new Promise((resolve) => {
        let finished = false;
        const restore = () => {
            clearFieldError(input.id, errorId);
            errorEl.remove();
            input.remove();
            tab.classList.remove('is-renaming');
            tab.style.display = '';
            if (typeof tab.focus === 'function') tab.focus();
        };
        const finish = async (commit) => {
            if (finished) return;
            let nameToCommit = null;
            if (commit) {
                const validated = normalizeSheetName(input.value, original);
                if (!validated.ok) {
                    if (validated.reason) {
                        // Keep the editor open and link + announce + focus the
                        // message through the shared helper; it clears on the
                        // first correction.
                        flagFieldError(input.id, errorId, validated.reason);
                        return;
                    }
                } else {
                    clearFieldError(input.id, errorId);
                    nameToCommit = validated.name;
                }
            }
            finished = true;
            const ok = nameToCommit !== null ? await commitName(nameToCommit) : false;
            restore();
            resolve(ok);
        };
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                void finish(true);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                void finish(false);
            }
        });
        // Not a one-shot listener: after a corrected rejection the user can
        // commit by blurring again. `finished` guards the teardown blur.
        input.addEventListener('blur', () => {
            if (!finished) void finish(true);
        });
    });
}


/** Parse freeze-pane counts, clamping to the sheet's supported dimensions. */
export function parseFreezeInput(rows, columns) {
    const toCount = (value, max) => {
        const number = Number(String(value ?? '').trim());
        if (!Number.isFinite(number) || number < 0) return null;
        return Math.min(Math.floor(number), max);
    };
    const rowCount = toCount(rows, MAX_ROWS);
    const columnCount = toCount(columns, MAX_COLUMNS);
    if (rowCount == null || columnCount == null) {
        return { error: 'Enter non-negative row and column counts.' };
    }
    return { rows: rowCount, columns: columnCount };
}

/** Parse a 1-based hide spec like "3, 5-7" into 0-based indices. */
export function parseHideSpec(text, max = MAX_ROWS, { labels = false } = {}) {
    const indices = new Set();
    for (const part of String(text ?? '').split(',')) {
        const chunk = part.trim();
        if (!chunk) continue;
        // Column hides may use letters ("B") as well as 1-based numbers.
        if (labels && /^[A-Z]+$/i.test(chunk)) {
            const parsed = parseCellAddress(`${chunk}1`);
            if (!parsed || parsed.column + 1 > max) return { error: `${chunk} is out of bounds.` };
            indices.add(parsed.column);
            continue;
        }
        const range = /^(\d+)\s*-\s*(\d+)$/.exec(chunk);
        if (range) {
            const start = Number(range[1]);
            const end = Number(range[2]);
            if (start < 1 || end < start || end > max) return { error: `Range ${chunk} is out of bounds.` };
            for (let i = start; i <= end; i += 1) indices.add(i - 1);
        } else {
            const one = Number(chunk);
            if (!Number.isInteger(one) || one < 1 || one > max) return { error: `${chunk} is not a valid index.` };
            indices.add(one - 1);
        }
    }
    if (!indices.size) return { error: 'Enter a row or column number (e.g. 3 or 5-7).' };
    return { indices: Array.from(indices).sort((a, b) => a - b) };
}

/** Persist a freeze-pane change and refresh the viewport. */
export async function applyFreeze(ctx, rows, columns, { setFreeze = setSumFreeze } = {}) {
    const { state, api } = ctx;
    const result = await setFreeze(state.workbookId, state.activeSheetId, rows, columns);
    if (result?.error) {
        window.showToast(`Could not update freeze panes: ${result.error.message || 'request failed'}`, 'error');
        return false;
    }
    state.freeze = {
        freeze_rows: Number(result.freeze_rows) || 0,
        freeze_columns: Number(result.freeze_columns) || 0,
    };
    await api.loadViewport();
    api.setStatus(rows || columns ? 'Freeze panes updated' : 'Freeze panes cleared', 'success');
    return true;
}

export function installViewPanels(ctx) {
    const { state, root, api } = ctx;

    async function openCommentsPanel() {
            if (state.commentsPanel && document.contains(state.commentsPanel)) {
                state.commentsPanel.remove();
                state.commentsPanel = null;
                return;
            }
            const panel = document.createElement('div');
            panel.className = 'plexisum-panel';
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-label', 'Cell comments');
            panel.innerHTML = `
                <div class="plexisum-panel-head">
                    <strong role="heading" aria-level="2">Comments</strong>
                    <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
                </div>
                <div class="plexisum-panel-body">
                    <div class="plexisum-comment-cell"></div>
                    <div class="plexisum-comment-list"></div>
                    <hr>
                    <div class="plexisum-comment-form">
                        <textarea class="comment-body" rows="3" aria-label="Comment" placeholder="Write a comment…"></textarea>
                        <button type="button" class="btn btn-primary btn-sm comment-add">Add comment</button>
                    </div>
                </div>
            `;
            const close = panel.querySelector('.plexisum-panel-close');
            close.addEventListener('click', () => {
                panel.remove();
                state.commentsPanel = null;
            });
            root.appendChild(panel);
            state.commentsPanel = panel;
            // The Comments toolbar button that opens this side panel lives
            // outside it in DOM order, so focus used to stay on the trigger and
            // keyboard users could neither reach the panel nor dismiss it
            // without a long Tab tour. Land focus on the Close control on open.
            close.focus();

            const cellEl = panel.querySelector('.plexisum-comment-cell');
            const listEl = panel.querySelector('.plexisum-comment-list');
            const bodyInput = panel.querySelector('.comment-body');
            const cellLabel = () => `${cellAddress(state.selectedRow, state.selectedColumn)} — ${state.title}`;
            cellEl.textContent = `Comments on ${cellLabel()}`;

            const refresh = async () => {
                const result = await listSumComments(state.workbookId, state.activeSheetId, {
                    row: state.selectedRow,
                    column: state.selectedColumn,
                });
                if (result?.error) {
                    // Server error messages can echo author-controlled text (e.g.
                    // validation rule messages); render as text, never HTML.
                    const errorEl = document.createElement('div');
                    errorEl.className = 'plexisum-panel-error';
                    errorEl.setAttribute('role', 'alert');
                    errorEl.setAttribute('aria-live', 'assertive');
                    errorEl.textContent = result.error.message || 'Could not load comments';
                    listEl.innerHTML = '';
                    listEl.appendChild(errorEl);
                    return;
                }
                const comments = Array.isArray(result.items) ? result.items : [];
                listEl.innerHTML = '';
                if (!comments.length) {
                    const empty = document.createElement('div');
                    empty.className = 'plexisum-panel-empty';
                    empty.textContent = 'No comments on this cell.';
                    listEl.appendChild(empty);
                    return;
                }
                comments.forEach((comment) => {
                    const rowEl = document.createElement('div');
                    rowEl.className = `plexisum-comment-item${comment.resolved ? ' is-resolved' : ''}`;
                    const meta = document.createElement('div');
                    meta.className = 'plexisum-comment-meta';
                    meta.textContent = `#${comment.id} · ${comment.resolved ? 'resolved' : 'open'}`;
                    const body = document.createElement('div');
                    body.className = 'plexisum-comment-body';
                    body.textContent = comment.body;
                    const actions = document.createElement('div');
                    actions.className = 'plexisum-comment-actions';
                    const toggleResolve = document.createElement('button');
                    toggleResolve.type = 'button';
                    toggleResolve.className = 'btn btn-secondary btn-sm';
                    toggleResolve.textContent = comment.resolved ? 'Reopen' : 'Resolve';
                    toggleResolve.addEventListener('click', async () => {
                        const res = await resolveSumComment(state.workbookId, comment.id, !comment.resolved);
                        if (res?.error) {
                            window.showToast(`Could not update comment: ${res.error.message || 'request failed'}`, 'error');
                            return;
                        }
                        await refresh();
                    });
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'btn btn-danger btn-sm';
                    remove.textContent = 'Delete';
                    remove.addEventListener('click', async () => {
                        const del = await deleteSumComment(state.workbookId, comment.id);
                        if (del?.error) {
                            window.showToast(`Could not delete comment: ${del.error.message || 'request failed'}`, 'error');
                            return;
                        }
                        await refresh();
                    });
                    actions.appendChild(toggleResolve);
                    actions.appendChild(remove);
                    rowEl.appendChild(meta);
                    rowEl.appendChild(body);
                    rowEl.appendChild(actions);
                    listEl.appendChild(rowEl);
                });
            };
            void refresh();

            panel.querySelector('.comment-add').addEventListener('click', async () => {
                const body = bodyInput.value.trim();
                if (!body) {
                    window.showToast('Write a comment first', 'warning');
                    return;
                }
                const result = await addSumComment(state.workbookId, state.activeSheetId, {
                    row: state.selectedRow,
                    column: state.selectedColumn,
                    body,
                });
                if (result?.error) {
                    window.showToast(`Could not add comment: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                bodyInput.value = '';
                api.setStatus('Comment added', 'success');
                await refresh();
            });
        }

    function openSheetMenu(event, sheet) {
            event.preventDefault();
            const items = [];
            if (state.canEdit) {
                items.push({
                    label: 'Rename…',
                    action: () => api.beginInlineSheetRename(sheet),
                });
                items.push({
                    label: 'Freeze & hide…',
                    action: () => api.openViewControlsPanel(),
                });
                items.push({
                    label: 'Delete sheet',
                    disabled: state.sheets.length <= 1,
                    action: async () => {
                        if (state.sheets.length <= 1) {
                            window.showToast('A workbook must keep at least one sheet', 'warning');
                            return;
                        }
                        const result = await deleteSumSheet(state.workbookId, sheet.id);
                        if (result?.error) {
                            window.showToast(`Could not delete sheet: ${result.error.message || 'request failed'}`, 'error');
                            return;
                        }
                        state.sheets = state.sheets.filter((s) => String(s.id) !== String(sheet.id));
                        if (String(state.activeSheetId) === String(sheet.id)) {
                            state.activeSheetId = state.sheets.length ? state.sheets[0].id : null;
                        }
                        api.renderSheetTabs();
                        await api.loadViewport();
                    },
                });
            }
            api.openContextMenu(event, items);
        }

    async function openFilterPanel(scopedColumn = null) {
            if (state.filterPanel && document.contains(state.filterPanel)) {
                state.filterPanel.remove();
                state.filterPanel = null;
                return;
            }
            const scopedLabel = scopedColumn != null ? columnLabel(scopedColumn) : null;
            const panel = document.createElement('div');
            panel.className = 'plexisum-panel';
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-label', 'Column filters');
            panel.innerHTML = `
                <div class="plexisum-panel-head">
                    <strong role="heading" aria-level="2">Column filters${scopedLabel ? ` — ${scopedLabel}` : ''}</strong>
                    <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
                </div>
                <div class="plexisum-panel-body">
                    <div class="plexisum-filter-list"></div>
                    <hr>
                    <div class="plexisum-filter-form">
                        <label>Column
                            <input class="filter-column" type="text" placeholder="e.g. B or 2">
                        </label>
                        <label>Operator
                            <select class="filter-operator">
                                ${filterOperatorOptionsHtml()}
                            </select>
                        </label>
                        <label>Value <input class="filter-value" type="text" placeholder="Match value"></label>
                        <div class="plexisum-filter-form-error" role="alert" aria-live="assertive"></div>
                        <button type="button" class="btn btn-primary btn-sm filter-add">Add filter</button>
                    </div>
                    <div class="plexisum-filter-actions">
                        <button type="button" class="btn btn-secondary btn-sm filter-clear">Clear all</button>
                    </div>
                </div>
            `;
            const close = panel.querySelector('.plexisum-panel-close');
            close.addEventListener('click', () => {
                panel.remove();
                state.filterPanel = null;
            });
            root.appendChild(panel);
            state.filterPanel = panel;
            // The toolbar Filter button / column-header filter button that
            // opens this dialog lives outside it in DOM order, so focus used
            // to stay on the trigger and keyboard users could neither reach
            // the panel controls nor dismiss it without a long Tab tour.
            // Land focus on the Close control on open.
            close.focus();

            const listEl = panel.querySelector('.plexisum-filter-list');
            const columnInput = panel.querySelector('.filter-column');
            const columnError = panel.querySelector('.plexisum-filter-form-error');
            const FILTER_ERROR_ID = 'plexisum-filter-column-error';
            columnError.id = FILTER_ERROR_ID;
            columnInput.id = 'plexisum-filter-column';
            const operatorSelect = panel.querySelector('.filter-operator');
            const valueInput = panel.querySelector('.filter-value');
            const valueLabel = valueInput.closest('label');
            if (scopedLabel) columnInput.value = scopedLabel;

            const refresh = () => {
                listEl.innerHTML = '';
                const filters = Array.isArray(state.filters) ? state.filters : [];
                if (!filters.length) {
                    listEl.innerHTML = '<div class="plexisum-panel-empty">No filters. All rows are shown.</div>';
                    return;
                }
                filters.forEach((criterion, index) => {
                    const rowEl = document.createElement('div');
                    rowEl.className = 'plexisum-filter-row';
                    const label = document.createElement('span');
                    label.className = 'plexisum-filter-label';
                    label.textContent = api.filterDescription(criterion);
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'btn btn-danger btn-sm';
                    remove.setAttribute('aria-label', `Remove filter ${api.filterDescription(criterion)}`);
                    remove.textContent = 'Remove';
                    remove.addEventListener('click', async () => {
                        state.filters = filters.filter((_, i) => i !== index);
                        refresh();
                        api.setStatus('Filter removed', 'success');
                        await api.loadViewport();
                    });
                    rowEl.appendChild(label);
                    rowEl.appendChild(remove);
                    listEl.appendChild(rowEl);
                });
            };
            refresh();

            const toggleValueField = () => {
                const operator = FILTER_OPERATORS.find((o) => o.value === operatorSelect.value);
                valueLabel.style.display = operator && operator.needsValue ? '' : 'none';
            };
            operatorSelect.addEventListener('change', toggleValueField);
            toggleValueField();

            panel.querySelector('.filter-add').addEventListener('click', async () => {
                const column = api.parseFilterColumn(columnInput.value);
                if (column == null) {
                    // Toast-only feedback left the offending Column control
                    // unflagged, unlinked and unfocused. Reuse the shared
                    // field-error helper (aria-invalid, aria-describedby,
                    // announcement, focus and clear-on-correction) while
                    // keeping the toast copy unchanged for parity.
                    const message = 'Enter a valid column (e.g. B or 2)';
                    flagFieldError(columnInput.id, FILTER_ERROR_ID, message);
                    window.showToast(message, 'warning');
                    return;
                }
                clearFieldError(columnInput.id, FILTER_ERROR_ID);
                const operator = operatorSelect.value;
                let value = valueInput.value;
                if (['gt', 'gte', 'lt', 'lte'].includes(operator)) {
                    value = value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value;
                }
                state.filters = (Array.isArray(state.filters) ? state.filters : [])
                    .filter((c) => !(c.column === column && c.operator === operator))
                    .concat({ column, operator, value });
                // Keep a scoped column sticky so multiple criteria can be added
                // for the same column in one session.
                columnInput.value = scopedLabel || '';
                valueInput.value = '';
                refresh();
                api.setStatus('Filter added', 'success');
                await api.loadViewport();
            });

            panel.querySelector('.filter-clear').addEventListener('click', async () => {
                state.filters = [];
                refresh();
                api.setStatus('Filters cleared', 'success');
                await api.loadViewport();
            });
        }


    function openViewControlsPanel() {
    const { body } = api.makePanel('View controls');
    if (!state.hiddenColumns || !(state.hiddenColumns instanceof Set)) state.hiddenColumns = new Set();
    if (!state.hiddenRows || !(state.hiddenRows instanceof Set)) state.hiddenRows = new Set();

    const freezeSection = document.createElement('div');
    freezeSection.className = 'plexisum-view-section';
    freezeSection.innerHTML = `
        <h3>Freeze panes</h3>
        <p class="plexisum-panel-hint">Freeze the first N rows and/or columns so they stay visible while scrolling.</p>
        <div class="plexisum-builder-form">
            <input class="vc-freeze-rows" type="number" min="0" value="${Number(state.freeze?.freeze_rows) || 0}" aria-label="Frozen rows" placeholder="Rows">
            <input class="vc-freeze-columns" type="number" min="0" value="${Number(state.freeze?.freeze_columns) || 0}" aria-label="Frozen columns" placeholder="Columns">
            <button type="button" class="btn btn-primary btn-sm vc-freeze-apply">Apply freeze</button>
            <button type="button" class="btn btn-secondary btn-sm vc-freeze-clear">Clear</button>
        </div>
    `;
    body.appendChild(freezeSection);

    const hideSection = document.createElement('div');
    hideSection.className = 'plexisum-view-section';
    hideSection.innerHTML = `
        <h3>Hide rows & columns</h3>
        <p class="plexisum-panel-hint">Use 1-based numbers or ranges, e.g. "3, 5-7". Hidden columns are scoped to this view.</p>
        <div class="plexisum-builder-form">
            <input class="vc-hide-rows" type="text" aria-label="Rows to hide" placeholder="Rows to hide">
            <button type="button" class="btn btn-secondary btn-sm vc-hide-rows-btn">Hide rows</button>
            <input class="vc-hide-columns" type="text" aria-label="Columns to hide" placeholder="Columns to hide">
            <button type="button" class="btn btn-secondary btn-sm vc-hide-columns-btn">Hide columns</button>
        </div>
        <div class="plexisum-builder-criteria vc-hidden-list"></div>
        <button type="button" class="btn btn-secondary btn-sm vc-show-all">Show all</button>
    `;
    body.appendChild(hideSection);

    const hiddenList = hideSection.querySelector('.vc-hidden-list');
    const renderHidden = () => {
        hiddenList.innerHTML = '';
        const rows = Array.from(state.hiddenRows).sort((a, b) => a - b);
        const columns = Array.from(state.hiddenColumns).sort((a, b) => a - b);
        const label = document.createElement('span');
        label.textContent = `Hidden rows: ${rows.length ? rows.map((r) => r + 1).join(', ') : 'none'} · Hidden columns: ${columns.length ? columns.map((c) => columnLabel(c)).join(', ') : 'none'}`;
        hiddenList.appendChild(label);
    };
    renderHidden();

    const setColumnVisibility = (indices, width = 0) => {
        if (!state.univerHandle || typeof state.univerHandle.setColumnWidths !== 'function') return;
        state.univerHandle.setColumnWidths(indices.map((column) => ({ column, width })));
    };

    freezeSection.querySelector('.vc-freeze-apply').addEventListener('click', async () => {
        const rowsInput = freezeSection.querySelector('.vc-freeze-rows');
        const colsInput = freezeSection.querySelector('.vc-freeze-columns');
        const parsed = parseFreezeInput(rowsInput.value, colsInput.value);
        if (parsed.error) {
            window.showToast(parsed.error, 'warning');
            return;
        }
        await api.applyFreeze(parsed.rows, parsed.columns);
    });
    freezeSection.querySelector('.vc-freeze-clear').addEventListener('click', async () => {
        await api.applyFreeze(0, 0);
        freezeSection.querySelector('.vc-freeze-rows').value = '0';
        freezeSection.querySelector('.vc-freeze-columns').value = '0';
    });

    hideSection.querySelector('.vc-hide-rows-btn').addEventListener('click', () => {
        const input = hideSection.querySelector('.vc-hide-rows');
        const parsed = parseHideSpec(input.value, MAX_ROWS);
        if (parsed.error) {
            window.showToast(parsed.error, 'warning');
            return;
        }
        parsed.indices.forEach((row) => state.hiddenRows.add(row));
        input.value = '';
        renderHidden();
        api.setStatus(`Hid ${parsed.indices.length} row${parsed.indices.length === 1 ? '' : 's'}`, 'success');
    });
    hideSection.querySelector('.vc-hide-columns-btn').addEventListener('click', () => {
        const input = hideSection.querySelector('.vc-hide-columns');
        const parsed = parseHideSpec(input.value, MAX_COLUMNS, { labels: true });
        if (parsed.error) {
            window.showToast(parsed.error, 'warning');
            return;
        }
        parsed.indices.forEach((column) => state.hiddenColumns.add(column));
        setColumnVisibility(parsed.indices);
        input.value = '';
        renderHidden();
        api.setStatus(`Hid ${parsed.indices.length} column${parsed.indices.length === 1 ? '' : 's'}`, 'success');
    });
    hideSection.querySelector('.vc-show-all').addEventListener('click', () => {
        const columns = Array.from(state.hiddenColumns);
        state.hiddenRows.clear();
        state.hiddenColumns.clear();
        if (columns.length) setColumnVisibility(columns, 80);
        renderHidden();
        api.setStatus('Hidden rows and columns shown', 'success');
    });
    }

    Object.assign(api, { openCommentsPanel, openSheetMenu, openFilterPanel, openViewControlsPanel, beginInlineSheetRename: (sheet, deps) => beginInlineSheetRename(ctx, sheet, deps), applyFreeze: (rows, columns, deps) => applyFreeze(ctx, rows, columns, deps) });
}
