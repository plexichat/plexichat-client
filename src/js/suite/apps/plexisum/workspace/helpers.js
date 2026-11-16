/**
 * Value classification, display formatting and icon helpers shared by every
 * PlexiSum workspace phase. Coordinate helpers are re-exported from the
 * sheet-coords module so the local viewer and the workspace agree on keys.
 */
import { cellAddress, columnLabel } from '../sheet-coords.js';

export { cellAddress, columnLabel };

export const DEFAULT_ROWS = 50;

export const DEFAULT_COLUMNS = 12;

// The grid is unbounded: rows/columns grow on demand up to the server's
// viewport cell budget (MAX_VIEWPORT_CELLS). These caps only prevent a
// single request from exceeding the server's read limit, not the overall
// sheet size.
export const MAX_ROWS = 1_000_000;

export const MAX_COLUMNS = 16_384;

/** Clamp an index to [min, max]; NaN/Infinity resolve to `min`. */
export function clampIndex(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min;
    return Math.max(min, Math.min(max, number));
}

export function parseCellAddress(address) {
    const match = /^([A-Z]+)([0-9]+)$/i.exec(String(address || '').trim());
    if (!match) return null;
    let column = 0;
    for (const char of match[1].toUpperCase()) {
        column = column * 26 + (char.charCodeAt(0) - 64);
    }
    return { row: Number(match[2]) - 1, column: column - 1 };
}

/**
 * Extend a source row/column into `count` new values using spreadsheet fill
 * rules: constants repeat, numbers continue arithmetically, trailing numbers
 * in text increment, and everything else cycles.
 */
export function buildFillSeries(values, count) {
    const total = Math.max(0, Number(count) || 0);
    const result = [];
    const list = Array.isArray(values) ? values : [];
    if (!total) return result;
    if (!list.length) {
        for (let i = 0; i < total; i += 1) result.push('');
        return result;
    }
    const numeric = list.every((value) => typeof value === 'number' && Number.isFinite(value));
    if (numeric) {
        if (list.length === 1) {
            for (let i = 0; i < total; i += 1) result.push(list[0]);
            return result;
        }
        const step = list[list.length - 1] - list[list.length - 2];
        let current = list[list.length - 1];
        for (let i = 0; i < total; i += 1) {
            current += step;
            result.push(step ? Number(current.toFixed(10)) : current);
        }
        return result;
    }
    const tail = /^(.*?)(\d+)$/.exec(String(list[list.length - 1]));
    if (tail && list.length >= 2) {
        const prev = /^(.*?)(\d+)$/.exec(String(list[list.length - 2]));
        if (prev && prev[1] === tail[1]) {
            const step = Number(tail[2]) - Number(prev[2]);
            let current = Number(tail[2]);
            for (let i = 0; i < total; i += 1) {
                current += step;
                result.push(`${tail[1]}${current}`);
            }
            return result;
        }
    }
    for (let i = 0; i < total; i += 1) result.push(list[i % list.length]);
    return result;
}

/**
 * Compute the slice of an unbounded (1,000,000-row) grid that should exist in
 * the DOM. Overscan keeps a buffer of rows above and below the viewport so a
 * short scroll never exposes an empty accessibility tree.
 */
export function computeVisibleWindow({
    scrollTop = 0,
    viewportHeight = 600,
    rowHeight = 24,
    totalRows = MAX_ROWS,
    overscan = 8,
} = {}) {
    const height = Math.max(1, Number(rowHeight) || 1);
    const total = Math.max(1, Math.floor(Number(totalRows) || 1));
    const top = Math.max(0, Number(scrollTop) || 0);
    const view = Math.max(1, Number(viewportHeight) || 1);
    const pad = Math.max(0, Number(overscan) || 0);
    const firstVisible = Math.floor(top / height);
    const lastVisible = Math.ceil((top + view) / height);
    const startRow = Math.max(0, firstVisible - pad);
    const endRow = Math.min(total - 1, lastVisible + pad);
    return {
        startRow,
        endRow,
        count: Math.max(0, endRow - startRow + 1),
        totalRows: total,
        rowHeight: height,
        offsetY: startRow * height,
    };
}

export function formatDisplay(value) {
    if (value == null) return '';
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    return String(value);
}

export function displayValue(cell) {
    if (!cell) return '';
    if (cell.value_type === 'blank' && cell.value == null) return '';
    if (cell.value_type === 'formula') {
        // Formula cells render their computed value. The client-side formula
        // runtime provides it locally for instant feedback; the server-computed
        // value (from viewport reads) is used when available. The raw formula
        // text is only a fallback so offline/slow paths stay useful.
        if (cell.computed !== undefined && cell.computed !== null) {
            return formatDisplay(cell.computed);
        }
        return cell.formula ? `=${cell.formula}` : '';
    }
    return formatDisplay(cell.value);
}

export function classifyValue(raw) {
    const text = String(raw);
    if (text === '') return { value_type: 'blank', value: null };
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

export function createIcon(name, className = '') {
    const element = document.createElement('i');
    element.className = `ph ph-${String(name).replace(/^ph-/, '')}${className ? ` ${className}` : ''}`;
    element.setAttribute('aria-hidden', 'true');
    return element;
}

export function newOperationId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
export const FILTER_OPERATORS = [
        { value: 'eq', label: 'equals', needsValue: true },
        { value: 'neq', label: 'does not equal', needsValue: true },
        { value: 'gt', label: 'greater than', needsValue: true },
        { value: 'gte', label: 'greater than or equal', needsValue: true },
        { value: 'lt', label: 'less than', needsValue: true },
        { value: 'lte', label: 'less than or equal', needsValue: true },
        { value: 'contains', label: 'contains', needsValue: true },
        { value: 'not_contains', label: 'does not contain', needsValue: true },
        { value: 'is_empty', label: 'is empty', needsValue: false },
        { value: 'is_not_empty', label: 'is not empty', needsValue: false },
    ];

