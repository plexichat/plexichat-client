/**
 * Stash settings — default view preference.
 *
 * The Stash home reads this key through `getStashViewMode()` in
 * `src/js/suite/apps/plexistash/stash-home.js`, so writing the same key here
 * changes the actual workspace behavior without a second source of truth.
 */

const STASH_VIEW_MODE_KEY = 'plexisuite.stash.viewMode';

export function initPlexistashSettings() {
    const select = document.getElementById('plexistash-view-mode');
    if (!select) return;

    try {
        select.value = localStorage.getItem(STASH_VIEW_MODE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
        select.value = 'grid';
    }

    select.addEventListener('change', () => {
        try {
            if (select.value === 'list') localStorage.setItem(STASH_VIEW_MODE_KEY, 'list');
            else localStorage.removeItem(STASH_VIEW_MODE_KEY);
        } catch {
            // Private browsing/storage denial: the setting still applies to
            // the current page, it just cannot persist.
        }
    });
}
