/**
 * @fileoverview User audit log methods.
 * @module api/audit
 */

import { request } from './core.js';

/**
 * Get user audit logs.
 * @param {string|number} [serverId]
 * @param {string} [action]
 * @param {number} [limit=25]
 * @returns {Promise<ApiResponse<AuditLogEntry[]>>}
 */
async function getUserAuditLogs(serverId = null, action = null, limit = 25) {
  let url = `/features/users/@me/audit-logs?limit=${limit}`;
  if (serverId) url += `&server_id=${encodeURIComponent(String(serverId))}`;
  if (action) url += `&action=${encodeURIComponent(action)}`;
  return request("GET", url);
}

export {
  getUserAuditLogs,
  request,
};