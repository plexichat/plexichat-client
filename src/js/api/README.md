# API Client

The `api/` directory contains the modular PlexiAPI client. It was split from a single `api.js` object into domain modules that are re-assembled at import time into the single `PlexiAPI` facade consumed by the rest of the application.

## Overview

Every HTTP request, cache lookup, rate-limit retry, and authentication flow originates here. The client exposes a flat method surface (`PlexiAPI.getServers()`, `PlexiAPI.sendMessage()`, etc.) while internally delegating to ~47 domain modules.

## Architecture

```
index.js          — Aggregates all domain modules onto the PlexiAPI facade
facade.js         — Shared PlexiAPI instance with live-state accessors (token, baseUrl, ...)
core.js           — HTTP request engine, rate limiting, session management, version negotiation
state.js          — Mutable runtime state shared across all modules
cache.js          — In-memory TTL cache, ETag revalidation, persistent localStorage snapshot
storage.js        — Safe (never-throw) sessionStorage / localStorage helpers
types.js          — JSDoc @typedef definitions for all API objects
```

Domain modules follow a consistent pattern:
1. Import `request` from `core.js`
2. Export async functions that call `request(method, endpoint, data)`
3. Return the parsed JSON response envelope (`ApiResponse`)

The `PlexiAPI` facade exposes live getters/setters for `token`, `baseUrl`, `accessToken`, `serverVersion`, and `clientVersion` defined in `facade.js:28-71`. All other methods are attached by `index.js:112-119` at module-evaluation time.

## Key files

| File | Purpose |
|---|---|
| `index.js` | Entry point — assembles domain modules into `PlexiAPI` and exposes it on `window` |
| `facade.js` | Shared `PlexiAPI` instance with live-state property accessors |
| `core.js` | `init()`, `request()`, `requestWithProgress()`, rate limiting, session cleanup |
| `state.js` | `state` object (`baseUrl`, `token`, `accessToken`, etc.) and session cleanup registry |
| `cache.js` | TTL cache, ETag bookkeeping, persistent cache load/save, `invalidateCache()` |
| `storage.js` | `safeStorageSet()` / `safeStorageRemove()` — guarded Web Storage access |
| `types.js` | JSDoc typedefs for `ApiResponse`, `User`, `Server`, `Channel`, `Message`, etc. |
| `auth.js` | `register()`, `login()`, `logout()`, `verify2FA()`, `refreshToken()` |
| `users.js` | `getMe()`, `updateMe()`, `deleteAccount()`, `getUsersBatch()`, `updatePresence()` |
| `servers.js` | CRUD for servers, members, roles, emojis, stickers, automod, bans |
| `channels.js` | `getChannel()`, `updateChannel()`, `acknowledgeMessages()`, pins, typing |
| `messages.js` | `getMessages()`, `sendMessage()`, `editMessage()`, polls, search |
| `settings.js` | `getSettings()`, `setSetting()` (coalesced), `getMessagingSettings()` |
| `media.js` | File upload with progress tracking (`requestWithProgress` integration) |
| `health.js` | `getHealth()`, `getVersion()`, `getStatus()`, `getCapabilities()` |

## Usage

### Initialization

```js
import { PlexiAPI } from './api/index.js';

// Called automatically when index.js runs on a page with the config element.
// Manual initialization:
await PlexiAPI.init('https://api.example.com/api/v1', optionalBearerToken);
```

### Making requests

```js
// All domain methods are on the PlexiAPI object directly.
const servers = await PlexiAPI.getServers();
const me = await PlexiAPI.getMe();
const messages = await PlexiAPI.getMessages(channelId, 50);
```

### Upload with progress

```js
const result = await PlexiAPI.requestWithProgress('POST', '/channels/123/attachments', body, {
  onProgress({ percent }) { console.log(`${percent}% uploaded`); },
});
```

### Cache management

```js
import { invalidateCache, warmCache } from './api/cache.js';

await invalidateCache('/servers');   // drop all server cache entries
warmCache('/users/@me', userData);   // pre-populate cache
```

## Related code

- API consumption throughout the app: `PlexiAPI.*` calls in `modules/servers/`, `modules/settings/`, and page bundles.
- WebSocket events that invalidate/update caches: handled by callers after receiving real-time payloads.
- Server-side rate-limit headers (`X-RateLimit-Bucket`, `X-RateLimit-Remaining`): parsed in `core.js:754-774`.
- Version negotiation: `core.js:249-293` — posts client version and checks compatibility.
- Silent token refresh: `core.js:316-348` — throttled background refresh on non-critical 401s.
