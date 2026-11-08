/**
 * PlexiSum workspace — a bounded-viewport spreadsheet grid.
 *
 * The renderer never materializes the full workbook. It requests only the
 * visible range plus a small lookahead window, captures edits as idempotent
 * range operations, and keeps the server revision as the source of truth.
 * The workspace renders through the Univer spreadsheet engine (the only
 * renderer): it seeds bounded viewports into the engine and keeps the server
 * revision as the source of truth for every operation and permission.
 */

import {
    addSumComment,
    applySumOperation,
    createSumSheet,
    createSumSnapshot,
    deleteSumComment,
    deleteSumConditionalFormat,
    deleteSumSheet,
    deleteSumValidation,
    deleteSumWorkbook,
    createSumFeature,
    deleteSumFeature,
    listSumFeatures,
    downloadSumWorkbookFile,
    exportSumCsv,
    exportSumXlsx,
    getSumViewport,
    getSumWorkbook,
    importSumCsv,
    importSumXlsx,
    listSumComments,
    listSumConditionalFormats,
    listSumGrants,
    listSumRangePermissions,
    listSumSnapshots,
    listSumValidations,
    pinSumWorkbook,
    renameSumSheet,
    resolveSumComment,
    restoreSumSnapshot,
    revokeSumGrant,
    grantSumWorkbook,
    setSumConditionalFormat,
    setSumFreeze,
    setSumPresence,
    setSumRangePermission,
    setSumWorkbookTemplate,
    setSumValidation,
    removeSumRangePermission,
    sortSumRange,
    uploadSumWorkbookFile,
} from '../../../api/sum.js';
import { SumRealtime } from '../../shared/sum-realtime.js';
import { ClientWAL } from '../../shared/client-wal.js';
import { ClientFormulaRuntime, extractRefs } from './client-formulas.js';
import { ChartEngine } from './charts.js';
import { PivotTableEngine, autoConfigurePivot, pivotToGrid } from './pivot.js';
import { createSparkline } from './sparklines.js';
import { estimateCellWidth } from './dynamic-format.js';
import { renderConflictBanner } from './workspace-conflict.js';
import {
    STYLE_PRESETS,
    validateNamedRange,
    namedRangesFromFeatures,
    validateScenario,
} from './presets.js';
import { goalSeek, minimize } from './solver.js';
import { oneVariableDataTable, twoVariableDataTable, parseValueList } from './datatables.js';
import '../../../../css/features/suite-workspace-fixes.css';
import { cellInReadOnlyRanges, isSheetProtected, isFullSheetProtection } from './protection.js';

const DEFAULT_ROWS = 50;
const DEFAULT_COLUMNS = 12;
// The grid is unbounded: rows/columns grow on demand up to the server's
// viewport cell budget (MAX_VIEWPORT_CELLS). These caps only prevent a
// single request from exceeding the server's read limit, not the overall
// sheet size.
const MAX_ROWS = 1_000_000;
const MAX_COLUMNS = 16_384;

function columnLabel(index) {
    let label = '';
    let value = index + 1;
    while (value > 0) {
        const remainder = (value - 1) % 26;
        label = String.fromCharCode(65 + remainder) + label;
        value = Math.floor((value - 1) / 26);
    }
    return label;
}

function cellAddress(row, column) {
    return `${columnLabel(column)}${row + 1}`;
}

function parseCellAddress(address) {
    const match = /^([A-Z]+)([0-9]+)$/i.exec(String(address || '').trim());
    if (!match) return null;
    let column = 0;
    for (const char of match[1].toUpperCase()) {
        column = column * 26 + (char.charCodeAt(0) - 64);
    }
    return { row: Number(match[2]) - 1, column: column - 1 };
}

function formatDisplay(value) {
    if (value == null) return '';
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    return String(value);
}

function displayValue(cell) {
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

function classifyValue(raw) {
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

function createIcon(name, className = '') {
    const element = document.createElement('i');
    element.className = `ph ph-${String(name).replace(/^ph-/, '')}${className ? ` ${className}` : ''}`;
    element.setAttribute('aria-hidden', 'true');
    return element;
}

// Univer is the ONLY spreadsheet renderer (decision 2026-08: the classic
// HTML-grid renderer was removed so the engine and the workspace share one
// surface, one operation contract, and one feature set). There is no renderer
// toggle and no persisted renderer preference.

function newOperationId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * @param {HTMLElement} container
 * @param {Object} workbook - resolved workbook from getSumWorkbook()
 * @param {Object} options
 * @param {Function} [options.onBack] - navigate back to the Sum home
 */
export function mountSumWorkspace(container, workbook, { onBack } = {}) {
    if (!container || !workbook) return;

    // Single live cell map shared by the workspace state and the client-side
    // formula runtime, so formulas always resolve against the current grid.
    const liveCells = new Map();

    const state = {
        workbookId: workbook.id,
        title: workbook.title || 'Untitled workbook',
        pinned: workbook.pinned === true,
        isTemplate: workbook.is_template === true,
        revision: Number(workbook.current_revision) || 0,
        sheets: Array.isArray(workbook.sheets) ? workbook.sheets : [],
        activeSheetId: Array.isArray(workbook.sheets) && workbook.sheets.length ? workbook.sheets[0].id : null,
        cells: liveCells, // key: numeric (row * 16384 + column) -> cell object
        rowCount: DEFAULT_ROWS,
        columnCount: DEFAULT_COLUMNS,
        serverRowCount: DEFAULT_ROWS,
        serverColumnCount: DEFAULT_COLUMNS,
        hasMore: false,
        selectedRow: 0,
        selectedColumn: 0,
        // Full selection bounds (start..end inclusive), used by the Sort
        // toolbar action. Falls back to the anchor cell when Univer reports
        // a single-cell selection.
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        busy: false,
        viewportSeq: 0,
        snapshots: [],
        grants: [],
        ranges: [],
        freeze: { freeze_rows: 0, freeze_columns: 0 },
        validations: [],
        conditionalFormats: [],
        filters: [],
        hiddenRows: new Set(),
        conditionalStyleCache: new Map(),
        presence: [],
        presenceTimer: null,
        syncTimer: null,
        syncPolling: false,
        liveHandler: null,
        disposed: false,
        error: null,
        // Permission metadata (server-authoritative; never client-claimed).
        // The workbook response nests the viewer's effective access under
        // ``my_permissions``; the viewport response exposes it at the top
        // level, and loadViewport() refreshes both from there.
        // FAIL CLOSED: an absent projection must render read-only, not
        // editable. `!== false` treated a missing/failed projection as a full
        // edit grant; every sibling gate in the client uses `=== true`
        // (artifact workspaces, resolveArtifactCanDelete). loadViewport()
        // replaces this with the viewport's own can_edit when it lands.
        canEdit: workbook.my_permissions?.can_edit === true,
        readOnlyRanges: Array.isArray(workbook.my_permissions?.read_only_ranges)
            ? workbook.my_permissions.read_only_ranges
            : [],
        // Renderer + edit pipeline (Univer only).
        undoStack: [],
        redoStack: [],
        pendingOps: [],
        pendingTimer: null,
        pendingFlushing: false,
        univerHandle: null,
        univerMounting: false,
        scrollObserver: null,
        lastRemoteRevision: 0,
        formatRulesPanel: null,
        validationPanel: null,
        commentsPanel: null,
        filterPanel: null,
        // Client-side formula runtime: formulas are evaluated locally for
        // instant feedback (the server still persists the formula text and
        // remains the source of truth for the stored value).
        formulaRuntime: new ClientFormulaRuntime(liveCells),
        // Dynamic formatting: content-aware display + auto-fit suggestions.
        dynamicFormatting: true,
    };

    const root = document.createElement('section');
    // Shared domain-workspace surface (e2e suite contract) + app styling.
    root.className = 'plexisum-workspace plexisuite-domain-workspace';
    root.setAttribute('aria-label', `${state.title} workbook workspace`);

    const toolbar = document.createElement('div');
    toolbar.className = 'plexisum-toolbar';

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn btn-secondary btn-sm';
    back.append(createIcon('arrow-left'));
    back.appendChild(document.createTextNode(' Back'));
    if (typeof onBack === 'function') back.addEventListener('click', onBack);
    toolbar.appendChild(back);

    const title = document.createElement('strong');
    title.className = 'plexisum-title';
    title.textContent = state.title;
    toolbar.appendChild(title);

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'btn btn-secondary btn-sm';
    pinBtn.setAttribute('aria-label', state.pinned ? 'Unpin workbook' : 'Pin workbook');
    pinBtn.addEventListener('click', () => void togglePin());
    toolbar.appendChild(pinBtn);

    function updatePinButton() {
        pinBtn.innerHTML = '';
        pinBtn.append(createIcon(state.pinned ? 'push-pin' : 'push-pin-simple'));
        pinBtn.appendChild(document.createTextNode(state.pinned ? ' Pinned' : ' Pin'));
        pinBtn.setAttribute('aria-label', state.pinned ? 'Unpin workbook' : 'Pin workbook');
    }

    async function togglePin() {
        const next = !state.pinned;
        const result = await pinSumWorkbook(state.workbookId, next);
        if (result?.error) {
            window.showToast(`Could not ${next ? 'pin' : 'unpin'} workbook: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.pinned = result.pinned === true;
        updatePinButton();
        window.showToast(state.pinned ? 'Workbook pinned' : 'Workbook unpinned', 'success');
    }

    const revision = document.createElement('span');
    revision.className = 'plexisum-revision';
    revision.setAttribute('role', 'status');
    toolbar.appendChild(revision);

    const spacer = document.createElement('span');
    spacer.className = 'plexisum-toolbar-spacer';
    toolbar.appendChild(spacer);

    const csvExport = document.createElement('button');
    csvExport.type = 'button';
    csvExport.className = 'btn btn-secondary btn-sm';
    csvExport.append(createIcon('download-simple'));
    csvExport.appendChild(document.createTextNode(' Export CSV'));
    csvExport.addEventListener('click', () => void exportCsv());
    toolbar.appendChild(csvExport);

    const csvImport = document.createElement('button');
    csvImport.type = 'button';
    csvImport.className = 'btn btn-secondary btn-sm';
    csvImport.append(createIcon('upload-simple'));
    csvImport.appendChild(document.createTextNode(' Import CSV'));
    csvImport.addEventListener('click', () => void importCsv());
    toolbar.appendChild(csvImport);

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'btn btn-secondary btn-sm';
    undoBtn.append(createIcon('arrow-counter-clockwise'));
    undoBtn.appendChild(document.createTextNode(' Undo'));
    undoBtn.title = 'Undo (Ctrl+Z)';
    undoBtn.setAttribute('aria-label', 'Undo (Ctrl+Z)');
    undoBtn.disabled = true;
    undoBtn.addEventListener('click', () => void undoLastEdit());
    toolbar.appendChild(undoBtn);

    const redoBtn = document.createElement('button');
    redoBtn.type = 'button';
    redoBtn.className = 'btn btn-secondary btn-sm';
    redoBtn.append(createIcon('arrow-clockwise'));
    redoBtn.appendChild(document.createTextNode(' Redo'));
    redoBtn.title = 'Redo (Ctrl+Shift+Z)';
    redoBtn.setAttribute('aria-label', 'Redo (Ctrl+Shift+Z)');
    redoBtn.disabled = true;
    redoBtn.addEventListener('click', () => void redoLastEdit());
    toolbar.appendChild(redoBtn);

    const formatRulesBtn = document.createElement('button');
    formatRulesBtn.type = 'button';
    formatRulesBtn.className = 'btn btn-secondary btn-sm';
    formatRulesBtn.append(createIcon('palette'));
    formatRulesBtn.appendChild(document.createTextNode(' Format rules'));
    formatRulesBtn.addEventListener('click', () => void openFormatRulesPanel());
    toolbar.appendChild(formatRulesBtn);

    // Freeze panes at the current selection (toggle off when already frozen
    // at that position). The server owns the freeze state; Univer's own
    // freeze commands are also persisted through onPresentationChange.
    const freezeBtn = document.createElement('button');
    freezeBtn.type = 'button';
    freezeBtn.className = 'btn btn-secondary btn-sm';
    freezeBtn.append(createIcon('snowflake'));
    freezeBtn.appendChild(document.createTextNode(' Freeze'));
    freezeBtn.title = 'Freeze rows/columns above and left of the selection';
    freezeBtn.setAttribute('aria-label', 'Freeze panes');
    freezeBtn.addEventListener('click', () => void toggleFreeze());
    toolbar.appendChild(freezeBtn);

    // Sort the selected range by the anchor column. The server computes the
    // sort and replies with a new revision; the workspace reloads the
    // viewport so the engine repaints the sorted cells.
    const sortAscBtn = document.createElement('button');
    sortAscBtn.type = 'button';
    sortAscBtn.className = 'btn btn-secondary btn-sm';
    sortAscBtn.append(createIcon('sort-ascending'));
    sortAscBtn.appendChild(document.createTextNode(' Sort A→Z'));
    sortAscBtn.title = 'Sort the selected range by the first column, ascending';
    sortAscBtn.setAttribute('aria-label', 'Sort ascending');
    sortAscBtn.addEventListener('click', () => void sortSelection('asc'));
    toolbar.appendChild(sortAscBtn);

    const sortDescBtn = document.createElement('button');
    sortDescBtn.type = 'button';
    sortDescBtn.className = 'btn btn-secondary btn-sm';
    sortDescBtn.append(createIcon('sort-descending'));
    sortDescBtn.appendChild(document.createTextNode(' Sort Z→A'));
    sortDescBtn.title = 'Sort the selected range by the first column, descending';
    sortDescBtn.setAttribute('aria-label', 'Sort descending');
    sortDescBtn.addEventListener('click', () => void sortSelection('desc'));
    toolbar.appendChild(sortDescBtn);

    // Auto-fit columns to their content (dynamic formatting). Measures the
    // widest visible value per column and asks the renderer to resize.
    const autoFitBtn = document.createElement('button');
    autoFitBtn.type = 'button';
    autoFitBtn.className = 'btn btn-secondary btn-sm';
    autoFitBtn.append(createIcon('arrows-out-cardinal'));
    autoFitBtn.appendChild(document.createTextNode(' Auto-fit'));
    autoFitBtn.title = 'Resize columns to fit their content';
    autoFitBtn.setAttribute('aria-label', 'Auto-fit columns');
    autoFitBtn.addEventListener('click', () => void autoFitColumns());
    toolbar.appendChild(autoFitBtn);

    const chartBtn = document.createElement('button');
    chartBtn.type = 'button';
    chartBtn.className = 'btn btn-secondary btn-sm';
    chartBtn.append(createIcon('chart-bar'));
    chartBtn.appendChild(document.createTextNode(' Chart'));
    chartBtn.title = 'Chart the selected range';
    chartBtn.setAttribute('aria-label', 'Chart the selected range');
    chartBtn.addEventListener('click', () => void openChartPanel());
    toolbar.appendChild(chartBtn);

    const pivotBtn = document.createElement('button');
    pivotBtn.type = 'button';
    pivotBtn.className = 'btn btn-secondary btn-sm';
    pivotBtn.append(createIcon('table'));
    pivotBtn.appendChild(document.createTextNode(' Pivot'));
    pivotBtn.title = 'Summarize the selected range as a pivot table';
    pivotBtn.setAttribute('aria-label', 'Pivot table');
    pivotBtn.addEventListener('click', () => void openPivotPanel());
    toolbar.appendChild(pivotBtn);

    const sparklineBtn = document.createElement('button');
    sparklineBtn.type = 'button';
    sparklineBtn.className = 'btn btn-secondary btn-sm';
    sparklineBtn.append(createIcon('pulse'));
    sparklineBtn.appendChild(document.createTextNode(' Sparklines'));
    sparklineBtn.title = 'Preview in-cell sparklines for the selected range';
    sparklineBtn.setAttribute('aria-label', 'Sparklines');
    sparklineBtn.addEventListener('click', () => void openSparklinePanel());
    toolbar.appendChild(sparklineBtn);

    const featuresBtn = document.createElement('button');
    featuresBtn.type = 'button';
    featuresBtn.className = 'btn btn-secondary btn-sm';
    featuresBtn.append(createIcon('chart-pie'));
    featuresBtn.appendChild(document.createTextNode(' Features'));
    featuresBtn.title = 'Saved charts, pivots, and sparklines';
    featuresBtn.setAttribute('aria-label', 'Saved features');
    featuresBtn.addEventListener('click', () => void openFeaturesPanel());
    toolbar.appendChild(featuresBtn);

    const validationBtn = document.createElement('button');
    validationBtn.type = 'button';
    validationBtn.className = 'btn btn-secondary btn-sm';
    validationBtn.append(createIcon('check-square'));
    validationBtn.appendChild(document.createTextNode(' Validation'));
    validationBtn.title = 'Manage data-validation rules for this sheet';
    validationBtn.setAttribute('aria-label', 'Data validation rules');
    validationBtn.addEventListener('click', () => void openValidationPanel());
    toolbar.appendChild(validationBtn);

    const commentsBtn = document.createElement('button');
    commentsBtn.type = 'button';
    commentsBtn.className = 'btn btn-secondary btn-sm';
    commentsBtn.append(createIcon('chat-circle'));
    commentsBtn.appendChild(document.createTextNode(' Comments'));
    commentsBtn.title = 'Comments on the selected cell';
    commentsBtn.setAttribute('aria-label', 'Cell comments');
    commentsBtn.addEventListener('click', () => void openCommentsPanel());
    toolbar.appendChild(commentsBtn);

    const filterBtn = document.createElement('button');
    filterBtn.type = 'button';
    filterBtn.className = 'btn btn-secondary btn-sm';
    filterBtn.append(createIcon('funnel'));
    filterBtn.appendChild(document.createTextNode(' Filter'));
    filterBtn.title = 'Filter rows by column value';
    filterBtn.setAttribute('aria-label', 'Column filters');
    filterBtn.addEventListener('click', () => void openFilterPanel());
    toolbar.appendChild(filterBtn);

    // Data hub: what-if analysis (goal seek, data tables, scenarios), named
    // ranges, and print layout — Excel's Data tab, reachable from one button
    // so the toolbar stays readable.
    const dataBtn = document.createElement('button');
    dataBtn.type = 'button';
    dataBtn.className = 'btn btn-secondary btn-sm';
    dataBtn.append(createIcon('calculator'));
    dataBtn.appendChild(document.createTextNode(' Data'));
    dataBtn.title = 'What-if analysis, named ranges, and print layout';
    dataBtn.setAttribute('aria-label', 'Data tools');
    dataBtn.addEventListener('click', () => void openDataHubPanel());
    toolbar.appendChild(dataBtn);

    const readOnlyBanner = document.createElement('div');
    readOnlyBanner.className = 'plexisum-readonly-banner';
    readOnlyBanner.setAttribute('role', 'status');
    readOnlyBanner.style.display = 'none';
    root.appendChild(readOnlyBanner);

    function updatePermissionUi() {
        const canEdit = state.canEdit && !state.busy;
        readOnlyBanner.style.display = state.canEdit ? 'none' : 'block';
        readOnlyBanner.textContent = state.canEdit
            ? ''
            : 'This workbook is view-only. Ask the owner for edit access to make changes.';
        // Edit-surface actions are disabled for view-only viewers. The server
        // enforces permissions regardless; this is purely cosmetic.
        const editActions = [
            formatRulesBtn,
            freezeBtn,
            sortAscBtn,
            sortDescBtn,
            validationBtn,
            commentsBtn,
            filterBtn,
            dataBtn,
            templateBtn,
            ...Array.from(formatBar.querySelectorAll('button')),
        ];
        editActions.forEach((button) => {
            if (button && !button.hasAttribute('data-always-enabled')) {
                button.disabled = !canEdit;
            }
        });
        const formulaInput = root.querySelector('.plexisum-formula-input');
        if (formulaInput) formulaInput.disabled = !state.canEdit;
        if (state.canEdit) {
            gridHostEl.classList.remove('is-readonly');
        } else {
            gridHostEl.classList.add('is-readonly');
        }
        if (state.univerHandle && typeof state.univerHandle.setReadOnly === 'function') {
            state.univerHandle.setReadOnly(!state.canEdit);
        }
    }

    const snapshotBtn = document.createElement('button');
    snapshotBtn.type = 'button';
    snapshotBtn.className = 'btn btn-secondary btn-sm';
    snapshotBtn.append(createIcon('camera'));
    snapshotBtn.appendChild(document.createTextNode(' Snapshot'));
    snapshotBtn.addEventListener('click', () => void takeSnapshot());
    toolbar.appendChild(snapshotBtn);

    const shareBtn = document.createElement('button');
    shareBtn.type = 'button';
    shareBtn.className = 'btn btn-secondary btn-sm';
    shareBtn.append(createIcon('share-network'));
    shareBtn.appendChild(document.createTextNode(' Share'));
    shareBtn.addEventListener('click', () => void openSharePanel());
    toolbar.appendChild(shareBtn);

    const templateBtn = document.createElement('button');
    templateBtn.type = 'button';
    templateBtn.className = 'btn btn-secondary btn-sm';
    templateBtn.setAttribute('aria-label', 'Toggle template');
    templateBtn.addEventListener('click', () => void toggleTemplate());
    toolbar.appendChild(templateBtn);

    function updateTemplateButton() {
        templateBtn.innerHTML = '';
        templateBtn.append(createIcon('copy'));
        templateBtn.appendChild(document.createTextNode(
            state.isTemplate ? ' Template' : ' Save as template',
        ));
        templateBtn.title = state.isTemplate
            ? 'Unmark this workbook as a template'
            : 'Mark this workbook as a reusable template';
    }

    async function toggleTemplate() {
        const next = !state.isTemplate;
        const result = await setSumWorkbookTemplate(state.workbookId, next);
        if (result?.error) {
            window.showToast(`Could not ${next ? 'save' : 'unmark'} template: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.isTemplate = result.is_template === true;
        updateTemplateButton();
        window.showToast(state.isTemplate ? 'Saved as a template' : 'Template removed', 'success');
    }

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'btn btn-secondary btn-sm';
    lockBtn.append(createIcon('lock'));
    lockBtn.appendChild(document.createTextNode(' Ranges'));
    lockBtn.addEventListener('click', () => void openRangePanel());
    toolbar.appendChild(lockBtn);

    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'btn btn-secondary btn-sm';
    downloadBtn.append(createIcon('file-arrow-down'));
    downloadBtn.appendChild(document.createTextNode(' Download'));
    downloadBtn.addEventListener('click', () => void downloadWorkbookFile());
    toolbar.appendChild(downloadBtn);

    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'btn btn-secondary btn-sm';
    uploadBtn.append(createIcon('file-arrow-up'));
    uploadBtn.appendChild(document.createTextNode(' Upload'));
    uploadBtn.addEventListener('click', () => void uploadWorkbookFile());
    toolbar.appendChild(uploadBtn);

    const xlsxExport = document.createElement('button');
    xlsxExport.type = 'button';
    xlsxExport.className = 'btn btn-secondary btn-sm';
    xlsxExport.append(createIcon('file-xls'));
    xlsxExport.appendChild(document.createTextNode(' Export XLSX'));
    xlsxExport.addEventListener('click', () => void exportXlsx());
    toolbar.appendChild(xlsxExport);

    const xlsxImport = document.createElement('button');
    xlsxImport.type = 'button';
    xlsxImport.className = 'btn btn-secondary btn-sm';
    xlsxImport.append(createIcon('file-xls'));
    xlsxImport.appendChild(document.createTextNode(' Import XLSX'));
    xlsxImport.addEventListener('click', () => void importXlsx());
    toolbar.appendChild(xlsxImport);

    const versionsBtn = document.createElement('button');
    versionsBtn.type = 'button';
    versionsBtn.className = 'btn btn-secondary btn-sm';
    versionsBtn.append(createIcon('history'));
    versionsBtn.appendChild(document.createTextNode(' Versions'));
    versionsBtn.addEventListener('click', () => void openVersionsPanel());
    toolbar.appendChild(versionsBtn);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-danger btn-sm';
    deleteBtn.append(createIcon('trash'));
    deleteBtn.appendChild(document.createTextNode(' Delete'));
    deleteBtn.addEventListener('click', () => void deleteWorkbook());
    toolbar.appendChild(deleteBtn);

    // Group the long command surface into a real ribbon. The buttons keep
    // their existing handlers and disabled-state wiring; this only moves
    // them into labelled groups so the commands stay findable.
    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'btn btn-secondary btn-sm';
    settingsBtn.append(createIcon('gear-six'));
    settingsBtn.appendChild(document.createTextNode(' Settings'));
    settingsBtn.title = 'Open Sum settings';
    settingsBtn.addEventListener('click', () => {
        window.location.href = '/settings#plexisum';
    });

    const ribbon = document.createElement('div');
    ribbon.className = 'plexisum-ribbon';
    ribbon.setAttribute('aria-label', 'Workbook commands');
    const ribbonGroups = [
        {
            label: 'File',
            buttons: [csvImport, csvExport, uploadBtn, downloadBtn, xlsxImport, xlsxExport, snapshotBtn, versionsBtn],
        },
        {
            label: 'Edit',
            buttons: [undoBtn, redoBtn, formatRulesBtn, freezeBtn, sortAscBtn, sortDescBtn, autoFitBtn],
        },
        {
            label: 'Analyze',
            buttons: [chartBtn, pivotBtn, sparklineBtn, featuresBtn, validationBtn, commentsBtn, filterBtn, dataBtn],
        },
        {
            label: 'Share',
            buttons: [shareBtn, templateBtn, lockBtn, pinBtn, settingsBtn, deleteBtn],
        },
    ];
    for (const group of ribbonGroups) {
        const section = document.createElement('div');
        section.className = 'plexisum-ribbon-group';
        const label = document.createElement('span');
        label.className = 'plexisum-ribbon-label';
        label.textContent = group.label;
        section.appendChild(label);
        const row = document.createElement('div');
        row.className = 'plexisum-ribbon-row';
        for (const button of group.buttons) row.appendChild(button);
        section.appendChild(row);
        ribbon.appendChild(section);
    }

    root.appendChild(toolbar);
    root.appendChild(ribbon);

    const formatBar = document.createElement('div');
    formatBar.className = 'plexisum-format-bar';
    formatBar.setAttribute('aria-label', 'Formatting toolbar');

    function formatButton(label, icon, title, activeKey) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'plexisum-format-btn';
        button.setAttribute('aria-label', title);
        button.setAttribute('title', title);
        button.dataset.formatKey = activeKey;
        button.appendChild(createIcon(icon));
        formatBar.appendChild(button);
        return button;
    }

    const boldBtn = formatButton('B', 'text-b', 'Bold', 'bold');
    const italicBtn = formatButton('I', 'text-italic', 'Italic', 'italic');
    const underlineBtn = formatButton('U', 'text-underline', 'Underline', 'underline');

    const fontSize = document.createElement('select');
    fontSize.className = 'plexisum-format-select';
    fontSize.setAttribute('aria-label', 'Font size');
    [8, 10, 12, 14, 16, 18, 20, 24, 28, 32].forEach((size) => {
        const option = document.createElement('option');
        option.value = String(size);
        option.textContent = String(size);
        fontSize.appendChild(option);
    });
    fontSize.value = '12';
    formatBar.appendChild(fontSize);

    const textColor = document.createElement('input');
    textColor.type = 'color';
    textColor.className = 'plexisum-format-color';
    textColor.setAttribute('aria-label', 'Text color');
    textColor.value = '#000000';
    formatBar.appendChild(textColor);

    const fillColor = document.createElement('input');
    fillColor.type = 'color';
    fillColor.className = 'plexisum-format-color';
    fillColor.setAttribute('aria-label', 'Fill color');
    fillColor.value = '#ffffff';
    formatBar.appendChild(fillColor);

    const alignLeft = formatButton('Left', 'text-align-left', 'Align left', 'align');
    alignLeft.dataset.align = 'left';
    const alignCenter = formatButton('Center', 'text-align-center', 'Align center', 'align');
    alignCenter.dataset.align = 'center';
    const alignRight = formatButton('Right', 'text-align-right', 'Align right', 'align');
    alignRight.dataset.align = 'right';

    boldBtn.addEventListener('click', () => void applyFormat({ bold: !currentCellStyle().bold }));
    italicBtn.addEventListener('click', () => void applyFormat({ italic: !currentCellStyle().italic }));
    underlineBtn.addEventListener('click', () => void applyFormat({ underline: !currentCellStyle().underline }));
    fontSize.addEventListener('change', () => void applyFormat({ fontSize: Number(fontSize.value) }));
    textColor.addEventListener('input', () => void applyFormat({ color: textColor.value }));
    fillColor.addEventListener('input', () => void applyFormat({ fill: { color: fillColor.value } }));
    [alignLeft, alignCenter, alignRight].forEach((button) => {
        button.addEventListener('click', () => void applyFormat({ align: button.dataset.align }));
    });

    // Cell-style presets: apply a named style (Header/Accent/Currency/…)
    // across the current selection in one click, mirroring Excel's cell
    // styles gallery.
    const stylePreset = document.createElement('select');
    stylePreset.className = 'plexisum-format-select';
    stylePreset.setAttribute('aria-label', 'Cell style presets');
    stylePreset.title = 'Apply a named cell style to the selection';
    const stylePlaceholder = document.createElement('option');
    stylePlaceholder.value = '';
    stylePlaceholder.textContent = 'Styles';
    stylePreset.appendChild(stylePlaceholder);
    for (const [id] of Object.entries(STYLE_PRESETS)) {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = id;
        stylePreset.appendChild(option);
    }
    stylePreset.addEventListener('change', () => {
        const id = stylePreset.value;
        if (!id) return;
        void applyFormatRange(STYLE_PRESETS[id]);
        stylePreset.value = '';
    });
    formatBar.appendChild(stylePreset);

    root.appendChild(formatBar);

    const formulaBar = document.createElement('div');
    formulaBar.className = 'plexisum-formula-bar';
    const address = document.createElement('span');
    address.className = 'plexisum-address';
    address.textContent = 'A1';
    const fx = document.createElement('span');
    fx.className = 'plexisum-fx';
    fx.textContent = 'fx';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'plexisum-formula-input';
    input.setAttribute('aria-label', 'Formula bar');
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commitFormulaInput();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            cancelEdit();
        }
    });
    input.addEventListener('blur', () => {
        if (state.busy) return;
        const cellData = state.cells.get(cellKey(state.selectedRow, state.selectedColumn));
        if (input.value !== displayValue(cellData)) commitFormulaInput();
    });
    formulaBar.append(address, fx, input);
    root.appendChild(formulaBar);

    // Column-header strip: a filter affordance per visible column. Rendered
    // above the Univer canvas so a user can click a column letter to filter
    // without opening the toolbar panel first.
    const columnHeaders = document.createElement('div');
    columnHeaders.className = 'plexisum-column-headers';
    columnHeaders.setAttribute('role', 'row');
    columnHeaders.setAttribute('aria-label', 'Column headers');
    root.appendChild(columnHeaders);

    const gridHost = document.createElement('div');
    gridHost.className = 'plexisum-grid-host';
    gridHost.setAttribute('aria-busy', 'true');
    root.appendChild(gridHost);

    const statusBar = document.createElement('div');
    statusBar.className = 'plexisum-statusbar';
    root.appendChild(statusBar);

    const sheetTabs = document.createElement('div');
    sheetTabs.className = 'plexisum-sheet-tabs';
    root.appendChild(sheetTabs);

    container.innerHTML = '';
    container.appendChild(root);

    const gridHostEl = gridHost;
    const statusEl = statusBar;

    const gridLoading = document.createElement('div');
    gridLoading.className = 'plexisum-grid-loading';
    gridLoading.setAttribute('aria-hidden', 'true');
    gridLoading.style.display = 'none';
    gridHostEl.appendChild(gridLoading);

    function setBusy(busy, message) {
        state.busy = busy;
        gridHostEl.setAttribute('aria-busy', String(busy));
        statusEl.classList.toggle('is-busy', busy);
        if (busy) {
            // Re-attach the spinner element if a renderer swap cleared the
            // host; the busy overlay must keep working over the Univer canvas.
            if (!gridHostEl.contains(gridLoading)) gridHostEl.appendChild(gridLoading);
            gridLoading.innerHTML = window.renderSpinner('md', 'sweep');
            gridLoading.style.display = 'flex';
        } else {
            gridLoading.style.display = 'none';
            gridLoading.innerHTML = '';
        }
        if (busy && message) setStatus(message);
    }

    function setStatus(message, tone) {
        statusEl.innerHTML = '';
        statusEl.classList.remove('is-error', 'is-warning', 'is-success');
        if (tone) statusEl.classList.add(`is-${tone}`);
        const text = document.createElement('span');
        text.textContent = message;
        statusEl.appendChild(text);
    }

    function updateRevisionLabel() {
        revision.textContent = `Rev ${state.revision}`;
        revision.setAttribute('aria-label', `Revision ${state.revision}`);
    }

    // ── conflict surfacing ────────────────────────────────────────────────
    // A write conflict (a 409 that survived the single revision retry) is a
    // real collision with another editor: the optimistic grid was reverted.
    // Surface it as a persistent banner offering to reload the authoritative
    // server copy — the live-workspace counterpart of the local viewer's
    // merge-conflict banner.
    let conflictBanner = null;

    function surfaceConflict(message) {
        if (!conflictBanner) {
            conflictBanner = renderConflictBanner({
                message,
                onReload: () => {
                    dismissConflict();
                    void loadViewport();
                },
                onDismiss: dismissConflict,
            });
            root.insertBefore(conflictBanner, formulaBar);
        } else {
            const copy = conflictBanner.querySelector('.plexisum-conflict-copy');
            if (copy) copy.textContent = message;
        }
        conflictBanner.classList.add('is-open');
    }

    function dismissConflict() {
        if (conflictBanner) conflictBanner.classList.remove('is-open');
    }

    function cellKey(row, column) {
        return row * 16384 + column;
    }

    function parseCellKey(key) {
        return { row: Math.floor(key / 16384), column: key % 16384 };
    }

    function openContextMenu(event, items) {
        const existing = document.querySelector('.plexisum-context-menu');
        if (existing) existing.remove();
        const menu = document.createElement('div');
        menu.className = 'plexisum-context-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Grid actions');
        for (const item of items) {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('role', 'menuitem');
            button.textContent = item.label;
            if (item.disabled) button.disabled = true;
            button.addEventListener('click', () => {
                menu.remove();
                item.action();
            });
            menu.appendChild(button);
        }
        document.body.appendChild(menu);
        menu.style.left = `${Math.max(4, Math.min(event.clientX, window.innerWidth - 180))}px`;
        menu.style.top = `${Math.max(4, Math.min(event.clientY, window.innerHeight - items.length * 34 - 12))}px`;
        const dismiss = (clickEvent) => {
            if (menu.contains(clickEvent.target)) return;
            menu.remove();
            document.removeEventListener('mousedown', dismiss, true);
            window.removeEventListener('blur', dismiss);
        };
        setTimeout(() => document.addEventListener('mousedown', dismiss, true), 0);
        window.addEventListener('blur', dismiss);
    }

    async function growGrid(rowsDelta, columnsDelta) {
        const fitted = fitBounds(
            state.rowCount + rowsDelta,
            state.columnCount + columnsDelta,
        );
        if (fitted.rows === state.rowCount && fitted.columns === state.columnCount) {
            window.showToast('Grid is at its render limit; export or narrow the view', 'warning');
            return;
        }
        state.rowCount = fitted.rows;
        state.columnCount = fitted.columns;
        await loadViewport();
    }

    function selectCell(row, column) {
        state.selectedRow = row;
        state.selectedColumn = column;
        const addressEl = root.querySelector('.plexisum-address');
        if (addressEl) addressEl.textContent = cellAddress(row, column);
        const cellData = state.cells.get(cellKey(row, column));
        const inputEl = root.querySelector('.plexisum-formula-input');
        if (inputEl) inputEl.value = displayValue(cellData);
        syncFormatButtons();
    }

    function cancelEdit() {
        const cellData = state.cells.get(cellKey(state.selectedRow, state.selectedColumn));
        const inputEl = root.querySelector('.plexisum-formula-input');
        if (inputEl) inputEl.value = displayValue(cellData);
        selectCell(state.selectedRow, state.selectedColumn);
    }

    function commitFormulaInput() {
        const inputEl = root.querySelector('.plexisum-formula-input');
        const raw = inputEl ? inputEl.value : '';
        if (raw === displayValue(state.cells.get(cellKey(state.selectedRow, state.selectedColumn)))) {
            selectCell(state.selectedRow, state.selectedColumn);
            return;
        }
        void commitCell(state.selectedRow, state.selectedColumn, raw);
    }

    async function commitCell(row, column, raw) {
        if (!state.canEdit) {
            window.showToast('This workbook is view-only', 'warning');
            return;
        }
        const parsed = classifyValue(raw);
        const previous = state.cells.get(cellKey(row, column)) || {};
        const nextCell = {
            value_type: parsed.value_type,
            value: parsed.value,
            formula: parsed.value_type === 'formula' ? parsed.value : null,
            style: previous.style || null,
            revision: state.revision,
        };
        // Optimistic local echo: paint the edit immediately, then queue the
        // idempotent operation for the debounced flush below. The flush uses
        // the SAME operation_id, so a retry or redelivery stays idempotent.
        state.cells.set(cellKey(row, column), nextCell);
        // Client-side formula evaluation: compute the formula locally (and any
        // dependents) so the grid shows the result instantly without waiting
        // for the server round-trip. The server still persists the formula.
        if (parsed.value_type === 'formula') {
            state.formulaRuntime.recalc.registerFormula(row, column, parsed.value, extractRefs);
            const results = state.formulaRuntime.recomputeAffected([{ row, column }]);
            for (const [key, value] of results) {
                const cell = state.cells.get(key);
                if (cell) cell.computed = value;
            }
        } else {
            // A value edit can invalidate formulas that referenced the old
            // value; recompute just the dependents. Only a full re-index
            // when the cell previously held a formula (its old dependency
            // edges must be dropped); plain value edits leave the
            // dependency graph untouched, so re-indexing the whole sheet
            // on every keystroke would be O(n) work for a no-op.
            if (previous.formula) {
                state.formulaRuntime.indexFormulas();
            }
            const results = state.formulaRuntime.recomputeAffected([{ row, column }]);
            for (const [key, value] of results) {
                const cell = state.cells.get(key);
                if (cell) cell.computed = value;
            }
        }
        if (state.univerHandle) {
            state.univerHandle.setViewport({ cells: [{ row, column, ...nextCell }] });
        }
        selectCell(row, column);
        const payload = {
            operation_id: newOperationId(),
            operation_type: 'set_cell',
            base_revision: state.revision,
            cells: [{
                row,
                column,
                value_type: parsed.value_type,
                value: parsed.value,
                formula: parsed.value_type === 'formula' ? parsed.value : null,
                style: previous.style || null,
            }],
        };
        pushUndo(
            'set_cell',
            [cellEntry(row, column, nextCell)],
            [cellEntry(row, column, previous)],
        );
        enqueueCellOp(payload);
        // Formulas are now computed client-side, so there is no need to block
        // on a server round-trip to display the result. The flush still
        // persists the formula text in the background.
        if (parsed.value_type === 'formula') {
            void flushPendingOps();
        }
    }

    function currentCellStyle() {
        const cellData = state.cells.get(
            cellKey(state.selectedRow, state.selectedColumn),
        );
        return cellData?.style || {};
    }

    async function applyFormat(stylePatch) {
        if (state.busy || !state.canEdit) return;
        const row = state.selectedRow;
        const column = state.selectedColumn;
        const previous = state.cells.get(cellKey(row, column)) || {};
        const merged = { ...currentCellStyle(), ...stylePatch };
        const nextCell = { ...previous, style: merged, revision: state.revision };
        // Optimistic echo for the format toggle, then debounced flush. In
        // Univer mode the style is painted into the engine as the cell's `s`
        // key so bold/italic/color/fill/alignment apply to the canvas.
        state.cells.set(cellKey(row, column), nextCell);
        // Keep the formula runtime's numeric-keyed shadow index in sync:
        // the cell object was replaced (spread) even though only the style
        // changed, so the fast resolver must see the new object.
        state.formulaRuntime.syncCells([{ row, column }]);
        if (state.univerHandle) {
            state.univerHandle.setViewport({ cells: [{ row, column, ...nextCell }] });
        }
        selectCell(row, column);
        syncFormatButtons(merged);
        const payload = {
            operation_id: newOperationId(),
            operation_type: 'set_format',
            base_revision: state.revision,
            cells: [{ row, column, style: merged }],
        };
        pushUndo(
            'set_format',
            [cellEntry(row, column, nextCell)],
            [cellEntry(row, column, previous)],
        );
        enqueueCellOp(payload);
    }

    async function applyFormatRange(stylePatch) {
        if (state.busy || !state.canEdit) return;
        const { startRow, startColumn, endRow, endColumn } = state.selectedRange;
        const r0 = Math.min(startRow, endRow);
        const r1 = Math.max(startRow, endRow);
        const c0 = Math.min(startColumn, endColumn);
        const c1 = Math.max(startColumn, endColumn);
        const cellCount = (r1 - r0 + 1) * (c1 - c0 + 1);
        // Bound a single style application so an accidental full-column
        // selection can't generate a million-cell op.
        if (cellCount > 10000) {
            window.showToast('Select a smaller range (max 10,000 cells) to apply a style preset.', 'warning');
            return;
        }
        const changes = [];
        const forward = [];
        const inverse = [];
        for (let r = r0; r <= r1; r += 1) {
            for (let c = c0; c <= c1; c += 1) {
                if (isProtectedCell(r, c)) continue;
                const previous = state.cells.get(cellKey(r, c)) || {};
                const merged = { ...(previous.style || {}), ...stylePatch };
                const nextCell = { ...previous, style: merged, revision: state.revision };
                state.cells.set(cellKey(r, c), nextCell);
                changes.push({ row: r, column: c });
                forward.push(cellEntry(r, c, nextCell));
                inverse.push(cellEntry(r, c, previous));
            }
        }
        if (!changes.length) return;
        state.formulaRuntime.syncCells(changes);
        if (state.univerHandle) {
            state.univerHandle.setViewport({
                cells: changes.map(({ row, column }) => ({
                    row,
                    column,
                    ...state.cells.get(cellKey(row, column)),
                })),
            });
        }
        selectCell(state.selectedRow, state.selectedColumn);
        const payload = {
            operation_id: newOperationId(),
            operation_type: 'set_format',
            base_revision: state.revision,
            cells: changes.map(({ row, column }) => ({
                row,
                column,
                style: state.cells.get(cellKey(row, column)).style,
            })),
        };
        pushUndo('set_format', forward, inverse);
        enqueueCellOp(payload);
    }

    function syncFormatButtons(style) {
        const current = style || currentCellStyle();
        boldBtn.classList.toggle('is-active', Boolean(current.bold));
        italicBtn.classList.toggle('is-active', Boolean(current.italic));
        underlineBtn.classList.toggle('is-active', Boolean(current.underline));
        if (current.fontSize) fontSize.value = String(current.fontSize);
        if (current.color) textColor.value = current.color;
        if (current.fill?.color) fillColor.value = current.fill.color;
        [alignLeft, alignCenter, alignRight].forEach((button) => {
            button.classList.toggle('is-active', button.dataset.align === (current.align || 'left'));
        });
    }

    // ── permission-aware editing ───────────────────────────────────────────

    function isProtectedCell(row, column) {
        return cellInReadOnlyRanges(row, column, state.readOnlyRanges);
    }

    function cellEntry(row, column, cell) {
        return {
            row,
            column,
            value_type: cell?.value_type || 'blank',
            value: cell?.value ?? null,
            formula: cell?.formula || null,
            style: cell?.style || null,
            // Keep the server-computed formula value so undo/redo paints in
            // Univer mode can render the computed result instead of the raw
            // formula text (the engine has no formula worker).
            computed: cell?.computed ?? null,
        };
    }

    // ── optimistic edit pipeline (local echo + debounced flush) ─────────────

    // Client-side write-ahead log: every queued op is persisted to IndexedDB
    // before it is sent, and removed only once the server acks it. Survives
    // page reloads; replayWorkbookWal() re-applies the survivors idempotently.
    let wal = null;

    async function openWal() {
        if (wal) return wal;
        wal = new ClientWAL(state.workbookId);
        await wal.open();
        return wal;
    }

    async function appendWal(payload) {
        try {
            const store = await openWal();
            await store.appendOp({ ...payload, sheet_id: state.activeSheetId });
        } catch (error) {
            // Best-effort: a WAL write failure must never block an edit.
            console.warn('[PlexiSum] WAL append failed:', error);
        }
    }

    async function removeWal(operationId) {
        if (!wal) return;
        try {
            await wal.removeOp(operationId);
        } catch (error) {
            console.warn('[PlexiSum] WAL remove failed:', error);
        }
    }

    function enqueueCellOp(payload) {
        if (state.disposed) return;
        state.pendingOps.push(payload);
        void appendWal(payload);
        scheduleFlush();
    }

    function scheduleFlush() {
        if (state.pendingTimer) window.clearTimeout(state.pendingTimer);
        state.pendingTimer = window.setTimeout(() => void flushPendingOps(), 450);
    }

    async function flushPendingOps() {
        if (state.pendingTimer) {
            window.clearTimeout(state.pendingTimer);
            state.pendingTimer = null;
        }
        // A flush is already draining the queue (the loop re-checks
        // pendingOps.length, so ops enqueued since it started are included).
        // Await its REAL outcome instead of optimistically reporting success,
        // so an undo whose op fails in that run can still restore its stacks.
        if (state.pendingFlushing && state.flushPromise) {
            try {
                return await state.flushPromise;
            } catch {
                return false;
            }
        }
        // Resolves true when every queued op was persisted (or there was
        // nothing to flush); callers like undo/redo restore their stacks and
        // repaint from the server when it resolves false.
        if (state.pendingFlushing || !state.pendingOps.length) return true;
        state.pendingFlushing = true;
        const count = state.pendingOps.length;
        setBusy(true, `Saving ${count} cell${count === 1 ? '' : 's'}...`);
        const run = async () => {
            try {
                while (state.pendingOps.length && !state.disposed) {
                    const payload = state.pendingOps[0];
                    let result = await applySumOperation(
                        state.workbookId,
                        state.activeSheetId,
                        payload,
                    );
                    if (result?.error && result.error.code === 409) {
                        // Another writer advanced the revision while we typed;
                        // refetch and re-apply this op once. The operation_id
                        // is stable, so idempotency is preserved server-side.
                        const fresh = await getSumWorkbook(state.workbookId);
                        if (!fresh?.error) {
                            state.revision = Number(fresh.current_revision) || state.revision;
                            payload.base_revision = state.revision;
                            result = await applySumOperation(
                                state.workbookId,
                                state.activeSheetId,
                                payload,
                            );
                        }
                    }
                    if (result?.error) {
                        state.pendingOps.length = 0;
                        setStatus(result.error.message || 'Could not save cell', 'error');
                        window.showToast(`Could not save cell: ${result.error.message || 'request failed'}`, 'error');
                        // A write conflict (409) means another editor advanced
                        // the revision while we typed: the optimistic paint was
                        // reverted, so surface it and offer the server copy.
                        if (Number(result.error.code) === 409) {
                            surfaceConflict(
                                'Another editor changed this workbook, so your unsaved edits could not be saved and were reverted. Reload the server copy to continue.',
                            );
                        }
                        // The optimistic paint may now disagree with the server.
                        void loadViewport();
                        return false;
                    }
                    state.pendingOps.shift();
                    void removeWal(payload.operation_id);
                    state.revision = Number(result.revision) || state.revision + 1;
                    broadcastSumOp(
                        payload.operation_id,
                        payload.operation_type,
                        payload.base_revision,
                        payload.cells,
                    );
                }
                updateRevisionLabel();
                setStatus(
                    `Saved ${count} cell${count === 1 ? '' : 's'} at revision ${state.revision}`,
                    'success',
                );
                return true;
            } finally {
                setBusy(false);
                state.pendingFlushing = false;
            }
        };
        state.flushPromise = run();
        try {
            return await state.flushPromise;
        } finally {
            state.flushPromise = null;
        }
    }

    // ── undo / redo (server-backed in both renderers) ──────────────────────

    function pushUndo(operationType, forwardCells, inverseCells) {
        if (!state.canEdit) return;
        state.undoStack.push({ operation_type: operationType, forward: forwardCells, inverse: inverseCells });
        if (state.undoStack.length > 100) state.undoStack.shift();
        state.redoStack.length = 0;
        updateUndoRedoButtons();
    }

    function updateUndoRedoButtons() {
        undoBtn.disabled = !state.undoStack.length;
        redoBtn.disabled = !state.redoStack.length;
    }

    function applyCellsLocally(cells) {
        for (const cell of cells) {
            state.cells.set(cellKey(cell.row, cell.column), {
                value_type: cell.value_type || 'blank',
                value: cell.value,
                formula: cell.formula || null,
                computed: cell.computed ?? null,
                style: cell.style || null,
                revision: state.revision,
            });
        }
        // Keep the formula runtime's numeric-keyed shadow index in sync so
        // range aggregates see the undo/redo state (objects were replaced).
        state.formulaRuntime.syncCells(cells);
        // The canvas owns the grid surface, so paint the undo/redo delta into
        // the engine directly (the DOM re-render is a no-op). The server still
        // persists it via the pending flush.
        if (state.univerHandle) {
            state.univerHandle.setViewport({ cells });
            return;
        }
        selectCell(state.selectedRow, state.selectedColumn);
    }

    async function undoLastEdit() {
        const entry = state.undoStack.pop();
        if (!entry) return;
        updateUndoRedoButtons();
        state.redoStack.push(entry);
        applyCellsLocally(entry.inverse);
        enqueueCellOp({
            operation_id: newOperationId(),
            operation_type: entry.operation_type,
            base_revision: state.revision,
            cells: entry.inverse,
        });
        // The server is the history authority. If the inverse op was rejected
        // (a 409 that survived the single retry, or a network failure), undo
        // the local stack movement and repaint from the authoritative
        // viewport so the grid never claims an undo the server did not
        // persist. The operation_id is stable, so a later retry stays
        // idempotent. Restore by identity: a concurrent undo/redo may have
        // moved the stacks while the flush ran, and a blind pop() could then
        // remove the wrong entry.
        if (!(await flushPendingOps())) {
            if (state.redoStack[state.redoStack.length - 1] === entry) {
                state.redoStack.pop();
                state.undoStack.push(entry);
            }
            updateUndoRedoButtons();
            void loadViewport();
        }
    }
    async function redoLastEdit() {
        const entry = state.redoStack.pop();
        if (!entry) return;
        updateUndoRedoButtons();
        state.undoStack.push(entry);
        applyCellsLocally(entry.forward);
        enqueueCellOp({
            operation_id: newOperationId(),
            operation_type: entry.operation_type,
            base_revision: state.revision,
            cells: entry.forward,
        });
        if (!(await flushPendingOps())) {
            if (state.undoStack[state.undoStack.length - 1] === entry) {
                state.undoStack.pop();
                state.redoStack.push(entry);
            }
            updateUndoRedoButtons();
            void loadViewport();
        }
    }

    // ── Univer renderer mount (the only renderer) ──────────────────────────

    async function mountUniver() {
        if (state.disposed) return;
        state.univerMounting = true;
        setBusy(true, 'Starting Univer renderer...');
        // The Univer workbench renders its own DOM inside the host; clear any
        // prior surface (spinner, load-more bar) so the two never overlap.
        gridHostEl.innerHTML = '';
        try {
            const { mountUniverRenderer } = await import('./univer-renderer.js');
            const testHookEnabled = window.localStorage.getItem('plexisum.test-hook') === '1';
            // Render-quality preference: cap the engine's devicePixelRatio so
            // large workbooks can trade fidelity for GPU/CPU headroom. 0 (or
            // absent) disables the cap and renders at the device's native
            // ratio. The render bench sets the same key, so it still works.
            let maxPixelRatio;
            const pixelRatioSetting = window.localStorage.getItem('plexisum.maxPixelRatio');
            if (pixelRatioSetting !== null) {
                const override = Number(pixelRatioSetting);
                if (Number.isFinite(override) && override >= 0) maxPixelRatio = override;
            }
            state.univerHandle = await mountUniverRenderer(gridHostEl, {
                viewport: stateToViewport(),
                workbookId: state.workbookId,
                sheetId: state.activeSheetId,
                readOnly: !state.canEdit,
                readOnlyRanges: state.readOnlyRanges,
                debug: testHookEnabled,
                maxPixelRatio,
                onEdit: async (operation) => {
                    if (!state.canEdit) return;
                    // Protected ranges are enforced the same way as the
                    // classic grid: drop cells that fall inside a
                    // read-only range (structural ops keep their anchor
                    // cell; the server rejects them if they touch a
                    // protected area).
                    const isStructural = [
                        'insert_rows',
                        'insert_columns',
                        'delete_rows',
                        'delete_columns',
                    ].includes(operation.operation_type);
                    const cells = isStructural
                        ? operation.cells || []
                        : (operation.cells || []).filter(
                            (cell) => !isProtectedCell(Number(cell.row), Number(cell.column)),
                        );
                    if (!cells.length) return;
                    const payload = {
                        operation_id: newOperationId(),
                        operation_type: operation.operation_type,
                        base_revision: state.revision,
                        cells,
                    };
                    // Univer has already painted the edit; just persist it.
                    enqueueCellOp(payload);
                },
                // Keep the workspace chrome (formula bar + format toolbar)
                // tracking the engine's active cell: Univer paints to canvas,
                // so the workspace must learn selection changes through the
                // adapter instead of DOM events.
                // Univer emits freeze-pane and data-validation commands when
                // the user changes them through the engine's own UI. The
                // server owns those states, so persist each change via REST
                // and reload the viewport to repaint from the authoritative
                // snapshot (suppressed engine commands never reach here).
                onPresentationChange: async (change) => {
                    if (!state.canEdit || state.disposed) return;
                    try {
                        if (change?.kind === 'freeze') {
                            const result = await setSumFreeze(
                                state.workbookId,
                                state.activeSheetId,
                                Number(change.freeze_rows) || 0,
                                Number(change.freeze_columns) || 0,
                            );
                            if (result?.error) {
                                window.showToast(`Could not update freeze panes: ${result.error.message || 'request failed'}`, 'error');
                                return;
                            }
                            state.freeze = {
                                freeze_rows: Number(result.freeze_rows) || 0,
                                freeze_columns: Number(result.freeze_columns) || 0,
                            };
                            await loadViewport();
                            setStatus('Freeze panes updated', 'success');
                        } else if (change?.kind === 'validation') {
                            let savedMessage = null;
                            if (change.action === 'set' && change.rule) {
                                const result = await setSumValidation(
                                    state.workbookId,
                                    state.activeSheetId,
                                    change.rule,
                                );
                                if (result?.error) {
                                    window.showToast(`Could not save validation rule: ${result.error.message || 'request failed'}`, 'error');
                                    return;
                                }
                                savedMessage = 'Validation rule saved';
                            } else if (change.action === 'delete' && change.ruleId) {
                                const result = await deleteSumValidation(
                                    state.workbookId,
                                    state.activeSheetId,
                                    change.ruleId,
                                );
                                if (result?.error) {
                                    window.showToast(`Could not remove validation rule: ${result.error.message || 'request failed'}`, 'error');
                                    return;
                                }
                                savedMessage = 'Validation rule removed';
                            } else if (change.action === 'clear') {
                                const rules = state.validations || [];
                                for (const rule of rules) {
                                    await deleteSumValidation(state.workbookId, state.activeSheetId, rule.id);
                                }
                                savedMessage = 'Validation rules cleared';
                            }
                            await loadViewport();
                            if (savedMessage) setStatus(savedMessage, 'success');
                        }
                    } catch (error) {
                        window.showToast(`Could not save change: ${error?.message || 'request failed'}`, 'error');
                    }
                },
                onSelectionChange: (ranges) => {
                    if (state.disposed) return;
                    const range = Array.isArray(ranges) ? ranges[0] : null;
                    if (!range) return;
                    const row = Number(range.startRow);
                    const column = Number(range.startColumn);
                    if (Number.isNaN(row) || Number.isNaN(column)) return;
                    // Track the full selection bounds for the Sort action
                    // (anchor + extent; Univer end indices are inclusive).
                    const endRow = Number.isFinite(Number(range.endRow)) ? Number(range.endRow) : row;
                    const endColumn = Number.isFinite(Number(range.endColumn)) ? Number(range.endColumn) : column;
                    state.selectedRange = {
                        startRow: Math.min(row, endRow),
                        startColumn: Math.min(column, endColumn),
                        endRow: Math.max(row, endRow),
                        endColumn: Math.max(column, endColumn),
                    };
                    if (row === state.selectedRow && column === state.selectedColumn) {
                        return;
                    }
                    // selectCell syncs the formula bar + format bar; there is
                    // no DOM cell surface to focus.
                    selectCell(row, column);
                },
                onReady: () => {
                    setStatus('Univer renderer active', 'success');
                },
            });
            // Test hook: the e2e suite reads cell values back through the
            // engine to verify remote deltas. Opt-in via localStorage so the
            // production surface stays clean.
            if (testHookEnabled) {
                window.__plexisumSumHandle = state.univerHandle;
            }
            setBusy(false);
        } catch (error) {
            setStatus('Spreadsheet renderer could not start', 'error');
            window.showToast(
                `Spreadsheet renderer unavailable: ${error?.message || 'failed to load'}`,
                'error',
            );
            // Log the full failure so engine/environment incompatibilities are
            // diagnosable from the console instead of only a toast. Univer is
            // the only renderer: there is no fallback surface to switch to.
            console.error('PlexiSum: Univer renderer mount failed', error);
            // Show a retry button so the user can recover without a full page
            // reload. The button is placed inside the grid host so it
            // integrates with the existing busy/error chrome.
            const retryHost = gridHostEl;
            retryHost.innerHTML = '';
            const retryContainer = document.createElement('div');
            retryContainer.className = 'plexisum-grid-loading';
            retryContainer.style.display = 'flex';
            retryContainer.style.flexDirection = 'column';
            retryContainer.style.alignItems = 'center';
            retryContainer.style.gap = '12px';
            const retryIcon = createIcon('arrow-clockwise');
            retryIcon.style.fontSize = '32px';
            retryIcon.style.color = 'var(--error, #f87171)';
            retryContainer.appendChild(retryIcon);
            const retryMessage = document.createElement('span');
            retryMessage.textContent = error?.message || 'Failed to load spreadsheet engine';
            retryMessage.style.color = 'var(--text-secondary)';
            retryMessage.style.fontSize = 'var(--text-sm)';
            retryContainer.appendChild(retryMessage);
            const retryButton = document.createElement('button');
            retryButton.type = 'button';
            retryButton.className = 'btn btn-primary btn-sm';
            retryButton.append(createIcon('arrow-clockwise'));
            retryButton.appendChild(document.createTextNode(' Retry'));
            retryButton.addEventListener('click', () => void mountUniver());
            retryContainer.appendChild(retryButton);
            retryHost.appendChild(retryContainer);
        } finally {
            state.univerMounting = false;
            setBusy(false);
        }
    }

    function unmountUniver() {
        if (state.univerHandle) {
            try {
                state.univerHandle.dispose();
            } catch {
                // ignore
            }
            state.univerHandle = null;
            if (window.__plexisumSumHandle) window.__plexisumSumHandle = null;
        }
        gridHostEl.innerHTML = '';
    }

    function stateToViewport() {
        return {
            revision: state.revision,
            cells: Array.from(state.cells.entries()).map(([key, cell]) => {
                const { row, column } = parseCellKey(key);
                return { row, column, ...cell };
            }),
            // Presentation metadata so the FIRST mount paints freeze panes,
            // conditional formats, validations, filters, and hidden rows in
            // the same pass as the seeded cells (the initial seed uses this
            // payload before the first full loadViewport() round-trip lands).
            freeze: state.freeze,
            conditional_formats: state.conditionalFormats,
            validations: state.validations,
            filters: state.filters,
            hidden_rows: Array.from(state.hiddenRows),
            row_count: state.serverRowCount,
            column_count: state.serverColumnCount,
        };
    }

    // ── conditional formatting rules panel ──────────────────────────────────

    async function openFormatRulesPanel() {
        if (state.formatRulesPanel && document.contains(state.formatRulesPanel)) {
            state.formatRulesPanel.remove();
            state.formatRulesPanel = null;
            return;
        }
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Conditional formatting rules');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Conditional formatting</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body">
                <div class="plexisum-format-rules-list"></div>
                <hr>
                <div class="plexisum-format-rules-form">
                    <label>Rule type
                        <select class="cf-rule-type">
                            <option value="cell_value">Cell value</option>
                            <option value="text_contains">Text contains</option>
                            <option value="blank">Is blank</option>
                            <option value="duplicate">Duplicate values</option>
                        </select>
                    </label>
                    <label>Range
                        <input class="cf-range" placeholder="A1:C20" value="A1:C20">
                    </label>
                    <label>Operator
                        <select class="cf-operator">
                            <option value="gt">&gt;</option>
                            <option value="gte">≥</option>
                            <option value="lt">&lt;</option>
                            <option value="lte">≤</option>
                            <option value="eq">=</option>
                            <option value="neq">≠</option>
                        </select>
                    </label>
                    <label>Value <input class="cf-value" type="text"></label>
                    <label>Text <input class="cf-text" type="text" placeholder="substring"></label>
                    <label>Fill color <input class="cf-fill" type="color" value="#ffd7a7"></label>
                    <button type="button" class="btn btn-primary btn-sm cf-add">Add rule</button>
                </div>
            </div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => {
            panel.remove();
            state.formatRulesPanel = null;
        });
        root.appendChild(panel);
        state.formatRulesPanel = panel;

        const listEl = panel.querySelector('.plexisum-format-rules-list');
        const ruleType = panel.querySelector('.cf-rule-type');
        const operator = panel.querySelector('.cf-operator');
        const valueInput = panel.querySelector('.cf-value');
        const textInput = panel.querySelector('.cf-text');
        const fillInput = panel.querySelector('.cf-fill');
        const rangeInput = panel.querySelector('.cf-range');

        // Refresh the rule list from the server so the panel always shows the
        // authoritative set (including rules added by collaborators).
        void (async () => {
            const result = await listSumConditionalFormats(state.workbookId, state.activeSheetId);
            if (!result?.error) {
                state.conditionalFormats = Array.isArray(result.items) ? result.items : state.conditionalFormats;
            }
            renderRules();
        })();

        const renderRules = () => {
            listEl.innerHTML = '';
            (state.conditionalFormats || []).forEach((rule) => {
                const rowEl = document.createElement('div');
                rowEl.className = 'plexisum-format-rule-row';
                rowEl.textContent = `${rule.rule_type}: ${rule.criteria?.operator || ''} ${rule.criteria?.value ?? rule.criteria?.text ?? ''} @ ${cellAddress(Number(rule.row_start), Number(rule.column_start))}:${cellAddress(Math.max(0, Number(rule.row_end) - 1), Math.max(0, Number(rule.column_end) - 1))}`;
                if (rule.style?.fill?.color) {
                    rowEl.style.borderLeft = `4px solid ${rule.style.fill.color}`;
                }
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn btn-danger btn-sm';
                remove.textContent = 'Delete';
                remove.addEventListener('click', async () => {
                    const result = await deleteSumConditionalFormat(
                        state.workbookId,
                        state.activeSheetId,
                        rule.id,
                    );
                    if (result?.error) {
                        window.showToast(`Could not delete rule: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    state.conditionalFormats = state.conditionalFormats.filter((r) => r.id !== rule.id);
                    renderRules();
                    // Reload so the engine's conditional-format layer is
                    // rebuilt from the authoritative server rule list.
                    await loadViewport();
                });
                rowEl.appendChild(remove);
                listEl.appendChild(rowEl);
            });
        };
        renderRules();

        const typeToggle = () => {
            const type = ruleType.value;
            operator.style.display = type === 'cell_value' ? '' : 'none';
            valueInput.style.display = type === 'cell_value' ? '' : 'none';
            textInput.style.display = type === 'text_contains' ? '' : 'none';
        };
        ruleType.addEventListener('change', typeToggle);
        typeToggle();

        panel.querySelector('.cf-add').addEventListener('click', async () => {
            const type = ruleType.value;
            const parts = String(rangeInput.value || '').split(':');
            const start = parseCellAddress(parts[0]) || { row: 0, column: 0 };
            const end = parseCellAddress(parts[1] || parts[0]) || start;
            const criteria = type === 'text_contains'
                ? { text: textInput.value.trim() }
                : { operator: operator.value, value: Number(valueInput.value) };
            const style = { fill: { color: fillInput.value } };
            const payload = {
                rule_type: type,
                row_start: Math.min(start.row, end.row),
                row_end: Math.max(start.row, end.row) + 1,
                column_start: Math.min(start.column, end.column),
                column_end: Math.max(start.column, end.column) + 1,
                criteria,
                style,
            };
            const result = await setSumConditionalFormat(
                state.workbookId,
                state.activeSheetId,
                payload,
            );
            if (result?.error) {
                window.showToast(`Could not add rule: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            state.conditionalFormats = state.conditionalFormats.filter((r) => r.id !== result.id);
            state.conditionalFormats.push(result);
            renderRules();
            // Reload so the engine's conditional-format layer is rebuilt from
            // the authoritative server rule list (including the new rule).
            await loadViewport();
            setStatus('Conditional format rule added', 'success');
        });
    }

    // ── freeze panes ─────────────────────────────────────────────────────────

    async function toggleFreeze() {
        if (!state.canEdit) return;
        const current = state.freeze || { freeze_rows: 0, freeze_columns: 0 };
        const rangeStartRow = Number(state.selectedRange?.startRow);
        const rangeStartColumn = Number(state.selectedRange?.startColumn);
        const anchorRow = Number.isFinite(rangeStartRow) ? rangeStartRow : state.selectedRow;
        const anchorColumn = Number.isFinite(rangeStartColumn) ? rangeStartColumn : state.selectedColumn;
        const alreadyFrozen = (
            Number(current.freeze_rows) === anchorRow
            && Number(current.freeze_columns) === anchorColumn
        );
        const freezeRows = alreadyFrozen ? 0 : anchorRow;
        const freezeColumns = alreadyFrozen ? 0 : anchorColumn;
        const result = await setSumFreeze(
            state.workbookId,
            state.activeSheetId,
            freezeRows,
            freezeColumns,
        );
        if (result?.error) {
            window.showToast(`Could not update freeze panes: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        // Normalize the flat SumFreezeResponse into the viewport's nested
        // ``{freeze: {freeze_rows, freeze_columns}}`` shape so the rest of
        // the workspace reads one form consistently.
        state.freeze = {
            freeze_rows: Number(result.freeze_rows) || 0,
            freeze_columns: Number(result.freeze_columns) || 0,
        };
        await loadViewport();
        setStatus(alreadyFrozen ? 'Freeze panes cleared' : `Frozen at ${cellAddress(anchorRow, anchorColumn)}`, 'success');
    }

    // ── sort selected range ──────────────────────────────────────────────────

    async function sortSelection(direction) {
        if (!state.canEdit) return;
        const range = state.selectedRange;
        if (!range) {
            window.showToast('Select a range to sort first', 'warning');
            return;
        }
        // A single-cell selection sorts nothing; the backend needs at least
        // two rows to reorder. Surface it instead of firing a no-op write.
        if (Number(range.endRow) <= Number(range.startRow)) {
            window.showToast('Select at least two rows to sort', 'warning');
            return;
        }
        const result = await sortSumRange(state.workbookId, state.activeSheetId, {
            column: Number(range.startColumn),
            start_row: Number(range.startRow),
            end_row: Math.max(Number(range.endRow) + 1, Number(range.startRow) + 1),
            direction: direction === 'desc' ? 'desc' : 'asc',
            base_revision: state.revision,
        });
        if (result?.error) {
            window.showToast(`Could not sort range: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        await loadViewport();
        setStatus(`Range sorted ${direction === 'desc' ? 'descending' : 'ascending'}`, 'success');
    }

    // ── dynamic formatting: auto-fit columns to content ────────────────────

    async function autoFitColumns() {
        if (!state.canEdit) {
            window.showToast('This workbook is view-only', 'warning');
            return;
        }
        // Measure every column that has any visible cell in the loaded grid.
        const widths = new Map(); // column -> recommended width (chars)
        for (const [key, cell] of state.cells) {
            const { row, column } = parseCellKey(key);
            if (Number.isNaN(row) || Number.isNaN(column)) continue;
            if (cell.value_type === 'blank' && cell.value == null) continue;
            const value = cell.value_type === 'formula' ? (cell.computed ?? cell.value) : cell.value;
            if (value == null || value === '') continue;
            const width = estimateCellWidth(value, cell.style || {});
            const current = widths.get(column) || 0;
            widths.set(column, Math.max(current, width));
        }
        if (!widths.size) {
            window.showToast('Nothing to auto-fit yet', 'warning');
            return;
        }
        // Ask the renderer to apply column widths; Univer exposes a
        // setColumnWidths bridge for this. Fall back to a status message so
        // the button stays useful even when the renderer lacks the bridge.
        let applied = false;
        if (state.univerHandle && typeof state.univerHandle.setColumnWidths === 'function') {
            const widthsPayload = Array.from(widths.entries()).map(([column, width]) => ({
                column,
                width: Math.min(Math.round(width * 8), 400),
            }));
            const ok = state.univerHandle.setColumnWidths(widthsPayload);
            if (ok !== false) {
                applied = true;
                setStatus(`Auto-fit ${widths.size} column${widths.size === 1 ? '' : 's'}`, 'success');
            }
        }
        if (!applied) {
            setStatus(`Auto-fit measured ${widths.size} column${widths.size === 1 ? '' : 's'} (renderer resize pending)`, 'success');
        }
    }

    // ── data validation panel ───────────────────────────────────────────────

    async function openValidationPanel() {
        if (state.validationPanel && document.contains(state.validationPanel)) {
            state.validationPanel.remove();
            state.validationPanel = null;
            return;
        }
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Data validation rules');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Data validation</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body">
                <div class="plexisum-validation-list"></div>
                <hr>
                <div class="plexisum-validation-form">
                    <label>Rule type
                        <select class="val-rule-type">
                            <option value="whole">Whole number</option>
                            <option value="decimal">Decimal</option>
                            <option value="list">List</option>
                            <option value="length">Text length</option>
                            <option value="date">Date</option>
                        </select>
                    </label>
                    <label>Range
                        <input class="val-range" placeholder="A1:C20" value="A1:C20">
                    </label>
                    <label>Operator
                        <select class="val-operator">
                            <option value="between">between</option>
                            <option value="gt">&gt;</option>
                            <option value="gte">≥</option>
                            <option value="lt">&lt;</option>
                            <option value="lte">≤</option>
                            <option value="eq">=</option>
                            <option value="neq">≠</option>
                        </select>
                    </label>
                    <label>Min <input class="val-min" type="text"></label>
                    <label>Max <input class="val-max" type="text"></label>
                    <label>Allowed values <input class="val-list" type="text" placeholder="a, b, c"></label>
                    <label>Message <input class="val-message" type="text" placeholder="Error prompt (optional)"></label>
                    <button type="button" class="btn btn-primary btn-sm val-add">Add rule</button>
                </div>
            </div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => {
            panel.remove();
            state.validationPanel = null;
        });
        root.appendChild(panel);
        state.validationPanel = panel;

        const listEl = panel.querySelector('.plexisum-validation-list');
        const ruleType = panel.querySelector('.val-rule-type');
        const operator = panel.querySelector('.val-operator');
        const minInput = panel.querySelector('.val-min');
        const maxInput = panel.querySelector('.val-max');
        const listInput = panel.querySelector('.val-list');
        const messageInput = panel.querySelector('.val-message');
        const rangeInput = panel.querySelector('.val-range');

        const refresh = async () => {
            const result = await listSumValidations(state.workbookId, state.activeSheetId);
            if (result?.error) {
                // Server error messages can echo author-controlled text (e.g.
                // validation rule messages); render as text, never HTML.
                const errorEl = document.createElement('div');
                errorEl.className = 'plexisum-panel-error';
                errorEl.textContent = result.error.message || 'Could not load validations';
                listEl.innerHTML = '';
                listEl.appendChild(errorEl);
                return;
            }
            state.validations = Array.isArray(result.items) ? result.items : [];
            listEl.innerHTML = '';
            if (!state.validations.length) {
                const empty = document.createElement('div');
                empty.className = 'plexisum-panel-empty';
                empty.textContent = 'No validation rules yet.';
                listEl.appendChild(empty);
                return;
            }
            state.validations.forEach((rule) => {
                const rowEl = document.createElement('div');
                rowEl.className = 'plexisum-validation-rule-row';
                rowEl.textContent = `${rule.rule_type} @ ${cellAddress(Number(rule.row_start), Number(rule.column_start))}:${cellAddress(Math.max(0, Number(rule.row_end) - 1), Math.max(0, Number(rule.column_end) - 1))}`;
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn btn-danger btn-sm';
                remove.textContent = 'Delete';
                remove.addEventListener('click', async () => {
                    const del = await deleteSumValidation(state.workbookId, state.activeSheetId, rule.id);
                    if (del?.error) {
                        window.showToast(`Could not delete validation: ${del.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    await refresh();
                    await loadViewport();
                    setStatus('Validation rule removed', 'success');
                });
                rowEl.appendChild(remove);
                listEl.appendChild(rowEl);
            });
        };
        void refresh();

        const typeToggle = () => {
            const type = ruleType.value;
            const numeric = type === 'whole' || type === 'decimal' || type === 'length' || type === 'date';
            operator.style.display = numeric ? '' : 'none';
            minInput.parentElement.style.display = numeric ? '' : 'none';
            maxInput.parentElement.style.display = (numeric && operator.value === 'between') ? '' : 'none';
            listInput.parentElement.style.display = type === 'list' ? '' : 'none';
        };
        ruleType.addEventListener('change', typeToggle);
        operator.addEventListener('change', typeToggle);
        typeToggle();

        panel.querySelector('.val-add').addEventListener('click', async () => {
            const type = ruleType.value;
            const parts = String(rangeInput.value || '').split(':');
            const start = parseCellAddress(parts[0]) || { row: 0, column: 0 };
            const end = parseCellAddress(parts[1] || parts[0]) || start;
            const criteria = {};
            if (type === 'list') {
                criteria.allowed = String(listInput.value || '').split(',').map((s) => s.trim()).filter(Boolean);
            } else if (type === 'length') {
                // Server enforces ``{min, max}`` character-count bounds.
                if (minInput.value !== '') criteria.min = Number(minInput.value);
                if (maxInput.value !== '' && operator.value === 'between') criteria.max = Number(maxInput.value);
            } else if (type === 'date') {
                // Server enforces ``{after, before}`` epoch-ms bounds.
                if (minInput.value !== '') criteria.after = Number(minInput.value);
                if (maxInput.value !== '' && operator.value === 'between') criteria.before = Number(maxInput.value);
            } else {
                // Server enforces ``{min, max}`` numeric bounds; the operator
                // select only controls whether a max bound is sent.
                if (minInput.value !== '') criteria.min = Number(minInput.value);
                if (maxInput.value !== '' && operator.value === 'between') criteria.max = Number(maxInput.value);
            }
            const payload = {
                rule_type: type,
                row_start: Math.min(start.row, end.row),
                row_end: Math.max(start.row, end.row) + 1,
                column_start: Math.min(start.column, end.column),
                column_end: Math.max(start.column, end.column) + 1,
                criteria,
                allow_blank: true,
                message: messageInput.value.trim() || null,
            };
            const result = await setSumValidation(state.workbookId, state.activeSheetId, payload);
            if (result?.error) {
                window.showToast(`Could not add validation: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            await refresh();
            await loadViewport();
            setStatus('Validation rule added', 'success');
        });
    }

    // ── cell comments panel ─────────────────────────────────────────────────

    async function openCommentsPanel() {
        if (state.commentsPanel && document.contains(state.commentsPanel)) {
            state.commentsPanel.remove();
            state.commentsPanel = null;
            return;
        }
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Cell comments');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Comments</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body">
                <div class="plexisum-comment-cell"></div>
                <div class="plexisum-comment-list"></div>
                <hr>
                <div class="plexisum-comment-form">
                    <textarea class="comment-body" rows="3" placeholder="Write a comment…"></textarea>
                    <button type="button" class="btn btn-primary btn-sm comment-add">Add comment</button>
                </div>
            </div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => {
            panel.remove();
            state.commentsPanel = null;
        });
        root.appendChild(panel);
        state.commentsPanel = panel;

        const cellEl = panel.querySelector('.plexisum-comment-cell');
        const listEl = panel.querySelector('.plexisum-comment-list');
        const bodyInput = panel.querySelector('.comment-body');
        const cellLabel = () => `${cellAddress(state.selectedRow, state.selectedColumn)} — ${state.title}`;
        cellEl.textContent = `Comments on ${cellLabel()}`;

        const refresh = async () => {
            const result = await listSumComments(state.workbookId, state.activeSheetId, {
                row: state.selectedRow,
                column: state.selectedColumn,
            });
            if (result?.error) {
                // Server error messages can echo author-controlled text (e.g.
                // validation rule messages); render as text, never HTML.
                const errorEl = document.createElement('div');
                errorEl.className = 'plexisum-panel-error';
                errorEl.textContent = result.error.message || 'Could not load comments';
                listEl.innerHTML = '';
                listEl.appendChild(errorEl);
                return;
            }
            const comments = Array.isArray(result.items) ? result.items : [];
            listEl.innerHTML = '';
            if (!comments.length) {
                const empty = document.createElement('div');
                empty.className = 'plexisum-panel-empty';
                empty.textContent = 'No comments on this cell.';
                listEl.appendChild(empty);
                return;
            }
            comments.forEach((comment) => {
                const rowEl = document.createElement('div');
                rowEl.className = `plexisum-comment-item${comment.resolved ? ' is-resolved' : ''}`;
                const meta = document.createElement('div');
                meta.className = 'plexisum-comment-meta';
                meta.textContent = `#${comment.id} · ${comment.resolved ? 'resolved' : 'open'}`;
                const body = document.createElement('div');
                body.className = 'plexisum-comment-body';
                body.textContent = comment.body;
                const actions = document.createElement('div');
                actions.className = 'plexisum-comment-actions';
                const toggleResolve = document.createElement('button');
                toggleResolve.type = 'button';
                toggleResolve.className = 'btn btn-secondary btn-sm';
                toggleResolve.textContent = comment.resolved ? 'Reopen' : 'Resolve';
                toggleResolve.addEventListener('click', async () => {
                    const res = await resolveSumComment(state.workbookId, comment.id, !comment.resolved);
                    if (res?.error) {
                        window.showToast(`Could not update comment: ${res.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    await refresh();
                });
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn btn-danger btn-sm';
                remove.textContent = 'Delete';
                remove.addEventListener('click', async () => {
                    const del = await deleteSumComment(state.workbookId, comment.id);
                    if (del?.error) {
                        window.showToast(`Could not delete comment: ${del.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    await refresh();
                });
                actions.appendChild(toggleResolve);
                actions.appendChild(remove);
                rowEl.appendChild(meta);
                rowEl.appendChild(body);
                rowEl.appendChild(actions);
                listEl.appendChild(rowEl);
            });
        };
        void refresh();

        panel.querySelector('.comment-add').addEventListener('click', async () => {
            const body = bodyInput.value.trim();
            if (!body) {
                window.showToast('Write a comment first', 'warning');
                return;
            }
            const result = await addSumComment(state.workbookId, state.activeSheetId, {
                row: state.selectedRow,
                column: state.selectedColumn,
                body,
            });
            if (result?.error) {
                window.showToast(`Could not add comment: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            bodyInput.value = '';
            setStatus('Comment added', 'success');
            await refresh();
        });
    }

    // ── sheet tab context menu (rename / delete) ────────────────────────────

    function openSheetMenu(event, sheet) {
        event.preventDefault();
        const items = [];
        if (state.canEdit) {
            items.push({
                label: 'Rename…',
                action: async () => {
                    const name = window.prompt('Rename sheet:', sheet.name || '');
                    if (!name || !name.trim()) return;
                    const result = await renameSumSheet(state.workbookId, sheet.id, name.trim());
                    if (result?.error) {
                        window.showToast(`Could not rename sheet: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    const sheetIndex = state.sheets.findIndex((s) => String(s.id) === String(sheet.id));
                    if (sheetIndex >= 0) state.sheets[sheetIndex].name = name.trim();
                    renderSheetTabs();
                },
            });
            items.push({
                label: 'Delete sheet',
                disabled: state.sheets.length <= 1,
                action: async () => {
                    if (state.sheets.length <= 1) {
                        window.showToast('A workbook must keep at least one sheet', 'warning');
                        return;
                    }
                    const result = await deleteSumSheet(state.workbookId, sheet.id);
                    if (result?.error) {
                        window.showToast(`Could not delete sheet: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    state.sheets = state.sheets.filter((s) => String(s.id) !== String(sheet.id));
                    if (String(state.activeSheetId) === String(sheet.id)) {
                        state.activeSheetId = state.sheets.length ? state.sheets[0].id : null;
                    }
                    renderSheetTabs();
                    await loadViewport();
                },
            });
        }
        openContextMenu(event, items);
    }

    // ── column filter panel ─────────────────────────────────────────────────

    const FILTER_OPERATORS = [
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

    function parseFilterColumn(input) {
        const raw = String(input ?? '').trim();
        if (!raw) return null;
        // "B", "B1", or a raw 1-based number like "2".
        if (/^\d+$/.test(raw)) {
            const oneBased = Number(raw);
            return oneBased >= 1 ? oneBased - 1 : null;
        }
        const parsed = parseCellAddress(/^[A-Z]+$/i.test(raw) ? `${raw}1` : raw);
        return parsed ? parsed.column : null;
    }

    function filterDescription(criterion) {
        const operator = FILTER_OPERATORS.find((o) => o.value === criterion.operator);
        const label = operator ? operator.label : criterion.operator;
        const column = columnLabel(Number(criterion.column));
        if (!operator || !operator.needsValue) return `${column} ${label}`;
        return `${column} ${label} "${formatDisplay(criterion.value)}"`;
    }

    async function openFilterPanel(scopedColumn = null) {
        if (state.filterPanel && document.contains(state.filterPanel)) {
            state.filterPanel.remove();
            state.filterPanel = null;
            return;
        }
        const scopedLabel = scopedColumn != null ? columnLabel(scopedColumn) : null;
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Column filters');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Column filters${scopedLabel ? ` — ${scopedLabel}` : ''}</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body">
                <div class="plexisum-filter-list"></div>
                <hr>
                <div class="plexisum-filter-form">
                    <label>Column
                        <input class="filter-column" type="text" placeholder="e.g. B or 2">
                    </label>
                    <label>Operator
                        <select class="filter-operator">
                            ${FILTER_OPERATORS.map((o) => `<option value="${o.value}">${o.label}</option>`).join('')}
                        </select>
                    </label>
                    <label>Value <input class="filter-value" type="text" placeholder="Match value"></label>
                    <button type="button" class="btn btn-primary btn-sm filter-add">Add filter</button>
                </div>
                <div class="plexisum-filter-actions">
                    <button type="button" class="btn btn-secondary btn-sm filter-clear">Clear all</button>
                </div>
            </div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => {
            panel.remove();
            state.filterPanel = null;
        });
        root.appendChild(panel);
        state.filterPanel = panel;

        const listEl = panel.querySelector('.plexisum-filter-list');
        const columnInput = panel.querySelector('.filter-column');
        const operatorSelect = panel.querySelector('.filter-operator');
        const valueInput = panel.querySelector('.filter-value');
        const valueLabel = valueInput.closest('label');
        if (scopedLabel) columnInput.value = scopedLabel;

        const refresh = () => {
            listEl.innerHTML = '';
            const filters = Array.isArray(state.filters) ? state.filters : [];
            if (!filters.length) {
                listEl.innerHTML = '<div class="plexisum-panel-empty">No filters. All rows are shown.</div>';
                return;
            }
            filters.forEach((criterion, index) => {
                const rowEl = document.createElement('div');
                rowEl.className = 'plexisum-filter-row';
                const label = document.createElement('span');
                label.className = 'plexisum-filter-label';
                label.textContent = filterDescription(criterion);
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn btn-danger btn-sm';
                remove.textContent = 'Remove';
                remove.addEventListener('click', async () => {
                    state.filters = filters.filter((_, i) => i !== index);
                    refresh();
                    setStatus('Filter removed', 'success');
                    await loadViewport();
                });
                rowEl.appendChild(label);
                rowEl.appendChild(remove);
                listEl.appendChild(rowEl);
            });
        };
        refresh();

        const toggleValueField = () => {
            const operator = FILTER_OPERATORS.find((o) => o.value === operatorSelect.value);
            valueLabel.style.display = operator && operator.needsValue ? '' : 'none';
        };
        operatorSelect.addEventListener('change', toggleValueField);
        toggleValueField();

        panel.querySelector('.filter-add').addEventListener('click', async () => {
            const column = parseFilterColumn(columnInput.value);
            if (column == null) {
                window.showToast('Enter a valid column (e.g. B or 2)', 'warning');
                return;
            }
            const operator = operatorSelect.value;
            let value = valueInput.value;
            if (['gt', 'gte', 'lt', 'lte'].includes(operator)) {
                value = value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value;
            }
            state.filters = (Array.isArray(state.filters) ? state.filters : [])
                .filter((c) => !(c.column === column && c.operator === operator))
                .concat({ column, operator, value });
            // Keep a scoped column sticky so multiple criteria can be added
            // for the same column in one session.
            columnInput.value = scopedLabel || '';
            valueInput.value = '';
            refresh();
            setStatus('Filter added', 'success');
            await loadViewport();
        });

        panel.querySelector('.filter-clear').addEventListener('click', async () => {
            state.filters = [];
            refresh();
            setStatus('Filters cleared', 'success');
            await loadViewport();
        });
    }

    // ── viewport growth (Univer surface) ────────────────────────────────────

    /**
     * Render the "load more rows/columns" affordance as an overlay bar inside
     * the grid host. The Univer canvas owns the host, so the bar floats above
     * its bottom edge instead of living in the (removed) classic DOM footer.
     * growGrid() expands the seeded extent and reloads the viewport, which
     * paints the larger range into the engine.
     */
    function renderLoadMore() {
        gridHostEl.querySelectorAll('.plexisum-load-more').forEach((el) => el.remove());
        if (!state.hasMore) return;
        const footer = document.createElement('div');
        footer.className = 'plexisum-load-more';
        footer.setAttribute('aria-label', 'Load more rows or columns');
        if (state.serverRowCount > state.rowCount) {
            const growRows = document.createElement('button');
            growRows.type = 'button';
            growRows.className = 'btn btn-secondary btn-sm';
            growRows.append(createIcon('arrow-down'));
            growRows.appendChild(document.createTextNode(` Load more rows (${state.serverRowCount} total)`));
            growRows.addEventListener('click', () => void growGrid(50, 0));
            footer.appendChild(growRows);
        }
        if (state.serverColumnCount > state.columnCount) {
            const growCols = document.createElement('button');
            growCols.type = 'button';
            growCols.className = 'btn btn-secondary btn-sm';
            growCols.append(createIcon('arrow-right'));
            growCols.appendChild(document.createTextNode(` Load more columns (${state.serverColumnCount} total)`));
            growCols.addEventListener('click', () => void growGrid(0, 12));
            footer.appendChild(growCols);
        }
        gridHostEl.appendChild(footer);
    }

    function applyConditionalFormats() {
        const rules = state.conditionalFormats || [];
        if (!rules.length) return;
        const sorted = [...rules].sort((a, b) => Number(a.row_start) - Number(b.row_start));
        const styleCache = new Map();
        // Duplicate rules are inherently cross-cell: count normalized values
        // within each duplicate rule's range once, then a cell matches when
        // its value appears more than once in that range. Blank cells are
        // never "duplicates" (Excel semantics).
        const duplicateCounts = new Map();
        for (const rule of sorted) {
            if (String(rule.rule_type) !== 'duplicate') continue;
            const counts = new Map();
            state.cells.forEach((cellData, key) => {
                const { row, column } = parseCellKey(key);
                if (
                    row < Number(rule.row_start) || row >= Number(rule.row_end)
                    || column < Number(rule.column_start) || column >= Number(rule.column_end)
                ) return;
                const value = cellData.value_type === 'formula' ? cellData.computed : cellData.value;
                if (value == null || value === '') return;
                const normalized = String(value);
                counts.set(normalized, (counts.get(normalized) || 0) + 1);
            });
            duplicateCounts.set(rule.id, counts);
        }
        state.cells.forEach((cellData, key) => {
            const { row, column } = parseCellKey(key);
            for (const rule of sorted) {
                if (
                    row < Number(rule.row_start) || row >= Number(rule.row_end)
                    || column < Number(rule.column_start) || column >= Number(rule.column_end)
                ) continue;
                const value = cellData.value_type === 'formula' ? cellData.computed : cellData.value;
                const matches = conditionalRuleMatches(rule, value, duplicateCounts.get(rule.id));
                if (!matches) continue;
                const merged = { ...(cellData.style || {}), ...(rule.style || {}) };
                styleCache.set(key, merged);
                break;
            }
        });
        state.conditionalStyleCache = styleCache;
    }

    function conditionalRuleMatches(rule, value, duplicateCounts) {
        const ruleType = rule.rule_type;
        const criteria = rule.criteria || {};
        if (ruleType === 'blank') {
            return value == null || value === '';
        }
        if (ruleType === 'duplicate') {
            if (!duplicateCounts || value == null || value === '') return false;
            return (duplicateCounts.get(String(value)) || 0) > 1;
        }
        if (ruleType === 'text_contains') {
            const needle = String(criteria.text ?? '').toLowerCase();
            return value != null && String(value).toLowerCase().includes(needle);
        }
        if (ruleType === 'cell_value') {
            const operator = criteria.operator || 'gt';
            const target = Number(criteria.value);
            const number = Number(value);
            if (Number.isNaN(number) || Number.isNaN(target)) return false;
            if (operator === 'gt') return number > target;
            if (operator === 'gte') return number >= target;
            if (operator === 'lt') return number < target;
            if (operator === 'lte') return number <= target;
            if (operator === 'eq') return number === target;
            if (operator === 'neq') return number !== target;
            return false;
        }
        return false;
    }

    async function exportXlsx() {
        setBusy(true, 'Exporting XLSX...');
        const result = await exportSumXlsx(state.workbookId, state.activeSheetId);
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not export XLSX', 'error');
            window.showToast(`Could not export XLSX: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        try {
            const binary = atob(String(result.content || ''));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            const blob = new Blob([bytes], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = result.filename || `${state.title || 'workbook'}.xlsx`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            setStatus('XLSX could not be decoded', 'error');
            window.showToast(`XLSX could not be decoded: ${error.message || 'unknown error'}`, 'error');
            return;
        }
        setStatus('XLSX exported', 'success');
        window.showToast('XLSX exported', 'success');
    }

    function importXlsx() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            setBusy(true, 'Importing XLSX...');
            try {
                const buffer = await file.arrayBuffer();
                const bytes = new Uint8Array(buffer);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const base64 = btoa(binary);
                let result = await importSumXlsx(state.workbookId, state.activeSheetId, base64, state.revision);
                if (result?.error && result.error.code === 409) {
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        result = await importSumXlsx(state.workbookId, state.activeSheetId, base64, state.revision);
                    }
                }
                if (result?.error) {
                    setStatus(result.error.message || 'Could not import XLSX', 'error');
                    window.showToast(`Could not import XLSX: ${result.error.message || 'request failed'}`, 'error');
                    if (Number(result.error.code) === 409) {
                        surfaceConflict('The XLSX import conflicted with another editor\u2019s changes and was not applied. Reload the server copy and try again.');
                    }
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                window.showToast(`Imported ${result.cells || 0} cells from XLSX`, 'success');
                await loadViewport();
            } catch (error) {
                setStatus(error.message || 'Could not import XLSX', 'error');
                window.showToast(`Could not import XLSX: ${error.message || 'request failed'}`, 'error');
            } finally {
                setBusy(false);
            }
        });
        fileInput.click();
    }

    // The server caps a viewport read at MAX_VIEWPORT_CELLS (5000). Keep the
    // rendered grid comfortably inside that bound so a single load request
    // always succeeds, preferring a taller-than-wide fit for typical tables.
    function fitBounds(rows, columns) {
        let r = Math.max(1, Math.min(rows, MAX_ROWS));
        let c = Math.max(1, Math.min(columns, MAX_COLUMNS));
        if (r * c > 4800) {
            if (r >= c) r = Math.max(1, Math.floor(4800 / c));
            else c = Math.max(1, Math.floor(4800 / r));
        }
        return { rows: r, columns: c };
    }

    async function loadViewport() {
        if (!state.activeSheetId) return;
        const seq = ++state.viewportSeq;
        setBusy(true, 'Loading viewport...');
        const result = await getSumViewport(state.workbookId, state.activeSheetId, {
            rowStart: 0,
            rowEnd: Math.min(state.rowCount, MAX_ROWS),
            columnStart: 0,
            columnEnd: Math.min(state.columnCount, MAX_COLUMNS),
            // Active filter criteria are applied server-side; the response
            // reports the matching hidden_rows for the engine to fold in.
            filters: state.filters,
        });
        if (seq !== state.viewportSeq) return;
        setBusy(false);
        if (result?.error) {
            state.error = result.error.message || 'Viewport unavailable';
            setStatus(state.error, 'error');
            window.showToast(`Could not load viewport: ${state.error}`, 'error');
            return;
        }
        // A relayed delta may have advanced the revision watermark while this
        // read was in flight (viewport fetches are not transactional). Never
        // regress below a frame we already applied — otherwise an in-flight
        // read of an older revision would clobber a freshly merged delta.
        state.revision = Math.max(
            Number(result.revision) || 0,
            state.revision,
            state.lastRemoteRevision,
        );
        state.hasMore = Boolean(result.has_more);
        state.serverRowCount = Math.max(1, Number(result.row_count) || 1);
        state.serverColumnCount = Math.max(1, Number(result.column_count) || 1);
        // The viewport echoes the active filter criteria; adopt the
        // server-normalized list so the engine and UI stay in lockstep.
        state.filters = Array.isArray(result.filters) ? result.filters : state.filters;
        // Sheet feature metadata rides along with the viewport payload: freeze
        // panes, validation rules, conditional formats, and comment markers.
        state.freeze = result.freeze || { freeze_rows: 0, freeze_columns: 0 };
        state.validations = Array.isArray(result.validations) ? result.validations : [];
        state.conditionalFormats = Array.isArray(result.conditional_formats)
            ? result.conditional_formats
            : [];
        state.hiddenRows = new Set(
            Array.isArray(result.hidden_rows) ? result.hidden_rows.map(Number) : [],
        );
        // Server-authoritative permission metadata rides on the viewport too,
        // so a grant change takes effect without a full workbook reload.
        if (typeof result.can_edit === 'boolean') state.canEdit = result.can_edit;
        if (Array.isArray(result.read_only_ranges)) state.readOnlyRanges = result.read_only_ranges;
        updatePermissionUi();
        // Auto-grow the visible grid toward the server-reported extent so
        // data beyond the initial window is reachable without manual
        // load-more; larger sheets keep the load-more buttons.
        const fitted = fitBounds(
            Math.max(state.rowCount, Math.min(state.serverRowCount, 120)),
            Math.max(state.columnCount, Math.min(state.serverColumnCount, 26)),
        );
        state.rowCount = fitted.rows;
        state.columnCount = fitted.columns;
        renderColumnHeaderStrip();
        state.cells.clear();
        const cells = Array.isArray(result.cells) ? result.cells : [];
        for (const cell of cells) {
            const row = Number(cell.row);
            const column = Number(cell.column);
            if (row >= state.rowCount || column >= state.columnCount) continue;
            state.cells.set(cellKey(row, column), {
                value_type: cell.value_type || 'blank',
                value: cell.value,
                formula: cell.formula || null,
                computed: cell.computed,
                style: cell.style || null,
                revision: Number(cell.revision) || 0,
            });
        }
        // Client-side formula evaluation: index all formula cells and compute
        // their values locally so the grid renders results instantly. The
        // server-computed values (when present) are kept, but client
        // evaluation guarantees a result even when the server payload omits
        // them (e.g. fast offline or optimistic paths).
        state.formulaRuntime.indexFormulas();
        const computed = state.formulaRuntime.recomputeAll();
        for (const [key, value] of computed) {
            const cell = state.cells.get(key);
            if (cell && (cell.computed === undefined || cell.computed === null)) {
                cell.computed = value;
            }
        }
        applyConditionalFormats();
        updateRevisionLabel();
        setStatus(`Loaded ${cells.length} cell${cells.length === 1 ? '' : 's'} at revision ${state.revision}`);
        if (state.univerHandle) {
            state.univerHandle.setViewport(result);
        }
        renderLoadMore();
        selectCell(state.selectedRow, state.selectedColumn);
        // Auto-mount Univer after the first viewport seeds data so the engine
        // has something to display; the renderer is the only grid surface.
        if (!state.univerHandle && !state.univerMounting) {
            void mountUniver();
        }
    }

    async function refreshPresence() {
        const result = await setSumPresence(state.workbookId);
        if (!result?.error && Array.isArray(result.users)) {
            state.presence = result.users;
            renderPresenceChips();
        }
    }

    function renderPresenceChips() {
        let chips = root.querySelector('.plexisum-presence');
        if (!chips) {
            chips = document.createElement('div');
            chips.className = 'plexisum-presence';
            chips.setAttribute('aria-label', 'Viewers');
            toolbar.appendChild(chips);
        }
        chips.innerHTML = '';
        state.presence.forEach((user) => {
            const chip = document.createElement('span');
            chip.className = 'plexisum-presence-chip';
            chip.textContent = (user.username || `user-${user.user_id}`).slice(0, 12);
            chip.setAttribute('title', (user.username || `user-${user.user_id}`));
            chips.appendChild(chip);
        });
    }

    /**
     * Apply a remote SUM_OP delta to the local grid. Ops for the active sheet
     * are merged cell-by-cell; structural/other-sheet ops fall back to a
     * viewport reload because they shift coordinates.
     */
    function applyRemoteOp(payload) {
        if (state.disposed || !payload) return;
        const op = payload.op;
        if (!op || !Array.isArray(op.cells) || !op.cells.length) return;
        const resultRevision = Number(op.result_revision) || 0;
        // Idempotency guard: revisions are monotonic per workbook and the
        // server applies ops sequentially, but relayed frames can arrive out
        // of order (or be redelivered after a reconnect). Skip anything we
        // have already applied so a stale delta can never clobber newer
        // cell values in the local grid (or the Univer view).
        if (resultRevision <= Number(state.lastRemoteRevision || 0)) {
            return;
        }
        // The engine paints the delta (batched into one command); structural
        // or other-sheet ops return 'reload' and the viewport refetch repaints
        // the whole surface. The state.cells mirror stays authoritative for
        // the formula bar and format toolbar, so fold the delta in here too.
        state.lastRemoteRevision = resultRevision;
        if (resultRevision > state.revision) {
            state.revision = resultRevision;
            updateRevisionLabel();
        }
        // The renderer may not be mounted yet (the workspace subscribes to the
        // realtime fabric before Univer finishes booting) or may have failed
        // to mount. In those cases fall back to a full viewport reload rather
        // than dereferencing a null handle — which would drop the remote edit
        // after the idempotency watermark above had already advanced past it.
        if (!state.univerHandle || typeof state.univerHandle.applyRemoteOp !== 'function') {
            void loadViewport();
            return;
        }
        const action = state.univerHandle.applyRemoteOp(payload);
        const changedCells = [];
        for (const cell of op.cells) {
            const row = Number(cell.row);
            const column = Number(cell.column);
            if (Number.isNaN(row) || Number.isNaN(column)) continue;
            if (row < 0 || column < 0) continue;
            state.cells.set(cellKey(row, column), {
                value_type: cell.value_type || 'blank',
                value: cell.value,
                formula: cell.formula || null,
                computed: cell.computed,
                style: cell.style || null,
                revision: resultRevision,
            });
            changedCells.push({ row, column });
        }
        // Incremental client-side recalc: only formulas that depend on the
        // cells changed by the remote op are recomputed (the server may not
        // include computed values in every delta frame).
        if (changedCells.length) {
            state.formulaRuntime.indexFormulas();
            const results = state.formulaRuntime.recomputeAffected(changedCells);
            let repainted = false;
            for (const [key, value] of results) {
                const cell = state.cells.get(key);
                if (cell && (cell.computed === undefined || cell.computed === null)) {
                    cell.computed = value;
                    repainted = true;
                }
            }
            if (repainted && state.univerHandle && typeof state.univerHandle.setViewport === 'function') {
                const repaintCells = Array.from(results.keys()).map((key) => {
                    const { row, column } = parseCellKey(key);
                    const cell = state.cells.get(key);
                    return { row, column, ...cell };
                });
                state.univerHandle.setViewport({ cells: repaintCells });
            }
        }
        if (action === 'reload') void loadViewport();
    }

    /**
     * Handle a SUM_SYNC (subscribe bootstrap or conflict recovery): adopt the
     * server revision and reload the viewport so the grid reflects the
     * authoritative state.
     */
    function onSumSync(payload) {
        if (state.disposed || !payload) return;
        const serverRevision = Number(payload.revision) || 0;
        // A sync is authoritative state, so the idempotency watermark may
        // advance past any in-flight deltas we already applied.
        state.lastRemoteRevision = serverRevision;
        if (serverRevision > state.revision) {
            state.revision = serverRevision;
            updateRevisionLabel();
        }
        void loadViewport();
    }

    /**
     * Broadcast a locally-applied operation to the workbook's other
     * subscribers. The REST apply endpoint remains authoritative; the relay
     * is idempotent by operation_id.
     */
    function broadcastSumOp(operationId, operationType, baseRevision, cells) {
        if (state.disposed) return;
        if (
            typeof window.WebSocketManager !== 'undefined' &&
            typeof window.WebSocketManager.sendSumOp === 'function'
        ) {
            window.WebSocketManager.sendSumOp(state.workbookId, {
                operation_id: operationId,
                operation_type: operationType,
                sheet_id: state.activeSheetId,
                base_revision: baseRevision,
                result_revision: state.revision,
                cells,
            });
        }
    }

    function onRemoteWorkbookUpdate(eventData) {
        // Realtime WORKBOOK_UPDATE from the gateway: someone else edited this
        // workbook. Reload the viewport (the actor is excluded server-side,
        // so we never self-trigger). Idempotent because the viewport read is
        // keyed by revision and merges cleanly.
        if (!eventData || String(eventData.workbook_id) !== String(state.workbookId)) {
            return;
        }
        if (state.disposed) return;
        if (typeof window.showToast === 'function' && eventData.actor_id) {
            window.showToast(`Workbook updated by user ${eventData.actor_id}`, 'info');
        }
        if (eventData.kind === 'comment' && Array.isArray(eventData.mentions)) {
            const selfId = window.AppState?.currentUser?.id;
            const mentioned = selfId != null && eventData.mentions.some(
                (id) => String(id) === String(selfId),
            );
            if (mentioned && typeof window.showToast === 'function') {
                window.showToast('You were mentioned in a workbook comment', 'warning');
            }
        }
        // A SUM_OP delta may have already advanced state.revision for this
        // exact change (single-worker deployments deliver both the granular
        // delta and this event). Skip the full viewport reload when we are
        // already at (or past) the event's revision so one remote edit does
        // not trigger two repaints. Cross-worker edits still reload because
        // no SUM_OP reaches this client first.
        const remoteRevision = Number(eventData.revision) || 0;
        if (remoteRevision && remoteRevision <= state.revision) return;
        void loadViewport();
    }

    function startRealtimeSync() {
        // Subscribe to the workbook's real-time fabric (opcodes 64-67) so
        // remote edits arrive as granular deltas instead of viewport reloads.
        if (typeof SumRealtime?.subscribe === 'function') {
            SumRealtime.subscribe(state.workbookId, {
                baseRevision: state.revision,
                onOp: (payload) => applyRemoteOp(payload),
                onSync: (payload) => void onSumSync(payload),
            });
        }
        // Presence heartbeat every 20s while the workspace is mounted.
        state.presenceTimer = window.setInterval(() => void refreshPresence(), 20000);
        // Poll fallback every 15s for deployments without a live gateway;
        // a revision bump triggers a viewport reload (remote edits land).
        // When the gateway is connected, SUM_OP deltas and WORKBOOK_UPDATE
        // events already keep the grid live, so skip the poll (it would only
        // perform a redundant full workbook read).
        state.syncTimer = window.setInterval(async () => {
            if (state.disposed || state.syncPolling) return;
            const connected = typeof window.WebSocketManager !== 'undefined'
                && typeof window.WebSocketManager.isConnected === 'function'
                && window.WebSocketManager.isConnected();
            if (connected) return;
            state.syncPolling = true;
            try {
                const fresh = await getSumWorkbook(state.workbookId);
                if (!fresh?.error) {
                    const remoteRevision = Number(fresh.current_revision) || 0;
                    if (remoteRevision > state.revision) {
                        await loadViewport();
                    }
                }
            } catch {
                // Poll fallback is best-effort: a failed read must not surface
                // as an unhandled rejection inside the interval callback.
            } finally {
                state.syncPolling = false;
            }
        }, 15000);
        if (window.LiveUpdate && typeof window.LiveUpdate.on === 'function') {
            state.liveHandler = (eventData) => onRemoteWorkbookUpdate(eventData);
            window.LiveUpdate.on('WORKBOOK_UPDATE', state.liveHandler);
        }
        void refreshPresence();
    }

    function stopRealtimeSync() {
        state.disposed = true;
        if (typeof SumRealtime?.unsubscribe === 'function') {
            SumRealtime.unsubscribe(state.workbookId);
        }
        if (state.presenceTimer) window.clearInterval(state.presenceTimer);
        if (state.syncTimer) window.clearInterval(state.syncTimer);
        if (state.liveHandler && window.LiveUpdate && typeof window.LiveUpdate.off === 'function') {
            window.LiveUpdate.off('WORKBOOK_UPDATE', state.liveHandler);
        }
        if (state.pendingTimer) window.clearTimeout(state.pendingTimer);
        if (state.keydownHandler) {
            document.removeEventListener('keydown', state.keydownHandler, true);
            state.keydownHandler = null;
        }
        if (state.scrollObserver) {
            state.scrollObserver.disconnect();
            state.scrollObserver = null;
        }
        unmountUniver();
    }

    async function exportCsv() {
        setBusy(true, 'Exporting CSV...');
        const result = await exportSumCsv(state.workbookId, state.activeSheetId);
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not export CSV', 'error');
            window.showToast(`Could not export CSV: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        const blob = new Blob([result.content || ''], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = result.filename || `sheet-${state.activeSheetId}.csv`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        setStatus('CSV exported', 'success');
        window.showToast('CSV exported', 'success');
    }

    async function importCsv() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.csv,text/csv';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            setBusy(true, 'Importing CSV...');
            try {
                const content = await file.text();
                let result = await importSumCsv(
                    state.workbookId,
                    state.activeSheetId,
                    content,
                    state.revision,
                );
                if (result?.error && result.error.code === 409) {
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        result = await importSumCsv(
                            state.workbookId,
                            state.activeSheetId,
                            content,
                            state.revision,
                        );
                    }
                }
                if (result?.error) {
                    setStatus(result.error.message || 'Could not import CSV', 'error');
                    window.showToast(`Could not import CSV: ${result.error.message || 'request failed'}`, 'error');
                    if (Number(result.error.code) === 409) {
                        surfaceConflict('The CSV import conflicted with another editor\u2019s changes and was not applied. Reload the server copy and try again.');
                    }
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                window.showToast(`Imported ${result.cells || 0} cells`, 'success');
                await loadViewport();
            } catch (error) {
                setStatus(error.message || 'Could not import CSV', 'error');
                window.showToast(`Could not import CSV: ${error.message || 'request failed'}`, 'error');
            } finally {
                setBusy(false);
            }
        });
        fileInput.click();
    }

    async function downloadWorkbookFile() {
        setBusy(true, 'Downloading workbook...');
        const result = await downloadSumWorkbookFile(state.workbookId);
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not download workbook', 'error');
            window.showToast(`Could not download workbook: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        try {
            const binary = atob(String(result.content || ''));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            const blob = new Blob([bytes], { type: 'application/octet-stream' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = result.filename || `${state.title || 'workbook'}.plexisum`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            setStatus('Workbook file could not be decoded', 'error');
            window.showToast(`Workbook file could not be decoded: ${error.message || 'unknown error'}`, 'error');
            return;
        }
        setStatus('Workbook downloaded', 'success');
        window.showToast('Workbook downloaded', 'success');
    }

    function uploadWorkbookFile() {
        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.plexisum,application/octet-stream';
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            setBusy(true, 'Uploading workbook...');
            try {
                const buffer = await file.arrayBuffer();
                const bytes = new Uint8Array(buffer);
                let binary = '';
                const chunkSize = 0x8000;
                for (let i = 0; i < bytes.length; i += chunkSize) {
                    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
                }
                const base64 = btoa(binary);
                let result = await uploadSumWorkbookFile(state.workbookId, base64, state.revision);
                if (result?.error && result.error.code === 409) {
                    const fresh = await getSumWorkbook(state.workbookId);
                    if (!fresh?.error) {
                        state.revision = Number(fresh.current_revision) || state.revision;
                        result = await uploadSumWorkbookFile(state.workbookId, base64, state.revision);
                    }
                }
                if (result?.error) {
                    setStatus(result.error.message || 'Could not upload workbook', 'error');
                    window.showToast(`Could not upload workbook: ${result.error.message || 'request failed'}`, 'error');
                    if (Number(result.error.code) === 409) {
                        surfaceConflict('The workbook upload conflicted with another editor\u2019s changes and was not applied. Reload the server copy and try again.');
                    }
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                window.showToast('Workbook uploaded', 'success');
                await loadViewport();
            } catch (error) {
                setStatus(error.message || 'Could not upload workbook', 'error');
                window.showToast(`Could not upload workbook: ${error.message || 'request failed'}`, 'error');
            } finally {
                setBusy(false);
            }
        });
        fileInput.click();
    }

    async function openVersionsPanel() {
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Workbook versions');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Versions & snapshots</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body"></div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => panel.remove());
        const body = panel.querySelector('.plexisum-panel-body');
        body.innerHTML = window.renderSpinner('md', 'sweep');
        root.appendChild(panel);
        const result = await listSumSnapshots(state.workbookId);
        body.innerHTML = '';
        if (result?.error) {
            const error = document.createElement('p');
            error.className = 'plexisum-panel-error';
            error.textContent = result.error.message || 'Could not load versions';
            body.appendChild(error);
            return;
        }
        state.snapshots = Array.isArray(result.items) ? result.items : [];
        if (!state.snapshots.length) {
            const empty = document.createElement('p');
            empty.className = 'plexisum-panel-empty';
            empty.textContent = 'No snapshots yet. Use Snapshot to capture a version.';
            body.appendChild(empty);
            return;
        }
        const list = document.createElement('ul');
        list.className = 'plexisum-grant-list';
        for (const snap of state.snapshots) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            const when = new Date(Number(snap.created_at) || Date.now());
            const count = Number(snap.cell_count) ? ` · ${snap.cell_count} cells` : '';
            label.textContent = `Revision ${snap.revision || 0} · ${when.toLocaleString()}${count}`;
            item.appendChild(label);
            const restore = document.createElement('button');
            restore.type = 'button';
            restore.className = 'btn btn-secondary btn-sm';
            restore.textContent = 'Restore';
            restore.addEventListener('click', async () => {
                restore.disabled = true;
                const resultRestore = await restoreSumSnapshot(state.workbookId, snap.id);
                if (resultRestore?.error) {
                    restore.disabled = false;
                    window.showToast(`Could not restore: ${resultRestore.error.message || 'request failed'}`, 'error');
                    return;
                }
                state.revision = Number(resultRestore.current_revision) || state.revision;
                window.showToast(`Restored revision ${snap.revision || 0}`, 'success');
                panel.remove();
                await loadViewport();
            });
            item.appendChild(restore);
            list.appendChild(item);
        }
        body.appendChild(list);
    }

    function deleteWorkbook() {
        if (!window.confirm(`Delete workbook "${state.title}"? This can be restored later.`)) return;
        setBusy(true, 'Deleting workbook...');
        void (async () => {
            const result = await deleteSumWorkbook(state.workbookId);
            setBusy(false);
            if (result?.error) {
                setStatus(result.error.message || 'Could not delete workbook', 'error');
                window.showToast(`Could not delete workbook: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            window.showToast('Workbook deleted', 'success');
            if (typeof onBack === 'function') onBack();
        })();
    }

    async function takeSnapshot() {
        setBusy(true, 'Creating snapshot...');
        const result = await createSumSnapshot(state.workbookId);
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not create snapshot', 'error');
            window.showToast(`Could not create snapshot: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast(`Snapshot created at revision ${result.revision || state.revision}`, 'success');
        setStatus(`Snapshot created at revision ${result.revision || state.revision}`, 'success');
        await loadSnapshots();
    }

    async function loadSnapshots() {
        const result = await listSumSnapshots(state.workbookId);
        if (!result?.error) {
            state.snapshots = Array.isArray(result.items) ? result.items : [];
        }
    }

    async function openSharePanel() {
        await loadGrants();
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Share workbook');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Share workbook</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body"></div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => panel.remove());
        const body = panel.querySelector('.plexisum-panel-body');
        renderGrantList(body);
        root.appendChild(panel);
    }

    function renderGrantList(body) {
        body.innerHTML = '';
        const form = document.createElement('div');
        form.className = 'plexisum-grant-form';
        const userId = document.createElement('input');
        // Text (not number): a 64-bit snowflake loses precision as a Number.
        userId.type = 'text';
        userId.inputMode = 'numeric';
        userId.placeholder = 'User ID';
        userId.setAttribute('aria-label', 'User ID to share with');
        const perms = document.createElement('select');
        perms.setAttribute('aria-label', 'Permission level');
        perms.innerHTML = '<option value="view">View</option><option value="edit">Edit</option>';
        const share = document.createElement('button');
        share.type = 'button';
        share.className = 'btn btn-primary btn-sm';
        share.textContent = 'Share';
        share.addEventListener('click', async () => {
            const subjectId = String(userId.value).trim();
            if (!/^\d+$/.test(subjectId) || BigInt(subjectId) < 1n) {
                window.showToast('Enter a valid user ID', 'warning');
                return;
            }
            const result = await grantSumWorkbook(state.workbookId, {
                subject_id: subjectId,
                permissions: [perms.value],
                expires_at: null,
            });
            if (result?.error) {
                window.showToast(`Could not share: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            window.showToast('Workbook shared', 'success');
            await loadGrants();
            renderGrantList(body);
        });
        form.append(userId, perms, share);
        body.appendChild(form);

        const list = document.createElement('ul');
        list.className = 'plexisum-grant-list';
        for (const grant of state.grants) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = `User ${grant.subject_id} — ${(grant.permissions || []).join(', ')}${grant.revoked_at ? ' (revoked)' : ''}`;
            item.appendChild(label);
            if (!grant.revoked_at) {
                const revoke = document.createElement('button');
                revoke.type = 'button';
                revoke.className = 'btn btn-danger btn-sm';
                revoke.textContent = 'Revoke';
                revoke.addEventListener('click', async () => {
                    const result = await revokeSumGrant(grant.id);
                    if (result?.error) {
                        window.showToast(`Could not revoke: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    window.showToast('Share revoked', 'success');
                    await loadGrants();
                    renderGrantList(body);
                });
                item.appendChild(revoke);
            }
            list.appendChild(item);
        }
        body.appendChild(list);
    }

    async function loadGrants() {
        const result = await listSumGrants(state.workbookId);
        if (!result?.error) {
            state.grants = Array.isArray(result.items) ? result.items : [];
        }
    }

    async function openRangePanel() {
        await loadRanges();
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Range permissions');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Range permissions</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body"></div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => panel.remove());
        const body = panel.querySelector('.plexisum-panel-body');
        renderRangeList(body);
        root.appendChild(panel);
    }

    function renderRangeList(body) {
        body.innerHTML = '';
        const form = document.createElement('div');
        form.className = 'plexisum-grant-form';
        const range = document.createElement('input');
        range.type = 'text';
        range.placeholder = 'e.g. A1:C10';
        range.setAttribute('aria-label', 'Range to protect');
        const perm = document.createElement('select');
        perm.setAttribute('aria-label', 'Permission');
        perm.innerHTML = '<option value="read_only">Read only</option><option value="editable">Editable</option>';
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'btn btn-primary btn-sm';
        apply.textContent = 'Protect';
        apply.addEventListener('click', async () => {
            const bounds = parseRangeBounds(range.value);
            if (!bounds) {
                window.showToast('Enter a valid range like A1:C10', 'warning');
                return;
            }
            const result = await setSumRangePermission(state.workbookId, state.activeSheetId, {
                row_start: bounds.rowStart,
                row_end: bounds.rowEnd,
                column_start: bounds.columnStart,
                column_end: bounds.columnEnd,
                permission: perm.value,
            });
            if (result?.error) {
                window.showToast(`Could not protect range: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            window.showToast('Range permission saved', 'success');
            await loadRanges();
            renderRangeList(body);
        });
        form.append(range, perm, apply);
        body.appendChild(form);

        // Sheet-level protection: protect or unprotect the entire sheet by
        // toggling a full-sheet read-only range (row 0..MAX_ROWS,
        // col 0..MAX_COLUMNS). The server treats this exactly like any other
        // protected range, so the existing enforcement path applies.
        const sheetProtection = document.createElement('div');
        sheetProtection.className = 'plexisum-panel-hint';
        const sheetProtected = isSheetProtected(state.ranges, MAX_ROWS, MAX_COLUMNS);
        const sheetBtn = document.createElement('button');
        sheetBtn.type = 'button';
        sheetBtn.className = 'btn btn-secondary btn-sm';
        sheetBtn.textContent = sheetProtected ? 'Unprotect entire sheet' : 'Protect entire sheet';
        sheetBtn.setAttribute('aria-label', sheetBtn.textContent);
        sheetBtn.addEventListener('click', async () => {
            if (sheetProtected) {
                // Remove the full-sheet protection range if present.
                const full = state.ranges.find((r) =>
                    isFullSheetProtection(r, MAX_ROWS, MAX_COLUMNS)
                );
                if (full) {
                    const del = await removeSumRangePermission(state.workbookId, full.id);
                    if (del?.error) {
                        window.showToast(`Could not unprotect sheet: ${del.error.message || 'request failed'}`, 'error');
                        return;
                    }
                }
            } else {
                const result = await setSumRangePermission(state.workbookId, state.activeSheetId, {
                    row_start: 0,
                    row_end: MAX_ROWS,
                    column_start: 0,
                    column_end: MAX_COLUMNS,
                    permission: 'read_only',
                });
                if (result?.error) {
                    window.showToast(`Could not protect sheet: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
            }
            window.showToast(sheetProtected ? 'Sheet unprotected' : 'Sheet protected', 'success');
            await loadRanges();
            renderRangeList(body);
        });
        sheetProtection.appendChild(sheetBtn);
        body.appendChild(sheetProtection);
        body.appendChild(document.createElement('hr'));

        const list = document.createElement('ul');
        list.className = 'plexisum-grant-list';
        for (const rng of state.ranges) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            const from = cellAddress(rng.row_start, rng.column_start);
            const to = cellAddress(rng.row_end - 1, rng.column_end - 1);
            label.textContent = `${from}:${to} — ${rng.permission === 'read_only' ? 'Read only' : 'Editable'}`;
            item.appendChild(label);
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'btn btn-danger btn-sm';
            remove.textContent = 'Remove';
            remove.addEventListener('click', async () => {
                const result = await removeSumRangePermission(state.workbookId, rng.id);
                if (result?.error) {
                    window.showToast(`Could not remove: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                window.showToast('Range permission removed', 'success');
                await loadRanges();
                renderRangeList(body);
            });
            item.appendChild(remove);
            list.appendChild(item);
        }
        body.appendChild(list);
    }

    function parseRangeBounds(text) {
        const parts = String(text || '').trim().split(':');
        if (parts.length !== 2) return null;
        const from = parseCellAddress(parts[0]);
        const to = parseCellAddress(parts[1]);
        if (!from || !to) return null;
        const rowStart = Math.min(from.row, to.row);
        const rowEnd = Math.max(from.row, to.row) + 1;
        const columnStart = Math.min(from.column, to.column);
        const columnEnd = Math.max(from.column, to.column) + 1;
        if (rowEnd - rowStart > MAX_ROWS || columnEnd - columnStart > MAX_COLUMNS) return null;
        return { rowStart, rowEnd, columnStart, columnEnd };
    }

    async function loadRanges() {
        const result = await listSumRangePermissions(state.workbookId, state.activeSheetId);
        if (!result?.error) {
            state.ranges = Array.isArray(result.items) ? result.items : [];
        }
    }

    // ── charts / pivot / sparklines ────────────────────────────────────────

    function readRangeData() {
        const { startRow, startColumn, endRow, endColumn } = state.selectedRange;
        const r0 = Math.min(startRow, endRow);
        const r1 = Math.max(startRow, endRow);
        const c0 = Math.min(startColumn, endColumn);
        const c1 = Math.max(startColumn, endColumn);
        const data = [];
        for (let r = r0; r <= r1; r += 1) {
            const row = [];
            for (let c = c0; c <= c1; c += 1) {
                const cell = state.cells.get(cellKey(r, c));
                row.push(cell ? displayValue(cell) : '');
            }
            data.push(row);
        }
        return { data, rowStart: r0, columnStart: c0, rowEnd: r1, columnEnd: c1 };
    }

    function renderTable(grid) {
        const table = document.createElement('table');
        table.className = 'plexisum-data-table';
        const thead = document.createElement('thead');
        const tbody = document.createElement('tbody');
        grid.forEach((row, rIdx) => {
            const tr = document.createElement('tr');
            row.forEach((value) => {
                const cell = document.createElement(rIdx === 0 ? 'th' : 'td');
                cell.textContent = value == null ? '' : String(value);
                tr.appendChild(cell);
            });
            (rIdx === 0 ? thead : tbody).appendChild(tr);
        });
        table.append(thead, tbody);
        return table;
    }

    function makePanel(title) {
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', title);
        const head = document.createElement('div');
        head.className = 'plexisum-panel-head';
        const label = document.createElement('strong');
        label.textContent = title;
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'icon-btn plexisum-panel-close';
        close.setAttribute('aria-label', 'Close');
        close.textContent = '×';
        close.addEventListener('click', () => panel.remove());
        head.append(label, close);
        const body = document.createElement('div');
        body.className = 'plexisum-panel-body';
        panel.append(head, body);
        root.appendChild(panel);
        return { panel, body };
    }

    function selectedRangeLabel() {
        const { data, rowStart, columnStart, rowEnd, columnEnd } = readRangeData();
        if (data.length === 1 && data[0].length === 1) {
            return cellAddress(rowStart, columnStart);
        }
        return `${cellAddress(rowStart, columnStart)}:${cellAddress(rowEnd, columnEnd)}`;
    }

    async function saveFeature(featureType, definition) {
        try {
            await createSumFeature(state.workbookId, {
                feature_type: featureType,
                definition,
                sheet_id: state.activeSheetId,
            });
            window.showToast('Saved', 'success');
        } catch (err) {
            window.showToast(err?.detail || err?.message || 'Could not save', 'error');
        }
    }

    function appendSaveButton(body, label, definitionGetter) {
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'btn btn-primary btn-sm';
        save.textContent = label;
        save.addEventListener('click', () => void saveFeature(definitionGetter().featureType, definitionGetter().definition));
        body.appendChild(save);
    }

    function openChartPanel() {
        const { data, rowStart, columnStart, rowEnd, columnEnd } = readRangeData();
        const { body } = makePanel('Chart');
        const hint = document.createElement('p');
        hint.className = 'plexisum-panel-hint';
        hint.textContent = `Range ${selectedRangeLabel()} · first row is used as headers.`;
        body.appendChild(hint);
        const typeSel = document.createElement('select');
        typeSel.setAttribute('aria-label', 'Chart type');
        typeSel.innerHTML = ['column', 'bar', 'line', 'area', 'pie', 'donut']
            .map((type) => `<option value="${type}">${type[0].toUpperCase()}${type.slice(1)}</option>`)
            .join('');
        body.appendChild(typeSel);
        const stage = document.createElement('div');
        stage.className = 'plexisum-chart-stage';
        body.appendChild(stage);
        const render = () => {
            stage.innerHTML = new ChartEngine().create(data, {
                type: typeSel.value,
                title: state.title,
                width: 360,
                height: 220,
            });
        };
        typeSel.addEventListener('change', render);
        render();
        appendSaveButton(body, 'Save chart', () => ({
            featureType: 'chart',
            definition: {
                type: typeSel.value,
                title: state.title,
                range: `${cellAddress(rowStart, columnStart)}:${cellAddress(rowEnd, columnEnd)}`,
            },
        }));
    }

    function openPivotPanel() {
        const { data, rowStart, columnStart, rowEnd, columnEnd } = readRangeData();
        const { body } = makePanel('Pivot table');
        const hint = document.createElement('p');
        hint.className = 'plexisum-panel-hint';
        hint.textContent = `Range ${selectedRangeLabel()} · first row is used as headers.`;
        body.appendChild(hint);
        const engine = new PivotTableEngine();
        let config = autoConfigurePivot(data);
        const stage = document.createElement('div');
        stage.className = 'plexisum-pivot-stage';
        body.appendChild(stage);
        const render = () => {
            if (!data.length || !config.values.length) {
                stage.innerHTML = '';
                const empty = document.createElement('p');
                empty.className = 'plexisum-panel-empty';
                empty.textContent = 'Select a range with at least one header row and one numeric column.';
                stage.appendChild(empty);
                return;
            }
            stage.replaceChildren(renderTable(pivotToGrid(engine.create(data, config))));
        };
        render();
        if (config.values.length) {
            const agg = document.createElement('select');
            agg.setAttribute('aria-label', 'Aggregation');
            agg.innerHTML = ['sum', 'count', 'avg', 'min', 'max']
                .map((a) => `<option value="${a}"${config.values[0].agg === a ? ' selected' : ''}>${a.toUpperCase()}</option>`)
                .join('');
            agg.addEventListener('change', () => {
                config = { ...config, values: config.values.map((v) => ({ ...v, agg: agg.value })) };
                render();
            });
            body.insertBefore(agg, stage);
        }
        appendSaveButton(body, 'Save pivot', () => ({
            featureType: 'pivot',
            definition: {
                rows: config.rows || [],
                columns: config.columns || [],
                values: config.values || [],
                range: `${cellAddress(rowStart, columnStart)}:${cellAddress(rowEnd, columnEnd)}`,
            },
        }));
    }

    function openSparklinePanel() {
        const { data, rowStart, columnStart, rowEnd, columnEnd } = readRangeData();
        const { body } = makePanel('Sparklines');
        const hint = document.createElement('p');
        hint.className = 'plexisum-panel-hint';
        hint.textContent = `Range ${selectedRangeLabel()} · one sparkline per row across its numeric cells.`;
        body.appendChild(hint);
        const typeSel = document.createElement('select');
        typeSel.setAttribute('aria-label', 'Sparkline type');
        typeSel.innerHTML = ['line', 'column', 'winloss']
            .map((type) => `<option value="${type}">${type[0].toUpperCase()}${type.slice(1)}</option>`)
            .join('');
        body.appendChild(typeSel);
        const stage = document.createElement('div');
        stage.className = 'plexisum-sparkline-stage';
        body.appendChild(stage);
        const render = () => {
            stage.innerHTML = '';
            const svgs = [];
            for (const row of data) {
                const values = row
                    .map((value) => (value === '' ? null : Number(value)))
                    .filter((value) => value !== null && Number.isFinite(value));
                if (values.length) {
                    svgs.push(createSparkline(values, { type: typeSel.value, width: 340, height: 24 }));
                }
            }
            if (!svgs.length) {
                const empty = document.createElement('p');
                empty.className = 'plexisum-panel-empty';
                empty.textContent = 'No numeric values in the selected range.';
                stage.appendChild(empty);
                return;
            }
            for (const svg of svgs) {
                const wrap = document.createElement('div');
                wrap.className = 'plexisum-sparkline-row';
                wrap.innerHTML = svg;
                stage.appendChild(wrap);
            }
        };
        typeSel.addEventListener('change', render);
        render();
        appendSaveButton(body, 'Save sparklines', () => ({
            featureType: 'sparkline',
            definition: {
                type: typeSel.value,
                range: `${cellAddress(rowStart, columnStart)}:${cellAddress(rowEnd, columnEnd)}`,
            },
        }));
    }

    function readRangeCells(rangeText) {
        const bounds = parseRangeBounds(rangeText);
        if (!bounds) return null;
        const data = [];
        for (let r = bounds.rowStart; r < bounds.rowEnd; r += 1) {
            const row = [];
            for (let c = bounds.columnStart; c < bounds.columnEnd; c += 1) {
                const cell = state.cells.get(cellKey(r, c));
                row.push(cell ? displayValue(cell) : '');
            }
            data.push(row);
        }
        return data;
    }

    function renderFeaturePreview(feature, card) {
        const definition = feature.definition || {};
        const range = definition.range;
        const data = range ? readRangeCells(range) : null;
        const stage = document.createElement('div');
        if (feature.feature_type === 'chart' && data) {
            stage.className = 'plexisum-chart-stage';
            stage.innerHTML = new ChartEngine().create(data, {
                type: definition.type || 'column',
                title: definition.title || state.title,
                width: 340,
                height: 200,
            });
        } else if (feature.feature_type === 'pivot' && data) {
            stage.className = 'plexisum-pivot-stage';
            const config = {
                rows: definition.rows || [],
                columns: definition.columns || [],
                values: definition.values || [],
            };
            const engine = new PivotTableEngine();
            if (config.values.length) {
                stage.replaceChildren(renderTable(pivotToGrid(engine.create(data, config))));
            } else {
                stage.replaceChildren(renderTable(pivotToGrid(engine.create(data, autoConfigurePivot(data)))));
            }
        } else if (feature.feature_type === 'sparkline' && data) {
            stage.className = 'plexisum-sparkline-stage';
            for (const row of data) {
                const values = row
                    .map((value) => (value === '' ? null : Number(value)))
                    .filter((value) => value !== null && Number.isFinite(value));
                if (values.length) {
                    const wrap = document.createElement('div');
                    wrap.className = 'plexisum-sparkline-row';
                    wrap.innerHTML = createSparkline(values, { type: definition.type || 'line', width: 320, height: 22 });
                    stage.appendChild(wrap);
                }
            }
        } else if (feature.feature_type === 'named_range') {
            const note = document.createElement('p');
            note.className = 'plexisum-panel-hint';
            note.textContent = `${definition.name || '?'} → ${definition.range || '?'}`;
            stage.appendChild(note);
        } else if (feature.feature_type === 'scenario') {
            const note = document.createElement('p');
            note.className = 'plexisum-panel-hint';
            const cells = definition.cells || [];
            note.textContent = `${cells.length} cell${cells.length === 1 ? '' : 's'} snapshot`;
            stage.appendChild(note);
        } else {
            const note = document.createElement('p');
            note.className = 'plexisum-panel-hint';
            note.textContent = range
                ? `Range ${range} is outside the loaded viewport.`
                : 'Definition saved without a data range.';
            stage.appendChild(note);
        }
        card.appendChild(stage);
    }

    function featureLabel(type) {
        const labels = {
            chart: 'Chart',
            pivot: 'Pivot table',
            sparkline: 'Sparklines',
            named_range: 'Named range',
            scenario: 'Scenario',
        };
        if (labels[type]) return labels[type];
        return String(type || 'Feature')
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (char) => char.toUpperCase());
    }

    async function openFeaturesPanel() {
        const { body } = makePanel('Saved features');
        const list = document.createElement('div');
        list.className = 'plexisum-feature-list';
        body.appendChild(list);
        const result = await listSumFeatures(state.workbookId);
        const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
        if (!features.length) {
            const empty = document.createElement('p');
            empty.className = 'plexisum-panel-empty';
            empty.textContent = 'No saved features yet.';
            list.appendChild(empty);
            return;
        }
        for (const feature of features) {
            const card = document.createElement('div');
            card.className = 'plexisum-feature-card';
            const head = document.createElement('div');
            head.className = 'plexisum-feature-head';
            const label = document.createElement('strong');
            label.textContent = featureLabel(feature.feature_type);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'icon-btn';
            del.textContent = '×';
            del.setAttribute('aria-label', `Delete ${feature.feature_type}`);
            del.addEventListener('click', async () => {
                const res = await deleteSumFeature(state.workbookId, feature.id);
                if (res?.error) {
                    window.showToast(`Could not delete: ${res.error.message || 'request failed'}`, 'error');
                } else {
                    card.remove();
                    window.showToast('Deleted', 'success');
                }
            });
            head.append(label, del);
            card.appendChild(head);
            renderFeaturePreview(feature, card);
            list.appendChild(card);
        }
    }

    // ── Data hub: what-if analysis, named ranges, print ────────────────────

    /**
     * Evaluate a formula against the live cell map with one or more cell
     * values overridden (used by goal seek, solver, and data tables).
     * Direct cell references see the substitution; range reads fall back to
     * the live values (the input cells of a what-if model are single cells).
     */
    function evaluateFormulaWithSubstitutions(formula, substitutions) {
        const runtime = state.formulaRuntime;
        runtime.engine.cache.clear();
        const resolver = (sheet, row, col) => {
            const key = cellKey(row, col);
            if (substitutions && substitutions.has(key)) {
                const value = substitutions.get(key);
                return {
                    value_type: typeof value === 'number' ? 'number' : 'text',
                    value,
                    formula: null,
                    computed: value,
                };
            }
            return state.cells.get(key) || null;
        };
        return runtime.engine.evaluate(`=${formula}`, resolver);
    }

    function classifyLiteral(raw) {
        const text = String(raw == null ? '' : raw).trim();
        if (text === '') return { value_type: 'blank', value: null };
        if (/^-?\d+(\.\d+)?$/.test(text)) return { value_type: 'number', value: Number(text) };
        return { value_type: 'text', value: String(raw) };
    }

    /**
     * Write a batch of cell values locally (optimistic), recompute affected
     * formulas, and enqueue one idempotent set_cell op. Used by scenario
     * apply and data-table insertion. When `literal` is true, values are
     * written as numbers/text only (never formulas).
     */
    async function applyCellValues(cells, { literal = false } = {}) {
        if (state.busy || !state.canEdit) return;
        const changes = [];
        const forward = [];
        const inverse = [];
        let needReindex = false;
        for (const entry of cells) {
            const row = Number(entry?.row);
            const column = Number(entry?.column);
            if (!Number.isInteger(row) || !Number.isInteger(column)) continue;
            if (isProtectedCell(row, column)) continue;
            const previous = state.cells.get(cellKey(row, column)) || {};
            if (previous.formula) needReindex = true;
            const parsed = literal
                ? classifyLiteral(entry?.value)
                : classifyValue(entry?.value == null || entry.value === '' ? '' : String(entry.value));
            const nextCell = {
                value_type: parsed.value_type,
                value: parsed.value,
                formula: parsed.value_type === 'formula' ? parsed.value : null,
                computed: null,
                style: previous.style || null,
                revision: state.revision,
            };
            state.cells.set(cellKey(row, column), nextCell);
            changes.push({ row, column });
            forward.push(cellEntry(row, column, nextCell));
            inverse.push(cellEntry(row, column, previous));
        }
        if (!changes.length) return;
        if (needReindex) state.formulaRuntime.indexFormulas();
        state.formulaRuntime.syncCells(changes);
        const computed = state.formulaRuntime.recomputeAffected(changes);
        for (const [key, value] of computed) {
            const cell = state.cells.get(key);
            if (cell) cell.computed = value;
        }
        if (state.univerHandle) {
            state.univerHandle.setViewport({
                cells: changes.map(({ row, column }) => ({
                    row,
                    column,
                    ...state.cells.get(cellKey(row, column)),
                })),
            });
        }
        selectCell(state.selectedRow, state.selectedColumn);
        const payload = {
            operation_id: newOperationId(),
            operation_type: 'set_cell',
            base_revision: state.revision,
            cells: changes.map(({ row, column }) => {
                const cell = state.cells.get(cellKey(row, column));
                return {
                    row,
                    column,
                    value_type: cell.value_type,
                    value: cell.value,
                    formula: cell.formula,
                    style: cell.style,
                };
            }),
        };
        pushUndo('set_cell', forward, inverse);
        enqueueCellOp(payload);
    }

    function usedRange() {
        let minRow = Infinity;
        let maxRow = -1;
        let minCol = Infinity;
        let maxCol = -1;
        for (const [key, cell] of state.cells) {
            if (!cell) continue;
            const isBlank = cell.value_type === 'blank' && cell.value == null && !cell.formula;
            if (isBlank) continue;
            const { row, column } = parseCellKey(key);
            minRow = Math.min(minRow, row);
            maxRow = Math.max(maxRow, row);
            minCol = Math.min(minCol, column);
            maxCol = Math.max(maxCol, column);
        }
        if (maxRow < 0) return { minRow: 0, maxRow: 0, minCol: 0, maxCol: 0 };
        return { minRow, maxRow, minCol, maxCol };
    }

    async function refreshNamedRanges() {
        const result = await listSumFeatures(state.workbookId);
        const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
        const map = namedRangesFromFeatures(features);
        state.formulaRuntime.setNamedRanges(map);
        state.formulaRuntime.indexFormulas();
        const computed = state.formulaRuntime.recomputeAll();
        for (const [key, value] of computed) {
            const cell = state.cells.get(key);
            if (cell && (cell.computed === undefined || cell.computed === null)) cell.computed = value;
        }
        return features;
    }

    function openDataHubPanel() {
        const { body } = makePanel('Data tools');
        const actions = [
            { label: 'Goal Seek', icon: 'target', hint: 'Find the input that makes a formula reach a target value.', open: openGoalSeekPanel },
            { label: 'Solver', icon: 'function', hint: 'Minimize or maximize a formula by changing several input cells.', open: openSolverPanel },
            { label: 'Data Table', icon: 'table', hint: 'One- or two-variable what-if table.', open: openDataTablePanel },
            { label: 'Scenarios', icon: 'stack', hint: 'Save and switch between what-if cell snapshots.', open: () => void openScenariosPanel() },
            { label: 'Named Ranges', icon: 'tag', hint: 'Name a range and use it in formulas.', open: () => void openNamedRangesPanel() },
            { label: 'Print Layout', icon: 'printer', hint: 'Paper size, orientation, margins, and print preview.', open: openPrintPanel },
        ];
        const grid = document.createElement('div');
        grid.className = 'plexisum-datahub-grid';
        for (const action of actions) {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'plexisum-datahub-card';
            const icon = createIcon(action.icon);
            const name = document.createElement('strong');
            name.textContent = action.label;
            const hint = document.createElement('span');
            hint.textContent = action.hint;
            card.append(icon, name, hint);
            card.addEventListener('click', () => {
                const open = action.open;
                if (typeof open === 'function') open();
            });
            grid.appendChild(card);
        }
        body.appendChild(grid);
    }

    async function openNamedRangesPanel() {
        const { body } = makePanel('Named ranges');
        const form = document.createElement('div');
        form.className = 'plexisum-grant-form';
        const name = document.createElement('input');
        name.type = 'text';
        name.placeholder = 'Name (e.g. Sales)';
        name.setAttribute('aria-label', 'Named range name');
        const range = document.createElement('input');
        range.type = 'text';
        range.placeholder = 'Range (e.g. A1:B10)';
        range.setAttribute('aria-label', 'Named range reference');
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'btn btn-primary btn-sm';
        add.textContent = 'Add';
        add.addEventListener('click', async () => {
            const validated = validateNamedRange(name.value, range.value);
            if (validated.error) {
                window.showToast(validated.error, 'warning');
                return;
            }
            await saveFeature('named_range', { name: validated.name, range: validated.range });
            name.value = '';
            range.value = '';
            await refreshNamedRanges();
            renderNamedRangeList(list);
        });
        form.append(name, range, add);
        body.appendChild(form);
        const list = document.createElement('ul');
        list.className = 'plexisum-grant-list';
        body.appendChild(list);
        renderNamedRangeList(list);
    }

    async function renderNamedRangeList(list) {
        list.innerHTML = '';
        const result = await listSumFeatures(state.workbookId);
        const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
        const named = features.filter((f) => f.feature_type === 'named_range');
        if (!named.length) {
            const empty = document.createElement('li');
            empty.textContent = 'No named ranges yet.';
            list.appendChild(empty);
            return;
        }
        for (const feature of named) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = `${feature.definition?.name || '?'} → ${feature.definition?.range || '?'}`;
            item.appendChild(label);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'btn btn-danger btn-sm';
            del.textContent = 'Delete';
            del.addEventListener('click', async () => {
                const res = await deleteSumFeature(state.workbookId, feature.id);
                if (res?.error) {
                    window.showToast(`Could not delete: ${res.error.message || 'request failed'}`, 'error');
                    return;
                }
                window.showToast('Named range deleted', 'success');
                await refreshNamedRanges();
                renderNamedRangeList(list);
            });
            item.appendChild(del);
            list.appendChild(item);
        }
    }

    async function openScenariosPanel() {
        const { body } = makePanel('Scenarios');
        const form = document.createElement('div');
        form.className = 'plexisum-grant-form';
        const name = document.createElement('input');
        name.type = 'text';
        name.placeholder = 'Scenario name';
        name.setAttribute('aria-label', 'Scenario name');
        const capture = document.createElement('button');
        capture.type = 'button';
        capture.className = 'btn btn-primary btn-sm';
        capture.textContent = 'Capture selection';
        capture.addEventListener('click', async () => {
const { data, rowStart, columnStart } = readRangeData();
            const cells = [];
            for (let r = 0; r < data.length; r += 1) {
                for (let c = 0; c < data[r].length; c += 1) {
                    const value = data[r][c];
                    if (value === '') continue;
                    cells.push({ row: rowStart + r, column: columnStart + c, value });
                }
            }
            const validated = validateScenario(name.value, cells);
            if (validated.error) {
                window.showToast(validated.error, 'warning');
                return;
            }
            await saveFeature('scenario', { name: validated.name, cells: validated.cells });
            name.value = '';
            renderScenarioList(list);
        });
        form.append(name, capture);
        body.appendChild(form);
        const list = document.createElement('ul');
        list.className = 'plexisum-grant-list';
        body.appendChild(list);
        renderScenarioList(list);
    }

    async function renderScenarioList(list) {
        list.innerHTML = '';
        const result = await listSumFeatures(state.workbookId);
        const features = (!result?.error && Array.isArray(result.items)) ? result.items : [];
        const scenarios = features.filter((f) => f.feature_type === 'scenario');
        if (!scenarios.length) {
            const empty = document.createElement('li');
            empty.textContent = 'No scenarios yet. Select input cells and capture them.';
            list.appendChild(empty);
            return;
        }
        for (const feature of scenarios) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            const cells = feature.definition?.cells || [];
            label.textContent = `${feature.definition?.name || '?'} · ${cells.length} cell${cells.length === 1 ? '' : 's'}`;
            item.appendChild(label);
            const apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'btn btn-secondary btn-sm';
            apply.textContent = 'Apply';
            apply.addEventListener('click', async () => {
                await applyCellValues(cells);
                window.showToast(`Scenario "${feature.definition?.name}" applied`, 'success');
            });
            item.appendChild(apply);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'btn btn-danger btn-sm';
            del.textContent = 'Delete';
            del.addEventListener('click', async () => {
                const res = await deleteSumFeature(state.workbookId, feature.id);
                if (res?.error) {
                    window.showToast(`Could not delete: ${res.error.message || 'request failed'}`, 'error');
                    return;
                }
                window.showToast('Scenario deleted', 'success');
                renderScenarioList(list);
            });
            item.appendChild(del);
            list.appendChild(item);
        }
    }

    function formulaAtAddress(addressText) {
        const addr = parseCellAddress(addressText);
        if (!addr) return { error: 'Enter a valid cell address like A1.' };
        const cell = state.cells.get(cellKey(addr.row, addr.column));
        if (!cell || !cell.formula) return { error: 'That cell does not contain a formula.' };
        return { row: addr.row, column: addr.column, formula: cell.formula };
    }

    function openGoalSeekPanel() {
        const { body } = makePanel('Goal Seek');
        const setCell = document.createElement('input');
        setCell.type = 'text';
        setCell.placeholder = 'Set cell (formula)';
        setCell.value = cellAddress(state.selectedRow, state.selectedColumn);
        const toValue = document.createElement('input');
        toValue.type = 'number';
        toValue.step = 'any';
        toValue.placeholder = 'To value';
        toValue.value = '0';
        const byCell = document.createElement('input');
        byCell.type = 'text';
        byCell.placeholder = 'By changing cell';
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'btn btn-primary btn-sm';
        run.textContent = 'Goal Seek';
        const stage = document.createElement('div');
        stage.className = 'plexisum-solver-stage';
        body.append(setCell, toValue, byCell, run, stage);

        let lastResult = null;
        run.addEventListener('click', () => {
            const targetInfo = formulaAtAddress(setCell.value);
            if (targetInfo.error) {
                window.showToast(targetInfo.error, 'warning');
                return;
            }
            const inputAddr = parseCellAddress(byCell.value);
            if (!inputAddr) {
                window.showToast('Enter a valid "by changing cell" address.', 'warning');
                return;
            }
            const inputKey = cellKey(inputAddr.row, inputAddr.column);
            const current = state.cells.get(inputKey);
            const guess = Number(displayValue(current));
            const fn = (x) => evaluateFormulaWithSubstitutions(
                targetInfo.formula,
                new Map([[inputKey, x]]),
            );
            const result = goalSeek({
                fn,
                target: Number(toValue.value),
                guess: Number.isFinite(guess) ? guess : 0,
            });
            if (result.error) {
                stage.textContent = result.error;
                lastResult = null;
                return;
            }
            lastResult = { ...result, inputRow: inputAddr.row, inputColumn: inputAddr.column };
            stage.innerHTML = '';
            const summary = document.createElement('p');
            summary.className = 'plexisum-panel-hint';
            summary.textContent = `${byCell.value} → ${Number(result.value).toPrecision(12)} · result ${Number(result.residual + Number(toValue.value)).toPrecision(12)} · ${result.iterations} iteration${result.iterations === 1 ? '' : 's'}`;
            stage.appendChild(summary);
            const apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'btn btn-secondary btn-sm';
            apply.textContent = 'Apply value';
            apply.addEventListener('click', () => {
                void commitCell(lastResult.inputRow, lastResult.inputColumn, String(lastResult.value));
            });
            stage.appendChild(apply);
        });
    }

    function openSolverPanel() {
        const { body } = makePanel('Solver');
        const objectiveCell = document.createElement('input');
        objectiveCell.type = 'text';
        objectiveCell.placeholder = 'Objective cell (formula)';
        objectiveCell.value = cellAddress(state.selectedRow, state.selectedColumn);
        const direction = document.createElement('select');
        direction.setAttribute('aria-label', 'Optimize direction');
        direction.innerHTML = '<option value="min">Minimize</option><option value="max">Maximize</option>';
        const variables = document.createElement('input');
        variables.type = 'text';
        variables.placeholder = 'Variable cells (comma separated, e.g. B1, B2)';
        const lower = document.createElement('input');
        lower.type = 'text';
        lower.placeholder = 'Lower bounds (optional, comma separated)';
        const upper = document.createElement('input');
        upper.type = 'text';
        upper.placeholder = 'Upper bounds (optional, comma separated)';
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'btn btn-primary btn-sm';
        run.textContent = 'Solve';
        const stage = document.createElement('div');
        stage.className = 'plexisum-solver-stage';
        body.append(objectiveCell, direction, variables, lower, upper, run, stage);

        let lastResult = null;
        run.addEventListener('click', () => {
            const targetInfo = formulaAtAddress(objectiveCell.value);
            if (targetInfo.error) {
                window.showToast(targetInfo.error, 'warning');
                return;
            }
            const variableAddrs = variables.value.split(',').map((v) => v.trim()).filter(Boolean).map(parseCellAddress);
            if (!variableAddrs.length || variableAddrs.some((a) => !a)) {
                window.showToast('Enter at least one valid variable cell.', 'warning');
                return;
            }
            const keys = variableAddrs.map((a) => cellKey(a.row, a.column));
            const parseBounds = (text) => {
                const vals = text.split(',').map((v) => Number(v.trim())).filter((v) => Number.isFinite(v));
                return vals.length === keys.length ? vals : undefined;
            };
            const maximize = direction.value === 'max';
            const evaluateAt = (x) => {
                const subs = new Map(keys.map((key, i) => [key, x[i]]));
                const value = Number(evaluateFormulaWithSubstitutions(targetInfo.formula, subs));
                return maximize ? -value : value;
            };
            const initial = keys.map((key) => {
                const cell = state.cells.get(key);
                const value = Number(displayValue(cell));
                return Number.isFinite(value) ? value : 0;
            });
            const result = minimize({
                objective: evaluateAt,
                initial,
                lower: parseBounds(lower.value),
                upper: parseBounds(upper.value),
            });
            if (result.error) {
                stage.textContent = result.error;
                return;
            }
            lastResult = { ...result, variableAddrs, maximize };
            stage.innerHTML = '';
            const summary = document.createElement('p');
            summary.className = 'plexisum-panel-hint';
            const best = maximize ? -result.value : result.value;
            summary.textContent = `${maximize ? 'Maximum' : 'Minimum'} ${Number(best).toPrecision(12)} after ${result.iterations} iteration${result.iterations === 1 ? '' : 's'}`;
            stage.appendChild(summary);
            const list = document.createElement('ul');
            list.className = 'plexisum-grant-list';
            result.point.forEach((value, i) => {
                const item = document.createElement('li');
                item.textContent = `${variables.value.split(',').map((v) => v.trim())[i]} = ${Number(value).toPrecision(12)}`;
                list.appendChild(item);
            });
            stage.appendChild(list);
            const apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'btn btn-secondary btn-sm';
            apply.textContent = 'Apply values';
            apply.addEventListener('click', () => {
                const cells = lastResult.variableAddrs.map((addr, i) => ({
                    row: addr.row,
                    column: addr.column,
                    value: lastResult.point[i],
                }));
                void applyCellValues(cells, { literal: true });
            });
            stage.appendChild(apply);
        });
    }

    function openDataTablePanel() {
        const { body } = makePanel('Data table');
        const mode = document.createElement('select');
        mode.setAttribute('aria-label', 'Data table type');
        mode.innerHTML = '<option value="one">One variable</option><option value="two">Two variables</option>';
        const formulaCell = document.createElement('input');
        formulaCell.type = 'text';
        formulaCell.placeholder = 'Formula cell';
        formulaCell.value = cellAddress(state.selectedRow, state.selectedColumn);
        const inputCell = document.createElement('input');
        inputCell.type = 'text';
        inputCell.placeholder = 'Input cell';
        const rowInput = document.createElement('input');
        rowInput.type = 'text';
        rowInput.placeholder = 'Row input cell';
        const colInput = document.createElement('input');
        colInput.type = 'text';
        colInput.placeholder = 'Column input cell';
        const values = document.createElement('textarea');
        values.placeholder = 'Values (comma or line separated)';
        values.setAttribute('aria-label', 'Input values');
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'btn btn-primary btn-sm';
        run.textContent = 'Compute';
        const stage = document.createElement('div');
        stage.className = 'plexisum-data-table-stage';
        body.append(mode, formulaCell, inputCell, rowInput, colInput, values, run, stage);

        const syncVisibility = () => {
            const two = mode.value === 'two';
            inputCell.style.display = two ? 'none' : '';
            rowInput.style.display = two ? '' : 'none';
            colInput.style.display = two ? '' : 'none';
        };
        mode.addEventListener('change', syncVisibility);
        syncVisibility();

        let _lastGrid = null;
        run.addEventListener('click', () => {
            const targetInfo = formulaAtAddress(formulaCell.value);
            if (targetInfo.error) {
                window.showToast(targetInfo.error, 'warning');
                return;
            }
            const valueList = parseValueList(values.value);
            if (!valueList.length) {
                window.showToast('Enter at least one numeric value.', 'warning');
                return;
            }
            let result;
            if (mode.value === 'one') {
                const addr = parseCellAddress(inputCell.value);
                if (!addr) {
                    window.showToast('Enter a valid input cell.', 'warning');
                    return;
                }
                const key = cellKey(addr.row, addr.column);
                result = oneVariableDataTable({
                    formula: targetInfo.formula,
                    inputCell: inputCell.value,
                    values: valueList,
                    evaluate: (value) => evaluateFormulaWithSubstitutions(
                        targetInfo.formula,
                        new Map([[key, value]]),
                    ),
                });
            } else {
                const rowAddr = parseCellAddress(rowInput.value);
                const colAddr = parseCellAddress(colInput.value);
                if (!rowAddr || !colAddr) {
                    window.showToast('Enter valid row and column input cells.', 'warning');
                    return;
                }
                const rowKey = cellKey(rowAddr.row, rowAddr.column);
                const colKey = cellKey(colAddr.row, colAddr.column);
                result = twoVariableDataTable({
                    formula: targetInfo.formula,
                    rowInput: rowInput.value,
                    rowValues: valueList,
                    columnInput: colInput.value,
                    columnValues: valueList,
                    evaluate: (rowValue, colValue) => evaluateFormulaWithSubstitutions(
                        targetInfo.formula,
                        new Map([[rowKey, rowValue], [colKey, colValue]]),
                    ),
                });
            }
            if (result.error) {
                stage.textContent = result.error;
_lastGrid = null;
                return;
            }
            const grid = result.headers ? [result.headers, ...result.rows] : result.rows;
            _lastGrid = grid;
            stage.innerHTML = '';
            stage.appendChild(renderTable(grid));
            const insert = document.createElement('button');
            insert.type = 'button';
            insert.className = 'btn btn-secondary btn-sm';
            insert.textContent = 'Insert results at…';
            insert.addEventListener('click', () => {
                const topLeft = window.prompt('Top-left cell for the results:', cellAddress(
                    targetInfo.row + 1,
                    targetInfo.column,
                ));
                if (!topLeft) return;
                const anchor = parseCellAddress(topLeft);
                if (!anchor) {
                    window.showToast('Enter a valid cell address.', 'warning');
                    return;
                }
                const cells = [];
                for (let r = 0; r < grid.length; r += 1) {
                    for (let c = 0; c < grid[r].length; c += 1) {
                        cells.push({ row: anchor.row + r, column: anchor.column + c, value: grid[r][c] });
                    }
                }
                void applyCellValues(cells, { literal: true });
            });
            stage.appendChild(insert);
        });
    }

    function openPrintPanel() {
        const { body } = makePanel('Print layout');
        const form = document.createElement('div');
        form.className = 'plexisum-grant-form';
        const size = document.createElement('select');
        size.setAttribute('aria-label', 'Paper size');
        size.innerHTML = ['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid']
            .map((s) => `<option value="${s}"${s === 'A4' ? ' selected' : ''}>${s}</option>`)
            .join('');
        const orientation = document.createElement('select');
        orientation.setAttribute('aria-label', 'Orientation');
        orientation.innerHTML = '<option value="portrait">Portrait</option><option value="landscape">Landscape</option>';
        const margins = document.createElement('input');
        margins.type = 'number';
        margins.min = '0';
        margins.value = '15';
        margins.setAttribute('aria-label', 'Margins (mm)');
        form.append(size, orientation, margins);
        body.appendChild(form);

        const preview = document.createElement('div');
        preview.className = 'plexisum-print-preview';
        body.appendChild(preview);

        const renderPreview = () => {
            const { minRow, maxRow, minCol, maxCol } = usedRange();
            const grid = [];
            for (let r = minRow; r <= maxRow; r += 1) {
                const row = [];
                for (let c = minCol; c <= maxCol; c += 1) {
                    const cell = state.cells.get(cellKey(r, c));
                    row.push(cell ? displayValue(cell) : '');
                }
                grid.push(row);
            }
            preview.innerHTML = '';
            preview.appendChild(renderTable(grid));
        };
        renderPreview();

        const print = document.createElement('button');
        print.type = 'button';
        print.className = 'btn btn-primary btn-sm';
        print.textContent = 'Print';
        print.addEventListener('click', () => {
            const { minRow, maxRow, minCol, maxCol } = usedRange();
            const rows = [];
            for (let r = minRow; r <= maxRow; r += 1) {
                const cells = [];
                for (let c = minCol; c <= maxCol; c += 1) {
                    const cell = state.cells.get(cellKey(r, c));
                    const value = cell ? displayValue(cell) : '';
                    cells.push(`<td>${window.escapeHtml(String(value))}</td>`);
                }
                rows.push(`<tr>${cells.join('')}</tr>`);
            }
            const pageSize = size.value;
            const orient = orientation.value;
            const marginMm = Number(margins.value) || 0;
            const printWindow = window.open('', '_blank');
            if (!printWindow) {
                window.showToast('Pop-up blocked; allow pop-ups to print.', 'warning');
                return;
            }
            printWindow.document.write(`<!doctype html>
<html><head><meta charset="utf-8"><title>${window.escapeHtml(state.title)}</title>
<style>
@page { size: ${pageSize} ${orient}; margin: ${marginMm}mm; }
body { font-family: system-ui, sans-serif; }
table { border-collapse: collapse; width: 100%; }
td { border: 1px solid #d1d5db; padding: 4px 6px; font-size: 12px; white-space: pre; }
</style></head><body><h1>${window.escapeHtml(state.title)}</h1><table>${rows.join('')}</table>
<script>window.onload = function () { window.print(); }</script>
</body></html>`);
            printWindow.document.close();
        });
        body.appendChild(print);
    }

    function renderColumnHeaderStrip() {
        columnHeaders.innerHTML = '';
        const filteredColumns = new Set(
            (Array.isArray(state.filters) ? state.filters : []).map((f) => Number(f.column)),
        );
        // Cap at a sane number of columns; the strip is a quick filter affordance,
        // not a full column navigator (the grid itself scrolls columns).
        const count = Math.max(1, Math.min(state.columnCount, 52));
        for (let col = 0; col < count; col += 1) {
            const isFiltered = filteredColumns.has(col);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'plexisum-col-header';
            btn.setAttribute('role', 'columnheader');
            if (isFiltered) btn.classList.add('is-filtered');
            btn.title = isFiltered
                ? `Column ${columnLabel(col)} has an active filter`
                : `Filter column ${columnLabel(col)}`;
            btn.setAttribute('aria-label', btn.title);
            const label = document.createElement('span');
            label.className = 'plexisum-col-header-label';
            label.textContent = columnLabel(col);
            const icon = document.createElement('i');
            icon.className = `ph ph-${isFiltered ? 'funnel-simple-fill' : 'funnel'} plexisum-col-header-icon`;
            icon.setAttribute('aria-hidden', 'true');
            btn.append(label, icon);
            btn.addEventListener('click', () => void openFilterPanel(col));
            columnHeaders.appendChild(btn);
        }
    }

    function renderSheetTabs() {
        sheetTabs.innerHTML = '';
        for (const sheet of state.sheets) {
            const tab = document.createElement('button');
            tab.type = 'button';
            tab.className = 'plexisum-sheet-tab';
            if (String(sheet.id) === String(state.activeSheetId)) {
                tab.classList.add('is-active');
                tab.setAttribute('aria-selected', 'true');
            } else {
                tab.setAttribute('aria-selected', 'false');
            }
            tab.textContent = sheet.name || 'Sheet';
            tab.setAttribute('aria-label', `Switch to sheet ${sheet.name || 'Sheet'}`);
            tab.addEventListener('click', () => {
                state.activeSheetId = sheet.id;
                renderSheetTabs();
                void loadViewport();
            });
            tab.addEventListener('contextmenu', (event) => openSheetMenu(event, sheet));
            sheetTabs.appendChild(tab);
        }
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'plexisum-sheet-add';
        add.setAttribute('aria-label', 'Add sheet');
        add.textContent = '+';
        add.addEventListener('click', async () => {
            const name = window.prompt('New sheet name:', `Sheet ${state.sheets.length + 1}`);
            if (!name || !name.trim()) return;
            const result = await createSumSheet(state.workbookId, { name: name.trim() });
            if (result?.error) {
                window.showToast(`Could not add sheet: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            state.sheets.push(result);
            state.activeSheetId = result.id;
            renderSheetTabs();
            await loadViewport();
        });
        sheetTabs.appendChild(add);
    }

    updateRevisionLabel();
    updatePinButton();
    updateTemplateButton();
    renderSheetTabs();
    renderColumnHeaderStrip();
    updatePermissionUi();
    updateUndoRedoButtons();
    // Start the lazy Univer chunk load NOW so the engine boot overlaps the
    // first viewport fetch instead of serializing behind it: loadViewport()
    // awaits getSumViewport(), while the chunk loads in parallel. mountUniver()
    // awaits the same cached module promise, so by the time the viewport
    // arrives the module graph is (usually) already warm.
    void import('./univer-renderer.js')
        .then((mod) => mod.preloadUniverRenderer?.())
        .catch(() => {
            // Best-effort preload; mountUniver's own try/catch handles a
            // real load failure.
        });
    // Attach the real-time fabric BEFORE the async boot work. The gateway can
    // deliver a collaborator SUM_OP at any moment after the workbook is
    // fetched, and handleGatewayOp only fans frames out to subscriptions that
    // exist at delivery time — subscribing after loadViewport()/WAL replay
    // would silently drop any delta that lands in that window (the root cause
    // of the remote-delta flake: the delta was injected before the
    // subscription registered). applyRemoteOp already tolerates an unmounted
    // renderer by falling back to a full viewport reload, so registering
    // up-front is safe.
    startRealtimeSync();
    // Boot sequence: seed the viewport, then replay any offline edits that
    // survived in the client WAL (page-reload durability). Replay is
    // idempotent by operation_id and rebases on conflict.
    void (async () => {
        await loadViewport();
        if (state.disposed) return;
        // Load named ranges so formulas that reference them evaluate against
        // the current definitions (and recompute the grid with them applied).
        try {
            await refreshNamedRanges();
        } catch (error) {
            console.warn('[PlexiSum] named-range load failed:', error);
        }
        const before = state.revision;
        let replayed = before;
        try {
            replayed = await SumRealtime.replayWorkbookWal(
                state.workbookId,
                state.revision,
            );
        } catch (error) {
            // Offline durability is best-effort: if IndexedDB is unavailable
            // (e.g. private browsing), continue with the live grid instead of
            // blocking the real-time fabric.
            console.warn('[PlexiSum] WAL replay failed:', error);
        }
        state.revision = Number(replayed) || state.revision;
        if (Number(replayed) > before) {
            await loadViewport();
        }
    })();
    // Undo/redo is server-backed in both renderers (the same operation
    // pipeline persists the inverse). The capture phase pre-empts Univer's
    // own Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y shortcuts so its native undo stack
    // (fed only by its local history) can never diverge from the server.
    const keydownHandler = (event) => {
        if (state.disposed) return;
        if (!root.contains(event.target) && event.target !== document.body) return;
        const key = event.key.toLowerCase();
        const mod = event.ctrlKey || event.metaKey;
        if (!mod || (key !== 'z' && key !== 'y')) return;
        const redo = (key === 'y') || (key === 'z' && event.shiftKey);
        event.preventDefault();
        event.stopPropagation();
        if (redo) void redoLastEdit();
        else void undoLastEdit();
    };
    state.keydownHandler = keydownHandler;
    document.addEventListener('keydown', keydownHandler, true);

    // Clean up timers and live listeners if the workspace is replaced/removed.
    const cleanupObserver = new MutationObserver(() => {
        if (!document.contains(root)) {
            stopRealtimeSync();
            cleanupObserver.disconnect();
        }
    });
    cleanupObserver.observe(document.body, { childList: true, subtree: true });
}
