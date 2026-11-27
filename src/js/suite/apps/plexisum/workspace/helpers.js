/**
 * Value classification, display formatting and icon helpers shared by every
 * PlexiSum workspace phase. Coordinate helpers are re-exported from the
 * sheet-coords module so the local viewer and the workspace agree on keys.
 */
import { cellAddress, columnLabel } from '../sheet-coords.js';
import { escapeHtml } from '../../../../ui/sanitize.js';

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

// ── Fill-handle series detection ───────────────────────────────────────────
// Dates and relative formula references need richer rules than the numeric /
// trailing-number / cycle fallbacks below. Both are detected from the seed
// values; the fill direction only supplies a default step for a single seed.
const DAY_MS = 86_400_000;

const DIRECTION_DELTA = {
    down: { row: 1, column: 0 },
    up: { row: -1, column: 0 },
    right: { row: 0, column: 1 },
    left: { row: 0, column: -1 },
};

const DATE_FORMATS = [
    { pattern: /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/, order: 'ymd' },
    { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: 'mdy' },
];

/** Parse an ISO (YYYY-MM-DD) or US (M/D/YYYY) date into a UTC timestamp. */
function parseFillDate(text) {
    const value = String(text ?? '').trim();
    for (const format of DATE_FORMATS) {
        const match = format.pattern.exec(value);
        if (!match) continue;
        const year = Number(format.order === 'ymd' ? match[1] : match[3]);
        const month = Number(format.order === 'ymd' ? match[3] : match[1]);
        const day = Number(format.order === 'ymd' ? match[4] : match[2]);
        if (month < 1 || month > 12 || day < 1 || day > 31) return null;
        const stamp = Date.UTC(year, month - 1, day);
        const check = new Date(stamp);
        // Reject overflow dates (e.g. 2024-02-31) via a round-trip check.
        if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
        const parts = format.order === 'ymd' ? [match[3], match[4]] : [match[1], match[2]];
        return {
            stamp,
            order: format.order,
            separator: format.order === 'ymd' ? match[2] : '/',
            pad: parts.every((part) => part.length === 2) ? 2 : 0,
        };
    }
    return null;
}

function formatFillDate(parts, stamp) {
    const date = new Date(stamp);
    const year = String(date.getUTCFullYear()).padStart(4, '0');
    const month = String(date.getUTCMonth() + 1).padStart(parts.pad, '0');
    const day = String(date.getUTCDate()).padStart(parts.pad, '0');
    return parts.order === 'ymd'
        ? `${year}${parts.separator}${month}${parts.separator}${day}`
        : `${month}${parts.separator}${day}${parts.separator}${year}`;
}

function buildDateFillSeries(list, total) {
    if (!list.every((value) => typeof value === 'string' && parseFillDate(value))) return null;
    const parsed = list.map(parseFillDate);
    const last = parsed[parsed.length - 1];
    const step = parsed.length >= 2
        ? Math.round((last.stamp - parsed[parsed.length - 2].stamp) / DAY_MS)
        : 1;
    const result = [];
    for (let i = 1; i <= total; i += 1) {
        result.push(formatFillDate(last, last.stamp + step * i * DAY_MS));
    }
    return result;
}

function columnIndexFromLabel(letters) {
    let index = 0;
    for (const char of String(letters).toUpperCase()) index = index * 26 + (char.charCodeAt(0) - 64);
    return index - 1;
}

/**
 * buildFillSeries() -> shiftFormulaReferences() -> formulaReferences() runs
 * once per filled row, and formulaDelta() scans both seed formulas to infer
 * the step. formulaReferences() used to compile a fresh /g cell-reference
 * scanner -- plus two more expressions for the identifier guards -- on every
 * one of those calls. Build the three fixed expressions once, lazily, and
 * share them. The getter resets the global scanner's lastIndex so no exec
 * state can leak between calls; only one bounded bundle is ever created.
 */
let _formulaRefRegexes = null;
export const formulaRefRegexStats = { builds: 0 };

export function getFormulaRefRegexes() {
    if (_formulaRefRegexes === null) {
        _formulaRefRegexes = {
            refs: /(\$?)([A-Za-z]{1,3})(\$?)(\d+)/g,
            badBefore: /[A-Za-z0-9_.$]/,
            badAfter: /[A-Za-z0-9_.]/,
        };
        formulaRefRegexStats.builds += 1;
    }
    _formulaRefRegexes.refs.lastIndex = 0;
    return _formulaRefRegexes;
}

/** Diagnostics/maintenance seam: drop the shared regexes and reset the counter. */
export function clearFormulaRefRegexes() {
    _formulaRefRegexes = null;
    formulaRefRegexStats.builds = 0;
}

/**
 * Locate A1-style references in a formula (including Sheet!A1 and ranges).
 * References embedded in identifiers such as LOG10 are skipped.
 */
function formulaReferences(formula) {
    const text = String(formula);
    const refs = [];
    const { refs: pattern, badBefore, badAfter } = getFormulaRefRegexes();
    let match;
    while ((match = pattern.exec(text)) !== null) {
        const before = match.index > 0 ? text[match.index - 1] : '';
        const after = text[match.index + match[0].length] || '';
        // A name directly followed by "(" is a function (e.g. LOG10), not a
        // cell reference; identifiers/numbers around it are not refs either.
        if (badBefore.test(before) || badAfter.test(after) || after === '(') continue;
        refs.push({
            index: match.index,
            length: match[0].length,
            letters: match[2],
            digits: match[4],
            columnAbs: Boolean(match[1]),
            rowAbs: Boolean(match[3]),
            column: columnIndexFromLabel(match[2]),
            row: Number(match[4]) - 1,
        });
    }
    return refs;
}

function renderShiftedRef(ref, dRow, dColumn) {
    const column = ref.columnAbs ? ref.letters : columnLabel(Math.max(0, ref.column + dColumn));
    const row = ref.rowAbs ? ref.digits : String(ref.row + 1 + dRow);
    return `${ref.columnAbs ? '$' : ''}${column}${ref.rowAbs ? '$' : ''}${row}`;
}

function shiftFormulaReferences(formula, dRow, dColumn) {
    if (!dRow && !dColumn) return formula;
    const text = String(formula);
    const refs = formulaReferences(text);
    if (!refs.length) return text;
    let result = '';
    let cursor = 0;
    for (const ref of refs) {
        result += text.slice(cursor, ref.index) + renderShiftedRef(ref, dRow, dColumn);
        cursor = ref.index + ref.length;
    }
    return result + text.slice(cursor);
}

/** Difference in relative row/column between two consecutive seed formulas. */
function formulaDelta(previous, current, direction) {
    const fallback = DIRECTION_DELTA[direction] || DIRECTION_DELTA.down;
    if (!previous || !current) return fallback;
    const first = formulaReferences(previous);
    const second = formulaReferences(current);
    if (!first.length || first.length !== second.length) return fallback;
    let delta = null;
    for (let i = 0; i < first.length; i += 1) {
        const a = first[i];
        const b = second[i];
        if (a.columnAbs !== b.columnAbs || a.rowAbs !== b.rowAbs) return fallback;
        const row = a.rowAbs || b.rowAbs ? 0 : b.row - a.row;
        const column = a.columnAbs || b.columnAbs ? 0 : b.column - a.column;
        if (!delta) delta = { row, column };
        else if (delta.row !== row || delta.column !== column) return fallback;
    }
    return delta || fallback;
}

function buildFormulaFillSeries(list, total, direction) {
    const isFormula = (value) => typeof value === 'string' && value.startsWith('=') && value.length > 1;
    if (!list.every(isFormula)) return null;
    const last = list[list.length - 1];
    const delta = formulaDelta(list.length >= 2 ? list[list.length - 2] : null, last, direction);
    const result = [];
    for (let i = 1; i <= total; i += 1) {
        result.push(shiftFormulaReferences(last, delta.row * i, delta.column * i));
    }
    return result;
}

/**
 * Extend a source row/column into `count` new values using spreadsheet fill
 * rules: constants repeat, numbers continue arithmetically, dates advance by
 * day, relative formula references shift, trailing numbers in text increment,
 * and everything else cycles. `options.direction` ('down'/'up'/'right'/'left')
 * supplies the default step when a single date or formula seed is given.
 */
export function buildFillSeries(values, count, options = {}) {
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
    const formulaSeries = buildFormulaFillSeries(list, total, options?.direction);
    if (formulaSeries) return formulaSeries;
    const dateSeries = buildDateFillSeries(list, total);
    if (dateSeries) return dateSeries;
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

/**
 * Bounded memoization for the select-option markup the PlexiSum panels
 * rebuild on every render. Filter/sort/validation selects use fixed option
 * sets, yet each panel open (and each wizard re-render) re-escaped and
 * re-assembled the very same `<option>` string. The derivation is pure, so
 * it is cached in a bounded least-recently-used map: a fixed entry cap keeps
 * memory bounded, while evicting the least-recently-used entry lets the small
 * set of hot option lists keep hitting.
 *
 * Only already-escaped markup is cached; the canonical escaper still runs on
 * every miss, so memoization never bypasses an XSS guard. The key encodes
 * every input (option values/labels in order, plus the selected value) with
 * length prefixes, so a change can never return stale markup or collide.
 */
export const OPTION_LIST_CACHE_CAP = 64;
export const optionListCache = new Map();

/** Diagnostics: how many option-list derivations actually ran (cache misses). */
export const optionListComputes = { count: 0 };

function _memoOptionList(key, compute) {
    if (optionListCache.has(key)) {
        const value = optionListCache.get(key);
        // Refresh recency without changing the (immutable) cached value.
        optionListCache.delete(key);
        optionListCache.set(key, value);
        return value;
    }
    optionListComputes.count += 1;
    const value = compute();
    if (optionListCache.size >= OPTION_LIST_CACHE_CAP) {
        const oldest = optionListCache.keys().next().value;
        if (oldest !== undefined) optionListCache.delete(oldest);
    }
    optionListCache.set(key, value);
    return value;
}

/** Collision-free key from every input part (length-prefixed encoding). */
function _optionKey(...parts) {
    return parts
        .map(function (part) { return String(part == null ? '' : part); })
        .map(function (part) { return part.length + ':' + part; })
        .join('|');
}

function _buildOptionsFrom(list, selected) {
    return list.map((item) => {
        const value = String(item?.value ?? '');
        const label = String(item?.label ?? '');
        const isSelected = value === String(selected ?? '');
        return `<option value="${escapeHtml(value)}"${isSelected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    }).join('');
}

/**
 * Build the `<option>` markup for a select from an ordered list of
 * `{ value, label }` descriptors, memoized in a bounded LRU cache. Every
 * value and label is escaped with the canonical escaper on misses; the
 * selected value (when given) marks the matching option. The key encodes
 * every input, so a change can never return stale markup.
 */
export function buildOptionsHtml(items, selected = '') {
    const list = Array.isArray(items) ? items : [];
    const serialized = list.map((item) => [item?.value, item?.label]);
    const key = _optionKey(JSON.stringify(serialized), selected);
    return _memoOptionList(key, function () {
        return _buildOptionsFrom(list, selected);
    });
}

// The filter-operator set is a module constant, so its key is computed once at
// load time. Both panels render it with no selection on every panel render;
// this precomputed key keeps that hot path to a single bounded-map lookup
// instead of re-serializing the descriptor list on every call.
const _FILTER_OPS_KEY = _optionKey(
    JSON.stringify(FILTER_OPERATORS.map((o) => [o.value, o.label])),
    '',
);

/** Memoized `<option>` markup for the shared filter-operator select. */
export function filterOperatorOptionsHtml(selected = '') {
    if (selected === '') {
        return _memoOptionList(_FILTER_OPS_KEY, function () {
            return _buildOptionsFrom(FILTER_OPERATORS, '');
        });
    }
    return buildOptionsHtml(FILTER_OPERATORS, selected);
}

