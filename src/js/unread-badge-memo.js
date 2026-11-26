/**
 * Bounded, version-keyed memo for channel-list unread badge markup.
 *
 * `renderChannelList()` rebuilds every channel item from scratch on each load,
 * server switch and unread refresh. For every item it re-coerced the untrusted
 * count (`normalizeUnreadCount`) and rebuilt the same badge string. The badge
 * is a pure function of the per-channel count value, so that value is its state
 * version: a changed count produces a different key and can never reuse a
 * stale badge. Values are keys (not caller objects), so no untrusted object is
 * ever retained. The cache is bounded, and `invalidateUnreadBadgeMemo()` gives
 * bulk state changes (account switch, full unread refresh) an explicit way to
 * drop every entry at once.
 *
 * The visible label keeps the original "99+" cap, but the markup also carries
 * a title/aria-label naming the exact unread count so the cap is not a dead end
 * for sighted or assistive-technology users. The label is derived from the same
 * normalized numeric count, so it cannot become live markup.
 */

import { normalizeUnreadCount } from './unread-badge.js';

/** Max distinct count versions retained (Map insertion order = LRU eviction). */
export const BADGE_MEMO_CAP = 128;

const _badgeMemo = new Map();
let _computations = 0;

/** Diagnostics for perf regression tests. */
export function getUnreadBadgeMemoStats() {
    return { computations: _computations, size: _badgeMemo.size, cap: BADGE_MEMO_CAP };
}

export function resetUnreadBadgeMemoStats() {
    _computations = 0;
}

/** Drop every memoized badge (call after a bulk/untracked unread-state change). */
export function invalidateUnreadBadgeMemo() {
    _badgeMemo.clear();
}

/**
 * Return the badge markup for a raw, server-supplied unread count.
 * Repeated renders with an unchanged count are cache hits.
 *
 * The visible label is capped at "99+", so the exact count is exposed in a
 * `title` (hover tooltip) and `aria-label` (accessible name). Without it a
 * "99+" badge gives no way to learn how many unread messages really exist.
 */
export function getUnreadBadgeHtml(rawCount) {
    const version = normalizeUnreadCount(rawCount);
    if (_badgeMemo.has(version)) return _badgeMemo.get(version);

    _computations += 1;
    let html = '';
    if (version > 0) {
        const label = `${version} unread message${version === 1 ? '' : 's'}`;
        html = `<span class="unread-count-badge" title="${label}" aria-label="${label}">${version > 99 ? '99+' : version}</span>`;
    }

    if (_badgeMemo.size >= BADGE_MEMO_CAP) {
        _badgeMemo.delete(_badgeMemo.keys().next().value);
    }
    _badgeMemo.set(version, html);
    return html;
}
