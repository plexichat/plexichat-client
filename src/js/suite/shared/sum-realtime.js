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
import { applySumOperation, getSumWorkbook } from '../../api/sum.js';
import { ClientWAL } from './client-wal.js';

var SumRealtime = window.SumRealtime || (function () {
    "use strict";

    /**
     * Subscription registry keyed by workbook id. The key is external input:
     * deep links, artifact ids and SUM_OP/SUM_SYNC gateway frames all supply it.
     * With a plain `{}`, `subscriptions['__proto__'] = {...}` rewrites the map's
     * prototype and `subscriptions['constructor']` (or any key inherited after
     * an unrelated prototype pollution) resolves to a truthy value, so a frame
     * for a workbook nobody subscribed to could dispatch into an inherited
     * callback. A null-prototype map plus own-property reads keeps dispatch
     * capability-checked: only an explicit subscribe() can register a handler.
     * @type {Object<string, {baseRevision: number, onOp: ?Function, onSync: ?Function}>}
     */
    var subscriptions = Object.create(null);

    /** Own-property helpers; never consult the prototype chain. */
    function subscriptionFor(key) {
        return Object.prototype.hasOwnProperty.call(subscriptions, key)
            ? subscriptions[key]
            : null;
    }

    /**
     * Replay a workbook's pending client-WAL operations against the REST
     * authority (idempotent by operation_id). Returns the workbook's revision
     * after replay (or the initial revision when there was nothing to do).
     * Used both on mount (page-reload durability) and on gateway reconnect.
     * @param {string|number} workbookId
     * @param {number} initialRevision - last known revision to rebase from.
     * @returns {Promise<number>} final revision.
     */
    async function replayWorkbookWal(workbookId, initialRevision = 0) {
        const wal = new ClientWAL(workbookId);
        let base = Number(initialRevision) || 0;
        try {
            await wal.open();
            const check = await wal.validate();
            if (!check.valid) {
                console.warn(`[SumRealtime] WAL corrupted for ${workbookId}, truncated`);
            }
            await wal.replay(async (op) => {
                let body = {
                    operation_id: op.operation_id,
                    operation_type: op.operation_type,
                    base_revision: base,
                    cells: op.cells,
                };
                let result = await applySumOperation(workbookId, op.sheet_id, body);
                if (result?.error && result.error.code === 409) {
                    // Another writer advanced the revision while we were away;
                    // rebase once and retry. Idempotency is still enforced by
                    // operation_id server-side, so an already-applied op is
                    // never double-applied.
                    const fresh = await getSumWorkbook(workbookId);
                    if (!fresh?.error) {
                        base = Number(fresh.current_revision) || base;
                    }
                    body = { ...body, base_revision: base };
                    result = await applySumOperation(workbookId, op.sheet_id, body);
                }
                if (result?.error) {
                    console.warn('[SumRealtime] WAL replay failed for op:', result.error.message);
                    return false;
                }
                base = Number(result.revision) || base + 1;
                return true;
            });
        } finally {
            wal.close();
        }
        return base;
    }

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
        // The capability check stays inside the try: evaluating it reads
        // window.WebSocketManager.subscribeSumWorkbook, so a throwing
        // accessor would otherwise abort mount after registration.
        try {
            if (
                typeof window.WebSocketManager !== "undefined" &&
                typeof window.WebSocketManager.subscribeSumWorkbook === "function"
            ) {
                window.WebSocketManager.subscribeSumWorkbook(
                    workbookId,
                    subscriptions[key].baseRevision,
                );
            }
        } catch (error) {
            console.warn("[SumRealtime] subscribeSumWorkbook failed:", error);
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
            const sub = subscriptionFor(workbookId);
            if (!sub) continue;

            // Replay any pending WAL ops first (page reload or a failed
            // flush while offline), then re-establish the subscription. The
            // replay is idempotent by operation_id and rebases on conflict.
            void replayWorkbookWal(workbookId, sub.baseRevision)
                .then((revision) => {
                    if (Number(revision) > (Number(sub.baseRevision) || 0)) {
                        sub.baseRevision = Number(revision);
                    }
                })
                .catch(() => {});

            // Isolate per-workbook failures: one throwing send (or accessor)
            // must not abort the loop and leave later workbooks
            // unsubscribed on the fresh gateway session. The capability
            // check stays inside the try for the same reason as subscribe().
            try {
                if (
                    typeof window.WebSocketManager !== "undefined" &&
                    typeof window.WebSocketManager.subscribeSumWorkbook === "function"
                ) {
                    window.WebSocketManager.subscribeSumWorkbook(
                        workbookId,
                        Number(sub.baseRevision) || 0,
                    );
                }
            } catch (error) {
                console.warn("[SumRealtime] subscribeSumWorkbook failed:", error);
            }
        }
    }

    /**
     * Unsubscribe from a workbook's real-time fabric.
     * @param {string|number} workbookId
     */
    function unsubscribe(workbookId) {
        if (workbookId == null) return;
        // Same guard as the subscribe paths: a throwing send must not
        // abort teardown or leak the local subscription (the delete below
        // must always run, or resubscribeAll() would re-pin a workbook the
        // workspace already left).
        try {
            if (
                typeof window.WebSocketManager !== "undefined" &&
                typeof window.WebSocketManager.unsubscribeSumWorkbook === "function"
            ) {
                window.WebSocketManager.unsubscribeSumWorkbook(workbookId);
            }
        } catch (error) {
            console.warn("[SumRealtime] unsubscribeSumWorkbook failed:", error);
        }
        delete subscriptions[String(workbookId)];
    }

    /**
     * Inbound SUM_OP frame from the gateway.
     * @param {Object} data - { workbook_id, actor_id, op }
     */
    function handleGatewayOp(data) {
        if (!data) return;
        const sub = subscriptionFor(String(data.workbook_id));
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
        const sub = subscriptionFor(String(data.workbook_id));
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
        return workbookId != null && !!subscriptionFor(String(workbookId));
    }

    return {
        subscribe,
        unsubscribe,
        resubscribeAll,
        replayWorkbookWal,
        handleGatewayOp,
        handleGatewaySync,
        has,
    };
})();

window.SumRealtime = SumRealtime;

export { SumRealtime };
