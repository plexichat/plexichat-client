/**
 * Full accessible label for a channel row.
 *
 * A channel row is a `role="button"` with a static aria-label (for example
 * "text channel general"). The unread badge inside it has its own aria-label,
 * but an explicit name on the row overrides the whole subtree for assistive
 * tech: a screen-reader user browsing the rail hears neither the unread count
 * nor any mention. The row name is therefore rebuilt from its base label plus
 * the current unread/mention state whenever unread UI is refreshed.
 *
 * Mentions go into the STATIC row name, never into an aria-live region. Badge
 * repaints happen on every incoming message, so re-announcing "1 mention"
 * through a live region would flood the screen reader. Counts are read when
 * the user focuses or navigates to the row; the existing unread badge keeps
 * its own polite semantics for unread-count changes.
 *
 * Attribute-only, dependency-light helpers: plain object stubs are enough to
 * test them. No happy-dom, no DOM deep-diff.
 */

import { normalizeUnreadCount } from './unread-badge.js';

/** Compose the state suffix, e.g. "3 unread messages, 1 mention". */
export function channelStateLabel(unreadCount, mentionCount) {
    const unread = normalizeUnreadCount(unreadCount);
    const mentions = normalizeUnreadCount(mentionCount);
    const parts = [];
    if (unread > 0) parts.push(`${unread} unread message${unread === 1 ? '' : 's'}`);
    if (mentions > 0) parts.push(`${mentions} mention${mentions === 1 ? '' : 's'}`);
    return parts.join(', ');
}

// WeakMap keeps the pristine base label per row without polluting DOM
// attributes, and holds no strong reference after a row is re-rendered.
const _baseLabels = new WeakMap();

/**
 * Write the row's full accessible name from its base label (channel type and
 * name) plus the current unread/mention state. Returns false for non-rows.
 * Writes only aria-label - never adds live-region semantics.
 */
export function setChannelRowAccessibleLabel(row, unreadCount, mentionCount) {
    if (!row || (typeof row !== 'object' && typeof row !== 'function')) return false;
    if (typeof row.getAttribute !== 'function' || typeof row.setAttribute !== 'function') return false;
    let base = _baseLabels.get(row);
    if (base === undefined) {
        base = row.getAttribute('aria-label') || '';
        _baseLabels.set(row, base);
    }
    const state = channelStateLabel(unreadCount, mentionCount);
    const next = state ? `${base}${base ? ', ' : ''}${state}` : base;
    if (row.getAttribute('aria-label') !== next) row.setAttribute('aria-label', next);
    return true;
}
