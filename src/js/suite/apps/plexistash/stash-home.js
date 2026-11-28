/**
 * PlexiStash home helpers: image-item detection, permission-checked thumbnail
 * URL resolution, and the grid/list view toggle.
 *
 * Extracted from the launcher so the logic can be unit-tested without pulling
 * in the whole app shell. The launcher wires these up with its own icon helper
 * and API bindings.
 */

import { ensureStashDropzone } from './upload.js';
import { renderStorageBreakdown } from './storage-breakdown.js';
import { bindFileManagerKeyboard } from './file-manager-keys.js';
import { formatStorageBytes, getStorageQuota } from '../../../api/storage-quota.js';
import { safeMediaUrl } from './media-url.js';
import { formatStashItemDate } from './item-date-format.js';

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
    // Native audio controls are focusable; an aria-hidden wrapper would leave
    // a keyboard-operable player unreachable by assistive tech.
    if (kind !== 'audio') thumb.setAttribute('aria-hidden', 'true');

    const removeOnError = () => thumb.remove();
    let media;
    if (kind === 'image') {
        media = document.createElement('img');
        media.alt = '';
        media.loading = 'lazy';
        media.addEventListener('error', removeOnError);
    } else if (kind === 'video') {
        media = document.createElement('video');
        media.setAttribute('aria-label', `Video preview: ${String(item.title || 'untitled')}`);
        media.preload = 'metadata';
        media.muted = true;
        media.playsInline = true;
        media.addEventListener('error', removeOnError);
    } else if (kind === 'audio') {
        media = document.createElement('audio');
        media.setAttribute('aria-label', `Audio preview: ${String(item.title || 'untitled')}`);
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
 * The storage object to keep preferences in, or null when the browser refuses
 * storage. Reading ``window.localStorage`` is itself the throwing step on a
 * policy-blocked origin, so the resolution is guarded too.
 * @param {Storage|null} [storage] - injectable for tests (defaults to localStorage)
 * @returns {Storage|null}
 */
function resolveStorage(storage = null) {
    if (storage) return storage;
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
        return null;
    }
}

/**
 * The saved grid/list view mode, falling back to ``'grid'`` when unset or
 * corrupt. Bounded so a tampered value can never drive a broken layout class.
 * @param {Storage} [storage] - injectable for tests (defaults to localStorage)
 * @returns {'grid'|'list'}
 */
export function getStashViewMode(storage = null) {
    const store = resolveStorage(storage);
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
    const store = resolveStorage(storage);
    if (!store) return;
    try {
        if (mode === 'list') store.setItem(STASH_VIEW_MODE_KEY, 'list');
        else store.removeItem(STASH_VIEW_MODE_KEY);
    } catch {
        // Persisting a preference must never break the toggle itself.
    }
}

// The thumbnail cache lives for the whole page session. Without a bound, a
// user who browses thousands of Stash items (or a scripted caller feeding many
// ids) accumulates one Map entry per id — each holding a signed media URL —
// until the tab runs out of memory. Cap the entry count and evict the oldest
// (least-recently fetched) entry; this is a pure convenience cache, so eviction
// only costs a fresh ticket the next time that item is rendered.
export const THUMBNAIL_CACHE_LIMIT = 200;

// A resolved thumbnail URL is a short-lived capability token minted with the
// signed-in account's credentials. The resolver's cache is keyed ONLY by item
// id, so a same-tab account switch would otherwise hand user B a still-valid
// URL that was redeemed for user A (a cache HIT runs no credential check). The
// ticket/redeem calls are credentialed at the API layer, but the cached URL is
// not. Track the owner of every live resolver cache and drop them all on an
// identity change. reconcileUserScopedCache() (app/lifecycle.js) drives this
// seam, and the resolver also syncs on each call for fail-closed behavior (a
// switch that bypassed the canonical hook can still never serve a stale URL).
let _thumbnailOwner = undefined;
/** Live resolver caches: `{ clear, size }` registrations from the factory. */
const _thumbnailCaches = new Set();

function currentThumbnailOwner() {
    try {
        const state = globalThis.window?.AppState || globalThis.AppState;
        const id = state && state.currentUser ? state.currentUser.id : null;
        return id === null || id === undefined || id === '' ? 'anonymous' : String(id);
    } catch {
        return 'anonymous';
    }
}

/**
 * Fail-closed account-switch seam for the in-memory signed-URL cache.
 * reconcileUserScopedCache() calls this on an identity change; the resolver's
 * entry points also call it so a stale signed URL is never served even if the
 * canonical switch hook was bypassed.
 * @returns {string} the owner whose caches are now current
 */
export function syncStashThumbnailOwner() {
    const owner = currentThumbnailOwner();
    if (owner === _thumbnailOwner) return owner;
    const hadOwner = _thumbnailOwner !== undefined;
    _thumbnailOwner = owner;
    // First observation (module load / bare pre-boot render): the caches are
    // empty, so only an actual *change* of owner drops state — otherwise a
    // render before boot would wipe a URL a caller had just resolved.
    if (!hadOwner) return owner;
    for (const registration of _thumbnailCaches) {
        try { registration.clear(); } catch { /* bad registration */ }
    }
    return owner;
}
if (typeof window !== 'undefined') window.syncStashThumbnailOwner = syncStashThumbnailOwner;

/** Diagnostics seam: current owner and the number of live cached URLs. */
export function getStashThumbnailCacheStats() {
    let entries = 0;
    for (const registration of _thumbnailCaches) {
        try { entries += registration.size(); } catch { /* bad registration */ }
    }
    return { owner: _thumbnailOwner, resolvers: _thumbnailCaches.size, entries };
}

/**
 * Invalidate cached signed capability URLs after an authorization change.
 *
 * A resolved thumbnail URL is a short-lived capability token. The account
 * switch seam above drops them on identity change, but a REVOKE inside the
 * same account (item trashed / Stash grant withdrawn) is an equally real loss
 * of authorization: a cache HIT runs no permission check, so the still-unexpired
 * URL minted while access existed would otherwise be handed out afterwards.
 * `deleteStashItem()` / `revokeStashGrant()` call this through the window seam
 * (they cannot import this UI module without a cycle via upload.js).
 *
 * @param {string|number} [itemId] drop only this item's cached URL; omit to
 *   fail closed and drop every cached capability URL (used when a revoke only
 *   carries a grant id, not the item id).
 * @returns {number} the number of cached entries dropped
 */
export function invalidateStashCapability(itemId) {
    let dropped = 0;
    for (const registration of _thumbnailCaches) {
        try { dropped += registration.invalidate(itemId); } catch { /* bad registration */ }
    }
    return dropped;
}
if (typeof window !== 'undefined') window.invalidateStashCapability = invalidateStashCapability;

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
    // Register this cache so the account-switch seam can clear it. The set is
    // bounded in practice (one module-level resolver) but cap registrations so
    // repeated factory calls cannot pin unbounded closures.
    const registration = {
        clear: () => cache.clear(),
        size: () => cache.size,
        invalidate: (itemId) => {
            if (itemId === undefined || itemId === null) {
                const n = cache.size;
                cache.clear();
                return n;
            }
            const key = String(itemId);
            if (!cache.has(key)) return 0;
            cache.delete(key);
            return 1;
        },
    };
    if (_thumbnailCaches.size < THUMBNAIL_CACHE_LIMIT) _thumbnailCaches.add(registration);
    return async function resolveThumbnail(itemId) {
        // Never serve a previous account's signed URL: reconcile the owner
        // before the cache lookup below can return a URL minted for someone
        // else.
        syncStashThumbnailOwner();
        const cached = cache.get(itemId);
        if (cached && cached.expiresAt > now()) return cached.url;
        cache.delete(itemId);

        const ticket = await createTicket(itemId);
        if (ticket?.error) return null;
        const ticketValue = ticket?.ticket || ticket?.data?.ticket;
        if (!ticketValue) return null;

        const redeemed = await redeemTicket(ticketValue);
        if (redeemed?.error) return null;
        // Thumbnails are attached straight to media element .src; reject any
        // non-http(s) scheme returned by the redeem endpoint.
        const url = safeMediaUrl(redeemed?.media_url || redeemed?.data?.media_url);
        if (!url) return null;

        const expiresAt = Number(redeemed.expires_at || ticket.expires_at || 0)
            || now() + 3_600_000;
        cache.set(itemId, { url, expiresAt });
        // Bound the cache: a re-fetch (delete + set above) moves an item to the
        // end, so the first Map key is the least-recently fetched entry.
        while (cache.size > THUMBNAIL_CACHE_LIMIT) {
            const oldest = cache.keys().next().value;
            if (oldest === undefined) break;
            cache.delete(oldest);
        }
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
            parts.push(formatStashItemDate(modifiedAt));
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

    // Ordered-list semantics so assistive tech announces an ordered trail,
    // with the visual separator hidden from the accessibility tree.
    const list = document.createElement('ol');
    list.className = 'plexistash-breadcrumb-list';
    nav.appendChild(list);

    const rootItem = document.createElement('li');
    rootItem.className = 'plexistash-breadcrumb-item';
    const root = document.createElement('button');
    root.type = 'button';
    root.className = 'plexistash-breadcrumb-root';
    root.textContent = 'All collections';
    root.addEventListener('click', () => onSelectCollection?.(null));
    rootItem.appendChild(root);
    list.appendChild(rootItem);

    const separatorItem = document.createElement('li');
    separatorItem.className = 'plexistash-breadcrumb-item';
    separatorItem.setAttribute('aria-hidden', 'true');
    const separator = document.createElement('span');
    separator.className = 'plexistash-breadcrumb-separator';
    separator.textContent = '/';
    separator.setAttribute('aria-hidden', 'true');
    separatorItem.appendChild(separator);
    list.appendChild(separatorItem);

    const currentItem = document.createElement('li');
    currentItem.className = 'plexistash-breadcrumb-item';
    const current = document.createElement('span');
    current.className = 'plexistash-breadcrumb-current';
    current.setAttribute('aria-current', 'page');
    current.textContent = active?.name || `Collection ${activeCollectionId}`;
    currentItem.appendChild(current);
    list.appendChild(currentItem);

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
    onRefresh,
    viewMode = 'grid',
    onViewModeChange,
    sort = 'modified',
    onSortChange,
    selectedCount = 0,
    onBulkAction,
    onClearSelection,
    onOpenItem,
    onRenameItem,
    onDeleteItems,
} = {}) {
    const root = document.createElement('div');
    root.className = 'plexistash-filemanager';

    // ── Left rail: views, collections, storage ─────────────────────────────
    const sidebar = document.createElement('aside');
    sidebar.className = 'plexistash-sidebar';
    sidebar.setAttribute('aria-label', 'Stash navigation');

    const brand = document.createElement('div');
    brand.className = 'plexistash-sidebar-brand';
    const brandIcon = iconElement('vault');
    brandIcon.classList.add('plexistash-sidebar-brand-icon');
    const brandCopy = document.createElement('div');
    const brandTitle = document.createElement('strong');
    brandTitle.textContent = 'Stash';
    const brandDetail = document.createElement('span');
    brandDetail.textContent = 'PlexiSuite files';
    brandCopy.append(brandTitle, brandDetail);
    brand.append(brandIcon, brandCopy);
    sidebar.appendChild(brand);

    const views = document.createElement('nav');
    views.className = 'plexistash-views';
    views.setAttribute('aria-label', 'Stash views');
    const viewIcons = { '': 'house', pinned: 'bookmark-simple', personal: 'user', server: 'hard-drives' };
    for (const scope of scopes) {
        const scopeId = scope.id || '';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'plexistash-view-item';
        button.dataset.scope = scopeId || 'all';
        if (scopeId === activeScope && !activeCollectionId) button.classList.add('is-active');
        button.setAttribute('aria-pressed', String(scopeId === activeScope && !activeCollectionId));
        button.append(
            iconElement(viewIcons[scopeId] || 'folder'),
            document.createTextNode(scope.label),
        );
        button.addEventListener('click', () => onSelectScope?.(scopeId));
        views.appendChild(button);
    }
    sidebar.appendChild(views);

    const collectionsHead = document.createElement('div');
    collectionsHead.className = 'plexistash-sidebar-heading';
    const collectionsLabel = document.createElement('span');
    collectionsLabel.textContent = 'Collections';
    const newCollection = document.createElement('button');
    newCollection.type = 'button';
    newCollection.className = 'plexistash-sidebar-add';
    newCollection.title = 'New collection';
    newCollection.setAttribute('aria-label', 'New collection');
    newCollection.textContent = '+';
    newCollection.addEventListener('click', () => onCreateCollection?.());
    collectionsHead.append(collectionsLabel, newCollection);
    sidebar.appendChild(collectionsHead);

    const collectionList = document.createElement('nav');
    collectionList.className = 'plexistash-collections';
    collectionList.setAttribute('aria-label', 'Collections');
    const allCollections = document.createElement('button');
    allCollections.type = 'button';
    allCollections.className = 'plexistash-view-item plexistash-collection';
    allCollections.dataset.collectionId = '';
    allCollections.classList.toggle('is-active', !activeCollectionId);
    allCollections.setAttribute('aria-pressed', String(!activeCollectionId));
    allCollections.append(iconElement('folders'), document.createTextNode('All collections'));
    allCollections.addEventListener('click', () => onSelectCollection?.(null));
    collectionList.appendChild(allCollections);
    if (Array.isArray(collections)) {
        for (const collection of collections) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'plexistash-view-item plexistash-collection';
            button.dataset.collectionId = String(collection.id);
            button.classList.toggle('is-active', String(collection.id) === String(activeCollectionId));
            button.setAttribute('aria-pressed', String(String(collection.id) === String(activeCollectionId)));
            button.append(
                iconElement('folder'),
                document.createTextNode(collection.name || 'Untitled'),
            );
            if (collection.item_count != null) {
                const count = document.createElement('span');
                count.className = 'plexistash-view-count';
                count.textContent = String(collection.item_count);
                button.appendChild(count);
            }
            button.addEventListener('click', () => onSelectCollection?.(String(collection.id)));
            collectionList.appendChild(button);
        }
    }
    sidebar.appendChild(collectionList);

    const storage = document.createElement('div');
    storage.className = 'plexistash-storage';
    storage.dataset.stashStorage = '';
    storage.setAttribute('aria-live', 'polite');
    storage.innerHTML = '<span class="plexistash-storage-loading">Loading storage...</span>';
    sidebar.appendChild(storage);
    root.appendChild(sidebar);

    // ── Main pane: command ribbon, breadcrumb, selection, file host ────────
    const main = document.createElement('section');
    main.className = 'plexistash-main';
    main.setAttribute('aria-label', 'Stash file manager');

    const ribbon = document.createElement('div');
    ribbon.className = 'plexistash-commandbar';
    ribbon.setAttribute('aria-label', 'File commands');

    const createGroup = document.createElement('div');
    createGroup.className = 'plexistash-command-group';
    const createLabel = document.createElement('span');
    createLabel.className = 'plexistash-command-label';
    createLabel.textContent = 'Create';
    const createRow = document.createElement('div');
    createRow.className = 'plexistash-command-row';
    const upload = commandButton('Upload', 'upload-simple', onUpload, true);
    // The visible drop hint is the only in-context explanation of how
    // files reach PlexiStash. Reference it from the Upload trigger so
    // screen-reader users discover drag-and-drop on the same control.
    upload.setAttribute('aria-describedby', 'plexistash-drop-hint');
    createRow.append(
        upload,
        commandButton('Folder', 'folder-plus', onNewFolder),
        commandButton('Note', 'note', onNewNote),
        commandButton('Link', 'link', onNewLink),
    );
    createGroup.append(createLabel, createRow);
    ribbon.appendChild(createGroup);

    const manageGroup = document.createElement('div');
    manageGroup.className = 'plexistash-command-group';
    const manageLabel = document.createElement('span');
    manageLabel.className = 'plexistash-command-label';
    manageLabel.textContent = 'Manage';
    const manageRow = document.createElement('div');
    manageRow.className = 'plexistash-command-row';
    manageRow.appendChild(commandButton('Refresh', 'arrows-clockwise', onRefresh));
    manageGroup.append(manageLabel, manageRow);
    ribbon.appendChild(manageGroup);

    const viewGroup = document.createElement('div');
    viewGroup.className = 'plexistash-command-group plexistash-command-group-right';
    const viewLabel = document.createElement('span');
    viewLabel.className = 'plexistash-command-label';
    viewLabel.textContent = 'View';
    const viewRow = document.createElement('div');
    viewRow.className = 'plexistash-command-row';
    viewRow.appendChild(renderStashViewToggle(viewMode, onViewModeChange));
    const sortSelect = document.createElement('select');
    sortSelect.className = 'plexistash-sort-select';
    sortSelect.setAttribute('aria-label', 'Sort files');
    for (const optionDef of [
        ['modified', 'Last modified'],
        ['name', 'Name'],
        ['size', 'Size'],
    ]) {
        const option = document.createElement('option');
        option.value = optionDef[0];
        option.textContent = optionDef[1];
        if (sort === optionDef[0]) option.selected = true;
        sortSelect.appendChild(option);
    }
    sortSelect.addEventListener('change', () => onSortChange?.(sortSelect.value));
    viewRow.appendChild(sortSelect);
    viewGroup.append(viewLabel, viewRow);
    ribbon.appendChild(viewGroup);
    main.appendChild(ribbon);

    const context = document.createElement('div');
    context.className = 'plexistash-contextbar';
    const breadcrumb = renderStashBreadcrumb({
        collections,
        activeCollectionId,
        onSelectCollection,
    });
    if (breadcrumb) context.appendChild(breadcrumb);
    else {
        const current = document.createElement('strong');
        current.className = 'plexistash-context-title';
        const active = scopes.find((scope) => (scope.id || '') === activeScope);
        current.textContent = active?.label || 'All files';
        context.appendChild(current);
    }
    const contextHint = document.createElement('span');
    contextHint.className = 'plexistash-context-hint';
    contextHint.textContent = 'Drag files anywhere to upload';
    context.appendChild(contextHint);
    main.appendChild(context);

    const selectionBar = document.createElement('div');
    selectionBar.className = 'plexistash-selectionbar';
    selectionBar.dataset.stashSelectionBar = '';
    selectionBar.hidden = true;
    const selectionText = document.createElement('strong');
    selectionText.dataset.stashSelectionText = '';
    // The retained "N selected" counter is a status indicator: give it a role
    // and a polite live region so the update path in home-view.js announces
    // selection changes instead of only repainting the number (WCAG 4.1.3).
    selectionText.setAttribute('role', 'status');
    selectionText.setAttribute('aria-live', 'polite');
    selectionText.textContent = `${selectedCount} selected`;
    const selectionActions = document.createElement('div');
    selectionActions.className = 'plexistash-selection-actions';
    selectionActions.append(
        commandButton('Download', 'download-simple', () => onBulkAction?.('download')),
        commandButton('Pin', 'push-pin', () => onBulkAction?.('pin')),
        commandButton('Delete', 'trash', () => onBulkAction?.('delete'), false, 'plexistash-danger'),
    );
    const clear = commandButton('Clear', 'x', () => onClearSelection?.());
    selectionActions.appendChild(clear);
    selectionBar.append(selectionText, selectionActions);
    main.appendChild(selectionBar);

    const items = document.createElement('div');
    items.className = 'plexistash-items';
    items.dataset.stashItems = '';
    main.appendChild(items);

    const dropHint = document.createElement('div');
    dropHint.id = 'plexistash-drop-hint';
    dropHint.className = 'plexistash-drop-hint';
    dropHint.innerHTML = '<i class="ph ph-upload-simple" aria-hidden="true"></i><span>Drop files to upload</span>';
    main.appendChild(dropHint);

    root.appendChild(main);

    // Keyboard file-manager model. Cards are mounted later by the launcher, so
    // the binding discovers them at event time rather than at render time.
    const fileManager = bindFileManagerKeyboard(items, {
        onOpen: (detail) => onOpenItem?.(detail.id, detail),
        onRename: (detail) => onRenameItem?.(detail.ids, detail),
        onDelete: (detail) => onDeleteItems?.(detail.ids, detail),
    });
    root.fileManager = fileManager;

    return root;

    function commandButton(label, icon, handler, primary = false, extraClass = '') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `plexistash-command${primary ? ' is-primary' : ''}${extraClass ? ` ${extraClass}` : ''}`;
        button.append(iconElement(icon), document.createTextNode(` ${label}`));
        if (typeof handler === 'function') button.addEventListener('click', handler);
        else button.disabled = true;
        return button;
    }
}

function renderStashViewToggle(viewMode, onChange) {
    const group = document.createElement('div');
    group.className = 'plexistash-view-toggle';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'View mode');
    for (const mode of STASH_VIEW_MODES) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'plexistash-view-toggle-btn';
        button.dataset.viewMode = mode;
        button.classList.toggle('is-active', viewMode === mode);
        button.setAttribute('aria-pressed', String(viewMode === mode));
        button.title = mode === 'grid' ? 'Grid view' : 'List view';
        button.setAttribute('aria-label', button.title);
        button.appendChild(iconElement(mode === 'grid' ? 'squares-four' : 'list-bullets'));
        button.addEventListener('click', () => {
            if (mode !== viewMode) onChange?.(mode);
        });
        group.appendChild(button);
    }
    return group;
}

/** Fill the sidebar storage card from the quota endpoint. */
export async function hydrateStashStorage(container) {
    const card = container?.querySelector?.('[data-stash-storage]');
    if (!card) return;
    try {
        const response = await getStorageQuota();
        if (response?.error) throw new Error(response.error.message || 'Unavailable');
        const status = response?.data && response.data.used_bytes != null ? response.data : response;
        card.replaceChildren();
        const head = document.createElement('div');
        head.className = 'plexistash-storage-head';
        const title = document.createElement('strong');
        title.textContent = 'Storage';
        const value = document.createElement('span');
        value.textContent = status.unlimited
            ? 'Unlimited'
            : `${formatStorageBytes(status.used_bytes)} / ${formatStorageBytes(status.limit_bytes)}`;
        head.append(title, value);
        card.appendChild(head);
        if (!status.unlimited && status.limit_bytes > 0) {
            const percent = Math.min(100, Number(status.percent_used) || 0);
            const track = document.createElement('div');
            track.className = 'plexistash-storage-track';
            track.setAttribute('role', 'progressbar');
            track.setAttribute('aria-label', 'Storage used');
            track.setAttribute('aria-valuemin', '0');
            track.setAttribute('aria-valuemax', '100');
            track.setAttribute('aria-valuenow', String(percent));
            track.setAttribute('aria-valuetext', `${percent}%`);
            const fill = document.createElement('div');
            fill.className = 'plexistash-storage-fill';
            fill.style.width = `${percent}%`;
            fill.classList.toggle('is-high', Number(status.percent_used) >= 85);
            track.appendChild(fill);
            card.appendChild(track);
            const source = document.createElement('span');
            source.className = 'plexistash-storage-source';
            source.textContent = status.source === 'override'
                ? 'Admin limit'
                : `Tier: ${status.tier || 'standard'}`;
            card.appendChild(source);
        }
        // Optional per-category breakdown from the quota endpoint. The bars
        // and legend are additive; totals above remain authoritative.
        const breakdown = renderStorageBreakdown({
            breakdown: status.breakdown || status.categories || status.usage_by_category,
            usedBytes: status.used_bytes,
            formatBytes: formatStorageBytes,
        });
        if (breakdown) card.appendChild(breakdown);
    } catch {
        card.replaceChildren();
        const failed = document.createElement('span');
        failed.className = 'plexistash-storage-loading';
        failed.textContent = 'Storage usage unavailable';
        card.appendChild(failed);
    }
}
