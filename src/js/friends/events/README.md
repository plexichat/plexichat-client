# Events module

Handle live relationship and presence events from the gateway.

## File

| File | Description |
|---|---|
| `index.js` | Provides all relationship and presence event handlers. |

## Exports

| Function | Description | Event |
|---|---|---|
| `handleRelationshipAdd(data)` | Adds or updates `AppState.relationships`, caches, re-renders, and shows a toast. Drops adds for locally blocked ids (except the `blocked` record itself) | `RELATIONSHIP_ADD` |
| `isBlockedUserId(userId)` | True when the given id is blocked in the current local roster | Helper (gateway filter) |
| `handleRelationshipRemove(data)` | Removes an entry by `user_id`, caches, and re-renders | `RELATIONSHIP_REMOVE` |
| `handlePresenceUpdate(data)` | Updates presence in relationships, the user panel, friend items, and server members | `PRESENCE_UPDATE` |
| `updateMemberPresenceInPlace(userId, status)` | Updates only the presence dot in the member list | Helper |
| `formatStatusText(status, customStatus)` | Formats status text for display | Helper |
| `updateFriendPresence(userId, status)` | Lightweight update for friend and member dots | Helper (legacy) |

## `handleRelationshipAdd`

* Matches `user_id` as a string.
* Ignores the event when the id is on the local block list, unless the event
  *is* the `blocked` record. The block list is a user-owned privacy boundary,
  so it wins over a server-controlled `status: 'pending_incoming'` flag: no
  relationship row, toast or friend-request notification is rendered for a
  blocked actor.
* Merges data if the user already exists; otherwise appends the entry.
* Calls `cacheRelationships()` and `renderFriendsList()`.
* Shows a toast for `pending_incoming`, `friend`, and `pending_outgoing`.

## `handleRelationshipRemove`

* Filters by string `user_id`.
* Caches the updated list and re-renders.

## `handlePresenceUpdate`

Updates presence in multiple places:

1. Updates `rel.presence` in `AppState.relationships`.
2. Updates `status-display` and `.presence-dot` when the event is for the current user.
3. Updates status text and dot in `.friend-item[data-user-id]`.
4. Updates `AppState.members[serverId]` for shared servers.

Re-renders the member list when the online category changes; otherwise updates the dot in place. Calls `loadMembers(serverId)` when the member cache does not contain the current server.

### Payload shape

```javascript
{
  user_id: "123",
  status: "online", // one of: online, idle, dnd, invisible, offline
  custom_status: "text or null",
  custom_emoji: "emoji or null"
}
```

### Privacy

* `invisible` appears as `offline` with no custom status.
* The server filters presence for blocked users.
* `GET /users/{id}/presence` returns `404` without a friendship or shared server (see `presence.py:379`).

## `formatStatusText`

| Status | Display text |
|---|---|
| `online` | Online |
| `idle` | Away |
| `dnd` | Busy |
| `invisible` | Invisible (UI shows Offline) |
| `offline` | Offline |

Returns `customStatus` when it is set.

## `updateMemberPresenceInPlace` and `updateFriendPresence`

* Query `.member-item[data-user-id]` or `.friend-item[data-user-id]`.
* Set the presence dot class to `presence-dot <status>`.
* Use `escapeCssSelector(userId)` to escape the selector safely.

## Dependencies

* Globals: `AppState`, `cacheRelationships`, `renderFriendsList`, `renderMembersList`, `loadMembers`, `showToast`, `escapeCssSelector`.
* Imports `renderFriendsList` from `../index.js`.

## Configuration

| Item | Value |
|---|---|
| Presence routes | `PUT /users/@me/presence`, `GET /users/{id}/presence` |
| Gateway WebSocket | `/gateway` (see `gateway.py:261`) |
| Gateway opcodes | `50` and `60-67` (voice), intents `20` and `21` |
| Infrastructure | Postgres 18, Valkey 9.1.1, Python 3.14 |
