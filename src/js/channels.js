/**
 * Plexichat Channel Management
 */

import { bumpChannelStateVersion } from './modules/servers/channels-list-memo.js';
import { slowmodeFieldValues } from './app/slowmode-validate.js';
import { showConfirm } from './ui/confirm.js';
import { buildChannelLink } from './modules/messages/message-link.js';

// Gateway payload fields (`server_id`) are used as keys into the plain-object
// maps below (AppState.channels). A hostile server_id equal to one of these
// keys would either resolve to an inherited Object.prototype member (making
// the truthiness checks below treat it as an existing bucket, so the later
// .find()/.findIndex()/.filter() throws and aborts the dispatch) or, for
// "__proto__", reparent the whole map on assignment. Other inherited names
// (`toString`, `valueOf`, ...) are handled by hasOwnProperty at each use site.
const UNSAFE_CHANNEL_STATE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
function isSafeChannelStateKey(value) {
    return value !== null && value !== undefined &&
        !UNSAFE_CHANNEL_STATE_KEYS.has(String(value));
}

// Closed duration set mirrored from the backend notification-settings
// API (minutes; 0 = until unmuted). Anything else is rejected server-side.
const CHANNEL_MUTE_DURATIONS = [
    { minutes: 15, label: 'Mute channel for 15 minutes' },
    { minutes: 60, label: 'Mute channel for 1 hour' },
    { minutes: 480, label: 'Mute channel for 8 hours' },
    { minutes: 1440, label: 'Mute channel for 24 hours' },
    { minutes: 0, label: 'Mute channel until unmuted' },
];

/** Effective mute state for a channel object (server fields win). */
function channelMuteState(channel) {
    const mutedUntilRaw = channel?.notification_muted_until ?? channel?.muted_until ?? null;
    const untilNum = Number(mutedUntilRaw);
    const mutedUntil = Number.isFinite(untilNum) && untilNum > 0 ? untilNum : null;
    if (typeof channel?.notification_muted === 'boolean') {
        const muted = channel.notification_muted && (mutedUntil === null || mutedUntil > Date.now());
        return { muted, mutedUntil: muted ? mutedUntil : null };
    }
    const manager = (typeof NotificationManager !== 'undefined' && NotificationManager)
        || (typeof window !== 'undefined' ? window.NotificationManager : null);
    if (manager && typeof manager.isChannelMuted === 'function') {
        const muted = manager.isChannelMuted(channel.id);
        const managerUntil = typeof manager.getChannelMutedUntil === 'function'
            ? manager.getChannelMutedUntil(channel.id)
            : null;
        return { muted, mutedUntil: muted ? (managerUntil ?? mutedUntil) : null };
    }
    return { muted: false, mutedUntil: null };
}

async function setChannelMute(channel, muted, durationMinutes = 0) {
    const body = muted
        ? { muted: true, duration_minutes: durationMinutes }
        : { muted: false };
    let result;
    try {
        result = await PlexiAPI.request(
            'PUT',
            `/users/@me/notification-settings/channels/${encodeURIComponent(String(channel.id))}/mute`,
            body,
        );
    } catch (err) {
        console.warn('Failed to set channel mute:', err);
        if (typeof showToast === 'function') window.showToast('Failed to update channel mute', 'error');
        return false;
    }
    if (!result || result.error) {
        const message = result?.error?.message || 'request failed';
        if (typeof showToast === 'function') window.showToast('Failed to update channel mute: ' + message, 'error');
        return false;
    }

    const effectiveMuted = typeof result.muted === 'boolean' ? result.muted : muted;
    const effectiveUntil = result.muted_until ?? (muted ? null : null);

    // Re-stamp the stored channel and repaint only the list (no reload).
    channel.notification_muted = effectiveMuted;
    channel.notification_muted_until = effectiveMuted ? effectiveUntil : null;
    const serverId = channel.server_id || AppState.currentServer?.id;
    if (serverId && AppState.channels?.[serverId]) {
        const stored = AppState.channels[serverId].find(c => String(c.id) === String(channel.id));
        if (stored && stored !== channel) {
            stored.notification_muted = channel.notification_muted;
            stored.notification_muted_until = channel.notification_muted_until;
        }
    }
    const manager = (typeof NotificationManager !== 'undefined' && NotificationManager)
        || (typeof window !== 'undefined' ? window.NotificationManager : null);
    if (manager && typeof manager.syncChannelMute === 'function') {
        manager.syncChannelMute(channel.id, effectiveMuted, effectiveUntil);
    }
    bumpChannelStateVersion();
    if (serverId && typeof renderChannelList === 'function') {
        renderChannelList(serverId);
    }
    if (typeof showToast === 'function') {
        if (!effectiveMuted) {
            window.showToast('Channel unmuted', 'success');
        } else {
            const duration = CHANNEL_MUTE_DURATIONS.find(d => d.minutes === durationMinutes);
            window.showToast(duration ? duration.label : 'Channel muted', 'success');
        }
    }
    return true;
}

function showChannelMuteDurations(e, channel) {
    const items = CHANNEL_MUTE_DURATIONS.map((duration) => ({
        label: duration.label,
        action: `mute-channel-${duration.minutes}`,
        handler: () => { void setChannelMute(channel, true, duration.minutes); },
    }));
    if (channelMuteState(channel).muted) {
        items.push({ separator: true });
        items.push({
            label: 'Unmute channel',
            action: 'unmute-channel',
            handler: () => { void setChannelMute(channel, false, 0); },
        });
    }
    ContextMenu.show(e.clientX, e.clientY, items);
}

function showChannelContextMenu(e, channel) {
    e.preventDefault();
    
    const unreadCount = AppState.unreadCounts[String(channel.id)] || 0;
    const bookmarked = typeof window.isChannelBookmarked === 'function'
        && window.isChannelBookmarked(channel.id);
    const items = [
        { label: 'Edit Channel', action: 'edit', handler: () => openEditChannelModal(channel) },
        { label: 'Topic history', action: 'topic-history', icon: 'clock-counter-clockwise', handler: () => { window.openChannelTopicHistory?.(channel); } },
        { label: 'Create Invite', action: 'invite', handler: () => window.createChannelInvite(channel.id) },
        { label: 'Copy Channel Link', action: 'copy-channel-link', icon: 'link', handler: () => {
            const url = buildChannelLink(channel, {
                serverId: channel.server_id ?? AppState.currentServer?.id,
            });
            if (!url) {
                if (typeof window.showToast === 'function') window.showToast('Unable to create channel link', 'error');
                return;
            }
            window.copyToClipboard(url, 'Channel link copied');
        } },
        { label: 'Slowmode', action: 'slowmode', handler: () => { if (typeof window.showSlowmodeDialog === 'function') window.showSlowmodeDialog(channel.id); } },
        {
            label: bookmarked ? 'Remove channel shortcut' : 'Bookmark channel',
            action: 'bookmark-channel',
            icon: 'bookmark-simple',
            handler: () => { void window.toggleChannelBookmark?.(channel); },
        },
    ];

    if (unreadCount > 0) {
        items.push({ label: 'Mark as Read', action: 'mark-read', handler: () => {
            PlexiAPI.acknowledgeMessages(channel.id).then(result => {
                // Clearing a failed acknowledgement would hide a badge the
                // server still counts, and the next read would silently
                // re-show it; only clear what the server actually cleared.
                if (result && result.error) {
                    console.warn('Failed to mark as read:', result.error);
                    return;
                }
                delete AppState.unreadCounts[String(channel.id)];
                if (typeof updateUnreadUI === 'function') updateUnreadUI();
            }).catch(err => console.warn('Failed to mark as read:', err));
        }});
    } else {
        items.push({ label: 'Mark as Unread', action: 'mark-unread', handler: () => {
            PlexiAPI.markUnread(channel.id).then(result => {
                // The API answers ``{ success, unread_count }``, not a bare
                // number: storing the response object made the count an object,
                // which is never ``> 0`` (so no badge appeared) and summed as
                // zero in the tab total -- Mark as Unread looked like a no-op.
                if (result && result.error) {
                    console.warn('Failed to mark as unread:', result.error);
                    return;
                }
                const raw = typeof result === 'number'
                    ? result
                    : result?.unread_count ?? result?.count ?? 0;
                const count = Math.max(0, Number(raw) || 0);
                if (count > 0) {
                    AppState.unreadCounts[String(channel.id)] = count;
                } else {
                    delete AppState.unreadCounts[String(channel.id)];
                }
                if (typeof updateUnreadUI === 'function') updateUnreadUI();
            }).catch(err => console.warn('Failed to mark as unread:', err));
        }});
    }

    if (channel.channel_type !== 'dm' && channel.channel_type !== 'group_dm') {
        items.push({ label: 'Export Transcript', action: 'export', handler: () => {
            if (typeof showTranscriptExportModal === 'function') {
                showTranscriptExportModal(channel.id);
            } else if (typeof window.showTranscriptExportModal === 'function') {
                window.showTranscriptExportModal(channel.id);
            }
        }});
    }

    items.push({
        label: 'Mute channel for…',
        action: 'mute-channel',
        handler: () => showChannelMuteDurations(e, channel),
    });
    if (channelMuteState(channel).muted) {
        items.push({
            label: 'Unmute channel',
            action: 'unmute-channel',
            handler: () => { void setChannelMute(channel, false, 0); },
        });
    }

    items.push({ separator: true });
    items.push({ label: 'Delete Channel', action: 'delete', danger: true, handler: () => deleteChannel(channel.id) });
    
    ContextMenu.show(e.clientX, e.clientY, items);
}

async function createChannel(serverId, name, type, topic, slowmode = 0, readReceiptsEnabled = true) {
    let channelName = name.trim();
    
    if (type === 'voice' || type === 'stage') {
        // Voice/Stage: Collapse spaces and remove non-printable/dangerous ASCII
        channelName = channelName.replace(/\s+/g, ' ').replace(/[^\x20-\x7E]/g, '');
    } else {
        // Text/Announcement: Strictly alphanumeric and hyphens (no unicode)
        channelName = channelName.toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }
    
    const result = await PlexiAPI.createChannel(serverId, {
        name: channelName,
        channel_type: type || 'text',
        topic: topic || null,
        slowmode_seconds: slowmode,
        read_receipts_enabled: readReceiptsEnabled
    });
    
    if (result.error) {
        window.showToast('Failed to create channel: ' + result.error.message, 'error');
        return null;
    }
    
    window.showToast('Channel created!', 'success');
    await loadChannels(serverId);
    
    // Only auto-select if it's a text-like channel
    if (!['voice', 'stage'].includes(type)) {
        window.selectChannel(result.id);
    }
    
    return result;
}

async function updateChannel(channelId, data) {
    const result = await PlexiAPI.updateChannel(channelId, data);
    if (result.error) {
        window.showToast('Failed to update channel: ' + result.error.message, 'error');
        return null;
    }
    
    window.showToast('Channel updated', 'success');
    
    if (AppState.currentServer) {
        await loadChannels(AppState.currentServer.id);
    }
    
    if (AppState.currentChannel?.id === channelId) {
        AppState.currentChannel = { ...AppState.currentChannel, ...data };
        document.getElementById('content-title').textContent = '#' + AppState.currentChannel.name;
    }
    
    return result;
}

async function deleteChannel(channelId) {
    const confirmed = await showConfirm({
        title: 'Delete channel',
        message: 'Are you sure you want to delete this channel? This action cannot be undone.',
        confirmLabel: 'Delete channel',
        cancelLabel: 'Cancel',
        destructive: true,
        focusConfirm: true,
    });
    if (!confirmed) return;
    
    const result = await PlexiAPI.deleteChannel(channelId);
    if (result.error) {
        window.showToast('Failed to delete channel: ' + result.error.message, 'error');
        return;
    }
    
    window.showToast('Channel deleted', 'success');
    
    if (AppState.currentChannel?.id === channelId) {
        AppState.currentChannel = null;
        // Deleting the open channel locally is a channel switch that
        // bypasses selectChannel (and cannot rely on the gateway
        // CHANNEL_DELETE echo reaching this client): dismiss the body-level
        // popups and thread panels here too, or the emoji/sticker pickers,
        // the context menu and the thread drawer float over Welcome still
        // bound to the deleted channel. Each hide is isolated, mirroring
        // handleChannelDelete, so a throwing popup cannot abort the repaint.
        try { window.MentionAutocomplete?.hide(); } catch { /* mention popup unavailable */ }
        try { window.SlashCommands?.hide(); } catch { /* slash popup unavailable */ }
        try { window.EmojiPicker?.hide(); } catch { /* emoji picker unavailable */ }
        try { window.StickerPicker?.hide(); } catch { /* sticker picker unavailable */ }
        try { window.ContextMenu?.hide(); } catch { /* context menu unavailable */ }
        try { window.closeThreadPanels?.(); } catch { /* thread panels unavailable */ }
        document.getElementById('welcome-screen')?.classList.remove('hidden');
        document.getElementById('messages-list')?.classList.add('hidden');
        document.getElementById('message-input-container')?.classList.add('hidden');
    }
    
    if (AppState.currentServer) {
        await loadChannels(AppState.currentServer.id);
    }
}

// Module-scoped in-flight flag: createChannelInvite is reached from the
// channel context menu and from the invite modal's expiry/max-uses change
// handlers, so a button-local guard alone would miss re-entrant calls from
// the other entry points. Mirror createServerInvite in server-membership.js:
// a double click / quick settings change must not start a second create
// that leaves a duplicate (orphaned) invite behind.
let channelInviteCreateInFlight = false;

async function createChannelInvite(channelId) {
    if (channelInviteCreateInFlight) return;
    const maxAge = parseInt(document.getElementById('invite-max-age')?.value || '86400');
    const maxUses = parseInt(document.getElementById('invite-max-uses')?.value || '0');

    // Disable the Generate button synchronously before the first await so
    // a re-entrant call sees the guard; release in finally on success,
    // refusal and transport failure.
    const generateBtn = document.getElementById('generate-new-invite-btn');
    if (generateBtn?.disabled) return;
    channelInviteCreateInFlight = true;
    if (generateBtn) {
        generateBtn.disabled = true;
        generateBtn.setAttribute('aria-busy', 'true');
    }
    let created = false;
    try {
        const result = await PlexiAPI.createInvite(channelId, maxAge, maxUses);
        if (result.error) {
            window.showToast('Failed to create invite: ' + result.error.message, 'error');
            return;
        }
        created = true;

        // The Invite modal is shared with the server-invite flow. Record this
        // invite's own scope (and drop any earlier server scope) so changing
        // Expires After / Max Uses regenerates the link shown here instead of a
        // stale server invite.
        AppState.currentInviteCode = result.code;
        AppState.currentInviteServerId = null;
        AppState.currentInviteChannelId = channelId;

        const inviteLink = document.getElementById('invite-link');
        if (inviteLink) {
            inviteLink.value = `${window.location.origin}/invite/${result.code}`;
        }

        window.openModal('create-invite-modal');
    } catch (err) {
        // request() throws on a transport failure; the fire-and-forget
        // callers dropped the rejection, so the user saw no feedback.
        // Only report a failed create: a throw after the invite exists
        // (display/modal setup) is not a failed create.
        if (!created) {
            const reason = typeof err?.message === 'string' ? err.message.trim() : '';
            window.showToast('Failed to create invite: ' + (reason || 'request failed'), 'error');
        }
    } finally {
        channelInviteCreateInFlight = false;
        if (generateBtn) {
            generateBtn.disabled = false;
            generateBtn.removeAttribute('aria-busy');
        }
    }
}

function openEditChannelModal(channel) {
    const modal = document.getElementById('create-channel-modal');
    if (!modal) return;
    
    modal.querySelector('h2').textContent = 'Edit Channel';
    document.getElementById('submit-channel-btn').textContent = 'Save Changes';
    document.getElementById('channel-name').value = channel.name;
    document.getElementById('channel-type').value = channel.channel_type;
    document.getElementById('channel-type').disabled = true;
    document.getElementById('channel-topic').value = channel.topic || '';
    const slowmode = slowmodeFieldValues(channel.slowmode_seconds);
    const slowmodeSelect = document.getElementById('channel-slowmode');
    if (slowmodeSelect) slowmodeSelect.value = slowmode.preset;
    const slowmodeCustom = document.getElementById('channel-slowmode-custom');
    if (slowmodeCustom) slowmodeCustom.value = slowmode.custom;
    window.syncSlowmodeFields?.();
    document.getElementById('channel-receipts').checked = channel.read_receipts_enabled !== false;
    
    const form = document.getElementById('create-channel-form');
    form.dataset.editId = channel.id;
    document.getElementById('create-channel-error').textContent = '';
    
    window.syncCreateChannelForm?.();
    window.openModal('create-channel-modal');
}

function handleChannelCreate(data) {
    const serverId = data.server_id;
    if (!isSafeChannelStateKey(serverId)) return;
    AppState.channels = AppState.channels || {};
    if (!Object.prototype.hasOwnProperty.call(AppState.channels, serverId)) {
        AppState.channels[serverId] = [];
    }
    
    if (!AppState.channels[serverId].find(c => c.id === data.id)) {
        AppState.channels[serverId].push(data);
        bumpChannelStateVersion();
        window.upsertCachedChannel?.(data)?.catch?.(() => {});
        if (AppState.currentServer?.id === serverId) {
            renderChannelList(serverId);
        }
    }
}

function handleChannelUpdate(data) {
    const serverId = data.server_id;
    if (!isSafeChannelStateKey(serverId)) return;
    if (!AppState.channels || !Object.prototype.hasOwnProperty.call(AppState.channels, serverId)) return;
    
    const index = AppState.channels[serverId].findIndex(c => c.id === data.id);
    if (index !== -1) {
        AppState.channels[serverId][index] = { ...AppState.channels[serverId][index], ...data };
        bumpChannelStateVersion();
        window.upsertCachedChannel?.(AppState.channels[serverId][index])?.catch?.(() => {});
        if (AppState.currentServer?.id === serverId) {
            renderChannelList(serverId);
        }
        
        if (AppState.currentChannel?.id === data.id) {
            AppState.currentChannel = AppState.channels[serverId][index];
            document.getElementById('content-title').textContent = '#' + data.name;
        }
    }
}

function handleChannelDelete(data) {
    const serverId = data.server_id || AppState.currentServer?.id;
    if (!isSafeChannelStateKey(serverId)) return;
    if (!AppState.channels || !Object.prototype.hasOwnProperty.call(AppState.channels, serverId)) return;
    
    AppState.channels[serverId] = AppState.channels[serverId].filter(c => c.id !== data.id);
    window.deleteCachedChannel?.(data.id)?.catch?.(() => {});
    
    if (AppState.currentServer?.id === serverId) {
        renderChannelList(serverId);
    }
    
    if (AppState.currentChannel?.id === data.id) {
        AppState.currentChannel = null;
        // Deleting the open channel is a channel switch that bypasses
        // selectChannel: dismiss the suggestion popups here too. Their
        // hide() cancels the pending mention debounce (60ms) and the
        // deferred blur dismissal (150ms); without it the mention timer
        // resurrects the body-appended dropdown over the Welcome screen
        // with the deleted channel's roster, and the slash list keeps
        // results Enter could still confirm.
        try { window.MentionAutocomplete?.hide(); } catch { /* mention popup unavailable */ }
        try { window.SlashCommands?.hide(); } catch { /* slash popup unavailable */ }
        // The body-level pickers and context menu are not inside the
        // composer container hidden below, so hiding that container does
        // not dismiss them: left open, the emoji/sticker pickers float
        // over Welcome with a callback that still writes into the shared
        // composer (or sends to a channel that no longer exists), and an
        // open context menu keeps handlers for the deleted channel's
        // messages. Their hide() also cancels a pending show (lazy chunk
        // load / requestAnimationFrame), so nothing resurrects them here.
        try { window.EmojiPicker?.hide(); } catch { /* emoji picker unavailable */ }
        try { window.StickerPicker?.hide(); } catch { /* sticker picker unavailable */ }
        try { window.ContextMenu?.hide(); } catch { /* context menu unavailable */ }
        // Same bypass: the per-channel thread drawer/pane overlays live
        // outside the containers hidden below and would float over Welcome
        // still bound to the deleted channel's thread.
        try { window.closeThreadPanels?.(); } catch { /* thread panels unavailable */ }
        document.getElementById('welcome-screen')?.classList.remove('hidden');
        document.getElementById('messages-list')?.classList.add('hidden');
        document.getElementById('message-input-container')?.classList.add('hidden');
        document.getElementById('content-title').textContent = 'Welcome';
    }
}

window.showChannelContextMenu = showChannelContextMenu;
window.setChannelMute = setChannelMute;
window.channelMuteState = channelMuteState;
window.createChannel = createChannel;
window.createChannelInvite = createChannelInvite;
window.updateChannel = updateChannel;
window.handleChannelCreate = handleChannelCreate;
window.handleChannelUpdate = handleChannelUpdate;
window.handleChannelDelete = handleChannelDelete;
