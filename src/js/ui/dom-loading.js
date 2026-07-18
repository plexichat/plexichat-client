import { getLoadingMessage } from './loading.js';
import { escapeHtml } from './sanitize.js';
import { renderSpinner } from './loading.js';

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
    el.innerHTML = `${renderSpinner('md', 'orbital')}<span class="pcx-loading-message">${escapeHtml(getLoadingMessage(message))}</span>`;
    container.appendChild(el);
}

/**
 * Hide loading state in an element
 * @param {HTMLElement} container - Container element
 */
export function hideElementLoading(container) {
    if (container) container.removeAttribute('data-loading');
}

window.showElementLoading = showElementLoading;
window.hideElementLoading = hideElementLoading;