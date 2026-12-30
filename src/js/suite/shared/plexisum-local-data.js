/**
 * Browser-wide IndexedDB stores owned by PlexiSum.
 *
 * Local drafts, the offline workbook cache and the per-workbook write-ahead log
 * are not namespaced by account: they live in fixed database names and hold
 * private workbook bytes (edited cells, baselines, queued operations). They
 * therefore must not outlive the signed-in identity that wrote them. A second
 * account on the same browser would otherwise see the previous account's
 * drafts listed in the PlexiSum home ("Reopen") and could read cached workbook
 * bytes by workbook id.
 *
 * The chat cache is deleted per user by clearCache(), but these databases are
 * outside that family, so both the logout teardown (state/clear.js) and the
 * same-tab account switch (app/lifecycle.js) call clearPlexisumLocalData().
 *
 * WAL database names include the workbook id, so they cannot be listed
 * statically: enumerate them with indexedDB.databases() where available and
 * register every database this page opens as a fallback for browsers without
 * enumeration (ClientWAL does that on open).
 */

export const PLEXISUM_DB_PREFIX = 'plexisum-';

const KNOWN_DATABASES = ['plexisum-local-cache', 'plexisum-local-drafts'];

/** Databases opened by this page whose names cannot be listed statically. */
const openedDatabases = new Set();

/**
 * Remember a browser-wide PlexiSum database name so the cleanup can delete it
 * even when indexedDB.databases() is unavailable.
 * @param {string} name
 */
export function registerPlexisumDatabase(name) {
    if (typeof name === 'string' && name.startsWith(PLEXISUM_DB_PREFIX)) {
        openedDatabases.add(name);
    }
}

/** @param {string} name @returns {Promise<void>} */
function deleteDatabase(name) {
    return new Promise((resolve) => {
        try {
            const request = indexedDB.deleteDatabase(name);
            request.onsuccess = () => resolve();
            request.onerror = () => resolve();
            // An open connection (an active WAL, another tab) blocks the
            // delete. Do not hang a logout or a boot on it: the caller is
            // tearing the session down and the browser finishes the delete
            // once the connection closes.
            request.onblocked = () => resolve();
        } catch {
            resolve();
        }
    });
}

/**
 * Delete every PlexiSum browser-wide database: drafts, offline workbook cache
 * and all write-ahead logs. Best effort and never throws; resolves when each
 * delete has succeeded, failed or been blocked.
 * @returns {Promise<void>}
 */
export async function clearPlexisumLocalData() {
    const names = new Set([...KNOWN_DATABASES, ...openedDatabases]);
    try {
        if (typeof indexedDB.databases === 'function') {
            for (const entry of await indexedDB.databases()) {
                const name = entry && entry.name;
                if (typeof name === 'string' && name.startsWith(PLEXISUM_DB_PREFIX)) {
                    names.add(name);
                }
            }
        }
    } catch {
        // Enumeration is unavailable or refused; the known names still cover
        // drafts and the offline cache.
    }
    await Promise.all([...names].map(deleteDatabase));
    openedDatabases.clear();
}
