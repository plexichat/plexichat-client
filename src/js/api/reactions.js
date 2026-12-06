/**
 * @fileoverview Reaction methods + custom emoji (low-resource: DB+RustFS, no extra container).
 * @module api/reactions
 */

import { request } from './core.js';

/**
 * Add a reaction to a message.
 * @param {string|number} channelId
 * @param {string|number} messageId
 * @param {string} emoji
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function addReaction(channelId, messageId, emoji) {
  return request(
    "PUT",
    `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
  );
}

/**
 * Remove a reaction from a message.
 * @param {string|number} channelId
 * @param {string|number} messageId
 * @param {string} emoji
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function removeReaction(channelId, messageId, emoji) {
  return request(
    "DELETE",
    `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
  );
}

/**
 * Get reactions for a message.
 * @param {string|number} channelId
 * @param {string|number} messageId
 * @returns {Promise<ApiResponse<Reaction[]>>}
 */
async function getReactions(channelId, messageId) {
  return request(
    "GET",
    `/channels/${channelId}/messages/${messageId}/reactions`,
  );
}

/**
 * Get users who reacted with a specific emoji.
 * @param {string|number} channelId
 * @param {string|number} messageId
 * @param {string} emoji
 * @param {number} [limit=50]
 * @param {string|number} [after]
 * @returns {Promise<ApiResponse<{users: User[], has_more: boolean}>>}
 */
async function getReactionUsers(
  channelId,
  messageId,
  emoji,
  limit = 50,
  after = null,
) {
  let url = `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}?limit=${limit}`;
  if (after) url += `&after=${after}`;
  return request("GET", url);
}

// --- Custom emoji (server-scoped, low-resource) ---
async function getServerEmojis(serverId) {
  return request("GET", `/servers/${serverId}/emojis`);
}
async function getServerEmoji(serverId, emojiId) {
  return request("GET", `/servers/${serverId}/emojis/${emojiId}`);
}
async function getEmojiCounts(serverId) {
  return request("GET", `/servers/${serverId}/emojis/counts`);
}
async function createCustomEmoji(serverId, name, file) {
  const form = new FormData();
  form.append("name", name);
  form.append("image", file);
  return request("POST", `/servers/${serverId}/emojis`, form, true);
}
async function updateCustomEmoji(serverId, emojiId, name) {
  return request("PATCH", `/servers/${serverId}/emojis/${emojiId}`, { name });
}
async function deleteCustomEmoji(serverId, emojiId) {
  return request("DELETE", `/servers/${serverId}/emojis/${emojiId}`);
}

export {
  addReaction,
  removeReaction,
  getReactions,
  getReactionUsers,
  getServerEmojis,
  getServerEmoji,
  getEmojiCounts,
  createCustomEmoji,
  updateCustomEmoji,
  deleteCustomEmoji,
  request,
};
