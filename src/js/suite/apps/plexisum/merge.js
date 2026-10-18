/**
 * Merge locally-edited ``.plexisum`` changes back into the server workbook.
 *
 * A workbook opened locally (from a downloaded file or the offline cache) keeps
 * a baseline snapshot of its cells. When the server is reachable again, this
 * module diffs the current SQLite state against that baseline and replays only
 * the changed cells as idempotent ``set_cell`` operations. Because it never
 * uploads the whole file, concurrent server changes to *other* cells survive
 * the merge; a revision conflict (409) is retried against the fresh revision
 * so the merge converges without clobbering another writer's work.
 */

/** Max cells per ``apply_operation`` payload (mirrors the server's bound). */
const MAX_CELLS_PER_OP = 2000;

/** A local handle is linkable to the server only when it carries a real id. */
export function isServerWorkbookId(id) {
    const value = String(id ?? '');
    return value.length > 0 && value !== 'local' && /^\d+$/.test(value);
}

function newOperationId() {
    return `merge-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Shape a full cell object into the server ``set_cell`` operation cell. */
function toSetCell(cell) {
    return {
        row: Number(cell.row),
        column: Number(cell.column),
        value_type: cell.value_type || 'blank',
        value: cell.value ?? null,
        formula: cell.formula ?? null,
        style: cell.style ?? null,
    };
}

/** Shape a locally-deleted coordinate into a blank set-cell (a clear). */
function toClearCell(clear) {
    return {
        row: Number(clear.row),
        column: Number(clear.column),
        value_type: 'blank',
        value: null,
        formula: null,
        style: null,
    };
}

/** Apply one op, retrying once against the fresh revision on a 409. */
async function applyWithRetry(api, workbookId, sheetId, baseRevision, cells) {
    let payload = {
        operation_id: newOperationId(),
        operation_type: 'set_cell',
        base_revision: Number(baseRevision) || 0,
        cells,
    };
    let result = await api.applyOperation(workbookId, sheetId, payload);
    if (result?.error && Number(result.error.code) === 409) {
        // Another writer advanced the revision while we were offline. Re-target
        // the same op at the new revision once. The operation_id is stable, so
        // a redelivery stays idempotent server-side.
        const fresh = await api.getWorkbook(workbookId);
        if (!fresh?.error) {
            payload = {
                ...payload,
                base_revision: Number(fresh.current_revision) || Number(baseRevision) || 0,
            };
            result = await api.applyOperation(workbookId, sheetId, payload);
        }
    }
    return result;
}

/**
 * Merge a local handle's changes into its server workbook.
 *
 * @param {Object} handle - handle from ``openLocalWorkbook`` (has ``workbook``
 *   and ``getChanges``).
 * @param {Object} [options]
 * @param {Function} [options.getWorkbook] - injected for tests (defaults to the
 *   real ``getSumWorkbook``).
 * @param {Function} [options.applyOperation] - injected for tests (defaults to
 *   the real ``applySumOperation``).
 * @returns {Promise<{synced: boolean, noop?: boolean, revision?: number,
 *   reason?: string, message?: string, applied?: {sheets: number, cells: number}}>}
 */
export async function syncLocalToServer(handle, options = {}) {
    // Lazy-load the API bindings so this module stays importable in Node tests
    // (the api module bootstraps browser-only session state at import time).
    // Tests inject both; the browser path resolves them here on first sync.
    let getWorkbook = options.getWorkbook;
    let applyOperation = options.applyOperation;
    if (!getWorkbook || !applyOperation) {
        const api = await import('../../../api/sum.js');
        getWorkbook = getWorkbook || api.getSumWorkbook;
        applyOperation = applyOperation || api.applySumOperation;
    }
    const api = { getWorkbook, applyOperation };

    const workbookId = handle.workbook?.id;
    if (!isServerWorkbookId(workbookId)) {
        return { synced: false, reason: 'unlinked' };
    }

    const changes = typeof handle.getChanges === 'function' ? handle.getChanges() : [];
    const pending = changes.filter((change) => change.sets.length || change.clears.length);
    if (!pending.length) {
        return { synced: true, noop: true, revision: null };
    }

    const workbook = await api.getWorkbook(workbookId);
    if (workbook?.error) {
        return {
            synced: false,
            reason: 'server_unavailable',
            message: workbook.error.message || 'Server unavailable',
        };
    }
    let revision = Number(workbook.current_revision) || 0;

    let appliedCells = 0;
    let appliedSheets = 0;
    for (const change of pending) {
        // Combine sets and clears into one ordered batch: cleared coordinates
        // become blank cells (matching the workspace's own blank-set convention).
        const cells = [
            ...change.sets.map(toSetCell),
            ...change.clears.map(toClearCell),
        ];
        for (let offset = 0; offset < cells.length; offset += MAX_CELLS_PER_OP) {
            const chunk = cells.slice(offset, offset + MAX_CELLS_PER_OP);
            const result = await applyWithRetry(api, workbookId, change.sheet_id, revision, chunk);
            if (result?.error) {
                return {
                    synced: false,
                    reason: 'conflict',
                    message: result.error.message || 'Could not merge local edits',
                    applied: { sheets: appliedSheets, cells: appliedCells },
                };
            }
            revision = Number(result.revision) || revision + 1;
        }
        appliedCells += cells.length;
        appliedSheets += 1;
    }

    return {
        synced: true,
        noop: false,
        revision,
        applied: { sheets: appliedSheets, cells: appliedCells },
    };
}
