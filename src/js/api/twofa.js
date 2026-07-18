/**
 * @fileoverview 2FA (Two-Factor Authentication) methods.
 * @module api/twofa
 */

import { request } from './core.js';

/**
 * Enable 2FA.
 * @param {string} password
 * @returns {Promise<ApiResponse<{secret: string, qr_code: string, backup_codes: string[]}>>}
 */
async function enable2FA(password) {
  return request("POST", "/auth/2fa/enable", { password });
}

/**
 * Confirm 2FA setup.
 * @param {string} code
 * @returns {Promise<ApiResponse<{success: boolean, backup_codes: string[]}>>}
 */
async function confirm2FA(code) {
  return request("POST", "/auth/2fa/confirm", { code });
}

/**
 * Disable 2FA.
 * @param {string} password
 * @param {string} code
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function disable2FA(password, code) {
  return request("POST", "/auth/2fa/disable", { password, code });
}

/**
 * Get 2FA status.
 * @returns {Promise<ApiResponse<TwoFAStatus>>}
 */
async function get2FAStatus() {
  return request("GET", "/auth/2fa/status");
}

export {
  enable2FA,
  confirm2FA,
  disable2FA,
  get2FAStatus,
  request,
};