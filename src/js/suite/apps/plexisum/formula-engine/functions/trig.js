/**
 * Trigonometric Functions
 * 
 * PI, RADIANS, DEGREES, SIN, COS, TAN, ASIN, ACOS, ATAN, ATAN2
 * SINH, COSH, TANH
 */

import { toNumber, ErrorCodes } from '../evaluator.js';

export const TrigFunctions = {
    /**
     * PI()
     */
    PI: () => Math.PI,
    
    /**
     * RADIANS(degrees)
     */
    RADIANS: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return toNumber(args[0]) * Math.PI / 180;
    },
    
    /**
     * DEGREES(radians)
     */
    DEGREES: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return toNumber(args[0]) * 180 / Math.PI;
    },
    
    /**
     * SIN(number)
     */
    SIN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.sin(toNumber(args[0]));
    },
    
    /**
     * COS(number)
     */
    COS: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.cos(toNumber(args[0]));
    },
    
    /**
     * TAN(number)
     */
    TAN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.tan(toNumber(args[0]));
    },
    
    /**
     * ASIN(number)
     */
    ASIN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        if (num < -1 || num > 1) throw new Error(ErrorCodes.NUM);
        return Math.asin(num);
    },
    
    /**
     * ACOS(number)
     */
    ACOS: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        if (num < -1 || num > 1) throw new Error(ErrorCodes.NUM);
        return Math.acos(num);
    },
    
    /**
     * ATAN(number)
     */
    ATAN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.atan(toNumber(args[0]));
    },
    
    /**
     * ATAN2(x_num, y_num)
     */
    ATAN2: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        // Excel's ATAN2(x_num, y_num) is mathematically atan2(y_num, x_num);
        // passing the arguments in order returned the reflected angle.
        // Evaluate the operands in their original order (arg 0 first) so the
        // error raised for a bad first argument matches the server engine.
        const x = toNumber(args[0]);
        const y = toNumber(args[1]);
        return Math.atan2(y, x);
    },
    
    /**
     * SINH(number)
     *
     * A hyperbolic sine or cosine past about 710 overflows a double. The raw
     * Infinity is not a spreadsheet value -- toNumber() refuses it on the way
     * in -- so Excel's #NUM! is the answer, not a cell that reads Infinity.
     */
    SINH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const result = Math.sinh(toNumber(args[0]));
        if (!Number.isFinite(result)) throw new Error(ErrorCodes.NUM);
        return result;
    },
    
    /**
     * COSH(number)
     */
    COSH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const result = Math.cosh(toNumber(args[0]));
        if (!Number.isFinite(result)) throw new Error(ErrorCodes.NUM);
        return result;
    },
    
    /**
     * TANH(number)
     */
    TANH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.tanh(toNumber(args[0]));
    }
};
