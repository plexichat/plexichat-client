/**
 * @fileoverview Core API functionality - initialization, request handling, rate limiting.
 *
 * The response-cache subsystem lives in ./cache.js and the guarded
 * Web-storage helpers in ./storage.js; both are re-exported from here so
 * existing `from './core.js'` consumers keep working unchanged.
 *
 * @module api/core
 */

import { state, _sessionCleanupCallbacks, registerSessionCleanup } from './state.js';
import { PlexiAPI } from './facade.js';
import {
  cacheVersion,
  _cache,
  _cacheTTL,
  _etagCache,
  _saveTimeout,
  cancelScheduledPersistentSave,
  _getCached,
  _setCache,
  _getCacheTTL,
  configureCacheTTL,
  invalidateCache,
  _schedulePersistentSave,
  _loadPersistentCache,
  _savePersistentCache,
  warmCache,
  getCacheStats,
  cleanupCache,
} from './cache.js';
import { safeStorageSet, safeStorageRemove } from './storage.js';

/**
 * Pending requests for deduplication
 * @type {Map<string, Promise<ApiResponse>>}
 */
const _pendingRequests = new Map();

/**
 * User batch lookup queue
 * @type {Array}
 */
const _userBatchQueue = [];

/** @type {number|null} */
const _userBatchTimeout = null;

/**
 * Rate limit tracking
 * @type {Map<string, RateLimitInfo>}
 */
const _rateLimits = new Map();

/**
 * Retry queue for rate limited requests
 * @type {Array}
 */
const _retryQueue = [];

/**
 * ACK queue for message acknowledgment batching
 * @type {Object.<string, string|number|null>}
 */
const _ackQueue = {};

/** @type {number|null} */
const _ackTimeout = null;

/**
 * Setting batch queue for request coalescing
 * @type {Object.<string, *>}
 */
const _settingQueue = {};

/** @type {number|null} */
const _settingTimeout = null;

/** @type {number} */
let _sessionGeneration = 0;

/** @type {Set<AbortController>} */
const _activeControllers = new Set();

/**
 * Initialize the API client.
 * @param {string} apiUrl - Base API URL (e.g., "https://api.example.com/api/v1")
 * @param {string} [token=null] - Bearer token for authentication (optional for cookie auth)
 * @returns {Promise<PlexiAPI>} The initialized API instance
 */
async function init(apiUrl, token = null) {
  return _initAsync(apiUrl, token);
}

/**
 * Internal async initialization.
 * @param {string} apiUrl
 * @param {string} [token=null]
 * @returns {Promise<PlexiAPI>}
 */
async function _initAsync(apiUrl, bearerToken = null) {
  state.baseUrl = normalizeApiBaseUrl(apiUrl);
  state.token = bearerToken || null;
  state.accessToken = null;
  _getAccessToken();
  state.clientVersion = window.PLEXICHAT_VERSION || window.PLEXICHAT_CONFIG?.version || "a.1.0-117";

  if (!state.token && state.accessToken) {
    state.token = state.accessToken;
  }

  _cache.clear();
  _loadPersistentCache();

  return PlexiAPI;
}

// registerSessionCleanup is re-exported from ./state.js (see the export
// block below); the registry itself lives there to stay outside the
// core.js <-> index.js import cycle.

function clearSessionState() {
  _sessionGeneration += 1;
  _retryQueue.length = 0;
  _userBatchQueue.length = 0;
  _activeControllers.forEach((controller) => controller.abort());
  _activeControllers.clear();
  state.token = null;
  _setAccessToken(null);
  state.serverVersion = null;
  state.isCompatible = true;
  state.updateRequired = false;
  _cache.clear();
  _etagCache.clear();
  _pendingRequests.clear();
  _rateLimits.clear();
  safeStorageRemove(localStorage, "plexichat_api_cache");
  cancelScheduledPersistentSave();
  [..._sessionCleanupCallbacks].forEach((callback) => {
    try {
      callback();
    } catch (error) {
      console.warn("Session cleanup callback failed:", error);
    }
  });
}

function _getAccessToken() {
  if (state.accessToken) return state.accessToken;
  try {
    const sessionToken = sessionStorage.getItem("plexichat_api_access_token");
    if (sessionToken) {
      state.accessToken = sessionToken;
      return sessionToken;
    }
  } catch {
    // Storage may be blocked; cookie authentication can still proceed.
  }
  try {
    const legacyToken = localStorage.getItem("plexichat_api_access_token");
    if (legacyToken) {
      try {
        sessionStorage.setItem("plexichat_api_access_token", legacyToken);
        localStorage.removeItem("plexichat_api_access_token");
      } catch {
        // Keep the in-memory token even when storage migration is blocked.
      }
      state.accessToken = legacyToken;
      return legacyToken;
    }
  } catch {
    // Storage may be blocked; cookie authentication can still proceed.
  }
  return null;
}

/**
 * Set access token in memory and session storage.
 * @param {string|null} newToken
 */
function _setAccessToken(newToken) {
  state.accessToken = newToken || null;
  if (newToken) {
    safeStorageSet(sessionStorage, "plexichat_api_access_token", newToken);
    safeStorageRemove(localStorage, "plexichat_api_access_token");
  } else {
    safeStorageRemove(sessionStorage, "plexichat_api_access_token");
    safeStorageRemove(localStorage, "plexichat_api_access_token");
  }
}

/**
 * Get current bearer token.
 * @returns {string|null}
 */
function getToken() {
  return state.token;
}

function normalizeApiBaseUrl(apiUrl) {
  const origin = window.location.origin;
  let candidate = String(apiUrl || window.PLEXICHAT_API_URL || '').trim();
  if (!candidate || ['null', 'undefined'].includes(candidate.toLowerCase())) {
    return `${origin}/api/v1`;
  }

  if (!/^https?:\/\//i.test(candidate)) {
    const defaultAddress = String(window.PLEXICHAT_DEFAULT_SERVER || '').trim();
    if (/^https?:\/\//i.test(defaultAddress)) {
      candidate = `${defaultAddress.replace(/\/$/, '')}/${candidate.replace(/^\//, '')}`;
    } else {
      candidate = `${origin}/${candidate.replace(/^\//, '')}`;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
      return `${origin}/api/v1`;
    }
    const pathname = parsed.pathname.replace(/\/+$/, '');
    const apiPath = pathname.endsWith('/api/v1') ? pathname : `${pathname}/api/v1`;
    return `${parsed.origin}${apiPath || '/api/v1'}`;
  } catch {
    return `${origin}/api/v1`;
  }
}

/**
 * Update server address and re-initialize.
 * @param {string} serverAddress
 */
function setServerAddress(serverAddress) {
  state.baseUrl = normalizeApiBaseUrl(serverAddress);
  _cache.clear();
  _rateLimits.clear();
  safeStorageRemove(localStorage, "plexichat_api_cache");
}

/**
 * Negotiate version compatibility with server.
 * @returns {Promise<VersionNegotiationResult>}
 */
async function negotiateVersion() {
  try {
    const result = await request(
      "POST",
      "/version/negotiate",
      {
        client_version: state.clientVersion,
        supported_versions: [state.clientVersion],
      },
      false,
    );

    if (result.error) {
      if (
        result.error.code === "VERSION_OUTDATED" ||
        result.error.code === 426
      ) {
        state.isCompatible = false;
        state.updateRequired = true;
        return {
          compatible: false,
          updateRequired: true,
          message: result.error.message,
          updateUrl: result.error.update_url,
        };
      }
      return { compatible: true, error: result.error };
    }

    state.serverVersion = result.server_version;
    state.isCompatible = result.compatible;
    state.updateRequired = result.update_required || false;

    return {
      compatible: result.compatible,
      updateRequired: result.update_required,
      updateRecommended: result.update_recommended,
      message: result.message,
      serverVersion: result.server_version,
    };
  } catch (err) {
    console.warn("Version negotiation failed:", err);
    return { compatible: true, error: err.message };
  }
}

/**
 * Preload commonly needed data.
 * @returns {Promise<void>}
 */
async function preloadCommonData() {
  const promises = [
    PlexiAPI.getMe(),
    PlexiAPI.getServers(),
    PlexiAPI.getRelationships(),
    PlexiAPI.getMyFeatures(),
  ];
  await Promise.allSettled(promises);
}

/**
 * Silent token refresh for non-critical 401 recovery (throttled to one
 * attempt per 10s). Uses a raw fetch to avoid re-entering request()'s
 * auth-failure handling. Returns true when a fresh bearer token was stored.
 */
let _silentRefreshInFlight = null;
let _lastSilentRefreshAt = 0;
async function _trySilentTokenRefresh() {
  const now = Date.now();
  if (now - _lastSilentRefreshAt < 10000) return false;
  if (_silentRefreshInFlight) return _silentRefreshInFlight;
  _lastSilentRefreshAt = now;
  _silentRefreshInFlight = (async () => {
    try {
      const res = await fetch(`${state.baseUrl}/auth/refresh`, {
        method: "POST",
        headers: { "X-Plexichat-Request": "1" },
        credentials: "include",
      });
      if (!res.ok) return false;
      const body = await res.json().catch(() => null);
      const token =
        body && (body.token || body.access_token || body.data?.token);
      if (!token) return false;
      state.token = token;
      _setAccessToken(token);
      return true;
    } catch {
      return false;
    }
  })();
  try {
    return await _silentRefreshInFlight;
  } finally {
    _silentRefreshInFlight = null;
  }
}

/**
 * Core HTTP request method.
 * @param {string} method - HTTP method
 * @param {string} endpoint - API endpoint
 * @param {*} [data=null] - Request body
 * @param {boolean} [useCache=true] - Use cache for GET
 * @param {number} [retryCount=0] - Current retry attempt
 * @param {number} [timeout=30000] - Request timeout ms
 * @returns {Promise<ApiResponse>}
 */
async function request(method, endpoint, data = null, useCache = true, retryCount = 0, timeout = 30000) {
  const cacheKey = `${method}:${endpoint}`;
  const requestGeneration = _sessionGeneration;

  if (method === "GET" && useCache) {
    const cached = _getCached(cacheKey);
    if (cached) return cached;
  }

  if (method === "GET") {
    const pending = _pendingRequests.get(cacheKey);
    if (pending) {
      return await pending;
    }
  }

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }

  const accessToken = _getAccessToken();
  if (accessToken) {
    headers["X-API-Access-Token"] = accessToken;
  }

  const mutatingMethods = ["POST", "PUT", "PATCH", "DELETE"];
  if (mutatingMethods.includes(method)) {
    headers["X-Plexichat-Request"] = "1";
  }

  const options = { method, headers, credentials: "include" };
  if (data) options.body = JSON.stringify(data);

  const controller = new AbortController();
  _activeControllers.add(controller);
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  options.signal = controller.signal;

  const requestPromise = (async () => {
    try {
      let response;
      try {
        response = await fetch(state.baseUrl + endpoint, options);
        clearTimeout(timeoutId);
        if (requestGeneration !== _sessionGeneration) {
          return { error: { code: 0, message: "Session ended" } };
        }
      } catch (fetchError) {
        clearTimeout(timeoutId);
        if (requestGeneration !== _sessionGeneration) {
          return { error: { code: 0, message: "Session ended" } };
        }
        console.warn(`Fetch failed for ${endpoint}:`, fetchError);

        if (method === "GET" && retryCount < 2) {
          console.log(`Retrying ${endpoint} due to network error (attempt ${retryCount + 1})...`);
          await _sleep(1000 * (retryCount + 1));
          if (requestGeneration !== _sessionGeneration) {
            return { error: { code: 0, message: "Session ended" } };
          }
          return request(method, endpoint, data, useCache, retryCount + 1);
        }
        throw fetchError;
      }

      if (response.status === 429) {
        if (requestGeneration !== _sessionGeneration) {
          return { error: { code: 0, message: "Session ended" } };
        }
        const retryAfter = _parseRetryAfter(response);
        _updateRateLimitInfo(endpoint, response);
        _notifyRateLimit(endpoint, response, retryAfter);

        if (retryCount < 3 && retryAfter < 30) {
          console.log(`Rate limited on ${endpoint}, retrying in ${retryAfter}s`);
          await _sleep(retryAfter * 1000);
          if (requestGeneration !== _sessionGeneration) {
            return { error: { code: 0, message: "Session ended" } };
          }
          return request(method, endpoint, data, useCache, retryCount + 1);
        }

        return {
          error: {
            code: 429,
            message: "Rate limited",
            retry_after: retryAfter,
          },
        };
      }

      if (requestGeneration !== _sessionGeneration) {
        return { error: { code: 0, message: "Session ended" } };
      }

      _updateRateLimitInfo(endpoint, response);

      if (
        (response.status === 401 || response.status === 403) &&
        !endpoint.startsWith("/auth/")
      ) {
        console.warn(`Auth error on ${endpoint}: ${response.status}`);

        const publicAuthPage = ["/", "/login", "/register", "/forgot-password", "/reset-password"]
          .some((path) => window.location.pathname === path || window.location.pathname === `${path}.html`);
        if (response.status === 401 && !publicAuthPage) {
          // Only auth-critical endpoints may force a global sign-out on 401:
          // the identity check (/users/@me) and the refresh endpoint itself.
          // Background polls such as /users/@me/notifications fire during
          // startup before the token attach/refresh completes; treating a
          // single 401 from those as "session expired" used to destroy live
          // sessions. For non-critical endpoints, silently refresh once and
          // retry; if it still fails, surface the error without logging out.
          const authCritical = endpoint === "/users/@me" || endpoint === "/users/me";

          if (authCritical) {
            console.log("Session expired, signing out...");

            clearSessionState();

            fetch(`${state.baseUrl}/auth/logout`, {
              method: "POST",
              headers: { "X-Plexichat-Request": "1" },
              credentials: "include",
            }).finally(() => {
              const loginPage = "/";
              if (window.location.pathname !== loginPage) {
                window.location.href = loginPage;
              }
            });
          } else {
            const refreshed = await _trySilentTokenRefresh();
            if (refreshed && retryCount < 1) {
              // Drop our own pending-dedup entry first: recursing with the
              // same cacheKey would otherwise find THIS in-flight promise and
              // await itself forever.
              if (method === "GET") _pendingRequests.delete(cacheKey);
              return request(method, endpoint, data, false, retryCount + 1);
            }
          }
        }

        const errorResult = await response.json().catch(() => ({}));
        const errorMsg = errorResult.error?.message || "";

        if (response.status === 403) {
          if (errorMsg === "Username change required") {
            if (typeof showForceUsernameChangeModal === "function") {
              showForceUsernameChangeModal();
            }
          } else if (errorMsg === "Account suspended") {
            if (typeof showAccountSuspendedModal === "function") {
              showAccountSuspendedModal(errorResult.error?.reason);
            }
          }
        }

        return {
          error: {
            code: response.status,
            message: errorMsg || "Authentication failed",
            auth_failed: true,
            reason: errorResult.error?.reason,
          },
        };
      }

      if (response.status === 204) {
        return { success: true };
      }

      const result = await response.json();

      if (method === "GET" && !result.error && requestGeneration === _sessionGeneration) {
        _setCache(cacheKey, result, _getCacheTTL(endpoint));
      }

      if (method !== "GET" && !result.error) {
        await _invalidateRelatedCaches(endpoint);
      }

      return result;
    } catch (error) {
      return { error: { code: 0, message: error.message } };
    } finally {
      if (method === "GET") {
        _pendingRequests.delete(cacheKey);
      }
      _activeControllers.delete(controller);
    }
  })();

  if (method === "GET") {
    _pendingRequests.set(cacheKey, requestPromise);
  }

  return requestPromise;
}

/**
 * XHR-based request with upload progress events (fetch cannot report them).
 *
 * Conventions mirror {@link request}: it resolves (never rejects) with the
 * parsed JSON body on success, or ``{error: {code, message}}`` on failure.
 * Errors that happen before any bytes were sent carry
 * ``error.before_upload === true`` so callers can fall back to the fetch
 * path (e.g. {@link request}) without losing the original semantics.
 *
 * @param {string} method - HTTP method (uploads are typically POST)
 * @param {string} endpoint - API endpoint (appended to the base URL)
 * @param {*} [data=null] - JSON-serializable request body
 * @param {Object} [options]
 * @param {({loaded: number, total: number, percent: number}) => void} [options.onProgress]
 *   Called on every ``xhr.upload.onprogress`` tick.
 * @param {number} [options.timeoutMs=0] - Optional XHR timeout in ms (0 = none).
 * @returns {Promise<ApiResponse>}
 */
function requestWithProgress(method, endpoint, data = null, { onProgress = null, timeoutMs = 0 } = {}) {
  return new Promise((resolve) => {
    /** @type {boolean} */
    let uploadStarted = false;
    /**
     * Resolve with the standard error shape, tagging failures that occurred
     * before the upload began so the caller can retry over plain fetch.
     */
    const fail = (code, message) => {
      resolve({
        error: { code, message, before_upload: !uploadStarted },
      });
    };

    try {
      if (typeof XMLHttpRequest === "undefined") {
        resolve({ error: { code: 0, message: "XMLHttpRequest unavailable", before_upload: true } });
        return;
      }

      const headers = {
        "Content-Type": "application/json",
        Accept: "application/json",
      };
      if (state.token) {
        headers["Authorization"] = `Bearer ${state.token}`;
      }
      const accessToken = _getAccessToken();
      if (accessToken) {
        headers["X-API-Access-Token"] = accessToken;
      }
      if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        headers["X-Plexichat-Request"] = "1";
      }

      const xhr = new XMLHttpRequest();
      xhr.open(method, state.baseUrl + endpoint, true);
      xhr.withCredentials = true;
      Object.entries(headers).forEach(([name, value]) => xhr.setRequestHeader(name, value));
      if (timeoutMs > 0) xhr.timeout = timeoutMs;

      xhr.upload.onprogress = (event) => {
        uploadStarted = true;
        if (typeof onProgress !== "function") return;
        const total = event.lengthComputable ? Number(event.total) : 0;
        onProgress({
          loaded: Number(event.loaded) || 0,
          total,
          percent: total > 0
            ? Math.min(100, Math.round((Number(event.loaded) / total) * 100))
            : 0,
        });
      };

      xhr.onload = () => {
        let body;
        try {
          body = xhr.status === 204 ? { success: true } : JSON.parse(xhr.responseText);
        } catch {
          body = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && body && !body.error) {
          resolve(body);
          return;
        }
        fail(
          xhr.status || 0,
          body?.error?.message || `Request failed (${xhr.status || "network error"})`,
        );
      };
      xhr.onerror = () => fail(0, "Network error during upload");
      xhr.ontimeout = () => fail(0, "Upload timed out");
      xhr.onabort = () => fail(0, "Upload aborted");

      xhr.send(data == null ? null : JSON.stringify(data));
    } catch (error) {
      fail(0, error.message);
    }
  });
}

/**
 * Parse Retry-After header.
 * @param {Response} response
 * @returns {number}
 */
function _parseRetryAfter(response) {
  const retryHeader = response.headers.get("Retry-After");
  if (retryHeader) {
    const seconds = parseFloat(retryHeader);
    if (!isNaN(seconds)) return seconds;
  }
  return 1;
}

/**
 * Notify rate limit modal.
 * @param {string} endpoint
 * @param {Response} response
 * @param {number} retryAfter
 */
function _notifyRateLimit(endpoint, response, retryAfter) {
  const bucket = response.headers.get("X-RateLimit-Bucket") || endpoint;
  const remaining = response.headers.get("X-RateLimit-Remaining");
  const reset = response.headers.get("X-RateLimit-Reset");
  if (typeof window.showRateLimitModal === "function") {
    window.showRateLimitModal({ endpoint, bucket, retryAfter, remaining, reset });
  }
}

/**
 * Update rate limit tracking.
 * @param {string} endpoint
 * @param {Response} response
 */
function _updateRateLimitInfo(endpoint, response) {
  const bucket = response.headers.get("X-RateLimit-Bucket") || endpoint;
  const remaining = parseInt(response.headers.get("X-RateLimit-Remaining") || "999");
  const reset = parseInt(response.headers.get("X-RateLimit-Reset") || "0");

  _rateLimits.set(bucket, { remaining, reset, endpoint });
}

/**
 * Sleep utility.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function _sleep(ms) {
  return new Promise(resolve => { setTimeout(resolve, ms); });
}

/**
 * Get rate limit info for endpoint.
 * @param {string} endpoint
 * @returns {RateLimitInfo|null}
 */
function getRateLimitInfo(endpoint) {
  return _rateLimits.get(endpoint) || null;
}

/**
 * Invalidate related caches after mutation.
 * @param {string} endpoint
 * @returns {Promise<void>}
 */
async function _invalidateRelatedCaches(endpoint) {
  if (endpoint.includes("/servers") || endpoint.includes("/invites")) {
    await invalidateCache("/servers");
  }
  if (endpoint.includes("/channels")) await invalidateCache("/channels");
  if (endpoint.includes("/relationships")) await invalidateCache("/relationships");
  if (endpoint.includes("/users/@me")) await invalidateCache("/users/@me");
  if (endpoint.includes("/notifications")) await invalidateCache("/notifications");
  if (endpoint.includes("/profile")) await invalidateCache("/features/users/");
}

// Export all core functions. Cache-subsystem and storage helpers are
// re-exported from ./cache.js / ./storage.js so existing imports of these
// names from './core.js' stay valid.
export {
  cacheVersion,
  _cache,
  _cacheTTL,
  _etagCache,
  _pendingRequests,
  _userBatchQueue,
  _userBatchTimeout,
  _rateLimits,
  _retryQueue,
  _ackQueue,
  _ackTimeout,
  _settingQueue,
  _settingTimeout,
  _saveTimeout,
  registerSessionCleanup,
  clearSessionState,
  init,
  _initAsync,
  _getAccessToken,
  _setAccessToken,
  getToken,
  _loadPersistentCache,
  _savePersistentCache,
  setServerAddress,
  negotiateVersion,
  _getCacheTTL,
  configureCacheTTL,
  _getCached,
  _setCache,
  invalidateCache,
  _schedulePersistentSave,
  preloadCommonData,
  warmCache,
  getCacheStats,
  cleanupCache,
  request,
  requestWithProgress,
  _parseRetryAfter,
  _notifyRateLimit,
  _updateRateLimitInfo,
  _sleep,
  getRateLimitInfo,
  _invalidateRelatedCaches,
};
