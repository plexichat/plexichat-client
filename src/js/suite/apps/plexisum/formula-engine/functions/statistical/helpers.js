/**
 * Statistical helpers - shared value normalization and distribution
 * primitives used across the statistical function family.
 *
 * Contains the numeric plumbing (range flattening, means) plus the
 * special-function cores (log-gamma, regularized lower incomplete gamma,
 * regularized incomplete beta) that power GAMMADIST/GAMMAINV and
 * BETADIST/BETAINV.
 */

import { toNumber, isError, ErrorCodes } from '../../evaluator.js';

/**
 * Flatten evaluated arguments into a flat list of scalar values.
 * Ranges evaluate as row-major 2D arrays, so this recurses and drops
 * blanks/errors. When `ctx` is provided, raw AST range nodes (deferred by
 * the evaluator's FLAT_RANGE_FUNCTIONS) are streamed through
 * forEachRangeValue instead of being materialized as 2D matrices first.
 */
export function flattenValues(args, ctx) {
    const out = [];
    if (ctx && ctx.evaluator) {
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (value) => {
            if (value !== null && value !== undefined && !isError(value)) out.push(value);
        });
        return out;
    }
    const walk = (value) => {
        if (Array.isArray(value)) {
            for (const item of value) walk(item);
        } else if (value !== null && value !== undefined && !isError(value)) {
            out.push(value);
        }
    };
    for (const arg of args) walk(arg);
    return out;
}

/**
 * Flatten and coerce to numbers in ONE pass, dropping non-numeric values.
 * (The previous implementation chained flatten -> map -> filter, allocating
 * two intermediate arrays and walking the range three times.) With `ctx`
 * present, deferred raw range nodes are streamed through the evaluator so
 * the range is read exactly once from the column-major store.
 */
// Excel ignores text cells in statistical ranges (LARGE, STDEV, PERCENTILE,
// ...); toNumber() throws #VALUE! for non-numeric text, so coerce defensively
// and skip anything that doesn't yield a number. Pure function, hoisted to
// module scope so the 100k-cell streaming loops don't allocate a closure per
// call.
const coerceNumber = (value) => {
    if (value === null || value === undefined || isError(value)) return NaN;
    if (typeof value === 'boolean') return value ? 1 : 0;
    try {
        return toNumber(value);
    } catch {
        return NaN;
    }
};

/**
 * Coerce a value the way Excel's "A" statistical functions (AVERAGEA, MAXA,
 * MINA) read it: a number is itself, a logical is 1/0, and text counts as its
 * value only when the WHOLE string reads as a number -- parseFloat("2abc") is
 * 2, which Excel refuses, so a prefix is zero -- and as zero otherwise.
 *
 * Unlike ``coerceNumber``, a value that is present is never dropped: the A
 * variants count a text entry (as zero), so the caller must still count it.
 *
 * @param {*} value - The cell value or argument.
 * @returns {number} Its numeric reading.
 */
export function coerceNumberOrZero(value) {
    const num = coerceNumber(value);
    return Number.isNaN(num) ? 0 : num;
}

/**
 * Stream numeric values from args through a callback in one pass, skipping
 * non-numeric cells (Excel ignores text in statistical ranges). With `ctx`
 * present, deferred raw range nodes stream through the evaluator's
 * forEachRangeValue so the range is read exactly once from the column-major
 * store without materializing an array — the same pattern SUM/COUNT use.
 */
export function forEachNumericValue(args, ctx, callback) {
    if (ctx && ctx.evaluator) {
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (value) => {
            const num = coerceNumber(value);
            if (!isNaN(num)) callback(num);
        });
        return;
    }
    const walk = (value) => {
        if (Array.isArray(value)) {
            for (const item of value) walk(item);
            return;
        }
        const num = coerceNumber(value);
        if (!isNaN(num)) callback(num);
    };
    for (const arg of args) walk(arg);
}

/**
 * Flatten and coerce to numbers into a fresh array (for functions that need
 * random access, e.g. the quickselect order statistics). Streams via
 * forEachNumericValue so both paths share one coercion rule.
 */
export function numericValues(args, ctx) {
    const out = [];
    forEachNumericValue(args, ctx, (num) => out.push(num));
    return out;
}

/** Arithmetic mean. */
/**
 * Add numbers the way the server engine's ``sum()`` does.
 *
 * Python's ``sum()`` over floats uses Neumaier compensated summation, so a
 * plain left-to-right loop can land a unit in the last place away from the
 * server and, once the value is concatenated, print a different string:
 * ``VAR(1e3, 12, 1, 2, 3)&""`` was ``198223.30000000002`` with the naive loop
 * and ``198223.3`` on the server. The compensation costs one extra term per
 * value and leaves a small exact sum unchanged.
 *
 * @param {Iterable<number>} values - The numbers to add.
 * @param {(value: *) => number} [transform] - Optional per-value mapping.
 * @returns {number} The compensated sum.
 */
export function sumNumbers(values, transform) {
    let sum = 0;
    let compensation = 0;
    for (const raw of values) {
        const value = transform ? transform(raw) : raw;
        const total = sum + value;
        if (Math.abs(sum) >= Math.abs(value)) compensation += (sum - total) + value;
        else compensation += (value - total) + sum;
        sum = total;
    }
    return sum + compensation;
}

export function mean(values) {
    if (values.length === 0) throw new Error(ErrorCodes.DIV_ZERO);
    return sumNumbers(values) / values.length;
}

/**
 * Iterative quickselect with median-of-three pivoting.
 *
 * Returns the k-th smallest element (0-based) of `arr`, partially
 * partitioning it in place. Average O(n) vs the O(n log n) of a full sort,
 * which is what LARGE/SMALL/PERCENTILE/MEDIAN used to pay per call. The
 * median-of-three pivot makes the pathological O(n^2) case vanishingly
 * unlikely, and the loop form avoids any recursion depth concerns.
 *
 * Note: `arr` is mutated (it must be a disposable copy — the numeric
 * coercers return fresh arrays).
 */
export function quickselect(arr, k) {
    let lo = 0, hi = arr.length - 1;
    while (lo < hi) {
        // Median-of-three: order arr[lo], arr[mid], arr[hi] so the pivot is
        // a robust middle value rather than a worst-case end element.
        const mid = lo + ((hi - lo) >> 1);
        if (arr[mid] < arr[lo]) { const t = arr[lo]; arr[lo] = arr[mid]; arr[mid] = t; }
        if (arr[hi] < arr[lo]) { const t = arr[lo]; arr[lo] = arr[hi]; arr[hi] = t; }
        if (arr[hi] < arr[mid]) { const t = arr[mid]; arr[mid] = arr[hi]; arr[hi] = t; }
        const pivot = arr[mid];
        // Park the pivot at the end, then Lomuto-partition the rest.
        arr[mid] = arr[hi];
        let store = lo;
        for (let i = lo; i < hi; i++) {
            // `<=` sends duplicates left, so the partition is exact:
            // [lo, store) all <= pivot, arr[store] = pivot, rest > pivot.
            if (arr[i] <= pivot) {
                const t = arr[store]; arr[store] = arr[i]; arr[i] = t;
                store++;
            }
        }
        arr[hi] = arr[store];
        arr[store] = pivot;
        if (k === store) return pivot;
        if (k < store) hi = store - 1;
        else lo = store + 1;
    }
    return arr[lo];
}

/**
 * Median via quickselect instead of a full sort: one O(n) selection for odd
 * lengths, two for even (the two middle order statistics, averaged). Both
 * selections run on the same mutated array — valid because quickselect only
 * depends on the multiset.
 *
 * Note: `values` is mutated in place (callers must pass a disposable copy;
 * the numeric coercers return fresh arrays).
 */
export function median(values) {
    if (values.length === 0) throw new Error(ErrorCodes.NUM);
    const mid = values.length >> 1;
    if (values.length % 2 === 1) return quickselect(values, mid);
    const hi = quickselect(values, mid);
    const lo = quickselect(values, mid - 1);
    return (lo + hi) / 2;
}

/**
 * Standard normal CDF via Hart's algorithm approximation.
 */
export function gaussian(z) {
    const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741;
    const a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
    const sign = z < 0 ? -1 : 1;
    const x = Math.abs(z) / Math.sqrt(2);
    const t = 1 / (1 + p * x);
    const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
    return 0.5 * (1 + sign * y);
}

/**
 * Shared, lazily built Lanczos coefficient table for gammaln().
 *
 * gammaln() is evaluated once per rendered cell (GAMMALN / GAMMADIST /
 * GAMMAINV / BETADIST / BETAINV, plus the internal regGammaP / betai calls
 * those functions make). The published coefficients are decimal strings:
 * several carry more digits than a double can represent exactly, so they
 * must be parsed with Number() rather than written as imprecise floating
 * literals. The old body rebuilt that six-string array and ran `.map(Number)`
 * (a fresh closure plus six string parses) on every call. It is now parsed
 * once, frozen, and reused. The table is a pure constant keyed on nothing
 * (no cell/user state), and `g` is still read from the argument on every
 * call, so no output can go stale.
 */
let _gammalnCof = null;
export const gammalnCofStats = { builds: 0 };

export function getGammalnCof() {
    if (_gammalnCof === null) {
        _gammalnCof = Object.freeze([
            '76.18009172947146', '-86.50532032941677', '24.01409824083091',
            '-1.231739572450155', '0.1208650973866179e-2', '-0.5395239384953e-5',
        ].map(Number));
        gammalnCofStats.builds += 1;
    }
    return _gammalnCof;
}

/** Diagnostics/maintenance seam: drop the cached table and reset its counter. */
export function clearGammalnCof() {
    _gammalnCof = null;
    gammalnCofStats.builds = 0;
}

/**
 * Natural log of the gamma function (Lanczos approximation, g > 0).
 */
export function gammaln(g) {
    const cof = getGammalnCof();
    let x = g, tmp = x + 5.5;
    tmp -= (x + 0.5) * Math.log(tmp);
    let ser = Number('1.000000000190015');
    for (let j = 0; j < 6; j++) ser += cof[j] / ++x;
    const result = -tmp + Math.log(Number('2.5066282746310005') * ser / g);
    return result;
}

/**
 * Regularized lower incomplete gamma P(a, x).
 * Uses the series representation for x < a+1 and a continued fraction
 * otherwise (Numerical Recipes gser/gcf).
 */
export function regGammaP(a, x) {
    if (x <= 0) return 0;
    if (a <= 0) return NaN;
    const gln = gammaln(a);
    if (x < a + 1) {
        let ap = a, sum = 1 / a, del = sum;
        for (let n = 0; n < 1000; n++) {
            ap += 1;
            del *= x / ap;
            sum += del;
            if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
        }
        return sum * Math.exp(-x + a * Math.log(x) - gln);
    }
    let b = x + 1 - a;
    let c = 1e300, d = 1 / b, h = d;
    for (let i = 1; i < 1000; i++) {
        const an = -i * (i - a);
        b += 2;
        d = an * d + b;
        if (Math.abs(d) < 1e-300) d = 1e-300;
        c = b + an / c;
        if (Math.abs(c) < 1e-300) c = 1e-300;
        d = 1 / d;
        const del = d * c;
        h *= del;
        if (Math.abs(del - 1) < 1e-12) break;
    }
    return 1 - Math.exp(-x + a * Math.log(x) - gln) * h;
}

/**
 * Continued fraction for the incomplete beta function (Numerical Recipes
 * betacf).
 */
function betacf(x, a, b) {
    const MAXIT = 200, EPS = 3e-12, FPMIN = 1e-300;
    const qab = a + b, qap = a + 1, qam = a - 1;
    let c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= MAXIT; m++) {
        const m2 = 2 * m;
        let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
        d = 1 + aa * d;
        if (Math.abs(d) < FPMIN) d = FPMIN;
        c = 1 + aa / c;
        if (Math.abs(c) < FPMIN) c = FPMIN;
        d = 1 / d;
        h *= d * c;
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
        d = 1 + aa * d;
        if (Math.abs(d) < FPMIN) d = FPMIN;
        c = 1 + aa / c;
        if (Math.abs(c) < FPMIN) c = FPMIN;
        d = 1 / d;
        const del = d * c;
        h *= del;
        if (Math.abs(del - 1) < EPS) break;
    }
    return h;
}

/**
 * Regularized incomplete beta function I_x(a, b).
 */
export function betai(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const lnBeta = gammaln(a) + gammaln(b) - gammaln(a + b);
    const front = Math.exp(a * Math.log(x) + b * Math.log(1 - x) - lnBeta);
    if (x < (a + 1) / (a + b + 2)) {
        return front * betacf(x, a, b) / a;
    }
    return 1 - front * betacf(1 - x, b, a) / b;
}
