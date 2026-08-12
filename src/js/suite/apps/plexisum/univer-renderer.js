/**
 * Univer renderer adapter for PlexiSum workbooks.
 *
 * The renderer is NEVER the persistence authority: it renders a bounded
 * viewport seeded from the REST API, captures user edits as idempotent range
 * operations, and applies remote deltas. Formulas are computed client-side by
 * the workspace's ClientFormulaRuntime (the server's bounded evaluator
 * recomputes on read as the durable authority); Univer only displays the
 * computed values, so no formula worker is required (the preset runs with
 * `notExecuteFormula` when no `workerURL` is configured).
 *
 * Univer is loaded lazily via dynamic `import()` so the chat shell never pays
 * for the Univer dependency graph. Univer is the ONLY renderer (the classic
 * HTML grid was removed); if mounting throws the workspace surfaces the error
 * instead of swapping surfaces. Univer's native undo/redo is hidden: the
 * workspace's server-backed undo stack is the single authority.
 */

const SET_RANGE_VALUES_ID = 'sheet.command.set-range-values';
const CLEAR_RANGE_CONTENT_ID = 'sheet.command.clear-selection-content';
const INSERT_ROW_ID = 'sheet.command.insert-row';
const INSERT_COLUMN_ID = 'sheet.command.insert-column';
const REMOVE_ROW_ID = 'sheet.command.remove-row';
const REMOVE_COLUMN_ID = 'sheet.command.remove-column';
// Presentation write-back: Univer emits these commands when the user
// changes freeze panes or data-validation rules through the engine's own
// UI. The server is the persistence authority, so the adapter forwards the
// change to the workspace, which persists it via the REST API (never
// through the operation log).
const SET_FROZEN_ID = 'sheet.command.set-frozen';
const CANCEL_FROZEN_ID = 'sheet.command.cancel-frozen';
const ADD_DATA_VALIDATION_ID = 'sheet.command.addDataValidation';
const REMOVE_DATA_VALIDATION_ID = 'sheet.command.remove-data-validation-rule';
const REMOVE_ALL_DATA_VALIDATION_ID = 'sheet.command.remove-all-data-validation';
const MAX_SEED_ROWS = 200;
const MAX_SEED_COLUMNS = 40;
// Univer renders every canvas at window.devicePixelRatio. On hi-DPI displays
// (2x/3x) that is 4-9x the pixel fill of a 1x canvas, which dominates scroll
// frame cost. The renderer caps the effective ratio (default 1.5x: noticeably
// sharper than 1x, ~44% fewer pixels than 2x) by scoping a devicePixelRatio
// override to the host element's lifetime; the engine re-reads it on every
// resize. 0 disables the cap.
const DEFAULT_MAX_PIXEL_RATIO = 1.5;

function classifyValue(value) {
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

function cellValue(cell) {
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
function sumStyleToUniver(style) {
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
function cellsToSparseMatrix(cells, { maxRow = Infinity, maxColumn = Infinity } = {}) {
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

function rangeToCells(range, value) {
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
function sumCfToUniverRule(rule) {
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
function sumValidationToUniverRule(validation) {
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
function univerRuleToSumValidation(rule) {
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
function sumFilterToCriteria(filter) {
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

function structuralCells(range) {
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

async function waitForWorkbook(univerAPI, timeoutMs) {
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

function isDarkTheme() {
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
function installPixelRatioCap(maxPixelRatio) {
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
function loadUniverModules() {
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
export function preloadUniverRenderer() {
    void loadUniverModules();
}

/**
 * Mount Univer into a container and return an adapter handle.
 *
 * @param {HTMLElement} container
 * @param {Object} options
 * @param {Object} options.viewport - initial viewport seed (getSumViewport shape)
 * @param {string|number} options.workbookId
 * @param {string|number} options.sheetId
 * @param {boolean} [options.readOnly]
 * @param {Array} [options.readOnlyRanges]
 * @param {Function} options.onEdit - ({operation_type, cells}) for user edits
 * @param {Function} [options.onReady]
 * @param {number} [options.maxPixelRatio] - cap the render devicePixelRatio
 *   (default 1.5; 0 disables). Lowers canvas backing-store size on hi-DPI
 *   displays, which is the dominant scroll-frame cost.
 * @returns {Promise<Object>} { dispose, applyRemoteOp, setReadOnly }
 */
export async function mountUniverRenderer(container, options) {
    const {
        viewport,
        workbookId,
        sheetId,
        readOnly = false,
        onEdit,
        onPresentationChange,
        maxSeedRows,
        maxSeedColumns,
        maxPixelRatio,
    } = options;

    if (!container || typeof onEdit !== 'function') {
        throw new Error('Univer renderer requires a container and onEdit callback');
    }

    const [
        { Univer, UniverInstanceType },
        { UniverSheetsCorePreset },
        { FUniver },
        { IRenderManagerService },
        ...localeBundles
    ] = await loadUniverModules();
    // The four trailing entries of the module graph are the presentation
    // plugins (conditional formatting / data-validation base / sheet
    // validation / filter). Pull their classes and the commands the adapter
    // uses to apply the server's viewport metadata.
    const [
        { UniverSheetsConditionalFormattingPlugin, AddCfCommand, ClearWorksheetCfCommand },
        { UniverDataValidationPlugin },
        { UniverSheetsDataValidationPlugin, AddSheetDataValidationCommand, RemoveSheetAllDataValidationCommand },
        { UniverSheetsFilterPlugin, SetSheetFilterRangeCommand, SetSheetsFilterCriteriaCommand, RemoveSheetFilterCommand },
    ] = localeBundles.splice(-4);
    // Each bundle's default is a namespace-keyed map ({ ui: {...},
    // 'sheets-ui': {...}, ... }). Merge per-namespace so a colliding
    // top-level namespace deep-merges instead of clobbering earlier bundles.
    const enUS = {};
    for (const bundle of localeBundles) {
      for (const [ns, strings] of Object.entries(bundle.default || {})) {
        if (enUS[ns]) {
          enUS[ns] = { ...enUS[ns], ...(strings || {}) };
        } else {
          enUS[ns] = strings;
        }
      }
    }

    container.classList.add('plexisum-univer-host');
    // maxPixelRatio 0 explicitly disables the cap (engine renders at the
    // device's full ratio); unset defaults to the DEFAULT_MAX_PIXEL_RATIO.
    const pixelRatioOption = maxPixelRatio == null
        ? DEFAULT_MAX_PIXEL_RATIO
        : Number(maxPixelRatio);
    const restorePixelRatio = installPixelRatioCap(pixelRatioOption);
    const preset = UniverSheetsCorePreset({
        container,
        // Hide Univer's native undo/redo toolbar buttons. The server is the
        // single authority for history; the workspace's own undo stack (and
        // capture-phase Ctrl+Z/Ctrl+Shift+Z/Ctrl+Y interception) replaces them
        // in both renderers. The preset merges these menu overrides by id.
        menu: {
            'univer.command.undo': { hidden: true },
            'univer.command.redo': { hidden: true },
        },
    });
    const univer = new Univer({
        locale: 'enUS',
        locales: { enUS },
        darkMode: isDarkTheme(),
    });
    // @univerjs/core@0.25.1 registerPlugins expects every entry to be a tuple
    // ([PluginCtor] or [PluginCtor, config]); the preset emits bare plugin
    // classes mixed with tuples, which crashes the destructure with "not
    // iterable". Normalize every entry into a tuple before registering.
    const plugins = preset.plugins.map((entry) =>
        Array.isArray(entry) ? entry : [entry],
    );
    // Register the presentation plugins AFTER the preset's own graph so the
    // services they build on (sheets, sheets-ui, formula engine) exist. The
    // data-validation base plugin must precede the sheet-level plugin.
    plugins.push(
        [UniverSheetsConditionalFormattingPlugin],
        [UniverDataValidationPlugin],
        [UniverSheetsDataValidationPlugin],
        [UniverSheetsFilterPlugin],
    );
    univer.registerPlugins(plugins);
    // The preset never creates a workbook unit; without one the engine has no
    // active sheet and getActiveWorkbook() stays empty. Create the default
    // sheet workbook (an empty unit is fine; the bounded viewport seeds it).
    // createUnit returns the workbook MODEL, not the id; the model carries
    // the autogenerated unit id, which keys the render unit
    // (RenderManagerService) that getScrollPosition reads.
    const unitModel = univer.createUnit(UniverInstanceType.UNIVER_SHEET, {});
    const unitId = typeof unitModel?.getUnitId === 'function'
        ? unitModel.getUnitId()
        : String(unitModel?.getConfig?.()?.id || '');

    const univerAPI = FUniver.newAPI(univer);
    const workbook = await waitForWorkbook(univerAPI, 6000);
    if (!workbook) {
        univer.dispose();
        if (restorePixelRatio) {
            try {
                restorePixelRatio();
            } catch {
                // ignore
            }
        }
        throw new Error('Univer did not initialize a workbook');
    }

    const suppress = { current: false };
    let editable = !readOnly;

    // Seed the bounded viewport. The sheet starts as a fresh default unit, so
    // we set the exact data extent and let the workspace grow it on demand.
    // The seed caps keep normal viewports bounded; the benchmark harness
    // overrides them via mount options. The sparse matrix writes ONLY the
    // cells the server actually returned (the old dense { v: '' } fill
    // materialized the entire capped block — 100k cells in the benchmark —
    // just to leave it blank), so the engine records no empty cells.
    const seedCells = Array.isArray(viewport?.cells) ? viewport.cells : [];
    const seedRowCap = Number(maxSeedRows) > 0 ? Number(maxSeedRows) : MAX_SEED_ROWS;
    const seedColumnCap = Number(maxSeedColumns) > 0 ? Number(maxSeedColumns) : MAX_SEED_COLUMNS;
    const seed = cellsToSparseMatrix(seedCells, {
        maxRow: seedRowCap,
        maxColumn: seedColumnCap,
    });
    const sheet = workbook.getActiveSheet();
    suppress.current = true;
    try {
        if (seed) {
            sheet
                .getRange(seed.startRow, seed.startColumn, seed.numRows, seed.numColumns)
                .setValues(seed.matrix);
        }
    } catch {
        // Seeding is best-effort; the workspace syncs on load anyway.
    } finally {
        suppress.current = false;
    }
    // Apply the viewport's presentation metadata (freeze panes, hidden rows,
    // conditional formats, data validations, filters) into the engine. The
    // server remains the authority: this is a one-way paint that never emits
    // edits (suppressed) and is guarded by a signature so repeated viewport
    // reloads do not clear and re-add the rules on every poll.
    const presentationSignature = { current: null };
    const lastHiddenRows = { current: [] };
    async function applyPresentation(viewportData) {
        const freeze = viewportData?.freeze || {};
        const freezeRows = Number(freeze.freeze_rows) || 0;
        const freezeColumns = Number(freeze.freeze_columns) || 0;
        const hiddenRows = Array.isArray(viewportData?.hidden_rows)
            ? viewportData.hidden_rows.map(Number).filter((n) => Number.isFinite(n))
            : [];
        const cfRules = Array.isArray(viewportData?.conditional_formats)
            ? viewportData.conditional_formats
            : [];
        const validations = Array.isArray(viewportData?.validations)
            ? viewportData.validations
            : [];
        const filters = Array.isArray(viewportData?.filters)
            ? viewportData.filters
            : [];
        const signature = JSON.stringify([freezeRows, freezeColumns, hiddenRows, cfRules, validations, filters]);
        if (signature === presentationSignature.current) return;
        presentationSignature.current = signature;
        const activeSheet = workbook.getActiveSheet();
        if (!activeSheet) return;
        const subUnitId = activeSheet.getSheetId();
        const shared = { unitId, subUnitId };
        suppress.current = true;
        try {
            // ── freeze panes ──
            try {
                if (freezeRows > 0 || freezeColumns > 0) {
                    activeSheet.setFreeze({
                        startRow: freezeRows,
                        startColumn: freezeColumns,
                        xSplit: freezeColumns,
                        ySplit: freezeRows,
                    });
                } else {
                    activeSheet.cancelFreeze?.();
                }
            } catch {
                // Best-effort; a failed freeze never breaks data rendering.
            }
            // ── hidden rows (server-filtered) ──
            try {
                const previously = lastHiddenRows.current;
                for (const row of previously) {
                    if (!hiddenRows.includes(row)) activeSheet.unhideRow(activeSheet.getRange(row, 0, 1, 1));
                }
                for (const row of hiddenRows) {
                    if (!previously.includes(row)) activeSheet.hideRows(row, 1);
                }
                lastHiddenRows.current = hiddenRows;
            } catch {
                // Best-effort.
            }
            // ── conditional formats ──
            try {
                await univerAPI.executeCommand(ClearWorksheetCfCommand.id, shared);
                for (const rule of cfRules) {
                    await univerAPI.executeCommand(AddCfCommand.id, {
                        ...shared,
                        rule: sumCfToUniverRule(rule),
                    });
                }
            } catch {
                // Best-effort; the engine still renders cells without CF.
            }
            // ── data validations ──
            try {
                await univerAPI.executeCommand(RemoveSheetAllDataValidationCommand.id, shared);
                for (const validation of validations) {
                    await univerAPI.executeCommand(AddSheetDataValidationCommand.id, {
                        ...shared,
                        rule: sumValidationToUniverRule(validation),
                    });
                }
            } catch {
                // Best-effort.
            }
            // ── filters (range + expressible criteria; hidden_rows above
            //    already applies the full result server-side) ──
            try {
                await univerAPI.executeCommand(RemoveSheetFilterCommand.id, shared);
                if (filters.length) {
                    await univerAPI.executeCommand(SetSheetFilterRangeCommand.id, {
                        ...shared,
                        range: {
                            startRow: 0,
                            endRow: Math.max(0, Number(viewportData?.row_count) - 1),
                            startColumn: 0,
                            endColumn: Math.max(0, Number(viewportData?.column_count) - 1),
                        },
                    });
                    for (const filter of filters) {
                        const criteria = sumFilterToCriteria(filter);
                        if (criteria) {
                            await univerAPI.executeCommand(SetSheetsFilterCriteriaCommand.id, {
                                ...shared,
                                col: Number(filter.column),
                                criteria,
                            });
                        }
                    }
                }
            } catch {
                // Best-effort.
            }
        } finally {
            suppress.current = false;
        }
    }
    // Paint the initial viewport's presentation metadata into the engine
    // (fire-and-forget: the signature guard makes identical reloads no-ops).
    void applyPresentation(viewport);

    const disposeCommand = univerAPI.onCommandExecuted((command) => {
        if (suppress.current || !editable) return;
        const id = command?.id;
        const params = command?.params || {};
        if (id === SET_RANGE_VALUES_ID) {
            const cells = rangeToCells(params.range, params.value);
            if (cells.length) onEdit({ operation_type: 'set_cell', cells });
        } else if (id === CLEAR_RANGE_CONTENT_ID) {
            const cells = rangeToCells(params.range, params.value).map((cell) => ({
                row: cell.row,
                column: cell.column,
                value_type: 'blank',
                value: null,
                formula: null,
                style: cell.style || null,
            }));
            if (cells.length) onEdit({ operation_type: 'clear_cell', cells });
        } else if (id === INSERT_ROW_ID) {
            onEdit({ operation_type: 'insert_rows', cells: structuralCells(params.range) });
        } else if (id === INSERT_COLUMN_ID) {
            onEdit({ operation_type: 'insert_columns', cells: structuralCells(params.range) });
        } else if (id === REMOVE_ROW_ID) {
            onEdit({ operation_type: 'delete_rows', cells: structuralCells(params.range) });
        } else if (id === REMOVE_COLUMN_ID) {
            onEdit({ operation_type: 'delete_columns', cells: structuralCells(params.range) });
        } else if (id === SET_FROZEN_ID && typeof onPresentationChange === 'function') {
            // Freeze panes are not cell operations; persist them through the
            // workspace's REST path (the server owns the freeze state).
            onPresentationChange({
                kind: 'freeze',
                freeze_rows: Math.max(0, Number(params.ySplit) || 0),
                freeze_columns: Math.max(0, Number(params.xSplit) || 0),
            });
        } else if (id === CANCEL_FROZEN_ID && typeof onPresentationChange === 'function') {
            onPresentationChange({ kind: 'freeze', freeze_rows: 0, freeze_columns: 0 });
        } else if (id === ADD_DATA_VALIDATION_ID && typeof onPresentationChange === 'function') {
            // The engine has already painted the rule; forward it so the
            // workspace can persist it to the server and reload the viewport.
            const sumRule = univerRuleToSumValidation(params.rule);
            if (sumRule) {
                onPresentationChange({ kind: 'validation', action: 'set', rule: sumRule });
            }
        } else if (id === REMOVE_DATA_VALIDATION_ID && typeof onPresentationChange === 'function') {
            onPresentationChange({
                kind: 'validation',
                action: 'delete',
                ruleId: typeof params.ruleId === 'string' ? params.ruleId.replace(/^sum-dv-/, '') : null,
            });
        } else if (id === REMOVE_ALL_DATA_VALIDATION_ID && typeof onPresentationChange === 'function') {
            onPresentationChange({ kind: 'validation', action: 'clear' });
        }
    });

    /**
     * Apply a remote SUM_OP delta. Returns 'reload' when the workspace must
     * refetch the viewport (structural ops / other sheets shift coordinates).
     */
    function applyRemoteOp(payload) {
        const op = payload?.op;
        if (!op || !Array.isArray(op.cells) || !op.cells.length) return undefined;
        const targetSheet = op.sheet_id != null ? String(op.sheet_id) : null;
        if (targetSheet && targetSheet !== String(sheetId)) return 'reload';
        const type = String(op.operation_type || '');
        if (type.startsWith('insert_') || type.startsWith('delete_')) return 'reload';
        const active = workbook.getActiveSheet();
        if (!active) return 'reload';
        suppress.current = true;
        try {
            // One command for the whole delta instead of one per cell: a
            // sparse object matrix writes only the cells present in it, so
            // the bounding box never blanks the cells between them.
            const delta = cellsToSparseMatrix(op.cells);
            if (delta) {
                active
                    .getRange(delta.startRow, delta.startColumn, delta.numRows, delta.numColumns)
                    .setValues(delta.matrix);
            }
        } catch {
            return 'reload';
        } finally {
            suppress.current = false;
        }
        return undefined;
    }

    function setReadOnly(next) {
        editable = !next;
        try {
            const permission = workbook.getWorkbookPermission?.();
            if (next && typeof permission?.setReadonly === 'function') {
                void permission.setReadonly();
            } else if (!next && typeof permission?.setEditable === 'function') {
                void permission.setEditable();
            }
        } catch {
            // Best-effort; the workspace also disables its own edit affordances.
        }
    }

    function dispose() {
        try {
            disposeCommand?.dispose();
        } catch {
            // ignore
        }
        try {
            univer.dispose();
        } catch {
            // ignore
        }
        if (restorePixelRatio) {
            try {
                restorePixelRatio();
            } catch {
                // ignore
            }
        }
        container.classList.remove('plexisum-univer-host');
        container.innerHTML = '';
    }

    if (typeof options.onReady === 'function') {
        options.onReady({ workbookId, sheetId });
    }

    const handle = {
        dispose,
        applyRemoteOp,
        setReadOnly,
        /**
         * Read a single cell value back from the engine. Used by the bench
         * harness and the e2e suite to verify sparse deltas write only the
         * cells they carry (never blanking the untouched cells inside the
         * bounding box).
         */
        getCellValue(row, column) {
            try {
                const active = workbook.getActiveSheet();
                if (!active) return null;
                return active.getRange(Number(row), Number(column)).getValue();
            } catch {
                return null;
            }
        },
        /**
         * Read the main viewport's scroll position (used by tests/bench to
         * prove wheel input actually scrolls the sheet).
         */
        getScrollPosition() {
            try {
                const injector = univer.__getInjector();
                const renderManager = injector.get(IRenderManagerService);
                const render = renderManager.getRenderById(String(unitId));
                if (!render) return null;
                const scene = render.mainComponent?.getScene?.();
                if (!scene) return null;
                const viewport = scene.getViewport('viewMain');
                if (!viewport) return null;
                return { x: viewport.scrollX || 0, y: viewport.scrollY || 0 };
            } catch {
                return null;
            }
        },
        setViewport(nextViewport) {
            if (!nextViewport || !Array.isArray(nextViewport.cells)) return;
            suppress.current = true;
            try {
                const active = workbook.getActiveSheet();
                if (!active) return;
                const delta = cellsToSparseMatrix(nextViewport.cells);
                if (delta) {
                    active
                        .getRange(delta.startRow, delta.startColumn, delta.numRows, delta.numColumns)
                        .setValues(delta.matrix);
                }
            } catch {
                // ignore; next sync refreshes
            } finally {
                suppress.current = false;
            }
            // A full viewport payload also carries presentation metadata;
            // local echo paints pass only `cells` and must not touch it.
            if (
                nextViewport.freeze !== undefined
                || nextViewport.conditional_formats !== undefined
                || nextViewport.validations !== undefined
                || nextViewport.filters !== undefined
                || nextViewport.hidden_rows !== undefined
            ) {
                void applyPresentation(nextViewport);
            }
        },
        /**
         * Resize columns to a given pixel width (auto-fit bridge). Each entry
         * is { column, width } where width is in pixels. Returns true when at
         * least one column was resized.
         */
        setColumnWidths(entries) {
            if (!Array.isArray(entries) || !entries.length) return false;
            suppress.current = true;
            let applied = 0;
            try {
                const active = workbook.getActiveSheet();
                if (!active) return false;
                for (const entry of entries) {
                    const column = Number(entry?.column);
                    const width = Number(entry?.width);
                    if (Number.isNaN(column) || column < 0 || !Number.isFinite(width) || width <= 0) continue;
                    active.setColumnWidth(column, width);
                    applied += 1;
                }
            } catch {
                // Best-effort; auto-fit is an ergonomic nicety, not data.
            } finally {
                suppress.current = false;
            }
            return applied > 0;
        },
        /**
         * Set the number format for a range (dynamic formatting support).
         * @param {Array} entries - [{startRow, startColumn, endRow, endColumn, pattern}]
         */
        setNumberFormats(entries) {
            if (!Array.isArray(entries) || !entries.length) return false;
            suppress.current = true;
            let applied = 0;
            try {
                const active = workbook.getActiveSheet();
                if (!active) return false;
                for (const entry of entries) {
                    const startRow = Number(entry?.startRow);
                    const startColumn = Number(entry?.startColumn);
                    const endRow = Number(entry?.endRow);
                    const endColumn = Number(entry?.endColumn);
                    const pattern = String(entry?.pattern || 'General');
                    if ([startRow, startColumn, endRow, endColumn].some((n) => Number.isNaN(n))) continue;
                    active
                        .getRange(startRow, startColumn, endRow - startRow + 1, endColumn - startColumn + 1)
                        .setNumberFormat(pattern);
                    applied += 1;
                }
            } catch {
                // Best-effort.
            } finally {
                suppress.current = false;
            }
            return applied > 0;
        },
    };
    // Test-only escape hatch: the e2e/bench harness can introspect the live
    // engine. Gated by the workspace's plexisum.test-hook flag.
    if (options.debug) {
        handle.__univer = univer;
    }
    return handle;
}
