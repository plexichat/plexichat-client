/**
 * The DOM surface over the Univer canvas: the virtualised accessibility row
 * tree, column/row resize grips, drag range selection, the fill handle and
 * keyboard navigation.
 *
 * Lifted verbatim out of the workspace grid module, which had grown past the
 * 1000-line gate. Every entry point is installed on ``api`` under the name the
 * grid used before the move, so callers keep working unchanged.
 */

import { MAX_ROWS, MAX_COLUMNS, buildFillSeries, clampIndex, columnLabel, computeVisibleWindow } from './helpers.js';
import { resizeSizeFromKey, labelResizeGrip } from './resize-keyboard.js';
import { fillKeyActivates, fillTargetBelow, labelFillHandle } from './fill-keyboard.js';

export function installGridSurface({ state, api, root, gridHostEl, columnHeaders }) {
    // Render key for the column strip; the strip is a pure function of the
    // column count and the filtered columns, so an unchanged repaint is skipped.
    let columnHeaderKey = null;

    // ── Accessible semantics + virtualized rows ────────────────────────────
    // The sheet can address 1,000,000 rows. Rendering them all would be
    // impossible, so only the visible slice (plus overscan) exists in the DOM
    // as an accessibility tree; the canvas remains the visual surface.
    let virtualWindowKey = null;
    // Rows currently in the a11y tree, keyed by absolute row index. A scroll
    // shifts the window by a row or two, so the overlapping rows are reused
    // instead of tearing down and recreating the whole slice (and every cell
    // in it) on each frame.
    const virtualRowEls = new Map();
    // Everything a rendered row's contents depend on besides its index. When
    // it changes the pooled rows would be stale, so the pool is rebuilt.
    let virtualRowShape = null;
    const A11Y_ROW_HEIGHT = 24;

    function a11yRowsEl() {
        let host = gridHostEl?.querySelector?.('.plexisum-a11y-rows');
        if (!host && gridHostEl?.appendChild) {
            host = document.createElement('div');
            host.className = 'plexisum-a11y-rows';
            host.setAttribute('role', 'rowgroup');
            host.setAttribute('aria-label', 'Visible grid rows');
            gridHostEl.appendChild(host);
        }
        return host;
    }

    function virtualCellLabel(row, column) {
        const cellData = state.cells.get(api.cellKey(row, column));
        const value = cellData?.value_type === 'formula'
            ? (cellData.computed ?? cellData.formula ?? '')
            : (cellData?.value ?? '');
        return `${columnLabel(column)}${row + 1}${value == null || value === '' ? '' : ` ${String(value)}`}`;
    }

    function buildVirtualRow(row, columnCount, range, rowHeight) {
        const rowEl = document.createElement('div');
        rowEl.className = 'plexisum-a11y-row';
        rowEl.setAttribute('role', 'row');
        rowEl.setAttribute('aria-rowindex', String(row + 1));
        rowEl.style.height = `${rowHeight}px`;
        const header = document.createElement('div');
        header.className = 'plexisum-a11y-rowheader';
        header.setAttribute('role', 'rowheader');
        header.setAttribute('aria-rowindex', String(row + 1));
        header.textContent = String(row + 1);
        rowEl.appendChild(header);
        const selectedRowStart = Math.min(range.startRow, range.endRow);
        const selectedRowEnd = Math.max(range.startRow, range.endRow);
        const selectedColumnStart = Math.min(range.startColumn, range.endColumn);
        const selectedColumnEnd = Math.max(range.startColumn, range.endColumn);
        for (let column = 0; column < columnCount; column += 1) {
            const cell = document.createElement('div');
            cell.className = 'plexisum-a11y-cell';
            cell.setAttribute('role', 'gridcell');
            cell.setAttribute('aria-rowindex', String(row + 1));
            cell.setAttribute('aria-colindex', String(column + 1));
            const selected = row >= selectedRowStart && row <= selectedRowEnd
                && column >= selectedColumnStart && column <= selectedColumnEnd;
            cell.setAttribute('aria-selected', selected ? 'true' : 'false');
            cell.setAttribute('aria-label', virtualCellLabel(row, column));
            rowEl.appendChild(cell);
        }
        return rowEl;
    }

    // A reused row keeps its structure (same row, same shape), but the cell
    // values behind it may have changed since it was built; re-sync the labels
    // so a reused row is never staler than a rebuilt one.
    function refreshVirtualRowLabels(rowEl, row, columnCount) {
        const cells = rowEl.children;
        for (let column = 0; column < columnCount; column += 1) {
            const cell = cells[column + 1];
            if (cell) cell.setAttribute('aria-label', virtualCellLabel(row, column));
        }
    }

    function renderVirtualRows(force = false) {
        const host = a11yRowsEl();
        if (!host) return null;
        const rowHeight = state.rowHeights?.values?.().next?.().value || A11Y_ROW_HEIGHT;
        const view = computeVisibleWindow({
            scrollTop: state.scrollTop ?? gridHostEl.scrollTop ?? 0,
            viewportHeight: gridHostEl.clientHeight || 600,
            rowHeight,
            totalRows: MAX_ROWS,
            overscan: 8,
        });
        const columnCount = Math.max(1, Math.min(state.columnCount || 52, 52));
        const range = state.selectedRange || {
            startRow: state.selectedRow, startColumn: state.selectedColumn,
            endRow: state.selectedRow, endColumn: state.selectedColumn,
        };
        const key = `${view.startRow}:${view.endRow}:${columnCount}:${range.startRow}:${range.startColumn}:${range.endRow}:${range.endColumn}`;
        if (!force && key === virtualWindowKey) return host;
        virtualWindowKey = key;

        host.style.transform = `translateY(${view.offsetY}px)`;
        gridHostEl.setAttribute?.('aria-rowcount', String(MAX_ROWS));
        gridHostEl.setAttribute?.('aria-colcount', String(MAX_COLUMNS));

        const shape = `${columnCount}:${range.startRow}:${range.startColumn}:${range.endRow}:${range.endColumn}:${view.rowHeight}`;
        if (force || shape !== virtualRowShape || !host.firstChild) {
            virtualRowShape = shape;
            virtualRowEls.clear();
            host.innerHTML = '';
            for (let row = view.startRow; row <= view.endRow; row += 1) {
                const rowEl = buildVirtualRow(row, columnCount, range, view.rowHeight);
                virtualRowEls.set(row, rowEl);
                host.appendChild(rowEl);
            }
            return host;
        }

        // Scroll-only change: keep the rows that are still inside the window
        // and only create the ones entering it. Walk bottom-up so a new row is
        // inserted before its already-rendered successor and the slice keeps
        // its row order without re-appending the kept rows.
        for (const [row, rowEl] of virtualRowEls) {
            if (row < view.startRow || row > view.endRow) {
                rowEl.remove();
                virtualRowEls.delete(row);
            } else {
                refreshVirtualRowLabels(rowEl, row, columnCount);
            }
        }
        let nextRowEl = null;
        for (let row = view.endRow; row >= view.startRow; row -= 1) {
            let rowEl = virtualRowEls.get(row);
            if (!rowEl) {
                rowEl = buildVirtualRow(row, columnCount, range, view.rowHeight);
                virtualRowEls.set(row, rowEl);
                if (nextRowEl) host.insertBefore(rowEl, nextRowEl);
                else host.appendChild(rowEl);
            }
            nextRowEl = rowEl;
        }
        return host;
    }

    function installVirtualGrid() {
        if (!gridHostEl || gridHostEl.dataset?.virtualGridInstalled === '1') return;
        if (gridHostEl.dataset) gridHostEl.dataset.virtualGridInstalled = '1';
        // Scroll fires far faster than paint. renderVirtualRows() reads layout
        // (gridHostEl.scrollTop / clientHeight) on every call, so coalesce the
        // burst into at most one pass per animation frame.
        let scrollFrame = 0;
        const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
            ? globalThis.requestAnimationFrame.bind(globalThis)
            : (cb) => setTimeout(cb, 0);
        gridHostEl.addEventListener?.('scroll', () => {
            if (scrollFrame) return;
            scrollFrame = scheduleFrame(() => {
                scrollFrame = 0;
                renderVirtualRows();
            });
        }, { passive: true });
        renderVirtualRows(true);
    }

    installVirtualGrid();

    // ── Column / row resize by dragging ────────────────────────────────────
    const MIN_COLUMN_WIDTH = 24;
    const MAX_COLUMN_WIDTH = 600;
    const MIN_ROW_HEIGHT = 16;
    const MAX_ROW_HEIGHT = 240;

    function renderRowHeaderStrip() {
        const host = root.querySelector('.plexisum-row-headers');
        if (!host) return;
        // loadViewport() re-runs after unrelated presence/remote deltas, and
        // the row headers are a pure function of the visible row count. Keep
        // the key on the host so a rebuilt surface cannot reuse it, and force
        // a rebuild when the strip was externally cleared.
        const count = Math.max(1, Math.min(state.rowCount || 50, 200));
        const key = JSON.stringify([count]);
        if (key === host._rowHeaderRenderKey && host.firstChild) return;
        host._rowHeaderRenderKey = key;
        host.innerHTML = '';
        for (let row = 0; row < count; row += 1) {
            const header = document.createElement('div');
            header.className = 'plexisum-row-header';
            header.setAttribute('role', 'rowheader');
            header.setAttribute('aria-label', `Row ${row + 1}`);
            header.textContent = String(row + 1);
            const grip = document.createElement('span');
            grip.className = 'plexisum-row-resize-grip';
            grip.setAttribute('role', 'separator');
            grip.setAttribute('aria-label', `Resize row ${row + 1}`);
            grip.dataset.resizeIndex = String(row);
            labelResizeGrip(grip, {
                min: MIN_ROW_HEIGHT,
                max: MAX_ROW_HEIGHT,
                value: state.rowHeights.get(row) ?? GRID_ROW_HEIGHT,
                label: `Resize row ${row + 1}`,
                orientation: 'horizontal',
            });
            grip.addEventListener('mousedown', (event) => {
                event.stopPropagation();
                beginRowResize(event, row);
            });
            // Keyboard parity with the drag path for row heights.
            grip.addEventListener('keydown', (event) => {
                const current = state.rowHeights.get(row) ?? GRID_ROW_HEIGHT;
                const next = resizeSizeFromKey(event.key, current, MIN_ROW_HEIGHT, MAX_ROW_HEIGHT);
                if (next === null) return;
                event.preventDefault();
                event.stopPropagation();
                applyRowHeight(row, next);
                grip.setAttribute('aria-valuenow', String(next));
                api.setStatus(`Row ${row + 1} resized`, 'success');
            });
            header.appendChild(grip);
            host.appendChild(header);
        }
    }

    function applyResizeToEngine(kind, index, size) {
        const handle = state.univerHandle;
        if (!handle) return;
        if (kind === 'column' && typeof handle.setColumnWidths === 'function') {
            handle.setColumnWidths([{ column: index, width: size }]);
        } else if (kind === 'row') {
            if (typeof handle.setRowHeights === 'function') handle.setRowHeights([{ row: index, height: size }]);
            else if (typeof handle.setRowHeight === 'function') handle.setRowHeight(index, size);
        }
    }

    // Shared size writers: the pointer drag and the keyboard handler both go
    // through these, so arrow keys mutate exactly the same state and engine
    // size as a mouse resize.
    function applyColumnWidth(column, width) {
        const value = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(width)));
        state.columnWidths.set(column, value);
        applyResizeToEngine('column', column, value);
        document.documentElement?.style?.setProperty?.(`--plexisum-col-${column}-width`, `${value}px`);
        return value;
    }

    function applyRowHeight(row, height) {
        const value = Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, Math.round(height)));
        state.rowHeights.set(row, value);
        applyResizeToEngine('row', row, value);
        return value;
    }

    function updateResizeGripValue(kind, index, value) {
        const selector = kind === 'column'
            ? `.plexisum-col-resize-grip[data-resize-index="${index}"]`
            : `.plexisum-row-resize-grip[data-resize-index="${index}"]`;
        root.querySelector(selector)?.setAttribute?.('aria-valuenow', String(value));
    }

    function beginColumnResize(event, column) {
        if (!event || (event.button !== undefined && event.button !== 0)) return false;
        const startX = Number(event.clientX) || 0;
        const startWidth = state.columnWidths.get(column) ?? GRID_COLUMN_WIDTH;
        // mousemove fires far faster than paint. Each run writes engine state
        // and a CSS custom property on <html>, so keep the latest width and
        // apply it at most once per animation frame (last event wins).
        let resizeFrame = 0;
        let latestWidth = startWidth;
        const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
            ? globalThis.requestAnimationFrame.bind(globalThis)
            : (cb) => setTimeout(cb, 0);
        const cancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
            ? globalThis.cancelAnimationFrame.bind(globalThis)
            : clearTimeout;
        const apply = () => {
            resizeFrame = 0;
            const value = applyColumnWidth(column, latestWidth);
            updateResizeGripValue('column', column, value);
        };
        const move = (moveEvent) => {
            latestWidth = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, startWidth + Number(moveEvent.clientX) - startX));
            if (resizeFrame) return;
            resizeFrame = scheduleFrame(apply);
        };
        const end = () => {
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', end);
            if (resizeFrame) {
                try { cancelFrame(resizeFrame); } catch {}
                apply();
            }
            api.setStatus(`Column ${columnLabel(column)} resized`, 'success');
        };
        move.startWidth = startWidth;
        beginColumnResize._active = { move, end };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', end);
        if (typeof event.preventDefault === 'function') event.preventDefault();
        return true;
    }

    function beginRowResize(event, row) {
        if (!event || (event.button !== undefined && event.button !== 0)) return false;
        const startY = Number(event.clientY) || 0;
        const startHeight = state.rowHeights.get(row) ?? GRID_ROW_HEIGHT;
        // Same burst coalescing as column resize: one engine height write per
        // animation frame instead of one per mousemove.
        let resizeFrame = 0;
        let latestHeight = startHeight;
        const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
            ? globalThis.requestAnimationFrame.bind(globalThis)
            : (cb) => setTimeout(cb, 0);
        const cancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
            ? globalThis.cancelAnimationFrame.bind(globalThis)
            : clearTimeout;
        const apply = () => {
            resizeFrame = 0;
            const value = applyRowHeight(row, latestHeight);
            updateResizeGripValue('row', row, value);
        };
        const move = (moveEvent) => {
            latestHeight = Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, startHeight + Number(moveEvent.clientY) - startY));
            if (resizeFrame) return;
            resizeFrame = scheduleFrame(apply);
        };
        const end = () => {
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', end);
            if (resizeFrame) {
                try { cancelFrame(resizeFrame); } catch {}
                apply();
            }
            api.setStatus(`Row ${row + 1} resized`, 'success');
        };
        beginRowResize._active = { move, end };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', end);
        if (typeof event.preventDefault === 'function') event.preventDefault();
        return true;
    }

    // ── Drag range selection ───────────────────────────────────────────────
    // The engine paints to a canvas; this overlay is the DOM affordance that
    // highlights the selected block and lets a pointer drag extend it.
    const GRID_ROW_HEIGHT = 24;
    const GRID_COLUMN_WIDTH = 96;
    const GRID_ROW_HEADER_WIDTH = 48;
    const GRID_COLUMN_HEADER_HEIGHT = 24;
    let dragAnchor = null;
    let dragging = false;
    // mousemove fires far faster than paint. Each drag run used to read layout
    // (cellFromPoint -> getBoundingClientRect) and rewrite the selection
    // overlay styles on every event. Cache the host rect once per drag and
    // coalesce the DOM writes into one animation frame (last move wins).
    const dragScheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
        ? globalThis.requestAnimationFrame.bind(globalThis)
        : (cb) => setTimeout(cb, 0);
    const dragCancelFrame = (typeof globalThis.cancelAnimationFrame === 'function')
        ? globalThis.cancelAnimationFrame.bind(globalThis)
        : clearTimeout;
    let selectionFrame = 0;
    let selectionRect = null;
    let fillFrame = 0;
    let fillRect = null;

    function selectionOverlayEl() {
        let overlay = gridHostEl?.querySelector?.('.plexisum-selection-overlay');
        if (!overlay && gridHostEl?.appendChild) {
            overlay = document.createElement('div');
            overlay.className = 'plexisum-selection-overlay';
            overlay.setAttribute('aria-hidden', 'true');
            gridHostEl.appendChild(overlay);
        }
        return overlay;
    }

    function renderSelectionOverlay() {
        const overlay = selectionOverlayEl();
        if (!overlay) return;
        const range = state.selectedRange;
        if (!range) { overlay.classList.remove('is-visible'); return; }
        const r0 = Math.min(range.startRow, range.endRow);
        const r1 = Math.max(range.startRow, range.endRow);
        const c0 = Math.min(range.startColumn, range.endColumn);
        const c1 = Math.max(range.startColumn, range.endColumn);
        overlay.style.left = `${GRID_ROW_HEADER_WIDTH + c0 * GRID_COLUMN_WIDTH}px`;
        overlay.style.top = `${GRID_COLUMN_HEADER_HEIGHT + r0 * GRID_ROW_HEIGHT}px`;
        overlay.style.width = `${(c1 - c0 + 1) * GRID_COLUMN_WIDTH}px`;
        overlay.style.height = `${(r1 - r0 + 1) * GRID_ROW_HEIGHT}px`;
        overlay.classList.add('is-visible');
        overlay.classList.toggle('is-range', r0 !== r1 || c0 !== c1);
        renderFillHandle();
    }

    function cellFromPoint(clientX, clientY, cachedRect) {
        const rect = cachedRect || gridHostEl?.getBoundingClientRect?.() || { left: 0, top: 0 };
        const x = Number(clientX) - Number(rect.left) - GRID_ROW_HEADER_WIDTH;
        const y = Number(clientY) - Number(rect.top) - GRID_COLUMN_HEADER_HEIGHT;
        const column = clampIndex(Math.floor(x / GRID_COLUMN_WIDTH), 0, MAX_COLUMNS - 1);
        const row = clampIndex(Math.floor(y / GRID_ROW_HEIGHT), 0, MAX_ROWS - 1);
        return { row, column };
    }

    function beginDragSelection(event) {
        if (!event || (event.button !== undefined && event.button !== 0)) return false;
        if (event.target?.classList?.contains('plexisum-fill-handle')) return false;
        selectionRect = gridHostEl?.getBoundingClientRect?.() || null;
        const cell = cellFromPoint(event.clientX, event.clientY, selectionRect);
        // Shift-click extends the current selection from its original anchor
        // instead of starting a new one; the anchor also drives any drag that
        // follows, matching spreadsheet behaviour.
        if (event.shiftKey && state.selectedRange) {
            dragAnchor = {
                row: state.selectedRange.startRow,
                column: state.selectedRange.startColumn,
            };
        } else {
            dragAnchor = cell;
        }
        dragging = true;
        state.selectedRange = {
            startRow: dragAnchor.row, startColumn: dragAnchor.column,
            endRow: cell.row, endColumn: cell.column,
        };
        api.selectCell(cell.row, cell.column);
        renderSelectionOverlay();
        if (typeof event.preventDefault === 'function') event.preventDefault();
        document.addEventListener?.('mousemove', updateDragSelection);
        document.addEventListener?.('mouseup', endDragSelection);
        return true;
    }

    function updateDragSelection(event) {
        if (!dragging || !dragAnchor) return false;
        const cell = cellFromPoint(event.clientX, event.clientY, selectionRect);
        state.selectedRange = {
            startRow: dragAnchor.row,
            startColumn: dragAnchor.column,
            endRow: cell.row,
            endColumn: cell.column,
        };
        // State math stays per-event (cheap, no layout read); the overlay's
        // style/class writes are deferred and coalesced to one frame.
        if (!selectionFrame) {
            selectionFrame = dragScheduleFrame(() => {
                selectionFrame = 0;
                renderSelectionOverlay();
            });
        }
        return true;
    }

    function endDragSelection() {
        if (!dragging) return false;
        dragging = false;
        document.removeEventListener?.('mousemove', updateDragSelection);
        document.removeEventListener?.('mouseup', endDragSelection);
        if (selectionFrame) {
            try { dragCancelFrame(selectionFrame); } catch (_err) { /* noop */ }
            selectionFrame = 0;
        }
        renderSelectionOverlay();
        selectionRect = null;
        return true;
    }

    function installDragSelection() {
        if (!gridHostEl || gridHostEl.dataset?.dragSelectionInstalled === '1') return;
        if (gridHostEl.dataset) gridHostEl.dataset.dragSelectionInstalled = '1';
        gridHostEl.addEventListener?.('mousedown', beginDragSelection);
    }

    installDragSelection();

    // ── Fill handle ────────────────────────────────────────────────────────
    let fillSource = null;
    let fillTarget = null;
    let filling = false;

    function fillHandleEl() {
        let handle = gridHostEl?.querySelector?.('.plexisum-fill-handle');
        if (!handle && gridHostEl?.appendChild) {
            handle = document.createElement('div');
            handle.className = 'plexisum-fill-handle';
            labelFillHandle(handle, { label: 'Drag to fill a series' });
            gridHostEl.appendChild(handle);
        }
        return handle;
    }

    function renderFillHandle() {
        const handle = fillHandleEl();
        if (!handle) return;
        const range = state.selectedRange;
        if (!range || state.canEdit === false) {
            handle.style.display = 'none';
            return;
        }
        const r1 = Math.max(range.startRow, range.endRow);
        const c1 = Math.max(range.startColumn, range.endColumn);
        handle.style.left = `${GRID_ROW_HEADER_WIDTH + (c1 + 1) * GRID_COLUMN_WIDTH - 5}px`;
        handle.style.top = `${GRID_COLUMN_HEADER_HEIGHT + (r1 + 1) * GRID_ROW_HEIGHT - 5}px`;
        handle.style.display = 'block';
    }

    // Build the fill source from the current selection. Shared by the pointer
    // drag and the keyboard fill so both paths write the identical series.
    function buildFillSource() {
        const range = state.selectedRange;
        if (!range || state.canEdit === false) return null;
        const r0 = Math.min(range.startRow, range.endRow);
        const r1 = Math.max(range.startRow, range.endRow);
        const c0 = Math.min(range.startColumn, range.endColumn);
        const c1 = Math.max(range.startColumn, range.endColumn);
        const values = [];
        for (let r = r0; r <= r1; r += 1) {
            for (let c = c0; c <= c1; c += 1) {
                const cell = state.cells.get(api.cellKey(r, c));
                // Carry the formula text (not its computed value) so the fill
                // series can shift relative references. Plain values keep the
                // original behaviour.
                const raw = cell?.value_type === 'formula'
                    ? (cell?.formula ? `=${cell.formula}` : (cell?.computed ?? ''))
                    : (cell?.value ?? '');
                values.push(raw);
            }
        }
        return { r0, r1, c0, c1, values };
    }

    function beginFillDrag(event) {
        if (!event || (event.button !== undefined && event.button !== 0)) return false;
        const source = buildFillSource();
        if (!source) return false;
        fillSource = source;
        fillRect = gridHostEl?.getBoundingClientRect?.() || null;
        filling = true;
        if (typeof event.preventDefault === 'function') event.preventDefault();
        document.addEventListener?.('mousemove', updateFillDrag);
        document.addEventListener?.('mouseup', endFillDrag);
        return true;
    }

    function updateFillDrag(event) {
        if (!filling || !fillSource) return false;
        fillTarget = cellFromPoint(event.clientX, event.clientY, fillRect);
        // The preview is one class toggle; coalesce it so a drag burst does
        // not touch the overlay's class list on every mousemove.
        if (!fillFrame) {
            fillFrame = dragScheduleFrame(() => {
                fillFrame = 0;
                selectionOverlayEl()?.classList.add('is-fill-preview');
            });
        }
        return true;
    }

    function applyFill(source, target) {
        const down = target.row > source.r1;
        const right = target.column > source.c1;
        const up = target.row < source.r0;
        const left = target.column < source.c0;
        if (!down && !right && !up && !left) return 0;
        const positions = [];
        if (down) {
            for (let r = source.r1 + 1; r <= target.row; r += 1) {
                for (let c = source.c0; c <= source.c1; c += 1) positions.push({ row: r, column: c });
            }
        } else if (right) {
            for (let c = source.c1 + 1; c <= target.column; c += 1) {
                for (let r = source.r0; r <= source.r1; r += 1) positions.push({ row: r, column: c });
            }
        } else if (up) {
            for (let r = source.r0 - 1; r >= target.row; r -= 1) {
                for (let c = source.c0; c <= source.c1; c += 1) positions.push({ row: r, column: c });
            }
        } else {
            for (let c = source.c0 - 1; c >= target.column; c -= 1) {
                for (let r = source.r0; r <= source.r1; r += 1) positions.push({ row: r, column: c });
            }
        }
        if (!positions.length || positions.length > 10000) {
            if (positions.length > 10000) window.showToast('Fill is limited to 10,000 cells at a time', 'warning');
            return 0;
        }
        const reversed = up || left;
        const seed = reversed ? [...source.values].reverse() : source.values;
        const direction = down ? 'down' : right ? 'right' : up ? 'up' : 'left';
        const series = buildFillSeries(seed, positions.length, { direction });
        const entries = positions.map((position, index) => ({
            row: position.row,
            column: position.column,
            value: series[index],
        }));
        // Formulas must survive classification (literal mode forces text and
        // numbers only); value fills keep the cheaper literal path.
        const hasFormulas = series.some((value) => typeof value === 'string' && value.startsWith('='));
        void api.applyCellValues(entries, { literal: !hasFormulas });
        api.setStatus(`Filled ${entries.length} cell${entries.length === 1 ? '' : 's'}`, 'success');
        return entries.length;
    }

    function endFillDrag() {
        if (!filling) return false;
        filling = false;
        document.removeEventListener?.('mousemove', updateFillDrag);
        document.removeEventListener?.('mouseup', endFillDrag);
        if (fillFrame) {
            try { dragCancelFrame(fillFrame); } catch (_err) { /* noop */ }
            fillFrame = 0;
        }
        selectionOverlayEl()?.classList.remove('is-fill-preview');
        if (fillSource && fillTarget) applyFill(fillSource, fillTarget);
        fillSource = null;
        fillTarget = null;
        fillRect = null;
        return true;
    }

    function installFillHandle() {
        if (!gridHostEl || gridHostEl.dataset?.fillHandleInstalled === '1') return;
        if (gridHostEl.dataset) gridHostEl.dataset.fillHandleInstalled = '1';
        renderFillHandle();
        gridHostEl.addEventListener?.('mousedown', (event) => {
            if (event.target === fillHandleEl()) beginFillDrag(event);
        });
        // Keyboard parity: the handle is a real tab stop now, and Enter/Space
        // runs the same applyFill state writer the drag path ends in. With no
        // pointer target to drag to, the keyboard target is one row below the
        // selection (the common "fill down" gesture).
        fillHandleEl()?.addEventListener?.('keydown', (keyEvent) => {
            if (!fillKeyActivates(keyEvent.key)) return;
            keyEvent.preventDefault();
            keyEvent.stopPropagation();
            const source = buildFillSource();
            const target = fillTargetBelow(source);
            if (!source || !target) return;
            applyFill(source, target);
            // applyCellValues re-renders; re-focus the handle so repeated
            // presses keep working.
            fillHandleEl()?.focus?.();
        });
    }

    installFillHandle();

    // ── Keyboard navigation ────────────────────────────────────────────────
    // The renderer paints to a canvas, so there are no DOM cells to tab into.
    // The grid host itself is the focus target (see surface.js); these helpers
    // keep the workspace's selection model in sync with the keys a spreadsheet
    // user expects. Univer paints from the same state via selectCell().
    const NAV_DIRECTIONS = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
    };

    function cellIsBlank(row, column) {
        const cell = state.cells.get(api.cellKey(row, column));
        if (!cell) return true;
        const blankType = cell.value_type === 'blank' || !cell.value_type;
        return blankType && cell.value == null && !cell.formula;
    }

    /** Ctrl/Cmd+Arrow: jump to the edge of the current data block. */
    function findEdgeCell(row, column, dr, dc) {
        const maxRow = MAX_ROWS - 1;
        const maxColumn = MAX_COLUMNS - 1;
        const inBounds = (r, c) => r >= 0 && r <= maxRow && c >= 0 && c <= maxColumn;
        let r = row;
        let c = column;
        // From inside a run, walk to its far edge. From a blank cell — or a
        // cell that already sits at the edge of a run — skip blanks to the
        // first filled cell in that direction (spreadsheet Ctrl+Arrow).
        const seekingContent = cellIsBlank(r, c)
            || !inBounds(r + dr, c + dc)
            || cellIsBlank(r + dr, c + dc);
        let lastContent = null;
        while (inBounds(r + dr, c + dc)) {
            r += dr;
            c += dc;
            const blank = cellIsBlank(r, c);
            if (seekingContent) {
                if (!blank) {
                    lastContent = { row: r, column: c };
                    break;
                }
            } else {
                if (blank) break;
                lastContent = { row: r, column: c };
            }
        }
        if (lastContent) return lastContent;
        return { row: r, column: c };
    }

    function setSelectionTo(row, column, extend) {
        const maxRow = MAX_ROWS - 1;
        const maxColumn = MAX_COLUMNS - 1;
        const safeRow = clampIndex(row, 0, maxRow);
        const safeColumn = clampIndex(column, 0, maxColumn);
        const anchorRow = state.selectedRange?.startRow ?? state.selectedRow;
        const anchorColumn = state.selectedRange?.startColumn ?? state.selectedColumn;
        if (extend) {
            state.selectedRange = {
                startRow: anchorRow,
                startColumn: anchorColumn,
                endRow: safeRow,
                endColumn: safeColumn,
            };
        } else {
            state.selectedRange = {
                startRow: safeRow,
                startColumn: safeColumn,
                endRow: safeRow,
                endColumn: safeColumn,
            };
        }
        api.selectCell(safeRow, safeColumn);
        renderVirtualRows();
        if (gridHostEl && typeof gridHostEl.setAttribute === 'function') {
            gridHostEl.setAttribute('aria-rowindex', String(safeRow + 1));
            gridHostEl.setAttribute('aria-colindex', String(safeColumn + 1));
        }
        return state.selectedRange;
    }

    function moveSelection(dr, dc, { extend = false } = {}) {
        const baseRow = extend
            ? (state.selectedRange?.endRow ?? state.selectedRow)
            : state.selectedRow;
        const baseColumn = extend
            ? (state.selectedRange?.endColumn ?? state.selectedColumn)
            : state.selectedColumn;
        return setSelectionTo(baseRow + dr, baseColumn + dc, extend);
    }

    function collapseSelection() {
        const anchorRow = state.selectedRange?.startRow ?? state.selectedRow;
        const anchorColumn = state.selectedRange?.startColumn ?? state.selectedColumn;
        return setSelectionTo(anchorRow, anchorColumn, false);
    }

    function handleGridKeydown(event) {
        if (!event || event.altKey) return false;
        const key = String(event.key || '');
        const prevent = () => {
            if (typeof event.preventDefault === 'function') event.preventDefault();
        };
        const shift = Boolean(event.shiftKey);
        // Sheet actions are also reachable from the grid so keyboard users do
        // not have to leave the canvas to reach the sheet strip.
        if ((event.ctrlKey || event.metaKey) && shift && Array.isArray(state.sheets)) {
            const lower = key.toLowerCase();
            const activeSheet = state.sheets.find((sheet) => String(sheet.id) === String(state.activeSheetId));
            if (lower === 'd') {
                prevent();
                void api.duplicateSheet(activeSheet);
                return true;
            }
            if (lower === 'h') {
                prevent();
                void api.toggleSheetHidden(activeSheet);
                return true;
            }
        }
        const direction = NAV_DIRECTIONS[key];
        if (direction) {
            prevent();
            if (event.ctrlKey || event.metaKey) {
                const edge = findEdgeCell(state.selectedRow, state.selectedColumn, direction[0], direction[1]);
                setSelectionTo(edge.row, edge.column, shift);
            } else {
                moveSelection(direction[0], direction[1], { extend: shift });
            }
            return true;
        }
        if (key === 'Tab') {
            prevent();
            moveSelection(0, shift ? -1 : 1);
            return true;
        }
        if (key === 'Enter') {
            prevent();
            moveSelection(shift ? -1 : 1, 0);
            return true;
        }
        if (key === 'Home') {
            prevent();
            if (event.ctrlKey || event.metaKey) setSelectionTo(0, state.selectedColumn, shift);
            else setSelectionTo(state.selectedRow, 0, shift);
            return true;
        }
        if (key === 'End') {
            prevent();
            if (event.ctrlKey || event.metaKey) setSelectionTo(MAX_ROWS - 1, state.selectedColumn, shift);
            else setSelectionTo(state.selectedRow, MAX_COLUMNS - 1, shift);
            return true;
        }
        if (key === 'PageDown' || key === 'PageUp') {
            prevent();
            moveSelection(key === 'PageDown' ? 25 : -25, 0, { extend: shift });
            return true;
        }
        if (key === 'Escape') {
            prevent();
            collapseSelection();
            return true;
        }
        if (key === 'F2') {
            prevent();
            const inputEl = root.querySelector('.plexisum-formula-input');
            if (inputEl && typeof inputEl.focus === 'function') {
                inputEl.focus();
                if (typeof inputEl.select === 'function') inputEl.select();
            }
            return true;
        }
        return false;
    }

    function installKeyboardNavigation() {
        if (!gridHostEl || gridHostEl.dataset?.navInstalled === '1') return;
        if (gridHostEl.dataset) gridHostEl.dataset.navInstalled = '1';
        gridHostEl.setAttribute?.('tabindex', '0');
        gridHostEl.addEventListener?.('keydown', (event) => {
            handleGridKeydown(event);
        });
    }

    installKeyboardNavigation();

function renderColumnHeaderStrip() {
    const filteredKey = (Array.isArray(state.filters) ? state.filters : [])
        .map((f) => Number(f.column))
        .join(',');
    const key = `${state.columnCount}|${filteredKey}`;
    if (key === columnHeaderKey) return;
    columnHeaderKey = key;
    api.renderRowHeaderStrip();
    columnHeaders.innerHTML = '';
    const filteredColumns = new Set(
        (Array.isArray(state.filters) ? state.filters : []).map((f) => Number(f.column)),
    );
    // Cap at a sane number of columns; the strip is a quick filter affordance,
    // not a full column navigator (the grid itself scrolls columns).
    const count = Math.max(1, Math.min(state.columnCount, 52));
    for (let col = 0; col < count; col += 1) {
        const isFiltered = filteredColumns.has(col);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'plexisum-col-header';
        // Keep the native button role: the strip is a filter affordance, not a
        // table header row. role="columnheader" both overrode the button role
        // and required a row/grid parent this standalone strip does not have.
        if (isFiltered) btn.classList.add('is-filtered');
        btn.title = isFiltered
            ? `Column ${columnLabel(col)} has an active filter`
            : `Filter column ${columnLabel(col)}`;
        btn.setAttribute('aria-label', btn.title);
        const label = document.createElement('span');
        label.className = 'plexisum-col-header-label';
        label.textContent = columnLabel(col);
        const icon = document.createElement('i');
        icon.className = `ph ph-${isFiltered ? 'funnel-simple-fill' : 'funnel'} plexisum-col-header-icon`;
        icon.setAttribute('aria-hidden', 'true');
        btn.append(label, icon);
        const grip = document.createElement('span');
        grip.className = 'plexisum-col-resize-grip';
        grip.setAttribute('role', 'separator');
        grip.setAttribute('aria-label', `Resize column ${columnLabel(col)}`);
        grip.dataset.resizeIndex = String(col);
        labelResizeGrip(grip, {
            min: MIN_COLUMN_WIDTH,
            max: MAX_COLUMN_WIDTH,
            value: state.columnWidths.get(col) ?? GRID_COLUMN_WIDTH,
            label: `Resize column ${columnLabel(col)}`,
            orientation: 'vertical',
        });
        grip.addEventListener('mousedown', (event) => {
            event.stopPropagation();
            api.beginColumnResize(event, col);
        });
        // Keyboard parity: arrow keys/Home/End write the same width state and
        // engine size as the drag path, through the same shared writer.
        grip.addEventListener('keydown', (event) => {
            const current = state.columnWidths.get(col) ?? GRID_COLUMN_WIDTH;
            const next = resizeSizeFromKey(event.key, current, MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH);
            if (next === null) return;
            event.preventDefault();
            event.stopPropagation();
            api.applyColumnWidth(col, next);
            grip.setAttribute('aria-valuenow', String(next));
            api.setStatus(`Column ${columnLabel(col)} resized`, 'success');
        });
        btn.appendChild(grip);
        btn.addEventListener('click', () => void api.openFilterPanel(col));
        columnHeaders.appendChild(btn);
    }
}

    Object.assign(api, { renderColumnHeaderStrip, computeVisibleWindow, setSelectionTo, moveSelection, collapseSelection, cellIsBlank, findEdgeCell, a11yRowsEl, renderVirtualRows, installVirtualGrid, handleGridKeydown, installKeyboardNavigation, cellFromPoint, beginDragSelection, updateDragSelection, endDragSelection, renderSelectionOverlay, installDragSelection, renderRowHeaderStrip, beginColumnResize, beginRowResize, applyResizeToEngine, applyColumnWidth, applyRowHeight, fillHandleEl, renderFillHandle, beginFillDrag, updateFillDrag, applyFill, endFillDrag, installFillHandle });
}
