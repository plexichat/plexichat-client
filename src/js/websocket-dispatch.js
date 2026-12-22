/**
 * Gateway DISPATCH event handlers.
 *
 * Split out of websocket.js to keep each module under a manageable
 * size. websocket.js (the facade) delegates DISPATCH events here; the
 * public contract is unchanged -- window.WebSocketManager and
 * window.WS_OPCODES remain the only integration surface, and this
 * module is loaded through the existing `import './websocket'` path.
 *
 * All helpers referenced below (handleNewMessage, showToast,
 * LiveUpdate, NotificationManager, ...) are window globals registered by
 * their own modules. Escaping/CSS-selector helpers are imported statically
 * from ui/sanitize.js instead: the `window.escapeHtml`,
 * `window.escapeAttribute` and `window.escapeCssSelector` bridges are plain
 * writable globals that any page script (or DOM clobbering of a named
 * element) can replace with a no-op. Routing gateway-controlled payloads
 * through those bridges turned the innerHTML sinks below into stored XSS.
 */
import { escapeHtml, escapeAttribute, escapeCssSelector } from './ui/sanitize.js';
import { isBlockedUserId, formatStatusText } from './friends/events/index.js';
import { setUserPanelStatus } from './ui/user-panel-status.js';

// Payload fields below are interpolated into an HTML attribute. Escape with
// the statically imported escaper, never a mutable window bridge. A hostile
// `message_id` could otherwise break out of a `data-*` attribute and inject
// markup (or, with a clobbered bridge, be emitted completely unescaped).
function escapeGatewayAttr(value) {
    return escapeAttribute(value == null ? '' : String(value));
}

// Gateway presence status (READY.user.presence.status and PRESENCE_UPDATE.status)
// is server-controlled and is interpolated into the user-panel `className`
// below. A crafted value such as "online hidden admin-badge" injected arbitrary
// CSS classes (UI redressing / hiding security-relevant UI). Whitelist the
// tokens the client actually styles; anything unknown degrades to "offline",
// the same fallback members.js uses for server presence.
const PRESENCE_CLASS_TOKENS = new Set(['online', 'idle', 'dnd', 'invisible', 'offline']);
function safePresenceClass(status) {
    return PRESENCE_CLASS_TOKENS.has(status) ? status : 'offline';
}

/**
 * Apply a gateway NOTIFICATION_UPDATE `{all_read: true}` to the rows it
 * actually covers.
 *
 * The server scopes this event to the surface it cleared: a channel ack (or
 * bulk ack) sends `{channel_id}`, "mark server read" sends `{server_id}`, a
 * thread read sends `{thread_id}`, and only a global read-all sends no scope.
 * The handler used to treat every one of them as global and marked the whole
 * feed read, so acknowledging one channel wiped the bell badge and every other
 * channel's mention row until the next load brought them back (the badge
 * jumped down and back up, and the rows disagreed with the server's
 * `total_unread`).
 *
 * Returns the number of local rows cleared. Notification rows only persist the
 * fields the feed response carries, so the scope is resolved from
 * `channel_id`/`server_id`/`thread_id` when present and from the notification
 * link otherwise. A scoped event that matches nothing local leaves the badge
 * alone: the server-authoritative total is owned by `loadNotifications()`.
 */
function applyNotificationAllRead(notificationManager, data = {}) {
    const scope = data && typeof data === 'object' ? data : {};
    const channelId = scope.channel_id != null ? String(scope.channel_id) : null;
    const serverId = scope.server_id != null ? String(scope.server_id) : null;
    const threadId = scope.thread_id != null ? String(scope.thread_id) : null;
    const globalRead = !channelId && !serverId && !threadId;

    const channelOf = (notif) => {
        if (notif.channel_id != null) return String(notif.channel_id);
        if (typeof notificationManager._channelFromLink !== 'function') return null;
        const derived = notificationManager._channelFromLink(notif.link);
        return derived == null ? null : String(derived);
    };
    const serverOf = (notif, channel) => {
        if (notif.server_id != null) return String(notif.server_id);
        // The feed link is `/channels/{server_id}/{channel_id}/{message_id}`
        // for guild traffic and `/channels/@me/{conversation_id}/{...}` for
        // DMs, which belong to no server.
        const parts = String(notif.link || '').split('/').filter(Boolean);
        if (parts.length >= 3 && parts[0] === 'channels' && parts[1] !== '@me') {
            return String(parts[1]);
        }
        if (channel != null && typeof AppState !== 'undefined' && AppState && AppState.channels) {
            for (const sid of Object.keys(AppState.channels)) {
                const list = AppState.channels[sid];
                if (Array.isArray(list) && list.some((ch) => String(ch?.id) === String(channel))) {
                    return String(sid);
                }
            }
        }
        return null;
    };

    let cleared = 0;
    const rows = Array.isArray(notificationManager.notifications) ? notificationManager.notifications : [];
    for (const notif of rows) {
        if (!notif || notif.read) continue;
        const channel = channelOf(notif);
        const matches = globalRead
            || (channelId !== null && channel === channelId)
            || (serverId !== null && serverOf(notif, channel) === serverId)
            || (threadId !== null && notif.thread_id != null && String(notif.thread_id) === threadId);
        if (!matches) continue;
        notif.read = true;
        cleared += 1;
    }
    if (!globalRead && cleared === 0) return 0;

    // The badge can be larger than the local page (server `total_unread`):
    // a scoped read removes exactly the rows it covered, while a global
    // read-all zeroes it.
    notificationManager.unreadCount = globalRead
        ? 0
        : Math.max(0, Number(notificationManager.unreadCount || 0) - cleared);
    notificationManager._saveLocal();
    notificationManager.updateBadge();
    notificationManager.renderNotifications();
    return cleared;
}

/**
 * Route a gateway DISPATCH event to its client-side handler.
 * @param {object} manager - window.WebSocketManager instance
 * @param {string} eventType - DISPATCH event type, e.g. "MESSAGE_CREATE"
 * @param {object} data - Event payload
 */
export function handleGatewayDispatch(manager, eventType, data) {
    // A malformed DISPATCH frame can omit `d` or carry a non-object payload.
    // Without this guard the first `data.<field>` deref throws, and onMessage's
    // catch silently aborts the rest of the frame (dropping the event).
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
    switch (eventType) {
        case 'READY': {
            // The dedup floor is owned by the ingress (websocket.js): it is
            // cleared before READY is evaluated and pinned to *READY's own*
            // frame sequence there. Do NOT re-adopt `manager.lastSequence`
            // here. After a re-identify an unsequenced/malformed READY leaves
            // the previous session's high-water mark in `lastSequence`;
            // adopting it would pin the floor above every event of the fresh
            // session and freeze the client until the old cursor is passed.
            manager.sessionId = data.session_id;
            if (data.user) {
                AppState.currentUser = data.user;
                updateUserPanel();
            }
            // Update the user panel status display based on server-provided data or local fallback
            // Storage can be refused (private mode, policy). A throw here aborted
            // the rest of the READY dispatch, so read the fallback defensively.
            let savedStatus = 'online';
            try {
                savedStatus = localStorage.getItem('plexichat-connected-status') || 'online';
            } catch {
                // Keep the online default.
            }
            const status = data.user?.presence?.status || savedStatus;
            const displayStatus = status === 'invisible' ? 'offline' : status;

            const statusDisplay = document.getElementById('status-display');
            const presenceDot = document.getElementById('user-presence-dot');
            if (statusDisplay) {
                setUserPanelStatus(typeof window.formatUserStatus === 'function' ? window.formatUserStatus(displayStatus) : (displayStatus.charAt(0).toUpperCase() + displayStatus.slice(1)));
            }
            if (presenceDot) {
                presenceDot.className = `presence-dot ${safePresenceClass(displayStatus)}`;
            }

            AppState.currentUserStatus = status;
            // A fresh session (initial connect or full re-identify after a
            // reconnect) also drops server-side Sum subscriptions; re-pin
            // any that an open workspace still holds.
            if (typeof window.SumRealtime !== 'undefined' &&
                typeof window.SumRealtime.resubscribeAll === 'function') {
                window.SumRealtime.resubscribeAll();
            }
            break;
        }

        case 'RESUMED': {
            // A resumed session is a fresh connection: re-establish any
            // active PlexiSum workbook subscriptions that the server
            // dropped when the previous connection closed.
            if (typeof window.SumRealtime !== 'undefined' &&
                typeof window.SumRealtime.resubscribeAll === 'function') {
                window.SumRealtime.resubscribeAll();
            }
            break;
        }

        case 'MESSAGE_CREATE': {
            handleNewMessage(data);
            // Mark server activity indicator. server_id is the canonical
            // scope key; guild_id is a legacy alias some payloads carry.
            const messageServerId = data.server_id ?? data.guild_id;
            if (messageServerId && typeof markServerActivity === 'function') {
                // Only mark if not the current channel/server
                const isCurrentChannel = AppState.currentChannel && String(AppState.currentChannel.id) === String(data.channel_id);
                if (!isCurrentChannel) {
                    markServerActivity(messageServerId, true);
                }
            }
            // Notification eligibility is decided server-side and arrives as
            // NOTIFICATION_CREATE. Ordinary messages must not also create a
            // local notification, or unread badges count the same message
            // twice and ignore server mute/mention policy.
            break;
        }

        case 'MESSAGE_UPDATE':
            handleMessageUpdate(data);
            break;

        case 'POLL_UPDATE':
            // Another viewer voted / changed a vote / the poll closed.
            // Refetch results with our own credentials and update counts.
            if (window.MessageState && typeof window.MessageState.handlePollUpdate === 'function') {
                window.MessageState.handlePollUpdate(data);
            }
            break;

        case 'MESSAGE_DELETE':
            handleMessageDelete(data, {
                onMessageDeleteRender: (data) => {
                    const activeChannelId = AppState.currentChannel?.id;
                    const eventChannelId = data.channel_id;
                    if (activeChannelId && (String(activeChannelId) === String(eventChannelId) || !eventChannelId)) {
                        const msgId = data.id || data.message_id;
                        const el = document.querySelector(`[data-message-id="${escapeCssSelector(msgId)}"]`);
                        if (el) el.remove();
                    }
                }
            });
            break;

        case 'RATCHET_UPDATE': {
            // The server sends `conversation_id`; older clients expected
            // `channel_id`. Accept both so key caches are always cleared.
            const ratchetChannelId = data && (data.conversation_id !== undefined ? data.conversation_id : data.channel_id);
            if (ratchetChannelId !== undefined && ratchetChannelId !== null) {
                try {
                    if (typeof window.invalidateChannelRatchet === 'function') {
                        // Preferred path: evicts both the module cache and the
                        // live PlexiRatchet instance's in-memory intervals.
                        window.invalidateChannelRatchet(ratchetChannelId);
                    } else {
                        // Fallback for load order before features/ratchet.js runs.
                        if (window.RatchetIntervalCache && typeof window.RatchetIntervalCache.delete === 'function') {
                            window.RatchetIntervalCache.delete(ratchetChannelId);
                        }
                        const inst = window.__plexiRatchetInstance;
                        if (inst && typeof inst.invalidate === 'function') {
                            inst.invalidate(ratchetChannelId);
                        }
                    }
                } catch (err) {
                    void err;
                }
            }
            break;
        }

        case 'MESSAGE_ACK':
            if (window.MessageState && typeof window.MessageState.handleMessageAck === 'function') {
                window.MessageState.handleMessageAck(data);
            }
            break;

        case 'MESSAGE_REACTION_ADD': {
            if (window.MessageState && typeof window.MessageState.handleReactionAdd === 'function') {
                window.MessageState.handleReactionAdd(data, (messageOrId) => {
                    const channelId = typeof messageOrId === 'object' ? messageOrId.channel_id : messageOrId;
                    if (typeof window.renderMessages === 'function' && String(AppState.currentChannel?.id) === String(channelId)) {
                        window.renderMessages(channelId);
                    }
                });
            }
            break;
        }

        case 'MESSAGE_REACTION_REMOVE': {
            if (window.MessageState && typeof window.MessageState.handleReactionRemove === 'function') {
                window.MessageState.handleReactionRemove(data, (messageOrId) => {
                    const channelId = typeof messageOrId === 'object' ? messageOrId.channel_id : messageOrId;
                    if (typeof window.renderMessages === 'function' && String(AppState.currentChannel?.id) === String(channelId)) {
                        window.renderMessages(channelId);
                    }
                });
            }
            break;
        }

        case 'MESSAGE_REACTION_REMOVE_EMOJI': {
            // Moderator cleared every reaction of one emoji on a message.
            // Delegate to LiveUpdate (whose handleReactionRemoveEmoji also
            // drives MessageState + re-render and notifies subscribers);
            // fall back to direct MessageState handling if it is absent.
            if (window.LiveUpdate && typeof window.LiveUpdate.handleGateway === 'function') {
                window.LiveUpdate.handleGateway(eventType, data);
            } else if (window.MessageState && typeof window.MessageState.handleReactionRemoveEmoji === 'function') {
                window.MessageState.handleReactionRemoveEmoji(data, (messageOrId) => {
                    const channelId = typeof messageOrId === 'object' ? messageOrId.channel_id : messageOrId;
                    if (typeof window.renderMessages === 'function' && String(AppState.currentChannel?.id) === String(channelId)) {
                        window.renderMessages(channelId);
                    }
                });
            }
            break;
        }

        case 'MESSAGE_BOOKMARK_ADD': {
            // Live-update the bookmarks modal if it's open
            const bmModal = document.getElementById('bookmarks-modal');
            if (bmModal && !bmModal.classList.contains('hidden')) {
                const list = bmModal.querySelector('#bookmarks-list');
                if (list) {
                    const empty = list.querySelector('.feature-empty');
                    if (empty) empty.remove();
                    // Compare dataset values directly instead of interpolating
                    // a server-supplied id into a CSS selector, where quotes or
                    // brackets could inject a second selector.
                    const bookmarkId = data.bookmark_id == null ? '' : String(data.bookmark_id);
                    const exists = Array.prototype.some.call(
                        list.querySelectorAll('.feature-list-item'),
                        (row) => row.dataset.bookmarkId === bookmarkId,
                    );
                    if (!exists && data.message_id) {
                        const item = document.createElement('div');
                        item.className = 'feature-list-item';
                        item.dataset.bookmarkId = bookmarkId;
                        item.innerHTML = `
                            <div class="feature-item-icon"><i class="ph ph-bookmark"></i></div>
                            <div class="feature-item-content">
                                <div class="feature-item-title">${escapeHtml(data.label || (data.message_content || '').substring(0, 80) || 'Bookmarked message')}</div>
                                <div class="feature-item-preview">${escapeHtml((data.message_content || '').substring(0, 120))}</div>
                                <div class="feature-item-meta">${typeof formatTimestamp === 'function' ? formatTimestamp(data.created_at) : ''}</div>
                            </div>
                            <button class="icon-btn feature-item-remove" data-bookmark-msg-id="${escapeGatewayAttr(data.message_id)}" title="Remove bookmark" aria-label="Remove bookmark">&times;</button>
                        `;
                        const removeBtn = item.querySelector('.feature-item-remove');
                        if (removeBtn && typeof PlexiAPI !== 'undefined') {
                            removeBtn.addEventListener('click', async (e) => {
                                // This gateway-appended row has its own listener; it is not
                                // the delegated handler in features/bookmarks.js. Collapse
                                // repeat clicks while the DELETE is in flight, otherwise a
                                // double click fires two writes for one bookmark.
                                if (removeBtn.disabled) return;
                                e.stopPropagation();
                                const msgId = removeBtn.dataset.bookmarkMsgId;
                                removeBtn.disabled = true;
                                removeBtn.setAttribute('aria-busy', 'true');
                                try {
                                    const res = await PlexiAPI.removeBookmark(msgId);
                                    if (!res.error) {
                                        item.remove();
                                        if (typeof showToast === 'function') window.showToast('Bookmark removed', 'success');
                                    } else if (typeof showToast === 'function') {
                                        window.showToast('Failed to remove bookmark', 'error');
                                    }
                                } catch (err) {
                                    // PlexiAPI.request throws on a fetch failure; it only
                                    // resolves with `{error}` for HTTP responses. Without
                                    // this catch a refused live-row DELETE had no toast at
                                    // all and surfaced as an unhandled rejection.
                                    if (typeof showToast === 'function') {
                                        window.showToast('Failed to remove bookmark: ' + (err?.message || 'network error'), 'error');
                                    }
                                } finally {
                                    removeBtn.disabled = false;
                                    removeBtn.removeAttribute('aria-busy');
                                }
                            });
                        }
                        list.appendChild(item);
                    }
                }
            }
            break;
        }

        case 'MESSAGE_BOOKMARK_REMOVE': {
            const bmModal2 = document.getElementById('bookmarks-modal');
            if (bmModal2 && !bmModal2.classList.contains('hidden')) {
                const list2 = bmModal2.querySelector('#bookmarks-list');
                if (list2) {
                    // Remove by message_id (bookmarks are keyed by message_id in the route)
                    const items = list2.querySelectorAll('.feature-item-remove');
                    items.forEach(btn => {
                        if (String(btn.dataset.bookmarkMsgId) === String(data.message_id)) {
                            btn.closest('.feature-list-item')?.remove();
                        }
                    });
                    // If list is now empty, show the empty state
                    if (list2.children.length === 0) {
                        list2.innerHTML = '<div class="feature-empty">No bookmarks yet. Right-click a message to bookmark it.</div>';
                    }
                }
            }
            break;
        }

        case 'GUILD_CREATE':
            handleServerCreate(data);
            break;

        case 'GUILD_UPDATE':
            handleServerUpdate(data);
            break;

        case 'GUILD_DELETE':
            handleServerDelete(data);
            break;

        case 'CHANNEL_CREATE':
            handleChannelCreate(data);
            break;

        case 'CHANNEL_UPDATE':
            handleChannelUpdate(data);
            break;

        case 'CHANNEL_DELETE':
            handleChannelDelete(data);
            break;

        case 'GUILD_EMOJIS_UPDATE':
            if (window.EmojiPicker && typeof window.EmojiPicker.updateServerEmojis === 'function') {
                window.EmojiPicker.updateServerEmojis(data.guild_id, data.emojis);
            }
            break;

        case 'GUILD_STICKERS_UPDATE':
            if (window.StickerPicker && typeof window.StickerPicker.loadServerStickers === 'function') {
                window.StickerPicker.currentServerId = null; // Force refresh
                window.StickerPicker.loadServerStickers(data.guild_id);
            }
            break;

        case 'GUILD_MEMBER_ADD':
            handleMemberAdd(data);
            break;

        case 'GUILD_MEMBER_UPDATE':
            handleMemberUpdate(data);
            break;

        case 'GUILD_MEMBER_REMOVE':
            handleMemberRemove(data);
            break;

        case 'GUILD_MEMBERS_CHUNK':
            if (typeof handleMembersChunk === 'function') {
                handleMembersChunk(data);
            }
            break;

        case 'PRESENCE_UPDATE':
            handlePresenceUpdate(data);
            // Update own status display if it's our presence (compare as strings)
            if (String(data.user_id) === String(AppState.currentUser?.id)) {
                const statusDisplay = document.getElementById('status-display');
                const presenceDot = document.getElementById('user-presence-dot');
                if (statusDisplay) {
                    // An event carrying an already-past expiry must not
                    // render the stale custom status even once. Emoji rides
                    // the same status, so it is dropped by the same check and
                    // formatted identically to the friends/events handler.
                    const expiresAt = Number(data.custom_status_expires_at) || 0;
                    const expired = expiresAt > 0 && expiresAt <= Date.now();
                    setUserPanelStatus(formatStatusText(
                        data.status,
                        expired ? null : data.custom_status,
                        expired ? null : data.custom_emoji,
                    ));
                }
                if (presenceDot) {
                    presenceDot.className = `presence-dot ${safePresenceClass(data.status)}`;
                }
            }
            // Update friend list presence indicators
            if (typeof updateFriendPresence === 'function') {
                updateFriendPresence(data.user_id, data.status);
            }
            break;

        case 'TYPING_START':
            handleTypingStart(data);
            break;

        case 'TYPING_STOP':
            handleTypingStop(data);
            break;

        case 'RELATIONSHIP_ADD':
            handleRelationshipAdd(data);
            // A blocked id is a privacy boundary owned by the user, not by the
            // server. A forged/relayed pending_incoming frame for a blocked
            // actor must not produce a friend-request notification even if a
            // relayer keeps replaying it. Check the same local block list the
            // relationship handler uses, after that handler has applied the
            // event (a fresh 'blocked' add must be honoured immediately).
            if (data.status === 'pending_incoming' &&
                !isBlockedUserId(data.user_id) &&
                typeof NotificationManager !== 'undefined') {
                NotificationManager.onFriendRequest(data);
            }
            break;

        case 'RELATIONSHIP_REMOVE':
            handleRelationshipRemove(data);
            break;

        case 'VOICE_STATE_UPDATE':
            if (typeof VoiceManager !== 'undefined') {
                VoiceManager.handleVoiceStateUpdate(data);
            }
            break;

        case 'VOICE_SERVER_UPDATE':
            // Voice server info received after connecting to voice channel
            if (typeof VoiceManager !== 'undefined') {
                VoiceManager.handleVoiceServerUpdate(data);
            }
            break;

        case 'INTERACTION_CREATE':
            if (typeof BotInteractionHandler !== 'undefined') {
                BotInteractionHandler.handleInteraction(data.d || data);
            }
            break;

        case 'INTERACTION_RESPONSE':
            if (typeof BotInteractionHandler !== 'undefined') {
                BotInteractionHandler.handleResponse(data.d || data);
            }
            break;

        case 'SECURITY_LOGOUT':
            manager.handleSecurityLogout(data);
            break;

        case 'NOTIFICATION_CREATE':
            if (typeof NotificationManager !== 'undefined') {
                // The server is authoritative for notification eligibility
                // (mentions, roles, @everyone/@here, mutes, and permissions).
                // Do not refetch and synthesize a second local notification;
                // add the event directly using its stable server ID.
                NotificationManager.addServerNotification(data);
            }
            break;

        case 'NOTIFICATION_UPDATE':
            if (typeof NotificationManager !== 'undefined') {
                if (data.all_read) {
                    // The event may be scoped to one channel, server or
                    // thread; only a scope-less payload means "everything".
                    // Persisting inside the helper keeps the read flag across
                    // the next load (loadNotifications() keeps the stored
                    // entry for an id it already has).
                    applyNotificationAllRead(NotificationManager, data);
                } else if (data.id) {
                    // The server emits the RAW notification id, while stored
                    // entries are namespaced `srv-<id>` — normalize both sides
                    // before matching, otherwise single-item read updates can
                    // never land and the badge never decrements cross-tab.
                    const updateId =
                        'srv-' + String(data.id).replace(/^srv-/, '');
                    const notif = NotificationManager.notifications.find(
                        (n) => String(n.id) === String(updateId)
                    );
                    if (notif && !notif.read && data.read) {
                        notif.read = true;
                        NotificationManager.unreadCount = Math.max(0, NotificationManager.unreadCount - 1);
                        NotificationManager._saveLocal();
                        NotificationManager.updateBadge();
                        NotificationManager.renderNotifications();
                    }
                }
            }
            break;

        case 'NOTIFICATION_DELETE':
            if (typeof NotificationManager !== 'undefined') {
                NotificationManager.loadNotifications();
            }
            break;

        // --- New gateway live-update events (routed to window.LiveUpdate).
        // WORKBOOK_UPDATE is emitted by the PlexiSum suite whenever a
        // workbook changes; without forwarding it here,
        // LiveUpdate.on('WORKBOOK_UPDATE') subscribers (workspace
        // refresh) never fire.
        case 'USER_UPDATE':
        case 'MESSAGE_DELETE_BULK':
        case 'MESSAGE_REACTION_REMOVE_ALL':
        case 'CHANNEL_PINS_UPDATE':
        case 'GUILD_ROLE_CREATE':
        case 'GUILD_ROLE_UPDATE':
        case 'GUILD_ROLE_DELETE':
        case 'GUILD_BAN_ADD':
        case 'GUILD_BAN_REMOVE':
        case 'INVITE_CREATE':
        case 'INVITE_DELETE':
        case 'WEBHOOKS_UPDATE':
        case 'THREAD_CREATE':
        case 'THREAD_UPDATE':
        case 'THREAD_DELETE':
        case 'SECURITY_ALERT':
        case 'WORKBOOK_UPDATE':
            if (window.LiveUpdate && typeof window.LiveUpdate.handleGateway === 'function') {
                window.LiveUpdate.handleGateway(eventType, data);
            }
            break;

        default:
            break;
    }
}
