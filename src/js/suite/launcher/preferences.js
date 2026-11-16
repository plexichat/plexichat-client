// Persisted launcher view preferences.
//
// Web storage is not guaranteed: private browsing, disabled storage, a zero
// quota, or an embedded webview can all make `localStorage` throw. Every read
// and write here goes through the never-throwing helpers in `src/js/storage.js`
// so a broken store degrades to the documented default instead of taking the
// launcher render down with it.

import { readStorage, writeStorage } from '../../storage.js';

export const VIEW_MODE_KEY = 'plexisuite.launcher.viewMode';
export const VIEW_MODES = Object.freeze(['grid', 'list']);
export const DEFAULT_VIEW_MODE = 'grid';

/**
 * Coerce a stored value to a view mode we actually render. A tampered or
 * stale value can never drive a broken layout class.
 * @param {unknown} value
 * @returns {'grid'|'list'}
 */
export function normalizeViewMode(value) {
    return VIEW_MODES.includes(value) ? value : DEFAULT_VIEW_MODE;
}

/** @returns {'grid'|'list'} */
export function getLauncherViewMode() {
    return normalizeViewMode(readStorage(VIEW_MODE_KEY, DEFAULT_VIEW_MODE));
}

/**
 * Persist a view mode (best-effort) and return the normalized value that the
 * caller should apply immediately.
 * @param {unknown} mode
 * @returns {'grid'|'list'}
 */
export function setLauncherViewMode(mode) {
    const value = normalizeViewMode(mode);
    writeStorage(VIEW_MODE_KEY, value);
    return value;
}

/**
 * Render an accessible grid/list toggle. The markup and ARIA contract live in
 * the launcher so every item list can reuse the same control; persistence is
 * the caller's job via {@link setLauncherViewMode}.
 *
 * @param {{viewMode?: string, onChange?: (mode: string) => void, label?: string}} [options]
 * @returns {HTMLElement}
 */
export function renderLauncherViewToggle({
    viewMode = DEFAULT_VIEW_MODE,
    onChange,
    label = 'View mode',
} = {}) {
    const current = normalizeViewMode(viewMode);
    const group = document.createElement('div');
    group.className = 'plexisuite-view-toggle';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);

    for (const mode of VIEW_MODES) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'plexisuite-view-toggle-btn';
        button.dataset.viewMode = mode;
        button.classList.toggle('is-active', current === mode);
        button.setAttribute('aria-pressed', String(current === mode));
        button.title = mode === 'grid' ? 'Grid view' : 'List view';
        button.setAttribute('aria-label', button.title);
        button.textContent = mode === 'grid' ? 'Grid' : 'List';
        button.addEventListener('click', () => {
            if (mode === current) return;
            group.querySelectorAll('.plexisuite-view-toggle-btn').forEach((el) => {
                const active = el.dataset.viewMode === mode;
                el.classList.toggle('is-active', active);
                el.setAttribute('aria-pressed', String(active));
            });
            onChange?.(mode);
        });
        group.appendChild(button);
    }
    return group;
}
