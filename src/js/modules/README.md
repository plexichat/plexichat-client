# Client modules

Use this guide to work with feature modules in the client. Each module owns a single domain.

## Structure

| Directory | Purpose |
|-----------|---------|
| `messages/` | Message lifecycle, scroll, and UI |
| `servers/` | Servers and channels |
| `settings/` | User settings with bulk API |

## Purpose

* Keep each module self-contained with its own state, DOM, and events.
* Register public exports on `window.*` for global access.
* Share data through `AppState` and `PlexiAPI`.

## Key conventions

### Channel schema

Use `channel_type`, not `type`. See `plexichat/src/api/schemas/servers.py:87`.

### Message schema

`read_by` is an array of `ReaderInfo` objects. Each object contains `id`, `username`, and `avatar_url`. Do not treat `read_by` as an array of strings. See `plexichat/src/api/schemas/messages.py:94`.

### Supported routes

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/channels/{id}/messages/bulk-delete` | Delete multiple messages |
| `GET` | `/channels/{id}/messages/last-read` | Get last read position |
| `GET` | `/media/proxy` | Proxy remote media — see `plexichat/src/api/routes/media.py:465` |
| `GET` | `/api/v1/media/attachments/{filename}` | Fetch a signed media attachment |
| `PATCH` | `/webhooks/{id}` | Edit a webhook — see `plexichat/src/api/routes/webhooks.py:59` |
| `POST` | `/webhooks/{id}/regenerate-token` | Rotate the webhook token — see `plexichat/src/api/routes/webhooks.py:59` |
| `PUT` | `/users/@me/settings/bulk` | Update multiple settings — see `plexichat/src/api/routes/settings.py:147` |

### Presence

`GET /users/{id}/presence` can return `404` when you lack access. Treat `404` as no access, not as offline. See `plexichat/src/api/routes/presence.py:379`.

### Gateway and health

* Gateway WebSocket: `/gateway`. See `plexichat/src/api/websocket/gateway.py:261`.
* Health check: `GET /api/v1/ready`. See `plexichat/src/api/routes/health.py:18`.
* Opcodes `50` and `60–67` are valid. See `plexichat/src/api/websocket/opcodes.py:40`.
* Intents `20` (`ARTIFACTS`) and `21` (`SUMS`) are valid. See `plexichat/src/core/events/types.py:120`.

### Infrastructure

Target versions: Postgres `18-alpine`, Valkey `9.1.1`, and Python `3.14`.

### Configuration

| Incorrect key | Correct key | Defined in |
|---------------|-------------|------------|
| `api.host` | `server.host` | `config_defaults.py:70` |
| `api.prefix` | `api_prefix` | `config_defaults.py:130` |
| `api.ssl` | `tls` | `config_defaults.py:618` |
| `mediasoup` | `aiortc` | `config_defaults.py:396` |

### RBAC

The server rejects wildcard scopes (`*`, `users.*`). See `plexichat/src/api/routes/admin/roles.py:200`.

## Related code

* `plexichat-client/src/js/modules/messages/` — Message implementation
* `plexichat-client/src/js/modules/servers/` — Server and channel implementation
* `plexichat-client/src/js/modules/settings/` — Settings implementation
