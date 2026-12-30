# Actions module

Send friend requests, manage friendships, block users, and open DMs.

## Files

| File | Description |
|---|---|
| `requests.js` | Sends, accepts, declines, and cancels friend requests. |
| `friendship.js` | Removes a friend. |
| `blocking.js` | Blocks or unblocks a user. |
| `dm.js` | Opens a DM or Personal Notes. |
| `index.js` | Re-exports all actions. |

## `requests.js`

| Function | Description | Validation and errors |
|---|---|---|
| `sendFriendRequest(identifier, message)` | Sends a request by user ID or username | Trims input; strips a leading `@`; resolves usernames with `PlexiAPI.searchUserByUsername()`; validates IDs as 1-20 digits; maps `400` to self-request, `403` to blocked, `404` to not found, `409` to already sent or already friends. |
| `acceptFriendRequest(userId)` | Accepts an incoming request | Calls `PlexiAPI.acceptFriendRequest()`; shows a toast and reloads the list. |
| `declineFriendRequest(userId)` | Declines an incoming request | Calls `PlexiAPI.removeRelationship()`; shows a toast and reloads the list. |
| `cancelFriendRequest(userId)` | Cancels an outgoing request | Calls `PlexiAPI.removeRelationship()`; shows a toast and reloads the list. |

Notes:

* Removes a leading `@` from usernames before lookup.
* Shows `No user found` for `404` on username lookup.
* Calls `loadFriendsList()` after every successful mutation.
* A `404` from accept / decline / cancel means the request is already gone
  (accepted, declined or cancelled elsewhere, or a missed gateway event):
  the client explains it and reloads the list instead of leaving a dead row
  that fails identically on every retry.

## `friendship.js`

| Function | Description |
|---|---|
| `removeFriend(userId)` | Confirms with `confirm()`, calls `PlexiAPI.removeRelationship()`, shows a toast, and reloads the list. |

Requires confirmation. The function does not remove the friendship if the dialog is dismissed.

## `blocking.js`

| Function | Description | Errors |
|---|---|---|
| `blockUser(userId)` | Confirms, calls `PlexiAPI.blockUser()`, shows a toast, and reloads the list | Maps `400` to self-block, `404` to not found, `409` to already blocked. |
| `unblockUser(userId)` | Calls `PlexiAPI.removeRelationship()`, shows a toast, and reloads the list | Shows a generic error on failure. |

## `dm.js`

| Function | Description |
|---|---|
| `openDM(userId)` | Opens Personal Notes if the ID matches `AppState.currentUser.id`; otherwise calls `PlexiAPI.createDM()` and `selectChannel(result.id)`. |

Handles both numeric and string IDs. Compares against `AppState.currentUser.id` as a string.

## Common behavior

* Shows toasts for success and error cases.
* Returns an explicit signal: `true` when the mutation succeeded, `null`
  when it was refused (or the confirmation dialog was dismissed). Callers
  should keep their dialog open on `null` rather than dismiss it.
* Refreshes the sidebar with `loadFriendsList()` after each mutation.
* Uses globals: `PlexiAPI`, `AppState`, `showToast`, `selectChannel`.

## Configuration

| Item | Value |
|---|---|
| OAuth PKCE | Requires `code_challenge` with `S256` only (see `oauth.py:128`). |
| RBAC wildcard | The server rejects wildcard permissions (see `roles.py:200`). |
| TLS | Configure with the `tls` block (see `config_defaults.py:618`). |
| API prefix | `/api/v1` (see `config_defaults.py:130`). |
