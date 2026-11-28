/**
 * Accessible name for the avatar presence dot in friend-sidebar rows.
 *
 * A friend / self / DM-only row is a role="button" with no explicit aria-label,
 * and its avatar dot is an otherwise empty
 * `<span class="presence-dot online">`. Its state is carried only by a CSS
 * class and colour, so assistive tech announces nothing. When a peer sets a
 * custom status the status text shows only that custom text, never the presence
 * state -- the dot is then the sole state cue. Giving the dot role="img" and a
 * name derived ONLY from the allowlisted presence token folds the state into
 * the row's own computed accessible name.
 *
 * Presence is peer-controlled: the raw status is whitelisted before it can
 * become a name. Attribute-only, dependency-light helper -- plain object stubs
 * are enough to test it. No happy-dom, no DOM deep-diff.
 */

import { safePresence } from './render-safety.js';

/** Allowlisted, human-readable presence label. */
export function friendPresenceDotLabel(status) {
    switch (safePresence(status)) {
        case 'online': return 'Online';
        case 'idle': return 'Idle';
        case 'dnd': return 'Do Not Disturb';
        case 'invisible': return 'Invisible';
        default: return 'Offline';
    }
}

/**
 * Write the dot's image role and accessible name. Returns false for non-nodes.
 * Writes only role and aria-label -- no live-region semantics, so a burst of
 * gateway presence frames cannot flood the screen reader.
 */
export function setFriendPresenceDotAccessibleName(dot, status) {
    if (!dot || (typeof dot !== 'object' && typeof dot !== 'function')) return false;
    if (typeof dot.getAttribute !== 'function' || typeof dot.setAttribute !== 'function') return false;
    if (dot.getAttribute('role') !== 'img') dot.setAttribute('role', 'img');
    const label = friendPresenceDotLabel(status);
    if (dot.getAttribute('aria-label') !== label) dot.setAttribute('aria-label', label);
    return true;
}
