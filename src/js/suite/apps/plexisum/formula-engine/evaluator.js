/**
 * Formula Evaluator
 * 
 * Evaluates parsed AST nodes against a cell resolver.
 * Supports memoization, cycle detection, and named ranges.
 */

import { NodeType, parseCellRef, parseFormula } from './parser.js';
import { validArity } from './arity.js';

// Error codes
export const ErrorCodes = {
    DIV_ZERO: '#DIV/0!',
    VALUE: '#VALUE!',
    REF: '#REF!',
    NAME: '#NAME?',
    NUM: '#NUM!',
    CYCLE: '#CYCLE!',
    NA: '#N/A',
    NULL: '#NULL!'
};

// Constants
const MAX_CALL_DEPTH = 100;
const MAX_DEPENDENCIES = 200000;

// Cap on the per-argument iteration count of the numeric loops that walk one
// step per unit of an argument (DB's depreciation periods, BINOMDIST's summed
// successes, POISSON's summed events). Those arguments are unrestricted
// doubles, so without this a single formula could drive the loop for hours; a
// value past the cap is #NUM!. Shared with the server engine.
export const MAX_LOOP_ITERATIONS = 100000;

// The largest block a function may materialise, in cells. A row/span argument
// is an unrestricted double, so without a bound OFFSET(A1,0,0,1e9,1e9) and
// EXPAND/SEQUENCE/RANDARRAY with huge counts allocate until the process dies.
// Excel caps a sheet at 2^20 rows, so a block past that is #NUM! rather than
// an allocation the engine cannot honour. Shared with the server engine.
export const MAX_BLOCK_CELLS = 1_048_576;

// Bounded per-evaluation memo table for repeated sub-expressions. A formula
// can contain the same subtree more than once -- (A1+B1)*(A1+B1),
// IF(A1>0, A1*B1, A1*B1), SUM(A1:A10)+SUM(A1:A10) -- and each occurrence
// parses into a distinct AST node that was previously evaluated from scratch.
// The table is scoped to ONE top-level evaluate() call (cleared whenever a
// fresh seen-set starts) so a memoised result can never outlive the cell
// values it was computed against. It is bounded: past the cap the oldest
// entry is evicted, so a pathological formula cannot grow memory without limit.
const DEFAULT_MEMO_LIMIT = 4096;

// A formula's text is stable even when the cells it reads change, so its
// parsed AST can be reused across evaluations while the result cache is
// invalidated. Bounded for the same reason as the memo table: a workbook with
// many distinct formula strings cannot grow the cache without limit.
const DEFAULT_PARSE_CACHE_LIMIT = 1024;

// A second, longer-lived memo complements the per-evaluation table above.
// Within one recompute batch the client evaluates many DISTINCT formula
// strings against the same cell values, and those strings frequently share a
// pure subtree -- e.g. IF(1,SUM(A1:A20)*2,0)+i for i in 0..199 all contain
// SUM(A1:A20)*2. The per-evaluation table is flushed on every evaluate(), so
// it cannot reuse that work across the calls. This table survives the calls;
// an entry is keyed by the AST signature AND a fingerprint of the cells the
// subtree reads, so editing a dependency simply stops the key from matching
// (no explicit flush is needed for correctness). It is bounded (FIFO) and a
// subtree with dynamic references (INDIRECT/OFFSET), a formula-cell
// dependency (whose computed value the fingerprint cannot see), or more than
// MAX_PERSISTENT_DEPS cells is skipped rather than risking a stale answer.
const DEFAULT_PERSISTENT_MEMO_LIMIT = 512;
const MAX_PERSISTENT_DEPS = 128;
const PERSISTENT_FP_SKIP = Symbol('persistent-fingerprint-skip');
const DYNAMIC_REF_FUNCTIONS = new Set(['INDIRECT', 'OFFSET', 'ADDRESS']);

// A subtree containing one of these is not reproducible from its text alone:
// a second call returns a different value even when the arguments and the
// cells are identical. RAND()+RAND() must still draw two independent numbers
// within a single formula.
const VOLATILE_FUNCTIONS = new Set(['RAND', 'RANDBETWEEN', 'RANDARRAY', 'NOW', 'TODAY']);

// LET/LAMBDA/INVOKE bind names in a dynamic scope stack. Their result is a
// function of the bindings as well as the subtree text, so they are excluded
// from memoisation (as is everything evaluated while a scope is active).
const SCOPE_FUNCTIONS = new Set(['LET', 'LAMBDA']);

// A complete signed decimal, optionally in scientific notation. Excel reads a
// text argument as a number only when the *whole* string does: parseFloat()
// stops at the first character it cannot read, so "2abc" was silently treated
// as 2 while Excel (and the server engine) answer #VALUE!.
const NUMERIC_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Reduce a value that may have arrived as a range to the single scalar a
 * scalar slot expects.
 *
 * A reference argument reaches a function as a scalar or a matrix (a range),
 * and the scalar functions read exactly one value. Array#toString joins a
 * matrix with commas, so LEN(A1:A3) answered 5 for "1,2,3" where the server
 * engine answers #VALUE! -- a range is not a scalar and the comma-join is not
 * Excel's meaning. The server's pooled-argument rule is followed instead:
 *
 * - an error cell inside the range propagates, exactly as an error operand
 *   written into the formula does (LEN(A1:A5) is #DIV/0! when A5 holds 1/0);
 * - a range of exactly one cell is that cell (LEN(A1:A1) is 1);
 * - anything else -- zero cells, or more than one -- is #VALUE!, the
 *   fixed-arity rejection the server gives a stray value.
 *
 * A non-array value is returned unchanged.
 *
 * @param {*} value - The argument as the function received it.
 * @returns {*} The single scalar it names.
 */
function scalarize(value) {
    if (!Array.isArray(value)) return value;
    const cells = [];
    const collect = (entry) => {
        if (Array.isArray(entry)) entry.forEach(collect);
        else cells.push(entry);
    };
    collect(value);
    for (const cell of cells) {
        if (isError(cell)) throw new Error(cell);
    }
    if (cells.length === 1) return cells[0];
    throw new Error(ErrorCodes.VALUE);
}

// Helper functions
function toNumber(value) {
    value = scalarize(value);
    if (isError(value)) {
        // An error is not text to coerce. A scalar error argument propagates
        // before the function body runs, but an error reached as one element
        // of a flattened range (x[i] in SUMX2MY2) has to propagate here -- the
        // string branch below would otherwise answer #VALUE! for a #DIV/0!
        // cell. The server engine's _read_number propagates it, so this keeps
        // an embedded error cell reading the same on both sides.
        throw new Error(value);
    }
    if (value === null || value === undefined) {
        return 0;
    }
    if (typeof value === 'boolean') {
        return value ? 1 : 0;
    }
    if (typeof value === 'number') {
        // Infinity/NaN is not a spreadsheet value; letting it through let it
        // reach an int-valued argument (a date serial, a REPT count) as NaN.
        if (!Number.isFinite(value)) throw new Error(ErrorCodes.NUM);
        return value;
    }
    if (typeof value === 'string') {
        const text = value.trim();
        if (NUMERIC_TEXT.test(text)) {
            const number = Number(text);
            // A decimal that overflows a double ("1e999") is #NUM!, not inf.
            if (!Number.isFinite(number)) throw new Error(ErrorCodes.NUM);
            return number;
        }
        throw new Error(ErrorCodes.VALUE);
    }
    throw new Error(ErrorCodes.VALUE);
}

function toText(value) {
    value = scalarize(value);
    if (value === null || value === undefined) {
        return '';
    }
    if (typeof value === 'boolean') {
        return value ? 'TRUE' : 'FALSE';
    }
    if (typeof value === 'number') {
        if (Number.isInteger(value)) {
            return value.toString();
        }
        return value.toString();
    }
    return String(value);
}

/**
 * Compare two values as text the way Excel's `=` does.
 *
 * Excel's text comparison is case-insensitive -- `"a" = "A"` is TRUE and
 * EXACT is the case-sensitive test -- so a strict `===` here answered FALSE
 * where Excel, the criteria comparisons and the server engine answer TRUE.
 * Lookup keys and SWITCH compare the way `=` does, so they use it too.
 *
 * @param {*} a - One side of the comparison.
 * @param {*} b - The other side.
 * @returns {boolean} True when the two read as the same text.
 */
export function textEquals(a, b) {
    return toText(a).toLowerCase() === toText(b).toLowerCase();
}

function isNumeric(value) {
    return typeof value === 'number' && !isNaN(value);
}

// Hoisted: isError() is called per cell in the hot aggregate/statistical
// loops; Object.values(ErrorCodes) would allocate a fresh array every call.
const ERROR_CODES = new Set(Object.values(ErrorCodes));

// Hoisted: these sets are queried once per function-call evaluation.
// Getters would allocate a fresh Set on every access - wasteful in the hot
// loop that evaluateFunctionCall sits in.
const FLAT_RANGE_FUNCTIONS = new Set(['SUM', 'AVERAGE', 'COUNT', 'COUNTA', 'MIN', 'MAX',
    'PRODUCT', 'COUNTBLANK', 'SUMPRODUCT', 'SUMIF', 'COUNTIF', 'AVERAGEIF',
    'SUMIFS', 'COUNTIFS', 'AVERAGEIFS',
    // Statistical range functions: their helpers (flattenValues/numericValues)
    // accept ctx and stream deferred raw range nodes through the evaluator,
    // so 100k-cell statistics no longer materialize 2D matrices first.
    'AVERAGEA', 'MAXA', 'MINA', 'MEDIAN', 'MODE', 'LARGE', 'SMALL', 'RANK',
    'PERCENTILE', 'QUARTILE', 'GEOMEAN', 'HARMEAN', 'AVEDEV', 'DEVSQ',
    'STDEV', 'STDEVP', 'VAR', 'VARP', 'TRIMMEAN', 'PERCENTRANK',
    'CORREL', 'RSQ', 'SLOPE', 'INTERCEPT', 'STEYX', 'FORECAST', 'FREQUENCY']);

const LAZY_FUNCTIONS = new Set(['IF', 'IFERROR', 'IFNA', 'AND', 'OR', 'IFS', 'SWITCH', 'CHOOSE',
    'LET', 'LAMBDA', 'ISREF', 'ISFORMULA', 'SHEET', 'SHEETS', 'XLOOKUP',
    'ISERROR', 'ISNA', 'OFFSET',
    // The IS* family, TYPE and ERROR.TYPE answer a question *about* their
    // operand, so an argument that raises while evaluating (ISNUMBER(1/0)) is
    // caught and inspected instead of escaping the whole formula.
    'ISBLANK', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'ISNONTEXT',
    'TYPE', 'ERROR.TYPE',
    // COUNT/COUNTA must tolerate an error operand instead of failing on it:
    // they classify each value (COUNT numbers only, COUNTA anything non-empty)
    // rather than propagating the error the way SUM does. That needs the raw
    // argument nodes so a throwing argument can be skipped per-value.
    'COUNT', 'COUNTA',
    // PI ignores its arguments entirely, so they must not be evaluated at all:
    // PI(1/0) is 3.14159..., not #DIV/0!. Reading the argument eagerly raised
    // the division error before the body could ignore it, and the server engine
    // answers the constant either way.
    'PI']);

// Functions whose eager arguments may legitimately *hold* an error value -- a
// referenced cell that evaluated to #DIV/0! -- without propagating it. There
// are none: COUNT/COUNTA are lazy and classify errors themselves, the
// IS*/TYPE/ERROR.TYPE family and OFFSET are lazy too, and COUNTBLANK defers
// references, so a referenced error cell still reads as a value
// (COUNTBLANK(A5) is 0) while an error *returned* by an eager argument now
// propagates like a raised one -- COUNTBLANK(SUM(A5)) is #DIV/0!, matching the
// server engine and the COUNTBLANK(1/0) case.
const ERROR_TOLERANT_FUNCTIONS = new Set();

function isError(value) {
    return typeof value === 'string' && ERROR_CODES.has(value);
}

/**
 * Read an argument the evaluator handed over unevaluated.
 *
 * FLAT_RANGE_FUNCTIONS receive their arguments as raw AST nodes, which is what
 * lets a range be streamed and a *referenced* value be told apart from one
 * written into the formula. Their scalar arguments -- a k, a quartile, a
 * criteria -- are not range reads, so the node has to be evaluated before the
 * function can read it; feeding the node to a coercion helper answered #VALUE!
 * (LARGE(A1:A3, A1)) or matched nothing at all (COUNTIF(A1:A3, A1) was 0).
 *
 * An error the cell holds propagates, exactly as it does for an argument the
 * evaluator evaluated eagerly.
 *
 * @param {*} value - The argument, as the function received it.
 * @param {object} ctx - The function's context.
 * @returns {*} The argument's value.
 */
export function resolveArgument(value, ctx) {
    if (
        value !== null
        && typeof value === 'object'
        && typeof value.type === 'string'
        && ctx
        && typeof ctx.evalArg === 'function'
    ) {
        const resolved = ctx.evalArg(value);
        if (isError(resolved)) throw new Error(resolved);
        return resolved;
    }
    return value;
}

function truthy(value) {
    if (typeof value === 'boolean') {
        return value;
    }
    if (isNumeric(value)) {
        return value !== 0;
    }
    if (typeof value === 'string' && !isError(value)) {
        return value.length > 0;
    }
    return Boolean(value);
}

/**
 * Formula Evaluator class
 */
export class FormulaEvaluator {
    constructor(options = {}) {
        this.namedRanges = options.namedRanges || {};
        this.functionRegistry = new Map();
        this.cache = new Map();
        this.used = 0;
        // Sub-expression memo table, scoped to a single top-level evaluation.
        // `nodeInfo` caches each node's canonical signature in a WeakMap so the
        // (potentially deep) signature walk is paid at most once per node.
        this.memoLimit = Number.isFinite(options.memoLimit)
            ? Math.max(0, Math.floor(options.memoLimit))
            : DEFAULT_MEMO_LIMIT;
        this.memo = new Map();
        this.nodeInfo = new WeakMap();
        this.memoHits = 0;
        this.memoMisses = 0;
        // Cross-evaluation memo keyed by AST signature + dependency values.
        // `persistentInfo` caches each node's static reference list in a
        // WeakMap (the AST is immutable), and `_fpCellCache` memoises resolver
        // reads within one top-level evaluation so computing a fingerprint
        // never reads the same cell twice during that evaluation.
        this.persistentMemoLimit = Number.isFinite(options.persistentMemoLimit)
            ? Math.max(0, Math.floor(options.persistentMemoLimit))
            : DEFAULT_PERSISTENT_MEMO_LIMIT;
        this.persistentMemo = new Map();
        this.persistentInfo = new WeakMap();
        this._fpCellCache = new Map();
        this.persistentMemoHits = 0;
        this.persistentMemoMisses = 0;
        this.persistentMemoSkipped = 0;
        this.maxDependencies = options.maxDependencies || MAX_DEPENDENCIES;
        this.maxCallDepth = options.maxCallDepth || MAX_CALL_DEPTH;
        // When true, evaluate() skips the formula-string result cache. Used by
        // the benchmark harness so repeated evaluations measure the real cost
        // of parsing + evaluating instead of cache hits.
        this.disableCache = Boolean(options.disableCache);
        // Parse cache: tokenize+parse a formula string only once, then reuse
        // the immutable AST. This is deliberately separate from the result
        // cache: cell values may change between evaluations (so results must
        // be recomputed) while the formula text -- and therefore its AST --
        // stays identical. parseFormula() does not consult namedRanges (they
        // are resolved at evaluation time by parseCellRef), so a cached AST
        // remains valid if the caller swaps the named-range map. Set
        // disableParseCache to measure raw parse cost (e.g. in benchmarks).
        this.parseCacheLimit = Number.isFinite(options.parseCacheLimit)
            ? Math.max(0, Math.floor(options.parseCacheLimit))
            : DEFAULT_PARSE_CACHE_LIMIT;
        this.disableParseCache = Boolean(options.disableParseCache) || this.parseCacheLimit === 0;
        this.parseCache = new Map();
        this.parseCacheHits = 0;
        this.parseCacheMisses = 0;
        // Number of cells materialised into a row-major matrix by range refs.
        // Instrumentation for the materialisation-bound regression tests.
        this.materializedCells = 0;
        // Optional bulk range reader: (sheet, minRow, maxRow, minCol, maxCol)
        // => row-major flat array of raw cell objects (or null to fall back
        // to per-cell resolver calls). Lets a column-major / typed-array
        // backing store serve a whole range in one pass - plain array index
        // reads are ~40x cheaper than a Map.get per cell. Returning null for
        // any range transparently falls back to the resolver loop.
        this.rangeReader = options.rangeReader || null;
        // Scoped name bindings for LET(...) and LAMBDA(...) parameter binding.
        // Each entry is a plain object mapping NAME -> value; lookup walks the
        // stack from innermost scope outwards.
        this.scopeStack = [{}];
    }

    /**
     * Canonical signature of an AST subtree, memoised per node in a WeakMap.
     *
     * Two textually identical sub-expressions parse into distinct node objects,
     * so identity cannot detect a repeat; a structural signature can. The
     * `pure` flag is false when the subtree contains a volatile function or a
     * scope-binding construct, whose result depends on more than the text.
     *
     * @param {ASTNode} node - Subtree root
     * @returns {{key: string, pure: boolean}}
     */
    _nodeInfo(node) {
        let info = this.nodeInfo.get(node);
        if (info === undefined) {
            info = this._buildNodeInfo(node);
            this.nodeInfo.set(node, info);
        }
        return info;
    }

    _buildNodeInfo(node) {
        // Length-prefixed flat keys keep the signature size linear in the
        // number of nodes. Nesting JSON.stringify of a child key instead
        // re-escapes every quote at each level, making a left-deep chain of
        // ~40 binary ops produce megabyte keys (and a 60s evaluation).
        const join = (tag, parts) => {
            let out = tag + '(';
            for (const part of parts) out += part.length + ':' + part;
            return out + ')';
        };
        const pure = (info) => info.pure;
        switch (node.type) {
            case NodeType.NUMBER:
                return { key: join('n', [String(node.value)]), pure: true };
            case NodeType.STRING:
                return { key: join('s', [String(node.value)]), pure: true };
            case NodeType.BOOLEAN:
                return { key: node.value ? 'T' : 'F', pure: true };
            case NodeType.BLANK:
                return { key: '_', pure: true };
            case NodeType.CELL_REF:
                return { key: join('c', [String(node.value).toUpperCase()]), pure: true };
            case NodeType.RANGE_REF: {
                const range = typeof node.value === 'string'
                    ? node.value
                    : (node.children || []).map(child => this._nodeInfo(child).key).join(',');
                return { key: join('r', [String(range).toUpperCase()]), pure: true };
            }
            case NodeType.BINARY_OP: {
                const left = this._nodeInfo(node.children[0]);
                const right = this._nodeInfo(node.children[1]);
                return {
                    key: join('b', [String(node.value), left.key, right.key]),
                    pure: left.pure && right.pure,
                };
            }
            case NodeType.UNARY_OP: {
                const operand = this._nodeInfo(node.children[0]);
                return {
                    key: join('u', [String(node.value), operand.key]),
                    pure: operand.pure,
                };
            }
            case NodeType.FUNCTION_CALL: {
                const children = (node.children || []).map(child => this._nodeInfo(child));
                return {
                    key: join('f', [String(node.value), ...children.map(child => child.key)]),
                    pure: !VOLATILE_FUNCTIONS.has(node.value)
                        && !SCOPE_FUNCTIONS.has(node.value)
                        && children.every(pure),
                };
            }
            case NodeType.INVOKE: {
                const children = (node.children || []).map(child => this._nodeInfo(child));
                return {
                    key: join('i', children.map(child => child.key)),
                    pure: false,
                };
            }
            default:
                return { key: join('?', [String(node.type)]), pure: false };
        }
    }

    /**
     * Static reference list of a subtree, memoised per node. This is separate
     * from `_nodeInfo` because the dependency fingerprint is only needed for
     * the cross-evaluation memo and walking the subtree is not free.
     *
     * @returns {{refs: Array, dynamic: boolean}} refs holds `{kind:'cell'}`
     *   and `{kind:'range'}` entries; dynamic is true when the subtree can
     *   build a reference at run time (INDIRECT/OFFSET/ADDRESS), which a static
     *   list cannot describe.
     */
    _persistentInfo(node) {
        let info = this.persistentInfo.get(node);
        if (info === undefined) {
            info = this._buildPersistentInfo(node);
            this.persistentInfo.set(node, info);
        }
        return info;
    }

    _buildPersistentInfo(node) {
        const refs = [];
        let dynamic = false;
        // A dynamic reference anywhere in a subtree makes the whole subtree's
        // fingerprint incomplete, so the flag is propagated up to every
        // ancestor. Without that, INDIRECT("A1")+1 would look like a ref-free
        // (and therefore constant) expression and could serve a stale value
        // after A1 changed.
        const walk = (n) => {
            if (!n) return false;
            let childDynamic = false;
            switch (n.type) {
                case NodeType.CELL_REF:
                    refs.push({ kind: 'cell', ref: String(n.value) });
                    break;
                case NodeType.RANGE_REF:
                    refs.push({ kind: 'range', node: n });
                    break;
                case NodeType.FUNCTION_CALL:
                    if (DYNAMIC_REF_FUNCTIONS.has(n.value)) childDynamic = true;
                    for (const c of n.children || []) childDynamic = walk(c) || childDynamic;
                    break;
                default:
                    for (const c of n.children || []) childDynamic = walk(c) || childDynamic;
            }
            if (childDynamic) dynamic = true;
            return childDynamic;
        };
        walk(node);
        return { refs, dynamic };
    }

    /** Resolver read memoised for the lifetime of one top-level evaluation. */
    _readFpCell(sheet, row, col, resolver) {
        const key = `${sheet || ''}\u0000${row}\u0000${col}`;
        if (this._fpCellCache.has(key)) return this._fpCellCache.get(key);
        const cell = resolver(sheet, row, col);
        this._fpCellCache.set(key, cell);
        return cell;
    }

    /**
     * Fingerprint of the cell values a subtree reads. Two evaluations of the
     * same AST with the same fingerprint must produce the same value, so the
     * pair is a safe cross-evaluation memo key. Returns PERSISTENT_FP_SKIP when
     * the subtree cannot be described this way: a dynamic reference, a cell
     * holding a formula (its computed value is not in the fingerprint), a name
     * that does not resolve to a plain cell, or too many cells to hash cheaply.
     */
    _dependencyFingerprint(node, resolver) {
        const info = this._persistentInfo(node);
        if (info.dynamic) return PERSISTENT_FP_SKIP;
        const parts = [];
        let count = 0;
        for (const dep of info.refs) {
            if (dep.kind === 'cell') {
                let coord;
                try {
                    coord = parseCellRef(dep.ref, this.namedRanges);
                } catch {
                    return PERSISTENT_FP_SKIP;
                }
                if (!coord || !Number.isInteger(coord.row) || !Number.isInteger(coord.col)) {
                    return PERSISTENT_FP_SKIP;
                }
                const cell = this._readFpCell(coord.sheet, coord.row, coord.col, resolver);
                if (cell && cell.formula) return PERSISTENT_FP_SKIP;
                parts.push(`${coord.sheet || ''}:${coord.row}:${coord.col}=${cell ? String(cell.value) : '_'}`);
                if (++count > MAX_PERSISTENT_DEPS) return PERSISTENT_FP_SKIP;
            } else {
                const bounds = this.rangeBounds(dep.node);
                const span = (bounds.maxRow - bounds.minRow + 1) * (bounds.maxCol - bounds.minCol + 1);
                if (span <= 0 || count + span > MAX_PERSISTENT_DEPS) return PERSISTENT_FP_SKIP;
                for (let r = bounds.minRow; r <= bounds.maxRow; r++) {
                    for (let c = bounds.minCol; c <= bounds.maxCol; c++) {
                        const cell = this._readFpCell(bounds.sheet, r, c, resolver);
                        if (cell && cell.formula) return PERSISTENT_FP_SKIP;
                        parts.push(`${bounds.sheet || ''}:${r}:${c}=${cell ? String(cell.value) : '_'}`);
                        count++;
                    }
                }
            }
        }
        return parts.join('|');
    }

    /**
     * Push a new scope onto the name-binding stack.
     * @param {Object} bindings - NAME -> value map
     */
    pushScope(bindings = {}) {
        this.scopeStack.push(bindings);
    }

    /**
     * Pop the innermost scope from the name-binding stack.
     */
    popScope() {
        if (this.scopeStack.length > 1) this.scopeStack.pop();
    }

    /**
     * Look up a bound name (LET variable or LAMBDA parameter) across the
     * current scope stack. Returns undefined when not bound.
     * @param {string} name - Uppercased name
     */
    lookupScoped(name) {
        for (let i = this.scopeStack.length - 1; i >= 0; i--) {
            if (Object.prototype.hasOwnProperty.call(this.scopeStack[i], name)) {
                return this.scopeStack[i][name];
            }
        }
        return undefined;
    }

    /**
     * True when a name is bound anywhere in the scope stack. Unlike
     * lookupScoped, this distinguishes "bound to undefined" (an omitted
     * LAMBDA argument) from "not bound at all" - without it, an omitted
     * parameter would fall through to parseCellRef() and blow up with
     * #NUM! instead of letting ISOMITTED() report TRUE.
     * @param {string} name - Uppercased name
     */
    hasScoped(name) {
        for (let i = this.scopeStack.length - 1; i >= 0; i--) {
            if (Object.prototype.hasOwnProperty.call(this.scopeStack[i], name)) {
                return true;
            }
        }
        return false;
    }
    
    /**
     * Register a function module
     * @param {Object} module - Function module with execute methods
     */
    registerFunctions(module) {
        for (const [name, func] of Object.entries(module)) {
            this.functionRegistry.set(name.toUpperCase(), func);
        }
    }
    
    /**
     * Register a single function
     * @param {string} name - Function name
     * @param {Function} func - Function implementation
     */
    registerFunction(name, func) {
        this.functionRegistry.set(name.toUpperCase(), func);
    }
    
    /**
     * Tokenize + parse a formula, reusing the cached AST when the text is
     * unchanged. Every miss is exactly one parseFormula() call (and therefore
     * one tokenization), so the counters are deterministic operation counts.
     * Parse failures are not cached -- they are rare and the error is handled
     * by the caller the same way every time.
     *
     * @param {string} formula - Formula text without a leading '='
     * @returns {ASTNode} The parsed AST (shared, never mutated by evaluation)
     */
    _parseFormula(formula) {
        const cached = this.disableParseCache ? undefined : this.parseCache.get(formula);
        if (cached !== undefined) {
            this.parseCacheHits++;
            return cached;
        }
        this.parseCacheMisses++;
        const ast = parseFormula(formula, this.namedRanges);
        if (!this.disableParseCache) {
            if (this.parseCache.size >= this.parseCacheLimit) {
                // Map iterates in insertion order: evict the oldest entry.
                this.parseCache.delete(this.parseCache.keys().next().value);
            }
            this.parseCache.set(formula, ast);
        }
        return ast;
    }

    /**
     * Evaluate a formula
     * @param {string} formula - The formula text
     * @param {Function} resolver - Cell resolver function
     * @param {Object} [options] - { seen, depth } for nested formula evaluation
     * @returns {*} The computed value
     */
    evaluate(formula, resolver, options = {}) {
        // Remove leading = if present
        if (formula.startsWith('=')) {
            formula = formula.slice(1);
        }
        
        // Check cache
        const cacheKey = formula;
        if (!this.disableCache && this.cache.has(cacheKey)) {
            return this.cache.get(cacheKey);
        }

        // Reset the dependency budget for a fresh top-level evaluation.
        // Nested formula-cell evaluations pass their `seen` set through (see
        // readFormulaCell / readRangeCell), so the budget keeps accumulating
        // across one formula's dependency graph and only the outermost call
        // resets it. Without this the counter grew across every formula a
        // long-lived engine evaluated -- one engine serves a whole workbook --
        // and once MAX_DEPENDENCIES was reached *every* later formula answered
        // #NUM!, including `SUM(1)`.
        if (options.seen === undefined) {
            this.used = 0;
            // The sub-expression table is only valid for the cell values this
            // evaluation sees. A fresh top-level call (including one for a
            // different formula cell with no shared seen-set) starts clean.
            this.memo.clear();
            this.memoHits = 0;
            this.memoMisses = 0;
            // Resolver values are stable for one top-level evaluation; cache
            // fingerprint reads so two subtrees over the same cells do not
            // read them twice. A fresh evaluation may see changed cell values.
            this._fpCellCache.clear();
        }

        try {
            // Parse and evaluate. Nested formula cells pass their "seen" set
            // and depth through so cycles that span multiple cells are
            // detected (A1 -> A2 -> A1) instead of recursing to the depth cap.
            const ast = this._parseFormula(formula);
            const seen = options.seen || new Set();
            const depth = options.depth || 0;
            const result = this.evaluateNode(ast, resolver, seen, depth);
            
            // Cache result
            if (!this.disableCache) {
                this.cache.set(cacheKey, result);
            }
            
            return result;
        } catch (error) {
            if (ERROR_CODES.has(error.message)) {
                return error.message;
            }
            return ErrorCodes.VALUE;
        }
    }
    
    /**
     * Evaluate an AST node
     * @param {ASTNode} node - The node to evaluate
     * @param {Function} resolver - Cell resolver function
     * @param {Set} seen - Set of seen nodes (for cycle detection)
     * @param {number} depth - Current call depth
     * @returns {*} The computed value
     */
    evaluateNode(node, resolver, seen, depth) {
        // Check depth limit
        if (depth > this.maxCallDepth) {
            throw new Error(ErrorCodes.CYCLE);
        }

        // Sub-expression memoisation. Only composite, pure nodes are worth
        // caching -- leaves are cheap, and volatile/scope-bound subtrees are
        // not reproducible from their text. The table is bounded and cleared
        // at the start of every top-level evaluate(), so it can never serve a
        // result computed against stale cell values.
        let info = null;
        let persistentKey = null;
        const memoizable = this.memoLimit > 0
            && this.scopeStack.length === 1
            && (node.type === NodeType.BINARY_OP
                || node.type === NodeType.UNARY_OP
                || node.type === NodeType.FUNCTION_CALL);
        if (memoizable) {
            info = this._nodeInfo(node);
            if (info.pure && this.memo.has(info.key)) {
                this.memoHits++;
                return this.memo.get(info.key);
            }
            if (info.pure) {
                this.memoMisses++;
                // Cross-evaluation reuse: a different formula string in the
                // same batch may contain this very subtree. Its dependency
                // fingerprint is part of the key, so a changed cell naturally
                // misses rather than serving a stale result.
                if (this.persistentMemoLimit > 0) {
                    const fp = this._dependencyFingerprint(node, resolver);
                    if (fp === PERSISTENT_FP_SKIP) {
                        this.persistentMemoSkipped++;
                    } else {
                        persistentKey = info.key + '\u0000' + fp;
                        const hit = this.persistentMemo.get(persistentKey);
                        if (hit !== undefined) {
                            this.persistentMemoHits++;
                            return hit;
                        }
                        this.persistentMemoMisses++;
                    }
                }
            }
        }

        // Check dependency limit (counts only nodes actually evaluated, so a
        // memo hit is charged no dependency budget).
        this.used++;
        if (this.used > this.maxDependencies) {
            throw new Error(ErrorCodes.NUM);
        }

        let result;
        switch (node.type) {
            case NodeType.NUMBER:
                result = node.value;
                break;

            case NodeType.STRING:
                result = node.value;
                break;

            case NodeType.BOOLEAN:
                result = node.value;
                break;

            case NodeType.BLANK:
                // An omitted argument is Excel's "missing" operand, which
                // behaves exactly like a blank cell: 0 in arithmetic, '' as
                // text, and skipped by the aggregates.
                result = null;
                break;

            case NodeType.CELL_REF:
                result = this.evaluateCellRef(node.value, resolver, seen, depth);
                break;

            case NodeType.RANGE_REF:
                result = this.evaluateRangeRef(node, resolver, seen, depth);
                break;

            case NodeType.BINARY_OP:
                result = this.evaluateBinaryOp(node, resolver, seen, depth);
                break;

            case NodeType.UNARY_OP:
                result = this.evaluateUnaryOp(node, resolver, seen, depth);
                break;

            case NodeType.FUNCTION_CALL:
                result = this.evaluateFunctionCall(node, resolver, seen, depth);
                break;

            case NodeType.INVOKE:
                result = this.evaluateInvoke(node, resolver, seen, depth);
                break;

            default:
                throw new Error(ErrorCodes.VALUE);
        }

        if (memoizable && info.pure && result !== undefined) {
            if (this.memo.size >= this.memoLimit) {
                // Map iterates in insertion order: evict the oldest entry.
                this.memo.delete(this.memo.keys().next().value);
            }
            this.memo.set(info.key, result);
            // Only scalar results are stored across evaluations: a matrix or
            // closure would otherwise be a shared mutable object handed to two
            // independent formula evaluations. The fingerprint is computed
            // before evaluation, so the entry stays keyed to the state it saw.
            if (persistentKey !== null && (result === null || typeof result !== 'object')) {
                if (this.persistentMemo.size >= this.persistentMemoLimit) {
                    this.persistentMemo.delete(this.persistentMemo.keys().next().value);
                }
                this.persistentMemo.set(persistentKey, result);
            }
        }
        return result;
    }

    /**
     * Evaluate an invocation node: LAMBDA(x, body)(arg) applies a closure
     * returned by the callee expression to the argument list. The callee must
     * evaluate to a lambda closure; anything else is a #VALUE! error.
     */
    evaluateInvoke(node, resolver, seen, depth) {
        const [calleeNode, ...argNodes] = node.children;
        const closure = this.evaluateNode(calleeNode, resolver, seen, depth + 1);
        if (!closure || typeof closure !== 'object' || !closure.__lambda) {
            throw new Error(ErrorCodes.VALUE);
        }
        const args = argNodes.map(arg => this.evaluateNode(arg, resolver, seen, depth + 1));
        const bindings = {};
        for (let i = 0; i < closure.params.length; i++) {
            bindings[closure.params[i]] = args[i];
        }
        this.pushScope(bindings);
        try {
            const result = this.evaluateNode(closure.body, resolver, seen, depth + 1);
            return result;
        } finally {
            this.popScope();
        }
    }
    
    /**
     * Evaluate a cell reference
     */
    evaluateCellRef(ref, resolver, seen, depth) {
        // LET variables and LAMBDA parameters are plain names (e.g. "x").
        // Resolve them from the scope stack before attempting cell parsing.
        // hasScoped (not a value check) so a parameter bound to undefined
        // (an omitted LAMBDA argument) is still resolved from scope.
        const name = ref.toUpperCase();
        if (this.hasScoped(name)) {
            return this.lookupScoped(name);
        }
        try {
            const { sheet, row, col } = parseCellRef(ref, this.namedRanges);
            return this.readRangeCell(sheet, row, col, resolver, seen, depth);
        } catch (error) {
            if (isError(error.message)) {
                throw error;
            }
            throw new Error(ErrorCodes.REF, { cause: error });
        }
    }

    /**
     * Read a single cell's value directly by coordinates - the hot path for
     * every range read. Avoids re-building/parsing a "A123" reference string
     * (and the scope walk + try/catch) for every cell in a range.
     */
    readRangeCell(sheet, row, col, resolver, seen, depth) {
        const cell = resolver(sheet, row, col);
        if (!cell) return null;
        // Fast path: plain data cells cannot participate in a cycle, so skip
        // the cache-key string and the three Set operations entirely. Only
        // formula cells need cycle tracking. This is the hot loop for every
        // 100k-cell aggregate/statistical/lookup evaluation.
        if (!cell.formula) return cell.value;
        const cacheKey = `${sheet || ''}:${row}:${col}`;
        if (seen.has(cacheKey)) {
            throw new Error(ErrorCodes.CYCLE);
        }
        seen.add(cacheKey);
        try {
            // Evaluate with the SAME seen set and an incremented depth so
            // cross-cell cycles terminate correctly.
            return this.evaluate(cell.formula, resolver, { seen, depth: depth + 1 });
        } finally {
            seen.delete(cacheKey);
        }
    }

    /**
     * Resolve a RANGE_REF node's bounds. Handles both AST shapes: a
     * RANGE_REF created by the parser's colon operator (children
     * [start, end]) and a RANGE_REF token created by the tokenizer for
     * "A1:B2" (value carries the full range text).
     */
    rangeBounds(node) {
        let startRef;
        let endRef;
        if (node.value && typeof node.value === 'string' && node.value.includes(':')) {
            // Single token, e.g. "A1:B2" or "Sheet1!A1:B10".
            const [startText, endText] = node.value.split(':');
            startRef = parseCellRef(startText, this.namedRanges);
            endRef = parseCellRef(endText, this.namedRanges);
        } else {
            const [startNode, endNode] = node.children || [];
            startRef = startNode && startNode.type === NodeType.CELL_REF
                ? parseCellRef(startNode.value, this.namedRanges)
                : { sheet: null, row: 0, col: 0 };
            endRef = endNode && endNode.type === NodeType.CELL_REF
                ? parseCellRef(endNode.value, this.namedRanges)
                : startRef;
        }
        return {
            sheet: startRef.sheet || endRef.sheet || null,
            minRow: Math.min(startRef.row, endRef.row),
            maxRow: Math.max(startRef.row, endRef.row),
            minCol: Math.min(startRef.col, endRef.col),
            maxCol: Math.max(startRef.col, endRef.col),
        };
    }

    /**
     * Evaluate a range reference (returns a row-major 2D array). Lookup
     * functions (VLOOKUP, INDEX, HLOOKUP) need the matrix shape; aggregate
     * functions read ranges flat via getRangeValues instead.
     */
    evaluateRangeRef(node, resolver, seen, depth) {
        const { sheet, minRow, maxRow, minCol, maxCol } = this.rangeBounds(node);
        // A directly referenced range is materialised as a row-major matrix.
        // Apply the same MAX_BLOCK_CELLS cap the dynamic-array and OFFSET
        // paths use: a row/column count is an unrestricted number and an
        // unbounded block here would allocate until the process dies. The
        // flat aggregate and lookup streams never take this path -- their
        // RANGE_REF arguments are deferred and walked cell by cell -- so a
        // large SUM/COUNT/SUMIF range is unaffected by this cap.
        const cells = (maxRow - minRow + 1) * (maxCol - minCol + 1);
        if (cells > MAX_BLOCK_CELLS) {
            throw new Error(ErrorCodes.NUM);
        }
        this.materializedCells += cells;
        // Bulk fast path: a column-major backing store serves the whole block
        // as a flat array in one call instead of N per-cell resolver lookups.
        if (this.rangeReader) {
            const cells = this.rangeReader(sheet, minRow, maxRow, minCol, maxCol);
            if (cells) {
                const values = [];
                let idx = 0;
                for (let r = minRow; r <= maxRow; r++) {
                    const rowValues = [];
                    for (let c = minCol; c <= maxCol; c++) {
                        const cell = cells[idx++];
                        if (cell && cell.formula) {
                            rowValues.push(this.readFormulaCell(sheet, r, c, cell, resolver, seen, depth + 1));
                        } else {
                            rowValues.push(cell ? cell.value : null);
                        }
                    }
                    values.push(rowValues);
                }
                return values;
            }
        }
        const values = [];
        for (let r = minRow; r <= maxRow; r++) {
            const rowValues = [];
            for (let c = minCol; c <= maxCol; c++) {
                const cell = resolver(sheet, r, c);
                if (cell && cell.formula) {
                    rowValues.push(this.readFormulaCell(sheet, r, c, cell, resolver, seen, depth + 1));
                } else {
                    rowValues.push(cell ? cell.value : null);
                }
            }
            values.push(rowValues);
        }
        return values;
    }

    /**
     * Read a range node's cells directly into an existing flat array - the
     * fast path behind getRangeValues, avoiding the intermediate row-major
     * matrix allocation that SUM/COUNT/AVERAGE over 100k cells would pay.
     */
    readRangeInto(node, resolver, seen, depth, out) {
        const { sheet, minRow, maxRow, minCol, maxCol } = this.rangeBounds(node);
        // Bulk fast path: one call serves the whole block as a flat array.
        if (this.rangeReader) {
            const cells = this.rangeReader(sheet, minRow, maxRow, minCol, maxCol);
            if (cells) {
                const width = maxCol - minCol + 1;
                for (let i = 0; i < cells.length; i++) {
                    const cell = cells[i];
                    if (cell && cell.formula) {
                        const r = minRow + Math.floor(i / width);
                        const c = minCol + (i % width);
                        out.push(this.readFormulaCell(sheet, r, c, cell, resolver, seen, depth + 1));
                    } else {
                        out.push(cell ? cell.value : null);
                    }
                }
                return;
            }
        }
        for (let r = minRow; r <= maxRow; r++) {
            for (let c = minCol; c <= maxCol; c++) {
                // Inline the plain-data fast path: a resolver call plus a push
                // for the common case, so the per-cell method dispatch and the
                // formula branch only run for cells that actually have one.
                const cell = resolver(sheet, r, c);
                if (cell && cell.formula) {
                    out.push(this.readFormulaCell(sheet, r, c, cell, resolver, seen, depth + 1));
                } else {
                    out.push(cell ? cell.value : null);
                }
            }
        }
    }

    /**
     * Visit every value in a range node with a callback - the single-pass
     * aggregate path. Unlike getRangeValues/readRangeInto it never builds an
     * intermediate array: SUM/AVERAGE/COUNT accumulate inline as the range is
     * walked, halving memory traffic on 100k-cell aggregates.
     * @param {Function} fn - Called with each cell value (or null).
     */
    forEachRangeCell(node, resolver, seen, depth, fn) {
        const { sheet, minRow, maxRow, minCol, maxCol } = this.rangeBounds(node);
        const width = maxCol - minCol + 1;
        if (this.rangeReader) {
            const cells = this.rangeReader(sheet, minRow, maxRow, minCol, maxCol);
            if (cells) {
                for (let i = 0; i < cells.length; i++) {
                    const cell = cells[i];
                    if (cell && cell.formula) {
                        const r = minRow + Math.floor(i / width);
                        const c = minCol + (i % width);
                        fn(this.readFormulaCell(sheet, r, c, cell, resolver, seen, depth + 1));
                    } else {
                        fn(cell ? cell.value : null);
                    }
                }
                return;
            }
        }
        for (let r = minRow; r <= maxRow; r++) {
            for (let c = minCol; c <= maxCol; c++) {
                const cell = resolver(sheet, r, c);
                if (cell && cell.formula) {
                    fn(this.readFormulaCell(sheet, r, c, cell, resolver, seen, depth + 1));
                } else {
                    fn(cell ? cell.value : null);
                }
            }
        }
    }

    /**
     * Visit every value across a set of arguments (raw AST nodes, evaluated
     * scalars, or nested arrays) with a callback. Mirrors getRangeValues but
     * streams values to the callback instead of collecting them.
     */
    forEachRangeValue(args, resolver, seen, depth, fn, options = {}) {
        // The callback receives the value plus whether it was read out of a
        // referenced range. Excel coerces a literal text argument that reads as
        // a number (SUM("2") is 2) but never a value that came from a range
        // (SUM(A1) is 0 when A1 holds the text "2"), and the aggregates need
        // that distinction to tell the two apart.
        const walk = (arg, fromRange = false) => {
            if (arg && typeof arg === 'object' && typeof arg.type === 'string') {
                // Raw AST node
                if (arg.type === NodeType.RANGE_REF) {
                    this.forEachRangeCell(arg, resolver, seen, depth + 1, (val) => fn(val, true));
                    return;
                }
                // A single-cell reference is still a reference: Excel coerces a
                // text *argument* but never a value read out of a cell, so
                // SUM(A1) is 0 where SUM("2") is 2.
                const fromReference = fromRange || arg.type === NodeType.CELL_REF;
                let value;
                try {
                    value = this.evaluateNode(arg, resolver, seen, depth + 1);
                } catch (error) {
                    // Callers like COUNT/COUNTA classify error operands
                    // rather than propagating them, so they choose how a
                    // throwing argument is handled instead of aborting
                    // the whole walk: 'skip' drops it (COUNT does not count
                    // errors), 'pass' yields the error value to fn (COUNTA
                    // counts it as a non-empty value).
                    if (options.onError === 'skip' && isError(error.message)) return;
                    if (options.onError === 'pass' && isError(error.message)) {
                        fn(error.message, fromReference);
                        return;
                    }
                    throw error;
                }
                walk(value, fromReference);
            } else if (Array.isArray(arg)) {
                // Already-evaluated range values, so they count as references.
                for (const v of arg) walk(v, true);
            } else {
                fn(arg, fromRange);
            }
        };
        for (const arg of args) walk(arg, false);
    }

    /**
     * Evaluate a formula-bearing cell inside a range, tracking it in the
     * seen-set so cross-cell cycles terminate correctly.
     */
    readFormulaCell(sheet, row, col, cell, resolver, seen, depth) {
        const cacheKey = `${sheet || ''}:${row}:${col}`;
        if (seen.has(cacheKey)) {
            throw new Error(ErrorCodes.CYCLE);
        }
        seen.add(cacheKey);
        try {
            return this.evaluate(cell.formula, resolver, { seen, depth: depth + 1 });
        } finally {
            seen.delete(cacheKey);
        }
    }
    
    /**
     * Evaluate a binary operation
     */
    evaluateBinaryOp(node, resolver, seen, depth) {
        const [left, right] = node.children;
        const leftVal = this.evaluateNode(left, resolver, seen, depth + 1);
        
        // Errors win left-first and the right operand is not evaluated once
        // the left one has failed. Reading a cell that holds an error yields
        // the error *value* (#DIV/0!), while a function body that fails
        // *throws* (#N/A from NA()) and is only turned into a value at the
        // top level. Evaluating the right operand eagerly let that throw
        // unwind before the left error was inspected, so ``A5+NA()`` answered
        // #N/A where Excel and the server engine answer A5's #DIV/0!.
        if (isError(leftVal)) return leftVal;
        const rightVal = this.evaluateNode(right, resolver, seen, depth + 1);
        if (isError(rightVal)) return rightVal;
        
        const op = node.value;
        
        switch (op) {
            case '+':
                return toNumber(leftVal) + toNumber(rightVal);
            case '-':
                return toNumber(leftVal) - toNumber(rightVal);
            case '*':
                return toNumber(leftVal) * toNumber(rightVal);
            case '/': {
                const divisor = toNumber(rightVal);
                if (divisor === 0) throw new Error(ErrorCodes.DIV_ZERO);
                return toNumber(leftVal) / divisor;
            }
            case '^': {
                const base = toNumber(leftVal);
                const exponent = toNumber(rightVal);
                const value = Math.pow(base, exponent);
                if (Number.isFinite(value)) return value;
                // Math.pow answers a negative base with a fractional exponent
                // and an overflow with NaN/Infinity; Excel raises #NUM!.
                // Zero to a negative power is 1 / 0**n, i.e. #DIV/0!. The
                // POWER function in functions/math.js holds the same rules.
                throw new Error(
                    base === 0 && exponent < 0 ? ErrorCodes.DIV_ZERO : ErrorCodes.NUM,
                );
            }
            case '&':
                return toText(leftVal) + toText(rightVal);
            case '=':
                if (typeof leftVal === 'string' || typeof rightVal === 'string') {
                    return textEquals(leftVal, rightVal);
                }
                // A range operand is scalarized first, as toNumber/toText do:
                // two matrices are never compared by reference, so
                // `=A1:A3=A1:A3` is the matrix's #VALUE! rather than a bare
                // FALSE that no other context produces.
                return scalarize(leftVal) === scalarize(rightVal);
            case '<>':
                if (typeof leftVal === 'string' || typeof rightVal === 'string') {
                    return !textEquals(leftVal, rightVal);
                }
                return scalarize(leftVal) !== scalarize(rightVal);
            case '<':
                return toNumber(leftVal) < toNumber(rightVal);
            case '>':
                return toNumber(leftVal) > toNumber(rightVal);
            case '<=':
                return toNumber(leftVal) <= toNumber(rightVal);
            case '>=':
                return toNumber(leftVal) >= toNumber(rightVal);
            default:
                throw new Error(ErrorCodes.VALUE);
        }
    }
    
    /**
     * Evaluate a unary operation
     */
    evaluateUnaryOp(node, resolver, seen, depth) {
        const [operand] = node.children;
        const value = this.evaluateNode(operand, resolver, seen, depth + 1);
        
        if (isError(value)) return value;
        
        const op = node.value;
        
        switch (op) {
            case '-':
                return -toNumber(value);
            // Unary plus is the identity, as in Excel: `+"2"` stays the text
            // `"2"` and `+TRUE` stays TRUE. Only unary minus coerces.
            case '+':
                return value;
            case '%':
                return toNumber(value) / 100;
            default:
                throw new Error(ErrorCodes.VALUE);
        }
    }
    
    /**
     * Evaluate a function call
     */
    evaluateFunctionCall(node, resolver, seen, depth) {
        const funcName = node.value;
        
        // Check if function exists
        const func = this.functionRegistry.get(funcName);
        
        // A name bound by LET/LAMBDA may hold a closure and be invoked like a
        // function (e.g. LET(f, LAMBDA(x, x*x), f(3))). Apply it directly.
        if (!func) {
            const scoped = this.lookupScoped(funcName);
            if (scoped && typeof scoped === 'object' && scoped.__lambda) {
                const args = node.children.map(arg =>
                    this.evaluateNode(arg, resolver, seen, depth + 1)
                );
                const bindings = {};
                for (let i = 0; i < scoped.params.length; i++) {
                    bindings[scoped.params[i]] = args[i];
                }
                this.pushScope(bindings);
                try {
                    return this.evaluateNode(scoped.body, resolver, seen, depth + 1);
                } finally {
                    this.popScope();
                }
            }
            throw new Error(ErrorCodes.NAME);
        }
        
        // A stray argument is #VALUE! before any argument is evaluated, so a
        // function called with the wrong number of arguments never lets an
        // error operand decide the answer (see arity.js).
        if (!validArity(funcName, node.children.length)) {
            throw new Error(ErrorCodes.VALUE);
        }

        const lazy = LAZY_FUNCTIONS.has(funcName);
        let args;
        if (lazy) {
            // Defer evaluation; the function decides which branches to evaluate.
            args = [];
        } else {
            // Aggregate functions read ranges flat via getRangeValues, which
            // accepts raw AST nodes - defer RANGE_REF arguments for them so a
            // 100k-cell range is read once instead of materialized as a 2D
            // matrix and flattened again. All other functions keep the eager
            // matrix evaluation they depend on (VLOOKUP, INDEX, SORT, ...).
            const deferRanges = FLAT_RANGE_FUNCTIONS.has(funcName);
            const propagateErrors = !ERROR_TOLERANT_FUNCTIONS.has(funcName);
            args = node.children.map(arg => {
                // A single-cell reference is deferred alongside a range: the
                // aggregates have to see that the value came from a reference,
                // because Excel never coerces a referenced value.
                if (deferRanges && (arg.type === NodeType.RANGE_REF || arg.type === NodeType.CELL_REF)) {
                    return arg;
                }
                const value = this.evaluateNode(arg, resolver, seen, depth + 1);
                // An error that arrived as a *value* -- a referenced cell
                // holding #DIV/0! -- has to propagate exactly like one raised
                // while evaluating the argument. Without this the coercion
                // helpers mangled it instead of reporting it: ABS(A5) came back
                // #VALUE! for a cell holding #DIV/0!.
                if (propagateErrors && isError(value)) {
                    throw new Error(value);
                }
                return value;
            });
        }
        
        // Execute function
        try {
            return func(args, {
                evaluator: this,
                resolver,
                seen,
                depth,
                // Lazy evaluation support
                lazy,
                rawArgs: lazy ? node.children : null,
                evalArg: (argNode) => this.evaluateNode(argNode, resolver, seen, depth + 1),
            });
        } catch (error) {
            if (isError(error.message)) {
                throw error;
            }
            throw new Error(ErrorCodes.VALUE, { cause: error });
        }
    }
    
    /**
     * Get values from a range for aggregate functions.
     *
     * Accepts BOTH raw AST nodes (when a function is evaluated with unparsed
     * arguments) and already-evaluated values (arrays of cell values from a
     * range evaluation). Flattens nested arrays so SUM(A1:B2, 5) and
     * SUM(A1:B2) both work.
     */
    getRangeValues(args, resolver, seen, depth) {
        const values = [];
        
        const collect = (arg) => {
            if (arg && typeof arg === 'object' && typeof arg.type === 'string') {
                // Raw AST node
                if (arg.type === NodeType.RANGE_REF) {
                    this.readRangeInto(arg, resolver, seen, depth + 1, values);
                } else {
                    collect(this.evaluateNode(arg, resolver, seen, depth + 1));
                }
            } else if (Array.isArray(arg)) {
                // Already-evaluated range values
                for (const v of arg) collect(v);
            } else {
                values.push(arg);
            }
        };
        
        for (const arg of args) collect(arg);
        return values;
    }
    
    /**
     * Clear the cache
     */
    clearCache() {
        this.cache.clear();
        // A batch clear also invalidates sub-expression results: they may have
        // been computed against the values this batch just replaced. The
        // dependency-fingerprinted table self-invalidates on a value change,
        // but clearing it here keeps a long-lived engine's table bounded to
        // the current batch's working set.
        this.memo.clear();
        this.persistentMemo.clear();
        this._fpCellCache.clear();
        // The parse cache is intentionally NOT cleared: ASTs are immutable and
        // independent of cell values, so unchanged formula text keeps its
        // parsed tree across batches. Call clearParseCache() explicitly if a
        // caller really needs to drop it.
    }

    /** Drop all cached ASTs (rare; mostly a test/maintenance hook). */
    clearParseCache() {
        this.parseCache.clear();
    }
    
    /**
     * Reset dependency counter
     */
    resetCounter() {
        this.used = 0;
    }
}

// Export helper functions for use in function modules
export { toNumber, toText, isNumeric, isError, truthy, scalarize };
