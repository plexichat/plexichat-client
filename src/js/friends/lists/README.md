# Lists module

Render friend list items for the sidebar.

## Files

| File | Description |
|---|---|
| `friends.js` | Provides `createFriendItem(rel)`. |
| `requests.js` | Provides `createFriendRequestItem(rel)` and `createOutgoingRequestItem(rel)`. |
| `blocked.js` | Provides `createBlockedItem(rel)`. |
| `self.js` | Provides `createSelfItem()`. |
| `index.js` | Re-exports all builders. |

There is no `dms.js`. Load DM channels from `friends/index.js` with `loadDMChannels()`.

## Exports

| Function | Description | Key UI |
|---|---|---|
| `createFriendItem(rel)` | Renders a friend row | Avatar, presence dot, name, status, Message button |
| `createFriendRequestItem(rel)` | Renders an incoming request | Message bubble, Accept and Decline buttons |
| `createOutgoingRequestItem(rel)` | Renders an outgoing request | Cancel button |
| `createBlockedItem(rel)` | Renders a blocked user | Unblock button |
| `createSelfItem()` | Renders the Personal Notes row | Always `online`; active when `channel_type` is `notes` |
| `loadDMChannels()` | Fetches DM channels (defined in `friends/index.js`) | Stores results in `AppState.dmChannels` |

## `createFriendItem`

* Reads `rel.username` or falls back to `User <last4>`.
* Reads `rel.presence.status` or defaults to `offline`.
* Formats status with `formatStatusText()`.
* Shows a self indicator when `rel.user_id` equals `AppState.currentUser.id`.
* Loads the avatar with `loadAvatarByUserId()`.
* Calls `loadUserInfo()` only when `username` is missing.
* Handles click to call `openDM()` or `openPersonalNotes()`.
* Handles context menu with `showFriendContextMenu()`.

## `createFriendRequestItem` and `createOutgoingRequestItem`

* Builds a `friend-request` or standard `friend-item` element.
* Escapes HTML for display names and messages.
* Binds Accept, Decline, and Cancel to `actions/requests.js`.
* Calls `loadUserInfo()` only when `username` is missing.

## `createBlockedItem`

* Shows `Blocked` as the status.
* Sets the avatar from `rel.avatar_url` only when the protocol is `http:` or `https:`.
* Sanitizes the URL with `new URL()` and encodes quotes.
* Binds Unblock to `unblockUser()`.

## `createSelfItem`

* Uses `AppState.currentUser.username` or `You`.
* Always shows an `online` presence dot.
* Marks the item active when `channel_type` is `notes`.
* Binds click to `openPersonalNotes()`.

## Data shapes

```javascript
// Relationship
{
  user_id: "123",
  username: "alex",
  status: "friend", // one of: friend, pending_incoming, pending_outgoing, blocked, dm
  presence: { status: "online", custom_status: "hi", custom_emoji: "😊" },
  avatar_url: "https://..."
}
```

Channels use `channel_type` (see `servers.py:87`). Messages use `read_by` with `ReaderInfo` (see `messages.py:94`).

## Server capabilities

This module does not handle bulk deletion. The server supports the following separately:

* Bulk-delete messages
* Media proxy (pattern `465`)
* Webhooks (pattern `59`)
* Settings bulk update (pattern `147`)

Configure media and rate limits on the server:

| Setting | Value (see `config_defaults.py:270`) |
|---|---|
| Global limit | 25000 / 60s |
| Per user | 10000 / 60s |
| Per IP | 5000 / 60s |

## Dependencies

* `getAvatarColor`, `getAvatarInitials`, `escapeHtml`, `loadAvatarByUserId`, `formatStatusText`, `AppState`.
