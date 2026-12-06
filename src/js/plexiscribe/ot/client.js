// Co-editing client: pending queue plus remote-op transformation.

import {
    applyOp,
    cloneDoc,
    cloneOp,
    isNoop,
    normalizeBlocks,
} from './model.js';
import { transform } from './structural.js';

/**
 * A single co-editing client. Holds the live document (acked + pending) and a
 * pending queue of un-acked local ops. Incoming remote ops are transformed
 * against the pending queue before application, and the pending ops are
 * transformed in turn, so all clients converge on the same document once they
 * have applied the same set of ops.
 */
export function createOtClient(clientId, initialDoc) {
    // ``clientId`` is the OT identity. It is compared with strict equality
    // against ``client_id`` on wire ops (self-echo suppression) and serialized
    // as-is. A numeric snowflake would round past 2**53 and, once the gateway
    // stringifies ``client_id``, would no longer match its own echoed op — so
    // normalize once to the exact decimal string here.
    const state = {
        clientId: String(clientId),
        doc: cloneDoc({ blocks: normalizeBlocks((initialDoc && initialDoc.blocks) || []) }),
        clock: 0,
        pending: [], // local ops awaiting ack, each with a ``_base`` snapshot
        appliedSeq: 0,
    };

    function nextClock() {
        state.clock += 1;
        return state.clock;
    }

    function localOp(op) {
        const full = cloneOp(op);
        full.client_id = state.clientId;
        full.clock = nextClock();
        full._base = cloneDoc(state.doc);
        applyOp(state.doc, full);
        state.pending.push(full);
        return full;
    }

    function acknowledge(op) {
        // A pending op may have been split into several pieces (a set_marks
        // split by a remote text edit); all pieces share the original
        // clock/client_id, so remove every matching entry.
        state.pending = state.pending.filter(function (pending) {
            return !(pending.client_id === op.client_id && pending.clock === op.clock);
        });
    }

    function receiveRemote(op, seq) {
        if (!op || isNoop(op)) {
            if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
            return { applied: false, op: null };
        }
        // A full-document replace is authoritative (restore / reconcile): it
        // replaces the model and discards any un-acked local edits, which is
        // exactly the last-writer-wins behavior a restore expects.
        if (op.op_type === "replace_all") {
            state.doc = cloneDoc({ blocks: normalizeBlocks(op.blocks) });
            state.pending = [];
            if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
            return { applied: true, op };
        }
        if (op.client_id === state.clientId) {
            acknowledge(op);
            if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
            return { applied: false, op: null };
        }

        // Generalized transform of a (possibly splitting) remote op against
        // the pending queue. Both the remote and each pending op are kept as
        // lists because set_marks ops split when a concurrent text edit
        // inserts inside their range.
        let remoteList = [cloneOp(op)];
        const newPending = [];
        for (const pending of state.pending) {
            let pendingPieces = [cloneOp(pending)];
            const nextRemotes = [];
            for (const remote of remoteList) {
                const nextPieces = [];
                for (const piece of pendingPieces) {
                    const [rpList, ppList] = transform(remote, piece, piece._base);
                    for (const rp of rpList) nextRemotes.push(rp);
                    for (const pp of ppList) nextPieces.push(pp);
                }
                pendingPieces = nextPieces;
            }
            for (const piece of pendingPieces) {
                piece._base = cloneDoc(pending._base);
                for (const remote of remoteList) {
                    applyOp(piece._base, remote);
                }
                newPending.push(piece);
            }
            remoteList = nextRemotes;
        }
        for (const remote of remoteList) {
            applyOp(state.doc, remote);
        }
        state.pending = newPending;

        if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
        return { applied: remoteList.length > 0, op: remoteList };
    }

    function replaceAll(blocks, seq) {
        state.doc = cloneDoc({ blocks: normalizeBlocks(blocks) });
        state.pending = [];
        if (seq != null) state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
        return state.doc;
    }

    return {
        get doc() {
            return state.doc;
        },
        get pending() {
            return state.pending;
        },
        get clock() {
            return state.clock;
        },
        get appliedSeq() {
            return state.appliedSeq;
        },
        setAppliedSeq(seq) {
            state.appliedSeq = Math.max(state.appliedSeq, Number(seq) || 0);
        },
        localOp,
        receiveRemote,
        acknowledge,
        replaceAll,
    };
}
