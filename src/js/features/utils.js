/**
 * Utility functions used across PlexiFeatures modules
 * These are re-exports from the global utils or inline implementations
 * @module features/utils
 */

/**
 * Escape HTML special characters
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Escape HTML attribute values
 * @param {string} str
 * @returns {string}
 */
export function escapeAttribute(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Format timestamp to human readable
 * @param {string|number} ts
 * @returns {string}
 */
export function formatTimestamp(ts) {
    if (!ts) return '';
    const date = new Date(typeof ts === 'string' ? ts : ts * 1000);
    return date.toLocaleString();
}

/**
 * Show toast notification
 * @param {string} message
 * @param {string} type - 'success' | 'error' | 'info' | 'warning'
 */
export function showToast(message, type = 'info') {
    if (typeof window.showToast === 'function') {
        window.showToast(message, type);
    } else {
        console.log(`[${type.toUpperCase()}] ${message}`);
    }
}

/**
 * Render loading block HTML
 * @param {string} message
 * @returns {string}
 */
export function renderLoadingBlock(message = 'Loading...') {
    return `<div class="loading-block"><div class="spinner"></div><p>${window.escapeHtml(message)}</p></div>`;
}

/**
 * Render spinner HTML
 * @param {string} size - 'xs' | 'sm' | 'md' | 'lg'
 * @returns {string}
 */
export function renderSpinner(size = 'md') {
    return `<div class="spinner spinner-${size}"></div>`;
}