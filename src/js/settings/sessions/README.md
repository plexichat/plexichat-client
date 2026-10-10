# Sessions settings

View active sessions, revoke sessions, and configure session behavior.

## Overview

The sessions module lets you see all devices where your account is currently signed in, revoke a single session or all other sessions, and configure how sessions are persisted and how server invites and message requests are filtered. Session listing and revocation use the `PlexiAPI` methods in `plexichat-client/src/js/api/sessions.js:12`, while session preferences sync through the canonical writer `syncSettingToCloud()` (`plexichat-client/src/js/settings/utils.js:186`, re-exported from `plexichat-client/src/js/ui/theme.js`) which coalesces `PUT /users/@me/settings/bulk`.

Related code: `plexichat-client/src/js/settings/sessions/index.js:16`, `plexichat-client/src/js/settings/sessions/settings.js:14`.

## Files

| File | Description |
|------|-------------|
| `index.js` | Session listing, single-session revocation, and revoke-all. |
| `settings.js` | Session preference toggles and selects. |

## Exports

### `index.js`

| Export | Description |
|--------|-------------|
| `loadSessions()` | Fetches `GET /auth/sessions` via `PlexiAPI.getSessions()`, renders `#sessions-list`, and binds a delegated click listener for `.revoke-session-btn`. Marks the current session with `(Current)` and omits its Revoke button. See `index.js:16`. |
| `revokeSession(sessionId)` | Confirms, disables the button, calls `PlexiAPI.revokeSession(sessionId)` (`DELETE /auth/sessions/{sessionId}`), shows a toast, and reloads the list. See `index.js:67`. |
| `revokeAllSessions()` | Confirms, calls `POST /auth/sessions/revoke-all` with `{ except_current: true }`, shows a toast, and reloads the list. See `index.js:94`. |
| `setupRevokeAllSessions()` | Binds `click` on `#revoke-all-sessions-btn` to `revokeAllSessions()`. See `index.js:113`. |

### `settings.js`

| Export | Description |
|--------|-------------|
| `setupSessionSettings()` | Initializes five controls, restores their values from `localStorage`, and syncs each change to the cloud. See `settings.js:14`. |

## API endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/auth/sessions` | List active sessions. See `plexichat-client/src/js/api/sessions.js:12`. |
| `DELETE` | `/auth/sessions/{sessionId}` | Revoke one session. See `plexichat-client/src/js/api/sessions.js:21`. |
| `POST` | `/auth/sessions/revoke-all` | Revoke all other sessions. Body: `{ except_current: true }`. See `index.js:97`. |

## Session preferences

`setupSessionSettings()` manages these controls. Each control restores from `localStorage`, writes back on `change`, and calls `syncSettingToCloud()` for persistence. See `settings.js:14`.

| Element ID | Setting key | `localStorage` key | Default | Description |
|------------|-------------|---------------------|---------|-------------|
| `session-duration` | `session_duration_hours` | `plexichat-session-duration` | `168` | Session length in hours. `select` value. |
| `extend-session-on-activity` | `extend_session_on_activity` | `plexichat-extend-session` | `true` (`!== 'false'`) | Extend the session on activity. Checkbox. |
| `remember-device` | `remember_device` | `plexichat-remember-device` | `false` (`=== 'true'`) | Trust this device. Checkbox. |
| `filter-message-requests` | `filter_message_requests` | `plexichat-filter-message-requests` | `true` (`!== 'false'`) | Filter message requests. Checkbox. |
| `server-invite-privacy` | `server_invite_privacy` | `plexichat-server-invite-privacy` | `everyone` | Who can send you server invites. `select` value. |

The cloud writer uses `PUT /users/@me/settings/bulk`. See `plexichat-client/src/js/api/users.js:268`.

## UI elements

| Element ID | Description |
|------------|-------------|
| `sessions-list` | Container for rendered session items. Items use `data-session-id` and show device name (via `parseUserAgent`), IP, and last active time (via `formatDate`). |
| `revoke-session-btn` | Button in each non-current session row. Delegated listener via `loadSessions()`. |
| `revoke-all-sessions-btn` | Button that triggers `revokeAllSessions()`. |

## Before you begin

* You must be authenticated. `loadSessions()` shows Unable to load sessions when the request returns `result.error`.
* Ensure `#sessions-list` exists in the DOM before calling `loadSessions()`.

## Example

```js
import { loadSessions, setupRevokeAllSessions } from './plexichat-client/src/js/settings/sessions/index.js';
import { setupSessionSettings } from './plexichat-client/src/js/settings/sessions/settings.js';

await loadSessions();
setupRevokeAllSessions();
setupSessionSettings();
```
