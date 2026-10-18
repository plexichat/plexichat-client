/**
 * Advanced Functions
 * 
 * Array formulas, pivots, and other advanced functionality
 */

import { toNumber, toText, isNumeric, isError, truthy, ErrorCodes, MAX_BLOCK_CELLS } from '../evaluator.js';

/**
 * Read WRAPROWS/WRAPCOLS's `wrap_count`.
 *
 * Excel returns #NUM! when the count is below 1 and truncates a fractional
 * count toward zero, so WRAPROWS(vector, 2.9) wraps by 2. The raw value used
 * to be the loop bound, so a count of zero or a negative -- WRAPROWS(A1:A4, 0)
 * or WRAPROWS(A1:A4, -1) -- spun the step loop forever, and a fraction left a
 * row whose length was not a whole number of cells. Both are #NUM! now, and a
 * whole number wraps a whole number of cells.
 *
 * @param {*} value - The evaluated `wrap_count` argument.
 * @returns {number} The count, truncated toward zero.
 * @throws {Error} ``#NUM!`` when the count is below 1.
 */
function wrapCount(value) {
    const count = Math.trunc(toNumber(value));
    if (count < 1) throw new Error(ErrorCodes.NUM);
    return count;
}

/**
 * Truncate a dynamic-array function's row/column counts and bound their
 * product.
 *
 * Excel truncates a fractional count toward zero. A product past
 * ``MAX_ARRAY_CELLS`` is #NUM!; a non-positive count is left as it is, so the
 * caller's loop simply yields no cells (the existing behaviour).
 *
 * @param {*} rows - The evaluated rows argument.
 * @param {*} columns - The evaluated columns argument.
 * @returns {{rows: number, columns: number}} The truncated counts.
 * @throws {Error} ``#NUM!`` when the two counts would materialise too much.
 */
function boundedDimensions(rows, columns) {
    const rowCount = Math.trunc(toNumber(rows));
    const columnCount = Math.trunc(toNumber(columns));
    if (rowCount > 0 && columnCount > 0 && rowCount * columnCount > MAX_BLOCK_CELLS) {
        throw new Error(ErrorCodes.NUM);
    }
    return { rows: rowCount, columns: columnCount };
}

export const AdvancedFunctions = {
    /**
     * ARRAYFORMULA(array_formula)
     * Enables array formula functionality
     */
    ARRAYFORMULA: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return args[0];
    },
    
    /**
     * FILTER(array, include, [if_empty])
     * Filters array based on criteria
     */
    FILTER: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        const include = Array.isArray(args[1]) ? args[1] : [args[1]];
        const ifEmpty = args.length === 3 ? args[2] : ErrorCodes.NA;
        
        // A range evaluates to a row-major 2D array, so each include row is
        // itself an array (e.g. [[true],[false],...]). Condition on the row's
        // first element (single-column include vector) or the cell itself.
        const conditionAt = (i) => {
            const row = include[i];
            if (row === null || row === undefined) return false;
            if (Array.isArray(row)) {
                // Single-row include vector: test each column individually.
                if (include.length === 1) {
                    const element = row[i];
                    return Array.isArray(element) ? truthy(element[0]) : truthy(element);
                }
                return truthy(row[0]);
            }
            return truthy(row);
        };
        
        const filtered = [];
        const n = Math.min(array.length, include.length);
        for (let i = 0; i < n; i++) {
            if (conditionAt(i)) {
                filtered.push(array[i]);
            }
        }
        
        if (filtered.length === 0) {
            if (isError(ifEmpty)) throw new Error(ifEmpty);
            return ifEmpty;
        }
        
        return filtered;
    },
    
    /**
     * SORT(array, [sort_index], [sort_order], [by_col])
     * Sorts array
     */
    SORT: (args) => {
        if (args.length < 1 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        const sortIndex = args.length >= 2 ? toNumber(args[1]) : 1;
        const sortOrder = args.length >= 3 ? toNumber(args[2]) : 1;
        
        const sorted = [...array].sort((a, b) => {
            const valA = Array.isArray(a) ? a[sortIndex - 1] : a;
            const valB = Array.isArray(b) ? b[sortIndex - 1] : b;
            
            if (isNumeric(valA) && isNumeric(valB)) {
                return sortOrder === 1 ? valA - valB : valB - valA;
            }
            
            const textA = toText(valA);
            const textB = toText(valB);
            return sortOrder === 1 ? textA.localeCompare(textB) : textB.localeCompare(textA);
        });
        
        return sorted;
    },
    
    /**
     * UNIQUE(array, [by_col], [exactly_once])
     * Returns unique values from array
     */
    UNIQUE: (args) => {
        if (args.length < 1 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        const seen = new Set();
        const unique = [];
        
        for (const item of array) {
            const key = JSON.stringify(item);
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(item);
            }
        }
        
        return unique;
    },
    
    /**
     * SEQUENCE(rows, [columns], [start], [step])
     * Generates a sequence of numbers
     */
    SEQUENCE: (args) => {
        if (args.length < 1 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        
        const rows = toNumber(args[0]);
        const columns = args.length >= 2 ? toNumber(args[1]) : 1;
        const start = args.length >= 3 ? toNumber(args[2]) : 1;
        const step = args.length >= 4 ? toNumber(args[3]) : 1;
        // Bound the materialised array before the loops run: the counts are
        // unrestricted doubles, so SEQUENCE(1e9) or SEQUENCE(1e5, 1e5) used to
        // allocate until the process died.
        const dims = boundedDimensions(rows, columns);
        
        const result = [];
        let current = start;
        
        for (let r = 0; r < dims.rows; r++) {
            const row = [];
            for (let c = 0; c < dims.columns; c++) {
                row.push(current);
                current += step;
            }
            result.push(row);
        }
        
        return result.length === 1 ? result[0] : result;
    },
    
    /**
     * RANDARRAY(rows, [columns], [min], [max], [whole_number])
     * Generates an array of random numbers
     */
    RANDARRAY: (args) => {
        if (args.length < 1 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        
        const rows = toNumber(args[0]);
        const columns = args.length >= 2 ? toNumber(args[1]) : 1;
        const min = args.length >= 3 ? toNumber(args[2]) : 0;
        const max = args.length >= 4 ? toNumber(args[3]) : 1;
        const wholeNumber = args.length >= 5 ? args[4] : false;
        // Excel requires the minimum to be strictly below the maximum; the
        // generator used to invert the range instead (min 5, max 1 returned
        // values between 1 and 5).
        if (min >= max) throw new Error(ErrorCodes.VALUE);
        // Bound the materialised array before the loops run (see SEQUENCE).
        const dims = boundedDimensions(rows, columns);
        
        const result = [];
        for (let r = 0; r < dims.rows; r++) {
            const row = [];
            for (let c = 0; c < dims.columns; c++) {
                let value = Math.random() * (max - min) + min;
                if (wholeNumber) {
                    value = Math.round(value);
                }
                row.push(value);
            }
            result.push(row);
        }
        
        return result.length === 1 ? result[0] : result;
    },
    
    /**
     * TAKE(array, rows, [columns])
     * Returns the first n rows from an array
     */
    TAKE: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        // A negative count takes from the end of the array, as Excel does: the
        // raw slice treated every count as a from-the-start offset, so
        // TAKE(A1:A5, -2) returned the first three rows instead of the last
        // two. A fractional count truncates toward zero.
        const rows = Math.trunc(toNumber(args[1]));
        const columns = args.length === 3 ? Math.trunc(toNumber(args[2])) : undefined;
        
        let result = rows >= 0
            ? array.slice(0, rows)
            : array.slice(Math.max(0, array.length + rows));
        
        if (columns !== undefined && Array.isArray(result[0])) {
            result = result.map(row => {
                if (!Array.isArray(row)) return row;
                return columns >= 0
                    ? row.slice(0, columns)
                    : row.slice(Math.max(0, row.length + columns));
            });
        }
        
        return result;
    },
    
    /**
     * DROP(array, rows, [columns])
     * Returns the array without the first n rows
     */
    DROP: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        // A negative count drops from the end of the array, as Excel does: the
        // raw slice dropped from the start, so DROP(A1:A5, -2) removed the
        // first two rows instead of the last two. A fractional count truncates
        // toward zero.
        const rows = Math.trunc(toNumber(args[1]));
        const columns = args.length === 3 ? Math.trunc(toNumber(args[2])) : undefined;
        
        let result = rows >= 0
            ? array.slice(rows)
            : array.slice(0, Math.max(0, array.length + rows));
        
        if (columns !== undefined && Array.isArray(result[0])) {
            result = result.map(row => {
                if (!Array.isArray(row)) return row;
                return columns >= 0
                    ? row.slice(columns)
                    : row.slice(0, Math.max(0, row.length + columns));
            });
        }
        
        return result;
    },
    
    /**
     * CHOOSECOLS(array, col_num1, [col_num2], ...)
     * Returns specific columns from an array
     */
    CHOOSECOLS: (args) => {
        if (args.length < 2) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        const colNums = args.slice(1).map(toNumber);
        
        return array.map(row => {
            if (Array.isArray(row)) {
                return colNums.map(col => row[col - 1]);
            }
            return colNums.length === 1 ? row : colNums.map(() => row);
        });
    },
    
    /**
     * HSTACK(array1, [array2], ...)
     * Horizontally stacks arrays
     */
    HSTACK: (args) => {
        if (args.length < 1) throw new Error(ErrorCodes.VALUE);
        
        const arrays = args.map(arg => Array.isArray(arg) ? arg : [arg]);
        const maxRows = Math.max(...arrays.map(a => a.length));
        
        const result = [];
        for (let r = 0; r < maxRows; r++) {
            const row = [];
            for (const arr of arrays) {
                const value = r < arr.length ? arr[r] : null;
                if (Array.isArray(value)) {
                    row.push(...value);
                } else {
                    row.push(value);
                }
            }
            result.push(row);
        }
        
        return result;
    },
    
    /**
     * VSTACK(array1, [array2], ...)
     * Vertically stacks arrays
     */
    VSTACK: (args) => {
        if (args.length < 1) throw new Error(ErrorCodes.VALUE);
        
        const result = [];
        for (const arg of args) {
            const arr = Array.isArray(arg) ? arg : [arg];
            result.push(...arr);
        }
        
        return result;
    },
    
    /**
     * WRAPROWS(vector, wrap_count, [pad_with])
     * Wraps a vector into rows
     */
    WRAPROWS: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const vector = Array.isArray(args[0]) ? args[0] : [args[0]];
        const count = wrapCount(args[1]);
        const padWith = args.length === 3 ? args[2] : null;
        
        const result = [];
        for (let i = 0; i < vector.length; i += count) {
            const row = vector.slice(i, i + count);
            while (row.length < count) {
                row.push(padWith);
            }
            result.push(row);
        }
        
        return result;
    },
    
    /**
     * WRAPCOLS(vector, wrap_count, [pad_with])
     * Wraps a vector into columns
     */
    WRAPCOLS: (args) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const vector = Array.isArray(args[0]) ? args[0] : [args[0]];
        const count = wrapCount(args[1]);
        const padWith = args.length === 3 ? args[2] : null;
        
        const rows = Math.ceil(vector.length / count);
        const result = [];
        
        for (let r = 0; r < rows; r++) {
            const row = [];
            for (let c = 0; c < count; c++) {
                const index = r + c * rows;
                row.push(index < vector.length ? vector[index] : padWith);
            }
            result.push(row);
        }
        
        return result;
    },
    
    /**
     * TOCOL(array, [ignore], [scan_by_column])
     * Converts array to single column
     */
    TOCOL: (args) => {
        if (args.length < 1 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        const result = [];
        
        for (const item of array) {
            if (Array.isArray(item)) {
                result.push(...item);
            } else {
                result.push(item);
            }
        }
        
        return result;
    },
    
    /**
     * TOROW(array, [ignore], [scan_by_column])
     * Converts array to single row
     */
    TOROW: (args) => {
        if (args.length < 1 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        const result = [];
        
        for (const item of array) {
            if (Array.isArray(item)) {
                result.push(...item);
            } else {
                result.push(item);
            }
        }
        
        return [result];
    },
    
    /**
     * EXPAND(array, rows, [columns], [pad_with])
     * Expands array to specified size
     */
    EXPAND: (args) => {
        if (args.length < 2 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        const rows = toNumber(args[1]);
        const columns = args.length >= 3 ? toNumber(args[2]) : array[0]?.length || 0;
        const padWith = args.length === 4 ? args[3] : null;
        // Bound the materialised array before the loops run (see SEQUENCE):
        // EXPAND(x, 1e9, 1e9) used to allocate until the process died.
        const dims = boundedDimensions(rows, columns);
        
        const result = [];
        for (let r = 0; r < dims.rows; r++) {
            const row = [];
            for (let c = 0; c < dims.columns; c++) {
                if (r < array.length && c < (array[r]?.length || 0)) {
                    row.push(array[r][c]);
                } else {
                    row.push(padWith);
                }
            }
            result.push(row);
        }
        
        return result;
    },
    
    /**
     * CHOOSEROWS(array, row_num1, [row_num2], ...)
     * Returns specific rows from an array
     */
    CHOOSEROWS: (args) => {
        if (args.length < 2) throw new Error(ErrorCodes.VALUE);
        
        const array = Array.isArray(args[0]) ? args[0] : [args[0]];
        const rowNums = args.slice(1).map(toNumber);
        
        return rowNums.map(row => array[row - 1]);
    },
    
    /**
     * ISOMITTED(argument)
     * Checks if an argument is omitted in a LAMBDA
     */
    ISOMITTED: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return args[0] === undefined;
    },
    
    /**
     * LAMBDA([parameter1, ...], calculation)
     * Creates a custom function closure. Parameters are plain identifiers;
     * the calculation is a raw AST node evaluated later with the parameters
     * bound. Closures are applied with postfix invocation, e.g.
     * LAMBDA(x, x*2)(21) => 42.
     */
    LAMBDA: (_args, ctx = {}) => {
        const rawArgs = ctx.rawArgs || [];
        if (rawArgs.length < 2) throw new Error(ErrorCodes.VALUE);
        const params = [];
        for (let i = 0; i < rawArgs.length - 1; i++) {
            const node = rawArgs[i];
            if (node.type !== 'cell_ref') throw new Error(ErrorCodes.VALUE);
            params.push(String(node.value).toUpperCase());
        }
        const body = rawArgs[rawArgs.length - 1];
        return { __lambda: true, params, body };
    },
    
    /**
     * LET(name1, name_value1, [name2, name_value2, ...], calculation)
     * Binds names to computed values, then evaluates the calculation with
     * those names in scope. Names are plain identifiers; the calculation is
     * a raw AST node evaluated after the bindings are established.
     */
    LET: (_args, ctx = {}) => {
        const rawArgs = ctx.rawArgs || [];
        if (rawArgs.length < 3 || rawArgs.length % 2 === 0) {
            throw new Error(ErrorCodes.VALUE);
        }
        const bindings = {};
        for (let i = 0; i < rawArgs.length - 1; i += 2) {
            const nameNode = rawArgs[i];
            if (nameNode.type !== 'cell_ref') throw new Error(ErrorCodes.VALUE);
            const value = ctx.evalArg(rawArgs[i + 1]);
            bindings[String(nameNode.value).toUpperCase()] = value;
        }
        ctx.evaluator.pushScope(bindings);
        try {
            return ctx.evalArg(rawArgs[rawArgs.length - 1]);
        } finally {
            ctx.evaluator.popScope();
        }
    }
};
