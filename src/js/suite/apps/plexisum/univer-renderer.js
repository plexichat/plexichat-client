import { SET_RANGE_VALUES_ID } from './univer-values.js';
import { CLEAR_RANGE_CONTENT_ID } from './univer-values.js';
import { INSERT_ROW_ID } from './univer-values.js';
import { INSERT_COLUMN_ID } from './univer-values.js';
import { REMOVE_ROW_ID } from './univer-values.js';
import { REMOVE_COLUMN_ID } from './univer-values.js';
import { SET_FROZEN_ID } from './univer-values.js';
import { CANCEL_FROZEN_ID } from './univer-values.js';
import { ADD_DATA_VALIDATION_ID } from './univer-values.js';
import { REMOVE_DATA_VALIDATION_ID } from './univer-values.js';
import { REMOVE_ALL_DATA_VALIDATION_ID } from './univer-values.js';
import { MAX_SEED_ROWS } from './univer-values.js';
import { MAX_SEED_COLUMNS } from './univer-values.js';
import { DEFAULT_MAX_PIXEL_RATIO } from './univer-values.js';
import { cellsToSparseMatrix } from './univer-values.js';
import { rangeToCells } from './univer-values.js';
import { sumCfToUniverRule } from './univer-values.js';
import { sumValidationToUniverRule } from './univer-values.js';
import { univerRuleToSumValidation } from './univer-values.js';
import { sumFilterToCriteria } from './univer-values.js';
import { structuralCells } from './univer-values.js';
import { isDarkTheme } from './univer-values.js';
import { installPixelRatioCap } from './univer-values.js';
import { loadUniverModules } from './univer-values.js';
import { waitForWorkbook } from './univer-values.js';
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
         * Write one cell as a LOCAL edit (test hook only). Going through the
         * engine's range API emits the same set-range-values command a user
         * edit does, so it flows through onEdit -> enqueueCellOp -> the
         * operation endpoint instead of bypassing the persistence path.
         */
        setCellValue(row, column, value) {
            if (!options.debug) return false;
            const active = workbook.getActiveSheet();
            if (!active) return false;
            const text = value == null ? '' : String(value);
            const parsed = /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
            // setValues with a one-cell matrix (not setValue) so the emitted
            // command's `value` is the row matrix rangeToCells expects.
            active.getRange(Number(row), Number(column)).setValues([[{ v: parsed }]]);
            return true;
        },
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
