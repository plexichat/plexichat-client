/**
 * PlexiStash home helpers: image-item detection, permission-checked thumbnail
 * URL resolution, and the grid/list view toggle.
 *
 * Extracted from the launcher so the logic can be unit-tested without pulling
 * in the whole app shell. The launcher wires these up with its own icon helper
 * and API bindings.
 */

/** True when a Stash item is an image file that can render a thumbnail. */
export function isStashImage(item) {
    return stashPreviewKind(item) === 'image';
}

/**
 * Classify a Stash file/shortcut item's content type into a card preview kind.
 *
 * @param {Object} item
 * @returns {'image'|'video'|'audio'|'pdf'|null}
 */
export function stashPreviewKind(item) {
    if (!item || (item.item_type !== 'file' && item.item_type !== 'shortcut')) {
        return null;
    }
    const metadata = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const type = String(metadata.content_type || '').toLowerCase();
    if (type.startsWith('image/')) return 'image';
    if (type.startsWith('video/')) return 'video';
    if (type.startsWith('audio/')) return 'audio';
    if (type === 'application/pdf' || type.endsWith('/pdf')) return 'pdf';
    return null;
}

/**
 * Build a card preview element (image/video/audio/PDF) for a Stash item.
 *
 * The media element's URL is resolved through the injected resolver (the
 * permission-checked download-ticket flow) and only attached once the signed
 * URL arrives; load failures remove the preview so the card still opens.
 *
 * @param {Object} item
 * @param {(itemId: string|number) => Promise<string|null>} [resolveUrl]
 * @returns {HTMLElement|null} the ``.plexisuite-card-thumb`` container, or null
 *   when the item has no previewable content type.
 */
export function createStashCardPreview(item, resolveUrl) {
    const kind = stashPreviewKind(item);
    if (!kind) return null;
    const thumb = document.createElement('div');
    thumb.className = 'plexisuite-card-thumb';
    thumb.dataset.previewKind = kind;
    thumb.setAttribute('aria-hidden', 'true');

    const removeOnError = () => thumb.remove();
    let media;
    if (kind === 'image') {
        media = document.createElement('img');
        media.alt = '';
        media.loading = 'lazy';
        media.addEventListener('error', removeOnError);
    } else if (kind === 'video') {
        media = document.createElement('video');
        media.preload = 'metadata';
        media.muted = true;
        media.playsInline = true;
        media.addEventListener('error', removeOnError);
    } else if (kind === 'audio') {
        media = document.createElement('audio');
        media.preload = 'metadata';
        media.controls = true;
        media.addEventListener('error', removeOnError);
    } else if (kind === 'pdf') {
        media = document.createElement('embed');
        media.type = 'application/pdf';
        media.title = item.title || 'PDF preview';
        media.addEventListener('error', removeOnError);
    }
    thumb.appendChild(media);

    if (resolveUrl) {
        Promise.resolve(resolveUrl(item.id))
            .then((url) => {
                if (url && document.contains(thumb)) {
                    media.src = url;
                    thumb.classList.add('is-loaded');
                }
            })
            .catch(() => {});
    }
    return thumb;
}

const STASH_VIEW_MODE_KEY = 'plexisuite.stash.viewMode';

/**
 * The saved grid/list view mode, falling back to ``'grid'`` when unset or
 * corrupt. Bounded so a tampered value can never drive a broken layout class.
 * @param {Storage} [storage] - injectable for tests (defaults to localStorage)
 * @returns {'grid'|'list'}
 */
export function getStashViewMode(storage = null) {
    let store = storage;
    if (!store && typeof window !== 'undefined' && window.localStorage) store = window.localStorage;
    if (!store) return 'grid';
    try {
        const value = store.getItem(STASH_VIEW_MODE_KEY);
        return value === 'list' ? 'list' : 'grid';
    } catch {
        return 'grid';
    }
}

/** @param {'grid'|'list'} mode */
export function setStashViewMode(mode, storage = null) {
    let store = storage;
    if (!store && typeof window !== 'undefined' && window.localStorage) store = window.localStorage;
    if (!store) return;
    try {
        if (mode === 'list') store.setItem(STASH_VIEW_MODE_KEY, 'list');
        else store.removeItem(STASH_VIEW_MODE_KEY);
    } catch {
        // Persisting a preference must never break the toggle itself.
    }
}

/**
 * Build a permission-checked thumbnail URL resolver with an in-memory cache.
 *
 * Signed URLs are short-lived, so resolved URLs are cached by item id until
 * their expiry. The ticket/redeem calls are injected so the flow is testable
 * and so this module stays free of the HTTP API layer.
 *
 * @param {{createTicket?: Function, redeemTicket?: Function, now?: Function}} [deps]
 * @returns {(itemId: string|number) => Promise<string|null>}
 */
export function createThumbnailResolver({
    createTicket,
    redeemTicket,
    now = Date.now,
} = {}) {
    const cache = new Map(); // itemId -> { url, expiresAt }
    return async function resolveThumbnail(itemId) {
        const cached = cache.get(itemId);
        if (cached && cached.expiresAt > now()) return cached.url;
        cache.delete(itemId);

        const ticket = await createTicket(itemId);
        if (ticket?.error) return null;
        const ticketValue = ticket?.ticket || ticket?.data?.ticket;
        if (!ticketValue) return null;

        const redeemed = await redeemTicket(ticketValue);
        if (redeemed?.error) return null;
        const url = redeemed?.media_url || redeemed?.data?.media_url;
        if (!url) return null;

        const expiresAt = Number(redeemed.expires_at || ticket.expires_at || 0)
            || now() + 3_600_000;
        cache.set(itemId, { url, expiresAt });
        return url;
    };
}

/** The supported Stash home view modes, in toggle order. */
export const STASH_VIEW_MODES = ['grid', 'list'];

function iconElement(name) {
    const element = document.createElement('i');
    const safe = String(name || 'squares-four').replace(/^ph-/, '');
    element.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'squares-four'}`;
    element.setAttribute('aria-hidden', 'true');
    return element;
}

/**
 * Render the grid/list view toggle toolbar.
 * @param {{viewMode?: string, onChange?: (mode: string) => void}} [options]
 * @returns {HTMLElement}
 */
export function renderStashViewToolbar({ viewMode = 'grid', onChange } = {}) {
    const toolbar = document.createElement('div');
    toolbar.className = 'plexisuite-stash-toolbar';

    const label = document.createElement('span');
    label.className = 'plexisuite-stash-toolbar-label';
    label.textContent = 'View';
    toolbar.appendChild(label);

    const group = document.createElement('div');
    group.className = 'plexisuite-view-toggle';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Stash view mode');

    for (const mode of STASH_VIEW_MODES) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'plexisuite-view-toggle-btn';
        button.dataset.viewMode = mode;
        if (viewMode === mode) button.classList.add('is-active');
        button.setAttribute('aria-pressed', String(viewMode === mode));
        button.append(iconElement(mode === 'grid' ? 'squares-four' : 'list-bullets'));
        button.appendChild(document.createTextNode(` ${mode === 'grid' ? 'Grid' : 'List'}`));
        button.addEventListener('click', () => {
            if (viewMode === mode) return;
            onChange?.(mode);
        });
        group.appendChild(button);
    }
    toolbar.appendChild(group);
    return toolbar;
}
