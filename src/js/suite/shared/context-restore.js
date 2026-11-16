/**
 * Human-readable descriptions of the chat context a Suite app will restore.
 *
 * Standalone suites have no chat DOM to inspect, so the shell shows the
 * server/channel carried in the route (plus any names the API can supply)
 * before the user switches away or back.
 */

/**
 * @param {object|null} route parsed suite route
 * @param {{serverName?: string, channelName?: string,
 *   conversationName?: string}} names
 * @returns {string} a short description, e.g. "#general on Acme"
 */
export function describeContext(route, names = {}) {
    if (!route) return '';
    const channelId = route.channelId || route.conversationId || '';
    const channelName = names.channelName || names.conversationName || '';
    const serverName = names.serverName || '';

    const place = channelName
        ? (channelName.startsWith('#') ? channelName : `#${channelName}`)
        : (channelId ? `#${channelId}` : '');
    const server = serverName || route.serverId || '';

    if (place && server) return `${place} on ${server}`;
    if (place) return place;
    if (server) return `Server ${server}`;
    return '';
}

/**
 * The sentence shown in the app picker / top bar before switching back.
 *
 * @returns {string}
 */
export function formatContextRestore(route, names = {}) {
    const description = describeContext(route, names);
    if (description) return `Chat context will be restored to ${description}`;
    return 'Your last chat will be restored';
}

/** @returns {boolean} whether the route carries an explicit context to restore */
export function hasRestoreContext(route) {
    return Boolean(route && (route.serverId || route.channelId || route.conversationId));
}
