/**
 * Local ``.plexisum`` viewer/editor workspace.
 *
 * Renders a workbook opened from a local file (no server) via
 * ``local-file.js`` and provides a full spreadsheet editing surface: click to
 * select, double-click / Enter / F2 to edit, type-to-replace, keyboard
 * navigation (arrows, Tab, Enter), in-place cell editing persisted back to the
 * in-memory SQLite db, local formula evaluation via the shared client formula
 * runtime, and exporting the edited file (download) or uploading it to
 * PlexiStash.
 */

import { ClientFormulaRuntime } from './client-formulas.js';
import { attachFormulaErrorTooltips } from './client-formulas.js';
import {
    MAX_ROWS,
    MAX_COLUMNS,
    KEY_COLUMNS,
    columnLabel,
    cellKey,
    decodeCellKey,
    cellAddress,
    parseEntry,
    rawCellText,
    splitTsvRow,
    parseClipboardGrid,
    isLinkedWorkbookId,
} from './sheet-coords.js';
import { installRender } from './local-viewer/render.js';
import { installEditing } from './local-viewer/editing.js';
import { installFill } from './local-viewer/fill.js';
import { installPersistence } from './local-viewer/persistence.js';
import { installSearchReplace } from './local-viewer/search-replace.js';
import { installStatus } from './local-viewer/status.js';
import { installShortcuts } from './local-viewer/shortcuts.js';
import { createAnnouncer } from './local-viewer/a11y.js';

export function mountLocalPlexisum(container, {
    handle,
    filename,
    onUpload,
    onBack,
    onResyncFromServer,
    autoSyncOnce = false,
} = {}) {
    if (!container || !handle) return;

    const state = {
        workbook: handle.workbook,
        sheets: handle.workbook.sheets || [],
        activeSheetId: handle.workbook.sheets?.[0]?.id ?? null,
        cells: new Map(),
        // The range selection is ``anchor`` (start) .. ``selected`` (extent).
        anchor: { row: 0, column: 0 },
        selected: { row: 0, column: 0 },
        dirty: false,
        disposed: false,
        undoStack: [],
        redoStack: [],
        clipboard: '',
        // Snapshot of the copied cells (relative coords) so an internal paste
        // preserves value types, formulas, and styles instead of re-parsing TSV.
        clipboardCells: [],
    };

    const runtime = new ClientFormulaRuntime(state.cells);
    const cellEls = new Map(); // numeric key -> <td>
    let disposeErrorTooltips = null;

    // ── draft auto-save (survive reload) ──────────────────────────────────
    const linkedToServer = isLinkedWorkbookId(handle.workbook.id);
    const draftId = linkedToServer
        ? String(handle.workbook.id)
        : `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const draftBaseline = handle.baselineBytes ?? null;

    

    

    

    const root = document.createElement('section');
    root.className = 'plexisum-local-viewer plexisuite-domain-workspace';
    root.setAttribute('aria-label', `${handle.workbook.title || 'Local workbook'} — local file`);
    // Focusable so keyboard navigation (arrows/Tab/Enter) works after a click.
    root.tabIndex = -1;

    // ── toolbar ──────────────────────────────────────────────────────────
    const toolbar = document.createElement('div');
    toolbar.className = 'plexisum-local-toolbar';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn btn-secondary btn-sm';
    back.textContent = '← Back';
    back.addEventListener('click', () => onBack?.());
    const title = document.createElement('strong');
    title.className = 'plexisum-local-title';
    title.textContent = `${handle.workbook.title || 'Untitled workbook'} · local file`;
    const spacer = document.createElement('span');
    spacer.className = 'plexisum-local-spacer';

    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'btn btn-secondary btn-sm';
    downloadBtn.textContent = 'Download .plexisum';
    downloadBtn.addEventListener('click', () => void api.downloadFile());

    const findBtn = document.createElement('button');
    findBtn.type = 'button';
    findBtn.className = 'btn btn-secondary btn-sm';
    findBtn.textContent = 'Find & Replace';
    findBtn.setAttribute('aria-label', 'Find and replace across sheets');
    findBtn.addEventListener('click', () => api.openSearchReplace());
    toolbar.append(back, title, spacer, findBtn, downloadBtn);

    // A locally-opened file that still carries its server workbook id can be
    // merged back once the server is reachable again.
    if (linkedToServer) {
        const syncBtn = document.createElement('button');
        syncBtn.type = 'button';
        syncBtn.className = 'btn btn-primary btn-sm';
        syncBtn.textContent = 'Sync to server';
        syncBtn.setAttribute('aria-label', 'Merge local edits back to the server workbook');
        syncBtn.addEventListener('click', () => void api.syncToServer(syncBtn));
        toolbar.appendChild(syncBtn);
    }

    if (typeof onUpload === 'function') {
        const uploadBtn = document.createElement('button');
        uploadBtn.type = 'button';
        uploadBtn.className = linkedToServer ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm';
        uploadBtn.textContent = 'Upload to PlexiStash';
        uploadBtn.addEventListener('click', () => void onUpload());
        toolbar.appendChild(uploadBtn);
    }
    root.appendChild(toolbar);

    const banner = document.createElement('div');
    banner.className = 'plexisum-local-banner';
    banner.setAttribute('role', 'status');
    root.appendChild(banner);

    // Screen-reader announcements live outside the visible banner so a status
    // change and a tooltip never compete for the same live region.
    const announcer = createAnnouncer();
    root.appendChild(announcer);

    // ── formula bar ──────────────────────────────────────────────────────
    const formulaBar = document.createElement('div');
    formulaBar.className = 'plexisum-formula-bar';
    const address = document.createElement('span');
    address.className = 'plexisum-address';
    address.textContent = 'A1';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'plexisum-formula-input';
    input.setAttribute('aria-label', 'Formula bar');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('placeholder', 'Enter a value or =formula');
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            api.commitCellEdit(
                state.selected.row,
                state.selected.column,
                input.value,
                event.shiftKey ? { dr: -1, dc: 0 } : { dr: 1, dc: 0 },
            );
        } else if (event.key === 'Tab') {
            event.preventDefault();
            api.commitCellEdit(
                state.selected.row,
                state.selected.column,
                input.value,
                { dr: 0, dc: event.shiftKey ? -1 : 1 },
            );
        } else if (event.key === 'Escape') {
            event.preventDefault();
            api.selectCell(state.selected.row, state.selected.column);
            input.blur();
        }
    });
    // Commit unsaved formula-bar edits when focus leaves. This runs before a
    // subsequent cell click updates the selection, so it always commits the
    // cell that was being edited.
    input.addEventListener('blur', () => {
        const cell = state.cells.get(cellKey(state.selected.row, state.selected.column));
        if (input.value !== rawCellText(cell)) {
            api.commitCellEdit(state.selected.row, state.selected.column, input.value, null);
        }
    });
    formulaBar.append(address, input);
    root.appendChild(formulaBar);

    const sheetTabs = document.createElement('div');
    sheetTabs.className = 'plexisum-sheet-tabs';
    root.appendChild(sheetTabs);

    const gridWrap = document.createElement('div');
    gridWrap.className = 'plexisum-local-grid';
    root.appendChild(gridWrap);
    // Fill-handle scroll listener now lives in installRender(), coalesced.

    // Fill-drag handle anchored to the selection's bottom-right corner. It is
    // (re)created inside buildGrid because setting gridWrap.innerHTML destroys
    // any child element attached before the first render.
    

    container.innerHTML = '';
    container.appendChild(root);

    

    

    // ── reconnect + merge ──────────────────────────────────────────────────

    

    


    

    

    

    

    

    // ── editing ──────────────────────────────────────────────────────────

    

    

    

    

    

    

    

    

    

    

    // ── keyboard navigation (selection moves when not editing) ───────────
    root.addEventListener('keydown', (event) => {
        const target = event.target;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
            || target.tagName === 'SELECT' || target.isContentEditable)) {
            return;
        }
        if (live.activeEdit) return;
        const modifier = event.ctrlKey || event.metaKey;
        if (modifier && !event.altKey) {
            const combo = event.key.toLowerCase();
            if (combo === 'c') { event.preventDefault(); api.copySelection(); return; }
            if (combo === 'v') { event.preventDefault(); void api.pasteSelection(); return; }
            if (combo === 'z' && event.shiftKey) { event.preventDefault(); api.redo(); return; }
            if (combo === 'z') { event.preventDefault(); api.undo(); return; }
            if (combo === 'y') { event.preventDefault(); api.redo(); return; }
        }
        const { row, column } = state.selected;
        const key = event.key;
        const extend = event.shiftKey;
        if (key === 'ArrowUp') { event.preventDefault(); api.moveSelection(-1, 0, { extend }); } else if (key === 'ArrowDown') {
            event.preventDefault(); api.moveSelection(1, 0, { extend });
        } else if (key === 'ArrowLeft') { event.preventDefault(); api.moveSelection(0, -1, { extend }); } else if (key === 'ArrowRight') {
            event.preventDefault(); api.moveSelection(0, 1, { extend });
        } else if (key === 'Tab') { event.preventDefault(); api.moveSelection(0, event.shiftKey ? -1 : 1); } else if (key === 'Enter' || key === 'F2') {
            event.preventDefault(); api.startEditing(row, column);
        } else if (key === 'Delete' || key === 'Backspace') {
            event.preventDefault(); api.clearSelection();
        } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault(); api.startEditing(row, column, key);
        }
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(key)) {
            disposeErrorTooltips?.showSelected?.();
        }
    });

    // Cell selection via event delegation (one listener, not 26k): mousedown
    // starts the range, mousemove extends it while dragging, mouseup finishes
    // it, and the follow-up click is swallowed so it cannot collapse the range.
    gridWrap.addEventListener('mousedown', (event) => {
        if (event.button !== 0) return;
        if (live.activeEdit) api.finishEdit(true, null);
        const position = api.cellFromEvent(event);
        if (!position) return;
        api.selectCell(position.row, position.col, { extend: event.shiftKey });
        disposeErrorTooltips?.showSelected?.();
        live.dragState = { startX: event.clientX, startY: event.clientY, moved: false };
        root.focus();
    });
    document.addEventListener('mousemove', (event) => {
        if (!live.dragState) return;
        const moved = Math.abs(event.clientX - live.dragState.startX) + Math.abs(event.clientY - live.dragState.startY) > 3;
        if (!live.dragState.moved && !moved) return;
        live.dragState.moved = true;
        const position = api.cellFromEvent(event);
        if (position) api.selectCell(position.row, position.col, { extend: true });
    });
    document.addEventListener('mouseup', () => {
        if (!live.dragState) return;
        live.suppressClick = live.dragState.moved;
        live.dragState = null;
    });
    gridWrap.addEventListener('click', (event) => {
        if (live.suppressClick) {
            live.suppressClick = false;
            return;
        }
        const td = event.target.closest('td[data-cell]');
        if (!td) return;
        const { row, col } = decodeCellKey(Number(td.dataset.cell));
        api.selectCell(row, col);
        disposeErrorTooltips?.showSelected?.();
        root.focus();
    });
    gridWrap.addEventListener('dblclick', (event) => {
        const td = event.target.closest('td[data-cell]');
        if (!td) return;
        const { row, col } = decodeCellKey(Number(td.dataset.cell));
        api.startEditing(row, col);
    });

    

    

    

    

    

    

    // Mutable state shared by every phase module.
    const live = {
        activeEdit: null,
        selectedKeys: new Set(),
        fillTargetKeys: new Set(),
        dragState: null,
        suppressClick: false,
        fillDrag: null,
        fillHandle: null,
        saveTimer: null,
        syncing: false,
    };

    // Composition root: the phase modules receive this context instead of
    // closing over the mount scope, so each phase lives in its own file.
    const api = {};
    api.announce = (message, tone) => announcer.announce(message, tone);
    const ctx = {
        container,
        handle,
        filename,
        onUpload,
        onBack,
        onResyncFromServer,
        autoSyncOnce,
        state,
        runtime,
        cellEls,
        linkedToServer,
        draftId,
        draftBaseline,
        root,
        toolbar,
        banner,
        announcer,
        title,
        address,
        input,
        sheetTabs,
        gridWrap,
        live,
        api,
    };
    installRender(ctx);
    installStatus(ctx);
    installEditing(ctx);
    installFill(ctx);
    installPersistence(ctx);
    installSearchReplace(ctx);
    installShortcuts(ctx);
    api.loadSheet();

    // Formula error tooltips: hovering (or focusing) a cell that evaluates to
    // #REF!/#VALUE!/#DIV/0! explains the error and offers jump-to-cause links.
    disposeErrorTooltips = attachFormulaErrorTooltips(gridWrap, {
        cells: state.cells,
        keyFor: (row, column) => cellKey(row, column),
        getSelectedCell: () => cellEls.get(cellKey(state.selected.row, state.selected.column)),
        onJump: (cause) => {
            if (cause.row == null || cause.column == null) return;
            api.selectCell(cause.row, cause.column);
            root.focus();
        },
    });

    // When a linked draft is opened live after reconnecting (e.g. from the
    // launcher's merge prompt), merge the pending edits immediately instead of
    // waiting for the user to click Sync.
    if (autoSyncOnce && linkedToServer) void api.syncToServer();

    return {
        dispose() {
            state.disposed = true;
            live.activeEdit = null;
            // Flush any pending draft write immediately so the final keystroke
            // survives navigation (pagehide also covers the unload path). The
            // SQLite handle is closed only after the flush finishes — exportBytes
            // needs the db open to read the edited bytes.
            let flush = Promise.resolve();
            if (live.saveTimer) {
                window.clearTimeout(live.saveTimer);
                live.saveTimer = null;
                flush = api.autoSave();
            } else if (state.dirty) {
                flush = api.autoSave();
            }
            if (typeof window !== 'undefined') {
                window.removeEventListener('online', api.onReconnect);
                window.removeEventListener('pagehide', api.onPageHide);
            }
            disposeErrorTooltips();
            api.disposeShortcuts?.();
            announcer.clear();
            root.remove();
            flush
                .catch(() => {})
                .finally(() => handle.close());
        },
    };
}

export {
    MAX_ROWS,
    MAX_COLUMNS,
    KEY_COLUMNS,
    columnLabel,
    cellKey,
    decodeCellKey,
    cellAddress,
    parseEntry,
    rawCellText,
    splitTsvRow,
    parseClipboardGrid,
    isLinkedWorkbookId,
};
