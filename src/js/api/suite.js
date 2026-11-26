/**
 * PlexiSuite platform API methods.
 *
 * The launcher is intentionally read-only in this first integration slice.
 * Stash mutations and Sum workbook operations will use dedicated contracts
 * rather than silently writing through the generic artifact endpoint.
 */

import { request } from './core.js';
import { searchDedup } from './search-dedup.js';

/**
 * Fetch the server-authoritative app catalog and capability projections.
 * @returns {Promise<ApiResponse<Object>>}
 */
async function getSuiteApps() {
  return request('GET', '/suite/apps', null, true);
}

/**
 * Fetch recent artifacts visible in the user's personal scope.
 * @param {number} [limit=24]
 * @returns {Promise<ApiResponse<Object>>}
 */
async function getSuiteRecentItems(limit = 24) {
  const bounded = Math.max(1, Math.min(50, Number(limit) || 24));
  return request('GET', `/suite/home/recent?limit=${bounded}`, null, false);
}

async function getSuitePinnedItems(limit = 24) {
  const bounded = Math.max(1, Math.min(50, Number(limit) || 24));
  return request('GET', `/suite/home/pinned?limit=${bounded}`, null, false);
}

async function getSuiteSharedItems(limit = 24) {
  const bounded = Math.max(1, Math.min(50, Number(limit) || 24));
  return request('GET', `/suite/home/shared?limit=${bounded}`, null, false);
}

async function getSuiteActivity(limit = 24) {
  const bounded = Math.max(1, Math.min(50, Number(limit) || 24));
  return request('GET', `/suite/home/activity?limit=${bounded}`, null, false);
}

async function searchSuite(query, limit = 24) {
  const bounded = Math.max(1, Math.min(50, Number(limit) || 24));
  const encoded = encodeURIComponent(String(query || '').trim());
  const endpoint = `/suite/search?q=${encoded}&limit=${bounded}`;
  // This endpoint opts out of the long-lived response cache (useCache=false),
  // so identical keystroke-settled queries would otherwise hit the network on
  // every retype. The short-TTL dedup restores the win without serving stale
  // results for the 60s response-cache window.
  return searchDedup.dedupe(endpoint, () => request('GET', endpoint, null, false));
}

export {
  getSuiteApps,
  getSuiteRecentItems,
  getSuitePinnedItems,
  getSuiteSharedItems,
  getSuiteActivity,
  searchSuite,
};
