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
import { renderStashItemPreview, stashInlinePreviewKind } from './preview.js';
import { safeMediaUrl } from './media-url.js';
import { safeDownloadFilename } from '../../shared/download-filename.js';
import {
    createPreviewControls,
    createPreviewTransformer,
    resolvePreviewShortcut,
    toggleFullscreen,
} from './preview-controls.js';
import { isFullscreen, setFullscreenPressed } from './fullscreen-aria.js';
import { attachFocusTrap, captureFocusReturn } from './focus-trap.js';
import { createOverlayLayer } from '../../shared/overlay-stack.js';
import { inertDialogSiblings } from '../../../ui/dialog-inert.js';
import { isEditableTarget } from '../../../app/shortcut-guard.js';

// Opening a second file preview while the first is still resolving leaves two
// ticket round trips in flight. Track the newest load so a stale response can
// never clear the busy flag owned by the preview the user is now looking at.
let previewGeneration = 0;
let activePreviewStage = null;
let viewerTitleSeq = 0;

function icon(name) {
    const node = document.createElement('i');
    const safe = String(name || 'file').replace(/^ph-/, '');
    node.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'file'}`;
    node.setAttribute('aria-hidden', 'true');
    return node;
}

/**
 * Guard for the redeemed media URL and stored link URLs that reach DOM sinks
 * (`<a>.href`, and the media elements in preview.js). A bare `new URL()` +
 * protocol check is not enough: the WHATWG parser strips ASCII control chars
 * before resolving, so `"/\t/evil.example/x"` becomes the off-site authority
 * `"//evil.example/x"`, and a leading `//` or backslash pair is an authority
 * directly. Those shapes used to survive here even though the sibling preview
 * path (media-url.js::safeMediaUrl) rejects them, letting a hostile
 * `media_url` from the redemption response navigate a download/ link click to
 * an attacker origin. Delegate to the same canonical guard so every server
 * URL reaching a viewer sink is held to one standard.
 */
export function safeHref(value) {
    return safeMediaUrl(value);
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
    // A shared item's title is app data, not a path chosen by the user. Keep
    // directory/traversal segments, control chars and over-long names out of
    // the suggested filename.
    anchor.download = safeDownloadFilename(item.title, 'download');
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
        anchor.setAttribute('aria-label', `${href} (opens in a new tab)`);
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
export function openStashViewer(item, {
    onDetails,
    onNavigate,
    navigationIndex = 1,
    navigationTotal = 0,
} = {}) {
    if (!item) return { close: () => {} };
    let navIndex = navigationIndex;
    const restoreFocus = captureFocusReturn();
    const overlay = document.createElement('div');
    overlay.className = 'plexistash-viewer-overlay';
    overlay.setAttribute('role', 'presentation');

    const titleId = `plexistash-viewer-title-${++viewerTitleSeq}`;
    const dialog = document.createElement('div');
    dialog.className = 'plexistash-viewer';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.setAttribute('aria-label', `Preview ${item.title || 'file'}`);

    const header = document.createElement('header');
    header.className = 'plexistash-viewer-head';
    header.setAttribute('aria-label', 'File preview');
    const appIcon = icon(item.item_type === 'note' ? 'note' : item.item_type === 'link' ? 'link' : 'file');
    appIcon.classList.add('plexistash-viewer-appicon');
    const copy = document.createElement('div');
    copy.className = 'plexistash-viewer-copy';
    const title = document.createElement('strong');
    title.id = titleId;
    title.setAttribute('role', 'heading');
    title.setAttribute('aria-level', '2');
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

    // Only file-backed previews have a transformable media stage; notes and
    // links render plain text/anchors and do not get zoom/rotate controls.
    const isFile = item.item_type === 'file' || item.item_type === 'shortcut';
    let transformer = null;
    let controls = null;
    let fullscreenBtn = null;
    let stage = null;
    let clearBusy = () => {};
    if (isFile) {
        const generation = ++previewGeneration;

        stage = document.createElement('div');
        stage.className = 'plexistash-viewer-stage';
        // The preview is fetched over the network while the spinner is up.
        // Mark the shared stage busy so assistive tech does not read the
        // shimmer as settled content. A superseded stage is handed back to
        // the user as soon as a newer preview takes over.
        if (activePreviewStage && activePreviewStage !== stage && document.contains(activePreviewStage)) {
            activePreviewStage.setAttribute('aria-busy', 'false');
        }
        activePreviewStage = stage;
        stage.setAttribute('aria-busy', 'true');
        clearBusy = () => {
            // Only the load that still owns the stage may clear its flag.
            if (generation === previewGeneration) stage.setAttribute('aria-busy', 'false');
        };

        transformer = createPreviewTransformer(stage);
        const controlsWrap = document.createElement('div');
        controlsWrap.className = 'plexistash-viewer-controls-wrap';
        controls = createPreviewControls({
            onZoomIn: () => syncZoom(transformer.zoomIn().zoom),
            onZoomOut: () => syncZoom(transformer.zoomOut().zoom),
            onZoomReset: () => syncZoom(transformer.reset().zoom),
            onRotateLeft: () => transformer.rotateLeft(),
            onRotateRight: () => transformer.rotateRight(),
            onFullscreen: () => { void toggleFullscreen(body); syncFullscreen(); },
            onPrevious: () => navigate(-1),
            onNext: () => navigate(1),
            onSelect: (index) => {
                const target = Number(index);
                if (!Number.isFinite(target) || target === navIndex) return;
                navigate(target - navIndex);
                navIndex = target;
            },
        });
        fullscreenBtn = controls.element.querySelector('.plexistash-preview-ctrl-fullscreen');
        document.addEventListener('fullscreenchange', syncFullscreen);
        syncFullscreen();
        controls.setNavigation(navigationIndex, navigationTotal);
        controlsWrap.appendChild(controls.element);
        // The strip is the gallery's assistive-tech surface: focusable, named
        // thumbnails with an exposed selected state and arrow-key navigation.
        if (controls.stripElement) controlsWrap.appendChild(controls.stripElement);
        body.append(controlsWrap, stage);
    }

    function syncZoom(zoom) {
        controls?.setZoom(zoom);
    }

    // Keep the fullscreen toggle's pressed state in lockstep with the real
    // fullscreen element, including exits via Esc or the browser UI.
    function syncFullscreen() {
        setFullscreenPressed(fullscreenBtn, isFullscreen(document, body));
    }

    /** Ask the host to show the adjacent item (direction: -1 previous, +1 next). */
    function navigate(direction) {
        if (typeof onNavigate === 'function') onNavigate(direction);
    }

    dialog.append(header, body);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    const releaseTrap = attachFocusTrap(dialog);
    const restoreInert = inertDialogSiblings(overlay);
    // The preview joins the shared suite overlay stack so a palette or
    // cheatsheet stacked above it keeps Escape first.
    const layer = createOverlayLayer('plexistash-viewer');
    layer.open();
    document.addEventListener('keydown', onKeydown, true);

    function close() {
        layer.close();
        releaseTrap();
        restoreInert();
        document.removeEventListener('keydown', onKeydown, true);
        document.removeEventListener('fullscreenchange', syncFullscreen);
        if (stage && activePreviewStage === stage) activePreviewStage = null;
        if (document.fullscreenElement && body.contains(document.fullscreenElement)) {
            void document.exitFullscreen?.().catch?.(() => {});
        }
        overlay.remove();
        restoreFocus();
    }

    function onKeydown(event) {
        if (event.key === 'Escape') {
            // Topmost-only: a suite palette or cheatsheet opened above this
            // preview owns Escape, so the viewer stays open under it.
            if (!layer.claimEscape(event)) return;
            close();
            return;
        }
        const target = event.target;
        if (isEditableTarget(target)) return;
        // The thumbnail strip owns Arrow/Home/End while one of its tabs has
        // focus; the dialog shortcut layer must not navigate a second time.
        if (target && typeof target.closest === 'function'
            && target.closest('.plexistash-preview-thumbstrip')) return;
        const action = resolvePreviewShortcut(event);
        if (!action) return;
        if (action === 'previous' || action === 'next') {
            event.preventDefault();
            navigate(action === 'next' ? 1 : -1);
            return;
        }
        if (!isFile || !transformer) return;
        event.preventDefault();
        switch (action) {
            case 'zoom-in': syncZoom(transformer.zoomIn().zoom); break;
            case 'zoom-out': syncZoom(transformer.zoomOut().zoom); break;
            case 'reset': syncZoom(transformer.reset().zoom); break;
            case 'rotate-left': transformer.rotateLeft(); break;
            case 'rotate-right': transformer.rotateRight(); break;
            case 'fullscreen': toggleFullscreen(body); syncFullscreen(); break;
            default: break;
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

    // A supported media kind that resolves to nothing is a failed load
    // (ticket/redeem/fetch failure), not an unsupported format: the failure
    // state must be recoverable instead of a dead end.
    const previewKind = stashInlinePreviewKind(item);
    let loadSeq = 0;

    function retryableFailureTile() {
        const fallback = document.createElement('div');
        fallback.className = 'plexistash-viewer-fallback plexistash-viewer-fallback-error';
        fallback.setAttribute('role', 'alert');
        fallback.appendChild(icon('warning-circle'));
        const message = document.createElement('strong');
        message.textContent = 'Preview unavailable';
        const detail = document.createElement('span');
        detail.textContent = 'The file could not be loaded. Retry, or download it to open it on your device.';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary btn-sm plexistash-viewer-retry';
        retry.textContent = 'Retry preview';
        retry.addEventListener('click', () => {
            // The control is replaced by the spinner while the retry runs;
            // park focus on the always-mounted close button so keyboard focus
            // never falls back to <body>.
            closeButton.focus();
            loadPreview();
        });
        fallback.append(message, detail, retry);
        return fallback;
    }

    function showPreviewFailure() {
        const focusWasInStage = stage.contains(document.activeElement);
        clearBusy();
        stage.replaceChildren();
        const tile = retryableFailureTile();
        stage.appendChild(tile);
        if (focusWasInStage) tile.querySelector('.plexistash-viewer-retry')?.focus();
    }

    function loadPreview() {
        const seq = ++loadSeq;
        stage.setAttribute('aria-busy', 'true');
        stage.innerHTML = window.renderSpinner?.('lg') || '<span class="plexistash-viewer-loading">Loading preview...</span>';
        void renderStashItemPreview(item, {
            createTicket: createStashDownloadTicket,
            redeemTicket: redeemStashDownloadTicket,
        }).then((preview) => {
            if (seq !== loadSeq || !document.contains(overlay)) return;
            clearBusy();
            stage.replaceChildren();
            if (preview) {
                stage.appendChild(preview);
                transformer.reset();
                syncZoom(1);
                return;
            }
            if (previewKind) {
                showPreviewFailure();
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
            stage.appendChild(fallback);
        }).catch(() => {
            if (seq !== loadSeq || !document.contains(overlay)) return;
            showPreviewFailure();
        });
    }

    // A mounted <img>/<video>/<audio> can fail after its URL resolved (expired
    // signed URL, codec or network error). Without this the stage kept a blank
    // frame; route the media error into the same retryable failure state. The
    // capture listener runs before the element's own fallback swaps it out.
    stage.addEventListener('error', (event) => {
        if (!stage.contains(event.target)) return;
        showPreviewFailure();
    }, true);

    loadPreview();

    return { close };
}
