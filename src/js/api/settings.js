/**
 * @fileoverview Settings methods.
 * @module api/settings
 */

import { request, registerSessionCleanup } from './core.js';

/**
 * Get all settings.
 * @returns {Promise<ApiResponse<UserSettings>>}
 */
async function getSettings() {
  return request("GET", "/users/@me/settings");
}

/**
 * Get a specific setting.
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
    _settingWaiters.push({ key, resolve, reject });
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
        const failures = (result && result.failures) || {};
        waiters.forEach(
          ({ key: waiterKey, resolve: resolveWaiter, reject: rejectWaiter }) => {
            if (failures[waiterKey]) {
              rejectWaiter(new Error(failures[waiterKey] || "Failed to set setting"));
            } else {
              resolveWaiter(result);
            }
          },
        );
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
 * @returns {Promise<ApiResponse<{dm_open: boolean, allow_strangers: boolean}>>}
 */
async function getMessagingSettings() {
  return request("GET", "/users/@me/messaging-settings");
}

/**
 * Update messaging settings.
 * @param {Object} data
 * @param {boolean} [data.dm_open]
 * @param {boolean} [data.allow_strangers]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function updateMessagingSettings(data) {
  return request("PATCH", "/users/@me/messaging-settings", data);
}

/**
 * Get password requirements (public).
 * @returns {Promise<ApiResponse<PasswordRequirements>>}
 */
async function getPasswordRequirements() {
  return request("GET", "/auth/password-requirements", null, true);
}

let _settingQueue = {};
let _settingTimeout = null;
let _settingWaiters = [];

function clearSettingQueue() {
  if (_settingTimeout) clearTimeout(_settingTimeout);
  _settingTimeout = null;
  _settingQueue = {};
  const waiters = _settingWaiters;
  _settingWaiters = [];
  waiters.forEach(({ resolve }) => resolve({ error: { code: 0, message: "Session ended" } }));
}

registerSessionCleanup(clearSettingQueue);

export {
  getSettings,
  getSetting,
  setSettingsBulk,
  setSetting,
  deleteSetting,
  getMessagingSettings,
  updateMessagingSettings,
  getPasswordRequirements,
  _settingQueue,
  _settingTimeout,
  request,
};