# Lists Module

Friend list rendering functions.

## Exports

- `createFriendItem(rel)` - Create a friend item for the friends list
- `createFriendRequestItem(rel)` - Create an incoming friend request item
- `createOutgoingRequestItem(rel)` - Create an outgoing friend request item
- `createBlockedItem(rel)` - Create a blocked user item
- `createSelfItem()` - Create the self item (Personal Notes)
- `loadDMChannels()` - Load DM channels from server

## Files

- `friends.js` - Main friend item rendering (`createFriendItem`)
- `requests.js` - Friend request items (`createFriendRequestItem`, `createOutgoingRequestItem`)
- `dms.js` - DM channel loading (`loadDMChannels`)
- `blocked.js` - Blocked user item (`createBlockedItem`)
- `self.js` - Self item (`createSelfItem`)
- `index.js` - Re-exports all functions