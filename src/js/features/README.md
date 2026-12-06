# Features

Feature-expansion UI. Attach the public surface to `window.PlexiFeatures`.

## Structure

| File | Description |
|------|-------------|
| `index.js` | Re-exports modules and creates `PlexiFeatures`. Wires DOM events on `DOMContentLoaded`. |
| `state.js` | Ratchet cache and voice-recorder state. |
| `utils.js` | Shared helpers (`escapeHtml`, `formatTimestamp`, and more). |
| `types.js` | JSDoc `@typedef` types. |
| `ratchet.js` | Channel ratchet feature gate. |
| `bookmarks.js` | Bookmarks modal. |
| `channel-bookmarks.js` | Channel shortcuts ("bookmark a channel"): sidebar section, context-menu toggle, unread badges. |
| `scheduled.js` | Scheduled messages modal. |
| `forward.js` | Forward message modal. |
| `profile.js` | Edit profile modal. |
| `reports.js` | Reports and audit logs. |
| `onboarding.js` | Onboarding presets modal. |
| `thread.js` | Threads pane and slowmode dialog. |
| `push.js` | Push registration and settings. |
| `last-chat.js` | Last chat position persistence. |
| `context-menu.js` | Message context-menu items. |
| `server-settings.js` | Server settings tab items. |
| `voice/index.js` | Voice recorder panel and send. |
| `voice/controls.js` | Mic, deafen, and tools button wiring. |

## Usage

Import the bundle in `entry-main.js` to create `window.PlexiFeatures`:

```js
import './features';
```

To import a single module:

```js
import { showBookmarksModal } from './features/bookmarks.js';
import { wireVoiceControls } from './features/voice/controls.js';
```

## Public methods

All methods are available on `window.PlexiFeatures` and as named exports from `index.js`.

| Method | Description |
|--------|-------------|
| `isChannelRatchetEnabled(force?)` | Check whether the channel ratchet feature is enabled. |
| `getChannelRatchetSnapshot(channelId)` | Get the ratchet interval snapshot for a channel. |
| `showBookmarksModal(conversationId?)` | Open the bookmarks modal. |
| `addBookmarkFromMessage(message)` | Save a bookmark from a message. |
| `loadChannelBookmarks()` | Fetch and render the caller's channel shortcuts. |
| `toggleChannelBookmark(channel)` | Add or remove a channel shortcut (context-menu action). |
| `isChannelBookmarked(channelId)` | Whether a channel currently has a shortcut. |
| `showScheduledMessagesModal()` | Open the scheduled messages modal. |
| `showCreateScheduledMessageForm()` | Open the create scheduled-message form. |
| `showForwardModal(message)` | Open the forward-message modal. |
| `showEditProfileModal()` | Open the edit profile modal. |
| `showEnhancedReportModal(message?, userId?)` | Open the report modal. |
| `showUserAuditLogsModal(serverId?)` | Open the audit logs modal. |
| `_renderAuditLogEntries(entries)` | Render audit log rows (internal). |
| `showOnboardingPresets(serverId)` | Open the onboarding presets modal. |
| `showThreadSlowmodeDialog(channelOrThreadId)` | Open the slowmode dialog. |
| `showThreadsPane()` | Open the threads drawer for the current channel. |
| `fetchThreadsForChannel(channelId)` | Prime the thread cache before the drawer opens. |
| `registerPushNotifications()` | Register for push notifications. |
| `showPushSettingsModal()` | Open the push settings modal. |
| `saveCurrentLastChat()` | Save the last chat position. |
| `getMessageContextMenuItems(message)` | Get context-menu items for a message. |
| `getServerSettingsTabItems(serverId)` | Get server settings tab items. |
| `showVoiceRecorder()` | Open the voice recorder. |
| `_stopVoiceRecording(cancel?)` | Stop recording (internal). |
| `_sendVoiceRecording()` | Send the recording (internal). |

Standalone helper:

| Function | File | Description |
|----------|------|-------------|
| `wireVoiceControls()` | `voice/controls.js` | Wire mic, deafen, and tools UI. |

## State

Shared state is in `state.js`:

*   `_ratchetFeatureCache` — Cached ratchet feature check result (`boolean|null`).
*   `_ratchetFeatureCheckedAt` — Timestamp of the last check (`number`).
*   `_voiceMediaRecorder` — Active `MediaRecorder`, if any.
*   `_voiceStartTime` — Recording start time.
*   `_voiceChunks` — Buffered audio chunks.
*   `_voiceTimerInterval` — Timer interval ID.

Access the ratchet cache through getters in `index.js:44`:

*   `getRatchetFeatureCache()`, `setRatchetFeatureCache(v)`
*   `getRatchetFeatureCheckedAt()`, `setRatchetFeatureCheckedAt(v)`

`PlexiFeatures` exposes these as proxied properties via `Object.defineProperties` (see `index.js:107`).

## Events

`index.js` wires events on `DOMContentLoaded` (`index.js:131`):

| Trigger | Action |
|---------|--------|
| Click `#bookmarks-btn` | Call `showBookmarksModal()`. |
| Click `#scheduled-btn` | Call `showScheduledMessagesModal()`. |
| Click `#user-audit-btn` | Call `showUserAuditLogsModal()`. |
| Click `#push-settings-btn` | Call `showPushSettingsModal()`. |
| Click `#bookmarks-btn` | Call `showBookmarksModal()`. |
| Click `#scheduled-btn` | Call `showScheduledMessagesModal()`. |
| Click `#voice-msg-btn` | Call `showVoiceRecorder()`. |
| Click `#threads-btn` | Call `showThreadsPane()`. |
| Double-click `#user-avatar` | Call `showEditProfileModal()`. |
| `selectChannel` wrapper | Fetch threads and save last chat position. |
| Init | Call `wireVoiceControls()` for mic and deafen buttons. |
| Init | Expose `window._plexiFeatureContextMenuItems` for context-menu integration. |
| Init | Expose `window.showSlowmodeDialog` for channel menus. |

The module also wraps `window.selectChannel` to save the last chat position before switching channels and to fetch threads for the new channel.

### Push unregistration

The disable-push button and each device's Remove button call `PlexiAPI.unregisterPushToken`/`unregisterPushTokenById` inside a `try`. `PlexiAPI` resolves with `{error}` rather than throwing, so the `catch` never saw a refusal: the disable flow dropped the local token and toasted "disabled" while the server still held the endpoint, and the device row vanished while the device stayed registered. Both now read `res.error` first, toast the failure and re-enable the button instead.

### Thread actions

The thread drawer's join, leave, archive, lock and delete buttons all go through `runThreadAction` (in `thread.js`). `PlexiAPI` resolves with `{ error }` rather than throwing, so a button that awaits its call and then toasts unconditionally reports a success the server refused; `runThreadAction` inspects the result first, toasts the failure and returns `false`, and each caller then leaves the UI as it was. The archived-threads toggle and the message list read `res.error` the same way.

## Keyboard shortcuts

The following shortcuts are handled in `index.js:220`:

| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+B` (or `Cmd+Shift+B`) | Open bookmarks. |
| `Ctrl+Shift+S` | Open scheduled messages. |
| `Ctrl+Shift+P` | Open the edit profile modal. |

Prevent the default browser action when handling these shortcuts.
