/**
 * @fileoverview User management methods - profile, presence, data export, search.
 * @module api/users
 */

import { request, _getAccessToken, _getCached, registerSessionCleanup } from './core.js';
import { state } from './state.js';

/** @type {Object<string, *>} */
let _settingQueue = {};
let _settingWaiters = [];

/** @type {number|null} */
let _settingTimeout = null;

function clearSettingQueue() {
  if (_settingTimeout) clearTimeout(_settingTimeout);
  _settingTimeout = null;
  _settingQueue = {};
  const waiters = _settingWaiters;
  _settingWaiters = [];
  waiters.forEach(({ resolve }) => resolve({ error: { code: 0, message: "Session ended" } }));
}

registerSessionCleanup(clearSettingQueue);

/**
 * Get current user profile.
 * @param {boolean} [useCache=true]
 * @returns {Promise<ApiResponse<User>>}
 */
async function getMe(useCache = true) {
  return request("GET", "/users/@me", null, useCache);
}

/**
 * Update current user profile.
 * @param {Object} data
 * @param {string} [data.username]
 * @param {string} [data.email]
 * @param {string} [data.avatar_url]
 * @param {string} [data.bio]
 * @returns {Promise<ApiResponse<User>>}
 */
async function updateMe(data) {
  return request("PATCH", "/users/@me", data);
}

/**
 * Delete current user account.
 * @param {string} password
 * @param {string} [code=null] - 2FA code if enabled
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteAccount(password, code = null) {
  return request("DELETE", "/users/@me", { password, code });
}

/**
 * Request data export (GDPR Article 20).
 * @param {string} password
 * @param {string} [format="json"]
 * @returns {Promise<ApiResponse<DataExportRequest>>}
 */
async function requestDataExport(password, format = "json") {
  return request("POST", "/users/@me/data-export", { password, format });
}

/**
 * List data export requests.
 * @returns {Promise<ApiResponse<DataExportRequest[]>>}
 */
async function getDataExports() {
  return request("GET", "/users/@me/data-export");
}

/**
 * Get data export status.
 * @param {string|number} requestId
 * @returns {Promise<ApiResponse<DataExportRequest>>}
 */
async function getDataExportStatus(requestId) {
  return request("GET", `/users/@me/data-export/${requestId}`);
}

/**
 * Cancel a pending data export.
 * @param {string|number} requestId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function cancelDataExport(requestId) {
  return request("DELETE", `/users/@me/data-export/${requestId}`);
}

/**
 * Download a ready data export as Blob.
 * @param {string|number} requestId
 * @returns {Promise<{blob: Blob, filename: string, checksum: string, size: number, format: string} | ApiResponse<never>>}
 */
async function downloadDataExport(requestId) {
  const url = `/users/@me/data-export/${requestId}/download`;
  const headers = { Accept: "*/*" };

  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }
  const accessToken = _getAccessToken();
  if (accessToken) {
    headers["X-API-Access-Token"] = accessToken;
  }

  try {
    const response = await fetch(state.baseUrl + url, {
      method: "GET",
      headers,
      credentials: "include",
    });

    if (!response.ok) {
      let errMsg = `Download failed (${response.status})`;
      try {
        const errBody = await response.json();
        errMsg = errBody.error?.message || errMsg;
      } catch {
        // body wasn't JSON
      }
      return {
        error: {
          code: response.status,
          message: errMsg,
        },
      };
    }

    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
    const filename = filenameMatch
      ? filenameMatch[1]
      : `dsar_export_${requestId}.bin`;

    return {
      blob,
      filename,
      checksum: response.headers.get("X-DSAR-Checksum") || "",
      size: Number(response.headers.get("Content-Length") || blob.size || 0),
      format:
        (response.headers.get("Content-Type") || "").includes("zip")
          ? "zip"
          : "json",
    };
  } catch (error) {
    return { error: { code: 0, message: error.message } };
  }
}

/**
 * Get a user by ID.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<User>>}
 */
async function getUser(userId) {
  return request("GET", `/users/${userId}`);
}

/**
 * Search user by exact username.
 * @param {string} username
 * @returns {Promise<ApiResponse<User>>}
 */
async function searchUserByUsername(username) {
  return request(
    "GET",
    `/users/search?username=${encodeURIComponent(username)}`,
  );
}

/**
 * Batch fetch multiple users.
 * @param {Array<string|number>} userIds
 * @returns {Promise<Object<string|number, User>>}
 */
async function getUsersBatch(userIds) {
  if (!userIds || userIds.length === 0) return {};

  const results = {};
  const uncachedIds = [];

  for (const id of userIds) {
    const cached = _getCached(`GET:/users/${id}`);
    if (cached) {
      results[id] = cached;
    } else {
      uncachedIds.push(id);
    }
  }

  if (uncachedIds.length > 0) {
    const batchSize = 5;
    for (let i = 0; i < uncachedIds.length; i += batchSize) {
      const batch = uncachedIds.slice(i, i + batchSize);
      const promises = batch.map((id) =>
        getUser(id).then((user) => {
          if (!user.error) results[id] = user;
          return user;
        }),
      );
      await Promise.all(promises);
    }
  }

  return results;
}

/**
 * Update current user's presence.
 * @param {string} status - 'online', 'idle', 'dnd', 'offline'
 * @param {string} [customStatus]
 * @param {string} [customEmoji]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function updatePresence(status, customStatus = null, customEmoji = null) {
  const data = { status };
  if (customStatus) data.custom_status = customStatus;
  if (customEmoji) data.custom_emoji = customEmoji;
  return request("PUT", "/users/@me/presence", data);
}

/**
 * Get a user's presence.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<Presence>>}
 */
async function getPresence(userId) {
  return request("GET", `/users/${userId}/presence`);
}

/**
 * Get current user's feature flags / tier info.
 * @returns {Promise<ApiResponse<UserFeatures>>}
 */
async function getMyFeatures() {
  return request("GET", "/users/@me/features", null, true);
}

/**
 * Get current user's settings.
 * @returns {Promise<ApiResponse<UserSettings>>}
 */
async function getSettings() {
  return request("GET", "/users/@me/settings");
}

/**
 * Get a specific setting by key.
 * @param {string} key
 * @returns {Promise<ApiResponse<{key: string, value: *}>>}
 */
async function getSetting(key) {
  return request(
    "GET",
    `/users/@me/settings/${encodeURIComponent(key)}`,
  );
}

/**
 * Set multiple settings at once.
 * @param {Object} settings
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function setSettingsBulk(settings) {
  if (!settings || Object.keys(settings).length === 0)
    return { success: true };
  return request("PUT", "/users/@me/settings/bulk", settings);
}

/**
 * Set a single setting with optional coalescing.
 * @param {string} key
 * @param {*} value
 * @param {boolean} [coalesce=true]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function setSetting(key, value, coalesce = true) {
  if (!coalesce) {
    return request(
      "PUT",
      `/users/@me/settings/${encodeURIComponent(key)}`,
      { value },
    );
  }
  return new Promise((resolve, reject) => {
    _settingWaiters.push({ resolve, reject });
    _settingQueue[key] = value;

    if (_settingTimeout) {
      clearTimeout(_settingTimeout);
    }

    _settingTimeout = setTimeout(async () => {
      const batch = { ..._settingQueue };
      _settingQueue = {};
      _settingTimeout = null;
      const waiters = _settingWaiters;
      _settingWaiters = [];

      try {
        const result = await request(
          "PUT",
          "/users/@me/settings/bulk",
          batch,
        );
        waiters.forEach(({ resolve: resolveWaiter }) => resolveWaiter(result));
      } catch (err) {
        waiters.forEach(({ reject: rejectWaiter }) => rejectWaiter(err));
      }
    }, 500);
  });
}

/**
 * Delete a setting.
 * @param {string} key
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteSetting(key) {
  return request(
    "DELETE",
    `/users/@me/settings/${encodeURIComponent(key)}`,
  );
}

/**
 * Get messaging settings.
 * @returns {Promise<ApiResponse<{allow_dms_from: string, read_receipts_enabled: boolean, typing_indicators_enabled: boolean, compact_messages_enabled: boolean}>>}
 */
async function getMessagingSettings() {
  return request("GET", "/users/@me/messaging-settings");
}

/**
 * Update messaging settings.
 * @param {Object} data
 * @param {('everyone'|'friends'|'none')} [data.allow_dms_from]
 * @param {boolean} [data.read_receipts_enabled]
 * @param {boolean} [data.typing_indicators_enabled]
 * @param {boolean} [data.compact_messages_enabled]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function updateMessagingSettings(data) {
  return request("PATCH", "/users/@me/messaging-settings", data);
}

/**
 * Get DM channels for current user.
 * @returns {Promise<ApiResponse<Channel[]>>}
 */
async function getDMChannels() {
  return request("GET", "/users/@me/channels");
}

/**
 * Create a DM channel with a user.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<Channel>>}
 */
async function createDM(userId) {
  return request("POST", "/users/@me/channels", {
    recipient_id: userId,
  });
}

/**
 * Search messages in a channel.
 * @param {string|number} channelId
 * @param {string} query
 * @param {number} [limit=25]
 * @returns {Promise<ApiResponse<Message[]>>}
 */
async function searchMessages(channelId, query, limit = 25) {
  return request(
    "GET",
    `/channels/${channelId}/messages/search?content=${encodeURIComponent(query)}&limit=${limit}`,
  );
}

/**
 * Get current user's profile (extended).
 * @returns {Promise<ApiResponse<UserProfile>>}
 */
async function getUserProfile(userId) {
  return request("GET", `/features/users/${userId}/profile`);
}

/**
 * Update current user's profile.
 * @param {Object} data
 * @returns {Promise<ApiResponse<UserProfile>>}
 */
async function updateMyProfile(data) {
  return request("PATCH", "/features/users/@me/profile", data);
}

export {
  getMe,
  updateMe,
  deleteAccount,
  requestDataExport,
  getDataExports,
  getDataExportStatus,
  cancelDataExport,
  downloadDataExport,
  getUser,
  searchUserByUsername,
  getUsersBatch,
  updatePresence,
  getPresence,
  getMyFeatures,
  getSettings,
  getSetting,
  setSettingsBulk,
  setSetting,
  deleteSetting,
  getMessagingSettings,
  updateMessagingSettings,
  getDMChannels,
  createDM,
  searchMessages,
  getUserProfile,
  updateMyProfile,
};