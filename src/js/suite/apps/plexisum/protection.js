/**
 * Pure PlexiSum range-protection helpers.
 *
 * Extracted from the workspace so the read-only enforcement logic can be
 * unit-tested without a DOM. Ranges use the same half-open [start, end)
 * convention the server stores (row_end/column_end are exclusive).
 */

/**
 * @param {number} row
 * @param {number} column
 * @param {Array<{row_start?:number,row_end?:number,column_start?:number,column_end?:number,permission?:string}>} ranges
 * @returns {boolean} true when the cell falls inside any read_only range
 */
export function cellInReadOnlyRanges(row, column, ranges) {
    if (!Array.isArray(ranges) || ranges.length === 0) return false;
    const r = Number(row);
    const c = Number(column);
    for (const range of ranges) {
        if (!range || range.permission === 'editable') continue;
        const rowStart = Number(range.row_start);
        const rowEnd = Number(range.row_end);
        const columnStart = Number(range.column_start);
        const columnEnd = Number(range.column_end);
        if (
            r >= rowStart && r < rowEnd
            && c >= columnStart && c < columnEnd
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Detect a full-sheet protection range (0..maxRows / 0..maxColumns read_only).
 * @param {Object} range
 * @param {number} maxRows
 * @param {number} maxColumns
 * @returns {boolean}
 */
export function isFullSheetProtection(range, maxRows, maxColumns) {
    if (!range || range.permission === 'editable') return false;
    return Number(range.row_start) === 0
        && Number(range.column_start) === 0
        && Number(range.row_end) >= maxRows
        && Number(range.column_end) >= maxColumns;
}

/**
 * @param {Array} ranges
 * @param {number} maxRows
 * @param {number} maxColumns
 * @returns {boolean} true when the ranges contain a full-sheet protection
 */
export function isSheetProtected(ranges, maxRows, maxColumns) {
    return (Array.isArray(ranges) ? ranges : []).some((range) =>
        isFullSheetProtection(range, maxRows, maxColumns),
    );
}
