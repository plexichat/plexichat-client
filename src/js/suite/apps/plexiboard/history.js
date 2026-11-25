/**
 * PlexiBoard history controls and realtime sync status.
 *
 * History is a bounded undo/redo stack of operations; the whiteboard adapter
 * applies the returned operations. Sync status turns the connection state plus
 * snapshot/operation progress into an explicit live / offline / reconnecting
 * indicator with a progress bar, so a stalled board never looks silently idle.
 */

import { el, icon } from './dom.js';
import { connectionLabel, normalizeConnection } from './presence.js';

const DEFAULT_LIMIT = 100;

/** @returns {{undo: Object[], redo: Object[], limit: number}} */
export function createHistoryState(limit = DEFAULT_LIMIT) {
    const bounded = Number(limit);
    return {
        undo: [],
        redo: [],
        limit: Number.isFinite(bounded) && bounded > 0 ? Math.min(1000, Math.floor(bounded)) : DEFAULT_LIMIT,
    };
}

/** Push an operation, clearing the redo stack and bounding the undo stack. */
export function pushHistory(state, operation) {
    if (!state || operation === undefined || operation === null) return;
    state.undo.push(operation);
    if (state.undo.length > state.limit) state.undo.shift();
    state.redo.length = 0;
}

/** Pop the most recent undo operation, or null when there is nothing to undo. */
export function undo(state) {
    if (!state || !state.undo.length) return null;
    const operation = state.undo.pop();
    state.redo.push(operation);
    return operation;
}

/** Re-apply the most recently undone operation, or null when redo is empty. */
export function redo(state) {
    if (!state || !state.redo.length) return null;
    const operation = state.redo.pop();
    state.undo.push(operation);
    return operation;
}

export function canUndo(state) {
    return Boolean(state?.undo?.length);
}

export function canRedo(state) {
    return Boolean(state?.redo?.length);
}

/**
 * Render undo / redo buttons with explicit disabled states and counts.
 * @param {Object} [options]
 * @param {{undo: Object[], redo: Object[]}} [options.history]
 * @param {Function} [options.onUndo]
 * @param {Function} [options.onRedo]
 * @param {boolean} [options.disabled]
 * @returns {HTMLElement}
 */
export function renderHistoryControls({ history, onUndo, onRedo, disabled = false } = {}) {
    const root = el('div', 'plexiboard-history');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Board history');

    const make = (kind, label, iconName, handler, enabled) => {
        const button = el('button', `plexiboard-${kind}`);
        button.type = 'button';
        button.append(icon(iconName), document.createTextNode(` ${label}`));
        button.setAttribute('aria-label', `${label} (${kind === 'undo' ? 'Ctrl+Z' : 'Ctrl+Shift+Z'})`);
        button.disabled = disabled || !enabled;
        if (!button.disabled && typeof handler === 'function') {
            button.addEventListener('click', () => handler());
        }
        return button;
    };

    root.appendChild(make('undo', 'Undo', 'arrow-counter-clockwise', onUndo, canUndo(history)));
    root.appendChild(make('redo', 'Redo', 'arrow-clockwise', onRedo, canRedo(history)));
    return root;
}

/** Bound a progress number to 0..100 without producing NaN. */
function clampPercent(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.max(0, Math.min(100, Math.round(number)));
}

/**
 * Derive the sync status view model from connection + progress inputs.
 * @param {string} [connection]
 * @param {{snapshot?: number, pending?: number}} [progress]
 * @returns {{state: string, label: string, detail: string, percent: number}}
 */
export function connectionProgress(connection = 'offline', progress = {}) {
    const state = normalizeConnection(connection);
    const percent = clampPercent(progress.snapshot);
    const pending = Math.max(0, Math.floor(Number(progress.pending) || 0));
    const label = state === 'live' ? 'Live' : connectionLabel(state);
    let detail;
    if (state === 'live') detail = 'All changes synced';
    else if (state === 'reconnecting') detail = `${pending} operation${pending === 1 ? '' : 's'} queued`;
    else detail = 'Working offline — changes queued locally';
    return { state, label, detail, percent: state === 'live' ? 100 : percent };
}

/**
 * Render the sync status with a progress bar. The bar carries ARIA value
 * semantics and a stable hook so it can be updated without a re-render.
 * @param {Object} [options]
 */
export function renderConnectionProgress({ connection = 'offline', snapshot = 100, pending = 0 } = {}) {
    const model = connectionProgress(connection, { snapshot, pending });
    const root = el('div', 'plexiboard-sync-status');
    root.dataset.connection = model.state;
    root.setAttribute('aria-live', 'polite');

    const headline = el('div', 'plexiboard-sync-headline');
    headline.append(icon(
        model.state === 'live' ? 'wifi-high' : model.state === 'reconnecting' ? 'arrows-clockwise' : 'wifi-slash',
    ));
    headline.appendChild(el('strong', '', model.label));
    root.appendChild(headline);
    root.appendChild(el('span', 'plexiboard-sync-detail', model.detail));

    const bar = el('div', 'plexiboard-sync-progress');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Snapshot sync progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(model.percent));
    bar.setAttribute('aria-valuetext', `${model.percent}%`);
    const fill = el('div', 'plexiboard-sync-fill');
    fill.style.width = `${model.percent}%`;
    bar.appendChild(fill);
    root.appendChild(bar);
    return root;
}

/** Update an existing sync status in place. */
export function updateConnectionProgress(root, connection, progress = {}) {
    if (!root) return;
    const model = connectionProgress(connection, progress);
    root.dataset.connection = model.state;
    const detail = root.querySelector('.plexiboard-sync-detail');
    if (detail) detail.textContent = model.detail;
    const headline = root.querySelector('.plexiboard-sync-headline strong');
    if (headline) headline.textContent = model.label;
    const bar = root.querySelector('.plexiboard-sync-progress');
    if (bar) {
        bar.setAttribute('aria-valuenow', String(model.percent));
        bar.setAttribute('aria-valuetext', `${model.percent}%`);
        const fill = bar.querySelector('.plexiboard-sync-fill');
        if (fill) fill.style.width = `${model.percent}%`;
    }
}
