/**
 * @fileoverview Role management methods.
 * @module api/roles
 */

import { request } from './core.js';

/**
 * Get roles for a server.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Role[]>>}
 */
async function getRoles(serverId) {
  return request("GET", `/servers/${serverId}/roles`);
}

/**
 * Create a role.
 * @param {string|number} serverId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Role>>}
 */
async function createRole(serverId, data) {
  return request("POST", `/servers/${serverId}/roles`, data);
}

/**
 * Update a role.
 * @param {string|number} serverId
 * @param {string|number} roleId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Role>>}
 */
async function updateRole(serverId, roleId, data) {
  return request("PATCH", `/servers/${serverId}/roles/${roleId}`, data);
}

/**
 * Delete a role.
 * @param {string|number} serverId
 * @param {string|number} roleId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteRole(serverId, roleId) {
  return request("DELETE", `/servers/${serverId}/roles/${roleId}`);
}

/**
 * Assign a role to a member.
 * @param {string|number} serverId
 * @param {string|number} memberId
 * @param {string|number} roleId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function assignRole(serverId, memberId, roleId) {
  return request(
    "PUT",
    `/servers/${serverId}/members/${memberId}/roles/${roleId}`,
  );
}

/**
 * Remove a role from a member.
 * @param {string|number} serverId
 * @param {string|number} memberId
 * @param {string|number} roleId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function removeRole(serverId, memberId, roleId) {
  return request(
    "DELETE",
    `/servers/${serverId}/members/${memberId}/roles/${roleId}`,
  );
}

export {
  getRoles,
  createRole,
  updateRole,
  deleteRole,
  assignRole,
  removeRole,
  request,
};