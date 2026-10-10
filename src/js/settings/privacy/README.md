# Privacy settings

Configure privacy, direct message behavior, and telemetry.

## Overview

The privacy module lets you control who can contact you, how direct messages behave on startup, and whether the client sends usage data. It uses two storage paths: messaging settings are sent to `PATCH /users/@me/messaging-settings` (for real-time validation), and all other keys are synced through the canonical debounced writer `syncSettingToCloud()` in `plexichat-client/src/js/settings/utils.js:186` (re-exported from `plexichat-client/src/js/ui/theme.js`). That writer coalesces `PUT /users/@me/settings/bulk` calls and routes messaging keys to the validated messaging API. You do not call either API directly in most cases — the handlers do it for you.

Related code: `plexichat-client/src/js/settings/privacy/index.js:14`, `plexichat-client/src/js/settings/privacy/toggles.js:15`, `plexichat-client/src/js/settings/privacy/toggles.js:87`, `plexichat-client/src/js/settings/privacy/toggles.js:131`.

## Files

| File | Description |
|------|-------------|
| `index.js` | Entry point that calls all setup functions. |
| `toggles.js` | Toggle and select handlers for privacy, DM behavior, and telemetry. |

## Exports

### `index.js`

| Export | Description |
|--------|-------------|
| `initPrivacy()` | Initializes the privacy section. Calls `setupPrivacyToggles()`, `setupDefaultDMSettings()`, and `setupTelemetrySettings()`. See `index.js:14`. |

Re-exports `setupPrivacyToggles`, `setupDefaultDMSettings`, and `setupTelemetrySettings` for callers that initialize sections individually.

### `toggles.js`

| Export | Description |
|--------|-------------|
| `setupPrivacyToggles()` | Binds change listeners for DM, friend request, activity, read receipt, typing, compact, online status, and profile visibility controls. See `toggles.js:15`. |
| `setupDefaultDMSettings()` | Initializes the default DM behavior select and the fixed DM ID input. Persists to `localStorage` and syncs `default_dm_behavior` and `fixed_dm_id` to the cloud. See `toggles.js:87`. |
| `setupTelemetrySettings()` | Initializes the telemetry toggle. Defaults to enabled when no stored value exists. Persists to `localStorage` and calls `PlexiTelemetry.setEnabled()` if available. See `toggles.js:131`. |

## Settings handled

### Messaging settings (`PATCH /users/@me/messaging-settings`)

These keys are validated server-side. See `plexichat-client/src/js/api/users.js:306`, `plexichat-client/src/js/api/users.js:315`.

| UI element | Setting key | Values | Notes |
|------------|-------------|--------|-------|
| `allow-dms` | `allow_dms_from` | `everyone` or `friends` | The checkbox maps `checked=true` to `everyone` and `checked=false` to `friends`. Sent via `PlexiAPI.updateMessagingSettings()`. See `toggles.js:16`. |
| `read-receipts` | `read_receipts_enabled` | `true` or `false` | Boolean. See `toggles.js:44`. |
| `typing-indicators` | `typing_indicators_enabled` | `true` or `false` | Boolean. See `toggles.js:49`. |
| `compact-messages` | `compact_messages_enabled` | `true` or `false` | Boolean. Also persisted to `localStorage` key `plexichat-compact-messages-enabled`. See `toggles.js:54`. |

### Cloud-synced settings (`PUT /users/@me/settings/bulk` via `syncSettingToCloud`)

| UI element | Setting key | Values | Notes |
|------------|-------------|--------|-------|
| `allow-friend-requests` | `allow_friend_requests` | `"true"` or `"false"` | Synced as string. See `toggles.js:34`. |
| `show-activity` | `show_activity_status` | `"true"` or `"false"` | Synced as string. See `toggles.js:39`. |
| `show-online-status` | `show_online_status` | `"true"` or `"false"` | Synced as string. See `toggles.js:60`. |
| `profile-visibility` | `profile_visibility` | `everyone`, `friends`, `servers`, `none` | The server enforces this at read time in `GET /users/{user_id}/profile` via `_get_profile_visibility()` (`src/api/routes/features/profiles.py`). Do not rename option values without updating that mapping. See `toggles.js:65`. |
| `default-dm-behavior` | `default_dm_behavior` | `last`, `fixed`, or other local value | Also stored in `localStorage` key `plexichat-default-dm-behavior`. See `toggles.js:112`. |
| `fixed-dm-id` | `fixed_dm_id` | string (user or channel ID) | Visible only when behavior is `fixed`. Stored in `localStorage` key `plexichat-fixed-dm-id`. See `toggles.js:104`. |

### Local-only settings

| UI element | Storage | Notes |
|------------|---------|-------|
| `send-telemetry` | `localStorage` key `plexichat-telemetry-enabled` | Defaults to `true` when no value is stored. Calls `PlexiTelemetry.setEnabled()` when available. See `toggles.js:135`. |

## Before you begin

Ensure the settings DOM is rendered and the corresponding element IDs exist. You must be authenticated for `syncSettingToCloud()` and `updateMessagingSettings()` to persist; otherwise values remain local until the next sync.

## Example

```js
import { initPrivacy } from './plexichat-client/src/js/settings/privacy/index.js';

initPrivacy();
```
