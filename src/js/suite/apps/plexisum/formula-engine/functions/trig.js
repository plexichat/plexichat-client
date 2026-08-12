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
        return Math.atan2(toNumber(args[0]), toNumber(args[1]));
    },
    
    /**
     * SINH(number)
     */
    SINH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.sinh(toNumber(args[0]));
    },
    
    /**
     * COSH(number)
     */
    COSH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.cosh(toNumber(args[0]));
    },
    
    /**
     * TANH(number)
     */
    TANH: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return Math.tanh(toNumber(args[0]));
    }
};
