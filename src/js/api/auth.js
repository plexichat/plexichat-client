/**
 * @fileoverview Authentication methods - register, login, 2FA, logout, session management.
 * @module api/auth
 */

import {
  request,
  clearSessionState,
} from './core.js';
import { state } from './state.js';
import { safeStorageRemove } from './storage.js';
import { SingleWinnerDedup, credentialFingerprint } from './request-dedup.js';

/**
 * Concurrent calls to refreshToken() (e.g. a WebSocket identify racing a 401
 * retry) all rotate the SAME credential. Without coalescing each caller issued
 * its own POST /auth/refresh; with bearer rotation the first invalidates the
 * token the later requests carry, so they 401 and the caller may sign out.
 * One winner performs the refresh, every loser awaits its result.
 * @type {SingleWinnerDedup}
 */
const _refreshInFlight = new SingleWinnerDedup();

/**
 * Key for the credential whose bearer is being refreshed. The same credential
 * (same origin + bearer/API token) shares one in-flight rotation; a different
 * credential never joins it. Only a short fingerprint is kept — the raw token
 * is never used as a key, persisted, or logged.
 * @returns {string}
 */
function _refreshCredentialKey() {
  const credential = state.token || state.accessToken || "";
  return `refresh|${state.baseUrl || ""}|u:${credentialFingerprint(credential)}`;
}

/**
 * Register a new user account.
 * @param {string} username
 * @param {string} email
 * @param {string} password
 * @param {Object} [options={}]
 * @param {string} [options.access_token]
 * @param {boolean} [options.age_verified]
 * @param {string} [options.dob]
 * @returns {Promise<ApiResponse<User>>}
 */
async function register(username, email, password, options = {}) {
  const body = { username, email, password };
  if (options.access_token) body.access_token = options.access_token;
  if (options.age_verified === true) body.age_verified = true;
  if (options.dob) body.dob = options.dob;
  return request("POST", "/auth/register", body);
}

/**
 * Log in with username and password.
 * @param {string} username
 * @param {string} password
 * @returns {Promise<ApiResponse<{token: string, user: User}>>}
 */
async function login(username, password) {
  return request("POST", "/auth/login", { username, password });
}

/**
 * Verify 2FA challenge during login.
 * @param {string} challengeToken
 * @param {string} code
 * @returns {Promise<ApiResponse<{token: string, user: User}>>}
 */
async function verify2FA(challengeToken, code) {
  return request("POST", "/auth/2fa", {
    challenge_token: challengeToken,
    code,
  });
}

/**
 * Log out the current session.
 * Revokes session and clears HttpOnly cookie.
 * @returns {Promise<void>}
 */
async function logout() {
  try {
    await request("POST", "/auth/logout", null, false);
  } catch (e) {
    console.warn("Logout request failed:", e);
  } finally {
    clearSessionState();
    // Drop any in-flight/public refresh so a rotation started for the outgoing
    // session cannot apply to a credential that logs in immediately after.
    _refreshInFlight.clear();
    if (typeof window.stopStatusPolling === "function") {
      try { window.stopStatusPolling(); } catch { /* no-op */ }
    }
    if (
      typeof window.WebSocketManager !== "undefined" &&
      typeof window.WebSocketManager.disconnect === "function"
    ) {
      try {
        window.WebSocketManager.disconnect();
        window.WebSocketManager.sessionId = null;
      } catch (e) {
        void e;
      }
    }
  }
}

/**
 * Check if current session is authenticated.
 * @returns {Promise<boolean>}
 */
async function isAuthenticated() {
  try {
    const result = await request("GET", "/users/@me", null, false);
    return !result.error;
  } catch {
    return false;
  }
}

/**
 * Refresh the bearer session token.
 *
 * The rotated credential belongs ONLY in the bearer slot (`state.token`),
 * exactly as on login/register/OAuth/2FA. Copying it into the
 * X-API-Access-Token slot clobbers a legitimately registered API access token
 * and leaks the session bearer as a second credential header on every request;
 * callers with `access_token_required=true` then 401 and the two credential
 * classes are conflated. That slot is reserved for the distinct API access
 * token, so it is deliberately left untouched here.
 * @returns {Promise<ApiResponse<{token: string}>>}
 */
async function refreshToken() {
  // Capture the credential BEFORE the request runs. All callers that start
  // concurrently with the same stale credential collapse onto one rotation.
  return _refreshInFlight.run(_refreshCredentialKey(), async () => {
    try {
      const result = await request("POST", "/auth/refresh", null, false);
      if (result && result.status === "success" && result.token) {
        state.token = result.token;
        safeStorageRemove(localStorage, "plexichat_user");
        return result;
      }
      return result;
    } catch (e) {
      console.warn("Token refresh failed:", e);
      return { error: e.message };
    }
  });
}

/**
 * Get the current WebSocket manager instance (from window).
 * @returns {Object|undefined}
 */
function getWebSocketManager() {
  return window.WebSocketManager;
}

export {
  register,
  login,
  verify2FA,
  logout,
  isAuthenticated,
  refreshToken,
  getWebSocketManager,
  // Test seam: drop in-flight refresh state between isolated cases.
  _refreshInFlight,
};