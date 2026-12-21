
import { getSumWorkbook, setSumPresence } from '../../../../api/sum.js';
import { SumRealtime } from '../../../shared/sum-realtime.js';
import { collaboratorName, createCursorLayer, renderPresenceChip } from '../local-viewer/collaborators.js';
import { computeSelectionStats, createStatsStrip } from '../local-viewer/selection-stats.js';
import { installShortcuts } from '../local-viewer/shortcuts.js';

// ── Offline operation queue ──────────────────────────────────────────────────
//
// A spreadsheet edit is a two-step operation: the REST apply persists it, then
// a WebSocket SUM_OP frame tells collaborators about it. When the socket drops
// (or the browser goes offline) the second step used to be lost silently, so
// collaborators never saw the edit until a full reload. The queue below keeps
// those broadcasts visible and retryable; reconnection replays them in order
// with exponential backoff, and the UI shows every attempt.

const DEFAULT_MAX_QUEUED = 500;

function defaultOperationId() {
    return `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Retry delay grows 1s → 2s → 4s … capped at 30s. */
export function backoffDelay(attempts) {
    return Math.min(30000, 1000 * 2 ** Math.min(Math.max(0, attempts), 5));
}

/**
 * A bounded FIFO of pending operations with per-item retry state. Pure of the
 * DOM and transport so it can be unit-tested; ``retry`` receives an injected
 * handler that actually transmits an entry.
 */
export class OperationQueue {
    constructor({ maxSize = DEFAULT_MAX_QUEUED, now = () => Date.now(), id = defaultOperationId } = {}) {
        this._items = [];
        this.maxSize = Math.max(1, Number(maxSize) || DEFAULT_MAX_QUEUED);
        this._now = typeof now === 'function' ? now : () => Date.now();
        this._id = typeof id === 'function' ? id : defaultOperationId;
    }

    /** Add an operation; the oldest is evicted when the bound is reached. */
    enqueue(operation = {}) {
        const entry = {
            id: operation.id || operation.operationId || this._id(),
            type: operation.type || operation.operationType || 'sum_op',
            payload: operation.payload ?? operation ?? null,
            status: 'queued',
            attempts: 0,
            createdAt: operation.createdAt ?? this._now(),
            updatedAt: this._now(),
            nextAttemptAt: 0,
            lastError: null,
        };
        if (this._items.length >= this.maxSize) this._items.shift();
        this._items.push(entry);
        return { ...entry };
    }

    list() {
        return this._items.map((entry) => ({ ...entry }));
    }

    get(id) {
        const entry = this._items.find((item) => item.id === id);
        return entry ? { ...entry } : null;
    }

    pending() {
        return this._items.filter((entry) => entry.status === 'queued' || entry.status === 'failed');
    }

    markRetrying(id) {
        const entry = this._items.find((item) => item.id === id);
        if (!entry) return null;
        entry.status = 'retrying';
        entry.updatedAt = this._now();
        return { ...entry };
    }

    markFailed(id, error = null) {
        const entry = this._items.find((item) => item.id === id);
        if (!entry) return null;
        entry.attempts += 1;
        entry.status = 'failed';
        entry.lastError = error ? String(error.message || error) : 'Retry failed';
        entry.nextAttemptAt = this._now() + backoffDelay(entry.attempts);
        entry.updatedAt = this._now();
        return { ...entry };
    }

    markDone(id) {
        const entry = this._items.find((item) => item.id === id);
        if (!entry) return null;
        entry.status = 'done';
        entry.lastError = null;
        entry.updatedAt = this._now();
        return { ...entry };
    }

    remove(id) {
        const index = this._items.findIndex((item) => item.id === id);
        if (index < 0) return false;
        this._items.splice(index, 1);
        return true;
    }

    /** Drop completed entries (called after a successful reconnect). */
    pruneDone() {
        const before = this._items.length;
        this._items = this._items.filter((entry) => entry.status !== 'done');
        return before - this._items.length;
    }

    clear() {
        this._items.length = 0;
    }

    get size() {
        return this._items.length;
    }

    get pendingCount() {
        return this.pending().length;
    }

    toJSON() {
        return JSON.stringify(this._items);
    }

    static fromJSON(text, options = {}) {
        const queue = new OperationQueue(options);
        try {
            const items = JSON.parse(text);
            if (Array.isArray(items)) queue._items = items.slice(-queue.maxSize).filter((item) => item && item.id);
        } catch {
            // A corrupt WAL snapshot simply starts with an empty queue.
        }
        return queue;
    }

    /**
     * Retry every pending operation whose backoff window has elapsed.
     * @param {(entry: Object) => Promise<*>|*} handler
     * @returns {Promise<{succeeded: Array, failed: Array}>}
     */
    async retry(handler, { now = this._now } = {}) {
        const succeeded = [];
        const failed = [];
        if (typeof handler !== 'function') return { succeeded, failed };
        for (const entry of this.pending()) {
            if (Number(entry.nextAttemptAt) > Number(now())) continue;
            this.markRetrying(entry.id);
            try {
                await handler({ ...entry });
                this.markDone(entry.id);
                succeeded.push(entry.id);
            } catch (error) {
                this.markFailed(entry.id, error);
                failed.push(entry.id);
            }
        }
        return { succeeded, failed };
    }
}

/** Best-effort connectivity probe safe in tests and SSR-like environments. */
export function isOffline(win = typeof window !== 'undefined' ? window : null) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    const manager = win && win.WebSocketManager;
    if (manager && typeof manager.isConnected === 'function' && manager.isConnected() === false) return true;
    return false;
}

/**
 * Render the visible offline panel. It exposes ``setConnection``/``refresh``
 * so the workspace can drive it from connectivity events and queue changes.
 */
export function renderOfflineQueue({ queue, onRetryAll, onRetryOne, onReconnect, onDismiss } = {}) {
    let connection = 'offline';
    let dismissed = false;

    const panel = document.createElement('div');
    panel.className = 'plexisum-offline-panel';
    panel.setAttribute('role', 'status');
    panel.setAttribute('aria-live', 'polite');

    const header = document.createElement('div');
    header.className = 'poff-header';
    const status = document.createElement('span');
    status.className = 'poff-status';
    const count = document.createElement('span');
    count.className = 'poff-count';
    const reconnect = document.createElement('button');
    reconnect.type = 'button';
    reconnect.className = 'btn btn-primary btn-sm poff-reconnect';
    reconnect.textContent = 'Reconnect now';
    reconnect.addEventListener('click', () => onReconnect?.());
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'icon-btn poff-dismiss';
    dismiss.textContent = '×';
    dismiss.setAttribute('aria-label', 'Dismiss offline notice');
    dismiss.addEventListener('click', () => {
        dismissed = true;
        panel.remove();
        onDismiss?.();
    });
    header.append(status, count, reconnect, dismiss);
    panel.appendChild(header);

    const list = document.createElement('ul');
    list.className = 'poff-list';
    list.setAttribute('tabindex', '0');
    list.setAttribute('role', 'region');
    list.setAttribute('aria-label', 'Offline operation queue');
    panel.appendChild(list);

    const footer = document.createElement('div');
    footer.className = 'poff-footer';
    const retryAll = document.createElement('button');
    retryAll.type = 'button';
    retryAll.className = 'btn btn-secondary btn-sm poff-retry-all';
    retryAll.textContent = 'Retry all';
    retryAll.addEventListener('click', () => onRetryAll?.());
    footer.appendChild(retryAll);
    panel.appendChild(footer);

    function refresh() {
        const entries = queue ? queue.list() : [];
        const pending = entries.filter((entry) => ['queued', 'retrying', 'failed'].includes(entry.status));
        status.className = `poff-status is-${connection}`;
        const labels = {
            offline: 'Offline',
            reconnecting: 'Reconnecting…',
            online: 'Connected',
        };
        // The panel is a persistent aria-live="polite" region and refresh()
        // runs on every 15s poll tick and on each connection transition. A bare
        // textContent assignment here re-announces the same "Connected"/"N
        // operations queued" copy to screen readers on every heartbeat, so
        // write only when the visible text actually changes.
        const statusText = labels[connection] || connection;
        if (status.textContent !== statusText) status.textContent = statusText;
        const countText = `${pending.length} operation${pending.length === 1 ? '' : 's'} queued`;
        if (count.textContent !== countText) count.textContent = countText;
        retryAll.disabled = pending.length === 0 || connection === 'reconnecting';
        // The offline panel is refreshed on every 15s poll tick and on every
        // connection transition, even when the pending set is unchanged. The
        // rows are a pure function of the fields below, so skip tearing them
        // down when nothing visible changed. JSON-encode every field (never
        // a delimiter join, so a crafted error message cannot collide with
        // a different queue) and keep the key on the list so a rebuilt panel
        // cannot reuse it. An external clear (childElementCount === 0) forces
        // a rebuild; status/count/retry-enable are updated in place above.
        const renderKey = JSON.stringify(pending.map((entry) => [
            String(entry?.id ?? ''),
            String(entry?.status ?? ''),
            String(entry?.type ?? ''),
            String(entry?.lastError ?? ''),
            Number(entry?.attempts) || 0,
        ]));
        if (renderKey === list._offlineQueueRenderKey && list.childElementCount > 0) return;
        list._offlineQueueRenderKey = renderKey;
        // A rebuild replaces every row, including a Retry button that may hold
        // keyboard focus: activating Retry flips its row to is-retrying, which
        // changes renderKey, and the 15s poll tick can rebuild while focus sits
        // on any row control. Removing the focused node dropped focus to
        // <body>; remember which operation owned it and restore it below.
        const active = typeof document !== 'undefined' ? document.activeElement : null;
        const activeItem = active && typeof list.contains === 'function' && list.contains(active)
            ? (active.closest?.('.poff-item') || null)
            : null;
        const focusedOpId = activeItem?.dataset?.id ?? null;
        list.innerHTML = '';
        for (const entry of pending) {
            const item = document.createElement('li');
            item.className = `poff-item is-${entry.status}`;
            item.dataset.id = entry.id;
            const type = document.createElement('span');
            type.className = 'poff-type';
            type.textContent = entry.type;
            const detail = document.createElement('span');
            detail.className = 'poff-detail';
            detail.textContent = entry.lastError || (entry.attempts ? `attempt ${entry.attempts} failed` : 'waiting to sync');
            const retryOne = document.createElement('button');
            retryOne.type = 'button';
            retryOne.className = 'btn btn-secondary btn-sm poff-retry-one';
            retryOne.textContent = 'Retry';
            retryOne.setAttribute('aria-label', `Retry operation ${entry.id}`);
            retryOne.addEventListener('click', () => onRetryOne?.(entry.id));
            item.append(type, detail, retryOne);
            list.appendChild(item);
        }
        if (focusedOpId !== null) {
            const row = Array.from(list.children).find(
                (child) => String(child?.dataset?.id ?? '') === String(focusedOpId),
            );
            const control = row?.querySelector?.('.poff-retry-one') || null;
            // The operation left the queue (completed or dropped): keep the
            // keyboard user inside the named queue region instead of <body>.
            (control || list).focus?.();
        }
    }

    panel.setConnection = (next) => {
        connection = next;
        refresh();
    };
    panel.refresh = refresh;
    Object.defineProperty(panel, 'dismissed', { get: () => dismissed });
    refresh();
    return panel;
}

export function installRealtime(ctx) {
        const { state, root, toolbar, api, gridHost, statusBar, statusEl } = ctx;

    // A dedicated statistics strip sits next to the transient status message:
    // setStatus() clears its own element, so the two must not share a node.
    const statsStrip = createStatsStrip();
    const anchor = statusBar || statusEl;
    if (anchor && typeof anchor.after === 'function') anchor.after(statsStrip);
    else if (root && typeof root.appendChild === 'function') root.appendChild(statsStrip);

    function updateSelectionStats() {
        if (state.disposed) return;
        const range = state.selectedRange || {
            startRow: state.selectedRow || 0,
            startColumn: state.selectedColumn || 0,
            endRow: state.selectedRow || 0,
            endColumn: state.selectedColumn || 0,
        };
        const bounds = {
            rowStart: Math.min(range.startRow, range.endRow),
            rowEnd: Math.max(range.startRow, range.endRow),
            columnStart: Math.min(range.startColumn, range.endColumn),
            columnEnd: Math.max(range.startColumn, range.endColumn),
        };
        const stats = computeSelectionStats(state.cells, bounds, {
            key: (row, column) => api.cellKey(row, column),
        });
        const first = `${String.fromCharCode(65 + (bounds.columnStart % 26))}${bounds.rowStart + 1}`;
        const last = `${String.fromCharCode(65 + (bounds.columnEnd % 26))}${bounds.rowEnd + 1}`;
        statsStrip.update(stats, first === last ? first : `${first}:${last}`);
    }

    let statsFrame = null;
    function scheduleStatsUpdate() {
        if (statsFrame) return;
        statsFrame = setTimeout(() => {
            statsFrame = null;
            updateSelectionStats();
        }, 0);
    }
    const onStatsPointer = () => scheduleStatsUpdate();
    const onStatsKey = () => scheduleStatsUpdate();
    if (gridHost && typeof gridHost.addEventListener === 'function') {
        gridHost.addEventListener('mouseup', onStatsPointer);
        gridHost.addEventListener('keyup', onStatsKey);
    }

    // One registry covers the catalog actions and every undeclared ribbon
    // button (Alt+Shift+N), with a help overlay on Shift+/.
    installShortcuts(ctx);

    // Collaborator badges float over the grid rather than the toolbar so the
    // pointer position is visible even when a long name would not fit a chip.
    const cursorLayer = createCursorLayer(gridHost || root);

    function collaboratorFor(userId) {
        if (userId == null) return null;
        return (state.presence || []).find((user) => String(user.user_id) === String(userId)) || null;
    }

    function showCollaboratorCursor(userId, row, column) {
        if (state.disposed || userId == null) return null;
        const known = collaboratorFor(userId);
        return cursorLayer.show({
            userId,
            name: collaboratorName(known || { user_id: userId }),
            row,
            column,
        });
    }

    function hideCollaboratorCursor(userId) {
        cursorLayer.hide(userId);
    }

    async function refreshPresence() {
        const result = await setSumPresence(state.workbookId);
        if (!result?.error && Array.isArray(result.users)) {
            state.presence = result.users;
            api.renderPresenceChips();
        }
    }

    // Presence is re-fetched on a 20s heartbeat and after reconnect, so this
    // strip used to be torn down and rebuilt even when the same viewers were
    // still present. The chips are a pure function of the viewer list; memoize
    // that signature and skip the rebuild on unrelated refreshes. An
    // externally cleared strip always forces a rebuild.
    let presenceSignature = null;
    function renderPresenceChips() {
        let chips = root.querySelector('.plexisum-presence');
        if (!chips) {
            chips = document.createElement('div');
            chips.className = 'plexisum-presence';
            chips.setAttribute('aria-label', 'Viewers');
            toolbar.appendChild(chips);
        }
        const signature = (state.presence || [])
            .map((user) => `${String(user?.user_id ?? '')}:${collaboratorName(user)}`)
            .join('|');
        if (signature === presenceSignature && chips.firstChild) return;
        presenceSignature = signature;
        chips.innerHTML = '';
        state.presence.forEach((user) => {
            chips.appendChild(renderPresenceChip(user));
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
        // Show who made the edit at the edited cell. The actor id comes from
        // the gateway frame; presence supplies the full name and stable color.
        const firstCell = op.cells.find((cell) => (
            Number.isFinite(Number(cell?.row)) && Number.isFinite(Number(cell?.column))
        ));
        if (firstCell) {
            showCollaboratorCursor(
                payload.actor_id ?? payload.user_id,
                Number(firstCell.row),
                Number(firstCell.column),
            );
        }
        // The engine paints the delta (batched into one command); structural
        // or other-sheet ops return 'reload' and the viewport refetch repaints
        // the whole surface. The state.cells mirror stays authoritative for
        // the formula bar and format toolbar, so fold the delta in here too.
        state.lastRemoteRevision = resultRevision;
        if (resultRevision > state.revision) {
            state.revision = resultRevision;
            api.updateRevisionLabel();
        }
        // The renderer may not be mounted yet (the workspace subscribes to the
        // realtime fabric before Univer finishes booting) or may have failed
        // to mount. In those cases fall back to a full viewport reload rather
        // than dereferencing a null handle — which would drop the remote edit
        // after the idempotency watermark above had already advanced past it.
        if (!state.univerHandle || typeof state.univerHandle.applyRemoteOp !== 'function') {
            void api.loadViewport();
            return;
        }
        const action = state.univerHandle.applyRemoteOp(payload);
        const changedCells = [];
        for (const cell of op.cells) {
            const row = Number(cell.row);
            const column = Number(cell.column);
            if (Number.isNaN(row) || Number.isNaN(column)) continue;
            if (row < 0 || column < 0) continue;
            state.cells.set(api.cellKey(row, column), {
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
                    const { row, column } = api.parseCellKey(key);
                    const cell = state.cells.get(key);
                    return { row, column, ...cell };
                });
                state.univerHandle.setViewport({ cells: repaintCells });
            }
        }
        if (action === 'reload') void api.loadViewport();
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
            api.updateRevisionLabel();
        }
        void api.loadViewport();
    }

    // ── offline queue plumbing ───────────────────────────────────────────────

    const queue = state.offlineQueue || (state.offlineQueue = new OperationQueue());
    let offlinePanel = null;
    let reconnecting = false;

    function updateOfflineUi() {
        if (state.disposed) return;
        const show = isOffline() || reconnecting || queue.pendingCount > 0;
        if (!show) {
            if (offlinePanel) {
                offlinePanel.remove();
                offlinePanel = null;
            }
            return;
        }
        if (!offlinePanel && !state.offlineDismissed) {
            offlinePanel = renderOfflineQueue({
                queue,
                onRetryAll: () => void flushOfflineQueue(),
                onRetryOne: (id) => void retryQueuedOperation(id),
                onReconnect: () => void reconnectFlow(),
                onDismiss: () => { state.offlineDismissed = true; },
            });
            root.appendChild(offlinePanel);
        }
        if (offlinePanel) {
            offlinePanel.setConnection(reconnecting ? 'reconnecting' : (isOffline() ? 'offline' : 'online'));
            offlinePanel.refresh();
        }
    }

    /** Send one queued broadcast; the transport is injected on the window. */
    async function transmitQueuedOperation(entry) {
        const manager = typeof window !== 'undefined' ? window.WebSocketManager : null;
        if (manager && typeof manager.sendSumOp === 'function') {
            manager.sendSumOp(state.workbookId, entry.payload);
            return;
        }
        if (typeof api.applyOfflineOperation === 'function') {
            await api.applyOfflineOperation(entry.payload);
            return;
        }
        throw new Error('No realtime transport available');
    }

    async function retryQueuedOperation(id) {
        const entry = queue.get(id);
        if (!entry || entry.status === 'retrying') return;
        queue.markRetrying(id);
        updateOfflineUi();
        try {
            await transmitQueuedOperation(entry);
            queue.markDone(id);
            window.showToast?.(`Synced queued operation ${id}`, 'success');
        } catch (error) {
            queue.markFailed(id, error);
            window.showToast?.(`Could not sync operation: ${error.message || 'failed'}`, 'warning');
        }
        updateOfflineUi();
    }

    /** Replay all eligible operations with the visible reconnecting state. */
    async function flushOfflineQueue() {
        if (reconnecting) return { succeeded: [], failed: [] };
        reconnecting = true;
        updateOfflineUi();
        try {
            const result = await queue.retry((entry) => transmitQueuedOperation(entry));
            queue.pruneDone();
            if (result.succeeded.length && typeof window.showToast === 'function') {
                window.showToast(`Reconnected — synced ${result.succeeded.length} queued operation${result.succeeded.length === 1 ? '' : 's'}`, 'success');
            }
            updateOfflineUi();
            return result;
        } finally {
            reconnecting = false;
            updateOfflineUi();
        }
    }

    async function reconnectFlow() {
        if (isOffline()) {
            window.showToast?.('Still offline — check your connection and try again', 'warning');
            updateOfflineUi();
            return;
        }
        state.offlineDismissed = false;
        await flushOfflineQueue();
    }

    function queueOperation(operation) {
        const entry = queue.enqueue(operation);
        updateOfflineUi();
        return entry;
    }

    function onOfflineChange() {
        updateOfflineUi();
        if (!isOffline() && queue.pendingCount) void flushOfflineQueue();
    }

    /**
     * Broadcast a locally-applied operation to the workbook's other
     * subscribers. The REST apply endpoint remains authoritative; the relay
     * is idempotent by operation_id. When offline, the broadcast is queued
     * and replayed on reconnect instead of vanishing.
     */
    function broadcastSumOp(operationId, operationType, baseRevision, cells) {
        if (state.disposed) return;
        const payload = {
            operation_id: operationId,
            operation_type: operationType,
            sheet_id: state.activeSheetId,
            base_revision: baseRevision,
            result_revision: state.revision,
            cells,
        };
        if (isOffline()) {
            queueOperation({ id: operationId, type: operationType, payload });
            return;
        }
        try {
            if (
                typeof window.WebSocketManager !== 'undefined' &&
                typeof window.WebSocketManager.sendSumOp === 'function'
            ) {
                window.WebSocketManager.sendSumOp(state.workbookId, payload);
                return;
            }
            // No transport wired (e.g. deployments without a gateway): keep the
            // op visible so a later reconnect still delivers it.
            queueOperation({ id: operationId, type: operationType, payload });
        } catch {
            queueOperation({ id: operationId, type: operationType, payload });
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
            const actor = collaboratorFor(eventData.actor_id);
            const label = collaboratorName(actor || { user_id: eventData.actor_id });
            window.showToast(`Workbook updated by ${label}`, 'info');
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
        void api.loadViewport();
    }

    function startRealtimeSync() {
        // Subscribe to the workbook's real-time fabric (opcodes 64-67) so
        // remote edits arrive as granular deltas instead of viewport reloads.
        // A throwing subscribe (or accessor) must not abort mount:
        // presence/poll timers and listeners below still install.
        try {
            if (typeof SumRealtime?.subscribe === 'function') {
                SumRealtime.subscribe(state.workbookId, {
                    baseRevision: state.revision,
                    onOp: (payload) => api.applyRemoteOp(payload),
                    onSync: (payload) => void api.onSumSync(payload),
                });
            }
        } catch (error) {
            console.warn('[PlexiSum] SumRealtime.subscribe failed:', error);
        }
        // Presence heartbeat every 20s while the workspace is mounted.
        state.presenceTimer = window.setInterval(() => void api.refreshPresence(), 20000);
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
            updateOfflineUi();
            state.syncPolling = true;
            try {
                const fresh = await getSumWorkbook(state.workbookId);
                if (!fresh?.error) {
                    const remoteRevision = Number(fresh.current_revision) || 0;
                    if (remoteRevision > state.revision) {
                        await api.loadViewport();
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
            state.liveHandler = (eventData) => api.onRemoteWorkbookUpdate(eventData);
            window.LiveUpdate.on('WORKBOOK_UPDATE', state.liveHandler);
        }
        state.onlineHandler = () => api.onOfflineChange();
        state.offlineHandler = () => api.onOfflineChange();
        window.addEventListener('online', state.onlineHandler);
        window.addEventListener('offline', state.offlineHandler);
        void api.refreshPresence();
        updateOfflineUi();
    }

    function stopRealtimeSync() {
        state.disposed = true;
        // A throwing unsubscribe (or accessor) must not abort teardown:
        // timers, LiveUpdate/offline listeners and panels below are
        // released regardless, or they leak for the next workspace.
        try {
            if (typeof SumRealtime?.unsubscribe === 'function') {
                SumRealtime.unsubscribe(state.workbookId);
            }
        } catch (error) {
            console.warn('[PlexiSum] SumRealtime.unsubscribe failed:', error);
        }
        if (state.presenceTimer) window.clearInterval(state.presenceTimer);
        if (state.syncTimer) window.clearInterval(state.syncTimer);
        if (state.liveHandler && window.LiveUpdate && typeof window.LiveUpdate.off === 'function') {
            window.LiveUpdate.off('WORKBOOK_UPDATE', state.liveHandler);
        }
        if (state.onlineHandler) window.removeEventListener('online', state.onlineHandler);
        if (state.offlineHandler) window.removeEventListener('offline', state.offlineHandler);
        if (offlinePanel) offlinePanel.remove();
        cursorLayer.clear();
        if (statsFrame) clearTimeout(statsFrame);
        if (gridHost && typeof gridHost.removeEventListener === 'function') {
            gridHost.removeEventListener('mouseup', onStatsPointer);
            gridHost.removeEventListener('keyup', onStatsKey);
        }
        statsStrip.remove();
        api.disposeShortcuts?.();
        if (state.pendingTimer) window.clearTimeout(state.pendingTimer);
        if (state.keydownHandler) {
            document.removeEventListener('keydown', state.keydownHandler, true);
            state.keydownHandler = null;
        }
        if (state.scrollObserver) {
            state.scrollObserver.disconnect();
            state.scrollObserver = null;
        }
        api.unmountUniver();
    }

    Object.assign(api, {
        refreshPresence,
        renderPresenceChips,
        applyRemoteOp,
        onSumSync,
        broadcastSumOp,
        onRemoteWorkbookUpdate,
        startRealtimeSync,
        stopRealtimeSync,
        queueOperation,
        retryQueuedOperation,
        flushOfflineQueue,
        reconnectFlow,
        updateOfflineUi,
        onOfflineChange,
        showCollaboratorCursor,
        hideCollaboratorCursor,
        collaboratorCursors: cursorLayer,
        updateSelectionStats,
        selectionStatsStrip: statsStrip,
        offlineQueue: queue,
        isOffline: () => isOffline(),
    });
}
