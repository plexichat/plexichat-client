/**
 * Pure PlexiSum what-if data table helpers.
 *
 * A data table re-evaluates a single formula while substituting different
 * values for one or two input cells, producing the row/column grid Excel
 * calls a "data table" (Data ▸ What-If Analysis ▸ Data Table). The heavy
 * lifting (actually evaluating the formula) is delegated to a caller-supplied
 * `evaluate` function, keeping this module pure and unit-testable.
 */

const MAX_INPUT_VALUES = 1000;

function normalizeValues(values) {
    if (!Array.isArray(values)) return null;
    if (values.length === 0 || values.length > MAX_INPUT_VALUES) return null;
    return values.map((value) => Number(value));
}

/**
 * One-variable data table.
 *
 * @param {Object} options
 * @param {string} options.formula - the formula text (without leading '=')
 * @param {string} options.inputCell - the single input cell address (e.g. "B1")
 * @param {Array<number>} options.values - input values to substitute
 * @param {(value:number)=>number} options.evaluate - returns the formula result
 *   for a given substituted input value
 * @returns {{error?:string, headers?:string[], rows?:Array<Array<number|string>>}}
 */
export function oneVariableDataTable({ formula, inputCell, values, evaluate }) {
    if (typeof evaluate !== 'function') return { error: 'Data table requires an evaluate function.' };
    if (!formula || typeof formula !== 'string') return { error: 'Data table requires a formula cell.' };
    const input = String(inputCell || '').trim();
    if (!input) return { error: 'Data table requires an input cell.' };
    const normalized = normalizeValues(values);
    if (!normalized) return { error: 'Data table needs between 1 and 1000 input values.' };

    const rows = normalized.map((value) => {
        const result = evaluate(value);
        const num = Number(result);
        return [value, Number.isFinite(num) ? num : result];
    });
    return { headers: [input, `=${formula}`], rows };
}

/**
 * Two-variable data table: row input varies across columns, column input
 * varies down rows. The first (corner) cell is the formula; each cell is
 * formula(rowValue, columnValue).
 *
 * @param {Object} options
 * @param {string} options.formula
 * @param {string} options.rowInput - input cell substituted with rowValues
 * @param {Array<number>} options.rowValues - values across the top row
 * @param {string} options.columnInput - input cell substituted with columnValues
 * @param {Array<number>} options.columnValues - values down the first column
 * @param {(rowValue:number, columnValue:number)=>number} options.evaluate
 * @returns {{error?:string, headers?:string[], rows?:Array<Array<number|string>>}}
 */
export function twoVariableDataTable({ formula, rowInput, rowValues, columnInput, columnValues, evaluate }) {
    if (typeof evaluate !== 'function') return { error: 'Data table requires an evaluate function.' };
    if (!formula || typeof formula !== 'string') return { error: 'Data table requires a formula cell.' };
    const rows = normalizeValues(rowValues);
    const cols = normalizeValues(columnValues);
    if (!rows || !cols) return { error: 'Data table needs 1-1000 values for each input.' };

    const header = [`=${formula}`, ...cols.map((value) => String(value))];
    const body = rows.map((rowValue) => {
        return [String(rowValue), ...cols.map((columnValue) => {
            const result = evaluate(rowValue, columnValue);
            const num = Number(result);
            return Number.isFinite(num) ? num : result;
        })];
    });
    return { headers: header, rows: body };
}

/**
 * Parse a comma/newline/tab separated list of numeric input values from free
 * text (used by the workspace's textarea input).
 * @param {string} text
 * @returns {Array<number>}
 */
export function parseValueList(text) {
    const tokens = String(text == null ? '' : text)
        .split(/[\s,;]+/)
        .map((token) => token.trim())
        .filter((token) => token.length > 0);
    const values = [];
    for (const token of tokens) {
        const value = Number(token);
        if (Number.isFinite(value)) values.push(value);
    }
    return values;
}
