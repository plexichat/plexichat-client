# JavaScript Modules

Frontend JavaScript for the PlexiChat web client.

## Architecture

The client uses a modular architecture with direct API calls to the FastAPI server.

```
┌─────────────────────────────────────────────────────────┐
│                      Browser                             │
├─────────────────────────────────────────────────────────┤
│  app.js (Entry Point)                                   │
│    ├── state.js (Global State)                          │
│    ├── api.js (REST Client) ──────► FastAPI Server      │
│    ├── websocket.js (WS Client) ──► WebSocket Gateway   │
│    ├── ui.js (UI Utilities)                             │
│    └── Feature Modules                                  │
│        ├── servers.js                                   │
│        ├── channels.js                                  │
│        ├── messages.js                                  │
│        ├── members.js                                   │
│        ├── friends.js                                   │
│        ├── settings.js                                  │
│        └── voice.js                                     │
└─────────────────────────────────────────────────────────┘
```

## Module Overview

### Core Modules

| Module | Purpose |
|--------|---------|
| `state.js` | Global application state (`AppState`) |
| `api.js` | REST API client with caching |
| `websocket.js` | WebSocket gateway for real-time events |
| `ui.js` | Toast notifications, modals, themes |
| `app.js` | Application initialization |

### Feature Modules

| Module | Purpose |
|--------|---------|
| `servers.js` | Server CRUD, invites, icons |
| `channels.js` | Channel management, selection |
| `messages.js` | Send, edit, delete, render messages |
| `members.js` | Member list, kick, ban, roles |
| `friends.js` | Friend requests, relationships |
| `settings.js` | User settings page |
| `voice.js` | Voice/video/screen share (WebRTC) |

## API Client (`api.js`)

The `PlexiAPI` object handles all REST API communication.

### Configuration

```javascript
// Direct API mode (default)
window.PLEXICHAT_API_URL = 'http://localhost:8000/api/v1';
window.PLEXICHAT_TOKEN = 'your-session-token';
```

### Caching

GET requests are cached with configurable TTL:
- `/users/@me` - 2 minutes
- `/servers` - 1 minute
- `/relationships/@me` - 5 minutes (friends rarely change)
- `/users/` - 3 minutes (user lookups)
- Default - 30 seconds

Cache is automatically invalidated on mutations.

#### Configuring Cache TTL

```javascript
// Customize cache TTL values (in milliseconds)
PlexiAPI.configureCacheTTL({
    '/users/@me': 120000,        // 2 minutes
    '/relationships/@me': 300000, // 5 minutes
    'default': 30000             // 30 seconds
});
```

#### Request Deduplication

Duplicate in-flight GET requests are automatically deduplicated - if the same endpoint is requested multiple times before the first request completes, only one network request is made.

#### Batch User Lookups

```javascript
// Fetch multiple users efficiently
const users = await PlexiAPI.getUsersBatch([userId1, userId2, userId3]);
// Returns: { [userId]: userData, ... }
```

### Usage Examples

```javascript
// Get current user
const user = await PlexiAPI.getMe();

// Send a message
await PlexiAPI.sendMessage(channelId, 'Hello!');

// Get/set cloud settings
const settings = await PlexiAPI.getSettings();
await PlexiAPI.setSetting('theme', 'dark');
```

## WebSocket Client (`websocket.js`)

The `WebSocketManager` handles real-time events.

### Events Handled

- `MESSAGE_CREATE` - New message
- `MESSAGE_UPDATE` - Message edited
- `MESSAGE_DELETE` - Message deleted
- `PRESENCE_UPDATE` - User status change
- `GUILD_*` - Server events
- `CHANNEL_*` - Channel events
- `RELATIONSHIP_*` - Friend events
- `VOICE_STATE_UPDATE` - Voice channel state changes
- Voice signaling opcodes (20-26) - WebRTC negotiation

### Connection Flow

1. Connect to gateway URL
2. Receive `HELLO` with heartbeat interval
3. Send `IDENTIFY` with token
4. Receive `READY` event
5. Start heartbeat loop

## State Management (`state.js`)

Global state is stored in `AppState`:

```javascript
const AppState = {
    currentUser: null,      // Logged-in user
    currentServer: null,    // Selected server
    currentChannel: null,   // Selected channel
    servers: [],            // User's servers
    channels: {},           // Channels by server ID
    messages: {},           // Messages by channel ID
    members: {},            // Members by server ID
    relationships: [],      // Friends/blocks
    presences: {},          // User presences
    replyingTo: null,       // Reply target
    editingMessage: null,   // Edit target
};
```

## UI Utilities (`ui.js`)

### Toast Notifications

```javascript
showToast('Message sent!', 'success');
showToast('Error occurred', 'error');
showToast('Loading...', 'info');
```

### Modals

```javascript
openModal('create-server-modal');
closeModal('create-server-modal');
closeAllModals();
```

### Context Menu

```javascript
ContextMenu.show(x, y, [
    { label: 'Edit', action: 'edit', handler: () => {} },
    { separator: true },
    { label: 'Delete', action: 'delete', danger: true, handler: () => {} }
]);
```

### Theming

```javascript
// Apply theme (syncs to cloud)
applyTheme('dark', true);
applyAccentColor('#e94560', true);

// Load from localStorage
loadSavedTheme();

// Load from cloud (after auth)
await loadCloudSettings();
```

## Cloud Settings

User preferences are synced to the server:

| Setting | Description |
|---------|-------------|
| `theme` | `'dark'`, `'light'`, `'midnight'`, or `'forest'` |
| `accent_color` | Hex color like `'#e94560'` |
| `font_size` | Font size in pixels (12-20) |
| `compact_mode` | `'true'` or `'false'` |
| `personal_notes` | JSON-encoded personal notes (synced across devices) |

Settings are:
1. Loaded from `localStorage` immediately (fast)
2. Synced from cloud after authentication
3. Saved to cloud on change (debounced)

### Personal Notes

Personal notes are stored locally and synced to the cloud:
- Notes are saved to `localStorage` immediately for offline access
- Notes are synced to cloud with a 2-second debounce
- On login, cloud notes are merged with local notes
- Notes created offline are preserved and synced when online

## Theme Support

The client supports multiple themes via CSS custom properties:

```css
[data-theme="dark"] { /* Dark blue theme (default) */ }
[data-theme="light"] { /* Light gray theme */ }
[data-theme="midnight"] { /* Pure dark theme */ }
[data-theme="forest"] { /* Dark green theme */ }
```

Accent colors are applied via `--accent` and `--accent-hover` CSS variables.

## IndexedDB Caching

The client uses IndexedDB for offline caching:

```javascript
// Cache user data
await cacheUser(user);

// Get cached user
const user = await getCachedUser('current');
```

## Performance Optimizations

### Client-Side Search

Messages are searched client-side first using cached data:
- Searches IndexedDB cache and in-memory state
- Falls back to server search if no local results
- Reduces server load for common searches

### Virtual Scrolling

For channels with 100+ messages, virtual scrolling is enabled:
- Only renders visible messages plus a buffer
- Significantly improves performance for large channels
- Automatically manages scroll position

### Typing Indicator Throttling

Typing indicators are throttled to reduce server load:
- Only sent every 10 seconds while typing
- Silently ignores failures
- Disabled for personal notes and voice channels

### WebSocket-Aware Polling

Status polling is disabled when WebSocket is connected:
- Real-time updates come via WebSocket
- Polling resumes if WebSocket disconnects
- Reduces unnecessary API calls

### Emoji Lookup Optimization

Custom emoji lookups use O(1) Map-based lookup:
- Emoji map is rebuilt when server changes
- Significantly faster for messages with many custom emojis

### Message Cache TTL

Message cache TTL is configurable (default 2 minutes):
```javascript
setMessagesCacheTTL(120000); // 2 minutes
```

## Error Handling

API errors follow this format:

```javascript
{
    error: {
        code: 404,
        message: 'Not found'
    }
}
```

Check for errors:

```javascript
const result = await PlexiAPI.getMe();
if (result.error) {
    showToast(result.error.message, 'error');
    return;
}
```
