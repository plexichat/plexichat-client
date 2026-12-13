/**
 * PlexiStash workspace — the Drive-like item surface.
 *
 * Renders a single Stash item (file / link / note / shortcut): metadata,
 * tags, note editing, version history, sharing (grants), and a permission-
 * checked download flow built on short-lived one-time tickets. File bytes
 * always go through the media API and the download-ticket endpoints; this
 * module never treats item cards or routes as authorization.
 */

import {
    createStashDownloadTicket,
    createStashVersion,
    deleteStashItem,
    getStashCollections,
    getStashItem,
    getStashItemDeduped,
    getStashVersions,
    grantStashItem,
    pinStashItem,
    redeemStashDownloadTicket,
    revokeStashGrant,
    updateStashItem,
    uploadStashFile,
} from '../../../api/stash.js';
import { invalidateSearchCache, searchUsersGlobal } from '../../../api/search.js';
// The share-panel title is interpolated into an `innerHTML` template, so it
// must be escaped with the static escaper. The `window.escapeHtml` bridge is a
// plain writable global (installed by ui/index.js); a clobbered bridge returns
// the raw title and re-opens a stored-XSS path for attacker-influenced item
// titles. Never read that mutable bridge here.
import { escapeHtml } from '../../../ui/sanitize.js';
import { createDebounceGate } from '../../shared/search.js';
import { renderStashItemPreview } from './preview.js';
import { formatStashGrantExpiry } from './share-expiry-date.js';
import { flagFieldError, clearFieldError } from '../../../app/form-field-errors.js';
import { sharePanelIds } from './share-panel-ids.js';
import { safeAvatarUrl } from './media-url.js';
import { safeMediaUrl } from './media-url.js';
import { createInlineRename, openDeleteDialog } from './dialogs.js';
import { renderStashEmptyState } from './empty-states.js';
import { attachFocusTrap, focusFirst } from './focus-trap.js';
import { inertDialogSiblings } from '../../../ui/dialog-inert.js';
import { createVersionHistory, renderVersionCompare } from './versions.js';
import {
    createShareLink,
    readMatrixPermissions,
    renderPermissionMatrix,
    renderShareLink,
    renderShareSettings,
} from './sharing.js';

/**
 * Guard for the stored link URL and redeemed download URLs that reach
 * `<a>.href` in this workspace. A bare `new URL()` + protocol check is not
 * enough: the WHATWG parser strips ASCII control characters before resolving,
 * so `"/\t/evil.example/x"` and a leading `//`, `/\` or `\\` become an
 * off-site authority even though the protocol is still `https:`. The sibling
 * viewer path (viewer.js::safeHref) and the inline preview already delegate to
 * the canonical media-URL guard for exactly these sinks; use the same one so a
 * hostile redemption response cannot turn a link/download click into an
 * off-site navigation and every server URL is held to one standard.
 */
export function safeHttpUrl(value) {
    return safeMediaUrl(value);
}

let sharePanelTitleSeq = 0;
// Each compare-versions dialog must carry its own heading id: two open
// dialogs sharing one id would make aria-labelledby resolve to the first.
let comparePanelTitleSeq = 0;

export function mountStashWorkspace(container, item, { onBack } = {}) {
    if (!container || !item) return;

    const state = {
        item,
        itemId: item.id,
        versions: [],
        busy: false,
        disposed: false,
    };

    // Re-fetch the full item so storage references (media_object_id) and the
    // caller's active grants are authoritative rather than relying on the
    // list-card projection (which omits storage for non-owners).
    void getStashItemDeduped({ itemId: state.itemId }).then((result) => {
        if (state.disposed) return;
        if (!result?.error && result?.id) {
            state.item = result;
            renderFields();
            syncDownloadVisibility();
        }
    });

    const root = document.createElement('section');
    // ``plexisuite-domain-workspace`` is the shared domain-workspace surface
    // (asserted by the e2e suite / used by the generic launcher fallback);
    // ``plexistash-workspace`` carries the app-specific styling.
    root.className = 'plexistash-workspace plexisuite-domain-workspace';
    root.setAttribute('aria-label', `${item.title || 'Item'} stash workspace`);

    // ---- Toolbar ----------------------------------------------------------

    const toolbar = document.createElement('div');
    toolbar.className = 'plexistash-toolbar';

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn btn-secondary btn-sm';
    back.append(createIcon('arrow-left'));
    back.appendChild(document.createTextNode(' Back'));
    if (typeof onBack === 'function') back.addEventListener('click', onBack);
    toolbar.appendChild(back);

    const title = document.createElement('strong');
    title.className = 'plexistash-title';
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '2');
    title.textContent = item.title || 'Untitled item';
    toolbar.appendChild(title);

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'btn btn-secondary btn-sm plexistash-rename-btn';
    renameBtn.append(createIcon('pencil-simple'));
    renameBtn.appendChild(document.createTextNode(' Rename'));
    renameBtn.setAttribute('aria-label', 'Rename this item');
    renameBtn.addEventListener('click', () => beginRename(title, renameBtn));
    toolbar.appendChild(renameBtn);

    const spacer = document.createElement('span');
    spacer.className = 'plexistash-toolbar-spacer';
    toolbar.appendChild(spacer);

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'btn btn-secondary btn-sm';
    pinBtn.append(createIcon(item.pinned ? 'bookmark-simple-fill' : 'bookmark-simple'));
    pinBtn.appendChild(document.createTextNode(item.pinned ? ' Pinned' : ' Pin'));
    pinBtn.addEventListener('click', () => void togglePin(pinBtn));
    toolbar.appendChild(pinBtn);

    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'btn btn-secondary btn-sm';
    downloadBtn.append(createIcon('download-simple'));
    downloadBtn.appendChild(document.createTextNode(' Download'));
    downloadBtn.addEventListener('click', () => void downloadItem());
    toolbar.appendChild(downloadBtn);

    function syncDownloadVisibility() {
        // Only items backed by a real media object can be downloaded. Notes
        // and links have no bytes, so the button would otherwise always fail.
        const hasMedia = Boolean(state.item && state.item.media_object_id);
        downloadBtn.style.display = hasMedia ? '' : 'none';
    }

    const shareBtn = document.createElement('button');
    shareBtn.type = 'button';
    shareBtn.className = 'btn btn-secondary btn-sm';
    shareBtn.append(createIcon('share-network'));
    shareBtn.appendChild(document.createTextNode(' Share'));
    shareBtn.addEventListener('click', () => void openSharePanel());
    toolbar.appendChild(shareBtn);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-danger btn-sm';
    deleteBtn.append(createIcon('trash'));
    deleteBtn.appendChild(document.createTextNode(' Delete'));
    deleteBtn.addEventListener('click', () => void deleteItem());
    toolbar.appendChild(deleteBtn);

    root.appendChild(toolbar);

    // ---- Body -------------------------------------------------------------

    const body = document.createElement('div');
    body.className = 'plexistash-body';
    body.innerHTML = `
        <div class="plexistash-status" role="status" aria-live="polite"></div>
        <div class="plexistash-preview hidden"></div>
        <div class="plexistash-fields">
            <div class="plexistash-field">
                <span class="plexistash-field-label">Type</span>
                <span class="plexistash-field-value" data-field="type"></span>
            </div>
            <div class="plexistash-field">
                <span class="plexistash-field-label">Scope</span>
                <span class="plexistash-field-value" data-field="scope"></span>
            </div>
            <div class="plexistash-field">
                <span class="plexistash-field-label">Description</span>
                <textarea class="form-input plexistash-description" rows="3" aria-label="Description"></textarea>
            </div>
            <div class="plexistash-field">
                <span class="plexistash-field-label">Tags</span>
                <input type="text" class="form-input plexistash-tags" aria-label="Tags (comma separated)" placeholder="tag1, tag2" />
            </div>
            <div class="plexistash-field">
                <span class="plexistash-field-label">Collection</span>
                <select class="form-input plexistash-collection" aria-label="Collection"></select>
            </div>
            <div class="plexistash-field plexistash-field-note hidden">
                <span class="plexistash-field-label">Note content</span>
                <textarea class="form-input plexistash-note-content" rows="6" aria-label="Note content"></textarea>
            </div>
            <div class="plexistash-field plexistash-field-link hidden">
                <span class="plexistash-field-label">Link</span>
                <a class="plexistash-link-value" target="_blank" rel="noopener noreferrer"></a>
            </div>
            <div class="plexistash-field plexistash-field-file hidden">
                <span class="plexistash-field-label">File</span>
                <span class="plexistash-file-value"></span>
            </div>
        </div>
        <div class="plexistash-save-row">
            <button type="button" class="btn btn-primary btn-sm plexistash-save">Save changes</button>
        </div>
        <div class="plexistash-section">
            <div class="plexistash-section-heading"><strong>Versions</strong><span class="plexistash-versions-status" role="status"></span><button type="button" class="btn btn-secondary btn-sm plexistash-version-upload">Upload version</button></div>
            <div class="plexistash-versions"></div>
        </div>
    `;
    root.appendChild(body);

    container.appendChild(root);

    const $ = (selector) => root.querySelector(selector);
    const statusEl = $('.plexistash-status');

    async function populateCollections() {
        const select = $('.plexistash-collection');
        if (!select) return;
        select.innerHTML = '<option value="">— No collection —</option>';
        try {
            const result = await getStashCollections();
            const list = Array.isArray(result?.items) ? result.items : [];
            for (const collection of list) {
                const option = document.createElement('option');
                option.value = String(collection.id);
                option.textContent = collection.name;
                select.appendChild(option);
            }
        } catch {
            /* collections are optional */
        }
        const current = state.item?.collection_id;
        if (current) select.value = String(current);
    }

    function setStatus(message, kind = '') {
        if (!statusEl) return;
        statusEl.textContent = message || '';
        statusEl.className = `plexistash-status${kind ? ` is-${kind}` : ''}`;
    }

    function setBusy(busy, message = '') {
        state.busy = busy;
        if (busy) setStatus(message || 'Working...');
    }

    /** Swap the toolbar title for an inline editor, then persist a new name. */
    function beginRename(titleEl, buttonEl) {
        if (state.busy) return;
        const previous = state.item.title || '';
        titleEl.classList.add('hidden');
        buttonEl.classList.add('hidden');
        const editor = createInlineRename({
            value: previous,
            label: 'Item name',
            onCancel: () => {
                editor.remove();
                titleEl.classList.remove('hidden');
                buttonEl.classList.remove('hidden');
                titleEl.focus?.();
            },
            onCommit: async (name) => {
                if (name === previous) {
                    editor.remove();
                    titleEl.classList.remove('hidden');
                    buttonEl.classList.remove('hidden');
                    return;
                }
                setBusy(true, 'Renaming...');
                const result = await updateStashItem(state.itemId, { title: name });
                setBusy(false);
                const updated = result?.item || result?.data || result;
                if (result?.error || !updated?.id) {
                    window.showToast(`Could not rename: ${result?.error?.message || 'request failed'}`, 'error');
                    editor.remove();
                    titleEl.classList.remove('hidden');
                    buttonEl.classList.remove('hidden');
                    return;
                }
                state.item = updated;
                titleEl.textContent = state.item.title || 'Untitled item';
                root.setAttribute('aria-label', `${state.item.title || 'Item'} stash workspace`);
                editor.remove();
                titleEl.classList.remove('hidden');
                buttonEl.classList.remove('hidden');
                window.showToast('Renamed', 'success');
                setStatus('');
            },
        });
        toolbar.insertBefore(editor, renameBtn.nextSibling);
    }

    // ---- Render -----------------------------------------------------------

    function renderFields() {
        const current = state.item;
        $('[data-field="type"]').textContent = current.item_type || 'item';
        $('[data-field="scope"]').textContent = current.scope === 'server'
            ? `Server${current.server_id ? ` #${current.server_id}` : ''}`
            : 'Personal';
        $('.plexistash-description').value = current.description || '';
        $('.plexistash-tags').value = Array.isArray(current.tags) ? current.tags.join(', ') : '';
        void populateCollections();

        const metadata = current.metadata && typeof current.metadata === 'object' ? current.metadata : {};
        const isNote = current.item_type === 'note';
        const isLink = current.item_type === 'link';
        const isFile = current.item_type === 'file' || current.item_type === 'shortcut';

        $('.plexistash-field-note').classList.toggle('hidden', !isNote);
        $('.plexistash-field-link').classList.toggle('hidden', !isLink);
        $('.plexistash-field-file').classList.toggle('hidden', !isFile);

        if (isNote) {
            $('.plexistash-note-content').value = metadata.content || '';
        }
        if (isLink) {
            const url = metadata.url || current.description || '';
            const linkEl = $('.plexistash-link-value');
            linkEl.href = safeHttpUrl(url) || '#';
            linkEl.textContent = url || 'No URL';
            linkEl.setAttribute('aria-label', `${url || 'No URL'} (opens in a new tab)`);
        }
        if (isFile) {
            const size = Number(metadata.size || current.metadata?.size || 0);
            const type = metadata.content_type || 'file';
            $('.plexistash-file-value').textContent =
                `${type}${size ? ` · ${formatBytes(size)}` : ''}`;
        }
    }

    function formatBytes(bytes) {
        const value = Number(bytes) || 0;
        if (value < 1024) return `${value} B`;
        if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
        return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    }

    function renderVersions(versions) {
        const listEl = $('.plexistash-versions');
        const statusElV = $('.plexistash-versions-status');
        listEl.innerHTML = '';
        if (!Array.isArray(versions) || !versions.length) {
            statusElV.textContent = 'No versions yet';
            listEl.appendChild(renderStashEmptyState({
                variant: 'no-versions',
                context: 'Versions you upload become restore points for this item.',
                onAction: () => void uploadNewVersion(),
            }));
            return;
        }
        statusElV.textContent = `${versions.length} version${versions.length === 1 ? '' : 's'}`;
        const history = createVersionHistory({
            versions,
            currentVersionId: state.item?.current_version_id,
            onRestore: (version) => void restoreVersion(version),
            onQuickRestore: (version) => void restoreVersion(version),
            onCompare: (a, b) => showVersionCompare(a, b),
        });
        listEl.appendChild(history);
    }

    function showVersionCompare(a, b) {
        const panel = document.createElement('div');
        panel.className = 'plexistash-panel plexistash-compare-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        const compareTitleId = `plexistash-compare-title-${++comparePanelTitleSeq}`;
        // Name the dialog from its visible title rather than a detached
        // aria-label, and expose that title as a real level-2 heading so
        // screen reader heading navigation can reach it.
        panel.setAttribute('aria-labelledby', compareTitleId);
        panel.innerHTML = `
            <div class="plexistash-panel-head">
                <strong id="${compareTitleId}" role="heading" aria-level="2">Compare versions</strong>
                <button type="button" class="icon-btn plexistash-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexistash-panel-body"></div>
        `;
        const releaseTrap = attachFocusTrap(panel);
        let restoreInert = () => {};
        panel.querySelector('.plexistash-panel-close').addEventListener('click', () => {
            releaseTrap();
            restoreInert();
            panel.remove();
        });
        panel.querySelector('.plexistash-panel-body').appendChild(renderVersionCompare({
            before: a,
            after: b,
            beforeLabel: `Version ${a.id}`,
            afterLabel: `Version ${b.id}`,
        }));
        root.appendChild(panel);
        restoreInert = inertDialogSiblings(panel);
        focusFirst(panel);
    }

    async function restoreVersion(version) {
        if (state.busy) return;
        setBusy(true, 'Restoring version...');
        // Server-authoritative and auditable: create a new version that points
        // back at the older media object. The current version stays in history,
        // so the operation is reversible rather than destructive.
        const result = await createStashVersion(state.itemId, {
            media_object_id: String(version.media_object_id ?? ''),
            content_type: version.content_type || state.item?.metadata?.content_type || 'application/octet-stream',
            size_bytes: Number(version.size_bytes) || 0,
            restored_from: version.id,
        });
        setBusy(false);
        if (result?.error) {
            window.showToast(`Could not restore version: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast('Version restored', 'success');
        render();
    }

    // ---- Actions ----------------------------------------------------------

    async function togglePin(button) {
        if (state.busy) return;
        setBusy(true, 'Updating pin...');
        const result = await pinStashItem(state.itemId, !state.item.pinned);
        setBusy(false);
        if (result?.error) {
            window.showToast(`Could not update pin: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        const updated = result?.item || result?.data || result;
        if (updated && updated.id) state.item = updated;
        else state.item = { ...state.item, pinned: !state.item.pinned };
        button.innerHTML = '';
        button.append(
            createIcon(state.item.pinned ? 'bookmark-simple-fill' : 'bookmark-simple'),
            document.createTextNode(state.item.pinned ? ' Pinned' : ' Pin'),
        );
        window.showToast(state.item.pinned ? 'Pinned' : 'Unpinned', 'success');
        setStatus('');
    }

    async function saveChanges() {
        if (state.busy) return;
        const description = $('.plexistash-description').value.trim();
        const tags = $('.plexistash-tags').value
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean);
        const body = { description: description || null, tags };
        const collectionValue = $('.plexistash-collection')?.value || null;
        body.collection_id = collectionValue ? String(collectionValue) : null;
        if (state.item.item_type === 'note') {
            const content = $('.plexistash-note-content').value;
            body.metadata = {
                ...(state.item.metadata && typeof state.item.metadata === 'object' ? state.item.metadata : {}),
                content,
            };
        }
        setBusy(true, 'Saving...');
        const result = await updateStashItem(state.itemId, body);
        setBusy(false);
        if (result?.error) {
            window.showToast(`Could not save: ${result.error.message || 'request failed'}`, 'error');
            setStatus(result.error.message || 'Save failed', 'error');
            return;
        }
        const updated = result?.item || result?.data || result;
        if (updated && updated.id) state.item = updated;
        renderFields();
        window.showToast('Saved', 'success');
        setStatus('');
    }

    async function downloadItem() {
        if (state.busy) return;
        setBusy(true, 'Requesting download...');
        const ticket = await createStashDownloadTicket(state.itemId);
        if (ticket?.error) {
            setBusy(false);
            window.showToast(`Could not create download: ${ticket.error.message || 'request failed'}`, 'error');
            return;
        }
        const redeemed = await redeemStashDownloadTicket(ticket.ticket || ticket.data?.ticket);
        setBusy(false);
        if (redeemed?.error) {
            window.showToast(`Download denied: ${redeemed.error.message || 'request failed'}`, 'error');
            return;
        }
        const mediaUrl = safeHttpUrl(redeemed.media_url || redeemed.data?.media_url);
        if (!mediaUrl) {
            window.showToast('No downloadable content for this item', 'info');
            return;
        }
        const anchor = document.createElement('a');
        anchor.href = mediaUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setStatus('');
    }

    async function downloadVersion(version) {
        if (state.busy) return;
        setBusy(true, 'Requesting version download...');
        const ticket = await createStashDownloadTicket(state.itemId, version.id);
        if (ticket?.error) {
            setBusy(false);
            window.showToast(`Could not create download: ${ticket.error.message || 'request failed'}`, 'error');
            return;
        }
        const redeemed = await redeemStashDownloadTicket(ticket.ticket || ticket.data?.ticket);
        setBusy(false);
        if (redeemed?.error) {
            window.showToast(`Download denied: ${redeemed.error.message || 'request failed'}`, 'error');
            return;
        }
        const mediaUrl = safeHttpUrl(redeemed.media_url || redeemed.data?.media_url);
        if (!mediaUrl) {
            window.showToast('No downloadable content for this version', 'info');
            return;
        }
        const anchor = document.createElement('a');
        anchor.href = mediaUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setStatus('');
    }

    function deleteItem() {
        if (state.busy) return;
        // Non-destructive flow: the in-app dialog explains the item moves to
        // trash and stays restorable, instead of a blocking native confirm.
        openDeleteDialog({
            itemName: state.item.title || 'this item',
            detail: 'You can undo this from the app home while the item is in trash.',
            onConfirm: () => void performDelete(),
        });
    }

    async function performDelete() {
        if (state.busy) return;
        setBusy(true, 'Moving to trash...');
        const result = await deleteStashItem(state.itemId);
        setBusy(false);
        if (result?.error) {
            window.showToast(`Could not move to trash: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast('Moved to trash — restorable from the app home', 'success');
        if (typeof onBack === 'function') onBack();
    }

    async function openSharePanel() {
        const instanceKey = ++sharePanelTitleSeq;
        const ids = sharePanelIds(instanceKey);
        const shareTitleId = ids.title;
        const panel = document.createElement('div');
        panel.className = 'plexistash-panel plexistash-share-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-label', 'Share item');
        panel.setAttribute('aria-labelledby', shareTitleId);
        panel.innerHTML = `
            <div class="plexistash-panel-head">
                <strong id="${shareTitleId}" role="heading" aria-level="2">Share “${escapeHtmlText(state.item.title || 'item')}”</strong>
                <button type="button" class="icon-btn plexistash-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexistash-panel-body"></div>
        `;
        const previouslyFocused = document.activeElement;
        let restoreInert = () => {};
        function closeSharePanel() {
            detachTrap();
            restoreInert();
            panel.remove();
            if (previouslyFocused && document.contains(previouslyFocused)) {
                previouslyFocused.focus?.();
            }
        }
        const close = panel.querySelector('.plexistash-panel-close');
        close.addEventListener('click', closeSharePanel);
        // The permission matrix and link settings are only usable if keyboard
        // focus cannot wander into the workspace behind the dialog.
        const detachTrap = attachFocusTrap(panel, { onEscape: closeSharePanel });
        root.appendChild(panel);
        restoreInert = inertDialogSiblings(panel);
        focusFirst(panel);
        const body = panel.querySelector('.plexistash-panel-body');
        void renderShareBody(body, ids);
    }

    async function renderShareBody(body, ids) {
        // Rebuilding the panel body detaches whatever held focus inside it
        // (a Revoke button after a revoke, Grant access after a grant, or
        // the search field when another row was operated) and dumps focus
        // on <body>. Snapshot its kind/slot before the rebuild and restore
        // it onto the rebuilt successor below; focus outside the body
        // (e.g. the close button on first open) is left untouched.
        const focusBefore = (() => {
            const active = document.activeElement;
            if (!active || !body.contains(active)) return null;
            if (active.id === ids.search) return { kind: 'search' };
            if (active.classList?.contains('plexistash-share-perms')) return { kind: 'perms' };
            const revokes = body.querySelectorAll('.plexistash-share-list .plexistash-share button');
            const slot = Array.prototype.indexOf.call(revokes, active);
            if (slot >= 0) return { kind: 'revoke', slot };
            if (active.closest?.('.plexistash-share-searchrow')) return { kind: 'search' };
            return null;
        })();
        body.innerHTML = '';

        // ---- "Shared with" section ----------------------------------------
        const sharedSection = document.createElement('div');
        sharedSection.className = 'plexistash-share-section plexistash-share-shared';

        const sharedHeading = document.createElement('strong');
        sharedHeading.className = 'plexistash-share-heading';
        sharedHeading.textContent = 'Shared with';
        sharedSection.appendChild(sharedHeading);

        const sharedStatus = document.createElement('div');
        sharedStatus.className = 'plexistash-share-status';
        sharedStatus.setAttribute('role', 'status');
        sharedStatus.textContent = 'Loading…';
        sharedSection.appendChild(sharedStatus);
        body.appendChild(sharedSection);

        // ---- Add-people section -------------------------------------------
        const addSection = document.createElement('div');
        addSection.className = 'plexistash-share-section plexistash-share-add';

        const addHeading = document.createElement('strong');
        addHeading.className = 'plexistash-share-heading';
        addHeading.textContent = 'Add people';
        addSection.appendChild(addHeading);

        const pickerState = { selected: null };
        // Shared suite debounce gate (suite/shared/search.js) instead of an
        // ad-hoc setTimeout — one debounce implementation across surfaces.
        const userSearchGate = createDebounceGate();
        let userSearchSeq = 0;

        const searchRow = document.createElement('div');
        searchRow.className = 'plexistash-share-searchrow';
        const searchInput = document.createElement('input');
        searchInput.id = ids.search;
        searchInput.type = 'text';
        searchInput.className = 'form-input';
        searchInput.placeholder = 'Search users by name or username…';
        searchInput.setAttribute('aria-label', 'Search users to share with');
        // Focus stays in the search field while results are shown, so the field
        // owns the combobox role and drives the result listbox (same contract as
        // the other autocomplete surfaces).
        searchInput.setAttribute('role', 'combobox');
        searchInput.setAttribute('aria-autocomplete', 'list');
        searchInput.setAttribute('aria-expanded', 'false');
        searchInput.autocomplete = 'off';
        const perms = document.createElement('select');
        perms.className = 'form-input plexistash-share-perms';
        perms.setAttribute('aria-label', 'Permission');
        ['view_metadata', 'preview', 'download', 'edit'].forEach((permission) => {
            const option = document.createElement('option');
            option.value = permission;
            option.textContent = permission.replace(/_/g, ' ');
            perms.appendChild(option);
        });
        const grantBtn = document.createElement('button');
        grantBtn.type = 'button';
        grantBtn.className = 'btn btn-primary btn-sm';
        grantBtn.textContent = 'Grant access';
        searchRow.append(searchInput, perms, grantBtn);
        addSection.appendChild(searchRow);
        const searchError = document.createElement('div');
        searchError.id = ids.error;
        addSection.appendChild(searchError);

        const resultsEl = document.createElement('ul');
        resultsEl.id = ids.results;
        resultsEl.className = 'plexistash-share-results hidden';
        resultsEl.setAttribute('role', 'listbox');
        resultsEl.setAttribute('aria-label', 'User search results');
        searchInput.setAttribute('aria-controls', ids.results);
        addSection.appendChild(resultsEl);

        const selectedChip = document.createElement('div');
        selectedChip.className = 'plexistash-share-selected hidden';
        addSection.appendChild(selectedChip);

        const note = document.createElement('p');
        note.className = 'plexistash-share-note';
        note.textContent =
            'People you add receive the selected permission on this item only. '
            + 'You can revoke access at any time from the list above.';
        addSection.appendChild(note);

        function setSelected(user) {
            clearFieldError(ids.search, ids.error);
            pickerState.selected = user;
            resultsEl.classList.add('hidden');
            resultsEl.innerHTML = '';
            searchInput.setAttribute('aria-expanded', 'false');
            if (!user) {
                selectedChip.classList.add('hidden');
                return;
            }
            selectedChip.innerHTML = '';
            const chip = document.createElement('span');
            chip.className = 'plexistash-share-chip';
            chip.append(createIcon('user-circle'));
            chip.appendChild(document.createTextNode(` ${user.username}`));
            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'icon-btn';
            removeBtn.setAttribute('aria-label', `Remove ${user.username} selection`);
            removeBtn.textContent = '×';
            removeBtn.addEventListener('click', () => {
                pickerState.selected = null;
                setSelected(null);
                searchInput.focus();
            });
            chip.appendChild(removeBtn);
            selectedChip.innerHTML = '';
            selectedChip.appendChild(chip);
            selectedChip.classList.remove('hidden');
        }

        // A failed user search must be recoverable, and the picker must
        // announce that a request is in flight. Keep both concerns local to
        // this share-dropdown so no other search surface changes.
        function setUserSearchBusy(busy) {
            const value = String(Boolean(busy));
            resultsEl.setAttribute('aria-busy', value);
            searchInput.setAttribute('aria-busy', value);
        }

        function showUserSearchFailure(query) {
            // Clearing the list detaches a focused option (or the retry
            // button itself after a click), dumping focus on <body>; park
            // it on the combobox search field that owns the listbox.
            const hadListFocus = resultsEl.contains(document.activeElement);
            resultsEl.innerHTML = '';
            const failed = document.createElement('li');
            failed.className = 'plexistash-share-result-empty';
            failed.textContent = 'User search failed. Try again.';
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'btn btn-sm plexistash-share-result-retry';
            retry.setAttribute('aria-label', 'Retry user search');
            retry.textContent = 'Retry';
            retry.addEventListener('click', () => {
                // Search dedup caches settled {error} bodies for ~2s; drop
                // that entry so the retry actually re-issues the request.
                invalidateSearchCache();
                void runSearch(query);
            });
            failed.appendChild(retry);
            resultsEl.appendChild(failed);
            resultsEl.classList.remove('hidden');
            searchInput.setAttribute('aria-expanded', 'false');
            setUserSearchBusy(false);
            if (hadListFocus) searchInput.focus?.();
        }

        async function runSearch(query) {
            if (!query || query.length < 2) return;
            setUserSearchBusy(true);
            try {
                const result = await searchUsersGlobal(query, { limit: 8 });
                const users = extractSearchUsers(result);
// The server caps this search; report the full result count when it is
// supplied, otherwise the mounted rows are the whole set.
const total = Number(result?.total ?? result?.count ?? result?.pagination?.total) || users.length;
                // The landing rebuild below replaces every option node, so
                // an option the user Tabbed/arrowed onto during the
                // debounce/flight window would be detached and focus dumped
                // on <body>. Capture its stable user id first and restore
                // or park below; focus outside the list is never touched.
                const activeBeforeLanding = document.activeElement;
                const hadListFocus = !!activeBeforeLanding
                    && activeBeforeLanding !== resultsEl
                    && resultsEl.contains(activeBeforeLanding);
                const focusedUserId = hadListFocus
                    ? (activeBeforeLanding.dataset?.userId ?? null)
                    : null;
                resultsEl.innerHTML = '';
                if (!users.length) {
                    if (result?.error) {
                        showUserSearchFailure(query);
                        if (hadListFocus) searchInput.focus?.();
                        return;
                    }
                    const none = document.createElement('li');
                    none.className = 'plexistash-share-result-empty';
                    // This global user-search result list is a combobox listbox;
                    // the no-match row is repainted on every keystroke but was
                    // only shown visually. Live-region semantics at the paint
                    // path make the outcome announced instead of silent.
                    none.setAttribute('role', 'status');
                    none.setAttribute('aria-live', 'polite');
                    none.setAttribute('aria-atomic', 'true');
                    none.textContent = 'No matching users found.';
                    resultsEl.appendChild(none);
                    resultsEl.classList.remove('hidden');
                    searchInput.setAttribute('aria-expanded', 'false');
                    setUserSearchBusy(false);
                    if (hadListFocus) searchInput.focus?.();
                    return;
                }
                for (const user of users) {
                    const entry = document.createElement('li');
                    entry.className = 'plexistash-share-result';
                    entry.setAttribute('role', 'option');
entry.setAttribute('aria-setsize', String(total));
entry.setAttribute('aria-posinset', String(users.indexOf(user) + 1));
                    // The chosen user is shown as a chip outside the listbox,
                    // so mirror the picker's selection state onto each option
                    // as aria-selected; otherwise the listbox announces no
                    // selection state at all.
                    entry.dataset.userId = String(user.id);
                    entry.setAttribute('aria-selected', String(Boolean(
                        pickerState.selected
                        && String(pickerState.selected.id) === String(user.id)
                    )));
                    // Roving tabindex: exactly one option stays in the tab order.
entry.tabIndex = users.indexOf(user) === 0 ? 0 : -1;
                    const avatarIcon = createIcon('user-circle');
                    const label = document.createElement('span');
                    label.textContent = user.display_name && user.display_name !== user.username
                        ? `${user.display_name} (@${user.username})`
                        : `@${user.username}`;
                    const idBadge = document.createElement('span');
                    idBadge.className = 'plexistash-share-result-id';
                    idBadge.textContent = String(user.id);
                    entry.append(avatarIcon, label, idBadge);
                    const pick = () => {
                        // setSelected() clears the results list, detaching
                        // a keyboard-focused option and dumping focus on
                        // <body>; return it to the combobox search field
                        // that owns the listbox. An unfocused pick (e.g.
                        // the user was on the permission select) steals
                        // nothing.
                        const hadFocus = document.activeElement === entry
                            || entry.contains(document.activeElement);
                        setSelected(user);
                        searchInput.value = '';
                        if (hadFocus) searchInput.focus?.();
                    };
                    entry.addEventListener('click', pick);
                    entry.addEventListener('keydown', (event) => {
if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
event.preventDefault();
const siblings = [...resultsEl.querySelectorAll('.plexistash-share-result')];
const at = siblings.indexOf(entry);
const next = siblings[(at + (event.key === 'ArrowDown' ? 1 : -1) + siblings.length) % siblings.length];
siblings.forEach((node) => { node.tabIndex = node === next ? 0 : -1; });
next?.focus?.();
return;
}
if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            pick();
                        }
                    });
                    resultsEl.appendChild(entry);
                }
                resultsEl.classList.remove('hidden');
                searchInput.setAttribute('aria-expanded', 'true');
                setUserSearchBusy(false);
                if (hadListFocus) {
                    const restored = [...resultsEl.querySelectorAll('.plexistash-share-result')]
                        .find((node) => node.dataset.userId === focusedUserId);
                    if (restored) {
                        [...resultsEl.querySelectorAll('.plexistash-share-result')]
                            .forEach((node) => { node.tabIndex = node === restored ? 0 : -1; });
                        restored.focus?.();
                    } else {
                        searchInput.focus?.();
                    }
                }
            } catch {
                showUserSearchFailure(query);
            }
        }

        searchInput.addEventListener('input', () => {
            const query = searchInput.value.trim();
            if (query.length < 2) {
                userSearchGate.cancel();
                userSearchSeq += 1;
                // Collapsing hides the list; park a focused option's focus
                // on the owning search field instead of stranding it.
                if (resultsEl.contains(document.activeElement)) searchInput.focus?.();
                resultsEl.classList.add('hidden');
                resultsEl.innerHTML = '';
                searchInput.setAttribute('aria-expanded', 'false');
                setUserSearchBusy(false);
                return;
            }
            const seq = ++userSearchSeq;
            void userSearchGate.wait(300).then(() => {
                if (seq === userSearchSeq) void runSearch(query);
            });
        });

        searchInput.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            userSearchGate.cancel();
            userSearchSeq += 1;
            resultsEl.classList.add('hidden');
            resultsEl.innerHTML = '';
            searchInput.setAttribute('aria-expanded', 'false');
            setUserSearchBusy(false);
        });

        grantBtn.addEventListener('click', async () => {
            if (state.busy) return;
            const subject = pickerState.selected;
            if (!subject) {
                window.showToast('Search for and select a user first', 'warning');
                flagFieldError(
                    ids.search,
                    ids.error,
                    'Search for and select a user first',
                );
                return;
            }
            setBusy(true, 'Sharing...');
            const result = await grantStashItem(state.itemId, {
                subject_id: String(subject.id),
                permissions: [perms.value],
            });
            setBusy(false);
            if (result?.error) {
                window.showToast(`Could not share: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            window.showToast(`Shared with @${subject.username}`, 'success');
            setSelected(null);
            await renderShareBody(body, ids);
        });

        // ---- Share link + permission matrix --------------------------------
        const linkSection = document.createElement('div');
        linkSection.className = 'plexistash-share-section plexistash-share-link-section';
        const linkHeading = document.createElement('strong');
        linkHeading.className = 'plexistash-share-heading';
        linkHeading.textContent = 'Share by link';
        linkSection.appendChild(linkHeading);

        const matrix = renderPermissionMatrix(['preview']);
        linkSection.appendChild(matrix);
        const settings = renderShareSettings({});
        linkSection.appendChild(settings.element);

        const generateBtn = document.createElement('button');
        generateBtn.type = 'button';
        generateBtn.className = 'btn btn-primary btn-sm plexistash-share-generate';
        generateBtn.textContent = 'Generate link';
        linkSection.appendChild(generateBtn);
        const linkHost = document.createElement('div');
        linkHost.className = 'plexistash-share-link-host';
        linkSection.appendChild(linkHost);

        generateBtn.addEventListener('click', async () => {
            if (state.busy) return;
            setBusy(true, 'Creating link...');
            const { expiresIn, passwordRequired } = settings.settings();
            const linkResult = await createShareLink({
                itemId: state.itemId,
                permissions: readMatrixPermissions(matrix),
                expiresIn,
                passwordRequired,
                grant: grantStashItem,
            });
            setBusy(false);
            if (linkResult.error) {
                window.showToast(`Could not create link: ${linkResult.error}`, 'error');
                return;
            }
            linkHost.replaceChildren(renderShareLink(linkResult.url));
            window.showToast('Share link generated', 'success');
        });
        body.appendChild(linkSection);

        body.appendChild(addSection);

        function restoreShareFocus() {
            if (!focusBefore) return;
            // If the user deliberately moved focus somewhere still alive in
            // the dialog while grants loaded, do not steal it back.
            const activeNow = document.activeElement;
            if (activeNow && activeNow !== document.body && body.contains(activeNow)) return;
            if (focusBefore.kind === 'revoke') {
                const btns = body.querySelectorAll('.plexistash-share-list .plexistash-share button');
                const btn = btns[btns.length
                    ? Math.min(Math.max(focusBefore.slot, 0), btns.length - 1)
                    : -1];
                (btn || searchInput).focus?.();
            } else if (focusBefore.kind === 'perms') {
                perms.focus?.();
            } else {
                // Search field itself, or Grant access (whose picker is
                // cleared by the rebuild): land on the new search field.
                searchInput.focus?.();
            }
        }

        // ---- Load current grants ------------------------------------------
        const result = await getStashItem(state.itemId);
        sharedStatus.remove();
        const grants = Array.isArray(result?.grants)
            ? result.grants
            : (Array.isArray(result?.data?.grants) ? result.data.grants : []);
        if (!grants.length) {
            const none = document.createElement('p');
            none.className = 'plexistash-panel-note';
            none.textContent = 'Not shared with anyone yet.';
            sharedSection.appendChild(none);
            restoreShareFocus();
            return;
        }
        const list = document.createElement('ul');
        list.className = 'plexistash-share-list';
        grants.forEach((grant) => {
            const entry = document.createElement('li');
            entry.className = 'plexistash-share';
            const chip = document.createElement('span');
            chip.className = 'plexistash-share-chip';
            // The backend may or may not resolve subject_id to a username /
            // avatar yet; render whichever is available (defensive).
            const displayName = grant.username || grant.subject_id;
            // Reject javascript:/data: (including script-capable SVG) avatar
            // URLs; only http(s) or base64 raster data images may reach .src.
            const avatarUrl = safeAvatarUrl(grant.avatar_url);
            if (avatarUrl) {
                const avatar = document.createElement('img');
                avatar.className = 'plexistash-share-avatar';
                avatar.src = avatarUrl;
                avatar.alt = (grant.username || `User ${grant.subject_id}`) + ' avatar';
                avatar.referrerPolicy = 'no-referrer';
                chip.appendChild(avatar);
            } else {
                chip.append(createIcon('user-circle'));
            }
            const who = document.createElement('span');
            who.textContent = grant.username ? ` @${grant.username}` : ` User ${grant.subject_id}`;
            who.title = String(displayName ?? '');
            const what = document.createElement('span');
            what.className = 'plexistash-share-permslabel';
            what.textContent =
                `${(grant.permissions || []).join(', ') || 'access'}` +
                `${grant.expires_at ? ` · expires ${formatStashGrantExpiry(grant.expires_at)}` : ''}`;
            chip.append(who, what);
            const revoke = document.createElement('button');
            revoke.type = 'button';
            revoke.className = 'btn btn-danger btn-sm';
            revoke.textContent = 'Revoke';
            revoke.addEventListener('click', async () => {
                if (state.busy) return;
                const resultRevoke = await revokeStashGrant(grant.id);
                if (resultRevoke?.error) {
                    window.showToast(`Could not revoke: ${resultRevoke.error.message || 'request failed'}`, 'error');
                    return;
                }
                window.showToast('Grant revoked', 'success');
                await renderShareBody(body, ids);
            });
            entry.append(chip, revoke);
            list.appendChild(entry);
        });
        sharedSection.appendChild(list);
        restoreShareFocus();
    }

    // ---- Bootstrap --------------------------------------------------------

    function render() {
        renderFields();
        renderPreview();
        syncDownloadVisibility();
        const versionsEl = $('.plexistash-versions');
        versionsEl.innerHTML = window.renderSpinner('sm', 'sweep');
        void getStashVersions(state.itemId).then((result) => {
            if (state.disposed) return;
            const versions = result?.error ? [] : (Array.isArray(result.items) ? result.items : []);
            renderVersions(versions);
        });
    }

    async function uploadNewVersion() {
        if (state.busy) return;
        const input = document.createElement('input');
        input.type = 'file';
        input.addEventListener('change', async () => {
            const file = input.files?.[0];
            if (!file) return;
            setBusy(true, 'Uploading version...');
            try {
                const bytes = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(new Uint8Array(reader.result));
                    reader.onerror = () => reject(reader.error);
                    reader.readAsArrayBuffer(file);
                });
                let binary = '';
                const chunk = 0x8000;
                for (let i = 0; i < bytes.length; i += chunk) {
                    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
                }
                const media = await uploadStashFile({
                    title: `${state.item.title} (version)`,
                    filename: file.name,
                    content: btoa(binary),
                    content_type: file.type || 'application/octet-stream',
                    scope: state.item.scope || 'personal',
                });
                if (media?.error) {
                    window.showToast(`Could not upload version: ${media.error.message || 'request failed'}`, 'error');
                    return;
                }
                const mediaObjectId = media?.media_object_id || media?.item?.media_object_id;
                if (!mediaObjectId) {
                    window.showToast('Could not resolve uploaded version', 'error');
                    return;
                }
                const version = await createStashVersion(state.itemId, {
                    media_object_id: String(mediaObjectId),
                    content_type: file.type || 'application/octet-stream',
                    size_bytes: bytes.length,
                });
                if (version?.error) {
                    window.showToast(`Could not save version: ${version.error.message || 'request failed'}`, 'error');
                    return;
                }
                window.showToast('Version uploaded', 'success');
                const refreshed = await getStashItem(state.itemId);
                if (!refreshed?.error && refreshed?.id) state.item = refreshed;
                render();
            } catch (error) {
                window.showToast(`Version upload failed: ${error.message || 'request failed'}`, 'error');
            } finally {
                setBusy(false);
                setStatus('');
            }
        });
        input.click();
    }

    // Safe, permission-checked inline preview (images, video/audio players,
    // PDF embed, text/code snippets) via a short-lived download ticket.
    async function renderPreview() {
        const previewEl = $('.plexistash-preview');
        if (!previewEl) return;
        previewEl.classList.add('hidden');
        previewEl.innerHTML = '';
        const node = await renderStashItemPreview(state.item, {
            createTicket: createStashDownloadTicket,
            redeemTicket: redeemStashDownloadTicket,
        });
        if (!node || state.disposed) return;
        previewEl.innerHTML = '';
        previewEl.appendChild(node);
        previewEl.classList.remove('hidden');
    }

    $('.plexistash-save').addEventListener('click', () => void saveChanges());
    $('.plexistash-version-upload').addEventListener('click', () => void uploadNewVersion());
    render();

    // ---- Teardown ---------------------------------------------------------

    return {
        dispose() {
            state.disposed = true;
            root.remove();
        },
    };
}

function createIcon(name) {
    const icon = document.createElement('i');
    icon.className = `ph ph-${String(name || 'file').replace(/^ph-/, '')}`;
    icon.setAttribute('aria-hidden', 'true');
    return icon;
}

function escapeHtmlText(text) {
    // Use the statically imported escaper, never the mutable `window.escapeHtml`
    // bridge (which also fails to escape single quotes). A clobbered or missing
    // bridge must not downgrade escaping of the share-panel title.
    return escapeHtml(text == null ? '' : text);
}

/**
 * Normalize the possible user-search response shapes into
 * ``{id, username, display_name}`` entries. The global search endpoint has no
 * documented stable envelope, so every reasonable key is tolerated.
 * @param {*} result ApiResponse from searchUsersGlobal (or a plain array).
 * @returns {Array<{id: string|number, username: string, display_name?: string}>}
 */
function extractSearchUsers(result) {
    const raw = Array.isArray(result)
        ? result
        : (result?.items || result?.results || result?.users || result?.data?.items || result?.data?.users || []);
    if (!Array.isArray(raw)) return [];
    const users = [];
    for (const user of raw) {
        if (!user || typeof user !== 'object') continue;
        const id = user.id ?? user.user_id ?? user.userId;
        if (id === undefined || id === null || id === '') continue;
        const username = String(user.username || user.name || '').trim() || `User ${id}`;
        const displayName = String(user.display_name || user.full_name || '').trim();
        users.push({ id, username, display_name: displayName });
    }
    return users;
}
