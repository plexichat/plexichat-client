/**
 * Information Functions
 * 
 * ISBLANK, ISNUMBER, ISTEXT, ISLOGICAL, ISEVEN, ISODD, ISERROR, ISNA
 * TYPE, ERROR.TYPE, N, NA, ISREF, ISTEXT, ISNONTEXT, ISFORMULA
 */

import { toNumber, isNumeric, isError, scalarize, ErrorCodes } from '../evaluator.js';
import { parseCellRef } from '../parser.js';

// The current workbook is always single-sheet in the PlexiSum client, so
// SHEET()/SHEETS() report sheet number 1 and a sheet count of 1. References
// are resolved for validity; named sheets outside this model raise #REF!.
//
// Stored upper-cased because every parsed sheet name is upper-cased before it
// is compared against it -- keeping the display casing here ('Sheet1') meant
// SHEET("Sheet1") and SHEET(Sheet1!A1) both reported #REF!, since 'SHEET1'
// never equalled 'Sheet1'.
const CURRENT_SHEET_NAME = 'SHEET1';

/**
 * Validate the sheet named by a reference node against this workbook.
 *
 * A null/omitted sheet means "the current sheet". Comparison is
 * case-insensitive, matching Excel's sheet-name rules.
 *
 * @param {?string} sheet - Parsed sheet name (or null).
 * @throws {Error} ``#REF!`` for a named sheet that does not exist here.
 */
function assertKnownSheet(sheet) {
    if (sheet && sheet.toUpperCase() !== CURRENT_SHEET_NAME) {
        throw new Error(ErrorCodes.REF);
    }
}

/**
 * Resolve the single argument of an IS*-family / TYPE / ERROR.TYPE function.
 *
 * Excel's IS* family answers a question *about* a value, so an error operand is
 * ordinary input -- ISNUMBER(#DIV/0!) is FALSE -- rather than something to
 * propagate. These functions are registered as lazy (see LAZY_FUNCTIONS), so an
 * argument that raises while it is evaluated (ISNUMBER(1/0)) is caught here
 * instead of escaping the whole formula.
 *
 * @param {Array} args - Evaluated arguments (non-lazy path).
 * @param {Object} ctx - Function context supplied by the evaluator.
 * @returns {{ok: boolean, value: *, error: (string|undefined)}} The operand, or
 *   the error code that evaluating it raised.
 */
function inspectArgument(args, ctx) {
    if (ctx && ctx.lazy) {
        const raw = ctx.rawArgs || [];
        if (raw.length !== 1) throw new Error(ErrorCodes.VALUE);
        let evaluated;
        try {
            evaluated = ctx.evalArg(raw[0]);
        } catch (error) {
            if (isError(error.message)) return { ok: false, error: error.message };
            throw error;
        }
        return { ok: true, value: inspectOperand(evaluated) };
    }
    if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
    return { ok: true, value: inspectOperand(args[0]) };
}

/**
 * Reduce a range operand to the one value the IS* and TYPE family inspects.
 *
 * Excel's inspectors answer a question about a single value, and a multi-cell
 * range is not one -- so it is #VALUE!, the same answer the server engine
 * gives (`len(values) != 1`). A one-cell range is that cell. An error cell is
 * left alone rather than propagated: this family treats an error as ordinary
 * input (ISNUMBER(#DIV/0!) is FALSE), so a *single* error cell is inspected
 * and a multi-cell range is #VALUE! either way.
 *
 * @param {*} value - An evaluated argument.
 * @returns {*} The single value, or throws ``#VALUE!`` for a multi-cell range.
 */
function inspectOperand(value) {
    if (!Array.isArray(value)) return value;
    const cells = value.flat(Infinity);
    if (cells.length !== 1) throw new Error(ErrorCodes.VALUE);
    return cells[0];
}

// ERROR.TYPE() maps a normalized error string to Excel's 1..8 code. It is
// evaluated once per rendered cell that uses the function. The old body built
// this eight-entry lookup object on every call; every key is a fixed
// ErrorCodes constant and the table is read only, so one frozen table is
// reused. Only the argument value read on each call varies. Exposed as a lazy
// factory with a build counter so reuse is assertable without a DOM.
let _errorTypeMap = null;
export const errorTypeMapStats = { builds: 0 };

export function getErrorTypeMap() {
    if (_errorTypeMap === null) {
        _errorTypeMap = Object.freeze({
            [ErrorCodes.NULL]: 1,
            [ErrorCodes.DIV_ZERO]: 2,
            [ErrorCodes.VALUE]: 3,
            [ErrorCodes.REF]: 4,
            [ErrorCodes.NAME]: 5,
            [ErrorCodes.NUM]: 6,
            [ErrorCodes.NA]: 7,
            [ErrorCodes.CYCLE]: 8,
        });
        errorTypeMapStats.builds += 1;
    }
    return _errorTypeMap;
}

/** Diagnostics/maintenance seam: drop the cached table and reset its counter. */
export function clearErrorTypeMap() {
    _errorTypeMap = null;
    errorTypeMapStats.builds = 0;
}

export const InformationFunctions = {
    /**
     * ISBLANK(value)
     */
    ISBLANK: (args, ctx = {}) => {
        // Excel's ISBLANK is TRUE only for a genuinely empty cell. A cell that
        // holds the empty string -- the result of something like
        // =IF(1=2,"","x") -- contains text, so ISBLANK("") is FALSE, and an
        // error value is not blank either.
        const { ok, value } = inspectArgument(args, ctx);
        return ok && (value === null || value === undefined);
    },
    
    /**
     * ISNUMBER(value)
     */
    ISNUMBER: (args, ctx = {}) => {
        const { ok, value } = inspectArgument(args, ctx);
        return ok && isNumeric(value);
    },
    
    /**
     * ISTEXT(value)
     */
    ISTEXT: (args, ctx = {}) => {
        const { ok, value } = inspectArgument(args, ctx);
        return ok && typeof value === 'string' && !isError(value);
    },
    
    /**
     * ISLOGICAL(value)
     */
    ISLOGICAL: (args, ctx = {}) => {
        const { ok, value } = inspectArgument(args, ctx);
        return ok && typeof value === 'boolean';
    },
    
    /**
     * ISEVEN(number)
     */
    ISEVEN: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        // Excel truncates the argument toward zero, the way TRUNC does, and
        // reports on that integer. Math.floor rounded a negative non-integer
        // away from zero instead, so ISEVEN(-1.5) answered TRUE for the even
        // -2 where Excel tests -1 and answers FALSE.
        return Math.abs(Math.trunc(num)) % 2 === 0;
    },
    
    /**
     * ISODD(number)
     */
    ISODD: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        const num = toNumber(args[0]);
        // Truncate toward zero, as ISEVEN does: ISODD(-1.5) is ISODD(-1).
        return Math.abs(Math.trunc(num)) % 2 === 1;
    },
    
    /**
     * ISERROR(value)
     */
    ISERROR: (args, ctx = {}) => {
        // An argument that raised while it was evaluated (ISERROR(1/0)) is an
        // error, and so is one that evaluated to an error value.
        const { ok, value } = inspectArgument(args, ctx);
        return !ok || isError(value);
    },
    
    /**
     * ISNA(value)
     */
    ISNA: (args, ctx = {}) => {
        const { ok, error, value } = inspectArgument(args, ctx);
        return ok ? value === ErrorCodes.NA : error === ErrorCodes.NA;
    },
    
    /**
     * TYPE(value)
     */
    TYPE: (args, ctx = {}) => {
        const { ok, value } = inspectArgument(args, ctx);
        // 16 is Excel's code for an error value, both for an error operand and
        // for an argument that raised while evaluating.
        if (!ok) return 16;
        if (typeof value === 'boolean') return 4;
        if (isNumeric(value)) return 1;
        // An error value is a string, so this has to be tested before the
        // string branch: the old order reported TYPE(#DIV/0!) as 2.
        if (isError(value)) return 16;
        if (typeof value === 'string') return 2;
        if (Array.isArray(value)) return 64;
        return 1;
    },
    
    /**
     * ERROR.TYPE(error_val)
     */
    'ERROR.TYPE': (args, ctx = {}) => {
        const { ok, error, value } = inspectArgument(args, ctx);
        return getErrorTypeMap()[ok ? value : error] || ErrorCodes.NA;
    },
    
    /**
     * N(value)
     */
    N: (args) => {
        if (args.length !== 1) throw new Error(ErrorCodes.VALUE);
        // A range arrives as a matrix; N reads one value, so a multi-cell
        // range is #VALUE! and an error cell propagates, as on the server.
        const value = scalarize(args[0]);
        if (isNumeric(value)) return value;
        if (typeof value === 'boolean') return value ? 1 : 0;
        return 0;
    },
    
    /**
     * NA()
     */
    NA: (args) => {
        // NA takes no arguments; Excel rejects NA(1) rather than ignoring the
        // operand and answering #N/A, which is what silently accepting it did.
        if (args.length !== 0) throw new Error(ErrorCodes.VALUE);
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
    ISNONTEXT: (args, ctx = {}) => {
        // An error value is not text, so an error operand answers TRUE.
        const { ok, value } = inspectArgument(args, ctx);
        return !(ok && typeof value === 'string' && !isError(value));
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
            assertKnownSheet(sheet);
            return 1;
        }
        if (node.type === 'range_ref') {
            // Resolve the range's sheet so a range anchored on an unknown sheet
            // is #REF! too, like the single-cell case above.
            assertKnownSheet(ctx.evaluator.rangeBounds(node).sheet);
            return 1;
        }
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
        if (node.type === 'cell_ref') {
            const { sheet } = parseCellRef(String(node.value), ctx.evaluator.namedRanges);
            assertKnownSheet(sheet);
            return 1;
        }
        if (node.type === 'range_ref') {
            assertKnownSheet(ctx.evaluator.rangeBounds(node).sheet);
            return 1;
        }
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
