/**
 * PlexiStash home helpers: image-item detection, permission-checked thumbnail
 * URL resolution, and the grid/list view toggle.
 *
 * Extracted from the launcher so the logic can be unit-tested without pulling
 * in the whole app shell. The launcher wires these up with its own icon helper
 * and API bindings.
 */

import { ensureStashDropzone } from './upload.js';

// Activate drag-and-drop upload for the Stash home as soon as this module is
// loaded in a browser context (no-op outside the DOM, idempotent).
if (typeof document !== 'undefined') {
    ensureStashDropzone();
}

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

const STASH_FILE_ICON_BY_KIND = {
    text: 'file-text',
    code: 'file-code',
    sheet: 'file-ts',
    slides: 'file-ppt',
    archive: 'file-archive',
    audio: 'file-audio',
    video: 'file-video',
    pdf: 'file-pdf',
    image: 'file-image',
};

/**
 * Classify a Stash file/shortcut into a generic file-kind icon (non-media
 * types get a representative icon instead of a blank vault glyph).
 * @param {Object} item
 * @returns {string} Phosphor icon name (without the ``ph-`` prefix).
 */
export function stashFileIconName(item) {
    const metadata = item && typeof item.metadata === 'object' ? item.metadata : {};
    const type = String(metadata.content_type || '').toLowerCase();
    const title = String(item?.title || '').toLowerCase();
    if (type.startsWith('image/')) return STASH_FILE_ICON_BY_KIND.image;
    if (type.startsWith('video/')) return STASH_FILE_ICON_BY_KIND.video;
    if (type.startsWith('audio/')) return STASH_FILE_ICON_BY_KIND.audio;
    if (type === 'application/pdf') return STASH_FILE_ICON_BY_KIND.pdf;
    if (type.includes('spreadsheet') || type.includes('excel') || type.includes('csv')) return STASH_FILE_ICON_BY_KIND.sheet;
    if (type.includes('presentation') || type.includes('powerpoint')) return STASH_FILE_ICON_BY_KIND.slides;
    if (type.includes('zip') || type.includes('compressed') || type.includes('tar') || type.includes('archive')) return STASH_FILE_ICON_BY_KIND.archive;
    if (type.includes('json') || type.includes('javascript') || type.includes('python') || type.includes('xml') || type.includes('html') || type.includes('css') || type.includes('yaml')) return STASH_FILE_ICON_BY_KIND.code;
    if (type.startsWith('text/') || type === 'text/plain') return STASH_FILE_ICON_BY_KIND.text;
    if (/\.(md|txt|csv|json|js|ts|py|html|css|xml|yaml|yml|zip|tar|gz|pdf|docx?|xlsx?|pptx?)$/i.test(title)) {
        if (/\.(csv|xlsx?)$/i.test(title)) return STASH_FILE_ICON_BY_KIND.sheet;
        if (/\.(docx?)$/i.test(title)) return STASH_FILE_ICON_BY_KIND.text;
        if (/\.(pptx?)$/i.test(title)) return STASH_FILE_ICON_BY_KIND.slides;
        if (/\.(zip|tar|gz)$/i.test(title)) return STASH_FILE_ICON_BY_KIND.archive;
        if (/\.(js|ts|py|html|css|xml|yaml|yml|json)$/i.test(title)) return STASH_FILE_ICON_BY_KIND.code;
        if (/\.(md|txt)$/i.test(title)) return STASH_FILE_ICON_BY_KIND.text;
        if (/\.pdf$/i.test(title)) return STASH_FILE_ICON_BY_KIND.pdf;
    }
    return 'file';
}

/** Upper-cased file extension (or the content-type shorthand) for a badge. */
export function stashFileExtension(item) {
    const title = String(item?.title || '');
    const dot = title.lastIndexOf('.');
    if (dot !== -1 && dot < title.length - 1 && title.length - dot <= 8) {
        return title.slice(dot + 1).toUpperCase();
    }
    const metadata = item && typeof item.metadata === 'object' ? item.metadata : {};
    const type = String(metadata.content_type || '');
    const slash = type.indexOf('/');
    if (slash !== -1 && slash < type.length - 1) return type.slice(slash + 1).toUpperCase();
    return 'FILE';
}

/**
 * Build a file-type thumbnail badge for a Stash file that has no media preview
 * (text/code/sheet/archive/...). Gives non-image types a representative
 * thumbnail instead of a generic vault glyph.
 * @param {Object} item
 * @returns {HTMLElement|null}
 */
export function createStashFileTypePreview(item) {
    if (!item || (item.item_type !== 'file' && item.item_type !== 'shortcut')) return null;
    if (stashPreviewKind(item)) return null; // media types render a real preview
    const thumb = document.createElement('div');
    thumb.className = 'plexisuite-card-thumb plexisuite-card-thumb-file';
    thumb.dataset.previewKind = 'file';
    thumb.setAttribute('aria-hidden', 'true');
    const icon = document.createElement('i');
    const safe = String(stashFileIconName(item)).replace(/^ph-/, '');
    icon.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'file'}`;
    const badge = document.createElement('span');
    badge.className = 'plexisuite-card-thumb-badge';
    badge.textContent = String(stashFileExtension(item)).slice(0, 8);
    thumb.append(icon, badge);
    return thumb;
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

/** Default PlexiStash home filter tabs, in display order. */
export const STASH_HOME_SCOPES = [
    { id: '', label: 'All files' },
    { id: 'pinned', label: 'Favorites' },
    { id: 'personal', label: 'Personal' },
    { id: 'server', label: 'Server' },
];

/**
 * One-line metadata summary for list rows: type, size, modified date.
 * @param {Object} item
 * @returns {string} e.g. ``"text/plain · 20 B · Aug 23, 2026"``
 */
export function stashItemMetaLine(item) {
    const metadata = item && typeof item.metadata === 'object' ? item.metadata : {};
    const parts = [];
    const type = String(metadata.content_type || item.item_type || '').trim();
    if (type) parts.push(type);
    const size = Number(metadata.size || 0);
    if (size > 0) {
        if (size < 1024) parts.push(`${size} B`);
        else if (size < 1024 * 1024) parts.push(`${(size / 1024).toFixed(1)} KB`);
        else parts.push(`${(size / (1024 * 1024)).toFixed(1)} MB`);
    }
    const modifiedAt = Number(item.updated_at || item.modified_at || 0);
    if (modifiedAt > 0) {
        try {
            parts.push(new Date(modifiedAt).toLocaleDateString());
        } catch {
            /* malformed timestamps are skipped */
        }
    }
    return parts.join(' · ');
}

/**
 * Render the collection breadcrumb shown when the home is filtered down to a
 * single collection: ``All collections > <name>``. Clicking the root clears
 * the filter via {@link onSelectCollection}.
 *
 * @param {{collections?: Array<{id:string|number,name:string}>, activeCollectionId?: string|null, onSelectCollection?: (collectionId: string|null) => void}} [options]
 * @returns {HTMLElement|null} null when no collection is active
 */
export function renderStashBreadcrumb({
    collections = [],
    activeCollectionId = null,
    onSelectCollection,
} = {}) {
    if (activeCollectionId === null || activeCollectionId === undefined || activeCollectionId === '') {
        return null;
    }
    const active = (Array.isArray(collections) ? collections : [])
        .find((col) => String(col.id) === String(activeCollectionId));

    const nav = document.createElement('nav');
    nav.className = 'plexistash-breadcrumb';
    nav.setAttribute('aria-label', 'Collection path');

    const root = document.createElement('button');
    root.type = 'button';
    root.className = 'plexistash-breadcrumb-root';
    root.textContent = 'All collections';
    root.addEventListener('click', () => onSelectCollection?.(null));
    nav.appendChild(root);

    const separator = document.createElement('span');
    separator.className = 'plexistash-breadcrumb-separator';
    separator.textContent = '/';
    separator.setAttribute('aria-hidden', 'true');
    nav.appendChild(separator);

    const current = document.createElement('span');
    current.className = 'plexistash-breadcrumb-current';
    current.setAttribute('aria-current', 'location');
    current.textContent = active?.name || `Collection ${activeCollectionId}`;
    nav.appendChild(current);

    return nav;
}

/**
 * Build a permission-checked thumbnail URL resolver with an in-memory cache.

/**
 * Render the PlexiStash home dashboard: filter tabs, collections navigation,
 * and quick-create actions. The component is fully callback-driven so it stays
 * decoupled from the launcher shell and is unit-testable in isolation.
 *
 * @param {Object} [opts]
 * @param {Array<{id:string,label:string}>} [opts.scopes]
 * @param {string} [opts.activeScope]
 * @param {Array<{id:string|number,name:string,item_count?:number}>} [opts.collections]
 * @param {string|null} [opts.activeCollectionId]
 * @param {(scopeId: string) => void} [opts.onSelectScope]
 * @param {(collectionId: string|null) => void} [opts.onSelectCollection]
 * @param {() => void} [opts.onCreateCollection]
 * @param {() => void} [opts.onUpload]
 * @param {() => void} [opts.onNewLink]
 * @param {() => void} [opts.onNewNote]
 * @param {() => void} [opts.onNewFolder]
 * @returns {HTMLElement}
 */
export function renderStashDashboard({
    scopes = STASH_HOME_SCOPES,
    activeScope = '',
    collections = [],
    activeCollectionId = null,
    onSelectScope,
    onSelectCollection,
    onCreateCollection,
    onUpload,
    onNewLink,
    onNewNote,
    onNewFolder,
} = {}) {
    const dash = document.createElement('div');
    dash.className = 'plexistash-dashboard';

    // Filter tabs (All / Favorites / Personal / Server)
    const tabs = document.createElement('div');
    tabs.className = 'plexistash-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Stash filters');
    for (const scope of scopes) {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'plexistash-tab';
        tab.dataset.scope = scope.id || 'all';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String((scope.id || '') === activeScope));
        if ((scope.id || '') === activeScope) tab.classList.add('is-active');
        tab.textContent = scope.label;
        tab.addEventListener('click', () => {
            if ((scope.id || '') === activeScope) return;
            onSelectScope?.(scope.id || '');
        });
        tabs.appendChild(tab);
    }
    dash.appendChild(tabs);

    // Collection breadcrumb when the home is filtered to one collection.
    const breadcrumb = renderStashBreadcrumb({
        collections,
        activeCollectionId,
        onSelectCollection,
    });
    if (breadcrumb) dash.appendChild(breadcrumb);

    const body = document.createElement('div');
    body.className = 'plexistash-dashboard-body';

    // Collections sidebar
    const sidebar = document.createElement('nav');
    sidebar.className = 'plexistash-collections';
    sidebar.setAttribute('aria-label', 'Collections');

    const allItem = document.createElement('button');
    allItem.type = 'button';
    allItem.className = 'plexistash-collection';
    allItem.dataset.collectionId = '';
    allItem.textContent = 'All collections';
    if (activeCollectionId === null || activeCollectionId === '') allItem.classList.add('is-active');
    allItem.addEventListener('click', () => {
        if (activeCollectionId === null || activeCollectionId === '') return;
        onSelectCollection?.(null);
    });
    sidebar.appendChild(allItem);

    if (Array.isArray(collections) && collections.length) {
        for (const col of collections) {
            const colBtn = document.createElement('button');
            colBtn.type = 'button';
            colBtn.className = 'plexistash-collection';
            colBtn.dataset.collectionId = String(col.id);
            const count = col.item_count != null ? ` (${col.item_count})` : '';
            colBtn.textContent = `${col.name || 'Untitled'}${count}`;
            if (String(col.id) === String(activeCollectionId)) colBtn.classList.add('is-active');
            colBtn.addEventListener('click', () => {
                if (String(col.id) === String(activeCollectionId)) return;
                onSelectCollection?.(String(col.id));
            });
            sidebar.appendChild(colBtn);
        }
    }

    if (onCreateCollection) {
        const newCol = document.createElement('button');
        newCol.type = 'button';
        newCol.className = 'plexistash-collection plexistash-collection-new';
        newCol.textContent = '+ New collection';
        newCol.addEventListener('click', () => onCreateCollection());
        sidebar.appendChild(newCol);
    }
    body.appendChild(sidebar);

    // Quick-create actions
    const actions = document.createElement('div');
    actions.className = 'plexistash-actions';
    const actionDefs = [
        { label: 'Upload', icon: 'upload-simple', fn: onUpload },
        { label: 'New folder', icon: 'folder-plus', fn: onNewFolder },
        { label: 'New link', icon: 'link', fn: onNewLink },
        { label: 'New note', icon: 'note', fn: onNewNote },
    ];
    for (const def of actionDefs) {
        if (!def.fn) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-secondary plexistash-action';
        btn.append(iconElement(def.icon), document.createTextNode(` ${def.label}`));
        btn.addEventListener('click', () => def.fn());
        actions.appendChild(btn);
    }
    body.appendChild(actions);

    dash.appendChild(body);
    return dash;
}
