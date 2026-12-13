# Messages module

Handle all message work in this module. You split work across focused files.

## Files

| File | Purpose |
|------|---------|
| `message-state.js` | Call the API, cache in IndexedDB, and handle realtime updates |
| `message-ui.js` | Render DOM, build HTML, and install the UI phases |
| `message-ui-search.js` | Build the message search modal and render its results |
| `message-ui-dialogs.js` | Show the PDF preview, report and readers dialogs |
| `message-scroller.js` | Handle scroll, virtual scroll, and read receipts |
| `message-actions.js` | Handle message actions such as pin and report |
| `message-parser.js` | Parse message content and mentions |
| `message-reactions.js` | Add and remove reactions with optimistic updates |
| `message-renderer.js` | Own canonical message HTML |
| `__init__.js` | Wire modules and expose globals |

## Key patterns

* Register each module on `window.*` for global access.
* In `MessageState`, call `MessageUI` to render and `MessageScroller` to scroll.
* Use optimistic updates for reactions.
* Cache messages with `cacheMessages` and `getCachedMessages`.

## Message schema

Use the canonical schema when you read or write messages:

* Use `channel_type`, not `type`. See `plexichat/src/api/schemas/servers.py:87`.
* Read `read_by` as a list of `ReaderInfo` objects. Each entry contains `id`, `username`, and `avatar_url`. See `plexichat/src/api/schemas/messages.py:94`.
* Treat `read_by` as objects, not plain strings.

## API

| Method | Path | When to call it |
|--------|------|-----------------|
| `GET` | `/channels/{id}/messages` | Load messages |
| `POST` | `/channels/{id}/messages` | Send a message |
| `PATCH` | `/channels/{id}/messages/{mid}` | Edit with `expected_edited_at` |
| `DELETE` | `/channels/{id}/messages/{mid}` | Delete one message |
| `POST` | `/channels/{id}/messages/bulk-delete` | Delete many messages |
| `GET` | `/channels/{id}/messages/last-read` | Get last read position |
| `GET` | `/channels/{id}/messages/search` | Search in a channel |
| `GET` | `/api/v1/media/attachments/{filename}` | Load signed media |
| `GET` | `/media/proxy` | Proxy remote media — see `plexichat/src/api/routes/media.py:465` |
| `POST` | `/channels/ack/bulk` | Acknowledge reads in batch |

## State and cache

* Dedupe fetches with `_fetchAndStore` and `_inflight`.
* Paint instant cache before network revalidation.
* Store `messagesFetchedAt` and check `MESSAGES_CACHE_TTL_MS`.
* Use `prefetchMessages` on hover to warm the cache.
* Keep `AppState.messages[channelId]` as the source of truth.
* Clear cache with `clearChannelMessages` and `deleteCachedMessage`.

## Realtime

| Handler | What you do |
|---------|-------------|
| `handleNewMessage` | Push the message and update unread count |
| `handleMessageUpdate` | Merge the update and keep `read_by` |
| `handleMessageDelete` | Remove the message from memory and IndexedDB |
| `handleMessageAck` | Update `read_by` ReaderInfo and update the UI |
| `handleReactionAdd` / `Remove` | Update counts and rerender |
| `handleReactionRemoveEmoji` / `RemoveAll` | Clear reactions |
| `handleTypingStart` / `Stop` | Show typing dots |
| `handlePollUpdate` | Fetch poll results again |

You receive `read_by` updates through gateway dispatches. You open the readers list when you click the status icon.

## WebSocket

* Connect to `/gateway`, not `/ws/`. See `plexichat/src/api/websocket/gateway.py:261`.
* Use opcodes `50` and `60–67`. See `plexichat/src/api/websocket/opcodes.py:40`.
* Use intents `20` and `21`. See `plexichat/src/core/events/types.py:120`.

## UI

* Render with `MessageUI.renderMessages` and `renderFullConversation`.
* Throttle renders with `RENDER_THROTTLE_MS`.
* Enable compact mode when `compact_messages_enabled` is `true`.
* Use `MessageRenderer.createMessageHTML` as the single source of truth.
* Hydrate unknown authors with `hydrateMessageAuthor`.
* Sanitize highlight HTML and allow only `<mark>`.
* Use `fetchMediaSecure` for PDF and media previews.

## Performance invariants

* Large channels are window-rendered by `message-virtual-list.js`: only the visible slice plus a buffer becomes DOM nodes. Spacers preserve scroll height, and `scrollTop` is captured and restored on every window swap.
* Parsed content is memoized in `MessageRenderer` by message id + edit revision, with a bounded (256-entry) oldest-first cache. Content that produces random placeholder ids or media timers is deliberately not cached.
* Incoming messages are queued in `MessageState` and flushed by `MessageUI` in one `requestAnimationFrame`: one fragment insertion, one scroll setup, one ack, one unread bump per burst.
* Repaints reuse unchanged rows. `MessageUI.messageSignature` excludes presence; `MessageState.refreshMessagePresence` updates dots in place and typing events only touch the indicator. A gateway burst is refreshed once for all affected authors (`refreshMessagePresences` → `updatePresenceInDOM(null, Set)`), so a presence flood costs one DOM query rather than one per frame.
* Author presence is a bounded (512-entry) memo (`MessageState.getAuthorPresence`) refreshed per gateway dispatch/flush; a large channel no longer scans relationships and members once per rendered row.
* `tests/unit/message-list-perf-regression.test.mjs` guards render counts and DOM node counts against a full-render baseline computed from the real renderer markup.

## Limitations

This module does not own the following features directly, but they are implemented
on the server and in the client — do not treat them as absent or as lacking backing
code:

* Bookmarks — server routes `POST`/`GET`/`DELETE /api/v1/features/bookmarks` in `plexichat/src/api/routes/features/bookmarks.py`; client code in `src/js/features/bookmarks.js`.
* Message forwarding — `POST /api/v1/features/forward` in `plexichat/src/api/routes/features/forwarding.py`; client code in `src/js/features/forward.js`.
* Scheduled messages — `POST`/`GET`/`DELETE /api/v1/features/scheduled-messages` in `plexichat/src/api/routes/features/scheduled_messages.py`; client code in `src/js/features/scheduled.js`.

You reach them from the message context menu and from `Ctrl+Shift+B` (bookmarks)
and `Ctrl+Shift+S` (scheduled messages), not from this rendering module.

## Related code

* `plexichat-client/src/js/modules/messages/message-state.js` — State and realtime handlers
* `plexichat-client/src/js/modules/messages/message-ui.js` — Rendering and modals
* `plexichat-client/src/js/modules/messages/message-scroller.js` — Scroll and read receipts
* `plexichat-client/src/js/api/messages.js` — PlexiAPI message calls
