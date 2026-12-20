import { applyChannelItemTabindex, channelItemTabIndex } from './channels-roving-tabindex.js';
import { readStorage, writeStorage, removeStorage } from '../../storage.js';
import { getUnreadBadgeHtml } from '../../unread-badge-memo.js';
import {
    bumpChannelStateVersion,
    emptyChannelBucket,
    getCachedChannelGroups,
} from './channels-list-memo.js';
// Server-provided category/channel names are untrusted. Use the static
// escaper, never the writable `window.escapeHtml` bridge: a clobbered bridge
// turns every rendered name into a stored-XSS sink.
import { escapeHtml } from '../../ui/sanitize.js';
import { createEmptyState } from '../../ui/empty-state.js';
import { setStartupPressed } from '../../app/startup-dm-aria.js';
/**
 * Channels Module
 * Channels rendering, category toggle, and category grouping logic.
 * Extracted from servers.js
 */

/** Escape CSS selector characters */
function escapeCssSelector(value) {
    const stringValue = String(value ?? '');
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(stringValue);
    }
    return stringValue
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
}

// Monotonic token for the newest channel load. A server switch (or an account
// switch that clears the sidebar) leaves getCachedChannels/getServerChannels
// requests in flight; only the newest one may paint into the shared
// #channel-list. This is a local request number, not cached user data, so it
// stays clean across same-tab account switches.
let channelsLoadGeneration = 0;

// Monotonic token for the newest selectChannel() call. A channel that is not
// in AppState.channels is fetched with an await before the switch commits;
// rapid switching starts several of those concurrently, and without this the
// slowest response would repaint the outgoing channel (draft, title, URL)
// over the channel the user actually selected last.
let channelSelectionGeneration = 0;

// A failed fetch is not an empty server. Failures are kept per server id so a
// switch can never paint another server's error panel or reuse its Retry.
const channelLoadFailed = new Set();

async function loadChannels(serverId, autoSelect = true) {
    const generation = ++channelsLoadGeneration;
    const key = String(serverId);
    // A plain server-id check is not enough: an A -> B -> A switch would let
    // the oldest response win when the id matches again, so require the
    // newest request as well. Clearing currentServer on an account switch
    // makes every in-flight request from the old account stale.
    const isCurrent = () =>
        generation === channelsLoadGeneration &&
        key === String(AppState.currentServer?.id);

    // Clear this server's stale failure before retrying and expose the
    // in-flight request to assistive tech.
    channelLoadFailed.delete(key);
    const list = document.getElementById('channel-list');
    list?.setAttribute?.('aria-busy', 'true');

    const cached = await getCachedChannels(serverId);
    if (!isCurrent()) return;
    if (cached.length > 0) {
        AppState.channels[serverId] = cached;
        bumpChannelStateVersion();
        renderChannelList(serverId);
    }

    const result = await PlexiAPI.getServerChannels(serverId);
    if (!isCurrent()) return;
    if (result.error) {
        // A failed fetch must not be painted as an empty server: flag it and
        // let renderChannelList offer a real recovery action.
        channelLoadFailed.add(key);
        bumpChannelStateVersion();
        renderChannelList(serverId);
        window.showToast('Failed to load channels: ' + result.error.message, 'error');
        list?.removeAttribute?.('aria-busy');
        return;
    }

    AppState.channels[serverId] = Array.isArray(result) ? result : [];
    bumpChannelStateVersion();
    await cacheChannels(serverId, AppState.channels[serverId]);
    if (!isCurrent()) return;
    list?.removeAttribute?.('aria-busy');
    renderChannelList(serverId);

    if (autoSelect && AppState.channels[serverId].length > 0 && !AppState.currentChannel) {
        const textChannel = AppState.channels[serverId].find(c => ['text', 'announcement'].includes(c.channel_type));
        if (textChannel) window.selectChannel(textChannel.id);
    }
}

function renderChannelList(serverId) {
    const list = document.getElementById('channel-list');
    if (!list) return;

    const key = String(serverId);
    const failed = channelLoadFailed.has(key);
    // Include the failure flag in the render key: an error -> empty/retry
    // transition must never be skipped the way an unchanged row list is.
    const renderKey = JSON.stringify([failed, key]);
    if (failed) {
        if (list._channelErrorRenderKey !== renderKey) {
            list.innerHTML = '<div class="channel-list-empty channel-list-error" role="alert"><p>Could not load channels.</p><button type="button" class="btn btn-secondary channel-list-retry" aria-label="Retry loading channels">Retry</button></div>';
            list.querySelector('.channel-list-retry')?.addEventListener('click', () => { void loadChannels(key, false); });
            list._channelErrorRenderKey = renderKey;
        }
        return;
    }
    list._channelErrorRenderKey = null;

    const channels = AppState.channels[serverId] || [];
    // Grouping is cached per (server, channel-state version); the old code
    // re-ran these filter passes on every single render.
    const { categories, uncategorized, byCategory } = getCachedChannelGroups(serverId, channels);

    list.innerHTML = '';

    // Build into a detached fragment and mount once: appending each row (and
    // category header) to the live list forced incremental DOM churn per row,
    // and the roving-tabindex pass then re-scanned the whole subtree with
    // querySelectorAll('.channel-item') + a spread copy. Collecting rows as
    // they are created removes both passes; order is unchanged.
    const fragment = document.createDocumentFragment();
    const channelRows = [];
    let activeIndex = -1;
    const appendChannel = (channel) => {
        const item = createChannelItem(channel);
        if (activeIndex < 0 && item.getAttribute?.('aria-current') === 'page') {
            activeIndex = channelRows.length;
        }
        channelRows.push(item);
        fragment.appendChild(item);
    };

    // Only show the + button to users who can actually create channels
    // (server-side requires the `channels.manage` grant).
    const canManageChannels =
        AppState.currentServer &&
        (String(AppState.currentServer.owner_id) === String(AppState.currentUser?.id) ||
            (typeof window.hasPermission === 'function' &&
                (window.hasPermission(serverId, 'channels.manage') ||
                    window.hasPermission(serverId, 'administrator'))));
    if (canManageChannels) {
        const addChannelBtn = document.createElement('div');
        addChannelBtn.className = 'channel-category';
        addChannelBtn.innerHTML = `
            <span>Channels</span>
            <button class="add-channel-btn" title="Create Channel" aria-label="Create Channel">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
            </button>
        `;
        addChannelBtn.querySelector('.add-channel-btn').addEventListener('click', () => {
            if (typeof window.openCreateChannelModal === 'function') {
                window.openCreateChannelModal();
            } else {
                window.openModal('create-channel-modal');
            }
        });
        fragment.appendChild(addChannelBtn);
    }

    uncategorized.forEach(appendChannel);

    categories.forEach(category => {
        const catEl = document.createElement('div');
        catEl.className = 'channel-category';
        catEl.innerHTML = `<span class="channel-category-name">${escapeHtml(category.name)}</span>`;
        fragment.appendChild(catEl);

        (byCategory.get(category.id) || emptyChannelBucket()).forEach(appendChannel);
    });

    // A server with no channels used to render a blank sidebar (the + button
    // only appears for users who can manage channels), leaving no explanation
    // and no way to tell whether the list was still loading.
    if (channels.length === 0) {
        fragment.appendChild(createEmptyState({
            icon: '#',
            title: 'No channels yet',
            message: "This server doesn't have any channels. Ask a server admin to create one.",
            className: 'channel-list-empty',
        }));
    }
    list.appendChild(fragment);
    // Render path: keep exactly one tab stop, on the active channel row.
    applyChannelItemTabindex(channelRows, activeIndex);
}

function createChannelItem(channel) {
    const item = document.createElement('div');
    item.className = 'channel-item';
    item.dataset.channelId = channel.id;
    item.setAttribute('role', 'button');
    // Derive the tab stop from the active flag at creation time; the
    // render pass and selectChannel() re-derive it as selection moves.
    item.tabIndex = channelItemTabIndex(
        String(AppState.currentChannel?.id) === String(channel.id));
    item.setAttribute('aria-label', `${channel.channel_type} channel ${channel.name}`);
    // The row is the only focusable trigger for its actions menu (Edit
    // Channel / Create Invite / Slowmode / Mark as Read / Export Transcript /
    // Delete Channel). Advertise the popup and expose the standard Shift+F10 /
    // ContextMenu-key invocation so keyboard and screen-reader users can reach
    // those actions without a right-click.
    item.setAttribute('aria-haspopup', 'menu');

    const isVoice = channel.channel_type === 'voice' || channel.channel_type === 'stage';
    const icon = isVoice
        ? '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z"/></svg>'
        : '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M5.41 21L6.12 17H2.12L2.47 15H6.47L7.53 9H3.53L3.88 7H7.88L8.59 3H10.59L9.88 7H15.88L16.59 3H18.59L17.88 7H21.88L21.53 9H17.53L16.47 15H20.47L20.12 17H16.12L15.41 21H13.41L14.12 17H8.12L7.41 21H5.41ZM9.47 9L8.47 15H14.47L15.47 9H9.47Z"/></svg>';

    // unread_counts comes from the server; the badge helper coerces before
    // interpolating into innerHTML so a non-numeric payload cannot become live
    // markup, and memoizes the result by count value across re-renders.
    const badgeHtml = getUnreadBadgeHtml(AppState.unreadCounts[channel.id]);

    item.innerHTML = `${icon}<span>${escapeHtml(channel.name)}</span>${badgeHtml}`;

    if (AppState.currentChannel?.id === channel.id) {
        item.classList.add('active');
        item.setAttribute('aria-current', 'page');
    }
    const closeMobilePanels = () => {
        if (window.MobileManager?.isMobile) {
            window.MobileManager.closeAllSidebars?.();
        }
    };

    // Voice channels have different behavior
    if (isVoice) {
        item.classList.add('voice-channel');
        item.addEventListener('click', () => {
            if (typeof VoiceManager !== 'undefined') {
                if (VoiceManager.currentChannelId === channel.id) {
                    VoiceManager.leaveChannel();
                } else {
                    VoiceManager.joinChannel(channel.id);
                }
                closeMobilePanels();
            } else {
                window.showToast('Voice module not loaded', 'error');
            }
        });
    } else {
        item.addEventListener('click', () => {
            window.selectChannel(channel.id);
            closeMobilePanels();
        });
    }
    item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            item.click();
        }
    });

    // A keyboard invocation reports clientX/clientY as 0,0. Anchor the menu to
    // the focused row instead of pinning it to the viewport corner, matching
    // the member, message, friend and voice-participant context menus.
    item.addEventListener('keydown', (e) => {
        if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
        e.preventDefault();
        const rect = typeof item.getBoundingClientRect === 'function'
            ? item.getBoundingClientRect()
            : null;
        const x = rect ? rect.left + 16 : e.clientX;
        const y = rect ? rect.top + Math.min(rect.height, 20) : e.clientY;
        showChannelContextMenu({ clientX: x, clientY: y, preventDefault() {} }, channel);
    });
    item.addEventListener('contextmenu', (e) => {
        if (typeof showChannelContextMenu === 'function') {
            showChannelContextMenu(e, channel);
        }
    });

    // Prefetch messages on hover so channel switching renders from cache
    if (!isVoice) {
        item.addEventListener('mouseenter', () => {
            if (AppState.currentChannel?.id === channel.id) return;
            if (AppState.messages[channel.id]?.length > 0) return;
            if (typeof MessageState !== 'undefined') {
                MessageState.prefetchMessages(channel.id);
            }
        });
    }

    return item;
}

async function selectChannel(channelId) {
    // Claim the newest selection. A slower getChannel() for an earlier click
    // must not commit after a later switch already painted its channel.
    const selectionGeneration = ++channelSelectionGeneration;
    console.log('[selectChannel] Selecting channel:', channelId);
    document.querySelectorAll('.channel-item').forEach(el => el.classList.remove('active'));
    document.querySelector(`[data-channel-id="${escapeCssSelector(channelId)}"]`)?.classList.add('active');
    // Selection path: move the sole tab stop to the newly active row.
    const channelRows = [...document.querySelectorAll('.channel-item')];
    const activeIndex = channelRows.findIndex((row) => row.classList?.contains('active'));
    applyChannelItemTabindex(channelRows, activeIndex);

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

    if (!channel) {
        const result = await PlexiAPI.getChannel(channelId);
        // A newer selectChannel() landed while this fetch was in flight: it
        // already repainted the composer/title/URL for its channel, so this
        // continuation must not overwrite them with the abandoned one.
        if (selectionGeneration !== channelSelectionGeneration) return;
        if (result.error) {
            window.showToast('Failed to load channel', 'error');
            return;
        }
        AppState.currentChannel = result;
    } else {
        AppState.currentChannel = channel;
    }

    // Update message input status
    if (typeof updateMessageInputStatus === 'function') {
        updateMessageInputStatus();
    }

    // Update focus on server for notification suppression (debounced)
    if (typeof PlexiAPI !== 'undefined' && AppState.currentChannel && String(oldChannelId) !== String(AppState.currentChannel.id)) {
        const focusData = {
            channel_id: String(AppState.currentChannel.id),
            server_id: String(AppState.currentServer?.id || 0)
        };
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('_focused_channel', JSON.stringify(focusData), 500);
        } else {
            PlexiAPI.setSetting('_focused_channel', JSON.stringify(focusData)).catch(() => {});
        }
    }

    // Track last DM for auto-open feature
    const channelType = AppState.currentChannel.channel_type;
    const serverIdForChannel = AppState.currentChannel.server_id;
    const isDM = channelType === 'dm' || channelType === 'group_dm' || channelType === 'notes' || !serverIdForChannel || serverIdForChannel === '0';

    // Manage 'Set as startup' button
    const startupBtn = document.getElementById('set-startup-dm-btn');
    if (startupBtn) {
        if (isDM) {
            startupBtn.classList.remove('hidden');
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
        writeStorage('plexichat-last-dm', String(channelId));
        if (typeof syncSettingToCloud === 'function') {
            syncSettingToCloud('last_dm_id', String(channelId));
        }
    }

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
            const recipient = AppState.currentChannel.recipient ||
                            (AppState.currentChannel.participants?.find(p => String(p.id || p.user_id) !== String(AppState.currentUser?.id)));

            let displayName = recipient?.username || AppState.currentChannel.name || 'Direct Message';

            const isID = /^\d+$/.test(displayName) && displayName.length > 15;
            const isPath = typeof displayName === 'string' && (displayName.includes('/') || displayName.includes('\\') || displayName.includes('.py'));

            if (isID || isPath) {
                if (recipient?.username) {
                    displayName = recipient.username;
                } else {
                    displayName = 'Direct Message';
                }
            }

            if (displayName === 'Direct Message') {
                contentTitle.textContent = displayName;
            } else {
                contentTitle.textContent = '@' + displayName;
            }
            if (contentSubtitle) contentSubtitle.textContent = 'Private conversation';
            mobileMembersBtn?.classList.add('hidden');
        } else {
            contentTitle.textContent = '#' + AppState.currentChannel.name;
            if (contentSubtitle) contentSubtitle.textContent = AppState.currentServer?.name || 'Server channel';
            mobileMembersBtn?.classList.remove('hidden');
        }
    }

    document.getElementById('welcome-screen')?.classList.add('hidden');
    document.getElementById('messages-list')?.classList.remove('hidden');
    document.getElementById('message-input-container')?.classList.remove('hidden');

    // Update URL
    if (serverId) {
        history.pushState({ server: serverId, channel: channelId }, '', `/app/servers/${serverId}/channels/${channelId}`);
    } else if (isDM) {
        history.pushState({ server: 'home', channel: channelId }, '', `/app/dms/${channelId}`);
    }

    if (typeof loadMessages === 'function') {
        await loadMessages(channelId);
    }
    window.MobileManager?.updateActiveNav?.();

    // Mark messages as read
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
                if (typeof updateUnreadUI === 'function') updateUnreadUI();
            }
        }).catch(err => {
            console.warn('Failed to acknowledge messages:', err);
        });
    }
}

// Attach to window for backward compatibility
window.escapeCssSelector = escapeCssSelector;
window.loadChannels = loadChannels;
window.renderChannelList = renderChannelList;
window.createChannelItem = createChannelItem;
window.selectChannel = selectChannel;

// ES module exports
export { escapeCssSelector, loadChannels, renderChannelList, createChannelItem, selectChannel };
