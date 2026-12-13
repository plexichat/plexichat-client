/**
 * @fileoverview User management methods - profile, presence, data export, search.
 * @module api/users
 */

import { request, _getAccessToken, _getCached } from './core.js';
import { state } from './state.js';
import { prepareFetch } from './url-safety.js';

// Settings surface: the canonical implementations live in ./settings.js,
// the single source of truth for the generic KV store and the validated
// messaging-settings API. This module re-exports them with NO local copies
// (not even thin wrappers with their own endpoint strings) so
// messaging-owned keys (read_receipts_enabled, typing_indicators_enabled,
// compact_messages_enabled, allow_dms_from) can never drift between two
// divergent writers/readers again. Importing from './users.js' and from
// './settings.js' yields the identical function references.
import {
  getSettings,
  getSetting,
  setSettingsBulk,
  setSetting,
  deleteSetting,
  getMessagingSettings,
  updateMessagingSettings,
} from './settings.js';

/**
 * Reduce a server-supplied download filename to a single safe basename.
 *
 * Content-Disposition is derived data: a compromised or MITM'd server can put
 * path separators, control characters or quotes in it. Assigning that string
 * to an anchor's `download` attribute is a path-traversal / filename-injection
 * sink, so keep only the last path component and strip anything unsafe.
 *
 * @param {*} value
 * @param {string} [fallback]
 * @returns {string}
 */
function sanitizeDownloadFilename(value, fallback = "download.bin") {
  let name = typeof value === "string" ? value : "";
  try {
    name = decodeURIComponent(name);
  } catch {
    // A literal '%' is legal in a filename; keep the raw value on decode failure.
  }
  name = name.split(/[\\/]/).pop() || "";
  name = name.replace(/["'<>|]/g, "");
  // Char-code filter avoids a no-control-regex lint error, same result.
  name = Array.from(name).filter((ch) => {
    const code = ch.charCodeAt(0);
    return code >= 0x20 && code !== 0x7f;
  }).join("");
  name = name.replace(/^\.+/, "");
  return name.slice(0, 200) || fallback;
}

/**
 * Get current user profile.
 * @param {boolean} [useCache=true]
 * @returns {Promise<ApiResponse<User>>}
 */
async function getMe(useCache = true) {
  return request("GET", "/users/@me", null, useCache);
}

/**
 * Update current user profile (PATCH /users/@me).
 *
 * Account fields are handled by the auth module; profile fields are forwarded
 * to the profile manager. Omitted/null fields are left unchanged; an empty
 * string clears a text field ([] clears social_links).
 * @param {Object} data
 * @param {string} [data.username]
 * @param {string} [data.email]
 * @param {string} [data.avatar_url] - must reference the uploaded avatar (/api/v1/avatars/users/{userId})
 * @param {string} [data.bio] - "" clears
 * @param {string} [data.pronouns] - "" clears
 * @param {string} [data.location] - "" clears
 * @param {string} [data.timezone] - "" clears
 * @param {string} [data.banner_url] - "" clears
 * @param {string} [data.accent_color] - #RRGGBB; "" clears
 * @param {Array<{platform: string, url: string}>} [data.social_links] - [] clears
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
  // requestId is caller-controlled; encoding it keeps separators, query and
  // fragment characters from rewriting the endpoint path.
  const safeRequestId = encodeURIComponent(String(requestId));
  const url = `/users/@me/data-export/${safeRequestId}/download`;
  const headers = { Accept: "*/*" };

  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }
  const accessToken = _getAccessToken();
  if (accessToken) {
    headers["X-API-Access-Token"] = accessToken;
  }

  const prepared = prepareFetch(state.baseUrl + url, { credentials: "include", headers });
  if (!prepared) {
    return { error: { code: 0, message: "Refusing an unsafe fetch target" } };
  }

  try {
    // Use the *prepared* headers/credentials, never the originals. For a
    // cross-origin base URL prepareFetch() strips Authorization /
    // X-API-Access-Token and downgrades to credentials:"omit"; sending the raw
    // `headers` object with `credentials:"include"` here would hand the bearer
    // token and cookies to a different origin.
    const response = await fetch(prepared.url, {
      method: "GET",
      headers: prepared.headers,
      credentials: prepared.credentials,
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
    const filename = sanitizeDownloadFilename(
      filenameMatch ? filenameMatch[1] : `dsar_export_${safeRequestId}.bin`,
    );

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

  // User ids are caller/server-supplied strings. JSON.parse keeps a
  // "__proto__" key as an ordinary own property, so `results[id] = value` on a
  // fresh `{}` would invoke the inherited setter and reparent the returned
  // object — inherited keys (e.g. `isAdmin`) would then look like batch results
  // to every caller. Drop prototype-dangerous ids at this boundary, matching
  // the gateway receive boundary and the id normalizers.
  const UNSAFE_RESULT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const results = {};
  const uncachedIds = [];
  const store = (id, value) => {
    const key = String(id);
    if (UNSAFE_RESULT_KEYS.has(key)) return;
    results[key] = value;
  };

  for (const id of userIds) {
    const cached = _getCached(`GET:/users/${id}`);
    if (cached) {
      store(id, cached);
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
          if (!user.error) store(id, user);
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
 * @param {string} [customStatusExpiry] - Preset token (30m, 1h, 4h, 8h, 1d,
 *   7d) or ISO-8601 instant; the server caps it at 7 days.
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function updatePresence(status, customStatus = null, customEmoji = null, customStatusExpiry = null) {
  const data = { status };
  // null/undefined means "leave the stored custom status alone" (a
  // status-only update). An explicit empty string means "clear it": the
  // server only touches the custom status when the field is present, so
  // dropping empty values here made the settings form's cleared fields a
  // no-op and the old status survived the save.
  if (customStatus !== null && customStatus !== undefined) data.custom_status = customStatus;
  if (customEmoji !== null && customEmoji !== undefined) data.custom_emoji = customEmoji;
  if (customStatusExpiry) data.custom_status_expiry = customStatusExpiry;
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

/**
 * Get the caller's private note about a user.
 *
 * Owner-scoped on the server: returns the signed-in user's own note about
 * `userId` (`note: null` when none exists), never anyone else's. The GET
 * bypasses the response cache so a note saved or deleted moments ago in
 * the same session is never masked by a stale cached payload.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<{id: string|null, target_user_id: string, note: string|null, created_at: number|null, updated_at: number|null}>>}
 */
async function getPrivateNoteAboutUser(userId) {
  const safeUserId = encodeURIComponent(String(userId));
  return request("GET", `/users/${safeUserId}/note`, null, false);
}

/**
 * Create or replace the caller's private note about a user.
 * @param {string|number} userId
 * @param {string} note - 1-10000 characters (server-enforced cap)
 * @returns {Promise<ApiResponse<{id: string, target_user_id: string, note: string, created_at: number, updated_at: number}>>}
 */
async function savePrivateNoteAboutUser(userId, note) {
  const safeUserId = encodeURIComponent(String(userId));
  return request("PUT", `/users/${safeUserId}/note`, { note });
}

/**
 * Delete the caller's private note about a user.
 * @param {string|number} userId
 * @returns {Promise<ApiResponse<{success: boolean, message?: string}>>}
 */
async function deletePrivateNoteAboutUser(userId) {
  const safeUserId = encodeURIComponent(String(userId));
  return request("DELETE", `/users/${safeUserId}/note`);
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
  getPrivateNoteAboutUser,
  savePrivateNoteAboutUser,
  deletePrivateNoteAboutUser,
};