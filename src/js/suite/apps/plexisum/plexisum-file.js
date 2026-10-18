/**
 * Client-side ``.plexisum`` file codec.
 *
 * A ``.plexisum`` file is a SQLite database (see
 * ``plexichat/src/core/suite/sum/schema.py``). This module reads and writes the
 * stable physical tables so a workbook can be opened and edited locally —
 * without the server — and produces the same payload shapes the workspace
 * already consumes from the HTTP viewport API.
 *
 * The functions take a *backend-agnostic* ``db`` connection exposing:
 *
 *     {
 *       all(sql, ...params) -> Array<Object>       // SELECT rows as objects
 *       get(sql, ...params) -> Object | undefined  // first row
 *       run(sql, ...params) -> { changes, lastInsertRowid }
 *       exec(sql) -> void                          // multi-statement DDL
 *       close() -> void
 *     }
 *
 * The browser backend is ``sqlite-wasm.js`` (``@sqlite.org/sqlite-wasm``);
 * tests use ``node:sqlite``.
 */

const VALUE_TYPES = new Set(['text', 'number', 'boolean', 'date', 'formula', 'error', 'blank']);

// The only filter operators the server accepts (see api/schemas/sum.py and
// SumViewportManager._matches_filter). A criterion naming anything else is
// dropped on both sides, so the two agree on the same filters payload.
const FILTER_OPERATORS = new Set([
    'eq', 'neq', 'gt', 'gte', 'lt', 'lte',
    'contains', 'not_contains', 'is_empty', 'is_not_empty',
]);

function jsonParse(value, fallback = null) {
    if (value == null || value === '') return fallback;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

/** Infer the stored representation for a JS value (mirrors the server). */
export function classifyValue(value, formula = null) {
    if (formula) {
        return { value_type: 'formula', value_json: null, formula };
    }
    if (value == null || value === '') {
        return { value_type: 'blank', value_json: null, formula: null };
    }
    if (typeof value === 'boolean') {
        return { value_type: 'boolean', value_json: JSON.stringify(value), formula: null };
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        return { value_type: 'number', value_json: JSON.stringify(value), formula: null };
    }
    return { value_type: 'text', value_json: JSON.stringify(String(value)), formula: null };
}

/** Read the ``sum_meta`` key/value pairs into a plain object. */
export function readMeta(db) {
    const rows = db.all('SELECT key, value FROM sum_meta');
    const meta = {};
    for (const row of rows) meta[row.key] = row.value;
    return meta;
}

/** List non-deleted sheets, ordered by position. */
export function readSheets(db) {
    return db.all(
        'SELECT id, name, position, created_at, updated_at FROM sum_sheets WHERE deleted = 0 ORDER BY position ASC',
    );
}

/**
 * Build a workbook item shape matching ``SumWorkbookResponse`` well enough for
 * the workspace launcher.
 * @param {Object} db
 * @param {{id?: string|number, title?: string}} [overrides]
 */
export function readWorkbook(db, overrides = {}) {
    const meta = readMeta(db);
    const sheets = readSheets(db);
    const id = overrides.id ?? meta.workbook_id ?? 'local';
    const revision = currentRevision(db);
    const createdAt = Number(meta.created_at) || Date.now();
    return {
        id,
        artifact_id: null,
        owner_id: 0,
        title: overrides.title || 'Untitled workbook',
        scope: 'personal',
        server_id: null,
        current_revision: revision,
        sheets: sheets.map((sheet) => ({
            id: sheet.id,
            name: sheet.name,
            position: Number(sheet.position) || 0,
            created_at: Number(sheet.created_at) || createdAt,
            updated_at: Number(sheet.updated_at) || createdAt,
        })),
        pinned: false,
        is_template: false,
        index_state: 'none',
        calculation_state: 'none',
        created_at: createdAt,
        updated_at: createdAt,
        my_permissions: { can_view: true, can_edit: true, reason: null, read_only_ranges: [] },
        _local: true,
    };
}

/** The highest revision recorded in the file's operation log. */
export function currentRevision(db) {
    const row = db.get('SELECT MAX(result_revision) AS max_rev FROM sum_operations');
    return Number(row?.max_rev) || 0;
}

/** The comparable value for filter evaluation. */
function comparableValue(cell) {
    // A row can hold cells in other columns and none at all in the filtered
    // one, and the server reads that as a blank cell (its own
    // ``_filter_cell_value`` takes an optional cell). Dereferencing the
    // missing cell threw here instead, which took the whole viewport read
    // with it whenever a filter named a column some row does not fill.
    if (cell == null) return null;
    if (cell.value_type === 'formula') {
        const computed = cell.computed;
        if (computed && typeof computed === 'object' && computed.error != null) return null;
        return computed ?? null;
    }
    return cell.value ?? null;
}

// The number a filter operand stands for, or null when it is not one: a
// number, a boolean as 1/0, or text that reads as a whole decimal number. The
// server's viewport filter reads the same rule (it uses the formula engine's
// numeric text pattern), and Number() would otherwise accept "0x10" or a
// whitespace-only string, which is a different number there.
const FILTER_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function filterNumber(value) {
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && FILTER_NUMBER.test(value.trim())) return Number(value);
    return null;
}

/** The canonical text form a filter comparison falls back to (2.0 is "2"). */
function filterText(value) {
    if (value == null) return '';
    return String(value).toLowerCase();
}

function matchesFilter(value, operator, target) {
    const op = String(operator || '').trim();
    if (op === 'is_empty') return value == null || value === '';
    if (op === 'is_not_empty') return !(value == null || value === '');
    // Compared through the canonical text form rather than the raw strings:
    // the server prints a number with str(), which renders 2.0 as "2.0" while
    // String(2) here is "2", so a "contains 2" filter disagreed on every
    // computed cell. Both sides fold case for the TRUE/FALSE spelling.
    const needle = filterText(target);
    if (op === 'contains') {
        return value != null && filterText(value).includes(needle);
    }
    if (op === 'not_contains') {
        return !(value != null && filterText(value).includes(needle));
    }
    if (value == null) return false;
    const number = filterNumber(value);
    const targetNumber = filterNumber(target);
    if (op === 'eq' || op === 'neq') {
        // Two operands that both read as numbers are compared as numbers, even
        // when one of them arrived as text: the filter panel sends the value
        // it was given, so "equals 2" has to match a computed 2.
        const equal = (number != null && targetNumber != null)
            ? number === targetNumber
            : filterText(value) === filterText(target);
        return op === 'eq' ? equal : !equal;
    }
    // The four ordering operators need a number on both sides; anything else
    // (a blank, "abc", "inf", "0x10") has nothing to compare.
    if (number == null || targetNumber == null) return false;
    if (op === 'gt') return number > targetNumber;
    if (op === 'gte') return number >= targetNumber;
    if (op === 'lt') return number < targetNumber;
    if (op === 'lte') return number <= targetNumber;
    // Fail closed: normalizeFilters only lets the ten known operators through,
    // so an unknown one means "no match" rather than "matches everything".
    return false;
}

/** Normalize filter criteria (validate column/operator) like the server does. */
function normalizeFilters(filters) {
    const out = [];
    for (const criterion of (Array.isArray(filters) ? filters : []).slice(0, 50)) {
        const column = Number(criterion?.column);
        if (!Number.isInteger(column) || column < 0 || column > 16384) continue;
        const operator = String(criterion?.operator ?? 'eq').trim();
        // Only an operator is an operator. Value types used to be accepted
        // here too, and matchesFilter then fell through its operator chain to
        // its default "match", so a criterion such as {operator: 'number'}
        // matched every numeric cell and the filter hid nothing.
        if (!FILTER_OPERATORS.has(operator)) continue;
        out.push({ column, operator, value: criterion?.value });
    }
    return out;
}

/**
 * Read a bounded viewport of cells, matching ``SumViewportResponse``.
 * @param {Object} db
 * @param {string|number} sheetId
 * @param {{rowStart?: number, rowEnd?: number, columnStart?: number, columnEnd?: number, filters?: Array}} [bounds]
 */
export function readViewport(db, sheetId, bounds = {}) {
    const rowStart = Math.max(0, Number(bounds.rowStart) || 0);
    const rowEnd = Math.max(1, Number(bounds.rowEnd) || 50);
    const columnStart = Math.max(0, Number(bounds.columnStart) || 0);
    const columnEnd = Math.max(1, Number(bounds.columnEnd) || 20);
    const filters = normalizeFilters(bounds.filters);

    const cells = db.all(
        'SELECT row_index, column_index, value_type, value_json, formula, style_json, revision '
        + 'FROM sum_cells WHERE sheet_id = ? AND row_index >= ? AND row_index < ? '
        + 'AND column_index >= ? AND column_index < ? ORDER BY row_index, column_index',
        String(sheetId), rowStart, rowEnd, columnStart, columnEnd,
    ).map((row) => ({
        row: Number(row.row_index),
        column: Number(row.column_index),
        value_type: row.value_type,
        value: jsonParse(row.value_json),
        formula: row.formula ?? null,
        style: jsonParse(row.style_json),
        revision: Number(row.revision) || 0,
    }));

    // Formula cells render their raw formula; the workspace's client formula
    // runtime computes ``computed`` after load. Local reads keep ``computed``
    // undefined so the existing evaluation path stays authoritative.
    const extent = db.get(
        'SELECT MAX(row_index) AS max_row, MAX(column_index) AS max_col FROM sum_cells WHERE sheet_id = ?',
        String(sheetId),
    );

    const freezeRow = db.get('SELECT freeze_rows, freeze_columns FROM sum_freeze WHERE sheet_id = ?', String(sheetId));
    const validations = db.all(
        'SELECT id, row_start, row_end, column_start, column_end, rule_type, criteria_json, allow_blank, message '
        + 'FROM sum_validations WHERE sheet_id = ? ORDER BY row_start, column_start LIMIT 200',
        String(sheetId),
    ).map((r) => ({
        id: r.id,
        row_start: Number(r.row_start),
        row_end: Number(r.row_end),
        column_start: Number(r.column_start),
        column_end: Number(r.column_end),
        rule_type: r.rule_type,
        criteria: jsonParse(r.criteria_json, {}),
        allow_blank: Boolean(r.allow_blank),
        message: r.message ?? null,
    }));
    const conditionalFormats = db.all(
        'SELECT id, row_start, row_end, column_start, column_end, rule_type, criteria_json, style_json '
        + 'FROM sum_conditional_formats WHERE sheet_id = ? ORDER BY row_start, column_start LIMIT 200',
        String(sheetId),
    ).map((r) => ({
        id: r.id,
        row_start: Number(r.row_start),
        row_end: Number(r.row_end),
        column_start: Number(r.column_start),
        column_end: Number(r.column_end),
        rule_type: r.rule_type,
        criteria: jsonParse(r.criteria_json, {}),
        style: jsonParse(r.style_json, {}),
    }));

    // Apply filters server-side-style: a row is hidden when any filter column
    // fails to match. Only rows present in the (bounded) result are assessed.
    let hiddenRows = [];
    if (filters.length) {
        const byRow = new Map();
        for (const cell of cells) {
            if (!byRow.has(cell.row)) byRow.set(cell.row, new Map());
            byRow.get(cell.row).set(cell.column, cell);
        }
        const visible = new Set();
        for (const row of [...byRow.keys()].sort((a, b) => a - b)) {
            let ok = true;
            for (const criterion of filters) {
                const cell = byRow.get(row).get(criterion.column);
                if (!matchesFilter(comparableValue(cell), criterion.operator, criterion.value)) {
                    ok = false;
                    break;
                }
            }
            if (ok) visible.add(row);
        }
        hiddenRows = [...byRow.keys()].filter((row) => !visible.has(row)).sort((a, b) => a - b);
    }

    return {
        workbook_id: null,
        sheet_id: String(sheetId),
        revision: currentRevision(db),
        row_start: rowStart,
        row_end: rowEnd,
        column_start: columnStart,
        column_end: columnEnd,
        row_count: extent?.max_row != null ? Number(extent.max_row) + 1 : 0,
        column_count: extent?.max_col != null ? Number(extent.max_col) + 1 : 0,
        has_more: false,
        cells,
        hidden_rows: hiddenRows,
        filters,
        freeze: {
            freeze_rows: Number(freezeRow?.freeze_rows) || 0,
            freeze_columns: Number(freezeRow?.freeze_columns) || 0,
        },
        validations,
        conditional_formats: conditionalFormats,
        comments: [],
        can_edit: true,
        read_only_ranges: [],
    };
}

/** Upsert a single cell into ``sum_cells``. */
export function writeCell(db, sheetId, cell) {
    const classified = classifyValue(cell.value, cell.formula);
    const valueType = cell.value_type && VALUE_TYPES.has(cell.value_type) ? cell.value_type : classified.value_type;
    const valueJson = cell.value != null ? JSON.stringify(cell.value) : classified.value_json;
    const formula = cell.formula ?? classified.formula ?? null;
    const styleJson = cell.style != null ? JSON.stringify(cell.style) : null;
    const revision = Number(cell.revision) || (currentRevision(db) + 1);
    const updatedAt = Date.now();
    db.run(
        'INSERT INTO sum_cells (sheet_id, row_index, column_index, value_type, value_json, formula, style_json, revision, updated_at) '
        + 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) '
        + 'ON CONFLICT(sheet_id, row_index, column_index) DO UPDATE SET '
        + 'value_type = excluded.value_type, value_json = excluded.value_json, formula = excluded.formula, '
        + 'style_json = excluded.style_json, revision = excluded.revision, updated_at = excluded.updated_at',
        String(sheetId), Number(cell.row), Number(cell.column), valueType, valueJson, formula, styleJson, revision, updatedAt,
    );
    return revision;
}

/** Delete a cell (leaving a blank). */
export function clearCell(db, sheetId, row, column) {
    db.run(
        'DELETE FROM sum_cells WHERE sheet_id = ? AND row_index = ? AND column_index = ?',
        String(sheetId), Number(row), Number(column),
    );
}

/** The raw SQLite serialization bytes, if the backend supports it. */
export function serializeDatabase(db) {
    if (typeof db.serialize !== 'function') {
        throw new Error('This SQLite backend does not support serialization');
    }
    return db.serialize();
}

// ── local-edit diffing (merge back to the server) ───────────────────────────

// Matches the workspace's canonical numeric cell-key convention
// (``row * 16384 + column``) so diffs and formulas share one coordinate space.
const CELL_KEY_COLUMNS = 16384;

/** Pack ``(row, column)`` into the workspace's canonical numeric cell key. */
export function cellKey(row, column) {
    return Number(row) * CELL_KEY_COLUMNS + Number(column);
}

/** Unpack a numeric cell key back into ``{row, column}``. */
export function decodeCellKey(key) {
    const value = Number(key);
    return { row: Math.floor(value / CELL_KEY_COLUMNS), column: value % CELL_KEY_COLUMNS };
}

/** Read every cell in a sheet as viewport-shaped cell objects (no bounds). */
export function readAllCells(db, sheetId) {
    return db.all(
        'SELECT row_index, column_index, value_type, value_json, formula, style_json, revision '
        + 'FROM sum_cells WHERE sheet_id = ? ORDER BY row_index, column_index',
        String(sheetId),
    ).map((row) => ({
        row: Number(row.row_index),
        column: Number(row.column_index),
        value_type: row.value_type,
        value: jsonParse(row.value_json),
        formula: row.formula ?? null,
        style: jsonParse(row.style_json),
        revision: Number(row.revision) || 0,
    }));
}

/** A canonical, order-stable signature of a cell used for change detection. */
export function cellSignature(cell) {
    return JSON.stringify([
        cell.value_type,
        cell.value ?? null,
        cell.formula ?? null,
        cell.style ?? null,
    ]);
}

/**
 * Diff a baseline cell list against the current cell list.
 *
 * @returns {{sets: Array, clears: Array}} ``sets`` are full cell payloads ready
 *   for a ``set_cell`` operation; ``clears`` are ``{row, column}`` coordinates
 *   whose cells were deleted locally (the caller may emit them as blank
 *   set-cells).
 */
export function computeSheetDiff(baseline, current) {
    const before = new Map();
    for (const cell of baseline) before.set(cellKey(cell.row, cell.column), cell);
    const after = new Map();
    for (const cell of current) after.set(cellKey(cell.row, cell.column), cell);

    const sets = [];
    const clears = [];
    const keys = new Set([...before.keys(), ...after.keys()]);
    for (const key of keys) {
        const prior = before.get(key);
        const next = after.get(key);
        if (next === undefined) {
            const { row, column } = decodeCellKey(key);
            clears.push({ row, column });
        } else if (prior === undefined || cellSignature(prior) !== cellSignature(next)) {
            sets.push(next);
        }
    }
    return { sets, clears };
}
