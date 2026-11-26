import { getLoadingMessage } from './loading.js';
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
    // Static import, not the mutable `window.escapeHtml` bridge: the bridge is
    // installed as a side effect of loading ui/index.js and can be absent (this
    // module is imported directly by the suite workspaces) or replaced with an
    // identity function by a page script / DOM-clobbering gadget. A `message`
    // carrying markup would then become live HTML inside innerHTML. See
    // tests/unit/escape-bridge-clobber-server-renderers.test.mjs.
    el.innerHTML = `${window.renderSpinner('md', 'orbital')}<span class="pcx-loading-message">${escapeHtml(getLoadingMessage(message))}</span>`;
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