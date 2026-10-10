/**
 * @fileoverview Relationship (friends, blocks) methods.
 * @module api/relationships
 */

import { request } from './core.js';
import { invalidateCache } from './core.js';

/**
 * Get current user's relationships.
 * @returns {Promise<ApiResponse<Relationship[]>>}
 */
async function getRelationships() {
  return request("GET", "/relationships/@me");
}

/**
 * Send a friend request.
 * @param {string|number} userId
 * @param {string} [message]
 * @returns {Promise<ApiResponse<Relationship>>}
 */
async function sendFriendRequest(userId, message = null) {
  const data = { user_id: userId };
  if (message) data.message = message;
  const result = await request("POST", "/relationships", data);
  if (!result.error) invalidateCache("/relationships");
  return result;
}

/**
 * Accept a friend request.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<Relationship>>}
 */
async function acceptFriendRequest(userId) {
  const result = await request("PUT", `/relationships/${userId}/accept`);
  if (!result.error) {
    invalidateCache("/relationships");
  }
  return result;
}

/**
 * Remove a friend/relationship.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function removeRelationship(userId) {
  const result = await request("DELETE", `/relationships/${userId}`);
  if (!result.error) invalidateCache("/relationships");
  return result;
}

/**
 * Block a user.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<Relationship>>}
 */
async function blockUser(userId) {
  const result = await request("POST", "/relationships/block", { user_id: userId });
  if (!result.error) invalidateCache("/relationships");
  return result;
}

/**
 * Get friend requests (incoming).
 * @returns {Promise<ApiResponse<Relationship[]>>}
 */
async function getIncomingFriendRequests() {
  const relationships = await getRelationships();
  if (relationships.error) return relationships;
  return {
    ...relationships,
    data: relationships.data.filter(r => r.type === 'pending_incoming'),
  };
}

/**
 * Get sent friend requests (outgoing).
 * @returns {Promise<ApiResponse<Relationship[]>>}
 */
async function getOutgoingFriendRequests() {
  const relationships = await getRelationships();
  if (relationships.error) return relationships;
  return {
    ...relationships,
    data: relationships.data.filter(r => r.type === 'pending_outgoing'),
  };
}

/**
 * Get blocked users.
 * @returns {Promise<ApiResponse<Relationship[]>>}
 */
async function getBlockedUsers() {
  const relationships = await getRelationships();
  if (relationships.error) return relationships;
  return {
    ...relationships,
    data: relationships.data.filter(r => r.type === 'blocked'),
  };
}

/**
 * Decline a friend request.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function declineFriendRequest(userId) {
  const result = await request("DELETE", `/relationships/${userId}`);
  if (!result.error) invalidateCache("/relationships");
  return result;
}

/**
 * Cancel a sent friend request.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function cancelFriendRequest(userId) {
  const result = await request("DELETE", `/relationships/${userId}`);
  if (!result.error) invalidateCache("/relationships");
  return result;
}

export {
  getRelationships,
  sendFriendRequest,
  acceptFriendRequest,
  removeRelationship,
  blockUser,
  getIncomingFriendRequests,
  getOutgoingFriendRequests,
  getBlockedUsers,
  declineFriendRequest,
  cancelFriendRequest,
  request,
  invalidateCache,
};