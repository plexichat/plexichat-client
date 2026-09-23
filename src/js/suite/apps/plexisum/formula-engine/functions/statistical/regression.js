/**
 * Regression & correlation - bivariate measures plus the full linear
 * least-squares machinery behind LINEST / LOGEST / TREND / GROWTH.
 *
 * LINEST-style functions accept a single variable column/row or a
 * multi-column matrix and solve the normal equations with Gaussian
 * elimination. Optionally they return Excel's extended 5-row statistics
 * block (coefficients, standard errors, R2/F, and sums of squares).
 */

import { toNumber, resolveArgument, ErrorCodes } from '../../evaluator.js';
import { flattenValues, mean } from './helpers.js';

/**
 * Coerce an evaluated argument into a matrix of numbers.
 * Ranges arrive as row-major 2D arrays; scalars and flat arrays are
 * wrapped into single-column matrices.
 */
function asMatrix(value) {
    if (!Array.isArray(value)) return [[toNumber(value)]];
    if (value.length === 0) return [];
    if (!Array.isArray(value[0])) return value.map(v => [toNumber(v)]);
    return value.map(row => row.map(v => toNumber(v)));
}

/**
 * Solve the normal equations (X^T X) b = X^T y for the coefficient
 * vector b via Gaussian elimination with partial pivoting. Returns
 * null when the system is singular (perfectly collinear predictors).
 */
function solveNormal(X, y) {
    const n = X.length;
    const k = X[0].length;
    // Build augmented matrix [X^T X | X^T y]
    const A = [];
    for (let i = 0; i < k; i++) {
        const row = new Array(k + 1).fill(0);
        for (let j = 0; j < k; j++) {
            let s = 0;
            for (let r = 0; r < n; r++) s += X[r][i] * X[r][j];
            row[j] = s;
        }
        let sy = 0;
        for (let r = 0; r < n; r++) sy += X[r][i] * y[r];
        row[k] = sy;
        A.push(row);
    }
    // Forward elimination with partial pivoting
    for (let col = 0; col < k; col++) {
        let pivot = col;
        for (let r = col + 1; r < k; r++) {
            if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
        }
        if (Math.abs(A[pivot][col]) < 1e-12) return null;
        [A[col], A[pivot]] = [A[pivot], A[col]];
        for (let r = col + 1; r < k; r++) {
            const f = A[r][col] / A[col][col];
            for (let c = col; c <= k; c++) A[r][c] -= f * A[col][c];
        }
    }
    // Back substitution
    const b = new Array(k).fill(0);
    for (let i = k - 1; i >= 0; i--) {
        let s = A[i][k];
        for (let j = i + 1; j < k; j++) s -= A[i][j] * b[j];
        b[i] = s / A[i][i];
    }
    return b;
}

/**
 * Shared engine for the LINEST family. Fits y = X*b (plus optional
 * intercept column of ones) and returns the fitted coefficients plus
 * diagnostics needed by the statistics block.
 */
function linestFit(yValues, xMatrix, useConst, wantStats) {
    const n = yValues.length;
    if (n === 0) throw new Error(ErrorCodes.NUM);
    const rows = xMatrix.length;
    if (rows !== 1 && rows !== n) throw new Error(ErrorCodes.NA);
    const xRows = rows === 1 && n > 1
        // Single-row input is treated as a single variable column
        ? xMatrix[0].map(v => [v])
        : xMatrix;
    if (xRows.length !== n) throw new Error(ErrorCodes.NA);
    // Design matrix with optional intercept column of ones
    const X = xRows.map(row => useConst ? [...row, 1] : [...row]);
    const k = X[0].length;
    if (n < k) throw new Error(ErrorCodes.NA);
    const b = solveNormal(X, yValues);
    if (!b) throw new Error(ErrorCodes.NUM);
    // Residuals, sums of squares, R2, F
    const yMean = mean(yValues);
    let ssResid = 0, ssTotal = 0, ssReg = 0;
    for (let i = 0; i < n; i++) {
        let fitted = 0;
        for (let j = 0; j < k; j++) fitted += X[i][j] * b[j];
        ssResid += (yValues[i] - fitted) ** 2;
        ssTotal += (yValues[i] - yMean) ** 2;
        ssReg += (fitted - yMean) ** 2;
    }
    const df = n - k;
    const mse = df > 0 ? ssResid / df : NaN;
    const r2 = ssTotal === 0 ? (ssResid === 0 ? 1 : 0) : 1 - ssResid / ssTotal;
    const fStat = df > 0 && mse > 0 ? (ssReg / Math.max(1, k - (useConst ? 1 : 0))) / mse : NaN;
    if (!wantStats) {
        // Excel returns the coefficient row (intercept last).
        return [b];
    }
    // Statistics block: coefficients / standard errors / R2+F / SS.
    const invXtX = invertMatrix(X);
    const se = invXtX
        ? invXtX.map((row, i) => Math.sqrt(Math.max(0, row[i] * mse)))
        : new Array(k).fill(NaN);
    const block = [
        b,
        se,
        [r2, Math.sqrt(mse)],
        [fStat, df],
        [ssReg, ssResid],
    ];
    return block;
}

/** Invert a square matrix by Gauss-Jordan elimination (null if singular). */
function invertMatrix(M) {
    const n = M.length;
    const A = M.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
    for (let col = 0; col < n; col++) {
        let pivot = col;
        for (let r = col + 1; r < n; r++) {
            if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
        }
        if (Math.abs(A[pivot][col]) < 1e-12) return null;
        [A[col], A[pivot]] = [A[pivot], A[col]];
        const div = A[col][col];
        for (let c = 0; c < 2 * n; c++) A[col][c] /= div;
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const f = A[r][col];
            for (let c = 0; c < 2 * n; c++) A[r][c] -= f * A[col][c];
        }
    }
    return A.map(row => row.slice(n));
}

/** Extract the "known_y" values as a flat number array. */
function yValuesOf(arg, ctx) {
    const flat = flattenValues([arg], ctx).map(v => (typeof v === 'boolean' ? (v ? 1 : 0) : toNumber(v)));
    return flat.filter(v => typeof v === 'number' && !isNaN(v));
}

/**
 * Normalize the new_x input into predictor rows. A single row of
 * values with more than one column is treated as one prediction per
 * column (each column a single variable), matching Excel's behavior
 * for TREND/GROWTH with a one-row new_x range.
 */
function predictRows(arg, knownX) {
    if (arg === undefined || arg === null) return knownX;
    const m = asMatrix(arg);
    if (m.length === 1 && m[0].length > 1) {
        return m[0].map(v => [v]);
    }
    return m;
}

/** Predict y values from fitted coefficients over predictor rows. */
function predictValues(rows, b, p, useConst) {
    return rows.map(row => {
        let pred = useConst ? b[b.length - 1] : 0;
        for (let j = 0; j < p; j++) pred += b[j] * (row[j] || 0);
        return pred;
    });
}

export const RegressionFunctions = {
    CORREL: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const x = flattenValues([args[0]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        const y = flattenValues([args[1]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        if (x.length !== y.length || x.length === 0) throw new Error(ErrorCodes.NA);
        const mx = mean(x), my = mean(y);
        let sxy = 0, sxx = 0, syy = 0;
        for (let i = 0; i < x.length; i++) {
            sxy += (x[i] - mx) * (y[i] - my);
            sxx += (x[i] - mx) * (x[i] - mx);
            syy += (y[i] - my) * (y[i] - my);
        }
        if (sxx === 0 || syy === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return sxy / Math.sqrt(sxx * syy);
    },

    RSQ: (args, ctx) => {
        const r = RegressionFunctions.CORREL(args, ctx);
        return r * r;
    },

    SLOPE: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const y = flattenValues([args[0]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        const x = flattenValues([args[1]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        if (x.length !== y.length || x.length === 0) throw new Error(ErrorCodes.NA);
        const mx = mean(x), my = mean(y);
        let sxy = 0, sxx = 0;
        for (let i = 0; i < x.length; i++) {
            sxy += (x[i] - mx) * (y[i] - my);
            sxx += (x[i] - mx) * (x[i] - mx);
        }
        if (sxx === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return sxy / sxx;
    },

    INTERCEPT: (args, ctx) => {
        const slope = RegressionFunctions.SLOPE(args, ctx);
        const y = flattenValues([args[0]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        const x = flattenValues([args[1]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        return mean(y) - slope * mean(x);
    },

    STEYX: (args, ctx) => {
        const slope = RegressionFunctions.SLOPE(args, ctx);
        const y = flattenValues([args[0]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        const x = flattenValues([args[1]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        const intercept = mean(y) - slope * mean(x);
        let sum = 0;
        for (let i = 0; i < x.length; i++) {
            const pred = slope * x[i] + intercept;
            sum += (y[i] - pred) * (y[i] - pred);
        }
        if (x.length < 3) throw new Error(ErrorCodes.DIV_ZERO);
        return Math.sqrt(sum / (x.length - 2));
    },

    FORECAST: (args, ctx) => {
        if (args.length !== 3) throw new Error(ErrorCodes.VALUE);
        const x0 = toNumber(resolveArgument(args[0], ctx));
        const slope = RegressionFunctions.SLOPE([args[1], args[2]], ctx);
        const y = flattenValues([args[1]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        const x = flattenValues([args[2]], ctx).map(v => toNumber(v)).filter(v => !isNaN(v));
        return slope * x0 + mean(y) - slope * mean(x);
    },

    /**
     * LINEST(known_ys, [known_xs], [const], [stats])
     * Fits y = m1*x1 + ... + mp*xp + b (or through the origin when
     * const is FALSE). Returns a 1-row array of coefficients, or the
     * full 5-row statistics block when stats is TRUE.
     */
    LINEST: (args, ctx) => {
        if (args.length < 1 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        const y = yValuesOf(args[0], ctx);
        const x = args.length >= 2 && args[1] !== undefined ? asMatrix(args[1]) : y.map((_, i) => [i + 1]);
        const useConst = args.length >= 3 ? !!args[2] : true;
        const wantStats = args.length === 4 && !!args[3];
        return linestFit(y, x, useConst, wantStats);
    },

    /**
     * LOGEST(known_ys, [known_xs], [const], [stats])
     * Fits y = b * m1^x1 * ... * mp^xp by regressing ln(y) on the
     * predictors and exponentiating the coefficients. Returns the
     * coefficient row (bases m, then b) or the statistics block.
     */
    LOGEST: (args, ctx) => {
        if (args.length < 1 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        const y = yValuesOf(args[0], ctx);
        if (y.some(v => v <= 0)) throw new Error(ErrorCodes.NUM);
        const lnY = y.map(v => Math.log(v));
        const x = args.length >= 2 && args[1] !== undefined ? asMatrix(args[1]) : y.map((_, i) => [i + 1]);
        const useConst = args.length >= 3 ? !!args[2] : true;
        const wantStats = args.length === 4 && !!args[3];
        const fit = linestFit(lnY, x, useConst, wantStats);
        if (fit.length === 1) {
            // Coefficients live in log space: exponentiate to bases.
            return [fit[0].map(v => Math.exp(v))];
        }
        // Statistics block: exponentiate the coefficient row only.
        const [b, se, diag, fBlock, ss] = fit;
        return [b.map(v => Math.exp(v)), se, diag, fBlock, ss];
    },

    /**
     * TREND(known_ys, [known_xs], [new_xs], [const])
     * Predicts y at new_xs using the linear least-squares fit. Returns
     * an array of predicted values aligned with new_xs rows.
     */
    TREND: (args, ctx) => {
        if (args.length < 1 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        const y = yValuesOf(args[0], ctx);
        const knownX = args.length >= 2 && args[1] !== undefined ? asMatrix(args[1]) : y.map((_, i) => [i + 1]);
        const useConst = args.length >= 4 ? !!args[3] : true;
        const fit = linestFit(y, knownX, useConst, false);
        const b = fit[0];
        const p = b.length - (useConst ? 1 : 0);
        const rows = predictRows(args[2], knownX);
        return predictValues(rows, b, p, useConst);
    },

    /**
     * GROWTH(known_ys, [known_xs], [new_xs], [const])
     * Predicts y at new_xs using the exponential least-squares fit
     * (y = b * m^x). Returns an array of predicted values.
     */
    GROWTH: (args, ctx) => {
        if (args.length < 1 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        const y = yValuesOf(args[0], ctx);
        if (y.some(v => v <= 0)) throw new Error(ErrorCodes.NUM);
        const lnY = y.map(v => Math.log(v));
        const knownX = args.length >= 2 && args[1] !== undefined ? asMatrix(args[1]) : y.map((_, i) => [i + 1]);
        const useConst = args.length >= 4 ? !!args[3] : true;
        const fit = linestFit(lnY, knownX, useConst, false);
        const b = fit[0];
        const p = b.length - (useConst ? 1 : 0);
        const rows = predictRows(args[2], knownX);
        return predictValues(rows, b, p, useConst).map(Math.exp);
    },
};
