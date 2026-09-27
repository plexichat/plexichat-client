/**
 * Logical Functions
 *
 * IF, AND, OR, NOT, IFERROR, IFNA, TRUE, FALSE, IFS, SWITCH.
 *
 * Short-circuiting functions (IF, IFERROR, IFNA, IFS, SWITCH, CHOOSE)
 * receive their arguments lazily: the evaluator passes raw AST nodes in
 * ctx.rawArgs and an evalArg(node) helper, so branches that should not be
 * evaluated (e.g. 1/0 under a false condition) never run. AND and OR are
 * lazy for the same plumbing but evaluate every argument: Excel does not
 * short-circuit them, so an error anywhere propagates (AND(FALSE, 1/0) is
 * #DIV/0! rather than FALSE) and the first error in argument order wins.
 */

import { toNumber, truthy, isError, scalarize, textEquals, ErrorCodes } from '../evaluator.js';

/**
 * Flatten range arguments into the cell values AND/OR read.
 *
 * Excel's AND/OR accept a range and logically combine every cell, so
 * AND(A1:A3) is TRUE over 1, 2, 3. A range reaches the function as a
 * row-major matrix, which used to be truthy as an object -- AND(A1:A5)
 * answered TRUE even when A5 held an error. Flattening reads the cells the
 * way the server engine now does.
 *
 * @param {*} value - An evaluated argument (a scalar or a nested array).
 * @param {Array} out - Collects the scalar values.
 */
function collectLogical(value, out) {
    if (Array.isArray(value)) {
        for (const entry of value) collectLogical(entry, out);
        return;
    }
    out.push(value);
}

/**
 * Whether SWITCH's expression matches one of its cases.
 *
 * Excel's SWITCH compares the way `=` does, so two text values match
 * case-insensitively; a logical still never equals its number. The server
 * engine's `_same_value` holds the same rule.
 *
 * @param {*} expression - The value being matched.
 * @param {*} search - One of the listed cases.
 * @returns {boolean} True when the case matches.
 */
function matchesCase(expression, search) {
    if (typeof expression === 'string' || typeof search === 'string') {
        return typeof expression === 'string' && typeof search === 'string'
            && textEquals(expression, search);
    }
    return expression === search;
}

export const LogicalFunctions = {
    /**
     * IF(logical_test, value_if_true, [value_if_false])
     *
     * The third argument is optional: IF(test, value_if_true) is legal in
     * Excel and a false test yields FALSE. Requiring three arguments made
     * that form -- and any arithmetic on it -- #VALUE!.
     */
    IF: (args, ctx = {}) => {
        const count = ctx.lazy ? ctx.rawArgs.length : args.length;
        if (count < 2 || count > 3) throw new Error(ErrorCodes.VALUE);
        // The condition is a single value: a multi-cell range is not one, so
        // it answers #VALUE!/propagates an error cell (the server engine's
        // range rule) rather than reading the matrix as a truthy object.
        const condition = scalarize(ctx.lazy ? ctx.evalArg(ctx.rawArgs[0]) : args[0]);
        if (isError(condition)) return condition;
        if (truthy(condition)) {
            // The chosen branch is one value, so a range read where it belongs
            // follows the pooled rule too (see scalarize): a multi-cell range
            // is #VALUE! and an error cell in it propagates. Returning the raw
            // matrix answered an array where the server engine answers the
            // error, which a matrix-blind comparison had been hiding.
            return scalarize(ctx.lazy ? ctx.evalArg(ctx.rawArgs[1]) : args[1]);
        }
        if (count === 3) {
            return scalarize(ctx.lazy ? ctx.evalArg(ctx.rawArgs[2]) : args[2]);
        }
        return false;
    },

    /**
     * AND(logical1, [logical2], ...)
     */
    AND: (args, ctx = {}) => {
        if (ctx.lazy) {
            // The zero-argument guard used to sit below the lazy branch only,
            // so it never ran: AND is always evaluated lazily and AND()
            // answered TRUE where Excel (and the server engine) say #VALUE!.
            if (ctx.rawArgs.length === 0) throw new Error(ErrorCodes.VALUE);
            // No short-circuit: Excel evaluates every argument, so an error
            // anywhere propagates even when an earlier argument already
            // decides the result. A throwing argument counts as the error it
            // throws (the IFERROR pattern), and the first error in argument
            // order wins, as on the server engine. A range argument is read
            // cell by cell (see collectLogical).
            const values = [];
            for (const raw of ctx.rawArgs) {
                try {
                    collectLogical(ctx.evalArg(raw), values);
                } catch (error) {
                    if (isError(error.message)) values.push(error.message);
                    else throw error;
                }
            }
            for (const value of values) {
                if (isError(value)) return value;
            }
            return values.every((value) => truthy(value));
        }
        if (args.length === 0) throw new Error(ErrorCodes.VALUE);
        const values = [];
        collectLogical(args, values);
        for (const value of values) {
            if (isError(value)) return value;
        }
        return values.every((value) => truthy(value));
    },

    /**
     * OR(logical1, [logical2], ...)
     */
    OR: (args, ctx = {}) => {
        if (ctx.lazy) {
            // See AND: the eager zero-argument guard is unreachable because
            // the evaluator always takes the lazy path.
            if (ctx.rawArgs.length === 0) throw new Error(ErrorCodes.VALUE);
            // See AND: no short-circuit, so every argument is evaluated and
            // the first error in argument order wins. A range argument is
            // read cell by cell (see collectLogical).
            const values = [];
            for (const raw of ctx.rawArgs) {
                try {
                    collectLogical(ctx.evalArg(raw), values);
                } catch (error) {
                    if (isError(error.message)) values.push(error.message);
                    else throw error;
                }
            }
            for (const value of values) {
                if (isError(value)) return value;
            }
            return values.some((value) => truthy(value));
        }
        if (args.length === 0) throw new Error(ErrorCodes.VALUE);
        const values = [];
        collectLogical(args, values);
        for (const value of values) {
            if (isError(value)) return value;
        }
        return values.some((value) => truthy(value));
    },

    /**
     * NOT(logical)
     */
    NOT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        // A range in a scalar slot follows the server engine's rule: an error
        // cell propagates, a one-cell range is that cell, more than one cell
        // is #VALUE!.
        const value = scalarize(args[0]);
        if (isError(value)) return value;
        return !truthy(value);
    },

    /**
     * IFERROR(value, value_if_error)
     */
    IFERROR: (args, ctx = {}) => {
        const count = ctx.lazy ? ctx.rawArgs.length : args.length;
        if (count !== 2) throw new Error(ErrorCodes.VALUE);
        // Evaluate the first branch; any thrown error is caught and the
        // fallback is returned instead.
        if (ctx.lazy) {
            try {
                // A range value follows the server engine's rule, and the
                // error or #VALUE! it raises is the error IFERROR catches.
                const value = scalarize(ctx.evalArg(ctx.rawArgs[0]));
                if (!isError(value)) return value;
            } catch (error) {
                if (!isError(error.message)) throw error;
            }
            // The fallback is one value too, so it follows the same pooled
            // rule; evaluating it once (outside the catch) keeps the range
            // from being read twice.
            return scalarize(ctx.evalArg(ctx.rawArgs[1]));
        }
        if (isError(args[0])) return scalarize(args[1]);
        return scalarize(args[0]);
    },

    /**
     * IFNA(value, value_if_na)
     */
    IFNA: (args, ctx = {}) => {
        const count = ctx.lazy ? ctx.rawArgs.length : args.length;
        if (count !== 2) throw new Error(ErrorCodes.VALUE);
        if (ctx.lazy) {
            let value;
            try {
                // A range value follows the server engine's rule; only the
                // #N/A it may raise is substituted (a #VALUE! propagates).
                value = scalarize(ctx.evalArg(ctx.rawArgs[0]));
            } catch (error) {
                // NA() throws #N/A; treat a thrown NA like a returned one.
                if (error && error.message === ErrorCodes.NA) {
                    return scalarize(ctx.evalArg(ctx.rawArgs[1]));
                }
                throw error;
            }
            if (value === ErrorCodes.NA) return scalarize(ctx.evalArg(ctx.rawArgs[1]));
            return value;
        }
        if (args[0] === ErrorCodes.NA) return scalarize(args[1]);
        return scalarize(args[0]);
    },

    /**
     * TRUE()
     *
     * Zero-argument call form of the TRUE literal, matching Excel and the
     * server engine (which resolves a bare TRUE as a literal and TRUE() as
     * a call). A stray argument is #VALUE!.
     */
    TRUE: (args) => {
        if (args.length !== 0) throw new Error(ErrorCodes.VALUE);
        return true;
    },

    /**
     * FALSE()
     */
    FALSE: (args) => {
        if (args.length !== 0) throw new Error(ErrorCodes.VALUE);
        return false;
    },

    /**
     * IFS(condition1, value1, [condition2, value2], ...)
     */
    IFS: (args, ctx = {}) => {
        const count = ctx.lazy ? ctx.rawArgs.length : args.length;
        if (count < 2 || count % 2 !== 0) throw new Error(ErrorCodes.VALUE);
        if (ctx.lazy) {
            for (let i = 0; i < ctx.rawArgs.length; i += 2) {
                // A condition and its value are each one value, so both
                // follow the pooled rule (the server engine's IFS does).
                const condition = scalarize(ctx.evalArg(ctx.rawArgs[i]));
                if (isError(condition)) return condition;
                if (truthy(condition)) return scalarize(ctx.evalArg(ctx.rawArgs[i + 1]));
            }
        } else {
            for (let i = 0; i < args.length; i += 2) {
                const condition = scalarize(args[i]);
                if (isError(condition)) return condition;
                if (truthy(condition)) return scalarize(args[i + 1]);
            }
        }
        throw new Error(ErrorCodes.NA);
    },

    /**
     * SWITCH(expression, search1, result1, [search2, result2], ..., [default])
     */
    SWITCH: (args, ctx = {}) => {
        const count = ctx.lazy ? ctx.rawArgs.length : args.length;
        if (count < 3) throw new Error(ErrorCodes.VALUE);
        // Excel reports an error in the expression itself rather than letting
        // it compare unequal to every case and fall through to the default
        // branch, which answered "other" for a #DIV/0! expression.
        // The expression is one scalar, so a range read where it belongs
        // follows the pooled rule (an error cell propagates, a multi-cell
        // range is #VALUE!), as the server engine's SWITCH does.
        const expression = scalarize(ctx.lazy ? ctx.evalArg(ctx.rawArgs[0]) : args[0]);
        if (isError(expression)) return expression;
        if (ctx.lazy) {
            const pairs = ctx.rawArgs.slice(1);
            for (let i = 0; i < pairs.length - 1; i += 2) {
                // A search key and its result are each one value, so both
                // follow the pooled rule; an error in a search the scan reaches
                // propagates, as in the server engine.
                const search = scalarize(ctx.evalArg(pairs[i]));
                if (isError(search)) return search;
                if (matchesCase(expression, search)) {
                    return scalarize(ctx.evalArg(pairs[i + 1]));
                }
            }
            if (pairs.length % 2 === 1) {
                return scalarize(ctx.evalArg(pairs[pairs.length - 1]));
            }
        } else {
            const pairs = args.slice(1);
            for (let i = 0; i < pairs.length - 1; i += 2) {
                const search = scalarize(pairs[i]);
                if (isError(search)) return search;
                if (matchesCase(expression, search)) return scalarize(pairs[i + 1]);
            }
            if (pairs.length % 2 === 1) return scalarize(pairs[pairs.length - 1]);
        }
        throw new Error(ErrorCodes.NA);
    },

    /**
     * CHOOSE(index_num, value1, [value2], ...)
     * Returns the Nth value (1-based).
     */
    CHOOSE: (args, ctx = {}) => {
        const count = ctx.lazy ? ctx.rawArgs.length : args.length;
        if (count < 2) throw new Error(ErrorCodes.VALUE);
        const indexValue = ctx.lazy ? ctx.evalArg(ctx.rawArgs[0]) : args[0];
        // An error in the index propagates -- Excel answers the error, and
        // flooring the error text to NaN selected nothing and answered
        // #VALUE! instead.
        if (isError(indexValue)) return indexValue;
        const index = Math.floor(toNumber(indexValue));
        const values = ctx.lazy ? ctx.rawArgs.slice(1) : args.slice(1);
        if (index < 1 || index > values.length) throw new Error(ErrorCodes.VALUE);
        // The chosen value is one value, so a range read where it belongs
        // follows the pooled rule, as the server engine's CHOOSE does.
        return scalarize(ctx.lazy ? ctx.evalArg(values[index - 1]) : values[index - 1]);
    },

    /**
     * AND(array), AND(range)
     * Array version - returns true if all values in array are true
     */
    ANDARRAY: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const values = Array.isArray(args[0]) ? args[0] : [args[0]];
        for (const val of values) {
            if (isError(val)) return val;
            if (!truthy(val)) return false;
        }
        return true;
    },

    /**
     * OR(array), OR(range)
     * Array version - returns true if any value in array is true
     */
    ORARRAY: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const values = Array.isArray(args[0]) ? args[0] : [args[0]];
        for (const val of values) {
            if (isError(val)) return val;
            if (truthy(val)) return true;
        }
        return false;
    }
};
