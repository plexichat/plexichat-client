# Messages Module

Client-side message system for the Plexichat web client. Three files split
responsibilities across scrolling, state, and UI rendering.

## Files

| File | Responsibility |
|------|----------------|
| `message-state.js` | `MessageState` -- API calls (`loadMessages`, `sendMessage`, `editMessage`,
  `deleteMessage`, `searchMessages`), IndexedDB caching, real-time state updates
  (`handleNewMessage`, `handleMessageUpdate`, `handleMessageDelete`), reaction
  toggling with optimistic updates, poll voting, typing indicators, read
  receipt acknowledgment |
| `message-ui.js` | `MessageUI` -- DOM rendering (`renderMessages`,
  `renderFullConversation`), message HTML generation with replies, reactions,
  attachments (image/video/audio/text/PDF), embeds, polls, server invite cards,
  context menus, search/pinned/report modals, scroll-to-bottom logic, secure
  media loading |
| `message-scroller.js` | `MessageScroller` -- virtual scroll awareness,
  `scrollToBottom` with `ResizeObserver` fallback, infinite scroll for loading
  older messages, automatic read-receipt acknowledgment on scroll to bottom |

## Key Patterns

- **Global registration**: Each file attaches itself to `window.*` (e.g.
  `window.MessageState`) so it can be called from inline event handlers and
  other modules without import chains.
- **Coordination**: `MessageState` calls `MessageUI` for rendering and
  `MessageScroller` for scroll management. `MessageUI` calls `MessageState`
  methods for actions like pin/unpin/report.
- **Optimistic updates**: Reactions are applied to local state immediately,
  then confirmed (or rolled back) via API.
- **Caching**: Messages are cached in IndexedDB (via global `cacheMessages` /
  `getCachedMessages`) to survive page refreshes.
