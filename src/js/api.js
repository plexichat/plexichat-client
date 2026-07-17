/**
 * Plexichat API Client - Direct API calls to FastAPI server
 */
var PlexiAPI = window.PlexiAPI || {
  baseUrl: null,
  token: null,
  accessToken: null,
  serverVersion: null,
  clientVersion: null,
  cacheVersion: "1.0",
  isCompatible: true,
  updateRequired: false,

  // In-memory cache with TTL (configurable) - optimized for low latency
  _cache: new Map(),
  _cacheTTL: {
    "/users/@me": 300000, // 5 minutes - user data rarely changes
    "/users/@me/features": 600000, // 10 minutes - tier/badges very stable
    "/users/@me/settings": 300000, // 5 minutes - settings rarely change
    "/servers": 300000, // 5 minutes - server list
    "/servers/": 300000, // 5 minutes - individual server data
    "/relationships/@me": 300000, // 5 minutes - friends rarely change
    "/users/": 300000, // 5 minutes - user profiles
    "/channels/": 300000, // 5 minutes - channel data
    "/health": 30000, // 30 seconds - health checks
    "/version": 600000, // 10 minutes - version rarely changes
    "/status": 10000, // 10 seconds - status can change
    default: 60000, // 1 minute default
  },

  // ETag cache for conditional requests
  _etagCache: new Map(),

  // Pending requests for deduplication
  _pendingRequests: new Map(),

  // User batch lookup queue
  _userBatchQueue: [],
  _userBatchTimeout: null,

  // Rate limit tracking
  _rateLimits: new Map(),
  _retryQueue: [],

  init(apiUrl, token = null) {
    // Return a promise that resolves once the API client is wired up
    // (so callers can `await PlexiAPI.init(...)` and know it's safe to
    // immediately make requests).
    return this._initAsync(apiUrl, token);
  },

  async _initAsync(apiUrl, token = null) {
    // Ensure baseUrl includes /api/v1 prefix for all API calls
    // For production, if the current origin is :8443 (client),
    // we must ensure the API calls go to :443 (backend).
    let base = (apiUrl || window.PLEXICHAT_API_URL || "").replace(/\/$/, "");

    // If baseUrl is relative, it will use the current window origin (e.g. :8443)
    // We want it to point to the backend origin from config if available
    if (base && !base.startsWith("http")) {
      const defaultAddr = (window.PLEXICHAT_DEFAULT_SERVER || "").replace(
        /\/$/,
        "",
      );
      if (defaultAddr) {
        base = defaultAddr + (base.startsWith("/") ? base : "/" + base);
      }
    }

    // Final fallback: if still relative or empty, try to derive from current origin
    if (!base || !base.startsWith("http")) {
      const origin = window.location.origin;
      if (origin.includes(":8443")) {
        // Client is on 8443, backend is on 443
        base =
          origin.replace(":8443", "") +
          (base.startsWith("/") ? base : "/" + base);
      } else if (!base) {
        base = origin + "/api/v1";
      }
    }

    if (base && !base.endsWith("/api/v1")) {
      base = base + "/api/v1";
    }
    this.baseUrl = base;
    // token is optional — cookie-auth sessions pass null here.
    // API clients and bots may pass a bearer token for non-browser use.
    this.token = token || null;
    this.accessToken = null;
    this._getAccessToken();
    this.clientVersion =
      window.PLEXICHAT_VERSION ||
      window.PLEXICHAT_CONFIG?.version ||
      "a.1.0-108";

    // If a stored access token exists, use it as the bearer token too
    if (!this.token && this.accessToken) {
      this.token = this.accessToken;
    }

    // Clear in-memory cache when API is re-initialized
    this._cache.clear();
    // Load persistent cache from localStorage
    this._loadPersistentCache();

    // If we're using cookie auth (no bearer token) the WebSocket
    // gateway will refuse a connection that has no token. The server
    // exposes a tiny endpoint that exchanges the HttpOnly session cookie
    // for a short-lived WS auth ticket. Try to fetch it now so the
    // WebSocket manager can call `identify()` with a valid token.
    if (!this.token) {
      try {
        const ticket = await this.fetchWsTicket();
        if (ticket && ticket.token) {
          this.token = ticket.token;
        }
      } catch (e) {
        // Endpoint not implemented on this server (405) or network
        // error — fall through; WebSocket will surface a clearer error
        // when it tries to identify.
        void e;
      }
    }

    return this;
  },

  /**
   * Exchange the current HttpOnly session cookie for a short-lived
   * WebSocket auth ticket. Returns { token, expires_at } on success.
   * If the server doesn't implement the endpoint, returns null.
   */
  async fetchWsTicket() {
    try {
      const result = await this.request(
        "POST",
        "/auth/ws-ticket",
        null,
        false,
      );
      if (result && !result.error && result.token) {
        return result;
      }
      return null;
    } catch {
      return null;
    }
  },

  _getAccessToken() {
    if (this.accessToken) return this.accessToken;
    const sessionToken = sessionStorage.getItem("plexichat_api_access_token");
    if (sessionToken) {
      this.accessToken = sessionToken;
      return sessionToken;
    }
    const legacyToken = localStorage.getItem("plexichat_api_access_token");
    if (legacyToken) {
      sessionStorage.setItem("plexichat_api_access_token", legacyToken);
      localStorage.removeItem("plexichat_api_access_token");
      this.accessToken = legacyToken;
      return legacyToken;
    }
    return null;
  },

  _setAccessToken(token) {
    this.accessToken = token || null;
    if (token) {
      sessionStorage.setItem("plexichat_api_access_token", token);
      localStorage.removeItem("plexichat_api_access_token");
    } else {
      sessionStorage.removeItem("plexichat_api_access_token");
      localStorage.removeItem("plexichat_api_access_token");
    }
  },

  /**
   * Get the current API token
   */
  getToken() {
    return this.token;
  },

  _loadPersistentCache() {
    try {
      const stored = localStorage.getItem("plexichat_api_cache");
      if (stored) {
        const envelope = JSON.parse(stored);

        // Version check: if version is missing or mismatched, invalidate entire cache
        if (!envelope.version || envelope.version !== this.cacheVersion) {
          console.log("API Cache version mismatch, clearing...");
          localStorage.removeItem("plexichat_api_cache");
          return;
        }

        const data = envelope.data || {};
        const now = Date.now();
        Object.entries(data).forEach(([key, value]) => {
          if (value.expires > now) {
            this._cache.set(key, value);
          }
        });
      }
    } catch (e) {
      console.warn("Failed to load persistent API cache:", e);
    }
  },

  _savePersistentCache() {
    try {
      const persistentData = {};
      const now = Date.now();
      let hasData = false;

      for (const [key, value] of this._cache.entries()) {
        // Only persist certain endpoints that are stable
        if (
          value.expires > now &&
          (key.includes("/features") ||
            key.includes("/settings") ||
            key.includes("/version"))
        ) {
          persistentData[key] = value;
          hasData = true;
        }
      }

      if (hasData) {
        const envelope = {
          version: this.cacheVersion,
          timestamp: now,
          data: persistentData,
        };
        localStorage.setItem("plexichat_api_cache", JSON.stringify(envelope));
      }
    } catch {}
  },

  /**
   * Update the server address and re-initialize
   */
  setServerAddress(serverAddress) {
    let base = (serverAddress || window.PLEXICHAT_API_URL || "").replace(
      /\/$/,
      "",
    );
    if (base && !base.endsWith("/api/v1")) {
      base = base + "/api/v1";
    }
    this.baseUrl = base;
    this._cache.clear();
    this._rateLimits.clear();
    localStorage.removeItem("plexichat_api_cache");
  },

  /**
   * Negotiate version compatibility with server on startup
   * Should be called before any other API calls
   */
  async negotiateVersion() {
    try {
      const result = await this.request(
        "POST",
        "/version/negotiate",
        {
          client_version: this.clientVersion,
          supported_versions: [this.clientVersion],
        },
        false,
      );

      if (result.error) {
        if (
          result.error.code === "VERSION_OUTDATED" ||
          result.error.code === 426
        ) {
          this.isCompatible = false;
          this.updateRequired = true;
          return {
            compatible: false,
            updateRequired: true,
            message: result.error.message,
            updateUrl: result.error.update_url,
          };
        }
        return { compatible: true, error: result.error };
      }

      this.serverVersion = result.server_version;
      this.isCompatible = result.compatible;
      this.updateRequired = result.update_required || false;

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
  },

  _getCacheTTL(endpoint) {
    // Check for exact match first
    if (this._cacheTTL[endpoint]) return this._cacheTTL[endpoint];
    // Check for prefix matches (e.g., /users/123 matches /users/)
    for (const [key, ttl] of Object.entries(this._cacheTTL)) {
      if (key !== "default" && endpoint.startsWith(key)) return ttl;
    }
    return this._cacheTTL["default"];
  },

  /**
   * Configure cache TTL values
   * @param {Object} config - Object with endpoint patterns as keys and TTL in ms as values
   */
  configureCacheTTL(config) {
    Object.assign(this._cacheTTL, config);
  },

  _getCached(key) {
    const cached = this._cache.get(key);
    if (cached && Date.now() < cached.expires) {
      return cached.data;
    }
    this._cache.delete(key);
    return null;
  },

  _setCache(key, data, ttl) {
    this._cache.set(key, { data, expires: Date.now() + ttl });
    this._schedulePersistentSave();
  },

  async invalidateCache(pattern = null) {
    if (pattern) {
      for (const key of this._cache.keys()) {
        if (key.includes(pattern)) {
          this._cache.delete(key);
        }
      }

      // Also attempt to clear IndexedDB for matching patterns
      try {
        if (
          pattern.includes("/servers") &&
          typeof clearCachedServers === "function"
        ) {
          await clearCachedServers();
        }
        if (
          pattern.includes("/relationships") &&
          typeof clearCachedRelationships === "function"
        ) {
          await clearCachedRelationships();
        }
        if (
          pattern.includes("/users/@me") &&
          typeof clearCachedUser === "function"
        ) {
          await clearCachedUser("current");
        }
      } catch (e) {
        console.warn("Failed to clear IndexedDB during invalidation:", e);
      }
    } else {
      this._cache.clear();
    }
    this._schedulePersistentSave();
  },

  _saveTimeout: null,
  _schedulePersistentSave() {
    if (this._saveTimeout) return;

    this._saveTimeout = setTimeout(() => {
      if (window.requestIdleCallback) {
        window.requestIdleCallback(() => {
          this._savePersistentCache();
          this._saveTimeout = null;
        });
      } else {
        setTimeout(() => {
          this._savePersistentCache();
          this._saveTimeout = null;
        }, 0);
      }
    }, 2000);
  },

  /**
   * Preload commonly needed data for faster subsequent access
   */
  async preloadCommonData() {
    // Fire off requests in parallel - don't await individually
    const promises = [
      this.getMe(),
      this.getServers(),
      this.getRelationships(),
      this.getMyFeatures(),
    ];
    await Promise.allSettled(promises);
  },

  /**
   * Warm the cache with specific data
   */
  warmCache(endpoint, data, ttl = null) {
    const cacheKey = `GET:${endpoint}`;
    const cacheTTL = ttl || this._getCacheTTL(endpoint);
    this._setCache(cacheKey, data, cacheTTL);
  },

  /**
   * Get cache statistics for debugging
   */
  getCacheStats() {
    let totalSize = 0;
    let expiredCount = 0;
    const now = Date.now();

    for (const value of this._cache.values()) {
      totalSize++;
      if (value.expires < now) expiredCount++;
    }

    return {
      totalEntries: totalSize,
      expiredEntries: expiredCount,
      activeEntries: totalSize - expiredCount,
      pendingRequests: this._pendingRequests.size,
    };
  },

  /**
   * Clean up expired cache entries
   */
  cleanupCache() {
    const now = Date.now();
    for (const [key, value] of this._cache.entries()) {
      if (value.expires < now) {
        this._cache.delete(key);
      }
    }
  },

  async request(
    method,
    endpoint,
    data = null,
    useCache = true,
    retryCount = 0,
    timeout = 30000,
  ) {
    const cacheKey = `${method}:${endpoint}`;

    // Check cache first for GET requests
    if (method === "GET" && useCache) {
      const cached = this._getCached(cacheKey);
      if (cached) return cached;
    }

    // Deduplicate in-flight requests for GET
    if (method === "GET") {
      const pending = this._pendingRequests.get(cacheKey);
      if (pending) {
        // IMPORTANT: Must await the existing promise to properly deduplicate
        return await pending;
      }
    }

    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    // Use Bearer token if explicitly set (API clients, bots, backwards compat).
    // For browser sessions, rely on the HttpOnly cookie instead.
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const accessToken = this._getAccessToken();
    if (accessToken) {
      headers["X-API-Access-Token"] = accessToken;
    }

    // CSRF protection for cookie-authenticated sessions:
    // Add the CSRF sentinel header on all mutating requests.
    // The backend requires this header when authenticating via cookie
    // to protect against cross-site request forgery attacks.
    const mutatingMethods = ["POST", "PUT", "PATCH", "DELETE"];
    if (mutatingMethods.includes(method)) {
      headers["X-Plexichat-Request"] = "1";
    }

    const options = { method, headers, credentials: "include" };
    if (data) options.body = JSON.stringify(data);

    // Add timeout to fetch to prevent infinite hangs (configurable per call)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    options.signal = controller.signal;

    const requestPromise = (async () => {
      try {
        let response;
        try {
          response = await fetch(this.baseUrl + endpoint, options);
          clearTimeout(timeoutId);
        } catch (fetchError) {
          clearTimeout(timeoutId);
          // This is usually a NetworkError (connection refused, timeout, etc.)
          console.warn(`Fetch failed for ${endpoint}:`, fetchError);

          // Retry once for network errors if it's a GET request and we haven't retried yet
          if (method === "GET" && retryCount < 2) {
            console.log(
              `Retrying ${endpoint} due to network error (attempt ${retryCount + 1})...`,
            );
            await this._sleep(1000 * (retryCount + 1));
            return this.request(
              method,
              endpoint,
              data,
              useCache,
              retryCount + 1,
            );
          }
          throw fetchError; // Re-throw if we can't retry
        }

        // Handle rate limiting with retry-after
        if (response.status === 429) {
          const retryAfter = this._parseRetryAfter(response);
          this._updateRateLimitInfo(endpoint, response);
          this._notifyRateLimit(endpoint, response, retryAfter);

          if (retryCount < 3 && retryAfter < 30) {
            console.log(
              `Rate limited on ${endpoint}, retrying in ${retryAfter}s`,
            );
            await this._sleep(retryAfter * 1000);
            return this.request(
              method,
              endpoint,
              data,
              useCache,
              retryCount + 1,
            );
          }

          return {
            error: {
              code: 429,
              message: "Rate limited",
              retry_after: retryAfter,
            },
          };
        }

        // Store rate limit headers for tracking
        this._updateRateLimitInfo(endpoint, response);

        // Handle auth errors globally - redirect to login
        // Skip for auth endpoints to allow login/register to work
        if (
          (response.status === 401 || response.status === 403) &&
          !endpoint.startsWith("/auth/")
        ) {
          console.warn(`Auth error on ${endpoint}: ${response.status}`);

          // Automatically sign out on 401 Unauthorized
          // But don't do it if we're currently trying to refresh
          if (response.status === 401 && endpoint !== "/auth/refresh") {
            console.log("Session expired, signing out...");

            this.token = null;
            sessionStorage.removeItem("plexichat_api_access_token");
            localStorage.removeItem("plexichat_api_access_token");

            // Cookie is HttpOnly — we can't clear it from JS.
            // Call the API logout endpoint to revoke the server-side
            // session and have the backend clear the cookie via Set-Cookie.
            fetch(`${this.baseUrl}/auth/logout`, {
              method: "POST",
              headers: { "X-Plexichat-Request": "1" },
              credentials: "include",
            }).finally(() => {
              const loginPage = "/";
              if (window.location.pathname !== loginPage) {
                window.location.href = loginPage;
              }
            });
          }

          // Don't redirect immediately - let the caller handle it
          // But mark the error clearly
          const errorResult = await response.json().catch(() => ({}));
          const errorMsg = errorResult.error?.message || "";

          // Handle special 403 cases (Forced Username Change or Account Suspension)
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

        if (method === "GET" && !result.error) {
          this._setCache(cacheKey, result, this._getCacheTTL(endpoint));
        }

        if (method !== "GET" && !result.error) {
          await this._invalidateRelatedCaches(endpoint);
        }

        return result;
      } catch (error) {
        return { error: { code: 0, message: error.message } };
      } finally {
        // Clean up pending request
        if (method === "GET") {
          this._pendingRequests.delete(cacheKey);
        }
      }
    })();

    // Track pending GET requests for deduplication
    if (method === "GET") {
      this._pendingRequests.set(cacheKey, requestPromise);
    }

    return requestPromise;
  },

  _parseRetryAfter(response) {
    const retryHeader = response.headers.get("Retry-After");
    if (retryHeader) {
      const seconds = parseFloat(retryHeader);
      if (!isNaN(seconds)) return seconds;
    }
    // Default retry after 1 second
    return 1;
  },

  _notifyRateLimit(endpoint, response, retryAfter) {
    const bucket = response.headers.get("X-RateLimit-Bucket") || endpoint;
    const remaining = response.headers.get("X-RateLimit-Remaining");
    const reset = response.headers.get("X-RateLimit-Reset");
    if (typeof window.showRateLimitModal === "function") {
      window.showRateLimitModal({ endpoint, bucket, retryAfter, remaining, reset });
    }
  },

  _updateRateLimitInfo(endpoint, response) {
    const bucket = response.headers.get("X-RateLimit-Bucket") || endpoint;
    const remaining = parseInt(
      response.headers.get("X-RateLimit-Remaining") || "999",
    );
    const reset = parseInt(response.headers.get("X-RateLimit-Reset") || "0");

    this._rateLimits.set(bucket, { remaining, reset, endpoint });
  },

  _sleep(ms) {
    return new Promise(resolve => { setTimeout(resolve, ms); });
  },

  getRateLimitInfo(endpoint) {
    return this._rateLimits.get(endpoint) || null;
  },

  async _invalidateRelatedCaches(endpoint) {
    if (endpoint.includes("/servers") || endpoint.includes("/invites")) {
      await this.invalidateCache("/servers");
    }
    if (endpoint.includes("/channels")) await this.invalidateCache("/channels");
    if (endpoint.includes("/relationships"))
      await this.invalidateCache("/relationships");
    if (endpoint.includes("/users/@me"))
      await this.invalidateCache("/users/@me");
    if (endpoint.includes("/notifications"))
      await this.invalidateCache("/notifications");
  },

  // Auth
  async register(
    username,
    email,
    password,
    options = {},
  ) {
    const body = { username, email, password };
    if (options.access_token) body.access_token = options.access_token;
    if (options.age_verified === true) body.age_verified = true;
    if (options.dob) body.dob = options.dob;
    return this.request("POST", "/auth/register", body);
  },

  async login(username, password) {
    return this.request("POST", "/auth/login", { username, password });
  },

  async verify2FA(challengeToken, code) {
    return this.request("POST", "/auth/2fa", {
      challenge_token: challengeToken,
      code,
    });
  },

  /**
   * Log out the current session.
   * Calls the API to revoke the session and clear the HttpOnly cookie.
   */
  async logout() {
    try {
      await this.request("POST", "/auth/logout", null, false);
    } catch (e) {
      console.warn("Logout request failed:", e);
    } finally {
      // Clear any local state. `token` must be nulled so subsequent
      // in-tab API calls (e.g. via the WebSocket reconnect path) don't
      // try to identify with a stale bearer. WebSocketManager is
      // also asked to drop any cached session so resume() will go
      // through the fresh identify() flow on the next login.
      this.token = null;
      this.accessToken = null;
      this._cache.clear();
      this._etagCache.clear();
      this._pendingRequests.clear();
      this._rateLimits.clear();
      this._userBatchQueue = [];
      this._ackQueue = {};
      this._settingQueue = {};
      if (this._userBatchTimeout) {
        clearTimeout(this._userBatchTimeout);
        this._userBatchTimeout = null;
      }
      // Stop the app-level status poll loop if the page exposed one.
      if (typeof window.stopStatusPolling === "function") {
        try { window.stopStatusPolling(); } catch { /* no-op */ }
      }
      if (this._ackTimeout) {
        clearTimeout(this._ackTimeout);
        this._ackTimeout = null;
      }
      if (this._settingTimeout) {
        clearTimeout(this._settingTimeout);
        this._settingTimeout = null;
      }
      if (this._saveTimeout) {
        clearTimeout(this._saveTimeout);
        this._saveTimeout = null;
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
  },

  /**
   * Check if the current session is authenticated.
   * Uses a lightweight ping to /users/@me.
   * Returns true if authenticated, false otherwise.
   */
  async isAuthenticated() {
    try {
      const result = await this.request("GET", "/users/@me", null, false);
      return !result.error;
    } catch {
      return false;
    }
  },

  async refreshToken() {
    if (!this.token) return { error: "No token to refresh" };

    try {
      const result = await this.request("POST", "/auth/refresh", null, false);
      if (result && result.status === "success" && result.token) {
        this.token = result.token;
        // SECURITY: Avoid storing sensitive tokens in localStorage
        // localStorage.setItem('plexichat_token', result.token);
        localStorage.removeItem("plexichat_user");
        return result;
      }
      return result;
    } catch (e) {
      console.warn("Token refresh failed:", e);
      return { error: e.message };
    }
  },

  // === Passkey (WebAuthn/FIDO2) Methods ===

  /**
   * Check if WebAuthn is supported in this browser
   */
  isPasskeySupported() {
    return (
      typeof window !== "undefined" &&
      window.PublicKeyCredential !== undefined &&
      typeof window.PublicKeyCredential === "function"
    );
  },

  /**
   * Get passkey registration options from server
   */
  async getPasskeyRegisterOptions(deviceName) {
    return this.request("POST", "/auth/passkeys/options/register", {
      device_name: deviceName,
    });
  },

  /**
   * Complete passkey registration with credential from authenticator
   */
  async registerPasskey(challengeId, credential) {
    return this.request("POST", "/auth/passkeys/register", {
      challenge_id: challengeId,
      credential: credential,
    });
  },

  /**
   * Get passkey authentication options from server
   */
  async getPasskeyAuthenticateOptions(username) {
    return this.request("POST", "/auth/passkeys/options/authenticate", {
      username,
    });
  },

  /**
   * Complete passkey authentication
   */
  async authenticateWithPasskey(challengeId, credential) {
    return this.request("POST", "/auth/passkeys/authenticate", {
      challenge_id: challengeId,
      credential: credential,
    });
  },

  /**
   * List all registered passkeys for current user
   */
  async listPasskeys() {
    return this.request("GET", "/auth/passkeys");
  },

  /**
   * Revoke (delete) a passkey
   */
  async revokePasskey(passkeyId) {
    return this.request("DELETE", `/auth/passkeys/${passkeyId}`);
  },

  /**
   * Rename a passkey
   */
  async renamePasskey(passkeyId, name) {
    return this.request("PATCH", `/auth/passkeys/${passkeyId}`, { name });
  },

  // Users
  async getMe(useCache = true) {
    return this.request("GET", "/users/@me", null, useCache);
  },

  async updateMe(data) {
    return this.request("PATCH", "/users/@me", data);
  },

  async deleteAccount(password, code = null) {
    return this.request("DELETE", "/users/@me", { password, code });
  },

  // Data export (DSAR - GDPR Article 20 Right to Portability)
  async requestDataExport(password, format = "json") {
    return this.request("POST", "/users/@me/data-export", { password, format });
  },

  async getDataExports() {
    return this.request("GET", "/users/@me/data-export");
  },

  async getDataExportStatus(requestId) {
    return this.request("GET", `/users/@me/data-export/${requestId}`);
  },

  async cancelDataExport(requestId) {
    return this.request("DELETE", `/users/@me/data-export/${requestId}`);
  },

  /**
   * Download a ready data export as a Blob.
   * Returns { blob, filename, checksum, size, format } on success or
   *         { error: { code, message } } on failure.
   */
  async downloadDataExport(requestId) {
    const url = `/users/@me/data-export/${requestId}/download`;
    const headers = { Accept: "*/*" };

    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    const accessToken = this._getAccessToken();
    if (accessToken) {
      headers["X-API-Access-Token"] = accessToken;
    }

    try {
      const response = await fetch(this.baseUrl + url, {
        method: "GET",
        headers,
        credentials: "include",
      });

      if (!response.ok) {
        let errMsg = `Download failed (${response.status})`;
        try {
          const errBody = await response.json();
          errMsg = errBody.error?.message || errMsg;
        } catch {
          // body wasn't JSON
        }
        return {
          error: {
            code: response.status,
            message: errMsg,
          },
        };
      }

      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
      const filename = filenameMatch
        ? filenameMatch[1]
        : `dsar_export_${requestId}.bin`;

      return {
        blob,
        filename,
        checksum: response.headers.get("X-DSAR-Checksum") || "",
        size: Number(response.headers.get("Content-Length") || blob.size || 0),
        format:
          (response.headers.get("Content-Type") || "")
            .includes("zip")
            ? "zip"
            : "json",
      };
    } catch (error) {
      return { error: { code: 0, message: error.message } };
    }
  },

  async getUser(userId) {
    return this.request("GET", `/users/${userId}`);
  },

  /**
   * Resolve a username to a public user profile (id, username, avatar_url, ...).
   * @param {string} username - Exact username to look up
   */
  async searchUserByUsername(username) {
    return this.request(
      "GET",
      `/users/search?username=${encodeURIComponent(username)}`,
    );
  },

  /**
   * Batch fetch multiple users - queues requests and fetches in batch
   * @param {Array} userIds - Array of user IDs to fetch
   * @returns {Promise<Object>} - Map of userId -> user data
   */
  async getUsersBatch(userIds) {
    if (!userIds || userIds.length === 0) return {};

    // Check cache first
    const results = {};
    const uncachedIds = [];

    for (const id of userIds) {
      const cached = this._getCached(`GET:/users/${id}`);
      if (cached) {
        results[id] = cached;
      } else {
        uncachedIds.push(id);
      }
    }

    // Fetch uncached users in parallel (limited concurrency)
    if (uncachedIds.length > 0) {
      const batchSize = 5;
      for (let i = 0; i < uncachedIds.length; i += batchSize) {
        const batch = uncachedIds.slice(i, i + batchSize);
        const promises = batch.map((id) =>
          this.getUser(id).then((user) => {
            if (!user.error) results[id] = user;
            return user;
          }),
        );
        await Promise.all(promises);
      }
    }

    return results;
  },

  async updatePresence(status, customStatus = null, customEmoji = null) {
    const data = { status };
    if (customStatus) data.custom_status = customStatus;
    if (customEmoji) data.custom_emoji = customEmoji;
    return this.request("PUT", "/users/@me/presence", data);
  },

  async getPresence(userId) {
    return this.request("GET", `/users/${userId}/presence`);
  },

  // Servers
  async getServers() {
    return this.request("GET", "/servers/");
  },

  async createServer(name, description = null, iconUrl = null) {
    const data = { name };
    if (description) data.description = description;
    if (iconUrl) data.icon_url = iconUrl;
    return this.request("POST", "/servers/", data);
  },

  async getServer(serverId) {
    return this.request("GET", `/servers/${serverId}`);
  },

  async updateServer(serverId, data) {
    return this.request("PATCH", `/servers/${serverId}`, data);
  },

  async deleteServer(serverId) {
    return this.request("DELETE", `/servers/${serverId}`);
  },

  async getServerChannels(serverId) {
    return this.request("GET", `/servers/${serverId}/channels`);
  },

  // Channels
  async getChannel(channelId) {
    return this.request("GET", `/channels/${channelId}`);
  },

  async updateChannel(channelId, data) {
    return this.request("PATCH", `/channels/${channelId}`, data);
  },

  async deleteChannel(channelId) {
    return this.request("DELETE", `/channels/${channelId}`);
  },

  // Channel ratchet (server-managed message encryption)
  async getChannelRatchet(channelId) {
    return this.request("GET", `/channels/${channelId}/ratchet`);
  },

  // Stickers
  async getServerStickers(serverId) {
    return this.request("GET", `/servers/${serverId}/stickers`);
  },

  async createSticker(serverId, name, imageFile, tags = null) {
    if (!this.accessToken) {
      console.error("No access token available for sticker creation");
      return { error: { message: "Not authenticated" } };
    }

    try {
      const formData = new FormData();
      formData.append("name", name);
      formData.append("image", imageFile);
      if (tags) formData.append("tags", tags);

      const response = await fetch(
        `${this.baseUrl}/servers/${serverId}/stickers`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
          },
          body: formData,
        },
      );

      if (response.status === 401) {
        this.logout();
        return { error: { message: "Session expired" } };
      }

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return (
          errorData || { error: { message: `HTTP error ${response.status}` } }
        );
      }

      return await response.json();
    } catch (err) {
      console.error("Create sticker error:", err);
      return { error: { message: err.message || "Network error" } };
    }
  },

  async deleteSticker(stickerId) {
    return this.request("DELETE", `/stickers/${stickerId}`);
  },

  async trackStickerUsage(stickerId, messageId) {
    const formData = new FormData();
    formData.append("message_id", messageId);
    return this.request("POST", `/stickers/${stickerId}/send`, formData);
  },

  // Messages
  async getMessages(channelId, limit = 50, before = null, after = null) {
    let url = `/channels/${channelId}/messages?limit=${limit}`;
    if (before) url += `&before=${before}`;
    if (after) url += `&after=${after}`;
    return this.request("GET", url);
  },

  async sendMessage(
    channelId,
    content,
    replyToId = null,
    attachments = null,
    embeds = null,
    poll = null,
  ) {
    const data = {};
    if (content) data.content = content;
    if (replyToId) data.reply_to_id = replyToId;
    if (attachments) data.attachments = attachments;
    if (embeds) data.embeds = embeds;
    if (poll) data.poll = poll;
    return this.request("POST", `/channels/${channelId}/messages`, data);
  },

  async editMessage(channelId, messageId, content) {
    return this.request(
      "PATCH",
      `/channels/${channelId}/messages/${messageId}`,
      { content },
    );
  },

  async deleteMessage(channelId, messageId) {
    return this.request(
      "DELETE",
      `/channels/${String(channelId)}/messages/${String(messageId)}`,
    );
  },

  async voteOnPoll(pollId, optionIds) {
    return this.request("POST", `/polls/${pollId}/vote`, {
      option_ids: optionIds,
    });
  },

  async getPollResults(pollId) {
    return this.request("GET", `/polls/${pollId}/results`);
  },

  // Reactions
  async addReaction(channelId, messageId, emoji) {
    return this.request(
      "PUT",
      `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
    );
  },

  async removeReaction(channelId, messageId, emoji) {
    return this.request(
      "DELETE",
      `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
    );
  },

  async getReactions(channelId, messageId) {
    return this.request(
      "GET",
      `/channels/${channelId}/messages/${messageId}/reactions`,
    );
  },

  async getReactionUsers(
    channelId,
    messageId,
    emoji,
    limit = 50,
    after = null,
  ) {
    let url = `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}?limit=${limit}`;
    if (after) url += `&after=${after}`;
    return this.request("GET", url);
  },

  // Relationships
  async getRelationships() {
    return this.request("GET", "/relationships/@me");
  },

  async sendFriendRequest(userId, message = null) {
    const data = { user_id: userId };
    if (message) data.message = message;
    return this.request("POST", "/relationships", data);
  },

  async acceptFriendRequest(userId) {
    const result = await this.request("PUT", `/relationships/${userId}/accept`);
    // Immediately invalidate relationships cache on accept
    if (!result.error) {
      this.invalidateCache("/relationships");
    }
    return result;
  },

  async removeRelationship(userId) {
    return this.request("DELETE", `/relationships/${userId}`);
  },

  async blockUser(userId) {
    return this.request("POST", "/relationships/block", { user_id: userId });
  },

  // Bots & Applications
  async getApprovedBots(serverId) {
    return this.request("GET", `/bots/servers/${serverId}/approved`);
  },

  async approveBot(serverId, applicationId, permissions = "0", botName = null) {
    const data = { application_id: applicationId, permissions };
    if (botName) data.bot_name = botName;
    return this.request("POST", `/bots/servers/${serverId}/approve`, data);
  },

  async removeApprovedBot(serverId, applicationId) {
    return this.request("DELETE", `/bots/servers/${serverId}/approved/${applicationId}`);
  },

  async getBotRequests(serverId, statusFilter = null) {
    let url = `/bots/servers/${serverId}/requests`;
    if (statusFilter) url += `?status_filter=${statusFilter}`;
    return this.request("GET", url);
  },

  async requestBot(serverId, applicationId, reason = null) {
    const data = { application_id: applicationId };
    if (reason) data.reason = reason;
    return this.request("POST", `/bots/servers/${serverId}/request`, data);
  },

  async reviewBotRequest(serverId, requestId, approve, reviewReason = null) {
    const data = { approve };
    if (reviewReason) data.review_reason = reviewReason;
    return this.request("PUT", `/bots/servers/${serverId}/requests/${requestId}`, data);
  },

  async getBotProfile(applicationId) {
    return this.request("GET", `/bots/profiles/${applicationId}`);
  },

  async updateBotProfile(applicationId, data) {
    return this.request("PUT", `/bots/profiles/${applicationId}`, data);
  },

  async getBotDirectory(serverId = null, query = null, tag = null, limit = 50, offset = 0) {
    let url = `/bots/directory?limit=${limit}&offset=${offset}`;
    if (serverId) url += `&server_id=${serverId}`;
    if (query) url += `&q=${encodeURIComponent(query)}`;
    if (tag) url += `&tag=${encodeURIComponent(tag)}`;
    return this.request("GET", url);
  },

  async getAuthorizedApps() {
    return this.request("GET", "/bots/authorized-apps");
  },

  async revokeAuthorizedApp(tokenId) {
    return this.request("DELETE", `/bots/authorized-apps/${tokenId}`);
  },

  async disableBot(botId) {
    return this.request("POST", `/bots/${botId}/disable`);
  },

  async enableBot(botId) {
    return this.request("POST", `/bots/${botId}/enable`);
  },

  async getMyApplications() {
    return this.request("GET", "/applications");
  },

  async createApplication(data) {
    return this.request("POST", "/applications", data);
  },

  async updateApplication(applicationId, data) {
    return this.request("PUT", `/applications/${applicationId}`, data);
  },

  async deleteApplication(applicationId) {
    return this.request("DELETE", `/applications/${applicationId}`);
  },

  async getApplication(applicationId) {
    return this.request("GET", `/applications/${applicationId}`);
  },

  async getBotToken(applicationId) {
    return this.request("POST", `/applications/${applicationId}/bot`);
  },

  async regenerateBotToken(applicationId) {
    return this.request("POST", `/applications/${applicationId}/regenerate-secret`);
  },

  async regenerateClientSecret(applicationId) {
    return this.request("POST", `/applications/${applicationId}/regenerate-secret`);
  },

  async respondToInteraction(interactionToken, data) {
    return this.request("POST", `/applications/interactions/${interactionToken}/callback`, data);
  },

  // Webhooks
  async createWebhook(channelId, name, avatarUrl = null) {
    const data = { channel_id: channelId, name };
    if (avatarUrl) data.avatar_url = avatarUrl;
    return this.request("POST", "/webhooks", data);
  },

  async getWebhook(webhookId) {
    return this.request("GET", `/webhooks/${webhookId}`);
  },

  async deleteWebhook(webhookId) {
    return this.request("DELETE", `/webhooks/${webhookId}`);
  },

  async updateWebhook(webhookId, data = {}) {
    return this.request("PATCH", `/webhooks/${webhookId}`, data);
  },

  async regenerateWebhookToken(webhookId) {
    return this.request("POST", `/webhooks/${webhookId}/regenerate-token`);
  },

  async executeWebhook(webhookId, token, content, options = {}) {
    const data = { content };
    if (options.username) data.username = options.username;
    if (options.avatarUrl) data.avatar_url = options.avatarUrl;
    if (options.embeds) data.embeds = options.embeds;
    if (options.threadId) data.thread_id = options.threadId;

    const wait = options.wait ? "?wait=true" : "";

    // Webhook execution doesn't need auth token
    const headers = { "Content-Type": "application/json" };
    try {
      const response = await fetch(
        `${this.baseUrl}/webhooks/${webhookId}/${token}${wait}`,
        {
          method: "POST",
          headers,
          body: JSON.stringify(data),
        },
      );
      if (response.status === 204) return { success: true };
      return await response.json();
    } catch (error) {
      return { error: { code: 0, message: error.message } };
    }
  },

  async getChannelWebhooks(channelId) {
    return this.request("GET", `/channels/${channelId}/webhooks`);
  },

  async getServerWebhooks(serverId) {
    return this.request("GET", `/servers/${serverId}/webhooks`);
  },

  // Health/Status
  async getHealth() {
    return this.request("GET", "/health");
  },

  async getVersion() {
    return this.request("GET", "/version");
  },

  async getStatus() {
    return this.request("GET", "/status");
  },

  async getCapabilities() {
    return this.request("GET", "/capabilities");
  },

  // 2FA Management
  async enable2FA(password) {
    return this.request("POST", "/auth/2fa/enable", { password });
  },

  async confirm2FA(code) {
    return this.request("POST", "/auth/2fa/confirm", { code });
  },

  async disable2FA(password, code) {
    return this.request("POST", "/auth/2fa/disable", { password, code });
  },

  async get2FAStatus() {
    return this.request("GET", "/auth/2fa/status");
  },

  // Password reset
  async requestPasswordReset(email) {
    return this.request("POST", "/auth/password-reset/request", { email });
  },

  async confirmPasswordReset(token, newPassword) {
    return this.request("POST", "/auth/password-reset/confirm", {
      token: token,
      new_password: newPassword,
    });
  },

  // Sessions
  async getSessions() {
    // Don't cache sessions - always fetch fresh data
    return this.request("GET", "/auth/sessions", null, false);
  },

  async revokeSession(sessionId) {
    return this.request("DELETE", `/auth/sessions/${sessionId}`);
  },

  // Server Members
  async getServerMembers(serverId, limit = 100, after = null) {
    let url = `/servers/${serverId}/members?limit=${limit}`;
    if (after) url += `&after=${after}`;
    return this.request("GET", url);
  },

  async getMyPermissions(serverId) {
    return this.request("GET", `/servers/${serverId}/permissions`);
  },

  async updateMember(serverId, userId, data) {
    return this.request(
      "PATCH",
      `/servers/${serverId}/members/${userId}`,
      data,
    );
  },

  async kickMember(serverId, userId, reason = null) {
    return this.request("DELETE", `/servers/${serverId}/members/${userId}`, {
      reason,
    });
  },

  async banMember(serverId, userId, reason = null, deleteMessageDays = 0) {
    return this.request("PUT", `/servers/${serverId}/bans/${userId}`, {
      reason,
      delete_message_days: deleteMessageDays,
    });
  },

  async unbanMember(serverId, userId) {
    return this.request("DELETE", `/servers/${serverId}/bans/${userId}`);
  },

  async getBans(serverId) {
    return this.request("GET", `/servers/${serverId}/bans`);
  },

  // Roles
  async getRoles(serverId) {
    return this.request("GET", `/servers/${serverId}/roles`);
  },

  async createRole(serverId, data) {
    return this.request("POST", `/servers/${serverId}/roles`, data);
  },

  async updateRole(serverId, roleId, data) {
    return this.request("PATCH", `/servers/${serverId}/roles/${roleId}`, data);
  },

  async deleteRole(serverId, roleId) {
    return this.request("DELETE", `/servers/${serverId}/roles/${roleId}`);
  },

  async assignRole(serverId, memberId, roleId) {
    return this.request(
      "PUT",
      `/servers/${serverId}/members/${memberId}/roles/${roleId}`,
    );
  },

  async removeRole(serverId, memberId, roleId) {
    return this.request(
      "DELETE",
      `/servers/${serverId}/members/${memberId}/roles/${roleId}`,
    );
  },

  // Invites
  async createInvite(
    channelId,
    maxAge = 86400,
    maxUses = 0,
    temporary = false,
  ) {
    return this.request("POST", `/channels/${channelId}/invites`, {
      max_age: maxAge,
      max_uses: maxUses,
      temporary,
    });
  },

  async getInvite(inviteCode) {
    return this.request("GET", `/channels/invites/${inviteCode}`);
  },

  async joinServer(inviteCode) {
    return this.request("POST", `/channels/invites/${inviteCode}`);
  },

  async deleteInvite(inviteCode) {
    return this.request("DELETE", `/channels/invites/${inviteCode}`);
  },

  async getServerInvites(serverId) {
    return this.request("GET", `/servers/${serverId}/invites`);
  },

  // Channel Management
  async createChannel(serverId, data) {
    return this.request("POST", `/servers/${serverId}/channels`, data);
  },

  async getPinnedMessages(channelId) {
    return this.request("GET", `/channels/${channelId}/pins`);
  },

  async pinMessage(channelId, messageId) {
    return this.request("PUT", `/channels/${channelId}/pins/${messageId}`);
  },

  async unpinMessage(channelId, messageId) {
    return this.request("DELETE", `/channels/${channelId}/pins/${messageId}`);
  },

  async triggerTyping(channelId) {
    return this.request("POST", `/channels/${channelId}/typing`);
  },

  // Message ACK batch queue for request coalescing
  _ackQueue: {},
  _ackTimeout: null,

  async acknowledgeMessages(channelId, messageId = null) {
    // Implementation with request coalescing
    return new Promise((resolve, reject) => {
      // Add to queue (store latest messageId for this channel)
      this._ackQueue[channelId] = messageId;

      // Clear existing timeout
      if (this._ackTimeout) {
        clearTimeout(this._ackTimeout);
      }

      // Set new timeout for batch processing (2000ms)
      this._ackTimeout = setTimeout(async () => {
        const batch = { ...this._ackQueue };
        this._ackQueue = {};
        this._ackTimeout = null;

        try {
          // Use new bulk endpoint
          const result = await this.request(
            "POST",
            "/channels/ack/bulk",
            batch,
          );
          resolve(result);
        } catch (err) {
          reject(err);
        }
      }, 500);
    });
  },

  async getChannelUnreadCount(channelId) {
    return this.request("GET", `/channels/${channelId}/messages/unread`);
  },

  async getAllUnreadCounts() {
    return this.request("GET", "/users/@me/unread");
  },

  async getLastRead(channelId) {
    return this.request("GET", `/channels/${channelId}/messages/last-read`);
  },

  async markUnread(channelId, messageId = null) {
    return this.request("POST", `/channels/${channelId}/messages/mark-unread`, messageId ? { message_id: messageId } : {});
  },

  async markAllServerRead(serverId) {
    return this.request("POST", `/servers/${serverId}/messages/read-all`);
  },

  /**
   * Artifacts API
   * Maps to the backend Artifacts feature (GET/POST/PATCH/DELETE
   * /api/v1/artifacts, /artifacts/{id}, /artifacts/convert-upload,
   * GET /api/v1/capabilities). Each helper returns the parsed result or an
   * `{error}` object on failure, matching the convention used elsewhere in
   * this client.
   */

  /**
   * List artifacts for a scope with optional filters.
   * @param {object} [filters] - Optional filter/sort params.
   *   Supported keys: conversation_id, channel_id, server_id, author_id,
   *   artifact_type (comma-separated), status, recorded, has_transcript,
   *   search, sort_by (created_at|title|type), sort_order (asc|desc),
   *   limit, offset.
   * @returns {Promise<object>} { items, total, has_more } or { error }.
   */
  async getArtifacts(filters = {}) {
    const params = new URLSearchParams();
    const map = {
      conversation_id: "conversation_id",
      channel_id: "channel_id",
      server_id: "server_id",
      author_id: "author_id",
      artifact_type: "artifact_type",
      status: "status",
      recorded: "recorded",
      has_transcript: "has_transcript",
      search: "search",
      sort_by: "sort_by",
      sort_order: "sort_order",
      limit: "limit",
      offset: "offset",
    };
    Object.keys(map).forEach((key) => {
      const value = filters[key];
      if (value === undefined || value === null || value === "") return;
      if (typeof value === "boolean") {
        params.set(map[key], value ? "true" : "false");
      } else {
        params.set(map[key], String(value));
      }
    });
    const query = params.toString();
    return this.request(
      "GET",
      "/artifacts" + (query ? "?" + query : ""),
      null,
      false,
    );
  },

  /**
   * Fetch a single artifact by id.
   * @param {string|number} id - Artifact id.
   * @returns {Promise<object>} The artifact object or { error }.
   */
  async getArtifact(id) {
    if (id === undefined || id === null || id === "") {
      return { error: { code: 400, message: "Artifact id is required" } };
    }
    return this.request("GET", `/artifacts/${id}`, null, false);
  },

  /**
   * Create a new artifact.
   * @param {object} body - ArtifactCreateRequest payload.
   * @returns {Promise<object>} The created artifact or { error }.
   */
  async createArtifact(body = {}) {
    if (!body || typeof body !== "object") {
      return { error: { code: 400, message: "Request body is required" } };
    }
    return this.request("POST", "/artifacts", body, false);
  },

  /**
   * Update an existing artifact.
   * @param {string|number} id - Artifact id.
   * @param {object} body - ArtifactUpdateRequest payload.
   * @returns {Promise<object>} The updated artifact or { error }.
   */
  async updateArtifact(id, body = {}) {
    if (id === undefined || id === null || id === "") {
      return { error: { code: 400, message: "Artifact id is required" } };
    }
    if (!body || typeof body !== "object") {
      return { error: { code: 400, message: "Request body is required" } };
    }
    return this.request("PATCH", `/artifacts/${id}`, body, false);
  },

  /**
   * Delete an artifact.
   * @param {string|number} id - Artifact id.
   * @returns {Promise<object>} { success: true } or { error }.
   */
  async deleteArtifact(id) {
    if (id === undefined || id === null || id === "") {
      return { error: { code: 400, message: "Artifact id is required" } };
    }
    return this.request("DELETE", `/artifacts/${id}`, null, false);
  },

  /**
   * Convert an existing attachment into an UPLOAD artifact.
   * @param {object} body - ConvertUploadRequest payload.
   * @returns {Promise<object>} The created artifact or { error }.
   */
  async convertUpload(body = {}) {
    if (!body || typeof body !== "object" || !body.attachment_id) {
      return {
        error: { code: 400, message: "attachment_id is required" },
      };
    }
    return this.request("POST", "/artifacts/convert-upload", body, false);
  },

  async requestTranscriptExport(channelId, params) {
    // Large exports (up to 10000 messages) may take longer than the default 30s
    return this.request("POST", `/channels/${channelId}/messages/export`, params, true, 0, 120000);
  },

  async getExportStatus(channelId, exportId) {
    return this.request("GET", `/channels/${channelId}/messages/export/${exportId}`);
  },

  async getMessagingSettings() {
    return this.request("GET", "/users/@me/messaging-settings");
  },

  async updateMessagingSettings(data) {
    return this.request("PATCH", "/users/@me/messaging-settings", data);
  },

  // DMs
  async getDMChannels() {
    return this.request("GET", "/users/@me/channels");
  },

  async createDM(userId) {
    return this.request("POST", "/users/@me/channels", {
      recipient_id: userId,
    });
  },

  // Search
  async searchMessages(channelId, query, limit = 25) {
    return this.request(
      "GET",
      `/channels/${channelId}/messages/search?content=${encodeURIComponent(query)}&limit=${limit}`,
    );
  },

  // Audit Log
  async getAuditLog(serverId, limit = 50) {
    return this.request(
      "GET",
      `/servers/${serverId}/audit-logs?limit=${limit}`,
    );
  },

  // Automod
  async getServerAutomodRules(serverId) {
    return this.request(
      "GET",
      `/servers/${serverId}/automod/rules`,
      null,
      false,
    );
  },

  async createAutomodRule(serverId, data) {
    return this.request("POST", `/servers/${serverId}/automod/rules`, data);
  },

  async updateAutomodRule(serverId, ruleId, data) {
    return this.request(
      "PATCH",
      `/servers/${serverId}/automod/rules/${ruleId}`,
      data,
    );
  },

  async deleteAutomodRule(serverId, ruleId) {
    return this.request(
      "DELETE",
      `/servers/${serverId}/automod/rules/${ruleId}`,
    );
  },

  async getServerAutomodViolations(
    serverId,
    userId = null,
    limit = 50,
    before = null,
  ) {
    let url = `/servers/${serverId}/automod/violations?limit=${limit}`;
    if (userId) url += `&user_id=${userId}`;
    if (before) url += `&before=${before}`;
    return this.request("GET", url, null, false);
  },

  // Emojis
  async getServerEmojis(serverId) {
    return this.request("GET", `/servers/${serverId}/emojis`);
  },

  async getEmojiCounts(serverId) {
    return this.request("GET", `/servers/${serverId}/emojis/counts`);
  },

  async getEmoji(serverId, emojiId) {
    return this.request("GET", `/servers/${serverId}/emojis/${emojiId}`);
  },

  async createEmoji(serverId, name, imageFile) {
    const formData = new FormData();
    formData.append("name", name);
    formData.append("image", imageFile);

    const headers = {};
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    const accessToken = this._getAccessToken();
    if (accessToken) {
      headers["X-API-Access-Token"] = accessToken;
    }

    try {
      const response = await fetch(
        `${this.baseUrl}/servers/${serverId}/emojis`,
        {
          method: "POST",
          headers,
          body: formData,
        },
      );
      return await response.json();
    } catch (error) {
      return { error: { code: 0, message: error.message } };
    }
  },

  async updateEmoji(serverId, emojiId, name) {
    return this.request("PATCH", `/servers/${serverId}/emojis/${emojiId}`, {
      name,
    });
  },

  async deleteEmoji(serverId, emojiId) {
    return this.request("DELETE", `/servers/${serverId}/emojis/${emojiId}`);
  },

  // File uploads
  async uploadFile(endpoint, file) {
    const formData = new FormData();
    formData.append("file", file);

    const headers = {};
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    const accessToken = this._getAccessToken();
    if (accessToken) {
      headers["X-API-Access-Token"] = accessToken;
    }

    try {
      const response = await fetch(this.baseUrl + endpoint, {
        method: "POST",
        headers,
        body: formData,
      });
      return await response.json();
    } catch (error) {
      return { error: { code: 0, message: error.message } };
    }
  },

  async uploadAvatar(file) {
    return this.uploadFile("/users/@me/avatar", file);
  },

  async uploadServerIcon(serverId, file) {
    return this.uploadFile(`/servers/${serverId}/icon`, file);
  },

  async uploadAttachment(channelId, file) {
    return this.uploadFile(`/channels/${channelId}/attachments`, file);
  },

  // User Features (tier, badges, limits)
  async getMyFeatures() {
    return this.request("GET", "/users/@me/features", null, true);
  },

  // User Settings
  async getSettings() {
    return this.request("GET", "/users/@me/settings");
  },

  async getSetting(key) {
    return this.request(
      "GET",
      `/users/@me/settings/${encodeURIComponent(key)}`,
    );
  },

  // Setting batch queue for request coalescing
  _settingQueue: {},
  _settingTimeout: null,

  async setSettingsBulk(settings) {
    if (!settings || Object.keys(settings).length === 0)
      return { success: true };
    return this.request("PUT", "/users/@me/settings/bulk", settings);
  },

  async setSetting(key, value, coalesce = true) {
    if (!coalesce) {
      return this.request(
        "PUT",
        `/users/@me/settings/${encodeURIComponent(key)}`,
        { value },
      );
    }
    // Implementation with request coalescing
    return new Promise((resolve, reject) => {
      // Add to queue
      this._settingQueue[key] = value;

      // Clear existing timeout
      if (this._settingTimeout) {
        clearTimeout(this._settingTimeout);
      }

      // Set new timeout for batch processing (2000ms)
      this._settingTimeout = setTimeout(async () => {
        const batch = { ...this._settingQueue };
        this._settingQueue = {};
        this._settingTimeout = null;

        try {
          // Use new bulk endpoint with RootModel (direct dictionary)
          const result = await this.request(
            "PUT",
            "/users/@me/settings/bulk",
            batch,
          );
          resolve(result);
        } catch (err) {
          reject(err);
        }
      }, 500);
    });
  },

  async deleteSetting(key) {
    return this.request(
      "DELETE",
      `/users/@me/settings/${encodeURIComponent(key)}`,
    );
  },

  // Password requirements (public endpoint)
  async getPasswordRequirements() {
    return this.request("GET", "/auth/password-requirements", null, true);
  },

  // Server features (public discovery)
  async getServerFeatures() {
    return this.request("GET", "/features", null, true);
  },

  // ==================== Security Management (Admin) ====================

  async adminGetBlockedIPs() {
    return this.request("GET", "/admin/security/blocked-ips", null, false);
  },

  async adminBlockIP(ipAddress, reason = null, durationHours = null) {
    return this.request("POST", "/admin/security/block-ip", {
      ip_address: ipAddress,
      reason,
      duration_hours: durationHours,
    });
  },

  async adminUnblockIP(ipAddress) {
    return this.request(
      "DELETE",
      `/admin/security/unblock-ip/${encodeURIComponent(ipAddress)}`,
    );
  },

  async adminForceLogout(userId) {
    return this.request("POST", "/admin/security/force-logout", {
      user_id: parseInt(userId),
    });
  },

  async adminLogoutAllUsers() {
    return this.request("POST", "/admin/security/logout-all");
  },

  // ==================== Media Upload System ====================

  // Report content hash for moderation (supports pHash and user blocking)
  async reportContentHash(hashValue, reason, details = null, options = {}) {
    const data = {
      hash_value: hashValue,
      reason,
      details,
      phash_value: options.phashValue || null,
      uploader_id: options.uploaderId || null,
      message_id: options.messageId || null,
      attachment_url: options.attachmentUrl || null,
      block_uploader: options.blockUploader || false,
    };
    return this.request("POST", "/media/report", data);
  },

  // Report a message for content moderation
  async reportMessage(
    messageId,
    channelId,
    reason,
    category = "other",
    details = null,
    serverId = null,
  ) {
    const data = {
      message_id: String(messageId),
      channel_id: String(channelId),
      reason,
      category,
      details,
      server_id: serverId ? String(serverId) : null,
    };
    return this.request("POST", "/reports/messages", data);
  },

  // Report a user for behavior issues
  async reportUser(
    userId,
    reason,
    category = "other",
    details = null,
    evidenceMessageIds = null,
  ) {
    const data = {
      user_id: String(userId),
      reason,
      category,
      details,
      evidence_message_ids: evidenceMessageIds
        ? evidenceMessageIds.map(String)
        : null,
    };
    return this.request("POST", "/reports/users", data);
  },

  // Compute perceptual hash for an image (client-side approximation)
  async computeImageHash() {
    // This is a simplified client-side hash - server will compute proper pHash
    // We just need to provide the SHA-256 hash which the server already has
    return null;
  },

  // Check if a hash is blocked
  async checkHashStatus(hashValue) {
    return this.request("GET", `/media/hash/${hashValue}/status`);
  },

  // Get compression system status
  async getCompressionStatus() {
    return this.request("GET", "/media/compression/status");
  },

  // Chunked upload - create session
  async createUploadSession(filename, contentType, totalSize) {
    return this.request("POST", "/media/upload/session", {
      filename,
      content_type: contentType,
      total_size: totalSize,
    });
  },

  // Chunked upload - upload a chunk
  async uploadChunk(sessionId, chunkIndex, chunkData, checksum = null) {
    const formData = new FormData();
    formData.append("file", new Blob([chunkData]));

    let url = `${this.baseUrl}/media/upload/chunk/${sessionId}?chunk_index=${chunkIndex}`;
    if (checksum) url += `&chunk_checksum=${checksum}`;

    const headers = {};
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    const accessToken = this._getAccessToken();
    if (accessToken) {
      headers["X-API-Access-Token"] = accessToken;
    }

    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: formData,
      });
      return await response.json();
    } catch (error) {
      return { error: { code: 0, message: error.message } };
    }
  },

  // Chunked upload - complete session
  async completeUploadSession(sessionId) {
    return this.request("POST", `/media/upload/complete/${sessionId}`);
  },

  // Chunked upload - cancel session
  async cancelUploadSession(sessionId) {
    return this.request("DELETE", `/media/upload/session/${sessionId}`);
  },

  // Get user's active upload sessions
  async getUploadSessions() {
    return this.request("GET", "/media/upload/sessions");
  },

  // Smart upload - automatically uses chunked for large files
  async smartUpload(file, onProgress = null) {
    const CHUNK_THRESHOLD = 5 * 1024 * 1024; // 5MB - use chunked for larger files

    if (file.size <= CHUNK_THRESHOLD) {
      // Use regular upload for small files
      return { chunked: false, file };
    }

    // Use chunked upload for large files
    const session = await this.createUploadSession(
      file.name,
      file.type || "application/octet-stream",
      file.size,
    );
    if (session.error) {
      return session;
    }

    const chunkSize = session.chunk_size;
    const totalChunks = session.total_chunks;
    let uploadedChunks = 0;

    for (let i = 0; i < totalChunks; i++) {
      const start = i * chunkSize;
      const end = Math.min(start + chunkSize, file.size);
      const chunk = file.slice(start, end);
      const chunkData = await chunk.arrayBuffer();

      const result = await this.uploadChunk(session.session_id, i, chunkData);
      if (!result.success) {
        return { error: { message: result.error || "Chunk upload failed" } };
      }

      uploadedChunks++;
      if (onProgress) {
        onProgress({
          uploaded: uploadedChunks,
          total: totalChunks,
          percent: result.progress_percent,
        });
      }

      if (result.is_complete) break;
    }

    const completeResult = await this.completeUploadSession(session.session_id);
    return { chunked: true, ...completeResult };
  },

  // SECURITY: Fetch media with Authorization header (not query param)
  // Returns a blob URL that can be used in img/video/audio src
  async fetchMediaSecure(url) {
    if (!url) {
      console.error("[PlexiAPI.fetchMediaSecure] No URL provided");
      return { error: { code: 400, message: "URL is required" } };
    }

    const headers = {};
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    if (this.accessToken) {
      headers["X-API-Access-Token"] = this.accessToken;
    }

    try {
      const response = await fetch(url, { headers });
      if (!response.ok) {
        return {
          error: { code: response.status, message: "Failed to fetch media" },
        };
      }
      const blob = await response.blob();
      return { url: URL.createObjectURL(blob), blob };
    } catch (error) {
      return { error: { code: 0, message: error.message } };
    }
  },

  // Revoke a blob URL when no longer needed (prevents memory leaks)
  revokeMediaUrl(blobUrl) {
    if (blobUrl && blobUrl.startsWith("blob:")) {
      URL.revokeObjectURL(blobUrl);
    }
  },

  // ==================== Bookmarks ====================

  async addBookmark(messageId, conversationId, label = null) {
    const data = { message_id: messageId, conversation_id: conversationId };
    if (label) data.label = label;
    return this.request("POST", "/features/bookmarks", data);
  },

  async removeBookmark(messageId) {
    return this.request("DELETE", `/features/bookmarks/${messageId}`);
  },

  async listBookmarks(conversationId = null, limit = 50) {
    let url = `/features/bookmarks?limit=${limit}`;
    if (conversationId) url += `&conversation_id=${conversationId}`;
    return this.request("GET", url);
  },

  // ==================== Scheduled Messages ====================

  async createScheduledMessage(conversationId, content, scheduledAt) {
    return this.request("POST", "/features/scheduled-messages", {
      conversation_id: conversationId,
      content,
      scheduled_at: scheduledAt,
    });
  },

  async listScheduledMessages(
    conversationId = null,
    status = null,
    limit = 50,
  ) {
    let url = `/features/scheduled-messages?limit=${limit}`;
    if (conversationId) url += `&conversation_id=${conversationId}`;
    if (status) url += `&status=${status}`;
    return this.request("GET", url);
  },

  async cancelScheduledMessage(scheduledId) {
    return this.request("DELETE", `/features/scheduled-messages/${scheduledId}`);
  },

  // ==================== Message Forwarding ====================

  async forwardMessage(messageId, targetConversationId) {
    return this.request("POST", "/forward", {
      message_id: messageId,
      target_conversation_id: targetConversationId,
    });
  },

  // ==================== Voice Messages ====================

  async sendVoiceMessage(
    conversationId,
    durationMs,
    filename,
    contentType,
    size,
    url,
    waveform = null,
  ) {
    const data = {
      conversation_id: conversationId,
      duration_ms: durationMs,
      filename,
      content_type: contentType,
      size,
      url,
    };
    if (waveform) data.waveform = waveform;
    return this.request("POST", "/features/voice-messages", data);
  },

  // Upload voice message via multipart/form-data (for actual audio file uploads)
  async uploadVoiceMessage(
    conversationId,
    durationMs,
    audioBlob,
    waveform = null,
  ) {
    const formData = new FormData();
    formData.append("conversation_id", conversationId);
    formData.append("duration_ms", durationMs);
    formData.append("audio", audioBlob, `voice_${Date.now()}.webm`);
    if (waveform) formData.append("waveform", waveform);

    const headers = {};
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const accessToken = this._getAccessToken();
    if (accessToken) headers["X-API-Access-Token"] = accessToken;

    try {
      const response = await fetch(this.baseUrl + "/features/voice-messages/upload", {
        method: "POST",
        headers,
        body: formData,
        credentials: "include",
      });
      const text = await response.text();
      try {
        return JSON.parse(text);
      } catch {
        return { raw: text };
      }
    } catch (err) {
      return { error: { code: 0, message: err.message || "Network error" } };
    }
  },

  // ==================== User Profiles ====================

  async getUserProfile(userId) {
    return this.request("GET", `/users/${userId}/profile`);
  },

  async updateMyProfile(data) {
    return this.request("PATCH", "/users/@me/profile", data);
  },

  // ==================== Push Tokens ====================

  async registerPushToken(token, platform, deviceId = null, appVersion = null) {
    const data = { token, platform };
    if (deviceId) data.device_id = deviceId;
    if (appVersion) data.app_version = appVersion;
    return this.request("POST", "/features/push/tokens", data);
  },

  async unregisterPushToken(tokenId) {
    return this.request("DELETE", `/features/push/tokens/${tokenId}`);
  },

  async listPushTokens() {
    return this.request("GET", "/features/push/tokens");
  },

  // ==================== Last Chat ====================

  async saveLastChat(
    conversationId,
    lastMessageId = null,
    scrollPosition = null,
  ) {
    const data = { conversation_id: conversationId };
    if (lastMessageId) data.last_message_id = lastMessageId;
    if (scrollPosition != null) data.scroll_position = scrollPosition;
    return this.request("PUT", "/features/users/@me/last-chat", data);
  },

  async getLastChat() {
    return this.request("GET", "/features/users/@me/last-chat");
  },

  async getRecentChats(limit = 10) {
    return this.request("GET", `/features/users/@me/recent-chats?limit=${limit}`);
  },

  // ==================== Thread Slowmode ====================

  async setThreadSlowmode(threadId, intervalMs) {
    return this.request("PUT", `/threads/${threadId}/slowmode`, {
      interval_ms: intervalMs,
    });
  },

  async getThreadSlowmode(threadId) {
    return this.request("GET", `/threads/${threadId}/slowmode`);
  },

  // ==================== User Audit Logs ====================

  async getUserAuditLogs(serverId = null, action = null, limit = 25) {
    let url = `/features/users/@me/audit-logs?limit=${limit}`;
    if (serverId) url += `&server_id=${serverId}`;
    if (action) url += `&action=${encodeURIComponent(action)}`;
    return this.request("GET", url);
  },

  // ==================== Enhanced Reports ====================

  async submitEnhancedReport(data) {
    return this.request("POST", "/reports/enhanced", data);
  },

  async updateReportStatus(reportId, data) {
    return this.request("PATCH", `/reports/${reportId}/status`, data);
  },

  async getReportDetails(reportId) {
    return this.request("GET", `/reports/${reportId}`);
  },

  // ==================== Onboarding Presets ====================

  async listOnboardingPresets() {
    return this.request("GET", "/onboarding/presets");
  },

  async applyOnboardingPreset(serverId, preset) {
    return this.request("POST", "/onboarding/apply-preset", {
      server_id: serverId,
      preset,
    });
  },
};

(function () {
  const configEl = document.getElementById("plexichat-config");
  if (!configEl) return;
  const apiUrl = configEl.dataset.apiUrl || "";
  const wsUrl = configEl.dataset.wsUrl || "";
  const defaultServer = configEl.dataset.defaultServer || "";
  const version = configEl.dataset.version || "";
  const token = configEl.dataset.token || "";
  const initialRouteRaw = configEl.dataset.initialRoute || "";
  if (apiUrl && !window.PLEXICHAT_API_URL) window.PLEXICHAT_API_URL = apiUrl;
  if (wsUrl && !window.PLEXICHAT_WS_URL) window.PLEXICHAT_WS_URL = wsUrl;
  if (defaultServer && !window.PLEXICHAT_DEFAULT_SERVER)
    window.PLEXICHAT_DEFAULT_SERVER = defaultServer;
  if (version && !window.PLEXICHAT_VERSION) window.PLEXICHAT_VERSION = version;
  if (initialRouteRaw && !window.PLEXICHAT_INITIAL_ROUTE) {
    try {
      window.PLEXICHAT_INITIAL_ROUTE = JSON.parse(initialRouteRaw);
    } catch {}
  }
  // Initialize API if we have an apiUrl.
  // In the static architecture, token is no longer injected by the server;
  // cookie-auth sessions pass null and app.js handles further init.
  // init() now returns a Promise that resolves once the API client has
  // finished its async setup (e.g. WS ticket exchange) so callers can
  // safely `await window.PLEXICHAT_API_READY`.
  if ((apiUrl || window.PLEXICHAT_API_URL) && !window.PLEXICHAT_API_READY) {
    window.PLEXICHAT_API_READY = PlexiAPI.init(
      window.PLEXICHAT_API_URL || apiUrl,
      token || null,
    );
  }
})();

// Expose to window for cross-chunk access (Vite ESM isolation)
window.PlexiAPI = PlexiAPI;
