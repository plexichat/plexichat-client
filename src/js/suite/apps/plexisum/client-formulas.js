/**
 * PlexiSum Client Formula Bridge
 *
 * Ties the modular client-side formula engine to a workspace cell map.
 * Formula cells are evaluated locally for instant feedback (no server
 * round-trip), and the indexed DependencyIndex guarantees that only
 * formulas whose inputs changed are recomputed.
 *
 * The server remains the source of truth for persistence; the client
 * evaluation is a fast display path that keeps the grid responsive.
 */

import { createFormulaEngine } from './formula-engine/index.js';
import { createRangeReader, populateColumnIndex } from './formula-engine/column-store.js';
import { DependencyIndex } from './formula-engine/dependency-index.js';
import { detectContentType, formatSmartValue, idealAlignment } from './dynamic-format.js';
import { explainFormulaError, normalizeFormulaError, renderErrorTooltip, attachFormulaErrorTooltips } from './formula-engine/error-explain.js';

const MAX_COLUMNS = 16_384;

/**
 * ClientFormulaRuntime
 *
 * Owns one shared FormulaEvaluator + one dependency index for a workbook.
 * The resolver reads from a caller-provided cell map, so it always sees
 * the latest committed/optimistic values.
 */
export class ClientFormulaRuntime {
    constructor(cells, options = {}) {
        this.cells = cells; // Map keyed by numeric (row*16384+col) OR "row:col"
        // Detect which key convention the caller uses so the same code path
        // serves the production workspace (packed numeric keys, no string
        // allocation on the hot set path) and the string-keyed unit tests.
        // An empty map (the liveCells passed at construction, filled later)
        // defaults to numeric - which is what the workspace uses.
        this._numericKeys = this._detectNumericKeys();
        // Column-major shadow index: Map<col, Array<row -> cell|null>>.
        //
        // The workspace's string-keyed Map costs a template-string allocation
        // + string hash on every one of the ~100k reads a range aggregate
        // performs. Column-major plain arrays turn a read into ONE Map.get
        // for the column plus ONE array index - roughly 40x cheaper, and a
        // whole column can be served as a flat .slice() in a single call
        // through the evaluator's rangeReader. Kept in sync at the same
        // points the dependency index is refreshed (indexFormulas for bulk
        // loads, recomputeAffected for incremental edits).
        this._columns = new Map();
        this._resolver = (sheet, row, col) => {
            const arr = this._columns.get(col);
            return (arr && arr[row]) || null;
        };
        this.engine = createFormulaEngine({
            namedRanges: options.namedRanges || {},
            maxDependencies: options.maxDependencies,
            maxCallDepth: options.maxCallDepth,
            // Bulk range reader: serves a whole block as a ROW-MAJOR flat
            // array of raw cell objects (the evaluator derives row/col from
            // the flat index as r = minRow + i/width). Shared implementation
            // (column-store.js) is also used by the bench and unit tests so
            // the padding/fast-path rules live in exactly one place. The
            // reader closes over this._columns (not a snapshot), so
            // incremental _syncColumns/_rebuildColumns edits are always
            // visible without recreating it.
            rangeReader: createRangeReader(this._columns),
        });
        // Indexed reverse/forward dependency graph. Re-registering one
        // formula touches only its own edges; the old engine scanned every
        // reverse bucket on each registration (O(n²) over a full sheet).
        this.recalc = new DependencyIndex();
        // Input snapshots power dirty tracking: after a formula is computed we
        // remember the values of the cells it reads. A later edit recomputes
        // the formula only when one of those values (or the formula text)
        // actually changed, so an echo/duplicate delta is a no-op instead of
        // a full transitive recalculation.
        this._inputSnapshots = new Map();
        this._skippedRecomputations = 0;
    }

    /** Signature of the cells a formula reads, used for dirty checking. */
    _readInputs(row, col) {
        const values = [];
        for (const ref of this.recalc.getRefs(row, col)) {
            const sep = ref.indexOf(':');
            const r = Number(ref.slice(0, sep));
            const c = Number(ref.slice(sep + 1));
            const cell = this.cells.get(this._encode(r, c));
            // Formula inputs read their last computed result from the index;
            // recomputeAffected returns values to the caller rather than
            // writing cell.computed itself.
            const computed = cell && cell.formula ? this.recalc.getComputed(r, c) : undefined;
            const value = computed !== undefined ? computed : (cell ? cell.value : null);
            values.push(value);
        }
        return { formula: this.recalc.getFormula(row, col), values };
    }

    /** True when a dependent's inputs are byte-for-byte what it last saw. */
    _inputsUnchanged(key, row, col) {
        const snapshot = this._inputSnapshots.get(key);
        if (!snapshot) return false;
        if (snapshot.formula !== this.recalc.getFormula(row, col)) return false;
        const current = this._readInputs(row, col);
        if (current.values.length !== snapshot.values.length) return false;
        for (let i = 0; i < current.values.length; i++) {
            if (!Object.is(current.values[i], snapshot.values[i])) return false;
        }
        return true;
    }

    /** Counters used by the perf regression tests. */
    get dirtyStats() {
        return {
            skipped: this._skippedRecomputations,
            snapshots: this._inputSnapshots.size,
        };
    }

    /**
     * Detect whether `this.cells` is keyed by packed numeric keys or
     * "row:col" strings. Sampled once; an empty map (liveCells at
     * construction) defaults to numeric to match the workspace.
     * @returns {boolean} true when keys are numeric
     */
    _detectNumericKeys() {
        for (const key of this.cells.keys()) {
            return typeof key === 'number';
        }
        return true;
    }

    /** Encode a (row, col) pair using the detected map key convention. */
    _encode(row, col) {
        return this._numericKeys ? row * MAX_COLUMNS + col : `${row}:${col}`;
    }

    /**
     * Decode a cell key into {row, col}.
     *
     * The key's own type decides the convention, not the map's: the live
     * cell map uses packed numeric keys (``row * MAX_COLUMNS + col``) while
     * the DependencyIndex always hands back ``"row:col"`` string
     * keys. Branching on the key type (instead of ``_numericKeys``) lets
     * ``recomputeAffected`` decode the engine's string keys even when the
     * map itself is numeric-keyed (the production workspace). The previous
     * numeric coercion produced NaN coordinates and silently skipped every
     * dependent formula on incremental edits.
     */
    _decode(key) {
        if (typeof key === 'number') {
            return { row: Math.floor(key / MAX_COLUMNS), col: key % MAX_COLUMNS };
        }
        const sep = key.indexOf(':');
        return { row: Number(key.slice(0, sep)), col: Number(key.slice(sep + 1)) };
    }

    /**
     * Rebuild the column-major shadow index from the live cell map.
     * O(cells), called on bulk loads / remote ops alongside indexFormulas().
     * Reuses the shared populateColumnIndex so the index-build logic lives in
     * exactly one place; clear() keeps this._columns the same Map object so
     * the rangeReader (which closes over it) stays valid.
     */
    _rebuildColumns() {
        this._columns.clear();
        populateColumnIndex(this._columns, this.cells);
    }

    /**
     * Public entry point to sync the column-major shadow index after a
     * mutation that does NOT trigger a recompute (e.g. a style-only patch
     * that replaces the cell object). Mirrors the workspace change shape.
     * @param {Array} changes - [{row, column}] cells whose object changed
     */
    syncCells(changes) {
        this._syncColumns(changes || []);
    }

    /**
     * Patch the column-major shadow index for a batch of changed cells.
     * Mirrors the workspace's `{row, column}` change shape and the engine's
     * `{row, col}`.
     */
    _syncColumns(changes) {
        for (const change of changes || []) {
            const col = change.col !== undefined ? change.col : change.column;
            if (col === undefined) continue;
            const cell = this.cells.get(this._encode(change.row, col));
            let arr = this._columns.get(col);
            if (cell) {
                if (!arr) {
                    arr = [];
                    this._columns.set(col, arr);
                }
                arr[change.row] = cell;
            } else if (arr) {
                arr[change.row] = null;
            }
        }
    }

    /**
     * Register all formula cells in the dependency index.
     * Call after a viewport load or a bulk change.
     */
    indexFormulas() {
        this._rebuildColumns();
        const seen = new Set();
        for (const [key, cell] of this.cells) {
            if (cell && cell.formula) {
                const { row, col } = this._decode(key);
                const fkey = `${row}:${col}`;
                seen.add(fkey);
                // Keep the graph and the input snapshots of formulas whose
                // text has not changed. A remote op touches a handful of
                // cells, so re-registering the whole sheet on every frame was
                // wasted O(n) churn; only edited formulas are updated.
                if (this.recalc.getFormula(row, col) !== cell.formula) {
                    this.recalc.registerFormula(row, col, cell.formula, extractRefs);
                    this._inputSnapshots.delete(fkey);
                }
            }
        }
        // Drop formulas removed from the cell map since the last index.
        for (const fkey of Array.from(this.recalc._formulaCells.keys())) {
            if (seen.has(fkey)) continue;
            const sep = fkey.indexOf(':');
            const row = Number(fkey.slice(0, sep));
            const col = Number(fkey.slice(sep + 1));
            this.recalc.unregisterFormula(row, col);
            this._inputSnapshots.delete(fkey);
        }
    }

    /**
     * Replace the evaluator's named-range lookup map. Formulas are re-parsed
     * against the new map on their next evaluation, so a created/deleted named
     * range takes effect immediately. The formula-string cache is cleared so
     * stale results (parsed under the old map) are never served.
     * @param {Object} map - UPPERCASE name -> range text (e.g. "A1:B10")
     */
    setNamedRanges(map) {
        this.engine.namedRanges = map && typeof map === 'object' ? map : {};
        this.engine.cache.clear();
    }

    /**
     * Compute a single formula cell.
     * @param {number} row - Row index
     * @param {number} col - Column index
     * @returns {*} Computed value (or an error string)
     */
    computeCell(row, col) {
        const cell = this.cells.get(this._encode(row, col));
        if (!cell || !cell.formula) return cell ? cell.value : null;
        // No per-cell cache clear: recomputeAffected/recomputeAll clear the
        // evaluator's formula-string cache ONCE per batch. Clearing here was
        // O(n^2) on bulk recompute and defeated memoization for repeated
        // formula text (the cache key is the formula string, which is stable
        // within a single recompute batch since the cell map is synced first).
        return this.engine.evaluate(`=${cell.formula}`, this._resolver);
    }

    /**
     * Recompute only the formulas affected by a set of changed cells.
     * @param {Array} changes - [{row, col}] or [{row, column}] changed cells
     * @returns {Map} numeric key -> computed value for changed formula cells
     */
    recomputeAffected(changes) {
        // Normalize the workspace's {row, column} shape to the engine's
        // {row, col}. Without this, getAffectedFormulas() looks up "row:"
        // + undefined and NEVER finds dependents - incremental recalc would
        // silently no-op on every edit.
        const normalized = (changes || []).map(change => ({
            row: change.row,
            col: change.col !== undefined ? change.col : change.column,
        }));
        this._syncColumns(normalized);
        // The evaluator memoizes by formula string; clear once up front so
        // results cached before this batch (against stale cell values) never
        // leak into it. Clearing once per batch (not per cell) keeps bulk
        // recompute linear and lets repeated formula text reuse the cache.
        this.engine.cache.clear();
        const affected = this.recalc.getAffectedFormulas(normalized);
        const results = new Map();
        for (const key of affected) {
            const { row, col } = this._decode(key);
            // Dirty tracking: a dependent whose referenced cells still hold
            // the values it last saw cannot have a different result. Reuse
            // the stored value and skip the evaluator entirely.
            if (this._inputsUnchanged(key, row, col)) {
                this._skippedRecomputations++;
                results.set(this._encode(row, col), this.recalc.getComputed(row, col));
                continue;
            }
            const value = this.computeCell(row, col);
            results.set(this._encode(row, col), value);
            this.recalc.storeComputed(row, col, value);
            this._inputSnapshots.set(key, this._readInputs(row, col));
        }
        return results;
    }

    /**
     * Full recompute of every formula cell (used on viewport loads).
     * @returns {Map} numeric key -> computed value
     */
    recomputeAll() {
        this._rebuildColumns();
        this.engine.cache.clear();
        const results = new Map();
        for (const [key, cell] of this.cells) {
            if (cell && cell.formula) {
                const { row, col } = this._decode(key);
                const value = this.computeCell(row, col);
                results.set(this._encode(row, col), value);
                this.recalc.storeComputed(row, col, value);
                this._inputSnapshots.set(`${row}:${col}`, this._readInputs(row, col));
            }
        }
        return results;
    }

    /**
     * Apply computed values into the cell map (mutates in place).
     * @param {Map} results - numeric key -> value
     */
    applyComputed(results) {
        for (const [key, value] of results) {
            const cell = this.cells.get(key);
            if (cell) {
                cell.computed = value;
            }
        }
    }

    /**
     * Explain an error cell, resolving its likely cause cells against the live
     * grid. Returns null when the cell is not an error.
     * @param {number} row
     * @param {number} col
     */
    explainError(row, col) {
        const cell = this.cells.get(this._encode(row, col));
        if (!cell) return null;
        const errorValue = cell.computed ?? (cell.value_type === 'error' ? cell.value : null);
        if (!normalizeFormulaError(errorValue)) return null;
        return explainFormulaError(errorValue, {
            formula: cell.formula,
            cell,
            getCell: (r, c) => this.cells.get(this._encode(r, c)),
        });
    }
}

/**
 * Extract cell reference keys from a formula string.
 * Handles A1, $A$1, Sheet1!A1, and ranges A1:B2 (which are expanded to every
 * cell in the range so dependency tracking covers the whole region).
 * @param {string} formula - Formula text
 * @returns {Array} Array of numeric dependency keys
 */
// extractRefs() runs once per formula cell on every sheet load / repaint via
// DependencyIndex.registerFormula, so this constant cell-reference pattern must
// not be rebuilt per call. Build the global RegExp lazily once and share it.
// A global regex carries lastIndex state, so every call resets it before the
// exec loop; the pattern captures no cell/user state, making reuse safe.
let _extractRefsRegex = null;
export const extractRefsRegexStats = { builds: 0 };

export function getExtractRefsRegex() {
    if (_extractRefsRegex === null) {
        _extractRefsRegex = /(?:'[^']*'|[A-Za-z_][A-Za-z0-9_]*!)?\$?([A-Za-z]+)\$?(\d+)(?::\$?([A-Za-z]+)\$?(\d+))?/g;
        extractRefsRegexStats.builds += 1;
    }
    return _extractRefsRegex;
}

/** Diagnostics/maintenance seam: drop the cached regex and reset its counter. */
export function clearExtractRefsRegex() {
    _extractRefsRegex = null;
    extractRefsRegexStats.builds = 0;
}

export function extractRefs(formula) {
    if (!formula) return [];
    const refs = [];
    // The range suffix is a capturing group so we can expand A1:B2 into every
    // cell it covers (single-cell refs leave it undefined).
    const pattern = getExtractRefsRegex();
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(formula)) !== null) {
        const startCol = columnLabelToIndex(match[1]);
        const startRow = Number(match[2]) - 1;
        if (startCol < 0 || startRow < 0) continue;
        let endCol = startCol;
        let endRow = startRow;
        if (match[3] !== undefined && match[4] !== undefined) {
            endCol = columnLabelToIndex(match[3]);
            endRow = Number(match[4]) - 1;
        }
        for (let r = Math.min(startRow, endRow); r <= Math.max(startRow, endRow); r++) {
            for (let c = Math.min(startCol, endCol); c <= Math.max(startCol, endCol); c++) {
                refs.push(`${r}:${c}`);
            }
        }
    }
    return refs;
}

function columnLabelToIndex(label) {
    let index = 0;
    for (const char of label.toUpperCase()) {
        index = index * 26 + (char.charCodeAt(0) - 64);
    }
    return index - 1;
}

/**
 * Bounded memo for the expensive formatting path of `smartDisplayValue`.
 *
 * The local viewer's `paintAll()` walks the whole grid on every sheet load /
 * repaint, and `smartDisplayValue` runs once per rendered cell. For a non-blank
 * value that means a `detectContentType()` regex battery followed by
 * `formatSmartValue()`, which can parse a fresh `Date`, run `String.replace`
 * over currency/percent strings and dispatch to an `Intl` formatter. The Intl
 * formatter instances are already cached in dynamic-format.js, but the
 * detection / parsing / dispatch work still runs for every cell on every
 * render — that is the cost memoized here (a different layer from the
 * formatter cache).
 *
 * The final display string is a PURE function of the cell value alone:
 * `formatSmartValue(value, detectContentType(value))`. So it is cached keyed
 * directly by that value — a `Map` compares values (not stringified keys), so
 * numbers and strings are exact keys with no per-call string allocation.
 * Unchanged values are served from the memo; a changed value is a different key
 * and is recomputed, so no stale or cross-cell display state is possible. The
 * one wrinkle is -0: Map uses SameValueZero, which treats -0 and 0 as the same
 * key even though Intl formats them differently ("-0" vs "0"), so -0 bypasses
 * the cache. Callers still assign the returned string via `textContent`, so
 * escaping behaviour is unchanged.
 */
export const SMART_DISPLAY_CACHE_CAP = 4096;
export const smartDisplayCache = new Map();
// Insertion-order ring used for O(1) FIFO eviction. Avoids allocating a Map
// iterator (and a delete+set pair per hit) on the per-cell hot path.
const smartDisplayOrder = new Array(SMART_DISPLAY_CACHE_CAP);
let smartDisplayCursor = 0;
const smartDisplayStats = { hits: 0, misses: 0, evictions: 0, computations: 0 };

function _formattedDisplay(value) {
    // SameValueZero collisions: -0 and 0 must not share an entry (Intl renders
    // them differently). Everything else — including NaN, which Map keys by
    // identity — is a safe, exact key.
    const cacheable = !(typeof value === 'number' && Object.is(value, -0));
    if (cacheable && smartDisplayCache.has(value)) {
        smartDisplayStats.hits += 1;
        return smartDisplayCache.get(value);
    }
    if (cacheable) smartDisplayStats.misses += 1;
    smartDisplayStats.computations += 1;
    const formatted = formatSmartValue(value, detectContentType(value));
    if (cacheable) {
        if (smartDisplayCache.size >= SMART_DISPLAY_CACHE_CAP) {
            const slot = smartDisplayCursor % SMART_DISPLAY_CACHE_CAP;
            // Once the cache is full every ring slot has been written, so this
            // is always a live key (possibly `undefined`, which is a valid key).
            smartDisplayCache.delete(smartDisplayOrder[slot]);
            smartDisplayStats.evictions += 1;
        }
        smartDisplayOrder[smartDisplayCursor % SMART_DISPLAY_CACHE_CAP] = value;
        smartDisplayCursor += 1;
        smartDisplayCache.set(value, formatted);
    }
    return formatted;
}

/** Test/diagnostic snapshot of the bounded display memo. */
export function getSmartDisplayCacheStats() {
    return { ...smartDisplayStats, size: smartDisplayCache.size, cap: SMART_DISPLAY_CACHE_CAP };
}

/** Test/maintenance helper: drop all memoized display strings. */
export function clearSmartDisplayCache() {
    smartDisplayCache.clear();
    smartDisplayOrder.fill(undefined);
    smartDisplayCursor = 0;
    smartDisplayStats.hits = 0;
    smartDisplayStats.misses = 0;
    smartDisplayStats.evictions = 0;
    smartDisplayStats.computations = 0;
}

/**
 * Suggest a smart display value for a cell using dynamic formatting.
 * Numbers, currency, dates, and booleans get content-aware rendering.
 * @param {Object} cell - Cell object
 * @param {Object} options - Formatting options
 * @returns {string} Display string
 */
export function smartDisplayValue(cell, _options = {}) {
    if (!cell) return '';
    if (cell.value_type === 'blank' && cell.value == null) return '';
    if (cell.value_type === 'formula') {
        if (cell.computed !== undefined && cell.computed !== null) {
            return _formattedDisplay(cell.computed);
        }
        return cell.formula ? `=${cell.formula}` : '';
    }
    if (cell.value_type === 'boolean') {
        return cell.value ? 'TRUE' : 'FALSE';
    }
    return _formattedDisplay(cell.value);
}

/**
 * Get the ideal text alignment for a cell value.
 * @param {Object} cell - Cell object
 * @returns {string} 'left' | 'center' | 'right'
 */
export function cellAlignment(cell) {
    if (!cell) return 'left';
    const value = cell.value_type === 'formula' ? (cell.computed ?? cell.value) : cell.value;
    return idealAlignment(value);
}

export { detectContentType, formatSmartValue };

export { explainFormulaError, normalizeFormulaError, renderErrorTooltip, attachFormulaErrorTooltips };
