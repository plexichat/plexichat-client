/**
 * @fileoverview Session management methods.
 * @module api/sessions
 */

import { request } from './core.js';

/**
 * Get active sessions for current user.
 * @returns {Promise<ApiResponse<Session[]>>}
 */
async function getSessions() {
  return request("GET", "/auth/sessions", null, false);
}

/**
 * Revoke a specific session.
 * @param {string|number} sessionId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function revokeSession(sessionId) {
  return request("DELETE", `/auth/sessions/${sessionId}`);
}

export {
  getSessions,
  revokeSession,
  request,
};