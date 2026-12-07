/**
 * PlexiStash metadata API.
 *
 * File bytes are uploaded through the existing media API. These methods only
 * manage the Stash metadata and authorization domain.
 */

import { request, requestWithProgress } from './core.js';
import { state } from './state.js';
// The collections GET opts out of the response cache (useCache=false) and is
// issued by two components in one deep-linked Stash workspace mount: the
// domain-home loader and the workspace's collection picker. Those calls are
// sequential, so the coalesced in-flight GET layer cannot dedup them. Reuse the
// bounded, credential-scoped config memo instead: one real request per
// origin/identity/server within the short TTL.
import { fetchScopedConfig, configCacheKey } from './config-dedup.js';
import { credentialFingerprint } from './request-dedup.js';

function boundedLimit(value = 50) {
    return Math.max(1, Math.min(100, Number(value) || 50));
}

async function getStashItems({ limit = 50, offset = 0, search = '', scope = '', serverId = '', pinned, collectionId = '' } = {}) {
    const params = new URLSearchParams({
        limit: String(boundedLimit(limit)),
        offset: String(Math.max(0, Number(offset) || 0)),
    });
    if (search) params.set('search', String(search));
    if (scope) params.set('scope', String(scope));
    if (serverId !== '' && serverId !== null && serverId !== undefined) params.set('server_id', String(serverId));
    if (pinned !== undefined) params.set('pinned', pinned ? 'true' : 'false');
    if (collectionId !== '' && collectionId !== null && collectionId !== undefined) params.set('collection_id', String(collectionId));
    return request('GET', `/suite/stash/items?${params.toString()}`, null, false);
}

/**
 * Credential- and origin-scoped memo key for a single Stash item GET.
 * Mirrors stashCollectionsScope but keyed by item id: two components in one
 * deep-linked Stash item mount (the domain-workspace loader and the workspace's
 * authoritative re-fetch) issue the same credentialed GET
 * /suite/stash/items/:id (useCache=false). Those calls are sequential, so the
 * coalesced in-flight GET layer cannot dedup them. Refresh-after-mutation
 * callers keep using the raw getStashItem so they always see fresh data.
 * @param {string|number} itemId
 * @returns {string}
 */
export function stashItemScope(itemId) {
    const baseUrl = String(state.baseUrl || globalThis.window?.PLEXICHAT_API_URL || '');
    const identity = `${state.token || state.accessToken || ''}|${globalThis.window?.AppState?.currentUser?.id || ''}`;
    return `${configCacheKey(baseUrl, credentialFingerprint(identity))}|/suite/stash/items/item:${String(itemId ?? '')}`;
}

/**
 * Run a single Stash item loader through the bounded config memo. `load` and
 * `now` are injectable so a test can count real requests without a network.
 * @param {{itemId: string|number, load?: () => Promise<*>, now?: () => number}} opts
 * @returns {Promise<*>}
 */
export function getStashItemDeduped({ itemId, load, now } = {}) {
    return fetchScopedConfig({
        scope: stashItemScope(itemId),
        load: typeof load === 'function'
            ? load
            : () => request('GET', `/suite/stash/items/${encodeURIComponent(itemId)}`, null, false),
        ...(typeof now === 'function' ? { now } : {}),
    });
}

async function getStashItem(itemId) {
    return request('GET', `/suite/stash/items/${encodeURIComponent(itemId)}`, null, false);
}

async function createStashItem(body = {}) {
    return request('POST', '/suite/stash/items', body, false);
}

/**
 * Upload a file's bytes directly into Stash (creates a media object + a
 * ``file`` item).
 * @param {{title: string, filename: string, content: string, content_type?: string, scope?: string, description?: string, tags?: string[]}} body
 * @returns {Promise<ApiResponse<StashItem>>}
 */
async function uploadStashFile(body = {}) {
    return request('POST', '/suite/stash/upload', body, false);
}

/**
 * Same endpoint as {@link uploadStashFile} but via XHR so callers get real
 * upload progress events. Errors that occur before any bytes were sent carry
 * ``error.before_upload === true`` (see core.requestWithProgress) so callers
 * can fall back to the plain fetch path.
 *
 * @param {Object} body - Same payload as {@link uploadStashFile}.
 * @param {({loaded: number, total: number, percent: number}) => void} [onProgress]
 * @returns {Promise<ApiResponse<StashItem>>}
 */
async function uploadStashFileWithProgress(body = {}, onProgress = null) {
    return requestWithProgress('POST', '/suite/stash/upload', body, { onProgress });
}

async function updateStashItem(itemId, body = {}) {
    return request('PATCH', `/suite/stash/items/${encodeURIComponent(itemId)}`, body, false);
}

async function pinStashItem(itemId, pinned) {
    return request('POST', `/suite/stash/items/${encodeURIComponent(itemId)}/pin`, { pinned: Boolean(pinned) }, false);
}

/**
 * Drop cached signed capability URLs when a Stash authorization changes.
 *
 * Resolved thumbnail URLs are cached by item id in stash-home.js and a cache
 * hit runs no permission check. A trashed item or withdrawn grant must not
 * leave a still-unexpired URL minted under the old permission usable. The UI
 * module cannot be imported here (it pulls in upload.js -> this module), so
 * invoke its registered seam through window; the call is a no-op in contexts
 * that never mounted the Stash home.
 * @param {string|number} [itemId] when omitted, all cached URLs are dropped
 */
function invalidateCapability(itemId) {
    try { globalThis.window?.invalidateStashCapability?.(itemId); } catch { /* cache unavailable */ }
}

async function deleteStashItem(itemId) {
    const result = await request('DELETE', `/suite/stash/items/${encodeURIComponent(itemId)}`, null, false);
    if (!result?.error) invalidateCapability(itemId);
    return result;
}

async function restoreStashItem(itemId) {
    return request('POST', `/suite/stash/items/${encodeURIComponent(itemId)}/restore`, null, false);
}

/**
 * Credential- and origin-scoped memo key for the Stash collections config GET.
 * The raw bearer never enters the key: it is reduced to the same one-way
 * fingerprint the rest of the API dedup layer uses, combined with the signed-in
 * user id so a cookie-auth account switch cannot serve another user's data.
 * The endpoint and server id keep this entry separate from other config memos.
 * @param {string} [serverId]
 * @returns {string}
 */
export function stashCollectionsScope(serverId = '') {
    const baseUrl = String(state.baseUrl || globalThis.window?.PLEXICHAT_API_URL || '');
    const identity = `${state.token || state.accessToken || ''}|${globalThis.window?.AppState?.currentUser?.id || ''}`;
    return `${configCacheKey(baseUrl, credentialFingerprint(identity))}|/suite/stash/collections|${String(serverId ?? '')}`;
}

/**
 * Run a real collections loader through the bounded config memo. `load` and
 * `now` are injectable so a test can count real requests without a network.
 * @param {{serverId?: string, load: () => Promise<*>, now?: () => number}} opts
 * @returns {Promise<*>}
 */
export function getStashCollectionsDeduped({ serverId = '', load, now } = {}) {
    return fetchScopedConfig({
        scope: stashCollectionsScope(serverId),
        load,
        ...(typeof now === 'function' ? { now } : {}),
    });
}

async function getStashCollections(serverId = '') {
    const query = serverId === '' || serverId === null || serverId === undefined
        ? ''
        : `?server_id=${encodeURIComponent(String(serverId))}`;
    return getStashCollectionsDeduped({
        serverId,
        load: () => request('GET', `/suite/stash/collections${query}`, null, false),
    });
}

async function createStashCollection(body = {}) {
    return request('POST', '/suite/stash/collections', body, false);
}

async function getStashVersions(itemId, limit = 50) {
    return request('GET', `/suite/stash/items/${encodeURIComponent(itemId)}/versions?limit=${boundedLimit(limit)}`, null, false);
}

async function createStashVersion(itemId, body = {}) {
    return request('POST', `/suite/stash/items/${encodeURIComponent(itemId)}/versions`, body, false);
}

async function grantStashItem(itemId, body = {}) {
    return request('POST', `/suite/stash/items/${encodeURIComponent(itemId)}/grants`, body, false);
}

/**
 * Create a short-lived, one-time download ticket for an item/version.
 * @param {string|number} itemId
 * @param {string|number} [versionId]
 * @param {number} [ttlSeconds=300]
 * @returns {Promise<ApiResponse<{ticket: string, item_id: number, expires_at: number}>>}
 */
async function createStashDownloadTicket(itemId, versionId = null, ttlSeconds = 300) {
    const params = new URLSearchParams();
    if (versionId !== null && versionId !== undefined) {
        params.set('version_id', String(versionId));
    }
    params.set('ttl_seconds', String(Math.max(1, Math.min(300, Number(ttlSeconds) || 300))));
    return request('POST', `/suite/stash/items/${encodeURIComponent(itemId)}/download-ticket?${params.toString()}`, null, false);
}

/**
 * Redeem a one-time download ticket for the media URL.
 * @param {string} ticket
 * @returns {Promise<ApiResponse<{item_id: number, media_url: string|null, expires_at: number}>>}
 */
async function redeemStashDownloadTicket(ticket) {
    if (!ticket) return { error: { code: 400, message: 'Ticket is required' } };
    return request('POST', '/suite/stash/download-ticket/redeem', { ticket: String(ticket) }, false);
}

/**
 * Revoke a Stash grant.
 * @param {string|number} grantId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function revokeStashGrant(grantId) {
    if (grantId === undefined || grantId === null || grantId === '') {
        return { error: { code: 400, message: 'Grant id is required' } };
    }
    const result = await request('DELETE', `/suite/stash/grants/${encodeURIComponent(grantId)}`, null, false);
    // A grant id does not identify the item on this layer, so fail closed and
    // drop every cached capability URL rather than serve a stale one.
    if (!result?.error) invalidateCapability();
    return result;
}

export {
    getStashItems,
    getStashItem,
    createStashItem,
    uploadStashFile,
    uploadStashFileWithProgress,
    updateStashItem,
    pinStashItem,
    deleteStashItem,
    restoreStashItem,
    getStashCollections,
    createStashCollection,
    getStashVersions,
    createStashVersion,
    grantStashItem,
    createStashDownloadTicket,
    redeemStashDownloadTicket,
    revokeStashGrant,
};
