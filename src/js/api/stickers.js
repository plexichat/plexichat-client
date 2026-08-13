/**
 * @fileoverview Sticker methods.
 * @module api/stickers
 */

import { request } from './core.js';
import { state } from './state.js';
import { logout } from './auth.js';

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
  if (!state.accessToken) {
    console.error("No access token available for sticker creation");
    return { error: { message: "Not authenticated" } };
  }

  try {
    const formData = new FormData();
    formData.append("name", name);
    formData.append("image", imageFile);
    if (tags) formData.append("tags", tags);

    const response = await fetch(
      `${state.baseUrl}/servers/${serverId}/stickers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${state.accessToken}`,
        },
        // Mirror the shared API client so cookie-based auth sessions do not
        // get a spurious 401 when no bearer token is in play.
        credentials: "include",
        body: formData,
      },
    );

    if (response.status === 401) {
      logout();
      if (window.location.pathname !== "/") {
        window.location.href = "/";
      }
      return { error: { message: "Session expired" } };
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return (
        errorData || { error: { message: `HTTP error ${response.status}` } }
      );
    }

    return await response.json();
  } catch (err) {
    console.error("Create sticker error:", err);
    return { error: { message: err.message || "Network error" } };
  }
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
  formData.append("message_id", messageId);
  return request("POST", `/stickers/${stickerId}/send`, formData);
}

export {
  getServerStickers,
  createSticker,
  deleteSticker,
  trackStickerUsage,
};