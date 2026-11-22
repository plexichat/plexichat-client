import { getLoadingMessage, renderSpinner } from './loading.js';
import { escapeHtml } from './sanitize.js';

/**
 * Show loading state in an element
 * @param {HTMLElement} container - Container element
 * @param {string} [message='Loading...'] - Loading message
 */
export function showElementLoading(container, message = 'Loading...') {
    if (!container) return;
    container.innerHTML = '';
    container.setAttribute('data-loading', 'true');

    const el = document.createElement('div');
    el.className = 'skeleton-loading-overlay pcx-loading-overlay';
    // Import the escaper and the spinner instead of reading them off window:
    // this runs during the first paint of the suite shell, before the shared UI
    // barrel has installed those bridges.
    el.innerHTML = `${renderSpinner('md', 'orbital')}<span class="pcx-loading-message">${escapeHtml(getLoadingMessage(message))}</span>`;
    container.appendChild(el);
}

/**
 * Hide loading state in an element
 * @param {HTMLElement} container - Container element
 */
export function hideElementLoading(container) {
    if (!container) return;
    container.querySelectorAll('.pcx-loading-overlay').forEach((overlay) => overlay.remove());
    container.removeAttribute('data-loading');
}

window.showElementLoading = showElementLoading;
window.hideElementLoading = hideElementLoading;