/**
 * Probability distributions - normal, binomial, poisson, exponential,
 * weibull, gamma, and beta CDFs/PDFs plus their inverses.
 */

import { toNumber, ErrorCodes, MAX_LOOP_ITERATIONS } from '../../evaluator.js';
import { gaussian, gammaln, regGammaP, betai, numericValues } from './helpers.js';
import { fact, combin } from './combinatorics.js';

/**
 * Shared, lazily built Acklam rational-approximation coefficient tables for
 * NORMINV (also used by NORMSINV / NORMINVS, which delegate here).
 *
 * NORMINV is evaluated once per rendered cell in a sheet full of inverse
 * normal formulas, and the old body rebuilt these four arrays (a fresh array
 * literal each, 21 numbers in total) on every call. The coefficients are pure
 * constants keyed on nothing (no cell/user state), so they are parsed once,
 * frozen, and reused. `p`, `m` and `sd` are still read from the arguments on
 * every call, so no output can go stale.
 */
let _normInvCoeffs = null;
export const normInvCoeffStats = { builds: 0 };

export function getNormInvCoeffs() {
    if (_normInvCoeffs === null) {
        _normInvCoeffs = Object.freeze({
            a: Object.freeze([-39.6968302866538, 220.946098424521, -275.928510446969,
                138.357751867269, -30.6647980661472, 2.50662827745924]),
            b: Object.freeze([-54.4760987982241, 161.585836858041, -155.698979859887,
                66.8013118877197, -13.2806815528857]),
            c: Object.freeze([-0.00778489400243029, -0.322396458041136, -2.40075827716184,
                -2.54973253934373, 4.37466414146497, 2.93816398269878]),
            d: Object.freeze([0.00778469570904146, 0.32246712907004, 2.445134137143,
                3.75440866190742]),
        });
        normInvCoeffStats.builds += 1;
    }
    return _normInvCoeffs;
}

/** Diagnostics/maintenance seam: drop the cached tables and reset the counter. */
export function clearNormInvCoeffs() {
    _normInvCoeffs = null;
    normInvCoeffStats.builds = 0;
}

const DistributionFunctions = {
    NORMDIST: (args) => {
        if (args.length !== 4) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        const m = toNumber(args[1]);
        const sd = toNumber(args[2]);
        const cumulative = !!args[3];
        if (sd <= 0) throw new Error(ErrorCodes.NUM);
        if (cumulative) return gaussian((x - m) / sd);
        return Math.exp(-0.5 * ((x - m) / sd) ** 2) / (sd * Math.sqrt(2 * Math.PI));
    },

    NORMSDIST: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return gaussian(toNumber(args[0]));
    },

    NORMINV: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const p = toNumber(args[0]);
        const m = toNumber(args[1]);
        const sd = toNumber(args[2]);
        if (p <= 0 || p >= 1 || sd <= 0) throw new Error(ErrorCodes.NUM);
        // Acklam's rational approximation of inverse normal CDF. The four
        // coefficient tables are shared/immutable; only p/m/sd vary per call.
        const { a, b, c, d } = getNormInvCoeffs();
        const plow = 0.02425, phigh = 1 - plow;
        let q, r;
        if (p < plow) {
            q = Math.sqrt(-2 * Math.log(p));
            r = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
                ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
        } else if (p <= phigh) {
            q = p - 0.5;
            r = q * q;
            r = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
                (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
        } else {
            q = Math.sqrt(-2 * Math.log(1 - p));
            r = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
                ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
        }
        return m + sd * r;
    },

    NORMSINV: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return DistributionFunctions.NORMINV([toNumber(args[0]), 0, 1]);
    },

    NORMINVS: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return DistributionFunctions.NORMINV([toNumber(args[0]), 0, 1]);
    },

    BINOMDIST: (args) => {
        if (args.length !== 4) throw new Error(ErrorCodes.VALUE);
        const s = Math.floor(toNumber(args[0]));
        const trials = Math.floor(toNumber(args[1]));
        const p = toNumber(args[2]);
        const cumulative = !!args[3];
        if (s < 0 || trials < 0 || p < 0 || p > 1) throw new Error(ErrorCodes.NUM);
        // Excel reports #NUM! when the successes exceed the trials; answering
        // 0 made a nonsense argument look like a real result.
        if (s > trials) throw new Error(ErrorCodes.NUM);
        if (cumulative) {
            // One term per success. A count large enough to make that unbounded
            // work is #NUM! rather than a hang: a formula is untrusted input.
            if (s > MAX_LOOP_ITERATIONS) throw new Error(ErrorCodes.NUM);
            let sum = 0;
            // combin(trials, i) rebuilds its running product from scratch on
            // every call, which makes the sum quadratic. Walk the same product
            // once here, rounding each step exactly as combin does, so every
            // term stays identical while each iteration is O(1).
            let coefficient = 1;
            for (let i = 0; i <= s; i++) {
                if (i > 0) coefficient = coefficient * (trials - (i - 1)) / i;
                sum += Math.round(coefficient) * Math.pow(p, i) * Math.pow(1 - p, trials - i);
            }
            return sum;
        }
        return combin(trials, s) * Math.pow(p, s) * Math.pow(1 - p, trials - s);
    },

    POISSON: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const x = Math.floor(toNumber(args[0]));
        const lambda = toNumber(args[1]);
        const cumulative = !!args[2];
        if (x < 0 || lambda <= 0) throw new Error(ErrorCodes.NUM);
        if (cumulative) {
            if (x > MAX_LOOP_ITERATIONS) throw new Error(ErrorCodes.NUM);
            let sum = 0;
            // fact(i) rebuilds the product up to i on every term, which makes
            // the sum quadratic. Carry the same product across the loop instead
            // -- fact(i) is exactly that running product -- so every term stays
            // identical while each iteration is O(1).
            let factorial = 1;
            for (let i = 0; i <= x; i++) {
                if (i >= 2 && Number.isFinite(factorial)) factorial *= i;
                sum += Math.exp(-lambda) * Math.pow(lambda, i) / factorial;
            }
            return sum;
        }
        return Math.exp(-lambda) * Math.pow(lambda, x) / fact(x);
    },

    EXPONDIST: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        const lambda = toNumber(args[1]);
        const cumulative = !!args[2];
        if (x < 0 || lambda <= 0) throw new Error(ErrorCodes.NUM);
        if (cumulative) return 1 - Math.exp(-lambda * x);
        return lambda * Math.exp(-lambda * x);
    },

    WEIBULL: (args) => {
        if (args.length !== 4) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        const alpha = toNumber(args[1]);
        const beta = toNumber(args[2]);
        const cumulative = !!args[3];
        if (x < 0 || alpha <= 0 || beta <= 0) throw new Error(ErrorCodes.NUM);
        if (cumulative) return 1 - Math.exp(-Math.pow(x / beta, alpha));
        return alpha / beta * Math.pow(x / beta, alpha - 1) * Math.exp(-Math.pow(x / beta, alpha));
    },

    GAMMALN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        if (x <= 0) throw new Error(ErrorCodes.NUM);
        return gammaln(x);
    },

    GAMMADIST: (args) => {
        if (args.length !== 4) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        const alpha = toNumber(args[1]);
        const beta = toNumber(args[2]);
        const cumulative = !!args[3];
        if (x < 0 || alpha <= 0 || beta <= 0) throw new Error(ErrorCodes.NUM);
        const t = x / beta;
        const gln = gammaln(alpha);
        const cdf = regGammaP(alpha, t);
        const pdf = x === 0
            ? (alpha === 1 ? 1 / beta : 0)
            : Math.exp(-t + (alpha - 1) * Math.log(t) - gln) / beta;
        return cumulative ? cdf : pdf;
    },

    /**
     * GAMMAINV(probability, alpha, beta)
     * Inverse of the gamma CDF. Solved by bisection on GAMMADIST's
     * cumulative probability (monotonic in x), with a geometric
     * expansion of the upper bound to bracket the root.
     */
    GAMMAINV: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const p = toNumber(args[0]);
        const alpha = toNumber(args[1]);
        const beta = toNumber(args[2]);
        if (p <= 0 || p >= 1 || alpha <= 0 || beta <= 0) throw new Error(ErrorCodes.NUM);
        const cdf = (x) => regGammaP(alpha, x / beta);
        let lo = 0, hi = beta * Math.max(1, alpha);
        // Expand hi until the CDF at hi exceeds p.
        let guard = 0;
        while (cdf(hi) < p && guard < 60) {
            hi *= 2;
            guard++;
        }
        if (guard >= 60) throw new Error(ErrorCodes.NUM);
        for (let i = 0; i < 100; i++) {
            const mid = (lo + hi) / 2;
            if (cdf(mid) < p) lo = mid; else hi = mid;
            if (hi - lo < 1e-10 * Math.max(1, Math.abs(mid))) break;
        }
        return (lo + hi) / 2;
    },

    /**
     * BETADIST(x, alpha, beta, [A], [B])
     * Cumulative beta distribution; A and B default to 0 and 1 and
     * shift/scale the x input.
     */
    BETADIST: (args) => {
        if (args.length < 3 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        const x = toNumber(args[0]);
        const alpha = toNumber(args[1]);
        const beta = toNumber(args[2]);
        const A = args.length >= 4 ? toNumber(args[3]) : 0;
        const B = args.length >= 5 ? toNumber(args[4]) : 1;
        if (alpha <= 0 || beta <= 0 || B <= A) throw new Error(ErrorCodes.NUM);
        const t = (x - A) / (B - A);
        if (t <= 0) return 0;
        if (t >= 1) return 1;
        return betai(t, alpha, beta);
    },

    /**
     * BETAINV(probability, alpha, beta, [A], [B])
     * Inverse of the beta CDF via bisection on BETADIST.
     */
    BETAINV: (args) => {
        if (args.length < 3 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        const p = toNumber(args[0]);
        const alpha = toNumber(args[1]);
        const beta = toNumber(args[2]);
        const A = args.length >= 4 ? toNumber(args[3]) : 0;
        const B = args.length >= 5 ? toNumber(args[4]) : 1;
        if (p <= 0 || p >= 1 || alpha <= 0 || beta <= 0 || B <= A) throw new Error(ErrorCodes.NUM);
        let lo = 0, hi = 1;
        for (let i = 0; i < 100; i++) {
            const mid = (lo + hi) / 2;
            const cdf = betai(mid, alpha, beta);
            // An incomplete beta that left the reals cannot be inverted: the
            // parameters are past what the double arithmetic can resolve, so
            // answer #NUM! rather than converging on whatever the overflow
            // left behind (the server engine makes the same check).
            if (!Number.isFinite(cdf)) throw new Error(ErrorCodes.NUM);
            if (cdf < p) lo = mid; else hi = mid;
            if (hi - lo < 1e-12) break;
        }
        const t = (lo + hi) / 2;
        return A + (B - A) * t;
    },

    NEGBINOMDIST: (args) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const f = Math.floor(toNumber(args[0]));
        const s = Math.floor(toNumber(args[1]));
        const p = toNumber(args[2]);
        if (f < 0 || s < 1 || p < 0 || p > 1) throw new Error(ErrorCodes.NUM);
        return combin(f + s - 1, s - 1) * Math.pow(p, s) * Math.pow(1 - p, f);
    },

    FREQUENCY: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const data = numericValues([args[0]], ctx);
        const bins = numericValues([args[1]], ctx);
        const result = new Array(bins.length + 1).fill(0);
        for (const v of data) {
            let placed = false;
            for (let i = 0; i < bins.length; i++) {
                if (v <= bins[i]) {
                    result[i]++;
                    placed = true;
                    break;
                }
            }
            if (!placed) result[result.length - 1]++;
        }
        return result;
    },
};

// Excel reports #NUM! where the arithmetic overflows a double or leaves the
// real line. Checking the result once here rather than at every return keeps
// a NaN or an Infinity from reaching the cell as something that is not a
// number. A distribution returning an array (FREQUENCY) is left alone.
const CHECKED_FUNCTIONS = {};
for (const [name, implementation] of Object.entries(DistributionFunctions)) {
    CHECKED_FUNCTIONS[name] = (args, ctx) => {
        const value = implementation(args, ctx);
        if (typeof value === 'number' && !Number.isFinite(value)) {
            throw new Error(ErrorCodes.NUM);
        }
        return value;
    };
}
export { CHECKED_FUNCTIONS as DistributionFunctions };
