/**
 * Math Functions
 * 
 * ABS, SQRT, INT, MOD, POWER, ROUND, ROUNDUP, ROUNDDOWN, CEILING, FLOOR
 * GCD, LCM, RAND, RANDBETWEEN, SIGN, SUMSQ, SUMX2MY2, SUMX2PY2, SUMXY2
 */

import { toNumber, isError, ErrorCodes } from '../evaluator.js';

/**
 * Round a value that has already been scaled by its power of ten.
 *
 * Excel rounds halves away from zero, and ROUNDUP/ROUNDDOWN move away from or
 * toward zero regardless of sign. JavaScript's Math.round/ceil/floor instead
 * break ties toward +Infinity and always round toward +Infinity, so negatives
 * came out a step late (`ROUND(-2.5) -> -2`, `ROUNDDOWN(-2.5) -> -3`).
 *
 * A relative epsilon absorbs binary-float noise (2.675 * 100 lands just under
 * 267.5) without disturbing genuinely sub-half values; it is capped so it can
 * never shift a large magnitude by more than a rounding step.
 */
function roundScaled(scaled, mode) {
    const magnitude = Math.abs(scaled);
    const epsilon = Math.min(magnitude * 1e-12, 1e-9);
    let rounded;
    if (mode === 'half') {
        rounded = Math.floor(magnitude + 0.5 + epsilon);
    } else if (mode === 'up') {
        rounded = Math.ceil(magnitude - epsilon);
    } else {
        rounded = Math.floor(magnitude + epsilon);
    }
    return Math.sign(scaled) * rounded;
}

/**
 * Excel's POWER, which refuses what JavaScript answers with a non-finite
 * number.
 *
 * A negative base with a fractional exponent and any overflow are ``#NUM!``,
 * and zero raised to a negative power is the division by zero in
 * ``1 / 0 ** n``, so it is ``#DIV/0!``. ``Math.pow`` returned ``NaN`` or
 * ``Infinity`` for all three and the raw value leaked straight into the cell.
 * The ``^`` operator in evaluator.js applies the same rules.
 */
function excelPower(base, exponent) {
    const value = Math.pow(base, exponent);
    if (Number.isFinite(value)) return value;
    if (base === 0 && exponent < 0) throw new Error(ErrorCodes.DIV_ZERO);
    throw new Error(ErrorCodes.NUM);
}

/**
 * Shared implementation of Excel's legacy CEILING and FLOOR.
 *
 * Both return a multiple of ``significance``; ``mode`` names the function.
 * Excel's sign rules are not a plain ceil/floor of the quotient:
 *
 * - a positive number with a negative significance is ``#NUM!`` (the old code
 *   happily returned a value, e.g. ``FLOOR(2.5, -2)`` gave ``4``);
 * - when the signs match the magnitude rounds away from zero;
 * - when the number is negative and the significance positive CEILING moves
 *   toward zero (``CEILING(-1.5, 1)`` is ``-1``) while FLOOR moves away from
 *   it (``FLOOR(-2.5, 1)`` is ``-3``).
 *
 * The result is snapped back to the 15 significant digits a spreadsheet keeps
 * so the multiply cannot leak binary noise (``FLOOR(1.58, 0.1)`` was
 * ``1.5000000000000002``).
 */
function ceilingOrFloor(args, mode) {
    if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
    const num = toNumber(args[0]);
    const significance = toNumber(args[1]);
    if (significance === 0) throw new Error(ErrorCodes.DIV_ZERO);
    if (num > 0 && significance < 0) throw new Error(ErrorCodes.NUM);
    if (num === 0) return 0;
    const sameSign = (num < 0) === (significance < 0);
    const awayFromZero = sameSign ? mode === 'up' : mode === 'down';
    const magnitude = roundScaled(
        Math.abs(num) / Math.abs(significance),
        awayFromZero ? 'up' : 'down',
    ) * Math.abs(significance);
    const result = num < 0 ? -magnitude : magnitude;
    return Number(result.toPrecision(15));
}

/**
 * Resolve ROUND's num_digits argument.
 *
 * Excel truncates a fractional digit count and caps precision at 15 digits;
 * without the cap `ROUND(1, 1e11)` computes ``10 ** 1e11`` as Infinity and
 * returns NaN instead of 1.
 */
function roundDigits(args) {
    return Math.max(-15, Math.min(15, Math.trunc(toNumber(args[1]))));
}

// The largest value Excel still treats as an exact integer. GCD and LCM reject
// anything above it, and LCM rejects a result above it, rather than returning a
// number the double-precision arithmetic can no longer represent exactly.
const MAX_EXACT_INTEGER = 2 ** 53;

/**
 * Read GCD/LCM arguments the way Excel does.
 *
 * Excel truncates a non-integer argument toward zero, ignores the shape of the
 * argument (a range contributes each of its cells), and rejects the whole call
 * with #NUM! when any argument is negative or above 2^53 -- a non-numeric
 * argument is #VALUE!, which toNumber already raises. The old code fed the
 * arguments straight into the Euclidean loop, so GCD(-4, 6) answered 2 and
 * GCD(1.5, 3) answered 1.5 where Excel says #NUM! and 1.
 *
 * @param {Array} args - The evaluated function arguments.
 * @returns {Array<number>} One truncated, non-negative integer per value.
 * @throws {Error} ``#VALUE!`` with no arguments, ``#NUM!`` on a bad value.
 */
function integerArguments(args) {
    if (args.length === 0) throw new Error(ErrorCodes.VALUE);
    const raw = [];
    const collect = (value) => {
        if (Array.isArray(value)) value.forEach(collect);
        else raw.push(value);
    };
    args.forEach(collect);
    // An error cell anywhere in a range propagates before any coercion, as the
    // server engine's propagation loop scans the flattened argument first:
    // GCD(A1:A5) with a text cell *and* an error cell is the error, not the
    // #VALUE! the text alone would earn. Without this scan toNumber() read the
    // error text as ordinary text and answered #VALUE!.
    for (const value of raw) {
        if (isError(value)) throw new Error(value);
    }
    // Coerce and validate one argument at a time, left to right, the way the
    // server's per-argument loop does: an earlier argument's #NUM! is answered
    // before a later argument is even read, so GCD(-1, "x") is #NUM! and not
    // the #VALUE! the text alone would earn. Mapping every argument first gave
    // the later #VALUE! precedence over the earlier #NUM!.
    const values = [];
    for (const value of raw) {
        const number = Math.trunc(toNumber(value));
        if (number < 0 || number > MAX_EXACT_INTEGER) {
            throw new Error(ErrorCodes.NUM);
        }
        values.push(number);
    }
    return values;
}

export const MathFunctions = {
    /**
     * ABS(number)
     */
    ABS: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.abs(toNumber(args[0]));
    },
    
    /**
     * SQRT(number)
     */
    SQRT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        if (num < 0) throw new Error(ErrorCodes.NUM);
        return Math.sqrt(num);
    },
    
    /**
     * INT(number)
     */
    INT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.floor(toNumber(args[0]));
    },
    
    /**
     * MOD(number, divisor)
     */
    MOD: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        const divisor = toNumber(args[1]);
        if (divisor === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return num - divisor * Math.floor(num / divisor);
    },
    
    /**
     * POWER(number, power)
     */
    POWER: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        return excelPower(toNumber(args[0]), toNumber(args[1]));
    },
    
    /**
     * ROUND(number, num_digits)
     *
     * Both arguments are required, as in Excel and the server engine: an
     * omitted num_digits used to default to 0 and round anyway.
     */
    ROUND: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const factor = Math.pow(10, roundDigits(args));
        return roundScaled(toNumber(args[0]) * factor, 'half') / factor;
    },
    
    /**
     * ROUNDUP(number, num_digits)
     */
    ROUNDUP: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const factor = Math.pow(10, roundDigits(args));
        return roundScaled(toNumber(args[0]) * factor, 'up') / factor;
    },
    
    /**
     * ROUNDDOWN(number, num_digits)
     */
    ROUNDDOWN: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const factor = Math.pow(10, roundDigits(args));
        return roundScaled(toNumber(args[0]) * factor, 'down') / factor;
    },
    
    /**
     * CEILING(number, significance)
     */
    CEILING: (args) => ceilingOrFloor(args, 'up'),
    
    /**
     * FLOOR(number, significance)
     */
    FLOOR: (args) => ceilingOrFloor(args, 'down'),
    
    /**
     * GCD(number1, [number2], ...)
     */
    GCD: (args) => {
        const values = integerArguments(args);
        const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
        return values.reduce((a, b) => gcd(a, b));
    },
    
    /**
     * LCM(number1, [number2], ...)
     */
    LCM: (args) => {
        const values = integerArguments(args);
        const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
        // Divide before multiplying so the exact integer quotient keeps the
        // product inside the range a double represents exactly for as long as
        // possible. A zero anywhere makes the whole least common multiple 0.
        const lcm = (a, b) => (a === 0 || b === 0 ? 0 : (a / gcd(a, b)) * b);
        const result = values.reduce((a, b) => lcm(a, b));
        if (result > MAX_EXACT_INTEGER) throw new Error(ErrorCodes.NUM);
        return result;
    },
    
    /**
     * RAND()
     */
    RAND: () => {
        return Math.random();
    },
    
    /**
     * RANDBETWEEN(bottom, top)
     */
    RANDBETWEEN: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const bottom = toNumber(args[0]);
        const top = toNumber(args[1]);
        return Math.floor(Math.random() * (top - bottom + 1)) + bottom;
    },
    
    /**
     * SIGN(number)
     */
    SIGN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        if (num > 0) return 1;
        if (num < 0) return -1;
        return 0;
    },
    
    /**
     * SUMSQ(number1, [number2], ...)
     */
    SUMSQ: (args) => {
        if (args.length === 0) throw new Error(ErrorCodes.VALUE);
        // Ranges arrive as row-major 2D arrays; flatten before squaring. An
        // error cell anywhere propagates before any coercion (see GCD).
        const raw = [];
        for (const arg of args) {
            if (Array.isArray(arg)) raw.push(...arg.flat());
            else raw.push(arg);
        }
        for (const value of raw) {
            if (isError(value)) throw new Error(value);
        }
        let sum = 0;
        for (const value of raw) {
            const num = toNumber(value);
            sum += num * num;
        }
        // A sum of squares that leaves the doubles is #NUM!, not an infinity
        // on the sheet; the server engine answers the same.
        if (!Number.isFinite(sum)) throw new Error(ErrorCodes.NUM);
        return sum;
    },
    
    /**
     * SUMX2MY2(array_x, array_y)
     */
    SUMX2MY2: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const x = Array.isArray(args[0]) ? args[0].flat() : [args[0]];
        const y = Array.isArray(args[1]) ? args[1].flat() : [args[1]];
        
        if (x.length !== y.length) throw new Error(ErrorCodes.VALUE);
        
        let sum = 0;
        for (let i = 0; i < x.length; i++) {
            const xi = toNumber(x[i]);
            const yi = toNumber(y[i]);
            sum += xi * xi - yi * yi;
        }
        // A sum of squares past the doubles is #NUM!, not an infinity or the
        // NaN an ``inf - inf`` leaves; the server engine answers the same.
        if (!Number.isFinite(sum)) throw new Error(ErrorCodes.NUM);
        return sum;
    },
    
    /**
     * SUMX2PY2(array_x, array_y)
     */
    SUMX2PY2: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const x = Array.isArray(args[0]) ? args[0].flat() : [args[0]];
        const y = Array.isArray(args[1]) ? args[1].flat() : [args[1]];
        
        if (x.length !== y.length) throw new Error(ErrorCodes.VALUE);
        
        let sum = 0;
        for (let i = 0; i < x.length; i++) {
            const xi = toNumber(x[i]);
            const yi = toNumber(y[i]);
            sum += xi * xi + yi * yi;
        }
        if (!Number.isFinite(sum)) throw new Error(ErrorCodes.NUM);
        return sum;
    },
    
    /**
     * SUMXY(array_x, array_y)
     */
    SUMXY: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const x = Array.isArray(args[0]) ? args[0].flat() : [args[0]];
        const y = Array.isArray(args[1]) ? args[1].flat() : [args[1]];
        
        if (x.length !== y.length) throw new Error(ErrorCodes.VALUE);
        
        let sum = 0;
        for (let i = 0; i < x.length; i++) {
            sum += toNumber(x[i]) * toNumber(y[i]);
        }
        if (!Number.isFinite(sum)) throw new Error(ErrorCodes.NUM);
        return sum;
    },
    
    /**
     * SUMX2MY2 and friends above are the tail of the MATH module. AVERAGEIF
     * and SUMPRODUCT intentionally live in the AGGREGATE module (they are
     * range-oriented), so they are NOT redefined here to avoid shadowing the
     * real implementations at registration time.
     */
};
