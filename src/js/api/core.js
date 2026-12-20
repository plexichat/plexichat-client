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
  _peekCached,
  _cloneCachedValue,
  _setCache,
  _setEtagCache,
  _getEtagCache,
  configureCacheLimits,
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
import { safeStorageRemove } from './storage.js';
import { navigateTo, prepareFetch } from './url-safety.js';
import { parseRetryAfterSeconds, cooldownMessage } from '../cooldown-feedback.js';
import {
  BoundedRequestDedup,
  SingleWinnerDedup,
  createDedupKey,
  credentialFingerprint,
} from './request-dedup.js';

/**
 * HTTP verbs treated as mutations. request() rebuilds its header set on
 * every call and requestWithProgress() mirrors the check; the verb list is
 * byte-identical on all of them, so it is built once here instead of a fresh
 * array literal per request. Frozen so no caller can grow the shared list.
 * @type {readonly string[]}
 */
export const MUTATING_METHODS = Object.freeze(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Diagnostic logs must never echo a request target that carries a one-time
 * credential. executeWebhook() sends the webhook token as the final path
 * segment of `/webhooks/{id}/{token}`, unregisterPushToken() puts a push
 * token at `/features/push/tokens/{token}`, respondToInteraction() puts a
 * one-time bot interaction token at `/applications/interactions/{token}/callback`,
 * and an invite probe/redeem/revoke carries the invite capability code at
 * `/channels/invites/{code}`; on a network error, 429 or auth refusal
 * request() used to print that raw target to the browser console, handing
 * the secret to any script or extension in the page (CWE-532). Strip
 * query/fragment and mask every credential-bearing segment first. The invite
 * code runs to the end of the path, so the whole remainder is masked (the
 * field value is user input and may contain a slash).
 * @param {string} endpoint
 * @returns {string}
 */
function safeLogEndpoint(endpoint) {
  const raw = String(endpoint ?? '');
  const cut = raw.search(/[?#]/);
  const path = cut === -1 ? raw : raw.slice(0, cut);
  return path
    .replace(/^(\/webhooks\/[^/]+\/)[^/]+/, '$1[REDACTED]')
    .replace(/^(\/features\/push\/tokens\/)[^/]+/, '$1[REDACTED]')
    .replace(/^(\/applications\/interactions\/)[^/]+/, '$1[REDACTED]')
    .replace(/^(\/channels\/invites\/).*/, '$1[REDACTED]');
}

/**
 * Pending requests for deduplication
 * @type {Map<string, Promise<ApiResponse>>}
 */
/**
 * Refuse to hand credentials to a different origin. Every credentialed
 * fetch/XHR in this module goes through this gate.
 */
function _credentialedFetchTarget(url, headers = {}) {
  // Callers may ask for a request before init() has set baseUrl; the old
  // string concatenation produced "null/endpoint", which no URL parser can
  // resolve. Treat that as a relative endpoint instead.
  const target = typeof url === 'string' ? url.replace(/^(?:null|undefined)\//, '/') : url;
  // happy-dom (and sandboxed frames) can report a non-http href. Validate
  // against a synthetic same-origin base in that case so relative API paths
  // remain usable while cross-origin targets are still rejected.
  let base;
  try {
    const parsed = new URL(globalThis.window?.location?.href);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') base = 'http://localhost/';
  } catch {
    base = 'http://localhost/';
  }
  const prepared = prepareFetch(target, { credentials: "include", headers, base });
  if (!prepared) {
    console.warn("Refusing an unsafe fetch target");
    return null;
  }
  if (prepared.crossOrigin) {
    console.warn("Cross-origin fetch target: credentials withheld");
  }
  return prepared;
}

/**
 * In-flight GET dedup. Bounded and keyed by the full credentialed URL plus a
 * fingerprint of the active credential — see ./request-dedup.js. The old
 * unbounded `${method}:${endpoint}` Map let one user's in-flight response be
 * handed to another user on the same path, and let a hung fetch pin waiters.
 * @type {BoundedRequestDedup}
 */
const _pendingRequests = new BoundedRequestDedup();

/**
 * Scope of the credential + API origin currently issuing requests. Only a
 * short, non-reversible fingerprint is kept; the bearer itself never becomes
 * part of a key, is never persisted and is never logged.
 * @returns {string}
 */
function _requestCredentialScope() {
  // Both fields are kept in sync by init()/_setAccessToken()/the silent
  // refresh path, so reading state avoids a second storage round-trip (and
  // any side effects) on every request.
  const token = state.token || state.accessToken || "";
  return `${state.baseUrl || ""}|u:${credentialFingerprint(token)}`;
}

/**
 * Whether the credential/origin that issued a request is still the active one.
 *
 * The signed-in user (or API origin) can change while a GET is on the wire.
 * That response still belongs to its original caller, so it is returned to
 * them, but writing it into the shared response/ETag cache under the new
 * identity would hand one user's data to the next one on the same endpoint.
 * init()/logout clear the caches on switch, but a response landing AFTER that
 * switch and after the new user's first request would otherwise repopulate
 * them. Checking the scope at write time closes that window without changing
 * what the original caller receives.
 *
 * @param {string} credentialScope
 * @returns {boolean}
 */
function _scopeStillCurrent(credentialScope) {
  return credentialScope === _requestCredentialScope();
}

/** Last scope observed by request(); a change invalidates all cached bodies. */
let _lastRequestScope = null;

/**
 * Remove an in-flight dedup entry only when it still belongs to `promise`.
 *
 * A mutation, logout, credential switch, or scope change clears the dedup map
 * while older GETs are still on the wire. A newer request may then register the
 * same key. Deleting unconditionally in the older request's `finally` (or on
 * its retry path) would evict that newer entry, so the next mount would issue a
 * duplicate fetch — dedup silently stops working right after invalidation.
 *
 * @param {string|null} dedupKey
 * @param {Promise<*>} promise
 */
function _deleteOwnPending(dedupKey, promise) {
  if (!dedupKey) return;
  // get() also drops an expired entry, which is correct: a stale entry must
  // never be handed to a later caller anyway.
  if (_pendingRequests.get(dedupKey) === promise) {
    _pendingRequests.delete(dedupKey);
  }
}

/**
 * Rate limit tracking — keyed by bucket header when present, with an
 * endpoint alias so getRateLimitInfo(endpoint) works regardless of whether
 * the bucket was supplied. See _updateRateLimitInfo / getRateLimitInfo.
 * @type {Map<string, RateLimitInfo>}
 */
const _rateLimits = new Map();

/** Hard bound on rate-limit buckets (keyed by a server-supplied header). */
export const MAX_RATE_LIMIT_ENTRIES = 100;

/**
 * The bucket name comes straight off a response header and is used as a Map
 * key (and handed to the rate-limit modal). The entry COUNT is bounded, but
 * without a per-value cap a hostile/compromised server could still pin memory
 * with one enormous bucket per slot. Fall back to the endpoint when the value
 * is missing, non-string, or too long.
 */
export const MAX_RATE_LIMIT_BUCKET_CHARS = 256;

function _readRateLimitBucket(response, endpoint) {
  try {
    const raw = response.headers?.get?.("X-RateLimit-Bucket");
    if (typeof raw === "string" && raw && raw.length <= MAX_RATE_LIMIT_BUCKET_CHARS) {
      return raw;
    }
  } catch {
    // Malformed headers object — keep the endpoint fallback.
  }
  return endpoint;
}

/** Store a rate-limit entry, evicting the oldest when the map is full. */
function _setRateLimit(key, info) {
  if (!_rateLimits.has(key) && _rateLimits.size >= MAX_RATE_LIMIT_ENTRIES) {
    const oldest = _rateLimits.keys().next().value;
    if (oldest !== undefined) _rateLimits.delete(oldest);
  }
  _rateLimits.set(key, info);
}

/**
 * Retry queue for rate limited requests
 * @type {Array}
 */
const _retryQueue = [];

/** @type {number} */
let _sessionGeneration = 0;

/**
 * Bumped on every successful mutation. A GET that started before a write must
 * not repopulate the cache with its pre-write body when it finally settles.
 * @type {number}
 */
let _mutationGeneration = 0;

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
  // Single source of truth at boot (F2): the stored credential
  // (sessionStorage plexichat_api_access_token, which mirrors the
  // HttpOnly plexichat_token cookie) is preferred over the injected
  // bootstrap DOM data-token. Bootstrap is only used when no stored
  // credential exists; when both exist and differ the stored value wins
  // and conflicting state is cleared so Authorization and
  // X-API-Access-Token never carry different sessions.
  state.token = null;
  state.accessToken = null;
  _getAccessToken();
  state.clientVersion = window.PLEXICHAT_VERSION || window.PLEXICHAT_CONFIG?.version || "1.0.0a155";

  const bootstrap = bearerToken ? String(bearerToken).trim() : "";
  if (state.accessToken && bootstrap && bootstrap !== state.accessToken) {
    // Conflicting sessions at boot — prefer stored cookie/mirror, drop bootstrap divergence
    state.token = state.accessToken;
  } else if (state.accessToken) {
    state.token = state.accessToken;
  } else if (bootstrap) {
    state.token = bootstrap;
    _setAccessToken(bootstrap);
  }

  _cache.clear();
  // A re-init may be a different signed-in user. Never let an in-flight GET
  // from the previous session be handed to the new one on the same path.
  _pendingRequests.clear();
  _loadPersistentCache();

  return PlexiAPI;
}

// registerSessionCleanup is re-exported from ./state.js (see the export
// block below); the registry itself lives there to stay outside the
// core.js <-> index.js import cycle.

function clearSessionState() {
  _sessionGeneration += 1;
  _retryQueue.length = 0;
  // The user-batch / ack / setting queues that used to live in this module
  // were split into api/settings.js and api/channel-mgmt.js|channels.js; each
  // of those registers its own session-cleanup hook (clearSettingQueue,
  // clearAcknowledgementQueue), so clearing them here again would be dead
  // bookkeeping — and referencing the removed _userBatchQueue was a
  // ReferenceError on every session teardown.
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
  _silentRefreshInFlight.clear();
  _lastSilentRefreshAt.clear();
  _rateLimits.clear();
  // Session teardown is an authorization withdrawal, not just a credential
  // wipe. The maps above are API-layer caches, but a resolved Stash signed
  // media URL (a short-lived capability token) and loaded avatar images live in
  // module-level UI caches that a cache HIT serves with no credential check.
  // Without these seams a capability minted under the outgoing session keeps
  // being handed back after logout / 401 sign-out until its own expiry. Both
  // calls are no-ops in contexts that never mounted those UIs. Use window
  // seams: importing the UI modules here would create an import cycle.
  try { globalThis.window?.invalidateStashCapability?.(); } catch { /* no Stash UI */ }
  try { globalThis.window?.revokeAvatarCaches?.(); } catch { /* no avatar UI */ }
  safeStorageRemove(localStorage, "plexichat_api_cache");
  // Session teardown must wipe every credential-bearing browser-storage
  // key, not just the access-token mirror. An explicit logout() and the
  // 401 sign-out in request() both funnel through here; the legacy
  // session-token keys and the parked OAuth challenge / PKCE verifier
  // used to survive because only the UI-layer clearCache() removed them,
  // which the API-layer teardown cannot rely on. Leaving them behind is a
  // script-readable credential retained after logout / 401.
  safeStorageRemove(localStorage, "plexichat-token");
  safeStorageRemove(localStorage, "plexichat_token");
  safeStorageRemove(localStorage, "plexichat_user");
  safeStorageRemove(sessionStorage, "plexichat_oauth_challenge_token");
  safeStorageRemove(sessionStorage, "plexichat_oauth_code_verifier");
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
      sessionStorage.removeItem("plexichat_api_access_token");
    }
  } catch {
    // Storage may be blocked; cookie authentication can still proceed.
  }
  try {
    const legacyToken = localStorage.getItem("plexichat_api_access_token");
    if (legacyToken) {
      try {
        // Legacy bearer tokens are migrated only for this process; do not
        // persist credentials in browser storage where script access can steal them.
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
    safeStorageRemove(sessionStorage, "plexichat_api_access_token");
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
  if (!candidate || ['null', 'undefined'].includes(String(candidate).toLowerCase())) {
    return `${origin}/api/v1`;
  }

  // Strip query string and fragment — only origin+pathname are meaningful
  // for the API base and retaining them would produce malformed URLs.
  const hashIdx = candidate.indexOf('#');
  if (hashIdx !== -1) candidate = candidate.slice(0, hashIdx);
  const qIdx = candidate.indexOf('?');
  if (qIdx !== -1) candidate = candidate.slice(0, qIdx);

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
    let pathname = parsed.pathname.replace(/\/+$/, '');
    // Already points at /api/vN (any version) — don't blindly append /api/v1
    if (/\/api\/v\d+\/?$/i.test(pathname)) {
      // Normalize to the requested version if caller pinned a specific one;
      // otherwise keep what they gave. The canonical client version is v1.
      // If they sent /api/v2, preserve it instead of appending /api/v1.
      return `${parsed.origin}${pathname}`;
    }
    // Bare /api without version -> append /v1
    if (pathname === '/api') pathname = '/api/v1';
    else if (!pathname.endsWith('/api/v1')) pathname = `${pathname}/api/v1`;
    return `${parsed.origin}${pathname || '/api/v1'}`;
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
 * attempt per 10s PER CREDENTIAL). Uses a raw fetch to avoid re-entering
 * request()'s auth-failure handling. Returns true when a fresh bearer token
 * was stored.
 *
 * Both the in-flight entry and the throttle are keyed by the credential scope
 * (origin + a fingerprint of the active bearer). A single module-level promise
 * used to let a caller who arrived after a user/credential swap await — and
 * then apply — the PREVIOUS identity's rotation. SingleWinnerDedup keeps one
 * winner per credential with correct cleanup (a late `finally` never evicts a
 * newer winner).
 */
const SILENT_REFRESH_THROTTLE_MS = 10000;
/** @type {SingleWinnerDedup} */
const _silentRefreshInFlight = new SingleWinnerDedup();
/** @type {Map<string, number>} */
const _lastSilentRefreshAt = new Map();
async function _trySilentTokenRefresh() {
  const credentialKey = _requestCredentialScope();
  const now = Date.now();
  if (now - (_lastSilentRefreshAt.get(credentialKey) ?? 0) < SILENT_REFRESH_THROTTLE_MS) {
    return false;
  }
  const promise = _silentRefreshInFlight.run(credentialKey, async () => {
    try {
      const refreshReq = _credentialedFetchTarget(`${state.baseUrl}/auth/refresh`, { "X-Plexichat-Request": "1" });
      if (!refreshReq) return false;
      const res = await fetch(refreshReq.url, {
        method: "POST",
        headers: refreshReq.headers,
        credentials: refreshReq.credentials,
      });
      if (!res.ok) return false;
      // A 2xx IS a successful refresh. Browser (cookie) flows deliberately
      // omit the token from the body — the rotated credential arrives in the
      // re-issued HttpOnly cookie — so treating "no token in body" as failure
      // left the caller holding a pre-rotation bearer that the server had
      // already invalidated: every later request 401'd until a page reload.
      const body = await res.json().catch(() => null);
      const token =
        body && (body.token || body.access_token || body.data?.token);
      if (token) {
        // The rotated value is a bearer SESSION token: keep it only in the
        // bearer slot (login/register/OAuth/2FA all follow this rule). Writing
        // it to the X-API-Access-Token slot would clobber a distinct,
        // legitimately registered API access token and echo the session
        // credential as a second header on every subsequent request.
        state.token = token;
      } else {
        // Cookie flow: drop any stale in-memory bearer (and the DOM bootstrap
        // copy) so the freshly rotated cookie is the only credential sent.
        state.token = null;
        _setAccessToken(null);
      }
      return true;
    } catch {
      return false;
    }
  });
  try {
    return await promise;
  } finally {
    // Only throttle after an attempt completes: a failed attempt should not
    // block the next legitimate retry for a full 10 s (flaky network
    // observation in findings L1-L8). Record timestamp on completion, for the
    // credential that actually made the attempt.
    _lastSilentRefreshAt.set(credentialKey, Date.now());
  }
}

/** How long a request waits for a page boot to publish the API base URL. */
const API_BASE_URL_BOOT_WAIT_MS = 5000;

/**
 * True while a real page boot has not published the API base URL yet.
 *
 * A unit test drives this module against a bare happy-dom Window: it lives on
 * about:blank and installs no config object, so nothing is pending there. A
 * served page is http(s) and always carries config.js's
 * window.PLEXICHAT_CONFIG (or the API handshake the shell publishes).
 * @returns {boolean}
 */
function _apiBootPending() {
  if (state.baseUrl) return false;
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  const protocol = window.location?.protocol;
  return (
    (protocol === "http:" || protocol === "https:")
    && !!(window.PLEXICHAT_CONFIG || window.PLEXICHAT_API_READY)
  );
}

/**
 * Wait for a page boot to publish state.baseUrl, bounded so a boot that never
 * runs cannot hang the request.
 * @param {number} [timeoutMs=API_BASE_URL_BOOT_WAIT_MS]
 * @returns {Promise<void>}
 */
async function _waitForApiBaseUrl(timeoutMs = API_BASE_URL_BOOT_WAIT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (!state.baseUrl && Date.now() < deadline) {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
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
  // The suite launcher renders, and loads its catalog, from its DOMContentLoaded
  // handler, which can run before app/init.js has called PlexiAPI.init(). With
  // no base URL the endpoint resolves against the page origin (`/suite/apps`),
  // which the dev server and every reverse proxy answer with the HTML app
  // shell: the body fails to parse, the caller reports "Request failed (200)",
  // and the suite degrades to its offline catalog in which every app is
  // unavailable, so a deep link gets refused. Yield until the boot publishes a
  // base URL: both handlers listen on the same DOMContentLoaded event, so the
  // yield is what lets init() run. The origin + /api/v1 fallback init() applies
  // when no server URL is configured stays as the last resort. state.baseUrl
  // itself is left alone so init() still owns it.
  if (_apiBootPending()) await _waitForApiBaseUrl();
  const baseUrl = state.baseUrl || normalizeApiBaseUrl('');
  const cacheKey = `${method}:${endpoint}`;
  const requestGeneration = _sessionGeneration;
  const mutationGeneration = _mutationGeneration;

  const credentialScope = _requestCredentialScope();
  if (credentialScope !== _lastRequestScope) {
    // The credential or API origin changed since the last request. Nothing
    // cached or in flight under the previous identity may be served now, even
    // though the endpoint path is identical (defense in depth for token swaps
    // that do not go through init()/clearSessionState()).
    _lastRequestScope = credentialScope;
    _cache.clear();
    _etagCache.clear();
    _pendingRequests.clear();
  }
  const dedupKey = method === "GET"
    ? createDedupKey(method, `${baseUrl}${endpoint}`, credentialScope)
    : null;

  // Capture what the conditional path needs BEFORE the fresh-cache check
  // below: _getCached() DROPS an expired entry, so a lookup taken afterwards
  // would find nothing and a 304 could not be answered from the stale body.
  // Hold the body WITHOUT cloning (snapshots are immutable); 304 clones it.
  const etagForRevalidation = method === "GET" ? _getEtagCache(cacheKey) : null;
  const staleBodyForRevalidation = etagForRevalidation
    ? _peekCached(cacheKey, { clone: false })
    : null;

  if (method === "GET" && useCache) {
    const cached = _getCached(cacheKey);
    if (cached) return cached;
  }

  if (method === "GET") {
    const pending = _pendingRequests.get(dedupKey);
    if (pending) {
      return await pending;
    }
  }

  // A FormData / Blob / URLSearchParams body has to reach fetch untouched:
  // JSON.stringify() serializes a FormData to "{}" (silently dropping the
  // upload), and the browser must set the multipart boundary itself, so the
  // JSON content type would corrupt it. Every other body keeps the JSON path.
  const isRawBody =
    typeof data === "object" &&
    data !== null &&
    ((typeof FormData !== "undefined" && data instanceof FormData) ||
      (typeof Blob !== "undefined" && data instanceof Blob) ||
      (typeof URLSearchParams !== "undefined" && data instanceof URLSearchParams));

  const headers = {
    Accept: "application/json",
  };
  // Only send Content-Type when a body will be present — GETs and
  // body-less requests otherwise trigger an unnecessary CORS preflight.
  if (data !== null && data !== undefined && !isRawBody) {
    headers["Content-Type"] = "application/json";
  }

  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }

  const accessToken = _getAccessToken();
  if (accessToken) {
    headers["X-API-Access-Token"] = accessToken;
  }

  if (MUTATING_METHODS.includes(method)) {
    headers["X-Plexichat-Request"] = "1";
  }

  // ETag revalidation: send the conditional header only when we still hold a
  // body to answer a 304 from. Sending it from the remembered ETag alone turned
  // the 304 into an unparsable empty body and a permanent {error:{code:304}}
  // loop, because the fresh-cache check above had already dropped the entry.
  if (method === "GET" && etagForRevalidation && staleBodyForRevalidation) {
    headers["If-None-Match"] = etagForRevalidation;
  }

  // Gate the target before any bytes (or credentials) leave the page.
  const safeRequest = _credentialedFetchTarget(state.baseUrl + endpoint, headers);
  if (!safeRequest) {
    return { error: { code: 0, message: "Refusing an unsafe fetch target" } };
  }

  const options = { method, headers: safeRequest.headers, credentials: safeRequest.credentials };
  if (data !== null && data !== undefined) {
    options.body = isRawBody ? data : JSON.stringify(data);
  }

  const controller = new AbortController();
  _activeControllers.add(controller);
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  options.signal = controller.signal;

  const requestPromise = (async () => {
    try {
      let response;
      try {
        response = await fetch(safeRequest.url, options);
        clearTimeout(timeoutId);
        if (requestGeneration !== _sessionGeneration) {
          return { error: { code: 0, message: "Session ended" } };
        }
      } catch (fetchError) {
        clearTimeout(timeoutId);
        if (requestGeneration !== _sessionGeneration) {
          return { error: { code: 0, message: "Session ended" } };
        }
        console.warn(`Fetch failed for ${safeLogEndpoint(endpoint)}:`, fetchError);

        if (method === "GET" && retryCount < 2) {
          console.log(`Retrying ${safeLogEndpoint(endpoint)} due to network error (attempt ${retryCount + 1})...`);
          await _sleep(1000 * (retryCount + 1));
          if (requestGeneration !== _sessionGeneration) {
            return { error: { code: 0, message: "Session ended" } };
          }
          _deleteOwnPending(dedupKey, requestPromise);
          return request(method, endpoint, data, useCache, retryCount + 1);
        }
        throw fetchError;
      }

      if (response.status === 429) {
        if (requestGeneration !== _sessionGeneration) {
          return { error: { code: 0, message: "Session ended" } };
        }
        let retryAfter = _parseRetryAfter(response);
        // The generic "Rate limited"/"You are being rate limited." strings
        // tell the user nothing about *when* they can try again. The 429 body
        // usually carries a specific message (e.g. "Slowmode is enabled.
        // Try again in 4.2s") and retry_after, so read it before the body is
        // abandoned. A malformed/absent body keeps the header-derived value.
        let serverMessage = '';
        let bodyRetryAfter = null;
        try {
          const body = await response.json();
          if (body && typeof body === 'object') {
            const nested = body.error && typeof body.error === 'object' ? body.error : null;
            if (typeof nested?.message === 'string') serverMessage = nested.message;
            else if (typeof body.message === 'string') serverMessage = body.message;
            const rawBodyRetry = body.retry_after ?? nested?.retry_after;
            bodyRetryAfter = parseRetryAfterSeconds(rawBodyRetry);
          }
        } catch {
          // No JSON body (or an opaque response) — keep the header value.
        }
        const headerRetryAfter = parseRetryAfterSeconds(retryAfter);
        if (bodyRetryAfter != null && (headerRetryAfter == null || headerRetryAfter <= 1)) {
          retryAfter = bodyRetryAfter;
        }
        _updateRateLimitInfo(endpoint, response);
        _notifyRateLimit(endpoint, response, retryAfter);

        if (retryCount < 3 && retryAfter < 30) {
          console.log(`Rate limited on ${safeLogEndpoint(endpoint)}, retrying in ${retryAfter}s`);
          await _sleep(retryAfter * 1000);
          if (requestGeneration !== _sessionGeneration) {
            return { error: { code: 0, message: "Session ended" } };
          }
          _deleteOwnPending(dedupKey, requestPromise);
          return request(method, endpoint, data, useCache, retryCount + 1);
        }

        return {
          error: {
            code: 429,
            message: cooldownMessage(retryAfter, serverMessage),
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
        console.warn(`Auth error on ${safeLogEndpoint(endpoint)}: ${response.status}`);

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
            // One refresh attempt before destroying the session: a 401 here is
            // frequently just a token the server rotated a moment ago (another
            // tab refreshed first), and the refresh endpoint can recover it.
            // Signing out on the first 401 turned that race into a forced
            // logout that discarded the user's live session.
            const refreshed = await _trySilentTokenRefresh();
            if (refreshed && retryCount < 1) {
              // Drop our own pending-dedup entry first: this GET registered
              // itself in _pendingRequests, so recursing with the same
              // cacheKey would hand back THIS in-flight promise and the
              // request would await itself forever — the caller hangs, the
              // sign-out below never runs, and every later /users/@me waits
              // on the same dead promise for the life of the page.
              _deleteOwnPending(dedupKey, requestPromise);
              return request(method, endpoint, data, false, retryCount + 1);
            }
            console.log("Session expired, signing out...");
            // Capture bearer credential before wiping state so the server
            // can actually revoke a bearer-only session (F5). clearSessionState
            // would otherwise drop Authorization/X-API-Access-Token and the
            // raw fetch would arrive unauthenticated, leaving the 720h session
            // alive server-side after the client believes it logged out.
            const _logoutBearer = state.token || _getAccessToken() || null;
            const _logoutHeaders = { "X-Plexichat-Request": "1" };
            if (_logoutBearer) {
              _logoutHeaders["Authorization"] = `Bearer ${_logoutBearer}`;
              _logoutHeaders["X-API-Access-Token"] = _logoutBearer;
            }

            clearSessionState();

            const logoutReq = _credentialedFetchTarget(`${state.baseUrl}/auth/logout`, _logoutHeaders);
            if (logoutReq) {
              fetch(logoutReq.url, {
                method: "POST",
                headers: logoutReq.headers,
                credentials: logoutReq.credentials,
              }).catch(() => {}).finally(() => {
                const loginPage = "/";
                if (window.location.pathname !== loginPage) {
                  // Single validated navigation sink (no raw location assignment).
                  navigateTo(loginPage);
                }
              });
            } else if (window.location.pathname !== "/") {
              // Never send the bearer off-origin; finish the local sign-out.
              navigateTo("/");
            }
          } else {
            const refreshed = await _trySilentTokenRefresh();
            if (refreshed && retryCount < 1) {
              // Drop our own pending-dedup entry first: recursing with the
              // same cacheKey would otherwise find THIS in-flight promise and
              // await itself forever.
              _deleteOwnPending(dedupKey, requestPromise);
              return request(method, endpoint, data, false, retryCount + 1);
            }
          }
        }

        const errorResult = await response.json().catch(() => ({}));
        const errorMsg = errorResult.error?.message || "";

        if (response.status === 403) {
          if (errorMsg === "Username change required") {
            if (typeof showForceUsernameChangeModal === "function") {
              window.showForceUsernameChangeModal();
            }
          } else if (errorMsg === "Account suspended") {
            if (typeof showAccountSuspendedModal === "function") {
              window.showAccountSuspendedModal(errorResult.error?.reason);
            }
          }
        }

        // A 403 is a permission denial, not a failed login. When the server
        // sends no message, callers surface error.message in a toast, so the
        // old "Authentication failed" fallback told users nothing about why
        // the action was refused (and blamed authentication). Keep any
        // specific server message untouched; only the generic fallback changes.
        const defaultErrorMsg = response.status === 403
          ? "You do not have permission to perform this action"
          : "Authentication failed";

        return {
          error: {
            code: response.status,
            message: errorMsg || defaultErrorMsg,
            auth_failed: true,
            reason: errorResult.error?.reason,
          },
        };
      }

      // Capture ETag for future conditional requests (staleness
      // revalidation path for long-TTL keys). Guard against missing
      // headers or opaque responses that would throw on .get().
      try {
        const etag = response.headers?.get?.("ETag") || response.headers?.get?.("etag");
        if (etag && method === "GET" && _scopeStillCurrent(credentialScope)) {
          _setEtagCache(cacheKey, etag);
        }
      } catch {
        // Ignore header access errors
      }

      if (response.status === 304) {
        const cached = _getCached(cacheKey, { allowStale: true }) ||
          (staleBodyForRevalidation && _cloneCachedValue(staleBodyForRevalidation));
        if (cached) {
          // Content is unchanged: refresh the entry so it is no longer stale
          // (guarded so a mid-flight session change cannot repopulate the new
          // session's cache with the old session's body, mirroring the 200
          // path below).
          if (
            requestGeneration === _sessionGeneration &&
            mutationGeneration === _mutationGeneration &&
            _scopeStillCurrent(credentialScope)
          ) {
            _setCache(cacheKey, cached, _getCacheTTL(endpoint));
          }
          return cached;
        }
        // No stale entry to revalidate — fall through to normal handling
      }

      if (response.status === 204) {
        return { success: true };
      }

      let result;
      try {
        result = await response.json();
      } catch {
        // Non-JSON (e.g. 500 HTML) — surface as error without throwing
        return { error: { code: response.status || 0, message: `Request failed (${response.status})` } };
      }

      if (
        method === "GET" && !result.error &&
        requestGeneration === _sessionGeneration &&
        mutationGeneration === _mutationGeneration &&
        _scopeStillCurrent(credentialScope)
      ) {
        _setCache(cacheKey, result, _getCacheTTL(endpoint));
      }

      if (method !== "GET" && !result.error) {
        // A successful mutation may have changed any of the resources other
        // callers are coalescing. Drop in-flight dedup state so the next GET
        // cannot reuse a promise (or cached body) from before the write, and
        // stop any GET that started earlier from caching its pre-write body
        // when it settles later.
        _mutationGeneration += 1;
        _pendingRequests.clear();
        await _invalidateRelatedCaches(endpoint);
      }

      return result;
    } catch (error) {
      return { error: { code: 0, message: error?.message || String(error) } };
    } finally {
      _deleteOwnPending(dedupKey, requestPromise);
      _activeControllers.delete(controller);
    }
  })();

  if (method === "GET") {
    _pendingRequests.set(dedupKey, requestPromise);
  }

  return requestPromise;
}

/**
 * How long a multipart upload may take before it is aborted. File transfers
 * legitimately run longer than the 30s JSON-request default.
 * @type {number}
 */
const UPLOAD_TIMEOUT_MS = 300000;

/**
 * POST a multipart/raw body (FormData, Blob) through {@link request}.
 *
 * The hand-rolled fetches this replaced each re-implemented the auth headers
 * and skipped the rest of the pipeline, so an expired session during an upload
 * was force-logged-out instead of silently refreshed and a failure came back as
 * a raw body rather than the standard {error} envelope. Everything but the
 * JSON encoding and the longer timeout is the shared request() behaviour.
 *
 * @param {string} endpoint - API endpoint (appended to the base URL)
 * @param {FormData|Blob} body - The multipart/raw body
 * @param {string} [method="POST"] - HTTP method
 * @returns {Promise<ApiResponse>}
 */
function requestUpload(endpoint, body, method = "POST") {
  return request(method, endpoint, body, false, 0, UPLOAD_TIMEOUT_MS);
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
      if (MUTATING_METHODS.includes(method)) {
        headers["X-Plexichat-Request"] = "1";
      }

      const safeRequest = _credentialedFetchTarget(state.baseUrl + endpoint, headers);
      if (!safeRequest) {
        resolve({ error: { code: 0, message: "Refusing an unsafe fetch target", before_upload: true } });
        return;
      }
      const xhr = new XMLHttpRequest();
      xhr.open(method, safeRequest.url, true);
      xhr.withCredentials = safeRequest.credentials === "include";
      Object.entries(safeRequest.headers).forEach(([name, value]) => xhr.setRequestHeader(name, value));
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
  try {
    const retryHeader = response.headers?.get?.("Retry-After");
    if (retryHeader) {
      const seconds = parseFloat(retryHeader);
      if (!isNaN(seconds)) return seconds;
    }
  } catch {
    // Malformed headers object — fall through to default.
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
  const bucket = _readRateLimitBucket(response, endpoint);
  let remaining = null;
  let reset = null;
  try {
    remaining = response.headers?.get?.("X-RateLimit-Remaining") ?? null;
    reset = response.headers?.get?.("X-RateLimit-Reset") ?? null;
  } catch {
    // Headers unavailable — use defaults above.
  }
  if (typeof window.showRateLimitModal === "function") {
    // A 429 can hit a path carrying a one-time credential, e.g.
    // /webhooks/{id}/{token} or /features/push/tokens/{token}. The modal
    // renders both fields into its DOM, and `bucket` falls back to the raw
    // endpoint when no X-RateLimit-Bucket header is present, so mask both
    // before handing them off (same rule as the console redaction).
    window.showRateLimitModal({
      endpoint: safeLogEndpoint(endpoint),
      bucket: safeLogEndpoint(bucket),
      retryAfter,
      remaining,
      reset,
    });
  }
}

/**
 * Update rate limit tracking.
 * @param {string} endpoint
 * @param {Response} response
 */
function _updateRateLimitInfo(endpoint, response) {
  const bucket = _readRateLimitBucket(response, endpoint);
  let remaining = 999;
  let reset = 0;
  try {
    const remRaw = response.headers?.get?.("X-RateLimit-Remaining");
    const resetRaw = response.headers?.get?.("X-RateLimit-Reset");
    const r = remRaw != null ? parseInt(remRaw, 10) : NaN;
    const rs = resetRaw != null ? parseInt(resetRaw, 10) : NaN;
    remaining = Number.isFinite(r) ? r : 999;
    reset = Number.isFinite(rs) ? rs : 0;
  } catch {
    // Headers unavailable — keep defaults
  }
  const info = { remaining, reset, endpoint, bucket };
  _setRateLimit(bucket, info);
  // Also store under raw endpoint so getRateLimitInfo(endpoint) always hits
  // even when the server groups the bucket differently.
  if (bucket !== endpoint) _setRateLimit(endpoint, info);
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
  const direct = _rateLimits.get(endpoint);
  if (direct) return direct;
  // Fallback: scan for an entry whose bucket or endpoint alias matches.
  for (const info of _rateLimits.values()) {
    if (info.endpoint === endpoint || info.bucket === endpoint) return info;
  }
  return null;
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
// names from './core.js' stay valid. Shadowed setting/batch/ack queue stubs
// previously exported from here are intentionally omitted — the live state
// lives in api/settings.js (and related modules) and is accessed via their
// exports; re-exporting stale const copies would diverge under spread
// assembly in api/index.js.
export {
  cacheVersion,
  _cache,
  _cacheTTL,
  _etagCache,
  _pendingRequests,
  _silentRefreshInFlight,
  _lastSilentRefreshAt,
  _rateLimits,
  _retryQueue,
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
  _peekCached,
  _setCache,
  _getEtagCache,
  configureCacheLimits,
  invalidateCache,
  _schedulePersistentSave,
  cancelScheduledPersistentSave,
  preloadCommonData,
  warmCache,
  getCacheStats,
  cleanupCache,
  request,
  safeLogEndpoint,
  requestUpload,
  requestWithProgress,
  _parseRetryAfter,
  _notifyRateLimit,
  _updateRateLimitInfo,
  _sleep,
  getRateLimitInfo,
  _invalidateRelatedCaches,
};
