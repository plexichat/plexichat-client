/**
 * Grid rendering, sheet tabs and selection painting for the local viewer.
 * Every function is registered on the shared `api`, so the phase can call into
 * editing/fill and be called back from the surface listeners.
 */
import { MAX_ROWS, MAX_COLUMNS, columnLabel, cellKey, decodeCellKey, cellAddress, rawCellText } from '../sheet-coords.js';
import { smartDisplayValue, cellAlignment } from '../client-formulas.js';
import { rovingTabindex } from './a11y.js';
/**
 * Coalesce a burst of events into at most one callback per animation frame.
 * Holds only a scalar frame id; no DOM or timers are retained between calls.
 */
export function createFrameCoalescer(callback) {
    let frame = 0;
    return {
        schedule() {
            if (frame) return;
            const raf = globalThis.requestAnimationFrame;
            if (typeof raf !== 'function') {
                callback();
                return;
            }
            frame = raf(() => {
                frame = 0;
                callback();
            });
        },
        cancel() {
            if (frame && typeof globalThis.cancelAnimationFrame === 'function') {
                globalThis.cancelAnimationFrame(frame);
            }
            frame = 0;
        },
        get pending() { return frame !== 0; },
    };
}

export function installRender(ctx) {
    const { handle, state, runtime, cellEls, banner, title, address, input, sheetTabs, gridWrap, api, live } = ctx;
    // ── data + rendering ─────────────────────────────────────────────────
    function loadSheet() {
        if (!state.activeSheetId) return;
        const vp = handle.getViewport(state.activeSheetId, {
            rowStart: 0,
            rowEnd: MAX_ROWS,
            columnStart: 0,
            columnEnd: MAX_COLUMNS,
        });
        state.cells.clear();
        for (const cell of vp.cells) {
            state.cells.set(cellKey(cell.row, cell.column), cell);
        }
        runtime.indexFormulas();
        const results = runtime.recomputeAll();
        runtime.applyComputed(results);
        api.renderSheetTabs();
        api.buildGrid();
        api.updateDirtyUi();
    }

    let detachTabRoving = null;
    let tabSignature = null;
    function renderSheetTabs() {
        // The strip is a pure function of the sheet model and the active id.
        // Cursor, presence and dirty updates share the loadSheet() reload path,
        // so skip the full rebuild (and roving rebind) when nothing tab-related
        // changed. An externally cleared container always forces a rebuild.
        const signature = `${String(state.activeSheetId)}|${state.sheets
            .map((sheet) => `${sheet.id}:${sheet.name}:${sheet.hidden ? 'h' : 'v'}`)
            .join('|')}`;
        if (signature === tabSignature && sheetTabs.firstChild) return;
        tabSignature = signature;
        sheetTabs.innerHTML = '';
        detachTabRoving?.();
        for (const sheet of state.sheets) {
            const tab = document.createElement('button');
            tab.type = 'button';
            tab.className = 'plexisum-sheet-tab';
            if (String(sheet.id) === String(state.activeSheetId)) {
                tab.classList.add('is-active');
                tab.setAttribute('aria-selected', 'true');
            }
            tab.textContent = sheet.name || 'Sheet';
            tab.addEventListener('click', () => {
                if (live.activeEdit && !live.activeEdit.done) api.finishEdit(true, null);
                state.activeSheetId = sheet.id;
                api.loadSheet();
            });
            sheetTabs.appendChild(tab);
        }
        detachTabRoving = rovingTabindex(sheetTabs);
    }

    function updateDirtyUi() {
        const suffix = state.dirty ? ' · unsaved changes' : '';
        const bannerText = state.dirty
            ? 'Local edits are stored in this session. Download the .plexisum file to keep them.'
            : 'Opened locally — no server connection. Edits persist to this file on download.';
        const titleText = `${handle.workbook.title || 'Untitled workbook'} · local file${suffix}`;
        // Cell edits, autosave and sheet reloads all call this with an
        // identical dirty flag and workbook title. The toolbar/info strip is
        // a pure function of those two values, so skip the text writes when
        // an identical repaint finds the live nodes still painted. The key
        // lives on the elements so a rebuilt surface cannot reuse it; a
        // cleared node (empty text) forces a full repaint.
        const signature = JSON.stringify([bannerText, titleText]);
        if (banner._dirtyUiKey === signature && title._dirtyUiKey === signature
            && banner.textContent === bannerText && title.textContent === titleText) return;
        banner._dirtyUiKey = signature;
        title._dirtyUiKey = signature;
        banner.textContent = bannerText;
        title.textContent = titleText;
    }

    /**
     * Paint one cell's display text and its numeric marker. The marker
     * mirrors the value's ideal alignment: numbers, currency, percent and
     * time are right-aligned by CSS with tabular figures, while text keeps
     * the table's committed default alignment.
     */
    function paintCellValue(td, cell) {
        td.textContent = cell ? smartDisplayValue(cell) : '';
        td.classList.toggle('is-numeric', !!cell && cellAlignment(cell) === 'right');
    }

    function paintCell(row, column) {
        const td = cellEls.get(cellKey(row, column));
        if (!td) return;
        paintCellValue(td, state.cells.get(cellKey(row, column)));
        api.updateSelectionStats?.();
    }

    function paintAll() {
        for (const [key, td] of cellEls) {
            paintCellValue(td, state.cells.get(key));
        }
        api.updateSelectionStats?.();
    }

    function buildGrid() {
        live.activeEdit = null;
        let html = '<table class="plexisum-local-table" aria-label="Local workbook grid"><thead><tr><th class="plexisum-local-corner" scope="col"></th>';
        for (let col = 0; col < MAX_COLUMNS; col += 1) {
            html += `<th scope="col">${columnLabel(col)}</th>`;
        }
        html += '</tr></thead><tbody>';
        for (let row = 0; row < MAX_ROWS; row += 1) {
            html += `<tr><th scope="row" class="plexisum-local-row-head">${row + 1}</th>`;
            for (let col = 0; col < MAX_COLUMNS; col += 1) {
                html += `<td data-cell="${cellKey(row, col)}" title="${cellAddress(row, col)}"></td>`;
            }
            html += '</tr>';
        }
        html += '</tbody></table>';
        gridWrap.innerHTML = html;
        api.ensureFillHandle();
        cellEls.clear();
        gridWrap.querySelectorAll('td[data-cell]').forEach((td) => {
            cellEls.set(Number(td.dataset.cell), td);
        });
        live.selectedKeys = new Set();
        live.fillTargetKeys = new Set();
        api.paintAll();
        api.selectCell(state.selected.row, state.selected.column);
    }

    /** Normalized bounds (inclusive) of the current anchor..selected range. */
    function rangeBounds() {
        const a = state.anchor;
        const s = state.selected;
        return {
            rowStart: Math.min(a.row, s.row),
            rowEnd: Math.max(a.row, s.row),
            columnStart: Math.min(a.column, s.column),
            columnEnd: Math.max(a.column, s.column),
        };
    }

    /** Diff-paint the .is-selected classes so big ranges stay cheap. */
    function paintSelection() {
        const bounds = api.rangeBounds();
        const next = new Set();
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                next.add(cellKey(r, c));
            }
        }
        for (const key of live.selectedKeys) {
            if (!next.has(key)) cellEls.get(key)?.classList.remove('is-selected');
        }
        for (const key of next) {
            if (!live.selectedKeys.has(key)) cellEls.get(key)?.classList.add('is-selected');
        }
        live.selectedKeys = next;
        api.positionFillHandle();
    }

    /** Reposition the fill-drag handle on the selection's bottom-right corner. */
    function positionFillHandle() {
        if (!live.fillHandle) return;
        const td = cellEls.get(cellKey(state.selected.row, state.selected.column));
        if (!td) return;
        const cellRect = td.getBoundingClientRect();
        const wrapRect = gridWrap.getBoundingClientRect();
        live.fillHandle.style.left = `${cellRect.right - wrapRect.left - 7}px`;
        live.fillHandle.style.top = `${cellRect.bottom - wrapRect.top - 7}px`;
    }

    function selectCell(row, column, { extend = false } = {}) {
        const clampedRow = Math.max(0, Math.min(MAX_ROWS - 1, Number(row) || 0));
        const clampedCol = Math.max(0, Math.min(MAX_COLUMNS - 1, Number(column) || 0));
        const previous = state.selected;
        const changed = previous.row !== clampedRow || previous.column !== clampedCol;
        if (!extend) state.anchor = { row: clampedRow, column: clampedCol };
        state.selected = { row: clampedRow, column: clampedCol };
        const label = cellAddress(clampedRow, clampedCol);
        address.textContent = label;
        const cell = state.cells.get(cellKey(clampedRow, clampedCol));
        input.value = rawCellText(cell);
        if (changed) api.announce?.(`${label}: ${smartDisplayValue(cell) || 'empty'}`, 'info');
        api.paintSelection();
        api.updateSelectionStats?.();
        const td = cellEls.get(cellKey(clampedRow, clampedCol));
        td?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    function moveSelection(dr, dc, { extend = false } = {}) {
        api.selectCell(state.selected.row + (Number(dr) || 0), state.selected.column + (Number(dc) || 0), { extend });
    }

    /** The cell under the pointer (or the one an event was dispatched on). */
    function cellFromEvent(event) {
        const target = event?.target;
        if (!target || typeof target.closest !== 'function') return null;
        const td = target.closest('td[data-cell]');
        if (!td) return null;
        return decodeCellKey(Number(td.dataset.cell));
    }

    function ensureFillHandle() {
        if (!live.fillHandle) {
            live.fillHandle = document.createElement('div');
            live.fillHandle.className = 'plexisum-fill-handle';
            live.fillHandle.setAttribute('aria-hidden', 'true');
            live.fillHandle.addEventListener('mousedown', (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (live.activeEdit) api.finishEdit(true, null);
                live.fillDrag = { source: api.rangeBounds(), moved: false };
                document.addEventListener('mousemove', api.onFillMove);
                document.addEventListener('mouseup', api.onFillUp);
            });
        }
        gridWrap.appendChild(live.fillHandle);
    }
    Object.assign(api, { loadSheet, renderSheetTabs, updateDirtyUi, paintCell, paintAll, buildGrid, rangeBounds, paintSelection, positionFillHandle, selectCell, moveSelection, cellFromEvent, ensureFillHandle });


    // The scroll handler used to call api.positionFillHandle() on every
    // event; that reads layout twice via getBoundingClientRect(). Coalesce a
    // whole scroll burst into one frame so the measurement runs at most once
    // per paint.
    const fillHandleScroll = createFrameCoalescer(() => api.positionFillHandle());
    gridWrap.addEventListener('scroll', () => fillHandleScroll.schedule(), { passive: true });
}
