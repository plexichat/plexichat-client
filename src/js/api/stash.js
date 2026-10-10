/**
 * PlexiStash metadata API.
 *
 * File bytes are uploaded through the existing media API. These methods only
 * manage the Stash metadata and authorization domain.
 */

import { request, requestWithProgress } from './core.js';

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

async function deleteStashItem(itemId) {
    return request('DELETE', `/suite/stash/items/${encodeURIComponent(itemId)}`, null, false);
}

async function restoreStashItem(itemId) {
    return request('POST', `/suite/stash/items/${encodeURIComponent(itemId)}/restore`, null, false);
}

async function getStashCollections(serverId = '') {
    const query = serverId === '' || serverId === null || serverId === undefined
        ? ''
        : `?server_id=${encodeURIComponent(String(serverId))}`;
    return request('GET', `/suite/stash/collections${query}`, null, false);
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
    return request('DELETE', `/suite/stash/grants/${encodeURIComponent(grantId)}`, null, false);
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
