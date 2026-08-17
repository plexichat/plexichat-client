/**
 * Pure PlexiSum presets & scenarios helpers.
 *
 * Cell-style presets, named-range mapping, and what-if scenario validation are
 * implemented here so they can be unit-tested without a DOM. The workspace
 * wires these into the feature store (named ranges and scenarios persist as
 * generic features) and the format bar (style presets).
 */

export const STYLE_PRESETS = {
    Header: { bold: true, fill: { color: '#6366f1' }, color: '#ffffff', align: 'center' },
    Accent: { bold: true, color: '#6366f1' },
    Currency: { align: 'right', color: '#16a34a' },
    Percent: { align: 'right' },
    Good: { fill: { color: '#16a34a' }, color: '#ffffff', bold: true },
    Warning: { fill: { color: '#f59e0b' }, color: '#1f2937', bold: true },
    Bad: { fill: { color: '#dc2626' }, color: '#ffffff', bold: true },
    Neutral: { fill: { color: '#64748b' }, color: '#ffffff' },
    Title: { bold: true, fontSize: 18, align: 'center' },
    Subtitle: { italic: true, color: '#64748b' },
};

const NAMED_RANGE_RE = /^[A-Za-z_][A-Za-z0-9_.]*$/;

/**
 * Validate and normalize a named-range definition.
 * @param {string} name
 * @param {string} range - e.g. "A1:B10" or "Sheet1!A1:B10".
 * @returns {{error?: string, name?: string, range?: string}}
 */
export function validateNamedRange(name, range) {
    const trimmed = String(name == null ? '' : name).trim();
    const rangeText = String(range == null ? '' : range).trim();
    if (!NAMED_RANGE_RE.test(trimmed)) {
        return { error: 'Names must start with a letter and contain only letters, numbers, dots, and underscores.' };
    }
    if (!/^(['A-Za-z_][^!]*!)?\$?[A-Za-z]+\$?\d+(:\$?[A-Za-z]+\$?\d+)?$/.test(rangeText)) {
        return { error: 'Range must look like A1 or A1:B10.' };
    }
    return { name: trimmed.toUpperCase(), range: rangeText };
}

/**
 * Convert a list of named-range features into the evaluator's lookup map.
 * @param {Array<{definition?: {name?: string, range?: string}}>} features
 * @returns {Object} map of UPPERCASE name -> range text.
 */
export function namedRangesFromFeatures(features) {
    const map = {};
    for (const feature of features || []) {
        const def = feature?.definition || {};
        const name = String(def.name || '').trim().toUpperCase();
        const range = String(def.range || '').trim();
        if (name && range) map[name] = range;
    }
    return map;
}

/**
 * Validate and normalize a what-if scenario definition.
 * @param {string} name
 * @param {Array} cells - [{row, column, value}]
 * @returns {{error?: string, name?: string, cells?: Array}}
 */
export function validateScenario(name, cells) {
    const trimmed = String(name == null ? '' : name).trim();
    if (!trimmed) return { error: 'Scenario name is required.' };
    if (!Array.isArray(cells) || cells.length === 0) {
        return { error: 'A scenario needs at least one cell.' };
    }
    if (cells.length > 5000) return { error: 'Scenario too large (max 5000 cells).' };
    const normalized = [];
    for (const cell of cells) {
        const row = Number(cell?.row);
        const column = Number(cell?.column);
        if (!Number.isInteger(row) || !Number.isInteger(column) || row < 0 || column < 0) {
            return { error: 'Scenario cells must have valid row/column indices.' };
        }
        normalized.push({ row, column, value: cell?.value ?? null });
    }
    return { name: trimmed, cells: normalized };
}

/**
 * Build a printable text grid (HTML-safe) from a 2D data array.
 * @param {Array<Array>} grid
 * @returns {string} plain text with tab-separated columns.
 */
export function gridToText(grid) {
    return (grid || [])
        .map((row) => (row || []).map((v) => (v == null ? '' : String(v))).join('\t'))
        .join('\n');
}
