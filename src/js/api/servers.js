/**
 * @fileoverview Server management methods.
 * @module api/servers
 */

import { request, _getAccessToken } from './core.js';
import { state } from './state.js';
import { logout } from './auth.js';
import { uploadFile } from './media.js';

/**
 * Get list of servers for current user.
 * @returns {Promise<ApiResponse<Server[]>>}
 */
async function getServers() {
  return request("GET", "/servers/");
}

/**
 * Create a new server.
 * @param {string} name
 * @param {string} [description]
 * @param {string} [iconUrl]
 * @returns {Promise<ApiResponse<Server>>}
 */
async function createServer(name, description = null, iconUrl = null) {
  const data = { name };
  if (description) data.description = description;
  if (iconUrl) data.icon_url = iconUrl;
  return request("POST", "/servers/", data);
}

/**
 * Get a server by ID.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Server>>}
 */
async function getServer(serverId) {
  return request("GET", `/servers/${serverId}`);
}

/**
 * Update a server.
 * @param {string|number} serverId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Server>>}
 */
async function updateServer(serverId, data) {
  return request("PATCH", `/servers/${serverId}`, data);
}

/**
 * Delete a server.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteServer(serverId) {
  return request("DELETE", `/servers/${serverId}`);
}

/**
 * Get channels for a server.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Channel[]>>}
 */
async function getServerChannels(serverId) {
  return request("GET", `/servers/${serverId}/channels`);
}

/**
 * Get server members with pagination.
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
 * Kick a member from server.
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
 * Leave a server (self-removal). Uses the dedicated leave endpoint which does
 * not require the "kick members" permission.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function leaveServer(serverId) {
  return request("POST", `/servers/${serverId}/leave`);
}

/**
 * Ban a member from server.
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
 * Unban a member from server.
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

/**
 * Get server roles.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Role[]>>}
 */
async function getRoles(serverId) {
  return request("GET", `/servers/${serverId}/roles`);
}

/**
 * Create a server role.
 * @param {string|number} serverId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Role>>}
 */
async function createRole(serverId, data) {
  return request("POST", `/servers/${serverId}/roles`, data);
}

/**
 * Update a server role.
 * @param {string|number} serverId
 * @param {string|number} roleId
 * @param {Object} data
 * @returns {Promise<ApiResponse<Role>>}
 */
async function updateRole(serverId, roleId, data) {
  return request("PATCH", `/servers/${serverId}/roles/${roleId}`, data);
}

/**
 * Delete a server role.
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

/**
 * Get server emojis.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Emoji[]>>}
 */
async function getServerEmojis(serverId) {
  return request("GET", `/servers/${serverId}/emojis`);
}

/**
 * Get emoji usage counts.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Object<string, number>>>}
 */
async function getEmojiCounts(serverId) {
  return request("GET", `/servers/${serverId}/emojis/counts`);
}

/**
 * Get a single emoji.
 * @param {string|number} serverId
 * @param {string|number} emojiId
 * @returns {Promise<ApiResponse<Emoji>>}
 */
async function getEmoji(serverId, emojiId) {
  return request("GET", `/servers/${serverId}/emojis/${emojiId}`);
}

/**
 * Create a server emoji.
 * @param {string|number} serverId
 * @param {string} name
 * @param {File} imageFile
 * @returns {Promise<ApiResponse<Emoji>>}
 */
async function createEmoji(serverId, name, imageFile) {
  if (!state.token) {
    console.error("No access token available for emoji creation");
    return { error: { message: "Not authenticated" } };
  }

  try {
    const formData = new FormData();
    formData.append("name", name);
    formData.append("image", imageFile);

    const headers = {
      Authorization: `Bearer ${state.token}`,
      "X-Plexichat-Request": "1",
    };
    const accessToken = _getAccessToken();
    if (accessToken) {
      headers["X-API-Access-Token"] = accessToken;
    }

    const response = await fetch(
      `${state.baseUrl}/servers/${serverId}/emojis`,
      {
        method: "POST",
        headers,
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
  } catch (error) {
    console.error("Create emoji error:", error);
    return { error: { message: error.message || "Network error" } };
  }
}

/**
 * Update a server emoji.
 * @param {string|number} serverId
 * @param {string|number} emojiId
 * @param {string} name
 * @returns {Promise<ApiResponse<Emoji>>}
 */
async function updateEmoji(serverId, emojiId, name) {
  return request("PATCH", `/servers/${serverId}/emojis/${emojiId}`, {
    name,
  });
}

/**
 * Delete a server emoji.
 * @param {string|number} serverId
 * @param {string|number} emojiId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteEmoji(serverId, emojiId) {
  return request("DELETE", `/servers/${serverId}/emojis/${emojiId}`);
}

/**
 * Get server stickers.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Sticker[]>>}
 */
async function getServerStickers(serverId) {
  return request("GET", `/servers/${serverId}/stickers`);
}

/**
 * Create a server sticker.
 * @param {string|number} serverId
 * @param {string} name
 * @param {File} imageFile
 * @param {string} [tags]
 * @returns {Promise<ApiResponse<Sticker>>}
 */
async function createSticker(serverId, name, imageFile, tags = null) {
  if (!state.token) {
    console.error("No access token available for sticker creation");
    return { error: { message: "Not authenticated" } };
  }

  try {
    const formData = new FormData();
    formData.append("name", name);
    formData.append("image", imageFile);
    if (tags) formData.append("tags", tags);

    const headers = {
      Authorization: `Bearer ${state.token}`,
      "X-Plexichat-Request": "1",
    };
    const accessToken = _getAccessToken();
    if (accessToken) {
      headers["X-API-Access-Token"] = accessToken;
    }

    const response = await fetch(
      `${state.baseUrl}/servers/${serverId}/stickers`,
      {
        method: "POST",
        headers,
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

  const headers = { "X-Plexichat-Request": "1" };
  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }
  const accessToken = _getAccessToken();
  if (accessToken) {
    headers["X-API-Access-Token"] = accessToken;
  }

  try {
    const response = await fetch(
      `${state.baseUrl}/stickers/${stickerId}/send`,
      {
        method: "POST",
        headers,
        credentials: "include",
        body: formData,
      },
    );
    return await response.json();
  } catch (error) {
    return { error: { code: 0, message: error.message } };
  }
}

/**
 * Get server audit log.
 * @param {string|number} serverId
 * @param {number} [limit=50]
 * @returns {Promise<ApiResponse<AuditLogEntry[]>>}
 */
async function getAuditLog(serverId, limit = 50) {
  return request(
    "GET",
    `/servers/${serverId}/audit-logs?limit=${limit}`,
  );
}

/**
 * Get server automod rules.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<AutomodRule[]>>}
 */
async function getServerAutomodRules(serverId) {
  return request(
    "GET",
    `/servers/${serverId}/automod/rules`,
    null,
    false,
  );
}

/**
 * Create an automod rule.
 * @param {string|number} serverId
 * @param {Object} data
 * @returns {Promise<ApiResponse<AutomodRule>>}
 */
async function createAutomodRule(serverId, data) {
  return request("POST", `/servers/${serverId}/automod/rules`, data);
}

/**
 * Update an automod rule.
 * @param {string|number} serverId
 * @param {string|number} ruleId
 * @param {Object} data
 * @returns {Promise<ApiResponse<AutomodRule>>}
 */
async function updateAutomodRule(serverId, ruleId, data) {
  return request(
    "PATCH",
    `/servers/${serverId}/automod/rules/${ruleId}`,
    data,
  );
}

/**
 * Delete an automod rule.
 * @param {string|number} serverId
 * @param {string|number} ruleId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteAutomodRule(serverId, ruleId) {
  return request(
    "DELETE",
    `/servers/${serverId}/automod/rules/${ruleId}`,
  );
}

/**
 * Get server automod violations.
 * @param {string|number} serverId
 * @param {string|number} [userId]
 * @param {number} [limit=50]
 * @param {string|number} [before]
 * @returns {Promise<ApiResponse<AutomodViolation[]>>}
 */
async function getServerAutomodViolations(
  serverId,
  userId = null,
  limit = 50,
  before = null,
) {
  let url = `/servers/${serverId}/automod/violations?limit=${limit}`;
  if (userId) url += `&user_id=${userId}`;
  if (before) url += `&before=${before}`;
  return request("GET", url, null, false);
}

/**
 * Get a single server automod violation (used by the audit-log link on
 * AutoMod-removed message tombstones).
 * @param {string|number} serverId
 * @param {string|number} violationId
 * @returns {Promise<ApiResponse<AutomodViolation>>}
 */
async function getServerAutomodViolation(serverId, violationId) {
  return request("GET", `/servers/${serverId}/automod/violations/${violationId}`, null, false);
}

/**
 * Get server invites.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Invite[]>>}
 */
async function getServerInvites(serverId) {
  return request("GET", `/servers/${serverId}/invites`);
}

/**
 * Get server webhooks.
 * @param {string|number} serverId
 * @returns {Promise<ApiResponse<Webhook[]>>}
 */
async function getServerWebhooks(serverId) {
  return request("GET", `/servers/${serverId}/webhooks`);
}

/**
 * Upload server icon.
 * @param {string|number} serverId
 * @param {File} file
 * @returns {Promise<ApiResponse<{icon_url: string}>>}
 */
async function uploadServerIcon(serverId, file) {
  return uploadFile(`/servers/${serverId}/icon`, file);
}

export {
  getServers,
  createServer,
  getServer,
  updateServer,
  deleteServer,
  getServerChannels,
  getServerMembers,
  getMyPermissions,
  updateMember,
  kickMember,
  leaveServer,
  banMember,
  unbanMember,
  getBans,
  getRoles,
  createRole,
  updateRole,
  deleteRole,
  assignRole,
  removeRole,
  getServerEmojis,
  getEmojiCounts,
  getEmoji,
  createEmoji,
  updateEmoji,
  deleteEmoji,
  getServerStickers,
  createSticker,
  deleteSticker,
  trackStickerUsage,
  getAuditLog,
  getServerAutomodRules,
  createAutomodRule,
  updateAutomodRule,
  deleteAutomodRule,
  getServerAutomodViolations,
  getServerAutomodViolation,
  getServerInvites,
  getServerWebhooks,
  uploadServerIcon,
};