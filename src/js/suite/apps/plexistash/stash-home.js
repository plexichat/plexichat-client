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
    if (!item || (item.item_type !== 'file' && item.item_type !== 'shortcut')) {
        return false;
    }
    const metadata = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    return String(metadata.content_type || '').startsWith('image/');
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
