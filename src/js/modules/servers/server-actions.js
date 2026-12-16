/**
 * Server Actions Module
 * Joining, creating, leaving, editing servers.
 * Extracted from servers.js
 */

import { describeInviteError, discardLastJoinError, isDefinitiveInviteRefusal, setLastJoinError } from './invite-error.js';
import { claimInviteHandling, claimInviteRedeem, deadInviteParkingMessage, getSharedInviteProbe, isDeadInviteParked, isInviteRedeemInFlight, normalizeInviteCode, parkDeadInvite, recordInviteRedeemError, releaseInviteHandling, releaseInviteRedeem, takeInviteRedeemError } from './join-button-feedback.js';

/** Server template definitions */
const SERVER_TEMPLATES = {
    blank: {
        channels: []
    },
    business: {
        channels: [
            { name: 'announcements', channel_type: 'text', topic: 'Company-wide announcements' },
            { name: 'general', channel_type: 'text', topic: 'General team discussion' },
            { name: 'random', channel_type: 'text', topic: 'Off-topic and watercooler chat' },
            { name: 'team-huddle', channel_type: 'voice' }
        ]
    },
    engineering: {
        channels: [
            { name: 'announcements', channel_type: 'text', topic: 'Engineering announcements' },
            { name: 'general', channel_type: 'text', topic: 'Engineering discussion' },
            { name: 'dev', channel_type: 'text', topic: 'Active development and PRs' },
            { name: 'incidents', channel_type: 'text', topic: 'Incident response and postmortems' },
            { name: 'releases', channel_type: 'text', topic: 'Release notes and rollouts' },
            { name: 'standup', channel_type: 'voice' }
        ]
    },
    product: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'Product team hub' },
            { name: 'launch-plan', channel_type: 'text', topic: 'Go-to-market and launch checklist' },
            { name: 'milestones', channel_type: 'text', topic: 'Roadmap and milestone tracking' },
            { name: 'feedback', channel_type: 'text', topic: 'User and stakeholder feedback' },
            { name: 'bugs', channel_type: 'text', topic: 'Issue triage and reporting' },
            { name: 'sprint-room', channel_type: 'voice' }
        ]
    },
    sales: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'Sales team hub' },
            { name: 'leads', channel_type: 'text', topic: 'New leads and pipeline' },
            { name: 'campaigns', channel_type: 'text', topic: 'Marketing campaign coordination' },
            { name: 'content', channel_type: 'text', topic: 'Content and asset collaboration' },
            { name: 'deals', channel_type: 'text', topic: 'Active deal discussion' },
            { name: 'sales-floor', channel_type: 'voice' }
        ]
    }
};

async function createServer(name, description, template = 'blank') {
    const result = await PlexiAPI.createServer(name, description);
    if (result.error) {
        window.showToast('Failed to create server: ' + result.error.message, 'error');
        return null;
    }

    // Apply template channels if not blank
    const templateDef = SERVER_TEMPLATES[template];
    const failedChannels = [];
    if (templateDef && templateDef.channels && templateDef.channels.length > 0) {
        // A new server already has the backend's default #general channel and
        // every non-blank template lists one too, so the template used to
        // create a duplicate. Skip names the server already has; a failed probe
        // falls back to the old behaviour instead of dropping channels.
        let existingNames = new Set();
        if (typeof PlexiAPI.getServerChannels === 'function') {
            const existing = await PlexiAPI.getServerChannels(result.id);
            if (Array.isArray(existing)) {
                existingNames = new Set(existing
                    .map(ch => String(ch?.name || '').trim().toLowerCase())
                    .filter(Boolean));
            }
        }
        window.showToast('Creating channels from template...', 'info');
        for (const ch of templateDef.channels) {
            if (existingNames.has(String(ch.name).trim().toLowerCase())) continue;
            const channelResult = await PlexiAPI.createChannel(result.id, {
                name: ch.name,
                channel_type: ch.channel_type,
                topic: ch.topic || null
            });
            // PlexiAPI resolves with {error} rather than throwing, so a refused
            // channel used to disappear without a word and the flow reported
            // the server created with its whole template applied.
            if (channelResult && channelResult.error) failedChannels.push(ch.name);
        }
    }

    if (failedChannels.length > 0) {
        window.showToast(
            `Server created, but ${failedChannels.length} template channel(s) failed: ${failedChannels.join(', ')}`,
            'error'
        );
    } else {
        window.showToast('Server created!', 'success');
    }
    await window.loadServers();

    if (typeof renderServerList === 'function') {
        await window.renderServerList();
    }

    setTimeout(() => {
        window.selectServer(result.id);
    }, 200);

    return result;
}

async function deleteServer(serverId) {
    const server = AppState.servers.find(s => s.id === serverId);
    if (!server) return;

    const serverName = prompt(`To delete "${server.name}", type the server name to confirm:`);
    if (!serverName) return;

    if (serverName !== server.name) {
        window.showToast('Server name does not match. Deletion cancelled.', 'error');
        return;
    }

    const result = await PlexiAPI.deleteServer(serverId);
    if (result.error) {
        window.showToast('Failed to delete server: ' + result.error.message, 'error');
        return;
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

// Shared per-code in-flight redeem claim (join-button-feedback.js),
// mirroring the guarded twin in parts/server-membership.js: this
// redemption path is re-exported via the modules/servers/__init__.js
// barrel and installs itself as window.joinServer, and its callers
// (join modal, in-message buttons, both QR scanners, deep-link
// handleInviteCode) guard only locally, so a cross-entry or
// cross-twin duplicate (Enter re-submit, QR scan racing an embed
// click, a sibling-twin redeem already in flight) must not spend a
// second redeem attempt on the same normalized code. The duplicate
// resolves null promptly while the first caller owns the
// toast/selection; a transport rejection still propagates and the
// claim is released in `finally` so a later retry may redeem again.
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

// Shared per-code in-flight claim (join-button-feedback.js), mirroring
// the joinServer guard above: this deep-link twin probes the invite,
// asks for confirmation and then redeems it, and none of that was
// guarded against a second concurrent invocation for the same
// normalized code (a re-fired initial-route pass, a duplicate
// deep-link dispatch, or the parts twin handling the same code).
// The duplicate returns promptly while the first caller owns the
// probe/confirm/redeem; a different code may still proceed
// concurrently, and the claim is released in `finally` so a later
// retry may handle the code again.

async function handleInviteCode(code) {
    if (!code) return;

    const inviteCode = normalizeInviteCode(code);

    // An invite already parked as dead this session (message button, QR
    // scan, join modal) must not be re-probed, re-confirmed, or re-redeemed
    // via a deep link: explain the recorded reason and stop.
    if (isDeadInviteParked(inviteCode)) {
        window.showToast(
            deadInviteParkingMessage(inviteCode) || 'This invite is unavailable. Ask the server owner for a new link.',
            'error',
        );
        return;
    }

    if (!claimInviteHandling(inviteCode)) return;

    try {
        const invite = await getSharedInviteProbe(inviteCode, (inviteCode) => PlexiAPI.getInvite(inviteCode));

        if (invite.error) {
            const message = describeInviteError(invite.error);
            if (isDefinitiveInviteRefusal(invite.error)) {
                parkDeadInvite(inviteCode, message);
            }
            window.showToast(message, 'error');
            return;
        }

        const isJoined = invite.server_id && AppState.servers.some(s => String(s.id) === String(invite.server_id));
        if (isJoined) {
            window.showToast(`You are already a member of ${invite.server_name || 'this server'}!`, 'info');
            if (invite.server_id) window.selectServer(invite.server_id);
            return;
        }

        // Another surface may have settled this invite while the probe
        // above was in flight: a definitive refusal parks it dead (the
        // entry check already passed), and a direct redeem (embed
        // button, QR scan, join modal) does not take the handling
        // claim, so without re-checking here this handling would
        // confirm a join already underway -- or re-spend a redeem on
        // a dead code. The parked / in-flight caller owns the reason,
        // toast and selection; a different code is unaffected, and
        // once the redeem settles a fresh handling may confirm again.
        if (isDeadInviteParked(inviteCode)) {
            window.showToast(
                deadInviteParkingMessage(inviteCode) || 'This invite is unavailable. Ask the server owner for a new link.',
                'error',
            );
            return;
        }
        if (isInviteRedeemInFlight(inviteCode)) return;

        // A direct redeem that settled definitive while the probe was in
        // flight released its claim and recorded this code's refusal, but
        // the direct caller parks the code only after the twin returns:
        // take our own code's record here so the settled refusal parks the
        // code and stops before confirm spends a second redeem.
        const settledRefusal = takeInviteRedeemError(inviteCode);
        if (isDefinitiveInviteRefusal(settledRefusal)) {
            parkDeadInvite(inviteCode, describeInviteError(settledRefusal));
            return;
        }

        const confirmJoin = confirm(`Join "${invite.server_name || 'this server'}"?`);
        if (confirmJoin) {
            const result = await window.joinServer(inviteCode);
            if (!result) {
                // Only this code's per-code record may park it: a null
                // redeem with no record (duplicate claim held by a
                // direct surface) has no refusal of its own, and the
                // global may hold a different code's refusal.
                const refusal = takeInviteRedeemError(inviteCode);
                if (refusal) discardLastJoinError(refusal);
                if (isDefinitiveInviteRefusal(refusal)) {
                    parkDeadInvite(inviteCode, describeInviteError(refusal));
                }
            }
        }
    } catch (err) {
        console.error('Error handling invite:', err);
        window.showToast('Failed to process invite', 'error');
    } finally {
        releaseInviteHandling(inviteCode);
    }
}

// Attach to window for backward compatibility
window.SERVER_TEMPLATES = SERVER_TEMPLATES;
window.createServer = createServer;
window.deleteServer = deleteServer;
window.leaveServer = leaveServer;
window.updateServer = updateServer;
window.joinServer = joinServer;
window.handleInviteCode = handleInviteCode;

// ES module exports
export { SERVER_TEMPLATES, createServer, deleteServer, leaveServer, updateServer, joinServer, handleInviteCode };
