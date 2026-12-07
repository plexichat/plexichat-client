/**
 * Channel switching - screen-reader feedback.
 *
 * Selecting a channel repaints #content-title and the rail's active row, but
 * assistive tech is never told which conversation opened or whether it holds
 * unread messages or mentions. The focus hand-off in
 * app/channel-switch-focus.js says where focus went; this module says what
 * changed, via the same persistent, visually-hidden polite status region
 * pattern used by the typing and connection-status announcements.
 *
 * @module app/channel-switch-announce
 */

export const CHANNEL_SWITCH_LIVE_REGION_ID = 'channel-switch-live-region';

function currentDocument() {
    return typeof document === 'undefined' ? null : document;
}

function count(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Human-readable announcement: channel name + unread/mention state. */
export function channelSwitchAnnouncement(name, state = {}) {
    const label = String(name ?? '').trim() || 'Channel';
    const unread = count(state?.unreadCount);
    const mentions = count(state?.mentionCount);
    const parts = [`Now viewing ${label}`];
    parts.push(unread > 0
        ? `${unread} unread message${unread === 1 ? '' : 's'}`
        : 'No unread messages');
    if (mentions > 0) {
        parts.push(`${mentions} mention${mentions === 1 ? '' : 's'}`);
    }
    return `${parts.join('. ')}.`;
}

/** Unread mention notifications pointing at one channel (pure, scalar). */
export function channelMentionCount(channelId, notifications) {
    const rows = Array.isArray(notifications) ? notifications : [];
    return rows.filter((row) => row && !row.read
        && String(row.channel_id) === String(channelId)
        && String(row.type || '').toLowerCase() === 'mention').length;
}

/** Find or create the single, persistent visually-hidden polite region. */
export function ensureChannelSwitchLiveRegion(documentRef = currentDocument()) {
    if (!documentRef || typeof documentRef.getElementById !== 'function') return null;
    let region = documentRef.getElementById(CHANNEL_SWITCH_LIVE_REGION_ID);
    if (region) return region;
    const anchor = documentRef.getElementById('channel-list')
        || documentRef.getElementById('message-input-container');
    if (!anchor || !anchor.parentNode) return null;
    region = documentRef.createElement('div');
    region.id = CHANNEL_SWITCH_LIVE_REGION_ID;
    region.className = 'pcx-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.textContent = '';
    anchor.parentNode.insertBefore(region, anchor);
    return region;
}

/** Mirror the context text into the region once per distinct message. */
export function announceChannelSwitch(name, state = {}, documentRef = currentDocument()) {
    const region = ensureChannelSwitchLiveRegion(documentRef);
    if (!region) return false;
    const message = channelSwitchAnnouncement(name, state);
    if (region.textContent !== message) region.textContent = message;
    return true;
}

/** Empty the region so a stale channel label survives no account switch. */
export function clearChannelSwitchAnnouncement(documentRef = currentDocument()) {
    const region = ensureChannelSwitchLiveRegion(documentRef);
    if (!region || region.textContent === '') return false;
    region.textContent = '';
    return true;
}
