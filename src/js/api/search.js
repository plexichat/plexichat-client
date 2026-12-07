/**
 * @fileoverview Global search API - wraps /search/* endpoints.
 * Bridges src/core/search to the client. Low-resource default is
 * Postgres/SQLite FTS (no extra container); meilisearch/elastic are
 * optional profile-gated high-resource backends with automatic fallback.
 * @module api/search
 */

import { request } from './core.js';
import { searchDedup, invalidateSearchCache } from './search-dedup.js';

/**
 * Search messages globally with advanced query syntax.
 * Supports filters: from:user, in:channel, before:date, after:date,
 * has:link/image/file, mentions:user, pinned:true, "exact phrase"
 * @param {string} query
 * @param {Object} [opts]
 * @param {string|number} [opts.conversationId]
 * @param {string|number} [opts.serverId]
 * @param {string|number} [opts.channelId]
 * @param {string|number} [opts.authorId]
 * @param {number} [opts.limit=25]
 * @param {string} [opts.cursor]
 * @returns {Promise<{results: Message[], next_cursor: string|null}>}
 */
async function searchMessagesGlobal(query, opts = {}) {
  const params = new URLSearchParams();
  params.set('query', query);
  if (opts.conversationId) params.set('conversation_id', String(opts.conversationId));
  if (opts.serverId) params.set('server_id', String(opts.serverId));
  if (opts.channelId) params.set('channel_id', String(opts.channelId));
  if (opts.authorId) params.set('author_id', String(opts.authorId));
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.cursor) params.set('cursor', opts.cursor);
  const endpoint = `/search/messages?${params.toString()}`;
  return searchDedup.dedupe(endpoint, () => request('GET', endpoint));
}

/**
 * Search users globally.
 * @param {string} query
 * @param {Object} [opts]
 * @param {string|number} [opts.serverId]
 * @param {number} [opts.limit=25]
 * @param {string} [opts.cursor]
 */
async function searchUsersGlobal(query, opts = {}) {
  const params = new URLSearchParams();
  params.set('query', query);
  if (opts.serverId) params.set('server_id', String(opts.serverId));
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.cursor) params.set('cursor', opts.cursor);
  const endpoint = `/search/users?${params.toString()}`;
  return searchDedup.dedupe(endpoint, () => request('GET', endpoint));
}

/**
 * Search public servers.
 * @param {string} query
 * @param {Object} [opts]
 * @param {string} [opts.category]
 * @param {number} [opts.limit=25]
 * @param {string} [opts.cursor]
 */
async function searchServersGlobal(query, opts = {}) {
  const params = new URLSearchParams();
  params.set('query', query);
  if (opts.category) params.set('category', opts.category);
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.cursor) params.set('cursor', opts.cursor);
  const endpoint = `/search/servers?${params.toString()}`;
  return searchDedup.dedupe(endpoint, () => request('GET', endpoint));
}

/**
 * Get search suggestions (filter autocomplete + history).
 * @param {string} partial
 * @param {number} [limit=10]
 */
async function getSearchSuggestions(partial, limit = 10) {
  const params = new URLSearchParams();
  params.set('q', partial);
  params.set('limit', String(limit));
  const endpoint = `/search/suggestions?${params.toString()}`;
  return searchDedup.dedupe(endpoint, () => request('GET', endpoint));
}

/**
 * List public discovery servers.
 * @param {Object} [opts]
 * @param {string} [opts.category]
 * @param {number} [opts.limit=25]
 * @param {number} [opts.offset=0]
 */
async function listPublicServers(opts = {}) {
  const params = new URLSearchParams();
  if (opts.category) params.set('category', opts.category);
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.offset) params.set('offset', String(opts.offset));
  const qs = params.toString();
  return request('GET', `/search/discovery/servers${qs ? `?${qs}` : ''}`);
}

/**
 * Get server discovery categories.
 */
async function getDiscoveryCategories() {
  return request('GET', '/search/discovery/categories');
}

/**
 * Get search backend health/stats. Used by Docker diagnostics and
 * client low-resource badge (postgres/sqlite vs meilisearch/elastic).
 * @returns {Promise<{enabled:boolean,backend:string,indexer:string,healthy:boolean,stats:Object}>}
 */
async function getSearchHealth() {
  return request('GET', '/search/health');
}

/**
 * List the current user's saved searches.
 * @returns {Promise<{saved_searches: Array, max: number}|{error: Object}>}
 */
async function listSavedSearches() {
  // Always re-read: a just-saved or just-deleted entry must never come back
  // from the GET cache.
  return request('GET', '/search/saved-searches', null, false);
}

/**
 * Save a search query together with the scope it was run under.
 * @param {string} name
 * @param {string} query
 * @param {string} [scope] - channel | server | global
 * @returns {Promise<{success: boolean, saved_search: Object}|{error: Object}>}
 */
async function createSavedSearch(name, query, scope) {
  const body = { name, query };
  if (scope) body.scope = scope;
  return request('POST', '/search/saved-searches', body);
}

/**
 * Delete one of the current user's saved searches.
 * @param {string|number} searchId
 * @returns {Promise<{success: boolean}|{error: Object}>}
 */
async function deleteSavedSearch(searchId) {
  return request(
    'DELETE',
    `/search/saved-searches/${encodeURIComponent(String(searchId))}`,
  );
}

export {
  searchMessagesGlobal,
  searchUsersGlobal,
  searchServersGlobal,
  getSearchSuggestions,
  listPublicServers,
  getDiscoveryCategories,
  getSearchHealth,
  listSavedSearches,
  createSavedSearch,
  deleteSavedSearch,
  invalidateSearchCache,
};
