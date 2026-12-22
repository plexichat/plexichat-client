/**
 * Sheet tabs: the strip, drag/Alt+Arrow reorder, colour coding, hide, duplicate
 * and inline rename -- plus the persisted order/colour/hidden preferences.
 *
 * Lifted verbatim out of the workspace grid module, which had grown past the
 * 1000-line gate. The phase owns the render key, the polite reorder announcer
 * and the sheet preferences; everything it needs from the grid arrives through
 * ``ctx`` and everything it exposes is installed on ``api`` under the same
 * names the grid used before the move.
 */

import { createSumSheet, renameSumSheet } from '../../../../api/sum.js';
import { readStorage, writeStorage } from '../../../../storage.js';
import { nextSheetColorIndex, sheetColorKeyActivates, labelSheetColorDot } from './sheet-color-keyboard.js';
import { sheetTabTabIndex, applySheetTabTabindex } from './sheet-tab-roving-tabindex.js';

export function installSheetTabs({ state, api, sheetTabs }) {
    let sheetTabsKey = null;
    // Sheet-tab reordering (drop and Alt+Arrow) used to report only a generic
    // "Sheet order updated" status, so screen-reader users could not tell which
    // sheet moved or where it landed. Mirror the PlexiScript file-tab and
    // launcher announcers: one polite region reused across re-renders, with
    // identical consecutive messages suppressed so both move paths stay quiet
    // when they report the same result.
    const sheetReorderLive = typeof document !== 'undefined' ? document.createElement('div') : null;
    if (sheetReorderLive) {
        sheetReorderLive.className = 'suite-sr-only plexisum-sheet-tab-announcer';
        sheetReorderLive.setAttribute('role', 'status');
        sheetReorderLive.setAttribute('aria-live', 'polite');
        sheetReorderLive.setAttribute('aria-atomic', 'true');
    }
    let lastSheetReorderAnnouncement = '';
    function announceSheetReorder(message) {
        if (!sheetReorderLive || message === lastSheetReorderAnnouncement) return;
        lastSheetReorderAnnouncement = message;
        sheetReorderLive.textContent = message;
    }

// ── Sheet tabs: drag reorder, inline rename and colour coding ─────────────
const SHEET_COLORS = ['#6c5ce7', '#e17055', '#00b894', '#0984e3', '#fdcb6e', '#d63031', '#00cec9'];
let sheetDragIndex = -1;

function sheetPrefsKey() {
    return `plexisum.sheetPrefs.${state.workbookId}`;
}

function loadSheetPrefs() {
    let prefs = null;
    try {
        prefs = JSON.parse(readStorage(sheetPrefsKey(), 'null') || 'null');
    } catch {
        // Keep the null default when the stored preferences are corrupt.
    }
    state.sheetColors = new Map(
        prefs && prefs.colors && typeof prefs.colors === 'object'
            ? Object.entries(prefs.colors).map(([id, index]) => [id, Number(index)])
            : [],
    );
    if (prefs && Array.isArray(prefs.order)) {
        const byId = new Map(state.sheets.map((sheet) => [String(sheet.id), sheet]));
        const ordered = prefs.order.map((id) => byId.get(String(id))).filter(Boolean);
        const seen = new Set(ordered);
        for (const sheet of state.sheets) if (!seen.has(sheet)) ordered.push(sheet);
        state.sheets = ordered;
    }
    // Hidden sheets stay in the workbook but collapse to a muted tab so they
    // can be restored. Persist the flag the same way as order and colour.
    if (prefs && Array.isArray(prefs.hidden)) {
        const hidden = new Set(prefs.hidden.map(String));
        for (const sheet of state.sheets) {
            if (hidden.has(String(sheet.id))) sheet.hidden = true;
        }
    }
}

function saveSheetPrefs() {
    writeStorage(sheetPrefsKey(), JSON.stringify({
        order: state.sheets.map((sheet) => String(sheet.id)),
        colors: Object.fromEntries(state.sheetColors || new Map()),
        hidden: state.sheets.filter((sheet) => sheet.hidden).map((sheet) => String(sheet.id)),
    }));
}

function sheetColor(sheet) {
    const index = state.sheetColors?.get(String(sheet.id));
    return Number.isInteger(index) ? SHEET_COLORS[index % SHEET_COLORS.length] : null;
}

function cycleSheetColor(sheet) {
    const id = String(sheet.id);
    const current = state.sheetColors?.get(id);
    const next = nextSheetColorIndex(current, SHEET_COLORS.length);
    state.sheetColors.set(id, next);
    saveSheetPrefs();
    api.renderSheetTabs();
    api.setStatus(`Changed colour of sheet ${sheet.name || 'Sheet'}`, 'success');
    return SHEET_COLORS[next];
}

function reorderSheet(from, to) {
    if (!Number.isInteger(from) || !Number.isInteger(to)
        || from === to || from < 0 || to < 0
        || from >= state.sheets.length || to >= state.sheets.length) return false;
    const forward = to > from;
    const [moved] = state.sheets.splice(from, 1);
    state.sheets.splice(to, 0, moved);
    state.activeSheetId = moved.id;
    saveSheetPrefs();
    api.renderSheetTabs();
    // Derive the destination from the resulting order so the spoken text
    // matches what the user sees for both the drop and Alt+Arrow paths.
    const neighbour = state.sheets[forward ? to - 1 : to + 1];
    const neighbourName = neighbour ? (neighbour.name || neighbour.id) : ('position ' + (to + 1));
    announceSheetReorder('Moved ' + (moved.name || moved.id) + ' ' + (forward ? 'after' : 'before') + ' ' + neighbourName);
    api.setStatus('Sheet order updated', 'success');
    return true;
}

function cloneCellMap(source) {
    const clone = new Map();
    if (source) for (const [key, cell] of source) clone.set(key, { ...cell });
    return clone;
}

function duplicatedSheetName(base) {
    const root = String(base || 'Sheet').replace(/ \(copy(?: \d+)?\)$/, '');
    const names = new Set(state.sheets.map((sheet) => String(sheet.name)));
    let name = `${root} (copy)`;
    let n = 2;
    while (names.has(name)) { name = `${root} (copy ${n})`; n += 1; }
    return name;
}

/**
 * Clone a sheet's metadata and its in-memory cell snapshot into a new tab next
 * to the source. The grid has no server-side duplicate endpoint, so this is a
 * local operation persisted through the sheet preferences (order/colours).
 */
function duplicateSheet(sheet) {
    if (!sheet) return null;
    if (state.canEdit === false) {
        window.showToast('This workbook is view-only', 'warning');
        return null;
    }
    const sourceId = String(sheet.id);
    const sourceIsActive = sourceId === String(state.activeSheetId);
    state.sheetCells = state.sheetCells instanceof Map ? state.sheetCells : new Map();
    const sourceCells = sourceIsActive ? cloneCellMap(state.cells) : cloneCellMap(state.sheetCells.get(sourceId));
    if (sourceIsActive) state.sheetCells.set(sourceId, cloneCellMap(sourceCells));

    const usedIds = new Set(state.sheets.map((s) => String(s.id)));
    let id = `${sourceId}-copy`;
    let n = 2;
    while (usedIds.has(id)) { id = `${sourceId}-copy-${n}`; n += 1; }
    const name = duplicatedSheetName(sheet.name);
    const copy = { ...sheet, id, name, hidden: false };
    const index = state.sheets.findIndex((s) => String(s.id) === sourceId);
    state.sheets.splice(index < 0 ? state.sheets.length : index + 1, 0, copy);
    state.sheetCells.set(id, cloneCellMap(sourceCells));
    saveSheetPrefs();
    // Land on the copy, painting its snapshot until a viewport read lands.
    state.activeSheetId = id;
    state.cells.clear();
    for (const [key, cell] of sourceCells) state.cells.set(key, cell);
    api.renderSheetTabs();
    if (typeof api.loadViewport === 'function') void api.loadViewport();
    api.setStatus(`Duplicated sheet as ${name}`, 'success');
    return copy;
}

function setSheetHidden(sheet, hidden) {
    if (!sheet) return null;
    if (state.canEdit === false) {
        window.showToast('This workbook is view-only', 'warning');
        return null;
    }
    sheet.hidden = Boolean(hidden);
    if (sheet.hidden && String(state.activeSheetId) === String(sheet.id)) {
        const next = state.sheets.find((candidate) => !candidate.hidden);
        state.activeSheetId = next ? next.id : null;
        if (state.activeSheetId && typeof api.loadViewport === 'function') void api.loadViewport();
    }
    saveSheetPrefs();
    api.renderSheetTabs();
    api.setStatus(`${sheet.hidden ? 'Hid' : 'Showed'} sheet ${sheet.name || 'Sheet'}`, 'success');
    return sheet;
}

function hideSheet(sheet) { return setSheetHidden(sheet, true); }
function unhideSheet(sheet) { return setSheetHidden(sheet, false); }
function toggleSheetHidden(sheet) { return setSheetHidden(sheet, !(sheet && sheet.hidden)); }

function openSheetActionsMenu(event, sheet) {
    if (typeof api.openContextMenu !== 'function' || state.canEdit === false) return;
    const rect = event?.target?.getBoundingClientRect?.();
    const menuEvent = {
        clientX: Number.isFinite(event?.clientX) ? event.clientX : (rect?.left ?? 8),
        clientY: Number.isFinite(event?.clientY) ? event.clientY : (rect?.bottom ?? 8),
    };
    api.openContextMenu(menuEvent, [
        { label: 'Duplicate sheet', shortcut: 'Ctrl+Shift+D', action: () => void duplicateSheet(sheet) },
        {
            label: sheet.hidden ? 'Show sheet' : 'Hide sheet',
            shortcut: 'Ctrl+Shift+H',
            action: () => void toggleSheetHidden(sheet),
        },
    ]);
}

function beginSheetRename(event, sheet, label) {
    event.stopPropagation();
    event.preventDefault();
    const editor = document.createElement('input');
    editor.type = 'text';
    editor.className = 'plexisum-sheet-rename';
    editor.value = sheet.name || 'Sheet';
    editor.setAttribute('aria-label', 'Rename sheet');
    label.replaceWith(editor);
    if (typeof editor.focus === 'function') editor.focus();
    if (typeof editor.select === 'function') editor.select();
    let done = false;
    const finish = async (commit) => {
        if (done) return;
        done = true;
        const name = String(editor.value || '').trim();
        if (!commit || !name || name === sheet.name) {
            api.renderSheetTabs();
            return;
        }
        const previous = sheet.name;
        sheet.name = name;
        api.renderSheetTabs();
        try {
            const rename = typeof api.renameSheet === 'function' ? api.renameSheet : renameSumSheet;
            const result = await rename(state.workbookId, sheet.id, name);
            if (result?.error) throw new Error(result.error.message || 'request failed');
            api.setStatus(`Renamed sheet to ${name}`, 'success');
        } catch (error) {
            sheet.name = previous;
            api.renderSheetTabs();
            window.showToast(`Could not rename sheet: ${error?.message || 'request failed'}`, 'error');
        }
    };
    editor.addEventListener('keydown', (keyEvent) => {
        if (keyEvent.key === 'Enter') { keyEvent.preventDefault(); void finish(true); }
        else if (keyEvent.key === 'Escape') { keyEvent.preventDefault(); void finish(false); }
    });
    editor.addEventListener('blur', () => void finish(true));
}

function renderSheetTabs() {
    const key = `${state.activeSheetId}|${state.sheets
        .map((sheet) => `${sheet.id}:${sheet.name}:${sheet.hidden ? 'h' : 'v'}`)
        .join('|')}|${JSON.stringify(Array.from(state.sheetColors || new Map()))}|drag`;
    if (key === sheetTabsKey) return;
    sheetTabsKey = key;
    sheetTabs.innerHTML = '';
    if (sheetReorderLive && !sheetReorderLive.parentNode) sheetTabs.appendChild(sheetReorderLive);
    state.sheets.forEach((sheet, index) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'plexisum-sheet-tab';
        tab.draggable = true;
        tab.setAttribute('data-sheet-id', String(sheet.id));
        tab.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowLeft Alt+ArrowDown Alt+ArrowRight');
        tab.title = 'Drag or Alt+Arrow to reorder · double-click to rename · click the dot to change colour';
        if (sheet.hidden) {
            tab.classList.add('is-hidden');
            tab.title = 'Hidden sheet — click to show · Alt+Arrow reorder · Ctrl+D duplicate · Ctrl+Shift+H toggle hidden';
            tab.setAttribute('aria-label', `Show hidden sheet ${sheet.name || 'Sheet'}`);
        }
        const color = sheetColor(sheet);
        if (color) tab.style.setProperty('--plexisum-sheet-color', color);
        const isActive = String(sheet.id) === String(state.activeSheetId);
        // Roving tab stop: aria-selected alone left every native <button> tab
        // in the document tab order. Derive tabindex from the same active flag.
        tab.tabIndex = sheetTabTabIndex(isActive);
        if (isActive) {
            tab.classList.add('is-active');
            tab.setAttribute('aria-selected', 'true');
        } else {
            tab.setAttribute('aria-selected', 'false');
        }
        const dot = document.createElement('span');
        dot.className = 'plexisum-sheet-color';
        labelSheetColorDot(dot, {
            label: `Change colour of sheet ${sheet.name || 'Sheet'}`,
            index: state.sheetColors?.get(String(sheet.id)),
            count: SHEET_COLORS.length,
        });
        dot.addEventListener('click', (event) => { event.stopPropagation(); cycleSheetColor(sheet); });
        dot.addEventListener('keydown', (keyEvent) => {
            if (!sheetColorKeyActivates(keyEvent.key)) return;
            keyEvent.preventDefault();
            keyEvent.stopPropagation();
            cycleSheetColor(sheet);
            // renderSheetTabs replaces the dot; restore focus to the same
            // sheet's new dot so repeated presses keep working.
            const moved = Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab'))
                .find((candidate) => String(candidate.dataset.sheetId) === String(sheet.id));
            moved?.querySelector('.plexisum-sheet-color')?.focus?.();
        });
        const label = document.createElement('span');
        label.className = 'plexisum-sheet-label';
        label.textContent = sheet.name || 'Sheet';
        const actions = document.createElement('span');
        actions.className = 'plexisum-sheet-actions';
        actions.setAttribute('role', 'button');
        actions.setAttribute('tabindex', '0');
        actions.setAttribute('aria-label', `Sheet actions for ${sheet.name || 'Sheet'}`);
        actions.textContent = '⋯';
        actions.addEventListener('click', (event) => {
            event.stopPropagation();
            openSheetActionsMenu(event, sheet);
        });
        actions.addEventListener('keydown', (keyEvent) => {
            if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                openSheetActionsMenu(keyEvent, sheet);
            }
        });
        tab.append(dot, label, actions);
        if (!sheet.hidden) tab.setAttribute('aria-label', `Switch to sheet ${sheet.name || 'Sheet'}`);
        tab.addEventListener('click', () => {
            if (sheet.hidden) {
                sheet.hidden = false;
                saveSheetPrefs();
            }
            state.activeSheetId = sheet.id;
            api.renderSheetTabs();
            // Selection path: the rebuild paints aria-selected; re-derive the
            // tab stop so the sheet Tab reaches is the one just selected.
            applySheetTabTabindex(
                Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab')),
                index,
            );
            void api.loadViewport();
        });
        tab.addEventListener('keydown', (keyEvent) => {
            const lower = String(keyEvent.key || '').toLowerCase();
            if ((keyEvent.ctrlKey || keyEvent.metaKey) && lower === 'd') {
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                void duplicateSheet(sheet);
            } else if ((keyEvent.ctrlKey || keyEvent.metaKey) && keyEvent.shiftKey && lower === 'h') {
                // Ctrl+Shift+H, matching the sheet actions menu and the grid
                // surface. Bare Ctrl+H belongs to the workspace's global
                // search-and-replace registry, which dispatches in the capture
                // phase and stops propagation, so this handler could never have
                // run for it anyway.
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                void toggleSheetHidden(sheet);
            } else if (keyEvent.altKey && (
                keyEvent.key === 'ArrowUp' || keyEvent.key === 'ArrowLeft'
                || keyEvent.key === 'ArrowDown' || keyEvent.key === 'ArrowRight'
            )) {
                // Same reorder routine as the drop path, so keyboard and mouse
                // moves persist the order identically.
                const backwards = keyEvent.key === 'ArrowUp' || keyEvent.key === 'ArrowLeft';
                const to = index + (backwards ? -1 : 1);
                if (to < 0 || to >= state.sheets.length) return;
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                if (reorderSheet(index, to)) {
                    // renderSheetTabs replaces the focused tab; restore focus
                    // to the moved sheet so repeated presses keep working.
                    const moved = Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab'))
                        .find((candidate) => String(candidate.dataset.sheetId) === String(sheet.id));
                    moved?.focus?.();
                }
            } else if (keyEvent.key === 'Delete' || keyEvent.key === 'Backspace') {
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                void hideSheet(sheet);
            }
        });
        tab.addEventListener('dblclick', (event) => beginSheetRename(event, sheet, label));
        tab.addEventListener('dragstart', (event) => {
            sheetDragIndex = index;
            tab.classList.add('is-dragging');
            event.dataTransfer?.setData?.('text/plain', String(index));
        });
        tab.addEventListener('dragover', (event) => {
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            tab.classList.add('is-drop-target');
        });
        tab.addEventListener('dragleave', () => tab.classList.remove('is-drop-target'));
        tab.addEventListener('drop', (event) => {
            event.preventDefault();
            tab.classList.remove('is-drop-target');
            // The reorder re-renders the strip, so clear the source ghost on
            // every tab before the dragged node is detached.
            sheetTabs.querySelectorAll('.plexisum-sheet-tab.is-dragging')
                .forEach((node) => node.classList.remove('is-dragging'));
            reorderSheet(sheetDragIndex, index);
            sheetDragIndex = -1;
        });
        tab.addEventListener('dragend', () => {
            tab.classList.remove('is-drop-target', 'is-dragging');
            sheetDragIndex = -1;
        });
        tab.addEventListener('contextmenu', (event) => api.openSheetMenu(event, sheet));
        sheetTabs.appendChild(tab);
    });
    // Render path: re-derive the single tab stop from the active sheet after
    // the whole list is rebuilt (covers reorder / duplicate / hide / add too).
    applySheetTabTabindex(
        Array.from(sheetTabs.querySelectorAll('.plexisum-sheet-tab')),
        state.sheets.findIndex((candidate) => String(candidate.id) === String(state.activeSheetId)),
    );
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
        api.renderSheetTabs();
        await api.loadViewport();
    });
    sheetTabs.appendChild(add);
}

    // Apply the persisted order/colour/hidden preferences on install.
    loadSheetPrefs();

    Object.assign(api, { loadSheetPrefs, saveSheetPrefs, sheetColor, cycleSheetColor, reorderSheet, duplicateSheet, setSheetHidden, hideSheet, unhideSheet, toggleSheetHidden, openSheetActionsMenu, beginSheetRename, renderSheetTabs });
}
