/**
 * Durability for a locally opened workbook: draft auto-save, the merge back to
 * the server, the offline cache refresh and the file download.
 */

import { safeDownloadFilename } from '../../../shared/download-filename.js';

// Draft writes are asynchronous (export the workbook bytes, then an IndexedDB
// put) and can overlap: a debounced edit save, a pagehide/dispose flush, or a
// reopened viewer for the same draft can all be in flight at once. Without an
// owner they land in completion order, so a slower, older export overwrites a
// newer draft with stale bytes (last-writer-wins data loss). Every mount claims
// a generation for its draft id and only the newest mount may write; within a
// mount, saves are numbered and chained so two that both look current cannot
// race inside IndexedDB either.
const draftWriteOwners = new Map();

function claimDraftOwner(draftId) {
    const key = String(draftId);
    const owner = draftWriteOwners.get(key)
        || { mount: 0, write: 0, chain: Promise.resolve() };
    owner.mount += 1;
    owner.write = 0;
    draftWriteOwners.set(key, owner);
    return { key, mount: owner.mount };
}

/** Number this save, or return 0 when a newer mount already owns the draft. */
function claimDraftWrite(owner) {
    const entry = draftWriteOwners.get(owner.key);
    if (!entry || entry.mount !== owner.mount) return 0;
    entry.write += 1;
    return entry.write;
}

/** Run `write` only if this save is still the newest one when its turn comes. */
function enqueueDraftWrite(owner, writeGeneration, write) {
    const entry = draftWriteOwners.get(owner.key);
    if (!entry || entry.mount !== owner.mount || entry.write !== writeGeneration) {
        return Promise.resolve(false);
    }
    const run = entry.chain.catch(() => {}).then(() => {
        const current = draftWriteOwners.get(owner.key);
        // Superseded while queued: a newer save (or a reopened viewer) owns
        // the draft now, and its bytes are at least as fresh as ours.
        if (!current || current.mount !== owner.mount
            || current.write !== writeGeneration) {
            return false;
        }
        return write();
    });
    entry.chain = run;
    return run;
}

export function installPersistence(ctx) {
    const { handle, filename, onResyncFromServer, state, linkedToServer, draftId, draftBaseline, banner, api, live } = ctx;
    const draftOwner = claimDraftOwner(draftId);

    async function autoSave() {
        const writeGeneration = claimDraftWrite(draftOwner);
        if (!writeGeneration) return;
        try {
            const { saveDraft } = await import('../local-drafts.js');
            const bytes = await handle.exportBytes();
            await enqueueDraftWrite(draftOwner, writeGeneration, () => saveDraft({
                id: draftId,
                title: handle.workbook.title || filename || 'Untitled workbook',
                linked: linkedToServer,
                bytes,
                baseline: linkedToServer ? draftBaseline : null,
            }));
        } catch (error) {
            console.warn('[PlexiSum] draft auto-save failed:', error);
        }
    }

    function scheduleAutoSave() {
        if (live.saveTimer) window.clearTimeout(live.saveTimer);
        live.saveTimer = window.setTimeout(() => void api.autoSave(), 300);
    }

    const onPageHide = () => {
        if (live.saveTimer) {
            window.clearTimeout(live.saveTimer);
            live.saveTimer = null;
            void api.autoSave();
        }
    };
    if (typeof window !== 'undefined') window.addEventListener('pagehide', onPageHide);

    function setBanner(message, action) {
        banner.replaceChildren();
        banner.appendChild(document.createTextNode(message));
        if (action) banner.appendChild(action);
        api.announce?.(message, /fail|conflict|could not|error/i.test(message) ? 'error' : 'info');
    }

    async function syncToServer(syncBtn) {
        if (live.syncing) return;
        live.syncing = true;
        if (syncBtn) syncBtn.disabled = true;
        banner.textContent = 'Reconnecting to the server and merging local edits...';
        try {
            const { syncLocalToServer } = await import('../merge.js');
            const result = await syncLocalToServer(handle);
            if (result.synced) {
                if (result.noop) {
                    api.setBanner('Already in sync — no local edits to merge.');
                    if (typeof window.showToast === 'function') {
                        window.showToast('Already in sync with the server', 'success');
                    }
                } else {
                    state.dirty = false;
                    api.updateDirtyUi();
                    api.setBanner(`Merged ${result.applied?.cells ?? 0} cell(s) at revision ${result.revision}.`);
                    if (typeof window.showToast === 'function') {
                        window.showToast('Local edits merged to the server', 'success');
                    }
                    // Edits are now on the server; drop the recoverable draft
                    // and refresh the offline cache so a cold-open of this
                    // workbook reflects the synced revision.
                    try {
                        const { removeDraft } = await import('../local-drafts.js');
                        await removeDraft(draftId);
                    } catch (error) {
                        console.warn('[PlexiSum] draft cleanup failed:', error);
                    }
                    try {
                        const { putCachedWorkbook } = await import('../local-cache.js');
                        await putCachedWorkbook(
                            handle.workbook.id,
                            Number(result.revision) || 0,
                            handle.workbook.title || 'Untitled workbook',
                            await handle.exportBytes(),
                        );
                    } catch (error) {
                        console.warn('[PlexiSum] offline cache refresh after merge failed:', error);
                    }
                }
            } else {
                const message = result.message || 'Could not merge local edits';
                const partial = Number(result.applied?.cells || 0) > 0;
                const action = partial && typeof onResyncFromServer === 'function'
                    ? (() => {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = 'btn btn-secondary btn-sm';
                        button.textContent = 'Re-download server copy';
                        button.setAttribute('aria-label', 'Replace local edits with the current server copy');
                        button.addEventListener('click', () => void onResyncFromServer());
                        return button;
                    })()
                    : null;
                api.setBanner(
                    partial
                        ? `Merged part of your edits (${result.applied.cells} of your cells) before hitting a conflict: ${message}`
                        : message,
                    action,
                );
                if (typeof window.showToast === 'function') {
                    window.showToast(partial ? `Partial merge — ${message}` : message, 'error');
                }
            }
        } catch (error) {
            api.setBanner(`Sync failed: ${error.message || 'unknown error'}`);
            if (typeof window.showToast === 'function') {
                window.showToast(`Sync failed: ${error.message || 'unknown error'}`, 'error');
            }
        } finally {
            live.syncing = false;
            if (syncBtn) syncBtn.disabled = false;
        }
    }

    // Auto-sync when the browser regains connectivity ("once reconnected"):
    // if the file is linked to a server workbook and has uncommitted edits,
    // merge them without waiting for the user to click Sync.
    const onReconnect = () => {
        if (state.dirty && !live.syncing && !live.activeEdit && linkedToServer) {
            void api.syncToServer();
        }
    };
    if (typeof window !== 'undefined') window.addEventListener('online', onReconnect);

    async function downloadFile() {
        try {
            const bytes = await handle.exportBytes();
            const blob = new Blob([bytes], { type: 'application/octet-stream' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = safeDownloadFilename(
                filename || `${handle.workbook.title || 'workbook'}.plexisum`,
                'workbook.plexisum',
            );
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            state.dirty = false;
            api.updateDirtyUi();
        } catch (error) {
            if (typeof window.showToast === 'function') {
                window.showToast(`Could not export file: ${error.message}`, 'error');
            }
        }
    }
    Object.assign(api, { autoSave, scheduleAutoSave, onPageHide, setBanner, syncToServer, onReconnect, downloadFile });
}