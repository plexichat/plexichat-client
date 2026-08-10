/**
 * PlexiSum workspace — a bounded-viewport spreadsheet grid.
 *
 * The renderer never materializes the full workbook. It requests only the
 * visible range plus a small lookahead window, captures edits as idempotent
 * range operations, and keeps the server revision as the source of truth.
 * This module is the renderer adapter boundary described in the Sum spike:
 * a real, themeable grid and the Univer engine (default) share one operation
 * and permission contract, so either can be swapped without server changes.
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
    downloadSumWorkbookFile,
    exportSumCsv,
    exportSumXlsx,
    getSumViewport,
    getSumWorkbook,
    importSumCsv,
    importSumXlsx,
    listSumComments,
    listSumGrants,
    listSumRangePermissions,
    listSumSnapshots,
    renameSumSheet,
    resolveSumComment,
    restoreSumSnapshot,
    revokeSumGrant,
    grantSumWorkbook,
    setSumConditionalFormat,
    setSumFreeze,
    setSumPresence,
    setSumRangePermission,
    setSumValidation,
    sortSumRange,
    removeSumRangePermission,
    uploadSumWorkbookFile,
} from '../../../api/sum.js';
import { renderSpinner } from '../../../ui/loading.js';
import { SumRealtime } from '../../shared/sum-realtime.js';

const DEFAULT_ROWS = 50;
const DEFAULT_COLUMNS = 12;
const MAX_ROWS = 10_000;
const MAX_COLUMNS = 256;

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
        // Formula cells render their server-computed value when the server
        // provided one (viewport reads evaluate formulas on read); the raw
        // formula text is only a fallback so offline/slow paths stay useful.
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

function loadRendererPreference() {
    // Univer is the default renderer; a persisted 'grid' value opts back into
    // the classic grid (which is also the automatic fallback if Univer fails
    // to mount). Preferences persist across visits.
    try {
        return window.localStorage.getItem('plexisum.renderer') === 'grid' ? 'grid' : 'univer';
    } catch {
        return 'univer';
    }
}

function saveRendererPreference(renderer) {
    try {
        window.localStorage.setItem('plexisum.renderer', renderer);
    } catch {
        // localStorage unavailable (private mode); the choice is session-only.
    }
}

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

    const state = {
        workbookId: workbook.id,
        title: workbook.title || 'Untitled workbook',
        revision: Number(workbook.current_revision) || 0,
        sheets: Array.isArray(workbook.sheets) ? workbook.sheets : [],
        activeSheetId: Array.isArray(workbook.sheets) && workbook.sheets.length ? workbook.sheets[0].id : null,
        cells: new Map(), // key: `${row}:${column}` -> cell object
        rowCount: DEFAULT_ROWS,
        columnCount: DEFAULT_COLUMNS,
        serverRowCount: DEFAULT_ROWS,
        serverColumnCount: DEFAULT_COLUMNS,
        hasMore: false,
        selectedRow: 0,
        selectedColumn: 0,
        editing: false,
        editValue: '',
        clipboard: null,
        lastSortedColumn: null,
        lastSortedDirection: null,
        busy: false,
        viewportSeq: 0,
        snapshots: [],
        grants: [],
        ranges: [],
        freeze: { freeze_rows: 0, freeze_columns: 0 },
        validations: [],
        conditionalFormats: [],
        comments: [],
        filters: [],
        hiddenRows: new Set(),
        conditionalStyleCache: new Map(),
        presence: [],
        presenceTimer: null,
        syncTimer: null,
        liveHandler: null,
        disposed: false,
        error: null,
        // Permission metadata (server-authoritative; never client-claimed).
        // The workbook response nests the viewer's effective access under
        // ``my_permissions``; the viewport response exposes it at the top
        // level, and loadViewport() refreshes both from there.
        canEdit: workbook.my_permissions?.can_edit !== false,
        readOnlyRanges: Array.isArray(workbook.my_permissions?.read_only_ranges)
            ? workbook.my_permissions.read_only_ranges
            : [],
        // Renderer + edit pipeline.
        renderer: loadRendererPreference(),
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

    const rendererBtn = document.createElement('button');
    rendererBtn.type = 'button';
    rendererBtn.className = 'btn btn-secondary btn-sm';
    rendererBtn.setAttribute('aria-label', 'Switch spreadsheet renderer');
    rendererBtn.addEventListener('click', () => void toggleRenderer());
    toolbar.appendChild(rendererBtn);

    function updateRendererButton() {
        rendererBtn.innerHTML = '';
        rendererBtn.append(
            createIcon(state.renderer === 'univer' ? 'grid-four' : 'code'),
        );
        rendererBtn.appendChild(
            document.createTextNode(state.renderer === 'univer' ? ' Grid' : ' Univer'),
        );
        // The classic grid's formatting toolbar is meaningless over the
        // Univer canvas; hide it there and restore it when switching back.
        if (formatBar) formatBar.style.display = state.renderer === 'univer' ? 'none' : '';
    }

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

    root.appendChild(toolbar);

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
        if (state.editing && !state.busy) commitFormulaInput();
    });
    formulaBar.append(address, fx, input);
    root.appendChild(formulaBar);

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
            gridLoading.innerHTML = renderSpinner('md', 'sweep');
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

    function cellKey(row, column) {
        return `${row}:${column}`;
    }

    function renderGrid() {
        // When the Univer canvas owns gridHostEl, classic-grid re-renders
        // must not wipe it; the Univer adapter receives the same state via
        // setViewport() from loadViewport instead.
        if (state.renderer === 'univer' && state.univerHandle) return;
        const { rowCount, columnCount } = state;
        gridHostEl.innerHTML = '';
        const table = document.createElement('div');
        table.className = 'plexisum-grid';
        table.style.gridTemplateColumns = `48px repeat(${columnCount}, minmax(88px, 1fr))`;
        table.setAttribute('role', 'grid');
        table.setAttribute('aria-rowcount', String(rowCount + 1));
        table.setAttribute('aria-colcount', String(columnCount + 1));
        table.setAttribute('aria-label', 'Spreadsheet grid');

        const corner = document.createElement('div');
        corner.className = 'plexisum-cell plexisum-corner';
        corner.setAttribute('role', 'columnheader');
        table.appendChild(corner);

        for (let column = 0; column < columnCount; column += 1) {
            const header = document.createElement('div');
            header.className = 'plexisum-cell plexisum-col-header';
            header.setAttribute('role', 'columnheader');
            header.setAttribute('aria-label', `Column ${columnLabel(column)}`);
            header.textContent = columnLabel(column);
            if (column === state.lastSortedColumn) {
                header.classList.add('is-sorted');
                header.appendChild(createIcon(state.lastSortedDirection === 'desc' ? 'sort-descending' : 'sort-ascending', 'plexisum-sort-icon'));
            }
            header.addEventListener('contextmenu', (event) => {
                event.preventDefault();
                const items = [
                    { label: 'Sort A → Z', action: () => void sortRange(column, 'asc') },
                    { label: 'Sort Z → A', action: () => void sortRange(column, 'desc') },
                    { label: 'Filter column…', action: () => openFilterMenu(event, column) },
                    { label: 'Freeze up to here', action: () => void setFreezePane(0, column + 1) },
                    { label: 'Insert column left', action: () => void structuralOperation('insert_columns', column) },
                    { label: 'Delete column', action: () => void structuralOperation('delete_columns', column) },
                ];
                openContextMenu(event, items);
            });
            table.appendChild(header);
        }

        for (let row = 0; row < rowCount; row += 1) {
            const rowHeader = document.createElement('div');
            rowHeader.className = 'plexisum-cell plexisum-row-header';
            rowHeader.setAttribute('role', 'rowheader');
            rowHeader.setAttribute('aria-label', `Row ${row + 1}`);
            rowHeader.textContent = String(row + 1);
            rowHeader.addEventListener('contextmenu', (event) => {
                event.preventDefault();
                openContextMenu(event, [
                    { label: 'Freeze up to here', action: () => void setFreezePane(row + 1, 0) },
                    { label: 'Insert row above', action: () => void structuralOperation('insert_rows', row) },
                    { label: 'Delete row', action: () => void structuralOperation('delete_rows', row) },
                ]);
            });
            table.appendChild(rowHeader);

            for (let column = 0; column < columnCount; column += 1) {
                const cell = document.createElement('div');
                cell.className = 'plexisum-cell plexisum-data-cell';
                cell.setAttribute('role', 'gridcell');
                cell.dataset.row = String(row);
                cell.dataset.column = String(column);
                const isSelected = row === state.selectedRow && column === state.selectedColumn;
                if (isSelected) cell.classList.add('is-selected');
                const isHidden = state.hiddenRows.has(row);
                if (isHidden) cell.classList.add('is-filtered');
                if (isProtectedCell(row, column)) cell.classList.add('is-protected');
                const cellData = state.cells.get(cellKey(row, column));
                if (cellData) {
                    if (cellData.value_type === 'number') cell.classList.add('is-number');
                    if (cellData.value_type === 'formula') cell.classList.add('is-formula');
                    const style = { ...(cellData.style || {}) };
                    const conditional = state.conditionalStyleCache.get(cellKey(row, column));
                    if (conditional) Object.assign(style, conditional);
                    if (style.bold) cell.style.fontWeight = 'bold';
                    if (style.italic) cell.style.fontStyle = 'italic';
                    if (style.underline) cell.style.textDecoration = 'underline';
                    if (style.fontSize) cell.style.fontSize = `${style.fontSize}px`;
                    if (style.color) cell.style.color = style.color;
                    if (style.fill?.color) cell.style.backgroundColor = style.fill.color;
                    if (style.align === 'center') cell.style.textAlign = 'center';
                    else if (style.align === 'right') cell.style.textAlign = 'right';
                    else cell.style.textAlign = 'left';
                }
                cell.textContent = displayValue(cellData);
                const hasComment = state.comments.some(
                    (comment) => Number(comment.row) === row && Number(comment.column) === column,
                );
                if (hasComment) {
                    cell.classList.add('has-comment');
                    cell.setAttribute('title', 'Has comments');
                }
                cell.addEventListener('mousedown', (event) => {
                    event.preventDefault();
                    selectCell(row, column);
                });
                cell.addEventListener('contextmenu', (event) => {
                    event.preventDefault();
                    selectCell(row, column);
                    const items = [
                        { label: 'Copy', action: () => copyCell(row, column) },
                    ];
                    if (canEditCell(row, column)) {
                        items.push(
                            { label: 'Paste', action: () => pasteCell(row, column) },
                            { label: 'Comment…', action: () => openCommentsPanel() },
                            { label: 'Data validation…', action: () => openValidationPanel() },
                            { label: 'Insert row above', action: () => void structuralOperation('insert_rows', row) },
                            { label: 'Delete row', action: () => void structuralOperation('delete_rows', row) },
                            { label: 'Insert column left', action: () => void structuralOperation('insert_columns', column) },
                            { label: 'Delete column', action: () => void structuralOperation('delete_columns', column) },
                        );
                    }
                    openContextMenu(event, items);
                });
                cell.addEventListener('dblclick', () => {
                    if (canEditCell(row, column)) startEdit(row, column);
                });
                cell.addEventListener('keydown', (event) => handleCellKeydown(event, row, column));
                table.appendChild(cell);
            }
        }
        // Freeze panes: sticky row/column headers within the rendered grid.
        const freezeRows = Math.min(Number(state.freeze?.freeze_rows) || 0, rowCount);
        const freezeColumns = Math.min(Number(state.freeze?.freeze_columns) || 0, columnCount);
        if (freezeRows > 0 || freezeColumns > 0) {
            const grid = table;
            const headers = grid.querySelectorAll('.plexisum-col-header');
            const rowHeaders = grid.querySelectorAll('.plexisum-row-header');
            headers.forEach((header, index) => {
                if (index < freezeColumns) header.classList.add('is-frozen');
            });
            rowHeaders.forEach((header, index) => {
                if (index < freezeRows) header.classList.add('is-frozen');
            });
            grid.querySelectorAll('.plexisum-data-cell').forEach((cell) => {
                const r = Number(cell.dataset.row);
                const c = Number(cell.dataset.column);
                if (r < freezeRows) cell.classList.add('is-frozen-row');
                if (c < freezeColumns) cell.classList.add('is-frozen-col');
            });
        }
        gridHostEl.appendChild(table);

        if (state.hasMore) {
            const footer = document.createElement('div');
            footer.className = 'plexisum-load-more';
            const growRows = document.createElement('button');
            growRows.type = 'button';
            growRows.className = 'btn btn-secondary btn-sm';
            growRows.append(createIcon('arrow-down'));
            growRows.appendChild(document.createTextNode(` Load more rows (${state.serverRowCount} total)`));
            growRows.addEventListener('click', () => void growGrid(50, 0));
            footer.appendChild(growRows);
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
            // Scroll-driven viewport loading: invisible sentinels at the
            // grid edges trigger the next page fetch when scrolled into view.
            const rowSentinel = document.createElement('div');
            rowSentinel.className = 'plexisum-scroll-sentinel';
            rowSentinel.dataset.deltaRows = '50';
            gridHostEl.appendChild(rowSentinel);
            if (state.serverColumnCount > state.columnCount) {
                const colSentinel = document.createElement('div');
                colSentinel.className = 'plexisum-scroll-sentinel';
                colSentinel.dataset.deltaCols = '12';
                gridHostEl.appendChild(colSentinel);
            }
            attachScrollSentinel();
        }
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

    async function sortRange(column, direction) {
        const endRow = Math.max(state.serverRowCount, state.rowCount);
        if (endRow < 2) return;
        const payload = {
            column,
            start_row: 0,
            end_row: Math.min(endRow, 10000),
            direction,
            base_revision: state.revision,
        };
        setBusy(true, 'Sorting...');
        let result = await sortSumRange(state.workbookId, state.activeSheetId, payload);
        if (result?.error && result.error.code === 409) {
            const fresh = await getSumWorkbook(state.workbookId);
            if (!fresh?.error) {
                state.revision = Number(fresh.current_revision) || state.revision;
                payload.base_revision = state.revision;
                result = await sortSumRange(state.workbookId, state.activeSheetId, payload);
            }
        }
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not sort', 'error');
            showToast(`Could not sort: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.revision = Number(result.revision) || state.revision;
        state.lastSortedColumn = column;
        state.lastSortedDirection = direction;
        showToast(`Sorted ${columnLabel(column)} ${direction === 'desc' ? 'descending' : 'ascending'}`, 'success');
        await loadViewport();
    }

    async function structuralOperation(operationType, at) {
        if (!state.canEdit) {
            showToast('This workbook is view-only', 'warning');
            return;
        }
        const payload = {
            operation_id: newOperationId(),
            operation_type: operationType,
            base_revision: state.revision,
            cells: [{ row: 0, column: 0, count: 1 }],
        };
        if (operationType.endsWith('rows')) payload.cells[0].row = at;
        else payload.cells[0].column = at;
        const label = operationType.replace(/_/g, ' ');
        setBusy(true, 'Applying layout change...');
        let result = await applySumOperation(state.workbookId, state.activeSheetId, payload);
        if (result?.error && result.error.code === 409) {
            const fresh = await getSumWorkbook(state.workbookId);
            if (!fresh?.error) {
                state.revision = Number(fresh.current_revision) || state.revision;
                payload.base_revision = state.revision;
                result = await applySumOperation(state.workbookId, state.activeSheetId, payload);
            }
        }
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not apply layout change', 'error');
            showToast(`Could not ${label}: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.revision = Number(result.revision) || state.revision;
        showToast(`${label[0].toUpperCase()}${label.slice(1)} applied`, 'success');
        broadcastSumOp(payload.operation_id, payload.operation_type, payload.base_revision, payload.cells);
        await loadViewport();
    }

    async function growGrid(rowsDelta, columnsDelta) {
        const fitted = fitBounds(
            state.rowCount + rowsDelta,
            state.columnCount + columnsDelta,
        );
        if (fitted.rows === state.rowCount && fitted.columns === state.columnCount) {
            showToast('Grid is at its render limit; export or narrow the view', 'warning');
            return;
        }
        state.rowCount = fitted.rows;
        state.columnCount = fitted.columns;
        await loadViewport();
    }

    function copyCell(row, column) {
        const cellData = state.cells.get(cellKey(row, column));
        state.clipboard = displayValue(cellData);
        setStatus(`Copied ${cellAddress(row, column)}`, 'success');
    }

    function pasteCell(row, column) {
        if (state.clipboard == null) {
            showToast('Clipboard is empty', 'warning');
            return;
        }
        void commitCell(row, column, state.clipboard);
    }

    function selectCell(row, column, focus = true) {
        state.selectedRow = row;
        state.selectedColumn = column;
        state.editing = false;
        const addressEl = root.querySelector('.plexisum-address');
        if (addressEl) addressEl.textContent = cellAddress(row, column);
        const cellData = state.cells.get(cellKey(row, column));
        const inputEl = root.querySelector('.plexisum-formula-input');
        if (inputEl) inputEl.value = displayValue(cellData);
        root.querySelectorAll('.plexisum-data-cell.is-selected').forEach((cell) => cell.classList.remove('is-selected'));
        const selected = root.querySelector(
            `.plexisum-data-cell[data-row="${row}"][data-column="${column}"]`,
        );
        if (selected) {
            selected.classList.add('is-selected');
            if (focus) selected.focus();
        }
        syncFormatButtons();
    }

    function startEdit(row, column) {
        if (!canEditCell(row, column)) return;
        state.editing = true;
        state.selectedRow = row;
        state.selectedColumn = column;
        const cellData = state.cells.get(cellKey(row, column));
        state.editValue = displayValue(cellData);
        const addressEl = root.querySelector('.plexisum-address');
        if (addressEl) addressEl.textContent = cellAddress(row, column);
        const inputEl = root.querySelector('.plexisum-formula-input');
        if (inputEl) {
            inputEl.value = state.editValue;
            inputEl.focus();
            inputEl.select();
        }
    }

    function cancelEdit() {
        state.editing = false;
        const cellData = state.cells.get(cellKey(state.selectedRow, state.selectedColumn));
        const inputEl = root.querySelector('.plexisum-formula-input');
        if (inputEl) inputEl.value = displayValue(cellData);
        selectCell(state.selectedRow, state.selectedColumn);
    }

    function commitFormulaInput() {
        const inputEl = root.querySelector('.plexisum-formula-input');
        const raw = inputEl ? inputEl.value : '';
        state.editing = false;
        if (raw === displayValue(state.cells.get(cellKey(state.selectedRow, state.selectedColumn)))) {
            selectCell(state.selectedRow, state.selectedColumn);
            return;
        }
        void commitCell(state.selectedRow, state.selectedColumn, raw);
    }

    async function commitCell(row, column, raw) {
        if (!state.canEdit) {
            showToast('This workbook is view-only', 'warning');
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
        if (state.renderer === 'univer' && state.univerHandle) {
            // The classic re-render is a no-op over the Univer canvas; push
            // the painted cell straight into the engine instead.
            state.univerHandle.setViewport({ cells: [{ row, column, ...nextCell }] });
        }
        renderGrid();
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
        if (parsed.value_type === 'formula') {
            // The computed value is produced server-side; flush immediately
            // and reload the viewport so the grid shows it.
            await flushPendingOps();
            await loadViewport();
        }
    }

    async function setFreezePane(freezeRows, freezeColumns) {
        setBusy(true, 'Updating freeze panes...');
        const result = await setSumFreeze(state.workbookId, state.activeSheetId, {
            freeze_rows: freezeRows,
            freeze_columns: freezeColumns,
        });
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not update freeze panes', 'error');
            showToast(`Could not update freeze panes: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.freeze = result;
        setStatus(
            `Frozen ${freezeRows} row${freezeRows === 1 ? '' : 's'}${freezeColumns ? `, ${freezeColumns} column${freezeColumns === 1 ? '' : 's'}` : ''}`,
            'success',
        );
        renderGrid();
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
        // Optimistic echo for the format toggle, then debounced flush.
        state.cells.set(cellKey(row, column), nextCell);
        renderGrid();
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
        const ranges = state.readOnlyRanges || [];
        for (const range of ranges) {
            if (
                row >= Number(range.row_start) && row < Number(range.row_end)
                && column >= Number(range.column_start) && column < Number(range.column_end)
            ) {
                return true;
            }
        }
        return false;
    }

    function canEditCell(row, column) {
        return state.canEdit && !isProtectedCell(row, column);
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

    function enqueueCellOp(payload) {
        if (state.disposed) return;
        state.pendingOps.push(payload);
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
                        showToast(`Could not save cell: ${result.error.message || 'request failed'}`, 'error');
                        // The optimistic paint may now disagree with the server.
                        void loadViewport();
                        return false;
                    }
                    state.pendingOps.shift();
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
                renderGrid();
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
        // In Univer mode the canvas owns the grid surface, so paint the undo/
        // redo delta into the engine directly (the classic re-render is a
        // no-op there). The server still persists it via the pending flush.
        if (state.renderer === 'univer' && state.univerHandle) {
            state.univerHandle.setViewport({ cells });
            return;
        }
        renderGrid();
        selectCell(state.selectedRow, state.selectedColumn);
    }    async function undoLastEdit() {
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

    // ── renderer toggle (classic grid ↔ Univer) ────────────────────────────

    async function toggleRenderer() {
        if (state.univerMounting) return;
        if (state.renderer === 'univer') {
            state.renderer = 'grid';
            saveRendererPreference('grid');
            unmountUniver();
            updateRendererButton();
            renderGrid();
            setStatus('Classic grid renderer', 'success');
            return;
        }
        await mountUniver();
    }

    async function mountUniver() {
        if (state.disposed) return;
        state.univerMounting = true;
        setBusy(true, 'Starting Univer renderer...');
        // The Univer workbench renders its own DOM inside the host; drop the
        // classic grid's table so the two surfaces never overlap.
        gridHostEl.innerHTML = '';
        try {
            const { mountUniverRenderer } = await import('./univer-renderer.js');
            state.univerHandle = await mountUniverRenderer(gridHostEl, {
                viewport: stateToViewport(),
                workbookId: state.workbookId,
                sheetId: state.activeSheetId,
                readOnly: !state.canEdit,
                readOnlyRanges: state.readOnlyRanges,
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
                    state.pendingOps.push(payload);
                    scheduleFlush();
                },
                onReady: () => {
                    state.renderer = 'univer';
                    saveRendererPreference('univer');
                    updateRendererButton();
                    setStatus('Univer renderer active', 'success');
                },
            });
        } catch (error) {
            state.renderer = 'grid';
            saveRendererPreference('grid');
            updateRendererButton();
            setStatus('Univer renderer could not start; using the classic grid', 'warning');
            showToast(
                `Univer renderer unavailable: ${error?.message || 'failed to load'}`,
                'error',
            );
            // Log the full failure so engine/environment incompatibilities are
            // diagnosable from the console instead of only a toast.
            console.error('PlexiSum: Univer renderer mount failed', error);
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
        }
        gridHostEl.innerHTML = '';
    }

    function stateToViewport() {
        return {
            revision: state.revision,
            cells: Array.from(state.cells.entries()).map(([key, cell]) => {
                const [row, column] = key.split(':').map(Number);
                return { row, column, ...cell };
            }),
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
                        showToast(`Could not delete rule: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    state.conditionalFormats = state.conditionalFormats.filter((r) => r.id !== rule.id);
                    renderRules();
                    applyConditionalFormats();
                    renderGrid();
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
                showToast(`Could not add rule: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            state.conditionalFormats = state.conditionalFormats.filter((r) => r.id !== result.id);
            state.conditionalFormats.push(result);
            renderRules();
            applyConditionalFormats();
            renderGrid();
            setStatus('Conditional format rule added', 'success');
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
                        showToast(`Could not rename sheet: ${result.error.message || 'request failed'}`, 'error');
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
                        showToast('A workbook must keep at least one sheet', 'warning');
                        return;
                    }
                    const result = await deleteSumSheet(state.workbookId, sheet.id);
                    if (result?.error) {
                        showToast(`Could not delete sheet: ${result.error.message || 'request failed'}`, 'error');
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

    // ── scroll-driven viewport growth ───────────────────────────────────────

    function attachScrollSentinel() {
        if (typeof IntersectionObserver === 'undefined') return;
        if (!state.scrollObserver) {
            state.scrollObserver = new IntersectionObserver((entries) => {
                if (state.disposed || state.busy || !state.hasMore) return;
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    const delta = Number(entry.target.dataset.deltaRows || 0);
                    const cols = Number(entry.target.dataset.deltaCols || 0);
                    state.scrollObserver.unobserve(entry.target);
                    if (delta && state.serverRowCount > state.rowCount) void growGrid(50, 0);
                    else if (cols && state.serverColumnCount > state.columnCount) void growGrid(0, 12);
                }
            }, { root: gridHostEl, rootMargin: '120px' });
        }
        gridHostEl.querySelectorAll('.plexisum-scroll-sentinel').forEach((el) => {
            state.scrollObserver.unobserve(el);
        });
        const bottom = gridHostEl.querySelector('.plexisum-scroll-sentinel[data-delta-rows]');
        if (bottom) state.scrollObserver.observe(bottom);
        const right = gridHostEl.querySelector('.plexisum-scroll-sentinel[data-delta-cols]');
        if (right) state.scrollObserver.observe(right);
    }

    function applyConditionalFormats() {
        const rules = state.conditionalFormats || [];
        if (!rules.length) return;
        const sorted = [...rules].sort((a, b) => Number(a.row_start) - Number(b.row_start));
        const styleCache = new Map();
        state.cells.forEach((cellData, key) => {
            const [row, column] = key.split(':').map(Number);
            for (const rule of sorted) {
                if (
                    row < Number(rule.row_start) || row >= Number(rule.row_end)
                    || column < Number(rule.column_start) || column >= Number(rule.column_end)
                ) continue;
                const value = cellData.value_type === 'formula' ? cellData.computed : cellData.value;
                const matches = conditionalRuleMatches(rule, value);
                if (!matches) continue;
                const merged = { ...(cellData.style || {}), ...(rule.style || {}) };
                styleCache.set(key, merged);
                break;
            }
        });
        state.conditionalStyleCache = styleCache;
    }

    function conditionalRuleMatches(rule, value) {
        const ruleType = rule.rule_type;
        const criteria = rule.criteria || {};
        if (ruleType === 'blank') {
            return value == null || value === '';
        }
        if (ruleType === 'duplicate') {
            return false; // needs cross-cell context; computed on render pass below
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
            showToast(`Could not export XLSX: ${result.error.message || 'request failed'}`, 'error');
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
            showToast(`XLSX could not be decoded: ${error.message || 'unknown error'}`, 'error');
            return;
        }
        setStatus('XLSX exported', 'success');
        showToast('XLSX exported', 'success');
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
                    showToast(`Could not import XLSX: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                showToast(`Imported ${result.cells || 0} cells from XLSX`, 'success');
                await loadViewport();
            } catch (error) {
                setStatus(error.message || 'Could not import XLSX', 'error');
                showToast(`Could not import XLSX: ${error.message || 'request failed'}`, 'error');
            } finally {
                setBusy(false);
            }
        });
        fileInput.click();
    }

    function handleCellKeydown(event, row, column) {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
            event.preventDefault();
            if (event.shiftKey) void redoLastEdit();
            else void undoLastEdit();
            return;
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            if (canEditCell(row, column)) startEdit(row, column);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveSelection(row + 1, column);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveSelection(row - 1, column);
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            moveSelection(row, column + 1);
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            moveSelection(row, column - 1);
        } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
            event.preventDefault();
            copyCell(row, column);
        } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
            event.preventDefault();
            pasteCell(row, column);
        } else if (event.key === 'Backspace' || event.key === 'Delete') {
            event.preventDefault();
            if (canEditCell(row, column)) void commitCell(row, column, '');
        } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            if (!canEditCell(row, column)) return;
            event.preventDefault();
            startEdit(row, column);
            const inputEl = root.querySelector('.plexisum-formula-input');
            if (inputEl) {
                inputEl.value = event.key;
                inputEl.setSelectionRange(1, 1);
            }
        } else if (event.key === 'Tab') {
            event.preventDefault();
            moveSelection(row, column + 1);
        }
    }

    function moveSelection(row, column) {
        if (row < 0) row = 0;
        if (column < 0) column = 0;
        if (row >= state.rowCount) row = state.rowCount - 1;
        if (column >= state.columnCount) column = state.columnCount - 1;
        selectCell(row, column);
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
        });
        if (seq !== state.viewportSeq) return;
        setBusy(false);
        if (result?.error) {
            state.error = result.error.message || 'Viewport unavailable';
            setStatus(state.error, 'error');
            showToast(`Could not load viewport: ${state.error}`, 'error');
            return;
        }
        state.revision = Number(result.revision) || state.revision;
        state.hasMore = Boolean(result.has_more);
        state.serverRowCount = Math.max(1, Number(result.row_count) || 1);
        state.serverColumnCount = Math.max(1, Number(result.column_count) || 1);
        // Sheet feature metadata rides along with the viewport payload: freeze
        // panes, validation rules, conditional formats, and comment markers.
        state.freeze = result.freeze || { freeze_rows: 0, freeze_columns: 0 };
        state.validations = Array.isArray(result.validations) ? result.validations : [];
        state.conditionalFormats = Array.isArray(result.conditional_formats)
            ? result.conditional_formats
            : [];
        state.comments = Array.isArray(result.comments) ? result.comments : [];
        state.filters = Array.isArray(result.filters) ? result.filters : [];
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
        applyConditionalFormats();
        updateRevisionLabel();
        setStatus(`Loaded ${cells.length} cell${cells.length === 1 ? '' : 's'} at revision ${state.revision}`);
        if (state.renderer === 'univer' && state.univerHandle) {
            state.univerHandle.setViewport(result);
        }
        renderGrid();
        selectCell(state.selectedRow, state.selectedColumn);
        // Univer is the default renderer: auto-mount it after the first
        // viewport seeds data (so the engine has something to display), and
        // fall back to the classic grid if the mount throws.
        if (state.renderer === 'univer' && !state.univerHandle && !state.univerMounting) {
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
        if (state.renderer === 'univer' && state.univerHandle) {
            state.lastRemoteRevision = resultRevision;
            if (resultRevision > state.revision) {
                state.revision = resultRevision;
                updateRevisionLabel();
            }
            const action = state.univerHandle.applyRemoteOp(payload);
            if (action === 'reload') void loadViewport();
            return;
        }
        const targetSheet = op.sheet_id != null ? String(op.sheet_id) : null;
        const isStructural = String(op.operation_type || '').startsWith('insert_') ||
            String(op.operation_type || '').startsWith('delete_');
        if (targetSheet && targetSheet !== String(state.activeSheetId)) {
            void loadViewport();
            return;
        }
        if (isStructural) {
            void loadViewport();
            return;
        }
        for (const cell of op.cells) {
            const row = Number(cell.row);
            const column = Number(cell.column);
            if (Number.isNaN(row) || Number.isNaN(column)) continue;
            if (row < 0 || column < 0 || row >= state.rowCount || column >= state.columnCount) {
                continue;
            }
            state.cells.set(cellKey(row, column), {
                value_type: cell.value_type || 'blank',
                value: cell.value,
                formula: cell.formula || null,
                computed: cell.computed,
                style: cell.style || null,
                revision: resultRevision,
            });
        }
        state.lastRemoteRevision = resultRevision;
        if (resultRevision > state.revision) {
            state.revision = resultRevision;
            updateRevisionLabel();
        }
        renderGrid();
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
        if (eventData.kind === 'comment' && eventData.mentions) {
            const mentioned = String(eventData.mentions[0] || '');
            const selfId = window.AppState?.currentUser?.id;
            if (mentioned && selfId && mentioned === String(selfId)) {
                if (typeof window.showToast === 'function') {
                    window.showToast('You were mentioned in a workbook comment', 'warning');
                }
            }
        }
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
        state.syncTimer = window.setInterval(async () => {
            if (state.disposed) return;
            const fresh = await getSumWorkbook(state.workbookId);
            if (!fresh?.error) {
                const remoteRevision = Number(fresh.current_revision) || 0;
                if (remoteRevision > state.revision) {
                    await loadViewport();
                }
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

    function openCommentsPanel() {
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Cell comments');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Comments on ${cellAddress(state.selectedRow, state.selectedColumn)}</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body"></div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => panel.remove());
        const body = panel.querySelector('.plexisum-panel-body');
        root.appendChild(panel);
        void renderCommentsBody(body);
    }

    async function renderCommentsBody(body) {
        body.innerHTML = renderSpinner('md', 'sweep');
        const result = await listSumComments(
            state.workbookId,
            state.activeSheetId,
            { row: state.selectedRow, column: state.selectedColumn },
        );
        body.innerHTML = '';
        const comments = result?.error ? [] : (Array.isArray(result.items) ? result.items : []);
        if (comments.length) {
            const list = document.createElement('ul');
            list.className = 'plexisum-comment-list';
            comments.forEach((comment) => {
                const item = document.createElement('li');
                item.className = comment.resolved ? 'is-resolved' : '';
                const author = document.createElement('strong');
                author.textContent = `User ${comment.author_id}`;
                const bodyText = document.createElement('p');
                bodyText.textContent = comment.body;
                item.append(author, bodyText);
                const actions = document.createElement('div');
                actions.className = 'plexisum-comment-actions';
                const resolve = document.createElement('button');
                resolve.type = 'button';
                resolve.className = 'btn btn-secondary btn-sm';
                resolve.textContent = comment.resolved ? 'Reopen' : 'Resolve';
                resolve.addEventListener('click', async () => {
                    const resultResolve = await resolveSumComment(
                        state.workbookId,
                        comment.id,
                        !comment.resolved,
                    );
                    if (resultResolve?.error) {
                        showToast(`Could not ${comment.resolved ? 'reopen' : 'resolve'} comment`, 'error');
                        return;
                    }
                    await renderCommentsBody(body);
                    await loadViewport();
                });
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn btn-danger btn-sm';
                remove.textContent = 'Delete';
                remove.addEventListener('click', async () => {
                    const resultDelete = await deleteSumComment(state.workbookId, comment.id);
                    if (resultDelete?.error) {
                        showToast(`Could not delete comment: ${resultDelete.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    await renderCommentsBody(body);
                    await loadViewport();
                });
                actions.append(resolve, remove);
                item.appendChild(actions);
                list.appendChild(item);
            });
            body.appendChild(list);
        }
        const form = document.createElement('div');
        form.className = 'plexisum-comment-form';
        const textarea = document.createElement('textarea');
        textarea.placeholder = 'Add a comment (use @username to mention someone)';
        textarea.setAttribute('aria-label', 'Comment text');
        const submit = document.createElement('button');
        submit.type = 'button';
        submit.className = 'btn btn-primary btn-sm';
        submit.textContent = 'Comment';
        submit.addEventListener('click', async () => {
            const text = textarea.value.trim();
            if (!text) {
                showToast('Comment is empty', 'warning');
                return;
            }
            const resultAdd = await addSumComment(state.workbookId, state.activeSheetId, {
                row: state.selectedRow,
                column: state.selectedColumn,
                body: text,
            });
            if (resultAdd?.error) {
                showToast(`Could not add comment: ${resultAdd.error.message || 'request failed'}`, 'error');
                return;
            }
            showToast('Comment added', 'success');
            await renderCommentsBody(body);
            await loadViewport();
        });
        form.append(textarea, submit);
        body.appendChild(form);
    }

    function openValidationPanel() {
        const panel = document.createElement('div');
        panel.className = 'plexisum-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Data validation');
        panel.innerHTML = `
            <div class="plexisum-panel-head">
                <strong>Data validation</strong>
                <button type="button" class="icon-btn plexisum-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexisum-panel-body"></div>
        `;
        const close = panel.querySelector('.plexisum-panel-close');
        close.addEventListener('click', () => panel.remove());
        const body = panel.querySelector('.plexisum-panel-body');
        root.appendChild(panel);
        renderValidationBody(body);
    }

    function renderValidationBody(body) {
        body.innerHTML = '';
        const form = document.createElement('div');
        form.className = 'plexisum-validation-form';
        const ruleType = document.createElement('select');
        ruleType.setAttribute('aria-label', 'Validation rule type');
        ruleType.innerHTML = `
            <option value="whole">Whole number</option>
            <option value="decimal">Decimal</option>
            <option value="list">List</option>
            <option value="length">Text length</option>
        `;
        const min = document.createElement('input');
        min.type = 'number';
        min.placeholder = 'Min';
        min.setAttribute('aria-label', 'Minimum');
        const max = document.createElement('input');
        max.type = 'number';
        max.placeholder = 'Max';
        max.setAttribute('aria-label', 'Maximum');
        const listValues = document.createElement('input');
        listValues.type = 'text';
        listValues.placeholder = 'Comma-separated list values';
        listValues.setAttribute('aria-label', 'Allowed list values');
        const message = document.createElement('input');
        message.type = 'text';
        message.placeholder = 'Error message (optional)';
        message.setAttribute('aria-label', 'Validation message');
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'btn btn-primary btn-sm';
        add.textContent = 'Add rule';
        const rangeHint = document.createElement('p');
        rangeHint.className = 'plexisum-panel-hint';
        rangeHint.textContent = `Applies to ${cellAddress(state.selectedRow, state.selectedColumn)} on this sheet.`;
        add.addEventListener('click', async () => {
            const row = state.selectedRow;
            const column = state.selectedColumn;
            const criteria = {};
            if (ruleType.value === 'list') {
                criteria.allowed = listValues.value.split(',').map((v) => v.trim()).filter(Boolean);
                if (!criteria.allowed.length) {
                    showToast('Enter at least one list value', 'warning');
                    return;
                }
            } else {
                if (min.value !== '') criteria.min = Number(min.value);
                if (max.value !== '') criteria.max = Number(max.value);
            }
            const result = await setSumValidation(state.workbookId, state.activeSheetId, {
                rule_type: ruleType.value,
                row_start: row,
                row_end: row + 1,
                column_start: column,
                column_end: column + 1,
                criteria,
                allow_blank: true,
                message: message.value.trim() || null,
            });
            if (result?.error) {
                showToast(`Could not add validation: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            showToast('Validation rule added', 'success');
            await loadViewport();
            renderValidationBody(body);
        });
        form.append(ruleType, min, max, listValues, message, add, rangeHint);
        body.appendChild(form);
        if (state.validations.length) {
            const list = document.createElement('ul');
            list.className = 'plexisum-grant-list';
            state.validations.forEach((validation) => {
                const item = document.createElement('li');
                const label = document.createElement('span');
                label.textContent = `${validation.rule_type} on ${cellAddress(validation.row_start, validation.column_start)}${validation.message ? ` — ${validation.message}` : ''}`;
                item.appendChild(label);
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'btn btn-danger btn-sm';
                remove.textContent = 'Remove';
                remove.addEventListener('click', async () => {
                    const result = await deleteSumValidation(state.workbookId, state.activeSheetId, validation.id);
                    if (result?.error) {
                        showToast(`Could not remove validation: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    showToast('Validation rule removed', 'success');
                    await loadViewport();
                    renderValidationBody(body);
                });
                item.appendChild(remove);
                list.appendChild(item);
            });
            body.appendChild(list);
        }
    }

    function openFilterMenu(triggerEvent, column) {
        const existing = document.querySelector('.plexisum-context-menu');
        if (existing) existing.remove();
        const menu = document.createElement('div');
        menu.className = 'plexisum-context-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', `Filter column ${columnLabel(column)}`);
        const operators = [
            ['is_not_empty', 'Not empty'],
            ['is_empty', 'Empty'],
            ['gt', 'Greater than'],
            ['lt', 'Less than'],
            ['eq', 'Equals'],
            ['contains', 'Contains'],
        ];
        operators.forEach(([op, label]) => {
            const item = document.createElement('div');
            item.className = 'plexisum-filter-row';
            const operatorLabel = document.createElement('span');
            operatorLabel.textContent = label;
            const value = document.createElement('input');
            value.type = 'text';
            value.placeholder = 'Value…';
            value.setAttribute('aria-label', `${label} value`);
            const apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'btn btn-primary btn-sm';
            apply.textContent = 'Apply';
            apply.addEventListener('click', () => {
                const filters = state.filters.filter((f) => Number(f.column) !== column);
                filters.push({ column, operator: op, value: value.value.trim() || null });
                state.filters = filters;
                menu.remove();
                void loadViewport();
                setStatus(`Filtered column ${columnLabel(column)}`, 'success');
            });
            item.append(operatorLabel, value, apply);
            menu.appendChild(item);
        });
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'btn btn-secondary btn-sm plexisum-filter-clear';
        clear.textContent = 'Clear filters';
        clear.addEventListener('click', () => {
            state.filters = [];
            menu.remove();
            void loadViewport();
        });
        menu.appendChild(clear);
        document.body.appendChild(menu);
        menu.style.left = `${Math.max(4, Math.min(triggerEvent.clientX, window.innerWidth - 220))}px`;
        menu.style.top = `${Math.max(4, Math.min(triggerEvent.clientY, window.innerHeight - 320))}px`;
    }

    async function exportCsv() {
        setBusy(true, 'Exporting CSV...');
        const result = await exportSumCsv(state.workbookId, state.activeSheetId);
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not export CSV', 'error');
            showToast(`Could not export CSV: ${result.error.message || 'request failed'}`, 'error');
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
        showToast('CSV exported', 'success');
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
                    showToast(`Could not import CSV: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                showToast(`Imported ${result.cells || 0} cells`, 'success');
                await loadViewport();
            } catch (error) {
                setStatus(error.message || 'Could not import CSV', 'error');
                showToast(`Could not import CSV: ${error.message || 'request failed'}`, 'error');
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
            showToast(`Could not download workbook: ${result.error.message || 'request failed'}`, 'error');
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
            showToast(`Workbook file could not be decoded: ${error.message || 'unknown error'}`, 'error');
            return;
        }
        setStatus('Workbook downloaded', 'success');
        showToast('Workbook downloaded', 'success');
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
                    showToast(`Could not upload workbook: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                state.revision = Number(result.revision) || state.revision;
                showToast('Workbook uploaded', 'success');
                await loadViewport();
            } catch (error) {
                setStatus(error.message || 'Could not upload workbook', 'error');
                showToast(`Could not upload workbook: ${error.message || 'request failed'}`, 'error');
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
        body.innerHTML = renderSpinner('md', 'sweep');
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
                    showToast(`Could not restore: ${resultRestore.error.message || 'request failed'}`, 'error');
                    return;
                }
                state.revision = Number(resultRestore.current_revision) || state.revision;
                showToast(`Restored revision ${snap.revision || 0}`, 'success');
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
                showToast(`Could not delete workbook: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            showToast('Workbook deleted', 'success');
            if (typeof onBack === 'function') onBack();
        })();
    }

    async function takeSnapshot() {
        setBusy(true, 'Creating snapshot...');
        const result = await createSumSnapshot(state.workbookId);
        setBusy(false);
        if (result?.error) {
            setStatus(result.error.message || 'Could not create snapshot', 'error');
            showToast(`Could not create snapshot: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        showToast(`Snapshot created at revision ${result.revision || state.revision}`, 'success');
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
        userId.type = 'number';
        userId.min = '1';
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
            const subjectId = Number(userId.value);
            if (!subjectId || subjectId < 1) {
                showToast('Enter a valid user ID', 'warning');
                return;
            }
            const result = await grantSumWorkbook(state.workbookId, {
                subject_id: subjectId,
                permissions: [perms.value],
                expires_at: null,
            });
            if (result?.error) {
                showToast(`Could not share: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            showToast('Workbook shared', 'success');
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
                        showToast(`Could not revoke: ${result.error.message || 'request failed'}`, 'error');
                        return;
                    }
                    showToast('Share revoked', 'success');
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
                showToast('Enter a valid range like A1:C10', 'warning');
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
                showToast(`Could not protect range: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            showToast('Range permission saved', 'success');
            await loadRanges();
            renderRangeList(body);
        });
        form.append(range, perm, apply);
        body.appendChild(form);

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
                    showToast(`Could not remove: ${result.error.message || 'request failed'}`, 'error');
                    return;
                }
                showToast('Range permission removed', 'success');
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
                showToast(`Could not add sheet: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            state.sheets.push(result);
            state.activeSheetId = result.id;
            renderSheetTabs();
            await loadViewport();
        });
        sheetTabs.appendChild(add);
    }

    function showToast(message, type = 'info') {
        if (typeof window.showToast === 'function') {
            window.showToast(message, type);
        }
    }

    updateRevisionLabel();
    renderSheetTabs();
    updateRendererButton();
    updatePermissionUi();
    updateUndoRedoButtons();
    void loadViewport();
    startRealtimeSync();
    // Undo/redo is server-backed in both renderers (the same operation
    // pipeline persists the inverse). The capture phase pre-empts Univer's
    // own Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y shortcuts so its native undo stack
    // (fed only by its local history) can never diverge from the server.
    const keydownHandler = (event) => {
        if (state.disposed || state.editing) return;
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
