# JavaScript architecture

Learn how the client codebase is organized, which entry points to use, and which conventions to follow.

## Overview

The client is built with Vite and organized into entry points and feature modules. You access cross-chunk functionality through globals registered on `window`.

## Directory structure

```text
js/
├── entry-login.js            # Login page initialization
├── entry-main.js             # Main app initialization
├── entry-register.js         # Registration flow
├── entry-settings.js         # Settings page
├── entry-oauth-callback.js   # OAuth callback handler
├── api/                      # PlexiAPI facade for API calls
├── friends/                  # Friends feature (ES modules)
├── modules/messages/         # Message lifecycle
├── modules/servers/          # Servers and channels
├── modules/settings/         # User settings
├── crypto.js                 # End-to-end encryption
├── servers.js                # Server list
├── state.js                  # Application state
├── websocket.js              # Gateway connection
├── voice.js                  # WebRTC voice
├── notifications.js          # Browser notifications
└── channels.js               # Channel handling
```

## Entry points

| Entry | Description |
|-------|-------------|
| `entry-login.js` | Run the login flow and initiate PKCE |
| `entry-main.js` | Initialize the app, state, gateway, and friends |
| `entry-register.js` | Create accounts and validate passwords |
| `entry-settings.js` | Load settings and save them with the bulk API |
| `entry-oauth-callback.js` | Complete the OAuth flow with `code_verifier` |

### OAuth PKCE

* At login start, you send `code_challenge` with `code_challenge_method: S256`. Do not send `code_verifier` at this step. See `plexichat/src/api/routes/auth/oauth.py:128`.
* At callback, you send `code_verifier`. The server verifies it against the stored challenge. See `plexichat/src/api/schemas/auth.py:274`.
* The server supports only `S256`. It rejects other challenge methods.

## Gateway and health

| Check | Method and path | Details |
|-------|-----------------|---------|
| Gateway | WebSocket `/gateway` | Gateway connection — see `plexichat/src/api/websocket/gateway.py:261` |
| Health | `GET /api/v1/ready` | Readiness probe — see `plexichat/src/api/routes/health.py:18` |

Use `/gateway` for the gateway path. Do not use `/ws/`. You define opcode constants in `plexichat-client/src/js/websocket.js` as `WS_OPCODES`.

### Opcodes

| Code | Name |
|------|------|
| 50 | `RATCHET_UPDATE` |
| 60 | `ARTIFACT_SUBSCRIBE` |
| 61 | `ARTIFACT_UNSUBSCRIBE` |
| 62 | `ARTIFACT_OP` |
| 63 | `ARTIFACT_SYNC` |
| 64 | `SUM_SUBSCRIBE` |
| 65 | `SUM_UNSUBSCRIBE` |
| 66 | `SUM_OP` |
| 67 | `SUM_SYNC` |

Defined in `plexichat/src/api/websocket/opcodes.py:40`.

### Intents

| Code | Name |
|------|------|
| 20 | `ARTIFACTS` |
| 21 | `SUMS` |

Defined in `plexichat/src/core/events/types.py:120`. The default intents value `3178495` includes artifacts and sums.

## Channel and message schema

* Use `channel_type`, not `type`. See `plexichat/src/api/schemas/servers.py:87`.
* `read_by` is an array of `ReaderInfo` objects. Each object contains `id`, `username`, and `avatar_url`. Do not treat `read_by` as plain strings. See `plexichat/src/api/schemas/messages.py:94`.

## Rate limits

| Scope | Limit | Window | Burst |
|-------|-------|--------|-------|
| Global | 25000 | 60 seconds | 5000 |
| User | 10000 | 60 seconds | 2500 |
| Channel | 5000 | 60 seconds | — |

Defined in `plexichat/src/config_defaults.py:270`. Use the config file as the source of truth.

## Infrastructure

| Service | Version |
|---------|---------|
| Postgres | `18-alpine` — see `docker-compose.yml` (`db` service) |
| Valkey | `9.1.1` |
| Python | `3.14` |

## Configuration keys

| Incorrect key | Correct key | Defined in |
|---------------|-------------|------------|
| `api.host` | `server.host` | `config_defaults.py:70` |
| `api.port` | `server.port` | `config_defaults.py:70` |
| `api.workers` | `server.reload` | `config_defaults.py:70` |
| `api.prefix` | `api_prefix` | `config_defaults.py:130` |
| `api.ssl` | `tls` | `config_defaults.py:618` |
| `mediasoup` | `aiortc` | `config_defaults.py:396` |

`CORS` remains a flat key, not nested. The SFU implementation uses `aiortc`.

## RBAC

* The server rejects wildcard scopes such as `*` and `users.*`. See `plexichat/src/api/routes/admin/roles.py:200`.
* Use scopes defined in `plexichat/src/core/admin/permissions.py:42`. Scopes such as `users.force_password_change`, `servers.ban`, and `reports.resolve` are not valid.

## Build

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the development server |
| `npm run build` | Build for production |
| `npm run preview` | Preview the production build |

## Related code

* `plexichat-client/src/js/websocket.js` — Gateway implementation
* `plexichat-client/src/js/api/index.js` — PlexiAPI facade
