/**
 * @fileoverview Bounded, short-TTL dedup for keystroke-driven search requests.
 *
 * The launcher's `searchSuite()` (and, for symmetry, the global search helpers)
 * deliberately pass `useCache: false` to api/core.js so a fresh query is never
 * answered from the long-lived response cache. That is correct for freshness,
 * but it also means a single search surface re-issues the *identical* request
 * whenever the user backspaces and retypes the same text:
 *
 *   type "abc" -> settle -> backspace to "ab" -> settle -> retype "c" -> "abc"
 *
 * produces two network GETs for `/suite/search?q=abc...`. The debounce gate in
 * suite/shared/search.js only collapses keystrokes that arrive before the
 * timer fires; it cannot know that a later, settled keystroke reproduces an
 * earlier query.
 *
 * This module adds a small, self-contained layer directly above the search API
 * calls. It coalesces identical in-flight calls and reuses a settled result for
 * a short window. It is:
 *
 *   - bounded   - at most MAX_SEARCH_DEDUP_ENTRIES keys, LRU eviction;
 *   - short-TTL - SEARCH_DEDUP_TTL_MS, long enough to cover a backspace/retype
 *                 cycle but far shorter than the 60s response cache;
 *   - isolated  - the key carries a credential *fingerprint* (never the raw
 *                 bearer) plus the API origin, so one account cannot be served
 *                 another account's cached search body;
 *   - invalidatable - `clear()` / `invalidateSearchCache()` drop every entry,
 *                 session cleanup (logout/account switch) does the same, and
 *                 rejected requests are never cached at all.
 *
 * Cached bodies are shallow-cloned on the way out so two callers cannot mutate
 * each other's top-level result container.
 *
 * @module api/search-dedup
 */

import { state, registerSessionCleanup } from './state.js';
import { shallowClone } from './immutable.js';

/** Reuse a settled search body for at most this long (milliseconds). */
export const SEARCH_DEDUP_TTL_MS = 2000;

/** Hard cap on distinct search keys tracked by an instance. */
export const MAX_SEARCH_DEDUP_ENTRIES = 64;

/**
 * An in-flight entry older than this is dropped and the producer is called
 * again, so a hung fetch cannot become a permanent coalescing black hole.
 * Transport-level timeouts remain the real backstop.
 */
const INFLIGHT_GUARD_MS = 10000;

/**
 * One-way, non-reversible fingerprint. The raw credential is never stored in a
 * key, never persisted and never logged — only these two 32-bit words are.
 * @param {*} value
 * @returns {string}
 */
function credentialFingerprint(value) {
    const text = String(value ?? '');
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
 * Identity of the caller whose request is being cached. Mirrors core.js's
 * credential scope but stays in this leaf module so no API cycle is introduced.
 * @returns {string}
 */
export function searchCredentialScope() {
    const token = state.token || state.accessToken || '';
    return `${state.baseUrl || ''}|u:${credentialFingerprint(token)}`;
}

/**
 * A bounded MRU map of in-flight / recently-settled search requests.
 */
export class SearchRequestDedup {
    /**
     * @param {{ttlMs?: number, maxEntries?: number, now?: () => number,
     *          scope?: () => string}} [limits]
     */
    constructor({
        ttlMs = SEARCH_DEDUP_TTL_MS,
        maxEntries = MAX_SEARCH_DEDUP_ENTRIES,
        now = Date.now,
        scope = searchCredentialScope,
    } = {}) {
        this._map = new Map();
        this._ttlMs = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : SEARCH_DEDUP_TTL_MS;
        this._maxEntries = Number.isFinite(maxEntries) && maxEntries > 0
            ? Math.floor(maxEntries)
            : MAX_SEARCH_DEDUP_ENTRIES;
        this._now = typeof now === 'function' ? now : Date.now;
        this._scope = typeof scope === 'function' ? scope : searchCredentialScope;
        this._stats = { calls: 0, network: 0, coalesced: 0, cached: 0 };
    }

    get size() { return this._map.size; }

    /** Snapshot of the request counters (useful for before/after measurement). */
    stats() { return { ...this._stats }; }

    resetStats() {
        this._stats.calls = 0;
        this._stats.network = 0;
        this._stats.coalesced = 0;
        this._stats.cached = 0;
    }

    /** Keys are safe to inspect: the credential is only a fingerprint. */
    keys() { return [...this._map.keys()]; }

    _key(endpoint) {
        return `${String(endpoint)}|scope:${this._scope()}`;
    }

    _promote(key, entry) {
        this._map.delete(key);
        this._map.set(key, entry);
    }

    _isLive(entry, now) {
        if (!entry) return false;
        if (entry.settled) return now - entry.settledAt <= this._ttlMs;
        return now - entry.createdAt <= INFLIGHT_GUARD_MS;
    }

    _prune(now) {
        for (const [key, entry] of this._map) {
            if (!this._isLive(entry, now)) this._map.delete(key);
        }
    }

    _trim(now) {
        this._prune(now);
        while (this._map.size > this._maxEntries) {
            const oldest = this._map.keys().next().value;
            if (oldest === undefined) break;
            this._map.delete(oldest);
        }
    }

    /**
     * Return the result of `producer`, reusing an identical request that is
     * already in flight or that settled within the TTL window.
     *
     * @param {string} endpoint Full API endpoint (path + query string).
     * @param {() => Promise<*>} producer Starts the underlying request.
     * @returns {Promise<*>}
     */
    dedupe(endpoint, producer) {
        this._stats.calls += 1;
        const key = this._key(endpoint);
        const now = this._now();
        const hit = this._map.get(key);

        if (hit && this._isLive(hit, now)) {
            if (hit.settled && now - hit.settledAt <= this._ttlMs) {
                this._promote(key, hit);
                this._stats.cached += 1;
                return Promise.resolve(shallowClone(hit.value));
            }
            if (!hit.settled) {
                this._promote(key, hit);
                this._stats.coalesced += 1;
                return hit.promise.then(shallowClone);
            }
        }
        if (hit) this._map.delete(key);

        // Defer to a microtask so the entry is installed before the producer
        // can settle (a synchronous producer must not leave an orphan entry).
        let promise;
        try {
            promise = Promise.resolve().then(producer);
        } catch (error) {
            promise = Promise.reject(error);
        }
        const entry = { promise, settled: false, value: undefined, settledAt: 0, createdAt: now };
        this._map.set(key, entry);
        this._stats.network += 1;
        this._trim(now);

        promise.then(
            (value) => {
                if (this._map.get(key) !== entry) return;
                entry.value = value;
                entry.settled = true;
                entry.settledAt = this._now();
            },
            () => {
                // Errors are deliberately not cached: the next keystroke retries.
                if (this._map.get(key) === entry) this._map.delete(key);
            },
        );
        return promise.then(shallowClone);
    }

    /** Drop every entry (mutation, logout, account switch, test setup). */
    clear() {
        this._map.clear();
    }

    /** Alias used by the public invalidation helper. */
    invalidate() {
        this.clear();
    }
}

/** Process-wide instance shared by all search API helpers. */
export const searchDedup = new SearchRequestDedup();

registerSessionCleanup(() => searchDedup.clear());

/**
 * Public invalidation hook, re-exported through api/search.js onto PlexiAPI.
 * Call after a mutation that should be visible to the next search.
 */
export function invalidateSearchCache() {
    searchDedup.invalidate();
}
