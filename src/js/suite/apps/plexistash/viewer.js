/**
 * PlexiStash native file viewer.
 *
 * All file bytes are resolved through the existing one-time download-ticket
 * flow. Nothing is rendered from untrusted HTML: text-like files become
 * `<pre>` nodes, images become `<img>`, A/V use native media elements, and PDFs
 * use the browser's PDF viewer inside an `<embed>`. Notes and links are rendered
 * from text nodes and a protocol-checked anchor only.
 */

import {
    createStashDownloadTicket,
    redeemStashDownloadTicket,
} from '../../../api/stash.js';
import { renderStashItemPreview } from './preview.js';

function icon(name) {
    const node = document.createElement('i');
    const safe = String(name || 'file').replace(/^ph-/, '');
    node.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'file'}`;
    node.setAttribute('aria-hidden', 'true');
    return node;
}

function safeHref(value) {
    try {
        const url = new URL(String(value || ''), window.location.origin);
        return /^https?:$/.test(url.protocol) ? url.href : null;
    } catch {
        return null;
    }
}

function metaFor(item) {
    const metadata = item?.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const parts = [item?.item_type || 'file'];
    if (metadata.content_type) parts.push(String(metadata.content_type));
    if (Number(metadata.size) > 0) {
        const size = Number(metadata.size);
        parts.push(size < 1024 * 1024
            ? `${(size / 1024).toFixed(1)} KB`
            : `${(size / (1024 * 1024)).toFixed(1)} MB`);
    }
    return parts.join(' · ');
}

/** Resolve the signed media URL for a Stash item. */
export async function resolveStashMediaUrl(item) {
    if (!item?.id) return null;
    const ticket = await createStashDownloadTicket(item.id);
    if (ticket?.error) return null;
    const token = ticket?.ticket || ticket?.data?.ticket;
    if (!token) return null;
    const redeemed = await redeemStashDownloadTicket(token);
    if (redeemed?.error) return null;
    return safeHref(redeemed?.media_url || redeemed?.data?.media_url);
}

/** Download an item through a one-time ticket. */
export async function downloadStashItem(item) {
    const url = await resolveStashMediaUrl(item);
    if (!url) {
        window.showToast?.('No downloadable content for this item', 'info');
        return false;
    }
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.download = String(item.title || 'download');
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
}

function noteNode(item) {
    const metadata = item?.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const pre = document.createElement('pre');
    pre.className = 'plexistash-viewer-text';
    pre.textContent = String(metadata.content || 'This note is empty.');
    return pre;
}

function linkNode(item) {
    const metadata = item?.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const href = safeHref(metadata.url || item?.description);
    const wrap = document.createElement('div');
    wrap.className = 'plexistash-viewer-link';
    wrap.appendChild(icon('link'));
    if (href) {
        const anchor = document.createElement('a');
        anchor.href = href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = href;
        wrap.appendChild(anchor);
    } else {
        const missing = document.createElement('span');
        missing.textContent = 'No safe link is stored for this item.';
        wrap.appendChild(missing);
    }
    return wrap;
}

/**
 * Open the safe native preview dialog for a Stash item.
 *
 * @param {Object} item
 * @param {{onDetails?: Function}} [options]
 * @returns {{close: Function}}
 */
export function openStashViewer(item, { onDetails } = {}) {
    if (!item) return { close: () => {} };
    const overlay = document.createElement('div');
    overlay.className = 'plexistash-viewer-overlay';
    overlay.setAttribute('role', 'presentation');

    const dialog = document.createElement('div');
    dialog.className = 'plexistash-viewer';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', `Preview ${item.title || 'file'}`);

    const header = document.createElement('header');
    header.className = 'plexistash-viewer-head';
    const appIcon = icon(item.item_type === 'note' ? 'note' : item.item_type === 'link' ? 'link' : 'file');
    appIcon.classList.add('plexistash-viewer-appicon');
    const copy = document.createElement('div');
    copy.className = 'plexistash-viewer-copy';
    const title = document.createElement('strong');
    title.textContent = item.title || 'Untitled item';
    const meta = document.createElement('span');
    meta.textContent = metaFor(item);
    copy.append(title, meta);
    const actions = document.createElement('div');
    actions.className = 'plexistash-viewer-actions';

    const details = document.createElement('button');
    details.type = 'button';
    details.className = 'btn btn-secondary btn-sm';
    details.append(icon('info'), document.createTextNode(' Details'));
    details.addEventListener('click', () => {
        close();
        if (typeof onDetails === 'function') onDetails(item);
    });
    actions.appendChild(details);

    if (item.item_type === 'file' || item.item_type === 'shortcut') {
        const download = document.createElement('button');
        download.type = 'button';
        download.className = 'btn btn-secondary btn-sm';
        download.append(icon('download-simple'), document.createTextNode(' Download'));
        download.addEventListener('click', () => void downloadStashItem(item));
        actions.appendChild(download);
    }

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'icon-btn plexistash-viewer-close';
    closeButton.setAttribute('aria-label', 'Close preview');
    closeButton.appendChild(icon('x'));
    closeButton.addEventListener('click', () => close());
    actions.appendChild(closeButton);
    header.append(appIcon, copy, actions);

    const body = document.createElement('div');
    body.className = 'plexistash-viewer-body';

    dialog.append(header, body);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    function close() {
        document.removeEventListener('keydown', onKeydown, true);
        overlay.remove();
    }

    function onKeydown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
        }
    }

    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
    });
    document.addEventListener('keydown', onKeydown, true);
    closeButton.focus();

    if (item.item_type === 'note') {
        body.appendChild(noteNode(item));
        return { close };
    }
    if (item.item_type === 'link') {
        body.appendChild(linkNode(item));
        return { close };
    }

    body.innerHTML = window.renderSpinner?.('lg') || '<span class="plexistash-viewer-loading">Loading preview...</span>';
    void renderStashItemPreview(item, {
        createTicket: createStashDownloadTicket,
        redeemTicket: redeemStashDownloadTicket,
    }).then((preview) => {
        if (!document.contains(overlay)) return;
        body.replaceChildren();
        if (preview) {
            body.appendChild(preview);
            return;
        }
        const fallback = document.createElement('div');
        fallback.className = 'plexistash-viewer-fallback';
        fallback.appendChild(icon('file'));
        const message = document.createElement('strong');
        message.textContent = 'No inline preview for this file type';
        const detail = document.createElement('span');
        detail.textContent = 'Download it to open it in the application on your device.';
        fallback.append(message, detail);
        body.appendChild(fallback);
    }).catch(() => {
        if (!document.contains(overlay)) return;
        body.replaceChildren();
        const failed = document.createElement('div');
        failed.className = 'plexistash-viewer-fallback';
        failed.appendChild(icon('warning-circle'));
        const message = document.createElement('strong');
        message.textContent = 'Preview unavailable';
        failed.appendChild(message);
        body.appendChild(failed);
    });

    return { close };
}
