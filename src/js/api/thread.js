/**
 * @fileoverview Thread slowmode methods.
 * @module api/thread
 */

import { request } from './core.js';


/**
 * Set thread slowmode.
 * @param {string|number} threadId
 * @param {number} intervalMs
 * @returns {Promise<ApiResponse<ThreadSlowmode>>}
 */
async function setThreadSlowmode(threadId, intervalMs) {
  return request("PUT", `/features/threads/${threadId}/slowmode`, {
    interval_ms: intervalMs,
  });
}

/**
 * Get thread slowmode.
 * @param {string|number} threadId
 * @returns {Promise<ApiResponse<ThreadSlowmode>>}
 */
async function getThreadSlowmode(threadId) {
  return request("GET", `/features/threads/${threadId}/slowmode`);
}

export {
  setThreadSlowmode,
  getThreadSlowmode,
  request,
};