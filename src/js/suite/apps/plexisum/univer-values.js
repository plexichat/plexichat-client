import { } from './univer-renderer.js';
import { } from './univer-renderer.js';
import { } from './univer-renderer.js';
import { } from './univer-renderer.js';
// Value classification, style/validation/filter translation, row and column
// helpers, and the lazy loader for the Univer module graph.

export const SET_RANGE_VALUES_ID = 'sheet.command.set-range-values';
export const CLEAR_RANGE_CONTENT_ID = 'sheet.command.clear-selection-content';
export const INSERT_ROW_ID = 'sheet.command.insert-row';
export const INSERT_COLUMN_ID = 'sheet.command.insert-column';
export const REMOVE_ROW_ID = 'sheet.command.remove-row';
export const REMOVE_COLUMN_ID = 'sheet.command.remove-column';
// Presentation write-back: Univer emits these commands when the user
// changes freeze panes or data-validation rules through the engine's own
// UI. The server is the persistence authority, so the adapter forwards the
// change to the workspace, which persists it via the REST API (never
// through the operation log).
export const SET_FROZEN_ID = 'sheet.command.set-frozen';
export const CANCEL_FROZEN_ID = 'sheet.command.cancel-frozen';
export const ADD_DATA_VALIDATION_ID = 'sheet.command.addDataValidation';
export const REMOVE_DATA_VALIDATION_ID = 'sheet.command.remove-data-validation-rule';
export const REMOVE_ALL_DATA_VALIDATION_ID = 'sheet.command.remove-all-data-validation';
export const MAX_SEED_ROWS = 200;
export const MAX_SEED_COLUMNS = 40;
// Univer renders every canvas at window.devicePixelRatio. On hi-DPI displays
// (2x/3x) that is 4-9x the pixel fill of a 1x canvas, which dominates scroll
// frame cost. The renderer caps the effective ratio (default 1.5x: noticeably
// sharper than 1x, ~44% fewer pixels than 2x) by scoping a devicePixelRatio
// override to the host element's lifetime; the engine re-reads it on every
// resize. 0 disables the cap.
export const DEFAULT_MAX_PIXEL_RATIO = 1.5;

export function classifyValue(value) {
    if (value == null || value === '') return { value_type: 'blank', value: null };
    if (typeof value === 'number') return { value_type: 'number', value };
    if (typeof value === 'boolean') return { value_type: 'boolean', value };
    const text = String(value);
    if (text.startsWith('=') && text.length > 1) {
        return { value_type: 'formula', value: text.slice(1) };
    }
    if (/^-?\d+(\.\d+)?$/.test(text)) {
        return { value_type: 'number', value: Number(text) };
    }
    return { value_type: 'text', value: text };
}

export function cellValue(cell) {
    // Formula cells render their server-computed value; the formula text is
    // still sent as the operation so the server recomputes on the next read.
    let value;
    if (cell && cell.value_type === 'formula') {
        if (cell.computed !== undefined && cell.computed !== null) {
            value = { v: cell.computed };
        } else {
            value = cell.formula ? { v: cell.formula } : { v: '' };
        }
    } else if (cell && cell.value_type === 'blank' && cell.value == null) {
        value = { v: '' };
    } else {
        value = { v: cell && cell.value !== undefined ? cell.value : '' };
    }
    // Cell styles ride along as Univer's ICellData `s` key so the engine
    // paints the same bold/italic/color/fill/alignment the classic grid did.
    const style = sumStyleToUniver(cell?.style);
    return style ? { ...value, s: style } : value;
}

/**
 * Map a SUM cell/conditional-format style into Univer's IStyleBase. Univer
 * uses short keys (bl=bold, it=italic, ul=underline, fs=font size, cl=color,
 * bg=background, ht=horizontal alignment) with BooleanNumber values, so the
 * mapping is a direct translation of the server's semantic style object.
 */
export function sumStyleToUniver(style) {
    if (!style || typeof style !== 'object') return undefined;
    const s = {};
    if (style.bold) s.bl = 1;
    if (style.italic) s.it = 1;
    if (style.underline) s.ul = { s: 1 };
    if (style.fontSize) s.fs = Number(style.fontSize);
    if (style.color) s.cl = { rgb: String(style.color) };
    if (style.fill?.color) s.bg = { rgb: String(style.fill.color) };
    if (style.align === 'center') s.ht = 2;
    else if (style.align === 'right') s.ht = 3;
    else if (style.align === 'left') s.ht = 1;
    return Object.keys(s).length ? s : undefined;
}

/**
 * Convert SUM cells into Univer's sparse object-matrix form plus the
 * bounding box needed for a single setValues call.
 *
 * Univer's SetRangeValuesCommand accepts an IObjectMatrixPrimitiveType
 * ({ [row]: { [col]: ICellData } }): only the cells present in the matrix
 * are written, so a bounded range can carry a sparse delta without touching
 * the cells between them. Batching a whole delta into ONE command (instead
 * of one getRange().setValues() per cell) is the largest renderer win: the
 * old per-cell loop fired a full command through Univer's pipeline for every
 * cell (~223 ms for a 1k-cell remote delta).
 *
 * @returns {Object|null} { matrix, startRow, startColumn, numRows, numColumns }
 */
export function cellsToSparseMatrix(cells, { maxRow = Infinity, maxColumn = Infinity } = {}) {
    const matrix = {};
    let minRow = Infinity;
    let minColumn = Infinity;
    let maxRowSeen = -1;
    let maxColumnSeen = -1;
    for (const cell of cells) {
        const row = Number(cell?.row);
        const column = Number(cell?.column);
        if (Number.isNaN(row) || Number.isNaN(column) || row < 0 || column < 0) continue;
        if (row >= maxRow || column >= maxColumn) continue;
        if (!matrix[row]) matrix[row] = {};
        matrix[row][column] = cellValue(cell);
        if (row < minRow) minRow = row;
        if (column < minColumn) minColumn = column;
        if (row > maxRowSeen) maxRowSeen = row;
        if (column > maxColumnSeen) maxColumnSeen = column;
    }
    if (maxRowSeen < 0) return null;
    return {
        matrix,
        startRow: minRow,
        startColumn: minColumn,
        numRows: maxRowSeen - minRow + 1,
        numColumns: maxColumnSeen - minColumn + 1,
    };
}

export function rangeToCells(range, value) {
    const cells = [];
    const startRow = Number(range.startRow ?? 0);
    const endRow = Number(range.endRow ?? startRow);
    const startColumn = Number(range.startColumn ?? 0);
    const endColumn = Number(range.endColumn ?? startColumn);
    if (endRow < startRow || endColumn < startColumn) return cells;

    const readValue = (rowOffset, columnOffset) => {
        if (Array.isArray(value)) {
            const row = value[rowOffset - startRow];
            if (row != null && Array.isArray(row)) return row[columnOffset - startColumn];
            return null;
        }
        if (value && typeof value === 'object') {
            const row = value[String(rowOffset)];
            if (row != null && typeof row === 'object') {
                const entry = row[String(columnOffset)];
                if (entry !== undefined) return entry;
            }
            return null;
        }
        return rowOffset === startRow && columnOffset === startColumn ? value : null;
    };

    for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
            const entry = readValue(row, column);
            if (entry === undefined || entry === null) continue;
            const raw = entry && typeof entry === 'object' && 'v' in entry ? entry.v : entry;
            const formula = entry && typeof entry === 'object' && entry.f ? String(entry.f) : null;
            const parsed = formula
                ? { value_type: 'formula', value: formula.replace(/^=/, '') }
                : classifyValue(raw);
            cells.push({
                row,
                column,
                value_type: parsed.value_type,
                value: parsed.value,
                formula: parsed.value_type === 'formula' ? parsed.value : null,
                style: entry && typeof entry === 'object' && entry.s ? entry.s : null,
            });
        }
    }
    return cells;
}

/**
 * Map a SUM conditional-format rule into Univer's IConditionFormattingRule.
 * The server rules are semantic (rule_type + criteria + style); Univer wants
 * a highlightCell config with a subType and optional operator/value. Ranges
 * are converted from SUM's exclusive row_end/column_end to Univer's inclusive
 * endRow/endColumn.
 */
export function sumCfToUniverRule(rule) {
    const rowEnd = Math.max(0, (Number(rule?.row_end) || 1) - 1);
    const columnEnd = Math.max(0, (Number(rule?.column_end) || 1) - 1);
    const ranges = [{
        startRow: Number(rule?.row_start) || 0,
        endRow: rowEnd,
        startColumn: Number(rule?.column_start) || 0,
        endColumn: columnEnd,
    }];
    const criteria = rule?.criteria || {};
    const type = String(rule?.rule_type || 'cell_value');
    const config = {
        type: 'highlightCell',
        subType: 'number',
        style: sumStyleToUniver(rule?.style) || {},
    };
    if (type === 'text_contains') {
        config.subType = 'text';
        config.operator = 'containsText';
        config.value = criteria.text ?? '';
    } else if (type === 'blank') {
        config.subType = 'text';
        config.operator = 'containsBlanks';
    } else if (type === 'duplicate') {
        config.subType = 'duplicateValues';
    } else if (type === 'formula') {
        config.subType = 'formula';
        config.value = String(criteria.formula || 'TRUE');
    } else {
        const operatorMap = {
            gt: 'greaterThan',
            gte: 'greaterThanOrEqual',
            lt: 'lessThan',
            lte: 'lessThanOrEqual',
            eq: 'equal',
            neq: 'notEqual',
        };
        config.operator = operatorMap[criteria.operator] || 'greaterThan';
        config.value = Number(criteria.value);
    }
    return {
        ranges,
        cfId: `sum-cf-${String(rule?.id ?? Date.now())}`,
        stopIfTrue: false,
        rule: config,
    };
}

/**
 * Map a SUM validation rule into Univer's ISheetDataValidationRule.
 * whole/decimal -> whole/decimal with an operator; list -> list with a JSON
 * array in formula1; length -> textLength.
 */
export function sumValidationToUniverRule(validation) {
    const criteria = validation?.criteria || {};
    const ranges = [{
        startRow: Number(validation?.row_start) || 0,
        endRow: Math.max(0, (Number(validation?.row_end) || 1) - 1),
        startColumn: Number(validation?.column_start) || 0,
        endColumn: Math.max(0, (Number(validation?.column_end) || 1) - 1),
    }];
    const ruleType = String(validation?.rule_type || 'whole');
    const rule = {
        uid: `sum-dv-${String(validation?.id ?? Date.now())}`,
        type: ruleType === 'length' ? 'textLength' : ruleType,
        allowBlank: validation?.allow_blank !== false,
        showErrorMessage: true,
        error: validation?.message || undefined,
        ranges,
    };
    if (ruleType === 'list') {
        rule.formula1 = JSON.stringify(
            Array.isArray(criteria.allowed) ? criteria.allowed : [],
        );
    } else {
        const hasMin = criteria.min !== undefined && criteria.min !== null && criteria.min !== '';
        const hasMax = criteria.max !== undefined && criteria.max !== null && criteria.max !== '';
        if (hasMin && hasMax) {
            rule.operator = 'between';
            rule.formula1 = String(criteria.min);
            rule.formula2 = String(criteria.max);
        } else if (hasMin) {
            rule.operator = 'greaterThanOrEqual';
            rule.formula1 = String(criteria.min);
        } else if (hasMax) {
            rule.operator = 'lessThanOrEqual';
            rule.formula1 = String(criteria.max);
        }
    }
    return rule;
}

/**
 * Map an Univer ISheetDataValidationRule back into the SUM validation shape
 * so a user's engine-side rule change can be persisted to the server. The
 * range is the rule's first range (Univer end indices are inclusive).
 */
export function univerRuleToSumValidation(rule) {
    const firstRange = Array.isArray(rule?.ranges) ? rule.ranges[0] : null;
    const criteria = {};
    const univerType = String(rule?.type || 'whole');
    const formula1 = rule?.formula1;
    const formula2 = rule?.formula2;
    const num = (value) => {
        if (value === undefined || value === null || value === '') return undefined;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : undefined;
    };
    // The server enforces ``{min, max}`` bounds (not operators), so collapse
    // Univer's operator/formula pairs back into min/max bounds. ``equal``
    // becomes a pinned min=max; ``notEqual`` has no bound equivalent and is
    // left as an unconstrained rule rather than silently mis-enforced.
    if (univerType === 'textLength') {
        criteria.min = num(formula1);
    } else if (univerType === 'list') {
        let allowed = null;
        try {
            const parsed = JSON.parse(String(formula1 || '[]'));
            allowed = Array.isArray(parsed) ? parsed : null;
        } catch {
            // fall through to comma-splitting below
        }
        if (!allowed) {
            allowed = String(formula1 || '').split(',').map((s) => s.trim()).filter(Boolean);
        }
        criteria.allowed = allowed;
    } else {
        const operator = String(rule?.operator || '');
        if (operator === 'between' || (formula1 !== undefined && formula2 !== undefined)) {
            criteria.min = num(formula1);
            criteria.max = num(formula2);
        } else if (operator === 'greaterThan' || operator === 'greaterThanOrEqual') {
            criteria.min = num(formula1);
        } else if (operator === 'lessThan' || operator === 'lessThanOrEqual') {
            criteria.max = num(formula1);
        } else if (operator === 'equal') {
            const bound = num(formula1);
            criteria.min = bound;
            criteria.max = bound;
        }
        // notEqual / unset operator: no bounds expressible server-side.
    }
    const endRow = firstRange ? Number(firstRange.endRow) : -1;
    const endColumn = firstRange ? Number(firstRange.endColumn) : -1;
    return {
        rule_type: univerType === 'textLength' ? 'length' : univerType,
        row_start: Number(firstRange?.startRow) || 0,
        row_end: Math.max(1, Number.isFinite(endRow) ? endRow + 1 : 1),
        column_start: Number(firstRange?.startColumn) || 0,
        column_end: Math.max(1, Number.isFinite(endColumn) ? endColumn + 1 : 1),
        criteria,
        allow_blank: rule?.allowBlank !== false,
        message: typeof rule?.error === 'string' && rule.error ? rule.error : undefined,
    };
}

/**
 * Map a SUM filter criterion into an Univer IFilterColumn, or null when the
 * operator is not expressible natively (is_empty/is_not_empty/contains are
 * already handled by the server's hidden_rows, which the renderer applies
 * separately, so they do not need a native criteria entry).
 */
export function sumFilterToCriteria(filter) {
    const operatorMap = {
        eq: 'equal',
        neq: 'notEqual',
        gt: 'greaterThan',
        gte: 'greaterThanOrEqual',
        lt: 'lessThan',
        lte: 'lessThanOrEqual',
    };
    const operator = operatorMap[String(filter?.operator || '')];
    if (!operator) return null;
    const value = filter?.value ?? '';
    return {
        customFilters: {
            customFilters: [{ val: typeof value === 'number' ? value : String(value), operator }],
        },
    };
}

export function structuralCells(range) {
    const startRow = Number(range?.startRow ?? 0);
    const endRow = Number(range?.endRow ?? startRow);
    const startColumn = Number(range?.startColumn ?? 0);
    const endColumn = Number(range?.endColumn ?? startColumn);
    return [{
        row: startRow,
        column: startColumn,
        count: Math.max(1, Math.max(endRow - startRow + 1, endColumn - startColumn + 1)),
    }];
}

export async function waitForWorkbook(univerAPI, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const workbook = univerAPI.getActiveWorkbook();
            if (workbook) return workbook;
        } catch {
            // UI not ready yet; keep polling.
        }
        await new Promise((resolve) => {
            window.setTimeout(resolve, 50);
        });
    }
    return null;
}

export function isDarkTheme() {
    const root = document.documentElement;
    return (
        root.classList.contains('theme-dark') ||
        root.classList.contains('theme-midnight') ||
        root.classList.contains('theme-oled') ||
        root.classList.contains('theme-royal') ||
        root.classList.contains('theme-emerald')
    );
}

// Scope a devicePixelRatio cap to a single mount. The engine creates its
// canvases with getDevicePixelRatio() and re-reads window.devicePixelRatio on
// every resize, so capping the getter while a workbook is mounted reduces the
// canvas backing-store size (and therefore scroll fill cost) without touching
// the rest of the app. Restored on dispose.
export function installPixelRatioCap(maxPixelRatio) {
    if (!maxPixelRatio || maxPixelRatio <= 0) return null;
    if (typeof window === 'undefined' || !window.devicePixelRatio) return null;
    try {
        const original = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
        if (original && original.configurable === false) return null;
        const fallback = window.devicePixelRatio;
        Object.defineProperty(window, 'devicePixelRatio', {
            configurable: true,
            get() {
                return Math.min(fallback, maxPixelRatio);
            },
        });
        return () => {
            try {
                if (original) Object.defineProperty(window, 'devicePixelRatio', original);
                else delete window.devicePixelRatio;
            } catch {
                // Restore is best-effort; a failed redefinition leaves the
                // capped getter in place but does not break the host.
            }
        };
    } catch {
        return null;
    }
}

let univerModulesPromise = null;

/**
 * Load (once) the lazy Univer module graph. mountUniverRenderer awaits this
 * cached promise; preloadUniverRenderer() lets the suite warm it during idle
 * time so the first workbook open never pays the chunk load.
 */
export function loadUniverModules() {
    if (!univerModulesPromise) {
        univerModulesPromise = Promise.all([
            import('@univerjs/core'),
            import('@univerjs/preset-sheets-core'),
            // FUniver is exported from the facade subpath, not the core entry;
            // the preset's side-effect facade imports extend it with the
            // workbook/sheet API used below.
            import('@univerjs/core/facade'),
            import('@univerjs/engine-render'),
            // Univer's stylesheets are NOT bundled by the preset — each
            // package ships its own lib/index.css (Tailwind-style univer-*
            // utilities plus theme tokens). Without them the engine's layout
            // containers collapse: the canvas mounts at 0 height and the
            // sheet is invisible. Import them here so the lazy chunk carries
            // the full stylesheet set. The locale bundles below also need the
            // matching package loaded first (side-effect ordering in one
            // chunk).
            import('@univerjs/design/lib/index.css'),
            import('@univerjs/ui/lib/index.css'),
            import('@univerjs/sheets-ui/lib/index.css'),
            import('@univerjs/docs-ui/lib/index.css'),
            import('@univerjs/sheets-formula-ui/lib/index.css'),
            import('@univerjs/sheets-numfmt-ui/lib/index.css'),
            // The preset ships no locale data (and @univerjs/locale is not
            // published at 0.25.1); each UI package bundles its own en-US
            // strings, so assemble and merge them into the map Univer's
            // LocaleService needs.
            import('@univerjs/ui/locale/en-US'),
            import('@univerjs/sheets-ui/locale/en-US'),
            import('@univerjs/docs-ui/locale/en-US'),
            import('@univerjs/sheets-formula-ui/locale/en-US'),
            import('@univerjs/sheets-numfmt-ui/locale/en-US'),
            import('@univerjs/design/locale/en-US'),
            // Presentation-data plugins (all Apache-2.0): conditional
            // formatting, data validation, and filters. They ship no own CSS
            // at 0.25.1 and reuse the sheets-ui surface already loaded above.
            import('@univerjs/sheets-conditional-formatting'),
            import('@univerjs/data-validation'),
            import('@univerjs/sheets-data-validation'),
            import('@univerjs/sheets-filter'),
        ]);
    }
    return univerModulesPromise;
}

/**
 * Warm the Univer module graph without mounting anything. The suite launcher
 * calls this during idle time after login so the first workbook open (which
 * awaits the same cached promise) never pays the chunk load.
 */
