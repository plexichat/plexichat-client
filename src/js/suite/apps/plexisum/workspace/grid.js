/**
 * The Univer surface and everything that feeds it: viewport loading, the busy /
 * status indicators, column headers, sheet tabs, conditional formatting and the
 * local formula evaluation used for optimistic display.
 */

import { MAX_COLUMNS, MAX_ROWS, cellAddress, clampIndex, classifyValue, createIcon, newOperationId, parseCellAddress } from './helpers.js';
import { readStorage } from '../../../../storage.js';
import {
    deleteSumValidation,
    listSumFeatures,
    getSumViewport,
    setSumFreeze,
    setSumValidation,
} from '../../../../api/sum.js';
import { installSheetTabs } from './grid-sheet-tabs.js';
import { installConditionalFormatting } from './grid-conditional.js';
import { installGridSurface } from './grid-surface.js';
import { renderConflictBanner } from '../workspace-conflict.js';
import { namedRangesFromFeatures } from '../presets.js';

export function installGrid(ctx) {
        const { state, root, revision, formulaBar, columnHeaders, sheetTabs, gridHostEl, statusEl, gridLoading, api, live } = ctx;

    // Per-column/row sizes from drag-resize, persisted for the session.
    state.columnWidths = state.columnWidths instanceof Map ? state.columnWidths : new Map();
    state.rowHeights = state.rowHeights instanceof Map ? state.rowHeights : new Map();

    // Installs the sheet-tab phase and applies the stored order/colour/hidden
    // preferences before anything reads state.sheets.
    installSheetTabs({ state, api, sheetTabs });

    // Render caches: loadViewport() runs after presence/remote deltas too, and
    // rebuilding the column strip or sheet tabs on every pass is wasted DOM work.

    function setBusy(busy, message) {
        state.busy = busy;
        gridHostEl.setAttribute('aria-busy', String(busy));
        statusEl.classList.toggle('is-busy', busy);
        if (busy) {
            // Re-attach the spinner element if a renderer swap cleared the
            // host; the busy overlay must keep working over the Univer canvas.
            if (!gridHostEl.contains(gridLoading)) gridHostEl.appendChild(gridLoading);
            gridLoading.innerHTML = window.renderSpinner('md', 'sweep');
            gridLoading.style.display = 'flex';
        } else {
            gridLoading.style.display = 'none';
            gridLoading.innerHTML = '';
        }
        if (busy && message) api.setStatus(message);
    }

    function setStatus(message, tone) {
        // loadViewport() re-runs after presence/sync/remote deltas and paints
        // the same "Loaded N cells at revision R" message when the viewport is
        // unchanged. The strip is a pure function of the message and tone, so
        // skip teardown/rebuild when both are unchanged and the node is still
        // mounted. The key lives on the element so a rebuilt surface cannot
        // reuse it; childElementCount forces a rebuild after an external clear.
        const statusRenderKey = JSON.stringify([String(message ?? ''), String(tone ?? '')]);
        if (statusEl._statusRenderKey === statusRenderKey && statusEl.childElementCount > 0) return;
        statusEl._statusRenderKey = statusRenderKey;
        statusEl.classList.remove('is-error', 'is-warning', 'is-success');
        if (tone) statusEl.classList.add(`is-${tone}`);
        // The strip is a polite live region. Clearing it and appending a fresh
        // span on every message emitted two mutations (remove + add) for one
        // status, which screen readers may announce twice or drop entirely.
        // Keep one retained text node and only rewrite its copy on a change.
        let text = statusEl.firstElementChild;
        if (!text || statusEl.childElementCount !== 1 || text.tagName !== 'SPAN') {
            statusEl.innerHTML = '';
            text = document.createElement('span');
            statusEl.appendChild(text);
        }
        const copy = String(message ?? '');
        if (text.textContent !== copy) text.textContent = copy;
    }

    function updateRevisionLabel() {
        const text = `Rev ${state.revision}`;
        const label = `Revision ${state.revision}`;
        // loadViewport() runs after presence/sync/remote deltas and repaints
        // this toolbar revision strip even when the watermark has not moved.
        // The strip is a pure function of state.revision, so skip both writes
        // when an identical repaint finds the live node still painted. The key
        // lives on the element so a rebuilt toolbar cannot reuse it; cleared
        // text or a cleared label forces a full repaint.
        const signature = JSON.stringify([text, label]);
        if (revision._revisionStripKey === signature
            && revision.textContent === text
            && revision.getAttribute('aria-label') === label) return;
        revision._revisionStripKey = signature;
        revision.textContent = text;
        revision.setAttribute('aria-label', label);
    }

    function surfaceConflict(message) {
        if (!live.conflictBanner) {
            live.conflictBanner = renderConflictBanner({
                message,
                onReload: () => {
                    api.dismissConflict();
                    void api.loadViewport();
                },
                onDismiss: api.dismissConflict,
            });
            root.insertBefore(live.conflictBanner, formulaBar);
        } else {
            const copy = live.conflictBanner.querySelector('.plexisum-conflict-copy');
            if (copy) copy.textContent = message;
        }
        live.conflictBanner.classList.add('is-open');
    }

    function dismissConflict() {
        if (live.conflictBanner) live.conflictBanner.classList.remove('is-open');
    }

    async function growGrid(rowsDelta, columnsDelta) {
        const fitted = api.fitBounds(
            state.rowCount + rowsDelta,
            state.columnCount + columnsDelta,
        );
        if (fitted.rows === state.rowCount && fitted.columns === state.columnCount) {
            window.showToast('Grid is at its render limit; export or narrow the view', 'warning');
            return;
        }
        state.rowCount = fitted.rows;
        state.columnCount = fitted.columns;
        await api.loadViewport();
    }

    async function loadViewport() {
        if (!state.activeSheetId) return;
        const seq = ++state.viewportSeq;
        api.setBusy(true, 'Loading viewport...');
        const result = await getSumViewport(state.workbookId, state.activeSheetId, {
            rowStart: 0,
            rowEnd: Math.min(state.rowCount, MAX_ROWS),
            columnStart: 0,
            columnEnd: Math.min(state.columnCount, MAX_COLUMNS),
            // Active filter criteria are applied server-side; the response
            // reports the matching hidden_rows for the engine to fold in.
            filters: state.filters,
        });
        if (seq !== state.viewportSeq) return;
        api.setBusy(false);
        if (result?.error) {
            state.error = result.error.message || 'Viewport unavailable';
            api.setStatus(state.error, 'error');
            window.showToast(`Could not load viewport: ${state.error}`, 'error');
            return;
        }
        // A relayed delta may have advanced the revision watermark while this
        // read was in flight (viewport fetches are not transactional). Never
        // regress below a frame we already applied — otherwise an in-flight
        // read of an older revision would clobber a freshly merged delta.
        state.revision = Math.max(
            Number(result.revision) || 0,
            state.revision,
            state.lastRemoteRevision,
        );
        state.hasMore = Boolean(result.has_more);
        state.serverRowCount = Math.max(1, Number(result.row_count) || 1);
        state.serverColumnCount = Math.max(1, Number(result.column_count) || 1);
        // The viewport echoes the active filter criteria; adopt the
        // server-normalized list so the engine and UI stay in lockstep.
        state.filters = Array.isArray(result.filters) ? result.filters : state.filters;
        // Sheet feature metadata rides along with the viewport payload: freeze
        // panes, validation rules, conditional formats, and comment markers.
        state.freeze = result.freeze || { freeze_rows: 0, freeze_columns: 0 };
        state.validations = Array.isArray(result.validations) ? result.validations : [];
        state.conditionalFormats = Array.isArray(result.conditional_formats)
            ? result.conditional_formats
            : [];
        state.hiddenRows = new Set(
            Array.isArray(result.hidden_rows) ? result.hidden_rows.map(Number) : [],
        );
        // Server-authoritative permission metadata rides on the viewport too,
        // so a grant change takes effect without a full workbook reload.
        if (typeof result.can_edit === 'boolean') state.canEdit = result.can_edit;
        if (Array.isArray(result.read_only_ranges)) state.readOnlyRanges = result.read_only_ranges;
        api.updatePermissionUi();
        // Auto-grow the visible grid toward the server-reported extent so
        // data beyond the initial window is reachable without manual
        // load-more; larger sheets keep the load-more buttons.
        const fitted = api.fitBounds(
            Math.max(state.rowCount, Math.min(state.serverRowCount, 120)),
            Math.max(state.columnCount, Math.min(state.serverColumnCount, 26)),
        );
        state.rowCount = fitted.rows;
        state.columnCount = fitted.columns;
        api.renderColumnHeaderStrip();
        state.cells.clear();
        const cells = Array.isArray(result.cells) ? result.cells : [];
        for (const cell of cells) {
            const row = Number(cell.row);
            const column = Number(cell.column);
            if (row >= state.rowCount || column >= state.columnCount) continue;
            state.cells.set(api.cellKey(row, column), {
                value_type: cell.value_type || 'blank',
                value: cell.value,
                formula: cell.formula || null,
                computed: cell.computed,
                style: cell.style || null,
                revision: Number(cell.revision) || 0,
            });
        }
        // Client-side formula evaluation: index all formula cells and compute
        // their values locally so the grid renders results instantly. The
        // server-computed values (when present) are kept, but client
        // evaluation guarantees a result even when the server payload omits
        // them (e.g. fast offline or optimistic paths).
        state.formulaRuntime.indexFormulas();
        const computed = state.formulaRuntime.recomputeAll();
        for (const [key, value] of computed) {
            const cell = state.cells.get(key);
            if (cell && (cell.computed === undefined || cell.computed === null)) {
                cell.computed = value;
            }
        }
        api.applyConditionalFormats();
        api.updateRevisionLabel();
        api.setStatus(`Loaded ${cells.length} cell${cells.length === 1 ? '' : 's'} at revision ${state.revision}`);
        if (state.univerHandle) {
            state.univerHandle.setViewport(result);
        }
        api.renderLoadMore();
        api.selectCell(state.selectedRow, state.selectedColumn);
        // Auto-mount Univer after the first viewport seeds data so the engine
        // has something to display; the renderer is the only grid surface.
        if (!state.univerHandle && !state.univerMounting) {
            void api.mountUniver();
        }
    }

    // The server caps a viewport read at MAX_VIEWPORT_CELLS (5000). Keep the
    // rendered grid comfortably inside that bound so a single load request
    // always succeeds, preferring a taller-than-wide fit for typical tables.
    function fitBounds(rows, columns) {
        let r = Math.max(1, Math.min(rows, MAX_ROWS));
        let c = Math.max(1, Math.min(columns, MAX_COLUMNS));
        if (r * c > 4800) {
            if (r >= c) r = Math.max(1, Math.floor(4800 / c));
            else c = Math.max(1, Math.floor(4800 / r));
        }
    return { rows: r, columns: c };
}

    installConditionalFormatting({ state, api });

/**
 * Render the "load more rows/columns" affordance as an overlay bar inside
 * the grid host. The Univer canvas owns the host, so the bar floats above
 * its bottom edge instead of living in the (removed) classic DOM footer.
 * growGrid() expands the seeded extent and reloads the viewport, which
 * paints the larger range into the engine.
 */
function renderLoadMore() {
    // loadViewport() re-runs after unrelated presence/remote deltas, and this
    // bar is a pure function of the bounds below. Skip the teardown/rebuild
    // when nothing visible changed. JSON-encode the scalars (never a delimiter
    // join) and keep the key on the host so a rebuilt grid cannot reuse it.
    // An externally removed bar (no matching child) forces a rebuild.
    const loadMoreKey = JSON.stringify([
        Boolean(state.hasMore),
        Number(state.serverRowCount) || 0,
        Number(state.rowCount) || 0,
        Number(state.serverColumnCount) || 0,
        Number(state.columnCount) || 0,
    ]);
    if (loadMoreKey === gridHostEl._loadMoreRenderKey &&
        gridHostEl.querySelector('.plexisum-load-more')) return;
    gridHostEl._loadMoreRenderKey = loadMoreKey;
    gridHostEl.querySelectorAll('.plexisum-load-more').forEach((el) => el.remove());
    if (!state.hasMore) return;
    const footer = document.createElement('div');
    footer.className = 'plexisum-load-more';
    footer.setAttribute('aria-label', 'Load more rows or columns');
    if (state.serverRowCount > state.rowCount) {
        const growRows = document.createElement('button');
        growRows.type = 'button';
        growRows.className = 'btn btn-secondary btn-sm';
        growRows.append(createIcon('arrow-down'));
        growRows.appendChild(document.createTextNode(` Load more rows (${state.serverRowCount} total)`));
        growRows.addEventListener('click', () => void api.growGrid(50, 0));
        footer.appendChild(growRows);
    }
    if (state.serverColumnCount > state.columnCount) {
        const growCols = document.createElement('button');
        growCols.type = 'button';
        growCols.className = 'btn btn-secondary btn-sm';
        growCols.append(createIcon('arrow-right'));
        growCols.appendChild(document.createTextNode(` Load more columns (${state.serverColumnCount} total)`));
        growCols.addEventListener('click', () => void api.growGrid(0, 12));
        footer.appendChild(growCols);
    }
    gridHostEl.appendChild(footer);
}

async function mountUniver() {
    if (state.disposed) return;
    state.univerMounting = true;
    api.setBusy(true, 'Starting Univer renderer...');
    // The Univer workbench renders its own DOM inside the host; clear any
    // prior surface (spinner, load-more bar) so the two never overlap.
    gridHostEl.innerHTML = '';
    try {
        const { mountUniverRenderer } = await import('../univer-renderer.js');
        const testHookEnabled = readStorage('plexisum.test-hook') === '1';
        // Render-quality preference: cap the engine's devicePixelRatio so
        // large workbooks can trade fidelity for GPU/CPU headroom. 0 (or
        // absent) disables the cap and renders at the device's native
        // ratio. The render bench sets the same key, so it still works.
        let maxPixelRatio;
        const pixelRatioSetting = readStorage('plexisum.maxPixelRatio');
        if (pixelRatioSetting !== null) {
            const override = Number(pixelRatioSetting);
            if (Number.isFinite(override) && override >= 0) maxPixelRatio = override;
        }
        state.univerHandle = await mountUniverRenderer(gridHostEl, {
            viewport: api.stateToViewport(),
            workbookId: state.workbookId,
            sheetId: state.activeSheetId,
            readOnly: !state.canEdit,
            readOnlyRanges: state.readOnlyRanges,
            debug: testHookEnabled,
            maxPixelRatio,
            onEdit: async (operation) => {
                if (!state.canEdit) return;
                // Protected ranges are enforced the same way as the
                // classic grid: drop cells that fall inside a
                // read-only range (structural ops keep their anchor
                // cell; the server rejects them if they touch a
                // protected area).
                const isStructural = [
                    'insert_rows',
                    'insert_columns',
                    'delete_rows',
                    'delete_columns',
                ].includes(operation.operation_type);
                const cells = isStructural
                    ? operation.cells || []
                    : (operation.cells || []).filter(
                        (cell) => !api.isProtectedCell(Number(cell.row), Number(cell.column)),
                    );
                if (!cells.length) return;
                const payload = {
                    operation_id: newOperationId(),
                    operation_type: operation.operation_type,
                    base_revision: state.revision,
                    cells,
                };
                // Univer has already painted the edit; just persist it.
                api.enqueueCellOp(payload);
            },
            // Keep the workspace chrome (formula bar + format toolbar)
            // tracking the engine's active cell: Univer paints to canvas,
            // so the workspace must learn selection changes through the
            // adapter instead of DOM events.
            // Univer emits freeze-pane and data-validation commands when
            // the user changes them through the engine's own UI. The
            // server owns those states, so persist each change via REST
            // and reload the viewport to repaint from the authoritative
            // snapshot (suppressed engine commands never reach here).
            onPresentationChange: async (change) => {
                if (!state.canEdit || state.disposed) return;
                try {
                    if (change?.kind === 'freeze') {
                        const result = await setSumFreeze(
                            state.workbookId,
                            state.activeSheetId,
                            Number(change.freeze_rows) || 0,
                            Number(change.freeze_columns) || 0,
                        );
                        if (result?.error) {
                            window.showToast(`Could not update freeze panes: ${result.error.message || 'request failed'}`, 'error');
                            return;
                        }
                        state.freeze = {
                            freeze_rows: Number(result.freeze_rows) || 0,
                            freeze_columns: Number(result.freeze_columns) || 0,
                        };
                        await api.loadViewport();
                        api.setStatus('Freeze panes updated', 'success');
                    } else if (change?.kind === 'validation') {
                        let savedMessage = null;
                        if (change.action === 'set' && change.rule) {
                            const result = await setSumValidation(
                                state.workbookId,
                                state.activeSheetId,
                                change.rule,
                            );
                            if (result?.error) {
                                window.showToast(`Could not save validation rule: ${result.error.message || 'request failed'}`, 'error');
                                return;
                            }
                            savedMessage = 'Validation rule saved';
                        } else if (change.action === 'delete' && change.ruleId) {
                            const result = await deleteSumValidation(
                                state.workbookId,
                                state.activeSheetId,
                                change.ruleId,
                            );
                            if (result?.error) {
                                window.showToast(`Could not remove validation rule: ${result.error.message || 'request failed'}`, 'error');
                                return;
                            }
                            savedMessage = 'Validation rule removed';
                        } else if (change.action === 'clear') {
                            const rules = state.validations || [];
                            for (const rule of rules) {
                                await deleteSumValidation(state.workbookId, state.activeSheetId, rule.id);
                            }
                            savedMessage = 'Validation rules cleared';
                        }
                        await api.loadViewport();
                        if (savedMessage) api.setStatus(savedMessage, 'success');
                    }
                } catch (error) {
                    window.showToast(`Could not save change: ${error?.message || 'request failed'}`, 'error');
                }
            },
            onSelectionChange: (ranges) => {
                if (state.disposed) return;
                const range = Array.isArray(ranges) ? ranges[0] : null;
                if (!range) return;
                const row = Number(range.startRow);
                const column = Number(range.startColumn);
                if (Number.isNaN(row) || Number.isNaN(column)) return;
                // Track the full selection bounds for the Sort action
                // (anchor + extent; Univer end indices are inclusive).
                const endRow = Number.isFinite(Number(range.endRow)) ? Number(range.endRow) : row;
                const endColumn = Number.isFinite(Number(range.endColumn)) ? Number(range.endColumn) : column;
                state.selectedRange = {
                    startRow: Math.min(row, endRow),
                    startColumn: Math.min(column, endColumn),
                    endRow: Math.max(row, endRow),
                    endColumn: Math.max(column, endColumn),
                };
                if (row === state.selectedRow && column === state.selectedColumn) {
                    return;
                }
                // selectCell syncs the formula bar + format bar; there is
                // no DOM cell surface to focus.
                api.selectCell(row, column);
            },
            onReady: () => {
                api.setStatus('Univer renderer active', 'success');
            },
        });
        // Test hook: the e2e suite reads cell values back through the
        // engine to verify remote deltas. Opt-in via localStorage so the
        // production surface stays clean.
        if (testHookEnabled) {
            window.__plexisumSumHandle = state.univerHandle;
        }
        api.setBusy(false);
    } catch (error) {
        api.setStatus('Spreadsheet renderer could not start', 'error');
        window.showToast(
            `Spreadsheet renderer unavailable: ${error?.message || 'failed to load'}`,
            'error',
        );
        // Log the full failure so engine/environment incompatibilities are
        // diagnosable from the console instead of only a toast. Univer is
        // the only renderer: there is no fallback surface to switch to.
        console.error('PlexiSum: Univer renderer mount failed', error);
        // Show a retry button so the user can recover without a full page
        // reload. The button is placed inside the grid host so it
        // integrates with the existing busy/error chrome.
        const retryHost = gridHostEl;
        retryHost.innerHTML = '';
        const retryContainer = document.createElement('div');
        retryContainer.className = 'plexisum-grid-loading';
        retryContainer.setAttribute('role', 'alert');
        retryContainer.style.display = 'flex';
        retryContainer.style.flexDirection = 'column';
        retryContainer.style.alignItems = 'center';
        retryContainer.style.gap = '12px';
        const retryIcon = createIcon('arrow-clockwise');
        retryIcon.style.fontSize = '32px';
        retryIcon.style.color = 'var(--error, #f87171)';
        retryContainer.appendChild(retryIcon);
        const retryMessage = document.createElement('span');
        retryMessage.textContent = error?.message || 'Failed to load spreadsheet engine';
        retryMessage.style.color = 'var(--text-secondary)';
        retryMessage.style.fontSize = 'var(--text-sm)';
        retryContainer.appendChild(retryMessage);
        const retryButton = document.createElement('button');
        retryButton.type = 'button';
        retryButton.className = 'btn btn-primary btn-sm';
        retryButton.append(createIcon('arrow-clockwise'));
        retryButton.appendChild(document.createTextNode(' Retry'));
        retryButton.addEventListener('click', () => void api.mountUniver());
        retryContainer.appendChild(retryButton);
        retryHost.appendChild(retryContainer);
    } finally {
        state.univerMounting = false;
        api.setBusy(false);
    }
}

function unmountUniver() {
    if (state.univerHandle) {
        try {
            state.univerHandle.dispose();
        } catch {
            // ignore
        }
        state.univerHandle = null;
        if (window.__plexisumSumHandle) window.__plexisumSumHandle = null;
    }
    gridHostEl.innerHTML = '';
}

function stateToViewport() {
    return {
        revision: state.revision,
        cells: Array.from(state.cells.entries()).map(([key, cell]) => {
            const { row, column } = api.parseCellKey(key);
            return { row, column, ...cell };
        }),
        // Presentation metadata so the FIRST mount paints freeze panes,
        // conditional formats, validations, filters, and hidden rows in
        // the same pass as the seeded cells (the initial seed uses this
        // payload before the first full loadViewport() round-trip lands).
        freeze: state.freeze,
        conditional_formats: state.conditionalFormats,
        validations: state.validations,
        filters: state.filters,
        hidden_rows: Array.from(state.hiddenRows),
        row_count: state.serverRowCount,
        column_count: state.serverColumnCount,
    };
}

async function refreshNamedRanges() {
    const result = await listSumFeatures(state.workbookId);
    const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
    const map = namedRangesFromFeatures(features);
    state.formulaRuntime.setNamedRanges(map);
    state.formulaRuntime.indexFormulas();
    const computed = state.formulaRuntime.recomputeAll();
    for (const [key, value] of computed) {
        const cell = state.cells.get(key);
        if (cell && (cell.computed === undefined || cell.computed === null)) cell.computed = value;
    }
    return features;
}

/**
 * Evaluate a formula against the live cell map with one or more cell
 * values overridden (used by goal seek, solver, and data tables).
 * Direct cell references see the substitution; range reads fall back to
 * the live values (the input cells of a what-if model are single cells).
 */
function evaluateFormulaWithSubstitutions(formula, substitutions) {
    const runtime = state.formulaRuntime;
    runtime.engine.cache.clear();
    const resolver = (sheet, row, col) => {
        const key = api.cellKey(row, col);
        if (substitutions && substitutions.has(key)) {
            const value = substitutions.get(key);
            return {
                value_type: typeof value === 'number' ? 'number' : 'text',
                value,
                formula: null,
                computed: value,
            };
        }
        return state.cells.get(key) || null;
    };
    return runtime.engine.evaluate(`=${formula}`, resolver);
}

function classifyLiteral(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (text === '') return { value_type: 'blank', value: null };
    if (/^-?\d+(\.\d+)?$/.test(text)) return { value_type: 'number', value: Number(text) };
    return { value_type: 'text', value: String(raw) };
}

/**
 * Write a batch of cell values locally (optimistic), recompute affected
 * formulas, and enqueue one idempotent set_cell op. Used by scenario
 * apply and data-table insertion. When `literal` is true, values are
 * written as numbers/text only (never formulas).
 */
async function applyCellValues(cells, { literal = false } = {}) {
    if (state.busy || !state.canEdit) return;
    const changes = [];
    const forward = [];
    const inverse = [];
    let needReindex = false;
    for (const entry of cells) {
        const row = Number(entry?.row);
        const column = Number(entry?.column);
        if (!Number.isInteger(row) || !Number.isInteger(column)) continue;
        if (api.isProtectedCell(row, column)) continue;
        const previous = state.cells.get(api.cellKey(row, column)) || {};
        if (previous.formula) needReindex = true;
        const parsed = literal
            ? api.classifyLiteral(entry?.value)
            : classifyValue(entry?.value == null || entry.value === '' ? '' : String(entry.value));
        const nextCell = {
            value_type: parsed.value_type,
            value: parsed.value,
            formula: parsed.value_type === 'formula' ? parsed.value : null,
            computed: null,
            style: previous.style || null,
            revision: state.revision,
        };
        state.cells.set(api.cellKey(row, column), nextCell);
        changes.push({ row, column });
        forward.push(api.cellEntry(row, column, nextCell));
        inverse.push(api.cellEntry(row, column, previous));
    }
    if (!changes.length) return;
    if (needReindex) state.formulaRuntime.indexFormulas();
    state.formulaRuntime.syncCells(changes);
    const computed = state.formulaRuntime.recomputeAffected(changes);
    for (const [key, value] of computed) {
        const cell = state.cells.get(key);
        if (cell) cell.computed = value;
    }
    if (state.univerHandle) {
        state.univerHandle.setViewport({
            cells: changes.map(({ row, column }) => ({
                row,
                column,
                ...state.cells.get(api.cellKey(row, column)),
            })),
        });
    }
    api.selectCell(state.selectedRow, state.selectedColumn);
    const payload = {
        operation_id: newOperationId(),
        operation_type: 'set_cell',
        base_revision: state.revision,
        cells: changes.map(({ row, column }) => {
            const cell = state.cells.get(api.cellKey(row, column));
            return {
                row,
                column,
                value_type: cell.value_type,
                value: cell.value,
                formula: cell.formula,
                style: cell.style,
            };
        }),
    };
    api.pushUndo('set_cell', forward, inverse);
    api.enqueueCellOp(payload);
}

function formulaAtAddress(addressText) {
    const addr = parseCellAddress(addressText);
    if (!addr) return { error: 'Enter a valid cell address like A1.' };
    const cell = state.cells.get(api.cellKey(addr.row, addr.column));
    if (!cell || !cell.formula) return { error: 'That cell does not contain a formula.' };
    return { row: addr.row, column: addr.column, formula: cell.formula };
}

    // ── Name box: jump to a cell or range by address ───────────────────────
    function parseAddressRange(text) {
        const raw = String(text ?? '').trim().toUpperCase();
        if (!raw) return null;
        const parts = raw.split(':');
        if (parts.length > 2) return null;
        const first = parseCellAddress(parts[0]);
        if (!first) return null;
        const second = parts.length === 2 ? parseCellAddress(parts[1]) : first;
        if (!second) return null;
        const inRange = (r, c) => r >= 0 && r <= MAX_ROWS - 1 && c >= 0 && c <= MAX_COLUMNS - 1;
        if (!inRange(first.row, first.column) || !inRange(second.row, second.column)) return null;
        return {
            startRow: Math.min(first.row, second.row),
            startColumn: Math.min(first.column, second.column),
            endRow: Math.max(first.row, second.row),
            endColumn: Math.max(first.column, second.column),
            single: parts.length === 1,
        };
    }

    function selectRange(startRow, startColumn, endRow, endColumn) {
        const r0 = clampIndex(Math.min(startRow, endRow), 0, MAX_ROWS - 1);
        const r1 = clampIndex(Math.max(startRow, endRow), 0, MAX_ROWS - 1);
        const c0 = clampIndex(Math.min(startColumn, endColumn), 0, MAX_COLUMNS - 1);
        const c1 = clampIndex(Math.max(startColumn, endColumn), 0, MAX_COLUMNS - 1);
        state.selectedRange = { startRow: r0, startColumn: c0, endRow: r1, endColumn: c1 };
        api.selectCell(r0, c0);
        api.renderFillHandle();
        api.renderVirtualRows();
        if (gridHostEl && typeof gridHostEl.setAttribute === 'function') {
            gridHostEl.setAttribute('aria-rowindex', String(r0 + 1));
            gridHostEl.setAttribute('aria-colindex', String(c0 + 1));
        }
        return state.selectedRange;
    }

    function jumpToAddress(text) {
        let raw = String(text ?? '').trim();
        if (!raw) return false;
        // Named ranges resolve through the same formula engine that evaluates
        // formulas, so the Name box understands workbook-defined names too.
        const named = state.formulaRuntime?.engine?.namedRanges?.[raw.toUpperCase()];
        if (!parseAddressRange(raw) && typeof named === 'string') raw = named;
        const range = parseAddressRange(raw);
        if (!range) {
            api.setStatus(`"${raw}" is not a valid cell address`, 'error');
            return false;
        }
        selectRange(range.startRow, range.startColumn, range.endRow, range.endColumn);
        const label = range.single
            ? cellAddress(range.startRow, range.startColumn)
            : `${cellAddress(range.startRow, range.startColumn)}:${cellAddress(range.endRow, range.endColumn)}`;
        const nameBox = root.querySelector('.plexisum-name-box');
        if (nameBox) nameBox.value = label;
        api.setStatus(`Selected ${label}`, 'success');
        return true;
    }

    installGridSurface({ state, api, root, gridHostEl, columnHeaders });

    Object.assign(api, { setBusy, setStatus, updateRevisionLabel, surfaceConflict, dismissConflict, growGrid, loadViewport, fitBounds, renderLoadMore, mountUniver, unmountUniver, stateToViewport, refreshNamedRanges, evaluateFormulaWithSubstitutions, classifyLiteral, applyCellValues, formulaAtAddress, clampIndex, parseAddressRange, selectRange, jumpToAddress });
}
