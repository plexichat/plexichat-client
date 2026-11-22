# Settings applications module

The `src/js/settings/applications/` module manages bot applications. Use it to create, edit, delete, and view bot tokens.

## File structure

| File | Description |
|---|---|
| `index.js` | Handles all application and bot logic. |

## Exports

| Export | Description |
|---|---|
| `loadApplications()` | Fetch and render the application list. |
| `showAppForm(app)` | Show the create or edit form. Pass `null` to create. |
| `editApplication(appId)` | Fetch a single application and open the edit form. |
| `deleteApplication(appId)` | Delete an application after confirmation. |
| `showBotToken(appId)` | Fetch and display the bot token. |
| `setupApplicationHandlers()` | Bind all buttons and form handlers. |
| `initApplications()` | Initialize the applications section. |

## UI elements

| Element | Description |
|---|---|
| `#applications-list` | Renders application cards. |
| `#create-app-btn` | Opens the create form. |
| `#app-form-container` | Shows or hides the form. |
| `#app-form` | Submits `name`, `description`, `icon`, and `capabilities`. |
| `#app-token-container` | Shows the token panel. |
| `#bot-token-value` | Displays the token (masked by default). |
| `#bot-token-onetime-hint` | One-time "copy it now" warning shown only while a freshly issued secret is available. |
| `#copy-token-btn` | Copies the token to the clipboard. |
| `#reveal-token-btn` | Toggles token visibility. |
| `#regenerate-token-btn` | Regenerates the token. |

## Capabilities

Set these fields in the form payload:

*   `bot_public` — Whether the bot is public or private.
*   `capabilities.message_read` — Allow message read.
*   `capabilities.slash_commands` — Allow slash commands.
*   `capabilities.interaction_components` — Allow interaction components.

Send the payload to `POST /api/v1/applications` or `PATCH /api/v1/applications/{id}`.

## API endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/applications` | List your applications. |
| `POST` | `/api/v1/applications` | Create an application. |
| `GET` | `/api/v1/applications/{id}` | Fetch a single application. |
| `PATCH` | `/api/v1/applications/{id}` | Update a single application. |
| `DELETE` | `/api/v1/applications/{id}` | Delete a single application. |
| `GET` | `/api/v1/applications/{id}/bot-token` | Fetch the bot token. The token is shown only once at creation. |
| `POST` | `/api/v1/applications/{id}/regenerate-secret` | Regenerate the bot token. |
| `GET` | `/api/v1/webhooks` | List webhooks (line 59). |
| `POST` | `/api/v1/channels/{id}/messages/bulk-delete` | Delete multiple messages in one request. |
| `GET` | `/api/v1/media/proxy/{id}` | Proxy media files (line 465). |

## Token handling

*   The UI masks the token after fetching it.
*   A freshly issued token (or a regenerated secret) surfaces a one-time "copy it now" warning; the warning is hidden again on mask, panel hide and app/account switch.
*   The raw token is stored in `dataset.token`.
*   Deleting an application clears the stored token.
*   If the token was already shown once, the UI displays a help message instead of the token. Regenerate the token to get a new one.

## Data shapes

*   Channels use `channel_type` (see `servers.py:87`).
*   Messages include `read_by` as an array of `ReaderInfo` objects (see `messages.py:94`).
*   Application `capabilities` are booleans.

## Security

*   OAuth PKCE requires `code_challenge` method `S256` (see `oauth.py:128`). The server rejects `plain` challenges.
*   RBAC rejects wildcard `*` at `roles.py:200`. Use explicit permissions.

## Rate limits

Limits are defined in `config_defaults.py:270`:

| Scope | Requests | Window |
|---|---|---|
| Global | 25000 | 60 seconds |
| Per user | 10000 | 60 seconds |
| Per IP | 5000 | 60 seconds |

The server returns `429` when a limit is exceeded. The UI retries and shows a toast.

## Configuration

| Key | Line | Default value |
|---|---|---|
| `server.host` | 54 | `127.0.0.1` |
| `api_prefix` | 131 | `/api/v1` |
| `voice.sfu_backend` | 399 | `aiortc` |

## Platform and gateway

| Component | Value |
|---|---|
| PostgreSQL | 18 |
| Valkey | 9.1.1 |
| Python | 3.14 |
| Gateway | `/gateway` (see `gateway.py:261`) |
| Health readiness | `/api/v1/ready` (see `health.py:18`) |
| Opcodes | 50, 60–67 |
| Intents | 20, 21 |

## Example

```javascript
import { loadApplications, setupApplicationHandlers } from './js/settings/applications/index.js';

setupApplicationHandlers();
await loadApplications();
```
