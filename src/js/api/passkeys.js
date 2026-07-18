/**
 * @fileoverview Passkey (WebAuthn/FIDO2) authentication methods.
 * @module api/passkeys
 */

import { request } from './core.js';

/**
 * Check if WebAuthn is supported in this browser.
 * @returns {boolean}
 */
function isPasskeySupported() {
  return (
    typeof window !== "undefined" &&
    window.PublicKeyCredential !== undefined &&
    typeof window.PublicKeyCredential === "function"
  );
}

/**
 * Get passkey registration options from server.
 * @param {string} deviceName
 * @returns {Promise<ApiResponse<{challenge_id: string, options: PublicKeyCredentialCreationOptions}>>}
 */
async function getPasskeyRegisterOptions(deviceName) {
  return request("POST", "/auth/passkeys/options/register", {
    device_name: deviceName,
  });
}

/**
 * Complete passkey registration with credential from authenticator.
 * @param {string} challengeId
 * @param {PublicKeyCredential} credential
 * @returns {Promise<ApiResponse<{passkey: Passkey}>>}
 */
async function registerPasskey(challengeId, credential) {
  return request("POST", "/auth/passkeys/register", {
    challenge_id: challengeId,
    credential: credential,
  });
}

/**
 * Get passkey authentication options from server.
 * @param {string} username
 * @returns {Promise<ApiResponse<{challenge_id: string, options: PublicKeyCredentialRequestOptions}>>}
 */
async function getPasskeyAuthenticateOptions(username) {
  return request("POST", "/auth/passkeys/options/authenticate", {
    username,
  });
}

/**
 * Complete passkey authentication.
 * @param {string} challengeId
 * @param {PublicKeyCredential} credential
 * @returns {Promise<ApiResponse<{token: string, user: User}>>}
 */
async function authenticateWithPasskey(challengeId, credential) {
  return request("POST", "/auth/passkeys/authenticate", {
    challenge_id: challengeId,
    credential: credential,
  });
}

/**
 * List all registered passkeys for current user.
 * @returns {Promise<ApiResponse<Passkey[]>>}
 */
async function listPasskeys() {
  return request("GET", "/auth/passkeys");
}

/**
 * Revoke (delete) a passkey.
 * @param {string|number} passkeyId
 * @returns {Promise<ApiResponse<{success: boolean}>>}
 */
async function revokePasskey(passkeyId) {
  return request("DELETE", `/auth/passkeys/${passkeyId}`);
}

/**
 * Rename a passkey.
 * @param {string|number} passkeyId
 * @param {string} name
 * @returns {Promise<ApiResponse<Passkey>>}
 */
async function renamePasskey(passkeyId, name) {
  return request("PATCH", `/auth/passkeys/${passkeyId}`, { name });
}

export {
  isPasskeySupported,
  getPasskeyRegisterOptions,
  registerPasskey,
  getPasskeyAuthenticateOptions,
  authenticateWithPasskey,
  listPasskeys,
  revokePasskey,
  renamePasskey,
};