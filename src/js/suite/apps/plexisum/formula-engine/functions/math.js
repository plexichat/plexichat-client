/**
 * Math Functions
 * 
 * ABS, SQRT, INT, MOD, POWER, ROUND, ROUNDUP, ROUNDDOWN, CEILING, FLOOR
 * GCD, LCM, RAND, RANDBETWEEN, SIGN, SUMSQ, SUMX2MY2, SUMX2PY2, SUMXY2
 */

import { toNumber, ErrorCodes } from '../evaluator.js';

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
        return Math.pow(toNumber(args[0]), toNumber(args[1]));
    },
    
    /**
     * ROUND(number, [num_digits])
     */
    ROUND: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        const digits = args.length === 2 ? toNumber(args[1]) : 0;
        const factor = Math.pow(10, digits);
        return Math.round(num * factor) / factor;
    },
    
    /**
     * ROUNDUP(number, [num_digits])
     */
    ROUNDUP: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        const digits = args.length === 2 ? toNumber(args[1]) : 0;
        const factor = Math.pow(10, digits);
        return Math.ceil(num * factor) / factor;
    },
    
    /**
     * ROUNDDOWN(number, [num_digits])
     */
    ROUNDDOWN: (args) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        const digits = args.length === 2 ? toNumber(args[1]) : 0;
        const factor = Math.pow(10, digits);
        return Math.floor(num * factor) / factor;
    },
    
    /**
     * CEILING(number, significance)
     */
    CEILING: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        const significance = toNumber(args[1]);
        if (significance === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return Math.ceil(num / significance) * significance;
    },
    
    /**
     * FLOOR(number, significance)
     */
    FLOOR: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        const significance = toNumber(args[1]);
        if (significance === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return Math.floor(num / significance) * significance;
    },
    
    /**
     * GCD(number1, [number2], ...)
     */
    GCD: (args) => {
        if (args.length === 0) throw new Error(ErrorCodes.VALUE);
        
        const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
        
        let result = toNumber(args[0]);
        for (let i = 1; i < args.length; i++) {
            result = gcd(result, toNumber(args[i]));
        }
        return result;
    },
    
    /**
     * LCM(number1, [number2], ...)
     */
    LCM: (args) => {
        if (args.length === 0) throw new Error(ErrorCodes.VALUE);
        
        const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
        const lcm = (a, b) => (a * b) / gcd(a, b);
        
        let result = toNumber(args[0]);
        for (let i = 1; i < args.length; i++) {
            result = lcm(result, toNumber(args[i]));
        }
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
        let sum = 0;
        for (const arg of args) {
            // Ranges arrive as row-major 2D arrays; flatten before squaring.
            const values = Array.isArray(arg) ? arg.flat() : [arg];
            for (const v of values) {
                const num = toNumber(v);
                sum += num * num;
            }
        }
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
        return sum;
    },
    
    /**
     * SUMX2MY2 and friends above are the tail of the MATH module. AVERAGEIF
     * and SUMPRODUCT intentionally live in the AGGREGATE module (they are
     * range-oriented), so they are NOT redefined here to avoid shadowing the
     * real implementations at registration time.
     */
};
