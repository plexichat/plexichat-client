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

