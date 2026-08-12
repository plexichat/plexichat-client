/**
 * PlexiSum real-time hub.
 *
 * Owns the gateway subscription lifecycle for PlexiSum workbooks (opcodes
 * 64-67) and fans inbound SUM_OP / SUM_SYNC frames out to the workspace that
 * registered for that workbook. The REST API remains the authoritative
 * persistence path; this hub only relays deltas and snapshots so any renderer
 * (the current bounded grid or a future Univer adapter) can subscribe with the
 * same contract.
 *
 * Usage (workspace mount):
 *   SumRealtime.subscribe(workbookId, {
 *     baseRevision: state.revision,
 *     onOp: (payload) => applyRemoteOp(payload),
 *     onSync: (payload) => handleSync(payload),
 *   });
 *   // ... on teardown:
 *   SumRealtime.unsubscribe(workbookId);
 */
var SumRealtime = window.SumRealtime || (function () {
    "use strict";

    /** @type {Object<string, {baseRevision: number, onOp: ?Function, onSync: ?Function}>} */
    var subscriptions = {};

    /**
     * Subscribe to a workbook's real-time fabric.
     * @param {string|number} workbookId
     * @param {Object} [callbacks]
     * @param {number} [callbacks.baseRevision]
     * @param {Function} [callbacks.onOp] - Receives the SUM_OP payload.
     * @param {Function} [callbacks.onSync] - Receives the SUM_SYNC payload.
     */
    function subscribe(workbookId, callbacks) {
        if (workbookId == null) return;
        const cbs = callbacks || {};
        const key = String(workbookId);
        subscriptions[key] = {
            baseRevision: Number(cbs.baseRevision) || 0,
            onOp: typeof cbs.onOp === "function" ? cbs.onOp : null,
            onSync: typeof cbs.onSync === "function" ? cbs.onSync : null,
        };
        if (
            typeof window.WebSocketManager !== "undefined" &&
            typeof window.WebSocketManager.subscribeSumWorkbook === "function"
        ) {
            window.WebSocketManager.subscribeSumWorkbook(
                workbookId,
                subscriptions[key].baseRevision,
            );
        }
    }

    /**
     * Re-establish every active workbook subscription on a new gateway
     * session (RESUME/READY after reconnect). The server drops the Sum
     * registry subscription when a connection closes, so without this the
     * client would silently miss SUM_OP deltas after a reconnect until the
     * poll fallback happened to reload the viewport.
     */
    function resubscribeAll() {
        for (const workbookId of Object.keys(subscriptions)) {
            const sub = subscriptions[workbookId];

            if (window.ClientWAL) {
                const wal = new window.ClientWAL(workbookId);
                wal.open().then(() => wal.validate()).then(result => {
                    if (!result.valid) {
                        console.warn(`[SumRealtime] WAL corrupted for ${workbookId}, truncated`);
                    }
                    return wal.getPendingOps();
                }).then(async (ops) => {
                    if (ops.length > 0) {
                        console.log(`[SumRealtime] Replaying ${ops.length} pending ops for ${workbookId}`);
                        for (const op of ops) {
                            try {
                                await window.SumAPI?.applySumOperation?.(workbookId, op.sheet_id, op);
                            } catch (e) {
                                console.error('[SumRealtime] Failed to replay op:', e);
                            }
                        }
                        await wal.clear();
                    }
                    wal.close();
                }).catch(() => {});
            }

            if (
                typeof window.WebSocketManager !== "undefined" &&
                typeof window.WebSocketManager.subscribeSumWorkbook === "function"
            ) {
                window.WebSocketManager.subscribeSumWorkbook(
                    workbookId,
                    Number(sub.baseRevision) || 0,
                );
            }
        }
    }

    /**
     * Unsubscribe from a workbook's real-time fabric.
     * @param {string|number} workbookId
     */
    function unsubscribe(workbookId) {
        if (workbookId == null) return;
        if (
            typeof window.WebSocketManager !== "undefined" &&
            typeof window.WebSocketManager.unsubscribeSumWorkbook === "function"
        ) {
            window.WebSocketManager.unsubscribeSumWorkbook(workbookId);
        }
        delete subscriptions[String(workbookId)];
    }

    /**
     * Inbound SUM_OP frame from the gateway.
     * @param {Object} data - { workbook_id, actor_id, op }
     */
    function handleGatewayOp(data) {
        if (!data) return;
        const sub = subscriptions[String(data.workbook_id)];
        if (sub && sub.onOp) {
            try {
                sub.onOp(data);
            } catch (error) {
                console.error("[SumRealtime] onOp handler threw:", error);
            }
        }
    }

    /**
     * Inbound SUM_SYNC frame from the gateway (subscribe bootstrap or
     * conflict recovery).
     * @param {Object} data - { workbook_id, revision, ops }
     */
    function handleGatewaySync(data) {
        if (!data) return;
        const sub = subscriptions[String(data.workbook_id)];
        if (sub && sub.onSync) {
            try {
                sub.onSync(data);
            } catch (error) {
                console.error("[SumRealtime] onSync handler threw:", error);
            }
        }
    }

    /** @returns {boolean} Whether a subscription exists for a workbook. */
    function has(workbookId) {
        return workbookId != null && !!subscriptions[String(workbookId)];
    }

    return {
        subscribe,
        unsubscribe,
        resubscribeAll,
        handleGatewayOp,
        handleGatewaySync,
        has,
    };
})();

window.SumRealtime = SumRealtime;

export { SumRealtime };
