/**
 * Skeleton / loading states for the suite app picker and stage transitions.
 *
 * Uses the design-system `.skeleton` class so it inherits the existing theme
 * shimmer, but keeps the markup local to the suite shell (no chat-shaped
 * skeleton rows) and contains no user-supplied strings.
 */

/**
 * @param {number} count number of placeholder tiles
 * @returns {string} HTML
 */
export function renderPickerSkeleton(count = 6) {
    const total = Math.min(12, Math.max(1, Math.trunc(Number(count) || 6)));
    const tiles = [];
    for (let i = 0; i < total; i += 1) {
        tiles.push(
            '<div class="suite-skeleton-tile">'
            + '<span class="skeleton suite-skeleton-icon"></span>'
            + '<span class="suite-skeleton-copy">'
            + '<span class="skeleton suite-skeleton-line"></span>'
            + '<span class="skeleton suite-skeleton-line short"></span>'
            + '</span></div>',
        );
    }
    return tiles.join('');
}

const PICKER_LOADING_CLASS = 'suite-picker-loading';

/**
 * Show or hide the picker skeleton without destroying its built content.
 *
 * @returns {boolean} true when the requested state was applied
 */
export function setPickerLoading(picker, loading, {
    count = 6,
    doc = typeof document !== 'undefined' ? document : null,
} = {}) {
    if (!picker || !doc) return false;
    let overlay = picker.querySelector(`.${PICKER_LOADING_CLASS}`);
    if (loading) {
        picker.classList.add('is-loading');
        picker.setAttribute('aria-busy', 'true');
        if (!overlay) {
            overlay = doc.createElement('div');
            overlay.className = PICKER_LOADING_CLASS;
            overlay.setAttribute('aria-hidden', 'true');
            overlay.innerHTML = `<div class="suite-app-picker-grid">${renderPickerSkeleton(count)}</div>`;
            picker.appendChild(overlay);
        }
    } else {
        picker.classList.remove('is-loading');
        picker.setAttribute('aria-busy', 'false');
        overlay?.remove();
    }
    return true;
}

const STAGE_LOADING_CLASS = 'suite-stage-loading';

/** Add a brief transition scrim over the suite stage while an app opens. */
export function setStageLoading(stage, loading, {
    label = 'Opening app',
    doc = typeof document !== 'undefined' ? document : null,
} = {}) {
    if (!stage || !doc) return false;
    let overlay = stage.querySelector(`.${STAGE_LOADING_CLASS}`);
    if (loading) {
        if (!overlay) {
            overlay = doc.createElement('div');
            overlay.className = STAGE_LOADING_CLASS;
            overlay.setAttribute('role', 'status');
            overlay.innerHTML = '<div class="suite-stage-skeleton skeleton"></div>';
            const text = doc.createElement('span');
            text.className = 'suite-sr-only';
            text.textContent = String(label || 'Opening app');
            overlay.appendChild(text);
            stage.appendChild(overlay);
        }
        stage.setAttribute('aria-busy', 'true');
    } else {
        overlay?.remove();
        stage.setAttribute('aria-busy', 'false');
    }
    return true;
}
