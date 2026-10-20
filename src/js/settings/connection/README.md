# Settings connection module

The `src/js/settings/connection/` module configures the server connection. Use it to save the server address and test connectivity.

## File structure

| File | Description |
|---|---|
| `index.js` | Load server config, save the address, and test the connection. |

## Exports

| Export | Description |
|---|---|
| `initConnection()` | Load config, bind the form, and check the connection. |
| `loadServerConfig()` | Load the server address from `window.PLEXICHAT_CONFIG` or `localStorage`. |
| `checkConnection()` | Test the server with `GET /api/v1/health` or `GET /api/v1/ready`. |
| `setupServerConfigForm()` | Bind the save handler for `#server-config-form`. |
| `setupCheckConnectionButton()` | Bind the handler for `#check-connection-btn`. |

## UI elements

| Element | Description |
|---|---|
| `#server-address` | Input for the server address. |
| `#server-config-form` | Form that submits the address. |
| `#check-connection-btn` | Triggers `checkConnection()`. |
| `#connection-indicator` | Shows `online`, `offline`, or `checking` status. |
| `#connection-status-text` | Displays status text. |

## Usage

Call `initConnection()` on page load. To change the server address, update the input and submit the form. To verify connectivity, click **Check connection**.

```javascript
import { initConnection } from './js/settings/connection/index.js';

initConnection();
```

## Server address resolution

The module resolves the address in this order:

1.  Use `window.PLEXICHAT_CONFIG.serverUrl` if set.
2.  Use `localStorage` keys `plexichat_server_url` or `plexichat-server-address`.
3.  Fall back to `window.PLEXICHAT_API_URL` or `http://localhost:8000`.

The module adds `https://` when the scheme is missing and strips trailing slashes. If `window.PLEXICHAT_CONFIG.hideServerField` is `true`, the field is disabled.

## Health and gateway endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/ready` | Readiness probe. Use for container checks (see `health.py:18`). |
| `GET` | `/api/v1/health` | Full health check with version and metrics. |
| `GET` | `/api/v1/version` | Fetch the server version string. |
| `WS` | `/gateway` | Open the WebSocket gateway (see `gateway.py:261`). |

`checkConnection()` uses `GET /api/v1/health` by default and `GET /api/v1/ready` for a lightweight probe.

## Configuration keys

Keys are defined in `config_defaults.py`:

| Key | Line | Default |
|---|---|---|
| `server.host` | 54 | `127.0.0.1` |
| `server.port` | 54 | `8000` |
| `api.api_prefix` | 131 | `/api/v1` |
| `tls.enabled` | 599 | `false` with `cert_path` and `key_path` |
| `voice.sfu_backend` | 399 | `aiortc` |

Build the API URL as `https://{server.host}:{port}{api_prefix}`.

## Rate limits

Limits are defined in `config_defaults.py:270`:

| Scope | Requests | Window |
|---|---|---|
| Global | 25000 | 60 seconds |
| Per user | 10000 | 60 seconds |
| Per IP | 5000 | 60 seconds |

The server returns `429` when a limit is exceeded.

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

Send intents when connecting to `/gateway`.

## Data shapes

*   Channels use `channel_type` (see `servers.py:87`).
*   Messages include `read_by` as `ReaderInfo` arrays (see `messages.py:94`).

## Related endpoints

| Feature | Path | Reference |
|---|---|---|
| Settings bulk update | `PUT /api/v1/users/@me/settings/bulk` | line 147 |
| Webhooks | `/api/v1/webhooks` | line 59 |
| Media proxy | `/api/v1/media/proxy` | line 465 |
| Bulk delete | `/api/v1/channels/{id}/messages/bulk-delete` | server messages route |

## Security

*   OAuth PKCE requires `code_challenge` method `S256` (see `oauth.py:128`).
*   RBAC rejects wildcard `*` at `roles.py:200`. Use explicit permissions.
*   `GET /api/v1/users/{id}/presence` returns `404` when the user has no visible presence (see `presence.py:379`). Treat this as offline, not as an error.
