/**
 * Unread badges, server templates, createServer and invite-code handling.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

import { loadServers } from '../server-ui.js';

import { getUnreadView, invalidateUnreadView } from '../../../unread-view.js';

import { buildChannelItemIndex } from '../../../channel-item-index.js';

import { normalizeUnreadCount } from '../../../unread-badge.js';
import { channelMentionCount } from '../../../app/channel-switch-announce.js';
import { syncViewTitle } from '../../../app/view-title.js';
import { setChannelRowAccessibleLabel } from '../../../channel-row-accessible-label.js';

import {
  markServerActivity,
  clearServerActivity,
} from './server-settings-data.js';

import {
  selectChannel,
} from './server-channels-menus.js';

import {
  renderServerList,
  selectServer,
} from './server-list.js';

// Imported from the leaf module, not server-list.js: this module is evaluated
// while server-list.js is still on the stack (server-list -> server-channels-
// menus -> here), so reading server-list's `const` binding at module-eval time
// below would hit its temporal dead zone.
import { serverActivity } from './server-activity.js';

import {
  joinServer,
} from './server-membership.js';

import { describeInviteError, discardLastJoinError, isDefinitiveInviteRefusal } from '../invite-error.js';
import { claimInviteHandling, deadInviteParkingMessage, getSharedInviteProbe, isDeadInviteParked, isInviteRedeemInFlight, normalizeInviteCode, parkDeadInvite, releaseInviteHandling, takeInviteRedeemError } from '../join-button-feedback.js';

async function refreshUnreadCounts() {
    const result = await PlexiAPI.getAllUnreadCounts();
    if (!result.error && result.unread_counts) {
        AppState.unreadCounts = result.unread_counts;
        // The count map was replaced wholesale; drop every cached projection
        // so the next read derives from the fresh snapshot.
        invalidateUnreadView();
        updateUnreadUI();
        // Also fetch last read positions for channels with unread
        const channelIds = Object.keys(result.unread_counts).filter(k => result.unread_counts[k] > 0).slice(0, 20);
        const results = await Promise.allSettled(channelIds.map(cid => PlexiAPI.getLastRead(cid)));
        results.forEach((res, i) => {
            if (res.status === 'fulfilled' && res.value && !res.value.error) {
                const cid = channelIds[i];
                AppState.lastRead[cid] = { messageId: res.value.last_read_message_id, timestamp: res.value.last_read_at };
            }
        });
    }
}

function updateUnreadUI() {
    // 1. Update channel items in current sidebar. Index all rendered rows with
    //    ONE DOM query, then resolve each unread row with an O(1) map lookup.
    //    The old code ran a full document.querySelector (with an interpolated
    //    CSS selector) per unread entry on every message. The index is local to
    //    this call, so it is bounded by the rendered rows and can never serve a
    //    stale element after a re-render or an account switch.
    const channelItems = buildChannelItemIndex(document);
    // A channel row is role=button with a static aria-label that overrides
    // the badge's own name for assistive tech. Rebuild the full row name
    // (unread plus unread mentions) from the canonical notification feed.
    // Mentions stay in the static name, not an aria-live region, so a burst
    // of messages does not re-announce them on every repaint.
    const notificationRows = (typeof NotificationManager !== 'undefined' &&
        Array.isArray(NotificationManager.notifications)) ? NotificationManager.notifications : [];
    Object.entries(AppState.unreadCounts).forEach(([channelId, count]) => {
        const item = channelItems.get(String(channelId));
        if (item) {
            setChannelRowAccessibleLabel(item, count, channelMentionCount(channelId, notificationRows));
            let badge = item.querySelector('.unread-count-badge');
            const version = normalizeUnreadCount(count);
            if (version > 0) {
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'unread-count-badge';
                    item.appendChild(badge);
                }
                // The visible count is capped at 99+, so expose the exact count
                // as a hover title and accessible name (same as the canonical
                // getUnreadBadgeHtml badge) for screen-reader users.
                const label = `${version} unread message${version === 1 ? '' : 's'}`;
                // The badge is repainted in place on every unread event. Give
                // it status/live semantics before the text mutation so a
                // screen reader announces the new count; badges mounted from
                // the canonical getUnreadBadgeHtml() markup pass through here
                // too. Guard each write so a no-op repaint stays a no-op.
                if (badge.getAttribute('role') !== 'status') {
                    badge.setAttribute('role', 'status');
                }
                if (badge.getAttribute('aria-live') !== 'polite') {
                    badge.setAttribute('aria-live', 'polite');
                }
                if (badge.getAttribute('aria-atomic') !== 'true') {
                    badge.setAttribute('aria-atomic', 'true');
                }
                // Assigning identical text still replaces a live region's
                // text node, so an unchanged count would be re-announced
                // whenever any other channel's unread event repaints every
                // badge. Only a real change may reach the polite region.
                const text = version > 99 ? '99+' : String(version);
                if (badge.textContent !== text) badge.textContent = version > 99 ? '99+' : version;
                if (badge.title !== label) badge.title = label;
                if (badge.getAttribute('aria-label') !== label) badge.setAttribute('aria-label', label);
            } else if (badge) {
                badge.remove();
            }
        }
    });

    // A read acknowledgement deletes the id from AppState.unreadCounts rather
    // than storing 0 (see channels.js "Mark as Read"). Walking only the keys
    // still present would skip those channels entirely and leave their badge
    // mounted until a full re-render. Sweep the rendered rows as well: any row
    // with no own entry in the count map has no unread and must show no badge.
    // The index is rebuilt on every call, so this can never touch a stale or
    // cross-account element (hasOwnProperty also keeps inherited names safe).
    channelItems.forEach((item, channelId) => {
        if (Object.prototype.hasOwnProperty.call(AppState.unreadCounts, channelId)) return;
        item.querySelector('.unread-count-badge')?.remove();
        setChannelRowAccessibleLabel(item, 0, channelMentionCount(channelId, notificationRows));
    });

    // 2. Update server icons based on their channels' unread counts.
    // The channel -> server map and the unread aggregates are derived state:
    // recomputing them from every channel on every unread event is wasted work
    // when a burst does not change the roster or the counters. The memo is keyed
    // on a version of exactly those inputs and invalidated on mutations.
    const notifTotal = (typeof NotificationManager !== 'undefined')
        ? NotificationManager.unreadCount : 0;
    const view = getUnreadView({
        unreadCounts: AppState.unreadCounts,
        channels: AppState.channels,
        notifTotal,
    });
    const { serverUnreads, dmUnreads } = view;

    // Mark servers with activity
    AppState.servers.forEach(server => {
        const sid = String(server.id);
        const hasUnread = (serverUnreads[sid] || 0) > 0;
        markServerActivity(sid, hasUnread);
    });

    // Mark Home icon if there are unread DMs
    const hasDmUnread = dmUnreads.length > 0;
    const homeItem = document.querySelector('.server-item.home');
    if (homeItem) {
        if (hasDmUnread && !homeItem.classList.contains('active')) {
            homeItem.classList.add('has-activity');
            if (!homeItem.querySelector('.activity-dot')) {
                const dot = document.createElement('div');
                dot.className = 'activity-dot';
                dot.setAttribute('role', 'img');
                dot.setAttribute('aria-label', 'Unread direct message');
                homeItem.appendChild(dot);
            }
        } else {
            homeItem.classList.remove('has-activity');
            homeItem.querySelector('.activity-dot')?.remove();
        }
    }

    // 3. Update global unread indicator (tab title)
    updateTotalUnreadBadge();

    // 4. Channel shortcuts mirror the same per-channel counters in their
    //    sidebar rows. The hook is optional so the feature module can be
    //    absent (tests / stripped builds) without breaking unread updates.
    if (typeof window.updateChannelShortcutUnreadBadges === 'function') {
        window.updateChannelShortcutUnreadBadges();
    }
}

function updateTotalUnreadBadge() {
    const notifTotal = (typeof NotificationManager !== 'undefined') ? NotificationManager.unreadCount : 0;
    // Server notifications are a SUBSET of channel unread (each notification
    // row points at a message that also raised its channel counter), so
    // summing the two double-counts every mention in the tab title. Take the
    // max of the two authoritative counters instead: it covers plain channel
    // unread (channelTotal) and mention-only traffic in muted channels that
    // intentionally skips the channel counter (notifTotal).
    // Reuse the memoized projection: the unread total is the MAX of the channel
    // sum and the notification counter (see unread-badge.js). The wrapper still
    // normalizes hostile values on every miss — memoization never skips a guard.
    const total = getUnreadView({
        unreadCounts: AppState.unreadCounts,
        channels: AppState.channels,
        notifTotal,
    }).total;
    // The counter is only half of the tab title: the active view name is
    // owned by the routing code (app/view-title.js composes both).
    syncViewTitle(document, { unread: total });
}

// Server template definitions
const SERVER_TEMPLATES = {
    blank: { channels: [] },
    gaming: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'General chat' },
            { name: 'looking-for-group', channel_type: 'text', topic: 'Find teammates' },
            { name: 'clips', channel_type: 'text', topic: 'Share your best moments' },
            { name: 'voice-chat', channel_type: 'voice' },
            { name: 'game-night', channel_type: 'voice' }
        ]
    },
    study: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'General discussion' },
            { name: 'resources', channel_type: 'text', topic: 'Share study materials' },
            { name: 'questions', channel_type: 'text', topic: 'Ask for help' },
            { name: 'study-room', channel_type: 'voice' },
            { name: 'quiet-focus', channel_type: 'voice' }
        ]
    },
    team: {
        channels: [
            { name: 'announcements', channel_type: 'text', topic: 'Important updates' },
            { name: 'general', channel_type: 'text', topic: 'Team chat' },
            { name: 'projects', channel_type: 'text', topic: 'Project discussions' },
            { name: 'random', channel_type: 'text', topic: 'Off-topic chat' },
            { name: 'meeting-room', channel_type: 'voice' },
            { name: 'standup', channel_type: 'voice' }
        ]
    },
    community: {
        channels: [
            { name: 'welcome', channel_type: 'text', topic: 'Say hello!' },
            { name: 'rules', channel_type: 'text', topic: 'Community guidelines' },
            { name: 'general', channel_type: 'text', topic: 'Main chat' },
            { name: 'introductions', channel_type: 'text', topic: 'Introduce yourself' },
            { name: 'off-topic', channel_type: 'text', topic: 'Random discussions' },
            { name: 'lounge', channel_type: 'voice' }
        ]
    },
    friends: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'Hang out' },
            { name: 'memes', channel_type: 'text', topic: 'Share funny stuff' },
            { name: 'plans', channel_type: 'text', topic: 'Make plans' },
            { name: 'hangout', channel_type: 'voice' }
        ]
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

async function createServer(name, description, template) {
    const result = await PlexiAPI.createServer(name, description);
    if (result.error) {
        window.showToast('Failed to create server: ' + result.error.message, 'error');
        return null;
    }

    // Optimistically insert the new server so it appears in the rail
    // immediately, without waiting for the GET /servers cache to refresh.
    if (result && result.id) {
        const exists = (AppState.servers || []).some(s => String(s.id) === String(result.id));
        if (!exists) {
            AppState.servers = [...(AppState.servers || []), result];
            if (typeof renderServerList === 'function') await window.renderServerList();
        }
    }

    const templateDef = SERVER_TEMPLATES[template || 'blank'];
    const failedChannels = [];
    if (templateDef && templateDef.channels && templateDef.channels.length > 0) {
        // The backend seeds every new server with a default #general channel,
        // and every non-blank template also lists one: creating it again left
        // the server with two channels of the same name, which mentions and the
        // sidebar cannot tell apart. Read what the server already has and skip
        // template entries whose name collides. A failed probe keeps the old
        // behaviour: attempting the channel is better than silently dropping it.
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
    // The GET /servers response can lag behind the just-created membership
    // (backend cache/eventual consistency), so re-insert the new server if
    // loadServers didn't already include it. This keeps it visible in the rail.
    if (result && result.id) {
        const present = (AppState.servers || []).some(s => String(s.id) === String(result.id));
        if (!present) {
            AppState.servers = [...(AppState.servers || []), result];
        }
    }
    if (typeof renderServerList === 'function') await window.renderServerList();
    setTimeout(() => window.selectServer(result.id), 200);
    return result;
}

// Shared per-code in-flight claim (join-button-feedback.js),
// mirroring the guarded joinServer twins: this deep-link handler
// probes the invite, asks for confirmation and then redeems it, and
// none of that was guarded against a second concurrent invocation for
// the same normalized code (a re-fired initial-route pass, a duplicate
// deep-link dispatch, or the server-actions twin handling the same
// code). The duplicate returns promptly while the first caller owns
// the probe/confirm/redeem; a different code may still proceed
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
            window.showToast('You are already a member of ' + (invite.server_name || 'this server') + '!', 'info');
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
        const confirmJoin = confirm('Join "' + (invite.server_name || 'this server') + '"?');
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

// Export functions to window for access from app.js
window.loadServers = loadServers;
window.renderServerList = renderServerList;
window.selectServer = selectServer;
// The loadServers import above evaluates ../server-ui.js, which installs
// ITS OWN markServerActivity/serverActivity/clearServerActivity on window
// backed by a private map. The rail renderer above (server-list.js) reads
// the parts map instead, so a gateway MESSAGE_CREATE marking activity via
// the window global landed in a map nothing rendered from: the guild's
// unread dot never appeared (and the account-switch clear cleared the
// wrong map, leaving the previous account's dots stale). Rebind the trio
// to the shared parts implementations imported above so every caller --
// gateway dispatch, updateUnreadUI, the rail renderer and the lifecycle
// clear seam -- agrees on one map. This module evaluates after server-ui,
// so these assignments win.
window.markServerActivity = markServerActivity;
// `serverActivity` is the shared Map from server-list.js, and this module sits
// on an import cycle with server-channels-menus.js: whichever side loads first
// reaches this line while server-list.js is still evaluating, so reading the
// Map here throws "Cannot access 'serverActivity' before initialization" and
// takes down every test that imports the module. Publish it through a getter
// instead, which resolves once the cycle has finished.
Object.defineProperty(window, 'serverActivity', {
  configurable: true,
  enumerable: true,
  get: () => serverActivity,
  set: () => {},
});
window.clearServerActivity = clearServerActivity;
window.selectChannel = selectChannel;
window.joinServer = joinServer;
// window.openServerSettings is installed synchronously by lazy-server-settings.js.
window.createServer = createServer;
window.handleInviteCode = handleInviteCode;
window.refreshUnreadCounts = refreshUnreadCounts;
window.updateUnreadUI = updateUnreadUI;
window.updateTotalUnreadBadge = updateTotalUnreadBadge;

export {
  refreshUnreadCounts,
  updateUnreadUI,
  updateTotalUnreadBadge,
  SERVER_TEMPLATES,
  createServer,
  handleInviteCode,
};
