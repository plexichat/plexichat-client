/**
 * @fileoverview Password reset methods.
 * @module api/password
 */

import { request } from './core.js';

/**
 * Request password reset email.
 * @param {string} email
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function requestPasswordReset(email) {
  return request("POST", "/auth/password-reset/request", { email });
}

/**
 * Confirm password reset with token.
 * @param {string} token
 * @param {string} newPassword
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function confirmPasswordReset(token, newPassword) {
  return request("POST", "/auth/password-reset/confirm", {
    token: token,
    new_password: newPassword,
  });
}

/**
 * Get password requirements.
 * @returns {Promise<ApiResponse<PasswordRequirements>>}
 */
async function getPasswordRequirements() {
  return request("GET", "/auth/password-requirements", null, true);
}

export {
  requestPasswordReset,
  confirmPasswordReset,
  getPasswordRequirements,
  request,
};