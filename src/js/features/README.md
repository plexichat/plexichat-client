# PlexiFeatures Module

Feature expansion UI components for Plexichat client.

## Structure

```
features/
├── index.js           # Main entry point - creates PlexiFeatures object, re-exports all submodules
├── state.js           # Shared state (ratchet cache, voice recorder state)
├── utils.js           # Shared utility functions (escapeHtml, formatTimestamp, showToast, etc.)
├── types.js           # JSDoc @typedef definitions for shared types
├── ratchet.js         # Channel ratchet encryption feature gate
├── bookmarks.js       # Bookmarks modal and management
├── scheduled.js       # Scheduled messages modal and creation
├── forward.js         # Message forwarding modal
├── profile.js         # Edit profile modal
├── reports.js         # Enhanced reports and user audit logs
├── onboarding.js      # Onboarding presets modal
├── thread.js          # Thread/channel slowmode dialog
├── push.js            # Push notifications registration and settings
├── last-chat.js       # Save last chat position on channel switch
├── context-menu.js    # Message context menu items
├── server-settings.js # Server settings tab items
└── voice/             # Voice recorder functionality
    ├── index.js       # Voice recorder panel and sending
    └── controls.js    # wireVoiceControls() - mic/deafen/tools UI wiring
```

## Usage

The module is imported in `entry-main.js`:

```js
import './features';
```

This creates the global `window.PlexiFeatures` object with all feature methods attached.

Individual modules can also be imported directly:

```js
import { showBookmarksModal } from './features/bookmarks.js';
import { wireVoiceControls } from './features/voice/controls.js';
```

## Methods

### PlexiFeatures Object

| Method | Description |
|--------|-------------|
| `isChannelRatchetEnabled(force?)` | Check if channel ratchet encryption is enabled |
| `getChannelRatchetSnapshot(channelId)` | Get active ratchet interval for channel |
| `showBookmarksModal(conversationId?)` | Show bookmarks modal |
| `addBookmarkFromMessage(message)` | Add bookmark from message |
| `showScheduledMessagesModal()` | Show scheduled messages modal |
| `showCreateScheduledMessageForm()` | Show create scheduled message form |
| `showForwardModal(message)` | Show forward message modal |
| `showEditProfileModal()` | Show edit profile modal |
| `showEnhancedReportModal(message?, userId?)` | Show enhanced report modal |
| `showUserAuditLogsModal(serverId?)` | Show user audit logs modal |
| `showOnboardingPresets(serverId)` | Show onboarding presets modal |
| `showThreadSlowmodeDialog(channelOrThreadId)` | Show slowmode dialog |
| `registerPushNotifications()` | Register push notifications |
| `showPushSettingsModal()` | Show push settings modal |
| `saveCurrentLastChat()` | Save current last chat position |
| `getMessageContextMenuItems(message)` | Get context menu items for message |
| `getServerSettingsTabItems(serverId)` | Get server settings tab items |
| `showVoiceRecorder()` | Show voice recorder panel |
| `_stopVoiceRecording(cancel?)` | Stop voice recording (internal) |
| `_sendVoiceRecording()` | Send voice recording (internal) |

### Standalone Functions

| Function | Module | Description |
|----------|--------|-------------|
| `wireVoiceControls()` | `voice/controls.js` | Wire mic/deafen/tools UI buttons |

## State

Shared state is managed in `state.js` and includes:
- `_ratchetFeatureCache` - Cached ratchet feature check result
- `_ratchetFeatureCheckedAt` - Timestamp of last ratchet check
- `_voiceMediaRecorder` - Active MediaRecorder instance
- `_voiceStartTime` - Recording start timestamp
- `_voiceChunks` - Recorded audio chunks
- `_voiceTimerInterval` - Timer interval ID

## Events

The module sets up the following on `DOMContentLoaded`:
- User panel button click handlers (bookmarks, scheduled, audit logs, push settings, voice)
- `wireVoiceControls()` for mic/deafen/tools buttons
- Profile avatar double-click for edit profile
- Message context menu integration
- Channel switch hook for `saveCurrentLastChat`
- Keyboard shortcuts (Ctrl+Shift+B/S/P)