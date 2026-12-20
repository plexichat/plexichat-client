/**
 * Plexichat Client Telemetry - Collects anonymized response time data
 * 
 * Only collects data when user has opted in via settings.
 * Batches submissions to avoid excessive API calls.
 */
/**
 * Telemetry entries are flushed to /telemetry/response-times, so a credential-
 * bearing path must never enter the buffer. Mirror the API layer's
 * safeLogEndpoint() rule: strip query/fragment and mask the token segment of
 * /webhooks/{id}/{token}, /features/push/tokens/{token} and the invite
 * capability code at /channels/invites/{code} (CWE-532).
 * @param {string} endpoint
 * @returns {string}
 */
function safeTelemetryEndpoint(endpoint) {
    const raw = String(endpoint ?? '');
    const cut = raw.search(/[?#]/);
    const path = cut === -1 ? raw : raw.slice(0, cut);
    return path
        .replace(/^(\/webhooks\/[^/]+\/)[^/]+/, '$1[REDACTED]')
        .replace(/^(\/features\/push\/tokens\/)[^/]+/, '$1[REDACTED]')
        .replace(/^(\/channels\/invites\/).*/, '$1[REDACTED]');
}

var PlexiTelemetry = window.PlexiTelemetry || {
    enabled: false,
    buffer: [],
    maxBufferSize: 100,
    flushIntervalMs: 600000, // 10 minutes (was 30 seconds)
    flushTimer: null,

    /**
     * Initialize telemetry collection
     */
    init() {
        // Opt-in: telemetry stays off until the user explicitly enables it in
        // settings. An unset preference must never imply consent, so no default
        // is written to storage here.
        let storedSetting = null;
        try {
            storedSetting = localStorage.getItem('plexichat-telemetry-enabled');
        } catch {
            // Storage can be blocked (private mode, embedded webview). Consent
            // cannot be read, so stay opted out rather than throwing out of
            // init() and leaving wrapApiRequest uninstalled.
        }
        this.enabled = storedSetting === 'true';

        if (this.enabled) {
            this.startFlushTimer();
        }

        // Listen for setting changes
        window.addEventListener('storage', (e) => {
            if (e.key === 'plexichat-telemetry-enabled') {
                this.setEnabled(e.newValue === 'true');
            }
        });
    },

    /**
     * Enable or disable telemetry collection
     */
    setEnabled(enabled) {
        this.enabled = enabled;
        try {
            localStorage.setItem('plexichat-telemetry-enabled', enabled ? 'true' : 'false');
        } catch {
            // Blocked storage: the in-memory flag still governs this session.
        }

        if (enabled) {
            this.startFlushTimer();
        } else {
            this.stopFlushTimer();
            this.buffer = []; // Clear any pending data
        }
    },

    /**
     * Check if telemetry is enabled
     */
    isEnabled() {
        return this.enabled;
    },

    /**
     * Record a response time measurement
     */
    record(endpoint, method, responseTimeMs, statusCode) {
        if (!this.enabled) return;

        this.buffer.push({
            endpoint: safeTelemetryEndpoint(endpoint),
            method: method.toUpperCase(),
            response_time_ms: responseTimeMs,
            status_code: statusCode,
            timestamp: Date.now()
        });

        // Flush if buffer is full
        if (this.buffer.length >= this.maxBufferSize) {
            this.flush();
        }
    },

    /**
     * Start the periodic flush timer
     */
    startFlushTimer() {
        if (this.flushTimer) return;

        this.flushTimer = setInterval(() => {
            this.flush();
        }, this.flushIntervalMs);
    },

    /**
     * Stop the periodic flush timer
     */
    stopFlushTimer() {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
            this.flushTimer = null;
        }
    },

    /**
     * Flush buffered telemetry data to the server
     */
    async flush() {
        if (!this.enabled || this.buffer.length === 0) return;

        // Take at most maxBufferSize entries per request (server rejects >100)
        const entries = this.buffer.splice(0, this.maxBufferSize);

        try {
            const headers = {
                'Content-Type': 'application/json'
            };
            if (PlexiAPI.token) {
                headers['Authorization'] = `Bearer ${PlexiAPI.token}`;
            }
            if (PlexiAPI.accessToken) {
                headers['X-API-Access-Token'] = PlexiAPI.accessToken;
            }

            const response = await fetch(PlexiAPI.baseUrl + '/telemetry/response-times', {
                method: 'POST',
                headers,
                body: JSON.stringify({ entries })
            });

            if (!response.ok) {
                // Put entries back in buffer on failure (up to max size)
                const remaining = this.maxBufferSize - this.buffer.length;
                if (remaining > 0) {
                    this.buffer.unshift(...entries.slice(0, remaining));
                }
            } else if (this.buffer.length >= this.maxBufferSize) {
                // Drain any remaining overflow that accumulated past the cap
                this.flush();
            }
        } catch (error) {
            // A rejected fetch (offline, DNS failure, aborted request) used to
            // drop the spliced entries on the floor; put them back like the
            // non-2xx path so a later flush can still deliver them.
            const remaining = this.maxBufferSize - this.buffer.length;
            if (remaining > 0) {
                this.buffer.unshift(...entries.slice(0, remaining));
            }
            // Silently fail - telemetry should not impact user experience
            console.debug('Telemetry flush failed:', error.message);
        }
    },

    /**
     * Wrap PlexiAPI.request to automatically record response times
     */
    wrapApiRequest() {
        const originalRequest = PlexiAPI.request.bind(PlexiAPI);

        PlexiAPI.request = async (method, endpoint, data, useCache, retryCount) => {
            const startTime = performance.now();

            try {
                const result = await originalRequest(method, endpoint, data, useCache, retryCount);

                const endTime = performance.now();
                const responseTimeMs = endTime - startTime;
                const statusCode = result.error ? (result.error.code || 500) : 200;

                this.record(endpoint, method, responseTimeMs, statusCode);

                return result;
            } catch (error) {
                const endTime = performance.now();
                const responseTimeMs = endTime - startTime;

                this.record(endpoint, method, responseTimeMs, 0);

                throw error;
            }
        };
    }
};

// Auto-initialize when script loads
if (typeof PlexiAPI !== 'undefined') {
    PlexiTelemetry.init();
    PlexiTelemetry.wrapApiRequest();
}

// Expose to window for cross-chunk access (Vite ESM isolation)
window.PlexiTelemetry = PlexiTelemetry;
