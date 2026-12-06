/**
 * Aggregate Functions
 * 
 * SUM, AVERAGE, COUNT, COUNTA, MIN, MAX, PRODUCT, COUNTBLANK, SUMPRODUCT
 * SUMIF, COUNTIF, AVERAGEIF, SUMIFS, COUNTIFS, AVERAGEIFS
 */

import { toNumber, toText, isNumeric, isError, resolveArgument, scalarize, ErrorCodes } from '../evaluator.js';

// A complete signed decimal, optionally in scientific notation. Excel
// *translates* a text argument into a number, so the whole string has to read
// as one: parseFloat("2abc") is 2, which Excel refuses.
const NUMERIC_ARGUMENT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Read a literal text argument the way Excel reads a text number.
 *
 * Only arguments typed into the formula reach this -- text inside a referenced
 * range is never coerced, which is why the range walkers hand their callback a
 * ``fromRange`` flag.
 *
 * @param {*} value - The argument value.
 * @returns {number|null} The number, or null when the text does not read as one.
 */
function coerceArgument(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (!NUMERIC_ARGUMENT.test(text)) return null;
    const number = Number(text);
    // A decimal that overflows a double ("1e999") is not a number to include,
    // so the aggregate ignores it rather than adding infinity to the total.
    return Number.isFinite(number) ? number : null;
}

export const AggregateFunctions = {
    /**
     * SUM(number1, [number2], ...)
     *
     * Single-pass: streams each range value to the accumulator via
     * forEachRangeValue, so a 100k-cell SUM walks the range once and never
     * materializes an intermediate array. Ranges themselves are served by
     * the evaluator's rangeReader when the backing store is column-major.
     */
    SUM: (args, ctx) => {
        let sum = 0;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val, fromRange) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                sum += val;
            } else if (!fromRange) {
                // A text *argument* that reads as a number is coerced
                // (SUM("2") is 2); text inside a referenced range is ignored
                // (SUM(A1) is 0 when A1 holds the text "2"), so a "hi" cell
                // never turns the sum red and a text-formatted number column
                // does not silently add up.
                const num = coerceArgument(val);
                if (num !== null) sum += num;
            }
        });
        if (error) return error;
        return sum;
    },
    
    /**
     * AVERAGE(number1, [number2], ...)
     */
    AVERAGE: (args, ctx) => {
        let sum = 0;
        let count = 0;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val, fromRange) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                sum += val;
                count++;
            } else if (!fromRange) {
                const num = coerceArgument(val);
                if (num !== null) {
                    sum += num;
                    count++;
                }
            }
        });
        if (error) return error;
        if (count === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return sum / count;
    },
    
    /**
     * COUNT(value1, [value2], ...)
     */
    COUNT: (args, ctx) => {
        // COUNT is lazy (see LAZY_FUNCTIONS) so a throwing argument such as
        // 1/0 can be tolerated. Excel's COUNT counts numbers only: an error
        // value or non-numeric text in the arguments is ignored rather than
        // propagated, so COUNT(1, 1/0) is 1 where SUM(1, 1/0) is #DIV/0!.
        let count = 0;
        const input = ctx.lazy ? ctx.rawArgs : args;
        ctx.evaluator.forEachRangeValue(input, ctx.resolver, ctx.seen, ctx.depth,
            (val, fromRange) => {
                // A text argument that reads as a number counts (COUNT("2") is
                // 1) but text inside a referenced range does not, which is the
                // same argument/reference split the other aggregates follow.
                if (isNumeric(val)) count++;
                else if (!fromRange && coerceArgument(val) !== null) count++;
            }, { onError: 'skip' });
        return count;
    },
    
    /**
     * COUNTA(value1, [value2], ...)
     */
    COUNTA: (args, ctx) => {
        // COUNTA counts every non-empty cell, and an error value is not empty,
        // so it contributes to the total (the error is data, not a failure).
        // A throwing argument is still an error value, so it is counted too:
        // COUNTA(1, 1/0) is 2 whereas COUNT(1, 1/0) is 1.
        let count = 0;
        const input = ctx.lazy ? ctx.rawArgs : args;
        ctx.evaluator.forEachRangeValue(input, ctx.resolver, ctx.seen, ctx.depth,
            (val) => {
                if (val !== null && val !== undefined && val !== '') count++;
            }, { onError: 'pass' });
        return count;
    },
    
    /**
     * MIN(number1, [number2], ...)
     */
    MIN: (args, ctx) => {
        let min = Infinity;
        let found = false;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val, fromRange) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                min = Math.min(min, val);
                found = true;
            } else if (!fromRange) {
                const num = coerceArgument(val);
                if (num !== null) {
                    min = Math.min(min, num);
                    found = true;
                }
            }
        });
        if (error) return error;
        if (!found) return 0;
        return min;
    },
    
    /**
     * MAX(number1, [number2], ...)
     */
    MAX: (args, ctx) => {
        let max = -Infinity;
        let found = false;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val, fromRange) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                max = Math.max(max, val);
                found = true;
            } else if (!fromRange) {
                const num = coerceArgument(val);
                if (num !== null) {
                    max = Math.max(max, num);
                    found = true;
                }
            }
        });
        if (error) return error;
        if (!found) return 0;
        return max;
    },
    
    /**
     * PRODUCT(number1, [number2], ...)
     */
    PRODUCT: (args, ctx) => {
        let product = 1;
        let found = false;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val, fromRange) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                product *= val;
                found = true;
            } else if (!fromRange) {
                // Text in a range is ignored: a "hi" cell neither contributes
                // to nor fails the product. Calling toNumber here threw and
                // turned the whole formula into #VALUE!, unlike SUM/MIN/MAX
                // which skip such cells.
                const num = coerceArgument(val);
                if (num !== null) {
                    product *= num;
                    found = true;
                }
            }
        });
        if (error) return error;
        if (!found) return 0;
        return product;
    },
    
    /**
     * COUNTBLANK(range)
     */
    COUNTBLANK: (args, ctx) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        let count = 0;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val) => {
            if (val === null || val === undefined || val === '') count++;
        });
        return count;
    },
    
    /**
     * SUMPRODUCT(array1, [array2], ...)
     */
    SUMPRODUCT: (args, ctx) => {
        if (args.length === 0) throw new Error(ErrorCodes.VALUE);
        
        const matrices = args.map(arg => {
            const values = ctx.evaluator.getRangeValues([arg], ctx.resolver, ctx.seen, ctx.depth);
            return Array.isArray(values[0]) ? values : [values];
        });
        
        // Check all matrices have same shape
        const rows = matrices[0].length;
        const cols = rows > 0 ? matrices[0][0].length : 0;
        
        for (const matrix of matrices) {
            if (matrix.length !== rows) throw new Error(ErrorCodes.VALUE);
            if (rows > 0 && matrix[0].length !== cols) throw new Error(ErrorCodes.VALUE);
        }
        
        // An error cell propagates -- Excel returns it from SUMPRODUCT rather
        // than folding it in as a zero. The scan runs before the product is
        // folded because the fold short-circuits on a blank or non-numeric
        // entry, so SUMPRODUCT("", A5) must still report A5's error instead of
        // the zero the empty text slot reached first. The server engine scans
        // every matrix up front for the same reason.
        for (const matrix of matrices) {
            for (const row of matrix) {
                for (const val of row) {
                    if (isError(val)) return val;
                }
            }
        }
        
        let total = 0;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                let product = 1;
                for (const matrix of matrices) {
                    const val = matrix[r][c];
                    // Excel treats a blank or non-numeric entry as zero rather
                    // than failing the whole product; toNumber("x") threw and
                    // turned the result into #VALUE!.
                    if (val === null || val === undefined || val === '') {
                        product = 0;
                        break;
                    }
                    let num;
                    if (typeof val === 'number') {
                        num = val;
                    } else if (typeof val === 'boolean') {
                        // A logical entry counts as 1/0, the way Excel reads it.
                        num = val ? 1 : 0;
                    } else {
                        // Text counts only when the WHOLE string reads as a
                        // number: parseFloat("2abc") is 2, which Excel and the
                        // server engine both refuse, so that entry is zero.
                        try {
                            num = toNumber(val);
                        } catch {
                            num = 0;
                        }
                    }
                    product *= num;
                }
                total += product;
            }
        }
        
        return total;
    },
    
    /**
     * SUMIF(range, criteria, [sum_range])
     */
    SUMIF: (args, ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const range = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        const predicate = compileCriteria(args[1], ctx);
        const sumRange = args.length === 3 ? 
            ctx.evaluator.getRangeValues([args[2]], ctx.resolver, ctx.seen, ctx.depth) : 
            range;
        
        let total = 0;
        for (let i = 0; i < range.length; i++) {
            if (predicate(range[i])) {
                total += sumRangeValue(sumRange[i]);
            }
        }
        
        return total;
    },
    
    /**
     * COUNTIF(range, criteria)
     */
    COUNTIF: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        
        const range = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        const predicate = compileCriteria(args[1], ctx);
        
        let count = 0;
        for (const val of range) {
            if (predicate(val)) {
                count++;
            }
        }
        
        return count;
    },
    
    /**
     * AVERAGEIF(range, criteria, [average_range])
     */
    AVERAGEIF: (args, ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const range = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        const predicate = compileCriteria(args[1], ctx);
        const avgRange = args.length === 3 ? 
            ctx.evaluator.getRangeValues([args[2]], ctx.resolver, ctx.seen, ctx.depth) : 
            range;
        
        let total = 0;
        let count = 0;
        for (let i = 0; i < range.length; i++) {
            if (predicate(range[i]) && typeof avgRange[i] === 'number') {
                // Excel averages only the numeric entries of the average range:
                // text and blanks are ignored, so a match with no number at all
                // yields #DIV/0! rather than an average of zeroes.
                total += avgRange[i];
                count++;
            }
        }
        
        if (count === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return total / count;
    },
    
    /**
     * SUMIFS(sum_range, criteria_range1, criteria1, [criteria_range2, criteria2], ...)
     */
    SUMIFS: (args, ctx) => {
        if (args.length < 3 || args.length % 2 !== 1) throw new Error(ErrorCodes.VALUE);
        
        const sumRange = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        // Materialize every criteria range ONCE. Reading them inside the
        // row loop would make this O(n * m) per criteria range instead
        // of O(n + m) - a 100k-row criteria would cost 10^10 reads.
        const criteria = [];
        for (let j = 1; j < args.length; j += 2) {
            criteria.push({
                values: ctx.evaluator.getRangeValues([args[j]], ctx.resolver, ctx.seen, ctx.depth),
                test: compileCriteria(args[j + 1], ctx),
            });
        }
        
        let total = 0;
        for (let i = 0; i < sumRange.length; i++) {
            let match = true;
            for (const c of criteria) {
                // A criteria range shorter than the spine has no entry at this
                // position, so the row cannot match: reading `undefined` let it
                // slip through an exact-match test like the empty-string
                // criteria and count, which the server engine refuses.
                if (i >= c.values.length || !c.test(c.values[i])) {
                    match = false;
                    break;
                }
            }
            if (match) {
                total += sumRangeValue(sumRange[i]);
            }
        }
        
        return total;
    },
    
    /**
     * COUNTIFS(criteria_range1, criteria1, [criteria_range2, criteria2], ...)
     */
    COUNTIFS: (args, ctx) => {
        if (args.length < 2 || args.length % 2 !== 0) throw new Error(ErrorCodes.VALUE);
        
        // Materialize each criteria range once (O(n) total, not O(n²)).
        const criteria = [];
        for (let j = 0; j < args.length; j += 2) {
            criteria.push({
                values: ctx.evaluator.getRangeValues([args[j]], ctx.resolver, ctx.seen, ctx.depth),
                test: compileCriteria(args[j + 1], ctx),
            });
        }
        const rangeLength = criteria[0].values.length;
        
        let count = 0;
        for (let i = 0; i < rangeLength; i++) {
            let match = true;
            for (const c of criteria) {
                // A criteria range shorter than the spine has no entry at this
                // position, so the row cannot match: reading `undefined` let it
                // slip through an exact-match test like the empty-string
                // criteria and count, which the server engine refuses.
                if (i >= c.values.length || !c.test(c.values[i])) {
                    match = false;
                    break;
                }
            }
            if (match) {
                count++;
            }
        }
        
        return count;
    },
    
    /**
     * AVERAGEIFS(average_range, criteria_range1, criteria1, ...)
     */
    AVERAGEIFS: (args, ctx) => {
        if (args.length < 3 || args.length % 2 !== 1) throw new Error(ErrorCodes.VALUE);
        
        const avgRange = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        // Materialize each criteria range once (O(n) total, not O(n²)).
        const criteria = [];
        for (let j = 1; j < args.length; j += 2) {
            criteria.push({
                values: ctx.evaluator.getRangeValues([args[j]], ctx.resolver, ctx.seen, ctx.depth),
                test: compileCriteria(args[j + 1], ctx),
            });
        }
        
        let total = 0;
        let count = 0;
        for (let i = 0; i < avgRange.length; i++) {
            let match = true;
            for (const c of criteria) {
                // A criteria range shorter than the spine has no entry at this
                // position, so the row cannot match: reading `undefined` let it
                // slip through an exact-match test like the empty-string
                // criteria and count, which the server engine refuses.
                if (i >= c.values.length || !c.test(c.values[i])) {
                    match = false;
                    break;
                }
            }
            if (match && typeof avgRange[i] === 'number') {
                // As in AVERAGEIF: only numeric average-range entries count.
                total += avgRange[i];
                count++;
            }
        }
        
        if (count === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return total / count;
    }
};

// Helper: compile a criteria string (or value) into a predicate function
// ONCE per function call. The old inline matcher re-ran six startsWith()
// checks plus a parseFloat for every single cell in the range - measurable
// at 100k rows, and completely avoidable.
/**
 * Read a matched cell out of a sum/average range.
 *
 * Excel ignores entries in the summed range that are not numbers - a row that
 * matches the criteria but holds text contributes 0 rather than failing the
 * formula (SUMIF(A1:A3, ">1", B1:B3) is 0 when B holds text). toNumber() alone
 * threw #VALUE! for the whole call.
 * @param {*} value - The matched cell value.
 */
function sumRangeValue(value) {
    try {
        return toNumber(value);
    } catch {
        return 0;
    }
}

/**
 * Rank a value the way Excel orders types: numbers, then text, then logicals.
 * @param {*} value - A cell value.
 */
function criteriaRank(value) {
    if (typeof value === 'boolean') return 2;
    if (typeof value === 'string') return 1;
    return 0;
}

/**
 * Order two values the way Excel sorts them: -1, 0 or 1.
 *
 * Excel's criteria comparisons are not plain numeric coercions: every value is
 * ranked (number < text < FALSE < TRUE) and compared inside its rank, with text
 * compared case-insensitively. So COUNTIF(range, "<>2") counts the text cells
 * and COUNTIF(range, ">1") ignores them, where coercing both sides with
 * toNumber() would throw #VALUE! instead.
 * @param {*} left - First value.
 * @param {*} right - Second value.
 */
export function compareValues(left, right) {
    const leftRank = criteriaRank(left);
    const rightRank = criteriaRank(right);
    if (leftRank !== rightRank) return leftRank < rightRank ? -1 : 1;
    let a;
    let b;
    if (leftRank === 2) {
        a = left ? 1 : 0;
        b = right ? 1 : 0;
    } else if (leftRank === 1) {
        a = toText(left).toLowerCase();
        b = toText(right).toLowerCase();
    } else {
        a = toNumber(left);
        b = toNumber(right);
    }
    if (a === b) return 0;
    return a < b ? -1 : 1;
}

/**
 * Report whether text has to be read as an Excel pattern.
 *
 * That is the case when it carries a wildcard -- `*` for any run of
 * characters, `?` for exactly one -- or an escape sequence, because only the
 * pattern path honours one: a `~` before `*`, `?` or `~` makes that character
 * literal, so the criteria "tw~*" matches the text "tw*", where comparing the
 * string as it stands would look for a tilde. A `~` before an ordinary
 * character is itself literal, as in Excel.
 * @param {string} pattern - The criteria or lookup text.
 */
export function isPattern(pattern) {
    for (let i = 0; i < pattern.length; i++) {
        const char = pattern[i];
        if (char === '~' && i + 1 < pattern.length && '*?~'.includes(pattern[i + 1])) {
            return true;
        }
        if (char === '*' || char === '?') return true;
    }
    return false;
}

/**
 * Bounded cache of compiled wildcard RegExp instances.
 *
 * COUNTIF/SUMIF compile their wildcard once per call and close over it, but
 * exact VLOOKUP/HLOOKUP/MATCH/XLOOKUP scans funnel every row through
 * lookupEquals() -> wildcardPatternMatch(), which used to compile the same
 * expression again for each of up to 100k rows. The expression depends only on
 * the (fixed) lookup pattern, never on the row value, and carries no g/y flag,
 * so it has no mutable lastIndex state to leak between callers. FIFO-bounded so
 * a stream of unique patterns cannot grow it without limit. Exposed as a
 * factory so reuse and the bound can be asserted deterministically under bare
 * Node.
 */
export const WILDCARD_REGEX_CACHE_CAP = 32;
export function createWildcardRegexCache(limit = WILDCARD_REGEX_CACHE_CAP) {
    const max = Math.max(1, Math.floor(Number(limit) || WILDCARD_REGEX_CACHE_CAP));
    const map = new Map();
    let hits = 0;
    let misses = 0;
    let evictions = 0;

    return {
        regexFor(pattern) {
            const folded = String(pattern == null ? '' : pattern).toLowerCase();
            let expression = map.get(folded);
            if (expression !== undefined) {
                hits += 1;
                return expression;
            }
            misses += 1;
            expression = _compileWildcardRegExp(folded);
            map.set(folded, expression);
            while (map.size > max) {
                map.delete(map.keys().next().value);
                evictions += 1;
            }
            return expression;
        },
        clear() {
            map.clear();
            hits = 0;
            misses = 0;
            evictions = 0;
        },
        get size() { return map.size; },
        get stats() { return { hits, misses, evictions, size: map.size, limit: max }; },
    };
}

const sharedWildcardRegexCache = createWildcardRegexCache();
export function getWildcardRegexCache() {
    return sharedWildcardRegexCache;
}

/**
 * Compile a wildcard pattern, folded to lower case.
 *
 * Matching folds the pattern and the cell through `toLowerCase()` and applies
 * this case-sensitively. The regex `i` flag folds a different set of
 * characters than `toLowerCase()` does (JS matches `K` against the Kelvin sign)
 * and the server engine folds through `str.lower()` instead, so relying on the
 * flag made the two disagree; the fold used by the rest of the comparisons -
 * `textEquals` and the criteria's `=`, both `toLowerCase() === toLowerCase()`
 * -- is the one that applies here too.
 *
 * The compiled expression is shared through a bounded cache: COUNTIF/SUMIF
 * build it once per call, and exact lookup scans reuse it across every row.
 * @param {string} pattern - The criteria text, already known to hold a wildcard.
 */
function wildcardRegExp(pattern) {
    return getWildcardRegexCache().regexFor(pattern);
}

/** Compile the expression for one folded wildcard pattern (cache miss only). */
function _compileWildcardRegExp(pattern) {
    let source = '';
    for (let i = 0; i < pattern.length; i++) {
        const char = pattern[i];
        if (char === '~' && i + 1 < pattern.length && '*?~'.includes(pattern[i + 1])) {
            source += escapeRegExp(pattern[i + 1]);
            i++;
            continue;
        }
        if (char === '*') source += '.*';
        else if (char === '?') source += '.';
        // A `~` before an ordinary character (and every other character)
        // is literal, matching Excel.
        else source += escapeRegExp(char);
    }
    return new RegExp(`^${source}$`, 's');
}

function escapeRegExp(char) {
    // `*` and `?` belong here even though the wildcard branches above handle
    // them first: the only way either reaches this function is through a `~`
    // escape, which has to compile to a literal -- without them the compiler
    // threw "Nothing to repeat" on a pattern like "~*".
    return char.replace(/[.+*?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Match text against an Excel-style wildcard pattern (`*`, `?`, `~`).
 * @param {RegExp} compiled - The pattern from {@link wildcardRegExp}.
 * @param {string} text - The cell text.
 */
function wildcardMatch(compiled, text) {
    compiled.lastIndex = 0;
    return compiled.test(text.toLowerCase());
}

/**
 * Match a value against an Excel wildcard pattern (`*`, `?`, `~`).
 *
 * Only text can match a pattern -- a number, a boolean or a blank never does,
 * the same way COUNTIF(range, "tw*") counts only the text cells. The criteria
 * comparisons, the exact lookups (V/HLOOKUP, MATCH) and XLOOKUP's wildcard
 * mode all come through here, so one rule covers every pattern in the engine.
 *
 * @param {string} pattern - The pattern, known to carry a wildcard.
 * @param {*} value - The candidate value.
 * @returns {boolean} True when the value matches the pattern.
 */
export function wildcardPatternMatch(pattern, value) {
    return typeof value === 'string' && wildcardMatch(wildcardRegExp(pattern), value);
}

/**
 * Apply one operator-prefixed criteria to a cell value.
 * @param {string} op - One of >=, <=, <>, >, <, =.
 * @param {*} value - The cell value.
 * @param {string} target - The operand after the operator.
 */
function criteriaOperator(op, value, target) {
    if ((op === '=' || op === '<>') && isPattern(target)) {
        // Excel's wildcards only pattern-match text: COUNTIF(range, "=tw*")
        // matches the text cells starting with "tw", while a number, a
        // boolean or a blank never matches (so "<>tw*" counts them, the same
        // way "<>x" already counts every cross-type value today).
        const matched = wildcardPatternMatch(target, value);
        return op === '<>' ? !matched : matched;
    }
    const operand = NUMERIC_ARGUMENT.test(target) ? Number(target) : target;
    const order = compareValues(value, operand);
    switch (op) {
        case '>': return order > 0;
        case '<': return order < 0;
        case '>=': return order >= 0;
        case '<=': return order <= 0;
        case '<>': return order !== 0;
        default: return order === 0;
    }
}

/**
 * Excel comparison operators, longest first so the two-character operators
 * (">=", "<=", "<>") are matched before their single-character prefixes.
 * compileCriteria() runs once per SUMIF / COUNTIF / AVERAGEIF cell and once
 * per criteria pair in the *IFS forms -- i.e. once per rendered cell. The old
 * body rebuilt this six-string array on every call. It is a pure constant
 * keyed on nothing (no cell/user state): the values never vary and only the
 * criteria text being tested changes, so a single frozen table is reused.
 */
let _criteriaOps = null;
export const criteriaOpsStats = { builds: 0 };

export function getCriteriaOps() {
    if (_criteriaOps === null) {
        _criteriaOps = Object.freeze(['>=', '<=', '<>', '>', '<', '=']);
        criteriaOpsStats.builds += 1;
    }
    return _criteriaOps;
}

/** Diagnostics/maintenance seam: drop the cached table and reset its counter. */
export function clearCriteriaOps() {
    _criteriaOps = null;
    criteriaOpsStats.builds = 0;
}

function compileCriteria(criteria, ctx) {
    // The criteria arrives unevaluated (SUMIF/COUNTIF are range functions), so
    // a criterion written as a reference -- COUNTIF(A1:A3, A1) -- has to be
    // read from its cell first; comparing the raw node matched nothing. The
    // criteria is one scalar, so a range read where it belongs follows the
    // pooled rule: an error cell propagates and a multi-cell range is #VALUE!.
    // Without this COUNTIF(A1:A5, A1:A5) compared the whole matrix and
    // answered 0 where the server engine propagates the error.
    criteria = scalarize(resolveArgument(criteria, ctx));
    let test;
    if (typeof criteria === 'string') {
        for (const op of getCriteriaOps()) {
            // A lone operator ("<") is a plain text criteria, not a comparison
            // against an empty operand.
            if (criteria.length > op.length && criteria.startsWith(op)) {
                const target = criteria.slice(op.length).trim();
                if ((op === '=' || op === '<>') && isPattern(target)) {
                    const compiled = wildcardRegExp(target);
                    test = op === '<>'
                        ? (v) => typeof v !== 'string' || !wildcardMatch(compiled, v)
                        : (v) => typeof v === 'string' && wildcardMatch(compiled, v);
                } else {
                    test = (v) => criteriaOperator(op, v, target);
                }
                break;
            }
        }
        if (!test) {
            if (isPattern(criteria)) {
                // A bare pattern (COUNTIF(range, "tw*")) is Excel's `=` with
                // wildcards: only text cells can match it.
                const compiled = wildcardRegExp(criteria);
                test = (v) => typeof v === 'string' && wildcardMatch(compiled, v);
            } else {
                // Exact text match, case-insensitive like Excel's.
                const needle = criteria.toLowerCase();
                test = (v) => toText(v).toLowerCase() === needle;
            }
        }
    } else {
        // Exact value match.
        test = (v) => v === criteria;
    }
    // A cell that holds an error never matches a criteria; only an error in
    // the criteria *argument* propagates.
    return (v) => !isError(v) && test(v);
}
