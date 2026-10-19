# Friends module

Manage relationships, direct messages, and personal notes.

This module handles adding friends, blocking users, opening DMs, rendering the sidebar, and handling presence. It also provides QR-code scanning and generation.

## Structure

| Path | Description |
|---|---|
| `index.js` | Initializes tabs, loads relationships, and renders the sidebar. |
| `types.js` | JSDoc type definitions for `Relationship`, `DMChannel`, `PersonalNote`, and `UserProfile`. |
| `qr.js` | Scans and generates friend QR codes. |
| `lists/index.js` | Re-exports list builders. |
| `lists/friends.js` | Provides `createFriendItem(rel)`. |
| `lists/requests.js` | Provides `createFriendRequestItem(rel)` and `createOutgoingRequestItem(rel)`. |
| `lists/blocked.js` | Provides `createBlockedItem(rel)`. |
| `lists/self.js` | Provides `createSelfItem()` for Personal Notes. |
| `notes/index.js` | Opens and loads personal notes. |
| `notes/cloud.js` | Syncs notes with `GET /users/@me/notes`. |
| `notes/render.js` | Renders notes with `createNoteHTML` and edit handlers. |
| `actions/index.js` | Re-exports all relationship actions. |
| `actions/requests.js` | Sends, accepts, declines, and cancels requests. |
| `actions/friendship.js` | Removes a friend. |
| `actions/blocking.js` | Blocks or unblocks a user. |
| `actions/dm.js` | Opens a DM. |
| `profile/index.js` | Shows a profile and loads user info. |
| `events/index.js` | Handles presence and relationship events. |
| `context-menu.js` | Shows the context menu and handles reporting. |

There is no `lists/dms.js`. DM channels are loaded from `index.js` via `loadDMChannels()`.

## Main exports

| Function | Description |
|---|---|
| `initFriendModalTabs()` | Binds search, scan, and QR tabs. |
| `loadRelationships()` | Loads cached relationships, then fetches from `PlexiAPI.getRelationships()`. |
| `renderFriendsList()` | Clears `channel-list` and renders sidebar sections. |
| `loadFriendsList()` | Loads relationships and DM channels in parallel, then renders. |
| `loadDMChannels()` | Fetches `PlexiAPI.getDMChannels()` into `AppState.dmChannels`. |

### Sidebar sections in `renderFriendsList()`

`renderFriendsList()` renders sections in this order:

1. Add Friend button.
2. Personal Notes item (when logged in).
3. Incoming Requests.
4. Outgoing Requests.
5. Direct Messages (friends and DM-only contacts).
6. Blocked users.

Users who are pending or blocked are hidden from the DM-only list. Entries are deduplicated by `user_id`.

## Usage

```javascript
import {
  initFriendModalTabs,
  loadRelationships,
  loadFriendsList,
  renderFriendsList
} from './friends/index.js';

import {
  sendFriendRequest,
  acceptFriendRequest,
  declineFriendRequest,
  cancelFriendRequest,
  removeFriend,
  blockUser,
  unblockUser,
  openDM
} from './friends/actions/index.js';

import {
  handleRelationshipAdd,
  handleRelationshipRemove,
  handlePresenceUpdate
} from './friends/events/index.js';
```

You can also import `QRScanner` and `generateFriendQRCode` from `qr.js`.

## Window globals

The following globals remain available for legacy code:

* `loadRelationships`
* `loadFriendsList`
* `sendFriendRequest`
* `renderFriendsList`
* `sendPersonalNote`
* `handleRelationshipAdd`
* `handleRelationshipRemove`
* `handlePresenceUpdate`
* `updateFriendPresence`

## Presence and privacy

* Users with `invisible` status or who are blocked appear as `offline`.
* Presence is gated: `GET /users/{id}/presence` returns `404` when there is no friendship or shared server (see `presence.py:379`).
* Update presence with `PUT /users/@me/presence`.

## Configuration

| Item | Value |
|---|---|
| Gateway WebSocket | `/gateway` (see `gateway.py:261`) |
| Health check | `/api/v1/ready` (see `health.py:18`) |
| API prefix | `/api/v1` (see `config_defaults.py:130`) |
| Presence gate | Self, friend, or shared server only (see `presence.py:379`) |
| Rate limits | Global 25000, per-user 10000, per-IP 5000 per 60 seconds (see `config_defaults.py:270`) |
| Channel field | `channel_type` (see `servers.py:87`) |
