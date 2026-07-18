import { escapeHtml } from './sanitize.js';

/**
 * Loading messages with weights for random selection
 * @type {Array<{msg: string, weight: number}>}
 */
export const PCX_LOADING_MESSAGES = [
    { msg: 'Spinning our rust...', weight: 5 },
    { msg: 'Booting the floppies...', weight: 5 },
    { msg: 'Rewriting in Zig...', weight: 3 },
    { msg: 'Making the paperclips...', weight: 5 },
    { msg: 'Spinning the spinners...', weight: 4 },
    { msg: 'Rifling through the archives...', weight: 4 },
    { msg: 'Calibrating the quantum...', weight: 2 },
    { msg: 'Polishing the pixels...', weight: 4 },
    { msg: 'Herding the electrons...', weight: 3 },
    { msg: 'Aligning the duct tape...', weight: 3 },
    { msg: 'Loading more RAM...', weight: 4 },
    { msg: 'Counting the beans...', weight: 3 },
    { msg: 'Sharpening the pencils...', weight: 2 },
    { msg: 'Asking the oracle...', weight: 2 },
    { msg: 'Compiling the compiler...', weight: 2 },
    { msg: 'Wrangling the WebSockets...', weight: 4 },
    { msg: 'Negotiating with Redis...', weight: 3 },
    { msg: 'Bribing the load balancer...', weight: 2 },
];

/**
 * Get a random loading message
 * @param {string} [fallback='Loading...'] - Fallback message
 * @returns {string} Random loading message
 */
export function getLoadingMessage(fallback = 'Loading...') {
    if (fallback && fallback !== 'Loading...') return fallback;
    const total = PCX_LOADING_MESSAGES.reduce((sum, item) => sum + item.weight, 0);
    let value = Math.random() * total;
    for (const item of PCX_LOADING_MESSAGES) {
        value -= item.weight;
        if (value <= 0) return item.msg;
    }
    return fallback;
}

/**
 * Render a spinner SVG
 * @param {string} [size='md'] - Spinner size: 'sm', 'md', 'lg'
 * @param {string} [variant='orbital'] - Spinner variant: 'orbital', 'dots', 'morph', 'sweep'
 * @returns {string} Spinner HTML
 */
export function renderSpinner(size = 'md', variant = 'orbital') {
    const normalizedSize = ['sm', 'md', 'lg'].includes(size) ? size : 'md';
    if (variant === 'dots') {
        return `<span class="pcx-dots pcx-dots--${normalizedSize}" aria-hidden="true"><span></span><span></span><span></span></span>`;
    }
    if (variant === 'morph') {
        return `<span class="pcx-morph pcx-morph--${normalizedSize}" aria-hidden="true"></span>`;
    }
    if (variant === 'sweep') {
        const px = normalizedSize === 'sm' ? 18 : normalizedSize === 'lg' ? 40 : 28;
        const stroke = normalizedSize === 'lg' ? 2 : 2.5;
        return `<span class="pcx-sweep pcx-sweep--${normalizedSize}" aria-hidden="true"><svg width="${px}" height="${px}" viewBox="0 0 28 28"><circle cx="14" cy="14" r="11" stroke="var(--border)" stroke-width="${stroke}" fill="none"/><circle cx="14" cy="14" r="11" fill="none" stroke="var(--pcx-loader-teal)" stroke-width="${stroke}" stroke-linecap="round" class="trail"/><circle cx="14" cy="14" r="11" fill="none" stroke="var(--pcx-loader-purple)" stroke-width="${stroke}" stroke-linecap="round" class="trail-2"/></svg></span>`;
    }

    const px = normalizedSize === 'sm' ? 18 : normalizedSize === 'lg' ? 40 : 28;
    const stroke = normalizedSize === 'lg' ? 1.8 : 2.2;
    return `<span class="pcx-spinner pcx-orbital pcx-spinner-${normalizedSize}" aria-hidden="true"><svg width="${px}" height="${px}" viewBox="0 0 28 28"><g class="arc-group"><path d="M7 9 C10.5 4.5 17.5 4.5 21 9" stroke="var(--pcx-loader-teal)" stroke-width="${stroke}" fill="none" stroke-linecap="round"/><path d="M21 19 C17.5 23.5 10.5 23.5 7 19" stroke="var(--pcx-loader-teal)" stroke-width="${stroke}" fill="none" stroke-linecap="round"/><g class="node-l"><circle cx="7" cy="14" r="2.5" fill="var(--pcx-loader-purple)"/></g><g class="node-r"><circle cx="21" cy="14" r="2.5" fill="var(--pcx-loader-purple)"/></g></g><circle class="core" cx="14" cy="14" r="3.5" fill="var(--pcx-loader-core)"/></svg></span>`;
}

/**
 * Render a full-page loading block
 * @param {string} [message='Loading...'] - Loading message
 * @param {Object} [options={}] - Options
 * @param {string} [options.variant='orbital'] - Spinner variant
 * @param {string} [options.size='md'] - Spinner size
 * @returns {string} Loading block HTML
 */
export function renderLoadingBlock(message = 'Loading...', options = {}) {
    const variant = options.variant || 'orbital';
    const size = options.size || 'md';
    const text = getLoadingMessage(message);
    return `<div class="skeleton-loading-overlay pcx-loading-overlay">${renderSpinner(size, variant)}<span class="pcx-loading-message">${escapeHtml(text)}</span></div>`;
}

/**
 * Render inline loading indicator
 * @param {string} [message='Loading...'] - Loading message
 * @param {string} [variant='dots'] - Spinner variant
 * @returns {string} Inline loading HTML
 */
export function renderInlineLoading(message = 'Loading...', variant = 'dots') {
    return `<span class="inline-loading">${renderSpinner('sm', variant)}<span class="pcx-loading-message">${escapeHtml(message)}</span></span>`;
}

/**
 * Render menu loading bar
 * @param {string} [message='Loading...'] - Loading message
 * @returns {string} Menu loading HTML
 */
export function renderMenuLoading(message = 'Loading...') {
    return `<div class="pcx-loading-bar pcx-menu-loading">${renderSpinner('sm', 'morph')}<span class="pcx-loading-message">${escapeHtml(message)}</span></div>`;
}

window.PCX_LOADING_MESSAGES = PCX_LOADING_MESSAGES;
window.getLoadingMessage = getLoadingMessage;
window.renderSpinner = renderSpinner;
window.renderLoadingBlock = renderLoadingBlock;
window.renderInlineLoading = renderInlineLoading;
window.renderMenuLoading = renderMenuLoading;