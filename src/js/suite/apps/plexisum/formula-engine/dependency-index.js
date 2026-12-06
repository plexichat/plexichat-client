/**
 * Indexed dependency graph for the client formula runtime.
 *
 * The previous reverse-dependency implementation (diff-engine.js) cleared a
 * formula's old edges by walking *every* bucket in the reverse index on each
 * registration -- O(D) per formula, O(n²) over a sheet of n formulas -- and
 * its estimateImpact() regex-scanned every formula for every changed cell.
 *
 * This module keeps both directions of the graph:
 *
 *   forward:  formulaKey -> Set<refKey>   (what a formula reads)
 *   reverse:  refKey     -> Set<formulaKey> (who reads a cell)
 *
 * so re-registering one formula touches only its own refs (O(refs)), and
 * finding the formulas affected by a change is a direct reverse lookup plus a
 * bounded BFS. No full scan of the dependency graph is ever needed.
 *
 * The public surface mirrors IncrementalRecalcEngine so ClientFormulaRuntime
 * (and the workspace edit paths that call recalc.registerFormula directly)
 * need no changes beyond the import.
 */

const EMPTY_SET = new Set();

export class DependencyIndex {
    constructor() {
        this._forward = new Map();      // formula key -> Set of ref keys
        this._reverse = new Map();      // ref key -> Set of formula keys
        this._formulaCells = new Map(); // formula key -> formula text
        this._computed = new Map();     // formula key -> last computed value

        // Instrumentation used by the perf regression tests. These count
        // graph work, not sheet size, so a hidden O(n²) scan fails the test.
        this.clearVisits = 0;   // reverse buckets touched while clearing old edges
        this.impactVisits = 0;  // dependents visited by estimateImpact
    }

    /** Register (or re-register) a formula cell and index its references. */
    registerFormula(row, col, formula, extractRefs) {
        const key = `${row}:${col}`;
        this._formulaCells.set(key, formula);

        // Drop only THIS formula's old forward edges from the reverse index.
        // The old implementation looped over every reverse bucket here.
        const previous = this._forward.get(key);
        if (previous) {
            for (const ref of previous) {
                this.clearVisits++;
                const dependents = this._reverse.get(ref);
                if (!dependents) continue;
                dependents.delete(key);
                if (dependents.size === 0) this._reverse.delete(ref);
            }
        }

        // extractRefs expands ranges to every covered cell, so dedupe with a
        // Set: a cell repeated in several ranges contributes one edge.
        const refs = extractRefs ? extractRefs(formula) : [];
        const next = new Set(refs);
        for (const ref of next) {
            let dependents = this._reverse.get(ref);
            if (!dependents) {
                dependents = new Set();
                this._reverse.set(ref, dependents);
            }
            dependents.add(key);
        }
        this._forward.set(key, next);
    }

    /** Remove a formula cell and all of its dependency edges. */
    unregisterFormula(row, col) {
        const key = `${row}:${col}`;
        const previous = this._forward.get(key);
        if (previous) {
            for (const ref of previous) {
                this.clearVisits++;
                const dependents = this._reverse.get(ref);
                if (!dependents) continue;
                dependents.delete(key);
                if (dependents.size === 0) this._reverse.delete(ref);
            }
        }
        this._forward.delete(key);
        this._formulaCells.delete(key);
        this._computed.delete(key);
    }

    /** Direct dependents of a single cell (empty set when nobody reads it). */
    getDependents(row, col) {
        return this._reverse.get(`${row}:${col}`) || EMPTY_SET;
    }

    /** The cells a formula reads (empty set for a value cell). */
    getRefs(row, col) {
        return this._forward.get(`${row}:${col}`) || EMPTY_SET;
    }

    /** True when (row, col) holds a registered formula. */
    hasFormula(row, col) {
        return this._formulaCells.has(`${row}:${col}`);
    }

    /** Formula text currently indexed for a cell. */
    getFormula(row, col) {
        return this._formulaCells.get(`${row}:${col}`);
    }

    /**
     * All formulas affected by a set of changes, including edited formula
     * cells themselves and transitive dependents found by a BFS. The queue is
     * an array with an index cursor (shift() on a large array is O(n)).
     */
    getAffectedFormulas(changes) {
        const affected = new Set();
        const queue = [];
        for (const change of changes) {
            const key = `${change.row}:${change.col}`;
            if (this._formulaCells.has(key)) affected.add(key);
            queue.push(change);
        }
        for (let cursor = 0; cursor < queue.length; cursor++) {
            const change = queue[cursor];
            for (const dependent of this.getDependents(change.row, change.col)) {
                if (affected.has(dependent)) continue;
                affected.add(dependent);
                const sep = dependent.indexOf(':');
                queue.push({
                    row: Number(dependent.slice(0, sep)),
                    col: Number(dependent.slice(sep + 1)),
                });
            }
        }
        return affected;
    }

    /**
     * Direct impact estimate: the formulas that read any of the changed cells.
     *
     * The old estimateDependencyImpact() walked all formula cells and built a
     * RegExp per change. Here each change is one reverse-index lookup, so the
     * work is proportional to the number of actual dependents, not the number
     * of formulas on the sheet.
     */
    estimateImpact(changes) {
        const affected = new Set();
        for (const change of changes) {
            const key = `${change.row}:${change.col}`;
            affected.add(key);
            const dependents = this._reverse.get(key);
            if (!dependents) continue;
            for (const dependent of dependents) {
                this.impactVisits++;
                affected.add(dependent);
            }
        }
        return affected;
    }

    storeComputed(row, col, value) {
        this._computed.set(`${row}:${col}`, value);
    }

    getComputed(row, col) {
        return this._computed.get(`${row}:${col}`);
    }

    invalidate(changes) {
        const affected = this.getAffectedFormulas(changes);
        let count = 0;
        for (const key of affected) {
            if (this._computed.delete(key)) count++;
        }
        return count;
    }

    /** Reset counters without dropping the graph (used by perf tests). */
    resetCounters() {
        this.clearVisits = 0;
        this.impactVisits = 0;
    }

    clear() {
        this._forward.clear();
        this._reverse.clear();
        this._formulaCells.clear();
        this._computed.clear();
        this.clearVisits = 0;
        this.impactVisits = 0;
    }
}
