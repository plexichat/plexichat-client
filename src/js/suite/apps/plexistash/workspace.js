/**
 * PlexiStash workspace — the Drive-like item surface.
 *
 * Renders a single Stash item (file / link / note / shortcut): metadata,
 * tags, note editing, version history, sharing (grants), and a permission-
 * checked download flow built on short-lived one-time tickets. File bytes
 * always go through the media API and the download-ticket endpoints; this
 * module never treats item cards or routes as authorization.
 */

import { renderSpinner } from '../../../ui/loading.js';
import {
    createStashDownloadTicket,
    deleteStashItem,
    getStashItem,
    getStashVersions,
    grantStashItem,
    pinStashItem,
    redeemStashDownloadTicket,
    revokeStashGrant,
    updateStashItem,
} from '../../../api/stash.js';

export function mountStashWorkspace(container, item, { onBack } = {}) {
    if (!container || !item) return;

    const state = {
        item,
        itemId: item.id,
        versions: [],
        busy: false,
        disposed: false,
    };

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
    title.textContent = item.title || 'Untitled item';
    toolbar.appendChild(title);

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
            <div class="plexistash-section-heading"><strong>Versions</strong><span class="plexistash-versions-status" role="status"></span></div>
            <div class="plexistash-versions"></div>
        </div>
    `;
    root.appendChild(body);

    container.appendChild(root);

    const $ = (selector) => root.querySelector(selector);
    const statusEl = $('.plexistash-status');

    function setStatus(message, kind = '') {
        if (!statusEl) return;
        statusEl.textContent = message || '';
        statusEl.className = `plexistash-status${kind ? ` is-${kind}` : ''}`;
    }

    function setBusy(busy, message = '') {
        state.busy = busy;
        if (busy) setStatus(message || 'Working...');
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
        }
        if (isFile) {
            const size = Number(metadata.size || current.metadata?.size || 0);
            const type = metadata.content_type || 'file';
            $('.plexistash-file-value').textContent =
                `${type}${size ? ` · ${formatBytes(size)}` : ''}`;
        }
    }

    function safeHttpUrl(value) {
        try {
            const parsed = new URL(String(value || ''), window.location.origin);
            return /^https?:$/.test(parsed.protocol) ? parsed.href : null;
        } catch {
            return null;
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
            return;
        }
        statusElV.textContent = `${versions.length} version${versions.length === 1 ? '' : 's'}`;
        const list = document.createElement('ul');
        list.className = 'plexistash-version-list';
        versions.forEach((version) => {
            const entry = document.createElement('li');
            entry.className = 'plexistash-version';
            const meta = document.createElement('span');
            meta.textContent =
                `${version.content_type || 'file'}` +
                `${version.size_bytes != null ? ` · ${formatBytes(version.size_bytes)}` : ''}` +
                ` · ${new Date(Number(version.created_at)).toLocaleString()}`;
            const download = document.createElement('button');
            download.type = 'button';
            download.className = 'btn btn-secondary btn-sm';
            download.append(createIcon('download-simple'));
            download.appendChild(document.createTextNode(' Download'));
            download.addEventListener('click', () => void downloadVersion(version));
            entry.append(meta, download);
            list.appendChild(entry);
        });
        listEl.appendChild(list);
    }

    // ---- Actions ----------------------------------------------------------

    async function togglePin(button) {
        if (state.busy) return;
        setBusy(true, 'Updating pin...');
        const result = await pinStashItem(state.itemId, !state.item.pinned);
        setBusy(false);
        if (result?.error) {
            showToast(`Could not update pin: ${result.error.message || 'request failed'}`, 'error');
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
        showToast(state.item.pinned ? 'Pinned' : 'Unpinned', 'success');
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
            showToast(`Could not save: ${result.error.message || 'request failed'}`, 'error');
            setStatus(result.error.message || 'Save failed', 'error');
            return;
        }
        const updated = result?.item || result?.data || result;
        if (updated && updated.id) state.item = updated;
        renderFields();
        showToast('Saved', 'success');
        setStatus('');
    }

    async function downloadItem() {
        if (state.busy) return;
        setBusy(true, 'Requesting download...');
        const ticket = await createStashDownloadTicket(state.itemId);
        if (ticket?.error) {
            setBusy(false);
            showToast(`Could not create download: ${ticket.error.message || 'request failed'}`, 'error');
            return;
        }
        const redeemed = await redeemStashDownloadTicket(ticket.ticket || ticket.data?.ticket);
        setBusy(false);
        if (redeemed?.error) {
            showToast(`Download denied: ${redeemed.error.message || 'request failed'}`, 'error');
            return;
        }
        const mediaUrl = redeemed.media_url || redeemed.data?.media_url;
        if (!mediaUrl) {
            showToast('No downloadable content for this item', 'info');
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
            showToast(`Could not create download: ${ticket.error.message || 'request failed'}`, 'error');
            return;
        }
        const redeemed = await redeemStashDownloadTicket(ticket.ticket || ticket.data?.ticket);
        setBusy(false);
        if (redeemed?.error) {
            showToast(`Download denied: ${redeemed.error.message || 'request failed'}`, 'error');
            return;
        }
        const mediaUrl = redeemed.media_url || redeemed.data?.media_url;
        if (!mediaUrl) {
            showToast('No downloadable content for this version', 'info');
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

    async function deleteItem() {
        if (state.busy) return;
        if (!window.confirm('Delete this item? This can be restored from the app home if permitted.')) {
            return;
        }
        setBusy(true, 'Deleting...');
        const result = await deleteStashItem(state.itemId);
        setBusy(false);
        if (result?.error) {
            showToast(`Could not delete: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        showToast('Item deleted', 'success');
        if (typeof onBack === 'function') onBack();
    }

    async function openSharePanel() {
        const panel = document.createElement('div');
        panel.className = 'plexistash-panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Share item');
        panel.innerHTML = `
            <div class="plexistash-panel-head">
                <strong>Share “${escapeHtmlText(state.item.title || 'item')}”</strong>
                <button type="button" class="icon-btn plexistash-panel-close" aria-label="Close">×</button>
            </div>
            <div class="plexistash-panel-body"></div>
        `;
        const close = panel.querySelector('.plexistash-panel-close');
        close.addEventListener('click', () => panel.remove());
        root.appendChild(panel);
        const body = panel.querySelector('.plexistash-panel-body');
        void renderShareBody(body);
    }

    async function renderShareBody(body) {
        body.innerHTML = renderSpinner('md', 'sweep');
        const form = document.createElement('div');
        form.className = 'plexistash-share-form';
        const userId = document.createElement('input');
        userId.type = 'text';
        userId.className = 'form-input';
        userId.placeholder = 'User ID to share with';
        userId.setAttribute('aria-label', 'User ID');
        const perms = document.createElement('select');
        perms.className = 'form-input';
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
        grantBtn.textContent = 'Share';
        grantBtn.addEventListener('click', async () => {
            const subjectId = userId.value.trim();
            if (!subjectId) {
                showToast('Enter a user id', 'warning');
                return;
            }
            const result = await grantStashItem(state.itemId, {
                subject_id: subjectId,
                permissions: [perms.value],
            });
            if (result?.error) {
                showToast(`Could not share: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            showToast('Shared', 'success');
            await renderShareBody(body);
        });
        form.append(userId, perms, grantBtn);

        body.innerHTML = '';
        body.appendChild(form);

        const result = await getStashItem(state.itemId);
        const grants = Array.isArray(result?.grants) ? result.grants : [];
        if (!grants.length) {
            const none = document.createElement('p');
            none.className = 'plexistash-panel-note';
            none.textContent = 'Not shared yet.';
            body.appendChild(none);
            return;
        }
        const list = document.createElement('ul');
        list.className = 'plexistash-share-list';
        grants.forEach((grant) => {
            const entry = document.createElement('li');
            entry.className = 'plexistash-share';
            const meta = document.createElement('span');
            meta.textContent =
                `User ${grant.subject_id} · ${(grant.permissions || []).join(', ')}` +
                `${grant.expires_at ? ` · expires ${new Date(Number(grant.expires_at)).toLocaleString()}` : ''}`;
            const revoke = document.createElement('button');
            revoke.type = 'button';
            revoke.className = 'btn btn-danger btn-sm';
            revoke.textContent = 'Revoke';
            revoke.addEventListener('click', async () => {
                const resultRevoke = await revokeStashGrant(grant.id);
                if (resultRevoke?.error) {
                    showToast(`Could not revoke: ${resultRevoke.error.message || 'request failed'}`, 'error');
                    return;
                }
                showToast('Grant revoked', 'success');
                await renderShareBody(body);
            });
            entry.append(meta, revoke);
            list.appendChild(entry);
        });
        body.appendChild(list);
    }

    // ---- Bootstrap --------------------------------------------------------

    function render() {
        renderFields();
        const versionsEl = $('.plexistash-versions');
        versionsEl.innerHTML = renderSpinner('sm', 'sweep');
        void getStashVersions(state.itemId).then((result) => {
            if (state.disposed) return;
            const versions = result?.error ? [] : (Array.isArray(result.items) ? result.items : []);
            renderVersions(versions);
        });
    }

    $('.plexistash-save').addEventListener('click', () => void saveChanges());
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
    if (typeof window.escapeHtml === 'function') return window.escapeHtml(text);
    return String(text == null ? '' : text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showToast(message, kind) {
    if (typeof window.showToast === 'function') window.showToast(message, kind);
}
