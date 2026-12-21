/**
 * Message permalinks.
 *
 * A message link points at the channel route the app already pushes and adds
 * a `message` query parameter with the message id. Opening the link selects
 * the channel, then lifecycle.js scrolls to the message. Ids stay strings end
 * to end (no Number coercion) so 64-bit snowflakes keep their exact value.
 */

export const MESSAGE_LINK_PARAM = 'message';
const MAX_MESSAGE_LINK_LENGTH = 256;

function encodePart(value) {
    return encodeURIComponent(String(value));
}

function currentOrigin() {
    try {
        return (typeof window !== 'undefined' && window.location && window.location.origin) || '';
    } catch {
        return '';
    }
}

function hasServerId(server) {
    return server != null
        && server !== ''
        && String(server) !== '0'
        && String(server) !== 'home'
        && String(server) !== 'null'
        && String(server) !== 'undefined';
}

function channelRoute(server, channelId) {
    return hasServerId(server)
        ? `/app/servers/${encodePart(server)}/channels/${encodePart(channelId)}`
        : `/app/dms/${encodePart(channelId)}`;
}

function linkBase(origin) {
    return String(origin ?? currentOrigin()).replace(/\/+$/, '');
}

/**
 * Build a shareable URL for a message.
 *
 * Server channel messages use `/app/servers/<server>/channels/<channel>`;
 * direct messages (no server, or server "home"/"0") use `/app/dms/<channel>`.
 * Returns an empty string when the message or channel id is missing.
 *
 * @param {Object} message
 * @param {Object} [options]
 * @param {string|number} [options.serverId]
 * @param {string|number} [options.channelId]
 * @param {string} [options.origin]
 * @returns {string}
 */
export function buildMessageLink(message, { serverId, channelId, origin } = {}) {
    const messageId = message?.id ?? message?.message_id;
    const channel = channelId ?? message?.channel_id;
    if (messageId == null || messageId === '' || channel == null || channel === '') return '';

    const server = serverId ?? message?.server_id;
    const path = channelRoute(server, channel);
    return `${linkBase(origin)}${path}?${MESSAGE_LINK_PARAM}=${encodePart(messageId)}`;
}

/**
 * Build a shareable URL for a channel.
 * Returns an empty string when the channel id is missing.
 *
 * @param {Object} channel
 * @param {Object} [options]
 * @param {string|number} [options.serverId]
 * @param {string} [options.origin]
 * @returns {string}
 */
export function buildChannelLink(channel, { serverId, origin } = {}) {
    const channelId = channel?.id ?? channel?.channel_id;
    if (channelId == null || channelId === '') return '';
    const server = serverId ?? channel?.server_id;
    return `${linkBase(origin)}${channelRoute(server, channelId)}`;
}

/**
 * Read the linked message id from a URL query string.
 * Oversized or missing values are ignored so a malformed link cannot drive a
 * large selector or request.
 *
 * @param {string} search
 * @returns {string|null}
 */
export function parseLinkedMessageId(search) {
    try {
        const value = new URLSearchParams(search || '').get(MESSAGE_LINK_PARAM);
        if (!value || value.length > MAX_MESSAGE_LINK_LENGTH) return null;
        return value;
    } catch {
        return null;
    }
}
