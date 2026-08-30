/**
 * @fileoverview Admin Security methods.
 * @module api/security
 */

import { request } from './core.js';

/**
 * Get blocked IPs (admin).
 * @returns {Promise<ApiResponse<BlockedIP[]>>}
 */
async function adminGetBlockedIPs() {
  return request("GET", "/admin/security/blocked-ips", null, false);
}

/**
 * Block an IP (admin).
 * @param {string} ipAddress
 * @param {string} [reason]
 * @param {number} [durationHours]
 * @returns {Promise<ApiResponse<BlockedIP>>}
 */
async function adminBlockIP(ipAddress, reason = null, durationHours = null) {
  return request("POST", "/admin/security/block-ip", {
    ip_address: ipAddress,
    reason,
    duration_hours: durationHours,
  });
}

/**
 * Unblock an IP (admin).
 * @param {string} ipAddress
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function adminUnblockIP(ipAddress) {
  return request(
    "DELETE",
    `/admin/security/unblock-ip/${encodeURIComponent(ipAddress)}`,
  );
}

/**
 * Force logout a user (admin).
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function adminForceLogout(userId) {
  // Snowflake IDs exceed Number.MAX_SAFE_INTEGER — never coerce through
  // parseInt; the backend schema expects a string here anyway.
  return request("POST", "/admin/security/force-logout", {
    user_id: String(userId),
  });
}

/**
 * Logout all users (admin).
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function adminLogoutAllUsers() {
  return request("POST", "/admin/security/logout-all");
}

export {
  adminGetBlockedIPs,
  adminBlockIP,
  adminUnblockIP,
  adminForceLogout,
  adminLogoutAllUsers,
  request,
};