/**
 * Aggregate Functions
 * 
 * SUM, AVERAGE, COUNT, COUNTA, MIN, MAX, PRODUCT, COUNTBLANK, SUMPRODUCT
 * SUMIF, COUNTIF, AVERAGEIF, SUMIFS, COUNTIFS, AVERAGEIFS
 */

import { toNumber, toText, isNumeric, isError, ErrorCodes } from '../evaluator.js';

export const AggregateFunctions = {
    /**
     * SUM(number1, [number2], ...)
     *
     * Single-pass: streams each range value to the accumulator via
     * forEachRangeValue, so a 100k-cell SUM walks the range once and never
     * materializes an intermediate array. Ranges themselves are served by
     * the evaluator's rangeReader when the backing store is column-major.
     */
    SUM: (args, ctx) => {
        let sum = 0;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                sum += val;
            } else if (typeof val === 'string' && val.trim() !== '') {
                // Excel's SUM coerces numeric text but ignores non-numeric
                // text in a range (a "hi" cell never turns the sum red).
                const num = parseFloat(val.trim());
                if (!isNaN(num)) sum += num;
            }
        });
        if (error) return error;
        return sum;
    },
    
    /**
     * AVERAGE(number1, [number2], ...)
     */
    AVERAGE: (args, ctx) => {
        let sum = 0;
        let count = 0;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                sum += val;
                count++;
            } else if (typeof val === 'string' && val.trim() !== '') {
                const num = parseFloat(val.trim());
                if (!isNaN(num)) {
                    sum += num;
                    count++;
                }
            }
        });
        if (error) return error;
        if (count === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return sum / count;
    },
    
    /**
     * COUNT(value1, [value2], ...)
     */
    COUNT: (args, ctx) => {
        // COUNT is lazy (see LAZY_FUNCTIONS) so a throwing argument such as
        // 1/0 can be tolerated. Excel's COUNT counts numbers only: an error
        // value or non-numeric text in the arguments is ignored rather than
        // propagated, so COUNT(1, 1/0) is 1 where SUM(1, 1/0) is #DIV/0!.
        let count = 0;
        const input = ctx.lazy ? ctx.rawArgs : args;
        ctx.evaluator.forEachRangeValue(input, ctx.resolver, ctx.seen, ctx.depth,
            (val) => {
                if (isNumeric(val)) count++;
            }, { onError: 'skip' });
        return count;
    },
    
    /**
     * COUNTA(value1, [value2], ...)
     */
    COUNTA: (args, ctx) => {
        // COUNTA counts every non-empty cell, and an error value is not empty,
        // so it contributes to the total (the error is data, not a failure).
        // A throwing argument is still an error value, so it is counted too:
        // COUNTA(1, 1/0) is 2 whereas COUNT(1, 1/0) is 1.
        let count = 0;
        const input = ctx.lazy ? ctx.rawArgs : args;
        ctx.evaluator.forEachRangeValue(input, ctx.resolver, ctx.seen, ctx.depth,
            (val) => {
                if (val !== null && val !== undefined && val !== '') count++;
            }, { onError: 'pass' });
        return count;
    },
    
    /**
     * MIN(number1, [number2], ...)
     */
    MIN: (args, ctx) => {
        let min = Infinity;
        let found = false;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                min = Math.min(min, val);
                found = true;
            } else if (typeof val === 'string' && val.trim() !== '') {
                const num = parseFloat(val.trim());
                if (!isNaN(num)) {
                    min = Math.min(min, num);
                    found = true;
                }
            }
        });
        if (error) return error;
        if (!found) return 0;
        return min;
    },
    
    /**
     * MAX(number1, [number2], ...)
     */
    MAX: (args, ctx) => {
        let max = -Infinity;
        let found = false;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                max = Math.max(max, val);
                found = true;
            } else if (typeof val === 'string' && val.trim() !== '') {
                const num = parseFloat(val.trim());
                if (!isNaN(num)) {
                    max = Math.max(max, num);
                    found = true;
                }
            }
        });
        if (error) return error;
        if (!found) return 0;
        return max;
    },
    
    /**
     * PRODUCT(number1, [number2], ...)
     */
    PRODUCT: (args, ctx) => {
        let product = 1;
        let found = false;
        let error = null;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val) => {
            if (error) return;
            if (isError(val)) { error = val; return; }
            if (isNumeric(val)) {
                product *= val;
                found = true;
            } else if (typeof val === 'string' && val.trim() !== '') {
                // Excel ignores non-numeric text in a range: a "hi" cell
                // neither contributes to nor fails the product. Calling
                // toNumber here threw and turned the whole formula into
                // #VALUE!, unlike SUM/MIN/MAX which skip such cells.
                const num = parseFloat(val.trim());
                if (!isNaN(num)) {
                    product *= num;
                    found = true;
                }
            }
        });
        if (error) return error;
        if (!found) return 0;
        return product;
    },
    
    /**
     * COUNTBLANK(range)
     */
    COUNTBLANK: (args, ctx) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        let count = 0;
        ctx.evaluator.forEachRangeValue(args, ctx.resolver, ctx.seen, ctx.depth, (val) => {
            if (val === null || val === undefined || val === '') count++;
        });
        return count;
    },
    
    /**
     * SUMPRODUCT(array1, [array2], ...)
     */
    SUMPRODUCT: (args, ctx) => {
        if (args.length === 0) throw new Error(ErrorCodes.VALUE);
        
        const matrices = args.map(arg => {
            const values = ctx.evaluator.getRangeValues([arg], ctx.resolver, ctx.seen, ctx.depth);
            return Array.isArray(values[0]) ? values : [values];
        });
        
        // Check all matrices have same shape
        const rows = matrices[0].length;
        const cols = rows > 0 ? matrices[0][0].length : 0;
        
        for (const matrix of matrices) {
            if (matrix.length !== rows) throw new Error(ErrorCodes.VALUE);
            if (rows > 0 && matrix[0].length !== cols) throw new Error(ErrorCodes.VALUE);
        }
        
        let total = 0;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                let product = 1;
                for (const matrix of matrices) {
                    const val = matrix[r][c];
                    // An error cell propagates -- Excel returns it from
                    // SUMPRODUCT rather than folding it in as a zero.
                    if (isError(val)) return val;
                    // Excel treats a blank or non-numeric entry as zero rather
                    // than failing the whole product; toNumber("x") threw and
                    // turned the result into #VALUE!.
                    if (val === null || val === undefined || val === '') {
                        product = 0;
                        break;
                    }
                    const num = typeof val === 'number' ? val : parseFloat(String(val).trim());
                    if (Number.isNaN(num)) {
                        product = 0;
                        break;
                    }
                    product *= num;
                }
                total += product;
            }
        }
        
        return total;
    },
    
    /**
     * SUMIF(range, criteria, [sum_range])
     */
    SUMIF: (args, ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const range = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        const predicate = compileCriteria(args[1]);
        const sumRange = args.length === 3 ? 
            ctx.evaluator.getRangeValues([args[2]], ctx.resolver, ctx.seen, ctx.depth) : 
            range;
        
        let total = 0;
        for (let i = 0; i < range.length; i++) {
            if (predicate(range[i])) {
                total += toNumber(sumRange[i] || 0);
            }
        }
        
        return total;
    },
    
    /**
     * COUNTIF(range, criteria)
     */
    COUNTIF: (args, ctx) => {
        if (args.length !== 2) throw new Error(ErrorCodes.VALUE);
        
        const range = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        const predicate = compileCriteria(args[1]);
        
        let count = 0;
        for (const val of range) {
            if (predicate(val)) {
                count++;
            }
        }
        
        return count;
    },
    
    /**
     * AVERAGEIF(range, criteria, [average_range])
     */
    AVERAGEIF: (args, ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const range = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        const predicate = compileCriteria(args[1]);
        const avgRange = args.length === 3 ? 
            ctx.evaluator.getRangeValues([args[2]], ctx.resolver, ctx.seen, ctx.depth) : 
            range;
        
        let total = 0;
        let count = 0;
        for (let i = 0; i < range.length; i++) {
            if (predicate(range[i])) {
                total += toNumber(avgRange[i] || 0);
                count++;
            }
        }
        
        if (count === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return total / count;
    },
    
    /**
     * SUMIFS(sum_range, criteria_range1, criteria1, [criteria_range2, criteria2], ...)
     */
    SUMIFS: (args, ctx) => {
        if (args.length < 3 || args.length % 2 !== 1) throw new Error(ErrorCodes.VALUE);
        
        const sumRange = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        // Materialize every criteria range ONCE. Reading them inside the
        // row loop would make this O(n * m) per criteria range instead
        // of O(n + m) - a 100k-row criteria would cost 10^10 reads.
        const criteria = [];
        for (let j = 1; j < args.length; j += 2) {
            criteria.push({
                values: ctx.evaluator.getRangeValues([args[j]], ctx.resolver, ctx.seen, ctx.depth),
                test: compileCriteria(args[j + 1]),
            });
        }
        
        let total = 0;
        for (let i = 0; i < sumRange.length; i++) {
            let match = true;
            for (const c of criteria) {
                if (!c.test(c.values[i])) {
                    match = false;
                    break;
                }
            }
            if (match) {
                total += toNumber(sumRange[i] || 0);
            }
        }
        
        return total;
    },
    
    /**
     * COUNTIFS(criteria_range1, criteria1, [criteria_range2, criteria2], ...)
     */
    COUNTIFS: (args, ctx) => {
        if (args.length < 2 || args.length % 2 !== 0) throw new Error(ErrorCodes.VALUE);
        
        // Materialize each criteria range once (O(n) total, not O(n²)).
        const criteria = [];
        for (let j = 0; j < args.length; j += 2) {
            criteria.push({
                values: ctx.evaluator.getRangeValues([args[j]], ctx.resolver, ctx.seen, ctx.depth),
                test: compileCriteria(args[j + 1]),
            });
        }
        const rangeLength = criteria[0].values.length;
        
        let count = 0;
        for (let i = 0; i < rangeLength; i++) {
            let match = true;
            for (const c of criteria) {
                if (!c.test(c.values[i])) {
                    match = false;
                    break;
                }
            }
            if (match) {
                count++;
            }
        }
        
        return count;
    },
    
    /**
     * AVERAGEIFS(average_range, criteria_range1, criteria1, ...)
     */
    AVERAGEIFS: (args, ctx) => {
        if (args.length < 3 || args.length % 2 !== 1) throw new Error(ErrorCodes.VALUE);
        
        const avgRange = ctx.evaluator.getRangeValues([args[0]], ctx.resolver, ctx.seen, ctx.depth);
        // Materialize each criteria range once (O(n) total, not O(n²)).
        const criteria = [];
        for (let j = 1; j < args.length; j += 2) {
            criteria.push({
                values: ctx.evaluator.getRangeValues([args[j]], ctx.resolver, ctx.seen, ctx.depth),
                test: compileCriteria(args[j + 1]),
            });
        }
        
        let total = 0;
        let count = 0;
        for (let i = 0; i < avgRange.length; i++) {
            let match = true;
            for (const c of criteria) {
                if (!c.test(c.values[i])) {
                    match = false;
                    break;
                }
            }
            if (match) {
                total += toNumber(avgRange[i] || 0);
                count++;
            }
        }
        
        if (count === 0) throw new Error(ErrorCodes.DIV_ZERO);
        return total / count;
    }
};

// Helper: compile a criteria string (or value) into a predicate function
// ONCE per function call. The old inline matcher re-ran six startsWith()
// checks plus a parseFloat for every single cell in the range - measurable
// at 100k rows, and completely avoidable.
function compileCriteria(criteria) {
    if (typeof criteria === 'string') {
        const ops = ['>=', '<=', '<>', '>', '<', '='];
        for (const op of ops) {
            if (criteria.startsWith(op)) {
                const target = criteria.slice(op.length).trim();
                const numTarget = parseFloat(target);
                if (!isNaN(numTarget)) {
                    // Numeric comparison
                    switch (op) {
                        case '>=': return (v) => toNumber(v) >= numTarget;
                        case '<=': return (v) => toNumber(v) <= numTarget;
                        case '<>': return (v) => toNumber(v) !== numTarget;
                        case '>': return (v) => toNumber(v) > numTarget;
                        case '<': return (v) => toNumber(v) < numTarget;
                        default: return (v) => toNumber(v) === numTarget;
                    }
                }
                // Text comparison
                switch (op) {
                    case '>=': return (v) => toText(v) >= target;
                    case '<=': return (v) => toText(v) <= target;
                    case '<>': return (v) => toText(v) !== target;
                    case '>': return (v) => toText(v) > target;
                    case '<': return (v) => toText(v) < target;
                    default: return (v) => toText(v) === target;
                }
            }
        }
        // Exact text match
        return (v) => toText(v) === criteria;
    }
    // Exact value match
    return (v) => v === criteria;
}
