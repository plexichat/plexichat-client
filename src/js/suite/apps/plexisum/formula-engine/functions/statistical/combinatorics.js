/**
 * Combinatorics - FACT, COMBIN, PERMUT and related counting functions.
 */

import { toNumber, ErrorCodes } from '../../evaluator.js';

export function fact(n) {
    let result = 1;
    for (let i = 2; i <= n; i++) {
        result *= i;
        // Stop as soon as the product leaves the doubles. Every later factor
        // only holds it at Infinity, so carrying on would spin the loop once
        // per unit of a huge argument for an answer that is #NUM! either way.
        if (!Number.isFinite(result)) return result;
    }
    return result;
}

export function combin(n, k) {
    let result = 1;
    for (let i = 0; i < k; i++) {
        result = result * (n - i) / (i + 1);
        if (!Number.isFinite(result)) return result;
    }
    return Math.round(result);
}

const CombinatoricsFunctions = {
    COMBIN: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const n = Math.floor(toNumber(args[0]));
        const k = Math.floor(toNumber(args[1]));
        if (n < 0 || k < 0 || k > n) throw new Error(ErrorCodes.NUM);
        return combin(n, k);
    },

    COMBINA: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const n = Math.floor(toNumber(args[0]));
        const k = Math.floor(toNumber(args[1]));
        if (n < 0 || k < 0) throw new Error(ErrorCodes.NUM);
        return combin(n + k - 1, k);
    },

    PERMUT: (args) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        const n = Math.floor(toNumber(args[0]));
        const k = Math.floor(toNumber(args[1]));
        if (n < 0 || k < 0 || k > n) throw new Error(ErrorCodes.NUM);
        let result = 1;
        for (let i = 0; i < k; i++) {
            result *= (n - i);
            if (!Number.isFinite(result)) return result;
        }
        return result;
    },

    FACT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const n = Math.floor(toNumber(args[0]));
        if (n < 0) throw new Error(ErrorCodes.NUM);
        return fact(n);
    },

    FACTDOUBLE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const n = Math.floor(toNumber(args[0]));
        if (n < 0) throw new Error(ErrorCodes.NUM);
        let result = 1;
        for (let i = n; i > 1; i -= 2) {
            result *= i;
            if (!Number.isFinite(result)) return result;
        }
        return result;
    },

    MULTINOMIAL: (args) => {
        const values = args.map(v => Math.floor(toNumber(v)));
        if (values.some(v => v < 0)) throw new Error(ErrorCodes.NUM);
        const total = values.reduce((a, b) => a + b, 0);
        let result = fact(total);
        for (const v of values) result /= fact(v);
        return Math.round(result);
    },
};

// Excel reports #NUM! where the arithmetic overflows a double -- a factorial
// past 170, a binomial coefficient or a permutation past what a double can
// hold. Checking the result once here rather than at every return keeps an
// Infinity from reaching the cell as something that is not a number.
const CHECKED_FUNCTIONS = {};
for (const [name, implementation] of Object.entries(CombinatoricsFunctions)) {
    CHECKED_FUNCTIONS[name] = (args) => {
        const value = implementation(args);
        if (typeof value === 'number' && !Number.isFinite(value)) {
            throw new Error(ErrorCodes.NUM);
        }
        return value;
    };
}
export { CHECKED_FUNCTIONS as CombinatoricsFunctions };
