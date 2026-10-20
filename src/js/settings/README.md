# Settings

The `src/js/settings/` module centralizes all user settings. It provides a single entry point that initializes every settings section, syncs state between local storage and the cloud, and binds UI handlers.

## File structure

| Path | Description |
|---|---|
| `index.js` | Main entry point. Call `init()` to initialize all sections. |
| `state.js` | Shared mutable state (`currentUser`, `currentPasskeys`). |
| `types.js` | JSDoc type definitions for settings data. |
| `utils.js` | Helpers such as `escapeHtml`, `showToast`, `applyTheme`, and `syncSettingToCloud`. |
| `bootstrap.js` | Binds `DOMContentLoaded` listeners for all sections. |
| `account/` | Manages account data and GDPR data export. |
| `profile/` | Edits avatar, status, and presence. |
| `security/` | Manages 2FA and passkeys. |
| `sessions/` | Lists and revokes sessions. |
| `appearance/` | Controls theme and layout. |
| `privacy/` | Toggles privacy options. |
| `connection/` | Configures server address and tests connectivity. |
| `feedback/` | Submits user feedback. |
| `applications/` | Creates and manages bot applications. |
| `artifacts/` | Configures Plexiscribe, Plexiscript, Whiteboard, and Plexisum. |

## Before you begin

Ensure `window.PLEXICHAT_API_READY` is resolved before calling API helpers. The module resolves the API URL from `window.PLEXICHAT_CONFIG.serverUrl` or `localStorage` and initializes `PlexiAPI` automatically.

## Initialize the settings page

To initialize the settings page, import `init` and call it when the DOM is ready:

```javascript
import { init } from './js/settings/index.js';

document.addEventListener('DOMContentLoaded', async () => {
  await init();
});
```

## Initialization sequence

`init()` runs the following steps in order:

1.  Resolve the API URL from `window.PLEXICHAT_CONFIG.serverUrl` or `localStorage`.
2.  Initialize `PlexiAPI` and wait for readiness.
3.  Set up navigation and forms.
4.  Load the saved theme from `localStorage`.
5.  Load the current user with `initAccount()`.
6.  Restore the presence selection from `localStorage`.
7.  Load cloud settings with `loadCloudSettingsForSettingsPage()`.
8.  Load 2FA status, applications, sessions, and server configuration.
9.  Set up theme, privacy, passkeys, feedback, and voice settings.

## Exports

| Function | Description |
|---|---|
| `init()` | Initialize the entire settings page. |
| `setupNavigation()` | Handle sidebar navigation. |
| `setupForms()` | Bind form handlers. |
| `loadUser()` | Fetch the current user from `GET /api/v1/users/@me`. |
| `load2FAStatus()` | Fetch 2FA status. |
| `loadPasskeys()` | Fetch registered passkeys. |
| `loadSessions()` | Fetch active sessions. |
| `loadServerConfig()` | Load the server address from config and storage. |
| `checkConnection()` | Test connectivity to the server. |
| `setupTheme()` / `loadSavedTheme()` | Apply and persist the theme. |
| `syncSettingToCloud()` | Sync a single setting to the cloud. |
| `loadApplications()` | List bot applications. |

## API endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/users/@me/settings` | Fetch all cloud settings. |
| `GET` | `/api/v1/users/@me/settings/{key}` | Fetch a single setting. |
| `PUT` | `/api/v1/users/@me/settings/{key}` | Create or update a single setting. |
| `PUT` | `/api/v1/users/@me/settings/bulk` | Update multiple settings atomically (see `settings` bulk handler, line 147). |
| `DELETE` | `/api/v1/users/@me/settings/{key}` | Delete a single setting. |
| `GET` | `/api/v1/users/{id}/presence` | Fetch presence. Returns `404` when the user has no visible presence (see `presence.py:379`). |
| `PUT` | `/api/v1/users/@me/presence` | Update the current user's presence. |
| `DELETE` | `/api/v1/channels/{id}/messages/bulk-delete` | Delete multiple messages in one request. |
| `GET` | `/api/v1/media/proxy/{id}` | Fetch media through the media proxy (line 465). |
| `GET` | `/api/v1/webhooks/{id}` | Manage webhooks (line 59). |

## Data shapes

*   `channel_type` — Use `channel_type` for channels (see `servers.py:87`). The legacy `type` field is not used.
*   `read_by` — An array of `ReaderInfo` objects (see `messages.py:94`).
*   `dataExport` — Statuses include `pending`, `ready`, and `expired`.

## Result handling

`PlexiAPI` *resolves* with `{error}` instead of throwing, so a loader has to
inspect the result before it renders or publishes anything. An error object is
truthy, which is how `const passkeys = await PlexiAPI.listPasskeys();
currentPasskeys = passkeys || []` kept the refusal, published it as the shared
passkey list and then threw from `.map` on the way to the panel. `loadPasskeys()`
in `security/passkeys.js` and in `modules/settings/settings-sessions.js` now check
`Array.isArray` first, report the refusal in the panel and leave the published
list untouched -- the panel says what happened, and the rename/revoke lookups
that search that list keep working.

## Gateway and health

*   WebSocket gateway: `/gateway` (see `gateway.py:261`).
*   Readiness probe: `GET /api/v1/ready` (see `health.py:18`).
*   Full health check: `GET /api/v1/health`.

## Rate limits

Default limits are defined in `config_defaults.py:270`:

| Scope | Requests | Window |
|---|---|---|
| Global | 25000 | 60 seconds |
| Per user | 10000 | 60 seconds |
| Per IP | 5000 | 60 seconds |

Handle `429 Too Many Requests` with a retry.

## Configuration keys

| Key | Line | Default value |
|---|---|---|
| `server.host` | 54 | `127.0.0.1` |
| `api_prefix` | 131 | `/api/v1` |
| `tls` | 599 | TLS object with `enabled`, `cert_path`, `key_path` |
| `voice.sfu_backend` | 399 | `aiortc` |

## Platform versions

| Component | Version |
|---|---|
| PostgreSQL | 18 |
| Valkey | 9.1.1 |
| Python | 3.14 |

## Gateway protocol

| Field | Value |
|---|---|
| Opcodes | 50, 60, 61, 62, 63, 64, 65, 66, 67 |
| Intents | 20, 21 |

Request intents when opening the gateway connection.

## Security

*   OAuth PKCE uses `code_challenge` method `S256` (see `oauth.py:128`). Do not use `plain`.
*   RBAC rejects wildcard `*` permissions (see `roles.py:200`). Use explicit permissions.

## Related files

*   `src/js/settings/appearance/index.js` — Appearance implementation.
*   `src/js/settings/account/index.js` — Account logic.
*   `src/js/settings/connection/index.js` — Connection logic.
*   `src/js/settings/applications/index.js` — Applications logic.
