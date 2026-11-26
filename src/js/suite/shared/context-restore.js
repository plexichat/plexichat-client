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

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;

/** Validate a single user-edited server/channel identifier. */
export function sanitizeContextPart(value) {
    const text = String(value ?? '').trim().replace(/^#/, '');
    return SAFE_ID.test(text) ? text : '';
}

/**
 * Parse the free-form editor value into route-safe identifiers.
 * Accepts ``server/channel``, ``#channel on server``, ``#channel`` or ``server``.
 *
 * @returns {{serverId: string, channelId: string}}
 */
export function parseContextEdit(text) {
    const value = String(text ?? '').trim();
    if (!value) return { serverId: '', channelId: '' };
    const slash = value.indexOf('/');
    if (slash >= 0) {
        return {
            serverId: sanitizeContextPart(value.slice(0, slash)),
            channelId: sanitizeContextPart(value.slice(slash + 1)),
        };
    }
    const on = value.search(/\son\s/i);
    if (on >= 0) {
        return {
            channelId: sanitizeContextPart(value.slice(0, on)),
            serverId: sanitizeContextPart(value.slice(on + 3)),
        };
    }
    if (value.startsWith('#')) return { serverId: '', channelId: sanitizeContextPart(value) };
    return { serverId: sanitizeContextPart(value), channelId: '' };
}

/** Prefill the editor from a parsed route. */
export function formatContextEdit(route) {
    if (!route) return '';
    const channel = String(route.channelId || route.conversationId || '').replace(/^#/, '');
    const server = String(route.serverId || '');
    if (server && channel) return `${server}/${channel}`;
    return server || (channel ? `#${channel}` : '');
}

/** Apply an edited context to a route without mutating the original. */
export function applyContextEdit(route, edit) {
    const serverId = sanitizeContextPart(edit?.serverId);
    const channelId = sanitizeContextPart(edit?.channelId);
    return {
        ...(route || {}),
        serverId: serverId || null,
        channelId: channelId || null,
        conversationId: null,
    };
}
