# Plexichat client API reference

This reference describes how the Plexichat web client interacts with the Plexichat backend. You import `PlexiAPI` from `src/js/api/index.js`, which assembles domain modules through `src/js/api/facade.js` and sends requests through `src/js/api/core.js`.

## Base URL

You set the base URL to `/api/v1`. Any input URL is normalized to `https://host/api/v1` as implemented in `src/js/api/core.js:189`.

## Authentication

You authenticate with the following methods on `PlexiAPI`:

- `PlexiAPI.register(username, email, password, options)`
- `PlexiAPI.login(username, password)`
- `PlexiAPI.verify2FA(challengeToken, code)`
- `PlexiAPI.refreshToken()`
- `PlexiAPI.logout()`

### OAuth PKCE

You include `code_challenge` with `S256` when you initiate OAuth login. You send `code_verifier` only on the callback. See `src/js/api/auth.js` and server `oauth.py:122` and `schemas/auth.py:210`.

### Token handling

You store the session token in memory as `state.token`. You do not persist it in `localStorage`. You send `Authorization: Bearer <token>` on each request and include `X-Plexichat-Request: 1` on mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).

### API access token header

You check `GET /capabilities` for `access_token_required`. When required, you set `sessionStorage.plexichat_api_access_token` and remove any legacy `localStorage` copy on boot.

## Rate limits

You respect the server rate limits and use the `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` headers. On `429`, you retry after the `Retry-After` delay.

| Scope | Limit | Window | Burst |
| --- | --- | --- | --- |
| Global | 25000 | 60 seconds | 5000 |
| Per user | 10000 | 60 seconds | — |
| Per IP | 5000 | 60 seconds | — |

Defined in `config_defaults.py:273`. Do not use 100, 120, or 60.

## Gateway (WebSocket)

You connect to `/gateway`, not `/ws`. See `gateway.py:261` and `vite.config.js:246`. In production, you use `wss://host/gateway` and request a one-time ticket via `POST /auth/ws-ticket`.

### Opcodes

| Op | Name | Purpose |
| --- | --- | --- |
| 0 | `DISPATCH` | Server event |
| 1 | `HEARTBEAT` | Ping |
| 2 | `IDENTIFY` | Authenticate |
| 3 | `PRESENCE_UPDATE` | Update presence |
| 4 | `VOICE_STATE_UPDATE` | Voice state |
| 6 | `RESUME` | Resume session |
| 7 | `RECONNECT` | Reconnect |
| 8 | `REQUEST_GUILD_MEMBERS` | Request members |
| 9 | `INVALID_SESSION` | Bad session |
| 10 | `HELLO` | Hello |
| 11 | `HEARTBEAT_ACK` | Pong |
| 12 | `SERVER_STATUS` | Server state |
| 13 | `VERSION_CHECK` | Version check |
| 20 | `VOICE_CONNECT` | Join voice |
| 21 | `VOICE_DISCONNECT` | Leave voice |
| 22 | `VOICE_SDP_OFFER` | SDP offer |
| 23 | `VOICE_SDP_ANSWER` | SDP answer |
| 24 | `VOICE_ICE_CANDIDATE` | ICE candidate |
| 25 | `VOICE_SPEAKING` | Speaking state |
| 26 | `VOICE_QUALITY` | Quality update |
| 30 | `INTERACTION_CREATE` | Create interaction |
| 31 | `INTERACTION_RESPONSE` | Respond to interaction |
| 40 | `TYPING_START` | Start typing |
| 41 | `TYPING_STOP` | Stop typing |
| 50 | `RATCHET_UPDATE` | Encryption ratchet |
| 60 | `ARTIFACT_SUBSCRIBE` | Subscribe to artifact |
| 61 | `ARTIFACT_UNSUBSCRIBE` | Unsubscribe artifact |
| 62 | `ARTIFACT_OP` | Artifact operation |
| 63 | `ARTIFACT_SYNC` | Artifact sync |
| 64 | `SUM_SUBSCRIBE` | Subscribe to workbook |
| 65 | `SUM_UNSUBSCRIBE` | Unsubscribe workbook |
| 66 | `SUM_OP` | Workbook operation |
| 67 | `SUM_SYNC` | Workbook sync |

Defined in `src/js/websocket.js:7`. Opcodes `50` and `60`–`67` handle encryption ratchet and real-time fabric.

### Intents

You set `intents: 3178495` on `IDENTIFY` and include the following privileged intents:

| Bit | Value | Intent |
| --- | --- | --- |
| `1<<1` | `2` | `GUILD_MEMBERS` |
| `1<<8` | `256` | `GUILD_PRESENCES` |
| `1<<20` | `1048576` | `ARTIFACTS` |
| `1<<21` | `2097152` | `SUMS` |

You also include the default non-privileged intents. You need `ARTIFACTS` and `SUMS` for real-time fabric updates.

## Health and version

| Purpose | Request |
| --- | --- |
| General health | `GET /health` |
| Readiness | `GET /api/v1/ready` (see `health.py:18`) |
| Client/server versions | `GET /version` |
| Version negotiation | `POST /version/negotiate` |
| Feature flags | `GET /capabilities` |

## Users and presence

| Purpose | Request |
| --- | --- |
| Get your profile | `GET /users/@me` |
| Update your profile | `PATCH /users/@me` |
| Get another user | `GET /users/{id}` |
| Get all unread counts | `GET /users/@me/unread` |
| Update DM settings | `PATCH /users/@me/messaging-settings` |

### Presence

You update presence with `PlexiAPI.updatePresence(status, customStatus, customEmoji)` over the gateway. A `404` response from the presence endpoint does not mean the user is offline. See `presence.py:379`.

## Servers and channels

| Purpose | Request |
| --- | --- |
| List servers | `GET /servers/` |
| Create server | `POST /servers/` |
| Get server | `GET /servers/{id}` |
| Update server | `PATCH /servers/{id}` |
| Delete server | `DELETE /servers/{id}` |
| Leave server | `POST /servers/{id}/leave` |
| List channels | `GET /servers/{id}/channels` |
| Create channel | `POST /servers/{id}/channels` |

### Channel model

You use `channel_type`, not `type`. See `schemas/servers.py:85`. The `read_by` field uses the `ReaderInfo` type. See `messages.py:94`.

## Messages

| Action | Method and path |
| --- | --- |
| List | `GET /channels/{id}/messages?limit=&before=&after=` |
| Send | `POST /channels/{id}/messages` |
| Edit | `PATCH /channels/{id}/messages/{msgId}` |
| Delete one | `DELETE /channels/{id}/messages/{msgId}` |
| Delete many | `POST /channels/{id}/messages/bulk-delete` |
| Get unread count | `GET /channels/{id}/messages/unread` |
| Mark unread | `POST /channels/{id}/messages/mark-unread` |
| Last read | `GET /channels/{id}/messages/last-read` |
| Acknowledge | `POST /channels/ack/bulk` |
| Search | `GET /channels/{id}/messages/search?content=&limit=` |

You batch acknowledgements with `PlexiAPI.acknowledgeMessages(channelId, messageId)` and fetch the last read position with `PlexiAPI.getLastRead(channelId)`.

## Other channel features

- Pin: `PUT /channels/{id}/pins/{msgId}`
- Unpin: `DELETE /channels/{id}/pins/{msgId}`
- Typing indicator: `POST /channels/{id}/typing`
- Slowmode: `PUT /features/channels/{id}/slowmode`

## Reactions

- Add: `PUT /channels/{id}/messages/{msgId}/reactions/{emoji}`
- Remove: `DELETE /channels/{id}/messages/{msgId}/reactions/{emoji}`

## Media

| Purpose | Request |
| --- | --- |
| Upload avatar | `POST /users/@me/avatar` |
| Upload attachment | `POST /channels/{id}/attachments` |
| Create upload session | `POST /media/upload/session` |
| Upload chunk | `POST /media/upload/chunk/{sessionId}` |
| Complete upload | `POST /media/upload/complete/{sessionId}` |
| Proxy media | `GET /media/proxy?url=` (see `media.py:465`) |

You use chunked upload for large files: create a session, upload chunks, then complete the session.

## Webhooks

| Purpose | Request |
| --- | --- |
| Create | `POST /webhooks` |
| Get one | `GET /webhooks/{id}` |
| Update | `PATCH /webhooks/{id}` |
| Delete | `DELETE /webhooks/{id}` |
| Regenerate token | `POST /webhooks/{id}/regenerate-token` |
| List for channel | `GET /channels/{id}/webhooks` |
| List for server | `GET /servers/{id}/webhooks` |

Defined in `webhooks.py:59`.

## Settings

| Purpose | Request |
| --- | --- |
| Get all | `GET /users/@me/settings` |
| Get one | `GET /users/@me/settings/{key}` |
| Set one | `PUT /users/@me/settings/{key}` |
| Set many | `PUT /users/@me/settings/bulk` (see `settings.py:147`) |
| Delete | `DELETE /users/@me/settings/{key}` |

You set multiple settings at once with `PlexiAPI.setSettingsBulk(settings)`.

## Roles and permissions

| Purpose | Request |
| --- | --- |
| List roles | `GET /servers/{id}/roles` |
| Create role | `POST /servers/{id}/roles` |
| Update role | `PATCH /servers/{id}/roles/{roleId}` |
| Delete role | `DELETE /servers/{id}/roles/{roleId}` |
| Assign role | `PUT /servers/{id}/members/{memberId}/roles/{roleId}` |
| Remove role | `DELETE /servers/{id}/members/{memberId}/roles/{roleId}` |

You check permission scopes in `permissions.py:42`. The server rejects the wildcard `*` in RBAC. See `roles.py:201`.

## Admin

You access admin sub-routers under `/admin` (see `__init__.py:13`):

- `/admin/security` — Blocked IPs and force logout
- `/admin/users` — User management
- `/admin/servers` — Server management
- `/admin/reports` — Reports queue
- `/admin/audit-logs` — Audit logs

You need an admin scope for each admin route.

## Caching

You cache `GET` results in memory and persist stable data in `localStorage`. You invalidate the cache on `POST`, `PATCH`, and `DELETE`. You clear matching entries with `PlexiAPI.invalidateCache(pattern)`.

## Feature expansion routes

These live endpoints are mounted under `/features` (see `api/routes/features/__init__.py`):

| Purpose | Request |
| --- | --- |
| Bookmark a message | `POST /features/bookmarks` |
| Remove a bookmark | `DELETE /features/bookmarks/{messageId}` |
| List your bookmarks | `GET /features/bookmarks?conversation_id=` |
| Forward a message | `POST /features/forward` |
| Schedule a message | `POST /features/scheduled-messages` |
| List scheduled messages | `GET /features/scheduled-messages?conversation_id=&status=` |
| Cancel a scheduled message | `DELETE /features/scheduled-messages/{scheduledId}` |

## Endpoints that do not exist

Do not call the following end-user endpoints; they do not exist:

- Trusted devices APIs
- Per-session duration controls
