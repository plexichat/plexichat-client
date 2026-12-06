/**
 * Bounded, credential-scoped coalescing + short-TTL memo for small config GETs.
 *
 * Several config loaders deliberately pass `useCache = false` to PlexiAPI so a
 * mutation can force fresh data. That is correct for user-owned resources, but
 * it also means a rapid UI replay (opening/closing a pane, re-entering a
 * settings section) reissues the *identical* authenticated config GET over and
 * over. `request()` still coalesces truly concurrent GETs, but sequential
 * replay lands after the previous promise settled and hits the network again.
 *
 * This module adds a thin layer above those loaders:
 *  - concurrent callers for the same scope share ONE in-flight load;
 *  - a validated result is reused for a short TTL (well below any config
 *    rotation window), so sequential replay stops generating traffic;
 *  - both maps are hard-capped and keyed by a scope the CALLER builds from the
 *    API origin plus a one-way fingerprint of the active credential, so two
 *    users (or two servers) can never share an entry and no raw token is kept.
 *
 * SAFETY (fail-closed gates unchanged): only an error-free object response is
 * eligible for the memo. Errors and rejections are returned to the caller but
 * never cached, so a failed/partial config response cannot poison the gated UI
 * on a later hit.
 *
 * @module api/config-dedup
 */

/** How long a validated config response is reused. */
export const CONFIG_CACHE_TTL_MS = 30_000;

/** Hard cap on distinct (server, credential) config scopes retained. */
export const CONFIG_CACHE_CAP = 8;

/** Hard cap on distinct normalized base URLs retained by the key builder. */
export const CONFIG_KEY_BASE_CAP = 64;

/** Hoisted trailing-slash normalizer: one RegExp shared by every scope build. */
const TRAILING_SLASH_RE = /\/+$/;

/** raw base URL -> normalized base URL (pure derivation, bounded MRU). */
const _baseUrlKeys = new Map();

/** scope -> Promise of a currently in-flight load (single winner). */
const _inflight = new Map();
/** scope -> { value, expiresAt }; MRU order (oldest first). */
const _cache = new Map();

/** Diagnostics seam for tests: how many real loads actually ran. */
export const configStats = { fetches: 0, hits: 0, keyBuilds: 0 };

/** Drop every memoized config and in-flight marker (logout / test seam). */
export function clearConfigCache() {
    _cache.clear();
    _inflight.clear();
    _baseUrlKeys.clear();
}

/** Reset only the diagnostic counters. */
export function resetConfigStats() {
    configStats.fetches = 0;
    configStats.hits = 0;
    configStats.keyBuilds = 0;
}

/**
 * Normalize the API origin once per distinct base URL. configCacheKey() is
 * called for every Stash item/server scope in config/list paths, so the
 * trailing-slash RegExp and the stripped string used to be rebuilt per item.
 * The derivation is pure; only primitive string inputs are cached so exotic
 * toString side effects keep their original semantics.
 * @param {*} baseUrl
 * @returns {string}
 */
function normalizedConfigBaseUrl(baseUrl) {
    const raw = baseUrl == null ? '' : String(baseUrl);
    if (typeof baseUrl === 'string') {
        const cached = _baseUrlKeys.get(raw);
        if (cached !== undefined) return cached;
    }
    const normalized = raw.replace(TRAILING_SLASH_RE, '');
    configStats.keyBuilds += 1;
    if (typeof baseUrl === 'string') {
        if (_baseUrlKeys.size >= CONFIG_KEY_BASE_CAP) {
            const oldest = _baseUrlKeys.keys().next().value;
            if (oldest !== undefined) _baseUrlKeys.delete(oldest);
        }
        _baseUrlKeys.set(raw, normalized);
    }
    return normalized;
}

/**
 * Build a non-reversible cache scope from the API base URL and an already
 * fingerprinted credential. The base normalization is hoisted/bounded.
 * The raw token never enters either map.
 * @param {string} baseUrl
 * @param {string} credentialScope - one-way fingerprint of the active identity
 * @returns {string}
 */
export function configCacheKey(baseUrl, credentialScope) {
    return `${normalizedConfigBaseUrl(baseUrl)}|u:${String(credentialScope ?? '')}`;
}

/** Only a successful, error-free object response may be memoized. */
function _isCacheable(value) {
    return Boolean(value) && typeof value === 'object' && !value.error;
}

function _remember(scope, value, expiresAt) {
    if (!_isCacheable(value)) return value;
    if (_cache.size >= CONFIG_CACHE_CAP) {
        const oldest = _cache.keys().next().value;
        if (oldest !== undefined) _cache.delete(oldest);
    }
    _cache.set(scope, { value, expiresAt });
    return value;
}

/**
 * Return the config for `scope`, issuing at most one concurrent load and
 * reusing a validated result for CONFIG_CACHE_TTL_MS.
 *
 * `load()` performs the real (credentialed) request and resolves to the raw
 * API result; it is injectable so tests can count real loads without a network.
 * Rejections propagate to the caller and are never cached.
 *
 * @param {object} opts
 * @param {string} opts.scope - credential-scoped cache key
 * @param {() => Promise<*>} opts.load
 * @param {() => number} [opts.now]
 * @returns {Promise<*>}
 */
export function fetchScopedConfig({ scope, load, now = Date.now }) {
    if (typeof scope !== 'string' || !scope || typeof load !== 'function') {
        return Promise.resolve(null);
    }
    const t = now();

    const cached = _cache.get(scope);
    if (cached && cached.expiresAt > t) {
        _cache.delete(scope);
        _cache.set(scope, cached); // MRU promotion, immutable value
        configStats.hits += 1;
        return Promise.resolve(cached.value);
    }
    if (cached) _cache.delete(scope); // expired

    const pending = _inflight.get(scope);
    if (pending) return pending;

    const promise = Promise.resolve()
        .then(() => {
            configStats.fetches += 1;
            return load();
        })
        .then((value) => {
            if (_inflight.get(scope) === promise) _inflight.delete(scope);
            return _remember(scope, value, now() + CONFIG_CACHE_TTL_MS);
        }, (err) => {
            if (_inflight.get(scope) === promise) _inflight.delete(scope);
            throw err;
        });
    _inflight.set(scope, promise);
    return promise;
}
