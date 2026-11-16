/**
 * Recent-app storage for the PlexiSuite app picker.
 *
 * Storage access is injectable so the same logic runs in the browser and in
 * unit tests. Every read is defensive: a malformed or blocked store simply
 * yields an empty list rather than breaking the picker.
 */

import { getSuiteAppManifest } from '../registry/app-manifests.js';

export const SUITE_RECENTS_KEY = 'plexisuite.recentApps';
const DEFAULT_MAX = 5;
const HARD_MAX = 10;

function resolveStorage(storage) {
    if (storage) return storage;
    try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
        return null;
    }
}

function boundedMax(max) {
    const value = Number(max);
    if (!Number.isFinite(value)) return DEFAULT_MAX;
    return Math.min(HARD_MAX, Math.max(1, Math.trunc(value)));
}

function normalize(ids, allowed) {
    if (!Array.isArray(ids)) return [];
    const seen = new Set();
    const result = [];
    for (const raw of ids) {
        const id = String(raw || '');
        if (!id || seen.has(id)) continue;
        if (typeof allowed === 'function' && !allowed(id)) continue;
        if (Array.isArray(allowed) && !allowed.includes(id)) continue;
        if (!getSuiteAppManifest(id)) continue;
        seen.add(id);
        result.push(id);
        if (result.length >= HARD_MAX) break;
    }
    return result;
}

/** @returns {string[]} most-recently-used app ids first */
export function getRecentApps({ storage, max = DEFAULT_MAX, allowed = null } = {}) {
    const store = resolveStorage(storage);
    if (!store) return [];
    let parsed;
    try {
        parsed = JSON.parse(store.getItem(SUITE_RECENTS_KEY) || '[]');
    } catch {
        return [];
    }
    return normalize(parsed, allowed).slice(0, boundedMax(max));
}

/**
 * Move an app to the front of the recent list and persist it.
 *
 * @returns {string[]} the updated list
 */
export function recordRecentApp(appId, { storage, max = DEFAULT_MAX, allowed = null } = {}) {
    const id = String(appId || '');
    const store = resolveStorage(storage);
    const previous = store ? getRecentApps({ storage: store, max: HARD_MAX, allowed }) : [];
    const limit = boundedMax(max);
    const updated = normalize([id, ...previous.filter((item) => item !== id)], allowed)
        .slice(0, limit);
    if (store) {
        try {
            store.setItem(SUITE_RECENTS_KEY, JSON.stringify(updated));
        } catch {
            // Private mode / quota: keep the in-memory result for this session.
        }
    }
    return updated;
}

/** @returns {boolean} true when the store was cleared successfully */
export function clearRecentApps({ storage } = {}) {
    const store = resolveStorage(storage);
    if (!store) return false;
    try {
        store.removeItem(SUITE_RECENTS_KEY);
        return true;
    } catch {
        return false;
    }
}
