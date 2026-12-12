/**
 * Preserve keyboard focus across message-search result rebuilds.
 *
 * Every rebuild replaces the result row nodes (the loading spinner wipes the
 * container outright, and the empty branch clears it), so a row holding focus
 * is detached and keyboard focus lands on <body>. These helpers capture the
 * focused row's stable message id and index before the wipe, park focus on the
 * field that owns the listbox while the rows are gone, and restore it to the
 * same message id -- or the row clamped into the removed row's place -- once
 * fresh rows land. Focus outside the list is never captured or stolen.
 */

import { setRovingTabindex } from '../../suite/shared/roving-tabindex.js';

/**
 * Capture the focused result row, if focus is inside the list.
 *
 * @param {HTMLElement} container the results container
 * @returns {{messageId: string|null, index: number}|null}
 */
export function captureResultFocus(container) {
    const active = document.activeElement;
    if (!active || !active.classList?.contains('search-result') || !container.contains(active)) {
        return null;
    }
    return {
        messageId: active.dataset?.messageId || null,
        index: [...container.querySelectorAll('.search-result')].indexOf(active),
    };
}

/**
 * Move focus to the field that owns the listbox while its rows are gone.
 *
 * @param {HTMLElement|null} field
 */
export function parkFocusOnField(field) {
    field?.focus?.();
}

/**
 * Restore a captured focus to the rebuilt rows.
 *
 * @param {HTMLElement} container the results container
 * @param {{messageId: string|null, index: number}|null} captured
 * @param {(index: number, rows: HTMLElement[]) => void} [focusAt] optional
 *   focus owner (e.g. the roving controller); defaults to the shared roving
 *   tabindex helper so the row also takes the tab stop.
 * @returns {number} the restored index, or -1 when nothing was restored
 */
export function restoreResultFocus(container, captured, focusAt) {
    if (!captured) return -1;
    const rows = [...container.querySelectorAll('.search-result')];
    if (!rows.length) return -1;
    const byId = captured.messageId
        ? rows.findIndex((el) => (el.dataset?.messageId || null) === captured.messageId)
        : -1;
    const index = byId >= 0 ? byId : Math.min(Math.max(captured.index, 0), rows.length - 1);
    if (index < 0) return -1;
    if (focusAt) focusAt(index, rows);
    else {
        setRovingTabindex(rows, index);
        rows[index]?.focus?.();
    }
    return index;
}
