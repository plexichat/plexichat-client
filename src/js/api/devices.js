/**
 * @fileoverview Device management methods.
 * @module api/devices
 *
 * A device is the server's record of a machine an account has signed in from
 * (`/auth/devices`). Sessions are a different object: one device can hold
 * several, and revoking a device revokes all of them. Trusted devices skip the
 * two-factor prompt at login.
 */

import { request } from './core.js';

/**
 * List the devices this account has authenticated from.
 * @returns {Promise<ApiResponse<Device[]>>}
 */
async function getDevices() {
  return request('GET', '/auth/devices', null, false);
}

/**
 * Give a device a human name.
 * @param {string|number} deviceId
 * @param {string} name
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function renameDevice(deviceId, name) {
  return request('PATCH', `/auth/devices/${deviceId}`, { name });
}

/**
 * Forget a device and revoke every session created from it.
 * @param {string|number} deviceId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function revokeDevice(deviceId) {
  return request('DELETE', `/auth/devices/${deviceId}`);
}

export { getDevices, renameDevice, revokeDevice };
