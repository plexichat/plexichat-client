# State

This directory contains client-side state management utilities for cache
lifecycle, message eviction, and interval tracking.

## Overview

The `state` module handles three concerns:

1. **Cache clearing** -- Delete IndexedDB databases, clear localStorage entries,
   and reset in-memory caches when the user signs out or requests a cache reset.
2. **Message eviction** -- Remove old or excess messages from IndexedDB to keep
   the message cache bounded by count (per-channel cap) and age (TTL).
3. **Ratchet interval tracking** -- Maintain a Map of channel-to-interval
   handles for periodic background tasks (e.g., key ratcheting for encrypted
   channels).

## Architecture

All three files are small, focused modules. They import shared constants from
`state-helpers.js` (not in this directory) and operate on the global `appState`
object which holds the IndexedDB connection and current user context.

```
state/
├── clear.js       Cache clearing (IndexedDB, localStorage, in-memory)
├── eviction.js    Message cache eviction (by ID, by cap, by TTL)
└── ratchet.js     Interval handle cache for per-channel background tasks
```

## Key files

| File | Purpose |
|------|---------|
| `clear.js` | `clearCacheImpl` deletes IndexedDB databases and purges localStorage; `clearCachedRelationshipsImpl` clears relationship data |
| `eviction.js` | `evictMessagesByIds` removes specific messages; `enforceMessageCap` trims oldest messages per channel; `evictExpiredMessages` removes messages older than TTL |
| `ratchet.js` | `ratchetIntervalCache` stores/clears per-channel `setInterval` handles |

## Usage examples

### Clear all caches

```js
import { clearCacheImpl } from './state/clear.js';

await clearCacheImpl(appState);
// IndexedDB deleted, localStorage purged, in-memory caches cleared
```

### Evict old messages

```js
import { enforceMessageCap, evictExpiredMessages } from './state/eviction.js';

await enforceMessageCap(appState, 'channel-123'); // Keep only the newest N
await evictExpiredMessages(appState, 'channel-123'); // Remove messages older than TTL
```

### Track a ratchet interval

```js
import { ratchetIntervalCache } from './state/ratchet.js';

const intervalId = setInterval(() => { /* ... */ }, 30000);
ratchetIntervalCache.set('channel-123', intervalId);

// Later, on channel leave:
clearInterval(ratchetIntervalCache.get('channel-123'));
ratchetIntervalCache.delete('channel-123');
```

## Related code references

- Cache clear implementation: `clear.js:9`
- Relationship clear: `clear.js:44`
- Message cap enforcement: `eviction.js:18`
- TTL eviction: `eviction.js:53`
- Ratchet cache store: `ratchet.js:1`
