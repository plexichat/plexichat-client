/**
 * @fileoverview Bookmark methods.
 * @module api/bookmarks
 */

import { request } from './core.js';

/**
 * Add a bookmark.
 * @param {string|number} messageId
 * @param {string|number} conversationId
 * @param {string} [label]
 * @returns {Promise<ApiResponse<Bookmark>>}
 */
async function addBookmark(messageId, conversationId, label = null) {
  const data = { message_id: messageId, conversation_id: conversationId };
  if (label) data.label = label;
  return request("POST", "/features/bookmarks", data);
}

/**
 * Remove a bookmark.
 * @param {string|number} messageId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function removeBookmark(messageId) {
  return request("DELETE", `/features/bookmarks/${messageId}`);
}

/**
 * List bookmarks.
 * @param {string|number} [conversationId]
 * @param {number} [limit=50]
 * @returns {Promise<ApiResponse<Bookmark[]>>}
 */
async function listBookmarks(conversationId = null, limit = 50) {
  let url = `/features/bookmarks?limit=${limit}`;
  if (conversationId) url += `&conversation_id=${encodeURIComponent(String(conversationId))}`;
  return request("GET", url);
}

export {
  addBookmark,
  removeBookmark,
  listBookmarks,
  request,
};