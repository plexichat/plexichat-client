/** Fill-handle drag: preview the target rectangle and replicate the source cells. */
import { MAX_ROWS, MAX_COLUMNS, cellKey } from '../sheet-coords.js';
export function installFill(ctx) {
    const { state, cellEls, api, live } = ctx;
    // ── fill drag: replicate the selection into a dragged rectangle ──────
    function fillTargetBounds(source, hovered) {
        return {
            rowStart: source.rowStart,
            columnStart: source.columnStart,
            rowEnd: Math.max(source.rowEnd, Math.min(MAX_ROWS - 1, hovered.row)),
            columnEnd: Math.max(source.columnEnd, Math.min(MAX_COLUMNS - 1, hovered.col)),
        };
    }

    function paintFillTarget(bounds) {
        const next = new Set();
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                next.add(cellKey(r, c));
            }
        }
        for (const key of live.fillTargetKeys) {
            if (!next.has(key)) cellEls.get(key)?.classList.remove('is-fill-target');
        }
        for (const key of next) {
            if (!live.fillTargetKeys.has(key)) cellEls.get(key)?.classList.add('is-fill-target');
        }
        live.fillTargetKeys = next;
    }

    function clearFillTarget() {
        for (const key of live.fillTargetKeys) {
            cellEls.get(key)?.classList.remove('is-fill-target');
        }
        live.fillTargetKeys = new Set();
    }

    function applyFill(source, hovered) {
        const bounds = api.fillTargetBounds(source, hovered);
        const sourceRows = source.rowEnd - source.rowStart + 1;
        const sourceCols = source.columnEnd - source.columnStart + 1;
        const writes = [];
        for (let r = bounds.rowStart; r <= bounds.rowEnd; r += 1) {
            for (let c = bounds.columnStart; c <= bounds.columnEnd; c += 1) {
                // Cells inside the source rectangle are untouched.
                if (r >= source.rowStart && r <= source.rowEnd && c >= source.columnStart && c <= source.columnEnd) {
                    continue;
                }
                const srcRow = source.rowStart + ((r - source.rowStart) % sourceRows);
                const srcCol = source.columnStart + ((c - source.columnStart) % sourceCols);
                const srcCell = state.cells.get(cellKey(srcRow, srcCol));
                let cell = null;
                if (srcCell) {
                    cell = {
                        row: r,
                        column: c,
                        value_type: srcCell.value_type || 'blank',
                        value: srcCell.value ?? null,
                        formula: srcCell.formula ?? null,
                        style: srcCell.style ?? null,
                    };
                }
                writes.push({ row: r, column: c, cell });
            }
        }
        if (writes.length) api.commitWrites(writes);
    }

    function onFillMove(event) {
        if (!live.fillDrag) return;
        const position = api.cellFromEvent(event);
        if (position) api.paintFillTarget(api.fillTargetBounds(live.fillDrag.source, position));
    }

    function onFillUp(event) {
        if (!live.fillDrag) return;
        const position = api.cellFromEvent(event);
        const source = live.fillDrag.source;
        live.fillDrag = null;
        api.clearFillTarget();
        document.removeEventListener('mousemove', api.onFillMove);
        document.removeEventListener('mouseup', api.onFillUp);
        if (position) api.applyFill(source, position);
    }
    Object.assign(api, { fillTargetBounds, paintFillTarget, clearFillTarget, applyFill, onFillMove, onFillUp });
}