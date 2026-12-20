/**
 * @fileoverview Settings methods.
 * @module api/settings
 */

import { request, registerSessionCleanup } from './core.js';

/**
 * Messaging-owned setting keys.
 *
 * SINGLE SOURCE OF TRUTH: these keys are owned by the validated
 * messaging-settings API (PATCH /users/@me/messaging-settings), NOT by the
 * generic key-value store (PUT /users/@me/settings/bulk). Writing them to
 * both stores guaranteed drift (parity dual-store conflict), so every write
 * and read below routes them to the messaging API. `ui/theme.js` mirrors
 * this list for its debounced writer; the regression tests pin the two
 * lists identical so they cannot diverge again.
 */
const MESSAGING_SETTING_KEYS = new Set([
  'read_receipts_enabled',
  'typing_indicators_enabled',
  'compact_messages_enabled',
  'allow_dms_from',
]);

/** Boolean-valued subset of {@link MESSAGING_SETTING_KEYS}. */
const MESSAGING_BOOLEAN_KEYS = new Set([
  'read_receipts_enabled',
  'typing_indicators_enabled',
  'compact_messages_enabled',
]);

/**
 * Keys that must never be used as plain-object property names. A stored
 * settings object (JSON.parse keeps `__proto__` as an own key) or a caller can
 * otherwise change the prototype of the coalescing queue / split buckets via
 * bracket assignment, silently dropping writes and inheriting attacker-chosen
 * values on later lookups.
 */
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_SETTING_KEY_CHARS = 512;

/** True only for a key safe to use as an own property of a coalescing map. */
function isSafeCoalesceKey(key) {
  return typeof key === 'string' && key.length > 0 &&
    key.length <= MAX_SETTING_KEY_CHARS && !UNSAFE_OBJECT_KEYS.has(key);
}

/**
 * Whether a key is owned by the validated messaging-settings API.
 * @param {string} key
 * @returns {boolean}
 */
function isMessagingSettingKey(key) {
  return MESSAGING_SETTING_KEYS.has(key);
}

/**
 * Split a settings object into messaging-owned keys (validated API) and
 * generic keys (KV bulk store).
 * @param {Object} settings
 * @returns {{messaging: Object, kv: Object}}
 */
function splitMessagingSettings(settings) {
  // Null-prototype buckets: even if an unsafe key slips through, assigning it
  // cannot reparent the bucket or make later lookups inherit poisoned values.
  const messaging = Object.create(null);
  const kv = Object.create(null);
  for (const [key, value] of Object.entries(settings || {})) {
    if (!isSafeCoalesceKey(key)) continue;
    (isMessagingSettingKey(key) ? messaging : kv)[key] = value;
  }
  return { messaging, kv };
}

/**
 * Normalize messaging-settings payload values: the boolean toggles accept
 * real booleans but legacy callers pass 'true'/'false' strings (e.g. via
 * `e.target.checked.toString()`); coerce those instead of sending a
 * string the validator would reject. `allow_dms_from` is an enum string
 * and passes through untouched.
 * @param {Object} data
 * @returns {Object}
 */
function normalizeMessagingData(data) {
  const out = { ...(data || {}) };
  for (const key of MESSAGING_BOOLEAN_KEYS) {
    if (out[key] === 'true') out[key] = true;
    else if (out[key] === 'false') out[key] = false;
  }
  return out;
}

/**
 * Get all settings.
 * @returns {Promise<ApiResponse<UserSettings>>}
 */
async function getSettings() {
  return request("GET", "/users/@me/settings");
}

/**
 * Get a specific setting.
 *
 * Messaging-owned keys are read from the validated messaging-settings API
 * (single source of truth), never from the KV store, so reads cannot
 * silently prefer a stale KV copy over the bulk API.
 * @param {string} key
 * @returns {Promise<ApiResponse<{key: string, value: *}>>}
 */
async function getSetting(key) {
  if (isMessagingSettingKey(key)) {
    const result = await getMessagingSettings();
    if (result && result.error) return result;
    return { key, value: result ? result[key] : undefined };
  }
  return request(
    "GET",
    `/users/@me/settings/${encodeURIComponent(key)}`,
  );
}

/**
 * Set multiple settings at once.
 *
 * Messaging-owned keys are split out and sent to the validated
 * messaging-settings API; only the remainder goes to the KV bulk store.
 * This keeps ONE source of truth per key with no divergent write paths.
 * @param {Object} settings
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function setSettingsBulk(settings) {
  if (!settings || Object.keys(settings).length === 0)
    return { success: true };
  const { messaging, kv } = splitMessagingSettings(settings);
  const hasMessaging = Object.keys(messaging).length > 0;
  const hasKv = Object.keys(kv).length > 0;
  if (hasMessaging && !hasKv) {
    return updateMessagingSettings(messaging);
  }
  if (hasKv && !hasMessaging) {
    return request("PUT", "/users/@me/settings/bulk", settings);
  }
  // Mixed batch: one validated-API call plus one KV call. Either failing
  // fails the batch so callers never assume a half-persisted state.
  const [msgResult, kvResult] = await Promise.all([
    updateMessagingSettings(messaging),
    request("PUT", "/users/@me/settings/bulk", kv),
  ]);
  if ((msgResult && msgResult.error) || (kvResult && kvResult.error)) {
    const failures = {
      ...(msgResult && msgResult.error ? { _messaging: msgResult.error } : {}),
      ...(kvResult && kvResult.error ? { _kv: kvResult.error } : {}),
    };
    return { error: failures._messaging || failures._kv, failures };
  }
  return kvResult;
}

/**
 * Set a single setting with optional coalescing.
 *
 * Messaging-owned keys (read_receipts_enabled, typing_indicators_enabled,
 * compact_messages_enabled, allow_dms_from) bypass the KV coalescing queue
 * and go straight to the validated messaging-settings API: the KV store
 * must never hold a divergent copy. All other keys coalesce into the KV
 * bulk endpoint as before.
 * @param {string} key
 * @param {*} value
 * @param {boolean} [coalesce=true]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
const SETTING_DEBOUNCE_MS = 500;
const SETTING_MAX_WAIT_MS = 2000;
let _settingQueue = Object.create(null);
let _settingTimeout = null;
let _settingWaiters = [];
let _settingFirstQueuedAt = 0;
// Who queued each coalesced key. These maps are module-level and survive a
// same-tab account switch while the API client is re-pointed at the new
// session, so a write queued by user A must not fire under user B.
let _settingQueueOwners = Object.create(null);

// A write queued before the session resolves belongs to nobody in particular:
// the first account that appears adopts it. A write owned by a different
// concrete account is a real switch and is dropped.
const ANONYMOUS_SETTING_OWNER = 'anonymous';

function _currentSettingOwner() {
  try {
    const appState = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
    const user = appState && appState.currentUser;
    const id = user ? (user.id ?? user.user_id) : null;
    return id == null || id === '' ? ANONYMOUS_SETTING_OWNER : String(id);
  } catch {
    return ANONYMOUS_SETTING_OWNER;
  }
}

function _accountSwitchError() {
  return new Error('Setting write cancelled: signed-in account changed');
}

/**
 * Detach the queued batch and its waiters, keeping only writes owned by the
 * current account. Waiters for dropped keys reject so callers never treat a
 * discarded write as persisted (and can revert an optimistic UI change).
 * @returns {{batch: Object, waiters: Array<{key: string, resolve: Function, reject: Function}>}}
 */
function _takeOwnedSettingQueue() {
  const owner = _currentSettingOwner();
  const batch = Object.create(null);
  for (const key of Object.keys(_settingQueue)) {
    const queuedOwner = _settingQueueOwners[key];
    if (queuedOwner === owner || queuedOwner === ANONYMOUS_SETTING_OWNER) {
      batch[key] = _settingQueue[key];
    }
  }
  _settingQueue = Object.create(null);
  _settingQueueOwners = Object.create(null);
  const batchKeys = new Set(Object.keys(batch));
  const kept = [];
  for (const waiter of _settingWaiters) {
    if (batchKeys.has(waiter.key)
        && (waiter.owner === owner || waiter.owner === ANONYMOUS_SETTING_OWNER)) {
      kept.push(waiter);
    } else {
      waiter.reject(_accountSwitchError());
    }
  }
  _settingWaiters = [];
  return { batch, waiters: kept };
}

function _flushSettingQueue() {
  if (!_settingTimeout && Object.keys(_settingQueue).length === 0) return;
  if (_settingTimeout) {
    clearTimeout(_settingTimeout);
    _settingTimeout = null;
  }
  _settingFirstQueuedAt = 0;
  const { batch, waiters } = _takeOwnedSettingQueue();
  if (Object.keys(batch).length === 0) return;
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
  if (isMessagingSettingKey(key)) {
    // Deprecated path (warn, don't break): callers historically wrote these
    // keys to the KV store. Route to the validated API instead so no second
    // copy can drift.
    if (typeof console !== "undefined" && typeof console.warn === "function") {
      console.warn(
        `[settings] '${key}' is owned by the messaging-settings API; ` +
        `not writing to the KV store. Use updateMessagingSettings() directly.`,
      );
    }
    return updateMessagingSettings({ [key]: value });
  }
  // The coalescing path uses `key` as a plain-object property name. Reject
  // prototype-pollution keys (and non-string/oversized keys) so a bad key can
  // never reparent the queue or be inherited by later batches.
  if (!isSafeCoalesceKey(key)) {
    return Promise.reject(new Error('Unsafe setting key'));
  }
  if (!coalesce) {
    // Ordering fix: flush any pending coalesced batch first so its older
    // values do not overwrite this direct write after it lands.
    if (Object.keys(_settingQueue).length > 0) {
      if (_settingTimeout) {
        clearTimeout(_settingTimeout);
        _settingTimeout = null;
      }
      _settingFirstQueuedAt = 0;
      const { batch: pendingBatch, waiters: pendingWaiters } = _takeOwnedSettingQueue();
      try {
        if (Object.keys(pendingBatch).length > 0) {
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
        }
      } catch (err) {
        pendingWaiters.forEach(({ reject: r }) => r(err));
      }
    }
    return request("PUT", `/users/@me/settings/${encodeURIComponent(key)}`, { value });
  }
  const owner = _currentSettingOwner();
  return new Promise((resolve, reject) => {
    _settingWaiters.push({ key, owner, resolve, reject });
    _settingQueue[key] = value;
    _settingQueueOwners[key] = owner;
    if (!_settingFirstQueuedAt) _settingFirstQueuedAt = Date.now();
    _scheduleSettingFlush();
  });
}

/**
 * Delete a setting.
 *
 * Messaging-owned keys have no validated-API delete endpoint and the KV
 * store must never hold them, so deleting one from the KV store would only
 * touch a divergent copy. Fail closed with a deprecation error instead of
 * silently preferring the wrong store; disable/clear the toggle via
 * updateMessagingSettings() instead.
 * @param {string} key
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function deleteSetting(key) {
  if (isMessagingSettingKey(key)) {
    if (typeof console !== "undefined" && typeof console.warn === "function") {
      console.warn(
        `[settings] '${key}' is owned by the messaging-settings API, which has no delete endpoint; ` +
        `not deleting from the KV store. Use updateMessagingSettings() instead.`,
      );
    }
    return {
      error: {
        code: 400,
        message: `'${key}' is owned by the messaging-settings API and cannot be deleted via the KV store`,
      },
    };
  }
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
 *
 * Canonical writer for all messaging-owned keys (the single source of
 * truth). Boolean toggles are normalized from legacy 'true'/'false'
 * strings so stringly-typed callers cannot trigger validator 400s.
 * @param {Object} data
 * @param {('everyone'|'friends'|'none')} [data.allow_dms_from]
 * @param {boolean} [data.read_receipts_enabled]
 * @param {boolean} [data.typing_indicators_enabled]
 * @param {boolean} [data.compact_messages_enabled]
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function updateMessagingSettings(data) {
  return request("PATCH", "/users/@me/messaging-settings", normalizeMessagingData(data));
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
  _settingQueue = Object.create(null);
  _settingQueueOwners = Object.create(null);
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
  MESSAGING_SETTING_KEYS,
  MESSAGING_BOOLEAN_KEYS,
  isMessagingSettingKey,
  isSafeCoalesceKey,
  splitMessagingSettings,
  normalizeMessagingData,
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