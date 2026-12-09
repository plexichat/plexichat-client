# Plexichat client API reference

This reference describes how the Plexichat web client talks to the backend. You import `PlexiAPI` from `src/js/api/index.js`, which assembles domain modules through `src/js/api/facade.js` and sends requests through `src/js/api/core.js`.

## Base URL

You set the base URL to `/api/v1`. `normalizeApiBaseUrl` in `src/js/api/core.js:400` defaults to `<origin>/api/v1`, preserves an existing `/api/vN` suffix, and appends `/api/v1` otherwise.

## Authentication

You authenticate with these methods on `PlexiAPI`:

- `PlexiAPI.register(username, email, password, options)`
- `PlexiAPI.login(username, password)`
- `PlexiAPI.verify2FA(challengeToken, code)`
- `PlexiAPI.refreshToken()`
- `PlexiAPI.logout()`

### OAuth with PKCE

You use PKCE for OAuth:

- You send `code_challenge` with `S256` when you initiate login. See `plexichat/src/api/routes/auth/oauth.py` (`oauth_login_init`).
- You send `code_verifier` only on the callback. See `plexichat/src/api/schemas/auth.py` (`OAuthCallbackRequest`).
- You send `redirect_uri` that matches the allow-list exactly. An exact match is required; the server rejects other values.

### Token handling

You store the session token in memory as `state.token`. You do not persist it in `localStorage`. You send `Authorization: Bearer <token>` on each request and you include `X-Plexichat-Request: 1` on mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).

### API access token header

You check `GET /capabilities` for `access_token_required`. When it is required, you set `sessionStorage.plexichat_api_access_token` and you remove any legacy `localStorage` copy on boot.

## Rate limits

You respect server rate limits and you use the `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` headers. When you receive `429`, you retry after the `Retry-After` delay.

| Scope | Limit | Window | Burst | Note |
| --- | --- | --- | --- | --- |
| Global | 25000 | 60 seconds | 5000 | Shared bucket |
| Per user | 10000 | 60 seconds | — | — |
| Per user (burst) | 2500 | — | — | Short burst |
| Per user | 300000 | 1 hour | — | Hourly cap |
| Per user | 5000000 | 1 day | — | Daily cap |
| Per IP | 5000 | 60 seconds | — | — |
| Per IP (burst) | 1500 | — | — | Short burst |

These values are defined in `plexichat/src/config_defaults.py:299`. The limits are not `100`, `120`, or `60`.

## Gateway (WebSocket)

You connect to `/gateway`, not `/ws`. See `plexichat/src/api/websocket/gateway.py` (`gateway_endpoint`) and `plexichat-client/vite.config.js` (`server.proxy` and `preview.proxy`). In production, you use `wss://host/gateway` and you request a one-time ticket with `POST /auth/ws-ticket`.

### Opcodes

You handle these opcodes. All values are defined in `src/js/websocket.js:14`.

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
| 68 | `ARTIFACT_OP_REJECTED` | Artifact op rejected (stale revision) |

Opcodes `50` and `60`–`68` handle the encryption ratchet and real-time fabric. Do not omit them.

### Intents

You set `intents: 3178495` on `IDENTIFY`. This value includes these intents:

| Bit | Value | Intent |
| --- | --- | --- |
| `1<<1` | `2` | `GUILD_MEMBERS` |
| `1<<8` | `256` | `GUILD_PRESENCES` |
| `1<<20` | `1048576` | `ARTIFACTS` |
| `1<<21` | `2097152` | `SUMS` |

You also include the default non-privileged intents. You need `ARTIFACTS` and `SUMS` for real-time fabric updates. Do not omit `1<<20` or `1<<21`.

## Health and version

| Purpose | Request |
| --- | --- |
| General health | `GET /health` |
| Readiness | `GET /api/v1/ready` — see `plexichat/src/api/routes/health.py:40` |
| Client and server versions | `GET /version` |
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

You update presence with `PlexiAPI.updatePresence(status, customStatus, customEmoji)` (`PUT /users/@me/presence`). If the HTTP presence endpoint returns `404`, the user is not offline; the server returns `404` when you are not a friend or do not share a server. See `plexichat/src/api/routes/presence.py:644`. Do not treat `404` as offline.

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

You use `channel_type`, not `type`. See `plexichat/src/api/schemas/servers.py` (`ChannelCreateRequest`). The model includes:

- `channel_type` — the channel type string.
- `read_receipts_enabled` — whether read receipts are enabled.
- `read_by` — an array of `ReaderInfo` objects, not strings. Each entry is `{id, username, avatar_url}`. See `plexichat/src/api/schemas/messages.py` (`MessageResponse`).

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

You batch acknowledgements with `PlexiAPI.acknowledgeMessages(channelId, messageId)` and you fetch the last read position with `PlexiAPI.getLastRead(channelId)`.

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
| Proxy media | `GET /media/proxy?url=` — see `plexichat/src/api/routes/media.py:771` |

You use chunked upload for large files: create a session, upload chunks, then complete the session. You fetch external media through the proxy endpoint to avoid leaking credentials.

## Webhooks

| Purpose | Request |
| --- | --- |
| Create | `POST /webhooks` |
| Get one | `GET /webhooks/{id}` |
| Update | `PATCH /webhooks/{id}` — see `plexichat/src/api/routes/webhooks.py:361` |
| Delete | `DELETE /webhooks/{id}` |
| Regenerate token | `POST /webhooks/{id}/regenerate-token` — see `plexichat/src/api/routes/webhooks.py:134` |
| List for channel | `GET /channels/{id}/webhooks` |
| List for server | `GET /servers/{id}/webhooks` |

## Settings

| Purpose | Request |
| --- | --- |
| Get all | `GET /users/@me/settings` |
| Get one | `GET /users/@me/settings/{key}` |
| Set one | `PUT /users/@me/settings/{key}` |
| Set many | `PUT /users/@me/settings/bulk` — see `plexichat/src/api/routes/settings.py:239` |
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

You check permission scopes in `plexichat/src/core/admin/permissions.py:58`. The server rejects the wildcard `*` in RBAC. See `plexichat/src/core/admin/permissions.py:184`. You must request explicit scopes; do not use `*`.

## Admin

You access admin sub-routers under `/admin` (mounted at `plexichat/src/api/routes/__init__.py:104`):

- `/admin/security` — blocked IPs and force logout
- `/admin/users` — user management
- `/admin/audit/logs` — audit logs

Reports are separate: the reports router has prefix `/reports` (`plexichat/src/api/routes/reports.py:24`) and is mounted at the API root, not under `/admin`.

You need an admin scope for each admin route.

## Caching

You cache `GET` results in memory and you persist stable data in `localStorage`. You invalidate the cache on `POST`, `PUT`, `PATCH`, and `DELETE`. You clear matching entries with `PlexiAPI.invalidateCache(pattern)`.

## Feature endpoints

You call these `/features/*` endpoints; they exist on the server:

- Bookmarks — `POST /features/bookmarks`, `GET /features/bookmarks`, `DELETE /features/bookmarks/{message_id}`
- Forward a message — `POST /features/forward`
- Scheduled messages — `POST /features/scheduled-messages`, `GET /features/scheduled-messages`, `DELETE /features/scheduled-messages/{scheduled_id}`

The client reaches bookmarks and forwarding from the message context menu, bookmarks and scheduled messages from the user panel, and `Ctrl+Shift+B` (bookmarks) / `Ctrl+Shift+S` (scheduled messages).

## Session and device endpoints

These exist on the server (see `plexichat/src/api/routes/auth/devices.py` and
`plexichat/src/api/routes/auth/sessions.py`):

- `GET /auth/devices` — list known devices and their trusted status
- `PATCH /auth/devices/{device_id}` — rename a device
- `DELETE /auth/devices/{device_id}` — revoke (forget) a device
- `POST /auth/devices/trust` / `POST /auth/devices/untrust` — set trusted status

Session TTLs, including `sessions.trusted_expire_hours`, are configured on the
server (`plexichat/src/config_defaults_authentication.py:114`) rather than set
through a dedicated client endpoint.