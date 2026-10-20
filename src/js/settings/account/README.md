# Settings account module

The `src/js/settings/account/` module manages account data, account deletion, and GDPR data export. It loads the current user, renders account UI, and syncs cloud settings.

## File structure

| File | Description |
|---|---|
| `index.js` | Initialize the account section and load the current user. |
| `delete.js` | Handle account deletion. |
| `data-export.js` | Handle GDPR data export. |
| `cloud-settings.js` | Load and apply cloud-synced settings. |

## Initialization

Call `initAccount()` on page load. The function runs in this order:

1.  Call `loadCloudSettingsForSettingsPage()` to fetch and apply cloud settings.
2.  Call `loadUser()` to fetch the current user.
3.  Call `updateAccountDisplay()` to render the UI.

## Exports

### `index.js`

| Export | Description |
|---|---|
| `initAccount()` | Initialize the account section. |
| `loadUser()` | Fetch `GET /api/v1/users/@me` and set `currentUser`. |
| `updateAccountDisplay()` | Render username, email, ID, and avatar. |
| `currentUser` | Current user object (read-only). |
| `setCurrentUser(user)` | Set the current user object. |

### `delete.js`

| Export | Description |
|---|---|
| `setupDeleteAccount()` | Bind the delete modal and submit handler. |

### `data-export.js`

| Export | Description |
|---|---|
| `setupDataExport()` | Bind handlers for export request, refresh, download, and cancel. |
| `DATA_EXPORT_STATUS_LABELS` | Map of status keys to display labels. |
| `dataExportFormatBytes(bytes)` | Format bytes as a human-readable string. |
| `dataExportFormatDate(unixSeconds)` | Format a Unix timestamp. |
| `dataExportSaveBlob(blob, filename)` | Save a blob as a file. |

### `cloud-settings.js`

| Export | Description |
|---|---|
| `loadCloudSettingsForSettingsPage()` | Fetch `GET /api/v1/users/@me/settings` and apply theme, font, privacy, and messaging settings to the DOM. |

## UI elements

| Element | Description |
|---|---|
| `#account-username` | Displays the username. |
| `#account-email` | Displays the email address. |
| `#account-id` | Displays the user ID. |
| `#account-avatar` | Renders the avatar. |
| `#delete-account-btn` | Opens the delete confirmation modal. |
| `#delete-account-modal` | Confirms account deletion. |
| `#request-data-export-btn` | Opens the export modal. |
| `#data-export-list` | Lists export requests. |

## API endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/users/@me` | Load the current user. |
| `DELETE` | `/api/v1/users/@me` | Schedule account deletion. Requires password and, if enabled, a 2FA code. |
| `GET` | `/api/v1/users/@me/settings` | Load all cloud settings. |
| `PUT` | `/api/v1/users/@me/settings/bulk` | Sync multiple settings in one call (see settings bulk handler, line 147). |
| `GET` | `/api/v1/data-exports` | List export requests. |
| `POST` | `/api/v1/data-exports` | Request a new export. Limited to one per 24 hours. |
| `POST` | `/api/v1/data-exports/{id}/cancel` | Cancel a pending export. |
| `GET` | `/api/v1/data-exports/{id}/download` | Download a completed export. |

## Data handling

*   Channels use `channel_type` (see `servers.py:87`).
*   Messages include `read_by` as an array of `ReaderInfo` objects (see `messages.py:94`). Each `ReaderInfo` contains `user_id`, `read_at`, and profile fields.

## OAuth and security

*   OAuth PKCE requires `code_challenge` method `S256` (see `oauth.py:128`). Do not use `plain`.
*   RBAC rejects wildcard `*` at `roles.py:200`. Use explicit scopes.

## Presence

*   Fetch presence at `GET /api/v1/users/{id}/presence`.
*   The endpoint returns `404` when a user has no visible presence (see `presence.py:379`). Treat this as offline, not as an error.
*   Privacy gates apply to presence reads.

## Rate limits

Limits are defined in `config_defaults.py:270`:

| Scope | Requests | Window |
|---|---|---|
| Global | 25000 | 60 seconds |
| Per user | 10000 | 60 seconds |
| Per IP | 5000 | 60 seconds |

The server returns `429` when a limit is exceeded.

## Example

```javascript
import { initAccount, loadUser } from './js/settings/account/index.js';
import { setupDeleteAccount } from './js/settings/account/delete.js';
import { setupDataExport } from './js/settings/account/data-export.js';

await initAccount();
setupDeleteAccount();
await setupDataExport();
```
