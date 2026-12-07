/**
 * Bounded, credential-scoped dedup + short-TTL memo for the voice ICE/TURN
 * config fetch (`GET /voice/ice-servers`).
 *
 * The join path (voice/connection.js) and the periodic TURN refresh
 * (voice/ui.js) both request this endpoint with the signed-in bearer token.
 * A rapid channel switch or reconnect replay issued the same authenticated GET
 * repeatedly even though TURN credentials are minted server-side and rotate only
 * every 30 minutes — the duplicate round trips are pure waste. Other GETs already
 * coalesce through api/request-dedup.js, but this hand-rolled fetch bypassed it.
 *
 * SAFETY (no stale / no cross-user data, guards intact):
 *  - The cache key is the full resolved URL plus a one-way fingerprint of the
 *    EXACT bearer credential (credentialFingerprint). The raw token is never
 *    stored as a key and never logged; two users, two servers, or a rotated
 *    credential can never share an entry.
 *  - Only the already-sanitized output of normalizeIceServers() is memoized.
 *    The STUN/TURN scheme allowlist, URL/candidate length and shape guards still
 *    run on every real network response; a cache hit returns only a value that
 *    passed them on a previous miss.
 *  - The TTL (60s) is far below the 30-minute TURN rotation, so a cached config
 *    cannot outlive the credentials it holds. The result cache is a fixed-size
 *    LRU; the in-flight map is single-winner and drops its entry on settlement,
 *    so a hung request cannot black-hole later callers past its transport
 *    timeout.
 */
import { credentialFingerprint } from '../api/request-dedup.js';
import { normalizeIceServers } from './ids.js';

/** How long a validated ICE config is reused before the server is asked again. */
export const ICE_CONFIG_TTL_MS = 60_000;
/** Hard cap on distinct (server, credential) configs retained. */
export const ICE_CONFIG_CACHE_CAP = 4;

/** key -> Promise<Array|null> of a currently in-flight fetch (single winner). */
const _inflight = new Map();
/** key -> { value, expiresAt }; MRU order (oldest first). */
const _cache = new Map();

/** Diagnostics seam for tests: how many real fetches actually ran. */
export const iceConfigStats = { fetches: 0, hits: 0 };

/** Drop every memoized config and in-flight marker (logout / test seam). */
export function clearIceConfigCache() {
    _cache.clear();
    _inflight.clear();
}

/** Reset only the diagnostic counters. */
export function resetIceConfigStats() {
    iceConfigStats.fetches = 0;
    iceConfigStats.hits = 0;
}

/**
 * Collision-resistant, non-reversible key. The credential is reduced to the
 * same double-FNV fingerprint the rest of the API dedup layer uses; the raw
 * token never enters the map.
 */
export function iceConfigKey(baseUrl, token) {
    return `${String(baseUrl ?? '').replace(/\/+$/, '')}|u:${credentialFingerprint(token)}`;
}

function remember(key, value, now) {
    if (!value) return value;
    if (_cache.size >= ICE_CONFIG_CACHE_CAP) {
        const oldest = _cache.keys().next().value;
        if (oldest !== undefined) _cache.delete(oldest);
    }
    _cache.set(key, { value, expiresAt: now() + ICE_CONFIG_TTL_MS });
    return value;
}

/**
 * Return the sanitized ICE config for this (server, credential) pair, issuing at
 * most one network request for concurrent callers and reusing a validated
 * result for ICE_CONFIG_TTL_MS. `doFetch(url, headers)` performs the actual
 * request and resolves to the raw response-like object ({ ok, json() }); it is
 * injectable so tests can count real fetches without a network.
 *
 * Rejections propagate to the caller (which keeps its existing fallback path)
 * and are never cached.
 *
 * @param {object} opts
 * @param {string} opts.baseUrl
 * @param {string} opts.token
 * @param {(url: string, headers: object) => Promise<{ok: boolean, json: Function}>} opts.doFetch
 * @param {AbortSignal} [opts.signal]
 * @param {() => number} [opts.now]
 * @returns {Promise<Array|null>} sanitized iceServers array, or null
 */
export function fetchIceConfig({ baseUrl, token, doFetch, signal, now = Date.now }) {
    const key = iceConfigKey(baseUrl, token);
    const t = now();

    const cached = _cache.get(key);
    if (cached && cached.expiresAt > t) {
        // MRU promotion without mutating the immutable cached value.
        _cache.delete(key);
        _cache.set(key, cached);
        iceConfigStats.hits += 1;
        return Promise.resolve(cached.value);
    }
    if (cached) _cache.delete(key); // expired

    const pending = _inflight.get(key);
    if (pending) return pending;

    const url = `${String(baseUrl ?? '').replace(/\/+$/, '')}/voice/ice-servers`;
    const headers = { Authorization: `Bearer ${token ?? ''}` };
    const promise = Promise.resolve()
        .then(() => {
            iceConfigStats.fetches += 1;
            return doFetch(url, signal ? { ...headers, signal } : headers);
        })
        .then(async (response) => {
            if (!response || response.ok !== true) return null;
            const data = await response.json();
            // Re-run the full URL/protocol guard on every real response; only
            // its validated output may be cached.
            return normalizeIceServers(data && data.ice_servers);
        })
        .then((value) => {
            if (_inflight.get(key) === promise) _inflight.delete(key);
            return remember(key, value, now);
        }, (err) => {
            if (_inflight.get(key) === promise) _inflight.delete(key);
            throw err;
        });
    _inflight.set(key, promise);
    return promise;
}
