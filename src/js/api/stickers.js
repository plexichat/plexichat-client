/**
 * @fileoverview Sticker methods.
 * @module api/stickers
 */

import { request, requestUpload } from './core.js';

/**
 * Get stickers for a server.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Sticker[]>>}
 */
async function getServerStickers(serverId) {
  return request("GET", `/servers/${serverId}/stickers`);
}

/**
 * Create a sticker.
 * @param {string|number} serverId
 * @param {string} name
 * @param {File} imageFile
 * @param {string} [tags]
 * @returns {Promise<ApiResponse<Sticker>>}
 */
async function createSticker(serverId, name, imageFile, tags = null) {
  const formData = new FormData();
  formData.append("name", name);
  formData.append("image", imageFile);
  if (tags) formData.append("tags", tags);

  // A missing bearer token is not "not authenticated": cookie-only sessions
  // carry no token in state, and the old guard refused them outright. The
  // shared pipeline attaches whatever credential exists and lets the server
  // decide; it also refreshes a 401 instead of force-logging-out.
  return requestUpload(`/servers/${serverId}/stickers`, formData);
}

/**
 * Delete a sticker.
 * @param {string|number} stickerId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteSticker(stickerId) {
  return request("DELETE", `/stickers/${stickerId}`);
}

/**
 * Track sticker usage.
 * @param {string|number} stickerId
 * @param {string|number} messageId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function trackStickerUsage(stickerId, messageId) {
  const formData = new FormData();
  formData.append("message_id", String(messageId));
  return request("POST", `/stickers/${stickerId}/send`, formData);
}

export {
  getServerStickers,
  createSticker,
  deleteSticker,
  trackStickerUsage,
};