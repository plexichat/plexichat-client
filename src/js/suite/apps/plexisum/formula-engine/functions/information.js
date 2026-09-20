/**
 * Information Functions
 * 
 * ISBLANK, ISNUMBER, ISTEXT, ISLOGICAL, ISEVEN, ISODD, ISERROR, ISNA
 * TYPE, ERROR.TYPE, N, NA, ISREF, ISTEXT, ISNONTEXT, ISFORMULA
 */

import { toNumber, isNumeric, isError, ErrorCodes } from '../evaluator.js';
import { parseCellRef } from '../parser.js';

// The current workbook is always single-sheet in the PlexiSum client, so
// SHEET()/SHEETS() report sheet number 1 and a sheet count of 1. References
// are resolved for validity; named sheets outside this model raise #REF!.
const CURRENT_SHEET_NAME = 'Sheet1';

export const InformationFunctions = {
    /**
     * ISBLANK(value)
     */
    ISBLANK: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        // Excel's ISBLANK is TRUE only for a genuinely empty cell. A cell that
        // holds the empty string -- the result of something like
        // =IF(1=2,"","x") -- contains text, so ISBLANK("") is FALSE.
        return args[0] === null || args[0] === undefined;
    },
    
    /**
     * ISNUMBER(value)
     */
    ISNUMBER: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return isNumeric(args[0]);
    },
    
    /**
     * ISTEXT(value)
     */
    ISTEXT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return typeof args[0] === 'string' && !isError(args[0]);
    },
    
    /**
     * ISLOGICAL(value)
     */
    ISLOGICAL: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return typeof args[0] === 'boolean';
    },
    
    /**
     * ISEVEN(number)
     */
    ISEVEN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        return Math.floor(num) % 2 === 0;
    },
    
    /**
     * ISODD(number)
     */
    ISODD: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        return Math.abs(Math.floor(num)) % 2 === 1;
    },
    
    /**
     * ISERROR(value)
     */
    ISERROR: (args, ctx = {}) => {
        // Lazy path: the argument is a raw AST node. Errors raised while
        // evaluating it (e.g. ISERROR(1/0)) are caught here and reported as
        // TRUE; anything that evaluates cleanly is inspected for error values.
        if (ctx.lazy) {
            if ((ctx.rawArgs || []).length !== 1) throw new Error(ErrorCodes.VALUE);
            let value;
            try {
                value = ctx.evalArg(ctx.rawArgs[0]);
            } catch (error) {
                return isError(error.message);
            }
            return isError(value);
        }
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return isError(args[0]);
    },
    
    /**
     * ISNA(value)
     */
    ISNA: (args, ctx = {}) => {
        if (ctx.lazy) {
            if ((ctx.rawArgs || []).length !== 1) throw new Error(ErrorCodes.VALUE);
            let value;
            try {
                value = ctx.evalArg(ctx.rawArgs[0]);
            } catch (error) {
                return error.message === ErrorCodes.NA;
            }
            return value === ErrorCodes.NA;
        }
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return args[0] === ErrorCodes.NA;
    },
    
    /**
     * TYPE(value)
     */
    TYPE: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const value = args[0];
        if (isNumeric(value)) return 1;
        if (typeof value === 'string') return 2;
        if (typeof value === 'boolean') return 4;
        if (isError(value)) return 16;
        if (Array.isArray(value)) return 64;
        return 1;
    },
    
    /**
     * ERROR.TYPE(error_val)
     */
    'ERROR.TYPE': (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const error = args[0];
        const errorMap = {
            [ErrorCodes.NULL]: 1,
            [ErrorCodes.DIV_ZERO]: 2,
            [ErrorCodes.VALUE]: 3,
            [ErrorCodes.REF]: 4,
            [ErrorCodes.NAME]: 5,
            [ErrorCodes.NUM]: 6,
            [ErrorCodes.NA]: 7,
            [ErrorCodes.CYCLE]: 8
        };
        return errorMap[error] || ErrorCodes.NA;
    },
    
    /**
     * N(value)
     */
    N: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const value = args[0];
        if (isNumeric(value)) return value;
        if (typeof value === 'boolean') return value ? 1 : 0;
        return 0;
    },
    
    /**
     * NA()
     */
    NA: () => {
        throw new Error(ErrorCodes.NA);
    },
    
    /**
     * ISREF(value)
     * TRUE when the argument is a cell or range reference. The function is
     * evaluated lazily so the raw AST node is inspected: a CELL_REF or
     * RANGE_REF node is a reference; any evaluated value is not.
     */
    ISREF: (_args, ctx = {}) => {
        const node = (ctx.rawArgs || [])[0];
        if (!node) throw new Error(ErrorCodes.VALUE);
        return node.type === 'cell_ref' || node.type === 'range_ref';
    },
    
    /**
     * ISNONTEXT(value)
     */
    ISNONTEXT: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        return typeof args[0] !== 'string' || isError(args[0]);
    },
    
    /**
     * ISFORMULA(value)
     * TRUE when the referenced cell contains a formula. Evaluated lazily so
     * the raw reference can be resolved against the live resolver instead of
     * the already-dereferenced value.
     */
    ISFORMULA: (_args, ctx = {}) => {
        const node = (ctx.rawArgs || [])[0];
        if (!node) throw new Error(ErrorCodes.VALUE);
        if (node.type !== 'cell_ref') throw new Error(ErrorCodes.VALUE);
        const { sheet, row, col } = parseCellRef(String(node.value), ctx.evaluator.namedRanges);
        const cell = ctx.resolver ? ctx.resolver(sheet, row, col) : null;
        return Boolean(cell && cell.formula);
    },
    
    /**
     * SHEET([value])
     * Sheet number containing value (default: current sheet). The PlexiSum
     * workbook is single-sheet, so any resolvable reference or the default
     * reports 1. A named sheet that is not the current one raises #REF!.
     */
    SHEET: (_args, ctx = {}) => {
        const node = (ctx.rawArgs || [])[0];
        if (!node) return 1;
        if (node.type === 'cell_ref') {
            const { sheet } = parseCellRef(String(node.value), ctx.evaluator.namedRanges);
            if (sheet && sheet.toUpperCase() !== CURRENT_SHEET_NAME) throw new Error(ErrorCodes.REF);
            return 1;
        }
        if (node.type === 'range_ref') return 1;
        if (node.type === 'string') {
            const name = String(node.value).toUpperCase();
            if (name === CURRENT_SHEET_NAME) return 1;
            throw new Error(ErrorCodes.REF);
        }
        throw new Error(ErrorCodes.VALUE);
    },
    
    /**
     * SHEETS([value])
     * Number of sheets in the workbook (1 in the single-sheet client). With a
     * reference argument it still counts sheets, so any valid reference
     * reports 1 and invalid input raises #REF!.
     */
    SHEETS: (_args, ctx = {}) => {
        const node = (ctx.rawArgs || [])[0];
        if (!node) return 1;
        if (node.type === 'cell_ref' || node.type === 'range_ref') return 1;
        if (node.type === 'string') {
            const name = String(node.value).toUpperCase();
            if (name === CURRENT_SHEET_NAME) return 1;
            throw new Error(ErrorCodes.REF);
        }
        throw new Error(ErrorCodes.VALUE);
    },
    
    /**
     * INFO(type_text)
     */
    INFO: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const type = args[0];
        switch (type) {
            case 'directory':
                return '/';
            case 'numfile':
                return '1';
            case 'origin':
                return '$A$1';
            case 'recalc':
                return 'Automatic';
            case 'release':
                return '16.0';
            case 'system':
                return 'pcdos';
            default:
                throw new Error(ErrorCodes.VALUE);
        }
    }
};
