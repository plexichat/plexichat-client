/**
 * Univer renderer adapter for PlexiSum workbooks.
 *
 * The renderer is NEVER the persistence authority: it renders a bounded
 * viewport seeded from the REST API, captures user edits as idempotent range
 * operations (the same contract as the classic grid), and applies remote
 * deltas. Formulas are computed server-side; Univer only displays the
 * server-computed values, so no formula worker is required (the preset runs
 * with `notExecuteFormula` when no `workerURL` is configured).
 *
 * Univer is loaded lazily via dynamic `import()` so the chat shell never pays
 * for the Univer dependency graph. The workspace mounts this module by default
 * and falls back to the classic grid if mounting throws. Univer's native
 * undo/redo is hidden: the workspace's server-backed undo stack is the single
 * authority in both renderers.
 */

const SET_RANGE_VALUES_ID = 'sheet.command.set-range-values';
const CLEAR_RANGE_CONTENT_ID = 'sheet.command.clear-selection-content';
const INSERT_ROW_ID = 'sheet.command.insert-row';
const INSERT_COLUMN_ID = 'sheet.command.insert-column';
const REMOVE_ROW_ID = 'sheet.command.remove-row';
const REMOVE_COLUMN_ID = 'sheet.command.remove-column';
const MAX_SEED_ROWS = 200;
const MAX_SEED_COLUMNS = 40;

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
    if (cell && cell.value_type === 'formula') {
        if (cell.computed !== undefined && cell.computed !== null) {
            return { v: cell.computed };
        }
        return cell.formula ? { v: cell.formula } : { v: '' };
    }
    if (cell && cell.value_type === 'blank' && cell.value == null) return { v: '' };
    return { v: cell && cell.value !== undefined ? cell.value : '' };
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
 * @returns {Promise<Object>} { dispose, applyRemoteOp, setReadOnly }
 */
export async function mountUniverRenderer(container, options) {
    const {
        viewport,
        workbookId,
        sheetId,
        readOnly = false,
        onEdit,
    } = options;

    if (!container || typeof onEdit !== 'function') {
        throw new Error('Univer renderer requires a container and onEdit callback');
    }

    const [
        { Univer, UniverInstanceType },
        { UniverSheetsCorePreset },
        { FUniver },
        ...localeBundles
    ] = await Promise.all([
        import('@univerjs/core'),
        import('@univerjs/preset-sheets-core'),
        // FUniver is exported from the facade subpath, not the core entry;
        // the preset's side-effect facade imports extend it with the
        // workbook/sheet API used below.
        import('@univerjs/core/facade'),
        // The preset ships no locale data (and @univerjs/locale is not
        // published at 0.25.1); each UI package bundles its own en-US strings,
        // so assemble and merge them into the map Univer's LocaleService needs.
        import('@univerjs/ui/locale/en-US'),
        import('@univerjs/sheets-ui/locale/en-US'),
        import('@univerjs/docs-ui/locale/en-US'),
        import('@univerjs/sheets-formula-ui/locale/en-US'),
        import('@univerjs/sheets-numfmt-ui/locale/en-US'),
        import('@univerjs/design/locale/en-US'),
    ]);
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
    univer.registerPlugins(plugins);
    // The preset never creates a workbook unit; without one the engine has no
    // active sheet and getActiveWorkbook() stays empty. Create the default
    // sheet workbook (an empty unit is fine; the bounded viewport seeds it).
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {});

    const univerAPI = FUniver.newAPI(univer);
    const workbook = await waitForWorkbook(univerAPI, 6000);
    if (!workbook) {
        univer.dispose();
        throw new Error('Univer did not initialize a workbook');
    }

    const suppress = { current: false };
    let editable = !readOnly;

    // Seed the bounded viewport. The sheet starts as a fresh default unit, so
    // we set the exact seed range and let the workspace grow it on demand.
    const seedCells = Array.isArray(viewport?.cells) ? viewport.cells : [];
    const seedRows = Math.min(MAX_SEED_ROWS, Math.max(1, seedCells.length ? Math.max(...seedCells.map((c) => Number(c.row))) + 1 : 0));
    const seedColumns = Math.min(MAX_SEED_COLUMNS, Math.max(1, seedCells.length ? Math.max(...seedCells.map((c) => Number(c.column))) + 1 : 0));

    const sheet = workbook.getActiveSheet();
    const matrix = [];
    for (let row = 0; row < seedRows; row += 1) {
        const rowValues = [];
        for (let column = 0; column < seedColumns; column += 1) {
            rowValues.push({ v: '' });
        }
        matrix.push(rowValues);
    }
    for (const cell of seedCells) {
        const row = Number(cell.row);
        const column = Number(cell.column);
        if (row < seedRows && column < seedColumns) {
            matrix[row][column] = cellValue(cell);
        }
    }
    suppress.current = true;
    try {
        sheet.getRange(0, 0, seedRows, seedColumns).setValues(matrix);
    } catch {
        // Seeding is best-effort; the workspace syncs on load anyway.
    } finally {
        suppress.current = false;
    }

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
            for (const cell of op.cells) {
                const row = Number(cell.row);
                const column = Number(cell.column);
                if (Number.isNaN(row) || Number.isNaN(column) || row < 0 || column < 0) continue;
                active
                    .getRange(row, column)
                    .setValues([[cellValue(cell)]]);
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
        container.classList.remove('plexisum-univer-host');
        container.innerHTML = '';
    }

    if (typeof options.onReady === 'function') {
        options.onReady({ workbookId, sheetId });
    }

    return {
        dispose,
        applyRemoteOp,
        setReadOnly,
        setViewport(nextViewport) {
            if (!nextViewport || !Array.isArray(nextViewport.cells)) return;
            suppress.current = true;
            try {
                const active = workbook.getActiveSheet();
                if (!active) return;
                for (const cell of nextViewport.cells) {
                    const row = Number(cell.row);
                    const column = Number(cell.column);
                    if (Number.isNaN(row) || Number.isNaN(column) || row < 0 || column < 0) continue;
                    active.getRange(row, column).setValues([[cellValue(cell)]]);
                }
            } catch {
                // ignore; next sync refreshes
            } finally {
                suppress.current = false;
            }
        },
    };
}
