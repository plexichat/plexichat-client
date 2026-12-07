// Main entry point for PlexiFeatures - re-exports all submodules and creates the PlexiFeatures object

import * as ratchet from './ratchet.js';
import * as state from './state.js';
import * as bookmarks from './bookmarks.js';
import * as channelBookmarks from './channel-bookmarks.js';
import * as channelTopicHistory from './channel-topic-history.js';
import * as snippets from './snippets.js';
import * as reminders from './reminders.js';
import * as scheduled from './scheduled.js';
import * as forward from './forward.js';
import * as profile from './profile.js';
import { reports } from './lazy-reports.js';
import * as onboarding from './onboarding.js';
import * as thread from './thread.js';
import * as push from './push.js';
import * as lastChat from './last-chat.js';
import * as contextMenu from './context-menu.js';
import * as serverSettings from './server-settings.js';
import * as voice from './voice/index.js';
import { wireVoiceControls } from './voice/controls.js';
import {
    getRatchetFeatureCache,
    setRatchetFeatureCache,
    getRatchetFeatureCheckedAt,
    setRatchetFeatureCheckedAt,
} from './state.js';
import { isEditableTarget } from '../app/shortcut-guard.js';

// Re-export all methods
export {
    ratchet,
    bookmarks,
    channelBookmarks,
    channelTopicHistory,
    snippets,
    reminders,
    scheduled,
    forward,
    profile,
    reports,
    onboarding,
    thread,
    push,
    lastChat,
    contextMenu,
    serverSettings,
    voice,
    wireVoiceControls,
    state,
};

// Re-export state property accessors for internal use
export {
    getRatchetFeatureCache,
    setRatchetFeatureCache,
    getRatchetFeatureCheckedAt,
    setRatchetFeatureCheckedAt,
} from './state.js';

// Create PlexiFeatures object with all methods attached
const PlexiFeatures = {
    // Ratchet
    isChannelRatchetEnabled: ratchet.isChannelRatchetEnabled,
    getChannelRatchetSnapshot: ratchet.getChannelRatchetSnapshot,

    // Bookmarks
    showBookmarksModal: bookmarks.showBookmarksModal,
    addBookmarkFromMessage: bookmarks.addBookmarkFromMessage,

    // Channel shortcuts
    loadChannelBookmarks: channelBookmarks.loadChannelBookmarks,
    toggleChannelBookmark: channelBookmarks.toggleChannelBookmark,
    isChannelBookmarked: channelBookmarks.isChannelBookmarked,

    // Channel topic history
    showChannelTopicHistory: channelTopicHistory.openChannelTopicHistory,

    // Saved snippets ("quick replies")
    showSnippetsModal: snippets.showSnippetsModal,
    saveMessageAsSnippet: snippets.saveMessageAsSnippet,
    insertSnippetIntoComposer: snippets.insertSnippetIntoComposer,

    // Reminders
    showRemindersModal: reminders.showRemindersModal,
    addReminderFromMessage: reminders.addReminderFromMessage,

    // Scheduled messages
    showScheduledMessagesModal: scheduled.showScheduledMessagesModal,
    showCreateScheduledMessageForm: scheduled.showCreateScheduledMessageForm,

    // Forward
    showForwardModal: forward.showForwardModal,

    // Profile
    showEditProfileModal: profile.showEditProfileModal,

    // Reports
    showEnhancedReportModal: reports.showEnhancedReportModal,
    showUserAuditLogsModal: reports.showUserAuditLogsModal,
    _renderAuditLogEntries: reports._renderAuditLogEntries,

    // Onboarding
    showOnboardingPresets: onboarding.showOnboardingPresets,

    // Thread
    showThreadSlowmodeDialog: thread.showThreadSlowmodeDialog,
    showThreadsPane: thread.showThreadsPane,
    fetchThreadsForChannel: thread.fetchThreadsForChannel,

    // Push
    registerPushNotifications: push.registerPushNotifications,
    showPushSettingsModal: push.showPushSettingsModal,

    // Last chat
    saveCurrentLastChat: lastChat.saveCurrentLastChat,

    // Context menu
    getMessageContextMenuItems: contextMenu.getMessageContextMenuItems,

    // Server settings
    getServerSettingsTabItems: serverSettings.getServerSettingsTabItems,

    // Voice
    showVoiceRecorder: voice.showVoiceRecorder,
    _stopVoiceRecording: voice._stopVoiceRecording,
    _sendVoiceRecording: voice._sendVoiceRecording,

    // Internal state (for ratchet caching)
    _ratchetFeatureCache: null,
    _ratchetFeatureCheckedAt: 0,
};

// Assign state properties to PlexiFeatures for internal caching
Object.defineProperties(PlexiFeatures, {
    _ratchetFeatureCache: {
        get: () => getRatchetFeatureCache(),
        set: (v) => { setRatchetFeatureCache(v); },
        configurable: true,
        enumerable: true,
    },
    _ratchetFeatureCheckedAt: {
        get: () => getRatchetFeatureCheckedAt(),
        set: (v) => { setRatchetFeatureCheckedAt(v); },
        configurable: true,
        enumerable: true,
    },
});

// Export the PlexiFeatures object as default
export default PlexiFeatures;

// Also attach to window for backward compatibility
if (typeof window !== 'undefined') {
    window.PlexiFeatures = PlexiFeatures;
}

// Initialize DOM event listeners (from original features.js)
document.addEventListener('DOMContentLoaded', () => {
    // Wire user panel feature buttons (CSP-safe: no inline onclick)
    // Bookmarks and scheduled messages: the server implements
    // POST/GET/DELETE /api/v1/features/bookmarks and
    // /api/v1/features/scheduled-messages, so the entry points below open
    // working modals. Ctrl+Shift+B / Ctrl+Shift+S reach the same handlers.
    const bookmarksBtn = document.getElementById('bookmarks-btn');
    if (bookmarksBtn) bookmarksBtn.addEventListener('click', () => PlexiFeatures.showBookmarksModal());

    const remindersBtn = document.getElementById('reminders-btn');
    if (remindersBtn) remindersBtn.addEventListener('click', () => PlexiFeatures.showRemindersModal());

    const scheduledBtn = document.getElementById('scheduled-btn');
    if (scheduledBtn) scheduledBtn.addEventListener('click', () => PlexiFeatures.showScheduledMessagesModal());

    const userAuditBtn = document.getElementById('user-audit-btn');
    if (userAuditBtn) userAuditBtn.addEventListener('click', () => PlexiFeatures.showUserAuditLogsModal());

    const pushSettingsBtn = document.getElementById('push-settings-btn');
    if (pushSettingsBtn) pushSettingsBtn.addEventListener('click', () => PlexiFeatures.showPushSettingsModal());

    const voiceMsgBtn = document.getElementById('voice-msg-btn');
    if (voiceMsgBtn) voiceMsgBtn.addEventListener('click', () => PlexiFeatures.showVoiceRecorder());

    // Thread pane trigger (header or channel header)
    const threadsBtn = document.getElementById('threads-btn');
    if (threadsBtn) threadsBtn.addEventListener('click', () => PlexiFeatures.showThreadsPane());
    // auto-fetch threads when channel changes
    const _origSel = window.selectChannel;
    if (typeof _origSel === 'function' && !_origSel._threadsWrapped) {
        window.selectChannel = async function(cid) {
            const r = await _origSel(cid);
            try { PlexiFeatures.fetchThreadsForChannel(cid); } catch {}
            return r;
        };
        window.selectChannel._threadsWrapped = true;
    }

    // Wire voice controls
    wireVoiceControls();

    // Wire profile editing to avatar double-click (single-click is for status)
    const userAvatar = document.getElementById('user-avatar');
    if (userAvatar) userAvatar.addEventListener('dblclick', (e) => {
        e.preventDefault();
        PlexiFeatures.showEditProfileModal();
    });

    // Extend the existing showMessageContextMenu with feature items
    // We use a hook pattern: intercept and add items before the original shows the menu
    const _origShowMessageContextMenu = window.showMessageContextMenu;
    if (typeof _origShowMessageContextMenu === 'function') {
        // Store feature items generator so the original function can call it if it wants
        window._plexiFeatureContextMenuItems = PlexiFeatures.getMessageContextMenuItems.bind(PlexiFeatures);
    }
    // Override: if no original exists, create our own complete context menu
    if (typeof window.showMessageContextMenu !== 'function') {
        window.showMessageContextMenu = function(e, message) {
            e.preventDefault();
            const featureItems = PlexiFeatures.getMessageContextMenuItems(message);
            const standardItems = [
                { label: 'Reply', action: 'reply', icon: 'arrow-bend-up-left', handler: () => { if (typeof setReplyTo === 'function') setReplyTo(message); }},
                { label: 'Copy Text', action: 'copy', icon: 'copy', handler: () => {
                    window.copyToClipboard(message.content || '', 'Copied to clipboard');
                }},
                { separator: true },
            ];
            const allItems = [...standardItems, ...featureItems];
            if (typeof ContextMenu !== 'undefined') {
                ContextMenu.show(
                    Math.min(e.clientX, window.innerWidth - 200),
                    Math.min(e.clientY, window.innerHeight - 300),
                    allItems
                );
            }
        };
    }

    // Expose slowmode dialog for channel context menu integration
    window.showSlowmodeDialog = (channelId) => PlexiFeatures.showThreadSlowmodeDialog(channelId);

    // Channel shortcuts ("bookmark a channel"): paint the sidebar section
    // and expose the context-menu / unread-repaint bridges. The list itself
    // is fetched once the app has authenticated (see app/init.js).
    channelBookmarks.initChannelShortcuts();

    // Save last chat on channel switch (hook into selectChannel)
    const _origSelectChannel = window.selectChannel;
    if (typeof _origSelectChannel === 'function') {
        window.selectChannel = async function(channelId) {
            // Save last chat before switching (best-effort, don't block)
            if (AppState.currentChannel) {
                PlexiFeatures.saveCurrentLastChat().catch(err => console.warn('Failed to save last chat:', err));
            }
            return _origSelectChannel(channelId);
        };
    }
});

// Add keyboard shortcuts for features. Skip events from editable targets:
// opening a modal while the user types moved focus and dropped in-progress text.
document.addEventListener('keydown', (e) => {
    if (isEditableTarget(e.target)) return;
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return;
    switch (e.key) {
        case 'B':
            e.preventDefault();
            PlexiFeatures.showBookmarksModal();
            break;
        case 'S':
            e.preventDefault();
            PlexiFeatures.showScheduledMessagesModal();
            break;
        case 'P':
            e.preventDefault();
            PlexiFeatures.showEditProfileModal();
            break;
    }
});
