/**
 * Sheet coordinates, keys and raw value formatting shared by the PlexiSum
 * editor phases (local viewer, workspace, launcher importers).
 */

export const MAX_ROWS = 500;

export const MAX_COLUMNS = 52;

// Matches ClientFormulaRuntime's packed numeric key convention (row*16384+col).
export const KEY_COLUMNS = 16384;

export function columnLabel(index) {
    let label = '';
    let value = index + 1;
    while (value > 0) {
        const remainder = (value - 1) % 26;
        label = String.fromCharCode(65 + remainder) + label;
        value = Math.floor((value - 1) / 26);
    }
    return label;
}

export function cellKey(row, column) {
    return row * KEY_COLUMNS + column;
}

export function decodeCellKey(key) {
    return { row: Math.floor(key / KEY_COLUMNS), col: key % KEY_COLUMNS };
}

export function cellAddress(row, column) {
    return `${columnLabel(column)}${row + 1}`;
}

/** Classify raw input, mirroring the server workspace editor. */
export function parseEntry(raw) {
    const text = String(raw ?? '');
    if (text === '') return { clear: true };
    if (text.startsWith('=') && text.length > 1) {
        return { value_type: 'formula', value: text.slice(1) };
    }
    if (text === 'TRUE') return { value_type: 'boolean', value: true };
    if (text === 'FALSE') return { value_type: 'boolean', value: false };
    if (/^-?\d+(\.\d+)?$/.test(text)) {
        return { value_type: 'number', value: Number(text) };
    }
    return { value_type: 'text', value: text };
}

/** The raw (formula-bar) representation of a cell, used to seed editors. */
export function rawCellText(cell) {
    if (!cell) return '';
    if (cell.value_type === 'formula') return `=${cell.formula || ''}`;
    if (cell.value == null) return '';
    return typeof cell.value === 'boolean' ? (cell.value ? 'TRUE' : 'FALSE') : String(cell.value);
}

/**
 * Split one TSV row into cells, honoring Excel-style double-quoted cells
 * (quotes around cells containing tabs, doubled quotes inside).
 * @param {string} line
 * @returns {string[]}
 */
export function splitTsvRow(line) {
    const cells = [];
    let current = '';
    let inQuotes = false;
    const source = String(line ?? '');
    for (let i = 0; i < source.length; i += 1) {
        const ch = source[i];
        if (inQuotes) {
            if (ch === '"') {
                if (source[i + 1] === '"') {
                    current += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                current += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === '\t') {
            cells.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    cells.push(current);
    return cells;
}

/**
 * Parse a spreadsheet clipboard payload (TSV: rows on \n, columns on \t)
 * into a 2D grid of strings.
 * @param {string} [text]
 * @returns {string[][]}
 */
export function parseClipboardGrid(text) {
    const value = String(text ?? '');
    if (value === '') return [];
    const rows = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    return rows.map((row) => splitTsvRow(row));
}

/** True when a local workbook carries a real server workbook id to merge into. */
export function isLinkedWorkbookId(id) {
    const value = String(id ?? '');
    return value.length > 0 && value !== 'local' && /^\d+$/.test(value);
}
