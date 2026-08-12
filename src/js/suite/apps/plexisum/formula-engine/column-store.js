/**
 * Column-major cell store for the formula engine's bulk range reader.
 *
 * The workspace's string-keyed Map costs a template-string allocation +
 * string hash on every one of the ~100k reads a range aggregate performs.
 * A column-major store (Map<col, Array<row -> cell|null>>) turns a read
 * into ONE Map.get for the column plus ONE array index - roughly 40x
 * cheaper - and a whole column can be served as a flat array in a single
 * call through the evaluator's rangeReader option.
 *
 * This module is the single home for the rangeReader implementation so the
 * padding/fast-path rules are defined exactly once and shared by:
 *   - the app's ClientFormulaRuntime (production),
 *   - tests/bench/helpers.mjs (benchmark harness),
 *   - tests/unit/formula-engine.test.mjs (unit tests).
 */

/**
 * Build a rangeReader closure over a column-major index.
 *
 * The returned function matches the evaluator's contract:
 *   (sheet, minRow, maxRow, minCol, maxCol) => row-major flat array of raw
 *   cell objects (nulls for empty cells), or null to fall back to per-cell
 *   resolver reads.
 *
 * Single-column ranges are served with a native fast path (the backing
 * array itself when it covers the range exactly, otherwise a padded copy);
 * multi-column ranges are assembled row by row to match the evaluator's
 * row-major derivation (r = minRow + i/width).
 *
 * The reader closes over the `columns` Map reference (not a snapshot), so
 * callers that mutate the index in place - the app's ClientFormulaRuntime
 * rebuilds/patches it on every edit - keep seeing fresh data without
 * recreating the reader.
 *
 * @param {Map<number, Array<object|null>>} columns - col -> row-indexed cells
 * @returns {(sheet, minRow, maxRow, minCol, maxCol) => Array|null}
 */
export function createRangeReader(columns) {
    return (sheet, minRow, maxRow, minCol, maxCol) => {
        const rows = maxRow - minRow + 1;
        if (minCol === maxCol) {
            const arr = columns.get(minCol);
            if (!arr) return null;
            // Dense full-column fast path: the range covers exactly the
            // populated portion, so hand back the array itself (read-only)
            // and skip the copy.
            if (minRow === 0 && arr.length === rows) return arr;
            // Pad with null to exactly `rows` entries: a sparse column's
            // .slice() would return fewer entries than the range spans,
            // silently shortening ranges (e.g. B1:B3 reading 2 cells) and
            // corrupting shape checks like SUMPRODUCT's.
            const out = new Array(rows);
            for (let i = 0; i < rows; i++) out[i] = arr[minRow + i] || null;
            return out;
        }
        const width = maxCol - minCol + 1;
        const out = new Array((maxRow - minRow + 1) * width);
        let idx = 0;
        for (let r = minRow; r <= maxRow; r++) {
            for (let c = minCol; c <= maxCol; c++) {
                const arr = columns.get(c);
                out[idx++] = (arr && arr[r]) || null;
            }
        }
        return out;
    };
}

/**
 * Populate a column-major index from a "row:col" -> cell object Map.
 *
 * Shared by createColumnStore (builds a fresh index) and the app's
 * ClientFormulaRuntime._rebuildColumns (which calls this after clear() so
 * its rangeReader keeps closing over the same Map object).
 *
 * @param {Map<number, Array<object|null>>} columns - index to fill
 * @param {Map<string, object|null>} cells - "row:col" -> cell object
 */
const RANGE_MAX_COLUMNS = 16_384;

// Decode a cell map key into {row, col}. The workspace's live cell map is
// keyed by a packed numeric key (row * 16384 + col) for speed - no template
// string allocation on the hot set path - while the unit tests and some
// callers key the map with "row:col" strings. Accept both so the shared
// column-major index works for either convention.
function decodeCellKey(key) {
    if (typeof key === 'number') {
        return { row: Math.floor(key / RANGE_MAX_COLUMNS), col: key % RANGE_MAX_COLUMNS };
    }
    const sep = key.indexOf(':');
    const row = Number(key.slice(0, sep));
    const col = Number(key.slice(sep + 1));
    return { row, col };
}

export function populateColumnIndex(columns, cells) {
    for (const [key, cell] of cells) {
        if (!cell) continue;
        const { row, col } = decodeCellKey(key);
        if (!Number.isFinite(row) || !Number.isFinite(col)) continue;
        let arr = columns.get(col);
        if (!arr) {
            arr = [];
            columns.set(col, arr);
        }
        arr[row] = cell;
    }
}

/**
 * Build a column-major store from a "row:col" -> cell object Map.
 *
 * Returns the columns index, a per-cell resolver reading from it, and a
 * rangeReader built on top - everything the engine needs to take the bulk
 * range path. Used by the benchmark harness and unit tests; the app keeps
 * its own index (patched incrementally) but shares the same rangeReader
 * factory and populateColumnIndex.
 *
 * @param {Map<string, object|null>} cells - "row:col" -> cell object
 * @returns {{ columns: Map, resolver: Function, rangeReader: Function }}
 */
export function createColumnStore(cells) {
    const columns = new Map();
    populateColumnIndex(columns, cells);
    const resolver = (sheet, row, col) => {
        const arr = columns.get(col);
        return (arr && arr[row]) || null;
    };
    return { columns, resolver, rangeReader: createRangeReader(columns) };
}
