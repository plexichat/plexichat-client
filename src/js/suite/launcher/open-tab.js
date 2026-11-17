// "Open in new tab" affordance for launcher cards.
//
// Deep links reuse the shared suite hash builder so a card opened in a new tab
// resolves to the same app/item route as clicking the card in place.

import { suiteHash } from '../shared/navigation.js';
import { isSafeWebUrl } from '../shared/url-guard.js';
import { createIcon } from './ui.js';

/**
 * Build the absolute deep link for a card.
 *
 * @param {{appId: string, itemId: string|number, location?: {origin?: string, pathname?: string, search?: string}, hashBuilder?: Function}} options
 * @returns {string}
 */
export function buildCardUrl({
    appId,
    itemId,
    location,
    hashBuilder = suiteHash,
} = {}) {
    if (!appId || itemId == null || itemId === '') return '';
    const hash = hashBuilder({ appId, objectId: itemId });
    if (!hash) return '';
    const where = location
        || (typeof window !== 'undefined' ? window.location : null);
    if (!where) return hash;
    try {
        const absolute = new URL(`${where.pathname || '/'}${where.search || ''}${hash}`, where.origin || undefined).href;
        // A hostile/custom location object must not turn a card link into a
        // cross-scheme navigation. Fall back to the inert in-page hash.
        return isSafeWebUrl(absolute) ? absolute : hash;
    } catch {
        return hash;
    }
}

/**
 * Append an accessible "open in new tab" link to a card. Uses a real anchor so
 * middle-click and context-menu "open in new tab" work natively; the target is
 * always _blank with noopener/noreferrer.
 *
 * @param {HTMLElement} card
 * @param {{url: string, title?: string, label?: string}} options
 * @returns {HTMLAnchorElement|null}
 */
export function addOpenInNewTab(card, { url, title = '', label } = {}) {
    // The href is a real navigation sink. Even though buildCardUrl produces a
    // same-origin deep link, this helper is exported and may be handed a URL
    // derived from item metadata; never let a javascript:/data:/file: target
    // become a clickable "open in new tab" affordance.
    if (!card || !isSafeWebUrl(url)) return null;
    const anchor = document.createElement('a');
    anchor.className = 'plexisuite-open-tab';
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.setAttribute('aria-label', label || `Open ${title || 'item'} in a new tab`);
    anchor.title = anchor.getAttribute('aria-label');
    anchor.appendChild(createIcon('arrow-square-out'));
    anchor.addEventListener('click', (event) => event.stopPropagation());
    card.appendChild(anchor);
    return anchor;
}
