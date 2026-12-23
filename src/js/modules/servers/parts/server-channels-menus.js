/**
 * Channel loading/selection, prefetch queue, context menus.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

import {
  deleteServer,
  leaveServer,
  openServerProfile,
} from './server-membership.js';

import {
  escapeCssSelector,
} from './server-join-ui.js';

import {
  updateUnreadUI,
} from './server-unread-create.js';
import { readStorage, readJsonStorage, writeStorage, removeStorage } from '../../../storage.js';
import { swapDraft } from '../../../app/composer-drafts.js';
import { swapAttachments } from '../../../app/attachments.js';
import { focusAfterChannelSwitch, isRailTrigger } from '../../../app/channel-switch-focus.js';
import { setStartupPressed } from '../../../app/startup-dm-aria.js';
import { applyChannelRovingTabindex } from './channel-roving-tabindex.js';
import { announceChannelSwitch, channelMentionCount } from '../../../app/channel-switch-announce.js';
import { syncViewTitle } from '../../../app/view-title.js';
import { recordView } from '../../../app/view-history.js';
import {
    COMPOSER_ACCESS,
    isDirectConversation,
    resolveComposerAccess,
} from '../../../app/composer-access.js';

const PREFETCH_QUEUE = [];
let _prefetchRunning = false;
// Monotonic token for the newest selectChannel() call. A channel not in
// AppState.channels is fetched with an await before the switch commits; rapid
// switching can start several of those concurrently, and without this the
// slowest response would repaint the outgoing channel (draft, title, URL)
// over the channel the user actually selected last.
let _selectionGeneration = 0;

async function _runPrefetchQueue() {
    if (_prefetchRunning) return;
    _prefetchRunning = true;
    while (PREFETCH_QUEUE.length > 0) {
        const cid = PREFETCH_QUEUE.shift();
        if (window._lastSelectedChannel && String(cid) === String(window._lastSelectedChannel)) continue;
        if (AppState.messages[cid]?.length > 0) continue;
        // Delegate to MessageState so the IndexedDB cache + freshness are warmed,
        // enabling instant render-from-cache on click.
        if (typeof MessageState !== 'undefined' && typeof MessageState.prefetchMessages === 'function') {
            try { await MessageState.prefetchMessages(cid); } catch { /* non-fatal */ }
        } else {
            try {
                const result = await PlexiAPI.getMessages(cid, 50);
                if (Array.isArray(result) && result.length > 0) {
                    result.sort((a, b) => a.created_at - b.created_at);
                    AppState.messages[cid] = result;
                }
            } catch { /* non-fatal */ }
        }
        await new Promise(r => { setTimeout(r, 300); });
    }
    _prefetchRunning = false;
}

function _queuePrefetch(channelIds) {
    for (const cid of channelIds) {
        if (!PREFETCH_QUEUE.includes(cid)) PREFETCH_QUEUE.push(cid);
    }
    _runPrefetchQueue();
}

async function selectChannel(channelId) {
    window._lastSelectedChannel = channelId;
    // Claim the newest selection. A slower getChannel() for an earlier click
    // must not commit after a later switch already painted its channel.
    const selectionGeneration = ++_selectionGeneration;
    // Capture the activating control before the rail is re-rendered.
    // Only an explicit rail click/key press hands focus to the
    // composer; deep links, popstate and auto-select must not.
    const fromChannelRail = isRailTrigger(document.activeElement);
    console.log('[selectChannel] Selecting channel:', channelId);
    document.querySelectorAll('.channel-item').forEach(el => el.classList.remove('active'));
    document.querySelector(`[data-channel-id="${escapeCssSelector(channelId)}"]`)?.classList.add('active');
    const channelRows = Array.from(document.querySelectorAll('.channel-item'));
    applyChannelRovingTabindex(channelRows,
        channelRows.findIndex((row) => String(row.dataset.channelId) === String(channelId)));
    
    const serverId = AppState.currentServer?.id;
    const channel = serverId ? AppState.channels[serverId]?.find(c => String(c.id) === String(channelId)) : null;
    
    // Clear typing state for previous channel and stop our own typing
    const prevChannelId = AppState.currentChannel?.id;
    if (prevChannelId && String(prevChannelId) !== String(channelId)) {
        window.MessageState?.clearTypingStateForChannel?.(prevChannelId);
        if (typeof stopTypingIndicator === 'function') {
            stopTypingIndicator();
        }
    }
    
    const oldChannelId = AppState.currentChannel?.id;

    // Capture the outgoing channel's composer text before the shared textarea
    // is repainted, and fetch the incoming channel's own draft. This is the
    // navigation seam: it also preserves programmatic value changes (formatting
    // toolbar, emoji picker, slash commands) that never emit an `input` event.
    const composerEl = document.getElementById('message-input');
    const incomingDraft = swapDraft(oldChannelId, composerEl?.value ?? '', channelId);
    // Attachments are composer state too: the queue is shared like the
    // textarea, so park the outgoing channel's files and restore the incoming
    // channel's. Otherwise a file picked in one conversation rides along and
    // the next send uploads it into another.
    swapAttachments(oldChannelId, channelId);

    if (!channel) {
        const result = await PlexiAPI.getChannel(channelId);
        // A newer selectChannel() landed while this fetch was in flight: it
        // already repainted the composer/title/URL for its channel, so this
        // continuation must not overwrite them with the abandoned one.
        if (selectionGeneration !== _selectionGeneration) return;
        if (result.error) {
            window.showToast('Failed to load channel', 'error');
            return;
        }
        AppState.currentChannel = result;
    } else {
        AppState.currentChannel = channel;
    }

    // Restore this channel's draft into the single shared textarea. A channel
    // with no saved draft gets an empty box, never the previous channel's text.
    // Drop any edit marker from the outgoing channel: otherwise sending here
    // could edit a message that belongs to the channel we just left.
    if (composerEl) {
      composerEl.value = incomingDraft;
      delete composerEl.dataset.editId;
      // Restoring a draft is a programmatic value change: no `input` event
      // fires, so ask the composer to re-measure its height for the new text.
      composerEl.dispatchEvent(new Event('composer:resize'));
    }
    AppState.editingMessage = null;
    // The shared textarea was just repainted with the incoming channel's
    // draft, so an open @mention popup still shows the outgoing channel's
    // roster and mentionStart against text that no longer exists here, and
    // an open slash popup still holds the outgoing channel's command list.
    // Dismiss both on a real channel change; their hide() also cancels any
    // pending debounced search / blur dismissal so nothing can reopen (or
    // close a freshly reopened popup) over the new channel's draft.
    //
    // The body-level emoji/sticker pickers and context menu need the same
    // dismissal, mirroring the channel-deletion, server-switch and
    // same-tab account-switch seams: they live outside the composer
    // container, a picker callback still writes into the shared textarea
    // just repainted with the incoming channel's draft, and context-menu
    // handlers still act on the outgoing channel's messages. Programmatic
    // switches (deep link, popstate, auto-select, notification/bookmark
    // navigation) never fire the document-click dismissal these popups
    // rely on, and a picker's hide() also cancels its pending lazy-chunk
    // show so nothing resurrects it here. Each hide is isolated so a
    // throwing popup cannot abort the switch.
    //
    // The thread drawer/pane are the same shape beyond pickers/menus: they
    // are overlays appended outside the repainted messages container, the
    // pane lists the outgoing channel's threads, and the drawer's reply
    // composer still posts to the outgoing channel's thread. Close both
    // via their window seam (no focus restore: this switch owns focus).
    if (String(oldChannelId ?? '') !== String(channelId)) {
        try { window.MentionAutocomplete?.hide(); } catch { /* mention popup unavailable */ }
        try { window.SlashCommands?.hide(); } catch { /* slash popup unavailable */ }
        try { window.EmojiPicker?.hide?.(); } catch { /* emoji picker unavailable */ }
        try { window.StickerPicker?.hide?.(); } catch { /* sticker picker unavailable */ }
        try { window.ContextMenu?.hide?.(); } catch { /* context menu unavailable */ }
        try { window.closeThreadPanels?.(); } catch { /* thread panels unavailable */ }
    }
    document.querySelector('.edit-indicator')?.remove();
    document.getElementById('message-form')?.classList.remove('editing');

    // Update message input status (check for timeout)
    updateMessageInputStatus();

    // Update focus on server for notification suppression (debounced)
    // ONLY if channel actually changed
    if (typeof PlexiAPI !== 'undefined' && AppState.currentChannel && String(oldChannelId) !== String(AppState.currentChannel.id)) {
        const focusData = {
            channel_id: String(AppState.currentChannel.id),
            server_id: String(AppState.currentServer?.id || 0)
        };
        // Use debounced sync helper
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('_focused_channel', JSON.stringify(focusData), 500);
        } else {
            PlexiAPI.setSetting('_focused_channel', JSON.stringify(focusData)).catch(() => {});
        }
    }
    
    // Track last DM for auto-open feature
    const channelType = AppState.currentChannel.channel_type;
    const serverIdForChannel = AppState.currentChannel.server_id;
    // CRITICAL: isDM must be true for any non-server channel to enable restoration
    const isDM = channelType === 'dm' || channelType === 'group_dm' || channelType === 'notes' || !serverIdForChannel || serverIdForChannel === '0';
    
    // Manage 'Set as startup' button
    const startupBtn = document.getElementById('set-startup-dm-btn');
    if (startupBtn) {
        if (isDM) {
            startupBtn.classList.remove('hidden');
            // Highlight if already set as startup
            const currentStartupId = readStorage('plexichat-fixed-dm-id');
            const currentBehavior = readStorage('plexichat-default-dm-behavior');
            if (currentBehavior === 'fixed' && String(currentStartupId) === String(channelId)) {
                startupBtn.classList.add('active');
                setStartupPressed(startupBtn, true);
                startupBtn.title = 'Current startup conversation';
            } else {
                startupBtn.classList.remove('active');
                setStartupPressed(startupBtn, false);
                startupBtn.title = 'Set as startup conversation';
            }
        } else {
            startupBtn.classList.add('hidden');
        }
    }

    if (isDM) {
        console.log('[selectChannel] Updating last_dm_id:', channelId);
        writeStorage('plexichat-last-dm', String(channelId));
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('last_dm_id', String(channelId));
        }
    }

    // Always store absolute last active channel regardless of type
    // This is used for universal restoration - UPDATE ON EVERY VIEW
    console.log('[selectChannel] Updating last_channel_id:', channelId);
    writeStorage('plexichat-last-channel-id', String(channelId));
    if (typeof syncSettingToCloud === 'function') {
        syncSettingToCloud('last_channel_id', String(channelId));
    }
    
    // Set title based on channel type
    const contentTitle = document.getElementById('content-title');
    const contentSubtitle = document.getElementById('content-subtitle');
    const mobileMembersBtn = document.getElementById('mobile-members-btn');
    if (contentTitle) {
        if (channelType === 'notes') {
            contentTitle.textContent = 'Personal Notes';
            if (contentSubtitle) contentSubtitle.textContent = 'Your private notes and reminders.';
            mobileMembersBtn?.classList.add('hidden');
                } else if (isDM) {
                    // For DMs, use the recipient's name from the channel object
                    // Use the newly populated recipient field from backend if available
                    const recipient = AppState.currentChannel.recipient || 
                                    (AppState.currentChannel.participants?.find(p => String(p.id || p.user_id) !== String(AppState.currentUser?.id)));
                    
                    // Fallback to name (which we just fixed on backend to be the username)
                    let displayName = recipient?.username || AppState.currentChannel.name || 'Direct Message';
                    
                    // Sanity check: if displayName is still just a long ID string or a path, fallback
                    const isID = /^\d+$/.test(displayName) && displayName.length > 15;
                    const isPath = typeof displayName === 'string' && (displayName.includes('/') || displayName.includes('\\') || displayName.includes('.py'));
                    
                    if (isID || isPath) {
                        if (recipient?.username) {
                            displayName = recipient.username;
                        } else {
                            displayName = 'Direct Message';
                        }
                    }
                    
                    // Set the final title
                    if (displayName === 'Direct Message') {
                        contentTitle.textContent = displayName;
                    } else {
                        contentTitle.textContent = '@' + displayName;
                    }
                    if (contentSubtitle) contentSubtitle.textContent = 'Private conversation';
                    mobileMembersBtn?.classList.add('hidden');
                }
         else {
            contentTitle.textContent = '#' + AppState.currentChannel.name;
            if (contentSubtitle) contentSubtitle.textContent = AppState.currentServer?.name || 'Server channel';
            mobileMembersBtn?.classList.remove('hidden');
        }
    }

    // Keep the tab/history title on the view the h1 now names. The unread
    // counter half is composed by server-unread-create.js.
    if (contentTitle) syncViewTitle(document);

    document.getElementById('welcome-screen')?.classList.add('hidden');
    document.getElementById('messages-list')?.classList.remove('hidden');
    document.getElementById('message-input-container')?.classList.remove('hidden');
    
    // Update URL. recordView() skips Back/Forward restoration, a channel
    // that is already on screen, and folds into a just-pushed server entry.
    const historyServer = serverId || (isDM ? 'home' : null);
    if (historyServer) {
        recordView({
            server: historyServer,
            channel: channelId,
            url: historyServer === 'home'
                ? `/app/dms/${channelId}`
                : `/app/servers/${historyServer}/channels/${channelId}`,
            sameView: oldChannelId != null && String(oldChannelId) === String(channelId),
        });
    }
    
    // Track recent DMs for eager prefetching
    if (isDM) {
        // A corrupt or older-format value must not take channel selection down
        // with it, so parse through the helper and reject a non-array.
        const storedRecents = readJsonStorage('plexichat-recent-dms', null, []);
        const history = Array.isArray(storedRecents) ? storedRecents : [];
        // Store the exact decimal string; a numeric id would round in JSON.
        const recent = [String(channelId), ...history.filter(id => String(id) !== String(channelId))].slice(0, 20);
        writeStorage('plexichat-recent-dms', JSON.stringify(recent));
    }

    // Load immediately so cached/prefetched channels paint instantly (no debounce).
    // loadMessages paints from the in-memory/IndexedDB cache first, then revalidates.
    loadMessages(channelId);
    // Eagerly prefetch the 5 most recent DMs in the background, debounced across
    // rapid switches so we don't queue prefetches for channels we skip past.
    if (window._selectChannelTimer) clearTimeout(window._selectChannelTimer);
    window._selectChannelTimer = setTimeout(() => {
        window._selectChannelTimer = null;
        const storedDMs = readJsonStorage('plexichat-recent-dms', null, []);
        const recentDMs = Array.isArray(storedDMs) ? storedDMs : [];
        const toPrefetch = recentDMs
            .filter(id => String(id) !== String(channelId))
            .slice(0, 5);
        _queuePrefetch(toPrefetch);
    }, 300);
    window.MobileManager?.updateActiveNav?.();

    // Keep the artifacts pane in sync with the active scope. Only refresh when
    // the pane is open to avoid unnecessary API traffic.
    if (typeof ArtifactsPane !== 'undefined' && ArtifactsPane.isOpen && ArtifactsPane.isOpen()) {
        ArtifactsPane.refresh();
    }

    // Mark messages as read when channel is selected (only for text channels, not voice)
    const channelTypeForAck = AppState.currentChannel?.channel_type;
    if (channelTypeForAck !== 'voice' && channelTypeForAck !== 'stage' && document.hasFocus()) {
        PlexiAPI.acknowledgeMessages(channelId).then(result => {
            // PlexiAPI resolves with {error} rather than throwing, so the
            // old catch-only handler never saw a refused ack -- and on
            // success it cleared nothing locally either: the badge only
            // went away if the gateway ack echo arrived and passed
            // MessageState.handleMessageAck's gates (messages already
            // loaded, read receipts enabled). Visiting a channel thus
            // left its unread badge (and the tab-title total) stale.
            // Mirror "Mark as Read" (channels.js): clear locally only
            // what the server actually cleared, for the still-current
            // channel only, and repaint via updateUnreadUI's sweep.
            if (result && result.error) {
                console.warn('Failed to acknowledge messages:', result.error);
                return;
            }
            if (String(AppState.currentChannel?.id) === String(channelId)) {
                delete AppState.unreadCounts[String(channelId)];
                updateUnreadUI();
            }
        }).catch(err => {
            console.warn('Failed to acknowledge messages:', err);
        });
    }

    // Assistive tech gets no feedback from the title/rail repaint alone.
    // Announce the new conversation plus its unread/mention state through
    // the persistent polite region, only for an actual channel change
    // (auto-select and deep-link replays must not re-say the same row).
    if (String(oldChannelId) !== String(AppState.currentChannel?.id)) {
        const notificationRows = (typeof NotificationManager !== 'undefined' &&
            Array.isArray(NotificationManager.notifications)) ? NotificationManager.notifications : [];
        announceChannelSwitch(
            contentTitle?.textContent || AppState.currentChannel?.name || 'Channel',
            {
                unreadCount: AppState.unreadCounts?.[channelId],
                mentionCount: channelMentionCount(channelId, notificationRows),
            },
            document,
        );
    }

    // The rail row we came from is re-rendered on selection; leaving
    // focus there drops it to <body>. Hand it to the composer (or the
    // conversation heading) for explicit rail activations only.
    focusAfterChannelSwitch(document, fromChannelRail);
}

function showServerContextMenu(e, server) {
    e.preventDefault();
    showServerMenu(e.clientX, e.clientY, server);
}

/**
 * Show server header dropdown menu (from channel header button)
 */
function showServerHeaderMenu(e, server) {
    e.stopPropagation();
    const anchor = e.currentTarget || e.target;
    const rect = anchor.getBoundingClientRect();
    showServerMenu(rect.left, rect.bottom + 4, server);
}

/**
 * Show Home (DMs) header menu
 */
function showHomeHeaderMenu(e) {
    e.stopPropagation();
    const anchor = e.currentTarget || e.target;
    const rect = anchor.getBoundingClientRect();
    showHomeMenu(rect.left, rect.bottom + 4);
}

/**
 * Show home menu at specified position
 */
function showHomeMenu(x, y) {
    const items = [
        { label: 'Add Friend', action: 'add-friend', handler: () => window.openModal('add-friend-modal') },
        { label: 'Create DM', action: 'create-dm', handler: () => window.openModal('add-friend-modal') },
        { separator: true },
        { label: 'Friends List', action: 'friends', handler: () => {
            window.selectServer('home');
            autoOpenLastChat(true);
        }},
        { label: 'User Settings', action: 'settings', handler: () => window.location.href = '/settings' }
    ];
    
    ContextMenu.show(x, y, items);
}

// Single pending timeout-countdown poll. updateMessageInputStatus also runs
// on member-list refreshes and channel switches, so arming a fresh 1s timer
// on every timed-out call stacked one perpetual timer chain per call: each
// chain kept re-rendering the notice and re-dispatching composer:status
// every second for the whole timeout. Only the first caller arms the poll;
// later calls just re-render, and leaving the timed-out state cancels it.
let timeoutPollTimer = null;

function scheduleTimeoutPoll() {
    if (timeoutPollTimer !== null) return;
    timeoutPollTimer = setTimeout(() => {
        timeoutPollTimer = null;
        updateMessageInputStatus();
    }, 1000);
}

function cancelTimeoutPoll() {
    if (timeoutPollTimer === null) return;
    clearTimeout(timeoutPollTimer);
    timeoutPollTimer = null;
}

/**
 * Update the message input area from the conversation's send state.
 *
 * The possible blocks are not interchangeable: a server timeout is temporary
 * and counts down, a missing `messages.send` grant is a hard denial with no
 * countdown, and "permissions not loaded yet" is neither -- hasPermission()
 * cannot tell it apart from a denial, so it must fail open and let the server
 * decide. The state decision lives in ../app/composer-access.js; this function
 * only renders it and publishes `composer:status` so the Send button cannot
 * submit a blocked draft.
 */
function updateMessageInputStatus() {
    const input = document.getElementById('message-input');
    const container = document.getElementById('message-input-container');
    if (!input || !container) return;

    const channel = AppState.currentChannel;
    const serverId = AppState.currentServer?.id;
    const members = (serverId && AppState.members?.[serverId]) || [];
    const myId = String(AppState.currentUser?.id);
    const myMember = members.find(m => String(m.user_id) === myId);

    const permissionsApply = Boolean(serverId) && !isDirectConversation(channel?.channel_type);
    // Only an own entry in the per-server map is a loaded permission set.
    const permissionsKnown = permissionsApply
        && Boolean(AppState.permissions)
        && Object.prototype.hasOwnProperty.call(AppState.permissions, serverId);
    const canSendMessages = typeof window.hasPermission === 'function' && serverId
        ? window.hasPermission(serverId, 'messages.send')
        : true;

    const access = resolveComposerAccess({
        hasChannel: Boolean(channel),
        channelName: channel?.name || '',
        isDM: isDirectConversation(channel?.channel_type),
        permissionsApply,
        permissionsKnown,
        canSendMessages,
        timeoutUntilMs: serverId ? (myMember?.timeout_until ?? null) : null,
        timeoutReason: myMember?.timeout_reason || '',
        nowMs: Date.now(),
    });

    input.disabled = access.disabled;
    input.placeholder = access.placeholder;

    container.classList.remove('timed-out', 'cannot-send');
    container.querySelector('.timeout-notice')?.remove();
    container.querySelector('.permission-notice')?.remove();

    if (access.kind === COMPOSER_ACCESS.TIMEOUT) {
        container.classList.add('timed-out');
        const notice = document.createElement('div');
        notice.className = 'timeout-notice';
        notice.textContent = access.noticeText;
        container.insertBefore(notice, input);
        // Re-check when the timeout may have expired.
        scheduleTimeoutPoll();
    } else if (access.kind === COMPOSER_ACCESS.NO_PERMISSION) {
        container.classList.add('cannot-send');
        const notice = document.createElement('div');
        notice.className = 'permission-notice';
        notice.id = 'composer-permission-notice';
        // Inserted once per channel switch, so the live region speaks it once.
        notice.setAttribute('role', 'status');
        notice.textContent = access.noticeText;
        container.insertBefore(notice, input);
    }

    // Any non-timeout state (expired, lifted, permission-only, ready) ends
    // the countdown: drop the pending poll instead of letting it fire once
    // more against a composer that is no longer blocked by a timeout.
    if (access.kind !== COMPOSER_ACCESS.TIMEOUT) cancelTimeoutPoll();

    input.dispatchEvent(new CustomEvent('composer:status', {
        bubbles: true,
        detail: { blocked: access.disabled, kind: access.kind },
    }));
}

/**
 * Show server menu at specified position
 */
function showServerMenu(x, y, server) {
    if (!server) {
        console.warn('[showServerMenu] Missing server context');
        return;
    }

    const serverObj = typeof server === 'object'
        ? server
        : AppState.servers.find(s => String(s.id) === String(server));
    if (!serverObj) {
        console.warn('[showServerMenu] Could not resolve server object:', server);
        return;
    }

    const isOwner = String(serverObj.owner_id) === String(AppState.currentUser?.id);
    const isAdmin =
        isOwner ||
        window.hasPermission(serverObj.id, 'server.manage') ||
        window.hasPermission(serverObj.id, 'administrator');
    // Channel creation server-side requires `channels.manage`, NOT
    // server.manage — gate the menu item on the same permission the
    // backend enforces or managers get a 403.
    const canManageChannels =
        isOwner ||
        window.hasPermission(serverObj.id, 'channels.manage') ||
        window.hasPermission(serverObj.id, 'administrator');

    const items = [
        { label: 'Invite People', action: 'invite', handler: () => window.createServerInvite(serverObj.id) },
    ];

    // Admin-only options
    if (isAdmin) {
        items.push({ separator: true });
        items.push({ label: 'Server Settings', action: 'settings', handler: () => window.openServerSettings(serverObj) });
    }
    if (canManageChannels) {
        if (!isAdmin) items.push({ separator: true });
        items.push({ label: 'Create Channel', action: 'create-channel', handler: () => window.openModal('create-channel-modal') });
    }
    
    // Non-admin: Show server profile option
    if (!isAdmin) {
        items.push({ separator: true });
        items.push({ label: 'Server Profile', action: 'profile', handler: () => openServerProfile(serverObj) });
    }
    
    items.push({ separator: true });
    items.push({ label: 'Mark All as Read', action: 'mark-all-read', handler: () => {
        PlexiAPI.markAllServerRead(serverObj.id).then(result => {
            if (result?.error) {
                if (typeof showToast === 'function') window.showToast('Failed to mark all as read: ' + (result.error.message || 'request failed'), 'error');
                return;
            }
            if (result.channels_marked > 0) {
                // Refresh unread counts
                PlexiAPI.getAllUnreadCounts().then(res => {
                    if (!res.error && res.unread_counts) {
                        AppState.unreadCounts = res.unread_counts;
                        updateUnreadUI();
                    }
                });
                if (typeof showToast === 'function') window.showToast(`Marked ${result.channels_marked} channels as read`, 'success');
            }
        }).catch(err => {
            console.warn('Failed to mark all read:', err);
            if (typeof showToast === 'function') window.showToast('Failed to mark all as read', 'error');
        });
    }});

    items.push({ separator: true });
    
    if (isOwner) {
        items.push({ label: 'Delete Server', action: 'delete', danger: true, handler: () => deleteServer(serverObj.id) });
    } else {
        items.push({ label: 'Leave Server', action: 'leave', danger: true, handler: () => leaveServer(serverObj.id) });
    }
    
    ContextMenu.show(x, y, items);
}

/**
 * Open server profile modal (for non-admins to see their profile in this server)
 */

// Expose to the classic-script callers (members.js and channels.js resolve
// this through the bare global when the timeouts change).
window.updateMessageInputStatus = updateMessageInputStatus;

export {
  PREFETCH_QUEUE,
  _prefetchRunning,
  _runPrefetchQueue,
  _queuePrefetch,
  selectChannel,
  showServerContextMenu,
  showServerHeaderMenu,
  showHomeHeaderMenu,
  showHomeMenu,
  updateMessageInputStatus,
  showServerMenu,
};
