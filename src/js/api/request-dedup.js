/**
 * @fileoverview Bounded, short-TTL coalescing of identical in-flight GETs.
 *
 * Parallel component mounts often fire the same GET before either response
 * lands. api/core.js used to dedup those under `${method}:${endpoint}` in an
 * unbounded Map: the key ignored the API origin and the signed-in credential,
 * and an entry lived until the promise settled (forever, if the fetch hung).
 * A user/credential swap could therefore hand one user's in-flight response to
 * another user requesting the same path.
 *
 * This module keeps that dedup state in a bounded, expiring map whose keys are
 * built from the FULL credentialed request URL (origin + endpoint) plus a
 * fingerprint of the active credential. The raw token is never used as a key
 * and never leaves this process, so switching users cannot collide or leak.
 *
 * @module api/request-dedup
 */

/** Hard cap on simultaneously tracked in-flight requests. */
export const MAX_INFLIGHT_REQUESTS = 128;

/**
 * An in-flight entry older than this is ignored and dropped. A hung request
 * must not become a permanent black hole that every later caller waits on;
 * the normal 30s request timeout is still the transport-level backstop.
 */
export const INFLIGHT_TTL_MS = 2000;

/**
 * Two independent 32-bit FNV-1a style hashes. A credential is reduced to a
 * short, non-reversible fingerprint that is safe to keep in an in-memory key
 * (and safe from being persisted or logged as a raw bearer token).
 * @param {*} value
 * @returns {string}
 */
export function credentialFingerprint(value) {
    const text = String(value ?? "");
    let a = 0x811c9dc5;
    let b = 0x01000193;
    for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        a = Math.imul(a ^ code, 0x01000193) >>> 0;
        b = Math.imul(b ^ code, 0x85ebca6b) >>> 0;
    }
    return `${a.toString(16)}-${b.toString(16)}`;
}

/**
 * Build the dedup key for a request. The caller supplies the resolved absolute
 * URL (base + endpoint) and the credential scope; including both is what keeps
 * two users (or two servers) sharing an endpoint path isolated from each other.
 * @param {string} method
 * @param {string} fullUrl
 * @param {string} credentialScope
 * @returns {string}
 */
export function createDedupKey(method, fullUrl, credentialScope) {
    return `${method}:${fullUrl}|user:${credentialScope}`;
}

/**
 * Single-winner in-flight coalescing for operations whose result must be
 * shared by every concurrent caller — token refresh being the prime example.
 *
 * Unlike BoundedRequestDedup (GET response caching) this has no TTL: callers
 * awaiting a hung refresh all want the SAME rotated credential, so handing any
 * of them a second refresh would be worse than waiting. The underlying fetch
 * timeout is the transport backstop.
 *
 * Keys are caller-supplied and MUST incorporate a non-reversible fingerprint
 * of the credential (see credentialFingerprint) so that two users, or a user
 * whose credential rotated mid-flight, can never share one result.
 */
export class SingleWinnerDedup {
    constructor() {
        /** @type {Map<string, Promise<*>>} */
        this._map = new Map();
    }

    get size() {
        return this._map.size;
    }

    /** @returns {Promise<*>|null} The shared promise, or null if none is in flight. */
    get(key) {
        return this._map.get(key) ?? null;
    }

    has(key) {
        return this._map.has(key);
    }

    /**
     * Return the winner's promise, or become the winner and run `work()`.
     * Concurrent losers receive the exact same promise/result. The entry is
     * removed on settlement ONLY if it is still the one this winner installed:
     * if the map was cleared or replaced mid-flight, a late `finally` must not
     * evict a newer winner's entry.
     *
     * `work` is deferred to a microtask (Promise.resolve().then(work)) so the
     * entry is always registered before cleanup can run — even when `work`
     * throws synchronously.
     * @param {string} key
     * @param {() => Promise<*>} work
     * @returns {Promise<*>}
     */
    run(key, work) {
        const existing = this._map.get(key);
        if (existing) return existing;
        const promise = Promise.resolve().then(work).finally(() => {
            if (this._map.get(key) === promise) this._map.delete(key);
        });
        this._map.set(key, promise);
        return promise;
    }

    /** Drop all entries (logout / credential switch). */
    clear() {
        this._map.clear();
    }

    keys() {
        return this._map.keys();
    }
}

/**
 * A Map-like store of in-flight request promises with an entry cap and a
 * short staleness TTL. Reads promote to most-recently-used so truncation
 * evicts the oldest unused entry first.
 */
export class BoundedRequestDedup {
    /**
     * @param {{maxEntries?: number, ttlMs?: number}} [limits]
     */
    constructor({ maxEntries = MAX_INFLIGHT_REQUESTS, ttlMs = INFLIGHT_TTL_MS } = {}) {
        this._map = new Map();
        this._maxEntries = Number.isFinite(maxEntries) && maxEntries > 0
            ? Math.floor(maxEntries)
            : MAX_INFLIGHT_REQUESTS;
        this._ttlMs = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : INFLIGHT_TTL_MS;
    }

    get size() {
        return this._map.size;
    }

    keys() {
        return this._map.keys();
    }

    /**
     * Return the shared promise for a fresh in-flight entry, or null.
     * @param {string} key
     * @param {number} [now]
     * @returns {Promise<*>|null}
     */
    get(key, now = Date.now()) {
        const entry = this._map.get(key);
        if (!entry) return null;
        if (!Number.isFinite(entry.createdAt) || now - entry.createdAt > this._ttlMs) {
            this._map.delete(key);
            return null;
        }
        // MRU promotion.
        this._map.delete(key);
        this._map.set(key, entry);
        return entry.promise;
    }

    /**
     * Track an in-flight promise.
     * @param {string} key
     * @param {Promise<*>} promise
     * @param {number} [now]
     */
    set(key, promise, now = Date.now()) {
        if (typeof key !== "string" || !key || typeof promise?.then !== "function") return;
        this._map.delete(key);
        this._map.set(key, { promise, createdAt: now });
        this._trim(now);
    }

    /**
     * Remove one entry (called by request()'s finally block).
     * @param {string} key
     */
    delete(key) {
        return this._map.delete(key);
    }

    /** Drop everything (logout, mutation, credential switch). */
    clear() {
        this._map.clear();
    }

    /** Remove expired entries. */
    prune(now = Date.now()) {
        for (const [key, entry] of this._map.entries()) {
            if (!Number.isFinite(entry.createdAt) || now - entry.createdAt > this._ttlMs) {
                this._map.delete(key);
            }
        }
    }

    _trim(now) {
        this.prune(now);
        while (this._map.size > this._maxEntries) {
            const oldest = this._map.keys().next().value;
            if (oldest === undefined) break;
            this._map.delete(oldest);
        }
    }
}
