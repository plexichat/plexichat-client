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
const SETTING_DEBOUNCE_MS = 500;
const SETTING_MAX_WAIT_MS = 2000;
let _settingQueue = {};
let _settingTimeout = null;
let _settingWaiters = [];
let _settingFirstQueuedAt = 0;

function _flushSettingQueue() {
  if (!_settingTimeout && Object.keys(_settingQueue).length === 0) return;
  if (_settingTimeout) {
    clearTimeout(_settingTimeout);
    _settingTimeout = null;
  }
  const batch = { ..._settingQueue };
  _settingQueue = {};
  _settingFirstQueuedAt = 0;
  const waiters = _settingWaiters;
  _settingWaiters = [];
  // Fire without blocking the caller's stack; each waiter's promise
  // settles via resolve/reject below.
  (async () => {
    try {
      const result = await request("PUT", "/users/@me/settings/bulk", batch);
      // Bulk-level error -> reject all waiters (M1 fix)
      if (result && result.error) {
        const msg = result.error.message || result.error.code || "Failed to set settings";
        waiters.forEach(({ reject: r }) => r(new Error(String(msg))));
        return;
      }
      const failures = (result && result.failures) || {};
      // Also handle result.failures being absent but result.error present
      // inside failures map. Any truthy failure rejects that waiter.
      waiters.forEach(({ key: waiterKey, resolve: rs, reject: rj }) => {
        if (failures[waiterKey]) {
          rj(new Error(failures[waiterKey] || "Failed to set setting"));
        } else {
          rs(result);
        }
      });
    } catch (err) {
      waiters.forEach(({ reject: r }) => r(err));
    }
  })();
}

function _scheduleSettingFlush() {
  if (_settingTimeout) clearTimeout(_settingTimeout);
  const elapsed = _settingFirstQueuedAt ? Date.now() - _settingFirstQueuedAt : 0;
  // Throttle fallback: if queue has been pending >= MAX_WAIT, flush ASAP
  // to bound starvation under continuous coalesced writes.
  const delay = elapsed >= SETTING_MAX_WAIT_MS ? 0 : SETTING_DEBOUNCE_MS;
  _settingTimeout = setTimeout(_flushSettingQueue, delay);
}

async function setSetting(key, value, coalesce = true) {
  if (!coalesce) {
    // Ordering fix: flush any pending coalesced batch first so its older
    // values do not overwrite this direct write after it lands.
    if (Object.keys(_settingQueue).length > 0) {
      const pendingBatch = { ..._settingQueue };
      _settingQueue = {};
      const pendingWaiters = _settingWaiters;
      _settingWaiters = [];
      if (_settingTimeout) {
        clearTimeout(_settingTimeout);
        _settingTimeout = null;
      }
      _settingFirstQueuedAt = 0;
      try {
        const res = await request("PUT", "/users/@me/settings/bulk", pendingBatch);
        if (res && res.error) {
          pendingWaiters.forEach(({ reject: r }) => r(new Error(String(res.error.message || res.error.code || "Bulk save failed"))));
        } else {
          const failures = (res && res.failures) || {};
          pendingWaiters.forEach(({ key: wk, resolve: rs, reject: rj }) => {
            if (failures[wk]) rj(new Error(failures[wk] || "Failed to set setting"));
            else rs(res);
          });
        }
      } catch (err) {
        pendingWaiters.forEach(({ reject: r }) => r(err));
      }
    }
    return request("PUT", `/users/@me/settings/${encodeURIComponent(key)}`, { value });
  }
  return new Promise((resolve, reject) => {
    _settingWaiters.push({ key, resolve, reject });
    _settingQueue[key] = value;
    if (!_settingFirstQueuedAt) _settingFirstQueuedAt = Date.now();
    _scheduleSettingFlush();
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
 * Get password requirements (public).
 * @returns {Promise<ApiResponse<PasswordRequirements>>}
 */
async function getPasswordRequirements() {
  return request("GET", "/auth/password-requirements", null, true);
}

function clearSettingQueue() {
  if (_settingTimeout) clearTimeout(_settingTimeout);
  _settingTimeout = null;
  _settingQueue = {};
  _settingFirstQueuedAt = 0;
  const waiters = _settingWaiters;
  _settingWaiters = [];
  // Session ended -> reject so callers don't treat it as success (M6)
  waiters.forEach(({ reject }) => reject(new Error("Session ended")));
}

registerSessionCleanup(clearSettingQueue);

// Flush coalesced settings before the page unloads or becomes hidden so
// debounced writes are not lost (debounce starvation / beforeunload loss).
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  const _flushOnHide = () => {
    if (Object.keys(_settingQueue).length > 0) _flushSettingQueue();
  };
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") _flushOnHide();
  });
  window.addEventListener("beforeunload", _flushOnHide);
  window.addEventListener("pagehide", _flushOnHide);
}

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