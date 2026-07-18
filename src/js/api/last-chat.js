/**
 * @fileoverview Last chat position methods.
 * @module api/last-chat
 */

import { request } from './core.js';

/**
 * Save last chat position.
 * @param {string|number} conversationId
 * @param {string|number} [lastMessageId]
 * @param {number} [scrollPosition]
 * @returns {Promise<ApiResponse<LastChat>>}
 */
async function saveLastChat(
  conversationId,
  lastMessageId = null,
  scrollPosition = null,
) {
  const data = { conversation_id: conversationId };
  if (lastMessageId) data.last_message_id = lastMessageId;
  if (scrollPosition != null) data.scroll_position = scrollPosition;
  return request("PUT", "/features/users/@me/last-chat", data);
}

/**
 * Get last chat position.
 * @returns {Promise<ApiResponse<LastChat>>}
 */
async function getLastChat() {
  return request("GET", "/features/users/@me/last-chat");
}

/**
 * Get recent chats.
 * @param {number} [limit=10]
 * @returns {Promise<ApiResponse<{conversation_id: string|number, last_message_id: string|number, updated_at: string}[]>>}
 */
async function getRecentChats(limit = 10) {
  return request("GET", `/features/users/@me/recent-chats?limit=${limit}`);
}

export {
  saveLastChat,
  getLastChat,
  getRecentChats,
  request,
};