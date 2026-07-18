# Actions Module

Friend relationship actions (requests, friendship, blocking, DMs).

## Exports

### `requests.js`
- `sendFriendRequest(identifier, message)` - Send friend request by ID or username
- `acceptFriendRequest(userId)` - Accept incoming friend request
- `declineFriendRequest(userId)` - Decline incoming friend request
- `cancelFriendRequest(userId)` - Cancel outgoing friend request

### `friendship.js`
- `removeFriend(userId)` - Remove a friend

### `blocking.js`
- `blockUser(userId)` - Block a user
- `unblockUser(userId)` - Unblock a user

### `dm.js`
- `openDM(userId)` - Open DM with user (or personal notes for self)

## Files

- `requests.js` - Friend request actions
- `friendship.js` - Friend removal
- `blocking.js` - Block/unblock actions
- `dm.js` - DM opening
- `index.js` - Re-exports all actions