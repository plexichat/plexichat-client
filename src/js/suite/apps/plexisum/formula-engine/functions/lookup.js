/**
 * Lookup Functions
 * 
 * VLOOKUP, HLOOKUP, INDEX, MATCH, INDIRECT, OFFSET, LOOKUP, XLOOKUP
 */

import { toNumber, toText, textEquals, isError, truthy, scalarize, ErrorCodes, MAX_BLOCK_CELLS } from '../evaluator.js';
import { parseCellRef } from '../parser.js';
import { compareValues, isPattern, wildcardPatternMatch } from './aggregate.js';

// Ranges evaluate as row-major 2D arrays ([[A1,B1],[A2,B2]]); vector-style
// functions (MATCH, XLOOKUP, LOOKUP) want a flat list. A single row or
// single column both flatten to the same 1D vector.
function flattenRange(value) {
    if (Array.isArray(value)) {
        if (value.length > 0 && Array.isArray(value[0])) {
            return value.flat();
        }
        return value;
    }
    return [value];
}

/**
 * The 1-D vector a lookup searches.
 *
 * A single row is a horizontal vector; any taller block is searched by its
 * first column, the way VLOOKUP keys on the first column of its table.
 * Flattening a whole rectangle row-major instead let a value in column B match
 * at a position that corresponds to no row at all: MATCH("one", A1:B3, 0)
 * answered 2, a row for a value that is not in column A.
 *
 * @param {*} value - An evaluated range (a matrix), a vector, or a scalar.
 * @returns {Array} The values to search, in order.
 */
function lookupVector(value) {
    if (!Array.isArray(value)) return [value];
    if (value.length > 0 && Array.isArray(value[0])) {
        if (value.length === 1) return value[0];
        return value.map(row => (Array.isArray(row) ? row[0] : row));
    }
    return value;
}

/**
 * The block an OFFSET anchor range spans, used when height/width are omitted.
 *
 * "A1:B2" spans two rows and two columns, so OFFSET(A1:B2, 0, 0) is the whole
 * block rather than just its top-left cell. Handles both RANGE_REF shapes: the
 * tokenizer's single-token value string and the parser's start/end children.
 *
 * @param {Object} refNode - The range AST node used as the anchor.
 * @param {number} row - Anchor row (0-based, the block's top-left).
 * @param {number} col - Anchor column (0-based, the block's top-left).
 * @param {Object} namedRanges - Named range bindings.
 * @returns {{height: number, width: number}} The block dimensions.
 */
function anchorShape(refNode, row, col, namedRanges) {
    let endRef = null;
    if (typeof refNode.value === 'string' && refNode.value.includes(':')) {
        endRef = refNode.value.split(':')[1];
    } else {
        const last = (refNode.children || [])
            .filter(child => child && child.type === 'cell_ref')
            .pop();
        if (last) endRef = String(last.value);
    }
    if (!endRef) return { height: 1, width: 1 };
    try {
        const end = parseCellRef(endRef, namedRanges);
        return {
            height: Math.abs(end.row - row) + 1,
            width: Math.abs(end.col - col) + 1,
        };
    } catch {
        return { height: 1, width: 1 };
    }
}

/**
 * Equality used by V/HLOOKUP to compare a lookup key with a table key.
 *
 * Excel compares the two the way `=` does, so the text "1" matches the number
 * 1 and text matches case-insensitively (`VLOOKUP("TWO", ...)` finds `two`).
 * A strict `===` missed both: VLOOKUP("1", A1:C3, 3, FALSE) answered #N/A
 * here while the server engine (and Excel) find the numeric row. This mirrors
 * the server's ``_lookup_eq``: blanks match only blanks, anything text-like is
 * compared as text, and everything else is compared numerically.
 *
 * ``wildcards`` adds Excel's exact-lookup pattern rule, which the approximate
 * forms do not have: a text key that reads as a pattern matches text cells
 * (`MATCH("ap*", D1:D3, 0)` finds `apple`, `MATCH("tw~*", L1, 0)` finds the
 * literal `tw*`) instead of comparing literally, and only text can match.
 *
 * @param {*} a - The table key.
 * @param {*} b - The lookup value.
 * @param {boolean} [wildcards] - Whether a text key may be a pattern.
 * @returns {boolean} True when the two keys are equal.
 */
function lookupEquals(a, b, wildcards = false) {
    // The lookup value is one slot, scalarized before any comparison -- the
    // same read the server's ``_lookup_eq`` makes first. Doing it here means a
    // multi-cell key is #VALUE! (MATCH(A1:A2, A1:A5, 0)) and an error cell in
    // one propagates (MATCH(A1:A5, A1:A5, 0) is #DIV/0!), instead of the
    // boolean/text branches below short-circuiting to a plain miss.
    b = scalarize(b);
    const aBlank = a === null || a === undefined;
    const bBlank = b === null || b === undefined;
    if (aBlank || bBlank) return aBlank && bBlank;
    if (wildcards && typeof b === 'string' && isPattern(b)) {
        return wildcardPatternMatch(b, a);
    }
    if (typeof a === 'string' || typeof b === 'string') {
        return textEquals(a, b);
    }
    if (typeof a === 'boolean' || typeof b === 'boolean') {
        // A logical never matches a number: Excel ranks types before
        // comparing, so MATCH(1, {TRUE}, 0) is #N/A rather than 1.
        return typeof a === 'boolean' && typeof b === 'boolean' && a === b;
    }
    try {
        return toNumber(a) === toNumber(b);
    } catch {
        return textEquals(a, b);
    }
}

/**
 * Collapse an evaluated block to the shape one value can take.
 *
 * A single-cell block collapses to its value, a single-row block to a flat
 * row, and anything larger stays a row-major matrix. OFFSET already read its
 * blocks this way; INDEX's "whole column/row" forms read them the same way, so
 * the two functions describe a block identically.
 *
 * @param {Array[]} values - A row-major block of cell values.
 * @returns {*} The collapsed value.
 */
function collapseBlock(values) {
    if (values.length === 1) {
        return values[0].length === 1 ? values[0][0] : values[0];
    }
    return values;
}

/**
 * Read a rectangular block of cells anchored at (row + rowOffset,
 * col + colOffset). Shared by both OFFSET code paths.
 */
function offsetRead(ctx, sheet, row, col, rowOffset, colOffset, height, width) {
    // The height and width are unrestricted doubles, so OFFSET(A1,0,0,1e9,1e9)
    // used to walk a block of 10^18 cells until the process died. A span past
    // the sheet's cell count is #NUM! rather than an allocation the engine
    // cannot honour.
    if (height * width > MAX_BLOCK_CELLS) throw new Error(ErrorCodes.NUM);
    const values = [];
    for (let r = row + rowOffset; r < row + rowOffset + height; r++) {
        const rowValues = [];
        for (let c = col + colOffset; c < col + colOffset + width; c++) {
            const cell = ctx.resolver(sheet, r, c);
            if (cell) {
                // Route a formula-bearing cell through readFormulaCell so the
                // nested read shares the caller's `seen` set and depth: it
                // keeps the dependency budget and the cycle/depth guards
                // accounting for the work, instead of starting a fresh
                // top-level evaluation that resets them.
                rowValues.push(cell.formula
                    ? ctx.evaluator.readFormulaCell(sheet, r, c, cell, ctx.resolver, ctx.seen, ctx.depth + 1)
                    : cell.value);
            } else {
                rowValues.push(null);
            }
        }
        values.push(rowValues);
    }
    return collapseBlock(values);
}

export const LookupFunctions = {
    /**
     * VLOOKUP(lookup_value, table_array, col_index_num, [range_lookup])
     */
    VLOOKUP: (args, _ctx) => {
        if (args.length < 3 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        
        // The column index is coerced before the lookup value or the table is
        // read, as the server engine orders it: VLOOKUP(A1:A5, 1, "x") is the
        // #VALUE! from the index, not the lookup range's error cell. It is
        // truncated toward zero like the server's ``int(...)``: a fractional
        // index (AVERAGE(A1, 0.5, "2") is 1.1666) must select column 1, where
        // the raw value compared past the last column and answered #REF!.
        const colIndex = Math.trunc(toNumber(args[2]));
        if (colIndex < 1) throw new Error(ErrorCodes.VALUE);
        
        // The lookup value is one slot: an error cell propagates and a
        // multi-cell value is #VALUE!, read *before* the index is checked
        // against the table, so VLOOKUP(A1:A5, A1:A5, 2) is the range's
        // #DIV/0! rather than the index's #REF!.
        const lookupValue = scalarize(args[0]);
        
        const table = Array.isArray(args[1]) ? args[1] : [args[1]];
        const rangeLookup = args.length === 4 ? truthy(args[3]) : true;
        
        // Ranges are already row-major 2D; a scalar becomes a 1x1 matrix and a
        // flat array is one *row*, the way the same table arriving as a range
        // reads (VLOOKUP(x, A2:C2, 1) keys on A2 alone) and the way HLOOKUP
        // reads its table below. Wrapping each cell into its own row instead
        // made a function-returned row (INDEX(A1:C3,2,0), OFFSET(...,1,3))
        // look like three one-column rows: a vertical lookup then scanned the
        // whole row as keys -- VLOOKUP("two", INDEX(A1:C3,2,0), 1) answered
        // "two" where the identical range and the server answer #N/A -- and
        // reported #REF! for a column index inside the row's real width.
        const matrix = Array.isArray(table[0]) ? table : [table];
        
        // The column index is validated against the table's width *before* the
        // search, as the server engine (and Excel) report it: an index past the
        // last column is #REF! even when no row would match
        // (VLOOKUP(-1, 0.5, 2) is #REF!, not #N/A). Checking only inside the
        // match loop let a miss answer #N/A first.
        if (matrix.length > 0 && colIndex > matrix[0].length) throw new Error(ErrorCodes.REF);
        
        // Find matching row
        for (const row of matrix) {                if (lookupEquals(row[0], lookupValue, !rangeLookup)) {
                if (colIndex > row.length) throw new Error(ErrorCodes.REF);
                return row[colIndex - 1];
            }
        }
        
        // Approximate match (sorted ascending): the last key that is still
        // <= the lookup value. A text lookup value has no numeric match, and a
        // text key cannot be ordered, so both are skipped rather than letting
        // the coercion's #VALUE! escape as the whole formula's answer.
        if (rangeLookup) {
            let target;
            try {
                target = toNumber(lookupValue);
            } catch {
                throw new Error(ErrorCodes.NA);
            }
            let bestRow = null;
            for (const row of matrix) {
                const key = row[0];
                if (key === null || key === undefined || key === '') continue;
                let keyNumber;
                try {
                    keyNumber = toNumber(key);
                } catch {
                    continue;
                }
                if (keyNumber <= target) {
                    bestRow = row;
                } else {
                    break;
                }
            }
            if (bestRow) {
                if (colIndex > bestRow.length) throw new Error(ErrorCodes.REF);
                return bestRow[colIndex - 1];
            }
        }
        
        throw new Error(ErrorCodes.NA);
    },
    
    /**
     * HLOOKUP(lookup_value, table_array, row_index_num, [range_lookup])
     */
    HLOOKUP: (args, _ctx) => {
        if (args.length < 3 || args.length > 4) throw new Error(ErrorCodes.VALUE);
        
        // Index first, then the lookup value slot, the same order as VLOOKUP
        // and the server engine: a bad index is #VALUE! before a bad lookup
        // value, and the range's error cell propagates before the index is
        // checked against the table height. The index truncates toward zero,
        // like the server's ``int(...)``.
        const rowIndex = Math.trunc(toNumber(args[2]));
        if (rowIndex < 1) throw new Error(ErrorCodes.VALUE);
        
        const lookupValue = scalarize(args[0]);
        const table = Array.isArray(args[1]) ? args[1] : [args[1]];
        const rangeLookup = args.length === 4 ? truthy(args[3]) : true;
        
        // Convert to 2D array
        const matrix = Array.isArray(table[0]) ? table : [table];
        
        if (matrix.length === 0 || matrix[0].length === 0) throw new Error(ErrorCodes.NA);
        // A row_index_num past the bottom of the table is #REF!, as Excel (and
        // the server engine) report it; without this the approximate scan
        // indexed past the matrix and surfaced as #VALUE!.
        if (rowIndex > matrix.length) throw new Error(ErrorCodes.REF);
        
        // Find matching column
        for (let col = 0; col < matrix[0].length; col++) {                if (lookupEquals(matrix[0][col], lookupValue, !rangeLookup)) {
                if (rowIndex > matrix.length) throw new Error(ErrorCodes.REF);
                return matrix[rowIndex - 1][col];
            }
        }
        
        // Approximate match (sorted ascending): the last key that is still
        // <= the lookup value, skipping keys that cannot be ordered.
        if (rangeLookup) {
            let target;
            try {
                target = toNumber(lookupValue);
            } catch {
                throw new Error(ErrorCodes.NA);
            }
            const keyRow = matrix[0];
            let best = null;
            for (let col = 0; col < keyRow.length; col++) {
                const key = keyRow[col];
                if (key === null || key === undefined || key === '') continue;
                let keyNumber;
                try {
                    keyNumber = toNumber(key);
                } catch {
                    continue;
                }
                if (keyNumber <= target) {
                    best = matrix[rowIndex - 1][col];
                } else {
                    break;
                }
            }
            if (best !== null) return best;
        }
        
        throw new Error(ErrorCodes.NA);
    },
    
    /**
     * INDEX(array, row_num, [col_num])
     *
     * A 0 in either position means "every one of them", so INDEX(A1:C3, 0, 2)
     * answers the whole second column (which SUM() can then add up) and
     * INDEX(A1:C3, 0, 0) the whole block. An offset arrives truncated, as
     * Excel truncates it, and a negative one is #VALUE!.
     */
    INDEX: (args, _ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        // A range arrives row-major; a flat row (a one-row OFFSET) is one row
        // of the block; anything else is a 1x1 block.
        const block = Array.isArray(args[0]) ? args[0] : [args[0]];
        const matrix = block.length > 0 && Array.isArray(block[0]) ? block : [block];
        
        const rowNum = Math.trunc(toNumber(args[1]));
        const colNum = args.length === 3 ? Math.trunc(toNumber(args[2])) : 1;
        
        if (rowNum < 0 || colNum < 0) throw new Error(ErrorCodes.VALUE);
        if (rowNum > matrix.length || colNum > matrix[0].length) {
            throw new Error(ErrorCodes.REF);
        }
        
        const rows = rowNum === 0 ? matrix : [matrix[rowNum - 1]];
        return collapseBlock(rows.map(row => (colNum === 0 ? row : [row[colNum - 1]])));
    },
    
    /**
     * MATCH(lookup_value, lookup_array, [match_type])
     */
    MATCH: (args, _ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const lookupValue = args[0];
        const array = lookupVector(args[1]);
        // Truncate toward zero, mirroring the server engine's
        // ``int(_to_number(...))``: a fractional type must land on 0, 1 or -1
        // (MATCH(1, 1, 0.5) is the exact match 1, not a fall-through to #N/A).
        const matchType = args.length === 3 ? Math.trunc(toNumber(args[2])) : 1;
        
        if (matchType === 0) {
            // Exact match, through the same key comparison every other lookup
            // uses: a strict `===` answered #N/A for MATCH(5, {"5"}, 0) and
            // for a key that differed only in case, where Excel (and the
            // server engine) match.
            for (let i = 0; i < array.length; i++) {
                if (lookupEquals(array[i], lookupValue, true)) {
                    return i + 1;
                }
            }
        } else if (matchType === 1) {
            // Sorted ascending, so the answer is the last entry that is <= the
            // lookup value: one before the first entry that is greater.
            // Entries are ordered the way Excel orders types (number, then
            // text, then logicals) rather than coerced with toNumber, which
            // threw #VALUE! the moment a vector held any text.
            for (let i = 0; i < array.length; i++) {
                if (compareValues(array[i], lookupValue) > 0) {
                    if (i === 0) throw new Error(ErrorCodes.NA);
                    return i;
                }
            }
            return array.length;
        } else if (matchType === -1) {
            // Sorted descending, the mirror image of type 1.
            for (let i = 0; i < array.length; i++) {
                if (compareValues(array[i], lookupValue) < 0) {
                    if (i === 0) throw new Error(ErrorCodes.NA);
                    return i;
                }
            }
            return array.length;
        }
        
        throw new Error(ErrorCodes.NA);
    },
    
    /**
     * INDIRECT(ref_text, [a1])
     */
    INDIRECT: (args, ctx) => {
        if (args.length < 1 || args.length > 2) throw new Error(ErrorCodes.VALUE);
        
        const refText = toText(args[0]);
        
        try {
            const { sheet, row, col } = parseCellRef(refText, ctx.evaluator.namedRanges);
            const cell = ctx.resolver(sheet, row, col);
            
            if (!cell) return null;
            if (cell.formula) {
                // Share the caller's `seen`/`depth` so a self-referential
                // INDIRECT (A1 = INDIRECT("A1")) is caught by the cycle/depth
                // guard rather than recursing until the stack overflows.
                return ctx.evaluator.readFormulaCell(sheet, row, col, cell, ctx.resolver, ctx.seen, ctx.depth + 1);
            }
            return cell.value;
        } catch (error) {
            throw new Error(ErrorCodes.REF, { cause: error });
        }
    },
    
    /**
     * OFFSET(reference, rows, cols, [height], [width])
     */
    OFFSET: (args, ctx) => {
        // OFFSET is evaluated lazily so the reference argument is the raw
        // AST node (a cell reference must not be dereferenced to a value
        // before the offset is applied). The other arguments evaluate
        // normally via ctx.evalArg.
        if (ctx.lazy) {
            const raw = ctx.rawArgs || [];
            if (raw.length < 3 || raw.length > 5) throw new Error(ErrorCodes.VALUE);
            const refNode = raw[0];
            if (!refNode || (refNode.type !== 'cell_ref' && refNode.type !== 'range_ref')) {
                throw new Error(ErrorCodes.VALUE);
            }
            // Ranges anchor at their top-left cell ("A1:B2" -> "A1"). The
            // tokenizer gives RANGE_REF a value string, but the parser's
            // colon operator can also produce a RANGE_REF whose children are
            // the start/end CELL_REFs - fall back to the first child then.
            let ref;
            if (refNode.value && typeof refNode.value === 'string') {
                ref = refNode.value.split(':')[0];
            } else {
                const first = (refNode.children || []).find(c => c && c.type === 'cell_ref');
                if (!first) throw new Error(ErrorCodes.VALUE);
                ref = String(first.value);
            }
            let anchor;
            try {
                anchor = parseCellRef(ref, ctx.evaluator.namedRanges);
            } catch {
                throw new Error(ErrorCodes.REF);
            }
            const { sheet, row, col } = anchor;
            // The offsets are read lazily, so the evaluator's eager error
            // propagation never sees them: an error operand has to be
            // propagated here, the way the server checks each one for an
            // error before coercing. Without this OFFSET(A5, A5, A5) coerced
            // the error text and answered #VALUE! where the server answers
            // #DIV/0!.
            const scalar = (node) => {
                const value = ctx.evalArg(node);
                if (isError(value)) throw new Error(value);
                return toNumber(value);
            };
            // Truncate toward zero, as the server engine's ``int(_to_number())``
            // does: a fractional offset indexes a cell, so a raw 0.5 read a
            // fractional coordinate the resolver had no cell for and answered
            // blank where the server reads the anchor cell.
            const rowOffset = Math.trunc(scalar(raw[1]));
            const colOffset = Math.trunc(scalar(raw[2]));
            // An omitted height/width defaults to the *shape of the anchor
            // range*, not to 1: OFFSET(A1:B2, 0, 0) is the whole two-by-two
            // block, as Excel and the server engine both report.
            const shape = refNode.type === 'range_ref'
                ? anchorShape(refNode, row, col, ctx.evaluator.namedRanges)
                : { height: 1, width: 1 };
            const height = raw.length >= 4 ? scalar(raw[3]) : shape.height;
            const width = raw.length === 5 ? scalar(raw[4]) : shape.width;
            if (!(height >= 1) || !(width >= 1)) throw new Error(ErrorCodes.REF);
            return offsetRead(ctx, sheet, row, col, rowOffset, colOffset, height, width);
        }
        
        // Eager fallback (e.g. invoked through LET/LAMBDA closures): the
        // reference arrives as a resolved string like "A1".
        if (args.length < 3 || args.length > 5) throw new Error(ErrorCodes.VALUE);
        const ref = String(args[0]).split(':')[0];
        let eagerAnchor;
        try {
            eagerAnchor = parseCellRef(ref, ctx.evaluator.namedRanges);
        } catch {
            throw new Error(ErrorCodes.REF);
        }
        const { sheet, row, col } = eagerAnchor;
        const rowOffset = Math.trunc(toNumber(args[1]));
        const colOffset = Math.trunc(toNumber(args[2]));
        const height = args.length >= 4 ? toNumber(args[3]) : 1;
        const width = args.length === 5 ? toNumber(args[4]) : 1;
        if (!(height >= 1) || !(width >= 1)) throw new Error(ErrorCodes.REF);
        return offsetRead(ctx, sheet, row, col, rowOffset, colOffset, height, width);
    },
    
    /**
     * LOOKUP(lookup_value, lookup_vector, [result_vector])
     * Approximate match: returns the entry whose lookup value is the largest
     * value that is still <= lookup_value (vectors are assumed sorted
     * ascending, matching Excel). Returns the last vector entry when the
     * lookup value is larger than everything.
     */
    LOOKUP: (args, _ctx) => {
        if (args.length < 2 || args.length > 3) throw new Error(ErrorCodes.VALUE);
        
        const lookupValue = args[0];
        const search = lookupVector(args[1]);
        const results = args.length === 3 ? lookupVector(args[2]) : search;
        
        // Sorted ascending, so the answer is the last entry that is <= the
        // lookup value and the scan can stop at the first entry that is
        // greater. Entries are ranked the way Excel orders types, which is
        // what a text vector needs: toNumber threw #VALUE! on every entry.
        let matchIdx = -1;
        for (let i = 0; i < search.length; i++) {
            if (compareValues(search[i], lookupValue) <= 0) matchIdx = i;
            else break;
        }
        
        // Nothing in the vector is <= the lookup value, so there is no match.
        // This used to fall back to the last result entry, answering 3 for
        // LOOKUP(0, A1:A3) over 1,2,3 where every spreadsheet says #N/A.
        if (matchIdx < 0 || matchIdx >= results.length) {
            throw new Error(ErrorCodes.NA);
        }
        return results[matchIdx];
    },
    
    /**
     * XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found],
     *         [match_mode], [search_mode])
     *
     * match_mode: 0 exact (default), -1 exact or next smaller,
     *             1 exact or next larger, 2 wildcard (* and ?).
     * search_mode: 1 first-to-last (default), -1 last-to-first,
     *              2 binary ascending, -2 binary descending.
     *
     * The exact forms compare the way `=` does -- text case-insensitively
     * with numeric text matching its number (`lookupEquals`) -- and the
     * approximate forms rank types the way Excel sorts them (`compareValues`),
     * so text orders too. The binary modes scan linearly in the same
     * direction here: on sorted data the answers agree.
     *
     * Returns a single value for a 1-column return array, or the whole
     * matching row when return_array spans multiple columns.
     */
    XLOOKUP: (args, ctx = {}) => {
        const raw = ctx.lazy ? ctx.rawArgs : null;
        const count = raw ? raw.length : args.length;
        if (count < 3 || count > 6) throw new Error(ErrorCodes.VALUE);

        const evalOne = (node) => ctx.evalArg(node);
        const lookupValue = raw ? evalOne(raw[0]) : args[0];
        if (isError(lookupValue)) throw new Error(lookupValue);
        // A *computed* scalar error in either array argument propagates eagerly,
        // the way every other lookup reads its array (VLOOKUP/HLOOKUP/MATCH/
        // LOOKUP and INDEX all answer the error). A plain reference is the
        // exception -- its error is a cell, so it stays a value and the scan
        // simply fails to match, which keeps XLOOKUP(2, A1:A5, A1:A5) and
        // XLOOKUP(A1, A5, A1:A5) agreeing with the server. Without this a
        // computed error became a 1x1 vector that matched nothing, so
        // XLOOKUP(1, SUM(A1:A5), 1) answered #N/A where Excel -- and the server
        // engine -- answer #DIV/0!.
        // Unary plus is the identity, so `+A5` is the same cell as `A5` (the
        // server's parser folds it away before the lookup ever sees it).
        const isReference = (node) => {
            let current = node;
            while (current && current.type === 'unary_op' && current.value === '+') {
                current = current.children && current.children[0];
            }
            return current != null
                && (current.type === 'cell_ref' || current.type === 'range_ref');
        };
        // Read the lookup array -- and answer its error -- *before* evaluating
        // the return array. The server reads the two blocks in this order and
        // returns the first error, so a later argument that *raises* must not
        // pre-empt the lookup array's error: with both arrays evaluated first,
        // XLOOKUP(0, 1/0, LCM(-1, 1)) answered the return array's #NUM! where
        // Excel -- and the server -- answer the lookup array's #DIV/0!.
        const lookupArg = raw ? evalOne(raw[1]) : args[1];
        if (isError(lookupArg) && !isReference(raw && raw[1])) throw new Error(lookupArg);
        const returnArg = raw ? evalOne(raw[2]) : args[2];
        if (isError(returnArg) && !isReference(raw && raw[2])) throw new Error(returnArg);

        const toMatrix = (value) =>
            Array.isArray(value) && Array.isArray(value[0]) ? value : [flattenRange(value)];
        const lookupMatrix = toMatrix(lookupArg);
        const returnMatrix = toMatrix(returnArg);

        let matchMode = 0;
        if (count >= 5) {
            const modeValue = raw ? evalOne(raw[4]) : args[4];
            if (isError(modeValue)) throw new Error(modeValue);
            matchMode = Math.trunc(toNumber(modeValue));
        }
        let searchMode = 1;
        if (count === 6) {
            const searchValue = raw ? evalOne(raw[5]) : args[5];
            if (isError(searchValue)) throw new Error(searchValue);
            searchMode = Math.trunc(toNumber(searchValue));
        }
        if (![0, -1, 1, 2].includes(matchMode)) throw new Error(ErrorCodes.VALUE);
        if (![1, -1, 2, -2].includes(searchMode)) throw new Error(ErrorCodes.VALUE);

        // A single row is a horizontal vector; anything taller is searched
        // by its first column, the way VLOOKUP keys on the first column.
        const lookupVector = lookupMatrix.length === 1
            ? [...lookupMatrix[0]]
            : lookupMatrix.map((row) => (Array.isArray(row) ? row[0] : row));

        // The return block answers row-wise when it has one row per lookup
        // entry, and column-wise when both blocks are a single row of the
        // same length (the horizontal form).
        let columnWise = false;
        let returnRows;
        if (returnMatrix.length === lookupVector.length) {
            returnRows = returnMatrix;
        } else if (
            lookupMatrix.length === 1 &&
            returnMatrix.length === 1 &&
            returnMatrix[0].length === lookupVector.length
        ) {
            columnWise = true;
            returnRows = [returnMatrix[0]];
        } else {
            throw new Error(ErrorCodes.VALUE);
        }

        // Linear scan respecting search direction.
        const indices = [];
        if (searchMode === -1 || searchMode === -2) {
            for (let i = lookupVector.length - 1; i >= 0; i--) indices.push(i);
        } else {
            for (let i = 0; i < lookupVector.length; i++) indices.push(i);
        }

        // The approximate modes answer the *closest* value on the right
        // side -- the smallest entry ranked at or above the lookup for mode
        // 1, the largest at or below it for mode -1 -- rather than the first
        // entry the scan crosses. Ties keep the first entry in search order.
        let matchedIndex = -1;
        let bestProbe;
        for (const i of indices) {
            const probe = lookupVector[i];
            if (matchMode === 0) {
                if (lookupEquals(probe, lookupValue)) { matchedIndex = i; break; }
            } else if (matchMode === 2) {
                if (lookupEquals(probe, lookupValue, true)) { matchedIndex = i; break; }
            } else if (matchMode === 1) {
                if (compareValues(probe, lookupValue) >= 0 &&
                    (matchedIndex === -1 || compareValues(probe, bestProbe) < 0)) {
                    matchedIndex = i;
                    bestProbe = probe;
                }
            } else if (matchMode === -1) {
                if (compareValues(probe, lookupValue) <= 0 &&
                    (matchedIndex === -1 || compareValues(probe, bestProbe) > 0)) {
                    matchedIndex = i;
                    bestProbe = probe;
                }
            }
        }

        if (matchedIndex === -1) {
            // if_not_found evaluates only on a miss, so a failing fallback
            // never poisons a hit.
            if (count >= 4) {
                const fallback = raw ? evalOne(raw[3]) : args[3];
                if (isError(fallback)) throw new Error(fallback);
                // if_not_found is a scalar slot, so a multi-cell range reads
                // through the pooled rule -- #VALUE! -- rather than returning
                // the matrix the raw evaluation produced. The server evaluates
                // the same argument with _eval and answers #VALUE! for it.
                return scalarize(fallback);
            }
            throw new Error(ErrorCodes.NA);
        }

        if (columnWise) return returnRows[0][matchedIndex];
        const resultRow = returnRows[matchedIndex];
        if (resultRow.length === 1) return resultRow[0];
        return resultRow;
    }
};
