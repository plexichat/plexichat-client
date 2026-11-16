/** Comment threads, the sheet menu and column filters (with load-more). */

import { FILTER_OPERATORS, cellAddress, columnLabel } from './helpers.js';
import { addSumComment, deleteSumComment, deleteSumSheet, listSumComments, renameSumSheet, resolveSumComment } from '../../../../api/sum.js';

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
    input.value = original;
    input.setAttribute('aria-label', 'Rename sheet');
    tab.classList.add('is-renaming');
    tab.style.display = 'none';
    tab.parentNode.insertBefore(input, tab);
    input.focus();
    input.select?.();

    return new Promise((resolve) => {
        let finished = false;
        const restore = () => {
            input.remove();
            tab.classList.remove('is-renaming');
            tab.style.display = '';
            if (typeof tab.focus === 'function') tab.focus();
        };
        const finish = async (commit) => {
            if (finished) return;
            finished = true;
            let ok = false;
            if (commit) {
                const validated = normalizeSheetName(input.value, original);
                if (!validated.ok) {
                    if (validated.reason) window.showToast(validated.reason, 'warning');
                } else {
                    ok = await commitName(validated.name);
                }
            }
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
        input.addEventListener('blur', () => void finish(true), { once: true });
    });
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
                    <strong>Comments</strong>
                    <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
                </div>
                <div class="plexisum-panel-body">
                    <div class="plexisum-comment-cell"></div>
                    <div class="plexisum-comment-list"></div>
                    <hr>
                    <div class="plexisum-comment-form">
                        <textarea class="comment-body" rows="3" placeholder="Write a comment…"></textarea>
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
                    <strong>Column filters${scopedLabel ? ` — ${scopedLabel}` : ''}</strong>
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
                                ${FILTER_OPERATORS.map((o) => `<option value="${o.value}">${o.label}</option>`).join('')}
                            </select>
                        </label>
                        <label>Value <input class="filter-value" type="text" placeholder="Match value"></label>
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

            const listEl = panel.querySelector('.plexisum-filter-list');
            const columnInput = panel.querySelector('.filter-column');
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
                    window.showToast('Enter a valid column (e.g. B or 2)', 'warning');
                    return;
                }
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

    Object.assign(api, { openCommentsPanel, openSheetMenu, openFilterPanel, beginInlineSheetRename: (sheet, deps) => beginInlineSheetRename(ctx, sheet, deps) });
}
