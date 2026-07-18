# Events Module

Relationship and presence event handlers.

## Exports

- `handleRelationshipAdd(data)` - Handle RELATIONSHIP_ADD event
- `handleRelationshipRemove(data)` - Handle RELATIONSHIP_REMOVE event
- `handlePresenceUpdate(data)` - Handle PRESENCE_UPDATE event
- `updateMemberPresenceInPlace(userId, status)` - Update member presence dot without re-render
- `formatStatusText(status, customStatus)` - Format status for display
- `updateFriendPresence(userId, status)` - Lightweight friend presence update

## Files

- `index.js` - All event handlers