/**
 * Relationship and presence event handlers
 */

import {
    clearPresenceExpiry,
    schedulePresenceExpiry,
} from '../../presence-expiry.js';
import { setUserPanelStatus } from '../../ui/user-panel-status.js';

// The local block list is a privacy boundary owned by the user, not by the
// gateway. A RELATIONSHIP_ADD frame is server-controlled (it can be forged by
// a compromised gateway or a buggy relay), so a `pending_incoming` event for
// an id the user has blocked must not be rendered as a friend request — doing
// so re-opened the exact channel the block was meant to close (toast, friend
// request notification and a relationship row for the blocked actor). Fail
// closed: derive the blocked set from the CURRENT local roster on every event
// and drop any add for a blocked id, except the block record itself.
export function isBlockedUserId(userId) {
    const target = String(userId);
    const relationships = Array.isArray(AppState.relationships) ? AppState.relationships : [];
    return relationships.some(r => r && r.status === 'blocked' && String(r.user_id) === target);
}

/**
 * Handle relationship add event
 * @param {Object} data - Event data
 */
export function handleRelationshipAdd(data) {
    if (!data || data.user_id === undefined || data.user_id === null) return;
    // Handle both string and number user_id comparisons
    const userId = String(data.user_id);
    // A block is expressed as a RELATIONSHIP_ADD with status 'blocked' for the
    // blocked id; that one event must always be admitted, otherwise blocking
    // itself would stop working. Every other kind of add for a blocked id is
    // ignored before it can reach the cache, the sidebar or the toast path.
    if (data.status !== 'blocked' && isBlockedUserId(userId)) return;
    const existingIndex = AppState.relationships.findIndex(r => String(r.user_id) === userId);

    if (existingIndex !== -1) {
        // Update existing relationship
        AppState.relationships[existingIndex] = { ...AppState.relationships[existingIndex], ...data };
    } else {
        // Add new relationship
        AppState.relationships.push(data);
    }

    // Always cache updated relationships
    cacheRelationships(AppState.relationships);

    // Always re-render the friends list if it's currently being displayed
    // or to ensure it's ready when the user switches to it
    window.renderFriendsList();

    // Show appropriate toast messages
    if (data.status === 'pending_incoming') {
        window.showToast(`New friend request from ${data.username || 'a user'}!`, 'info');
    } else if (data.status === 'friend') {
        window.showToast(`You are now friends with ${data.username || 'a user'}!`, 'success');
    } else if (data.status === 'pending_outgoing') {
        window.showToast(`Friend request sent to ${data.username || 'a user'}.`, 'success');
    }
}

/**
 * Handle relationship remove event
 * @param {Object} data - Event data
 */
export function handleRelationshipRemove(data) {
    // Handle both string and number user_id comparisons
    const userId = String(data.user_id);
    AppState.relationships = AppState.relationships.filter(r => String(r.user_id) !== userId);

    // Cache updated relationships
    cacheRelationships(AppState.relationships);

    window.renderFriendsList();
}

/**
 * Handle presence update event
 * @param {Object} data - Event data
 */
export function handlePresenceUpdate(data) {
    // Handle both string and number user_id comparisons
    const userId = String(data.user_id);
    const expiresAt = Number(data.custom_status_expires_at) || 0;
    const presenceData = {
        status: data.status,
        custom_status: data.custom_status,
        custom_emoji: data.custom_emoji,
        custom_status_expires_at: expiresAt > 0 ? expiresAt : null
    };

    // A custom status may expire while it is on screen. Schedule exactly one
    // timer per user (a newer event replaces it) and clear the displayed
    // status in place when it fires; an event without an expiry (including a
    // cleared status) cancels any pending timer.
    if (expiresAt > 0) {
        schedulePresenceExpiry(userId, expiresAt, () => {
            const rel = AppState.relationships.find(r => String(r.user_id) === userId);
            handlePresenceUpdate({
                user_id: data.user_id,
                status: rel?.presence?.status || data.status,
                custom_status: null,
                custom_emoji: null
            });
            if (typeof window.renderFriendsList === 'function') {
                window.renderFriendsList();
            }
            if (typeof renderMembersList === 'function' && AppState.currentServer?.id) {
                renderMembersList(AppState.currentServer.id);
            }
        });
    } else {
        clearPresenceExpiry(userId);
    }

    // Update in relationships array
    const rel = AppState.relationships.find(r => String(r.user_id) === userId);
    if (rel) {
        rel.presence = presenceData;
    }

    // Update current user status display if it's our own presence
    if (userId === String(AppState.currentUser?.id)) {
        setUserPanelStatus(formatStatusText(data.status, data.custom_status, data.custom_emoji));
        // Update user panel presence dot. Presence is peer-controlled, so
        // whitelist it before it becomes a CSS class name.
        const userPanelDot = document.querySelector('#user-panel .presence-dot');
        if (userPanelDot) {
            userPanelDot.className = `presence-dot ${safePresence(data.status)}`;
        }
        // Update user presence dot in header
        const userPresenceDot = document.getElementById('user-presence-dot');
        if (userPresenceDot) {
            userPresenceDot.className = `presence-dot ${safePresence(data.status)}`;
        }
    }

    // Update friend item in the friends list (always update, even when viewing server)
    const friendItem = document.querySelector(`.friend-item[data-user-id="${escapeCssSelector(data.user_id)}"]`);
    if (friendItem) {
        const statusEl = friendItem.querySelector('.friend-status');
        if (statusEl && !statusEl.textContent.includes('request')) {
            statusEl.textContent = formatStatusText(data.status, data.custom_status, data.custom_emoji);
        }
        const presenceDot = friendItem.querySelector('.presence-dot');
        if (presenceDot) {
            presenceDot.className = `presence-dot ${safePresence(data.status)}`;
            setFriendPresenceDotAccessibleName(presenceDot, data.status);
        }
    }

    // Update member list in all cached servers
    for (const serverId in AppState.members) {
        const members = AppState.members[serverId];
        if (members) {
            const member = members.find(m => String(m.user_id || m.id) === userId);
            if (member) {
                const oldStatus = member.presence?.status;
                member.presence = presenceData;

                // Check if status category changed
                const wasOnline = oldStatus === 'online' || oldStatus === 'idle' || oldStatus === 'dnd';
                const isOnline = data.status === 'online' || data.status === 'idle' || data.status === 'dnd';

                if (AppState.currentServer?.id === serverId) {
                    if (wasOnline !== isOnline) {
                        // Status category changed, need to re-render to move between sections
                        if (typeof renderMembersList === 'function') renderMembersList(serverId);
                    } else {
                        // Just update the presence dot in place
                        updateMemberPresenceInPlace(userId, data.status);
                    }
                }
            } else if (String(serverId) === String(AppState.currentServer?.id)) {
                // Member not in cache but we're viewing this server - reload members
                // This can happen if presence update arrives before members are loaded
                if (typeof loadMembers === 'function') {
                    loadMembers(serverId);
                }
            }
        }
    }
}

/**
 * Refresh a member-row presence dot in place.
 *
 * The dot is painted as `role="img"` with an accessible name derived from the
 * allowlisted presence class, but the in-place presence paths used to rewrite
 * only `className`. The retained node then kept announcing its old name (e.g.
 * "Online" after the member went Away or Busy) until the whole row was
 * rebuilt. Keep the visual class and the announced name in one place so they
 * cannot drift again; both values derive from the same whitelisted token.
 * @param {Element|null} presenceDot
 * @param {unknown} status - Presence status (peer-controlled)
 */
function syncMemberPresenceDot(presenceDot, status) {
    if (!presenceDot) return;
    const presence = normalizePresenceStatus(status);
    presenceDot.className = `presence-dot ${presence}`;
    // Keep the row-level offline class (members.css keys the avatar/name
    // recede on it instead of `:has(.presence-dot.offline)`) in step with
    // the dot, derived from the same whitelisted token. Guarded: some
    // callers/tests hand us dot-like objects without closest().
    const memberItem = typeof presenceDot.closest === 'function'
        ? presenceDot.closest('.member-item')
        : null;
    if (memberItem && memberItem.classList) {
        memberItem.classList.toggle('is-offline', presence === 'offline');
    }
    if (presenceDot.getAttribute('role') !== 'img') {
        presenceDot.setAttribute('role', 'img');
    }
    const label = presenceDotLabel(presence);
    if (presenceDot.getAttribute('aria-label') !== label) {
        presenceDot.setAttribute('aria-label', label);
    }
}

/**
 * Update member presence dot in place without re-rendering the entire list
 * @param {string|number} userId - User ID
 * @param {string} status - Presence status
 */
export function updateMemberPresenceInPlace(userId, status) {
    const memberItem = document.querySelector(`.member-item[data-user-id="${escapeCssSelector(userId)}"]`);
    if (memberItem) {
        syncMemberPresenceDot(memberItem.querySelector('.presence-dot'), status);
    }
}

/**
 * Format status text for display
 *
 * A custom status is a text + at most one emoji pair. The emoji is rendered
 * beside the text (and beside the presence label for an emoji-only status),
 * so every caller that shows a status line shows the same thing. Emoji come
 * from the server/peers: they are only ever interpolated as text, and a
 * non-string or blank value is ignored rather than stringified.
 * @param {string} status - Presence status
 * @param {string|null} customStatus - Custom status text
 * @param {string|null} customEmoji - Custom status emoji
 * @returns {string} Formatted status text
 */
export function formatStatusText(status, customStatus = null, customEmoji = null) {
    let label;
    if (customStatus) {
        label = customStatus;
    } else {
        switch (status) {
            case 'online': label = 'Online'; break;
            case 'idle': label = 'Away'; break;
            case 'dnd': label = 'Busy'; break;
            case 'invisible': label = 'Invisible'; break;
            default: label = 'Offline';
        }
    }
    const emoji = typeof customEmoji === 'string' ? customEmoji.trim() : '';
    return emoji ? `${emoji} ${label}` : label;
}

/**
 * Update friend presence indicator in the UI
 * Called from websocket when PRESENCE_UPDATE is received
 * Note: This is a lightweight update for just the status dot
 * @param {string|number} userId - User ID
 * @param {string} status - Presence status
 */
export function updateFriendPresence(userId, status) {
    const userIdStr = String(userId);

    // Update in relationships array
    const rel = AppState.relationships.find(r => String(r.user_id) === userIdStr);
    if (rel) {
        if (!rel.presence) rel.presence = {};
        rel.presence.status = status;
    }

    // Update friend item presence dot
    const friendItem = document.querySelector(`.friend-item[data-user-id="${escapeCssSelector(userId)}"]`);
    if (friendItem) {
        const presenceDot = friendItem.querySelector('.presence-dot');
        if (presenceDot) {
            presenceDot.className = `presence-dot ${safePresence(status)}`;
            setFriendPresenceDotAccessibleName(presenceDot, status);
        }
    }

    // Update member item presence dot
    const memberItem = document.querySelector(`.member-item[data-user-id="${escapeCssSelector(userId)}"]`);
    if (memberItem) {
        syncMemberPresenceDot(memberItem.querySelector('.presence-dot'), status);
    }
}

// Import dependencies (external modules are exposed as window globals)
import { safePresence } from '../lists/render-safety.js';
import { setFriendPresenceDotAccessibleName } from '../lists/presence-dot-accessible-name.js';
import { normalizePresenceStatus, presenceDotLabel } from '../../ui/member-render-safety.js';