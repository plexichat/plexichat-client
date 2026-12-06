/**
 * PlexiSum Diff Engine
 * 
 * Tracks cell changes and computes minimal diffs for incremental updates.
 * Only changed cells are sent to the server, and only changed cells are
 * repainted in the renderer. This dramatically improves performance for
 * large sheets where a single edit would otherwise resend the whole viewport.
 */

const MAX_COLUMNS = 16_384;

function cellKey(row, col) {
    return row * MAX_COLUMNS + col;
}

function parseCellKey(key) {
    return { row: Math.floor(key / MAX_COLUMNS), col: key % MAX_COLUMNS };
}

/**
 * CellChangeTracker
 * 
 * Tracks which cells have changed since the last sync, and computes
 * minimal update deltas. Uses a Map keyed by numeric cell key for O(1) lookups.
 */
export class CellChangeTracker {
    constructor() {
        this._changes = new Map(); // key: numeric -> {old, new}
        this._baseline = new Map(); // key: numeric -> last synced value
    }
    
    /**
     * Record a cell change
     * @param {number} row - Row index
     * @param {number} col - Column index
     * @param {*} oldValue - Previous value
     * @param {*} newValue - New value
     */
    setChange(row, col, oldValue, newValue) {
        const key = cellKey(row, col);
        const prev = this._changes.get(key);
        if (prev) {
            // Update existing change (keep original old value)
            this._changes.set(key, { old: prev.old, new: newValue });
        } else {
            this._changes.set(key, { old: oldValue, new: newValue });
        }
    }
    
    /**
     * Get all pending changes
     * @returns {Array} Array of {row, col, old, new} objects
     */
    getPendingChanges() {
        const changes = [];
        for (const [key, change] of this._changes) {
            const { row, col } = parseCellKey(key);
            changes.push({ row, col, old: change.old, new: change.new });
        }
        return changes;
    }
    
    /**
     * Get changes for a specific cell
     * @param {number} row - Row index
     * @param {number} col - Column index
     * @returns {Object|null} The change or null
     */
    getChange(row, col) {
        return this._changes.get(cellKey(row, col)) || null;
    }
    
    /**
     * Check if a cell has a pending change
     * @param {number} row - Row index
     * @param {number} col - Column index
     * @returns {boolean} True if changed
     */
    hasChange(row, col) {
        return this._changes.has(cellKey(row, col));
    }
    
    /**
     * Get number of pending changes
     * @returns {number} Change count
     */
    get pendingCount() {
        return this._changes.size;
    }
    
    /**
     * Commit all changes to baseline (after successful sync)
     * @returns {number} Number of committed changes
     */
    commit() {
        const count = this._changes.size;
        for (const [key, change] of this._changes) {
            this._baseline.set(key, change.new);
        }
        this._changes.clear();
        return count;
    }
    
    /**
     * Revert all changes to baseline (after failed sync)
     * @returns {Array} Reverted changes
     */
    revert() {
        const reverted = [];
        for (const [key, change] of this._changes) {
            const { row, col } = parseCellKey(key);
            this._baseline.set(key, change.old);
            reverted.push({ row, col, value: change.old });
        }
        this._changes.clear();
        return reverted;
    }
    
    /**
     * Clear all tracking
     */
    clear() {
        this._changes.clear();
        this._baseline.clear();
    }
    
    /**
     * Serialize changes to an operation payload
     * @returns {Array} Operation cells array
     */
    toOperationCells() {
        return this.getPendingChanges().map(change => ({
            row: change.row,
            col: change.col,
            value: change.new
        }));
    }
}

/**
 * computeCellDiff
 * 
 * Compute the diff between two cell maps. Returns only the cells that differ.
 * @param {Map} oldCells - Previous cells map
 * @param {Map} newCells - New cells map
 * @returns {Array} Array of {row, col, old, new} for changed cells
 */
export function computeCellDiff(oldCells, newCells) {
    const changes = [];
    const allKeys = new Set([...oldCells.keys(), ...newCells.keys()]);
    
    for (const key of allKeys) {
        const oldCell = oldCells.get(key);
        const newCell = newCells.get(key);
        
        // Cell added or removed
        if (!oldCell || !newCell) {
            changes.push({ key, old: oldCell, new: newCell });
            continue;
        }
        
        // Compare cell values
        if (JSON.stringify(oldCell) !== JSON.stringify(newCell)) {
            changes.push({ key, old: oldCell, new: newCell });
        }
    }
    
    return changes;
}

/**
 * buildDeltaPayload
 * 
 * Build a minimal operation payload from a set of changed cells.
 * Only includes cells that actually changed since the last revision.
 * @param {Map} cells - Current cells map
 * @param {Object} changeTracker - CellChangeTracker instance
 * @param {Object} options - Options
 * @returns {Object} Minimal operation payload
 */
export function buildDeltaPayload(cells, changeTracker, options = {}) {
    const changed = changeTracker.getPendingChanges();
    
    if (changed.length === 0) {
        return null;
    }
    
    // Build minimal cell list
    const cellList = changed.map(change => {
        const cell = cells.get(cellKey(change.row, change.col)) || {};
        return {
            row: change.row,
            col: change.col,
            value_type: cell.value_type || 'blank',
            value: cell.value,
            formula: cell.formula || null,
            style: cell.style || null
        };
    });
    
    return {
        operation_id: options.operationId || `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        operation_type: options.operationType || 'set_cell',
        base_revision: options.baseRevision || 0,
        cells: cellList,
        // Metadata for the server to optimize processing
        _meta: {
            changed_cells: changed.length,
            total_cells: cells.size,
            delta: true
        }
    };
}

/**
 * batchChangesByColumn
 * 
 * Group changes by column for column-level optimizations (e.g., auto-fit).
 * @param {Array} changes - Array of {row, col, ...} changes
 * @returns {Map} Map of column -> array of changes
 */
export function batchChangesByColumn(changes) {
    const byColumn = new Map();
    
    for (const change of changes) {
        const col = change.col;
        if (!byColumn.has(col)) {
            byColumn.set(col, []);
        }
        byColumn.get(col).push(change);
    }
    
    return byColumn;
}

/**
 * Bounded cache of compiled column-reference matchers used by
 * estimateDependencyImpact().
 *
 * That scan tests every formula cell against every changed column. It used to
 * build a fresh `new RegExp(\`\\$?${colLetter}\\$?\\d+\`, 'i')` for each
 * (cell × change) pair — quadratic in sheet size on a large edit batch, and
 * the dominant cost of incremental recalc. The expression depends only on the
 * column letter, so it is compiled once and shared. The pattern has no /g
 * flag, so `.test()` is stateless and a cached regex is safe to reuse across
 * cells and across calls. The FIFO bound keeps a long-lived sheet from
 * pinning unbounded memory. Build stats are exposed so tests can assert reuse
 * deterministically (mirroring the other PlexiSum regex-hoist modules).
 */
export const COLUMN_REF_REGEX_CACHE_LIMIT = 256;

const _columnRefRegexCache = new Map();
let _columnRefRegexBuilds = 0;

export function getColumnRefRegex(colLetter) {
    const letter = String(colLetter);
    let expression = _columnRefRegexCache.get(letter);
    if (expression !== undefined) return expression;
    expression = new RegExp(`\\$?${letter}\\$?\\d+`, 'i');
    _columnRefRegexCache.set(letter, expression);
    if (_columnRefRegexCache.size > COLUMN_REF_REGEX_CACHE_LIMIT) {
        _columnRefRegexCache.delete(_columnRefRegexCache.keys().next().value);
    }
    _columnRefRegexBuilds += 1;
    return expression;
}

export function clearColumnRefRegexes() {
    _columnRefRegexCache.clear();
    _columnRefRegexBuilds = 0;
}

export function columnRefRegexStats() {
    return {
        builds: _columnRefRegexBuilds,
        size: _columnRefRegexCache.size,
        limit: COLUMN_REF_REGEX_CACHE_LIMIT,
    };
}

/**
 * estimateDependencyImpact
 * 
 * Estimate which cells might be affected by a set of changes
 * (based on formula dependencies). This enables incremental recalc.
 * @param {Map} cells - Full cells map
 * @param {Array} changes - Changed cells
 * @returns {Set} Set of affected cell keys
 */
export function estimateDependencyImpact(cells, changes) {
    const affected = new Set();
    
    // Directly changed cells
    for (const change of changes) {
        affected.add(cellKey(change.row, change.col));
    }

    // Compile each changed column's reference matcher once per call (and reuse
    // it across calls via the bounded cache) instead of rebuilding a RegExp for
    // every formula cell × change pair.
    const columnMatchers = [];
    for (const change of changes) {
        columnMatchers.push(getColumnRefRegex(indexToColumnLetter(change.col)));
    }
    
    // Scan all formula cells for references to changed cells
    for (const [key, cell] of cells) {
        if (cell.formula) {
            const formula = cell.formula.toUpperCase();
            for (const matcher of columnMatchers) {
                if (matcher.test(formula)) {
                    affected.add(key);
                    break;
                }
            }
        }
    }
    
    return affected;
}

/**
 * Convert column index to letter (A, B, ..., Z, AA, ...)
 * @param {number} index - Column index
 * @returns {string} Column letter
 */
function indexToColumnLetter(index) {
    let col = '';
    let n = index + 1;
    while (n > 0) {
        const remainder = (n - 1) % 26;
        col = String.fromCharCode(65 + remainder) + col;
        n = Math.floor((n - 1) / 26);
    }
    return col;
}

/**
 * IncrementalRecalcEngine
 * 
 * Tracks formula dependencies so that only affected formulas are recalculated
 * when a cell changes. Uses a reverse dependency index: for each referenced
 * cell, which formulas depend on it.
 */
export class IncrementalRecalcEngine {
    constructor() {
        this._dependents = new Map(); // numeric key -> Set of formula keys that depend on it
        this._formulaCells = new Map(); // numeric key -> formula string
        this._computed = new Map(); // numeric key -> last computed value
    }
    
    /**
     * Register a formula cell and index its dependencies
     * @param {number} row - Row index
     * @param {number} col - Column index
     * @param {string} formula - Formula text
     * @param {Function} extractRefs - Function to extract cell references
     */
    registerFormula(row, col, formula, extractRefs) {
        const key = row + ':' + col;
        this._formulaCells.set(key, formula);
        
        // Clear old dependencies for this cell
        for (const dependents of this._dependents.values()) {
            dependents.delete(key);
        }
        
        // Index new dependencies
        const refs = extractRefs ? extractRefs(formula) : [];
        for (const ref of refs) {
            if (!this._dependents.has(ref)) {
                this._dependents.set(ref, new Set());
            }
            this._dependents.get(ref).add(key);
        }
    }
    
    /**
     * Get all formulas that depend on a cell
     * @param {number} row - Row index
     * @param {number} col - Column index
     * @returns {Set} Set of dependent formula keys
     */
    getDependents(row, col) {
        return this._dependents.get(row + ':' + col) || new Set();
    }
    
    /**
     * Get all formulas affected by a set of changes
     * @param {Array} changes - Changed cells
     * @returns {Set} Set of affected formula keys
     */
    getAffectedFormulas(changes) {
        const affected = new Set();
        const queue = [...changes];
        
        // A formula cell that itself changed must recompute its OWN result,
        // not only its dependents: editing B2 = A1*2 changes B2's value even
        // when nothing else references B2. The BFS below only discovers
        // downstream dependents, so the edited formula cells are added
        // explicitly. Non-formula changed cells are skipped (they have no
        // result to recompute).
        for (const change of changes) {
            const key = change.row + ':' + change.col;
            if (this._formulaCells.has(key)) {
                affected.add(key);
            }
        }
        
        // BFS through the reverse dependency graph. Every dependent found is
        // both recorded and enqueued, so formulas that depend on a formula
        // (transitive dependencies) are discovered on the next level.
        while (queue.length > 0) {
            const change = queue.shift();
            const dependents = this.getDependents(change.row, change.col);
            
            for (const dependent of dependents) {
                if (!affected.has(dependent)) {
                    affected.add(dependent);
                    const sep = dependent.indexOf(':');
                    const row = Number(dependent.slice(0, sep));
                    const col = Number(dependent.slice(sep + 1));
                    queue.push({ row, col });
                }
            }
        }
        
        return affected;
    }
    
    /**
     * Store a computed value
     * @param {number} row - Row index
     * @param {number} col - Column index
     * @param {*} value - Computed value
     */
    storeComputed(row, col, value) {
        this._computed.set(row + ':' + col, value);
    }
    
    /**
     * Get a stored computed value
     * @param {number} row - Row index
     * @param {number} col - Column index
     * @returns {*} Stored value
     */
    getComputed(row, col) {
        return this._computed.get(row + ':' + col);
    }
    
    /**
     * Invalidate computed values for affected formulas
     * @param {Array} changes - Changed cells
     * @returns {number} Number of invalidated values
     */
    invalidate(changes) {
        const affected = this.getAffectedFormulas(changes);
        let count = 0;
        for (const key of affected) {
            if (this._computed.delete(key)) {
                count++;
            }
        }
        return count;
    }
    
    /**
     * Clear all state
     */
    clear() {
        this._dependents.clear();
        this._formulaCells.clear();
        this._computed.clear();
    }
}
