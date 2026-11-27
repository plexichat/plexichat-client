/**
 * PlexiBoard operation history panel and snapshot progress.
 *
 * Unlike the bounded undo/redo stacks in `history.js`, the operation log keeps
 * a chronological list with a cursor so a user can see *what* happened and jump
 * back to any point. Entries beyond the cursor are undone operations retained
 * for redo. Snapshot progress turns the multi-step save pipeline into an
 * explicit, bounded stage indicator with percentage semantics.
 */

import { el, icon } from './dom.js';
import { isTypingTarget } from './tools.js';
import { syncHistoryCount } from './history-count-aria.js';

const DEFAULT_LOG_LIMIT = 100;

export const SNAPSHOT_STAGES = Object.freeze(['capture', 'diff', 'upload', 'persist', 'confirm']);
const STAGE_LABELS = {
    capture: 'Capturing board',
    diff: 'Computing changes',
    upload: 'Uploading snapshot',
    persist: 'Saving snapshot',
    confirm: 'Confirming sync',
};

/**
 * Clamp any (possibly poisoned or malformed) log limit to a safe, positive,
 * bounded integer. `recordOperation` applies this itself rather than trusting
 * `log.limit`, so a log restored from storage or received from a peer cannot
 * defeat the history bound with `undefined`, `Infinity` or a huge value.
 */
function effectiveLogLimit(limit) {
    const n = Number(limit);
    return Number.isFinite(n) && n > 0 ? Math.min(1000, Math.floor(n)) : DEFAULT_LOG_LIMIT;
}

/** @returns {{entries:Object[], cursor:number, limit:number}} */
export function createOperationLog(limit = DEFAULT_LOG_LIMIT) {
    return { entries: [], cursor: -1, limit: effectiveLogLimit(limit) };
}

/** Record an operation, truncating the redo tail and bounding the log. */
export function recordOperation(log, operation) {
    if (!log || !Array.isArray(log.entries) || !operation || typeof operation !== 'object') return null;
    const limit = effectiveLogLimit(log.limit);
    // Clamp a poisoned cursor to a real index before using it to size the array,
    // otherwise `entries.length = cursor + 1` could allocate a huge sparse array.
    const rawCursor = Number(log.cursor);
    const cursor = Number.isFinite(rawCursor) && rawCursor >= 0
        ? Math.min(Math.floor(rawCursor), log.entries.length - 1)
        : -1;
    log.entries.length = cursor + 1;
    const entry = {
        id: String(operation.id ?? `${Date.now()}-${log.entries.length}`).slice(0, 120),
        label: String(operation.label || 'Board change').slice(0, 120),
        kind: String(operation.kind || 'edit').slice(0, 40),
        at: operation.at ?? Date.now(),
        data: operation.data ?? null,
    };
    log.entries.push(entry);
    while (log.entries.length > limit) log.entries.shift();
    log.cursor = log.entries.length - 1;
    return entry;
}

/** Move the cursor one step back, returning the operation that was undone. */
export function undoOperation(log) {
    if (!log || log.cursor < 0) return null;
    const entry = log.entries[log.cursor];
    log.cursor -= 1;
    return entry;
}

/** Move the cursor one step forward, returning the re-applied operation. */
export function redoOperation(log) {
    if (!log || log.cursor >= log.entries.length - 1) return null;
    log.cursor += 1;
    return log.entries[log.cursor];
}

/** Jump directly to an entry index, returning the operation at that point. */
export function jumpToOperation(log, index) {
    if (!log) return null;
    const target = Number(index);
    if (!Number.isInteger(target) || target < -1 || target >= log.entries.length) return null;
    log.cursor = target;
    return target < 0 ? null : log.entries[target];
}

export function canUndoLog(log) {
    return Boolean(log && log.cursor >= 0);
}

export function canRedoLog(log) {
    return Boolean(log && log.cursor < log.entries.length - 1);
}

/** Human-readable label for one operation. */
export function describeOperation(entry) {
    if (!entry) return 'No operations';
    const verb = { add: 'Added', update: 'Edited', remove: 'Deleted', move: 'Moved', style: 'Styled' }[entry.kind] || 'Changed';
    return `${verb} ${entry.label}`.slice(0, 160);
}

/**
 * Render the operation history panel. Each row is a button so a user can jump
 * to that state; the current row is marked with `aria-current="step"`.
 */
export function renderHistoryPanel({ log = createOperationLog(), onSelect, disabled = false } = {}) {
    const root = el('div', 'plexiboard-history-panel');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Operation history');

    const head = el('div', 'plexiboard-history-head');
    head.append(icon('clock-counter-clockwise'), el('strong', '', 'History'));
    const count = el('span', 'plexiboard-history-count');
    // The retained "N/M" step counter is status information: paint its text,
    // accessible name and polite live semantics together so every render path
    // announces the same step the sighted user sees (WCAG 4.1.2 / 4.1.3).
    syncHistoryCount(count, log?.cursor ?? -1, log?.entries?.length ?? 0);
    head.appendChild(count);
    root.appendChild(head);

    const list = el('ol', 'plexiboard-history-list');
    (log?.entries || []).forEach((entry, index) => {
        const row = el('li', 'plexiboard-history-entry');
        const button = el('button', 'plexiboard-history-jump');
        button.type = 'button';
        button.dataset.index = String(index);
        button.disabled = Boolean(disabled);
        button.textContent = describeOperation(entry);
        if (index === log.cursor) {
            row.classList.add('is-current');
            button.setAttribute('aria-current', 'step');
        } else if (index > log.cursor) {
            row.classList.add('is-undone');
            button.setAttribute('aria-disabled', 'false');
        }
        if (!disabled && typeof onSelect === 'function') {
            button.addEventListener('click', () => onSelect(index));
        }
        row.appendChild(button);
        list.appendChild(row);
    });
    if (!list.children.length) list.appendChild(el('li', 'plexiboard-history-empty', 'No operations yet.'));
    root.appendChild(list);
    return root;
}

/** Update a rendered panel's current/undone markers without re-rendering it. */
export function updateHistoryPanel(root, log) {
    if (!root || !log) return;
    const count = root.querySelector('.plexiboard-history-count');
    syncHistoryCount(count, log.cursor, log.entries.length);
    root.querySelectorAll('.plexiboard-history-entry').forEach((row, index) => {
        const isCurrent = index === log.cursor;
        row.classList.toggle('is-current', isCurrent);
        row.classList.toggle('is-undone', index > log.cursor);
        const button = row.querySelector('button');
        if (button) {
            if (isCurrent) button.setAttribute('aria-current', 'step');
            else button.removeAttribute('aria-current');
        }
    });
}

/** Attach Ctrl/Cmd+Z undo and Ctrl+Shift+Z / Ctrl+Y redo shortcuts. */
export function attachHistoryShortcuts(target, { onUndo, onRedo, enabled } = {}) {
    const handler = (event) => {
        if (typeof enabled === 'function' && !enabled()) return false;
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
        if (isTypingTarget(event.target)) return false;
        const key = String(event.key || '').toLowerCase();
        const isRedo = (key === 'z' && event.shiftKey) || key === 'y';
        const isUndo = key === 'z' && !event.shiftKey;
        if (!isUndo && !isRedo) return false;
        event.preventDefault();
        if (isRedo && typeof onRedo === 'function') onRedo();
        if (isUndo && typeof onUndo === 'function') onUndo();
        return true;
    };
    target?.addEventListener?.('keydown', handler);
    return () => target?.removeEventListener?.('keydown', handler);
}

/** Create snapshot progress in the idle state. */
export function createSnapshotProgress() {
    return { stage: 0, total: SNAPSHOT_STAGES.length, status: 'idle', startedAt: null };
}

/** Advance one stage; the final stage transitions to `complete`. */
export function advanceSnapshotProgress(progress) {
    const next = { ...(progress || createSnapshotProgress()) };
    if (next.status === 'complete') return next;
    if (next.status === 'idle') next.startedAt = Date.now();
    next.stage = Math.min(next.total || SNAPSHOT_STAGES.length, (next.stage || 0) + 1);
    next.status = next.stage >= (next.total || SNAPSHOT_STAGES.length) ? 'complete' : 'syncing';
    return next;
}

/** Derive the display model for snapshot progress. */
export function snapshotProgressModel(progress = createSnapshotProgress()) {
    const total = Math.max(1, Number(progress.total) || SNAPSHOT_STAGES.length);
    const stage = Math.max(0, Math.min(total, Number(progress.stage) || 0));
    const percent = Math.round((stage / total) * 100);
    const label = progress.status === 'complete'
        ? 'Snapshot saved'
        : progress.status === 'idle' ? 'Waiting to save' : STAGE_LABELS[SNAPSHOT_STAGES[stage]] || 'Saving snapshot';
    return { stage, total, percent, status: progress.status || 'idle', label };
}

/** Render the snapshot progress bar with explicit ARIA value semantics. */
export function renderSnapshotProgress(progress = createSnapshotProgress()) {
    const model = snapshotProgressModel(progress);
    const root = el('div', 'plexiboard-snapshot-progress');
    root.dataset.status = model.status;
    const head = el('div', 'plexiboard-snapshot-head');
    head.append(icon('floppy-disk'), el('strong', '', model.label));
    head.appendChild(el('span', 'plexiboard-snapshot-percent', `${model.percent}%`));
    root.appendChild(head);

    const bar = el('div', 'plexiboard-snapshot-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Snapshot progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(model.percent));
    bar.setAttribute('aria-valuetext', `${model.percent}%`);
    const fill = el('div', 'plexiboard-snapshot-fill');
    fill.style.width = `${model.percent}%`;
    bar.appendChild(fill);
    root.appendChild(bar);

    const stages = el('ol', 'plexiboard-snapshot-stages');
    SNAPSHOT_STAGES.forEach((stage, index) => {
        const marker = el('li', 'plexiboard-snapshot-stage', stage);
        marker.dataset.stage = stage;
        marker.classList.toggle('is-done', index < model.stage);
        const isCurrent = index === model.stage && model.status !== 'complete';
        marker.classList.toggle('is-current', isCurrent);
        // The active stage is highlighted only by a CSS class; expose it as a
        // state so assistive tech can tell which save stage is in progress.
        if (isCurrent) marker.setAttribute('aria-current', 'step');
        stages.appendChild(marker);
    });
    root.appendChild(stages);
    return root;
}

/** Update a rendered snapshot progress in place. */
export function updateSnapshotProgress(root, progress) {
    if (!root) return;
    const model = snapshotProgressModel(progress);
    root.dataset.status = model.status;
    const label = root.querySelector('.plexiboard-snapshot-head strong');
    if (label) label.textContent = model.label;
    const percent = root.querySelector('.plexiboard-snapshot-percent');
    if (percent) percent.textContent = `${model.percent}%`;
    const bar = root.querySelector('.plexiboard-snapshot-bar');
    if (bar) {
        bar.setAttribute('aria-valuenow', String(model.percent));
        bar.setAttribute('aria-valuetext', `${model.percent}%`);
        const fill = bar.querySelector('.plexiboard-snapshot-fill');
        if (fill) fill.style.width = `${model.percent}%`;
    }
    root.querySelectorAll('.plexiboard-snapshot-stage').forEach((marker, index) => {
        marker.classList.toggle('is-done', index < model.stage);
        const isCurrent = index === model.stage && model.status !== 'complete';
        marker.classList.toggle('is-current', isCurrent);
        if (isCurrent) marker.setAttribute('aria-current', 'step');
        else marker.removeAttribute('aria-current');
    });
}
