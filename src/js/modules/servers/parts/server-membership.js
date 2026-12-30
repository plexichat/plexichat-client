/**
 * Membership actions: profile, delete/leave/update server, invites, join.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

import { getAuthenticatedMediaUrl } from '../../../ui/media.js';
// Friend usernames are server-controlled. The window.escapeHtml bridge is a
// plain writable global; a later page script or DOM-clobbering gadget can
// replace it with an identity function and turn the invite-row innerHTML into
// stored XSS. Use the static implementation instead.
import { escapeHtml, sanitizeCssColor, sanitizeUrl } from '../../../ui/sanitize.js';
import {
  generateInviteQRCode,
} from './server-join-ui.js';

import { describeInviteError, setLastJoinError } from '../invite-error.js';
import { claimInviteRedeem, normalizeInviteCode, recordInviteRedeemError, releaseInviteRedeem } from '../join-button-feedback.js';
import { markInviteConfirmationLive } from './invite-sent-live.js';
import { applyInviteTabSemantics } from './invite-tab-semantics.js';

function openServerProfile() {
    const currentUserId = AppState.currentUser?.id;
    if (!currentUserId) {
        window.showToast('Unable to open profile: user not loaded', 'error');
        return;
    }

    // Reuse the existing shared profile modal flow.
    if (typeof showUserProfile === 'function') {
        showUserProfile(currentUserId);
        return;
    }

    window.showToast('Profile viewer is unavailable right now', 'error');
}

async function deleteServer(serverId) {
    const server = AppState.servers.find(s => s.id === serverId);
    if (!server) return false;
    
    const serverName = prompt(`To delete "${server.name}", type the server name to confirm:`);
    if (!serverName) return false;
    
    if (serverName !== server.name) {
        window.showToast('Server name does not match. Deletion cancelled.', 'error');
        return false;
    }
    
    const result = await PlexiAPI.deleteServer(serverId);
    if (result.error) {
        window.showToast('Failed to delete server: ' + result.error.message, 'error');
        return result;
    }
    
    window.showToast('Server deleted', 'success');
    AppState.currentServer = null;
    AppState.currentChannel = null;
    // Pre-nulling currentServer defeats _selectServer's server-switch
    // dismissal (previous and next both read null), and the Home landing
    // may never call selectChannel, so dismiss the body-level popups and
    // thread panels here, each isolated so a throwing hide cannot abort
    // the navigation. Mirrors handleChannelDelete / deleteChannel.
    try { window.MentionAutocomplete?.hide(); } catch { /* mention popup unavailable */ }
    try { window.SlashCommands?.hide(); } catch { /* slash popup unavailable */ }
    try { window.EmojiPicker?.hide(); } catch { /* emoji picker unavailable */ }
    try { window.StickerPicker?.hide(); } catch { /* sticker picker unavailable */ }
    try { window.ContextMenu?.hide(); } catch { /* context menu unavailable */ }
    try { window.closeThreadPanels?.(); } catch { /* thread panels unavailable */ }
    await window.loadServers();
    window.selectServer('home');
    return result;
}

async function leaveServer(serverId) {
    if (!confirm('Are you sure you want to leave this server?')) return;
    
    const result = await PlexiAPI.leaveServer(serverId);
    if (result.error) {
        window.showToast('Failed to leave server: ' + result.error.message, 'error');
        return;
    }
    
    window.showToast('Left server', 'success');
    AppState.currentServer = null;
    AppState.currentChannel = null;
    // Same pre-null defeat as deleteServer above: _selectServer reads
    // previous == next == null and skips its popup dismissal, so dismiss
    // the body-level popups and thread panels here, each isolated.
    try { window.MentionAutocomplete?.hide(); } catch { /* mention popup unavailable */ }
    try { window.SlashCommands?.hide(); } catch { /* slash popup unavailable */ }
    try { window.EmojiPicker?.hide(); } catch { /* emoji picker unavailable */ }
    try { window.StickerPicker?.hide(); } catch { /* sticker picker unavailable */ }
    try { window.ContextMenu?.hide(); } catch { /* context menu unavailable */ }
    try { window.closeThreadPanels?.(); } catch { /* thread panels unavailable */ }
    await window.loadServers();
    window.selectServer('home');
}

async function updateServer(serverId, data) {
    const result = await PlexiAPI.updateServer(serverId, data);
    if (result.error) {
        window.showToast('Failed to update server: ' + result.error.message, 'error');
        return null;
    }
    
    window.showToast('Server updated', 'success');
    await window.loadServers();
    return result;
}

// Module-scoped in-flight flag: createServerInvite is reached from the
// server menu, the invite modal's Generate button and the expiry/max-uses
// change handlers, so a button-local guard alone would miss re-entrant
// calls from the other entry points. Mirror the Overview / Channels /
// Role / AutoMod / Webhook save guards: a double click must not start a
// second create that leaves a duplicate (orphaned) invite behind.
let serverInviteCreateInFlight = false;

async function createServerInvite(serverId) {
    if (serverInviteCreateInFlight) return;
    const channels = AppState.channels[serverId] || [];
    const textChannel = channels.find(c => c.channel_type === 'text');
    
    if (!textChannel) {
        window.showToast('No text channel available for invite', 'error');
        return;
    }
    
    // Default: 7 days expiry (604800 seconds), unlimited uses
    const maxAge = parseInt(document.getElementById('invite-max-age')?.value || '604800');
    const maxUses = parseInt(document.getElementById('invite-max-uses')?.value || '0');
    
    // Disable the Generate button synchronously before the first await so
    // a re-entrant call sees the guard; release in finally on success,
    // refusal and transport failure.
    const generateBtn = document.getElementById('generate-new-invite-btn');
    if (generateBtn?.disabled) return;
    serverInviteCreateInFlight = true;
    if (generateBtn) {
        generateBtn.disabled = true;
        generateBtn.setAttribute('aria-busy', 'true');
    }
    let created = false;
    try {
        const result = await PlexiAPI.createInvite(textChannel.id, maxAge, maxUses);
        if (result.error) {
            window.showToast('Failed to create invite: ' + result.error.message, 'error');
            return;
        }
        created = true;
    
        // Store the current invite code. The modal is shared with channel
        // invites, so clear the other scope: the controls regenerate whichever
        // invite was created last.
        AppState.currentInviteCode = result.code;
        AppState.currentInviteServerId = serverId;
        AppState.currentInviteChannelId = null;
    
        // Update the invite code display
        const inviteCodeValue = document.getElementById('invite-code-value');
        if (inviteCodeValue) {
            inviteCodeValue.textContent = result.code;
        }
    
        // Update the full link (for those who want it)
        const inviteLink = document.getElementById('invite-link');
        if (inviteLink) {
            inviteLink.value = result.code ? `${window.location.origin}/invite/${result.code}` : '';
        }
    
        // Generate QR code for the invite
        generateInviteQRCode(result.code);
    
        // Setup invite modal tabs
        setupInviteModalTabs(serverId);
    
        // Load friends for the invite friends tab
        loadFriendsForInvite(serverId);
    
        window.openModal('create-invite-modal');
    } catch (err) {
        // request() throws on a transport failure; the fire-and-forget
        // callers dropped the rejection, so the user saw no feedback.
        // Only report a failed create: a throw after the invite exists
        // (display/QR/tab setup) is not a failed create.
        if (!created) {
            const reason = typeof err?.message === 'string' ? err.message.trim() : '';
            window.showToast('Failed to create invite: ' + (reason || 'request failed'), 'error');
        }
    } finally {
        serverInviteCreateInFlight = false;
        if (generateBtn) {
            generateBtn.disabled = false;
            generateBtn.removeAttribute('aria-busy');
        }
    }
}

function setupInviteModalTabs(serverId) {
    const tabs = document.querySelectorAll('.invite-tab');
    const tabContents = document.querySelectorAll('.invite-tab-content');

    // Shared activation path for clicks and arrow keys. Re-query the live DOM
    // because the handlers below replace the original nodes with clones.
    const activateTab = (tab) => {
        document.querySelectorAll('.invite-tab').forEach(t => {
            const active = t === tab;
            t.classList.toggle('active', active);
            t.setAttribute('aria-selected', active ? 'true' : 'false');
            // Roving tabindex: only the selected tab is a document Tab stop.
            t.setAttribute('tabindex', active ? '0' : '-1');
        });
        tabContents.forEach(c => c.classList.remove('active'));
        const tabId = tab.dataset.tab;
        document.getElementById(`invite-${tabId}-tab`)?.classList.add('active');
        if (tabId === 'friends') {
            loadFriendsForInvite(serverId);
        }
    };

    tabs.forEach(tab => {
        // Remove old listeners by cloning
        const newTab = tab.cloneNode(true);
        tab.parentNode.replaceChild(newTab, tab);

        newTab.addEventListener('click', () => activateTab(newTab));
    });

    // Expose the modal tabs as an ARIA tab widget. The tablist is a single Tab
    // stop: arrows move focus and activate with automatic activation, and
    // Home/End jump to the first/last tab.
    const liveTabs = Array.from(document.querySelectorAll('.invite-tab'));
    const tablist = liveTabs[0]?.parentElement;
    // Re-apply on every setup: the modal re-clones its tabs each time it
    // opens, so stable ids and panel labels must be (re)assigned to the live
    // nodes. Keeping this in the shared helper keeps ids and labels in sync.
    applyInviteTabSemantics({ tablist, tabs: liveTabs, panels: tabContents });
    liveTabs.forEach(tab => {
        tab.addEventListener('keydown', (event) => {
            const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
            if (!keys.includes(event.key)) return;
            const index = liveTabs.indexOf(document.activeElement);
            if (index === -1) return;
            event.preventDefault();
            let next;
            if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = liveTabs.length - 1;
            else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                next = (index + 1) % liveTabs.length;
            } else {
                next = (index - 1 + liveTabs.length) % liveTabs.length;
            }
            const target = liveTabs[next];
            activateTab(target);
            target.focus();
        });
    });

    // Reset to code tab
    const codeTab = document.querySelector('.invite-tab[data-tab="code"]');
    if (codeTab) activateTab(codeTab);
}

async function loadFriendsForInvite(serverId) {
    const list = document.getElementById('friends-invite-list');
    if (!list) return;

    showElementLoading(list, 'Loading friends...');

    // Get friends from relationships
    const friends = AppState.relationships.filter(r => r.status === 'friend');

    if (friends.length === 0) {
        list.innerHTML = '<div class="empty-state"><p>No friends to invite. Add some friends first!</p></div>';
        return;
    }

    list.innerHTML = '';

    friends.forEach(friend => {
        const item = document.createElement('div');
        item.className = 'friend-invite-item';
        item.dataset.userId = friend.user_id;

        const displayName = friend.username || 'User ' + String(friend.user_id).slice(-4);

        // `getAvatarColor` indexes a server-supplied palette
        // (capabilities.avatars.default_colors) and this value lands in a
        // `style` attribute. Run it through the shared allowlist too, exactly
        // as the member list does, so a quote/`;`/`}` in the palette can never
        // break out of the attribute and inject extra CSS or markup.
        const avatarColor = sanitizeCssColor(getAvatarColor(friend.user_id));

        item.innerHTML = `
            <div class="friend-invite-avatar" style="background: ${avatarColor}"></div>
            <span class="friend-invite-name">${escapeHtml(displayName)}</span>
            <button class="btn btn-primary btn-sm invite-friend-btn">Invite</button>
        `;

        if (friend.avatar_url) {
            const avatarEl = item.querySelector('.friend-invite-avatar');
            // `avatar_url` is server-controlled: only http(s)/blob URLs may be
            // used as a CSS background, matching the emoji/webhook renderers.
            const avatarUrl = sanitizeUrl(getAuthenticatedMediaUrl(friend.avatar_url));
            if (avatarUrl) {
                avatarEl.style.backgroundImage = `url("${avatarUrl.replace(/["\\]/g, '\\$&')}")`;
                avatarEl.style.backgroundSize = 'cover';
            }
        }

        const inviteBtn = item.querySelector('.invite-friend-btn');
        // Mark the label-swap node as a live region BEFORE the swap so screen
        // readers announce the visual-only "Invite" -> "Sent!" confirmation.
        markInviteConfirmationLive(inviteBtn);
        inviteBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            // Mirror the sibling save guards: disable synchronously before
            // the first await so a double click cannot send a duplicate
            // invite + DM, and only swap to "Sent!" on a real success --
            // the old handler marked every outcome (refused, failed or
            // thrown) as sent and left the button permanently disabled.
            if (inviteBtn.disabled) return;
            inviteBtn.disabled = true;
            inviteBtn.setAttribute('aria-busy', 'true');
            let sent = false;
            try {
                sent = await sendInviteToFriend(friend.user_id, displayName, serverId) === true;
            } catch {
                // A refused, failed or thrown invite never assigned the
                // await's result, so the initial false still holds and the
                // finally block re-enables the button.
            } finally {
                inviteBtn.removeAttribute('aria-busy');
                if (!sent) inviteBtn.disabled = false;
            }
            if (sent) inviteBtn.textContent = 'Sent!';
        });

        list.appendChild(item);
    });
}

// Module-scoped per-friend in-flight set: sendInviteToFriend creates a
// single-use invite, opens a DM and posts to it, so a re-entrant call for
// the same friend+server (double click before the button disables, or a
// programmatic dispatch) must not duplicate any of those. Other friends
// may still be invited concurrently. Mirrors _serverMutationsInFlight in
// server-settings-data.js.
const friendInviteSendsInFlight = new Set();

async function sendInviteToFriend(userId, username, serverId) {
    const key = `${String(serverId)}:${String(userId)}`;
    if (friendInviteSendsInFlight.has(key)) return false;
    friendInviteSendsInFlight.add(key);
    let sent = false;
    try {
        // Get server info
        const server = AppState.servers.find(s => s.id === serverId);
        const serverName = server?.name || 'a server';
        const memberCount = server?.member_count || 0;
        const description = server?.description || '';

        // Get a text channel to create invite for
        const channels = AppState.channels[serverId] || [];
        const textChannel = channels.find(c => c.channel_type === 'text');

        if (!textChannel) {
            window.showToast('No text channel available for invite', 'error');
            return false;
        }

        // Create a single-use invite specifically for this user (max_uses=1, expires in 7 days)
        const inviteResult = await PlexiAPI.createInvite(textChannel.id, 604800, 1);
        if (inviteResult.error) {
            window.showToast('Failed to create invite: ' + inviteResult.error.message, 'error');
            return false;
        }
        const inviteCode = inviteResult.code;

        // Create or get DM channel
        const dmResult = await PlexiAPI.createDM(userId);
        if (dmResult.error) {
            window.showToast('Failed to send invite: ' + dmResult.error.message, 'error');
            return false;
        }

        // Build server icon URL for embed thumbnail
        const serverIconUrl = typeof getServerIconUrl === 'function' ? getServerIconUrl(serverId) : null;

        // Create a rich embed for the invite
        const inviteEmbed = {
            type: 'server_invite',
            title: `You've been invited to join ${serverName}`,
            description: description ? description.substring(0, 200) : 'Click the button below to join this server!',
            color: 0x5865f2, // Discord-like blurple
            fields: [
                { name: 'Members', value: `${memberCount}`, inline: true }
            ],
            footer: { text: 'Server Invite' },
            timestamp: new Date().toISOString(),
            // Custom fields for invite handling
            invite_code: inviteCode,
            server_id: serverId,
            server_name: serverName
        };

        // Add thumbnail if server has an icon
        if (serverIconUrl) {
            inviteEmbed.thumbnail = { url: serverIconUrl };
        }

        // Build invite link
        const baseUrl = window.location.origin;
        const inviteLink = `${baseUrl}/invite/${inviteCode}`;

        // Send message with embed and a clickable link for fallback
        const msgResult = await PlexiAPI.sendMessage(
            dmResult.id,
            `You've been invited to join **${serverName}**!\nClick here to join: ${inviteLink}`,
            null, // no reply
            null, // no attachments
            [inviteEmbed]
        );

        if (msgResult.error) {
            window.showToast('Failed to send invite message: ' + msgResult.error.message, 'error');
            return false;
        }

        sent = true;
        window.showToast(`Invite sent to ${username}!`, 'success');
        return true;
    } catch (err) {
        // request() throws on a transport failure; without this the click
        // handler rejected and the caller still flipped the button to
        // "Sent!". Only report a failed send: a throw after the message
        // landed (the success toast) is not a failed send.
        if (!sent) {
            const reason = typeof err?.message === 'string' ? err.message.trim() : '';
            window.showToast('Failed to send invite: ' + (reason || 'request failed'), 'error');
        }
        return false;
    } finally {
        friendInviteSendsInFlight.delete(key);
    }
}

// Shared per-code in-flight redeem claim (join-button-feedback.js):
// joinServer redeems an invite and is reached from the join modal
// form, the in-message Join buttons (runJoinRequest disables only
// its own button), both QR scanners and the deep-link
// handleInviteCode path, so a button-local guard misses cross-entry
// duplicates -- Enter implicit submission can re-fire the modal
// submit while the first redeem is in flight, a QR scan can race an
// embed click for the same code, and a redeem through the sibling
// twin in server-actions.js may already hold the same code. A second
// redeem of the same normalized code spent another attempt against
// the invite's uses / guess budget and double-toasted /
// double-selected the server. Keyed by the normalized code (bare
// and /invite/ link forms share one entry); a different code may
// still redeem concurrently, mirroring friendInviteSendsInFlight
// above. The duplicate resolves null promptly (callers treat falsy
// as not-joined) while the first caller owns the toast/selection; a
// transport rejection still propagates so runJoinRequest and the QR
// scanners keep their network-error path, and the claim releases in
// `finally` so a later retry may redeem again.
async function joinServer(inviteCode) {
    // normalizeInviteCode, not a bare prefix strip: a punctuated or
    // query-carrying form pasted into the join field must redeem the
    // bare code, exactly as the dead-invite registry keys it.
    const code = normalizeInviteCode(inviteCode);
    if (!claimInviteRedeem(code)) return null;
    try {
        const result = await PlexiAPI.joinServer(code);
        if (result.error) {
            setLastJoinError(result.error);
            recordInviteRedeemError(code, result.error);
            window.showToast('Failed to join server: ' + describeInviteError(result.error), 'error');
            return null;
        }

        setLastJoinError(null);
        recordInviteRedeemError(code, null);
        window.showToast('Joined server!', 'success');
        await window.loadServers();
        if (result.server_id) window.selectServer(result.server_id);
        return result;
    } finally {
        releaseInviteRedeem(code);
    }
}

// The server menu's "Invite People" item and the Invite modal's expiry /
// max-uses handlers reach this guarded create through the global, mirroring
// channels.js's window.createChannelInvite. Without the bridge they threw and
// the invite was never created or regenerated with the chosen settings.
window.createServerInvite = createServerInvite;

export {
  openServerProfile,
  deleteServer,
  leaveServer,
  updateServer,
  createServerInvite,
  setupInviteModalTabs,
  loadFriendsForInvite,
  sendInviteToFriend,
  joinServer,
};
