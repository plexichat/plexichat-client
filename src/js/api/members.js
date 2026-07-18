/**
 * @fileoverview Server member management methods.
 * @module api/members
 */

import { request } from './core.js';

/**
 * Get server members.
 * @param {string|number} serverId
 * @param {number} [limit=100]
 * @param {string|number} [after]
 * @returns {Promise<ApiResponse<{items: ServerMember[], has_more: boolean}>>}
 */
async function getServerMembers(serverId, limit = 100, after = null) {
  let url = `/servers/${serverId}/members?limit=${limit}`;
  if (after) url += `&after=${after}`;
  return request("GET", url);
}

/**
 * Get current user's permissions in a server.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Permissions>>}
 */
async function getMyPermissions(serverId) {
  return request("GET", `/servers/${serverId}/permissions`);
}

/**
 * Update a server member.
 * @param {string|number} serverId
 * @param {string|number} userId
 * @param {Object} data
 * @returns {Promise<ApiResponse<ServerMember>>}
 */
async function updateMember(serverId, userId, data) {
  return request(
    "PATCH",
    `/servers/${serverId}/members/${userId}`,
    data,
  );
}

/**
 * Kick a member.
 * @param {string|number} serverId
 * @param {string|number} userId
 * @param {string} [reason]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function kickMember(serverId, userId, reason = null) {
  return request("DELETE", `/servers/${serverId}/members/${userId}`, {
    reason,
  });
}

/**
 * Ban a member.
 * @param {string|number} serverId
 * @param {string|number} userId
 * @param {string} [reason]
 * @param {number} [deleteMessageDays=0]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function banMember(serverId, userId, reason = null, deleteMessageDays = 0) {
  return request("PUT", `/servers/${serverId}/bans/${userId}`, {
    reason,
    delete_message_days: deleteMessageDays,
  });
}

/**
 * Unban a member.
 * @param {string|number} serverId
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function unbanMember(serverId, userId) {
  return request("DELETE", `/servers/${serverId}/bans/${userId}`);
}

/**
 * Get server bans.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<BanEntry[]>>}
 */
async function getBans(serverId) {
  return request("GET", `/servers/${serverId}/bans`);
}

export {
  getServerMembers,
  getMyPermissions,
  updateMember,
  kickMember,
  banMember,
  unbanMember,
  getBans,
  request,
};