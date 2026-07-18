/**
 * @fileoverview Authentication methods - register, login, 2FA, logout, session management.
 * @module api/auth
 */

import { request } from './core.js';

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
    token = null;
    accessToken = null;
    _cache.clear();
    _etagCache.clear();
    _pendingRequests.clear();
    _rateLimits.clear();
    _userBatchQueue = [];
    _ackQueue = {};
    _settingQueue = {};
    if (_userBatchTimeout) {
      clearTimeout(_userBatchTimeout);
      _userBatchTimeout = null;
    }
    if (typeof window.stopStatusPolling === "function") {
      try { window.stopStatusPolling(); } catch { /* no-op */ }
    }
    if (_ackTimeout) {
      clearTimeout(_ackTimeout);
      _ackTimeout = null;
    }
    if (_settingTimeout) {
      clearTimeout(_settingTimeout);
      _settingTimeout = null;
    }
    if (_saveTimeout) {
      clearTimeout(_saveTimeout);
      _saveTimeout = null;
    }
    localStorage.removeItem("plexichat_api_cache");
    sessionStorage.removeItem("plexichat_api_access_token");
    localStorage.removeItem("plexichat_api_access_token");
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
    const loginPage = "/";
    if (window.location.pathname !== loginPage) {
      window.location.href = loginPage;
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
 * Refresh the access token.
 * @returns {Promise<ApiResponse<{token: string}>>}
 */
async function refreshToken() {
  if (!token) return { error: "No token to refresh" };

  try {
    const result = await request("POST", "/auth/refresh", null, false);
    if (result && result.status === "success" && result.token) {
      token = result.token;
      localStorage.removeItem("plexichat_user");
      return result;
    }
    return result;
  } catch (e) {
    console.warn("Token refresh failed:", e);
    return { error: e.message };
  }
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
};