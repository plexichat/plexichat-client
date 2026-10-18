/**
 * @fileoverview Push token methods.
 * @module api/push
 */

import { request } from './core.js';

/**
 * Register a push token.
 * @param {string} token
 * @param {string} platform - 'ios', 'android', 'web'
 * @param {string} [deviceId]
 * @param {string} [appVersion]
 * @param {string} [p256dh] - Web Push P-256 public key
 * @param {string} [auth] - Web Push auth secret
 * @returns {Promise<ApiResponse<PushToken>>}
 */
async function registerPushToken(token, platform, deviceId = null, appVersion = null, p256dh = null, auth = null) {
  const data = { token, platform };
  if (deviceId) data.device_id = deviceId;
  if (appVersion) data.app_version = appVersion;
  if (p256dh) data.p256dh = p256dh;
  if (auth) data.auth = auth;
  return request("POST", "/features/push/tokens", data);
}

/**
 * Unregister a push token by its raw value.
 * @param {string} token
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function unregisterPushToken(token) {
  return request("DELETE", `/features/push/tokens/${encodeURIComponent(token)}`);
}

/**
 * Unregister a push token by its list-response id (preferred: raw tokens are
 * sanitized out of list responses, so devices are removed by id).
 * @param {string|number} tokenId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function unregisterPushTokenById(tokenId) {
  return request("DELETE", `/features/push/tokens/id/${encodeURIComponent(tokenId)}`);
}

/**
 * List push tokens.
 * @returns {Promise<ApiResponse<PushToken[]>>}
 */
async function listPushTokens() {
  return request("GET", "/features/push/tokens");
}

export {
  registerPushToken,
  unregisterPushToken,
  unregisterPushTokenById,
  listPushTokens,
  request,
};