/**
 * @fileoverview Invite management methods.
 * @module api/invites
 */

import { request } from './core.js';

/**
 * Create an invite.
 * @param {string|number} channelId
 * @param {number} [maxAge=86400]
 * @param {number} [maxUses=0]
 * @param {boolean} [temporary=false]
 * @returns {Promise<ApiResponse<Invite>>}
 */
async function createInvite(
  channelId,
  maxAge = 86400,
  maxUses = 0,
  temporary = false,
) {
  return request("POST", `/channels/${channelId}/invites`, {
    max_age: maxAge,
    max_uses: maxUses,
    temporary,
  });
}

/**
 * Get an invite by code.
 * @param {string} inviteCode
 * @returns {Promise<ApiResponse<Invite>>}
 */
async function getInvite(inviteCode) {
  return request("GET", `/channels/invites/${inviteCode}`);
}

/**
 * Join a server via invite.
 * @param {string} inviteCode
 * @returns {Promise<ApiResponse<Server>>}
 */
async function joinServer(inviteCode) {
  return request("POST", `/channels/invites/${inviteCode}`);
}

/**
 * Delete an invite.
 * @param {string} inviteCode
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteInvite(inviteCode) {
  return request("DELETE", `/channels/invites/${inviteCode}`);
}

/**
 * Get server invites.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Invite[]>>}
 */
async function getServerInvites(serverId) {
  return request("GET", `/servers/${serverId}/invites`);
}

export {
  createInvite,
  getInvite,
  joinServer,
  deleteInvite,
  getServerInvites,
  request,
};