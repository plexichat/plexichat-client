// Domain-list filtering and artifact scope labels.

import { filterByText } from '../shared/search.js';

export function filterDomainItems(appId, items, query) {
    return filterByText(items, query, [
        'title',
        'description',
        'item_type',
        'scope',
        'tags',
        'current_revision',
    ]);
}

export function artifactScopeLabel(item) {
    const scope = item.scope || {};
    if (scope.serverId || scope.channelId || scope.conversationId) return 'shared';
    return 'personal';
}

export function filterArtifactDomainItems(appId, items, query) {
    return filterByText(items, query, (item) => [
        item.title,
        item.summary,
        item.status,
        item.artifactType,
        artifactScopeLabel(item),
    ].join(' '));
}

/**
 * Status line for a domain home ("N of M items"), announced through the
 * polite recent-status live region.
 *
 * The count must describe the list actually shown, not the loaded page: a
 * search (or the Stash filter bar) can narrow the visible list to zero while
 * the loader still holds every item, and announcing the loaded count then
 * contradicts the empty filtered list on screen. Callers pass the
 * post-filter visible count; the unfiltered wording is unchanged so the
 * plain case reads exactly as before.
 *
 * @param {{visibleCount?: number, loadedCount?: number, total?: number,
 *   label?: string, filtered?: boolean}} [options]
 * @returns {string}
 */
export function formatDomainResultStatus({
    visibleCount = 0,
    loadedCount = 0,
    total = 0,
    label = 'item',
    filtered = false,
} = {}) {
    const norm = (value) => {
        const n = Number(value);
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    };
    const loaded = norm(loadedCount);
    const totalCount = Math.max(norm(total), loaded);
    const visibleRaw = norm(visibleCount);
    // The visible list is a subset of the loaded page; clamp defensively so
    // a stale caller count can never announce more matches than were loaded.
    const visible = loaded ? Math.min(visibleRaw, loaded) : visibleRaw;
    const base = String(label || 'item').trim() || 'item';
    const plural = (n) => `${base}${n === 1 ? '' : 's'}`;
    if (!filtered) return `${loaded} of ${totalCount} ${plural(totalCount)}`;
    if (!visible) return `No matching ${plural(totalCount)} (${totalCount} total)`;
    return `${visible} matching ${plural(visible)} (${totalCount} total)`;
}

