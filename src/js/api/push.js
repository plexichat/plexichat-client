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
 * @returns {Promise<ApiResponse<PushToken>>}
 */
async function registerPushToken(token, platform, deviceId = null, appVersion = null) {
  const data = { token, platform };
  if (deviceId) data.device_id = deviceId;
  if (appVersion) data.app_version = appVersion;
  return request("POST", "/features/push/tokens", data);
}

/**
 * Unregister a push token.
 * @param {string|number} tokenId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function unregisterPushToken(tokenId) {
  return request("DELETE", `/features/push/tokens/${tokenId}`);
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
  listPushTokens,
  request,
};