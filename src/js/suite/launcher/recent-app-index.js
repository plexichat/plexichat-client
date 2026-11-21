// O(1) per-result app/manifest resolution for the launcher's search-result and
// home card renders (renderRecent / renderJumpBackIn in home-view.js).
//
// Every result card used to resolve its manifest with two linear `.find()`
// scans (by app id, then by artifact type) and then scan the whole `state.apps`
// array a third time to pick the openable app. That is O(results x (apps +
// manifests)) work on every render, even though the app/manifest catalogs are
// fixed for the duration of a render. This module indexes those catalogs once
// per render so each result costs a handful of `Map.get` lookups instead.
//
// The indexes preserve the exact `.find()` semantics of the original code:
//   * first match wins (an id/type is never overwritten by a later entry),
//   * strict key equality (Map uses SameValueZero; ids/types are strings),
//   * a missing manifest/app falls back to the manifest / null as before.
// A fresh index is built for each render call, so a catalog change can never
// serve a stale result. Keys are stored in Maps, so hostile ids such as
// `"__proto__"` are safe.

/** Diagnostics for perf tests: index builds and per-result key lookups. */
export const appIndexStats = { builds: 0, lookups: 0 };

export function resetAppIndexStats() {
    appIndexStats.builds = 0;
    appIndexStats.lookups = 0;
}

function indexById(list) {
    const map = new Map();
    if (!Array.isArray(list)) return map;
    for (const entry of list) {
        if (entry == null) continue;
        const id = entry.id;
        // Match `.find()`'s first-match-wins behaviour.
        if (!map.has(id)) map.set(id, entry);
    }
    return map;
}

/**
 * Build a resolver over the app and manifest catalogs for one render pass.
 *
 * @param {Array<object>} apps - `state.apps` (openable app records).
 * @param {Array<object>} manifests - `PLEXISUITE_APP_MANIFESTS`.
 * @returns {{manifestFor: Function, appFor: Function}}
 */
export function createAppIndex(apps = [], manifests = []) {
    appIndexStats.builds += 1;

    const manifestById = indexById(manifests);
    const manifestByType = new Map();
    if (Array.isArray(manifests)) {
        for (const manifest of manifests) {
            if (manifest == null || !Array.isArray(manifest.artifactTypes)) continue;
            for (const type of manifest.artifactTypes) {
                if (!manifestByType.has(type)) manifestByType.set(type, manifest);
            }
        }
    }
    const appById = indexById(apps);

    return {
        /** Resolve by app id, then by artifact type — mirrors the old `|| find()`. */
        manifestFor(item) {
            appIndexStats.lookups += 2;
            return manifestById.get(item?.appId)
                || manifestByType.get(item?.artifactType)
                || null;
        },
        /** Resolve the openable app record, falling back to the manifest. */
        appFor(manifest) {
            appIndexStats.lookups += 1;
            const id = manifest ? manifest.id : undefined;
            return appById.get(id) || manifest || null;
        },
    };
}
