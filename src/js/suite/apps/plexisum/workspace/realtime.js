
import { getSumWorkbook, setSumPresence } from '../../../../api/sum.js';
import { SumRealtime } from '../../../shared/sum-realtime.js';

export function installRealtime(ctx) {
        const { state, root, toolbar, api } = ctx;

    async function refreshPresence() {
        const result = await setSumPresence(state.workbookId);
        if (!result?.error && Array.isArray(result.users)) {
            state.presence = result.users;
            api.renderPresenceChips();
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
        void api.loadViewport();
    }

    function startRealtimeSync() {
        // Subscribe to the workbook's real-time fabric (opcodes 64-67) so
        // remote edits arrive as granular deltas instead of viewport reloads.
        if (typeof SumRealtime?.subscribe === 'function') {
            SumRealtime.subscribe(state.workbookId, {
                baseRevision: state.revision,
                onOp: (payload) => api.applyRemoteOp(payload),
                onSync: (payload) => void api.onSumSync(payload),
            });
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
        void api.refreshPresence();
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
        api.unmountUniver();
    }

    Object.assign(api, { refreshPresence, renderPresenceChips, applyRemoteOp, onSumSync, broadcastSumOp, onRemoteWorkbookUpdate, startRealtimeSync, stopRealtimeSync });
}
