/**
 * Descriptive statistics - location, spread, rank and shape measures.
 */

import { toNumber, resolveArgument, ErrorCodes } from '../../evaluator.js';
import { flattenValues, forEachNumericValue, numericValues, mean, median, quickselect, coerceNumberOrZero } from './helpers.js';

function percentile(values, p) {
    if (p < 0 || p > 1 || values.length === 0) throw new Error(ErrorCodes.NUM);
    // PERCENTILE.INC: rank = p * (n - 1), linearly interpolating between the
    // floor and ceil order statistics. Two quickselects cost O(n) total and
    // never materialize a sorted copy, vs the old full sort.
    const rank = p * (values.length - 1);
    const lo = Math.floor(rank);
    const hi = Math.ceil(rank);
    if (lo === hi) return quickselect(values, lo);
    // Each quickselect mutates `values`; both calls are valid because the
    // multiset is unchanged and quickselect only needs the contents.
    const hiVal = quickselect(values, hi);
    const loVal = quickselect(values, lo);
    return loVal + (hiVal - loVal) * (rank - lo);
}

// The squared deviations are where the spread measures overflow: the sum of
// the squares leaves the doubles long before the values themselves do. An
// overflowing double is not a cell value, so the variance (and every function
// built on it) answers #NUM!, matching the server engine.
function varianceSample(values) {
    if (values.length < 2) throw new Error(ErrorCodes.DIV_ZERO);
    const m = mean(values);
    let sum = 0;
    for (const v of values) sum += (v - m) * (v - m);
    const variance = sum / (values.length - 1);
    if (!Number.isFinite(variance)) throw new Error(ErrorCodes.NUM);
    return variance;
}

function variancePopulation(values) {
    if (values.length === 0) throw new Error(ErrorCodes.DIV_ZERO);
    const m = mean(values);
    let sum = 0;
    for (const v of values) sum += (v - m) * (v - m);
    const variance = sum / values.length;
    if (!Number.isFinite(variance)) throw new Error(ErrorCodes.NUM);
    return variance;
}

export const DescriptiveFunctions = {
    AVERAGEA: (args, ctx) => {
        // The A variants count a text entry as part of the average (as zero)
        // rather than skipping it, so the divisor is every value flattenValues
        // kept -- blanks were dropped there. parseFloat used to read a numeric
        // prefix ("2abc" counted as 2); the shared strict coercion reads the
        // whole string and treats a prefix as zero, like MAXA/MINA below.
        const values = flattenValues(args, ctx);
        if (values.length === 0) throw new Error(ErrorCodes.DIV_ZERO);
        let sum = 0;
        for (const v of values) sum += coerceNumberOrZero(v);
        return sum / values.length;
    },

    MAXA: (args, ctx) => {
        const values = flattenValues(args, ctx);
        let max = -Infinity;
        for (const v of values) {
            const n = coerceNumberOrZero(v);
            if (!isNaN(n) && n > max) max = n;
        }
        if (max === -Infinity) return 0;
        return max;
    },

    MINA: (args, ctx) => {
        const values = flattenValues(args, ctx);
        let min = Infinity;
        for (const v of values) {
            const n = coerceNumberOrZero(v);
            if (!isNaN(n) && n < min) min = n;
        }
        if (min === Infinity) return 0;
        return min;
    },

    MEDIAN: (args, ctx) => median(numericValues(args, ctx)),

    MODE: (args, ctx) => {
        const values = numericValues(args, ctx);
        if (values.length === 0) throw new Error(ErrorCodes.NUM);
        const counts = new Map();
        let best = null, bestCount = 0;
        for (const v of values) {
            const c = (counts.get(v) || 0) + 1;
            counts.set(v, c);
            if (c > bestCount) { bestCount = c; best = v; }
        }
        if (bestCount === 1) throw new Error(ErrorCodes.NUM);
        return best;
    },

    LARGE: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        // numericValues already returns a fresh array, so quickselect can
        // mutate it in place (no extra [...values] copy as the sort needed).
        const values = numericValues([args[0]], ctx);
        const k = Math.floor(toNumber(resolveArgument(args[1], ctx)));
        if (k < 1 || k > values.length) throw new Error(ErrorCodes.NUM);
        // k-th largest == (n-k)-th smallest (0-based).
        return quickselect(values, values.length - k);
    },

    SMALL: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const values = numericValues([args[0]], ctx);
        const k = Math.floor(toNumber(resolveArgument(args[1], ctx)));
        if (k < 1 || k > values.length) throw new Error(ErrorCodes.NUM);
        return quickselect(values, k - 1);
    },

    RANK: (args, ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        const target = toNumber(resolveArgument(args[0], ctx));
        const order = args.length === 3 ? toNumber(resolveArgument(args[2], ctx)) : 0;
        // Competition ranking with no sort and no intermediate array: the
        // rank is 1 + the count of values strictly greater (descending) or
        // strictly less (ascending) than the target, streamed in one pass.
        // Ties share the top rank of their set, matching Excel.
        let count = 0, found = false;
        forEachNumericValue([args[1]], ctx, (v) => {
            if (v === target) found = true;
            else if (order ? v < target : v > target) count++;
        });
        if (!found) throw new Error(ErrorCodes.NA);
        return count + 1;
    },

    PERCENTILE: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        return percentile(numericValues([args[0]], ctx), toNumber(resolveArgument(args[1], ctx)));
    },

    QUARTILE: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const values = numericValues([args[0]], ctx);
        const q = Math.floor(toNumber(resolveArgument(args[1], ctx)));
        if (q < 0 || q > 4) throw new Error(ErrorCodes.NUM);
        return percentile(values, q / 4);
    },

    GEOMEAN: (args, ctx) => {
        const values = numericValues(args, ctx);
        if (values.length === 0 || values.some(v => v < 0)) throw new Error(ErrorCodes.NUM);
        let logSum = 0;
        for (const v of values) logSum += Math.log(v);
        return Math.exp(logSum / values.length);
    },

    HARMEAN: (args, ctx) => {
        const values = numericValues(args, ctx);
        if (values.length === 0 || values.some(v => v <= 0)) throw new Error(ErrorCodes.NUM);
        let recipSum = 0;
        for (const v of values) recipSum += 1 / v;
        return values.length / recipSum;
    },

    AVEDEV: (args, ctx) => {
        const values = numericValues(args, ctx);
        const m = mean(values);
        let sum = 0;
        for (const v of values) sum += Math.abs(v - m);
        const result = sum / values.length;
        if (!Number.isFinite(result)) throw new Error(ErrorCodes.NUM);
        return result;
    },

    DEVSQ: (args, ctx) => {
        const values = numericValues(args, ctx);
        const m = mean(values);
        let sum = 0;
        for (const v of values) sum += (v - m) * (v - m);
        if (!Number.isFinite(sum)) throw new Error(ErrorCodes.NUM);
        return sum;
    },

    STDEV: (args, ctx) => Math.sqrt(varianceSample(numericValues(args, ctx))),

    STDEVP: (args, ctx) => Math.sqrt(variancePopulation(numericValues(args, ctx))),

    VAR: (args, ctx) => varianceSample(numericValues(args, ctx)),

    VARP: (args, ctx) => variancePopulation(numericValues(args, ctx)),

    TRIMMEAN: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const values = numericValues([args[0]], ctx);
        const percent = toNumber(resolveArgument(args[1], ctx));
        if (percent < 0 || percent >= 1 || values.length === 0) throw new Error(ErrorCodes.NUM);
        const sorted = [...values].sort((a, b) => a - b);
        const trim = Math.floor(sorted.length * percent / 2);
        const trimmed = sorted.slice(trim, sorted.length - trim);
        return mean(trimmed);
    },

    STANDARDIZE: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        const m = toNumber(args[1]);
        const sd = toNumber(args[2]);
        if (sd <= 0) throw new Error(ErrorCodes.NUM);
        return (x - m) / sd;
    },

    PERCENTRANK: (args, ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(resolveArgument(args[1], ctx));
        const significance = args.length === 3 ? toNumber(resolveArgument(args[2], ctx)) : 3;
        // Excel rejects a significance below one outright.
        if (significance < 1) throw new Error(ErrorCodes.NUM);
        // One streamed pass for the min/max bounds and the <x / =x counts
        // that (lessThan + 0.5 * equal) / n needs — no sort, no array. The
        // stream order never matters for these counts, so results are
        // identical to the old sort-based implementation.
        let min = Infinity, max = -Infinity, lessThan = 0, equal = 0, n = 0;
        forEachNumericValue([args[0]], ctx, (v) => {
            n++;
            if (v < min) min = v;
            if (v > max) max = v;
            if (v < x) lessThan++;
            else if (v === x) equal++;
        });
        if (n === 0) throw new Error(ErrorCodes.NUM);
        if (x < min || x > max) throw new Error(ErrorCodes.NA);
        const rank = (lessThan + 0.5 * equal) / n;
        // A double carries ~15 significant digits and 10**exponent stops being
        // representable past 1e308, so a larger significance returns the
        // unrounded rank; dividing an infinity by itself gave NaN, which the
        // sheet read as a blank.
        if (!Number.isFinite(significance) || Math.floor(significance) > 308) return rank;
        const factor = 10 ** Math.floor(significance);
        return Math.round(rank * factor) / factor;
    },


};
